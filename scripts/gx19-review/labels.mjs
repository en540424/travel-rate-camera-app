// 品名（B）：同じ行・別の行（右・下）・スマートカメラ・カメラ翻訳・写真翻訳・重ねて出す行
import { L, conf, box, smart, same } from './lib.mjs';
const REGION = { x: 0, y: 0, width: 1, height: 1 };
const tr = (id, text, b) => ({ id, text, box: b, confidence: 1, hits: 5, firstSeenAt: 0, lastSeenAt: 0 });
const amountsOf = (c) => (t) => L.extractTranslationPrices(t, c, conf(c));
// [通貨, 品名, 値札, 正しい額]
const PAIRS = [
  ['IDR', 'Nasi Goreng', 'Rp 25.000', 25000], ['IDR', 'Kopi Susu', 'Rp 18K', 18000], ['IDR', 'Kemeja Batik', 'IDR 350.000', 350000], ['IDR', 'Ikan Bakar', '85.000 rupiah', 85000], ['IDR', 'Kelapa Muda', 'Rp. 20.000,-', 20000], ['IDR', 'Juta Rasa', 'Rp 45.000', 45000],
  ['VND', 'Phở bò', '45.000đ', 45000], ['VND', 'Kem K', '15.000 đ', 15000], ['VND', 'Trà đá', '5.000đ', 5000], ['VND', 'Đậu hũ', '30.000 VND', 30000], ['VND', 'Trứng vịt', '25.000₫', 25000], ['VND', 'Cơm tấm', '45k đ', 45000], ['VND', 'Bún đậu mắm tôm', 'VND 60.000', 60000], ['VND', 'Bánh tráng', '20.000 đồng', 20000], ['VND', 'Nước chanh', '20.000 VNĐ', 20000],
  ['HKD', 'Milk Tea', 'HK$24', 24], ['HKD', '絲襪奶茶', '24元', 24], ['HKD', '菠蘿油', 'HKD 15', 15], ['HKD', '元朗老婆餅', '$38', 38], ['HKD', '元氣套餐', 'HKD$88', 88], ['HKD', '叉燒飯', '52元', 52],
  ['MXN', 'Tacos al pastor', '$75 MXN', 75], ['MXN', 'Pesos de oro', '$350.00', 350], ['MXN', 'Agua fresca', '30 pesos', 30], ['MXN', 'Guacamole', 'MX$140', 140], ['MXN', 'Mil hojas', '$45', 45],
  ['AUD', 'Flat White', 'A$5.50', 5.5], ['AUD', 'Lamb Chops', 'AUD 38.00', 38], ['AUD', 'Audrey Cake', 'AU$12', 12],
  ['CAD', 'Lobster Roll', 'C$32', 32], ['CAD', 'Canneberge', '4,25 $', 4.25], ['CAD', 'Canadian Bacon', '$12.99 CAD', 12.99], ['CAD', 'Can of Coke', '$2.50', 2.5], ['CAD', 'Cafe', '3,25 $ CA', 3.25],
  ['NZD', 'Meat Pie', 'NZ$7.90', 7.9], ['NZD', 'Pavlova', '8.50 NZD', 8.5], ['SGD', 'Laksa', 'S$6.50', 6.5], ['SGD', 'Kaya Toast', 'SGD 5.80', 5.8], ['SGD', 'Satay', '$8', 8],
];
let bad = 0;
const fail = (...a) => { bad++; console.log('  NG', ...a); };
for (const [c, name, tag, value] of PAIRS) {
  const nameKey = name.replace(/\s+/g, ' ');
  const opts = { maxTextLength: 80, minHits: 2, visibleRegion: REGION, currency: c };
  const layouts = {
    '同じ行': [tr('a', `${name} ${tag}`, box(0.4, 0.1, 0.7))],
    '同じ行（値札が先）': [tr('a', `${tag} ${name}`, box(0.4, 0.1, 0.7))],
    '右': [tr('n', name, box(0.4, 0.05, 0.4)), tr('p', tag, box(0.4, 0.65, 0.2))],
    '下': [tr('n', name, box(0.4, 0.3, 0.4)), tr('p', tag, box(0.46, 0.3, 0.2))],
  };
  for (const [where, lines] of Object.entries(layouts)) {
    const s = smart(lines, c).filter((e) => e.kind === 'price');
    if (s.length !== 1 || !same(s[0].amount, value) || s[0].label !== nameKey) fail(c, where, 'スマート', `${name}｜${tag}`, JSON.stringify(s.map((e) => [e.amount, e.label])));
    const t = L.buildTranslationPriceEntries(lines, amountsOf(c), opts);
    if (t.length !== 1 || t[0].amounts.length !== 1 || !same(t[0].amounts[0], value) || t[0].label !== nameKey) fail(c, where, 'カメラ翻訳', `${name}｜${tag}`, JSON.stringify(t.map((e) => [e.amounts, e.label])));
    const o = L.selectOverlayLines(lines, { ...opts, maxLines: 10, limit: 10 });
    const ids = o.map((l) => l.id);
    if (where === '右' || where === '下') {
      if (ids.includes('p')) fail(c, where, '値札だけの行を訳す', tag);
      if (!ids.includes('n')) fail(c, where, '品名を訳さない', name, JSON.stringify(ids));
    }
    if (where === '右' || where === '下') {
      const ph = L.annotatePhotoBlockPrices(lines.map((l) => ({ original: l.text, box: l.box })), amountsOf(c), c);
      if (!ph[1].priceOnly || !ph[0].amounts.some((v) => same(v, value))) fail(c, where, '写真翻訳', `${name}｜${tag}`, JSON.stringify(ph));
    }
  }
}
console.log('組', PAIRS.length, 'NG', bad);
// 消しすぎ・残りすぎ
const STRIP = [
  ['VND', 'Kem K 15.000đ', 'Kem K'], ['VND', '15.000đ Kem K', 'Kem K'], ['VND', 'trà 5.000đ', 'trà'], ['VND', '5.000đ trà', 'trà'], ['VND', '2 trà đá', 'trà đá'], ['VND', '2 trứng 10.000đ', 'trứng'], ['VND', '1 đậu hũ 30.000đ', 'đậu hũ'], ['VND', '3 đùi gà 90.000đ', 'đùi gà'], ['VND', '1 kem 10.000đ', 'kem'], ['VND', '5 đ', ''], ['VND', 'Combo 2 tr 500', 'Combo'],
  ['HKD', '10 元朗', '元朗'], ['HKD', '10元朗絲苗米', '元朗絲苗米'], ['HKD', '48元套餐', '套餐'], ['HKD', '元朗 48元', '元朗'], ['HKD', 'HK Milk Tea $24', 'HK Milk Tea'], ['HKD', '7-Eleven HK 24', 'Eleven HK'],
  ['IDR', 'Rp 25.000 Roti K', 'Roti K'], ['IDR', '2 kopi 30.000', 'kopi'], ['IDR', '3 K-Pop 25.000', 'K-Pop'], ['IDR', '5 ribu rasa Rp 20.000', 'rasa'], ['IDR', 'Vitamin K 500 Rp 25.000', 'Vitamin K'], ['IDR', 'Corp 25 Rp 30.000', 'Corp'],
  ['CAD', '1 can Coke $2.50', 'can Coke'], ['CAD', '2 cans Coke $2.50', 'cans Coke'], ['CAD', '4 CA wines $30', 'CA wines'], ['CAD', 'Coke 355 can $2.50', 'Coke can'],
  ['MXN', '3 pesos de oro $99', 'de oro'], ['MXN', 'Tacos 5 x $40', 'Tacos x'], ['NZD', 'NZ 5 Lamb $25', 'Lamb'], ['AUD', 'Aud 1 Cafe $5', 'Cafe'], ['SGD', 'S 5 Laksa $6', 'S Laksa'],
];
for (const [c, t, want] of STRIP) {
  const got = L.stripPriceTokens(t, c);
  if (got !== want) console.log('  品名', c, t, `→「${got}」 期待「${want}」`);
}
