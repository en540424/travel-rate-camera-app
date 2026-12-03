/**
 * HX-1-GUARD: merge の時に外す（このファイルと、`schema.ts` の `allowV8`・`db-provider.native.tsx` の呼び出し・
 * `schema-migration-v8-guard.test.mjs` を、`feat/i18n-multicurrency` へ入れる時に外す。設計書 §8-3 の最後の項）。
 *
 * v8 の branch の間だけ、SQLite を v8（列11個。戻せない）へ進めてよいのは**開発専用アプリ**（`extra.appVariant === 'dev-isolated'`・
 * Bundle ID `com.estep.travelratecamera.dev`）だけにする。正式の Bundle ID の実データの上で、HX-1（Human の列の確認）の前に
 * v8 の移行が走るのを防ぐ。
 *
 * **鍵は2つ**（両方が `'dev-isolated'` の時だけ開く）：
 *  - 開発サーバー側の値：`Constants.expoConfig?.extra?.appVariant`。開発用クライアントでは**開発サーバーが返す manifest の値**になる
 *    （`expo-constants` の `Constants.ts`：expo-updates → 開発用ランチャー → 埋め込みの設定 の順）。
 *  - Build に埋め込まれた値：ネイティブの module `ExponentConstants` の `manifest`（Build の時に Xcode の phase が `app.config.js` から作った
 *    `EXConstants.bundle/app.config`。開発サーバーの値で上書きされない）の `extra.appVariant`。iOS はオブジェクト・Android は JSON の文字列。
 *  正式の Bundle ID の開発用クライアントを `start:dev-isolated` の開発サーバーにつないでも、埋め込みの値が `dev-isolated` でないので閉じる。
 * **読めない・形が違う・例外・JSON が解析できない時は全部「閉じる」**（fail closed）。判定は完全一致だけ
 * （未設定・`undefined`・`null`・空文字・'production'・大文字違い・前後の空白・文字列でない値は全部 false）。
 * react-native・expo・`expo-constants` を import しない（node のテストから読む）。値を読むのは呼び出し側（`db-provider.native.tsx`）。
 */
export const V8_ALLOWED_APP_VARIANT = 'dev-isolated';

/** 2つの鍵が両方とも 'dev-isolated' の時だけ true。片方だけ・どちらも違う・読めない（undefined）は false */
export function isV8Allowed(serverVariant: unknown, embeddedVariant: unknown): boolean {
  return serverVariant === V8_ALLOWED_APP_VARIANT && embeddedVariant === V8_ALLOWED_APP_VARIANT;
}

/**
 * 2つの値が食い違う（＝つなぐ先を間違えている可能性）か。どちらも読めない／同じ値なら false。
 * 開発の時だけの警告（呼び出し側が `__DEV__` の時に1回出す）に使う。守りの開閉には使わない（開閉は `isV8Allowed`）。
 */
export function isV8VariantMismatch(serverVariant: unknown, embeddedVariant: unknown): boolean {
  return serverVariant !== embeddedVariant;
}

/**
 * ネイティブの module（`requireOptionalNativeModule('ExponentConstants')` の結果）から、Build に埋め込まれた
 * `extra.appVariant` を取り出す。module が無い（null・undefined）・`manifest` が無い・オブジェクトでも JSON の文字列でもない・
 * JSON が解析できない・`extra` が無い・読む途中で例外、の全部で `undefined`（＝閉じる）。値そのものは検査せず、そのまま返す
 * （'dev-isolated' かの判定は `isV8Allowed`）。
 */
export function readEmbeddedAppVariant(nativeModule: unknown): unknown {
  try {
    if (typeof nativeModule !== 'object' || nativeModule === null) return undefined;
    let manifest: unknown = (nativeModule as { manifest?: unknown }).manifest;
    if (typeof manifest === 'string') manifest = JSON.parse(manifest); // Android は JSON の文字列で渡す
    if (typeof manifest !== 'object' || manifest === null || Array.isArray(manifest)) return undefined;
    const extra: unknown = (manifest as { extra?: unknown }).extra;
    if (typeof extra !== 'object' || extra === null || Array.isArray(extra)) return undefined;
    return (extra as { appVariant?: unknown }).appVariant;
  } catch {
    return undefined;
  }
}
