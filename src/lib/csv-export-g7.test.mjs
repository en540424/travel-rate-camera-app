/**
 * GX-18 G7「CSV の形式」の検証（設計書 §4-8・§6-5）。
 *   (A) `comma`：`format` を省略した時と `'comma'` の時のバイトが今と同じ（既定の引数＝今の関数）
 *   (B) `escapeCsvField`・`formatNumberCell` の §4-8 の表・負の指数・NaN
 *   (C) `semicolon`：メモに `;`・`,`・`"`・改行・`=SUM(A1)`／金額 0・12.5・1234.56・0.0062・1e-7・−500・NaN／円以外の基準通貨の列／0件。各行の区切りの数が見出しと同じ
 *   (D) 往復：`semicolon` の出力を読み戻すと元の数（`Object.is`）。数式の注入の守りが `comma` と同じ規則で `semicolon` にも効く
 *   (E) `expandExponent` の写しが `decimal-input.ts` の物と同じ結果（指数の値の一覧）
 *   (F) `resolveCsvFormat` の表
 *   (G) 端末の選び（kv）：フラグが偽なら読み書き 0 回・壊れた値は未選択
 *   (H) 静的：CSV の2ファイルは表示用の物（日付・時刻・数の書式）を使わない（構文木。使ってはいけない名前・キーの接頭辞の一覧）・画面の配線
 */
import { deepEqual, equal, notEqual, ok, throws } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
// expo-sqlite/kv-store の差し替え（呼び出しの数を数える）。値は読み込みの時の globalThis から取る
const STUB_HOOK = `
export async function resolve(specifier, context, next) {
  if (specifier === 'expo-sqlite/kv-store') {
    return { url: 'data:text/javascript,' + encodeURIComponent('export const Storage = { getItemAsync: (...a) => globalThis.__kv.get(...a), setItemAsync: (...a) => globalThis.__kv.set(...a) };'), shortCircuit: true };
  }
  return next(specifier, context);
}`;
register(`data:text/javascript,${encodeURIComponent(STUB_HOOK)}`);

const calls = { get: 0, set: 0, setArgs: [] };
let stored = null;
let failMode = false;
globalThis.__kv = {
  get: async () => {
    calls.get++;
    if (failMode) throw new Error('kv failed');
    return stored;
  },
  set: async (key, value) => {
    calls.set++;
    calls.setArgs.push([key, value]);
    if (failMode) throw new Error('kv failed');
    stored = value;
  },
};
afterEach(() => {
  calls.get = 0;
  calls.set = 0;
  calls.setArgs = [];
  stored = null;
  failMode = false;
});

const CSV = await import('./csv-export-core.ts');
const PREF = await import('./csv-format-preference.ts');
const DI = await import('../utils/decimal-input.ts');
const C = await import('../utils/home-currency-core.ts');
const { categoryLabelKey } = await import('../config/categories.ts');
const { DICTIONARIES } = await import('../i18n/dict/index.ts');
const { ja } = await import('../i18n/dict/ja.ts');
const ts = (await import('typescript')).default;

const SRC = join(import.meta.dirname, '..');
const read = (...p) => readFileSync(join(SRC, ...p), 'utf8').replace(/\r\n/g, '\n');

const HEADER_LABELS = Object.fromEntries(CSV.CSV_HEADER_KEYS.map((k) => [k, ja[`csv.header.${k}`]]));
const STATUS_LABELS = { purchased: ja['csv.status.purchased'], candidate: ja['csv.status.candidate'] };
const MULTI = { convertedAmount: '換算金額', convertedCurrency: '換算通貨' };
const BASE = {
  tripName: '韓国, "旅行"; 2026',
  categoryLabelOf: (slug) => ja[categoryLabelKey(slug)],
  headerLabels: HEADER_LABELS,
  statusLabels: STATUS_LABELS,
  roundInHome: C.roundInHomeCurrency,
};

const row = (o = {}) => ({
  createdAt: '2026-08-28 10:30:00',
  entryDate: '2026-08-28',
  category: 'food',
  memo: 'キムチ',
  isPurchased: true,
  currency: 'USD',
  foreignAmount: 12.5,
  jpyAmount: 1875,
  rateUsed: 150,
  homeCurrency: 'JPY',
  ...o,
});

/** 簡単な読み戻し（`"` の中の区切り・改行を数えない）。1つのCSV文字列を行×セルにする */
function parseCsv(text, delimiter) {
  const rows = [];
  let cell = '';
  let cells = [];
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delimiter) { cells.push(cell); cell = ''; }
    else if (ch === '\r' && text[i + 1] === '\n') { cells.push(cell); rows.push(cells); cells = []; cell = ''; i++; }
    else cell += ch;
  }
  if (cell !== '' || cells.length > 0) { cells.push(cell); rows.push(cells); }
  return rows;
}

// ─── (A) comma は今と同じ ────────────────────────────────────────────────

const MIXED_ROWS = [
  row(),
  row({ memo: '=SUM(A1)', currency: 'JPY', foreignAmount: 1200.5, jpyAmount: 1200.5, rateUsed: 1 }),
  row({ memo: 'a;b,c "q"\nline2', foreignAmount: 0, jpyAmount: 0, rateUsed: 0.0062 }),
  row({ foreignAmount: 1e-7, jpyAmount: -500, rateUsed: 1234.56 }),
  row({ foreignAmount: NaN, jpyAmount: Infinity, rateUsed: NaN, memo: null, entryDate: null, category: null }),
  row({ homeCurrency: 'USD', currency: 'USD', foreignAmount: 12.345, jpyAmount: 12.345, rateUsed: 1 }),
];
const JPY_ROWS = MIXED_ROWS.filter((r) => r.homeCurrency === 'JPY');

test('(A) comma：format を省略した時・undefined・comma・知らない値のバイトが同じ（円だけ・円以外の基準通貨を含む・0件）', () => {
  for (const [name, rows, extra] of [['円だけ', JPY_ROWS, {}], ['円以外を含む', MIXED_ROWS, { multiCurrencyHeaders: MULTI }], ['0件', [], {}]]) {
    const opts = { ...BASE, ...extra };
    const base = CSV.buildHistoryCsv(rows, opts);
    equal(CSV.buildHistoryCsv(rows, { ...opts, format: 'comma' }), base, `${name}: comma`);
    equal(CSV.buildHistoryCsv(rows, { ...opts, format: undefined }), base, `${name}: undefined`);
    equal(CSV.buildHistoryCsv(rows, { ...opts, format: 'weird' }), base, `${name}: 知らない値は comma`);
    ok(!base.includes(';') || rows.some((r) => String(r.memo).includes(';')) || base.includes(BASE.tripName), `${name}: 区切りは , のまま`);
  }
});

test('(A) comma：escapeCsvField・formatNumberCell・toCsvLine の既定の引数は、今の関数と同じ（明示した , / . と同じ結果）', () => {
  const texts = [null, undefined, '', 'a', 'a,b', 'a;b', 'a"b', 'a\nb', 'a\rb', '=1+1', '+1', '-1', '@x', '\tx', '\rx', ' =x', '"', '日本語,メモ'];
  for (const t of texts) equal(CSV.escapeCsvField(t), CSV.escapeCsvField(t, ','), String(t));
  const nums = [0, -0, 1, -1, 12.5, 1234.56, 0.0062, 1e-7, -1e-7, 1e21, -1e21, 1.5e-10, NaN, Infinity, -Infinity, null, undefined];
  for (const n of nums) equal(CSV.formatNumberCell(n), CSV.formatNumberCell(n, '.'), String(n));
  deepEqual(CSV.toCsvLine(['a', 'b']), 'a,b');
  equal(CSV.toCsvLine(['a', 'b'], ','), 'a,b');
  equal(CSV.toCsvLine([], ','), '');
});

// ─── (B) §4-8 の表 ───────────────────────────────────────────────────────

test('(B) escapeCsvField：§4-8 の表（区切りの文字だけで囲む）', () => {
  equal(CSV.escapeCsvField('a,b'), '"a,b"');
  equal(CSV.escapeCsvField('a;b'), 'a;b');
  equal(CSV.escapeCsvField('a;b', ';'), '"a;b"');
  equal(CSV.escapeCsvField('a,b', ';'), 'a,b');
  equal(CSV.escapeCsvField('=1+1', ';'), "'=1+1");
  equal(CSV.escapeCsvField('a"b', ';'), '"a""b"');
  equal(CSV.escapeCsvField('a\nb', ';'), '"a\nb"');
  equal(CSV.escapeCsvField('a\rb', ';'), '"a\rb"');
  equal(CSV.escapeCsvField(null, ';'), '');
  equal(CSV.escapeCsvField(undefined, ';'), '');
  equal(CSV.escapeCsvField('', ';'), '');
  equal(CSV.escapeCsvField('a;b', 'x'), 'a;b', '知らない区切りは , 扱い');
  equal(CSV.escapeCsvField('a,b', 'x'), '"a,b"');
});

test('(B) formatNumberCell：§4-8 の表・負の数・負の指数（先頭の - を外して展開して付け直す）・NaN', () => {
  const rows = [
    [12.5, '.', '12.5'], [12.5, ',', '12,5'],
    [1e-7, '.', '1e-7'], [1e-7, ',', '0,0000001'],
    [-500, ',', '-500'], [NaN, ',', ''], [NaN, '.', ''], [0.0062, ',', '0,0062'],
    [-1e-7, '.', '-1e-7'], [-1e-7, ',', '-0,0000001'],
    [0, ',', '0'], [1234.56, ',', '1234,56'], [1234.56, '.', '1234.56'],
    [1e21, ',', '1000000000000000000000'], [-1e21, ',', '-1000000000000000000000'], [1.5e21, ',', '1500000000000000000000'],
    [1.5e-10, ',', '0,00000000015'], [2.97e-7, ',', '0,000000297'],
    [Infinity, ',', ''], [-Infinity, ',', ''], [null, ',', ''], [undefined, ',', ''],
    [100, ',', '100'], [5, ',', '5'],
  ];
  for (const [v, d, want] of rows) equal(CSV.formatNumberCell(v, d), want, `${v} ${d}`);
  // 小数点が「,」の時は、出力に「.」が残らない（桁区切りも入らない）
  for (const v of [12.5, 1234.56, 0.0062, 1e-7, -1e-7, 1.5e-10, 1e21, 123456789.123]) {
    ok(!CSV.formatNumberCell(v, ',').includes('.'), String(v));
    ok(!/[eE]/.test(CSV.formatNumberCell(v, ',')), `${v}: 指数表記が残らない`);
  }
});

// ─── (C) semicolon の組み立て ────────────────────────────────────────────

const MEMOS = ['a;b', 'a,b', 'a"b', 'line1\nline2', 'line1\r\nline2', '=SUM(A1)', '+cmd', '-1+2', '@x', '\tx', '', null, 'all;,"\n=x'];
const AMOUNTS = [0, 12.5, 1234.56, 0.0062, 1e-7, -500, NaN, 1e21, -1e-7, 123456789.125, 0.1 + 0.2];

function semicolonCsv(rows, extra = {}) {
  return CSV.buildHistoryCsv(rows, { ...BASE, format: 'semicolon', multiCurrencyHeaders: MULTI, ...extra });
}

test('(C) semicolon：メモ・金額の全組み合わせで、各行の区切りの数が見出しと同じ（読み戻しの関数で。"" の中の ; と改行を数えない）', () => {
  const rows = [];
  for (const memo of MEMOS) for (const a of AMOUNTS) rows.push(row({ memo, currency: 'USD', foreignAmount: a, jpyAmount: a, rateUsed: a }));
  for (const [name, rs] of [['円だけ', rows], ['円以外を含む', [...rows, row({ homeCurrency: 'USD', currency: 'USD', foreignAmount: 12.345, jpyAmount: 12.345, rateUsed: 1 })]]]) {
    const csv = semicolonCsv(rs);
    const parsed = parseCsv(csv, ';');
    equal(parsed.length, rs.length + 1, `${name}: 見出し＋行数`);
    const width = parsed[0].length;
    equal(width, name === '円だけ' ? 10 : 11, `${name}: 列の数`);
    for (const [i, cells] of parsed.entries()) equal(cells.length, width, `${name}: ${i} 行目の列の数`);
    ok(csv.endsWith('\r\n'));
  }
});

test('(C) semicolon：0件は見出しだけ（区切りは ;）・BOM を付けても同じ・comma の見出しと列の中身が同じ', () => {
  const csv = semicolonCsv([]);
  const comma = CSV.buildHistoryCsv([], { ...BASE });
  equal(csv, comma.replace(/,/g, ';').replace(/";"/g, '","'), '見出しの文言に , が無ければ、区切りだけが違う');
  equal(parseCsv(csv, ';').length, 1);
  equal(CSV.withUtf8Bom(csv).charCodeAt(0), 0xfeff);
  // 見出しの文言に区切りが入る時：; の形式では ; を含む文言だけ囲む（, は囲まない）
  const labels = { ...HEADER_LABELS, memo: 'メモ,補足', rate: 'レート;x' };
  const odd = CSV.buildHistoryCsv([], { ...BASE, headerLabels: labels, format: 'semicolon' });
  ok(odd.includes(';メモ,補足;'));
  ok(odd.includes(';"レート;x"'));
});

test('(C) semicolon：円以外の基準通貨の列（換算通貨・丸め）。日時・通貨コード・旅行名・分類名・メモの中身は comma と同じ', () => {
  const rs = [row({ homeCurrency: 'USD', currency: 'USD', foreignAmount: 12.345, jpyAmount: 12.345, rateUsed: 1 }), row({ homeCurrency: 'USD', currency: 'KRW', foreignAmount: 15000, jpyAmount: 11.25, rateUsed: 0.00075, memo: 'x;y' })];
  const semi = parseCsv(semicolonCsv(rs), ';');
  const comma = parseCsv(CSV.buildHistoryCsv(rs, { ...BASE, multiCurrencyHeaders: MULTI }), ',');
  equal(semi.length, comma.length);
  for (let r = 0; r < semi.length; r++) {
    for (const col of [0, 1, 2, 3, 4, 5, 6, 9]) equal(semi[r][col], comma[r][col], `行${r} 列${col}`);
  }
  equal(semi[0][9], MULTI.convertedCurrency);
  equal(semi[1][9], 'USD');
  // 数のセルは小数点だけが違う
  for (let r = 1; r < semi.length; r++) for (const col of [7, 8, 10]) equal(semi[r][col].replace(',', '.'), comma[r][col], `行${r} 列${col}`);
});

// ─── (D) 往復・数式の注入 ────────────────────────────────────────────────

test('(D) 往復：semicolon の出力の数のセル（小数点「,」）を読み戻すと、元の数（Object.is）に戻る（円以外の基準通貨も。指数の展開を含む）', () => {
  const values = [0, 12.5, 1234.56, 0.0062, 1e-7, -500, 1e21, -1e-7, 123456789.125, 0.1 + 0.2, 1.5e-10, 2.97e-7, 100, 1e-6, 5e-324, 1.7976931348623157e308];
  let n = 0;
  for (const v of values) {
    // 外貨の記録（USD・基準通貨 JPY）は元金額・換算金額とも生値のまま書き出される
    const parsed = parseCsv(semicolonCsv([row({ currency: 'USD', foreignAmount: v, jpyAmount: v, rateUsed: v })]), ';');
    for (const col of [7, 8, 9]) {
      const cell = parsed[1][col];
      ok(!/[.eE]/.test(cell) || cell === '', `${v}: ${cell}`);
      ok(Object.is(Number(cell.replace(',', '.')), v), `${v} → ${cell}`);
      n++;
    }
  }
  equal(n, values.length * 3);
});

test('(D) 往復：円以外の基準通貨の列でも、数のセルが読み戻せる（見出しの位置がずれても数は同じ）', () => {
  const rs = [row({ homeCurrency: 'USD', currency: 'KRW', foreignAmount: 15000.5, jpyAmount: 11.25, rateUsed: 0.00075 })];
  const parsed = parseCsv(semicolonCsv(rs), ';');
  equal(parsed[1].length, 11);
  ok(Object.is(Number(parsed[1][7].replace(',', '.')), 15000.5));
  ok(Object.is(Number(parsed[1][8].replace(',', '.')), 11.25));
  ok(Object.is(Number(parsed[1][10].replace(',', '.')), 0.00075));
});

test('(D) 数式の注入の守り：=・+・-・@・タブ・CR で始まる文字列セルは、semicolon でも comma と同じ規則（先頭に \'）。数のセルは守りを通さない', () => {
  for (const memo of ['=SUM(A1)', '+1', '-1', '@x', '\tx', '\rx', '=SUM(A1;B1)', '=a,b']) {
    const comma = parseCsv(CSV.buildHistoryCsv([row({ memo })], { ...BASE }), ',')[1][4];
    const semi = parseCsv(semicolonCsv([row({ memo })]), ';')[1][4];
    equal(semi, comma, `${JSON.stringify(memo)}: 読み戻した値が comma と同じ`);
    ok(semi.startsWith("'"), `${JSON.stringify(memo)}: 先頭に '`);
  }
  // 数（負の数）は守りを通さない：-500 は '-500 にならない
  const parsed = parseCsv(semicolonCsv([row({ currency: 'USD', foreignAmount: -500, jpyAmount: -500, rateUsed: 1 })]), ';');
  equal(parsed[1][7], '-500');
  // 旅行名・分類名・状態・通貨も同じ守り
  const tripName = '=cmd';
  equal(parseCsv(semicolonCsv([row()], { tripName }), ';')[1][2], "'=cmd");
  equal(parseCsv(CSV.buildHistoryCsv([row()], { ...BASE, tripName }), ',')[1][2], "'=cmd");
});

// ─── (E) expandExponent の写し ───────────────────────────────────────────

test('(E) 写した expandExponent は decimal-input.ts の物と同じ結果（指数の値の一覧：正の値）', () => {
  const values = [
    1e-7, 1e-6, 1e-10, 2.97e-7, 1.5e-10, 1.234e-9, 9.99e-8, 5e-324, 1e21, 1.5e21, 1.7976931348623157e308, 1e100, 1.2345e25, 4.2e-30,
    1, 12.5, 100, 0.0062, 1234.56, 123456789.125, 0.1 + 0.2, 1e20, 123456789012345680000, 0.000001, 0.0000001,
  ];
  for (const v of values) {
    // decimal-input の localizeNumberText(String(v), ',') ＝ expandExponent してから最初の「.」を「,」に
    equal(CSV.formatNumberCell(v, ','), DI.localizeNumberText(String(v), ','), String(v));
  }
  // 負の値は、先頭の - を外した値で同じ（元の関数は符号を受けないので）
  for (const v of values) equal(CSV.formatNumberCell(-v, ','), `-${DI.localizeNumberText(String(v), ',')}`, `-${v}`);
});

// ─── (F) resolveCsvFormat ───────────────────────────────────────────────

test('(F) resolveCsvFormat：§4-8 の表を全部（enabled × saved × decimalSeparator）', () => {
  const saveds = ['comma', 'semicolon', undefined, null, '', 'x', 'COMMA', 'Semicolon', 0, 1, true, {}, [], ['comma']];
  for (const decimalSeparator of ['.', ',', null]) {
    for (const saved of saveds) {
      equal(CSV.resolveCsvFormat({ enabled: false, saved, decimalSeparator }), 'comma', `無効 ${String(saved)} ${decimalSeparator}`);
      const want = saved === 'comma' ? 'comma' : saved === 'semicolon' ? 'semicolon' : decimalSeparator === ',' ? 'semicolon' : 'comma';
      equal(CSV.resolveCsvFormat({ enabled: true, saved, decimalSeparator }), want, `有効 ${String(saved)} ${decimalSeparator}`);
    }
  }
  // 表の行（そのまま）
  equal(CSV.resolveCsvFormat({ enabled: true, saved: 'comma', decimalSeparator: ',' }), 'comma');
  equal(CSV.resolveCsvFormat({ enabled: true, saved: 'semicolon', decimalSeparator: '.' }), 'semicolon');
  equal(CSV.resolveCsvFormat({ enabled: true, saved: null, decimalSeparator: ',' }), 'semicolon');
  equal(CSV.resolveCsvFormat({ enabled: true, saved: undefined, decimalSeparator: '.' }), 'comma');
  equal(CSV.resolveCsvFormat({ enabled: true, saved: 'x', decimalSeparator: null }), 'comma');
  // enabled は真偽値の true の時だけ有効（truthy な値・文字列の 'true' では有効にしない）
  for (const enabled of [1, 'true', {}, undefined, null]) equal(CSV.resolveCsvFormat({ enabled, saved: 'semicolon', decimalSeparator: ',' }), 'comma', String(enabled));
});

// ─── (G) 端末の選び ──────────────────────────────────────────────────────

test('(G) フラグが偽：読み込みも保存も kv を1回も呼ばない（null・何もしない）', async () => {
  stored = 'semicolon';
  equal(await PREF.loadCsvFormat(false), null);
  await PREF.saveCsvFormat(false, 'semicolon');
  equal(await PREF.loadCsvFormat(undefined), null);
  equal(await PREF.loadCsvFormat(1), null);
  equal(calls.get, 0);
  equal(calls.set, 0);
  equal(stored, 'semicolon', '保存済みの値は変わらない');
  // フラグが偽なら、保存済みの値があっても書き出しは comma（resolveCsvFormat の enabled が偽）
  equal(CSV.resolveCsvFormat({ enabled: false, saved: await PREF.loadCsvFormat(false), decimalSeparator: ',' }), 'comma');
});

test('(G) フラグが真：選びを読む・保存する。壊れた値・知らない値・文字列以外は未選択（null）', async () => {
  for (const [raw, want] of [['comma', 'comma'], ['semicolon', 'semicolon'], [null, null], [undefined, null], ['', null], ['x', null], ['Comma', null], ['semicolon ', null], [1, null], [{}, null], ['true', null]]) {
    stored = raw;
    equal(await PREF.loadCsvFormat(true), want, String(raw));
  }
  equal(calls.get, 11);
  await PREF.saveCsvFormat(true, 'semicolon');
  deepEqual(calls.setArgs, [[PREF.CSV_FORMAT_STORAGE_KEY, 'semicolon']]);
  equal(PREF.CSV_FORMAT_STORAGE_KEY, 'csv_format_v1');
  equal(stored, 'semicolon');
  equal(await PREF.loadCsvFormat(true), 'semicolon');
  // 不正な形式は保存しない
  const before = calls.set;
  await PREF.saveCsvFormat(true, 'x');
  await PREF.saveCsvFormat(true, undefined);
  equal(calls.set, before);
});

test('(G) kv が失敗しても書き出しは壊れない（読めない＝null・保存できなくても例外にしない）', async () => {
  failMode = true;
  equal(await PREF.loadCsvFormat(true), null);
  await PREF.saveCsvFormat(true, 'semicolon');
  equal(calls.get, 1);
  equal(calls.set, 1);
  deepEqual([PREF.parseSavedCsvFormat('comma'), PREF.parseSavedCsvFormat('semicolon'), PREF.parseSavedCsvFormat('x'), PREF.parseSavedCsvFormat(null)], ['comma', 'semicolon', null, null]);
});

test('(G) フラグが偽の時の書き出しのバイトが今と同じ：画面の経路（resolveCsvFormat → format）でも comma と同じ', () => {
  for (const decimalSeparator of ['.', ',', null]) {
    for (const saved of ['comma', 'semicolon', null, 'x']) {
      const format = CSV.resolveCsvFormat({ enabled: false, saved, decimalSeparator });
      equal(CSV.buildHistoryCsv(MIXED_ROWS, { ...BASE, multiCurrencyHeaders: MULTI, format }), CSV.buildHistoryCsv(MIXED_ROWS, { ...BASE, multiCurrencyHeaders: MULTI }));
    }
  }
});

// ─── (H) 静的 ────────────────────────────────────────────────────────────

/** CSV の2ファイルで使ってはいけない名前（識別子）。表示用の書式（地域の区切り・日付・時刻・数）を CSV に持ち込まない */
const FORBIDDEN_NAMES = [
  'formatClockTime', 'formatPlainAmount', 'formatFixed2Amount', 'formatDisplayNumberText', 'getDisplaySeparators', 'formatEventTimeLocal',
  'formatEventTime', 'setDisplaySeparators', 'applySeparators', 'formatMoney', 'formatHomeAmount', 'formatForeign', 'formatRate', 'formatJpy',
  'REGION_FORMAT', 'getRegionFormat', 'dateOrderOf', 'resolveDateKey', 'buildMonthGrid', 'useT', 'useAppLanguage', 'getT', 'translatorFor',
  'toLocaleString', 'toLocaleDateString', 'toLocaleTimeString', 'toLocaleLowerCase', 'toLocaleUpperCase', 'Intl', 'Date', 'localizeNumberText', 'localizeForInputField',
  'formatNumberForInput', 'toDateKey', 'relativeDay', 'monthDayOfKey', 'recordClock',
];
/** 使ってはいけない辞書キーの接頭辞（文字列・テンプレートの先頭）。英語の日/月の並び替え・表示用の日付・時刻を CSV に使わない */
const FORBIDDEN_KEY_PREFIXES = ['date.', 'history.date.', 'itemDetail.savedAt.', 'time.', 'aiTranslation.quota.', 'weekday.', 'proplus.event.'];
/** 使ってはいけない import 元 */
const FORBIDDEN_MODULES = [/^@\/i18n/, /^@\/utils\/format/, /^@\/utils\/locale-date-core/, /^@\/utils\/region-format/, /^@\/utils\/history-date-core/, /^@\/lib\/proplus/, /^\.\.?\/i18n/];

function violations(fileName, source) {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const out = [];
  const visit = (node) => {
    if (ts.isIdentifier(node) && FORBIDDEN_NAMES.includes(node.text)) out.push(`名前 ${node.text}`);
    if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      const text = node.text;
      if (FORBIDDEN_KEY_PREFIXES.some((p) => text.startsWith(p))) out.push(`辞書キー ${text}`);
    }
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const spec = node.moduleSpecifier.text;
      if (FORBIDDEN_MODULES.some((re) => re.test(spec))) out.push(`import ${spec}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

test('(H) 静的（構文木）：csv-export-core.ts・csv-export-service.ts は、表示用の書式（日付・時刻・数）の名前・辞書キーの接頭辞・import を使わない', () => {
  for (const f of ['csv-export-core.ts', 'csv-export-service.ts']) {
    deepEqual(violations(f, read('lib', f)), [], `${f}: 使ってはいけない物`);
  }
});

test('(H) 静的：構文木の検査が、使ってはいけない名前・キー・import を実際に見つける（検査自体の試験。コメントの中は見ない）', () => {
  const planted = [
    ['formatClockTime(1, 2)', '名前 formatClockTime'],
    ['const a = formatPlainAmount(n);', '名前 formatPlainAmount'],
    ['x.formatFixed2Amount(n)', '名前 formatFixed2Amount'],
    ['formatDisplayNumberText(s)', '名前 formatDisplayNumberText'],
    ['getDisplaySeparators()', '名前 getDisplaySeparators'],
    ['formatEventTimeLocal(e)', '名前 formatEventTimeLocal'],
    ['n.toLocaleString()', '名前 toLocaleString'],
    ['new Date()', '名前 Date'],
    ["t('date.monthDayShort')", '辞書キー date.monthDayShort'],
    ["t('history.date.monthDay')", '辞書キー history.date.monthDay'],
    ["t('itemDetail.savedAt.monthDay')", '辞書キー itemDetail.savedAt.monthDay'],
    ['t(`date.${x}`)', '辞書キー date.'],
    ["import { x } from '@/utils/format';", 'import @/utils/format'],
    ["import { useT } from '@/i18n';", 'import @/i18n'],
  ];
  for (const [src, want] of planted) ok(violations('x.ts', src).includes(want), `${src} → ${violations('x.ts', src).join('|')}`);
  deepEqual(violations('x.ts', '// formatClockTime date.x\nconst a = 1; /* Date */'), []);
  deepEqual(violations('x.ts', "const KEYS = ['savedAt'];"), []);
});

test('(H) 静的：csv-export-core.ts は import を持たない・csv-export-service.ts は react-native と動的 import だけ。数の書式は String と expandExponent だけ', () => {
  const core = read('lib', 'csv-export-core.ts');
  const sf = ts.createSourceFile('c.ts', core, ts.ScriptTarget.Latest, true);
  const imports = [];
  ts.forEachChild(sf, (n) => { if (ts.isImportDeclaration(n) || ts.isExportDeclaration(n) && n.moduleSpecifier) imports.push(n.getText()); });
  deepEqual(imports, [], 'core は import なし');
  const service = ts.createSourceFile('s.ts', read('lib', 'csv-export-service.ts'), ts.ScriptTarget.Latest, true);
  const sImports = [];
  ts.forEachChild(service, (n) => { if (ts.isImportDeclaration(n)) sImports.push(n.moduleSpecifier.text); });
  deepEqual(sImports, ['react-native']);
});

/** 画面の構文木：関数（関数宣言）の本文を返す */
function functionBody(sf, name) {
  let body = null;
  const visit = (node) => {
    if (ts.isFunctionDeclaration(node) && node.name?.text === name) body = node.body.getText(sf);
    if (body == null) ts.forEachChild(node, visit);
  };
  visit(sf);
  return body;
}
/** 画面の構文木：<SettingRow label={t('…csvFormat.<key>')} …> の属性（label・value・onPress の式の文字列） */
function settingRowAttrs(sf, labelKey) {
  const found = [];
  const visit = (node) => {
    if ((ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) && node.tagName.getText(sf) === 'SettingRow') {
      const attrs = Object.fromEntries(node.attributes.properties.filter(ts.isJsxAttribute).map((x) => [x.name.text, x.initializer?.getText(sf) ?? '']));
      if ((attrs.label ?? '').includes(labelKey)) found.push(attrs);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
}

test('(H) 静的：data-management.tsx の配線（フラグが真の時だけ選びを出す・読む。書き出しは一覧の側で選びの object から。全削除の処理に触れない）', () => {
  const raw = read('app', 'data-management.tsx');
  const src = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  ok(/import \{ REGION_FORMAT, REGIONAL_FORMATS \} from '@\/i18n\/region-format';/.test(src));
  ok(/import \{ createCsvFormatChoice \} from '@\/lib\/csv-format-preference';/.test(src));
  ok(src.includes('createCsvFormatChoice(REGIONAL_FORMATS, REGION_FORMAT.separators.decimal)'), 'enabled は公開フラグ・端末の小数点は起動の時に決まる定数から');
  ok(src.includes('if (REGIONAL_FORMATS) void csvChoice.load()'), '読むのはフラグが真の時だけ');
  const exporter = read('lib', 'trip-csv-export.ts');
  ok(exporter.includes('const format = await choice.formatForExport();'), '書き出しの形式：端末の選びの読みの終わりを待つ');
  ok(exporter.includes('return shareHistoryCsv(history, name, t, format);'), '上の形式を組み立てへ渡す');
  ok(/^\s+format,$/m.test(read('lib', 'trip-csv-export.ts')), 'buildHistoryCsv の format は渡された値');
  ok(src.includes("{REGIONAL_FORMATS && SHOW_PRO && Platform.OS !== 'web' && ("), '選びの表示はフラグが真の時だけ');
  for (const k of ['title', 'comma', 'semicolon', 'hint']) equal((src.match(new RegExp(`dataManagement\\.csvFormat\\.${k}`, 'g')) ?? []).length, 1, k);
  ok(!/Storage|expo-sqlite|loadCsvFormat|saveCsvFormat|resolveCsvFormat/.test(src), '画面は kv・保存・既定の決め方を直に触らない（選びの object を通す）');
  ok(raw.includes('function handleClearAll'));
});

test('(H) 静的（構文木）：chooseCsvFormat は選びを記録して画面の状態を変える（S07）。2つの行の ✓ は自分の形式にだけ付く（S08）', () => {
  const sf = ts.createSourceFile('d.tsx', read('app', 'data-management.tsx'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const body = functionBody(sf, 'chooseCsvFormat').replace(/\/\/.*$/gm, '');
  deepEqual(
    body.split('\n').map((l) => l.trim()).filter((l) => l !== '' && l !== '{' && l !== '}'),
    ['csvChoice.choose(format);', 'setCsvFormat(csvChoice.current());'],
    'chooseCsvFormat：選びを記録（保存を呼ぶ）→ 画面の状態を更新',
  );
  for (const [key, mine, other] of [['comma', 'comma', 'semicolon'], ['semicolon', 'semicolon', 'comma']]) {
    const rows = settingRowAttrs(sf, `dataManagement.csvFormat.${key}`);
    equal(rows.length, 1, `${key} の行は1つ`);
    equal(rows[0].value.replace(/\s+/g, ' '), `{csvFormat === '${mine}' ? '✓' : undefined}`, `${key}: ✓ は自分の形式の時だけ`);
    equal(rows[0].onPress.replace(/\s+/g, ' '), `{() => chooseCsvFormat('${mine}')}`, `${key}: 押すと自分の形式を選ぶ`);
    ok(!rows[0].value.includes(other) && !rows[0].onPress.includes(other));
  }
});

test('(H) 静的（構文木）：構文木の検査自体の試験（選びの行・本文を取り違えた物を見つける）', () => {
  const src = read('app', 'data-management.tsx')
    .replace("value={csvFormat === 'comma' ? '✓' : undefined}", "value={csvFormat === 'semicolon' ? '✓' : undefined}");
  const sf = ts.createSourceFile('d.tsx', src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  notEqual(settingRowAttrs(sf, 'dataManagement.csvFormat.comma')[0].value.replace(/\s+/g, ' '), "{csvFormat === 'comma' ? '✓' : undefined}");
  ok(functionBody(sf, 'chooseCsvFormat').includes('csvChoice.choose(format);'));
  equal(functionBody(sf, 'noSuchFunction'), null);
});

// ─── (G2) 選びの object：読み込みを待つ・フラグが偽なら何もしない ───────────────

const tick = () => new Promise((resolve) => setImmediate(resolve));

test('(G) createCsvFormatChoice：フラグが偽は kv に触れない・待たない・いつも comma（load の前も後も・選んでも）', async () => {
  stored = 'semicolon';
  for (const decimal of ['.', ',', null]) {
    const c = PREF.createCsvFormatChoice(false, decimal);
    equal(c.current(), 'comma');
    await c.load();
    c.choose('semicolon');
    equal(c.current(), 'comma');
    equal(await c.formatForExport(), 'comma');
  }
  equal(calls.get, 0);
  equal(calls.set, 0);
  equal(stored, 'semicolon');
});

test('(G) createCsvFormatChoice：書き出しの時に読みが終わっていなければ、終わりを待ってから形式を決める（読み終わる前に書き出しを押した窓を作らない）', async () => {
  let release;
  globalThis.__kv.get = async () => {
    calls.get++;
    await new Promise((resolve) => { release = resolve; });
    return 'comma';
  };
  try {
    // 端末の小数点が「,」の地域：既定は semicolon。保存済みは comma
    const c = PREF.createCsvFormatChoice(true, ',');
    equal(c.current(), 'semicolon', '読む前の既定');
    void c.load();
    let settled = null;
    const exporting = c.formatForExport().then((f) => { settled = f; });
    await tick();
    equal(settled, null, '読みが終わるまで書き出しの形式は決まらない（待っている）');
    equal(c.current(), 'semicolon', '読み込み中の同期の値は既定のまま');
    release();
    await exporting;
    equal(settled, 'comma', '読み終わった後の保存済みの値で決まる（既定の semicolon にならない）');
    equal(c.current(), 'comma');
  } finally {
    globalThis.__kv.get = async () => { calls.get++; if (failMode) throw new Error('kv failed'); return stored; };
  }
});

test('(G) createCsvFormatChoice：読み込みの途中で選んだ値が、遅れて届いた保存済みの値より優先される。読み込み前の書き出しは待たない', async () => {
  let release;
  globalThis.__kv.get = async () => { calls.get++; await new Promise((resolve) => { release = resolve; }); return 'comma'; };
  try {
    const c = PREF.createCsvFormatChoice(true, '.');
    equal(await c.formatForExport(), 'comma', 'load していなければ待つ物が無い（既定）');
    void c.load();
    c.choose('semicolon');
    release();
    equal(await c.formatForExport(), 'semicolon');
    equal(c.current(), 'semicolon');
    deepEqual(calls.setArgs, [[PREF.CSV_FORMAT_STORAGE_KEY, 'semicolon']]);
  } finally {
    globalThis.__kv.get = async () => { calls.get++; if (failMode) throw new Error('kv failed'); return stored; };
  }
});

test('(G) createCsvFormatChoice：保存済みの値を読む・壊れた値は既定（端末の小数点）・選ぶと保存して次の読みで戻る', async () => {
  for (const [raw, decimal, want] of [['semicolon', '.', 'semicolon'], ['comma', ',', 'comma'], ['x', ',', 'semicolon'], [null, '.', 'comma'], [undefined, ',', 'semicolon']]) {
    stored = raw;
    const c = PREF.createCsvFormatChoice(true, decimal);
    await c.load();
    equal(c.current(), want, `${String(raw)} ${decimal}`);
    equal(await c.formatForExport(), want);
  }
  stored = null;
  const c1 = PREF.createCsvFormatChoice(true, ',');
  c1.choose('comma');
  await tick();
  equal(stored, 'comma');
  const c2 = PREF.createCsvFormatChoice(true, ',');
  await c2.load();
  equal(c2.current(), 'comma');
});

test('(H) 辞書：dataManagement.csvFormat の4キーが13言語にある（ja は設計書の文）・値は空でなく補間名を持たない', () => {
  equal(ja['dataManagement.csvFormat.title'], 'CSV の形式');
  equal(ja['dataManagement.csvFormat.comma'], 'カンマ区切り（小数点「.」）');
  equal(ja['dataManagement.csvFormat.semicolon'], 'セミコロン区切り（小数点「,」）');
  equal(ja['dataManagement.csvFormat.hint'], '表計算アプリ（Excel など）の小数点が「,」の時は、セミコロン区切りを選びます');
  for (const [lang, dict] of Object.entries(DICTIONARIES)) {
    for (const k of ['title', 'comma', 'semicolon', 'hint']) {
      const v = dict[`dataManagement.csvFormat.${k}`];
      ok(typeof v === 'string' && v.trim() !== '' && !/\{/.test(v), `${lang} ${k}`);
    }
    // ヒントは地域の名前（ヨーロッパなど）でなく、表計算の小数点の設定で言う（小数点が「,」の他の地域の利用者が自分に関係ないと読まないように）
    const hint = dict['dataManagement.csvFormat.hint'];
    ok(!/ヨーロッパ|Europe|Europa|Europ|欧洲|歐洲|유럽|ยุโรป|châu Âu|Eropa|Euro/i.test(hint), `${lang}: ヒントに地域の名前を入れない`);
    ok(/[,，]/.test(hint.replace(/[（）()]/g, '')) && /Excel/.test(hint), `${lang}: ヒントは Excel の小数点の「,」で言う`);
    notEqual(dict['dataManagement.csvFormat.comma'], dict['dataManagement.csvFormat.semicolon'], `${lang}: 2つの選択が同じ文でない`);
  }
  equal(Object.keys(DICTIONARIES).length, 13);
  throws(() => CSV.buildHistoryCsv([row()], { ...BASE, headerLabels: undefined }));
});
