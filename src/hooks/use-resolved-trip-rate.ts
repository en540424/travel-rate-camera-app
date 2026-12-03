// 使うレートを画面の描画で1回だけ決める（W-07・設計書 §4-2-3「`now` と保存の関係」・INV-12）。
//
// 画面は描画ごとに `resolveTripRate` を1回呼んで `resolved` を作り、換算の表示・保存できるかの判定・保存の全部にその同じ値を使う。
// 保存の関数（`utils/save-values-core.ts`）と `addEntry` は `resolved` を受け取るだけで、`resolveTripRate` を呼び直さず `now` も取り直さない。
// `now` は自動の旅行の時だけ1分ごとに進める（手動・国内の旅行の画面は今までどおり、時計で描画し直さない）。
// `staleConfirmed`（7日超の値を使うと利用者が確かめたか）は為替の store（W-09）ができるまで false（確かめた旅行は無い）。
import { useEffect, useMemo, useState } from 'react';

import { resolveTripRate, type ResolvedTripRate, type TripRateInput } from '@/lib/fx/trip-rate-core';

/** 自動の旅行の古さの境目（36時間・7日・14日）を、画面を開いたままでも越えられるようにする間隔 */
const CLOCK_MS = 60_000;

/** 今の時刻（描画の中で `Date` を直接作らないための入口） */
function currentTime(): Date {
  return new Date();
}

/**
 * 使用中の1つの旅行の `resolved`。旅行が無ければ null。
 * 返す値は旅行の行・時計の目盛り・`staleConfirmed` が変わった時だけ作り直す（同じ描画の中では同じ値）。
 */
export function useResolvedTripRate(trip: TripRateInput | null | undefined, staleConfirmed: boolean = false): ResolvedTripRate | null {
  const auto = trip?.rate_mode === 'auto';
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!auto) return undefined;
    const id = setInterval(() => setTick((n) => n + 1), CLOCK_MS);
    return () => clearInterval(id);
  }, [auto]);
  return useMemo(
    () => (trip == null ? null : resolveTripRate(trip, currentTime(), staleConfirmed)),
    // `tick` は時計の目盛り（値としては使わず、自動の旅行の時だけ作り直すために依存に入れる）
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [trip, tick, staleConfirmed],
  );
}

/**
 * 旅行の一覧（旅行の一覧・切り替えシート）で、旅行ごとに `resolveTripRate` を呼ぶための `now`。
 * 一覧の中に自動の旅行がある間だけ1分ごとに進める。
 */
export function useRateNow(anyAuto: boolean): Date {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!anyAuto) return undefined;
    const id = setInterval(() => setTick((n) => n + 1), CLOCK_MS);
    return () => clearInterval(id);
  }, [anyAuto]);
  return useMemo(
    () => currentTime(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tick, anyAuto],
  );
}
