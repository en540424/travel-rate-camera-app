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

const PLAIN = [['SEK', '699:-', [699]], ['SEK', 'Jacka 299:-', [299]], ['NOK', '895,-', [895]], ['DKK', '299,-', [299]], ['DKK', '1.190,–', [1190]],
  ['DKK', '299.-', [299]], ['DKK', '1.500.-', [1500]],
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

test('門（H-X74＝A）：開いた通貨は、横線の札は本番の入口と翻訳の組み立てでも同じ判断', () => {
  
  for (const [currency, text, value] of [['SEK', '699:-', 699], ['NOK', '895,-', 895], ['DKK', '299,-', 299], ['PLN', '279,-', 279]]) {
    for (const [lines, want] of [[[text], [value]], [[text, '€ 9'], []]]) {
      const evidence = U.orderedScreenEvidence(lines, lines, currency);
      const got = L.extractTranslationPrices(text, currency, (v) => E.extractConfidentPriceCandidates(v, currency, evidence));
      deepEqual(got, want, `${currency} ${lines.join(' / ')}`);
    }
  }
  for (const currency of ['CHF', 'ZAR', 'CZK', 'HUF', 'AED', 'SAR', 'EGP', 'CNY', 'INR', 'ILS', 'HKD']) deepEqual(E.ocrPriceReadingEnabled(currency), false, currency);
});

// ── 独立監査の直し（2026-12-26）─────────────────────────────────────────
/** 4 画面の確かな値（1 度でも出た物） */
const anySure = (text, currency) => [...new Set(Object.values(screens(text, currency)).flat())].sort((a, b) => a - b);

/** 通貨ごとの確かにできる横線の形・国の札と国名 */
const HOME = {
  SEK: { dash: ':-', tags: ['SE', 'S', 'SWE'], name: 'Sverige' },
  NOK: { dash: ',-', tags: ['NO', 'N', 'NOR'], name: 'Norge' },
  DKK: { dash: [',-', '.-'], tags: ['DK', 'DNK'], name: 'Danmark' },
  PLN: { dash: ',-', tags: ['PL', 'POL'], name: 'Polska' },
  CZK: { dash: ',-', tags: ['CZ', 'CZE'], name: 'Česko' },
  CHF: { dash: ['.–', '.-'], tags: ['CH', 'CHE', 'SUI'], name: 'Schweiz' },
};
const AWAY = [['D', 'Deutschland'], ['A', 'Österreich'], ['N', 'Norge'], ['S', 'Sverige'], ['DK', 'Danmark'], ['FIN', 'Suomi'], ['F', 'France'], ['I', 'Italia'], ['PL', 'Poland'], ['CZE', 'Tschechien'], ['SWE', 'Ruotsi'], ['DEU', 'Allemagne']];
/** 複数の国の札：[通貨, 文, 自分の国の額]。同じ横線の形どうしで、札の付け方を変える */
const MULTI = Object.entries(HOME).flatMap(([currency, home]) => AWAY.filter(([tag]) => !home.tags.includes(tag)).filter(([, name]) => name !== home.name)
  .flatMap(([tag, name]) => [home.dash].flat().flatMap((dash) => {
    const [own, other] = [`199${dash}`, `229${dash}`];
    const mine = home.tags[0];
    return [
      `${mine} ${own}\n${tag} ${other}`, `${mine} ${own} / ${tag} ${other}`, `(${mine}) ${own} (${tag}) ${other}`, `${own} (${mine})\n${other} [${tag}]`,
      `${home.name} ${own}\n${name} ${other}`, `${home.name}\n${own}\n${name}\n${other}`, `${tag}\n${other}\n${own}`,
      `${mine} ${tag}\n${own}\n${other}`, `${tag}/${mine}\n${own} ${other}`, `${mine} | ${own}\n${tag} | ${other}`, `${mine} – ${own}\n${tag} – ${other}`,
    ].map((text) => [currency, text, 199]);
  })));

test('監査の重大 1：複数の国の札で、違う国の額が確かにならない', () => {
  ok(MULTI.length >= 300, String(MULTI.length));
  const bad = MULTI.filter(([currency, text, own]) => anySure(text, currency).some((v) => v !== own));
  deepEqual(bad.slice(0, 10), []);
  const named = [
    ['SEK', 'Sverige 49:-\nNorge 55,-\nDanmark 45,-', [49]], ['DKK', 'S 199:- N 229,- DK 179,-', [179]], ['NOK', 'SWE 199:-\nNOR 229,-', [229]],
    ['NOK', '(S) 199:- (N) 229,-', [229]], ['NOK', '199:-\n229,-\n179,-', [229, 179]], ['CHF', 'D 6,– / A 6,90 / CH 9.–', [9]],
    ['CHF', 'Deutschland 6,–\nSchweiz 9.–', [9]], ['CHF', '12,– (D)\n18.– (CH)', [18]], ['SEK', '199:-\nTyskland', []], ['PLN', '199,-\nNiemcy', []],
  ];
  deepEqual(named.filter(([currency, text, own]) => anySure(text, currency).some((v) => !own.includes(v))), []);
});

test('監査の重大 1：確かにできる横線の形は通貨ごとに決まる（DKK は `,-` と `.-`）。違う形が画面に混ざれば全部候補', () => {
  check([['SEK', '699:-', [699]], ['SEK', '699:–', [699]], ['NOK', '699,-', [699]], ['DKK', '699,–', [699]], ['DKK', '299.-', [299]], ['DKK', '299.–', [299]], ['DKK', 'Kaffe 45.-\nBulle 55.–', [45, 55]], ['DKK', 'DK Kaffe 45.-', [45]], ['DKK', 'Kaffe 45.-', [45]], ['PLN', '699,-', [699]], ['CZK', '699,—', [699]], ['CHF', '12.-', [12]]]);
  check([['SEK', '699,-'], ['SEK', '699.-'], ['SEK', '699;-'], ['NOK', '699:-'], ['PLN', '279.-'], ['CZK', '279:-'], ['CHF', '12,–']], []);
  for (const [currency, own, other] of [['SEK', '49:-', '55,-'], ['NOK', '49,-', '55:-'], ['DKK', '49,-', '55:-'], ['DKK', '49.-', '55;-'], ['PLN', '49,-', '55;-'], ['CHF', '9.–', '6,–']]) {
    deepEqual(anySure(`Kaffe ${own}\nBulle ${other}`, currency), [], currency);
    deepEqual(anySure(`Bulle ${other}\nKaffe ${own}`, currency), [], currency);
  }
});

test('監査の小：番号の語の後ろと日付の形の横線は候補', () => {
  check([['CHF', 'Zimmer 204.–'], ['SEK', 'Rum 204:-'], ['NOK', 'Nr 14,-'], ['CHF', 'Linie 12.–'], ['DKK', 'Bord 12,-'], ['PLN', 'Pokój 204,-'], ['SEK', 'Spår 12:-'],
    ['CHF', 'Gleis 7.–'], ['NOK', 'Rom nr. 204,-'], ['DKK', '26.12,-'], ['NOK', '1.5,-'], ['CHF', 'Zimmer\n204.–'], ['SEK', 'Bus:\n12:-']], []);
});

test('監査の小：ほかの通貨の印の見落とし', () => {
  for (const [currency, text] of [['SEK', '99:-'], ['NOK', '99,-'], ['CHF', '99.–']]) {
    for (const other of ['9 eur', '9 usd', '9 pln', '9 huf', 'huf 900', '900 Ft', 'Europreis 9', '9,50 e', '50 kn', '5 KM', '50 DH', '50 try', 'cop 5']) {
      deepEqual(anySure(`${text}\n${other}`, currency), [], `${currency} ${other}`);
    }
    // 距離・英語の語は、ほかの通貨の印と見ない
    for (const fine of ['5 km', 'try our coffee', 'a cup']) deepEqual(anySure(`${text}\n${fine}`, currency), [99], `${currency} ${fine}`);
  }
});

test('監査の試験の穴：`12,--`・1 行に 2 つの横線・CHF の `Fr.`・引く記号・範囲の語', () => {
  check([['NOK', '12,--'], ['NOK', '12,-='], ['CHF', '12.--'], ['CHF', '12.-='], ['SEK', '−40:-']], []);
  check([['CHF', 'Kaffee 12.–  Kuchen 14.–', [14]], ['CHF', 'Fr. 5\n12.–', [5, 12]]]);
  for (const word of ['bis', 'til', 'till', 'do']) check([['SEK', `24:- ${word} 28`]], []);
});

const values = (text, currency) => S.readSpecPrices(text, currency).map((r) => r.value + (r.uncertain ? '?' : ''));

test('監査の中 1：値札だけの行の式は、印と横線の繰り返しで倍々にならない（長い行でも）', () => {
  for (const currency of Object.keys(S.PRICE_READING_SPECS)) {
    for (const unit of ['1.-', '1,-', '1,–', ',-', 'kr.,-', 'SEK,-', 'Kč,-', 'PLN.-', 'HUF:-', 'CA$$', 'CA$ $', 'CA$$ ']) {
      // 倍々だと 26 回で数秒になる（直っていれば長さに比例）
      const line = `99 ${unit.repeat(26)}x`;
      const started = performance.now();
      S.isSpecPriceOnlyLine(line, currency);
      const ms = performance.now() - started;
      ok(ms < 100, `${currency} ${unit} ${Math.round(ms)}ms`);
    }
  }
  for (const [line, currency] of [['699:-', 'SEK'], ['99,- kr', 'NOK'], ['12,–', 'PLN'], ['5;—', 'DKK'], ['CA$ 5 $CA', 'CAD'], ['5 $CA$', 'CAD']]) {
    ok(S.isSpecPriceOnlyLine(line, currency), `${currency} ${line}`);
  }
  for (const [line, currency] of [['5:-', 'USD'], ['5;-', 'CHF']]) deepEqual(S.isSpecPriceOnlyLine(line, currency), false, line);
});

test('監査の中 2：ZAR の道路の番号（the・off・Corner の後ろと、& でつないだ番号）は候補', () => {
  deepEqual(values('Just off the R27\nBurger R89.90', 'ZAR'), ['27.00?', '89.90']);
  deepEqual(values('The R44\nBurger R95.00', 'ZAR'), ['44.00?', '95.00']);
  deepEqual(values('Corner R44 & R304\nCoffee R25.00', 'ZAR'), ['44.00?', '304.00?', '25.00']);
  deepEqual(values('Off R101\nTea R15.00', 'ZAR'), ['101.00?', '15.00']);
  deepEqual(values('Save 20% off\nBurger R89', 'ZAR'), values('Burger R89', 'ZAR'));
});

test('監査の中 3：SEK の時刻としてあり得ないコロンの額と `kr 49` は候補（確かにはしない）', () => {
  for (const [text, want] of [['29:90', ['29.90?']], ['89:90/kg', ['89.90?']], ['129:50/kg', ['129.50?']], ['Smör 500 g 59:90', ['59.90?']], ['kr 49', ['49.00?']], ['Kr. 149', ['149.00?']],
    ['19:30', []], ['kl 29:90', []], ['Skala 1:100', []]]) deepEqual(values(text, 'SEK'), want, text);
  deepEqual(values('29:90 kr', 'SEK'), ['29.90']);
});

test('監査の中 4：ZAR の後ろに量の単位が在る額は、前の数も候補に', () => {
  deepEqual(values('R5 500 g', 'ZAR').filter((v) => v.startsWith('5.')), ['5.00?']);
  deepEqual(values('R29 750 ml', 'ZAR').filter((v) => v.startsWith('29.')), ['29.00?']);
  deepEqual(values('R12 500', 'ZAR').filter((v) => v.startsWith('12.')), []);
});

test('監査の重大 1（続き）：国の札が並ぶ見出しの行・札と額の間の区切り', () => {
  check([['SEK', 'SE NO DK\n199:-\n229:-\n179:-'], ['SEK', 'SE/NO/DK\n199:- 229:- 179:-'], ['NOK', 'S N DK\n199,-\n229,-\n179,-'], ['CHF', 'D A CH\n6.–\n6.90\n9.–'],
    ['CHF', 'D | A | CH\n6.–\n9.–'], ['SEK', 'D.A.CH\n9:-'], ['SEK', 'NO | 229:-'], ['SEK', 'NO – 229:-'], ['SEK', 'N. 229:-'], ['SEK', 'NO/229:-']], []);
  // 自分の札だけの行は、今までどおり
  check([['SEK', 'SE S\n199:-', [199]]]);
});

test('監査の中 3（続き）：`kr 12 990` の頭の数は候補に足さない', () => {
  for (const text of ['kr 12 990', 'kr 129 900', 'kr 12\u00a0990', 'kr 12\u202f990']) deepEqual(values(text, 'SEK'), [], text);
});

test('DKK の 2 つの形：`,-` と `.-` が 1 つの画面に混ざれば全部候補', () => {
  for (const [a, b] of [['49,-', '55.-'], ['49,–', '55.-'], ['49.-', '55,—']]) {
    for (const text of [`Kaffe ${a}  Bulle ${b}`, `Kaffe ${a}\nBulle ${b}`, `Bulle ${b}\nKaffe ${a}`, `Kaffe ${a}\nTe\nBulle ${b}`]) deepEqual(anySure(text, 'DKK'), [], text);
  }
  // 段落につながなかった行の形も数える
  const evidence = U.photoScreenEvidence(['299.-'], ['299.-', '45,-'], 'DKK');
  deepEqual(sure(S.readSpecPrices('299.-', 'DKK', evidence)), []);
});

test('DKK の `.-` も、ほかの「候補だけ」の理由はそのまま', () => {
  check([['DKK', '24.- 28.'], ['DKK', '24.- bis 28.12.'], ['DKK', '24.-\n28. december'], ['DKK', '26.12.-'], ['DKK', 'Bord 12.-'], ['DKK', 'Nr. 14.-'], ['DKK', 'Rum\n204.-'],
    ['DKK', 'CH 49.-'], ['DKK', '49.– CHF'], ['DKK', 'Schweiz\n49.-'], ['DKK', 'CH Kaffee 5.–'], ['DKK', 'CH: Rösti 12.-'], ['DKK', 'Kaffee 5.–\nRösti CH'], ['DKK', 'DE Kaffee 5.-'], ['DKK', 'NL Koffie 5.-'], ['DKK', 'SE Kaffe 45,-'], ['DKK', 'DE: Kaffee 5.-'], ['DKK', 'Menu\nNL | Koffie 5.-'], ['DKK', 'DE 199.-'], ['DKK', '€ 9\n299.-'], ['DKK', 'Fr. 5\n299.-'], ['DKK', '299 :-\n45.-']], []);
});

const DASH_OF = { SEK: ':-', NOK: ',-', DKK: ',-', CZK: ',-', PLN: ',-', CHF: '.–' };

test('監査の重大 1（続き）：行の頭の国の札と品名（`DE Kaffee 229,-`）は、6 通貨の全部で候補', () => {
  for (const [currency, d] of Object.entries(DASH_OF)) {
    for (const text of [`DE Kaffee 229${d}`, `DE: Koffie 229${d}`, `NL | Kaffe 229${d}`, `AT – Te 229${d}`, `Menu\nDE Kaffee 229${d}`, `DE Kaffee\n229${d}`, `DE 0,5 l Bier 229${d}`, `Kaffe 199${d}\nFR Kaffe 229${d}`]) {
      deepEqual(anySure(text, currency), [], `${currency} ${text}`);
    }
    deepEqual(anySure(`Kaffee 229${d}`, currency), [229], currency);
  }
});

test('監査の重大 1（続き）：`CH`・`CHE`・`SUI` はどこに在っても候補（CHF では自分の札）', () => {
  for (const [currency, d] of Object.entries(DASH_OF)) {
    for (const text of [`Rösti CH\nKaffee 229${d}`, `Kaffee 229${d}\nmade in SUI today`, `Menu CHE Kaffee 229${d}`]) {
      deepEqual(anySure(text, currency), currency === 'CHF' ? [229] : [], `${currency} ${text}`);
    }
  }
});

test('普通の語と同じ字の札（`FRA`・`IS`・`DEN`）は、その通貨では値段を下げない', () => {
  for (const [currency, words] of [['SEK', ['IS', 'DEN']], ['NOK', ['FRA', 'IS', 'DEN']], ['DKK', ['FRA', 'IS']]]) {
    const d = DASH_OF[currency];
    for (const word of words) for (const text of [`${word} 99${d}`, `${word} STORE 99${d}`, `${word}\n99${d}`]) deepEqual(anySure(text, currency), [99], `${currency} ${text}`);
  }
  // 札としか読めない形（括弧・横線の後ろ・札が並ぶ見出し）は国の札のまま
  for (const [currency, d, own] of [['NOK', ',-', 'NO'], ['DKK', ',-', 'DK']]) {
    for (const text of [`229${d} (FRA)`, `229${d} FRA`, `${own} FRA\n229${d}`]) deepEqual(anySure(text, currency), [], `${currency} ${text}`);
  }
  // 外していない通貨では今までどおり国の札
  deepEqual(anySure('FRA 229:-', 'SEK'), []);
  deepEqual(anySure('IS 229,-', 'CZK'), []);
});

test('画面全体で見る：横線の額が 2 つ以上なら、ほかの国の札は行のどこに在っても候補（6 通貨）', () => {
  for (const [currency, d] of Object.entries(DASH_OF)) {
    const [a, b] = [`199${d}`, `229${d}`];
    for (const text of [`Kaffe ${a} / NL Kaffe ${b}`, `Kaffe ${a} | DE Kaffee ${b}`, `Kaffe ${a}\nMenu DE Kaffee ${b}`, `Kaffe ${a}\n• DE Kaffee ${b}`, `Kaffe ${a}\n1. DE Kaffee ${b}`,
      `Kaffee ${b} heute DE\nKaffe ${a}`, `Kaffe ${b}\nKaffe ${b}\nfra NL import`]) deepEqual(anySure(text, currency), [], `${currency} ${text}`);
    // 同じ値でも 2 つと数える
    deepEqual(anySure(`Kaffe ${a}\nMenu DE Kaffee ${a}`, currency), [], currency);
    // ハイフンでつながる品名は、札と見ない。札が無ければ確か
    deepEqual(anySure(`Nya IT-TILLBEHÖR ${a}\nNy NL-OST ${b}`, currency), [199, 229], currency);
  }
});

test('普通の語と同じ字の札は、自分の国かほかの国の札が画面に在る時だけ国の札', () => {
  for (const [currency, words] of [['SEK', ['IS', 'DEN']], ['NOK', ['FRA', 'IS', 'DEN']], ['DKK', ['FRA', 'IS']]]) {
    const [d, own] = [DASH_OF[currency], currency.slice(0, 2)];
    for (const word of words) {
      deepEqual(anySure(`${word} 199${d}\n${word} 99${d}`, currency), [99, 199], `${currency} ${word}`);
      for (const text of [`${own} 199${d}\n${word} 229${d}`, `${word} 229${d}\n${own} 199${d}`, `NL 199${d}\n${word} 229${d}`, `Kaffe 199${d} ${own}\nKaffe ${word} 229${d}`]) deepEqual(anySure(text, currency), [], `${currency} ${text}`);
    }
  }
});

test('国を付けた通貨の印（`sFr`・`Dkr`・`n.kr.` ほか）：ほかの通貨の物は候補、自分の物は確かのまま', () => {
  const OWN = { SEK: ['Skr', 's.kr.'], NOK: ['Nkr', 'n.kr.'], DKK: ['Dkr', 'd.kr.'], CZK: [], PLN: [], CHF: ['sFr', 'sFr.', 'SFR', 'Sfr'] };
  const marks = Object.values(OWN).flat().concat(['dkr', 'nkr', 'SKR']);
  for (const [currency, d] of Object.entries(DASH_OF)) {
    const own = OWN[currency].map((mark) => mark.toLowerCase().replaceAll('.', ''));
    for (const mark of marks) {
      const mine = own.includes(mark.toLowerCase().replaceAll('.', ''));
      for (const text of [`179${d} ${mark}`, `${mark}\n179${d}`, `179${d}\n12 ${mark}`, `${mark} 12${d}\n179${d}`]) {
        if (mine) continue;
        ok(!anySure(text, currency).includes(179), `${currency} ${text} ${anySure(text, currency)}`);
      }
      if (mine) deepEqual(anySure(`${mark}\n179${d}`, currency), [179], `${currency} ${mark}`);
    }
    // 語の途中には当たらない
    deepEqual(anySure(`Dkrone Skrue asfr\n179${d}`, currency), [179], currency);
  }
});

test('1 字の札は、離れた所に在っても数えない（`Oslo S`）', () => {
  check([['NOK', 'Oslo S\nKaffe 39,-\nBolle 25,-', [39, 25]]]);
});

test('下げ過ぎ：`Tax free` は通貨の印に数えない', () => {
  check([['NOK', 'Tax free\n99,-', [99]], ['SEK', 'TAX-FREE 99:-', [99]]]);
});

test('自分のコードの付いた額が在る画面の、裸の横線の額は候補（6 通貨）', () => {
  for (const [currency, d] of Object.entries(DASH_OF)) {
    for (const text of [`Buffet 299${d}\n${currency} 459`, `${currency} 459\nBuffet 299${d}`, `Buffet 299${d}\n459 ${currency}`, `Buffet 299${d}\n459${d} ${currency}`, `Buffet 299${d}\n${currency.toLowerCase()} 459`]) {
      ok(!anySure(text, currency).includes(299), `${currency} ${text}`);
    }
    // 数に接しないコードは、今までどおり
    ok(anySure(`Priser i ${currency}\nBuffet 299${d}`, currency).includes(299), currency);
  }
});
