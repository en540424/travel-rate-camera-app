// C 今日の確認（pp12-16 §4-1・§4-3）：次の予定・今日の予定・未完了のリマインダー・持ち物の件数。未コンパイル。

import SwiftUI
import WidgetKit

struct TodayWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: WidgetKinds.today, provider: FixedProvider()) { TodayView(entry: $0) }
            .configurationDisplayName(LocalizedStringKey(TabirateStringKey.todayTitle.rawValue))
            .supportedFamilies(TodayView.families)
            .contentMarginsDisabled()
    }
}

struct TodayView: View {
    static let families: [WidgetFamily] = [.systemSmall, .systemMedium, .systemLarge, .accessoryRectangular, .accessoryInline]
    private static let mediumReminders = 3
    private static let largeReminders = 4
    private static let largeEvents = 6

    let entry: WidgetEntry
    @Environment(\.widgetFamily) private var family

    var body: some View {
        if let content = entry.content {
            let next = TabirateDisplay.nextEvent(content)
            switch family {
            case .accessoryInline: inline(content, next).widgetURL(entry.url(.schedule))
            case .accessoryRectangular: rectangular(content, next).widgetURL(entry.url(.schedule))
            case .systemMedium: medium(content, next)
            case .systemLarge: large(content)
            default: small(content, next).widgetURL(url(of: next))
            }
        } else {
            locked.widgetURL(entry.noticeURL(.schedule))
        }
    }

    // MARK: - 中身を出せない時

    @ViewBuilder private var locked: some View {
        switch family {
        case .accessoryInline:
            AccessoryFrame(entry: entry) { Label(entry.notice ?? "", systemImage: "lock") }
        case .accessoryRectangular:
            AccessoryFrame(entry: entry) {
                Label(entry.notice ?? "", systemImage: "lock").tabirateFont(.button).minimumScaleFactor(TabirateMetrics.minimumScale)
            }
        default:
            WidgetFrame(entry: entry) { palette in
                VStack(alignment: .leading, spacing: TabirateMetrics.blockGap) {
                    heading(palette)
                    WidgetNotice(text: entry.notice ?? "", palette: palette)
                }
            }
        }
    }

    // MARK: - ロック画面（件数と時刻だけ。題名を渡さない）

    private func time(_ next: TabirateDayList<TabirateEvent>, _ content: TabirateVisible<TabirateWidgetSnapshot>) -> TabirateNextTime? {
        guard case .listed(let events) = next, let event = events.first else { return nil }
        return TabirateDisplay.nextTime(event, now: content.now, zone: content.value.today.flatMap { TimeZone(identifier: $0.tz) })
    }

    private func inline(_ content: TabirateVisible<TabirateWidgetSnapshot>, _ next: TabirateDayList<TabirateEvent>) -> some View {
        let clock: String = time(next, content).map { entry.strings.clock($0) } ?? "–"
        return AccessoryFrame(entry: entry) { Label(clock, systemImage: "clock") }
    }

    private func rectangular(_ content: TabirateVisible<TabirateWidgetSnapshot>, _ next: TabirateDayList<TabirateEvent>) -> some View {
        AccessoryFrame(entry: entry) {
            VStack(alignment: .leading, spacing: TabirateMetrics.tightGap) {
                Text(content.value.labels["today.next"] ?? "").tabirateFont(.sub).lineLimit(1)
                if let found = time(next, content) {
                    HStack(spacing: TabirateMetrics.gap) {
                        Text(entry.strings.clock(found))
                        if found.showsRemaining { Text(found.start, style: .relative) }
                    }
                    .tabirateFont(.accessoryValue).lineLimit(1).minimumScaleFactor(TabirateMetrics.minimumScale)
                } else {
                    Text(emptyText(next, content)).tabirateFont(.button).lineLimit(2).minimumScaleFactor(TabirateMetrics.minimumScale)
                }
                if case .listed(let reminders) = TabirateDisplay.todayReminders(content) {
                    let open: Int = reminders.filter { !$0.done }.count
                    Label(String(open), systemImage: "bell").tabirateFont(.time).lineLimit(1)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    // MARK: - ホーム画面

    private func small(_ content: TabirateVisible<TabirateWidgetSnapshot>, _ next: TabirateDayList<TabirateEvent>) -> some View {
        WidgetFrame(entry: entry) { palette in
            VStack(alignment: .leading, spacing: TabirateMetrics.rowGap) {
                heading(palette)
                if isEmpty(content) { emptyDay(content, palette) } else { nextBlock(content, next, palette) }
                partial(content, palette)
            }
        }
    }

    private func medium(_ content: TabirateVisible<TabirateWidgetSnapshot>, _ next: TabirateDayList<TabirateEvent>) -> some View {
        WidgetFrame(entry: entry) { palette in
            VStack(alignment: .leading, spacing: TabirateMetrics.rowGap) {
                heading(palette)
                HStack(alignment: .top, spacing: TabirateMetrics.columnGap) {
                    OptionalLink(url: url(of: next)) {
                        VStack(alignment: .leading, spacing: TabirateMetrics.rowGap) {
                            if isEmpty(content) { emptyDay(content, palette) } else { nextBlock(content, next, palette) }
                        }
                        .frame(maxWidth: .infinity, alignment: .topLeading)
                    }
                    Rectangle().fill(palette.line).frame(width: TabirateMetrics.hairline)
                    OptionalLink(url: entry.url(.reminders)) {
                        reminders(content, limit: Self.mediumReminders, palette).frame(maxWidth: .infinity, alignment: .topLeading)
                    }
                }
                partial(content, palette)
            }
        }
    }

    private func large(_ content: TabirateVisible<TabirateWidgetSnapshot>) -> some View {
        WidgetFrame(entry: entry) { palette in
            VStack(alignment: .leading, spacing: TabirateMetrics.blockGap) {
                heading(palette)
                events(content, palette)
                OptionalLink(url: entry.url(.reminders)) { reminders(content, limit: Self.largeReminders, palette) }
                Rectangle().fill(palette.line).frame(height: TabirateMetrics.hairline)
                OptionalLink(url: entry.url(.packing)) {
                    HStack(spacing: TabirateMetrics.gap) {
                        Text(entry.strings.text(.tripPrep)).tabirateFont(.title).lineLimit(1)
                        Spacer(minLength: 0)
                        Image(systemName: "bag").tabirateFont(.iconSmall).foregroundColor(palette.accent)
                        Text(entry.strings.count(.uncheckedCount, content.value.packing.unchecked)).tabirateFont(.time).foregroundColor(palette.muted).lineLimit(1)
                    }
                }
                partial(content, palette)
            }
        }
    }

    // MARK: - 部品

    private func heading(_ palette: TabiratePalette) -> some View {
        WidgetHeading(symbol: "calendar", title: entry.strings.text(.todayTitle), palette: palette)
    }

    private func partial(_ content: TabirateVisible<TabirateWidgetSnapshot>, _ palette: TabiratePalette) -> some View {
        let trimmed = content.value.trimmed
        return WidgetPartial(text: trimmed.events || trimmed.reminders ? content.value.labels["trimmed.partial"] : nil, palette: palette)
    }

    /// 旅行が無いか、予定が 1 件も無い（削られた物も無い）時は「追加」を出す
    private func isEmpty(_ content: TabirateVisible<TabirateWidgetSnapshot>) -> Bool {
        content.value.events.isEmpty && !content.value.trimmed.events && !content.value.trimmed.upcoming
    }

    private func emptyDay(_ content: TabirateVisible<TabirateWidgetSnapshot>, _ palette: TabiratePalette) -> some View {
        WidgetEmpty(text: content.value.labels["empty.events"] ?? "", add: entry.strings.text(.add), palette: palette)
    }

    /// 1 件も出せない時の文。射影にそろっていない時は「ありません」と言わない
    private func emptyText(_ list: TabirateDayList<TabirateEvent>, _ content: TabirateVisible<TabirateWidgetSnapshot>) -> String {
        list == .outdated ? entry.strings.text(.expired) : (content.value.labels["empty.events"] ?? "")
    }

    private func url(of next: TabirateDayList<TabirateEvent>) -> URL? {
        guard case .listed(let events) = next, let event = events.first, let url = URL(string: event.link) else { return entry.url(.schedule) }
        return url
    }

    @ViewBuilder private func nextBlock(_ content: TabirateVisible<TabirateWidgetSnapshot>, _ next: TabirateDayList<TabirateEvent>, _ palette: TabiratePalette) -> some View {
        Text(content.value.labels["today.next"] ?? "").tabirateFont(.sub).foregroundColor(palette.muted).lineLimit(1)
        if case .listed(let events) = next, let event = events.first, let found = time(next, content) {
            if let clock = entry.strings.time(of: found) {
                if let day = entry.strings.day(of: found) { Text(day).tabirateFont(.sub).foregroundColor(palette.accent).lineLimit(1) }
                Text(clock).tabirateFont(.big).lineLimit(1).minimumScaleFactor(TabirateMetrics.minimumScale / 2)
            } else {
                // 今日でない予定は日付だけ
                Text(entry.strings.day(of: found) ?? "").tabirateFont(.big).lineLimit(1).minimumScaleFactor(TabirateMetrics.minimumScale / 2)
            }
            Text(event.title).tabirateFont(.title).lineLimit(2).privacySensitive()
            if found.showsRemaining {
                HStack(spacing: TabirateMetrics.tightGap) {
                    Image(systemName: "timer")
                    Text(found.start, style: .relative)
                }
                .tabirateFont(.sub).foregroundColor(palette.muted).lineLimit(1).minimumScaleFactor(TabirateMetrics.minimumScale)
            }
        } else {
            Text(emptyText(next, content)).tabirateFont(.title).minimumScaleFactor(TabirateMetrics.minimumScale)
        }
    }

    @ViewBuilder private func events(_ content: TabirateVisible<TabirateWidgetSnapshot>, _ palette: TabiratePalette) -> some View {
        let today = TabirateDisplay.todayEvents(content)
        if case .listed(let events) = today, !events.isEmpty {
            VStack(alignment: .leading, spacing: TabirateMetrics.rowGap) {
                ForEach(events.prefix(Self.largeEvents), id: \.id) { event in
                    OptionalLink(url: URL(string: event.link) ?? entry.url(.schedule)) {
                        HStack(spacing: TabirateMetrics.gap) {
                            Text(entry.strings.eventTime(event)).tabirateFont(.time).foregroundColor(palette.muted).lineLimit(1)
                            Text(event.title).tabirateFont(.row).lineLimit(1).privacySensitive()
                        }
                    }
                }
                if events.count > Self.largeEvents {
                    Text(entry.strings.count(.showMore, events.count - Self.largeEvents)).tabirateFont(.time).foregroundColor(palette.muted).lineLimit(1)
                }
            }
        } else if isEmpty(content) {
            OptionalLink(url: entry.url(.schedule)) { emptyDay(content, palette) }
        } else {
            Text(emptyText(today, content)).tabirateFont(.title).minimumScaleFactor(TabirateMetrics.minimumScale)
        }
    }

    @ViewBuilder private func reminders(_ content: TabirateVisible<TabirateWidgetSnapshot>, limit: Int, _ palette: TabiratePalette) -> some View {
        VStack(alignment: .leading, spacing: TabirateMetrics.rowGap) {
            Image(systemName: "bell").tabirateFont(.iconSmall).foregroundColor(palette.accent)
            switch TabirateDisplay.todayReminders(content) {
            case .outdated:
                Text(entry.strings.text(.expired)).tabirateFont(.sub).foregroundColor(palette.muted)
            case .listed(let all):
                let open = all.filter { !$0.done }
                if all.isEmpty {
                    Text(content.value.labels["empty.reminders"] ?? "").tabirateFont(.sub).foregroundColor(palette.muted)
                } else if open.isEmpty {
                    Image(systemName: "checkmark.circle").tabirateFont(.iconSmall).foregroundColor(palette.muted)
                } else {
                    ForEach(open.prefix(limit), id: \.id) { reminder in
                        HStack(spacing: TabirateMetrics.gap) {
                            Text(reminder.title).tabirateFont(.row).lineLimit(1).privacySensitive()
                            Spacer(minLength: 0)
                            Text(reminder.timeText ?? "").tabirateFont(.time).foregroundColor(palette.muted).lineLimit(1)
                        }
                    }
                }
            }
        }
    }
}
