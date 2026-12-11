// Thread detail view showing the parent message, chronological replies with pagination and jump-to-latest,
// and a bottom reply composer with optional channel broadcast.

import SwiftUI

public struct ThreadDestination: Identifiable, Hashable, Sendable {
    public let rootId: String
    public let highlightId: String?

    public var id: String { "\(rootId):\(highlightId ?? "")" }

    public init(rootId: String, highlightId: String? = nil) {
        self.rootId = rootId
        self.highlightId = highlightId
    }
}

private struct ThreadViewerStart: Identifiable {
    let id: String
}

public struct ThreadView: View {
    @Environment(ChatStore.self) private var store
    let channel: Channel
    let rootId: String
    let initialHighlightId: String?
    let onOpenInChannel: ((String) -> Void)?

    @State private var isAtBottom: Bool = false
    @State private var showJumpLatest: Bool = false
    @State private var highlightedMessageId: String?
    @State private var actionError: String?
    @State private var editingMessage: Message?
    @State private var deletingMessage: Message?
    @State private var viewingProfile: User?
    @State private var viewing: ThreadViewerStart?
    @State private var didInitialHighlight: Bool = false

    public init(channel: Channel, rootId: String, initialHighlightId: String? = nil, onOpenInChannel: ((String) -> Void)? = nil) {
        self.channel = channel
        self.rootId = rootId
        self.initialHighlightId = initialHighlightId
        self.onOpenInChannel = onOpenInChannel
    }

    private var parentMessage: Message? {
        store.parentMessage(for: rootId, in: channel.id)
    }

    private var replies: [Message] {
        store.repliesByThread[rootId] ?? []
    }

    private var hasOlder: Bool {
        store.beforeCursorByThread[rootId] != nil
    }

    private var hasNewer: Bool {
        store.afterCursorByThread[rootId] != nil
    }

    private var read: ThreadRead? {
        store.threadReadsById[rootId]
    }

    private var dividerTargetId: String? {
        store.firstUnreadMessageId(in: replies, after: store.threadDividerById[rootId])
    }

    private var replyCount: Int {
        max(parentMessage?.thread?.count ?? 0, replies.filter { !$0.isDeleted }.count)
    }

    private var gallery: [ViewerImage] {
        guard let base = store.baseURL else { return [] }
        let all = (parentMessage.map { [$0] } ?? []) + replies
        return all.filter { !$0.isDeleted }.flatMap { m in
            m.files.filter(\.isImage).map { f in
                ViewerImage(
                    id: "\(m.id)/\(f.file)",
                    url: base.appendingPathComponent("files/\(f.file)"),
                    w: f.w ?? 1,
                    h: f.h ?? 1,
                    name: f.name,
                    author: m.author.name,
                    time: TimeFormatting.messageTime(m.createdAt, use24Hour: store.use24HourClock)
                )
            }
        }
    }

    public var body: some View {
        VStack(spacing: 0) {
            if let error = actionError ?? store.bannerError {
                HStack {
                    Text(error)
                        .font(.caption)
                        .foregroundStyle(Theme.destructive)
                    Spacer()
                    Button("Dismiss") {
                        actionError = nil
                        store.bannerError = nil
                    }
                    .font(.caption.weight(.semibold))
                }
                .padding(.horizontal, 14)
                .padding(.vertical, 8)
                .background(Theme.destructive.opacity(0.08))
            }

            if let read, read.unreadCount > 0 || read.markedUnread {
                UnreadBar(text: read.unreadCount > 0 ? "\(read.unreadCount) new \(read.unreadCount == 1 ? "reply" : "replies")" : "Marked as unread") {
                    markRead(keepDivider: false)
                }
            }

            threadBody
        }
        .background(Theme.pageBackground)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .principal) {
                VStack(spacing: 0) {
                    Text("Thread")
                        .font(.headline)
                    channelTitle(channel)
                        .font(.caption)
                        .foregroundStyle(Theme.secondaryText)
                }
            }
        }
        .task(id: rootId) {
            actionError = nil
            do {
                try await store.fetchThread(rootId: rootId, reset: true, around: initialHighlightId)
            } catch {
                actionError = error.localizedDescription
            }
        }
        .fullScreenCover(item: $viewing) { start in
            ImageViewer(items: gallery, start: start.id) {
                var t = Transaction()
                t.disablesAnimations = true
                withTransaction(t) { viewing = nil }
            }
        }
        .sheet(item: $viewingProfile) { user in
            ProfileSheet(initialUser: user)
        }
        .sheet(item: $editingMessage) { msg in
            EditMessageSheet(
                message: msg,
                fileBase: store.baseURL,
                onUpload: { data, name in
                    do {
                        return try await store.uploadFile(data: data, name: name)
                    } catch {
                        actionError = error.localizedDescription
                        return nil
                    }
                },
                onSave: { text, files in
                    try await store.editMessage(msg.id, text: text, files: files)
                }
            )
            .presentationDetents([.medium, .large])
        }
        .confirmationDialog(
            "Delete this message?",
            isPresented: Binding(
                get: { deletingMessage != nil },
                set: { if !$0 { deletingMessage = nil } }
            ),
            titleVisibility: .visible
        ) {
            Button("Delete", role: .destructive) {
                guard let msg = deletingMessage else { return }
                deletingMessage = nil
                Task {
                    do {
                        try await store.deleteMessage(msg.id)
                    } catch {
                        actionError = error.localizedDescription
                    }
                }
            }
            Button("Cancel", role: .cancel) { deletingMessage = nil }
        } message: {
            Text("Everyone in the channel will see a deleted message notice.")
        }
    }

    private var threadBody: some View {
        ScrollViewReader { proxy in
            ZStack(alignment: .bottomTrailing) {
                ScrollView {
                    LazyVStack(alignment: .leading, spacing: 2) {
                        if let parent = parentMessage {
                            row(for: parent, previous: nil)
                                .id(parent.id)
                        } else if store.isLoadingThread {
                            HStack {
                                Spacer()
                                ProgressView("Loading thread...")
                                    .padding(.vertical, 32)
                                Spacer()
                            }
                        }

                        if replyCount > 0 {
                            HStack(spacing: 10) {
                                Text(replyCount == 1 ? "1 reply" : "\(replyCount) replies")
                                    .font(.caption)
                                    .foregroundStyle(Theme.secondaryText)
                                Rectangle()
                                    .fill(Theme.border)
                                    .frame(height: 1)
                            }
                            .padding(.horizontal, 14)
                            .padding(.vertical, 8)
                        } else if !store.isLoadingThread {
                            Text("Reply below to start a thread.")
                                .font(.subheadline)
                                .foregroundStyle(Theme.secondaryText)
                                .padding(.leading, 56)
                                .padding(.trailing, 14)
                                .padding(.vertical, 12)
                        }

                        if hasOlder {
                            HStack {
                                Spacer()
                                Button {
                                    Task { await store.loadOlderReplies(for: rootId) }
                                } label: {
                                    if store.isLoadingOlderReplies {
                                        ProgressView()
                                    } else {
                                        Text("Load earlier replies")
                                            .font(.footnote.weight(.medium))
                                    }
                                }
                                .buttonStyle(.bordered)
                                .controlSize(.small)
                                Spacer()
                            }
                            .padding(.vertical, 8)
                        }

                        ForEach(Array(replies.enumerated()), id: \.element.id) { index, reply in
                            row(for: reply, previous: index > 0 ? replies[index - 1] : nil)
                                .id(reply.id)
                        }

                        if hasNewer {
                            ProgressView()
                                .frame(maxWidth: .infinity)
                                .padding(.vertical, 12)
                                .onAppear { Task { await store.loadNewerReplies(for: rootId) } }
                        }

                        Color.clear
                            .frame(height: 1)
                            .id("thread-bottom")
                    }
                    .padding(.vertical, 6)
                }
                .onScrollGeometryChange(for: Bool.self) { geo in
                    let maxOffset = max(0, geo.contentSize.height - geo.containerSize.height)
                    return (maxOffset - geo.contentOffset.y) < 120
                } action: { _, nearBottom in
                    isAtBottom = nearBottom
                    showJumpLatest = !nearBottom || hasNewer
                }
                .task(id: "\(isAtBottom) \(read?.unreadCount ?? 0) \(read?.markedUnread ?? false) \(hasNewer)") {
                    // Reading to the bottom marks the thread read but keeps the "New" line in place.
                    guard isAtBottom, !hasNewer, let read, read.unreadCount > 0, !read.markedUnread else { return }
                    try? await Task.sleep(nanoseconds: 700_000_000)
                    guard !Task.isCancelled else { return }
                    markRead(keepDivider: true)
                }
                .onChange(of: replies.last?.id) { oldLastId, newLastId in
                    guard let newLastId, newLastId != oldLastId else { return }
                    guard !hasNewer else { return }
                    let isMine = replies.last?.author.id == store.currentUser?.id
                    if isAtBottom || isMine {
                        withAnimation(.easeOut(duration: 0.2)) {
                            proxy.scrollTo("thread-bottom", anchor: .bottom)
                        }
                    }
                }
                .onChange(of: replies.count) { _, _ in
                    guard !didInitialHighlight, let targetId = initialHighlightId,
                          replies.contains(where: { $0.id == targetId })
                    else { return }
                    didInitialHighlight = true
                    Task {
                        withAnimation(.easeInOut(duration: 0.25)) {
                            proxy.scrollTo(targetId, anchor: .center)
                        }
                        highlightedMessageId = targetId
                        try? await Task.sleep(nanoseconds: 1_600_000_000)
                        if highlightedMessageId == targetId {
                            highlightedMessageId = nil
                        }
                    }
                }

                if showJumpLatest {
                    Button {
                        Task {
                            if hasNewer {
                                try? await store.fetchThread(rootId: rootId, reset: true)
                            }
                            withAnimation(.easeOut(duration: 0.25)) {
                                proxy.scrollTo("thread-bottom", anchor: .bottom)
                            }
                        }
                    } label: {
                        Image(systemName: "arrow.down")
                            .font(.subheadline.weight(.semibold))
                            .frame(width: 36, height: 36)
                            .background(Theme.pageBackground)
                            .foregroundStyle(Theme.primaryText)
                            .clipShape(Circle())
                            .overlay(Circle().stroke(Theme.border, lineWidth: 1))
                            .shadow(radius: 3)
                    }
                    .accessibilityLabel("Jump to latest")
                    .padding(.trailing, 14)
                    .padding(.bottom, 12)
                }
            }

            if channel.joined {
                ComposerView(
                    channelName: channel.title,
                    placeholder: "Reply in thread...",
                    broadcastChannelTitle: channel.title,
                    sendButtonTitle: "Reply",
                    isSending: store.isSending,
                    currentUserId: store.currentUser?.id,
                    onEditLastOwn: {
                        guard editingMessage == nil,
                              let lastOwn = replies.last(where: { !$0.isDeleted && !$0.isSystem && $0.author.id == store.currentUser?.id })
                        else { return false }
                        editingMessage = lastOwn
                        return true
                    },
                    onLoadMembers: {
                        (try? await store.members(of: channel.id)) ?? []
                    },
                    onUpload: { data, name in
                        do {
                            return try await store.uploadFile(data: data, name: name)
                        } catch {
                            actionError = error.localizedDescription
                            return nil
                        }
                    },
                    onSend: { text, files, alsoSend in
                        do {
                            try await store.sendMessage(
                                text: text,
                                files: files,
                                channelId: channel.id,
                                threadId: rootId,
                                alsoSend: alsoSend
                            )
                            return true
                        } catch {
                            actionError = error.localizedDescription
                            return false
                        }
                    }
                )
            }
        }
    }

    private func markRead(keepDivider: Bool) {
        Task {
            do {
                try await store.markThreadRead(rootId, keepDivider: keepDivider)
            } catch {
                actionError = error.localizedDescription
            }
        }
    }

    private func row(for message: Message, previous: Message?) -> some View {
        MessageRowView(
            message: message,
            use24HourClock: store.use24HourClock,
            isHighlighted: highlightedMessageId == message.id,
            isContinuation: dividerTargetId != message.id && MessageRowView.isContinuation(message, after: previous, inThread: true),
            isReadOnly: !channel.joined,
            isOwnMessage: message.author.id == store.currentUser?.id,
            inThread: true,
            channelName: channel.title,
            currentUserId: store.currentUser?.id,
            showsUnreadDivider: dividerTargetId == message.id,
            fileBase: store.baseURL,
            customEmoji: store.customEmojiByName,
            onOpenImage: { file in
                viewing = ThreadViewerStart(id: "\(message.id)/\(file.file)")
            },
            onOpenProfile: { user in
                viewingProfile = user
            },
            onOpenInChannel: (message.threadId == nil || message.alsoSend) && onOpenInChannel != nil ? {
                onOpenInChannel?(message.id)
            } : nil,
            onTogglePin: {
                Task {
                    do {
                        if message.pinned != nil {
                            try await store.unpinMessage(message)
                        } else {
                            try await store.pinMessage(message)
                        }
                    } catch {
                        actionError = error.localizedDescription
                    }
                }
            },
            onMarkUnread: message.threadId != nil && channel.joined ? {
                Task {
                    do {
                        try await store.markThreadRead(rootId, unreadFrom: message.id)
                    } catch {
                        actionError = error.localizedDescription
                    }
                }
            } : nil,
            onEdit: {
                editingMessage = message
            },
            onDelete: {
                deletingMessage = message
            },
            onToggleReaction: { emoji in
                Task {
                    await store.toggleReaction(on: message, emoji: emoji)
                }
            }
        )
    }
}
