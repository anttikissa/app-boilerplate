// Shared HTTP, session, push and live event support.

import Foundation

public enum SessionKind: String, Codable, Equatable, Sendable {
    case device
    case agent
}

public enum PushKind: String, Codable, Equatable, Sendable {
    case web
    case apns
}

public struct SessionInfo: Codable, Equatable, Identifiable, Sendable {
    public let id: String
    public let kind: SessionKind
    public let label: String
    public let createdAt: String
    public let lastUsedAt: String
    public let current: Bool
    public let readOnly: Bool
    public let expiresAt: String?
    public let push: PushKind?
}

public struct APIErrorBody: Codable, Equatable, Sendable {
    public let error: String
    public let message: String
    public let field: String?
}

public struct SessionsResponse: Codable, Equatable, Sendable {
    public let sessions: [SessionInfo]
}

public struct VersionResponse: Codable, Equatable, Sendable {
    public let version: String
    public let seq: Int
}

public struct PairingCodeResponse: Codable, Equatable, Sendable {
    public let code: String
    public let expiresAt: String
}

public struct TestPushResponse: Codable, Equatable, Sendable {
    public let sent: Bool
}

public struct CreatePairingCodeRequest: Codable, Sendable {
    public let readOnly: Bool
    public let expiresInDays: Int?
}

public struct RegisterAPNSPushRequest: Codable, Sendable {
    public struct APNS: Codable, Sendable {
        public let token: String
        public let sandbox: Bool
    }
    public let apns: APNS
}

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

public final class APIClient: Sendable {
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

    func buildURL(baseURL: URL, path: String, queryItems: [URLQueryItem] = []) -> URL? {
        Self.buildURL(baseURL: baseURL, path: path, queryItems: queryItems)
    }

    func encodePathSegment(_ value: String) -> String {
        Self.encodePathSegment(value)
    }

    func request<Response: Decodable>(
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

    func request<Body: Encodable, Response: Decodable>(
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

    func requestNoContent(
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

    func requestNoContent<Body: Encodable>(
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

    func perform(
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
