import type { SQLiteDatabase } from 'expo-sqlite';

import type { CurrencyCode } from '@/constants/currencies';
import { normalizeHomeCurrency } from '@/utils/home-currency-core';

import {
  assertAutoRateForHomeChange,
  assertAutoRateForNewTrip,
  hasTripV8Columns,
  homeChangeFailureReason,
  homeChangeRateMode,
  touchesTripRate,
  type HomeChangeFailureReason,
  type AutoRateValue,
} from '@/db/queries/trip-auto-rate';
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
   * v8 の列（設計書 §4-2-2・§7-1 の表の #1〜#7）。v7 以前の行・旧 Build が書いた行・Web の保存では NULL か欠け（`?:`）。
   * 書くのは `trip-auto-rate.ts` の関数・`insertTrip` の自動・`changeTripHomeCurrency`（C2）の版 8 の1文だけ（W-08）。
   * `UPDATABLE_TRIP_COLUMNS`（`updateTrip` の許可リスト）はこの列を扱わない。読むのは `resolveTripRate`（W-06）。
   */
  rate_mode?: string | null;
  auto_rate?: number | null;
  auto_rate_local?: string | null;
  auto_rate_home?: string | null;
  auto_rate_date?: string | null;
  auto_rate_provider?: string | null;
  auto_rate_fetched_at?: string | null;
  /** 旅行の色の id（v8 の列 #14）。書くのは `trip-color.ts` だけ・読む時は `tripColorOf`（`config/trip-colors.ts`）を通す */
  color?: string | null;
  /** 旅行の表紙（v8 の列 #15〜#18）。書くのは `trip-cover.ts` だけ・読む時は `tripCoverOf`（`config/trip-cover.ts`）を通す */
  cover_photo?: string | null;
  cover_x?: number | null;
  cover_y?: number | null;
  cover_scale?: number | null;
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

// W-08 SQL:begin（版 8 の列を使う SQL はこの区間だけ。`trips-w05.test.mjs` が、この区間の外の W-05 の関数に v8 の列が無いことを見る）
/** 自動のレートで旅行を作る INSERT（`manual_rate` は 0 の固定。INV-21） */
const INSERT_AUTO_TRIP_SQL = `INSERT INTO trips
  (name, budget_jpy, base_currency, target_currency, manual_rate,
   rate_mode, auto_rate, auto_rate_local, auto_rate_home, auto_rate_date, auto_rate_provider, auto_rate_fetched_at)
  VALUES (?, ?, ?, ?, 0, 'auto', ?, ?, ?, ?, ?, ?)`;

/** `base_currency`・`manual_rate` を書く `updateTrip` の WHERE に足す条件：方式が自動の行へは書かない（NULL・'manual'・知らない値は手動） */
const NOT_AUTO_ROW_CLAUSE = " AND (rate_mode IS NULL OR rate_mode <> 'auto')";

/**
 * C2 の版 8 の1文（設計書 §3-3）。`$local` は自動で続ける時だけ値（SET の `auto_rate_local` と WHERE の照合に同じ1つの値）。
 * 手動・国内は NULL で、`($local IS NULL OR …)` が真になり条件は「記録が0件」だけ。
 */
const CHANGE_HOME_V8_SQL = `UPDATE trips
   SET target_currency = $target, manual_rate = $manual, budget_jpy = $budget,
       rate_mode = $mode, auto_rate = $rate, auto_rate_local = $local, auto_rate_home = $autoHome,
       auto_rate_date = $date, auto_rate_provider = $provider, auto_rate_fetched_at = $fetchedAt,
       updated_at = datetime('now')
 WHERE id = $id
   AND NOT EXISTS (SELECT 1 FROM conversion_history WHERE conversion_history.trip_id = trips.id)
   AND ($local IS NULL OR base_currency = $local)`;
// W-08 SQL:end

/**
 * 旅行を新規作成。**基準通貨（`target_currency`）を書くのは新規作成だけ**（設計書 §3-2・gx05 §11 C4）。
 * 省略した時は 'JPY'（列の既定値と同じ行になる）。通貨の表に無い値は投げる。
 * `autoRate`（自動のレートで作る時だけ。W-08）：同じ1回の INSERT で `rate_mode='auto'`・`manual_rate=0`（`trip.manual_rate` は使わない・INV-21）・
 * 自動の値の6列を書く。値の組が（L・H）と違えば何も書かずに投げる。手動・国内（`autoRate` なし）は今の INSERT のまま（v8 の列を書かない＝NULL）。
 * 版 7 の DB で `autoRate` を渡すと「no such column」で投げる（行は作られない）。
 */
export async function insertTrip(
  db: SQLiteDatabase,
  trip: Pick<TripRow, 'name' | 'budget_jpy' | 'base_currency' | 'manual_rate'> & {
    target_currency?: string;
    autoRate?: AutoRateValue | null;
  },
): Promise<number> {
  const target = assertNewTripHome(trip.target_currency === undefined ? 'JPY' : trip.target_currency);
  if (trip.autoRate != null) {
    const auto = assertAutoRateForNewTrip(trip.autoRate, trip.base_currency, target);
    const result = await db.runAsync(
      INSERT_AUTO_TRIP_SQL,
      trip.name,
      trip.budget_jpy,
      trip.base_currency,
      target,
      auto.rate,
      auto.local,
      auto.home,
      auto.date,
      auto.provider,
      auto.fetchedAt,
    );
    return result.lastInsertRowId;
  }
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
 * 旅行を更新（updated_at は自動設定）。変更の件数を返す。
 * **更新できる列は `UPDATABLE_TRIP_COLUMNS` の許可リストだけ**（実行時に検査。型だけでは余分なキーを止められない）。
 * `target_currency` は `changeTripHomeCurrency`（記録0件の時だけ）、`rate_mode`・`auto_*` は `trip-auto-rate.ts` の専用の関数だけが書く。
 * 許可リストに無い列が来たら何も書かずに投げる。
 *
 * **自動の行の拒否（W-08・設計書 §3-3）**：`base_currency` か `manual_rate` を含む時は、WHERE に「方式が自動でない行」の条件を足す
 * （条件は SQL の中。0件なら呼び手が `classifyTripEdit` で拒否と分ける）。版 7 の DB（`rate_mode` の列が無い）では、自動の行がそもそも無いので
 * 条件を足さない今の SQL を流す（列の有無の確認だけが前にある。データの条件は SQL の中）。名前・予算・期間だけの更新は、どの版でも SQL が変わらない。
 */
export async function updateTrip(
  db: SQLiteDatabase,
  id: number,
  trip: Partial<Pick<TripRow, 'name' | 'budget_jpy' | 'base_currency' | 'manual_rate' | 'started_at' | 'ended_at' | 'is_active'>>,
): Promise<number> {
  const fields = assertUpdatableTripFields(trip);
  if (fields.length === 0) return 0;
  const setClauses = [...fields.map((f) => `${f} = ?`), "updated_at = datetime('now')"].join(', ');
  const values = fields.map((f) => trip[f] as string | number | null);
  // HX-1-GUARD: merge の時に外す。版 7 の分岐（`hasTripV8Columns` が偽なら条件を足さない）を消して、`touchesTripRate(fields) ? NOT_AUTO_ROW_CLAUSE : ''` にする（常に足す）
  const guard = touchesTripRate(fields) && (await hasTripV8Columns(db)) ? NOT_AUTO_ROW_CLAUSE : '';
  const result = await db.runAsync(
    `UPDATE trips SET ${setClauses} WHERE id = ?${guard}`,
    ...values,
    id,
  );
  return result.changes;
}

/**
 * 旅行の基準通貨を変える（C2・決定C）。**その旅行の記録（`conversion_history`）が0件の時だけ**通る1文。
 * 判定と更新は1文（件数の確認と更新の間に隙間を作らない）・旅行の id の bind は1か所。記録が1件でもあれば
 * 何も書かずに false（`changes = 0`）。レートと予算は新しい基準通貨の単位の値を同じ1文で書く（S6）。
 * 呼び手は `planTripHomeChange`（自動で続ける時は `planTripHomeChangeV8`）を通した値を渡し、成功の後で `getTripById` → `setActiveTrip` する。
 * 記録の行は読まない・書かない。
 *
 * **W-08**：版 8 の DB では、同じ1文の SET に `rate_mode` と自動の値の6列を足す（条件の「記録が0件」は変えない）。
 * `autoRate` なし＝手動（`rate_mode='manual'`・`manual_rate`＝入力）か国内（`rate_mode` NULL・`manual_rate` 0）で、6列は NULL
 * （旧い基準通貨の単位の自動の値を残さない）。`autoRate` あり＝`rate_mode='auto'`・`manual_rate=0`・6列に新しい組。このとき WHERE に
 * 「旅行の今の L が値の組の L」を足す（組と行の食い違いを書かない）。版 7 の DB では今の SQL（v8 の列なし）を流す。`autoRate` を渡すと投げる。
 */
export async function changeTripHomeCurrency(
  db: SQLiteDatabase,
  id: number,
  values: TripHomeChangeValues,
  autoRate: AutoRateValue | null = null,
): Promise<boolean> {
  assertTripHomeChangeValues(values);
  const auto = autoRate === null ? null : assertAutoRateForHomeChange(autoRate, values);
  // HX-1-GUARD: merge の時に外す。この版 7 の分岐（下の `if` の中の今の SQL と `autoRate` の拒否）を丸ごと消し、`CHANGE_HOME_V8_SQL` だけにする
  if (!(await hasTripV8Columns(db))) {
    if (auto !== null) throw new Error('changeTripHomeCurrency: trips v8 columns are not available (database version is below 8)');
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
  const result = await db.runAsync(CHANGE_HOME_V8_SQL, {
    $target: values.target_currency,
    $manual: values.manual_rate,
    $budget: values.budget_jpy,
    $mode: homeChangeRateMode(values, auto),
    $rate: auto?.rate ?? null,
    $local: auto?.local ?? null,
    $autoHome: auto?.home ?? null,
    $date: auto?.date ?? null,
    $provider: auto?.provider ?? null,
    $fetchedAt: auto?.fetchedAt ?? null,
    $id: id,
  });
  return result.changes === 1;
}

/**
 * C2 が 0件だった（書かなかった）後の理由の読み取り（**理由を分けるためだけ**の SELECT。書く条件は `changeTripHomeCurrency` の SQL の中）。
 * 旅行の今の L と、その旅行の記録の有無を1回で読み、`homeChangeFailureReason` で `not_found`・`has_records`・`invalid_auto_rate`
 * （自動の値の L が旅行の今の L と違う）を決める。`autoLocal` は自動で続ける時の値の L（手動・国内は null）。
 */
export async function diagnoseHomeChangeFailure(
  db: SQLiteDatabase,
  id: number,
  autoLocal: string | null,
): Promise<HomeChangeFailureReason> {
  const row = await db.getFirstAsync<{ base_currency: unknown; has_records: number }>(
    `SELECT base_currency,
            EXISTS (SELECT 1 FROM conversion_history WHERE conversion_history.trip_id = trips.id) AS has_records
       FROM trips WHERE id = ?`,
    id,
  );
  return homeChangeFailureReason(row ?? null, row?.has_records === 1, autoLocal);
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
 * 旅行を明示して保存する流れ（`history-save-flow.ts` の `saveHistoryEntryToTrip`・H-X25 5-B・B5）の **Free 用**の読み直し：
 * **終了していない（`archived_at IS NULL`）旅行**の今の基準通貨（読み取りだけ。表に無い値は 'JPY'）。
 * 旅行の行が無い・**終了している**時は null（`checkHomeUnchanged` が 'missing' にして保存を止める）。
 * Free は終了した旅行へ記録を足せない：読むだけの判定の後〜この読み直しの間に旅行が終了しても、await を増やさずにここで止める。
 * Pro は終了した旅行へも足せるので `getTripHomeCurrency`（終了した行も読む）のまま。
 */
export async function getLiveTripHomeCurrency(db: SQLiteDatabase, id: number): Promise<CurrencyCode | null> {
  const row = await db.getFirstAsync<{ target_currency: unknown }>(
    'SELECT target_currency FROM trips WHERE id = ? AND archived_at IS NULL',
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
