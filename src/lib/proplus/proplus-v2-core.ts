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
 * - **知らない欄は残して書き戻す**（新しい4配列の行・その中の `target`・`trigger`・`owner`・状態の最上位）。版 2 の中で後の Build が
 *   欄を足しても、古い Build が読んで保存し直す時に消さない。`__proto__`・`constructor`・`prototype` のキーだけは持ち回らない。
 *   操作はどれも行を `...cur` で作り直すので知らない欄を落とさない。射影・検索・通知には出さない（INV-19 の許可リスト）
 * - **保存の直前に `assertSerializableV2`**（W-13）：成功を返した状態は、JSON にして読み直すと元と同じ値になる
 * - 文字数の上限は**コードポイントの数**で数える（`exceedsMaxChars`）
 */
import { pruneAfterRecordsDeleted, type Place, type RecordPlaceLink } from './places-core';
import {
  hasValidV1Arrays, type Clock, type OpResult, type ProPlusState,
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
  /** 同じ id の行（生きている・削除済みの両方）が既にある。id は端末内で作る UUID なので、画面に出る前提ではない（一般の失敗の文でよい） */
  | 'note.idDuplicate' | 'list.idDuplicate' | 'reminder.idDuplicate' | 'attachment.idDuplicate'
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

/**
 * 文字数の上限を超えるか。**コードポイントの数**で数える（絵文字1つ＝1。UTF-16 の長さ `.length` では2と数えて拒んでしまう）。
 * 見た目の1文字〈書記素〉では数えない（`Intl.Segmenter` の対応が Hermes で不確かなため）。版 1 の関数の数え方は変えない。
 * 長さが上限以下なら必ず超えず・上限の2倍を超えれば必ず超える（コードポイント ≤ UTF-16 の長さ ≤ 2 × コードポイント）ので、巨大な文字列は数えずに決まる。
 */
export function exceedsMaxChars(s: string, max: number): boolean {
  if (s.length <= max) return false;
  if (s.length > max * 2) return true;
  return Array.from(s).length > max;
}

/** `-0` を `0` にする（`JSON.stringify(-0)` は `"0"`。読み直すと `0` で、値が変わるのを避ける） */
export const noNegZero = (n: number): number => (n === 0 ? 0 : n);

/** 同じ id の行が（生きている・削除済みの両方で）あるか */
export function hasRowId(rows: readonly { id: string }[], id: string): boolean {
  return rows.some((r) => r.id === id);
}

// ─── 添付の相対パス（INV-17）。`removedPaths` が使うので、添付の操作ではなくここに置く（`proplus-attachments-core.ts` が再公開する） ───

export const ATTACHMENT_DIR = 'attachments/';

/**
 * 添付の相対パスの検査（INV-17）：`attachments/` で始まり、その下にフォルダを作らず、`..`・`\`・`:`・絶対パス・
 * 制御文字・先頭が `.` のファイル名を含まない
 */
export function isValidAttachmentRelPath(p: unknown): p is string {
  if (typeof p !== 'string' || !p.startsWith(ATTACHMENT_DIR)) return false;
  const name = p.slice(ATTACHMENT_DIR.length);
  if (name === '' || name.startsWith('.') || name.includes('..')) return false;
  return /^[A-Za-z0-9._-]+$/.test(name);
}

// ─── 検査（読み込み） ──────────────────────────────────────────────────────────────────

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
/** 有限の数だけ（`1e999` は JSON から `Infinity` で読めるが、書くと `null` になり次の起動で読めなくなる） */
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** 持ち回らないキー（原型の汚染を避ける） */
const FORBIDDEN_KEYS: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype']);

/** 知らない欄（`known` に無いキー）だけを写す。**値はそのまま**（JSON から読んだ値）。`__proto__`・`constructor`・`prototype` は写さない */
function carryUnknown(raw: Record<string, unknown>, known: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(raw)) {
    if (FORBIDDEN_KEYS.has(k) || known.includes(k)) continue;
    out[k] = raw[k];
  }
  return out;
}

const BASE_KEYS = ['id', 'createdAt', 'updatedAt', 'deletedAt'] as const;
/** 版 2 の新しい4種類の行の、今の Build が知っている欄（検索の結果などで、これだけに絞る時にも使う） */
export const NOTE_KEYS = [...BASE_KEYS, 'tripId', 'eventId', 'title', 'body', 'pinned', 'sortKey'] as const;
export const LIST_ITEM_KEYS = [
  ...BASE_KEYS, 'listKind', 'tripId', 'title', 'quantity', 'category', 'phase', 'checked', 'checkedAt', 'checkChangedAt', 'placeId', 'memo', 'sortKey', 'sourceItemId',
] as const;
export const REMINDER_KEYS = [...BASE_KEYS, 'tripId', 'target', 'title', 'trigger', 'enabled', 'doneAt', 'doneChangedAt'] as const;
export const ATTACHMENT_KEYS = [...BASE_KEYS, 'tripId', 'owner', 'kind', 'title', 'relPath', 'url', 'mime', 'byteSize'] as const;

/** 行を、知っている欄だけにする（知らない欄を外へ出さない：射影・検索。無い欄は足さない） */
export function pickKnown<T extends object>(row: T, keys: readonly string[]): T {
  const out: Record<string, unknown> = {};
  for (const k of keys) if (Object.prototype.hasOwnProperty.call(row, k)) out[k] = (row as Record<string, unknown>)[k];
  return out as T;
}

/** 新しい4種類の行を、知っている欄だけにして外（検索の結果など）へ出す。`target`・`trigger`・`owner` の中の知らない欄も外す */
export const knownNote = (n: TripNote): TripNote => pickKnown(n, NOTE_KEYS);
export const knownListItem = (i: ListItem): ListItem => pickKnown(i, LIST_ITEM_KEYS);
export const knownReminder = (r: Reminder): Reminder => ({ ...pickKnown(r, REMINDER_KEYS), target: canonTarget(r.target), trigger: canonTrigger(r.trigger) });
export const knownAttachment = (a: Attachment): Attachment => ({ ...pickKnown(a, ATTACHMENT_KEYS), owner: canonOwner(a.owner) });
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
  return { ...carryUnknown(raw, NOTE_KEYS), ...b, tripId: raw.tripId, eventId, title: raw.title, body: raw.body, pinned, sortKey } as TripNote;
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
  const item = {
    ...carryUnknown(raw, LIST_ITEM_KEYS),
    ...b, listKind: raw.listKind, tripId, title: raw.title, quantity, category, phase, checked, checkedAt, placeId, memo, sortKey, sourceItemId,
  } as ListItem;
  // 欄の時刻は補わない（無い時は比べる側が createdAt を使う。§5-2）
  if (raw.checkChangedAt !== undefined) item.checkChangedAt = checkChangedAt;
  return item;
}

function readTarget(v: unknown): ReminderTarget | null {
  if (!isObj(v)) return null;
  if (v.type === 'none') return { ...carryUnknown(v, ['type']), type: 'none' } as ReminderTarget;
  if (v.type === 'event' && isStr(v.eventId)) return { ...carryUnknown(v, ['type', 'eventId']), type: 'event', eventId: v.eventId } as ReminderTarget;
  if (v.type === 'listItem' && isStr(v.listItemId)) return { ...carryUnknown(v, ['type', 'listItemId']), type: 'listItem', listItemId: v.listItemId } as ReminderTarget;
  return null;
}

function readTrigger(v: unknown): ReminderTrigger | null {
  if (!isObj(v)) return null;
  if (v.kind === 'relative' && isNum(v.offsetMinutes)) {
    return { ...carryUnknown(v, ['kind', 'offsetMinutes']), kind: 'relative', offsetMinutes: v.offsetMinutes } as ReminderTrigger;
  }
  if (v.kind === 'absolute' && isStr(v.atLocal) && isStr(v.tz)) {
    return { ...carryUnknown(v, ['kind', 'atLocal', 'tz']), kind: 'absolute', atLocal: v.atLocal, tz: v.tz } as ReminderTrigger;
  }
  return null;
}

/**
 * 操作の入力から、**知っている欄だけ**で作り直す（呼び手が渡したオブジェクトをそのまま持たない。知らない欄・`NaN` などが行に入らないように）。
 * 検査（`validate`）を通った後の値に使う。
 */
export function canonTarget(t: ReminderTarget): ReminderTarget {
  if (t.type === 'event') return { type: 'event', eventId: t.eventId };
  if (t.type === 'listItem') return { type: 'listItem', listItemId: t.listItemId };
  return { type: 'none' };
}

export function canonTrigger(g: ReminderTrigger): ReminderTrigger {
  return g.kind === 'relative'
    ? { kind: 'relative', offsetMinutes: noNegZero(g.offsetMinutes) }
    : { kind: 'absolute', atLocal: g.atLocal, tz: g.tz };
}

export function canonOwner(o: AttachmentOwner): AttachmentOwner {
  return o.type === 'trip' ? { type: 'trip' } : { type: o.type, id: o.id };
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
  const r = { ...carryUnknown(raw, REMINDER_KEYS), ...b, tripId: raw.tripId, target, title: raw.title, trigger, enabled, doneAt } as Reminder;
  if (raw.doneChangedAt !== undefined) r.doneChangedAt = doneChangedAt;
  return r;
}

const ATTACHMENT_KINDS: readonly string[] = ['image', 'pdf', 'file', 'url'];

function readOwner(v: unknown): AttachmentOwner | null {
  if (!isObj(v)) return null;
  if (v.type === 'trip') return { ...carryUnknown(v, ['type']), type: 'trip' } as AttachmentOwner;
  if ((v.type === 'event' || v.type === 'note' || v.type === 'listItem') && isStr(v.id)) {
    return { ...carryUnknown(v, ['type', 'id']), type: v.type, id: v.id } as AttachmentOwner;
  }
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
  // 相対パスはここでは検査しない（検査して `invalid` にすると、1行のために全データが読めなくなる）。パスを使う側（削除の操作・掃除）が
  // `isValidAttachmentRelPath` を通ったものだけを返す
  return { ...carryUnknown(raw, ATTACHMENT_KEYS), ...b, tripId: raw.tripId, owner, kind: raw.kind as AttachmentKind, title: raw.title, relPath, url, mime, byteSize } as Attachment;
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
  if (typeof raw.version !== 'number') return { ok: false, reason: 'invalid' };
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
      // 状態の最上位の知らないキーも残す（版 2 の中で後の Build が足したもの）
      ...carryUnknown(raw, ['version', 'places', 'links', 'events', 'notes', 'listItems', 'reminders', 'attachments']),
      version: PROPLUS_STATE_VERSION_V2,
      places: raw.places as Place[], links: raw.links as RecordPlaceLink[], events: raw.events as TripEvent[],
      notes, listItems, reminders, attachments,
    } as ProPlusStateV2,
  };
}

// ─── 保存の直前の検査（W-13 が呼ぶ） ───────────────────────────────────────────────────────

/** 値の比べ方：JSON を通って同じになる値だけを「同じ」とする。数は `===`（`-0` と `0` は同じ・`NaN` は違う）・`undefined` の欄は無い欄と同じ */
function sameJsonValue(a: unknown, b: unknown): boolean {
  if (typeof a === 'number' || typeof b === 'number') return typeof a === 'number' && typeof b === 'number' && a === b;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return a === b;
  const arrA = Array.isArray(a);
  if (arrA !== Array.isArray(b)) return false;
  if (arrA) {
    const x = a as unknown[];
    const y = b as unknown[];
    return x.length === y.length && x.every((v, i) => sameJsonValue(v, y[i]));
  }
  const isPlain = (o: object): boolean => {
    const p = Object.getPrototypeOf(o);
    return p === Object.prototype || p === null;
  };
  if (!isPlain(a) || !isPlain(b)) return false; // Date・Map など：JSON を通ると別のものになる
  const ra = a as Record<string, unknown>;
  const rb = b as Record<string, unknown>;
  const ka = Object.keys(ra).filter((k) => ra[k] !== undefined);
  const kb = Object.keys(rb).filter((k) => rb[k] !== undefined);
  return ka.length === kb.length && ka.every((k) => Object.prototype.hasOwnProperty.call(rb, k) && sameJsonValue(ra[k], rb[k]));
}

export type SerializableCheck = { ok: true } | { ok: false; reason: 'stringify_failed' | 'parse_failed' | 'mismatch' };

/**
 * 保存の直前の検査：状態を JSON にして `parseProPlusStateV2` に通し、`ok` で、読んだ結果が元と同じ値になるかを返す。
 * `NaN`・`Infinity`（JSON では `null` になる）・型の違う欄など、**保存すると次の起動で読めなくなる（全データが `blocked`）状態**を保存の前に止める。
 * 版 2 の全部の公開している操作は「成功を返した状態はこの検査を通る」（性質テスト）。通らない時は保存せず、画面は一般の失敗を出す。
 * 純粋関数（保存はしない）。
 */
export function assertSerializableV2(state: ProPlusStateV2): SerializableCheck {
  let text: string | undefined;
  try {
    text = JSON.stringify(state);
  } catch {
    return { ok: false, reason: 'stringify_failed' };
  }
  if (typeof text !== 'string') return { ok: false, reason: 'stringify_failed' };
  let back: unknown;
  try {
    back = JSON.parse(text);
  } catch {
    return { ok: false, reason: 'parse_failed' };
  }
  const r = parseProPlusStateV2(back);
  if (!r.ok) return { ok: false, reason: 'parse_failed' };
  return sameJsonValue(state, r.state) ? { ok: true } : { ok: false, reason: 'mismatch' };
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
 * 残すもの：リマインダー（対象が消えても行は残す。鳴らさないだけ：`isReminderActive`）
 * **直すのは生きている行だけ**（削除済みの行の `eventId`・`placeId`・`updatedAt` は書き換えない）
 */
export function detachDeadRefs(s: ProPlusStateV2, now: string): { state: ProPlusStateV2; removedAttachments: Attachment[] } {
  const liveEvent = new Set(s.events.filter(isLive).map((e) => e.id));
  const livePlace = new Set(s.places.filter(isLive).map((p) => p.id));
  let changed = false;
  const notes = s.notes.map((n) => {
    if (isLive(n) && n.eventId !== null && !liveEvent.has(n.eventId)) { changed = true; return { ...n, eventId: null, updatedAt: now }; }
    return n;
  });
  const listItems = s.listItems.map((i) => {
    if (isLive(i) && i.placeId !== null && !livePlace.has(i.placeId)) { changed = true; return { ...i, placeId: null, updatedAt: now }; }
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

/**
 * 論理削除した添付の、保存の後で消すファイルの相対パス（呼び手へ返す。INV-17）。**`isValidAttachmentRelPath` を通るものだけ**
 * （読み込みは相対パスを検査しない〈全データが止まるため〉ので、壊れた・書き換えられた行が `../` や絶対パスを持っていても、
 * アプリの外のパスを返さない。通らない行は論理削除だけして、パスは返さない）
 */
export function removedPaths(removed: Attachment[]): string[] {
  return removed.map((a) => a.relPath).filter((p): p is string => isValidAttachmentRelPath(p));
}

export type DeleteValue = { removedAttachmentPaths: string[] };

/**
 * 場所を論理削除し、この場所への記録の紐付け・予定の場所・持ち物/買い物の場所を外す（版 1 の `deletePlace` の版 2 版）。
 * 予定・持ち物/買い物は**生きている行だけ**直す（削除済みの行は書き換えない。版 1 の `deletePlace` は削除済みの予定の `placeId` も外すが、版 1 は変えない）
 */
export function deletePlaceV2(s: ProPlusStateV2, id: string, clock: Clock): V2Result<DeleteValue> {
  const cur = s.places.find((p) => p.id === id && isLive(p));
  if (!cur) return fail('place.notFound');
  const now = clock.now();
  const base: ProPlusStateV2 = {
    ...s,
    places: s.places.map((p) => (p === cur ? { ...p, deletedAt: now, updatedAt: now } : p)),
    links: s.links.filter((l) => l.placeId !== id),
    events: s.events.map((e) => (isLive(e) && e.placeId === id ? { ...e, placeId: null, updatedAt: now } : e)),
  };
  const d = detachDeadRefs(base, now);
  return { ok: true, state: d.state, value: { removedAttachmentPaths: removedPaths(d.removedAttachments) } };
}

/** 予定を論理削除する。メモは残して `eventId` だけ外す。その予定に付いた添付は論理削除する。リマインダーは残す */
export function deleteEventV2(s: ProPlusStateV2, id: string, clock: Clock): V2Result<DeleteValue> {
  const cur = s.events.find((e) => e.id === id && isLive(e));
  if (!cur) return fail('event.notFound');
  const now = clock.now();
  const base: ProPlusStateV2 = {
    ...s,
    events: s.events.map((e) => (e === cur ? { ...e, deletedAt: now, updatedAt: now } : e)),
  };
  const d = detachDeadRefs(base, now);
  return { ok: true, state: d.state, value: { removedAttachmentPaths: removedPaths(d.removedAttachments) } };
}

/**
 * 記録が消えた後の整理（版 1 の `reconcileWithRecords` の版 2 版）。消えた記録の紐付けを外し、**どこからも使われなくなった場所**を論理削除する。
 * `keepPlaces` の時は、消えた記録の紐付けを外すだけで、場所もほかの行も変えない（H-X82 ③。記録の削除の合図からはこちら）。
 * 「使われている場所」は、版 1 の関数が見る**生きている予定の `placeId`** に、**生きている持ち物/買い物の `placeId`** を足した集合
 * （買い物リストが「買う場所」にしている場所を、記録を消しただけで消さない）。版 1 の関数は呼ばず、同じ手順を `pruneAfterRecordsDeleted` で行う（版 1 は変えない）。
 * 変わらない時は同じ状態の参照を返す。
 */
export function reconcileWithRecordsV2(s: ProPlusStateV2, existingHistoryIds: ReadonlySet<number>, clock: Clock, { keepPlaces = false } = {}): ProPlusStateV2 {
  const deleted = new Set(s.links.filter((l) => !existingHistoryIds.has(l.historyId)).map((l) => l.historyId));
  if (deleted.size === 0) return s;
  if (keepPlaces) return { ...s, links: s.links.filter((l) => existingHistoryIds.has(l.historyId)) };
  const used = new Set<string>();
  for (const e of s.events) if (isLive(e) && e.placeId) used.add(e.placeId);
  for (const i of s.listItems) if (isLive(i) && i.placeId) used.add(i.placeId);
  const r = pruneAfterRecordsDeleted(s.links, existingHistoryIds, used, deleted);
  const now = clock.now();
  const orphan = new Set(r.orphanPlaceIds);
  const next: ProPlusStateV2 = {
    ...s,
    links: r.links,
    places: s.places.map((p) => (orphan.has(p.id) && isLive(p) ? { ...p, deletedAt: now, updatedAt: now } : p)),
  };
  return detachDeadRefs(next, now).state;
}
