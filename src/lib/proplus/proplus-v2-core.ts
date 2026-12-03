/**
 * Pro+ のデータ 版 2 の型・検査・移行・共通の道具（純粋関数・`node --test` で検証・値の import は同じ lib/proplus の core だけ）。
 * 設計の正本：`design/world-data-architecture-2026-12.md` §5-2（版 2 の実体）・§5-3（移行）・INV-14〜INV-16。
 *
 * ■ 版 1 との関係（W-13 まで）
 * 今の保存（`proplus-storage.ts`・`stores/proplus-store.ts`）は版 1（`proplus-store-core.ts` の `ProPlusState`）のまま動く。
 * ここは**別の名前**で版 2 を足す（`ProPlusStateV2`・`PROPLUS_STATE_VERSION_V2`・`EMPTY_PROPLUS_STATE_V2`・`parseProPlusStateV2`）。
 * W-13（保存の層）が、保存・読み込みを版 2 へ切り替える時に名前を入れ替える。版 1 の関数（場所・予定の操作）は版 2 の状態に
 * `liftV1Op` で掛けられる（場所と予定の3配列だけを渡し、結果を戻す）。ただし**削除は版 2 の `deletePlaceV2`・`deleteEventV2` を使う**
 * （メモの `eventId`・持ち物の `placeId`・添付を整えるため）。
 *
 * ■ 文言
 * ここは文言を作らない。検証の失敗は `ProPlusIssue`（ASCII の `code` と数値の `params`）で返し、画面の単位（W-14 以降）が
 * 辞書のキーへ対応づける：`note.*` → `proplus.notes.error.*`・`list.*` → `proplus.lists.error.*`・`reminder.*` → `proplus.reminders.error.*`・
 * `attachment.*` → `proplus.attachments.error.*`（`<種類>.<名前>` の `<名前>` をキーの最後にする）。`event.notFound`・`place.notFound`・
 * `sort.targetNotFound` は4つの名前空間のどれでもないので、既存の `proplus.error.*`・`proplus.place.error.*` 系のキーへ画面の単位が対応づける。
 *
 * ■ 守ること
 * - 削除は論理削除（`deletedAt`）。行は消さない（同期の墓標）
 * - 版 1 から来た3配列の検査は版 1 と同じもの（`hasValidV1Arrays`）を呼ぶ。厳しくしない（INV-15）
 * - 新しい4配列の行は、必須の欄が欠けていたら**捨てずに** `invalid`（黙って消さない）
 */
import type { Place, RecordPlaceLink } from './places-core';
import {
  hasValidV1Arrays, reconcileWithRecords, type Clock, type OpResult, type ProPlusState,
} from './proplus-store-core';
import type { TripEvent } from './trip-events-core';

export const PROPLUS_STATE_VERSION_V2 = 2;

// ─── 型（設計書 §5-2 の表） ───────────────────────────────────────────────────────────

type RowBase = { id: string; createdAt: string; updatedAt: string; deletedAt: string | null };

/** PP-04 メモ。予定の `memo`（短い説明）とは別 */
export type TripNote = RowBase & {
  tripId: number;
  /** 予定のメモにする時。予定を論理削除してもメモは残し、ここだけ外す */
  eventId: string | null;
  title: string;
  body: string;
  pinned: boolean;
  sortKey: number;
};

export type ListKind = 'packing' | 'shopping';
export type PackingPhase = 'before_departure' | 'before_return';

/** PP-05 持ち物・PP-06 買い物リスト。**記録（conversion_history）ではない**（INV-16） */
export type ListItem = RowBase & {
  listKind: ListKind;
  /** 持ち物は必須。買い物だけ null（旅行に属さない日常のリスト） */
  tripId: number | null;
  title: string;
  quantity: number | null;
  /** 持ち物：`PACKING_CATEGORIES` の固定のキー。買い物：自由な文字 */
  category: string | null;
  /** 持ち物だけ */
  phase: PackingPhase | null;
  checked: boolean;
  checkedAt: string | null;
  /** `checked` を最後に変えた時刻（向きに依らない）。競合の規則はこれと比べる（§5-5）。無い時は `createdAt` で比べる */
  checkChangedAt?: string | null;
  /** 買い物：買う場所 */
  placeId: string | null;
  memo: string;
  sortKey: number;
  /** 再利用の元 */
  sourceItemId: string | null;
};

export type ReminderTarget = { type: 'event'; eventId: string } | { type: 'listItem'; listItemId: string } | { type: 'none' };
export type ReminderTrigger =
  | { kind: 'relative'; offsetMinutes: number }
  | { kind: 'absolute'; atLocal: string; tz: string };

/** PP-03 リマインダー。OS の通知の ID はここに持たない（端末ごとに違う） */
export type Reminder = RowBase & {
  tripId: number;
  target: ReminderTarget;
  title: string;
  trigger: ReminderTrigger;
  enabled: boolean;
  doneAt: string | null;
  /** `doneAt` の有無を最後に変えた時刻。競合の規則はこれと比べる（§5-5）。無い時は `createdAt` で比べる */
  doneChangedAt?: string | null;
};

export type AttachmentKind = 'image' | 'pdf' | 'file' | 'url';
export type AttachmentOwner = { type: 'trip' } | { type: 'event' | 'note' | 'listItem'; id: string };

/** PP-07 添付。本体のファイルは `proplus/attachments/` の下に**相対パス**で持つ（INV-17） */
export type Attachment = RowBase & {
  tripId: number;
  owner: AttachmentOwner;
  kind: AttachmentKind;
  title: string;
  /** `attachments/<id>.<ext>`。`url` 以外で必須 */
  relPath: string | null;
  /** `kind === 'url'` の時だけ。`https:` だけ */
  url: string | null;
  mime: string | null;
  byteSize: number | null;
};

export type ProPlusStateV2 = {
  version: typeof PROPLUS_STATE_VERSION_V2;
  /** 以下の3つは版 1 のまま（`places-core.ts`・`trip-events-core.ts`） */
  places: Place[];
  links: RecordPlaceLink[];
  events: TripEvent[];
  notes: TripNote[];
  listItems: ListItem[];
  reminders: Reminder[];
  attachments: Attachment[];
};

export const EMPTY_PROPLUS_STATE_V2: ProPlusStateV2 = {
  version: PROPLUS_STATE_VERSION_V2, places: [], links: [], events: [], notes: [], listItems: [], reminders: [], attachments: [],
};

// ─── 読み込みの状態（`proplus-storage.ts` の LoadResult と store の loading に合わせた名前） ──────────────

export type ProPlusBlockedReason = 'newer_version' | 'invalid' | 'read_error';
/** 読み込みの状態。`loading` は store が読み込み中の間 */
export type ProPlusLoadStatus =
  | { status: 'loading' }
  | { status: 'ok' }
  | { status: 'empty' }
  | { status: 'blocked'; reason: ProPlusBlockedReason };

// ─── 失敗の返し方（文言なし） ──────────────────────────────────────────────────────────

export type ProPlusIssueCode =
  | 'note.notFound' | 'note.titleRequired' | 'note.titleTooLong' | 'note.bodyTooLong' | 'note.eventNotFound' | 'note.tripInvalid'
  | 'list.itemNotFound' | 'list.kindInvalid' | 'list.tripRequired' | 'list.tripInvalid' | 'list.titleRequired' | 'list.titleTooLong'
  | 'list.memoTooLong' | 'list.categoryInvalid' | 'list.categoryTooLong' | 'list.phaseInvalid' | 'list.quantityInvalid'
  | 'list.placeNotFound' | 'list.sourceTripInvalid'
  | 'reminder.notFound' | 'reminder.titleRequired' | 'reminder.titleTooLong' | 'reminder.tripInvalid' | 'reminder.targetNotFound'
  | 'reminder.targetTripMismatch' | 'reminder.triggerInvalid' | 'reminder.offsetInvalid' | 'reminder.relativeNeedsEvent'
  | 'reminder.atLocalInvalid' | 'reminder.tzInvalid'
  | 'attachment.notFound' | 'attachment.tripInvalid' | 'attachment.ownerNotFound' | 'attachment.ownerTripMismatch'
  | 'attachment.kindInvalid' | 'attachment.titleRequired' | 'attachment.titleTooLong' | 'attachment.pathInvalid'
  | 'attachment.urlInvalid' | 'attachment.sizeInvalid' | 'attachment.tooManyForOwner' | 'attachment.fileTooLarge'
  | 'attachment.tripTotalTooLarge'
  | 'event.notFound' | 'place.notFound' | 'sort.targetNotFound';

/** 失敗の1件。`code` は辞書のキーへ対応づける名前（`proplus.<種類>.error.<名前>`）。`params` は文に入れる数（上限など） */
export type ProPlusIssue = { code: ProPlusIssueCode; params?: Record<string, number> };

export type V2Result<T> = { ok: true; state: ProPlusStateV2; value: T } | { ok: false; issues: ProPlusIssue[] };

export function fail(...codes: (ProPlusIssueCode | ProPlusIssue)[]): { ok: false; issues: ProPlusIssue[] } {
  return { ok: false, issues: codes.map((c) => (typeof c === 'string' ? { code: c } : c)) };
}

export function isLive(row: { deletedAt: string | null }): boolean {
  return row.deletedAt === null;
}

/** 文字列なら前後の空白を除く。文字列でなければ空 */
export function trimmed(s: unknown): string {
  return typeof s === 'string' ? s.trim() : '';
}

// ─── 検査（読み込み） ──────────────────────────────────────────────────────────────────

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const isNum = (v: unknown): v is number => typeof v === 'number';
const optStr = (v: unknown): string | null | 'bad' => (v === undefined || v === null ? null : isStr(v) ? v : 'bad');
const optNum = (v: unknown): number | null | 'bad' => (v === undefined || v === null ? null : isNum(v) ? v : 'bad');
const optBool = (v: unknown, dflt: boolean): boolean | 'bad' => (v === undefined || v === null ? dflt : typeof v === 'boolean' ? v : 'bad');

/** 共通の欄を読む。欠けた `updatedAt` は `createdAt`・`deletedAt` は null で補う。`id`・`createdAt` が無ければ null */
function readBase(r: Record<string, unknown>): RowBase | null {
  if (!isStr(r.id) || !isStr(r.createdAt)) return null;
  const updatedAt = r.updatedAt === undefined ? r.createdAt : r.updatedAt;
  const deletedAt = optStr(r.deletedAt);
  if (!isStr(updatedAt) || deletedAt === 'bad') return null;
  return { id: r.id, createdAt: r.createdAt, updatedAt, deletedAt };
}

function readNote(raw: unknown): TripNote | null {
  if (!isObj(raw)) return null;
  const b = readBase(raw);
  if (!b || !isNum(raw.tripId) || !isStr(raw.title) || !isStr(raw.body)) return null;
  const eventId = optStr(raw.eventId);
  const pinned = optBool(raw.pinned, false);
  const sortKey = raw.sortKey === undefined ? 0 : raw.sortKey;
  if (eventId === 'bad' || pinned === 'bad' || !isNum(sortKey)) return null;
  return { ...b, tripId: raw.tripId, eventId, title: raw.title, body: raw.body, pinned, sortKey };
}

function readListItem(raw: unknown): ListItem | null {
  if (!isObj(raw)) return null;
  const b = readBase(raw);
  if (!b || (raw.listKind !== 'packing' && raw.listKind !== 'shopping') || !isStr(raw.title)) return null;
  const tripId = raw.tripId === undefined || raw.tripId === null ? null : raw.tripId;
  if (tripId !== null && !isNum(tripId)) return null;
  if (raw.listKind === 'packing' && tripId === null) return null; // 持ち物の tripId は必須
  const quantity = optNum(raw.quantity);
  const category = optStr(raw.category);
  const phase = raw.phase === undefined || raw.phase === null ? null : raw.phase;
  if (phase !== null && phase !== 'before_departure' && phase !== 'before_return') return null;
  const checked = optBool(raw.checked, false);
  const checkedAt = optStr(raw.checkedAt);
  const checkChangedAt = optStr(raw.checkChangedAt);
  const placeId = optStr(raw.placeId);
  const memo = raw.memo === undefined || raw.memo === null ? '' : raw.memo;
  const sortKey = raw.sortKey === undefined ? 0 : raw.sortKey;
  const sourceItemId = optStr(raw.sourceItemId);
  if (
    quantity === 'bad' || category === 'bad' || checked === 'bad' || checkedAt === 'bad' || checkChangedAt === 'bad' ||
    placeId === 'bad' || !isStr(memo) || !isNum(sortKey) || sourceItemId === 'bad'
  ) return null;
  const item: ListItem = {
    ...b, listKind: raw.listKind, tripId, title: raw.title, quantity, category, phase, checked, checkedAt, placeId, memo, sortKey, sourceItemId,
  };
  // 欄の時刻は補わない（無い時は比べる側が createdAt を使う。§5-2）
  if (raw.checkChangedAt !== undefined) item.checkChangedAt = checkChangedAt;
  return item;
}

function readTarget(v: unknown): ReminderTarget | null {
  if (!isObj(v)) return null;
  if (v.type === 'none') return { type: 'none' };
  if (v.type === 'event' && isStr(v.eventId)) return { type: 'event', eventId: v.eventId };
  if (v.type === 'listItem' && isStr(v.listItemId)) return { type: 'listItem', listItemId: v.listItemId };
  return null;
}

function readTrigger(v: unknown): ReminderTrigger | null {
  if (!isObj(v)) return null;
  if (v.kind === 'relative' && isNum(v.offsetMinutes)) return { kind: 'relative', offsetMinutes: v.offsetMinutes };
  if (v.kind === 'absolute' && isStr(v.atLocal) && isStr(v.tz)) return { kind: 'absolute', atLocal: v.atLocal, tz: v.tz };
  return null;
}

function readReminder(raw: unknown): Reminder | null {
  if (!isObj(raw)) return null;
  const b = readBase(raw);
  const target = readTarget(raw.target);
  const trigger = readTrigger(raw.trigger);
  if (!b || !isNum(raw.tripId) || !isStr(raw.title) || !target || !trigger) return null;
  const enabled = optBool(raw.enabled, true);
  const doneAt = optStr(raw.doneAt);
  const doneChangedAt = optStr(raw.doneChangedAt);
  if (enabled === 'bad' || doneAt === 'bad' || doneChangedAt === 'bad') return null;
  const r: Reminder = { ...b, tripId: raw.tripId, target, title: raw.title, trigger, enabled, doneAt };
  if (raw.doneChangedAt !== undefined) r.doneChangedAt = doneChangedAt;
  return r;
}

const ATTACHMENT_KINDS: readonly string[] = ['image', 'pdf', 'file', 'url'];

function readOwner(v: unknown): AttachmentOwner | null {
  if (!isObj(v)) return null;
  if (v.type === 'trip') return { type: 'trip' };
  if ((v.type === 'event' || v.type === 'note' || v.type === 'listItem') && isStr(v.id)) return { type: v.type, id: v.id };
  return null;
}

function readAttachment(raw: unknown): Attachment | null {
  if (!isObj(raw)) return null;
  const b = readBase(raw);
  const owner = readOwner(raw.owner);
  if (!b || !owner || !isNum(raw.tripId) || !isStr(raw.kind) || !ATTACHMENT_KINDS.includes(raw.kind) || !isStr(raw.title)) return null;
  const relPath = optStr(raw.relPath);
  const url = optStr(raw.url);
  const mime = optStr(raw.mime);
  const byteSize = optNum(raw.byteSize);
  if (relPath === 'bad' || url === 'bad' || mime === 'bad' || byteSize === 'bad') return null;
  return { ...b, tripId: raw.tripId, owner, kind: raw.kind as AttachmentKind, title: raw.title, relPath, url, mime, byteSize };
}

function readRows<T>(v: unknown, read: (x: unknown) => T | null): T[] | null {
  if (v === undefined) return []; // 版 2 の中での追加に備え、無い配列は空で補う
  if (!Array.isArray(v)) return null;
  const out: T[] = [];
  for (const x of v) {
    const row = read(x);
    if (row === null) return null; // 必須の欄が欠けた行は捨てずに invalid（黙って消さない）
    out.push(row);
  }
  return out;
}

/**
 * 版 2 の保存ファイルの中身を検査する。版が新しい・形が違う時は理由を返し、呼び出し側は上書きしない。
 * - `version > 2` は `newer_version`。**版 1（`version: 1`）の中身は `invalid`**（版 1 のファイルは `parseProPlusState` で読み、
 *   `migrateV1toV2` を通す。版 2 のファイルに版 1 の中身が入っていることは無い）
 * - 場所・紐付け・予定は版 1 と同じ検査（`hasValidV1Arrays`）。値はそのまま通す（変えない）
 */
export function parseProPlusStateV2(raw: unknown): { ok: true; state: ProPlusStateV2 } | { ok: false; reason: 'newer_version' | 'invalid' } {
  if (!isObj(raw)) return { ok: false, reason: 'invalid' };
  if (!isNum(raw.version)) return { ok: false, reason: 'invalid' };
  if (raw.version > PROPLUS_STATE_VERSION_V2) return { ok: false, reason: 'newer_version' };
  if (raw.version !== PROPLUS_STATE_VERSION_V2) return { ok: false, reason: 'invalid' };
  if (!hasValidV1Arrays(raw)) return { ok: false, reason: 'invalid' };
  const notes = readRows(raw.notes, readNote);
  const listItems = readRows(raw.listItems, readListItem);
  const reminders = readRows(raw.reminders, readReminder);
  const attachments = readRows(raw.attachments, readAttachment);
  if (!notes || !listItems || !reminders || !attachments) return { ok: false, reason: 'invalid' };
  return {
    ok: true,
    state: {
      version: PROPLUS_STATE_VERSION_V2,
      places: raw.places as Place[], links: raw.links as RecordPlaceLink[], events: raw.events as TripEvent[],
      notes, listItems, reminders, attachments,
    },
  };
}

// ─── 移行 ──────────────────────────────────────────────────────────────────────────────

/**
 * 版 1 → 版 2。版 1 の3配列をそのまま写し（値は変えない・同じ配列を指す）、新しい4配列を空で足す。入力を書き換えない。
 * 版 1 のファイルの扱い（読むだけで書き換え・改名・削除しない）は保存の層（W-13）。
 */
export function migrateV1toV2(v1: ProPlusState): ProPlusStateV2 {
  return {
    version: PROPLUS_STATE_VERSION_V2,
    places: v1.places, links: v1.links, events: v1.events,
    notes: [], listItems: [], reminders: [], attachments: [],
  };
}

// ─── 版 1 の操作（場所・予定）を版 2 の状態に掛ける ────────────────────────────────────────

/** 版 2 の状態から、版 1 の操作へ渡す形（3配列だけ）を作る */
export function toV1(s: ProPlusStateV2): ProPlusState {
  return { version: 1, places: s.places, links: s.links, events: s.events };
}

/** 版 1 の状態の結果を、版 2 の状態へ戻す（新しい4配列はそのまま残す） */
export function mergeV1(s: ProPlusStateV2, v1: ProPlusState): ProPlusStateV2 {
  return { ...s, places: v1.places, links: v1.links, events: v1.events };
}

/**
 * 版 1 の操作（`addPlace`・`updatePlace`・`addEvent`・`updateEvent`・`setRecordPlace`）を版 2 の状態に掛ける。
 * **削除（`deletePlace`・`deleteEvent`）と `reconcileWithRecords` はここへ通さず、版 2 の `deletePlaceV2`・`deleteEventV2`・
 * `reconcileWithRecordsV2` を使う**（他の配列の参照を整えるため）。
 */
export function liftV1Op<T>(
  s: ProPlusStateV2, op: (v1: ProPlusState) => OpResult<T>,
): { ok: true; state: ProPlusStateV2; value: T; warnings?: string[] } | { ok: false; errors: string[] } {
  const r = op(toV1(s));
  if (!r.ok) return r;
  return { ok: true, state: mergeV1(s, r.state), value: r.value, ...(r.warnings ? { warnings: r.warnings } : {}) };
}

// ─── 参照の整え・削除（版 2） ────────────────────────────────────────────────────────────

function ownerAlive(s: ProPlusStateV2, o: AttachmentOwner): boolean {
  if (o.type === 'trip') return true;
  if (o.type === 'event') return s.events.some((e) => e.id === o.id && isLive(e));
  if (o.type === 'note') return s.notes.some((n) => n.id === o.id && isLive(n));
  return s.listItems.some((i) => i.id === o.id && isLive(i));
}

/**
 * 消えた（論理削除された・無い）相手への参照を外し、持ち主が消えた添付を論理削除する。同じ状態を返す時は同じ参照を返す。
 * - `TripNote.eventId`（消えた予定）→ null
 * - `ListItem.placeId`（消えた場所）→ null
 * - 持ち主（予定・メモ・持ち物/買い物）が消えた添付 → 論理削除（生きたままだと旅行の合計の容量に数えられ、画面からは見えない孤児になるため）
 * 残すもの：リマインダー（対象が消えても行は残す。鳴らさないだけ：`planNotifications`）
 */
export function detachDeadRefs(s: ProPlusStateV2, now: string): { state: ProPlusStateV2; removedAttachments: Attachment[] } {
  const liveEvent = new Set(s.events.filter(isLive).map((e) => e.id));
  const livePlace = new Set(s.places.filter(isLive).map((p) => p.id));
  let changed = false;
  const notes = s.notes.map((n) => {
    if (n.eventId !== null && !liveEvent.has(n.eventId)) { changed = true; return { ...n, eventId: null, updatedAt: now }; }
    return n;
  });
  const listItems = s.listItems.map((i) => {
    if (i.placeId !== null && !livePlace.has(i.placeId)) { changed = true; return { ...i, placeId: null, updatedAt: now }; }
    return i;
  });
  const interim: ProPlusStateV2 = { ...s, notes, listItems };
  const removed: Attachment[] = [];
  const attachments = s.attachments.map((a) => {
    if (isLive(a) && !ownerAlive(interim, a.owner)) { changed = true; removed.push(a); return { ...a, deletedAt: now, updatedAt: now }; }
    return a;
  });
  if (!changed) return { state: s, removedAttachments: [] };
  return { state: { ...interim, attachments }, removedAttachments: removed };
}

/** 論理削除した添付の相対パス（保存できた後でファイルを消すために呼び手へ返す。INV-17） */
export function removedPaths(removed: Attachment[]): string[] {
  return removed.map((a) => a.relPath).filter((p): p is string => p !== null);
}

export type DeleteValue = { removedAttachmentPaths: string[] };

/** 場所を論理削除し、この場所への記録の紐付け・予定の場所・持ち物/買い物の場所を外す（版 1 の `deletePlace` の版 2 版） */
export function deletePlaceV2(s: ProPlusStateV2, id: string, clock: Clock): V2Result<DeleteValue> {
  if (!s.places.some((p) => p.id === id && isLive(p))) return fail('place.notFound');
  const now = clock.now();
  const base: ProPlusStateV2 = {
    ...s,
    places: s.places.map((p) => (p.id === id ? { ...p, deletedAt: now, updatedAt: now } : p)),
    links: s.links.filter((l) => l.placeId !== id),
    events: s.events.map((e) => (e.placeId === id ? { ...e, placeId: null, updatedAt: now } : e)),
  };
  const d = detachDeadRefs(base, now);
  return { ok: true, state: d.state, value: { removedAttachmentPaths: removedPaths(d.removedAttachments) } };
}

/** 予定を論理削除する。メモは残して `eventId` だけ外す。その予定に付いた添付は論理削除する。リマインダーは残す */
export function deleteEventV2(s: ProPlusStateV2, id: string, clock: Clock): V2Result<DeleteValue> {
  if (!s.events.some((e) => e.id === id && isLive(e))) return fail('event.notFound');
  const now = clock.now();
  const base: ProPlusStateV2 = {
    ...s,
    events: s.events.map((e) => (e.id === id ? { ...e, deletedAt: now, updatedAt: now } : e)),
  };
  const d = detachDeadRefs(base, now);
  return { ok: true, state: d.state, value: { removedAttachmentPaths: removedPaths(d.removedAttachments) } };
}

/**
 * 記録が消えた後の整理（版 1 の `reconcileWithRecords` の版 2 版）。場所が論理削除された時の参照も整える。
 * 変わらない時は同じ状態の参照を返す。
 */
export function reconcileWithRecordsV2(s: ProPlusStateV2, existingHistoryIds: ReadonlySet<number>, clock: Clock): ProPlusStateV2 {
  const v1 = toV1(s);
  const next = reconcileWithRecords(v1, existingHistoryIds, clock);
  if (next === v1) return s;
  return detachDeadRefs(mergeV1(s, next), clock.now()).state;
}
