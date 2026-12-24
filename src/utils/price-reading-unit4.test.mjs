// GX-19 単位 4（CHF・ZAR・AED・SAR・EGP）：設計 `design/gx19-unit4-price-reading-design-2026-12.md`
import { register } from 'node:module';
import { test } from 'node:test';
import { deepEqual, ok } from 'node:assert/strict';
import fs from 'node:fs';
import { addedOutputs, BLOCK } from '../../scripts/gx19-review/added-outputs.mjs';

globalThis.__DEV__ = false;
register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const S = await import('./price-reading-spec.ts');
const E = await import('./extract-prices.ts');
const U = await import('./price-unit-note.ts');
const L = await import('../lib/live-text-core.ts');

const json = (name) => JSON.parse(fs.readFileSync(new URL(name, import.meta.url), 'utf8'));

test('§9-3：単位 4 の前の 28 通貨の 5 つの出力は、要約値と同じ（差 0）', () => {
  const golden = json('./price-reading-unit4-golden.json');
  deepEqual(golden.currencies.length, 28);
  ok(golden.corpus.length >= 1600, String(golden.corpus.length));
  deepEqual(golden.block, BLOCK);
  const got = addedOutputs({ E, S, L, U }, golden.corpus, golden.currencies);
  for (const currency of golden.currencies) deepEqual(got[currency], golden.expected[currency], currency);
});

/** ◎＝確か・△＝候補だけ。値の `.00` は落として順を問わず比べる */
const shown = (text, currency, options) => S.readSpecPrices(text, currency, options).map((r) => `${r.uncertain ? '△' : '◎'}${Number(r.value)}`).sort();
const wanted = (list) => list.map((v) => v[0] + Number(v.slice(1))).sort();

test('§9-1：設計の表の固定の期待（581 行）', () => {
  const { rows } = json('./price-reading-unit4-forms.json');
  deepEqual(rows.length, 581);
  const bad = rows.filter(([currency, text, want]) => JSON.stringify(shown(text, currency)) !== JSON.stringify(wanted(want)))
    .map(([currency, text, want]) => [currency, text, want, shown(text, currency)]);
  deepEqual(bad, []);
});

const UNIT4 = ['CHF', 'ZAR', 'AED', 'SAR', 'EGP'];
/**
 * 翻訳の 2 画面と品名の道は、開いた通貨だけ行の全文でも確かめる（`isSpecCurrency`）。門を開けた後の動きを見るため、
 * この試験の中だけ開ける（`OCR_PRICE_READING_CURRENCIES` は読み込み時の写しなので、値札の入口の門は閉じたまま）
 */
function opened(run) {
  const open = S.OPEN_SPEC_CURRENCIES;
  const before = open.length;
  open.push(...UNIT4);
  try {
    return run();
  } finally {
    open.length = before;
  }
}
/** 4 画面（メイン・スマートカメラ・翻訳タブ・写真翻訳）の確かな値。組み立ては各画面と同じ */
const screens = (text, currency) => opened(() => {
  const texts = text.split('\n');
  const tracks = texts.map((t, i) => ({ id: `l${i}`, text: t, box: { x: 0.1, y: 0.05 + i * 0.045, width: 0.5, height: 0.035 }, confidence: 1, hits: 5, firstSeenAt: 0, lastSeenAt: 0 }));
  const ordered = L.linesInEvidenceOrder(tracks).map((l) => l.text);
  const evidence = U.orderedScreenEvidence(texts, ordered, currency);
  const sure = (options) => (value) => S.readSpecPrices(value, currency, options).filter((r) => !r.uncertain).map((r) => r.value);
  const main = S.readSpecPrices(L.blankForeignCurrencyLines(text, currency), currency);
  const smart = L.buildSmartCameraEntries(L.excludeForeignCurrencyLines(tracks, currency), sure({ ...evidence, firstOnly: true }),
    { ...L.DEFAULT_SMART_CAMERA_OPTIONS, maxEntries: 60, minHits: 1, currency }).filter((e) => e.kind === 'price').map((e) => e.amount);
  const tab = L.excludeForeignCurrencyLines(tracks, currency, L.TRANSLATION_TAB_MARKER_OPTIONS).flatMap((l) => L.extractTranslationPrices(l.text, currency, sure(evidence)));
  const hasPrice = (t) => L.extractTranslationPrices(t, currency, (v) => S.readSpecPrices(v, currency).map((r) => r.value)).length > 0;
  const blocks = L.groupLinesIntoBlocks(tracks, hasPrice).slice(0, 60).map((b) => ({ original: b.text, box: b.box }));
  const photoEvidence = U.photoScreenEvidence(blocks.map((b) => b.original), texts, currency, ordered);
  const photo = L.annotatePhotoBlockPrices(blocks, (t) => L.extractTranslationPrices(t, currency, sure(photoEvidence)), currency).flatMap((x) => x.amounts);
  const values = (list) => [...new Set(list.map((v) => Number(typeof v === 'object' ? v.amount ?? v.value : v)))].sort((a, b) => a - b);
  return { main: values(main.filter((r) => !r.uncertain)), smart: values(smart), tab: values(tab), photo: values(photo) };
});
const sureOf = (list) => list.filter((r) => !r.uncertain).map((r) => Number(r.value));
/** 写真翻訳で、画面の全部の行が 1 つの段落になった形 */
const oneParagraph = (text, currency) => opened(() => {
  const lines = text.split('\n');
  const joined = lines.join(' ');
  const evidence = U.photoScreenEvidence([joined], lines, currency);
  return L.extractTranslationPrices(joined, currency, (v) => sureOf(S.readSpecPrices(v, currency, evidence)).map(String)).map(Number);
});

test('§9-1：4 画面。ほかの画面だけで確かになる額は無い（段落につないだ形の 3 つを除く）', () => {
  const { rows } = json('./price-reading-unit4-forms.json');
  const more = [];
  const joinedMore = [];
  for (const [currency, text] of rows) {
    const found = screens(text, currency);
    for (const screen of ['smart', 'tab', 'photo']) {
      if (found[screen].some((v) => !found.main.includes(v))) more.push([screen, currency, text, found.main, found[screen]]);
    }
    if (oneParagraph(text, currency).some((v) => !found.main.includes(v))) joinedMore.push(text);
  }
  deepEqual(more, []);
  // 値は正しい（設計 §9-2）
  deepEqual(joinedMore, ['R\n129.99', 'R 1\n299.99', 'Fr. 15.– bis 20.–\nFr. 9.50']);
});

test('§9-1：段落につないだ文で値段の側の証拠を作らない・1 行ずつ読む道には隣の行の証拠が渡る', () => {
  for (const [currency, text] of [['ZAR', 'Was\nR120'], ['ZAR', 'Entrance\nR120\neach way'], ['ZAR', '2\nfor\nR50'], ['CHF', 'Eintritt\nFr. 12.50']]) {
    deepEqual(screens(text, currency), { main: [], smart: [], tab: [], photo: [] }, text);
    deepEqual(oneParagraph(text, currency), [], text);
    // つないだ行からは証拠にならない（段落の文だけで見れば、証拠に化ける）
    ok(!U.photoScreenEvidence([text.replaceAll('\n', ' ')], text.split('\n'), currency).proof, text);
    ok(U.screenEvidence([text.replaceAll('\n', ' ')], currency).proof, text);
  }
  const found = screens('Beef R115\n12 Wings R89', 'ZAR');
  for (const screen of ['main', 'smart', 'tab', 'photo']) ok(found[screen].includes(89), screen);
  // 渡された証拠が偽なら、自分の文に証拠が在っても確かにしない（1 行ずつ読む経路は画面の全部から決める）
  deepEqual(shown('Fr. 12.50\nFr. 4.80', 'CHF', { proof: false }), ['△12.5', '◎4.8']);
  deepEqual(shown('Fr. 12.50', 'CHF', { proof: true }), ['◎12.5']);
});

test('単位 3 の「数＋コロンだけの行」を点の小数の 5 通貨にも：3 桁の後ろの印の額も候補だけ', () => {
  for (const [currency, text, value] of [['CHF', '1:\n250.50 CHF', 250.5], ['AED', '1:\n250.50 AED', 250.5], ['ZAR', '1:\n250 ZAR', 250], ['EGP', '1:\n250.00 LE', 250]]) {
    ok(shown(text, currency).includes(`△${value}`) && !shown(text, currency).includes(`◎${value}`), `${currency} ${JSON.stringify(text)}`);
  }
  // 語の在る行のコロンは 2 桁の整数だけ・前の印の額は下げない
  deepEqual(shown('Kaffee 4:\n250.50 CHF', 'CHF'), ['◎250.5']);
  ok(shown('1:\nCHF 250.50', 'CHF').includes('◎250.5'));
});

test('§10：門は 5 通貨とも閉じたまま（対象外の案内が出る）', () => {
  for (const currency of UNIT4) {
    deepEqual(S.isSpecCurrency(currency), false, currency);
    deepEqual(E.ocrPriceReadingEnabled(currency), false, currency);
    deepEqual(E.extractPriceReadings('CHF 12.50 R129.99 AED 25 SAR 45 420 LE', currency), [], currency);
  }
});

test('§7：値札だけの行はメモに残さない・品名から印と `.–` を消す', () => {
  for (const [currency, text] of [['CHF', 'Fr. 12.–'], ['CHF', '–.95'], ['CHF', "CHF 1'250.–"], ['ZAR', 'R1 299,99'], ['AED', 'Dhs. 25/-'], ['EGP', '420 LE'], ['SAR', 'SAR 45 calories: 451']]) {
    deepEqual(S.isSpecPriceOnlyLine(text, currency), true, `${currency} ${text}`);
  }
  for (const [currency, text] of [['ZAR', '99c'], ['CHF', 'Fr. 12.–/Stück'], ['CHF', 'Rösti 28.–'], ['SAR', 'PRICE: 160 SAR 1,152 KCAL']]) {
    deepEqual(S.isSpecPriceOnlyLine(text, currency), false, `${currency} ${text}`);
  }
  for (const [currency, text, want] of [['CHF', 'Fondue 28.–', 'Fondue 28'], ['CHF', 'Fondue 28.-', 'Fondue 28'], ['CHF', 'Fondue Fr. 28.—', 'Fondue 28'], ['ZAR', 'Biltong R89', 'Biltong 89'],
    ['CHF', 'Fr. Müller 12', 'Fr. Müller 12'], ['CHF', '24.–28. Dezember', '24.–28. Dezember'], ['MYR', 'Teh 28.–', 'Teh 28.–']]) {
    deepEqual(S.stripSpecPriceMarks(text, currency), want, `${currency} ${text}`);
  }
});

test('長い行（2,000 字）でも固まらない', { timeout: 120_000 }, () => {
  const fill = (unit) => unit.repeat(Math.ceil(2000 / unit.length)).slice(0, 2000);
  const units = ['1 ', '1 000 ', "1'000", '000 000 ', '1.000', '12 ', 'CHF 1 ', 'Fr. 12.50 ', 'R 1 ', 'R129 ', '12.– ', '12 – ', 'Mo ', 'a R', 'LE 5 ', 'SAR 45 ', 'cal 4 ', '4% ', '٤ ', '1,', '-', '% ', 'energy: ', 'under ', 'no ', 'road '];
  for (const currency of UNIT4) {
    for (const unit of units) {
      const text = `${fill(unit)}x\n${fill('000 ')}1\n299`;
      const started = performance.now();
      S.readSpecPrices(text, currency);
      S.isSpecPriceOnlyLine(fill(unit), currency);
      S.stripSpecPriceMarks(fill(unit), currency);
      ok(performance.now() - started < 5_000, `${currency} ${unit}`);
    }
  }
});

test('後読みを使わない', () => {
  for (const name of ['price-reading-spec.ts', 'price-reading-strict.ts', 'price-unit-note.ts']) {
    ok(!/\(\?<[=!]/.test(fs.readFileSync(new URL(name, import.meta.url), 'utf8')), name);
  }
});

test('§9-4：欄ごとの守り（表の 581 行だけでは、壊しても落ちなかった所）', () => {
  for (const [currency, text, want] of [
    // 弱い印と記号
    ['EGP', 'le 250', ['△250']], ['AED', '7UP Dhs 4', ['◎4']], ['AED', 'Any 2 for Dhs 30', ['◎30']],
    // 倍の語・小さい単位・単位の見出し
    ['CHF', 'CHF 5 Tsd', []], ['ZAR', 'R 50 c', []], ['SAR', 'SAR 50 halalas', []], ['ZAR', 'R1\n299 pm\nR89.99', ['△1', '◎89.99']],
    ['CHF', 'CHF Tsd\nCHF 250', ['△250']], ['ZAR', '(R000)\nR250.00', ['△250']], ['ZAR', 'Rm\nR250.00', ['△250']], ['AED', 'AED 5\nمليون', ['△5']],
    // 右の半分の行・上付きのセント
    ['AED', 'AED 12\n50 fils', ['△12']], ['AED', 'AED 129\n9 9', ['△129']], ['ZAR', 'R99\n50% OFF\nR89.99', ['◎99', '◎89.99']],
    // 値段でない側の証拠（値段の側の証拠を足した札で見る）
    ['CHF', 'Mo Mi\nFr. 20.00\nFr. 4.80', ['△20', '△4.8']], ['CHF', 'Fr. 1 h\nFr. 4.80', ['△1', '◎4.8']], ['CHF', 'Fr. 24.12.\nFr. 4.80', ['△24.12', '◎4.8']], ['ZAR', 'Join the queue\nR62\nR89.99', ['△62', '◎89.99']],
    ['ZAR', 'Room deluxe R12\nR89.99', ['△12', '◎89.99']], ['AED', 'DH 250\nMarrakech', ['△250']], ['CHF', 'Fr. 31.12', ['△31.12']],
    // `Rp` はラッペン・`francs` は自分の通貨の語
    ['CHF', 'Fr. 4.80 (90 Rp./100g)', ['◎4.8']], ['CHF', 'francs 15 CHF 20', ['△15', '△20']],
  ]) {
    deepEqual(shown(text, currency), wanted(want), `${currency} ${JSON.stringify(text)}`);
  }
});
