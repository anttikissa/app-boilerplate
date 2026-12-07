// Sign-in and account creation screen with inline field validation and configurable local server address.

import SwiftUI

public struct AuthView: View {
    @Environment(ChatStore.self) private var store

    enum Mode: String, CaseIterable {
        case signIn = "Sign in"
        case signUp = "Create account"
    }

    @State private var mode: Mode = .signIn
    @State private var username: String = ""
    @State private var password: String = ""
    @State private var serverURL: String = ""
    @State private var showServerField: Bool = false

    @State private var usernameError: String?
    @State private var passwordError: String?
    @State private var formError: String?
    @State private var isSubmitting: Bool = false

    @FocusState private var focusedField: Field?
    enum Field { case username, password, server }

    public init() {}

    public var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    VStack(alignment: .leading, spacing: 6) {
                        Text("Channel Chat")
                            .font(.largeTitle.weight(.bold))
                        Text("Sign in or create an account to join channels and chat in real time.")
                            .font(.subheadline)
                            .foregroundStyle(Theme.secondaryText)
                    }
                    .padding(.top, 12)

                    Picker("Mode", selection: $mode) {
                        ForEach(Mode.allCases, id: \.self) { item in
                            Text(item.rawValue).tag(item)
                        }
                    }
                    .pickerStyle(.segmented)
                    .onChange(of: mode) { _, _ in
                        formError = nil
                        usernameError = nil
                        passwordError = nil
                    }

                    VStack(alignment: .leading, spacing: 14) {
                        VStack(alignment: .leading, spacing: 6) {
                            Text("Username")
                                .font(.subheadline.weight(.medium))
                            TextField("alice", text: $username)
                                .accessibilityIdentifier("auth.username")
                                .textInputAutocapitalization(.never)
                                .autocorrectionDisabled()
                                .textContentType(.username)
                                .submitLabel(.next)
                                .focused($focusedField, equals: .username)
                                .padding(12)
                                .background(Theme.surfaceBackground)
                                .clipShape(RoundedRectangle(cornerRadius: Theme.innerRadius))
                                .overlay(
                                    RoundedRectangle(cornerRadius: Theme.innerRadius)
                                        .stroke(usernameError != nil ? Theme.destructive : Theme.border, lineWidth: 1)
                                )
                                .onSubmit {
                                    focusedField = .password
                                }
                                .onChange(of: username) { _, newValue in
                                    if usernameError != nil {
                                        usernameError = Validation.usernameProblem(newValue)
                                    }
                                }
                            if let usernameError {
                                Text(usernameError)
                                    .font(.footnote)
                                    .foregroundStyle(Theme.destructive)
                            }
                        }

                        VStack(alignment: .leading, spacing: 6) {
                            Text("Password")
                                .font(.subheadline.weight(.medium))
                            SecureField("At least 8 characters", text: $password)
                                .accessibilityIdentifier("auth.password")
                                .textContentType(mode == .signUp ? .newPassword : .password)
                                .submitLabel(.go)
                                .focused($focusedField, equals: .password)
                                .padding(12)
                                .background(Theme.surfaceBackground)
                                .clipShape(RoundedRectangle(cornerRadius: Theme.innerRadius))
                                .overlay(
                                    RoundedRectangle(cornerRadius: Theme.innerRadius)
                                        .stroke(passwordError != nil ? Theme.destructive : Theme.border, lineWidth: 1)
                                )
                                .onSubmit {
                                    Task { await submit() }
                                }
                                .onChange(of: password) { _, newValue in
                                    if passwordError != nil {
                                        passwordError = Validation.passwordProblem(newValue)
                                    }
                                }
                            if let passwordError {
                                Text(passwordError)
                                    .font(.footnote)
                                    .foregroundStyle(Theme.destructive)
                            }
                        }
                    }

                    if let formError {
                        Text(formError)
                            .font(.footnote)
                            .foregroundStyle(Theme.destructive)
                            .padding(12)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(Theme.destructive.opacity(0.1))
                            .clipShape(RoundedRectangle(cornerRadius: Theme.innerRadius))
                    }

                    Button {
                        Task { await submit() }
                    } label: {
                        HStack {
                            if isSubmitting {
                                ProgressView()
                                    .tint(.white)
                            }
                            Text(mode.rawValue)
                                .font(.headline)
                        }
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 13)
                    }
                    .buttonStyle(.borderedProminent)
                    .accessibilityIdentifier("auth.submit")
                    .disabled(isSubmitting)

                    DisclosureGroup("Server address", isExpanded: $showServerField) {
                        VStack(alignment: .leading, spacing: 6) {
                            TextField("http://127.0.0.1:6810", text: $serverURL)
                                .keyboardType(.URL)
                                .textInputAutocapitalization(.never)
                                .autocorrectionDisabled()
                                .focused($focusedField, equals: .server)
                                .padding(10)
                                .background(Theme.surfaceBackground)
                                .clipShape(RoundedRectangle(cornerRadius: Theme.innerRadius))
                            Text("Default local server for simulator testing. Changes are saved automatically.")
                                .font(.caption)
                                .foregroundStyle(Theme.secondaryText)
                        }
                        .padding(.top, 8)
                    }
                    .font(.subheadline)
                    .foregroundStyle(Theme.secondaryText)
                }
                .padding(20)
            }
            .background(Theme.pageBackground)
            .onAppear {
                serverURL = store.serverURLString
                if let banner = store.bannerError {
                    formError = banner
                }
            }
            .onChange(of: focusedField) { oldValue, _ in
                if oldValue == .username && !username.isEmpty {
                    usernameError = Validation.usernameProblem(username)
                }
                if oldValue == .password && !password.isEmpty {
                    passwordError = Validation.passwordProblem(password)
                }
            }
        }
    }

    private func submit() async {
        formError = nil
        usernameError = Validation.usernameProblem(username)
        passwordError = Validation.passwordProblem(password)

        if usernameError != nil {
            focusedField = .username
            return
        }
        if passwordError != nil {
            focusedField = .password
            return
        }

        if !serverURL.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            store.updateServerURL(serverURL)
        }

        isSubmitting = true
        defer { isSubmitting = false }

        do {
            switch mode {
            case .signIn:
                try await store.signIn(username: username, password: password)
            case .signUp:
                try await store.signUp(username: username, password: password)
            }
        } catch let error as APIError {
            if error.fieldName == "username" {
                usernameError = error.localizedDescription
                focusedField = .username
            } else if error.fieldName == "password" {
                passwordError = error.localizedDescription
                focusedField = .password
            } else {
                formError = error.localizedDescription
            }
        } catch {
            formError = error.localizedDescription
        }
    }
}
