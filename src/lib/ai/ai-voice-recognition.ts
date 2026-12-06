/**
 * PX-04 案B（A1・A2 の入口）：AI 音声翻訳の「厳格な端末内の音声認識」。`expo-speech-recognition` を、**端末内の認識だけ**で動かす入口。
 * 純粋な判定は `ai-voice-recognition-core.ts`（ここは、native の読み込み・購読・AVAudioSession の後片付けだけ）。設計 `PX04案B_AI音声翻訳とH-X09暫定枠_設計_2026-12-06` §2-3・§2-4。
 *
 * ■ 翻訳タブの音声入力（`src/lib/speech-recognition-service.ts`）とは**別の入口**。そちらは変えない。この入口は、そちらにある
 *   「端末内で失敗したらサーバーの認識でやり直す」道（`shouldRetryWithServer`・`retryWithServer`）を**持たない**（import もしない）。
 *   同じ理由で、PCM の音声の道（`openVoice`・`voice-audio`・中継の音声の口）・通信のクライアントも import しない（試験が import を一覧で固定する）。
 *
 * ■ 守ること（詳しくは core の冒頭）
 *  - 始める前に、**選んだ locale ごとの端末内の確認**（`onDeviceLocaleProbe`・A2）が `true` を返した時だけ `start` を呼ぶ。
 *    **今の依存（`expo-speech-recognition` 56.0.3）には、その確認が無い**ので、確認は「できない」（`null`）＝**今の Build では、この入口は始めない**。
 *    `supportsOnDeviceRecognition()`・`isRecognitionAvailable()`（端末の既定の locale の答え）・`getSupportedLocales()` を、確認の代わりに使わない（試験が固定する）。
 *  - `start` に渡すオプションは、core がゲートを通した物を**そのまま**渡す（端末内の指定のプロパティ名は、このファイルのコードに出てこない）。
 *  - `start` は**1か所だけ**（購読の中では呼ばない）。error の後に再び `start` しない・別のオプションで始め直さない。
 *  - 権限（マイク・音声認識）は**要求しない**。要求は呼び出し側（A5 の hook）が行う（端末内の指定の時、native は音声認識の権限の確認を飛ばすが、マイクの権限は要る）。
 *    権限が無ければ `permission_denied` の error になる。
 *
 * ■ AVAudioSession：認識が始まると `playAndRecord` / `measurement` で active になり、package は `setActive(false)` を呼ばない。
 *   直後の読み上げが小さくなる・マイクの表示が残るので、`end`・停止・破棄の**どれでも**ここで非活性化する（冪等）。
 */
import { Platform } from 'react-native';

import {
  accumulateFinalTranscript,
  EMPTY_TRANSCRIPT_ACCUMULATOR,
  joinTranscript,
  type TranscriptAccumulatorState,
} from '../speech-transcript-accumulator';
import {
  gateStrictRecognition,
  normalizeStrictRecognitionError,
  runStrictRecognitionStart,
  type OnDeviceLocaleProbe,
  type StrictBeginOutcome,
  type StrictGateResult,
  type StrictRecognitionErrorCode,
  type StrictRecognitionOptions,
  type StrictStartResult,
} from './ai-voice-recognition-core';

type SpeechRecognitionNative = typeof import('expo-speech-recognition');

/** `addListener` の戻り値。`remove` だけを使う */
type Subscription = { remove: () => void };

/**
 * A2 の差し込み口：locale ごとの端末内の確認。**今は `null`＝確認できない**（今の依存 56.0.3 に、locale を受ける確認が無い）。
 * A2（自作の native。設計 §6-2 A2・別の単位・Human の Build が要る）が入ったら、ここを
 * `(locale) => TabirateOnDeviceSpeech.supportsOnDeviceRecognition(locale)`（`SFSpeechRecognizer(locale:)?.supportsOnDeviceRecognition ?? false`）に替える。
 * **端末の既定の locale の `supportsOnDeviceRecognition()` で代用しない。**
 */
export const onDeviceLocaleProbe: OnDeviceLocaleProbe | null = null;

let nativeModulePromise: Promise<SpeechRecognitionNative | null> | undefined;

/** native を遅延読み込みする（読めない Build では `null`。成否を問わず1回だけ確定させる） */
function loadNative(): Promise<SpeechRecognitionNative | null> {
  if (nativeModulePromise) return nativeModulePromise;
  nativeModulePromise = import('expo-speech-recognition').catch(() => null);
  return nativeModulePromise;
}

// MARK: - 可否の確認（画面用）

/**
 * この言語で、端末内の認識を始められるか（始めない）。結果は始める時のゲートと同じ（OS・言語の表・locale ごとの確認）。
 * 画面（A6）は、`ok: false` の時にその側のボタンを無効にして理由を出す（別の方式へ自動では移らない）。
 */
export function checkStrictRecognitionAvailability(languageCode: string): Promise<StrictGateResult> {
  return gateStrictRecognition({ platform: Platform.OS, languageCode, probe: onDeviceLocaleProbe });
}

// MARK: - セッション

export type StrictRecognitionCallbacks = {
  /** 認識の途中の文字（補助表示。確定は `onFinal` だけ） */
  onInterim: (text: string) => void;
  /** 確定した文字（断片を全文へ組み立てた物。`continuous` の間、複数回届く） */
  onFinal: (text: string) => void;
  /** 終わった（正常・異常を問わず）。この時点で AVAudioSession は解放済み */
  onEnd: () => void;
  /** 利用者へ見せる失敗（`aborted`〈利用者の停止〉は来ない）。**この後に、この入口が `start` し直すことは無い** */
  onError: (code: StrictRecognitionErrorCode) => void;
};

type ActiveSession = {
  id: number;
  callbacks: StrictRecognitionCallbacks;
  finalAccumulator: TranscriptAccumulatorState;
  /** 直近の途中の文字（final が来ないまま終わった時の救済） */
  lastInterim: string;
  receivedFinal: boolean;
  finished: boolean;
};

let sessionCounter = 0;
let activeSession: ActiveSession | null = null;
let subscriptions: Subscription[] = [];
/** 開始の世代。`abortStrictRecognition()` で進み、開始前の await を跨いで変わっていたら `start` しない（離脱の後に遅れて始まらない） */
let startGeneration = 0;

function clearSubscriptions(): void {
  for (const subscription of subscriptions) {
    try {
      subscription.remove();
    } catch {
      // 解除の失敗は回復手段が無い。二重解除でも落とさない
    }
  }
  subscriptions = [];
}

/** AVAudioSession を非活性化する。冪等（二重・native 無し・iOS 以外・既に非活性でも例外を投げない） */
async function releaseAudioSession(): Promise<void> {
  if (Platform.OS !== 'ios') return;
  const native = await loadNative();
  if (!native) return;
  try {
    native.ExpoSpeechRecognitionModule.setAudioSessionActiveIOS(false, { notifyOthersOnDeactivation: true });
  } catch {
    // 既に非活性・他が掴んでいる等で投げうる。回復手段は無い
  }
}

/** セッションを終え、購読解除・session 解放・`onEnd` を1回だけ行う */
async function finishSession(session: ActiveSession): Promise<void> {
  if (session.finished) return;
  session.finished = true;
  clearSubscriptions();
  if (activeSession?.id === session.id) activeSession = null;

  // final が来ないまま終わったが途中の文字はあった時、最後の途中の文字を確定として拾う（話した文字が消えないように）
  if (!session.receivedFinal && session.lastInterim.trim() !== '') session.callbacks.onFinal(session.lastInterim);

  await releaseAudioSession();
  session.callbacks.onEnd();
}

/**
 * 認識を始める。始められた時だけ `{ ok: true, locale }`。始めない理由は `{ ok: false, reason }`（**`reason` に応じて別の方式へ自動では移らない**）。
 * 既に動いているセッションがあれば先に破棄する。開始前に `abortStrictRecognition()` が呼ばれたら `cancelled`（`onEnd` は呼ばれない）。
 */
export async function startStrictRecognition(
  languageCode: string,
  callbacks: StrictRecognitionCallbacks,
): Promise<StrictStartResult> {
  startGeneration += 1;
  const generationAtEntry = startGeneration;

  return runStrictRecognitionStart(
    {
      platform: Platform.OS,
      probe: onDeviceLocaleProbe,
      begin: async (options: StrictRecognitionOptions): Promise<StrictBeginOutcome> => {
        const native = await loadNative();
        if (!native) return 'native_unavailable';
        const speech = native.ExpoSpeechRecognitionModule;

        // 確認（probe）を待つ間に、後の開始・離脱が入っていたら、古いこの呼び出しは何もしない。
        // 先にこれを確かめないと、次の `abortActiveSession()` が**後から始まった生きているセッション**を壊す
        if (generationAtEntry !== startGeneration) return 'cancelled';
        await abortActiveSession();
        // 前のセッションを畳む await の間にも、後の開始・離脱が入りうる
        if (generationAtEntry !== startGeneration) return 'cancelled';

        sessionCounter += 1;
        const session: ActiveSession = {
          id: sessionCounter,
          callbacks,
          finalAccumulator: EMPTY_TRANSCRIPT_ACCUMULATOR,
          lastInterim: '',
          receivedFinal: false,
          finished: false,
        };
        activeSession = session;
        const isCurrent = () => activeSession?.id === session.id && !session.finished;

        subscriptions = [
          speech.addListener('result', (event) => {
            if (!isCurrent()) return;
            const transcript = event.results[0]?.transcript ?? '';
            if (event.isFinal) {
              // iOS 18 は「疑似 final」以降、final が断片で複数回届く。全文へ組み立ててから渡す
              session.receivedFinal = true;
              session.finalAccumulator = accumulateFinalTranscript(session.finalAccumulator, transcript);
              session.lastInterim = '';
              callbacks.onFinal(joinTranscript(session.finalAccumulator));
            } else {
              session.lastInterim = transcript;
              callbacks.onInterim(transcript);
            }
          }),
          speech.addListener('error', (event) => {
            if (!isCurrent()) return;
            // 利用者の停止（aborted）は失敗ではない。それ以外は理由を渡すだけで、**ここで始め直さない**（`end` で畳む）
            if (event.error === 'aborted') return;
            callbacks.onError(normalizeStrictRecognitionError(event.error));
          }),
          speech.addListener('end', () => {
            if (!isCurrent()) return;
            void finishSession(session);
          }),
        ];

        try {
          speech.start(options);
        } catch (error) {
          clearSubscriptions();
          activeSession = null;
          await releaseAudioSession();
          throw error; // core が `start_failed` にする（やり直さない）
        }
        return 'started';
      },
    },
    languageCode,
  );
}

/** 認識を止め、その時点までの確定結果を受け取る。冪等。動いていなければ何もしない */
export async function stopStrictRecognition(): Promise<void> {
  const session = activeSession;
  if (!session || session.finished) return;
  const native = await loadNative();
  if (!native) {
    await finishSession(session);
    return;
  }
  try {
    native.ExpoSpeechRecognitionModule.stop();
  } catch {
    // `stop()` が投げた時は `end` が来ない。ここで畳まないと AVAudioSession が active のまま残る
    await finishSession(session);
  }
}

/**
 * 認識を即座に破棄する（確定結果を待たない・`onEnd` は呼ばない）。冪等。画面を離れる時に使う。
 * 開始前（`startStrictRecognition` の await 中）の要求も失効させる。
 */
export async function abortStrictRecognition(): Promise<void> {
  startGeneration += 1;
  await abortActiveSession();
}

/** 動いているセッションの破棄（世代は進めない）。`startStrictRecognition` が直前のセッションを畳むのにも使う */
async function abortActiveSession(): Promise<void> {
  const session = activeSession;
  if (!session) {
    clearSubscriptions();
    return;
  }
  session.finished = true;
  activeSession = null;
  clearSubscriptions();

  const native = await loadNative();
  if (native) {
    try {
      native.ExpoSpeechRecognitionModule.abort();
    } catch {
      // 既に停止済み。冪等の契約上、投げない
    }
  }
  await releaseAudioSession();
}
