// Sheet for creating a new channel with inline validation matching shared/rules.ts.

import SwiftUI

public struct NewChannelSheet: View {
    @Environment(ChatStore.self) private var store
    @Environment(\.dismiss) private var dismiss

    @State private var name: String = ""
    @State private var isPrivate: Bool = false
    @State private var errorMessage: String?
    @State private var isCreating: Bool = false
    @FocusState private var isFocused: Bool

    public init() {}

    public var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("builds", text: $name)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .focused($isFocused)
                        .submitLabel(.done)
                        .onSubmit {
                            Task { await create() }
                        }
                        .onChange(of: name) { _, newValue in
                            if errorMessage != nil {
                                errorMessage = Validation.channelNameProblem(newValue)
                            }
                        }
                } header: {
                    Text("Channel name")
                } footer: {
                    if let errorMessage {
                        Text(errorMessage)
                            .foregroundStyle(Theme.destructive)
                    } else {
                        Text("Use up to 80 lowercase letters, digits, dashes, or underscores.")
                    }
                }
                Section {
                    Toggle("Private", isOn: $isPrivate)
                } footer: {
                    Text("Only people you add can see the channel.")
                }
            }
            .navigationTitle("New channel")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Create") {
                        Task { await create() }
                    }
                    .disabled(isCreating)
                }
            }
            .onAppear {
                isFocused = true
            }
        }
    }

    private func create() async {
        let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
        if let problem = Validation.channelNameProblem(trimmed) {
            errorMessage = problem
            return
        }
        isCreating = true
        defer { isCreating = false }
        do {
            _ = try await store.createChannel(name: trimmed, isPrivate: isPrivate)
            dismiss()
        } catch {
            errorMessage = error.localizedDescription
        }
    }
}
