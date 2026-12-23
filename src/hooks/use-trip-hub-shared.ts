/**
 * PP-01 旅行ハブの実データの読み取り（U8・設計書 §4-6）の、ネイティブと Web で同じ部分。読み方（`TripHubReaders`）だけを
 * `use-trip-hub.native.ts`（SQLite）と `use-trip-hub.ts`（Web）が渡す。値の決めは `lib/proplus/trip-hub-core.ts`。
 *
 * - **書かない**：旅行を選ばない（`useTrips()` を呼ばない）・Pro+ のデータは今の store を読むだけ（`load` を呼ばない＝読めなかった時の読み直しは画面の `useProPlusData` の持ち物）
 * - 画面に戻るたびに読み直す。同じ旅行は、新しい値が届くまで前の値を出す。結果には旅行の id を付け、前の旅行の値は核が「読み込み中」にする。
 *   画面を離れた後・旅行を切り替えた後に届いた結果は捨てる
 * - 読めない（`failed`）・まだ読めていない（`loading`）を 0 件・0 円にしない。旅行の行・記録の合計・分類別の合計は別々に失敗する
 */
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { SHOW_PRO } from '@/config/feature-flags';
import { isTripReadOnly } from '@/config/limits';
import type { TripCategoryTotals } from '@/db/queries/trip-category-totals';
import { useNow } from '@/hooks/use-now';
import { useProPlusAccess } from '@/hooks/use-proplus';
import { useIsPro } from '@/hooks/use-purchases';
import { useTripReader } from '@/hooks/use-trip-reader';
import type { ProPlusAccess } from '@/lib/proplus/proplus-access-core';
import { deviceTimeZone } from '@/lib/proplus/device-services';
import { todayInTimeZone, tripTimeZone } from '@/lib/proplus/schedule-nav-core';
import {
  buildDayDigest, buildTripHubBase, buildTripHubPlus, hubEndedTripsOf,
  type DayDigestResult, type HubEndedTrips, type HubPlusInput, type HubTotalsLoad, type HubTripLoad, type HubTripRow,
  type TripHubBase, type TripHubPlus,
} from '@/lib/proplus/trip-hub-core';
import { useDeletedTripsStore } from '@/stores/deleted-trips-store';
import { useStaleConfirmed } from '@/stores/fx-store';
import { useProPlusStore } from '@/stores/proplus-store';
import { useTripStore } from '@/stores/trip-store';
import type { BudgetTotals } from '@/utils/budget-core';

/** 読み方。どれも読むだけ。読めなければ投げる（空や 0 を返さない）。旅行の行が無ければ null */
export type TripHubReaders = {
  readTrip: (tripId: number) => Promise<HubTripRow | null>;
  readTotals: (tripId: number) => Promise<BudgetTotals>;
  readCategoryTotals: (tripId: number) => Promise<TripCategoryTotals | null>;
};

export type TripHubOptions = {
  /** 分類別の合計を聞かれているか（聞かれた時だけ読む） */
  categories?: boolean;
};

/** `idle`＝聞かれていない・`locked`＝Pro の機能（分析の画面と同じ境目。読まない）・`none`＝旅行が無い・消えた */
export type HubCategories =
  | { state: 'idle' } | { state: 'locked' } | { state: 'none' } | { state: 'loading' } | { state: 'failed' }
  | { state: 'ready'; value: TripCategoryTotals };

export type TripHub = {
  base: TripHubBase;
  plus: TripHubPlus;
  categories: HubCategories;
  access: ProPlusAccess;
  /** ある日の要約（「明日」は `nextLocalDate(plus.today.date)`）。`plus` と同じ入力・同じ「今日」の時刻帯 */
  dayDigest: (date: string) => DayDigestResult;
};

type CategoriesRead = { tripId: number; status: 'ready'; value: TripCategoryTotals | null } | { tripId: number; status: 'failed' };

type Reads = { trip: HubTripLoad; totals: HubTotalsLoad; categories: CategoriesRead | null; endedTrips: HubEndedTrips };

const NOTHING_READ: Reads = { trip: { status: 'loading' }, totals: { status: 'loading' }, categories: null, endedTrips: { status: 'loading' } };

/** 画面にいる間の 1 回の読み取り。離れた後・入力が変わった後の結果は捨てる */
function readWhileFocused<T>(read: () => Promise<T>, done: (value: T) => void, failed: () => void): () => void {
  let alive = true;
  read().then(
    (value) => { if (alive) done(value); },
    () => { if (alive) failed(); },
  );
  return () => { alive = false; };
}

/**
 * @param tripId ハブに出す旅行。`null`＝旅行が無い（`no_trip`）・`undefined`＝まだ決まらない（`loading`）。選ぶのは呼ぶ側（経路の引数・使用中の旅行）
 */
export function useTripHubFrom(readers: TripHubReaders, tripId: number | null | undefined, options: TripHubOptions = {}): TripHub {
  const [reads, setReads] = useState<Reads>(NOTHING_READ);
  const access = useProPlusAccess();
  const isPro = useIsPro();
  const activeTrip = useTripStore((s) => s.activeTrip);
  const data = useProPlusStore((s) => s.data);
  const loadStatus = useProPlusStore((s) => s.loadStatus);
  const deleteIncomplete = useProPlusStore((s) => s.deleteIncomplete);
  const saveUnknown = useProPlusStore((s) => s.saveUnknown);
  const deleted = useDeletedTripsStore((s) => tripId != null && s.ids.has(tripId));
  const { readAllTrips } = useTripReader();
  const now = useNow();

  const id = tripId ?? null;
  const readId = deleted ? null : id;
  const wantsCategories = options.categories === true;
  const categoriesUnlocked = SHOW_PRO && isPro;
  const categoriesId = wantsCategories && categoriesUnlocked ? readId : null;
  // 終了した旅行の一覧を使うのは、通知が鳴る権利の時だけ
  const wantsEndedTrips = access === 'full';

  useFocusEffect(
    useCallback(() => {
      if (readId === null) return undefined;
      const stopTrip = readWhileFocused(
        () => readers.readTrip(readId),
        (row) => setReads((r) => ({ ...r, trip: { status: 'ready', tripId: readId, row } })),
        () => setReads((r) => ({ ...r, trip: { status: 'failed', tripId: readId } })),
      );
      const stopTotals = readWhileFocused(
        () => readers.readTotals(readId),
        (totals) => setReads((r) => ({ ...r, totals: { status: 'ready', tripId: readId, totals } })),
        () => setReads((r) => ({ ...r, totals: { status: 'failed', tripId: readId } })),
      );
      return () => { stopTrip(); stopTotals(); };
    }, [readers, readId]),
  );
  useFocusEffect(
    useCallback(() => {
      if (categoriesId === null) return undefined;
      return readWhileFocused(
        () => readers.readCategoryTotals(categoriesId),
        (value) => setReads((r) => ({ ...r, categories: { tripId: categoriesId, status: 'ready', value } })),
        () => setReads((r) => ({ ...r, categories: { tripId: categoriesId, status: 'failed' } })),
      );
    }, [readers, categoriesId]),
  );
  useFocusEffect(
    useCallback(() => {
      if (!wantsEndedTrips) return undefined;
      return readWhileFocused(
        readAllTrips,
        (trips) => setReads((r) => ({ ...r, endedTrips: hubEndedTripsOf({ status: 'ready', trips }) })),
        () => setReads((r) => ({ ...r, endedTrips: { status: 'failed' } })),
      );
    }, [readAllTrips, wantsEndedTrips]),
  );

  // 消した旅行は、読んだ値が残っていても「旅行が無い」
  const trip: HubTripLoad = tripId === undefined ? { status: 'loading' }
    : id === null ? { status: 'idle' }
      : deleted ? { status: 'ready', tripId: id, row: null }
        : reads.trip;
  const row = trip.status === 'ready' && trip.tripId === id ? trip.row : undefined;
  const staleConfirmed = useStaleConfirmed(row);

  // 「今日」は 1 回だけ決めて Base と Plus へ渡す。予定の時刻帯を見るのは、Pro+ のデータを見られて、読めている時だけ
  const nowMs = now.getTime();
  const canView = access === 'full' || access === 'read_only';
  const tz = tripTimeZone({ events: canView && loadStatus.status === 'ok' ? data.events : [], tripId: id, nowMs, deviceTz: deviceTimeZone() });
  const today = { date: todayInTimeZone(nowMs, tz), tz };

  const recordingTripId = activeTrip != null && activeTrip.archived_at == null ? activeTrip.id : null;
  const base = buildTripHubBase({
    tripId: id, trip, totals: reads.totals, activeTripId: activeTrip?.id ?? null,
    recordable: !isTripReadOnly(isPro, id, recordingTripId), today: today.date, now, staleConfirmed,
  });
  const plusInput: HubPlusInput = {
    access, loadStatus, deleteIncomplete, saveUnknown, state: data, tripId: id, trip, today, now, endedTrips: reads.endedTrips,
  };

  const categoriesOf = (): HubCategories => {
    if (!wantsCategories) return { state: 'idle' };
    if (!categoriesUnlocked) return { state: 'locked' };
    if (tripId === undefined) return { state: 'loading' };
    if (id === null || deleted) return { state: 'none' };
    const read = reads.categories;
    if (read === null || read.tripId !== id) return { state: 'loading' };
    if (read.status === 'failed') return { state: 'failed' };
    return read.value === null ? { state: 'none' } : { state: 'ready', value: read.value };
  };

  return {
    base,
    plus: buildTripHubPlus(plusInput),
    categories: categoriesOf(),
    access,
    dayDigest: (date) => buildDayDigest({ ...plusInput, date }),
  };
}
