/**
 * GX-18 G1 commit B「端末の小数点を読む配線」の検証（設計書 §4-1・§4-2・§5 G1・決め D1（改訂）・D15（改訂））。
 *
 * 守る物：
 *   (1) 公開フラグ（`SHOW_MULTILINGUAL_UI || DEV_MULTILINGUAL_PREVIEW`）が偽の間は、端末の小数点は何があっても null
 *       ＝全部の欄の解析・打つ時の守り・入力欄へ入れる初期値の文字列が `51b1fb2`（commit B の前）と1ビットも変わらない
 *   (2) 真の時だけ端末の小数点（`.`・`,`。それ以外は null）。起動の時に1回だけ読む（動いている間の変更は次の起動から）
 *   (3) 端末の値を読む所は1か所（`device-number-format.native.ts`）。純粋のファイルに import を足さない
 *
 * `device-number-format.native.ts` は `expo-localization`・`@/config/feature-flags`（`__DEV__`）を import するので、
 * 下の解決フックでその2つだけを差し替えて、**実際にモジュールを読み込んで**確かめる。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { register } from 'node:module';
import { join } from 'node:path';
import { test } from 'node:test';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
// 後から登録した物が先に呼ばれる：`expo-localization` と公開フラグだけを差し替える。差し替えの値は読み込みの時の globalThis から取る
// （読み込みごとに別のモジュールにするため、親の URL〈`?case=N`〉を差し替え側の URL の後ろに付ける）
const STUB_HOOK = `
export async function resolve(specifier, context, next) {
  const tag = '#' + encodeURIComponent(context.parentURL ?? '');
  if (specifier === 'expo-localization') {
    return { url: 'data:text/javascript,' + encodeURIComponent('export const getLocales = (...a) => globalThis.__getLocales(...a);') + tag, shortCircuit: true };
  }
  if (specifier === '@/config/feature-flags') {
    return { url: 'data:text/javascript,' + encodeURIComponent('export const SHOW_MULTILINGUAL_UI = globalThis.__flags.show; export const DEV_MULTILINGUAL_PREVIEW = globalThis.__flags.dev;') + tag, shortCircuit: true };
  }
  return next(specifier, context);
}`;
register(`data:text/javascript,${encodeURIComponent(STUB_HOOK)}`);

const L = await import('./device-locale-core.ts');
const D = await import('../utils/decimal-input.ts');
const web = await import('./device-number-format.ts');

let caseNo = 0;
/** フラグと端末の値を決めて、`device-number-format.native.ts` を新しく読み込む（読み込みの時に1回だけ読まれる） */
async function loadNative({ show = false, dev = false, locales, throwOnRead = false }) {
  const calls = { n: 0 };
  globalThis.__flags = { show, dev };
  globalThis.__getLocales = () => {
    calls.n++;
    if (throwOnRead) throw new Error('module なし');
    return typeof locales === 'function' ? locales() : locales;
  };
  const mod = await import(`./device-number-format.native.ts?case=${caseNo++}`);
  return { mod, calls };
}

const DE = [{ decimalSeparator: ',', digitGroupingSeparator: '.', regionCode: 'DE', languageTag: 'de-DE' }];
const JP = [{ decimalSeparator: '.', digitGroupingSeparator: ',', regionCode: 'JP', languageTag: 'ja-JP' }];

// ─── 純粋関数（§4-1・§4-2 の表）──────────────────────────────────────────

test('inputDecimalSeparatorOf：フラグが偽なら端末の値が何でも null・真なら端末の値（.・, 以外は null）（§4-2 の表）', () => {
  for (const locales of [[{ decimalSeparator: ',' }], [{ decimalSeparator: '.' }], [{ decimalSeparator: '٫' }], [], null, undefined, [null]]) {
    equal(L.inputDecimalSeparatorOf(false, locales), null);
  }
  equal(L.inputDecimalSeparatorOf(true, [{ decimalSeparator: ',' }]), ',');
  equal(L.inputDecimalSeparatorOf(true, [{ decimalSeparator: '.' }]), '.');
  for (const locales of [[{ decimalSeparator: '٫' }], [{ decimalSeparator: '' }], [{ decimalSeparator: null }], [{}], [], null, undefined, [null]]) {
    equal(L.inputDecimalSeparatorOf(true, locales), null);
  }
  // 先頭の地域だけを見る（今の decimalSeparatorFromLocales と同じ）
  equal(L.inputDecimalSeparatorOf(true, [{ decimalSeparator: ',' }, { decimalSeparator: '.' }]), ',');
  // 真偽値以外（フラグの取り違え）は「真」とみなさない
  equal(L.inputDecimalSeparatorOf('true', [{ decimalSeparator: ',' }]), null);
  equal(L.inputDecimalSeparatorOf(1, [{ decimalSeparator: ',' }]), null);
});

test('§4-1 の表：groupingSeparatorFromLocales・regionCodeFromLocales・calendarPrefsFromCalendars', () => {
  equal(L.groupingSeparatorFromLocales([{ digitGroupingSeparator: '.' }]), '.');
  equal(L.groupingSeparatorFromLocales([{ digitGroupingSeparator: ' ' }]), ' ');
  for (const x of [[{ digitGroupingSeparator: '' }], [{ digitGroupingSeparator: ',,' }], [{}], [], null, [null]]) equal(L.groupingSeparatorFromLocales(x), null);
  equal(L.regionCodeFromLocales([{ regionCode: 'de' }]), 'DE');
  equal(L.regionCodeFromLocales([{ regionCode: ' US ' }]), 'US');
  for (const x of [[{ regionCode: '419' }], [{ regionCode: '' }], [{ regionCode: null }], [], null]) equal(L.regionCodeFromLocales(x), null);
  deepEqual(L.calendarPrefsFromCalendars([{ firstWeekday: 2, uses24hourClock: true }]), { firstWeekday: 2, uses24hourClock: true });
  for (const w of [0, 8, 1.5, '2']) equal(L.calendarPrefsFromCalendars([{ firstWeekday: w }]).firstWeekday, null);
  equal(L.calendarPrefsFromCalendars([{ uses24hourClock: 'true' }]).uses24hourClock, null);
  for (const x of [[], null, [null]]) deepEqual(L.calendarPrefsFromCalendars(x), { firstWeekday: null, uses24hourClock: null });
});

// ─── Web・Node ───────────────────────────────────────────────────────────

test('Web・Node の deviceDecimalSeparator() は null（端末の小数点を読まない）', () => {
  equal(web.deviceDecimalSeparator(), null);
});

// ─── 実行：フラグが偽（今の本番）────────────────────────────────────────

test('フラグが偽：端末が「,」でも null を返し、getLocales() を1回も呼ばない（今の本番は 51b1fb2 と同じ）', async () => {
  for (const locales of [DE, JP, [], null]) {
    const { mod, calls } = await loadNative({ show: false, dev: false, locales });
    equal(mod.deviceDecimalSeparator(), null);
    equal(mod.deviceDecimalSeparator(), null);
    equal(calls.n, 0, 'フラグが偽の時は getLocales() を呼ばない');
  }
});

test('フラグが偽：全部の欄の解析・打つ時の守り・入力欄の初期値の文字列は、端末の小数点 null の時と同じ（文字の組み合わせを全部。長さ5まで）', { timeout: 120000 }, async (t) => {
  const { mod } = await loadNative({ show: false, dev: false, locales: DE });
  const sep = mod.deviceDecimalSeparator();
  equal(sep, null);
  const chars = ['0', '1', '5', '9', '.', ',', ' ', 'e', '-', '１'];
  let n = 0;
  const check = (s) => {
    for (const kind of ['amount', 'rate']) {
      for (const m of [undefined, 0, 2]) {
        const opts = { kind, maxFractionDigits: m };
        deepEqual(D.parseNumberInput(s, { ...opts, decimalSeparator: sep }), D.parseNumberInput(s, { ...opts, decimalSeparator: null }));
        n++;
      }
    }
    deepEqual(D.parseBudgetInput(s, sep), D.parseBudgetInput(s, null));
    for (const m of [0, 2]) {
      deepEqual(D.acceptAmountTextChange('1', s, { decimalSeparator: sep, maxFractionDigits: m }), D.acceptAmountTextChange('1', s, { decimalSeparator: null, maxFractionDigits: m }));
      for (const sel of [null, { start: 0, end: 0 }, { start: s.length, end: s.length }]) {
        equal(D.amountInputMaxLength(s, sel, { decimalSeparator: sep, maxFractionDigits: m }), D.amountInputMaxLength(s, sel, { decimalSeparator: null, maxFractionDigits: m }));
      }
    }
    // 入力欄へ入れる文字列：アプリが書く数は、端末の小数点が null の時、指数表記も含めて文字列のまま（1ビットも変えない）
    equal(D.localizeForInputField(s, sep), s);
    n++;
  };
  const gen = (len, prefix) => {
    check(prefix);
    if (len === 0) return;
    for (const c of chars) gen(len - 1, prefix + c);
  };
  gen(5, '');
  ok(n > 700000, `組の数 ${n}`);
  t.diagnostic(`ℹ フラグが偽の全組：${n} 組で違い 0`);
  // 初期値の書き方（保存済みの値を欄に入れる）も、null なら今と同じ形
  for (const v of [4.825, 150, 0.0095, 1e-7, 1234567.891, 2.97e-7, 1e21, 12.5]) {
    equal(D.formatNumberForInput(v, sep), D.formatNumberForInput(v, null));
    equal(D.localizeNumberText(String(v), sep), D.localizeNumberText(String(v), null));
    equal(D.localizeForInputField(String(v), sep), String(v));
  }
});

// ─── 実行：フラグが真 ──────────────────────────────────────────────────

test('フラグが真（SHOW_MULTILINGUAL_UI でも DEV_MULTILINGUAL_PREVIEW でも）：端末の小数点を返す。「,」の端末', async () => {
  for (const flags of [{ show: true, dev: false }, { show: false, dev: true }, { show: true, dev: true }]) {
    const { mod } = await loadNative({ ...flags, locales: DE });
    equal(mod.deviceDecimalSeparator(), ',');
    const jp = await loadNative({ ...flags, locales: JP });
    equal(jp.mod.deviceDecimalSeparator(), '.');
    const odd = await loadNative({ ...flags, locales: [{ decimalSeparator: '٫' }] });
    equal(odd.mod.deviceDecimalSeparator(), null);
  }
});

test('起動の時に1回だけ読む：読み込みで getLocales() は1回・deviceDecimalSeparator() を何回呼んでも増えず、後から端末の値が変わっても前の値のまま', async () => {
  let current = DE;
  const { mod, calls } = await loadNative({ show: true, locales: () => current });
  equal(calls.n, 1);
  equal(mod.deviceDecimalSeparator(), ',');
  current = JP; // 動いている間に端末の設定が変わった
  for (let i = 0; i < 5; i++) equal(mod.deviceDecimalSeparator(), ',');
  equal(calls.n, 1, '読むたびに端末の値を取り直さない（D15）');
});

test('読めない時（module が無い・例外）は null', async () => {
  const { mod, calls } = await loadNative({ show: true, throwOnRead: true });
  equal(mod.deviceDecimalSeparator(), null);
  equal(calls.n, 1);
  const bad = await loadNative({ show: true, locales: undefined });
  equal(bad.mod.deviceDecimalSeparator(), null);
});

test('フラグが真・「,」の端末：1000,5・12,34 は小数として読める。D16（金額欄・予算欄の桁区切りの形）は端末の小数点に関わらずエラー。レート欄は端末の小数点で読む', async () => {
  const { mod } = await loadNative({ show: true, locales: DE });
  const sep = mod.deviceDecimalSeparator();
  equal(sep, ',');
  const amt = (s, m) => D.parseNumberInput(s, { kind: 'amount', decimalSeparator: sep, maxFractionDigits: m });
  deepEqual(amt('1000,5', 2), { ok: true, value: 1000.5 });
  deepEqual(amt('12,34', 2), { ok: true, value: 12.34 });
  const budget = D.parseBudgetInput('1000,5', sep);
  ok(budget.ok && budget.value === 1000.5);
  // D16：金額欄・予算欄では桁区切りの形は「,」の端末でも値にならない
  for (const s of ['1,980', '60,000', '15,000', '1.980', '15.000']) {
    equal(amt(s, 0).ok, false, `金額欄 ${s}`);
    equal(amt(s, 2).ok, false, `金額欄 ${s}`);
    equal(D.parseBudgetInput(s, sep).ok, false, `予算欄 ${s}`);
  }
  equal(amt('1,980', 0).error, 'tooManyDecimals'); // 小数として読むと0桁を超える物は tooManyDecimals（D16。値にはならない）
  equal(D.parseBudgetInput('60,000', sep).parsed.error, 'ambiguous');
  // レート欄：端末の小数点（,）で読む。4,825 は 4.825・日本式の 4.825 は曖昧
  deepEqual(D.parseNumberInput('4,825', { kind: 'rate', decimalSeparator: sep }), { ok: true, value: 4.825 });
  equal(D.parseNumberInput('4.825', { kind: 'rate', decimalSeparator: sep }).error, 'ambiguous');
  deepEqual(D.parseNumberInput('12,5', { kind: 'rate', decimalSeparator: sep }), { ok: true, value: 12.5 });
  // 入力欄へ入れる値は端末の小数点で・読み戻すと同じ値
  equal(D.localizeForInputField('12.5', sep), '12,5');
  equal(D.localizeForInputField('1e-7', sep), '0,0000001');
  equal(D.localizeForInputField('150', sep), '150');
  equal(D.parseNumberInput(D.localizeForInputField('12.5', sep), { kind: 'amount', decimalSeparator: sep, maxFractionDigits: 2 }).value, 12.5);
  equal(D.localizeForInputField('12.5', '.'), '12.5');
});

// ─── 静的 ───────────────────────────────────────────────────────────────

const SRC = join(import.meta.dirname, '..');
const lf = (s) => s.replace(/\r\n/g, '\n');
/** コメントを除いた本文（コメントの中の語で静的な検査が落ちないように）。行コメントは行頭の物だけ除く */
const code = (s) => lf(s).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const read = (...p) => lf(readFileSync(join(SRC, ...p), 'utf8'));
function listFiles(dir, re = /\.(ts|tsx)$/) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...listFiles(p, re));
    else if (re.test(name) && !/\.d\.ts$/.test(name)) out.push(p);
  }
  return out;
}
const rel = (f) => f.replace(/\\/g, '/').split('/src/')[1];

test('静的：device-number-format.native.ts は公開フラグが偽の時に getLocales() を呼ばず、起動の時に1回だけ読む（listener を使わない）', () => {
  const src = code(readFileSync(join(SRC, 'i18n', 'device-number-format.native.ts'), 'utf8'));
  ok(src.includes("import { DEV_MULTILINGUAL_PREVIEW, SHOW_MULTILINGUAL_UI } from '@/config/feature-flags';"));
  ok(src.includes('const MULTILINGUAL = SHOW_MULTILINGUAL_UI || DEV_MULTILINGUAL_PREVIEW;'), 'src/i18n/index.ts と同じ式');
  ok(src.includes('inputDecimalSeparatorOf(MULTILINGUAL, MULTILINGUAL ? readLocalesSafely() : [])'), 'フラグが偽なら getLocales() を呼ばない');
  ok(/try \{\s*return getLocales\(\);\s*\} catch \{\s*return \[\];\s*\}/.test(src), '読めない時は空');
  ok(/export function deviceDecimalSeparator\(\): DecimalSeparator \| null \{\s*return CACHED;\s*\}/.test(src), '返すのは起動の時に決めた値');
  equal(src.match(/getLocales\(/g).length, 1, 'getLocales( の呼び出しは readLocalesSafely の中の1回だけ');
  ok(!/addLocaleListener|expo-localization\/build/.test(src.replace(/\/\*[\s\S]*?\*\//g, '')), 'listener・build の中の import を使わない（D15）');
  // 同じ式（MULTILINGUAL）を使っている：src/i18n/index.ts
  ok(read('i18n', 'index.ts').includes('const MULTILINGUAL = SHOW_MULTILINGUAL_UI || DEV_MULTILINGUAL_PREVIEW;'));
});

test('静的：Web・Node の device-number-format.ts は null を返すだけ（import は型だけ）', () => {
  const src = read('i18n', 'device-number-format.ts');
  ok(/export function deviceDecimalSeparator\(\): DecimalSeparator \| null \{\s*return null;\s*\}/.test(src));
  ok(!/^import (?!type)/m.test(src), '値の import が無い');
});

test('静的：端末の小数点を expo-localization から読む所は device-number-format.native.ts の1か所。純粋のファイルは import を持たない', () => {
  const users = listFiles(SRC)
    .filter((f) => /from 'expo-localization'|require\('expo-localization'\)/.test(lf(readFileSync(f, 'utf8'))))
    .map(rel)
    .sort();
  // 他の2つは既にある（端末の言語・端末の通貨）。小数点（入力の読み方）の読み取りは device-number-format.native.ts だけ。
  // region-format-device.native.ts は GX-18 G3 で足した表示の区切り・週・時計の読み取り（小数点の入力には使わない）
  deepEqual(users, ['i18n/device-currency.native.ts', 'i18n/device-locales.native.ts', 'i18n/device-number-format.native.ts', 'i18n/region-format-device.native.ts']);
  const decimalReaders = listFiles(SRC)
    .filter((f) => !/\.test\./.test(f) && /decimalSeparator\b[^\n]*getLocales|getLocales\([^\n]*decimalSeparator|inputDecimalSeparatorOf\(/.test(code(readFileSync(f, 'utf8'))))
    .map(rel)
    .sort();
  deepEqual(decimalReaders, ['i18n/device-locale-core.ts', 'i18n/device-number-format.native.ts']);
  ok(!/^import (?!type)/m.test(read('utils', 'decimal-input.ts')), 'decimal-input.ts は値の import を持たない');
  ok(!/^import (?!type)/m.test(read('i18n', 'device-locale-core.ts')), 'device-locale-core.ts は値の import を持たない');
  ok(!/deviceDecimalSeparator/.test(code(readFileSync(join(SRC, 'utils', 'decimal-input.ts'), 'utf8'))), 'decimal-input.ts から端末の値の読み取りを消した');
});

test('静的：listener を使わない（addLocaleListener・useLocales・Localization の購読）', () => {
  const bad = listFiles(SRC)
    .filter((f) => !/\.test\./.test(f))
    .filter((f) => /addLocaleListener|useLocales\(|useCalendars\(/.test(code(readFileSync(f, 'utf8'))))
    .map(rel);
  deepEqual(bad, []);
});

test('静的：画面は deviceDecimalSeparator を @/i18n/device-number-format から import する（@/utils/decimal-input からは import しない）', () => {
  const screens = ['app/(tabs)/index.tsx', 'app/(tabs)/index.web.tsx', 'app/(tabs)/converter.tsx', 'app/(tabs)/(records)/history/item-edit.tsx', 'app/rate-setup.tsx', 'app/trip-create.tsx', 'app/trip-edit.tsx'];
  for (const s of screens) {
    const src = read(...s.split('/'));
    ok(src.includes("import { deviceDecimalSeparator } from '@/i18n/device-number-format';"), s);
    // 解析・打つ時の守りに渡す小数点は、端末の値（`deviceDecimalSeparator()` かそれを入れた変数）だけ。null・'.'・',' の直書きにしない
    const body = code(src);
    const given = [...body.matchAll(/decimalSeparator:\s*([^,}\s]+)/g)].map((m) => m[1]);
    ok(body.includes("deviceDecimalSeparator()"), `${s}: deviceDecimalSeparator() を使う`);
    for (const g of given) ok(g === 'deviceDecimalSeparator()' || g === 'decimalSeparator', `${s}: decimalSeparator: ${g}`);
    // 位置引数で小数点を渡す関数も、null・直書きにしない
    ok(!/(parseEditAmountText|parseEditBudgetText|formatNumberForInput|parseBudgetInput)\(\s*[^,()]+,\s*(null|'[.,]')\s*[,)]/.test(body), `${s}: 小数点を null・直書きで渡していない`);
  }
  for (const s of ['trip-create.tsx', 'trip-edit.tsx']) {
    ok(read('app', s).includes('const decimalSeparator = deviceDecimalSeparator();'), s);
  }
  const bad = [...listFiles(join(SRC, 'app')), ...listFiles(join(SRC, 'components'))]
    .filter((f) => /import \{[^}]*\bdeviceDecimalSeparator\b[^}]*\} from '@\/utils\/decimal-input'/.test(lf(readFileSync(f, 'utf8'))))
    .map(rel);
  deepEqual(bad, []);
  // 全部の画面が、小数点の読み取りを deviceDecimalSeparator() 経由にしている（`getLocales` を画面から直接呼ばない）
  const direct = listFiles(join(SRC, 'app')).filter((f) => /getLocales\(/.test(code(readFileSync(f, 'utf8')))).map(rel);
  deepEqual(direct, []);
});

test('静的：アプリが入力欄へ書く数は端末の小数点にそろえる。ただし selectedPrice には包まない値（「.」の形）を渡したまま', () => {
  const home = read('app', '(tabs)', 'index.tsx');
  ok(home.includes('setNativeAmount(localizeForInputField(pendingCameraAmount, deviceDecimalSeparator()));'));
  ok(home.includes('setNativeAmount(localizeForInputField(price, deviceDecimalSeparator()));'));
  ok(home.includes('setSelectedPrice(price);'));
  ok(!/setSelectedPrice\([^)]*localize/.test(home), 'setSelectedPrice に localize を包まない（比較・Number() が壊れる）');
  for (const f of ['rate-setup.tsx', 'trip-create.tsx', 'trip-edit.tsx']) {
    const src = read('app', f);
    ok(/example: localizeForInputField\(getRateInputExampleForHome\([^)]*\), deviceDecimalSeparator\(\)\)/.test(src), f);
  }
});

test('静的：src/config/feature-flags.ts の値を変えていない（読むだけ）', () => {
  const src = read('config', 'feature-flags.ts');
  ok(/export const SHOW_MULTILINGUAL_UI = false;/.test(src));
  ok(/export const DEV_MULTILINGUAL_PREVIEW = __DEV__ \|\| STANDALONE_DEV;/.test(src));
  // 地域の書式のフラグは GX-18 G3 で足した（公開まで false。既存の2つの値は変えない）
  ok(/export const SHOW_REGIONAL_FORMATS = false;/.test(src));
});
