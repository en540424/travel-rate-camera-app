/**
 * W-03 独立検品の指摘の直し：
 * - C2：記録の詳細の「通貨」の行（`getRecordCurrencyText`）。既存の7通貨は今までと同じ文字列（JPY は「日本円」・他は通貨コード）、
 *   追加の通貨だけ `getCurrencyLabel`。`getCurrencyLabel(JPY, 'JPY')`（「円（国内）」）は「日本円」と違うので7通貨は置き換えない
 * - C8：手入力レートの画面の換算の例の額。JPY・KRW・TWD（0桁の今の3通貨）と小数のある通貨は今までどおり。追加の 0桁の通貨はレートに合わせる
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const C = await import('./currencies.ts');
const { DICTIONARIES } = await import('../i18n/dict/index.ts');
const { createTranslator, APP_LANGUAGES } = await import('../i18n/i18n-core.ts');

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const strip = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/.*$/gm, '');
const LEGACY = ['USD', 'KRW', 'TWD', 'THB', 'EUR', 'GBP', 'JPY'];
const EXTRA = C.CURRENCY_CODES.filter((c) => !LEGACY.includes(c));

test('C2：既存の7通貨の「通貨」の行は今までと同じ文字列（13言語・基準通貨が JPY の記録）。JPY は「日本円」＝itemDetail.currencyName.jpy、他は通貨コード', () => {
  for (const lang of APP_LANGUAGES) {
    const t = createTranslator(DICTIONARIES, lang);
    for (const code of LEGACY) {
      const before = code === 'JPY' ? t('itemDetail.currencyName.jpy') : code;
      equal(C.getRecordCurrencyText(code, 'JPY', t), before, `${lang} ${code}`);
    }
  }
  const ja = createTranslator(DICTIONARIES, 'ja');
  equal(C.getRecordCurrencyText('JPY', 'JPY', ja), '日本円');
  equal(C.getRecordCurrencyText('USD', 'JPY', ja), 'USD');
  // getCurrencyLabel をそのまま使うと文字列が変わる（だから7通貨は置き換えない）
  ok(C.getCurrencyLabel('JPY', 'JPY', ja) !== '日本円');
});

test('C2：基準通貨が JPY でない記録でも、既存の7通貨は同じ文字列（記録の通貨の表示は基準通貨で変わらない）', () => {
  const ja = createTranslator(DICTIONARIES, 'ja');
  for (const home of C.CURRENCY_CODES) {
    for (const code of LEGACY) equal(C.getRecordCurrencyText(code, home, ja), code === 'JPY' ? '日本円' : code, `${code}/${home}`);
  }
});

test('C2：追加の通貨は getCurrencyLabel（名前。記録の基準通貨と同じなら「（国内）」つき）。基準通貨は正規化した値を渡す', () => {
  for (const lang of APP_LANGUAGES) {
    const t = createTranslator(DICTIONARIES, lang);
    for (const code of EXTRA) {
      equal(C.getRecordCurrencyText(code, 'JPY', t), C.getCurrencyName(code, t), `${lang} ${code}`);
      equal(C.getRecordCurrencyText(code, code, t), t('currency.label.domestic', { name: C.getCurrencyName(code, t) }), `${lang} ${code} 国内`);
    }
  }
  const ja = createTranslator(DICTIONARIES, 'ja');
  ok(C.getRecordCurrencyText('VND', 'JPY', ja) !== 'VND', '追加の通貨は通貨コードだけでなく名前');
});

test('C2：item-detail は getRecordCurrencyText に記録の基準通貨（正規化）を渡す。通貨コードの三項は残さない・記号と数は formatForeign 経由（直結しない）', () => {
  const src = strip(read('../app/(tabs)/(records)/history/item-detail.tsx'));
  ok(src.includes('getRecordCurrencyText(item.currency, normalizeHomeCurrency(item.home_currency), t)'));
  ok(!/item\.currency === 'JPY' \? t\('itemDetail\.currencyName\.jpy'\)/.test(src));
  ok(!/\.symbol\}\{|symbol\}\$\{|\.symbol\s*\+/.test(src), '記号と数を直接つないでいる');
  ok(/formatForeign\(item\.foreign_amount, item\.currency\)/.test(src));
});

test('C8：換算の例の額。JPY・KRW・TWD は [1000, 5000]・小数のある通貨は [4.99, 24]（今までどおり）。HUF も [1000, 5000]・IDR・VND は [100000, 500000]', () => {
  for (const code of ['JPY', 'KRW', 'TWD', 'HUF']) deepEqual([...C.rateSetupExampleAmounts(code)], [1000, 5000], code);
  for (const code of ['IDR', 'VND']) deepEqual([...C.rateSetupExampleAmounts(code)], [100000, 500000], code);
  for (const code of C.CURRENCY_CODES) {
    if (C.CURRENCIES[code].decimals > 0) deepEqual([...C.rateSetupExampleAmounts(code)], [4.99, 24], code);
    else ok(C.rateSetupExampleAmounts(code)[0] >= 1000, code);
  }
  // 例の額の換算が値札に近い桁になる（IDR・VND は 約 ¥0.006〜0.01 なので 100000 → ¥600〜950）
  ok(100000 * 0.0062 >= 500);
});

test('C8：rate-setup は表の関数を通る（0桁を一律 [1000, 5000] にしない）', () => {
  const src = strip(read('../app/rate-setup.tsx'));
  ok(/const examples = rateSetupExampleAmounts\(currency\);/.test(src));
  ok(!/\[1000, 5000\]/.test(src));
});

test('C7：Web のホームで旅行が無い時の通貨チップ（通貨の選択の画面へ移る）に accessibilityHint がある。辞書は13言語', () => {
  const src = strip(read('../app/(tabs)/index.web.tsx'));
  ok(/accessibilityHint=\{activeTrip \? t\('home\.rateChip\.openTripSettingsHint'\) : t\('currency\.chip\.openSelectHint'\)\}/.test(src));
  for (const lang of APP_LANGUAGES) {
    const hint = DICTIONARIES[lang]['currency.chip.openSelectHint'];
    ok(typeof hint === 'string' && hint.length > 5, lang);
    ok(!/\{/.test(hint), `${lang}：穴を持たない文`);
  }
  // 旅行中の既存の hint は変えない
  ok(src.includes("t('home.rateChip.openTripSettingsHint')"));
});
