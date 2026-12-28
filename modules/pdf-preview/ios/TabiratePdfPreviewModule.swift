import ExpoModulesCore
import QuickLook
import UIKit

/// 添付の PDF を、iOS の Quick Look で全画面に出す（PP-07）。拡大・検索・パスワード付き・壊れた物の表示は Quick Look に任せる。
/// URL と題名はログへ出さない（失敗の文にも入れない）。
public class TabiratePdfPreviewModule: Module {
  public func definition() -> ModuleDefinition {
    Name("TabiratePdfPreview")

    /// 約束は**出し終わった時**に返す（閉じた時ではない。閉じた知らせが来ない道で、呼んだ側のボタンが押せないまま残らないように）
    AsyncFunction("preview") { [weak self] (url: URL, title: String, promise: Promise) in
      // `isReadableFile` は http や ph などの URL も通すので、先に端末のファイルだけに絞る
      guard url.isFileURL, FileSystemUtilities.isReadableFile(self?.appContext, url) else {
        throw PdfPreviewUnreadableException()
      }
      guard let host = self?.appContext?.utilities?.currentViewController() else {
        throw PdfPreviewNoViewControllerException()
      }
      try MainActor.assumeIsolated {
        try presentPdfPreview(from: host, url: url, title: title, promise: promise)
      }
    }
    .runOnQueue(.main)
  }
}

@MainActor
private func presentPdfPreview(from host: UIViewController, url: URL, title: String, promise: Promise) throws {
  // すでに出ている・ほかの画面の出し入れの途中・画面に無い時は断る。そのまま出すと completion が呼ばれず、約束が返らない事がある
  guard !(host is TabiratePdfPreviewController),
    host.presentedViewController == nil,
    !host.isBeingPresented,
    !host.isBeingDismissed,
    host.viewIfLoaded?.window != nil
  else {
    throw PdfPreviewBusyException()
  }

  let item = TabiratePdfPreviewItem(url: url, title: title)
  guard QLPreviewController.canPreview(item) else {
    throw PdfPreviewUnsupportedException()
  }

  let controller = TabiratePdfPreviewController()
  controller.item = item
  controller.dataSource = controller
  controller.delegate = controller
  controller.modalPresentationStyle = .fullScreen
  host.present(controller, animated: true) {
    promise.resolve(nil)
  }
}

private final class TabiratePdfPreviewItem: NSObject, QLPreviewItem {
  let previewItemURL: URL?
  let previewItemTitle: String?

  init(url: URL, title: String) {
    previewItemURL = url
    previewItemTitle = title
    super.init()
  }
}

/// `dataSource` と `delegate` は弱い参照なので、自分がなる（画面が出ている間は自分が生きている。循環参照は作らない）
private final class TabiratePdfPreviewController: QLPreviewController, QLPreviewControllerDataSource, QLPreviewControllerDelegate {
  var item: TabiratePdfPreviewItem?

  func numberOfPreviewItems(in controller: QLPreviewController) -> Int {
    return item == nil ? 0 : 1
  }

  func previewController(_ controller: QLPreviewController, previewItemAt index: Int) -> QLPreviewItem {
    // 上の数が 0 の時は呼ばれない
    return item!
  }

  /// 書き込みの編集はさせない（元のファイルを変えない）
  func previewController(_ controller: QLPreviewController, editingModeFor previewItem: QLPreviewItem) -> QLPreviewItemEditingMode {
    return .disabled
  }

  /// PDF の中のリンクは https だけ開く（添付の URL と同じ決まり）。書かないと既定は true で、tel: や ほかのアプリの scheme も開く
  func previewController(_ controller: QLPreviewController, shouldOpen url: URL, for item: QLPreviewItem) -> Bool {
    return url.scheme?.lowercased() == "https"
  }
}

private final class PdfPreviewUnreadableException: Exception, @unchecked Sendable {
  override var reason: String {
    "The file cannot be read"
  }
}

private final class PdfPreviewNoViewControllerException: Exception, @unchecked Sendable {
  override var reason: String {
    "Cannot determine currently presented view controller"
  }
}

private final class PdfPreviewBusyException: Exception, @unchecked Sendable {
  override var reason: String {
    "Another screen is being presented"
  }
}

private final class PdfPreviewUnsupportedException: Exception, @unchecked Sendable {
  override var reason: String {
    "The file cannot be previewed"
  }
}
