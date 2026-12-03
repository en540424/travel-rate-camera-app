/**
 * 画面の「使うレート」を作る時の判断（W-07 検品の中-1・設計書 §4-2-3「`now` と保存の関係」・INV-12）。
 * `hooks/use-resolved-trip-rate.ts` は React の状態・副作用・メモ化をこれらの関数と結ぶだけにして、判断は純粋関数に置く
 * （実行で確かめる試験は `trip-rate-clock-w07.test.mjs`）。react-native・expo・react を import しない。
 *
 * - `needsRateClock`：その旅行の画面は時計（古さの境目 36時間・7日・14日）で描画し直す必要があるか。**`rate_mode` が `'auto'` の時だけ**
 *   （手動・国内・NULL・`'AUTO'` など知らない値は今までどおり時計で描画し直さない。`resolveTripRate` の `rateModeOf` と同じ読み方）
 * - `resolveForRender`：描画で `resolved` を作る入力。旅行が無ければ null。**保存の関数はこの結果を受け取るだけ**（INV-12）
 */
import { resolveTripRate, type ResolvedTripRate, type TripRateInput } from '@/lib/fx/trip-rate-core';

/** 自動の旅行の古さの境目（36時間・7日・14日）を、画面を開いたままでも越えられるようにする間隔（ミリ秒） */
export const RATE_CLOCK_MS = 60_000;

/** この旅行の画面は、時計で描画し直す必要があるか（自動の旅行だけ） */
export function needsRateClock(trip: { rate_mode?: unknown } | null | undefined): boolean {
  return trip != null && trip.rate_mode === 'auto';
}

/** 描画で `resolved` を作る。旅行が無ければ null */
export function resolveForRender(
  trip: TripRateInput | null | undefined,
  now: Date,
  staleConfirmed: boolean,
): ResolvedTripRate | null {
  return trip == null ? null : resolveTripRate(trip, now, staleConfirmed);
}
