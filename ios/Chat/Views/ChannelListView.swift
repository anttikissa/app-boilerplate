// Sidebar / root list of joined and browseable channels, with actions to create a channel or open Settings.

import SwiftUI

public struct ChannelListView: View {
    @Environment(ChatStore.self) private var store
    @Binding var showingNewChannel: Bool
    @Binding var showingSettings: Bool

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
                                HStack(spacing: 6) {
                                    Text("#\(channel.name)")
                                        .font(.body)
                                        .foregroundStyle(Theme.primaryText)
                                    Text("\(channel.memberCount)")
                                        .font(.caption)
                                        .foregroundStyle(Theme.secondaryText)
                                }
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
    private func joinedChannelLabel(_ channel: Channel) -> some View {
        let unread = store.unreadNewCountByChannel[channel.id] ?? 0
        HStack {
            channelTitle(channel)
                .font(unread > 0 ? .body.weight(.semibold) : .body)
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
            } else {
                Text("\(channel.memberCount)")
                    .font(.caption)
                    .foregroundStyle(Theme.secondaryText)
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
