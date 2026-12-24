/**
 * W-07：出所つきの保存の4つの値の関数（`utils/save-values-core.ts` の `…Resolved`）・T-FX-6・INV-12。
 * 設計書 `design/world-data-architecture-2026-12.md` §4-2-3・§4-2-4・§4-13（T-FX-6）・§8-1（W-07 の合格の線）。
 *
 * 見るもの
 *   ① 国内（L＝H）・手動・自動・レートなし（R4）・`resolved` の値が NaN／Infinity／0／負／文字列 の全組で、設計書の表のとおり
 *      （国内でなく `typeof rate === 'number' && Number.isFinite(rate) && rate > 0` でなければ null＝`rate_used` が正しくない値で保存されない）
 *   ② 手動・基準通貨が円の旅行では、4つの値が今の関数（切り出す前の式を `Object.is` で固定した `nativeHomeSaveValues` ほか）と同じ
 *   ③ T-FX-6：保存の関数は `now` を受け取らず、`resolveTripRate` を呼ばない。同じ `resolved` なら、時計を古さの境目（36時間・7日・14日）の
 *      先へ進めても、保存の値・出所が同じ。予備のレートは自動の旅行で `undefined`（換算タブ・Web のホームとも）・手動で今と同じ値
 *   ④ 静的：保存の経路（`save-values-core.ts`・保存の hooks・`insertHistory`・3画面）に `resolveTripRate` の呼び出しと `.manual_rate` が無い
 *
 * 確かめない範囲：画面を React として動かすことはしない（描画で1つの `resolved` を作ることは、画面のソースの文字列で固定する）。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

globalThis.__DEV__ = false;
register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const S = await import('./save-values-core.ts');
const RC = await import('../lib/fx/trip-rate-core.ts');

const FETCHED = '2026-12-03T06:10:00.000Z';
const NOW = new Date('2026-12-03T12:00:00.000Z');
const NONE = { source: 'none', date: null, provider: null, fetchedAt: null };
const MANUAL = { source: 'manual', date: null, provider: null, fetchedAt: null };
const AUTO = { source: 'auto', date: '2026-12-02', provider: 'frankfurter', fetchedAt: FETCHED };

/** 旅行の行から `resolveTripRate` で作る（画面と同じ入口） */
function resolvedOf(trip, now = NOW) {
  return RC.resolveTripRate({ id: 1, manual_rate: 0, target_currency: 'JPY', ...trip }, now, false);
}
const autoCols = (local, home, rate = 152.5) => ({
  rate_mode: 'auto', manual_rate: 0, auto_rate: rate, auto_rate_local: local, auto_rate_home: home,
  auto_rate_date: '2026-12-02', auto_rate_provider: 'frankfurter', auto_rate_fetched_at: FETCHED,
});

/** 手で組む `resolved`（`resolveTripRate` が作らない形も含めて、保存の関数の二重の守りを見る） */
function hand({ mode, rate, provenance, local = 'USD', home = 'JPY' }) {
  return { rate, provenance, mode, staleness: mode === 'auto' ? 'fresh' : null, manualEnteredWhileAuto: false, basis: { tripId: 1, local, home } };
}

const BAD_RATES = [0, -0, -1, -150, NaN, Infinity, -Infinity, '150', '', null, undefined, {}, [150], true, 1n];
const GOOD_RATES = [0.0067, 0.1, 1, 150, 152.37894736842105, 1370, 1e9];

/* ───────────── ① 全組の表 ───────────── */

test('ネイティブ：国内（L＝H）は rate=1・出所 none。resolved.rate が何でも（NaN・文字列・0 を含む）保存できる（今の式と同じ）', () => {
  for (const [local, home] of [['JPY', 'JPY'], ['USD', 'USD'], ['KRW', 'KRW']]) {
    for (const rate of [...BAD_RATES, ...GOOD_RATES]) {
      const resolved = hand({ mode: 'domestic', rate, provenance: NONE, local, home });
      const v = S.nativeHomeSaveValuesResolved({ resolved, foreignAmount: 1200, jpyAmount: 1201 });
      deepEqual(v, { currency: local, foreignAmount: 1201, jpyAmount: 1201, rate: 1, provenance: NONE }, `${local}/${home}/${String(rate)}`);
    }
  }
});

test('ネイティブ：手動（R2・R3）。rate が有限で >0 の時だけ保存でき、出所は manual。NaN・Infinity・0・負・文字列・null は null（rate_used が正しくない値で保存されない）', () => {
  for (const mode of ['manual']) {
    for (const rate of GOOD_RATES) {
      const v = S.nativeHomeSaveValuesResolved({ resolved: hand({ mode, rate, provenance: MANUAL }), foreignAmount: 10, jpyAmount: 10 * rate });
      deepEqual(v, { currency: 'USD', foreignAmount: 10, jpyAmount: 10 * rate, rate, provenance: MANUAL });
    }
    for (const rate of BAD_RATES) {
      equal(S.nativeHomeSaveValuesResolved({ resolved: hand({ mode, rate, provenance: MANUAL }), foreignAmount: 10, jpyAmount: 1500 }), null, String(rate));
    }
  }
});

test('ネイティブ：自動（R5）。有効な値は出所 auto（日付・出所・取得日時つき）。無効な rate は null。自動の値の出所が未知（provider null）でも保存でき、provider は null', () => {
  for (const rate of GOOD_RATES) {
    const v = S.nativeHomeSaveValuesResolved({ resolved: hand({ mode: 'auto', rate, provenance: AUTO }), foreignAmount: 10, jpyAmount: 10 * rate });
    deepEqual(v.provenance, AUTO);
    equal(v.rate, rate);
  }
  for (const rate of BAD_RATES) {
    equal(S.nativeHomeSaveValuesResolved({ resolved: hand({ mode: 'auto', rate, provenance: AUTO }), foreignAmount: 10, jpyAmount: 1500 }), null, String(rate));
  }
  const unknownProvider = S.nativeHomeSaveValuesResolved({ resolved: hand({ mode: 'auto', rate: 150, provenance: { ...AUTO, provider: null } }), foreignAmount: 1, jpyAmount: 150 });
  equal(unknownProvider.provenance.source, 'auto');
  equal(unknownProvider.provenance.provider, null);
});

test('ネイティブ：レートなし（R4：組が違う・値なし＝rate 0・出所 auto・日付なし）と、14日超・確認なしの7日超（rate 0）は null', () => {
  const r4 = resolvedOf({ base_currency: 'USD', ...autoCols('KRW', 'JPY') }); // 組が違う
  deepEqual([r4.mode, r4.rate, r4.provenance.source, r4.provenance.date], ['auto', 0, 'auto', null]);
  equal(S.nativeHomeSaveValuesResolved({ resolved: r4, foreignAmount: 1, jpyAmount: 150 }), null);
  const noValue = resolvedOf({ base_currency: 'USD', rate_mode: 'auto', manual_rate: 0 });
  equal(S.nativeHomeSaveValuesResolved({ resolved: noValue, foreignAmount: 1, jpyAmount: 150 }), null);
  const old14 = resolvedOf({ base_currency: 'USD', ...autoCols('USD', 'JPY') }, new Date('2026-12-30T00:00:00.000Z'));
  equal(old14.rate, 0);
  equal(S.nativeHomeSaveValuesResolved({ resolved: old14, foreignAmount: 1, jpyAmount: 150 }), null);
  const needs = resolvedOf({ base_currency: 'USD', ...autoCols('USD', 'JPY') }, new Date('2026-12-14T00:00:00.000Z'));
  equal(needs.staleness, 'needs_confirmation');
  equal(S.nativeHomeSaveValuesResolved({ resolved: needs, foreignAmount: 1, jpyAmount: 150 }), null);
});

test('ネイティブ：resolved が無い・形が壊れている・mode と出所が食い違う・basis が合わない時は null', () => {
  const good = { foreignAmount: 1, jpyAmount: 150 };
  for (const resolved of [null, undefined, {}, { ...hand({ mode: 'manual', rate: 150, provenance: MANUAL }), basis: null }]) {
    equal(S.nativeHomeSaveValuesResolved({ resolved, ...good }), null);
  }
  // mode と出所が合わない
  equal(S.nativeHomeSaveValuesResolved({ resolved: hand({ mode: 'manual', rate: 150, provenance: AUTO }), ...good }), null);
  equal(S.nativeHomeSaveValuesResolved({ resolved: hand({ mode: 'auto', rate: 150, provenance: MANUAL }), ...good }), null);
  equal(S.nativeHomeSaveValuesResolved({ resolved: hand({ mode: 'manual', rate: 150, provenance: { ...MANUAL, date: '2026-12-02' } }), ...good }), null);
  equal(S.nativeHomeSaveValuesResolved({ resolved: hand({ mode: 'auto', rate: 150, provenance: { ...AUTO, date: null } }), ...good }), null);
  equal(S.nativeHomeSaveValuesResolved({ resolved: hand({ mode: 'auto', rate: 150, provenance: { ...AUTO, date: '2026-02-30' } }), ...good }), null);
  equal(S.nativeHomeSaveValuesResolved({ resolved: hand({ mode: 'auto', rate: 150, provenance: { ...AUTO, fetchedAt: '2026-12-03 06:10:00' } }), ...good }), null); // Z なしの時刻
  equal(S.nativeHomeSaveValuesResolved({ resolved: hand({ mode: 'auto', rate: 150, provenance: { ...AUTO, fetchedAt: null } }), ...good }), null);
  equal(S.nativeHomeSaveValuesResolved({ resolved: hand({ mode: 'weird', rate: 150, provenance: MANUAL }), ...good }), null);
  // L＝H なのに domestic でない／L≠H なのに domestic
  equal(S.nativeHomeSaveValuesResolved({ resolved: hand({ mode: 'manual', rate: 150, provenance: MANUAL, local: 'JPY', home: 'JPY' }), ...good }), null);
  equal(S.nativeHomeSaveValuesResolved({ resolved: hand({ mode: 'domestic', rate: 1, provenance: NONE, local: 'USD', home: 'JPY' }), ...good }), null);
  // basis.local が通貨の表に無い（§4-2-1：isCurrencyCode）
  for (const local of ['XXX', 'usd', '', 'US', 'あ']) {
    equal(S.nativeHomeSaveValuesResolved({ resolved: hand({ mode: 'manual', rate: 150, provenance: MANUAL, local }), ...good }), null, local);
  }
});

test('換算タブ：国内は rate=1・none／手動・自動は effectiveRate が resolved.rate と同じ時だけ。予備のレート（resolved.rate=0 の手動）は manual で保存できる。自動で 0 の時は予備でも null', () => {
  const base = { tripCurrency: 'USD', amount: 10, result: 1500 };
  // 国内：effectiveRate が何でも 1
  for (const eff of [1, 0, NaN, '1', 5]) {
    const v = S.converterSaveValuesResolved({ resolved: hand({ mode: 'domestic', rate: 0, provenance: NONE, local: 'USD', home: 'USD' }), ...base, effectiveRate: eff });
    deepEqual(v, { currency: 'USD', foreignAmount: 1500, jpyAmount: 1500, rate: 1, provenance: NONE });
  }
  // 手動・自動：resolved.rate と同じ値
  for (const [mode, provenance] of [['manual', MANUAL], ['auto', AUTO]]) {
    const resolved = hand({ mode, rate: 150, provenance });
    deepEqual(S.converterSaveValuesResolved({ resolved, ...base, effectiveRate: 150 }), { currency: 'USD', foreignAmount: 10, jpyAmount: 1500, rate: 150, provenance });
    equal(S.converterSaveValuesResolved({ resolved, ...base, effectiveRate: 151 }), null, `${mode}: 別の値を渡させない`);
    for (const eff of BAD_RATES) equal(S.converterSaveValuesResolved({ resolved, ...base, effectiveRate: eff }), null, `${mode}/${String(eff)}`);
  }
  // 予備のレート：resolved.rate=0 の手動だけ
  const manual0 = hand({ mode: 'manual', rate: 0, provenance: MANUAL });
  deepEqual(S.converterSaveValuesResolved({ resolved: manual0, ...base, effectiveRate: 162 }), { currency: 'USD', foreignAmount: 10, jpyAmount: 1500, rate: 162, provenance: MANUAL });
  for (const eff of BAD_RATES) equal(S.converterSaveValuesResolved({ resolved: manual0, ...base, effectiveRate: eff }), null, `fallback/${String(eff)}`);
  for (const rate of BAD_RATES) {
    equal(S.converterSaveValuesResolved({ resolved: hand({ mode: 'auto', rate, provenance: AUTO }), ...base, effectiveRate: 162 }), null, `auto の旅行は予備に落ちない/${String(rate)}`);
  }
  // 記録の通貨が resolved の L と違う
  equal(S.converterSaveValuesResolved({ resolved: hand({ mode: 'manual', rate: 150, provenance: MANUAL }), ...base, tripCurrency: 'EUR', effectiveRate: 150 }), null);
});

test('Web のホーム：国内は基準通貨・rate=1・none／手動・自動は rate が resolved.rate と同じ時だけ・予備は手動だけ。selectedCurrency が resolved の L と違えば null', () => {
  const base = { selectedCurrency: 'USD', foreignAmount: 10, jpyAmount: 1500 };
  deepEqual(S.webHomeSaveValuesResolved({ resolved: hand({ mode: 'domestic', rate: 0, provenance: NONE, local: 'JPY', home: 'JPY' }), selectedCurrency: 'JPY', foreignAmount: 500, jpyAmount: 500, rate: 7 }),
    { currency: 'JPY', foreignAmount: 500, jpyAmount: 500, rate: 1, provenance: NONE });
  deepEqual(S.webHomeSaveValuesResolved({ resolved: hand({ mode: 'domestic', rate: 0, provenance: NONE, local: 'USD', home: 'USD' }), selectedCurrency: 'USD', foreignAmount: 5, jpyAmount: 5, rate: 1 }),
    { currency: 'USD', foreignAmount: 5, jpyAmount: 5, rate: 1, provenance: NONE });
  for (const [mode, provenance] of [['manual', MANUAL], ['auto', AUTO]]) {
    const resolved = hand({ mode, rate: 150, provenance });
    deepEqual(S.webHomeSaveValuesResolved({ resolved, ...base, rate: 150 }), { currency: 'USD', foreignAmount: 10, jpyAmount: 1500, rate: 150, provenance });
    equal(S.webHomeSaveValuesResolved({ resolved, ...base, rate: 160 }), null);
    for (const r of BAD_RATES) equal(S.webHomeSaveValuesResolved({ resolved, ...base, rate: r }), null, `${mode}/${String(r)}`);
  }
  const manual0 = hand({ mode: 'manual', rate: 0, provenance: MANUAL });
  deepEqual(S.webHomeSaveValuesResolved({ resolved: manual0, ...base, rate: 162 }), { currency: 'USD', foreignAmount: 10, jpyAmount: 1500, rate: 162, provenance: MANUAL });
  equal(S.webHomeSaveValuesResolved({ resolved: hand({ mode: 'auto', rate: 0, provenance: AUTO }), ...base, rate: 162 }), null, '自動の旅行は予備に落ちない');
  equal(S.webHomeSaveValuesResolved({ resolved: hand({ mode: 'manual', rate: 150, provenance: MANUAL }), ...base, selectedCurrency: 'EUR', rate: 150 }), null);
});

/* ───────────── ② 手動・円の旅行では今と同じ ───────────── */

test('手動・基準通貨が円：…Resolved の4つの値が今の関数（nativeHomeSaveValues・converterSaveValues・webHomeSaveValues）と Object.is で同じ（有効なレート×通貨×額）', () => {
  const AMOUNTS = [0, 1, 0.4, 1.5, 12.99, 1200.5, 0.1 + 0.2, 6.666666666666667];
  const same = (a, b, label) => {
    for (const k of ['currency', 'foreignAmount', 'jpyAmount', 'rate']) ok(Object.is(a[k], b[k]), `${label}: ${k} ${String(a[k])} vs ${String(b[k])}`);
  };
  for (const local of ['USD', 'EUR', 'GBP', 'KRW', 'TWD', 'THB']) {
    for (const rate of GOOD_RATES) {
      const resolved = resolvedOf({ base_currency: local, manual_rate: rate });
      equal(resolved.mode, 'manual');
      for (const f of AMOUNTS) for (const j of AMOUNTS) {
        const got = S.nativeHomeSaveValuesResolved({ resolved, foreignAmount: f, jpyAmount: j });
        const want = S.nativeHomeSaveValues({ baseCurrency: local, manualRate: rate, foreignAmount: f, jpyAmount: j, homeCurrency: 'JPY' });
        same(got, want, `native ${local}/${rate}/${f}/${j}`);
        deepEqual(got.provenance, MANUAL);
        same(S.converterSaveValuesResolved({ resolved, tripCurrency: local, amount: f, result: j, effectiveRate: rate }),
          S.converterSaveValues({ tripCurrency: local, isJpyMode: false, amount: f, result: j, effectiveRate: rate }), `conv ${local}/${rate}`);
        same(S.webHomeSaveValuesResolved({ resolved, selectedCurrency: local, foreignAmount: f, jpyAmount: j, rate }),
          S.webHomeSaveValues({ isJpyMode: false, selectedCurrency: local, foreignAmount: f, jpyAmount: j, rate, homeCurrency: 'JPY' }), `web ${local}/${rate}`);
      }
    }
  }
  // 円の国内（現地通貨＝JPY・基準通貨＝JPY）：manual_rate が何でも（0・NaN を含む）今と同じ（rate=1）
  for (const manual_rate of [0, 1, 150, NaN]) {
    const resolved = resolvedOf({ base_currency: 'JPY', manual_rate });
    equal(resolved.mode, 'domestic');
    for (const f of AMOUNTS) for (const j of AMOUNTS) {
      same(S.nativeHomeSaveValuesResolved({ resolved, foreignAmount: f, jpyAmount: j }), S.nativeHomeSaveValues({ baseCurrency: 'JPY', manualRate: manual_rate, foreignAmount: f, jpyAmount: j, homeCurrency: 'JPY' }), 'jpy native');
      same(S.converterSaveValuesResolved({ resolved, tripCurrency: 'JPY', amount: f, result: j, effectiveRate: 1 }), S.converterSaveValues({ tripCurrency: 'JPY', isJpyMode: true, amount: f, result: j, effectiveRate: 1 }), 'jpy conv');
      same(S.webHomeSaveValuesResolved({ resolved, selectedCurrency: 'JPY', foreignAmount: f, jpyAmount: j, rate: 1 }), S.webHomeSaveValues({ isJpyMode: true, selectedCurrency: 'JPY', foreignAmount: f, jpyAmount: j, rate: 1, homeCurrency: 'JPY' }), 'jpy web');
    }
  }
});

test('基準通貨が円でない旅行（訪日客：L=JPY・H=USD／L=USD・H=KRW）も今と同じ4つの値。自動の旅行は R5 の値と出所 auto', () => {
  const resolved = resolvedOf({ base_currency: 'JPY', target_currency: 'USD', manual_rate: 0.0067 });
  equal(resolved.mode, 'manual');
  const v = S.nativeHomeSaveValuesResolved({ resolved, foreignAmount: 1000, jpyAmount: 6.7 });
  const old = S.nativeHomeSaveValues({ baseCurrency: 'JPY', manualRate: 0.0067, foreignAmount: 1000, jpyAmount: 6.7, homeCurrency: 'USD' });
  deepEqual({ ...v, provenance: undefined }, { ...old, provenance: undefined });
  const auto = resolvedOf({ base_currency: 'USD', target_currency: 'KRW', ...autoCols('USD', 'KRW', 1370.25) });
  deepEqual([auto.mode, auto.rate, auto.provenance.source], ['auto', 1370.25, 'auto']);
  deepEqual(S.nativeHomeSaveValuesResolved({ resolved: auto, foreignAmount: 2, jpyAmount: 2740.5 }),
    { currency: 'USD', foreignAmount: 2, jpyAmount: 2740.5, rate: 1370.25, provenance: AUTO });
  // 表に無い基準通貨（'XXX'）は JPY と読む（resolveTripRate の basis.home が正規化済み）
  const weirdHome = resolvedOf({ base_currency: 'USD', target_currency: 'XXX', manual_rate: 150 });
  equal(weirdHome.basis.home, 'JPY');
  equal(S.nativeHomeSaveValuesResolved({ resolved: weirdHome, foreignAmount: 1, jpyAmount: 150 }).rate, 150);
});

/* ───────────── ③ T-FX-6：保存と描画の値が同じ ───────────── */

test('T-FX-6 ①：保存の関数は now を受け取らない。同じ resolved は、時計を境目（36時間・7日・14日）の先へ進めても保存の値・出所が同じ', () => {
  const resolved = resolvedOf({ base_currency: 'USD', ...autoCols('USD', 'JPY', 152.5) }, new Date('2026-12-03T07:00:00.000Z'));
  deepEqual([resolved.rate, resolved.staleness], [152.5, 'fresh']);
  const call = () => S.nativeHomeSaveValuesResolved({ resolved, foreignAmount: 2, jpyAmount: 305 });
  const before = call();
  deepEqual(before, { currency: 'USD', foreignAmount: 2, jpyAmount: 305, rate: 152.5, provenance: AUTO });
  const RealDate = globalThis.Date;
  try {
    for (const hours of [36, 36.01, 24 * 5, 24 * 7, 24 * 7 + 1, 24 * 14, 24 * 14 + 1, 24 * 365]) {
      const fixed = RealDate.parse('2026-12-03T07:00:00.000Z') + hours * 3_600_000;
      globalThis.Date = class extends RealDate {
        constructor(...args) { super(...(args.length === 0 ? [fixed] : args)); }
        static now() { return fixed; }
      };
      deepEqual(call(), before, `${hours} 時間後`);
      deepEqual(S.converterSaveValuesResolved({ resolved, tripCurrency: 'USD', amount: 2, result: 305, effectiveRate: 152.5 }),
        { currency: 'USD', foreignAmount: 2, jpyAmount: 305, rate: 152.5, provenance: AUTO });
    }
  } finally {
    globalThis.Date = RealDate;
  }
  // 引数に now・時刻を受け取る名前が無い（型で固定。関数の入力は1つのオブジェクト）
  for (const fn of [S.nativeHomeSaveValuesResolved, S.converterSaveValuesResolved, S.webHomeSaveValuesResolved]) equal(fn.length, 1);
  // 戻り値は resolved を書き換えない（保存の関数が resolved を共有する画面の値を変えない）
  const frozen = Object.freeze({ ...resolved, provenance: Object.freeze({ ...resolved.provenance }), basis: Object.freeze({ ...resolved.basis }) });
  deepEqual(S.nativeHomeSaveValuesResolved({ resolved: frozen, foreignAmount: 2, jpyAmount: 305 }), before);
  // 戻りの provenance は resolved のコピー（保存の関数の戻りを書き換えても resolved は変わらない）
  const out = S.nativeHomeSaveValuesResolved({ resolved, foreignAmount: 2, jpyAmount: 305 });
  out.provenance.provider = 'ecb';
  equal(resolved.provenance.provider, 'frankfurter');
});

test('T-FX-6 ②：resolved.rate が正しくない時（0・負・NaN・Infinity・文字列）は国内でなければ3つの関数が null を返す', () => {
  for (const rate of BAD_RATES) {
    for (const [mode, provenance] of [['manual', MANUAL], ['auto', AUTO]]) {
      const resolved = hand({ mode, rate, provenance });
      equal(S.nativeHomeSaveValuesResolved({ resolved, foreignAmount: 1, jpyAmount: 150 }), null, `native ${mode} ${String(rate)}`);
      equal(S.converterSaveValuesResolved({ resolved, tripCurrency: 'USD', amount: 1, result: 150, effectiveRate: rate }), null, `conv ${mode} ${String(rate)}`);
      equal(S.webHomeSaveValuesResolved({ resolved, selectedCurrency: 'USD', foreignAmount: 1, jpyAmount: 150, rate }), null, `web ${mode} ${String(rate)}`);
    }
  }
  // 比べ方：rate <= 0 では NaN・文字列が通る（だから isSavableRate はこの形）
  for (const rate of [NaN, '150', '0.5']) ok(!(rate <= 0) || rate !== rate, '参考');
  for (const rate of BAD_RATES) equal(S.isSavableRate(rate), false, String(rate));
  for (const rate of GOOD_RATES) equal(S.isSavableRate(rate), true, String(rate));
});

test('T-FX-6 ④：予備のレート：mode が auto の resolved では fallbackRateForResolved が undefined（換算タブ・Web のホームとも予備に落ちない）。manual は今と同じ値', () => {
  for (const fallback of [162, 0, undefined]) {
    equal(RC.fallbackRateForResolved(hand({ mode: 'auto', rate: 0, provenance: AUTO }), fallback), undefined);
    equal(RC.fallbackRateForResolved(hand({ mode: 'auto', rate: 150, provenance: AUTO }), fallback), undefined);
    equal(RC.fallbackRateForResolved(hand({ mode: 'domestic', rate: 0, provenance: NONE }), fallback), undefined);
    equal(RC.fallbackRateForResolved(hand({ mode: 'manual', rate: 0, provenance: MANUAL }), fallback), fallback);
  }
  // 画面の組み合わせ（換算タブ）：自動の旅行（R4・R5 で rate 0）は effectiveRate が 0＝保存できない
  for (const trip of [{ base_currency: 'USD', rate_mode: 'auto', manual_rate: 0 }, { base_currency: 'USD', ...autoCols('KRW', 'JPY') }]) {
    const resolved = resolvedOf(trip);
    const a = S.converterAmounts({ hasTrip: true, isJpyMode: false, tripRate: resolved.rate, fallbackRate: RC.fallbackRateForResolved(resolved, 162), amount: 10, direction: 'TO_JPY', homeCurrency: 'JPY' });
    equal(a.effectiveRate, 0);
    equal(S.converterSaveValuesResolved({ resolved, tripCurrency: 'USD', amount: 10, result: a.result, effectiveRate: a.effectiveRate }), null);
    equal(S.webEntryRate({ isJpyMode: false, tripRate: resolved.rate, fallbackRate: RC.fallbackRateForResolved(resolved, 162), homeCurrency: 'JPY' }), 0);
  }
  // 手動の旅行（レート 0）は今どおり予備に落ちて、manual で保存できる
  const manual0 = resolvedOf({ base_currency: 'USD', manual_rate: 0 });
  const a = S.converterAmounts({ hasTrip: true, isJpyMode: false, tripRate: manual0.rate, fallbackRate: RC.fallbackRateForResolved(manual0, 162), amount: 10, direction: 'TO_JPY', homeCurrency: 'JPY' });
  equal(a.effectiveRate, 162);
  deepEqual(S.converterSaveValuesResolved({ resolved: manual0, tripCurrency: 'USD', amount: 10, result: a.result, effectiveRate: a.effectiveRate }),
    { currency: 'USD', foreignAmount: 10, jpyAmount: 1620, rate: 162, provenance: MANUAL });
});

/* ───────────── ④ 静的：保存の経路 ───────────── */

const readNorm = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const strip = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/.*$/gm, '');

/** ソースの `name(` で始まる関数の本体（波括弧の対応で切る） */
function fnBody(src, header) {
  const start = src.indexOf(header);
  ok(start >= 0, `${header} が見つからない`);
  const open = src.indexOf('{', src.indexOf(')', start));
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) return src.slice(open, i + 1);
  }
  throw new Error('対応する } が無い');
}

test('T-FX-6 ③（静的）：保存の経路は resolveTripRate を呼ばない・import しない（save-values-core・保存の hooks・insertHistory・3画面）', () => {
  const files = [
    './save-values-core.ts', '../hooks/use-history.ts', '../hooks/use-history.web.ts', '../hooks/use-history-core.ts',
    '../db/queries/history.ts', '../db/queries/history-provenance-core.ts',
    '../app/(tabs)/index.tsx', '../app/(tabs)/converter.tsx', '../app/(tabs)/index.web.tsx',
  ];
  for (const f of files) {
    const code = strip(readNorm(f));
    ok(!/\bresolveTripRate\b/.test(code), `${f}: resolveTripRate が出る`);
  }
  // 画面は描画で作る hook 経由（useActiveTripRate → useResolvedTripRate。PX-05：確かめた印を渡す所を1つにした）。hook が resolveTripRate を呼ぶ
  const hook = strip(readNorm('../hooks/use-resolved-trip-rate.ts'));
  ok(/resolveForRender\(trip, currentTime\(\), staleConfirmed\)/.test(hook));
  for (const f of ['../app/(tabs)/index.tsx', '../app/(tabs)/converter.tsx', '../app/(tabs)/index.web.tsx']) {
    const code = strip(readNorm(f));
    equal((code.match(/useActiveTripRate\(/g) ?? []).length, 1, `${f}: 描画で1回だけ resolved を作る`);
    ok(/const resolved = useActiveTripRate\(activeTrip\);/.test(code), f);
  }
});

test('T-FX-6 ③（静的）：3画面の保存の関数は、描画で作った resolved から保存の値を作り、addEntry に basis.home と provenance を渡す。保存の中に .manual_rate・resolveTripRate・時刻の取り直しが無い', () => {
  const native = strip(readNorm('../app/(tabs)/index.tsx'));
  const conv = strip(readNorm('../app/(tabs)/converter.tsx'));
  const web = strip(readNorm('../app/(tabs)/index.web.tsx'));
  const bodies = [
    ['index.tsx', fnBody(native, 'async function doSaveCandidate()')],
    ['converter.tsx', fnBody(conv, 'async function doSave()')],
    ['index.web.tsx', fnBody(web, 'async function handleSaveCandidate()')],
  ];
  for (const [name, body] of bodies) {
    ok(!/\.manual_rate|manual_rate/.test(body), `${name}: 保存の中に manual_rate`);
    ok(!/resolveTripRate|useResolvedTripRate/.test(body), `${name}: 保存の中で resolved を作り直す`);
    ok(!/new Date\(|performance\.now\(/.test(body), `${name}: 保存の中で時刻を取り直す`);
    ok(/resolved\.basis\.home,/.test(body) || /resolved\.basis\.home, v\.provenance/.test(body), `${name}: SF4 に resolved.basis.home を渡す`);
    ok(/(values|v)\.provenance/.test(body), `${name}: provenance を addEntry に渡す`);
  }
  ok(/nativeHomeSaveValuesResolved\(\{ resolved, foreignAmount, jpyAmount \}\)/.test(bodies[0][1]));
  ok(/converterSaveValuesResolved\(\{ resolved, tripCurrency, amount, result, effectiveRate \}\)/.test(bodies[1][1]));
  ok(/webHomeSaveValuesResolved\(\{ resolved, selectedCurrency: localCurrency, foreignAmount, jpyAmount, rate \}\)/.test(bodies[2][1]));
  // 3画面とも、旧い（resolved を受けない）保存の関数を呼ばない
  for (const [name, src] of [['index.tsx', native], ['converter.tsx', conv], ['index.web.tsx', web]]) {
    ok(!/\b(nativeHomeSaveValues|converterSaveValues|webHomeSaveValues)\(/.test(src), `${name}: 旧い保存の関数を呼んでいる`);
    ok(!/\.manual_rate/.test(src), `${name}: .manual_rate を読んでいる`);
  }
  // 予備のレートは fallbackRateForResolved を通す（換算タブ・Web のホーム）
  ok(/fallbackRate: resolved == null \? undefined : fallbackRateForResolved\(resolved, rates\[tripCurrency as CurrencyCode\]\)/.test(conv));
  ok(/fallbackRate: resolved == null \? undefined : fallbackRateForResolved\(resolved, rates\[localCurrency\]\)/.test(web));
  // addEntry の呼び出しは、画面（3つ）以外に保存の入口が無い（resolved を通らない保存の経路を作らない）
  const users = ['../app/(tabs)/index.tsx', '../app/(tabs)/converter.tsx', '../app/(tabs)/index.web.tsx'];
  for (const f of users) ok(/addEntry\(/.test(strip(readNorm(f))), f);
});

test('addEntry（native・Web）は provenance を受け取って insertHistory／保存先に渡すだけ。resolveTripRate を呼ばず、SF4 の期待値は expectedHome', () => {
  const hook = strip(readNorm('../hooks/use-history.ts'));
  // 保存の組み立ては history-save-flow.ts（hook は結ぶだけ）。native は2つのファイルを合わせて見る
  const nat = hook + strip(readNorm('../db/queries/history-save-flow.ts'));
  // Web の行の組み立て（出所の検査・4欄）は共有の関数（use-history-web-rows-core.ts）。フックと合わせて見る
  const web = strip(readNorm('../hooks/use-history.web.ts')) + strip(readNorm('../hooks/use-history-web-rows-core.ts'));
  for (const [name, src] of [['native', nat], ['web', web]]) {
    ok(/expectedHome\?: string,\s*provenance\?: RateProvenance,/.test(src), `${name}: addEntry の引数`);
    ok(/expectedHome(: input\.expectedHome)?, activeTripHome: activeTrip\.target_currency/.test(src), `${name}: SF4`);
  }
  ok(/input\.category,\s*input\.provenance,\s*v8Columns,\s*\),/.test(nat), 'native: insertHistory に provenance と列の確認の結果を渡す');
  ok(/provenance === undefined \? null : provenanceColumns\(provenance, rateUsed\)/.test(web));
  for (const k of ['rate_source', 'rate_date', 'rate_provider', 'rate_fetched_at']) ok(web.includes(`${k}: cols?.${k} ?? null,`), `web: ${k}`);
});
