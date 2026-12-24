/**
 * Web用: expo-sqlite を使わず localStorage から読む（Metro は `.web.ts` を Web ビルドで優先採用する。`use-trip-records.ts` が実体）。
 * 読み取りだけ（書かない）。読み方・並び・上限は `use-trip-records-web-core.ts`。
 */
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import type { HistoryRow } from '@/db/queries/history';
import { webTripRecords } from '@/hooks/use-trip-records-web-core';

const HISTORY_KEY = 'travelrate:history';
const TRIPS_KEY = 'travelrate:trips';

export function useTripRecords(tripIds: number[]): HistoryRow[] {
  const [rows, setRows] = useState<HistoryRow[]>([]);
  const key = [...new Set(tripIds)].sort((a, b) => a - b).join(',');
  useFocusEffect(
    useCallback(() => {
      let alive = true;
      const ids = key ? key.split(',').map(Number) : [];
      void Promise.resolve()
        .then(() => webTripRecords(localStorage.getItem(HISTORY_KEY), localStorage.getItem(TRIPS_KEY), ids))
        .then((next) => { if (alive) setRows(next); })
        .catch((e) => { if (__DEV__) console.warn('[proplus] records load failed', e); });
      return () => { alive = false; };
    }, [key]),
  );
  return rows;
}
