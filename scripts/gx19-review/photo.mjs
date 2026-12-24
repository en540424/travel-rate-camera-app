// 写真翻訳と同じ渡し方：use-photo-translation.ts（groupLinesIntoBlocks）→ PhotoTranslationPanel（annotatePhotoBlockPrices）
// 使い方：node photo.mjs pairs（2 行の札の対）・node photo.mjs set1（review3 の見本。set2 も）
import { fileURLToPath } from 'node:url';
import { L, ROOT, same, X } from './lib.mjs';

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
const has = (l, v) => l.some((x) => same(x, v));
const mode = process.argv[1] === fileURLToPath(import.meta.url) ? process.argv[2] : undefined;
if (mode === 'set1' || mode === 'set2') { const { SET } = await import(`./review3/${mode}.mjs`); let bad = 0, n = 0, all_ = 0;
  for (const w of [0.2, 0.5]) for (const [c, t, all] of SET) { n++; const o = photo(t.split('\n'), c, w); const e = o.amounts.filter((v) => !has(all, v)); if (all.every((v) => has(o.amounts, v))) all_++; if (e.length) { bad++; console.log('×', w, c, JSON.stringify(t), '正', all.join(' '), '→', o.amounts.join(' '), JSON.stringify(o.blocks)); } }
  console.log({ n, bad, 全部確か: all_ }); }
if (mode === 'pairs') { let bad = 0, badU = 0; const P = [
  ['MXN', ['Desayuno Americano $145 MXN', '2 huevos al gusto'], [145]], ['MXN', ['Combo 2 150 MXN', '2 bebidas'], [150]], ['MXN', ['Combo 2 150 MXN', '2 hamburguesas y 2 refrescos'], [150]], ['MXN', ['Paquete 1 350.00 MXN', '4 tacos, 2 aguas frescas'], [350]], ['MXN', ['Tour 1 850 MXN', '4 horas, incluye comida'], [850]], ['MXN', ['Renta 15 mil MXN', '2 recámaras'], [15000]], ['AUD', ['Tour 2 149 AUD', '3 hours with guide'], [149]], ['SGD', ['Set 2 128.00 SGD', '4 pax sharing menu'], [128]], ['HKD', ['Set 2 388 HKD', '4 persons, 6 courses'], [388]], ['NZD', ['Option 1 299 NZD', '2 adults and 1 child'], [299]], ['CAD', ['Package 2 150 CAD', '4 people'], [150]],
  ['MXN', ['Todos los precios en MXN', '2 personas por habitación'], []], ['MXN', ['Precios en pesos MXN', '15 minutos de espera'], []], ['AUD', ['All prices are in AUD', '15 minute sessions'], []], ['AUD', ['All prices in AUD', '10% surcharge on public holidays'], []], ['AUD', ['All prices in AUD', '1.5% card surcharge applies'], []], ['SGD', ['All prices in SGD', '9% GST and 10% service charge'], []], ['SGD', ['Prices quoted in SGD', '2 hours free parking'], []], ['HKD', ['All prices are in HKD', '10% service charge'], []], ['HKD', ['Prices in HK$', '90 minutes dining time'], []], ['NZD', ['All prices in NZ$', '30 minute rides'], []], ['CAD', ['All prices in CAD', '13% HST extra'], []], ['CAD', ['Prices in CAD $', '18 holes with cart'], []], ['SGD', ['Prices are in S$', '90 minutes dining limit'], []],
  ['IDR', ['All prices are in IDR', '1000 sqm of garden'], []], ['IDR', ['Harga dalam Rp', '2026 menu'], []], ['VND', ['All prices in VND', '1500 rooms'], []], ['IDR', ['Harga dalam ribuan rupiah', 'IDR 1.250 per malam'], [1250000]],
  ['HKD', ['雲吞麵 45', '牛腩麵 52'], [45, 52]], ['MXN', ['Café de Olla 38', 'Café Americano 40'], [38, 40]], ['IDR', ['Latte 35', 'Matcha 42'], [35000, 42000]], ['VND', ['Phở Tái 65', 'Bún chả 60'], [65000, 60000]],
  ['MXN', ['Cambio de dólares a MXN', '24 horas'], []], ['AUD', ['Your fare is paid in AUD', '24 hour ticket'], []], ['MXN', ['Precio en MX$', '5 piezas por orden'], []], ['CAD', ['Tous les prix en $', '15 % de pourboire suggéré'], []], ['CAD', ['Tous les prix en $ CA', '2 personnes minimum'], []], ['AUD', ['Win a share of $', '50 winners'], []],
  ['HKD', ['以上價格以港幣', '90分鐘用餐時間'], []], ['HKD', ['價目以港幣計算', '10 人或以上另議'], []], ['HKD', ['所有價錢為港幣', '2 位起'], []] ];
  for (const [c, ls, all] of P) { const o = photo(ls, c); const e = o.amounts.filter((v) => !has(all, v)); const uls = ls.map((x) => x.replace(/\b(MXN|AUD|SGD|HKD|NZD|CAD|IDR|VND)\b/g, 'USD').replace(/HK\$|NZ\$|S\$|MX\$/g, 'US$')); const u = photo(uls, 'USD'); if (e.length) bad++; if (e.length && u.amounts.some((v) => !has(all, v))) badU++;
   console.log(e.length ? '×' : '○', c, JSON.stringify(o.blocks), '正', all.join(' '), '→', o.amounts.join(' '), '| USD', JSON.stringify(u.blocks), '→', u.amounts.join(' ')); }
  console.log({ n: P.length, bad, 'うち USD も間違い': badU }); }
