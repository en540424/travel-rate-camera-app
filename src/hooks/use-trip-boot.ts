/**
 * Pro+ の画面を直接開いた時（アプリを閉じた状態からのリンク・通知）に、store の使用中の旅行（`activeTrip`）を**読むだけで**決める**薄い**hook
 * （独立検品の指摘 A）。**判断は `lib/proplus/active-trip-boot-core.ts` の純粋関数にあり、ここは道具を渡して状態を持つだけ**：
 * - `bootActiveTrip`：既に store にあれば何もしない・無ければ DB の使用中（`is_active`）の旅行を読んで store へ入れる・読み取りの失敗は握る
 * - **旅行を入れる時だけ、選択中の通貨も組で入れる**（`use-trips.native.ts` の初回の effect と同じ2行・同じ順。単位 G：アプリの不変条件
 *   「使用中の旅行がある時、選択中の通貨はその旅行の通貨」を保つ）。入れない時（既にある・使用中が無い・失敗）は通貨に触れない。`setSelectedCurrency` の呼び出しはこの1か所だけ
 * - 持ち込まない：旅行を選び直す（`useTrips()` の「使用中が無ければ先頭を選ぶ」）・DB への書き込み
 * 呼び出しは `components/proplus/proplus-trip-gate.tsx`（Pro+ の layout の中だけ。公開フラグが偽なら layout が戻すので、ここは動かない）。
 * 構造は `proplus-screens-static.test.mjs` が本文ごと固定する（直す時は、試験の期待値も一緒に直す）。
 */
import { useCallback, useEffect, useState } from 'react';

import { useActiveTripReader } from '@/hooks/use-active-trip-reader';
import { bootActiveTrip, bootStatusOf, initialBootStatus, type TripBootStatus } from '@/lib/proplus/active-trip-boot-core';
import { useSettingsStore } from '@/stores/settings-store';
import { useTripStore } from '@/stores/trip-store';

export function useTripBoot() {
  const { readActiveTrips } = useActiveTripReader();
  const [status, setStatus] = useState<TripBootStatus>(() => initialBootStatus(useTripStore.getState().activeTrip));
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    void bootActiveTrip({
      getStored: () => useTripStore.getState().activeTrip,
      readTrips: readActiveTrips,
      setStored: (trip, currency) => {
        useTripStore.getState().setActiveTrip(trip);
        useSettingsStore.getState().setSelectedCurrency(currency);
      },
    }).then((outcome) => {
      if (alive) setStatus(bootStatusOf(outcome));
    });
    return () => {
      alive = false;
    };
  }, [readActiveTrips, attempt]);

  const retry = useCallback((): void => {
    setStatus('loading');
    setAttempt((n) => n + 1);
  }, []);

  return { status, retry };
}
