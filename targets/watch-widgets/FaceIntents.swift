// 文字盤に出す物の選択（App Intents）。Watch には設定の画面が無いので、選べる形を `recommendations` で並べる。未コンパイル。
// 文字の鍵は、Build の時に取り出されるので、変数にせずそのまま書く。

import AppIntents
import SwiftUI
import WidgetKit

enum CircularChoice: String, AppEnum {
    case event
    case packing
    case reminders

    static let typeDisplayRepresentation: TypeDisplayRepresentation = "proplus.reminders.field.target"
    static let caseDisplayRepresentations: [CircularChoice: DisplayRepresentation] = [
        .event: "proplus.companion.nextEvent",
        .packing: "proplus.lists.packing.title",
        .reminders: "proplus.reminders.title",
    ]

    var name: TabirateStringKey {
        switch self {
        case .event: return .nextEvent
        case .packing: return .packingTitle
        case .reminders: return .remindersTitle
        }
    }

    var page: TabirateWatchPage {
        switch self {
        case .event: return .today
        case .packing: return .packing
        case .reminders: return .reminders
        }
    }
}

enum NextChoice: String, AppEnum {
    case event
    case reminder

    static let typeDisplayRepresentation: TypeDisplayRepresentation = "proplus.reminders.field.target"
    static let caseDisplayRepresentations: [NextChoice: DisplayRepresentation] = [
        .event: "proplus.companion.nextEvent",
        .reminder: "proplus.reminders.title",
    ]

    var name: TabirateStringKey {
        switch self {
        case .event: return .nextEvent
        case .reminder: return .remindersTitle
        }
    }

    var page: TabirateWatchPage {
        switch self {
        case .event: return .events
        case .reminder: return .reminders
        }
    }
}

struct CircularIntent: WidgetConfigurationIntent {
    static let title: LocalizedStringResource = "app.name"

    @Parameter(title: "proplus.reminders.field.target", default: .event)
    var choice: CircularChoice

    init() {}

    init(choice: CircularChoice) {
        self.choice = choice
    }
}

struct NextIntent: WidgetConfigurationIntent {
    static let title: LocalizedStringResource = "app.name"

    @Parameter(title: "proplus.reminders.field.target", default: .event)
    var choice: NextChoice

    init() {}

    init(choice: NextChoice) {
        self.choice = choice
    }
}

struct FaceProvider<Configuration: WidgetConfigurationIntent>: AppIntentTimelineProvider {
    let apply: (Configuration, FaceEntry) -> FaceEntry
    let options: [(intent: Configuration, name: TabirateStringKey)]

    func placeholder(in context: Context) -> FaceEntry { FaceSource.placeholder.entry(at: Date()) }

    func snapshot(for configuration: Configuration, in context: Context) async -> FaceEntry {
        apply(configuration, FaceSource.load().entry(at: Date()))
    }

    func timeline(for configuration: Configuration, in context: Context) async -> Timeline<FaceEntry> {
        FaceSource.load().timeline { apply(configuration, $0) }
    }

    func recommendations() -> [AppIntentRecommendation<Configuration>] {
        options.map { AppIntentRecommendation(intent: $0.intent, description: Text(LocalizedStringKey($0.name.rawValue))) }
    }
}
