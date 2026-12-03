/**
 * 旅行の一覧・切り替えシートの短いレートの行（W-07・設計書 §4-2-3「自動の値の表示」）。
 * 旅行の行ごとに `resolveTripRate` で「今使うレート」を決め（`manual_rate` を直接読まない：自動の旅行が「未設定」に見える）、
 * 自動の値の時だけ `formatShortRate` に `source: 'auto'` を渡す。手動・国内の旅行の文字列は今の `formatShortRate(manual_rate, …)` と同じ。
 * 国内の判定（「国内」の表示）は呼ぶ側。
 */
import type { CurrencyCode } from '@/constants/currencies';
import { resolveTripRate, type TripRateInput } from '@/lib/fx/trip-rate-core';
import { formatShortRate, type RateLabels } from '@/utils/format';
import { normalizeHomeCurrency } from '@/utils/home-currency-core';
import { rateFormatSource } from '@/utils/rate-source-core';

export function tripShortRateText(
  trip: TripRateInput & { base_currency: CurrencyCode },
  now: Date,
  labels?: RateLabels,
  staleConfirmed: boolean = false,
): string {
  const resolved = resolveTripRate(trip, now, staleConfirmed);
  return formatShortRate(resolved.rate, trip.base_currency, normalizeHomeCurrency(trip.target_currency), labels, rateFormatSource(resolved));
}
