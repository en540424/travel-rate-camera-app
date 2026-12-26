// 射影（`WidgetSnapshotV1`・`WatchContextV1`）の形と読み取り（pp12-16 §3-2・§3-4）。正は `src/lib/proplus/apple-projection-core.ts`。
// 知らない欄は Codable が読み飛ばす。増えうる値（access・lockedReason・result など）は String のまま持ち、知らない値で全体を落とさない。
// 金額や時刻の表示の文（`timeText`・`labels`・`days[].label`）は、JS が作った文字をそのまま使う。

import Foundation

struct TabirateTrip: Codable, Equatable {
    let id: Int
    let name: String
    let startDate: String?
    let endDate: String?
}

struct TabirateToday: Codable, Equatable {
    let dateLocal: String
    let tz: String
}

/// 開始の時刻を持つ予定（ウィジェットと Watch の両方）
protocol TabirateStarting {
    var startsAt: String { get }
    var allDay: Bool { get }
    /// 空の文字は、JS が時刻を渡さなかった予定（先の日は日付だけ：質問票 73-8 A）
    var timeText: String { get }
    var dateLocal: String { get }
    var tz: String { get }
}

struct TabirateEvent: Codable, Equatable, TabirateStarting {
    let id: String
    let title: String
    let startsAt: String
    let endsAt: String?
    let allDay: Bool
    let timeText: String
    let dateLocal: String
    let tz: String
    let link: String
}

struct TabirateWatchEvent: Codable, Equatable, TabirateStarting {
    let id: String
    let title: String
    let startsAt: String
    let endsAt: String?
    let allDay: Bool
    let timeText: String
    let dateLocal: String
    let tz: String
    let link: String
    let placeName: String?
    let memo: String
    let reminderIds: [String]
}

struct TabirateReminder: Codable, Equatable {
    let id: String
    let title: String
    let fireAt: String?
    let timeText: String?
    var done: Bool
    let eventId: String?
}

struct TabirateListItem: Codable, Equatable {
    let id: String
    let title: String
    let listKind: String
    var checked: Bool
    let category: String?
    let phase: String?
    let tripId: Int?
}

struct TabirateList: Codable, Equatable {
    var items: [TabirateListItem]
    let total: Int
    var unchecked: Int
}

struct TabirateTrimmed: Codable, Equatable {
    let events: Bool
    let reminders: Bool
    let packing: Bool
    let shopping: Bool
    let upcoming: Bool
}

struct TabirateWatchTrimmed: Codable, Equatable {
    let events: Bool
    let reminders: Bool
    let packing: Bool
    let shopping: Bool
    let memo: Bool
    let upcoming: Bool
}

struct TabirateDay: Codable, Equatable {
    let dateLocal: String
    let label: String
}

struct TabirateCount: Codable, Equatable {
    let total: Int
    var unchecked: Int
}

struct TabirateTotals: Codable, Equatable {
    let events: Int
    let reminders: Int
    var packing: TabirateCount
    var shopping: TabirateCount
}

struct TabirateAck: Codable, Equatable {
    let opId: String
    let result: String
}

protocol TabirateProjection: Codable {
    static var expectedKind: String { get }
    static var maxBytes: Int { get }
    var version: Int { get }
    var kind: String { get }
    var validUntil: String? { get }
    var access: String { get }
    var locked: Bool { get }
    var lockedReason: String { get }
    var lang: String { get }
    var links: [String: String] { get }
    var labels: [String: String] { get }
}

struct TabirateWidgetSnapshot: TabirateProjection, Equatable {
    static let expectedKind = "widget"
    static let maxBytes = TabirateLimits.widgetMaxBytes

    let version: Int
    let kind: String
    let generatedAt: String
    let validUntil: String?
    let access: String
    let locked: Bool
    let lockedReason: String
    let lang: String
    let variant: String
    let links: [String: String]
    var labels: [String: String]
    let quickLaunch: Bool
    let trip: TabirateTrip?
    let today: TabirateToday?
    let events: [TabirateEvent]
    var reminders: [TabirateReminder]
    var packing: TabirateList
    var shopping: TabirateList
    let timelineHints: [String]
    let laterReminderAt: String?
    let trimmed: TabirateTrimmed
}

struct TabirateWatchContext: TabirateProjection, Equatable {
    static let expectedKind = "watch"
    static let maxBytes = TabirateLimits.watchMaxBytes

    let version: Int
    let kind: String
    let generatedAt: String
    let validUntil: String?
    let access: String
    let locked: Bool
    let lockedReason: String
    let lang: String
    let variant: String
    var links: [String: String]
    var labels: [String: String]
    var trip: TabirateTrip?
    var days: [TabirateDay]
    var events: [TabirateWatchEvent]
    var reminders: [TabirateReminder]
    var packing: [TabirateListItem]
    var shopping: [TabirateListItem]
    var ack: [TabirateAck]
    var totals: TabirateTotals?
    let trimmed: TabirateWatchTrimmed

    /// 期限が切れた控えから中身を消した形（§5-6）。件数を含む `labels` と `totals` も消す。権限と期限の欄は変えない（状態は「期限切れ」のまま）
    func scrubbed() -> TabirateWatchContext {
        var copy = self
        copy.labels = [:]
        copy.trip = nil
        copy.days = []
        copy.events = []
        copy.reminders = []
        copy.packing = []
        copy.shopping = []
        copy.ack = []
        copy.totals = nil
        return copy
    }

    /// 文字盤の要約（`complication-v1.json`）：予定の時刻と題名・リマインダーの時刻・件数だけを残す。
    /// 持ち物と買い物の一覧・メモ・場所・リマインダーの題名は、文字盤に出さないので渡さない
    func complication() -> TabirateWatchContext {
        var copy = self
        copy.trip = nil
        copy.days = []
        copy.events = events.map {
            TabirateWatchEvent(id: $0.id, title: $0.title, startsAt: $0.startsAt, endsAt: $0.endsAt, allDay: $0.allDay, timeText: $0.timeText,
                               dateLocal: $0.dateLocal, tz: $0.tz, link: "", placeName: nil, memo: "", reminderIds: [])
        }
        copy.reminders = reminders.map { TabirateReminder(id: $0.id, title: "", fireAt: $0.fireAt, timeText: $0.timeText, done: $0.done, eventId: nil) }
        copy.packing = []
        copy.shopping = []
        copy.ack = []
        return copy
    }
}

enum TabirateRead<T: TabirateProjection> {
    case missing
    case tooLarge
    case broken
    case newerVersion
    case ok(T)
}

private struct TabirateHeader: Decodable {
    let version: Int
    let kind: String
}

enum TabirateReader {
    /// 順番：大きさ → 版と種類だけ → 全体。版が新しいと形が変わっていても「新しい版」になる
    static func read<T: TabirateProjection>(_ data: Data?, as type: T.Type = T.self) -> TabirateRead<T> {
        guard let data = data else { return .missing }
        guard data.count <= T.maxBytes else { return .tooLarge }
        let decoder = JSONDecoder()
        guard let header = try? decoder.decode(TabirateHeader.self, from: data) else { return .broken }
        if header.version > TabirateLimits.projectionVersion { return .newerVersion }
        guard header.version == TabirateLimits.projectionVersion, header.kind == T.expectedKind,
              let value = try? decoder.decode(T.self, from: data) else { return .broken }
        return .ok(value)
    }
}
