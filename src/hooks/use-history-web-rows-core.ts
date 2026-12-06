/**
 * Web 版の記録（localStorage の `travelrate:history`）の行の「読み込み・保存の組み立て・書き換え」の純粋な部分
 * （H-X18 の独立検品の中-2：`use-history.web.ts` と `use-all-history.web.ts` が同じ写しを2か所に持っていた物を1つにして、
 * `node --test` で本物を実行して固定する。以前は2か所の欄の写しと `addEntry` の行の組み立てが、ソースの文字列の一致だけで守られていた）。
 *
 * react-native・expo・DB・localStorage・React を import しない（値の import は同じ層の純粋な部分だけ：`captureSaveTime`・`provenanceColumns`）。
 * localStorage を読み書くのと、`load()`（状態の更新）は2つのフックの側。ここは「行の配列 → 行の配列」の関数だけ。
 *
 * ■ 守ること（Web の記録の欄）
 *   - 読み込み（`storedHistoryRowFromJson`）は **v8 の6欄（出所4欄＋H-X18 の時差・名前）を落とさず写す**：写さないと、次の書き戻しで全記録の欄が消える。知らない値もそのまま写す（読む側が検査する）。欄が無い旧い行は null
 *   - 保存（`buildWebHistoryRow`）は `created_at`・`updated_at`・`purchased_at`・時差・名前を**同じ1つの `Date`**（引数 `at`）から作る。現地の情報は出所と組（出所なしの保存は NULL。native の v8 の INSERT と同じ）。出所の検査は書く前に投げる
 *   - 書き換え（`togglePurchasedRows`・`entryDateRows`）は他の欄に触れない（時差・名前は書き換えない。`...r` のまま写す）
 */
import type { CurrencyCode } from '@/constants/currencies';
import type { StoredHistoryRow } from '@/db/queries/history';
import { captureSaveTime } from '@/db/queries/history-local-time-core';
import { provenanceColumns } from '@/db/queries/history-provenance-core';
import type { RateProvenance } from '@/lib/fx/trip-rate-core';

/** localStorage から読んだ1件（欄が欠けた旧い行・旧い欄名 `purchase_date` を含む）。形は信用しない */
export type StoredHistoryJson = Partial<StoredHistoryRow & { purchase_date?: string }>;

/**
 * localStorage の1件 → `StoredHistoryRow`。**v8 の6欄を写す**（出所 `rate_source`・`rate_date`・`rate_provider`・`rate_fetched_at`、
 * 保存時の現地の情報 `created_utc_offset_min`・`created_time_zone`）。欄が無い・null は null。値は検査せず、そのまま（範囲外の時差・知らない出所も書き戻しで残る）
 */
export function storedHistoryRowFromJson(r: StoredHistoryJson): StoredHistoryRow {
  return {
    id: r.id ?? 0,
    currency: (r.currency ?? 'USD') as CurrencyCode,
    foreign_amount: r.foreign_amount ?? 0,
    jpy_amount: r.jpy_amount ?? 0,
    rate_used: r.rate_used ?? 0,
    trip_id: r.trip_id ?? null,
    is_purchased: (r.is_purchased === 1 ? 1 : 0) as 0 | 1,
    // 旧フィールド purchase_date も読み込めるよう互換処理
    purchased_at: r.purchased_at ?? r.purchase_date ?? null,
    updated_at: r.updated_at ?? null,
    created_at: r.created_at ?? '',
    memo: r.memo ?? null,
    image_uri: r.image_uri ?? null,
    entry_date: r.entry_date ?? null,
    category: r.category ?? null,
    // v8 の4欄（レートの出所・W-07・T-FX-7）：写さないと、次の書き戻しで全記録の出所が消える。知らない値もそのまま写す
    rate_source: r.rate_source ?? null,
    rate_date: r.rate_date ?? null,
    rate_provider: r.rate_provider ?? null,
    rate_fetched_at: r.rate_fetched_at ?? null,
    // H-X18 の2欄（保存時の時差・時刻帯の名前）：写さないと、次の書き戻しで全記録の現地の情報が消える。そのまま写す（読む側が検査する）
    created_utc_offset_min: r.created_utc_offset_min ?? null,
    created_time_zone: r.created_time_zone ?? null,
  };
}

/** `addEntry` が新しい記録に渡す物（画面の保存の値。`id` はフックが振る） */
export interface NewWebEntry {
  id: number;
  currency: CurrencyCode;
  foreignAmount: number;
  jpyAmount: number;
  rateUsed: number;
  tripId: number;
  isPurchased?: boolean;
  memo?: string;
  imageUri?: string;
  category?: string | null;
  provenance?: RateProvenance;
}

/**
 * 新しい記録の1行（`addEntry` の `insert` の中身）。**`created_at`・`updated_at`・`purchased_at`・時差・名前を `at`（1つの `Date`）から作る**。
 * 現地の情報（時差・名前）は出所と組：出所を渡さない保存は null（native の v8 の INSERT と同じ。今の規則＝見ている端末の時刻帯で表示）。
 * 出所は `insertHistory` と同じ検査（`provenanceColumns`）：形が正しくなければ**何も返さずに投げる**（呼び手は書く前に呼ぶ）。
 * `readZone` は端末の時刻帯の名前を読む関数（読めない・例外は名前だけ null）。同期の関数
 */
export function buildWebHistoryRow(input: NewWebEntry, at: Date, readZone: () => unknown): StoredHistoryRow {
  const { id, currency, foreignAmount, jpyAmount, rateUsed, tripId, isPurchased, memo, imageUri, category, provenance } = input;
  const saved = captureSaveTime(at, readZone);
  const now = saved.createdAt;
  // 出所は `insertHistory` と同じ検査（形が正しくなければ何も書かずに投げる）。渡さなければ4欄とも null
  const cols = provenance === undefined ? null : provenanceColumns(provenance, rateUsed);
  return {
    id,
    currency,
    foreign_amount: foreignAmount,
    jpy_amount: jpyAmount,
    rate_used: rateUsed,
    trip_id: tripId,
    is_purchased: isPurchased ? 1 : 0,
    purchased_at: isPurchased ? now : null,
    updated_at: now,
    created_at: now,
    memo: memo ?? null,
    image_uri: imageUri ?? null,
    entry_date: null,
    category: category ?? null,
    rate_source: cols?.rate_source ?? null,
    rate_date: cols?.rate_date ?? null,
    rate_provider: cols?.rate_provider ?? null,
    rate_fetched_at: cols?.rate_fetched_at ?? null,
    // 現地の情報は出所と組（native の v8 の INSERT と同じ。出所なしの保存は NULL＝今の規則で表示）
    created_utc_offset_min: cols === null ? null : saved.utcOffsetMin,
    created_time_zone: cols === null ? null : saved.timeZone,
  };
}

/** 購入の切り替え：`id` の行だけ `is_purchased`・`purchased_at`・`updated_at` を替える（`currentValue` が 0 なら購入にする）。ほかの欄（時差・名前を含む）は触れない */
export function togglePurchasedRows(
  rows: readonly StoredHistoryRow[],
  id: number,
  currentValue: 0 | 1,
  now: string,
): StoredHistoryRow[] {
  const isPurchased = currentValue === 0;
  return rows.map((r) =>
    r.id === id
      ? {
          ...r,
          is_purchased: (isPurchased ? 1 : 0) as 0 | 1,
          purchased_at: isPurchased ? now : null,
          updated_at: now,
        }
      : r,
  );
}

/** 記録日（`entry_date`）の変更：`id` の行だけ `entry_date`・`updated_at` を替える。**保存時の時差・名前は書き換えない**（日付の指定は `entry_date` が優先して見せる） */
export function entryDateRows(
  rows: readonly StoredHistoryRow[],
  id: number,
  entryDate: string | null,
  now: string,
): StoredHistoryRow[] {
  return rows.map((r) => (r.id === id ? { ...r, entry_date: entryDate, updated_at: now } : r));
}
