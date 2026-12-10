// Account settings: profile photo, status, 24-hour clock, push notifications, agent pairing codes, devices/agents, and password.

import PhotosUI
import SwiftUI
import UserNotifications
#if canImport(UIKit)
import UIKit
#endif

public struct SettingsView: View {
    @Environment(ChatStore.self) private var store
    @Environment(\.dismiss) private var dismiss

    @State private var isLoadingSessions = false
    @State private var sessionsError: String?

    @State private var pairingReadOnly = false
    @State private var pairingExpiryDays: Int = 0
    @State private var activePairingCode: PairingCodeResponse?
    @State private var pairingError: String?
    @State private var isCreatingCode = false
    @State private var copiedCode = false

    @State private var currentPassword = ""
    @State private var newPassword = ""
    @State private var passwordStatus: String?
    @State private var passwordError: String?
    @State private var isChangingPassword = false

    @State private var pushStatus: String?
    @State private var showingStatus = false
    @State private var showingEditProfile = false
    @State private var showingProfile = false
    @State private var serverURLDraft = ""
    @State private var photoItem: PhotosPickerItem?
    @State private var cropImage: UIImage?
    @State private var photoError: String?
    @State private var isUpdatingPhoto = false

    public init() {}

    public var body: some View {
        @Bindable var bindableStore = store
        NavigationStack {
            Form {
                if let user = store.currentUser {
                    Section("Profile") {
                        HStack(spacing: 14) {
                            AvatarView(user: user, fileBase: store.baseURL, size: 64)
                            VStack(alignment: .leading, spacing: 2) {
                                Text(user.name)
                                    .font(.headline)
                                    .foregroundStyle(Theme.primaryText)
                                Text("@\(user.username)")
                                    .font(.subheadline)
                                    .foregroundStyle(Theme.secondaryText)
                                if let title = user.title, !title.isEmpty {
                                    Text(title)
                                        .font(.caption)
                                        .foregroundStyle(Theme.secondaryText)
                                }
                            }
                        }
                        .padding(.vertical, 4)

                        Button("Edit profile") {
                            showingEditProfile = true
                        }
                        .accessibilityIdentifier("settings.editProfile")
                        .sheet(isPresented: $showingEditProfile) {
                            EditProfileSheet()
                        }

                        Button("View profile") {
                            showingProfile = true
                        }
                        .accessibilityIdentifier("settings.viewProfile")
                        .sheet(isPresented: $showingProfile) {
                            ProfileSheet(initialUser: user)
                        }

                        PhotosPicker("Change photo", selection: $photoItem, matching: .images)
                            .disabled(isUpdatingPhoto)
                            .accessibilityIdentifier("settings.changePhoto")

                        if user.photo != nil {
                            Button("Remove photo", role: .destructive) {
                                Task { await removePhoto() }
                            }
                            .disabled(isUpdatingPhoto)
                            .accessibilityIdentifier("settings.removePhoto")
                        }

                        if let photoError {
                            Text(photoError)
                                .font(.footnote)
                                .foregroundStyle(Theme.destructive)
                        }
                    }

                    Section("Status") {
                        Button {
                            showingStatus = true
                        } label: {
                            if let status = user.status, status.isShown(at: .now) {
                                Text("\(status.shownEmoji) \(status.text)")
                                    .foregroundStyle(Theme.primaryText)
                            } else {
                                Text("Set status")
                            }
                        }
                        .accessibilityIdentifier("settings.status")
                        .sheet(isPresented: $showingStatus) {
                            StatusSheet()
                        }
                    }

                    Section("Account") {
                        LabeledContent("Username", value: user.username)
                        Button("Sign out", role: .destructive) {
                            Task {
                                await store.signOut()
                                dismiss()
                            }
                        }
                    }
                }

                Section("Preferences") {
                    Toggle("Use 24-hour clock", isOn: $bindableStore.use24HourClock)
                }

                Section {
                    Button("Enable push notifications") {
                        Task { await requestPushPermission() }
                    }
                    if let current = store.sessions.first(where: \.current) {
                        Button("Send test notification to this device") {
                            Task { await triggerTestPush(sessionId: current.id) }
                        }
                        .disabled(current.push == nil)
                    }
                    if let pushStatus {
                        Text(pushStatus)
                            .font(.footnote)
                            .foregroundStyle(Theme.secondaryText)
                    }
                } header: {
                    Text("Notifications")
                } footer: {
                    Text("Push notifications require APNs on a physical device. On the simulator, permission can be tested without a remote token.")
                }

                Section {
                    Toggle("Read-only access", isOn: $pairingReadOnly)
                    Picker("Token expiry", selection: $pairingExpiryDays) {
                        Text("No expiry").tag(0)
                        Text("7 days").tag(7)
                        Text("30 days").tag(30)
                        Text("90 days").tag(90)
                    }
                    Button {
                        Task { await createPairingCode() }
                    } label: {
                        HStack {
                            if isCreatingCode { ProgressView() }
                            Text("Create pairing code")
                        }
                    }
                    .disabled(isCreatingCode)

                    if let pairing = activePairingCode {
                        VStack(alignment: .leading, spacing: 8) {
                            HStack {
                                Text(pairing.code)
                                    .font(.title2.monospaced().weight(.bold))
                                    .textSelection(.enabled)
                                Spacer()
                                Button(copiedCode ? "Copied" : "Copy code") {
                                    #if canImport(UIKit)
                                    UIPasteboard.general.string = pairing.code
                                    #endif
                                    copiedCode = true
                                }
                                .buttonStyle(.bordered)
                                .controlSize(.small)
                            }
                            Text("Single-use code. Expires at \(TimeFormatting.sessionDateTime(pairing.expiresAt, use24Hour: store.use24HourClock)).")
                                .font(.caption)
                                .foregroundStyle(Theme.secondaryText)
                        }
                        .padding(.vertical, 4)
                    }

                    if let pairingError {
                        Text(pairingError)
                            .font(.footnote)
                            .foregroundStyle(Theme.destructive)
                    }
                } header: {
                    Text("Agent pairing")
                } footer: {
                    Text("Give the code to an external agent so it can exchange it for its own bearer token without seeing your password.")
                }

                Section {
                    if isLoadingSessions && store.sessions.isEmpty {
                        ProgressView("Loading devices...")
                    } else if let sessionsError {
                        Text(sessionsError)
                            .font(.footnote)
                            .foregroundStyle(Theme.destructive)
                    } else {
                        ForEach(store.sessions) { session in
                            sessionRow(session)
                        }

                        if store.sessions.contains(where: { !$0.current }) {
                            Button("Sign out other devices", role: .destructive) {
                                Task {
                                    do {
                                        try await store.revokeOtherSessions()
                                    } catch {
                                        sessionsError = error.localizedDescription
                                    }
                                }
                            }
                        }
                    }
                } header: {
                    Text("Devices and agents")
                }

                Section {
                    SecureField("Current password", text: $currentPassword)
                        .textContentType(.password)
                    SecureField("New password (at least 8 characters)", text: $newPassword)
                        .textContentType(.newPassword)
                    if let passwordError {
                        Text(passwordError)
                            .font(.footnote)
                            .foregroundStyle(Theme.destructive)
                    }
                    if let passwordStatus {
                        Text(passwordStatus)
                            .font(.footnote)
                            .foregroundStyle(Theme.accent)
                    }
                    Button("Change password") {
                        Task { await submitPasswordChange() }
                    }
                    .disabled(isChangingPassword || currentPassword.isEmpty || newPassword.isEmpty)
                } header: {
                    Text("Password")
                } footer: {
                    Text("Changing your password keeps other devices and agent tokens signed in.")
                }

                Section("Server") {
                    TextField("http://127.0.0.1:4040", text: $serverURLDraft)
                        .keyboardType(.URL)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                    Button("Save server address") {
                        store.updateServerURL(serverURLDraft)
                        Task { await store.syncAndConnect() }
                    }
                }
            }
            .onChange(of: photoItem) { _, item in
                guard let item else { return }
                photoItem = nil
                Task { await loadPickedPhoto(item) }
            }
            .sheet(isPresented: Binding(get: { cropImage != nil }, set: { if !$0 { cropImage = nil } })) {
                if let image = cropImage {
                    PhotoCropView(image: image) { jpeg in
                        Task { await uploadPhoto(jpeg) }
                    }
                }
            }
            .navigationTitle("Settings")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }
                }
            }
            .task {
                serverURLDraft = store.serverURLString
                await reloadSessions()
            }
        }
    }

    @ViewBuilder
    private func sessionRow(_ session: SessionInfo) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .firstTextBaseline) {
                Text(session.label)
                    .font(.subheadline.weight(.medium))
                Spacer()
                if session.current {
                    Text("This device")
                        .font(.caption2.weight(.semibold))
                        .padding(.horizontal, 8)
                        .padding(.vertical, 2)
                        .background(Theme.accent.opacity(0.14))
                        .foregroundStyle(Theme.accent)
                        .clipShape(Capsule())
                } else if session.kind == .agent {
                    Text(session.readOnly ? "Agent · Read-only" : "Agent")
                        .font(.caption2.weight(.medium))
                        .padding(.horizontal, 8)
                        .padding(.vertical, 2)
                        .background(Theme.surfaceBackground)
                        .foregroundStyle(Theme.secondaryText)
                        .clipShape(Capsule())
                }
            }

            Text("Added \(TimeFormatting.sessionDateTime(session.createdAt, use24Hour: store.use24HourClock)) · Last active \(TimeFormatting.sessionDateTime(session.lastUsedAt, use24Hour: store.use24HourClock))")
                .font(.caption)
                .foregroundStyle(Theme.secondaryText)

            if let expiresAt = session.expiresAt {
                Text("Expires \(TimeFormatting.sessionDateTime(expiresAt, use24Hour: store.use24HourClock))")
                    .font(.caption)
                    .foregroundStyle(Theme.secondaryText)
            }

            HStack(spacing: 12) {
                if session.push != nil {
                    Button("Send test notification") {
                        Task { await triggerTestPush(sessionId: session.id) }
                    }
                    .font(.caption.weight(.medium))
                    .buttonStyle(.bordered)
                    .controlSize(.mini)
                }

                if !session.current {
                    Button("Revoke", role: .destructive) {
                        Task {
                            do {
                                try await store.revokeSession(id: session.id)
                            } catch {
                                sessionsError = error.localizedDescription
                            }
                        }
                    }
                    .font(.caption.weight(.medium))
                    .buttonStyle(.bordered)
                    .controlSize(.mini)
                }
            }
            .padding(.top, 2)
        }
        .padding(.vertical, 4)
    }

    private func reloadSessions() async {
        isLoadingSessions = true
        defer { isLoadingSessions = false }
        sessionsError = nil
        do {
            try await store.loadSessions()
        } catch {
            sessionsError = error.localizedDescription
        }
    }

    private func createPairingCode() async {
        isCreatingCode = true
        defer { isCreatingCode = false }
        pairingError = nil
        copiedCode = false
        do {
            let days = pairingExpiryDays > 0 ? pairingExpiryDays : nil
            activePairingCode = try await store.createPairingCode(readOnly: pairingReadOnly, expiresInDays: days)
        } catch {
            pairingError = error.localizedDescription
        }
    }

    private func submitPasswordChange() async {
        passwordError = nil
        passwordStatus = nil
        if let problem = Validation.passwordProblem(newPassword) {
            passwordError = problem
            return
        }
        isChangingPassword = true
        defer { isChangingPassword = false }
        do {
            try await store.changePassword(current: currentPassword, newPassword: newPassword)
            currentPassword = ""
            newPassword = ""
            passwordStatus = "Password updated."
        } catch {
            passwordError = error.localizedDescription
        }
    }

    private func requestPushPermission() async {
        do {
            let granted = try await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .badge, .sound])
            if granted {
                #if canImport(UIKit)
                UIApplication.shared.registerForRemoteNotifications()
                #endif
                pushStatus = "Notification permission granted."
            } else {
                pushStatus = "Notifications are disabled in system Settings."
            }
        } catch {
            pushStatus = error.localizedDescription
        }
    }

    private func loadPickedPhoto(_ item: PhotosPickerItem) async {
        photoError = nil
        do {
            guard let data = try await item.loadTransferable(type: Data.self),
                let image = ComposerView.thumbnail(data, maxPixels: 2048) ?? UIImage(data: data)
            else {
                photoError = "Could not open that photo."
                return
            }
            cropImage = image
        } catch {
            photoError = error.localizedDescription
        }
    }

    private func uploadPhoto(_ jpeg: Data) async {
        isUpdatingPhoto = true
        defer { isUpdatingPhoto = false }
        photoError = nil
        do {
            try await store.setPhoto(jpeg: jpeg)
        } catch {
            photoError = error.localizedDescription
        }
    }

    private func removePhoto() async {
        isUpdatingPhoto = true
        defer { isUpdatingPhoto = false }
        photoError = nil
        do {
            try await store.removePhoto()
        } catch {
            photoError = error.localizedDescription
        }
    }

    private func triggerTestPush(sessionId: String) async {
        do {
            let sent = try await store.sendTestPush(to: sessionId)
            pushStatus = sent ? "Test notification sent." : "Test notification could not be delivered."
        } catch {
            pushStatus = error.localizedDescription
        }
    }
}
