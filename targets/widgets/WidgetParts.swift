// 3 種類のウィジェットで使う部品。色・余白・文字の大きさは TabirateLook.swift（仮）だけ。未コンパイル。

import SwiftUI
import WidgetKit

/// ホーム画面の大きさの枠（余白と背景）。iOS 17 より前は背景の置き方が違う
struct WidgetFrame<Content: View>: View {
    let entry: WidgetEntry
    @ViewBuilder let content: (TabiratePalette) -> Content
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        let palette = TabiratePalette.of(scheme)
        let inner = content(palette)
            .foregroundColor(palette.text)
            .padding(TabirateMetrics.padding)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            .environment(\.locale, entry.strings.locale)
        if #available(iOS 17.0, *) {
            inner.containerBackground(palette.background, for: .widget)
        } else {
            inner.background(palette.background)
        }
    }
}

/// ロック画面の大きさの枠（背景は端末に任せる）
struct AccessoryFrame<Content: View>: View {
    let entry: WidgetEntry
    @ViewBuilder let content: () -> Content

    var body: some View {
        let inner = content().environment(\.locale, entry.strings.locale)
        if #available(iOS 17.0, *) {
            inner.containerBackground(for: .widget) { Color.clear }
        } else {
            inner
        }
    }
}

struct WidgetHeading: View {
    let symbol: String
    let title: String
    let palette: TabiratePalette

    var body: some View {
        HStack(spacing: TabirateMetrics.gap) {
            Image(systemName: symbol).tabirateFont(.iconSmall).foregroundColor(palette.accent)
            Text(title).tabirateFont(.heading).lineLimit(1).minimumScaleFactor(TabirateMetrics.minimumScale)
        }
    }
}

/// 中身を出せない時の 1 行
struct WidgetNotice: View {
    let text: String
    let palette: TabiratePalette

    var body: some View {
        VStack(alignment: .leading, spacing: TabirateMetrics.gap) {
            Image(systemName: "lock").tabirateFont(.iconSmall).foregroundColor(palette.accent)
            Text(text).tabirateFont(.title).minimumScaleFactor(TabirateMetrics.minimumScale)
        }
    }
}

/// 空の時の文と「追加」
struct WidgetEmpty: View {
    let text: String
    let add: String
    let palette: TabiratePalette

    var body: some View {
        VStack(alignment: .leading, spacing: TabirateMetrics.gap) {
            Text(text).tabirateFont(.title).minimumScaleFactor(TabirateMetrics.minimumScale)
            Text(add).tabirateFont(.button).foregroundColor(palette.accent).lineLimit(1)
                .padding(.horizontal, TabirateMetrics.chipHorizontal).padding(.vertical, TabirateMetrics.chipVertical)
                .background(Capsule().fill(palette.soft))
        }
    }
}

/// 射影が大きさの上限で削られている時の 1 行（文は射影に在る時だけ）
struct WidgetPartial: View {
    let text: String?
    let palette: TabiratePalette

    var body: some View {
        if let text {
            Text(text).tabirateFont(.foot).foregroundColor(palette.warning).lineLimit(1)
        }
    }
}

/// 行き先が作れる時だけ `Link` にする
struct OptionalLink<Label: View>: View {
    let url: URL?
    @ViewBuilder let label: () -> Label

    var body: some View {
        if let url {
            Link(destination: url, label: label)
        } else {
            label()
        }
    }
}
