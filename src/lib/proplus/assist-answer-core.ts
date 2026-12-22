/**
 * AI 旅行アシスタント（PP-09）の U6：AI の答えの検査と、確認の画面へ渡す案への変換。
 * 設計：`design/pp01-pp09-pp10-data-and-logic-design-2026-12.md` §5-1〜§5-5。
 *
 * 純粋。保存の部品・store・DB・通信を import しない（何も保存しない・直さない）。
 *
 * ■ AI の答えは信用しない入力
 * - 形（欄の欠け・型違い）が違えば全体を失敗。中身の問題はその提案だけを捨てて数える。例外は外へ出さない
 * - AI の文は**文字としてだけ**扱う（解釈しない・リンクにしない）。文にできるのは、用途の表が許す 5 種類の案だけで、削除の種類は無い
 * - 案は全部 `selected: false`（約束の `AssistDraft`）。利用者が選んで確認するまで何も起きない
 */
import { isCategoryId } from '@/config/categories';
import type { TypedTranslator } from '@/i18n';

import {
  ASSIST_LIMITS, ASSIST_USE_RULES, assistCharCount,
  type AssistChange, type AssistDraft, type AssistLimits, type AssistProposal, type AssistRef, type AssistRefs,
  type AssistUse, type AssistUseRule, type EventTimes, type PlaceMatch,
} from './assist-contract-core';
import { checkListDraft, EMPTY_LIST_DRAFT } from './lists-screen-core';
import { checkDraft } from './notes-screen-core';
import { isLive, type ProPlusIssue, type ProPlusStateV2 } from './proplus-v2-core';
import {
  eventRange, findDuplicate, findOverlaps, localToDate, parseLocal, validateEventInput,
  type EventInput, type TripEvent,
} from './trip-events-core';

export type AssistReadResult =
  | { ok: true; answer: string; links: AssistRef[]; drafts: AssistDraft[]; discarded: number }
  | { ok: false };

export type AssistReadInput = {
  use: AssistUse;
  /** 送った時の番号の表 */
  refs: AssistRefs;
  /** 今の状態 */
  state: ProPlusStateV2;
  tripId: number;
  /** 書けるか。false（閲覧のみ）なら案を作らない */
  editable: boolean;
  t: TypedTranslator;
};

/**
 * 問題の印。画面の文が今の辞書に無い物（`changed`・`duplicate_item`・`same_target`）は、画面がこの印から文を出す。
 * `duplicate_item` は警告で、`warnings` には文を入れない。
 */
export type AssistProblemCode = 'read_only' | 'gone' | 'changed' | 'same_target' | 'duplicate_item';

export type AssistDraftCheck = { errors: string[]; warnings: string[]; codes: AssistProblemCode[] };

/** これより長い配列は、答えの形でないとみなす（用途の上限は 20 件。巨大な配列で固まらないため） */
const ARRAY_HARD_MAX = 1000;
/** 文は、上限の何倍かで先に切ってから整える（巨大な文字列で固まらないため） */
const RAW_FACTOR = 10;
/** これより前の年は受けない（`Date.UTC` は 0〜99 年を 1900 年代と読む） */
const YEAR_MIN = 1970;

const PROPOSAL_STRING_FIELDS = ['title', 'date', 'start', 'end', 'category', 'text', 'reason'] as const;

/** URL の始まりと、続く ASCII の URL の文字（日本語などの続きの文は残す） */
const URL_LIKE = /(?:[a-z][a-z0-9+.-]{0,20}:\/\/|www\.|http)[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=%]*/gi;
const HAS_URL = /http|:\/\/|www\./i;
/** 制御文字（改行は別に扱う）・向きの制御文字・行の区切り */
const CONTROLS = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u061c\u200e\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g;
/** 対のサロゲート、または対になっていない 1 つ（Hermes での互換を優先し、Unicode のプロパティの正規表現は使わない） */
const SURROGATES = /[\ud800-\udbff][\udc00-\udfff]|[\ud800-\udfff]/g;
/** それだけでは何も見えない文字：空白・制御・書式・結合の記号・字形の選択子・空の字・タグの文字 */
const INVISIBLE = /\udb40[\udc00-\udfff]|[\s\u0000-\u001f\u007f-\u009f\u00ad\u0300-\u036f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180f\u1ab0-\u1aff\u1dc0-\u1dff\u200b-\u200f\u202a-\u202e\u2060-\u206f\u20d0-\u20ff\u2800\u3099\u309a\u3164\ufe00-\ufe0f\ufe20-\ufe2f\uffa0\ufff0-\ufff8]/g;

// ─── 文字の整え ──────────────────────────────────────────────────────────────────

function isVisible(s: string): boolean {
  return s.replace(INVISIBLE, '') !== '';
}

function cleanBlock(s: string): string {
  return s.replace(/\r\n?/g, '\n').replace(CONTROLS, ' ').replace(SURROGATES, (m) => (m.length === 2 ? m : '\ufffd')).normalize('NFC').trim();
}

function cleanLine(s: string): string {
  return cleanBlock(s).replace(/\n/g, ' ');
}

/** 答え・理由：URL を除いてから、上限で切る */
function prose(s: string, max: number, clean: (v: string) => string): string {
  const text = clean(clean(s.slice(0, max * RAW_FACTOR)).replace(URL_LIKE, ' '));
  const out = Array.from(text).slice(0, max).join('').trim();
  return isVisible(out) ? out : '';
}

/** 題・整えたメモ：途中で切らない。長すぎる・見える文字が無ければ null（URL は呼ぶ側が先に捨てる） */
function exact(s: string, max: number, clean: (v: string) => string): string | null {
  if (s.length > max * RAW_FACTOR) return null;
  const out = clean(s);
  return isVisible(out) && assistCharCount(out) <= max ? out : null;
}

/** 持ち物を比べる形（`trip-events-core` の題の比べ方と同じ） */
function sameItemKey(title: string): string {
  return title.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
}

// ─── 形の検査 ────────────────────────────────────────────────────────────────────

type Shape = { answer: string; refs: number[]; proposals: AssistProposal[] };

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function boundedArray(v: unknown): unknown[] | null {
  return Array.isArray(v) && v.length <= ARRAY_HARD_MAX ? Array.from(v) : null;
}

/** 欄は 1 回だけ読んで写す */
function readShape(body: unknown): Shape | null {
  if (!isRecord(body)) return null;
  const { answer, quota } = body;
  const refs = boundedArray(body.refs);
  const rows = boundedArray(body.proposals);
  if (typeof answer !== 'string' || refs === null || rows === null || !isRecord(quota)) return null;
  const remaining = quota.text_remaining;
  if (remaining !== null && typeof remaining !== 'number') return null;
  if (!refs.every((n) => typeof n === 'number')) return null;
  const proposals: AssistProposal[] = [];
  for (const row of rows) {
    if (!isRecord(row)) return null;
    const copy: Record<string, unknown> = { kind: row.kind, ref: row.ref, ref2: row.ref2 };
    for (const k of PROPOSAL_STRING_FIELDS) copy[k] = row[k];
    if (typeof copy.kind !== 'string' || typeof copy.ref !== 'number' || typeof copy.ref2 !== 'number') return null;
    if (!PROPOSAL_STRING_FIELDS.every((k) => typeof copy[k] === 'string')) return null;
    proposals.push(copy as AssistProposal);
  }
  return { answer, refs: refs as number[], proposals };
}

// ─── 相手の確認 ──────────────────────────────────────────────────────────────────

function liveEvent(state: ProPlusStateV2, id: string, tripId: number): TripEvent | null {
  return state.events.find((e) => e.id === id && isLive(e) && e.tripId === tripId) ?? null;
}

/** 予定の編集の画面の場所の選択肢と同じく、その旅行の生きている場所だけ */
function livePlace(state: ProPlusStateV2, id: string, tripId: number): boolean {
  return state.places.some((p) => p.id === id && isLive(p) && p.tripId === tripId);
}

/** 消えた場所を指したままの予定も「付いている」（U5 が送る条件・U7 が保存する条件と同じく、場所が無いのは null だけ） */
function hasPlace(e: TripEvent): boolean {
  return e.placeId !== null;
}

function packingTitles(state: ProPlusStateV2, tripId: number): string[] {
  return state.listItems.filter((i) => isLive(i) && i.listKind === 'packing' && i.tripId === tripId).map((i) => sameItemKey(i.title));
}

function liveLink(ref: AssistRef, state: ProPlusStateV2, tripId: number): boolean {
  if (ref.kind === 'record') return true; // 記録は state に無い（送った時の表だけで見る）
  if (ref.kind === 'event') return liveEvent(state, ref.id, tripId) !== null;
  if (ref.kind === 'place') return livePlace(state, ref.id, tripId);
  return state.listItems.some((i) => i.id === ref.id && isLive(i) && i.tripId === tripId);
}

// ─── 予定の時刻 ──────────────────────────────────────────────────────────────────

/** 壁時計を UTC の計算器で数にする（時刻帯の変換はしない） */
function wallMinutes(local: string, allDay: boolean): number | null {
  const p = parseLocal(local, allDay);
  return p && p.y >= YEAR_MIN ? Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi) / 60_000 : null;
}

function wallText(minutes: number, allDay: boolean): string {
  return new Date(minutes * 60_000).toISOString().slice(0, allDay ? 10 : 16);
}

/** その時刻帯に、その壁時計の時刻があるか（夏時間の始まりで飛んだ時刻は無い） */
function existsInZone(local: string, tz: string): boolean {
  const at = localToDate(local, tz);
  if (!at) return false;
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  }).formatToParts(at);
  const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}` === local;
}

/**
 * 欄の形（`YYYY-MM-DD`・`HH:mm`）は、組み立てた文字列を `parseLocal` に通して確かめる。
 * `move_event` の欄（空＝今のまま）から、変えた後の時刻を作る。作れなければ null。
 * 終わりが空＝今の長さ（壁時計の差）を保つ。終わりが無い予定は無いまま。終日は日付だけを使い、日数を保つ。
 */
function movedTimes(e: TripEvent, p: Pick<AssistProposal, 'date' | 'start' | 'end'>): EventTimes | null {
  const oldStart = wallMinutes(e.startsLocal, e.allDay);
  const oldEnd = e.endsLocal === null ? null : wallMinutes(e.endsLocal, e.allDay);
  if (oldStart === null || (e.endsLocal !== null && oldEnd === null)) return null;
  const date = p.date || e.startsLocal.slice(0, 10);
  let startsLocal = date;
  let explicitEnd = false;
  if (!e.allDay) {
    startsLocal = `${date}T${p.start || e.startsLocal.slice(11, 16)}`;
    explicitEnd = p.end !== '';
  }
  const start = wallMinutes(startsLocal, e.allDay);
  if (start === null) return null;
  let endsLocal: string | null = null;
  if (explicitEnd) endsLocal = `${date}T${p.end}`;
  else if (oldEnd !== null) endsLocal = wallText(start + (oldEnd - oldStart), e.allDay);
  if (endsLocal !== null) {
    if (wallMinutes(endsLocal, e.allDay) === null) return null;
    if (explicitEnd && endsLocal <= startsLocal) return null;
  }
  return { startsLocal, endsLocal };
}

/** 新しく置く時刻がその時刻帯にあり、終わりが始まりより前にならない（今のままの値は問わない） */
function timesHold(e: TripEvent, after: EventTimes): boolean {
  if (e.allDay) return true;
  if (after.startsLocal !== e.startsLocal && !existsInZone(after.startsLocal, e.tz)) return false;
  if (after.endsLocal === null) return true;
  if (after.endsLocal !== e.endsLocal && !existsInZone(after.endsLocal, e.tz)) return false;
  const range = eventRange({ ...e, ...after });
  return range !== null && range.end.getTime() >= range.start.getTime();
}

function movedInput(e: TripEvent, after: EventTimes): EventInput {
  return {
    tripId: e.tripId, kind: e.kind, title: e.title, startsLocal: after.startsLocal, endsLocal: after.endsLocal, tz: e.tz,
    allDay: e.allDay, placeId: e.placeId, memo: e.memo,
  };
}

// ─── 提案 → 案 ───────────────────────────────────────────────────────────────────

type BuildContext = AssistReadInput & { rule: AssistUseRule; limits: Readonly<AssistLimits>; seen: Set<string> };

function refOf(c: BuildContext, n: number, kind: 'event' | 'place' | 'record' | null): AssistRef | null | 'bad' {
  if (kind === null) return n === 0 ? null : 'bad';
  const ref = c.refs.byNumber.get(n);
  return ref && ref.kind === kind ? ref : 'bad';
}

/** 送った時から変わっていない、この旅行の予定 */
function targetEvent(c: BuildContext, ref: AssistRef | null): TripEvent | null {
  if (!ref || ref.kind !== 'event') return null;
  const e = liveEvent(c.state, ref.id, c.tripId);
  return e && e.updatedAt === ref.updatedAt ? e : null;
}

function categoryAllowed(rule: AssistUseRule, category: string): boolean {
  return category === '' ? rule.categoryMayBeEmpty : rule.proposalCategories.includes(category);
}

/** 同じ中身の案の 2 つ目は null */
function once(c: BuildContext, signature: string, change: AssistChange): AssistChange | null {
  if (c.seen.has(signature)) return null;
  c.seen.add(signature);
  return change;
}

function changeOf(c: BuildContext, p: AssistProposal): AssistChange | null {
  if (!c.rule.proposals.includes(p.kind)) return null;
  const ref = refOf(c, p.ref, c.rule.ref);
  const ref2 = refOf(c, p.ref2, c.rule.ref2);
  if (ref === 'bad' || ref2 === 'bad' || !categoryAllowed(c.rule, p.category)) return null;
  if (HAS_URL.test(p.title) || HAS_URL.test(p.text)) return null;

  switch (p.kind) {
    case 'add_item': {
      const title = exact(p.title, c.limits.title_max_chars, cleanLine);
      if (title === null || !checkListDraft('packing', { ...EMPTY_LIST_DRAFT, title, category: p.category }).canSave) return null;
      const key = sameItemKey(title);
      if (packingTitles(c.state, c.tripId).includes(key)) return null;
      return once(c, `item:${key}`, { kind: 'add_item', title, category: p.category || null });
    }
    case 'add_note': {
      const source = c.state.notes.find((n) => n.id === c.refs.noteId && isLive(n) && n.tripId === c.tripId);
      const title = exact(p.title, c.limits.title_max_chars, cleanLine);
      const body = exact(p.text, c.limits.text_max_chars, cleanBlock);
      if (!source || title === null || body === null) return null;
      if (!checkDraft({ title, body, pinned: false, eventId: null }).canSave) return null;
      if (c.state.notes.some((n) => isLive(n) && n.tripId === c.tripId && n.title === title && n.body === body)) return null;
      return once(c, `note:${JSON.stringify([title, body])}`, { kind: 'add_note', fromNoteId: source.id, title, body });
    }
    case 'move_event': {
      const e = targetEvent(c, ref);
      if (!e) return null;
      const after = movedTimes(e, p);
      if (!after || (after.startsLocal === e.startsLocal && after.endsLocal === e.endsLocal)) return null;
      if (!timesHold(e, after) || !validateEventInput(movedInput(e, after), c.t).ok) return null;
      return once(c, `move:${JSON.stringify([e.id, after])}`, {
        kind: 'move_event', eventId: e.id, before: { startsLocal: e.startsLocal, endsLocal: e.endsLocal }, after, baseUpdatedAt: e.updatedAt,
      });
    }
    case 'link_place': {
      const e = targetEvent(c, ref);
      if (!e || hasPlace(e) || !ref2 || ref2.kind !== 'place') return null;
      const place = c.state.places.find((x) => x.id === ref2.id);
      if (!place || place.updatedAt !== ref2.updatedAt || !livePlace(c.state, ref2.id, c.tripId)) return null;
      return once(c, `link:${JSON.stringify([e.id, ref2.id])}`, { kind: 'link_place', eventId: e.id, placeId: ref2.id, baseUpdatedAt: e.updatedAt });
    }
    case 'set_category': {
      if (!ref || ref.kind !== 'record' || !isCategoryId(p.category) || ref.category === p.category) return null;
      return once(c, `category:${JSON.stringify([ref.id, p.category])}`, { kind: 'set_category', historyId: ref.id, before: ref.category, after: p.category });
    }
    default:
      return null;
  }
}

/** 中継の 200 の本文（`unknown`）を読み、画面に出す答え・行き先・案にする。例外を投げない */
export function readAssistAnswer(body: unknown, i: AssistReadInput): AssistReadResult {
  try {
    const shape = readShape(body);
    if (!shape) return { ok: false };
    const limits = ASSIST_LIMITS[i.use];
    const c: BuildContext = { ...i, rule: ASSIST_USE_RULES[i.use], limits, seen: new Set() };

    const links: AssistRef[] = [];
    for (const n of new Set(shape.refs)) {
      const ref = i.refs.byNumber.get(n);
      if (ref && liveLink(ref, i.state, i.tripId)) links.push(ref);
    }

    const head = shape.proposals.slice(0, limits.proposals_max);
    let discarded = shape.proposals.length - head.length;
    const drafts: AssistDraft[] = [];
    head.forEach((p, index) => {
      const change = i.editable ? changeOf(c, p) : null;
      if (!change) {
        discarded += 1;
        return;
      }
      drafts.push({ key: `ai:${index}`, selected: false, reason: prose(p.reason, limits.reason_max_chars, cleanLine), change });
    });
    return { ok: true, answer: prose(shape.answer, limits.answer_max_chars, cleanBlock), links, drafts, discarded };
  } catch {
    return { ok: false };
  }
}

// ─── 端末の名前の一致 → 案 ────────────────────────────────────────────────────────

/** U4 の名前の一致を `link_place` の案にする。予定と場所が生きていて同じ旅行・予定に場所が無い物だけ */
export function draftsFromPlaceMatches(matches: readonly PlaceMatch[], state: ProPlusStateV2): AssistDraft[] {
  const drafts = new Map<string, AssistDraft>();
  for (const m of matches) {
    const e = state.events.find((x) => x.id === m.eventId && isLive(x));
    if (!e || hasPlace(e)) continue;
    for (const placeId of m.placeIds) {
      if (!livePlace(state, placeId, e.tripId)) continue;
      const key = `match:${JSON.stringify([e.id, placeId])}`;
      drafts.set(key, { key, selected: false, reason: '', change: { kind: 'link_place', eventId: e.id, placeId, baseUpdatedAt: e.updatedAt } });
    }
  }
  return [...drafts.values()];
}

// ─── 選ぶ・検査 ──────────────────────────────────────────────────────────────────

/** 変える相手。足すだけの案は null */
function targetOf(change: AssistChange): string | null {
  if (change.kind === 'move_event' || change.kind === 'link_place') return `event:${change.eventId}`;
  return change.kind === 'set_category' ? `record:${change.historyId}` : null;
}

/** 選ぶ・外す。同じ相手への変更は 1 件だけ（選ぶと、同じ相手のほかの選びを外す） */
export function toggleAssistDraft(drafts: readonly AssistDraft[], key: string): AssistDraft[] {
  const hit = drafts.find((d) => d.key === key);
  if (!hit) return [...drafts];
  const selected = !hit.selected;
  const target = targetOf(hit.change);
  return drafts.map((d) => {
    if (d.key === key) return { ...d, selected };
    return selected && d.selected && target !== null && targetOf(d.change) === target ? { ...d, selected: false } : d;
  });
}

function issueText(issue: ProPlusIssue, t: TypedTranslator): string {
  switch (issue.code) {
    case 'list.titleRequired': return t('proplus.lists.error.titleRequired');
    case 'list.titleTooLong': return t('proplus.lists.error.titleTooLong', issue.params);
    case 'list.categoryInvalid': return t('proplus.lists.error.categoryInvalid');
    case 'note.titleRequired': return t('proplus.notes.error.titleRequired');
    case 'note.titleTooLong': return t('proplus.notes.error.titleTooLong', issue.params);
    case 'note.bodyTooLong': return t('proplus.notes.error.bodyTooLong', issue.params);
    default: return t('proplus.error.saveFailed');
  }
}

/** 選ばれた `move_event` を全部当てた後の、この旅行の予定（`draft` は選ばれていなくても当てる） */
function eventsAfterMoves(state: ProPlusStateV2, tripId: number, draft: AssistDraft, drafts: readonly AssistDraft[]): TripEvent[] {
  const after = new Map<string, EventTimes>();
  const target = targetOf(draft.change);
  for (const d of drafts) {
    if (d.selected && d.change.kind === 'move_event' && targetOf(d.change) !== target) after.set(d.change.eventId, d.change.after);
  }
  if (draft.change.kind === 'move_event') after.set(draft.change.eventId, draft.change.after);
  return state.events.filter((e) => e.tripId === tripId && isLive(e)).map((e) => ({ ...e, ...after.get(e.id) }));
}

/**
 * 確認の画面の検査（`importDraftProblems` と同じ考え）。`errors` があれば保存できない・`warnings` は保存できる。
 * 利用者が直すたび・状態が変わるたびに引き直す。`drafts` は画面に並ぶ順の全部。
 * 記録（`set_category`）の今の値は state に無いので、ここでは見ない（保存の前に読み直す：W5）。
 */
export function assistDraftProblems(i: {
  draft: AssistDraft; drafts: readonly AssistDraft[]; state: ProPlusStateV2; tripId: number;
  tripRange: { startDate: string | null; endDate: string | null } | undefined; editable: boolean; t: TypedTranslator;
}): AssistDraftCheck {
  const { draft, drafts, state, tripId, t } = i;
  const { change } = draft;
  const errors = new Set<string>();
  const warnings = new Set<string>();
  const codes = new Set<AssistProblemCode>();
  const done = (): AssistDraftCheck => ({ errors: [...errors], warnings: [...warnings], codes: [...codes] });
  const block = (code: AssistProblemCode, message: string) => {
    codes.add(code);
    errors.add(message);
  };

  if (!i.editable) {
    block('read_only', t('proplus.error.readOnly'));
    return done();
  }
  const target = targetOf(change);
  if (draft.selected && target !== null && drafts.some((d) => d.key !== draft.key && d.selected && targetOf(d.change) === target)) {
    block('same_target', t('proplus.error.saveFailed'));
  }

  if (change.kind === 'add_item') {
    for (const issue of checkListDraft('packing', { ...EMPTY_LIST_DRAFT, title: change.title, category: change.category ?? '' }).issues) {
      errors.add(issueText(issue, t));
    }
    const key = sameItemKey(change.title);
    const at = drafts.findIndex((d) => d.key === draft.key);
    const earlier = (at === -1 ? drafts : drafts.slice(0, at))
      .some((d) => d.selected && d.change.kind === 'add_item' && sameItemKey(d.change.title) === key);
    if (earlier || packingTitles(state, tripId).includes(key)) codes.add('duplicate_item');
  } else if (change.kind === 'add_note') {
    if (!state.notes.some((n) => n.id === change.fromNoteId && isLive(n) && n.tripId === tripId)) block('gone', t('proplus.notes.error.notFound'));
    for (const issue of checkDraft({ title: change.title, body: change.body, pinned: false, eventId: null }).issues) errors.add(issueText(issue, t));
  } else if (change.kind === 'set_category') {
    if (!isCategoryId(change.after)) errors.add(t('proplus.lists.error.categoryInvalid'));
  } else {
    const e = liveEvent(state, change.eventId, tripId);
    if (!e) {
      block('gone', t('proplus.event.error.notFound'));
      return done();
    }
    if (e.updatedAt !== change.baseUpdatedAt) block('changed', t('proplus.error.saveFailed'));
    if (change.kind === 'link_place') {
      if (!livePlace(state, change.placeId, tripId)) block('gone', t('proplus.error.placeNotFound'));
      if (hasPlace(e)) block('changed', t('proplus.error.saveFailed'));
    } else {
      const v = validateEventInput(movedInput(e, change.after), t, i.tripRange);
      if (!v.ok) v.errors.forEach((m) => errors.add(m));
      else if (!timesHold(e, change.after)) errors.add(t('proplus.event.error.startFormat'));
      else {
        v.warnings.forEach((m) => warnings.add(m));
        const events = eventsAfterMoves(state, tripId, draft, drafts);
        if (findOverlaps(events).some((pair) => pair.some((x) => x.id === e.id))) warnings.add(t('proplus.schedule.overlapRow'));
        if (findDuplicate(events, { tripId, title: e.title, startsLocal: change.after.startsLocal, tz: e.tz }, e.id)) {
          warnings.add(t('proplus.event.duplicate.title'));
        }
      }
    }
  }
  return done();
}
