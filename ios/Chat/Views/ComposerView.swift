// Message and thread composer with photo/file attachments, @mentions, optional thread broadcast toggle, and validation.

import ImageIO
import PhotosUI
import SwiftUI
import UniformTypeIdentifiers

public struct ComposerView: View {
    let placeholder: String
    let broadcastChannelTitle: String?
    let sendButtonTitle: String
    let isSending: Bool
    let currentUserId: String?
    /// The store's rename count, so open mention suggestions reload with new usernames.
    let renames: Int
    let onEditLastOwn: (() -> Bool)?
    let onLoadMembers: () async -> [User]
    let onUpload: (Data, String) async -> Attachment?
    let onSend: (String, [Attachment], Bool) async -> Bool

    public init(
        channelName: String,
        placeholder: String? = nil,
        broadcastChannelTitle: String? = nil,
        sendButtonTitle: String = "Send",
        isSending: Bool,
        currentUserId: String? = nil,
        renames: Int = 0,
        onEditLastOwn: (() -> Bool)? = nil,
        onLoadMembers: @escaping () async -> [User] = { [] },
        onUpload: @escaping (Data, String) async -> Attachment?,
        onSend: @escaping (String, [Attachment], Bool) async -> Bool
    ) {
        self.placeholder = placeholder ?? "Message \(channelName)"
        self.broadcastChannelTitle = broadcastChannelTitle
        self.sendButtonTitle = sendButtonTitle
        self.isSending = isSending
        self.currentUserId = currentUserId
        self.renames = renames
        self.onEditLastOwn = onEditLastOwn
        self.onLoadMembers = onLoadMembers
        self.onUpload = onUpload
        self.onSend = onSend
    }

    @State private var draft: String = ""
    @State private var alsoSend: Bool = false
    @State private var sendError: String?
    /// A picked file: a thumbnail for an image at once, its attachment once the upload is done.
    private struct Item: Identifiable {
        let id = UUID()
        let name: String
        let preview: UIImage?
        var file: Attachment?
    }

    @State private var items: [Item] = []
    @State private var photoItems: [PhotosPickerItem] = []
    @State private var importing = false
    /// Channel members for @mention suggestions, loaded when the user starts an @word.
    @State private var members: [User]?
    /// Counts member requests, so only the latest one sets the members.
    @State private var memberRequests = 0

    private func loadMembers() {
        memberRequests += 1
        let request = memberRequests
        Task {
            let got = await onLoadMembers()
            if request == memberRequests { members = got }
        }
    }

    /// The range of the @word being typed at the end of the draft, or nil.
    private var mentionRange: Range<String.Index>? {
        draft.range(of: #"(?<![\p{L}\p{M}\p{N}_@])@[\p{L}\p{M}\p{N}_.-]{0,21}$"#, options: .regularExpression)
    }

    /// Members whose username or a word of their display name starts with the typed @word, without the user.
    private var suggestions: [User] {
        guard let range = mentionRange, let members else { return [] }
        let q = draft[range].dropFirst().lowercased()
        return Array(
            members.filter { u in
                u.id != currentUserId
                    && (u.username.lowercased().hasPrefix(q)
                        || (u.displayName ?? "").lowercased().split(separator: " ").contains { $0.hasPrefix(q) })
            }
            .prefix(5))
    }

    public var body: some View {
        VStack(spacing: 0) {
            Divider()

            if let sendError {
                Text(sendError)
                    .font(.caption)
                    .foregroundStyle(Theme.destructive)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal, 14)
                    .padding(.top, 6)
            }

            if !items.isEmpty {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        ForEach(Array(items.enumerated()), id: \.element.id) { index, item in
                            itemView(item, index: index)
                        }
                    }
                    .padding(.horizontal, 14)
                    .padding(.top, 8)
                }
                .padding(.top, 4)
            }

            if !suggestions.isEmpty {
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(suggestions) { u in
                        Button {
                            if let range = mentionRange { draft.replaceSubrange(range, with: "@\(u.username) ") }
                        } label: {
                            HStack(spacing: 8) {
                                Text(u.name)
                                    .fontWeight(.medium)
                                    .foregroundStyle(Theme.primaryText)
                                if u.displayName != nil {
                                    Text("@\(u.username)")
                                        .font(.subheadline)
                                        .foregroundStyle(Theme.secondaryText)
                                }
                                Spacer()
                            }
                            .padding(.horizontal, 14)
                            .padding(.vertical, 10)
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .accessibilityIdentifier("composer.mention.\(u.username)")
                    }
                }
                .background(Theme.pageBackground)
                Divider()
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
                        Text(sendButtonTitle)
                            .font(.subheadline.weight(.semibold))
                    }
                }
                .buttonStyle(.borderedProminent)
                .accessibilityIdentifier("composer.send")
                .disabled(
                    isSending || items.contains { $0.file == nil }
                        || (items.isEmpty && draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                )
            }
            .padding(.horizontal, 12)
            .padding(.top, 10)
            .padding(.bottom, broadcastChannelTitle == nil ? 10 : 6)
            .background(Theme.pageBackground)

            if let broadcastChannelTitle {
                Button {
                    alsoSend.toggle()
                } label: {
                    HStack(spacing: 6) {
                        Image(systemName: alsoSend ? "checkmark.square.fill" : "square")
                            .foregroundStyle(alsoSend ? Theme.accent : Theme.secondaryText)
                        Text("Also send to \(broadcastChannelTitle)")
                            .font(.caption)
                            .foregroundStyle(Theme.secondaryText)
                        Spacer()
                    }
                    .padding(.horizontal, 14)
                    .padding(.bottom, 10)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .background(Theme.pageBackground)
                .accessibilityIdentifier("composer.alsoSend")
                .accessibilityAddTraits(alsoSend ? .isSelected : [])
            }
        }
        .onChange(of: mentionRange != nil) { _, typing in
            members = nil
            if typing { loadMembers() }
        }
        .onChange(of: renames) {
            if mentionRange != nil { loadMembers() }
        }
        .onChange(of: photoItems) { _, items in
            guard !items.isEmpty else { return }
            photoItems = []
            for item in items {
                upload {
                    guard let data = try await item.loadTransferable(type: Data.self) else { return nil }
                    return (Self.thumbnail(data, maxPixels: 2048)?.jpegData(compressionQuality: 0.85) ?? data, "photo.jpg")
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

    /// An image as a 64 pt thumbnail, dimmed while it uploads; any other file as a name chip.
    @ViewBuilder
    private func itemView(_ item: Item, index: Int) -> some View {
        let remove = Button {
            items.removeAll { $0.id == item.id }
        } label: {
            Image(systemName: "xmark.circle.fill")
                .symbolRenderingMode(.palette)
                .foregroundStyle(Theme.primaryText, Theme.surfaceBackground)
                .font(.system(size: 20))
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Remove \(item.name)")
        let content: AnyView = if let preview = item.preview {
            AnyView(
                Image(uiImage: preview)
                    .resizable()
                    .scaledToFill()
                    .frame(width: 64, height: 64)
                    .clipShape(RoundedRectangle(cornerRadius: Theme.innerRadius))
                    .opacity(item.file == nil ? 0.45 : 1)
                    .overlay {
                        if item.file == nil { ProgressView() }
                    }
                    .overlay(alignment: .topTrailing) { remove.offset(x: 6, y: -6) }
                    .accessibilityElement(children: .contain)
                    .accessibilityLabel(item.name)
            )
        } else {
            AnyView(
                HStack(spacing: 4) {
                    Text(item.name).lineLimit(1)
                    if item.file == nil { ProgressView().controlSize(.small) }
                    remove
                }
                .font(.caption)
                .padding(.leading, 10)
                .padding(.trailing, 4)
                .padding(.vertical, 4)
                .background(Theme.surfaceBackground)
                .clipShape(Capsule())
            )
        }
        content.contextMenu {
            if index > 0 {
                Button {
                    items.swapAt(index, index - 1)
                } label: {
                    Label("Move earlier", systemImage: "arrow.left")
                }
            }
            if index < items.count - 1 {
                Button {
                    items.swapAt(index, index + 1)
                } label: {
                    Label("Move later", systemImage: "arrow.right")
                }
            }
            Button(role: .destructive) {
                items.removeAll { $0.id == item.id }
            } label: {
                Label("Remove", systemImage: "trash")
            }
        }
    }

    private func upload(_ load: @escaping () async throws -> (Data, String)?) {
        guard items.count < 10 else {
            sendError = "Attach at most 10 files."
            return
        }
        Task {
            do {
                guard let (data, name) = try await load() else { return }
                guard items.count < 10 else {
                    sendError = "Attach at most 10 files."
                    return
                }
                let item = Item(name: name, preview: Self.thumbnail(data, maxPixels: 192))
                items.append(item)
                let file = await onUpload(data, name)
                guard let index = items.firstIndex(where: { $0.id == item.id }) else { return }
                if let file { items[index].file = file } else { items.remove(at: index) }
            } catch {
                sendError = error.localizedDescription
            }
        }
    }

    /// An image at most maxPixels on its long side, upright, or nil when the data is no image.
    static func thumbnail(_ data: Data, maxPixels: Int) -> UIImage? {
        let options = [
            kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: maxPixels,
        ] as CFDictionary
        guard let source = CGImageSourceCreateWithData(data as CFData, nil),
            let cg = CGImageSourceCreateThumbnailAtIndex(source, 0, options)
        else { return nil }
        return UIImage(cgImage: cg)
    }

    @ViewBuilder
    private var composerField: some View {
        let field = TextField(placeholder, text: $draft, axis: .vertical)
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
        let files = items.compactMap(\.file)
        if !(text.isEmpty && !files.isEmpty), let problem = Validation.messageProblem(text) {
            sendError = problem
            return
        }
        let sendAlso = broadcastChannelTitle != nil && alsoSend
        let ok = await onSend(text, files, sendAlso)
        if ok {
            draft = ""
            alsoSend = false
            items = []
            sendError = nil
        }
    }
}
