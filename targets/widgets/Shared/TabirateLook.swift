// 仮の見た目（色・余白・文字の大きさ）。**確定していない**（Human の決定 22 が未決）。
// 見本 design/pp12-16-preview/index.html の値を写した物。見た目が決まったら、このファイルだけを差し替える。
// 画面のファイルには、色・余白・文字の大きさの数を書かない（apple-targets-static.test.mjs が見る）。未コンパイル。

import SwiftUI

struct TabiratePalette {
    let background: Color
    let text: Color
    let muted: Color
    let faint: Color
    let accent: Color
    let soft: Color
    let line: Color
    let warning: Color
    /// チェックの印の塗り・選んだ切り替えの塗り（上の字は `onFill`）
    let fill: Color
    let onFill: Color

    static func of(_ scheme: ColorScheme) -> TabiratePalette { scheme == .dark ? dark : light }

    static let light = TabiratePalette(
        background: rgb(0xFFFFFF), text: rgb(0x16211F), muted: rgb(0x5B6764), faint: rgb(0x939E9B), accent: rgb(0x0E9488),
        soft: rgb(0xE7F5F2), line: rgb(0xECEFED), warning: rgb(0x9A6516), fill: rgb(0x0E9488), onFill: rgb(0xFFFFFF))
    static let dark = TabiratePalette(
        background: rgb(0x16211F), text: rgb(0xF4F6F5), muted: rgb(0xA9BAB5), faint: rgb(0x8FA39E), accent: rgb(0x7FD8CC),
        soft: rgb(0x22332F), line: rgb(0x2A3B37), warning: rgb(0xE0A53B), fill: rgb(0x7FD8CC), onFill: rgb(0x16211F))
    /// Watch は暗い表示だけ
    static let watch = TabiratePalette(
        background: rgb(0x000000), text: rgb(0xFFFFFF), muted: rgb(0xA9BAB5), faint: rgb(0x8FA39E), accent: rgb(0x7FD8CC),
        soft: rgb(0x1B2321), line: rgb(0x2A3B37), warning: rgb(0xE0A53B), fill: rgb(0x0E9488), onFill: rgb(0xFFFFFF))

    private static func rgb(_ hex: UInt32) -> Color {
        let red: UInt32 = (hex >> 16) & 0xFF
        let green: UInt32 = (hex >> 8) & 0xFF
        let blue: UInt32 = hex & 0xFF
        return Color(.sRGB, red: Double(red) / 255, green: Double(green) / 255, blue: Double(blue) / 255, opacity: 1)
    }
}

/// 文字の大きさ。端末の文字の大きさの設定に合わせて伸びる
struct TabirateTextStyle {
    let size: CGFloat
    let weight: Font.Weight

    static let heading = TabirateTextStyle(size: 13, weight: .bold)
    static let sub = TabirateTextStyle(size: 11, weight: .semibold)
    static let row = TabirateTextStyle(size: 12.5, weight: .regular)
    static let time = TabirateTextStyle(size: 11.5, weight: .regular)
    static let big = TabirateTextStyle(size: 26, weight: .bold)
    static let title = TabirateTextStyle(size: 13, weight: .bold)
    static let foot = TabirateTextStyle(size: 10.5, weight: .bold)
    static let button = TabirateTextStyle(size: 12, weight: .bold)
    static let iconSmall = TabirateTextStyle(size: 13, weight: .bold)
    static let iconMedium = TabirateTextStyle(size: 27, weight: .regular)
    static let iconLarge = TabirateTextStyle(size: 46, weight: .regular)
    static let accessoryIcon = TabirateTextStyle(size: 26, weight: .regular)
    static let accessoryValue = TabirateTextStyle(size: 16, weight: .bold)

    static let watchHeading = TabirateTextStyle(size: 12, weight: .bold)
    static let watchSub = TabirateTextStyle(size: 10.5, weight: .bold)
    static let watchBody = TabirateTextStyle(size: 13, weight: .bold)
    static let watchRow = TabirateTextStyle(size: 12.5, weight: .semibold)
    static let watchTime = TabirateTextStyle(size: 11, weight: .regular)
    static let watchFoot = TabirateTextStyle(size: 10, weight: .semibold)
    static let watchIcon = TabirateTextStyle(size: 26, weight: .regular)
    static let faceValue = TabirateTextStyle(size: 15, weight: .bold)
}

enum TabirateMetrics {
    static let padding: CGFloat = 13
    static let gap: CGFloat = 7
    static let tightGap: CGFloat = 3
    static let rowGap: CGFloat = 5
    static let blockGap: CGFloat = 9
    static let columnGap: CGFloat = 12
    static let check: CGFloat = 15
    static let checkLine: CGFloat = 1.6
    /// 印のまわりの、押せる余白
    static let checkTouch: CGFloat = 4
    static let hairline: CGFloat = 1
    static let chipHorizontal: CGFloat = 10
    static let chipVertical: CGFloat = 3
    static let buttonCorner: CGFloat = 12
    /// 長い言語で、切る前にここまで縮める
    static let minimumScale: CGFloat = 0.7

    static let watchCheck: CGFloat = 18
    static let watchCellCorner: CGFloat = 11
    static let watchCellHorizontal: CGFloat = 8
    static let watchCellVertical: CGFloat = 6
    static let watchCellGap: CGFloat = 5
    static let watchRowMinimum: CGFloat = 44
    static let doneOpacity: Double = 0.6
}

private struct TabirateFontModifier: ViewModifier {
    @ScaledMetric private var size: CGFloat
    private let weight: Font.Weight

    init(_ style: TabirateTextStyle) {
        _size = ScaledMetric(wrappedValue: style.size, relativeTo: .body)
        weight = style.weight
    }

    func body(content: Content) -> some View {
        content.font(.system(size: size, weight: weight))
    }
}

extension View {
    func tabirateFont(_ style: TabirateTextStyle) -> some View {
        modifier(TabirateFontModifier(style))
    }
}

/// チェックの丸（ウィジェット・Watch で共通）
struct TabirateCheckMark: View {
    let on: Bool
    let size: CGFloat
    let palette: TabiratePalette

    var body: some View {
        ZStack {
            Circle().strokeBorder(on ? palette.fill : palette.faint, lineWidth: TabirateMetrics.checkLine)
            if on {
                Circle().fill(palette.fill)
                Image(systemName: "checkmark").resizable().scaledToFit().foregroundColor(palette.onFill).padding(size / 4)
            }
        }
        .frame(width: size, height: size)
    }
}
