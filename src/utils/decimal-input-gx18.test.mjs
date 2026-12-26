/**
 * GX-18 G1 commit A「金額欄・予算欄では、桁区切りの形の文字列を端末の小数点に関わらず値にしない」（決め D16）の検証
 * （`node --test src/utils/decimal-input-gx18.test.mjs`）。設計書 `design/gx18-locale-formats-design-2026-12.md`
 * §2-3・§2-3-1（D16）・§2-3-2（エラーの文）・§3 の INV-GX18-04・05・11・12・§4-4・§6-1。
 *
 * 1. 設計書の §2-3 の表・§6-1-1 の表を、そのままテストの表にして全部一致（表の値は設計書から機械的に写した）
 * 2. 規則の写し（`modelParse`：設計書 §2-3 の規則をそのまま書いた物）と実装の `parseNumberInput` の全組の一致
 *    （文字の組の総当たり × 端末の小数点 3種 × 欄 6種。`readings` を含めて同じ）
 * 3. INV-GX18-04：同じ文字列を、端末の小数点によって黙って別の数に読まない
 * 4. INV-GX18-11：金額欄・予算欄で、桁区切りの形の文字列がどの端末の小数点でも値にならない
 * 5. INV-GX18-05：今のコード（HEAD `b837fb8` の `parseNumberInput`。下の `headParse` に写した）と比べて、値が別の値に変わる組が 0。
 *    値からエラーに変わる組は全部 D16 の場合（金額欄・予算欄の桁区切りの形）だけ。レート欄と、記録の編集で金額を触っていない時は
 *    HEAD と全部同じ
 * 6. INV-GX18-12：打つ時の守り（`acceptAmountTextChange`・`amountInputMaxLength`）は HEAD と同じ
 *
 * **G2（貼り付けの書式）との境目**：端末の小数点が `null` でない時は、全角・空白・アポストロフィ・区切り2個以上の入力を G2 が読む
 * （`decimal-input-g2.test.mjs`。設計書 §2-4）。この試験の「HEAD・G1 との比較」は、G1 の範囲（`isG1Domain`＝数字と `.` `,` だけで区切りが1個以下）に限る。
 * 範囲の外は、端末の小数点が `null` の間は今までの規則（全部 invalid）・`null` でない時は G2 の規則の写し（`g2Parse`）と比べる
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  acceptAmountTextChange,
  amountInputMaxLength,
  formatNumberForInput,
  parseBudgetInput,
  parseEditAmountText,
  parseEditBudgetText,
  parseNumberInput,
} from './decimal-input.ts';
import { FIELD_OPTIONS, g2Parse, isG1Domain, toHalfWidthModel } from '../../tools/test-helpers/decimal-input-g2-model.mjs';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { DICTIONARIES } = await import('../i18n/dict/index.ts');
const { translate } = await import('../i18n/i18n-core.ts');

// ─── HEAD の写し（比べる物）──────────────────────────────────────────────
// `src/utils/decimal-input.ts` の `parseNumberInput`・`acceptAmountTextChange`・`amountInputMaxLength`
// （HEAD `b837fb8`＝GX-18 G1 commit A の前）を、そのまま JavaScript に写した物。**直さない**（比べる元）。

const GROUP_HEAD = /^[1-9]\d{0,2}$/;
const MAX_SIG = 17;

function headParse(text, options) {
  if (typeof text !== 'string') return { ok: false, error: 'invalid' };
  const s = text.trim();
  if (s === '') return { ok: false, error: 'empty' };
  if (s[0] === '-') return { ok: false, error: /^-[\d.,]+$/.test(s) ? 'negative' : 'invalid' };
  if (!/^[\d.,]+$/.test(s)) return { ok: false, error: 'invalid' };

  const seps = s.replace(/\d/g, '');
  if (seps.length > 1) return { ok: false, error: 'invalid' };

  let intPart = s;
  let fracPart = '';
  if (seps.length === 1) {
    const sep = seps;
    const i = s.indexOf(sep);
    intPart = s.slice(0, i);
    fracPart = s.slice(i + 1);
    if (intPart === '' && fracPart === '') return { ok: false, error: 'invalid' };
    const groupingShape = fracPart.length === 3 && GROUP_HEAD.test(intPart.replace(/^0+/, ''));
    if (groupingShape && sep !== (options.decimalSeparator ?? '.')) return { ok: false, error: 'ambiguous' };
  }

  const significant = `${intPart}${fracPart}`.replace(/^0+/, '').replace(/0+$/, '');
  if (significant.length > MAX_SIG) return { ok: false, error: 'tooPrecise' };
  const maxFrac = options.maxFractionDigits;
  if (maxFrac != null && fracPart.replace(/0+$/, '').length > maxFrac) {
    return { ok: false, error: 'tooManyDecimals', maxFractionDigits: maxFrac };
  }

  const value = Number(`${intPart === '' ? '0' : intPart}${fracPart === '' ? '' : `.${fracPart}`}`);
  if (!Number.isFinite(value)) return { ok: false, error: 'tooPrecise' };
  if (options.kind === 'rate' && !(value > 0)) return { ok: false, error: 'nonPositive' };
  return { ok: true, value };
}

function headAccept(prev, next, options) {
  if (next.length !== prev.length + 1) return true;
  const opts = { kind: 'amount', ...options };
  const tooMany = (s) => {
    const r = headParse(s, opts);
    return !r.ok && r.error === 'tooManyDecimals';
  };
  return !tooMany(next) || tooMany(prev);
}

function headMaxLength(text, selection, options) {
  const start = selection ? Math.min(Math.max(selection.start, 0), text.length) : text.length;
  const end = selection ? Math.min(Math.max(selection.end, 0), text.length) : text.length;
  if (start !== end) return undefined;
  const next = `${text.slice(0, start)}1${text.slice(start)}`;
  return headAccept(text, next, options) ? undefined : text.length;
}

// ─── 欄の定義 ────────────────────────────────────────────────────────────

const DS = ['.', ',', null]; // 端末の小数点（null＝不明＝「.」とみなす）
/** 欄。amt の数字は通貨の桁 `m`（USD 等＝2・JPY/KRW/TWD＝0・3桁の通貨＝3） */
const FIELDS = ['rate', 'budget', 'editUntouched', 'amt2', 'amt0', 'amt3'];
const MONEY_FIELDS = ['budget', 'amt2', 'amt0', 'amt3']; // D16 の対象（金額欄・予算欄）
const M = { amt2: 2, amt0: 0, amt3: 3 };

/** 実装：画面と同じ入口で読む（予算欄は `parseBudgetInput`・記録の編集は `parseEditAmountText`） */
function actualParse(field, text, d) {
  switch (field) {
    case 'rate':
      return parseNumberInput(text, { kind: 'rate', decimalSeparator: d });
    case 'budget':
      return parseBudgetInput(text, d).parsed;
    case 'editUntouched': // 触っていない時は桁を渡さない
      return parseEditAmountText(text, d).parsed;
    default:
      return parseNumberInput(text, { kind: 'amount', decimalSeparator: d, maxFractionDigits: M[field] });
  }
}

/** HEAD：予算欄は HEAD の呼び出しのとおり `groupingShape` なし・桁なし */
function headField(field, text, d) {
  return headParse(text, {
    kind: field === 'rate' ? 'rate' : 'amount',
    decimalSeparator: d,
    maxFractionDigits: M[field],
  });
}

// ─── 規則の写し（設計書 §2-3・§2-3-2。実装とは別に、規則をそのまま書いた物）──────────

/** 桁区切りの形：区切り（`.` か `,`）がちょうど1つで、前が先頭の0を除いて1〜999・後がちょうど3桁 */
function isGroupingShapeSingle(s) {
  const m = /^(\d*)([.,])(\d*)$/.exec(s.trim());
  return m != null && m[3].length === 3 && /^[1-9]\d{0,2}$/.test(m[1].replace(/^0+/, ''));
}

/** 勧める小数の読みは、同じ欄で値になる時だけ（桁を超える読み・D16 で弾かれる桁区切りの形の読み〈小数が末尾の0を除いて3桁〉は null） */
function modelReadings(text, D, m, rejectsGrouping) {
  const mt = /^(\d*)([.,])(\d*)$/.exec(text.trim());
  const head = mt[1].replace(/^0+/, '');
  const integer = (head + mt[3]).replace(/^0+/, '') || '0';
  const frac = mt[3].replace(/0+$/, '');
  const valid = !(m != null && frac.length > m) && !(rejectsGrouping && frac.length === 3);
  return { integer, decimal: valid ? `${head}${frac ? D + frac : ''}` : null };
}

function modelParse(field, text, d) {
  const kind = field === 'rate' ? 'rate' : 'amount';
  const m = M[field];
  const D = d ?? '.';
  // 規則2を当てる欄：金額欄（桁を渡す）と予算欄。レート欄・記録の編集で金額を触っていない時は当てない
  const rejectsGrouping = field === 'budget' || m != null;
  const s = text.trim();
  if (s === '') return { ok: false, error: 'empty' };
  if (s[0] === '-') return { ok: false, error: /^-[\d.,]+$/.test(s) ? 'negative' : 'invalid' };
  if (!/^[\d.,]+$/.test(s)) return { ok: false, error: 'invalid' };
  const seps = s.replace(/\d/g, '');
  if (seps.length > 1) return { ok: false, error: 'invalid' };
  let intPart = s;
  let fracPart = '';
  if (seps.length === 1) {
    const i = s.indexOf(seps);
    intPart = s.slice(0, i);
    fracPart = s.slice(i + 1);
    if (intPart === '' && fracPart === '') return { ok: false, error: 'invalid' };
    if (isGroupingShapeSingle(s)) {
      const readings = modelReadings(s, D, m, rejectsGrouping);
      // 規則1：区切り ≠ 端末の小数点 → 曖昧（どの欄でも）
      if (seps !== D) return { ok: false, error: 'ambiguous', readings };
      // 規則2：金額欄・予算欄（D16）
      if (rejectsGrouping) {
        if (m != null && fracPart.replace(/0+$/, '').length > m) {
          return { ok: false, error: 'tooManyDecimals', maxFractionDigits: m, readings };
        }
        return { ok: false, error: 'ambiguous', readings };
      }
      // 規則3：小数として読む（今のまま。その後の検査へ）
    }
  }
  const significant = `${intPart}${fracPart}`.replace(/^0+/, '').replace(/0+$/, '');
  if (significant.length > MAX_SIG) return { ok: false, error: 'tooPrecise' };
  if (m != null && fracPart.replace(/0+$/, '').length > m) {
    return { ok: false, error: 'tooManyDecimals', maxFractionDigits: m };
  }
  const value = Number(`${intPart === '' ? '0' : intPart}${fracPart === '' ? '' : `.${fracPart}`}`);
  if (!Number.isFinite(value)) return { ok: false, error: 'tooPrecise' };
  if (kind === 'rate' && !(value > 0)) return { ok: false, error: 'nonPositive' };
  return { ok: true, value };
}

/**
 * 規則の写し：端末の小数点が `null` でない時は、全角を半角にした後（G2 の手順1）が G1 の範囲（`isG1Domain`）なら §2-3 の写し（`modelParse`。
 * `readings` を含む）・その外なら G2（設計書 §2-4 の写し・`readings` なし）。端末の小数点が `null` の時は §2-3 の写し
 */
function expectedParse(field, text, d) {
  if (d == null) return modelParse(field, text, d);
  const half = toHalfWidthModel(text);
  if (isG1Domain(half)) return modelParse(field, half, d);
  return g2Parse(text, { ...FIELD_OPTIONS[field], decimalSeparator: d });
}

// ─── 比べる道具 ──────────────────────────────────────────────────────────

const identical = (a, b) =>
  a.ok === b.ok &&
  (a.ok
    ? Object.is(a.value, b.value)
    : a.error === b.error &&
      a.maxFractionDigits === b.maxFractionDigits &&
      JSON.stringify(a.readings) === JSON.stringify(b.readings));
/** HEAD との比較用：`readings`（新しく付く）を除いた、値・エラーの種類・桁 */
const sameAsHead = (a, h) =>
  a.ok === h.ok && (a.ok ? Object.is(a.value, h.value) : a.error === h.error && a.maxFractionDigits === h.maxFractionDigits);
const show = (r) => (r.ok ? String(r.value) : r.error);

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

// ─── 1. 設計書の表（そのまま）────────────────────────────────────────────

/** 設計書 §2-3 の表。列は レート欄・予算欄・2桁の通貨の金額欄（m=2）・0桁の通貨の金額欄（m=0）・記録の編集で金額を触っていない時。
 *  `amb`＝曖昧・`tM`＝tooManyDecimals・数字＝その値（表の「今は…」の注は写していない） */
const TABLE_2_3 = [
  ['1,234', ['.', null], ['amb', 'amb', 'amb', 'amb', 'amb']],
  ['1,234', [','], ['1.234', 'amb', 'tM', 'tM', '1.234']],
  ['1.234', ['.', null], ['1.234', 'amb', 'tM', 'tM', '1.234']],
  ['1.234', [','], ['amb', 'amb', 'amb', 'amb', 'amb']],
  ['15.000', ['.', null], ['15', 'amb', 'amb', 'amb', '15']],
  ['15.000', [','], ['amb', 'amb', 'amb', 'amb', 'amb']],
  ['15,000', ['.', null], ['amb', 'amb', 'amb', 'amb', 'amb']],
  ['15,000', [','], ['15', 'amb', 'amb', 'amb', '15']],
  ['1.500', ['.', null], ['1.5', 'amb', 'amb', 'tM', '1.5']],
  ['1.230', ['.', null], ['1.23', 'amb', 'amb', 'tM', '1.23']],
  ['12.340', ['.', null], ['12.34', 'amb', 'amb', 'tM', '12.34']],
  ['4,825', ['.', null], ['amb', 'amb', 'amb', 'amb', 'amb']],
  ['4,825', [','], ['4.825', 'amb', 'tM', 'tM', '4.825']],
  ['0,007', ['.', ',', null], ['0.007', '0.007', 'tM', 'tM', '0.007']],
  ['17.250', ['.', null], ['17.25', 'amb', 'amb', 'tM', '17.25']],
  ['17.250', [','], ['amb', 'amb', 'amb', 'amb', 'amb']],
  ['1,450', ['.', null], ['amb', 'amb', 'amb', 'amb', 'amb']],
  ['1,450', [','], ['1.45', 'amb', 'amb', 'tM', '1.45']],
  ['60,000', ['.', null], ['amb', 'amb', 'amb', 'amb', 'amb']],
  ['60,000', [','], ['60', 'amb', 'amb', 'amb', '60']],
  ['1,980', [','], ['1.98', 'amb', 'amb', 'tM', '1.98']],
  ['01,980', [','], ['1.98', 'amb', 'amb', 'tM', '1.98']],
  ['12,345', [','], ['12.345', 'amb', 'tM', 'tM', '12.345']],
  ['12.345', ['.', null], ['12.345', 'amb', 'tM', 'tM', '12.345']],
  ['12,50', ['.', ',', null], ['12.5', '12.5', '12.5', 'tM', '12.5']],
  ['12.5', ['.', ',', null], ['12.5', '12.5', '12.5', 'tM', '12.5']],
  ['1234,567', ['.', ',', null], ['1234.567', '1234.567', 'tM', 'tM', '1234.567']],
  ['0,500', ['.', ',', null], ['0.5', '0.5', '0.5', 'tM', '0.5']],
  ['1000,5', ['.', ',', null], ['1000.5', '1000.5', '1000.5', 'tM', '1000.5']],
  ['1980', ['.', ',', null], ['1980', '1980', '1980', '1980', '1980']],
];
const TABLE_2_3_FIELDS = ['rate', 'budget', 'amt2', 'amt0', 'editUntouched'];
const expectedOf = (cell) => (cell === 'amb' ? 'ambiguous' : cell === 'tM' ? 'tooManyDecimals' : cell);

test('設計書 §2-3 の表：全部の升（欄 5種 × 端末の小数点）が表のとおり', () => {
  let cells = 0;
  for (const [input, ds, row] of TABLE_2_3) {
    for (const d of ds) {
      TABLE_2_3_FIELDS.forEach((field, i) => {
        const r = actualParse(field, input, d);
        equal(show(r), expectedOf(row[i]), `§2-3 ${JSON.stringify(input)} D=${d} ${field}`);
        cells += 1;
      });
    }
  }
  equal(cells, 280); // 設計書の本文の表と同じ升の数（行ごとに端末の小数点を展開）
});

/** 設計書 §6-1-1 の表。列は `4,825`(rate)・`4.825`(rate)・`17.250`(rate)・`15.000`(m=0)・`1.500`(m=2)・`12.340`(m=2)・`12,50`(m=2)・`12.50`(m=2)・`1980`(m=0)・`60,000`(予算)・`1000,5`(予算) */
const TABLE_6_1_1_COLS = [
  ['4,825', 'rate'],
  ['4.825', 'rate'],
  ['17.250', 'rate'],
  ['15.000', 'amt0'],
  ['1.500', 'amt2'],
  ['12.340', 'amt2'],
  ['12,50', 'amt2'],
  ['12.50', 'amt2'],
  ['1980', 'amt0'],
  ['60,000', 'budget'],
  ['1000,5', 'budget'],
];
const TABLE_6_1_1 = [
  // ja-JP・en-US・en-GB・th-TH・ko-KR・zh-CN・zh-TW・de-CH・en-IN
  ['.', ['amb', '4.825', '17.25', 'amb', 'amb', 'amb', '12.5', '12.5', '1980', 'amb', '1000.5']],
  // de-DE・fr-FR・es-ES・it-IT・pt-BR・id-ID・vi-VN・fr-CH
  [',', ['4.825', 'amb', 'amb', 'amb', 'amb', 'amb', '12.5', '12.5', '1980', 'amb', '1000.5']],
  // 読めない（Web・module なし・フラグが無効の本番の全員）
  [null, ['amb', '4.825', '17.25', 'amb', 'amb', 'amb', '12.5', '12.5', '1980', 'amb', '1000.5']],
];

test('設計書 §6-1-1 の表：地域の見本 × 入力（端末の小数点 3種）が表のとおり', () => {
  let cells = 0;
  for (const [d, row] of TABLE_6_1_1) {
    TABLE_6_1_1_COLS.forEach(([input, field], i) => {
      equal(show(actualParse(field, input, d)), expectedOf(row[i]), `§6-1-1 D=${d} ${input} ${field}`);
      cells += 1;
    });
  }
  equal(cells, 33);
});

test('HEAD の写しが今のコードどおりであること（表の「今は」の値。B1 の再現を含む）', () => {
  // 0桁の通貨の金額欄に `15.000` → 今は 15（B1）。予算欄の `60.000` → 60
  equal(show(headField('amt0', '15.000', '.')), '15');
  equal(show(headField('amt0', '15.000', null)), '15');
  equal(show(headField('amt2', '12.340', '.')), '12.34');
  equal(show(headField('amt2', '1.500', null)), '1.5');
  equal(show(headField('budget', '60.000', null)), '60');
  equal(show(headField('budget', '1,234', ',')), '1.234');
  equal(show(headField('amt0', '1,980', ',')), 'tooManyDecimals');
  equal(show(headField('amt0', '60,000', ',')), '60');
  equal(show(headField('rate', '4,825', ',')), '4.825');
  equal(show(headField('rate', '4,825', null)), 'ambiguous');
});

// ─── D16 の名前つきの確認（発注書の指定）────────────────────────────────

test('D16：円の予算の `1000,5` は今までどおり 1000.5。予算欄の桁区切りの形は端末に関わらずエラー', () => {
  for (const d of DS) {
    deepEqual(parseBudgetInput('1000,5', d).parsed, { ok: true, value: 1000.5 });
    equal(parseBudgetInput('1000,5', d).ok, true);
    equal(parseBudgetInput('1000,5', d).value, 1000.5);
    for (const s of ['60,000', '60.000', '1,980', '1.500', '1.234', '150,000', '01,980']) {
      const r = parseBudgetInput(s, d);
      equal(r.ok, false, `${s} D=${d}`);
      equal(r.value, 0);
      equal(r.parsed.error, 'ambiguous', `${s} D=${d}`);
    }
    // 予算の他の形は今までどおり
    for (const [s, v] of [['60000', 60000], ['60000.5', 60000.5], ['0,5', 0.5], ['1234,56', 1234.56], ['1980', 1980]]) {
      deepEqual(parseBudgetInput(s, d).parsed, { ok: true, value: v }, `${s} D=${d}`);
    }
    deepEqual([parseBudgetInput('', d).ok, parseBudgetInput('', d).value], [true, 0]); // 空欄は今までどおり 0
  }
});

test('D16：0桁の通貨の金額欄で `15.000`・`1,980`・`60,000` はエラー（どの端末でも）。整数は今までどおり', () => {
  for (const d of DS) {
    for (const s of ['15.000', '1,980', '60,000', '25.000', '15,000', '1.980', '150.000', '999,999']) {
      const r = parseNumberInput(s, { kind: 'amount', decimalSeparator: d, maxFractionDigits: 0 });
      equal(r.ok, false, `${s} D=${d}`);
      ok(r.error === 'ambiguous' || r.error === 'tooManyDecimals', `${s} D=${d} ${r.error}`);
    }
    for (const [s, v] of [['1980', 1980], ['15000', 15000], ['60000', 60000], ['1200.', 1200], ['1200.0', 1200]]) {
      deepEqual(parseNumberInput(s, { kind: 'amount', decimalSeparator: d, maxFractionDigits: 0 }), { ok: true, value: v }, s);
    }
  }
});

test('D16：2桁の通貨の金額欄で `12.34`・`12.3`・`1234.56` は今までどおり。`15.000`・`12.340`・`1.500` はエラー', () => {
  for (const d of DS) {
    const opts = { kind: 'amount', decimalSeparator: d, maxFractionDigits: 2 };
    for (const [s, v] of [['12.34', 12.34], ['12.3', 12.3], ['1234.56', 1234.56], ['12,34', 12.34], ['12,5', 12.5], ['1234,56', 1234.56], ['0.5', 0.5], ['12.', 12], ['12.3400', 12.34]]) {
      deepEqual(parseNumberInput(s, opts), { ok: true, value: v }, `${s} D=${d}`);
    }
    for (const s of ['15.000', '12.340', '1.500', '1,500', '1.230']) {
      const r = parseNumberInput(s, opts);
      equal(r.ok, false, `${s} D=${d}`);
      equal(r.error, 'ambiguous', `${s} D=${d}`);
    }
  }
});

test('レート欄と、記録の編集で金額を触っていない時は D16 の対象外（桁区切りの形も今までどおり端末の小数点で読む）', () => {
  deepEqual(parseNumberInput('4,825', { kind: 'rate', decimalSeparator: ',' }), { ok: true, value: 4.825 });
  deepEqual(parseNumberInput('4.825', { kind: 'rate', decimalSeparator: null }), { ok: true, value: 4.825 });
  deepEqual(parseNumberInput('17.250', { kind: 'rate', decimalSeparator: '.' }), { ok: true, value: 17.25 });
  deepEqual(parseEditAmountText('12.345', null).parsed, { ok: true, value: 12.345 }); // 保存済みの値を入れ直さずに他の欄だけ直せる
  deepEqual(parseEditAmountText('1.500', '.').parsed, { ok: true, value: 1.5 });
  // 触った時（桁を渡す）は金額欄の規則
  equal(parseEditAmountText('12.345', null, 2).parsed.error, 'tooManyDecimals');
  equal(parseEditAmountText('12.340', null, 2).parsed.error, 'ambiguous');
  equal(parseEditAmountText('12.340', null, 2).text, '');
});

// ─── readings（§2-3-2）──────────────────────────────────────────────────

test('readings：桁区切りの形の曖昧・tooManyDecimals だけに付く。integer・decimal の例', () => {
  const amt = (s, m, d = null) => parseNumberInput(s, { kind: 'amount', decimalSeparator: d, maxFractionDigits: m });
  deepEqual(amt('01,980', 0).readings, { integer: '1980', decimal: null }); // `01,980` → 1980
  deepEqual(amt('1,980', 0).readings, { integer: '1980', decimal: null }); // 0桁の通貨：小数にはならない
  deepEqual(amt('12.340', 2).readings, { integer: '12340', decimal: '12.34' });
  deepEqual(amt('15.000', 0).readings, { integer: '15000', decimal: '15' }); // KRW：「15000」か「15」
  deepEqual(amt('15.000', 2).readings, { integer: '15000', decimal: '15' });
  deepEqual(amt('1.500', 2, ',').readings, { integer: '1500', decimal: '1,5' }); // 端末の小数点で書く
  deepEqual(amt('1,500', 2, ',').readings, { integer: '1500', decimal: '1,5' });
  deepEqual(parseNumberInput('4,825', { kind: 'rate', decimalSeparator: null }).readings, { integer: '4825', decimal: '4.825' });
  deepEqual(parseNumberInput('4.825', { kind: 'rate', decimalSeparator: ',' }).readings, { integer: '4825', decimal: '4,825' });
  equal(parseNumberInput('0,500', { kind: 'amount', decimalSeparator: null, maxFractionDigits: 2 }).readings, undefined); // 桁区切りの形でない
  // 桁区切りの形の tooManyDecimals（規則2）：decimal は null（桁を超えるので）
  const tm = amt('1.234', 2);
  equal(tm.error, 'tooManyDecimals');
  deepEqual(tm.readings, { integer: '1234', decimal: null });
  deepEqual(amt('12,345', 2, ',').readings, { integer: '12345', decimal: null });
  // 桁区切りの形でない時は付かない
  for (const r of [amt('12.345678', 2), amt('1200.5', 0), amt('abc', 2), amt('1,2,3', 2), amt('-1,980', 0), amt('', 0)]) {
    equal(r.ok, false);
    equal(r.readings, undefined);
  }
  // 値になる時は付かない
  equal(amt('12.34', 2).readings, undefined);
  equal(parseNumberInput('4,825', { kind: 'rate', decimalSeparator: ',' }).readings, undefined);
});

// ─── エラーの文（§2-3-2）──────────────────────────────────────────────────

/** `components/number-input-error.tsx` の `numberInputErrorMessage` と同じ組み立て（下の静的テストが同じ形であることを確かめる） */
function messageFor(result, lang, integerOnly = false) {
  const t = (key, params) => translate(DICTIONARIES, lang, key, params);
  if (result.ok) return null;
  const readings = result.readings;
  switch (result.error) {
    case 'ambiguous':
      if (readings == null) return t('numberInput.error.invalid');
      return readings.decimal == null || integerOnly
        ? t('numberInput.error.ambiguousInteger', { integer: readings.integer })
        : t('numberInput.error.ambiguous', { integer: readings.integer, decimal: readings.decimal });
    case 'tooManyDecimals': {
      const message =
        (result.maxFractionDigits ?? 0) === 0
          ? t('numberInput.error.noDecimals')
          : t('numberInput.error.tooManyDecimals', { digits: result.maxFractionDigits ?? 0 });
      return readings == null ? message : `${message}\n${t('numberInput.error.groupingHint', { integer: readings.integer })}`;
    }
    default:
      return null;
  }
}

test('エラーの文（ja・設計書 §2-3-2 の例）：読める2通りを出して直し方が分かる', () => {
  const usd = (s, d = null) => parseNumberInput(s, { kind: 'amount', decimalSeparator: d, maxFractionDigits: 2 });
  const krw = (s) => parseNumberInput(s, { kind: 'amount', decimalSeparator: null, maxFractionDigits: 0 });
  equal(messageFor(usd('12.340'), 'ja'), '「12340」か「12.34」のどちらかの形で入力してください（桁区切りは入れません）');
  equal(
    messageFor(parseNumberInput('4,825', { kind: 'rate', decimalSeparator: null }), 'ja'),
    '「4825」か「4.825」のどちらかの形で入力してください（桁区切りは入れません）',
  );
  equal(messageFor(krw('15.000'), 'ja'), '「15000」か「15」のどちらかの形で入力してください（桁区切りは入れません）');
  equal(messageFor(krw('1,980'), 'ja'), '桁区切りを入れずに「1980」のように入力してください');
  equal(
    messageFor(usd('1.234'), 'ja'),
    'この通貨は小数点以下2桁までです\n1234 のつもりなら、桁区切りを入れずに入力してください',
  );
  equal(
    messageFor(krw('1.234'), 'ja'),
    'この通貨は小数点以下を入力できません\n1234 のつもりなら、桁区切りを入れずに入力してください',
  );
  // 桁区切りの形でない tooManyDecimals は今までの文のまま
  equal(messageFor(usd('12.3456'), 'ja'), 'この通貨は小数点以下2桁までです');
  // 今の文（ambiguousExample の「末尾に0を足す」例）は出さない
  for (const lang of Object.keys(DICTIONARIES)) {
    const text = messageFor(usd('12.340'), lang);
    ok(text.includes('12340') && text.includes('12.34'), `${lang}: ${text}`);
    ok(!text.includes('{'), `${lang}: 補間されていない ${text}`);
    const hint = messageFor(usd('1.234'), lang);
    ok(hint.includes('1234'), `${lang}: ${hint}`);
    ok(messageFor(krw('1,980'), lang).includes('1980'), lang);
  }
});

test('静的：number-input-error.tsx は readings で文を選び、整数だけの欄（integerOnly）では小数の読みを勧めない（ambiguousExample を使わない）', () => {
  const src = readFileSync(join(import.meta.dirname, '..', 'components', 'number-input-error.tsx'), 'utf8');
  ok(!/ambiguousExample/.test(src));
  ok(/export function numberInputErrorMessage\(\s*result: NumberInputResult,\s*t: TypedTranslator,\s*[^)]*integerOnly = false,\s*\): string \| null/.test(src));
  ok(/readings\.decimal == null \|\| integerOnly/.test(src));
  ok(/numberInputErrorMessage\(result, t, integerOnly\)/.test(src));
  ok(/numberInput\.error\.ambiguous', \{ integer: readings\.integer, decimal: readings\.decimal \}/.test(src));
  ok(/numberInput\.error\.ambiguousInteger', \{ integer: readings\.integer \}/.test(src));
  ok(/numberInput\.error\.groupingHint', \{ integer: readings\.integer \}/.test(src));
  const edit = readFileSync(join(import.meta.dirname, '..', 'app', '(tabs)', '(records)', 'history', 'item-edit.tsx'), 'utf8');
  ok(/numberInputErrorMessage\(\s*editAmount\.parsed,\s*t,\s*amountKeyboard\([\s\S]*?\)\.keyboardType === 'number-pad',?\s*\)/.test(edit));
  const dec = readFileSync(join(import.meta.dirname, 'decimal-input.ts'), 'utf8');
  ok(!/ambiguousExample/.test(dec));
  ok(!/^\s*import\s/m.test(dec), 'decimal-input.ts は値の import を持たない');
});

// ─── 全組の検査（INV-GX18-04・05・11・12 と、規則の写しとの一致）──────────────

const SET_A = { chars: ['0', '1', '5', '.', ','], maxLen: 7 }; // 桁区切りの形（長さ5〜7）を含む
const SET_B = { chars: ['0', '1', '5', '.', ',', ' '], maxLen: 6 }; // 空白（前後の空白は無視・間は不正）
// 空白の種類・符号・全角・アポストロフィ（G2 の前なので全部 invalid／trim される物）
const SET_C = { chars: ['0', '9', '.', ',', ' ', ' ', ' ', '’', '-', '１', '，'], maxLen: 5 };

test('全組：規則の写し・INV-GX18-04・05・11・12（文字の組の総当たり × 端末の小数点 3種 × 欄 6種）', (t) => {
  const st = {
    strings: 0,
    parses: 0,
    modelDiff: 0, // 規則の写しと実装が違う組
    inv04: 0, // 端末の小数点で値が別になる文字列×欄
    inv11: 0, // 金額欄・予算欄で桁区切りの形が値になる組
    inv05ValueChanged: 0, // HEAD が値を返し、別の値になる組
    inv05ValueToError: 0, // HEAD が値を返し、エラーになる組
    inv05ValueToErrorOutsideD16: 0, // うち D16 の場合以外
    inv05ErrorToValue: 0, // HEAD がエラーで、値になる組
    inv05ErrorKindChanged: 0, // HEAD がエラーで、エラーの種類が変わる組
    rateOrUntouchedDiff: 0, // レート欄・記録の編集で触っていない時が HEAD と違う組
    typingSetDiff: 0, // INV-12：金額欄の tooManyDecimals の文字列の集合が HEAD と違う組
    editTouchedDiff: 0, // 記録の編集で金額を触った時（桁を渡す）が金額欄と違う組
    g2Parses: 0, // G2 の規則の写しと比べた組（端末の小数点が null でなく、G1 の範囲の外）
  };
  const examples = {};
  const note = (k, v) => {
    (examples[k] ??= []).length < 5 && examples[k].push(v);
  };
  const seen = new Set();
  for (const set of [SET_A, SET_B, SET_C]) {
    for (const s of strings(set.chars, set.maxLen)) {
      if (seen.has(s)) continue;
      seen.add(s);
      st.strings += 1;
      const gshape = isGroupingShapeSingle(s);
      const g1Range = isG1Domain(s);
      for (const field of FIELDS) {
        const values = new Set();
        for (const d of DS) {
          const a = actualParse(field, s, d);
          const md = expectedParse(field, s, d);
          const h = headField(field, s, d);
          st.parses += 3;
          // G1 の範囲の外で端末の小数点が null でない時は G2 が読む：HEAD・G1 との比較（下の INV-05・レート欄・打つ時の守り）の対象外
          const g2Range = d != null && !g1Range;
          if (g2Range) st.g2Parses += 1;
          // 規則の写しとの一致（readings を含む）
          if (!identical(a, md)) {
            st.modelDiff += 1;
            note('model', `${JSON.stringify(s)} ${field} D=${d} actual=${show(a)} model=${show(md)}`);
          }
          // INV-04
          if (a.ok) values.add(a.value);
          // INV-11
          if (a.ok && gshape && MONEY_FIELDS.includes(field)) {
            st.inv11 += 1;
            note('inv11', `${JSON.stringify(s)} ${field} D=${d}`);
          }
          // INV-05（端末の小数点が「.」・不明＝フラグが無効の本番の全員）
          if (d !== ',' && !g2Range) {
            if (h.ok && a.ok && !Object.is(h.value, a.value)) {
              st.inv05ValueChanged += 1;
              note('inv05ValueChanged', `${JSON.stringify(s)} ${field} D=${d}`);
            } else if (h.ok && !a.ok) {
              st.inv05ValueToError += 1;
              if (!(a.error === 'ambiguous' && gshape && MONEY_FIELDS.includes(field))) {
                st.inv05ValueToErrorOutsideD16 += 1;
                note('inv05ValueToErrorOutsideD16', `${JSON.stringify(s)} ${field} D=${d} ${a.error}`);
              }
            } else if (!h.ok && a.ok) {
              st.inv05ErrorToValue += 1;
              note('inv05ErrorToValue', `${JSON.stringify(s)} ${field} D=${d}`);
            } else if (!h.ok && !a.ok && !sameAsHead(a, h)) {
              st.inv05ErrorKindChanged += 1;
              note('inv05ErrorKindChanged', `${JSON.stringify(s)} ${field} D=${d} ${h.error}->${a.error}`);
            }
          }
          // レート欄・記録の編集で触っていない時：HEAD と結果（値とエラーの種類・桁）が全部同じ（端末の小数点 3種とも）
          if ((field === 'rate' || field === 'editUntouched') && !g2Range && !sameAsHead(a, h)) {
            st.rateOrUntouchedDiff += 1;
            note('rateOrUntouched', `${JSON.stringify(s)} ${field} D=${d} ${show(h)}->${show(a)}`);
          }
          // INV-12：金額欄で tooManyDecimals になる文字列の集合が HEAD と同じ
          if (M[field] != null && !g2Range) {
            const tm = (r) => !r.ok && r.error === 'tooManyDecimals';
            if (tm(a) !== tm(h)) {
              st.typingSetDiff += 1;
              note('typingSet', `${JSON.stringify(s)} ${field} D=${d}`);
            }
          }
          // 記録の編集で金額を触った時（桁を渡す）は金額欄と同じ
          if (field === 'amt2') {
            const e = parseEditAmountText(s, d, 2).parsed;
            st.parses += 1;
            if (!identical(a, e)) {
              st.editTouchedDiff += 1;
              note('editTouched', `${JSON.stringify(s)} D=${d}`);
            }
          }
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
      `INV-05（値が変わる ${st.inv05ValueChanged}・値→エラー ${st.inv05ValueToError}〈うち D16 以外 ${st.inv05ValueToErrorOutsideD16}〉・` +
      `エラー→値 ${st.inv05ErrorToValue}・エラーの種類が変わる ${st.inv05ErrorKindChanged}）・レート欄/触っていない時の違い ${st.rateOrUntouchedDiff}・` +
      `INV-12 集合の違い ${st.typingSetDiff}・触った編集の違い ${st.editTouchedDiff}・G2 の写しと比べた組 ${st.g2Parses}`,
  );
  deepEqual(examples, {}, JSON.stringify(examples));
  equal(st.modelDiff, 0);
  equal(st.inv04, 0);
  equal(st.inv11, 0);
  equal(st.inv05ValueChanged, 0);
  equal(st.inv05ValueToErrorOutsideD16, 0);
  equal(st.inv05ErrorToValue, 0);
  equal(st.inv05ErrorKindChanged, 0);
  equal(st.rateOrUntouchedDiff, 0);
  equal(st.typingSetDiff, 0);
  equal(st.editTouchedDiff, 0);
  // 検査が空振りしていないこと（D16 で値からエラーに変わる組が実際にある）
  ok(st.inv05ValueToError > 1000, `値→エラーの組 ${st.inv05ValueToError}`);
  ok(st.g2Parses > 100000, `G2 の写しと比べた組 ${st.g2Parses}`);
  ok(st.strings > 250000, `文字列の数 ${st.strings}`);
});

test('INV-GX18-12：打つ時の守り（acceptAmountTextChange・amountInputMaxLength）は HEAD と同じ（1文字ずつ打つ・貼り付け・消す）', (t) => {
  let pairs = 0;
  let maxLengthCases = 0;
  const diffs = [];
  const chars = ['0', '1', '5', '.', ','];
  for (const prev of strings(chars, 5)) {
    // 1文字の入力（途中への挿入を含む）・1文字の削除・貼り付け（2文字）・入れ替え
    const nexts = new Set();
    for (let i = 0; i <= prev.length; i++) {
      for (const c of chars) nexts.add(prev.slice(0, i) + c + prev.slice(i));
      for (const c of chars) for (const c2 of ['0', '5']) nexts.add(prev.slice(0, i) + c + c2 + prev.slice(i));
    }
    for (let i = 0; i < prev.length; i++) nexts.add(prev.slice(0, i) + prev.slice(i + 1));
    for (const d of DS) {
      for (const m of [0, 2, 3]) {
        const opts = { decimalSeparator: d, maxFractionDigits: m };
        for (const next of nexts) {
          // 端末の小数点が null でない時、G1 の範囲の外（区切り2個以上）は G2 が読む（打つ時の守りは decimal-input-g2.test.mjs の G2-5）
          if (d != null && (!isG1Domain(prev) || !isG1Domain(next))) continue;
          pairs += 1;
          if (acceptAmountTextChange(prev, next, opts) !== headAccept(prev, next, opts)) diffs.push(`accept ${JSON.stringify([prev, next, d, m])}`);
        }
        // カーソルの位置ごとの maxLength（末尾・各位置・範囲選択・位置が分からない時）
        const sels = [null, ...Array.from({ length: prev.length + 1 }, (_, p) => ({ start: p, end: p })), { start: 0, end: prev.length }];
        for (const sel of sels) {
          maxLengthCases += 1;
          if (amountInputMaxLength(prev, sel, opts) !== headMaxLength(prev, sel, opts)) diffs.push(`maxLength ${JSON.stringify([prev, sel, d, m])}`);
        }
      }
    }
  }
  t.diagnostic(`acceptAmountTextChange ${pairs} 組・amountInputMaxLength ${maxLengthCases} 組・違い ${diffs.length}`);
  deepEqual(diffs.slice(0, 5), []);
  ok(pairs > 500000, String(pairs));
});

test('1文字ずつ打つ流れ：USD の金額欄で `12.34` の後の「5」・`12.3` の後の「4」・0桁の通貨の「.」の後は HEAD と同じ受け入れ方', () => {
  const o2 = { decimalSeparator: null, maxFractionDigits: 2 };
  const o0 = { decimalSeparator: null, maxFractionDigits: 0 };
  equal(acceptAmountTextChange('12.34', '12.345', o2), false);
  equal(acceptAmountTextChange('12.3', '12.34', o2), true);
  equal(acceptAmountTextChange('12.34', '12.340', o2), true); // 末尾の0（桁区切りの形になるが、打つ時は止めない＝HEAD と同じ）
  equal(acceptAmountTextChange('1200', '1200.', o0), true);
  equal(acceptAmountTextChange('1200.', '1200.5', o0), false);
  // 貼り付け（2文字以上の変化）は入れて、欄の下に理由を出す
  equal(acceptAmountTextChange('', '15.000', o0), true);
  equal(parseNumberInput('15.000', { kind: 'amount', decimalSeparator: null, maxFractionDigits: 0 }).error, 'ambiguous');
});

// ─── 検品の指摘 中1：文が勧める文字列は、同じ欄・同じ端末の小数点で必ず値になる ───────────────────

/** 欄ごとの入口（記録の編集で金額を触った時＝桁を渡す）。レート欄は対象外の指定だが、規則の確認として一緒に流す */
const READING_FIELDS = {
  budget: (s, d) => parseBudgetInput(s, d).parsed,
  amt0: (s, d) => parseNumberInput(s, { kind: 'amount', decimalSeparator: d, maxFractionDigits: 0 }),
  amt2: (s, d) => parseNumberInput(s, { kind: 'amount', decimalSeparator: d, maxFractionDigits: 2 }),
  amt3: (s, d) => parseNumberInput(s, { kind: 'amount', decimalSeparator: d, maxFractionDigits: 3 }),
  editTouched: (s, d) => parseEditAmountText(s, d, 2).parsed,
  rate: (s, d) => parseNumberInput(s, { kind: 'rate', decimalSeparator: d }),
};

/** 桁区切りの形の全部（前：先頭の0つきを含む・後：000〜999）× 区切り `.` `,` */
function* groupingShapes(heads) {
  for (const head of heads) for (let k = 0; k < 1000; k++) for (const sep of ['.', ',']) yield `${head}${sep}${String(k).padStart(3, '0')}`;
}
const SAMPLE_HEADS = [
  ...Array.from({ length: 9 }, (_, i) => String(i + 1)),
  '10', '11', '19', '20', '50', '99',
  ...Array.from({ length: 25 }, (_, i) => String(100 + i * 37)), // 100〜988（3桁）
  '999', '01', '001', '0999', '012',
];

test('中1：桁区切りの形のエラーが文に出す {integer}・{decimal} を同じ欄へ入れると値になる（欄 6種 × 端末の小数点 3種）', (t) => {
  let strs = 0;
  let checked = 0;
  let violations = 0;
  let noReadings = 0;
  let decimalNull = 0;
  const examples = [];
  for (const s of groupingShapes(SAMPLE_HEADS)) {
    strs += 1;
    const digits = s.replace(/\D/g, '').replace(/^0+/, '');
    for (const [field, run] of Object.entries(READING_FIELDS)) {
      for (const d of DS) {
        const r = run(s, d);
        if (r.ok) continue; // レート欄の値になる組
        if (r.readings == null) {
          noReadings += 1;
          continue;
        }
        checked += 1;
        // 整数の読み：同じ欄で値になり、区切りを除いた数
        const ri = run(r.readings.integer, d);
        if (!ri.ok || ri.value !== Number(digits)) {
          violations += 1;
          examples.push(`${s} ${field} D=${d} integer=${r.readings.integer}`);
        }
        // 小数の読み：null でなければ同じ欄で値になり、端末の小数点で書かれていて、元の文字列を小数として読んだ値と同じ
        if (r.readings.decimal == null) {
          decimalNull += 1;
          continue;
        }
        const rd = run(r.readings.decimal, d);
        const expected = Number(s.replace(',', '.'));
        if (!rd.ok || !Object.is(rd.value, expected) || r.readings.decimal.includes(d === ',' ? '.' : ',')) {
          violations += 1;
          examples.push(`${s} ${field} D=${d} decimal=${r.readings.decimal}`);
        }
      }
    }
  }
  t.diagnostic(`桁区切りの形 ${strs} 文字列 × 欄 6 × 端末の小数点 3：検査 ${checked} 組・違反 ${violations}・readings 無し ${noReadings}・小数の読みが null ${decimalNull}`);
  deepEqual(examples.slice(0, 5), []);
  equal(violations, 0);
  // 金額欄・予算欄の桁区切りの形のエラーには、必ず readings が付く（付かないと文が invalid の側になる）
  equal(noReadings, 0);
  ok(checked > 200000 && decimalNull > 1000, `${checked} ${decimalNull}`);
});

test('中1：全組（文字の組の総当たり）でも、readings の文字列は同じ欄で値になる', () => {
  let checked = 0;
  const bad = [];
  for (const s of strings(['0', '1', '5', '.', ','], 7)) {
    for (const [field, run] of Object.entries(READING_FIELDS)) {
      for (const d of DS) {
        const r = run(s, d);
        if (r.ok || r.readings == null) continue;
        checked += 1;
        for (const text of [r.readings.integer, r.readings.decimal]) {
          if (text != null && !run(text, d).ok) bad.push(`${JSON.stringify(s)} ${field} D=${d} ${text}`);
        }
      }
    }
  }
  deepEqual(bad.slice(0, 5), []);
  ok(checked > 10000, String(checked));
});

test('中1：検品の再現（予算 `1.234`・`1,980`、3桁の通貨の欄）：行き止まりの文を出さない', () => {
  const b = (s, d = null) => parseBudgetInput(s, d).parsed;
  // 予算 `1.234`（端末の小数点 null）：小数の読み `1.234` は同じ欄で弾かれるので勧めない
  deepEqual(b('1.234').readings, { integer: '1234', decimal: null });
  equal(messageFor(b('1.234'), 'ja'), '桁区切りを入れずに「1234」のように入力してください');
  equal(messageFor(b('1.234'), 'ja', true), '桁区切りを入れずに「1234」のように入力してください');
  // 予算 `1,980`：小数の読み `1.98` は値になるが、整数だけの欄（integerOnly）では勧めない
  deepEqual(b('1,980').readings, { integer: '1980', decimal: '1.98' });
  equal(messageFor(b('1,980'), 'ja'), '「1980」か「1.98」のどちらかの形で入力してください（桁区切りは入れません）');
  equal(messageFor(b('1,980'), 'ja', true), '桁区切りを入れずに「1980」のように入力してください');
  // 3桁の通貨の欄：`1.234` の小数の読みは同じ欄で弾かれる・`1.500` は `1.5`
  const a3 = (s, d = null) => parseNumberInput(s, { kind: 'amount', decimalSeparator: d, maxFractionDigits: 3 });
  deepEqual(a3('1.234').readings, { integer: '1234', decimal: null });
  deepEqual(a3('1.500').readings, { integer: '1500', decimal: '1.5' });
  deepEqual(a3('1,500', ',').readings, { integer: '1500', decimal: '1,5' });
  // 2桁の通貨：`1.234` は今までの tooManyDecimals（decimal は null）・`12.340` は `12.34`
  deepEqual(parseNumberInput('1.234', { kind: 'amount', decimalSeparator: null, maxFractionDigits: 2 }).readings, { integer: '1234', decimal: null });
  deepEqual(parseNumberInput('12.340', { kind: 'amount', decimalSeparator: null, maxFractionDigits: 2 }).readings, { integer: '12340', decimal: '12.34' });
});

test('中1：整数だけの欄（integerOnly）の文に小数の読み {decimal} は出ない（予算欄の桁区切りの形の全部 × 全言語）', () => {
  for (const s of groupingShapes(SAMPLE_HEADS)) {
    for (const d of DS) {
      const r = READING_FIELDS.budget(s, d);
      equal(r.ok, false);
      for (const lang of ['ja', 'en', 'fr']) {
        const expected = translate(DICTIONARIES, lang, 'numberInput.error.ambiguousInteger', { integer: r.readings.integer });
        if (messageFor(r, lang, true) !== expected) throw new Error(`${s} D=${d} ${lang}`);
      }
    }
  }
});

// ─── 検品の指摘 中2：保存済みの予算の編集（初期値と同じ文字列の間は D16 を掛けない）───────────────────

test('中2：1〜999 に小数3桁を付けた予算（999,000 個）は、初期値にして触らずに解析すると全部が元の値で ok（端末の小数点 3種）', (t) => {
  let checked = 0;
  let violations = 0;
  const examples = [];
  for (let i = 1; i <= 999; i++) {
    for (let k = 0; k < 1000; k++) {
      const value = Number(`${i}.${String(k).padStart(3, '0')}`);
      for (const d of DS) {
        const initial = formatNumberForInput(value, d);
        const r = parseEditBudgetText(initial, initial, d);
        checked += 1;
        if (!r.ok || !r.parsed.ok || !Object.is(r.value, value) || !Object.is(r.parsed.value, value)) {
          violations += 1;
          if (examples.length < 5) examples.push(`${value} D=${d} initial=${initial}`);
        }
      }
    }
  }
  t.diagnostic(`予算 999,000 個 × 端末の小数点 3種 = ${checked} 組・違反 ${violations}`);
  deepEqual(examples, []);
  equal(checked, 2997000);
});

test('中2：触って文字列が変わったら D16 を掛ける。初期値と同じ文字列へ戻したら ok', () => {
  for (const d of DS) {
    const initial = formatNumberForInput(1.234, d); // 桁区切りの形
    const typed = (s) => parseEditBudgetText(s, initial, d);
    equal(typed(initial).ok, true);
    // 触って同じ形を打ち直した（別の桁区切りの形・末尾の空白・同じ形の別の数）→ D16 のエラー
    for (const s of [formatNumberForInput(2.345, d), `${initial} `, formatNumberForInput(1.5, d) + '0', formatNumberForInput(60.0001, d).replace(/\d$/, '') ]) {
      const r = typed(s);
      const gshape = isGroupingShapeSingle(s);
      equal(r.ok, !gshape ? r.ok : false, `${JSON.stringify(s)} D=${d}`);
    }
    equal(typed(formatNumberForInput(2.345, d)).parsed.error, 'ambiguous');
    equal(typed(`${initial} `).parsed.error, 'ambiguous');
    // 消して打ち直して、初期値と同じ文字列へ戻した → ok（保存済みの値のまま）
    equal(typed('').ok, true); // 空欄は予算 0（今までどおり）
    deepEqual([typed(initial).ok, typed(initial).value], [true, 1.234]);
    // 触って桁区切りの形でない形にした → ok
    deepEqual(typed(formatNumberForInput(1.23, d)).parsed, { ok: true, value: 1.23 });
  }
  // 初期値が空（作成の画面と同じ・予算 0 の旅行）：触ると D16 を掛ける
  equal(parseEditBudgetText('1.234', '', null).ok, false);
  equal(parseEditBudgetText('', '', null).ok, true);
  deepEqual([parseEditBudgetText('', '', null).ok, parseEditBudgetText('', '', null).value], [true, 0]);
});

test('中2：触って文字列が変わった時は parseBudgetInput と全組で同じ（文字の組の総当たり）', () => {
  let checked = 0;
  for (const s of strings(['0', '1', '5', '.', ','], 6)) {
    for (const d of DS) {
      for (const initial of ['', '1.234', '60']) {
        if (s === initial) continue;
        const a = parseEditBudgetText(s, initial, d);
        const b = parseBudgetInput(s, d);
        checked += 1;
        if (!identical(a.parsed, b.parsed) || a.ok !== b.ok || a.value !== b.value) throw new Error(`${JSON.stringify(s)} ${initial} D=${d}`);
      }
    }
  }
  ok(checked > 50000, String(checked));
});

test('中2：初期値と同じ文字列の間は、今までの予算欄（D16 なし）と全組で同じ', () => {
  // 初期値＝入力が同じ文字列の間は HEAD の parseBudgetInput（groupingShape なし）と結果が同じ
  let checked = 0;
  for (const s of strings(['0', '1', '5', '.', ','], 7)) {
    for (const d of DS) {
      if (d != null && !isG1Domain(s)) continue; // G2 の範囲は decimal-input-g2.test.mjs
      const a = parseEditBudgetText(s, s, d);
      const h = headParse(s, { kind: 'amount', decimalSeparator: d });
      checked += 1;
      if (!sameAsHead(a.parsed, h)) throw new Error(`${JSON.stringify(s)} D=${d}`);
    }
  }
  ok(checked > 120000, String(checked));
});

test('静的：trip-edit は parseEditBudgetText を呼ぶだけ（予算の解析の呼び方だけ）・trip-create は parseBudgetInput のまま', () => {
  const edit = readFileSync(join(import.meta.dirname, '..', 'app', 'trip-edit.tsx'), 'utf8');
  ok(/parseEditBudgetText\(budget, initialBudget, decimalSeparator\)/.test(edit));
  ok(!/parseBudgetInput/.test(edit));
  ok(/setInitialBudget\(savedBudgetText\)/.test(edit));
  ok(/setBudget\(savedBudgetText\)/.test(edit));
  const create = readFileSync(join(import.meta.dirname, '..', 'app', 'trip-create.tsx'), 'utf8');
  ok(/parseBudgetInput\(/.test(create));
  ok(!/parseEditBudgetText/.test(create));
});
