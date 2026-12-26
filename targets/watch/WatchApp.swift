// AW-08：Apple Watch アプリの入口（pp12-16 §5-1）。未コンパイル。

import SwiftUI

@main
struct WatchApp: App {
    @StateObject private var model = WatchModel()
    @Environment(\.scenePhase) private var phase

    var body: some Scene {
        WindowGroup {
            WatchRootView(model: model)
        }
        .onChange(of: phase) { _, now in
            if now == .active { model.resume() }
        }
        // アプリが後ろに居る間に届いた控えを、受け取り終えるまで待つ（この待ちが無いと、次に開くまで文字盤が古い）
        .backgroundTask(.watchConnectivity) { [model] in
            await model.finishDelivery()
        }
    }
}
