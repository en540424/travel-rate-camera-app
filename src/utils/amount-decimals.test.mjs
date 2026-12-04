/**
 * 金額の小数の桁（2026-12-02 DEV旅レートの実機の不整合の修正）。
 *   実機：ハワイ（USD・1 USD = 162円）で `12.345` を入れると、換算は 12.345×162=1999.89 → 「2,000円」、
 *   表示は Hermes の `toLocaleString` が2進数の値（12.3449…）で丸めて「$12.34」。保存も外貨 12.345・円 1999.89 になり、
 *   履歴の「$12.34 / 2,000円」が数学的に合わなかった（12.34×162=1999.08 → 1,999円）。
 *   1. 入れる通貨の桁（USD・THB・EUR・GBP 2桁、JPY・KRW・TWD 0桁）を超える入力は `tooManyDecimals`（丸めない・切り捨てない）
 *   2. 末尾の0は数えない（`12.340` は 12.34）。桁の中の入力は今までと同じ値（`parseFloat` と同じ）
 *   3. 1文字の入力で桁を超える文字は受け付けない。貼り付けは入れて理由を出す。桁を超えた値からは消して直せる
 *   4. 入れる通貨：順方向は現地通貨、逆換算・国内は基準通貨（キーボードと同じ `amountInputCurrency`）
 *   5. 桁の中の入力なら、保存する外貨額は表示（通貨の桁）と同じ値で、円の額＝外貨額×レート（換算と保存が一致）
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { acceptAmountTextChange, parseEditAmountText, parseNumberInput } = await import('./decimal-input.ts');
const { amountInputCurrency, amountInputDecimals, amountKeyboard, amountTextForInput } = await import('./format.ts');
const { decimalsOf, roundMoney, formatMoney } = await import('./money-core.ts');
const { deriveEntryAmounts, nativeHomeSaveValues } = await import('./save-values-core.ts');

const CODES = ['USD', 'KRW', 'TWD', 'THB', 'EUR', 'GBP', 'JPY'];
// GX-18 G1 commit A：桁区切りの形のエラーに `readings`（直し方の文に使う）が増えた。このファイルの期待値は
// 結果の種類と値だけを見る（`readings` の中身は `decimal-input-gx18.test.mjs` が確かめる）
const noReadings = (r) => {
  if (r.ok) return r;
  const { readings: _readings, ...rest } = r;
  return rest;
};
const P = (text, maxFractionDigits, decimalSeparator = null) =>
  noReadings(parseNumberInput(text, { kind: 'amount', decimalSeparator, maxFractionDigits }));

test('通貨の桁：USD・THB・EUR・GBP は2桁、JPY・KRW・TWD は0桁', () => {
  deepEqual(Object.fromEntries(CODES.map((c) => [c, decimalsOf(c)])), { USD: 2, KRW: 0, TWD: 0, THB: 2, EUR: 2, GBP: 2, JPY: 0 });
});

test('実機の再現：12.345 USD は保存へ流さない（丸めない）、12.34 USD はそのまま', () => {
  deepEqual(P('12.345', 2), { ok: false, error: 'tooManyDecimals', maxFractionDigits: 2 });
  deepEqual(P('12.34', 2), { ok: true, value: 12.34 });
  deepEqual(P('12.3', 2), { ok: true, value: 12.3 });
  deepEqual(P('12.', 2), { ok: true, value: 12 });
  deepEqual(P('12', 2), { ok: true, value: 12 });
  // 末尾の0は数えない。ただし「12.340」は桁区切りの形（前が1〜999・後がちょうど3桁）なので、金額欄では値にしない
  // （GX-18 決め D16。今までは 12.34。`12.3400` のように桁区切りの形でない物は今までどおり 12.34）
  deepEqual(P('12.340', 2), { ok: false, error: 'ambiguous' });
  deepEqual(P('12.3400', 2), { ok: true, value: 12.34 });
  deepEqual(P('12.0001', 2), { ok: false, error: 'tooManyDecimals', maxFractionDigits: 2 });
});

test('0桁の通貨（円・ウォン・台湾ドル）は小数を受け付けない（末尾の0だけなら整数）', () => {
  deepEqual(P('1200.5', 0), { ok: false, error: 'tooManyDecimals', maxFractionDigits: 0 });
  deepEqual(P('0.4', 0), { ok: false, error: 'tooManyDecimals', maxFractionDigits: 0 });
  deepEqual(P('1200.', 0), { ok: true, value: 1200 });
  deepEqual(P('1200.0', 0), { ok: true, value: 1200 });
  deepEqual(P('15000', 0), { ok: true, value: 15000 });
  // 「.」の地域で「1.980」は小数として読む形（桁区切りではない）→ 円では小数なので受け付けない（以前は 1.98 → 2円で保存され得た）
  deepEqual(P('1.980', 0), { ok: false, error: 'tooManyDecimals', maxFractionDigits: 0 });
});

test('既存の判定の順序は変えない：曖昧・不正・負・桁の多すぎは今までどおり（桁の上限より先）', () => {
  equal(P('4,825', 2).error, 'ambiguous');
  equal(P('12abc', 2).error, 'invalid');
  equal(P('-1.234', 2).error, 'negative');
  equal(P('', 2).error, 'empty');
  equal(P('123456789012345678', 2).error, 'tooPrecise');
  // 小数点が「,」の端末では「12,345」は小数として読む形 → USD では桁超過（曖昧ではない）
  equal(P('12,345', 2, ',').error, 'tooManyDecimals');
  deepEqual(P('12,34', 2, ','), { ok: true, value: 12.34 });
});

test('上限を渡さない時は今までと同じ値（レート・予算・既存の呼び出し）', () => {
  for (const s of ['12.345', '0.001', '1200.5', '4.825', '1', '0']) {
    deepEqual(parseNumberInput(s, { kind: 'amount', decimalSeparator: null }), { ok: true, value: parseFloat(s) }, s);
  }
  deepEqual(parseNumberInput('4.825', { kind: 'rate', decimalSeparator: null }), { ok: true, value: 4.825 });
});

test('1文字の入力：桁を超える文字は受け付けない。貼り付け・消す・桁を超えた値からの変更は受け付ける', () => {
  const o2 = { decimalSeparator: null, maxFractionDigits: 2 };
  const o0 = { decimalSeparator: null, maxFractionDigits: 0 };
  equal(acceptAmountTextChange('12.34', '12.345', o2), false);
  equal(acceptAmountTextChange('12.3', '12.34', o2), true);
  equal(acceptAmountTextChange('12', '12.', o2), true);
  equal(acceptAmountTextChange('12.34', '12.340', o2), true); // 末尾の0は値が同じ
  equal(acceptAmountTextChange('1200.', '1200.5', o0), false);
  equal(acceptAmountTextChange('1200', '1200.', o0), true);
  // 貼り付け（2文字以上の変化）は入れる（欄の下に理由を出す。黙って一部を捨てない）
  equal(acceptAmountTextChange('', '12.345', o2), true);
  // 消す
  equal(acceptAmountTextChange('12.345', '12.34', o2), true);
  // 桁を超えた値（貼り付け・読み取り・保存済み）から1文字足しても受け付ける（直せなくならない）
  equal(acceptAmountTextChange('12.345', '12.3456', o2), true);
  // 全選択からの1文字（selectTextOnFocus）は置き換え
  equal(acceptAmountTextChange('12.34', '5', o2), true);
  // 曖昧・不正は今までどおり入れて理由を出す
  equal(acceptAmountTextChange('4,82', '4,825', o2), true);
});

test('入れる通貨：順方向は現地通貨、逆換算・国内は基準通貨（キーボードと同じ通貨）', () => {
  equal(amountInputCurrency(false, 'JPY', 'USD'), 'USD');
  equal(amountInputCurrency(false, 'JPY', 'JPY'), 'JPY'); // 逆換算（基準通貨の円を入れる）
  equal(amountInputCurrency(true, 'JPY', 'USD'), 'JPY'); // 国内
  equal(amountInputCurrency(false, 'USD', 'XXX'), 'USD');
  equal(amountInputCurrency(false, 'JPY'), 'JPY');
  equal(amountInputDecimals(false, 'JPY', 'USD'), 2);
  equal(amountInputDecimals(false, 'JPY', 'KRW'), 0);
  equal(amountInputDecimals(false, 'JPY', 'TWD'), 0);
  equal(amountInputDecimals(false, 'JPY', 'JPY'), 0);
  // 基準通貨が円以外：キーボード（数字だけ）と小数の桁（0）が同じ通貨で決まる
  for (const home of CODES.filter((c) => c !== 'JPY')) {
    for (const input of CODES) {
      const integer = amountKeyboard(false, home, input).keyboardType === 'number-pad';
      equal(integer, amountInputDecimals(false, home, input) === 0, `${home} ${input}`);
    }
  }
});

test('桁の中の入力なら、保存する外貨額＝表示の額、円の額＝外貨額×レート（実機のハワイ 162円）', () => {
  const rate = 162;
  for (const text of ['12.34', '12.3', '12', '0.01', '99.99', '1234.56']) {
    const r = P(text, 2);
    ok(r.ok, text);
    const { foreignAmount, jpyAmount } = deriveEntryAmounts({ isJpyMode: false, rate, inputNum: r.value, isReverse: false, homeCurrency: 'JPY' });
    const saved = nativeHomeSaveValues({ baseCurrency: 'USD', manualRate: rate, foreignAmount, jpyAmount, homeCurrency: 'JPY' });
    // 外貨額は通貨の桁で丸めても変わらない（表示の $12.34 と保存値が同じ）
    equal(roundMoney(saved.foreignAmount, 'USD'), saved.foreignAmount, text);
    equal(formatMoney(saved.foreignAmount, 'USD'), `$${Number(text).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, text);
    // 円の額は外貨額×レート（表示はその四捨五入）
    equal(saved.jpyAmount, saved.foreignAmount * rate, text);
    equal(saved.rate, rate);
  }
  // 12.34 USD → 1999.08 → 表示 1,999円（実機の正しい側）
  equal(Math.round(P('12.34', 2).value * rate), 1999);
});

test('記録の編集：欄を触っていない時は桁を検査しない（過去の 12.345 の記録でメモ等の保存を止めない）', () => {
  // 画面は「元の文字列と同じなら上限を渡さない」
  deepEqual(parseEditAmountText('12.345', null).parsed, { ok: true, value: 12.345 });
  deepEqual(noReadings(parseEditAmountText('12.345', null, 2).parsed), { ok: false, error: 'tooManyDecimals', maxFractionDigits: 2 });
  equal(parseEditAmountText('12.345', null, 2).text, '');
  deepEqual(parseEditAmountText('12.34', null, 2), { parsed: { ok: true, value: 12.34 }, text: '12.34' });
});

test('換算タブ → カメラへ渡す金額は現地通貨の桁（0桁の通貨に小数を渡さない・監査 B1）', () => {
  // KRW の旅行（0.11）で逆換算 1000円 → 9090.909… ₩ → "9091"（以前は "9090.91" でカメラが桁超過になった）
  equal(amountTextForInput(1000 / 0.11, 'KRW'), '9091');
  equal(amountTextForInput(1000 / 4.8, 'TWD'), '208');
  equal(amountTextForInput(2000 / 162, 'USD'), '12.35');
  equal(amountTextForInput(10, 'EUR'), '10.00');
  equal(amountTextForInput(Number.NaN, 'USD'), '0.00');
  // 渡した文字列は、その通貨の金額欄でそのまま読める（桁超過・曖昧にならない）
  for (const code of CODES) {
    for (const v of [0.004, 0.5, 1, 9090.909090909091, 12.345679012345679, 123456.789]) {
      const text = amountTextForInput(v, code);
      const r = P(text, decimalsOf(code));
      ok(r.ok, `${code} ${v} ${text} ${JSON.stringify(r)}`);
      equal(r.value, roundMoney(v, code), `${code} ${v}`);
    }
  }
});

test('ちらつき防止の maxLength：桁が上限で小数の側にカーソルがある時だけ今の長さ（2026-12-02 実機）', async () => {
  const { amountInputMaxLength } = await import('./decimal-input.ts');
  const o2 = { decimalSeparator: null, maxFractionDigits: 2 };
  const o0 = { decimalSeparator: null, maxFractionDigits: 0 };
  // 実機の再現：12.34 の後に数字を打つ → 端末側で止める（打った数字を一瞬も出さない）
  equal(amountInputMaxLength('12.34', null, o2), 5);
  equal(amountInputMaxLength('12.34', { start: 5, end: 5 }, o2), 5);
  // 桁に余裕がある・整数の側にカーソル・範囲の選択（置き換え）は制限しない
  equal(amountInputMaxLength('12.3', null, o2), undefined);
  equal(amountInputMaxLength('12.34', { start: 1, end: 1 }, o2), undefined);
  equal(amountInputMaxLength('12.34', { start: 3, end: 5 }, o2), undefined);
  equal(amountInputMaxLength('', null, o2), undefined);
  equal(amountInputMaxLength('12', null, o2), undefined);
  // 0桁の通貨：「1200.」の後の数字は止める・「1200」は止めない
  equal(amountInputMaxLength('1200.', null, o0), 5);
  equal(amountInputMaxLength('1200', null, o0), undefined);
  // 既に桁を超えた値（貼り付け・保存済み）からは消して直せる（制限しない）
  equal(amountInputMaxLength('12.345', null, o2), undefined);
  // カーソルの位置が範囲外でも落ちない
  equal(amountInputMaxLength('12.34', { start: 99, end: 99 }, o2), 5);
  // acceptAmountTextChange と同じ判定：止める ⇔ 末尾に1を足すと受け付けない
  for (const text of ['', '0', '0.', '0.1', '0.12', '12.30', '1,98', '1,980', '4.825', '9.99']) {
    for (const maxFractionDigits of [0, 2]) {
      const o = { decimalSeparator: null, maxFractionDigits };
      equal(amountInputMaxLength(text, null, o) === text.length, !acceptAmountTextChange(text, `${text}1`, o), `${text} ${maxFractionDigits}`);
    }
  }
});

test('W-03：33通貨すべてで、入力欄の桁・キーボード・入力欄の文字列がその通貨の桁と一致する（0桁は数字だけ・小数点は2桁）', async () => {
  const { CURRENCY_CODES, CURRENCIES } = await import('../constants/currencies.ts');
  deepEqual(CURRENCY_CODES.slice(0, 7), CODES);
  for (const code of CURRENCY_CODES) {
    const d = CURRENCIES[code].decimals;
    equal(decimalsOf(code), d, code);
    equal(amountInputDecimals(true, code), d, `${code} 国内`);
    equal(amountInputDecimals(false, 'JPY', code), d, `${code} 順方向`);
    deepEqual(
      amountKeyboard(false, 'JPY', code),
      d === 0 ? { keyboardType: 'number-pad', inputMode: 'numeric' } : { keyboardType: 'decimal-pad', inputMode: 'decimal' },
      code,
    );
    // 桁の中の入力は読め、桁を超えた入力は断る（丸めない）
    deepEqual(P('12', d), { ok: true, value: 12 });
    if (d === 0) deepEqual(P('12.5', d), { ok: false, error: 'tooManyDecimals', maxFractionDigits: 0 }, code);
    else deepEqual(P('12.345', d), { ok: false, error: 'tooManyDecimals', maxFractionDigits: 2 }, code);
    equal(amountTextForInput(1234.5678, code), roundMoney(1234.5678, code).toFixed(d), code);
    equal(formatMoney(0, code).replace(/[^0-9.]/g, ''), d === 0 ? '0' : '0.00', code);
  }
});
