/**
 * OCR の門（W-02・設計書 `design/world-data-architecture-2026-12.md` §2-7・D-23）。
 *
 * 1. `ocrPriceReadingEnabled` は7通貨と GX-19 の 9 通貨だけ true（HKD は閉じている：設計 §9）。7通貨の解析の結果は門を入れる前と同じ（既存の `extract-prices*.test.mjs` が全件）
 * 2. 読み取りを有効にしていない通貨（表に無い・表にあっても有効でない）では、`extractPriceReadings`・`extractPriceCandidates`・
 *    `extractConfidentPriceCandidates` が空の配列（USD 型の解析に落とさない。`Rp25.000` を 25 と読まない）
 * 3. 静的：価格の解析を呼ぶ所（6ファイル・7か所）は、`extract-prices` の2つの関数の経由でだけ呼ぶ。門は `extractPriceReadings` の
 *    入口の1か所に置くので、これが保たれている限り全部の呼び手に効く（呼び手ごとの判定は要らない）
 * 4. 静的：メインカメラの案内（`camera.ocrUnsupported.*`）が13言語にあり、W-02 の区切りの下にだけある
 *
 * 実行: node --test src/utils/extract-prices-gate.test.mjs
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { register } from 'node:module';
import { test } from 'node:test';

// extract-prices.ts の dbg() が __DEV__ を参照するため、読み込み前に定義する
globalThis.__DEV__ = false;
register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const X = await import('./extract-prices.ts');
const C = await import('../constants/currencies.ts');

const SEVEN = ['USD', 'KRW', 'TWD', 'THB', 'EUR', 'GBP', 'JPY'];
/** 読み取りを有効にしている通貨（7通貨＋GX-19 の 16 通貨。HKD は閉じている：設計 §9。6 通貨は H-X74＝A で開いた。ZAR は控えめな形で開けた。CHF は監査の直しの後まで閉じる） */
const ENABLED = [...SEVEN, 'AUD', 'CAD', 'NZD', 'SGD', 'MXN', 'IDR', 'VND', 'MYR', 'PHP',
  'TRY', 'BRL', 'SEK', 'NOK', 'DKK', 'PLN', 'ZAR'];
/** 表に読み方は在るが、門は閉じたままの通貨（H-X74） */
const CLOSED = ['HKD', 'CHF', 'HUF', 'CZK', 'AED', 'SAR', 'EGP', 'CNY', 'INR', 'ILS'];
const srcRoot = path.resolve(import.meta.dirname, '..');
const readSrc = (rel) => fs.readFileSync(path.join(srcRoot, rel), 'utf8');

/** コメントを除く（コメントの中の関数名を呼び出しと数えない）。文字列の中の `//` は URL 程度なので気にしない */
const stripComments = (code) => code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(e.name) && !/\.d\.ts$/.test(e.name)) out.push(p);
  }
  return out;
}
const rel = (p) => path.relative(srcRoot, p).split(path.sep).join('/');

// ── 1. 門の判定 ─────────────────────────────────────────────────────────
test('ocrPriceReadingEnabled：有効な22通貨だけ true', () => {
  deepEqual([...X.OCR_PRICE_READING_CURRENCIES], ENABLED);
  for (const c of ENABLED) equal(X.ocrPriceReadingEnabled(c), true, c);
});

test('ocrPriceReadingEnabled：表に無い・大文字小文字の違い・文字列でない・組み込みの名前は false', () => {
  for (const c of [...CLOSED, 'usd', 'try', 'Usd', ' USD', 'USD ', '', '?', 'toString', '__proto__', 'constructor', 'hasOwnProperty']) {
    equal(X.ocrPriceReadingEnabled(c), false, JSON.stringify(c));
  }
  for (const c of [undefined, null, 0, 1, true, {}, [], ['USD'], Symbol('USD')]) {
    equal(X.ocrPriceReadingEnabled(c), false, String(typeof c));
  }
});

test('有効な通貨は通貨の表にある（表から通貨は消さない・INV-06）', () => {
  for (const c of X.OCR_PRICE_READING_CURRENCIES) ok(C.isCurrencyCode(c), c);
});

// ── 2. 門の中の挙動 ─────────────────────────────────────────────────────
// 7通貨ごとの見本（門を入れる前から読めていた形。結果が空にならないことの確認で、解析そのものは既存のテストが固定している）
const SAMPLES = {
  USD: ['$12.50', ['12.50']],
  KRW: ['₩5,000', ['5000']],
  TWD: ['NT$120', ['120']],
  THB: ['฿120', ['120']],
  EUR: ['€4.99', ['4.99']],
  GBP: ['£4.99', ['4.99']],
  JPY: ['¥298', ['298']],
};

test('有効な7通貨：門を通って今までどおりの候補が出る（既存の結果は変わらない）', () => {
  for (const [code, [text, expected]] of Object.entries(SAMPLES)) {
    deepEqual(X.extractPriceCandidates(text, code), expected, `${code} candidates`);
    deepEqual(X.extractConfidentPriceCandidates(text, code), expected, `${code} confident`);
    deepEqual(X.extractPriceReadings(text, code).map((r) => r.value), expected, `${code} readings`);
  }
});

test('既定の通貨（省略）は USD で、今までどおり読む', () => {
  deepEqual(X.extractPriceCandidates('$12.50'), ['12.50']);
  deepEqual(X.extractConfidentPriceCandidates('$12.50'), ['12.50']);
});

const GATED_TEXTS = [
  'Rp25.000', 'Rp 12.50', '25.000₫', 'Rp 25.000', '$12.50', '€4.99', '¥298', '₩5,000', '12,50 TL', 'R$ 19,90', '1.250,00 kr',
  'Total 12.50', '298', '12.99\n24.50', '',
];

test('有効でない通貨（CZK・HUF・AED ほか・表に無いコード）：3つの関数とも空の配列', () => {
  for (const code of [...CLOSED, 'XXX', 'usd', '', 'toString', '__proto__']) {
    for (const text of GATED_TEXTS) {
      deepEqual(X.extractPriceReadings(text, code), [], `readings ${code} ${JSON.stringify(text)}`);
      deepEqual(X.extractPriceCandidates(text, code), [], `candidates ${code} ${JSON.stringify(text)}`);
      deepEqual(X.extractConfidentPriceCandidates(text, code), [], `confident ${code} ${JSON.stringify(text)}`);
    }
  }
});

test('CZK：USD 型の解析なら候補が出る文字列でも、門で空になる（誤った価格の候補を出さない）', () => {
  // 門の効果の確認：同じ文字列を USD として読むと候補が出る（＝門が無ければ CZK にも USD 型の候補が出ていた）
  ok(X.extractPriceCandidates('Kč 12.50', 'USD').length > 0, 'USD 型の解析は候補を出す');
  deepEqual(X.extractPriceCandidates('Kč 12.50', 'CZK'), []);
  deepEqual(X.extractConfidentPriceCandidates('Kč 12.50', 'CZK'), []);
});

test('通貨の表に今ある通貨のうち、有効でない通貨は全部空（W-03 で表が増えても、W-20 が1通貨ずつ有効にするまで）', () => {
  const enabled = new Set(X.OCR_PRICE_READING_CURRENCIES);
  for (const code of C.CURRENCY_CODES) {
    if (enabled.has(code)) continue;
    deepEqual(X.extractPriceCandidates('Rp25.000 $12.50 €4.99', code), [], code);
    deepEqual(X.extractConfidentPriceCandidates('Rp25.000 $12.50 €4.99', code), [], code);
  }
});

// ── 3. 静的：価格の解析の入口は extract-prices の2つの関数だけ ───────────────────
test('静的：extract-prices.ts の export は、門を通る入口だけ（門を通らない解析を export しない）', () => {
  const code = stripComments(readSrc('utils/extract-prices.ts'));
  const exported = [...code.matchAll(/^export\s+(?:async\s+)?(?:function|const|let|class|type|interface)\s+([A-Za-z0-9_]+)/gm)].map((m) => m[1]).sort();
  deepEqual(exported, [
    'OCR_PRICE_READING_CURRENCIES',
    'PriceReading',
    'extractConfidentPriceCandidates',
    'extractMemoLines',
    'extractPriceCandidates',
    'extractPriceReadings',
    'ocrPriceReadingEnabled',
  ]);
  equal(/^export\s*\{/m.test(code), false, 'export { … } の形で足さない（上の一覧で見張る）');
});

test('静的：extractPriceReadings の最初の文が門で、extractPriceCandidates・extractConfidentPriceCandidates は extractPriceReadings だけを呼ぶ', () => {
  const code = stripComments(readSrc('utils/extract-prices.ts'));
  const body = (name) => {
    const m = new RegExp(`export function ${name}\\([^)]*\\)[^{]*\\{`).exec(code);
    ok(m, `${name} が見つからない`);
    let depth = 1;
    let i = m.index + m[0].length;
    const start = i;
    while (depth > 0 && i < code.length) {
      if (code[i] === '{') depth++;
      else if (code[i] === '}') depth--;
      i++;
    }
    return code.slice(start, i - 1);
  };
  ok(/^\s*if \(!ocrPriceReadingEnabled\(currency\)\) return \[\];/.test(body('extractPriceReadings')), '門が extractPriceReadings の最初の文');
  for (const name of ['extractPriceCandidates', 'extractConfidentPriceCandidates']) {
    const b = body(name);
    ok(/extractPriceReadings\(text, currency(?:, options)?\)/.test(b), `${name} は extractPriceReadings を呼ぶ`);
    equal(/\bextract(?:Jpy|Krw|Thb|Twd|Gbp|Eur)PriceCandidates\b/.test(b), false, `${name} は個別の解析を直接呼ばない`);
  }
  // 個別の解析（extractJpyPriceCandidates など）を呼ぶのは extractPriceReadings の中だけ
  const outside = code.replace(body('extractPriceReadings'), '');
  const calls = [...outside.matchAll(/(?<!function\s)\bextract(?:Jpy|Krw|Thb|Twd|Gbp|Eur)PriceCandidates\(/g)].length;
  equal(calls, 0, '個別の解析は extractPriceReadings の外から呼ばれない（function 宣言は数えない）');
});

/** 価格の解析を呼ぶ所（設計書 §2-7）。ファイル → 呼び出しの回数 */
const CALLERS = {
  'app/(tabs)/index.tsx': { extractPriceCandidates: 1 },
  'components/live-text/LiveTranslationCamera.tsx': { extractConfidentPriceCandidates: 1 },
  'components/live-text/PhotoTranslationPanel.tsx': { extractConfidentPriceCandidates: 1 },
  'components/live-text/SmartCameraLayer.tsx': { extractConfidentPriceCandidates: 1 },
  'hooks/use-photo-translation.ts': { extractPriceCandidates: 1 },
  'utils/ocr-benchmark.ts': { extractPriceCandidates: 2 },
};

/**
 * extract-prices を import する文（コメント除去後のソース）を全部拾う（D3）。
 * 形：import { a, b as c } from … / import X from … / import X, { a } from … / import type … / import * as ns from … / import X, * as ns from … / import(…)・require(…)
 * 戻り値の1件：{ default: 既定の import の名前|null, named: [名前（as の前）], aliased: [別名をつけた名前], namespace: 名前空間の名前|null, dynamic?: true }
 */
function parseExtractPricesImports(code) {
  const out = [];
  for (const m of code.matchAll(/import\s+(?:type\s+)?([^'";]*?)\s*from\s*['"][^'"]*extract-prices['"]/g)) {
    const clause = m[1].trim();
    const named = [];
    const aliased = [];
    let def = null;
    let namespace = null;
    const braces = /\{([^}]*)\}/.exec(clause);
    if (braces) {
      for (const raw of braces[1].split(',')) {
        const parts = raw.trim().replace(/^type\s+/, '').split(/\s+as\s+/);
        if (parts[0] === '') continue;
        named.push(parts[0]);
        if (parts.length > 1) aliased.push(parts[0]);
      }
    }
    const rest = clause.replace(/\{[^}]*\}/, '').trim().replace(/,\s*$/, '').replace(/^,\s*/, '');
    const ns = /^\*\s*as\s+([A-Za-z_$][\w$]*)$/.exec(rest);
    const both = /^([A-Za-z_$][\w$]*)\s*,\s*\*\s*as\s+([A-Za-z_$][\w$]*)$/.exec(rest);
    if (ns) namespace = ns[1];
    else if (both) { def = both[1]; namespace = both[2]; }
    else if (/^[A-Za-z_$][\w$]*$/.test(rest)) def = rest;
    out.push({ default: def, named, aliased, namespace });
  }
  // 動的 import・require でも抜けられない
  const dynamicCount = [...code.matchAll(/(?:\bimport|\brequire)\s*\(\s*['"][^'"]*extract-prices['"]\s*\)/g)].length;
  for (let i = 0; i < dynamicCount; i++) {
    out.push({ default: null, named: [], aliased: [], namespace: null, dynamic: true });
  }
  return out;
}

/** 名前の出現の回数（import の文は除く）。呼び出し形（name(…)）だけでなく、関数を値として渡す形（.map(name)・{ fn: name }）も数える（D3） */
function countNameOccurrences(code, name) {
  const withoutImports = code.replace(/import\s+(?:type\s+)?[^'";]*?\s*from\s*['"][^'"]*['"]\s*;?/g, '');
  return [...withoutImports.matchAll(new RegExp(`(?<![\\w$.])${name}(?![\\w$])`, 'g'))].length;
}

test('静的の検出器（D3）：import X, { … } の形・名前空間・動的 import・別名を拾い、関数を値として渡す形（名前の出現）も数える', () => {
  const imp = parseExtractPricesImports;
  deepEqual(imp("import { extractPriceCandidates, ocrPriceReadingEnabled } from '@/utils/extract-prices';"), [
    { default: null, named: ['extractPriceCandidates', 'ocrPriceReadingEnabled'], aliased: [], namespace: null },
  ]);
  deepEqual(imp("import { extractPriceCandidates as epc } from '@/utils/extract-prices';"), [
    { default: null, named: ['extractPriceCandidates'], aliased: ['extractPriceCandidates'], namespace: null },
  ]);
  deepEqual(imp("import X, { extractPriceCandidates } from '@/utils/extract-prices';"), [
    { default: 'X', named: ['extractPriceCandidates'], aliased: [], namespace: null },
  ]);
  deepEqual(imp("import X from '../utils/extract-prices';"), [{ default: 'X', named: [], aliased: [], namespace: null }]);
  deepEqual(imp("import type { PriceReading } from '@/utils/extract-prices';"), [{ default: null, named: ['PriceReading'], aliased: [], namespace: null }]);
  deepEqual(imp("import * as E from '@/utils/extract-prices';"), [{ default: null, named: [], aliased: [], namespace: 'E' }]);
  deepEqual(imp("import X, * as E from '@/utils/extract-prices';"), [{ default: 'X', named: [], aliased: [], namespace: 'E' }]);
  deepEqual(imp("const m = await import('@/utils/extract-prices');"), [{ default: null, named: [], aliased: [], namespace: null, dynamic: true }]);
  deepEqual(imp("import { a } from 'other-module';"), []);
  // 関数を値として渡す形：呼び出し形（name( ）だけを数えていた直す前は 0 になる
  equal(countNameOccurrences('texts.map(extractPriceCandidates)', 'extractPriceCandidates'), 1);
  equal(countNameOccurrences('const f = extractConfidentPriceCandidates;', 'extractConfidentPriceCandidates'), 1);
  equal(countNameOccurrences('run({ extract: extractPriceCandidates });', 'extractPriceCandidates'), 1);
  equal(countNameOccurrences('extractPriceCandidates(a); extractPriceCandidates(b);', 'extractPriceCandidates'), 2);
  // import の文の中の名前・別の名前の一部・プロパティ名は数えない
  equal(countNameOccurrences("import { extractPriceCandidates } from '@/utils/extract-prices';", 'extractPriceCandidates'), 0);
  equal(countNameOccurrences('myextractPriceCandidates(x); extractPriceCandidatesV2(y); obj.extractPriceCandidates', 'extractPriceCandidates'), 0);
});

test('静的：価格の解析を呼ぶ所は6ファイル・7か所で、extract-prices の2つの関数だけを呼ぶ（呼び出し形でも、関数を値として渡す形でも数える）', () => {
  const files = walk(srcRoot).filter((p) => !/\.test\.mjs$/.test(p) && rel(p) !== 'utils/extract-prices.ts');
  const found = {};
  let total = 0;
  for (const f of files) {
    const code = stripComments(fs.readFileSync(f, 'utf8'));
    // 価格の解析（extractPriceReadings）を extract-prices の外から呼ばない
    equal(/\bextractPriceReadings\b/.test(code), false, `${rel(f)} が extractPriceReadings を直接使っている`);
    const counts = {};
    for (const name of ['extractPriceCandidates', 'extractConfidentPriceCandidates']) {
      const n = countNameOccurrences(code, name);
      if (n > 0) counts[name] = n;
    }
    if (Object.keys(counts).length > 0) {
      found[rel(f)] = counts;
      total += Object.values(counts).reduce((a, b) => a + b, 0);
    }
  }
  deepEqual(found, CALLERS);
  equal(total, 7);
});

test('静的：呼び手は extract-prices から門を通る入口（と extractMemoLines・ocrPriceReadingEnabled）だけを import する', () => {
  const allowed = new Set(['extractPriceCandidates', 'extractConfidentPriceCandidates', 'extractMemoLines', 'ocrPriceReadingEnabled']);
  const files = walk(srcRoot).filter((p) => !/\.test\.mjs$/.test(p) && rel(p) !== 'utils/extract-prices.ts');
  let importers = 0;
  for (const f of files) {
    const code = stripComments(fs.readFileSync(f, 'utf8'));
    for (const imp of parseExtractPricesImports(code)) {
      importers++;
      for (const name of imp.named) ok(allowed.has(name), `${rel(f)} が extract-prices から ${name} を import している`);
      // 名前空間の import・default の import（import X, { … } の形を含む）・別名・動的 import で門の外へ抜けない（D3）
      equal(imp.default, null, `${rel(f)} の default の import`);
      equal(imp.namespace, null, `${rel(f)} の名前空間 import`);
      deepEqual(imp.aliased, [], `${rel(f)} が extract-prices の関数に別名をつけている`);
      ok(imp.dynamic !== true, `${rel(f)} の動的 import・require`);
    }
    // 再 export で門の外へ抜けない
    equal(/export\s*(?:\*|\{[^}]*\})\s*from\s*['"][^'"]*extract-prices['"]/.test(code), false, `${rel(f)} の再 export`);
  }
  equal(importers, 8, '価格の解析を import しているのは8ファイル（6つの呼び手 + ocr-fail-view.ts・translation-plan-core.ts が ocrPriceReadingEnabled だけを import する）');
});

// ── 4. メインカメラの案内 ───────────────────────────────────────────────
const LANGS = ['ja', 'en', 'ko', 'zh-Hans', 'zh-Hant', 'de', 'es', 'fr', 'id', 'it', 'pt', 'th', 'vi'];
const MARK_W02 = '// --- camera.ocrUnsupported (W-02) ---';
const MARK_W03 = '// --- currency (通貨名・currency.label.domestic) (W-03) ---';

test('辞書：camera.ocrUnsupported.title / desc が13言語にあり、W-02 の区切りの下（W-03 の区切りの前）だけにある', () => {
  for (const l of LANGS) {
    const text = readSrc(`i18n/dict/${l}.ts`);
    const a = text.indexOf(MARK_W02);
    const b = text.indexOf(MARK_W03);
    ok(a >= 0 && b > a, `${l}: 区切り`);
    const section = text.slice(a, b);
    const keys = [...text.matchAll(/'(camera\.ocrUnsupported\.[A-Za-z0-9_.]+)'\s*:/g)].map((m) => m[1]);
    deepEqual(keys, ['camera.ocrUnsupported.title', 'camera.ocrUnsupported.desc'], `${l}: キー`);
    for (const k of keys) ok(section.includes(`'${k}'`), `${l}: ${k} は区切りの中`);
  }
});

test('画面：メインカメラは、読み取りに使った通貨（ocrResult.currency）で、読み取りに対応していない通貨の時だけ案内を出し、「もう一度読み取る」を出さない（D1・D2）', () => {
  const code = stripComments(readSrc('app/(tabs)/index.tsx'));
  // 読み取りに使った通貨を結果に持たせる：抽出に渡した値と結果に入れる値が同じ（readCurrency）
  ok(/const readCurrency = currencyForDisplay;/.test(code));
  // U1b（GX-09）：旅行の現地通貨ではありえない通貨の印のある行は、抽出に渡す前に空白にする（読み取りに使った通貨は同じ readCurrency）
  ok(/prices: extractPriceCandidates\(blankForeignCurrencyLines\(raw, readCurrency\), readCurrency\),/.test(code));
  ok(/currency: readCurrency,/.test(code));
  ok((code.match(/currency: CurrencyCode\b/g) ?? []).length >= 2, 'ocrResult と候補の型に currency がある');
  // 案内の文とボタンの条件は、描くたびの currencyForDisplay ではなく ocrResult.currency
  equal(/ocrPriceReadingEnabled\(currencyForDisplay\)/.test(code), false, '描くたびの通貨で判定している');
  ok(/ocrFailView\(ocrResult\.currency\)\.unsupported \? t\('camera\.ocrUnsupported\.title'\) : t\('home\.ocrFail\.title'\)/.test(code));
  ok(/ocrFailView\(ocrResult\.currency\)\.unsupported \? t\('camera\.ocrUnsupported\.desc'\) : t\('home\.ocrFail\.desc'\)/.test(code));
  ok(/ocrFailView\(ocrResult\.currency\)\.showRescan && \(\s*<SecondaryButton\s+title=\{t\('home\.ocrFail\.rescan'\)\}/.test(code), '「もう一度読み取る」の条件');
  // 手入力・写真を残す導線は条件なしのまま
  ok(/title=\{t\('home\.ocrFail\.manual'\)\}/.test(code) && /title=\{t\('home\.ocrFail\.savePhoto'\)\}/.test(code));
});

test('案内の出し分け（ocrFailView）：有効な通貨は今までの文と「もう一度読み取る」あり・それ以外の通貨は対応外の案内でボタンなし', async () => {
  const { ocrFailView } = await import('./ocr-fail-view.ts');
  for (const c of ENABLED) deepEqual(ocrFailView(c), { unsupported: false, showRescan: true }, c);
  for (const c of C.CURRENCY_CODES) {
    if (ENABLED.includes(c)) continue;
    deepEqual(ocrFailView(c), { unsupported: true, showRescan: false }, c);
  }
  for (const c of [undefined, null, '', 'usd', 'toString', 5]) deepEqual(ocrFailView(c), { unsupported: true, showRescan: false }, String(c));
});
