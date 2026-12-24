import Foundation
import Speech

/// 端末の中だけで動く認識の部品を作る、ただ一つの場所。
///
/// - 確認（画面用）と開始は、どちらも `make(for:)` を通る（別の認識器で確かめない）
/// - 認識の要求は `makeRequest()` だけが作り、`requiresOnDeviceRecognition` は `true` の字面。JS から変える口は無い
/// - 認識の開始は `startTask` だけ。対応していなければ始めない（サーバーの認識に替えない）
///
/// Apple の文書では、端末内の指定は「その認識器の `supportsOnDeviceRecognition` も `true` の時だけ」守られる。だから、始める時も
/// マイクをつなぐ時も、**使う認識器そのもの**で `staysOnDevice` を見る。
enum TabirateOnDeviceRecognizer {
  /// `identifier`（`ja-JP` の形）を端末の中で認識できる認識器。1つでも満たさなければ `nil`。
  ///
  /// `SFSpeechRecognizer(locale:)` は、対応していない locale を渡すとキーボードの音声入力の言語で代わりを作りうる（Apple の文書）。
  /// 別の言語の答えを使わないよう、先に対応の一覧で断り、作った後の locale も見る。
  static func make(for identifier: String) -> SFSpeechRecognizer? {
    let wanted = Locale(identifier: identifier)
    guard SFSpeechRecognizer.supportedLocales().contains(where: { isSame($0, wanted) }),
          let recognizer = SFSpeechRecognizer(locale: wanted),
          isSame(recognizer.locale, wanted),
          recognizer.supportsOnDeviceRecognition
    else { return nil }
    return recognizer
  }

  static func makeRequest() -> SFSpeechAudioBufferRecognitionRequest {
    let request = SFSpeechAudioBufferRecognitionRequest()
    request.requiresOnDeviceRecognition = true
    request.shouldReportPartialResults = true
    request.addsPunctuation = true
    return request
  }

  static func staysOnDevice(_ recognizer: SFSpeechRecognizer, _ request: SFSpeechRecognitionRequest) -> Bool {
    return request.requiresOnDeviceRecognition && recognizer.supportsOnDeviceRecognition
  }

  static func startTask(
    _ recognizer: SFSpeechRecognizer,
    _ request: SFSpeechAudioBufferRecognitionRequest,
    handler: @escaping (SFSpeechRecognitionResult?, Error?) -> Void
  ) -> SFSpeechRecognitionTask? {
    guard staysOnDevice(recognizer, request) else { return nil }
    return recognizer.recognitionTask(with: request, resultHandler: handler)
  }

  /// 言語と地域が同じか（`ja-JP`・`ja_JP`、`zh-TW`・`zh-Hant-TW` の書き方の違いは同じとみなす）
  private static func isSame(_ a: Locale, _ b: Locale) -> Bool {
    guard let region = a.region, let language = a.language.languageCode else { return false }
    return region == b.region && language == b.language.languageCode
  }
}
