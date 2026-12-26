import Foundation
import WatchConnectivity

/// iPhone の側の WatchConnectivity（pp12-16 §3-7）。未コンパイル。
/// Watch へは控えの全体を `updateApplicationContext` で送り、Watch からの操作は App Group の `ops/` に置くだけ（反映は JS の `drainOps`）。
/// 中身をログに出さない。状態は全部 `queue` の中だけで読み書きする。
final class AppleCompanionSession: NSObject, WCSessionDelegate {
  static let shared = AppleCompanionSession()
  static let queue = DispatchQueue(label: "com.estep.tabirate.apple-companion")

  /// Watch の側（`TabirateWire`）と同じ鍵
  private static let contextKey = "context"
  private static let opKey = "op"

  private var store: TabirateStore?
  private var session: WCSession?
  private var onOps: (() -> Void)?
  /// 最後に渡された控え。接続の準備ができた時・Watch が入れ替わった時に送り直す（メモリーの中だけ）
  private var latest: String?
  private var delivered = false

  /// 印の無い Build（Info.plist に App Group の名前が無い）では何もしない
  func start() {
    Self.queue.async { [self] in
      guard session == nil, WCSession.isSupported(), let found = TabirateStore(suffix: "") else { return }
      store = found
      let current = WCSession.default
      session = current
      current.delegate = self
      current.activate()
    }
  }

  func observe(_ callback: (() -> Void)?) {
    Self.queue.async { [self] in onOps = callback }
  }

  /// `queue` の中で呼ぶ。`sent` のほかは送れていない
  func send(_ json: String) -> String {
    latest = json
    delivered = false
    return deliver()
  }

  private func deliver() -> String {
    guard let session, let latest else { return "no_watch" }
    guard session.activationState == .activated else { return "inactive" }
    guard session.isPaired else { return "no_watch" }
    guard session.isWatchAppInstalled else { return "not_installed" }
    do {
      try session.updateApplicationContext([Self.contextKey: latest])
      delivered = true
      return "sent"
    } catch {
      return "failed"
    }
  }

  private func deliverIfNeeded() {
    Self.queue.async { [self] in
      if latest != nil, !delivered { _ = deliver() }
    }
  }

  // MARK: - WCSessionDelegate（別の queue で呼ばれる）

  func session(_ session: WCSession, activationDidCompleteWith activationState: WCSessionActivationState, error: Error?) {
    deliverIfNeeded()
  }

  func sessionDidBecomeInactive(_ session: WCSession) {}

  /// 別の Watch に切り替わった：接続をやり直し、新しい Watch へ送り直す
  func sessionDidDeactivate(_ session: WCSession) {
    Self.queue.async { [self] in delivered = false }
    session.activate()
  }

  func sessionWatchStateDidChange(_ session: WCSession) {
    deliverIfNeeded()
  }

  /// 書けなかった操作は、Watch が `ack` を受けるまで持ち続けて送り直す
  func session(_ session: WCSession, didReceiveUserInfo userInfo: [String: Any]) {
    guard let text = userInfo[Self.opKey] as? String,
          let op = try? JSONDecoder().decode(TabirateWatchOp.self, from: Data(text.utf8)) else { return }
    Self.queue.async { [self] in
      guard let store, (try? store.writeOp(op)) != nil else { return }
      onOps?()
    }
  }
}
