import AVFoundation
import Foundation
import Speech

/// マイク → 端末の中の認識 → 文字。音声は認識の要求へ渡すだけで、保存も送信もしない。
///
/// - 状態は全部 `queue` の上だけで触る（認識の知らせ・端末の知らせも、ここへ移してから扱う）
/// - 約束：`start` 1回につき `end` を必ず1回送る（始められなかった時は `error` の後）。`abort` は、動いていなくても `end` を送る（JS がこれを待つ）
/// - 失敗しても始め直さない。別の認識へ替えない
final class TabirateOnDeviceSpeechEngine {
  /// 1回の認識
  private final class Run {
    let id: Int
    let recognizer: SFSpeechRecognizer
    let request: SFSpeechAudioBufferRecognitionRequest
    var task: SFSpeechRecognitionTask?
    var audioEngine: AVAudioEngine?
    var engineObserver: NSObjectProtocol?
    var interruptionObserver: NSObjectProtocol?
    var stopping = false
    /// マイクをつなぎ直した回数
    var reattachments = 0

    init(id: Int, recognizer: SFSpeechRecognizer, request: SFSpeechAudioBufferRecognitionRequest) {
      self.id = id
      self.recognizer = recognizer
      self.request = request
    }
  }

  private enum StartError: Error {
    case notOnDevice
    case noInput
  }

  /// 1回の認識でマイクをつなぎ直す上限（つなぎ替えの知らせが続いても、始め直しを繰り返さない）
  private static let maxReattachments = 5

  let queue = DispatchQueue(label: "TabirateOnDeviceSpeech")
  var onEvent: (([String: Any]) -> Void)?
  private let callbackQueue = OperationQueue()
  private var run: Run?
  private var holdsAudioSession = false

  init() {
    callbackQueue.maxConcurrentOperationCount = 1
    callbackQueue.underlyingQueue = queue
  }

  // MARK: - JS からの口

  func start(id: Int, locale: String) {
    queue.async { self.begin(id: id, locale: locale) }
  }

  /// マイクを止め、そこまでの確定の文字を待つ（`end` は、確定か失敗が届いた後）。
  /// 順は「マイクを止める → `endAudio`」。`endAudio` は「もう音声は来ない」の印（Apple の文書）なので、来なくなってから付ける。
  /// 依存 `expo-speech-recognition` 56.0.3 は逆の順で、`endAudio` からマイクが止まるまでに届いた音が、印の後になる。
  /// どちらの順でも、まだ届いていない最後の1かたまりの音は入らない（話し終わりと同時に押した時の語尾。実機で見る）
  func stop(id: Int) {
    queue.async {
      guard let run = self.run, run.id == id, !run.stopping else { return }
      run.stopping = true
      self.detachAudio(run)
      run.request.endAudio()
      run.task?.finish()
    }
  }

  /// 確定を待たずに捨てる。番号が違っても、動いている物があれば必ず止める（マイクを残さない）
  func abort(id: Int) {
    queue.async {
      let running = self.run
      if let running { self.close(running) }
      if running?.id != id { self.send(id, "end") }
    }
  }

  /// 背面へ回った・module が無くなる
  func interrupt() {
    queue.async {
      if let run = self.run { self.fail(run, "interrupted") }
    }
  }

  /// 終わる時に放せなかった時の、もう一度の口（動いている間・もう放した後は何もしない）
  func releaseAudioSession() {
    queue.async {
      if self.run == nil { self.deactivateAudioSession() }
    }
  }

  // MARK: - 始める・終わる

  private func begin(id: Int, locale: String) {
    if let old = self.run { close(old) }
    guard Self.isMicrophoneGranted else { return refuse(id, "not-allowed") }
    guard let recognizer = TabirateOnDeviceRecognizer.make(for: locale) else { return refuse(id, "language-not-supported") }
    guard recognizer.isAvailable else { return refuse(id, "recognizer-unavailable") }
    recognizer.queue = callbackQueue

    let run = Run(id: id, recognizer: recognizer, request: TabirateOnDeviceRecognizer.makeRequest())
    self.run = run
    do {
      try activateAudioSession()
      run.task = TabirateOnDeviceRecognizer.startTask(recognizer, run.request) { [weak self, weak run] result, error in
        guard let self, let run else { return }
        self.handle(result, error, of: run)
      }
      guard run.task != nil else { throw StartError.notOnDevice }
      observeInterruption(run)
      try attachAudio(run)
    } catch {
      fail(run, Self.code(for: error), Self.detail(of: error))
    }
  }

  private func refuse(_ id: Int, _ code: String) {
    send(id, "error", ["error": code])
    send(id, "end")
  }

  private func fail(_ run: Run, _ code: String, _ detail: String = "") {
    guard self.run === run else { return }
    send(run.id, "error", ["error": code, "detail": detail])
    close(run)
  }

  /// 終わりの後片付けは、ここだけ
  private func close(_ run: Run) {
    guard self.run === run else { return }
    self.run = nil
    detachAudio(run)
    if let observer = run.interruptionObserver { NotificationCenter.default.removeObserver(observer) }
    run.interruptionObserver = nil
    run.task?.cancel()
    deactivateAudioSession()
    send(run.id, "end")
  }

  private func send(_ id: Int, _ type: String, _ body: [String: Any] = [:]) {
    var event = body
    event["session"] = id
    event["type"] = type
    onEvent?(event)
  }

  // MARK: - 認識の結果

  private func handle(_ result: SFSpeechRecognitionResult?, _ error: Error?, of run: Run) {
    // 終わった認識の、遅れて届いた知らせ（`cancel` の失敗など）は捨てる
    guard self.run === run else { return }
    guard TabirateOnDeviceRecognizer.staysOnDevice(run.recognizer, run.request) else {
      return fail(run, "language-not-supported")
    }
    if let result {
      let text = result.bestTranscription.formattedString
      if !text.isEmpty {
        send(run.id, "result", ["transcript": text, "isFinal": result.isFinal || Self.looksFinal(result)])
      }
      if result.isFinal { return close(run) }
    }
    if let error { fail(run, Self.code(for: error), Self.detail(of: error)) }
  }

  /// iOS 18 から、区切りの確定が `isFinal` で届かない事がある。依存 `expo-speech-recognition` 56.0.3 と同じ読み方をする
  /// （JS の `speech-transcript-accumulator.ts` が、この形の断片を全文へ組み立てる）
  private static func looksFinal(_ result: SFSpeechRecognitionResult) -> Bool {
    guard #available(iOS 18.0, *) else { return false }
    return (result.speechRecognitionMetadata?.speechDuration ?? 0) > 0
  }

  // MARK: - マイク

  /// マイクを認識の要求へつなぐ。`installTap` は、形式が 0 だと例外でアプリが落ちるので先に断る
  private func attachAudio(_ run: Run) throws {
    guard TabirateOnDeviceRecognizer.staysOnDevice(run.recognizer, run.request) else { throw StartError.notOnDevice }
    let audioEngine = AVAudioEngine()
    let input = audioEngine.inputNode
    let format = input.outputFormat(forBus: 0)
    guard format.sampleRate > 0, format.channelCount > 0 else { throw StartError.noInput }

    let request = run.request
    input.installTap(onBus: 0, bufferSize: 1024, format: format) { buffer, _ in
      request.append(buffer)
    }
    run.audioEngine = audioEngine
    observeConfigurationChange(run, audioEngine)
    audioEngine.prepare()
    try audioEngine.start()
  }

  private func detachAudio(_ run: Run) {
    if let observer = run.engineObserver { NotificationCenter.default.removeObserver(observer) }
    run.engineObserver = nil
    guard let audioEngine = run.audioEngine else { return }
    run.audioEngine = nil
    audioEngine.inputNode.removeTap(onBus: 0)
    audioEngine.stop()
  }

  /// Bluetooth のつなぎ替えなどで入力の形式が変わると、engine は自分で止まる。同じ要求へ、新しい engine をつなぎ直す
  /// （始めた直後に、このアプリの `setCategory` で起きる事もあるので、すぐ失敗にはしない）。
  /// 知らせの中で engine を捨てると固まりうる（Apple の文書）ので、必ず `queue` へ移してから行う
  private func observeConfigurationChange(_ run: Run, _ audioEngine: AVAudioEngine) {
    run.engineObserver = NotificationCenter.default.addObserver(
      forName: .AVAudioEngineConfigurationChange, object: audioEngine, queue: nil
    ) { [weak self, weak run, weak audioEngine] _ in
      self?.queue.async { [weak self, weak run, weak audioEngine] in
        guard let self, let run, let audioEngine, self.run === run, run.audioEngine === audioEngine else { return }
        self.detachAudio(run)
        run.reattachments += 1
        guard run.reattachments <= Self.maxReattachments else { return self.fail(run, "audio-capture") }
        do {
          try self.attachAudio(run)
        } catch {
          self.fail(run, Self.code(for: error), Self.detail(of: error))
        }
      }
    }
  }

  /// 電話・アラームなど。終わっても自分では再開しない
  private func observeInterruption(_ run: Run) {
    run.interruptionObserver = NotificationCenter.default.addObserver(
      forName: AVAudioSession.interruptionNotification, object: AVAudioSession.sharedInstance(), queue: nil
    ) { [weak self, weak run] notification in
      let type = notification.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt
      guard type == AVAudioSession.InterruptionType.began.rawValue else { return }
      self?.queue.async { [weak self, weak run] in
        guard let self, let run else { return }
        self.fail(run, "interrupted")
      }
    }
  }

  // MARK: - 音声セッション・許可

  /// 値は、翻訳タブの音声入力（`expo-speech-recognition` 56.0.3 の既定）と同じ
  private func activateAudioSession() throws {
    let audioSession = AVAudioSession.sharedInstance()
    try audioSession.setCategory(.playAndRecord, mode: .measurement, options: [.defaultToSpeaker, .allowBluetooth])
    try audioSession.setActive(true, options: .notifyOthersOnDeactivation)
    holdsAudioSession = true
  }

  /// 失敗したら印を残す（JS の `releaseAudioSession` でもう一度試す）
  private func deactivateAudioSession() {
    guard holdsAudioSession else { return }
    do {
      try AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
      holdsAudioSession = false
    } catch {
      return
    }
  }

  private static var isMicrophoneGranted: Bool {
    if #available(iOS 17.0, *) {
      return AVAudioApplication.shared.recordPermission == .granted
    }
    return AVAudioSession.sharedInstance().recordPermission == .granted
  }

  // MARK: - 失敗の名前

  /// JS の `normalizeStrictRecognitionError` が読む名前へ直す。
  /// 番号の意味は Apple の表（https://developer.apple.com/documentation/speech/sfspeechrecognitiontask/error ）。
  /// 1101・1107 は「音声認識の処理（process）との接続」の失敗で、通信ではない（依存 56.0.3 は `network` と呼ぶ）。
  /// 300（用意に失敗）・301（取り消し）・203（認識の失敗）・1100（前の認識が動いている）と一緒に `recognition-failed` にする（番号は `detail` で分かる）
  private static func code(for error: Error) -> String {
    if let startError = error as? StartError {
      return startError == .notOnDevice ? "language-not-supported" : "audio-capture"
    }
    let nsError = error as NSError
    switch (nsError.domain, nsError.code) {
    case ("kLSRErrorDomain", 102): return "language-not-supported" // 言語の資産が入っていない
    case ("kLSRErrorDomain", 201): return "dictation-disabled" // Siri か音声入力が切
    case ("kAFAssistantErrorDomain", 1110): return "no-speech"
    case ("kAFAssistantErrorDomain", 1700): return "service-not-allowed" // 許可が無い（マイクの許可は始める前に見ているので、音声認識の方）
    case (NSURLErrorDomain, _): return "network"
    default: return "recognition-failed"
    }
  }

  /// 実機で原因を見分けるための印（番号だけ。話した中身・locale は入れない）
  private static func detail(of error: Error) -> String {
    let nsError = error as NSError
    return "\(nsError.domain) \(nsError.code)"
  }
}
