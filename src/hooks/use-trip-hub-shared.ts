/**
 * PP-01 旅行ハブの実データの読み取り（U8・設計書 §4-6）の、ネイティブと Web で同じ部分。読み方（`TripHubReaders`）だけを
 * `use-trip-hub.native.ts`（SQLite）と `use-trip-hub.ts`（Web）が渡す。値の決めは `lib/proplus/trip-hub-core.ts`。
 *
 * - **書かない**：旅行を選ばない（`useTrips()` を呼ばない）・Pro+ のデータは今の store を読むだけ（`load` を呼ばない＝読めなかった時の読み直しは画面の `useProPlusData` の持ち物）
 * - 画面に戻るたびに読み直す。同じ旅行は、新しい値が届くまで前の値を出す。結果には旅行の id を付け、前の旅行の値は核が「読み込み中」にする。
 *   画面を離れた後・旅行を切り替えた後に届いた結果は捨てる
 * - 読めない（`failed`）・まだ読めていない（`loading`）を 0 件・0 円にしない。旅行の行・記録の合計・分類別の合計は別々に失敗する。
 *   成功した後の読み直しの失敗も `failed`（前の値を残さない）
 * - 旅行の行と記録の合計は、両方の読み取りが終わってから 1 回で入れる（行だけ新しい通貨・合計は古い、を出さない）
 * - 返す値は、入力が同じなら同じ物（予定の多い旅行で、描画のたびに時刻帯の計算をやり直さない）
 */
import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';

import { SHOW_PRO } from '@/config/feature-flags';
import { isTripReadOnly } from '@/config/limits';
import type { TripCategoryTotals } from '@/db/queries/trip-category-totals';
import { useNow } from '@/hooks/use-now';
import { useProPlusAccess } from '@/hooks/use-proplus';
import { useIsPro } from '@/hooks/use-purchases';
import { useTripReader } from '@/hooks/use-trip-reader';
import type { ProPlusAccess } from '@/lib/proplus/proplus-access-core';
import type { ProPlusStateV2 } from '@/lib/proplus/proplus-v2-core';
import { deviceTimeZone } from '@/lib/proplus/device-services';
import { departureToday, todayInTimeZone, tripTimeZone } from '@/lib/proplus/schedule-nav-core';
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
  /** 旅行ホームと旅のしおりだけ真：契約中の、使用中の旅行で、出発の日が来たかを端末の日付で見る（`departureToday`）。「AI に相談」は、送る本文の「今日」と揃えるため付けない */
  departureByDevice?: boolean;
};

/** `idle`＝聞かれていない・`locked`＝Pro の機能（無料、または `SHOW_PRO` が偽。分析の画面と同じ境目。読まない）・`none`＝旅行が無い・消えた */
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

type Reads = { trip: HubTripLoad; totals: HubTotalsLoad; categories: CategoriesRead | null };

const NO_EVENTS: ProPlusStateV2['events'] = [];

const NOTHING_READ: Reads = { trip: { status: 'loading' }, totals: { status: 'loading' }, categories: null };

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
 * Pro+ の入力（`HubPlusInput`）を作る部分。ハブと、予定の画面の日ごとの流れが使う（記録の合計は読まない）。旅行の行・「今日」・時計は呼ぶ側が渡す。
 * 読むのは、今の Pro+ の store と、終了した旅行の一覧（通知が鳴る権利の時だけ）。返す値は、入力が同じなら同じ物
 */
export function useHubPlusInput(
  { tripId, trip, today, now, skipEndedTrips = false }: Pick<HubPlusInput, 'tripId' | 'trip' | 'today' | 'now'> & { skipEndedTrips?: boolean },
): HubPlusInput {
  const access = useProPlusAccess();
  const data = useProPlusStore((s) => s.data);
  const loadStatus = useProPlusStore((s) => s.loadStatus);
  const deleteIncomplete = useProPlusStore((s) => s.deleteIncomplete);
  const saveUnknown = useProPlusStore((s) => s.saveUnknown);
  const { readAllTrips } = useTripReader();
  const [endedTrips, setEndedTrips] = useState<HubEndedTrips>({ status: 'loading' });
  // 終了した旅行の一覧を使うのは、通知が鳴る権利の時だけ（呼ぶ側が使わないと言う間も読まない）
  const wantsEndedTrips = access === 'full' && !skipEndedTrips;

  useFocusEffect(
    useCallback(() => {
      if (!wantsEndedTrips) return undefined;
      return readWhileFocused(
        readAllTrips,
        (trips) => setEndedTrips(hubEndedTripsOf({ status: 'ready', trips })),
        () => setEndedTrips({ status: 'failed' }),
      );
    }, [readAllTrips, wantsEndedTrips]),
  );

  return useMemo<HubPlusInput>(
    () => ({ access, loadStatus, deleteIncomplete, saveUnknown, state: data, tripId, trip, today, now, endedTrips }),
    [access, loadStatus, deleteIncomplete, saveUnknown, data, tripId, trip, today, now, endedTrips],
  );
}

/**
 * @param tripId ハブに出す旅行。`null`＝旅行が無い（`no_trip`）・`undefined`＝まだ決まらない（`loading`。使用中の旅行が決まるまではこれを渡す）・
 *   正の安全な整数でない値は「その旅行は無い」（`missing`。読まない）。選ぶのは呼ぶ側（経路の引数・使用中の旅行）
 */
export function useTripHubFrom(readers: TripHubReaders, tripId: number | null | undefined, options: TripHubOptions = {}): TripHub {
  const [reads, setReads] = useState<Reads>(NOTHING_READ);
  const access = useProPlusAccess();
  const isPro = useIsPro();
  const activeTrip = useTripStore((s) => s.activeTrip);
  const data = useProPlusStore((s) => s.data);
  const loadStatus = useProPlusStore((s) => s.loadStatus);
  const now = useNow();

  // 形の違う id（NaN・小数・0 以下など）は 0 にする：どの旅行でもないので「旅行が無い」になる。NaN をそのまま依存に持つと、毎回「変わった」になり得る
  const id = tripId == null ? null : Number.isSafeInteger(tripId) && tripId > 0 ? tripId : 0;
  const deleted = useDeletedTripsStore((s) => id !== null && s.ids.has(id));
  const gone = deleted || id === 0;
  const readId = gone ? null : id;
  const wantsCategories = options.categories === true;
  const categoriesUnlocked = SHOW_PRO && isPro;
  const categoriesId = wantsCategories && categoriesUnlocked ? readId : null;

  useFocusEffect(
    useCallback(() => {
      if (readId === null) return undefined;
      return readWhileFocused(
        () => Promise.allSettled([readers.readTrip(readId), readers.readTotals(readId)]),
        ([row, totals]) => setReads((r) => ({
          ...r,
          trip: row.status === 'fulfilled' ? { status: 'ready', tripId: readId, row: row.value } : { status: 'failed', tripId: readId },
          totals: totals.status === 'fulfilled' ? { status: 'ready', tripId: readId, totals: totals.value } : { status: 'failed', tripId: readId },
        })),
        () => setReads((r) => ({ ...r, trip: { status: 'failed', tripId: readId }, totals: { status: 'failed', tripId: readId } })),
      );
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
  // 消した旅行は、読んだ値が残っていても「旅行が無い」
  const trip = useMemo<HubTripLoad>(() => {
    if (tripId === undefined) return { status: 'loading' };
    if (id === null) return { status: 'idle' };
    return gone ? { status: 'ready', tripId: id, row: null } : reads.trip;
  }, [tripId, id, gone, reads.trip]);
  const row = trip.status === 'ready' && trip.tripId === id ? trip.row : undefined;
  const staleConfirmed = useStaleConfirmed(row);

  // 「今日」は 1 回だけ決めて Base と Plus へ渡す。予定の時刻帯を見るのは、Pro+ のデータを見られて、読めている時だけ
  const nowMs = now.getTime();
  const canView = access === 'full' || access === 'read_only';
  const events = canView && loadStatus.status === 'ok' ? data.events : NO_EVENTS;
  // 予定 1 件ごとに時刻帯を調べるので、毎回の描画では求めない（予定の画面 `schedule.tsx` と同じ）。
  // 端末の時刻帯はこの中で読む：引数の無い呼び出しを描画の直下に置くと、React Compiler が最初の 1 回だけの計算にする（端末の時刻帯が変わっても古いまま）
  const tz = useMemo(() => tripTimeZone({ events, tripId: id, nowMs, deviceTz: deviceTimeZone() }), [events, id, nowMs]);
  const date = todayInTimeZone(nowMs, tz);
  const homeStart = options.departureByDevice === true && access === 'full' && row != null && row.archived_at === null && row.id === activeTrip?.id ? row.started_at : null;
  const today = useMemo(() => departureToday({ date, tz }, homeStart, nowMs, deviceTimeZone()), [date, tz, homeStart, nowMs]);

  const recordingTripId = activeTrip != null && activeTrip.archived_at == null ? activeTrip.id : null;
  const activeTripId = activeTrip?.id ?? null;
  const recordable = !isTripReadOnly(isPro, id, recordingTripId);
  const base = useMemo(
    () => buildTripHubBase({ tripId: id, trip, totals: reads.totals, activeTripId, recordable, today: today.date, now, staleConfirmed }),
    [id, trip, reads.totals, activeTripId, recordable, today, now, staleConfirmed],
  );
  const plusInput = useHubPlusInput({ tripId: id, trip, today, now });
  const plus = useMemo(() => buildTripHubPlus(plusInput), [plusInput]);
  const dayDigest = useCallback((day: string) => buildDayDigest({ ...plusInput, date: day }), [plusInput]);

  const categories = useMemo<HubCategories>(() => {
    if (!wantsCategories) return { state: 'idle' };
    if (!categoriesUnlocked) return { state: 'locked' };
    if (tripId === undefined) return { state: 'loading' };
    if (id === null || gone) return { state: 'none' };
    const read = reads.categories;
    if (read === null || read.tripId !== id) return { state: 'loading' };
    if (read.status === 'failed') return { state: 'failed' };
    return read.value === null ? { state: 'none' } : { state: 'ready', value: read.value };
  }, [wantsCategories, categoriesUnlocked, tripId, id, gone, reads.categories]);

  return useMemo(() => ({ base, plus, categories, access, dayDigest }), [base, plus, categories, access, dayDigest]);
}
