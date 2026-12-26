// ページ 3〜5：リマインダー・持ち物・買い物（pp12-16 §5-1・§5-2）。押すと印だけが変わる。作る・消す・題名を変える操作は無い。未コンパイル。

import SwiftUI

struct WatchRemindersPage: View {
    let content: TabirateVisible<TabirateWatchContext>
    let status: WatchStatus
    let strings: TabirateStrings
    let toggle: (TabirateReminder) -> Void

    var body: some View {
        let reminders = content.value.reminders
        WatchPageFrame(title: content.value.labels["watch.reminders"] ?? "", status: status, strings: strings) {
            EmptyView()
        } content: {
            if reminders.isEmpty {
                let whole = TabirateDisplay.isEmptyList(total: content.value.totals?.reminders ?? 0, trimmed: content.value.trimmed.reminders)
                WatchMessage(text: whole ? content.value.labels["empty.reminders"] ?? "" : strings.text(.expired))
            }
            ForEach(reminders, id: \.id) { reminder in
                WatchCheckRow(title: reminder.title, time: time(reminder), on: reminder.done, markTrailing: true) { toggle(reminder) }
            }
        }
    }

    /// 今日でない時は日付も付ける
    private func time(_ reminder: TabirateReminder) -> String? {
        guard let fire = TabirateTime().parse(reminder.fireAt), !Calendar.current.isDate(fire, inSameDayAs: content.now) else { return reminder.timeText }
        return [strings.day(fire, in: .current), reminder.timeText].compactMap { $0 }.joined(separator: " ")
    }
}

/// 持ち物の区切り
enum WatchPhase: String, CaseIterable {
    case beforeDeparture = "before_departure"
    case beforeReturn = "before_return"
    case all

    var name: TabirateStringKey {
        switch self {
        case .beforeDeparture: return .phaseBeforeDeparture
        case .beforeReturn: return .phaseBeforeReturn
        case .all: return .filterAll
        }
    }
}

struct WatchPackingPage: View {
    let content: TabirateVisible<TabirateWatchContext>
    let status: WatchStatus
    let strings: TabirateStrings
    let toggle: (TabirateListItem) -> Void
    @State private var phase: WatchPhase = .beforeDeparture

    init(content: TabirateVisible<TabirateWatchContext>, status: WatchStatus, strings: TabirateStrings, toggle: @escaping (TabirateListItem) -> Void) {
        self.content = content
        self.status = status
        self.strings = strings
        self.toggle = toggle
    }

    var body: some View {
        WatchListPage(
            title: content.value.labels["watch.packing"] ?? "", unchecked: content.value.totals?.packing.unchecked, trimmed: content.value.trimmed.packing,
            emptyText: content.value.labels["empty.packing"] ?? "", items: content.value.packing.filter { phase == .all || $0.phase == phase.rawValue },
            status: status, strings: strings, toggle: toggle) {
            WatchSegments(options: WatchPhase.allCases.map { (value: $0, name: strings.text($0.name)) }, selection: $phase)
        }
    }
}

struct WatchShoppingPage: View {
    let content: TabirateVisible<TabirateWatchContext>
    let status: WatchStatus
    let strings: TabirateStrings
    let toggle: (TabirateListItem) -> Void
    @State private var scope: TabirateShoppingScope = .trip

    init(content: TabirateVisible<TabirateWatchContext>, status: WatchStatus, strings: TabirateStrings, toggle: @escaping (TabirateListItem) -> Void) {
        self.content = content
        self.status = status
        self.strings = strings
        self.toggle = toggle
    }

    var body: some View {
        WatchListPage(
            title: content.value.labels["watch.shopping"] ?? "", unchecked: content.value.totals?.shopping.unchecked, trimmed: content.value.trimmed.shopping,
            emptyText: content.value.labels["empty.shopping"] ?? "", items: content.value.shopping.filter { (scope == .daily) == ($0.tripId == nil) },
            status: status, strings: strings, toggle: toggle) {
            WatchSegments(options: [(value: TabirateShoppingScope.trip, name: strings.text(.scopeTrip)), (value: .daily, name: strings.text(.scopeDaily))], selection: $scope)
        }
    }
}

/// 持ち物・買い物の共通の形：未チェックを上に
private struct WatchListPage<Segments: View>: View {
    let title: String
    let unchecked: Int?
    let trimmed: Bool
    let emptyText: String
    let items: [TabirateListItem]
    let status: WatchStatus
    let strings: TabirateStrings
    let toggle: (TabirateListItem) -> Void
    @ViewBuilder let segments: () -> Segments

    var body: some View {
        WatchPageFrame(title: title, status: status, strings: strings) {
            if let unchecked {
                Text(strings.count(.uncheckedCount, unchecked)).tabirateFont(.watchSub).foregroundColor(TabiratePalette.watch.faint).lineLimit(1)
            }
        } content: {
            segments()
            if items.isEmpty { WatchMessage(text: trimmed ? strings.text(.expired) : emptyText) }
            ForEach(items.filter { !$0.checked } + items.filter { $0.checked }, id: \.id) { item in
                WatchCheckRow(title: item.title, on: item.checked) { toggle(item) }
            }
        }
    }
}
