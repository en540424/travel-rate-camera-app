/**
 * 為替の取得（`lib/fx/fx-service`）が旅行を読み書きする入口の実体（W-09）。`lib/fx` は DB の物を import しないので、ここに置く。
 * 書くのは `trip-auto-rate.ts` の `setActiveTripAutoRate`（組・方式・使用中・アーカイブなしの条件つきの1文）だけ。`conversion_history` には触れない（INV-01・T-FX-2）。
 */
import type { SQLiteDatabase } from 'expo-sqlite';

import type { FxTripAccess } from '../../lib/fx/fx-run-types';
import { parseAutoRateValue, setActiveTripAutoRate, setActiveTripAutoRateInRows } from './trip-auto-rate';
import { getActiveTrips, getTripById, type TripRow } from './trips';

/** ネイティブ：DB。版 7 の DB（v8 の列が無い）では読みは列なしの行・書きは投げる */
export function createDbFxTripAccess(db: SQLiteDatabase): FxTripAccess<TripRow> {
  return {
    listTrips: () => getActiveTrips(db),
    getTrip: (id) => getTripById(db, id),
    parseValue: parseAutoRateValue,
    setTripAutoRate: (id, value) => setActiveTripAutoRate(db, id, value),
  };
}

/** Web：localStorage の配列。「読む→書き換え→保存」の間に await を挟まない（`setActiveTripAutoRateInRows` が同じ条件を JS で書く） */
export function createWebFxTripAccess(io: { load: () => TripRow[]; persist: (rows: TripRow[]) => void }): FxTripAccess<TripRow> {
  return {
    listTrips: async () => io.load().filter((t) => (t.archived_at ?? null) === null),
    getTrip: async (id) => io.load().find((t) => t.id === id) ?? null,
    parseValue: parseAutoRateValue,
    setTripAutoRate: async (id, value) => {
      const result = setActiveTripAutoRateInRows(io.load(), id, value);
      if (result.changed) io.persist(result.rows);
      return result.changed;
    },
  };
}
