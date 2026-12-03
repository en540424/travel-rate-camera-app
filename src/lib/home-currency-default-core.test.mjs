/**
 * W-05：既定の基準通貨（設計書 §3-1）。`resolveDefaultHome` の全組・保存するかの判定・読み込みの入口・端末の通貨の読み方。
 * 純粋な core（react-native・expo を import しない）を node から直接読む。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const D = await import('./home-currency-default-core.ts');
const L = await import('../i18n/device-locale-core.ts');
const { CURRENCY_CODES } = await import('../constants/currencies.ts');

test('キーは設計書どおり（kv: home_currency_v1・Web: travelrate:home_currency_v1）', () => {
  equal(D.HOME_CURRENCY_KEY, 'home_currency_v1');
  equal(D.HOME_CURRENCY_WEB_KEY, 'travelrate:home_currency_v1');
});

test('resolveDefaultHome：保存した値が表にあれば、既存の利用者か・端末の通貨に関わらずそれ', () => {
  for (const hasExistingData of [true, false]) {
    for (const deviceCurrency of [null, 'JPY', 'USD', 'ISK']) {
      for (const code of CURRENCY_CODES) {
        deepEqual(D.resolveDefaultHome({ stored: code, hasExistingData, deviceCurrency }), { home: code, source: 'stored' }, `${code}/${hasExistingData}/${deviceCurrency}`);
      }
    }
  }
});

test('resolveDefaultHome：保存が無い・壊れた値の時、既存の利用者（旅行か記録がある）は JPY（今の利用者の挙動を変えない）。端末の通貨は見ない', () => {
  for (const stored of [null, undefined, '', 'XXX', 'usd', 'toString', 5, {}, ' USD']) {
    for (const deviceCurrency of [null, 'USD', 'ISK', 'KRW']) {
      deepEqual(D.resolveDefaultHome({ stored, hasExistingData: true, deviceCurrency }), { home: 'JPY', source: 'legacy' }, `${String(stored)}/${deviceCurrency}`);
    }
  }
});

test('resolveDefaultHome：新しい利用者は、端末の地域の通貨が表にあれば候補（選んだ状態）・無ければ候補なし（JPY にしない）', () => {
  for (const code of CURRENCY_CODES) {
    deepEqual(D.resolveDefaultHome({ stored: null, hasExistingData: false, deviceCurrency: code }), { home: code, source: 'device' }, code);
  }
  // 小文字・前後の空白は端末の値として読む（保存した値ではない）
  deepEqual(D.resolveDefaultHome({ stored: null, hasExistingData: false, deviceCurrency: ' usd ' }), { home: 'USD', source: 'device' });
  for (const deviceCurrency of [null, undefined, '', 'ISK', 'XXX', 'XTS', 5, {}, 'toString']) {
    deepEqual(D.resolveDefaultHome({ stored: null, hasExistingData: false, deviceCurrency }), { home: null, source: 'none' }, String(deviceCurrency));
  }
});

test('shouldShowHomeChooser：既存の利用者で何も選んでいない（legacy）時だけ出さない', () => {
  deepEqual(
    ['stored', 'legacy', 'device', 'none'].map((s) => D.shouldShowHomeChooser(s)),
    [true, false, true, true],
  );
});

test('shouldPersistHome：利用者が選んだ時だけ保存する（legacy の JPY・同じ値は書かない）', () => {
  const p = (source, resolved, chosen) => D.shouldPersistHome({ source, resolved, chosen });
  equal(p('legacy', 'JPY', 'JPY'), false);
  equal(p('legacy', 'JPY', 'USD'), true);
  equal(p('stored', 'KRW', 'KRW'), false);
  equal(p('stored', 'KRW', 'EUR'), true);
  equal(p('device', 'USD', 'USD'), true, '新しい利用者が候補のまま作った＝選んだとみなす');
  equal(p('device', 'USD', 'EUR'), true);
  equal(p('none', null, 'EUR'), true);
  for (const source of ['stored', 'legacy', 'device', 'none', 'unreadable']) {
    for (const bad of [null, undefined, '', 'XXX', 'usd', 5]) equal(p(source, 'JPY', bad), false, `${source}/${String(bad)}`);
  }
});

test('loadDefaultHomeWith：保存先・旅行の読み込み・端末の通貨を渡して決める。読み込みの失敗は新しい利用者とも既存の利用者とも決めず候補なし（JPY を黙って選ばない）', async () => {
  const ok_ = (v) => async () => v;
  const ng = async () => {
    throw new Error('read failed');
  };
  deepEqual(await D.loadDefaultHomeWith({ getStored: ok_('EUR'), hasAnyTripData: ok_(false), deviceCurrency: () => 'USD' }), { home: 'EUR', source: 'stored' });
  deepEqual(await D.loadDefaultHomeWith({ getStored: ok_(null), hasAnyTripData: ok_(true), deviceCurrency: () => 'USD' }), { home: 'JPY', source: 'legacy' });
  deepEqual(await D.loadDefaultHomeWith({ getStored: ok_(null), hasAnyTripData: ok_(false), deviceCurrency: () => 'USD' }), { home: 'USD', source: 'device' });
  deepEqual(await D.loadDefaultHomeWith({ getStored: ok_(null), hasAnyTripData: ok_(false), deviceCurrency: () => null }), { home: null, source: 'none' });
  // B7：保存先が「読めなかった」のは「保存なし」と区別する。既存の利用者は JPY のまま選ぶ行を出す（unreadable）・新しい利用者は候補なし（端末の地域の通貨を黙って候補にしない）
  deepEqual(await D.loadDefaultHomeWith({ getStored: ng, hasAnyTripData: ok_(true), deviceCurrency: () => 'USD' }), { home: 'JPY', source: 'unreadable' }, '保存先が読めなかった既存の利用者は JPY のまま（選ぶ行を出す）');
  deepEqual(await D.loadDefaultHomeWith({ getStored: ng, hasAnyTripData: ok_(false), deviceCurrency: () => 'USD' }), { home: null, source: 'none' }, '保存先が読めなかった新しい利用者は候補なし');
  deepEqual(await D.loadDefaultHomeWith({ getStored: ng, hasAnyTripData: ng, deviceCurrency: () => 'USD' }), { home: null, source: 'none' });
  deepEqual(await D.loadDefaultHomeWith({ getStored: ok_(null), hasAnyTripData: ok_(true), deviceCurrency: () => 'USD' }), { home: 'JPY', source: 'legacy' }, '保存なし（読めた）は今までどおり legacy＝選ぶ行を出さない');
  deepEqual(await D.loadDefaultHomeWith({ getStored: ok_(null), hasAnyTripData: ng, deviceCurrency: () => 'USD' }), { home: null, source: 'none' });
  deepEqual(await D.loadDefaultHomeWith({ getStored: ok_('KRW'), hasAnyTripData: ng, deviceCurrency: () => 'USD' }), { home: 'KRW', source: 'stored' });
  deepEqual(await D.loadDefaultHomeWith({ getStored: ok_(null), hasAnyTripData: ok_(false), deviceCurrency: () => { throw new Error('x'); } }), { home: null, source: 'none' });
});

test('端末の地域の通貨（device-locale-core）：先頭の地域の currencyCode だけを、空白を除いて大文字で返す。Web・空・文字列以外は null', () => {
  equal(L.currencyCodeFromLocales([{ currencyCode: 'USD' }, { currencyCode: 'EUR' }]), 'USD');
  equal(L.currencyCodeFromLocales([{ currencyCode: ' usd ' }]), 'USD');
  equal(L.currencyCodeFromLocales([{ currencyCode: null }, { currencyCode: 'EUR' }]), null, '先頭だけを見る');
  for (const bad of [null, undefined, [], [null], [{}], [{ currencyCode: '' }], [{ currencyCode: '  ' }], [{ currencyCode: 5 }], 'USD', {}]) {
    equal(L.currencyCodeFromLocales(bad), null, JSON.stringify(bad));
  }
  // 既存の関数（言語・小数点）は変わらない
  deepEqual(L.preferredTagsFromLocales([{ languageTag: 'ja-JP', currencyCode: 'JPY' }]), ['ja-JP']);
  equal(L.decimalSeparatorFromLocales([{ decimalSeparator: ',', currencyCode: 'EUR' }]), ',');
});

test('core は react-native・expo・辞書を import しない／入出力のファイルは core の関数を使う／Web は localStorage の別のキー', () => {
  const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
  const core = read('./home-currency-default-core.ts');
  for (const w of ['react-native', 'expo', '@/i18n', 'react']) ok(!new RegExp(`from '${w}`).test(core), `core が ${w} を import している`);
  ok(read('./home-currency-default.ts').includes("from 'expo-sqlite/kv-store'"));
  ok(read('./home-currency-default.ts').includes('Storage.setItemAsync(HOME_CURRENCY_KEY, code)'));
  ok(read('./home-currency-default.web.ts').includes('localStorage.setItem(HOME_CURRENCY_WEB_KEY, code)'));
  ok(!read('./home-currency-default.web.ts').includes('expo-sqlite'));
  ok(read('./home-currency-default-load.ts').includes('loadDefaultHomeWith'));
  ok(read('../i18n/device-currency.native.ts').includes('getLocales()'));
  equal(read('../i18n/device-currency.ts').includes("from 'expo-localization'"), false);
  // device-locale-core は通貨の表を import しない（表に無い値の扱いは resolveDefaultHome）
  ok(!/@\/constants\/currencies/.test(read('../i18n/device-locale-core.ts')));
});

test('B7：「保存した既定があったのに読めなかった」時（unreadable）は選ぶ行を出し、選んでいない JPY は保存しない・違う通貨を選んだら保存する', () => {
  equal(D.shouldShowHomeChooser('unreadable'), true);
  equal(D.shouldShowHomeChooser('legacy'), false, '保存なし（読めた）の既存の利用者は今までどおり出さない');
  equal(D.shouldPersistHome({ source: 'unreadable', resolved: 'JPY', chosen: 'JPY' }), false);
  equal(D.shouldPersistHome({ source: 'unreadable', resolved: 'JPY', chosen: 'EUR' }), true);
});

test('B7：保存先の読み込み（Native・Web）は失敗を投げる版を loadDefaultHome へ渡し、表示用の getStoredHomeCurrency は今までどおり失敗を null にする', () => {
  const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
  const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const load = strip(read('./home-currency-default-load.ts'));
  ok(load.includes('getStored: readStoredHomeCurrency'));
  for (const f of ['./home-currency-default.ts', './home-currency-default.web.ts']) {
    const src = strip(read(f));
    const body = src.slice(src.indexOf('async function readStoredHomeCurrency'), src.indexOf('async function getStoredHomeCurrency'));
    ok(body.length > 0 && !/try\s*\{|catch/.test(body), `${f}：読み込みの失敗を握りつぶしている`);
    ok(/async function getStoredHomeCurrency\(\)[\s\S]*?catch\s*\{\s*return null;/.test(src), `${f}：表示用は失敗を null にする`);
  }
});

test('B7：読み込みに期限を付ける（loadDefaultHomeWithDeadline）。返らない読み込みは期限で候補なし（選んでください）・期限の後の結果は使わない・失敗も候補なし', async () => {
  const hang = () => new Promise(() => {});
  deepEqual(await D.loadDefaultHomeWithDeadline(hang, 20), { home: null, source: 'none' });
  deepEqual(await D.loadDefaultHomeWithDeadline(async () => ({ home: 'EUR', source: 'stored' }), 1000), { home: 'EUR', source: 'stored' });
  deepEqual(await D.loadDefaultHomeWithDeadline(async () => { throw new Error('x'); }, 1000), { home: null, source: 'none' });
  deepEqual(await D.loadDefaultHomeWithDeadline(() => { throw new Error('sync'); }, 1000), { home: null, source: 'none' });
  // 期限の後に届いた結果は使わない
  deepEqual(await D.loadDefaultHomeWithDeadline(() => new Promise((r) => setTimeout(() => r({ home: 'JPY', source: 'legacy' }), 80)), 20), { home: null, source: 'none' });
  ok(D.DEFAULT_HOME_LOAD_DEADLINE_MS >= 1000 && D.DEFAULT_HOME_LOAD_DEADLINE_MS <= 10000, '数秒');
});
