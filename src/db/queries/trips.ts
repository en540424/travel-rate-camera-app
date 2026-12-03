import type { SQLiteDatabase } from 'expo-sqlite';

import type { CurrencyCode } from '@/constants/currencies';
import { normalizeHomeCurrency } from '@/utils/home-currency-core';

import {
  assertNewTripHome,
  assertTripHomeChangeValues,
  assertUpdatableTripFields,
  checkHomeUnchanged,
  type TripHomeChangeValues,
} from '@/db/queries/trips-core';

export interface TripRow {
  id: number;
  name: string;
  base_currency: CurrencyCode;
  target_currency: string;
  manual_rate: number;
  budget_jpy: number;
  started_at: string | null;
  ended_at: string | null;
  is_active: 0 | 1;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
  /**
   * v8 の列（設計書 §4-2-2・§7-1 の表の #1〜#7）。**型だけ**で、この単位では読む・書く関数を足さない（書くのは W-08、読むのは W-06・W-07）。
   * v7 以前の行・旧 Build が書いた行・Web の保存では NULL か欠け（`?:`）。`SELECT *` の結果に載るだけで、`insertTrip`・
   * `updateTrip`・`UPDATABLE_TRIP_COLUMNS` はこの列を扱わない。
   */
  rate_mode?: string | null;
  auto_rate?: number | null;
  auto_rate_local?: string | null;
  auto_rate_home?: string | null;
  auto_rate_date?: string | null;
  auto_rate_provider?: string | null;
  auto_rate_fetched_at?: string | null;
}

/**
 * アクティブな旅行（archived_at IS NULL）を新しい順・is_active 優先で取得。
 * 同時刻作成はidが大きい方を先にする（無料版の記録対象を決める`utils/trip-recording-core.ts`と同じ並び）。
 */
export async function getActiveTrips(db: SQLiteDatabase): Promise<TripRow[]> {
  return db.getAllAsync<TripRow>(
    'SELECT * FROM trips WHERE archived_at IS NULL ORDER BY is_active DESC, created_at DESC, id DESC',
  );
}

/** 全旅行（アーカイブ済み含む）を取得 — カレンダー等の横断表示用 */
export async function getAllTrips(db: SQLiteDatabase): Promise<TripRow[]> {
  return db.getAllAsync<TripRow>(
    'SELECT * FROM trips ORDER BY is_active DESC, created_at DESC',
  );
}

/** 旅行を1件取得 */
export async function getTripById(
  db: SQLiteDatabase,
  id: number,
): Promise<TripRow | null> {
  return db.getFirstAsync<TripRow>('SELECT * FROM trips WHERE id = ?', id);
}

/**
 * 旅行を新規作成。**基準通貨（`target_currency`）を書くのは新規作成だけ**（設計書 §3-2・gx05 §11 C4）。
 * 省略した時は 'JPY'（列の既定値と同じ行になる）。通貨の表に無い値は投げる。
 * v8 の列（`rate_mode`・`auto_*`）はここでは書かない（今の branch の DB は v7。自動のレートで作る経路は v8 の branch）。
 */
export async function insertTrip(
  db: SQLiteDatabase,
  trip: Pick<TripRow, 'name' | 'budget_jpy' | 'base_currency' | 'manual_rate'> & { target_currency?: string },
): Promise<number> {
  const target = assertNewTripHome(trip.target_currency === undefined ? 'JPY' : trip.target_currency);
  const result = await db.runAsync(
    `INSERT INTO trips (name, budget_jpy, base_currency, target_currency, manual_rate) VALUES (?, ?, ?, ?, ?)`,
    trip.name,
    trip.budget_jpy,
    trip.base_currency,
    target,
    trip.manual_rate,
  );
  return result.lastInsertRowId;
}

/**
 * 旅行を更新（updated_at は自動設定）。
 * **更新できる列は `UPDATABLE_TRIP_COLUMNS` の許可リストだけ**（実行時に検査。型だけでは余分なキーを止められない）。
 * `target_currency` は `changeTripHomeCurrency`（記録0件の時だけ）、`rate_mode`・`auto_*` は v8 の専用の関数だけが書く。
 * 許可リストに無い列が来たら何も書かずに投げる。
 */
export async function updateTrip(
  db: SQLiteDatabase,
  id: number,
  trip: Partial<Pick<TripRow, 'name' | 'budget_jpy' | 'base_currency' | 'manual_rate' | 'started_at' | 'ended_at' | 'is_active'>>,
): Promise<void> {
  const fields = assertUpdatableTripFields(trip);
  if (fields.length === 0) return;
  const setClauses = [...fields.map((f) => `${f} = ?`), "updated_at = datetime('now')"].join(', ');
  const values = fields.map((f) => trip[f] as string | number | null);
  await db.runAsync(
    `UPDATE trips SET ${setClauses} WHERE id = ?`,
    ...values,
    id,
  );
}

/**
 * 旅行の基準通貨を変える（C2・決定C）。**その旅行の記録（`conversion_history`）が0件の時だけ**通る1文。
 * 判定と更新は1文（件数の確認と更新の間に隙間を作らない）・旅行の id の bind は1か所。記録が1件でもあれば
 * 何も書かずに false（`changes = 0`）。レートと予算は新しい基準通貨の単位の値を同じ1文で書く（S6）。
 * 呼び手は `planTripHomeChange` を通した値を渡し、成功の後で `getTripById` → `setActiveTrip` する。
 * 記録の行は読まない・書かない。v8 の列（`rate_mode`・`auto_*`）は SET しない（W-08 が同じ文の SET へ足す）。
 */
export async function changeTripHomeCurrency(
  db: SQLiteDatabase,
  id: number,
  values: TripHomeChangeValues,
): Promise<boolean> {
  assertTripHomeChangeValues(values);
  const result = await db.runAsync(
    `UPDATE trips
        SET target_currency = ?, manual_rate = ?, budget_jpy = ?, updated_at = datetime('now')
      WHERE id = ?
        AND NOT EXISTS (SELECT 1 FROM conversion_history WHERE conversion_history.trip_id = trips.id)`,
    values.target_currency,
    values.manual_rate,
    values.budget_jpy,
    id,
  );
  return result.changes === 1;
}

/**
 * 保存の直前の読み直し（SF4）用：旅行の今の基準通貨（読み取りだけ。表に無い値は 'JPY'）。旅行の行が無ければ null。
 */
export async function getTripHomeCurrency(db: SQLiteDatabase, id: number): Promise<CurrencyCode | null> {
  const row = await db.getFirstAsync<{ target_currency: unknown }>(
    'SELECT target_currency FROM trips WHERE id = ?',
    id,
  );
  return row == null ? null : normalizeHomeCurrency(row.target_currency);
}

/**
 * 保存の直前の読み直し（SF4・設計書 §3-4）：画面が換算に使った基準通貨 `expected` と、今の旅行の行の基準通貨を比べる。
 * 'ok'＝同じ／'changed'＝違う（保存しない）／'missing'＝旅行の行が読めない（保存しない）。読み取りだけ。
 * レート（`manual_rate`・自動の値）が画面の表示の後に変わっていても拒否しない（基準通貨だけを見る）。
 */
export async function checkTripHomeBeforeSave(
  db: SQLiteDatabase,
  tripId: number,
  expected: unknown,
): Promise<'ok' | 'changed' | 'missing'> {
  return checkHomeUnchanged(expected, await getTripHomeCurrency(db, tripId));
}

/**
 * 既存の利用者か（旅行〈アーカイブ済みを含む〉か記録が1件でもある。gx05 §11 C6）。読み取りだけ。
 * 既定の基準通貨（`resolveDefaultHome`）の判定に使う。
 */
export async function hasAnyTripData(db: SQLiteDatabase): Promise<boolean> {
  const row = await db.getFirstAsync<{ found: number }>(
    'SELECT (EXISTS (SELECT 1 FROM trips) OR EXISTS (SELECT 1 FROM conversion_history)) AS found',
  );
  return row?.found === 1;
}

/** 全旅行の is_active を解除し、指定旅行を is_active = 1 にする */
export async function setActiveTrip(db: SQLiteDatabase, id: number): Promise<void> {
  await db.runAsync("UPDATE trips SET is_active = 0, updated_at = datetime('now')");
  await db.runAsync("UPDATE trips SET is_active = 1, updated_at = datetime('now') WHERE id = ?", id);
}

/** 旅行をアーカイブ（論理削除） */
export async function archiveTrip(db: SQLiteDatabase, id: number): Promise<void> {
  await db.runAsync(
    "UPDATE trips SET archived_at = datetime('now'), is_active = 0, updated_at = datetime('now') WHERE id = ?",
    id,
  );
}

/** アーカイブ済み旅行を復元（archived_at解除のみ。is_activeは呼び出し側の旅行切替処理に委ねる） */
export async function restoreTrip(db: SQLiteDatabase, id: number): Promise<void> {
  await db.runAsync(
    "UPDATE trips SET archived_at = NULL, updated_at = datetime('now') WHERE id = ?",
    id,
  );
}
