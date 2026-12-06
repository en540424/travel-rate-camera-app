// Web用: expo-sqlite を使わず localStorage から読む（Metro は `.native.ts` を iOS/Android で優先採用する。`use-opened-trip.native.ts` が実体）。
import { useMemo } from 'react';

import { openedTripOfStoredRows, resolveOpenedTripLoad, routeTripToRead, type OpenedTripLoad, type RouteTripId } from '@/lib/proplus/opened-trip-core';

const TRIPS_KEY = 'travelrate:trips';

/**
 * 経路の引数 `tripId` で開いた旅行の行を**読むだけ**（H-X25 5-B。終了した旅行も読む）。書かない：使用中の旅行を選ばない・設定を変えない・localStorage へ書かない。
 * 経路の引数が無い・形が違う時は読まない（`idle`）。行の読み方・状態の決めは `opened-trip-core.ts`（`openedTripOfStoredRows`・`resolveOpenedTripLoad`）。ここに判断を書かない
 */
export function useOpenedTrip(route: RouteTripId): OpenedTripLoad {
  const id = routeTripToRead(route);
  return useMemo(() => resolveOpenedTripLoad({ id, result: id === null ? null : openedTripOfStoredRows(localStorage.getItem(TRIPS_KEY), id) }), [id]);
}
