import SwiftUI
import Combine
import WatchConnectivity
import UserNotifications

final class WatchWallet: NSObject, ObservableObject, WCSessionDelegate, UNUserNotificationCenterDelegate {
    @Published private(set) var balance = "—"
    @Published private(set) var network = ""
    @Published private(set) var updatedAt: Date?
    @Published private(set) var ready = false
    @Published private(set) var hidden = false

    override init() {
        super.init()
        apply(UserDefaults.standard.dictionary(forKey: "watchWalletSnapshot"))
        guard WCSession.isSupported() else { return }
        WCSession.default.delegate = self
        WCSession.default.activate()
        UNUserNotificationCenter.current().delegate = self
        UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) { _, _ in }
    }

    private func apply(_ context: [String: Any]?) {
        guard let context,
              let amount = context["balance"] as? String,
              let chain = context["network"] as? String,
              let concealed = context["hidden"] as? Bool,
              let available = context["ready"] as? Bool else { return }
        hidden = concealed
        ready = available
        balance = concealed && available ? "••••" : amount
        network = chain
        if let timestamp = context["updatedAt"] as? TimeInterval {
            updatedAt = Date(timeIntervalSince1970: timestamp)
        }
    }

    func session(_ session: WCSession, activationDidCompleteWith activationState: WCSessionActivationState, error: Error?) {
        DispatchQueue.main.async { self.apply(session.receivedApplicationContext) }
    }

    #if os(iOS)
    func sessionDidBecomeInactive(_ session: WCSession) {}

    func sessionDidDeactivate(_ session: WCSession) {
        session.activate()
    }
    #endif

    func session(_ session: WCSession, didReceiveApplicationContext applicationContext: [String: Any]) {
        DispatchQueue.main.async {
            UserDefaults.standard.set(applicationContext, forKey: "watchWalletSnapshot")
            self.apply(applicationContext)
        }
    }

    func session(_ session: WCSession, didReceiveUserInfo userInfo: [String: Any]) {
        DispatchQueue.main.async { self.alert(for: userInfo) }
    }

    private func alert(for event: [String: Any]) {
        guard let walletId = event["walletId"] as? String,
              let id = event["id"] as? String,
              let kind = event["kind"] as? String,
              kind == "Sent" || kind == "Received",
              walletId == WCSession.default.receivedApplicationContext["walletId"] as? String else { return }
        let key = "\(walletId):\(id)"
        var seen = UserDefaults.standard.stringArray(forKey: "watchSeenEvents") ?? []
        guard !seen.contains(key) else { return }
        seen.append(key)
        UserDefaults.standard.set(Array(seen.suffix(100)), forKey: "watchSeenEvents")
        let notice = UNMutableNotificationContent()
        notice.title = kind == "Sent" ? "CATE sent" : "CATE received"
        notice.body = "Confirmed on \(network)"
        notice.sound = .default
        UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: key, content: notice, trigger: nil))
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification,
                                withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        completionHandler([.banner, .sound])
    }
}
struct ContentView: View {
    @StateObject private var wallet = WatchWallet()

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                HStack(spacing: 6) {
                    Image(systemName: "sparkle")
                        .foregroundStyle(.green)
                    Text("CATECASH")
                        .font(.caption.weight(.bold))
                        .tracking(1.5)
                }
                Text("CATE balance")
                    .font(.caption)
                    .foregroundStyle(.secondary)
                Text(wallet.ready ? wallet.balance : "—")
                    .font(.system(size: 32, weight: .bold, design: .rounded))
                    .minimumScaleFactor(0.55)
                    .lineLimit(1)
                    .contentTransition(.numericText())
                    .accessibilityIdentifier("watch.balance")
                Text(wallet.ready ? wallet.network : "Open Catecash on iPhone")
                    .font(.caption2)
                    .foregroundStyle(.secondary)
                    .accessibilityIdentifier("watch.status")
                if let updatedAt = wallet.updatedAt {
                    Text("Updated \(updatedAt, style: .relative) ago")
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding()
        }
    }
}
