/**
 * 為替のサービスの依存（ネイティブ）：実機の kv・DB の旅行・この Build の出所（`config/fx.ts` の `FX_SOURCE`）・`User-Agent`（アプリの名前と版だけ）。
 * Web は `use-fx-deps.ts`（localStorage）。`use-trips.native.ts` と `use-trips.ts` の分け方と同じ。作るだけで通信・読み書きはしない。
 */
import Constants from 'expo-constants';
import { useSQLiteContext } from 'expo-sqlite';
import { useMemo } from 'react';
import { Platform } from 'react-native';

import { createDbFxTripAccess } from '@/db/queries/fx-trip-access';
import type { TripRow } from '@/db/queries/trips';
import { fxAvailableOnPlatform } from '@/lib/fx/fx-apply-core';
import { buildUserAgent, FX_USER_AGENT_NAME } from '@/lib/fx/fx-response-core';
import { createFxServiceDeps, type FxServiceDeps } from '@/lib/fx/fx-service';
import { createDeviceFxStorage } from '@/lib/fx/fx-storage';

export function useFxDeps(): FxServiceDeps<TripRow> {
  const db = useSQLiteContext();
  return useMemo(
    () =>
      createFxServiceDeps({
        storage: createDeviceFxStorage(),
        trips: createDbFxTripAccess(db),
        userAgent: buildUserAgent(FX_USER_AGENT_NAME, Constants.expoConfig?.version),
        available: () => fxAvailableOnPlatform(Platform.OS, __DEV__),
      }),
    [db],
  );
}
