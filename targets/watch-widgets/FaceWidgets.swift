// 文字盤の 4 つの形と Smart Stack（pp12-16 §5-4）。件数と時刻を主にし、題名は大きい枠の次の予定 1 件だけ（Human 決定 26）。未コンパイル。

import AppIntents
import SwiftUI
import WidgetKit

/// 丸い枠：次の予定まで（輪）／未チェックの持ち物／今日の未完了のリマインダー
struct FaceCircular: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: "TabirateFaceCircular", intent: CircularIntent.self, provider: provider) { FaceCircularView(entry: $0) }
            .configurationDisplayName(LocalizedStringKey(TabirateStringKey.appName.rawValue))
            .supportedFamilies([.accessoryCircular])
    }

    private var provider: FaceProvider<CircularIntent> {
        FaceProvider(apply: { configuration, entry in
            var next = entry
            next.circular = configuration.choice
            return next
        }, options: CircularChoice.allCases.map { (intent: CircularIntent(choice: $0), name: $0.name) })
    }
}

/// 大きい枠・1 行・Smart Stack：次の予定／次のリマインダー
struct FaceNext: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: "TabirateFaceNext", intent: NextIntent.self, provider: provider) { FaceNextView(entry: $0) }
            .configurationDisplayName(LocalizedStringKey(TabirateStringKey.appName.rawValue))
            .supportedFamilies([.accessoryRectangular, .accessoryInline])
    }

    private var provider: FaceProvider<NextIntent> {
        FaceProvider(apply: { configuration, entry in
            var next = entry
            next.next = configuration.choice
            return next
        }, options: NextChoice.allCases.map { (intent: NextIntent(choice: $0), name: $0.name) })
    }
}

/// 角の枠：買い物の未購入数
struct FaceShopping: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "TabirateFaceShopping", provider: FaceFixedProvider()) { FaceShoppingView(entry: $0) }
            .configurationDisplayName(LocalizedStringKey(TabirateStringKey.shoppingTitle.rawValue))
            .supportedFamilies([.accessoryCorner])
    }
}

/// 背景は端末に任せる。行き先は Watch アプリのページ
private struct FaceFrame<Content: View>: View {
    let entry: FaceEntry
    let page: TabirateWatchPage
    @ViewBuilder let content: () -> Content

    var body: some View {
        content()
            .environment(\.locale, entry.strings.locale)
            .containerBackground(for: .widget) { Color.clear }
            .widgetURL(page.url)
    }
}

/// 中身を出せない時・数が分からない時の値
private let unknown = "–"

struct FaceCircularView: View {
    let entry: FaceEntry
    /// 輪が満ちている長さ（予定の前の 1 日）
    private static let ring: TimeInterval = 86400

    init(entry: FaceEntry) {
        self.entry = entry
    }

    var body: some View {
        FaceFrame(entry: entry, page: entry.circular.page) {
            if entry.content == nil {
                ZStack {
                    AccessoryWidgetBackground()
                    Image(systemName: "lock").tabirateFont(.faceValue)
                }
                .accessibilityLabel(Text(entry.notice ?? ""))
            } else {
                switch entry.circular {
                case .event: event
                case .packing: count("bag", entry.content?.value.totals?.packing.unchecked)
                case .reminders: count("bell", entry.openReminders)
                }
            }
        }
    }

    @ViewBuilder private var event: some View {
        if let next = entry.nextTime, next.showsRemaining {
            let ring: ClosedRange<Date> = next.start.addingTimeInterval(-Self.ring)...next.start
            ProgressView(timerInterval: ring, countsDown: true) {
                Image(systemName: "clock")
            } currentValueLabel: {
                Text(entry.strings.time(of: next) ?? "").tabirateFont(.faceValue).lineLimit(1).minimumScaleFactor(TabirateMetrics.minimumScale / 2)
            }
            .progressViewStyle(.circular)
        } else {
            value("calendar", entry.nextTime.map { entry.strings.clock($0) } ?? unknown)
        }
    }

    private func count(_ symbol: String, _ number: Int?) -> some View {
        value(symbol, number.map { String($0) } ?? unknown)
    }

    private func value(_ symbol: String, _ text: String) -> some View {
        ZStack {
            AccessoryWidgetBackground()
            VStack(spacing: 0) {
                Image(systemName: symbol).tabirateFont(.watchTime).widgetAccentable()
                Text(text).tabirateFont(.faceValue).lineLimit(1).minimumScaleFactor(TabirateMetrics.minimumScale / 2)
            }
        }
    }
}

struct FaceNextView: View {
    let entry: FaceEntry
    @Environment(\.widgetFamily) private var family

    init(entry: FaceEntry) {
        self.entry = entry
    }

    var body: some View {
        FaceFrame(entry: entry, page: entry.next.page) {
            if family == .accessoryInline {
                Label(line ?? unknown, systemImage: entry.content == nil ? "lock" : symbol)
            } else if entry.content == nil {
                Label(entry.notice ?? "", systemImage: "lock").tabirateFont(.watchTime).minimumScaleFactor(TabirateMetrics.minimumScale)
                    .frame(maxWidth: .infinity, alignment: .leading)
            } else {
                VStack(alignment: .leading, spacing: TabirateMetrics.tightGap) {
                    Label(entry.strings.text(entry.next.name), systemImage: symbol).tabirateFont(.watchSub).lineLimit(1).widgetAccentable()
                    switch entry.next {
                    case .event: event
                    case .reminder: reminder
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
    }

    private var symbol: String { entry.next == .event ? "clock" : "bell" }

    /// 1 行の形：時刻だけ
    private var line: String? {
        switch entry.next {
        case .event: return entry.nextTime.map { entry.strings.clock($0) }
        case .reminder: return entry.nextReminder
        }
    }

    @ViewBuilder private var event: some View {
        if let next = entry.nextTime {
            HStack(spacing: TabirateMetrics.gap) {
                Text(entry.strings.clock(next))
                if next.showsRemaining { Text(next.start, style: .relative) }
            }
            .tabirateFont(.watchBody).lineLimit(1).minimumScaleFactor(TabirateMetrics.minimumScale)
        } else {
            Text(unknown).tabirateFont(.watchBody)
        }
        // 題名は、この 1 つだけ（腕を下ろした時・ロック中は端末が伏せる）
        if let title = entry.nextTitle {
            Text(title).tabirateFont(.watchTime).lineLimit(1).privacySensitive()
        }
    }

    /// 時刻と、今日の残りの件数（題名は出さない）
    private var reminder: some View {
        HStack(spacing: TabirateMetrics.gap) {
            Text(entry.nextReminder ?? unknown)
            Label(open, systemImage: "checklist")
        }
        .tabirateFont(.watchBody).lineLimit(1).minimumScaleFactor(TabirateMetrics.minimumScale)
    }

    private var open: String { entry.openReminders.map { String($0) } ?? unknown }
}

struct FaceShoppingView: View {
    let entry: FaceEntry

    var body: some View {
        FaceFrame(entry: entry, page: .shopping) {
            Image(systemName: entry.content == nil ? "lock" : "cart").tabirateFont(.faceValue)
                .widgetLabel { Text(unchecked) }
                .accessibilityLabel(Text(entry.notice ?? entry.strings.text(.shoppingTitle)))
        }
    }

    private var unchecked: String {
        guard let totals = entry.content?.value.totals else { return unknown }
        return String(totals.shopping.unchecked)
    }
}
