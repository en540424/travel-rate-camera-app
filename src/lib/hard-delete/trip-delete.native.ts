/**
 * PX-07 の実体（iOS・Android）：流れ（`trip-delete-flow-core.ts`）に DB・kv・ファイル・store を結ぶだけ。Web は `trip-delete.ts`。
 * 呼んでよいのは、確認の後の画面（`deleteTrip`。HD-09）と起動の続き（`resume*`。HD-07）だけ。呼び手は `components/trip-delete.tsx`（`deleteTrip`）と `use-hard-delete-resume.ts`（`resume*`）。
 */
import * as FileSystem from 'expo-file-system/legacy';
import type { SQLiteDatabase } from 'expo-sqlite';
import { Storage } from 'expo-sqlite/kv-store';

import {
  activateTripIfNoneActive, deleteTripRow, moveActiveTrip, readSurvivingHistoryRecords, readTripPresence, sweepTripHistory,
} from '@/db/queries/hard-delete';
import { getHistoryCountForTrip } from '@/db/queries/history';
import { getPhotosInUse, getTripCoverPhoto } from '@/db/queries/trip-cover';
import { getActiveTrips, getTripById, type TripRow } from '@/db/queries/trips';
import { clearImageCache, removeCsvTempFiles } from '@/lib/hard-delete/temp-files';
import { createTripDelete, createTripDeleteQueue, TRIP_DELETE_WAIT_AFTER_MS } from '@/lib/hard-delete/trip-delete-flow-core';
import { requestNotificationSync } from '@/lib/proplus/notification-signal';
import { proPlusPlatform } from '@/lib/proplus/proplus-storage';
import { scanForNewerVersionFile } from '@/lib/proplus/proplus-storage-core';
import { tripLocalLanguageStore } from '@/lib/trip-local-language-preferences';
import { tripRegionsStore } from '@/lib/trip-regions-preferences';
import { useProPlusStore } from '@/stores/proplus-store';
import { useSettingsStore } from '@/stores/settings-store';
import { useTripStore } from '@/stores/trip-store';

/** アプリで 1 本の列 */
const queue = createTripDeleteQueue();

const OUTSIDE_POLL_MS = 100;

/** ほかの処理の取引の中で読んだ物を事実にしない：読む前と後で取引の外。上限まで読み直し、駄目なら投げる */
async function readOutside<T>(db: SQLiteDatabase, read: () => Promise<T>): Promise<T> {
  for (let waited = 0; waited <= TRIP_DELETE_WAIT_AFTER_MS; waited += OUTSIDE_POLL_MS) {
    if (waited > 0) await new Promise((resolve) => setTimeout(resolve, OUTSIDE_POLL_MS));
    if ((await db.isInTransactionAsync()) !== false) continue;
    const value = await read();
    if ((await db.isInTransactionAsync()) !== false) continue;
    return value;
  }
  throw new Error('hard delete: inside a transaction');
}

/** 確認に出す記録の件数（読めなければ投げる） */
export function readTripRecordCount(db: SQLiteDatabase, tripId: number): Promise<number> {
  return getHistoryCountForTrip(db, tripId);
}

export function tripDeleteFor(db: SQLiteDatabase) {
  const documentDirectory = FileSystem.documentDirectory ?? '';
  return createTripDelete<TripRow>(
    {
      kv: {
        get: (key) => Storage.getItemAsync(key),
        set: (key, value) => Storage.setItemAsync(key, value),
        async remove(key) {
          await Storage.removeItemAsync(key);
        },
      },
      now: () => new Date(),
      schedule: (callback, ms) => {
        const id = setTimeout(callback, ms);
        return () => clearTimeout(id);
      },
      db: {
        presence: (tripId, waitMs) => readTripPresence(db, tripId, { waitMs }),
        async deleteRow(tripId, waits) {
          const result = await deleteTripRow(db, tripId, waits);
          if (result.kind === 'deleted') requestNotificationSync(); // 消した旅行の題名で鳴らさない（W-16b。この後の手順が止まっても取り消す）
          return result;
        },
        sweep: (tripId, options) => sweepTripHistory(db, tripId, options),
        surviving: (tripId, waitMs) => readSurvivingHistoryRecords(db, tripId, { waitMs }),
        imageUris: () => readOutside(db, () => getPhotosInUse(db)),
        coverPhoto: (tripId) => readOutside(db, () => getTripCoverPhoto(db, tripId)),
        liveTrips: () => readOutside(db, () => getActiveTrips(db)),
        async activateIfNone(trip) {
          await activateTripIfNoneActive(db, trip.id);
          return getTripById(db, trip.id);
        },
        moveActive: (toId, fromIds) => moveActiveTrip(db, toId, fromIds),
      },
      activeStore: {
        activeTripId: () => useTripStore.getState().activeTrip?.id ?? null,
        setActiveTrip: (trip) => useTripStore.getState().setActiveTrip(trip),
        setSelectedCurrency: (code) => useSettingsStore.getState().setSelectedCurrency(code),
      },
      proPlus: {
        load: () => useProPlusStore.getState().load(),
        view: () => useProPlusStore.getState(),
        scan: () => scanForNewerVersionFile(proPlusPlatform.io, proPlusPlatform.layout),
        purge: (tripId, readSurvivingHistory) => useProPlusStore.getState().purgeTrip(tripId, readSurvivingHistory),
      },
      files: {
        docsDir: documentDirectory,
        async removePhoto(name) {
          if (!documentDirectory) throw new Error('documentDirectory unavailable');
          await FileSystem.deleteAsync(`${documentDirectory}photos/${name}`, { idempotent: true });
        },
        clearImageCache,
        removeCsvTempFiles,
      },
      localLanguage: { remove: (tripId) => tripLocalLanguageStore.remove(tripId) },
      tripRegions: { remove: (tripId) => tripRegionsStore.remove(tripId) },
    },
    queue,
  );
}
