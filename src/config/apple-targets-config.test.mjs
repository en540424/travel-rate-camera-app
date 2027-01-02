/**
 * AW-06：ウィジェット・Watch・文字盤・共有拡張の設定（app.config.js の印・eas.json・package.json・targets の設定ファイル）。
 * - 印が無い時（本番・preview・Pro+ の検証用・development・手元の起動）は、設定を読んだ結果が、印の仕組みを入れる前と 1 文字も変わらない
 * - 印が在ってよいのは、開発専用アプリ（development-isolated・TABIRATE_APP_VARIANT=dev-isolated）だけ
 * Xcode の設定の出来上がり（target の入れ子・署名）は、ここでは見ない（design/build-prep-2026-12.md の「確かめた事」）。
 */
import { deepEqual, doesNotMatch, equal, match, ok, throws } from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire, register } from 'node:module';
import { test } from 'node:test';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { APPLE_COMPANION_NATIVE, APPLE_EXTERNAL_LINK } = await import('./apple-companion.ts');
const require = createRequire(import.meta.url);
const dynamic = require('../../app.config.js');
const { addSearchPath } = require('../../modules/apple-companion/with-apple-companion.js');
const root = new URL('../../', import.meta.url);
const read = (f) => readFileSync(new URL(f, root), 'utf8').replace(/\r\n/g, '\n');
const appJson = JSON.parse(read('app.json')).expo;
const eas = JSON.parse(read('eas.json')).build;
const pkg = JSON.parse(read('package.json'));
const GROUPS = 'com.apple.security.application-groups';
const PLUGIN = '@bacons/apple-targets';
// 全部の設定に足す、プッシュ通知の印を外す plugin（H-X04）
const LOCAL_ONLY = './modules/local-notifications/with-local-notifications-only.js';
const withLocalOnly = (config) => ({ ...config, plugins: [...config.plugins, LOCAL_ONLY] });
const MARKS = ['TABIRATE_APPLE_COMPANION', 'TABIRATE_SHARE_EXTENSION'];
/** ウィジェット・Watch を入れる profile（同じ DEV旅レート。下は PC の配信なしで動く組み立て） */
const ISOLATED = ['development-isolated', 'standalone-isolated'];
const DEV = { TABIRATE_APP_VARIANT: 'dev-isolated', TABIRATE_IOS_LANGUAGE_MENU: '1' };

/** 環境変数を決めた物だけにして、app.json の設定を読む */
function resolve(vars) {
  const mine = (k) => /^(TABIRATE_|EAS_BUILD|EXPO_PUBLIC_)/.test(k);
  const saved = Object.fromEntries(Object.entries(process.env).filter(([k]) => mine(k)));
  try {
    for (const k of Object.keys(saved)) delete process.env[k];
    Object.assign(process.env, vars);
    return dynamic({ config: structuredClone(appJson) });
  } finally {
    for (const k of Object.keys(process.env).filter(mine)) delete process.env[k];
    Object.assign(process.env, saved);
  }
}
const profileEnv = (name) => ({ ...eas[name].env, EAS_BUILD_PROFILE: name, EAS_BUILD_IOS_BUILD_NUMBER: '99' });

test('印が無い時：設定を読んだ結果が、印の仕組みを入れる前と 1 文字も変わらない', () => {
  // 入れる前の形：印に依らない部分（app.json ＋ 言語のメニュー・権限の文とアプリの名前・開発専用アプリの 3 つの変更）だけで組み立てた物
  const languages = resolve({ TABIRATE_IOS_LANGUAGE_MENU: '1' }).plugins.find((p) => Array.isArray(p) && p[0] === 'expo-localization');
  const locales = resolve({ TABIRATE_IOS_LANGUAGE_MENU: '1' }).locales;
  const flagOn = JSON.parse(read('src/config/multilingual-ui-flag.json')).SHOW_MULTILINGUAL_UI;
  // `locales` を足す時は、`CFBundleAllowMixedLocalizations` も一緒に立つ
  const mixed = { ...appJson.ios, infoPlist: { ...appJson.ios.infoPlist, CFBundleAllowMixedLocalizations: true } };
  // 開発の版では、開発の部品が浮かべる歯車のボタンを出さない（app.config.js の 8）
  const quiet = { ...mixed, infoPlist: { ...appJson.ios.infoPlist, EXDevMenuShowFloatingActionButton: false, CFBundleAllowMixedLocalizations: true } };
  const release = withLocalOnly(flagOn ? { ...appJson, locales, ios: mixed } : appJson);
  const development = withLocalOnly({ ...appJson, plugins: appJson.plugins.map((p) => (p === 'expo-localization' ? languages : p)), locales, ios: quiet });
  // 開発専用アプリは、どの言語でも開発の版の名前にする（H-W7・withVariantDisplayName）
  const named = Object.fromEntries(Object.entries(locales).map(([lang, file]) => [lang, { ios: { ...JSON.parse(read(file)).ios, CFBundleDisplayName: 'DEV旅レート' } }]));
  const isolated = {
    ...development, locales: named, scheme: 'travelratecameraappdev', extra: { ...appJson.extra, appVariant: 'dev-isolated' },
    ios: { ...mixed, bundleIdentifier: 'com.estep.travelratecamera.dev', infoPlist: { ...appJson.ios.infoPlist, CFBundleDisplayName: 'DEV旅レート', EXDevMenuShowFloatingActionButton: false, CFBundleAllowMixedLocalizations: true } },
  };
  const expected = { production: release, preview: release, 'testflight-proplus-qa': release, development };
  deepEqual(Object.keys(eas).sort(), [...Object.keys(expected), ...ISOLATED].sort(), 'profile が増えたら、ここにも足す');
  for (const [name, want] of Object.entries(expected)) {
    equal(JSON.stringify(resolve(profileEnv(name))), JSON.stringify(want), name);
    for (const mark of MARKS) equal(eas[name].env?.[mark], undefined, `${name} は印を持たない`);
  }
  equal(JSON.stringify(resolve({})), JSON.stringify(release), '環境変数なし');
  equal(JSON.stringify(resolve(DEV)), JSON.stringify(isolated), '手元の開発サーバー（start-dev-isolated.mjs）');
  for (const off of ['', '0']) equal(JSON.stringify(resolve({ TABIRATE_APPLE_COMPANION: off, TABIRATE_SHARE_EXTENSION: off })), JSON.stringify(release));
  for (const mark of MARKS) ok(!read('scripts/start-dev-isolated.mjs').includes(mark) && !read('app.json').includes(mark), mark);
});

test('印が在る時：開発専用アプリに、plugin 2 つ・App Group・Info.plist の値・Build 番号だけを足す', () => {
  const group = APPLE_COMPANION_NATIVE.appGroups['dev-isolated'];
  const out = resolve(profileEnv('development-isolated'));
  const before = resolve(DEV);
  deepEqual(out.plugins, [...before.plugins, [PLUGIN, { match: '{widgets,watch-widgets,watch}' }], './modules/apple-companion/with-apple-companion.js']);
  deepEqual(out.ios.entitlements, { [GROUPS]: [group] });
  equal(out.ios.infoPlist.TabirateAppGroup, group);
  equal(out.ios.buildNumber, '99');
  // 足した物を外すと、前と同じ
  const { entitlements: _e, buildNumber: _b, ...ios } = out.ios;
  const { TabirateAppGroup: _g, ...infoPlist } = ios.infoPlist;
  deepEqual({ ...out, plugins: out.plugins.slice(0, -2), ios: { ...ios, infoPlist } }, before);
  // PC の要らない組み立ても、読んだ結果は同じ（違うのは eas.json の組み方と、JS に入る印だけ）
  equal(JSON.stringify(resolve(profileEnv('standalone-isolated'))), JSON.stringify(out));
  // Build 番号が渡っていない時は足さない（plugin の既定は 1）
  equal('buildNumber' in resolve({ ...DEV, TABIRATE_APPLE_COMPANION: '1' }).ios, false);
});

test('共有拡張：印は今どの profile にも無い（13 言語の公開と同時：Human 決定 28）。在る時だけ、同じ 1 回の登録に加わる', () => {
  for (const [name, p] of Object.entries(eas)) equal(p.env?.TABIRATE_SHARE_EXTENSION, undefined, name);
  const out = resolve({ ...DEV, TABIRATE_APPLE_COMPANION: '1', TABIRATE_SHARE_EXTENSION: '1' });
  // plugin は 2 回登録すると、読み書きの部品が重なって止まる（5.0.0）。1 つの match にまとめる
  deepEqual(out.plugins.filter((p) => p === PLUGIN || p[0] === PLUGIN), [[PLUGIN, { match: '{widgets,watch-widgets,watch,share}' }]]);
  throws(() => resolve({ ...DEV, TABIRATE_SHARE_EXTENSION: '1' }), /TABIRATE_APPLE_COMPANION=1 も要る/);
});

test('並び：watch-widgets は watch より前（逆だと、Watch アプリでなく iPhone のアプリに入る）', () => {
  const dirs = dynamic.appleTargetDirs({ TABIRATE_APP_VARIANT: 'dev-isolated', TABIRATE_APPLE_COMPANION: '1', TABIRATE_SHARE_EXTENSION: '1' });
  ok(dirs.indexOf('watch-widgets') < dirs.indexOf('watch'));
  for (const dir of dirs) ok(existsSync(new URL(`targets/${dir}/expo-target.config.js`, root)), dir);
});

test('取り違え：開発専用アプリでない時・ほかの profile・知らない値では Build を止める', () => {
  for (const mark of MARKS) {
    for (const name of ['production', 'preview', 'testflight-proplus-qa', 'development']) throws(() => resolve({ ...profileEnv(name), [mark]: '1' }), /development-isolated/, `${name} ${mark}`);
    throws(() => resolve({ [mark]: '1' }), /development-isolated/);
    throws(() => resolve({ ...DEV, TABIRATE_APPLE_COMPANION: '1', [mark]: '1', EAS_BUILD_PROFILE: 'some-new-profile' }), /development-isolated/);
    for (const value of ['true', 'yes', ' 1']) throws(() => resolve({ ...DEV, [mark]: value }), /値が分からない/);
  }
});

test('eas.json：印は DEV旅レートの 2 つの profile だけ・どちらも内部だけに配る', () => {
  for (const [name, p] of Object.entries(eas)) equal(p.env?.TABIRATE_APPLE_COMPANION, ISOLATED.includes(name) ? '1' : undefined, name);
  for (const name of ISOLATED) {
    equal(eas[name].distribution, 'internal');
    equal(eas[name].env.TABIRATE_APP_VARIANT, 'dev-isolated');
  }
});

test('package.json：版を 1 つに固定・plugin が持つ iPhone の部品は、どの Build にも自動で入れない', () => {
  match(pkg.dependencies[PLUGIN], /^\d+\.\d+\.\d+$/);
  const lock = JSON.parse(read('package-lock.json')).packages;
  equal(lock[''].dependencies[PLUGIN], pkg.dependencies[PLUGIN]);
  equal(lock[`node_modules/${PLUGIN}`].version, pkg.dependencies[PLUGIN]);
  ok(pkg.expo.autolinking.exclude.includes(PLUGIN));
  // plugin のコードが、宣言せずに読む 2 つ
  match(lock['node_modules/chalk'].version, /^4\./);
  ok(lock['node_modules/@expo/plist']);
});

test('橋渡しの部品：modules/ の直下では見つからない形で置き、Podfile の 1 か所だけを直してつなぐ', () => {
  // Expo が自動で探すのは `modules/<名前>/expo-module.config.json`。直下に在ると、印に関わらず本番の Build にも入る
  ok(!existsSync(new URL('modules/apple-companion/expo-module.config.json', root)));
  ok(!existsSync(new URL('modules/apple-companion/package.json', root)));
  ok(!readdirSync(new URL('modules/apple-companion/', root)).some((n) => n.endsWith('.podspec')));
  const module = JSON.parse(read('modules/apple-companion/tabirate-apple-companion/expo-module.config.json'));
  deepEqual(module.platforms, ['apple']);
  const podfile = "target 'app' do\n  use_expo_modules!\n\n  config = use_native_modules!(config_command)\nend\n";
  equal(addSearchPath(podfile), podfile.replace('use_expo_modules!', "use_expo_modules!(searchPaths: [File.expand_path('../modules/apple-companion', __dir__)])"));
  throws(() => addSearchPath("target 'app' do\nend\n"), /想定と違う/);
  throws(() => addSearchPath(`${podfile}${podfile}`), /想定と違う/);
  throws(() => addSearchPath(addSearchPath(podfile)), /想定と違う/);
});

// ─── targets の設定ファイル ────────────────────────────────────────────────────

const TARGETS = {
  widgets: { type: 'widget', name: 'TabirateWidgets', bundleIdentifier: '.widgets', deploymentTarget: '16.4' },
  watch: { type: 'watch', name: 'TabirateWatch', bundleIdentifier: '.watchkitapp', deploymentTarget: '10.0', icon: '../../assets/images/icon.png' },
  'watch-widgets': { type: 'watch-widget', name: 'TabirateWatchWidgets', bundleIdentifier: '.watchkitapp.widgets', deploymentTarget: '10.0' },
};

test('expo-target.config.js：種類・ID・下限の版・App Group・名前。本体に App Group が無ければ止める', () => {
  for (const [dir, want] of Object.entries(TARGETS)) {
    const config = require(`../../targets/${dir}/expo-target.config.js`);
    const app = resolve({ ...DEV, TABIRATE_APPLE_COMPANION: '1' });
    const entitlements = { [GROUPS]: [APPLE_COMPANION_NATIVE.appGroups['dev-isolated']] };
    deepEqual(config(app), { ...want, displayName: 'DEV旅レート', entitlements }, dir);
    if (want.icon) ok(existsSync(new URL(`targets/${dir}/${want.icon}`, root)));
    throws(() => config(resolve(DEV)), /App Group/, dir);
    // 公開の版の ID でも、同じ決まりで公開の版の App Group になる（公開用に入れる日のため）
    const prod = { ...appJson, ios: { ...appJson.ios, entitlements: { [GROUPS]: [APPLE_COMPANION_NATIVE.appGroups.prod] } } };
    deepEqual(config(prod), { ...want, displayName: appJson.name, entitlements: prod.ios.entitlements }, dir);
  }
});

test('Info.plist：App Group の名前は bundle の ID から作り、Swift が末尾を外すと本体の App Group になる', () => {
  const store = read('apple-shared/Kit/TabirateStore.swift');
  match(store, /static let infoKey = "TabirateAppGroup"/);
  match(store, /value\.hasPrefix\("group\."\)/);
  match(store, /String\(value\.dropLast\(suffix\.count\)\)/);
  for (const [dir, { bundleIdentifier: suffix }] of Object.entries(TARGETS)) {
    const plist = read(`targets/${dir}/Info.plist`).replace(/<!--[\s\S]*?-->/g, '').replace(/>\s+</g, '><');
    ok(plist.includes('<key>TabirateAppGroup</key><string>group.$(PRODUCT_BUNDLE_IDENTIFIER)</string>'), dir);
    if (dir === 'watch') ok(plist.includes('<key>WKApplication</key><true/>'));
    else ok(plist.includes('<key>NSExtensionPointIdentifier</key><string>com.apple.widgetkit-extension</string>'), dir);
    for (const [variant, id] of [['prod', appJson.ios.bundleIdentifier], ['dev-isolated', 'com.estep.travelratecamera.dev']]) {
      equal(`group.${id}${suffix}`.slice(0, -suffix.length), APPLE_COMPANION_NATIVE.appGroups[variant]);
    }
  }
  // 射影がまだ無い時の scheme も、App Group の名前から決まる
  ok(store.includes(`appGroup.hasSuffix(".dev") ? "${APPLE_EXTERNAL_LINK.schemes['dev-isolated']}" : "${APPLE_EXTERNAL_LINK.schemes.prod}"`));
});

test('target のフォルダーに説明の文書を置かない（Info.plist と設定ファイルのほかは、全部 target に入る）', () => {
  for (const dir of Object.keys(TARGETS)) {
    for (const name of readdirSync(new URL(`targets/${dir}/`, root), { recursive: true })) doesNotMatch(String(name), /\.(md|txt|test\.\w+|patch)$/, dir);
  }
});
