// AW-09：Watch の文字盤と Smart Stack の入口（pp12-16 §5-4）。未コンパイル。

import SwiftUI
import WidgetKit

@main
struct FaceBundle: WidgetBundle {
    var body: some Widget {
        FaceCircular()
        FaceNext()
        FaceShopping()
    }
}
