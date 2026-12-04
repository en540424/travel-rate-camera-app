/**
 * iOS の権限の理由の文：`expo.locales` の配線の試験（GX-17p commit ②・2026-12-04）。
 * `app.json` の `expo.locales` が 13 言語を `locales/ios/<言語>.json` へ向け、参照先が全部在り、`app.config.js` を通しても残り、
 * Expo 自身の読み取り（`@expo/config-plugins` の `getResolvedLocalesAsync`）で iOS に7キー・Android に何も出ない事を固定する。
 * 文の中身の検査は `permission-strings.test.mjs`。実機の表示は Build で確かめる（TEST_CHECKLIST #149）。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire, register } from 'node:module';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { checkLocalesWiring, deriveExpectedStrings, localeFilePath } from '../../scripts/i18n/permission-strings-core.mjs';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { APP_LANGUAGES } = await import('./i18n-core.ts');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const require = createRequire(import.meta.url);
const LANGS = [...APP_LANGUAGES];
const APP_TEXT = fs.readFileSync(path.join(ROOT, 'app.json'), 'utf8');
const APP_JSON = JSON.parse(APP_TEXT);
const clone = (x) => JSON.parse(JSON.stringify(x));
const fileExists = (rel) => fs.existsSync(path.join(ROOT, rel));

test('(W1) app.json の expo.locales：13言語（アプリの表示言語と同じ並び）・参照先は locales/ios/<言語>.json・全部在る・1か所だけ', () => {
  deepEqual(checkLocalesWiring({ appJson: APP_JSON, langs: LANGS, fileExists }), []);
  deepEqual(Object.keys(APP_JSON.expo.locales), LANGS);
  for (const l of LANGS) equal(APP_JSON.expo.locales[l], `./locales/ios/${l}.json`);
  equal((APP_TEXT.match(/"locales"/g) ?? []).length, 1, 'locales の記述は1か所だけ');
  // アプリ名（CFBundleDisplayName）の言語別は入れない（T49＝Human の決め）
  for (const l of LANGS) ok(!fs.readFileSync(path.join(ROOT, 'locales', 'ios', `${l}.json`), 'utf8').includes('CFBundleDisplayName'), l);
  // plugin の引数の日本語の文は消さない・変えない（locales は足すだけ）
  const { strings } = deriveExpectedStrings(APP_JSON);
  equal(strings.NSCameraUsageDescription, 'カメラで値札やメニューを読み取り、円換算や翻訳に使用します');
  equal(Object.keys(strings).length, 7);
  // 設定の他の所は変えていない（Bundle ID・版）
  equal(APP_JSON.expo.ios.bundleIdentifier, 'com.estep.travelratecamera');
  equal(APP_JSON.expo.version, '1.0.0');
});

test('(W2) 配線の検査の壊し方：言語が足りない・13言語以外がある・パスが違う・参照先が無い・locales が無い', () => {
  const mutate = (fn) => {
    const a = clone(APP_JSON);
    fn(a.expo.locales);
    return checkLocalesWiring({ appJson: a, langs: LANGS, fileExists });
  };
  ok(mutate((l) => { delete l.fr; }).some((p) => /fr が無い/.test(p)));
  ok(mutate((l) => { l.ru = './locales/ios/ru.json'; }).some((p) => /13言語以外/.test(p)));
  ok(mutate((l) => { l.de = './locales/de.json'; }).some((p) => /expo\.locales\.de/.test(p)));
  ok(mutate((l) => { l.pt = './locales/ios/id.json'; }).some((p) => /expo\.locales\.pt/.test(p)));
  const a = clone(APP_JSON);
  delete a.expo.locales;
  ok(checkLocalesWiring({ appJson: a, langs: LANGS, fileExists }).some((p) => /expo\.locales が無い/.test(p)));
  ok(checkLocalesWiring({ appJson: APP_JSON, langs: LANGS, fileExists: (rel) => rel !== localeFilePath('ko') }).some((p) => /参照先のファイルが無い/.test(p)));
});

test('(W3) app.config.js を通しても locales が残る（言語メニューの印・開発専用アプリの印・両方・どちらも無し）。元の設定を書き換えない', () => {
  const dynamic = require('../../app.config.js');
  const saved = { m: process.env.TABIRATE_IOS_LANGUAGE_MENU, v: process.env.TABIRATE_APP_VARIANT, p: process.env.EAS_BUILD_PROFILE };
  try {
    delete process.env.EAS_BUILD_PROFILE;
    for (const [menu, variant] of [[undefined, undefined], ['1', undefined], [undefined, 'dev-isolated'], ['1', 'dev-isolated']]) {
      if (menu === undefined) delete process.env.TABIRATE_IOS_LANGUAGE_MENU;
      else process.env.TABIRATE_IOS_LANGUAGE_MENU = menu;
      if (variant === undefined) delete process.env.TABIRATE_APP_VARIANT;
      else process.env.TABIRATE_APP_VARIANT = variant;
      const base = clone(APP_JSON.expo);
      const out = dynamic({ config: base });
      deepEqual(out.locales, APP_JSON.expo.locales, `menu=${menu} variant=${variant}`);
      deepEqual(Object.keys(out.locales), LANGS);
      deepEqual(checkLocalesWiring({ appJson: out, langs: LANGS, fileExists }), []);
      deepEqual(base, APP_JSON.expo, '元の設定を書き換えない');
      // 権限の plugin の引数（日本語の文）はそのまま
      deepEqual(deriveExpectedStrings(out).strings, deriveExpectedStrings(APP_JSON).strings);
    }
  } finally {
    for (const [k, v] of [['TABIRATE_IOS_LANGUAGE_MENU', saved.m], ['TABIRATE_APP_VARIANT', saved.v], ['EAS_BUILD_PROFILE', saved.p]]) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});

test('(W4) Expo 自身の読み取り（@expo/config-plugins の getResolvedLocalesAsync）：iOS に7キー・Android には何も出ない（権限の文が Android の strings.xml に漏れない）', async () => {
  const { getResolvedLocalesAsync } = require('@expo/config-plugins/build/utils/locales.js');
  const ios = await getResolvedLocalesAsync(ROOT, APP_JSON.expo.locales, 'ios');
  const android = await getResolvedLocalesAsync(ROOT, APP_JSON.expo.locales, 'android');
  const { strings } = deriveExpectedStrings(APP_JSON);
  deepEqual(Object.keys(ios.localesMap), LANGS);
  deepEqual(Object.keys(ios.localizableStringsIOS), [], 'Localizable.strings は作らない');
  for (const l of LANGS) {
    deepEqual(Object.keys(ios.localesMap[l]).sort(), Object.keys(strings).sort(), `${l}: iOS のキー`);
    const file = JSON.parse(fs.readFileSync(path.join(ROOT, 'locales', 'ios', `${l}.json`), 'utf8'));
    deepEqual(ios.localesMap[l], file.ios, `${l}: iOS の中身はファイルの ios と同じ`);
    deepEqual(android.localesMap[l], {}, `${l}: Android には何も出ない`);
    // InfoPlist.strings の1行（Locales.js の writeStringsFile と同じ形・エスケープなし）が、1行で、引用符の中に収まる
    for (const [k, v] of Object.entries(ios.localesMap[l])) {
      const line = `${k} = "${v}";`;
      equal(line.split('\n').length, 1, `${l} ${k}: 1行`);
      equal((line.match(/"/g) ?? []).length, 2, `${l} ${k}: 引用符は前後の2つだけ`);
    }
  }
  // ja の iOS の文は app.json の日本語の文と同じ（今の利用者に見える文）
  deepEqual(ios.localesMap.ja, strings);
});
