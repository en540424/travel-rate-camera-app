/**
 * 旅行の「行く国・地域」の読み込み（PP-01）。`enabled` が偽の間は kv を読まず、空。
 * `loaded` が偽の間（読み込み中・読み取りの失敗）は、空とは扱わない。画面に来るたびに読み直す。
 */
import { useFocusEffect } from 'expo-router';
import { useCallback, useSyncExternalStore } from 'react';

import { regionsOf, type RegionCode } from '@/lib/trip-regions-core';
import { tripRegionsStore } from '@/lib/trip-regions-preferences';

export function useTripRegions(tripId: number | null | undefined, enabled: boolean): { loaded: boolean; failed: boolean; pending: boolean; codes: readonly RegionCode[] } {
  const snapshot = useSyncExternalStore(tripRegionsStore.subscribe, tripRegionsStore.getSnapshot, tripRegionsStore.getSnapshot);
  useFocusEffect(
    useCallback(() => {
      if (enabled) void tripRegionsStore.load();
    }, [enabled]),
  );
  // 中身が壊れている時も、空の欄と同じに選べる（選んで保存すると作り直す）
  const loaded = enabled && (snapshot.status === 'ready' || snapshot.status === 'broken');
  return { loaded, failed: enabled && snapshot.status === 'failed', pending: enabled && snapshot.status === 'idle', codes: regionsOf(loaded ? snapshot.map : new Map(), tripId) };
}
