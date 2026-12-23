/**
 * PP-01 旅行ハブの読み取り（U8・iOS／Android。Web は `use-trip-hub.ts`）。**SELECT だけ**の問い合わせを `use-trip-hub-shared.ts` へ渡す。
 * 値の形と決めは shared と `lib/proplus/trip-hub-core.ts`。ここに判断を書かない
 */
import { useSQLiteContext } from 'expo-sqlite';
import { useMemo } from 'react';

import { getBudgetTotalsForTrip } from '@/db/queries/history';
import { getTripCategoryTotals } from '@/db/queries/trip-category-totals';
import { getTripById } from '@/db/queries/trips';
import { useTripHubFrom, type TripHub, type TripHubOptions, type TripHubReaders } from '@/hooks/use-trip-hub-shared';

export type { HubCategories, TripHub, TripHubOptions } from '@/hooks/use-trip-hub-shared';

export function useTripHub(tripId: number | null | undefined, options?: TripHubOptions): TripHub {
  const db = useSQLiteContext();
  const readers = useMemo<TripHubReaders>(() => ({
    readTrip: (id) => getTripById(db, id),
    readTotals: (id) => getBudgetTotalsForTrip(db, id),
    readCategoryTotals: (id) => getTripCategoryTotals(db, id),
  }), [db]);
  return useTripHubFrom(readers, tripId, options);
}
