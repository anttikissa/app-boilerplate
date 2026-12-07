// Message composer with active reply preview banner and send validation.

import SwiftUI

public struct ComposerView: View {
    let channelName: String
    let replyingTo: Message?
    let isSending: Bool
    let onCancelReply: () -> Void
    let onSend: (String) async -> Bool

    @State private var draft: String = ""
    @State private var sendError: String?

    public var body: some View {
        VStack(spacing: 0) {
            Divider()

            if let reply = replyingTo {
                HStack(spacing: 8) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Replying to \(reply.author.username)")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(Theme.accent)
                        Text(reply.text)
                            .font(.caption)
                            .foregroundStyle(Theme.secondaryText)
                            .lineLimit(1)
                    }
                    Spacer()
                    Button {
                        onCancelReply()
                    } label: {
                        Image(systemName: "xmark.circle.fill")
                            .foregroundStyle(Theme.secondaryText)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Cancel reply")
                }
                .padding(.horizontal, 14)
                .padding(.vertical, 8)
                .background(Theme.surfaceBackground)
            }

            if let sendError {
                Text(sendError)
                    .font(.caption)
                    .foregroundStyle(Theme.destructive)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal, 14)
                    .padding(.top, 6)
            }

            HStack(alignment: .bottom, spacing: 10) {
                TextField("Message #\(channelName)", text: $draft, axis: .vertical)
                    .accessibilityIdentifier("composer.input")
                    .lineLimit(1...5)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 9)
                    .background(Theme.surfaceBackground)
                    .clipShape(RoundedRectangle(cornerRadius: Theme.cardRadius))
                    .overlay(
                        RoundedRectangle(cornerRadius: Theme.cardRadius)
                            .stroke(Theme.border, lineWidth: 1)
                    )
                    .onChange(of: draft) { _, _ in
                        if sendError != nil {
                            sendError = nil
                        }
                    }

                Button {
                    Task { await submit() }
                } label: {
                    if isSending {
                        ProgressView()
                            .frame(width: 22, height: 22)
                    } else {
                        Text("Send")
                            .font(.subheadline.weight(.semibold))
                    }
                }
                .buttonStyle(.borderedProminent)
                .accessibilityIdentifier("composer.send")
                .disabled(isSending || draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 10)
            .background(Theme.pageBackground)
        }
    }

    private func submit() async {
        let text = draft.trimmingCharacters(in: .whitespacesAndNewlines)
        if let problem = Validation.messageProblem(text) {
            sendError = problem
            return
        }
        let ok = await onSend(text)
        if ok {
            draft = ""
            sendError = nil
        }
    }
}
