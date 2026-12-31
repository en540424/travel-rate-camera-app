/**
 * 為替のサービスの依存（Web）：localStorage の kv と旅行（`travelrate:trips`）。expo-sqlite を使わない（Web の `DbProvider` は透過）。
 * 本番の Web は為替の取得を使わない（`fxAvailableOnPlatform`・設計書 §4-12）。開発の Web は模擬の出所だけ。ネイティブは `use-fx-deps.native.ts`。
 */
import { useMemo } from 'react';
import { Platform } from 'react-native';

import { createWebFxTripAccess } from '@/db/queries/fx-trip-access';
import { fillTripColors } from '@/db/queries/trip-color';
import type { TripRow } from '@/db/queries/trips';
import { fxAvailableOnPlatform } from '@/lib/fx/fx-apply-core';
import { buildUserAgent, FX_USER_AGENT_NAME } from '@/lib/fx/fx-response-core';
import { createFxServiceDeps, type FxServiceDeps } from '@/lib/fx/fx-service';
import { createDeviceFxStorage } from '@/lib/fx/fx-storage';

/** 旅行の保存先（`use-trips.ts` の `STORAGE_KEY` と同じ） */
const TRIPS_KEY = 'travelrate:trips';

function loadTrips(): TripRow[] {
  try {
    const raw = localStorage.getItem(TRIPS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? fillTripColors(parsed.filter((t) => typeof t === 'object' && t !== null) as TripRow[]) : [];
  } catch {
    return [];
  }
}

/** 書けなければ投げる（`fx-service` が「更新に失敗」として残す。握りつぶして成功にしない） */
function persistTrips(rows: TripRow[]): void {
  localStorage.setItem(TRIPS_KEY, JSON.stringify(rows));
}

export function useFxDeps(): FxServiceDeps<TripRow> {
  return useMemo(
    () =>
      createFxServiceDeps({
        storage: createDeviceFxStorage(),
        trips: createWebFxTripAccess({ load: loadTrips, persist: persistTrips }),
        userAgent: buildUserAgent(FX_USER_AGENT_NAME),
        available: () => fxAvailableOnPlatform(Platform.OS, __DEV__),
      }),
    [],
  );
}
