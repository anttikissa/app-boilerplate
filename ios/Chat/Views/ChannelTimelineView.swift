// Channel timeline with history pagination, scroll-position preservation, reply jump, and live updates.

import SwiftUI

private struct ViewerStart: Identifiable {
    let id: String
}

public struct ChannelTimelineView: View {
    @Environment(ChatStore.self) private var store
    let channel: Channel

    @State private var isAtBottom: Bool = true
    @State private var unreadBelowCount: Int = 0
    @State private var highlightedMessageId: String?
    @State private var actionError: String?
    @State private var isJoining: Bool = false
    @State private var editingMessage: Message?
    @State private var deletingMessage: Message?
    @State private var showingRenameAlert: Bool = false
    @State private var renameDraft: String = ""
    @State private var showingAddAlert: Bool = false
    @State private var addDraft: String = ""
    @State private var showingPinsSheet: Bool = false
    @State private var pendingJumpId: String?
    @State private var activeThread: ThreadDestination?
    @State private var viewing: ViewerStart?
    @State private var viewingProfile: User?

    public init(channel: Channel) {
        self.channel = channel
    }

    private var messages: [Message] {
        store.messagesByChannel[channel.id] ?? []
    }

    /// The store's current copy of the channel, with live unread counts.
    private var live: Channel {
        store.channelsById[channel.id] ?? channel
    }

    private var dividerTargetId: String? {
        store.firstUnreadMessageId(in: messages, after: store.channelDividerById[channel.id])
    }

    /// Every loaded image of the channel, oldest first, for the viewer to turn through.
    private var gallery: [ViewerImage] {
        guard let base = store.baseURL else { return [] }
        return messages.filter { !$0.isDeleted }.flatMap { m in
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

    private var hasOlder: Bool {
        store.beforeCursorByChannel[channel.id] != nil
    }

    /// The timeline shows an older window, such as after a jump, and the newest messages are not loaded.
    private var hasNewer: Bool {
        store.afterCursorByChannel[channel.id] != nil
    }

    public var body: some View {
        VStack(spacing: 0) {
            if store.connectionState == .offline {
                statusStrip(text: "Offline - showing saved messages", icon: "wifi.slash")
            } else if store.connectionState == .reconnecting {
                statusStrip(text: "Reconnecting...", icon: "arrow.triangle.2.circlepath")
            }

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

            if live.joined, live.unreadCount > 0 || live.markedUnread {
                UnreadBar(text: live.unreadCount > 0 ? "\(live.unreadCount) new \(live.unreadCount == 1 ? "message" : "messages")" : "Marked as unread") {
                    markRead(keepDivider: false)
                }
            }

            timelineBody
        }
        .background(Theme.pageBackground)
        .navigationTitle(channel.title)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if channel.isPrivate {
                ToolbarItem(placement: .principal) {
                    channelTitle(channel).font(.headline)
                }
            }
            if channel.pinCount > 0 {
                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                        showingPinsSheet = true
                    } label: {
                        HStack(spacing: 4) {
                            Image(systemName: "pin")
                            Text("\(channel.pinCount)")
                                .monospacedDigit()
                        }
                    }
                    .accessibilityLabel("\(channel.pinCount) pinned \(channel.pinCount == 1 ? "message" : "messages")")
                }
            }
            ToolbarItem(placement: .topBarTrailing) {
                Menu {
                    Text("\(channel.memberCount) \(channel.memberCount == 1 ? "member" : "members")")
                    if channel.joined {
                        Button {
                            renameDraft = channel.name
                            showingRenameAlert = true
                        } label: {
                            Label("Rename channel", systemImage: "pencil")
                        }
                        if channel.isPrivate {
                            Button {
                                addDraft = ""
                                showingAddAlert = true
                            } label: {
                                Label("Add people", systemImage: "person.badge.plus")
                            }
                        }
                        Button(role: .destructive) {
                            Task {
                                do {
                                    try await store.leaveChannel(channel.id)
                                } catch {
                                    actionError = error.localizedDescription
                                }
                            }
                        } label: {
                            Label("Leave channel", systemImage: "rectangle.portrait.and.arrow.right")
                        }
                    } else {
                        Button {
                            Task { await performJoin() }
                        } label: {
                            Label("Join channel", systemImage: "person.badge.plus")
                        }
                    }
                } label: {
                    Image(systemName: "ellipsis.circle")
                }
                .accessibilityLabel("Channel options")
            }
        }
        .task(id: channel.id) {
            unreadBelowCount = 0
            isAtBottom = true
            actionError = nil
            await store.selectChannel(channel.id)
        }
        .fullScreenCover(item: $viewing) { start in
            ImageViewer(items: gallery, start: start.id) {
                // The image has left the screen already; the cover goes without its slide.
                var t = Transaction()
                t.disablesAnimations = true
                withTransaction(t) { viewing = nil }
            }
        }
        .alert("Rename channel", isPresented: $showingRenameAlert) {
            TextField("Channel name", text: $renameDraft)
            Button("Cancel", role: .cancel) {}
            Button("Save") {
                let target = renameDraft.trimmingCharacters(in: .whitespacesAndNewlines)
                guard !target.isEmpty else { return }
                Task {
                    do {
                        try await store.renameChannel(channel.id, name: target)
                    } catch {
                        actionError = error.localizedDescription
                    }
                }
            }
        }
        .alert("Add people", isPresented: $showingAddAlert) {
            TextField("Username", text: $addDraft)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
            Button("Cancel", role: .cancel) {}
            Button("Add") {
                let username = addDraft.trimmingCharacters(in: .whitespacesAndNewlines)
                guard !username.isEmpty else { return }
                Task {
                    do {
                        try await store.addMember(channel.id, username: username)
                    } catch {
                        actionError = error.localizedDescription
                    }
                }
            }
        }
        .navigationDestination(item: $activeThread) { dest in
            ThreadView(
                channel: channel,
                rootId: dest.rootId,
                initialHighlightId: dest.highlightId,
                onOpenInChannel: { msgId in
                    pendingJumpId = msgId
                    activeThread = nil
                }
            )
        }
        .sheet(item: $viewingProfile) { user in
            ProfileSheet(initialUser: user)
        }
        .sheet(isPresented: $showingPinsSheet) {
            PinnedMessagesSheet(
                channel: channel,
                onSelect: { msg in
                    showingPinsSheet = false
                    if let tid = msg.threadId {
                        activeThread = ThreadDestination(rootId: tid, highlightId: msg.id)
                    } else {
                        pendingJumpId = msg.id
                    }
                }
            )
            .presentationDetents([.medium, .large])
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

    private func statusStrip(text: String, icon: String) -> some View {
        HStack(spacing: 6) {
            Image(systemName: icon)
                .font(.caption)
            Text(text)
                .font(.caption)
            Spacer()
        }
        .foregroundStyle(Theme.secondaryText)
        .padding(.horizontal, 14)
        .padding(.vertical, 6)
        .background(Theme.surfaceBackground)
    }

    private var joinPreviewBar: some View {
        VStack(spacing: 0) {
            Divider()
            VStack(spacing: 12) {
                VStack(spacing: 4) {
                    Text("You are previewing #\(channel.name)")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(Theme.primaryText)
                    Text("Join to send messages, react, and get live updates.")
                        .font(.footnote)
                        .foregroundStyle(Theme.secondaryText)
                        .multilineTextAlignment(.center)
                }
                Button {
                    Task { await performJoin() }
                } label: {
                    if isJoining {
                        ProgressView()
                            .tint(.white)
                    } else {
                        Text("Join channel")
                            .font(.subheadline.weight(.semibold))
                    }
                }
                .buttonStyle(.borderedProminent)
                .accessibilityIdentifier("channel.joinGateButton")
                .disabled(isJoining)
            }
            .padding(16)
            .frame(maxWidth: .infinity)
            .background(Theme.surfaceBackground)
        }
    }

    private var timelineBody: some View {
        ScrollViewReader { proxy in
            ZStack(alignment: .bottom) {
                ScrollView {
                    LazyVStack(alignment: .leading, spacing: 2) {
                        if hasOlder {
                            HStack {
                                Spacer()
                                Button {
                                    Task { await store.loadOlderMessages() }
                                } label: {
                                    if store.isLoadingOlder {
                                        ProgressView()
                                    } else {
                                        Text("Load earlier messages")
                                            .font(.footnote.weight(.medium))
                                    }
                                }
                                .buttonStyle(.bordered)
                                .controlSize(.small)
                                Spacer()
                            }
                            .padding(.vertical, 12)
                        }

                        if store.isLoadingHistory && messages.isEmpty {
                            HStack {
                                Spacer()
                                ProgressView("Loading messages...")
                                    .padding(.vertical, 40)
                                Spacer()
                            }
                        } else if messages.isEmpty {
                            Text(channel.joined ? "No messages yet. Say hello." : "No messages yet.")
                                .font(.subheadline)
                                .foregroundStyle(Theme.secondaryText)
                                .frame(maxWidth: .infinity, alignment: .center)
                                .padding(.vertical, 48)
                        } else {
                            ForEach(Array(messages.enumerated()), id: \.element.id) { index, message in
                                MessageRowView(
                                    message: message,
                                    use24HourClock: store.use24HourClock,
                                    isHighlighted: highlightedMessageId == message.id,
                                    isContinuation: dividerTargetId != message.id
                                        && MessageRowView.isContinuation(message, after: index > 0 ? messages[index - 1] : nil),
                                    isReadOnly: !channel.joined,
                                    isOwnMessage: message.author.id == store.currentUser?.id,
                                    currentUserId: store.currentUser?.id,
                                    showsUnreadDivider: dividerTargetId == message.id,
                                    fileBase: store.baseURL,
                                    customEmoji: store.customEmojiByName,
                                    onOpenImage: { file in
                                        viewing = ViewerStart(id: "\(message.id)/\(file.file)")
                                    },
                                    onOpenProfile: { user in
                                        viewingProfile = user
                                    },
                                    onReply: {
                                        activeThread = ThreadDestination(rootId: message.threadId ?? message.id)
                                    },
                                    onOpenThread: {
                                        activeThread = ThreadDestination(rootId: message.id)
                                    },
                                    onOpenBroadcast: { rootId, replyId in
                                        activeThread = ThreadDestination(rootId: rootId, highlightId: replyId)
                                    },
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
                                    onMarkUnread: channel.joined ? {
                                        Task {
                                            do {
                                                try await store.markChannelRead(channel.id, unreadFrom: message.id)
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
                                .id(message.id)
                            }
                        }

                        if hasNewer {
                            ProgressView()
                                .frame(maxWidth: .infinity)
                                .padding(.vertical, 12)
                                .onAppear { Task { await store.loadNewerMessages() } }
                        }

                        Color.clear
                            .frame(height: 1)
                            .id("timeline-bottom")
                    }
                    .padding(.vertical, 6)
                }
                .onScrollGeometryChange(for: Bool.self) { geo in
                    let maxOffset = max(0, geo.contentSize.height - geo.containerSize.height)
                    return (maxOffset - geo.contentOffset.y) < 60
                } action: { _, nearBottom in
                    isAtBottom = nearBottom
                    if nearBottom {
                        unreadBelowCount = 0
                    }
                }
                .task(id: "\(isAtBottom) \(live.unreadCount) \(live.markedUnread) \(hasNewer)") {
                    // Reading to the bottom marks the channel read but keeps the "New" line in place.
                    guard isAtBottom, !hasNewer, live.joined, live.unreadCount > 0, !live.markedUnread else { return }
                    try? await Task.sleep(nanoseconds: 700_000_000)
                    guard !Task.isCancelled else { return }
                    markRead(keepDivider: true)
                }
                .onChange(of: messages.last?.id) { oldLastId, newLastId in
                    guard let newLastId, newLastId != oldLastId else { return }
                    guard !hasNewer else { return }
                    let isMine = messages.last?.author.id == store.currentUser?.id
                    if isAtBottom || isMine || oldLastId == nil {
                        withAnimation(.easeOut(duration: 0.2)) {
                            proxy.scrollTo("timeline-bottom", anchor: .bottom)
                        }
                        unreadBelowCount = 0
                    } else {
                        // Leave reading position untouched when scrolled back.
                        unreadBelowCount += 1
                    }
                }
                .onAppear {
                    if activeThread == nil, let targetId = pendingJumpId {
                        pendingJumpId = nil
                        jumpToMessage(targetId, proxy: proxy)
                    } else if !messages.isEmpty && highlightedMessageId == nil {
                        proxy.scrollTo("timeline-bottom", anchor: .bottom)
                    }
                }
                .onChange(of: pendingJumpId) { _, targetId in
                    guard activeThread == nil, let targetId else { return }
                    pendingJumpId = nil
                    jumpToMessage(targetId, proxy: proxy)
                }
                .onChange(of: activeThread) { _, next in
                    if next == nil, let targetId = pendingJumpId {
                        pendingJumpId = nil
                        jumpToMessage(targetId, proxy: proxy)
                    }
                }
                .task(id: store.jumpTarget) {
                    guard let target = store.jumpTarget, target.channelId == channel.id else { return }
                    if let tid = target.threadId {
                        if store.jumpTarget == target { store.jumpTarget = nil }
                        activeThread = ThreadDestination(rootId: tid, highlightId: target.messageId)
                        return
                    }
                    _ = await store.loadAround(target.messageId, in: channel.id)
                    if store.jumpTarget == target { store.jumpTarget = nil }
                    jumpToMessage(target.messageId, proxy: proxy)
                }

                if hasNewer {
                    Button {
                        Task {
                            isAtBottom = true
                            await store.jumpToNewest()
                            unreadBelowCount = 0
                            proxy.scrollTo("timeline-bottom", anchor: .bottom)
                        }
                    } label: {
                        Label("Jump to newest", systemImage: "arrow.down")
                            .font(.footnote.weight(.semibold))
                            .padding(.horizontal, 14)
                            .padding(.vertical, 8)
                            .background(Theme.accent)
                            .foregroundStyle(.white)
                            .clipShape(Capsule())
                            .shadow(radius: 3)
                    }
                    .padding(.bottom, 12)
                } else if unreadBelowCount > 0 {
                    Button {
                        unreadBelowCount = 0
                        withAnimation(.easeOut(duration: 0.25)) {
                            proxy.scrollTo("timeline-bottom", anchor: .bottom)
                        }
                    } label: {
                        Label(
                            unreadBelowCount == 1 ? "New message" : "\(unreadBelowCount) new messages",
                            systemImage: "arrow.down"
                        )
                        .font(.footnote.weight(.semibold))
                        .padding(.horizontal, 14)
                        .padding(.vertical, 8)
                        .background(Theme.accent)
                        .foregroundStyle(.white)
                        .clipShape(Capsule())
                        .shadow(radius: 3)
                    }
                    .padding(.bottom, 12)
                }
            }

            if channel.joined {
                ComposerView(
                    channelName: channel.title,
                    isSending: store.isSending,
                    currentUserId: store.currentUser?.id,
                    onEditLastOwn: {
                        guard editingMessage == nil,
                              let lastOwn = messages.last(where: { !$0.isDeleted && !$0.isSystem && $0.author.id == store.currentUser?.id })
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
                    onSend: { text, files, _ in
                        do {
                            try await store.sendMessage(text: text, files: files)
                            return true
                        } catch {
                            actionError = error.localizedDescription
                            return false
                        }
                    }
                )
            } else {
                joinPreviewBar
            }
        }
    }

    private func markRead(keepDivider: Bool) {
        Task {
            do {
                try await store.markChannelRead(channel.id, keepDivider: keepDivider)
            } catch {
                actionError = error.localizedDescription
            }
        }
    }

    private func jumpToMessage(_ id: String, proxy: ScrollViewProxy) {
        Task { await jump(to: id, proxy: proxy) }
    }

    private func jump(to id: String, proxy: ScrollViewProxy) async {
        guard await store.loadAround(id, in: channel.id) else {
            actionError = "Message could not be found in history."
            return
        }
        withAnimation(.easeInOut(duration: 0.3)) {
            proxy.scrollTo(id, anchor: .center)
        }
        highlightedMessageId = id
        try? await Task.sleep(nanoseconds: 1_600_000_000)
        if highlightedMessageId == id {
            highlightedMessageId = nil
        }
    }

    private func performJoin() async {
        isJoining = true
        defer { isJoining = false }
        actionError = nil
        do {
            try await store.joinChannel(channel.id)
        } catch {
            actionError = error.localizedDescription
        }
    }
}

private struct PinnedMessagesSheet: View {
    @Environment(ChatStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    let channel: Channel
    let onSelect: (Message) -> Void

    @State private var pins: [Message] = []
    @State private var isLoading: Bool = true
    @State private var loadError: String?

    var body: some View {
        NavigationStack {
            Group {
                if isLoading {
                    ProgressView("Loading pinned messages...")
                } else if let loadError {
                    ContentUnavailableView("Could not load pins", systemImage: "exclamationmark.triangle", description: Text(loadError))
                } else if pins.isEmpty {
                    ContentUnavailableView("No pinned messages", systemImage: "pin.slash", description: Text("Pin important messages from the message menu."))
                } else {
                    List(pins) { msg in
                        Button {
                            onSelect(msg)
                        } label: {
                            VStack(alignment: .leading, spacing: 4) {
                                HStack(spacing: 6) {
                                    Text(msg.author.name)
                                        .font(.subheadline.weight(.semibold))
                                        .foregroundStyle(Theme.primaryText)
                                    Text(TimeFormatting.messageTime(msg.createdAt, use24Hour: store.use24HourClock))
                                        .font(.caption)
                                        .foregroundStyle(Theme.secondaryText)
                                    if let pin = msg.pinned {
                                        Text("· Pinned by \(pin.by.name)")
                                            .font(.caption)
                                            .foregroundStyle(Theme.secondaryText)
                                            .lineLimit(1)
                                    }
                                }
                                Text(msg.summary)
                                    .font(.body)
                                    .foregroundStyle(Theme.primaryText)
                                    .lineLimit(2)
                            }
                            .padding(.vertical, 2)
                        }
                        .swipeActions(edge: .trailing) {
                            if channel.joined {
                                Button("Unpin", role: .destructive) {
                                    Task {
                                        do {
                                            try await store.unpinMessage(msg)
                                            pins.removeAll { $0.id == msg.id }
                                        } catch {
                                            loadError = error.localizedDescription
                                        }
                                    }
                                }
                            }
                        }
                    }
                    .listStyle(.plain)
                }
            }
            .navigationTitle("Pinned messages")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("Done") { dismiss() }
                }
            }
            .task {
                isLoading = true
                defer { isLoading = false }
                do {
                    pins = try await store.pins(in: channel.id)
                } catch {
                    loadError = error.localizedDescription
                }
            }
        }
    }
}
