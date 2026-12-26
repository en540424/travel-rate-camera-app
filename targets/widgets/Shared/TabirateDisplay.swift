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

/// 中身を出してよいと確かめた射影と、その時の「今」。作れるのは `TabirateDisplay.visible` だけ（中身を読む関数はこの型だけを受ける）。
/// 時間がたつと古くなるので、entry ごと・操作ごとに作り直す
struct TabirateVisible<T: TabirateProjection> {
    let value: T
    let now: Date

    fileprivate init(value: T, now: Date) {
        self.value = value
        self.now = now
    }

    /// 中身を置き換える（`ops/` を重ねる時）。出してよいかの判定は引き継ぐ
    func map(_ transform: (T) -> T) -> TabirateVisible<T> {
        TabirateVisible(value: transform(value), now: now)
    }
}

/// 一覧を出せるか。`outdated` は「この日の分が射影にそろっていると言えない」：「ありません」ではなく `apple.expired` を出す
enum TabirateDayList<Element: Equatable>: Equatable {
    case listed([Element])
    case outdated
}

/// 「次の予定」の、時刻の側だけ（題名を持たない。ロック画面はこれだけを受ける）
struct TabirateNextTime: Equatable {
    let start: Date
    /// 予定の時刻帯の名前（日付を出す時に使う）
    let tz: String
    let showsDay: Bool
    /// 今日の予定だけ。空の文字は、射影を作った時に先の日だったので JS が渡さなかった物
    let timeText: String?
    /// 終日の予定（Human 決定 23）と、今日でない予定には残り時間を出さない
    let showsRemaining: Bool
}

enum TabirateDisplay {
    /// ファイルが読めない時（`noSnapshot`）に、時間を置いて読み直すまでの長さ。端末の再起動の直後は、ロックを外すまで読めない。
    /// ほかの状態は、アプリが読み直しを頼むまで変わらないので、作り直しを頼まない
    static let missingRetry: TimeInterval = 1800

    /// 中身の入口。`full` の時だけ返す
    static func visible<T: TabirateProjection>(_ read: TabirateRead<T>, now: Date) -> TabirateVisible<T>? {
        guard case .ok(let p) = read, state(read, now: now) == .full else { return nil }
        return TabirateVisible(value: p, now: now)
    }

    /// 中身を出せない時（未契約・期限切れ後の閲覧のみ・非公開）に画面が出す文。射影の `labels` の案内の 1 文だけを返し、ほかの状態と文が無い時は nil
    static func lockedMessage<T: TabirateProjection>(_ read: TabirateRead<T>, now: Date) -> String? {
        guard case .ok(let p) = read else { return nil }
        switch state(read, now: now) {
        case .upsell: return p.labels["locked.upsell"]
        case .readOnly: return p.labels["locked.expired"]
        case .hidden: return p.labels["locked.hidden"]
        case .noSnapshot, .newerVersion, .expired, .full: return nil
        }
    }

    /// 中身を出すのは `access == full`・`locked == false`・`validUntil` が読めて今がそれより前で、残りが上限（7 日と余り）以内の時だけ。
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
            guard let until = TabirateTime().parse(p.validUntil), now < until,
                  until.timeIntervalSince(now) <= Double(TabirateLimits.validDaysMax * 86400 + TabirateLimits.validSlackSeconds) else { return .expired }
            return .full
        }
    }

    /// ウィジェットが entry を置く時刻：今・これからの `timelineHints`・`today.tz` の 0:00 の全部・`validUntil`（昇順・重複なし）。
    /// 各 entry の状態は、その entry の時刻で `visible` を呼んで決める（`validUntil` の entry は期限切れになる）
    static func timelineDates(_ read: TabirateRead<TabirateWidgetSnapshot>, now: Date) -> [Date] {
        let time = TabirateTime()
        guard let v = visible(read, now: now), let until = time.parse(v.value.validUntil) else { return [now] }
        var dates: Set<Date> = [now, until]
        for hint in v.value.timelineHints {
            if let d = time.parse(hint), d > now, d < until { dates.insert(d) }
        }
        if let name = v.value.today?.tz, let zone = TimeZone(identifier: name) { dates.formUnion(midnights(after: now, before: until, zone: zone)) }
        return dates.sorted()
    }

    /// 次の日の始まりは暦で求める（夏時間の日は 1 日が 23・25 時間）
    private static func midnights(after now: Date, before until: Date, zone: TimeZone) -> [Date] {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = zone
        var found: [Date] = []
        var day = calendar.startOfDay(for: now)
        while let next = calendar.date(byAdding: .day, value: 1, to: day).map({ calendar.startOfDay(for: $0) }), next > day, next < until {
            found.append(next)
            day = next
        }
        return found
    }

    /// 文字盤が entry を置く時刻（context に `timelineHints` が無いので、予定の開始とリマインダーの時刻から作る）：今・開始の `lead` 前と開始・
    /// リマインダーの時刻・端末の 0:00 の全部。`max` 件まで。`validUntil` は必ず入れ、件数で切った時は、切った所で作り直す（`reload`）
    static func timelineDates(_ read: TabirateRead<TabirateWatchContext>, now: Date, zone: TimeZone, lead: TimeInterval, max: Int) -> (dates: [Date], reload: Date?) {
        let time = TabirateTime()
        guard let v = visible(read, now: now), let until = time.parse(v.value.validUntil) else { return ([now], nil) }
        var dates = Set(midnights(after: now, before: until, zone: zone))
        func add(_ date: Date) {
            if date > now, date < until { dates.insert(date) }
        }
        for event in v.value.events {
            guard let start = time.parse(event.startsAt) else { continue }
            add(start)
            add(start.addingTimeInterval(-lead))
        }
        for reminder in v.value.reminders {
            if let fire = time.parse(reminder.fireAt) { add(fire) }
        }
        let coming: [Date] = Array(dates.sorted().prefix(max))
        let shown: [Date] = [now] + coming
        // 件数で切った時は、切った所で作り直す
        let reload: Date? = dates.count > max ? shown.last : until
        return (shown + [until], reload)
    }

    /// 次のリマインダー（Watch・文字盤）：まだ終わっていない、これからの物の中で最も早い 1 件。1 件も無く、一覧が削られている時は `outdated`
    static func nextReminder(_ v: TabirateVisible<TabirateWatchContext>) -> TabirateDayList<TabirateReminder> {
        let time = TabirateTime()
        let coming = v.value.reminders.compactMap { r -> (reminder: TabirateReminder, fire: Date)? in
            guard !r.done, let fire = time.parse(r.fireAt), fire > v.now else { return nil }
            return (reminder: r, fire: fire)
        }
        if let first = coming.min(by: { $0.fire < $1.fire }) { return .listed([first.reminder]) }
        let total: Int = v.value.totals?.reminders ?? 0
        let missing: Bool = v.value.trimmed.reminders || v.value.reminders.count < total
        return missing ? .outdated : .listed([])
    }

    /// 次の予定：開始がこれからの物の中で最も早い 1 件（始まった予定は出さない：§3-6）。終日の予定は開始が 0:00 なので、その日の前は出る。
    /// 1 件も無く、これから始まる予定が射影に載っていない（`trimmed.upcoming`）時は `outdated`。落ちたのが過去の予定だけなら「ありません」
    static func nextEvent(_ v: TabirateVisible<TabirateWidgetSnapshot>) -> TabirateDayList<TabirateEvent> {
        next(v.value.events, now: v.now, missing: v.value.trimmed.upcoming)
    }

    static func nextEvent(_ v: TabirateVisible<TabirateWatchContext>) -> TabirateDayList<TabirateWatchEvent> {
        next(v.value.events, now: v.now, missing: v.value.trimmed.upcoming)
    }

    private static func next<Event: TabirateStarting & Equatable>(_ events: [Event], now: Date, missing: Bool) -> TabirateDayList<Event> {
        let time = TabirateTime()
        var best: (event: Event, start: Date)?
        for e in events {
            guard let start = time.parse(e.startsAt), start > now else { continue }
            if let current = best, current.start <= start { continue }
            best = (e, start)
        }
        if let found = best { return .listed([found.event]) }
        return missing ? .outdated : .listed([])
    }

    /// 「次の予定」の時刻の側。今日は `zone` の日付で決める（ウィジェットは射影の `today.tz`、Watch と文字盤は端末）。
    /// 今日でない予定は、射影に時刻の文が残っていても（古い版のデータ）時刻も残り時間も渡さない（質問票 73-8 A）。時刻帯が読めない時も同じ
    static func nextTime<Event: TabirateStarting>(_ event: Event, now: Date, zone: TimeZone?) -> TabirateNextTime? {
        guard let start = TabirateTime().parse(event.startsAt) else { return nil }
        let today: String? = zone.map { TabirateTime.localDate(now, in: $0) }
        let day: String? = zone.map { TabirateTime.localDate(start, in: $0) }
        let isToday = today != nil && day == today
        return TabirateNextTime(
            start: start, tz: event.tz, showsDay: !isToday || event.dateLocal != today,
            timeText: isToday ? event.timeText : nil, showsRemaining: isToday && !event.allDay)
    }

    /// ウィジェットの今日の予定：開始の日付が、射影の `today.tz`（JS が「今日」と日付の変わり目を決めた時刻帯）で今日の物。
    /// 射影を作った日より後の日は、その日の予定が全部載っていると言える時だけ出す（削られていない、または、その日より後の日の予定が在る）。
    /// 予定は開始の順に先頭から上限まで載る。載せた物が全部始まっていれば、終わったいちばん古い 1 件（全部が進行中なら先頭）を落として、
    /// まだ始まっていない、いちばん近い予定を 1 件足す（翌日より後の日でもよい）。足すのは最も近い 1 件なので、
    /// その日より前の後の日に、載っていない予定は無い。作った日より前（時計が戻った）・`today` や時刻帯が読めない時も `outdated`
    static func todayEvents(_ v: TabirateVisible<TabirateWidgetSnapshot>) -> TabirateDayList<TabirateEvent> {
        guard let made = v.value.today, let zone = TimeZone(identifier: made.tz) else { return .outdated }
        let time = TabirateTime()
        let today = TabirateTime.localDate(v.now, in: zone)
        let dated = v.value.events.compactMap { e -> (event: TabirateEvent, day: String)? in
            guard let start = time.parse(e.startsAt) else { return nil }
            return (event: e, day: TabirateTime.localDate(start, in: zone))
        }
        let later: Bool = dated.contains { $0.day > today }
        let whole: Bool = !v.value.trimmed.events || later
        guard today == made.dateLocal || (today > made.dateLocal && whole) else { return .outdated }
        let shown: [TabirateEvent] = dated.filter { $0.day == today }.map { $0.event }
        return .listed(shown)
    }

    /// ウィジェットの今日のリマインダー。旅行が無ければ空の一覧。射影が持つのは作った日の分だけなので、後の日は、
    /// 次に鳴る日（`laterReminderAt`）より前（または後の分が無い）なら空の一覧、それ以後は `outdated`。作った日より前も `outdated`
    static func todayReminders(_ v: TabirateVisible<TabirateWidgetSnapshot>) -> TabirateDayList<TabirateReminder> {
        if v.value.trip == nil { return .listed([]) }
        guard let made = v.value.today, let zone = TimeZone(identifier: made.tz) else { return .outdated }
        let today = TabirateTime.localDate(v.now, in: zone)
        if today == made.dateLocal { return .listed(reminders(v.value.reminders, on: today, madeDay: today, zone: zone)) }
        guard today > made.dateLocal else { return .outdated }
        guard let text = v.value.laterReminderAt else { return .listed([]) }
        guard let next = TabirateTime().parse(text), today < TabirateTime.localDate(next, in: zone) else { return .outdated }
        return .listed([])
    }

    /// Watch の今日のリマインダー。context に時刻帯の欄が無いので、時刻帯は呼び手が渡す（H-AW18）。
    /// 作った日より後の日は、全部載っている（削られず件数の上限内）か、その日より後の分が在る時だけ出す。
    /// 作った日でも、一覧が空でそのどちらでもなければ `outdated`（大きさの上限で全部削られた物を「ありません」と言わない）
    static func todayReminders(_ v: TabirateVisible<TabirateWatchContext>, zone: TimeZone) -> TabirateDayList<TabirateReminder> {
        let time = TabirateTime()
        guard let generated = time.parse(v.value.generatedAt) else { return .outdated }
        let madeDay = TabirateTime.localDate(generated, in: zone)
        let today = TabirateTime.localDate(v.now, in: zone)
        let total: Int = v.value.totals?.reminders ?? 0
        let whole: Bool = !v.value.trimmed.reminders && v.value.reminders.count >= total
        let later: Bool = v.value.reminders.contains { r in
            guard let fire = time.parse(r.fireAt) else { return false }
            return TabirateTime.localDate(fire, in: zone) > today
        }
        guard today == madeDay || (today > madeDay && (whole || later)) else { return .outdated }
        let shown = reminders(v.value.reminders, on: today, madeDay: madeDay, zone: zone)
        return shown.isEmpty && !(whole || later) ? .outdated : .listed(shown)
    }

    /// `fireAt` がその日の物。`fireAt` の無い物は完了済みだけで、JS は「作った日に完了した物」を載せるので、作った日にだけ出す
    private static func reminders(_ all: [TabirateReminder], on day: String, madeDay: String, zone: TimeZone) -> [TabirateReminder] {
        let time = TabirateTime()
        return all.filter { r in
            guard let fire = time.parse(r.fireAt) else { return day == madeDay }
            return TabirateTime.localDate(fire, in: zone) == day
        }
    }

    /// Watch の日ごとの並び（§3-4 の例外の規則）：`dateLocal` が `days` に在ればその日。無ければ開始の端末の日付の日。
    /// どちらも無ければ、`dateLocal` に暦でいちばん近い日（同じ近さなら前の日）。`days` は連続と限らない。
    /// nil は、その id の予定が無いか `days` が空の時だけ。
    /// 呼び手の決まり：`trimmed.events` が true の時、空の日を「予定はありません」と言えるのは、その日より後の日の予定が context に在り、
    /// かつ、その日が作った日（`generatedAt`）より後か、その日より前の日の予定も在る時だけ。ほかは `apple.expired`
    static func dayKey(eventId: String, in v: TabirateVisible<TabirateWatchContext>, zone: TimeZone) -> String? {
        guard let event = v.value.events.first(where: { $0.id == eventId }) else { return nil }
        let days = v.value.days.map { $0.dateLocal }
        if days.contains(event.dateLocal) { return event.dateLocal }
        if let start = TabirateTime().parse(event.startsAt) {
            let device = TabirateTime.localDate(start, in: zone)
            if days.contains(device) { return device }
        }
        guard let target = dayNumber(event.dateLocal) else { return days.first }
        var best: (day: String, distance: Int)?
        for day in days.sorted() {
            guard let number = dayNumber(day) else { continue }
            let distance = abs(number - target)
            if let current = best, current.distance <= distance { continue }
            best = (day, distance)
        }
        return best?.day
    }

    /// `YYYY-MM-DD` を通しの日の番号にする（差が暦の日数になる）
    private static func dayNumber(_ text: String) -> Int? {
        let parts = text.split(separator: "-").compactMap { Int($0) }
        guard parts.count == 3, let utc = TimeZone(identifier: "UTC") else { return nil }
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = utc
        return calendar.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2])).map { Int($0.timeIntervalSince1970 / 86400) }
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
    case appName = "app.name"
    case listsTitle = "proplus.lists.title"
    case fieldTarget = "proplus.reminders.field.target"
    case nextEvent = "proplus.companion.nextEvent"
    case remindersTitle = "proplus.reminders.title"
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
