/**
 * 円だけを前提にした換算の表示の門（独立検品の重大指摘 A・設計書 gx05 §12-2 S9「対応するまで出さない」）。
 * スマートカメラ・翻訳タブは換算を「約¥」の記号とレートの行（「1 EUR = ¥1.08」）で出す。基準通貨が円でない旅行では
 * それは基準通貨の単位の額を円と誤読させる（基準通貨 USD・現地 KRW・レート 0.00073 で ₩10,000 → 「About ¥7」）ので、
 * 基準通貨が円の時だけ出す。門は1つの純粋関数 `yenOnlyConversionEnabled`、3つの入口がそれを通ることを静的に確かめる。
 */
import { equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

globalThis.__DEV__ = false;
register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { yenOnlyConversionEnabled, tripHomeCurrency } = await import('./home-currency-core.ts');
const { CURRENCY_CODES } = await import('../constants/currencies.ts');

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const strip = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/.*$/gm, '');

test('門：基準通貨が JPY の時だけ真（33通貨の全組）', () => {
  for (const home of CURRENCY_CODES) equal(yenOnlyConversionEnabled(home), home === 'JPY', home);
  equal(CURRENCY_CODES.filter(yenOnlyConversionEnabled).length, 1);
});

test('門：JPY 以外の値（未選択・小文字・空・数・オブジェクト）はすべて偽', () => {
  for (const v of [undefined, null, '', ' JPY', 'jpy', 'JPY ', 'XXX', 0, 1, {}, [], NaN, true]) {
    equal(yenOnlyConversionEnabled(v), false, String(v));
  }
});

test('門：旅行の基準通貨の読み方と合う（旅行なし・読めない値は JPY と読まれて真＝今までどおり）', () => {
  for (const target of ['JPY', undefined, null, '', 'usd', 'XYZ']) {
    equal(yenOnlyConversionEnabled(tripHomeCurrency({ target_currency: target })), true, String(target));
  }
  for (const target of CURRENCY_CODES.filter((c) => c !== 'JPY')) {
    equal(yenOnlyConversionEnabled(tripHomeCurrency({ target_currency: target })), false, target);
  }
});

test('入口1（スマートカメラ）：index.tsx が換算のレートを門の結果で null にして渡し、カメラ部品がそれを層へ渡す', () => {
  const screen = strip(read('../app/(tabs)/index.tsx'));
  ok(/conversionRate:\s*yenOnlyConversionEnabled\(homeCurrency\)\s*\?\s*rate\s*:\s*null/.test(screen), 'index.tsx の smartCamera の conversionRate');
  ok(/import \{[^}]*yenOnlyConversionEnabled[^}]*\} from '@\/utils\/home-currency-core'/.test(screen));
  for (const rel of ['../components/camera/CameraPreview.native.tsx']) {
    const cam = strip(read(rel));
    ok(/rate=\{smartCamera\.conversionRate\}/.test(cam), `${rel}：層へ渡すレートは保存用の rate でなく conversionRate`);
    ok(!/<SmartCameraLayer[\s\S]*?\brate=\{rate\}/.test(cam), `${rel}：保存用の rate を層へ渡している`);
  }
  for (const rel of ['../components/camera/CameraPreview.tsx', '../components/camera/CameraPreview.web.tsx']) {
    ok(/conversionRate: number \| null;/.test(read(rel)), rel);
  }
});

test('入口1（層）：rate が null なら換算の行（約¥の額・レート未設定の文）を出さない', () => {
  const layer = strip(read('../components/live-text/SmartCameraLayer.tsx'));
  ok(/rate: number \| null;/.test(layer));
  ok(/\{rate != null && \(\s*<ThemedText style=\{row\.jpy != null \? styles\.jpy : styles\.noRate\}/.test(layer), '換算の行が rate != null の中に無い');
  ok(/const rateValue = rate \?\? 0;/.test(layer));
});

test('入口2（翻訳タブ）：translation.tsx の換算は門が偽なら null（写真翻訳・カメラ翻訳とも）', () => {
  const screen = strip(read('../app/(tabs)/translation.tsx'));
  ok(/tripCurrency == null \|\| !yenOnlyConversionEnabled\(homeCurrency\)\s*\?\s*null\s*:\s*resolveTripPriceConversion\(/.test(screen));
  ok(/const homeCurrency = activeTrip \? tripHomeCurrency\(activeTrip\) : 'JPY';/.test(screen));
  ok(/\[tripCurrency, tripRate, homeCurrency\]/.test(screen), 'useMemo の依存に基準通貨が無い');
  ok(/<LiveTranslationCamera[\s\S]*?homeCurrency=\{homeCurrency\}/.test(screen));
});

test('入口3（カメラ翻訳のレートの行）：LiveTranslationCamera は渡された換算でも、門が偽なら null にしてから使う', () => {
  const cam = strip(read('../components/live-text/LiveTranslationCamera.tsx'));
  ok(/priceConversion: tripPriceConversion,/.test(cam));
  ok(/const priceConversion = yenOnlyConversionEnabled\(homeCurrency\) \? tripPriceConversion : null;/.test(cam));
  ok(!/tripPriceConversion\b[^;]*formatRate/.test(cam), '門を通る前の値でレートの行を出している');
  ok(/formatRate\(priceConversion\.rate, priceConversion\.currency, rateLabels\)/.test(cam), 'レートの行が門を通った値を使う');
});
