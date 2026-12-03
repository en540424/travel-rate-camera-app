/**
 * PP-04 メモの画面の純粋関数（W-14。React・expo・辞書の値に依らない。`node --test` で検証）。
 * 設計書 §5-2（`TripNote`）・§5-7（上限）・§6-2/§6-3（権限）・INV-14・INV-23・INV-24・D-28。
 *
 * 画面（`app/proplus/notes.tsx`・`notes-edit.tsx`）は薄く保ち、状態の決め・並び・入力の検査・「保存できるか」・文字数の残り・
 * 空の時と権限ごとの表示の決めはここへ置く。画面は直接 `access === …` を書かない（§6-1）。**書き込みを止めるのは store の入口**
 * （`apply`・INV-24）で、ここの `editable` は表示（操作を出すか）を決めるだけ。
 *
 * 画面の状態（`resolveNotesScreen`・上から順に最初に当たったもの）：
 * 1. `hidden`：公開フラグ off。何も出さない（layout が戻す）
 * 2. `loading`：読み込み中。**アクセスより先に見る**（読み込み中の失効した利用者は一時的に `upsell` に見える：§6-3 の 4）
 * 3. `blocked`：読み込めない（理由つき）。PX-06 の途中（`deleteIncomplete`）も同じ扱い。メモの中身は出さない
 * 4. `upsell`：Pro+ でなくデータも無い。メモの中身を出さず、案内だけ
 * 5. `noTrip`：使用中の旅行が無い（旅行を選ぶ案内）
 * 6. `ready`：一覧。`editable`（`full` かつ書ける読み込みの状態）の時だけ追加・編集・削除・固定・並べ替えの操作を出す
 */
import { PROPLUS_LIMITS } from '@/config/proplus-limits';

import type { ProPlusAccess } from './proplus-access-core';
import { listNotes } from './proplus-notes-core';
import { canApplyProPlusOp, proPlusCapability } from './proplus-permissions-core';
import {
  exceedsMaxChars, isLive, trimmed,
  type Attachment, type ProPlusBlockedReason, type ProPlusIssue, type ProPlusLoadStatus, type ProPlusStateV2, type TripNote,
} from './proplus-v2-core';
import type { TripEvent } from './trip-events-core';

// ─── 画面の状態 ────────────────────────────────────────────────────────────────────

/** 利用者に出す操作の一式。`editable` の時だけ全部 true、そうでなければ全部 false（見るだけ） */
export type NoteActions = { add: boolean; save: boolean; delete: boolean; pin: boolean; move: boolean };
export const NOTE_ACTIONS_ALL: NoteActions = { add: true, save: true, delete: true, pin: true, move: true };
export const NOTE_ACTIONS_NONE: NoteActions = { add: false, save: false, delete: false, pin: false, move: false };

export type NotesScreenInput = {
  access: ProPlusAccess;
  loadStatus: ProPlusLoadStatus;
  /** store の `deleteIncomplete`（PX-06 の途中。データを使わず・書かない） */
  deleteIncomplete: boolean;
  /** 使用中の旅行（無ければ null） */
  tripId: number | null;
};

export type NotesScreenState =
  | { kind: 'hidden' }
  | { kind: 'loading' }
  | { kind: 'blocked'; reason: ProPlusBlockedReason }
  | { kind: 'upsell' }
  | { kind: 'noTrip' }
  | { kind: 'ready'; editable: boolean; actions: NoteActions };

/** 書き込める組か：権限の表（§6-2 の `note` の行）と store の入口の組（`canApplyProPlusOp`）の両方を満たす時だけ */
export function canEditNotes(access: ProPlusAccess, loadStatus: ProPlusLoadStatus, deleteIncomplete: boolean): boolean {
  return !deleteIncomplete && proPlusCapability(access, 'note').edit && canApplyProPlusOp(access, loadStatus);
}

export function resolveNotesScreen(i: NotesScreenInput): NotesScreenState {
  if (i.access === 'hidden') return { kind: 'hidden' };
  if (i.loadStatus.status === 'loading') return { kind: 'loading' };
  if (i.loadStatus.status === 'blocked') return { kind: 'blocked', reason: i.loadStatus.reason };
  if (i.deleteIncomplete) return { kind: 'blocked', reason: 'read_error' };
  if (i.access === 'upsell') return { kind: 'upsell' };
  if (i.tripId === null) return { kind: 'noTrip' };
  const editable = canEditNotes(i.access, i.loadStatus, i.deleteIncomplete);
  return { kind: 'ready', editable, actions: editable ? NOTE_ACTIONS_ALL : NOTE_ACTIONS_NONE };
}

/** 一覧の空の時の見せ方：書ける時は追加を促す文、見るだけの時は「ありません」だけ */
export function emptyKind(editable: boolean): 'invite' | 'plain' {
  return editable ? 'invite' : 'plain';
}

/** 編集の画面の状態。`id` を渡した時にメモが無い（削除された・別の端末で消えた）なら、空の追加フォームにせず `notFound` */
export type NoteEditState =
  | { kind: 'hidden' } | { kind: 'loading' } | { kind: 'blocked'; reason: ProPlusBlockedReason } | { kind: 'upsell' } | { kind: 'noTrip' }
  | { kind: 'notFound' }
  /** 見るだけの利用者が追加の画面を直接開いた（ディープリンク）。フォームを出さず、閲覧のみの案内だけ */
  | { kind: 'denied' }
  | { kind: 'form'; mode: 'create' | 'edit'; tripId: number; editable: boolean; actions: NoteActions };

export function resolveNoteEdit(i: NotesScreenInput & { noteId: string | null; notes: readonly TripNote[] }): NoteEditState {
  const base = resolveNotesScreen(i);
  if (base.kind !== 'ready') {
    // 編集の画面は、追加の時だけ旅行が要る。メモを開く時は、メモの旅行を使う（`noTrip` にしない）
    if (!(base.kind === 'noTrip' && i.noteId !== null)) return base;
  }
  const editable = canEditNotes(i.access, i.loadStatus, i.deleteIncomplete);
  if (i.noteId === null) {
    if (!editable || i.tripId === null) return { kind: 'denied' };
    return { kind: 'form', mode: 'create', tripId: i.tripId, editable, actions: NOTE_ACTIONS_ALL };
  }
  const cur = i.notes.find((n) => n.id === i.noteId && isLive(n));
  if (!cur) return { kind: 'notFound' };
  return { kind: 'form', mode: 'edit', tripId: cur.tripId, editable, actions: editable ? NOTE_ACTIONS_ALL : NOTE_ACTIONS_NONE };
}

// ─── 一覧 ──────────────────────────────────────────────────────────────────────────

export type NoteFilter = 'all' | 'linked' | 'unlinked';
export const NOTE_FILTERS: readonly NoteFilter[] = ['all', 'linked', 'unlinked'];

export type NoteRow = {
  note: TripNote;
  /** 結びついた予定の題名。**生きている同じ旅行の予定が無ければ null**（D-28：予定を消すとメモは残り `eventId` が外れる。古い値が残っていても結びつかないメモとして出す） */
  eventTitle: string | null;
  /** 本文の最初の空でない行（長ければ `PREVIEW_MAX` コードポイントで切り、末尾に「…」）。本文が空なら空文字 */
  preview: string;
};

export const PREVIEW_MAX = 60;

/** 本文の最初の空でない行。`PREVIEW_MAX` コードポイントを超えたら切る（切ったことは画面が「…」で示す：`truncated`） */
export function notePreview(body: string): { text: string; truncated: boolean } {
  const first = body.split(/\r?\n/).map((l) => l.trim()).find((l) => l !== '') ?? '';
  const chars = Array.from(first);
  return chars.length > PREVIEW_MAX ? { text: chars.slice(0, PREVIEW_MAX).join(''), truncated: true } : { text: first, truncated: false };
}

/** この旅行の生きている予定（同じ旅行・生きている）の中で `eventId` が指す予定。無ければ null */
export function linkedEvent(eventId: string | null, events: readonly TripEvent[], tripId: number): TripEvent | null {
  if (!eventId) return null;
  return events.find((e) => e.id === eventId && isLive(e) && e.tripId === tripId) ?? null;
}

/** 表示の順（固定が先・その中は `sortKey`）に、予定の題名と本文の冒頭を添えた行にする。使用中の旅行のメモだけ */
export function buildNoteRows(state: Pick<ProPlusStateV2, 'notes' | 'events'>, tripId: number): NoteRow[] {
  return listNotes(state, tripId).map((note) => {
    const ev = linkedEvent(note.eventId, state.events, note.tripId);
    const p = notePreview(note.body);
    return { note, eventTitle: ev ? ev.title : null, preview: p.truncated ? `${p.text}…` : p.text };
  });
}

export function filterNoteRows(rows: readonly NoteRow[], filter: NoteFilter): NoteRow[] {
  if (filter === 'linked') return rows.filter((r) => r.eventTitle !== null);
  if (filter === 'unlinked') return rows.filter((r) => r.eventTitle === null);
  return [...rows];
}

export function noteFilterCounts(rows: readonly NoteRow[]): Record<NoteFilter, number> {
  const linked = rows.filter((r) => r.eventTitle !== null).length;
  return { all: rows.length, linked, unlinked: rows.length - linked };
}

/** Pro+ のまとめの画面に出す件数：生きているメモの数（全旅行） */
export function countLiveNotes(state: Pick<ProPlusStateV2, 'notes'>): number {
  return state.notes.filter(isLive).length;
}

// ─── 並べ替え（固定の中・固定でないものの中で、1つ上・1つ下へ） ────────────────────────

const bySortKey = (a: TripNote, b: TripNote): number => a.sortKey - b.sortKey || a.id.localeCompare(b.id);

/**
 * 並べ替えの計画。`visible` は今の一覧の表示の順（`buildNoteRows` の順。絞り込みの後でもよい）、`all` はその旅行の生きているメモ全部（順は問わない）。
 * 動かせるのは同じ「固定」の組の中だけ（固定が先に出る表示の規則を壊さない）。戻り値の `afterId` は `moveNote` へそのまま渡す
 * （`null`＝先頭へ）。動かせない（組の端・見つからない）時は `null`。
 * - 下へ：組の次のメモの直後
 * - 上へ：組の1つ上のメモの、`sortKey` の順での**直前のメモ（全体で）**の直後（無ければ先頭）。他の組のメモが間にあっても1つ上を越えるだけ
 */
export function planNoteMove(
  visible: readonly TripNote[], all: readonly TripNote[], id: string, direction: 'up' | 'down',
): { afterId: string | null } | null {
  const cur = visible.find((n) => n.id === id);
  if (!cur) return null;
  const group = visible.filter((n) => n.pinned === cur.pinned);
  const idx = group.findIndex((n) => n.id === id);
  if (direction === 'down') {
    const next = group[idx + 1];
    return next ? { afterId: next.id } : null;
  }
  const target = group[idx - 1];
  if (!target) return null;
  const ordered = all.filter((n) => n.id !== id).sort(bySortKey);
  const at = ordered.findIndex((n) => n.id === target.id);
  if (at < 0) return null;
  return { afterId: at === 0 ? null : ordered[at - 1].id };
}

/** 行ごとの「上へ」「下へ」を出せるか（組の端では出さない） */
export function moveAvailability(visible: readonly TripNote[], id: string): { up: boolean; down: boolean } {
  const cur = visible.find((n) => n.id === id);
  if (!cur) return { up: false, down: false };
  const group = visible.filter((n) => n.pinned === cur.pinned);
  const idx = group.findIndex((n) => n.id === id);
  return { up: idx > 0, down: idx >= 0 && idx < group.length - 1 };
}

// ─── 入力（下書き）の検査・文字数の残り ─────────────────────────────────────────────────

export type NoteDraft = { title: string; body: string; pinned: boolean; eventId: string | null };

export const EMPTY_NOTE_DRAFT: NoteDraft = { title: '', body: '', pinned: false, eventId: null };

/** 文字数（コードポイント。core の `exceedsMaxChars` と同じ数え方。絵文字1つ＝1） */
export function charCount(s: string): number {
  return Array.from(s).length;
}

export type DraftCheck = {
  issues: ProPlusIssue[];
  /** 保存してよい（core が受け付ける形）。画面の保存ボタンの有効・無効 */
  canSave: boolean;
  /** 残りの文字数（負なら超過）。題名は前後の空白を除いた数（core と同じ）、本文はそのまま */
  titleRemaining: number;
  bodyRemaining: number;
  titleOver: boolean;
  bodyOver: boolean;
};

/** core の `addNote`・`updateNote` が返す題名・本文の失敗と同じ判定（予定の存在は含まない：`normalizeEventId` が先に外す） */
export function checkDraft(d: NoteDraft): DraftCheck {
  const title = trimmed(d.title);
  const body = typeof d.body === 'string' ? d.body : '';
  const issues: ProPlusIssue[] = [];
  const titleOver = exceedsMaxChars(title, PROPLUS_LIMITS.noteTitleMax);
  const bodyOver = exceedsMaxChars(body, PROPLUS_LIMITS.noteBodyMax);
  if (title === '') issues.push({ code: 'note.titleRequired' });
  else if (titleOver) issues.push({ code: 'note.titleTooLong', params: { max: PROPLUS_LIMITS.noteTitleMax } });
  if (bodyOver) issues.push({ code: 'note.bodyTooLong', params: { max: PROPLUS_LIMITS.noteBodyMax } });
  return {
    issues,
    canSave: issues.length === 0,
    titleRemaining: PROPLUS_LIMITS.noteTitleMax - charCount(title),
    bodyRemaining: PROPLUS_LIMITS.noteBodyMax - charCount(body),
    titleOver,
    bodyOver,
  };
}

/** 保存ボタンを押せるか：書ける・保存中でない・入力が通る・（編集の時）何か変えた */
export function canSubmitDraft(args: { editable: boolean; saving: boolean; draft: NoteDraft; original: NoteDraft | null }): boolean {
  if (!args.editable || args.saving || !checkDraft(args.draft).canSave) return false;
  return args.original === null || !sameDraft(args.draft, args.original);
}

export function sameDraft(a: NoteDraft, b: NoteDraft): boolean {
  return a.title === b.title && a.body === b.body && a.pinned === b.pinned && a.eventId === b.eventId;
}

// ─── 予定との結びつき ────────────────────────────────────────────────────────────────

/**
 * 保存する `eventId`。**生きている同じ旅行の予定を指す時だけその id、それ以外は null**。
 * core の `updateNote` は、`eventId` を渡さないと今の値を検査し直すので、予定が消えて古い値が残るメモは題名を直すだけでも
 * `note.eventNotFound` で失敗する。画面は更新のたびに `eventId` を明示し、この関数で外す。
 */
export function normalizeEventId(eventId: string | null, events: readonly TripEvent[], tripId: number): string | null {
  return linkedEvent(eventId, events, tripId)?.id ?? null;
}

export type EventChoice = { id: string; title: string; month: number; day: number; weekday: number; startsLocal: string };

/** 結びつけられる予定（その旅行の生きている予定）を、開始の順に。日付は `startsLocal` の日付部分（現地の壁時計）から作る */
export function eventChoices(events: readonly TripEvent[], tripId: number): EventChoice[] {
  const out: EventChoice[] = [];
  for (const e of events) {
    if (!isLive(e) || e.tripId !== tripId) continue;
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(e.startsLocal);
    if (!m) continue;
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    out.push({ id: e.id, title: e.title, month: mo, day: d, weekday: new Date(Date.UTC(y, mo - 1, d)).getUTCDay(), startsLocal: e.startsLocal });
  }
  return out.sort((a, b) => (a.startsLocal < b.startsLocal ? -1 : a.startsLocal > b.startsLocal ? 1 : a.id.localeCompare(b.id)));
}

export function draftFromNote(note: TripNote, events: readonly TripEvent[]): NoteDraft {
  return { title: note.title, body: note.body, pinned: note.pinned, eventId: normalizeEventId(note.eventId, events, note.tripId) };
}

// ─── 削除の確認 ──────────────────────────────────────────────────────────────────────

/** このメモに付いている生きている添付の数。メモの削除は添付も論理削除するので、確認の文に件数を出す（0 の時は出さない） */
export function liveAttachmentCount(attachments: readonly Attachment[], noteId: string): number {
  return attachments.filter((a) => isLive(a) && a.owner.type === 'note' && a.owner.id === noteId).length;
}
