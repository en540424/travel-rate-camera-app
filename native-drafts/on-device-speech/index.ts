import type { SpeechEventMap } from './src/TabirateOnDeviceSpeech.types';
import TabirateOnDeviceSpeechModule from './src/TabirateOnDeviceSpeechModule';

/**
 * 会話の翻訳（PX-04 案B）の、端末の中だけの音声認識（iOS 専用）。使うのは `src/lib/ai/ai-voice-recognition.ts` だけ。
 *
 * native の無い Build・Android でも、読み込みでは落ちない。使った時に投げる（入口では「確認できない」になり、始めない）。
 * サーバーの認識に替える口・音声を保存する口は無い（端末内の指定は Swift が必ず付ける。ここから変えられない）。
 */

function native() {
  if (!TabirateOnDeviceSpeechModule) throw new Error('TabirateOnDeviceSpeech is not in this build');
  return TabirateOnDeviceSpeechModule;
}

/** この locale を端末の中で認識できるか（始めない・許可を求めない）。始める時も、同じ Swift の関数が決める */
export async function canRecognizeOnDevice(locale: string): Promise<boolean> {
  return native().canRecognizeOnDevice(locale);
}

/** 今の認識の番号。違う番号の通知（前の認識の、遅れて届いた `end` など）は渡さない */
let session = 0;

/** 入口が `expo-speech-recognition` の module と同じ形で使えるようにした口 */
export const OnDeviceSpeech = {
  /** 使うのは `lang` だけ。`requiresOnDeviceRecognition: true` は、呼び出し側の型の約束として受ける（native へは渡さない＝変えられない） */
  start(options: { readonly lang: string; readonly requiresOnDeviceRecognition: true }): void {
    session += 1;
    native().start(session, options.lang);
  },
  stop(): void {
    native().stop(session);
  },
  /** 動いていなくても `end` が届く */
  abort(): void {
    native().abort(session);
  },
  addListener<K extends keyof SpeechEventMap>(name: K, handler: (event: SpeechEventMap[K]) => void): { remove: () => void } {
    return native().addListener('onTabirateOnDeviceSpeech', (event) => {
      if (event.session !== session || event.type !== name) return;
      const payload: SpeechEventMap[keyof SpeechEventMap] =
        event.type === 'result'
          ? { isFinal: event.isFinal, results: [{ transcript: event.transcript }] }
          : event.type === 'error'
            ? { error: event.error }
            : null;
      handler(payload as SpeechEventMap[K]);
    });
  },
  /** 放すだけ（有効にするのは Swift の開始だけ）。Swift は終わる時に自分で放すので、放せなかった時のもう一度の口 */
  setAudioSessionActiveIOS(_active: false, _options?: { notifyOthersOnDeactivation: boolean }): void {
    native().releaseAudioSession();
  },
};
