// Web用: expo-sqlite を使わず localStorage から読む（Metro は `.native.ts` を iOS/Android で優先採用する。`use-active-trip-reader.native.ts` が実体）。
import { useCallback } from 'react';

import { copyCoverColumns, type TripCoverFields } from '@/config/trip-cover';
import type { CurrencyCode } from '@/constants/currencies';
import { fillTripColors } from '@/db/queries/trip-color';
import type { TripRow } from '@/db/queries/trips';
import { parseWebTripRows } from '@/lib/proplus/active-trip-boot-core';

const TRIPS_KEY = 'travelrate:trips';

/** `use-trips.ts`（Web）の `loadAll` と同じ欄の既定値（旧い保存の `currency`・`rate` の名前も読む）。読むだけ */
function toTripRow(t: Record<string, unknown>): TripRow {
  const str = (v: unknown, d: string): string => (typeof v === 'string' ? v : d);
  const num = (v: unknown, d: number): number => (typeof v === 'number' ? v : d);
  const orNull = (v: unknown): string | null => (typeof v === 'string' ? v : null);
  return {
    id: num(t.id, 0),
    name: str(t.name, ''),
    base_currency: (t.base_currency ?? t.currency ?? 'USD') as CurrencyCode,
    target_currency: str(t.target_currency, 'JPY'),
    manual_rate: num(t.manual_rate ?? t.rate, 0),
    budget_jpy: num(t.budget_jpy, 0),
    started_at: orNull(t.started_at),
    ended_at: orNull(t.ended_at),
    is_active: t.is_active === 1 ? 1 : 0,
    created_at: str(t.created_at, ''),
    updated_at: str(t.updated_at ?? t.created_at, ''),
    archived_at: orNull(t.archived_at),
    rate_mode: orNull(t.rate_mode),
    auto_rate: typeof t.auto_rate === 'number' ? t.auto_rate : null,
    auto_rate_local: orNull(t.auto_rate_local),
    auto_rate_home: orNull(t.auto_rate_home),
    auto_rate_date: orNull(t.auto_rate_date),
    auto_rate_provider: orNull(t.auto_rate_provider),
    auto_rate_fetched_at: orNull(t.auto_rate_fetched_at),
    color: orNull(t.color),
    ...copyCoverColumns(t as TripCoverFields),
  };
}

/** 旅行の一覧（アーカイブ済みを除く。`is_active` の旅行が先頭）を**読むだけ**の入口（Web）。何も書かない */
export function useActiveTripReader(): { readActiveTrips: () => Promise<TripRow[]> } {
  const readActiveTrips = useCallback(async (): Promise<TripRow[]> => {
    // 色の補いは終了した旅行も含む全部で（順位が `use-trips.ts` と同じになる）
    const rows = parseWebTripRows(localStorage.getItem(TRIPS_KEY), toTripRow);
    return fillTripColors(rows).filter((r) => r.archived_at === null).sort((a, b) => b.is_active - a.is_active);
  }, []);
  return { readActiveTrips };
}
