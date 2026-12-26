// AW-07：iPhone のウィジェットの入口（pp12-16 §4）。未コンパイル。
// iOS 17 より前は設定の画面（App Intent）が無いので、入口で 2 つの束に分ける（束の中の `if` は、下限の版で動く書き方が限られるため）。

import SwiftUI
import WidgetKit

@main
enum WidgetsLauncher {
    @MainActor
    static func main() {
        if #available(iOS 17.0, *) {
            ConfigurableWidgets.main()
        } else {
            FixedWidgets.main()
        }
    }
}

@available(iOS 17.0, *)
struct ConfigurableWidgets: WidgetBundle {
    var body: some Widget {
        QuickLaunchConfigurable()
        MyListConfigurable()
        TodayWidget()
    }
}

struct FixedWidgets: WidgetBundle {
    var body: some Widget {
        QuickLaunchFixed()
        MyListFixed()
        TodayWidget()
    }
}

/// JS（`APPLE_COMPANION_NATIVE.contentWidgetKinds`）と同じ名前
enum WidgetKinds {
    static let quickLaunch = "TabirateQuickLaunch"
    static let myList = "TabirateMyList"
    static let today = "TabirateToday"
}
