// iPhone との受け渡し（WatchConnectivity。pp12-16 §3-7・§5-5）。未コンパイル。
// 控えは iPhone の `updateApplicationContext`（鍵 `context`）で届き、操作は `transferUserInfo`（鍵 `op`）で送る。中身をログに出さない。

import Foundation
import WatchConnectivity

final class WatchLink: NSObject, WCSessionDelegate, @unchecked Sendable {
    enum Event: Sendable {
        case activated
        case context(String)
        case sendFailed(opId: String)
        case reachability(Bool)
    }

    private static let contextKey = "context"
    private static let opKey = "op"
    /// 送った物を見分けるための鍵（iPhone は読まない）
    private static let opIdKey = "opId"

    /// 起動の時に 1 回だけ入れる
    private var handler: (@MainActor (Event) -> Void)?

    func start(_ handler: @escaping @MainActor (Event) -> Void) {
        guard WCSession.isSupported(), self.handler == nil else { return }
        self.handler = handler
        WCSession.default.delegate = self
        WCSession.default.activate()
    }

    var isActivated: Bool { WCSession.default.activationState == .activated }
    var hasContentPending: Bool { WCSession.default.hasContentPending }

    /// まだ iPhone に届いていない操作
    var outstanding: Set<String> {
        Set(WCSession.default.outstandingUserInfoTransfers.compactMap { $0.userInfo[Self.opIdKey] as? String })
    }

    /// 渡せなかった操作の `opId` を返す
    func send(_ ops: [TabirateWatchOp]) -> [String] {
        guard isActivated else { return ops.map { $0.opId } }
        return ops.compactMap { op in
            guard let data = try? JSONEncoder().encode(op), let text = String(data: data, encoding: .utf8) else { return op.opId }
            WCSession.default.transferUserInfo([Self.opKey: text, Self.opIdKey: op.opId])
            return nil
        }
    }

    private func report(_ event: Event) {
        let handler = self.handler
        Task { @MainActor in handler?(event) }
    }

    // MARK: - WCSessionDelegate（別の queue で呼ばれる）

    func session(_ session: WCSession, activationDidCompleteWith activationState: WCSessionActivationState, error: Error?) {
        guard activationState == .activated else { return }
        // アプリが動いていない間に届いた最後の控え
        if let text = session.receivedApplicationContext[Self.contextKey] as? String { report(.context(text)) }
        report(.reachability(session.isReachable))
        report(.activated)
    }

    func session(_ session: WCSession, didReceiveApplicationContext applicationContext: [String: Any]) {
        if let text = applicationContext[Self.contextKey] as? String { report(.context(text)) }
    }

    func session(_ session: WCSession, didFinish userInfoTransfer: WCSessionUserInfoTransfer, error: Error?) {
        guard error != nil, let opId = userInfoTransfer.userInfo[Self.opIdKey] as? String else { return }
        report(.sendFailed(opId: opId))
    }

    func sessionReachabilityDidChange(_ session: WCSession) {
        report(.reachability(session.isReachable))
    }
}
