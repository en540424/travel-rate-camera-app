/**
 * GX-18 G3「地域の書式の読み込み（`region-format.ts`）」の検証（設計書 §2-14・§2-15・§4-2・INV-GX18-03）。
 *   (1) 公開フラグ（`SHOW_REGIONAL_FORMATS || DEV_MULTILINGUAL_PREVIEW`）が偽：どの地域の端末でも、端末の値を1回も読まない
 *       （`getLocales()`・`getCalendars()` を呼ばない）・`REGION_FORMAT` は既定・表示の区切りは `.`・`,` のまま・金額の表示が変更前と同じ
 *   (2) 真：起動の時（モジュールの読み込み）に1回だけ読み、端末の区切りが表示に出る。動いている間に端末の値が変わっても前の値のまま
 *   (3) 静的：`setDisplaySeparators(` の呼び出しは `format.ts`（定義）と `region-format.ts`（モジュールの最上位の1か所）だけ・
 *       `_layout.tsx` の先頭の import・listener を使わない・フラグの値（`SHOW_REGIONAL_FORMATS = false`・既存のフラグは不変）
 *
 * `region-format.ts` は `@/config/feature-flags`（`__DEV__`）・`expo-localization`（native の読み取りファイルが import）を使うので、
 * 解決フックでその2つだけを差し替え、`./region-format-device` は読み込みごとに Node 用（空）か native 用かを選んで、**実際にモジュールを読み込んで**確かめる。
 */
import { deepEqual, equal, ok, throws } from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { register } from 'node:module';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
// 後から登録した物が先に呼ばれる。差し替えの値は読み込みの時の globalThis から取る（フックは別スレッドなので、値は差し替えるモジュールの本文の中で読む）。
// 読み込みごとに別のモジュールにするため、差し替え側の URL に親の URL の印を付ける。`native=1` の読み込みでは './region-format-device' を native 用へ向ける
const STUB_HOOK = `
export async function resolve(specifier, context, next) {
  const parent = context.parentURL ?? '';
  const tag = '#' + encodeURIComponent(parent);
  if (specifier === 'expo-localization') {
    return { url: 'data:text/javascript,' + encodeURIComponent('export const getLocales = (...a) => globalThis.__getLocales(...a); export const getCalendars = (...a) => globalThis.__getCalendars(...a);') + tag, shortCircuit: true };
  }
  if (specifier === '@/config/feature-flags') {
    return { url: 'data:text/javascript,' + encodeURIComponent('export const SHOW_MULTILINGUAL_UI = globalThis.__flags.multilingual; export const DEV_MULTILINGUAL_PREVIEW = globalThis.__flags.dev; export const SHOW_REGIONAL_FORMATS = globalThis.__flags.regional;') + tag, shortCircuit: true };
  }
  if (specifier === './region-format-device' && /[?&]native=1/.test(parent)) return next('./region-format-device.native.ts', context);
  return next(specifier, context);
}`;
register(`data:text/javascript,${encodeURIComponent(STUB_HOOK)}`);

const F = await import('../utils/format.ts');
const R = await import('../utils/region-format-core.ts');

let caseNo = 0;
const calls = { locales: 0, calendars: 0 };
/** フラグと端末の値を決めて `region-format.ts` を新しく読み込む（読み込みの時に1回だけ読まれる） */
async function load({ regional = false, dev = false, multilingual = false, locales, calendars = [], native = true, throwOnRead = false }) {
  calls.locales = 0;
  calls.calendars = 0;
  F.setDisplaySeparators(R.DEFAULT_SEPARATORS);
  F.setRegionalFormatsEnabled(false);
  globalThis.__flags = { regional, dev, multilingual };
  globalThis.__getLocales = () => {
    calls.locales++;
    if (throwOnRead) throw new Error('module なし');
    return typeof locales === 'function' ? locales() : locales;
  };
  globalThis.__getCalendars = () => {
    calls.calendars++;
    if (throwOnRead) throw new Error('module なし');
    return calendars;
  };
  return import(`./region-format.ts?case=${caseNo++}${native ? '&native=1' : ''}`);
}

afterEach(() => {
  F.setDisplaySeparators(R.DEFAULT_SEPARATORS);
  F.setRegionalFormatsEnabled(false);
});

/** Node の Intl から端末の地域の値を作る（getLocales の1要素と同じ形） */
function deviceLocale(tag) {
  const parts = new Intl.NumberFormat(tag).formatToParts(1234567.5);
  return {
    languageTag: tag,
    regionCode: tag.split('-')[1] ?? null,
    decimalSeparator: parts.find((p) => p.type === 'decimal')?.value ?? null,
    digitGroupingSeparator: parts.find((p) => p.type === 'group')?.value ?? null,
  };
}
const TAGS = ['ja-JP', 'en-US', 'en-GB', 'en-IN', 'de-DE', 'de-CH', 'fr-FR', 'fr-CH', 'es-ES', 'it-IT', 'pt-BR', 'ru-RU', 'sv-SE', 'pl-PL', 'cs-CZ', 'ar-EG', 'hi-IN', 'th-TH', 'ko-KR', 'zh-CN', 'vi-VN', 'id-ID', 'tr-TR', 'nl-NL'];
const CAL = [{ firstWeekday: 2, uses24hourClock: false, timeZone: 'Europe/Berlin' }];

// 変更前の金額・レートの表示（固定の見本。例）
const SAMPLES = () => [
  F.formatJpy(1234567),
  F.formatForeign(1234.5, 'USD'),
  F.formatRate(152.5, 'USD'),
  F.formatHomeAmount(15000, 'KRW'),
  F.formatTripRate(1370.25, 'USD', 'KRW'),
  F.formatShortRate(152.5, 'USD', 'JPY'),
  F.formatManualRate(152.5, 'USD', 'JPY'),
  JSON.stringify(F.formatAxisLabelsForHome(150000, 'JPY')),
  JSON.stringify(F.formatAxisLabelsForHome(1500000, 'KRW')),
];
const BASE = ['¥1,234,567', '$1,234.50', '1 USD = ¥152.50', '₩15,000', '1 USD = 1,370.25 KRW', '¥152.5', '1 USD = ¥152.5', '{"top":"¥15万","half":"¥7.5万","zero":"¥0"}', '{"top":"₩1,500,000","half":"₩750,000","zero":"₩0"}'];

// ─── (1) フラグが偽：端末の値を読まない・表示が変わらない ─────────────────────────────

test('フラグが偽（今の本番）：どの地域の端末でも getLocales()・getCalendars() を呼ばず、REGION_FORMAT は既定・表示の区切りは変わらない', async (t) => {
  let n = 0;
  for (const tag of TAGS) {
    for (const native of [true, false]) {
      for (const multilingual of [false, true]) {
        // multilingual（SHOW_MULTILINGUAL_UI）が真でも、地域の書式のフラグが偽なら端末の値は読まない（別のフラグ）
        const { mod } = { mod: await load({ regional: false, dev: false, multilingual, locales: [deviceLocale(tag)], calendars: CAL, native }) };
        equal(calls.locales, 0, `${tag}: getLocales を呼ばない`);
        equal(calls.calendars, 0, `${tag}: getCalendars を呼ばない`);
        deepEqual(mod.REGION_FORMAT, R.DEFAULT_REGION_FORMAT, tag);
        deepEqual(mod.getRegionFormat(), R.DEFAULT_REGION_FORMAT, tag);
        equal(mod.REGION_FORMAT, R.DEFAULT_REGION_FORMAT, 'フラグが偽は既定の定数そのもの');
        deepEqual(F.getDisplaySeparators(), R.DEFAULT_SEPARATORS, tag);
        equal(F.getRegionalFormatsEnabled(), false, `${tag}: 書式の関数を通らない数字は今の式のまま（G3b）`);
        deepEqual(SAMPLES(), BASE, `${tag}: 金額・レートの表示が変更前と同じ`);
        n++;
      }
    }
  }
  t.diagnostic(`ℹ フラグが偽：${n} 通り（ロケール${TAGS.length}×native 2×multilingual 2）で端末の値の読み取り 0 回・表示の違い 0`);
});

test('フラグが偽：読み取りが例外でも（module が無い Build）落ちず、何も読まない', async () => {
  const { REGION_FORMAT } = await load({ locales: [deviceLocale('de-DE')], throwOnRead: true });
  deepEqual(REGION_FORMAT, R.DEFAULT_REGION_FORMAT);
  equal(calls.locales + calls.calendars, 0);
});

// ─── (2) フラグが真：起動の時に1回だけ読む ────────────────────────────────────

test('REGION_FORMAT は凍らせてある（入れ子の separators も）。書き換えられない・読み直し（?case=N）で地域を差し替える仕組みは壊れない', async () => {
  for (const regional of [false, true]) {
    for (const tag of ['ja-JP', 'de-DE', 'en-US']) {
      const mod = await load({ regional, locales: [deviceLocale(tag)], calendars: CAL });
      ok(Object.isFrozen(mod.REGION_FORMAT), `${regional} ${tag}: REGION_FORMAT`);
      ok(Object.isFrozen(mod.REGION_FORMAT.separators), `${regional} ${tag}: separators`);
      throws(() => { mod.REGION_FORMAT.clock = '12h'; }, TypeError);
      throws(() => { mod.REGION_FORMAT.separators.decimal = ','; }, TypeError);
      throws(() => { mod.REGION_FORMAT.firstWeekday = 3; }, TypeError);
      equal(mod.getRegionFormat(), mod.REGION_FORMAT);
    }
  }
  // 凍らせても、読み直した別の読み込みは地域ごとの別の値（差し替えの仕組みが壊れない）
  const de = await load({ regional: true, locales: [deviceLocale('de-DE')], calendars: CAL });
  const jp = await load({ regional: true, locales: [deviceLocale('ja-JP')], calendars: CAL });
  equal(de.REGION_FORMAT.separators.decimal, ',');
  equal(jp.REGION_FORMAT.separators.decimal, '.');
  // 既定の定数も凍る（フラグが偽の REGION_FORMAT は既定の定数そのもの）
  ok(Object.isFrozen(R.DEFAULT_REGION_FORMAT) && Object.isFrozen(R.DEFAULT_REGION_FORMAT.separators));
});

test('フラグが真（地域の書式の公開フラグ・開発の Build のどちらでも）：起動の時に1回だけ読み、ドイツの区切りが表示に出る', async () => {
  for (const flags of [{ regional: true }, { dev: true }, { regional: true, dev: true }]) {
    const { REGION_FORMAT } = await load({ ...flags, locales: [deviceLocale('de-DE')], calendars: CAL });
    equal(calls.locales, 1, 'getLocales は読み込みで1回');
    equal(calls.calendars, 1, 'getCalendars は読み込みで1回');
    deepEqual(REGION_FORMAT.separators, { decimal: ',', grouping: '.' });
    equal(REGION_FORMAT.regionCode, 'DE');
    equal(REGION_FORMAT.firstWeekday, 1);
    equal(REGION_FORMAT.clock, '12h');
    deepEqual(F.getDisplaySeparators(), { decimal: ',', grouping: '.' });
    equal(F.getRegionalFormatsEnabled(), true, '地域の書式が有効の印が1回立つ（G3b）');
    equal(F.formatPlainAmount(1234.5), '1.234,5');
    equal(F.formatForeign(1234.5, 'USD'), '$1.234,50');
    equal(F.formatJpy(1234567), '¥1.234.567');
    // 何回表示しても読み取りは増えず、後から端末の値が変わっても前の値のまま（次の起動から効く）
    globalThis.__getLocales = () => { calls.locales++; return [deviceLocale('fr-FR')]; };
    for (let i = 0; i < 5; i++) F.formatForeign(1, 'USD');
    equal(calls.locales, 1);
    equal(F.formatForeign(1234.5, 'USD'), '$1.234,50');
  }
});

test('フラグが真：日本・米国・英国・インド（hi-IN）の地域の既定は、変更前と表示が同じ（INV-GX18-03 (b)）', async () => {
  for (const tag of ['ja-JP', 'en-US', 'en-GB', 'hi-IN', 'th-TH', 'ko-KR', 'zh-CN']) {
    await load({ dev: true, locales: [deviceLocale(tag)], calendars: [{ firstWeekday: 1, uses24hourClock: true }] });
    equal(calls.locales, 1);
    deepEqual(SAMPLES(), BASE, tag);
  }
});

test('フラグが真：地域によって区切りが変わる（ドイツ・フランス・スイス独語・ロシア）／Web・Node（読み取りが空）は既定', async () => {
  const seen = {};
  for (const tag of ['de-DE', 'fr-FR', 'de-CH', 'ru-RU', 'pl-PL', 'es-ES']) {
    await load({ dev: true, locales: [deviceLocale(tag)] });
    seen[tag] = F.formatForeign(1234567.5, 'USD');
  }
  equal(seen['de-DE'], '$1.234.567,50');
  const chGroup = deviceLocale('de-CH').digitGroupingSeparator; // Node の ICU では U+0027。iOS が U+2019 を返すかは未確認（どちらでも許可の文字）
  ok(["'", '’'].includes(chGroup), chGroup);
  equal(seen['de-CH'], `$1${chGroup}234${chGroup}567.50`);
  ok(seen['fr-FR'].startsWith('$1') && seen['fr-FR'].endsWith('567,50'), seen['fr-FR']);
  ok(seen['ru-RU'].endsWith('567,50'), seen['ru-RU']);
  // Web・Node：native でない読み取り（空の配列）は、フラグが真でも既定
  const web = await load({ dev: true, locales: [deviceLocale('de-DE')], native: false });
  equal(calls.locales, 0, 'Web・Node の読み取りは expo-localization を呼ばない');
  deepEqual(web.REGION_FORMAT.separators, R.DEFAULT_SEPARATORS);
  deepEqual(SAMPLES(), BASE);
});

test('フラグが真：読み取りが例外・空・不正な値でも落ちず、その項目は既定', async () => {
  const thrown = await load({ dev: true, locales: [deviceLocale('de-DE')], throwOnRead: true });
  deepEqual(thrown.REGION_FORMAT, { ...R.DEFAULT_REGION_FORMAT, separators: R.DEFAULT_SEPARATORS });
  for (const locales of [[], null, [null], [{}], [{ decimalSeparator: '٫', digitGroupingSeparator: '٬' }]]) {
    const m = await load({ dev: true, locales });
    deepEqual(m.REGION_FORMAT.separators, R.DEFAULT_SEPARATORS);
    deepEqual(SAMPLES(), BASE);
  }
});

// ─── (3) 静的 ───────────────────────────────────────────────────────────

const SRC = join(import.meta.dirname, '..');
const lf = (s) => s.replace(/\r\n/g, '\n');
const code = (s) => lf(s).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const read = (...p) => lf(readFileSync(join(SRC, ...p), 'utf8'));
function listFiles(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...listFiles(p));
    else if (/\.(ts|tsx)$/.test(name) && !/\.d\.ts$/.test(name)) out.push(p);
  }
  return out;
}
const rel = (f) => f.replace(/\\/g, '/').split('/src/')[1];

test('静的：setDisplaySeparators( を呼ぶのは region-format.ts のモジュールの最上位の1か所だけ（format.ts は定義）', () => {
  const users = listFiles(SRC)
    .filter((f) => !/\.test\./.test(f) && /setDisplaySeparators\(/.test(code(readFileSync(f, 'utf8'))))
    .map(rel)
    .sort();
  deepEqual(users, ['i18n/region-format.ts', 'utils/format.ts']);
  const fmt = code(read('utils', 'format.ts'));
  equal((fmt.match(/setDisplaySeparators\(/g) ?? []).length, 1, 'format.ts は定義だけ');
  ok(/export function setDisplaySeparators\(/.test(fmt));
  const rf = code(read('i18n', 'region-format.ts'));
  equal((rf.match(/setDisplaySeparators\(/g) ?? []).length, 1);
  // 関数の本体の外（行頭＝インデントなし）にある・フラグの条件の後ろ
  // 最上位の `if (REGIONAL_FORMATS) { … }` の中だけ（G3b で setRegionalFormatsEnabled(true) を同じ条件の中に足した）
  ok(/^if \(REGIONAL_FORMATS\) \{\n {2}setDisplaySeparators\(REGION_FORMAT\.separators\);\n(?: *\n)* {2}setRegionalFormatsEnabled\(true\);\n\}$/m.test(rf), 'モジュールの最上位で、フラグが真の時だけ1回');
  equal((rf.match(/setRegionalFormatsEnabled\(/g) ?? []).length, 1, 'setRegionalFormatsEnabled も1回だけ');
  equal((rf.match(/^\s+setDisplaySeparators\(/gm) ?? []).length, 1, '関数の中では呼ばない（最上位の if の中の1か所だけ）');
  // setDisplaySeparators を値として渡す・別名で呼ぶ使い方もしない（動いている間に呼ぶ道を作らない）
  for (const f of listFiles(SRC).filter((x) => !/\.test\./.test(x))) {
    const src = code(readFileSync(f, 'utf8'));
    const refs = (src.match(/\bsetDisplaySeparators\b/g) ?? []).length;
    if (rel(f) === 'utils/format.ts') equal(refs, 1, 'format.ts は定義の1つだけ');
    else if (rel(f) === 'i18n/region-format.ts') equal(refs, 2, 'import と呼び出し');
    else equal(refs, 0, `${rel(f)} が setDisplaySeparators に触れていない`);
  }
  // setRegionalFormatsEnabled も同じ（format.ts は定義の1つ、region-format.ts は import と1回の呼び出し。他は触れない・値としても渡さない）
  const enabledUsers = listFiles(SRC)
    .filter((f) => !/\.test\./.test(f) && /setRegionalFormatsEnabled\(/.test(code(readFileSync(f, 'utf8'))))
    .map(rel)
    .sort();
  deepEqual(enabledUsers, ['i18n/region-format.ts', 'utils/format.ts']);
  ok(/export function setRegionalFormatsEnabled\(/.test(fmt));
  equal((fmt.match(/setRegionalFormatsEnabled\(/g) ?? []).length, 1, 'format.ts は定義だけ');
  for (const f of listFiles(SRC).filter((x) => !/\.test\./.test(x))) {
    const refs = (code(readFileSync(f, 'utf8')).match(/\bsetRegionalFormatsEnabled\b/g) ?? []).length;
    if (rel(f) === 'utils/format.ts') equal(refs, 1, 'format.ts は定義の1つだけ');
    else if (rel(f) === 'i18n/region-format.ts') equal(refs, 2, 'import と呼び出し');
    else equal(refs, 0, `${rel(f)} が setRegionalFormatsEnabled に触れていない`);
  }
});

test('静的：region-format.ts はフラグが偽の時に端末の値を読まない・listener を使わない・expo-localization の内部を import しない', () => {
  const rf = code(read('i18n', 'region-format.ts'));
  ok(rf.includes('const REGIONAL_FORMATS = SHOW_REGIONAL_FORMATS || DEV_MULTILINGUAL_PREVIEW;'));
  ok(/import \{ DEV_MULTILINGUAL_PREVIEW, SHOW_REGIONAL_FORMATS \} from '@\/config\/feature-flags';/.test(rf));
  // 端末の値の読み取りはフラグの条件の中だけ（全体の式は1つ）
  ok(/REGIONAL_FORMATS\s*\?\s*resolveRegionFormat\(\{ enabled: true, locales: readDeviceLocales\(\), calendars: readDeviceCalendars\(\) \}\)\s*:\s*DEFAULT_REGION_FORMAT/.test(rf));
  equal((rf.match(/readDeviceLocales\(\)/g) ?? []).length, 1);
  equal((rf.match(/readDeviceCalendars\(\)/g) ?? []).length, 1);
  ok(!/addLocaleListener|useLocales\(|useCalendars\(|expo-localization|Localization/.test(rf), 'listener・hook・expo-localization を使わない');
  // 読み取りのファイル：expo-localization の入口（公開の関数）だけ・try で包む・listener なし
  const dev = code(read('i18n', 'region-format-device.native.ts'));
  ok(/import \{ getCalendars, getLocales \} from 'expo-localization';/.test(dev));
  ok(!/expo-localization\/build|addLocaleListener|useLocales\(|useCalendars\(/.test(dev));
  ok(/try \{\s*return getLocales\(\);\s*\} catch \{\s*return \[\];\s*\}/.test(dev));
  ok(/try \{\s*return getCalendars\(\);\s*\} catch \{\s*return \[\];\s*\}/.test(dev));
  equal((dev.match(/getLocales\(/g) ?? []).length, 1);
  equal((dev.match(/getCalendars\(/g) ?? []).length, 1);
  // Web・Node：値の import が無く、空を返すだけ
  const web = code(read('i18n', 'region-format-device.ts'));
  ok(!/^import (?!type)/m.test(web));
  ok(/readDeviceLocales\(\): DeviceLocale\[\] \{\s*return \[\];\s*\}/.test(web));
  ok(/readDeviceCalendars\(\): DeviceCalendar\[\] \{\s*return \[\];\s*\}/.test(web));
});

test('静的：端末の地域を読む所は2つ（入力の小数点＝device-number-format.native.ts・表示の区切り等＝region-format-device.native.ts）。どちらも起動の時の1回で、同じ値になる理由がコメントにある', () => {
  const readers = listFiles(SRC)
    .filter((f) => !/\.test\./.test(f) && /\bgetLocales\(/.test(code(readFileSync(f, 'utf8'))))
    .map(rel)
    .sort();
  // device-locales.native.ts（表示言語・多言語の後ろ）・device-currency.native.ts（通貨）は前からある
  deepEqual(readers, ['i18n/device-currency.native.ts', 'i18n/device-locales.native.ts', 'i18n/device-number-format.native.ts', 'i18n/region-format-device.native.ts']);
  const comment = read('i18n', 'region-format-device.native.ts');
  ok(comment.includes('device-number-format.native.ts') && comment.includes('読む値は同じ') && comment.includes('起動の時にモジュールを読み込んだ1回だけ'));
});

test('静的：_layout.tsx の最初の import が @/i18n/region-format（最初の描画の前にモジュールが読まれる）', () => {
  const layout = code(read('app', '_layout.tsx'));
  const firstImport = layout.match(/^import .*$/m)[0];
  equal(firstImport, "import '@/i18n/region-format';");
  equal((layout.match(/@\/i18n\/region-format/g) ?? []).length, 1);
});

test('静的：公開フラグ SHOW_REGIONAL_FORMATS は false で足しただけ。既存のフラグの値は変えない', () => {
  const flags = read('config', 'feature-flags.ts');
  ok(/^export const SHOW_REGIONAL_FORMATS = false;$/m.test(flags));
  equal((flags.match(/SHOW_REGIONAL_FORMATS/g) ?? []).length >= 1, true);
  ok(/^export const SHOW_PRO = true;$/m.test(flags));
  ok(/^export const DEV_BYPASS_FREE_LIMITS = __DEV__ \|\| STANDALONE_DEV;$/m.test(flags));
  ok(/^export const SHOW_PRO_PLUS = false;$/m.test(flags));
  ok(/^export const DEV_PRO_PLUS_PREVIEW = __DEV__ \|\| STANDALONE_DEV;$/m.test(flags));
  ok(/^export const PRO_PLUS_QA = process\.env\.EXPO_PUBLIC_PRO_PLUS_QA === '1';$/m.test(flags));
  ok(/^export const SHOW_MULTILINGUAL_UI = false;$/m.test(flags));
  ok(/^export const DEV_MULTILINGUAL_PREVIEW = __DEV__ \|\| STANDALONE_DEV;$/m.test(flags));
  // フラグの宣言の数（GX-18 で足した 1 つと、後の PP-09-A の SHOW_ITINERARY_IMPORT・PP-09 の SHOW_AI_ASSISTANT、PC の要らない DEV旅レートの STANDALONE_DEV で 11）
  ok(/^export const STANDALONE_DEV = process\.env\.EXPO_PUBLIC_TABIRATE_STANDALONE === '1';$/m.test(flags));
  ok(/^export const SHOW_ITINERARY_IMPORT = false;$/m.test(flags));
  ok(/^export const SHOW_AI_ASSISTANT = false;$/m.test(flags));
  equal((flags.match(/^export const /gm) ?? []).length, 11);
});

test('静的：GX-18 の G3 のファイルは DB・保存・課金・OCR を import しない（INV-GX18-01・02）', () => {
  const files = ['utils/region-format-core.ts', 'i18n/region-format.ts', 'i18n/region-format-device.ts', 'i18n/region-format-device.native.ts', 'utils/format.ts', 'utils/money-core.ts', 'utils/analytics-core.ts'];
  for (const f of files) {
    const src = code(read(...f.split('/')));
    ok(!/@\/db\b|db\/queries|expo-sqlite|react-native-purchases|use-purchases|extract-prices|save-values-core/.test(src), f);
  }
});
