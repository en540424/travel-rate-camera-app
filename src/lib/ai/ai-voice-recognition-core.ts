/**
 * PX-04 案B（A1）：AI 音声翻訳の「厳格な端末内の音声認識」の**純粋な判定**。react-native・native・通信を import しない
 * （`node --test` から読める。ネイティブを呼ぶ入口は `ai-voice-recognition.ts`）。設計 `PX04案B_AI音声翻訳とH-X09暫定枠_設計_2026-12-06` §2-3・§2-4・§3・§6-2 A1〜A3。
 *
 * ■ 守ること（H-X03「未承認のクラウド音声認識へ行かない」を、構造で）
 *  1. 認識の開始に `requiresOnDeviceRecognition: true` を**必ず**付ける。`false` になる道・引数で変える道を作らない（`buildStrictRecognitionOptions`）。
 *  2. **選んだ locale ごとに**端末内の対応の確認（A2）が `true` を返した時だけ始める。`false`・確認できない・例外・`true` 以外の値は始めない（`gateStrictRecognition`）。
 *  3. 始められない時に、**別の方式へ黙って行かない**（クラウドの認識・音声の中継・`requiresOnDeviceRecognition: false` でのやり直し）。
 *     始めない理由を返すだけ。始める呼び出しは**1回だけ**で、失敗しても繰り返さない（`runStrictRecognitionStart`）。
 *
 * ■ なぜ locale ごとの確認が要るか（依存 `expo-speech-recognition` 56.0.3 の native の読み〈導入済みのソース〉）
 *  - `ExpoSpeechRecognizer.swift:579-581`：その locale の recognizer が端末内に未対応だと、`requiresOnDeviceRecognition: true` を**黙って付けず**、
 *    サーバーの認識になる。だから `true` を渡すだけでは足りない。
 *  - `supportsOnDeviceRecognition()`・`isRecognitionAvailable()` は引数が無く、**端末の既定の locale** の recognizer（`SFSpeechRecognizer()`）で答える。
 *    選んだ locale の答えではないので、確認に使わない。`getSupportedLocales().installedLocales` も iOS では `locales` と同じ（端末内の印ではない）。
 *  → **今の依存には、locale ごとの端末内の確認が無い**。A2（自作の native。Human の Build が要る別の単位）が入るまで、確認は「できない」を返し、**この入口は始めない**。
 */
import {
  isConversationSpeechLocale,
  resolveConversationSpeechLocale,
  type ConversationSpeechLocale,
} from '@/config/speech-locales';

// MARK: - 開始のオプション（`requiresOnDeviceRecognition` は常に true）

/**
 * `ExpoSpeechRecognitionModule.start()` へ渡す物の**全部**（許可の一覧）。足す時は、端末の外へ出る・音声を保存する物（`recordingOptions`・`audioSource`・
 * `androidRecognitionServicePackage` など）を入れない。型で `requiresOnDeviceRecognition` は `true` だけ。
 */
export type StrictRecognitionOptions = Readonly<{
  lang: ConversationSpeechLocale;
  requiresOnDeviceRecognition: true;
  /** 認識の途中の文字を受ける（画面の補助表示。確定は final だけ） */
  interimResults: true;
  /**
   * 続ける。iOS 18 の「疑似 final」の回避策で `continuous: false` だと話の途中で終わる不具合の対処（`speech-recognition-service.ts` の `invokeStart` の注と同じ原因）。
   * 区切りは、呼び出し側（A5）が final・無音・ボタンで決める
   */
  continuous: true;
  addsPunctuation: true;
  maxAlternatives: 1;
}>;

/**
 * 開始のオプションを組み立てる。**引数は locale だけ**（`requiresOnDeviceRecognition` を変える引数・上書きの展開を持たない）。
 * 会話の表（`CONVERSATION_SPEECH_LOCALES`）に無い locale は `RangeError`（`pt-PT` など別の地域を渡させない）。返す物は凍結する。
 */
export function buildStrictRecognitionOptions(locale: ConversationSpeechLocale): StrictRecognitionOptions {
  if (!isConversationSpeechLocale(locale)) {
    // 画面に出ない内部の例外（日本語の直書きを増やさない）。ゲートを通った locale だけがここへ来る
    throw new RangeError('locale is not in the conversation speech locale table');
  }
  return Object.freeze({
    lang: locale,
    requiresOnDeviceRecognition: true,
    interimResults: true,
    continuous: true,
    addsPunctuation: true,
    maxAlternatives: 1,
  } as const);
}

// MARK: - 端末内の対応の確認（A2 の型）と可否の判定

/**
 * locale ごとの端末内の確認（A2・native）の型。**`true` を返した時だけ**「その locale は端末内で認識できる」と読む
 * （`SFSpeechRecognizer(locale: Locale(identifier: locale))?.supportsOnDeviceRecognition`）。同期でも非同期でもよい。投げた・拒否された時は「確認できない」。
 * 今の依存（56.0.3）にこの確認は無い（上の注）。
 */
export type OnDeviceLocaleProbe = (locale: string) => boolean | Promise<boolean>;

export type OnDeviceSupportJudgement = 'supported' | 'unsupported' | 'unverified';

/**
 * 確認の戻り値を読む。**`true`（真偽値そのもの）だけが `supported`**。`false` は `unsupported`。
 * それ以外（`undefined`・`null`・`'true'`・`1`・オブジェクトなど）は `unverified`（確認できない）で、始めない。
 */
export function judgeOnDeviceSupport(raw: unknown): OnDeviceSupportJudgement {
  if (raw === true) return 'supported';
  if (raw === false) return 'unsupported';
  return 'unverified';
}

/** この入口が動く OS。iOS だけ（翻訳タブの音声入力と同じ。Android・Web へ広げない＝端末内の指定の意味と確認の手段が違う） */
export function isStrictRecognitionPlatform(platform: unknown): boolean {
  return platform === 'ios';
}

/** 始めない理由（画面は §3-2 の表の文へ割り当てる。**どれも別の方式への切り替えを意味しない**） */
export type StrictStartRefusal =
  /** iOS 以外 */
  | 'platform_unsupported'
  /** 会話の13言語の表に無い言語コード */
  | 'language_not_defined'
  /** locale ごとの端末内の確認が `false`：この端末では、この言語を端末内で認識できない */
  | 'on_device_unsupported'
  /** 確認できない：確認の関数が無い（今の Build）・投げた・拒否された・`true`/`false` 以外の値 */
  | 'on_device_unverified';

export type StrictGateResult =
  | { ok: true; locale: ConversationSpeechLocale; options: StrictRecognitionOptions }
  | { ok: false; reason: StrictStartRefusal };

/**
 * 始めてよいかを決める（**始める呼び出しはしない**）。順：OS → 言語の表 → locale ごとの端末内の確認。
 * 確認（`probe`）は**表で決めた locale だけ**で呼び、`true` の時だけ `ok: true`（locale とオプションを返す）。`probe` が `null`（確認の手段が無い）なら `on_device_unverified`。
 */
export async function gateStrictRecognition(input: {
  platform: unknown;
  languageCode: unknown;
  probe: OnDeviceLocaleProbe | null;
}): Promise<StrictGateResult> {
  if (!isStrictRecognitionPlatform(input.platform)) return { ok: false, reason: 'platform_unsupported' };

  const locale = resolveConversationSpeechLocale(input.languageCode);
  if (locale === null) return { ok: false, reason: 'language_not_defined' };

  if (typeof input.probe !== 'function') return { ok: false, reason: 'on_device_unverified' };

  let raw: unknown;
  try {
    raw = await input.probe(locale);
  } catch {
    return { ok: false, reason: 'on_device_unverified' };
  }

  const judgement = judgeOnDeviceSupport(raw);
  if (judgement === 'unsupported') return { ok: false, reason: 'on_device_unsupported' };
  if (judgement !== 'supported') return { ok: false, reason: 'on_device_unverified' };

  return { ok: true, locale, options: buildStrictRecognitionOptions(locale) };
}

// MARK: - 開始（1回だけ・やり直さない）

/** 入口（`ai-voice-recognition.ts`）の `begin` の結果。`started` 以外は認識が始まっていない */
export type StrictBeginOutcome = 'started' | 'cancelled' | 'native_unavailable';

export type StrictStartFailure = StrictStartRefusal | 'native_unavailable' | 'start_failed' | 'cancelled';

export type StrictStartResult = { ok: true; locale: ConversationSpeechLocale } | { ok: false; reason: StrictStartFailure };

/**
 * ゲートを通った時だけ `begin` を**ちょうど1回**呼ぶ。`begin` が投げても、`started` 以外を返しても、**呼び直さない**（別のオプションでも）。
 * 戻りは理由つきの失敗（`start_failed`・`cancelled`・`native_unavailable`）。**この関数は、ゲートを通らない限り native に触れない。**
 */
export async function runStrictRecognitionStart(
  deps: {
    platform: unknown;
    probe: OnDeviceLocaleProbe | null;
    /** 購読を付けて native の `start` を1回呼ぶ唯一の口。渡されたオプションをそのまま使う */
    begin: (options: StrictRecognitionOptions) => StrictBeginOutcome | Promise<StrictBeginOutcome>;
  },
  languageCode: unknown,
): Promise<StrictStartResult> {
  const gate = await gateStrictRecognition({ platform: deps.platform, languageCode, probe: deps.probe });
  if (!gate.ok) return gate;

  let outcome: StrictBeginOutcome;
  try {
    outcome = await deps.begin(gate.options);
  } catch {
    return { ok: false, reason: 'start_failed' };
  }
  if (outcome === 'started') return { ok: true, locale: gate.locale };
  if (outcome === 'cancelled' || outcome === 'native_unavailable') return { ok: false, reason: outcome };
  return { ok: false, reason: 'start_failed' };
}

// MARK: - 認識中のエラー

/** 画面が扱う認識のエラー。**どれも、再び始める・別の方式へ移る理由にしない**（入口は error の後に `start` を呼ばない） */
export type StrictRecognitionErrorCode =
  | 'permission_denied'
  /** native が locale を認識できない（端末内のモデルが無い場合を含む）。設定でのダウンロードの案内だけを出す（自動でサーバーの認識にしない） */
  | 'language_not_supported'
  | 'no_speech'
  | 'audio_capture'
  | 'interrupted'
  /**
   * 端末内の指定では本来出ない。出たら、外へ出る認識の道に入っている疑い（機内モードの実機の確認で見る）
   */
  | 'network'
  | 'failed';

/** native のエラーコード → 画面向け。`aborted`（利用者の停止）は呼び出し側で捨てる（ここへ渡さない） */
export function normalizeStrictRecognitionError(nativeCode: unknown): StrictRecognitionErrorCode {
  switch (nativeCode) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'permission_denied';
    case 'language-not-supported':
      return 'language_not_supported';
    case 'no-speech':
    case 'speech-timeout':
      return 'no_speech';
    case 'audio-capture':
      return 'audio_capture';
    case 'interrupted':
      return 'interrupted';
    case 'network':
      return 'network';
    default:
      return 'failed';
  }
}
