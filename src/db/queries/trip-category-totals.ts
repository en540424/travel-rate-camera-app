/**
 * PP-01（U8・設計書 §4-2・§4-6）：1 つの旅行の分類別の合計。**SELECT だけ**・件数の上限なし・版 7 の列だけ。
 * 数え方は分析の画面（`analytics.tsx`）と同じ部品（`summarizePeriodSpending` → `aggregateByCategory` → `categoryTotalsFromMinor`）：
 * 購入済みだけ・1 件ずつ丸めて足す・小数の基準通貨は最小単位で足す。期間は旅行の全部（日付で絞らない）。
 * 「分析と同じ」は数え方の事で、期間は違う（分析は選んだ期間・ここは旅行の全部）。
 * 通貨は**その旅行の** `target_currency`（使用中の旅行の通貨ではない）。Web（`use-trip-hub.ts`）も `summarizeTripCategories` を使う
 */
import type { SQLiteDatabase } from 'expo-sqlite';

import { aggregateByCategory, type CategoryAggregateRow } from '@/config/categories';
import type { CurrencyCode } from '@/constants/currencies';
import { categoryTotalsFromMinor, summarizePeriodSpending } from '@/utils/analytics-core';
import { budgetUnitsForHome, normalizeHomeCurrency } from '@/utils/home-currency-core';

/** 分類 1 つ分。`id` の null＝未分類（知らない分類の値も）。`total` は `TripCategoryTotals.currency` の額。表示名は画面が `categoryLabelKey(id)` で引く */
export type CategoryTotal = Pick<CategoryAggregateRow, 'id' | 'total' | 'count' | 'share'>;

export type TripCategoryTotals = {
  /** どの旅行の合計か（相談の入力 `{ tripId, rows }` へそのまま渡せる） */
  tripId: number;
  currency: CurrencyCode;
  /** 金額の多い順（分析の画面と同じ並び）。購入済みが無ければ空 */
  rows: readonly CategoryTotal[];
  purchasedTotal: number;
  purchasedCount: number;
  /** 購入済みのうち未分類の件数（候補は数えない） */
  uncategorizedCount: number;
};

export type TripCategoryInputRow = { is_purchased: number | null; jpy_amount: number; category: string | null };

/** 1 つの旅行の記録の行（候補を含んでよい）→ 分類別の合計。`home` は旅行の `target_currency` の生値 */
export function summarizeTripCategories(tripId: number, records: readonly TripCategoryInputRow[], home: unknown): TripCategoryTotals {
  const units = budgetUnitsForHome(home);
  const summary = summarizePeriodSpending(
    records.map((r) => ({ dateKey: '', isPurchased: r.is_purchased === 1, jpyAmount: r.jpy_amount, category: r.category })),
    () => true,
    'none',
    0,
    0,
    { units },
  );
  const rows = categoryTotalsFromMinor(aggregateByCategory(summary.categoryInputs), summary, units)
    .map(({ id, total, count, share }) => ({ id, total, count, share }));
  return {
    tripId,
    currency: normalizeHomeCurrency(home),
    rows,
    purchasedTotal: summary.purchasedTotal,
    purchasedCount: summary.purchasedCount,
    uncategorizedCount: rows.find((r) => r.id === null)?.count ?? 0,
  };
}

/** 旅行の行が無ければ null（0 件の旅行と区別する）。読み取りの失敗は投げる */
export async function getTripCategoryTotals(db: SQLiteDatabase, tripId: number): Promise<TripCategoryTotals | null> {
  const trip = await db.getFirstAsync<{ target_currency: unknown }>('SELECT target_currency FROM trips WHERE id = ?', tripId);
  if (!trip) return null;
  const rows = await db.getAllAsync<TripCategoryInputRow>(
    'SELECT is_purchased, jpy_amount, category FROM conversion_history WHERE trip_id = ?',
    tripId,
  );
  return summarizeTripCategories(tripId, rows, trip.target_currency);
}
