/**
 * PP-09 相談の流れ（W2）の状態と遷移（設計書 pp09 §3・§5-2・§5-5・§5-8）。純粋な部品：通信・同意の記録・端末の保存・store・DB を読まない。
 * 保存の操作（`assist-apply-core`）も持たない：保存できるのは、利用者が選んで確認した案を `chosenDrafts` で返すだけで、操作を作るのは hook。
 *
 * 段：start → local（端末の答え）／matches（名前の一致）→ confirm（送る内容）→ sending → answer／failed。同意の画面と保存の前の確認は印で持つ。
 * - 送る本文は `confirm` の段で固定し、送り直しも同じ物を使う（作り直すと別の要求になり、二重に数える）
 * - 旅行の切り替え・削除・権利なし（`syncAssist`）で段を捨て、`epoch` を進める。遅れて届いた答えは `epoch` が違えば捨てる
 * - 前の問いと答えは次の要求に入れない。答えと案はこの状態（メモリ）にだけ持つ
 */
import type { AssistAskResult } from '@/lib/ai/ai-gateway-types';
import type { AiRegionStatus } from '@/lib/ai/ai-translation-core';
import type { MessageKey } from '@/i18n';

import { consultCount, type AskCount } from './ask-count-events-core';
import { aiBlockOf, type AiBlock, type AiGate, type ConsultRoute } from './ask-route-core';
import { toggleAssistDraft, type AssistReadInput } from './assist-answer-core';
import type { AssistDropped, AssistPreview } from './assist-context-core';
import type { AssistApplied, AssistDraft, AssistRef, AssistRefs, AssistRequestBody, AssistUse } from './assist-contract-core';
import {
  ASSIST_READ_IDLE, assistEntrance, beginAssistRead, finishAssistRead, judgeAssistFailure, readAssistResult, reusesAssistKey,
  type AssistCharge, type AssistContextResultReason, type AssistEntrance, type AssistJudgement, type AssistPreflight, type AssistReadState,
} from './assist-read-core';
import type { ProPlusAccess } from './proplus-access-core';
import { isLive, type ProPlusLoadStatus, type ProPlusStateV2 } from './proplus-v2-core';

// ─── 中継の状態と、AI の提案が使えない理由 ──────────────────────────────────

export type AssistQuota = {
  /** 残量の照会に成功した（または、この中継では使えないと分かった）。後の照会が失敗しても値は消さない */
  loaded: boolean;
  service: boolean | undefined;
  region: AiRegionStatus | undefined;
  /** 1 回分の数（中継の値）。null＝分からない（送れない） */
  units: number | null;
  remaining: number | null;
  periodEnd: string | null;
  /** 一度も読めていない時の、照会の失敗の知らせ */
  failure: AssistJudgement | null;
};

export const ASSIST_QUOTA_UNKNOWN: AssistQuota = {
  loaded: false, service: undefined, region: undefined, units: null, remaining: null, periodEnd: null, failure: null,
};

export type AssistFlags = { showFlag: boolean; devPreview: boolean; qa: boolean };
export type AssistGateInput = {
  flags: AssistFlags;
  access: AiGate['access'];
  online: boolean;
  /** 端末の同意の記録。null＝まだ読んでいない */
  consented: boolean | null;
  quota: AssistQuota;
};

/** 照会の後の入口と、送る前の判断の材料 */
export function assistGateOf(i: AssistGateInput): { entrance: AssistEntrance; gate: AiGate; units: number | null } {
  const { quota } = i;
  const entrance = assistEntrance({ ...i.flags, service: quota.service, region: quota.region });
  const gate: AiGate = {
    access: i.access, available: true, regionAllowed: true, online: i.online, remaining: quota.remaining, consented: i.consented === true,
  };
  return { entrance, gate, units: quota.units };
}

/**
 * AI の提案・送る欄に出す理由。照会は同意の後なので、照会の前は端末で分かる物だけで決める
 * （1 回分の数が分からないだけで止めると、同意に進めない）
 */
export function assistOfferBlock(i: AssistGateInput, use: AssistUse): AiBlock | null {
  if (i.access !== 'full') return 'entitlement';
  if (!i.quota.loaded) {
    if (!i.online) return 'offline';
    if (i.consented === false) return 'consent';
    return i.quota.failure === null ? null : 'unavailable';
  }
  const { entrance, gate, units } = assistGateOf(i);
  const block = aiBlockOf(
    { ...gate, available: entrance === 'ready' || entrance === 'region', regionAllowed: entrance !== 'region' }, use, units,
  );
  return block === 'consent' && i.consented === null ? null : block;
}

// ─── 状態 ────────────────────────────────────────────────────────────────────

/** 送る 1 件。`confirm` の段で固定する */
export type AssistPlan = {
  use: AssistUse;
  tripId: number;
  /** 件数の記録の入口と層 */
  entry: 'consult' | 'button';
  layer: 3 | 4;
  body: AssistRequestBody;
  refs: AssistRefs;
  preview: AssistPreview;
  dropped: AssistDropped;
};

export type AssistLocalRoute = Extract<ConsultRoute, { kind: 'local' | 'offer' }>;

export type AssistStage =
  | { at: 'start' }
  | { at: 'local'; route: AssistLocalRoute; question: string }
  | { at: 'matches'; drafts: readonly AssistDraft[] }
  | { at: 'confirm'; plan: AssistPlan }
  | { at: 'sending'; plan: AssistPlan }
  | { at: 'answer'; plan: AssistPlan; answer: string; links: readonly AssistRef[]; drafts: readonly AssistDraft[]; discarded: number }
  | { at: 'failed'; plan: AssistPlan; judgement: AssistJudgement };

/** 画面が文にする知らせ。キーは `ASK_*`・`ASSIST_CONTEXT_KEYS`・`AI_BLOCK_KEYS`・`ASSIST_CHARGE_KEYS` */
export type AssistFlowNotice =
  | { kind: 'prompt' }
  | { kind: 'too_long'; max: number }
  | { kind: 'context'; reason: AssistContextResultReason }
  | { kind: 'block'; block: Exclude<AiBlock, 'consent'> }
  /** 旅行の切り替えなどで答えを捨てた。回数の言い方だけ */
  | { kind: 'discarded'; quota: AssistCharge };

export type AssistContextKey = { tripId: number | null; open: boolean };

export type AssistFlow = {
  context: AssistContextKey;
  epoch: number;
  /** 段を替えた回数（保存の台帳を答えごとに分ける） */
  answerNo: number;
  stage: AssistStage;
  notice: AssistFlowNotice | null;
  consentOpen: boolean;
  /** 保存の前の確認を開いている */
  saveConfirm: boolean;
  /** この答え（名前の一致）で流した保存。取り消せるかは今のデータから決める */
  applied: readonly AssistSavedBatch[];
  /** この答えで、ファイルへの保存まで通った案の鍵 */
  written: ReadonlySet<string>;
  /** 取り消した後の案の `key` → 新しい `baseUpdatedAt` */
  rebased: ReadonlyMap<string, string>;
  read: AssistReadState;
};

export const ASSIST_FLOW_START: AssistFlow = {
  context: { tripId: null, open: false }, epoch: 0, answerNo: 0, stage: { at: 'start' }, notice: null, consentOpen: false, saveConfirm: false,
  applied: [], written: new Set(), rebased: new Map(), read: ASSIST_READ_IDLE,
};

/** 段を替える（前の段の確認・保存の控えは捨てる） */
function enter(s: AssistFlow, stage: AssistStage, notice: AssistFlowNotice | null = null): AssistFlow {
  return { ...s, stage, answerNo: s.answerNo + 1, notice, consentOpen: false, saveConfirm: false, applied: [], written: new Set(), rebased: new Map() };
}

const busy = (s: AssistFlow): boolean => s.stage.at === 'sending';
const usable = (s: AssistFlow): boolean => s.context.open && !busy(s);

/** 旅行と開ける状態を合わせる。変われば全部捨てる（送っている要求の控え `read` は残す）。同じなら同じ物を返す */
export function syncAssist(s: AssistFlow, context: AssistContextKey): AssistFlow {
  if (s.context.tripId === context.tripId && s.context.open === context.open) return s;
  const notice: AssistFlowNotice | null = busy(s) ? { kind: 'discarded', quota: 'unsaid' } : null;
  return { ...enter(s, { at: 'start' }, notice), context, epoch: s.epoch + 1 };
}

/** 最初へ戻る。送っている最中は動かない */
export function resetAssist(s: AssistFlow): AssistFlow {
  return busy(s) ? s : enter(s, { at: 'start' });
}

/** 待つのをやめる。旅行の切り替えと同じ：送った要求は取り消せないので控え（`read`）を残し、後から届いた答えは捨てる */
export function releaseSend(s: AssistFlow): AssistFlow {
  return busy(s) ? { ...enter(s, { at: 'start' }, { kind: 'discarded', quota: 'unsaid' }), epoch: s.epoch + 1 } : s;
}

/** 自由な文を 1 回送った（端末の振り分けの結果。AI へは送らない） */
export function submitQuestion(s: AssistFlow, route: ConsultRoute, question: string): { state: AssistFlow; count: AskCount | null } {
  if (!usable(s)) return { state: s, count: null };
  if (route.kind === 'prompt') return { state: enter(s, { at: 'start' }, { kind: 'prompt' }), count: null };
  if (route.kind === 'too_long') return { state: enter(s, { at: 'start' }, { kind: 'too_long', max: route.max }), count: null };
  return { state: enter(s, { at: 'local', route, question }), count: consultCount(route) };
}

/** 場所の関連付け：端末の名前の一致を先に見せる */
export function showMatches(s: AssistFlow, drafts: readonly AssistDraft[]): { state: AssistFlow; count: AskCount | null } {
  if (!usable(s) || drafts.length === 0) return { state: s, count: null };
  return { state: enter(s, { at: 'matches', drafts }), count: { entry: 'button', layer: 2, id: 'place_link', result: 'answered' } };
}

/** 送る内容の確認を出す。`pressed`＝用途のボタンを押した（1 押しで 1 件。端末の答え・一致の後の「AI で提案」は、送った時だけ数える） */
export function showConfirm(s: AssistFlow, plan: AssistPlan, pressed: boolean): { state: AssistFlow; count: AskCount | null } {
  if (!usable(s) || plan.tripId !== s.context.tripId) return { state: s, count: null };
  return { state: enter(s, { at: 'confirm', plan }), count: pressed ? { entry: 'button', layer: plan.layer, id: plan.use, result: 'offered' } : null };
}

/** 送る物を作れなかった（今の段に残る） */
export function contextFailed(s: AssistFlow, reason: AssistContextResultReason): AssistFlow {
  return usable(s) ? { ...s, notice: { kind: 'context', reason } } : s;
}

export function openConsent(s: AssistFlow): AssistFlow {
  return s.stage.at === 'confirm' || s.stage.at === 'failed' ? { ...s, consentOpen: true, notice: null } : s;
}

export function closeConsent(s: AssistFlow): AssistFlow {
  return s.consentOpen ? { ...s, consentOpen: false } : s;
}

export function stopSend(s: AssistFlow, pre: AssistPreflight): AssistFlow {
  return pre.action === 'stop' ? { ...s, notice: { kind: 'block', block: pre.block } } : s;
}

/** 送る対象の計画。失敗の後は「もう一度」を出せる時だけ */
export function sendablePlan(s: AssistFlow): AssistPlan | null {
  if (s.stage.at === 'confirm') return s.stage.plan;
  return s.stage.at === 'failed' && s.stage.judgement.retry ? s.stage.plan : null;
}

/** 失敗の後の「もう一度」で、同じキーで送れないなら確認へ戻す（回数を見せてから送る） */
export function retryNeedsConfirm(s: AssistFlow): boolean {
  return s.stage.at === 'failed' && s.stage.judgement.retry && !reusesAssistKey(s.read, s.stage.plan.body);
}

export function backToConfirm(s: AssistFlow): AssistFlow {
  return s.stage.at === 'failed' ? enter(s, { at: 'confirm', plan: s.stage.plan }) : s;
}

export type AssistSend = { state: AssistFlow; key: string; plan: AssistPlan; epoch: number; count: AskCount | null };

/** 送信を始める。送れる段でない・送っている最中は null。同じキーの送り直しは数えない */
export function beginSend(s: AssistFlow, newKey: () => string): AssistSend | null {
  const plan = sendablePlan(s);
  if (plan === null || !s.context.open) return null;
  const resend = reusesAssistKey(s.read, plan.body);
  const begun = beginAssistRead(s.read, plan.body, newKey);
  if (begun === null) return null;
  return {
    state: { ...enter(s, { at: 'sending', plan }), read: begun.state },
    key: begun.key,
    plan,
    epoch: s.epoch,
    count: resend ? null : { entry: plan.entry, layer: plan.layer, id: plan.use, result: 'sent' },
  };
}

/** 答えが返った。`result` が null（口が例外を投げた）は届いたか分からない扱い */
export function receiveAnswer(
  s: AssistFlow, sent: Pick<AssistSend, 'epoch' | 'plan'>, result: AssistAskResult | null, input: Omit<AssistReadInput, 'use' | 'refs' | 'tripId'>,
): AssistFlow {
  const lost = s.read.lost;
  const read = finishAssistRead(s.read, result);
  const { plan } = sent;
  if (sent.epoch !== s.epoch || s.stage.at !== 'sending') {
    // 画面に出さない。成功は数えた後。失敗で「減っていない」と言うのは、送っていないと分かり、前に失った送信も無い時だけ
    const judged = result === null || result.ok ? null : judgeAssistFailure(result.code, result.counted, lost).quota;
    const unsent = result !== null && !result.ok && result.sent === false && !lost;
    const quota: AssistCharge = result?.ok ? 'charged' : judged === 'charged' ? 'charged' : unsent ? 'unchanged' : 'unsaid';
    return { ...s, read, notice: { kind: 'discarded', quota } };
  }
  const answer = result === null
    ? { ok: false as const, ...judgeAssistFailure('offline', undefined, lost) }
    : readAssistResult(result, { ...input, use: plan.use, refs: plan.refs, tripId: plan.tripId }, { lost });
  if (!answer.ok) {
    const { notice, retry, quota } = answer;
    return { ...enter(s, { at: 'failed', plan, judgement: { notice, retry, quota } }), read };
  }
  const { response } = answer;
  return {
    ...enter(s, { at: 'answer', plan, answer: response.answer, links: response.links, drafts: response.drafts, discarded: response.discarded }),
    read,
  };
}

// ─── 書けるか ──────────────────────────────────────────────────────────────

/** 保存できない理由。終了した旅行は、ほかの Pro+ の画面と同じく書ける（H-X25 5-B）ので、ここに無い */
export type AssistWriteBlock = 'entitlement' | 'unreadable' | 'tripGone' | 'saveUnknown' | 'tripReadOnly';

export const ASSIST_WRITE_BLOCK_KEYS: Record<AssistWriteBlock, MessageKey> = {
  entitlement: 'proplus.error.readOnly',
  unreadable: 'proplus.ask.unreadable',
  tripGone: 'proplus.error.tripGone',
  saveUnknown: 'proplus.notes.saveUnknown',
  // 記録の分類だけ（閲覧のみの旅行の記録は書かない）
  tripReadOnly: 'proplus.assist.records.tripReadOnly',
};

/** 上から順に、最初に当たった理由。null＝書ける。`tripReady`＝旅行の行を読めている（読めないと期間の警告が出ない） */
export function assistWriteBlock(i: {
  access: ProPlusAccess; loadStatus: ProPlusLoadStatus; deleteIncomplete: boolean; tripGone: boolean; saveUnknown: boolean; tripReady: boolean;
}): AssistWriteBlock | null {
  if (i.access !== 'full') return 'entitlement';
  if (i.loadStatus.status === 'loading' || i.loadStatus.status === 'blocked' || i.deleteIncomplete) return 'unreadable';
  if (i.tripGone) return 'tripGone';
  if (i.saveUnknown) return 'saveUnknown';
  return i.tripReady ? null : 'unreadable';
}

// ─── 案を選ぶ・保存の前・取り消し ──────────────────────────────────────────

/** Pro+ のデータの保存に入れられる案。記録の分類は DB の記録なので入れない（`assist-records-core` の道で付ける） */
export const isSavableDraft = (d: AssistDraft): boolean => d.change.kind !== 'set_category';

/** 画面の案。取り消して戻した予定の案は、戻した後の `updatedAt` が今のデータにある時だけ入れ直す */
export function assistDrafts(s: AssistFlow, data: ProPlusStateV2): readonly AssistDraft[] {
  if (s.stage.at !== 'answer' && s.stage.at !== 'matches') return [];
  return s.stage.drafts.map((d) => {
    const next = s.rebased.get(d.key);
    const { change } = d;
    if (next === undefined || (change.kind !== 'move_event' && change.kind !== 'link_place')) return d;
    const restored = data.events.some((e) => e.id === change.eventId && e.updatedAt === next);
    return restored ? { ...d, change: { ...change, baseUpdatedAt: next } } : d;
  });
}

export function toggleDraft(s: AssistFlow, key: string): AssistFlow {
  const { stage } = s;
  if (stage.at !== 'answer' && stage.at !== 'matches') return s;
  const hit = stage.drafts.find((d) => d.key === key);
  if (!hit) return s;
  return { ...s, stage: { ...stage, drafts: toggleAssistDraft(stage.drafts, key) }, saveConfirm: false };
}

export type AssistDraftPatch = { title?: string; category?: string | null; body?: string };

/**
 * 保存の前の確認で直す。直せるのは、確認が開いている時の、選んだ・まだ保存していない案の、持ち物の題と分類・メモの題と本文だけ。
 * `key` と選びは変えない。段が替われば確認の印が落ちるので、前の答えへの直しは入らない
 */
export function editDraft(s: AssistFlow, key: string, patch: AssistDraftPatch, saved: ReadonlySet<string> = new Set()): AssistFlow {
  const { stage } = s;
  if ((stage.at !== 'answer' && stage.at !== 'matches') || !s.saveConfirm || saved.has(key)) return s;
  const hit = stage.drafts.find((d) => d.key === key);
  if (!hit?.selected) return s;
  const { title, category, body } = patch;
  let { change } = hit;
  if (change.kind === 'add_item') {
    change = { ...change, title: title ?? change.title, category: category === undefined ? change.category : category || null };
  } else if (change.kind === 'add_note') {
    change = { ...change, title: title ?? change.title, body: body ?? change.body };
  } else return s;
  return { ...s, stage: { ...stage, drafts: stage.drafts.map((d) => (d.key === key ? { ...d, change } : d)) } };
}

/** 保存の対象：選んだ・まだ保存していない案 */
export function chosenDrafts(drafts: readonly AssistDraft[], saved: ReadonlySet<string>): AssistDraft[] {
  return drafts.filter((d) => d.selected && !saved.has(d.key));
}

export function openSaveConfirm(s: AssistFlow): AssistFlow {
  return s.stage.at === 'answer' || s.stage.at === 'matches' ? { ...s, saveConfirm: true } : s;
}

export function closeSaveConfirm(s: AssistFlow): AssistFlow {
  return s.saveConfirm ? { ...s, saveConfirm: false } : s;
}

/** 保存 1 回分。`kept`＝取り消しで残した行の id（もう取り消しの対象にしない。行は保存されたまま） */
export type AssistSavedBatch = AssistApplied & { kept?: readonly string[] };

/** 取り消しの操作が通った。ファイルへ書けず戻った時も、残さない行は保存のままなので「取り消す」は残る */
export function addKept(s: AssistFlow, epoch: number, batch: AssistSavedBatch, ids: readonly string[]): AssistFlow {
  if (epoch !== s.epoch || ids.length === 0) return s;
  return { ...s, applied: s.applied.map((a) => (a === batch ? { ...a, kept: [...(a.kept ?? []), ...ids] } : a)) };
}

/** 保存できた案の選びを外し（後で直した・消した時に「選択中」へ戻さない）、保存できた事を覚える */
export function deselectDrafts(s: AssistFlow, keys: ReadonlySet<string>): AssistFlow {
  const { stage } = s;
  if ((stage.at !== 'answer' && stage.at !== 'matches') || !stage.drafts.some((d) => d.selected && keys.has(d.key))) return s;
  return { ...s, written: new Set([...s.written, ...keys]), stage: { ...stage, drafts: stage.drafts.map((d) => (d.selected && keys.has(d.key) ? { ...d, selected: false } : d)) } };
}

/** 保存の操作が通った（ファイルへの保存はこの後で失敗し得るので、「保存した」はデータから決める） */
export function addApplied(s: AssistFlow, epoch: number, applied: AssistApplied): AssistFlow {
  return epoch === s.epoch ? { ...s, applied: [...s.applied, applied] } : s;
}

export function addRebased(s: AssistFlow, epoch: number, rebased: ReadonlyMap<string, string>): AssistFlow {
  return epoch === s.epoch ? { ...s, rebased: new Map([...s.rebased, ...rebased]) } : s;
}

/** 保存したままの行が 1 つでもあるか（`except` の id は見ない） */
export function stillSaved(a: AssistApplied, data: ProPlusStateV2, except: readonly string[] = []): boolean {
  return a.created.some((m) => !except.includes(m.id) && (m.kind === 'listItem' ? data.listItems : data.notes)
    .some((x) => x.id === m.id && isLive(x) && x.updatedAt === m.updatedAt))
    || a.changed.some((c) => !except.includes(c.eventId) && data.events.some((e) => e.id === c.eventId && isLive(e) && e.updatedAt === c.updatedAt));
}

/** 最後に押した追加・取り消し。`landed` は書き込みが終わってから一度だけ決める（null＝まだ分からない） */
export type LastWrite<R extends { kept: readonly { id: string }[] } = { kept: readonly { id: string }[] }> = { landed: boolean | null } & (
  | { kind: 'add'; applied: AssistApplied }
  | { kind: 'undo'; applied: AssistApplied; epoch: number; answerNo: number; result: R });

/** 書いた物がデータに在るか。追加＝作った行・変えた予定が在る。取り消し＝残した物のほかは、行が消え、予定が前の値に戻っている */
export function reached(w: LastWrite, data: ProPlusStateV2): boolean {
  const row = (m: AssistApplied['created'][number]) => (m.kind === 'listItem' ? data.listItems : data.notes).some((x) => x.id === m.id && isLive(x));
  const event = (id: string) => data.events.find((e) => e.id === id && isLive(e));
  if (w.kind === 'add') return w.applied.created.every(row) && w.applied.changed.every((c) => event(c.eventId)?.updatedAt === c.updatedAt);
  const kept = new Set(w.result.kept.map((k) => k.id));
  return w.applied.created.every((m) => kept.has(m.id) || !row(m)) && w.applied.changed.every((c) => {
    const e = event(c.eventId);
    return kept.has(c.eventId) || (e !== undefined && e.startsLocal === c.before.startsLocal && e.endsLocal === c.before.endsLocal && e.placeId === c.before.placeId);
  });
}

/** 取り消せる保存（新しい物から） */
export function undoableApplied(s: AssistFlow, data: ProPlusStateV2): AssistSavedBatch | null {
  return [...s.applied].reverse().find((a) => stillSaved(a, data, a.kept)) ?? null;
}

/** 件数を言う保存：取り消せる物。無ければ、取り消しで残した物が在る一番新しい保存 */
export function listedApplied(s: AssistFlow, data: ProPlusStateV2): AssistSavedBatch | null {
  return undoableApplied(s, data) ?? [...s.applied].reverse().find((a) => stillSaved(a, data)) ?? null;
}

/** 回数を使った答えがある（送っている最中を含む）間は、離れる前に確かめる */
export function needsLeaveConfirm(s: AssistFlow): boolean {
  return s.stage.at === 'sending' || s.stage.at === 'answer';
}
