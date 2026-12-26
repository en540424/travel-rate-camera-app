// B マイリスト（pp12-16 §4-1）：持ち物・買い物の未チェックの物。iOS 17 以上は、印を押すとチェックを付けられる。未コンパイル。

import AppIntents
import SwiftUI
import WidgetKit

struct MyListFixed: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: WidgetKinds.myList, provider: FixedProvider()) { MyListView(entry: $0) }
            .configurationDisplayName(LocalizedStringKey(TabirateStringKey.listsTitle.rawValue))
            .supportedFamilies(MyListView.families)
            .contentMarginsDisabled()
    }
}

@available(iOS 17.0, *)
struct MyListConfigurable: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: WidgetKinds.myList, intent: MyListIntent.self, provider: provider) { MyListView(entry: $0) }
            .configurationDisplayName(LocalizedStringKey(TabirateStringKey.listsTitle.rawValue))
            .supportedFamilies(MyListView.families)
            .contentMarginsDisabled()
    }

    private var provider: ConfigurableProvider<MyListIntent> {
        ConfigurableProvider { configuration, entry in
            var next = entry
            next.list = configuration.list
            next.scope = configuration.scope
            return next
        }
    }
}

/// 選んだリストの、出す分
struct MyListContent {
    struct Row: Identifiable {
        let item: TabirateListItem
        let route: TabirateRoute
        var id: String { item.id }
    }

    let rows: [Row]
    /// 未チェックの件数。射影に全部は載っていなくて分からない時は nil（違う数を出さない）
    let unchecked: Int?
    let isEmpty: Bool
    let partial: Bool

    /// 行は、未チェックの物と、押したばかりでまだアプリが反映していない物（押し間違いを戻せるように残す）
    init(_ content: TabirateVisible<TabirateWidgetSnapshot>, list: ListChoice, scope: ScopeChoice, pendingIds: Set<String>) {
        let snapshot = content.value
        var rows: [Row] = []
        var counts: [Int?] = []
        var empty = true
        var partial = false
        func add(_ source: TabirateList, _ items: [TabirateListItem], whole: Bool, trimmed: Bool, route: TabirateRoute) {
            rows += items.filter { !$0.checked || pendingIds.contains($0.id) }.map { Row(item: $0, route: route) }
            let complete = !trimmed && source.items.count >= source.total
            let shownUnchecked: Int = items.filter { !$0.checked }.count
            let known: Int? = complete ? shownUnchecked : nil
            counts.append(whole ? source.unchecked : known)
            let none: Bool = whole ? TabirateDisplay.isEmptyList(total: source.total, trimmed: trimmed) : (complete && items.isEmpty)
            if !none { empty = false }
            if trimmed { partial = true }
        }
        if list != .shopping {
            add(snapshot.packing, snapshot.packing.items, whole: true, trimmed: snapshot.trimmed.packing, route: .packing)
        }
        if list != .packing {
            let daily = scope == .daily
            let items = scope == .all ? snapshot.shopping.items : snapshot.shopping.items.filter { ($0.tripId == nil) == daily }
            add(snapshot.shopping, items, whole: scope == .all, trimmed: snapshot.trimmed.shopping, route: .shopping)
        }
        self.rows = rows
        let all: [Int] = counts.compactMap { $0 }
        let sum: Int = all.reduce(0, +)
        unchecked = all.count == counts.count ? sum : nil
        isEmpty = empty
        self.partial = partial
    }
}

struct MyListView: View {
    static let families: [WidgetFamily] = [.systemSmall, .systemMedium, .systemLarge, .accessoryCircular]
    private static let smallRows = 3
    private static let mediumRows = 5
    private static let largeRows = 10

    let entry: WidgetEntry
    @Environment(\.widgetFamily) private var family

    private var ownRoute: TabirateRoute { entry.list == .shopping ? .shopping : .packing }

    private var ownURL: URL? {
        guard entry.list == .shopping, entry.scope != .all else { return entry.url(ownRoute) }
        return TabirateLinks.shopping(entry.scope == .trip ? .trip : .daily, links: entry.links, scheme: entry.scheme)
    }

    private var title: TabirateStringKey {
        switch entry.list {
        case .both: return .listsTitle
        case .packing: return .packingTitle
        case .shopping: return .shoppingTitle
        }
    }

    private var symbol: String {
        switch entry.list {
        case .both: return "checklist"
        case .packing: return "bag"
        case .shopping: return "cart"
        }
    }

    var body: some View {
        if let content = entry.content {
            let list = MyListContent(content, list: entry.list, scope: entry.scope, pendingIds: entry.pendingIds)
            if family == .accessoryCircular {
                circular(list.unchecked).widgetURL(ownURL)
            } else {
                home(list, labels: content.value.labels).widgetURL(ownURL)
            }
        } else if family == .accessoryCircular {
            AccessoryFrame(entry: entry) {
                ZStack {
                    AccessoryWidgetBackground()
                    Image(systemName: "lock").tabirateFont(.accessoryIcon)
                }
                .accessibilityLabel(Text(entry.notice ?? ""))
            }
            .widgetURL(entry.noticeURL(ownRoute))
        } else {
            WidgetFrame(entry: entry) { palette in
                VStack(alignment: .leading, spacing: TabirateMetrics.blockGap) {
                    WidgetHeading(symbol: symbol, title: entry.strings.text(title), palette: palette)
                    WidgetNotice(text: entry.notice ?? "", palette: palette)
                }
            }
            .widgetURL(entry.noticeURL(ownRoute))
        }
    }

    /// ロック画面：件数だけ（題名を出さない。Human 決定 26）
    private func circular(_ unchecked: Int?) -> some View {
        let number: String = unchecked.map { String($0) } ?? "–"
        return AccessoryFrame(entry: entry) {
            ZStack {
                AccessoryWidgetBackground()
                VStack(spacing: TabirateMetrics.tightGap) {
                    Image(systemName: symbol).tabirateFont(.iconSmall)
                    Text(number).tabirateFont(.accessoryValue).lineLimit(1).minimumScaleFactor(TabirateMetrics.minimumScale)
                }
            }
        }
    }

    private func home(_ list: MyListContent, labels: [String: String]) -> some View {
        let limit: Int = family == .systemLarge ? Self.largeRows : (family == .systemMedium ? Self.mediumRows : Self.smallRows)
        let shown = Array(list.rows.prefix(limit))
        let shownUnchecked: Int = shown.filter { !$0.item.checked }.count
        let rest: Int = (list.unchecked ?? 0) - shownUnchecked
        return WidgetFrame(entry: entry) { palette in
            VStack(alignment: .leading, spacing: TabirateMetrics.rowGap) {
                WidgetHeading(symbol: symbol, title: entry.strings.text(title), palette: palette)
                if list.isEmpty {
                    WidgetEmpty(text: labels[entry.list == .shopping ? "empty.shopping" : "empty.packing"] ?? "", add: entry.strings.text(.add), palette: palette)
                } else {
                    if let unchecked = list.unchecked {
                        Text(entry.strings.count(.uncheckedCount, unchecked)).tabirateFont(.sub).foregroundColor(palette.muted).lineLimit(1)
                    }
                    ForEach(shown) { row in
                        MyListRow(row: row, entry: entry, palette: palette, interactive: family != .systemSmall)
                    }
                    if family == .systemLarge, rest > 0 {
                        Text(entry.strings.count(.showMore, rest)).tabirateFont(.time).foregroundColor(palette.muted).lineLimit(1)
                    }
                    WidgetPartial(text: list.partial ? labels["trimmed.partial"] : nil, palette: palette)
                }
            }
        }
    }
}

private struct MyListRow: View {
    let row: MyListContent.Row
    let entry: WidgetEntry
    let palette: TabiratePalette
    /// 小さい大きさは、押せる所が全体で 1 つ
    let interactive: Bool

    var body: some View {
        HStack(spacing: TabirateMetrics.gap) {
            mark
            if interactive {
                OptionalLink(url: entry.url(row.route)) { title }
            } else {
                title
            }
        }
    }

    private var title: some View {
        Text(row.item.title).tabirateFont(.row).foregroundColor(row.item.checked ? palette.faint : palette.text)
            .strikethrough(row.item.checked).lineLimit(1).privacySensitive()
            .frame(maxWidth: .infinity, alignment: .leading)
    }

    @ViewBuilder private var mark: some View {
        let check = TabirateCheckMark(on: row.item.checked, size: TabirateMetrics.check, palette: palette)
        if #available(iOS 17.0, *) {
            if interactive {
                Button(intent: ToggleListItemIntent(itemId: row.item.id, checked: !row.item.checked)) {
                    check.padding(TabirateMetrics.checkTouch).contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(Text(row.item.title))
            } else {
                check
            }
        } else {
            check
        }
    }
}
