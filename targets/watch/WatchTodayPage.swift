// ページ 1「今日」（pp12-16 §5-1）。日付は、着けている場所（端末の時刻帯）の今日（Human 決定 23）。未コンパイル。

import SwiftUI

struct WatchTodayPage: View {
    let content: TabirateVisible<TabirateWatchContext>
    let status: WatchStatus
    let strings: TabirateStrings

    private let palette = TabiratePalette.watch
    private var labels: [String: String] { content.value.labels }

    init(content: TabirateVisible<TabirateWatchContext>, status: WatchStatus, strings: TabirateStrings) {
        self.content = content
        self.status = status
        self.strings = strings
    }

    var body: some View {
        WatchPageFrame(title: labels["watch.today"] ?? "", status: status, strings: strings, footer: false) {
            Text(strings.day(content.now, in: .current)).tabirateFont(.watchSub).foregroundColor(palette.faint)
        } content: {
            WatchCell { next }
            WatchCell {
                Text(labels["watch.reminders"] ?? "").tabirateFont(.watchSub).foregroundColor(palette.faint)
                switch TabirateDisplay.todayReminders(content, zone: .current) {
                case .listed(let reminders):
                    let open: Int = reminders.filter { !$0.done }.count
                    Text(String(open)).tabirateFont(.watchBody)
                case .outdated: Text(strings.text(.expired)).tabirateFont(.watchTime).foregroundColor(palette.muted)
                }
            }
            if let totals = content.value.totals {
                WatchCell {
                    count(labels["watch.packing"], totals.packing.unchecked)
                    count(labels["watch.shopping"], totals.shopping.unchecked)
                }
            }
        }
    }

    private func count(_ name: String?, _ value: Int) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(name ?? "").tabirateFont(.watchSub).foregroundColor(palette.faint).lineLimit(1)
            Text(strings.count(.uncheckedCount, value)).tabirateFont(.watchBody)
        }
    }

    @ViewBuilder private var next: some View {
        Text(labels["watch.schedule"] ?? "").tabirateFont(.watchSub).foregroundColor(palette.faint)
        switch TabirateDisplay.nextEvent(content) {
        case .outdated:
            Text(strings.text(.expired)).tabirateFont(.watchBody)
        case .listed(let events):
            if let event = events.first {
                Text(event.title).tabirateFont(.watchBody).lineLimit(2).privacySensitive()
                if let time = TabirateDisplay.nextTime(event, now: content.now, zone: .current) {
                    Text(strings.clock(time)).tabirateFont(.watchTime).foregroundColor(palette.muted)
                    if time.showsRemaining {
                        HStack(spacing: TabirateMetrics.tightGap) {
                            Image(systemName: "timer")
                            Text(time.start, style: .relative)
                        }
                        .tabirateFont(.watchTime).foregroundColor(palette.muted)
                    }
                }
                if let place = event.placeName {
                    Text(place).tabirateFont(.watchTime).foregroundColor(palette.muted).lineLimit(2).privacySensitive()
                }
            } else {
                Text(labels["empty.events"] ?? "").tabirateFont(.watchBody)
            }
        }
    }
}
