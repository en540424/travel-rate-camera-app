/**
 * PP-04 メモの操作（純粋関数）。設計書 §5-2 の `TripNote`。削除は論理削除。
 * 文言を作らない（失敗は `ProPlusIssue`）。記録（`conversion_history`）・場所・予定の配列には触れない（INV-16）。
 */
import { PROPLUS_LIMITS } from '@/config/proplus-limits';

import { appendSortKey, planMove } from './proplus-sortkey-core';
import {
  detachDeadRefs, fail, isLive, removedPaths, trimmed,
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

function validate(s: ProPlusStateV2, tripId: number, input: Pick<NoteInput, 'title' | 'body' | 'eventId'>): ProPlusIssue[] {
  const issues: ProPlusIssue[] = [];
  const title = trimmed(input.title);
  if (title === '') issues.push({ code: 'note.titleRequired' });
  else if (title.length > PROPLUS_LIMITS.noteTitleMax) issues.push({ code: 'note.titleTooLong', params: { max: PROPLUS_LIMITS.noteTitleMax } });
  if ((input.body ?? '').length > PROPLUS_LIMITS.noteBodyMax) issues.push({ code: 'note.bodyTooLong', params: { max: PROPLUS_LIMITS.noteBodyMax } });
  if (input.eventId) {
    const ev = s.events.find((e) => e.id === input.eventId && isLive(e));
    if (!ev || ev.tripId !== tripId) issues.push({ code: 'note.eventNotFound' });
  }
  return issues;
}

export function addNote(s: ProPlusStateV2, input: NoteInput, clock: Clock): V2Result<TripNote> {
  if (typeof input.tripId !== 'number' || !Number.isFinite(input.tripId)) return fail('note.tripInvalid');
  const issues = validate(s, input.tripId, input);
  if (issues.length) return fail(...issues);
  const now = clock.now();
  const note: TripNote = {
    id: clock.newId(), createdAt: now, updatedAt: now, deletedAt: null,
    tripId: input.tripId, eventId: input.eventId || null, title: trimmed(input.title), body: input.body ?? '',
    pinned: input.pinned ?? false,
    sortKey: appendSortKey(s.notes.filter((n) => isLive(n) && n.tripId === input.tripId)),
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
    ...cur, title: trimmed(next.title), body: next.body, eventId: next.eventId || null,
    pinned: input.pinned ?? cur.pinned, updatedAt: clock.now(),
  };
  return { ok: true, state: { ...s, notes: s.notes.map((n) => (n.id === id ? note : n)) }, value: note };
}

/** メモを論理削除する。付いていた添付も論理削除する（返す相対パスのファイルは、保存できた後で消す） */
export function deleteNote(s: ProPlusStateV2, id: string, clock: Clock): V2Result<DeleteValue> {
  if (!s.notes.some((n) => n.id === id && isLive(n))) return fail('note.notFound');
  const now = clock.now();
  const base: ProPlusStateV2 = { ...s, notes: s.notes.map((n) => (n.id === id ? { ...n, deletedAt: now, updatedAt: now } : n)) };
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
  const notes = s.notes.map((n) => {
    if (n.id === id) return { ...n, sortKey: plan.key, updatedAt: now };
    const re = plan.rebalanced.get(n.id);
    return re !== undefined && isLive(n) && n.tripId === cur.tripId ? { ...n, sortKey: re, updatedAt: now } : n;
  });
  return { ok: true, state: { ...s, notes }, value: notes.find((n) => n.id === id) as TripNote };
}

/** 表示の順：固定したメモが先、その中は `sortKey`（同じなら id）。削除済みは除く。`tripId` を渡すとその旅行だけ */
export function listNotes(s: Pick<ProPlusStateV2, 'notes'>, tripId?: number): TripNote[] {
  return s.notes
    .filter((n) => isLive(n) && (tripId === undefined || n.tripId === tripId))
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.sortKey - b.sortKey || a.id.localeCompare(b.id));
}
