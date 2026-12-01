/**
 * レートの表示（`formatRate`・`formatTripRate`・`formatShortRate`・`formatManualRate`）に渡す文言（GX-08）。
 * 表示言語の辞書から作る。ja の値は `format.ts` の省略時の文言と同じ（「変換なし」「レート未設定」）。
 */
import { useMemo } from 'react';

import { useT } from '@/i18n';
import type { RateLabels } from '@/utils/format';

export function useRateLabels(): RateLabels {
  const t = useT();
  return useMemo(() => ({ noConversion: t('home.noConversion'), rateUnset: t('converter.rateUnset') }), [t]);
}
