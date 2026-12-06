/**
 * 数値入力の読み取り（`utils/decimal-input.ts`・Human 決定 H-GX10・2026-11-30）。
 *   1. 回帰：「,」を含まず、数字と「.」1つだけの入力（日本・米国の地域の端末で打てる入力）は、端末の小数点が分からない（null）・
 *      「.」の時、今の `parseFloat` と `Object.is` で同じ値（長さ6までの全組）
 *   2. 「,」1つの入力：桁区切りと読める形（前が1〜999・後がちょうど3桁）は、端末の小数点が「,」の時だけ小数・それ以外は曖昧。
 *      それ以外の形は「,」を小数点として読む
 *   3. 不正な文字列を途中まで読まない（`12abc`・`1.234,5`・`1,5e3`・空白を挟む・全角）。負・空欄・桁の多すぎを区別する。
 *      **端末の小数点が null の間（今の本番）は、`1.234,5`・`1,234.5`・`1,234,567`・`1 000`・全角は今までどおり invalid**。
 *      端末の小数点が `.`・`,` の時だけ GX-18 G2（貼り付けの書式。`decimal-input-g2.test.mjs`）が読む
 *   4. 保存済みの値を初期値にして読み戻すと同じ値（`formatNumberForInput`）
 */
import { equal, deepEqual, ok } from 'node:assert/strict';
import { test } from 'node:test';

import { deviceDecimalSeparator } from '../i18n/device-number-format.ts';
import {
  formatNumberForInput,
  MAX_SIGNIFICANT_DIGITS,
  parseNumberInput,
} from './decimal-input.ts';

const SEPS = [null, '.', ','];
const KINDS = ['amount', 'rate'];
// GX-18 G1 commit A：桁区切りの形のエラーに `readings`（直し方の文に使う）が増えた。このファイルの期待値は
// 結果の種類と値だけを見る（`readings` の中身は `decimal-input-gx18.test.mjs` が確かめる）
const noReadings = (r) => {
  if (r.ok) return r;
  const { readings: _readings, ...rest } = r;
  return rest;
};
const P = (text, decimalSeparator = null, kind = 'amount') =>
  noReadings(parseNumberInput(text, { kind, decimalSeparator }));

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

const DOT_FORM = /^\s*(\d*)\.?(\d*)\s*$/;
// 先頭の0は除いて見る（`01,980` も桁区切りの形。Fable 5.2 の監査 S1）
const groupingShape = (intPart, fracPart) => fracPart.length === 3 && /^[1-9]\d{0,2}$/.test(intPart.replace(/^0+/, ''));

// GX-18 G1 commit B で書き換え：端末の小数点の読み取りは `src/i18n/device-number-format(.native).ts` へ移った。
// Web・Node は常に null。iOS・Android は多言語の公開フラグが偽の間 null（`src/i18n/device-number-format.test.mjs` が実行して確かめる）
test('端末の小数点：Web・Node は null（公開フラグが偽の本番の iOS・Android も null。device-number-format.test.mjs）', () => {
  equal(deviceDecimalSeparator(), null);
});

test('回帰：数字と「.」1つだけの入力は、小数点が null・「.」なら parseFloat と同じ値（長さ6までの全組）', () => {
  let checked = 0;
  for (const s of strings(['0', '1', '5', '9', '.', ' '], 6)) {
    const m = DOT_FORM.exec(s);
    if (!m || (m[1] === '' && m[2] === '')) continue;
    if (/\d\s+\d|\d\s+\.|\.\s+\d/.test(s)) continue; // 数字の間の空白は不正（下のテスト）
    for (const sep of [null, '.']) {
      for (const kind of KINDS) {
        const r = P(s, sep, kind);
        const expected = parseFloat(s);
        if (kind === 'rate' && !(expected > 0)) {
          deepEqual(r, { ok: false, error: 'nonPositive' }, JSON.stringify(s));
          continue;
        }
        ok(r.ok, `${JSON.stringify(s)} ${sep}`);
        ok(Object.is(r.value, expected), `${JSON.stringify(s)} ${sep} ${r.value} ${expected}`);
      }
    }
    checked++;
  }
  ok(checked > 2000, String(checked));
});

test('小数点が「,」の端末：「.」1つで桁区切りと読める形は曖昧、それ以外の「.」1つは parseFloat と同じ', () => {
  for (const s of strings(['0', '1', '5', '9', '.'], 6)) {
    const m = DOT_FORM.exec(s);
    if (!m || (m[1] === '' && m[2] === '') || !s.includes('.')) continue;
    const r = P(s, ',');
    if (groupingShape(m[1], m[2])) deepEqual(r, { ok: false, error: 'ambiguous' }, s);
    else ok(r.ok && Object.is(r.value, parseFloat(s)), s);
  }
});

test('「,」1つ：桁区切りと読める形は小数点が「,」の時だけ小数、それ以外の形はどの端末でも「,」を小数点として読む', () => {
  let checked = 0;
  for (const s of strings(['0', '1', '5', '9', ','], 6)) {
    if ((s.match(/,/g) ?? []).length !== 1 || s === ',') continue;
    const [intPart, fracPart] = s.split(',');
    const decimal = parseFloat(`${intPart === '' ? '0' : intPart}.${fracPart}`);
    for (const sep of SEPS) {
      const r = P(s, sep);
      if (groupingShape(intPart, fracPart) && sep !== ',') deepEqual(r, { ok: false, error: 'ambiguous' }, `${s} ${sep}`);
      else ok(r.ok && Object.is(r.value, decimal), `${s} ${sep} ${JSON.stringify(r)}`);
    }
    checked++;
  }
  ok(checked > 1000, String(checked));
});

test('Human 指示の検査値（H-GX10）', () => {
  // 「,」の地域
  deepEqual(P('12,5', ','), { ok: true, value: 12.5 });
  deepEqual(P('4,825', ',', 'rate'), { ok: true, value: 4.825 });
  deepEqual(P('0,001', ',', 'rate'), { ok: true, value: 0.001 });
  deepEqual(P('1,980', ','), { ok: true, value: 1.98 });
  deepEqual(P('4.825', ',', 'rate'), { ok: false, error: 'ambiguous' });
  // 「.」の地域・小数点が分からない端末（今の日本・米国の端末）
  for (const sep of [null, '.']) {
    deepEqual(P('4.825', sep, 'rate'), { ok: true, value: 4.825 });
    deepEqual(P('0.001', sep, 'rate'), { ok: true, value: 0.001 });
    deepEqual(P('12,5', sep), { ok: true, value: 12.5 });
    deepEqual(P('0,001', sep, 'rate'), { ok: true, value: 0.001 });
    // 「4,825」を黙って 4 にしない・日本円の「1,980」を 1.98 にも 1 にもしない
    deepEqual(P('4,825', sep, 'rate'), { ok: false, error: 'ambiguous' });
    deepEqual(P('1,980', sep), { ok: false, error: 'ambiguous' });
  }
  for (const sep of SEPS) {
    deepEqual(P('1980', sep), { ok: true, value: 1980 });
    // 負数・空欄・不正な文字列・複数の区切り記号
    deepEqual(P('-5', sep), { ok: false, error: 'negative' });
    deepEqual(P('-4,825', sep, 'rate'), { ok: false, error: 'negative' });
    deepEqual(P('', sep), { ok: false, error: 'empty' });
    deepEqual(P('   ', sep, 'rate'), { ok: false, error: 'empty' });
    // どの端末の小数点でも invalid（G2 の貼り付けの書式にも当たらない）
    for (const bad of ['12abc', 'abc', '1.2.3', '1,5e3', '1e3', '+5', '5-', '--5', '.', ',', '-', 'NaN', 'Infinity', '0x10']) {
      deepEqual(P(bad, sep), { ok: false, error: 'invalid' }, `${bad} ${sep}`);
    }
  }
  // 貼り付けの書式（GX-18 G2）：端末の小数点が null の間（今の本番）は今までどおり全部 invalid。
  // 端末の小数点が `.`・`,` の時だけ読む（`decimal-input-g2.test.mjs` が設計書 §2-4 の全升を確かめる）
  for (const bad of ['1.234,5', '1,234.5', '1,234,567', '1 000', '１２']) {
    deepEqual(P(bad, null), { ok: false, error: 'invalid' }, `${bad} null`);
  }
  deepEqual(P('1.234,5', '.'), { ok: false, error: 'separatorMismatch', decimalSeparator: '.' });
  deepEqual(P('1.234,5', ','), { ok: true, value: 1234.5 });
  deepEqual(P('1,234.5', '.'), { ok: true, value: 1234.5 });
  deepEqual(P('1,234.5', ','), { ok: false, error: 'separatorMismatch', decimalSeparator: ',' });
  deepEqual(P('1,234,567', '.'), { ok: true, value: 1234567 });
  deepEqual(P('1,234,567', ','), { ok: false, error: 'separatorMismatch', decimalSeparator: ',' });
  for (const sep of ['.', ',']) {
    deepEqual(P('1 000', sep), { ok: true, value: 1000 });
    deepEqual(P('１２', sep), { ok: true, value: 12 });
  }
});

test('端数の境界：末尾・先頭の区切り記号、有効数字17桁まで、レートの 0、非常に小さいレート', () => {
  for (const sep of SEPS) {
    deepEqual(P('5,', sep), { ok: true, value: 5 });
    deepEqual(P('5.', sep), { ok: true, value: 5 });
    deepEqual(P(',5', sep), { ok: true, value: 0.5 });
    deepEqual(P('.5', sep), { ok: true, value: 0.5 });
    deepEqual(P(' 12,5 ', sep), { ok: true, value: 12.5 });
    deepEqual(P('0', sep), { ok: true, value: 0 });
    deepEqual(P('0', sep, 'rate'), { ok: false, error: 'nonPositive' });
    deepEqual(P('0,000', sep, 'rate'), { ok: false, error: 'nonPositive' });
    deepEqual(P('0.0000001', sep, 'rate'), { ok: true, value: 1e-7 }); // 小さいレートを 0 にしない
    deepEqual(P('0,0000001', sep, 'rate'), { ok: true, value: 1e-7 });
    // 有効数字（先頭・末尾の 0 は数えない）
    ok(P('1'.repeat(MAX_SIGNIFICANT_DIGITS), sep).ok);
    deepEqual(P('1'.repeat(MAX_SIGNIFICANT_DIGITS + 1), sep), { ok: false, error: 'tooPrecise' });
    ok(P(`0.000${'3'.repeat(MAX_SIGNIFICANT_DIGITS)}000`, sep).ok);
    deepEqual(P(`0.${'3'.repeat(MAX_SIGNIFICANT_DIGITS + 1)}`, sep), { ok: false, error: 'tooPrecise' });
    ok(P(`1${'0'.repeat(30)}`, sep).ok); // 1e30（有効数字1桁）
    deepEqual(P(`1${'0'.repeat(400)}`, sep), { ok: false, error: 'tooPrecise' }); // Infinity にしない
  }
  equal(MAX_SIGNIFICANT_DIGITS, 17);
});

test('formatNumberForInput：読み戻すと同じ値・小数点が分からない間は今の String と同じ文字列・指数表記にしない', () => {
  const values = [
    152.5, 4.825, 0.001, 0.000729927, 1e-7, 3.3e-9, 1370.25, 0.1 + 0.2, 1 / 3, 2 / 3, 6.666666666666667, 60000, 1, 9.99,
    123456.789, 0.0067, 1e-6, 5e-324, 1e15 + 0.3,
  ];
  for (let i = 0; i < 2000; i++) values.push(Math.random() * 10 ** (Math.floor(Math.random() * 12) - 6));
  for (const v of values) {
    for (const sep of SEPS) {
      const s = formatNumberForInput(v, sep);
      ok(!/e/i.test(s), `${v} → ${s}`);
      const r = parseNumberInput(s, { kind: 'rate', decimalSeparator: sep });
      if (v < 1e-17) continue; // 5e-324 等は有効数字の上限の外（実在しないレート）
      ok(r.ok && Object.is(r.value, v), `${v} ${sep} → ${s} → ${JSON.stringify(r)}`);
    }
    if (!/e/i.test(String(v))) equal(formatNumberForInput(v, null), String(v));
  }
  for (const v of [0, -1, NaN, Infinity, -0]) for (const sep of SEPS) equal(formatNumberForInput(v, sep), '');
  equal(formatNumberForInput(4.825, ','), '4,825');
});

test('localizeNumberText：小数点が分からない間は指数表記でない文字列をそのまま返し、どの端末でも読み戻すと同じ値（db-guardian S1）', async () => {
  const { localizeNumberText } = await import('./decimal-input.ts');
  for (const v of [0, 1980, 12.345, 6.666666666666667, 1200.5, 0.0038, 1e-7, 2.9742360044918534e-7, 1e21, 123.456]) {
    const s = String(v);
    if (!/e/i.test(s)) equal(localizeNumberText(s, null), s);
    for (const sep of SEPS) {
      const r = P(localizeNumberText(s, sep), sep);
      ok(r.ok && Object.is(r.value, v), `${v} ${sep} ${JSON.stringify(r)}`);
    }
  }
  equal(localizeNumberText('12.345', ','), '12,345');
});

test('先頭の0つきの桁区切りの形も曖昧（Fable 5.2 の監査 S1）・整数部が0だけなら小数', () => {
  for (const sep of [null, '.']) {
    for (const s of ['01,980', '012,500', '0001,825']) {
      deepEqual(P(s, sep), { ok: false, error: 'ambiguous' }, s);
    }
    deepEqual(P('0,500', sep), { ok: true, value: 0.5 });
    deepEqual(P('00,500', sep), { ok: true, value: 0.5 });
  }
  deepEqual(P('01,980', ','), { ok: true, value: 1.98 });
  deepEqual(P('01.980', ','), { ok: false, error: 'ambiguous' });
});

test('入力 → 保存される値：記録の編集（parseEditAmountText → resolveEditedAmount・previewHomeAmount）は「,」の無い入力で今と同じ（Fable 5.2 の監査 S2）', async () => {
  const { register } = await import('node:module');
  register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
  const { parseEditAmountText } = await import('./decimal-input.ts');
  const { resolveEditedAmount, previewHomeAmount } = await import('./edit-amount-core.ts');
  const records = [
    { currency: 'JPY', currentForeignAmount: 1980, currentJpyAmount: 1980, rateUsed: 1 },
    { currency: 'USD', currentForeignAmount: 12.99, currentJpyAmount: 1981, rateUsed: 152.5 },
    { currency: 'USD', currentForeignAmount: 6.666666666666667, currentJpyAmount: 1000, rateUsed: 150 },
    { currency: 'KRW', currentForeignAmount: 15000, currentJpyAmount: 1650, rateUsed: 0.11 },
  ];
  let checked = 0;
  for (const s of strings(['0', '1', '5', '9', '.', ' '], 5)) {
    const m = DOT_FORM.exec(s);
    if (!m || /\d\s+\d|\d\s+\.|\.\s+\d/.test(s)) continue;
    const { text } = parseEditAmountText(s, null);
    for (const r of records) {
      const before = { ...r, text: s };
      const after = { ...r, text };
      deepEqual(resolveEditedAmount(after), resolveEditedAmount(before), `${r.currency} ${JSON.stringify(s)}`);
      ok(Object.is(previewHomeAmount(after), previewHomeAmount(before)), `${r.currency} ${JSON.stringify(s)}`);
    }
    checked++;
  }
  ok(checked > 500, String(checked));
  // 読めない入力は保存しない（今までは 1 や 12 で保存された）
  for (const bad of ['1,000', '12abc', '1.234,5', '-5']) {
    const { text } = parseEditAmountText(bad, null);
    equal(text, '');
    equal(resolveEditedAmount({ ...records[0], text }).ok, false, bad);
  }
});

test('入力 → 保存される値：旅行の予算（parseBudgetInput）。空欄は 0・「,」の無い正しい入力は parseFloat と同じ・読めない入力は作成/保存できない', async () => {
  const { parseBudgetInput } = await import('./decimal-input.ts');
  deepEqual([parseBudgetInput('', null).ok, parseBudgetInput('', null).value], [true, 0]);
  deepEqual([parseBudgetInput('  ', null).ok, parseBudgetInput('  ', null).value], [true, 0]);
  for (const s of ['0', '60000', '60000.5', '.5', '1980']) {
    const r = parseBudgetInput(s, null);
    ok(r.ok && Object.is(r.value, parseFloat(s)), s);
  }
  for (const bad of ['60,000', '-5', '.', 'abc', '1 000']) {
    const r = parseBudgetInput(bad, null);
    deepEqual([r.ok, r.value], [false, 0], bad);
  }
});
