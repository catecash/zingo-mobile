import Foundation
import WatchConnectivity
import React

final class CatecashWatchBridge: NSObject, WCSessionDelegate {
  static let shared = CatecashWatchBridge()
  private var pendingContext: [String: Any]?
  private var pendingEvents: [[String: Any]] = []

  func start() {
    guard WCSession.isSupported() else { return }
    WCSession.default.delegate = self
    WCSession.default.activate()
  }

  func publish(snapshot: String, resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock) {
    guard let bytes = snapshot.data(using: .utf8),
          let context = (try? JSONSerialization.jsonObject(with: bytes)) as? [String: Any],
          context["balance"] is String, context["network"] is String,
          context["hidden"] is Bool, context["ready"] is Bool else {
      reject("watch_snapshot", "Invalid Watch snapshot", nil)
      return
    }
    DispatchQueue.main.async {
      guard WCSession.isSupported() else { resolve(nil); return }
      guard WCSession.default.activationState == .activated else {
        self.pendingContext = context
        resolve(nil)
        return
      }
      do {
        try WCSession.default.updateApplicationContext(context)
        resolve(nil)
      } catch {
        reject("watch_snapshot", error.localizedDescription, error)
      }
    }
  }

  func publish(event: String, resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock) {
    guard let bytes = event.data(using: .utf8),
          let payload = (try? JSONSerialization.jsonObject(with: bytes)) as? [String: Any],
          payload["id"] is String, payload["kind"] is String else {
      reject("watch_event", "Invalid Watch event", nil)
      return
    }
    DispatchQueue.main.async {
      guard WCSession.isSupported() else { resolve(nil); return }
      guard WCSession.default.activationState == .activated else {
        self.pendingEvents.append(payload)
        resolve(nil)
        return
      }
      WCSession.default.transferUserInfo(payload)
      resolve(nil)
    }
  }

  func session(_ session: WCSession, activationDidCompleteWith activationState: WCSessionActivationState, error: Error?) {
    DispatchQueue.main.async {
      guard activationState == .activated else { return }
      if let context = self.pendingContext {
        do {
          try session.updateApplicationContext(context)
          self.pendingContext = nil
        } catch {
          NSLog("Watch snapshot delivery failed: \(error.localizedDescription)")
        }
      }
      for event in self.pendingEvents { session.transferUserInfo(event) }
      self.pendingEvents.removeAll()
    }
  }
  func sessionDidBecomeInactive(_ session: WCSession) {}
  func sessionDidDeactivate(_ session: WCSession) { session.activate() }
}
