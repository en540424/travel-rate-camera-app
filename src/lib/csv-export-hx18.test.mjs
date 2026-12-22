/**
 * H-X18・H-X17（2026-12-05 Human 決定：現地の日時と UTC の両方・既存の CSV と互換・必要に応じて列の追加か見出しの明確化・旧い記録は補わない）の範囲で、
 * CSV に「保存日時(現地)」と「UTCとの時差」を足す形（案C。AI が選んだ形で、見出しの差し替えは Human が報告で確かめる）の試験。設計書 `hx18-design` §5・§6-4。
 *
 *  C-1  全部の行が時差なし（旧い記録だけ・版 7・Web の旧い行）→ 今と**1バイトも同じ**（`localTimeHeaders` を渡していても・形式 `;`・円以外の基準通貨でも）
 *  C-2  時差のある行がある → 見出しの「保存日時」だけが「保存日時(UTC)」に替わり、最後に2列（現地の日時・UTCとの時差）。時差の無い行は空のセル（補わない）
 *  C-3  文字：`UTC+09:00` 等は先頭が U（数式の守りの `'` が付かない）・名前（#13）は CSV に書かない・端末の時刻帯が変わっても同じバイト
 *  C-4  辞書：13言語に3つの見出し・`savedAtUtc` は UTC と分かる・`csvLabelsFromTranslator` が渡す
 *  C-5  配線：行から2つのセルを作る本物の関数（`savedLocalCsvCells`）を実行する（`created_time_zone` は渡さない）・`trip-csv-export.ts`（データ管理の CSV の組み立て）はその関数を1回呼ぶ・見出しの文言を渡さない呼び出しは投げる
 */
import { deepEqual, equal, ok, throws } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

register('./proplus/ts-resolve-hook.mjs', import.meta.url);
const CSV = await import('./csv-export-core.ts');
const C = await import('../utils/home-currency-core.ts');
const DC = await import('../utils/history-date-core.ts');
const { categoryLabelKey } = await import('../config/categories.ts');
const { DICTIONARIES } = await import('../i18n/dict/index.ts');
const { ja } = await import('../i18n/dict/ja.ts');
const { en } = await import('../i18n/dict/en.ts');

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const strip = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/.*$/gm, '');
const NL = '\r\n';

async function withTz(zone, fn) {
  const before = process.env.TZ;
  process.env.TZ = zone;
  try {
    return await fn();
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
}

const tJa = (key) => ja[key];
const LABELS = CSV.csvLabelsFromTranslator(tJa);
const OPTS = { tripName: 'ハワイ', categoryLabelOf: (slug) => ja[categoryLabelKey(slug)], ...LABELS, roundInHome: C.roundInHomeCurrency };

/** 画面（`data-management.tsx`）と同じ作り方：DB の行 → CSV の行 */
function csvRowOf(row) {
  return {
    createdAt: row.created_at,
    entryDate: row.entry_date,
    category: row.category,
    memo: row.memo,
    isPurchased: (row.is_purchased ?? 0) === 1,
    currency: row.currency,
    foreignAmount: row.foreign_amount,
    jpyAmount: row.jpy_amount,
    rateUsed: row.rate_used,
    homeCurrency: row.home_currency ?? 'JPY',
    ...DC.savedLocalCsvCells(row), // 画面と同じ関数（行 → 2つのセル）
  };
}

const dbRow = (over) => ({
  created_at: '2026-12-06 03:30:00',
  entry_date: null,
  category: 'food',
  memo: null,
  is_purchased: 1,
  currency: 'USD',
  foreign_amount: 12.5,
  jpy_amount: 1876.5,
  rate_used: 150.12,
  home_currency: 'JPY',
  created_utc_offset_min: null,
  created_time_zone: null,
  ...over,
});

const HEADER_JA = '保存日時,記録日,旅行名,カテゴリー,メモ,状態,元通貨,元金額,換算金額(円),レート';

/* ───────────── C-1 全部が時差なし → 今と同じバイト ───────────── */

test('C-1 全部の行が時差なし：今と1バイトも同じ（見出し10列・行は10セル）。時差の列のプロパティが無い行・null の行・名前だけの行も同じ', () => {
  const plain = [dbRow({}), dbRow({ created_at: '2026-12-05 15:00:00', category: null, is_purchased: 0, memo: 'x' })];
  const expected =
    `${HEADER_JA}${NL}` +
    `2026-12-06 03:30:00,,ハワイ,食事,,購入済み,USD,12.5,1876.5,150.12${NL}` +
    `2026-12-05 15:00:00,,ハワイ,未分類,x,候補,USD,12.5,1876.5,150.12${NL}`;
  // 旧い呼び出し（2つのプロパティが無い）
  const legacyRows = plain.map((r) => {
    const { savedAtLocal: _a, utcOffset: _b, ...rest } = csvRowOf(r);
    return rest;
  });
  equal(CSV.buildHistoryCsv(legacyRows, { ...OPTS, localTimeHeaders: undefined }), expected);
  // 時差の2つのセルが null（版 7・旧い行）：見出しの文言を渡していても同じ
  equal(CSV.buildHistoryCsv(plain.map(csvRowOf), OPTS), expected);
  // 名前だけがあって時差が NULL の行：名前は CSV に書かない・時差が無いので列も足さない
  equal(CSV.buildHistoryCsv(plain.map((r) => csvRowOf({ ...r, created_time_zone: 'Asia/Tokyo' })), OPTS), expected);
  // 範囲外の時差の行は時差なしと同じ（読む側の検査）
  equal(CSV.buildHistoryCsv(plain.map((r) => csvRowOf({ ...r, created_utc_offset_min: 841 })), OPTS), expected);
  ok(!CSV.hasSavedLocalTime(plain.map(csvRowOf)));
  ok(!CSV.hasSavedLocalTime([]));
});

test('C-1 全部が時差なし：セミコロン形式・円以外の基準通貨・0件でも、時差の見出しを足さない（今のバイトのまま）', () => {
  const base = [dbRow({ currency: 'KRW', home_currency: 'JPY' })];
  const withHeaders = (rows, extra = {}) => CSV.buildHistoryCsv(rows.map(csvRowOf), { ...OPTS, ...extra });
  const withoutHeaders = (rows, extra = {}) => {
    const { localTimeHeaders: _drop, ...opts } = OPTS;
    return CSV.buildHistoryCsv(rows.map((r) => {
      const { savedAtLocal: _a, utcOffset: _b, ...rest } = csvRowOf(r);
      return rest;
    }), { ...opts, ...extra });
  };
  equal(withHeaders(base, { format: 'semicolon' }), withoutHeaders(base, { format: 'semicolon' }));
  const usd = [dbRow({ currency: 'JPY', home_currency: 'USD', foreign_amount: 10, jpy_amount: 10.5 })];
  equal(withHeaders(usd, { multiCurrencyHeaders: LABELS.multiCurrencyHeaders }), withoutHeaders(usd, { multiCurrencyHeaders: LABELS.multiCurrencyHeaders }));
  equal(CSV.buildHistoryCsv([], OPTS), `${HEADER_JA}${NL}`);
});

/* ───────────── C-2 時差のある行がある → 案C ───────────── */

test('C-2 時差のある行がある：見出しの先頭が「保存日時(UTC)」・最後に2列。時差の無い行は2つの空セル（補わない）。順序・他の列は変わらない', () => {
  const rows = [
    dbRow({ created_at: '2026-12-06 03:30:00', created_utc_offset_min: -600, created_time_zone: 'Pacific/Honolulu' }),
    dbRow({ created_at: '2026-12-05 15:00:00', created_utc_offset_min: 540, created_time_zone: 'Asia/Tokyo', category: null, is_purchased: 0, memo: 'x' }),
    dbRow({ created_at: '2026-11-30 10:00:00' }), // 旧い記録（時差なし）
    dbRow({ created_at: '2026-12-01 00:00:00', created_utc_offset_min: 0 }), // UTC の端末
  ];
  const csv = CSV.buildHistoryCsv(rows.map(csvRowOf), OPTS);
  const expected =
    `保存日時(UTC),記録日,旅行名,カテゴリー,メモ,状態,元通貨,元金額,換算金額(円),レート,保存日時(現地),UTCとの時差${NL}` +
    `2026-12-06 03:30:00,,ハワイ,食事,,購入済み,USD,12.5,1876.5,150.12,2026-12-05 17:30:00,UTC-10:00${NL}` +
    `2026-12-05 15:00:00,,ハワイ,未分類,x,候補,USD,12.5,1876.5,150.12,2026-12-06 00:00:00,UTC+09:00${NL}` +
    `2026-11-30 10:00:00,,ハワイ,食事,,購入済み,USD,12.5,1876.5,150.12,,${NL}` +
    `2026-12-01 00:00:00,,ハワイ,食事,,購入済み,USD,12.5,1876.5,150.12,2026-12-01 00:00:00,UTC+00:00${NL}`;
  equal(csv, expected);
  // 先頭の10列は「時差なし」の CSV と同じ（列の位置が動かない）。違うのは見出しの先頭の文言だけ
  const without = CSV.buildHistoryCsv(rows.map((r) => csvRowOf({ ...r, created_utc_offset_min: null })), OPTS).split(NL);
  const withLocal = csv.split(NL);
  withLocal.forEach((line, i) => {
    if (line === '') return;
    const cells = line.split(',');
    const plainCells = without[i].split(',');
    deepEqual(cells.slice(1, 10), plainCells.slice(1, 10), `${i}行目の2〜10列`);
    if (i > 0) equal(cells[0], plainCells[0], `${i}行目の保存日時（UTC のまま）`);
  });
  ok(CSV.hasSavedLocalTime(rows.map(csvRowOf)));
});

test('C-2 時差が 0 の行（UTC の端末）だけでも列を足す。`+05:45`・`-00:30` のような時差も文字になる。セミコロン形式・円以外の基準通貨との組み合わせ', () => {
  const rows = [dbRow({ created_utc_offset_min: 0 })];
  const csv = CSV.buildHistoryCsv(rows.map(csvRowOf), OPTS).split(NL);
  equal(csv[0], `保存日時(UTC),記録日,旅行名,カテゴリー,メモ,状態,元通貨,元金額,換算金額(円),レート,保存日時(現地),UTCとの時差`);
  equal(csv[1], '2026-12-06 03:30:00,,ハワイ,食事,,購入済み,USD,12.5,1876.5,150.12,2026-12-06 03:30:00,UTC+00:00');
  const semi = CSV.buildHistoryCsv([dbRow({ created_utc_offset_min: 345 })].map(csvRowOf), { ...OPTS, format: 'semicolon' }).split(NL);
  equal(semi[0].split(';').length, 12);
  equal(semi[1], '2026-12-06 03:30:00;;ハワイ;食事;;購入済み;USD;12,5;1876,5;150,12;2026-12-06 09:15:00;UTC+05:45');
  const multi = CSV.buildHistoryCsv(
    [dbRow({ currency: 'JPY', home_currency: 'USD', foreign_amount: 10, jpy_amount: 10.5, created_utc_offset_min: -600 })].map(csvRowOf),
    { ...OPTS, multiCurrencyHeaders: LABELS.multiCurrencyHeaders },
  ).split(NL);
  const head = multi[0].split(',');
  equal(head.length, 13, '10列＋換算通貨の1列＋時差の2列');
  equal(head[0], '保存日時(UTC)');
  deepEqual(head.slice(-2), ['保存日時(現地)', 'UTCとの時差']);
  const cells = multi[1].split(',');
  equal(cells.length, 13);
  deepEqual(cells.slice(-2), ['2026-12-05 17:30:00', 'UTC-10:00']);
});

/* ───────────── C-3 文字・名前・端末に依らない ───────────── */

test('C-3 `UTC+09:00`・`UTC-10:00` は先頭が U：表計算の数式の守りの `\'` が付かない。現地の日時も同じ', () => {
  for (const text of ['UTC+09:00', 'UTC-10:00', 'UTC+00:00', 'UTC+05:45', '2026-12-06 00:00:00']) equal(CSV.escapeCsvField(text), text);
  ok(CSV.escapeCsvField('+09:00').startsWith("'"), '符号で始まる文字なら数式の守りが付く（だから `UTC` で始める）');
  for (const m of [540, -600, 345, 0, -720, 840, -30]) {
    const t = DC.utcOffsetText(m);
    ok(/^UTC[+-]\d{2}:\d{2}$/.test(t), t);
    equal(CSV.escapeCsvField(t), t);
  }
});

test('C-3 名前（`created_time_zone`）は CSV に書かない。端末の時刻帯が変わっても CSV のバイトは同じ（保存日時(UTC)・現地・時差は行の値だけから）', async () => {
  const rows = [
    dbRow({ created_utc_offset_min: -600, created_time_zone: 'Pacific/Honolulu' }),
    dbRow({ created_at: '2026-12-05 15:00:00', created_utc_offset_min: 540, created_time_zone: 'Asia/Tokyo' }),
    dbRow({ created_at: '2026-11-30 10:00:00', created_time_zone: 'Europe/Paris' }), // 名前だけ
  ];
  const outputs = [];
  for (const zone of ['Asia/Tokyo', 'Pacific/Honolulu', 'America/New_York', 'Asia/Kathmandu', 'UTC']) {
    outputs.push(await withTz(zone, () => CSV.buildHistoryCsv(rows.map(csvRowOf), OPTS)));
  }
  for (const out of outputs) equal(out, outputs[0], '端末の時刻帯に依らない');
  for (const name of ['Pacific/Honolulu', 'Asia/Tokyo', 'Europe/Paris', 'Honolulu']) ok(!outputs[0].includes(name), `${name} は CSV に書かない`);
});

/* ───────────── C-4 辞書 ───────────── */

test('C-4 辞書：13言語すべてに3つの見出し。`savedAtUtc` は UTC と分かり、既存の「保存日時」と違う。3つは互いに違う', () => {
  const langs = Object.keys(DICTIONARIES);
  equal(langs.length, 13);
  for (const lang of langs) {
    const dict = DICTIONARIES[lang];
    const utc = dict['csv.header.savedAtUtc'];
    const local = dict['csv.header.savedAtLocal'];
    const off = dict['csv.header.utcOffset'];
    for (const v of [utc, local, off]) ok(typeof v === 'string' && v.trim() !== '', `${lang}`);
    ok(/UTC/.test(utc), `${lang}: savedAtUtc に UTC が入る (${utc})`);
    ok(utc !== dict['csv.header.savedAt'], `${lang}: 既存の「保存日時」と同じ文言にしない`);
    equal(new Set([utc, local, off]).size, 3, `${lang}: 3つは互いに違う`);
    for (const v of [utc, local, off]) ok(!/[{}]/.test(v) && !v.includes('\n'), `${lang}: 差し込み・改行なし`);
  }
  deepEqual([ja['csv.header.savedAtUtc'], ja['csv.header.savedAtLocal'], ja['csv.header.utcOffset']], ['保存日時(UTC)', '保存日時(現地)', 'UTCとの時差']);
  deepEqual([en['csv.header.savedAtUtc'], en['csv.header.savedAtLocal'], en['csv.header.utcOffset']], ['Saved at (UTC)', 'Saved at (local)', 'UTC offset']);
});

test('C-4 `csvLabelsFromTranslator` は3つの見出しを同じ翻訳関数から渡す（見出し・状態・円以外・時差が同じ言語）', () => {
  const asked = [];
  const labels = CSV.csvLabelsFromTranslator((key) => {
    asked.push(key);
    return `<${key}>`;
  });
  deepEqual(labels.localTimeHeaders, {
    savedAtUtc: '<csv.header.savedAtUtc>',
    savedAtLocal: '<csv.header.savedAtLocal>',
    utcOffset: '<csv.header.utcOffset>',
  });
  for (const k of ['csv.header.savedAtUtc', 'csv.header.savedAtLocal', 'csv.header.utcOffset']) ok(asked.includes(k), k);
  deepEqual(Object.keys(labels).sort(), ['headerLabels', 'localTimeHeaders', 'multiCurrencyHeaders', 'statusLabels']);
  equal(CSV.SAVED_AT_COLUMN, 0);
  equal(CSV.CSV_HEADER_KEYS[CSV.SAVED_AT_COLUMN], 'savedAt');
});

/* ───────────── C-5 配線 ───────────── */

test('C-5 時差のある行があるのに見出しの文言（localTimeHeaders）を渡さない呼び出しは投げる（「保存日時」が UTC と分からないまま2列を足さない）', () => {
  const rows = [csvRowOf(dbRow({ created_utc_offset_min: 540 }))];
  const { localTimeHeaders: _drop, ...noHeaders } = OPTS;
  throws(() => CSV.buildHistoryCsv(rows, noHeaders), /localTimeHeaders are required/);
  // 時差が無い行だけなら要らない（旧い呼び出しは変わらず動く）
  CSV.buildHistoryCsv([csvRowOf(dbRow({}))], noHeaders);
});

test('C-5 行 → 2つのセル（本物の `savedLocalCsvCells`）：時差のある行は現地の日時と `UTC+09:00` 形・無い行・範囲外は両方 null（補わない）・キーは2つだけ（名前を渡さない）', () => {
  const tokyo = DC.savedLocalCsvCells(dbRow({ created_at: '2026-12-05 15:00:00', created_utc_offset_min: 540, created_time_zone: 'Asia/Tokyo' }));
  deepEqual(tokyo, { savedAtLocal: '2026-12-06 00:00:00', utcOffset: 'UTC+09:00' });
  deepEqual(DC.savedLocalCsvCells(dbRow({ created_at: '2026-12-06 03:30:45', created_utc_offset_min: -600, created_time_zone: null })), { savedAtLocal: '2026-12-05 17:30:45', utcOffset: 'UTC-10:00' });
  // 時差が無い・範囲外・文字：両方 null（名前があっても補わない・端末の時刻帯を使わない）
  for (const bad of [null, undefined, 841, -721, 1.5, NaN, '540']) {
    deepEqual(DC.savedLocalCsvCells(dbRow({ created_utc_offset_min: bad, created_time_zone: 'Asia/Tokyo' })), { savedAtLocal: null, utcOffset: null }, String(bad));
  }
  // 名前（#13）を CSV に出さない：返すキーは2つだけ・値にも名前が入らない
  deepEqual(Object.keys(tokyo).sort(), ['savedAtLocal', 'utcOffset']);
  ok(!JSON.stringify(tokyo).includes('Tokyo'));
});

test('C-5 静的：画面は本物の関数（`savedLocalCsvCells`）を1回だけ呼び、名前を渡さない・CSV の組み立て部は日本語を持たない・見出しの位置は定数', () => {
  const dm = strip(read('./trip-csv-export.ts'));
  equal((dm.match(/\.\.\.savedLocalCsvCells\(row\),/g) ?? []).length, 1, '行から2つのセルを作る関数を1回呼ぶ');
  ok(!/savedLocalDateTimeText|utcOffsetText|savedUtcOffsetMin/.test(dm), '画面は2つのセルを自前で作らない（関数に集める）');
  const csvCall = dm.slice(dm.indexOf('buildHistoryCsv('), dm.indexOf('shareCsv(buildCsvFilename'));
  ok(csvCall.length > 0, '切り出しが空でない');
  ok(!csvCall.includes('created_time_zone') && !csvCall.includes('time_zone'), '名前（#13）は CSV に渡さない');
  const core = strip(read('./csv-export-core.ts'));
  for (const word of ['保存日時', '現地', '時差']) ok(!core.includes(word), `組み立て部に日本語が無い：${word}`);
  ok(!/created_time_zone|timeZone/.test(core), '組み立て部は名前を持たない');
  const type = core.slice(core.indexOf('export type CsvHistoryRow'), core.indexOf('export const CSV_HEADER_KEYS'));
  ok(/savedAtLocal: string \| null;/.test(type) && /utcOffset: string \| null;/.test(type), '型では必須（渡し忘れを tsc で止める）');
});
