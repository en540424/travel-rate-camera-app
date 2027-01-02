/**
 * DEV版だけのプランの切り替え（Free・Pro・Pro+ の画面と機能の制限を実機で確かめるため・2026-12-02 Human 承認）。
 * **import を一切持たない純粋モジュール**（`node --test` から直接読む）。
 *
 * ■ 何をするか
 *   DEV旅レート（Bundle ID `com.estep.travelratecamera.dev`）の開発の Build で、機能の制限の判定（`useIsPro`・`useHasTier`）に
 *   使うプランだけを、利用者が選んだプランへ置き換える。選んでいない（`null`）間は本物の契約（RevenueCat の CustomerInfo）のまま。
 *
 * ■ 何をしないか（偽装しない）
 *   - RevenueCat の CustomerInfo・`purchases-store` の `planTier`／`isPro`・購入・復元・プラン変更の判定は変えない
 *     （購入画面・「現在のプラン」は本物の契約を出す）。レシート・認証情報を作らない。サーバーへ何も送らない
 *   - 本番・preview・TestFlight・Pro+ の検証用の Build では無効（下の `isDevPlanSwitchAllowed`）
 *
 * ■ 有効にする条件（すべて満たす時だけ。分からない時は無効）
 *   1. 開発の版（`__DEV__`、または PC の要らない DEV旅レート＝`feature-flags.ts` の `STANDALONE_DEV`。本番・preview・TestFlight の JS では常に false）
 *   2. **アプリ本体に埋め込まれた**設定（Build の時に作られる `EXConstants.bundle/app.config`）の iOS の Bundle ID が DEV版のもの。
 *      Metro が返す設定（`Constants.expoConfig`）は使わない（`npm run start:dev-isolated` は正式の Bundle ID の開発の Build にも
 *      DEV版の設定を返すため）
 *   3. Pro+ の検証用の Build（`PRO_PLUS_QA`・本物の権利で確かめる Build）ではない
 */

/** DEV旅レートの Bundle ID（`app.config.js` の `VARIANTS['dev-isolated']` と同じ値。テストで突き合わせる） */
export const DEV_PLAN_BUNDLE_ID = 'com.estep.travelratecamera.dev';

/** 切り替えられるプラン（`plan-tier-core.ts` の `PLAN_TIERS` と同じ並び） */
export const DEV_PLAN_CHOICES = ['free', 'pro', 'pro_plus'] as const;
export type DevPlanChoice = (typeof DEV_PLAN_CHOICES)[number];
/** `null` は「切り替えない（本物の契約）」 */
export type DevPlanOverride = DevPlanChoice | null;

/** 端末に保存する時のキー（`expo-sqlite/kv-store`。DEV版のアプリの保存領域だけに書く） */
export const DEV_PLAN_STORAGE_KEY = 'dev_plan_override_v1';

/** 埋め込まれた設定（iOS は物、Android は JSON の文字列）から iOS の Bundle ID を読む。読めない・iOS 以外は null */
export function embeddedIosBundleId(manifest: unknown, platform: string): string | null {
  if (platform !== 'ios') return null;
  let config: unknown = manifest;
  if (typeof config === 'string') {
    try {
      config = JSON.parse(config);
    } catch {
      return null;
    }
  }
  if (config == null || typeof config !== 'object') return null;
  const ios = (config as { ios?: unknown }).ios;
  if (ios == null || typeof ios !== 'object') return null;
  const id = (ios as { bundleIdentifier?: unknown }).bundleIdentifier;
  return typeof id === 'string' ? id : null;
}

/** DEV版のプランの切り替えを出すか（すべての条件を満たす時だけ true。値が型どおりでない時も false） */
export function isDevPlanSwitchAllowed(input: { isDev: unknown; embeddedBundleId: unknown; proPlusQa: unknown }): boolean {
  return input.isDev === true && input.proPlusQa !== true && input.embeddedBundleId === DEV_PLAN_BUNDLE_ID;
}

/** 保存した文字列を読む（3つのプランのどれかと完全一致する時だけ。それ以外・空は「切り替えない」） */
export function parseDevPlanOverride(raw: unknown): DevPlanOverride {
  return typeof raw === 'string' && (DEV_PLAN_CHOICES as readonly string[]).includes(raw) ? (raw as DevPlanChoice) : null;
}

/**
 * 機能の制限に使うプラン。切り替えが許されていない・選んでいない時は本物のプランをそのまま返す。
 * 本物のプランを上書きしない（呼び出し側の store の値は変わらない）
 */
export function effectivePlanTier<T extends string>(realTier: T, override: DevPlanOverride, allowed: boolean): T | DevPlanChoice {
  if (!allowed || override == null) return realTier;
  return override;
}
