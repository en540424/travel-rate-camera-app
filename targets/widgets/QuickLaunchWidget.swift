// A クイック起動（pp12-16 §4-1）。どのプラン・どの状態でも、行き先だけを出す（中身は読まない）。未コンパイル。

import AppIntents
import SwiftUI
import WidgetKit

struct QuickLaunchFixed: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: WidgetKinds.quickLaunch, provider: FixedProvider()) { QuickLaunchView(entry: $0) }
            .configurationDisplayName(LocalizedStringKey(TabirateStringKey.appName.rawValue))
            .supportedFamilies(QuickLaunchView.families)
            .contentMarginsDisabled()
    }
}

@available(iOS 17.0, *)
struct QuickLaunchConfigurable: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: WidgetKinds.quickLaunch, intent: QuickLaunchIntent.self, provider: provider) { QuickLaunchView(entry: $0) }
            .configurationDisplayName(LocalizedStringKey(TabirateStringKey.appName.rawValue))
            .supportedFamilies(QuickLaunchView.families)
            .contentMarginsDisabled()
    }

    private var provider: ConfigurableProvider<QuickLaunchIntent> {
        ConfigurableProvider { configuration, entry in
            var next = entry
            next.destination = configuration.destination
            return next
        }
    }
}

extension QuickDestination {
    var route: TabirateRoute {
        switch self {
        case .camera: return .camera
        case .translate: return .translate
        case .history: return .history
        case .calendar: return .calendar
        }
    }

    var symbol: String {
        switch self {
        case .camera: return "camera"
        case .translate: return "character.bubble"
        case .history: return "clock.arrow.circlepath"
        case .calendar: return "calendar"
        }
    }

    var name: TabirateStringKey {
        switch self {
        case .camera: return .camera
        case .translate: return .translation
        case .history: return .history
        case .calendar: return .calendar
        }
    }
}

struct QuickLaunchView: View {
    static let families: [WidgetFamily] = [.systemSmall, .systemMedium, .accessoryCircular]

    let entry: WidgetEntry
    @Environment(\.widgetFamily) private var family

    var body: some View {
        switch family {
        case .accessoryCircular:
            // ロック画面はカメラだけ
            AccessoryFrame(entry: entry) {
                ZStack {
                    AccessoryWidgetBackground()
                    Image(systemName: QuickDestination.camera.symbol).tabirateFont(.accessoryIcon)
                }
                .accessibilityLabel(Text(entry.strings.text(.camera)))
            }
            .widgetURL(entry.url(.camera))
        case .systemMedium:
            WidgetFrame(entry: entry) { palette in
                HStack(spacing: TabirateMetrics.gap) {
                    ForEach(QuickDestination.allCases, id: \.self) { destination in
                        OptionalLink(url: entry.url(destination.route)) {
                            QuickButton(destination: destination, icon: .iconMedium, entry: entry, palette: palette)
                                .background(RoundedRectangle(cornerRadius: TabirateMetrics.buttonCorner).fill(palette.soft))
                        }
                    }
                }
            }
        default:
            WidgetFrame(entry: entry) { palette in
                QuickButton(destination: entry.destination, icon: .iconLarge, entry: entry, palette: palette)
            }
            .widgetURL(entry.url(entry.destination.route))
        }
    }
}

private struct QuickButton: View {
    let destination: QuickDestination
    let icon: TabirateTextStyle
    let entry: WidgetEntry
    let palette: TabiratePalette

    var body: some View {
        VStack(spacing: TabirateMetrics.gap) {
            Image(systemName: destination.symbol).tabirateFont(icon).foregroundColor(palette.accent)
            Text(entry.strings.text(destination.name)).tabirateFont(.button).foregroundColor(palette.text)
                .lineLimit(1).minimumScaleFactor(TabirateMetrics.minimumScale)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}
