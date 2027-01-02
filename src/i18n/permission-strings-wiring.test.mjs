/**
 * iOS の権限の理由の文：`expo.locales` の配線の試験（GX-17p ②・H-X41・Human 承認 2026-12-05）。
 *
 * 決定：「`expo.locales` は `SHOW_MULTILINGUAL_UI` と環境の条件で（`app.config.js`）・`CFBundleAllowMixedLocalizations` は今は足さず Build で確かめる」。
 * 2026-12-27：Expo の文書に合わせて、`locales` を足す時（同じ条件・同じ関数）だけ `CFBundleAllowMixedLocalizations: true` を足す形にした。
 * `app.json` には `locales` を書かない（書くと全 profile の本番の Build にも13の言語の宣言が出来て、設定アプリの言語の一覧に13言語が出る見込み＝GX-02 の守りを越える）。
 * `app.config.js` が、次のどちらかの時だけ13言語（アプリの表示言語と同じ並び）→ `./locales/ios/<言語>.json` を足す：
 *   - 多言語の公開フラグが真（TS の定数 `SHOW_MULTILINGUAL_UI`。`app.config.js` は TS を読めないので、同じ値の写し `src/config/multilingual-ui-flag.json` を読む）
 *   - 開発の版の環境（言語のメニューの印 `TABIRATE_IOS_LANGUAGE_MENU=1`＝eas.json の development・development-isolated、または開発専用アプリの印 `TABIRATE_APP_VARIANT`）
 *
 * 固定する事：
 *   (W1) 写しの値は TS の定数と同じ・形は真偽値1つだけ・`app.config.js` は写しを1か所で読む・`app.json` に `locales` も `CFBundleAllowMixedLocalizations` も無い
 *   (W2) 足す条件の真理値表（公開フラグ × 言語のメニューの印 × 開発専用アプリの印）・フラグが真偽値でなければ止まる
 *   (W3) Expo 自身の読み取り（`@expo/config` の `getConfig`＝app.json に app.config.js を重ねる）で eas.json の各 profile の env を解く：
 *        13言語が出るのは「公開フラグが真」か development・development-isolated だけ。本番・preview・Pro+ の検証用は、フラグが偽の間は出ない
 *   (W4) 公開フラグが真の時（写しを差し替えて本物の `app.config.js` の関数を通す）：どの profile でも13言語。真偽値でない写しは止まる
 *   (W5) Expo 自身の読み取り（`getResolvedLocalesAsync`）：iOS に8キー・Android に何も出ない（権限の文が Android の strings.xml に漏れない）
 *   (W6) 足すのは `locales` と `CFBundleAllowMixedLocalizations` だけ：Bundle ID・版・権限の plugin の引数（日本語の文）・ほかの infoPlist は変えない。入力を書き換えない。`app.json` に `locales` があれば止まる
 *   (W7) 配線の検査（`checkLocalesWiring`）が壊し方を検出する
 *   (W8) 本番相当の profile（production・preview・testflight-proplus-qa）に開発の版の印（言語のメニュー・開発専用アプリ）が入っていたら Build を止める
 *        （expo.dev の環境変数の誤設定で、言語のメニューも locales も黙って本番へ入るのを防ぐ。QA の env の守りと同じ形）。EAS の Build でない時は止めない
 * 文の中身の検査は `permission-strings.test.mjs`。実機の表示・設定アプリの言語の一覧は Build で確かめる（TEST_CHECKLIST #149）。
 */
import { deepEqual, equal, ok, throws } from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire, register } from 'node:module';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { checkLocalesWiring, deriveExpectedStrings } from '../../scripts/i18n/permission-strings-core.mjs';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { APP_LANGUAGES } = await import('./i18n-core.ts');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const require = createRequire(import.meta.url);
const LANGS = [...APP_LANGUAGES];
const lf = (s) => s.replace(/\r\n/g, '\n');
const read = (...p) => lf(fs.readFileSync(path.join(ROOT, ...p), 'utf8'));
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const clone = (x) => JSON.parse(JSON.stringify(x));
const fileExists = (rel) => fs.existsSync(path.join(ROOT, rel));

const APP = JSON.parse(read('app.json'));
const EAS = JSON.parse(read('eas.json')).build;
const ALL_PROFILES = Object.keys(EAS);
/** Bundle ID とアプリの名前が DEV旅レートの物になる profile（PC の配信で動く物と、PC の要らない物） */
const ISOLATED_PROFILES = ['development-isolated', 'standalone-isolated'];
const DEV_PROFILES = ['development', ...ISOLATED_PROFILES];
const RELEASE_PROFILES = ['production', 'preview', 'testflight-proplus-qa'];
const EXPECTED_LOCALES = Object.fromEntries(LANGS.map((l) => [l, `./locales/ios/${l}.json`]));
/** 開発専用のアプリは、言語別の名前を開発の版の名前にするので、ファイルの参照でなく中身を直に持つ（H-W7） */
const DEV_ISOLATED_LOCALES = Object.fromEntries(
  LANGS.map((l) => [l, { ios: { ...JSON.parse(read('locales', 'ios', `${l}.json`)).ios, CFBundleDisplayName: 'DEV旅レート' } }]),
);
// 全部の設定に足す、プッシュ通知の印を外す plugin（H-X04）。app.json との違いは、これ 1 つだけ
const appWithLocalOnly = { ...APP.expo, plugins: [...APP.expo.plugins, './modules/local-notifications/with-local-notifications-only.js'] };
const FLAG_COPY_PATH = ['src', 'config', 'multilingual-ui-flag.json'];
const FEATURE_FLAGS_TS = ['src', 'config', 'feature-flags.ts'];

/** `feature-flags.ts` の本文から SHOW_MULTILINGUAL_UI の値を読む（import しない：`__DEV__` が Node に無い）。直書きの真偽値でない・宣言が1回でない時は理由を返す */
function readTsFlag(source) {
  const decls = [...stripComments(lf(source)).matchAll(/export const SHOW_MULTILINGUAL_UI\s*=\s*([^;]+);/g)];
  if (decls.length !== 1) return { error: `SHOW_MULTILINGUAL_UI の宣言が ${decls.length} 回` };
  const value = decls[0][1].trim();
  if (value !== 'true' && value !== 'false') return { error: `SHOW_MULTILINGUAL_UI が真偽値の直書きでない（${value}）` };
  return { value: value === 'true' };
}
const TS_FLAG = readTsFlag(read(...FEATURE_FLAGS_TS));
ok(!TS_FLAG.error, TS_FLAG.error);

const CONTROLLED_ENV = ['EXPO_PUBLIC_TABIRATE_STANDALONE', 'TABIRATE_APP_VARIANT', 'TABIRATE_IOS_LANGUAGE_MENU', 'EXPO_PUBLIC_PRO_PLUS_QA', 'EXPO_PUBLIC_AI_GATEWAY_QA_URL', 'EAS_BUILD_PROFILE', 'TABIRATE_APPLE_COMPANION', 'TABIRATE_SHARE_EXTENSION'];
/** 環境変数を指定の物だけにして fn を呼び、終わったら元へ戻す */
function withEnv(vars, fn) {
  const saved = Object.fromEntries(CONTROLLED_ENV.map((k) => [k, process.env[k]]));
  try {
    for (const k of CONTROLLED_ENV) delete process.env[k];
    Object.assign(process.env, vars);
    return fn();
  } finally {
    for (const k of CONTROLLED_ENV) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
}
/** ウィジェット・Watch の印（AW-06）は外す：Expo 自身の読み取りが plugin（@bacons/apple-targets）を探すので、入れていない環境で落ちる。印の試験は src/config/apple-targets-config.test.mjs */
const APPLE_MARKS = ['TABIRATE_APPLE_COMPANION', 'TABIRATE_SHARE_EXTENSION'];
/** eas.json の profile の env（`extends` の先の env に重ねる） */
function profileEnv(name) {
  const p = EAS[name];
  const env = { ...(p.extends ? profileEnv(p.extends) : {}), ...(p.env ?? {}) };
  for (const mark of APPLE_MARKS) delete env[mark];
  return env;
}
/** EAS の Build と同じ env（profile の env と EAS_BUILD_PROFILE） */
const buildEnv = (name) => ({ ...profileEnv(name), EAS_BUILD_PROFILE: name });

const dynamic = require('../../app.config.js');
const { getConfig } = require('@expo/config');
/** Expo 自身の読み取り：app.json に app.config.js を重ねた、解決後の設定（`expo config` と同じ道） */
const expoResolved = (vars) => withEnv(vars, () => getConfig(ROOT, { skipSDKVersionRequirement: true }).exp);

/** 本物の app.config.js を、公開フラグの写しを差し替えて読み直す（ファイルは書かない。終わったら require のキャッシュを元へ戻す） */
function loadAppConfigWithFlagCopy(copy) {
  const jsonPath = require.resolve('../../src/config/multilingual-ui-flag.json');
  const configPath = require.resolve('../../app.config.js');
  const savedJson = require.cache[jsonPath];
  const savedConfig = require.cache[configPath];
  try {
    require.cache[jsonPath] = { id: jsonPath, filename: jsonPath, loaded: true, exports: copy, children: [], paths: [] };
    delete require.cache[configPath];
    return require(configPath);
  } finally {
    if (savedJson === undefined) delete require.cache[jsonPath];
    else require.cache[jsonPath] = savedJson;
    if (savedConfig === undefined) delete require.cache[configPath];
    else require.cache[configPath] = savedConfig;
  }
}

test('(W1) 写しの値は TS の定数と同じ・形は真偽値1つだけ・app.config.js は写しを1か所で読む・app.json に locales も CFBundleAllowMixedLocalizations も無い', () => {
  const copy = JSON.parse(read(...FLAG_COPY_PATH));
  deepEqual(Object.keys(copy), ['SHOW_MULTILINGUAL_UI'], '写しのキーは SHOW_MULTILINGUAL_UI だけ');
  equal(typeof copy.SHOW_MULTILINGUAL_UI, 'boolean', '写しの値は true か false（文字列にしない）');
  equal(
    copy.SHOW_MULTILINGUAL_UI,
    TS_FLAG.value,
    `写し（src/config/multilingual-ui-flag.json）が src/config/feature-flags.ts の SHOW_MULTILINGUAL_UI と食い違っている。フラグを変える時は写しも同じ値にする（権限の文の13言語は、このフラグが真の時に本番の Build へ入る）`,
  );
  const code = stripComments(read('app.config.js'));
  equal((code.match(/require\('[^']*multilingual-ui-flag\.json'\)/g) ?? []).length, 1, '写しを読むのは1か所だけ');
  ok(/const MULTILINGUAL_UI_FLAG = require\('\.\/src\/config\/multilingual-ui-flag\.json'\)\.SHOW_MULTILINGUAL_UI;/.test(code), '写しの SHOW_MULTILINGUAL_UI を読む（値の直書きにしない）');
  equal((code.match(/MULTILINGUAL_UI_FLAG/g) ?? []).length, 2, 'その値を使うのは判定の1か所だけ');
  // app.json：locales は書かない（app.config.js が条件つきで足す）・CFBundleAllowMixedLocalizations も書かない（`locales` と一緒に app.config.js が足す）
  equal(APP.expo.locales, undefined);
  equal((read('app.json').match(/"locales"/g) ?? []).length, 0, 'app.json に locales の記述は無い');
  equal(APP.expo.ios.infoPlist.CFBundleAllowMixedLocalizations, undefined);
  equal((code.match(/CFBundleAllowMixedLocalizations/g) ?? []).length, 1, 'app.config.js で足すのは、locales を足す関数の 1 か所だけ');
});

test('(W2) 足す条件の真理値表：公開フラグが真、または開発の版の環境（言語のメニューの印が "1"・開発専用アプリの印が空でない）。フラグが真偽値でなければ止まる', () => {
  const menus = [undefined, '', '0', 'true', '1'];
  const variants = [undefined, '', 'dev-isolated'];
  for (const showMultilingualUi of [false, true]) {
    for (const menu of menus) {
      for (const variant of variants) {
        const env = {};
        if (menu !== undefined) env.TABIRATE_IOS_LANGUAGE_MENU = menu;
        if (variant !== undefined) env.TABIRATE_APP_VARIANT = variant;
        const dev = menu === '1' || variant === 'dev-isolated';
        const label = `flag=${showMultilingualUi} menu=${JSON.stringify(menu)} variant=${JSON.stringify(variant)}`;
        equal(dynamic.isDevelopmentBuild(env), dev, label);
        equal(dynamic.shouldAddPermissionLocales({ env, showMultilingualUi }), showMultilingualUi || dev, label);
      }
    }
  }
  // 他の環境変数（EAS の profile 名・NODE_ENV・QA の変数）は条件に効かない
  const noise = { EAS_BUILD_PROFILE: 'development', NODE_ENV: 'development', EXPO_PUBLIC_PRO_PLUS_QA: '1', EXPO_PUBLIC_AI_GATEWAY_QA_URL: 'https://example.invalid' };
  equal(dynamic.shouldAddPermissionLocales({ env: noise, showMultilingualUi: false }), false);
  // 公開フラグが真偽値でなければ、黙って無効にも有効にもしない
  for (const bad of [undefined, null, 'true', 'false', 1, 0, {}]) {
    throws(() => dynamic.shouldAddPermissionLocales({ env: {}, showMultilingualUi: bad }), /true か false/, String(bad));
  }
});

test('(W3) Expo 自身の読み取り（getConfig）で eas.json の各 profile の env を解く：13言語が出るのは「公開フラグが真」か development・development-isolated だけ（本番・preview・Pro+ の検証用は、フラグが偽の間は出ない）', () => {
  // profile は全部、開発の版か本番相当のどちらかに分けてある（新しい profile を足したら、ここで分類する）
  deepEqual([...ALL_PROFILES].sort(), [...DEV_PROFILES, ...RELEASE_PROFILES].sort());
  for (const name of ALL_PROFILES) {
    const exp = expoResolved(buildEnv(name));
    if (ISOLATED_PROFILES.includes(name)) {
      deepEqual(exp.locales, DEV_ISOLATED_LOCALES, name);
    } else if (TS_FLAG.value || DEV_PROFILES.includes(name)) {
      deepEqual(exp.locales, EXPECTED_LOCALES, name);
      deepEqual(checkLocalesWiring({ appJson: exp, langs: LANGS, fileExists }), [], name);
    } else {
      equal(exp.locales, undefined, `${name}：本番相当の Build は言語を宣言しない（GX-02 の守り）`);
    }
  }
  // 印も profile も無い（手元の expo start・prebuild）：公開フラグ次第
  const bare = expoResolved({});
  if (TS_FLAG.value) deepEqual(bare.locales, EXPECTED_LOCALES);
  else equal(bare.locales, undefined);
  // 開発の版は、言語のメニューの印と同時にだけ出る（印が無い開発以外の profile に、開発の印が無い）
  for (const name of RELEASE_PROFILES) {
    equal(profileEnv(name).TABIRATE_IOS_LANGUAGE_MENU, undefined, name);
    equal(profileEnv(name).TABIRATE_APP_VARIANT, undefined, name);
  }
  for (const name of DEV_PROFILES) equal(profileEnv(name).TABIRATE_IOS_LANGUAGE_MENU, '1', name);
});

test('(W4) 公開フラグが真の時（写しを差し替えて、本物の app.config.js の関数を通す）：どの profile でも13言語。偽なら開発の版だけ。真偽値でない写しは止まる', () => {
  const on = loadAppConfigWithFlagCopy({ SHOW_MULTILINGUAL_UI: true });
  const off = loadAppConfigWithFlagCopy({ SHOW_MULTILINGUAL_UI: false });
  // 差し替えても、元の app.config.js・写しは元のまま
  equal(require('../../app.config.js'), dynamic);
  for (const name of ALL_PROFILES) {
    const base = clone(APP.expo);
    const out = withEnv(buildEnv(name), () => on({ config: base }));
    if (ISOLATED_PROFILES.includes(name)) deepEqual(out.locales, DEV_ISOLATED_LOCALES, `フラグが真：${name}`);
    else {
      deepEqual(out.locales, EXPECTED_LOCALES, `フラグが真：${name}`);
      deepEqual(checkLocalesWiring({ appJson: out, langs: LANGS, fileExists }), [], name);
    }
    deepEqual(base, APP.expo, `${name}：元の設定を書き換えない`);
    const offOut = withEnv(buildEnv(name), () => off({ config: clone(APP.expo) }));
    if (DEV_PROFILES.includes(name)) deepEqual(offOut.locales, ISOLATED_PROFILES.includes(name) ? DEV_ISOLATED_LOCALES : EXPECTED_LOCALES, `フラグが偽・開発の版：${name}`);
    else equal(offOut.locales, undefined, `フラグが偽・本番相当：${name}`);
  }
  // 印も profile も無い時も、フラグが真なら入る・偽なら入らない
  deepEqual(withEnv({}, () => on({ config: clone(APP.expo) })).locales, EXPECTED_LOCALES);
  equal(withEnv({}, () => off({ config: clone(APP.expo) })).locales, undefined);
  // 偽で印が無ければ、app.json のまま（印を外す plugin のほかは何も足さない）
  deepEqual(withEnv({}, () => off({ config: clone(APP.expo) })), appWithLocalOnly);
  // 写しが真偽値でなければ止める（打ち間違いで黙って無効にしない）
  for (const bad of ['true', 'false', 1, null, undefined]) {
    const broken = loadAppConfigWithFlagCopy({ SHOW_MULTILINGUAL_UI: bad });
    throws(() => withEnv({}, () => broken({ config: clone(APP.expo) })), /true か false/, String(bad));
  }
});

test('(W5) Expo 自身の読み取り（@expo/config-plugins の getResolvedLocalesAsync）：iOS に権限の文の8キーとアプリの名前・Android には何も出ない（権限の文が Android の strings.xml に漏れない）', async () => {
  const { getResolvedLocalesAsync } = require('@expo/config-plugins/build/utils/locales.js');
  const { strings } = deriveExpectedStrings(APP);
  equal(Object.keys(strings).length, 8);
  const flagOn = loadAppConfigWithFlagCopy({ SHOW_MULTILINGUAL_UI: true });
  const resolved = {
    development: expoResolved(buildEnv('development')),
    'development-isolated': expoResolved(buildEnv('development-isolated')),
    'フラグが真の本番': withEnv(buildEnv('production'), () => flagOn({ config: clone(APP.expo) })),
  };
  for (const [label, exp] of Object.entries(resolved)) {
    const ios = await getResolvedLocalesAsync(ROOT, exp.locales, 'ios');
    const android = await getResolvedLocalesAsync(ROOT, exp.locales, 'android');
    deepEqual(Object.keys(ios.localesMap), LANGS, label);
    deepEqual(Object.keys(ios.localizableStringsIOS), [], `${label}：Localizable.strings は作らない`);
    for (const l of LANGS) {
      deepEqual(Object.keys(ios.localesMap[l]).sort(), ['CFBundleDisplayName', ...Object.keys(strings)].sort(), `${label} ${l}: iOS のキー`);
      const file = label === 'development-isolated' ? DEV_ISOLATED_LOCALES[l] : JSON.parse(read('locales', 'ios', `${l}.json`));
      deepEqual(ios.localesMap[l], file.ios, `${label} ${l}: iOS の中身`);
      deepEqual(android.localesMap[l], {}, `${label} ${l}: Android には何も出ない`);
      // InfoPlist.strings の1行（@expo/config-plugins の Locales.js の writeStringsFile と同じ形・エスケープなし）が、1行で、引用符の中に収まる
      for (const [k, v] of Object.entries(ios.localesMap[l])) {
        const line = `${k} = "${v}";`;
        equal(line.split('\n').length, 1, `${l} ${k}: 1行`);
        equal((line.match(/"/g) ?? []).length, 2, `${l} ${k}: 引用符は前後の2つだけ`);
      }
    }
    // ja の iOS の文は app.json の日本語の文と同じ（今の利用者に見える文）
    const { CFBundleDisplayName: _name, ...permissions } = ios.localesMap.ja;
    deepEqual(permissions, strings, `${label}：ja の文は app.json の日本語の文と同じ`);
  }
});

test('(W6) 足すのは locales と CFBundleAllowMixedLocalizations だけ：Bundle ID・版・権限の plugin の引数（日本語の文）・ほかの infoPlist を変えない。入力を書き換えない。app.json に locales があれば止まる', () => {
  const permissionPlugins = ['expo-camera', 'expo-image-picker', 'expo-speech-recognition', 'expo-location', 'expo-calendar'];
  const pluginOf = (config, name) => (config.plugins ?? []).find((p) => (Array.isArray(p) ? p[0] : p) === name);
  const flagOn = loadAppConfigWithFlagCopy({ SHOW_MULTILINGUAL_UI: true });
  const cases = [
    ['フラグが真の本番', () => withEnv(buildEnv('production'), () => flagOn({ config: clone(APP.expo) })), 'com.estep.travelratecamera'],
    ['development', () => withEnv(buildEnv('development'), () => dynamic({ config: clone(APP.expo) })), 'com.estep.travelratecamera'],
    ['development-isolated', () => withEnv(buildEnv('development-isolated'), () => dynamic({ config: clone(APP.expo) })), 'com.estep.travelratecamera.dev'],
  ];
  for (const [label, run, bundleId] of cases) {
    const out = run();
    deepEqual(out.locales, label === 'development-isolated' ? DEV_ISOLATED_LOCALES : EXPECTED_LOCALES, label);
    equal(out.ios.bundleIdentifier, bundleId, `${label}：Bundle ID`);
    equal(out.version, APP.expo.version, `${label}：版`);
    equal(out.version, '1.0.0');
    deepEqual(out.android, APP.expo.android, `${label}：Android の設定（権限の有無）`);
    deepEqual(out.ios.infoPlist.ITSAppUsesNonExemptEncryption, false);
    equal(out.ios.infoPlist.CFBundleAllowMixedLocalizations, true, `${label}：locales と一緒に立てる`);
    // app.config.js は infoPlist に権限の文を足さない（足すと app.json だけを見る検査の外になる）
    const usageKeys = (plist) => Object.entries(plist).filter(([k]) => /UsageDescription$/.test(k));
    deepEqual(usageKeys(out.ios.infoPlist), usageKeys(APP.expo.ios.infoPlist), label);
    for (const name of permissionPlugins) deepEqual(pluginOf(out, name), pluginOf(APP.expo, name), `${label}：${name} の plugin の引数（日本語の文）はそのまま`);
    deepEqual(deriveExpectedStrings(out).strings, deriveExpectedStrings(APP).strings, `${label}：権限の plugin の引数から導く文`);
    deepEqual(deriveExpectedStrings(out).problems, [], label);
  }
  // 足すのはこの 2 つだけ（印の無い本番相当に、公開フラグだけで足す時は、他の所は印を外す plugin のほか app.json と1字も違わない）
  const { locales: _locales, ...rest } = withEnv(buildEnv('production'), () => flagOn({ config: clone(APP.expo) }));
  const mixed = { ...appWithLocalOnly, ios: { ...APP.expo.ios, infoPlist: { ...APP.expo.ios.infoPlist, CFBundleAllowMixedLocalizations: true } } };
  deepEqual(rest, mixed);
  // locales を足さない本番相当は、この値も立てない（今の公開用の設定は変わらない）
  for (const profile of RELEASE_PROFILES) equal(withEnv(buildEnv(profile), () => dynamic({ config: clone(APP.expo) })).ios.infoPlist.CFBundleAllowMixedLocalizations, TS_FLAG.value ? true : undefined, profile);
  // 入力を書き換えない・足す関数は単独でも元を書き換えない
  const base = clone(APP.expo);
  const added = dynamic.withPermissionLocales(base);
  deepEqual(base, APP.expo);
  deepEqual(added.locales, EXPECTED_LOCALES);
  // app.json に locales があれば、条件に関係なく止まる（書くと本番の Build にも入る）
  const withStatic = { ...clone(APP.expo), locales: { ja: './locales/ios/ja.json' } };
  for (const vars of [{}, buildEnv('production'), buildEnv('development')]) {
    throws(() => withEnv(vars, () => dynamic({ config: withStatic })), /locales がある/);
  }
  throws(() => dynamic.withPermissionLocales(withStatic), /locales がある/);
});

test('(W7) 配線の検査（checkLocalesWiring）の壊し方：言語が足りない・13言語以外がある・パスが違う・参照先が無い・locales が無い', () => {
  const dev = expoResolved(buildEnv('development'));
  deepEqual(checkLocalesWiring({ appJson: dev, langs: LANGS, fileExists }), []);
  deepEqual(Object.keys(dev.locales), LANGS, '13言語はアプリの表示言語と同じ並び');
  const mutate = (fn) => {
    const a = clone(dev);
    fn(a.locales);
    return checkLocalesWiring({ appJson: a, langs: LANGS, fileExists });
  };
  ok(mutate((l) => { delete l.fr; }).some((p) => /fr が無い/.test(p)));
  ok(mutate((l) => { l.ru = './locales/ios/ru.json'; }).some((p) => /13言語以外/.test(p)));
  ok(mutate((l) => { l.de = './locales/de.json'; }).some((p) => /expo\.locales\.de/.test(p)));
  ok(mutate((l) => { l.pt = './locales/ios/id.json'; }).some((p) => /expo\.locales\.pt/.test(p)));
  const a = clone(dev);
  delete a.locales;
  ok(checkLocalesWiring({ appJson: a, langs: LANGS, fileExists }).some((p) => /expo\.locales が無い/.test(p)));
  ok(checkLocalesWiring({ appJson: dev, langs: LANGS, fileExists: (rel) => !rel.endsWith('/ko.json') }).some((p) => /参照先のファイルが無い/.test(p)));
});

test('(W8) 本番相当の profile（production・preview・testflight-proplus-qa）に開発の版の印が入っていたら Build を止める（expo.dev の環境変数の誤設定）。EAS の Build でない時・開発の profile では止めない', () => {
  const guard = dynamic.assertNoDevelopmentMarkInReleaseProfile;
  const marks = [
    { TABIRATE_IOS_LANGUAGE_MENU: '1' },
    { TABIRATE_APP_VARIANT: 'dev-isolated' },
    { TABIRATE_IOS_LANGUAGE_MENU: '1', TABIRATE_APP_VARIANT: 'dev-isolated' },
  ];
  const neutral = [{}, { TABIRATE_IOS_LANGUAGE_MENU: '0' }, { TABIRATE_IOS_LANGUAGE_MENU: '' }, { TABIRATE_APP_VARIANT: '' }];
  const base = () => clone(APP.expo);
  for (const name of RELEASE_PROFILES) {
    for (const m of marks) {
      throws(() => guard({ EAS_BUILD_PROFILE: name, ...m }), /開発の版の印/, `${name} ${JSON.stringify(m)}`);
      // 実際の設定の関数が、この守りを process.env で呼ぶ（守りだけ別にあって使われていない、を防ぐ）
      throws(() => withEnv({ ...buildEnv(name), ...m }, () => dynamic({ config: base() })), /開発の版の印/, `設定の関数 ${name} ${JSON.stringify(m)}`);
    }
    for (const n of neutral) guard({ EAS_BUILD_PROFILE: name, ...n });
    // eas.json のそのままの env（開発の印が無い）は止めない
    guard(buildEnv(name));
  }
  // 開発の profile は、開発の印があるのが正しい（eas.json のそのままの env も通る）
  for (const name of DEV_PROFILES) {
    for (const m of marks) guard({ EAS_BUILD_PROFILE: name, ...m });
    guard(buildEnv(name));
  }
  // EAS の Build でない（EAS_BUILD_PROFILE が無い・空。手元の expo start・prebuild）時は、今のまま止めない
  for (const m of marks) {
    guard({ ...m });
    guard({ EAS_BUILD_PROFILE: '', ...m });
  }
  const local = withEnv({ TABIRATE_IOS_LANGUAGE_MENU: '1' }, () => dynamic({ config: base() }));
  deepEqual(local.locales, EXPECTED_LOCALES, '手元で開発の印があれば、今までどおり開発の版として13言語');
  // Expo 自身の読み取りでも、本番の profile に開発の印があれば止まる
  throws(() => expoResolved({ ...buildEnv('production'), TABIRATE_IOS_LANGUAGE_MENU: '1' }), /開発の版の印/);
});
