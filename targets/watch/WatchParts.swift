// Watch の画面の部品。色・余白・文字の大きさは TabirateLook.swift（仮）だけ。未コンパイル。

import SwiftUI

/// 1 ページの枠：見出し・同期の行・中身・下の 1 行
struct WatchPageFrame<Content: View, Trailing: View>: View {
    let title: String
    let status: WatchStatus
    let strings: TabirateStrings
    /// 「iPhone のアプリで編集」（中身を変える道が Watch に無いページ）
    var footer = true
    @ViewBuilder let trailing: () -> Trailing
    @ViewBuilder let content: () -> Content

    private let palette = TabiratePalette.watch

    init(title: String, status: WatchStatus, strings: TabirateStrings, footer: Bool = true,
         @ViewBuilder trailing: @escaping () -> Trailing, @ViewBuilder content: @escaping () -> Content) {
        self.title = title
        self.status = status
        self.strings = strings
        self.footer = footer
        self.trailing = trailing
        self.content = content
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: TabirateMetrics.watchCellGap) {
                HStack(spacing: TabirateMetrics.gap) {
                    Text(title).tabirateFont(.watchHeading).foregroundColor(palette.accent).lineLimit(1).minimumScaleFactor(TabirateMetrics.minimumScale)
                    Spacer(minLength: 0)
                    trailing()
                }
                if let lastSync = status.lastSync {
                    Text(strings.text(.lastSync, ["time": strings.time(lastSync)])).tabirateFont(.watchSub).foregroundColor(palette.warning)
                }
                if let partial = status.partial {
                    Text(partial).tabirateFont(.watchSub).foregroundColor(palette.warning)
                }
                content()
                if footer {
                    Text(strings.text(.editInApp)).tabirateFont(.watchFoot).foregroundColor(palette.faint)
                        .multilineTextAlignment(.center).frame(maxWidth: .infinity)
                }
            }
        }
    }
}

/// ページの上に出す 2 つの行（出さない時は nil）
struct WatchStatus {
    /// iPhone から離れている時の、最後に受けた控えの時刻
    let lastSync: Date?
    /// 大きさの上限で削られている時の文
    let partial: String?
}

struct WatchCell<Content: View>: View {
    @ViewBuilder let content: () -> Content

    var body: some View {
        VStack(alignment: .leading, spacing: TabirateMetrics.tightGap, content: content)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, TabirateMetrics.watchCellHorizontal)
            .padding(.vertical, TabirateMetrics.watchCellVertical)
            .background(RoundedRectangle(cornerRadius: TabirateMetrics.watchCellCorner).fill(TabiratePalette.watch.soft))
    }
}

/// 文だけの 1 枚（空・期限切れ）
struct WatchMessage: View {
    let text: String

    var body: some View {
        WatchCell { Text(text).tabirateFont(.watchBody) }
    }
}

/// 押すと印が変わる行
struct WatchCheckRow: View {
    let title: String
    let time: String?
    let on: Bool
    /// リマインダーは右、リストは左
    let markTrailing: Bool
    let action: () -> Void

    private let palette = TabiratePalette.watch

    init(title: String, time: String? = nil, on: Bool, markTrailing: Bool = false, action: @escaping () -> Void) {
        self.title = title
        self.time = time
        self.on = on
        self.markTrailing = markTrailing
        self.action = action
    }

    var body: some View {
        Button(action: action) {
            HStack(spacing: TabirateMetrics.gap) {
                if !markTrailing { mark }
                if let time { Text(time).tabirateFont(.watchTime).foregroundColor(palette.muted) }
                Text(title).tabirateFont(.watchRow).strikethrough(on).foregroundColor(on ? palette.faint : palette.text)
                    .lineLimit(2).frame(maxWidth: .infinity, alignment: .leading).privacySensitive()
                if markTrailing { mark }
            }
            .padding(.horizontal, TabirateMetrics.watchCellHorizontal)
            .frame(minHeight: TabirateMetrics.watchRowMinimum)
            .background(RoundedRectangle(cornerRadius: TabirateMetrics.watchCellCorner).fill(palette.soft))
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(on ? .isSelected : [])
    }

    private var mark: some View {
        TabirateCheckMark(on: on, size: TabirateMetrics.watchCheck, palette: palette)
    }
}

/// 上部の切り替え（「出発前／帰国前／全部」・「この旅行／日常」）
struct WatchSegments<Value: Hashable>: View {
    let options: [(value: Value, name: String)]
    @Binding var selection: Value

    private let palette = TabiratePalette.watch

    init(options: [(value: Value, name: String)], selection: Binding<Value>) {
        self.options = options
        _selection = selection
    }

    var body: some View {
        HStack(spacing: 0) {
            ForEach(options, id: \.value) { option in
                let on = option.value == selection
                Button { selection = option.value } label: {
                    Text(option.name).tabirateFont(.watchSub).lineLimit(1).minimumScaleFactor(TabirateMetrics.minimumScale)
                        .foregroundColor(on ? palette.onFill : palette.muted)
                        .padding(.vertical, TabirateMetrics.watchCellVertical)
                        .frame(maxWidth: .infinity)
                        .background(RoundedRectangle(cornerRadius: TabirateMetrics.watchCellCorner).fill(on ? palette.fill : palette.soft))
                }
                .buttonStyle(.plain)
                .accessibilityAddTraits(on ? .isSelected : [])
            }
        }
    }
}
