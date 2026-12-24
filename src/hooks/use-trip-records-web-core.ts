/**
 * Web 版の `useTripRecords`（`use-trip-records.web.ts`）の純粋な部分（PP-19）。localStorage の文字列 → 指定した旅行の記録。
 * 読むだけ。返す形・並び・上限は native 版（`use-trip-records.ts` → `getHistoryForTrip`）と同じ：
 * 旅行ごとに `trip_id` が一致する行を `created_at` の新しい順に `TRIP_RECORDS_LIMIT` 件まで取り、渡した旅行の順につなぎ、
 * `home_currency`（記録の旅行の `target_currency`。無ければ 'JPY'）を付ける。
 */
import type { HistoryRow, StoredHistoryRow } from '@/db/queries/history';
import { storedHistoryRowFromJson, type StoredHistoryJson } from '@/hooks/use-history-web-rows-core';
import { attachHomeCurrencyFromTrips, tripHomesFromJson } from '@/utils/home-currency-core';

/** 1旅行あたりの読み取り上限（native 版の `LIMIT_PER_TRIP` と同じ値。試験が一致を見る） */
export const TRIP_RECORDS_LIMIT = 500;

/** 記録の JSON が読めない（JSON でない・一覧でない）時は投げる（0 件にしない。native の読み取りの失敗と同じく、呼び手は今の表示を残す） */
function storedRows(raw: string | null): StoredHistoryRow[] {
  if (!raw) return [];
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed)) throw new Error('unreadable history');
  return (parsed as unknown[])
    .filter((r): r is StoredHistoryJson => typeof r === 'object' && r !== null)
    .map((r) => storedHistoryRowFromJson(r));
}

/** `created_at` の新しい順（SQLite の文字列の比べ方と同じ符号の順。同じ時刻は保存された順のまま） */
function newestFirst(a: StoredHistoryRow, b: StoredHistoryRow): number {
  return a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0;
}

export function webTripRecords(historyRaw: string | null, tripsRaw: string | null, tripIds: readonly number[]): HistoryRow[] {
  if (tripIds.length === 0) return [];
  const all = storedRows(historyRaw);
  const rows = tripIds.flatMap((id) => all.filter((r) => r.trip_id === id).sort(newestFirst).slice(0, TRIP_RECORDS_LIMIT));
  return attachHomeCurrencyFromTrips(rows, tripHomesFromJson(tripsRaw));
}
