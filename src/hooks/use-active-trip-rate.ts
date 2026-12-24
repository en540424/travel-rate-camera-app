// 旅行の「今使うレート」を画面が読む所（PX-05／GX-14・設計 `design/world-data-architecture-2026-12.md` :509・:608）。
// 「古いことを承知で使う」の印（旅行ごと・確かめた時の取得日時だけに効く・メモリだけ）をここで渡すので、画面ごとに条件を書き写さない。
// 通信しないので、プランにも為替の出所の有無にも依らない（手動・国内の旅行は印を使わないので、値は変わらない）。
// `useResolvedTripRate` は store を読まない決まり（W-09 の条件①）なので、読んで渡すのはこのファイル。
import { useResolvedTripRate } from '@/hooks/use-resolved-trip-rate';
import type { ResolvedTripRate, TripRateInput } from '@/lib/fx/trip-rate-core';
import { isStaleConfirmed, useFxStore, useStaleConfirmed } from '@/stores/fx-store';

export function useActiveTripRate(
  trip: (TripRateInput & { auto_rate_fetched_at?: string | null }) | null | undefined,
): ResolvedTripRate | null {
  return useResolvedTripRate(trip, useStaleConfirmed(trip));
}

/** 旅行の一覧・切り替えシート：旅行ごとに、確かめた印が効くかを返す関数 */
export function useStaleOk(): (trip: { id: number; auto_rate_fetched_at?: string | null }) => boolean {
  const confirmed = useFxStore((s) => s.staleConfirmed);
  return (trip) => isStaleConfirmed(confirmed, trip.id, trip.auto_rate_fetched_at);
}
