// Single timeline message row showing author avatar, nick, timestamp, broadcast banner, thread reply strip, body, and reaction chips.

import SwiftUI

public struct MessageRowView: View {
    let message: Message
    let use24HourClock: Bool
    let isHighlighted: Bool
    var isContinuation: Bool = false
    var isReadOnly: Bool = false
    var isOwnMessage: Bool = false
    var inThread: Bool = false
    var channelName: String? = nil
    var currentUserId: String? = nil
    /// Draws the red "New" line above this message, the first unread one.
    var showsUnreadDivider: Bool = false
    /// The server origin that serves /files/<file>.
    var fileBase: URL? = nil
    /// Cached custom emoji image files keyed by lowercase shortcode name.
    var customEmoji: [String: String] = [:]
    var onOpenImage: (Attachment) -> Void = { _ in }
    var onOpenProfile: ((User) -> Void)? = nil
    var onReply: (() -> Void)? = nil
    var onOpenThread: (() -> Void)? = nil
    var onOpenBroadcast: ((String, String) -> Void)? = nil
    var onOpenInChannel: (() -> Void)? = nil
    var onTogglePin: (() -> Void)? = nil
    var onMarkUnread: (() -> Void)? = nil
    var onEdit: (() -> Void)? = nil
    var onDelete: (() -> Void)? = nil
    let onToggleReaction: (String) -> Void

    public var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            if showsUnreadDivider {
                UnreadDivider()
            }
            if let pin = message.pinned, !message.isDeleted {
                HStack(spacing: 4) {
                    Image(systemName: "pin.fill")
                        .font(.caption2)
                    Text("Pinned by \(pin.by.name)")
                        .font(.caption)
                }
                .foregroundStyle(Theme.secondaryText)
                .padding(.leading, 42)
            }

            if !inThread, message.alsoSend, let parent = message.threadParent {
                Button {
                    onOpenBroadcast?(parent.id, message.id)
                } label: {
                    HStack(spacing: 5) {
                        Image(systemName: "arrowshape.turn.up.left")
                            .font(.caption2)
                            .foregroundStyle(Theme.secondaryText)
                        Text("replied to a thread:")
                            .font(.caption)
                            .foregroundStyle(Theme.secondaryText)
                            .fixedSize(horizontal: true, vertical: false)
                        Text(parent.excerpt.isEmpty ? "Message deleted" : parent.excerpt)
                            .font(.caption)
                            .foregroundStyle(Theme.primaryText)
                            .lineLimit(1)
                            .truncationMode(.tail)
                        Spacer(minLength: 0)
                    }
                    .padding(.vertical, 2)
                }
                .buttonStyle(.plain)
                .padding(.leading, 42)
                .accessibilityLabel("Replied to a thread: \(parent.excerpt.isEmpty ? "Message deleted" : parent.excerpt). Open thread.")
            } else if inThread, message.threadId != nil, message.alsoSend {
                let label = channelName.map { "Also sent to \($0)" } ?? "Also sent to channel"
                if let onOpenInChannel {
                    Button {
                        onOpenInChannel()
                    } label: {
                        Text(label)
                            .font(.caption)
                            .foregroundStyle(Theme.secondaryText)
                    }
                    .buttonStyle(.plain)
                    .padding(.leading, 42)
                    .accessibilityLabel("\(label). Open in channel.")
                } else {
                    Text(label)
                        .font(.caption)
                        .foregroundStyle(Theme.secondaryText)
                        .padding(.leading, 42)
                }
            }

            HStack(alignment: .top, spacing: 10) {
                if isContinuation {
                    Color.clear.frame(width: 32, height: 1)
                } else if let onOpenProfile, !message.author.username.hasPrefix("deleted-") {
                    Button {
                        onOpenProfile(message.author)
                    } label: {
                        AvatarView(user: message.author, fileBase: fileBase, size: 32)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Open profile for \(message.author.name)")
                } else {
                    AvatarView(user: message.author, fileBase: fileBase, size: 32)
                }

                VStack(alignment: .leading, spacing: 4) {
                    if !isContinuation {
                        HStack(alignment: .firstTextBaseline, spacing: 8) {
                            if let onOpenProfile, !message.author.username.hasPrefix("deleted-") {
                                Button {
                                    onOpenProfile(message.author)
                                } label: {
                                    Text(message.author.name)
                                        .font(.subheadline.weight(.semibold))
                                        .foregroundStyle(Theme.primaryText)
                                }
                                .buttonStyle(.plain)
                            } else {
                                Text(message.author.name)
                                    .font(.subheadline.weight(.semibold))
                                    .foregroundStyle(Theme.primaryText)
                            }

                            if let status = message.author.status {
                                StatusBadge(status: status, use24HourClock: use24HourClock)
                            }

                            if inThread, let onOpenInChannel {
                                Button {
                                    onOpenInChannel()
                                } label: {
                                    Text(TimeFormatting.messageTime(message.createdAt, use24Hour: use24HourClock))
                                        .font(.caption)
                                        .foregroundStyle(Theme.secondaryText)
                                }
                                .buttonStyle(.plain)
                                .accessibilityLabel("Open in channel")
                            } else {
                                Text(TimeFormatting.messageTime(message.createdAt, use24Hour: use24HourClock))
                                    .font(.caption)
                                    .foregroundStyle(Theme.secondaryText)
                            }

                            if message.isEdited {
                                Text("(edited)")
                                    .font(.caption2)
                                    .foregroundStyle(Theme.secondaryText)
                            }

                            Spacer(minLength: 0)
                        }
                    }

                    if message.isSystem {
                        Text(message.systemText)
                            .font(.body)
                            .foregroundStyle(Theme.secondaryText)
                            .fixedSize(horizontal: false, vertical: true)
                    } else if message.isDeleted {
                        Text("Message deleted")
                            .font(.body)
                            .italic()
                            .foregroundStyle(Theme.secondaryText)
                            .fixedSize(horizontal: false, vertical: true)
                    } else {
                        if !message.text.isEmpty {
                            let body = Text(Self.mentionText(message.text, mentions: message.mentions, me: currentUserId))
                                .font(.body)
                                .foregroundStyle(Theme.primaryText)
                            Group {
                                if isContinuation && message.isEdited {
                                    body + Text(" (edited)")
                                        .font(.caption2)
                                        .foregroundStyle(Theme.secondaryText)
                                } else {
                                    body
                                }
                            }
                            .fixedSize(horizontal: false, vertical: true)
                        } else if isContinuation && message.isEdited {
                            Text("(edited)")
                                .font(.caption2)
                                .foregroundStyle(Theme.secondaryText)
                        }
                        if let fileBase {
                            ForEach(message.files, id: \.file) { file in
                                fileView(file, url: fileBase.appendingPathComponent("files/\(file.file)"))
                            }
                        }
                    }

                    if !message.isDeleted && !message.reactions.isEmpty {
                        ScrollView(.horizontal, showsIndicators: false) {
                            HStack(spacing: 6) {
                                ForEach(message.reactions) { reaction in
                                    if isReadOnly {
                                        reactionLabel(reaction, interactive: false)
                                            .accessibilityLabel("\(reaction.emoji), \(reaction.count)")
                                    } else {
                                        Button {
                                            onToggleReaction(reaction.emoji)
                                        } label: {
                                            reactionLabel(reaction, interactive: true)
                                        }
                                        .buttonStyle(.plain)
                                        .accessibilityIdentifier("reaction.chip.\(reaction.emoji)")
                                        .accessibilityLabel("\(reaction.emoji), \(reaction.count)\(reaction.mine ? ", selected" : "")")
                                    }
                                }
                            }
                        }
                        .padding(.top, 2)
                    }
                    if !inThread, let thread = message.thread, thread.count > 0 {
                        ThreadReplyStrip(
                            summary: thread,
                            fileBase: fileBase,
                            onTap: { onOpenThread?() }
                        )
                        .padding(.top, 4)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        .padding(.horizontal, 14)
        .padding(.top, isContinuation ? 2 : 10)
        .padding(.bottom, 6)
        .background(isHighlighted ? Theme.highlightFlash : Color.clear)
        .clipShape(RoundedRectangle(cornerRadius: Theme.innerRadius))
        .animation(.easeInOut(duration: 0.25), value: isHighlighted)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("message.row.\(message.id)")
        .contextMenu {
            if !message.isDeleted && !message.text.isEmpty {
                Button {
                    UIPasteboard.general.string = message.text
                } label: {
                    Label("Copy text", systemImage: "textformat")
                }
            }
            if !isReadOnly && !message.isDeleted {
                if !message.isSystem {
                    if !inThread, let onReply {
                        Button {
                            onReply()
                        } label: {
                            Label("Reply in thread", systemImage: "arrowshape.turn.up.left")
                        }
                    }
                    if inThread, let onOpenInChannel {
                        Button {
                            onOpenInChannel()
                        } label: {
                            Label("Open in channel", systemImage: "arrow.uturn.left")
                        }
                    }
                    if let onMarkUnread {
                        Button {
                            onMarkUnread()
                        } label: {
                            Label("Mark as unread", systemImage: "envelope.badge")
                        }
                    }
                    if let onTogglePin {
                        Button {
                            onTogglePin()
                        } label: {
                            Label(
                                message.pinned != nil ? "Unpin" : "Pin",
                                systemImage: message.pinned != nil ? "pin.slash" : "pin"
                            )
                        }
                    }
                }
                if isOwnMessage && !message.isSystem {
                    if let onEdit {
                        Button {
                            onEdit()
                        } label: {
                            Label("Edit", systemImage: "pencil")
                        }
                    }
                    if let onDelete {
                        Button(role: .destructive) {
                            onDelete()
                        } label: {
                            Label("Delete", systemImage: "trash")
                        }
                    }
                }
                if !message.isSystem {
                    Divider()
                }
                ForEach(Theme.quickReactions, id: \.self) { emoji in
                    Button("React \(emoji)") {
                        onToggleReaction(emoji)
                    }
                }
            }
        }
    }

    /// An image keeps its aspect ratio while loading, so rows never jump, and opens the viewer; other files open in the browser.
    @ViewBuilder
    private func fileView(_ file: Attachment, url: URL) -> some View {
        if file.isImage, let w = file.w, let h = file.h {
            Button {
                onOpenImage(file)
            } label: {
                AsyncImage(url: url) { image in
                    image.resizable()
                } placeholder: {
                    Theme.surfaceBackground
                }
                .aspectRatio(CGFloat(w) / CGFloat(max(h, 1)), contentMode: .fit)
                .frame(maxWidth: min(260, CGFloat(w)), maxHeight: 260, alignment: .leading)
                .clipShape(RoundedRectangle(cornerRadius: Theme.innerRadius))
            }
            .buttonStyle(.plain)
            .accessibilityLabel(file.name)
        } else {
            Link(destination: url) {
                HStack(spacing: 8) {
                    Image(systemName: "doc")
                    Text(file.name)
                        .lineLimit(1)
                        .foregroundStyle(Theme.primaryText)
                    Text(ByteCountFormatter.string(fromByteCount: Int64(file.size), countStyle: .file))
                        .font(.caption)
                        .foregroundStyle(Theme.secondaryText)
                }
                .font(.subheadline)
                .padding(.horizontal, 10)
                .padding(.vertical, 7)
                .background(Theme.surfaceBackground)
                .clipShape(RoundedRectangle(cornerRadius: Theme.innerRadius))
            }
        }
    }

    private func reactionLabel(_ reaction: Reaction, interactive: Bool) -> some View {
        let active = interactive && reaction.mine
        return HStack(spacing: 4) {
            if let name = reaction.customEmojiName, let file = customEmoji[name], let fileBase {
                AsyncImage(url: fileBase.appendingPathComponent("files/\(file)")) { image in
                    image.resizable().scaledToFit()
                } placeholder: {
                    Text(reaction.emoji)
                        .font(.footnote)
                }
                .frame(width: 16, height: 16)
                .accessibilityLabel(reaction.emoji)
            } else {
                Text(reaction.emoji)
                    .font(.footnote)
            }
            Text("\(reaction.count)")
                .font(.caption.weight(active ? .semibold : .regular))
                .foregroundStyle(active ? Theme.accent : Theme.primaryText)
        }
        .padding(.horizontal, 13)
        .padding(.vertical, 4)
        .background(active ? Theme.reactionActiveFill : Theme.reactionIdleFill)
        .clipShape(Capsule())
        .overlay(
            Capsule()
                .stroke(active ? Theme.reactionActiveBorder : Theme.reactionIdleBorder, lineWidth: 1)
        )
    }
    /// The text with safe http(s) links tappable and each mentioned @username outside URLs in accent color;
    /// the viewer's own mention also gets a tinted background.
    static func mentionText(_ text: String, mentions: [Mention], me: String?) -> AttributedString {
        var out = AttributedString(text)
        let fullRange = NSRange(text.startIndex..., in: text)

        var linkRanges: [Range<String.Index>] = []
        let urlPattern = try! NSRegularExpression(pattern: #"(?<![\w])https?://[^\s<>"`]+"#, options: .caseInsensitive)
        let trailingPunct: Set<Character> = [".", ",", ";", ":", "!", "?", "'", "\"", "\u{2019}", "\u{201D}", "\u{00BB}", "\u{2026}"]
        let bracketPairs: [(Character, Character)] = [("(", ")"), ("[", "]"), ("{", "}")]
        for match in urlPattern.matches(in: text, range: fullRange) {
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
                let url = components.url,
                let range = Range(rawRange.lowerBound..<end, in: out)
            else { continue }
            linkRanges.append(rawRange.lowerBound..<end)
            out[range].link = url
            out[range].foregroundColor = Theme.accent
            out[range].underlineStyle = .single
        }

        guard !mentions.isEmpty else { return out }
        let ids = Dictionary(mentions.map { ($0.username.lowercased(), $0.id) }, uniquingKeysWith: { a, _ in a })
        // Matches shared/chat.ts mentionPattern: a period after a mention ends the sentence.
        let pattern = try! NSRegularExpression(
            pattern: #"(?<![\p{L}\p{M}\p{N}_@])@([\p{L}\p{M}\p{N}_.-]{1,20}[\p{L}\p{M}\p{N}_-])(?![\p{L}\p{M}\p{N}_-])"#)
        for match in pattern.matches(in: text, range: fullRange) {
            guard let name = Range(match.range(at: 1), in: text), let id = ids[text[name].lowercased()],
                let whole = Range(match.range, in: text),
                !linkRanges.contains(where: { whole.overlaps($0) }),
                let range = Range(whole, in: out)
            else { continue }
            out[range].foregroundColor = Theme.accent
            out[range].font = .body.weight(.medium)
            if id == me { out[range].backgroundColor = Theme.accent.opacity(0.15) }
        }
        return out
    }

    /// Whether a message continues its author's group: the same person posted the message above it within 5
    /// minutes on the same day. System messages, broadcast replies, pinned messages, and messages after a
    /// channel thread strip always start a group.
    public static func isContinuation(
        _ message: Message,
        after previous: Message?,
        inThread: Bool = false,
        calendar: Calendar = .current
    ) -> Bool {
        guard !message.isSystem, !(message.threadId != nil && message.alsoSend), message.pinned == nil,
            let previous, !previous.isSystem, previous.author.id == message.author.id,
            (inThread || previous.thread == nil),
            let a = TimeFormatting.parseISO8601(previous.createdAt),
            let b = TimeFormatting.parseISO8601(message.createdAt)
        else { return false }
        return b.timeIntervalSince(a) < 5 * 60 && calendar.isDate(a, inSameDayAs: b)
    }
}

/// Single-line reply strip filling available width with unique participant avatars before collapsing to +N.
private struct ThreadReplyStrip: View {
    let summary: ThreadSummary
    let fileBase: URL?
    let onTap: () -> Void

    @State private var rowWidth: CGFloat = 0

    private var replyLabel: String {
        summary.count == 1 ? "1 reply" : "\(summary.count) replies"
    }

    private var visibleCount: Int {
        let total = summary.participants.count
        guard total > 0 else { return 0 }
        let reserve: CGFloat = CGFloat(replyLabel.count) * 7.5 + 48
        let available = max(24, (rowWidth > 0 ? rowWidth : 240) - reserve)
        let maxSlots = max(1, Int((available + 4) / 26))
        if total <= maxSlots { return total }
        return max(1, maxSlots - 1)
    }

    var body: some View {
        Button(action: onTap) {
            HStack(spacing: 6) {
                HStack(spacing: 4) {
                    ForEach(Array(summary.participants.prefix(visibleCount))) { user in
                        AvatarView(user: user, fileBase: fileBase, size: 22)
                    }
                    let overflow = summary.participants.count - visibleCount
                    if overflow > 0 {
                        Text("+\(overflow)")
                            .font(.caption2.weight(.semibold))
                            .foregroundStyle(Theme.secondaryText)
                            .padding(.horizontal, 5)
                            .frame(minWidth: 22, minHeight: 22)
                            .background(Theme.surfaceBackground)
                            .clipShape(Capsule())
                    }
                }
                Text(replyLabel)
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(Theme.accent)
                    .fixedSize(horizontal: true, vertical: false)
                if summary.unreadCount > 0 {
                    Text("\(summary.unreadCount) new")
                        .font(.caption2.weight(.bold))
                        .foregroundStyle(.white)
                        .padding(.horizontal, 6)
                        .padding(.vertical, 1)
                        .background(Theme.unread)
                        .clipShape(Capsule())
                        .fixedSize()
                }
                Spacer(minLength: 4)
                Image(systemName: "chevron.right")
                    .font(.caption2.weight(.semibold))
                    .foregroundStyle(Theme.secondaryText)
            }
            .padding(.horizontal, 6)
            .padding(.vertical, 5)
            .background(
                GeometryReader { geo in
                    Color.clear
                        .onAppear { rowWidth = geo.size.width }
                        .onChange(of: geo.size.width) { _, w in rowWidth = w }
                }
            )
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("\(replyLabel)\(summary.unreadCount > 0 ? ", \(summary.unreadCount) new" : ""). Open thread.")
    }
}

/// The red line with "New" that marks where unread messages start.
struct UnreadDivider: View {
    var body: some View {
        HStack(spacing: 8) {
            Rectangle()
                .fill(Theme.unread)
                .frame(height: 1)
            Text("New")
                .font(.caption2.weight(.bold))
                .foregroundStyle(Theme.unread)
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 4)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("New messages start here")
    }
}

/// The strip above a timeline or thread that counts unread messages and marks them read.
struct UnreadBar: View {
    let text: String
    let onMarkRead: () -> Void

    var body: some View {
        HStack {
            Text(text)
                .font(.footnote.weight(.semibold))
                .foregroundStyle(Theme.unread)
            Spacer()
            Button("Mark as read", action: onMarkRead)
                .font(.footnote.weight(.semibold))
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 8)
        .background(Theme.unread.opacity(0.08))
    }
}
