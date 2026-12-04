/**
 * W-10a2 小-12（F01・F02・F04・E03）：hook の結線を、**本物のソースの構文木から**動かして確かめる。
 *
 * `use-fx-actions.ts`・`use-fx.ts` の本物のソースを TypeScript から CommonJS にし、偽の react（`useMemo`・`useCallback`）・偽の `use-fx-deps`
 * （偽の kv・本物の node:sqlite の DB）・偽の `use-purchases`（プラン）・偽の `use-trips`（`confirmTripAutoRate`）と結んで動かす。
 * `fx-actions-core`・`fx-store`・`fx-service` ほかは本物。ここで見るのは「hook がどの値を核へ渡すか」：
 *  - プラン（F01：実効のプランをそのまま渡す。無料版・Pro の操作は核の門で止まる）
 *  - 環境（F02：`deps.available` を渡す。Web の本番＝偽は止まる。省略は使える）
 *  - 確認待ちを消す先（F04：本物の `fx-store` の `clearPendingSurge`）
 *  - 書く直前の読み直し（`deps.trips.getTrip`）・「新しい値を使う」は `use-trips` の `confirmTripAutoRate`
 *  - `useFx().refresh('stored')` のプラン（E03：実効のプランを `runFxStored` へ渡す。無料版は通信しない反映もしない）
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { ACC, A, CUR, NOW, ST, SVC, autoTrip, autoVal, fakeFetch, manualTrip, memoryKv, newV8, settingsJson, tripRow, iso, HOUR } from '../lib/fx/fx-w09-kit.test.mjs';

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

const react = { useMemo: (fn) => fn(), useCallback: (fn) => fn };

function depsOf({ db, kv, available, trips }) {
  const deps = SVC.createFxServiceDeps({
    storage: ST.createFxStorage(kv.io, { isKnownCurrency: CUR.isCurrencyCode, now: () => NOW }),
    trips: trips ?? ACC.createDbFxTripAccess(db),
    now: () => NOW,
    fetch: fakeFetch(() => { throw new Error('通信しない'); }),
  });
  return available === 'omit' ? deps : { ...deps, available };
}

async function loadActionsHook({ deps, tier, confirmTripAutoRate }) {
  const mod = await loadTs('./use-fx-actions.ts', {
    react,
    '@/hooks/use-fx-deps': { useFxDeps: () => deps },
    '@/hooks/use-purchases': { useHasTier: (required) => RANK[tier] >= RANK[required] },
    '@/hooks/use-trips': { useTrips: () => ({ confirmTripAutoRate }) },
  });
  return mod.useFxActions();
}

const VALUE = autoVal('USD', 'JPY', 5000);
const confirmFor = (tripId) => ({ kind: 'confirm', tripId, value: VALUE, previousRate: null, reason: 'implausible', guideRate: 150 });
const setPending = (p) => FXSTORE.useFxStore.setState({ pendingSurge: p });

async function valueless(db) {
  const id = await manualTrip(db, 'USD', 'JPY', 150, true);
  await db.runAsync("UPDATE trips SET rate_mode = 'auto', manual_rate = 0 WHERE id = ?", id);
  return id;
}

test('F01 プラン：無料版の hook は、確認の「使う」を書かない（not_allowed）。Pro は定期更新を切り替えられない。Pro+ は両方できる', async () => {
  const db = await newV8();
  const id = await valueless(db);
  for (const [tier, useOk, periodicOk] of [['free', false, false], ['pro', true, false], ['pro_plus', true, true]]) {
    const kv = memoryKv({ fx_settings_v1: settingsJson() });
    const calls = [];
    const actions = await loadActionsHook({ deps: depsOf({ db, kv, available: () => true }), tier, confirmTripAutoRate: async (...a) => { calls.push(a); return A.confirmTripAutoRate(db, ...a); } });
    setPending(confirmFor(id));
    const r = await actions.decideConfirm('use');
    if (useOk) deepEqual(r, { ok: true, applied: true }, tier);
    else deepEqual(r, { ok: false, reason: 'not_allowed' }, tier);
    equal(calls.length, useOk ? 1 : 0, `${tier}: 書き込みの呼び出し`);
    await db.runAsync('UPDATE trips SET auto_rate = NULL, auto_rate_local = NULL, auto_rate_home = NULL, auto_rate_date = NULL, auto_rate_provider = NULL, auto_rate_fetched_at = NULL WHERE id = ?', id);
    const p = await actions.setPeriodicUpdate(true);
    if (periodicOk) deepEqual(p, { ok: true }, tier);
    else deepEqual(p, { ok: false, reason: 'not_allowed' }, tier);
  }
});

test('F02 環境：deps.available が偽（Web の本番）なら、確認の「使う」は書かない（not_allowed）。真・省略なら書く', async () => {
  const db = await newV8();
  const id = await valueless(db);
  for (const [label, available, writes] of [['Web の本番', () => false, false], ['使える', () => true, true], ['省略（使える）', 'omit', true]]) {
    const kv = memoryKv({ fx_settings_v1: settingsJson() });
    const calls = [];
    const actions = await loadActionsHook({ deps: depsOf({ db, kv, available }), tier: 'pro_plus', confirmTripAutoRate: async (...a) => { calls.push(a); return A.confirmTripAutoRate(db, ...a); } });
    setPending(confirmFor(id));
    const r = await actions.decideConfirm('use');
    if (writes) deepEqual(r, { ok: true, applied: true }, label);
    else deepEqual(r, { ok: false, reason: 'not_allowed' }, label);
    equal(calls.length, writes ? 1 : 0, label);
    await db.runAsync('UPDATE trips SET auto_rate = NULL, auto_rate_local = NULL, auto_rate_home = NULL, auto_rate_date = NULL, auto_rate_provider = NULL, auto_rate_fetched_at = NULL WHERE id = ?', id);
  }
});

test('F04 確認待ち：どの決めでも、本物の fx-store の確認待ちが消える（use・keep・manual・門で止まった時も）', async () => {
  const db = await newV8();
  const id = await valueless(db);
  for (const [decision, tier] of [['use', 'pro_plus'], ['keep', 'pro_plus'], ['manual', 'pro_plus'], ['use', 'free']]) {
    const kv = memoryKv({ fx_settings_v1: settingsJson() });
    const actions = await loadActionsHook({ deps: depsOf({ db, kv, available: () => true }), tier, confirmTripAutoRate: async (...a) => A.confirmTripAutoRate(db, ...a) });
    setPending(confirmFor(id));
    ok(FXSTORE.useFxStore.getState().pendingSurge !== null);
    await actions.decideConfirm(decision);
    equal(FXSTORE.useFxStore.getState().pendingSurge, null, `${decision}/${tier}: 確認待ちが消えている`);
    await db.runAsync('UPDATE trips SET auto_rate = NULL, auto_rate_local = NULL, auto_rate_home = NULL, auto_rate_date = NULL, auto_rate_provider = NULL, auto_rate_fetched_at = NULL WHERE id = ?', id);
  }
});

test('新中-E の結線：hook は書く直前の読み直しに deps.trips.getTrip を渡す。アーカイブ済みの旅行は hook 経由でも書かない', async () => {
  const db = await newV8();
  const id = await valueless(db);
  await db.runAsync("UPDATE trips SET archived_at = datetime('now'), is_active = 0 WHERE id = ?", id);
  const reads = [];
  const access = ACC.createDbFxTripAccess(db);
  const trips = { ...access, getTrip: async (tid) => { reads.push(tid); return access.getTrip(tid); } };
  const kv = memoryKv({ fx_settings_v1: settingsJson() });
  const calls = [];
  const actions = await loadActionsHook({ deps: depsOf({ db, kv, available: () => true, trips }), tier: 'pro_plus', confirmTripAutoRate: async (...a) => { calls.push(a); return A.confirmTripAutoRate(db, ...a); } });
  setPending(confirmFor(id));
  deepEqual(await actions.decideConfirm('use'), { ok: false, reason: 'changed' });
  deepEqual(reads, [id]);
  equal(calls.length, 0);
  equal((await tripRow(db, id)).auto_rate, null);
});

test('「新しい値を使う」は use-trips の confirmTripAutoRate で書く（hook が渡した関数が呼ばれる）', async () => {
  const db = await newV8();
  const id = await valueless(db);
  const kv = memoryKv({ fx_settings_v1: settingsJson() });
  const calls = [];
  const actions = await loadActionsHook({ deps: depsOf({ db, kv, available: () => true }), tier: 'pro_plus', confirmTripAutoRate: async (tid, v) => { calls.push([tid, v.rate]); return true; } });
  setPending(confirmFor(id));
  deepEqual(await actions.decideConfirm('use'), { ok: true, applied: true });
  deepEqual(calls, [[id, 5000]]);
});

test('E03 useFx().refresh("stored")：実効のプランを渡す。無料版は通信しない反映もしない（旅行は変わらない）。Pro・Pro+ は反映する', async () => {
  const db = await newV8();
  const id = await autoTrip(db, 'USD', 'JPY', autoVal('USD', 'JPY', 150, { fetchedAt: iso(NOW.getTime() - 3 * 24 * HOUR), date: '2026-11-30' }));
  const snapshot = JSON.stringify({ schema: 1, base: 'USD', provider: 'frankfurter', via: 'relay', fetchedAt: iso(NOW.getTime() - 5 * 60_000), receivedAt: iso(NOW.getTime() - 5 * 60_000), rates: { USD: { rate: 1, date: '2026-12-03' }, JPY: { rate: 152, date: '2026-12-03' } }, suspect: [] });
  for (const [tier, reflects] of [['free', false], ['pro', true], ['pro_plus', true]]) {
    await db.runAsync("UPDATE trips SET auto_rate = 150, auto_rate_fetched_at = ?, auto_rate_date = '2026-11-30' WHERE id = ?", iso(NOW.getTime() - 3 * 24 * HOUR), id);
    const kv = memoryKv({ fx_settings_v1: settingsJson(), fx_snapshot_v1: snapshot });
    const deps = depsOf({ db, kv, available: () => true });
    const mod = await loadTs('./use-fx.ts', {
      react,
      '@/hooks/use-fx-deps': { useFxDeps: () => deps },
      '@/hooks/use-purchases': { useHasTier: (required) => RANK[tier] >= RANK[required] },
    });
    const fx = mod.useFx();
    equal(fx.tier, tier);
    const result = await fx.refresh('stored');
    equal(result.status, 'skipped', tier);
    if (reflects) {
      equal(result.stored?.tripUpdate.kind, 'applied', tier);
      equal((await tripRow(db, id)).auto_rate, 152, tier);
    } else {
      equal(result.reason, 'tier', tier);
      equal((await tripRow(db, id)).auto_rate, 150, `${tier}: 旅行は変わらない`);
    }
    equal(kv.sets, 0, `${tier}: kv は動かない`);
  }
});
