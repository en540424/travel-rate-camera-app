/**
 * 翻訳言語コード → 音声認識(STT) locale / 読み上げ(TTS) 言語 の解決。
 *
 * **react-native・nativeモジュール・`@/`エイリアスを一切importしない。**
 * `node --test`から直接importして検証できる状態を保つため（`text-translation-core.ts`と同じ規律）。
 *
 * ■ 最重要の原則: 静的表は「候補」であって対応言語の正本ではない
 *   - 翻訳の対応言語の正本 … 実機の`getSupportedLanguages()`（`modules/translation`）
 *   - 音声認識の対応言語の正本 … 実機の`getSupportedLocales()`（`expo-speech-recognition`）
 *   - 読み上げの対応voiceの正本 … 実機の`getAvailableVoicesAsync()`（`expo-speech`）
 *
 *   **この3つは別々の集合**であり、「翻訳はできるが音声認識はできない言語」が存在しうる。
 *   そのため本ファイルの表は候補を作るだけで、採否は必ず実機の一覧との突き合わせで決める。
 *   ここに無いコードが来ても壊れず、言語subtag一致のフォールバックで拾う
 *   （`translation-language-names.ts`が「一覧を持たない」のと同じ考え方）。
 *
 * ■ 翻訳stateへは一切書き戻さない
 *   解決は「現在選択されているsource/targetを読む → localeを派生する」の一方向のみ。
 *   解決結果でsource/target言語stateを書き換えてはならない（既存の実機合格仕様）。
 */

/**
 * 翻訳言語コード → 音声認識locale候補。
 *
 * `SFSpeechRecognizer`の対応localeは地域付き（`en-US`等）であるため、
 * 翻訳側の言語コード（`en`等）をそのまま使わず地域付き候補へ広げる。
 * ここに無いコードは`resolveSpeechLocale`が言語subtag一致で拾う。
 */
const SPEECH_LOCALE_CANDIDATES: Readonly<Record<string, string>> = {
  en: 'en-US',
  ja: 'ja-JP',
  ko: 'ko-KR',
  th: 'th-TH',
  // Apple Translation側も`zh-Hant`→`zh-TW`へ正規化する（実機確認済み。translation-language-names.ts参照）
  'zh-Hant': 'zh-TW',
  'zh-Hans': 'zh-CN',
};

/**
 * 翻訳言語コード → 読み上げ言語候補。
 *
 * `expo-speech`の`language`はBCP-47をそのまま受け付けるため、STTと違い地域付きへ広げる必要がない。
 * script subtag形式（`zh-Hant`/`zh-Hans`）だけはvoice解決に失敗しうるので地域付きへ寄せる。
 */
const TTS_LANGUAGE_CANDIDATES: Readonly<Record<string, string>> = {
  'zh-Hant': 'zh-TW',
  'zh-Hans': 'zh-CN',
};

/**
 * locale識別子を比較用に正規化する。
 *
 * Foundationの`Locale.identifier`はICU正準形のため`en_US`のようにアンダースコアで
 * 返ることがある一方、BCP-47表記は`en-US`である。**どちらで来ても取りこぼさない**ように
 * 区切りを`-`へ揃え、大文字小文字も無視する。
 * （ここを厳密一致にすると、対応しているのにマイクが無言で無効化される事故になる）
 */
export function normalizeLocale(locale: string): string {
  return locale.replace(/_/g, '-').toLowerCase();
}

/** 言語subtag（最初の区切りまで）を取り出す。`zh-Hant`→`zh`、`en-US`→`en` */
export function getLanguageSubtag(code: string): string {
  return normalizeLocale(code).split('-')[0] ?? '';
}

/** 翻訳言語コードに対する音声認識locale候補。表に無ければコード自身を候補とする */
export function getSpeechLocaleCandidate(languageCode: string): string {
  return SPEECH_LOCALE_CANDIDATES[languageCode] ?? languageCode;
}

/** 翻訳言語コードに対する読み上げ言語候補。表に無ければコード自身を候補とする */
export function getTtsLanguageCandidate(languageCode: string): string {
  return TTS_LANGUAGE_CANDIDATES[languageCode] ?? languageCode;
}

/**
 * 音声認識localeの解決結果。
 * `unsupported`のときはマイクを無効化する（言語選択自体は変更しない）。
 */
export type SpeechLocaleResolution =
  | { status: 'exact'; locale: string }
  | { status: 'fallback'; locale: string }
  | { status: 'unsupported' };

/**
 * 現在のsource言語から音声認識localeを決める。
 *
 * 1. 候補localeを得る（静的表 → 無ければコード自身）
 * 2. 実機の`supportedLocales`と完全一致すれば採用（`exact`）
 * 3. 無ければ言語subtagが一致する最初のlocaleへフォールバック（`fallback`）
 * 4. それも無ければ`unsupported`（この言語ではSTTを提供しない）
 *
 * **返す`locale`は必ず実機一覧に入っていた文字列そのもの**（正規化前の原文字列）。
 * 正規化した文字列を渡すと、端末が`en_US`形式で持っている場合に一致しなくなるため。
 *
 * `supportedLocales`が空（取得失敗・非対応環境）のときは常に`unsupported`。
 * 推測で候補localeを渡して実行時に失敗させない。
 */
export function resolveSpeechLocale(
  languageCode: string | null | undefined,
  supportedLocales: readonly string[],
): SpeechLocaleResolution {
  if (languageCode == null || languageCode === '') return { status: 'unsupported' };
  const list = supportedLocales ?? [];
  if (list.length === 0) return { status: 'unsupported' };

  const candidate = normalizeLocale(getSpeechLocaleCandidate(languageCode));

  const exact = list.find((locale) => normalizeLocale(locale) === candidate);
  if (exact !== undefined) return { status: 'exact', locale: exact };

  const subtag = getLanguageSubtag(languageCode);
  if (subtag !== '') {
    const sameLanguage = list.find((locale) => getLanguageSubtag(locale) === subtag);
    if (sameLanguage !== undefined) return { status: 'fallback', locale: sameLanguage };
  }

  return { status: 'unsupported' };
}

/**
 * 読み上げvoiceの解決に使う最小形。`expo-speech`の`Voice`から必要な分だけを受け取る。
 *
 * `quality`は`expo-speech`の`VoiceQuality`（`'Default' | 'Enhanced'`）を文字列として受ける。
 * ここで型を輸入しない（本ファイルはnativeモジュールを一切importしない規律のため）。
 * optionalにしているのは、呼び出し元が古い形（quality無し）を渡しても既存の言語解決
 * （`resolveTtsVoiceLanguage`）が壊れないようにするため。
 */
export type VoiceLike = { identifier: string; name?: string; language: string; quality?: string };

/**
 * 読み上げvoiceの解決結果。
 * `unsupported`のときはスピーカーを無効化し、Humanへ明示エラーを出す
 * （**別言語のvoiceで代読しない**。無音で失敗させるのも不可）。
 */
export type TtsVoiceResolution =
  | { status: 'exact'; language: string }
  | { status: 'subtag'; language: string }
  | { status: 'unsupported' };

/**
 * 現在のtarget言語から読み上げ言語を決める。
 *
 * 1. 候補言語と完全一致するvoiceがあれば採用（`exact`）
 * 2. 無ければ言語subtagが一致するvoiceへフォールバック（`subtag`。`ja`→`ja-JP`等はここで解決される）
 * 3. それも無ければ`unsupported`
 *
 * 返す`language`は**実機のvoiceが持つ言語文字列**。`Speech.speak`の`language`へそのまま渡す
 * （voice identifierを固定せず言語で指定することで、OSが既定の最良voiceを選ぶ）。
 */
export function resolveTtsVoiceLanguage(
  languageCode: string | null | undefined,
  voices: readonly VoiceLike[],
): TtsVoiceResolution {
  if (languageCode == null || languageCode === '') return { status: 'unsupported' };
  const list = voices ?? [];
  if (list.length === 0) return { status: 'unsupported' };

  const candidate = normalizeLocale(getTtsLanguageCandidate(languageCode));

  const exact = list.find((voice) => normalizeLocale(voice.language) === candidate);
  if (exact !== undefined) return { status: 'exact', language: exact.language };

  const subtag = getLanguageSubtag(getTtsLanguageCandidate(languageCode));
  if (subtag !== '') {
    const sameLanguage = list.find((voice) => getLanguageSubtag(voice.language) === subtag);
    if (sameLanguage !== undefined) return { status: 'subtag', language: sameLanguage.language };
  }

  return { status: 'unsupported' };
}

/**
 * 解決済みの読み上げ言語に対して、Enhanced品質のvoiceがあればそのidentifierを返す。
 *
 * `resolveTtsVoiceLanguage`とは独立した別関数にしている。既存関数の戻り値へ
 * `voiceIdentifier`を足すと、`deepEqual`で戻り値全体を検証している既存テストが
 * 全て壊れるため（今回の変更を「voice選択の追加」1点に閉じるための分離）。
 *
 * 優先順位:
 * 1. `resolveTtsVoiceLanguage`が返したlanguageと完全一致 かつ quality === 'Enhanced'
 * 2. 言語subtagが一致 かつ quality === 'Enhanced'
 * 3. どちらも無ければ`undefined`（呼び出し側は`voice`を指定せず`language`のみで話させる）
 *
 * **`undefined`を返した場合、呼び出し側は`voice`キー自体を渡さないこと。**
 * 存在しない/不正なidentifierをiOSの`Speech.speak`へ渡すと無音で失敗しうるため、
 * 「見つかった時だけ指定する」を徹底し、voiceが無い言語では現状（language指定のみ）から
 * 悪化させない。
 */
/**
 * 翻訳言語コード → 読み上げrate（`expo-speech`の`rate`はOS既定速度への倍率。`1.0`が既定）。
 *
 * `rate`の実体はinstalled `expo-speech`のiOS実装で確認済み：
 * `utterance.rate = Float(rate) * AVSpeechUtteranceDefaultSpeechRate`
 * （`node_modules/expo-speech/ios/SpeechModule.swift`）。型定義のコメントを鵜呑みにせず
 * 実ソースで「1.0が絶対値ではなくOS既定への倍率」であることを確認したうえで値を決めている。
 *
 * Human実機確認（2026-08-27）で「日本語はちょうど良いが韓国語は早口すぎて聞き取れない」等、
 * 言語ごとに体感速度差が大きいと判明したための補正表。一律rateでは吸収できないため、
 * 翻訳言語コード単位で個別に持つ。pitchは対象外（今回未変更）。
 */
const TTS_RATE_BY_LANGUAGE: Readonly<Record<string, number>> = {
  ja: 1.0,
  th: 1.0,
  vi: 0.94,
  it: 0.88,
  'zh-Hans': 0.88,
  'zh-Hant': 0.88,
  en: 0.9,
  ko: 0.82,
};

/** 表に無い言語コードのrate。expo-speechの既定（`1.0`＝OS既定速度）と同じにし、悪化させない */
const DEFAULT_TTS_RATE = 1.0;

/**
 * 翻訳言語コードから読み上げrateを決める。表に無ければ`DEFAULT_TTS_RATE`。
 * `resolveTtsVoiceLanguage`と同じ入力（現在のtarget言語コード）を受け取る想定。
 */
export function resolveTtsRate(languageCode: string | null | undefined): number {
  if (languageCode == null || languageCode === '') return DEFAULT_TTS_RATE;
  return TTS_RATE_BY_LANGUAGE[languageCode] ?? DEFAULT_TTS_RATE;
}

export function selectEnhancedVoiceIdentifier(
  resolvedLanguage: string,
  voices: readonly VoiceLike[],
): string | undefined {
  const list = voices ?? [];
  if (list.length === 0) return undefined;

  const normalizedTarget = normalizeLocale(resolvedLanguage);
  const exactEnhanced = list.find(
    (voice) => normalizeLocale(voice.language) === normalizedTarget && voice.quality === 'Enhanced',
  );
  if (exactEnhanced !== undefined) return exactEnhanced.identifier;

  const subtag = getLanguageSubtag(resolvedLanguage);
  if (subtag !== '') {
    const subtagEnhanced = list.find(
      (voice) => getLanguageSubtag(voice.language) === subtag && voice.quality === 'Enhanced',
    );
    if (subtagEnhanced !== undefined) return subtagEnhanced.identifier;
  }

  return undefined;
}

/** voice選択UIの1行分。identifierは表示せず、`name`＋`quality`だけをUIへ渡す */
export type VoiceOption = { identifier: string; name: string; quality?: string };

/**
 * 現在のtarget言語コードに対応するvoice候補一覧を返す（voice選択UI用）。
 *
 * `resolveTtsVoiceLanguage`と同じ判定順序（完全一致→言語subtag一致）で対象言語を絞り込み、
 * その言語に属するvoiceだけを返す。**wrong-language voiceを候補に混入させない**
 * （完全一致が1件でもあればsubtag一致は見ない。既存の`resolveTtsVoiceLanguage`と同じ規律）。
 */
export function listVoiceOptionsForLanguage(
  languageCode: string | null | undefined,
  voices: readonly VoiceLike[],
): VoiceOption[] {
  if (languageCode == null || languageCode === '') return [];
  const list = voices ?? [];
  if (list.length === 0) return [];

  const candidate = normalizeLocale(getTtsLanguageCandidate(languageCode));
  const exactMatches = list.filter((voice) => normalizeLocale(voice.language) === candidate);
  if (exactMatches.length > 0) return exactMatches.map(toVoiceOption);

  const subtag = getLanguageSubtag(getTtsLanguageCandidate(languageCode));
  if (subtag === '') return [];
  return list.filter((voice) => getLanguageSubtag(voice.language) === subtag).map(toVoiceOption);
}

function toVoiceOption(voice: VoiceLike): VoiceOption {
  return { identifier: voice.identifier, name: voice.name ?? voice.identifier, quality: voice.quality };
}

/**
 * 保存済みmanual voice identifierを、現在のvoices一覧に対して検証する。
 *
 * **読み上げ前に必ずこの関数を経由すること。** installed `expo-speech`の`speak()`は
 * 無効なidentifierを渡しても例外をJS側へ返さない（native実装は`AsyncFunction`で
 * `InvalidVoiceException`を投げうるが、JS側の`speak()`はその戻り値のPromiseを
 * `await`も`.catch`もしていないため、呼び出し元へは何も届かず無音・無反応のまま終わる。
 * `node_modules/expo-speech/build/Speech.js`の`speak()`実装と
 * `node_modules/expo-speech/ios/SpeechModule.swift`の`AsyncFunction("speak")`を実ソースで確認済み）。
 * そのため既存の`try/catch`は安全網にならず、**使用前の実在確認が唯一の防御**になる。
 *
 * wrong-language除外: `languageCode`に対応するvoice候補（`listVoiceOptionsForLanguage`）の中に
 * `identifier`が実在する場合だけ採用する。たとえidentifier自体が端末に存在しても、
 * 別言語向けに保存された値が紛れ込んだ場合はここで弾かれる。
 */
export function resolveManualVoice(
  languageCode: string | null | undefined,
  identifier: string | null | undefined,
  voices: readonly VoiceLike[],
): VoiceOption | null {
  if (languageCode == null || languageCode === '' || identifier == null || identifier === '') return null;
  const options = listVoiceOptionsForLanguage(languageCode, voices);
  return options.find((voice) => voice.identifier === identifier) ?? null;
}

/** `resolveVoiceSelection`の結果。`speakText`へそのまま渡せる形にしている */
export type VoiceSelectionResult = { language: string; voiceIdentifier: string | undefined };

/**
 * 実際に読み上げへ渡すvoiceを決める単一の入口。
 *
 * manual設定（保存identifier）を優先し、現在のvoices一覧に実在する場合だけ採用する。
 * 未設定、または保存済みidentifierが消失していた場合は、既存の自動選択
 * （`selectEnhancedVoiceIdentifier`によるEnhanced優先。Human実機確認済みの挙動を変更しない）へ
 * fallbackする。
 *
 * **本読み上げ・試聴のどちらもこの関数を経由すること。** 別々に解決ロジックを持つと、
 * 「試聴で聞いた声と実際に読み上げられる声が違う」事故につながる。
 */
export function resolveVoiceSelection(
  languageCode: string | null | undefined,
  manualIdentifier: string | null | undefined,
  voices: readonly VoiceLike[],
): VoiceSelectionResult | null {
  const ttsVoice = resolveTtsVoiceLanguage(languageCode, voices);
  if (ttsVoice.status === 'unsupported') return null;

  const manual = resolveManualVoice(languageCode, manualIdentifier, voices);
  if (manual !== null) return { language: ttsVoice.language, voiceIdentifier: manual.identifier };

  return { language: ttsVoice.language, voiceIdentifier: selectEnhancedVoiceIdentifier(ttsVoice.language, voices) };
}

/**
 * 試聴用の固定サンプル文。翻訳品質の検証ではないため、短く自然な定型文でよい
 * （Human実機確認の対象は「声の質・話速の体感」であり、文面の翻訳精度ではない）。
 * 表に無い言語コードは`en`の文を使う（`resolveTtsRate`の「その他=既定」と同じ考え方）。
 */
const TTS_PREVIEW_SAMPLE_BY_LANGUAGE: Readonly<Record<string, string>> = {
  ja: 'こんにちは。旅を楽しんでください。',
  en: 'Hello. I hope you enjoy your trip.',
  ko: '안녕하세요. 즐거운 여행 되세요.',
  it: 'Ciao. Buon viaggio.',
  th: 'สวัสดี ขอให้เดินทางปลอดภัย',
  vi: 'Xin chào. Chúc bạn có một chuyến đi vui vẻ.',
  'zh-Hans': '你好，祝你旅途愉快。',
  'zh-Hant': '你好，祝你旅途愉快。',
};

/** 翻訳言語コードから試聴サンプル文を得る。表に無ければ英語文にfallbackする */
export function getPreviewSampleText(languageCode: string | null | undefined): string {
  if (languageCode == null || languageCode === '') return TTS_PREVIEW_SAMPLE_BY_LANGUAGE.en;
  return TTS_PREVIEW_SAMPLE_BY_LANGUAGE[languageCode] ?? TTS_PREVIEW_SAMPLE_BY_LANGUAGE.en;
}

// MARK: - 会話用（PX-04 案B・A3）

/**
 * 会話（AI 音声翻訳 案B）で話せる13言語。並びは `AI_RELAY_LANGUAGES`（`src/lib/ai/ai-translation-core.ts`）・中継の `languages.mjs` と同じ
 * （一致は `speech-locales-conversation.test.mjs` が突き合わせる。**このファイルは何も import しない**ので、ここへ写して持つ）。
 */
export const CONVERSATION_LANGUAGES = [
  'ja',
  'en',
  'ko',
  'zh-Hans',
  'zh-Hant',
  'th',
  'es',
  'fr',
  'de',
  'pt',
  'id',
  'vi',
  'it',
] as const;

export type ConversationLanguage = (typeof CONVERSATION_LANGUAGES)[number];

/**
 * 会話用：翻訳言語コード → 音声認識 locale（**13言語・各1つ・地域つき**）。翻訳タブの表（`SPEECH_LOCALE_CANDIDATES`・5言語だけ）とは別に持ち、そちらは変えない。
 *
 * 設計 `PX04案B…設計_2026-12-06` §3-1・§2-3。**`pt` は `pt-BR` だけ**（Apple の端末内の音声入力の一覧は Portuguese (Brazil) だけで、Portugal は無い）。
 * `es` は `es-ES`（一覧には MX・CL・CO・US もある。どの地域を使うかは Human が決める＝今は設計の表の先頭）。
 *
 * **この表は「端末内で認識できる」ことを意味しない**（候補の表）。`id-ID`・`zh-TW` は、Apple の端末内の音声入力の一覧に無い見込みだが、
 * ここでは外さない：可否は、locale ごとの端末内の確認（A2・`ai-voice-recognition-core.ts` の `gateStrictRecognition`）が決める（実機で確かめる。未確認）。
 */
export const CONVERSATION_SPEECH_LOCALES = Object.freeze({
  ja: 'ja-JP',
  en: 'en-US',
  ko: 'ko-KR',
  'zh-Hans': 'zh-CN',
  'zh-Hant': 'zh-TW',
  th: 'th-TH',
  es: 'es-ES',
  fr: 'fr-FR',
  de: 'de-DE',
  pt: 'pt-BR',
  id: 'id-ID',
  vi: 'vi-VN',
  it: 'it-IT',
} as const satisfies Record<ConversationLanguage, string>);

export type ConversationSpeechLocale = (typeof CONVERSATION_SPEECH_LOCALES)[ConversationLanguage];

/**
 * 会話用の認識 locale を決める。**表の locale を返すか、`null`（会話の対象外）だけ**。
 * 翻訳タブの `resolveSpeechLocale` と違い、**端末の一覧への突き合わせも、同じ言語の別の地域への fallback も無い**
 * （`pt` が `pt-PT`、`zh-Hant` が `zh-HK` を拾う事故を作らない）。コードは完全一致だけ（大文字小文字・`_`・地域つき・言語subtagだけは対象外）。
 * `Object.prototype` の名前（`constructor`・`__proto__` など）は拾わない。
 */
export function resolveConversationSpeechLocale(languageCode: unknown): ConversationSpeechLocale | null {
  if (typeof languageCode !== 'string') return null;
  if (!Object.prototype.hasOwnProperty.call(CONVERSATION_SPEECH_LOCALES, languageCode)) return null;
  return CONVERSATION_SPEECH_LOCALES[languageCode as ConversationLanguage];
}

/** 会話用の表にある locale か（`resolveConversationSpeechLocale` が返しうる値だけ） */
export function isConversationSpeechLocale(value: unknown): value is ConversationSpeechLocale {
  return typeof value === 'string' && (Object.values(CONVERSATION_SPEECH_LOCALES) as string[]).includes(value);
}
