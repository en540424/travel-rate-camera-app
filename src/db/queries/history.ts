import type { SQLiteDatabase } from 'expo-sqlite';

import { FREE_LIMITS } from '@/config/limits';
import type { CurrencyCode } from '@/constants/currencies';
import { assertEntryDate, entryDateParams, withEntryDateColumn } from '@/db/queries/history-entry-date-core';
import { HISTORY_LOCAL_TIME_COLUMNS, captureSaveTime } from '@/db/queries/history-local-time-core';
import { HISTORY_V8_COLUMNS, provenanceColumns } from '@/db/queries/history-provenance-core';
import { readDeviceTimeZoneName } from '@/lib/device-time-zone';
import { notifyRecordsDeleted } from '@/lib/proplus/record-delete-signal';
import type { RateProvenance } from '@/lib/fx/trip-rate-core';
import {
  budgetTotalsByTripFromGroupRows,
  EMPTY_BUDGET_TOTALS,
  sumBudgetTotalsInMinorUnits,
  type BudgetGroupRow,
  type BudgetInputRow,
  type BudgetTotals,
} from '@/utils/budget-core';
import {
  HISTORY_DATE_KEY_RANGE_WHERE_SQL,
  historyDateKeyRangeParams,
  type DateKeyRange,
} from '@/utils/history-date-core';
import { fractionalHomeCurrency, minorUnitsFor, withHomeCurrency } from '@/utils/home-currency-core';

/** DB（と Web の localStorage）に実際にある記録の列 */
export interface StoredHistoryRow {
  id: number;
  currency: CurrencyCode;
  foreign_amount: number;
  jpy_amount: number;
  rate_used: number;
  trip_id: number | null;
  is_purchased: 0 | 1;
  purchased_at: string | null;
  updated_at: string | null;
  created_at: string;
  memo: string | null;
  image_uri: string | null;
  entry_date: string | null;
  /** 買い物カテゴリーid（`config/categories.ts`の`CategoryId`）。未分類はnull */
  category: string | null;
  /**
   * v8 の列（設計書 §4-2-4・§7-1 の表の #8〜#11：レートの出所の4列）。v7 以前の行・版 7 の DB・出所なしで保存した行・旧 Build が書いた行では
   * NULL か欠け（`?:`）。書くのは `insertHistory` の INSERT だけ（保存済みの行を書き換える UPDATE は無い）。
   * 知らない `rate_source` は NULL と同じ＝出所は不明、知らない `rate_provider` は「出典なし」と読む（`utils/rate-source-core.ts`）
   */
  rate_source?: string | null;
  rate_date?: string | null;
  rate_provider?: string | null;
  rate_fetched_at?: string | null;
  /**
   * v8 の列（H-X18：保存した日時を現地のまま保つ。#12・#13）。保存した瞬間の端末の時刻帯の UTC との時差（分。東京 +540・ホノルル −600）と、時刻帯の名前（IANA・札）。
   * v7 以前の行・版 7 の DB・出所なしで保存した行・旧 Build が書いた行・列の確認の失敗では NULL か欠け（`?:`）。**NULL＝分からない（今の規則：見ている端末の時刻帯）**。
   * 書くのは `insertHistory` の v8 の INSERT だけ（保存済みの行を書き換える関数は触れない）。表示は時差だけを使う（名前は計算に使わない。`utils/history-date-core.ts`）。
   * 範囲外・整数でない値は NULL と同じに読む（`isValidUtcOffsetMin`）
   */
  created_utc_offset_min?: number | null;
  created_time_zone?: string | null;
}

/**
 * 読み出した記録。`home_currency` は**読み出し専用**（記録の旅行の `target_currency`。旅行が無い・見つからない・
 * 7通貨に無い値は 'JPY'。設計書 `design/gx05-home-currency-design.md` §11 C1・C3）。DB の列ではないので保存しない
 */
export interface HistoryRow extends StoredHistoryRow {
  home_currency: CurrencyCode;
}

/**
 * 記録の SELECT の頭。記録の基準通貨を**副問い合わせ**で載せる（GX-06 段階 a・設計書 §11 C1）。
 * - JOIN は使わない（`SELECT *` のまま JOIN すると、`trips` と同名の `id`・`created_at`・`updated_at` で記録の列が旅行の値に化ける）
 * - FROM は `conversion_history` だけなので、後ろに続く `WHERE id = ?`・`history-date-core.ts` の無修飾の列は記録の表に解決される
 * - 元の列の並び・値は素の `SELECT *` と同じで、`home_currency` が末尾に1列増えるだけ（`history-home-currency.test.mjs`）
 * - 空文字は `COALESCE` を素通りするので、読んだ後に必ず `withHomeRows` で正規化する（§13 の nit）
 */
const SELECT_HISTORY_SQL = `SELECT *, COALESCE((SELECT trips.target_currency FROM trips WHERE trips.id = conversion_history.trip_id), 'JPY') AS home_currency FROM conversion_history`;

function withHomeRows(rows: (StoredHistoryRow & { home_currency: unknown })[]): HistoryRow[] {
  return rows.map((r) => withHomeCurrency(r, r.home_currency));
}

/**
 * 旅行に入っていない記録（`trip_id` が無い・その旅行の行が無い）の条件（H-X55）。初版の保存は `trip_id` が NULL。
 * 旅行の行が無い記録は、旅行の完全削除が途中で止まった時などに残り得る。読むだけに使う
 */
const WITHOUT_TRIP_WHERE_SQL = 'trip_id IS NULL OR NOT EXISTS (SELECT 1 FROM trips WHERE trips.id = conversion_history.trip_id)';

/** 旅行に入っていない記録の全件（新しい順・上限なし。CSV の書き出し用） */
export async function getHistoryWithoutTrip(db: SQLiteDatabase): Promise<HistoryRow[]> {
  return withHomeRows(await db.getAllAsync<StoredHistoryRow & { home_currency: unknown }>(
    `${SELECT_HISTORY_SQL} WHERE ${WITHOUT_TRIP_WHERE_SQL} ORDER BY created_at DESC`,
  ));
}

/** 旅行に入っていない記録の件数 */
export async function getHistoryCountWithoutTrip(db: SQLiteDatabase): Promise<number> {
  const result = await db.getFirstAsync<{ count: number }>(
    `SELECT COUNT(*) as count FROM conversion_history WHERE ${WITHOUT_TRIP_WHERE_SQL}`,
  );
  return result?.count ?? 0;
}

/** 無料版の最大保存件数（config/limits.ts の FREE_LIMITS.saves を正とする） */
export const FREE_HISTORY_LIMIT = FREE_LIMITS.saves;

/** 履歴のタブが読む行の上限（新しい順）。画面はこの数まで読んだ時だけ「切れている」と知らせる */
export const HISTORY_LIST_LIMIT = 500;

/** 履歴を新しい順で取得（`limit`件まで。表示用） */
export async function getHistory(
  db: SQLiteDatabase,
  limit: number = 50,
): Promise<HistoryRow[]> {
  return withHomeRows(await db.getAllAsync<StoredHistoryRow & { home_currency: unknown }>(
    `${SELECT_HISTORY_SQL} ORDER BY created_at DESC LIMIT ?`,
    limit,
  ));
}

/**
 * idで1件だけ取得する（trip_idによる絞り込みなし）。
 *
 * `item-detail.tsx` / `item-edit.tsx`のfallback専用。calendarタブは`useAllHistory()`で
 * 全旅行の記録を表示するが、詳細/編集画面は`useHistory()`（activeTripで絞り込み済み）から
 * idを探すため、activeTrip以外の旅行の記録を開くと見つからない。その場合だけこの関数で
 * 1件読み直す（`useAllHistory()`を丸ごと使うと期間分の履歴+全旅行+全件集計の取得が毎回走ってしまうため、
 * 「見つからなかった時だけ」の単発読み取りに留める）。
 */
export async function getHistoryById(db: SQLiteDatabase, id: number): Promise<HistoryRow | null> {
  const row = await db.getFirstAsync<StoredHistoryRow & { home_currency: unknown }>(
    `${SELECT_HISTORY_SQL} WHERE id = ?`,
    id,
  );
  return row ? withHomeRows([row])[0] : null;
}

/**
 * 全旅行の履歴のうち、表示日付キー（`entry_date ?? created_at`のローカル日付）が`range`に入り得る行を
 * 新しい順で取得する。**件数上限なし**（取得量は期間内の件数で決まる）。
 *
 * 分析・カレンダー用（`useAllHistory({ dateRange })`）。旧実装の`getHistory(db, 2000)`は2001件目以降が
 * 集計・表示から黙って落ちていた（2026-09-18・候補C）。SQL側は`created_at`のUTC/ローカル差を吸収するため
 * 前後1日広めに取るので、呼び出し側は従来どおり`rowToDateKey`で厳密に絞ること
 * （条件の根拠は`utils/history-date-core.ts`先頭）。
 */
export async function getHistoryInDateKeyRange(
  db: SQLiteDatabase,
  range: DateKeyRange,
): Promise<HistoryRow[]> {
  return withHomeRows(await db.getAllAsync<StoredHistoryRow & { home_currency: unknown }>(
    `${SELECT_HISTORY_SQL} WHERE ${HISTORY_DATE_KEY_RANGE_WHERE_SQL} ORDER BY created_at DESC`,
    ...historyDateKeyRangeParams(range),
  ));
}

/** 履歴の総件数を取得（全件） */
export async function getHistoryCount(db: SQLiteDatabase): Promise<number> {
  const result = await db.getFirstAsync<{ count: number }>(
    'SELECT COUNT(*) as count FROM conversion_history',
  );
  return result?.count ?? 0;
}

/** アクティブ旅行の履歴を取得（trip_id が完全一致するもののみ） */
export async function getHistoryForTrip(
  db: SQLiteDatabase,
  tripId: number,
  limit: number = 50,
): Promise<HistoryRow[]> {
  return withHomeRows(await db.getAllAsync<StoredHistoryRow & { home_currency: unknown }>(
    `${SELECT_HISTORY_SQL} WHERE trip_id = ? ORDER BY created_at DESC LIMIT ?`,
    tripId,
    limit,
  ));
}

/** アクティブ旅行スコープの件数（trip_id 完全一致のみ） */
export async function getHistoryCountForTrip(
  db: SQLiteDatabase,
  tripId: number,
): Promise<number> {
  const result = await db.getFirstAsync<{ count: number }>(
    'SELECT COUNT(*) as count FROM conversion_history WHERE trip_id = ?',
    tripId,
  );
  return result?.count ?? 0;
}

/**
 * 旅行ごとの候補/購入済み件数・合計をSQLで集計する（表示用の取得上限に依存しない）。
 * 端数は`sumBudgetTotals`と同じく行ごとに丸める（`ROUND`）。
 */
const BUDGET_GROUP_SQL = `
  SELECT trip_id, is_purchased, COUNT(*) AS count, SUM(ROUND(jpy_amount)) AS total
  FROM conversion_history`;

/**
 * 小数の基準通貨（USD・EUR・GBP・THB）の旅行の合計を、行を読み直して最小単位の整数で足した値に置き換える
 * （GX-06 段階 c-2・設計書 §12-2 S7）。SQL の `ROUND(jpy_amount)` は小数の基準通貨を整数に丸めてしまい、
 * `ROUND(x,2)`・`SUM` も JS の丸めと一致しないため、この旅行の合計には SQL の値を使わない。
 * - 読むのは `is_purchased, jpy_amount` だけ・**件数の上限なし**（表示用の 50／500件の上限を使わない）
 * - 件数も同じ読み出しの行数にする（合計と件数を1回の読み出しにそろえる。どちらも同じ行の集まりなので値は SQL の COUNT と同じ）
 * - 終了済みの旅行も対象（旅行の状態で絞らない）
 */
async function fractionalTripTotals(
  db: SQLiteDatabase,
  tripId: number,
  home: CurrencyCode,
): Promise<BudgetTotals | null> {
  const rows = await db.getAllAsync<BudgetInputRow>(
    'SELECT is_purchased, jpy_amount FROM conversion_history WHERE trip_id = ?',
    tripId,
  );
  return rows.length === 0 ? null : sumBudgetTotalsInMinorUnits(rows, minorUnitsFor(home));
}

/**
 * 全旅行の集計。基準通貨が0桁の旅行（既存の旅行はすべて JPY）は `BUDGET_GROUP_SQL` の値のまま。
 * 旅行は `trips` を直接読む（終了済み・アーカイブ済みも含む。`getAllTrips` の絞り込みに依存しない）。
 * `trip_id` が NULL の記録はどの旅行にも入らない。旅行が見つからない記録は JPY と読む（§11 C1）ので SQL の値のまま
 */
export async function getBudgetTotalsByTrip(db: SQLiteDatabase): Promise<Map<number, BudgetTotals>> {
  const rows = await db.getAllAsync<BudgetGroupRow>(
    `${BUDGET_GROUP_SQL} WHERE trip_id IS NOT NULL GROUP BY trip_id, is_purchased`,
  );
  const map = budgetTotalsByTripFromGroupRows(rows);
  const trips = await db.getAllAsync<{ id: number; target_currency: unknown }>(
    'SELECT id, target_currency FROM trips',
  );
  for (const trip of trips) {
    const home = fractionalHomeCurrency(trip.target_currency);
    if (!home) continue;
    const totals = await fractionalTripTotals(db, trip.id, home);
    if (totals) map.set(trip.id, totals);
    else map.delete(trip.id);
  }
  return map;
}

/** 1旅行分の集計。行が無ければ全て0。基準通貨が0桁の旅行は `BUDGET_GROUP_SQL` の値のまま */
export async function getBudgetTotalsForTrip(db: SQLiteDatabase, tripId: number): Promise<BudgetTotals> {
  const rows = await db.getAllAsync<BudgetGroupRow>(
    `${BUDGET_GROUP_SQL} WHERE trip_id = ? GROUP BY trip_id, is_purchased`,
    tripId,
  );
  const trip = await db.getFirstAsync<{ target_currency: unknown }>(
    'SELECT target_currency FROM trips WHERE id = ?',
    tripId,
  );
  const home = fractionalHomeCurrency(trip?.target_currency);
  if (home) return (await fractionalTripTotals(db, tripId, home)) ?? { ...EMPTY_BUDGET_TOTALS };
  return budgetTotalsByTripFromGroupRows(rows).get(tripId) ?? { ...EMPTY_BUDGET_TOTALS };
}

/**
 * 写真URIの一覧（重複なし・NULL除外）。全削除の**後**に写真fileを片付けるために使う。
 * `tripId`がnullなら全件。表示用の取得上限（500件）に依存せず、削除対象の全行から集める
 * （上限外の行の写真が孤児fileとして残らないようにする）。
 */
export async function getImageUris(db: SQLiteDatabase, tripId: number | null): Promise<string[]> {
  const rows = tripId == null
    ? await db.getAllAsync<{ image_uri: string }>(
        'SELECT DISTINCT image_uri FROM conversion_history WHERE image_uri IS NOT NULL',
      )
    : await db.getAllAsync<{ image_uri: string }>(
        'SELECT DISTINCT image_uri FROM conversion_history WHERE trip_id = ? AND image_uri IS NOT NULL',
        tripId,
      );
  return rows.map((r) => r.image_uri);
}

/** アクティブ旅行の履歴を削除（他旅行・未分類データは触らない） */
export async function clearHistoryForTrip(
  db: SQLiteDatabase,
  tripId: number,
): Promise<void> {
  await db.runAsync(
    'DELETE FROM conversion_history WHERE trip_id = ?',
    tripId,
  );
  recordsDeleted(db);
}

const HISTORY_V8_READY = new WeakSet<object>();

/**
 * 列の確認（`PRAGMA table_info`）が失敗した回数（このプロセスの中だけの数。保存・通信・ログへの出力はしない）。
 * 失敗しても記録は「列なし」で今までの INSERT に落ちて保存される（出所は書かれない）ので、版 8 で失敗が続いて全部の記録が出所なしに
 * なっても気付けない。試験・開発の確認のために数だけ持つ。**版 8 でも出所が NULL の新しい記録があり得る**（列の確認が失敗した時）
 */
let historyV8CheckFailures = 0;

/** 列の確認の失敗の回数（読み取り用。0 に戻す関数は持たない：試験は前後の差を見る） */
export function getHistoryV8CheckFailureCount(): number {
  return historyV8CheckFailures;
}

/**
 * この DB の `conversion_history` に v8 の書き込みの6列（出所の4列＋H-X18 の保存時の時差・時刻帯の名前の2列）が全部あるか（`PRAGMA table_info`。列名は大文字小文字を区別しない）。
 * **4列があっても2列が無い DB は「列なし」**（今までの INSERT に落ちる。`no such column` で保存が止まらない）。
 * 呼ぶのは `history-save-flow.ts` の `saveHistoryEntry`（`addEntry` の本体。出所を渡された時だけ呼び、結果を `insertHistory` の `v8Columns` に渡す）・同じ作りの `saveHistoryEntryToTrip`（H-X25 5-B の旅行を明示する入口）と、
 * `insertHistory` 自身（`v8Columns` を渡されなかった時にここで確かめる）の2か所だけ（静的に固定）。理由：守りが閉じた端末（本番）の DB は版 7 のまま（HX-1-GUARD）で、v8 の列を INSERT に
 * 書くと「no such column」で記録の保存が落ちる。版 7 の DB には出所を書く列が無いので、今までの INSERT（HEAD と同じ文）を流す。
 * これは**スキーマの確認**（起動の移行の後は変わらない）で、データの条件ではない。見つかった時だけ覚える（見つからない時は毎回見る。
 * 移行より前に呼んだ接続を後で取り違えない。`trip-auto-rate.ts` の `hasTripV8Columns` と同じ作り）。
 * 確認が失敗した時は false（列なし）。保存を止めない向き。
 *
 * **呼ぶ位置**：`saveHistoryEntry`（`db/queries/history-save-flow.ts`）が、件数・基準通貨（SF4）の確認の**前**に呼んで結果を `insertHistory` へ渡す。
 * 確認と INSERT の間（SF4 の読み直しの後）に await を増やさない（版 7 の保存の await の数と順を `4f64935` と同じに保つ）。`saveHistoryEntryToTrip` も同じ位置で呼ぶ。
 */
export async function hasHistoryV8Columns(db: SQLiteDatabase): Promise<boolean> {
  if (HISTORY_V8_READY.has(db)) return true;
  let ready: boolean;
  try {
    const rows = await db.getAllAsync<{ name: string }>('PRAGMA table_info(conversion_history)');
    const names = new Set(rows.map((r) => String(r.name).toLowerCase()));
    ready = HISTORY_V8_COLUMNS.every((c) => names.has(c)) && HISTORY_LOCAL_TIME_COLUMNS.every((c) => names.has(c));
  } catch {
    // 列の確認が失敗しても記録の保存は止めない（前は PRAGMA を流さずに保存できた）：「列なし」として今までの INSERT へ落とす。
    // 出所は書かれない。失敗は覚えない（次の保存でまた確かめる）。失敗の回数だけ数える（内容は出さない）。開発の時だけ最初の1回を警告する
    historyV8CheckFailures += 1;
    if (historyV8CheckFailures === 1 && typeof __DEV__ !== 'undefined' && __DEV__) console.warn('[history] v8 column check failed (saving without the rate source)');
    return false;
  }
  if (ready) HISTORY_V8_READY.add(db);
  return ready;
}

/**
 * 履歴を1件追加。**記録の出所の4列と、保存時の現地の情報の2列（H-X18）を書くのはここの INSERT だけ**（設計書 §4-2-4）。
 * `provenance` は画面が描画で作った `resolved` から保存の関数が作った値（`utils/save-values-core.ts`）をそのまま受ける。
 * - 渡さない呼び出しは今までと同じ INSERT（4列とも NULL のまま）
 * - 渡した時：形が正しくなければ（知らない出所・自動で日付か取得日時が無い・`rate_used` が有限で >0 でない）**何も書かずに投げる**。
 *   版 8 の DB（6列がある）だけ6列を INSERT に足す。**版 7 の DB（本番）では今までの INSERT の文をそのまま流す**（出所は書けない・記録は今までどおり保存できる）
 * - **現地の情報は出所と組で書く**（出所があり、列がある時の v8 の INSERT だけ）：`created_at`・時差・時刻帯の名前を**同じ1つの `Date`** から作り（`captureSaveTime`）、
 *   `created_at` も明示して書く（SQLite の `datetime('now')` に任せると、時差を取ってから SQLite が時刻を取るまでの間の夏時間の切り替えで1時間ずれた組が残り得る）。
 *   時刻は SF4 の読み直しの**後**・この関数の中で**同期で**取る（SF4 と INSERT の間に await を増やさない）。出所なしの保存・列なしの DB・列の確認の失敗では時差も NULL（今の規則で表示）
 * - **買った日（`entry_date`・H-X25 5-B）**：`entryDate`（`YYYY-MM-DD`・暦に実在する日）を渡した時だけ、**同じ1つの INSERT** の列と値の末尾に足す（版 7・版 8 の両方。後から UPDATE しない）。
 *   形が正しくなければ何も書かずに投げる（同期・await なし）。**渡さない呼び出しは文も引数も今までと同じ**（`entry_date` は NULL）。
 *   `created_at`・時差・名前は渡しても変わらない（保存した瞬間の端末の値）。足す処理は `history-entry-date-core.ts`
 * - 保存済みの記録を書き換える UPDATE・DELETE はここに無い（INV-01）
 */
export async function insertHistory(
  db: SQLiteDatabase,
  entry: Omit<StoredHistoryRow, 'id' | 'created_at' | 'is_purchased' | 'purchased_at' | 'updated_at' | 'memo' | 'image_uri' | 'entry_date' | 'category' | 'rate_source' | 'rate_date' | 'rate_provider' | 'rate_fetched_at' | 'created_utc_offset_min' | 'created_time_zone'>,
  memo?: string,
  imageUri?: string,
  isPurchased?: boolean,
  category?: string | null,
  provenance?: RateProvenance,
  /**
   * 4列があるか。**同じ `db` の `hasHistoryV8Columns` の結果だけを渡す。分からなければ渡さない**（省略すればここで確かめる）。
   * `true` を渡すと確かめ直さないので、版 7 の DB に誤って `true` を渡すと「no such column」で保存が落ちる。
   * 呼び手は `history-save-flow.ts` の中だけ（`saveHistoryEntry` と `saveHistoryEntryToTrip` の1つずつ。静的に固定：`history-save-flow-w07.test.mjs`）
   */
  v8Columns?: boolean,
  /** 買った日（`YYYY-MM-DD`）。省略すれば今までと同じ文・引数（`entry_date` は NULL）。渡せば同じ1つの INSERT に足す。呼び手は `history-save-flow.ts` の中だけ */
  entryDate?: string,
): Promise<void> {
  const now = new Date().toISOString().replace('T', ' ').slice(0, 19);
  // 先に検査する（書く前に投げる）。出所を渡さない呼び出しは何も増えない
  const cols = provenance === undefined ? null : provenanceColumns(provenance, entry.rate_used);
  const dated = entryDate === undefined ? undefined : assertEntryDate(entryDate);
  if (cols !== null && (v8Columns ?? (await hasHistoryV8Columns(db)))) {
    // 保存の瞬間：`created_at`・時差・名前を同じ1つの `Date` から作る（列の確認・出所の検査の後・INSERT の直前。同期）
    const saved = captureSaveTime(new Date(), readDeviceTimeZoneName);
    await db.runAsync(
      withEntryDateColumn(`INSERT INTO conversion_history (currency, foreign_amount, jpy_amount, rate_used, trip_id, memo, image_uri, is_purchased, purchased_at, category, rate_source, rate_date, rate_provider, rate_fetched_at, created_at, created_utc_offset_min, created_time_zone)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, dated),
      entry.currency,
      entry.foreign_amount,
      entry.jpy_amount,
      entry.rate_used,
      entry.trip_id ?? null,
      memo ?? null,
      imageUri ?? null,
      isPurchased ? 1 : 0,
      isPurchased ? saved.createdAt : null,
      category ?? null,
      cols.rate_source,
      cols.rate_date,
      cols.rate_provider,
      cols.rate_fetched_at,
      saved.createdAt,
      saved.utcOffsetMin,
      saved.timeZone,
      ...entryDateParams(dated),
    );
    return;
  }
  await db.runAsync(
    withEntryDateColumn(`INSERT INTO conversion_history (currency, foreign_amount, jpy_amount, rate_used, trip_id, memo, image_uri, is_purchased, purchased_at, category)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, dated),
    entry.currency,
    entry.foreign_amount,
    entry.jpy_amount,
    entry.rate_used,
    entry.trip_id ?? null,
    memo ?? null,
    imageUri ?? null,
    isPurchased ? 1 : 0,
    isPurchased ? now : null,
    category ?? null,
    ...entryDateParams(dated),
  );
}

/** 購入ステータスを更新 */
export async function markPurchased(
  db: SQLiteDatabase,
  id: number,
  isPurchased: boolean,
): Promise<void> {
  const now = new Date().toISOString().replace('T', ' ').slice(0, 19);
  await db.runAsync(
    `UPDATE conversion_history SET is_purchased = ?, purchased_at = ?, updated_at = ? WHERE id = ?`,
    isPurchased ? 1 : 0,
    isPurchased ? now : null,
    now,
    id,
  );
}

/** 金額を更新（JPYモード用: foreign_amount と jpy_amount を同じ値で上書き） */
export async function updateAmount(
  db: SQLiteDatabase,
  id: number,
  foreignAmount: number,
  jpyAmount: number,
): Promise<void> {
  const now = new Date().toISOString().replace('T', ' ').slice(0, 19);
  await db.runAsync(
    `UPDATE conversion_history SET foreign_amount = ?, jpy_amount = ?, updated_at = ? WHERE id = ?`,
    foreignAmount,
    jpyAmount,
    now,
    id,
  );
}

/** メモを更新 */
export async function updateMemo(
  db: SQLiteDatabase,
  id: number,
  memo: string | null,
): Promise<void> {
  const now = new Date().toISOString().replace('T', ' ').slice(0, 19);
  await db.runAsync(
    `UPDATE conversion_history SET memo = ?, updated_at = ? WHERE id = ?`,
    memo,
    now,
    id,
  );
}

/** 買い物カテゴリーを更新（null で未分類へ戻す。値は`config/categories.ts`のidのみ） */
export async function updateCategory(
  db: SQLiteDatabase,
  id: number,
  category: string | null,
): Promise<void> {
  const now = new Date().toISOString().replace('T', ' ').slice(0, 19);
  await db.runAsync(
    `UPDATE conversion_history SET category = ?, updated_at = ? WHERE id = ?`,
    category,
    now,
    id,
  );
}

/** 取引が終わるのを待つ間隔と回数（合わせて約 2 秒。片付けは Pro+ の保存の列を持つので短くする） */
const OUTSIDE_POLL_MS = 100;
const OUTSIDE_POLLS = 20;

async function readExistingIds(db: SQLiteDatabase, ids: number[]): Promise<number[]> {
  const found: number[] = [];
  for (let i = 0; i < ids.length; i += 500) {
    const part = ids.slice(i, i + 500);
    const rows = await db.getAllAsync<{ id: number }>(`SELECT id FROM conversion_history WHERE id IN (${part.map(() => '?').join(',')})`, ...part);
    found.push(...rows.map((r) => r.id));
  }
  return found;
}

/**
 * 削除の後の合図（Pro+ の場所との結び付きの片付け）。読むのは聞き手が必要とした時だけ。
 * ほかの処理の取引の中で読んだ物は、戻されると事実でなくなる（`withTransactionAsync` は排他でなく、同じ接続の読み書きが混ざる）。
 * 読む前と後で取引の外の時だけ使い、駄目なら投げる（何も外さず、次の削除の時にまとめて合わせる）
 */
function recordsDeleted(db: SQLiteDatabase): void {
  notifyRecordsDeleted(async (ids) => {
    for (let poll = 0; poll <= OUTSIDE_POLLS; poll += 1) {
      if (poll > 0) await new Promise((resolve) => setTimeout(resolve, OUTSIDE_POLL_MS));
      if ((await db.isInTransactionAsync()) !== false) continue;
      const found = await readExistingIds(db, ids);
      if ((await db.isInTransactionAsync()) === false) return found;
    }
    throw new Error('record links: inside a transaction');
  });
}

/** 履歴を1件削除 */
export async function deleteHistory(db: SQLiteDatabase, id: number): Promise<void> {
  await db.runAsync('DELETE FROM conversion_history WHERE id = ?', id);
  recordsDeleted(db);
}

/** 全履歴を削除 */
export async function clearHistory(db: SQLiteDatabase): Promise<void> {
  await db.runAsync('DELETE FROM conversion_history');
  recordsDeleted(db);
}

/** 画像URIを更新（null で画像削除） */
export async function updateImageUri(
  db: SQLiteDatabase,
  id: number,
  imageUri: string | null,
): Promise<void> {
  const now = new Date().toISOString().replace('T', ' ').slice(0, 19);
  await db.runAsync(
    `UPDATE conversion_history SET image_uri = ?, updated_at = ? WHERE id = ?`,
    imageUri,
    now,
    id,
  );
}

/** カレンダー表示用の日付を更新（"YYYY-MM-DD" または null） */
export async function updateEntryDate(
  db: SQLiteDatabase,
  id: number,
  entryDate: string | null,
): Promise<void> {
  const now = new Date().toISOString().replace('T', ' ').slice(0, 19);
  await db.runAsync(
    `UPDATE conversion_history SET entry_date = ?, updated_at = ? WHERE id = ?`,
    entryDate,
    now,
    id,
  );
}
