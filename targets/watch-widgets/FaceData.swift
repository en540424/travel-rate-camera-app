// 文字盤の要約（`complication-v1.json`。Watch アプリが Watch の App Group に書く）を読んで entry を作る。未コンパイル。

import SwiftUI
import WidgetKit

struct FaceEntry: TimelineEntry {
    let date: Date
    /// 出せない時（未契約・期限切れ・同期の前）は nil
    let content: TabirateVisible<TabirateWatchContext>?
    let notice: String?
    let strings: TabirateStrings
    let relevance: TimelineEntryRelevance?

    // 設定
    var circular: CircularChoice = .event
    var next: NextChoice = .event

    /// 次の予定の時刻の側。題名は持たない
    var nextTime: TabirateNextTime? {
        guard let content, case .listed(let events) = TabirateDisplay.nextEvent(content), let event = events.first else { return nil }
        return TabirateDisplay.nextTime(event, now: content.now, zone: .current)
    }

    /// 次の予定の題名（大きい枠だけが出す）
    var nextTitle: String? {
        guard let content, case .listed(let events) = TabirateDisplay.nextEvent(content) else { return nil }
        return events.first?.title
    }

    /// 今日の、まだ終わっていないリマインダーの件数。分からない時は nil
    var openReminders: Int? {
        guard let content, case .listed(let reminders) = TabirateDisplay.todayReminders(content, zone: .current) else { return nil }
        return reminders.filter { !$0.done }.count
    }

    /// 次のリマインダーの時刻（題名は渡さない）。今日でない時は日付を足す
    var nextReminder: String? {
        guard let content, case .listed(let reminders) = TabirateDisplay.nextReminder(content), let reminder = reminders.first,
              let fire = TabirateTime().parse(reminder.fireAt) else { return nil }
        let isToday = TabirateTime.localDate(fire, in: .current) == TabirateTime.localDate(content.now, in: .current)
        return [isToday ? nil : strings.day(fire, in: .current), reminder.timeText].compactMap { $0 }.joined(separator: " ")
    }
}

struct FaceSource {
    let read: TabirateRead<TabirateWatchContext>

    /// 次の予定の 1 時間前から、Smart Stack の上へ出やすくする
    static let lead: TimeInterval = 3600
    private static let entryMax = 60

    /// expo-target.config.js の `bundleIdentifier` と同じ
    static func load() -> FaceSource {
        FaceSource(read: TabirateReader.read(TabirateStore(suffix: ".watchkitapp.widgets")?.read(TabirateFiles.complication)))
    }

    static let placeholder = FaceSource(read: .missing)

    func entry(at date: Date) -> FaceEntry {
        let strings = TabirateStrings(language: read.language)
        let content = TabirateDisplay.visible(read, now: date)
        let entry = FaceEntry(date: date, content: content, notice: TabirateNotice.text(read, now: date, strings: strings), strings: strings, relevance: nil)
        // 時刻が分かる今日の予定だけ（終日・先の日・中身を出せない時は上げない）
        guard let next = entry.nextTime, next.showsRemaining, next.start.timeIntervalSince(date) <= Self.lead else { return entry }
        return FaceEntry(date: date, content: content, notice: entry.notice, strings: strings,
                         relevance: TimelineEntryRelevance(score: 1, duration: next.start.timeIntervalSince(date)))
    }

    func timeline(_ configure: (FaceEntry) -> FaceEntry = { $0 }) -> Timeline<FaceEntry> {
        let now = Date()
        let (dates, reload) = TabirateDisplay.timelineDates(read, now: now, zone: .current, lead: Self.lead, max: Self.entryMax)
        let entries = dates.map { configure(entry(at: $0)) }
        // 中身を出せない時は、Watch アプリが控えを受けて読み直しを頼むまで作り直さない。
        // 要約が読めない時だけは、後で読み直す（Watch アプリは、要約が前と同じなら読み直しを頼まない）
        guard let reload else {
            let unread = TabirateDisplay.state(read, now: now) == .noSnapshot
            return Timeline(entries: entries, policy: unread ? .after(now.addingTimeInterval(TabirateDisplay.missingRetry)) : .never)
        }
        return Timeline(entries: entries, policy: .after(reload))
    }
}

/// 設定の無い文字盤（買い物）の提供役
struct FaceFixedProvider: TimelineProvider {
    func placeholder(in context: Context) -> FaceEntry { FaceSource.placeholder.entry(at: Date()) }

    func getSnapshot(in context: Context, completion: @escaping (FaceEntry) -> Void) { completion(FaceSource.load().entry(at: Date())) }

    func getTimeline(in context: Context, completion: @escaping (Timeline<FaceEntry>) -> Void) { completion(FaceSource.load().timeline()) }
}
