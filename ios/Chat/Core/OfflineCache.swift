// Persist chat state locally as ASON so the app opens on the last known state before the network answers.

import Foundation

public struct CachedState: Codable, Equatable, Sendable {
    public var serverURL: String
    public var currentUser: User?
    public var channels: [Channel]
    public var messagesByChannel: [String: [Message]]
    public var beforeCursorByChannel: [String: String]
    public var lastSeq: Int
    public var selectedChannelId: String?
    public var use24HourClock: Bool

    public init(
        serverURL: String = OfflineCache.defaultServerURL,
        currentUser: User? = nil,
        channels: [Channel] = [],
        messagesByChannel: [String: [Message]] = [:],
        beforeCursorByChannel: [String: String] = [:],
        lastSeq: Int = 0,
        selectedChannelId: String? = nil,
        use24HourClock: Bool = TimeFormatting.deviceUses24HourClock()
    ) {
        self.serverURL = serverURL
        self.currentUser = currentUser
        self.channels = channels
        self.messagesByChannel = messagesByChannel
        self.beforeCursorByChannel = beforeCursorByChannel
        self.lastSeq = lastSeq
        self.selectedChannelId = selectedChannelId
        self.use24HourClock = use24HourClock
    }
}

public protocol OfflineCaching: Sendable {
    func load() -> CachedState?
    func save(_ state: CachedState)
    func clearChatData(keepingServerURL serverURL: String, use24HourClock: Bool)
}

public final class OfflineCache: OfflineCaching {
    public static let defaultServerURL = "http://127.0.0.1:4040"
    private let fileURL: URL

    public init(fileURL: URL? = nil) {
        if let fileURL {
            self.fileURL = fileURL
        } else {
            let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
                ?? FileManager.default.temporaryDirectory
            let dir = base.appendingPathComponent("Chat", isDirectory: true)
            try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            self.fileURL = dir.appendingPathComponent("cache.ason")
        }
    }

    public func load() -> CachedState? {
        guard let data = try? Data(contentsOf: fileURL) else { return nil }
        return try? ASON.decode(CachedState.self, from: data)
    }

    public func save(_ state: CachedState) {
        let dir = fileURL.deletingLastPathComponent()
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        guard let data = try? ASON.encode(state) else { return }
        try? data.write(to: fileURL, options: .atomic)
    }

    public func clearChatData(keepingServerURL serverURL: String, use24HourClock: Bool) {
        save(CachedState(serverURL: serverURL, use24HourClock: use24HourClock))
    }
}
