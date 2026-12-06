/**
 * PX-04 案B（A1・A2 の入口）：AI 音声翻訳の「厳格な端末内の音声認識」。`expo-speech-recognition` を、**端末内の認識だけ**で動かす入口。
 * 純粋な判定は `ai-voice-recognition-core.ts`（ここは、native の読み込み・購読・AVAudioSession の後片付け・待ち時間だけ）。設計 `PX04案B_AI音声翻訳とH-X09暫定枠_設計_2026-12-06` §2-3・§2-4。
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
 * ■ 呼び出し側（A5・A6）が知っておくこと
 *  - `startStrictRecognition` の `{ ok: true }` は「開始を**要求した**」で、「認識が始まった」ではない。権限が無い・native が locale を知らない・端末内のモデルが無い、は
 *    **その後**に `error`（と `end`）で届く。`error` を伴わない `end` もありうる。**終わりは `end`（`onEnd`）で扱う**。
 *  - native のイベント（`result`・`error`・`end`）は、`expo-speech-recognition` を使う全部の場所へ同じ物が届き、**どの認識の物かを区別できない**。
 *    翻訳タブの認識（`speech-recognition-service.ts`）と、この入口の認識を、**同時に動かさない**。画面を離れる・タブを替える時（blur）は、A5 が必ず
 *    `abortStrictRecognition()` を呼ぶ（呼ばないと、相手の認識の `end` が、ここのセッションを閉じる）。
 *  - 新しい開始・断られた開始は、動いている前のセッションを**先に畳む**（前のセッションの `onEnd` は呼ばない＝呼び出し側が、自分で新しい開始を始めたので分かる）。
 *  - **`stopStrictRecognition()` の後は、`onEnd` を待ってから次を始める**。待たずに次を始めると、止めた側の最後の確定結果を捨てる
 *    （次の開始が前のセッションを `abort` で畳む）うえに、止めた側の `end` と `abort` の `end` が重なって届く窓（下の「範囲」）を開く。
 *
 * ■ 古い `end` が新しいセッションを閉じない（native の `abort` は `error: aborted` と `end` を**後から**送る。`ExpoSpeechRecognitionModule.swift` の `abort`・`ExpoSpeechRecognizer.swift` の `reset`）
 *  - イベントに世代の印が無いので、`abort` した後は、その `end`（または上限 `STRICT_END_WAIT_MS`）が来るまで**新しい購読を付けない**・次の `start` を呼ばない（`closing`）。
 *  - `stop` は購読を付けたまま `end` を待つ（最後の確定結果が来るため）。`end` が `STRICT_STOP_WATCHDOG_MS` までに来ない時は見切って `abort` で畳む
 *    （その `end` 待ちの間に離脱・次の開始が入ったら、解放だけして `onFinal`・`onEnd` は呼ばない）。
 *  - 範囲：**実機で確かめていない**。上限を超えて遅れた `end`・`stop` の `end` が JS へ届く前に次の開始が入り、`abort` の `end` と**2回**届く場合（Swift の読みでは狭い時間の窓）は、
 *    新しいセッションを JS の上で閉じてしまうのを**防げない**。その後 `activeSession` が無いので `stop`・`abort` は動いているセッションを見つけられないが、
 *    `abortStrictRecognition()` は（`start` を出した後で `abort` の `end` を確かめていなければ）native の `abort` を出すので、**画面を離れた時にはマイクが必ず止まる**（`nativeMayBeRunning`）。
 *
 * ■ AVAudioSession：認識が始まると `playAndRecord` / `measurement` で active になり、package は `setActive(false)` を呼ばない。
 *   直後の読み上げが小さくなる・マイクの表示が残るので、`end`・停止・破棄の**どれでも**ここで非活性化する（冪等）。呼び出し側の callback が投げても、解放と `onEnd` は行う。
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
  STRICT_END_WAIT_MS,
  STRICT_STOP_WATCHDOG_MS,
  SYSTEM_STRICT_CLOCK,
  type OnDeviceLocaleProbe,
  type StrictBeginOutcome,
  type StrictClock,
  type StrictGateResult,
  type StrictRecognitionErrorCode,
  type StrictRecognitionOptions,
  type StrictStartResult,
} from './ai-voice-recognition-core';

type SpeechRecognitionNative = typeof import('expo-speech-recognition');
type SpeechModule = SpeechRecognitionNative['ExpoSpeechRecognitionModule'];

/** `addListener` の戻り値。`remove` だけを使う */
type Subscription = { remove: () => void };

/**
 * A2 の差し込み口：locale ごとの端末内の確認。**今は `null`＝確認できない**（今の依存 56.0.3 に、locale を受ける確認が無い）。
 * A2（自作の native。設計 §6-2 A2・別の単位・Human の Build が要る）が入ったら、ここを
 * `(locale) => TabirateOnDeviceSpeech.supportsOnDeviceRecognition(locale)`（`SFSpeechRecognizer(locale:)?.supportsOnDeviceRecognition ?? false`）に替える。
 * **端末の既定の locale の `supportsOnDeviceRecognition()` で代用しない。**
 *
 * **確認の口だけでは、窓が残る**：`start` が端末内の指定（`requiresOnDeviceRecognition`）を付けるか落とすかは、確認の答えではなく、**依存が持つ別の認識器**
 * （`ExpoSpeechRecognitionModule.swift` の `start` が1つだけ持ち、locale が変わるまで**同じ物を使い回す**）の `supportsOnDeviceRecognition` で決まる
 * （`ExpoSpeechRecognizer.swift` 579〜581 行。未対応なら黙って落とし、サーバーの認識になる）。自作の確認が `true` でも、この認識器の答えと一致する保証は無い。
 * だから A2 は、確認の口を足すだけで終えず、**579〜581 行の patch か、自作の認識（依存を使わない）**を、**機内モードの実機確認と一緒に**行う（試験 R-15 が、その行の本文と版を固定している）。
 */
export const onDeviceLocaleProbe: OnDeviceLocaleProbe | null = null;

/** 待ち時間の時計（ゲートの確認の時間切れ・`abort` の `end` 待ち・`stop` の見張り）。試験は `ai-voice-recognition-test-hook.mjs` で偽の時計へ替える */
const recognitionClock: StrictClock = SYSTEM_STRICT_CLOCK;

let nativeModulePromise: Promise<SpeechRecognitionNative | null> | undefined;

/** native を遅延読み込みする（読めない Build では `null`。成否を問わず1回だけ確定させる） */
function loadNative(): Promise<SpeechRecognitionNative | null> {
  if (nativeModulePromise) return nativeModulePromise;
  nativeModulePromise = import('expo-speech-recognition').catch(() => null);
  return nativeModulePromise;
}

// MARK: - 可否の確認（画面用）

/**
 * この言語で、端末内の認識を始められるか（始めない）。結果は始める時のゲートと同じ（OS・言語の表・locale ごとの確認・確認の時間切れ）。
 * 画面（A6）は、`ok: false` の時にその側のボタンを無効にして理由を出す（別の方式へ自動では移らない）。
 */
export function checkStrictRecognitionAvailability(languageCode: string): Promise<StrictGateResult> {
  return gateStrictRecognition({ platform: Platform.OS, languageCode, probe: onDeviceLocaleProbe, clock: recognitionClock });
}

// MARK: - セッション

export type StrictRecognitionCallbacks = {
  /** 認識の途中の文字（補助表示。確定は `onFinal` だけ） */
  onInterim: (text: string) => void;
  /** 確定した文字（断片を全文へ組み立てた物。`continuous` の間、複数回届く） */
  onFinal: (text: string) => void;
  /** 終わった（正常・異常を問わず）。この時点で AVAudioSession は解放済み。`abortStrictRecognition`・次の開始による破棄では呼ばれない */
  onEnd: () => void;
  /** 利用者へ見せる失敗（`aborted`〈利用者の停止〉は来ない）。**この後に、この入口が `start` し直すことは無い** */
  onError: (code: StrictRecognitionErrorCode) => void;
};

type ActiveSession = {
  id: number;
  callbacks: StrictRecognitionCallbacks;
  /** このセッションが `start` を呼んだ native（停止・破棄・解放は、必ずこれへ。後から読み込み直さない） */
  native: SpeechModule;
  /** このセッションの購読（`result`・`error`・`end`）。畳む時に全部外す */
  subscriptions: Subscription[];
  finalAccumulator: TranscriptAccumulatorState;
  /** 直近の途中の文字（final が来ないまま終わった時の救済） */
  lastInterim: string;
  receivedFinal: boolean;
  finished: boolean;
  /** `stop` を native へ渡した（二重の停止を native へ渡さない） */
  stopRequested: boolean;
  /** `stop` の後に `end` が来ない時の見張り */
  stopTimer: unknown;
};

let sessionCounter = 0;
let activeSession: ActiveSession | null = null;
/** 開始の世代。`abortStrictRecognition()` と新しい開始で進み、開始前の await を跨いで変わっていたら `start` しない（離脱の後に遅れて始まらない） */
let startGeneration = 0;
/**
 * 出した `abort` の `end`（または上限）を待っている間の約束。**次の開始は、これが済むまで購読を付けない**（遅れた古い `end` が新しいセッションを閉じるため）。
 * 動いているセッションが無くても待つ（別の破棄が待っている途中で、続けて新しい開始が来ても同じ）。この約束は決して拒否されない。
 */
let closing: Promise<void> = Promise.resolve();
/**
 * `start` を出した native。**`abort` の `end` を確かめるまで、動いているかもしれない物として覚える**（確かめた時だけ外す。時間切れでは外さない）。
 * 古い・別の認識の `end` が、動いているセッションを JS の上だけで閉じた時（その後 `activeSession` が無いので、`stop`・`abort` が native を呼ばない）でも、
 * `abortStrictRecognition()` は、これが残っていれば native の `abort` を出す（画面を離れた時に、マイクが必ず止まる）。
 */
let nativeMayBeRunning: SpeechModule | null = null;
/**
 * 出した `abort` で、その `end`（または上限）をまだ待っている数。待っている間は、`abortStrictRecognition()` が native の `abort` を重ねて出さない
 * （重ねると `end` が複数届き、待ちが済んだ後に、遅れた `end` が次のセッションを閉じる）。
 */
let abortsInFlight = 0;

function removeQuietly(subscription: Subscription | undefined): void {
  try {
    subscription?.remove();
  } catch {
    // 解除の失敗は回復手段が無い。二重解除でも落とさない
  }
}

/** AVAudioSession を非活性化する。冪等（二重・iOS 以外・既に非活性でも例外を投げない） */
function releaseAudioSession(speech: SpeechModule): void {
  if (Platform.OS !== 'ios') return;
  try {
    speech.setAudioSessionActiveIOS(false, { notifyOthersOnDeactivation: true });
  } catch {
    // 既に非活性・他が掴んでいる等で投げうる。回復手段は無い
  }
}

/**
 * セッションを「終わった」状態にする（購読解除・見張りの解除・現在のセッションから外す）。冪等。以後、このセッションの購読の中身は何もしない。
 * native へは何も言わない（停止・破棄・解放は呼び出し側）。
 */
function retire(session: ActiveSession): void {
  session.finished = true;
  if (session.stopTimer !== undefined) {
    recognitionClock.clearTimeout(session.stopTimer);
    session.stopTimer = undefined;
  }
  const subscriptions = session.subscriptions;
  session.subscriptions = [];
  for (const subscription of subscriptions) removeQuietly(subscription);
  if (activeSession?.id === session.id) activeSession = null;
}

/** 解放して `onEnd` を呼ぶ。final が来ないまま終わったが途中の文字はあった時は、最後の途中の文字を確定として拾う（話した文字が消えないように） */
function concludeSession(session: ActiveSession): void {
  try {
    if (!session.receivedFinal && session.lastInterim.trim() !== '') session.callbacks.onFinal(session.lastInterim);
  } finally {
    // 呼び出し側の callback が投げても、解放と `onEnd` は行う（マイクの表示・読み上げの音量が残らないように）
    releaseAudioSession(session.native);
    session.callbacks.onEnd();
  }
}

/** native が自分で終えた（`end`）・`stop()` が投げた：購読解除・解放・`onEnd` を1回だけ行う */
function finishSession(session: ActiveSession): void {
  if (session.finished) return;
  retire(session);
  concludeSession(session);
}

/**
 * native の `abort` を出して、その `end`（または `STRICT_END_WAIT_MS`）まで `closing` を保つ。`end` の購読は**このセッションの購読とは別**（1回きり・終われば外す）。
 * `abort` が投げた時は、既に止まっている（`end` は来ない）ので待たない。
 */
function abortNativeAndWaitForEnd(speech: SpeechModule): void {
  let release: (() => void) | undefined;
  const waited = new Promise<void>((resolve) => {
    release = resolve;
  });
  // `abort` を呼ぶ前に約束を登録する（`abort` の中から別の破棄・開始が呼ばれても、この待ちを見る）
  closing = Promise.all([closing, waited]).then(() => undefined);
  abortsInFlight += 1;

  let done = false;
  let timer: unknown;
  let oneShot: Subscription | undefined;
  const finish = (): void => {
    if (done) return;
    done = true;
    abortsInFlight -= 1;
    recognitionClock.clearTimeout(timer);
    removeQuietly(oneShot);
    release?.();
  };
  // `end` が届いた時だけ「止まったことを確かめた」とする（時間切れ・`abort` が投げた時は、動いているかもしれないまま残す）
  const confirmedEnd = (): void => {
    if (done) return;
    if (nativeMayBeRunning === speech) nativeMayBeRunning = null;
    finish();
  };
  try {
    oneShot = speech.addListener('end', confirmedEnd);
    timer = recognitionClock.setTimeout(finish, STRICT_END_WAIT_MS);
    speech.abort();
  } catch {
    finish();
  }
}

/**
 * `stop` の後に `end` が来なかった：native を `abort` で畳み、その `end`（または上限）を待ってから、解放して `onEnd` を呼ぶ。
 * ただし、その待ちの間に `abortStrictRecognition()` か次の開始が入ったら、このセッションは破棄された物として扱う（解放だけ。`onFinal`・`onEnd` は呼ばない）。
 * 呼ぶと、画面を離れた後に確定の文字が呼び出し側（A5）へ届き、中継へ送られうる。
 */
async function giveUpWaitingForEnd(session: ActiveSession): Promise<void> {
  if (session.finished) return;
  const generationAtGiveUp = startGeneration;
  retire(session);
  abortNativeAndWaitForEnd(session.native);
  await closing;
  if (generationAtGiveUp !== startGeneration) {
    releaseAudioSession(session.native);
    return;
  }
  concludeSession(session);
}

/**
 * 認識を始める。始められた時だけ `{ ok: true, locale }`（**「開始を要求した」であって「始まった」ではない**。権限・locale の不明などは後で `error`・`end` で届く）。
 * 始めない理由は `{ ok: false, reason }`（**`reason` に応じて別の方式へ自動では移らない**）。
 * 動いている前のセッションは、始める前に畳む（前のセッションの `end` を待ってから）。**断られた開始でも畳む**（別の言語の認識が動いたままにならない）。
 * 開始前に `abortStrictRecognition()` か次の開始が入ったら `cancelled`（`onEnd` は呼ばれない）。
 */
export async function startStrictRecognition(
  languageCode: string,
  callbacks: StrictRecognitionCallbacks,
): Promise<StrictStartResult> {
  startGeneration += 1;
  const generationAtEntry = startGeneration;

  const result = await runStrictRecognitionStart(
    {
      platform: Platform.OS,
      probe: onDeviceLocaleProbe,
      clock: recognitionClock,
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
          native: speech,
          subscriptions: [],
          finalAccumulator: EMPTY_TRANSCRIPT_ACCUMULATOR,
          lastInterim: '',
          receivedFinal: false,
          finished: false,
          stopRequested: false,
          stopTimer: undefined,
        };
        activeSession = session;
        const isCurrent = () => activeSession?.id === session.id && !session.finished;

        session.subscriptions = [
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
            finishSession(session);
          }),
        ];

        try {
          speech.start(options);
        } catch (error) {
          retire(session);
          releaseAudioSession(speech);
          throw error; // core が `start_failed` にする（やり直さない）
        }
        nativeMayBeRunning = speech;
        return 'started';
      },
    },
    languageCode,
  );

  // 断られた・始められなかった開始でも、動いている前のセッションを畳む（別の言語の認識が動いたままにならない）。
  // ただし、後から別の開始・離脱が入っていたら、それが前のセッションの扱いを決める（古い呼び出しが、後から始まった生きているセッションを壊さない）
  if (!result.ok && generationAtEntry === startGeneration) await abortActiveSession();
  return result;
}

/**
 * 認識を止め、その時点までの確定結果を受け取る（`end` で畳む）。冪等。動いていなければ・既に止めていれば何もしない。
 * `end` が `STRICT_STOP_WATCHDOG_MS` までに来ない時は見切って畳む（`abort`・解放・`onEnd`）。
 * **呼び出し側は、`onEnd` を待ってから次を始める**（待たずに始めると、次の開始が前のセッションを `abort` し、最後の確定結果を捨てる）。
 */
export async function stopStrictRecognition(): Promise<void> {
  const session = activeSession;
  if (!session || session.finished || session.stopRequested) return;
  session.stopRequested = true;
  session.stopTimer = recognitionClock.setTimeout(() => {
    giveUpWaitingForEnd(session).catch((error: unknown) => {
      // 呼び出し側の callback（`onFinal`・`onEnd`）が投げた。解放と `onEnd` は済んでいる。タイマーの中なので受け手が無い：
      // 握りつぶさず、既存の層（`speech-recognition-service.ts`）と同じく `console.warn` で記録する
      console.warn('[StrictRecognition] a callback threw while closing a stopped session', error);
    });
  }, STRICT_STOP_WATCHDOG_MS);
  try {
    session.native.stop();
  } catch {
    // `stop()` が投げた時は `end` が来ない。ここで畳まないと AVAudioSession が active のまま残る
    finishSession(session);
  }
}

/**
 * 認識を即座に破棄する（確定結果を待たない・`onEnd` は呼ばない）。冪等。画面を離れる時に使う。
 * 開始前（`startStrictRecognition` の await 中）の要求も失効させる。native の `end`（または上限）が来るまで戻らない。
 * **動いているセッションが無くても、`start` を出した後で `abort` の `end` を確かめていなければ、native の `abort` を出す**
 * （古い・別の認識の `end` で JS だけが先に閉じた時も、離れた後にマイクが動いたままにならない）。`abort` を確かめた後の2回目からは native を呼ばない。
 */
export async function abortStrictRecognition(): Promise<void> {
  startGeneration += 1;
  await abortActiveSession(true);
}

/**
 * 動いているセッションの破棄（世代は進めない）。`startStrictRecognition` が直前のセッションを畳むのにも使う。
 * native の `abort` を出し、その `end`（または上限）を待ってから AVAudioSession を解放して戻る。
 * 動いているセッションが無くても、別の破棄の `end` 待ちが残っていれば、それが済むまで戻らない。
 * `forceNative`（`abortStrictRecognition()` だけが付ける）：動いているセッションが無くても、`nativeMayBeRunning` があれば native の `abort` を出す。
 */
async function abortActiveSession(forceNative = false): Promise<void> {
  const session = activeSession;
  if (session) {
    retire(session);
    abortNativeAndWaitForEnd(session.native);
    await closing;
    releaseAudioSession(session.native);
    return;
  }
  // 別の `abort` の `end` を待っている最中は、重ねて出さない（その `abort` が native を止める。待ちは下の `closing`）
  const speech = forceNative && abortsInFlight === 0 ? nativeMayBeRunning : null;
  if (speech) {
    abortNativeAndWaitForEnd(speech);
    await closing;
    releaseAudioSession(speech);
    return;
  }
  await closing;
}
