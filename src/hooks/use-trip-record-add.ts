import { useSQLiteContext } from 'expo-sqlite';
import type { SQLiteDatabase } from 'expo-sqlite';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { canSaveEntry } from '@/config/limits';
import { saveHistoryEntryToTrip, type HistorySaveToTripInput, type HistorySaveTrip } from '@/db/queries/history-save-flow';
import { getTripById } from '@/db/queries/trips';
import { HISTORY_SAVE_MARK } from '@/hooks/history-save-mark';
import { useIsPro } from '@/hooks/use-purchases';
import { useResolvedTripRate } from '@/hooks/use-resolved-trip-rate';
import { parseRouteTripId, routeTripToRead } from '@/lib/proplus/opened-trip-core';
import { toDateKey } from '@/utils/history-date-core';
import {
  defaultRecordDate,
  evaluateAddForm,
  outcomeOfSaveError,
  outcomeOfSaveResult,
  planAddRate,
  recordDateRange,
  reloadQuietly,
  resolveAddGate,
  resolveAddLoad,
  type AddFormEvaluation,
  type AddFormFields,
  type AddOutcome,
  type TripLoadResult,
} from '@/utils/trip-record-add-core';

/** 保存の呼び出しが使う物（試験が差し替える）。`mark` は保存の直列化の印、`reload` は書き込み成功後の再読み込み、`warn` は値を出さない1行の記録 */
export interface AddSubmitDeps {
  db: SQLiteDatabase;
  isPro: boolean;
  mark: { current: boolean };
  reload: () => Promise<void>;
  warn: (message: string) => void;
}

/**
 * 記録を、引数で明示した旅行へ1件保存する。**`saveHistoryEntryToTrip` を呼ぶのはこの1か所だけ**（`b6-trip-record-add.test.mjs` が数える）。
 * 使用中の旅行・store・旅行の行へは書かない（依存に無い）。書き込み成功後の再読み込みの失敗は握る（`reloadQuietly`）：投げると「記録は入っているのに保存失敗」の扱いになり、
 * 利用者がもう一度保存して二重に入る。保存の断り・失敗は結果の値にする（`outcomeOfSaveResult`・`outcomeOfSaveError`）。判断は核（`utils/trip-record-add-core.ts`）にあり、ここは結ぶだけ。
 */
export async function submitAddRecord(deps: AddSubmitDeps, trip: HistorySaveTrip, input: HistorySaveToTripInput): Promise<AddOutcome> {
  try {
    const result = await saveHistoryEntryToTrip(
      {
        db: deps.db,
        isPro: deps.isPro,
        canSave: (count) => canSaveEntry(deps.isPro, count),
        saving: deps.mark,
        reloadAfterWrite: () => reloadQuietly(deps.reload, deps.warn),
      },
      trip,
      input,
    );
    return outcomeOfSaveResult(result);
  } catch (error) {
    return outcomeOfSaveError(error);
  }
}

function warnLine(message: string): void {
  console.warn(message);
}

/**
 * 「記録の追加」の画面の hook（H-X25 5-B・B6）。経路の引数 `tripId`（`useLocalSearchParams` の生の値）で開く旅行の行を**読むだけ**で、使用中の旅行へ落とさない
 * （引数が無い・形が違う・行が無い・読めないは、門〈`resolveAddGate`〉が「見つかりません」にする）。
 * 書くのは `submitAddRecord` の記録の1行だけ。**旅行の行・store の使用中の旅行・為替・設定へは書かない**（`useTrips`・`use-fx*`・`setTripAutoRate`・`confirmTripAutoRate`・`editTrip`・`setActiveTrip`・`restoreTrip` を使わない）。
 * 使うレート `resolved` は描画ごとに1つ（`useResolvedTripRate`）で、表示・欄の検査・保存の値がその同じ値から出る（INV-12）。判断は核。ここは React と結ぶだけ。
 */
export function useTripRecordAdd(rawTripId: unknown) {
  const db = useSQLiteContext();
  const isPro = useIsPro();
  const route = useMemo(() => parseRouteTripId(rawTripId), [rawTripId]);
  const id = routeTripToRead(route);
  const [result, setResult] = useState<TripLoadResult | null>(null);
  const [saving, setSaving] = useState(false);
  // 保存できた後の2回目を受け付けない（画面を閉じるまでの間の連打）
  const doneRef = useRef(false);
  // 端末の今日（開いた時に1回。記録日の範囲の上の端・既定の日に使う）
  const [todayKey] = useState(() => toDateKey(new Date()));

  useEffect(() => {
    if (id === null) return undefined;
    let alive = true;
    getTripById(db, id)
      .then((row) => alive && setResult({ id, status: 'ready', trip: row }))
      .catch(() => alive && setResult({ id, status: 'failed', trip: null }));
    return () => {
      alive = false;
    };
  }, [db, id]);

  /** 書き込み成功後の再読み込み（旅行の行を読み直すだけ。失敗は `reloadQuietly` が握る） */
  const reload = useCallback(async () => {
    if (id === null) return;
    const row = await getTripById(db, id);
    setResult({ id, status: 'ready', trip: row });
  }, [db, id]);

  const gate = resolveAddGate({ route, load: resolveAddLoad({ id, result }), isPro });
  const trip = gate.kind === 'ready' ? gate.trip : null;
  const resolved = useResolvedTripRate(trip);
  const plan = useMemo(() => (trip !== null && resolved !== null ? planAddRate(trip, resolved) : null), [trip, resolved]);
  const range = useMemo(() => recordDateRange(trip ?? {}, todayKey), [trip, todayKey]);
  const defaultDate = trip !== null ? defaultRecordDate(trip, todayKey) : null;

  const evaluate = useCallback(
    (fields: AddFormFields): AddFormEvaluation | null => (trip !== null && plan !== null ? evaluateAddForm({ trip, plan, range, fields }) : null),
    [trip, plan, range],
  );

  const save = useCallback(
    async (input: HistorySaveToTripInput): Promise<AddOutcome> => {
      if (trip === null || doneRef.current) return { kind: 'busy' };
      setSaving(true);
      try {
        const outcome = await submitAddRecord(
          { db, isPro, mark: HISTORY_SAVE_MARK, reload, warn: warnLine },
          { id: trip.id, target_currency: trip.target_currency },
          input,
        );
        if (outcome.kind === 'saved') doneRef.current = true;
        return outcome;
      } finally {
        setSaving(false);
      }
    },
    [db, isPro, trip, reload],
  );

  return { gate, trip, plan, range, defaultDate, evaluate, save, saving };
}
