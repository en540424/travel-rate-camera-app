import { useSQLiteContext } from 'expo-sqlite';
import { useCallback } from 'react';

import { getActiveTrips, type TripRow } from '@/db/queries/trips';

/**
 * 旅行の表（アーカイブ済みを除く。`is_active` の旅行が先頭）を**読むだけ**の入口。Pro+ の画面を直接開いた時に、使用中の旅行を決める（`use-trip-boot.ts`）ために使う。
 * 読むのは既存の `getActiveTrips` だけ（新しい SQL を足さない）。ここでは何も書かない・使用中の旅行も選ばない・通貨の設定も変えない。読み取りに失敗したら投げる（呼び手が握る）
 */
export function useActiveTripReader(): { readActiveTrips: () => Promise<TripRow[]> } {
  const db = useSQLiteContext();
  const readActiveTrips = useCallback((): Promise<TripRow[]> => getActiveTrips(db), [db]);
  return { readActiveTrips };
}
