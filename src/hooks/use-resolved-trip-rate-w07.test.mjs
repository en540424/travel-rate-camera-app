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
  const env = {
    clock,
    intervals,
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
function loadHook(rt, env, src = HOOK_SRC) {
  const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const fakeReact = { useState: rt.R.useState, useEffect: rt.R.useEffect, useMemo: rt.R.useMemo };
  const mod = { exports: {} };
  const req = (name) => {
    if (name === 'react') return fakeReact;
    if (name === '@/lib/fx/trip-rate-clock-core') return CORE;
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
        return () => clearInterval(id);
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
        return () => clearInterval(id);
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
    "import { RATE_CLOCK_MS, needsRateClock, resolveForRender } from '@/lib/fx/trip-rate-clock-core';",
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
