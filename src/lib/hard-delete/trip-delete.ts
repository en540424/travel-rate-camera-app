/**
 * PX-07 の実体（Web。設計書 §10）：流れは iOS と同じ `trip-delete-flow-core.ts` で、口だけ localStorage にする。
 * 写真のファイルは持たない。取引が無いので、成否は書いた後の読み直しだけで決める。
 * `use-trips.ts`・`use-history.web.ts` の読み込みは例外を握るので使わない：**読めない・壊れた入れ物には書かない**。
 */
import type { SQLiteDatabase } from 'expo-sqlite';

import { fillTripColors } from '@/db/queries/trip-color';
import type { TripRow } from '@/db/queries/trips';
import { createTripDelete, createTripDeleteQueue, type TripDeletePorts } from '@/lib/hard-delete/trip-delete-flow-core';
import { proPlusPlatform } from '@/lib/proplus/proplus-storage';
import { scanForNewerVersionFile } from '@/lib/proplus/proplus-storage-core';
import { tripLocalLanguageStore } from '@/lib/trip-local-language-preferences';
import { tripRegionsStore } from '@/lib/trip-regions-preferences';
import { useProPlusStore } from '@/stores/proplus-store';
import { useSettingsStore } from '@/stores/settings-store';
import { useTripStore } from '@/stores/trip-store';

const PREFIX = 'travelrate:';
const TRIPS_KEY = 'travelrate:trips';
const HISTORY_KEY = 'travelrate:history';

type Row = Record<string, unknown>;

/** 無いキーは空の配列。読めない・配列でない・行がオブジェクトでない時は投げる */
function readRows(key: string): Row[] {
  const raw = localStorage.getItem(key);
  if (raw === null) return [];
  const rows: unknown = JSON.parse(raw);
  if (!Array.isArray(rows) || !rows.every((r) => typeof r === 'object' && r !== null)) throw new Error(`broken ${key}`);
  return rows as Row[];
}

const writeRows = (key: string, rows: Row[]): void => localStorage.setItem(key, JSON.stringify(rows));

const isLive = (t: Row): boolean => (t.archived_at ?? null) === null;

/** 付け替えが使う欄は `use-trips.ts` の読み込みと同じに読む（古い形の通貨の欄を含む） */
const toTrip = (t: Row): TripRow =>
  ({
    ...t,
    base_currency: t.base_currency ?? t.currency ?? 'USD',
    target_currency: t.target_currency ?? 'JPY',
    is_active: t.is_active === 1 ? 1 : 0,
    archived_at: t.archived_at ?? null,
  }) as TripRow;

/** 投げても投げなくても読み直す */
function attempt(write: () => void): unknown {
  try {
    write();
    return undefined;
  } catch (error) {
    return error;
  }
}

function presenceOf(tripId: number) {
  try {
    const row = readRows(TRIPS_KEY).find((t) => t.id === tripId);
    return row ? ({ kind: 'present', isActive: row.is_active === 1 } as const) : ({ kind: 'absent' } as const);
  } catch (error) {
    return { kind: 'unknown', error } as const;
  }
}

const webDb: TripDeletePorts<TripRow>['db'] = {
  async presence(tripId) {
    return presenceOf(tripId);
  },
  async deleteRow(tripId) {
    let rows: Row[];
    try {
      rows = readRows(TRIPS_KEY);
    } catch (error) {
      return { kind: 'not_started', error };
    }
    // 色は消す前の順位で補ってから残す（消した後に補うと、色の無い旧い旅行の色がずれる）
    const error = attempt(() => writeRows(TRIPS_KEY, fillTripColors(rows).filter((t) => t.id !== tripId)));
    const presence = presenceOf(tripId);
    if (presence.kind === 'absent') return { kind: 'deleted' };
    return presence.kind === 'present' ? { kind: 'present', error } : { kind: 'unknown', error: presence.error };
  },
  async sweep(tripId) {
    const presence = presenceOf(tripId);
    if (presence.kind === 'present') return { kind: 'trip_present' };
    if (presence.kind !== 'absent') return { kind: 'unknown', error: presence.error };
    try {
      const rows = readRows(HISTORY_KEY);
      if (!rows.some((h) => h.trip_id === tripId)) return { kind: 'done' };
      attempt(() => writeRows(HISTORY_KEY, rows.filter((h) => h.trip_id !== tripId)));
      return readRows(HISTORY_KEY).some((h) => h.trip_id === tripId) ? { kind: 'no_progress' } : { kind: 'done' };
    } catch (error) {
      return { kind: 'unknown', error };
    }
  },
  async surviving(tripId) {
    try {
      const trips = new Set(readRows(TRIPS_KEY).map((t) => t.id));
      const records = readRows(HISTORY_KEY)
        .filter((h) => h.trip_id !== tripId)
        .map((h) => ({ id: h.id as number, trip_id: trips.has(h.trip_id) ? (h.trip_id as number) : null }));
      return { kind: 'ok', records };
    } catch (error) {
      return { kind: 'unknown', error };
    }
  },
  async imageUris() {
    return [];
  },
  async coverPhoto() {
    return null;
  },
  /** 並びは Web の `removeTrip` と同じ（保存の順） */
  async liveTrips() {
    return fillTripColors(readRows(TRIPS_KEY)).filter(isLive).map(toTrip);
  },
  async activateIfNone(trip) {
    const rows = readRows(TRIPS_KEY);
    if (!rows.some((t) => isLive(t) && t.is_active === 1)) {
      writeRows(TRIPS_KEY, rows.map((t) => ({ ...t, is_active: t.id === trip.id && isLive(t) ? 1 : 0 })));
    }
    const row = fillTripColors(readRows(TRIPS_KEY)).find((t) => t.id === trip.id);
    return row ? toTrip(row) : null;
  },
  async moveActive(toId, fromIds) {
    const rows = readRows(TRIPS_KEY);
    const from = new Set<unknown>(fromIds);
    if (!rows.some((t) => from.has(t.id) && t.is_active === 1) || !rows.some((t) => t.id === toId && isLive(t))) return;
    writeRows(TRIPS_KEY, rows.map((t) => (t.id === toId ? { ...t, is_active: 1 } : from.has(t.id) ? { ...t, is_active: 0 } : t)));
  },
};

/** 確認に出す記録の件数（読めなければ投げる） */
export async function readTripRecordCount(_db: SQLiteDatabase | null, tripId: number): Promise<number> {
  return readRows(HISTORY_KEY).filter((h) => h.trip_id === tripId).length;
}

const queue = createTripDeleteQueue();

export function tripDeleteFor(_db: SQLiteDatabase | null) {
  return createTripDelete<TripRow>(
    {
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
      files: null,
      localLanguage: { remove: (tripId) => tripLocalLanguageStore.remove(tripId) },
      tripRegions: { remove: (tripId) => tripRegionsStore.remove(tripId) },
    },
    queue,
  );
}
