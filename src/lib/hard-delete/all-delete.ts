/**
 * PX-08 の実体（Web。設計書 §10）：流れは iOS と同じ `all-delete-flow-core.ts` で、口だけ localStorage にする。
 * 写真・同意のファイル・キャッシュは持たない。取引が無いので、成否は書いた後の読み直しだけで決める。
 * `localStorage.clear()` は使わない（同じ場所の別の物を消さない）。消すキーは登録簿（`storage-registry-core.ts`）から作る。
 */
import type { SQLiteDatabase } from 'expo-sqlite';
import { Storage } from 'expo-sqlite/kv-store';

import type { IdCeiling } from '@/db/queries/hard-delete';
import { createDeviceFxErasers } from '@/lib/fx/fx-storage-erase';
import { fillTripColors } from '@/db/queries/trip-color';
import { createAllDelete, type AllDeleteItem, type AllDeletePorts } from '@/lib/hard-delete/all-delete-flow-core';
import { STORAGE_REGISTRY } from '@/lib/hard-delete/storage-registry-core';
import { proPlusPlatform } from '@/lib/proplus/proplus-storage';
import { anyNewerVersionFile, anyProPlusDataFileExists, scanForNewerVersionFile } from '@/lib/proplus/proplus-storage-core';
import { useProPlusStore } from '@/stores/proplus-store';

const PREFIX = 'travelrate:';
const TRIPS_KEY = 'travelrate:trips';
const HISTORY_KEY = 'travelrate:history';
const RATES_KEY = 'travelrate:rates';

type Row = Record<string, unknown>;

/** 無いキーは空の配列。読めない・配列でない・行がオブジェクトでない時は投げる */
function readRows(key: string): Row[] {
  const raw = localStorage.getItem(key);
  if (raw === null) return [];
  const rows: unknown = JSON.parse(raw);
  if (!Array.isArray(rows) || !rows.every((r) => typeof r === 'object' && r !== null)) throw new Error(`broken ${key}`);
  return rows as Row[];
}

const isLive = (t: Row): boolean => (t.archived_at ?? null) === null;
const maxId = (rows: Row[]): number => rows.reduce((max, r) => (Number.isSafeInteger(r.id) && (r.id as number) > max ? (r.id as number) : max), 0);
/** 上限以下の行。id の無い行は、上限の中とみなす */
const within = (r: Row, max: number): boolean => !((r.id as number) > max);

/** 全削除の後に残る旅行と記録（`hard-delete.ts` の DB の文と同じ条件） */
function remaining(ceiling: IdCeiling): { trips: Row[]; history: Row[] } {
  // 色は消す前の順位で補う（残った旧い旅行の色が、削除の後でずれない）
  const trips = fillTripColors(readRows(TRIPS_KEY)).filter((t) => !within(t, ceiling.maxTripId));
  const ids = new Set(trips.map((t) => t.id));
  const history = readRows(HISTORY_KEY).filter(
    (h) => !within(h, ceiling.maxHistoryId) && ((h.trip_id ?? null) === null || ids.has(h.trip_id)),
  );
  return { trips, history };
}

const missingActive = (trips: Row[]): boolean => trips.some(isLive) && !trips.some((t) => isLive(t) && t.is_active === 1);

/** 上限の後の物が残るだけで、予備のレートが無く、使用中が欠けていないか */
function keptOnly(ceiling: IdCeiling): boolean {
  const left = remaining(ceiling);
  return readRows(TRIPS_KEY).length === left.trips.length && readRows(HISTORY_KEY).length === left.history.length
    && localStorage.getItem(RATES_KEY) === null && !missingActive(left.trips);
}

const webDb: AllDeletePorts['db'] = {
  async ceiling() {
    try {
      return { kind: 'ok', ceiling: { maxTripId: maxId(readRows(TRIPS_KEY)), maxHistoryId: maxId(readRows(HISTORY_KEY)) } };
    } catch (error) {
      return { kind: 'unknown', error };
    }
  },
  async deleteAll(ceiling) {
    try {
      const left = remaining(ceiling);
      // 使用中の付け替えは、Web の `removeTrip` と同じ並び（保存の順の先頭）
      const next = missingActive(left.trips) ? left.trips.find(isLive) : undefined;
      localStorage.setItem(TRIPS_KEY, JSON.stringify(left.trips.map((t) => (t === next ? { ...t, is_active: 1 } : t))));
      localStorage.setItem(HISTORY_KEY, JSON.stringify(left.history));
      localStorage.removeItem(RATES_KEY);
      return keptOnly(ceiling) ? { kind: 'cleared' } : { kind: 'not_cleared' };
    } catch (error) {
      return { kind: 'unknown', error };
    }
  },
  async allEmpty() {
    try {
      const empty = readRows(TRIPS_KEY).length === 0 && readRows(HISTORY_KEY).length === 0 && localStorage.getItem(RATES_KEY) === null;
      return { kind: empty ? 'cleared' : 'not_cleared' };
    } catch (error) {
      return { kind: 'unknown', error };
    }
  },
  async keptNewer(ceiling) {
    try {
      return { kind: keptOnly(ceiling) ? 'cleared' : 'not_cleared' };
    } catch (error) {
      return { kind: 'unknown', error };
    }
  },
  async imageUris() {
    return [];
  },
};

const item = (key: string): AllDeleteItem => ({
  name: key,
  async remove() {
    localStorage.removeItem(key);
  },
  async exists() {
    return localStorage.getItem(key) !== null;
  },
});

/** 登録簿の Web のキー。DB の 3 つは `webDb` が、為替は消す口が扱う */
const webKeys = (deletedBy: 'gate' | 'px06'): string[] =>
  STORAGE_REGISTRY.filter((e) => e.store === 'kv' && e.deletedBy === deletedBy && !e.fxKey).flatMap((e) => e.webKeys ?? []);

/** `travelrate:` の写しを持たない kv の行。Web でも `expo-sqlite/kv-store`（localStorage とは別の保存先）に在る */
const kvStoreItems: AllDeleteItem[] = STORAGE_REGISTRY.filter((e) => e.store === 'kv' && e.deletedBy === 'gate' && !e.fxKey && !e.webKeys).map(
  ({ name }) => ({
    name,
    async remove() {
      await Storage.removeItemAsync(name);
    },
    async exists() {
      return (await Storage.getItemAsync(name)) !== null;
    },
  }),
);

let instance: ReturnType<typeof createAllDelete> | null = null;

export function allDeleteFor(_db: SQLiteDatabase | null) {
  instance ??= createAllDelete({
    kv: {
      async get(key) {
        return localStorage.getItem(PREFIX + key);
      },
      async set(key, value) {
        localStorage.setItem(PREFIX + key, value);
      },
      async remove(key) {
        localStorage.removeItem(PREFIX + key);
      },
    },
    now: () => new Date(),
    schedule: (callback, ms) => {
      const id = setTimeout(callback, ms);
      return () => clearTimeout(id);
    },
    db: webDb,
    proPlus: {
      scan: () => scanForNewerVersionFile(proPlusPlatform.io, proPlusPlatform.layout),
      anyNewer: () => anyNewerVersionFile(proPlusPlatform.io, proPlusPlatform.layout),
      reset: (keepNewShared) => useProPlusStore.getState().resetAllData({ confirmed: true, keepNewShared }),
      anyFile: () => anyProPlusDataFileExists(proPlusPlatform.io, proPlusPlatform.layout),
      load: () => useProPlusStore.getState().load(),
    },
    files: [],
    photos: null,
    caches: [],
    kvItems: [
      ...webKeys('gate').map(item),
      ...kvStoreItems,
      ...createDeviceFxErasers().map((e) => ({ name: e.field, remove: e.remove, exists: e.exists })),
    ],
    px06Items: webKeys('px06').map(item),
    async reload() {
      window.location.reload();
    },
  });
  return instance;
}
