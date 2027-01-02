/**
 * PC の配信が要らない DEV旅レート（eas.json の standalone-isolated・2027-01-02 Human 決定）。
 * 1. いつもの DEV旅レートと同じアプリ（Bundle ID・App Group・名前・中の部品）＝消さずに上から入れると、中の旅行と記録が残る
 * 2. 印（EXPO_PUBLIC_TABIRATE_STANDALONE=1）はこの profile だけ。正式の Bundle ID の組み立てに入ると、だれでも Pro+ を使えるので、Build を止める
 * 3. 公開用の JS（__DEV__ が false・印なし）では、開発のフラグが全部 false のまま
 * 4. DB の版 8 の守り（HX-1-GUARD）が、この組み立てでも開く（閉じると、新しく入れた時に表紙などの欄が作られない）。公開用では閉じたまま
 */
import { deepEqual, equal, ok, throws } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire, register } from 'node:module';
import { test } from 'node:test';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { isV8Allowed, readEmbeddedBundleId } = await import('../db/v8-guard-core.ts');
const { isDevPlanSwitchAllowed } = await import('../lib/dev-plan-override-core.ts');

const require = createRequire(import.meta.url);
const dynamic = require('../../app.config.js');
const read = (f) => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8');
const appJson = JSON.parse(read('app.json')).expo;
const eas = JSON.parse(read('eas.json')).build;
const MARK = 'EXPO_PUBLIC_TABIRATE_STANDALONE';
const NAME = 'standalone-isolated';

/** 環境変数を決めた物だけにして動かす */
async function withEnv(vars, fn) {
  const mine = (k) => /^(TABIRATE_|EAS_BUILD|EXPO_PUBLIC_)/.test(k);
  const saved = Object.fromEntries(Object.entries(process.env).filter(([k]) => mine(k)));
  for (const k of Object.keys(saved)) delete process.env[k];
  Object.assign(process.env, vars);
  try {
    return await fn();
  } finally {
    for (const k of Object.keys(process.env).filter(mine)) delete process.env[k];
    Object.assign(process.env, saved);
  }
}
const buildEnv = (name) => ({ ...eas[name].env, EAS_BUILD_PROFILE: name, EAS_BUILD_IOS_BUILD_NUMBER: '1' });
const resolve = (vars) => withEnv(vars, () => dynamic({ config: structuredClone(appJson) }));
let round = 0;
/** そのフラグの組で、実際のファイルを読み直す */
async function flagsOf(vars, dev) {
  const saved = globalThis.__DEV__;
  globalThis.__DEV__ = dev;
  round += 1;
  try {
    return await withEnv(vars, async () => ({
      ...(await import(`./feature-flags.ts?round=${round}`)),
      FX_SOURCE: (await import(`./fx.ts?round=${round}`)).FX_SOURCE,
    }));
  } finally {
    globalThis.__DEV__ = saved;
  }
}

test('eas.json：いつもの DEV旅レートとの違いは、開発用クライアントでない事・番号を上げる事・expo.dev の環境の名前・印の 4 つだけ', () => {
  const { developmentClient, ...base } = eas['development-isolated'];
  equal(developmentClient, true);
  // 番号を上げる：今までの DEV旅レートは全部「1」なので、上から入れる時にはっきり新しい版になるようにする
  deepEqual(eas[NAME], { ...base, autoIncrement: true, environment: 'development', env: { ...base.env, [MARK]: '1' } });
  equal(eas[NAME].distribution, 'internal');
  for (const [name, p] of Object.entries(eas)) if (name !== NAME) equal(p.env?.[MARK], undefined, name);
});

test('同じアプリ：読んだ設定が、いつもの DEV旅レートと 1 文字も違わない（上から入れると、中のデータが残る形）', async () => {
  const mine = await resolve(buildEnv(NAME));
  equal(JSON.stringify(mine), JSON.stringify(await resolve(buildEnv('development-isolated'))));
  equal(mine.ios.bundleIdentifier, 'com.estep.travelratecamera.dev');
  deepEqual(mine.ios.entitlements, { 'com.apple.security.application-groups': ['group.com.estep.travelratecamera.dev'] });
});

test('取り違え：印が、ほかの profile・開発専用アプリの印の無い組み立てに入っていたら止める。この profile に印が無い時も止める', async () => {
  for (const name of Object.keys(eas).filter((n) => n !== NAME)) {
    let error;
    await resolve({ ...buildEnv(name), [MARK]: '1' }).catch((e) => { error = e; });
    ok(/EXPO_PUBLIC_TABIRATE_STANDALONE=1.*Build を止める/.test(error?.message), `${name}：${error?.message}`);
  }
  const guard = dynamic.assertStandaloneOnlyInDevApp;
  throws(() => guard({ [MARK]: '1' }), /Build を止める/, '手元で印だけ');
  throws(() => guard({ [MARK]: '1', EAS_BUILD_PROFILE: NAME }), /Build を止める/, '開発専用アプリの印が無い');
  for (const value of ['true', ' 1', 'yes', '2']) throws(() => guard({ [MARK]: value, TABIRATE_APP_VARIANT: 'dev-isolated' }), /値が分からない/, value);
  for (const value of [undefined, '', '0']) {
    throws(() => guard({ ...(value === undefined ? {} : { [MARK]: value }), TABIRATE_APP_VARIANT: 'dev-isolated', EAS_BUILD_PROFILE: NAME }), /が無い/, String(value));
    guard({ ...(value === undefined ? {} : { [MARK]: value }), EAS_BUILD_PROFILE: 'production' });
  }
  // 手元での書き出し（EAS の Build でない）は、開発専用アプリの印と一緒なら通す
  guard({ [MARK]: '1', TABIRATE_APP_VARIANT: 'dev-isolated' });
  guard(buildEnv(NAME));
});

test('フラグ：この組み立てだけ開き、公開用（印なし・0・別の値）では全部閉じたまま。Pro+ の検証用の印・公開フラグは動かない', async () => {
  const DEV_FLAGS = ['STANDALONE_DEV', 'DEV_BYPASS_FREE_LIMITS', 'DEV_PRO_PLUS_PREVIEW', 'DEV_MULTILINGUAL_PREVIEW'];
  const pick = (f) => DEV_FLAGS.map((n) => f[n]);
  const mine = await flagsOf(eas[NAME].env, false);
  deepEqual(pick(mine), [true, true, true, true]);
  equal(mine.FX_SOURCE, 'mock');
  for (const [name, p] of Object.entries(eas)) {
    if (name === NAME) continue;
    const env = p.extends ? { ...eas[p.extends].env, ...p.env } : p.env;
    const release = await flagsOf(env, false);
    deepEqual(pick(release), [false, false, false, false], name);
    equal(release.FX_SOURCE, 'relay', name);
  }
  for (const value of ['0', '', 'true', '1 ']) deepEqual(pick(await flagsOf({ [MARK]: value }, false)), [false, false, false, false], value);
  // PC の配信で動く開発の版は、今までと同じ
  const dev = await flagsOf({}, true);
  deepEqual(pick(dev), [false, true, true, true]);
  equal(dev.FX_SOURCE, 'mock');
  const release = await flagsOf({}, false);
  for (const name of ['SHOW_PRO', 'SHOW_PRO_PLUS', 'PRO_PLUS_QA', 'SHOW_MULTILINGUAL_UI', 'SHOW_REGIONAL_FORMATS', 'SHOW_ITINERARY_IMPORT', 'SHOW_AI_ASSISTANT']) equal(mine[name], release[name], name);
});

test('データの守り：この組み立てに埋め込まれる設定で、DB の版 8 の鍵が 2 つとも合う。公開用の設定では合わない', async () => {
  for (const name of Object.keys(eas)) {
    const config = await resolve(buildEnv(name));
    const isolated = name === NAME || name === 'development-isolated';
    const id = readEmbeddedBundleId({ manifest: config }, 'ios');
    equal(isV8Allowed(config.extra?.appVariant, id), isolated, name);
    // プランの切り替えも、埋め込まれた Bundle ID の鍵は残る（印だけでは開かない）
    equal(isDevPlanSwitchAllowed({ isDev: true, embeddedBundleId: id, proPlusQa: false }), isolated, name);
  }
});

test('歯車のボタン：開発の部品が右上に浮かべるボタンを、開発の版では出さない。公開用の設定には何も足さない', async () => {
  const KEY = 'EXDevMenuShowFloatingActionButton';
  for (const name of Object.keys(eas)) {
    const config = await resolve(buildEnv(name));
    equal(config.ios.infoPlist[KEY], ['development', 'development-isolated', NAME].includes(name) ? false : undefined, name);
  }
  // 部品がこの名前を読んでいる事（版を上げて名前が変わると、黙って効かなくなる）
  const swift = readFileSync(require.resolve('expo-dev-menu/package.json').replace(/package\.json$/, 'ios/Modules/DevMenuPreferences.swift'), 'utf8');
  ok(swift.includes(`let showFloatingActionButtonKey = "${KEY}"`) && swift.includes('Bundle.main.object(forInfoDictionaryKey: showFloatingActionButtonKey) as? Bool'));
  // 公開用（Release）の組み立てには、この部品が入らない
  for (const pkg of ['expo-dev-menu', 'expo-dev-launcher']) equal(require(`${pkg}/expo-module.config.json`).apple.debugOnly, true, pkg);
});
