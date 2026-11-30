/**
 * 数値入力の小数点「,」の正規化（GX-07 の完了条件・`utils/decimal-input.ts`）。
 *   1. 「数字と「,」1つだけ」でない入力と、3桁区切りと読める入力（整数部に 0 以外の数字・「,」の後がちょうど3桁）は、
 *      今の `parseFloat` と `Object.is` で同じ（長さ5までの全組）
 *   2. それ以外の「数字と「,」1つだけ」の入力は、その「,」を小数点として読む（'12,5' → 12.5）
 */
import { equal, ok } from 'node:assert/strict';
import { test } from 'node:test';

import { normalizeDecimalText, parseDecimalInput } from './decimal-input.ts';

const CHARS = ['0', '1', '5', '9', '.', ',', ' ', '-', 'e', '０'];

function* strings(maxLen) {
  yield '';
  let layer = [''];
  for (let n = 1; n <= maxLen; n++) {
    const next = [];
    for (const s of layer) for (const c of CHARS) next.push(s + c);
    yield* next;
    layer = next;
  }
}

const normalized = (s) => {
  const m = /^\s*(\d*),(\d+)\s*$/.exec(s);
  return m !== null && !(m[2].length === 3 && /[1-9]/.test(m[1]));
};

test('正規化しない入力は parseFloat と同じ値・同じ文字列（長さ5までの全組）', () => {
  let checked = 0;
  for (const s of strings(5)) {
    if (normalized(s)) continue;
    ok(Object.is(parseDecimalInput(s), parseFloat(s)), JSON.stringify(s));
    equal(normalizeDecimalText(s), s);
    checked++;
  }
  ok(checked > 100000);
});

test('正規化する入力は「,」を「.」にした文字列の parseFloat と同じ', () => {
  let checked = 0;
  for (const s of strings(5)) {
    if (!normalized(s)) continue;
    ok(Object.is(parseDecimalInput(s), parseFloat(s.replace(',', '.'))), JSON.stringify(s));
    checked++;
  }
  ok(checked > 1000);
});

test('代表の値', () => {
  equal(parseDecimalInput('12,5'), 12.5);
  equal(parseDecimalInput('12.5'), 12.5);
  equal(parseDecimalInput(',5'), 0.5);
  equal(parseDecimalInput('0,07'), 0.07);
  equal(parseDecimalInput('0,075'), 0.075); // 整数部が 0 なら3桁でも小数
  equal(parseDecimalInput('12,99'), 12.99);
  equal(parseDecimalInput('1980'), 1980);
  // 3桁区切りかもしれない入力は今の parseFloat と同じ値
  equal(parseDecimalInput('1,000'), 1);
  equal(parseDecimalInput('1,980'), 1);
  equal(parseDecimalInput('12,500'), 12);
  // 混在・指数・2つ以上の「,」も今と同じ
  equal(parseDecimalInput('1,5e3'), 1);
  equal(parseDecimalInput('1,234,5'), 1);
  equal(parseDecimalInput('1.234,5'), 1.234);
  equal(parseDecimalInput('12,'), 12);
  equal(parseDecimalInput(' 12,5 '), 12.5); // 前後の空白
  equal(parseDecimalInput(' 1,980'), 1); // 空白があっても3桁区切りかもしれない入力は今と同じ
  ok(Number.isNaN(parseDecimalInput('')));
  ok(Number.isNaN(parseDecimalInput(',')));
});
