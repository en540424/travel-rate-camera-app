/**
 * PP-09-A 旅程の取り込みの「送る流れ」の判断だけ（入口を出すか・送る前に止めるか・冪等キー・答えが来た後の知らせ）。設計書 pp09 §5-6〜§5-8・§7。
 *
 * 純粋な関数だけ：通信・同意の記録・フラグの読み取り・端末の時刻は呼ぶ側が持つ。利用者に見せる文は返さない（種類の値を返し、文は画面が作る）。
 * 保存の部品（apply・flow・store・端末のファイル）を import しない：AI の答えから保存へ直接つながる道を作らない（§5-1）。
 * **自動の再試行はしない**（1 回の原価が大きい）。「もう一度」は利用者が押す。
 */
import type { ItineraryExtractRequest, ItineraryExtractResult } from '@/lib/ai/ai-gateway-types';
import { ITINERARY_TEXT_UNITS, keepIdempotencyKey, type AiErrorCode, type AiRegionStatus } from '@/lib/ai/ai-translation-core';

import { ITINERARY_LIMITS, parseItineraryResponse, splitItineraryText, type ItineraryResponse, type ItineraryTextIssue } from './itinerary-draft-core';

// ─── 入口 ────────────────────────────────────────────────────────────────────

/** 'hidden'＝「旅程として読み取る」を出さない。'region'＝対応地域の外の文を出し、送らない */
export type ItineraryEntrance = 'hidden' | 'region' | 'ready';

/**
 * 公開フラグ（開発と検証用の Build は偽でも可）と、中継の `services.itinerary`・`region.itinerary`。
 * **中継の 2 つの欄は、どの Build でも必ず見る**。欄が無い（古い中継・quota を読めていない）時は出さない
 */
export function itineraryEntrance(args: {
  showFlag: boolean;
  devPreview: boolean;
  qa: boolean;
  service: boolean | undefined;
  region: AiRegionStatus | undefined;
}): ItineraryEntrance {
  if (!(args.showFlag || args.devPreview || args.qa) || args.service !== true) return 'hidden';
  if (args.region === 'unavailable') return 'region';
  return args.region === 'available' ? 'ready' : 'hidden';
}

// ─── 知らせ ──────────────────────────────────────────────────────────────────

/** 知らせの種類（文は画面が持つ。取り込み用の文で、翻訳の文は使い回さない） */
export type ItineraryNotice =
  | 'region' | 'consent' | 'consent_missing' | 'offline' | 'busy' | 'rate_limited'
  /** 処理済みのキー・回数に数えた：「結果を受け取れませんでした。もう一度読み取ると、あらためて 2 回分を使います」 */
  | 'result_lost'
  /** 処理済みのキー・数えていない：「読み取れませんでした。枠は減っていません」 */
  | 'not_read'
  | 'pro_plus' | 'pending_link' | 'quota_short' | 'too_long' | 'empty' | 'no_items'
  /** 事業者が断った・出力が切れた・中継の側の時間切れ：「短く分けてお試しください」 */
  | 'rejected'
  | 'temporary' | 'unavailable' | 'unknown';

// ─── 送る前 ──────────────────────────────────────────────────────────────────

/** 残りが取り込み 1 回分に足りるか。残りが分からない（null・undefined）時は送ってよい（中継が事業者を呼ぶ前に断る） */
export function hasItineraryQuota(remaining: number | null | undefined): boolean {
  return remaining === null || remaining === undefined || remaining >= ITINERARY_TEXT_UNITS;
}

export type ItineraryPreflight =
  | { action: 'send'; lines: string[] }
  /** 何もしない（入口が無い・送っている最中） */
  | { action: 'ignore' }
  | { action: 'consent' }
  | { action: 'stop'; notice: 'region' | 'empty' | 'quota_short' }
  | { action: 'stop'; notice: 'too_long'; issues: ItineraryTextIssue[]; chars: number; maxChars: number };

/**
 * 送る前の判断。順：入口・二重押し → 地域 → 文 → 残り → 同意（送れないと分かる物の同意は取らない）。
 * `resend`（`reusesItineraryKey` の値）が真なら残りの検査だけを飛ばす：前の要求が数えられて残りが減っていても、同じキーで送れば
 * `already_processed` で分かる。数えられていなければ、残りが足りない時は中継が事業者の前に `quota_exceeded` で断る
 */
export function itineraryPreflight(args: {
  entrance: ItineraryEntrance;
  sending: boolean;
  text: string;
  remaining: number | null | undefined;
  consented: boolean;
  resend: boolean;
}): ItineraryPreflight {
  if (args.entrance === 'hidden' || args.sending) return { action: 'ignore' };
  if (args.entrance === 'region') return { action: 'stop', notice: 'region' };
  const { lines, chars, issues } = splitItineraryText(args.text);
  // 制御文字だけの行は、中継では空白になって「空」と断られる
  if (issues.includes('empty') || lines.every((l) => cleanLine(l).trim() === '')) return { action: 'stop', notice: 'empty' };
  if (issues.length > 0) return { action: 'stop', notice: 'too_long', issues, chars, maxChars: ITINERARY_LIMITS.maxChars };
  if (!args.resend && !hasItineraryQuota(args.remaining)) return { action: 'stop', notice: 'quota_short' };
  if (!args.consented) return { action: 'consent' };
  return { action: 'send', lines };
}

/**
 * 中継が受ける形の 1 行にする。中継は、行の中の改行の文字（垂直タブ・改ページ・NEL を含む）と対になっていないサロゲートがあると要求ごと断り、
 * ほかの制御文字は空白にする。ここで同じく空白と U+FFFD に替える
 */
const cleanLine = (l: string) => l.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').replace(/[\uD800-\uDFFF]/gu, '\uFFFD');

/** 中継が受ける日付（実在する 'YYYY-MM-DD'）だけを残す */
function sendableDate(v: string | null | undefined): string {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return '';
  const t = Date.parse(`${v}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().startsWith(v) ? v : '';
}

/** 中継は終了が開始より前の組を要求ごと断るので、その組は両方とも送らない */
function sendableTrip(trip: { start?: string | null; end?: string | null }): { start: string; end: string } {
  const start = sendableDate(trip.start);
  const end = sendableDate(trip.end);
  return start && end && end < start ? { start: '', end: '' } : { start, end };
}

/**
 * 送る本文を作る。`lines` は `splitItineraryText` の行で、数も順も変えない（根拠の行の番号が合わなくなる）。
 * 中継が必ず断る文字と日付は、ここで替える（`cleanLine`・`sendableTrip`）
 */
export function buildItineraryRequest(lines: readonly string[], lang: string, trip?: { start?: string | null; end?: string | null } | null): ItineraryExtractRequest {
  return {
    lines: lines.map(cleanLine),
    lang,
    ...(trip ? { trip: sendableTrip(trip) } : {}),
  };
}

// ─── 冪等キーと二重押し ──────────────────────────────────────────────────────

export type ItineraryReadState = {
  sending: boolean;
  /** 最後に送った本文（比べるための形） */
  request: string | null;
  /** 次の送信で使い続けるキー（無ければ新しいキー）。送っている最中は、その要求のキー */
  key: string | null;
  /** この本文の結果を一度でも失った（`offline`）。真の間は、結果が確かになるまで同じキーを保つ */
  lost: boolean;
};

export const ITINERARY_READ_IDLE: ItineraryReadState = { sending: false, request: null, key: null, lost: false };

const requestSignature = (r: ItineraryExtractRequest) => JSON.stringify([r.lines, r.lang, r.trip?.start ?? '', r.trip?.end ?? '']);

/**
 * その答えで、このキーの要求の結果が確かになるか。中継（`792fa61`）の順で決める：
 * 地域 → 本人（トークン）→ 事業者層の有無・キー・本文・同意 → 本人の解決 → 全体予算と単価 → 時間の残り → **台帳（同じキーの記録があれば、ここで
 * `already_processed` か `busy` を返して終わる）** → 同時数・回数の上限・枠 → 事業者。
 * 台帳の記録を見る前にも返り得る答えは、前の要求が数えられたかを何も言わないので false。
 *
 * | 答え | 中継のどこから | 確か |
 * |---|---|---|
 * | `already_processed`・`no_items`・`translation_rejected` | 台帳・その後の事業者の結果 | はい |
 * | `quota_exceeded` | 台帳が「このキーの記録は無い」と確かめた後の枠の断りだけ | はい |
 * | `busy` | 処理中の同じキー・別の要求の同時数 | いいえ |
 * | `rate_limited` | 本人認証の交換の上限・台帳の回数の上限 | いいえ |
 * | `provider_error` | 台帳の前の時間切れ・事業者の失敗 | いいえ |
 * | `budget_stop` | 停止スイッチ・予算・単価・台帳に届かない・事業者の枠・失敗の上限 | いいえ |
 * | `not_entitled`・`pending_link`・`unknown` | 本人の確認・例外など | いいえ |
 * | `region_unavailable`・`unconfigured`・`consent_required`・`input_too_long`・`unsupported_language`・`resume_rejected` | 台帳より前（`resume_rejected` は取り込みでは返らない） | いいえ |
 * | `offline` | 届いたか分からない（応答の本文を読めなかった時を含む） | いいえ（ここから「失った」） |
 */
const SETTLES: Record<AiErrorCode, boolean> = {
  already_processed: true, no_items: true, translation_rejected: true, quota_exceeded: true,
  busy: false, rate_limited: false, provider_error: false, budget_stop: false, not_entitled: false, pending_link: false, unknown: false,
  region_unavailable: false, unconfigured: false, consent_required: false, input_too_long: false, unsupported_language: false,
  resume_rejected: false, offline: false,
  // 相談の口だけの語。取り込みでは返らない（unknown と同じ扱い）
  out_of_scope: false, need_more: false,
};

/** この本文を送るなら、今のキーを使い続けるか（前の要求の結果がまだ確かでない） */
export function reusesItineraryKey(state: ItineraryReadState, request: ItineraryExtractRequest): boolean {
  return state.key !== null && state.request === requestSignature(request);
}

/**
 * 送信を始める。**送っている最中は null**（二重押しで 2 回送らない）。画面は返った `state` を、次の操作より先に同期で持ち替える（ref）。
 * 前の答えの後でキーが残っていて、本文が同じ時だけ同じキー。文・言語・旅行の日付を変えたら新しいキー（画面を離れた時は画面が `ITINERARY_READ_IDLE` に戻す）
 */
export function beginItineraryRead(state: ItineraryReadState, request: ItineraryExtractRequest, newKey: () => string): { state: ItineraryReadState; key: string } | null {
  if (state.sending) return null;
  const same = reusesItineraryKey(state, request);
  const key = same ? state.key! : newKey();
  return { state: { sending: true, request: requestSignature(request), key, lost: same && state.lost }, key };
}

/**
 * 答えが返った。`result` はクライアントの結果そのもの（例外で結果が無い時は null＝失ったとみなす）。
 * 成功（形の合わない 200 を含む）と、結果が確かになる答えはキーを捨てる。
 * 結果を失った後は、確かになるまでキーを保つ。失っていない時は、翻訳と同じく `offline` と `busy` だけ保つ（`keepIdempotencyKey`）。
 * ここは送り直さない（送るのは利用者が押した時だけ）
 */
export function finishItineraryRead(state: ItineraryReadState, result: ItineraryExtractResult | null): ItineraryReadState {
  const code: AiErrorCode | null = result === null ? 'offline' : result.ok ? null : result.code;
  // 中継が受け付けていないと分かる失敗（`sent: false`）は、結果を失った扱いにしない
  const lost = state.lost || (code === 'offline' && !(result !== null && !result.ok && result.sent === false));
  const keep = code !== null && !SETTLES[code] && (lost || keepIdempotencyKey(code));
  return { sending: false, request: state.request, key: keep ? state.key : null, lost: keep && lost };
}

// ─── 答えの後 ────────────────────────────────────────────────────────────────

/** 枠の減り。'unsaid'＝分からないので、減ったとも減っていないとも言わない */
export type ItineraryCharge = 'charged' | 'unchanged' | 'unsaid';

export type ItineraryJudgement = {
  notice: ItineraryNotice;
  /** 「もう一度」のボタンを出すか。次の送信のキーは、前の失敗にもよるので `finishItineraryRead` が決める */
  retry: boolean;
  quota: ItineraryCharge;
};

/** 中継へ送った後の失敗。`'invalid_response'`＝成功の応答が形の検査を通らない */
export type ItineraryFailure = AiErrorCode | 'invalid_response';

function noticeOf(failure: ItineraryFailure, counted: boolean | undefined, lost: boolean): ItineraryJudgement {
  const say = (notice: ItineraryNotice, retry: boolean, quota: ItineraryCharge = 'unsaid') => ({ notice, retry, quota });
  switch (failure) {
    // 地域の門は台帳より前：前の要求の結果を失った後は、枠のことは言えない
    case 'region_unavailable': return say('region', false, lost ? 'unsaid' : 'unchanged');
    case 'consent_required': return say('consent', false);
    case 'offline': return say('offline', true);
    case 'busy': return say('busy', true);
    case 'rate_limited': return say('rate_limited', true);
    case 'already_processed':
      // 数えたかの欄が無い・読めない時は、どちらとも言わない
      if (counted === true) return say('result_lost', true, 'charged');
      return counted === false ? say('not_read', true, 'unchanged') : say('unknown', true);
    case 'not_entitled': return say('pro_plus', false);
    case 'pending_link': return say('pending_link', true);
    case 'quota_exceeded': return say('quota_short', false);
    case 'input_too_long': return say('too_long', false);
    case 'no_items': return say('no_items', false, 'unchanged');
    case 'translation_rejected': return say('rejected', false);
    case 'provider_error': return say('temporary', true);
    case 'budget_stop':
    case 'unconfigured': return say('unavailable', false);
    // 中継の成功の応答は回数に数えた後。形が合わず使えないので、受け取れなかった時と同じ知らせ
    case 'invalid_response': return say('result_lost', true, 'charged');
    // 表に無い答え（音声の再開の拒否・言語の不対応を含む）
    case 'resume_rejected':
    case 'unsupported_language':
    case 'out_of_scope':
    case 'need_more':
    case 'unknown': return say('unknown', true);
    default: {
      const never: never = failure;
      return never;
    }
  }
}

/** 設計書 §5-8 の表（知らせ・もう一度・枠）。`lost`＝この本文の結果を前に失っている（`ItineraryReadState.lost`） */
export function judgeItineraryFailure(failure: ItineraryFailure, counted: boolean | undefined, lost: boolean): ItineraryJudgement {
  return noticeOf(failure, counted, lost);
}

export type ItineraryAnswer =
  | { ok: true; response: Extract<ItineraryResponse, { ok: true }> }
  | ({ ok: false } & ItineraryJudgement);

/**
 * 中継のクライアントの結果を、下書きの元になる項目か知らせにする。`lineCount` は送った行の数、`sent` は `beginItineraryRead` が返した状態。
 * 例外を投げない
 */
export function readItineraryResult(result: ItineraryExtractResult, lineCount: number, sent: Pick<ItineraryReadState, 'lost'>): ItineraryAnswer {
  // 端末が送る直前に同意の無さで止めた（中継の版の断りではない）：同意が要ると言う。「もう一度」は同意を読み直して同意の欄を開く
  if (!result.ok && result.code === 'consent_required' && result.sent === false) return { ok: false, notice: 'consent_missing', retry: true, quota: 'unsaid' };
  if (!result.ok) return { ok: false, ...judgeItineraryFailure(result.code, result.counted, sent.lost) };
  const parsed = parseItineraryResponse(result.body, lineCount);
  if (parsed.ok) return { ok: true, response: parsed };
  // 成功の応答なので、中継は数えた後かもしれない：空の一覧でも「枠は減っていません」と言わない
  return parsed.reason === 'no_items'
    ? { ok: false, notice: 'no_items', retry: false, quota: 'unsaid' }
    : { ok: false, ...judgeItineraryFailure('invalid_response', undefined, sent.lost) };
}
