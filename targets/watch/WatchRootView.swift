// 縦の 5 ページ（pp12-16 §5-1）：今日・予定・リマインダー・持ち物・買い物。中身を出せない時は、全ページの代わりに案内 1 枚。未コンパイル。

import SwiftUI

/// 予定のページから開く先
enum WatchDetail: Hashable {
    case event(String)
    case days
}

struct WatchRootView: View {
    @ObservedObject var model: WatchModel
    @State private var page: TabirateWatchPage = .today
    @State private var path: [WatchDetail] = []
    /// 予定のページで選んだ日（nil は最初に開く日）
    @State private var day: String?
    private static let minute: TimeInterval = 60

    var body: some View {
        // 時刻で変わる物（次の予定・期限）を、分ごとに見直す
        TimelineView(.periodic(from: .now, by: Self.minute)) { timeline in
            if let content = model.content(at: timeline.date) {
                pages(content)
            } else {
                WatchLocked(text: model.notice(at: timeline.date))
            }
        }
        .environment(\.locale, model.strings.locale)
        .onOpenURL { url in
            guard let target = TabirateWatchPage.from(url) else { return }
            path = []
            page = target
        }
    }

    private func pages(_ content: TabirateVisible<TabirateWatchContext>) -> some View {
        NavigationStack(path: $path) {
            TabView(selection: $page) {
                WatchTodayPage(content: content, status: status(content), strings: model.strings).tag(TabirateWatchPage.today)
                WatchEventsPage(content: content, status: status(content), strings: model.strings, day: $day).tag(TabirateWatchPage.events)
                WatchRemindersPage(content: content, status: status(content), strings: model.strings) { model.toggle($0) }.tag(TabirateWatchPage.reminders)
                WatchPackingPage(content: content, status: status(content), strings: model.strings) { model.toggle($0) }.tag(TabirateWatchPage.packing)
                WatchShoppingPage(content: content, status: status(content), strings: model.strings) { model.toggle($0) }.tag(TabirateWatchPage.shopping)
            }
            .tabViewStyle(.verticalPage)
            .navigationDestination(for: WatchDetail.self) { detail in
                switch detail {
                case .event(let id): WatchEventDetail(eventId: id, content: content, status: status(content), strings: model.strings)
                case .days: WatchDayList(content: content, status: status(content), strings: model.strings) { chosen in
                    day = chosen
                    path = []
                }
                }
            }
        }
    }

    private func status(_ content: TabirateVisible<TabirateWatchContext>) -> WatchStatus {
        WatchStatus(lastSync: model.isReachable ? nil : TabirateTime().parse(content.value.generatedAt), partial: content.value.labels["trimmed.partial"])
    }
}

struct WatchLocked: View {
    let text: String

    var body: some View {
        VStack(spacing: TabirateMetrics.blockGap) {
            Image(systemName: "lock").tabirateFont(.watchIcon).foregroundColor(TabiratePalette.watch.warning)
            Text(text).tabirateFont(.watchBody).multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}
