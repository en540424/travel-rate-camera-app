import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';

import { getTripById } from '@/db/queries/trips';
import { resolveOpenedTripLoad, routeTripToRead, type OpenedTripLoad, type OpenedTripResult, type RouteTripId } from '@/lib/proplus/opened-trip-core';
import { tripNameRowOfDb } from '@/lib/proplus/trip-names-core';

/**
 * 経路の引数 `tripId` で開いた旅行の行を**読むだけ**（H-X25 5-B。**アーカイブ済み〈終了した〉旅行も読む**：既存の `getTripById`）。
 * 書かない：使用中の旅行を選ばない（store）・通貨の設定を変えない・DB へ書かない・`useTrips()` を呼ばない。画面を開いただけで副作用を起こさない。
 * 経路の引数が無い・形が違う時は読まない（`idle`）。読み取りが失敗したら握って `failed`（画面は「旅行が見つかりません」を出す。「読み込み中」のまま止めない）。
 * 状態の決めは `opened-trip-core.ts`（`resolveOpenedTripLoad`）。ここに判断を書かない
 */
export function useOpenedTrip(route: RouteTripId): OpenedTripLoad {
  const db = useSQLiteContext();
  const id = routeTripToRead(route);
  const [result, setResult] = useState<OpenedTripResult | null>(null);
  useEffect(() => {
    if (id === null) return;
    let alive = true;
    getTripById(db, id)
      .then((row) => alive && setResult({ id, status: 'ready', trip: row ? tripNameRowOfDb(row) : null }))
      .catch(() => alive && setResult({ id, status: 'failed', trip: null }));
    return () => { alive = false; };
  }, [db, id]);
  return resolveOpenedTripLoad({ id, result });
}
