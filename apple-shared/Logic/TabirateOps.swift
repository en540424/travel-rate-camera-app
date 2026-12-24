// ウィジェット・Watch の操作（pp12-16 §3-5・§3-7・§5-5・§5-6）。正は `src/lib/proplus/proplus-watch-ops-core.ts`。
// ここは形と判断だけ。ファイルの読み書き・送信は呼び手。

import Foundation

enum TabirateOpKind: String, CaseIterable {
    case checkListItem = "check_list_item"
    case uncheckListItem = "uncheck_list_item"
    case completeReminder = "complete_reminder"
    case uncompleteReminder = "uncomplete_reminder"

    var targetsReminder: Bool { self == .completeReminder || self == .uncompleteReminder }
}

enum TabirateAckResult: String, CaseIterable {
    case applied
    case stale
    case missing
    case rejectedLocked = "rejected_locked"
}

/// 5 つの欄は全部、文字列（iPhone はそうでないファイルを反映せずに残す）
struct TabirateWatchOp: Codable, Equatable {
    let opId: String
    let kind: String
    let targetId: String
    let at: String
    let deviceId: String
}

enum TabirateDeviceKind: String {
    case watch
    case widget
}

enum TabirateOps {
    static func deviceId(_ kind: TabirateDeviceKind, _ uuid: UUID) -> String {
        "\(kind.rawValue)-\(uuid.uuidString)"
    }

    static func make(_ kind: TabirateOpKind, targetId: String, at: Date, deviceId: String, opId: UUID) -> TabirateWatchOp {
        TabirateWatchOp(opId: opId.uuidString, kind: kind.rawValue, targetId: targetId, at: TabirateTime.format(at), deviceId: deviceId)
    }

    /// `ops/` の置き方（§3-5・§3-8）：別の拡張子で書いてから `.json` へ改名する
    static func fileName(_ op: TabirateWatchOp) -> String { "\(op.at)-\(op.opId).json" }
    static func temporaryFileName(_ op: TabirateWatchOp) -> String { "\(op.at)-\(op.opId).tmp" }

    /// 受け手の検査（§3-5）：中身を出せる状態で、対象の id が射影に在る時だけ
    static func canAccept(_ kind: TabirateOpKind, targetId: String, snapshot: TabirateRead<TabirateWidgetSnapshot>, now: Date) -> Bool {
        guard case .ok(let s) = snapshot, TabirateDisplay.state(snapshot, now: now) == .full else { return false }
        if kind.targetsReminder { return s.reminders.contains { $0.id == targetId } }
        return (s.packing.items + s.shopping.items).contains { $0.id == targetId }
    }

    static func canAccept(_ kind: TabirateOpKind, targetId: String, context: TabirateRead<TabirateWatchContext>, now: Date) -> Bool {
        guard case .ok(let c) = context, TabirateDisplay.state(context, now: now) == .full else { return false }
        if kind.targetsReminder { return c.reminders.contains { $0.id == targetId } }
        return (c.packing + c.shopping).contains { $0.id == targetId }
    }

    /// まだ反映されていない操作を重ねた後のチェック（後の操作が勝つ）。`pending` は古い順
    static func checked(_ item: TabirateListItem, pending: [TabirateWatchOp]) -> Bool {
        var value = item.checked
        for op in pending where op.targetId == item.id {
            if op.kind == TabirateOpKind.checkListItem.rawValue { value = true }
            if op.kind == TabirateOpKind.uncheckListItem.rawValue { value = false }
        }
        return value
    }

    static func done(_ reminder: TabirateReminder, pending: [TabirateWatchOp]) -> Bool {
        var value = reminder.done
        for op in pending where op.targetId == reminder.id {
            if op.kind == TabirateOpKind.completeReminder.rawValue { value = true }
            if op.kind == TabirateOpKind.uncompleteReminder.rawValue { value = false }
        }
        return value
    }

    /// 未チェックの件数：射影の全件数に、見えている項目の未反映の変化だけを足し引きする
    static func uncheckedCount(_ total: Int, visible: [TabirateListItem], pending: [TabirateWatchOp]) -> Int {
        visible.reduce(total) { count, item in
            let after = checked(item, pending: pending)
            if after == item.checked { return count }
            return max(0, count + (after ? -1 : 1))
        }
    }
}

extension TabirateOps {
    /// `ops/` の `.json` の中身 → まだ反映していない操作（古い順）。形の違う物・時刻が読めない物は重ねない（iPhone も反映しない）
    static func pending(from files: [Data]) -> [TabirateWatchOp] {
        let decoder = JSONDecoder()
        var rows: [(op: TabirateWatchOp, at: Date)] = []
        for data in files {
            guard let op = try? decoder.decode(TabirateWatchOp.self, from: data), !op.opId.isEmpty, let at = TabirateTime.parse(op.at) else { continue }
            rows.append((op: op, at: at))
        }
        rows.sort { ($0.at, $0.op.deviceId, $0.op.opId) < ($1.at, $1.op.deviceId, $1.op.opId) }
        var seen = Set<String>()
        return rows.compactMap { seen.insert($0.op.opId).inserted ? $0.op : nil }
    }

    /// 射影に、`ops/` に残っている操作を重ねた表示（§4-3。overlay のファイルは作らない：iPhone は反映して保存した後で `ops/` のファイルを消す）
    /// 件数が変わったリストは、JS が古い件数で作った `labels["list.….unchecked"]` を消す。鍵が無い時、画面は `TabirateStringKey.uncheckedCount` の文に
    /// `unchecked` を差し込む。Watch の呼び手も、`uncheckedCount` が件数を変えた時は同じ文を使う
    static func overlay(_ snapshot: TabirateWidgetSnapshot, pending: [TabirateWatchOp]) -> TabirateWidgetSnapshot {
        func apply(_ list: TabirateList) -> TabirateList {
            var next = list
            next.unchecked = uncheckedCount(list.unchecked, visible: list.items, pending: pending)
            next.items = list.items.map { item in
                var shownItem = item
                shownItem.checked = checked(item, pending: pending)
                return shownItem
            }
            return next
        }
        var shown = snapshot
        shown.reminders = snapshot.reminders.map { reminder in
            var shownReminder = reminder
            shownReminder.done = done(reminder, pending: pending)
            return shownReminder
        }
        shown.packing = apply(snapshot.packing)
        shown.shopping = apply(snapshot.shopping)
        if shown.packing.unchecked != snapshot.packing.unchecked { shown.labels["list.packing.unchecked"] = nil }
        if shown.shopping.unchecked != snapshot.shopping.unchecked { shown.labels["list.shopping.unchecked"] = nil }
        return shown
    }
}

/// Watch の未反映の操作（§5-6）。送るのは古い順の先頭 `ackMax` 件まで（`ack` は直近 100 件で、outbox は 500 件まで持つため）。
/// 呼び手は、足した後と `receive` の後に `takeUnsent`、起動の時に `takeResend` の戻りを `transferUserInfo` に渡す
struct TabirateOutbox: Codable, Equatable {
    private(set) var ops: [TabirateWatchOp] = []
    /// 送って `ack` を待っている `opId`
    private(set) var sent: Set<String> = []

    private var window: ArraySlice<TabirateWatchOp> { ops.prefix(TabirateLimits.ackMax) }

    /// 枠の中で、まだ送っていない操作（送った扱いにする）
    mutating func takeUnsent() -> [TabirateWatchOp] {
        let next = window.filter { !sent.contains($0.opId) }
        sent.formUnion(next.map { $0.opId })
        return next
    }

    /// 起動の時の送り直し：枠の中で、OS の未配達の一覧（`outstandingUserInfoTransfers`）に無い操作。
    /// 届いたのに `ack` が来ない物も含む（iPhone は同じ `opId` を反映せず、`ack` を返し直す）
    mutating func takeResend(outstanding: Set<String>) -> [TabirateWatchOp] {
        let next = window.filter { !outstanding.contains($0.opId) }
        sent.formUnion(window.map { $0.opId })
        return next
    }

    /// `transferUserInfo` が失敗した操作は、次の `takeUnsent` でまた送る
    mutating func markFailed(_ opId: String) {
        sent.remove(opId)
    }

    /// 上限いっぱい・同じ `opId`・`ack` に出せない形の `opId`（残り続ける）は足さない。古い操作は捨てない
    mutating func add(_ op: TabirateWatchOp) -> Bool {
        guard ops.count < TabirateLimits.outboxMax,
              op.opId.range(of: TabirateLimits.ackOpIdPattern, options: .regularExpression) != nil,
              !ops.contains(where: { $0.opId == op.opId }) else { return false }
        ops.append(op)
        return true
    }

    /// context を受けた時。戻りは「iPhone 側の値を使った」と知らせる結果（自分が持っていた操作の、`applied` でない物）。
    /// 読めない・新しい版は何もしない／locked は全部捨てる／full（空を含む）は `ack` に出た操作だけ外す。
    /// 期限切れ（時間の経過）では捨てない：iPhone はまだ反映できる
    mutating func receive(_ read: TabirateRead<TabirateWatchContext>) -> [TabirateAck] {
        guard case .ok(let context) = read else { return [] }
        if context.locked || context.access != "full" {
            ops = []
            sent = []
            return []
        }
        let mine = Set(ops.map { $0.opId })
        let acked = Set(context.ack.map { $0.opId })
        ops.removeAll { acked.contains($0.opId) }
        sent.subtract(acked)
        return context.ack.filter { mine.contains($0.opId) && $0.result != TabirateAckResult.applied.rawValue }
    }
}
