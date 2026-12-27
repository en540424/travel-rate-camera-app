/**
 * 訳先・訳元・翻訳の要否の純粋関数（`translation-plan-core.ts`・GX-09 U2・設計書 §4-1〜§4-3・§6-1・§6-5・§6-8）。
 *
 * 守ること：
 * - 表示 ja × 今の7通貨（legacy）は、変更前の動き（旧い表 `translation-languages.ts`〈U5 で削除。値は前後比較のフィクスチャへ写した〉・`resolveSourceLanguageForText`）と1つも違わない
 * - 訳元と訳先が同じ言語の要求を作らない（INV-GX09-07）。端末の識別子の形でも
 * - 自分の言語の看板を別の言語として訳さない（0組）。訳すべき別の現地の言語を落とす組は14組で、すべて「現地の言語を選ぶ」の案内が出る。
 *   推定で訳す組は76組。現地の言語を選べば（U8）どちらも0
 * - 表は期待値をテストの中に文字どおり書く（コードの表を写して比べるだけにしない）
 */
import { deepEqual, equal, ok, notEqual } from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { register } from 'node:module';
import { test } from 'node:test';

globalThis.__DEV__ = false;
register('./proplus/ts-resolve-hook.mjs', import.meta.url);
const core = await import('./translation-plan-core.ts');
const { CURRENCY_CODES, LEGACY_CURRENCY_CODES } = await import('../constants/currencies.ts');
const { APP_LANGUAGES } = await import('../i18n/i18n-core.ts');
// 旧い表（`src/config/translation-languages.ts`・U5 で削除）の値の写し。前後比較のフィクスチャが持つ
const oldTable = await import('./translation-wiring-before.fixture.mjs');
const { getTranslationSourceLanguage } = oldTable;
const { getOcrLanguagesForCurrency } = await import('../config/ocr-languages.ts');
const { detectDominantScript, resolveSourceLanguageForText } = await import('./live-text-core.ts');

const {
  CURRENCY_LOCAL_LANGUAGES,
  LEGACY_JA_SOURCE,
  OCR_LANGUAGE_SCRIPTS,
  detectLineScript,
  scriptOfLocalLanguage,
  ocrReadableScripts,
  fromDeviceIdentifier,
  toDeviceIdentifier,
  nativeLanguageId,
  resolveTranslationTarget,
  unsupportedCause,
  resolveTranslationPlan,
  scriptSource,
  resolveLineSource,
  scriptsOf,
  needsTranslation,
  primarySource,
  offersLocalLanguageChoice,
  memoSourceGroups,
} = core;

const SEVEN = [...LEGACY_CURRENCY_CODES];
const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const strip = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/.*$/gm, '');
const cp = (code) => String.fromCharCode(code);

/** 端末の一覧の見本5つ（§6-5）＋ null・空 */
const DEVICE_LISTS = {
  jpDefault: ['ar', 'zh', 'zh-TW', 'nl', 'en', 'en-GB', 'fr', 'de', 'hi', 'id', 'it', 'ja', 'ko', 'pl', 'pt', 'ru', 'es', 'th', 'tr', 'uk', 'vi'],
  noThai: ['zh-TW', 'zh', 'en', 'ja', 'ko', 'pt', 'es'],
  regional: ['zh-Hans', 'zh-Hant', 'en-US', 'en-GB', 'ja', 'pt-BR', 'fr-CA', 'es-MX'],
  hkCn: ['zh-HK', 'zh-CN', 'en'],
  sgMo: ['zh-SG', 'zh-MO', 'pt-PT', 'de'],
};
const LISTS = [null, [], ...Object.values(DEVICE_LISTS)];

/** 文字種ごとの代表の文（none は数字だけ） */
const SAMPLE_BY_SCRIPT = {
  hangul: '떡볶이',
  thai: 'ราคาปกติ',
  kana: 'チーズ',
  han: '會員價',
  latin: 'CHEESE',
  cyrillic: 'Сыр',
  arabic: 'مرحبا',
  hebrew: 'שלום',
  devanagari: 'नमस्ते',
  greek: 'Τυρί',
  none: '12.50',
};

const planFor = (local, display, supported = null, chosen = null) => {
  const target = resolveTranslationTarget(display, supported);
  return target == null ? null : resolveTranslationPlan(local, target.language, chosen);
};

// ─── 表 ───────────────────────────────────────────────────────────────────────────

test('表 CURRENCY_LOCAL_LANGUAGES：33通貨すべて・§4-1 の表と同じ値と並び（期待値をここに書く）', () => {
  const EXPECTED = {
    USD: ['en'], KRW: ['ko'], TWD: ['zh-Hant'], THB: ['th'], EUR: ['fr', 'es', 'it', 'de', 'nl', 'pt'], GBP: ['en'], JPY: ['ja'],
    AED: ['ar', 'en'], AUD: ['en'], BRL: ['pt'], CAD: ['en', 'fr'], CHF: ['de', 'fr', 'it'], CNY: ['zh-Hans'], CZK: ['cs'], DKK: ['da'],
    EGP: ['ar'], HKD: ['zh-Hant', 'en'], HUF: ['hu'], IDR: ['id'], ILS: ['he'], INR: ['en', 'hi'], MXN: ['es'], MYR: ['en', 'ms', 'zh-Hans'],
    NOK: ['nb'], NZD: ['en'], PHP: ['en', 'fil'], PLN: ['pl'], SAR: ['ar'], SEK: ['sv'], SGD: ['en', 'zh-Hans', 'ms'], TRY: ['tr'],
    VND: ['vi'], ZAR: ['en', 'af'],
  };
  equal(CURRENCY_CODES.length, 33);
  deepEqual(Object.keys(CURRENCY_LOCAL_LANGUAGES).sort(), [...CURRENCY_CODES].sort());
  for (const code of CURRENCY_CODES) deepEqual([...CURRENCY_LOCAL_LANGUAGES[code]], EXPECTED[code], code);
  deepEqual(Object.keys(EXPECTED).sort(), [...CURRENCY_CODES].sort());
});

test('LEGACY_JA_SOURCE：旧い表（translation-languages.ts・変更前 7dc844c）の値と同じ（凍結した値と、写した旧い関数の両方と比べる）', () => {
  const FROZEN = { USD: 'en', GBP: 'en', EUR: 'en', KRW: 'ko', TWD: 'zh-Hant', THB: 'th', JPY: null };
  deepEqual({ ...LEGACY_JA_SOURCE }, FROZEN);
  deepEqual({ ...oldTable.OLD_CURRENCY_TRANSLATION_SOURCE }, FROZEN);
  equal(SEVEN.length, 7);
  for (const code of SEVEN) equal(LEGACY_JA_SOURCE[code], getTranslationSourceLanguage(code), code);
  // 26通貨は旧い表に無い（null）。新しい表では訳元を持つ
  for (const code of CURRENCY_CODES.filter((c) => !SEVEN.includes(c))) equal(getTranslationSourceLanguage(code), null, code);
  // 表に無い名前・継承の名前でも落ちず null（旧い関数の hasOwnProperty の動き）
  for (const name of ['XXX', 'toString', '__proto__', 'constructor', 'hasOwnProperty', '']) equal(getTranslationSourceLanguage(name), null, name);
});

test('旧い表の写し（U5）：変更前の履歴（git show 7dc844c:src/config/translation-languages.ts）の表と関数の本体と同じ。履歴が無い環境では飛ばす', (t) => {
  let old;
  try {
    old = execFileSync('git', ['show', '7dc844c:src/config/translation-languages.ts'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      cwd: fileURLToPath(new URL('../..', import.meta.url)),
    }).replace(/\r\n/g, '\n');
  } catch {
    t.skip('履歴に 7dc844c が無い（値の固定は上の試験が見る）');
    return;
  }
  const start = old.indexOf('CURRENCY_TRANSLATION_SOURCE: Partial');
  const body = old.slice(start, old.indexOf('};', start));
  const parsed = {};
  for (const m of body.matchAll(/^\s+([A-Z]{3}): ('([^']*)'|null),/gm)) parsed[m[1]] = m[3] ?? null;
  deepEqual(parsed, { ...oldTable.OLD_CURRENCY_TRANSLATION_SOURCE });
  equal(Object.keys(parsed).length, 7);
  // 関数の本体：hasOwnProperty で引き、無ければ null
  ok(old.includes('Object.prototype.hasOwnProperty.call(CURRENCY_TRANSLATION_SOURCE, currency)'));
  ok(old.includes('(CURRENCY_TRANSLATION_SOURCE[currency] ?? null)'));
});

// ─── 文字種 ───────────────────────────────────────────────────────────────────────

test('detectLineScript：今の detectDominantScript と、新しい4つの文字種を持たない文で同じ。新しい文字種は拾う。none は数字・記号だけ', () => {
  const OLD_SAMPLES = ['CHEESE', '떡볶이', 'ราคาปกติ', '會員價', '会员价', '本日特売', 'チーズ', '$12.50', '', 'Сыр', 'Fromage frais', 'SALE 특가', '牛肉麺 Beef', '12.50', '１２', 'ｱｲｳ', 'abc 漢字 漢字', 'Menü 12,50 €', 'Crème brûlée'];
  for (const text of OLD_SAMPLES) equal(detectLineScript(text), detectDominantScript(text), JSON.stringify(text));
  for (const [script, text] of Object.entries(SAMPLE_BY_SCRIPT)) equal(detectLineScript(text), script, script);
  // 混ざった行は数の多い方（同数は並びの先。かなは1文字でも kana）
  equal(detectLineScript('Salad مرحبا بك'), 'arabic');
  equal(detectLineScript('SALAD نص'), 'latin');
  equal(detectLineScript('שלום Menu'), 'latin');
  equal(detectLineScript('ラーメン 拉麺'), 'kana');
  equal(detectLineScript('  '), 'none');
});

test('scriptOfLocalLanguage：§4-3 の対応（ja は kana・zh-* は han・表に無い言語は latin）', () => {
  const EXPECTED = { ko: 'hangul', th: 'thai', ja: 'kana', 'zh-Hans': 'han', 'zh-Hant': 'han', ru: 'cyrillic', uk: 'cyrillic', bg: 'cyrillic', ar: 'arabic', he: 'hebrew', hi: 'devanagari', el: 'greek', en: 'latin', fr: 'latin', ms: 'latin', fil: 'latin', af: 'latin', nb: 'latin', vi: 'latin', id: 'latin' };
  for (const [code, script] of Object.entries(EXPECTED)) equal(scriptOfLocalLanguage(code), script, code);
});

test('OCR が読む文字種：7通貨と香港ドル（H-X68）・人民元（H-X70）は専用の言語＋en-US・ほかの24通貨は en-US（ラテン文字）だけ。表に無い OCR の言語は言語の部分から引く', () => {
  const EXPECTED = { USD: ['latin'], GBP: ['latin'], EUR: ['latin'], JPY: ['han', 'kana', 'latin'], KRW: ['hangul', 'latin'], TWD: ['han', 'latin'], THB: ['latin', 'thai'], HKD: ['han', 'latin'], CNY: ['han', 'latin'] };
  for (const [code, scripts] of Object.entries(EXPECTED)) deepEqual([...ocrReadableScripts(code)].sort(), scripts, code);
  for (const code of CURRENCY_CODES.filter((c) => !(c in EXPECTED))) deepEqual([...ocrReadableScripts(code)], ['latin'], code);
  deepEqual(Object.keys(OCR_LANGUAGE_SCRIPTS).sort(), ['en-US', 'ja-JP', 'ko-KR', 'th-TH', 'zh-Hans', 'zh-Hant']);
  // 今の OCR の表のすべての言語が、この表にある（表に無い言語を足したら、ここで気づく）
  for (const code of CURRENCY_CODES) for (const language of getOcrLanguagesForCurrency(code)) ok(language in OCR_LANGUAGE_SCRIPTS, `${code}:${language}`);
});

// ─── 端末の識別子 ─────────────────────────────────────────────────────────────────

test('fromDeviceIdentifier：§4-2 の写しの表の全行。zh は表だけ（前方一致しない）・表に無い zh-* は null・zh-TW は zh-Hans に写らない', () => {
  for (const id of ['zh-Hant', 'zh-TW', 'zh-HK', 'zh-MO', 'zh-Hant-TW', 'zh-Hant-HK']) equal(fromDeviceIdentifier(id), 'zh-Hant', id);
  for (const id of ['zh-Hans', 'zh-CN', 'zh-SG', 'zh-Hans-CN', 'zh']) equal(fromDeviceIdentifier(id), 'zh-Hans', id);
  for (const id of ['zh-XX', 'zh-Latn', 'zh-Hant-XX', 'zh-yue']) equal(fromDeviceIdentifier(id), null, id);
  for (const id of ['pt', 'pt-BR', 'pt-PT']) equal(fromDeviceIdentifier(id), 'pt', id);
  const REST = { 'en-GB': 'en', 'en-US': 'en', 'es-MX': 'es', 'fr-CA': 'fr', ja: 'ja', JA: 'ja', de: 'de', fil: 'fil', nb: 'nb', 'zh_TW': 'zh-Hant', ' en ': 'en' };
  for (const [id, expected] of Object.entries(REST)) equal(fromDeviceIdentifier(id), expected, id);
  for (const bad of ['', '  ', '-', undefined, null, 12]) equal(fromDeviceIdentifier(bad), null, String(bad));
});

test('toDeviceIdentifier・nativeLanguageId：一覧の順で最初に写る物・一覧が null か空ならコードそのもの・一覧に無ければ null（native は黙って落とさずコードそのもの）', () => {
  equal(toDeviceIdentifier('zh-Hant', ['zh', 'zh-TW', 'en']), 'zh-TW');
  equal(toDeviceIdentifier('zh-Hans', ['zh-TW', 'zh', 'en']), 'zh');
  equal(toDeviceIdentifier('zh-Hans', ['zh-HK', 'zh-CN', 'en']), 'zh-CN');
  equal(toDeviceIdentifier('pt', ['en', 'pt-BR']), 'pt-BR');
  equal(toDeviceIdentifier('en', ['en-GB', 'en']), 'en-GB');
  equal(toDeviceIdentifier('th', ['en', 'ja']), null);
  equal(toDeviceIdentifier('zh-Hans', ['zh-TW']), null);
  equal(toDeviceIdentifier('th', null), 'th');
  equal(toDeviceIdentifier('th', []), 'th');
  equal(nativeLanguageId('th', ['en']), 'th');
  equal(nativeLanguageId('zh-Hant', ['zh', 'zh-TW']), 'zh-TW');
  equal(nativeLanguageId('en', null), 'en');
});

test('resolveTranslationTarget：§4-2 の表の全行', () => {
  const ROWS = [
    // [表示, 端末の一覧, 戻り値]
    ['ja', null, ['ja', 'ja', null]],
    ['ja', [], ['ja', 'ja', null]],
    ['ja', ['de'], ['ja', 'ja', null]],
    ['ja', ['en', 'ko'], ['ja', 'ja', null]],
    ['en', null, ['en', 'en', null]],
    ['pt', [], ['pt', 'pt', null]],
    ['ko', ['en', 'ko', 'ja'], ['ko', 'ko', null]],
    ['zh-Hant', ['zh', 'zh-TW', 'en'], ['zh-Hant', 'zh-TW', null]],
    ['zh-Hans', ['zh-TW', 'zh', 'en'], ['zh-Hans', 'zh', null]],
    ['zh-Hans', ['zh-HK', 'zh-CN', 'en'], ['zh-Hans', 'zh-CN', null]],
    ['zh-Hant', ['zh-SG', 'zh-MO', 'pt-PT'], ['zh-Hant', 'zh-MO', null]],
    ['pt', ['en', 'pt-BR'], ['pt', 'pt-BR', null]],
    ['es', ['zh-Hans', 'en-US', 'es-MX'], ['es', 'es-MX', null]],
    ['th', ['zh-TW', 'zh', 'en', 'ja', 'ko', 'pt', 'es'], ['en', 'en', 'th']],
    ['id', ['ja', 'ko'], null],
    ['en', ['zh-SG', 'zh-MO', 'pt-PT', 'de'], null],
  ];
  for (const [display, supported, expected] of ROWS) {
    const got = resolveTranslationTarget(display, supported);
    const shown = got == null ? null : [got.language, got.deviceId, got.fallbackFrom];
    deepEqual(shown, expected, `${display} ${JSON.stringify(supported)}`);
  }
  // ja は supported を見ない（iOS 18 未満・取得の失敗でも今の ja の動きを変えない）
  for (const list of LISTS) deepEqual(resolveTranslationTarget('ja', list), { language: 'ja', deviceId: 'ja', fallbackFrom: null });
});

test('resolveTranslationTarget：13表示言語 × 端末の一覧7つで、訳先は表示言語か英語か null。ja 以外で一覧に表示言語も英語も無ければ null', (t) => {
  let total = 0;
  let fallback = 0;
  let none = 0;
  for (const display of APP_LANGUAGES) {
    for (const list of LISTS) {
      total += 1;
      const got = resolveTranslationTarget(display, list);
      if (got == null) {
        none += 1;
        ok(display !== 'ja' && list != null && list.length > 0, `${display} ${JSON.stringify(list)}`);
        continue;
      }
      if (got.fallbackFrom != null) {
        fallback += 1;
        equal(got.language, 'en');
        notEqual(display, 'en');
        equal(got.fallbackFrom, display);
      } else {
        equal(got.language, display);
      }
      // deviceId は一覧の識別子そのもの（一覧が無い時は表示言語）
      if (list != null && list.length > 0 && display !== 'ja') ok(list.includes(got.deviceId), got.deviceId);
      // 訳先に写る識別子は、正規化して訳先と同じ
      if (display !== 'ja') equal(fromDeviceIdentifier(got.deviceId) ?? got.deviceId, got.language);
    }
  }
  equal(total, 13 * 7);
  t.diagnostic(`訳先 ${total} 組：英語へ切り替え ${fallback}・翻訳しない ${none}`);
  ok(fallback > 0 && none > 0);
});

test('unsupportedCause：一覧が null・空→unknown／訳元だけ無い→source／訳先だけ無い→target／両方ある→pair', () => {
  equal(unsupportedCause('th', 'en', null), 'unknown');
  equal(unsupportedCause('th', 'en', []), 'unknown');
  equal(unsupportedCause('th', 'en', ['en', 'ja']), 'source');
  equal(unsupportedCause('en', 'th', ['en', 'ja']), 'target');
  equal(unsupportedCause('th', 'ko', ['en', 'ja']), 'source');
  equal(unsupportedCause('th', 'en', ['th', 'en']), 'pair');
  equal(unsupportedCause('zh-Hant', 'en', ['zh', 'en']), 'source');
  equal(unsupportedCause('zh-Hant', 'en', ['zh-TW', 'en']), 'pair');
});

// ─── 訳元の規則 ───────────────────────────────────────────────────────────────────

const EUR = ['fr', 'es', 'it', 'de', 'nl', 'pt'];

test('scriptSource：§4-3 の入出力の表の全行', () => {
  const ROWS = [
    // [languages, target, script, chosen, 戻り値]
    [EUR, 'en', 'latin', null, 'fr'],
    [EUR, 'de', 'latin', null, null],
    [EUR, 'fr', 'latin', null, null],
    [EUR, 'de', 'latin', 'it', 'it'],
    [EUR, 'de', 'latin', 'de', null],
    [EUR, 'en', 'hangul', null, 'ko'],
    [EUR, 'ko', 'hangul', null, null],
    [['en', 'fr'], 'en', 'latin', null, null],
    [['en', 'fr'], 'en', 'latin', 'fr', 'fr'],
    [['en', 'fr'], 'fr', 'latin', null, null],
    [['en', 'fr'], 'ja', 'latin', null, 'en'],
    [['en', 'zh-Hans', 'ms'], 'en', 'han', null, 'zh-Hans'],
    [['en', 'zh-Hans', 'ms'], 'en', 'latin', null, null],
    [['en', 'zh-Hans', 'ms'], 'en', 'latin', 'ms', 'ms'],
    [['en', 'zh-Hans', 'ms'], 'en', 'han', 'ms', 'zh-Hans'],
    [['en', 'zh-Hans', 'ms'], 'zh-Hans', 'han', null, null],
    [['ja'], 'en', 'kana', null, 'ja'],
    [['ja'], 'en', 'han', null, 'ja'],
    [['ja'], 'en', 'latin', null, null],
    [['ja'], 'ko', 'latin', null, 'en'],
    [['zh-Hant', 'en'], 'en', 'han', null, 'zh-Hant'],
    [['zh-Hant', 'en'], 'en', 'latin', null, null],
    [['de', 'fr', 'it'], 'de', 'latin', null, null],
    [['de', 'fr', 'it'], 'ja', 'latin', null, 'de'],
    [['de', 'fr', 'it'], 'fr', 'latin', 'de', 'de'],
    [['ar', 'en'], 'en', 'arabic', null, 'ar'],
    [['ar', 'en'], 'en', 'latin', null, null],
    [['en', 'hi'], 'en', 'devanagari', null, 'hi'],
  ];
  for (const [languages, target, script, chosen, expected] of ROWS) {
    equal(scriptSource(script, languages, target, chosen), expected, `${languages.join(',')} → ${target} ${script} chosen=${chosen}`);
  }
  // none は常に null（①）
  for (const chosen of [null, 'en', 'ko']) for (const target of ['en', 'ja']) equal(scriptSource('none', EUR, target, chosen), null);
  // 漢字の行で chosen が ja なら ja（②）。かなの行も
  equal(scriptSource('han', ['zh-Hans'], 'en', 'ja'), 'ja');
  equal(scriptSource('kana', ['zh-Hans'], 'en', 'ja'), 'ja');
  equal(scriptSource('han', ['zh-Hans'], 'ja', 'ja'), null);
  // 文字種の既定（⑥）
  equal(scriptSource('thai', ['en'], 'en', null), 'th');
  equal(scriptSource('thai', ['en'], 'th', null), null);
  equal(scriptSource('kana', ['en'], 'en', null), 'ja');
  equal(scriptSource('han', ['en'], 'ja', null), null);
  equal(scriptSource('cyrillic', ['en'], 'ja', null), null);
  equal(scriptSource('arabic', ['en'], 'ja', null), null);
});

test('resolveTranslationPlan・needsTranslation・primarySource・offersLocalLanguageChoice：§4-3 の入出力の表の全行', () => {
  const ROWS = [
    // [local, 訳先, kind, languages（general）, needs, primary, 案内]
    ['JPY', 'ja', 'legacy', null, false, null, false],
    ['USD', 'ja', 'legacy', null, true, 'en', false],
    ['EUR', 'ja', 'legacy', null, true, 'en', false],
    ['TWD', 'ja', 'legacy', null, true, 'zh-Hant', false],
    ['CHF', 'ja', 'general', ['de', 'fr', 'it'], true, 'de', false],
    ['CNY', 'ja', 'general', ['zh-Hans'], true, 'zh-Hans', false],
    ['JPY', 'en', 'general', ['ja'], true, 'ja', false],
    ['USD', 'en', 'general', ['en'], false, null, false],
    ['GBP', 'en', 'general', ['en'], false, null, false],
    ['EUR', 'en', 'general', EUR, true, 'fr', false],
    ['CAD', 'en', 'general', ['en', 'fr'], false, null, true],
    ['SGD', 'en', 'general', ['en', 'zh-Hans', 'ms'], false, 'zh-Hans', true],
    ['HKD', 'en', 'general', ['zh-Hant', 'en'], true, 'zh-Hant', false],
    ['INR', 'en', 'general', ['en', 'hi'], false, 'hi', false],
    ['MYR', 'en', 'general', ['en', 'ms', 'zh-Hans'], false, 'zh-Hans', true],
    ['KRW', 'ko', 'general', ['ko'], false, null, false],
    ['EUR', 'de', 'general', EUR, false, null, true],
    ['EUR', 'fr', 'general', EUR, false, null, true],
    ['CHF', 'de', 'general', ['de', 'fr', 'it'], false, null, true],
    ['TWD', 'zh-Hans', 'general', ['zh-Hant'], true, 'zh-Hant', false],
    ['TWD', 'zh-Hant', 'general', ['zh-Hant'], false, null, false],
  ];
  for (const [local, target, kind, languages, needs, primary, offers] of ROWS) {
    const plan = resolveTranslationPlan(local, target);
    const label = `${local}/${target}`;
    equal(plan.kind, kind, label);
    if (kind === 'general') deepEqual([...plan.languages], languages, label);
    equal(needsTranslation(plan), needs, `${label} needs`);
    equal(primarySource(plan), primary, `${label} primary`);
    equal(offersLocalLanguageChoice(plan), offers, `${label} offers`);
  }
});

test('§2-3 の表（#1〜#29）の翻訳に関する列：表示言語 × L → 要否・主な訳元・案内', () => {
  const ROWS = [
    // [#, 表示, L, 要否, 主な訳元, 案内]
    [1, 'ja', 'JPY', false, null, false],
    [2, 'ja', 'USD', true, 'en', false],
    [3, 'ja', 'EUR', true, 'en', false],
    [4, 'ja', 'CHF', true, 'de', false],
    [5, 'ja', 'JPY', false, null, false],
    [6, 'ja', 'USD', true, 'en', false],
    [7, 'en', 'EUR', true, 'fr', false],
    [8, 'en', 'USD', false, null, false],
    [9, 'en', 'USD', false, null, false],
    [10, 'en', 'JPY', true, 'ja', false],
    [11, 'en', 'CAD', false, null, true],
    [12, 'en', 'SGD', false, 'zh-Hans', true],
    [13, 'en', 'HKD', true, 'zh-Hant', false],
    [14, 'ko', 'KRW', false, null, false],
    [15, 'ko', 'JPY', true, 'ja', false],
    [16, 'de', 'EUR', false, null, true],
    [17, 'de', 'CHF', false, null, true],
    [18, 'fr', 'EUR', false, null, true],
    [19, 'zh-Hant', 'TWD', false, null, false],
    [20, 'zh-Hans', 'TWD', true, 'zh-Hant', false],
    [21, 'th', 'THB', false, null, false],
    [22, 'id', 'SGD', true, 'en', false],
    [23, 'pt', 'EUR', false, null, true],
    [24, 'ja', 'USD', true, 'en', false],
    [25, 'ja', 'JPY', false, null, false],
    [26, 'ja', 'CNY', true, 'zh-Hans', false],
    [27, 'en', 'INR', false, 'hi', false],
    [28, 'es', 'EUR', false, null, true],
    [29, 'fr', 'CAD', false, null, true],
  ];
  equal(ROWS.length, 29);
  for (const [n, display, local, needs, primary, offers] of ROWS) {
    const plan = planFor(local, display);
    equal(needsTranslation(plan), needs, `#${n} needs`);
    equal(primarySource(plan), primary, `#${n} primary`);
    equal(offersLocalLanguageChoice(plan), offers, `#${n} offers`);
  }
});

test('resolveLineSource：general は文字種の規則・legacy は今の resolveSourceLanguageForText をそのまま（primary が null なら null）', () => {
  const eurEn = resolveTranslationPlan('EUR', 'en');
  equal(resolveLineSource('CHEESE', eurEn), 'fr');
  equal(resolveLineSource('떡볶이', eurEn), 'ko');
  equal(resolveLineSource('12.50', eurEn), null);
  const eurDe = resolveTranslationPlan('EUR', 'de');
  equal(resolveLineSource('CHEESE', eurDe), null);
  equal(resolveLineSource('떡볶이', eurDe), 'ko');
  equal(resolveLineSource('CHEESE', resolveTranslationPlan('EUR', 'de', 'it')), 'it');
  equal(resolveLineSource('Сыр', resolveTranslationPlan('EUR', 'en')), null);
  const jpyEn = resolveTranslationPlan('JPY', 'en');
  equal(resolveLineSource('チーズ', jpyEn), 'ja');
  equal(resolveLineSource('牛肉麺', jpyEn), 'ja');
  equal(resolveLineSource('CHEESE', jpyEn), null);
  // legacy
  const jaJpy = resolveTranslationPlan('JPY', 'ja');
  equal(resolveLineSource('チーズ', jaJpy), null);
  equal(resolveLineSource('CHEESE', jaJpy), null);
  equal(resolveLineSource('떡볶이', jaJpy), null);
  const jaUsd = resolveTranslationPlan('USD', 'ja');
  equal(resolveLineSource('CHEESE', jaUsd), 'en');
  equal(resolveLineSource('떡볶이', jaUsd), 'ko');
  equal(resolveLineSource('チーズ', jaUsd), null);
  // chosen は legacy では無視する
  equal(resolveLineSource('CHEESE', resolveTranslationPlan('USD', 'ja', 'fr')), 'en');
  deepEqual(resolveTranslationPlan('USD', 'ja', 'fr'), resolveTranslationPlan('USD', 'ja'));
});

test('scriptsOf：現地の言語（＋chosen）の文字種を languages の並びの順に重複なしで（ja はかなと漢字）', () => {
  const g = (local, target, chosen = null) => resolveTranslationPlan(local, target, chosen);
  deepEqual([...scriptsOf(g('EUR', 'en'))], ['latin']);
  deepEqual([...scriptsOf(g('JPY', 'en'))], ['kana', 'han']);
  deepEqual([...scriptsOf(g('SGD', 'en'))], ['latin', 'han']);
  deepEqual([...scriptsOf(g('AED', 'en'))], ['arabic', 'latin']);
  deepEqual([...scriptsOf(g('INR', 'en'))], ['latin', 'devanagari']);
  deepEqual([...scriptsOf(g('USD', 'en', 'ko'))], ['latin', 'hangul']);
  deepEqual([...scriptsOf(g('CNY', 'en'))], ['han']);
});

test('memoSourceGroups：§4-3 の例・legacy（全行1組・JPY は []）・要否が偽（[]）・訳元の無い行はどの組にも入らない・行の番号は元の並び', () => {
  const LINES = ['チーズ', 'CHEESE', '牛肉', '떡볶이'];
  deepEqual(memoSourceGroups(LINES, resolveTranslationPlan('JPY', 'en')), [{ source: 'ja', lineIndexes: [0, 2] }, { source: 'ko', lineIndexes: [3] }]);
  deepEqual(memoSourceGroups(LINES, resolveTranslationPlan('JPY', 'ko')), [{ source: 'ja', lineIndexes: [0, 2] }, { source: 'en', lineIndexes: [1] }]);
  deepEqual(memoSourceGroups(LINES, resolveTranslationPlan('SGD', 'en')), []);
  // legacy：全行を primary の1組
  deepEqual(memoSourceGroups(LINES, resolveTranslationPlan('USD', 'ja')), [{ source: 'en', lineIndexes: [0, 1, 2, 3] }]);
  deepEqual(memoSourceGroups(LINES, resolveTranslationPlan('KRW', 'ja')), [{ source: 'ko', lineIndexes: [0, 1, 2, 3] }]);
  deepEqual(memoSourceGroups(LINES, resolveTranslationPlan('JPY', 'ja')), []);
  deepEqual(memoSourceGroups([], resolveTranslationPlan('USD', 'ja')), []);
  deepEqual(memoSourceGroups([], resolveTranslationPlan('JPY', 'en')), []);
  // 最初に出た訳元の順・訳元の無い行は入らない
  deepEqual(memoSourceGroups(['12.50', '떡볶이', 'チーズ', '', '김밥'], resolveTranslationPlan('JPY', 'en')), [{ source: 'ko', lineIndexes: [1, 4] }, { source: 'ja', lineIndexes: [2] }]);
  // 要否が真の組すべてで、組の行の番号は重ならず、各行の resolveLineSource と一致する
  for (const local of CURRENCY_CODES) {
    for (const display of APP_LANGUAGES) {
      const plan = planFor(local, display);
      const lines = Object.values(SAMPLE_BY_SCRIPT);
      const groups = memoSourceGroups(lines, plan);
      if (!needsTranslation(plan)) {
        deepEqual(groups, [], `${display}×${local}`);
        continue;
      }
      if (plan.kind === 'legacy') {
        deepEqual(groups, [{ source: plan.primary, lineIndexes: lines.map((_, index) => index) }], `${display}×${local}`);
        continue;
      }
      const seen = new Set();
      for (const group of groups) {
        for (const index of group.lineIndexes) {
          ok(!seen.has(index));
          seen.add(index);
          equal(resolveLineSource(lines[index], plan), group.source);
        }
      }
      const expectedCount = lines.filter((text) => resolveLineSource(text, plan) != null).length;
      equal(seen.size, expectedCount, `${display}×${local}`);
    }
  }
});

// ─── 全組の性質 ───────────────────────────────────────────────────────────────────

test('plan が legacy ⇔ 表示 ja かつ L が今の7通貨（13 × 33）。legacy の primary は LEGACY_JA_SOURCE', () => {
  let legacy = 0;
  for (const display of APP_LANGUAGES) {
    for (const local of CURRENCY_CODES) {
      const plan = planFor(local, display);
      const expected = display === 'ja' && SEVEN.includes(local);
      equal(plan.kind === 'legacy', expected, `${display}×${local}`);
      if (expected) {
        legacy += 1;
        equal(plan.primary, LEGACY_JA_SOURCE[local]);
        equal(plan.target, 'ja');
      }
    }
  }
  equal(legacy, 7);
});

test('INV-GX09-07：訳元は訳先と同じ言語にならない（13表示言語 × 端末の一覧7つ × 33通貨 × 文字種11 × chosen（なし・表の各言語））', (t) => {
  let combos = 0;
  for (const display of APP_LANGUAGES) {
    for (const list of LISTS) {
      const target = resolveTranslationTarget(display, list);
      if (target == null) continue;
      for (const local of CURRENCY_CODES) {
        const languages = CURRENCY_LOCAL_LANGUAGES[local];
        for (const chosen of [null, ...languages]) {
          const plan = resolveTranslationPlan(local, target.language, chosen);
          const sources = [primarySource(plan)];
          for (const text of Object.values(SAMPLE_BY_SCRIPT)) sources.push(resolveLineSource(text, plan));
          for (const source of sources) {
            combos += 1;
            if (source != null) {
              notEqual(source, target.language, `${display} ${JSON.stringify(list)} ${local} chosen=${chosen}`);
              // 端末の識別子の形でも同じにならない（正規化すると訳先と同じ言語になる識別子を訳元に渡さない）
              const sourceDevice = nativeLanguageId(source, list);
              notEqual(fromDeviceIdentifier(sourceDevice) ?? sourceDevice, target.language);
            }
          }
        }
      }
    }
  }
  t.diagnostic(`INV-GX09-07：${combos} 組で訳元＝訳先 0`);
  ok(combos > 50000);
});

/** 計画の全組（表示言語 × L。legacy を除く）と、その旅行の OCR が読む文字種・言語ごとの文字種 */
function generalPairs() {
  const out = [];
  for (const display of APP_LANGUAGES) {
    for (const local of CURRENCY_CODES) {
      const plan = resolveTranslationPlan(local, display);
      if (plan.kind === 'general') out.push({ display, local, plan });
    }
  }
  return out;
}

test('自分の言語の看板を別の言語として訳さない：訳先が現地の言語に入る時、その文字種の行（OCR が読む）は訳元 null（0組）。現地の言語を選んだ時も訳元は選んだ言語か null', (t) => {
  let checked = 0;
  const wrongNoChoice = [];
  const wrongWithChoice = [];
  for (const { display, local, plan } of generalPairs()) {
    if (!plan.languages.includes(plan.target)) continue;
    const script = scriptOfLocalLanguage(plan.target);
    if (!plan.readableScripts.has(script)) continue;
    checked += 1;
    const source = resolveLineSource(SAMPLE_BY_SCRIPT[script], plan);
    if (source != null) wrongNoChoice.push(`${display}×${local}→${source}`);
    for (const chosen of plan.languages) {
      const chosenPlan = resolveTranslationPlan(local, plan.target, chosen);
      const got = resolveLineSource(SAMPLE_BY_SCRIPT[script], chosenPlan);
      // 同じ文字種の chosen を選んだ時は chosen（訳先と同じなら null）。違う文字種を選んだ時は表のまま
      if (scriptOfLocalLanguage(chosen) === script && got !== (chosen === plan.target ? null : chosen)) wrongWithChoice.push(`${display}×${local} chosen=${chosen}→${got}`);
    }
  }
  deepEqual(wrongNoChoice, []);
  deepEqual(wrongWithChoice, []);
  t.diagnostic(`自分の言語の看板を別の言語として訳す組：${checked} 組を確認・0`);
  ok(checked > 20);
});

const PAIRS = generalPairs();

test('訳すべき別の現地の言語の行を落とす組は14組（現地の言語を選んでいない時）。14組すべてで「現地の言語を選ぶ」の案内が出る。選べば0', () => {
  const dropped = [];
  for (const { display, local, plan } of PAIRS) {
    let isDropped = false;
    for (const language of plan.languages) {
      if (language === plan.target) continue;
      const script = scriptOfLocalLanguage(language);
      if (!plan.readableScripts.has(script)) continue;
      if (resolveLineSource(SAMPLE_BY_SCRIPT[script], plan) == null) isDropped = true;
    }
    if (isDropped) {
      dropped.push(`${display}×${local}`);
      ok(offersLocalLanguageChoice(plan), `${display}×${local} の案内`);
    }
  }
  deepEqual(dropped.sort(), [
    'de×CHF', 'de×EUR', 'en×CAD', 'en×MYR', 'en×PHP', 'en×SGD', 'en×ZAR', 'es×EUR', 'fr×CAD', 'fr×CHF', 'fr×EUR', 'it×CHF', 'it×EUR', 'pt×EUR',
  ].sort());
  // 案内が出る組は、この14組と同じ（13×33の全組。表示 ja では0）
  const offers = [];
  for (const display of APP_LANGUAGES) for (const local of CURRENCY_CODES) if (offersLocalLanguageChoice(planFor(local, display))) offers.push(`${display}×${local}`);
  deepEqual(offers.sort(), dropped.sort());
  ok(!offers.some((pair) => pair.startsWith('ja×')));
  // U8 で実際の現地の言語を選べば、その言語の行は選んだ言語として訳す（落とす組0・誤った訳元0）
  let withChoice = 0;
  const bad = [];
  for (const { display, local, plan } of PAIRS) {
    for (const chosen of plan.languages) {
      const script = scriptOfLocalLanguage(chosen);
      if (!plan.readableScripts.has(script)) continue;
      withChoice += 1;
      const got = resolveLineSource(SAMPLE_BY_SCRIPT[script], resolveTranslationPlan(local, plan.target, chosen));
      if (got !== (chosen === plan.target ? null : chosen)) bad.push(`${display}×${local} chosen=${chosen}→${got}`);
    }
  }
  deepEqual(bad, []);
  ok(withChoice > 100);
});

test('推定で訳す組（同じ文字種の現地の言語が2つ以上あり、表示言語は入らない）は76組。表の先頭の言語として訳す。選べば0', () => {
  const guessed = [];
  for (const { display, local, plan } of PAIRS) {
    for (const script of plan.readableScripts) {
      const same = plan.languages.filter((language) => scriptOfLocalLanguage(language) === script);
      if (same.length >= 2 && !same.includes(plan.target)) {
        const source = resolveLineSource(SAMPLE_BY_SCRIPT[script], plan);
        equal(source, same[0], `${display}×${local}`);
        guessed.push(`${display}×${local}`);
        break;
      }
    }
  }
  equal(guessed.length, 76);
  const byLocal = {};
  for (const pair of guessed) byLocal[pair.split('×')[1]] = (byLocal[pair.split('×')[1]] ?? 0) + 1;
  deepEqual(byLocal, { EUR: 7, CHF: 10, CAD: 11, MYR: 12, PHP: 12, SGD: 12, ZAR: 12 });
});

test('要否の規則：真 ⇔ 現地の言語の文字種のうち OCR が読む文字種のどれかで訳元がある。要否が偽ならメモの組は []・真なら少なくとも1つの文字種で組ができる（13 × 33）', (t) => {
  let trueCount = 0;
  let falseCount = 0;
  for (const display of APP_LANGUAGES) {
    for (const local of CURRENCY_CODES) {
      const plan = planFor(local, display);
      const needs = needsTranslation(plan);
      if (needs) trueCount += 1;
      else falseCount += 1;
      if (plan.kind === 'legacy') {
        equal(needs, plan.primary != null);
        continue;
      }
      const independent = [...plan.readableScripts].some((script) => scriptsOf(plan).includes(script) && resolveLineSource(SAMPLE_BY_SCRIPT[script], plan) != null);
      equal(needs, independent, `${display}×${local}`);
      if (needs) ok(memoSourceGroups(Object.values(SAMPLE_BY_SCRIPT), plan).length > 0, `${display}×${local}`);
      else deepEqual(memoSourceGroups(Object.values(SAMPLE_BY_SCRIPT), plan), []);
    }
  }
  equal(trueCount + falseCount, 13 * 33);
  t.diagnostic(`翻訳が要る組 ${trueCount}・要らない組 ${falseCount}（13×33）`);
});

test('表示 ja × 今の7通貨（legacy）：訳先・要否・訳元・行ごとの訳元・メモの組が、今の式と同じ（7通貨 × 文の見本17 × 端末の一覧7つ）', () => {
  const OLD_PRIMARY = { USD: 'en', GBP: 'en', EUR: 'en', KRW: 'ko', TWD: 'zh-Hant', THB: 'th', JPY: null };
  const SENTENCES = ['CHEESE', '떡볶이', 'ราคาปกติ', '會員價', '会员价', '本日特売', 'チーズ', '$12.50', '', 'Сыр', 'Fromage frais', 'مرحبا', 'שלום', 'नमस्ते', 'Τυρί', 'SALE 특가', '牛肉麺 Beef'];
  equal(SENTENCES.length, 17);
  let combos = 0;
  for (const local of SEVEN) {
    for (const list of LISTS) {
      const target = resolveTranslationTarget('ja', list);
      deepEqual(target, { language: 'ja', deviceId: 'ja', fallbackFrom: null });
      const plan = resolveTranslationPlan(local, target.language);
      equal(plan.kind, 'legacy');
      equal(needsTranslation(plan), OLD_PRIMARY[local] != null);
      equal(primarySource(plan), OLD_PRIMARY[local]);
      equal(offersLocalLanguageChoice(plan), false);
      const oldGroups = OLD_PRIMARY[local] == null ? [] : [{ source: OLD_PRIMARY[local], lineIndexes: SENTENCES.map((_, i) => i) }];
      deepEqual(memoSourceGroups(SENTENCES, plan), oldGroups, local);
      for (const text of SENTENCES) {
        combos += 1;
        const oldSource = OLD_PRIMARY[local] == null ? null : resolveSourceLanguageForText(text, OLD_PRIMARY[local], 'ja');
        equal(resolveLineSource(text, plan), oldSource, `${local} ${text}`);
      }
    }
  }
  equal(combos, 7 * 7 * 17);
});

test('案内：現地の言語を選んだ後は出さない（chosen あり）。その旅行の OCR が読まない文字種だけの組では出さない（合成の計画で確かめる）', () => {
  // 14組すべてで、表の各言語を選ぶと案内が消える
  let withChoice = 0;
  for (const { plan } of PAIRS) {
    if (!offersLocalLanguageChoice(plan)) continue;
    for (const chosen of plan.languages) {
      withChoice += 1;
      equal(offersLocalLanguageChoice({ ...plan, chosen }), false, `${plan.local}/${plan.target} chosen=${chosen}`);
    }
  }
  ok(withChoice > 30);
  // 表には「同じ文字種の別の現地の言語が OCR の読まない文字種にある」組が無いので、合成の計画で OCR の条件を確かめる
  const synthetic = (readable) => ({ kind: 'general', local: 'USD', languages: ['zh-Hans', 'zh-Hant'], target: 'zh-Hans', chosen: null, readableScripts: new Set(readable) });
  equal(offersLocalLanguageChoice(synthetic(['latin'])), false, 'OCR が漢字を読まない');
  equal(offersLocalLanguageChoice(synthetic(['han'])), true, 'OCR が漢字を読む');
  equal(offersLocalLanguageChoice({ ...synthetic(['han']), target: 'en' }), false, '訳先が現地の言語に入らない');
  equal(offersLocalLanguageChoice({ ...synthetic(['han']), languages: ['zh-Hans'] }), false, '同じ文字種の別の現地の言語が無い');
});

// ─── 配線・構造 ───────────────────────────────────────────────────────────────────

const SRC = fileURLToPath(new URL('..', import.meta.url));
function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (/\.(ts|tsx|mjs)$/.test(name)) out.push(path);
  }
  return out;
}

test('構造：translation-plan-core.ts は画面・hook・サービスを import しない（型と純粋な値だけ）・日本語の文字列を持たない・後読みの正規表現を使わない・非同期を持たない', () => {
  const code = strip(read('./translation-plan-core.ts'));
  const imports = [...code.matchAll(/^import (?:type )?[^;]*? from '([^']+)';/gm)].map((m) => m[1]);
  deepEqual(imports.sort(), [
    '@/config/ocr-languages',
    '@/constants/currencies',
    '@/i18n/i18n-core',
    '@/lib/live-text-core',
    '@/lib/text-translation-core',
    '@/utils/conversion-display-core',
    '@/utils/extract-prices',
  ]);
  // 足した3つの import 先（U4）も、画面・native・react を import しない
  for (const rel of ['./text-translation-core.ts', '../utils/conversion-display-core.ts', '../utils/extract-prices.ts']) {
    const deps = [...strip(read(rel)).matchAll(/^(?:import|export) [^;]*? from '([^']+)';/gm)].map((m) => m[1]);
    deepEqual(deps.filter((dep) => /react|expo|native|@\/components|@\/hooks|\.tsx$/.test(dep)), [], rel);
  }
  // 画面に出る文字列（引用符の中）に日本語を持たない。文字種の判定の正規表現の範囲は文字そのものでよい
  const quoted = [...code.matchAll(/'[^'\n]*'|"[^"\n]*"|`[^`]*`/g)].map((m) => m[0]);
  deepEqual(quoted.filter((text) => /[　-ヿ一-鿿＀-￯]/.test(text)), [], '引用符の中の日本語');
  equal(/\(\?<[=!]/.test(code), false, '後読み');
  equal(/\bawait\b|\bPromise\b|\basync\b/.test(code), false, '非同期');
  equal(/\b(?:Intl|localStorage|fetch)\b/.test(code), false);
  // legacy の行ごとの訳元は、今の関数をそのまま呼ぶ（general の規則で置き換えない）
  ok(code.includes("resolveSourceLanguageForText(text, plan.primary, 'ja')"), 'legacy は今の関数');
  equal((code.match(/resolveSourceLanguageForText\(/g) ?? []).length, 1);
});

test('translation-plan-core を呼ぶのは、つないだファイルだけ（U3 の入れ物・hook と U4 の配線。許可リストを広げない。2026-12-27：国・地域からの候補の core〈通貨の表を見る〉を足した）', () => {
  const users = [];
  for (const file of walk(SRC)) {
    if (/\.(test|fixture)\.mjs$/.test(file) || file.endsWith('translation-plan-core.ts')) continue;
    if (readFileSync(file, 'utf8').includes('translation-plan-core')) users.push(file.slice(SRC.length).replace(/\\/g, '/'));
  }
  deepEqual(users.sort(), [
    'app/(tabs)/index.tsx',
    'app/(tabs)/translation.tsx',
    'components/camera/CameraPreview.native.tsx',
    'components/camera/CameraPreview.tsx',
    'components/camera/CameraPreview.web.tsx',
    'components/live-text/SmartCameraLayer.tsx',
    'hooks/use-screen-translation.ts',
    'hooks/use-supported-language-list.ts',
    'hooks/use-translation-target.ts',
    'lib/memo-translation-flow.ts',
    'lib/supported-languages-store.ts',
    'lib/translation-notice-core.ts',
    'lib/trip-local-language-core.ts',
    'lib/trip-region-language-core.ts',
  ]);
});

test('旧い表（translation-languages.ts）は消えた：旧い関数 getTranslationSourceLanguage を持つのは前後比較の試験とフィクスチャだけ（src の実行コードに無い）', () => {
  const holders = [];
  for (const file of walk(SRC)) {
    if (!/\.(ts|tsx|mjs)$/.test(file)) continue;
    const text = readFileSync(file, 'utf8');
    if (text.includes('getTranslationSourceLanguage') || text.includes('config/translation-languages')) holders.push(file.slice(SRC.length).replace(/\\/g, '/'));
  }
  for (const rel of holders) ok(/\.test\.mjs$|\.fixture\.mjs$/.test(rel), `旧い表を持つのは試験・フィクスチャだけ：${rel}`);
  ok(!readdirSync(fileURLToPath(new URL('../config', import.meta.url))).includes('translation-languages.ts'));
});

// ─── U3：訳先の読み込み（判断を実行する試験 ＋ hook の構造） ─────────────────────────

const { supportedFromEnvironment, translationTargetState } = core;
const { createSupportedLanguagesStore } = await import('./supported-languages-store.ts');

const shownTarget = (state) => (state.target == null ? null : [state.target.language, state.target.deviceId, state.target.fallbackFrom]);
const envOf = (osSupported, supportedLanguages) => async () => ({ osSupported, supportedLanguages });

test('supportedFromEnvironment：OS 非対応・環境なし・空の一覧（取得の失敗）は null。空の配列を「対応言語が無い」と読まない', () => {
  deepEqual(supportedFromEnvironment({ osSupported: true, supportedLanguages: ['en', 'ko'] }), ['en', 'ko']);
  equal(supportedFromEnvironment({ osSupported: false, supportedLanguages: [] }), null);
  equal(supportedFromEnvironment({ osSupported: false, supportedLanguages: ['en', 'ko'] }), null);
  equal(supportedFromEnvironment({ osSupported: true, supportedLanguages: [] }), null);
  equal(supportedFromEnvironment(null), null);
  equal(supportedFromEnvironment(undefined), null);
  equal(supportedFromEnvironment({ osSupported: true, supportedLanguages: null }), null);
  equal(supportedFromEnvironment({ osSupported: true, supportedLanguages: 'en' }), null);
  deepEqual(supportedFromEnvironment({ osSupported: true, supportedLanguages: ['en', '', 7, null, 'ko'] }), ['en', 'ko']);
  equal(supportedFromEnvironment({ osSupported: true, supportedLanguages: ['', 7] }), null);
});

test('訳先の決定（実行）：表示言語が対応言語にある／無い／どちらも無い・読み取りが失敗・OS 非対応・読み込み中', async () => {
  const run = async (display, read) => {
    const store = createSupportedLanguagesStore(read);
    const before = translationTargetState(display, store.getSnapshot());
    await store.load();
    return { before, after: translationTargetState(display, store.getSnapshot()) };
  };
  // 表示言語が対応言語にある
  let r = await run('ko', envOf(true, ['en', 'ko', 'ja']));
  deepEqual(shownTarget(r.after), ['ko', 'ko', null]);
  equal(r.after.ready, true);
  deepEqual(r.after.supported, ['en', 'ko', 'ja']);
  // 地域つき識別子
  r = await run('zh-Hant', envOf(true, ['zh', 'zh-TW', 'en']));
  deepEqual(shownTarget(r.after), ['zh-Hant', 'zh-TW', null]);
  // 表示言語が無い → 英語へ
  r = await run('th', envOf(true, ['zh-TW', 'en', 'ja']));
  deepEqual(shownTarget(r.after), ['en', 'en', 'th']);
  // どちらも無い → 翻訳しない
  r = await run('id', envOf(true, ['ja', 'ko']));
  equal(r.after.target, null);
  equal(r.after.ready, true);
  // 読み取りが失敗（reject・同期の例外）→ 一覧 null・表示言語のまま
  r = await run('th', async () => {
    throw new Error('native');
  });
  deepEqual(shownTarget(r.after), ['th', 'th', null]);
  equal(r.after.ready, true);
  equal(r.after.supported, null);
  r = await run('en', () => {
    throw new Error('sync');
  });
  deepEqual(shownTarget(r.after), ['en', 'en', null]);
  equal(r.after.ready, true);
  // OS 非対応（iOS 18 未満）・取得の失敗（空）→ null
  r = await run('th', envOf(false, []));
  deepEqual(shownTarget(r.after), ['th', 'th', null]);
  equal(r.after.supported, null);
  r = await run('th', envOf(true, []));
  equal(r.after.supported, null);
  // 読み込み中：ready は偽・一覧は null・表示言語のまま
  r = await run('th', envOf(true, ['en', 'ja']));
  equal(r.before.ready, false);
  equal(r.before.supported, null);
  deepEqual(shownTarget(r.before), ['th', 'th', null]);
  // 表示 ja はどの状態でも ja（今の動きを変えない）
  for (const read of [envOf(true, ['en', 'ko']), envOf(true, ['de']), envOf(false, []), envOf(true, []), async () => { throw new Error('x'); }]) {
    r = await run('ja', read);
    deepEqual(shownTarget(r.before), ['ja', 'ja', null]);
    deepEqual(shownTarget(r.after), ['ja', 'ja', null]);
  }
});

test('訳先の決定（実行）：表示言語が変わったら、覚えた一覧で決め直す（読み直さない）', async () => {
  let reads = 0;
  const store = createSupportedLanguagesStore(async () => {
    reads += 1;
    return { osSupported: true, supportedLanguages: ['en', 'ko', 'ja'] };
  });
  await store.load();
  const snapshot = store.getSnapshot();
  const sequence = ['ko', 'th', 'ja', 'id', 'en', 'zh-Hans', 'ko'].map((display) => shownTarget(translationTargetState(display, snapshot)));
  deepEqual(sequence, [['ko', 'ko', null], ['en', 'en', 'th'], ['ja', 'ja', null], ['en', 'en', 'id'], ['en', 'en', null], ['en', 'en', 'zh-Hans'], ['ko', 'ko', null]]);
  equal(reads, 1);
  // 同じ入力は同じ結果（読み込み前後でも、一覧が同じなら同じ）
  deepEqual(translationTargetState('ko', snapshot), translationTargetState('ko', snapshot));
});

test('入れ物：読みは1回だけ・何度 load しても同じ Promise・失敗も1回で覚える（再試行しない）・状態は変わるまで同じ参照', async () => {
  let reads = 0;
  const store = createSupportedLanguagesStore(async () => {
    reads += 1;
    return { osSupported: true, supportedLanguages: ['en'] };
  });
  const first = store.getSnapshot();
  equal(store.getSnapshot(), first, '読み込み中は同じ参照');
  deepEqual(first, { ready: false, supported: null, environment: null });
  const p1 = store.load();
  const p2 = store.load();
  equal(p1, p2);
  await p1;
  await store.load();
  equal(reads, 1);
  const done = store.getSnapshot();
  equal(store.getSnapshot(), done, '読み込み後も同じ参照');
  notEqual(done, first);
  deepEqual(done, { ready: true, supported: ['en'], environment: { osSupported: true, supportedLanguages: ['en'] } });
  // 失敗
  let failReads = 0;
  const failing = createSupportedLanguagesStore(async () => {
    failReads += 1;
    throw new Error('x');
  });
  await failing.load();
  await failing.load();
  equal(failReads, 1);
  deepEqual(failing.getSnapshot(), { ready: true, supported: null, environment: null });
});

test('入れ物：読み込みが済んだ時に購読者へ1回だけ知らせる・購読を外した者には知らせない', async () => {
  const store = createSupportedLanguagesStore(envOf(true, ['en', 'ko']));
  let a = 0;
  let b = 0;
  const offA = store.subscribe(() => {
    a += 1;
  });
  store.subscribe(() => {
    b += 1;
  });
  offA();
  equal(a + b, 0);
  await store.load();
  await store.load();
  equal(a, 0);
  equal(b, 1);
});

const HOOK_FILE = 'hooks/use-translation-target.ts';
const hookCode = () => strip(read(`../${HOOK_FILE}`));
const countOf = (text, re) => (text.match(re) ?? []).length;

test('hook の構造を数えて固定する：結ぶだけ（分岐・例外処理・状態・判断の関数を持たない）。読みの入れ物は1つ・useEffect で load を1回', () => {
  const code = hookCode();
  const imports = [...code.matchAll(/^import (?:type )?[^;]*? from '([^']+)';/gm)].map((m) => m[1]).sort();
  deepEqual(imports, ['@/i18n', '@/lib/supported-languages-store', '@/lib/text-translation-service', '@/lib/translation-plan-core', 'react']);
  equal(countOf(code, /\bexport\b/g), 3, '入れ物（言語選択の画面の hook も同じ物を使う）・訳先の hook・翻訳タブを開いた時の読み直しの hook');
  equal(countOf(code, /\bexport const supportedLanguagesStore = createSupportedLanguagesStore\(getTranslationEnvironment\);/g), 1, '入れ物は1つ');
  equal(countOf(code, /\bexport function useTranslationTarget\(\): TranslationTargetState\b/g), 1);
  equal(countOf(code, /\bexport function useReloadSupportedLanguages\(\): \(\) => void\b/g), 1);
  equal(countOf(code, /\buseAppLanguage\(\)/g), 1);
  equal(countOf(code, /\buseCallback\(/g), 1);
  equal(countOf(code, /\breloadIfNeeded\(/g), 1);
  equal(countOf(code, /\bshouldReloadSupportedLanguages\b/g), 2, '読み直すかの判断は core（import と、入れ物に渡す1か所）');
  ok(/reloadIfNeeded\(shouldReloadSupportedLanguages\)/.test(code), '判断の関数をそのまま渡す（表示言語・フラグで分けない）');
  ok(!/DEV_MULTILINGUAL_PREVIEW/.test(code), 'ビルドの種類で分けない');
  equal(countOf(code, /\buseSyncExternalStore\(/g), 1);
  equal(countOf(code, /\buseEffect\(/g), 1);
  equal(countOf(code, /\buseMemo\(/g), 1);
  equal(countOf(code, /\bcreateSupportedLanguagesStore\(/g), 1);
  equal(countOf(code, /\bgetTranslationEnvironment\b/g), 2, 'import と、入れ物に渡す1か所だけ');
  equal(countOf(code, /\btranslationTargetState\(/g), 1);
  equal(countOf(code, /\.load\(\)/g), 1);
  // 入れ物は関数の外（アプリの中で1つ）。関数の本体に入れ物を作らない
  const body = code.slice(code.indexOf('export function useTranslationTarget'));
  equal(countOf(body, /createSupportedLanguagesStore/g), 0);
  ok(code.indexOf('createSupportedLanguagesStore(') < code.indexOf('export function'));
  // 依存配列
  ok(/useEffect\(\(\) => \{\s*void supportedLanguagesStore\.load\(\);\s*\}, \[\]\);/.test(code), 'useEffect は空の依存で load だけ');
  ok(/useMemo\(\(\) => translationTargetState\(display, snapshot\), \[display, snapshot\]\)/.test(code), 'useMemo は表示言語と状態');
  ok(/useSyncExternalStore\(supportedLanguagesStore\.subscribe, supportedLanguagesStore\.getSnapshot, supportedLanguagesStore\.getSnapshot\)/.test(code));
  // 判断を持たない
  equal(countOf(code, /\bif\b|\belse\b|\bswitch\b|\btry\b|\bcatch\b|\?\?|&&|\|\||\?[^:]*:/g), 0, '分岐・例外処理');
  equal(countOf(code, /\buseState\b|\buseRef\b/g), 0);
  equal(countOf(code, /\bresolveTranslationTarget\b|\bsupportedFromEnvironment\b|\bresolveTranslationPlan\b/g), 0, '判断は core');
  equal(countOf(code, /\bawait\b|\basync\b/g), 0);
  const quoted = [...code.matchAll(/'[^'\n]*'|"[^"\n]*"|`[^`]*`/g)].map((m) => m[0]);
  deepEqual(quoted.filter((text) => /[　-ヿ一-鿿＀-￯]/.test(text)), []);
});

test('入れ物のファイルの構造：import は core だけ（react・画面・native を持たない）・読み取りは引数・1回だけの Promise を持つ', () => {
  const code = strip(read('./supported-languages-store.ts'));
  const imports = [...code.matchAll(/^import (?:type )?[^;]*? from '([^']+)';/gm)].map((m) => m[1]);
  deepEqual(imports, ['@/lib/monotonic-clock', '@/lib/translation-plan-core']);
  equal(countOf(code, /\bpending\b == null|pending == null/g), 2, '最初の読み（load）と、読み直し（reloadIfNeeded）が、まだ読んでいない時の分かれ道');
  equal(countOf(code, /\bread\(\)/g), 1, '読みは1か所（最初の読みも読み直しも run を通る）');
  equal(countOf(code, /\bcatch\b/g), 1);
  equal(countOf(code, /\bsettle\(/g), 1, '読みの結果を入れるのは run の1か所');
  equal(countOf(code, /\brun\(\)/g), 3, 'load と reloadIfNeeded（返らない読みの読み直し・通常の読み直し）の呼び出し（定義は含まない）');
  ok(/if \(!hasStalled\(readStartedAt, now\(\), SUPPORTED_LANGUAGES_READ_STALL_MS\)\) return pending;/.test(code), '読みの最中は、返らないとみなす時間の前は重ねない（E2・時計の戻りも返らないとみなす）');
  ok(/if \(!should\(snapshot\)\) return pending;/.test(code), '読みの最中でない時、条件を満たさない時は読み直さない');
  ok(/if \(mine !== generation\) return snapshot;\s*reading = false;/.test(code), '古い世代の読みの結果は採らず、読みの最中の印も戻さない（E2）');
  equal(/\bsetTimeout\b|\bsetInterval\b|\bfetch\b/.test(code), false);
});

test('U3 の hook と入れ物を呼ぶのは、つないだファイルだけ（hook は use-screen-translation だけ・入れ物は hook だけ。2026-12-27 PX-03：AI 翻訳の画面が、通常の翻訳が使えるかだけを読む）', () => {
  const rel = (file) => file.slice(SRC.length).replace(/\\/g, '/');
  const hookUsers = [];
  const storeUsers = [];
  for (const file of walk(SRC)) {
    if (/\.test\.mjs$/.test(file)) continue;
    const text = readFileSync(file, 'utf8');
    if (!file.endsWith('use-translation-target.ts') && text.includes('use-translation-target')) hookUsers.push(rel(file));
    if (!file.endsWith('supported-languages-store.ts') && !file.endsWith('translation-plan-core.ts') && text.includes('supported-languages-store')) storeUsers.push(rel(file));
  }
  // 言語選択の画面の hook（use-supported-language-list）は、同じ入れ物を使うため入れ物だけを取り出す
  deepEqual(hookUsers.sort(), ['app/proplus/ai-translate.tsx', 'hooks/use-screen-translation.ts', 'hooks/use-supported-language-list.ts']);
  deepEqual(storeUsers, ['hooks/use-translation-target.ts']);
});

// ─── 単位 A：U2 の検品の指摘の直し ───────────────────────────────────────────────

test('中黒（U+30FB）・長音符（U+30FC）・半角の長音符（U+FF70）だけではかなの行にしない（general）。legacy の今の関数は変えない', () => {
  const MID = cp(0x30fb);
  const LONG = cp(0x30fc);
  const HALF_LONG = cp(0xff70);
  // 今の detectDominantScript は、この3文字が1つあるだけで kana にする（変えない）。general はかなにしない
  const EXCEPTIONS = [
    ['김밥' + MID + '라면', 'hangul'],
    ['牛肉麵' + MID + '水餃', 'han'],
    ['牛肉麵' + LONG + '水餃', 'han'],
    ['AB' + MID + 'CD', 'latin'],
    ['ราคา' + MID + 'ปกติ', 'thai'],
    ['김밥' + HALF_LONG + '라면', 'hangul'],
  ];
  for (const [text, script] of EXCEPTIONS) {
    equal(detectDominantScript(text), 'kana', `今の関数は変えない ${JSON.stringify(text)}`);
    equal(detectLineScript(text), script, JSON.stringify(text));
  }
  // この3文字だけの行・数字と記号だけの行は none
  for (const text of [MID, LONG, HALF_LONG, MID + LONG, '12' + MID + '50', LONG + LONG]) equal(detectLineScript(text), 'none', JSON.stringify(text));
  // かなが1文字でもあれば kana（中黒・長音符があっても）
  for (const text of ['コーヒー' + MID + 'ケーキ', 'ラーメン', '牛肉' + MID + 'ぎょうざ', '김밥' + MID + 'ラ', '牛肉麵' + MID + 'ｱ', 'ｺｰﾋｰ']) equal(detectLineScript(text), 'kana', JSON.stringify(text));
  // 漢字とラテン文字が同じ数の行は、並びの先（han）
  equal(detectLineScript('AB 牛肉'), 'han');
  equal(detectLineScript('牛肉 AB'), 'han');
  equal(detectLineScript('ABC 牛肉'), 'latin');
});

test('中黒・長音符の行の訳元（general）：ko×KRW の 김밥・라면 は訳さない／en×TWD の 牛肉麵・水餃 は zh-Hant／en×KRW の 김밥・라면 は ko／ja の コーヒー・ケーキ は今までどおり', () => {
  const MID = cp(0x30fb);
  const kimbap = '김밥' + MID + '라면';
  const noodles = '牛肉麵' + MID + '水餃';
  const coffee = 'コーヒー' + MID + 'ケーキ';
  equal(resolveLineSource(kimbap, resolveTranslationPlan('KRW', 'ko')), null);
  equal(resolveLineSource(noodles, resolveTranslationPlan('TWD', 'en')), 'zh-Hant');
  equal(resolveLineSource(kimbap, resolveTranslationPlan('KRW', 'en')), 'ko');
  equal(resolveLineSource(coffee, resolveTranslationPlan('JPY', 'en')), 'ja');
  equal(resolveLineSource(coffee, resolveTranslationPlan('JPY', 'ko')), 'ja');
  equal(resolveLineSource(coffee, resolveTranslationPlan('TWD', 'en')), 'ja');
  equal(resolveLineSource('ー', resolveTranslationPlan('JPY', 'en')), null);
  equal(resolveLineSource(MID, resolveTranslationPlan('JPY', 'en')), null);
  // 表示 ja × 今の7通貨は legacy（別の関数）なので、この3文字の行の結果は今のまま
  for (const local of SEVEN) {
    for (const text of [kimbap, noodles, coffee, MID, 'ー']) {
      const plan = resolveTranslationPlan(local, 'ja');
      const oldPrimary = getTranslationSourceLanguage(local);
      equal(resolveLineSource(text, plan), oldPrimary == null ? null : resolveSourceLanguageForText(text, oldPrimary, 'ja'), `${local} ${JSON.stringify(text)}`);
    }
  }
  // 全13表示言語 × 33通貨：この3文字の行を訳元＝訳先にしない
  for (const display of APP_LANGUAGES) {
    for (const local of CURRENCY_CODES) {
      const plan = resolveTranslationPlan(local, display);
      for (const text of [kimbap, noodles, coffee]) {
        const source = resolveLineSource(text, plan);
        if (source != null) notEqual(source, plan.target, `${display}×${local}`);
      }
    }
  }
});

test('主な訳元は OCR が読む文字種を先に見る：ja×HKD は zh-Hant（H-X68 で OCR が漢字を読む）・ja×AED は en・ja×SGD は en。ja×INR は en。読む文字種に訳元が無ければ読まない文字種も見る', () => {
  const g = (local, target) => primarySource(resolveTranslationPlan(local, target));
  equal(g('HKD', 'ja'), 'zh-Hant');
  equal(g('AED', 'ja'), 'en');
  equal(g('SGD', 'ja'), 'en');
  equal(g('INR', 'ja'), 'en');
  equal(g('MYR', 'ja'), 'en');
  equal(g('CAD', 'ja'), 'en');
  equal(g('HKD', 'en'), 'zh-Hant');
  // 読む文字種（latin）に訳元が無い時は、読まない文字種（han・arabic・devanagari）の訳元
  equal(g('AED', 'en'), 'ar');
  equal(g('INR', 'en'), 'hi');
  equal(g('SGD', 'en'), 'zh-Hans');
  // 13表示言語 × 33通貨：読む文字種に訳元がある組では、primary はその文字種の訳元（読まない文字種の訳元を先にしない）
  for (const { display, local, plan } of PAIRS) {
    const readableSources = scriptsOf(plan)
      .filter((script) => plan.readableScripts.has(script))
      .map((script) => scriptSource(script, plan.languages, plan.target, plan.chosen))
      .filter((source) => source != null);
    if (readableSources.length > 0) equal(primarySource(plan), readableSources[0], `${display}×${local}`);
  }
});

const SCRIPT_KEYS = Object.keys(SAMPLE_BY_SCRIPT).filter((script) => script !== 'none');

test('設計上の限界：訳先と同じ文字種の別の現地の言語を訳元にする組は、文字からは区別できない（general・chosen なし）。OCR が読む文字種で 238 件・読まない文字種も入れて 242 件', () => {
  // 数え方：general の計画（表示言語 × 通貨）ごと・文字種ごとに、訳先がその文字種を使い（訳先は現地の言語に入らないので④で止まらない）、その文字種の行の訳元が null でない組
  let readable = 0;
  let all = 0;
  for (const { plan } of PAIRS) {
    for (const script of SCRIPT_KEYS) {
      const targetUsesScript = scriptOfLocalLanguage(plan.target) === script || (script === 'han' && plan.target === 'ja');
      if (!targetUsesScript || resolveLineSource(SAMPLE_BY_SCRIPT[script], plan) == null) continue;
      all += 1;
      if (plan.readableScripts.has(script)) readable += 1;
      // 訳先が現地の言語に入る組は④で訳さない。ここに数えるのは入らない組だけ
      ok(!plan.languages.includes(plan.target));
    }
  }
  equal(readable, 238);
  equal(all, 242);
  // 現地の言語を選べば（U8）、選んだ言語の文字種の行は選んだ言語として決まる（区別はできないが、利用者が決める）
});

test('文字種の判定の限り（設計書 §8）：アラビア・インドの数字だけの行は arabic・devanagari／全角のラテン文字と結合記号だけの行は none／× はラテン文字', () => {
  equal(detectLineScript(cp(0x661) + cp(0x662)), 'arabic');
  equal(detectLineScript(cp(0x967) + cp(0x968)), 'devanagari');
  equal(detectLineScript(cp(0xff21) + cp(0xff22)), 'none');
  equal(detectLineScript(cp(0x301) + cp(0x300)), 'none');
  equal(detectLineScript(cp(0xd7) + '2'), 'latin');
  equal(detectLineScript(cp(0xf7) + '2'), 'latin');
});

void cp;
