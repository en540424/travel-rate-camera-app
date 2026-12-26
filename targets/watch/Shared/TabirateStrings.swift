// ネイティブが自分で出す固定の文と、中身を出せない時の案内（ウィジェット・Watch・文字盤で共通）。未コンパイル。

import Foundation

/// `Localizable.xcstrings`（13 言語・生成物）から引く。射影の言語（アプリの言語）を先に使い、無ければ端末の言語
struct TabirateStrings {
    let locale: Locale
    private let bundle: Bundle

    init(language: String?) {
        locale = language.map { Locale(identifier: $0) } ?? .current
        let path = language.flatMap { Bundle.main.path(forResource: $0, ofType: "lproj") }
        bundle = path.flatMap { Bundle(path: $0) } ?? .main
    }

    func text(_ key: TabirateStringKey, _ params: [String: String] = [:]) -> String {
        TabirateText(key: key, params: params).fill(bundle.localizedString(forKey: key.rawValue, value: nil, table: nil))
    }

    func count(_ key: TabirateStringKey, _ value: Int) -> String {
        text(key, ["count": String(value)])
    }

    /// 今日でない予定の日付（月と日だけ。並びは言語に合わせる）
    func day(_ date: Date, in zone: TimeZone?) -> String { format(date, "MMMd", zone) }

    /// 最終同期の時刻
    func time(_ date: Date) -> String { format(date, "jmm", nil) }

    /// 今日の予定の時刻の文。射影に文が無い時（作った時は先の日だった予定が、当日になった）だけ、開始の時刻から作る
    func eventTime<Event: TabirateStarting>(_ event: Event) -> String {
        guard event.timeText.isEmpty, !event.allDay, let start = TabirateTime().parse(event.startsAt) else { return event.timeText }
        return format(start, "jmm", TimeZone(identifier: event.tz))
    }

    /// 「次の予定」の日付。今日の予定では nil
    func day(of next: TabirateNextTime) -> String? {
        next.showsDay ? day(next.start, in: TimeZone(identifier: next.tz)) : nil
    }

    /// 「次の予定」の時刻。今日でない予定では nil（日付だけ）
    func time(of next: TabirateNextTime) -> String? {
        guard let text = next.timeText else { return nil }
        return text.isEmpty && next.showsRemaining ? format(next.start, "jmm", TimeZone(identifier: next.tz)) : text
    }

    /// 1 行の形（日付と時刻のうち、在る物）
    func clock(_ next: TabirateNextTime) -> String {
        [day(of: next), time(of: next)].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " ")
    }

    private func format(_ date: Date, _ template: String, _ zone: TimeZone?) -> String {
        let formatter = DateFormatter()
        formatter.locale = locale
        formatter.calendar = Calendar(identifier: .gregorian)
        if let zone { formatter.timeZone = zone }
        formatter.setLocalizedDateFormatFromTemplate(template)
        return formatter.string(from: date)
    }
}

enum TabirateNotice {
    /// 中身を出せない時の 1 行。出せる時は nil（§4-4 の表）
    static func text<T: TabirateProjection>(_ read: TabirateRead<T>, now: Date, strings: TabirateStrings) -> String? {
        switch TabirateDisplay.state(read, now: now) {
        case .full: return nil
        case .noSnapshot: return strings.text(.noSnapshot)
        case .newerVersion: return strings.text(.newerVersion)
        case .expired: return strings.text(.expired)
        case .upsell, .readOnly, .hidden: return TabirateDisplay.lockedMessage(read, now: now) ?? strings.text(.expired)
        }
    }
}

extension TabirateRead {
    /// 中身でない欄（行き先・言語）。中身は `TabirateDisplay.visible` だけが返す
    var links: [String: String]? {
        if case .ok(let projection) = self { return projection.links }
        return nil
    }

    var language: String? {
        if case .ok(let projection) = self { return projection.lang }
        return nil
    }
}

extension TabirateNotice {
    /// 期限が切れて、まだ中身が残っている控え → 中身を消した形。ほかの状態・もう消してある時は nil（§5-6）
    static func expiredContext(_ read: TabirateRead<TabirateWatchContext>, now: Date) -> TabirateWatchContext? {
        guard case .ok(let context) = read, TabirateDisplay.state(read, now: now) == .expired else { return nil }
        let empty = context.scrubbed()
        return empty == context ? nil : empty
    }

    /// 中身を出せない控えの外枠（権限・期限・案内の文）。中身は消す。案内の文だけ残す
    static func emptyContext(_ read: TabirateRead<TabirateWatchContext>) -> TabirateWatchContext? {
        guard case .ok(let context) = read else { return nil }
        var empty = context.scrubbed()
        empty.labels = context.labels.filter { $0.key.hasPrefix("locked.") }
        return empty
    }
}
