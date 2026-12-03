/**
 * 旅行の削除・データの全削除の後に、「現地の言語」の選択の行を消す（GX-09 U8）。**今の削除の処理が成功した後に呼ぶだけ**
 * （待たない・結果を見ない・失敗しても今の処理を失敗にしない）。多言語のフラグが偽・legacy（表示 ja × 今の7通貨）では何もしない
 * （今の利用者は入れ物に一切触れない）。判断は core の `localLanguageForgetAllowed`。
 */
import { DEV_MULTILINGUAL_PREVIEW, SHOW_MULTILINGUAL_UI } from '@/config/feature-flags';
import type { CurrencyCode } from '@/constants/currencies';
import type { AppLanguage } from '@/i18n/i18n-core';
import { tripLocalLanguageStore } from '@/lib/trip-local-language-preferences';
import { localLanguageFeatureActive, localLanguageForgetAllowed } from '@/lib/trip-local-language-core';

/** 多言語のフラグ（`SHOW_MULTILINGUAL_UI || DEV_MULTILINGUAL_PREVIEW`）。画面・hook が同じ値を使う */
export const LOCAL_LANGUAGE_ACTIVE = localLanguageFeatureActive({ showMultilingualUi: SHOW_MULTILINGUAL_UI, devPreview: DEV_MULTILINGUAL_PREVIEW });

/** その旅行の行を消す（旅行の削除の後）。`local` はその旅行の現地通貨 */
export function forgetTripLocalLanguage(tripId: number, local: CurrencyCode | null, display: AppLanguage): void {
  if (!localLanguageForgetAllowed({ active: LOCAL_LANGUAGE_ACTIVE, display, local })) return;
  void tripLocalLanguageStore.forget(tripId);
}

/** データの全削除の後：旅行がある時はその旅行の行・旅行が無い時（全部の記録を消した時）は全部の行 */
export function forgetLocalLanguageAfterClear(tripId: number | null, local: CurrencyCode | null, display: AppLanguage): void {
  if (tripId == null) forgetAllLocalLanguages(display);
  else forgetTripLocalLanguage(tripId, local, display);
}

/** 全部の行を消す（データの全削除の後・旅行が無い時）。`local` は今の旅行があれば null 以外 */
export function forgetAllLocalLanguages(display: AppLanguage): void {
  if (!localLanguageForgetAllowed({ active: LOCAL_LANGUAGE_ACTIVE, display, local: null })) return;
  void tripLocalLanguageStore.forgetAll();
}
