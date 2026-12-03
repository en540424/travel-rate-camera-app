/**
 * 換算の表示の入口（GX-09 U1・設計書 §6-4・INV-GX09-09）。スマートカメラ・翻訳タブ（写真翻訳・カメラ翻訳）は、
 * 換算を出すかどうかを `planConversionDisplay` の1か所で決め、額を `formatConversionAmount`（基準通貨の書式）、
 * レートの行を `formatConversionRateLine` で書く。円の記号の直書き・円だけを前提にした門（W-05 の仮の止め）は無い。
 * 画面・部品のソースにコメントを除いた正規表現を当てる静的な検査（今の `home-format-callers.test.mjs` と同じ方式）。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const SRC = fileURLToPath(new URL('..', import.meta.url));
const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const strip = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/.*$/gm, '');

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx|mjs)$/.test(name)) out.push(p);
  }
  return out;
}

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
  ok(/conversion: smartCameraConversion,/.test(screen), 'smartCamera の conversion');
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

test('入口1（層）：換算の行は conversion が null なら出さない・額は基準通貨の書式の関数・円の書式を直接呼ばない', () => {
  const layer = strip(read('../components/live-text/SmartCameraLayer.tsx'));
  ok(/conversion: ShownConversion \| null;/.test(layer));
  ok(/\{conversion != null && \(\s*<ThemedText style=\{row\.jpy != null \? styles\.jpy : styles\.noRate\}/.test(layer), '換算の行が conversion != null の中に無い');
  ok(/formatConversionAmount\(entry\.amount, conversion, \{ requirePositive: false \}\)/.test(layer), 'スマートカメラは「有限なら出す」');
  ok(/t\('smartCamera\.approxJpy', \{ amount: home \}\)/.test(layer));
  ok(/\{row\.jpy \?\? t\('converter\.rateUnset'\)\}/.test(layer), 'レート未設定の文');
  ok(!/formatJpy\(|\bconvert\(/.test(layer));
  // 切り替え・案内の文言は形（smartCameraLabels）で選ぶ。キーを直書きしない
  ok(/smartCameraLabels\(/.test(layer) && /smartCameraMode\(/.test(layer));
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

test('入口3（カメラ翻訳）：レートの行は formatConversionRateLine・一覧の見出しは基準通貨で選ぶ・円のレートの書式を直接呼ばない', () => {
  const cam = strip(read('../components/live-text/LiveTranslationCamera.tsx'));
  ok(/conversion: ShownConversion \| null;/.test(cam));
  ok(/formatConversionRateLine\(conversion, rateLabels\)/.test(cam));
  ok(/conversion\.home === 'JPY' \? t\('liveTranslation\.list\.prices'\) : t\('liveTranslation\.list\.pricesHome', \{ currency: conversion\.home \}\)/.test(cam), '見出し');
  ok(!/formatRate\(|formatJpy\(|homeCurrency/.test(cam));
  ok(/const currency = conversion\.local;/.test(cam), '価格の抽出に渡す通貨は conversion.local');
});

test('写真翻訳・価格の組み立て：基準通貨の額に「約」を辞書のキーで付ける。「約」を直書きしない', () => {
  const fmt = strip(read('../components/live-text/translation-price-format.ts'));
  ok(/formatConversionAmount\(amount, conversion, \{ requirePositive: true \}\)/.test(fmt), '翻訳タブは額が0以下なら出さない');
  ok(!/約|formatJpy\(|\bconvert\(/.test(fmt));
  const panel = strip(read('../components/live-text/PhotoTranslationPanel.tsx'));
  ok(/t\('photoTranslation\.price\.jpyWrap', \{ jpy: t\('smartCamera\.approxJpy', \{ amount: price\.home \}\) \}\)/.test(panel));
  ok(/conversion: ShownConversion \| null;/.test(panel));
  const cam = strip(read('../components/live-text/LiveTranslationCamera.tsx'));
  ok(/jpy: price\.home != null \? t\('smartCamera\.approxJpy', \{ amount: price\.home \}\) : null,/.test(cam));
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
