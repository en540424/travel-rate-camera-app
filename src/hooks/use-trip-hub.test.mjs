/**
 * U8：旅行ハブの読み取りの hook（`use-trip-hub-shared.ts`・`.native.ts`・`use-trip-hub.ts`）を、**本物のソースの全文**で動かす。
 * React・expo・store・権利は偽物、値の決め（`trip-hub-core`）・問い合わせ・DB（node:sqlite）は本物。React は描画しない。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire, register } from 'node:module';
import { test } from 'node:test';

import ts from 'typescript';

globalThis.__DEV__ = false;
register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { openExpoSqliteCompat } = await import('../../tools/store-assets/engine/fixtures/expo-sqlite-node.mjs');
const { migrateDatabase } = await import('../db/schema.ts');
const T = await import('../db/queries/trips.ts');
const { EMPTY_PROPLUS_STATE_V2 } = await import('../lib/proplus/proplus-v2-core.ts');
const { tripNameRowOfDb } = await import('../lib/proplus/trip-names-core.ts');

const REAL = {};
for (const spec of [
  '@/config/feature-flags', '@/config/limits', '@/db/queries/history', '@/db/queries/trips', '@/db/queries/trip-category-totals', '@/db/queries/trip-color',
  '@/hooks/use-history-web-rows-core', '@/lib/proplus/schedule-nav-core', '@/lib/proplus/trip-hub-core', '@/utils/home-currency-core',
]) REAL[spec] = await import(new URL(`../${spec.slice(2)}.ts`, import.meta.url));

const sourceOf = (name) => readFileSync(new URL(`./${name}`, import.meta.url), 'utf8');
const require_ = createRequire(import.meta.url);
/** アプリのビルドと同じ React Compiler（`app.json` の `reactCompiler`）を通す */
function reactCompiled(name) {
  const events = [];
  const { code } = require_('@babel/core').transformSync(sourceOf(name), {
    filename: name, babelrc: false, configFile: false, parserOpts: { plugins: ['typescript', 'jsx'] },
    plugins: [[require_.resolve('babel-plugin-react-compiler'), { logger: { logEvent: (_file, e) => events.push(e.kind) } }]],
  });
  assert.ok(events.includes('CompileSuccess'), `Compiler を通っていない：${name}`);
  return code;
}

function evaluate(name, modules, source = sourceOf(name)) {
  const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
  const exports = {};
  new Function('require', 'exports', js)((spec) => {
    assert.ok(spec in modules, `偽物も本物も無い import：${spec}`);
    return modules[spec];
  }, exports);
  return exports;
}

const NOW = new Date('2026-12-23T03:00:00.000Z');
const same = (a, b) => a !== undefined && a.length === b.length && a.every((x, i) => Object.is(x, b[i]));

/** 偽の React と画面のフォーカス。`render()` で hook を呼び直し、依存が変わった読み取りをやり直す */
function mount({ platform = 'native', db, env: over = {}, compiled = false }) {
  const env = {
    access: 'full', isPro: true, activeTrip: null, data: EMPTY_PROPLUS_STATE_V2, loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false,
    deletedIds: new Set(), staleAsked: [], now: NOW, deviceTz: 'Asia/Tokyo', staleConfirmed: false, ...over,
  };
  const slots = [];
  let cursor = 0;
  let effects = [];
  let focused = true;
  const log = { sets: 0 };
  const memo = (make, deps) => {
    const i = cursor++;
    if (!same(slots[i]?.deps, deps)) slots[i] = { deps, value: make() };
    return slots[i].value;
  };
  const react = {
    useState: (initial) => {
      const i = cursor++;
      slots[i] ??= { value: typeof initial === 'function' ? initial() : initial };
      return [slots[i].value, (next) => { log.sets += 1; slots[i].value = typeof next === 'function' ? next(slots[i].value) : next; }];
    },
    useMemo: memo,
    useCallback: (fn, deps) => memo(() => fn, deps),
  };
  // Compiler の出力が使う覚え書き（呼び出しの順ごとに 1 つ・描画をまたいで残る）
  const compilerRuntime = {
    c: (size) => {
      const i = cursor++;
      slots[i] ??= Array(size).fill(Symbol.for('react.memo_cache_sentinel'));
      return slots[i];
    },
  };
  const useProPlusStore = (select) => select({ data: env.data, loadStatus: env.loadStatus, deleteIncomplete: env.deleteIncomplete, saveUnknown: env.saveUnknown });
  const readAllTrips = async () => {
    env.tripListReads = (env.tripListReads ?? 0) + 1;
    if (env.tripListFails) throw new Error('x');
    return (await T.getAllTrips(db)).map(tripNameRowOfDb);
  };
  const modules = {
    ...REAL,
    '@/config/feature-flags': { SHOW_PRO: env.showPro ?? true },
    react,
    'react/compiler-runtime': compilerRuntime,
    'expo-router': { useFocusEffect: (fn) => { const i = cursor++; effects.push([i, fn]); } },
    'expo-sqlite': { useSQLiteContext: () => db },
    '@/hooks/use-now': { useNow: () => env.now },
    '@/hooks/use-proplus': { useProPlusAccess: () => env.access },
    '@/hooks/use-purchases': { useIsPro: () => env.isPro },
    '@/hooks/use-trip-reader': { useTripReader: () => ({ readAllTrips }) },
    '@/lib/proplus/device-services': { deviceTimeZone: () => env.deviceTz },
    '@/stores/deleted-trips-store': { useDeletedTripsStore: (select) => select({ ids: env.deletedIds }) },
    '@/stores/fx-store': { useStaleConfirmed: (row) => { env.staleAsked.push(row?.id); return env.staleConfirmed; } },
    '@/stores/proplus-store': { useProPlusStore },
    '@/stores/trip-store': { useTripStore: (select) => select({ activeTrip: env.activeTrip }) },
  };
  modules['@/hooks/use-trip-hub-shared'] = evaluate('use-trip-hub-shared.ts', modules, compiled ? reactCompiled('use-trip-hub-shared.ts') : undefined);
  const { useTripHub: readHub } = evaluate(platform === 'native' ? 'use-trip-hub.native.ts' : 'use-trip-hub.ts', modules);
  const running = new Map();
  let args = [null, undefined];
  const render = (...next) => {
    if (next.length > 0) args = next;
    cursor = 0;
    effects = [];
    const result = readHub(...args);
    if (focused) {
      for (const [i, fn] of effects) {
        if (running.get(i)?.fn === fn) continue;
        running.get(i)?.stop?.();
        running.set(i, { fn, stop: fn() });
      }
    }
    return result;
  };
  const blur = () => { focused = false; for (const e of running.values()) e.stop?.(); running.clear(); };
  const focus = () => { focused = true; return render(); };
  return { env, render, blur, focus, log };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 5));
const settle = async (h, ...args) => { h.render(...args); await flush(); return h.render(); };

/** `allowV8`：色の列がある DB（Web は読む時に色を補うので、ネイティブと比べる試験はこちらを使う） */
async function seeded({ allowV8 = false } = {}) {
  const db = openExpoSqliteCompat(':memory:');
  await migrateDatabase(db, { allowV8 });
  const add = async (name, over = {}) => T.insertTrip(db, { name, budget_jpy: 10000, base_currency: 'USD', target_currency: 'JPY', manual_rate: 150, ...over });
  const a = await add('A');
  const b = await add('B', { budget_jpy: 500 });
  const record = (tripId, amount, purchased, category) => db.runAsync(
    "INSERT INTO conversion_history (currency, foreign_amount, jpy_amount, rate_used, trip_id, is_purchased, category) VALUES ('USD', 1, ?, 1, ?, ?, ?)",
    amount, tripId, purchased, category,
  );
  await record(a, 1200, 1, 'food');
  await record(a, 300, 0, null);
  await record(a, 50, 1, null);
  await record(b, 7, 1, 'other');
  // アプリの起動の時と同じく、色の無い旅行に色を割り当てる（版 7 の DB では何もしない）
  await REAL['@/db/queries/trip-color'].assignMissingTripColors(db);
  return { db, a, b, row: async (id) => T.getTripById(db, id) };
}

function stateFor(tripId) {
  const meta = { createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', deletedAt: null };
  return {
    ...EMPTY_PROPLUS_STATE_V2,
    events: [{ id: 'e1', tripId, kind: 'other', title: '便', placeId: null, memo: '', startsLocal: '2026-12-23T23:00', endsLocal: null, tz: 'Asia/Tokyo', endsTz: null, allDay: false, ...meta }],
    notes: [{ id: 'n1', tripId, eventId: null, title: 'memo', body: '', pinned: false, sortKey: 1, ...meta }],
  };
}

/** 書き込みを投げる DB。流した文を全部覚える */
function readOnlyDb(db) {
  const sql = [];
  const read = (name) => (text, ...params) => { sql.push(text); return db[name](text, ...params); };
  const write = () => { throw new Error('write'); };
  return { sql, db: { getAllAsync: read('getAllAsync'), getFirstAsync: read('getFirstAsync'), runAsync: write, execAsync: write, withTransactionAsync: write } };
}
const dump = async (db) => ({
  trips: (await db.getAllAsync('SELECT * FROM trips ORDER BY id')).map((r) => ({ ...r })),
  history: (await db.getAllAsync('SELECT * FROM conversion_history ORDER BY id')).map((r) => ({ ...r })),
});

test('読めるまでは loading（0 にしない）・読めたら全プランの部分と Pro+ の部分と分類別の合計が出る・流すのは SELECT だけで DB は変わらない', async () => {
  const s = await seeded();
  const before = await dump(s.db);
  const ro = readOnlyDb(s.db);
  const h = mount({ db: ro.db, env: { data: stateFor(s.a), activeTrip: await s.row(s.a) } });
  const first = h.render(s.a, { categories: true });
  assert.equal(first.base.kind, 'loading');
  assert.equal(first.plus.kind, 'loading');
  assert.deepEqual(first.categories, { state: 'loading' });
  await flush();
  const hub = h.render();
  assert.equal(hub.base.kind, 'trip');
  assert.equal(hub.base.trip.inUse, true);
  assert.equal(hub.base.trip.recordable, true);
  assert.deepEqual(hub.base.budget.value, { budget: 10000, purchased: 1250, candidate: 300, remaining: 8750, currency: 'JPY' });
  assert.deepEqual(hub.categories.value.rows.map((r) => [r.id, r.total]), [['food', 1200], [null, 50]]);
  assert.equal(hub.plus.kind, 'ready');
  assert.deepEqual(hub.plus.sections.todayEvents, ['e1']);
  assert.equal(hub.plus.today.date, '2026-12-23');
  assert.equal(hub.dayDigest('2026-12-23').kind, 'ready');
  assert.ok(h.env.staleAsked.includes(s.a));
  assert.ok(ro.sql.length > 0);
  for (const text of ro.sql) assert.match(text, /^\s*SELECT\b/i);
  assert.deepEqual(await dump(s.db), before);
});

test('分類別の合計は聞かれた時だけ読む・無料は locked（読まない）', async () => {
  const s = await seeded();
  const ro = readOnlyDb(s.db);
  const h = mount({ db: ro.db });
  const hub = await settle(h, s.a, undefined);
  assert.deepEqual(hub.categories, { state: 'idle' });
  assert.equal(ro.sql.some((q) => /category FROM/.test(q)), false);
  const free = mount({ db: ro.db, env: { isPro: false, access: 'upsell' } });
  assert.deepEqual((await settle(free, s.a, { categories: true })).categories, { state: 'locked' });
  assert.equal(ro.sql.some((q) => /category FROM/.test(q)), false);
});

test('旅行を切り替えた直後は loading・遅れて届いた前の旅行の結果は捨てる', async () => {
  const s = await seeded();
  const held = [];
  let holding = true;
  const slow = (name) => (text, ...params) => {
    if (!holding || params[0] !== s.a) return s.db[name](text, ...params);
    return new Promise((resolve) => held.push(() => resolve(s.db[name](text, ...params))));
  };
  const h = mount({ db: { getAllAsync: slow('getAllAsync'), getFirstAsync: slow('getFirstAsync') } });
  h.render(s.a, { categories: true });
  const switched = h.render(s.b, { categories: true });
  assert.equal(switched.base.kind, 'loading');
  assert.deepEqual(switched.categories, { state: 'loading' });
  await flush();
  assert.equal(h.render().base.trip.name, 'B');
  holding = false;
  while (held.length > 0) { held.shift()(); await flush(); }
  const late = h.render();
  assert.equal(late.base.trip.name, 'B');
  assert.equal(late.base.budget.value.purchased, 7);
  assert.deepEqual(late.categories.value.rows.map((r) => r.id), ['other']);
});

test('読み終えた旅行から切り替えた直後に、前の旅行の値を出さない', async () => {
  const s = await seeded();
  const h = mount({ db: s.db });
  await settle(h, s.a, { categories: true });
  const next = h.render(s.b, { categories: true });
  assert.equal(next.base.kind, 'loading');
  assert.equal(next.plus.kind, 'loading');
  assert.deepEqual(next.categories, { state: 'loading' });
});

test('画面を離れた後は state を触らない・戻ると読み直す（同じ旅行は届くまで前の値）', async () => {
  const s = await seeded();
  const h = mount({ db: s.db });
  h.render(s.a, { categories: true });
  h.blur();
  await flush();
  assert.equal(h.log.sets, 0);
  h.focus();
  await flush();
  assert.equal(h.render().base.budget.value.purchased, 1250);
  h.blur();
  await s.db.runAsync("INSERT INTO conversion_history (currency, foreign_amount, jpy_amount, rate_used, trip_id, is_purchased) VALUES ('USD', 1, 10, 1, ?, 1)", s.a);
  assert.equal(h.focus().base.budget.value.purchased, 1250);
  await flush();
  assert.equal(h.render().base.budget.value.purchased, 1260);
});

test('読めない所だけ failed（0 件・0 円にしない）・ほかの部分は出る', async () => {
  const s = await seeded();
  const failing = (match) => ({
    getAllAsync: async (text, ...p) => { if (match.test(text)) throw new Error('x'); return s.db.getAllAsync(text, ...p); },
    getFirstAsync: async (text, ...p) => { if (match.test(text)) throw new Error('x'); return s.db.getFirstAsync(text, ...p); },
  });
  const noTotals = await settle(mount({ db: failing(/FROM conversion_history/) }), s.a, { categories: true });
  assert.equal(noTotals.base.kind, 'trip');
  assert.deepEqual(noTotals.base.budget, { state: 'failed' });
  assert.deepEqual(noTotals.base.records, { state: 'failed' });
  assert.deepEqual(noTotals.categories, { state: 'failed' });
  const noTrip = await settle(mount({ db: failing(/SELECT \* FROM trips WHERE id/) }), s.a, undefined);
  assert.equal(noTrip.base.kind, 'failed');
  assert.equal(noTrip.plus.kind, 'failed');
});

test('終了した旅行：分類別の合計と記録は出る・今日の予定は無い', async () => {
  const s = await seeded();
  await s.db.runAsync("UPDATE trips SET archived_at = datetime('now'), is_active = 0 WHERE id = ?", s.a);
  const hub = await settle(mount({ db: s.db, env: { data: stateFor(s.a) } }), s.a, { categories: true });
  assert.equal(hub.base.trip.ended, true);
  assert.equal(hub.categories.value.purchasedTotal, 1250);
  assert.equal(hub.plus.today, null);
  assert.deepEqual(hub.plus.sections.todayEvents, []);
});

test('プランごと：無料・Pro は upsell で Pro+ のデータと旅行の一覧を読まない・閲覧のみは editable: false・閲覧のみの旅行は recordable: false', async () => {
  const s = await seeded();
  const untouchable = new Proxy({}, { get: (_t, key) => { throw new Error(`Pro+ のデータを読んだ：${String(key)}`); } });
  for (const isPro of [false, true]) {
    const h = mount({ db: s.db, env: { isPro, access: 'upsell', data: untouchable, activeTrip: await s.row(s.b) } });
    const hub = await settle(h, s.a, undefined);
    assert.equal(hub.plus.kind, 'upsell');
    assert.equal(hub.base.trip.recordable, isPro);
    assert.equal(hub.base.trip.inUse, false);
    assert.equal(h.env.tripListReads, undefined);
    assert.equal(hub.dayDigest('2026-12-23').kind, 'upsell');
  }
  const readOnly = await settle(mount({ db: s.db, env: { access: 'read_only', data: stateFor(s.a) } }), s.a, undefined);
  assert.equal(readOnly.plus.editable, false);
});

test('終了した旅行の一覧は通知の権利がある時に読み、次のリマインダーの状態が loading のままにならない', async () => {
  const s = await seeded();
  const h = mount({ db: s.db, env: { data: stateFor(s.a) } });
  assert.equal((await settle(h, s.a, undefined)).plus.sections.nextReminder.state, 'none');
  assert.equal(h.env.tripListReads, 1);
});

test('旅行が無い・まだ決まらない・消えた・行が無い', async () => {
  const s = await seeded();
  const h = mount({ db: s.db });
  const none = await settle(h, null, { categories: true });
  assert.equal(none.base.kind, 'no_trip');
  assert.equal(none.plus.kind, 'no_trip');
  assert.deepEqual(none.categories, { state: 'none' });
  const undecided = h.render(undefined, { categories: true });
  assert.equal(undecided.base.kind, 'loading');
  assert.equal(undecided.plus.kind, 'loading');
  assert.deepEqual(undecided.categories, { state: 'loading' });
  const gone = await settle(h, 999, { categories: true });
  assert.equal(gone.base.kind, 'missing');
  assert.equal(gone.plus.kind, 'missing');
  assert.deepEqual(gone.categories, { state: 'none' });
  await settle(h, s.a, { categories: true });
  h.env.deletedIds = new Set([s.a]);
  const deleted = h.render();
  assert.equal(deleted.base.kind, 'missing');
  assert.equal(deleted.plus.kind, 'missing');
  assert.deepEqual(deleted.categories, { state: 'none' });
});

test('「今日」は予定の時刻帯で 1 回だけ決め、時期と Pro+ の部分で同じ・見られないプランは端末の時刻帯', async () => {
  const s = await seeded();
  await s.db.runAsync("UPDATE trips SET started_at = '2026-12-20', ended_at = '2026-12-22' WHERE id = ?", s.a);
  const data = stateFor(s.a);
  data.events = [{ ...data.events[0], tz: 'Pacific/Honolulu', startsLocal: '2026-12-22T20:00' }];
  const hub = await settle(mount({ db: s.db, env: { data } }), s.a, undefined);
  assert.equal(hub.plus.today.date, '2026-12-22');
  assert.equal(hub.base.phase, 'during');
  const upsell = await settle(mount({ db: s.db, env: { data, access: 'upsell' } }), s.a, undefined);
  assert.equal(upsell.base.phase, 'after');
});

test('出発の日の境目：旅行ホームとしおりの、契約中の使用中の旅行だけ、時期と Pro+ の部分の「今日」を端末の日付で決める', async () => {
  const s = await seeded();
  // NOW は端末（東京）の 12/23。ホノルルはまだ 12/22
  await s.db.runAsync("UPDATE trips SET started_at = '2026-12-23', ended_at = '2026-12-26' WHERE id = ?", s.a);
  const data = stateFor(s.a);
  data.events = [{ ...data.events[0], tz: 'Pacific/Honolulu', startsLocal: '2026-12-23T15:00' }];
  const activeTrip = await s.row(s.a);
  const home = { departureByDevice: true };
  const full = await settle(mount({ db: s.db, env: { data, activeTrip } }), s.a, home);
  assert.deepEqual([full.plus.today, full.base.phase], [{ date: '2026-12-23', tz: 'Asia/Tokyo' }, 'during']);
  const others = { 契約切れ: { data, activeTrip, access: 'read_only' }, ほかの旅行を使用中: { data, activeTrip: await s.row(s.b) }, 'AI に相談': { data, activeTrip } };
  for (const [name, env] of Object.entries(others)) {
    const hub = await settle(mount({ db: s.db, env }), s.a, name === 'AI に相談' ? undefined : home);
    assert.deepEqual([hub.plus.today.date, hub.base.phase], ['2026-12-22', 'before'], name);
  }
});

test('7 日超の自動レートは、確かめた値がある時だけ使える', async () => {
  const s = await seeded();
  const trip = {
    id: 1, name: 'w', budget_jpy: 0, base_currency: 'USD', manual_rate: 0, rate_mode: 'auto', auto_rate: 150, auto_rate_local: 'USD', auto_rate_home: 'JPY',
    auto_rate_date: '2026-12-10', auto_rate_provider: 'frankfurter', auto_rate_fetched_at: '2026-12-10T06:00:00.000Z',
  };
  const storage = { 'travelrate:trips': JSON.stringify([trip]) };
  assert.equal((await webHub(storage, s.a, {})).base.rate.value.usable, false);
  assert.equal((await webHub(storage, s.a, { staleConfirmed: true })).base.rate.value.usable, true);
});

test('Pro+ のデータが読み込み中・読めない・削除の途中・保存の結果が不明でも、全プランの部分は出る', async () => {
  const s = await seeded();
  const data = stateFor(s.a);
  const of = async (env) => {
    const hub = await settle(mount({ db: s.db, env: { data, ...env } }), s.a, undefined);
    assert.equal(hub.base.kind, 'trip');
    return hub.plus;
  };
  assert.equal((await of({ loadStatus: { status: 'loading' } })).kind, 'loading');
  assert.equal((await of({ loadStatus: { status: 'blocked', reason: 'read_error' } })).kind, 'blocked');
  assert.deepEqual(await of({ deleteIncomplete: true }), { kind: 'blocked', reason: 'deleteIncomplete' });
  const unknown = await of({ saveUnknown: true });
  assert.deepEqual([unknown.notice, unknown.editable], ['saveUnknown', false]);
});

test('読み込みの状態だけが変わっても（データは同じ物のまま）、Pro+ の部分と日の要約が作り直される', async () => {
  const s = await seeded();
  const h = mount({ db: s.db, env: { data: stateFor(s.a), loadStatus: { status: 'loading' } } });
  const loading = await settle(h, s.a, undefined);
  assert.deepEqual([loading.plus.kind, loading.dayDigest('2026-12-23').kind], ['loading', 'loading']);
  for (const [loadStatus, kind] of [[{ status: 'blocked', reason: 'read_error' }, 'blocked'], [{ status: 'ok' }, 'ready'], [{ status: 'loading' }, 'loading']]) {
    h.env.loadStatus = loadStatus;
    const hub = h.render();
    assert.deepEqual([hub.plus.kind, hub.dayDigest('2026-12-23').kind], [kind, kind], loadStatus.status);
  }
});

test('旅行の一覧が読めない時、次のリマインダーは failed（無いとは言わない）', async () => {
  const s = await seeded();
  const hub = await settle(mount({ db: s.db, env: { data: stateFor(s.a), tripListFails: true } }), s.a, undefined);
  assert.equal(hub.plus.sections.nextReminder.state, 'failed');
});

async function webHub(storage, tripId, env) {
  globalThis.localStorage = {
    getItem: (key) => storage[key] ?? null,
    setItem: () => { throw new Error('write'); },
    removeItem: () => { throw new Error('write'); },
  };
  try {
    return await settle(mount({ platform: 'web', env }), tripId, { categories: true });
  } finally {
    delete globalThis.localStorage;
  }
}

test('Web：同じデータならネイティブと同じ値・書かない', async () => {
  const s = await seeded({ allowV8: true });
  const data = await dump(s.db);
  const storage = { 'travelrate:trips': JSON.stringify(data.trips), 'travelrate:history': JSON.stringify(data.history) };
  const web = await webHub(storage, s.a, {});
  const native = await settle(mount({ db: s.db }), s.a, { categories: true });
  assert.equal(native.base.trip.color, 'sea');
  assert.deepEqual(web.base, native.base);
  assert.deepEqual(web.categories, native.categories);
});

test('Web：キーが無ければ空・壊れた保存は failed（0 にしない）・旅行が無ければ missing', async () => {
  const trips = JSON.stringify([{ id: 1, name: 'w', budget_jpy: 100, currency: 'USD', rate: 150 }]);
  const empty = await webHub({ 'travelrate:trips': trips }, 1, {});
  assert.equal(empty.base.records.value.purchasedCount, 0);
  assert.equal(empty.base.rate.value.storedRate, 150);
  for (const bad of ['{', '{"a":1}']) {
    const broken = await webHub({ 'travelrate:trips': trips, 'travelrate:history': bad }, 1, {});
    assert.deepEqual(broken.base.budget, { state: 'failed' });
    assert.deepEqual(broken.categories, { state: 'failed' });
    assert.equal((await webHub({ 'travelrate:trips': bad }, 1, {})).base.kind, 'failed');
  }
  assert.equal((await webHub({}, 1, {})).base.kind, 'missing');
});

test('Web とネイティブは、小数の通貨の旅行でも終了した旅行でも同じ値（合計・分類別・自動のレート）', async () => {
  const s = await seeded({ allowV8: true });
  await s.db.runAsync("UPDATE trips SET target_currency = 'USD', base_currency = 'EUR', budget_jpy = 100.5 WHERE id = ?", s.a);
  await s.db.runAsync('UPDATE conversion_history SET jpy_amount = jpy_amount + 0.33 WHERE trip_id = ?', s.a);
  await s.db.runAsync("UPDATE trips SET archived_at = datetime('now'), is_active = 0 WHERE id = ?", s.b);
  const data = await dump(s.db);
  const storage = { 'travelrate:trips': JSON.stringify(data.trips), 'travelrate:history': JSON.stringify(data.history) };
  for (const id of [s.a, s.b]) {
    const web = await webHub(storage, id, {});
    const native = await settle(mount({ db: s.db }), id, { categories: true });
    assert.deepEqual(web.base, native.base);
    assert.deepEqual(web.categories, native.categories);
    assert.equal(web.categories.value.tripId, id);
  }
  const usd = await webHub(storage, s.a, {});
  assert.equal(usd.categories.value.currency, 'USD');
  assert.equal(usd.base.budget.value.purchased, usd.categories.value.purchasedTotal);
  assert.equal((await webHub(storage, s.b, {})).base.trip.ended, true);
  const auto = [{
    id: 5, name: 'w', budget_jpy: 0, base_currency: 'USD', target_currency: 'EUR', manual_rate: 0, rate_mode: 'auto', auto_rate: 0.9,
    auto_rate_local: 'USD', auto_rate_home: 'EUR', auto_rate_date: '2026-12-22', auto_rate_provider: 'frankfurter', auto_rate_fetched_at: '2026-12-22T06:00:00.000Z',
  }];
  assert.equal((await webHub({ 'travelrate:trips': JSON.stringify(auto) }, 5, {})).base.rate.value.storedRate, 0.9);
});

test('Web：null の要素は飛ばす・同じ id の行が重なれば後の行', async () => {
  const trips = JSON.stringify([null, { id: 1, name: 'old', target_currency: 'JPY' }, 3, { id: 1, name: 'new', target_currency: 'USD' }]);
  const history = JSON.stringify([null, { id: 1, trip_id: 1, jpy_amount: 1.25, is_purchased: 1 }]);
  const hub = await webHub({ 'travelrate:trips': trips, 'travelrate:history': history }, 1, {});
  assert.equal(hub.base.trip.name, 'new');
  assert.equal(hub.base.records.value.purchasedTotal, 1.25);
  assert.equal(hub.categories.value.currency, 'USD');
});

test('無料：終了した使用中の旅行は記録対象にしない・SHOW_PRO が偽なら Pro でも locked', async () => {
  const s = await seeded();
  await s.db.runAsync("UPDATE trips SET archived_at = datetime('now') WHERE id = ?", s.a);
  const free = await settle(mount({ db: s.db, env: { isPro: false, access: 'upsell', activeTrip: await s.row(s.a) } }), s.a, undefined);
  assert.equal(free.base.trip.recordable, false);
  const ro = readOnlyDb(s.db);
  const off = await settle(mount({ db: ro.db, env: { showPro: false } }), s.a, { categories: true });
  assert.deepEqual(off.categories, { state: 'locked' });
  assert.equal(ro.sql.some((q) => /category FROM/.test(q)), false);
});

test('一度読めた後の読み直しが失敗したら failed（前の値を残さない）', async () => {
  const s = await seeded();
  let broken = false;
  const flaky = (name) => async (text, ...p) => { if (broken) throw new Error('x'); return s.db[name](text, ...p); };
  const h = mount({ db: { getAllAsync: flaky('getAllAsync'), getFirstAsync: flaky('getFirstAsync') } });
  assert.equal((await settle(h, s.a, { categories: true })).base.kind, 'trip');
  broken = true;
  h.blur();
  h.focus();
  await flush();
  const hub = h.render();
  assert.equal(hub.base.kind, 'failed');
  assert.deepEqual(hub.categories, { state: 'failed' });
  broken = false;
  const failTotals = (name) => async (text, ...p) => { if (broken && /SUM\(ROUND/.test(text)) throw new Error('x'); return s.db[name](text, ...p); };
  const t = mount({ db: { getAllAsync: failTotals('getAllAsync'), getFirstAsync: failTotals('getFirstAsync') } });
  await settle(t, s.a, undefined);
  broken = true;
  t.blur();
  t.focus();
  await flush();
  assert.deepEqual(t.render().base.budget, { state: 'failed' });
});

test('行と合計は 1 回で入れる（基準通貨が変わった旅行で、行だけ新しい・合計は古いを出さない）', async () => {
  const s = await seeded();
  const held = [];
  let holding = false;
  const slow = (name) => async (text, ...p) => {
    if (holding && /SUM\(ROUND/.test(text)) await new Promise((resolve) => held.push(resolve));
    return s.db[name](text, ...p);
  };
  const h = mount({ db: { getAllAsync: slow('getAllAsync'), getFirstAsync: slow('getFirstAsync') } });
  await settle(h, s.a, undefined);
  h.blur();
  await s.db.runAsync("UPDATE trips SET target_currency = 'USD' WHERE id = ?", s.a);
  holding = true;
  h.focus();
  await flush();
  assert.equal(h.render().base.budget.value.currency, 'JPY');
  holding = false;
  held.shift()();
  await flush();
  assert.equal(h.render().base.budget.value.currency, 'USD');
});

test('形の違う旅行の id は missing（読まない・無限に読み直さない）', async () => {
  const s = await seeded();
  for (const bad of [NaN, 0, -1, 1.5, Infinity]) {
    const ro = readOnlyDb(s.db);
    const h = mount({ db: ro.db });
    const hub = await settle(h, bad, { categories: true });
    assert.equal(hub.base.kind, 'missing', String(bad));
    assert.equal(hub.plus.kind, 'missing', String(bad));
    assert.deepEqual(hub.categories, { state: 'none' });
    assert.equal(ro.sql.some((q) => /WHERE/.test(q) && /trip_id|trips WHERE id/.test(q)), false);
    assert.equal(h.render(), hub);
  }
});

test('閲覧のみでも「今日」は予定の時刻帯', async () => {
  const s = await seeded();
  const data = stateFor(s.a);
  data.events = [{ ...data.events[0], tz: 'Pacific/Honolulu', startsLocal: '2026-12-22T20:00' }];
  const hub = await settle(mount({ db: s.db, env: { data, access: 'read_only' } }), s.a, undefined);
  assert.equal(hub.plus.today.date, '2026-12-22');
});

test('消した旅行は、画面に戻っても読まない', async () => {
  const s = await seeded();
  const ro = readOnlyDb(s.db);
  const h = mount({ db: ro.db });
  await settle(h, s.a, { categories: true });
  h.env.deletedIds = new Set([s.a]);
  h.render();
  h.blur();
  ro.sql.length = 0;
  h.focus();
  await flush();
  assert.equal(ro.sql.some((q) => /WHERE (trip_id|id) = \?/.test(q)), false);
});

test('同じ入力の描画し直しは、読み直さず、同じ物を返す。変わった入力（時刻・予定・権限・削除）は反映する', async () => {
  const s = await seeded();
  const ro = readOnlyDb(s.db);
  const h = mount({ db: ro.db, env: { data: stateFor(s.a) } });
  const hub = await settle(h, s.a, { categories: true });
  const reads = ro.sql.length;
  const again = h.render(s.a, { categories: true });
  await flush();
  assert.equal(ro.sql.length, reads);
  assert.equal(again, hub);
  for (const key of ['base', 'plus', 'categories', 'dayDigest']) assert.equal(h.render()[key], hub[key], key);

  assert.equal(hub.plus.today.date, '2026-12-23');
  assert.deepEqual(hub.plus.sections.nextEvent?.id, 'e1');
  h.env.now = new Date('2026-12-23T18:00:00.000Z');
  const later = h.render();
  assert.equal(later.plus.today.date, '2026-12-24');
  assert.equal(later.plus.sections.nextEvent, null);
  assert.deepEqual(later.plus.sections.todayEvents, []);
  h.env.data = { ...h.env.data, events: [] };
  const edited = h.render();
  assert.equal(edited.plus.sections.events, 0);
  assert.equal(edited.dayDigest('2026-12-23').digest.events.length, 0);
  h.env.access = 'upsell';
  assert.equal(h.render().plus.kind, 'upsell');
  assert.equal(h.render().dayDigest('2026-12-23').kind, 'upsell');
  h.env.isPro = false;
  assert.equal(h.render().base.trip.recordable, false);
  assert.deepEqual(h.render().categories, { state: 'locked' });
});

test('旅行を切り替えた直後は、前の旅行の行でレートの確認を見ない', async () => {
  const s = await seeded();
  const h = mount({ db: s.db });
  await settle(h, s.a, undefined);
  h.render(s.b, undefined);
  assert.equal(h.env.staleAsked.at(-1), undefined);
});

test('React Compiler を通した出力でも、端末の時刻帯を変えて時計を進めると「今日」が変わる', async () => {
  const s = await seeded();
  const h = mount({ db: s.db, compiled: true });
  const first = await settle(h, s.a, undefined);
  assert.deepEqual(first.plus.today, { date: '2026-12-23', tz: 'Asia/Tokyo' });
  h.env.deviceTz = 'Pacific/Honolulu';
  h.env.now = new Date(NOW.getTime() + 60_000);
  assert.deepEqual(h.render().plus.today, { date: '2026-12-22', tz: 'Pacific/Honolulu' });
});

test('React Compiler の出力で、端末の時刻帯の読み取りが「最初の 1 回だけ」にならず、時計（nowMs）で読み直す（予定の画面とハブ）', () => {
  for (const name of ['../app/proplus/schedule.tsx', 'use-trip-hub-shared.ts']) {
    const out = ts.createSourceFile('x.tsx', reactCompiled(name), ts.ScriptTarget.ES2022, true, ts.ScriptKind.TSX);
    const conditions = [];
    const visit = (node, condition) => {
      if (ts.isCallExpression(node) && node.expression.getText(out) === 'deviceTimeZone') conditions.push(condition);
      if (ts.isIfStatement(node)) {
        visit(node.thenStatement, node.expression.getText(out));
        if (node.elseStatement) visit(node.elseStatement, condition);
        return;
      }
      ts.forEachChild(node, (child) => visit(child, condition));
    };
    visit(out, 'なし');
    assert.ok(conditions.length > 0, name);
    for (const condition of conditions) assert.match(condition, /\bnowMs\b/, name);
  }
});

test('構文：選ぶ・読み込む・書く呼び出しが無い', () => {
  for (const name of ['use-trip-hub-shared.ts', 'use-trip-hub.native.ts', 'use-trip-hub.ts']) {
    const code = sourceOf(name).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    assert.doesNotMatch(code, /useTrips\b|useProPlusData|useAllHistory|useHistory\b|\.load\(|runAsync|execAsync|setItem|removeItem|setActiveTrip|setSelectedCurrency/, name);
  }
});
