/**
 * PP-09 相談の「送る流れ」の判断だけ（入口を出すか・送る前に止めるか・冪等キー・答えが来た後の知らせ）。設計書 pp09 §3-7・§5-2・§5-8。
 * 旅程の取り込みの `itinerary-read-core.ts` と同じ役割。
 *
 * 純粋な関数だけ：通信・同意の記録・フラグの読み取り・端末の時刻は呼ぶ側が持つ。文は返さず、辞書のキーの表を置く。
 * 保存の部品（apply・flow・store・端末のファイル）を import しない：AI の答えから保存へ直接つながる道を作らない。
 * **自動の再試行はしない**。「送る」は利用者が押す。
 */
import type { MessageKey } from '@/i18n';
import type { AssistAskResult } from '@/lib/ai/ai-gateway-types';
import { keepIdempotencyKey, type AiErrorCode, type AiRegionStatus } from '@/lib/ai/ai-translation-core';

import { readAssistAnswer, type AssistReadInput, type AssistReadResult } from './assist-answer-core';
import type { AssistContextResult } from './assist-context-core';
import { ASSIST_LIMITS, type AssistRequestBody, type AssistUse } from './assist-contract-core';
import { aiBlockOf, type AiBlock, type AiGate } from './ask-route-core';

// ─── 入口 ────────────────────────────────────────────────────────────────────

/**
 * 'hidden'＝公開の門が閉じている（画面ごと出さない）。'unavailable'＝中継が使えない・欄が無い・まだ読めていない（端末の答えは使え、AI の提案だけ止める）。
 * 'region'＝対応地域の外の文を出し、送らない
 */
export type AssistEntrance = 'hidden' | 'unavailable' | 'region' | 'ready';

/**
 * 公開フラグ（開発と検証用の Build は偽でも可）と、中継の `services.assistant`・`region.assistant`。
 * **中継の 2 つの欄は、どの Build でも必ず見る**。欄が無い（古い中継・quota を読めていない）時は送らない（§3-7：画面は消さない）
 */
export function assistEntrance(args: {
  showFlag: boolean;
  devPreview: boolean;
  qa: boolean;
  service: boolean | undefined;
  region: AiRegionStatus | undefined;
}): AssistEntrance {
  if (!(args.showFlag || args.devPreview || args.qa)) return 'hidden';
  if (args.service !== true) return 'unavailable';
  if (args.region === 'unavailable') return 'region';
  return args.region === 'available' ? 'ready' : 'unavailable';
}

// ─── 送る前 ──────────────────────────────────────────────────────────────────

export type AssistPreflight =
  | { action: 'send' }
  /** 何もしない（公開の門が閉じている・送っている最中） */
  | { action: 'ignore' }
  | { action: 'consent' }
  /** 文は `AI_BLOCK_KEYS[block]`（ask-route-core） */
  | { action: 'stop'; block: Exclude<AiBlock, 'consent'> };

/**
 * 送る前の判断。順は `aiBlockOf`：権限 → 停止中 → 地域 → 圏外 → 残り → 同意。
 * `units`（1 回で使う回数）が null（未定）の間は `unavailable`。
 * `resend`（`reusesAssistKey` の値）が真なら残りの検査だけを飛ばす（前の要求が数えられていれば、同じキーで `already_processed` が返る）
 */
export function assistPreflight(args: {
  entrance: AssistEntrance;
  sending: boolean;
  gate: AiGate;
  use: AssistUse;
  resend: boolean;
  units?: number | null;
}): AssistPreflight {
  if (args.entrance === 'hidden' || args.sending) return { action: 'ignore' };
  const gate: AiGate = {
    ...args.gate,
    available: args.gate.available && args.entrance !== 'unavailable',
    regionAllowed: args.gate.regionAllowed && args.entrance !== 'region',
    remaining: args.resend ? null : args.gate.remaining,
  };
  const block = aiBlockOf(gate, args.use, args.units === undefined ? ASSIST_LIMITS[args.use].units : args.units);
  if (block === null) return { action: 'send' };
  return block === 'consent' ? { action: 'consent' } : { action: 'stop', block };
}

// ─── 冪等キーと二重押し ──────────────────────────────────────────────────────

export type AssistReadState = {
  sending: boolean;
  /** 最後に送った本文（比べるための形） */
  request: string | null;
  /** 次の送信で使い続けるキー（無ければ新しいキー）。送っている最中は、その要求のキー */
  key: string | null;
  /** この本文の結果を一度でも失った（`offline`）。真の間は、結果が確かになるまで同じキーを保つ */
  lost: boolean;
};

export const ASSIST_READ_IDLE: AssistReadState = { sending: false, request: null, key: null, lost: false };

/** 本文の全部で比べる（`buildAssistContext` が作る本文は欄の順が決まっている） */
const requestSignature = (body: AssistRequestBody) => JSON.stringify(body);

/** この本文を送るなら、今のキーを使い続けるか（前の要求の結果がまだ確かでない） */
export function reusesAssistKey(state: AssistReadState, body: AssistRequestBody): boolean {
  return state.key !== null && state.request === requestSignature(body);
}

/** 送信を始める。**送っている最中は null**。画面は返った `state` を、次の操作より先に同期で持ち替える（ref） */
export function beginAssistRead(state: AssistReadState, body: AssistRequestBody, newKey: () => string): { state: AssistReadState; key: string } | null {
  if (state.sending) return null;
  const same = reusesAssistKey(state, body);
  const key = same ? state.key! : newKey();
  return { state: { sending: true, request: requestSignature(body), key, lost: same && state.lost }, key };
}

/**
 * その答えで、このキーの要求の結果が確かになるか。中継の順は取り込みと同じ（`itinerary-read-core.ts` の表）：台帳の記録を見る前にも返り得る答えは false。
 * `out_of_scope`・`need_more` は台帳と事業者の後の答えなので確か。`no_items` は相談の口の答えではない
 */
const SETTLES: Record<AiErrorCode, boolean> = {
  already_processed: true, out_of_scope: true, need_more: true, translation_rejected: true, quota_exceeded: true,
  no_items: false, busy: false, rate_limited: false, provider_error: false, budget_stop: false, not_entitled: false, pending_link: false,
  unknown: false, region_unavailable: false, unconfigured: false, consent_required: false, input_too_long: false,
  unsupported_language: false, resume_rejected: false, offline: false,
};

/**
 * 答えが返った。`result` はクライアントの結果そのもの（例外で結果が無い時は null＝失ったとみなす）。
 * 成功と、結果が確かになる答えはキーを捨てる。結果を失った後は、確かになるまで保つ。失っていない時は `offline` と `busy` だけ保つ。ここは送り直さない
 */
export function finishAssistRead(state: AssistReadState, result: AssistAskResult | null): AssistReadState {
  const code: AiErrorCode | null = result === null ? 'offline' : result.ok ? null : result.code;
  const lost = state.lost || (code === 'offline' && !unsentResult(result));
  const keep = code !== null && !SETTLES[code] && (lost || keepIdempotencyKey(code));
  return { sending: false, request: state.request, key: keep ? state.key : null, lost: keep && lost };
}

// ─── 答えの後 ────────────────────────────────────────────────────────────────

/**
 * 回数の減り。'unsaid'＝分からないので、減ったとも減っていないとも言い切らない。
 * 'unsaid' は同意・権限・残りの断りにも付くので、`ASSIST_CHARGE_KEYS.unsaid` の文は、結果を失ったかもしれない時（offline・busy・temporary・unknown）と、
 * 中継が数えていないと確かめられなかった out_of_scope・need_more だけで出す
 */
export type AssistCharge = 'charged' | 'unchanged' | 'unsaid';

export type AssistNotice =
  | 'region' | 'consent' | 'consent_missing' | 'offline' | 'busy' | 'rate_limited' | 'result_lost' | 'not_read' | 'pro_plus' | 'pending_link'
  | 'quota_short' | 'too_long' | 'out_of_scope' | 'need_more' | 'rejected' | 'temporary' | 'unavailable' | 'unknown';

export type AssistJudgement = {
  notice: AssistNotice;
  /** 同じ内容で「もう一度」を出すか */
  retry: boolean;
  quota: AssistCharge;
};

/** 中継へ送った後の失敗。`'invalid_response'`＝成功の応答が形の検査を通らない */
export type AssistFailure = AiErrorCode | 'invalid_response';

/** `counted`：`already_processed`・`out_of_scope`・`need_more` の時の中継の値。`lost`＝この本文の結果を前に失っている */
export function judgeAssistFailure(failure: AssistFailure, counted: boolean | undefined, lost: boolean): AssistJudgement {
  const say = (notice: AssistNotice, retry: boolean, quota: AssistCharge = 'unsaid') => ({ notice, retry, quota });
  switch (failure) {
    // 地域の門は台帳より前：前の要求の結果を失った後は、回数のことは言えない
    case 'region_unavailable': return say('region', false, lost ? 'unsaid' : 'unchanged');
    case 'consent_required': return say('consent', false);
    case 'offline': return say('offline', true);
    case 'busy': return say('busy', true);
    case 'rate_limited': return say('rate_limited', true);
    case 'already_processed':
      if (counted === true) return say('result_lost', true, 'charged');
      return counted === false ? say('not_read', true, 'unchanged') : say('unknown', true);
    case 'not_entitled': return say('pro_plus', false);
    case 'pending_link': return say('pending_link', true);
    case 'quota_exceeded': return say('quota_short', false);
    case 'input_too_long': return say('too_long', false);
    // 中継の精算が届かなければ予約の期限で数えられ得る：数えていないと言うのは、中継が確かめた時だけ
    case 'out_of_scope': return say('out_of_scope', false, counted === false ? 'unchanged' : 'unsaid');
    case 'need_more': return say('need_more', false, counted === false ? 'unchanged' : 'unsaid');
    case 'translation_rejected': return say('rejected', false);
    case 'provider_error': return say('temporary', true);
    case 'budget_stop':
    case 'unconfigured': return say('unavailable', false);
    // 中継の成功の応答は回数に数えた後。使えないので、受け取れなかった時と同じ知らせ
    case 'invalid_response': return say('result_lost', true, 'charged');
    case 'no_items':
    case 'resume_rejected':
    case 'unsupported_language':
    case 'unknown': return say('unknown', true);
    default: {
      const never: never = failure;
      return never;
    }
  }
}

const unsentResult = (result: AssistAskResult | null): boolean => result !== null && !result.ok && result.sent === false;

/** 送っていない時に「減っていません」へ替える知らせ（画面が「減ったか分からない」を出す物） */
const UNSENT_UNCHANGED: readonly AssistNotice[] = ['offline', 'busy', 'temporary', 'unknown'];

export type AssistAnswer =
  | { ok: true; response: Extract<AssistReadResult, { ok: true }> }
  | ({ ok: false } & AssistJudgement);

/** 中継のクライアントの結果を、答えと案か知らせにする。`input` は送った時の番号の表と今の状態、`sent` は `beginAssistRead` が返した状態 */
export function readAssistResult(result: AssistAskResult, input: AssistReadInput, sent: Pick<AssistReadState, 'lost'>): AssistAnswer {
  if (!result.ok) {
    // 端末が送る直前に同意の無さで止めた（中継の版の断りではない）：同意が要ると言う。「もう一度」は同意を読み直して同意の画面へ進む
    if (result.code === 'consent_required' && result.sent === false) return { ok: false, notice: 'consent_missing', retry: true, quota: 'unsaid' };
    const j = judgeAssistFailure(result.code, result.counted, sent.lost);
    // 中継が受け付けていないと分かり、前の結果も失っていなければ、「減ったか分からない」と言わない
    const unchanged = unsentResult(result) && !sent.lost && j.quota === 'unsaid' && UNSENT_UNCHANGED.includes(j.notice);
    return { ok: false, ...j, ...(unchanged ? { quota: 'unchanged' as const } : {}) };
  }
  const read = readAssistAnswer(result.body, input);
  return read.ok ? { ok: true, response: read } : { ok: false, ...judgeAssistFailure('invalid_response', undefined, sent.lost) };
}

// ─── 文のキー ────────────────────────────────────────────────────────────────

export const ASSIST_NOTICE_KEYS: Record<AssistNotice, MessageKey> = {
  region: 'proplus.ask.blocked.region',
  // 端末はいつも今のアプリの同意の版を送る。断られるのは版が古い時か、中継の登録表が新しい版をまだ知らない時（中継を先に出す）。同意し直しでは通らない
  consent: 'proplus.assist.error.update',
  consent_missing: 'proplus.ask.blocked.consent',
  offline: 'proplus.itinerary.error.offline',
  busy: 'proplus.assist.error.busy',
  rate_limited: 'proplus.itinerary.error.rateLimited',
  result_lost: 'proplus.assist.error.resultLost',
  not_read: 'proplus.assist.error.notRead',
  pro_plus: 'proplus.itinerary.error.proPlus',
  pending_link: 'proplus.itinerary.error.pendingLink',
  quota_short: 'proplus.ask.blocked.quota',
  too_long: 'proplus.assist.error.tooLong',
  out_of_scope: 'proplus.assist.error.outOfScope',
  need_more: 'proplus.assist.error.needMore',
  rejected: 'proplus.assist.error.rejected',
  temporary: 'proplus.assist.error.temporary',
  unavailable: 'proplus.ask.blocked.unavailable',
  unknown: 'proplus.assist.error.unknown',
};

export const ASSIST_CHARGE_KEYS: Record<AssistCharge, MessageKey> = {
  charged: 'proplus.assist.charge.charged',
  unchanged: 'proplus.assist.charge.unchanged',
  unsaid: 'proplus.assist.charge.unsaid',
};

export type AssistContextResultReason = Extract<AssistContextResult, { ok: false }>['reason'];

/** 送る本文を作れなかった時（`buildAssistContext`）の文 */
export const ASSIST_CONTEXT_KEYS: Record<Extract<AssistContextResult, { ok: false }>['reason'], MessageKey> = {
  nothing_to_send: 'proplus.assist.error.nothingToSend',
  too_long: 'proplus.assist.error.tooLong',
  // 選んだ範囲に見える字が無い
  bad_range: 'proplus.assist.error.nothingToSend',
};
