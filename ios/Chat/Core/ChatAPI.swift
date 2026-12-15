// The operations and payloads specific to Hello.
import Foundation

public protocol ChatAPI: Sendable {
    func getVersion(baseURL: URL) async throws -> VersionResponse
    func signUp(baseURL: URL, username: String, password: String, label: String) async throws -> AuthResponse
    func signIn(baseURL: URL, username: String, password: String, label: String) async throws -> AuthResponse
    func getMe(baseURL: URL, token: String) async throws -> MeResponse
    func signOut(baseURL: URL, token: String) async throws
    func getSessions(baseURL: URL, token: String) async throws -> [SessionInfo]
    func revokeSession(baseURL: URL, token: String, id: String) async throws
    func revokeOtherSessions(baseURL: URL, token: String) async throws
    func changePassword(baseURL: URL, token: String, current: String, password: String) async throws
    func createPairingCode(baseURL: URL, token: String, readOnly: Bool, expiresInDays: Int?) async throws -> PairingCodeResponse
    func getChannels(baseURL: URL, token: String, query: String?) async throws -> [Channel]
    func getEmoji(baseURL: URL, token: String) async throws -> [CustomEmoji]
    func createChannel(baseURL: URL, token: String, name: String, isPrivate: Bool) async throws -> Channel
    func addMember(baseURL: URL, token: String, channelId: String, username: String) async throws -> Channel
    func renameChannel(baseURL: URL, token: String, id: String, name: String) async throws -> Channel
    func joinChannel(baseURL: URL, token: String, id: String) async throws -> Channel
    func leaveChannel(baseURL: URL, token: String, id: String) async throws -> Channel
    func getMessages(baseURL: URL, token: String, channelId: String, before: String?, after: String?, around: String?, limit: Int) async throws -> HistoryResponse
    func getReplies(baseURL: URL, token: String, messageId: String, before: String?, after: String?, around: String?, limit: Int) async throws -> ThreadResponse
    func markChannelRead(baseURL: URL, token: String, channelId: String, messageId: String?, unreadFrom: String?) async throws -> ChannelReadResponse
    func markThreadRead(baseURL: URL, token: String, messageId: String, upToMessageId: String?, unreadFrom: String?) async throws -> ThreadReadResponse
    func search(baseURL: URL, token: String, query: String, offset: Int) async throws -> SearchResponse
    func getPins(baseURL: URL, token: String, channelId: String) async throws -> [Message]
    func getMembers(baseURL: URL, token: String, channelId: String) async throws -> [User]
    func uploadFile(baseURL: URL, token: String, data: Data, name: String) async throws -> Attachment
    func postMessage(baseURL: URL, token: String, channelId: String, text: String, files: [Attachment], threadId: String?, alsoSend: Bool, nonce: String) async throws -> Message
    func getMessage(baseURL: URL, token: String, messageId: String) async throws -> Message
    func editMessage(baseURL: URL, token: String, messageId: String, text: String, files: [Attachment]) async throws -> Message
    func deleteMessage(baseURL: URL, token: String, messageId: String) async throws -> Message
    func pinMessage(baseURL: URL, token: String, messageId: String) async throws -> Message
    func unpinMessage(baseURL: URL, token: String, messageId: String) async throws -> Message
    func putReaction(baseURL: URL, token: String, messageId: String, emoji: String) async throws -> Message
    func deleteReaction(baseURL: URL, token: String, messageId: String, emoji: String) async throws -> Message
    func getChanges(baseURL: URL, token: String, since: Int) async throws -> ChangesResponse
    func registerAPNSPush(baseURL: URL, token: String, deviceToken: String, sandbox: Bool) async throws
    func getStatus(baseURL: URL, token: String) async throws -> Status?
    func setStatus(baseURL: URL, token: String, request: SetStatusRequest) async throws -> Status?
    func clearStatus(baseURL: URL, token: String) async throws
    func setPhoto(baseURL: URL, token: String, file: String) async throws -> User
    func removePhoto(baseURL: URL, token: String) async throws
    func getUser(baseURL: URL, token: String, username: String) async throws -> User
    func updateProfile(baseURL: URL, token: String, request: UpdateProfileRequest) async throws -> User
    func unregisterPush(baseURL: URL, token: String) async throws
    func sendTestPush(baseURL: URL, token: String, sessionId: String) async throws -> TestPushResponse
    func streamEvents(baseURL: URL, token: String, since: Int) -> AsyncThrowingStream<SSEEvent, Error>
}

public typealias LiveChatAPI = APIClient

extension APIClient: ChatAPI {
    public func signUp(baseURL: URL, username: String, password: String, label: String) async throws -> AuthResponse {
        try await request(
            baseURL: baseURL,
            method: "POST",
            path: "/api/users",
            token: nil,
            body: AuthRequest(username: username, password: password, label: label),
            retrySafe: false
        )
    }

    public func signIn(baseURL: URL, username: String, password: String, label: String) async throws -> AuthResponse {
        try await request(
            baseURL: baseURL,
            method: "POST",
            path: "/api/sessions",
            token: nil,
            body: AuthRequest(username: username, password: password, label: label),
            retrySafe: false
        )
    }

    public func getMe(baseURL: URL, token: String) async throws -> MeResponse {
        try await request(baseURL: baseURL, method: "GET", path: "/api/me", token: token, retrySafe: true)
    }

    public func changePassword(baseURL: URL, token: String, current: String, password: String) async throws {
        try await requestNoContent(
            baseURL: baseURL,
            method: "PUT",
            path: "/api/me/password",
            token: token,
            body: ChangePasswordRequest(current: current, password: password),
            retrySafe: false
        )
    }

    public func getStatus(baseURL: URL, token: String) async throws -> Status? {
        let resp: StatusResponse = try await request(baseURL: baseURL, method: "GET", path: "/api/me/status", token: token, retrySafe: true)
        return resp.status
    }

    public func setStatus(baseURL: URL, token: String, request body: SetStatusRequest) async throws -> Status? {
        let resp: StatusResponse = try await request(
            baseURL: baseURL,
            method: "PUT",
            path: "/api/me/status",
            token: token,
            body: body,
            retrySafe: true
        )
        return resp.status
    }

    public func clearStatus(baseURL: URL, token: String) async throws {
        try await requestNoContent(baseURL: baseURL, method: "DELETE", path: "/api/me/status", token: token, retrySafe: true)
    }

    public func setPhoto(baseURL: URL, token: String, file: String) async throws -> User {
        let resp: UserResponse = try await request(
            baseURL: baseURL,
            method: "PUT",
            path: "/api/me/photo",
            token: token,
            body: SetPhotoRequest(file: file),
            retrySafe: true
        )
        return resp.user
    }

    public func removePhoto(baseURL: URL, token: String) async throws {
        try await requestNoContent(baseURL: baseURL, method: "DELETE", path: "/api/me/photo", token: token, retrySafe: true)
    }

    public func getUser(baseURL: URL, token: String, username: String) async throws -> User {
        let encoded = encodePathSegment(username)
        let resp: UserResponse = try await request(
            baseURL: baseURL,
            method: "GET",
            path: "/api/users/\(encoded)",
            token: token,
            retrySafe: true
        )
        return resp.user
    }

    public func updateProfile(baseURL: URL, token: String, request body: UpdateProfileRequest) async throws -> User {
        let resp: UserResponse = try await request(
            baseURL: baseURL,
            method: "PUT",
            path: "/api/me/profile",
            token: token,
            body: body,
            retrySafe: true
        )
        return resp.user
    }

    public func getChannels(baseURL: URL, token: String, query: String?) async throws -> [Channel] {
        var items: [URLQueryItem] = []
        if let query, !query.isEmpty {
            items.append(URLQueryItem(name: "q", value: query))
        }
        let resp: ChannelsResponse = try await request(
            baseURL: baseURL,
            method: "GET",
            path: "/api/channels",
            queryItems: items,
            token: token,
            retrySafe: true
        )
        return resp.channels
    }

    public func getEmoji(baseURL: URL, token: String) async throws -> [CustomEmoji] {
        let resp: EmojiResponse = try await request(
            baseURL: baseURL,
            method: "GET",
            path: "/api/emoji",
            token: token,
            retrySafe: true
        )
        return resp.emoji
    }

    public func createChannel(baseURL: URL, token: String, name: String, isPrivate: Bool) async throws -> Channel {
        try await request(
            baseURL: baseURL,
            method: "POST",
            path: "/api/channels",
            token: token,
            body: CreateChannelRequest(name: name, private: isPrivate),
            retrySafe: false
        )
    }

    public func addMember(baseURL: URL, token: String, channelId: String, username: String) async throws -> Channel {
        let encoded = encodePathSegment(channelId)
        return try await request(
            baseURL: baseURL,
            method: "POST",
            path: "/api/channels/\(encoded)/members",
            token: token,
            body: AddMemberRequest(username: username),
            retrySafe: true
        )
    }

    public func renameChannel(baseURL: URL, token: String, id: String, name: String) async throws -> Channel {
        let encoded = encodePathSegment(id)
        return try await request(
            baseURL: baseURL,
            method: "PATCH",
            path: "/api/channels/\(encoded)",
            token: token,
            body: RenameChannelRequest(name: name),
            retrySafe: true
        )
    }

    public func joinChannel(baseURL: URL, token: String, id: String) async throws -> Channel {
        let encoded = encodePathSegment(id)
        return try await request(baseURL: baseURL, method: "PUT", path: "/api/channels/\(encoded)/members/me", token: token, retrySafe: true)
    }

    public func leaveChannel(baseURL: URL, token: String, id: String) async throws -> Channel {
        let encoded = encodePathSegment(id)
        return try await request(baseURL: baseURL, method: "DELETE", path: "/api/channels/\(encoded)/members/me", token: token, retrySafe: true)
    }

    public func getMessages(
        baseURL: URL,
        token: String,
        channelId: String,
        before: String?,
        after: String? = nil,
        around: String? = nil,
        limit: Int = 50
    ) async throws -> HistoryResponse {
        let encoded = encodePathSegment(channelId)
        var items = [URLQueryItem(name: "limit", value: String(limit))]
        for (name, value) in [("before", before), ("after", after), ("around", around)] {
            if let value { items.append(URLQueryItem(name: name, value: value)) }
        }
        return try await request(
            baseURL: baseURL,
            method: "GET",
            path: "/api/channels/\(encoded)/messages",
            queryItems: items,
            token: token,
            retrySafe: true
        )
    }

    public func getReplies(
        baseURL: URL,
        token: String,
        messageId: String,
        before: String?,
        after: String?,
        around: String?,
        limit: Int
    ) async throws -> ThreadResponse {
        let encoded = encodePathSegment(messageId)
        var items: [URLQueryItem] = [URLQueryItem(name: "limit", value: String(limit))]
        if let before { items.append(URLQueryItem(name: "before", value: before)) }
        if let after { items.append(URLQueryItem(name: "after", value: after)) }
        if let around { items.append(URLQueryItem(name: "around", value: around)) }
        return try await request(
            baseURL: baseURL,
            method: "GET",
            path: "/api/messages/\(encoded)/replies",
            queryItems: items,
            token: token,
            retrySafe: true
        )
    }

    public func markChannelRead(baseURL: URL, token: String, channelId: String, messageId: String?, unreadFrom: String?) async throws -> ChannelReadResponse {
        try await request(
            baseURL: baseURL,
            method: "PUT",
            path: "/api/channels/\(encodePathSegment(channelId))/read",
            token: token,
            body: ReadPositionRequest(messageId: messageId, unreadFrom: unreadFrom),
            retrySafe: true
        )
    }

    public func markThreadRead(baseURL: URL, token: String, messageId: String, upToMessageId: String?, unreadFrom: String?) async throws -> ThreadReadResponse {
        try await request(
            baseURL: baseURL,
            method: "PUT",
            path: "/api/messages/\(encodePathSegment(messageId))/read",
            token: token,
            body: ReadPositionRequest(messageId: upToMessageId, unreadFrom: unreadFrom),
            retrySafe: true
        )
    }

    public func search(baseURL: URL, token: String, query: String, offset: Int) async throws -> SearchResponse {
        try await request(
            baseURL: baseURL,
            method: "GET",
            path: "/api/search",
            queryItems: [URLQueryItem(name: "q", value: query), URLQueryItem(name: "offset", value: String(offset))],
            token: token,
            retrySafe: true
        )
    }

    public func getPins(baseURL: URL, token: String, channelId: String) async throws -> [Message] {
        let encoded = encodePathSegment(channelId)
        let response: PinsResponse = try await request(
            baseURL: baseURL,
            method: "GET",
            path: "/api/channels/\(encoded)/pins",
            token: token,
            retrySafe: true
        )
        return response.messages
    }

    public func getMembers(baseURL: URL, token: String, channelId: String) async throws -> [User] {
        struct Members: Decodable { let members: [User] }
        let encoded = encodePathSegment(channelId)
        let response: Members = try await request(
            baseURL: baseURL, method: "GET", path: "/api/channels/\(encoded)/members", token: token, retrySafe: true)
        return response.members
    }

    public func uploadFile(baseURL: URL, token: String, data: Data, name: String) async throws -> Attachment {
        let response = try await perform(
            baseURL: baseURL,
            method: "POST",
            path: "/api/files",
            queryItems: [URLQueryItem(name: "name", value: name)],
            token: token,
            bodyData: data,
            contentType: "application/octet-stream",
            retrySafe: false
        )
        do {
            return try ASON.decode(Attachment.self, from: response)
        } catch {
            throw APIError.decoding(error.localizedDescription)
        }
    }

    public func postMessage(
        baseURL: URL,
        token: String,
        channelId: String,
        text: String,
        files: [Attachment],
        threadId: String?,
        alsoSend: Bool,
        nonce: String
    ) async throws -> Message {
        let encoded = encodePathSegment(channelId)
        // Retrying with the same client nonce is idempotent by contract.
        return try await request(
            baseURL: baseURL,
            method: "POST",
            path: "/api/channels/\(encoded)/messages",
            token: token,
            body: PostMessageRequest(
                text: text,
                files: files,
                threadId: threadId,
                alsoSend: threadId != nil && alsoSend ? true : nil,
                nonce: nonce
            ),
            retrySafe: true
        )
    }

    public func editMessage(baseURL: URL, token: String, messageId: String, text: String, files: [Attachment]) async throws -> Message {
        let encoded = encodePathSegment(messageId)
        return try await request(
            baseURL: baseURL,
            method: "PATCH",
            path: "/api/messages/\(encoded)",
            token: token,
            body: EditMessageRequest(text: text, files: files),
            retrySafe: true
        )
    }

    public func getMessage(baseURL: URL, token: String, messageId: String) async throws -> Message {
        let encoded = encodePathSegment(messageId)
        return try await request(
            baseURL: baseURL,
            method: "GET",
            path: "/api/messages/\(encoded)",
            token: token,
            retrySafe: true
        )
    }

    public func deleteMessage(baseURL: URL, token: String, messageId: String) async throws -> Message {
        let encoded = encodePathSegment(messageId)
        return try await request(
            baseURL: baseURL,
            method: "DELETE",
            path: "/api/messages/\(encoded)",
            token: token,
            retrySafe: true
        )
    }

    public func pinMessage(baseURL: URL, token: String, messageId: String) async throws -> Message {
        let encoded = encodePathSegment(messageId)
        return try await request(
            baseURL: baseURL,
            method: "PUT",
            path: "/api/messages/\(encoded)/pin",
            token: token,
            retrySafe: true
        )
    }

    public func unpinMessage(baseURL: URL, token: String, messageId: String) async throws -> Message {
        let encoded = encodePathSegment(messageId)
        return try await request(
            baseURL: baseURL,
            method: "DELETE",
            path: "/api/messages/\(encoded)/pin",
            token: token,
            retrySafe: true
        )
    }

    public func putReaction(baseURL: URL, token: String, messageId: String, emoji: String) async throws -> Message {
        let m = encodePathSegment(messageId)
        let e = encodePathSegment(emoji)
        return try await request(baseURL: baseURL, method: "PUT", path: "/api/messages/\(m)/reactions/\(e)", token: token, retrySafe: true)
    }

    public func deleteReaction(baseURL: URL, token: String, messageId: String, emoji: String) async throws -> Message {
        let m = encodePathSegment(messageId)
        let e = encodePathSegment(emoji)
        return try await request(baseURL: baseURL, method: "DELETE", path: "/api/messages/\(m)/reactions/\(e)", token: token, retrySafe: true)
    }

    public func getChanges(baseURL: URL, token: String, since: Int) async throws -> ChangesResponse {
        try await request(
            baseURL: baseURL,
            method: "GET",
            path: "/api/changes",
            queryItems: [URLQueryItem(name: "since", value: String(since))],
            token: token,
            retrySafe: true
        )
    }
}
