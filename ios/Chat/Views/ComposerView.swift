// Message composer with active reply preview banner, photo and file attachments, and send validation.

import ImageIO
import PhotosUI
import SwiftUI
import UniformTypeIdentifiers

public struct ComposerView: View {
    let channelName: String
    let replyingTo: Message?
    let isSending: Bool
    let onCancelReply: () -> Void
    let onEditLastOwn: (() -> Bool)?
    let onUpload: (Data, String) async -> Attachment?
    let onSend: (String, [Attachment]) async -> Bool

    public init(
        channelName: String,
        replyingTo: Message?,
        isSending: Bool,
        onCancelReply: @escaping () -> Void,
        onEditLastOwn: (() -> Bool)? = nil,
        onUpload: @escaping (Data, String) async -> Attachment?,
        onSend: @escaping (String, [Attachment]) async -> Bool
    ) {
        self.channelName = channelName
        self.replyingTo = replyingTo
        self.isSending = isSending
        self.onCancelReply = onCancelReply
        self.onEditLastOwn = onEditLastOwn
        self.onUpload = onUpload
        self.onSend = onSend
    }

    @State private var draft: String = ""
    @State private var sendError: String?
    @State private var files: [Attachment] = []
    @State private var uploads = 0
    @State private var photoItems: [PhotosPickerItem] = []
    @State private var importing = false

    public var body: some View {
        VStack(spacing: 0) {
            Divider()

            if let reply = replyingTo {
                HStack(spacing: 8) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Replying to \(reply.author.name)")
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

            if !files.isEmpty || uploads > 0 {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 6) {
                        ForEach(files, id: \.file) { file in
                            HStack(spacing: 4) {
                                Text(file.name).lineLimit(1)
                                Button {
                                    files.removeAll { $0 == file }
                                } label: {
                                    Image(systemName: "xmark.circle.fill")
                                        .foregroundStyle(Theme.secondaryText)
                                }
                                .buttonStyle(.plain)
                                .accessibilityLabel("Remove \(file.name)")
                            }
                            .font(.caption)
                            .padding(.horizontal, 10)
                            .padding(.vertical, 5)
                            .background(Theme.surfaceBackground)
                            .clipShape(Capsule())
                        }
                        if uploads > 0 {
                            ProgressView().accessibilityLabel("Uploading")
                        }
                    }
                    .padding(.horizontal, 14)
                }
                .padding(.top, 8)
            }

            HStack(alignment: .bottom, spacing: 10) {
                Menu {
                    PhotosPicker(selection: $photoItems, matching: .images) {
                        Label("Photos", systemImage: "photo")
                    }
                    Button {
                        importing = true
                    } label: {
                        Label("Files", systemImage: "doc")
                    }
                } label: {
                    Image(systemName: "paperclip")
                        .font(.body)
                        .frame(width: 36, height: 36)
                }
                .accessibilityLabel("Attach files")
                .accessibilityIdentifier("composer.attach")

                composerField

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
                .disabled(
                    isSending || uploads > 0
                        || (files.isEmpty && draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                )
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 10)
            .background(Theme.pageBackground)
        }
        .onChange(of: photoItems) { _, items in
            guard !items.isEmpty else { return }
            photoItems = []
            for item in items {
                upload {
                    guard let data = try await item.loadTransferable(type: Data.self) else { return nil }
                    return (Self.shrunkPhoto(data) ?? data, "photo.jpg")
                }
            }
        }
        .fileImporter(isPresented: $importing, allowedContentTypes: [.item], allowsMultipleSelection: true) { result in
            guard case .success(let urls) = result else { return }
            for url in urls {
                upload {
                    let scoped = url.startAccessingSecurityScopedResource()
                    defer { if scoped { url.stopAccessingSecurityScopedResource() } }
                    return (try Data(contentsOf: url), url.lastPathComponent)
                }
            }
        }
    }

    private func upload(_ load: @escaping () async throws -> (Data, String)?) {
        uploads += 1
        Task {
            defer { uploads -= 1 }
            do {
                guard let (data, name) = try await load() else { return }
                if let file = await onUpload(data, name) { files.append(file) }
            } catch {
                sendError = error.localizedDescription
            }
        }
    }

    /// A photo as JPEG at most 2048 px on its long side, upright, so uploads stay small.
    private static func shrunkPhoto(_ data: Data) -> Data? {
        let options = [
            kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: 2048,
        ] as CFDictionary
        guard let source = CGImageSourceCreateWithData(data as CFData, nil),
            let cg = CGImageSourceCreateThumbnailAtIndex(source, 0, options)
        else { return nil }
        return UIImage(cgImage: cg).jpegData(compressionQuality: 0.85)
    }

    @ViewBuilder
    private var composerField: some View {
        let field = TextField("Message #\(channelName)", text: $draft, axis: .vertical)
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
        if #available(iOS 17.0, *) {
            field.onKeyPress(.upArrow) {
                guard draft.isEmpty, let onEditLastOwn, onEditLastOwn() else { return .ignored }
                return .handled
            }
        } else {
            field
        }
    }

    private func submit() async {
        let text = draft.trimmingCharacters(in: .whitespacesAndNewlines)
        if !(text.isEmpty && !files.isEmpty), let problem = Validation.messageProblem(text) {
            sendError = problem
            return
        }
        let ok = await onSend(text, files)
        if ok {
            draft = ""
            files = []
            sendError = nil
        }
    }
}
