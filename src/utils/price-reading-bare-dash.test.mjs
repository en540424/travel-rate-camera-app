// H-X73（Human 2026-12-25）：通貨名の無い横線の札は、ほかの通貨の印が画面に無く、ほかの「候補だけ」の理由も無い時だけ確か
import { register } from 'node:module';
import { test } from 'node:test';
import { deepEqual, ok } from 'node:assert/strict';

globalThis.__DEV__ = false;
register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const S = await import('./price-reading-spec.ts');
const U = await import('./price-unit-note.ts');
const E = await import('./extract-prices.ts');
const L = await import('../lib/live-text-core.ts');

const sure = (list) => list.filter((r) => !r.uncertain).map((r) => Number(r.value));
/** 4 画面。main＝全文を一度に読む。ほかは 1 行ずつ＋画面の全部の行の証拠（smart は行の 1 つ目） */
const screens = (text, currency) => {
  const lines = text.split('\n');
  const tracked = U.orderedScreenEvidence(lines, lines, currency);
  const photo = U.photoScreenEvidence(lines, lines, currency);
  const each = (options) => lines.flatMap((line) => sure(S.readSpecPrices(line, currency, options)));
  return { main: sure(S.readSpecPrices(text, currency)), smart: each({ ...tracked, firstOnly: true }), live: each(tracked), photo: each(photo) };
};
const all = (value) => ({ main: value, smart: value, live: value, photo: value });
const check = (cases, want) => {
  const bad = cases.filter(([currency, text, value]) => JSON.stringify(screens(text, currency)) !== JSON.stringify(all(want ?? value)))
    .map(([currency, text]) => [currency, text, screens(text, currency)]);
  deepEqual(bad, []);
};

const PLAIN = [['SEK', '699:-', [699]], ['SEK', 'Jacka 299.-', [299]], ['NOK', '895,-', [895]], ['DKK', '299.-', [299]], ['DKK', '1.190,–', [1190]],
  ['CZK', '190,–', [190]], ['PLN', '279,-', [279]], ['CHF', '12.–', [12]], ['CHF', 'Rösti 28.-', [28]], ['CHF', "1'250.–", [1250]], ['SEK', '99:-/kg', [99]]];

test('ほかの通貨の印が無い画面では確か（6 通貨・4 画面）', () => check(PLAIN));

test('ほかの通貨の印が画面の別の行に在れば、候補だけ', () => {
  const others = ['€ 9', '9 €', 'EUR 9,50', '$5', '£4', '¥100', 'Preise in EUR', 'Priser i USD', 'Euro 5', '100 Ft', 'PRICES IN ISK', '5 lei', 'R$ 9', 'Fr. 199',
    'TL 50', 'R 99', '50 kronen'];
  const rows = PLAIN.flatMap(([currency, text]) => others.filter((o) => !(currency === 'CHF' && o === 'Fr. 199'))
    .flatMap((o) => [[currency, `${o}\n${text}`], [currency, `${text}\n${o}`]]));
  const bad = rows.filter(([currency, text]) => {
    const dash = text.split('\n').find((l) => PLAIN.some(([c, t]) => c === currency && t === l));
    const value = PLAIN.find(([c, t]) => c === currency && t === dash)[2][0];
    return Object.values(screens(text, currency)).some((list) => list.includes(value));
  });
  deepEqual(bad.slice(0, 10), []);
});

test('分け合う kr：北欧は自分の通貨、CZK・PLN・CHF では他国', () => {
  check([['SEK', '699:-\n20 kr', [699, 20]]]);
  for (const currency of ['CZK', 'PLN', 'CHF']) deepEqual(screens('20 kr\n279,-', currency).live.includes(279), false, currency);
});

test('国の札・国違いの証拠が在れば候補だけ', () => {
  check([['SEK', 'NO 229:-'], ['SEK', 'DK: 229:-'], ['SEK', 'NO\n229:-'], ['SEK', 'FI 29,-'], ['NOK', 'SE 199,-'], ['DKK', 'DE 199,-'], ['CZK', 'SK 199,-'],
    ['PLN', 'CZ 199,-'], ['CHF', 'AT 12.–'], ['SEK', '229:-\nnorske kroner'], ['NOK', '229,-\nSEK'], ['CHF', 'Mo–Fr\n12.–']], []);
  check([['SEK', 'SE 199:-', [199]], ['NOK', 'NO 229,-', [229]]]);
});

test('割れた数・番号・年・日付・範囲は候補だけ', () => {
  check([['SEK', '1299:-'], ['CZK', '1 190,–'], ['SEK', '2026:-'], ['CHF', '2026.–'], ['CHF', '1250.–'], ['CHF', '12.00'], ['CHF', '12.='], ['CHF', '12.--'],
    ['CHF', '–.95'], ['SEK', '699 :-'], ['SEK', '699;-'], ['SEK', 'kr 699:-'], ['CHF', 'Rp 12.–'], ['SEK', '-50:-'], ['SEK', '4/99:-'], ['SEK', 'M2 179:-'],
    ['SEK', '24.- 28.'], ['DKK', '24.-–28.12.'], ['DKK', '24.- bis 28.12.'], ['CZK', '24,-\n28. prosince'], ['CHF', '24.–\n28. Dezember'], ['PLN', '24,-\n- 28.12.'],
    ['SEK', '12\n90:-'], ['SEK', '1\n250:-'], ['CHF', '1\n250.–'], ['CHF', '1.\n250.–'], ['CZK', '190,–\ntis. Kč'], ['SEK', '10:-\n,50']], []);
  // 前の行の品名の終わりの数と組の形（`Ser 24`⏎`50 zł` と同じ決め）
  for (const [currency, text] of [['PLN', 'Ser 24\n50,-'], ['CHF', 'Brot 24\n50.–'], ['SEK', 'kr 1\n299:-']]) {
    const read = screens(text, currency);
    deepEqual(read.live.some((v) => v === 50 || v === 299), false, `${currency} ${text}`);
  }
});

test('対象外の通貨（HUF ほか）は変わらない', () => {
  check([['HUF', '699,-'], ['TRY', '699,-'], ['BRL', '699,-']], []);
});

test('印の切れ目：横線の後ろの Fr.・横線の範囲と / の後ろ', () => {
  check([['SEK', '12.– Fr.', []], ['CHF', 'CHF 10.–/20.–', []]]);
});

test('長い行（2,000 字）の横線の札でも固まらない', { timeout: 60_000 }, () => {
  const fill = (unit) => unit.repeat(Math.ceil(2000 / unit.length)).slice(0, 2000);
  for (const currency of ['SEK', 'NOK', 'CZK', 'CHF']) {
    for (const unit of ['99:- ', '12.– ', '1 000,- ', 'NO ', '24,- - ', 'kr   ']) {
      const started = performance.now();
      S.readSpecPrices(`${fill(unit)}x\n12.–\n28. 1`, currency);
      S.readSpecPrices(`a${' '.repeat(2000)}12.– 13.– 14.–`, currency);
      ok(performance.now() - started < 5_000, `${currency} ${unit}`);
    }
  }
});

test('写真翻訳：段落につながなかった行の印も見る', () => {
  const evidence = U.photoScreenEvidence(['699:-'], ['699:-', '€ 9'], 'SEK');
  deepEqual(sure(S.readSpecPrices('699:-', 'SEK', evidence)), []);
});

test('門（H-X74＝A）：8 通貨は開き、横線の札は本番の入口と翻訳の組み立てでも同じ判断', () => {
  
  for (const [currency, text, value] of [['SEK', '699:-', 699], ['NOK', '895,-', 895], ['DKK', '299.-', 299], ['PLN', '279,-', 279], ['CHF', '12.–', 12]]) {
    for (const [lines, want] of [[[text], [value]], [[text, '€ 9'], []]]) {
      const evidence = U.orderedScreenEvidence(lines, lines, currency);
      const got = L.extractTranslationPrices(text, currency, (v) => E.extractConfidentPriceCandidates(v, currency, evidence));
      deepEqual(got, want, `${currency} ${lines.join(' / ')}`);
    }
  }
  for (const currency of ['CZK', 'HUF', 'AED', 'SAR', 'EGP', 'CNY', 'INR', 'ILS', 'HKD']) deepEqual(E.ocrPriceReadingEnabled(currency), false, currency);
});
