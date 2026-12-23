/**
 * Pro+ AI翻訳（テキスト・リアルタイム音声）のアプリ側の純粋ロジック（import 0件・`node --test`で検証）。
 *
 * 設計の正本：Vault `旅レートカメラ_ProPlus中核3機能_技術設計・原価制御_2026-11-04` §4・§6-11・§7。
 * - 既存の端末内翻訳（Apple Translation）とは別のサービス層。既存の翻訳には触れない
 * - **利用量の正はサーバー（tabirate-ai-gateway の台帳）**。アプリは残量を表示するだけで、上限の判定をしない
 *   （再接続・再起動・複数端末で回避されないため。アプリ側で数えた値は信用しない）
 * - 枠の数値（月100回〈2026-12-02 の試算値。以前は200回〉・500文字・音声15分・1回5分 等）はHuman未承認の候補値で、サーバーから届いた値を表示する。
 *   アプリが持つのは入力の事前検査（文字数）だけで、その上限もサーバーの応答で上書きできる
 *
 * 利用者に見せる文（入力の検査・残量・エラーの案内・音声の終了の理由）は、呼び出し側が渡す翻訳関数 `t` で作る
 * （GX-07。ここは `useT`・`getT` を呼ばない。型だけを import するので、実行時の import は 0 件のまま）。
 * 中継から来る `code`・`reason` と比べる文字列と、状態・ログ・送る値は変えない。
 */
import type { MessageKey, TypedTranslator } from '@/i18n';

// ── テキスト ──

export type AiDirection = 'from_ja' | 'to_ja';

export type TextTranslateRequest = {
  text: string;
  direction: AiDirection;
  /** 相手の言語（BCP-47の言語部分。例：en, fr, ko, zh-Hans, th） */
  partnerLang: string;
  /**
   * 訳す元・訳す先（GX-09 U9）。**`AiRelayCaps` が `'any_pair'` の時だけ**画面が付ける（`'ja_pairs'` の今の Build では付かない＝今の要求と同じ）。
   * 付いている時は direction・partnerLang より優先する（日本語を含まない組は direction・partnerLang で表せないため）
   */
  pair?: AiPair;
};

/** 訳す元・訳す先（言語コード）。`TextTranslateRequest.pair`・`VoiceOpenOptions.target` の元 */
export type AiPair = { source: string; target: string };

/**
 * AI翻訳で選べる相手の言語（日本語 ⇄ 相手の言語の双方向）。**中継（tabirate-ai-gateway `src/api/languages.mjs`）の一覧と同じ**で、
 * 照合は大文字小文字を含む完全一致。一覧の外は送る前に止め、中継も `unsupported_language` で断る（成功したふりをしない）。
 * 日本語を含まない組（GX-10）は H-GX06 が未承認のため入れない。
 */
export const AI_PARTNER_LANGS = ['en', 'ko', 'zh-Hans', 'zh-Hant', 'th', 'vi', 'fr', 'de', 'es', 'it'] as const;

export function isSupportedPartnerLang(lang: string): boolean {
  return (AI_PARTNER_LANGS as readonly string[]).includes(lang);
}

/**
 * 中継が任意の組（`'any_pair'`）の時に受ける言語の一覧（13言語）。**中継 `src/api/languages.mjs` の `TEXT_LANGUAGES` と同じ並びで完全一致**
 * （GX-10・2026-12-04。食い違いは `ai-language-core.test.mjs` が中継のファイルを読んで見つける）。照合は大文字小文字を含む完全一致。
 * `'ja_pairs'`（今の Build）では使わない
 */
export const AI_RELAY_LANGUAGES = ['ja', 'en', 'ko', 'zh-Hans', 'zh-Hant', 'th', 'es', 'fr', 'de', 'pt', 'id', 'vi', 'it'] as const;

/** 一覧にある言語か（完全一致。文字列でなければ false） */
export function isAiRelayLanguage(code: unknown): boolean {
  return typeof code === 'string' && (AI_RELAY_LANGUAGES as readonly string[]).includes(code);
}

/** 送れる組か：どちらも一覧にあり、同じでない（`'any_pair'` の時の検査。送る前に止める） */
export function isAiRelayPair(pair: unknown): pair is AiPair {
  if (typeof pair !== 'object' || pair === null) return false;
  const { source, target } = pair as Record<string, unknown>;
  return isAiRelayLanguage(source) && isAiRelayLanguage(target) && source !== target;
}

/** 1回の入力の上限の初期値（候補値・H-P3）。サーバーが `max_chars` を返したらそちらを使う。 */
export const DEFAULT_TEXT_MAX_CHARS = 500;

export function countChars(text: string): number {
  return [...text.normalize('NFC')].length;
}

/** 入力の検査で見つかった問題（表示の文は含まない。件数の判定にも使う） */
export type TextRequestIssue = { key: MessageKey; params?: { max: number; count: number } };

export function textRequestIssues(req: TextTranslateRequest, maxChars = DEFAULT_TEXT_MAX_CHARS): TextRequestIssue[] {
  const issues: TextRequestIssue[] = [];
  const n = countChars(req.text.trim());
  if (n === 0) issues.push({ key: 'aiTranslation.validate.empty' });
  if (n > maxChars) issues.push({ key: 'aiTranslation.validate.tooLong', params: { max: maxChars, count: n } });
  // 組が付いている時（`'any_pair'`）は、その組を検査する。付いていない時（今の Build）は今までどおり相手の言語を検査する
  if (req.pair !== undefined ? !isAiRelayPair(req.pair) : !isSupportedPartnerLang(req.partnerLang)) issues.push({ key: 'aiTranslation.validate.partner' });
  return issues;
}

export function validateTextRequest(req: TextTranslateRequest, t: TypedTranslator, maxChars = DEFAULT_TEXT_MAX_CHARS): string[] {
  return textRequestIssues(req, maxChars).map((i) => t(i.key, i.params));
}

/**
 * 中継へ送る訳す元・訳す先（本文の `source`・`target`）。組が付いている時（`'any_pair'`）は検査を通った組だけ（外れは null＝送る前に止める）。
 * 付いていない時（今の Build）は今までどおり direction・partnerLang から（検査はしない＝今と同じ）
 */
export function textLanguagesOf(req: Pick<TextTranslateRequest, 'direction' | 'partnerLang' | 'pair'>): { source: string; target: string } | null {
  if (req.pair !== undefined) return isAiRelayPair(req.pair) ? { source: req.pair.source, target: req.pair.target } : null;
  return req.direction === 'from_ja' ? { source: 'ja', target: req.partnerLang } : { source: req.partnerLang, target: 'ja' };
}

export function languagePair(req: Pick<TextTranslateRequest, 'direction' | 'partnerLang' | 'pair'>): { source: string; target: string } {
  if (req.pair !== undefined) return { source: req.pair.source, target: req.pair.target };
  return req.direction === 'from_ja' ? { source: 'ja', target: req.partnerLang } : { source: req.partnerLang, target: 'ja' };
}

/**
 * 訳文の読み上げの文と声の言語（2026-12-02 DEV旅レートの実機：日本語の読み上げが聞き取りにくかった）。
 * - 本物の中継：訳文を訳した先の言語の声で読む（今までどおり）
 * - 開発用の模擬（`mock`）：結果は翻訳ではなく入力の写しに印（先頭の［模擬・xx］・末尾の（n文字））を付けたもの。
 *   以前は印ごと「訳した先の言語」の声で読んでいた（日本語の文を英語の声で読む等）。印を除いた本文を、入力の言語の声で読む
 * 声の言語は 'ja' だけ 'ja-JP'（今までどおり）、ほかは言語コードのまま
 */
export function speechForResult(
  translation: string,
  req: Pick<TextTranslateRequest, 'direction' | 'partnerLang' | 'pair'>,
  mock: boolean,
): { text: string; language: string } {
  const { source, target } = languagePair(req);
  const lang = mock ? source : target;
  const text = mock ? translation.replace(/^［[^］]*］/, '').replace(/（\d+[^（）]*）$/, '').trim() : translation;
  return { text, language: lang === 'ja' ? 'ja-JP' : lang };
}

/**
 * 読み上げの声を選ぶための言語コード（'ja'・'en'・'zh-Hans' 等。翻訳タブの声の設定・`resolveVoiceSelection`・`resolveTtsRate` と同じ形）。
 * `speechForResult` の language と同じ言語を指す（本物の中継＝訳した先・模擬＝入力の言語）。
 * 2026-12-02：AI翻訳は 'zh-Hans'・'zh-Hant' を声の解決を通さずに渡していた（iOS の声は 'zh-CN'・'zh-TW' で、無音になり得る）
 */
export function speechVoiceCode(req: Pick<TextTranslateRequest, 'direction' | 'partnerLang' | 'pair'>, mock: boolean): string {
  const { source, target } = languagePair(req);
  return mock ? source : target;
}

// ── 利用量（サーバーの値） ──

export type AiQuota = {
  /** 今月のAIテキストの残り回数 */
  textRemaining: number | null;
  textLimit: number | null;
  /** 今月のAI音声の残り（ミリ秒） */
  voiceRemainingMs: number | null;
  voiceLimitMs: number | null;
  /** 周期の終わり（ISO8601・サーバーが算出） */
  periodEnd: string | null;
  /** 無料体験中か */
  trial: boolean;
};

export const UNKNOWN_QUOTA: AiQuota = { textRemaining: null, textLimit: null, voiceRemainingMs: null, voiceLimitMs: null, periodEnd: null, trial: false };

// ── 要求元の国・地域（中継の `GET /v1/quota` の `region`。2026-12-03） ──

/**
 * 今つないでいる回線の場所（IP からの推定）から見た、その機能の可否。住んでいる国・ストアの国ではない（旅行先で使えなくなる・戻ると使える）。
 * 中継は 'available'／'unavailable' の2つだけを返す。欄が無い（古い中継・模擬）・形が違う時は undefined＝分からない
 */
export type AiRegionStatus = 'available' | 'unavailable';
export type AiRegion = { text?: AiRegionStatus; voice?: AiRegionStatus; itinerary?: AiRegionStatus; assistant?: AiRegionStatus };

/** `quota` 応答の `region` を読む。欄が無い・null・配列・形が違う値は、その機能を「分からない」（undefined）にする（作り話の値を足さない） */
export function regionFromJson(v: unknown): AiRegion {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return { text: undefined, voice: undefined };
  const o = v as Record<string, unknown>;
  const status = (x: unknown): AiRegionStatus | undefined => (x === 'available' || x === 'unavailable' ? x : undefined);
  // itinerary（旅程の取り込み）は読めた時だけ欄を作る。欄が無ければ、取り込みの側は「使えない」と読む（itinerary-read-core）
  const itinerary = status(o.itinerary);
  // assistant（相談）も同じ決まり
  const assistant = status(o.assistant);
  return { text: status(o.text), voice: status(o.voice), ...(itinerary ? { itinerary } : {}), ...(assistant ? { assistant } : {}) };
}

/**
 * テキストの AI 翻訳を送れるか・理由の案内の種類（画面の判定。表示の文は画面が `t` で作る）。
 * - offered：中継が設定済みか（未設定の間は準備中で、ここでは理由を出さない）
 * - service：中継が「テキストは提供できない」と答えたか（`services.text`。false＝停止・未設定。undefined＝分からない）
 * - region：中継が「今の場所では使えない」と答えたか（`region.text`。'unavailable' の時だけ止める。'available'・分からない＝今までどおり）
 * 地域の理由は、停止中の理由より先に出す（利用者が自分で変えられない・戻れば直る理由のため）
 */
export function textAvailability(args: { offered: boolean; service: boolean | undefined; region: AiRegionStatus | undefined }): { canSend: boolean; notice: 'region' | 'service' | null } {
  const regionBlocked = args.region === 'unavailable';
  return {
    canSend: args.offered && args.service !== false && !regionBlocked,
    notice: !args.offered ? null : regionBlocked ? 'region' : args.service === false ? 'service' : null,
  };
}

/**
 * 音声を始める前の規則：中継が `region.voice === 'unavailable'` と答えている間は、**トークンの交換・マイクの許可・接続をせずに** 'region_unavailable' で終える。
 * React Native（0.85）の WebSocket は、upgrade の失敗の HTTP の状態（451）を専用の欄で JS へ渡さない（ネイティブの `websocketFailed` の本文は `{ message, id }` だけ。
 * JS は欄の無い `error` の事象と、`close`〈code=1006・reason＝OS が付けた文言〉に変える）。文言（自由な文字列）から 451 を読み取る作りにはしない。
 * 接続の失敗は通信の断（`offline`）と区別せずに扱うため、事前の quota がこの経路の手がかり。
 * 分からない（欄なし）・'available' は今までどおり始める（null）
 */
export function voiceStartBlock(region: AiRegionStatus | undefined): AiErrorCode | null {
  return region === 'unavailable' ? 'region_unavailable' : null;
}

export function formatDurationMs(ms: number, t: TypedTranslator): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return m > 0 ? t('aiTranslation.duration.minSec', { minutes: m, seconds: String(s).padStart(2, '0') }) : t('aiTranslation.duration.sec', { seconds: s });
}

/** 残量の表示（例：「今月の残り：テキスト 180回・音声 12分30秒（12月1日に更新）」）。値が無ければ「確認中」。 */
export function formatQuota(q: AiQuota, t: TypedTranslator): string {
  if (q.textRemaining === null && q.voiceRemainingMs === null) return t('aiTranslation.quota.checking');
  const parts: string[] = [];
  if (q.textRemaining !== null) parts.push(t('aiTranslation.quota.text', { count: q.textRemaining }));
  if (q.voiceRemainingMs !== null) parts.push(t('aiTranslation.quota.voice', { duration: formatDurationMs(q.voiceRemainingMs, t) }));
  const joined = parts.length === 2 ? t('aiTranslation.quota.both', { text: parts[0], voice: parts[1] }) : parts[0];
  if (q.trial) return t('aiTranslation.quota.trial', { parts: joined });
  if (q.periodEnd) {
    const d = new Date(q.periodEnd);
    if (!Number.isNaN(d.getTime())) return t('aiTranslation.quota.monthRenews', { parts: joined, month: d.getMonth() + 1, day: d.getDate() });
  }
  return t('aiTranslation.quota.month', { parts: joined });
}

/** サーバーから届いた残量で上書きする（サーバーが正。欠けた項目だけ前の値を残す）。 */
export function mergeQuota(prev: AiQuota, next: Partial<AiQuota>): AiQuota {
  const out = { ...prev };
  for (const [k, v] of Object.entries(next) as [keyof AiQuota, unknown][]) if (v !== undefined) (out as Record<string, unknown>)[k] = v;
  return out;
}

// ── エラー（設計書§6-11の種類）と、利用者への案内 ──

export type AiErrorCode =
  | 'not_entitled' | 'quota_exceeded' | 'busy' | 'budget_stop' | 'provider_error' | 'pending_link' | 'resume_rejected'
  | 'rate_limited' | 'input_too_long' | 'offline' | 'unconfigured' | 'consent_required'
  /** 中継が対応していない言語の組（2026-12-02）。送り直さない */
  | 'unsupported_language'
  /** 事業者が決まって訳せない（内容の安全の判定・出力の上限で途中で切れた・空の訳）。同じ文を送り直しても同じ結果なので再試行しない（2026-12-02） */
  | 'translation_rejected'
  /** 要求元の国・地域が、事業者の対応地域の外（中継が 451 で断る。2026-12-03）。送り直さない・利用枠は減らない */
  | 'region_unavailable'
  /** 旅程の取り込み（PP-09-A）だけの 2 語（設計書 pp09 §5-8）：予定が 1 件も無い（回数に数えない）・処理済みの冪等キー（答えの `counted` で数えたかが分かる） */
  | 'no_items' | 'already_processed'
  /** 相談（PP-09）だけの 2 語（設計書 pp09 §5-8）：旅行の支援の対象外・情報が足りない。回数に数えない */
  | 'out_of_scope' | 'need_more'
  | 'unknown';

export type AiRecovery = 'retry' | 'retry_later' | 'use_device_translation' | 'restore_purchase' | 'shorten' | 'reconnect' | 'consent' | 'none';

export type AiErrorInfo = { message: string; recovery: AiRecovery; resumable: boolean };

type AiErrorMeta = { messageKey: MessageKey; recovery: AiRecovery; resumable: boolean };

/** 種類（code）→ 案内の辞書キー・次の行動・再開できるか。表示の文は `describeAiError` が `t` で作る（code の判定は変えない） */
function aiErrorMeta(code: AiErrorCode): AiErrorMeta {
  switch (code) {
    case 'not_entitled': return { messageKey: 'aiTranslation.error.notEntitled', recovery: 'restore_purchase', resumable: false };
    case 'quota_exceeded': return { messageKey: 'aiTranslation.error.quotaExceeded', recovery: 'use_device_translation', resumable: false };
    case 'busy': return { messageKey: 'aiTranslation.error.busy', recovery: 'retry_later', resumable: false };
    case 'budget_stop': return { messageKey: 'aiTranslation.error.budgetStop', recovery: 'use_device_translation', resumable: false };
    case 'provider_error': return { messageKey: 'aiTranslation.error.providerError', recovery: 'retry', resumable: true };
    case 'pending_link': return { messageKey: 'aiTranslation.error.pendingLink', recovery: 'retry_later', resumable: false };
    case 'resume_rejected': return { messageKey: 'aiTranslation.error.resumeRejected', recovery: 'reconnect', resumable: false };
    case 'rate_limited': return { messageKey: 'aiTranslation.error.rateLimited', recovery: 'retry_later', resumable: false };
    case 'input_too_long': return { messageKey: 'aiTranslation.error.inputTooLong', recovery: 'shorten', resumable: false };
    case 'offline': return { messageKey: 'aiTranslation.error.offline', recovery: 'use_device_translation', resumable: true };
    case 'unconfigured': return { messageKey: 'aiTranslation.error.unconfigured', recovery: 'use_device_translation', resumable: false };
    case 'consent_required': return { messageKey: 'aiTranslation.error.consentRequired', recovery: 'consent', resumable: false };
    case 'unsupported_language': return { messageKey: 'aiTranslation.error.unsupportedLanguage', recovery: 'use_device_translation', resumable: false };
    case 'translation_rejected': return { messageKey: 'aiTranslation.error.translationRejected', recovery: 'use_device_translation', resumable: false };
    case 'region_unavailable': return { messageKey: 'aiTranslation.error.regionUnavailable', recovery: 'use_device_translation', resumable: false };
    default: return { messageKey: 'aiTranslation.error.unknown', recovery: 'retry', resumable: false };
  }
}

export function describeAiError(code: AiErrorCode, t: TypedTranslator): AiErrorInfo {
  const m = aiErrorMeta(code);
  return { message: t(m.messageKey), recovery: m.recovery, resumable: m.resumable };
}

/** 同じセッションを再開できる種類か（状態遷移の判定。表示の文には関わらない） */
export function isAiErrorResumable(code: AiErrorCode): boolean {
  return aiErrorMeta(code).resumable;
}

// 'region_unavailable' は中継の 451（要求元の国・地域による制御。`POST /v1/text/translate`・`GET /v1/voice`。2026-12-03）。
// 中継の test/revenuecat.test.mjs が、このリテラルから `'xxx'` を正規表現で拾って中継の語彙と突き合わせる：リテラルの中にはコメントを置かない
const KNOWN_CODES = new Set<AiErrorCode>([
  'not_entitled', 'quota_exceeded', 'busy', 'budget_stop', 'provider_error', 'pending_link', 'resume_rejected',
  'rate_limited', 'input_too_long', 'offline', 'unconfigured', 'consent_required', 'unsupported_language', 'translation_rejected',
  'region_unavailable', 'no_items', 'already_processed', 'out_of_scope', 'need_more',
]);

export function normalizeErrorCode(code: unknown): AiErrorCode {
  return typeof code === 'string' && KNOWN_CODES.has(code as AiErrorCode) ? (code as AiErrorCode) : 'unknown';
}

/** 翻訳（文章・音声）の入口で使う語彙：旅程の取り込みと相談だけの語は、足す前と同じ `unknown` として扱う */
export function toTranslationErrorCode(code: unknown): AiErrorCode {
  const c = normalizeErrorCode(code);
  return c === 'no_items' || c === 'already_processed' || c === 'out_of_scope' || c === 'need_more' ? 'unknown' : c;
}

/** 旅程の取り込み 1 回が使う、文章翻訳の回数（Human 決定 H-X47。中継の台帳の `units` と同じ値） */
export const ITINERARY_TEXT_UNITS = 2;

/**
 * テキスト翻訳の再試行の方針。再試行するのは通信の揺れ（offline・provider_error）だけで、回数は最大2回。
 * 送り直すキーは `keepIdempotencyKey` で決める（offline は同じキー＝サーバーで二重に消費されない、provider_error は新しいキー）。
 */
export function shouldRetryText(code: AiErrorCode, attempt: number): boolean {
  return attempt < 2 && (code === 'offline' || code === 'provider_error');
}

/**
 * 再試行の前の待ち（ミリ秒）。1回目の再試行は1秒、2回目は2秒（2026-12-02 独立監査 SF-3：事業者の障害の間に待たずに3回続けて送らない。
 * Google の文書も 5xx・429 は間を空けた再試行を勧める）。attempt は今までの再試行の回数（0 始まり）
 */
export function textRetryDelayMs(attempt: number): number {
  return 1_000 * (attempt + 1);
}

/** 中継が「今は提供できない」と答えた種類か（この後、テキストを提供できるかを取り直す。停止スイッチ・予算・未設定。N-5） */
export function shouldRecheckService(code: AiErrorCode): boolean {
  return code === 'budget_stop' || code === 'unconfigured';
}

/**
 * 次の送信で同じ `Idempotency-Key` を使い続けるか。**届いたか分からない時（offline）と、中継で処理中の時（busy）だけ**同じキーを使う（§7）。
 * 中継から答えが返った後（成功・失敗のどれでも）は新しいキーにする：中継は同じキーの再送を事業者へ送らず 409 を返すので、
 * 失敗の後や同じ文の2回目を同じキーで送ると二度と通らない（2026-11-25 独立検収 B2）。失敗は回数に数えない（中継の台帳）。
 */
export function keepIdempotencyKey(outcome: AiErrorCode | 'success'): boolean {
  // busy：同じキーの要求がまだ中継で処理中（端末の時間切れの後など）。新しいキーにすると同じ文で2回目を予約してしまう（再検収 N5）
  return outcome === 'offline' || outcome === 'busy';
}

// ── 音声セッション（端末⇔中継の状態。§6-11のメッセージ） ──

export type VoiceServerMessage =
  | { type: 'session'; session_id: string; resume_token: string; provisional?: boolean }
  | { type: 'quota'; remaining_user_ms: number; session_remaining_ms: number; period_end?: string; trial?: boolean }
  | { type: 'warn'; remaining_user_ms: number }
  | { type: 'draining' }
  | { type: 'closed'; reason?: string }
  | { type: 'error'; code: string };

export type VoicePhase = 'idle' | 'connecting' | 'active' | 'draining' | 'reconnecting' | 'closed' | 'error';

/**
 * 端末側で起きた問題（中継の語彙ではない。中継の KNOWN_CODES と突き合わせる一覧には入れない）。
 * mic_denied：マイクの許可が無い／audio_unavailable：取り込み・再生の部品が無い・開けない／proof_unavailable：本人の証拠を取れない
 */
export type VoiceLocalIssue = 'mic_denied' | 'audio_unavailable' | 'proof_unavailable';

export function describeVoiceIssue(issue: VoiceLocalIssue, t: TypedTranslator): AiErrorInfo {
  switch (issue) {
    case 'mic_denied': return { message: t('aiTranslation.voiceIssue.micDenied', { app: t('app.name') }), recovery: 'none', resumable: false };
    case 'audio_unavailable': return { message: t('aiTranslation.voiceIssue.audioUnavailable'), recovery: 'use_device_translation', resumable: false };
    default: return { message: t('aiTranslation.voiceIssue.proofUnavailable'), recovery: 'restore_purchase', resumable: false };
  }
}

export type VoiceState = {
  phase: VoicePhase;
  sessionId: string | null;
  resumeToken: string | null;
  resumeCount: number;
  remainingUserMs: number | null;
  sessionRemainingMs: number | null;
  /** 残りが少ない知らせ：中継の warn が届いた時の残り（ミリ秒）。表示の文は画面が `t` で作る（状態に文を持たない） */
  warningRemainingMs: number | null;
  error: AiErrorCode | null;
  closedReason: string | null;
  /** 契約の紐付けが未確定で、暫定の小さな枠で動いている（中継の session.provisional） */
  provisional: boolean;
  /** 訳の音声を再生中か（端末の再生の時計。半二重の入力の止めに使う） */
  playing: boolean;
  localIssue: VoiceLocalIssue | null;
};

export const VOICE_IDLE: VoiceState = {
  phase: 'idle', sessionId: null, resumeToken: null, resumeCount: 0, remainingUserMs: null, sessionRemainingMs: null,
  warningRemainingMs: null, error: null, closedReason: null, provisional: false, playing: false, localIssue: null,
};

/** 再開（同じセッションのつなぎ直し）の上限の初期値（候補値・H-P3。サーバーの `max_resumes` と同じ6） */
export const MAX_RESUMES = 6;

export type VoiceEvent =
  | { type: 'start' }
  | { type: 'server'; msg: VoiceServerMessage }
  | { type: 'socket_lost' }
  | { type: 'stop' }
  | { type: 'reset' }
  /** アプリがバックグラウンドへ移った：入力を止めて終える（バックグラウンドで録音しない） */
  | { type: 'background' }
  | { type: 'playback'; playing: boolean }
  | { type: 'local_issue'; issue: VoiceLocalIssue }
  /** 接続中・再接続中・終了中に応答が無いまま端末の期限が過ぎた（画面が詰まらないように） */
  | { type: 'timeout' };

/**
 * 音声セッションの状態遷移。残量はサーバーの `quota` だけで更新し、端末で減算しない。
 * 切断時は、再開トークンがあり上限内なら `reconnecting`（同じトークンで再開を要求する）、無ければ `error`。
 */
export function voiceReducer(s: VoiceState, e: VoiceEvent): VoiceState {
  switch (e.type) {
    case 'start':
      return s.phase === 'idle' || s.phase === 'closed' || s.phase === 'error' ? { ...VOICE_IDLE, phase: 'connecting' } : s;
    case 'reset':
      return VOICE_IDLE;
    case 'background':
      if (s.phase === 'reconnecting') return { ...s, phase: 'closed', closedReason: 'background', resumeToken: null, playing: false };
      return s.phase === 'active' || s.phase === 'connecting' ? { ...s, phase: 'draining', closedReason: 'background' } : s;
    case 'playback':
      return s.playing === e.playing ? s : { ...s, playing: e.playing };
    case 'timeout':
      if (s.phase === 'connecting') return { ...s, phase: 'error', error: 'offline', resumeToken: null, playing: false };
      if (s.phase === 'reconnecting') return voiceReducer(s, { type: 'socket_lost' });
      if (s.phase === 'draining') return { ...s, phase: 'closed', closedReason: s.closedReason === 'background' ? 'background' : 'timeout', resumeToken: null, playing: false };
      return s;
    case 'local_issue':
      return { ...s, phase: 'error', localIssue: e.issue, resumeToken: null, playing: false };
    case 'stop':
      // 再接続中はつながっていないので、排出を待たずに終える
      if (s.phase === 'reconnecting') return { ...s, phase: 'closed', closedReason: 'stopped', resumeToken: null };
      return s.phase === 'active' || s.phase === 'connecting' ? { ...s, phase: 'draining' } : s;
    case 'socket_lost': {
      if (s.phase === 'draining') return { ...s, phase: 'closed', closedReason: s.closedReason ?? 'stopped' };
      if (s.phase !== 'active' && s.phase !== 'reconnecting' && s.phase !== 'connecting') return s;
      if (s.resumeToken && s.resumeCount < MAX_RESUMES) return { ...s, phase: 'reconnecting', resumeCount: s.resumeCount + 1 };
      return { ...s, phase: 'error', error: 'offline' };
    }
    case 'server': {
      const m = e.msg;
      // 終わった後（closed・error・idle）に遅れて届いた事象で状態を戻さない（閉じる途中の接続の session・draining 等。2026-11-26 検収）
      if (s.phase === 'closed' || s.phase === 'error' || s.phase === 'idle') return s;
      switch (m.type) {
        case 'session':
          return { ...s, phase: s.phase === 'draining' ? 'draining' : 'active', sessionId: m.session_id, resumeToken: m.resume_token, error: null, provisional: m.provisional === true };
        case 'quota':
          return { ...s, remainingUserMs: m.remaining_user_ms, sessionRemainingMs: m.session_remaining_ms };
        case 'warn':
          return { ...s, remainingUserMs: m.remaining_user_ms, warningRemainingMs: m.remaining_user_ms };
        case 'draining':
          return { ...s, phase: 'draining' };
        case 'closed':
          // 中継が端末の切断として閉じた（受信の絞り＝溜まった音声のまとめ送り など）：台帳は再開を待つ（suspended）ので、切断と同じに扱う
          if (m.reason === 'client_disconnected' && s.phase !== 'draining') return voiceReducer(s, { type: 'socket_lost' });
          return { ...s, phase: 'closed', closedReason: s.closedReason === 'background' ? 'background' : (m.reason ?? null), resumeToken: null, playing: false };
        case 'error': {
          const code = toTranslationErrorCode(m.code);
          return { ...s, phase: 'error', error: code, resumeToken: isAiErrorResumable(code) ? s.resumeToken : null };
        }
      }
    }
  }
  return s;
}

/**
 * 音声の回が終わった理由の表示。中継の closed.reason（stop_reason・final）と端末の理由（stopped・background）。
 * 上限・停止で終わった時は理由が分かるように書く（設計書 §6-4「残量0」「停止スイッチ・全体予算」）。知らない値は汎用の文
 */
export function describeClosedReason(reason: string | null, t: TypedTranslator): string {
  switch (reason) {
    case 'stopped': case 'normal': case 'drained': return t('aiTranslation.closed.stopped');
    case 'limit': return t('aiTranslation.closed.limit');
    case 'provider_error': return t('aiTranslation.closed.providerError');
    case 'client_disconnected': return t('aiTranslation.closed.clientDisconnected');
    case 'timeout': return t('aiTranslation.closed.timeout');
    case 'idle': return t('aiTranslation.closed.idle');
    case 'kill_switch': case 'budget': return t('aiTranslation.closed.killSwitch');
    case 'superseded': return t('aiTranslation.closed.superseded');
    case 'background': return t('aiTranslation.closed.background');
    // 開発用の模擬の中継だけが送る理由
    case 'quota_exceeded': return t('aiTranslation.closed.quotaExceeded');
    case 'session_limit': return t('aiTranslation.closed.sessionLimit');
    default: return t('aiTranslation.closed.default');
  }
}

/** 音声を送ってよい状態か（入力を止める判定。サーバーの `draining` の後は送らない）。 */
export function canSendAudio(s: VoiceState): boolean {
  return s.phase === 'active';
}
