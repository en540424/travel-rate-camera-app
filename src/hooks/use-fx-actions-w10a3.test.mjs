/**
 * W-10a3 小-21：`useFxActions` の依存配列を、**依存の変わり方を記録する偽の react** で確かめる。
 *
 * W-10a2 の偽の react は `useMemo(fn) = fn()`（毎回作り直す）なので、依存配列を間違える変異
 * （H02：プランを依存から外す・H03：依存を空にする・H04：`now` を 1970 年にする・H05：値の検査を外す）が、どの試験にも見つからなかった。
 * ここでは偽の `useMemo(fn, deps)` が、前回の依存と 1 つでも違う（`Object.is`）時だけ作り直し、作り直した回数を数える。
 * 見る線：
 *  - 依存が同じなら作り直さない（同じ物を返す）・プランが変われば作り直す（H02・H03）・`deps`（置き場）が変わっても・`confirmTripAutoRate` が変わっても作り直す
 *  - 作り直した後の操作が、新しいプランで決まる（無料版 → Pro+ で、確認の「使う」が書ける）
 *  - 同意の日時は端末の今（`deps.now`。H04）・値の検査は `deps.trips.parseValue`（H05）
 */
import { deepEqual, equal, notEqual, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { ACC, CUR, NOW, ST, SVC, autoVal, fakeFetch, manualTrip, memoryKv, newV8, settingsJson, tripRow } from '../lib/fx/fx-w09-kit.test.mjs';

const ts = (await import('typescript')).default;
const FXSTORE = await import('../stores/fx-store.ts');

const RANK = { free: 0, pro: 1, pro_plus: 2 };

async function loadTs(rel, fakes) {
  const url = new URL(rel, import.meta.url);
  const src = readFileSync(url, 'utf8');
  const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: false } }).outputText;
  const specs = [...js.matchAll(/require\("([^"]+)"\)/g)].map((m) => m[1]);
  const mods = {};
  for (const sp of specs) {
    if (sp in fakes) mods[sp] = fakes[sp];
    else if (sp.startsWith('@/')) mods[sp] = await import(new URL(`../${sp.slice(2)}.ts`, import.meta.url));
    else throw new Error(`想定外のモジュール: ${sp}`);
  }
  const mod = { exports: {} };
  new Function('module', 'exports', 'require', js)(mod, mod.exports, (name) => {
    if (!(name in mods)) throw new Error(`想定外の require: ${name}`);
    return mods[name];
  });
  return mod.exports;
}

/** 依存配列を記録する偽の react。`useMemo` は呼び出しの順（この hook は 1 つだけ）に前回の依存と結果を持つ */
function recordingReact() {
  const slots = [];
  const rec = { renders: 0, builds: 0, depsSeen: [], slotIndex: 0 };
  const react = {
    useMemo(fn, deps) {
      const i = rec.slotIndex++;
      rec.depsSeen.push(deps);
      const prev = slots[i];
      if (deps !== undefined && prev !== undefined && prev.deps.length === deps.length && prev.deps.every((d, k) => Object.is(d, deps[k]))) return prev.value;
      rec.builds += 1;
      const value = fn();
      slots[i] = { deps: deps ?? [], value };
      return value;
    },
    useCallback: (fn) => fn,
  };
  rec.beginRender = () => { rec.slotIndex = 0; rec.renders += 1; };
  return { react, rec };
}

function mkDeps({ db, kv, parseValue }) {
  const deps = SVC.createFxServiceDeps({
    storage: ST.createFxStorage(kv.io, { isKnownCurrency: CUR.isCurrencyCode, now: () => NOW }),
    trips: ACC.createDbFxTripAccess(db),
    now: () => NOW,
    fetch: fakeFetch(() => { throw new Error('通信しない'); }),
  });
  if (parseValue) deps.trips = { ...deps.trips, parseValue };
  return deps;
}

/** hook を読み込み、「レンダー」を 1 回ずつ呼べる形にする。`ctx`（プラン・deps・confirmTripAutoRate）は呼び出しの前に差し替える */
async function harness(ctx) {
  const { react, rec } = recordingReact();
  const mod = await loadTs('./use-fx-actions.ts', {
    react,
    '@/hooks/use-fx-deps': { useFxDeps: () => ctx.deps },
    '@/hooks/use-purchases': { useHasTier: (required) => RANK[ctx.tier] >= RANK[required] },
    '@/hooks/use-trips': { useTrips: () => ({ confirmTripAutoRate: ctx.confirmTripAutoRate }) },
  });
  return { render: () => { rec.beginRender(); return mod.useFxActions(); }, rec };
}

const VALUE = autoVal('USD', 'JPY', 5000);
const pendingConfirm = (tripId, value = VALUE) => ({ kind: 'confirm', tripId, value, previousRate: null, reason: 'implausible', guideRate: 150 });
async function valueless(db) {
  const id = await manualTrip(db, 'USD', 'JPY', 150, true);
  await db.runAsync("UPDATE trips SET rate_mode = 'auto', manual_rate = 0 WHERE id = ?", id);
  return id;
}

test('H01 依存が同じなら作り直さない（同じ物を返す）。偽の react は依存を記録している（配列は 3 つ：置き場・プラン・confirmTripAutoRate）', async () => {
  const db = await newV8();
  const ctx = { deps: mkDeps({ db, kv: memoryKv({ fx_settings_v1: settingsJson() }) }), tier: 'pro_plus', confirmTripAutoRate: async () => true };
  const h = await harness(ctx);
  const a = h.render();
  const b = h.render();
  equal(a, b, '依存が同じなら同じ物');
  equal(h.rec.builds, 1);
  equal(h.rec.depsSeen[0].length, 3);
  ok(h.rec.depsSeen[0].includes(ctx.deps), '置き場（deps）');
  ok(h.rec.depsSeen[0].includes('pro_plus'), 'プラン');
  ok(h.rec.depsSeen[0].includes(ctx.confirmTripAutoRate), 'confirmTripAutoRate');
});

test('H02・H03 プランが変われば作り直し、新しいプランで決まる：無料版では確認の「使う」は書けず（not_allowed）、Pro+ になれば同じ hook から書ける', async () => {
  const db = await newV8();
  const id = await valueless(db);
  const ctx = { deps: mkDeps({ db, kv: memoryKv({ fx_settings_v1: settingsJson() }) }), tier: 'free', confirmTripAutoRate: (tid, v, now) => ACC_confirm(db, tid, v, now) };
  const h = await harness(ctx);
  const free = h.render();
  FXSTORE.useFxStore.setState({ pendingSurge: pendingConfirm(id) });
  deepEqual(await free.decideConfirm('use'), { ok: false, reason: 'not_allowed' });
  equal((await tripRow(db, id)).auto_rate, null);
  // プランが上がる：作り直し
  ctx.tier = 'pro_plus';
  const plus = h.render();
  notEqual(plus, free, '作り直した');
  equal(h.rec.builds, 2);
  FXSTORE.useFxStore.setState({ pendingSurge: pendingConfirm(id) });
  deepEqual(await plus.decideConfirm('use'), { ok: true, applied: true });
  equal((await tripRow(db, id)).auto_rate, 5000);
  // 下がる：また作り直し、また止まる
  ctx.tier = 'pro';
  const pro = h.render();
  notEqual(pro, plus);
  deepEqual(await pro.setPeriodicUpdate(true), { ok: false, reason: 'not_allowed' }, 'Pro は定期更新を切り替えられない');
  equal(h.rec.builds, 3);
});

test('置き場（deps）が変われば作り直す（新しい置き場へ書く）。confirmTripAutoRate が変われば作り直す（新しい関数が呼ばれる）', async () => {
  const db = await newV8();
  const id = await valueless(db);
  const kvA = memoryKv({ fx_settings_v1: settingsJson() });
  const kvB = memoryKv({ fx_settings_v1: settingsJson({ periodicUpdate: true }) });
  const ctx = { deps: mkDeps({ db, kv: kvA }), tier: 'pro_plus', confirmTripAutoRate: async () => true };
  const h = await harness(ctx);
  const first = h.render();
  deepEqual(await first.setPeriodicUpdate(false), { ok: true });
  equal(JSON.parse(kvA.data.get('fx_settings_v1')).periodicUpdate, false);
  ctx.deps = mkDeps({ db, kv: kvB });
  const second = h.render();
  notEqual(second, first);
  deepEqual(await second.setPeriodicUpdate(false), { ok: true });
  equal(JSON.parse(kvB.data.get('fx_settings_v1')).periodicUpdate, false, '新しい置き場へ書く');
  equal(JSON.parse(kvA.data.get('fx_settings_v1')).periodicUpdate, false, '古い置き場は動かさない（既に false）');
  // confirmTripAutoRate
  const calls = [];
  ctx.confirmTripAutoRate = async (...a) => { calls.push('new'); return ACC_confirm(db, ...a); };
  const third = h.render();
  notEqual(third, second);
  FXSTORE.useFxStore.setState({ pendingSurge: pendingConfirm(id) });
  deepEqual(await third.decideConfirm('use'), { ok: true, applied: true });
  deepEqual(calls, ['new']);
});

test('H04 同意の日時は端末の今（deps.now）：hook 経由で書いた acceptedAt が NOW。1970 年にならない', async () => {
  const db = await newV8();
  const kv = memoryKv({});
  const ctx = { deps: mkDeps({ db, kv }), tier: 'pro_plus', confirmTripAutoRate: async () => true };
  const h = await harness(ctx);
  deepEqual(await h.render().saveConsent({ periodicUpdate: true }), { ok: true });
  const saved = JSON.parse(kv.data.get('fx_settings_v1'));
  equal(saved.consent.acceptedAt, NOW.toISOString());
  equal(saved.periodicUpdate, true, '選択も一緒に書かれている（小-14）');
  // 端末の今が変われば、作り直した後の日時も変わる（now は deps の一部）
  const later = new Date(NOW.getTime() + 3600_000);
  const kv2 = memoryKv({});
  ctx.deps = { ...mkDeps({ db, kv: kv2 }), now: () => later };
  deepEqual(await h.render().saveConsent(), { ok: true });
  equal(JSON.parse(kv2.data.get('fx_settings_v1')).consent.acceptedAt, later.toISOString());
});

test('H05 値の検査は deps.trips.parseValue：読めない値の確認は書かない（invalid_value）。読める値は書く', async () => {
  const db = await newV8();
  const id = await valueless(db);
  const calls = [];
  const kv = memoryKv({ fx_settings_v1: settingsJson() });
  const ctx = { deps: mkDeps({ db, kv, parseValue: () => null }), tier: 'pro_plus', confirmTripAutoRate: async (...a) => { calls.push(a); return true; } };
  const h = await harness(ctx);
  FXSTORE.useFxStore.setState({ pendingSurge: pendingConfirm(id) });
  deepEqual(await h.render().decideConfirm('use'), { ok: false, reason: 'invalid_value' });
  equal(calls.length, 0, '書く入口を呼ばない');
  // 本物の parseValue なら書く
  ctx.deps = mkDeps({ db, kv });
  FXSTORE.useFxStore.setState({ pendingSurge: pendingConfirm(id) });
  deepEqual(await h.render().decideConfirm('use'), { ok: true, applied: true });
  equal(calls.length, 1);
});

test('available（Web の本番）：deps.available が偽なら、hook 経由でも確認の「使う」は書かない（not_allowed）', async () => {
  const db = await newV8();
  const id = await valueless(db);
  const kv = memoryKv({ fx_settings_v1: settingsJson() });
  const calls = [];
  const ctx = { deps: { ...mkDeps({ db, kv }), available: () => false }, tier: 'pro_plus', confirmTripAutoRate: async (...a) => { calls.push(a); return true; } };
  const h = await harness(ctx);
  FXSTORE.useFxStore.setState({ pendingSurge: pendingConfirm(id) });
  deepEqual(await h.render().decideConfirm('use'), { ok: false, reason: 'not_allowed' });
  equal(calls.length, 0);
});

async function ACC_confirm(db, tid, v, now) {
  const { confirmTripAutoRate } = await import('../db/queries/trip-auto-rate.ts');
  return confirmTripAutoRate(db, tid, v, now);
}
