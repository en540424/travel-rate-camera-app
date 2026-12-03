/**
 * PP-04 メモの操作（純粋関数）。設計書 §5-2 の `TripNote`。削除は論理削除。
 * 文言を作らない（失敗は `ProPlusIssue`）。記録（`conversion_history`）・場所・予定の配列には触れない（INV-16）。
 */
import { PROPLUS_LIMITS } from '@/config/proplus-limits';

import { appendSortKey, planMove } from './proplus-sortkey-core';
import {
  detachDeadRefs, exceedsMaxChars, fail, hasRowId, isLive, noNegZero, removedPaths, trimmed,
  type DeleteValue, type ProPlusIssue, type ProPlusStateV2, type TripNote, type V2Result,
} from './proplus-v2-core';
import type { Clock } from './proplus-store-core';

export type NoteInput = {
  tripId: number;
  eventId?: string | null;
  title: string;
  body?: string;
  pinned?: boolean;
};

/** 文字列だけを通す（文字でない値は空。保存すると読み直せなくなるため） */
const textOrEmpty = (v: unknown): string => (typeof v === 'string' ? v : '');

function validate(s: ProPlusStateV2, tripId: number, input: Pick<NoteInput, 'title' | 'body' | 'eventId'>): ProPlusIssue[] {
  const issues: ProPlusIssue[] = [];
  const title = trimmed(input.title);
  if (title === '') issues.push({ code: 'note.titleRequired' });
  else if (exceedsMaxChars(title, PROPLUS_LIMITS.noteTitleMax)) issues.push({ code: 'note.titleTooLong', params: { max: PROPLUS_LIMITS.noteTitleMax } });
  if (exceedsMaxChars(textOrEmpty(input.body), PROPLUS_LIMITS.noteBodyMax)) issues.push({ code: 'note.bodyTooLong', params: { max: PROPLUS_LIMITS.noteBodyMax } });
  if (input.eventId) {
    const ev = s.events.find((e) => e.id === input.eventId && isLive(e));
    if (!ev || ev.tripId !== tripId) issues.push({ code: 'note.eventNotFound' });
  }
  return issues;
}

export function addNote(s: ProPlusStateV2, input: NoteInput, clock: Clock): V2Result<TripNote> {
  if (typeof input.tripId !== 'number' || !Number.isFinite(input.tripId)) return fail('note.tripInvalid');
  const tripId = noNegZero(input.tripId);
  const issues = validate(s, tripId, input);
  if (issues.length) return fail(...issues);
  const id = clock.newId();
  if (typeof id !== 'string' || hasRowId(s.notes, id)) return fail('note.idDuplicate');
  const now = clock.now();
  const note: TripNote = {
    id, createdAt: now, updatedAt: now, deletedAt: null,
    tripId, eventId: input.eventId || null, title: trimmed(input.title), body: textOrEmpty(input.body),
    pinned: input.pinned === true,
    sortKey: appendSortKey(s.notes.filter((n) => isLive(n) && n.tripId === tripId)),
  };
  return { ok: true, state: { ...s, notes: [...s.notes, note] }, value: note };
}

/** 旅行は付け替えない。`eventId` は入力で明示された時だけ変える（null で外す） */
export function updateNote(s: ProPlusStateV2, id: string, input: Partial<Omit<NoteInput, 'tripId'>>, clock: Clock): V2Result<TripNote> {
  const cur = s.notes.find((n) => n.id === id && isLive(n));
  if (!cur) return fail('note.notFound');
  const next = {
    title: input.title ?? cur.title,
    body: input.body ?? cur.body,
    eventId: input.eventId === undefined ? cur.eventId : input.eventId,
  };
  const issues = validate(s, cur.tripId, next);
  if (issues.length) return fail(...issues);
  const note: TripNote = {
    ...cur, title: trimmed(next.title), body: typeof next.body === 'string' ? next.body : cur.body, eventId: next.eventId || null,
    pinned: typeof input.pinned === 'boolean' ? input.pinned : cur.pinned, updatedAt: clock.now(),
  };
  return { ok: true, state: { ...s, notes: s.notes.map((n) => (n === cur ? note : n)) }, value: note };
}

/** メモを論理削除する。付いていた添付も論理削除する（返す相対パスのファイルは、保存できた後で消す） */
export function deleteNote(s: ProPlusStateV2, id: string, clock: Clock): V2Result<DeleteValue> {
  const cur = s.notes.find((n) => n.id === id && isLive(n));
  if (!cur) return fail('note.notFound');
  const now = clock.now();
  const base: ProPlusStateV2 = { ...s, notes: s.notes.map((n) => (n === cur ? { ...n, deletedAt: now, updatedAt: now } : n)) };
  const d = detachDeadRefs(base, now);
  return { ok: true, state: d.state, value: { removedAttachmentPaths: removedPaths(d.removedAttachments) } };
}

/** 並べ替え：`afterId`（同じ旅行の別のメモ）の直後へ。null なら先頭。間が詰まったら、その旅行のメモだけ振り直す */
export function moveNote(s: ProPlusStateV2, id: string, afterId: string | null, clock: Clock): V2Result<TripNote> {
  const cur = s.notes.find((n) => n.id === id && isLive(n));
  if (!cur) return fail('note.notFound');
  const scope = s.notes.filter((n) => isLive(n) && n.tripId === cur.tripId);
  const plan = planMove(scope, id, afterId);
  if (!plan) return fail('sort.targetNotFound');
  const now = clock.now();
  let moved: TripNote = cur;
  const notes = s.notes.map((n) => {
    if (n === cur) { moved = { ...n, sortKey: plan.key, updatedAt: now }; return moved; }
    const re = plan.rebalanced.get(n.id);
    return re !== undefined && isLive(n) && n.tripId === cur.tripId ? { ...n, sortKey: re, updatedAt: now } : n;
  });
  return { ok: true, state: { ...s, notes }, value: moved };
}

/** 表示の順：固定したメモが先、その中は `sortKey`（同じなら id）。削除済みは除く。`tripId` を渡すとその旅行だけ */
export function listNotes(s: Pick<ProPlusStateV2, 'notes'>, tripId?: number): TripNote[] {
  return s.notes
    .filter((n) => isLive(n) && (tripId === undefined || n.tripId === tripId))
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.sortKey - b.sortKey || a.id.localeCompare(b.id));
}
