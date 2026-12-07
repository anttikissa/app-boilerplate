// Single timeline message row showing author nick, timestamp, inline reply excerpt, body, and reaction chips.

import SwiftUI

public struct MessageRowView: View {
    let message: Message
    let use24HourClock: Bool
    let isHighlighted: Bool
    var isReadOnly: Bool = false
    let onReply: () -> Void
    let onJumpToReply: (String) -> Void
    let onToggleReaction: (String) -> Void

    @State private var showingReactionPicker = false

    public var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            if let reply = message.replyTo {
                Button {
                    onJumpToReply(reply.id)
                } label: {
                    HStack(spacing: 6) {
                        RoundedRectangle(cornerRadius: 2)
                            .fill(Theme.accent)
                            .frame(width: 3, height: 18)
                        Text(reply.author.username)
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
                .accessibilityLabel("Reply to \(reply.author.username): \(reply.excerpt). Activate to jump to original message.")
            }

            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(message.author.username)
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(Theme.primaryText)

                Text(TimeFormatting.messageTime(message.createdAt, use24Hour: use24HourClock))
                    .font(.caption)
                    .foregroundStyle(Theme.secondaryText)

                Spacer()

                if !isReadOnly {
                    HStack(spacing: 12) {
                        Button {
                            showingReactionPicker = true
                        } label: {
                            Image(systemName: "face.smiling")
                                .font(.caption)
                                .foregroundStyle(Theme.secondaryText)
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel("Add reaction")
                        .accessibilityIdentifier("message.react.\(message.id)")
                        .popover(isPresented: $showingReactionPicker) {
                            HStack(spacing: 10) {
                                ForEach(Theme.quickReactions, id: \.self) { emoji in
                                    Button {
                                        showingReactionPicker = false
                                        onToggleReaction(emoji)
                                    } label: {
                                        Text(emoji)
                                            .font(.title2)
                                            .padding(6)
                                    }
                                    .buttonStyle(.plain)
                                    .accessibilityIdentifier("reaction.pick.\(emoji)")
                                }
                            }
                            .padding(.horizontal, 12)
                            .padding(.vertical, 8)
                            .presentationCompactAdaptation(.popover)
                        }

                        Button {
                            onReply()
                        } label: {
                            Image(systemName: "arrowshape.turn.up.left")
                                .font(.caption)
                                .foregroundStyle(Theme.secondaryText)
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel("Reply")
                        .accessibilityIdentifier("message.reply.\(message.id)")
                    }
                }
            }

            Text(message.text)
                .font(.body)
                .foregroundStyle(Theme.primaryText)
                .textSelection(.enabled)
                .fixedSize(horizontal: false, vertical: true)

            if !message.reactions.isEmpty {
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
        .padding(.horizontal, 14)
        .padding(.vertical, 10)
        .background(isHighlighted ? Theme.highlightFlash : Color.clear)
        .clipShape(RoundedRectangle(cornerRadius: Theme.innerRadius))
        .animation(.easeInOut(duration: 0.25), value: isHighlighted)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("message.row.\(message.id)")
        .contextMenu {
            if !isReadOnly {
                Button {
                    onReply()
                } label: {
                    Label("Reply", systemImage: "arrowshape.turn.up.left")
                }
                Divider()
                ForEach(Theme.quickReactions, id: \.self) { emoji in
                    Button("React \(emoji)") {
                        onToggleReaction(emoji)
                    }
                }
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
        .padding(.horizontal, 10)
        .padding(.vertical, 4)
        .background(active ? Theme.reactionActiveFill : Theme.reactionIdleFill)
        .clipShape(Capsule())
        .overlay(
            Capsule()
                .stroke(active ? Theme.reactionActiveBorder : Theme.reactionIdleBorder, lineWidth: 1)
        )
    }
}
