/**
 * HX-1-GUARD: merge の時に外す（このファイルと、`schema.ts` の `allowV8`・`db-provider.native.tsx` の呼び出し・
 * `schema-migration-v8-guard.test.mjs` を、`feat/i18n-multicurrency` へ入れる時に外す。設計書 §8-3 の最後の項）。
 *
 * v8 の branch の間だけ、SQLite を v8（列11個。戻せない）へ進めてよいのは**開発専用アプリ**（Bundle ID `com.estep.travelratecamera.dev`）
 * だけにする。正式の Bundle ID の実データの上で、HX-1（Human の列の確認）の前に v8 の移行が走るのを防ぐ。
 *
 * **鍵は2つ**（両方が合う時だけ開く）：
 *  - 鍵①（開発サーバー側の値）：`Constants.expoConfig?.extra?.appVariant === 'dev-isolated'`。開発用クライアントでは**開発サーバーが返す
 *    manifest の値**になる（`expo-constants` の `Constants.ts`：expo-updates → 開発用ランチャー → 埋め込みの設定 の順）。
 *  - 鍵②（Build に埋め込まれた値）：ネイティブの module `ExponentConstants` の `manifest`（Build の時に Xcode の phase が `app.config.js` から作った
 *    `EXConstants.bundle/app.config`。開発サーバーの値で上書きされない）の `ios.bundleIdentifier === 'com.estep.travelratecamera.dev'`。
 *    守りたい物は「どのアプリのデータ置き場か」＝ Bundle ID なので、`extra.appVariant` ではなく Bundle ID を見る（`extra.appVariant` を入れる前に
 *    作った開発専用の Build でも開く）。読み方は `dev-plan-override-core.ts` の `embeddedIosBundleId`（iOS はオブジェクト・JSON の文字列も受ける）。
 *  正式の Bundle ID の開発用クライアントを `start:dev-isolated` の開発サーバーにつないでも、埋め込みの Bundle ID が正式なので閉じる。
 * **読めない・形が違う・例外・JSON が解析できない時は全部「閉じる」**（fail closed）。判定は完全一致だけ
 * （未設定・`undefined`・`null`・空文字・正式の Bundle ID・大文字違い・前後の空白・文字列でない値は全部 false）。
 * react-native・expo・`expo-constants` を import しない（node のテストから読む）。値を読むのは呼び出し側（`db-provider.native.tsx`）。
 */
import { embeddedIosBundleId } from '@/lib/dev-plan-override-core';

/** 鍵①：開発サーバー側の `extra.appVariant` が取るべき値（`app.config.js` の `VARIANTS` のキー） */
export const V8_ALLOWED_APP_VARIANT = 'dev-isolated';

/** 鍵②：埋め込みの `ios.bundleIdentifier` が取るべき値（`app.config.js` の `VARIANTS['dev-isolated'].bundleIdentifier` と同じ。テストで突き合わせる） */
export const V8_ALLOWED_BUNDLE_ID = 'com.estep.travelratecamera.dev';

/** 2つの鍵が両方合う時だけ true。片方だけ・どちらも違う・読めない（undefined・null）は false */
export function isV8Allowed(serverVariant: unknown, embeddedBundleId: unknown): boolean {
  return serverVariant === V8_ALLOWED_APP_VARIANT && embeddedBundleId === V8_ALLOWED_BUNDLE_ID;
}

/**
 * 2つの鍵の判定が食い違う（＝つなぐ先を間違えている可能性）か。どちらも合う・どちらも合わない（読めない含む）なら false。
 * 開発の時だけの警告（呼び出し側が `__DEV__` の時に1回出す）に使う。守りの開閉には使わない（開閉は `isV8Allowed`）。
 */
export function isV8VariantMismatch(serverVariant: unknown, embeddedBundleId: unknown): boolean {
  return (serverVariant === V8_ALLOWED_APP_VARIANT) !== (embeddedBundleId === V8_ALLOWED_BUNDLE_ID);
}

/**
 * ネイティブの module（`requireOptionalNativeModule('ExponentConstants')` の結果）から、Build に埋め込まれた
 * iOS の Bundle ID を取り出す。module が無い（null・undefined）・`manifest` が無い・オブジェクトでも JSON の文字列でもない・
 * JSON が解析できない・`ios` が無い・iOS 以外・読む途中で例外、の全部で `null`（＝閉じる）。値そのものは検査せず、そのまま返す
 * （合っているかの判定は `isV8Allowed`）。
 */
export function readEmbeddedBundleId(nativeModule: unknown, platform: unknown): string | null {
  try {
    if (typeof nativeModule !== 'object' || nativeModule === null || typeof platform !== 'string') return null;
    return embeddedIosBundleId((nativeModule as { manifest?: unknown }).manifest, platform);
  } catch {
    return null;
  }
}
