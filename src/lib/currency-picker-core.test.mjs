/**
 * 通貨の選択の純粋な部分（W-03・設計書 §2-4・§7-3）：よく使う通貨の並び・最近使った通貨・検索・選んだ通貨の受け渡し。
 * 合格の線：今の7通貨しか使わない利用者の一覧は、今までと同じ中身・同じ順（手数が増えない）。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const P = await import('./currency-picker-core.ts');
const C = await import('../constants/currencies.ts');
const { DICTIONARIES } = await import('../i18n/dict/index.ts');
const { createTranslator } = await import('../i18n/i18n-core.ts');

/** W-03 より前の「通貨を選ぶ」の一覧（CURRENCY_CODES の順）・旅行の作成の通貨ボタンの順 */
const OLD_LIST = ['USD', 'KRW', 'TWD', 'THB', 'EUR', 'GBP', 'JPY'];
const tJa = createTranslator(DICTIONARIES, 'ja');
const tEn = createTranslator(DICTIONARIES, 'en');
const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');

test('よく使う通貨：今の7通貨しか使わない利用者（最近なし・選んでいるのは7通貨のどれか）は、前の一覧と同じ中身・同じ順', () => {
  deepEqual(P.popularCurrencyCodes(), OLD_LIST);
  deepEqual([...P.BASE_POPULAR_CURRENCIES], OLD_LIST);
  for (const sel of OLD_LIST) deepEqual(P.popularCurrencyCodes({ selected: sel }), OLD_LIST, sel);
  // 使用中の旅行・既定の基準通貨も7通貨なら増えない
  deepEqual(P.popularCurrencyCodes({ selected: 'USD', pinned: ['KRW', 'JPY', undefined, null], recent: [] }), OLD_LIST);
  // 7通貨だけの最近使った通貨でも、並びは変わらない（新しい順に並べ替えない）
  deepEqual(P.popularCurrencyCodes({ recent: ['JPY', 'USD', 'GBP'] }), OLD_LIST);
});

test('よく使う通貨：先頭に今の7通貨、その後ろに「選んでいる → 固定で出す → 最近」の7通貨に無いものを重複なく足す', () => {
  deepEqual(P.popularCurrencyCodes({ selected: 'CNY' }), [...OLD_LIST, 'CNY']);
  deepEqual(
    P.popularCurrencyCodes({ selected: 'CNY', pinned: ['AUD', 'CNY', 'USD'], recent: ['PLN', 'AUD', 'CHF'] }),
    [...OLD_LIST, 'CNY', 'AUD', 'PLN', 'CHF'],
  );
  // 表に無い値・文字列でない値は入れない
  deepEqual(P.popularCurrencyCodes({ selected: 'XXX', pinned: ['cny', 5, null, {}], recent: ['XYZ', 'HKD'] }), [...OLD_LIST, 'HKD']);
  // 先頭の7つは常に今の順
  for (const sel of C.CURRENCY_CODES) deepEqual(P.popularCurrencyCodes({ selected: sel }).slice(0, 7), OLD_LIST, sel);
});

test('最近使った通貨：先頭へ寄せ・重複を除き・8件で切る・表に無いコードは足さない', () => {
  deepEqual(P.pushRecentCurrency([], 'CNY'), ['CNY']);
  deepEqual(P.pushRecentCurrency(['CNY', 'AUD'], 'AUD'), ['AUD', 'CNY']);
  deepEqual(P.pushRecentCurrency(['CNY', 'AUD'], 'PLN'), ['PLN', 'CNY', 'AUD']);
  const nine = ['AED', 'AUD', 'BRL', 'CAD', 'CHF', 'CNY', 'CZK', 'DKK'];
  equal(P.MAX_RECENT_CURRENCIES, 8);
  deepEqual(P.pushRecentCurrency(nine, 'EGP'), ['EGP', ...nine.slice(0, 7)]);
  equal(P.pushRecentCurrency(nine, 'EGP').length, 8);
  deepEqual(P.pushRecentCurrency(['CNY'], 'XXX'), ['CNY']);
  deepEqual(P.pushRecentCurrency(['CNY'], null), ['CNY']);
  deepEqual(P.pushRecentCurrency(['CNY', 'XXX', 'CNY'], 'AUD'), ['AUD', 'CNY']);
});

test('最近使った通貨の保存の形（currency_recent_v1）：JSON の配列・壊れた値は空・表に無いコードと重複は落とし・8件で切る', () => {
  equal(P.CURRENCY_RECENT_KEY, 'currency_recent_v1');
  deepEqual(P.parseRecentCurrencies('["CNY","AUD"]'), ['CNY', 'AUD']);
  deepEqual(P.parseRecentCurrencies(P.serializeRecentCurrencies(['CNY', 'AUD', 'PLN'])), ['CNY', 'AUD', 'PLN']);
  for (const bad of [null, undefined, '', 'abc', '{', '{"a":1}', '"CNY"', '123', 'null', 'true']) deepEqual(P.parseRecentCurrencies(bad), [], String(bad));
  deepEqual(P.parseRecentCurrencies('["XXX","CNY","cny","CNY",5,null,"AUD"]'), ['CNY', 'AUD']);
  equal(P.parseRecentCurrencies(JSON.stringify(C.CURRENCY_CODES)).length, 8);
  equal(P.serializeRecentCurrencies(C.CURRENCY_CODES), JSON.stringify(C.CURRENCY_CODES.slice(0, 8)));
});

test('通貨選択の区分：最近が無ければ今までと同じ「よく使う通貨」（7通貨）から始まり、同じ通貨が2つの区分に出ない', () => {
  const none = P.pickerSections();
  deepEqual(none.recent, []);
  deepEqual(none.popular, OLD_LIST);
  deepEqual(none.all, C.CURRENCY_CODES.slice(7));
  // 7通貨だけの最近使った通貨は、最近の区分に出さない（よく使う通貨に常にあるので）
  deepEqual(P.pickerSections(['USD', 'JPY']).recent, []);
  const s = P.pickerSections(['PLN', 'USD', 'CNY']);
  deepEqual(s.recent, ['PLN', 'CNY']);
  const all = [...s.recent, ...s.popular, ...s.all];
  equal(all.length, 33);
  equal(new Set(all).size, 33);
  deepEqual([...all].sort(), [...C.CURRENCY_CODES].sort());
});

test('検索：通貨コード・英語名・表示言語の名前・日本語の名前・地域のコードと名前で当たる。空は全件。順は渡した順', () => {
  const all = C.CURRENCY_CODES;
  deepEqual(P.searchCurrencyCodes(all, ''), [...all]);
  deepEqual(P.searchCurrencyCodes(all, '  ', { translators: [tEn] }), [...all]);
  // コード
  deepEqual(P.searchCurrencyCodes(all, 'cny'), ['CNY']);
  ok(P.searchCurrencyCodes(all, 'usd').includes('USD'));
  // 英語名・表示言語の名前
  ok(P.searchCurrencyCodes(all, 'dollar').length >= 7);
  deepEqual(P.searchCurrencyCodes(all, 'zloty'), ['PLN']);
  deepEqual(P.searchCurrencyCodes(all, 'Chinese Yuan', { translators: [tEn] }), ['CNY']);
  // 日本語の名前（表示言語が ja 以外でも getSourceT で当たる）
  deepEqual(P.searchCurrencyCodes(all, '人民元', { translators: [tEn, tJa] }), ['CNY']);
  deepEqual(P.searchCurrencyCodes(all, 'スイスフラン', { translators: [tEn, tJa] }), ['CHF']);
  equal(P.searchCurrencyCodes(all, '人民元', { translators: [tEn] }).length, 0);
  // 地域：コード（完全一致）・地域の名前（渡された時）
  deepEqual(P.searchCurrencyCodes(all, 'HK'), ['HKD']);
  deepEqual(P.searchCurrencyCodes(all, 'eu'), ['EUR']);
  const regionName = (r) => ({ CH: 'Switzerland', PL: 'Poland', EU: 'European Union' })[r];
  deepEqual(P.searchCurrencyCodes(all, 'switzer', { regionName }), ['CHF']);
  deepEqual(P.searchCurrencyCodes(all, 'european', { regionName }), ['EUR']);
  deepEqual(P.searchCurrencyCodes(all, 'switzer'), []);
  // 渡した順を保つ
  deepEqual(P.searchCurrencyCodes(['PLN', 'CHF', 'CNY'], 'c', { translators: [tEn] }).slice(0, 2), ['CHF', 'CNY']);
  deepEqual(P.searchCurrencyCodes(all, 'ありえない名前'), []);
});

test('検索は表示言語を問わず、全通貨が自分のコード・英語名・自分の言語の名前で見つかる（13言語）', () => {
  for (const lang of Object.keys(DICTIONARIES)) {
    const t = createTranslator(DICTIONARIES, lang);
    for (const code of C.CURRENCY_CODES) {
      for (const q of [code, code.toLowerCase(), C.CURRENCIES[code].name, C.getCurrencyName(code, t)]) {
        ok(P.searchCurrencyCodes(C.CURRENCY_CODES, q, { translators: [t, tJa] }).includes(code), `${lang} ${code} ${q}`);
      }
    }
  }
});

test('選んだ通貨の受け渡し：受け取り口は1回だけ・解除できる・表に無い通貨は渡さない', () => {
  const got = [];
  let cancel = P.requestCurrencyPick((c) => got.push(c));
  equal(P.hasPendingCurrencyPick(), true);
  equal(P.deliverCurrencyPick('XXX'), false);
  equal(P.deliverCurrencyPick(null), false);
  equal(P.deliverCurrencyPick('CNY'), true);
  equal(P.hasPendingCurrencyPick(), false);
  equal(P.deliverCurrencyPick('AUD'), false); // 1回使うと空
  deepEqual(got, ['CNY']);
  // 解除した受け取り口には渡らない
  cancel = P.requestCurrencyPick((c) => got.push(c));
  cancel();
  equal(P.deliverCurrencyPick('PLN'), false);
  // 新しい受け取り口が前のものを置き換える・古い解除は新しいものを消さない
  const first = P.requestCurrencyPick((c) => got.push(`a:${c}`));
  const second = P.requestCurrencyPick((c) => got.push(`b:${c}`));
  first();
  equal(P.deliverCurrencyPick('CHF'), true);
  second();
  deepEqual(got, ['CNY', 'b:CHF']);
});

test('配線：旅行の作成・編集は「他の通貨」から選択の画面を開き、全体の設定（selectedCurrency）を書かない／選択の画面は mode=pick で全体を書かない', () => {
  for (const rel of ['../app/trip-create.tsx', '../app/trip-edit.tsx']) {
    const src = read(rel);
    ok(src.includes('popularCurrencyCodes({'), rel);
    // W-05：「（国内）」を付ける基準通貨 home も渡す（作成画面＝選んでいる基準通貨・編集画面＝その旅行の基準通貨 homeCurrency。円の旅行は今までと同じ JPY）
    ok(/params: \{ mode: 'pick', current: currency[ ,}]/.test(src), rel);
    ok(
      rel.includes('trip-edit') ? /current: currency, home: homeCurrency \}/.test(src) : /\.\.\.\(home != null \? \{ home \} : \{\}\)/.test(src),
      `${rel}：「（国内）」の基準通貨を渡していない`,
    );
    // 通貨のボタンの並びは popularCurrencyCodes の結果（既存の7通貨が今の順で先頭）。全通貨の表から並べ直さない
    ok(/popularCodes\.map\(\(code\) =>/.test(src), `${rel}：ボタンが popularCodes から並ばない`);
    ok(!/Object\.keys\(CURRENCIES\)|Object\.values\(CURRENCIES\)|CURRENCY_CODES\.(map|filter|slice)/.test(src), `${rel}：全通貨の表から並べている`);
    // 受け取り口：画面が消える時に解除する（解除しないと、消えた画面へ選んだ通貨が渡る）。2つ目の選択の画面は開かせない
    ok(
      /return \(\) => \{\s*alive = false;\s*cancelPickRef\.current\?\.\(\);\s*\};\s*\}, \[\]\);/.test(src),
      `${rel}：画面が消える時に受け取り口を解除していない`,
    );
    ok(/if \(!tryBeginPick\(pickerOpenRef\)\) return;\s*cancelPickRef\.current\?\.\(\);/.test(src), `${rel}：選択の画面を開く前の二重の防止が無い`);
    ok(/useFocusEffect\(\s*useCallback\(\(\) => \{\s*pickerOpenRef\.current = false;/.test(src), `${rel}：画面に戻った時にフラグを戻していない`);
    ok(src.includes("t('currency.picker.more')"), rel);
    ok(!/CURRENCY_CODES\.map/.test(src), `${rel} に全通貨のボタンの並びが残っている`);
    ok(!/setSelectedCurrency/.test(src), `${rel} が全体の設定を書く`);
  }
  const sel = read('../app/currency-select.tsx');
  ok(sel.includes("params.mode === 'pick'"));
  // 保存・DB・為替の経路を呼ばない
  for (const w of ['editTrip', 'createTrip', 'addEntry', 'saveRate', 'expo-sqlite']) ok(!sel.includes(w), `currency-select が ${w} に触れる`);
});

test('C3：選択の画面を開いている間は2つ目を開かせない（tryBeginPick）・フラグを戻せば開ける', () => {
  const flag = { current: false };
  equal(P.tryBeginPick(flag), true);
  equal(flag.current, true);
  equal(P.tryBeginPick(flag), false, '2回目は開かない');
  equal(P.tryBeginPick(flag), false);
  flag.current = false; // 画面に戻った時
  equal(P.tryBeginPick(flag), true);
});

test('C3：選択の画面は、渡せた（受け取り口があった）時だけ最近使った通貨に記録する。通常のモード（設定）は今までどおり記録する', () => {
  const sel = read('../app/currency-select.tsx').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const body = sel.slice(sel.indexOf('function pick('), sel.indexOf('function renderRows'));
  ok(/let used = true;/.test(body) && /used = deliverCurrencyPick\(code\);/.test(body));
  ok(/if \(used\) \{\s*setRecent\([^)]*\)[^;]*;\s*void recordRecentCurrency\(code\);\s*\}/.test(body), '記録が used の中に無い');
  ok(/router\.back\(\);\s*\}\s*$/.test(body.trim()) || body.includes('router.back()'));
});

test('B6：選択の画面の「（国内）」は home の指定（旅行の作成・編集）か JPY。設定の通貨選択は保存した既定の基準通貨に追従しない', () => {
  const raw = read('../app/currency-select.tsx');
  const sel = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  ok(/const labelHome: CurrencyCode = homeParam \?\? 'JPY';/.test(sel));
  ok(!/getStoredHomeCurrency|storedHome/.test(sel), '保存した既定の基準通貨を読んでいる');
});
