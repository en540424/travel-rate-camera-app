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
 * 5. 経路の引数 `tripId` で旅行を開いた時（H-X25 5-B。`opened-trip-core.ts`）：旅行の行を読んでいる間は `loading`、形が違う・消えた旅行は `tripNotFound`
 *    （`noTrip` の案内とは別の「旅行が見つかりません」。使用中の旅行へ落とさない）。引数が無ければ使われない（`openedGate` を渡さない＝今まで通り）
 * 5b. `noTrip`：使用中の旅行が無い（「進行中（使用中）の旅行がありません」の案内と、旅行を作る・一覧へ行く道：`noTripMessageKey`・`no-trip-guide-core.ts`）
 * 6. `ready`：一覧。`editable`（`full` かつ書ける読み込みの状態）の時だけ追加・編集・削除・固定・並べ替えの操作を出す。
 *    **保存の結果が分からない間（`saveUnknown`）は書き込みを止める**（store の入口が止めるので、操作を出すと全部「保存できません」になる）ので、
 *    操作を出さず、理由の案内（`notice`）を出す。メモの中身は読める（メモリはひとつ前の状態に戻してある）
 *
 * 画面から分岐を出す（W-14 の独立検品 中②）：一覧の行・操作の出し分け（`buildNotesListView`）、編集の部品の出し分け（`noteFormControls`）、
 * 保存・固定・並べ替えの入力は `notes-ops-core.ts` の `buildSaveOp`・`buildPinOp`・`buildMoveOp`。`apply` の結果から「戻る・残る」を決めるのは
 * `screen-flow-core.ts`（メモ以外の画面と共通）。
 */
import { PROPLUS_LIMITS } from '@/config/proplus-limits';
import type { MessageKey } from '@/i18n';

import { NO_TRIP_MESSAGE_KEY } from './no-trip-guide-core';
import type { OpenedTripGate } from './opened-trip-core';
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
  /** store の `saveUnknown`（直前の保存の結果が分からない。次の `load` が成功するまで書き込みを止めている。メモリは前の状態） */
  saveUnknown: boolean;
  /** 使用中の旅行（無ければ null）。経路の引数 `tripId` で開いた時は、その旅行（`screenTripId`。形が違えば null） */
  tripId: number | null;
  /** 経路で開いた旅行の行を読み終えたか（H-X25 5-B。`openedTripView().gate`）。省略＝`ready`（経路で旅行を開いていない。今まで通り） */
  openedGate?: OpenedTripGate;
};

/** 書き込みを止めている理由の案内（見るだけの案内〈AccessNotice〉とは別。権限は `full` のままで、一時的に止まっている） */
export type NotesWriteNotice = 'saveUnknown';

export type NotesScreenState =
  | { kind: 'hidden' }
  | { kind: 'loading' }
  | { kind: 'blocked'; reason: ProPlusBlockedReason }
  | { kind: 'upsell' }
  /** 経路で開いた旅行が見つからない（形が違う・消えた・読めない。H-X25 5-B）。`noTrip`（使用中の旅行が無い）とは別。使用中の旅行へ落とさない */
  | { kind: 'tripNotFound' }
  /** `editable`：権限の上で書ける人か（案内の文は変えない：`noTripMessageKey`。判定の順・値は今まで通り） */
  | { kind: 'noTrip'; editable: boolean }
  /** `tripId`：使用中の旅行（一覧に出す旅行） */
  | { kind: 'ready'; tripId: number; editable: boolean; actions: NoteActions; notice: NotesWriteNotice | null };

/**
 * 書き込める組か：権限の表（§6-2 の `note` の行）と store の入口の組（`canApplyProPlusOp`）の両方を満たし、
 * PX-06 の途中でなく、保存の結果が分からない状態でもない時だけ
 */
export function canEditNotes(access: ProPlusAccess, loadStatus: ProPlusLoadStatus, deleteIncomplete: boolean, saveUnknown: boolean): boolean {
  return !deleteIncomplete && !saveUnknown && proPlusCapability(access, 'note').edit && canApplyProPlusOp(access, loadStatus);
}

export function resolveNotesScreen(i: NotesScreenInput): NotesScreenState {
  if (i.access === 'hidden') return { kind: 'hidden' };
  if (i.loadStatus.status === 'loading') return { kind: 'loading' };
  if (i.loadStatus.status === 'blocked') return { kind: 'blocked', reason: i.loadStatus.reason };
  if (i.deleteIncomplete) return { kind: 'blocked', reason: 'read_error' };
  if (i.access === 'upsell') return { kind: 'upsell' };
  if (i.openedGate === 'loading') return { kind: 'loading' };
  if (i.openedGate === 'missing') return { kind: 'tripNotFound' };
  if (i.tripId === null) return { kind: 'noTrip', editable: canEditNotes(i.access, i.loadStatus, i.deleteIncomplete, false) };
  const editable = canEditNotes(i.access, i.loadStatus, i.deleteIncomplete, i.saveUnknown);
  return { kind: 'ready', tripId: i.tripId, editable, actions: editable ? NOTE_ACTIONS_ALL : NOTE_ACTIONS_NONE, notice: i.saveUnknown ? 'saveUnknown' : null };
}

/**
 * 使用中の旅行が無い時の案内の文（H-X28 3-A：「進行中（使用中）の旅行がありません。」）。書ける人にも見るだけの人にも同じ文（旅行を選んだ後に何ができるかは言わない）なので、
 * `editable` は文を変えない（以前は「書けます」「表示されます」を言い分けていた。署名と呼び出しは残す）。文のキーは `no-trip-guide-core.ts` と同じ
 */
export function noTripMessageKey(_editable: boolean): MessageKey {
  return NO_TRIP_MESSAGE_KEY;
}

/** 書き込みを止めている理由の案内の文（辞書のキー） */
export const WRITE_NOTICE_KEYS: Record<NotesWriteNotice, MessageKey> = { saveUnknown: 'proplus.notes.saveUnknown' };

/** 編集の画面の状態。`id` を渡した時にメモが無い（削除された・別の端末で消えた）なら、空の追加フォームにせず `notFound` */
export type NoteEditState =
  | { kind: 'hidden' } | { kind: 'loading' } | { kind: 'blocked'; reason: ProPlusBlockedReason } | { kind: 'upsell' } | { kind: 'noTrip' }
  /** 追加の旅行（経路の引数 `tripId` で開いた旅行）が見つからない（形が違う・消えた・読めない。H-X25 5-B）。`noTrip` とは別 */
  | { kind: 'tripNotFound' }
  | { kind: 'notFound' }
  /** 見るだけの利用者が追加の画面を直接開いた（ディープリンク）。**旅行の有無より先に判定する**。フォームを出さず、閲覧のみの案内だけ */
  | { kind: 'denied' }
  /** 書ける人が追加の画面を開いたが、保存の結果が分からない間（`saveUnknown`）は書き込みが止まっている。入力欄の無い空のフォームを出さず、理由の案内だけ */
  | { kind: 'writeBlocked'; notice: NotesWriteNotice }
  | { kind: 'form'; mode: 'create' | 'edit'; tripId: number; editable: boolean; actions: NoteActions; notice: NotesWriteNotice | null };

/**
 * 編集の画面の状態。
 * - 経路で開いた旅行の行の読み込み（`openedGate`）は、**追加の時だけ**使う（編集はそのメモ自身の旅行を使う）。見るだけの人は `denied`・保存を止めている間は `writeBlocked` が先
 * - `deleting`：このメモの削除を保存している最中。**保存の途中でメモは一度「無い」状態になり、失敗すると戻る**（engine は書いてから、失敗したら戻す）。
 *   その間にフォームを畳むと、戻った時に作り直されて失敗の理由が消えるので、削除済みの行も同じメモとして扱い、フォームを保つ（権限・読み込みの状態は今のまま計算する）
 */
export function resolveNoteEdit(i: NotesScreenInput & {
  noteId: string | null; notes: readonly TripNote[]; deleting: boolean;
    /** 追加の画面で、もう何か入力した（途中で契約が切れても、フォームを畳まない） */
    keepDraft?: boolean;
}): NoteEditState {
  const { openedGate, ...rest } = i;
  const base = resolveNotesScreen(rest);
  // 追加の途中で書けなくなった（契約が切れた・確かめ直し）：入力のあるフォームは、書けない形で残す（契約が戻れば続けて書ける。予定・場所と同じ）
  if (i.noteId === null && i.keepDraft === true && i.tripId !== null && (base.kind === 'upsell' || base.kind === 'noTrip' || base.kind === 'ready')
    && !canEditNotes(i.access, i.loadStatus, i.deleteIncomplete, false)) {
    return { kind: 'form', mode: 'create', tripId: i.tripId, editable: false, actions: NOTE_ACTIONS_NONE, notice: null };
  }
  if (base.kind !== 'noTrip' && base.kind !== 'ready') return base;
  const notice: NotesWriteNotice | null = i.saveUnknown ? 'saveUnknown' : null;
  if (i.noteId === null) {
    // 追加：**見るだけの人は、旅行の有無・保存の結果が分からない間に依らず denied**（書けない人に「書けます」「保存を止めています」と案内しない）。
    // 書ける人が保存の結果が分からない間に開いたら、空のフォームでなく理由の案内だけ。旅行が要る（旅行が無ければ旅行を選ぶ案内）
    if (!canEditNotes(i.access, i.loadStatus, i.deleteIncomplete, false)) return { kind: 'denied' };
    if (notice !== null) return { kind: 'writeBlocked', notice };
    if (openedGate === 'loading') return { kind: 'loading' };
    if (openedGate === 'missing') return { kind: 'tripNotFound' };
    if (i.tripId === null) return { kind: 'noTrip' };
    return { kind: 'form', mode: 'create', tripId: i.tripId, editable: true, actions: NOTE_ACTIONS_ALL, notice: null };
  }
  // 編集：メモを開く時は、メモ自身の旅行を使う（旅行が未選択でも開ける）。保存の結果が分からない間は、フォームを残して書けない・理由を出す
  const editable = canEditNotes(i.access, i.loadStatus, i.deleteIncomplete, i.saveUnknown);
  const actions = editable ? NOTE_ACTIONS_ALL : NOTE_ACTIONS_NONE;
  const cur = i.notes.find((n) => n.id === i.noteId && (isLive(n) || i.deleting));
  if (!cur) return { kind: 'notFound' };
  return { kind: 'form', mode: 'edit', tripId: cur.tripId, editable, actions, notice };
}

// ─── 一覧 ──────────────────────────────────────────────────────────────────────────

export type NoteFilter = 'all' | 'linked' | 'unlinked';
export const NOTE_FILTERS: readonly NoteFilter[] = ['all', 'linked', 'unlinked'];
/** 絞り込みの名前の辞書のキー。チップの文は `proplus.notes.filter.chip`（`{label}` `{count}`）で組む（辞書の外で連ねない） */
export const NOTE_FILTER_LABELS: Record<NoteFilter, MessageKey> = {
  all: 'proplus.notes.filter.all',
  linked: 'proplus.notes.filter.linked',
  unlinked: 'proplus.notes.filter.unlinked',
};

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
    return { note, eventTitle: ev ? ev.title ?? '' : null, preview: p.truncated ? `${p.text}…` : p.text };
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

// ─── 一覧の見せ方（行ごとの操作の出し分け。画面はこの結果を描くだけ） ──────────────────────────

/** 1つの並べ替え（`moveNote(id, afterId)` へそのまま渡す。`afterId` が null なら先頭へ） */
export type NoteMovePlan = { id: string; afterId: string | null };

export type NoteListItem = {
  row: NoteRow;
  /** 固定のボタン。権限が無ければ null。`pinned`：今は固定中（押すと外れる） */
  pin: { pinned: boolean; label: MessageKey; a11y: MessageKey } | null;
  /** 「上へ」「下へ」。権限が無い・組の端なら null。あれば計画（`afterId` つき）をそのまま持つ */
  up: NoteMovePlan | null;
  down: NoteMovePlan | null;
};

export type NotesListView = {
  /** 使用中の旅行のメモ全部（絞り込みの前） */
  rows: NoteRow[];
  counts: Record<NoteFilter, number>;
  /** 絞り込みのチップ（名前の辞書のキーと件数）。`selected` は今の絞り込み */
  filters: { filter: NoteFilter; label: MessageKey; count: number; selected: boolean }[];
  /** 絞り込みの後の行。操作は権限（`actions`）で出し分けてある */
  items: NoteListItem[];
  /** メモが1件も無い時の見せ方（書ける時は追加を促す文・見るだけの時は「ありません」だけ）。1件でもあれば null */
  empty: 'invite' | 'plain' | null;
  /** メモはあるが、この絞り込みでは0件 */
  filterEmpty: boolean;
  showAdd: boolean;
};

/**
 * 一覧の全部の決め：**使用中の旅行のメモだけ**を、固定が先・並びの順に、絞り込んで、行ごとの操作（固定・上へ・下へ）を権限で出し分ける。
 * 並べ替えの計画（`afterId`）はここで作る（画面が `planNoteMove` の引数を並べ替えない）。権限が無ければ操作は1つも出ない
 */
export function buildNotesListView(args: {
  state: Pick<ProPlusStateV2, 'notes' | 'events'>; tripId: number; filter: NoteFilter; actions: NoteActions;
}): NotesListView {
  const rows = buildNoteRows(args.state, args.tripId);
  const shown = filterNoteRows(rows, args.filter);
  const shownNotes = shown.map((r) => r.note);
  const allNotes = rows.map((r) => r.note);
  const counts = noteFilterCounts(rows);
  const items = shown.map((row): NoteListItem => ({
    row,
    pin: args.actions.pin
      ? {
        pinned: row.note.pinned,
        label: row.note.pinned ? 'proplus.notes.action.unpin' : 'proplus.notes.action.pin',
        a11y: row.note.pinned ? 'proplus.notes.a11y.unpin' : 'proplus.notes.a11y.pin',
      }
      : null,
    up: args.actions.move ? withId(row.note.id, planNoteMove(shownNotes, allNotes, row.note.id, 'up')) : null,
    down: args.actions.move ? withId(row.note.id, planNoteMove(shownNotes, allNotes, row.note.id, 'down')) : null,
  }));
  return {
    rows,
    counts,
    filters: NOTE_FILTERS.map((f) => ({ filter: f, label: NOTE_FILTER_LABELS[f], count: counts[f], selected: f === args.filter })),
    items,
    empty: rows.length === 0 ? (args.actions.add ? 'invite' : 'plain') : null,
    filterEmpty: rows.length > 0 && items.length === 0,
    showAdd: args.actions.add,
  };
}

function withId(id: string, plan: { afterId: string | null } | null): NoteMovePlan | null {
  return plan ? { id, afterId: plan.afterId } : null;
}

/** 小さな操作（固定・上へ・下へ）の押せる範囲を広げる量。見た目は約31pt（文字13pt＋上下の余白7pt）なので、上下に8ptずつで約47pt（≥44pt） */
export const NOTE_ACTION_HIT_SLOP = { top: 8, bottom: 8, left: 6, right: 6 } as const;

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

/**
 * メモの編集の画面が開いたままで、保存済みの値がほかで変わった時（相談の画面から同じメモを直した・結んだ予定が消えた）の読み直し。
 * **下書きが開いた時の値のまま**の時と、下書きが今の保存済みと同じ時だけ、その値を返す（直しかけは消さない）。返した値は `original` と `draft` の両方へ入れる。
 * 保存・削除の途中・保存済みの値が読めない時・追加の画面・見るだけの時は null
 */
export function reloadedDraft(i: {
  mode: 'create' | 'edit'; editable: boolean; busy: boolean; original: NoteDraft | null; draft: NoteDraft; stored: NoteDraft | null;
}): NoteDraft | null {
  if (i.mode !== 'edit' || !i.editable || i.busy || i.original === null || i.stored === null) return null;
  if (sameDraft(i.stored, i.original)) return null;
  return sameDraft(i.draft, i.original) || sameDraft(i.draft, i.stored) ? i.stored : null;
}

/** `reloadedDraft` の値を下書きへ入れる。その間に直していたら、下書きはそのまま */
export function applyReloadPatch(current: NoteDraft, original: NoteDraft | null, next: NoteDraft): NoteDraft {
  return original !== null && sameDraft(current, original) ? next : current;
}

export function sameDraft(a: NoteDraft, b: NoteDraft): boolean {
  return a.title === b.title && a.body === b.body && a.pinned === b.pinned && a.eventId === b.eventId;
}

// ─── 編集の部品の出し分け（画面はこの結果を描くだけ） ─────────────────────────────────────

export type NoteFormControls = {
  /** 題名・本文・固定のスイッチ・予定のチップを触れるか（見るだけ・保存の結果が分からない間は触れない） */
  fieldsEditable: boolean;
  /** 題名・本文を入力欄でなく、選んでコピーできる文字として出す（見るだけ：予約番号などを写せるように） */
  asText: boolean;
  /** 本文のブロックを出すか（文字として出す時、本文が空なら見出しだけを残さない） */
  showBody: boolean;
  /** 文字数の残りを出すか（触れる時だけ） */
  showCounters: boolean;
  showSave: boolean;
  /** 保存の押せる・押せない（`canSubmitDraft`） */
  saveEnabled: boolean;
  /** 保存ボタンの名前：編集は「保存」、追加は「追加」 */
  saveLabel: MessageKey;
  showDelete: boolean;
  deleteEnabled: boolean;
};

export function noteFormControls(a: {
  mode: 'create' | 'edit'; editable: boolean; actions: NoteActions; busy: boolean; draft: NoteDraft; original: NoteDraft | null;
}): NoteFormControls {
  return {
    fieldsEditable: a.editable,
    // 追加で書けないのは、契約が切れて残した下書きだけ：欄を畳まない（打った中身がそのまま見える）
    asText: a.mode !== 'create' && !a.editable,
    showBody: a.mode === 'create' || a.editable || a.draft.body !== '',
    showCounters: a.editable,
    showSave: a.actions.save,
    saveEnabled: canSubmitDraft({ editable: a.editable, saving: a.busy, draft: a.draft, original: a.original }),
    saveLabel: a.mode === 'edit' ? 'common.save' : 'proplus.ui.add',
    showDelete: a.mode === 'edit' && a.actions.delete,
    deleteEnabled: !a.busy,
  };
}

/** 下書きを変える（入力・スイッチ・予定のチップは全部これを通る）。**触れない時は変えない**（見るだけで、どこかの部品から値が変わらないように） */
export function applyDraftPatch(draft: NoteDraft, patch: Partial<NoteDraft>, fieldsEditable: boolean): NoteDraft {
  return fieldsEditable ? { ...draft, ...patch } : draft;
}

/** フォームを開いた時の下書き（編集：そのメモ。予定が消えて古い `eventId` が残っていれば結びつけなしとして読む）。追加なら、またはメモが無ければ null */
export function openNoteDraft(noteId: string | null, notes: readonly TripNote[], events: readonly TripEvent[]): NoteDraft | null {
  if (noteId === null) return null;
  const cur = notes.find((n) => n.id === noteId && isLive(n));
  return cur ? draftFromNote(cur, events) : null;
}

/**
 * 追加の画面が使う旅行：**開いた時の旅行に固定する**（最初に分かった使用中の旅行。途中で使用中の旅行が変わっても、別の旅行へ保存しない）。
 * 開いた時にまだ旅行が決まっていなければ（起動の直後）、最初に決まった旅行。H-X25 5-B：経路の引数 `tripId`（`route`）があればその旅行が先。
 * 3つの core（メモ・予定場所の共通・添付）が持っていた同じ定義を、`opened-trip-core.ts` の1つに集めた（ここは再 export）
 */
export { pinOpenedTripId } from './opened-trip-core';

/**
 * 選ばれている予定のチップ。**下書きの `eventId` が今の予定の候補に無ければ（編集中に結びつけた予定が消えた）、「予定に結びつけない」を選ばれたものとして出す**
 * （どれも選ばれていない見た目にしない。保存の `eventId` も `normalizeEventId` で null になる）。null＝「結びつけない」
 */
export function selectedEventChoice(eventId: string | null, choices: readonly EventChoice[]): string | null {
  return eventId !== null && choices.some((c) => c.id === eventId) ? eventId : null;
}

/**
 * このフォームのメモの旅行が、使用中の旅行と違う時の案内（他の旅行のメモを id で直接開いた時。保存は、そのメモ自身の旅行に書く）。
 * 同じ旅行なら null。違えば案内（使用中の旅行が無い時も）。`trips`（終了した〈アーカイブ済み〉旅行も含む）に無ければ名前は null（消えた旅行）
 */
export function otherTripNotice(args: {
  formTripId: number; activeTripId: number | null; trips: readonly { id: number; name: string }[];
}): { name: string | null } | null {
  if (args.activeTripId === args.formTripId) return null;
  const name = args.trips.find((t) => t.id === args.formTripId)?.name ?? null;
  return { name: name !== null && name.trim() !== '' ? name : null };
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
    out.push({ id: e.id, title: e.title ?? '', month: mo, day: d, weekday: new Date(Date.UTC(y, mo - 1, d)).getUTCDay(), startsLocal: e.startsLocal });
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
