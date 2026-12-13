// Sidebar / root list of joined and browseable channels, with message search and actions to create a channel or
// open Settings.

import SwiftUI

public struct ChannelListView: View {
    @Environment(ChatStore.self) private var store
    @Binding var showingNewChannel: Bool
    @Binding var showingSettings: Bool
    @State private var query = ""
    @State private var search: SearchResponse?
    @State private var searched = ""
    /// Counts search requests (new query, rename refresh, next page), so only the latest one shows its answer.
    @State private var searches = 0

    public init(
        showingNewChannel: Binding<Bool>,
        showingSettings: Binding<Bool>
    ) {
        self._showingNewChannel = showingNewChannel
        self._showingSettings = showingSettings
    }

    public var body: some View {
        @Bindable var bindableStore = store
        List(selection: $bindableStore.selectedChannelId) {
            if !query.trimmingCharacters(in: .whitespaces).isEmpty {
                searchResults
            } else {
                channelSections
            }
        }
        .searchable(text: $query, prompt: "Search messages")
        .task(id: query) {
            let q = query.trimmingCharacters(in: .whitespaces)
            searches += 1
            let request = searches
            guard !q.isEmpty else { return search = nil }
            try? await Task.sleep(nanoseconds: 250_000_000)
            guard !Task.isCancelled, let found = try? await store.search(q), request == searches else { return }
            search = found
            searched = q
        }
        // A rename rewrites mentions on the server and can change which messages match, so search again,
        // keeping as many results as are shown.
        .onChange(of: store.renames) {
            // A query still waiting for its answer fetches fresh results itself.
            guard let shown = search?.results.count, !searched.isEmpty,
                searched == query.trimmingCharacters(in: .whitespaces)
            else { return }
            let q = searched
            searches += 1
            let request = searches
            Task {
                guard var found = try? await store.search(q) else { return }
                while let next = found.next, found.results.count < shown {
                    guard let more = try? await store.search(q, offset: next) else { return }
                    found = SearchResponse(results: found.results + more.results, total: more.total, next: more.next)
                }
                if request == searches { search = found }
            }
        }
        .listStyle(.insetGrouped)
        .navigationTitle("Channels")
        .refreshable {
            await store.syncAndConnect()
        }
        .toolbar {
            ToolbarItem(placement: .topBarLeading) {
                Button {
                    showingSettings = true
                } label: {
                    Image(systemName: "gearshape")
                }
                .accessibilityLabel("Settings")
                .accessibilityIdentifier("nav.settings")
            }
            ToolbarItem(placement: .topBarTrailing) {
                Button {
                    showingNewChannel = true
                } label: {
                    Image(systemName: "plus")
                }
                .accessibilityLabel("New channel")
                .accessibilityIdentifier("nav.newChannel")
            }
        }
    }

    @ViewBuilder
    private var searchResults: some View {
        if let search {
            Section(search.total == 1 ? "1 result" : "\(search.total) results") {
                if search.results.isEmpty {
                    Text("No messages match \"\(searched)\".")
                        .font(.subheadline)
                        .foregroundStyle(Theme.secondaryText)
                }
                ForEach(search.results) { result in
                    Button {
                        query = ""
                        store.openMessage(result.message.id, in: result.message.channelId, threadId: result.message.threadId)
                    } label: {
                        resultRow(result)
                    }
                    .onAppear {
                        guard result.id == search.results.last?.id, let next = search.next else { return }
                        // A page keeps the current request, so a later rename refresh or query drops it.
                        let q = searched
                        let request = searches
                        guard q == query.trimmingCharacters(in: .whitespaces) else { return }
                        Task {
                            guard let more = try? await store.search(q, offset: next), request == searches,
                                q == query.trimmingCharacters(in: .whitespaces)
                            else { return }
                            self.search = SearchResponse(results: search.results + more.results, total: more.total, next: more.next)
                        }
                    }
                }
            }
        }
    }

    private func resultRow(_ result: SearchResult) -> some View {
        let m = result.message
        return HStack(alignment: .top, spacing: 10) {
            AvatarView(user: m.author, fileBase: store.baseURL, size: 32)
            VStack(alignment: .leading, spacing: 2) {
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Text(m.author.name)
                        .font(.subheadline.weight(.semibold))
                    if let channel = store.channelsById[m.channelId] {
                        channelTitle(channel)
                            .font(.caption)
                            .foregroundStyle(Theme.secondaryText)
                    }
                    if m.threadId != nil {
                        Text("in thread")
                            .font(.caption)
                            .foregroundStyle(Theme.secondaryText)
                    }
                    Spacer(minLength: 4)
                    Text(TimeFormatting.messageTime(m.createdAt, use24Hour: store.use24HourClock))
                        .font(.caption)
                        .foregroundStyle(Theme.secondaryText)
                }
                .lineLimit(1)
                Text(excerpt(result.excerpt))
                    .font(.subheadline)
                    .foregroundStyle(Theme.primaryText)
                    .lineLimit(3)
            }
        }
    }

    /// Odd parts of an excerpt are the matched words.
    private func excerpt(_ parts: [String]) -> AttributedString {
        parts.enumerated().reduce(into: AttributedString()) { text, part in
            var piece = AttributedString(part.element)
            if part.offset % 2 == 1 {
                piece.font = .subheadline.weight(.semibold)
                piece.backgroundColor = Theme.highlightFlash
            }
            text += piece
        }
    }

    @ViewBuilder
    private var channelSections: some View {
        if store.connectionState == .offline {
            Section {
                Label("Offline - showing saved messages", systemImage: "wifi.slash")
                    .font(.footnote)
                    .foregroundStyle(Theme.secondaryText)
            }
        } else if store.connectionState == .reconnecting {
            Section {
                HStack(spacing: 8) {
                    ProgressView()
                        .controlSize(.small)
                    Text("Reconnecting...")
                        .font(.footnote)
                        .foregroundStyle(Theme.secondaryText)
                }
            }
        }

        Section("Channels") {
            if store.joinedChannels.isEmpty {
                Text("No joined channels yet.")
                    .font(.subheadline)
                    .foregroundStyle(Theme.secondaryText)
            } else {
                ForEach(store.joinedChannels) { channel in
                    NavigationLink(value: channel.id) {
                        joinedChannelLabel(channel)
                    }
                    .accessibilityIdentifier("channel.row.\(channel.name)")
                }
            }
        }

        if !store.discoverableChannels.isEmpty {
            Section("More channels") {
                ForEach(store.discoverableChannels) { channel in
                    HStack {
                        NavigationLink(value: channel.id) {
                            Text("#\(channel.name)")
                                .font(.body)
                                .foregroundStyle(Theme.primaryText)
                        }
                        .accessibilityIdentifier("channel.row.\(channel.name)")

                        Button("Join") {
                            Task {
                                try? await store.joinChannel(channel.id)
                                await store.selectChannel(channel.id)
                            }
                        }
                        .buttonStyle(.bordered)
                        .controlSize(.small)
                        .accessibilityIdentifier("channel.join.\(channel.name)")
                    }
                }
            }
        }
    }

    @ViewBuilder
    private func joinedChannelLabel(_ channel: Channel) -> some View {
        let unread = channel.unreadCount
        let threadUnread = channel.threadUnreadCount
        HStack {
            channelTitle(channel)
                .font(unread > 0 || threadUnread > 0 || channel.markedUnread ? .body.weight(.semibold) : .body)
                .foregroundStyle(Theme.primaryText)

            Spacer()

            if unread > 0 {
                Text("\(unread)")
                    .font(.caption2.weight(.semibold))
                    .foregroundStyle(.white)
                    .padding(.horizontal, 7)
                    .padding(.vertical, 2)
                    .background(Theme.accent)
                    .clipShape(Capsule())
                    .accessibilityLabel("\(unread) unread")
            } else if threadUnread > 0 {
                Text("\(threadUnread)")
                    .font(.caption2.weight(.semibold))
                    .foregroundStyle(Theme.accent)
                    .padding(.horizontal, 7)
                    .padding(.vertical, 2)
                    .background(Theme.accent.opacity(0.14))
                    .clipShape(Capsule())
                    .accessibilityLabel("\(threadUnread) unread thread \(threadUnread == 1 ? "reply" : "replies")")
            }
        }
    }
}

/// "#name", or a lock and the name for a private channel.
@ViewBuilder
func channelTitle(_ channel: Channel) -> some View {
    if channel.isPrivate {
        HStack(spacing: 4) {
            Image(systemName: "lock.fill")
                .imageScale(.small)
                .accessibilityLabel("Private")
            Text(channel.name)
        }
    } else {
        Text("#\(channel.name)")
    }
}
