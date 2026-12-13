// Verify ChatStore state sync, deduplication, offline cache restoration, and reaction updates.

import XCTest
@testable import Chat

private final class MemoryTokenStore: TokenStoring, @unchecked Sendable {
    var token: String?
    func loadToken() -> String? { token }
    func saveToken(_ token: String) { self.token = token }
    func deleteToken() { token = nil }
}

private final class MemoryCache: OfflineCaching, @unchecked Sendable {
    var saved: CachedState?
    func load() -> CachedState? { saved }
    func save(_ state: CachedState) { saved = state }
    func clearChatData(keepingServerURL serverURL: String, use24HourClock: Bool) {
        saved = CachedState(serverURL: serverURL, use24HourClock: use24HourClock)
    }
}

private final class StubChatAPI: ChatAPI, @unchecked Sendable {
    var version = VersionResponse(version: "abc1234", seq: 3)
    var me = MeResponse(
        user: User(id: "u1j1x80301", username: "bob"),
        session: SessionInfo(
            id: "s1",
            kind: .device,
            label: "iOS App 0.1 on iPhone 17",
            createdAt: "2026-12-07T12:00:00Z",
            lastUsedAt: "2026-12-07T12:00:00Z",
            current: true,
            readOnly: false,
            expiresAt: nil,
            push: nil
        )
    )
    var channels: [Channel] = []
    var history = HistoryResponse(messages: [], before: nil)
    var pinsList: [Message] = []
    var changes = ChangesResponse(changes: [], seq: 4, more: false)
    var updatedReactionMessage: Message?

    func getVersion(baseURL: URL) async throws -> VersionResponse { version }
    func signUp(baseURL: URL, username: String, password: String, label: String) async throws -> AuthResponse {
        AuthResponse(user: me.user, token: "tok")
    }
    func signIn(baseURL: URL, username: String, password: String, label: String) async throws -> AuthResponse {
        AuthResponse(user: me.user, token: "tok")
    }
    func getMe(baseURL: URL, token: String) async throws -> MeResponse { me }
    func signOut(baseURL: URL, token: String) async throws {}
    func getSessions(baseURL: URL, token: String) async throws -> [SessionInfo] { [me.session] }
    func revokeSession(baseURL: URL, token: String, id: String) async throws {}
    func revokeOtherSessions(baseURL: URL, token: String) async throws {}
    func changePassword(baseURL: URL, token: String, current: String, password: String) async throws {}
    func createPairingCode(baseURL: URL, token: String, readOnly: Bool, expiresInDays: Int?) async throws -> PairingCodeResponse {
        PairingCodeResponse(code: "k7m2", expiresAt: "2026-12-07T12:15:00Z")
    }
    func getStatus(baseURL: URL, token: String) async throws -> Status? { nil }
    func setStatus(baseURL: URL, token: String, request: SetStatusRequest) async throws -> Status? {
        Status(text: request.text, emoji: request.emoji, expiresAt: request.expiresAt)
    }
    func clearStatus(baseURL: URL, token: String) async throws {}
    func setPhoto(baseURL: URL, token: String, file: String) async throws -> User {
        User(id: me.user.id, username: me.user.username, photo: file)
    }
    func removePhoto(baseURL: URL, token: String) async throws {}
    func getUser(baseURL: URL, token: String, username: String) async throws -> User {
        User(id: me.user.id, username: username, displayName: "Bob Builder", title: "Engineer", timezone: "Europe/Helsinki", fields: [ProfileField(label: "Location", value: "Helsinki")])
    }
    func updateProfile(baseURL: URL, token: String, request: UpdateProfileRequest) async throws -> User {
        User(
            id: me.user.id,
            username: me.user.username,
            displayName: request.displayName.isEmpty ? nil : request.displayName,
            title: request.title.isEmpty ? nil : request.title,
            timezone: request.timezone.isEmpty ? nil : request.timezone,
            fields: request.fields
        )
    }
    func getChannels(baseURL: URL, token: String, query: String?) async throws -> [Channel] { channels }
    var customEmoji: [CustomEmoji] = []
    func getEmoji(baseURL: URL, token: String) async throws -> [CustomEmoji] { customEmoji }
    func createChannel(baseURL: URL, token: String, name: String, isPrivate: Bool) async throws -> Channel {
        Channel(id: "c_new", name: name, createdAt: "2026-12-07T12:10:00Z", memberCount: 1, joined: true, isPrivate: isPrivate)
    }
    func addMember(baseURL: URL, token: String, channelId: String, username: String) async throws -> Channel {
        Channel(id: channelId, name: "builds", createdAt: "2026-12-07T12:00:00Z", memberCount: 3, joined: true, isPrivate: true)
    }
    func renameChannel(baseURL: URL, token: String, id: String, name: String) async throws -> Channel {
        Channel(id: id, name: name, createdAt: "2026-12-07T12:00:00Z", memberCount: 2, joined: true)
    }
    func joinChannel(baseURL: URL, token: String, id: String) async throws -> Channel {
        Channel(id: id, name: "builds", createdAt: "2026-12-07T12:00:00Z", memberCount: 2, joined: true)
    }
    func leaveChannel(baseURL: URL, token: String, id: String) async throws -> Channel {
        Channel(id: id, name: "builds", createdAt: "2026-12-07T12:00:00Z", memberCount: 1, joined: false)
    }
    func getMembers(baseURL: URL, token: String, channelId: String) async throws -> [User] { [] }
    func getMessage(baseURL: URL, token: String, messageId: String) async throws -> Message {
        throw APIError.network("No message.")
    }
    func getMessages(baseURL: URL, token: String, channelId: String, before: String?, after: String?, around: String?, limit: Int) async throws -> HistoryResponse {
        history
    }
    var threadResponse: ThreadResponse?
    func getReplies(baseURL: URL, token: String, messageId: String, before: String?, after: String?, around: String?, limit: Int) async throws -> ThreadResponse {
        if let threadResponse { return threadResponse }
        return ThreadResponse(
            parent: Message(id: messageId, channelId: "c1", author: me.user, text: "root", createdAt: "2026-12-07T12:00:00Z", reactions: []),
            messages: [],
            before: nil,
            after: nil
        )
    }
    func markChannelRead(baseURL: URL, token: String, channelId: String, messageId: String?, unreadFrom: String?) async throws -> ChannelReadResponse {
        ChannelReadResponse(channel: Channel(id: channelId, name: "builds", createdAt: "2026-12-07T12:00:00Z", memberCount: 2, joined: true, lastReadId: messageId))
    }
    func markThreadRead(baseURL: URL, token: String, messageId: String, upToMessageId: String?, unreadFrom: String?) async throws -> ThreadReadResponse {
        ThreadReadResponse(
            channel: Channel(id: "c1", name: "builds", createdAt: "2026-12-07T12:00:00Z", memberCount: 2, joined: true),
            read: ThreadRead(channelId: "c1", threadId: messageId, lastReadId: upToMessageId, unreadCount: 0, markedUnread: false)
        )
    }
    func search(baseURL: URL, token: String, query: String, offset: Int) async throws -> SearchResponse {
        SearchResponse(results: [], total: 0, next: nil)
    }
    func getPins(baseURL: URL, token: String, channelId: String) async throws -> [Message] { pinsList }
    func uploadFile(baseURL: URL, token: String, data: Data, name: String) async throws -> Attachment {
        Attachment(file: "f.pdf", name: name, size: data.count)
    }
    func postMessage(baseURL: URL, token: String, channelId: String, text: String, files: [Attachment], threadId: String?, alsoSend: Bool, nonce: String) async throws -> Message {
        Message(
            id: "m_posted",
            channelId: channelId,
            author: me.user,
            text: text,
            files: files,
            createdAt: "2026-12-07T12:11:00Z",
            threadId: threadId,
            alsoSend: alsoSend,
            reactions: []
        )
    }
    func editMessage(baseURL: URL, token: String, messageId: String, text: String, files: [Attachment]) async throws -> Message {
        Message(
            id: messageId,
            channelId: "c1",
            author: me.user,
            text: text,
            files: files,
            createdAt: "2026-12-07T12:11:00Z",
            editedAt: "2026-12-07T12:12:00Z",
            reactions: []
        )
    }
    func deleteMessage(baseURL: URL, token: String, messageId: String) async throws -> Message {
        Message(
            id: messageId,
            channelId: "c1",
            author: me.user,
            text: "",
            createdAt: "2026-12-07T12:11:00Z",
            deletedAt: "2026-12-07T12:13:00Z",
            reactions: []
        )
    }
    func pinMessage(baseURL: URL, token: String, messageId: String) async throws -> Message {
        Message(
            id: messageId,
            channelId: "c1",
            author: me.user,
            text: "hi",
            createdAt: "2026-12-07T12:11:00Z",
            pinned: Pin(by: me.user, at: "2026-12-07T12:14:00Z"),
            reactions: []
        )
    }
    func unpinMessage(baseURL: URL, token: String, messageId: String) async throws -> Message {
        Message(
            id: messageId,
            channelId: "c1",
            author: me.user,
            text: "hi",
            createdAt: "2026-12-07T12:11:00Z",
            pinned: nil,
            reactions: []
        )
    }
    func putReaction(baseURL: URL, token: String, messageId: String, emoji: String) async throws -> Message {
        updatedReactionMessage!
    }
    func deleteReaction(baseURL: URL, token: String, messageId: String, emoji: String) async throws -> Message {
        updatedReactionMessage!
    }
    func getChanges(baseURL: URL, token: String, since: Int) async throws -> ChangesResponse { changes }
    func registerAPNSPush(baseURL: URL, token: String, deviceToken: String, sandbox: Bool) async throws {}
    func unregisterPush(baseURL: URL, token: String) async throws {}
    func sendTestPush(baseURL: URL, token: String, sessionId: String) async throws -> TestPushResponse {
        TestPushResponse(sent: true)
    }
    func streamEvents(baseURL: URL, token: String, since: Int) -> AsyncThrowingStream<SSEEvent, Error> {
        AsyncThrowingStream { $0.finish() }
    }
}

@MainActor
final class ChatStoreTests: XCTestCase {
    func testOfflineCacheRoundTripAndImmediateRestore() throws {
        let tmp = FileManager.default.temporaryDirectory.appendingPathComponent("cache-\(Crockford.randomNonce()).ason")
        defer { try? FileManager.default.removeItem(at: tmp) }

        let cache = OfflineCache(fileURL: tmp)
        let alice = User(id: "u1", username: "alice")
        let channel = Channel(id: "c1", name: "builds", createdAt: "2026-12-07T12:00:00Z", memberCount: 2, joined: true)
        let msg = Message(
            id: "m1",
            channelId: "c1",
            author: alice,
            text: "Build 418 passed.",
            createdAt: "2026-12-07T12:02:00Z",
            reactions: [Reaction(emoji: "👍", count: 1, mine: false)]
        )
        cache.save(CachedState(
            serverURL: "http://127.0.0.1:3000",
            currentUser: alice,
            channels: [channel],
            messagesByChannel: ["c1": [msg]],
            beforeCursorByChannel: [:],
            lastSeq: 10,
            selectedChannelId: "c1",
            use24HourClock: true
        ))

        let tokenStore = MemoryTokenStore()
        tokenStore.token = "tok_cached"
        let store = ChatStore(api: StubChatAPI(), tokenStore: tokenStore, cache: cache)

        XCTAssertTrue(store.isSignedIn)
        XCTAssertEqual(store.lastSeq, 10)
        XCTAssertEqual(store.selectedChannel?.name, "builds")
        XCTAssertEqual(store.activeMessages.count, 1)
        XCTAssertEqual(store.activeMessages.first?.text, "Build 418 passed.")
    }

    func testCatchUpDeduplicatesMissedMessageAndUpdatesReactions() async throws {
        let api = StubChatAPI()
        let alice = User(id: "u1j1x80300", username: "alice")
        let channel = Channel(id: "c1j1x80301", name: "builds", createdAt: "2026-12-07T12:00:00Z", memberCount: 3, joined: true)
        let msg1 = Message(
            id: "m1j1x80300",
            channelId: channel.id,
            author: alice,
            text: "Are we clear to cut the release?",
            createdAt: "2026-12-07T12:02:00Z",
            reactions: []
        )
        let msg2 = Message(
            id: "m1j1x80303",
            channelId: channel.id,
            author: alice,
            text: "Starting release now.",
            createdAt: "2026-12-07T12:09:00Z",
            reactions: []
        )

        api.channels = [channel]
        api.history = HistoryResponse(messages: [msg1], before: nil)
        api.changes = ChangesResponse(
            changes: [
                ChangeEvent(seq: 4, payload: .message(msg2)),
                ChangeEvent(seq: 5, payload: .message(msg2)), // duplicate delivery check
            ],
            seq: 5,
            more: false
        )

        let tokenStore = MemoryTokenStore()
        tokenStore.token = "tok_test"
        let cache = MemoryCache()
        let store = ChatStore(api: api, tokenStore: tokenStore, cache: cache)

        await store.syncAndConnect()
        store.stopEventStream()

        XCTAssertEqual(store.lastSeq, 5)
        XCTAssertEqual(store.activeMessages.map(\.id), ["m1j1x80300", "m1j1x80303"])

        var reacted = msg1
        reacted.reactions = [Reaction(emoji: "👍", count: 1, mine: true)]
        api.updatedReactionMessage = reacted
        await store.toggleReaction(on: msg1, emoji: "👍")
        XCTAssertEqual(store.activeMessages.first?.reactions.first?.count, 1)
        XCTAssertEqual(store.activeMessages.first?.reactions.first?.mine, true)
    }

    func testOlderWindowHoldsLiveMessagesAndIsNotCached() async throws {
        let api = StubChatAPI()
        let alice = User(id: "u1", username: "alice")
        let builds = Channel(id: "c1", name: "builds", createdAt: "2026-12-07T12:00:00Z", memberCount: 2, joined: true)
        let old = Message(id: "m1", channelId: "c1", author: alice, text: "old", createdAt: "2026-12-07T12:02:00Z", reactions: [])
        let live = Message(id: "m9", channelId: "c1", author: alice, text: "live", createdAt: "2026-12-07T12:09:00Z", reactions: [])
        let tokenStore = MemoryTokenStore()
        tokenStore.token = "tok_test"
        let cache = MemoryCache()
        let store = ChatStore(api: api, tokenStore: tokenStore, cache: cache)
        store.replaceChannels([builds])
        store.selectedChannelId = "c1"

        api.history = HistoryResponse(messages: [old], before: nil, after: "m1")
        let found = await store.loadAround("m1", in: "c1")
        XCTAssertTrue(found)
        XCTAssertNil(cache.saved?.messagesByChannel["c1"])
        store.apply(change: ChangeEvent(seq: 4, payload: .message(live)))
        XCTAssertEqual(store.activeMessages.map(\.id), ["m1"])

        api.history = HistoryResponse(messages: [old, live], before: nil)
        await store.jumpToNewest()
        XCTAssertNil(store.afterCursorByChannel["c1"])
        XCTAssertEqual(cache.saved?.messagesByChannel["c1"]?.map(\.id), ["m1", "m9"])
    }

    func testCatchUpAppliesMessageEditDeleteAndChannelRename() async throws {
        let api = StubChatAPI()
        let alice = User(id: "u1", username: "alice")
        let builds = Channel(id: "c1", name: "builds", createdAt: "2026-12-07T12:00:00Z", memberCount: 2, joined: true)
        let foo = Channel(id: "c2", name: "foo", createdAt: "2026-12-07T12:01:00Z", memberCount: 2, joined: true)
        let m1 = Message(id: "m1", channelId: "c1", author: alice, text: "v1", createdAt: "2026-12-07T12:02:00Z", reactions: [])
        let m2 = Message(id: "m2", channelId: "c1", author: alice, text: "bye", createdAt: "2026-12-07T12:03:00Z", reactions: [])
        let m1Edited = Message(id: "m1", channelId: "c1", author: alice, text: "v2", createdAt: "2026-12-07T12:02:00Z", editedAt: "2026-12-07T12:05:00Z", reactions: [])
        let m2Deleted = Message(id: "m2", channelId: "c1", author: alice, text: "", createdAt: "2026-12-07T12:03:00Z", deletedAt: "2026-12-07T12:06:00Z", reactions: [])
        let bar = Channel(id: "c2", name: "bar", createdAt: "2026-12-07T12:01:00Z", memberCount: 2, joined: true)

        api.channels = [builds, foo]
        api.history = HistoryResponse(messages: [m1, m2], before: nil)
        api.changes = ChangesResponse(
            changes: [
                ChangeEvent(seq: 11, payload: .message(m1Edited)),
                ChangeEvent(seq: 12, payload: .channel(bar)),
                ChangeEvent(seq: 13, payload: .message(m2Deleted)),
            ],
            seq: 13,
            more: false
        )

        let tokenStore = MemoryTokenStore()
        tokenStore.token = "tok_test"
        let store = ChatStore(api: api, tokenStore: tokenStore, cache: MemoryCache())
        await store.syncAndConnect()
        store.stopEventStream()

        XCTAssertEqual(store.lastSeq, 13)
        XCTAssertEqual(store.channelsById["c2"]?.name, "bar")
        XCTAssertEqual(store.messagesByChannel["c1"]?[0].text, "v2")
        XCTAssertEqual(store.messagesByChannel["c1"]?[0].isEdited, true)
        XCTAssertEqual(store.messagesByChannel["c1"]?[1].isDeleted, true)
    }

    @MainActor
    func testEditMessageConvertsBetweenImageOnlyTextOnlyAndReorders() async throws {
        let api = StubChatAPI()
        let alice = User(id: "u1", username: "alice")
        let builds = Channel(id: "c1", name: "builds", createdAt: "2026-12-07T12:00:00Z", memberCount: 1, joined: true)
        let img1 = Attachment(file: "aaaaaaaaaaaaaaaa.png", name: "one.png", size: 40, w: 3, h: 2)
        let img2 = Attachment(file: "bbbbbbbbbbbbbbbb.png", name: "two.png", size: 40, w: 4, h: 3)
        let mImg = Message(id: "m1", channelId: "c1", author: alice, text: "", files: [img1], createdAt: "2026-12-07T12:02:00Z", reactions: [])
        let mTxt = Message(id: "m2", channelId: "c1", author: alice, text: "plain", files: [], createdAt: "2026-12-07T12:03:00Z", reactions: [])
        api.channels = [builds]
        api.history = HistoryResponse(messages: [mImg, mTxt], before: nil)

        let tokenStore = MemoryTokenStore()
        tokenStore.token = "tok_test"
        let store = ChatStore(api: api, tokenStore: tokenStore, cache: MemoryCache())
        await store.syncAndConnect()
        store.stopEventStream()

        try await store.editMessage("m1", text: "now text", files: [])
        XCTAssertEqual(store.messagesByChannel["c1"]?[0].text, "now text")
        XCTAssertEqual(store.messagesByChannel["c1"]?[0].files, [])
        XCTAssertEqual(store.messagesByChannel["c1"]?[0].isEdited, true)

        try await store.editMessage("m2", text: "", files: [img1, img2])
        XCTAssertEqual(store.messagesByChannel["c1"]?[1].text, "")
        XCTAssertEqual(store.messagesByChannel["c1"]?[1].files, [img1, img2])
        XCTAssertEqual(store.messagesByChannel["c1"]?[1].isEdited, true)

        try await store.editMessage("m2", text: "", files: [img2, img1])
        XCTAssertEqual(store.messagesByChannel["c1"]?[1].files, [img2, img1])
    }

    @MainActor
    func testProfilePhotoUpdateRemoveAndLiveEvent() async throws {
        let api = StubChatAPI()
        let bob = api.me.user
        let alice = User(id: "u_alice", username: "alice")
        let builds = Channel(id: "c1", name: "builds", createdAt: "2026-12-07T12:00:00Z", memberCount: 2, joined: true)
        let mBob = Message(id: "m1", channelId: "c1", author: bob, text: "hi", createdAt: "2026-12-07T12:02:00Z", reactions: [])
        let mAlice = Message(id: "m2", channelId: "c1", author: alice, text: "hey", createdAt: "2026-12-07T12:03:00Z", reactions: [])
        api.channels = [builds]
        api.history = HistoryResponse(messages: [mBob, mAlice], before: nil)
        api.changes = ChangesResponse(
            changes: [ChangeEvent(seq: 11, payload: .user(User(id: "u_alice", username: "alice", photo: "alice123.webp")))],
            seq: 11,
            more: false
        )

        let tokenStore = MemoryTokenStore()
        tokenStore.token = "tok_test"
        let store = ChatStore(api: api, tokenStore: tokenStore, cache: MemoryCache())
        await store.syncAndConnect()
        store.stopEventStream()

        XCTAssertEqual(store.messagesByChannel["c1"]?[1].author.photo, "alice123.webp")

        try await store.setPhoto(jpeg: Data([1, 2, 3]))
        XCTAssertEqual(store.currentUser?.photo, "f.pdf")
        XCTAssertEqual(store.messagesByChannel["c1"]?[0].author.photo, "f.pdf")

        try await store.removePhoto()
        XCTAssertNil(store.currentUser?.photo)
        XCTAssertNil(store.messagesByChannel["c1"]?[0].author.photo)
    }

    func testAvatarColorAndInitialsMatchWeb() {
        XCTAssertEqual(AvatarView.colorIndex("anna"), 0)
        XCTAssertEqual(AvatarView.colorIndex("mikko"), 3)
        XCTAssertEqual(AvatarView.colorIndex("sanna"), 3)
        XCTAssertEqual(AvatarView.initials("Anna Korhonen"), "AK")
        XCTAssertEqual(AvatarView.initials("Mikko"), "M")
    }

    func testMessageGroupingContinuationRules() {
        var utc = Calendar(identifier: .gregorian)
        utc.timeZone = TimeZone(secondsFromGMT: 0)!
        let anna = User(id: "u1", username: "anna")
        let mikko = User(id: "u2", username: "mikko")
        let m1 = Message(id: "m1", channelId: "c1", author: anna, text: "a", createdAt: "2026-12-08T23:58:00Z", reactions: [])
        let m2 = Message(id: "m2", channelId: "c1", author: anna, text: "b", createdAt: "2026-12-08T23:59:30Z", reactions: [])
        let mNextDay = Message(id: "m3", channelId: "c1", author: anna, text: "c", createdAt: "2026-12-09T00:01:00Z", reactions: [])
        let mLater = Message(id: "m4", channelId: "c1", author: anna, text: "d", createdAt: "2026-12-09T00:06:00Z", reactions: [])
        let mReply = Message(id: "m5", channelId: "c1", author: anna, text: "e", createdAt: "2026-12-09T00:07:00Z", threadId: "m4", alsoSend: true, threadParent: ThreadParent(id: "m4", author: anna, excerpt: "d"), reactions: [])
        let mSys = Message(id: "m6", channelId: "c1", author: anna, kind: "joined", text: "", createdAt: "2026-12-09T00:07:10Z", reactions: [])
        let mAfterSys = Message(id: "m7", channelId: "c1", author: anna, text: "f", createdAt: "2026-12-09T00:07:20Z", reactions: [])
        let mOther = Message(id: "m8", channelId: "c1", author: mikko, text: "g", createdAt: "2026-12-09T00:07:30Z", reactions: [])

        XCTAssertFalse(MessageRowView.isContinuation(m1, after: nil, calendar: utc))
        XCTAssertTrue(MessageRowView.isContinuation(m2, after: m1, calendar: utc))
        XCTAssertFalse(MessageRowView.isContinuation(mNextDay, after: m2, calendar: utc))
        XCTAssertFalse(MessageRowView.isContinuation(mLater, after: mNextDay, calendar: utc))
        XCTAssertFalse(MessageRowView.isContinuation(mReply, after: mLater, calendar: utc))
        XCTAssertFalse(MessageRowView.isContinuation(mSys, after: mReply, calendar: utc))
        XCTAssertFalse(MessageRowView.isContinuation(mAfterSys, after: mSys, calendar: utc))
        XCTAssertFalse(MessageRowView.isContinuation(mOther, after: mAfterSys, calendar: utc))
    }

    func testPinAndUnpinUpdateMessageAndChannelPinCount() async throws {
        let api = StubChatAPI()
        let bob = api.me.user
        let builds = Channel(id: "c1", name: "builds", createdAt: "2026-12-07T12:00:00Z", memberCount: 2, pinCount: 0, joined: true)
        let msg = Message(id: "m1", channelId: "c1", author: bob, text: "hi", createdAt: "2026-12-07T12:11:00Z", reactions: [])
        api.channels = [builds]
        api.history = HistoryResponse(messages: [msg], before: nil)

        let tokenStore = MemoryTokenStore()
        tokenStore.token = "tok_test"
        let store = ChatStore(api: api, tokenStore: tokenStore, cache: MemoryCache())
        await store.syncAndConnect()
        store.stopEventStream()

        try await store.pinMessage(msg)
        XCTAssertEqual(store.channelsById["c1"]?.pinCount, 1)
        let pinned = try XCTUnwrap(store.messagesByChannel["c1"]?.first)
        XCTAssertEqual(pinned.pinned?.by.id, bob.id)

        try await store.unpinMessage(pinned)
        XCTAssertEqual(store.channelsById["c1"]?.pinCount, 0)
        XCTAssertNil(store.messagesByChannel["c1"]?.first?.pinned)

        let pinSys = Message(id: "m2", channelId: "c1", author: bob, kind: "pinned", text: "", createdAt: "2026-12-07T12:12:00Z", reactions: [])
        let unpinSys = Message(id: "m3", channelId: "c1", author: bob, kind: "unpinned", text: "", createdAt: "2026-12-07T12:13:00Z", reactions: [])
        XCTAssertEqual(pinSys.systemText, "pinned a message")
        XCTAssertEqual(unpinSys.systemText, "unpinned a message")
    }

    func testThreadsSeparateChannelAndThreadTimelinesAndSupportBroadcast() async throws {
        let api = StubChatAPI()
        let bob = api.me.user
        let alice = User(id: "u1", username: "alice")
        let builds = Channel(id: "c1", name: "builds", createdAt: "2026-12-07T12:00:00Z", memberCount: 2, joined: true)
        let root = Message(id: "m1", channelId: "c1", author: alice, text: "Root post", createdAt: "2026-12-07T12:01:00Z", reactions: [])
        api.channels = [builds]
        api.history = HistoryResponse(messages: [root], before: nil)

        let tokenStore = MemoryTokenStore()
        tokenStore.token = "tok_test"
        let store = ChatStore(api: api, tokenStore: tokenStore, cache: MemoryCache())
        await store.syncAndConnect()
        store.stopEventStream()

        let reply = Message(
            id: "m2",
            channelId: "c1",
            author: bob,
            text: "Thread only",
            createdAt: "2026-12-07T12:02:00Z",
            threadId: "m1",
            alsoSend: false,
            threadParent: ThreadParent(id: "m1", author: alice, excerpt: "Root post"),
            reactions: []
        )
        let broadcast = Message(
            id: "m3",
            channelId: "c1",
            author: bob,
            text: "Broadcast reply",
            createdAt: "2026-12-07T12:03:00Z",
            threadId: "m1",
            alsoSend: true,
            threadParent: ThreadParent(id: "m1", author: alice, excerpt: "Root post"),
            reactions: []
        )
        api.threadResponse = ThreadResponse(parent: root, messages: [reply], before: nil, after: nil)
        try await store.fetchThread(rootId: "m1", reset: true)
        XCTAssertEqual(store.repliesByThread["m1"]?.map(\.id), ["m2"])
        XCTAssertEqual(store.messagesByChannel["c1"]?.map(\.id), ["m1"])

        store.upsert(message: broadcast)
        XCTAssertEqual(store.repliesByThread["m1"]?.map(\.id), ["m2", "m3"])
        XCTAssertEqual(store.messagesByChannel["c1"]?.map(\.id), ["m1", "m3"])

        let rootWithThread = Message(
            id: "m1",
            channelId: "c1",
            author: alice,
            text: "Root post",
            createdAt: "2026-12-07T12:01:00Z",
            thread: ThreadSummary(count: 2, lastReplyAt: "2026-12-07T12:03:00Z", participants: [bob]),
            reactions: []
        )
        let nextSameAuthor = Message(
            id: "m4",
            channelId: "c1",
            author: alice,
            text: "Follow-up",
            createdAt: "2026-12-07T12:02:00Z",
            reactions: []
        )
        XCTAssertFalse(MessageRowView.isContinuation(nextSameAuthor, after: rootWithThread))
        XCTAssertTrue(MessageRowView.isContinuation(reply, after: Message(id: "m1b", channelId: "c1", author: bob, text: "First reply", createdAt: "2026-12-07T12:01:30Z", threadId: "m1", reactions: []), inThread: true))
    }

    func testMentionTextLinksSafeURLsWithoutSplittingAtMentions() {
        let alice = Mention(id: "u1", username: "alice")
        let attr = MessageRowView.mentionText(
            "@alice see (https://example.com/guide/) and https://mastodon.social/@alice/1.",
            mentions: [alice],
            me: "u1"
        )
        let links = attr.runs.compactMap { run -> (String, String)? in
            guard let url = run.link else { return nil }
            return (String(attr[run.range].characters), url.absoluteString)
        }
        XCTAssertEqual(links.map(\.0), ["https://example.com/guide/", "https://mastodon.social/@alice/1"])
        XCTAssertEqual(links.map(\.1), ["https://example.com/guide/", "https://mastodon.social/@alice/1"])

        let highlightedMentions = attr.runs.compactMap { run -> String? in
            guard run.backgroundColor != nil else { return nil }
            return String(attr[run.range].characters)
        }
        XCTAssertEqual(highlightedMentions, ["@alice"])
    }
}
