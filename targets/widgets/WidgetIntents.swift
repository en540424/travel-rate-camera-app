// ウィジェットの設定と、チェックの操作（pp12-16 §3-5・§4-1。App Intents）。未コンパイル。
// 文字の鍵は、Build の時に取り出されるので、変数にせずそのまま書く（`Localizable.xcstrings` に在る鍵だけ）。

import AppIntents
import Foundation
import WidgetKit

enum QuickDestination: String, AppEnum {
    case camera
    case translate
    case history
    case calendar

    static let typeDisplayRepresentation: TypeDisplayRepresentation = "proplus.reminders.field.target"
    static let caseDisplayRepresentations: [QuickDestination: DisplayRepresentation] = [
        .camera: "tabs.camera",
        .translate: "tabs.translation",
        .history: "tabs.history",
        .calendar: "tabs.calendar",
    ]
}

enum ListChoice: String, AppEnum {
    case both
    case packing
    case shopping

    static let typeDisplayRepresentation: TypeDisplayRepresentation = "proplus.lists.title"
    static let caseDisplayRepresentations: [ListChoice: DisplayRepresentation] = [
        .both: "proplus.notes.filter.all",
        .packing: "proplus.lists.packing.title",
        .shopping: "proplus.lists.shopping.title",
    ]
}

/// 買い物リストの範囲
enum ScopeChoice: String, AppEnum {
    case all
    case trip
    case daily

    static let typeDisplayRepresentation: TypeDisplayRepresentation = "proplus.lists.shopping.title"
    static let caseDisplayRepresentations: [ScopeChoice: DisplayRepresentation] = [
        .all: "proplus.notes.filter.all",
        .trip: "proplus.lists.scope.trip",
        .daily: "proplus.lists.scope.daily",
    ]
}

@available(iOS 17.0, *)
struct QuickLaunchIntent: WidgetConfigurationIntent {
    static let title: LocalizedStringResource = "app.name"

    @Parameter(title: "proplus.reminders.field.target", default: .camera)
    var destination: QuickDestination
}

@available(iOS 17.0, *)
struct MyListIntent: WidgetConfigurationIntent {
    static let title: LocalizedStringResource = "proplus.lists.title"

    @Parameter(title: "proplus.lists.title", default: .both)
    var list: ListChoice

    @Parameter(title: "proplus.lists.shopping.title", default: .all)
    var scope: ScopeChoice
}

@available(iOS 17.0, *)
struct ConfigurableProvider<Configuration: WidgetConfigurationIntent>: AppIntentTimelineProvider {
    let apply: (Configuration, WidgetEntry) -> WidgetEntry

    func placeholder(in context: Context) -> WidgetEntry { WidgetSource.placeholder.entry(at: Date()) }

    func snapshot(for configuration: Configuration, in context: Context) async -> WidgetEntry {
        apply(configuration, await WidgetSource.load().entry(at: Date()))
    }

    func timeline(for configuration: Configuration, in context: Context) async -> Timeline<WidgetEntry> {
        await WidgetSource.load().timeline { apply(configuration, $0) }
    }
}

/// 押した事を `ops/` に残すだけ。元のデータは、次に iPhone のアプリを開いた時に変わる（Human 決定 25）
@available(iOS 17.0, *)
struct ToggleListItemIntent: AppIntent {
    static let title: LocalizedStringResource = "proplus.lists.title"
    /// ショートカットなどの一覧に出さない
    static let isDiscoverable = false

    @Parameter(title: "proplus.lists.title")
    var itemId: String

    @Parameter(title: "proplus.reminders.field.target")
    var checked: Bool

    init() {}

    init(itemId: String, checked: Bool) {
        self.itemId = itemId
        self.checked = checked
    }

    func perform() async throws -> some IntentResult {
        if ListItemOperation.record(itemId: itemId, checked: checked) {
            // 件数は「今日の確認」にも出る
            WidgetCenter.shared.reloadTimelines(ofKind: WidgetKinds.myList)
            WidgetCenter.shared.reloadTimelines(ofKind: WidgetKinds.today)
        }
        return .result()
    }
}

enum ListItemOperation {
    /// 押した時点の射影を読み直し、中身を出せる状態で、対象が在る時だけ書く（§3-5。表示が古いまま押された物を受けない）
    static func record(itemId: String, checked: Bool) -> Bool {
        guard let store = WidgetStore.open() else { return false }
        let now = Date()
        let read = TabirateReader.read(store.read(TabirateFiles.widgetSnapshot), as: TabirateWidgetSnapshot.self)
        let kind: TabirateOpKind = checked ? .checkListItem : .uncheckListItem
        guard let content = TabirateDisplay.visible(read, now: now), TabirateOps.canAccept(kind, targetId: itemId, in: content) else { return false }
        let op = TabirateOps.make(kind, targetId: itemId, at: now, deviceId: store.deviceId(.widget), opId: UUID())
        return (try? store.writeOp(op)) != nil
    }
}
