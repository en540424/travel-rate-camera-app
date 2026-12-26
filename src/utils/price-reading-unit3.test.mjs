// GX-19 単位 3（TRY・BRL・SEK・NOK・DKK・CZK・PLN・HUF）：設計 `design/gx19-unit3-price-reading-design-2026-12.md`
import { register } from 'node:module';
import { test } from 'node:test';
import { deepEqual, equal, ok } from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';

globalThis.__DEV__ = false;
register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const S = await import('./price-reading-spec.ts');
const E = await import('./extract-prices.ts');
const U = await import('./price-unit-note.ts');
const L = await import('../lib/live-text-core.ts');

const UNIT3 = ['TRY', 'BRL', 'SEK', 'NOK', 'DKK', 'CZK', 'PLN', 'HUF'];
const json = (name) => JSON.parse(fs.readFileSync(new URL(name, import.meta.url), 'utf8'));
/** ◎＝確か・△＝候補だけ。値の `.00` は落として順を問わず比べる */
const shown = (text, currency) => S.readSpecPrices(text, currency).map((r) => `${r.uncertain ? '△' : '◎'}${Number(r.value)}`).sort();
const wanted = (list) => list.map((v) => v[0] + Number(v.slice(1))).sort();

test('§9-1・§9-2・§13：設計の表の形 302 の固定の期待', () => {
  const { rows } = json('./price-reading-unit3-forms.json');
  equal(rows.length, 302);
  const bad = rows.filter(([currency, text, want]) => JSON.stringify(shown(text, currency)) !== JSON.stringify(wanted(want)))
    .map(([currency, text, want]) => [currency, text, want, shown(text, currency)]);
  deepEqual(bad, []);
});

test('§5-4・§5-6：`kl` の後ろのコロンは時刻・区切りの在る整数の後ろに数が続けば候補だけ', () => {
  deepEqual(shown('Öppet kl 19:30 kr', 'SEK'), []);
  deepEqual(shown('2.500 Ft 50', 'HUF'), ['△2500']);
});

test('§10：CZK・HUF の門は閉じたまま（対象外の案内が出る）。ほかの 6 通貨は H-X74＝A で開いた', () => {
  for (const currency of UNIT3.filter((c) => c !== 'CZK' && c !== 'HUF')) equal(E.ocrPriceReadingEnabled(currency), true, currency);
  for (const currency of ['CZK', 'HUF']) {
    equal(S.isSpecCurrency(currency), false, currency);
    equal(E.ocrPriceReadingEnabled(currency), false, currency);
    deepEqual(E.extractPriceReadings('99 kr 12,90 zł 690 Ft ₺125 R$ 12,90 100 Kč', currency), [], currency);
  }
});

// H-X73＝A（Human 2026-12-25）：ほかの通貨の印が画面に無い横線の札は確か。頭の組が空白で分かれた形は、印の在る `1 299 kr` と同じで候補だけ
test('H-X73：通貨名の無い横線の札は、ほかの通貨の印が無ければ確か・空白の桁は候補のまま', () => {
  for (const [currency, text] of [['SEK', '699:-'], ['NOK', '895,-'], ['DKK', '299.-'], ['PLN', '279,-']]) deepEqual(shown(text, currency), [`◎${parseInt(text, 10)}`], currency);
  deepEqual(shown('1 190,–', 'CZK'), ['△1190']);
});

// 渡す組の見本。行を足さず・直さず・外さない（ハッシュは `JSON.stringify` した中身の sha256）
const SAMPLES = [
  ['./price-reading-unit3-samples-a.json', 320, 'ac08d8c4a5e952f1bc648842b0a163b49dce37693b6f1e42e5ec79093e73bb29'],
  ['./price-reading-unit3-menus-a.json', 24, 'e49e79c62b2d1fa7988b57705f06ffdae7fc477521bbc8774bd59dfaf13344c4'],
];
test('渡す組：中身が固定した時のままで、値札の読み取りの間違いの確かは 0', () => {
  const wrong = [];
  for (const [name, count, sha] of SAMPLES) {
    const rows = json(name);
    equal(rows.length, count, name);
    equal(crypto.createHash('sha256').update(JSON.stringify(rows)).digest('hex'), sha, name);
    for (const [currency, text, truth] of rows) {
      const want = new Set(truth.map(([value]) => Number(value)));
      for (const r of S.readSpecPrices(text, currency)) if (!r.uncertain && !want.has(Number(r.value))) wrong.push([currency, Number(r.value)]);
    }
  }
  deepEqual(wrong, []);
});

test('§6：2 字の国の札が kr の額のすぐ前に在れば、分け合う印の額は確かにしない（親の決定 2026-12-24）', () => {
  // 渡す組で見つけた 3 枚
  for (const [currency, text] of [['SEK', 'SE 199 kr\nNO 229 kr\nDK 149 kr'], ['NOK', 'SE 299 kr\nNO 349 kr\nFI 29,95 €'], ['DKK', 'DK 249,95 kr\nSE 379 kr\nNO 399 kr']]) {
    deepEqual(shown(text, currency).filter((v) => v.startsWith('◎')), [], text);
  }
  for (const text of ['NO: 229 kr', 'NO kr 229', 'IS 1 299 kr', 'DK 19:90 kr']) {
    deepEqual(shown(`99 kr\n${text}`, 'SEK').filter((v) => v.startsWith('◎')), [], text);
  }
  // 自分の国の札・番号・札だけの行は証拠にしない
  deepEqual(shown('SE 199 kr', 'SEK'), ['◎199']);
  deepEqual(shown('NO 229 kr', 'NOK'), ['◎229']);
  for (const text of ['NO 5', 'DK', 'no 5 kr', 'UNO 5 kr', 'NOx 5 kr']) ok(shown(`99 kr\n${text}`, 'SEK').includes('◎99'), text);
});

test('§4-4 の 7：読む順は入れる順に依らない・unitNote は両方の順で見る・broken は読む順', () => {
  const line = (text, x, y) => ({ text, confidence: 1, box: { x, y, width: 0.3, height: 0.04 } });
  // 段違いで、じかに読む順にすると A→C（高さ）・C→B→A（左右）の輪になる
  const three = [line('A', 0.5, 0.1), line('B', 0.3, 0.115), line('C', 0.1, 0.13)];
  const orders = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]
    .map((order) => L.linesInEvidenceOrder(order.map((i) => three[i])).map((l) => l.text).join(''));
  equal(new Set(orders).size, 1, orders.join(' '));
  equal(U.orderedScreenEvidence(['RM 1', 'juta sahaja'], ['RM 1', 'Teh', 'juta sahaja'], 'MYR').unitNote, true);
  equal(U.orderedScreenEvidence(['RM 1', 'Teh', 'juta sahaja'], ['RM 1', 'juta sahaja', 'Teh'], 'MYR').unitNote, true);
  deepEqual([...U.orderedScreenEvidence(['99 kr', 'Ser 24'], ['Ser 24', '99 zł'], 'PLN').broken], ['99']);
});

test('§4-4 の 7：写真翻訳は、段落につなぐ前の行の cents・broken も見る', () => {
  equal(U.photoScreenEvidence(['RM4'], ['RM4', '50 sen'], 'MYR').cents, true);
  deepEqual([...U.photoScreenEvidence(['x'], ['99 zł', 'Ser 24'], 'PLN', ['Ser 24', '99 zł']).broken], ['99']);
  const hook = fs.readFileSync(new URL('../hooks/use-photo-translation.ts', import.meta.url), 'utf8');
  ok(hook.includes('linesInEvidenceOrder(recognized.lines).map((line) => line.text)'));
});

test('§7：値札だけの行はメモに残さない・品名から印と /単位を消す', () => {
  const only = [['TRY', '54,90 TL/kg'], ['TRY', '299 TL!'], ['TRY', '100 - 150 TL'], ['BRL', 'R$ 12,90/un'], ['SEK', '699:-'], ['SEK', '19:90 kr'],
    ['SEK', '85 kr – 110 kr'], ['NOK', 'kr 500,–'], ['DKK', '12,50 kr.'], ['CZK', '59 Kč/ks'], ['PLN', '199zł/szt.'], ['HUF', '750 Ft/dkg']];
  for (const [currency, text] of only) equal(S.isSpecPriceOnlyLine(text, currency), true, `${currency} ${text}`);
  equal(S.isSpecPriceOnlyLine('Kaffe 99 kr', 'SEK'), false);
  equal(S.stripSpecPriceMarks('Kaffe 199 kr/st', 'SEK'), 'Kaffe 199');
  equal(S.stripSpecPriceMarks('Kompas 25 K', 'CZK'), 'Kompas 25 K');
  equal(S.stripSpecPriceMarks('Seria TL kr', 'TRY'), 'Seria TL kr');
});

test('長い行（2,000 字・2 行）でも固まらない', { timeout: 120_000 }, () => {
  const fill = (unit) => unit.repeat(Math.ceil(2000 / unit.length)).slice(0, 2000);
  const units = ['1 ', '1 000 ', '000 000 ', '1.000', '12 ', 'kr ', '99 kr ', 'kr 99 ', '12,90 zł ', 'R$ 1', 'a 1 ', '12:90 ', '1 - ', '9 l ', '99 kr – ', '₺1'];
  for (const currency of [...UNIT3, 'MYR', 'PHP']) {
    for (const unit of units) {
      const text = `${fill(unit)}x\nkr ${fill('000 ')}1\n299`;
      const started = performance.now();
      S.readSpecPrices(text, currency);
      S.isSpecPriceOnlyLine(fill(unit), currency);
      S.stripSpecPriceMarks(fill(unit), currency);
      ok(performance.now() - started < 5_000, `${currency} ${unit}`);
    }
  }
});

test('§5-4・§5-5：コロンの小数は、行が分かれた形の証拠を見る前にも置き換える', () => {
  deepEqual(shown('Fotel 1\n299:50 kr', 'SEK'), ['△299.5']);
  deepEqual(shown('12\n19:90 kr', 'SEK'), ['△19.9']);
});

/** 固定の期待値を作った時の、`currency ===` の数（spec・strict・unit-note）と §3 の共有の物の要約値 */
const CURRENCY_BRANCHES = [13, 0, 2];
// 単位 4：`CURRENCY_NAMES` の `francs`・`dirhams`・`riyals` の行を分けた（設計 単位 4 §4-1）。ほかの共有の物は元のまま
const SHARED_SHA = 'abc569c059894d18451c2010d8b3ca770672e831a4efc3665f840e3c62841cf6';

// ── §9-3 の 1・2：総当たりと性質 ──
const MARKS = {
  TRY: { before: ['₺', 'TRY '], after: ['₺', ' TL', ' lira'] }, BRL: { before: ['R$ ', 'BRL '], after: [' reais', ' BRL'] },
  SEK: { before: ['SEK '], after: [' kr', ' SEK', ':-'] }, NOK: { before: ['kr ', 'NOK '], after: [' kr', ',-'] },
  DKK: { before: ['kr. ', 'DKK '], after: [' kr.', ' kroner', '.-'] }, CZK: { before: ['Kč ', 'CZK '], after: [' Kč', ' korun', ',–'] },
  PLN: { before: ['PLN '], after: [' zł', 'zł', ',-'] }, HUF: { before: ['HUF '], after: [' Ft', ',-'] },
};
/** 種を固定した乱数（mulberry32） */
const random = (seed) => () => {
  let t = (seed += 0x6d2b79f5);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
/** 文字の中の 1 つのまとまりの全部（桁の区切り・小数・空白の桁）を読んだ値。端を切った部分は入れない */
const wholeNumbers = (text) => {
  const values = new Set();
  for (const line of text.split('\n')) {
    for (const [run] of line.matchAll(/\d+(?:[.,:'’]\d+|[^\S\r\n]\d{3}(?!\d))*/g)) {
      for (const part of [run, ...run.split(/\s/).length > 1 && !/^\d{1,3}(?:\s\d{3})+(?:[.,]\d+)?$/.test(run) ? run.split(/\s/) : []]) {
        const joined = part.replace(/\s/g, '');
        const decimal = /^(.*)[.,:](\d{1,2})$/.exec(joined);
        values.add(Number(decimal ? `${decimal[1].replace(/\D/g, '')}.${decimal[2]}` : joined.replace(/\D/g, '')));
        values.add(Number(joined.replace(/\D/g, '')));
      }
    }
  }
  return values;
};

test('§9-3 の 1・2：総当たり（種は固定）で、確かな値は文字の中の 1 つのまとまりの全部と一致する', () => {
  const next = random(20261224);
  const pick = (list) => list[Math.floor(next() * list.length)];
  const forms = ['5', '12', '129', '299', '1299', '12990', '12,90', '12.90', '12,9', '1.299', '1.299,90', '1,299.90', '12,900', '0,250', '1 299', '22 990', '2 499 899', '19:90'];
  const left = ['', '', 'Kaffe ', '1. ', '4 ', '4/', '/', 'M2 ', 'x', '(', '-30% ', 'Nr 41 '];
  const right = ['', '', ' kg', ' 50', ' Kaffe', ' %', '/l', '.', ' 2', ' mil', ' 12', '-'];
  const bad = [];
  for (const [currency, marks] of Object.entries(MARKS)) {
    for (let i = 0; i < 1500; i++) {
      const value = pick(forms);
      const tag = next() < 0.5 ? `${pick(marks.before)}${value}` : `${value}${pick(marks.after)}`;
      let text = `${pick(left)}${tag}${pick(right)}`;
      if (next() < 0.3) text = `${text}\n${pick(left)}${pick(forms)}${pick(['', ...marks.after])}`;
      const whole = wholeNumbers(text);
      for (const r of S.readSpecPrices(text, currency)) if (!r.uncertain && !whole.has(Number(r.value))) bad.push([currency, text, r.value]);
    }
  }
  deepEqual(bad.slice(0, 10), []);
});

/** 区切り・印の境目で改行と空白を入れた形。確かになるのは元の額だけ。桁の組の途中で切る形は §8-2 の 9 として分ける */
test('§9-3 の 1：桁の区切り・小数・印の境目で改行と空白を入れても、違う額は確かにならない（§8-2 の 8 の名指しのほか）', () => {
  const amounts = [['1 299', 1299], ['22 990', 22990], ['12,90', 12.9], ['1.299,90', 1299.9], ['1.299', 1299], ['129,00', 129]];
  const bad = [];
  for (const [currency, marks] of Object.entries(MARKS)) {
    for (const [value, truth] of amounts) {
      for (const tag of [...marks.before.map((m) => `${m}${value}`), ...marks.after.map((m) => `${value}${m}`)]) {
        for (let at = 1; at < tag.length; at++) {
          // 数字と数字の間は「桁の組の途中」（§8-2 の 9）
          if (/\d/.test(tag[at - 1]) && /\d/.test(tag[at])) continue;
          for (const gap of ['\n', '\n ', ' \n', ' ']) {
            const text = `${tag.slice(0, at)}${gap}${tag.slice(at)}`;
            for (const r of S.readSpecPrices(text, currency)) if (!r.uncertain && Number(r.value) !== truth) bad.push(`${currency} ${JSON.stringify(text)} ${r.value}`);
          }
        }
      }
    }
  }
  // HUF は `cents` の証拠を持たない（設計 §5-5。fillér の値札は無い）。小数の印の前で切ると整数が確かになる
  deepEqual(bad.sort(), [
    'HUF "HUF 1.299 \\n,90" 1299', 'HUF "HUF 1.299\\n ,90" 1299', 'HUF "HUF 1.299\\n,90" 1299',
    'HUF "HUF 12 \\n,90" 12', 'HUF "HUF 12\\n ,90" 12', 'HUF "HUF 12\\n,90" 12',
  ]);
});

/** コロンを小数に使い得る 4 通貨で、`19:90` の札が行で割れた形（同じ行の `19 :90` はここに入れない） */
test('§9-3 の 1：`19:90` の札が行で割れても、違う額は確かにならない', () => {
  const bad = [];
  for (const currency of ['SEK', 'NOK', 'DKK', 'CZK']) {
    const marks = MARKS[currency];
    for (const tag of [...marks.before.map((m) => `${m}19:90`), ...marks.after.map((m) => `19:90${m}`)]) {
      for (let at = 1; at < tag.length; at++) {
        if (/\d/.test(tag[at - 1]) && /\d/.test(tag[at])) continue;
        for (const gap of ['\n', '\n ', ' \n']) {
          const text = `${tag.slice(0, at)}${gap}${tag.slice(at)}`;
          for (const r of S.readSpecPrices(text, currency)) if (!r.uncertain && Number(r.value) !== 19.9) bad.push(`${currency} ${JSON.stringify(text)} ${r.value}`);
        }
      }
    }
  }
  deepEqual(bad, []);
});

test('§9-3 の 2：後読みを使わない・`currency ===` を足さない・§3 の共有の物が変わっていない', () => {
  const source = (name) => fs.readFileSync(new URL(name, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const spec = source('./price-reading-spec.ts');
  const strict = source('./price-reading-strict.ts');
  const note = source('./price-unit-note.ts');
  for (const text of [spec, strict, note]) equal(/\(\?<[=!]/.test(text), false);
  deepEqual([spec, strict, note].map((text) => text.split("currency === '").length - 1), CURRENCY_BRANCHES);
  const shared = (text, name) => new RegExp(`^const ${name}\\b[^]*?;$`, 'm').exec(text)[0];
  const list = [
    ...['CURRENCY_SIGNS', 'CURRENCY_CODE_LIST', 'COUNTRY_LABELS', 'CURRENCY_NAMES', 'SCALE_WORD', 'SCALE_LETTER_TOUCHING', 'SCALE_LETTER_SPACED',
      'KNOWN_UNIT', 'COUNT_UNIT', 'RANGE_ONLY', 'OTHER_SIGNS', 'UNIT2_SIGNS', 'NON_PRICE_SPANS', 'CLUSTER', 'DECORATION', 'GROUP_SPACE', 'LEFT_OPEN',
      'TAG_WORDS_AFTER'].map((name) => shared(spec, name)),
    ...['END', 'CENTS_LINE', 'COMMON_WORDS', 'SHORT_OR_GROUPED', 'ENGLISH_SCALE'].map((name) => shared(strict, name)),
  ];
  equal(crypto.createHash('sha256').update(list.join('\n')).digest('hex'), SHARED_SHA);
});

// ── 検品の後の決め（設計「検品の後の決め」） ──
/** 4 画面（メイン・スマートカメラ・翻訳タブ・写真翻訳）の出力。組み立ては各画面と同じ */
function screens(text, currency) {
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
}
const NONE = { main: [], smart: [], tab: [], photo: [] };
const all = (list) => ({ main: list, smart: list, tab: list, photo: list });

test('検品の後の決め 1：HUF の、区切りの無い 2020〜2039 は 4 画面とも候補だけ', () => {
  for (const text of ['Árlista 2026 HUF', 'Price HUF 2026', 'Árlista HUF\n2026', 'Árlista 2026\nHUF', '2026\nPrice HUF', '2026 Ft', 'Ft 2026',
    '2026,00 Ft', '2026.- Ft', '2026,- Ft', '2020 Ft', 'HUF 2039,-']) deepEqual(screens(text, 'HUF'), NONE, text);
  deepEqual(shown('2026 Ft', 'HUF'), ['△2026']);
  // 範囲の外と、区切りの在る形は今のまま
  for (const [text, value] of [['2019 Ft', 2019], ['2040 Ft', 2040], ['1990 Ft', 1990], ['2.026 Ft', 2026], ['12026 Ft', 12026]]) deepEqual(screens(text, 'HUF'), all([value]), text);
});

test('検品の後の決め 2：SEK・NOK・DKK・CZK は、数＋コロンで終わる行が在れば下の行の後ろの印の整数を確かにしない', () => {
  for (const [currency, mark] of [['SEK', 'kr'], ['NOK', 'kr'], ['DKK', 'kr'], ['CZK', 'Kč']]) {
    for (const head of ['29:', '29 :', 'Fotel 29:', '129:', 'Meny 3:']) deepEqual(screens(`${head}\n90 ${mark}`, currency), NONE, `${currency} ${head}`);
    for (const head of ['Pris:', 'Öppet:']) deepEqual(screens(`${head}\n90 ${mark}`, currency), all([90]), `${currency} ${head}`);
  }
  // コロンを小数に使わない通貨は変えない
  for (const [currency, mark] of [['TRY', 'TL'], ['BRL', 'reais'], ['PLN', 'zł'], ['HUF', 'Ft']]) deepEqual(screens(`Meny 3:\n90 ${mark}`, currency), all([90]), currency);
});

test('検品の後の決め 3：CNY の漢字・ILS のヘブライ文字の品名は「表に無い語」（次の行との組にしない）', () => {
  for (const [currency, text] of [['CNY', '¥5\n299 牛肉面'], ['CNY', '¥5\n299牛肉面'], ['ILS', '₪5\n299 בורגר']]) {
    ok(shown(text, currency).includes('◎5'), text);
  }
  // 自分の後ろの印（その字で書く語も）が続けば、今までどおり組にする
  for (const [currency, text] of [['CNY', '¥1\n299元'], ['CNY', '¥1\n299元起'], ['CNY', '¥1\n299 人民币'], ['CNY', '¥1\n299'], ['ILS', '₪1\n299 ש"ח'], ['ILS', '₪1\n299 ₪']]) {
    ok(shown(text, currency).includes('△1'), text);
  }
});

test('守りの境目（独立検品で足した 7 つ）', () => {
  deepEqual(shown('123456 Ft', 'HUF'), ['△123456']);
  deepEqual(shown('R$ 5.899 cada litro', 'BRL'), ['△5899']);
  for (const [currency, text] of [['NOK', '99 kr\nIS 299 kr'], ['DKK', '99 kr\n19:90 kr'], ['SEK', '99 kr\nIkr 500'], ['NOK', '99 kr\nIkr 500'], ['DKK', '99 kr\nIkr 500']]) {
    deepEqual(shown(text, currency).filter((v) => v.startsWith('◎')), [], `${currency} ${text}`);
  }
  deepEqual(shown('kr 29\n(90)', 'NOK'), ['△29']);
  deepEqual(shown('R$ 29\n(90)', 'BRL'), ['△29']);
  // BRL は空白の桁を使わない
  for (const text of ['R$ 1 299,90', '1 299,90 BRL', '1 299 reais']) deepEqual(shown(text, 'BRL'), [], text);
});

test('写真翻訳の配線：読む順は、控え・翻訳中・完了のどれでも渡り、変われば値段を読み直す', () => {
  const source = (name) => fs.readFileSync(new URL(name, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const hook = source('../hooks/use-photo-translation.ts');
  const panel = source('../components/live-text/PhotoTranslationPanel.tsx');
  for (const line of [
    'let orderedLines = reused?.orderedLines ?? [];',
    'ocrCacheRef.current = { key: ocrKey, blocks, lines, orderedLines };',
    "setState({ phase: 'translating', uri, blocks: current, lines, orderedLines, needsDownload: false, slow: false });",
    "setState({ phase: 'done', uri, blocks: finalizePhotoBlocks(current), lines, orderedLines, errorCode });",
    'orderedLines: prev.orderedLines,',
  ]) ok(hook.includes(line), line);
  for (const line of [
    "const orderedLines = state.phase === 'translating' || state.phase === 'done' ? state.orderedLines : EMPTY_LINES;",
    'photoScreenEvidence(blocks.map((block) => block.original), lines, currency, orderedLines)',
    '}, [blocks, lines, orderedLines, conversion]);',
  ]) ok(panel.includes(line), line);
});

/** 渡す組（320 枚＋24 画面）で、4 画面が確かで当てた数（2026-12-24 の値）。並びは メイン・スマートカメラ・翻訳タブ・写真翻訳 */
const SURE_HITS = {
  TRY: [55, 52, 54, 54], BRL: [62, 59, 61, 61], SEK: [26, 25, 25, 25], NOK: [27, 27, 25, 25],
  DKK: [33, 30, 33, 33], CZK: [37, 36, 38, 38], PLN: [43, 43, 44, 44], HUF: [34, 33, 35, 35],
};
test('渡す組：4 画面のどれも間違いの確かは 0 で、確かで当たる数は通貨ごとに下がらない', () => {
  const hits = {};
  const wrong = [];
  for (const [currency, text, truth] of SAMPLES.flatMap(([name]) => json(name))) {
    const want = new Set(truth.map(([value]) => Number(value)));
    Object.entries(screens(text, currency)).forEach(([screen, values], i) => {
      hits[currency] ??= [0, 0, 0, 0];
      for (const value of values) {
        if (want.has(value)) hits[currency][i]++;
        else wrong.push([currency, screen, value]);
      }
    });
  }
  deepEqual(wrong, []);
  for (const [currency, floor] of Object.entries(SURE_HITS)) {
    floor.forEach((count, i) => ok(hits[currency][i] >= count, `${currency} ${i}: ${hits[currency][i]} < ${count}`));
  }
});

// ── 2 回目の検品の後の決め ──
test('コロンの別の形：全角・小さいコロンと、前の空白が何個でも、下の行の後ろの印の整数を確かにしない', () => {
  for (const [currency, mark] of [['SEK', 'kr'], ['NOK', 'kr'], ['DKK', 'kr'], ['CZK', 'Kč']]) {
    // 数だけの行は別の決まりでも下がるので、品名の後のコロンで見る
    for (const head of ['29：', '29﹕', '29 :', '29  :', '29 \u3000：', 'Fotel 29：', 'Fotel 29﹕', 'Fotel 29 :', 'Fotel 29  \u3000:']) deepEqual(screens(`${head}\n90 ${mark}`, currency), NONE, `${currency} ${JSON.stringify(head)}`);
  }
  // 割れた 2 つの行の間に、別の行が挟まっても下げる（次の行だけには絞らない）
  for (const between of ['Te', 'Te 125 kr']) ok(!screens(`29:\n${between}\n90 kr`, 'SEK').main.includes(90), between);
});

test('CNY・ILS の自分の通貨の語が次の行に続けば組にする', () => {
  for (const word of ['圆', '圓', ' 人民幣']) deepEqual(shown(`¥1\n299${word}`, 'CNY').filter((v) => v === '◎1'), [], word);
  for (const word of ['שקל', 'שקלים']) deepEqual(shown(`₪1\n299 ${word}`, 'ILS').filter((v) => v === '◎1'), [], word);
  // `起` は「から」の意味で、通貨の語でない
  ok(shown('¥1\n299起', 'CNY').includes('◎1'));
});

test('SEK：自分の印の付いた `29:90` は 4 画面とも 29.90（時刻にしない・整数の一部にしない）', () => {
  for (const [text, value] of [['29:90 kr', 29.9], ['29:90 kronor', 29.9], ['29:90 SEK', 29.9], ['29:90 kr/st', 29.9], ['1299:50 kr', 1299.5], ['12999:50 kr', 12999.5]]) {
    deepEqual(screens(text, 'SEK'), all([value]), text);
  }
  for (const text of ['29:90 kr 39:90 kr', '29:90 kronor 39:90 kronor']) {
    const got = screens(text, 'SEK');
    for (const screen of ['main', 'tab', 'photo']) deepEqual(got[screen], [29.9, 39.9], `${screen} ${text}`);
  }
  // 印の無い時刻・`kl` の後ろ・印が次の数の物は、今のまま
  for (const text of ['19:30', 'kl 19:30 kr', '19:30 kr 50']) deepEqual(screens(text, 'SEK'), NONE, text);
  // ほかの通貨は時刻のまま
  for (const currency of ['NOK', 'DKK', 'USD', 'EUR']) equal(S.specColonText('29:90 kr', currency), '29:90 kr', currency);
});

test('桁の間が細い空白・全角の空白の `1 299 kr` は、下 3 桁だけを確かにしない', () => {
  for (const space of ['\u2009', '\u202f', '\u3000', '\u00a0']) {
    for (const currency of ['SEK', 'NOK']) deepEqual(shown(`1${space}299 kr`, currency), ['△1299'], `${currency} ${space.codePointAt(0).toString(16)}`);
  }
});

test('コロンで終わる行を理由に下げるのは、後ろの印だけの 2 桁の整数だけ（画面のどこに在っても）', () => {
  for (const [currency, mark] of [['SEK', 'kr'], ['NOK', 'kr'], ['DKK', 'kr'], ['CZK', 'Kč']]) {
    for (const head of ['29:\n', '29:\nTe\n', 'Fotel 29:\n']) deepEqual(screens(`${head}90 ${mark}`, currency), NONE, `${currency} ${head}`);
    deepEqual(screens(`Lunch vecka 52:\n125 ${mark}\n95 ${mark}`, currency), all([125]), currency);
    // 4 桁（`1299`・`1 299`）は、もともと確かでない。コロンが在っても無くても同じ
    for (const amount of ['1299', '1 299']) deepEqual(S.readSpecPrices(`Meny 3:\n${amount} ${mark}`, currency), S.readSpecPrices(`Meny\n${amount} ${mark}`, currency), `${currency} ${amount}`);
    // `,` `.` で終わる行は、今までどおり 3 桁も下げる
    deepEqual(screens(`29,\n125 ${mark}`, currency), NONE, currency);
  }
  equal(U.photoScreenEvidence(['x'], ['29:'], 'SEK').splitColon, true);
  equal(U.photoScreenEvidence(['29:'], ['x'], 'SEK').splitColon, true);
});

// ── 差分の検品の後の小さい直し ──
test('時刻の後ろの `kr. 140`・`kr/pers 140`・`kr 20:30` は、時刻を額にしない', () => {
  for (const [text, time] of [['Film 19:30 kr. 140', 19.3], ['Lör 14:00\nkr. 95', 14], ['Bio 19:30\nkr/pers 140', 19.3], ['Bio 19:30 kr/person 140', 19.3], ['19:30 kr 20:30', 19.3]]) {
    for (const [screen, values] of Object.entries(screens(text, 'SEK'))) ok(!values.includes(time), `${screen} ${text}: ${values}`);
  }
  // 単位の後ろに別の値段が続く値札は、今までどおり読む
  for (const [screen, values] of Object.entries(screens('19:50 kr/st 2 för 35 kr', 'SEK'))) ok(values.includes(19.5), screen);
});

test('NOK・DKK：スウェーデンの札の証拠は、4〜5 桁・`kronor`・空白の桁の `29:90` も', () => {
  for (const currency of ['NOK', 'DKK']) {
    for (const other of ['1299:50 kr', '12999:50 kr', '29:90 kronor', '1 299:50 kr', '1\u3000299:50 kr']) {
      deepEqual(shown(`99 kr\n${other}`, currency).filter((v) => v === '◎99'), [], `${currency} ${other}`);
    }
    ok(shown('99 kr\n19:30 kr. 140', currency).includes('◎99'), currency);
  }
});

test('数＋コロンだけの行が在る画面は、3 桁の後ろの印の額も候補だけ（語の在る行は 2 桁だけ）', () => {
  for (const [currency, mark] of [['SEK', 'kr'], ['NOK', 'kr'], ['DKK', 'kr'], ['CZK', 'Kč']]) {
    for (const head of ['1:', '12:', '129：', ' 3 : ']) deepEqual(screens(`${head}\n299 ${mark}`, currency), NONE, `${currency} ${head}`);
    deepEqual(screens(`12:\nTe\n990 ${mark}`, currency), NONE, currency);
    deepEqual(screens(`Lunch vecka 52:\n125 ${mark}`, currency), all([125]), currency);
  }
});
