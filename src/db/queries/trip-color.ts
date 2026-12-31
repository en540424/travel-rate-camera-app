/**
 * 旅行の色（`trips.color`。`design/app-colors-design-2026-12.md` §3）を書く**唯一の場所**。書くのは `color` だけで、`conversion_history`・レートの列は触らない。
 * `insertTrip`・`updateTrip`・`UPDATABLE_TRIP_COLUMNS` はこの列を扱わない。読む時は `tripColorOf`（`config/trip-colors.ts`）を通す。
 *
 * 列は v8（`V8_COLUMNS` の #14）。版 7 の DB（守りが閉じた端末・本番）には無いので、どの関数も列を確かめてから書く。
 * `hasTripV8Columns` と別に確かめる：版 8 の 13 列の DB には為替の列があって `color` だけが無い。
 */
import type { SQLiteDatabase } from 'expo-sqlite';

import { isTripColorId, nextTripColor, tripColorAt, TRIP_COLOR_IDS, type TripColorId } from '@/config/trip-colors';
import { getAllTrips, type TripRow } from '@/db/queries/trips';

// HX-1-GUARD: merge の時に外す（守りが無くなれば、どの DB も版 8。列の確認と呼び手の分岐を消す）
const COLOR_READY = new WeakSet<object>();

/** この DB の `trips` に `color` の列があるか。見つかった時だけ覚える（移行より前に呼んだ接続を後で取り違えない） */
export async function hasTripColorColumn(db: SQLiteDatabase): Promise<boolean> {
  if (COLOR_READY.has(db)) return true;
  const rows = await db.getAllAsync<{ name: string }>('PRAGMA table_info(trips)');
  const ready = rows.some((r) => String(r.name).toLowerCase() === 'color');
  if (ready) COLOR_READY.add(db);
  return ready;
}

/** 作った順の順位（`created_at`→`id`。NULL と空は同じ）を 6 色の番号にする。色の並びと数は `TRIP_COLOR_IDS` から作る */
const ASSIGN_SQL = `UPDATE trips SET color = CASE ((SELECT COUNT(*) FROM trips AS t
    WHERE COALESCE(t.created_at, '') < COALESCE(trips.created_at, '')
       OR (COALESCE(t.created_at, '') = COALESCE(trips.created_at, '') AND t.id < trips.id)) % ${TRIP_COLOR_IDS.length})
  ${TRIP_COLOR_IDS.map((id, n) => `WHEN ${n} THEN '${id}'`).join(' ')} END
  WHERE color IS NULL`;

/**
 * 色が NULL の旅行にだけ、作った順（終了した旅行も数える）の順位の色を書く。知らない値（後の版が足した色）は上書きしない。
 * `updated_at` とほかの列は触らない。何度流しても同じで、NULL の行が無ければ書かない。
 *
 * **transaction を開かない**（1 文の UPDATE）：`withTransactionAsync` は BEGIN に失敗しても ROLLBACK を流すので、同じ接続で重なった移行を巻き戻し得る。
 */
export async function assignMissingTripColors(db: SQLiteDatabase): Promise<void> {
  if (!(await hasTripColorColumn(db))) return;
  if ((await db.getFirstAsync('SELECT 1 AS found FROM trips WHERE color IS NULL LIMIT 1')) == null) return;
  await db.runAsync(ASSIGN_SQL);
}

/** 起動の時の割り当て（`db-provider.native.tsx`）。失敗しても起動を止めない：色は `tripColorOf` の仮の色で出て、次の起動でもう一度割り当てる */
export async function assignTripColorsOnStartup(db: SQLiteDatabase): Promise<void> {
  try {
    await assignMissingTripColors(db);
  } catch (error) {
    console.warn('[trip color assign]', error);
  }
}

/** 旅行の色を書く。知らない id は投げる。列の無い DB では何も書かずに false・旅行が無ければ false */
export async function setTripColor(db: SQLiteDatabase, id: number, color: TripColorId): Promise<boolean> {
  if (!isTripColorId(color)) throw new Error(`setTripColor: unknown trip color: ${String(color)}`);
  if (!(await hasTripColorColumn(db))) return false;
  const result = await db.runAsync("UPDATE trips SET color = ?, updated_at = datetime('now') WHERE id = ?", color, id);
  return result.changes === 1;
}

/**
 * 作ったばかりの旅行 `id` の色を書く。指定が無ければ、**その旅行を除いた**全部の旅行から次の色を選ぶ
 * （入れたばかりの行は id が最大で色が無いので、含めると仮の色の次になる）。
 */
export async function writeNewTripColor(db: SQLiteDatabase, id: number, color?: TripColorId | null): Promise<boolean> {
  if (!(await hasTripColorColumn(db))) return false;
  return setTripColor(db, id, color ?? nextTripColor((await getAllTrips(db)).filter((t) => t.id !== id)));
}

/** 作る関数の先頭（どの書き込みよりも前）で、指定された色を確かめる */
export function assertNewTripColor(color: unknown): void {
  if (color != null && !isTripColorId(color)) throw new Error(`unknown trip color: ${String(color)}`);
}

/* ───────────── Web（localStorage の配列） ───────────── */

/**
 * 読んだ行の色の欠け（NULL・欄なし）を、作った順（`created_at`→`id`）の順位で補う。`rows` は**終了した旅行も含む全部**。
 * 知らない値は残す（表示は `tripColorOf`）。並びは変えない・入力を書き換えない。次の保存で残る。
 */
export function fillTripColors<T extends { id?: unknown; created_at?: unknown; color?: unknown }>(rows: readonly T[]): T[] {
  const created = (r: T): string => (typeof r.created_at === 'string' ? r.created_at : '');
  const ordered = [...rows].sort((a, b) => {
    if (created(a) !== created(b)) return created(a) < created(b) ? -1 : 1;
    return Number(a.id ?? 0) - Number(b.id ?? 0);
  });
  const orderOf = new Map(ordered.map((r, order) => [r, order]));
  return rows.map((r) => (r.color == null ? { ...r, color: tripColorAt(orderOf.get(r)!) } : r));
}

/** `id` の旅行の色を書き換えた配列（Web の `setTripColor`）。旅行が無ければ `changed: false` */
export function setTripColorInRows(rows: TripRow[], id: number, color: TripColorId, now: string): { changed: boolean; rows: TripRow[] } {
  if (!isTripColorId(color)) throw new Error(`setTripColor: unknown trip color: ${String(color)}`);
  if (!rows.some((t) => t.id === id)) return { changed: false, rows };
  return { changed: true, rows: rows.map((t) => (t.id === id ? { ...t, color, updated_at: now } : t)) };
}
