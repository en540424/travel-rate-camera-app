/**
 * DEV版だけのプランの切り替え（`lib/dev-plan-override-core.ts`・2026-12-02 Human 承認）。
 *   1. 有効になるのは「開発の Build ＋ アプリに埋め込まれた iOS の Bundle ID が DEV版 ＋ Pro+ の検証用の Build でない」時だけ。
 *      本番（__DEV__=false）・正式の Bundle ID・読めない・型が違う・Android は無効
 *   2. DEV版の Bundle ID は app.config.js の dev-isolated と同じ値。正式の Bundle ID（app.json）とは違う
 *   3. 選んでいない（null）・無効の時は本物のプランをそのまま返す。選んだ時だけ選んだプラン
 *   4. 保存した文字列は3つのプランと完全一致の時だけ読む（それ以外は本物の契約）
 *   5. 無料版の上限：本番（__DEV__=false）は切り替えの状態によらず同じ判定（開発の Build は `config/limits-dev-plan.test.mjs`）
 *   6. 本物の契約を変えない：購入・プラン変更・「現在のプラン」が使う usePlanTier・purchases-store は切り替えを読まない（ソースの検査）
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire, register } from 'node:module';
import { test } from 'node:test';

register('./proplus/ts-resolve-hook.mjs', import.meta.url);
const C = await import('./dev-plan-override-core.ts');
const { hasProAccess, isTierAtLeast } = await import('./plan-tier-core.ts');

const require = createRequire(import.meta.url);
const root = new URL('../../', import.meta.url);
const read = (f) => readFileSync(new URL(f, root), 'utf8');
const appJson = JSON.parse(read('app.json')).expo;

const DEV_ID = 'com.estep.travelratecamera.dev';
const PROD_ID = 'com.estep.travelratecamera';

test('DEV版の Bundle ID は app.config.js の dev-isolated と同じで、正式の Bundle ID とは違う', () => {
  equal(C.DEV_PLAN_BUNDLE_ID, DEV_ID);
  equal(appJson.ios.bundleIdentifier, PROD_ID);
  const saved = process.env.TABIRATE_APP_VARIANT;
  try {
    process.env.TABIRATE_APP_VARIANT = 'dev-isolated';
    const dynamic = require('../../app.config.js');
    equal(dynamic({ config: structuredClone(appJson) }).ios.bundleIdentifier, C.DEV_PLAN_BUNDLE_ID);
  } finally {
    if (saved === undefined) delete process.env.TABIRATE_APP_VARIANT;
    else process.env.TABIRATE_APP_VARIANT = saved;
  }
});

test('有効になるのは 開発の Build ＋ 埋め込まれた Bundle ID が DEV版 ＋ 検証用の Build でない 時だけ', () => {
  equal(C.isDevPlanSwitchAllowed({ isDev: true, embeddedBundleId: DEV_ID, proPlusQa: false }), true);
  // 本番・preview・TestFlight（release の JS）
  for (const id of [DEV_ID, PROD_ID, null, undefined]) {
    equal(C.isDevPlanSwitchAllowed({ isDev: false, embeddedBundleId: id, proPlusQa: false }), false, String(id));
  }
  // 正式の Bundle ID の開発の Build（Metro が DEV版の設定を返しても、埋め込まれた値で判定する）
  equal(C.isDevPlanSwitchAllowed({ isDev: true, embeddedBundleId: PROD_ID, proPlusQa: false }), false);
  // 読めない・想定外
  for (const id of [null, undefined, '', `${DEV_ID} `, DEV_ID.toUpperCase(), `${DEV_ID}.x`, 1, {}]) {
    equal(C.isDevPlanSwitchAllowed({ isDev: true, embeddedBundleId: id, proPlusQa: false }), false, JSON.stringify(id));
  }
  // Pro+ の検証用の Build（本物の権利で確かめる）
  equal(C.isDevPlanSwitchAllowed({ isDev: true, embeddedBundleId: DEV_ID, proPlusQa: true }), false);
  // 真偽値でない値は有効にしない
  for (const isDev of [1, 'true', undefined, null]) {
    equal(C.isDevPlanSwitchAllowed({ isDev, embeddedBundleId: DEV_ID, proPlusQa: false }), false, String(isDev));
  }
});

test('埋め込まれた設定から iOS の Bundle ID を読む（物・JSON の文字列）。iOS 以外・読めない時は null', () => {
  const manifest = { name: '旅レートカメラ', ios: { bundleIdentifier: DEV_ID } };
  equal(C.embeddedIosBundleId(manifest, 'ios'), DEV_ID);
  equal(C.embeddedIosBundleId(JSON.stringify(manifest), 'ios'), DEV_ID);
  equal(C.embeddedIosBundleId(manifest, 'android'), null);
  equal(C.embeddedIosBundleId(manifest, 'web'), null);
  // 最上位の bundleIdentifier は読まない（読むのは ios.bundleIdentifier だけ。設定の最上位に同じ名前の値が足されても判定が変わらない）
  equal(C.embeddedIosBundleId({ bundleIdentifier: DEV_ID }, 'ios'), null, '最上位にだけ dev の ID がある');
  equal(C.embeddedIosBundleId({ bundleIdentifier: DEV_ID, ios: { bundleIdentifier: 'com.estep.travelratecamera' } }, 'ios'), 'com.estep.travelratecamera', '最上位に dev・ios に正式');
  for (const bad of [null, undefined, '', '{', 'null', 1, [], {}, { ios: null }, { ios: {} }, { ios: { bundleIdentifier: 1 } }]) {
    equal(C.embeddedIosBundleId(bad, 'ios'), null, JSON.stringify(bad));
  }
});

test('選んでいない・無効の時は本物のプラン、選んだ時だけ選んだプラン', () => {
  for (const real of ['free', 'pro', 'pro_plus']) {
    equal(C.effectivePlanTier(real, null, true), real);
    for (const o of C.DEV_PLAN_CHOICES) {
      equal(C.effectivePlanTier(real, o, false), real, `無効 ${real} ${o}`);
      equal(C.effectivePlanTier(real, o, true), o, `有効 ${real} ${o}`);
    }
  }
  // 機能の制限の判定（useIsPro・useHasTier と同じ式）
  const isPro = (o) => hasProAccess(C.effectivePlanTier('free', o, true));
  deepEqual([null, 'free', 'pro', 'pro_plus'].map(isPro), [false, false, true, true]);
  const hasPlus = (o) => isTierAtLeast(C.effectivePlanTier('free', o, true), 'pro_plus');
  deepEqual([null, 'free', 'pro', 'pro_plus'].map(hasPlus), [false, false, false, true]);
  // 本物が Pro+ でも Free を選べば Free の制限（Free の画面を確かめる）
  equal(hasProAccess(C.effectivePlanTier('pro_plus', 'free', true)), false);
});

test('保存した文字列は3つのプランと完全一致の時だけ読む', () => {
  deepEqual(C.DEV_PLAN_CHOICES, ['free', 'pro', 'pro_plus']);
  for (const o of C.DEV_PLAN_CHOICES) equal(C.parseDevPlanOverride(o), o);
  for (const bad of [null, undefined, '', 'Pro', 'pro ', 'proplus', 'pro+', 'real', 'constructor', '__proto__', 1, {}]) {
    equal(C.parseDevPlanOverride(bad), null, JSON.stringify(bad));
  }
});

test('無料版の上限：本番（__DEV__=false）は切り替えの状態によらず同じ。数値は変えない', async () => {
  globalThis.__DEV__ = false;
  const L = await import('../config/limits.ts');
  deepEqual({ ...L.FREE_LIMITS }, { trips: 1, saves: 10 });
  for (const suspended of [false, true]) {
    L.setDevLimitBypassSuspended(suspended);
    equal(L.canSaveEntry(false, 10), false);
    equal(L.canSaveEntry(false, 9), true);
    equal(L.canCreateTrip(false, 1), false);
    equal(L.canRestoreTrip(false), false);
    equal(L.canSwitchTrip(false, 2, 1), false);
    equal(L.isTripReadOnly(false, 2, 1), true);
    equal(L.canSaveEntry(true, 10_000), true);
  }
  L.setDevLimitBypassSuspended(false);
});

test('本物の契約を変えない：切り替えを読むのは useIsPro・useHasTier・Pro+ の装い・設定の欄だけ（ソースの検査）', () => {
  const purchases = read('src/hooks/use-purchases.ts');
  const body = (name) => {
    const i = purchases.indexOf(`export function ${name}(`);
    ok(i >= 0, name);
    const j = purchases.indexOf('\nexport ', i + 1);
    return purchases.slice(i, j < 0 ? undefined : j);
  };
  ok(body('useIsPro').includes('useDevPlanOverride()'));
  ok(body('useHasTier').includes('useDevPlanOverride()'));
  // 購入・復元・プラン変更・「現在のプラン」は本物の契約
  for (const name of ['usePlanTier', 'usePurchases', 'useProPlanDetails', 'usePurchasesInit']) {
    ok(!body(name).includes('DevPlan'), name);
  }
  // store・RevenueCat の層は切り替えを知らない
  for (const f of ['src/stores/purchases-store.ts', 'src/lib/plan-tier.ts', 'src/lib/plan-tier-core.ts', 'src/lib/revenuecat.native.ts', 'src/config/revenuecat.ts']) {
    ok(!/dev-plan-override|DevPlan/.test(read(f)), f);
  }
  // 切り替えの層は、有効でない Build では埋め込まれた設定を読まない・保存領域を読み書きしない
  const runtime = read('src/lib/dev-plan-override.ts');
  ok(/^const IS_DEV_BUILD: boolean = __DEV__ \|\| STANDALONE_DEV;$/m.test(runtime));
  ok(/function readEmbeddedBundleId\(\)[\s\S]*?if \(!IS_DEV_BUILD\) return null;/.test(runtime));
  ok(/isDevPlanSwitchAllowed\(\{\s*isDev: IS_DEV_BUILD,/.test(runtime));
  ok(/function readStoredOverrideSync\(\)[\s\S]*?if \(!DEV_PLAN_SWITCH_ALLOWED\) return null;/.test(runtime));
  ok(/if \(DEV_PLAN_SWITCH_ALLOWED\) setDevLimitBypassSuspended/.test(runtime));
  // 切り替えは保存してからアプリを読み直す（React Compiler が覚えた古い判定を開いている画面に残さない・監査 S1）
  ok(/Storage\.setItemSync\(DEV_PLAN_STORAGE_KEY, override\)[\s\S]*?reloadAppAsync\(/.test(runtime));
  ok(/setOverride: async \(override\) => \{\s*if \(!DEV_PLAN_SWITCH_ALLOWED\) return;/.test(runtime));
  // Metro が返す設定（Constants.expoConfig）では判定しない
  ok(!/expoConfig/.test(runtime.replace(/^\s*(\/\/|\*).*$/gm, '')));
  // 設定の欄は本番（__DEV__ も STANDALONE_DEV も false）では何も描かない（開発の版で使えない時は理由だけ）
  ok(/if \(!DEV_PLAN_SWITCH_ALLOWED\) \{[\s\S]*?if \(!__DEV__ && !STANDALONE_DEV\) return null;/.test(read('src/components/domain/DevPlanSection.tsx')));
});
