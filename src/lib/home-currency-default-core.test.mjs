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

test('shouldPersistHome：読み込みが期限までに返らなかった・失敗した（undetermined）時は、選んでも既定として保存しない。選ぶ行は出す', () => {
  for (const chosen of ['JPY', 'USD', 'EUR', 'KRW']) {
    equal(D.shouldPersistHome({ source: 'undetermined', resolved: null, chosen }), false, chosen);
  }
  equal(D.shouldShowHomeChooser('undetermined'), true);
  // 読み込みが正常に終わった時の保存は変わらない（新しい利用者が選んだら保存・保存した値と同じなら書かない・legacy の JPY は書かない）
  equal(D.shouldPersistHome({ source: 'none', resolved: null, chosen: 'USD' }), true);
  equal(D.shouldPersistHome({ source: 'device', resolved: 'USD', chosen: 'USD' }), true);
  equal(D.shouldPersistHome({ source: 'legacy', resolved: 'JPY', chosen: 'JPY' }), false);
  equal(D.shouldPersistHome({ source: 'stored', resolved: 'EUR', chosen: 'EUR' }), false);
});

test('defaultHomeAfterSave（設定の基準通貨の行）：保存できた時だけ選んだ通貨を出す。失敗した時は今の表示のまま（成功に見せない）', () => {
  const cur = { home: 'JPY', source: 'stored' };
  deepEqual(D.defaultHomeAfterSave(true, 'USD', cur), { home: 'USD', source: 'stored' });
  deepEqual(D.defaultHomeAfterSave(true, 'USD', null), { home: 'USD', source: 'stored' });
  equal(D.defaultHomeAfterSave(false, 'USD', cur), cur, '失敗：今の表示のまま');
  equal(D.defaultHomeAfterSave(false, 'USD', null), null, '失敗：未読み込みのまま');
});

/* ───────── 読み込みの期限と、遅れて届いた結果（reduceHomeLoad・watchDefaultHomeLoad） ───────── */
const R = (state, ...events) => events.reduce(D.reduceHomeLoad, state);
const INIT = D.INITIAL_HOME_LOAD_STATE;
const LEGACY = { type: 'loaded', value: { home: 'JPY', source: 'legacy' } };
const STORED_EUR = { type: 'loaded', value: { home: 'EUR', source: 'stored' } };
const DEVICE_USD = { type: 'loaded', value: { home: 'USD', source: 'device' } };
const UNDETERMINED = { home: null, source: 'undetermined', loaded: true, chosen: undefined };

test('初期の状態：今と同じ形（JPY・legacy）で、読み込み前（loaded: false）・何も選んでいない', () => {
  deepEqual(INIT, { home: 'JPY', source: 'legacy', loaded: false, chosen: undefined });
});

test('reduceHomeLoad：期限の前に届く → その結果（既存の円の利用者は legacy の JPY＝選ぶ行を出さない）', () => {
  deepEqual(R(INIT, LEGACY), { home: 'JPY', source: 'legacy', loaded: true, chosen: undefined });
  deepEqual(R(INIT, STORED_EUR), { home: 'EUR', source: 'stored', loaded: true, chosen: undefined });
  deepEqual(R(INIT, DEVICE_USD), { home: 'USD', source: 'device', loaded: true, chosen: undefined });
  // 届いた後に期限の合図が来ても何も変わらない（同じ state のまま）
  const loaded = R(INIT, LEGACY);
  equal(D.reduceHomeLoad(loaded, { type: 'deadline' }), loaded);
  equal(D.reduceHomeLoad(loaded, { type: 'failed' }), loaded);
});

test('reduceHomeLoad：期限が来た → 選んでください（候補なし・undetermined）。作成は押せない状態（home null）', () => {
  deepEqual(R(INIT, { type: 'deadline' }), UNDETERMINED);
});

test('reduceHomeLoad：期限の後に届く・まだ選んでいない → 届いた結果を使う（既存の円の利用者は数秒で今までどおり：行が出ない・JPY）', () => {
  const afterDeadline = R(INIT, { type: 'deadline' });
  deepEqual(R(afterDeadline, LEGACY), { home: 'JPY', source: 'legacy', loaded: true, chosen: undefined });
  deepEqual(R(afterDeadline, STORED_EUR), { home: 'EUR', source: 'stored', loaded: true, chosen: undefined });
  deepEqual(R(afterDeadline, DEVICE_USD), { home: 'USD', source: 'device', loaded: true, chosen: undefined });
  equal(D.shouldShowHomeChooser(R(afterDeadline, LEGACY).source), false);
});

test('reduceHomeLoad：期限の後に届く・もう選んでいる → 使わない（選択を覆さない・保存もしない：undetermined のまま）', () => {
  const chosen = R(INIT, { type: 'deadline' }, { type: 'chose', code: 'USD' });
  deepEqual(chosen, { home: null, source: 'undetermined', loaded: true, chosen: 'USD' });
  for (const late of [LEGACY, STORED_EUR, DEVICE_USD]) {
    equal(D.reduceHomeLoad(chosen, late), chosen, '選んだ後に届いた結果は使わない（同じ state のまま）');
  }
  // 選んだ円は既定として保存しない（既存の円の利用者の画面を変えない）
  equal(D.shouldPersistHome({ source: chosen.source, resolved: chosen.home, chosen: 'JPY' }), false);
  equal(D.shouldPersistHome({ source: chosen.source, resolved: chosen.home, chosen: 'USD' }), false);
});

test('reduceHomeLoad：届かない（期限だけ）→ 選んでください・選んでも保存しない。選んだ通貨はその旅行の基準通貨に使える（chosen）', () => {
  const s = R(INIT, { type: 'deadline' }, { type: 'chose', code: 'JPY' });
  equal(s.chosen, 'JPY');
  equal(D.shouldPersistHome({ source: s.source, resolved: s.home, chosen: s.chosen }), false);
});

test('reduceHomeLoad：読み込みが失敗（期限の前）→ 選んでください（undetermined）。選んでも保存しない。失敗の後に届く結果は無い', () => {
  const failed = R(INIT, { type: 'failed' });
  deepEqual(failed, UNDETERMINED);
  const chosen = R(failed, { type: 'chose', code: 'EUR' });
  equal(D.shouldPersistHome({ source: chosen.source, resolved: chosen.home, chosen: chosen.chosen }), false);
});

test('reduceHomeLoad：期限の後の失敗は何も変えない（選んだ後でも消さない）', () => {
  const afterDeadline = R(INIT, { type: 'deadline' });
  equal(D.reduceHomeLoad(afterDeadline, { type: 'failed' }), afterDeadline);
  const chosen = R(afterDeadline, { type: 'chose', code: 'USD' });
  equal(D.reduceHomeLoad(chosen, { type: 'failed' }), chosen);
  equal(D.reduceHomeLoad(chosen, { type: 'deadline' }), chosen);
});

test('reduceHomeLoad：読み込みが正常に終わっていた時の今の挙動は変えない（新しい利用者が選んだら既定として保存・legacy の JPY は保存しない）', () => {
  const dev = R(INIT, DEVICE_USD, { type: 'chose', code: 'EUR' });
  equal(D.shouldPersistHome({ source: dev.source, resolved: dev.home, chosen: dev.chosen }), true);
  const none = R(INIT, { type: 'loaded', value: { home: null, source: 'none' } }, { type: 'chose', code: 'EUR' });
  equal(D.shouldPersistHome({ source: none.source, resolved: none.home, chosen: none.chosen }), true);
  const legacy = R(INIT, LEGACY);
  equal(D.shouldPersistHome({ source: legacy.source, resolved: legacy.home, chosen: legacy.home }), false);
});

test('reduceHomeLoad：同じ通貨を選び直しても state は変わらない', () => {
  const s = R(INIT, DEVICE_USD, { type: 'chose', code: 'EUR' });
  equal(D.reduceHomeLoad(s, { type: 'chose', code: 'EUR' }), s);
});

test('watchDefaultHomeLoad：全組。期限の前に届く／期限の後に届く／届かない／失敗／途中で止める', async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const run = async (load, deadlineMs, waitMs, stopAt) => {
    const events = [];
    const stop = D.watchDefaultHomeLoad(load, (e) => events.push(e.type + (e.value ? ':' + e.value.source : '')), deadlineMs);
    if (stopAt != null) {
      await wait(stopAt);
      stop();
    }
    await wait(waitMs);
    stop();
    return events;
  };
  // 期限の前に届く：loaded だけ（deadline は出ない）
  deepEqual(await run(async () => ({ home: 'JPY', source: 'legacy' }), 1000, 30), ['loaded:legacy']);
  // 期限の後に届く：先に deadline・後で loaded
  deepEqual(
    await run(() => new Promise((r) => setTimeout(() => r({ home: 'JPY', source: 'legacy' }), 80)), 20, 160),
    ['deadline', 'loaded:legacy'],
  );
  // 届かない：deadline だけ
  deepEqual(await run(() => new Promise(() => {}), 20, 80), ['deadline']);
  // 失敗（期限の前）：failed だけ
  deepEqual(await run(async () => { throw new Error('x'); }, 1000, 30), ['failed']);
  deepEqual(await run(() => { throw new Error('sync'); }, 1000, 30), ['failed']);
  // 失敗（期限の後）：deadline・failed
  deepEqual(await run(() => new Promise((_, rej) => setTimeout(() => rej(new Error('x')), 80)), 20, 160), ['deadline', 'failed']);
  // 画面を閉じた後は何も渡さない
  deepEqual(await run(() => new Promise((r) => setTimeout(() => r({ home: 'JPY', source: 'legacy' }), 40)), 20, 120, 5), []);
  ok(D.DEFAULT_HOME_LOAD_DEADLINE_MS >= 1000 && D.DEFAULT_HOME_LOAD_DEADLINE_MS <= 10000, '数秒');
});

test('通し：期限の後に届く結果を reduceHomeLoad に流すと、既存の円の利用者は「選んでください」から今までどおり（JPY・行なし）に戻る', async () => {
  let state = D.INITIAL_HOME_LOAD_STATE;
  const seen = [];
  const stop = D.watchDefaultHomeLoad(
    () => new Promise((r) => setTimeout(() => r({ home: 'JPY', source: 'legacy' }), 60)),
    (e) => {
      state = D.reduceHomeLoad(state, e);
      seen.push({ ...state });
    },
    15,
  );
  await new Promise((r) => setTimeout(r, 150));
  stop();
  deepEqual(seen.map((x) => [x.home, x.source]), [[null, 'undetermined'], ['JPY', 'legacy']]);
  equal(D.shouldShowHomeChooser(state.source), false);
});
