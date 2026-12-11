// User profile sheet showing photo, name, title, active status, live local time, and About fields.

import SwiftUI

public struct ProfileSheet: View {
    @Environment(ChatStore.self) private var store
    @Environment(\.dismiss) private var dismiss

    let initialUser: User
    @State private var isLoading = false
    @State private var loadError: String?
    @State private var showingEdit = false
    @State private var showingStatus = false
    @State private var viewingPhoto = false

    public init(initialUser: User) {
        self.initialUser = initialUser
    }

    private var profile: User {
        store.profilesByUsername[initialUser.username.lowercased()] ?? initialUser
    }

    private var isOwnProfile: Bool {
        guard let me = store.currentUser else { return false }
        return me.username.caseInsensitiveCompare(initialUser.username) == .orderedSame
    }

    public var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    VStack(alignment: .leading, spacing: 6) {
                        Button {
                            viewingPhoto = true
                        } label: {
                            AvatarView(user: profile, fileBase: store.baseURL, size: 96, large: true)
                        }
                        .buttonStyle(.plain)
                        .disabled(profile.photo == nil)
                        .accessibilityLabel("Profile photo")
                        .padding(.bottom, 6)

                        Text(profile.name)
                            .font(.title2.weight(.semibold))
                            .foregroundStyle(Theme.primaryText)

                        if profile.name != profile.username {
                            Text("@\(profile.username)")
                                .font(.subheadline)
                                .foregroundStyle(Theme.secondaryText)
                        }

                        if let title = profile.title, !title.isEmpty {
                            Text(title)
                                .font(.body)
                                .foregroundStyle(Theme.primaryText)
                                .padding(.top, 2)
                        }
                    }

                    TimelineView(.periodic(from: .now, by: 30)) { context in
                        let status = profile.status.flatMap { $0.isShown(at: context.date) ? $0 : nil }
                        let local = profile.timezone.flatMap {
                            TimeFormatting.localTime(in: $0, at: context.date, use24Hour: store.use24HourClock)
                        }

                        if status != nil || local != nil {
                            VStack(alignment: .leading, spacing: 10) {
                                if let status {
                                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                                        Text(status.shownEmoji)
                                        VStack(alignment: .leading, spacing: 2) {
                                            Text(status.text)
                                                .foregroundStyle(Theme.primaryText)
                                            if let until = status.expiresAt {
                                                Text("Until \(TimeFormatting.statusUntil(until, use24Hour: store.use24HourClock))")
                                                    .font(.caption)
                                                    .foregroundStyle(Theme.secondaryText)
                                            }
                                        }
                                    }
                                    .font(.subheadline)
                                }

                                if let local {
                                    HStack(spacing: 8) {
                                        Image(systemName: "clock")
                                            .foregroundStyle(Theme.secondaryText)
                                        Text(local)
                                            .foregroundStyle(Theme.primaryText)
                                    }
                                    .font(.subheadline)
                                }
                            }
                        }
                    }

                    if isOwnProfile {
                        HStack(spacing: 10) {
                            Button("Edit profile") {
                                showingEdit = true
                            }
                            .buttonStyle(.borderedProminent)
                            .accessibilityIdentifier("profile.edit")

                            Button("Set status") {
                                showingStatus = true
                            }
                            .buttonStyle(.bordered)
                            .accessibilityIdentifier("profile.status")
                        }
                    }

                    if let fields = profile.fields, !fields.isEmpty {
                        Divider()
                        VStack(alignment: .leading, spacing: 14) {
                            Text("About")
                                .font(.caption.weight(.semibold))
                                .textCase(.uppercase)
                                .foregroundStyle(Theme.secondaryText)

                            ForEach(Array(fields.enumerated()), id: \.offset) { _, item in
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(item.label)
                                        .font(.caption.weight(.medium))
                                        .foregroundStyle(Theme.secondaryText)
                                    Text(item.value)
                                        .font(.body)
                                        .foregroundStyle(Theme.primaryText)
                                        .textSelection(.enabled)
                                }
                            }
                        }
                    } else if isLoading && profile.fields == nil {
                        ProgressView()
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }

                    if let loadError {
                        Text(loadError)
                            .font(.footnote)
                            .foregroundStyle(Theme.destructive)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(20)
            }
            .navigationTitle("Profile")
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Done") { dismiss() }
                }
            }
            .task(id: initialUser.username) {
                isLoading = true
                loadError = nil
                defer { isLoading = false }
                do {
                    _ = try await store.loadProfile(username: initialUser.username)
                } catch {
                    loadError = error.localizedDescription
                }
            }
            .sheet(isPresented: $showingEdit) {
                EditProfileSheet()
            }
            .sheet(isPresented: $showingStatus) {
                StatusSheet()
            }
        }
        .presentationDragIndicator(.visible)
        .fullScreenCover(isPresented: $viewingPhoto) {
            if let file = profile.photoLarge ?? profile.photo, let base = store.baseURL {
                ImageViewer(
                    items: [ViewerImage(
                        id: file, url: base.appendingPathComponent("files/\(file)"), w: 1024, h: 1024,
                        name: "Profile photo", author: profile.name, time: ""
                    )],
                    start: file
                ) {
                    var t = Transaction()
                    t.disablesAnimations = true
                    withTransaction(t) { viewingPhoto = false }
                }
            }
        }
    }
}
