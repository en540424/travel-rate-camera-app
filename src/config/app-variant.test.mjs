/**
 * 既存のアプリと並べて入れる開発専用のアプリ（DEV旅レート・2026-12-01 Human 決定）の設定。
 * - 正式の Bundle ID（com.estep.travelratecamera）・表示名・scheme は env が無い時に変わらない（production・preview・development・Pro+ の検証用）
 * - eas.json の development-isolated と standalone-isolated（同じアプリを PC の配信なしで動かす組み立て。standalone-dev.test.mjs）だけが TABIRATE_APP_VARIANT=dev-isolated を持ち、Bundle ID・ホーム画面の名前（CFBundleDisplayName）・scheme だけを変える
 *   （`name` は変えない＝Xcode のプロジェクト名 `app` を Build で確かめた形のまま）
 * - 知らない値・想定と違う app.json では止める（黙って正式の Bundle ID の Build を作らない）
 */
import { deepEqual, equal, ok, throws } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const dynamic = require('../../app.config.js');
const root = new URL('../../', import.meta.url);
const read = (f) => readFileSync(new URL(f, root), 'utf8');
const appJson = JSON.parse(read('app.json')).expo;
const eas = JSON.parse(read('eas.json')).build;

function withEnv(vars, fn) {
  const keys = ['EXPO_PUBLIC_TABIRATE_STANDALONE', 'TABIRATE_APP_VARIANT', 'TABIRATE_IOS_LANGUAGE_MENU', 'EXPO_PUBLIC_PRO_PLUS_QA', 'EXPO_PUBLIC_AI_GATEWAY_QA_URL', 'EAS_BUILD_PROFILE', 'TABIRATE_APPLE_COMPANION', 'TABIRATE_SHARE_EXTENSION', 'EAS_BUILD_IOS_BUILD_NUMBER'];
  const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  try {
    for (const k of keys) delete process.env[k];
    Object.assign(process.env, vars);
    return fn();
  } finally {
    for (const k of keys) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
}

const profileEnv = (name) => ({ ...eas[name].env });

test('正式のアプリの値は app.json のまま（env が無い・言語のメニューだけの時）', () => {
  equal(appJson.ios.bundleIdentifier, 'com.estep.travelratecamera');
  equal(appJson.name, '旅レートカメラ');
  equal(appJson.scheme, 'travelratecameraapp');
  for (const name of ['production', 'preview', 'testflight-proplus-qa', 'development']) {
    const out = withEnv(profileEnv(name), () => dynamic({ config: structuredClone(appJson) }));
    equal(out.ios.bundleIdentifier, 'com.estep.travelratecamera', name);
    equal(out.name, '旅レートカメラ', name);
    equal(out.scheme, 'travelratecameraapp', name);
    equal(out.ios.infoPlist.CFBundleDisplayName, undefined, name);
  }
  // env が無い時は app.json の値のまま。足すのは、全部の設定に足すプッシュ通知の印を外す plugin（H-X04）だけ
  deepEqual(withEnv({}, () => dynamic({ config: structuredClone(appJson) })), { ...appJson, plugins: [...appJson.plugins, './modules/local-notifications/with-local-notifications-only.js'] });
});

test('DEV（development-isolated）：Bundle ID・ホーム画面の名前・scheme だけが変わり、言語のメニューも出る', () => {
  const env = profileEnv('development-isolated');
  // QA の2つの変数は、expo.dev の環境変数が入っても効かないよう中立の値で固定してある（ai-gateway-qa-url.test.mjs）
  // ウィジェット・Watch の印（AW-06）が足す物は apple-targets-config.test.mjs が見る。ここでは印を外して、開発専用アプリの変更だけを見る
  equal(env.TABIRATE_APPLE_COMPANION, '1');
  delete env.TABIRATE_APPLE_COMPANION;
  deepEqual(env, { TABIRATE_IOS_LANGUAGE_MENU: '1', TABIRATE_APP_VARIANT: 'dev-isolated', EXPO_PUBLIC_PRO_PLUS_QA: '0', EXPO_PUBLIC_AI_GATEWAY_QA_URL: 'off' });
  equal(eas['development-isolated'].developmentClient, true);
  equal(eas['development-isolated'].distribution, 'internal');
  const base = structuredClone(appJson);
  const out = withEnv(env, () => dynamic({ config: base }));
  equal(out.ios.bundleIdentifier, 'com.estep.travelratecamera.dev');
  equal(out.ios.infoPlist.CFBundleDisplayName, 'DEV旅レート');
  equal(out.name, '旅レートカメラ', 'name は変えない（Xcode のプロジェクト名が app のまま）');
  equal(out.scheme, 'travelratecameraappdev');
  ok(out.plugins.some((p) => Array.isArray(p) && p[0] === 'expo-localization'), '言語のメニュー');
  // 変えたもの以外は同じ（infoPlist・権限の説明文・plugin の並び・projectId）
  const dev = withEnv(profileEnv('development'), () => dynamic({ config: structuredClone(appJson) }));
  const { CFBundleDisplayName: _shown, ...restPlist } = out.ios.infoPlist;
  // 実行時の印 extra.appVariant（開発専用の AI 中継 URL の上書きが、このアプリでだけ効くため）は DEV だけが持つ
  equal(out.extra.appVariant, 'dev-isolated');
  equal(dev.extra.appVariant, undefined, 'development（正式の Bundle ID）には印を付けない');
  const { appVariant: _variant, ...restExtra } = out.extra;
  // locales は、言語別の名前を開発の版の名前にするので中身が違う（app-display-name.test.mjs で固定）
  deepEqual({ ...out, scheme: dev.scheme, extra: restExtra, locales: dev.locales, ios: { ...out.ios, bundleIdentifier: dev.ios.bundleIdentifier, infoPlist: restPlist } }, dev);
  deepEqual(Object.keys(out.locales), Object.keys(dev.locales));
  equal(out.extra.eas.projectId, appJson.extra.eas.projectId);
  // 元の設定を書き換えない
  equal(base.ios.bundleIdentifier, 'com.estep.travelratecamera');
  // DEV の印を持つのは、DEV旅レートの 2 つの profile だけ
  for (const [name, p] of Object.entries(eas)) if (!['development-isolated', 'standalone-isolated'].includes(name)) equal(p.env?.TABIRATE_APP_VARIANT, undefined, name);
});

test('知らない値・想定と違う Bundle ID では止める', () => {
  throws(() => withEnv({ TABIRATE_APP_VARIANT: 'dev' }, () => dynamic({ config: structuredClone(appJson) })), /分からない/);
  const wrong = { ...structuredClone(appJson), ios: { ...appJson.ios, bundleIdentifier: 'com.example.other' } };
  throws(() => withEnv({ TABIRATE_APP_VARIANT: 'dev-isolated' }, () => dynamic({ config: wrong })), /想定と違う/);
  // 空の値は印なしと同じ
  equal(withEnv({ TABIRATE_APP_VARIANT: '' }, () => dynamic({ config: structuredClone(appJson) })).ios.bundleIdentifier, 'com.estep.travelratecamera');
});

test('開発サーバーの起動の script は development-isolated と同じ env で expo start --dev-client を起動する', () => {
  const pkg = JSON.parse(read('package.json'));
  equal(pkg.scripts['start:dev-isolated'], 'node scripts/start-dev-isolated.mjs');
  const script = read('scripts/start-dev-isolated.mjs');
  ok(script.includes("TABIRATE_APP_VARIANT: 'dev-isolated'") && script.includes("TABIRATE_IOS_LANGUAGE_MENU: '1'"));
  // QR の scheme は DEV 版だけのもの（正式版の Build も持つ exp+travel-rate-camera-app を使わない）・shell を使わない
  ok(script.includes("[cli, 'start', '--dev-client', '--scheme', 'travelratecameraappdev'"));
  ok(!/shell:\s*true/.test(script));
});
