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

import type { OpResultV2 } from './proplus-engine-core';
import { addNote, deleteNote, moveNote, updateNote, type NoteInput } from './proplus-notes-core';
import type { OpContext } from './proplus-store-core';
import type { ProPlusIssue, ProPlusIssueCode, ProPlusStateV2, TripNote, V2Result } from './proplus-v2-core';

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
export const noteOps = {
  add: (input: NoteInput) => (s: ProPlusStateV2, c: OpContext): OpResultV2<TripNote> => toOp(addNote(s, input, c), c),
  update: (id: string, input: Partial<Omit<NoteInput, 'tripId'>>) => (s: ProPlusStateV2, c: OpContext): OpResultV2<TripNote> =>
    toOp(updateNote(s, id, input, c), c),
  remove: (id: string) => (s: ProPlusStateV2, c: OpContext): OpResultV2<null> => {
    const r = deleteNote(s, id, c);
    return r.ok
      ? { ok: true, state: r.state, value: null, removedAttachmentPaths: r.value.removedAttachmentPaths }
      : { ok: false, errors: r.issues.map((i) => noteIssueMessage(i, c.t)) };
  },
  move: (id: string, afterId: string | null) => (s: ProPlusStateV2, c: OpContext): OpResultV2<TripNote> => toOp(moveNote(s, id, afterId, c), c),
};
