import ExpoModulesCore
import UIKit

/// 起動の時に Watch との接続を始める（JS が動く前に届いた操作も受け取るため）。未コンパイル。
public class AppleCompanionAppDelegate: ExpoAppDelegateSubscriber {
  public func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    AppleCompanionSession.shared.start()
    return true
  }
}
