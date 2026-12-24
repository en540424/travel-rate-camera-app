// ウィジェット・Watch・文字盤で共通の論理（pp12-16・AW-10）。Foundation だけを使う（画面・通信・ログ・ファイルの読み書きは書かない）。
// 値の正は TS の `src/config/apple-companion.ts`。一致は node の試験（apple-swift-static.test.mjs）が見る。
// この PC に Swift の道具は無く、コンパイルは一度もしていない。

import Foundation

enum TabirateLimits {
    static let projectionVersion = 1
    static let widgetMaxBytes = 32768
    static let watchMaxBytes = 131072
    static let outboxMax = 500
    /// 射影の `ack` に載る件数。`ack` を待つ操作は、この数までしか送らない
    static let ackMax = 100
    static let ackOpIdPattern = "^[A-Za-z0-9_.:-]{1,64}$"
}

enum TabirateFiles {
    /// App Group（iPhone）
    static let widgetSnapshot = "widget-snapshot-v1.json"
    static let opsDirectory = "ops"
    /// Watch の中（§5-6）
    static let watchContext = "context-v1.json"
    static let watchOutbox = "outbox-v1.json"
}

/// JS の時刻の文字（`2026-12-20T09:02:11.000Z`）の読み書き
enum TabirateTime {
    private static func formatter(fraction: Bool) -> ISO8601DateFormatter {
        let f = ISO8601DateFormatter()
        f.formatOptions = fraction ? [.withInternetDateTime, .withFractionalSeconds] : [.withInternetDateTime]
        return f
    }

    static func parse(_ text: String?) -> Date? {
        guard let text = text else { return nil }
        return formatter(fraction: true).date(from: text) ?? formatter(fraction: false).date(from: text)
    }

    /// UTC・ミリ秒・`Z`（iPhone の `applyWatchOps` が読む形）
    static func format(_ date: Date) -> String {
        formatter(fraction: true).string(from: date)
    }

    /// その時刻帯での日付 `YYYY-MM-DD`（端末の暦の設定に依らず西暦）
    static func localDate(_ date: Date, in zone: TimeZone) -> String {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = zone
        let c = calendar.dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", c.year ?? 0, c.month ?? 0, c.day ?? 0)
    }
}
