// GX-19 単位 4（CHF・ZAR・AED・SAR・EGP）：設計 `design/gx19-unit4-price-reading-design-2026-12.md`
import { register } from 'node:module';
import { test } from 'node:test';
import { deepEqual, ok } from 'node:assert/strict';
import fs from 'node:fs';
import { addedOutputs, BLOCK } from '../../scripts/gx19-review/added-outputs.mjs';

globalThis.__DEV__ = false;
register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const S = await import('./price-reading-spec.ts');
const { STRICT } = await import('./price-reading-strict.ts');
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

/** ZAR を「値段の側の証拠が在れば確か」の形（`candidateOnly` を外した形）にして流す。証拠の仕組みの試験は、戻せるようにこの形で見続ける */
const proven = (run) => () => {
  const { proof } = STRICT.ZAR;
  proof.candidateOnly = false;
  try { run(); } finally { proof.candidateOnly = true; }
};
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

test('§9-1：4 画面の確かな値は同じ。違う札は一覧（screenDiffs）に固定・段落につないだ形の 3 つだけが増える', () => {
  const { rows, screenExtra, screenDiffs } = json('./price-reading-unit4-forms.json');
  const diffs = [];
  const joinedMore = [];
  for (const [currency, text] of [...rows, ...screenExtra]) {
    const found = screens(text, currency);
    const other = Object.fromEntries(['smart', 'tab', 'photo'].filter((screen) => JSON.stringify(found[screen]) !== JSON.stringify(found.main)).map((screen) => [screen, found[screen]]));
    if (Object.keys(other).length) diffs.push([currency, text, found.main, other]);
    if (oneParagraph(text, currency).some((v) => !found.main.includes(v))) joinedMore.push(text);
  }
  deepEqual(diffs, screenDiffs);
  // 一覧の差は、メインより少ない向きだけ。メインだけが確かになる形（外貨の行にだけ値段でない側の証拠が在る）は screenExtra
  for (const [, text, main, other] of diffs) for (const values of Object.values(other)) ok(values.every((v) => main.includes(v)), text);
  // 値は正しい（設計 §9-2）
  deepEqual(joinedMore, ['R\n129.99', 'R 1\n299.99', 'Fr. 15.– bis 20.–\nFr. 9.50']);
});

test('§9-1：段落につないだ文で値段の側の証拠を作らない・1 行ずつ読む道には隣の行の証拠が渡る', proven(() => {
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
}));

test('単位 3 の「数＋コロンだけの行」を点の小数の 5 通貨にも：3 桁の後ろの印の額も候補だけ', () => {
  for (const [currency, text, value] of [['CHF', '1:\n250.50 CHF', 250.5], ['AED', '1:\n250.50 AED', 250.5], ['ZAR', '1:\n250 ZAR', 250], ['EGP', '1:\n250.00 LE', 250]]) {
    ok(shown(text, currency).includes(`△${value}`) && !shown(text, currency).includes(`◎${value}`), `${currency} ${JSON.stringify(text)}`);
  }
  // 語の在る行のコロンは 2 桁の整数だけ・前の印の額は下げない
  deepEqual(shown('Kaffee 4:\n250.50 CHF', 'CHF'), ['◎250.5']);
  ok(shown('1:\nCHF 250.50', 'CHF').includes('◎250.5'));
});

test('§10：CHF・AED・SAR・EGP の門は閉じたまま（対象外の案内が出る）。ZAR は控えめな形で開けた', () => {
  deepEqual([S.isSpecCurrency('ZAR'), E.ocrPriceReadingEnabled('ZAR')], [true, true]);
  for (const currency of UNIT4.filter((c) => c !== 'ZAR')) {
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
  const units = ['1 ', '1 000 ', "1'000", '000 000 ', '1.000', '12 ', 'CHF 1 ', 'Fr. 12.50 ', 'R 1 ', 'R129 ', '12.– ', '12 – ', 'Mo ', 'a R', 'LE 5 ', 'SAR 45 ', 'cal 4 ', '4% ', '٤ ', '1,', '-', '% ', 'energy: ', 'under ', 'no ', 'road ', 'km from ', 'km ', '195 ', 'ferien ', 'on the R'];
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

test('§9-4：欄ごとの守り（表の 581 行だけでは、壊しても落ちなかった所）', proven(() => {
  for (const [currency, text, want] of [
    // 弱い印と記号
    ['EGP', 'le 250', ['△250']], ['AED', '7UP Dhs 4', ['◎4']], ['AED', 'Any 2 for Dhs 30', ['◎30']],
    // 倍の語・小さい単位・単位の見出し
    ['CHF', 'CHF 5 Tsd', []], ['ZAR', 'R 50 c', []], ['SAR', 'SAR 50 halalas', []], ['ZAR', 'R1\n299 pm\nR89.99', ['△1', '◎89.99']],
    ['CHF', 'CHF Tsd\nCHF 250', ['△250']], ['ZAR', '(R000)\nR250.00', ['△250']], ['ZAR', 'Rm\nR250.00', ['△250']], ['AED', 'AED 5\nمليون', ['△5']],
    // 右の半分の行・上付きのセント
    ['AED', 'AED 12\n50 fils', ['△12']], ['AED', 'AED 129\n9 9', ['△129']], ['ZAR', 'R99\n50% OFF\nR89.99', ['◎99', '◎89.99']],
    // 上付きの 2 桁だけの行（変異 GX19-U4-23 の生き残り）
    ['ZAR', 'R12\n⁹⁹\nR89.99', ['△12', '◎89.99']], ['AED', 'AED 12\n⁵⁰ each\nAED 89.99', ['△12', '◎89.99']],
    // 値段でない側の証拠（値段の側の証拠を足した札で見る）
    ['CHF', 'Mo Mi\nFr. 20.00\nFr. 4.80', ['△20', '△4.8']], ['CHF', 'Fr. 1 h\nFr. 4.80', ['△1', '◎4.8']], ['CHF', 'Fr. 24.12.\nFr. 4.80', ['△24.12', '◎4.8']], ['ZAR', 'Join the queue\nR62\nR89.99', ['△62', '◎89.99']],
    ['ZAR', 'Room deluxe R12\nR89.99', ['△12', '◎89.99']], ['AED', 'DH 250\nMarrakech', ['△250']], ['CHF', 'Fr. 31.12', ['△31.12']],
    // `Rp` はラッペン・`francs` は自分の通貨の語
    ['CHF', 'Fr. 4.80 (90 Rp./100g)', ['◎4.8']], ['CHF', 'francs 15 CHF 20', ['△15', '△20']],
  ]) {
    deepEqual(shown(text, currency), wanted(want), `${currency} ${JSON.stringify(text)}`);
  }
}));

const cards = (list) => {
  for (const [currency, text, want] of list) deepEqual(shown(text, currency), wanted(want), `${currency} ${JSON.stringify(text)}`);
};

test('検品の直し 1〜3（ZAR）：崩れたタイヤの大きさ・規則の証明書・道の from は確かにしない', proven(() => {
  cards([
    ['ZAR', '195 65 R15\nR899.99', ['△15', '◎899.99']], ['ZAR', '19565 R15\nR899.99', ['△15', '◎899.99']], ['ZAR', '195/65-R15\nR899.99', ['△15', '◎899.99']],
    ['ZAR', 'Certificate of Acceptability R638\nPie R35.00', ['△638', '◎35']],
    ['ZAR', 'Entrance from R44', ['△44']], ['ZAR', 'Entry from R44', ['△44']], ['ZAR', 'Access from R304 only', ['△304']], ['ZAR', '5 min from R44', ['△44']], ['ZAR', 'From R44 at the entrance', ['△44']],
    ['ZAR', 'Burgers from R45', ['◎45']],
  ]);
}));

test('検品の直し 4（CHF・ZAR）：`5G`・`3 G` は量の証拠にしない・小文字の g と ml・dl は今までどおり', proven(() => {
  cards([
    ['CHF', 'Swisscom 5G\nFr. 20.15', ['△20.15']], ['CHF', 'Halle 3 G\nFr. 19.30', ['△19.3']], ['ZAR', 'Vodacom 5G\nR44', ['△44']],
    ['CHF', '5 g\nFr. 19.30', ['◎19.3']], ['CHF', '2 dl\nFr. 19.30', ['◎19.3']], ['CHF', '2 dL\nFr. 19.30', ['◎19.3']],
    ['ZAR', '250 g\nR44', ['◎44']], ['ZAR', '500 ml\nR44', ['◎44']], ['ZAR', '500 mL\nR44', ['◎44']], ['ZAR', 'R44 /KG', ['◎44']], ['ZAR', 'R44 /Kg', ['◎44']],
  ]);
}));

test('検品の直し 5（CHF）：休みの語のすぐ後ろの日付は確かにしない', () => {
  cards(['Betriebsferien ab', 'Geschlossen:', 'Ferien bis zum', 'Fermé le', 'Chiuso dal'].map((head) => ['CHF', `${head} Fr. 24.12\nKaffee Fr. 4.80`, ['△24.12', '◎4.8']]));
  cards([['CHF', 'Ferienpass Fr. 24.12\nKaffee Fr. 4.80', ['◎24.12', '◎4.8']]]);
});

test('検品の直し 6（ZAR）：冷媒の番号と「on the R62」は確かにしない・同じ行の 4 桁の額は下げない', () => {
  cards([
    ['ZAR', 'Samsung 12000 BTU Inverter R32\nR8 999', ['△32', '◎8999']], ['ZAR', 'Refrigerant R32\nR899.99', ['△32', '◎899.99']],
    ['ZAR', 'Inverter R8 999', ['◎8999']],
    ['ZAR', 'Farm stall on the R62\nPies R45.00', ['△62', '◎45']], ['ZAR', 'Stop along the R62\nPies R45.00', ['△62', '◎45']],
  ]);
  for (const text of ['Aircon R410A\nR89.99', 'BTU R134a\nR89.99']) ok(shown(text, 'ZAR').every((v) => v === '◎89.99' || v[0] === '△'), text);
  // 冷媒の行は、品名＋額の行に数えない
  cards([['ZAR', 'Inverter R32\nAircon R410\nPie R62', ['△32', '△410', '△62']]]);
});

test('検品の直し 7（CHF）：横線のすぐ後ろに数字が続く額は確かにしない・普通の札は変えない', () => {
  for (const [text, value] of [['Fr. 24.–28.\nFr. 4.80', '24'], ['CHF 24.–28.', '24'], ['Fr. 4.–50\nFr. 4.80', '4'], ['CHF 24.-28.', '24'], ['CHF 24.—28.', '24']]) {
    ok(shown(text, 'CHF').includes(`△${value}`) && !shown(text, 'CHF').includes(`◎${value}`), text);
  }
  // `/` で並べた形は、直し 7 の前から候補だけ
  cards([['CHF', 'Fr. 24.–', ['◎24']], ['CHF', 'Fr. 24.– / 28.–', ['△24', '△28']], ['CHF', 'Fr. 24.–\nFr. 28.–', ['◎24', '◎28']]]);
});

test('締め：Air Conditioner の冷媒・タイヤの区切りの崩れ・確認の検品の見逃し', () => {
  cards([
    ['ZAR', 'Midea Air Conditioner R32\nR8 999', ['△32', '◎8999']], ['ZAR', 'Air conditioning R410\nR89.99', ['△410', '◎89.99']], ['ZAR', 'air-con R32\nR89.99', ['△32', '◎89.99']],
    ['ZAR', '195-65-R15\nR899.99', ['△15', '◎899.99']], ['ZAR', '195|65 R15\nR899.99', ['△15', '◎899.99']],
    ['ZAR', '10 km from R62\nR89.99', ['△62', '◎89.99']], ['ZAR', '20 mins from R44\nR89.99', ['△44', '◎89.99']], ['ZAR', 'Farm stall on the R304\nPies R45.00', ['△304', '◎45']],
    ['ZAR', '12000 BTU R410\nR89.99', ['△410', '◎89.99']], ['CHF', 'Skiferien Fr. 45.50', ['◎45.5']],
  ]);
});

test('検品の変異で見逃していた守り', () => {
  cards([
    ['CHF', 'CHF 12 - Mio.', []], ['CHF', 'in Mio.\nCHF 12.50', ['△12.5']], ['CHF', 'CHF 5 milioni', []], ['CHF', 'CHF 50 centesimi', []],
    ['CHF', 'Öffnungszeiten\nFr. 14.00\nFr. 4.80', ['△14', '△4.8']], ['CHF', 'Horaires\nFr. 14.00\nFr. 4.80', ['△14', '△4.8']],
    ['CHF', 'Orari\nFr. 14.00\nFr. 4.80', ['△14', '△4.8']], ['CHF', 'Einlass\nFr. 14.00\nFr. 4.80', ['△14', '△4.8']],
    ['CHF', 'bis Fr. 24.12\nFr. 4.80', ['△24.12', '◎4.8']], ['CHF', 'Fr. 19.30 / 100 ml', ['◎19.3']], ['CHF', 'Fr. 19.30 Franken', ['◎19.3']],
    ['CHF', "CHF 1'250'000.–", ['◎1250000']], ['CHF', 'Fr 8 h Fr. 12.–', ['△8', '◎12']],
    ['ZAR', 'r45\nR89.99', ['△45', '◎89.99']], ['ZAR', 'Turn left R62\nR89.99', ['△62', '◎89.99']], ['ZAR', 'Shelf R12\nR89.99', ['△12', '◎89.99']],
    ['ZAR', 'Route 62 R45.00', ['△45']], ['ZAR', 'Grade R12\nR89.99', ['△12', '◎89.99']], ['ZAR', 'Gauge R12\nR89.99', ['△12', '◎89.99']],
    ['SAR', 'S.r. 45', ['△45']], ['EGP', 'EGP 50 piastres', []], ['AED', '4 AED\n95 / kg', ['△4']],
  ]);
  // 端の横線の後ろが日付（`24.– 28.`）の時は、額に書き直さない
  cards([['CHF', 'Fr. 24.– 28. Dezember\nFr. 4.80', ['△24', '◎4.8']], ['EGP', 'Le 250', ['△250']]]);
  // 数の続く形（`24.–28.`）は書き直さないので、前の額が候補に残る（書き直すと `24.0028.` になって消える）
  ok(shown('CHF 24.–28.', 'CHF').some((v) => v.slice(1) === '24'), '24.–28.');
});

test('ZAR（控えめな形）：`R`＋1〜3 桁の整数だけの額は、値段の札が画面に在っても候補', () => {
  const sureOf = (text) => shown(text, 'ZAR').filter((v) => v.startsWith('◎'));
  for (const text of ['Burger R89', 'R45', '45 R', 'Audi R8', 'Room R12\nSales R21', 'Parking R12', 'DE R229', 'Time R8', 'Date R26', 'R999 each']) deepEqual(sureOf(`Coffee R25.00\n${text}`), ['◎25'], text);
  cards([['ZAR', 'Burger R89\nChips R25', ['△89', '△25']], ['ZAR', 'Was R120\nNow R99 each', ['△120', '△99']]]);
});

test('ZAR（控えめな形）：`candidateOnly` を外せば、証拠の在る画面の整数は確かに戻る', proven(() => {
  deepEqual(shown('Coffee R25.00\nBurger R89', 'ZAR'), wanted(['◎25', '◎89']));
}));

test('ZAR（控えめな形）：小数・桁の区切り・`ZAR`・`rand` の額は確かのまま。見出しの語の後ろでも下げない', () => {
  for (const [text, value] of [['R129.99', 129.99], ['R1 299', 1299], ['R1,299', 1299], ['ZAR 45', 45], ['45 rand', 45], ['Table\nR1 299', 1299], ['Order R1 500', 1500], ['1-2 hours R1 200', 1200]]) {
    deepEqual(shown(text, 'ZAR'), [`◎${value}`], text);
  }
});

test('ZAR：機械の型の語が在る行の、`R`＋1 桁＋空白＋3 桁は候補', () => {
  for (const word of ['Radeon', 'GPU', 'Graphics', 'AMD', 'GeForce', 'Ryzen']) cards([['ZAR', `${word} R7 250`, ['△7250']]]);
  cards([['ZAR', 'Radeon R7\u00a0250', ['△7250']], ['ZAR', 'Radeon R7\u202f250', ['△7250']]]);
  for (const model of [2, 4, 5, 9]) cards([['ZAR', `Radeon R${model} 290`, [`△${model}290`]]]);
  cards([['ZAR', 'R7 250', ['◎7250']], ['ZAR', 'Sofa R7 250', ['◎7250']], ['ZAR', 'AMD Ryzen Laptop R8,999', ['◎8999']], ['ZAR', 'Laptop with Radeon graphics R1 299', ['◎1299']], ['ZAR', 'Graphics Card R4,599', ['◎4599']]]);
});

/** 4 画面のどれでも確かな値が無い */
const noneSure = (text) => deepEqual(screens(text, 'ZAR'), { main: [], smart: [], tab: [], photo: [] }, JSON.stringify(text));

// 今の動きの固定。下の札の 4 桁の額（`R1 299`）は道路や部屋の番号ではなく、正しい値段も守りのせいで候補になる（仕様として望ましいと決めた物ではない）
test('ZAR（控えめな形）の今の動き：看板・見出し・番号の語が在ると、空白の桁の額も候補（道路の番号の守り）', () => {
  for (const [text, want] of [
    ['N1 North\nR1 299', ['△1299']], // GX19-U4-42
    ['Montagu →\nR1 299', ['△1299']], // GX19-U4-43
    ['Room\nR1 299', ['△1299']], ['Reg.\nR1 299', ['△1299']], // GX19-U4-44
    ['No persons under 18\nR1 299', ['△1299']], // GX19-U4-45
    ['West Coast Road\nR1 299', ['△1299']], // GX19-U4-46
    ['Size 10 R1 299', ['△1299']], // GX19-U4-48
    ['Farm stall on the R62 R1 299', ['△62', '△1299']], // GX19-U4-105
    ['r1 299', ['△1299']], // GX19-U4-112
    ['Turn left\nR1 299', ['△1299']], // GX19-U4-119
    ['Grade A Beef R1 299', ['△1299']], // GX19-U4-128
    ['20 mins from town R1 299', ['△1299']], // GX19-U4-137
    ['Lodge on the R304 R1 299', ['△304', '△1299']], // GX19-U4-138
  ]) {
    cards([['ZAR', text, want]]);
    noneSure(text);
  }
});

// 整数の `R32` は控えめな規則でいつも候補なので、番号の守りが結果に効くのは `rand`・`ZAR` の付いた形だけ（札にはあまり無い形）
test('ZAR：冷媒・棚・タイヤ・道路の番号は、rand・ZAR が付いていても確かにしない', () => {
  for (const [text, value] of [
    ['Aircon R32 rand', 32], // GX19-U4-106
    ['Shelf R32 ZAR', 32], // GX19-U4-120
    ['Air conditioner R32 rand', 32], // GX19-U4-134
    ['195|65 R15 rand', 15], // GX19-U4-135
    ['Farm stall off the R27 rand', 27], // GX19-F1-13
    ['12000 BTU R410 rand', 410], // GX19-U4-139
  ]) {
    cards([['ZAR', text, [`△${value}`]]]);
    noneSure(text);
  }
});

// 値段の側の証拠に数える行の守り。`candidateOnly` の間は結果に届かないので、外した形で見る（`R45` はまぎらわしい額）
test('ZAR：番号や道の行は、値段の側の証拠に数えない（`candidateOnly` を外した形）', proven(() => {
  cards([
    ['ZAR', 'Road R1 299\nR45', ['△1299', '△45']], // GX19-U4-94
    ['ZAR', 'Level R12\nFloor R21\nR45', ['△12', '△21', '△45']], // GX19-U4-96
    ['ZAR', 'Room deluxe R12\nRoom twin R21\nR45', ['△12', '△21', '△45']], // GX19-U4-97
    ['ZAR', 'Inverter R32\nAircon R410\nPie R62', ['△32', '△410', '△62']], // GX19-U4-107
    ['ZAR', 'Samsung Inverter R32\nR8 999', ['△32', '◎8999']], // GX19-U4-106
    ['ZAR', 'Air Conditioner R32\nR8 999', ['△32', '◎8999']], // GX19-U4-134
    ['ZAR', '195|65 R15\nR899.99', ['△15', '◎899.99']], // GX19-U4-135
    ['ZAR', 'Shelf R12\nR89.99', ['△12', '◎89.99']], // GX19-U4-120
    ['ZAR', '12000 BTU R410\nR89.99', ['△410', '◎89.99']], // GX19-U4-139
    ['ZAR', 'Corner R44 & R304\nPies R45.00', ['△44', '△304', '◎45']], // GX19-F1-13
  ]);
}));
