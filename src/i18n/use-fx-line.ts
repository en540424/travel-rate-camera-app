/**
 * 為替の文（`FxText`）を、表示言語の文字列にする関数を返す hook（W-10c）。小数点は端末のもの・日時（`{time}`）は端末の時刻の書き方（`formatInstantText`）。
 * 3つの画面（`rate-setup.tsx`・`fx-settings.tsx`・`fx-consent.tsx`）が同じ書き方で文を出すために、1か所にまとめる。
 */
import { useCallback } from 'react';

import { useAppLanguage, useT } from '@/i18n';
import { deviceDecimalSeparator } from '@/i18n/device-number-format';
import { fxTextToString } from '@/i18n/fx-text';
import { REGION_FORMAT } from '@/i18n/region-format';
import type { FxText } from '@/lib/fx/fx-trip-screen-core';
import { deviceOffsetMinutesAt } from '@/utils/history-date-core';
import { formatInstantText } from '@/utils/instant-text-core';

export function useFxLine(): (text: FxText) => string {
  const t = useT();
  const language = useAppLanguage();
  return useCallback(
    (text: FxText) =>
      fxTextToString(t, text, deviceDecimalSeparator(), (iso) =>
        formatInstantText(iso, { now: new Date(), t, clock: REGION_FORMAT.clock, language, offsetAt: deviceOffsetMinutesAt }),
      ),
    [t, language],
  );
}
