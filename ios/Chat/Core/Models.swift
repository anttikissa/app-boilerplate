// Shared chat API models matching shared/chat.ts and the HTTP/SSE contract.

import Foundation

public struct ProfileField: Codable, Equatable, Hashable, Sendable {
    public var label: String
    public var value: String

    public init(label: String, value: String) {
        self.label = label
        self.value = value
    }
}

public struct User: Codable, Equatable, Identifiable, Sendable {
    public let id: String
    public var username: String
    public var displayName: String?
    public var status: Status?
    /// The small profile photo for avatars, served at /files/<photo>.
    public var photo: String?
    /// The large profile photo for the profile page and zoom; only full profiles carry it.
    public var photoLarge: String?
    public var title: String?
    public var timezone: String?
    public var fields: [ProfileField]?

    /// The name shown for a user: the display name, else the username.
    public var name: String { displayName ?? username }

    public init(
        id: String,
        username: String,
        displayName: String? = nil,
        status: Status? = nil,
        photo: String? = nil,
        photoLarge: String? = nil,
        title: String? = nil,
        timezone: String? = nil,
        fields: [ProfileField]? = nil
    ) {
        self.id = id
        self.username = username
        self.displayName = displayName
        self.status = status
        self.photo = photo
        self.photoLarge = photoLarge
        self.title = title
        self.timezone = timezone
        self.fields = fields
    }
}

/// A short note beside a user's name, such as "📍 At booth B12". Clients hide it after expiresAt.
public struct Status: Codable, Equatable, Sendable {
    public let text: String
    public let emoji: String?
    public let expiresAt: String?

    public init(text: String, emoji: String? = nil, expiresAt: String? = nil) {
        self.text = text
        self.emoji = emoji
        self.expiresAt = expiresAt
    }

    /// The emoji to show; 💬 when the status has none.
    public var shownEmoji: String { emoji ?? "💬" }

    public var expiryDate: Date? { expiresAt.flatMap(TimeFormatting.parseISO8601) }

    public func isShown(at now: Date) -> Bool { expiryDate.map { $0 > now } ?? true }
}

public struct Pin: Codable, Equatable, Sendable {
    public let by: User
    public let at: String

    public init(by: User, at: String) {
        self.by = by
        self.at = at
    }
}

public struct Channel: Codable, Equatable, Identifiable, Sendable {
    public let id: String
    public var name: String
    public let createdAt: String
    public var memberCount: Int
    public var pinCount: Int
    public var joined: Bool
    /// Only members see a private channel; it is private from its creation.
    public var isPrivate: Bool
    /// The viewer's read position: the newest read message id, or nil for guests and unjoined channels.
    public var lastReadId: String?
    public var unreadCount: Int
    /// Unread replies in threads the viewer watches.
    public var threadUnreadCount: Int
    public var markedUnread: Bool

    /// "#name", or the bare name for a private channel, which shows a lock instead.
    public var title: String { isPrivate ? name : "#\(name)" }

    enum CodingKeys: String, CodingKey {
        case id, name, createdAt, memberCount, pinCount, joined
        case isPrivate = "private"
        case lastReadId, unreadCount, threadUnreadCount, markedUnread
    }

    public init(
        id: String, name: String, createdAt: String, memberCount: Int, pinCount: Int = 0, joined: Bool, isPrivate: Bool = false,
        lastReadId: String? = nil, unreadCount: Int = 0, threadUnreadCount: Int = 0, markedUnread: Bool = false
    ) {
        self.lastReadId = lastReadId
        self.unreadCount = unreadCount
        self.threadUnreadCount = threadUnreadCount
        self.markedUnread = markedUnread
        self.id = id
        self.name = name
        self.createdAt = createdAt
        self.memberCount = memberCount
        self.pinCount = pinCount
        self.joined = joined
        self.isPrivate = isPrivate
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        name = try c.decode(String.self, forKey: .name)
        createdAt = try c.decode(String.self, forKey: .createdAt)
        memberCount = try c.decode(Int.self, forKey: .memberCount)
        pinCount = try c.decodeIfPresent(Int.self, forKey: .pinCount) ?? 0
        joined = try c.decode(Bool.self, forKey: .joined)
        // An offline cache saved before private channels has no flag.
        isPrivate = try c.decodeIfPresent(Bool.self, forKey: .isPrivate) ?? false
        lastReadId = try c.decodeIfPresent(String.self, forKey: .lastReadId)
        unreadCount = try c.decodeIfPresent(Int.self, forKey: .unreadCount) ?? 0
        threadUnreadCount = try c.decodeIfPresent(Int.self, forKey: .threadUnreadCount) ?? 0
        markedUnread = try c.decodeIfPresent(Bool.self, forKey: .markedUnread) ?? false
    }
}

/// Summary attached to a root message that has at least one non-deleted reply.
public struct ThreadSummary: Codable, Equatable, Sendable {
    public let count: Int
    public let lastReplyAt: String
    /// Unique authors of non-deleted replies, most recent replier first.
    public var participants: [User]
    /// The viewer's unread replies; 0 when the viewer does not watch the thread.
    public var unreadCount: Int
    public var lastReadId: String?
    public var markedUnread: Bool

    public init(count: Int, lastReplyAt: String, participants: [User], unreadCount: Int = 0, lastReadId: String? = nil, markedUnread: Bool = false) {
        self.count = count
        self.lastReplyAt = lastReplyAt
        self.participants = participants
        self.unreadCount = unreadCount
        self.lastReadId = lastReadId
        self.markedUnread = markedUnread
    }

    enum CodingKeys: String, CodingKey {
        case count, lastReplyAt, participants, unreadCount, lastReadId, markedUnread
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        count = try c.decode(Int.self, forKey: .count)
        lastReplyAt = try c.decode(String.self, forKey: .lastReplyAt)
        participants = try c.decode([User].self, forKey: .participants)
        unreadCount = try c.decodeIfPresent(Int.self, forKey: .unreadCount) ?? 0
        lastReadId = try c.decodeIfPresent(String.self, forKey: .lastReadId)
        markedUnread = try c.decodeIfPresent(Bool.self, forKey: .markedUnread) ?? false
    }
}

/// The viewer's read position in one thread.
public struct ThreadRead: Codable, Equatable, Sendable {
    public let channelId: String
    public let threadId: String
    public var lastReadId: String?
    public var unreadCount: Int
    public var markedUnread: Bool

    public init(channelId: String, threadId: String, lastReadId: String?, unreadCount: Int, markedUnread: Bool) {
        self.channelId = channelId
        self.threadId = threadId
        self.lastReadId = lastReadId
        self.unreadCount = unreadCount
        self.markedUnread = markedUnread
    }
}

/// Root message preview attached to thread replies (shown on broadcast replies in the channel).
public struct ThreadParent: Codable, Equatable, Sendable {
    public let id: String
    public var author: User
    public let excerpt: String

    public init(id: String, author: User, excerpt: String) {
        self.id = id
        self.author = author
        self.excerpt = excerpt
    }
}

public struct CustomEmoji: Codable, Equatable, Sendable {
    public let name: String
    public let file: String

    public init(name: String, file: String) {
        self.name = name
        self.file = file
    }
}

public struct Reaction: Codable, Equatable, Identifiable, Sendable {
    public var id: String { emoji }
    public let emoji: String
    public let count: Int
    public let mine: Bool

    /// Extracts the lowercase custom emoji name from ":name:", or nil for standard Unicode emoji.
    public var customEmojiName: String? {
        guard emoji.count >= 3, emoji.hasPrefix(":"), emoji.hasSuffix(":") else { return nil }
        let inner = emoji.dropFirst().dropLast()
        return inner.allSatisfy { $0.isASCII && ($0.isLowercase || $0.isNumber || $0 == "_" || $0 == "+" || $0 == "-") }
            ? String(inner)
            : nil
    }

    public init(emoji: String, count: Int, mine: Bool) {
        self.emoji = emoji
        self.count = count
        self.mine = mine
    }
}

/// An uploaded file on a message; images and videos carry their pixel size. Served at /files/<file>.
public struct Attachment: Codable, Equatable, Hashable, Sendable {
    public let file: String
    public let name: String
    public let size: Int
    public let w: Int?
    public let h: Int?

    public var isVideo: Bool { ["mp4", "m4v", "mov", "webm"].contains((file as NSString).pathExtension) }
    public var isImage: Bool { w != nil && h != nil && !isVideo }

    public init(file: String, name: String, size: Int, w: Int? = nil, h: Int? = nil) {
        self.file = file
        self.name = name
        self.size = size
        self.w = w
        self.h = h
    }
}

/// A user that a message mentions as @username.
public struct Mention: Codable, Equatable, Sendable {
    public let id: String
    public var username: String

    public init(id: String, username: String) {
        self.id = id
        self.username = username
    }
}

/// Finds safe http(s) links and @mentions in message text, as messageParts in shared/chat.ts does.
public enum MessageText {
    /// Safe http(s) URLs, trimmed of trailing sentence punctuation and unmatched closing brackets.
    public static func links(in text: String) -> [(range: Range<String.Index>, url: URL)] {
        let urlPattern = try! NSRegularExpression(pattern: #"(?<![\w])https?://[^\s<>"`]+"#, options: .caseInsensitive)
        let trailingPunct: Set<Character> = [".", ",", ";", ":", "!", "?", "'", "\"", "\u{2019}", "\u{201D}", "\u{00BB}", "\u{2026}"]
        let bracketPairs: [(Character, Character)] = [("(", ")"), ("[", "]"), ("{", "}")]
        var links: [(range: Range<String.Index>, url: URL)] = []
        for match in urlPattern.matches(in: text, range: NSRange(text.startIndex..., in: text)) {
            guard let rawRange = Range(match.range, in: text) else { continue }
            var end = rawRange.upperBound
            while end > rawRange.lowerBound {
                let candidate = text[rawRange.lowerBound..<end]
                guard let last = candidate.last else { break }
                if trailingPunct.contains(last) {
                    end = text.index(before: end)
                    continue
                }
                if let pair = bracketPairs.first(where: { $0.1 == last }) {
                    let opens = candidate.filter { $0 == pair.0 }.count
                    let closes = candidate.filter { $0 == pair.1 }.count
                    if closes > opens {
                        end = text.index(before: end)
                        continue
                    }
                }
                break
            }
            let raw = String(text[rawRange.lowerBound..<end])
            guard let components = URLComponents(string: raw),
                let scheme = components.scheme?.lowercased(),
                scheme == "http" || scheme == "https",
                let host = components.host,
                host.rangeOfCharacter(from: .alphanumerics) != nil,
                !host.hasPrefix("."), !host.hasSuffix("."),
                let url = components.url
            else { continue }
            links.append((rawRange.lowerBound..<end, url))
        }
        return links
    }

    /// Every @username match; group 1 is the name. Matches shared/chat.ts mentionPattern: a period after a
    /// mention ends the sentence.
    public static func mentions(in text: String) -> [NSTextCheckingResult] {
        let pattern = try! NSRegularExpression(
            pattern: #"(?<![\p{L}\p{M}\p{N}_@])@([\p{L}\p{M}\p{N}_.-]{1,20}[\p{L}\p{M}\p{N}_-])(?![\p{L}\p{M}\p{N}_-])"#)
        return pattern.matches(in: text, range: NSRange(text.startIndex..., in: text))
    }
}

public struct Message: Codable, Equatable, Identifiable, Sendable {
    public let id: String
    public let channelId: String
    public var author: User
    /// created, joined, left, added, renamed, pinned or unpinned for a system message; nil for a normal message.
    public let kind: String?
    public var text: String
    public let files: [Attachment]
    public let createdAt: String
    public let editedAt: String?
    public let deletedAt: String?
    public let pinned: Pin?
    /// Non-null for a thread reply: always the root message's id.
    public let threadId: String?
    /// True when a thread reply was also broadcast to the channel timeline.
    public let alsoSend: Bool
    /// Root message preview on thread replies (shown on broadcast replies in the channel).
    public var threadParent: ThreadParent?
    /// Non-null on root messages that have at least one non-deleted reply.
    public var thread: ThreadSummary?
    public var reactions: [Reaction]
    public var mentions: [Mention]

    public var isDeleted: Bool { deletedAt != nil }
    public var isEdited: Bool { editedAt != nil && deletedAt == nil }
    public var isSystem: Bool { kind != nil }

    /// Whether this copy shows user, as its author or in its @mentions.
    public func shows(_ user: User) -> Bool {
        author.id == user.id || mentions.contains { $0.id == user.id }
    }

    /// Whether this copy shows an older username for user, as its author or in its @mentions.
    public func showsOldName(of user: User) -> Bool {
        (author.id == user.id && author.username != user.username)
            || mentions.contains { $0.id == user.id && $0.username != user.username }
    }

    /// Writes user's current username into the @mentions of them, as the server did on the rename. Returns
    /// false, changing nothing, when another person here already has that name (two people swapped names while
    /// the app was away); then only a fresh copy from the server is right. Matches followRename in shared/chat.ts.
    public mutating func followRename(of user: User) -> Bool {
        guard let i = mentions.firstIndex(where: { $0.id == user.id }), mentions[i].username != user.username else { return true }
        let key = user.username.lowercased()
        if mentions.contains(where: { $0.id != user.id && $0.username.lowercased() == key }) { return false }
        let old = mentions[i].username.lowercased()
        let links = MessageText.links(in: text).map { $0.range }
        let out = NSMutableString(string: text)
        for match in MessageText.mentions(in: text).reversed() {
            guard let name = Range(match.range(at: 1), in: text), text[name].lowercased() == old,
                let whole = Range(match.range, in: text), !links.contains(where: { whole.overlaps($0) })
            else { continue }
            out.replaceCharacters(in: match.range, with: "@" + user.username)
        }
        text = out as String
        mentions[i].username = user.username
        return true
    }

    /// The text a message stands for where only text fits (pins list, threads): its text, else its file names.
    public var summary: String {
        if !text.isEmpty { return text }
        return files.map { "📎 \($0.name)" }.joined(separator: " ")
    }

    /// What a system message says after the author's name, as in shared/chat.ts.
    public var systemText: String {
        switch kind {
        case "created": return "created the channel"
        case "joined": return "joined the channel"
        case "left": return "left the channel"
        case "added": return "added \(text)"
        case "pinned": return "pinned a message"
        case "unpinned": return "unpinned a message"
        default: return "renamed the channel to #\(text)"
        }
    }

    public init(
        id: String,
        channelId: String,
        author: User,
        kind: String? = nil,
        text: String,
        files: [Attachment] = [],
        createdAt: String,
        editedAt: String? = nil,
        deletedAt: String? = nil,
        pinned: Pin? = nil,
        threadId: String? = nil,
        alsoSend: Bool = false,
        threadParent: ThreadParent? = nil,
        thread: ThreadSummary? = nil,
        reactions: [Reaction],
        mentions: [Mention] = []
    ) {
        self.id = id
        self.channelId = channelId
        self.author = author
        self.kind = kind
        self.text = text
        self.files = files
        self.createdAt = createdAt
        self.editedAt = editedAt
        self.deletedAt = deletedAt
        self.pinned = pinned
        self.threadId = threadId
        self.alsoSend = alsoSend
        self.threadParent = threadParent
        self.thread = thread
        self.reactions = reactions
        self.mentions = mentions
    }

    private enum CodingKeys: String, CodingKey {
        case id, channelId, author, kind, text, files, createdAt, editedAt, deletedAt, pinned, threadId, alsoSend, threadParent, thread, reactions, mentions
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        channelId = try c.decode(String.self, forKey: .channelId)
        author = try c.decode(User.self, forKey: .author)
        kind = try c.decodeIfPresent(String.self, forKey: .kind)
        text = try c.decode(String.self, forKey: .text)
        files = try c.decodeIfPresent([Attachment].self, forKey: .files) ?? []
        createdAt = try c.decode(String.self, forKey: .createdAt)
        editedAt = try c.decodeIfPresent(String.self, forKey: .editedAt)
        deletedAt = try c.decodeIfPresent(String.self, forKey: .deletedAt)
        pinned = try c.decodeIfPresent(Pin.self, forKey: .pinned)
        threadId = try c.decodeIfPresent(String.self, forKey: .threadId)
        alsoSend = try c.decodeIfPresent(Bool.self, forKey: .alsoSend) ?? false
        threadParent = try c.decodeIfPresent(ThreadParent.self, forKey: .threadParent)
        thread = try c.decodeIfPresent(ThreadSummary.self, forKey: .thread)
        reactions = try c.decodeIfPresent([Reaction].self, forKey: .reactions) ?? []
        mentions = try c.decodeIfPresent([Mention].self, forKey: .mentions) ?? []
    }
}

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

public enum ChangePayload: Equatable, Sendable {
    case channel(Channel)
    case member(channel: Channel, userId: String)
    /// created: this change adds the message, so readers count it as unread once.
    case message(Message, created: Bool = false)
    case user(User)
    case threadRead(ThreadRead)
    case emoji(name: String, file: String?)
    /// A change type this build does not know; newer servers may send one, and clients skip it.
    case unknown(String)
}

public struct ChangeEvent: Codable, Equatable, Sendable {
    public let seq: Int
    public let payload: ChangePayload

    private enum CodingKeys: String, CodingKey {
        case seq, type, channel, userId, message, created, user, read, name, file
    }

    public init(seq: Int, payload: ChangePayload) {
        self.seq = seq
        self.payload = payload
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        self.seq = try container.decode(Int.self, forKey: .seq)
        let type = try container.decode(String.self, forKey: .type)
        switch type {
        case "channel":
            self.payload = .channel(try container.decode(Channel.self, forKey: .channel))
        case "member":
            let ch = try container.decode(Channel.self, forKey: .channel)
            let userId = try container.decode(String.self, forKey: .userId)
            self.payload = .member(channel: ch, userId: userId)
        case "message":
            self.payload = .message(
                try container.decode(Message.self, forKey: .message),
                created: try container.decodeIfPresent(Bool.self, forKey: .created) ?? false
            )
        case "user":
            self.payload = .user(try container.decode(User.self, forKey: .user))
        case "thread_read":
            self.payload = .threadRead(try container.decode(ThreadRead.self, forKey: .read))
        case "emoji":
            let name = try container.decode(String.self, forKey: .name)
            let file = try container.decodeIfPresent(String.self, forKey: .file)
            self.payload = .emoji(name: name, file: file)
        default:
            self.payload = .unknown(type)
        }
    }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(seq, forKey: .seq)
        switch payload {
        case .channel(let ch):
            try container.encode("channel", forKey: .type)
            try container.encode(ch, forKey: .channel)
        case .member(let ch, let userId):
            try container.encode("member", forKey: .type)
            try container.encode(ch, forKey: .channel)
            try container.encode(userId, forKey: .userId)
        case .message(let msg, let created):
            try container.encode("message", forKey: .type)
            try container.encode(msg, forKey: .message)
            if created { try container.encode(true, forKey: .created) }
        case .user(let user):
            try container.encode("user", forKey: .type)
            try container.encode(user, forKey: .user)
        case .threadRead(let read):
            try container.encode("thread_read", forKey: .type)
            try container.encode(read, forKey: .read)
        case .emoji(let name, let file):
            try container.encode("emoji", forKey: .type)
            try container.encode(name, forKey: .name)
            try container.encodeIfPresent(file, forKey: .file)
        case .unknown(let type):
            try container.encode(type, forKey: .type)
        }
    }
}

// MARK: - API Responses & Requests

public struct APIErrorBody: Codable, Equatable, Sendable {
    public let error: String
    public let message: String
    public let field: String?
}

public struct AuthResponse: Codable, Equatable, Sendable {
    public let user: User
    public let token: String
}

public struct MeResponse: Codable, Equatable, Sendable {
    public let user: User
    public let session: SessionInfo
}

public struct SessionsResponse: Codable, Equatable, Sendable {
    public let sessions: [SessionInfo]
}

public struct ChannelsResponse: Codable, Equatable, Sendable {
    public let channels: [Channel]
}

public struct EmojiResponse: Codable, Equatable, Sendable {
    public let emoji: [CustomEmoji]
}

public struct HistoryResponse: Codable, Equatable, Sendable {
    public let messages: [Message]
    public let before: String?
    /// The newest message of the page while newer messages exist, so a timeline opened far back can load forward.
    public var after: String? = nil
}

public struct ThreadResponse: Codable, Equatable, Sendable {
    public let parent: Message
    public let messages: [Message]
    public let before: String?
    public var after: String? = nil
    /// The viewer's read position in this thread.
    public var read: ThreadRead? = nil
}

/// Sets a read position: read up to messageId (default: the newest), or unread from unreadFrom onward.
public struct ReadPositionRequest: Codable, Equatable, Sendable {
    public var messageId: String?
    public var unreadFrom: String?
}

public struct ChannelReadResponse: Codable, Equatable, Sendable {
    public let channel: Channel
}

public struct ThreadReadResponse: Codable, Equatable, Sendable {
    public let channel: Channel
    public let read: ThreadRead
}

/// One search hit: the message and its excerpt, where odd entries are the matched words.
public struct SearchResult: Codable, Equatable, Identifiable, Sendable {
    public let message: Message
    public let excerpt: [String]
    public var id: String { message.id }
}

public struct SearchResponse: Codable, Equatable, Sendable {
    public let results: [SearchResult]
    public let total: Int
    public let next: Int?
}

public struct PinsResponse: Codable, Equatable, Sendable {
    public let messages: [Message]
}

public struct VersionResponse: Codable, Equatable, Sendable {
    public let version: String
    public let seq: Int
}

public struct ChangesResponse: Codable, Equatable, Sendable {
    public let changes: [ChangeEvent]
    public let seq: Int
    public let more: Bool
}

public struct PairingCodeResponse: Codable, Equatable, Sendable {
    public let code: String
    public let expiresAt: String
}

public struct UserResponse: Codable, Equatable, Sendable {
    public let user: User
}

public struct SetPhotoRequest: Codable, Sendable {
    public let file: String
}

public struct UpdateProfileRequest: Codable, Sendable {
    public let displayName: String
    public let title: String
    public let timezone: String
    public let fields: [ProfileField]

    public init(displayName: String, title: String, timezone: String, fields: [ProfileField]) {
        self.displayName = displayName
        self.title = title
        self.timezone = timezone
        self.fields = fields
    }
}

public struct StatusResponse: Codable, Equatable, Sendable {
    public let status: Status?
}

public struct SetStatusRequest: Codable, Sendable {
    public let text: String
    public let emoji: String?
    public let expiresAt: String?
}

public struct TestPushResponse: Codable, Equatable, Sendable {
    public let sent: Bool
}

public struct AuthRequest: Codable, Sendable {
    public let username: String
    public let password: String
    public let label: String
}

public struct CreateChannelRequest: Codable, Sendable {
    public let name: String
    public let `private`: Bool
}

public struct AddMemberRequest: Codable, Sendable {
    public let username: String
}

public struct RenameChannelRequest: Codable, Sendable {
    public let name: String
}

public struct EditMessageRequest: Codable, Sendable {
    public let text: String
    public let files: [Attachment]
}

public struct PostMessageRequest: Codable, Sendable {
    public let text: String
    public let files: [Attachment]
    public let threadId: String?
    public let alsoSend: Bool?
    public let nonce: String
}

public struct ChangePasswordRequest: Codable, Sendable {
    public let current: String
    public let password: String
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
