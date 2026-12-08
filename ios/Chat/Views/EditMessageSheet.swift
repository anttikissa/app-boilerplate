// Sheet for editing a message's text and attachments (add, remove, and reorder).

import PhotosUI
import SwiftUI
import UniformTypeIdentifiers

public struct EditMessageSheet: View {
    private struct Item: Identifiable {
        let id = UUID()
        let name: String
        let preview: UIImage?
        var file: Attachment?
    }

    let message: Message
    let fileBase: URL?
    let onUpload: (Data, String) async -> Attachment?
    let onSave: (String, [Attachment]) async throws -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var draft: String
    @State private var items: [Item]
    @State private var photoItems: [PhotosPickerItem] = []
    @State private var importing: Bool = false
    @State private var isSaving: Bool = false
    @State private var errorMessage: String?

    public init(
        message: Message,
        fileBase: URL?,
        onUpload: @escaping (Data, String) async -> Attachment?,
        onSave: @escaping (String, [Attachment]) async throws -> Void
    ) {
        self.message = message
        self.fileBase = fileBase
        self.onUpload = onUpload
        self.onSave = onSave
        _draft = State(initialValue: message.text)
        _items = State(initialValue: message.files.map { Item(name: $0.name, preview: nil, file: $0) })
    }

    private var hasUploading: Bool {
        items.contains { $0.file == nil }
    }

    private var canSave: Bool {
        !isSaving && !hasUploading && (!draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || !items.isEmpty)
    }

    public var body: some View {
        NavigationStack {
            Form {
                if let errorMessage {
                    Section {
                        Text(errorMessage)
                            .font(.footnote)
                            .foregroundStyle(Theme.destructive)
                    }
                }

                Section("Message") {
                    TextField("Message", text: $draft, axis: .vertical)
                        .lineLimit(3...8)
                        .accessibilityIdentifier("edit.input")
                        .onChange(of: draft) { _, _ in
                            if errorMessage != nil { errorMessage = nil }
                        }
                }

                Section("Attachments") {
                    ForEach(Array(items.enumerated()), id: \.element.id) { index, item in
                        rowView(item, index: index)
                    }
                    .onMove { from, to in
                        items.move(fromOffsets: from, toOffset: to)
                    }
                    .onDelete { offsets in
                        items.remove(atOffsets: offsets)
                    }

                    PhotosPicker(
                        selection: $photoItems,
                        maxSelectionCount: max(1, 10 - items.count),
                        matching: .images
                    ) {
                        Label("Add photos", systemImage: "photo")
                    }
                    .disabled(items.count >= 10)

                    Button {
                        importing = true
                    } label: {
                        Label("Add files", systemImage: "doc")
                    }
                    .disabled(items.count >= 10)
                }
            }
            .navigationTitle("Edit message")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                        .disabled(isSaving)
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") {
                        Task { await save() }
                    }
                    .fontWeight(.semibold)
                    .disabled(!canSave)
                    .accessibilityIdentifier("edit.save")
                }
            }
            .onChange(of: photoItems) { _, picked in
                guard !picked.isEmpty else { return }
                photoItems = []
                for pickedItem in picked {
                    upload {
                        guard let data = try await pickedItem.loadTransferable(type: Data.self) else { return nil }
                        return (
                            ComposerView.thumbnail(data, maxPixels: 2048)?.jpegData(compressionQuality: 0.85) ?? data,
                            "photo.jpg"
                        )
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
    }

    @ViewBuilder
    private func rowView(_ item: Item, index: Int) -> some View {
        HStack(spacing: 10) {
            thumbnailView(item)

            Text(item.name)
                .font(.subheadline)
                .lineLimit(1)

            Spacer(minLength: 4)

            if item.file == nil {
                ProgressView()
                    .controlSize(.small)
            }

            if items.count > 1 {
                Button {
                    guard index > 0 else { return }
                    items.swapAt(index, index - 1)
                } label: {
                    Image(systemName: "chevron.up")
                }
                .buttonStyle(.borderless)
                .disabled(index == 0)
                .accessibilityLabel("Move \(item.name) earlier")

                Button {
                    guard index < items.count - 1 else { return }
                    items.swapAt(index, index + 1)
                } label: {
                    Image(systemName: "chevron.down")
                }
                .buttonStyle(.borderless)
                .disabled(index == items.count - 1)
                .accessibilityLabel("Move \(item.name) later")
            }

            Button {
                items.removeAll { $0.id == item.id }
            } label: {
                Image(systemName: "xmark.circle.fill")
                    .foregroundStyle(Theme.secondaryText)
            }
            .buttonStyle(.borderless)
            .accessibilityLabel("Remove \(item.name)")
        }
    }

    @ViewBuilder
    private func thumbnailView(_ item: Item) -> some View {
        if let preview = item.preview {
            Image(uiImage: preview)
                .resizable()
                .scaledToFill()
                .frame(width: 44, height: 44)
                .clipShape(RoundedRectangle(cornerRadius: Theme.innerRadius))
                .opacity(item.file == nil ? 0.45 : 1)
        } else if let file = item.file, file.isImage, let fileBase {
            AsyncImage(url: fileBase.appendingPathComponent("files/\(file.file)")) { image in
                image.resizable().scaledToFill()
            } placeholder: {
                Theme.surfaceBackground
            }
            .frame(width: 44, height: 44)
            .clipShape(RoundedRectangle(cornerRadius: Theme.innerRadius))
        } else {
            Image(systemName: "doc")
                .frame(width: 44, height: 44)
                .background(Theme.surfaceBackground)
                .clipShape(RoundedRectangle(cornerRadius: Theme.innerRadius))
        }
    }

    private func upload(_ load: @escaping () async throws -> (Data, String)?) {
        guard items.count < 10 else {
            errorMessage = "Attach at most 10 files."
            return
        }
        Task {
            do {
                guard let (data, name) = try await load() else { return }
                guard items.count < 10 else {
                    errorMessage = "Attach at most 10 files."
                    return
                }
                let item = Item(name: name, preview: ComposerView.thumbnail(data, maxPixels: 192))
                items.append(item)
                let file = await onUpload(data, name)
                guard let idx = items.firstIndex(where: { $0.id == item.id }) else { return }
                if let file {
                    items[idx].file = file
                } else {
                    items.remove(at: idx)
                    errorMessage = "Could not upload \(name)."
                }
            } catch {
                errorMessage = error.localizedDescription
            }
        }
    }

    private func save() async {
        let trimmed = draft.trimmingCharacters(in: .whitespacesAndNewlines)
        let files = items.compactMap(\.file)
        if !(trimmed.isEmpty && !files.isEmpty), let problem = Validation.messageProblem(trimmed) {
            errorMessage = problem
            return
        }
        isSaving = true
        errorMessage = nil
        do {
            try await onSave(trimmed, files)
            dismiss()
        } catch {
            errorMessage = error.localizedDescription
        }
        isSaving = false
    }
}
