import ExpoModulesCore

/// 通知の名前。Expo は、同じ名前を宣言した**全部の module** へ通知を配る（`LegacyEventEmitterCompat.swift`）。
/// 翻訳タブの `expo-speech-recognition` の `result`・`error`・`end` と混ざらないよう、固有の名前を1つだけ使う。
private let speechEvent = "onTabirateOnDeviceSpeech"

/// 会話の翻訳（PX-04 案B）の、端末の中だけの音声認識。JS から渡せるのは、認識の番号と locale だけ。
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

    /// この locale を端末の中で認識できるか（始めない・許可を求めない）。始める時と同じ `make(for:)` の答え
    AsyncFunction("canRecognizeOnDevice") { (locale: String) -> Bool in
      return TabirateOnDeviceRecognizer.make(for: locale) != nil
    }.runOnQueue(self.speech.queue)

    /// 結果・失敗・終わりは、通知で `session` の番号つきで返す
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
}
