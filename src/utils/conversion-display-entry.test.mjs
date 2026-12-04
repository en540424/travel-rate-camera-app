/**
 * 換算の表示の入口（GX-09 U1・設計書 §6-4・INV-GX09-09）。スマートカメラ・翻訳タブ（写真翻訳・カメラ翻訳）は、
 * 換算を出すかどうかを `planConversionDisplay` の1か所で決め、表示の文字列は `conversion-display-core.ts` の純粋関数
 * （`conversionText`・`conversionListTitle`・`formatConversionRateLine`・`smartCameraToggleLabels`）が作る。
 * 画面・部品はその出力を出すだけで、額・レート・「約」・通貨コードを自分で組み立てない。円の記号の直書き・円だけを前提にした門（W-05 の仮の止め）は無い。
 *
 * 検査は2種類：
 * - 出力の試験：表示の文字列は `conversion-display.test.mjs`（純粋関数の出力）が確かめる
 * - 配線の試験（ここ）：画面のソースにコメントを除いた正規表現を当てる。「正しい呼び出しがある」だけでなく、
 *   「換算の表示のために直接呼ばない」「通貨コードを直書きしない」「換算を出す式の数が増えていない」を数えて固定する（言い換えで抜けないため）
 *   ソースは CRLF を LF に揃えて読む（作業フォルダーの改行に左右されない）
 *
 * 守れない範囲（これ以上は足さない）：ここは文字列の検査なので、**型も tsc も通る意味の同じ書き換え**のすべては止められない。
 * 止める物：直接呼び・コードの直書き・式の数・「約」のキー・`t` を包み直す／別名にする形・props の受け直し（`conversion: x`）・
 * 部品の中で `conversion` を作り直す形（`const conversion`・`conversion =`・分割代入）・`Object.assign(`・`conversion.x = …` の代入・`conversion as` の型の言い換え・
 * `useT` の import の別名と同じ名前の再定義。
 * 止められない物：別のファイルに作った包みを import して通す形・props 全体を展開して作り直す形（`{ ...props }`）・高階の部品・
 * 換算の面（`row`・`price`）の値を描く直前で書き換える形・`structuredClone`・スプレッドでの複製後の書き換え・動的な代入（`conversion[key] = …`は止めるが、`Reflect.set(` などは止めない）。
 * その範囲は、出力の試験（`conversion-display.test.mjs`）と、画面の検品・実機確認で見る。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const SRC = fileURLToPath(new URL('..', import.meta.url));
const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const strip = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/.*$/gm, '');
const count = (src, re) => (src.match(re) ?? []).length;

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx|mjs)$/.test(name)) out.push(p);
  }
  return out;
}

/** 換算の表示を出す画面・部品（ここでは換算の文字列を組み立てない） */
const SURFACE_FILES = [
  '../components/live-text/SmartCameraLayer.tsx',
  '../components/live-text/LiveTranslationCamera.tsx',
  '../components/live-text/PhotoTranslationPanel.tsx',
  '../components/live-text/translation-price-format.ts',
  '../components/camera/CameraPreview.native.tsx',
  '../components/camera/CameraPreview.tsx',
  '../components/camera/CameraPreview.web.tsx',
  '../app/(tabs)/translation.tsx',
];

test('門の置き換え：円だけを前提にした門・翻訳タブの旧い換算の関数と型は src に無い', () => {
  // 名前は連結で作る（この試験自身が検索に当たらないように）
  const gone = ['yenOnly' + 'ConversionEnabled', 'resolveTrip' + 'PriceConversion', 'TripPrice' + 'Conversion', 'TranslationPrice' + 'Conversion'];
  const hits = [];
  for (const p of walk(SRC)) {
    const text = readFileSync(p, 'utf8');
    for (const name of gone) if (text.includes(name)) hits.push(`${relative(SRC, p).split(sep).join('/')}:${name}`);
  }
  deepEqual(hits, []);
});

test('入口1（スマートカメラ・index.tsx）：換算は planConversionDisplay を通り、基準通貨は生の target_currency、レートは保存と同じ rate', () => {
  const screen = strip(read('../app/(tabs)/index.tsx'));
  ok(/import \{ planConversionDisplay, shownConversion \} from '@\/utils\/conversion-display-core'/.test(screen));
  ok(/const smartCameraConversion = shownConversion\(\s*planConversionDisplay\(\s*\{\s*local: currencyForDisplay,\s*homeRaw: activeTrip \? activeTrip\.target_currency : undefined,\s*rate,\s*rateAxis: activeTrip \? 'trip' : 'jpy_table',\s*\},\s*currencyForDisplay,\s*\),\s*\);/.test(screen), 'smartCameraConversion の組み立て');
  ok(/conversion: smartCameraWiring\.showConversion \? smartCameraConversion : null,/.test(screen), 'smartCamera の conversion（値札を読めない通貨は null・INV-GX09-08b）');
  ok(!/conversionRate/.test(screen), '旧い conversionRate が残っている');
  // 正規化済みの homeCurrency を homeRaw に渡さない（読めない値を円と読んで出さないため）
  ok(!/homeRaw: homeCurrency/.test(screen));
});

test('入口1（カメラ部品）：層へ渡すのは保存用の rate でなく、門を通った conversion', () => {
  const cam = strip(read('../components/camera/CameraPreview.native.tsx'));
  ok(/conversion=\{smartCamera\.conversion\}/.test(cam), 'CameraPreview.native');
  ok(!/<SmartCameraLayer[\s\S]*?\brate=\{/.test(cam), '保存用の rate を層へ渡している');
  ok(/conversion: ShownConversion \| null;/.test(cam));
  for (const rel of ['../components/camera/CameraPreview.tsx', '../components/camera/CameraPreview.web.tsx']) {
    ok(/conversion: ShownConversion \| null;/.test(strip(read(rel))), rel);
    ok(!/conversionRate/.test(read(rel)), rel);
  }
});

test('入口1（層）：換算の行は home が null なら出さない・文は conversionText の出力・切り替えの文言は smartCameraToggleLabels', () => {
  const layer = strip(read('../components/live-text/SmartCameraLayer.tsx'));
  ok(/conversion: ShownConversion \| null;/.test(layer));
  ok(/home: conversionText\(entry\.amount, conversion, 'smartCamera', t\),/.test(layer), 'スマートカメラの面');
  ok(/\{row\.home != null && \(\s*<ThemedText style=\{row\.home\.resolved \? styles\.jpy : styles\.noRate\} numberOfLines=\{1\}>\s*\{row\.home\.text\}\s*<\/ThemedText>\s*\)\}/.test(layer), '換算の行が home != null の中に無い');
  ok(/const labels = smartCameraToggleLabels\(conversion, plan != null\);/.test(layer));
  ok(/accessibilityLabel=\{t\(labels\.a11y, labels\.params\)\}/.test(layer));
  ok(/\{enabled \? t\(labels\.on, labels\.params\) : t\(labels\.off, labels\.params\)\}/.test(layer));
  ok(/\{t\(labels\.hint, labels\.params\)\}/.test(layer));
  ok(!/t\('smartCamera\.(toggle|hint)/.test(layer), '文言のキーの直書き');
});

test('入口2（翻訳タブ）：translation.tsx の換算は planConversionDisplay を通り、依存に基準通貨がある。写真翻訳・カメラ翻訳へ同じ結果を渡す', () => {
  const screen = strip(read('../app/(tabs)/translation.tsx'));
  ok(/const tripTargetCurrency = activeTrip\?\.target_currency;/.test(screen), '生の target_currency');
  ok(/const conversion = useMemo\(\s*\(\) =>\s*tripCurrency == null\s*\?\s*null\s*:\s*shownConversion\(\s*planConversionDisplay\(\s*\{ local: tripCurrency, homeRaw: tripTargetCurrency, rate: tripRate, rateAxis: 'trip' \},\s*tripCurrency,\s*\),\s*\),\s*\[tripCurrency, tripRate, tripTargetCurrency\],\s*\);/.test(screen), 'useMemo の中身と依存');
  ok(/priceCurrency: conversion\?\.local \?\? null,/.test(screen));
  ok(/<PhotoTranslationPanel[\s\S]*?conversion=\{conversion\}/.test(screen));
  ok(/<LiveTranslationCamera[\s\S]*?conversion=\{conversion\}/.test(screen));
  ok(!/homeCurrency=/.test(screen) && !/priceConversion/.test(screen));
});

test('入口3（カメラ翻訳）：レートの行・見出し・換算の文は純粋関数の出力。通貨コードも円のレートの書式も部品に無い', () => {
  const cam = strip(read('../components/live-text/LiveTranslationCamera.tsx'));
  ok(/conversion: ShownConversion \| null;/.test(cam));
  ok(/<ThemedText style=\{styles\.listRate\}>\{formatConversionRateLine\(conversion, rateLabels\)\}<\/ThemedText>/.test(cam), 'レートの行');
  ok(/<ThemedText style=\{styles\.listTitle\}>\s*\{conversionListTitle\(conversion, t\)\}\s*<\/ThemedText>/.test(cam), '見出し');
  ok(/formatTranslationPrice\(amount, conversion, 'liveTranslation', t\)/.test(cam), 'カメラ翻訳の面');
  ok(/const currency = conversion\.local;/.test(cam), '価格の抽出に渡す通貨は conversion.local');
});

test('写真翻訳・価格の組み立て：換算の文は純粋関数の出力（「約」・括弧を部品に書かない）', () => {
  const fmt = strip(read('../components/live-text/translation-price-format.ts'));
  ok(/home: conversionText\(amount, conversion, surface, tr\) as ConversionText,/.test(fmt));
  const panel = strip(read('../components/live-text/PhotoTranslationPanel.tsx'));
  ok(/formatTranslationPrice\(amount, conversion, 'photo', t\)/.test(panel), '写真翻訳の面');
  ok(/<ThemedText style=\{price\.home\.resolved \? styles\.priceJpy : styles\.priceNoRate\}>\{price\.home\.text\}<\/ThemedText>/.test(panel));
  ok(/conversion: ShownConversion \| null;/.test(panel));
});

// ─── 否定の検査（言い換えで抜けない・検品 U1-1） ─────────────────────────────────

test('否定1：換算を出す画面・部品は、額・レートの書式の関数を直接呼ばない（許す呼び出しは 0 で固定）', () => {
  const banned = ['formatHomeAmount(', 'formatTripRate(', 'formatJpy(', 'formatRate(', 'formatConversionAmount(', 'convert(', 'homeSymbol(', 'formatHome'];
  const hits = [];
  for (const rel of SURFACE_FILES) {
    const code = strip(read(rel));
    for (const name of banned) if (code.includes(name)) hits.push(`${rel}:${name}`);
    // '@/utils/format'・'@/utils/currency' から取る名前は formatForeign（現地通貨の書式）だけ
    for (const m of code.matchAll(/import\s*\{([^}]*)\}\s*from\s*'@\/utils\/(format|currency)'/g)) {
      deepEqual(m[1].split(',').map((s) => s.trim()).filter(Boolean).filter((s) => s !== 'type RateLabels'), ['formatForeign'], `${rel}: ${m[0]}`);
    }
  }
  deepEqual(hits, []);
  // index.tsx のスマートカメラの組み立て（smartCameraConversion〜cameraPreview の手前）にも無い
  const index = strip(read('../app/(tabs)/index.tsx'));
  const block = index.slice(index.indexOf('const smartCameraConversion'), index.indexOf('const cameraPreview'));
  ok(block.length > 200 && block.length < 3000, `ブロックの切り出し ${block.length}`);
  for (const name of [...banned, 'approxJpy', 'rateUnset']) equal(block.includes(name), false, `index スマートカメラの組み立て:${name}`);
  // index.tsx 全体の、換算の書式の関数の呼び出し数（メインカメラの保存の画面の既存の呼び出し。スマートカメラの換算が増やしていない）
  equal(count(index, /formatHomeAmount\(/g), 7, 'index.tsx の formatHomeAmount( の数');
  equal(count(index, /formatTripRate\(/g), 3, 'index.tsx の formatTripRate( の数');
  equal(count(index, /formatJpy\(|formatRate\(/g), 0);
});

test('否定2：換算を出す画面・部品に通貨コードの直書き（\'JPY\'・"USD" など）が無い。基準通貨は conversion.home・現地通貨は conversion.local から読む', () => {
  // 対応する33通貨のコードすべて（この試験は hook を登録しないので表を import せず、数を equal で固定する）
  const codes = ['AED', 'AUD', 'BRL', 'CAD', 'CHF', 'CNY', 'CZK', 'DKK', 'EGP', 'EUR', 'GBP', 'HKD', 'HUF', 'IDR', 'ILS', 'INR', 'JPY', 'KRW', 'MXN', 'MYR', 'NOK', 'NZD', 'PHP', 'PLN', 'SAR', 'SEK', 'SGD', 'THB', 'TRY', 'TWD', 'USD', 'VND', 'ZAR'];
  equal(codes.length, 33);
  const re = new RegExp(`['"\`](?:${codes.join('|')})['"\`]`);
  const hits = [];
  for (const rel of SURFACE_FILES) if (re.test(strip(read(rel)))) hits.push(rel);
  deepEqual(hits, []);
  const index = strip(read('../app/(tabs)/index.tsx'));
  const block = index.slice(index.indexOf('const smartCameraConversion'), index.indexOf('const cameraPreview'));
  equal(re.test(block), false, 'index.tsx のスマートカメラの組み立てに通貨コードの直書き');
});

test('否定3：換算の文字列を作るキー・「約」は純粋関数（core）の1か所だけ。画面・部品は辞書のキーも「約」も書かない', () => {
  const keys = ['smartCamera.approxJpy', 'photoTranslation.price.jpyWrap', 'photoTranslation.price.noRate', 'converter.rateUnset', 'liveTranslation.list.prices', 'liveTranslation.list.pricesHome'];
  const hits = [];
  for (const rel of SURFACE_FILES) {
    const code = strip(read(rel));
    for (const key of keys) if (code.includes(key)) hits.push(`${rel}:${key}`);
    // 「約」（や「円」）を文字列として持たない
    if (/['"`][^'"`\n]*[約円][^'"`\n]*['"`]/.test(code)) hits.push(`${rel}:約・円の直書き`);
  }
  deepEqual(hits, []);
  const core = strip(read('./conversion-display-core.ts'));
  equal(count(core, /smartCamera\.approxJpy/g), 1, '「約」のキーは core の1か所');
  equal(count(core, /photoTranslation\.price\.jpyWrap/g), 1);
  equal(/[約円]/.test(core), false, 'core にも「約」「円」を書かない（辞書のキーで出す）');
});

test('否定4：換算を出す式の数を固定する（増えたら落ちる。増やす時はここと設計書を直す）', () => {
  const layer = strip(read('../components/live-text/SmartCameraLayer.tsx'));
  const live = strip(read('../components/live-text/LiveTranslationCamera.tsx'));
  const photo = strip(read('../components/live-text/PhotoTranslationPanel.tsx'));
  // 換算の文を作る呼び出し
  equal(count(layer, /conversionText\(/g), 1, 'SmartCameraLayer');
  equal(count(live, /formatTranslationPrice\(/g), 1, 'LiveTranslationCamera');
  equal(count(photo, /formatTranslationPrice\(/g), 1, 'PhotoTranslationPanel');
  equal(count(live + photo, /conversionText\(/g), 0, '翻訳タブの2つは formatTranslationPrice 経由だけ');
  // 換算の文を画面へ出す式（.home.text）
  equal(count(layer, /\.home\.text/g), 1, 'SmartCameraLayer の出す式');
  equal(count(live, /\.home\.text/g), 2, 'LiveTranslationCamera の出す式（帯と一覧）');
  equal(count(photo, /\.home\.text/g), 1, 'PhotoTranslationPanel の出す式');
  // 出す式は文字列をそのまま出す形（加工して出さない）
  equal(count(layer, /\{row\.home\.text\}/g), 1);
  equal(count(live, /\{row\.home\.text\}/g), 2);
  equal(count(photo, /\{price\.home\.text\}/g), 1);
  // 換算の値（home）を触る式の数
  equal(count(layer, /\brow\.home\b/g), 3, 'SmartCameraLayer：!= null・resolved・text');
  equal(count(live, /\brow\.home\b/g), 4, 'LiveTranslationCamera：resolved・text × 2');
  equal(count(photo, /\bprice\.home\b/g), 2, 'PhotoTranslationPanel：resolved・text');
  // 換算の行の見た目の style（換算の行をもう1つ足すと増える）
  equal(count(layer, /styles\.jpy\b|styles\.noRate\b/g), 2);
  equal(count(live, /styles\.priceStripJpy\b|styles\.priceStripNoRate\b|styles\.priceListJpy\b|styles\.priceListNoRate\b/g), 4);
  equal(count(photo, /styles\.priceJpy\b|styles\.priceNoRate\b/g), 2);
  // レートの行・見出し
  equal(count(live, /formatConversionRateLine\(/g), 1);
  equal(count(live, /conversionListTitle\(/g), 1);
  for (const [name, code] of [['layer', layer], ['photo', photo]]) equal(/formatConversionRateLine\(|conversionListTitle\(/.test(code), false, name);
  // 換算の行を「出さない」条件が付いている（条件の外に出していない）
  ok(/\{conversion != null && priceRows\.length > 0 && \(\s*<View style=\{styles\.listCard\}>/.test(live), 'カメラ翻訳の一覧の条件');
  ok(/\{conversion != null && amounts\.length > 0 && \(\s*<PriceLine/.test(photo), '写真翻訳の条件');
});

test('保存の経路・DB には触れない：新しい core は保存・DB・画面・ネイティブを import しない（INV-GX09-02）', () => {
  const core = read('./conversion-display-core.ts');
  const imports = [...core.matchAll(/^import[^;]*?from '([^']+)';/gm)].map((m) => m[1]).sort();
  deepEqual(imports, ['@/constants/currencies', '@/i18n/dict/index', '@/utils/currency', '@/utils/format'].sort());
  equal(/use-history|save-values-core|@\/db|fx-service|react-native|expo-/.test(strip(core)), false);
  // 表示の関数を保存の流れが呼んでいない
  for (const rel of ['../hooks/use-history.ts', '../hooks/use-history-core.ts', './save-values-core.ts']) {
    equal(read(rel).includes('conversion-display-core'), false, rel);
  }
});

// ─── N-2：文字の並びを変えずに中身を替える形（`t` を包む・props を受け直して影の変数にする）を止める ─────────────

/** 換算の表示を描く部品（`t` と `conversion` を使う）と、`const t = useT();` の数 */
const RENDERING_COMPONENTS = [
  ['../components/live-text/SmartCameraLayer.tsx', 1],
  ['../components/live-text/LiveTranslationCamera.tsx', 1],
  ['../components/live-text/PhotoTranslationPanel.tsx', 2],
  ['../components/camera/CameraPreview.native.tsx', 1],
];

/** 部品のソース（コメント除去済み）の書き換えを見つける。見つかった形の名前の配列（空なら無い） */
function rewriteFindings(code, expectedTCount) {
  const found = [];
  // (a) `t`：宣言は `const t = useT();` だけ（包み直し・別名・再代入・ほかの useT の呼び出しが無い）
  const declCount = count(code, /\b(?:const|let|var)\s+t\b/g);
  const exactCount = count(code, /\bconst t = useT\(\);/g);
  if (exactCount !== expectedTCount || declCount !== exactCount) found.push('t の宣言');
  if (count(code, /\buseT\(/g) !== expectedTCount) found.push('useT の呼び出し');
  const withoutDecl = code.replace(/\bconst t = useT\(\);/g, '');
  if (/\b(?:const|let|var)\s+\w+\s*=\s*t\s*[;,]/.test(withoutDecl)) found.push('t の別名');
  if (/(?<![\w.$])t\s*=(?![=>])/.test(withoutDecl)) found.push('t の再代入');
  // (b) `conversion` を別の名前で受けない（分割代入の `conversion: x`。型の `conversion: ShownConversion` は大文字で始まるので除く）
  if (/\bconversion\s*:\s*[a-z_$][\w$]*\s*[,}=]/.test(code)) found.push('conversion の受け直し');
  // (d) `conversion` の中身を書き換えない・型を言い換えない・`useT` を別名で入れて包み直さない
  if (/\bObject\.assign\(/.test(code)) found.push('Object.assign');
  if (/(?<![\w$])conversion(?:\.[\w$]+|\[[^\]]*\])\s*(?:\?\?|\|\||&&|\*\*|[-+*/%|&^])?=(?!=)/.test(code)) found.push('conversion への代入');
  if (/\bconversion\s+as\b/.test(code)) found.push('conversion as');
  if (/\buseT\s+as\b|\bas\s+useT\b/.test(code)) found.push('useT の別名');
  if (/\b(?:const|let|var|function)\s+useT\b/.test(code)) found.push('useT の再定義');
  // (c) 部品の中で `conversion` を作り直さない
  if (/\b(?:const|let|var)\s+conversion\b/.test(code)) found.push('const conversion');
  if (/\b(?:const|let|var)\s*\{[^}]*\bconversion\b[^}]*\}\s*=/.test(code)) found.push('conversion の分割代入');
  if (/(?<![\w.$])conversion\s*=(?![=>{])/.test(code)) found.push('conversion の代入・既定値');
  return found;
}

test('N-2：換算を描く部品は、t を包み直さない・conversion を別の名前で受けない・部品の中で conversion を作り直さない（4部品）', () => {
  for (const [rel, tCount] of RENDERING_COMPONENTS) {
    deepEqual(rewriteFindings(strip(read(rel)), tCount), [], rel);
  }
});

test('N-2：検品者の書き換え6件（P5・P15・P14・P16・N1・N2）の形は、検査が見つける（検査の自己試験）', () => {
  const clean = "export function X({ conversion, amounts }: { conversion: ShownConversion | null; amounts: number[] }) {\n  const t = useT();\n  return conversionText(1, conversion, 'photo', t);\n}";
  deepEqual(rewriteFindings(clean, 1), [], '前提：書き換え前は何も見つからない');
  const inProps = (body) => clean.replace('{ conversion, amounts }', '{ conversion: conversionIn, amounts }').replace('return', `${body}\n  return`);
  const REWRITES = {
    // P5：t を包み、k の末尾が Jpy の時だけ素の額を出す
    P5: clean.replace('const t = useT();', "const t0 = useT();\n  const t = (k, p) => (k.endsWith('Jpy') ? String(p?.amount) : t0(k, p));"),
    P5b: clean.replace('const t = useT();', 'const t = wrapT(useT());'),
    P5c: clean.replace('const t = useT();', 'const t = useT();\n  const tt = t;'),
    // P15・P14・P16・N1・N2：props を別の名前で受け、同じ名前の変数で置き換える
    P15: inProps("const conversion = conversionIn == null ? null : { ...conversionIn, home: 'JPY' };"),
    P14: inProps("const conversion = conversionIn ?? { status: 'no_rate' };"),
    P16: inProps('const conversion = conversionIn && { ...conversionIn, rate: 1 };'),
    N1: inProps('let conversion = conversionIn;\n  conversion = { ...conversion, local: conversion.home, home: conversion.local };'),
    N2: clean.replace('{ conversion, amounts }', '{ conversion = swap(), amounts }'),
    N3: clean.replace('return', 'const { conversion } = swapped(props);\n  return'),
    // S-2：同じファイルの中で、型も tsc も通る形
    S2a: clean.replace('return', "Object.assign(conversion, { home: 'JPY' });\n  return"),
    S2b: clean.replace('return', 'Object.assign(conversion, { rate: 1 });\n  return'),
    S2c: "import { useT as useT0 } from '@/i18n';\nconst useT = () => useT0();\n" + clean,
    S2d: clean.replace('return', 'conversion.rate = 1;\n  return'),
    S2e: clean.replace('conversionText(1, conversion,', 'conversionText(1, conversion as never,'),
  };
  for (const [name, code] of Object.entries(REWRITES)) {
    ok(code !== clean, `${name}：書き換えが当たっている`);
    ok(rewriteFindings(code, 1).length > 0, `${name}：検査が見つける`);
  }
});
