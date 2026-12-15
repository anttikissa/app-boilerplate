// Keep the editor native so selection, the keyboard and accessibility follow iOS.
import SwiftUI

@main struct SharedNoteApp: App {
  @State private var store = NoteStore()
  @State private var joining = false
  @State private var code = ""
  @State private var working = false
  var body: some Scene {
    WindowGroup {
      NavigationStack {
        VStack(alignment: .leading, spacing: 16) {
          if store.token != nil {
            Text("Everyone who signs in can read and edit this note.").textSelection(.enabled)
            TextEditor(text: Binding(get: { store.text }, set: store.change)).border(.secondary)
              .disabled(store.current == nil).accessibilityLabel("Shared note")
            if store.conflict {
              Text("Someone else edited the note. Latest saved note:")
              ScrollView { Text(store.current?.text ?? "").textSelection(.enabled) }.frame(
                maxHeight: 150)
              Button("Use the saved note") { store.draft = nil }
              Button("Replace it with my text") {
                let text = store.text
                store.draft = nil
                store.change(text)
              }
            } else {
              Text(
                !store.connected
                  ? "Waiting for a connection…"
                  : store.draft == nil ? "Saved" : "Changes on this device only")
              if store.draft != nil && !store.sending { Button("Try again") { store.schedule() } }
            }
          } else {
            Text("Write a note together. Everyone sees your changes as you type.").textSelection(
              .enabled)
            if joining {
              Text("On your other device, open My devices and choose Sign in on another device.")
              TextField("Sign-in code", text: $code).textContentType(.oneTimeCode).textFieldStyle(
                .roundedBorder)
              Button("Sign in") { login(code) }.disabled(code.isEmpty)
              Button("Cancel") { joining = false }
            } else {
              Button("Get started") { login(nil) }.buttonStyle(.borderedProminent)
              Button("Use my existing account") { joining = true }
              Text("Choose Get started to create an account. No email or password needed.").font(
                .footnote)
            }
            Spacer()
          }
        }.disabled(working).padding().navigationTitle("Shared note").toolbar {
          if store.token != nil { NavigationLink("My devices") { Devices(store: store) } }
        }
      }.task(id: store.token) { await store.listen() }.alert(
        "Could not continue",
        isPresented: Binding(get: { store.error != nil }, set: { if !$0 { store.error = nil } })
      ) {
        Button("OK") {}
      } message: {
        Text(store.error ?? "")
      }
    }
  }
  func login(_ input: String?) {
    working = true
    store.run {
      defer { working = false }
      try await store.login(input)
      joining = false
      code = ""
    }
  }
}
struct Devices: View {
  let store: NoteStore
  @Environment(\.dismiss) var dismiss
  @State private var confirm = false
  @State private var agent = false
  var body: some View {
    List {
      ForEach(store.devices) { device in
        VStack(alignment: .leading) {
          Text(device.label + (device.current ? " (this device)" : ""))
          if !device.current {
            Button("Sign out") {
              store.run {
                guard let token = store.token else { return }
                try await store.api.revokeSession(baseURL: store.base, token: token, id: device.id)
                try await store.refreshDevices()
              }
            }
          }
        }
      }
      Button("Sign in on another device") { issue(false) }
      Button("Connect an agent") { issue(true) }
      if !store.code.isEmpty {
        Text(
          agent
            ? "Give this code only to an agent you trust. It can read and edit for one day."
            : "On the other device, choose Use my existing account and enter this code within ten minutes."
        )
        Text(store.code).font(.title.monospaced()).textSelection(.enabled)
      }
      Button("Sign out on this device", role: .destructive) { confirm = true }.disabled(
        store.devices.isEmpty)
    }.navigationTitle("My devices").task { store.run { try await store.refreshDevices() } }
      .onDisappear { store.code = "" }.onChange(of: store.token) {
        if store.token == nil { dismiss() }
      }.alert("Sign out on this device?", isPresented: $confirm) {
        Button("Cancel", role: .cancel) {}
        Button("Sign out", role: .destructive) {
          store.run {
            guard let token = store.token else { return }
            try await store.api.signOut(baseURL: store.base, token: token)
            store.reset()
          }
        }
      } message: {
        Text(
          store.devices.contains { !$0.current && $0.kind == .device }
            ? "You can sign back in with a code from your other device."
            : "This is your last signed-in device. If you sign out, you will permanently lose access to this account. The shared note will stay available to everyone else."
        )
      }
  }
  func issue(_ isAgent: Bool) {
    store.run {
      try await store.issue(agent: isAgent)
      agent = isAgent
    }
  }
}
