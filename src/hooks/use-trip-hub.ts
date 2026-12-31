/**
 * PP-01 旅行ハブの読み取り（U8・Web。iOS／Android は `use-trip-hub.native.ts`）。localStorage を**読むだけ**。
 * 同じ id の行が重なった壊れた一覧は**後の行**（`trip-stats.ts`〈`homeCurrencyOfTrip`〉と同じ向き）。
 * 保存が無い（キーが無い）は空。**読めない（JSON でない・一覧でない）は投げる**（0 件・0 円にしない）。値の形と決めは `use-trip-hub-shared.ts`
 */
import { summarizeTripCategories } from '@/db/queries/trip-category-totals';
import { storedHistoryRowFromJson, type StoredHistoryJson } from '@/hooks/use-history-web-rows-core';
import { useTripHubFrom, type TripHub, type TripHubOptions, type TripHubReaders } from '@/hooks/use-trip-hub-shared';
import type { HubTripRow } from '@/lib/proplus/trip-hub-core';
import { fillTripColors } from '@/db/queries/trip-color';
import { budgetTotalsForHome } from '@/utils/home-currency-core';

export type { HubCategories, TripHub, TripHubOptions } from '@/hooks/use-trip-hub-shared';

const TRIPS_KEY = 'travelrate:trips';
const HISTORY_KEY = 'travelrate:history';

function storedRows(key: string): Record<string, unknown>[] {
  const raw = localStorage.getItem(key);
  if (!raw) return [];
  const rows: unknown = JSON.parse(raw);
  if (!Array.isArray(rows)) throw new Error(`unreadable: ${key}`);
  return rows.filter((r): r is Record<string, unknown> => typeof r === 'object' && r !== null);
}

/** 欄の既定値と旧い欄の名前（`currency`・`rate`）は `use-trips.ts` の `loadAll` と同じ */
function tripRow(id: number): HubTripRow | null {
  const found = fillTripColors(storedRows(TRIPS_KEY)).filter((r) => r.id === id).at(-1);
  if (!found) return null;
  const t = found as Partial<HubTripRow> & { currency?: string; rate?: number };
  return {
    id,
    name: t.name ?? '',
    base_currency: t.base_currency ?? t.currency ?? 'USD',
    target_currency: t.target_currency ?? 'JPY',
    manual_rate: t.manual_rate ?? t.rate ?? 0,
    budget_jpy: t.budget_jpy ?? 0,
    started_at: t.started_at ?? null,
    ended_at: t.ended_at ?? null,
    archived_at: t.archived_at ?? null,
    rate_mode: t.rate_mode ?? null,
    auto_rate: t.auto_rate ?? null,
    auto_rate_local: t.auto_rate_local ?? null,
    auto_rate_home: t.auto_rate_home ?? null,
    auto_rate_date: t.auto_rate_date ?? null,
    auto_rate_provider: t.auto_rate_provider ?? null,
    auto_rate_fetched_at: t.auto_rate_fetched_at ?? null,
    color: t.color ?? null,
  };
}

function tripRecords(id: number) {
  return storedRows(HISTORY_KEY).map((r) => storedHistoryRowFromJson(r as StoredHistoryJson)).filter((r) => r.trip_id === id);
}

const READERS: TripHubReaders = {
  readTrip: async (id) => tripRow(id),
  readTotals: async (id) => budgetTotalsForHome(tripRecords(id), tripRow(id)?.target_currency),
  readCategoryTotals: async (id) => {
    const trip = tripRow(id);
    return trip ? summarizeTripCategories(id, tripRecords(id), trip.target_currency) : null;
  },
};

export function useTripHub(tripId: number | null | undefined, options?: TripHubOptions): TripHub {
  return useTripHubFrom(READERS, tripId, options);
}
