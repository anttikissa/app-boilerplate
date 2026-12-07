// Root navigation container switching between AuthView and native split/stack channel navigation.

import SwiftUI

public struct RootView: View {
    @Environment(ChatStore.self) private var store
    @Environment(\.scenePhase) private var scenePhase

    @State private var showingNewChannel = false
    @State private var showingSettings = false
    @State private var columnVisibility: NavigationSplitViewVisibility = .automatic

    public init() {}

    public var body: some View {
        Group {
            if store.isSignedIn {
                signedInView
            } else {
                AuthView()
            }
        }
        .task {
            await store.startIfSignedIn()
        }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active && store.isSignedIn {
                Task { await store.syncAndConnect() }
            }
        }
    }

    private var signedInView: some View {
        NavigationSplitView(columnVisibility: $columnVisibility) {
            ChannelListView(
                showingNewChannel: $showingNewChannel,
                showingSettings: $showingSettings
            )
        } detail: {
            if let channel = store.selectedChannel {
                ChannelTimelineView(channel: channel)
            } else {
                ContentUnavailableView(
                    "Select a channel",
                    systemImage: "number",
                    description: Text("Pick a channel from the list or create a new one.")
                )
            }
        }
        .sheet(isPresented: $showingNewChannel) {
            NewChannelSheet()
        }
        .sheet(isPresented: $showingSettings) {
            SettingsView()
        }
    }
}
