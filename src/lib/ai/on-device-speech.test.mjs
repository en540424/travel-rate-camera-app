/**
 * PX-04 A2：会話の翻訳の「端末の中だけの音声認識」の自作の native（`on-device-speech`）の試験。
 *
 * 1. Swift の文字の検査：端末内の指定を外す書き方・サーバーの認識へ行く枝・通信・保存・記録が無い。大事な関数は本体ごと「この形だけ」と固定する
 *    （Swift を組めず動かせないので、変える時はここも一緒に読み直す）。
 * 2. JS の口（`index.ts`・`src/`）：読み込む相手と、native を始める所を固定し、偽の native で動かす。
 * どの検査も、1か所壊した文（`SWIFT_BREAKS`・`JS_BREAKS`）で必ず落ちることを、同じ試験の中で確かめる。
 *
 * **見ないもの：Swift のコンパイル・実機の動き**（この PC に道具が無い。手順は `on-device-speech/README.md`）。
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

import ts from 'typescript';

import { findAll } from '../ts-source-helpers.mjs';

register('../proplus/ts-resolve-hook.mjs', import.meta.url);
// `expo` だけを偽物にする（試験の native を返す）。`?missing` を付けて読んだ口だけは、native の無い Build（null）にする
register(`data:text/javascript,${encodeURIComponent(`
const stub = (body) => 'data:text/javascript,' + encodeURIComponent('export class NativeModule {} export const requireOptionalNativeModule = (name) => ' + body);
export async function resolve(specifier, context, next) {
  const missing = context.parentURL?.endsWith('?missing');
  if (specifier === 'expo') return { url: stub(missing ? 'null' : 'globalThis.__onDeviceSpeech(name)'), shortCircuit: true };
  const found = await next(specifier, context);
  return missing ? { ...found, url: found.url + '?missing' } : found;
}`)}`);

const ROOT = new URL('../../../', import.meta.url);
/** 部品の置き場は `modules/` の 1 つ。前の下書きの置き場に残っていてはいけない（どちらが本物か分からなくなる） */
const HOME = new URL('modules/on-device-speech/', ROOT);
assert.ok(existsSync(HOME), 'modules/on-device-speech が無い');
assert.ok(!existsSync(new URL('native-drafts/on-device-speech/', ROOT)), 'native-drafts/on-device-speech が残っている');
const read = (path) => readFileSync(new URL(path, HOME), 'utf8').replace(/\r\n/g, '\n');
const count = (text, needle) => text.split(needle).length - 1;
/** 空白と改行の違いだけを無視する */
const flat = (text) => text.replace(/\s+/g, ' ').trim();

// ─────────────────────────────── Swift ───────────────────────────────

/** 行のコメントを除く（囲むコメントは、下の検査で在ること自体を断る） */
const code = (text) => text.split('\n').map((l) => l.replace(/(^|\s)\/\/.*$/, '')).filter((l) => l.trim() !== '').join('\n');
const RECOGNIZER = 'TabirateOnDeviceRecognizer.swift';
const ENGINE = 'TabirateOnDeviceSpeechEngine.swift';
const MODULE = 'TabirateOnDeviceSpeechModule.swift';
const PODSPEC = 'TabirateOnDeviceSpeech.podspec';
/** `ios/` の中身（階層ごと）。podspec の `source_files` は下の階層と Objective-C も拾うので、Swift だけを数えない */
const IOS_FILES = readdirSync(new URL('ios/', HOME), { recursive: true }).map((n) => String(n).replaceAll('\\', '/')).sort();
const SWIFT = Object.fromEntries([RECOGNIZER, ENGINE, MODULE].map((n) => [n, read(`ios/${n}`)]));

/** 認識器と要求を作り、始める所。ファイルまるごとの形 */
const RECOGNIZER_CODE = `
import Foundation
import Speech
enum TabirateOnDeviceRecognizer {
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
  private static func isSame(_ a: Locale, _ b: Locale) -> Bool {
    guard let region = a.region, let language = a.language.languageCode else { return false }
    return region == b.region && language == b.language.languageCode
  }
}`;

/** JS から呼べる口。ファイルまるごとの形（渡せるのは番号と locale だけ・背面と module の終わりで止める・通知は固有の名前1つ） */
const MODULE_CODE = `
import ExpoModulesCore
private let speechEvent = "onTabirateOnDeviceSpeech"
public class TabirateOnDeviceSpeechModule: Module {
  private let speech = TabirateOnDeviceSpeechEngine()
  public func definition() -> ModuleDefinition {
    Name("TabirateOnDeviceSpeech")
    Events(speechEvent)
    OnCreate {
      self.speech.onEvent = { [weak self] body in
        self?.sendEvent(speechEvent, body)
      }
    }
    OnDestroy {
      self.speech.interrupt()
    }
    OnAppEntersBackground {
      self.speech.interrupt()
    }
    AsyncFunction("canRecognizeOnDevice") { (locale: String) -> Bool in
      return TabirateOnDeviceRecognizer.make(for: locale) != nil
    }.runOnQueue(self.speech.queue)
    Function("start") { (session: Int, locale: String) -> Void in
      self.speech.start(id: session, locale: locale)
    }
    Function("stop") { (session: Int) -> Void in
      self.speech.stop(id: session)
    }
    Function("abort") { (session: Int) -> Void in
      self.speech.abort(id: session)
    }
    Function("releaseAudioSession") { () -> Void in
      self.speech.releaseAudioSession()
    }
  }
}`;

/**
 * 始める・止める・後片付け・失敗の名前。ファイルまるごとの形（関数の外の宣言＝欄の初めの値・足した欄も固定する）。
 * Apple の表：102 資産が無い・201 Siri か音声入力が切・1110 声が無い・1700 許可が無い。1101・1107 は処理との接続で、通信ではない
 */
const ENGINE_CODE = `
import AVFoundation
import Foundation
import Speech
final class TabirateOnDeviceSpeechEngine {
  private final class Run {
    let id: Int
    let recognizer: SFSpeechRecognizer
    let request: SFSpeechAudioBufferRecognitionRequest
    var task: SFSpeechRecognitionTask?
    var audioEngine: AVAudioEngine?
    var engineObserver: NSObjectProtocol?
    var interruptionObserver: NSObjectProtocol?
    var stopping = false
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
  func start(id: Int, locale: String) {
    queue.async { self.begin(id: id, locale: locale) }
  }
  func stop(id: Int) {
    queue.async {
      guard let run = self.run, run.id == id, !run.stopping else { return }
      run.stopping = true
      self.detachAudio(run)
      run.request.endAudio()
      run.task?.finish()
    }
  }
  func abort(id: Int) {
    queue.async {
      let running = self.run
      if let running { self.close(running) }
      if running?.id != id { self.send(id, "end") }
    }
  }
  func interrupt() {
    queue.async {
      if let run = self.run { self.fail(run, "interrupted") }
    }
  }
  func releaseAudioSession() {
    queue.async {
      if self.run == nil { self.deactivateAudioSession() }
    }
  }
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
  private func handle(_ result: SFSpeechRecognitionResult?, _ error: Error?, of run: Run) {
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
  private static func looksFinal(_ result: SFSpeechRecognitionResult) -> Bool {
    guard #available(iOS 18.0, *) else { return false }
    return (result.speechRecognitionMetadata?.speechDuration ?? 0) > 0
  }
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
  private func activateAudioSession() throws {
    let audioSession = AVAudioSession.sharedInstance()
    try audioSession.setCategory(.playAndRecord, mode: .measurement, options: [.defaultToSpeaker, .allowBluetooth])
    try audioSession.setActive(true, options: .notifyOthersOnDeactivation)
    holdsAudioSession = true
  }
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
  private static func code(for error: Error) -> String {
    if let startError = error as? StartError {
      return startError == .notOnDevice ? "language-not-supported" : "audio-capture"
    }
    let nsError = error as NSError
    switch (nsError.domain, nsError.code) {
    case ("kLSRErrorDomain", 102): return "language-not-supported"
    case ("kLSRErrorDomain", 201): return "dictation-disabled"
    case ("kAFAssistantErrorDomain", 1110): return "no-speech"
    case ("kAFAssistantErrorDomain", 1700): return "not-allowed"
    case (NSURLErrorDomain, _): return "network"
    default: return "recognition-failed"
    }
  }
  private static func detail(of error: Error) -> String {
    let nsError = error as NSError
    return "\\(nsError.domain) \\(nsError.code)"
  }
}`;

/** 検査。引数はファイル名 → Swift の文（コメントつき） */
const SWIFT_CHECKS = {
  '囲むコメントと条件つきの組み立てが無い（この検査の目をくぐるため）'(s) {
    for (const [name, text] of Object.entries(s)) assert.doesNotMatch(text, /\/\*|\*\/|^\s*#(?!available)\w/m, name);
  },
  '端末内の指定と対応の答えを、書き換える道が無い'(s) {
    const all = code(Object.values(s).join('\n'));
    assert.deepEqual([...all.matchAll(/requiresOnDeviceRecognition\s*=(?!=)\s*(\S+)/g)].map((m) => m[1]), ['true']);
    // `supportsOnDeviceRecognition` は書き込める property（Apple の文書は get set）
    assert.doesNotMatch(all, /supportsOnDeviceRecognition\s*=(?!=)/);
    assert.doesNotMatch(all, /setValue|forKey|setValuesForKeys|#selector|Selector\(|\.perform\(|NSClassFromString|unsafe|Unsafe|dlsym|\bobjc|class_|method_|\binout\b|&\w/);
    assert.doesNotMatch(all, /\bextension\b|\btypealias\b|\.init\b/);
  },
  '認識器と要求を作り、始める所は、この形だけ'(s) {
    assert.equal(flat(code(s[RECOGNIZER])), flat(RECOGNIZER_CODE));
    const others = code(s[ENGINE] + s[MODULE]);
    assert.doesNotMatch(others, /SFSpeechRecognizer\s*\(|SFSpeech\w*Request\s*\(|recognitionTask\s*\(/);
  },
  '始める・止める・後片付け・失敗の名前は、この形だけ'(s) {
    assert.equal(flat(code(s[ENGINE])), flat(ENGINE_CODE));
  },
  '始め直さない・マイクと音声の渡し先は1つずつ'(s) {
    const all = code(Object.values(s).join('\n'));
    for (const [rx, n] of [[/\bbegin\s*\(/g, 2], [/\bstartTask\s*\(/g, 2], [/\bmakeRequest\s*\(/g, 2], [/\bmake\s*\(for/g, 3], [/\binstallTap\b/g, 1], [/\bremoveTap\b/g, 1], [/\bappend\w*\s*\(/g, 1], [/\bAVAudioEngine\s*\(/g, 1]]) {
      assert.equal([...all.matchAll(rx)].length, n, String(rx));
    }
  },
  '通信・保存・記録の道具が無い・import は決めた物だけ'(s) {
    const all = code(Object.values(s).join('\n'));
    assert.doesNotMatch(all, /URLSession|URLRequest|NWConnection|WebSocket|CFStream|Socket|AVAudioFile|AVAudioRecorder|AVAssetWriter|ExtAudioFile|FileManager|FileHandle|UserDefaults|UIPasteboard|\.write\b|[pP]rint\s*\(|\bdump\s*\(|NSLog|os_log|Logger|localizedDescription/);
    assert.deepEqual([...new Set(all.split('\n').filter((l) => /\bimport\b/.test(l)))].sort(), ['import AVFoundation', 'import ExpoModulesCore', 'import Foundation', 'import Speech']);
  },
  'JS から呼べる口は、この形だけ・native は許可を求めない'(s) {
    assert.equal(flat(code(s[MODULE])), flat(MODULE_CODE));
    assert.doesNotMatch(code(Object.values(s).join('\n')), /requestAuthorization|requestRecordPermission|requestAccess/);
  },
};

/** Swift を1か所壊した物。[落ちるはずの検査の番号, 壊し方, ファイル, 元, 替えた後] */
const SWIFT_BREAKS = [
  [0, '結果のたびの確かめを /* */ で囲む', ENGINE, '    guard TabirateOnDeviceRecognizer.staysOnDevice(run.recognizer, run.request) else {\n      return fail(run, "language-not-supported")\n    }\n', '    /*\n    guard TabirateOnDeviceRecognizer.staysOnDevice(run.recognizer, run.request) else {\n      return fail(run, "language-not-supported")\n    }\n    */\n'],
  [0, '端末内の指定を #if DEBUG で囲む', RECOGNIZER, '    request.requiresOnDeviceRecognition = true\n', '    #if DEBUG\n    request.requiresOnDeviceRecognition = true\n    #endif\n'],
  [1, '端末内の指定を外す', RECOGNIZER, 'request.requiresOnDeviceRecognition = true', 'request.requiresOnDeviceRecognition = false'],
  [1, '始める前に、別の所で端末内の指定を外す', ENGINE, '    recognizer.queue = callbackQueue\n', '    recognizer.queue = callbackQueue\n    old.request.requiresOnDeviceRecognition = false\n'],
  [1, '対応の答えに true を書き込む', ENGINE, '    recognizer.queue = callbackQueue\n', '    recognizer.supportsOnDeviceRecognition = true\n    recognizer.queue = callbackQueue\n'],
  [1, 'KVC で端末内の指定を外す', ENGINE, '    self.run = run\n', '    self.run = run\n    run.request.setValue(false, forKey: "requiresOnDeviceRecognition")\n'],
  [1, '.init で別の認識器を作る', MODULE, '    OnDestroy {\n', '    let other = SFSpeechRecognizer.init()\n    OnDestroy {\n'],
  [2, '対応している時だけ付ける（依存と同じ黙った切り替え）', RECOGNIZER, 'request.requiresOnDeviceRecognition = true', 'request.requiresOnDeviceRecognition = recognizer.supportsOnDeviceRecognition'],
  [2, '端末内の対応を見ない認識器を返す', RECOGNIZER, 'isSame(recognizer.locale, wanted),\n          recognizer.supportsOnDeviceRecognition\n', 'isSame(recognizer.locale, wanted)\n'],
  [2, '作った後の locale を見ない（キーボードの言語で代わりを作られる）', RECOGNIZER, '          isSame(recognizer.locale, wanted),\n', ''],
  [2, 'locale の比べ方を常に真にする', RECOGNIZER, 'return region == b.region &&', 'return true || region == b.region &&'],
  [2, '開始の直前の確かめを外す', RECOGNIZER, 'guard staysOnDevice(recognizer, request) else { return nil }\n', ''],
  [2, '確かめを OR にする', RECOGNIZER, 'request.requiresOnDeviceRecognition && recognizer', 'request.requiresOnDeviceRecognition || recognizer'],
  [2, '開始が自分で認識器を作る', ENGINE, 'TabirateOnDeviceRecognizer.make(for: locale) else', 'SFSpeechRecognizer(locale: Locale(identifier: locale)) else'],
  [3, 'queue を並列にする', ENGINE, 'DispatchQueue(label: "TabirateOnDeviceSpeech")', 'DispatchQueue(label: "TabirateOnDeviceSpeech", attributes: .concurrent)'],
  [3, 'stop でマイクを止めない', ENGINE, '      self.detachAudio(run)\n      run.request.endAudio()', '      run.request.endAudio()'],
  [3, 'stop で endAudio を消す', ENGINE, '      run.request.endAudio()\n', ''],
  [3, 'stop で finish を消す', ENGINE, '      run.task?.finish()\n', ''],
  [3, 'detachAudio が tap を外さない', ENGINE, '    audioEngine.inputNode.removeTap(onBus: 0)\n', ''],
  [3, 'detachAudio が engine を止めない', ENGINE, '    audioEngine.stop()\n', ''],
  [3, 'final で閉じない', ENGINE, '      if result.isFinal { return close(run) }\n', ''],
  [3, 'begin で前の認識を畳まない', ENGINE, '    if let old = self.run { close(old) }\n', ''],
  [3, 'abort の番号が違うと止めない', ENGINE, '      let running = self.run\n', '      let running = self.run?.id == id ? self.run : nil\n'],
  [3, '動いていない時の abort で end を送らない', ENGINE, '      if running?.id != id { self.send(id, "end") }\n', ''],
  [3, '音声セッションを放さない', ENGINE, '      try AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)\n', ''],
  [3, 'マイクの許可が未決定でも通す', ENGINE, 'AVAudioApplication.shared.recordPermission == .granted', 'AVAudioApplication.shared.recordPermission != .denied'],
  [3, '始まらなかったのにマイクをつなぐ', ENGINE, '      guard run.task != nil else { throw StartError.notOnDevice }\n', ''],
  [3, 'マイクをつなぐ前の確かめを外す', ENGINE, 'guard TabirateOnDeviceRecognizer.staysOnDevice(run.recognizer, run.request) else { throw StartError.notOnDevice }\n', ''],
  [3, '結果のたびの確かめを外す', ENGINE, 'guard TabirateOnDeviceRecognizer.staysOnDevice(run.recognizer, run.request) else {\n      return fail(run, "language-not-supported")\n    }\n', ''],
  [3, '形式が 0 の確かめを外す（例外で落ちる）', ENGINE, 'guard format.sampleRate > 0, format.channelCount > 0 else { throw StartError.noInput }\n', ''],
  [3, '後片付けで end を送らない', ENGINE, '    deactivateAudioSession()\n    send(run.id, "end")\n', '    deactivateAudioSession()\n'],
  [3, 'つなぎ直しの上限を外す', ENGINE, '        guard run.reattachments <= Self.maxReattachments else { return self.fail(run, "audio-capture") }\n', ''],
  [3, 'つなぎ替えの知らせの中で、直に捨てる', ENGINE, 'self?.queue.async { [weak self, weak run, weak audioEngine] in', 'DispatchQueue.main.async { [weak self, weak run, weak audioEngine] in'],
  [3, '電話が来ても止めない', ENGINE, 'AVAudioSession.InterruptionType.began.rawValue', 'AVAudioSession.InterruptionType.ended.rawValue'],
  [3, '認識の知らせを main で受ける', ENGINE, '    recognizer.queue = callbackQueue\n', ''],
  [3, 'モデルが無い時に許可の文を出す（依存の読み方）', ENGINE, '102): return "language-not-supported"', '102): return "service-not-allowed"'],
  [3, '処理との接続の失敗を network と呼ぶ（依存の読み方）', ENGINE, 'case (NSURLErrorDomain, _): return "network"', 'case ("kAFAssistantErrorDomain", 1101), (NSURLErrorDomain, _): return "network"'],
  [4, '失敗したら始め直す', ENGINE, '  private func refuse(', '  private func again(_ id: Int, _ locale: String) { begin(id: id, locale: locale) }\n\n  private func refuse('],
  [4, '2つ目の tap', ENGINE, '    observeConfigurationChange(run, audioEngine)\n', '    observeConfigurationChange(run, audioEngine)\n    input.installTap (onBus: 1, bufferSize: 1024, format: format) { b, _ in Self.keep(b) }\n'],
  [4, '音声をほかへも渡す', ENGINE, '      request.append(buffer)\n', '      request.append(buffer)\n      Self.kept.append(buffer)\n'],
  [5, '話した文字を print', ENGINE, '      if !text.isEmpty {\n', '      print(text)\n      if !text.isEmpty {\n'],
  [5, '話した文字を debugPrint', ENGINE, '      if !text.isEmpty {\n', '      debugPrint(text)\n      if !text.isEmpty {\n'],
  [5, '失敗の説明の文を JS へ渡す', ENGINE, '\\(nsError.code)"', '\\(nsError.localizedDescription)"'],
  [5, '通信の道具を足す', ENGINE, 'import Speech\n', 'import Speech\nimport class Network.NWConnectionGroup\n'],
  [6, '確認を別の認識器で行う', MODULE, 'TabirateOnDeviceRecognizer.make(for: locale) != nil', 'SFSpeechRecognizer()?.supportsOnDeviceRecognition ?? false'],
  [6, '端末内の指定を JS から変えられる口', MODULE, '(session: Int, locale: String) -> Void in', '(session: Int, locale: String, onDevice: Bool) -> Void in'],
  [6, '依存と同じ通知の名前', MODULE, '"onTabirateOnDeviceSpeech"', '"end"'],
  [6, 'native が許可を求める', ENGINE, '    if let old = self.run { close(old) }\n', '    SFSpeechRecognizer.requestAuthorization { _ in }\n    if let old = self.run { close(old) }\n'],
  [6, 'abort の中身が空', MODULE, '      self.speech.abort(id: session)\n', ''],
  [6, 'stop の中身が空', MODULE, '      self.speech.stop(id: session)\n', ''],
  [6, '通知をつながない', MODULE, '        self?.sendEvent(speechEvent, body)\n', ''],
  [3, 'end を送らない send', ENGINE, '    onEvent?(event)\n', '    if type != "end" { onEvent?(event) }\n'],
  [3, '動いている間も音声セッションを放す', ENGINE, '      if self.run == nil { self.deactivateAudioSession() }\n', '      self.deactivateAudioSession()\n'],
  [3, '音声セッションを持っている印の初めの値を true にする', ENGINE, 'private var holdsAudioSession = false', 'private var holdsAudioSession = true'],
  [3, '止めている印の初めの値を true にする（stop が効かない）', ENGINE, 'var stopping = false', 'var stopping = true'],
  [3, '欄の初期化で音声セッションを有効にする', ENGINE, '  private var run: Run?\n', '  private var run: Run?\n  private let warmUp: Void? = try? AVAudioSession.sharedInstance().setActive(true)\n'],
  [3, '使わない欄を足す', ENGINE, '  private var run: Run?\n', '  private var run: Run?\n  private var lastTranscript = ""\n'],
  [6, '背面へ回っても止めない', MODULE, '    OnAppEntersBackground {\n      self.speech.interrupt()\n    }\n', '    OnAppEntersBackground {\n    }\n'],
];

/** 検査が元の文で通り、壊した文のどれでも落ちる */
function checkWithBreaks(checks, source, breaks) {
  Object.entries(checks).forEach(([name, check], index) => {
    test(name, () => {
      check(source);
      const mine = breaks.filter((b) => b[0] === index);
      assert.ok(mine.length >= 1, 'この検査を落とす壊し方が無い');
      for (const [, how, file, from, to] of mine) {
        assert.equal(count(source[file], from), 1, `壊す場所が1か所でない：${how}`);
        assert.throws(() => check({ ...source, [file]: source[file].replace(from, () => to) }), assert.AssertionError, `壊しても落ちない：${how}`);
      }
    });
  });
}
checkWithBreaks(Object.fromEntries(Object.entries(SWIFT_CHECKS).map(([k, v]) => [`Swift：${k}`, v])), SWIFT, SWIFT_BREAKS);

test('ios/ の中身は4ファイルだけ（下の階層・Objective-C も Build に入る）', () => assert.deepEqual(IOS_FILES, [RECOGNIZER, PODSPEC, ENGINE, MODULE].sort()));

checkWithBreaks({
  'podspec は、説明の文のほかはこの形だけ（依存は ExpoModulesCore だけ）'(s) {
    assert.equal(flat(s[PODSPEC].replace(/^ {2}s\.(summary|description) .*$/gm, '')), flat(`
      Pod::Spec.new do |s|
        s.name = 'TabirateOnDeviceSpeech'
        s.version = '1.0.0'
        s.author = ''
        s.homepage = 'https://docs.expo.dev/modules/'
        s.platforms = {
          :ios => '16.4'
        }
        s.source = { git: '' }
        s.static_framework = true
        s.dependency 'ExpoModulesCore'
        s.frameworks = 'Speech', 'AVFoundation'
        s.pod_target_xcconfig = {
          'DEFINES_MODULE' => 'YES',
        }
        s.source_files = "**/*.{h,m,mm,swift,hpp,cpp}"
      end`));
  },
}, { [PODSPEC]: read(`ios/${PODSPEC}`) }, [
  [0, '別の依存を足す', PODSPEC, "  s.dependency 'ExpoModulesCore'\n", "  s.dependency 'ExpoModulesCore'\n  s.dependency 'ExpoSpeechRecognition'\n"],
  [0, 'ほかの場所のコードも組む', PODSPEC, '  s.source_files = "**/*', '  s.source_files = "../**/*'],
]);

test('設定：module の名前が合っている', () => {
  assert.deepEqual(JSON.parse(read('expo-module.config.json')), { platforms: ['apple'], apple: { modules: ['TabirateOnDeviceSpeechModule'] } });
  assert.match(SWIFT[MODULE], /public class TabirateOnDeviceSpeechModule: Module \{/);
  assert.match(SWIFT[MODULE], /\n\s*Name\("TabirateOnDeviceSpeech"\)/);
});

test('失敗の名前：Swift が送る名前を、入口が画面の種類へ読める', async () => {
  const { normalizeStrictRecognitionError } = await import('./ai-voice-recognition-core.ts');
  const sent = [...new Set([...ENGINE_CODE.matchAll(/"([a-z]+(?:-[a-z]+)+|interrupted|network)"/g)].map((m) => m[1]))].sort();
  assert.deepEqual(Object.fromEntries(sent.map((c) => [c, normalizeStrictRecognitionError(c)])), {
    'audio-capture': 'audio_capture',
    'dictation-disabled': 'language_not_supported',
    interrupted: 'interrupted',
    'language-not-supported': 'language_not_supported',
    network: 'network',
    'no-speech': 'no_speech',
    'not-allowed': 'permission_denied',
    'recognition-failed': 'failed',
    'recognizer-unavailable': 'failed',
  });
});

// ─────────────────────────────── JS の口の作り ───────────────────────────────

const INDEX = 'index.ts';
const JS = Object.fromEntries(readdirSync(HOME, { recursive: true }).map((n) => String(n).replaceAll('\\', '/')).filter((n) => /\.[cm]?[jt]sx?$/.test(n)).sort().map((n) => [n, read(n)]));
const parse = (name, text) => ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);

const JS_CHECKS = {
  '読み込む相手は決めた物だけ（依存の認識・通信へ行く道が無い）'(s) {
    const imports = Object.fromEntries(Object.entries(s).map(([name, text]) => [name, findAll(parse(name, text), (n) =>
      ts.isImportDeclaration(n) || ts.isImportTypeNode(n) || ts.isImportEqualsDeclaration(n) || (ts.isExportDeclaration(n) && n.moduleSpecifier !== undefined)
      || (ts.isCallExpression(n) && (n.expression.kind === ts.SyntaxKind.ImportKeyword || /^(require\w*|eval|fetch)$/.test(n.expression.getText()))),
    ).map((n) => (ts.isImportDeclaration(n) ? n.moduleSpecifier.text : flat(n.getText())))]));
    assert.deepEqual(imports, {
      [INDEX]: ['./src/TabirateOnDeviceSpeech.types', './src/TabirateOnDeviceSpeechModule'],
      'src/TabirateOnDeviceSpeech.types.ts': [],
      'src/TabirateOnDeviceSpeechModule.ts': ['expo', './TabirateOnDeviceSpeech.types', "requireOptionalNativeModule<TabirateOnDeviceSpeechNativeModule>('TabirateOnDeviceSpeech')"],
      'src/TabirateOnDeviceSpeechModule.web.ts': ['expo', './TabirateOnDeviceSpeech.types'],
    });
    for (const [name, text] of Object.entries(s)) {
      const names = findAll(parse(name, text), (n) => ts.isIdentifier(n)).map((n) => n.text);
      assert.deepEqual(names.filter((n) => /^(globalThis|global|window|require|Function|eval|fetch|XMLHttpRequest|WebSocket|NativeModules|TurboModuleRegistry|console)$/.test(n)), [], name);
    }
  },
  'native を始める所は1か所・失敗をのみ込んで別の答えにしない'(s) {
    const index = parse(INDEX, s[INDEX]);
    const nativeCalls = findAll(index, (n) => ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && n.expression.expression.getText() === 'native()').map((n) => flat(n.getText()).slice(0, 48));
    assert.deepEqual(nativeCalls, [
      'native().canRecognizeOnDevice(locale)', 'native().start(session, options.lang)', 'native().stop(session)', 'native().abort(session)',
      "native().addListener('onTabirateOnDeviceSpeech',", 'native().releaseAudioSession()',
    ]);
    // native の部品は `native()` の中だけ・投げた物を捕まえる所が無い・時計で後から始める所が無い
    assert.equal(findAll(index, (n) => ts.isIdentifier(n) && n.text === 'TabirateOnDeviceSpeechModule').length, 3);
    assert.deepEqual(findAll(index, (n) => ts.isTryStatement(n) || (ts.isIdentifier(n) && /^(catch|then|finally|setTimeout|setInterval|queueMicrotask|OnDeviceSpeech|start)$/.test(n.text))).map((n) => n.getText().slice(0, 30)), ['OnDeviceSpeech', 'start', 'start']);
  },
};
const LISTEN = '      if (event.session !== session || event.type !== name) return;\n';
const JS_BREAKS = [
  [0, '対応していない時に、依存の認識（サーバー）を始める', INDEX, LISTEN, `${LISTEN}      if (event.type === 'error' && event.error === 'language-not-supported') void import('expo-speech-recognition').then((m) => m.ExpoSpeechRecognitionModule.start({ lang: 'ja-JP' }));\n`],
  [0, '依存を静的に読む', INDEX, "import type { SpeechEventMap }", "import { ExpoSpeechRecognitionModule } from 'expo-speech-recognition';\nimport type { SpeechEventMap }"],
  [0, '依存の native を名前で取る', 'src/TabirateOnDeviceSpeechModule.ts', "('TabirateOnDeviceSpeech')", "('ExpoSpeechRecognition')"],
  [0, 'native の無い Build の読み込みで投げる形へ戻す', 'src/TabirateOnDeviceSpeechModule.ts', 'export default requireOptionalNativeModule<', 'export default requireNativeModule<'],
  [1, 'error で始め直す', INDEX, LISTEN, `${LISTEN}      if (event.type === 'error') native().start(session, 'ja-JP');\n`],
  [1, 'error で始め直す（自分の口から）', INDEX, LISTEN, `${LISTEN}      if (event.type === 'error') OnDeviceSpeech.start({ lang: 'ja-JP', requiresOnDeviceRecognition: true });\n`],
  [1, '確認が失敗したら true', INDEX, 'return native().canRecognizeOnDevice(locale);', 'return native().canRecognizeOnDevice(locale).catch(() => true);'],
  [1, '確認が投げたら true', INDEX, 'return native().canRecognizeOnDevice(locale);', 'try { return await native().canRecognizeOnDevice(locale); } catch { return true; }'],
];
checkWithBreaks(Object.fromEntries(Object.entries(JS_CHECKS).map(([k, v]) => [`JS の口：${k}`, v])), JS, JS_BREAKS);

test('会話の hook と実行器は、翻訳タブの認識（サーバーへ落ちる道を持つ）を読まない', () => {
  for (const path of ['src/hooks/use-conversation-session.ts', 'src/lib/ai/ai-conversation-runner.ts', 'src/lib/ai/ai-conversation-dev-recognition.ts', 'src/lib/ai/ai-voice-recognition.ts']) {
    const source = parse(path, readFileSync(new URL(path, ROOT), 'utf8'));
    assert.deepEqual(findAll(source, (n) => ts.isStringLiteralLike(n) && /speech-recognition-service/.test(n.text)).map((n) => n.text), [], path);
  }
});

// ─────────────────────────────── JS の口を動かす ───────────────────────────────

const log = [];
const listeners = new Set();
let answer = async () => true;
globalThis.__onDeviceSpeech = (name) => {
  assert.equal(name, 'TabirateOnDeviceSpeech');
  return {
    canRecognizeOnDevice: (...args) => (log.push(['can', ...args]), answer()),
    start: (...args) => log.push(['start', ...args]),
    stop: (...args) => log.push(['stop', ...args]),
    abort: (...args) => log.push(['abort', ...args]),
    releaseAudioSession: (...args) => log.push(['release', ...args]),
    addListener(event, handler) {
      assert.equal(event, 'onTabirateOnDeviceSpeech');
      listeners.add(handler);
      return { remove: () => listeners.delete(handler) };
    },
  };
};
const emit = (event) => [...listeners].forEach((l) => l(event));
const { OnDeviceSpeech, canRecognizeOnDevice } = await import(new URL('index.ts', HOME).href);
const OPTIONS = { lang: 'ja-JP', requiresOnDeviceRecognition: true, interimResults: true, continuous: true, addsPunctuation: true, maxAlternatives: 1 };

test('JS の口：確認は native の答えのまま。拒否・例外の時に true にならない', async () => {
  try {
    assert.equal(await canRecognizeOnDevice('id-ID'), true);
    answer = async () => false;
    assert.equal(await canRecognizeOnDevice('id-ID'), false);
    answer = async () => { throw new Error('rejected'); };
    await assert.rejects(canRecognizeOnDevice('id-ID'), /rejected/);
    answer = () => { throw new Error('thrown'); };
    await assert.rejects(canRecognizeOnDevice('id-ID'), /thrown/);
  } finally {
    answer = async () => true;
  }
});

test('JS の口：native の無い Build でも読み込みは成功し、使った時に失敗する（読み込みで投げると Metro が致命的なエラーにする）', async () => {
  const missing = await import(new URL('index.ts?missing', HOME).href);
  await assert.rejects(missing.canRecognizeOnDevice('ja-JP'), /not in this build/);
  assert.throws(() => missing.OnDeviceSpeech.start(OPTIONS), /not in this build/);
});

test('JS の口：native へ渡すのは番号と locale だけ・番号は始めるたびに変わる・止める口は今の番号', () => {
  log.length = 0;
  OnDeviceSpeech.start(OPTIONS);
  OnDeviceSpeech.stop();
  OnDeviceSpeech.start({ ...OPTIONS, lang: 'en-US' });
  OnDeviceSpeech.abort();
  OnDeviceSpeech.setAudioSessionActiveIOS(false, { notifyOthersOnDeactivation: true });
  const first = log[0][1];
  assert.deepEqual(log, [['start', first, 'ja-JP'], ['stop', first], ['start', first + 1, 'en-US'], ['abort', first + 1], ['release']]);
});

test('JS の口：通知を入口の形に直す・失敗しても native を呼ばない・前の番号の遅れた通知は渡さない・外した後は届かない', async () => {
  log.length = 0;
  const seen = [];
  const subs = ['result', 'error', 'end'].map((name) => OnDeviceSpeech.addListener(name, (event) => seen.push([name, event])));
  OnDeviceSpeech.start(OPTIONS);
  const id = log[0][1];
  emit({ session: id, type: 'result', transcript: '駅', isFinal: false });
  for (const error of ['language-not-supported', 'dictation-disabled', 'recognition-failed', 'network']) emit({ session: id, type: 'error', error, detail: 'x 1' });
  emit({ session: id, type: 'end' });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(seen, [
    ['result', { isFinal: false, results: [{ transcript: '駅' }] }],
    ...['language-not-supported', 'dictation-disabled', 'recognition-failed', 'network'].map((error) => ['error', { error }]),
    ['end', null],
  ]);
  assert.deepEqual(log, [['start', id, 'ja-JP']], '失敗の後に始め直さない');

  seen.length = 0;
  OnDeviceSpeech.start(OPTIONS);
  emit({ session: id, type: 'result', transcript: '古い', isFinal: true });
  emit({ session: id, type: 'end' });
  assert.deepEqual(seen, [], '前の認識の遅れた end が、新しい認識を閉じない');
  emit({ session: id + 1, type: 'end' });
  assert.deepEqual(seen, [['end', null]]);

  subs.forEach((s) => s.remove());
  emit({ session: id + 1, type: 'end' });
  assert.equal(seen.length, 1);
  assert.equal(listeners.size, 0);
});
