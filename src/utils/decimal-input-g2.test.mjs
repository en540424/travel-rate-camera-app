/**
 * GX-18 G2「金額の貼り付けで、地域の桁区切りを安全に読む」の検証（`node --test src/utils/decimal-input-g2.test.mjs`）。
 * 設計書 `design/gx18-locale-formats-design-2026-12.md` §2-4（決め D4・手順1〜8・表）・§3 の INV-GX18-04・05・11・12・§4-4・§6-1-5。
 *
 * ■ 入口（親の決め）：G2 を受けるのは**端末の小数点を読めている時だけ**（`decimalSeparator` が `null` でない時）。
 *   端末の小数点は、多言語の公開フラグ（`SHOW_MULTILINGUAL_UI || DEV_MULTILINGUAL_PREVIEW`）が偽の間は常に `null`
 *   （`src/i18n/device-number-format.native.ts`。`device-number-format.test.mjs` も確かめる）なので、今の本番は G2 の前と1文字も変わらない
 *
 * 試験の題の先頭の `G2-n` は、変異の検査（`scripts/g2-mutation-check.mjs`）が「止めるはずの試験」を指す id。
 *   G2-1  設計書 §2-4 の表の全升（実装の結果が表のとおり・規則の写しも同じ）
 *   G2-2  全組：規則の写し（`tools/test-helpers/decimal-input-g2-model.mjs`）と実装の一致（文字の組の総当たり × 端末の小数点 3種 × 欄 6種）。
 *         INV-04・11（読めた値は端末の地域に依らない・金額欄と予算欄で桁区切りの形は値にならない）
 *   G2-3  端末の小数点が `null` の間は、G2 の前の規則と全入口で全組が同じ（今まで invalid の入力は invalid のまま）
 *   G2-4  `.` か `,` が1個以下の入力は、G2 の有無で結果（`readings` を含む）が同じ
 *   G2-5  打つ時の守り（`acceptAmountTextChange`・`amountInputMaxLength`）
 *   G2-6  エラーの文（13言語）
 *   G2-7  配線：公開フラグが偽なら `null`＝G2 の受け入れは出ない・真の時だけ出る（実際に `device-number-format.native.ts` を読み込んで確かめる）
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { join } from 'node:path';
import { test } from 'node:test';

import { decimalInputModel, FIELD_OPTIONS, g1Parse, isG1Domain, isGroupingShapeSingle, toHalfWidthModel } from '../../tools/test-helpers/decimal-input-g2-model.mjs';
import {
  acceptAmountTextChange,
  amountInputMaxLength,
  parseBudgetInput,
  parseEditAmountText,
  parseEditBudgetText,
  parseNumberInput,
} from './decimal-input.ts';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
// G2-7 用：`device-number-format.test.mjs` と同じ差し替え。`expo-localization` と公開フラグだけを差し替えて、実際に native のモジュールを読み込む
// （差し替えの値は読み込みの時の globalThis から取る。読み込みごとに別のモジュールにするため、親の URL〈`?g2case=N`〉を差し替え側の URL の後ろに付ける）
const STUB_HOOK = `
export async function resolve(specifier, context, next) {
  const tag = '#' + encodeURIComponent(context.parentURL ?? '');
  if (specifier === 'expo-localization') {
    return { url: 'data:text/javascript,' + encodeURIComponent('export const getLocales = (...a) => globalThis.__g2GetLocales(...a);') + tag, shortCircuit: true };
  }
  if (specifier === '@/config/feature-flags') {
    return { url: 'data:text/javascript,' + encodeURIComponent('export const SHOW_MULTILINGUAL_UI = globalThis.__g2Flags.show; export const DEV_MULTILINGUAL_PREVIEW = globalThis.__g2Flags.dev;') + tag, shortCircuit: true };
  }
  return next(specifier, context);
}`;
register(`data:text/javascript,${encodeURIComponent(STUB_HOOK)}`);

const { DICTIONARIES } = await import('../i18n/dict/index.ts');
const { translate } = await import('../i18n/i18n-core.ts');

const SRC = join(import.meta.dirname, '..');
const NBSP = ' ';
const NNBSP = ' ';
const THIN = ' ';
const RSQUO = '’';

const DS = ['.', ',', null];
const FIELDS = Object.keys(FIELD_OPTIONS);
const M = { amt0: 0, amt2: 2, amt3: 3 };

/** 実装：`parseNumberInput` で読む。`readings` は結果の比較から除く（G2-4 が別に比べる） */
function actual(field, text, d) {
  const r = parseNumberInput(text, { ...FIELD_OPTIONS[field], decimalSeparator: d });
  if (r.ok) return r;
  const { readings: _readings, ...rest } = r;
  return rest;
}
const modelOf = (field, text, d) => decimalInputModel(text, { ...FIELD_OPTIONS[field], decimalSeparator: d });

const same = (a, b) =>
  a.ok === b.ok &&
  (a.ok
    ? Object.is(a.value, b.value)
    : a.error === b.error && a.maxFractionDigits === b.maxFractionDigits && a.decimalSeparator === b.decimalSeparator);
const show = (r) => (r.ok ? String(r.value) : `${r.error}${r.decimalSeparator ? `(${r.decimalSeparator})` : ''}`);

function* strings(chars, maxLen) {
  yield '';
  let layer = [''];
  for (let n = 1; n <= maxLen; n++) {
    const next = [];
    for (const s of layer) for (const c of chars) next.push(s + c);
    yield* next;
    layer = next;
  }
}

// ─── G2-1 設計書 §2-4 の表 ────────────────────────────────────────────────

/**
 * 列：レート欄（日本 `.`・ドイツ `,`・スイス独語 `.`・フランス `,`）・2桁の金額欄（日本・ドイツ）・予算欄（日本・ドイツ）。
 * セル：`sM`＝separatorMismatch・`inv`＝invalid・`neg`＝negative・`tM`＝tooManyDecimals・`amb`＝ambiguous・数字＝その値
 */
const COLUMNS = [
  { name: 'レート欄・日本', field: 'rate', d: '.' },
  { name: 'レート欄・ドイツ', field: 'rate', d: ',' },
  { name: 'レート欄・スイス', field: 'rate', d: '.' },
  { name: 'レート欄・フランス', field: 'rate', d: ',' },
  { name: '2桁の金額欄・日本', field: 'amt2', d: '.' },
  { name: '2桁の金額欄・ドイツ', field: 'amt2', d: ',' },
  { name: '予算欄・日本', field: 'budget', d: '.' },
  { name: '予算欄・ドイツ', field: 'budget', d: ',' },
];
const ALL = (cell) => COLUMNS.map(() => cell);
const SPACE_VARIANTS = [' ', NBSP, NNBSP, THIN];
const TABLE_2_4 = [
  [['1.234,56'], ['sM', '1234.56', 'sM', '1234.56', 'sM', '1234.56', 'sM', '1234.56']],
  [['1,234.56'], ['1234.56', 'sM', '1234.56', 'sM', '1234.56', 'sM', '1234.56', 'sM']],
  [SPACE_VARIANTS.map((sp) => `1${sp}234,56`), ['sM', '1234.56', 'sM', '1234.56', 'sM', '1234.56', 'sM', '1234.56']],
  [SPACE_VARIANTS.map((sp) => `1${sp}234.56`), ['1234.56', 'sM', '1234.56', 'sM', '1234.56', 'sM', '1234.56', 'sM']],
  [[`1${RSQUO}234.56`, "1'234.56"], ['1234.56', 'sM', '1234.56', 'sM', '1234.56', 'sM', '1234.56', 'sM']],
  [['1,234,567'], ['1234567', 'sM', '1234567', 'sM', '1234567', 'sM', '1234567', 'sM']],
  [['1.234.567'], ['sM', '1234567', 'sM', '1234567', 'sM', '1234567', 'sM', '1234567']],
  [SPACE_VARIANTS.map((sp) => `1${sp}234`), ALL('1234')],
  [SPACE_VARIANTS.map((sp) => `12${sp}345${sp}678`), ALL('12345678')],
  [[`1 234${NNBSP}567`, `1${NNBSP}234 567`, `1${NBSP}234${THIN}567`], ALL('1234567')], // 空白の種類が混ざっても同じ記号
  [SPACE_VARIANTS.map((sp) => `1${sp}234,5`), ['sM', '1234.5', 'sM', '1234.5', 'sM', '1234.5', 'sM', '1234.5']],
  [['1.234,567'], ['sM', '1234.567', 'sM', '1234.567', 'sM', 'tM', 'sM', '1234.567']],
  [['1,234.567'], ['1234.567', 'sM', '1234.567', 'sM', 'tM', 'sM', '1234.567', 'sM']],
  [['1,234.'], ['1234', 'sM', '1234', 'sM', '1234', 'sM', '1234', 'sM']],
  [['1 23', '1,23,456', '1.23.456'], ALL('inv')],
  [['1.234,5.6', '1,2.3,4', "1 234'567", `1 234${RSQUO}567`], ALL('inv')], // 空白とアポストロフィの混ざり
  [[`1'234${RSQUO}567`, `1${RSQUO}234'567`], ALL('1234567')], // アポストロフィの2種類は同じ記号（混ざっても桁区切り）
  [['-1 234', '-1,234.56'], ALL('neg')],
  [['-'], ALL('inv')],
  [['１，９８０'], ['amb', '1.98', 'amb', '1.98', 'amb', 'amb', 'amb', 'amb']], // 全角：半角にして G1 の規則（D16：金額欄・予算欄は桁区切りの形を値にしない）
  [['１２３４'], ALL('1234')],
  [['€12,50', '12,50 €'], ALL('inv')], // 通貨記号は読まない
];

function expectedOfCell(cell, d, field) {
  switch (cell) {
    case 'sM':
      return { ok: false, error: 'separatorMismatch', decimalSeparator: d };
    case 'inv':
      return { ok: false, error: 'invalid' };
    case 'neg':
      return { ok: false, error: 'negative' };
    case 'tM':
      return { ok: false, error: 'tooManyDecimals', maxFractionDigits: M[field] };
    case 'amb':
      return { ok: false, error: 'ambiguous' };
    default:
      return { ok: true, value: Number(cell) };
  }
}

test('G2-1 設計書 §2-4 の表：全部の升（端末 4種 × 欄 3種）が表のとおり', () => {
  let cells = 0;
  for (const [inputs, row] of TABLE_2_4) {
    equal(row.length, COLUMNS.length);
    for (const input of inputs) {
      COLUMNS.forEach((col, i) => {
        const got = actual(col.field, input, col.d);
        const want = expectedOfCell(row[i], col.d, col.field);
        ok(same(got, want), `${JSON.stringify(input)} ${col.name}: 実装 ${show(got)} ≠ 表 ${row[i]}`);
        // 規則の写し（設計の作成者の g2Parse）も同じ升を返す
        const model = modelOf(col.field, input, col.d);
        ok(same(model, want), `${JSON.stringify(input)} ${col.name}: 規則の写し ${show(model)} ≠ 表 ${row[i]}`);
        cells += 1;
      });
    }
  }
  ok(cells >= 8 * 40, `升の数 ${cells}`);
});

test('G2-1b 表の補足：組の形・インド式・符号・小数点の無い桁区切りの照合・有効数字・桁区切りの形でない入力は G1 のまま', () => {
  const rate = (s, d) => actual('rate', s, d);
  // 読めた値は端末の地域に依らない
  for (const s of ['1 234', '12 345 678', '１２３４']) {
    for (const field of FIELDS) deepEqual(actual(field, s, '.'), actual(field, s, ','), `${s} ${field}`);
  }
  // 区切りが2個以上・空白・アポストロフィは、小数点としては読めないので金額欄・予算欄でも受ける（D16 は区切り1個の `.` `,` だけ）
  for (const field of ['budget', 'amt2', 'amt0']) {
    deepEqual(actual(field, '1,234,567', '.'), { ok: true, value: 1234567 }, field);
    deepEqual(actual(field, '1 234', ','), { ok: true, value: 1234 }, field);
    deepEqual(actual(field, "1'234", '.'), { ok: true, value: 1234 }, field);
  }
  // 区切り1個の `.` `,` は G1 の規則のまま（`1,234` は日本で曖昧・`12,5` はどちらの端末でも 12.5）
  deepEqual(rate('1,234', '.'), { ok: false, error: 'ambiguous' });
  deepEqual(rate('12,5', '.'), { ok: true, value: 12.5 });
  deepEqual(rate('12,5', ','), { ok: true, value: 12.5 });
  // 組の形：最初の組は先頭が0でない1〜3桁・残りはちょうど3桁。記号の照合（sM）より先に見る
  for (const bad of ['0 123', '1 2345', '1234 567', '1,234,56', '12,34,567', `1${NBSP}${NBSP}234`, '1 ,234']) {
    for (const d of ['.', ',']) deepEqual(rate(bad, d), { ok: false, error: 'invalid' }, `${JSON.stringify(bad)} ${d}`);
  }
  // 桁区切りの空白として受けるのは設計の4文字（U+0020・U+00A0・U+202F・U+2009）だけ。タブ・全角の空白（U+3000）・数字の幅の空白（U+2007）・
  // 改行は受けない（独立検品の小1：空白の仲間を広げても落ちる試験が無かった）
  for (const ws of ['\t', '　', ' ', '\n']) {
    for (const d of ['.', ',']) {
      for (const field of FIELDS) equal(actual(field, `1${ws}234`, d).ok, false, `${JSON.stringify(`1${ws}234`)} ${field} ${d}`);
    }
  }
  // 前後の空白は無視する（`1 234 ` は `1 234`）
  deepEqual(rate('1 234 ', '.'), { ok: true, value: 1234 });
  // 小数点の無い桁区切りが端末の小数点と同じ記号なら sM（`1,234,567` をドイツ・フランスの端末で・`1.234.567` を日本で）
  deepEqual(rate('1,234,567', ','), { ok: false, error: 'separatorMismatch', decimalSeparator: ',' });
  deepEqual(rate('1.234.567', '.'), { ok: false, error: 'separatorMismatch', decimalSeparator: '.' });
  // 符号：使ってよい文字だけなら negative・それ以外は invalid
  deepEqual(rate(`-1${NBSP}234`, '.'), { ok: false, error: 'negative' });
  deepEqual(rate('- 5', '.'), { ok: false, error: 'negative' });
  deepEqual(rate('-1 234x', '.'), { ok: false, error: 'invalid' });
  deepEqual(rate('--5', '.'), { ok: false, error: 'invalid' });
  // 手順8：金額欄の桁・有効数字は G2 の値にも掛かる
  deepEqual(actual('amt0', '1 234.5', '.'), { ok: false, error: 'tooManyDecimals', maxFractionDigits: 0 });
  deepEqual(actual('amt2', '1,234.567', '.'), { ok: false, error: 'tooManyDecimals', maxFractionDigits: 2 });
  deepEqual(rate('12,345,678,901,234,567', '.'), { ok: true, value: Number('12345678901234567') }); // 有効数字 17 桁
  deepEqual(rate('123,456,789,012,345,678', '.'), { ok: false, error: 'tooPrecise' }); // 18 桁
  // 全角の `．` `，` は半角にして読む
  deepEqual(rate('１，２３４．５６', '.'), { ok: true, value: 1234.56 });
  deepEqual(rate('１．２３４，５６', ','), { ok: true, value: 1234.56 });
});

// ─── G2-2 全組 ───────────────────────────────────────────────────────────

// 空白・アポストロフィ・区切り（桁区切りの形を含む）
const ALPHA_A = ['0', '1', '5', '.', ',', ' ', NNBSP, "'"];
// 全角・符号・空白の種類・アポストロフィの種類
const ALPHA_B = ['0', '9', '.', ',', NBSP, THIN, RSQUO, '-', '１', '，'];

test('G2-2 全組：規則の写しと実装が一致・INV-GX18-04・11（文字の組の総当たり × 端末の小数点 3種 × 欄 6種）', (t) => {
  const st = { strings: 0, parses: 0, modelDiff: 0, inv04: 0, inv11: 0, g2Values: 0, g1DomainDiff: 0, nullVsHead: 0 };
  const examples = {};
  const note = (k, v) => {
    (examples[k] ??= []).length < 5 && examples[k].push(v);
  };
  const seen = new Set();
  for (const set of [{ chars: ALPHA_A, maxLen: 6 }, { chars: ALPHA_B, maxLen: 5 }]) {
    for (const s of strings(set.chars, set.maxLen)) {
      if (seen.has(s)) continue;
      seen.add(s);
      st.strings += 1;
      const normalizedShape = isGroupingShapeSingle(toHalfWidthModel(s));
      for (const field of FIELDS) {
        const values = new Set();
        for (const d of DS) {
          const a = actual(field, s, d);
          const m = modelOf(field, s, d);
          st.parses += 2;
          if (!same(a, m)) {
            st.modelDiff += 1;
            note('model', `${JSON.stringify(s)} ${field} D=${d} 実装=${show(a)} 写し=${show(m)}`);
          }
          // INV-04：端末の小数点（null を含む）で値が別になる文字列は無い
          if (a.ok) values.add(a.value);
          // INV-11：金額欄・予算欄で、桁区切りの形（全角を半角にした後の形を含む）は、端末の小数点が何でも値にならない
          if (a.ok && normalizedShape && (field === 'budget' || M[field] != null)) {
            st.inv11 += 1;
            note('inv11', `${JSON.stringify(s)} ${field} D=${d}`);
          }
          // 端末の小数点が null の時は G2 の前の規則（今の本番）と同じ
          if (d == null && !same(a, g1Parse(s, { ...FIELD_OPTIONS[field], decimalSeparator: null }))) {
            st.nullVsHead += 1;
            note('null', `${JSON.stringify(s)} ${field}`);
          }
          // G1 の範囲（区切りが1個以下の半角）は、端末の小数点が `.` でも null でも同じ（G2 は G1 を変えない）
          if (d === '.' && isG1Domain(s) && !same(a, actual(field, s, null))) {
            st.g1DomainDiff += 1;
            note('g1Domain', `${JSON.stringify(s)} ${field}`);
          }
          if (d != null && a.ok && !isG1Domain(s)) st.g2Values += 1;
        }
        if (values.size > 1) {
          st.inv04 += 1;
          note('inv04', `${JSON.stringify(s)} ${field} ${[...values]}`);
        }
      }
    }
  }
  t.diagnostic(
    `文字列 ${st.strings}・解析 ${st.parses} 回。規則の写しとの違い ${st.modelDiff}・INV-04 違反 ${st.inv04}・INV-11 違反 ${st.inv11}・` +
      `null と G2 の前の規則の違い ${st.nullVsHead}・G1 の範囲で \`.\` と null の違い ${st.g1DomainDiff}・G2 で値になった組 ${st.g2Values}`,
  );
  deepEqual(examples, {}, JSON.stringify(examples));
  equal(st.modelDiff, 0);
  equal(st.inv04, 0);
  equal(st.inv11, 0);
  equal(st.nullVsHead, 0);
  equal(st.g1DomainDiff, 0);
  // 検査が空振りしていないこと（G2 で実際に値になる組が多数ある）
  ok(st.g2Values > 20000, `G2 で値になった組 ${st.g2Values}`);
  ok(st.strings > 250000, `文字列の数 ${st.strings}`);
});

// ─── G2-3 端末の小数点が null の間は、G2 の前と同じ ───────────────────────────

/** 端末の小数点が `.` か `,` の時に G2 が読む貼り付けの形（null の間は今までどおり invalid のまま） */
const PASTES_G2_READS = [
  '1,234.56',
  '1.234,56',
  '1 234,56',
  `1${NBSP}234,56`,
  `1${NNBSP}234.56`,
  "1'234.56",
  `1${RSQUO}234.56`,
  '1,234,567',
  '1.234.567',
  '1 234',
  '12 345 678',
  '１２３４',
  '１，９８０',
  '１２．５',
  '1,234.',
];
/** 端末の小数点が何でも値にならない貼り付けの形（符号つき・インド式・通貨記号） */
const PASTES_NEVER_VALUE = ['-1 234', '-1,234.56', '1,23,456', '€12,50'];

test('G2-3 端末の小数点が null の間（今の本番）：全部の入口が G2 の前の規則と全組で同じ。今まで invalid だった貼り付けの形は invalid のまま', (t) => {
  for (const s of PASTES_G2_READS) {
    for (const field of FIELDS) {
      const r = actual(field, s, null);
      deepEqual(r, { ok: false, error: 'invalid' }, `${JSON.stringify(s)} ${field}`);
    }
    // 空振りでないこと：端末の小数点が `.` か `,` の時は G2 が読む（値・sM・曖昧）
    const rs = ['.', ','].map((d) => actual('rate', s, d));
    ok(rs.some((r) => r.ok) && rs.every((r) => r.ok || r.error === 'separatorMismatch' || r.error === 'ambiguous'), `${JSON.stringify(s)} ${rs.map(show)}`);
  }
  for (const s of PASTES_NEVER_VALUE) {
    for (const d of DS) for (const field of FIELDS) ok(!actual(field, s, d).ok, `${JSON.stringify(s)} ${field} ${d}`);
  }
  const chars = ['0', '1', '5', '.', ',', ' ', NNBSP, NBSP, "'", RSQUO, '-', '１', '，', 'e'];
  let n = 0;
  const bad = [];
  const nullOptions = (field) => ({ ...FIELD_OPTIONS[field], decimalSeparator: null });
  for (const s of strings(chars, 5)) {
    for (const field of FIELDS) {
      n += 1;
      if (!same(actual(field, s, null), g1Parse(s, nullOptions(field)))) bad.push(`${field} ${JSON.stringify(s)}`);
    }
    // 画面が呼ぶ入口：予算欄・記録の編集（触った・触っていない）・予算の編集（触っていない・触った）
    if (!same(parseBudgetInput(s, null).parsed, g1Parse(s, nullOptions('budget')))) bad.push(`parseBudgetInput ${JSON.stringify(s)}`);
    if (!same(parseEditAmountText(s, null).parsed, g1Parse(s, nullOptions('editUntouched')))) bad.push(`parseEditAmountText ${JSON.stringify(s)}`);
    if (!same(parseEditAmountText(s, null, 2).parsed, g1Parse(s, nullOptions('amt2')))) bad.push(`parseEditAmountText(2) ${JSON.stringify(s)}`);
    if (!same(parseEditBudgetText(s, s, null).parsed, g1Parse(s, nullOptions('editUntouched')))) bad.push(`parseEditBudgetText(同じ) ${JSON.stringify(s)}`);
    if (!same(parseEditBudgetText(s, 'x', null).parsed, g1Parse(s, nullOptions('budget')))) bad.push(`parseEditBudgetText(触った) ${JSON.stringify(s)}`);
    // 打つ時の守り：1文字増えた時の受け入れ（G2 の前の規則で作った期待値と同じ）
    if (s !== '') {
      const prev = s.slice(0, -1);
      for (const m of [0, 2]) {
        const opts = { decimalSeparator: null, maxFractionDigits: m };
        const tooMany = (x) => {
          const r = g1Parse(x, { kind: 'amount', ...opts });
          return !r.ok && r.error === 'tooManyDecimals';
        };
        if (acceptAmountTextChange(prev, s, opts) !== (!tooMany(s) || tooMany(prev))) bad.push(`accept ${JSON.stringify([prev, s, m])}`);
      }
    }
  }
  t.diagnostic(`端末の小数点 null：${n} 組（欄 6種）・全入口・違い ${bad.length}`);
  deepEqual(bad.slice(0, 5), []);
  ok(n > 3000000, String(n));
});

// ─── G2-4 G1 の範囲は G2 で変わらない（readings を含む） ───────────────────────

test('G2-4 区切りが `.` `,` の1個以下の半角の入力は、端末の小数点が `.` でも null でも結果（readings を含む）が同じ。G2 の形に readings は付かない', () => {
  let n = 0;
  for (const s of strings(['0', '1', '5', '9', '.', ',', ' '], 7)) {
    if (!isG1Domain(s)) continue;
    for (const field of FIELDS) {
      const a = parseNumberInput(s, { ...FIELD_OPTIONS[field], decimalSeparator: '.' });
      const b = parseNumberInput(s, { ...FIELD_OPTIONS[field], decimalSeparator: null });
      n += 1;
      if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${JSON.stringify(s)} ${field}`);
    }
  }
  ok(n > 100000, String(n));
  // G2 の形（区切り2個以上・空白・アポストロフィ）に readings は付かない（桁区切りの形の曖昧・tM だけに付く）
  for (const s of ['1,234.56', '1,234.567', '1 234', "1'234", '1,234,567', '1.234,56']) {
    for (const d of DS) equal(parseNumberInput(s, { ...FIELD_OPTIONS.amt2, decimalSeparator: d }).readings, undefined, `${s} ${d}`);
  }
  // 全角の `１，９８０` は半角にして G1：桁区切りの形の曖昧に readings が付く（直し方の文）
  deepEqual(parseNumberInput('１，９８０', { ...FIELD_OPTIONS.amt0, decimalSeparator: '.' }).readings, { integer: '1980', decimal: null });
  deepEqual(parseNumberInput('１，９８０', { ...FIELD_OPTIONS.rate, decimalSeparator: '.' }).readings, { integer: '1980', decimal: '1.98' });
});

// ─── G2-5 打つ時の守り ─────────────────────────────────────────────────────

test('G2-5 打つ時の守り：G2 の書式でも、桁を超える1文字は受け付けない・貼り付けは入れて理由を出す・消して直せる（端末の小数点が null の間は変わらない）', () => {
  const o2 = { decimalSeparator: '.', maxFractionDigits: 2 };
  const o2de = { decimalSeparator: ',', maxFractionDigits: 2 };
  const o0 = { decimalSeparator: '.', maxFractionDigits: 0 };
  // 1文字ずつ打つ（日本）：`1,234.56` の後の「7」は桁を超える
  equal(acceptAmountTextChange('1,234.5', '1,234.56', o2), true);
  equal(acceptAmountTextChange('1,234.56', '1,234.567', o2), false);
  equal(acceptAmountTextChange('1 234.5', '1 234.56', o2), true);
  equal(acceptAmountTextChange('1 234.56', '1 234.567', o2), false);
  // ドイツ：`1.234,56` の後の「7」
  equal(acceptAmountTextChange('1.234,56', '1.234,567', o2de), false);
  // 0桁の通貨：`1,234,567` は整数・「.」の後の数字は受け付けない
  equal(acceptAmountTextChange('1,234,567', '1,234,567.', o0), true);
  equal(acceptAmountTextChange('1,234,567.', '1,234,567.5', o0), false);
  // 貼り付け（2文字以上の変化）は入れる。端末の小数点と合わない形は、欄の下に理由（separatorMismatch）を出す
  equal(acceptAmountTextChange('', '1.234,56', o2), true);
  deepEqual(actual('amt2', '1.234,56', '.'), { ok: false, error: 'separatorMismatch', decimalSeparator: '.' });
  // 消して直せる：前の文字列が既に桁を超えている時は何でも受け付ける
  equal(acceptAmountTextChange('1,234.567', '1,234.5678', o2), true);
  // maxLength：小数の桁が上限でカーソルが末尾 → 今の長さで止める
  equal(amountInputMaxLength('1,234.56', null, o2), '1,234.56'.length);
  equal(amountInputMaxLength('1,234.5', null, o2), undefined);
  equal(amountInputMaxLength('1,234,567', null, o0), undefined);
  // 端末の小数点が null の間は、G2 の書式でも今までどおり（invalid は桁の判定に入らない＝何でも受け付ける）
  const onull = { decimalSeparator: null, maxFractionDigits: 2 };
  equal(acceptAmountTextChange('1,234.56', '1,234.567', onull), true);
  equal(amountInputMaxLength('1,234.56', null, onull), undefined);
});

// ─── G2-6 エラーの文 ───────────────────────────────────────────────────────

/** `components/number-input-error.tsx` の `numberInputErrorMessage` の `separatorMismatch` の枝と同じ組み立て（G2-6b が同じ形であることを確かめる） */
const messageFor = (decimalSeparator, lang) => translate(DICTIONARIES, lang, 'numberInput.error.separatorMismatch', { decimal: decimalSeparator ?? '.' });

test('G2-6 エラーの文：13言語に `numberInput.error.separatorMismatch` があり、{decimal} に小数点が入る（補間が残らない・英語のまま残さない）', () => {
  const langs = Object.keys(DICTIONARIES);
  equal(langs.length, 13);
  deepEqual(actual('rate', '1.234,56', '.'), { ok: false, error: 'separatorMismatch', decimalSeparator: '.' });
  for (const lang of langs) {
    const raw = DICTIONARIES[lang]['numberInput.error.separatorMismatch'];
    ok(typeof raw === 'string' && raw.includes('{decimal}'), `${lang}: {decimal} が無い`);
    for (const decimal of ['.', ',']) {
      const text = messageFor(decimal, lang);
      ok(text.includes(decimal) && !text.includes('{') && !text.includes('}'), `${lang} ${decimal}: ${text}`);
      equal(text.trim(), text, `${lang}: 前後に空白`);
      ok(text.length > 10, `${lang}: 短すぎる ${text}`);
      if (lang !== 'en') ok(text !== messageFor(decimal, 'en'), `${lang}: 訳が英語のまま`);
    }
  }
  equal(messageFor('.', 'ja'), 'この欄では小数点を「.」として読みます。桁区切りを入れずに入力してください');
  equal(messageFor(',', 'en'), 'This field reads “,” as the decimal point. Enter the number without thousands separators.');
});

test('G2-6b 静的：number-input-error.tsx は separatorMismatch を専用の文にする（decimalSeparator を渡す）・型に足してある', () => {
  const src = readFileSync(join(SRC, 'components', 'number-input-error.tsx'), 'utf8');
  ok(/case 'separatorMismatch':/.test(src));
  ok(/t\('numberInput\.error\.separatorMismatch', \{ decimal: result\.decimalSeparator \?\? '\.' \}\)/.test(src));
  const dec = readFileSync(join(SRC, 'utils', 'decimal-input.ts'), 'utf8');
  ok(/\|\s*'separatorMismatch';/.test(dec));
  ok(/decimalSeparator\?: DecimalSeparator;/.test(dec));
});

// ─── G2-7 配線：公開フラグ → 端末の小数点 → G2 ───────────────────────────────

let caseNo = 0;
async function loadNative({ show = false, dev = false, locales }) {
  globalThis.__g2Flags = { show, dev };
  globalThis.__g2GetLocales = () => locales;
  return import(`../i18n/device-number-format.native.ts?g2case=${caseNo++}`);
}
const DE = [{ decimalSeparator: ',', digitGroupingSeparator: '.', regionCode: 'DE', languageTag: 'de-DE' }];
const JP = [{ decimalSeparator: '.', digitGroupingSeparator: ',', regionCode: 'JP', languageTag: 'ja-JP' }];
const FR = [{ decimalSeparator: ',', digitGroupingSeparator: NNBSP, regionCode: 'FR', languageTag: 'fr-FR' }];

test('G2-7 配線：公開フラグが偽なら端末の小数点は null ＝ G2 の貼り付けは invalid のまま（どの地域の端末でも）。真の時だけ G2 が読む', async () => {
  // フラグが偽（今の本番）：端末が「,」でも null
  for (const locales of [DE, JP, FR]) {
    const { deviceDecimalSeparator } = await loadNative({ show: false, dev: false, locales });
    const d = deviceDecimalSeparator();
    equal(d, null);
    for (const s of PASTES_G2_READS) {
      for (const field of FIELDS) deepEqual(actual(field, s, d), { ok: false, error: 'invalid' }, `偽 ${JSON.stringify(s)} ${field}`);
    }
  }
  // 真（`SHOW_MULTILINGUAL_UI`・開発の Build のどちらでも）：端末の小数点で G2 を読む
  for (const flags of [{ show: true, dev: false }, { show: false, dev: true }]) {
    const jp = (await loadNative({ ...flags, locales: JP })).deviceDecimalSeparator();
    const de = (await loadNative({ ...flags, locales: DE })).deviceDecimalSeparator();
    const fr = (await loadNative({ ...flags, locales: FR })).deviceDecimalSeparator();
    deepEqual([jp, de, fr], ['.', ',', ',']);
    deepEqual(actual('rate', '1,234.56', jp), { ok: true, value: 1234.56 });
    deepEqual(actual('rate', '1.234,56', jp), { ok: false, error: 'separatorMismatch', decimalSeparator: '.' });
    deepEqual(actual('rate', '1.234,56', de), { ok: true, value: 1234.56 });
    deepEqual(actual('rate', '1,234.56', de), { ok: false, error: 'separatorMismatch', decimalSeparator: ',' });
    deepEqual(actual('rate', `1${NNBSP}234,56`, fr), { ok: true, value: 1234.56 });
    deepEqual(actual('amt2', '１，２３４．５６', jp), { ok: true, value: 1234.56 });
  }
  // 端末の値を読めない（`.` `,` 以外・空）時は null ＝ G2 は出ない（今と同じ）
  for (const locales of [[], [{ decimalSeparator: '٫' }], null]) {
    const { deviceDecimalSeparator } = await loadNative({ show: true, locales });
    equal(deviceDecimalSeparator(), null);
    deepEqual(actual('rate', '1,234.56', deviceDecimalSeparator()), { ok: false, error: 'invalid' });
  }
});

test('G2-7b 静的：G2 の受け入れの条件は端末の小数点の条件と同じ（decimal-input.ts は `decimalSeparator != null` だけを見る・フラグを import しない）', () => {
  const dec = readFileSync(join(SRC, 'utils', 'decimal-input.ts'), 'utf8').replace(/\r\n/g, '\n');
  ok(/const given = options\.decimalSeparator;\s*\n\s*const pasted = given != null;/.test(dec));
  const code = dec.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  ok(!/feature-flags|SHOW_MULTILINGUAL_UI|SHOW_REGIONAL_FORMATS|DEV_MULTILINGUAL_PREVIEW/.test(code), 'フラグを直接見ない');
  ok(!/^\s*import\s/m.test(code), 'decimal-input.ts は値の import を持たない');
  const native = readFileSync(join(SRC, 'i18n', 'device-number-format.native.ts'), 'utf8').replace(/\r\n/g, '\n');
  ok(/const MULTILINGUAL = SHOW_MULTILINGUAL_UI \|\| DEV_MULTILINGUAL_PREVIEW;/.test(native));
  ok(/inputDecimalSeparatorOf\(MULTILINGUAL, MULTILINGUAL \? readLocalesSafely\(\) : \[\]\)/.test(native));
});
