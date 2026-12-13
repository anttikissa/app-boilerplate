// Communicate with the chat server over HTTP (using ASON) and Server-Sent Events.

import Foundation

public enum APIError: Error, LocalizedError, Equatable, Sendable {
    case invalidURL(String)
    case network(String)
    case server(status: Int, code: String, message: String, field: String?)
    case rateLimited(retryAfter: TimeInterval, message: String)
    case unavailable(retryAfter: TimeInterval, message: String)
    case decoding(String)

    public var errorDescription: String? {
        switch self {
        case .invalidURL(let url):
            return "Invalid server address: \(url)"
        case .network(let msg):
            return msg
        case .server(_, _, let message, _):
            return message
        case .rateLimited(_, let message):
            return message
        case .unavailable(_, let message):
            return message
        case .decoding(let msg):
            return "Could not read server response: \(msg)"
        }
    }

    public var isUnauthenticated: Bool {
        if case .server(let status, _, _, _) = self {
            return status == 401
        }
        return false
    }

    public var fieldName: String? {
        if case .server(_, _, _, let field) = self {
            return field
        }
        return nil
    }
}

public enum SSEEvent: Equatable, Sendable {
    case hello(VersionResponse)
    case change(ChangeEvent)
}

/// Incremental byte-level Server-Sent Events parser.
/// Never use `URLSession.AsyncBytes.lines` for SSE because Foundation's AsyncLineSequence skips empty lines.
public struct SSEParser: Sendable {
    private var lineBytes: [UInt8] = []
    private var eventName: String?
    private var dataLines: [String] = []

    public init() {}

    public mutating func feed(_ byte: UInt8) -> SSEEvent? {
        guard byte == 0x0A else {
            lineBytes.append(byte)
            return nil
        }
        if lineBytes.last == 0x0D {
            lineBytes.removeLast()
        }
        let line = String(decoding: lineBytes, as: UTF8.self)
        lineBytes.removeAll(keepingCapacity: true)

        if line.isEmpty {
            defer {
                eventName = nil
                dataLines.removeAll(keepingCapacity: true)
            }
            guard !dataLines.isEmpty else { return nil }
            let payload = dataLines.joined(separator: "\n")
            let name = eventName ?? "message"
            if name == "hello" {
                if let hello = try? ASON.decode(VersionResponse.self, from: payload) {
                    return .hello(hello)
                }
            } else {
                if let change = try? ASON.decode(ChangeEvent.self, from: payload) {
                    return .change(change)
                }
            }
            return nil
        }

        if line.hasPrefix(":") {
            return nil
        }
        if line.hasPrefix("event:") {
            eventName = String(line.dropFirst(6)).trimmingCharacters(in: .whitespaces)
        } else if line.hasPrefix("data:") {
            var value = String(line.dropFirst(5))
            if value.hasPrefix(" ") { value.removeFirst() }
            dataLines.append(value)
        }
        return nil
    }
}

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

public final class LiveChatAPI: ChatAPI {
    private let session: URLSession
    private let streamSession: URLSession

    public init() {
        let config = URLSessionConfiguration.default
        config.timeoutIntervalForRequest = 15
        config.timeoutIntervalForResource = 30
        self.session = URLSession(configuration: config)

        let sseConfig = URLSessionConfiguration.default
        sseConfig.timeoutIntervalForRequest = 300
        sseConfig.timeoutIntervalForResource = 0
        self.streamSession = URLSession(configuration: sseConfig)
    }

    public func getVersion(baseURL: URL) async throws -> VersionResponse {
        try await request(baseURL: baseURL, method: "GET", path: "/api/version", token: nil, retrySafe: true)
    }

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

    public func signOut(baseURL: URL, token: String) async throws {
        try await requestNoContent(baseURL: baseURL, method: "DELETE", path: "/api/sessions/current", token: token, retrySafe: true)
    }

    public func getSessions(baseURL: URL, token: String) async throws -> [SessionInfo] {
        let resp: SessionsResponse = try await request(baseURL: baseURL, method: "GET", path: "/api/sessions", token: token, retrySafe: true)
        return resp.sessions
    }

    public func revokeSession(baseURL: URL, token: String, id: String) async throws {
        let encoded = encodePathSegment(id)
        try await requestNoContent(baseURL: baseURL, method: "DELETE", path: "/api/sessions/\(encoded)", token: token, retrySafe: true)
    }

    public func revokeOtherSessions(baseURL: URL, token: String) async throws {
        try await requestNoContent(baseURL: baseURL, method: "DELETE", path: "/api/sessions", token: token, retrySafe: true)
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

    public func createPairingCode(baseURL: URL, token: String, readOnly: Bool, expiresInDays: Int?) async throws -> PairingCodeResponse {
        try await request(
            baseURL: baseURL,
            method: "POST",
            path: "/api/pairing-codes",
            token: token,
            body: CreatePairingCodeRequest(readOnly: readOnly, expiresInDays: expiresInDays),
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

    public func registerAPNSPush(baseURL: URL, token: String, deviceToken: String, sandbox: Bool) async throws {
        try await requestNoContent(
            baseURL: baseURL,
            method: "PUT",
            path: "/api/sessions/current/push",
            token: token,
            body: RegisterAPNSPushRequest(apns: .init(token: deviceToken, sandbox: sandbox)),
            retrySafe: true
        )
    }

    public func unregisterPush(baseURL: URL, token: String) async throws {
        try await requestNoContent(baseURL: baseURL, method: "DELETE", path: "/api/sessions/current/push", token: token, retrySafe: true)
    }

    public func sendTestPush(baseURL: URL, token: String, sessionId: String) async throws -> TestPushResponse {
        let encoded = encodePathSegment(sessionId)
        return try await request(baseURL: baseURL, method: "POST", path: "/api/sessions/\(encoded)/test-push", token: token, retrySafe: false)
    }

    public func streamEvents(baseURL: URL, token: String, since: Int) -> AsyncThrowingStream<SSEEvent, Error> {
        let url = buildURL(baseURL: baseURL, path: "/api/events", queryItems: [URLQueryItem(name: "since", value: String(since))])
        let streamSession = self.streamSession
        return AsyncThrowingStream { continuation in
            let task = Task {
                do {
                    guard let url else {
                        continuation.finish(throwing: APIError.invalidURL(baseURL.absoluteString))
                        return
                    }
                    var req = URLRequest(url: url)
                    req.httpMethod = "GET"
                    req.setValue("text/event-stream", forHTTPHeaderField: "Accept")
                    req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
                    if since > 0 {
                        req.setValue(String(since), forHTTPHeaderField: "Last-Event-ID")
                    }

                    let (bytes, response) = try await streamSession.bytes(for: req)
                    guard let http = response as? HTTPURLResponse else {
                        continuation.finish(throwing: APIError.network("Invalid stream response."))
                        return
                    }
                    if http.statusCode == 401 {
                        continuation.finish(throwing: APIError.server(status: 401, code: "unauthenticated", message: "Your session has expired. Sign in again.", field: nil))
                        return
                    }
                    if http.statusCode == 429 || http.statusCode == 503 {
                        let retryAfter = parseRetryAfter(http) ?? 2
                        continuation.finish(throwing: http.statusCode == 429
                            ? APIError.rateLimited(retryAfter: retryAfter, message: "Too many requests.")
                            : APIError.unavailable(retryAfter: retryAfter, message: "Server is restarting."))
                        return
                    }
                    guard (200...299).contains(http.statusCode) else {
                        continuation.finish(throwing: APIError.network("Event stream failed (HTTP \(http.statusCode))."))
                        return
                    }

                    var parser = SSEParser()
                    for try await byte in bytes {
                        if Task.isCancelled { break }
                        if let event = parser.feed(byte) {
                            continuation.yield(event)
                        }
                    }
                    continuation.finish()
                } catch {
                    if !Task.isCancelled {
                        continuation.finish(throwing: error)
                    } else {
                        continuation.finish()
                    }
                }
            }
            continuation.onTermination = { _ in
                task.cancel()
            }
        }
    }

    // MARK: - Helpers

    public static func buildURL(baseURL: URL, path: String, queryItems: [URLQueryItem] = []) -> URL? {
        var components = URLComponents(url: baseURL, resolvingAgainstBaseURL: false)
        let rawBase = components?.percentEncodedPath ?? ""
        let basePath = rawBase.hasSuffix("/") ? String(rawBase.dropLast()) : rawBase
        components?.percentEncodedPath = basePath + path
        if !queryItems.isEmpty {
            components?.queryItems = queryItems
        }
        return components?.url
    }

    public static func encodePathSegment(_ value: String) -> String {
        var allowed = CharacterSet.urlPathAllowed
        allowed.remove(charactersIn: "/?#%+")
        return value.addingPercentEncoding(withAllowedCharacters: allowed) ?? value
    }

    private func buildURL(baseURL: URL, path: String, queryItems: [URLQueryItem] = []) -> URL? {
        Self.buildURL(baseURL: baseURL, path: path, queryItems: queryItems)
    }

    private func encodePathSegment(_ value: String) -> String {
        Self.encodePathSegment(value)
    }

    private func request<Response: Decodable>(
        baseURL: URL,
        method: String,
        path: String,
        queryItems: [URLQueryItem] = [],
        token: String?,
        retrySafe: Bool
    ) async throws -> Response {
        let data = try await perform(
            baseURL: baseURL,
            method: method,
            path: path,
            queryItems: queryItems,
            token: token,
            bodyData: nil,
            retrySafe: retrySafe
        )
        do {
            return try ASON.decode(Response.self, from: data)
        } catch {
            throw APIError.decoding(error.localizedDescription)
        }
    }

    private func request<Body: Encodable, Response: Decodable>(
        baseURL: URL,
        method: String,
        path: String,
        queryItems: [URLQueryItem] = [],
        token: String?,
        body: Body,
        retrySafe: Bool
    ) async throws -> Response {
        let encoded = try ASON.encode(body)
        let data = try await perform(
            baseURL: baseURL,
            method: method,
            path: path,
            queryItems: queryItems,
            token: token,
            bodyData: encoded,
            retrySafe: retrySafe
        )
        do {
            return try ASON.decode(Response.self, from: data)
        } catch {
            throw APIError.decoding(error.localizedDescription)
        }
    }

    private func requestNoContent(
        baseURL: URL,
        method: String,
        path: String,
        token: String?,
        retrySafe: Bool
    ) async throws {
        _ = try await perform(
            baseURL: baseURL,
            method: method,
            path: path,
            queryItems: [],
            token: token,
            bodyData: nil,
            retrySafe: retrySafe
        )
    }

    private func requestNoContent<Body: Encodable>(
        baseURL: URL,
        method: String,
        path: String,
        token: String?,
        body: Body,
        retrySafe: Bool
    ) async throws {
        let encoded = try ASON.encode(body)
        _ = try await perform(
            baseURL: baseURL,
            method: method,
            path: path,
            queryItems: [],
            token: token,
            bodyData: encoded,
            retrySafe: retrySafe
        )
    }

    private func perform(
        baseURL: URL,
        method: String,
        path: String,
        queryItems: [URLQueryItem],
        token: String?,
        bodyData: Data?,
        contentType: String = "application/ason",
        retrySafe: Bool
    ) async throws -> Data {
        guard let url = buildURL(baseURL: baseURL, path: path, queryItems: queryItems) else {
            throw APIError.invalidURL(baseURL.absoluteString)
        }

        let maxAttempts = retrySafe ? 3 : 1
        var attempt = 0

        while true {
            attempt += 1
            var req = URLRequest(url: url)
            req.httpMethod = method
            req.setValue("application/ason", forHTTPHeaderField: "Accept")
            if let token {
                req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
            }
            if let bodyData {
                req.setValue(contentType, forHTTPHeaderField: "Content-Type")
                req.httpBody = bodyData
            }

            do {
                let (data, response) = try await session.data(for: req)
                guard let http = response as? HTTPURLResponse else {
                    throw APIError.network("Unexpected server response.")
                }

                if (200...299).contains(http.statusCode) {
                    return data
                }

                let decodedError = try? ASON.decode(APIErrorBody.self, from: data)
                let fallbackMessage = decodedError?.message ?? HTTPURLResponse.localizedString(forStatusCode: http.statusCode)

                if http.statusCode == 429 || http.statusCode == 503 {
                    let retryAfter = parseRetryAfter(http) ?? (http.statusCode == 503 ? 0.5 : 2.0)
                    if attempt < maxAttempts {
                        let clamped = min(max(retryAfter, 0.2), 10.0)
                        try await Task.sleep(nanoseconds: UInt64(clamped * 1_000_000_000))
                        continue
                    }
                    if http.statusCode == 429 {
                        throw APIError.rateLimited(retryAfter: retryAfter, message: fallbackMessage)
                    } else {
                        throw APIError.unavailable(retryAfter: retryAfter, message: fallbackMessage)
                    }
                }

                throw APIError.server(
                    status: http.statusCode,
                    code: decodedError?.error ?? "http_\(http.statusCode)",
                    message: fallbackMessage,
                    field: decodedError?.field
                )
            } catch let error as APIError {
                throw error
            } catch is CancellationError {
                throw CancellationError()
            } catch {
                if attempt < maxAttempts {
                    try await Task.sleep(nanoseconds: UInt64(attempt) * 400_000_000)
                    continue
                }
                throw APIError.network(error.localizedDescription)
            }
        }
    }

    private func parseRetryAfter(_ response: HTTPURLResponse) -> TimeInterval? {
        guard let header = response.value(forHTTPHeaderField: "Retry-After")?.trimmingCharacters(in: .whitespaces) else {
            return nil
        }
        return TimeInterval(header)
    }
}
