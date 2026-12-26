/**
 * W-03：26通貨を表に足した後の確かめ（設計書 `design/world-data-architecture-2026-12.md` §2-1・§2-2・§2-3・§2-5・§2-6・§2-8）。
 * 1. 表：33通貨・並び（既存7＋アルファベット順の26）・追加の26通貨の値を §2-1 の表の値で固定
 * 2. 33通貨の丸め・最小単位・合計・書式の性質（0桁・2桁・3桁〈テストの間だけ差し込む〉。記号の位置・空白）
 * 3. §2-5 の静的テスト：記号と数を直接つなぐ書き方が `format.ts`・`money-core.ts` の外に無い／既存の書式の出力は golden と同じ
 * 4. `getCurrencyLabel`：H='JPY' の JPY の表示が13言語で W-03 の前の `currency.name.JPY` と同じ文字列
 * 5. 保存・DB の経路が追加の通貨の桁どおりに動く（既存の関数を変えずに）・表に無いコードは落とす・`currencyOf` を使わない
 * 6. 国旗の表の既存7行の固定（静的）と、その検査が変異で落ちること
 */
import { deepEqual, equal, ok, throws } from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const C = await import('./currencies.ts');
const M = await import('../utils/money-core.ts');
const F = await import('../utils/format.ts');
const HC = await import('../utils/home-currency-core.ts');
const SV = await import('../utils/save-values-core.ts');
const { DICTIONARIES } = await import('../i18n/dict/index.ts');
const { createTranslator, APP_LANGUAGES } = await import('../i18n/i18n-core.ts');

const NBSP = String.fromCharCode(0xa0);
const SEVEN = ['USD', 'KRW', 'TWD', 'THB', 'EUR', 'GBP', 'JPY'];
const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');

/** 設計書 §2-1 の表の値（コード → [アプリの桁, ISO の桁, 記号, 記号の位置, 地域]）。表の並び（アルファベット順）で書く */
const ADDED = {
  AED: [2, 2, 'AED', 'prefix', 'AE'],
  AUD: [2, 2, 'A$', 'prefix', 'AU'],
  BRL: [2, 2, 'R$', 'prefix', 'BR'],
  CAD: [2, 2, 'CA$', 'prefix', 'CA'],
  CHF: [2, 2, 'CHF', 'prefix', 'CH'],
  CNY: [2, 2, 'CN¥', 'prefix', 'CN'],
  CZK: [2, 2, 'Kč', 'suffix', 'CZ'],
  DKK: [2, 2, 'DKK', 'prefix', 'DK'],
  EGP: [2, 2, 'E£', 'prefix', 'EG'],
  HKD: [2, 2, 'HK$', 'prefix', 'HK'],
  HUF: [0, 2, 'Ft', 'suffix', 'HU'],
  IDR: [0, 2, 'Rp', 'prefix', 'ID'],
  ILS: [2, 2, '₪', 'prefix', 'IL'],
  INR: [2, 2, '₹', 'prefix', 'IN'],
  MXN: [2, 2, 'MX$', 'prefix', 'MX'],
  MYR: [2, 2, 'RM', 'prefix', 'MY'],
  NOK: [2, 2, 'NOK', 'prefix', 'NO'],
  NZD: [2, 2, 'NZ$', 'prefix', 'NZ'],
  PHP: [2, 2, '₱', 'prefix', 'PH'],
  PLN: [2, 2, 'zł', 'suffix', 'PL'],
  SAR: [2, 2, 'SAR', 'prefix', 'SA'],
  SEK: [2, 2, 'SEK', 'prefix', 'SE'],
  SGD: [2, 2, 'S$', 'prefix', 'SG'],
  TRY: [2, 2, '₺', 'prefix', 'TR'],
  VND: [0, 0, '₫', 'prefix', 'VN'],
  ZAR: [2, 2, 'R', 'prefix', 'ZA'],
};
const ADDED_CODES = Object.keys(ADDED);

// ─── 1. 表 ────────────────────────────────────────────────────────────────────

test('表：33通貨（既存7＋追加26）・先頭の7つは今の順・追加の26はコードのアルファベット順（§2-3・INV-06）', () => {
  equal(C.CURRENCY_CODES.length, 33);
  deepEqual(C.CURRENCY_CODES.slice(0, 7), SEVEN);
  deepEqual(C.CURRENCY_CODES.slice(7), ADDED_CODES);
  deepEqual([...ADDED_CODES].sort(), ADDED_CODES, '追加の26はアルファベット順');
  equal(C.FOREIGN_CURRENCY_CODES.length, 32);
  deepEqual(C.FOREIGN_CURRENCY_CODES, C.CURRENCY_CODES.filter((c) => c !== 'JPY'));
  equal(new Set(C.CURRENCY_CODES).size, 33);
});

test('追加の26通貨：桁・ISO の桁・記号・記号の位置・地域は設計書 §2-1 の表のとおり', () => {
  for (const [code, [decimals, iso, symbol, placement, region]] of Object.entries(ADDED)) {
    const c = C.CURRENCIES[code];
    deepEqual([c.code, c.decimals, c.isoMinorUnits, c.symbol, c.placement, c.region], [code, decimals, iso, symbol, placement, region], code);
    ok(c.name.length > 3, `${code} の英語名`);
    ok(Number(c.rateExampleJpy) > 0, `${code} の入力例`);
    ok(typeof c.flag === 'string' && c.flag !== '', `${code} の絵文字の旗（画像が無い通貨の予備）`);
  }
  // 位置が後ろなのは PLN・CZK・HUF だけ
  deepEqual(C.CURRENCY_CODES.filter((c) => C.CURRENCIES[c].placement === 'suffix'), ['CZK', 'HUF', 'PLN']);
  // アプリの桁が ISO と違うのは TWD（既存）・HUF・IDR（店頭は整数）。0桁は JPY・KRW・TWD・HUF・IDR・VND
  deepEqual(C.CURRENCY_CODES.filter((c) => C.CURRENCIES[c].decimals === 0), ['KRW', 'TWD', 'JPY', 'HUF', 'IDR', 'VND']);
  // 3桁の通貨は初回に入れない（§2-2）
  deepEqual(C.CURRENCY_CODES.filter((c) => C.CURRENCIES[c].decimals === 3 || C.CURRENCIES[c].isoMinorUnits === 3), []);
});

test('追加の26通貨の入力例：基準通貨が円なら表の例そのもの。円以外は比（有限の正の数）', () => {
  for (const code of ADDED_CODES) {
    equal(C.getRateInputExample(code), C.CURRENCIES[code].rateExampleJpy, code);
    equal(C.getRateInputExampleForHome(code, 'JPY'), C.CURRENCIES[code].rateExampleJpy, code);
    const ratio = Number(C.getRateInputExampleForHome(code, 'USD'));
    ok(Number.isFinite(ratio) && ratio > 0, `${code}/USD ${ratio}`);
  }
});

// ─── 2. 33通貨の性質 ──────────────────────────────────────────────────────────

test('33通貨：丸めは通貨の桁で、最小単位は整数、桁を超えた小数は書式に出ない', () => {
  for (const code of C.CURRENCY_CODES) {
    const d = C.CURRENCIES[code].decimals;
    for (const x of [0, 0.4, 0.5, 1, 1.005, 2.675, 12.345, 12.99, 1234.5678, 99999.995, 25000, 1234567.891]) {
      const minor = M.toMinorUnits(x, code);
      ok(Number.isInteger(minor), `${code} ${x}`);
      const rounded = M.roundMoney(x, code);
      equal(M.toMinorUnits(rounded, code), minor, `${code} ${x}: 丸めは冪等`);
      const text = M.formatMoney(x, code);
      const num = text.replace(/[^0-9.,]/g, '');
      const frac = num.includes('.') ? num.split('.')[1].length : 0;
      equal(frac, d, `${code} ${x} → ${text} の小数の桁`);
      equal(M.formatMoney(x, code), F.formatForeign(x, code), `${code} ${x}: formatMoney と formatForeign が同じ`);
    }
  }
});

test('33通貨：1件ずつ丸めて最小単位で足す（0.1 を10回＝1・桁より細かい額は桁で丸めてから足す）', () => {
  for (const code of C.CURRENCY_CODES) {
    const d = C.CURRENCIES[code].decimals;
    equal(M.sumMoney(Array(10).fill(0.1), code), d === 0 ? 0 : 1, code);
    equal(M.sumMoney([1.234, 1.234, 1.234], code), d === 0 ? 3 : 3.69, code);
  }
});

test('記号の位置・空白（§2-5 規則2）：前＋記号が文字で終わる時は U+00A0・後ろは数＋U+00A0＋記号。記号で終わる記号は空白なし', () => {
  equal(M.formatMoney(12.5, 'CHF'), `CHF${NBSP}12.50`);
  equal(M.formatMoney(25000, 'IDR'), `Rp${NBSP}25,000`);
  equal(M.formatMoney(12.5, 'MYR'), `RM${NBSP}12.50`);
  equal(M.formatMoney(12.5, 'ZAR'), `R${NBSP}12.50`);
  equal(M.formatMoney(12.5, 'SEK'), `SEK${NBSP}12.50`);
  equal(M.formatMoney(12.5, 'AED'), `AED${NBSP}12.50`);
  equal(M.formatMoney(1234.5, 'PLN'), `1,234.50${NBSP}zł`);
  equal(M.formatMoney(1234.5, 'CZK'), `1,234.50${NBSP}Kč`);
  equal(M.formatMoney(1234.5, 'HUF'), `1,235${NBSP}Ft`);
  equal(M.formatMoney(-1234.5, 'PLN'), `-1,234.50${NBSP}zł`);
  equal(M.formatMoney(-12.5, 'CHF'), `-CHF${NBSP}12.50`);
  equal(M.formatMoney(12.5, 'CNY'), 'CN¥12.50');
  equal(M.formatMoney(12.5, 'HKD'), 'HK$12.50');
  equal(M.formatMoney(12.5, 'BRL'), 'R$12.50');
  equal(M.formatMoney(12.5, 'EGP'), 'E£12.50');
  equal(M.formatMoney(25000, 'VND'), '₫25,000');
  equal(M.formatMoney(12.5, 'INR'), '₹12.50');
  // つなぐだけの関数：数の文字列は呼び手のまま（カレンダーの toLocaleString・OCR の文字列・toFixed を壊さない）
  equal(M.joinSymbolAndAmount(C.CURRENCIES.USD, '12.5'), '$12.5');
  equal(M.joinSymbolAndAmount(C.CURRENCIES.CHF, '12.5'), `CHF${NBSP}12.5`);
  equal(M.joinSymbolAndAmount(C.CURRENCIES.PLN, '12.5'), `12.5${NBSP}zł`);
  // 既存の7通貨の記号は、数との間に何も入らない（INV-07）
  for (const code of SEVEN) equal(M.joinSymbolAndAmount(C.CURRENCIES[code], '1'), `${C.CURRENCIES[code].symbol}1`, code);
  // 表に無いコードの仮の定義（コードの文字が記号）も落ちない
  equal(M.joinSymbolAndAmount(C.currencyOf('XYZ'), '5'), `XYZ${NBSP}5`);
});

test('縦軸の目盛り（formatAxisLabelsForHome）も同じ書式の関数を通る：後ろに付く通貨・空白の要る通貨', () => {
  deepEqual(F.formatAxisLabelsForHome(4, 'PLN'), { top: `4${NBSP}zł`, half: `2${NBSP}zł`, zero: `0${NBSP}zł` });
  deepEqual(F.formatAxisLabelsForHome(4, 'CHF'), { top: `CHF${NBSP}4`, half: `CHF${NBSP}2`, zero: `CHF${NBSP}0` });
  deepEqual(F.formatAxisLabelsForHome(40000, 'IDR'), { top: `Rp${NBSP}40,000`, half: `Rp${NBSP}20,000`, zero: `Rp${NBSP}0` });
  deepEqual(F.formatAxisLabelsForHome(15, 'USD'), { top: '$15', half: '$7.5', zero: '$0' });
});

// d=3：表に3桁の通貨は無いが、`money-core` が桁を引数で扱えることを、テストの間だけ KWD を差し込んで確かめる（W-01 の性質テストの続き）
test('d=3（差し込み）：記号が文字で終わる前置の記号は U+00A0 が入る', () => {
  equal(Object.prototype.hasOwnProperty.call(C.CURRENCIES, 'KWD'), false);
  C.CURRENCIES.KWD = { code: 'KWD', name: 'Kuwaiti Dinar', symbol: 'KD', decimals: 3, isoMinorUnits: 3, placement: 'prefix', rateExampleJpy: '490', region: 'KW', flag: '' };
  try {
    equal(M.formatMoney(1.2345, 'KWD'), `KD${NBSP}1.235`);
    equal(M.toMinorUnits(1.2345, 'KWD'), 1235);
    equal(M.sumMoney([0.0005, 0.0005], 'KWD'), 0.002);
  } finally {
    delete C.CURRENCIES.KWD;
  }
  equal(Object.prototype.hasOwnProperty.call(C.CURRENCIES, 'KWD'), false);
});

// ─── 3. §2-5 の静的テスト ─────────────────────────────────────────────────────

function sourceFiles(dirUrl, out = []) {
  for (const e of fs.readdirSync(dirUrl, { withFileTypes: true })) {
    const p = new URL(e.name + (e.isDirectory() ? '/' : ''), dirUrl);
    if (e.isDirectory()) {
      if (e.name === 'dict' || e.name === 'node_modules') continue;
      sourceFiles(p, out);
    } else if (/\.(ts|tsx)$/.test(e.name) && !/\.d\.ts$/.test(e.name)) out.push(p);
  }
  return out;
}
const SRC = new URL('../', import.meta.url);

/** 記号の直後に数の式が続く書き方（`.symbol}{`・`symbol}${`）。コメントは除く */
const DIRECT_JOIN = /\.symbol\}\{|symbol\}\$\{/;

test('静的（§2-5）：記号と数を直接つなぐ書き方が utils/format.ts・utils/money-core.ts の外に無い', () => {
  const offenders = [];
  for (const f of sourceFiles(SRC)) {
    const rel = f.pathname.split('/src/')[1];
    if (rel === 'utils/format.ts' || rel === 'utils/money-core.ts') continue;
    const code = fs.readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    if (DIRECT_JOIN.test(code)) offenders.push(rel);
  }
  deepEqual(offenders, []);
  // 検査が効いていること：6か所の元の書き方を渡すと見つかる
  for (const bad of ['{c.symbol}{item.foreign_amount}', '{c.symbol}{selectedPrice}', '`${symbol}${x}`', '{isSelected ? \'✓ \' : \'\'}{c.symbol}{p}']) {
    ok(DIRECT_JOIN.test(bad), bad);
  }
  // format.ts・money-core.ts の中でも、記号を直接つなぐのは joinSymbolAndAmount だけ
  const fmt = read('../utils/format.ts');
  ok(!DIRECT_JOIN.test(fmt.replace(/\/\*[\s\S]*?\*\//g, '')), 'format.ts は記号を直接つながない');
  ok(read('../utils/money-core.ts').includes('export function joinSymbolAndAmount'));
});

test('静的（§2-5）：6か所は joinSymbolAndAmount（または書式の関数）を通し、直さない所（入力欄の横の記号の札）はそのまま', () => {
  // G3b（2026-12-04）：数の文字は書式の関数（formatPlainAmount・formatFixed2Amount・formatDisplayNumberText）を通る。つなぐのは今も joinSymbolAndAmount
  const must = [
    ['../app/(tabs)/(records)/calendar/index.tsx', 'joinSymbolAndAmount(c, formatPlainAmount(item.foreign_amount))'],
    ['../app/(tabs)/index.tsx', 'joinSymbolAndAmount(c, formatDisplayNumberText(selectedPrice))'],
    ['../app/(tabs)/index.tsx', "{isSelected ? '✓ ' : ''}{joinSymbolAndAmount(c, formatDisplayNumberText(p))}"],
    ['../app/rate-setup.tsx', 'joinSymbolAndAmount(c, c.decimals > 0 ? formatFixed2Amount(amt) : formatPlainAmount(amt))'],
    ['../app/trip-create.tsx', "joinSymbolAndAmount(CURRENCIES[currency], '10')"],
  ];
  for (const [rel, text] of must) ok(read(rel).includes(text), `${rel}: ${text}`);
  // 直さない所（記号とコードだけを札として出す）
  ok(read('../app/(tabs)/converter.tsx').includes('`${currencyInfo.symbol} ${currency}`'));
  ok(read('../app/(tabs)/(records)/history/item-edit.tsx').includes('`${CURRENCIES[item.currency].symbol} ${item.currency}`'));
  ok(read('../app/(tabs)/index.tsx').includes('isReverse ? homeSymbol(homeCurrency) : c.symbol'));
});

test('既存の7通貨の書式の出力：記号の関数を通しても golden（W-03 の前）と同じ', () => {
  const golden = JSON.parse(read('./currencies-golden.json'));
  const amounts = golden.amounts.map(Number);
  for (const code of SEVEN) {
    deepEqual(amounts.map((x) => M.formatMoney(x, code)), golden.out[`formatMoney:${code}`], code);
    deepEqual(amounts.map((x) => F.formatForeign(x, code)), golden.out[`formatForeign:${code}`], code);
  }
});

// ─── 4. 通貨名のラベル ────────────────────────────────────────────────────────

/** W-03 の直前の辞書の `currency.name.JPY`（13言語。「国内」つき）。H='JPY' の JPY の表示はこれと1文字も変えない（§2-6） */
const OLD_JPY_LABEL = {
  de: 'Yen (Inland)',
  en: 'Yen (domestic)',
  es: 'Yen (nacional)',
  fr: 'Yen (national)',
  id: 'Yen (dalam negeri)',
  it: 'Yen (nazionale)',
  ja: '円（国内）',
  ko: '엔(국내)',
  pt: 'Iene (nacional)',
  th: 'เยน (ในประเทศ)',
  vi: 'Yên (trong nước)',
  'zh-Hans': '日元（国内）',
  'zh-Hant': '日圓（國內）',
};

test('getCurrencyLabel：H=JPY の JPY の表示は13言語とも W-03 の前の currency.name.JPY と同じ文字列', () => {
  deepEqual(Object.keys(OLD_JPY_LABEL).sort(), [...APP_LANGUAGES].sort());
  for (const lang of APP_LANGUAGES) {
    const t = createTranslator(DICTIONARIES, lang);
    equal(C.getCurrencyLabel('JPY', 'JPY', t), OLD_JPY_LABEL[lang], lang);
    // 素の名前は「国内」を含まない（訪日客の USD などにも付かない）
    ok(!/国内|國內|국내|domestic|Inland|nacional|national|dalam negeri|nazionale|ในประเทศ|trong nước/.test(C.getCurrencyName('JPY', t)), `${lang} の素の名前`);
  }
});

test('getCurrencyLabel：基準通貨と違う通貨は素の名前、同じ通貨は「国内」つき（どの通貨でも）', () => {
  for (const lang of APP_LANGUAGES) {
    const t = createTranslator(DICTIONARIES, lang);
    for (const code of C.CURRENCY_CODES) {
      const bare = C.getCurrencyName(code, t);
      ok(bare.trim() !== '', `${lang} ${code}`);
      equal(C.getCurrencyLabel(code, 'USD', t), code === 'USD' ? t('currency.label.domestic', { name: bare }) : bare, `${lang} ${code}`);
      if (code !== 'JPY') equal(C.getCurrencyLabel(code, 'JPY', t), bare, `${lang} ${code}`);
    }
    // 「国内」の形は今の値と同じ括弧（ko は空白なし・ja と zh は全角）
    equal(t('currency.label.domestic', { name: 'X' }), OLD_JPY_LABEL[lang].replace(C.getCurrencyName('JPY', t), 'X'), lang);
  }
});

test('通貨名：追加の26通貨が13言語ともあり、ja・en は設計書の名前。非 ja に仮名が混ざらない', () => {
  const ja = createTranslator(DICTIONARIES, 'ja');
  const en = createTranslator(DICTIONARIES, 'en');
  equal(ja('currency.name.CNY'), '人民元');
  equal(en('currency.name.CNY'), 'Chinese Yuan');
  equal(ja('currency.name.CHF'), 'スイスフラン');
  for (const lang of APP_LANGUAGES) {
    const t = createTranslator(DICTIONARIES, lang);
    for (const code of ADDED_CODES) {
      const name = t(`currency.name.${code}`);
      ok(typeof name === 'string' && name.trim() !== '' && name !== `currency.name.${code}`, `${lang} ${code}`);
      if (lang !== 'ja') ok(!/[぀-ヿ]/.test(name), `${lang} ${code}: 仮名が混ざっている`);
    }
  }
});

// ─── 5. 保存・DB の経路 ───────────────────────────────────────────────────────

test('保存の4つの値：追加の通貨（0桁 IDR・2桁 CHF・3桁 KWD〈差し込み〉）でも既存の保存の関数が通貨の桁で丸める', () => {
  C.CURRENCIES.KWD = { code: 'KWD', name: 'Kuwaiti Dinar', symbol: 'KD', decimals: 3, isoMinorUnits: 3, placement: 'prefix', rateExampleJpy: '490', region: 'KW', flag: '' };
  try {
    // 国内（基準通貨がその通貨）の入力は基準通貨の桁で丸める
    const d = (home, inputNum) => SV.deriveEntryAmounts({ isJpyMode: true, rate: 1, inputNum, isReverse: false, homeCurrency: home });
    deepEqual(d('IDR', 25000.6), { foreignAmount: 25001, jpyAmount: 25001 });
    deepEqual(d('CHF', 12.345), { foreignAmount: 12.35, jpyAmount: 12.35 });
    deepEqual(d('KWD', 1.2345), { foreignAmount: 1.235, jpyAmount: 1.235 });
    // 現地通貨が追加の通貨・基準通貨が円の旅行：保存する4つの値（通貨・現地の額・円の額・レート）
    const amounts = SV.deriveEntryAmounts({ isJpyMode: false, rate: 0.0095, inputNum: 25000, isReverse: false, homeCurrency: 'JPY' });
    const save = SV.nativeHomeSaveValues({ baseCurrency: 'IDR', manualRate: 0.0095, foreignAmount: amounts.foreignAmount, jpyAmount: amounts.jpyAmount, homeCurrency: 'JPY' });
    deepEqual(save, { currency: 'IDR', foreignAmount: 25000, jpyAmount: 25000 * 0.0095, rate: 0.0095 });
    // 基準通貨が追加の通貨（国内）：レート 1・額は基準通貨の額
    const dom = SV.nativeHomeSaveValues({ baseCurrency: 'CHF', manualRate: 0, foreignAmount: 12.35, jpyAmount: 12.35, homeCurrency: 'CHF' });
    deepEqual(dom, { currency: 'CHF', foreignAmount: 12.35, jpyAmount: 12.35, rate: 1 });
  } finally {
    delete C.CURRENCIES.KWD;
  }
});

test('基準通貨の合計の経路：0桁（IDR・HUF・VND）は今の SQL の経路、2桁の追加の通貨は最小単位の経路', () => {
  for (const code of C.CURRENCY_CODES) {
    const frac = HC.fractionalHomeCurrency(code);
    equal(frac, C.CURRENCIES[code].decimals > 0 ? code : null, code);
  }
  for (const code of ['IDR', 'HUF', 'VND']) equal(HC.budgetUnitsForHome(code), undefined, code);
  for (const code of ['CHF', 'PLN', 'CNY']) ok(HC.budgetUnitsForHome(code) != null, code);
  // CHF の合計：1件ずつ丸めて最小単位で足す（0.1 を10回＝1）
  const rows = Array.from({ length: 10 }, () => ({ jpy_amount: 0.1, is_purchased: 1 }));
  equal(HC.budgetTotalsForHome(rows, 'CHF').purchasedTotalJpy, 1);
});

test('normalizeHomeCurrency：33通貨を通し、表に無い値は今までどおり JPY', () => {
  for (const c of C.CURRENCY_CODES) equal(HC.normalizeHomeCurrency(c), c, c);
  for (const v of [null, undefined, '', ' ', 'jpy', 'cny', 'Usd', 'CNY ', ' CNY', 'XXX', 'XTS', 'XYZ', 'KWD', 'toString', 'constructor', '__proto__', 0, 1, true, {}, []]) {
    equal(HC.normalizeHomeCurrency(v), 'JPY', String(v));
  }
  // 旅行の基準通貨：追加の通貨の旅行は国内の判定もその通貨で
  equal(HC.tripHomeCurrency({ target_currency: 'CNY' }), 'CNY');
  equal(HC.tripHomeCurrency({ target_currency: 'XXX' }), 'JPY');
  equal(HC.isDomesticTrip({ base_currency: 'CNY', target_currency: 'CNY' }), true);
  equal(HC.isDomesticTrip({ base_currency: 'CNY', target_currency: 'JPY' }), false);
});

test('静的：currencyOf（表に無いコードの仮の定義・桁2）は保存・丸め・DB の経路で使わない（表に無いコードは isCurrencyCode で先に落とす）', () => {
  const offenders = [];
  const targets = [new URL('../utils/money-core.ts', import.meta.url), new URL('../utils/save-values-core.ts', import.meta.url)];
  for (const f of sourceFiles(new URL('../db/', import.meta.url))) targets.push(f);
  for (const f of targets) {
    const code = fs.readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    if (/\bcurrencyOf\b/.test(code)) offenders.push(f.pathname.split('/src/')[1]);
  }
  deepEqual(offenders, []);
  ok(targets.length >= 3);
  // 検査が効くこと
  ok(/\bcurrencyOf\b/.test("import { currencyOf } from '@/constants/currencies';"));
});

// ─── 6. 国旗の表の既存7行（静的） ─────────────────────────────────────────────

const EXPECTED_FLAGS = { USD: 'us.png', KRW: 'kr.png', TWD: 'tw.png', THB: 'th.png', EUR: 'eu.png', GBP: 'gb.png', JPY: 'jp.png' };

/** `flags.ts` の本文から「コード → PNG のファイル名」の行を読む（コメントは除く） */
function flagRows(source) {
  const body = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const rows = {};
  for (const m of body.matchAll(/^\s*([A-Z]{3}):\s*require\('@\/assets\/flags\/([a-z0-9-]+\.png)'\)/gm)) rows[m[1]] = m[2];
  return rows;
}
/** 既存7通貨の行が今の対応のまま全部あることを確かめる（足りない・取り違えがあれば投げる） */
function assertSevenFlagRows(source) {
  const rows = flagRows(source);
  for (const [code, file] of Object.entries(EXPECTED_FLAGS)) {
    if (rows[code] !== file) throw new Error(`${code} の国旗は ${file} のはず（今：${rows[code] ?? '行が無い'}）`);
  }
}

test('国旗の表（constants/flags.ts）：既存7通貨の行が今の PNG のまま・PNG のファイルが実在する', () => {
  const source = read('./flags.ts');
  assertSevenFlagRows(source);
  deepEqual(Object.keys(flagRows(source)).slice(0, 7), SEVEN);
  for (const file of Object.values(EXPECTED_FLAGS)) ok(fs.existsSync(new URL(`../../assets/flags/${file}`, import.meta.url)), file);
});

test('国旗の表の検査は、行を消す・取り違える変異で落ちる（本文の文字列に細工して検査の関数へ渡す）', () => {
  const source = read('./flags.ts');
  // 行を消す
  for (const code of SEVEN) {
    const mutated = source.replace(new RegExp(`^\\s*${code}: require\\([^\\n]*\\n`, 'm'), '');
    ok(mutated !== source, `${code} の行を消せた`);
    throws(() => assertSevenFlagRows(mutated), new RegExp(`${code} の国旗`), `${code} の行を消すと落ちる`);
  }
  // 取り違える（KRW を us.png に・JPY を kr.png に）
  throws(() => assertSevenFlagRows(source.replace("KRW: require('@/assets/flags/kr.png')", "KRW: require('@/assets/flags/us.png')")), /KRW の国旗/);
  throws(() => assertSevenFlagRows(source.replace("JPY: require('@/assets/flags/jp.png')", "JPY: require('@/assets/flags/kr.png')")), /JPY の国旗/);
  // コメントの中の行は数えない
  throws(() => assertSevenFlagRows(source.replace("JPY: require('@/assets/flags/jp.png') as number,", "// JPY: require('@/assets/flags/jp.png') as number,")), /JPY の国旗/);
});

test('カレンダーの日のセル：画像のある通貨は今までどおり画像の経路（flagImage != null の分岐）を通る', () => {
  const cal = read('../app/(tabs)/(records)/calendar/index.tsx');
  ok(cal.includes('const flagImage = flagCurrency != null ? FLAG_IMAGES[flagCurrency] : undefined;'));
  ok(cal.includes('{flagImage != null ? ('));
  ok(cal.includes('source={flagImage}'));
});
