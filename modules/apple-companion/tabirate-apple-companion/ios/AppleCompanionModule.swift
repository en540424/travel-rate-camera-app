import ExpoModulesCore
import WidgetKit

/// AW-05：ウィジェットの読み直しと、Watch への控えの送り（pp12-16 §3-8）。未コンパイル。
/// 名前・イベント・関数の形は `src/config/apple-companion.ts` と `src/lib/proplus/widget-bridge-runtime.ts` が待っている物（apple-companion-module.test.mjs が一致を見る）。
public class AppleCompanionModule: Module {
  public func definition() -> ModuleDefinition {
    Name("TabirateAppleCompanion")

    Events("onOps")

    OnStartObserving {
      AppleCompanionSession.shared.observe { [weak self] in
        self?.sendEvent("onOps", [:])
      }
    }

    OnStopObserving {
      AppleCompanionSession.shared.observe(nil)
    }

    /// 種類の名前が無い時は全部。アプリが前面の時だけ頼む（予算に数えない）のは JS の側の決まり
    Function("reloadWidgets") { (kinds: [String]?) in
      guard let kinds else {
        WidgetCenter.shared.reloadAllTimelines()
        return
      }
      for kind in kinds { WidgetCenter.shared.reloadTimelines(ofKind: kind) }
    }

    /// 投げない・待たない。直列の queue なので、呼んだ順に処理する。`sent` のほかは、JS が次の契機で送り直す
    AsyncFunction("updateWatchContext") { (json: String) -> String in
      AppleCompanionSession.shared.send(json)
    }
    .runOnQueue(AppleCompanionSession.queue)
  }
}
