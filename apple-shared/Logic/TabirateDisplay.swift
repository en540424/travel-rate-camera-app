// 表示の状態の分岐・timeline の時刻・残り時間の文・日ごとの並び（pp12-16 §3-4・§3-6・§4-3・§4-4・§5-7）。

import Foundation

/// §4-4 の表の状態。`full` だけが中身を出してよい
enum TabirateDisplayState: String {
    case noSnapshot
    case newerVersion
    case expired
    case upsell
    case readOnly
    case hidden
    case full
}

enum TabirateDisplay {
    /// 中身を出すのは `access == full`・`locked == false`・`validUntil` が読めて今がそれより前の時だけ。
    /// 本体が無い・壊れている・大きすぎる時は「同期の前」（中身なし）。§3-8 の「前の表示を保つ」は、画面の側（AW-07）で扱う
    static func state<T: TabirateProjection>(_ read: TabirateRead<T>, now: Date) -> TabirateDisplayState {
        switch read {
        case .missing, .tooLarge, .broken:
            return .noSnapshot
        case .newerVersion:
            return .newerVersion
        case .ok(let p):
            if p.locked || p.access != "full" {
                switch p.lockedReason {
                case "not_proplus": return .upsell
                case "expired_view_only": return .readOnly
                default: return .hidden
                }
            }
            guard let until = TabirateTime.parse(p.validUntil), now < until else { return .expired }
            return .full
        }
    }

    /// ウィジェットが entry を置く時刻：今・これからの `timelineHints`・`validUntil`（昇順・重複なし）。
    /// 各 entry の状態は、その entry の時刻で `state` を呼んで決める（`validUntil` の entry は期限切れになる）
    static func timelineDates(_ read: TabirateRead<TabirateWidgetSnapshot>, now: Date) -> [Date] {
        guard case .ok(let s) = read, state(read, now: now) == .full, let until = TabirateTime.parse(s.validUntil) else { return [now] }
        var dates: Set<Date> = [now, until]
        for hint in s.timelineHints {
            if let d = TabirateTime.parse(hint), d > now, d < until { dates.insert(d) }
        }
        return dates.sorted()
    }

    /// 次の予定：開始がこれからの物の中で最も早い物（始まった予定は出さない：§3-6）。終日の予定は開始が 0:00 なので、その日の前は出る
    static func nextEvent<Event: TabirateStarting>(_ events: [Event], now: Date) -> Event? {
        var best: (event: Event, start: Date)?
        for e in events {
            guard let start = TabirateTime.parse(e.startsAt), start > now else { continue }
            if let current = best, current.start <= start { continue }
            best = (e, start)
        }
        return best?.event
    }

    /// ウィジェットの今日の予定：開始の日付が、射影の `today.tz`（JS が「今日」と日付の変わり目の entry を決めた時刻帯）で今日の物。
    /// `today` が無い・時刻帯が読めない時は空。Watch の context には時刻帯の欄が無いので、Watch の版は作らない（H-X38）
    static func todayEvents(_ snapshot: TabirateWidgetSnapshot, now: Date) -> [TabirateEvent] {
        guard let name = snapshot.today?.tz, let zone = TimeZone(identifier: name) else { return [] }
        let today = TabirateTime.localDate(now, in: zone)
        return snapshot.events.filter { e in
            guard let start = TabirateTime.parse(e.startsAt) else { return false }
            return TabirateTime.localDate(start, in: zone) == today
        }
    }

    /// Watch の日ごとの並び（§3-4 の例外の規則）：`dateLocal` が `days` に在ればその日。無い時だけ開始の端末の日付。`days` は連続と限らない
    static func dayKey(_ event: TabirateWatchEvent, days: [TabirateDay], zone: TimeZone) -> String? {
        if days.contains(where: { $0.dateLocal == event.dateLocal }) { return event.dateLocal }
        guard let start = TabirateTime.parse(event.startsAt) else { return nil }
        let device = TabirateTime.localDate(start, in: zone)
        return days.contains(where: { $0.dateLocal == device }) ? device : nil
    }

    /// 「空」と「削られた」を見分ける（§3-2）。全件数が分かる時に使う
    static func isEmptyList(total: Int, trimmed: Bool) -> Bool {
        total == 0 && !trimmed
    }
}

/// ネイティブが自分で出す文の鍵（辞書のキーと同じ名前。`Localizable.xcstrings` は gen-strings.mjs が作る）
enum TabirateStringKey: String, CaseIterable {
    case inMinutes = "apple.inMinutes"
    case inHoursMinutes = "apple.inHoursMinutes"
    case noSnapshot = "apple.noSnapshot"
    case expired = "apple.expired"
    case newerVersion = "apple.newerVersion"
    case tripPrep = "apple.tripPrep"
    case lastSync = "apple.lastSync"
    case editInApp = "apple.editInApp"
    case camera = "tabs.camera"
    case translation = "tabs.translation"
    case history = "tabs.history"
    case calendar = "tabs.calendar"
    case todayTitle = "proplus.companion.todayTitle"
    case packingTitle = "proplus.lists.packing.title"
    case shoppingTitle = "proplus.lists.shopping.title"
    case scopeTrip = "proplus.lists.scope.trip"
    case scopeDaily = "proplus.lists.scope.daily"
    case phaseBeforeDeparture = "proplus.lists.phase.before_departure"
    case phaseBeforeReturn = "proplus.lists.phase.before_return"
    case filterAll = "proplus.notes.filter.all"
    case fieldPlace = "proplus.lists.field.place"
    case fieldMemo = "proplus.lists.field.memo"
    case timeZoneNote = "proplus.event.timeZoneNote"
    case scheduleEmpty = "proplus.schedule.empty.title"
    case uncheckedCount = "proplus.companion.uncheckedCount"
    case add = "proplus.ui.add"
    case showMore = "home.candidates.showMore"
}

struct TabirateText: Equatable {
    let key: TabirateStringKey
    let params: [String: String]

    /// 辞書の差し込み `{name}` を置き換える（`template` は `Localizable.xcstrings` から引いた文）
    func fill(_ template: String) -> String {
        params.reduce(template) { $0.replacingOccurrences(of: "{\($1.key)}", with: $1.value) }
    }
}

enum TabirateRemaining {
    /// 開始までの残り（§3-6）：分に切り捨て。60 分未満は「あと {count} 分」（0 分は出さず 1）。60 分以上は時間と分。始まっていれば nil。
    /// 出来る文は固定なので、画面の側は分が変わる所で entry を作り直す必要がある（`Text(timerInterval:)` を使うなら、この関数は要らない）
    static func text(start: Date, now: Date) -> TabirateText? {
        let seconds = start.timeIntervalSince(now)
        guard seconds > 0 else { return nil }
        let minutes = Int(seconds / 60)
        if minutes < 60 {
            return TabirateText(key: .inMinutes, params: ["count": String(max(1, minutes))])
        }
        return TabirateText(key: .inHoursMinutes, params: ["h": String(minutes / 60), "m": String(minutes % 60)])
    }
}
