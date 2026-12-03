/**
 * W-09：hooks（`use-fx.ts`・`use-fx-auto-refresh.ts`）と `fx-store` を、**本物のソース**で動かす。設計書 §4-3・§4-9・§4-11・合格の線 1・5・条件①・⑤。
 *
 * 本物の `use-fx.ts`・`use-fx-auto-refresh.ts` を TypeScript から CommonJS にして、偽の react（useEffect・useMemo・useCallback の最小の実行系）・
 * 偽の react-native（`Platform`・`AppState`）・偽の `use-fx-deps`（偽の kv・本物の node:sqlite の DB・偽の `fetch`）・偽の `use-purchases`（プラン）と結んで動かす。
 * それ以外（`fx-service`・`fx-apply-core`・`fx-store`・`trip-store`・`trip-write-flow` ほか）は本物。
 *
 * 1. **今の利用者に何も起きない（本番の Build の状態）**：同意なし・設定なし・kv に何も無い・DB は版 7（守りが閉じている）・無料版／Pro／Pro+ の全部で、
 *    起動・前面復帰（何度でも）・プランの変更・1分の時計の後に、`fetch` 0 回・DB への書き込み 0 回・kv への書き込み 0 回。`AppState` が無い・購読が投げる・
 *    kv の読みが投げる環境でも、起動を止める例外を出さない。無料版は kv も DB も読まない
 * 2. 同意あり・Pro+・自動の旅行：起動で取得 → 旅行へ書く → store の使用中の旅行が新しい値になる。前面復帰・プランの変更でも契機が動く
 * 3. 書き込みの途中で別の旅行へ切り替えられても、古い旅行を store へ戻さない
 * 4. 条件⑤：旅行への書き込みの失敗が store（`tripUpdateFailure`）に残り、アプリを落とさない
 * 5. `fx-store`：結果の写し（skipped では変えない）・`staleConfirmed`（旅行ごと・取得日時つき）・急変の確認待ち
 */
import { deepEqual, equal, notEqual, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import {
  ACC, CUR, NOW, RELAY_URL, SRC, SVC, ST, autoTrip, autoVal, countWrites, fakeFetch, iso, jsonRes, manualTrip, memoryKv, newV7, newV8, readyKv, relayBody, tripRow, HOUR,
} from '../lib/fx/fx-w09-kit.test.mjs';

const ts = (await import('typescript')).default;
const FXSTORE = await import('../stores/fx-store.ts');
const TRIPSTORE = await import('../stores/trip-store.ts');
const SETTINGS = await import('../stores/settings-store.ts');
const APPLY = await import('../lib/fx/fx-apply-core.ts');

/* ───────────── 偽の実行系 ───────────── */

function makeRuntime() {
  const slots = [];
  let idx = 0;
  let pending = [];
  let component = null;
  let lastProps;
  const changed = (a, b) => !a || !b || a.length !== b.length || a.some((x, i) => !Object.is(x, b[i]));
  const R = {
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
      if (!slots[i] || changed(slots[i].deps, deps)) slots[i] = { deps, v: fn() };
      return slots[i].v;
    },
    useCallback(fn, deps) {
      return R.useMemo(() => fn, deps);
    },
  };
  return {
    R,
    set(c) { component = c; },
    render(props = lastProps) {
      lastProps = props;
      idx = 0;
      component(props);
      const run = pending;
      pending = [];
      for (const f of run) f();
    },
    unmount() { for (const s of slots) if (s?.effect) s.cleanup?.(); },
  };
}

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

function fakeAppState() {
  const listeners = [];
  return {
    listeners,
    addEventListener: (type, fn) => {
      const e = { type, fn, removed: false };
      listeners.push(e);
      return { remove: () => { e.removed = true; } };
    },
    active: () => listeners.filter((x) => !x.removed),
    send(state) { for (const x of listeners.filter((y) => !y.removed)) x.fn(state); },
  };
}

const RANK = { free: 0, pro: 1, pro_plus: 2 };
const settle = async (n = 6) => { for (let i = 0; i < n; i += 1) await new Promise((r) => setImmediate(r)); };

/**
 * 本物の hooks を載せたアプリの起動の代役。`deps`（サービスの依存）・プランの変数・AppState を渡して `FxAutoRefresh` を置く
 */
async function boot({ deps: rawDeps, tier = 'free', appState = fakeAppState(), os = 'ios', dev = false }) {
  globalThis.__DEV__ = dev;
  // 端末の種類の判定は `use-fx-deps*` が `available` として渡す（本物の `use-fx-deps*` は fx-deps-w09 の試験）。ここでは同じ関数を os・dev で作る
  const deps = { ...rawDeps, available: rawDeps.available ?? (() => APPLY.fxAvailableOnPlatform(os, dev)) };
  const rt = makeRuntime();
  const cur = { tier };
  const useFx = await loadTs('./use-fx.ts', {
    react: { useCallback: rt.R.useCallback },
    'react-native': { Platform: { OS: os } },
    '@/hooks/use-fx-deps': { useFxDeps: () => deps },
    '@/hooks/use-purchases': { useHasTier: (required) => RANK[cur.tier] >= RANK[required] },
  });
  const auto = await loadTs('./use-fx-auto-refresh.ts', {
    react: { useEffect: rt.R.useEffect },
    'react-native': { AppState: appState },
    '@/hooks/use-fx': useFx,
  });
  rt.set(() => auto.FxAutoRefresh());
  rt.render({});
  return {
    rt, cur, appState, useFx, auto,
    setTier(t) { cur.tier = t; rt.render({}); },
    foreground: () => appState?.send?.('active'),
  };
}

const prodDeps = (kv, db, fetch) =>
  // 本番の Build と同じ作り方：出所は config の FX_SOURCE（中継）・中継の URL は空（FX_RELAY_URL）。fetch だけ偽
  SVC.createFxServiceDeps({ storage: ST.createFxStorage(kv.io, { isKnownCurrency: CUR.isCurrencyCode }), trips: ACC.createDbFxTripAccess(db), fetch });

/* ───────────── 1. 今の利用者に何も起きない ───────────── */

test('1. 本番の Build の状態（同意なし・設定なし・kv に何も無い・DB は版 7・全プラン）：起動・前面復帰・プランの変更で fetch 0・DB への書き込み 0・kv への書き込み 0。無料版は kv も DB も読まない', async () => {
  for (const tier of ['free', 'pro', 'pro_plus']) {
    for (const kvKind of ['empty', 'corrupt', 'consent-null', 'unreadable']) {
      for (const tripKind of ['manual', 'none']) {
        const db = await newV7();
        if (tripKind === 'manual') await manualTrip(db, 'USD', 'JPY', 150);
        const log = countWrites(db);
        const kv = memoryKv(
          kvKind === 'corrupt' ? { fx_settings_v1: '{{{', fx_state_v1: 'x', fx_snapshot_v1: '[]' }
            : kvKind === 'consent-null' ? { fx_settings_v1: JSON.stringify({ consent: null, periodicUpdate: true }) } : {},
        );
        if (kvKind === 'unreadable') kv.failGet = true;
        const f = fakeFetch();
        const deps = prodDeps(kv, db, f);
        const app = await boot({ deps, tier });
        await settle();
        for (let i = 0; i < 3; i += 1) { app.foreground(); await settle(); }
        for (const t of ['free', 'pro_plus', 'pro', 'free']) { app.setTier(t); await settle(); app.foreground(); await settle(); }
        const label = `${tier}/${kvKind}/${tripKind}`;
        equal(f.calls.length, 0, `${label}: fetch は0回`);
        equal(log.writes.length, 0, `${label}: DB への書き込みは0回`);
        equal(kv.sets, 0, `${label}: kv への書き込みは0回`);
        deepEqual(FXSTORE.useFxStore.getState().snapshot, null, `${label}: store も変わらない`);
        equal(FXSTORE.useFxStore.getState().fetching, false);
        app.rt.unmount();
      }
    }
  }
});

test('1. 無料版の起動・前面復帰は、kv も DB も読まない（読みも0回）。Pro・Pro+ で同意が無い時は kv の読みは設定の1回だけで、DB は読まない', async () => {
  const db = await newV7();
  await manualTrip(db, 'USD', 'JPY', 150);
  const log = countWrites(db);
  const kv = memoryKv();
  const free = await boot({ deps: prodDeps(kv, db, fakeFetch()), tier: 'free' });
  await settle();
  free.foreground();
  await settle();
  equal(kv.gets, 0, '無料版は kv を読まない');
  equal(log.reads, 0, '無料版は DB を読まない');
  free.rt.unmount();
  for (const tier of ['pro', 'pro_plus']) {
    const kv2 = memoryKv();
    const db2 = await newV7();
    const log2 = countWrites(db2);
    const app = await boot({ deps: prodDeps(kv2, db2, fakeFetch()), tier });
    await settle();
    app.foreground();
    await settle();
    equal(kv2.gets, 2, `${tier}: 設定の読み（起動と前面復帰で各1回）だけ`);
    equal(log2.reads, 0, `${tier}: DB は読まない`);
    app.rt.unmount();
  }
});

test('1. 起動を止める例外を出さない：kv の読みが投げる・AppState が無い（undefined・null・{}）・購読が投げる・deps の関数が投げる、のどれでも描画も契機も例外にならない', async () => {
  const throwingAppState = { addEventListener: () => { throw new Error('boom'); } };
  for (const appState of [undefined, null, {}, throwingAppState, { addEventListener: () => ({ remove: () => { throw new Error('x'); } }) }]) {
    const kv = readyKv();
    kv.failGet = true;
    const db = await newV8();
    await autoTrip(db);
    const f = fakeFetch();
    const app = await boot({ deps: prodDeps(kv, db, f), tier: 'pro_plus', appState });
    await settle();
    app.foreground?.();
    app.setTier('pro');
    await settle();
    equal(f.calls.length, 0, 'kv が読めなければ同意が分からない＝通信しない');
    app.rt.unmount(); // 購読の解除が投げても例外にならない
  }
  // deps の中身が壊れていても（storage・trips・source が投げる）契機は例外を出さない
  const explosive = {
    source: { id: 'relay', fetchLatest: async () => { throw new Error('x'); } },
    storage: { readSettings: async () => { throw new Error('x'); }, readState: async () => { throw new Error('x'); }, readSnapshot: async () => { throw new Error('x'); }, writeSnapshot: async () => { throw new Error('x'); }, writeState: async () => { throw new Error('x'); }, writeSettings: async () => { throw new Error('x'); } },
    trips: { listTrips: async () => { throw new Error('x'); }, getTrip: async () => { throw new Error('x'); }, setTripAutoRate: async () => { throw new Error('x'); } },
    now: () => NOW,
    isKnownCurrency: () => true,
  };
  const app = await boot({ deps: explosive, tier: 'pro_plus' });
  await settle();
  app.foreground();
  await settle();
  app.rt.unmount();
});

test('1. Web の本番（Platform.OS=web・__DEV__=false）では入口を隠す：同意があっても通信しない・kv も読まない。Web の開発・ネイティブは動く', async () => {
  const kv = readyKv();
  const db = await newV8();
  await autoTrip(db);
  const f = fakeFetch();
  const web = await boot({ deps: prodDeps(kv, db, f), tier: 'pro_plus', os: 'web', dev: false });
  await settle();
  web.foreground();
  await settle();
  equal(f.calls.length + kv.gets + kv.sets, 0);
  web.rt.unmount();
  const w = await consentWorld();
  const f2 = w.f;
  const webDev = await boot({ deps: w.deps, tier: 'pro_plus', os: 'web', dev: true });
  await settle();
  equal(f2.calls.length, 1, '開発の Web は動く');
  webDev.rt.unmount();
});

/* ───────────── 2. 同意あり・Pro+・自動の旅行 ───────────── */

async function consentWorld({ tripValue = autoVal('USD', 'JPY', 149, { date: '2026-12-02', fetchedAt: '2026-12-02T10:00:00.000Z' }), kvExtra = {} } = {}) {
  const db = await newV8();
  const id = await autoTrip(db, 'USD', 'JPY', tripValue);
  const kv = readyKv(kvExtra);
  const f = fakeFetch(() => jsonRes(relayBody({}, NOW)));
  const deps = SVC.createFxServiceDeps({
    storage: ST.createFxStorage(kv.io, { isKnownCurrency: CUR.isCurrencyCode }),
    trips: ACC.createDbFxTripAccess(db),
    now: () => NOW,
    source: (await import('../lib/fx/fx-source.ts')).createFxSource('relay', { fetch: f, relayUrl: 'https://relay.example.invalid/v1/fx/latest', now: () => NOW }),
  });
  // 画面が持つ使用中の旅行（store）
  TRIPSTORE.useTripStore.getState().setActiveTrip(await tripRow(db, id));
  FXSTORE.useFxStore.setState({ ...FXSTORE.INITIAL_FX_STORE_DATA });
  return { db, kv, f, deps, id };
}

test('2. 起動で取得 → 旅行へ書く → store の使用中の旅行が新しい値になる（getTripById → setActiveTrip）。fx-store に要約が入り、取得中の印は終わると戻る', async () => {
  const w = await consentWorld();
  const log = countWrites(w.db);
  const app = await boot({ deps: w.deps, tier: 'pro_plus' });
  await settle(12);
  equal(w.f.calls.length, 1);
  const active = TRIPSTORE.useTripStore.getState().activeTrip;
  const row = await tripRow(w.db, w.id);
  equal(active.auto_rate, 150, 'store の使用中の旅行が新しい値');
  equal(active.auto_rate_fetched_at, row.auto_rate_fetched_at);
  deepEqual(active, row, 'DB の行と同じ');
  equal(log.writes.filter((s) => /UPDATE\s+trips/i.test(s)).length, 1);
  const fx = FXSTORE.useFxStore.getState();
  equal(fx.snapshot.provider, 'frankfurter');
  equal(fx.snapshot.currencyCount, CUR.CURRENCY_CODES.length);
  equal(fx.fetching, false);
  equal(fx.lastFailure, null);
  equal(fx.tripUpdateFailure, null);
  // 選択中の通貨（L）は触らない
  equal(SETTINGS.useSettingsStore.getState().selectedCurrency, 'USD');
  app.rt.unmount();
});

test('2. 前面復帰（foreground）とプランの変更（launch をもう一度）でも契機が動く。間隔の内側では通信しない', async () => {
  // 最後の成功が13時間前：前面復帰で通信する
  const state = { lastAttemptAt: iso(NOW.getTime() - 13 * HOUR), lastSuccessAt: iso(NOW.getTime() - 13 * HOUR), lastError: null, consecutiveFailures: 0, nextAutoAttemptAt: null };
  const w = await consentWorld({ kvExtra: { fx_state_v1: JSON.stringify(state) } });
  const app = await boot({ deps: w.deps, tier: 'free' });
  await settle();
  equal(w.f.calls.length, 0, '無料版は通信しない');
  app.foreground();
  await settle();
  equal(w.f.calls.length, 0, '無料版は前面復帰でも通信しない');
  app.setTier('pro');
  await settle();
  equal(w.f.calls.length, 0, 'Pro は定期更新をしない（launch は Pro+ だけ）');
  app.setTier('pro_plus'); // RevenueCat の読み込みの後にプランが決まる → 起動の契機をもう一度
  await settle(12);
  equal(w.f.calls.length, 1, 'プランが Pro+ になった後の launch で通信');
  app.foreground();
  await settle(12);
  equal(w.f.calls.length, 1, '成功の直後（12時間未満）の前面復帰は通信しない');
  app.rt.unmount();
  // 前面復帰だけで通信する（起動の契機は間隔の内側で通信しなかったが、前面復帰の時は12時間を過ぎている、は作れないので前面復帰の効きを別に確かめる）
  const state2 = { lastAttemptAt: iso(NOW.getTime() - 13 * HOUR), lastSuccessAt: iso(NOW.getTime() - 13 * HOUR), lastError: null, consecutiveFailures: 1, nextAutoAttemptAt: iso(NOW.getTime() + 1) };
  const w2 = await consentWorld({ kvExtra: { fx_state_v1: JSON.stringify(state2) } });
  let clock = NOW.getTime();
  w2.deps.now = () => new Date(clock);
  const app2 = await boot({ deps: w2.deps, tier: 'pro_plus' });
  await settle();
  equal(w2.f.calls.length, 0, '起動：バックオフの内側');
  clock += 2;
  app2.foreground();
  await settle(12);
  equal(w2.f.calls.length, 1, '前面復帰：バックオフが明けたので通信');
  app2.rt.unmount();
});

test('2. 前面復帰の購読は1つ・アンマウントで外す。契機は投げない refresh だけを呼ぶ', async () => {
  const w = await consentWorld();
  const app = await boot({ deps: w.deps, tier: 'pro_plus' });
  equal(app.appState.active().length, 1);
  equal(app.appState.active()[0].type, 'change');
  app.setTier('pro');
  app.setTier('pro_plus');
  equal(app.appState.active().length, 1, 'プランが変わっても購読は1つ');
  app.appState.send('background');
  app.appState.send('inactive');
  await settle();
  app.rt.unmount();
  equal(app.appState.active().length, 0);
});

/* ───────────── 3. 書き込みの途中の切り替え ───────────── */

test('3. 書き込みの await の間に別の旅行へ切り替えられても、古い旅行を store へ戻さない（store の今の使用中の旅行を、入れる直前に読む）', async () => {
  const w = await consentWorld();
  const other = await manualTrip(w.db, 'EUR', 'JPY', 160, false);
  const otherRow = await tripRow(w.db, other);
  const real = w.deps.trips.setTripAutoRate;
  w.deps.trips = {
    ...w.deps.trips,
    // 書いている最中に、利用者が別の旅行へ切り替えた
    setTripAutoRate: async (id, value) => {
      const changed = await real(id, value);
      TRIPSTORE.useTripStore.getState().setActiveTrip(otherRow);
      return changed;
    },
  };
  const app = await boot({ deps: w.deps, tier: 'pro_plus' });
  await settle(12);
  equal(w.f.calls.length, 1);
  equal(TRIPSTORE.useTripStore.getState().activeTrip.id, other, '別の旅行へ切り替えた後に、書いた旅行で上書きしない');
  equal((await tripRow(w.db, w.id)).auto_rate, 150, 'DB は書けている');
  app.rt.unmount();
});

/* ───────────── 4. 条件⑤ ───────────── */

test('4. ⑤ 旅行への書き込みが投げる・0件でも、アプリを落とさず、store に「更新に失敗」が残る（成功にしない）。取得の失敗とは区別される', async () => {
  for (const [label, setter, reason] of [
    ['例外', async () => { throw new Error('locked'); }, 'write_error'],
    ['0件', async () => false, 'not_applied'],
  ]) {
    const w = await consentWorld();
    w.deps.trips = { ...w.deps.trips, setTripAutoRate: setter };
    const before = TRIPSTORE.useTripStore.getState().activeTrip;
    const app = await boot({ deps: w.deps, tier: 'pro_plus' });
    await settle(12);
    equal(w.f.calls.length, 1, label);
    const fx = FXSTORE.useFxStore.getState();
    equal(fx.tripUpdateFailure?.reason, reason, label);
    equal(fx.tripUpdateFailure?.tripId, w.id, label);
    equal(fx.lastFailure, null, `${label}: 取得の失敗ではない`);
    ok(fx.snapshot, `${label}: スナップショットは保存できている`);
    equal(TRIPSTORE.useTripStore.getState().activeTrip, before, `${label}: 書けていないので store の旅行は変えない`);
    equal(JSON.parse(w.kv.data.get('fx_state_v1')).tripUpdateFailure.reason, reason, `${label}: fx_state_v1 にも残る`);
    app.rt.unmount();
  }
});

test('4. 取得の失敗は store の lastFailure に残り、スナップショットの要約は消えない。急変は pendingSurge（確認待ち）に入り、旅行の store は変わらない', async () => {
  const w = await consentWorld({ tripValue: autoVal('USD', 'JPY', 100, { date: '2026-12-02', fetchedAt: '2026-12-02T10:00:00.000Z' }) });
  const before = TRIPSTORE.useTripStore.getState().activeTrip;
  const app = await boot({ deps: w.deps, tier: 'pro_plus' });
  await settle(12);
  const fx = FXSTORE.useFxStore.getState();
  equal(fx.pendingSurge?.tripId, w.id);
  equal(fx.pendingSurge?.value.rate, 150);
  equal(fx.pendingSurge?.previousRate, 100);
  equal(TRIPSTORE.useTripStore.getState().activeTrip, before, '確認なしに store も DB も新しい値にしない');
  equal((await tripRow(w.db, w.id)).auto_rate, 100);
  app.rt.unmount();
  // 失敗
  const w2 = await consentWorld();
  FXSTORE.useFxStore.setState({ snapshot: { provider: 'ecb', via: 'relay', fetchedAt: 'x', receivedAt: 'y', currencyCount: 3, suspectCount: 0 } });
  w2.deps.source = { id: 'relay', fetchLatest: async () => ({ ok: false, error: 'http' }) };
  const app2 = await boot({ deps: w2.deps, tier: 'pro_plus' });
  await settle(12);
  const fx2 = FXSTORE.useFxStore.getState();
  equal(fx2.lastFailure.error, 'http');
  equal(fx2.snapshot.provider, 'ecb', '失敗でスナップショットの要約を消さない');
  app2.rt.unmount();
});

/* ───────────── 5. fx-store ───────────── */

test('5. fx-store：skipped・error は何も変えない。fetched は要約を差し替え失敗の記録を外す。staleConfirmed は旅行ごと・取得日時つき（新しい取得で外れる）', () => {
  const S = FXSTORE;
  const data = { ...S.INITIAL_FX_STORE_DATA };
  equal(S.reduceRunResult(data, { status: 'skipped', reason: 'tier' }), data);
  equal(S.reduceRunResult(data, { status: 'error' }), data);
  const snapshot = {
    schema: 1, base: 'USD', provider: 'ecb', via: 'relay', fetchedAt: '2026-12-03T11:00:00.000Z', receivedAt: NOW.toISOString(),
    rates: { USD: { rate: 1, date: '2026-12-03' }, JPY: { rate: 150, date: '2026-12-03' } }, suspect: ['JPY'],
  };
  const stateOk = { lastAttemptAt: NOW.toISOString(), lastSuccessAt: NOW.toISOString(), lastError: null, consecutiveFailures: 0, nextAutoAttemptAt: null, tripUpdateFailure: null };
  const failed = S.reduceRunResult({ ...data, snapshot: S.summarizeSnapshot(snapshot) }, { status: 'failed', error: 'timeout', state: { ...stateOk, lastError: 'timeout', lastAttemptAt: NOW.toISOString() }, stateSaved: true });
  deepEqual(failed.lastFailure, { error: 'timeout', at: NOW.toISOString() });
  equal(failed.snapshot.provider, 'ecb');
  const done = S.reduceRunResult(failed, { status: 'fetched', snapshot, snapshotSaved: true, state: stateOk, stateSaved: true, tripUpdate: { kind: 'applied', tripId: 3 }, updatedTripIds: [3] });
  deepEqual(done.snapshot, { provider: 'ecb', via: 'relay', fetchedAt: '2026-12-03T11:00:00.000Z', receivedAt: NOW.toISOString(), currencyCount: 2, suspectCount: 1 });
  equal(done.lastFailure, null);
  // 急変の確認待ちは、同じ旅行が別の結果になったら外れる。別の旅行の確認待ちは残る
  const confirm = { kind: 'confirm', tripId: 3, value: { rate: 1, local: 'USD', home: 'JPY', date: 'd', provider: 'ecb', fetchedAt: 'f' }, previousRate: 0.5 };
  const withSurge = S.reduceRunResult(done, { status: 'fetched', snapshot, snapshotSaved: true, state: stateOk, stateSaved: true, tripUpdate: confirm, updatedTripIds: [] });
  equal(withSurge.pendingSurge, confirm);
  equal(S.reduceRunResult(withSurge, { status: 'fetched', snapshot, snapshotSaved: true, state: stateOk, stateSaved: true, tripUpdate: { kind: 'applied', tripId: 3 }, updatedTripIds: [3] }).pendingSurge, null);
  equal(S.reduceRunResult(withSurge, { status: 'fetched', snapshot, snapshotSaved: true, state: stateOk, stateSaved: true, tripUpdate: { kind: 'applied', tripId: 4 }, updatedTripIds: [4] }).pendingSurge, confirm);
  // 応答が古くて書かなかった（not_newer）時は、確認待ちを外さない。確認の理由（implausible）も受け取れる
  equal(S.reduceRunResult(withSurge, { status: 'fetched', snapshot, snapshotSaved: false, snapshotOutdated: true, state: stateOk, stateSaved: true, tripUpdate: { kind: 'skipped', reason: 'not_newer', tripId: 3 }, updatedTripIds: [] }).pendingSurge, confirm);
  // 割り込み（trip_changed）は失敗ではない：tripUpdateFailure を立てず、同じ旅行の確認待ちは外す。読めなかった（storage）・取り消し（consent）は store を変えない
  const interrupted = S.reduceRunResult(withSurge, { status: 'fetched', snapshot, snapshotSaved: true, state: stateOk, stateSaved: true, tripUpdate: { kind: 'skipped', reason: 'trip_changed', tripId: 3 }, updatedTripIds: [] });
  equal(interrupted.tripUpdateFailure, null);
  equal(interrupted.pendingSurge, null);
  equal(S.reduceRunResult(withSurge, { status: 'fetched', snapshot, snapshotSaved: true, state: stateOk, stateSaved: true, tripUpdate: { kind: 'skipped', reason: 'trip_changed', tripId: 4 }, updatedTripIds: [] }).pendingSurge, confirm);
  for (const reason of ['storage', 'consent']) equal(S.reduceRunResult(withSurge, { status: 'skipped', reason }), withSurge);
  const implausible = { kind: 'confirm', tripId: 3, value: confirm.value, previousRate: null, reason: 'implausible', guideRate: 150 };
  equal(S.reduceRunResult(done, { status: 'fetched', snapshot, snapshotSaved: true, snapshotOutdated: false, state: stateOk, stateSaved: true, tripUpdate: implausible, updatedTripIds: [] }).pendingSurge, implausible);
  // staleConfirmed
  const sc = { 7: '2026-12-01T00:00:00.000Z' };
  equal(S.isStaleConfirmed(sc, 7, '2026-12-01T00:00:00.000Z'), true);
  equal(S.isStaleConfirmed(sc, 7, '2026-12-02T00:00:00.000Z'), false, '新しい取得では確認が外れる');
  equal(S.isStaleConfirmed(sc, 8, '2026-12-01T00:00:00.000Z'), false, '旅行ごと');
  for (const bad of [null, undefined, '7', {}]) equal(S.isStaleConfirmed(sc, bad, '2026-12-01T00:00:00.000Z'), false);
  equal(S.isStaleConfirmed(sc, 7, null), false);
  equal(S.isStaleConfirmed({}, 7, '2026-12-01T00:00:00.000Z'), false);
  equal(S.isStaleConfirmed(Object.create({ 7: 'x' }), 7, 'x'), false, '継承した値は見ない');
  FXSTORE.useFxStore.setState({ ...S.INITIAL_FX_STORE_DATA });
  FXSTORE.useFxStore.getState().confirmStale(7, '2026-12-01T00:00:00.000Z');
  deepEqual(FXSTORE.useFxStore.getState().staleConfirmed, { 7: '2026-12-01T00:00:00.000Z' });
  FXSTORE.useFxStore.getState().setFetching(true);
  equal(FXSTORE.useFxStore.getState().fetching, true);
  FXSTORE.useFxStore.setState({ ...S.INITIAL_FX_STORE_DATA });
});

test('5. 条件①：staleConfirmed は呼び手が読んで useResolvedTripRate の第2引数へ渡す。hook は fx-store を import しない（読む関数 useStaleConfirmed は fx-store にある）', () => {
  const hook = readFileSync(new URL('./use-resolved-trip-rate.ts', import.meta.url), 'utf8');
  ok(!/fx-store|useFxStore|useStaleConfirmed/.test(hook.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')));
  const store = readFileSync(new URL('../stores/fx-store.ts', import.meta.url), 'utf8');
  ok(/export function useStaleConfirmed/.test(store));
  notEqual(typeof FXSTORE.useStaleConfirmed, 'undefined');
  void countWrites;
});

/* ───────────── 検品の指摘：中-3・中-4・小-9・Y26・Y28 ───────────── */

test('中-3：契機の種類を固定する。マウント（起動）は launch を1回、AppState が active になった時は foreground を1回、background・inactive では何も呼ばない', async () => {
  const calls = [];
  const rt = makeRuntime();
  const appState = fakeAppState();
  const auto = await loadTs('./use-fx-auto-refresh.ts', {
    react: { useEffect: rt.R.useEffect },
    'react-native': { AppState: appState },
    '@/hooks/use-fx': { useFx: () => ({ tier: 'pro', refresh: async (trigger) => { calls.push(trigger); return { status: 'skipped', reason: 'not_due' }; } }) },
  });
  rt.set(() => auto.FxAutoRefresh());
  rt.render({});
  await settle();
  deepEqual(calls, ['launch']);
  appState.send('background');
  appState.send('inactive');
  await settle();
  deepEqual(calls, ['launch'], '前面でない状態では呼ばない');
  appState.send('active');
  await settle();
  deepEqual(calls, ['launch', 'foreground']);
  appState.send('active');
  await settle();
  deepEqual(calls, ['launch', 'foreground', 'foreground']);
  ok(!calls.includes('manual') && !calls.includes('create'), '手動・作成の契機は使わない');
  rt.unmount();
});

test('中-3（実行）：Pro・定期更新 off・手動の旅行では、起動も前面復帰も通信しない（手動の再取得の契機なら通信する場合でも）', async () => {
  const states = [
    ['Pro・定期更新 off・自動の旅行', 'pro', { periodicUpdate: false }, 'auto'],
    ['Pro+・定期更新 off・自動の旅行', 'pro_plus', { periodicUpdate: false }, 'auto'],
    ['Pro+・定期更新 on・手動の旅行', 'pro_plus', {}, 'manual'],
    ['Pro・定期更新 on・自動の旅行（launch は Pro+ だけ・前面復帰は Pro+ だけ）', 'pro', {}, 'auto'],
  ];
  for (const [label, tier, over, kind] of states) {
    const db = await newV8();
    if (kind === 'auto') await autoTrip(db, 'USD', 'JPY', autoVal('USD', 'JPY', 149, { date: '2026-12-02', fetchedAt: '2026-12-02T10:00:00.000Z' }));
    else await manualTrip(db, 'USD', 'JPY', 150);
    const kv = readyKv();
    kv.data.set('fx_settings_v1', JSON.stringify({ consent: { version: 1, acceptedAt: '2026-12-01T00:00:00.000Z' }, periodicUpdate: true, ...over }));
    const f = fakeFetch();
    const deps = SVC.createFxServiceDeps({
      storage: ST.createFxStorage(kv.io, { isKnownCurrency: CUR.isCurrencyCode, now: () => NOW }),
      trips: ACC.createDbFxTripAccess(db),
      now: () => NOW,
      source: (await import('../lib/fx/fx-source.ts')).createFxSource('relay', { fetch: f, relayUrl: 'https://relay.example.invalid/v1/fx/latest', now: () => NOW }),
    });
    const app = await boot({ deps, tier });
    await settle();
    app.foreground();
    await settle();
    app.foreground();
    await settle();
    equal(f.calls.length, 0, `${label}: 通信しない`);
    equal(kv.sets, 0, `${label}: kv へ書かない`);
    // 対照：同じ世界で手動の再取得の契機（利用者の操作）なら通信できる（契機の種類で結果が変わる）
    if (tier === 'pro_plus' || tier === 'pro') {
      const r = await app.useFx.runFxAndApply(deps, { trigger: 'manual', tier }, { setFetching() {}, applyRunResult() {}, async reloadTrip() {} });
      equal(r.status, 'fetched', `${label}: 手動の再取得なら通信する`);
      equal(f.calls.length, 1, label);
    }
    app.rt.unmount();
  }
});

test('小-9：runFxAndApply（export）も、available が偽（Web の本番）なら通信・kv・DB に触れない。結果は skipped(platform) で store も変えない', async () => {
  const db = await newV8();
  await autoTrip(db, 'USD', 'JPY', autoVal('USD', 'JPY', 149, { date: '2026-12-02', fetchedAt: '2026-12-02T10:00:00.000Z' }));
  const kv = readyKv();
  const f = fakeFetch();
  const log = countWrites(db);
  const deps = SVC.createFxServiceDeps({
    storage: ST.createFxStorage(kv.io, { isKnownCurrency: CUR.isCurrencyCode, now: () => NOW }),
    trips: ACC.createDbFxTripAccess(db),
    now: () => NOW,
    source: (await import('../lib/fx/fx-source.ts')).createFxSource('relay', { fetch: f, relayUrl: 'https://relay.example.invalid/v1/fx/latest', now: () => NOW }),
    available: () => APPLY.fxAvailableOnPlatform('web', false),
  });
  const app = await boot({ deps, tier: 'pro_plus', os: 'web' });
  const sinkCalls = [];
  const r = await app.useFx.runFxAndApply(deps, { trigger: 'manual', tier: 'pro_plus' }, {
    setFetching: () => sinkCalls.push('fetching'),
    applyRunResult: () => sinkCalls.push('apply'),
    reloadTrip: async () => { sinkCalls.push('reload'); },
  });
  deepEqual(r, { status: 'skipped', reason: 'platform' });
  deepEqual(sinkCalls, []);
  equal(f.calls.length + kv.gets + kv.sets + log.reads + log.writes.length, 0);
  app.rt.unmount();
});

test('Y26：内部の例外（error）の結果は store へ写さない（取得中の印も付けない）', async () => {
  const explosive = {
    source: { id: 'relay', fetchLatest: async () => { throw new Error('x'); } },
    storage: { readSettings: async () => { throw new Error('x'); } },
    trips: {},
    now: () => NOW,
    isKnownCurrency: () => true,
  };
  const app = await boot({ deps: explosive, tier: 'pro_plus' });
  const calls = [];
  const r = await app.useFx.runFxAndApply(explosive, { trigger: 'manual', tier: 'pro_plus' }, {
    setFetching: () => calls.push('fetching'),
    applyRunResult: (x) => calls.push(`apply:${x.status}`),
    reloadTrip: async () => { calls.push('reload'); },
  });
  equal(r.status, 'error');
  deepEqual(calls, []);
  app.rt.unmount();
});

test('Y28：定期の更新で旅行の値を書いても、選択中の通貨（利用者が今見ている通貨）は動かさない', async () => {
  const w = await consentWorld();
  SETTINGS.useSettingsStore.getState().setSelectedCurrency('EUR');
  const app = await boot({ deps: w.deps, tier: 'pro_plus' });
  await settle(12);
  equal(w.f.calls.length, 1);
  equal(TRIPSTORE.useTripStore.getState().activeTrip.auto_rate, 150, '旅行は更新された');
  equal(SETTINGS.useSettingsStore.getState().selectedCurrency, 'EUR', '選択中の通貨は動かない');
  SETTINGS.useSettingsStore.getState().setSelectedCurrency('USD');
  app.rt.unmount();
});

test('中-4：本物の use-fx-deps.native.ts を実行する。送る見出しは Accept と User-Agent: TravelRateCamera/<アプリの版> だけ。端末・利用者を識別する値（sessionId・installationId・deviceName・DB の名前）は、見出し・URL・本文のどこにも入らない', async () => {
  const db = await newV8();
  const f = fakeFetch(() => jsonRes(relayBody()));
  const captured = [];
  const constants = {
    default: {
      expoConfig: { version: '9.8.7', name: 'Travel Rate Camera' },
      sessionId: 'SESSION-ID-XYZ',
      installationId: 'INSTALLATION-ID-123',
      deviceName: 'iPhone of Someone',
      deviceId: 'DEVICE-ID-456',
      expoVersion: '56.0.0',
      systemFonts: ['Helvetica'],
    },
  };
  const real = await import('../lib/fx/fx-service.ts');
  const fakeService = {
    createFxServiceDeps: (args) => {
      captured.push(args);
      return real.createFxServiceDeps({
        ...args,
        source: SRC.createFxSource('relay', {
          fetch: f,
          relayUrl: RELAY_URL,
          now: () => NOW,
          userAgent: args.userAgent,
          quotes: CUR.CURRENCY_CODES.filter((c) => c !== 'USD'),
        }),
      });
    },
  };
  const kv = readyKv();
  const mod = await loadTs('./use-fx-deps.native.ts', {
    'expo-constants': constants,
    'expo-sqlite': { useSQLiteContext: () => db },
    react: { useMemo: (fn) => fn() },
    'react-native': { Platform: { OS: 'ios' } },
    '@/lib/fx/fx-service': fakeService,
    '@/lib/fx/fx-storage': { createDeviceFxStorage: () => ST.createFxStorage(kv.io, { isKnownCurrency: CUR.isCurrencyCode, now: () => NOW }) },
  });
  globalThis.__DEV__ = false;
  const deps = mod.useFxDeps();
  equal(captured.length, 1);
  equal(captured[0].userAgent, 'TravelRateCamera/9.8.7');
  deepEqual(Object.keys(captured[0]).sort(), ['available', 'storage', 'trips', 'userAgent'], 'フックが渡すのは4つだけ（端末・利用者の値を足す余地を作らない）');
  const res = await deps.source.fetchLatest(new AbortController().signal);
  equal(res.ok, true);
  equal(f.calls.length, 1);
  const headers = Object.fromEntries([...new Headers(f.calls[0].init.headers)].map(([k, v]) => [k.toLowerCase(), v]));
  deepEqual(headers, { accept: 'application/json', 'user-agent': 'TravelRateCamera/9.8.7' });
  equal(f.calls[0].init.credentials, 'omit');
  equal(f.calls[0].init.method, 'GET');
  ok(f.calls[0].init.body === undefined, '本文を送らない');
  const sent = JSON.stringify({ url: f.calls[0].url, init: { ...f.calls[0].init, signal: undefined } });
  for (const secret of ['SESSION-ID-XYZ', 'INSTALLATION-ID-123', 'iPhone of Someone', 'DEVICE-ID-456', 'Travel Rate Camera']) ok(!sent.includes(secret), `${secret} を送らない`);
  equal(deps.available(), true, 'ネイティブは使える');
  globalThis.__DEV__ = false;
});

test('中-4・小-9：本物の use-fx-deps.ts（Web）は User-Agent に版を付けず、Web の本番では available が偽・開発では真', async () => {
  const captured = [];
  const kv = readyKv();
  for (const [dev, expected] of [[false, false], [true, true]]) {
    captured.length = 0;
    const real = await import('../lib/fx/fx-service.ts');
    const mod = await loadTs('./use-fx-deps.ts', {
      react: { useMemo: (fn) => fn() },
      'react-native': { Platform: { OS: 'web' } },
      '@/lib/fx/fx-service': { createFxServiceDeps: (args) => { captured.push(args); return real.createFxServiceDeps({ ...args, source: { id: 'mock', fetchLatest: async () => ({ ok: false, error: 'network' }) } }); } },
      '@/lib/fx/fx-storage': { createDeviceFxStorage: () => ST.createFxStorage(kv.io, { isKnownCurrency: CUR.isCurrencyCode }) },
    });
    globalThis.__DEV__ = dev;
    const deps = mod.useFxDeps();
    equal(captured[0].userAgent, 'TravelRateCamera');
    equal(deps.available(), expected, `dev=${dev}`);
  }
  globalThis.__DEV__ = false;
});

/* ───────────── U01：useFx() の返す形は tier と refresh だけ（deps を出さない） ───────────── */

test('U01：useFx() の返す形は tier と refresh だけ（deps・source・storage を出さない）。型でも FxHandle に足すと tsc が落ちる', async () => {
  for (const tier of ['free', 'pro', 'pro_plus']) {
    const rt = makeRuntime();
    const secret = { source: { fetchLatest: () => { throw new Error('画面が呼んではいけない'); } }, storage: {}, trips: {} };
    const m = await loadTs('./use-fx.ts', {
      react: { useCallback: rt.R.useCallback },
      'react-native': { Platform: { OS: 'ios' } },
      '@/hooks/use-fx-deps': { useFxDeps: () => secret },
      '@/hooks/use-purchases': { useHasTier: (required) => RANK[tier] >= RANK[required] },
    });
    let handle = null;
    rt.set(() => { handle = m.useFx(); });
    rt.render({});
    deepEqual(Object.keys(handle).sort(), ['refresh', 'tier'], tier);
    equal(handle.tier, tier);
    equal(typeof handle.refresh, 'function');
    ok(!('deps' in handle) && !('source' in handle) && !('storage' in handle));
    ok(Object.values(handle).every((v) => v !== secret && v !== secret.source));
  }
  // 型の固定が消えていない（FxHandle に足した欄を tsc が止める）
  const src = readFileSync(new URL('./use-fx.ts', import.meta.url), 'utf8');
  ok(/FxHandleOnlyTierAndRefresh<T extends \{ tier: PlanTier; refresh: unknown \} & Record<Exclude<keyof T, 'tier' \| 'refresh'>, never>>/.test(src));
  ok(/export type FxHandleChecked = FxHandleOnlyTierAndRefresh<FxHandle>;/.test(src));
});
