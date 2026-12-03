/**
 * C1（W-03 独立検品の指摘）：追加の通貨（VND・IDR など）のレートが小さい時、ホームのレートのチップが「¥0.01」と粗く出る。
 * 直す範囲は「表の先頭7つ以外の通貨で、0.005 以上 0.1 未満」だけ。今の7通貨は 0.0915 などの0.1 未満も今の2桁のまま
 * （currencies-golden.json が固定している：KRW→JPY は実際に 0.1 前後を動くので、7通貨の表示は1文字も変えない）。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

globalThis.__DEV__ = false;
register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const F = await import('./format.ts');
const { CURRENCY_CODES } = await import('../constants/currencies.ts');

const LEGACY = CURRENCY_CODES.slice(0, 7);
const EXTRA = CURRENCY_CODES.slice(7);
deepEqual([...LEGACY], ['USD', 'KRW', 'TWD', 'THB', 'EUR', 'GBP', 'JPY']);

/** 直す前の出力（参照実装） */
function before(rate, code) {
  if (code === 'JPY') return '変換なし';
  if (rate <= 0) return 'レート未設定';
  if (rate < 0.005) return `1 ${code} = ¥${rate.toLocaleString('ja-JP', { maximumSignificantDigits: 3 })}`;
  return `1 ${code} = ¥${rate.toLocaleString('ja-JP', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

test('VND・IDR：0.0062・0.0095 は有効数字3桁（¥0.0062・¥0.0095）。0.01 に丸めない', () => {
  equal(F.formatRate(0.0062, 'VND'), '1 VND = ¥0.0062');
  equal(F.formatRate(0.0095, 'IDR'), '1 IDR = ¥0.0095');
  equal(F.formatTripRate(0.0062, 'VND', 'JPY'), '1 VND = ¥0.0062');
  equal(F.formatRate(0.0915, 'VND'), '1 VND = ¥0.0915');
  equal(F.formatRate(0.005, 'IDR'), '1 IDR = ¥0.005');
});

test('今の7通貨：どのレートでも直す前と同じ（0.005〜0.1 の範囲を細かく走らせる。KRW の 0.0915・0.097 も 2桁のまま）', () => {
  const rates = [-1, 0, 1e-9, 0.0004, 0.004999, 0.005, 0.0062, 0.0915, 0.097, 0.0999, 0.1, 0.11, 0.115, 0.5, 1, 4.8, 152.5, 175, 1370.25, 123456.789];
  for (let r = 0.005; r < 0.12; r += 0.00037) rates.push(Number(r.toFixed(6)));
  for (const code of LEGACY) for (const r of rates) equal(F.formatRate(r, code), before(r, code), `${code} ${r}`);
  equal(F.formatRate(0.0915, 'KRW'), '1 KRW = ¥0.09');
});

test('追加の通貨：0.005 未満・0.1 以上は直す前と同じ。0.005 以上 0.1 未満だけ有効数字3桁', () => {
  const rates = [-1, 0, 1e-9, 0.0004, 0.004999, 0.1, 0.11, 0.42, 0.5, 1, 4, 152.5, 1370.25, 123456.789];
  for (const code of EXTRA) {
    for (const r of rates) equal(F.formatRate(r, code), before(r, code), `${code} ${r}`);
    for (const r of [0.005, 0.0062, 0.0095, 0.05, 0.0915, 0.0999]) {
      equal(F.formatRate(r, code), `1 ${code} = ¥${r.toLocaleString('ja-JP', { maximumSignificantDigits: 3 })}`, `${code} ${r}`);
      ok(!/\.\d\d$/.test(F.formatRate(0.0062, code)) || F.formatRate(0.0062, code).endsWith('0.0062'), code);
    }
  }
});
