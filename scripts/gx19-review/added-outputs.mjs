// 追加の 7 通貨と HKD の 5 つの出力（読み取り・メモ・品名・スマートカメラ・翻訳タブ）。
// 固定の期待値（src/utils/price-reading-added-golden.json）を作る台本と、それを見る試験の両方がここを使う
import crypto from 'node:crypto';

export const ADDED = ['AUD', 'CAD', 'NZD', 'SGD', 'HKD', 'MXN', 'IDR', 'VND'];
export const BLOCK = 200;
const hash = (v) => crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 16);
const box = (i) => ({ x: 0.3, y: 0.05 + i * 0.07, width: 0.3, height: 0.04 });
const track = (text, i) => ({ id: 'l' + i, text, box: box(i), confidence: 1, hits: 5, firstSeenAt: 0, lastSeenAt: 0 });

/** E＝extract-prices・S＝price-reading-spec・L＝live-text-core・U＝price-unit-note */
export function addedOutputs({ E, S, L, U }, corpus, currencies = ADDED) {
  // 門を閉じた通貨（HKD）は核を直接呼ぶ
  const readings = (text, c, options) => (E.ocrPriceReadingEnabled(c) ? E.extractPriceReadings(text, c, options) : S.readSpecPrices(text, c, options));
  const confident = (c, options) => (v) => readings(v, c, options).filter((r) => !r.uncertain).map((r) => r.value);
  // 画面と同じ渡し方：画面の全部の行から求めた物を読み取りへ渡す
  const screen = (texts, c) => (U.screenEvidence ? U.screenEvidence(texts, c) : { unitNote: U.screenHasUnitNote(texts, c) });
  const outputs = {
    read: (text, c) => [readings(text, c), S.readSpecPrices(text, c)],
    memo: (text, c) => [E.extractMemoLines(text, c), text.split('\n').map((line) => S.isSpecPriceOnlyLine(line, c))],
    name: (text, c) => text.split('\n').map((line) => [L.stripPriceTokens(line, c), S.stripSpecPriceMarks(line, c)]),
    smart: (text, c) => {
      const lines = text.split('\n').map(track);
      return L.buildSmartCameraEntries(L.excludeForeignCurrencyLines(lines, c), confident(c, { ...screen(lines.map((l) => l.text), c), firstOnly: true }),
        { ...L.DEFAULT_SMART_CAMERA_OPTIONS, maxEntries: 10, minHits: 1, currency: c })
        .map((e) => [e.kind, e.amount ?? null, e.label ?? null, e.text ?? null]);
    },
    tab: (text, c) => L.extractTranslationPrices(text, c, confident(c, screen([text], c))),
  };
  const out = {};
  for (const c of currencies) {
    out[c] = {};
    for (const [name, fn] of Object.entries(outputs)) {
      const blocks = [];
      for (let i = 0; i < corpus.length; i += BLOCK) blocks.push(hash(corpus.slice(i, i + BLOCK).map((text) => fn(text, c))));
      out[c][name] = blocks;
    }
  }
  return out;
}
