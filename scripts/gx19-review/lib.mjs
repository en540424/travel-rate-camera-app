// 独立検品の道具（GX-19）。既定はこの repo の src。別の版を測る時は GX19_SRC=file:///C:/…/src/ を付ける（最後の / が要る）
// 使い方：node onechar.mjs [例の数]（1 か所の崩れ。合格の条件は全通貨 0）／node measure.mjs <出力の path> false（891 行）
// 画面のつなぎ方（HEAD：currency を渡す）に合わせた自分用の入口
import { register } from 'node:module';
globalThis.__DEV__ = false;
export const ROOT = process.env.GX19_SRC ?? new URL('../../src/', import.meta.url).href;
register(ROOT + 'lib/proplus/ts-resolve-hook.mjs');
const E = await import(ROOT + 'utils/extract-prices.ts');
export const S = await import(ROOT + 'utils/price-reading-spec.ts');
// 門を閉じた通貨（HKD：設計 §9）の規則も測るため、表の通貨は核を直接呼ぶ。翻訳タブの経路の HKD は門の影響を受ける
const readings = (text, c, options) => (E.ocrPriceReadingEnabled(c) || !(c in S.PRICE_READING_SPECS)
  ? E.extractPriceReadings(text, c, options) : S.readSpecPrices(text, c, options));
export const X = {
  ...E,
  extractPriceReadings: readings,
  extractPriceCandidates: (text, c) => readings(text, c).map((r) => r.value),
  extractConfidentPriceCandidates: (text, c, options) => readings(text, c, options).filter((r) => !r.uncertain).map((r) => r.value),
};
export const L = await import(ROOT + 'lib/live-text-core.ts');
export const main = (text, c) => X.extractPriceReadings(L.blankForeignCurrencyLines(text, c), c);
export const box = (y = 0.4, x = 0.3, width = 0.3, height = 0.05) => ({ x, y, width, height });
export const track = (text, i = 0, b = box(0.1 + i * 0.1)) => ({ id: 'l' + i, text, box: b, confidence: 1, hits: 5, firstSeenAt: 0, lastSeenAt: 0 });
export const conf = (c, options) => (v) => X.extractConfidentPriceCandidates(v, c, options);
// 画面と同じ渡し方。前の版には単位の見出しのファイルが無い
const U = await import(ROOT + 'utils/price-unit-note.ts').catch((error) => {
  if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error;
  return null;
});
const evidence = (texts, c) => U?.screenEvidence?.(texts, c) ?? { unitNote: U?.screenHasUnitNote(texts, c) ?? false };
export const smart = (lines, c, opt = {}) =>
  L.buildSmartCameraEntries(L.excludeForeignCurrencyLines(lines, c), conf(c, { ...evidence(lines.map((l) => l.text), c), firstOnly: true }),
    { ...L.DEFAULT_SMART_CAMERA_OPTIONS, maxEntries: 10, currency: c, ...opt });
/** `screen`＝画面の全部の行（1 行ずつ読む時も、証拠は全部の行から求める） */
export const tab = (text, c, screen = [text]) => L.extractTranslationPrices(text, c, conf(c, evidence(screen, c)));
export const same = (a, b) => Math.abs(Number(a) - Number(b)) < 0.005;
