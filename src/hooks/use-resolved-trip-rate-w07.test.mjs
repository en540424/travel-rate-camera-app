/**
 * W-07（検品の中-1）：`useResolvedTripRate`・`useRateNow` を実行で確かめる。設計書 §4-2-3「`now` と保存の関係」・INV-12・T-FX-6。
 *
 * 今の手動の利用者の保存値は、この hook の `useMemo` の依存1行に掛かっている（依存を間違えると、手動のレートを変えても画面と保存が古いレートのままになる）。
 *   ① 判断の純粋関数（`lib/fx/trip-rate-clock-core.ts`）：時計が要るのは `rate_mode === 'auto'` の旅行だけ・間隔は 60,000 ms・`resolved` を作る入力
 *   ② 本物の hook のソースを、最小の実行系（useState・useEffect・useMemo の偽物。依存は Object.is で比べ、effect の後始末も動かす）と
 *      偽の setInterval・clearInterval・Date で動かす。確かめる動き：
 *        手動・国内・`rate_mode` が NULL／'AUTO' では interval を作らない／自動だけ 60,000 ms／時計が進むと新しい `now` で `resolved` を作り直す／
 *        旅行を切り替えた描画で新しい旅行の `resolved`／手動のレートを変えた描画で新しいレート／`staleConfirmed` が変わると作り直す／
 *        自動→手動の切り替えと unmount で interval を片づける／同じ入力の再描画は同じ `resolved`（無駄に作り直さない）
 *        **前面復帰（W-09 の条件②）**：自動の旅行だけ `AppState` の 'change' を購読し、'active' になった時に新しい `now` で `resolved` を作り直す
 *        （背景から戻った直後の最大60秒、古い `now` で7日超の値を確認なしで保存しない）。'inactive'・'background' では作り直さない。
 *        手動・国内・NULL の旅行は購読しない（今の利用者の画面は前面復帰でも描画し直さない）。自動→手動・unmount・旅行なしで購読を外す。
 *        `AppState` が無い・購読が投げる環境でも hook は動く
 *   ③ 構造の固定：hook の本文（コメント・空白を除いた構文木の出力）と、依存の配列の中身
 *
 * 確かめない範囲：本物の React の再描画の仕組み（偽の実行系は依存の比べ方と effect の後始末だけを真似る）。画面が hook を呼ぶこと自体は
 * `save-values-w07.test.mjs` の静的な検査が見る。
 */
import { deepEqual, equal, notEqual, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

globalThis.__DEV__ = false;
register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const CORE = await import('../lib/fx/trip-rate-clock-core.ts');
const RC = await import('../lib/fx/trip-rate-core.ts');
const ts = (await import('typescript')).default;

const HOOK_URL = new URL('./use-resolved-trip-rate.ts', import.meta.url);
const HOOK_SRC = readFileSync(HOOK_URL, 'utf8').replace(/\r\n/g, '\n');
const FETCHED = '2026-12-03T06:10:00.000Z';
const T0 = Date.parse('2026-12-03T12:00:00.000Z');
const DAY = 86_400_000;

const manualTrip = (over = {}) => ({ id: 1, base_currency: 'USD', target_currency: 'JPY', manual_rate: 150, rate_mode: 'manual', ...over });
const autoTrip = (over = {}) => ({
  id: 7, base_currency: 'USD', target_currency: 'JPY', manual_rate: 0, rate_mode: 'auto',
  auto_rate: 152.5, auto_rate_local: 'USD', auto_rate_home: 'JPY', auto_rate_date: '2026-12-02', auto_rate_provider: 'frankfurter', auto_rate_fetched_at: FETCHED, ...over,
});

/* ───────────── ① 純粋関数 ───────────── */

test('① needsRateClock：rate_mode が auto の旅行だけ true（手動・国内・NULL・AUTO・知らない値・旅行なしは false）', () => {
  equal(CORE.needsRateClock({ rate_mode: 'auto' }), true);
  for (const m of ['manual', 'AUTO', 'Auto', ' auto', '', null, undefined, 0, 1, true, {}, 'foo']) equal(CORE.needsRateClock({ rate_mode: m }), false, String(m));
  equal(CORE.needsRateClock({}), false);
  equal(CORE.needsRateClock(null), false);
  equal(CORE.needsRateClock(undefined), false);
  equal(CORE.needsRateClock(manualTrip()), false);
  equal(CORE.needsRateClock(manualTrip({ target_currency: 'USD' })), false, '国内');
  equal(CORE.needsRateClock(autoTrip()), true);
  equal(CORE.RATE_CLOCK_MS, 60_000);
});

test('① resolveForRender：旅行が無ければ null、あれば resolveTripRate と同じ値（now と staleConfirmed をそのまま渡す）', () => {
  equal(CORE.resolveForRender(null, new Date(T0), false), null);
  equal(CORE.resolveForRender(undefined, new Date(T0), true), null);
  for (const trip of [manualTrip(), manualTrip({ target_currency: 'USD' }), autoTrip(), autoTrip({ auto_rate_local: 'KRW' })]) {
    for (const stale of [false, true]) {
      for (const d of [0, 2, 9, 20]) {
        const now = new Date(T0 + d * DAY);
        deepEqual(CORE.resolveForRender(trip, now, stale), RC.resolveTripRate(trip, now, stale), `${trip.rate_mode}/${stale}/${d}`);
      }
    }
  }
});

test('① isForegroundState・subscribeForeground：active だけが前面。AppState が無い・形が違う・購読が投げる時も投げない', () => {
  equal(CORE.FOREGROUND_APP_STATE, 'active');
  equal(CORE.isForegroundState('active'), true);
  for (const x of ['inactive', 'background', 'unknown', 'ACTIVE', '', null, undefined, 0, true, {}]) equal(CORE.isForegroundState(x), false, String(x));
  // 購読：active だけで呼ぶ・解除できる・onForeground が投げても握る
  const sent = [];
  const handlers = [];
  let removed = 0;
  const appState = { addEventListener: (type, fn) => { sent.push(type); handlers.push(fn); return { remove: () => { removed++; } }; } };
  let calls = 0;
  const off = CORE.subscribeForeground(appState, () => { calls++; });
  deepEqual(sent, ['change']);
  handlers[0]('background');
  handlers[0]('inactive');
  equal(calls, 0);
  handlers[0]('active');
  equal(calls, 1);
  off();
  equal(removed, 1);
  CORE.subscribeForeground(appState, () => { throw new Error('x'); });
  handlers[1]('active'); // 握る
  for (const bad of [null, undefined, {}, { addEventListener: 1 }, { addEventListener: () => { throw new Error('x'); } }, { addEventListener: () => null }, { addEventListener: () => ({ remove: () => { throw new Error('x'); } }) }]) {
    const unsub = CORE.subscribeForeground(bad, () => undefined);
    equal(typeof unsub, 'function');
    unsub(); // 投げない
  }
});

/* ───────────── ② 本物の hook を偽の実行系で動かす ───────────── */

/** 最小の実行系：useState・useEffect・useMemo（依存は Object.is で比べる）。effect の後始末も動かす */
function makeRuntime() {
  const slots = [];
  let idx = 0;
  let pending = [];
  let dirty = false;
  let component = null;
  let lastProps;
  let out;
  const changed = (a, b) => !a || !b || a.length !== b.length || a.some((x, i) => !Object.is(x, b[i]));
  const R = {
    useState(init) {
      const i = idx++;
      if (!slots[i]) slots[i] = { v: typeof init === 'function' ? init() : init };
      const s = slots[i];
      return [s.v, (u) => {
        const nv = typeof u === 'function' ? u(s.v) : u;
        if (!Object.is(nv, s.v)) { s.v = nv; dirty = true; }
      }];
    },
    useEffect(fn, deps) {
      const i = idx++;
      const prev = slots[i];
      if (!prev) {
        slots[i] = { deps, cleanup: undefined, effect: true };
        pending.push(() => { slots[i].cleanup = fn(); });
      } else if (changed(prev.deps, deps)) {
        prev.deps = deps;
        pending.push(() => { prev.cleanup?.(); prev.cleanup = fn(); });
      }
    },
    useMemo(fn, deps) {
      const i = idx++;
      const prev = slots[i];
      if (!prev || changed(prev.deps, deps)) slots[i] = { deps, v: fn() };
      return slots[i].v;
    },
  };
  const render = (props = lastProps) => {
    lastProps = props;
    idx = 0;
    dirty = false;
    out = component(props);
    const run = pending;
    pending = [];
    for (const f of run) f();
    return out;
  };
  return {
    R,
    setComponent: (c) => { component = c; },
    render,
    /** 状態が変わっていれば再描画（落ち着くまで） */
    flush() { let n = 0; while (dirty) { render(); n++; ok(n < 10, '描画が止まらない'); } return n; },
    unmount() { for (const s of slots) if (s?.effect) s.cleanup?.(); },
    get out() { return out; },
  };
}

/** 偽の setInterval・clearInterval・Date */
function makeEnv() {
  const clock = { now: T0 };
  const intervals = [];
  class FakeDate extends Date {
    constructor(...a) { super(...(a.length === 0 ? [clock.now] : a)); }
    static now() { return clock.now; }
  }
  const listeners = [];
  const appState = {
    listeners,
    addEventListener: (type, fn) => {
      const entry = { type, fn, removed: false };
      listeners.push(entry);
      return { remove: () => { entry.removed = true; } };
    },
    active: () => listeners.filter((x) => !x.removed),
    /** 'change' を購読している全部へ状態を送る */
    send(state) { for (const x of appState.active()) x.fn(state); },
  };
  const env = {
    clock,
    intervals,
    appState,
    setInterval: (fn, ms) => { intervals.push({ fn, ms, cleared: false }); return intervals.length; },
    clearInterval: (id) => { if (intervals[id - 1]) intervals[id - 1].cleared = true; },
    Date: FakeDate,
    active: () => intervals.filter((x) => !x.cleared),
    /** 動いている interval を全部1回動かす */
    fire() { for (const x of env.active()) x.fn(); },
  };
  return env;
}

/** 本物の hook のソースを、偽の react と偽の時計で読み込む */
function loadHook(rt, env, src = HOOK_SRC, appState = env.appState) {
  const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const fakeReact = { useState: rt.R.useState, useEffect: rt.R.useEffect, useMemo: rt.R.useMemo };
  const mod = { exports: {} };
  const req = (name) => {
    if (name === 'react') return fakeReact;
    if (name === '@/lib/fx/trip-rate-clock-core') return CORE;
    if (name === 'react-native') return { AppState: appState };
    throw new Error(`hook が想定外のモジュールを import している: ${name}`);
  };
  new Function('module', 'exports', 'require', 'setInterval', 'clearInterval', 'Date', js)(mod, mod.exports, req, env.setInterval, env.clearInterval, env.Date);
  return mod.exports;
}

function mount(props0) {
  const rt = makeRuntime();
  const env = makeEnv();
  const hook = loadHook(rt, env);
  rt.setComponent((p) => hook.useResolvedTripRate(p.trip, p.stale));
  rt.render(props0);
  return { rt, env, hook, get resolved() { return rt.out; } };
}

test('② 手動・国内・rate_mode が NULL／AUTO／知らない値・旅行なしの旅行では interval を作らない。resolved は今のレート（手動の画面は時計で描画し直さない）', () => {
  const cases = [
    ['手動', manualTrip(), 150, 'manual'],
    ['国内', manualTrip({ target_currency: 'USD', manual_rate: 0 }), 0, 'domestic'],
    ['rate_mode が NULL', manualTrip({ rate_mode: null }), 150, 'manual'],
    ['rate_mode が undefined', manualTrip({ rate_mode: undefined }), 150, 'manual'],
    ['rate_mode が AUTO（大文字）', manualTrip({ rate_mode: 'AUTO' }), 150, 'manual'],
    ['rate_mode が知らない値', manualTrip({ rate_mode: 'foo' }), 150, 'manual'],
  ];
  for (const [label, trip, rate, mode] of cases) {
    const m = mount({ trip, stale: false });
    equal(m.env.intervals.length, 0, `${label}: interval を作らない`);
    equal(m.resolved.rate, rate, label);
    equal(m.resolved.mode, mode, label);
    m.rt.unmount();
  }
  const none = mount({ trip: null, stale: false });
  equal(none.resolved, null);
  equal(none.env.intervals.length, 0);
});

test('② 自動の旅行だけ 60,000 ms の interval を1つ作る。動くと新しい now で resolved を作り直す（古さの境目を画面を開いたままで越える）', () => {
  const m = mount({ trip: autoTrip(), stale: false });
  equal(m.env.intervals.length, 1);
  equal(m.env.intervals[0].ms, 60_000);
  const first = m.resolved;
  deepEqual([first.mode, first.rate, first.staleness], ['auto', 152.5, 'fresh']);
  // 時計が進んでも、interval が動くまで再描画しない（同じ入力の再描画は同じ resolved）
  m.env.clock.now = T0 + 8 * DAY;
  equal(m.rt.render(), first, '同じ入力の再描画は同じ値');
  // interval が動く → 状態が変わる → 再描画で新しい now（8日後）の resolved
  m.env.fire();
  equal(m.rt.flush(), 1);
  notEqual(m.resolved, first);
  deepEqual([m.resolved.staleness, m.resolved.rate], ['needs_confirmation', 0], '7日超の値は確認なしでは使わない');
  equal(m.env.active().length, 1, 'interval は作り直さない');
  equal(m.env.intervals.length, 1);
  m.env.clock.now = T0 + 20 * DAY;
  m.env.fire();
  m.rt.flush();
  deepEqual([m.resolved.staleness, m.resolved.rate], ['unavailable', 0]);
  m.rt.unmount();
  equal(m.env.active().length, 0, 'unmount で interval を片づける');
});

test('② 旅行を切り替えた描画で、新しい旅行の resolved になる（前の旅行の値が残らない）', () => {
  const a = manualTrip({ id: 1, manual_rate: 150 });
  const b = manualTrip({ id: 2, base_currency: 'EUR', manual_rate: 160 });
  const m = mount({ trip: a, stale: false });
  deepEqual([m.resolved.basis.tripId, m.resolved.basis.local, m.resolved.rate], [1, 'USD', 150]);
  m.rt.render({ trip: b, stale: false });
  deepEqual([m.resolved.basis.tripId, m.resolved.basis.local, m.resolved.rate], [2, 'EUR', 160]);
  m.rt.render({ trip: a, stale: false });
  deepEqual([m.resolved.basis.tripId, m.resolved.rate], [1, 150]);
  // 手動→自動へ切り替えた描画でも新しい旅行の resolved
  m.rt.render({ trip: autoTrip(), stale: false });
  deepEqual([m.resolved.basis.tripId, m.resolved.mode, m.resolved.rate], [7, 'auto', 152.5]);
  // 旅行なし→旅行
  m.rt.render({ trip: null, stale: false });
  equal(m.resolved, null);
  m.rt.render({ trip: b, stale: false });
  equal(m.resolved.rate, 160);
});

test('② 同じ旅行（同じ id）で手動のレートを変えた描画で、新しいレートの resolved になる（画面と保存が古いレートのままにならない）', () => {
  const t1 = manualTrip({ id: 1, manual_rate: 150 });
  const m = mount({ trip: t1, stale: false });
  equal(m.resolved.rate, 150);
  const same = m.rt.render({ trip: t1, stale: false });
  equal(same, m.resolved, '同じ旅行の再描画は同じ値');
  m.rt.render({ trip: { ...t1, manual_rate: 151.5 }, stale: false });
  equal(m.resolved.rate, 151.5);
  m.rt.render({ trip: { ...t1, manual_rate: 151.5, target_currency: 'KRW' }, stale: false });
  equal(m.resolved.basis.home, 'KRW');
  // 自動の値の更新（旅行の行が変わる）でも作り直す
  const a1 = autoTrip();
  m.rt.render({ trip: a1, stale: false });
  equal(m.resolved.rate, 152.5);
  m.rt.render({ trip: { ...a1, auto_rate: 153.25 }, stale: false });
  equal(m.resolved.rate, 153.25);
});

test('② staleConfirmed が変わった描画で resolved を作り直す（7日超の値を確認したら使える。確認が消えたら使えない）', () => {
  {
    const trip = autoTrip();
    const m = mount({ trip, stale: false });
    m.env.clock.now = T0 + 9 * DAY;
    m.env.fire();
    m.rt.flush();
    deepEqual([m.resolved.staleness, m.resolved.rate], ['needs_confirmation', 0]);
    m.rt.render({ trip, stale: true });
    deepEqual([m.resolved.staleness, m.resolved.rate], ['needs_confirmation', 152.5]);
    m.rt.render({ trip, stale: false });
    equal(m.resolved.rate, 0);
    // 引数を省略した呼び出しは false
    const rt = makeRuntime();
    const env = makeEnv();
    env.clock.now = T0 + 9 * DAY;
    const hook = loadHook(rt, env);
    rt.setComponent((p) => hook.useResolvedTripRate(p.trip));
    rt.render({ trip });
    equal(rt.out.rate, 0);
  }
});

test('② 自動→手動の切り替えで interval を片づけ、手動→自動で作り直す。unmount でも片づける。手動の間は interval が増えない', () => {
  const m = mount({ trip: autoTrip(), stale: false });
  equal(m.env.active().length, 1);
  m.rt.render({ trip: manualTrip(), stale: false });
  equal(m.env.active().length, 0, '自動→手動で片づける');
  equal(m.resolved.mode, 'manual');
  m.rt.render({ trip: manualTrip({ manual_rate: 140 }), stale: false });
  equal(m.env.intervals.length, 1, '手動の間は interval を作らない');
  m.rt.render({ trip: autoTrip(), stale: false });
  equal(m.env.active().length, 1, '手動→自動で作る');
  equal(m.env.intervals.length, 2);
  equal(m.env.active()[0].ms, 60_000);
  // 自動の旅行から別の自動の旅行へ：auto は変わらないので interval を作り直さない
  m.rt.render({ trip: autoTrip({ id: 8 }), stale: false });
  equal(m.env.intervals.length, 2);
  equal(m.resolved.basis.tripId, 8);
  m.rt.render({ trip: null, stale: false });
  equal(m.env.active().length, 0, '旅行なしで片づける');
  m.rt.render({ trip: autoTrip(), stale: false });
  equal(m.env.active().length, 1);
  m.rt.unmount();
  equal(m.env.active().length, 0, 'unmount で片づける');
});

test('② useRateNow：自動の旅行が一覧にある間だけ 60,000 ms の interval。動くと新しい Date。片づける', () => {
  const rt = makeRuntime();
  const env = makeEnv();
  const hook = loadHook(rt, env);
  rt.setComponent((p) => hook.useRateNow(p.anyAuto));
  rt.render({ anyAuto: false });
  equal(env.intervals.length, 0);
  const d0 = rt.out;
  ok(d0 instanceof Date);
  equal(d0.getTime(), T0);
  equal(rt.render(), d0, '同じ入力の再描画は同じ Date');
  env.clock.now = T0 + 5000;
  equal(rt.render(), d0, '時計だけ進んでも描画で Date を作り直さない');
  rt.render({ anyAuto: true });
  equal(env.active().length, 1);
  equal(env.intervals[0].ms, 60_000);
  notEqual(rt.out, d0, 'anyAuto が変わると新しい Date');
  const d1 = rt.out;
  env.clock.now = T0 + 70_000;
  env.fire();
  rt.flush();
  notEqual(rt.out, d1);
  equal(rt.out.getTime(), T0 + 70_000);
  rt.render({ anyAuto: false });
  equal(env.active().length, 0);
  rt.render({ anyAuto: true });
  equal(env.active().length, 1);
  rt.unmount();
  equal(env.active().length, 0);
});

test('② 前面復帰（条件②）：自動の旅行は AppState の active で新しい now の resolved を作り直す。inactive・background では作り直さない', () => {
  const m = mount({ trip: autoTrip(), stale: false });
  equal(m.env.appState.active().length, 1);
  equal(m.env.appState.active()[0].type, 'change');
  const first = m.resolved;
  deepEqual([first.staleness, first.rate], ['fresh', 152.5]);
  // 背景にいる間に時計が 8 日進み、1分の interval は動いていない（iOS は背景で JS の timer を止める）
  m.env.clock.now = T0 + 8 * DAY;
  m.env.appState.send('inactive');
  m.env.appState.send('background');
  equal(m.rt.flush(), 0, 'inactive・background では作り直さない');
  equal(m.rt.render(), first, '古い now のまま（interval だけでは直らない）');
  // 前面へ戻った → 今の now で作り直す（7日超の値は確認なしでは使えない）
  m.env.appState.send('active');
  equal(m.rt.flush(), 1);
  notEqual(m.resolved, first);
  deepEqual([m.resolved.staleness, m.resolved.rate], ['needs_confirmation', 0], '7日を越えた値を確認なしで保存に使わない');
  // もう一度（20日後）
  m.env.clock.now = T0 + 20 * DAY;
  m.env.appState.send('active');
  m.rt.flush();
  deepEqual([m.resolved.staleness, m.resolved.rate], ['unavailable', 0]);
  equal(m.env.appState.active().length, 1, '購読を重ねない');
  m.rt.unmount();
  equal(m.env.appState.active().length, 0, 'unmount で購読を外す');
});

test('② 前面復帰：手動・国内・NULL・AUTO・旅行なしの画面は AppState を購読しない（今の利用者の画面は前面復帰で描画し直さない）', () => {
  for (const trip of [manualTrip(), manualTrip({ target_currency: 'USD', manual_rate: 0 }), manualTrip({ rate_mode: null }), manualTrip({ rate_mode: 'AUTO' }), null]) {
    const m = mount({ trip, stale: false });
    equal(m.env.appState.listeners.length, 0, '購読しない');
    const before = m.resolved;
    m.env.clock.now = T0 + 9 * DAY;
    m.env.appState.send('active');
    equal(m.rt.flush(), 0);
    equal(m.resolved, before, '前面復帰で作り直さない');
    m.rt.unmount();
  }
});

test('② 前面復帰：自動→手動で購読を外し、手動→自動で付け直す。別の自動の旅行へ変えても購読を増やさない', () => {
  const m = mount({ trip: autoTrip(), stale: false });
  equal(m.env.appState.active().length, 1);
  m.rt.render({ trip: manualTrip(), stale: false });
  equal(m.env.appState.active().length, 0, '自動→手動で外す');
  m.rt.render({ trip: autoTrip(), stale: false });
  equal(m.env.appState.active().length, 1, '手動→自動で付ける');
  equal(m.env.appState.listeners.length, 2);
  m.rt.render({ trip: autoTrip({ id: 8 }), stale: false });
  equal(m.env.appState.listeners.length, 2, '自動のままなら付け直さない');
  m.rt.render({ trip: null, stale: false });
  equal(m.env.appState.active().length, 0);
  m.rt.unmount();
});

test('② 前面復帰：AppState が無い・addEventListener が無い・購読が投げる環境でも hook は動く（interval だけで動く）', () => {
  for (const appState of [undefined, null, {}, { addEventListener: () => { throw new Error('boom'); } }, { addEventListener: () => undefined }]) {
    const rt = makeRuntime();
    const env = makeEnv();
    const hook = loadHook(rt, env, HOOK_SRC, appState);
    rt.setComponent((p) => hook.useResolvedTripRate(p.trip, p.stale));
    rt.render({ trip: autoTrip(), stale: false });
    equal(rt.out.rate, 152.5);
    equal(env.active().length, 1, 'interval は動く');
    env.clock.now = T0 + 8 * DAY;
    env.fire();
    rt.flush();
    equal(rt.out.staleness, 'needs_confirmation');
    rt.unmount(); // 後始末も投げない
    equal(env.active().length, 0);
  }
});

test('② useRateNow：一覧に自動の旅行がある間だけ AppState を購読し、active で新しい Date。外す', () => {
  const rt = makeRuntime();
  const env = makeEnv();
  const hook = loadHook(rt, env);
  rt.setComponent((p) => hook.useRateNow(p.anyAuto));
  rt.render({ anyAuto: false });
  equal(env.appState.listeners.length, 0, '自動の旅行が無ければ購読しない');
  rt.render({ anyAuto: true });
  equal(env.appState.active().length, 1);
  const d0 = rt.out;
  env.clock.now = T0 + 9 * DAY;
  env.appState.send('background');
  equal(rt.flush(), 0);
  env.appState.send('active');
  rt.flush();
  notEqual(rt.out, d0);
  equal(rt.out.getTime(), T0 + 9 * DAY);
  rt.render({ anyAuto: false });
  equal(env.appState.active().length, 0);
  rt.unmount();
});

test('② staleConfirmed は hook の中で store から読まない（引数で受け取る）：fx-store・zustand を import しない。引数が変われば作り直す', () => {
  const code = HOOK_SRC.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/.*$/gm, '');
  ok(!/fx-store|useFxStore|zustand|getState\s*\(/.test(code), 'store を読まない');
  ok(/staleConfirmed: boolean = false/.test(code), '引数（既定 false）');
  // 偽の require：fx-store を import していれば loadHook が「想定外のモジュール」で落ちる（既に②の全部が通っている）
});

/* ───────────── ③ 構造の固定 ───────────── */

const printer = ts.createPrinter({ removeComments: true, newLine: ts.NewLineKind.LineFeed });
const norm = (s) => s.replace(/\s+/g, ' ').trim();
function parse(src) {
  return ts.createSourceFile('hook.ts', src, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
}
function fn(sf, name) {
  const found = sf.statements.find((s) => ts.isFunctionDeclaration(s) && s.name?.text === name);
  ok(found, `${name} が見つからない`);
  return found;
}
const body = (sf, name) => norm(printer.printNode(ts.EmitHint.Unspecified, fn(sf, name).body, sf));
const importsOf = (sf) => sf.statements.filter(ts.isImportDeclaration).map((s) => norm(printer.printNode(ts.EmitHint.Unspecified, s, sf)));

test('③ 構造：hook の本文（コメント・空白を除く）と依存の配列を固定する。判断は純粋関数にあり、hook は結ぶだけ', () => {
  const sf = parse(HOOK_SRC);
  equal(
    body(sf, 'useResolvedTripRate'),
    norm(`{
      const auto = needsRateClock(trip);
      const [tick, setTick] = useState(0);
      useEffect(() => {
        if (!auto) return undefined;
        const id = setInterval(() => setTick((n) => n + 1), RATE_CLOCK_MS);
        const unsubscribe = subscribeForeground(AppState, () => setTick((n) => n + 1));
        return () => {
          clearInterval(id);
          unsubscribe();
        };
      }, [auto]);
      return useMemo(() => resolveForRender(trip, currentTime(), staleConfirmed), [trip, tick, staleConfirmed]);
    }`),
  );
  equal(
    body(sf, 'useRateNow'),
    norm(`{
      const [tick, setTick] = useState(0);
      useEffect(() => {
        if (!anyAuto) return undefined;
        const id = setInterval(() => setTick((n) => n + 1), RATE_CLOCK_MS);
        const unsubscribe = subscribeForeground(AppState, () => setTick((n) => n + 1));
        return () => {
          clearInterval(id);
          unsubscribe();
        };
      }, [anyAuto]);
      return useMemo(() => currentTime(), [tick, anyAuto]);
    }`),
  );
  equal(body(sf, 'currentTime'), norm('{ return new Date(); }'));
  // 依存の配列を取り出して、中身だけでも固定する
  const deps = [];
  const visit = (n) => {
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && ['useMemo', 'useEffect'].includes(n.expression.text)) {
      const arr = n.arguments[1];
      ok(arr && ts.isArrayLiteralExpression(arr), `${n.expression.text} の依存の配列が無い`);
      deps.push(`${n.expression.text}:${arr.elements.map((e) => e.getText(sf)).join(',')}`);
    }
    ts.forEachChild(n, visit);
  };
  visit(fn(sf, 'useResolvedTripRate'));
  deepEqual(deps, ['useEffect:auto', 'useMemo:trip,tick,staleConfirmed']);
  // import は react・純粋関数・型だけ。resolveTripRate をここで呼ばない（判断は core）。間隔の定数をここに持たない
  deepEqual(importsOf(sf), [
    "import { useEffect, useMemo, useState } from 'react';",
    "import { AppState } from 'react-native';",
    "import { RATE_CLOCK_MS, needsRateClock, resolveForRender, subscribeForeground } from '@/lib/fx/trip-rate-clock-core';",
    "import type { ResolvedTripRate, TripRateInput } from '@/lib/fx/trip-rate-core';",
  ]);
  const code = HOOK_SRC.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/.*$/gm, '');
  ok(!/\bresolveTripRate\b/.test(code));
  ok(!/\b(CLOCK_MS|60_?000)\b/.test(code.replace(/RATE_CLOCK_MS/g, '')));
  // 公開する関数は2つだけ
  deepEqual(sf.statements.filter((s) => ts.isFunctionDeclaration(s) && s.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)).map((s) => s.name.text), ['useResolvedTripRate', 'useRateNow']);
});

test('③ 構造：偽の実行系は依存の取り違えを検出できる（依存を書き換えた hook で ②の動きが変わることを確かめる＝試験の感度）', () => {
  const variants = [
    ['[trip, tick, staleConfirmed]', '[trip?.id, tick, staleConfirmed]'],
    ['[trip, tick, staleConfirmed]', '[tick, staleConfirmed]'],
  ];
  for (const [from, to] of variants) {
    ok(HOOK_SRC.includes(from));
    const mutated = HOOK_SRC.replace(from, to);
    const rt = makeRuntime();
    const env = makeEnv();
    const hook = loadHook(rt, env, mutated);
    rt.setComponent((p) => hook.useResolvedTripRate(p.trip, p.stale));
    const a = autoTrip();
    rt.render({ trip: a, stale: false });
    const results = [];
    rt.render({ trip: manualTrip({ id: a.id, manual_rate: 150 }), stale: false });
    results.push(rt.out.mode, rt.out.rate);
    rt.render({ trip: manualTrip({ id: a.id, manual_rate: 151 }), stale: false });
    results.push(rt.out.rate);
    rt.render({ trip: a, stale: true });
    results.push(rt.out.mode);
    // 本物の依存なら ['manual', 150, 151, 'auto']
    notEqual(JSON.stringify(results), JSON.stringify(['manual', 150, 151, 'auto']), `${to} を検出できない`);
  }
});

/* ───────────── ② 2つ以上の画面が同時に mount されている時（ホーム・換算・一覧・設定） ───────────── */

const SAVE = await import('../utils/save-values-core.ts');

/** 1つの hook のソース（モジュールは1つ）を、複数の「画面」（それぞれ別の実行系）が共有する。モジュールの共有の変数があれば、ここで効く */
function mountMany(specs) {
  const env = makeEnv();
  let cur = null;
  const host = {
    R: {
      useState: (...a) => cur.R.useState(...a),
      useEffect: (...a) => cur.R.useEffect(...a),
      useMemo: (...a) => cur.R.useMemo(...a),
    },
  };
  const hook = loadHook(host, env);
  const screens = specs.map((spec) => {
    const rt = makeRuntime();
    rt.setComponent((p) => {
      cur = rt;
      return spec.kind === 'now' ? hook.useRateNow(p.anyAuto) : hook.useResolvedTripRate(p.trip, p.stale);
    });
    rt.render(spec.props);
    return rt;
  });
  return { env, hook, screens, flushAll: () => screens.map((s) => s.flush()) };
}

test('② 2つ以上の画面が同時に mount：前面復帰で全部の now が進む。1つを unmount しても、残りの interval・購読は止まらない（共有の変数で壊れない）', () => {
  const m = mountMany([
    { kind: 'trip', props: { trip: autoTrip(), stale: false } }, // ホーム
    { kind: 'trip', props: { trip: autoTrip(), stale: false } }, // 換算
    { kind: 'now', props: { anyAuto: true } }, // 旅行の一覧
    { kind: 'trip', props: { trip: manualTrip(), stale: false } }, // 設定（手動の旅行を見ている）
  ]);
  const [home, conv, list, settings] = m.screens;
  equal(m.env.active().length, 3, '自動の画面ごとに interval が1つ（手動の画面は作らない）');
  equal(m.env.appState.active().length, 3, '購読も自動の画面ごとに1つ');
  const nowOfList = () => list.out.getTime();
  equal(nowOfList(), T0);
  const settingsFirst = settings.out;
  // 背景にいる間に 8 日進む（interval は動かない）→ 前面へ
  m.env.clock.now = T0 + 8 * DAY;
  m.env.appState.send('active');
  const renders = m.flushAll();
  deepEqual(renders, [1, 1, 1, 0], '自動の3画面だけ描画し直す。手動の画面は描画し直さない');
  deepEqual([home.out.staleness, conv.out.staleness], ['needs_confirmation', 'needs_confirmation']);
  equal(nowOfList(), T0 + 8 * DAY, '一覧の now も進む');
  equal(settings.out, settingsFirst, '手動の画面の resolved は変わらない');
  // ホームを unmount：その interval・購読だけが消え、残りは動く
  home.unmount();
  equal(m.env.active().length, 2, 'ホームの interval だけが消える');
  equal(m.env.appState.active().length, 2, 'ホームの購読だけが消える');
  m.env.clock.now = T0 + 8 * DAY + 60_000;
  m.env.fire();
  m.flushAll();
  equal(nowOfList(), T0 + 8 * DAY + 60_000, '残りの interval が動き続ける');
  m.env.clock.now = T0 + 20 * DAY;
  m.env.appState.send('active');
  m.flushAll();
  deepEqual([conv.out.staleness, nowOfList()], ['unavailable', T0 + 20 * DAY], '残りの画面は前面復帰でも更新される');
  // 換算も unmount：一覧だけが残る
  conv.unmount();
  equal(m.env.active().length, 1);
  equal(m.env.appState.active().length, 1);
  m.env.clock.now = T0 + 21 * DAY;
  m.env.appState.send('active');
  m.env.fire();
  m.flushAll();
  equal(nowOfList(), T0 + 21 * DAY);
  list.unmount();
  settings.unmount();
  equal(m.env.active().length + m.env.appState.active().length, 0, '全部片づく');
});

test('② 2つの画面のうち片方が自動→手動に変わっても、もう片方の interval・購読は残る（片づけは画面ごと）', () => {
  const m = mountMany([
    { kind: 'trip', props: { trip: autoTrip(), stale: false } },
    { kind: 'trip', props: { trip: autoTrip(), stale: false } },
  ]);
  const [a, b] = m.screens;
  a.render({ trip: manualTrip(), stale: false });
  equal(m.env.active().length, 1);
  equal(m.env.appState.active().length, 1);
  m.env.clock.now = T0 + 8 * DAY;
  m.env.appState.send('active');
  m.flushAll();
  equal(b.out.staleness, 'needs_confirmation');
  equal(a.out.mode, 'manual');
  a.unmount();
  b.unmount();
});

/* ───────────── ② 背景の間に時計が進んでも、保存の入口は古い resolved を使わない ───────────── */

test('② 背景の間は interval が発火しない → 8 日後に前面へ戻る → 最初の描画で needs_confirmation。保存の入口（ホーム・換算の保存の値）は null になる', () => {
  const m = mount({ trip: autoTrip(), stale: false });
  const saveNative = (resolved) => SAVE.nativeHomeSaveValuesResolved({ resolved, foreignAmount: 10, jpyAmount: 1525 });
  const saveConverter = (resolved) => SAVE.converterSaveValuesResolved({ resolved, tripCurrency: 'USD', amount: 10, result: 1525, effectiveRate: resolved.rate });
  const before = m.resolved;
  ok(saveNative(before) !== null && saveConverter(before) !== null, '背景に入る前は保存できる（fresh）');
  // 背景：interval は発火しない（iOS は背景で JS の timer を止める）。8 日経つ
  m.env.clock.now = T0 + 8 * DAY;
  equal(m.env.active().length, 1);
  equal(m.rt.render(), before, '背景の間は古い resolved のまま（これを使うと確認なしで保存できてしまう窓）');
  ok(saveNative(m.rt.out) !== null, '窓：前面復帰の通知が来るまでは、古い resolved は保存できる値のまま');
  // 前面へ戻る：AppState の通知で、最初の再描画が今の now になる（interval の次の発火を待たない）
  m.env.appState.send('active');
  equal(m.rt.flush(), 1, '最初の再描画');
  equal(m.resolved.staleness, 'needs_confirmation');
  equal(saveNative(m.resolved), null, 'ホームの保存の入口：確認なしの 7日超は保存しない');
  equal(saveConverter(m.resolved), null, '換算の保存の入口も同じ');
  // 確認した後（staleConfirmed）は、今の now の resolved で保存できる
  m.rt.render({ trip: autoTrip(), stale: true });
  deepEqual([m.resolved.staleness, m.resolved.rate], ['needs_confirmation', 152.5]);
  ok(saveNative(m.resolved) !== null, '確認した後は、今の now の resolved で保存できる');
  m.rt.unmount();
});
