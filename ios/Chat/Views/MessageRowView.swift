// Single timeline message row showing author avatar, nick, timestamp, inline reply excerpt, body, and reaction chips.

import SwiftUI

public struct MessageRowView: View {
    let message: Message
    let use24HourClock: Bool
    let isHighlighted: Bool
    var isContinuation: Bool = false
    var isReadOnly: Bool = false
    var isOwnMessage: Bool = false
    var currentUserId: String? = nil
    /// The server origin that serves /files/<file>.
    var fileBase: URL? = nil
    var onOpenImage: (Attachment) -> Void = { _ in }
    var onOpenProfile: ((User) -> Void)? = nil
    let onReply: () -> Void
    var onTogglePin: (() -> Void)? = nil
    var onEdit: (() -> Void)? = nil
    var onDelete: (() -> Void)? = nil
    let onJumpToReply: (String) -> Void
    let onToggleReaction: (String) -> Void

    public var body: some View {
        VStack(alignment: .leading, spacing: 6) {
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

            if let reply = message.replyTo {
                Button {
                    onJumpToReply(reply.id)
                } label: {
                    HStack(spacing: 6) {
                        Text(reply.author.name)
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(Theme.primaryText)
                        Text(reply.excerpt)
                            .font(.caption)
                            .foregroundStyle(Theme.secondaryText)
                            .lineLimit(1)
                        Spacer(minLength: 0)
                    }
                    .padding(.horizontal, 8)
                    .padding(.vertical, 5)
                    .background(Theme.surfaceBackground)
                    .clipShape(RoundedRectangle(cornerRadius: Theme.innerRadius))
                }
                .buttonStyle(.plain)
                .padding(.leading, 42)
                .accessibilityLabel("Reply to \(reply.author.name): \(reply.excerpt). Activate to jump to original message.")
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

                            Text(TimeFormatting.messageTime(message.createdAt, use24Hour: use24HourClock))
                                .font(.caption)
                                .foregroundStyle(Theme.secondaryText)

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
                            .textSelection(.enabled)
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
            if !isReadOnly && !message.isDeleted {
                if !message.isSystem {
                    Button {
                        onReply()
                    } label: {
                        Label("Reply", systemImage: "arrowshape.turn.up.left")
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
        if let w = file.w, let h = file.h {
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
            Text(reaction.emoji)
                .font(.footnote)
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
    /// The text with each mentioned @username in accent color; the viewer's own mention also gets a tinted background.
    static func mentionText(_ text: String, mentions: [Mention], me: String?) -> AttributedString {
        var out = AttributedString(text)
        guard !mentions.isEmpty else { return out }
        let ids = Dictionary(mentions.map { ($0.username.lowercased(), $0.id) }, uniquingKeysWith: { a, _ in a })
        let pattern = try! NSRegularExpression(pattern: #"(?<![\w@])@([A-Za-z0-9_]{2,20})(?!\w)"#)
        for match in pattern.matches(in: text, range: NSRange(text.startIndex..., in: text)) {
            guard let name = Range(match.range(at: 1), in: text), let id = ids[text[name].lowercased()],
                let whole = Range(match.range, in: text), let range = Range(whole, in: out)
            else { continue }
            out[range].foregroundColor = Theme.accent
            out[range].font = .body.weight(.medium)
            if id == me { out[range].backgroundColor = Theme.accent.opacity(0.15) }
        }
        return out
    }

    /// Whether a message continues its author's group: the same person posted the message above it within 5
    /// minutes on the same day. System messages, replies, and pinned messages always start a group.
    public static func isContinuation(
        _ message: Message,
        after previous: Message?,
        calendar: Calendar = .current
    ) -> Bool {
        guard !message.isSystem, message.replyTo == nil, message.pinned == nil,
            let previous, !previous.isSystem, previous.author.id == message.author.id,
            let a = TimeFormatting.parseISO8601(previous.createdAt),
            let b = TimeFormatting.parseISO8601(message.createdAt)
        else { return false }
        return b.timeIntervalSince(a) < 5 * 60 && calendar.isDate(a, inSameDayAs: b)
    }
}
