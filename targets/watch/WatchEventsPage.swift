// ページ 2「予定」と、日付の一覧・予定の詳細（pp12-16 §5-1・§3-4 の日ごとの並び）。見るだけ。未コンパイル。

import SwiftUI

/// 日ごとの並び。日付の規則は `TabirateDisplay.dayKey`（`days` は連続と限らない）
struct WatchSchedule {
    let content: TabirateVisible<TabirateWatchContext>
    let days: [TabirateDay]
    private let keys: [String: String]

    init(_ content: TabirateVisible<TabirateWatchContext>) {
        self.content = content
        days = content.value.days.sorted { $0.dateLocal < $1.dateLocal }
        var keys: [String: String] = [:]
        for event in content.value.events { keys[event.id] = TabirateDisplay.dayKey(eventId: event.id, in: content, zone: .current) }
        self.keys = keys
    }

    var today: String { TabirateTime.localDate(content.now, in: .current) }

    /// 今日が在れば今日 → 無ければ今日より後の最初の日 → それも無ければ最後の日
    var firstDay: String? {
        (days.first { $0.dateLocal >= today } ?? days.last)?.dateLocal
    }

    func events(on day: String) -> [TabirateWatchEvent] {
        content.value.events.filter { keys[$0.id] == day }
    }

    /// 選んだ日が、新しい控えに無い時は最初の日へ戻す
    func shownDay(_ chosen: String?) -> String? {
        if let chosen, days.contains(where: { $0.dateLocal == chosen }) { return chosen }
        return firstDay
    }

    func neighbor(of day: String, by step: Int) -> String? {
        guard let index = days.firstIndex(where: { $0.dateLocal == day }), days.indices.contains(index + step) else { return nil }
        return days[index + step].dateLocal
    }

    /// 空の日を「ありません」と言ってよいか（予定が削られている時の決まり：§4-3 の Watch の項）
    func canSayEmpty(_ day: String) -> Bool {
        guard content.value.trimmed.events else { return true }
        guard let made = TabirateTime().parse(content.value.generatedAt) else { return false }
        let filled = Set(keys.values)
        let later: Bool = filled.contains { $0 > day }
        let earlier: Bool = filled.contains { $0 < day }
        return later && (earlier || day > TabirateTime.localDate(made, in: .current))
    }
}

struct WatchEventsPage: View {
    let content: TabirateVisible<TabirateWatchContext>
    let status: WatchStatus
    let strings: TabirateStrings
    @Binding var day: String?

    private let palette = TabiratePalette.watch

    init(content: TabirateVisible<TabirateWatchContext>, status: WatchStatus, strings: TabirateStrings, day: Binding<String?>) {
        self.content = content
        self.status = status
        self.strings = strings
        _day = day
    }

    var body: some View {
        let schedule = WatchSchedule(content)
        WatchPageFrame(title: content.value.labels["watch.schedule"] ?? "", status: status, strings: strings) {
            EmptyView()
        } content: {
            if let shown = schedule.shownDay(day) {
                switcher(schedule, shown)
                let events = schedule.events(on: shown)
                if events.isEmpty {
                    WatchMessage(text: strings.text(schedule.canSayEmpty(shown) ? .scheduleEmpty : .expired))
                }
                ForEach(events, id: \.id) { event in
                    NavigationLink(value: WatchDetail.event(event.id)) { row(event) }.buttonStyle(.plain)
                }
            } else {
                WatchMessage(text: strings.text(content.value.trimmed.events ? .expired : .scheduleEmpty))
            }
        }
    }

    /// ◀ 日付 ▶。日付を押すと一覧
    private func switcher(_ schedule: WatchSchedule, _ shown: String) -> some View {
        HStack(spacing: TabirateMetrics.tightGap) {
            arrow("chevron.left", schedule.neighbor(of: shown, by: -1))
            NavigationLink(value: WatchDetail.days) {
                Text(schedule.days.first { $0.dateLocal == shown }?.label ?? shown).tabirateFont(.watchBody)
                    .lineLimit(1).minimumScaleFactor(TabirateMetrics.minimumScale).frame(maxWidth: .infinity, minHeight: TabirateMetrics.watchRowMinimum)
            }
            .buttonStyle(.plain)
            arrow("chevron.right", schedule.neighbor(of: shown, by: 1))
        }
    }

    private func arrow(_ symbol: String, _ target: String?) -> some View {
        Button { day = target } label: {
            Image(systemName: symbol).tabirateFont(.watchBody).foregroundColor(target == nil ? palette.line : palette.accent)
                .frame(minWidth: TabirateMetrics.watchRowMinimum, minHeight: TabirateMetrics.watchRowMinimum)
        }
        .buttonStyle(.plain)
        .disabled(target == nil)
        .accessibilityLabel(Text(content.value.days.first { $0.dateLocal == target }?.label ?? ""))
    }

    private func row(_ event: TabirateWatchEvent) -> some View {
        WatchCell {
            if !event.timeText.isEmpty { Text(event.timeText).tabirateFont(.watchTime).foregroundColor(palette.muted) }
            Text(event.title).tabirateFont(.watchRow).lineLimit(2).privacySensitive()
        }
    }
}

struct WatchDayList: View {
    let content: TabirateVisible<TabirateWatchContext>
    let status: WatchStatus
    let strings: TabirateStrings
    let choose: (String) -> Void

    var body: some View {
        let schedule = WatchSchedule(content)
        WatchPageFrame(title: content.value.labels["watch.schedule"] ?? "", status: status, strings: strings, footer: false) {
            EmptyView()
        } content: {
            ForEach(schedule.days, id: \.dateLocal) { day in
                Button { choose(day.dateLocal) } label: {
                    WatchCell {
                        Text(day.label).tabirateFont(.watchRow)
                            .foregroundColor(day.dateLocal == schedule.today ? TabiratePalette.watch.accent : TabiratePalette.watch.text)
                    }
                }
                .buttonStyle(.plain)
            }
        }
    }
}

struct WatchEventDetail: View {
    let eventId: String
    let content: TabirateVisible<TabirateWatchContext>
    let status: WatchStatus
    let strings: TabirateStrings

    private let palette = TabiratePalette.watch

    init(eventId: String, content: TabirateVisible<TabirateWatchContext>, status: WatchStatus, strings: TabirateStrings) {
        self.eventId = eventId
        self.content = content
        self.status = status
        self.strings = strings
    }

    var body: some View {
        WatchPageFrame(title: content.value.labels["watch.schedule"] ?? "", status: status, strings: strings) {
            EmptyView()
        } content: {
            if let event = content.value.events.first(where: { $0.id == eventId }) {
                WatchCell {
                    Text(event.title).tabirateFont(.watchBody).privacySensitive()
                    if !event.timeText.isEmpty { Text(event.timeText).tabirateFont(.watchTime).foregroundColor(palette.muted) }
                    if event.tz != TimeZone.current.identifier {
                        Text(strings.text(.timeZoneNote, ["tz": event.tz])).tabirateFont(.watchTime).foregroundColor(palette.muted)
                    }
                }
                if let place = event.placeName { field(strings.text(.fieldPlace), place) }
                if !event.memo.isEmpty { field(strings.text(.fieldMemo), event.memo) }
                let reminders = content.value.reminders.filter { event.reminderIds.contains($0.id) }
                if !reminders.isEmpty {
                    WatchCell {
                        Text(content.value.labels["watch.reminders"] ?? "").tabirateFont(.watchSub).foregroundColor(palette.faint)
                        ForEach(reminders, id: \.id) { reminder in
                            Text([reminder.timeText, reminder.title].compactMap { $0 }.joined(separator: " ")).tabirateFont(.watchTime).privacySensitive()
                        }
                    }
                }
            } else {
                // 開いている間に、iPhone で消された
                WatchMessage(text: strings.text(.scheduleEmpty))
            }
        }
    }

    private func field(_ name: String, _ value: String) -> some View {
        WatchCell {
            Text(name).tabirateFont(.watchSub).foregroundColor(palette.faint)
            Text(value).tabirateFont(.watchTime).privacySensitive()
        }
    }
}
