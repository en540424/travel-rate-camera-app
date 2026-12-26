/**
 * 言語別のアプリの名前（H-W7＝A）。iOS の InfoPlist.strings の CFBundleDisplayName は Info.plist の値より優先される。
 * - 日本語・英語・韓国語・簡体字・繁体字はその言葉、ほかの 8 言語は英語の「Travel Rate Camera」。アプリの中の名前（辞書の `app.name`）と同じ
 * - 開発専用のアプリ（DEV旅レート）は、どの言語でも開発の版の名前（同じ iPhone に並べて入れるため）
 * - 多言語の公開フラグが偽の本番相当の Build は `locales` が無い＝名前も権限の文も変わらない
 * 実機のホーム画面の表示（途中で切れるか）は、ここでは確かめない（TEST_CHECKLIST.md）。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire, register } from 'node:module';
import { dirname, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

globalThis.__DEV__ = false;
register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { APP_LANGUAGES } = await import('../i18n/i18n-core.ts');

const require = createRequire(import.meta.url);
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const json = (rel) => JSON.parse(readFileSync(resolve(ROOT, rel), 'utf8'));
const APP = json('app.json').expo;
const EAS = json('eas.json').build;
const { getConfig } = require('@expo/config');
const { getResolvedLocalesAsync } = require('@expo/config-plugins/build/utils/locales.js');

const ENGLISH = 'Travel Rate Camera';
const NAMES = { ja: '旅レートカメラ', en: ENGLISH, ko: '여행 환율 카메라', 'zh-Hans': '旅行汇率相机', 'zh-Hant': '旅遊匯率相機', th: ENGLISH, es: ENGLISH, fr: ENGLISH, de: ENGLISH, pt: ENGLISH, id: ENGLISH, vi: ENGLISH, it: ENGLISH };
const DEV_NAME = 'DEV旅レート';

/** profile の環境変数は全部消してから入れる（ウィジェットなどの印を、次の profile へ持ち込まない） */
const isProfileKey = (k) => /^(TABIRATE_|EAS_BUILD|EXPO_PUBLIC_)/.test(k);
function withEnv(vars, fn) {
  const clear = () => Object.keys(process.env).filter(isProfileKey).forEach((k) => delete process.env[k]);
  const saved = Object.fromEntries(Object.entries(process.env).filter(([k]) => isProfileKey(k)));
  try {
    clear();
    Object.assign(process.env, vars);
    return fn();
  } finally {
    clear();
    Object.assign(process.env, saved);
  }
}
const profileEnv = (name) => ({ ...(EAS[name].extends ? profileEnv(EAS[name].extends) : {}), ...(EAS[name].env ?? {}) });
/** Expo 自身の読み取り（app.json に app.config.js を重ねた設定） */
const resolved = (name) => withEnv({ ...profileEnv(name), EAS_BUILD_PROFILE: name }, () => getConfig(ROOT, { skipSDKVersionRequirement: true }).exp);
/** Build の時に InfoPlist.strings になる名前（言語 → CFBundleDisplayName） */
async function localizedNames(exp) {
  const { localesMap } = await getResolvedLocalesAsync(ROOT, exp.locales, 'ios');
  return Object.fromEntries(Object.entries(localesMap).map(([l, v]) => [l, v.CFBundleDisplayName]));
}

test('言語のファイルの名前は、決まりのとおりで、辞書の app.name と同じ（13 言語）', async () => {
  deepEqual(Object.keys(NAMES), [...APP_LANGUAGES]);
  for (const lang of APP_LANGUAGES) {
    const file = json(`locales/ios/${lang}.json`);
    equal(file.ios.CFBundleDisplayName, NAMES[lang], lang);
    const dict = readFileSync(resolve(ROOT, `src/i18n/dict/${lang}.ts`), 'utf8');
    equal(/^\s*'app\.name': '([^']+)',/m.exec(dict)?.[1], file.ios.CFBundleDisplayName, `${lang}: アプリの中の名前とホーム画面の名前`);
    equal(file.android, undefined, `${lang}: Android には出さない`);
  }
  // 日本語の名前は app.json の name と同じ（今の利用者に見える名前を変えない）
  equal(NAMES.ja, APP.name);
});

test('本番相当の Build：公開フラグが偽の間は locales が付かない＝ホーム画面の名前は変わらない。真なら 13 言語の名前が入る', async () => {
  const published = json('src/config/multilingual-ui-flag.json').SHOW_MULTILINGUAL_UI;
  for (const name of ['production', 'preview', 'testflight-proplus-qa']) {
    const exp = resolved(name);
    equal(exp.ios.infoPlist.CFBundleDisplayName, undefined, name);
    if (published) deepEqual(await localizedNames(exp), NAMES, name);
    else equal(exp.locales, undefined, name);
  }
});

test('開発の版（正式の Bundle ID）には、13 言語の名前が入る', async () => {
  deepEqual(await localizedNames(resolved('development')), NAMES);
});

test('開発専用のアプリ（DEV旅レート）は、どの言語でも開発の版の名前。権限の文は development と同じ。文のファイルは書き換えない', async () => {
  const before = APP_LANGUAGES.map((l) => readFileSync(resolve(ROOT, `locales/ios/${l}.json`), 'utf8'));
  const dev = resolved('development-isolated');
  equal(dev.ios.infoPlist.CFBundleDisplayName, DEV_NAME);
  deepEqual(await localizedNames(dev), Object.fromEntries(APP_LANGUAGES.map((l) => [l, DEV_NAME])));
  const mine = await getResolvedLocalesAsync(ROOT, dev.locales, 'ios');
  const normal = await getResolvedLocalesAsync(ROOT, resolved('development').locales, 'ios');
  const withoutName = (map) => Object.fromEntries(Object.entries(map).map(([l, { CFBundleDisplayName: _n, ...rest }]) => [l, rest]));
  deepEqual(withoutName(mine.localesMap), withoutName(normal.localesMap));
  ok(Object.keys(mine.localesMap.ja).length > 1);
  deepEqual((await getResolvedLocalesAsync(ROOT, dev.locales, 'android')).localesMap, Object.fromEntries(APP_LANGUAGES.map((l) => [l, {}])));
  // 同じ process の中で、次の解決が正式の名前のまま
  deepEqual(await localizedNames(resolved('development')), NAMES);
  deepEqual(APP_LANGUAGES.map((l) => readFileSync(resolve(ROOT, `locales/ios/${l}.json`), 'utf8')), before);
});
