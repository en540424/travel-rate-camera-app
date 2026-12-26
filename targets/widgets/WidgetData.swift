// 射影を読んで entry を作る（pp12-16 §4-3・§4-4）。中身は `TabirateVisible` を通した物だけ。未コンパイル。

import SwiftUI
import WidgetKit

enum WidgetStore {
    /// expo-target.config.js の `bundleIdentifier` と同じ
    static func open() -> TabirateStore? { TabirateStore(suffix: ".widgets") }
}

struct WidgetEntry: TimelineEntry {
    let date: Date
    /// 中身。出せない時は nil（その時は `notice` を出す）
    let content: TabirateVisible<TabirateWidgetSnapshot>?
    let notice: String?
    let state: TabirateDisplayState
    /// まだアプリが反映していない操作の対象（押した直後の印を、外せるように残す）
    let pendingIds: Set<String>
    let links: [String: String]?
    let scheme: String
    let strings: TabirateStrings

    // 設定（iOS 17 より前は、この値のまま）
    var destination: QuickDestination = .camera
    var list: ListChoice = .both
    var scope: ScopeChoice = .all

    func url(_ route: TabirateRoute) -> URL? { TabirateLinks.url(route, links: links, scheme: scheme) }

    /// 中身を出せない時に、押した先（§4-4）。nil はアプリを開くだけ
    func noticeURL(_ own: TabirateRoute) -> URL? {
        switch state {
        case .upsell: return url(.plans)
        case .readOnly: return url(own)
        case .noSnapshot, .newerVersion, .expired, .hidden, .full: return nil
        }
    }
}

struct WidgetSource {
    let read: TabirateRead<TabirateWidgetSnapshot>
    let pending: [TabirateWatchOp]
    let scheme: String

    private static let retries = 3
    private static let retryNanoseconds: UInt64 = 200_000_000

    /// アプリがファイルを置き換える間は、本体が一瞬無くなる（§3-8）。少し待って読み直し、それでも無ければ中身を出さない
    static func load() async -> WidgetSource {
        guard let store = WidgetStore.open() else { return WidgetSource(read: .missing, pending: [], scheme: "travelratecameraapp") }
        var data = store.read(TabirateFiles.widgetSnapshot)
        for _ in 0..<retries where data == nil {
            try? await Task.sleep(nanoseconds: retryNanoseconds)
            data = store.read(TabirateFiles.widgetSnapshot)
        }
        return WidgetSource(read: TabirateReader.read(data), pending: store.pendingOps(), scheme: store.scheme)
    }

    static let placeholder = WidgetSource(read: .missing, pending: [], scheme: "travelratecameraapp")

    /// 出してよいかは、entry ごとに、その entry の時刻で決める
    func entry(at date: Date) -> WidgetEntry {
        let strings = TabirateStrings(language: read.language)
        let content = TabirateDisplay.visible(read, now: date).map { TabirateOps.overlay($0, pending: pending) }
        return WidgetEntry(
            date: date, content: content, notice: TabirateNotice.text(read, now: date, strings: strings),
            state: TabirateDisplay.state(read, now: date), pendingIds: Set(pending.map { $0.targetId }),
            links: read.links, scheme: scheme, strings: strings)
    }

    /// 時刻で変わる分を、1 回の timeline に並べる。中身を出せない時は、アプリが読み直しを頼むまで作り直さない（ファイルが読めない時だけ、後で読み直す）
    func timeline(_ configure: (WidgetEntry) -> WidgetEntry = { $0 }) -> Timeline<WidgetEntry> {
        let now = Date()
        let dates = TabirateDisplay.timelineDates(read, now: now)
        let entries = dates.map { configure(entry(at: $0)) }
        guard entries.first?.content != nil, let last = dates.last else {
            let unread = TabirateDisplay.state(read, now: now) == .noSnapshot
            return Timeline(entries: entries, policy: unread ? .after(now.addingTimeInterval(TabirateDisplay.missingRetry)) : .never)
        }
        return Timeline(entries: entries, policy: .after(last))
    }
}

/// 設定の無いウィジェットの提供役
struct FixedProvider: TimelineProvider {
    func placeholder(in context: Context) -> WidgetEntry { WidgetSource.placeholder.entry(at: Date()) }

    func getSnapshot(in context: Context, completion: @escaping (WidgetEntry) -> Void) {
        Task { completion(await WidgetSource.load().entry(at: Date())) }
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<WidgetEntry>) -> Void) {
        Task { completion(await WidgetSource.load().timeline()) }
    }
}
