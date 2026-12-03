/**
 * `lib/fx/trip-rate-core.ts`（`resolveTripRate`・設計書 §4-2-3・§7-7・INV-12・INV-22・T-FX-9）の検証。
 * 乱数は種を固定する（再現できる）。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

register('../proplus/ts-resolve-hook.mjs', import.meta.url);
const T = await import('./trip-rate-core.ts');
const { normalizeHomeCurrency, isDomesticTrip } = await import('../../utils/home-currency-core.ts');

const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;
const NOW = new Date('2026-12-03T12:00:00.000Z');
const TODAY = '2026-12-03';
const ago = (ms) => new Date(NOW.getTime() - ms).toISOString();

const CODES = ['USD', 'KRW', 'TWD', 'THB', 'EUR', 'GBP', 'JPY']; // 既存の7通貨（表の先頭7つ）

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 自動の値の組を持つ旅行（S0＝新 Build が書いた自動の旅行：manual_rate = 0） */
const autoTrip = (over = {}) => ({
  id: 7,
  base_currency: 'USD',
  target_currency: 'JPY',
  manual_rate: 0,
  rate_mode: 'auto',
  auto_rate: 152.5,
  auto_rate_local: 'USD',
  auto_rate_home: 'JPY',
  auto_rate_date: TODAY,
  auto_rate_provider: 'frankfurter',
  auto_rate_fetched_at: ago(1 * HOUR),
  ...over,
});

const resolve = (trip, staleConfirmed = false, now = NOW) => T.resolveTripRate(trip, now, staleConfirmed);
const NONE = { source: 'none', date: null, provider: null, fetchedAt: null };
const MANUAL = { source: 'manual', date: null, provider: null, fetchedAt: null };
const AUTO_NULL = { source: 'auto', date: null, provider: null, fetchedAt: null };

// ---- 小さな関数 ------------------------------------------------------------------------------------------------------

test('rateModeOf：auto だけが自動。NULL・manual・それ以外はすべて手動', () => {
  equal(T.rateModeOf('auto'), 'auto');
  for (const v of [null, undefined, 'manual', '', 'AUTO', 'Auto', ' auto', 'auto ', 0, 1, true, {}, []]) {
    equal(T.rateModeOf(v), 'manual', String(v));
  }
});

test('readAutoRate：5つが全部有効な時だけ値を返し、1つでも欠ければ null（出所は知らない値でも無効にしない）', () => {
  const full = autoTrip();
  deepEqual(T.readAutoRate(full), {
    rate: 152.5, local: 'USD', home: 'JPY', date: TODAY, provider: 'frankfurter', fetchedAt: full.auto_rate_fetched_at,
  });
  for (const [key, bad] of [
    ['auto_rate', null], ['auto_rate', 0], ['auto_rate', -1], ['auto_rate', NaN], ['auto_rate', Infinity], ['auto_rate', '152'],
    ['auto_rate_local', null], ['auto_rate_local', 'usd'], ['auto_rate_local', 'US'], ['auto_rate_local', ''],
    ['auto_rate_home', null], ['auto_rate_home', 'JPYX'],
    ['auto_rate_date', null], ['auto_rate_date', '2026-12-3'], ['auto_rate_date', '2026-02-30'],
    ['auto_rate_fetched_at', null], ['auto_rate_fetched_at', 'x'], ['auto_rate_fetched_at', '2026-12-03T10:00:00'],
  ]) {
    equal(T.readAutoRate({ ...full, [key]: bad }), null, `${key}=${String(bad)}`);
  }
  equal(T.readAutoRate({}), null);
  // 出所：知らない値・NULL でも値は有効（出典なし）
  equal(T.readAutoRate({ ...full, auto_rate_provider: 'oanda' }).provider, null);
  equal(T.readAutoRate({ ...full, auto_rate_provider: null }).provider, null);
  equal(T.readAutoRate({ ...full, auto_rate_provider: 'ecb' }).provider, 'ecb');
});

test('readAutoRate：クロスレートとして現実の範囲（1e-9〜1e9）の外は値なし（1e308・5e-324・1e-320）', () => {
  const full = autoTrip();
  for (const bad of [1e308, Number.MAX_VALUE, 5e-324, 1e-320, 1e9 * 1.000001, 1e-9 / 1.000001]) {
    equal(T.readAutoRate({ ...full, auto_rate: bad }), null, String(bad));
  }
  // 範囲の両端・日常の値は通る
  for (const good of [1e9, 1e-9, 0.0109, 152.5, 1400]) equal(T.readAutoRate({ ...full, auto_rate: good }).rate, good, String(good));
  // resolveTripRate の経由でも：桁違いの値は R4（値なし・rate 0・unavailable）になり、使われない
  for (const bad of [1e308, 5e-324, 1e-320]) {
    const r = resolve(autoTrip({ auto_rate: bad }), true);
    equal(r.rate, 0, String(bad));
    equal(r.staleness, 'unavailable');
    deepEqual(r.provenance, AUTO_NULL);
  }
});

test('fallbackRateForResolved：予備に落ちるのは mode が manual の時だけ', () => {
  equal(T.fallbackRateForResolved({ mode: 'manual' }, 150), 150);
  equal(T.fallbackRateForResolved({ mode: 'manual' }, undefined), undefined);
  equal(T.fallbackRateForResolved({ mode: 'auto' }, 150), undefined);
  equal(T.fallbackRateForResolved({ mode: 'domestic' }, 150), undefined);
  // 実際の結果から：自動（R4・R5）は落ちない・手動（R2・R3）は落ちる
  equal(T.fallbackRateForResolved(resolve(autoTrip()), 150), undefined);
  equal(T.fallbackRateForResolved(resolve(autoTrip({ auto_rate_local: 'KRW' })), 150), undefined);
  equal(T.fallbackRateForResolved(resolve(autoTrip({ manual_rate: 9 })), 150), 150);
  equal(T.fallbackRateForResolved(resolve({ id: 1, base_currency: 'USD', manual_rate: 0 }), 150), 150);
});

// ---- R1〜R5 ---------------------------------------------------------------------------------------------------------

test('R1 国内：rate_mode に依らず manual_rate ?? 0・provenance none・mode domestic', () => {
  for (const mode of [undefined, null, 'manual', 'auto']) {
    for (const manual of [0, 1, 150, null, undefined]) {
      const r = resolve({ id: 3, base_currency: 'JPY', target_currency: 'JPY', manual_rate: manual, rate_mode: mode, auto_rate: 99, auto_rate_local: 'JPY', auto_rate_home: 'JPY', auto_rate_date: TODAY, auto_rate_fetched_at: ago(0) });
      equal(r.mode, 'domestic');
      equal(r.rate, manual ?? 0);
      deepEqual(r.provenance, NONE);
      equal(r.staleness, null);
      equal(r.manualEnteredWhileAuto, false);
    }
  }
  // JPY 以外の基準通貨での国内（USD の旅行で USD）
  const usd = resolve({ id: 3, base_currency: 'USD', target_currency: 'USD', manual_rate: 0, rate_mode: 'auto' });
  equal(usd.mode, 'domestic');
  // 基準通貨が NULL・省略・表に無い値の旅行は円（C3）：L='JPY' は国内
  for (const target of [undefined, null, 'XYZ', '', 'jpy']) {
    equal(resolve({ id: 1, base_currency: 'JPY', target_currency: target, manual_rate: 0 }).mode, 'domestic', String(target));
  }
});

test('R2 手動：rate_mode が NULL・manual・それ以外のとき manual_rate ?? 0（今の activeTrip?.manual_rate ?? 0 と同じ）', () => {
  for (const mode of [undefined, null, 'manual', 'AUTO', '', 5]) {
    for (const manual of [0, 0.1095, 152.4, null]) {
      const r = resolve({ id: 1, base_currency: 'USD', target_currency: 'JPY', manual_rate: manual, rate_mode: mode });
      equal(r.mode, 'manual');
      equal(r.rate, manual ?? 0);
      deepEqual(r.provenance, MANUAL);
      equal(r.staleness, null);
      equal(r.manualEnteredWhileAuto, false);
    }
  }
  // 手動の行に自動の値の6列が残っていても使わない
  const r = resolve(autoTrip({ rate_mode: 'manual', manual_rate: 140 }));
  equal(r.rate, 140);
  equal(r.mode, 'manual');
  // v8 の7欄が無い旅行（今の行）
  const old = resolve({ id: 2, base_currency: 'KRW', manual_rate: 0.11 });
  equal(old.rate, 0.11);
  equal(old.basis.home, 'JPY');
});

test('R3 自動の行に manual_rate が有限で >0：その値を手動として使う（自動の値が有効でも手入力を優先）', () => {
  const r = resolve(autoTrip({ manual_rate: 148.2 }));
  equal(r.mode, 'manual');
  equal(r.rate, 148.2);
  equal(r.manualEnteredWhileAuto, true);
  deepEqual(r.provenance, MANUAL);
  equal(r.staleness, null);
  // 自動の値が無くても・組が違っても R3
  equal(resolve(autoTrip({ manual_rate: 5, auto_rate: null })).manualEnteredWhileAuto, true);
  equal(resolve(autoTrip({ manual_rate: 5, auto_rate_local: 'KRW' })).rate, 5);
  // 0・負・NaN・無限・null は手入力とは見ない
  for (const manual of [0, -3, NaN, Infinity, null, undefined]) {
    const x = resolve(autoTrip({ manual_rate: manual }));
    equal(x.mode, 'auto', String(manual));
    equal(x.manualEnteredWhileAuto, false);
  }
});

test('R4 自動で値なし：rate 0・unavailable・provenance は auto で日付・出所・取得日時が null', () => {
  for (const missing of ['auto_rate', 'auto_rate_local', 'auto_rate_home', 'auto_rate_date', 'auto_rate_fetched_at']) {
    const r = resolve(autoTrip({ [missing]: null }));
    equal(r.mode, 'auto');
    equal(r.rate, 0);
    equal(r.staleness, 'unavailable');
    deepEqual(r.provenance, AUTO_NULL);
    equal(r.manualEnteredWhileAuto, false);
  }
  const bare = resolve({ id: 1, base_currency: 'USD', target_currency: 'JPY', manual_rate: 0, rate_mode: 'auto' });
  equal(bare.rate, 0);
  equal(bare.staleness, 'unavailable');
});

test('R4 組が今の（L・H）と違う：rate 0（別の組の値は使わない）', () => {
  const cases = [
    { base_currency: 'KRW' }, // L を変えた（O-3 の後）
    { target_currency: 'EUR' }, // H を変えた（O-9）
    { base_currency: 'KRW', target_currency: 'EUR' },
    { auto_rate_local: 'KRW' },
    { auto_rate_home: 'EUR' },
    { auto_rate_local: 'JPY', auto_rate_home: 'USD' }, // 逆向き
  ];
  for (const over of cases) {
    const r = resolve(autoTrip(over));
    equal(r.mode, 'auto', JSON.stringify(over));
    equal(r.rate, 0, JSON.stringify(over));
    equal(r.staleness, 'unavailable');
    deepEqual(r.provenance, AUTO_NULL);
  }
});

test('R5 組が一致：fresh・stale は auto_rate・日付・出所・取得日時が provenance に入る', () => {
  const fresh = resolve(autoTrip());
  equal(fresh.mode, 'auto');
  equal(fresh.rate, 152.5);
  equal(fresh.staleness, 'fresh');
  deepEqual(fresh.provenance, { source: 'auto', date: TODAY, provider: 'frankfurter', fetchedAt: autoTrip().auto_rate_fetched_at });
  equal(fresh.manualEnteredWhileAuto, false);
  const stale = resolve(autoTrip({ auto_rate_fetched_at: ago(40 * HOUR) }));
  equal(stale.staleness, 'stale');
  equal(stale.rate, 152.5);
});

test('R5 古さの境目：36時間・5日・7日・14日（ちょうどは軽い方）と staleConfirmed', () => {
  const at = (ageMs, confirmed = false, date = TODAY) =>
    resolve(autoTrip({ auto_rate_fetched_at: ago(ageMs), auto_rate_date: date }), confirmed);
  equal(at(36 * HOUR).staleness, 'fresh');
  equal(at(36 * HOUR + 1).staleness, 'stale');
  equal(at(36 * HOUR + 1).rate, 152.5);
  equal(at(0, false, '2026-11-28').staleness, 'fresh'); // レート日付が5日前
  equal(at(0, false, '2026-11-27').staleness, 'stale'); // 6日前
  equal(at(7 * DAY).staleness, 'stale');
  equal(at(7 * DAY).rate, 152.5);
  // 7日超：確かめていなければ使わない（0）・確かめたら使う
  equal(at(7 * DAY + 1).staleness, 'needs_confirmation');
  equal(at(7 * DAY + 1, false).rate, 0);
  equal(at(7 * DAY + 1, true).rate, 152.5);
  equal(at(14 * DAY, false).rate, 0);
  equal(at(14 * DAY, true).rate, 152.5);
  // 14日超：確かめても使わない
  equal(at(14 * DAY + 1).staleness, 'unavailable');
  equal(at(14 * DAY + 1, true).rate, 0);
  // 0 の時も provenance は auto の値のまま（R5。日付などを表示に使える）
  equal(at(8 * DAY, false).provenance.date, TODAY);
  equal(at(8 * DAY, false).provenance.source, 'auto');
});

test('R5 staleConfirmed は true だけが「確かめた」：1・"true"・"false"・{}・[] などでは needs_confirmation の値を使わない', () => {
  const trip = autoTrip({ auto_rate_fetched_at: ago(8 * DAY) }); // 7日超 → needs_confirmation
  equal(resolve(trip, true).rate, 152.5);
  equal(resolve(trip, true).staleness, 'needs_confirmation');
  for (const notConfirmed of [false, 1, 'true', 'false', '', 0, null, undefined, {}, [], [true], 'yes', NaN]) {
    const r = resolve(trip, notConfirmed);
    equal(r.rate, 0, `staleConfirmed=${JSON.stringify(notConfirmed)}`);
    equal(r.staleness, 'needs_confirmation');
    equal(r.provenance.source, 'auto'); // 日付などは表示に使える
  }
  // fresh・stale は staleConfirmed に依らず使う（確認が要るのは needs_confirmation だけ）
  for (const v of [false, 1, 'true', undefined]) {
    equal(resolve(autoTrip(), v).rate, 152.5);
    equal(resolve(autoTrip({ auto_rate_fetched_at: ago(40 * HOUR) }), v).rate, 152.5);
  }
  // 14日超（unavailable）は true でも使わない
  equal(resolve(autoTrip({ auto_rate_fetched_at: ago(15 * DAY) }), true).rate, 0);
});

test('R5 未来の取得日時・レート日付：fresh・stale にならず、staleConfirmed の時だけ使える（fxStaleness と同じ結果）', () => {
  const TOL = 6 * HOUR;
  const future = (ms) => new Date(NOW.getTime() + ms).toISOString();
  // 幅の内側は今までどおり fresh
  equal(resolve(autoTrip({ auto_rate_fetched_at: future(TOL) })).staleness, 'fresh');
  equal(resolve(autoTrip({ auto_rate_fetched_at: future(TOL) })).rate, 152.5);
  // 幅 + 1ms・再現の値（2099 年）：needs_confirmation・既定では使わない・確かめたら使う
  for (const at of [future(TOL + 1), '2099-01-01T00:00:00Z', future(365 * DAY)]) {
    const r = resolve(autoTrip({ auto_rate_fetched_at: at }), false);
    equal(r.staleness, 'needs_confirmation', at);
    equal(r.rate, 0, at);
    equal(resolve(autoTrip({ auto_rate_fetched_at: at }), true).rate, 152.5, at);
  }
  // レート日付が翌日の先
  equal(resolve(autoTrip({ auto_rate_date: '2026-12-04' })).staleness, 'fresh');
  equal(resolve(autoTrip({ auto_rate_date: '2026-12-05' })).staleness, 'needs_confirmation');
  equal(resolve(autoTrip({ auto_rate_date: '2026-12-05' }), false).rate, 0);
  equal(resolve(autoTrip({ auto_rate_date: '2026-12-05' }), true).rate, 152.5);
  // 端末の時計を戻した時（1日・30日・365日）：1時間前に取った値が fresh のまま居座らない
  const trip = autoTrip({ auto_rate_fetched_at: ago(1 * HOUR) });
  for (const back of [1 * DAY, 30 * DAY, 365 * DAY]) {
    const wrongNow = new Date(NOW.getTime() - back);
    const r = resolve(trip, false, wrongNow);
    equal(r.staleness, 'needs_confirmation', `${back / DAY}日戻した`);
    equal(r.rate, 0);
    equal(resolve(trip, true, wrongNow).rate, 152.5);
  }
});

test('R5 でも 無料版でも通信なしでも同じ：resolveTripRate は now と引数だけで決まる（純粋）', () => {
  const trip = Object.freeze(autoTrip());
  deepEqual(resolve(trip), resolve(trip));
});

test('basis：結果を作った時の旅行の組（id・L・H）。H は表に無い・NULL なら JPY', () => {
  deepEqual(resolve(autoTrip()).basis, { tripId: 7, local: 'USD', home: 'JPY' });
  deepEqual(resolve(autoTrip({ target_currency: 'EUR', auto_rate_home: 'EUR' })).basis, { tripId: 7, local: 'USD', home: 'EUR' });
  equal(resolve({ id: 9, base_currency: 'KRW', manual_rate: 1, target_currency: null }).basis.home, 'JPY');
  equal(resolve({ id: 9, base_currency: 'KRW', manual_rate: 1, target_currency: 'XYZ' }).basis.home, 'JPY');
});

// ---- §7-7 の表（旧 Build が書き得る行）：新 Build の読み方 ------------------------------------------------------------

test('§7-7 の表 O-1〜O-17：S0 から旧 Build が書き得る全部の行で、表の「新 Build の読み方」と「使うレート」と一致する', () => {
  const L0 = 'USD';
  const H0 = 'EUR'; // H0 ≠ JPY の旅行（O-5 を含めて確かめる）
  const A = 0.92;
  const S0 = {
    id: 1, base_currency: L0, target_currency: H0, manual_rate: 0, rate_mode: 'auto',
    auto_rate: A, auto_rate_local: L0, auto_rate_home: H0, auto_rate_date: TODAY, auto_rate_provider: 'frankfurter',
    auto_rate_fetched_at: ago(1 * HOUR),
  };
  const X = 0.93;
  const L1 = 'KRW';
  const H1 = 'GBP';
  // [名前, 旅行の行, 期待する mode, 期待する rate, 期待する source]
  const rows = [
    ['O-1 何もしない', S0, 'auto', A, 'auto'],
    ['O-2 L そのまま X で保存', { ...S0, manual_rate: X }, 'manual', X, 'manual'],
    ['O-3 L を L1 に変え X', { ...S0, base_currency: L1, manual_rate: X }, 'manual', X, 'manual'],
    ['O-4 L を H0 に（国内・0 を送る）', { ...S0, base_currency: H0, manual_rate: 0 }, 'domestic', 0, 'none'],
    ['O-5 L を H0 に（旧a：X>0 が要る）', { ...S0, base_currency: H0, manual_rate: X }, 'domestic', X, 'none'],
    ['O-6 L を JPY に（旧a）', { ...S0, base_currency: 'JPY', manual_rate: 0 }, 'auto', 0, 'auto'],
    ['O-7 レートの設定で X', { ...S0, manual_rate: X }, 'manual', X, 'manual'],
    ['O-8 C2 で H を H1 に・m>0', { ...S0, target_currency: H1, manual_rate: 0.8 }, 'manual', 0.8, 'manual'],
    ['O-9 C2 で H を H1 に・0 のまま', { ...S0, target_currency: H1, manual_rate: 0 }, 'auto', 0, 'auto'],
    ['O-10 C2 で H を L0 に（国内）', { ...S0, target_currency: L0, manual_rate: 0 }, 'domestic', 0, 'none'],
    ['O-11 O-9 の後に H を H0 に戻す', { ...S0, target_currency: H0, manual_rate: 0 }, 'auto', A, 'auto'],
    ['O-12 O-3 の後に L を L0 に戻し Y', { ...S0, base_currency: L0, manual_rate: 0.95 }, 'manual', 0.95, 'manual'],
    ['O-13 新しい旅行（手動）', { id: 1, base_currency: L0, target_currency: H0, manual_rate: X, rate_mode: null }, 'manual', X, 'manual'],
    ['O-13 新しい旅行（国内）', { id: 1, base_currency: L0, target_currency: L0, manual_rate: 0, rate_mode: null }, 'domestic', 0, 'none'],
    ['O-16 手動にした旅行を旧 Build で編集', { id: 1, base_currency: L0, target_currency: H0, manual_rate: X, rate_mode: 'manual' }, 'manual', X, 'manual'],
    ['O-16 同上（国内）', { id: 1, base_currency: H0, target_currency: H0, manual_rate: 0, rate_mode: 'manual' }, 'domestic', 0, 'none'],
    ['O-17 組が NULL の自動の旅行を編集（X>0）', { ...S0, manual_rate: X, auto_rate: null, auto_rate_local: null, auto_rate_home: null, auto_rate_date: null, auto_rate_provider: null, auto_rate_fetched_at: null }, 'manual', X, 'manual'],
    ['O-17 同上（国内）', { ...S0, base_currency: H0, manual_rate: 0, auto_rate: null, auto_rate_local: null, auto_rate_home: null, auto_rate_date: null, auto_rate_provider: null, auto_rate_fetched_at: null }, 'domestic', 0, 'none'],
    ['O-17 同上（X が 0 のまま）', { ...S0, manual_rate: 0, auto_rate: null, auto_rate_local: null, auto_rate_home: null, auto_rate_date: null, auto_rate_provider: null, auto_rate_fetched_at: null }, 'auto', 0, 'auto'],
  ];
  for (const [name, trip, mode, rate, source] of rows) {
    const r = resolve(trip);
    equal(r.mode, mode, name);
    equal(r.rate, rate, name);
    equal(r.provenance.source, source, name);
  }
  // 組 (L0,H0) 以外の旅行の行で、A が使われた行は無い
  for (const [name, trip] of rows) {
    const r = resolve(trip);
    if (r.rate === A && r.provenance.source === 'auto') {
      equal(trip.base_currency, L0, name);
      equal(trip.target_currency, H0, name);
    }
  }
});

// ---- T-FX-9 性質テスト（乱数・INV-22） -------------------------------------------------------------------------------

function pick(rnd, list) {
  return list[Math.floor(rnd() * list.length)];
}

function randomTrip(rnd, i) {
  const codeOrJunk = (pJunk) => (rnd() < pJunk ? pick(rnd, [null, undefined, '', 'usd', 'XYZ', 'US', 'JPYX']) : pick(rnd, CODES));
  const sameAsLocal = rnd() < 0.3;
  const base = pick(rnd, CODES);
  const baseCurrency = rnd() < 0.05 ? pick(rnd, ['XYZ', 'usd', '']) : base;
  const targetCurrency = codeOrJunk(0.1);
  // 半分は組が今の（L・H）と同じ行にする（自動の値が使われる経路も十分に流す）
  const matched = rnd() < 0.5;
  return {
    id: i,
    base_currency: baseCurrency,
    target_currency: targetCurrency,
    manual_rate: pick(rnd, [null, undefined, 0, 0, 0, NaN, -2, Infinity, 0.0109, 1, 152.4, 1400]),
    rate_mode: pick(rnd, ['auto', 'auto', 'auto', 'manual', null, undefined, 'AUTO', '']),
    auto_rate: pick(rnd, [null, undefined, 0, -1, NaN, 0.1095, 152.37894736842105, 1400, 1.0]),
    auto_rate_local: matched ? baseCurrency : sameAsLocal ? base : codeOrJunk(0.1),
    auto_rate_home: matched ? normalizeHomeCurrency(targetCurrency) : codeOrJunk(0.1),
    auto_rate_date: pick(rnd, [TODAY, '2026-11-27', '2026-02-30', null, 'x']),
    auto_rate_provider: pick(rnd, ['frankfurter', 'ecb', 'mock', 'oanda', null]),
    auto_rate_fetched_at: pick(rnd, [ago(0), ago(2 * DAY), ago(8 * DAY), ago(20 * DAY), null, 'x', '2026-12-03T10:00:00']),
  };
}

test('T-FX-9 性質（INV-22）：組が違う時は provenance.source === "auto" && rate > 0 にならない（乱数 60000 行）', () => {
  const rnd = mulberry32(20261203);
  let mismatched = 0;
  let autoUsed = 0;
  for (let i = 0; i < 60000; i++) {
    const trip = randomTrip(rnd, i);
    const confirmed = rnd() < 0.5;
    const r = resolve(trip, confirmed);
    const home = normalizeHomeCurrency(trip.target_currency);
    const pairMatches = trip.auto_rate_local === trip.base_currency && trip.auto_rate_home === home;

    // INV-22：組が違う（旅行の今の L・H と、auto_rate_local・auto_rate_home が違う）なら、自動の値としては返らない
    if (!pairMatches) {
      mismatched++;
      ok(!(r.provenance.source === 'auto' && r.rate > 0), JSON.stringify(trip));
    }
    // 文書の言い方そのまま：target_currency が表のコードの時は、そのコードと直接比べる
    if (CODES.includes(trip.target_currency) && (trip.auto_rate_local !== trip.base_currency || trip.auto_rate_home !== trip.target_currency)) {
      ok(!(r.provenance.source === 'auto' && r.rate > 0), JSON.stringify(trip));
    }
    // 逆：自動の値が使われた（source auto・rate > 0）なら、それは組が一致した行の auto_rate そのもの
    if (r.provenance.source === 'auto' && r.rate > 0) {
      autoUsed++;
      ok(pairMatches);
      equal(r.rate, trip.auto_rate);
      equal(trip.rate_mode, 'auto');
      equal(r.mode, 'auto');
      ok(trip.base_currency !== home);
      ok(!(Number.isFinite(trip.manual_rate) && trip.manual_rate > 0));
    }
    // 自動の値の rate が、別の経路（R3 の手入力を除く）で返ることも無い：auto_rate と同じ rate なら source は auto か（偶然の一致の）manual
    if (r.rate > 0 && r.rate === trip.auto_rate && !pairMatches) {
      equal(r.provenance.source === 'auto', false);
    }
    // basis は今の旅行の組
    deepEqual(r.basis, { tripId: trip.id, local: trip.base_currency, home });
    // staleness は自動の時だけ
    equal(r.staleness === null, r.mode !== 'auto');
    // R3 の印は mode manual・source manual の時だけ
    if (r.manualEnteredWhileAuto) {
      equal(r.mode, 'manual');
      equal(r.provenance.source, 'manual');
      equal(r.rate, trip.manual_rate);
      ok(trip.manual_rate > 0 && Number.isFinite(trip.manual_rate));
    }
    // rate は 0 か、manual_rate か、自動の値のどれか（別の数を作らない）
    ok(r.rate === 0 || r.rate === (trip.manual_rate ?? 0) || r.rate === trip.auto_rate || Object.is(r.rate, trip.manual_rate));
  }
  ok(mismatched > 10000, `組が違う行が十分ある（${mismatched}）`);
  ok(autoUsed > 200, `自動の値が使われた行が十分ある（${autoUsed}）`);
});

test('T-FX-9 性質：rate_mode が自動でない、または国内なら、rate は必ず manual_rate ?? 0（乱数 60000 行）', () => {
  const rnd = mulberry32(99);
  let checked = 0;
  for (let i = 0; i < 60000; i++) {
    const trip = randomTrip(rnd, i);
    const home = normalizeHomeCurrency(trip.target_currency);
    const domestic = trip.base_currency === home;
    if (T.rateModeOf(trip.rate_mode) === 'auto' && !domestic) continue;
    const r = resolve(trip, rnd() < 0.5);
    ok(Object.is(r.rate, trip.manual_rate ?? 0), JSON.stringify(trip));
    equal(r.mode, domestic ? 'domestic' : 'manual');
    equal(r.provenance.source, domestic ? 'none' : 'manual');
    equal(r.staleness, null);
    checked++;
  }
  ok(checked > 10000, String(checked));
});

test('T-FX-9 性質：組の通貨を入れ替えても（別の組の値でも）単位の違う値は決して返らない（桁違いの値を入れる）', () => {
  // 例：1 USD あたりの円（150）を 1 KRW あたりの円として使うと約1,400倍になる
  const rnd = mulberry32(5);
  for (let i = 0; i < 20000; i++) {
    const L = pick(rnd, CODES);
    const H = pick(rnd, CODES);
    if (L === H) continue;
    const L2 = pick(rnd, CODES);
    const H2 = pick(rnd, CODES);
    if (L2 === L && H2 === H) continue;
    const trip = autoTrip({ base_currency: L, target_currency: H, auto_rate: 150, auto_rate_local: L2, auto_rate_home: H2, manual_rate: 0 });
    const r = resolve(trip, true);
    equal(r.rate, 0, `${L}/${H} に ${L2}/${H2} の値`);
    ok(r.provenance.source !== 'auto' || r.provenance.date === null);
  }
});

test('R1 の国内の判定は既存の isDomesticTrip と全部の行で一致する（home-currency-core の判定が変わったら気づく）', () => {
  const rnd = mulberry32(31337);
  let domestic = 0;
  for (let i = 0; i < 30000; i++) {
    const trip = randomTrip(rnd, i);
    const expected = isDomesticTrip({ base_currency: trip.base_currency, target_currency: trip.target_currency });
    equal(resolve(trip).mode === 'domestic', expected, JSON.stringify(trip));
    if (expected) domestic++;
  }
  ok(domestic > 1000, String(domestic));
});

// ---- 入口の形（型・純粋さ）------------------------------------------------------------------------------------------

test('入力を書き換えない・同じ入力で同じ結果（純粋）', () => {
  const trip = Object.freeze(autoTrip({ manual_rate: 0 }));
  const a = resolve(trip, true);
  const b = resolve(trip, true);
  deepEqual(a, b);
  ok(a !== b);
});

// ---- 静的：core が react-native・expo・辞書を import しない・数値は config にだけ -------------------------------------

const FX_DIR = new URL('./', import.meta.url);
const CORE_FILES = ['fx-snapshot-core.ts', 'fx-staleness-core.ts', 'fx-schedule-core.ts', 'trip-rate-core.ts'];

function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

test('静的：4つの core は react-native・expo・辞書・画面・DB を import しない（許可した import だけ）', () => {
  const allowed = {
    'fx-snapshot-core.ts': ['../../config/fx', './fx-staleness-core'],
    'fx-staleness-core.ts': ['../../config/fx'],
    'fx-schedule-core.ts': ['../../config/fx', '../plan-tier-core', './fx-staleness-core'],
    'trip-rate-core.ts': ['../../constants/currencies', '../../utils/home-currency-core', './fx-staleness-core', './fx-snapshot-core'],
  };
  for (const file of CORE_FILES) {
    const src = stripComments(fs.readFileSync(new URL(file, FX_DIR), 'utf8'));
    const specs = [...src.matchAll(/(?:import|export)\s[^;]*?from\s+['"]([^'"]+)['"]/g)].map((m) => m[1]);
    for (const spec of specs) ok(allowed[file].includes(spec), `${file} が ${spec} を import している`);
  }
});

test('静的：config/fx.ts は import を持たない（§4-11）', () => {
  const src = stripComments(fs.readFileSync(new URL('../../config/fx.ts', import.meta.url), 'utf8'));
  equal(/^\s*import\s/m.test(src), false);
});

test('静的：間隔・しきい値・値の範囲の数値は config/fx.ts にだけある（core に 36・14・0.3・12 時間・60 秒・1e-7 などの直書きが無い）', () => {
  for (const file of CORE_FILES) {
    const src = stripComments(fs.readFileSync(new URL(file, FX_DIR), 'utf8'));
    for (const re of [/\b36\b/, /\b14\b/, /\b0\.3\b/, /\b0\.30\b/, /\b3600\b/, /\b60\s*\*\s*1000\b/, /\b24\s*\*\s*60\b/, /\b86400000\b/, /\b1e-?\d+\b/i, /\b6\s*\*\s*(HOUR|3600)/]) {
      equal(re.test(src), false, `${file} に ${re}`);
    }
  }
});

test('静的：既存の TripRow の型を広げていない（lib/fx は db/queries を import しない）', () => {
  for (const file of fs.readdirSync(FX_DIR).filter((f) => f.endsWith('.ts'))) {
    const src = stripComments(fs.readFileSync(new URL(file, FX_DIR), 'utf8'));
    equal(/db\/queries/.test(src), false, file);
  }
});
