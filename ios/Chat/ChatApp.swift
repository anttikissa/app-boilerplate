// Native iOS app entry point wiring ChatStore, APNs delegate callbacks, and DEBUG-only test launch args.

import SwiftUI
#if canImport(UIKit)
import UIKit
#endif

@MainActor
final class ChatAppDelegate: NSObject, UIApplicationDelegate {
    weak var store: ChatStore?

    func application(
        _ application: UIApplication,
        didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data
    ) {
        let hex = deviceToken.map { String(format: "%02x", $0) }.joined()
        Task { @MainActor [weak self] in
            await self?.store?.registerAPNSToken(hex)
        }
    }
}

@main
struct ChatApp: App {
    @UIApplicationDelegateAdaptor(ChatAppDelegate.self) private var appDelegate
    @State private var store: ChatStore

    init() {
        #if DEBUG
        let args = ProcessInfo.processInfo.arguments
        let reset = args.contains("-chatResetState")
        if reset {
            KeychainTokenStore(service: "com.example.chat").deleteToken()
            OfflineCache().clearChatData(
                keepingServerURL: OfflineCache.defaultServerURL,
                use24HourClock: TimeFormatting.deviceUses24HourClock()
            )
        }
        let chatStore = ChatStore()
        if let idx = args.firstIndex(of: "-chatServerURL"), idx + 1 < args.count {
            let candidate = args[idx + 1]
            if let url = URL(string: candidate),
               let host = url.host,
               host == "127.0.0.1" || host == "localhost"
            {
                chatStore.updateServerURL(candidate)
            }
        }
        _store = State(initialValue: chatStore)
        #else
        _store = State(initialValue: ChatStore())
        #endif
    }

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(store)
                .onAppear {
                    appDelegate.store = store
                }
        }
    }
}
