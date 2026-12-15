// Share revision checks between the live stream, saved drafts and HTTP acknowledgments.
import Foundation
import Observation

public struct ChangeEvent: Codable, Equatable, Sendable {
  var seq: Int
  var text: String
  var edit: String
}
struct Login: Decodable {
  let token: String
  let user: User
  struct User: Decodable { let id: String }
}
struct Code: Decodable { let code: String }
@MainActor @Observable final class NoteStore {
  #if DEBUG
    let base = URL(string: "http://127.0.0.1:4040")!
  #else
    let base = URL(string: "https://app.example.com")!
  #endif
  let api = APIClient()
  let keys = KeychainTokenStore(service: Bundle.main.bundleIdentifier!)
  var token: String?
  var current: ChangeEvent?
  var draft: ChangeEvent? {
    didSet { UserDefaults.standard.set(draft.flatMap { try? ASON.encode($0) }, forKey: draftKey) }
  }
  var draftKey: String { "draft:" + (UserDefaults.standard.string(forKey: "user") ?? "") }
  var error: String?
  var connected = false
  var sending = false
  var pending: Task<Void, Never>?
  var devices: [SessionInfo] = []
  var code = ""
  var text: String { draft?.text ?? current?.text ?? "" }
  var conflict: Bool { draft != nil && current != nil && current?.seq != draft?.seq && !sending }
  init() {
    token = keys.loadToken()
    if token != nil, let data = UserDefaults.standard.data(forKey: draftKey) {
      draft = try? ASON.decode(ChangeEvent.self, from: data)
    }
  }
  func run(_ action: @escaping @MainActor () async throws -> Void) {
    Task { do { try await action() } catch { self.error = error.localizedDescription } }
  }
  func login(_ code: String? = nil) async throws {
    var body = ["label": "iPhone or iPad"]
    if let code { body["code"] = Crockford.normalize(code) }
    let result: Login = try await api.request(
      baseURL: base, method: "POST", path: code == nil ? "/api/users" : "/api/sessions", token: nil,
      body: body, retrySafe: false)
    keys.saveToken(result.token)
    UserDefaults.standard.set(result.user.id, forKey: "user")
    token = result.token
    if let data = UserDefaults.standard.data(forKey: draftKey) {
      draft = try? ASON.decode(ChangeEvent.self, from: data)
    }
  }
  func reset() {
    pending?.cancel()
    pending = nil
    keys.deleteToken()
    token = nil
    current = nil
    devices = []
    code = ""
    connected = false
    UserDefaults.standard.removeObject(forKey: "user")
    draft = nil
  }
  func receive(_ note: ChangeEvent) {
    if note.seq > (current?.seq ?? -1) { current = note }
    if !sending && draft?.text == current?.text { draft = nil }
  }
  func listen() async {
    guard let token else { return }
    while !Task.isCancelled && token == self.token {
      do {
        let note: ChangeEvent = try await api.request(
          baseURL: base, method: "GET", path: "/api/note", token: token, retrySafe: true)
        guard self.token == token else { return }
        receive(note)
        schedule()
        for try await event in api.streamEvents(baseURL: base, token: token, since: note.seq) {
          guard self.token == token else { return }
          connected = true
          if case .change(let value) = event { receive(value) }
        }
      } catch let e as APIError where e.isUnauthenticated {
        if self.token == token { reset() }
        return
      } catch {}
      connected = false
      try? await Task.sleep(for: .seconds(2))
    }
  }
  func change(_ value: String) {
    guard let current, value.utf16.count <= 4000 else { return }
    draft = ChangeEvent(seq: draft?.seq ?? current.seq, text: value, edit: Crockford.randomNonce())
    schedule()
  }
  func schedule() {
    guard !sending, draft != nil, !conflict, let token else { return }
    guard pending == nil else { return }
    pending = Task {
      do { try await Task.sleep(for: .milliseconds(350)) } catch { return }
      pending = nil
      guard let draft = self.draft, !conflict else { return }
      sending = true
      defer { sending = false }
      do {
        let saved: ChangeEvent = try await api.request(
          baseURL: base, method: "PUT", path: "/api/note", token: token, body: draft,
          retrySafe: true)
        guard token == self.token else { return }
        receive(saved)
        if self.draft == draft { self.draft = nil } else { self.draft?.seq = saved.seq }
        try? await Task.sleep(for: .milliseconds(800))
        sending = false
        schedule()
      } catch APIError.server(409, _, _, _) {
        if let latest: ChangeEvent = try? await api.request(
          baseURL: base, method: "GET", path: "/api/note", token: token, retrySafe: true)
        {
          receive(latest)
        }
      } catch { self.error = error.localizedDescription }
    }
  }
  func refreshDevices() async throws {
    guard let token else { return }
    devices = try await api.getSessions(baseURL: base, token: token)
  }
  func issue(agent: Bool) async throws {
    guard let token else { return }
    if agent {
      code = try await api.createPairingCode(
        baseURL: base, token: token, readOnly: false, expiresInDays: 1
      ).code
    } else {
      let result: Code = try await api.request(
        baseURL: base, method: "POST", path: "/api/device-codes", token: token, retrySafe: false)
      code = result.code
    }
  }
}
