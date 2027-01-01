/**
 * 旅行の表紙（`trips.cover_photo`・`cover_x`・`cover_y`・`cover_scale`。`design/trip-cover-design-2027-01.md` §1）を書く**唯一の場所**と、
 * 使っている写真を数える場所。書くのはこの 4 列と `updated_at` だけ。`insertTrip`・`updateTrip`・`UPDATABLE_TRIP_COLUMNS` はこの列を扱わない。
 *
 * 列は v8（`V8_COLUMNS` の #15〜#18）。版 7 の DB（守りが閉じた端末・本番）には無いので、どの関数も列を確かめてから使う。
 * **確かめる・読むのに失敗した時は投げる**（「表紙なし」にすると、片付けが使っている写真を消し得る）。
 */
import type { SQLiteDatabase } from 'expo-sqlite';

import { coverColumns, type TripCover } from '@/config/trip-cover';
import { getImageUris } from '@/db/queries/history';
import type { TripRow } from '@/db/queries/trips';

const COLUMNS = ['cover_photo', 'cover_x', 'cover_y', 'cover_scale'] as const;

// HX-1-GUARD: merge の時に外す（守りが無くなれば、どの DB も版 8。列の確認と呼び手の分岐を消す）
const COVER_READY = new WeakSet<object>();

/** 4 列が全部あるか。見つかった時だけ覚える（移行より前に呼んだ接続を後で取り違えない） */
export async function hasTripCoverColumns(db: SQLiteDatabase): Promise<boolean> {
  if (COVER_READY.has(db)) return true;
  const present = await tripColumns(db);
  const ready = COLUMNS.every((name) => present.has(name));
  if (ready) COVER_READY.add(db);
  return ready;
}

/** 表紙の名前を読めるか（ほかの 3 列が欠けていても、名前が在れば「使っている」に数える） */
async function hasCoverPhotoColumn(db: SQLiteDatabase): Promise<boolean> {
  return COVER_READY.has(db) || (await tripColumns(db)).has('cover_photo');
}

async function tripColumns(db: SQLiteDatabase): Promise<Set<string>> {
  const rows = await db.getAllAsync<{ name: string }>('PRAGMA table_info(trips)');
  return new Set(rows.map((r) => String(r.name).toLowerCase()));
}

/** この旅行の表紙の写真の名前。表紙が無い・旅行が無い・列の無い DB は null */
export async function getTripCoverPhoto(db: SQLiteDatabase, id: number): Promise<string | null> {
  if (!(await hasCoverPhotoColumn(db))) return null;
  const row = await db.getFirstAsync<{ cover_photo: string | null }>('SELECT cover_photo FROM trips WHERE id = ?', id);
  return row?.cover_photo ?? null;
}

/**
 * `photos/` の中の、使っている写真の全部：全部の記録の写真と、全部の旅行（終了した旅行も含む）の表紙。
 * **消してよいかを決める所（使っていない写しの片付け・旅行の削除・全データの削除）は、必ずこれを通す。**
 */
export async function getPhotosInUse(db: SQLiteDatabase): Promise<string[]> {
  const records = await getImageUris(db, null);
  if (!(await hasCoverPhotoColumn(db))) return records;
  const covers = await db.getAllAsync<{ cover_photo: string }>('SELECT DISTINCT cover_photo FROM trips WHERE cover_photo IS NOT NULL');
  return [...records, ...covers.map((r) => r.cover_photo)];
}

/** 表紙を書く（null は外す）。4 列をいつも 1 文で一緒に書く。列の無い DB では何も書かずに false・旅行が無ければ false */
export async function setTripCover(db: SQLiteDatabase, id: number, cover: TripCover | null): Promise<boolean> {
  if (!(await hasTripCoverColumns(db))) return false;
  const v = coverColumns(cover);
  const result = await db.runAsync(
    "UPDATE trips SET cover_photo = ?, cover_x = ?, cover_y = ?, cover_scale = ?, updated_at = datetime('now') WHERE id = ?",
    v.cover_photo, v.cover_x, v.cover_y, v.cover_scale, id,
  );
  return result.changes === 1;
}

/** `id` の旅行の表紙を書き換えた配列（Web の `setTripCover`）。旅行が無ければ `changed: false` */
export function setTripCoverInRows(rows: TripRow[], id: number, cover: TripCover | null, now: string): { changed: boolean; rows: TripRow[] } {
  if (!rows.some((t) => t.id === id)) return { changed: false, rows };
  return { changed: true, rows: rows.map((t) => (t.id === id ? { ...t, ...coverColumns(cover), updated_at: now } : t)) };
}
