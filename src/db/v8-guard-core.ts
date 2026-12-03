/**
 * HX-1-GUARD: merge の時に外す（このファイルと、`schema.ts` の `allowV8`・`db-provider.native.tsx` の呼び出し・
 * `schema-migration-v8-guard.test.mjs` を、`feat/i18n-multicurrency` へ入れる時に外す。設計書 §8-3 の最後の項）。
 *
 * v8 の branch の間だけ、SQLite を v8（列11個。戻せない）へ進めてよいのは**開発専用アプリ**（`extra.appVariant === 'dev-isolated'`・
 * Bundle ID `com.estep.travelratecamera.dev`）だけにする。正式の Bundle ID の実データの上で、HX-1（Human の列の確認）の前に
 * v8 の移行が走るのを防ぐ。判定は完全一致だけ（未設定・`undefined`・`null`・空文字・'production'・大文字違い・前後の空白は全部 false）。
 * react-native・expo・`expo-constants` を import しない（node のテストから読む）。`Constants` を読むのは呼び出し側（`db-provider.native.tsx`）。
 */
export const V8_ALLOWED_APP_VARIANT = 'dev-isolated';

export function isV8Allowed(appVariant: unknown): boolean {
  return appVariant === V8_ALLOWED_APP_VARIANT;
}
