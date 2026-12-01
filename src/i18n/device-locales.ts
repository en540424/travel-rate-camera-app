/**
 * Web（と Node のテスト）用：端末の言語の一覧は `index.ts` が `navigator` から読むので、ここは空を返す（GX-02）。
 * iOS・Android は `device-locales.native.ts`（`expo-localization` の `getLocales()`）。
 */
export function nativePreferredTags(): string[] {
  return [];
}
