/**
 * PP-04 メモの操作を、store の `apply` が受ける形（`(state, ctx) => OpResultV2`）へ包む（W-14。純粋関数・文言は `ctx.t` で作る）。
 *
 * なぜ要るか：メモの core（`proplus-notes-core.ts`）は文言を作らず `V2Result`（`issues`）を返し、store の `apply` は
 * `OpResultV2`（`errors: string[]`）を受ける。`proPlusOps`（`proplus-engine-core.ts`）にはメモの操作が無いので、画面の側のここで包む
 * （store・engine は変えない）。**削除は `removedAttachmentPaths` を必ず渡す**（`apply` が保存できた後で添付のファイルを消す：INV-17）。
 *
 * 失敗の文：core の issue の `code`（`note.*`・`sort.targetNotFound`）を辞書のキーへ対応づける（`NOTE_ISSUE_KEYS`）。
 * 知らない code は一般の失敗の文（`proplus.error.saveFailed`）にする（辞書のキーを引けないまま画面に出さない）。
 */
import type { MessageKey, Params } from '@/i18n';

import { normalizeEventId, type NoteDraft, type NoteMovePlan } from './notes-screen-core';
import type { OpResultV2 } from './proplus-engine-core';
import { addNote, deleteNote, moveNote, updateNote, type NoteInput } from './proplus-notes-core';
import type { OpContext } from './proplus-store-core';
import type { ProPlusIssue, ProPlusIssueCode, ProPlusStateV2, TripNote, V2Result } from './proplus-v2-core';
import type { TripEvent } from './trip-events-core';

/** core の issue code → 辞書のキー（`note.<名前>` → `proplus.notes.error.<名前>`）。メモの操作が返しうる code の全部 */
export const NOTE_ISSUE_KEYS = {
  'note.notFound': 'proplus.notes.error.notFound',
  'note.titleRequired': 'proplus.notes.error.titleRequired',
  'note.titleTooLong': 'proplus.notes.error.titleTooLong',
  'note.bodyTooLong': 'proplus.notes.error.bodyTooLong',
  'note.eventNotFound': 'proplus.notes.error.eventNotFound',
  'note.tripInvalid': 'proplus.notes.error.tripInvalid',
  'note.idDuplicate': 'proplus.notes.error.idDuplicate',
  'sort.targetNotFound': 'proplus.notes.error.sortTargetNotFound',
  'event.notFound': 'proplus.error.eventNotFound',
  'place.notFound': 'proplus.error.placeNotFound',
} as const satisfies Partial<Record<ProPlusIssueCode, MessageKey>>;

export function noteIssueMessage(issue: ProPlusIssue, t: (key: MessageKey, params?: Params) => string): string {
  const key: MessageKey = Object.hasOwn(NOTE_ISSUE_KEYS, issue.code)
    ? NOTE_ISSUE_KEYS[issue.code as keyof typeof NOTE_ISSUE_KEYS]
    : 'proplus.error.saveFailed';
  return t(key, issue.params);
}

function toOp<T>(r: V2Result<T>, ctx: OpContext): OpResultV2<T> {
  return r.ok ? { ok: true, state: r.state, value: r.value } : { ok: false, errors: r.issues.map((i) => noteIssueMessage(i, ctx.t)) };
}

/** `apply((s, c) => noteOps.add(input)(s, c))` の形で使う。入口の検査（権限・読み込み）は `apply` が行う（INV-24） */
/**
 * 更新の入力。**`eventId` は必須**（`string | null`）。core の `updateNote` は `eventId` を渡さないと今の値を検査し直すので、予定が消えて古い値が残るメモは
 * 題名を直すだけでも `note.eventNotFound` で失敗する。型で「渡し忘れ」を止める（画面は `buildSaveOp`・`buildPinOp` を通す）
 */
export type NoteUpdateInput = Partial<Pick<NoteInput, 'title' | 'body' | 'pinned'>> & { eventId: string | null };

export const noteOps = {
  add: (input: NoteInput) => (s: ProPlusStateV2, c: OpContext): OpResultV2<TripNote> => toOp(addNote(s, input, c), c),
  update: (id: string, input: NoteUpdateInput) => (s: ProPlusStateV2, c: OpContext): OpResultV2<TripNote> =>
    toOp(updateNote(s, id, input, c), c),
  remove: (id: string) => (s: ProPlusStateV2, c: OpContext): OpResultV2<null> => {
    const r = deleteNote(s, id, c);
    return r.ok
      ? { ok: true, state: r.state, value: null, removedAttachmentPaths: r.value.removedAttachmentPaths }
      : { ok: false, errors: r.issues.map((i) => noteIssueMessage(i, c.t)) };
  },
  move: (id: string, afterId: string | null) => (s: ProPlusStateV2, c: OpContext): OpResultV2<TripNote> => toOp(moveNote(s, id, afterId, c), c),
};

// ─── 画面が使う操作の組み立て（入力の決めをここへ置く。画面は結果の操作を `apply` へ渡すだけ） ─────────────────

/**
 * 保存の操作。`noteId` があれば更新、無ければ `tripId` の旅行へ追加。**`eventId` は毎回明示し**、生きている同じ旅行の予定を指す時だけその id、
 * それ以外（消えた予定・別の旅行の予定）は null にする。更新は、そのメモ自身の旅行の予定で確かめる（`tripId` はフォームを開いた時の旅行）
 */
export function buildSaveOp(args: { noteId: string | null; tripId: number; draft: NoteDraft; events: readonly TripEvent[] }) {
  const { draft } = args;
  const input = { title: draft.title, body: draft.body, pinned: draft.pinned, eventId: normalizeEventId(draft.eventId, args.events, args.tripId) };
  return args.noteId === null ? noteOps.add({ tripId: args.tripId, ...input }) : noteOps.update(args.noteId, input);
}

/** 固定の切り替え。題名・本文は変えず、`eventId` は毎回明示する（`buildSaveOp` と同じ理由）。予定は、そのメモ自身の旅行の予定で確かめる */
export function buildPinOp(note: Pick<TripNote, 'id' | 'pinned' | 'eventId' | 'tripId'>, events: readonly TripEvent[]) {
  return noteOps.update(note.id, { pinned: !note.pinned, eventId: normalizeEventId(note.eventId, events, note.tripId) });
}

/** 並べ替え（`buildNotesListView` が作った計画をそのまま渡す） */
export function buildMoveOp(plan: NoteMovePlan) {
  return noteOps.move(plan.id, plan.afterId);
}

/** 削除（添付のファイルの削除つき：INV-17。`apply` が保存できた後で消す） */
export function buildRemoveOp(noteId: string) {
  return noteOps.remove(noteId);
}
