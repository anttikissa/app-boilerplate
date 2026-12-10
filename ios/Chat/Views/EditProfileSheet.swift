// Modal form for editing the signed-in user's display name, title, time zone, and About fields.

import SwiftUI

private struct EditableField: Identifiable {
    let id = UUID()
    var label: String
    var value: String
}

public struct EditProfileSheet: View {
    @Environment(ChatStore.self) private var store
    @Environment(\.dismiss) private var dismiss

    @State private var displayName = ""
    @State private var title = ""
    @State private var timezone = ""
    @State private var fields: [EditableField] = []
    @State private var errorMessage: String?
    @State private var isSaving = false

    public init() {}

    public var body: some View {
        NavigationStack {
            Form {
                Section("Profile") {
                    TextField("Display name", text: $displayName)
                        .accessibilityIdentifier("editProfile.displayName")
                    TextField("Title", text: $title)
                        .accessibilityIdentifier("editProfile.title")
                    HStack {
                        TextField("Time zone (e.g. Europe/Helsinki)", text: $timezone)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .accessibilityIdentifier("editProfile.timezone")
                        Button("Use mine") {
                            timezone = TimeZone.current.identifier
                        }
                        .font(.subheadline)
                    }
                }

                Section("About") {
                    ForEach($fields) { $item in
                        VStack(alignment: .leading, spacing: 6) {
                            HStack {
                                TextField("Label", text: $item.label)
                                    .font(.subheadline.weight(.medium))
                                Button(role: .destructive) {
                                    fields.removeAll { $0.id == item.id }
                                } label: {
                                    Image(systemName: "minus.circle.fill")
                                }
                                .buttonStyle(.plain)
                                .foregroundStyle(Theme.destructive)
                                .accessibilityLabel("Remove detail")
                            }
                            TextField("Value", text: $item.value)
                        }
                        .padding(.vertical, 2)
                    }

                    if fields.count < Validation.maxProfileFields {
                        Button("Add detail") {
                            fields.append(EditableField(label: "", value: ""))
                        }
                        .accessibilityIdentifier("editProfile.addDetail")
                    }
                }

                if let errorMessage {
                    Section {
                        Text(errorMessage)
                            .font(.footnote)
                            .foregroundStyle(Theme.destructive)
                    }
                }
            }
            .navigationTitle("Edit profile")
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") {
                        Task { await save() }
                    }
                    .disabled(isSaving)
                    .accessibilityIdentifier("editProfile.save")
                }
            }
            .onAppear {
                guard let me = store.currentUser else { return }
                displayName = me.displayName ?? ""
                title = me.title ?? ""
                timezone = me.timezone ?? ""
                fields = (me.fields ?? []).map { EditableField(label: $0.label, value: $0.value) }
            }
        }
    }

    private func save() async {
        errorMessage = nil
        if let p = Validation.displayNameProblem(displayName) {
            errorMessage = p
            return
        }
        if let p = Validation.titleProblem(title) {
            errorMessage = p
            return
        }
        if let p = Validation.timezoneProblem(timezone) {
            errorMessage = p
            return
        }

        var cleaned: [ProfileField] = []
        for item in fields {
            let l = item.label.trimmingCharacters(in: .whitespacesAndNewlines)
            let v = item.value.trimmingCharacters(in: .whitespacesAndNewlines)
            if l.isEmpty && v.isEmpty { continue }
            if let lp = Validation.profileFieldLabelProblem(l) {
                errorMessage = lp
                return
            }
            if let vp = Validation.profileFieldValueProblem(v) {
                errorMessage = vp
                return
            }
            cleaned.append(ProfileField(label: l, value: v))
        }

        isSaving = true
        defer { isSaving = false }
        do {
            _ = try await store.updateProfile(
                displayName: displayName,
                title: title,
                timezone: timezone,
                fields: cleaned
            )
            dismiss()
        } catch {
            errorMessage = error.localizedDescription
        }
    }
}
