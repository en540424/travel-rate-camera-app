/**
 * GX-18 G6：日付の並びの配線（`src/i18n/index.ts` の `translatorFor`）の検証（設計書 §4-6・D7・D15）。
 *   - 公開フラグ（`SHOW_REGIONAL_FORMATS || DEV_MULTILINGUAL_PREVIEW`）が偽：どの地域の端末でも、13言語の翻訳が変更前と同じ（置き換えの表が空）
 *   - フラグが真：英語の画面だけ、地域に合わせて 月/日 と 日/月 が切り替わる（英語以外は変わらない）
 *   - 翻訳関数は言語×並びごとに1つを使い回す（`useT()` の戻り値を依存配列に入れても描き直しが続かない）
 *   - 静的：`useT()`・`getT()`・`getTranslatorFor()`・`getSourceT()` がすべて `translatorFor` を通る・並びは起動の時に決まる定数 `REGION_FORMAT.regionCode` から
 */
import { deepEqual, equal, notEqual, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
// 後から登録した物が先に呼ばれる。差し替えの値は読み込みの時の globalThis から取る（フックは別スレッドなので、値は差し替えるモジュールの本文の中で読む）。
// `index.ts?case=N` の読み込みごとに `./region-format` も別のモジュールにする（親の URL の `?case=N` を引き継ぐ）。端末の値は常に native 版の読み取りを通す
const STUB_HOOK = `
export async function resolve(specifier, context, next) {
  const parent = context.parentURL ?? '';
  const tag = '#' + encodeURIComponent(parent);
  const query = /[?&]case=(\\d+)/.exec(parent);
  if (specifier === 'expo-localization') {
    return { url: 'data:text/javascript,' + encodeURIComponent('export const getLocales = (...a) => globalThis.__getLocales(...a); export const getCalendars = (...a) => globalThis.__getCalendars(...a);') + tag, shortCircuit: true };
  }
  if (specifier === '@/config/feature-flags') {
    return { url: 'data:text/javascript,' + encodeURIComponent('export const SHOW_MULTILINGUAL_UI = globalThis.__flags.multilingual; export const DEV_MULTILINGUAL_PREVIEW = globalThis.__flags.dev; export const SHOW_REGIONAL_FORMATS = globalThis.__flags.regional;') + tag, shortCircuit: true };
  }
  if (specifier === './region-format' && query) return next('./region-format.ts?case=' + query[1], context);
  if (specifier === './region-format-device') return next('./region-format-device.native.ts', context);
  return next(specifier, context);
}`;
register(`data:text/javascript,${encodeURIComponent(STUB_HOOK)}`);

const F = await import('../utils/format.ts');
const R = await import('../utils/region-format-core.ts');
const { DICTIONARIES } = await import('./dict/index.ts');
const I = await import('./i18n-core.ts');

const SRC = join(import.meta.dirname, '..');
const read = (...p) => readFileSync(join(SRC, ...p), 'utf8').replace(/\r\n/g, '\n');
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

let caseNo = 0;
async function loadIndex({ regional = false, dev = false, region = null, calendars = [] }) {
  F.setDisplaySeparators(R.DEFAULT_SEPARATORS);
  F.setRegionalFormatsEnabled(false);
  globalThis.__flags = { regional, dev, multilingual: false };
  globalThis.__getLocales = () => [{ languageTag: `en-${region ?? 'US'}`, regionCode: region, decimalSeparator: '.', digitGroupingSeparator: ',' }];
  globalThis.__getCalendars = () => calendars;
  return import(`./index.ts?case=${caseNo++}`);
}

afterEach(() => {
  F.setDisplaySeparators(R.DEFAULT_SEPARATORS);
  F.setRegionalFormatsEnabled(false);
});

const DATE = { month: 6, day: 12, year: 2026, weekday: 'Fri', time: '15:05', parts: 'AI 3' };
const KEYS = Object.keys(DICTIONARIES.ja);

test('フラグが偽：どの地域の端末でも、全キー × 13言語の訳が変更前（置き換えの無い translate）と同じ。英語は 6/12 のまま', async () => {
  for (const region of ['GB', 'DE', 'IN', 'AU', 'US', 'JP', null]) {
    const mod = await loadIndex({ regional: false, dev: false, region });
    for (const lang of I.APP_LANGUAGES) {
      const t = mod.getTranslatorFor(lang);
      for (const key of KEYS) {
        for (const p of [undefined, DATE, { count: 1 }, { count: 3 }]) equal(t(key, p), I.translate(DICTIONARIES, lang, key, p), `${region} ${lang} ${key}`);
      }
    }
    equal(mod.getTranslatorFor('en')('date.monthDayShort', DATE), '6/12', `${region}: 英語は月/日のまま`);
  }
});

test('フラグが真：英語の画面は地域に合わせる（GB・IN・AU・DE は 日/月・US・JP・KR・CN・TW・CA・PH と地域なしは 月/日）', async () => {
  const want = { GB: '12/6', IN: '12/6', AU: '12/6', DE: '12/6', IE: '12/6', SA: '12/6', US: '6/12', JP: '6/12', KR: '6/12', CN: '6/12', TW: '6/12', CA: '6/12', PH: '6/12', [null]: '6/12' };
  for (const [flagName, flags] of [['公開フラグ', { regional: true }], ['開発の Build', { dev: true }]]) {
    for (const [regionKey, text] of Object.entries(want)) {
      const region = regionKey === 'null' ? null : regionKey;
      const mod = await loadIndex({ ...flags, region });
      equal(mod.REGION_FORMAT === undefined, true, 'index.ts は REGION_FORMAT を再 export しない');
      const t = mod.getTranslatorFor('en');
      equal(t('date.monthDayShort', DATE), text, `${flagName} ${regionKey}`);
      equal(t('history.date.monthDay', DATE), text);
      equal(t('itemDetail.savedAt.monthDay', DATE), `${text} 15:05`);
      equal(t('date.monthDayWeekday', DATE), `Fri, ${text}`);
    }
  }
});

test('フラグが真：英語以外の言語は、どの地域でも辞書のまま（ドイツ語・日本語・韓国語・フランス語の7キー）', async () => {
  for (const region of ['GB', 'DE', 'US', 'IN']) {
    const mod = await loadIndex({ regional: true, region });
    for (const lang of I.APP_LANGUAGES.filter((l) => l !== 'en')) {
      const t = mod.getTranslatorFor(lang);
      for (const key of KEYS) equal(t(key, DATE), I.translate(DICTIONARIES, lang, key, DATE), `${region} ${lang} ${key}`);
    }
  }
});

test('フラグが真・英語・GB：7キー以外は変わらない（全キー）。7キーだけが日/月', async () => {
  const mod = await loadIndex({ regional: true, region: 'GB' });
  const t = mod.getTranslatorFor('en');
  const swapped = new Set(['date.monthDayShort', 'date.monthDayWeekday', 'date.yearMonthDayWeekday', 'date.yearMonth', 'history.date.monthDay', 'itemDetail.savedAt.monthDay', 'aiTranslation.quota.monthRenews']);
  for (const key of KEYS) {
    const plain = I.translate(DICTIONARIES, 'en', key, DATE);
    if (swapped.has(key)) notEqual(t(key, DATE), plain, key);
    else equal(t(key, DATE), plain, key);
  }
  equal(t('date.yearMonthDayWeekday', DATE), 'Fri, 12/6/2026');
  equal(t('date.yearMonth', DATE), '6/2026');
  equal(t('aiTranslation.quota.monthRenews', DATE), 'Remaining this month: AI 3 (renews 12/6)');
});

test('翻訳関数は言語×並びごとに1つを使い回す（同じ引数なら同じ関数）。英語の dmy と default は別の関数', async () => {
  const gb = await loadIndex({ regional: true, region: 'GB' });
  equal(gb.getTranslatorFor('en'), gb.getTranslatorFor('en'));
  equal(gb.getTranslatorFor('ja'), gb.getTranslatorFor('ja'));
  equal(gb.getT(), gb.getTranslatorFor(gb.getAppLanguage()));
  equal(gb.getSourceT(), gb.getTranslatorFor('ja'));
  const us = await loadIndex({ regional: true, region: 'US' });
  notEqual(gb.getTranslatorFor('en'), us.getTranslatorFor('en'));
});

test('静的：translatorFor が並びを決める（キャッシュのキーは 言語|並び）。useT・getT・getTranslatorFor・getSourceT はすべて translatorFor を通る', () => {
  const src = code(read('i18n', 'index.ts'));
  ok(/import \{ REGION_FORMAT \} from '\.\/region-format';/.test(src));
  ok(/import \{ DATE_ORDER_KEY_ALIASES, dateOrderOf \} from '@\/utils\/locale-date-core';/.test(src));
  ok(src.includes('const translators = new Map<AppLanguage, TypedTranslator>();'));
  ok(src.includes('dateOrderOf(language, REGION_FORMAT.regionCode)'));
  ok(src.includes('translators.get(language)') && src.includes('translators.set(language, t)'), 'キャッシュのキーは言語だけ（並びは起動の時に決まる定数＝言語ごとに1つに決まる）');
  ok(!/dateOrderOf[\s\S]*?translators\.get/.test(src.slice(src.indexOf('function translatorFor'))), 'キャッシュを引く前に並びの判定をしない（無い時だけ dateOrderOf を呼ぶ）');
  ok(src.includes("createTranslator(DICTIONARIES, language, order === 'dmy' ? DATE_ORDER_KEY_ALIASES : undefined)"));
  equal((src.match(/createTranslator\(/g) ?? []).length, 1, '翻訳関数を作るのは translatorFor の1か所だけ');
  equal((src.match(/dateOrderOf\(/g) ?? []).length, 1, '並びの判定は translatorFor の中の1か所だけ');
  for (const fn of ['useT', 'getT', 'getTranslatorFor', 'getSourceT']) {
    const m = new RegExp(`export function ${fn}\\([^)]*\\)[^{]*\\{([\\s\\S]*?)\\n\\}`).exec(src);
    ok(m && m[1].includes('translatorFor('), `${fn} は translatorFor を通る`);
  }
  // 並びは起動の時に決まる定数から（動いている間に変えない）。端末の値を直に読まない
  ok(!/getLocales|expo-localization|addLocaleListener/.test(src.replace(/nativePreferredTags/g, '')));
});

test('静的：i18n-core.ts の createTranslator は、表が無い時は translate を呼ぶだけ・表がある時は元のキーを置き換えてから translate を呼ぶ', () => {
  const core = code(read('i18n', 'i18n-core.ts'));
  ok(core.includes('if (!keyAlias) return (key, params) => translate(dicts, language, key, params);'));
  ok(core.includes('return (key, params) => translate(dicts, language, Object.hasOwn(keyAlias, key) ? keyAlias[key] : key, params);'));
  deepEqual(Object.keys(I).includes('createTranslator'), true);
});
