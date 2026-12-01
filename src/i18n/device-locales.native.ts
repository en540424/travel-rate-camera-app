/**
 * iOS・Android の端末の言語の一覧（GX-02・2026-12-01）。`expo-localization` の `getLocales()` を使う。
 * iOS ではアプリ別の言語（設定 → 旅レートカメラ → 言語）が先頭に来る。言語のメニューは development のプロファイルだけ（`app.config.js` の `supportedLocales`）。
 * 読めない時は空の配列（呼ぶ側が `Intl` の既定のロケールへ戻す）。多言語が無効な間は呼ばれない（`index.ts` の `deviceTags`）。
 */
import { getLocales } from 'expo-localization';

import { preferredTagsFromLocales } from './device-locale-core';

export function nativePreferredTags(): string[] {
  try {
    return preferredTagsFromLocales(getLocales());
  } catch {
    return [];
  }
}
