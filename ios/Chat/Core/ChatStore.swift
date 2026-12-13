// Central @Observable client store keyed by ID, coordinating offline cache, HTTP actions, and SSE live sync.

import Foundation
import Observation
#if canImport(UIKit)
import UIKit
#endif

public enum ConnectionState: Equatable, Sendable {
    case offline
    case connecting
    case live
    case reconnecting
}

@MainActor
@Observable
public final class ChatStore {
    // MARK: - Auth & Configuration
    public var serverURLString: String
    public private(set) var currentUser: User?
    public private(set) var currentSession: SessionInfo?
    public private(set) var token: String?

    // MARK: - Normalized Entity State
    public private(set) var channelsById: [String: Channel] = [:]
    public private(set) var messagesByChannel: [String: [Message]] = [:]
    public private(set) var threadParentsById: [String: Message] = [:]
    public private(set) var repliesByThread: [String: [Message]] = [:]
    public private(set) var profilesByUsername: [String: User] = [:]
    /// Counts username renames, so open pins, search results and mention suggestions reload.
    public private(set) var renames = 0
    public private(set) var beforeCursorByChannel: [String: String] = [:]
    /// Set while a channel shows an older window (after a jump), so live messages wait until it reaches the newest.
    public private(set) var afterCursorByChannel: [String: String] = [:]
    public private(set) var beforeCursorByThread: [String: String] = [:]
    public private(set) var afterCursorByThread: [String: String] = [:]
    public private(set) var sessions: [SessionInfo] = []
    public private(set) var lastSeq: Int = 0
    public private(set) var serverVersion: String?

    // MARK: - UI & Navigation State
    public var selectedChannelId: String?
    public var use24HourClock: Bool {
        didSet { persistCache() }
    }
    public private(set) var connectionState: ConnectionState = .offline
    public private(set) var isLoadingHistory: Bool = false
    public private(set) var isLoadingOlder: Bool = false
    public private(set) var isLoadingNewer: Bool = false
    public private(set) var isLoadingThread: Bool = false
    public private(set) var isLoadingOlderReplies: Bool = false
    public private(set) var isLoadingNewerReplies: Bool = false
    /// A message to show once its channel opens, such as a search result.
    public var jumpTarget: JumpTarget?
    public private(set) var isSending: Bool = false
    /// The viewer's read state per watched thread, by root id.
    public private(set) var threadReadsById: [String: ThreadRead] = [:]
    /// The "New" divider sits after this message id; pinned on entering a channel or thread and kept after auto-read.
    public private(set) var channelDividerById: [String: String] = [:]
    public private(set) var threadDividerById: [String: String] = [:]
    /// Cached custom emoji image files keyed by lowercase shortcode name.
    public private(set) var customEmojiByName: [String: String] = [:]
    public var bannerError: String?

    private let api: ChatAPI
    private let tokenStore: TokenStoring
    private let cache: OfflineCaching
    private var sseTask: Task<Void, Never>?
    private var isBootstrapping = false

    public var isSignedIn: Bool {
        token != nil && currentUser != nil
    }

    public var baseURL: URL? {
        URL(string: serverURLString.trimmingCharacters(in: .whitespacesAndNewlines))
    }

    public var joinedChannels: [Channel] {
        channelsById.values
            .filter(\.joined)
            .sorted { $0.name.localizedCaseInsensitiveCompare($1.name) == .orderedAscending }
    }

    public var discoverableChannels: [Channel] {
        channelsById.values
            .filter { !$0.joined }
            .sorted { $0.name.localizedCaseInsensitiveCompare($1.name) == .orderedAscending }
    }

    public var selectedChannel: Channel? {
        guard let selectedChannelId else { return nil }
        return channelsById[selectedChannelId]
    }

    public var activeMessages: [Message] {
        guard let selectedChannelId else { return [] }
        return messagesByChannel[selectedChannelId] ?? []
    }

    public var activeBeforeCursor: String? {
        guard let selectedChannelId else { return nil }
        return beforeCursorByChannel[selectedChannelId]
    }

    public static var defaultDeviceLabel: String {
        let version = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "0.1"
        #if canImport(UIKit)
        let model = UIDevice.current.name
        return "iOS App \(version) on \(model)"
        #else
        return "iOS App \(version)"
        #endif
    }

    public init(
        api: ChatAPI = LiveChatAPI(),
        tokenStore: TokenStoring = KeychainTokenStore(),
        cache: OfflineCaching = OfflineCache()
    ) {
        self.api = api
        self.tokenStore = tokenStore
        self.cache = cache

        // Load offline cache synchronously so the first frame displays the last known state.
        if let saved = cache.load() {
            self.serverURLString = saved.serverURL
            self.currentUser = saved.currentUser
            self.channelsById = Dictionary(uniqueKeysWithValues: saved.channels.map { ($0.id, $0) })
            self.messagesByChannel = saved.messagesByChannel
            self.beforeCursorByChannel = saved.beforeCursorByChannel
            self.lastSeq = saved.lastSeq
            self.selectedChannelId = saved.selectedChannelId
            self.use24HourClock = saved.use24HourClock
        } else {
            self.serverURLString = OfflineCache.defaultServerURL
            self.use24HourClock = TimeFormatting.deviceUses24HourClock()
        }

        self.token = tokenStore.loadToken()
        syncFileCookie()
    }

    /// Files of private channels open only for members, and image views load them without the API's
    /// bearer token, so the token also goes in the shared cookie store as the server's session cookie.
    private func syncFileCookie() {
        let storage = HTTPCookieStorage.shared
        for cookie in storage.cookies ?? [] where cookie.name == "session" { storage.deleteCookie(cookie) }
        guard let token, let baseURL, let host = baseURL.host else { return }
        var properties: [HTTPCookiePropertyKey: Any] = [.name: "session", .value: token, .domain: host, .path: "/"]
        if baseURL.scheme == "https" { properties[.secure] = "TRUE" }
        if let cookie = HTTPCookie(properties: properties) { storage.setCookie(cookie) }
    }

    // MARK: - Lifecycle & Sync

    public func startIfSignedIn() async {
        guard isSignedIn else { return }
        await syncAndConnect()
    }

    public func updateServerURL(_ raw: String) {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        serverURLString = trimmed.hasSuffix("/") ? String(trimmed.dropLast()) : trimmed
        persistCache()
    }

    public func signUp(username: String, password: String) async throws {
        guard let baseURL else { throw APIError.invalidURL(serverURLString) }
        let response = try await api.signUp(
            baseURL: baseURL,
            username: username.trimmingCharacters(in: .whitespacesAndNewlines),
            password: password,
            label: Self.defaultDeviceLabel
        )
        completeAuth(response)
        await syncAndConnect()
    }

    public func signIn(username: String, password: String) async throws {
        guard let baseURL else { throw APIError.invalidURL(serverURLString) }
        let response = try await api.signIn(
            baseURL: baseURL,
            username: username.trimmingCharacters(in: .whitespacesAndNewlines),
            password: password,
            label: Self.defaultDeviceLabel
        )
        completeAuth(response)
        await syncAndConnect()
    }

    private func completeAuth(_ response: AuthResponse) {
        stopEventStream()
        token = response.token
        currentUser = response.user
        channelsById = [:]
        messagesByChannel = [:]
        threadParentsById = [:]
        repliesByThread = [:]
        profilesByUsername = [response.user.username.lowercased(): response.user]
        beforeCursorByChannel = [:]
        afterCursorByChannel = [:]
        beforeCursorByThread = [:]
        afterCursorByThread = [:]
        threadReadsById = [:]
        channelDividerById = [:]
        threadDividerById = [:]
        customEmojiByName = [:]
        sessions = []
        lastSeq = 0
        selectedChannelId = nil
        bannerError = nil
        tokenStore.saveToken(response.token)
        syncFileCookie()
        persistCache()
    }

    public func signOut() async {
        if let baseURL, let token {
            try? await api.signOut(baseURL: baseURL, token: token)
        }
        resetLocalSession()
    }

    private func resetLocalSession() {
        stopEventStream()
        token = nil
        currentUser = nil
        currentSession = nil
        channelsById = [:]
        messagesByChannel = [:]
        threadParentsById = [:]
        repliesByThread = [:]
        profilesByUsername = [:]
        beforeCursorByChannel = [:]
        afterCursorByChannel = [:]
        beforeCursorByThread = [:]
        afterCursorByThread = [:]
        threadReadsById = [:]
        channelDividerById = [:]
        threadDividerById = [:]
        customEmojiByName = [:]
        sessions = []
        lastSeq = 0
        selectedChannelId = nil
        connectionState = .offline
        tokenStore.deleteToken()
        syncFileCookie()
        cache.clearChatData(keepingServerURL: serverURLString, use24HourClock: use24HourClock)
    }

    public func syncAndConnect() async {
        guard !isBootstrapping, let baseURL, let token else { return }
        isBootstrapping = true
        defer { isBootstrapping = false }

        connectionState = lastSeq > 0 ? .reconnecting : .connecting
        bannerError = nil

        do {
            // 1. Validate session and establish cursor before loading snapshots (no-gap sync).
            let me = try await api.getMe(baseURL: baseURL, token: token)
            currentUser = me.user
            currentSession = me.session
            currentUser?.status = try await api.getStatus(baseURL: baseURL, token: token)
            if let user = currentUser {
                profilesByUsername[user.username.lowercased()] = user
            }

            if lastSeq == 0 {
                let versionInfo = try await api.getVersion(baseURL: baseURL)
                serverVersion = versionInfo.version
                let initialCursor = versionInfo.seq

                let channels = try await api.getChannels(baseURL: baseURL, token: token, query: nil)
                replaceChannels(channels)
                if let emoji = try? await api.getEmoji(baseURL: baseURL, token: token) {
                    customEmojiByName = Dictionary(uniqueKeysWithValues: emoji.map { ($0.name.lowercased(), $0.file) })
                }

                if selectedChannelId == nil || channelsById[selectedChannelId!] == nil {
                    selectedChannelId = joinedChannels.first?.id
                }
                if let activeId = selectedChannelId, channelsById[activeId] != nil {
                    try await fetchHistory(channelId: activeId, reset: true)
                }

                // Save cursor only after initial snapshot has been applied.
                lastSeq = initialCursor
                persistCache()
                try await catchUpChanges()
            } else {
                // Refresh channel list, custom emoji, and catch up from saved seq.
                let channels = try await api.getChannels(baseURL: baseURL, token: token, query: nil)
                replaceChannels(channels)
                if let emoji = try? await api.getEmoji(baseURL: baseURL, token: token) {
                    customEmojiByName = Dictionary(uniqueKeysWithValues: emoji.map { ($0.name.lowercased(), $0.file) })
                }
                try await catchUpChanges()
                if let activeId = selectedChannelId,
                   let activeChannel = channelsById[activeId],
                   !activeChannel.joined || messagesByChannel[activeId] == nil
                {
                    try await fetchHistory(channelId: activeId, reset: true)
                }
            }

            startEventStream()
        } catch let error as APIError where error.isUnauthenticated {
            resetLocalSession()
            bannerError = "Your session expired. Sign in again."
        } catch {
            // Keep cached data visible while offline.
            connectionState = .offline
            bannerError = error.localizedDescription
        }
    }

    public func catchUpChanges() async throws {
        guard let baseURL, let token else { return }
        var cursor = lastSeq
        while true {
            let response = try await api.getChanges(baseURL: baseURL, token: token, since: cursor)
            for change in response.changes {
                apply(change: change)
            }
            // Save seq only after applying changes.
            if response.seq > lastSeq {
                lastSeq = response.seq
            }
            cursor = lastSeq
            persistCache()
            if !response.more {
                break
            }
        }
    }

    public func startEventStream() {
        stopEventStream()
        guard let baseURL, let token else { return }

        sseTask = Task { [weak self] in
            var backoffSeconds: Double = 1.0
            while !Task.isCancelled {
                guard let self else { return }
                let startSeq = self.lastSeq
                do {
                    let stream = self.api.streamEvents(baseURL: baseURL, token: token, since: startSeq)
                    for try await event in stream {
                        if Task.isCancelled { return }
                        switch event {
                        case .hello(let info):
                            self.serverVersion = info.version
                            self.connectionState = .live
                            self.bannerError = nil
                            backoffSeconds = 1.0
                            if info.seq > self.lastSeq {
                                try? await self.catchUpChanges()
                            }
                        case .change(let change):
                            self.connectionState = .live
                            self.apply(change: change)
                            if change.seq > self.lastSeq {
                                self.lastSeq = change.seq
                            }
                            self.persistCache()
                        }
                    }
                } catch let error as APIError where error.isUnauthenticated {
                    self.resetLocalSession()
                    self.bannerError = "Your session was revoked. Sign in again."
                    return
                } catch let error as APIError {
                    if case .rateLimited(let retry, _) = error {
                        backoffSeconds = max(retry, 1.0)
                    } else if case .unavailable(let retry, _) = error {
                        backoffSeconds = max(retry, 0.5)
                    }
                } catch {
                    if Task.isCancelled { return }
                }

                if Task.isCancelled { return }
                self.connectionState = .reconnecting
                try? await Task.sleep(nanoseconds: UInt64(backoffSeconds * 1_000_000_000))
                backoffSeconds = min(backoffSeconds * 2, 15.0)
                try? await self.catchUpChanges()
            }
        }
    }

    public func stopEventStream() {
        sseTask?.cancel()
        sseTask = nil
    }

    // MARK: - Applying Contract Payloads

    public func apply(change: ChangeEvent) {
        switch change.payload {
        case .channel(let incoming):
            if var existing = channelsById[incoming.id] {
                existing.name = incoming.name
                existing.memberCount = incoming.memberCount
                existing.pinCount = incoming.pinCount
                channelsById[incoming.id] = existing
            } else {
                channelsById[incoming.id] = incoming
            }
        case .member(let incoming, let userId):
            if userId == currentUser?.id {
                if incoming.isPrivate, !incoming.joined {
                    forget(channelId: incoming.id)
                    return
                }
                channelsById[incoming.id] = incoming
                if incoming.markedUnread, let last = incoming.lastReadId {
                    channelDividerById[incoming.id] = last
                } else if incoming.unreadCount == 0, selectedChannelId != incoming.id {
                    channelDividerById.removeValue(forKey: incoming.id)
                }
            } else if var existing = channelsById[incoming.id] {
                existing.memberCount = incoming.memberCount
                existing.pinCount = incoming.pinCount
                channelsById[incoming.id] = existing
            } else {
                channelsById[incoming.id] = incoming
            }
        case .message(let message, let created):
            refetching.removeValue(forKey: message.id)
            let previous = existingMessage(id: message.id, channelId: message.channelId, threadId: message.threadId)
            let insertedInChannel = upsert(message: message)
            if let th = message.thread {
                threadReadsById[message.id] = ThreadRead(
                    channelId: message.channelId, threadId: message.id,
                    lastReadId: th.lastReadId, unreadCount: th.unreadCount, markedUnread: th.markedUnread
                )
            }
            countUnread(message, previous: previous, inserted: insertedInChannel, created: created)
        case .user(let user):
            applyUser(user, change: true)
        case .threadRead(let read):
            applyThreadRead(read)
        case .emoji(let name, let file):
            let key = name.lowercased()
            if let file {
                customEmojiByName[key] = file
            } else {
                customEmojiByName.removeValue(forKey: key)
            }
        case .unknown:
            break
        }
    }

    /// Keeps a channel's unread count live: the server sends message changes, not a new count, to readers.
    private func countUnread(_ message: Message, previous: Message?, inserted: Bool, created: Bool) {
        guard message.threadId == nil || message.alsoSend, !message.isSystem,
            var ch = channelsById[message.channelId], ch.joined, let lastRead = ch.lastReadId, message.id > lastRead
        else { return }
        // Only the change that adds a message counts; a later change can reach a reader who never held it.
        if created, inserted, previous == nil, !message.isDeleted, message.author.id != currentUser?.id {
            ch.unreadCount += 1
            // A reader watching the open channel sees the message arrive; mark the spot only for one who is away.
            #if canImport(UIKit)
            if selectedChannelId == ch.id, channelDividerById[ch.id] == nil, UIApplication.shared.applicationState != .active {
                channelDividerById[ch.id] = lastRead
            }
            #endif
        } else if let previous, !previous.isDeleted, message.isDeleted {
            ch.unreadCount = max(0, ch.unreadCount - 1)
        } else {
            return
        }
        channelsById[ch.id] = ch
    }

    private func applyThreadRead(_ read: ThreadRead) {
        threadReadsById[read.threadId] = read
        let patch: (Message) -> Message = { m in
            guard m.id == read.threadId, var th = m.thread else { return m }
            var m = m
            th.unreadCount = read.unreadCount
            th.lastReadId = read.lastReadId
            th.markedUnread = read.markedUnread
            m.thread = th
            return m
        }
        if let list = messagesByChannel[read.channelId] { messagesByChannel[read.channelId] = list.map(patch) }
        if let parent = threadParentsById[read.threadId] { threadParentsById[read.threadId] = patch(parent) }
        if read.markedUnread, let last = read.lastReadId { threadDividerById[read.threadId] = last }
    }

    /// The first visible message after the divider position, where the "New" line goes.
    public func firstUnreadMessageId(in list: [Message], after dividerId: String?) -> String? {
        guard let dividerId else { return nil }
        return list.first { $0.id > dividerId && !$0.isSystem && !$0.isDeleted }?.id
    }

    /// Marks a channel read up to the newest message (keeping the "New" divider when asked), or unread from a message onward.
    public func markChannelRead(_ channelId: String, unreadFrom: String? = nil, keepDivider: Bool = false) async throws {
        guard let baseURL, let token, channelsById[channelId]?.joined == true else { return }
        let response = try await api.markChannelRead(baseURL: baseURL, token: token, channelId: channelId, messageId: nil, unreadFrom: unreadFrom)
        channelsById[channelId] = response.channel
        if unreadFrom != nil, let last = response.channel.lastReadId {
            channelDividerById[channelId] = last
        } else if !keepDivider {
            channelDividerById.removeValue(forKey: channelId)
        }
        persistCache()
    }

    /// Marks a thread read (keeping the "New" divider when asked), or unread from a reply onward, which also watches it.
    public func markThreadRead(_ rootId: String, unreadFrom: String? = nil, keepDivider: Bool = false) async throws {
        guard let baseURL, let token else { return }
        let response = try await api.markThreadRead(baseURL: baseURL, token: token, messageId: rootId, upToMessageId: nil, unreadFrom: unreadFrom)
        channelsById[response.channel.id] = response.channel
        applyThreadRead(response.read)
        if unreadFrom != nil, let last = response.read.lastReadId {
            threadDividerById[rootId] = last
        } else if !keepDivider {
            threadDividerById.removeValue(forKey: rootId)
        }
    }

    private func patchUser(_ user: User, in m: Message) -> Message {
        var m = m
        if !m.followRename(of: user) || refetching[m.id] != nil { stale.insert(m.id) }
        if m.author.id == user.id {
            m.author.displayName = user.displayName
            m.author.username = user.username
            m.author.photo = user.photo
            m.author.status = user.status
        }
        if m.threadParent?.author.id == user.id {
            m.threadParent?.author.displayName = user.displayName
            m.threadParent?.author.username = user.username
            m.threadParent?.author.photo = user.photo
            m.threadParent?.author.status = user.status
        }
        if var th = m.thread {
            var changed = false
            for idx in th.participants.indices where th.participants[idx].id == user.id {
                th.participants[idx].displayName = user.displayName
                th.participants[idx].username = user.username
                th.participants[idx].photo = user.photo
                th.participants[idx].status = user.status
                changed = true
            }
            if changed { m.thread = th }
        }
        return m
    }

    /// Updates the cached profile, current user, and loaded message authors from a user change or profile fetch.
    /// A user change for someone this app holds nothing of may still rename a mention in pins or search.
    private func applyUser(_ user: User, change: Bool = false) {
        let all = Array(messagesByChannel.values.joined()) + Array(threadParentsById.values) + Array(repliesByThread.values.joined())
        let previous = profilesByUsername.values.first { $0.id == user.id }
        let known = previous != nil || all.contains { $0.shows(user) }
        let renamed = (previous.map { $0.username != user.username } ?? false) || all.contains { $0.showsOldName(of: user) }
        if renamed || (change && !known && currentUser?.id != user.id) { renames += 1 }
        for (key, profile) in profilesByUsername where profile.id == user.id { profilesByUsername.removeValue(forKey: key) }
        profilesByUsername[user.username.lowercased()] = user
        if currentUser?.id == user.id { currentUser = user }
        for (channelId, list) in messagesByChannel {
            messagesByChannel[channelId] = list.map { patchUser(user, in: $0) }
        }
        for (rootId, parent) in threadParentsById {
            threadParentsById[rootId] = patchUser(user, in: parent)
        }
        for (rootId, list) in repliesByThread {
            repliesByThread[rootId] = list.map { patchUser(user, in: $0) }
        }
        let ids = stale
        stale = []
        for id in ids {
            refetches += 1
            refetching[id] = refetches
            Task { await refetchMessage(id, request: refetches) }
        }
    }

    /// Messages a rename could not patch safely in this pass.
    private var stale: Set<String> = []
    /// Messages waiting for the server's copy, by their latest request. The offline cache leaves out their
    /// channels until the copy arrives, and a newer message change cancels the request.
    private var refetching: [String: Int] = [:]
    private var refetches = 0

    private func refetchMessage(_ id: String, request: Int) async {
        guard let baseURL, let token, let message = try? await api.getMessage(baseURL: baseURL, token: token, messageId: id),
            refetching[id] == request
        else { return }
        refetching.removeValue(forKey: id)
        if existingMessage(id: id, channelId: message.channelId, threadId: message.threadId) != nil { upsert(message: message) }
        persistCache()
    }

    /// Puts a user's new status on the current user, cached profile, and on every loaded message they wrote.
    private func applyStatus(_ status: Status?, of userId: String) {
        if currentUser?.id == userId { currentUser?.status = status }
        for (key, var profile) in profilesByUsername where profile.id == userId {
            profile.status = status
            profilesByUsername[key] = profile
        }
        for (channelId, list) in messagesByChannel where list.contains(where: { $0.author.id == userId }) {
            messagesByChannel[channelId] = list.map { m in
                var m = m
                if m.author.id == userId { m.author.status = status }
                return m
            }
        }
        for (rootId, var parent) in threadParentsById where parent.author.id == userId {
            parent.author.status = status
            threadParentsById[rootId] = parent
        }
        for (rootId, list) in repliesByThread where list.contains(where: { $0.author.id == userId }) {
            repliesByThread[rootId] = list.map { m in
                var m = m
                if m.author.id == userId { m.author.status = status }
                return m
            }
        }
    }

    /// Removes a user's profile photo from the current user, cached profile, and every loaded message they wrote.
    private func removePhoto(of userId: String) {
        let photo: String? = nil
        if currentUser?.id == userId { currentUser?.photo = photo; currentUser?.photoLarge = photo }
        for (key, var profile) in profilesByUsername where profile.id == userId {
            profile.photo = photo
            profile.photoLarge = photo
            profilesByUsername[key] = profile
        }
        for (channelId, list) in messagesByChannel {
            messagesByChannel[channelId] = list.map { m in
                var m = m
                if m.author.id == userId { m.author.photo = photo }
                if var th = m.thread {
                    for i in th.participants.indices where th.participants[i].id == userId {
                        th.participants[i].photo = photo
                    }
                    m.thread = th
                }
                return m
            }
        }
        for (rootId, var parent) in threadParentsById where parent.author.id == userId {
            parent.author.photo = photo
            threadParentsById[rootId] = parent
        }
        for (rootId, list) in repliesByThread where list.contains(where: { $0.author.id == userId }) {
            repliesByThread[rootId] = list.map { m in
                var m = m
                if m.author.id == userId { m.author.photo = photo }
                return m
            }
        }
    }

    // MARK: - Profiles

    public func loadProfile(username: String) async throws -> User {
        guard let baseURL, let token else { throw APIError.network("Not signed in.") }
        let user = try await api.getUser(baseURL: baseURL, token: token, username: username)
        applyUser(user)
        return user
    }

    public func updateProfile(
        displayName: String,
        title: String,
        timezone: String,
        fields: [ProfileField]
    ) async throws -> User {
        guard let baseURL, let token else { throw APIError.network("Not signed in.") }
        let user = try await api.updateProfile(
            baseURL: baseURL,
            token: token,
            request: UpdateProfileRequest(displayName: displayName, title: title, timezone: timezone, fields: fields)
        )
        applyUser(user)
        persistCache()
        return user
    }

    // MARK: - Profile photo

    /// Uploads a cropped JPEG and makes it the current user's profile photo.
    public func setPhoto(jpeg: Data) async throws {
        guard let baseURL, let token, let me = currentUser else { return }
        let file = try await api.uploadFile(baseURL: baseURL, token: token, data: jpeg, name: "photo.jpg")
        let user = try await api.setPhoto(baseURL: baseURL, token: token, file: file.file)
        applyUser(user)
        persistCache()
    }

    public func removePhoto() async throws {
        guard let baseURL, let token, let me = currentUser else { return }
        try await api.removePhoto(baseURL: baseURL, token: token)
        removePhoto(of: me.id)
        persistCache()
    }

    /// The channel's members, for @mention suggestions.
    public func members(of channelId: String) async throws -> [User] {
        guard let baseURL, let token else { return [] }
        return try await api.getMembers(baseURL: baseURL, token: token, channelId: channelId)
    }

    // MARK: - Status

    public func setStatus(text: String, emoji: String?, expiresAt: Date?) async throws {
        guard let baseURL, let token, let me = currentUser else { return }
        let iso = expiresAt.map { ISO8601DateFormatter().string(from: $0) }
        let status = try await api.setStatus(
            baseURL: baseURL,
            token: token,
            request: SetStatusRequest(text: text, emoji: emoji, expiresAt: iso)
        )
        applyStatus(status, of: me.id)
        persistCache()
    }

    public func clearStatus() async throws {
        guard let baseURL, let token, let me = currentUser else { return }
        try await api.clearStatus(baseURL: baseURL, token: token)
        applyStatus(nil, of: me.id)
        persistCache()
    }

    @discardableResult
    public func upsert(message: Message) -> Bool {
        var insertedInChannel = false
        let inChannelTimeline = message.threadId == nil || message.alsoSend
        if inChannelTimeline {
            var list = messagesByChannel[message.channelId] ?? []
            if let idx = list.firstIndex(where: { $0.id == message.id }) {
                list[idx] = message
                messagesByChannel[message.channelId] = list
            } else if let after = afterCursorByChannel[message.channelId], message.id > after {
                // Skip newer messages while viewing an older window.
            } else {
                list.append(message)
                list.sort { lhs, rhs in
                    if lhs.createdAt != rhs.createdAt {
                        return lhs.createdAt < rhs.createdAt
                    }
                    return lhs.id < rhs.id
                }
                messagesByChannel[message.channelId] = list
                insertedInChannel = true
            }
        }
        if threadParentsById[message.id] != nil {
            threadParentsById[message.id] = message
        }
        if let rootId = message.threadId, var replies = repliesByThread[rootId] {
            if let idx = replies.firstIndex(where: { $0.id == message.id }) {
                replies[idx] = message
                repliesByThread[rootId] = replies
            } else if let after = afterCursorByThread[rootId], message.id > after {
                // Skip newer replies while viewing an older thread window.
            } else {
                replies.append(message)
                replies.sort { lhs, rhs in
                    if lhs.createdAt != rhs.createdAt {
                        return lhs.createdAt < rhs.createdAt
                    }
                    return lhs.id < rhs.id
                }
                repliesByThread[rootId] = replies
            }
        }
        return insertedInChannel
    }

    public func replaceChannels(_ channels: [Channel]) {
        channelsById = Dictionary(uniqueKeysWithValues: channels.map { ($0.id, $0) })
    }

    public func applyHistory(_ response: HistoryResponse, channelId: String, reset: Bool) {
        if reset {
            messagesByChannel[channelId] = response.messages
            afterCursorByChannel[channelId] = response.after
        } else {
            merge(response.messages, into: channelId)
        }
        if let before = response.before {
            beforeCursorByChannel[channelId] = before
        } else {
            beforeCursorByChannel.removeValue(forKey: channelId)
        }
    }

    private func merge(_ messages: [Message], into channelId: String) {
        let existing = messagesByChannel[channelId] ?? []
        var byId = Dictionary(uniqueKeysWithValues: existing.map { ($0.id, $0) })
        for msg in messages {
            byId[msg.id] = msg
        }
        messagesByChannel[channelId] = byId.values.sorted { lhs, rhs in
            if lhs.createdAt != rhs.createdAt {
                return lhs.createdAt < rhs.createdAt
            }
            return lhs.id < rhs.id
        }
    }

    // MARK: - Channel & Message Actions

    public func selectChannel(_ id: String) async {
        selectedChannelId = id
        if let ch = channelsById[id], ch.joined, ch.unreadCount > 0 || ch.markedUnread, let last = ch.lastReadId {
            channelDividerById[id] = last
        } else {
            channelDividerById.removeValue(forKey: id)
        }
        persistCache()

        guard let channel = channelsById[id], jumpTarget?.channelId != id else { return }
        if !channel.joined || messagesByChannel[id] == nil {
            try? await fetchHistory(channelId: id, reset: true)
        }
    }

    // MARK: - Threads

    public func parentMessage(for rootId: String, in channelId: String) -> Message? {
        threadParentsById[rootId] ?? messagesByChannel[channelId]?.first(where: { $0.id == rootId })
    }

    public func fetchThread(
        rootId: String,
        reset: Bool = true,
        around: String? = nil
    ) async throws {
        guard let baseURL, let token else { return }
        if reset { isLoadingThread = true } else { isLoadingOlderReplies = true }
        defer {
            if reset { isLoadingThread = false } else { isLoadingOlderReplies = false }
        }
        let before = reset ? nil : beforeCursorByThread[rootId]
        let response = try await api.getReplies(
            baseURL: baseURL,
            token: token,
            messageId: rootId,
            before: before,
            after: nil,
            around: around,
            limit: 100
        )
        let actualRoot = response.parent.id
        threadParentsById[actualRoot] = response.parent
        upsert(message: response.parent)
        if let read = response.read {
            applyThreadRead(read)
            if reset {
                if read.unreadCount > 0 || read.markedUnread, let last = read.lastReadId {
                    threadDividerById[actualRoot] = last
                } else {
                    threadDividerById.removeValue(forKey: actualRoot)
                }
            }
        }
        if reset {
            repliesByThread[actualRoot] = response.messages
            afterCursorByThread[actualRoot] = response.after
        } else {
            mergeReplies(response.messages, into: actualRoot)
        }
        if let beforeCursor = response.before {
            beforeCursorByThread[actualRoot] = beforeCursor
        } else {
            beforeCursorByThread.removeValue(forKey: actualRoot)
        }
    }

    public func loadOlderReplies(for rootId: String) async {
        guard beforeCursorByThread[rootId] != nil, !isLoadingOlderReplies else { return }
        try? await fetchThread(rootId: rootId, reset: false)
    }

    public func loadNewerReplies(for rootId: String) async {
        guard let baseURL, let token, let after = afterCursorByThread[rootId], !isLoadingNewerReplies else { return }
        isLoadingNewerReplies = true
        defer { isLoadingNewerReplies = false }
        guard let response = try? await api.getReplies(
            baseURL: baseURL, token: token, messageId: rootId, before: nil, after: after, around: nil, limit: 100
        ) else { return }
        threadParentsById[response.parent.id] = response.parent
        mergeReplies(response.messages, into: response.parent.id)
        afterCursorByThread[response.parent.id] = response.after
    }

    public func loadAroundReply(_ id: String, in rootId: String) async -> Bool {
        let has = { self.repliesByThread[rootId]?.contains(where: { $0.id == id }) ?? false }
        if has() { return true }
        try? await fetchThread(rootId: rootId, reset: true, around: id)
        return has()
    }

    private func mergeReplies(_ messages: [Message], into rootId: String) {
        let existing = repliesByThread[rootId] ?? []
        var byId = Dictionary(uniqueKeysWithValues: existing.map { ($0.id, $0) })
        for msg in messages {
            byId[msg.id] = msg
        }
        repliesByThread[rootId] = byId.values.sorted { lhs, rhs in
            if lhs.createdAt != rhs.createdAt {
                return lhs.createdAt < rhs.createdAt
            }
            return lhs.id < rhs.id
        }
    }

    public func fetchHistory(channelId: String, reset: Bool, around: String? = nil) async throws {
        guard let baseURL, let token else { return }
        if reset { isLoadingHistory = true } else { isLoadingOlder = true }
        defer {
            if reset { isLoadingHistory = false } else { isLoadingOlder = false }
        }
        let before = reset ? nil : beforeCursorByChannel[channelId]
        let response = try await api.getMessages(
            baseURL: baseURL,
            token: token,
            channelId: channelId,
            before: before,
            after: nil,
            around: around,
            limit: 50
        )
        applyHistory(response, channelId: channelId, reset: reset)
        persistCache()
    }

    public func loadOlderMessages() async {
        guard let channelId = selectedChannelId,
              beforeCursorByChannel[channelId] != nil,
              !isLoadingOlder
        else { return }
        try? await fetchHistory(channelId: channelId, reset: false)
    }

    public func loadNewerMessages() async {
        guard let baseURL, let token, let channelId = selectedChannelId,
              let after = afterCursorByChannel[channelId],
              !isLoadingNewer
        else { return }
        isLoadingNewer = true
        defer { isLoadingNewer = false }
        guard let response = try? await api.getMessages(
            baseURL: baseURL, token: token, channelId: channelId, before: nil, after: after, around: nil, limit: 50
        ) else { return }
        merge(response.messages, into: channelId)
        afterCursorByChannel[channelId] = response.after
        persistCache()
    }

    public func jumpToNewest() async {
        guard let channelId = selectedChannelId else { return }
        try? await fetchHistory(channelId: channelId, reset: true)
    }

    /// Opens a channel at a message (or its thread if it is a thread reply), for a search result.
    public func openMessage(_ messageId: String, in channelId: String, threadId: String? = nil) {
        jumpTarget = JumpTarget(channelId: channelId, messageId: messageId, threadId: threadId)
        selectedChannelId = channelId
    }

    public func search(_ query: String, offset: Int = 0) async throws -> SearchResponse {
        guard let baseURL, let token else { throw APIError.network("Not signed in.") }
        return try await api.search(baseURL: baseURL, token: token, query: query, offset: offset)
    }

    public func createChannel(name: String, isPrivate: Bool = false) async throws -> Channel {
        guard let baseURL, let token else { throw APIError.network("Not signed in.") }
        let channel = try await api.createChannel(baseURL: baseURL, token: token, name: name, isPrivate: isPrivate)
        channelsById[channel.id] = channel
        selectedChannelId = channel.id
        messagesByChannel[channel.id] = []
        persistCache()
        return channel
    }

    public func renameChannel(_ channelId: String, name: String) async throws {
        guard let baseURL, let token else { throw APIError.network("Not signed in.") }
        let channel = try await api.renameChannel(baseURL: baseURL, token: token, id: channelId, name: name)
        channelsById[channel.id] = channel
        persistCache()
    }

    public func joinChannel(_ channelId: String) async throws {
        guard let baseURL, let token else { throw APIError.network("Not signed in.") }
        let channel = try await api.joinChannel(baseURL: baseURL, token: token, id: channelId)
        channelsById[channel.id] = channel
        persistCache()
        try await fetchHistory(channelId: channel.id, reset: true)
    }

    public func leaveChannel(_ channelId: String) async throws {
        guard let baseURL, let token else { throw APIError.network("Not signed in.") }
        let channel = try await api.leaveChannel(baseURL: baseURL, token: token, id: channelId)
        if channel.isPrivate {
            forget(channelId: channelId)
        } else {
            channelsById[channel.id] = channel
        }
        persistCache()
    }

    public func addMember(_ channelId: String, username: String) async throws {
        guard let baseURL, let token else { throw APIError.network("Not signed in.") }
        let channel = try await api.addMember(baseURL: baseURL, token: token, channelId: channelId, username: username)
        channelsById[channel.id] = channel
        persistCache()
    }

    /// Drops a private channel the user can no longer see, with its messages and selection.
    private func forget(channelId: String) {
        channelsById.removeValue(forKey: channelId)
        messagesByChannel.removeValue(forKey: channelId)
        beforeCursorByChannel.removeValue(forKey: channelId)
        afterCursorByChannel.removeValue(forKey: channelId)
        channelDividerById.removeValue(forKey: channelId)
        let droppedRoots = threadParentsById.filter { $0.value.channelId == channelId }.map(\.key)
        for rootId in droppedRoots {
            threadParentsById.removeValue(forKey: rootId)
            repliesByThread.removeValue(forKey: rootId)
            beforeCursorByThread.removeValue(forKey: rootId)
            afterCursorByThread.removeValue(forKey: rootId)
        }
        if selectedChannelId == channelId { selectedChannelId = nil }
    }

    public func uploadFile(data: Data, name: String) async throws -> Attachment {
        guard let baseURL, let token else { throw APIError.network("Sign in first.") }
        return try await api.uploadFile(baseURL: baseURL, token: token, data: data, name: name)
    }

    public func sendMessage(
        text: String,
        files: [Attachment] = [],
        channelId explicitChannelId: String? = nil,
        threadId: String? = nil,
        alsoSend: Bool = false
    ) async throws {
        guard let baseURL, let token, let channelId = explicitChannelId ?? selectedChannelId else {
            throw APIError.network("Select a channel first.")
        }
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty || !files.isEmpty else { return }

        isSending = true
        defer { isSending = false }

        let nonce = Crockford.randomNonce(length: 8)
        let message = try await api.postMessage(
            baseURL: baseURL,
            token: token,
            channelId: channelId,
            text: trimmed,
            files: files,
            threadId: threadId,
            alsoSend: threadId != nil && alsoSend,
            nonce: nonce
        )
        upsert(message: message)
        // The server moves the sender's read position past their own message; mirror it until the change arrives.
        if threadId == nil || alsoSend, var ch = channelsById[channelId] {
            ch.lastReadId = message.id
            ch.unreadCount = 0
            ch.markedUnread = false
            channelsById[channelId] = ch
            channelDividerById.removeValue(forKey: channelId)
        }
        if let rootId = threadId {
            if var read = threadReadsById[rootId] {
                read.lastReadId = message.id
                read.unreadCount = 0
                read.markedUnread = false
                applyThreadRead(read)
            }
            threadDividerById.removeValue(forKey: rootId)
        }
        if (threadId == nil || alsoSend), afterCursorByChannel[channelId] != nil {
            try? await fetchHistory(channelId: channelId, reset: true)
        }
        if let rootId = threadId, afterCursorByThread[rootId] != nil {
            try? await fetchThread(rootId: rootId, reset: true)
        }
        persistCache()
    }

    public func editMessage(_ messageId: String, text: String, files: [Attachment]) async throws {
        guard let baseURL, let token else { throw APIError.network("Not signed in.") }
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.isEmpty && files.isEmpty { return }
        let updated = try await api.editMessage(baseURL: baseURL, token: token, messageId: messageId, text: trimmed, files: files)
        upsert(message: updated)
        persistCache()
    }

    public func deleteMessage(_ messageId: String) async throws {
        guard let baseURL, let token else { throw APIError.network("Not signed in.") }
        let updated = try await api.deleteMessage(baseURL: baseURL, token: token, messageId: messageId)
        let wasPinned = existingMessage(id: messageId, channelId: updated.channelId, threadId: updated.threadId)?.pinned != nil
        upsert(message: updated)
        if wasPinned, updated.pinned == nil, var ch = channelsById[updated.channelId] {
            ch.pinCount = max(0, ch.pinCount - 1)
            channelsById[ch.id] = ch
        }
        persistCache()
    }

    private func existingMessage(id: String, channelId: String, threadId: String?) -> Message? {
        if let found = messagesByChannel[channelId]?.first(where: { $0.id == id }) { return found }
        if let tid = threadId, let found = repliesByThread[tid]?.first(where: { $0.id == id }) { return found }
        return threadParentsById[id]
    }

    public func pins(in channelId: String) async throws -> [Message] {
        guard let baseURL, let token else { return [] }
        return try await api.getPins(baseURL: baseURL, token: token, channelId: channelId)
    }

    public func pinMessage(_ message: Message) async throws {
        guard let baseURL, let token else { throw APIError.network("Not signed in.") }
        let updated = try await api.pinMessage(baseURL: baseURL, token: token, messageId: message.id)
        let wasPinned = existingMessage(id: message.id, channelId: updated.channelId, threadId: updated.threadId)?.pinned != nil
        upsert(message: updated)
        if !wasPinned, updated.pinned != nil, var ch = channelsById[updated.channelId] {
            ch.pinCount += 1
            channelsById[ch.id] = ch
        }
        persistCache()
    }

    public func unpinMessage(_ message: Message) async throws {
        guard let baseURL, let token else { throw APIError.network("Not signed in.") }
        let updated = try await api.unpinMessage(baseURL: baseURL, token: token, messageId: message.id)
        let wasPinned = existingMessage(id: message.id, channelId: updated.channelId, threadId: updated.threadId)?.pinned != nil
        upsert(message: updated)
        if wasPinned, updated.pinned == nil, var ch = channelsById[updated.channelId] {
            ch.pinCount = max(0, ch.pinCount - 1)
            channelsById[ch.id] = ch
        }
        persistCache()
    }

    /// Makes a message part of the channel's timeline, loading a window around it when it is not loaded yet.
    public func loadAround(_ id: String, in channelId: String) async -> Bool {
        let has = { self.messagesByChannel[channelId]?.contains(where: { $0.id == id }) ?? false }
        if has() { return true }
        try? await fetchHistory(channelId: channelId, reset: true, around: id)
        return has()
    }

    public func toggleReaction(on message: Message, emoji: String) async {
        guard let baseURL, let token else { return }
        let alreadyMine = message.reactions.contains(where: { $0.emoji == emoji && $0.mine })
        do {
            let updated: Message
            if alreadyMine {
                updated = try await api.deleteReaction(baseURL: baseURL, token: token, messageId: message.id, emoji: emoji)
            } else {
                updated = try await api.putReaction(baseURL: baseURL, token: token, messageId: message.id, emoji: emoji)
            }
            upsert(message: updated)
            persistCache()
        } catch {
            bannerError = error.localizedDescription
        }
    }

    // MARK: - Settings, Sessions, Pairing & Push

    public func loadSessions() async throws {
        guard let baseURL, let token else { return }
        sessions = try await api.getSessions(baseURL: baseURL, token: token)
    }

    public func revokeSession(id: String) async throws {
        guard let baseURL, let token else { return }
        try await api.revokeSession(baseURL: baseURL, token: token, id: id)
        sessions.removeAll { $0.id == id }
    }

    public func revokeOtherSessions() async throws {
        guard let baseURL, let token else { return }
        try await api.revokeOtherSessions(baseURL: baseURL, token: token)
        sessions.removeAll { !$0.current }
    }

    public func changePassword(current: String, newPassword: String) async throws {
        guard let baseURL, let token else { throw APIError.network("Not signed in.") }
        try await api.changePassword(baseURL: baseURL, token: token, current: current, password: newPassword)
    }

    public func createPairingCode(readOnly: Bool, expiresInDays: Int? = nil) async throws -> PairingCodeResponse {
        guard let baseURL, let token else { throw APIError.network("Not signed in.") }
        return try await api.createPairingCode(baseURL: baseURL, token: token, readOnly: readOnly, expiresInDays: expiresInDays)
    }

    public func registerAPNSToken(_ deviceToken: String) async {
        guard let baseURL, let token else { return }
        #if DEBUG
        let sandbox = true
        #else
        let sandbox = false
        #endif
        try? await api.registerAPNSPush(baseURL: baseURL, token: token, deviceToken: deviceToken, sandbox: sandbox)
    }

    public func sendTestPush(to sessionId: String) async throws -> Bool {
        guard let baseURL, let token else { throw APIError.network("Not signed in.") }
        let resp = try await api.sendTestPush(baseURL: baseURL, token: token, sessionId: sessionId)
        return resp.sent
    }

    // MARK: - Persistence

    private func persistCache() {
        let state = CachedState(
            serverURL: serverURLString,
            currentUser: currentUser,
            channels: Array(channelsById.values),
            // An older window would hide the gap to the newest messages after a restart, and a window with a
            // message waiting for its fresh copy would keep the stale one past the applied cursor.
            messagesByChannel: messagesByChannel.filter { cacheable($0.key) },
            beforeCursorByChannel: beforeCursorByChannel.filter { cacheable($0.key) },
            lastSeq: lastSeq,
            selectedChannelId: selectedChannelId,
            use24HourClock: use24HourClock
        )
        cache.save(state)
    }

    private func cacheable(_ channelId: String) -> Bool {
        afterCursorByChannel[channelId] == nil
            && !(messagesByChannel[channelId] ?? []).contains { refetching[$0.id] != nil }
    }
}

public struct JumpTarget: Equatable, Sendable {
    public let channelId: String
    public let messageId: String
    public let threadId: String?

    public init(channelId: String, messageId: String, threadId: String? = nil) {
        self.channelId = channelId
        self.messageId = messageId
        self.threadId = threadId
    }
}
