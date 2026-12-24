// 写真翻訳と同じ渡し方：use-photo-translation.ts（groupLinesIntoBlocks）→ PhotoTranslationPanel（annotatePhotoBlockPrices）
// 試験（`src/utils/price-reading-unit2.test.mjs`）も読むので、ここでは出力しない。見本を流すのは photo-run.mjs
import { L, ROOT, X } from './lib.mjs';

const U = await import(ROOT + 'utils/price-unit-note.ts');
export const photo = (ls, c, width = 0.5) => {
  const lines = ls.map((text, i) => ({ text, confidence: 1, box: { x: 0.1, y: 0.05 + i * 0.045, width, height: 0.035 } }));
  const hasPrice = (t) => L.extractTranslationPrices(t, c, (v) => X.extractPriceCandidates(v, c)).length > 0;
  const blocks = L.groupLinesIntoBlocks(lines, hasPrice).slice(0, 60).map((b) => ({ original: b.text, box: b.box }));
  const texts = blocks.map((b) => b.original);
  const evidence = U.photoScreenEvidence?.(texts, ls, c) ?? U.screenEvidence?.(texts, c) ?? { unitNote: U.screenHasUnitNote(texts, c) };
  const r = L.annotatePhotoBlockPrices(blocks, (t) => L.extractTranslationPrices(t, c, (v) => X.extractConfidentPriceCandidates(v, c, evidence)), c);
  return { blocks: blocks.map((b) => b.original), amounts: [...new Set(r.flatMap((x) => x.amounts))] };
};
