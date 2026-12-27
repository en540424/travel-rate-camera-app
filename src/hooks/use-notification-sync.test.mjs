/**
 * 通知の予約の契機と入口（W-16b）：部品の有無（`notification-bridge.ts`）・契機（`use-notification-sync.ts`）・許可の案内・store の配線。
 * 本物の TS を react で描き、OS の口・橋は偽物。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

import { h, host, load, render, require } from '../../tools/test-helpers/mini-render.mjs';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const Signal = await import('../lib/proplus/notification-signal.ts');
const Plan = await import('../lib/proplus/proplus-notifications-core.ts');
const Fx = await import('../lib/proplus/proplus-v2-fixtures.mjs');
const Assist = await import('../lib/proplus/assist-apply-core.ts');
const Import = await import('../lib/proplus/import-core.ts');
const DeepLink = await import('../lib/deep-link-core.ts');
const { create } = require('zustand');

// ─── 部品の有無 ───────────────────────────────────────────────────────────────────────

function loadBridge({ os = 'ios', native = {}, port = { p: 1 } } = {}) {
  const calls = { module: [], adapter: 0, scheduler: 0 };
  const stubs = {
    expo: { requireOptionalNativeModule: (n) => (calls.module.push(n), native) },
    'react-native': { Platform: { OS: os } },
    get './notification-adapter'() {
      calls.adapter++;
      return { createNotificationPort: () => port };
    },
    get './notification-scheduler'() {
      calls.scheduler++;
      return { createNotificationScheduler: (p) => ({ port: p }) };
    },
  };
  return { bridge: load('lib/proplus/notification-bridge.ts', stubs).notificationBridge, calls };
}

test('橋：web・module が無い時は null で、口の実体も本体も読まない。口が無ければ本体を読まない。揃えば1回だけ作る', () => {
  for (const opts of [{ os: 'web' }, { native: null }]) {
    const w = loadBridge(opts);
    assert.equal(w.bridge(), null);
    assert.deepEqual([w.calls.adapter, w.calls.scheduler], [0, 0]);
    if (opts.os) assert.deepEqual(w.calls.module, []);
  }
  const none = loadBridge({ port: null });
  assert.equal(none.bridge(), null);
  assert.equal(none.calls.scheduler, 0);
  for (const os of ['ios', 'android']) {
    const w = loadBridge({ os });
    assert.equal(w.bridge(), w.bridge());
    assert.deepEqual(w.calls, { module: ['ExpoNotificationScheduler'], adapter: 1, scheduler: 1 });
  }
});

test('expo-notifications は依存に在り、口の実体はそれを読む（中身の試験は `notification-adapter.test.mjs`）', () => {
  const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
  const adapter = readFileSync('src/lib/proplus/notification-adapter.ts', 'utf8');
  assert.deepEqual(['expo-notifications' in pkg.dependencies, /from 'expo-notifications'/.test(adapter)], [true, true]);
});

// ─── 契機 ─────────────────────────────────────────────────────────────────────────────

const FLAGS = { DEV_PRO_PLUS_PREVIEW: false, PRO_PLUS_QA: false, SHOW_PRO_PLUS: true };
const TRIP = { id: 1, name: 'Paris', ended: false };

async function world(t, { bridge: present = true, access = 'full', storeAccess = access, settled = true, flags = FLAGS } = {}) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const rights = create(() => ({ access }));
  const purchases = create(() => ({ isInitialized: settled, isConfigured: true, customerInfo: {} }));
  const data = { reminders: [{ tripId: 1 }, { tripId: 2 }, { tripId: 9 }] };
  const planned = [];
  const proplus = create(() => ({
    access: storeAccess, data, loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false,
    planNotifications: (scheduled, ended) => {
      planned.push([...ended].sort());
      return { kind: 'sync', cancel: [], schedule: [], desired: [] };
    },
  }));
  const trip = create(() => ({ activeTrip: TRIP }));
  const calls = { syncs: [], reads: 0, pushes: [], subscribed: 0 };
  const trips = { rows: [TRIP, { id: 2, name: 'Old', ended: true }], fail: false };
  const appListeners = new Set();
  let tap = null;
  const results = [];
  const bridge = {
    sync: async (_kv, facts) => (calls.syncs.push(facts), results.shift() ?? true),
    onTap: (cb) => {
      tap = cb;
      return () => (tap = null);
    },
  };
  // 未保存が在る時の確認の代わり。通知を押した道は、これを通らない（`redirectSystemPath` を使うと、行き先でなく Promise が push へ渡る）
  const intent = load('app/+native-intent.tsx', { '@/config/feature-flags': flags, '@/lib/deep-link-core': DeepLink, '@/lib/discard-confirm': { holdLinkIfUnsaved: async (to) => to } });
  const readAllTrips = async () => {
    calls.reads++;
    if (trips.fail) throw new Error('db');
    return trips.rows;
  };
  const hook = load('hooks/use-notification-sync.ts', {
    'expo-router': { router: { push: (to) => calls.pushes.push(to) } },
    'react-native': { AppState: { currentState: 'active', addEventListener: (_n, cb) => { calls.subscribed++; appListeners.add(cb); return { remove: () => appListeners.delete(cb) }; } } },
    '@/app/+native-intent': intent,
    '@/lib/rights-settled-core': await import('../lib/rights-settled-core.ts'),
    '@/hooks/use-proplus': { useProPlusAccess: () => rights((s) => s.access) },
    '@/hooks/use-trip-reader': { useTripReader: () => ({ readAllTrips }) },
    '@/lib/proplus/notification-bridge': { notificationBridge: () => (present ? bridge : null) },
    '@/lib/proplus/notification-signal': Signal,
    '@/lib/proplus/proplus-notifications-core': Plan,
    '@/lib/proplus/proplus-reminders-core': Fx.Reminders,
    '@/lib/proplus/proplus-storage': { proPlusPlatform: { kv: {} } },
    '@/stores/proplus-store': { useProPlusStore: proplus },
    '@/stores/purchases-store': { usePurchasesStore: purchases },
    '@/stores/trip-store': { useTripStore: trip },
  });
  const view = await render(h(hook.NotificationSyncBoot));
  const tick = (ms = hook.NOTIFICATION_SYNC_DEBOUNCE_MS) => view.act(() => t.mock.timers.tick(ms));
  const app = (state) => view.act(() => appListeners.forEach((l) => l(state)));
  const facts = () => calls.syncs.at(-1)();
  t.after(async () => {
    await view.unmount();
  });
  return { results, view, tick, app, facts, calls, trips, rights, purchases, proplus, trip, planned, appListeners, tap: () => tap?.(), data };
}

test('部品が無い Build：購読しない・読まない・予約しない。合図が来ても何も起きない', async (t) => {
  const w = await world(t, { bridge: false });
  Signal.requestNotificationSync();
  await w.tick(60_000);
  assert.deepEqual([w.calls.syncs.length, w.calls.reads, w.calls.subscribed, w.calls.pushes.length], [0, 0, 0, 0]);
});

test('契機：起動・保存・権利・saveUnknown・使用中の旅行・合図・前面への復帰。続けて来た分は1回', async (t) => {
  const w = await world(t);
  assert.equal(w.calls.syncs.length, 0);
  await w.tick();
  assert.equal(w.calls.syncs.length, 1);
  const cases = [
    () => w.proplus.setState({ data: { reminders: [] } }),
    () => w.proplus.setState({ loadStatus: { status: 'empty' } }),
    () => w.proplus.setState({ saveUnknown: true }),
    () => w.proplus.setState({ saveUnknown: false }),
    () => w.proplus.setState({ deleteIncomplete: true }),
    () => w.proplus.setState({ deleteIncomplete: false }),
    () => w.proplus.setState({ access: 'read_only' }),
    () => w.rights.setState({ access: 'read_only' }),
    () => w.purchases.setState({ isInitialized: false }),
    () => w.trip.setState({ activeTrip: null }),
    () => Signal.requestNotificationSync(),
  ];
  for (const [i, change] of cases.entries()) {
    const n = w.calls.syncs.length;
    await w.view.act(change);
    await w.tick();
    assert.equal(w.calls.syncs.length, n + 1, `case ${i}`);
  }
  const n = w.calls.syncs.length;
  for (let i = 0; i < 20; i++) await w.view.act(() => Signal.requestNotificationSync());
  await w.tick();
  assert.equal(w.calls.syncs.length, n + 1);
  await w.app('background');
  await w.app('active');
  assert.equal(w.calls.syncs.length, n + 2);
  await w.app('inactive');
  await w.app('active');
  assert.equal(w.calls.syncs.length, n + 3, 'inactive からの復帰');
  await w.app('active');
  assert.equal(w.calls.syncs.length, n + 3);
});

test('外した後は、合図・前面への復帰・待っていた分のどれでも流さない', async (t) => {
  const w = await world(t);
  await w.view.unmount();
  Signal.requestNotificationSync();
  await w.tick();
  assert.deepEqual([w.calls.syncs.length, w.appListeners.size], [0, 0]);
});

test('背景へ移る時は、待っている分を流す', async (t) => {
  const w = await world(t);
  await w.app('background');
  assert.equal(w.calls.syncs.length, 1);
  await w.tick();
  assert.equal(w.calls.syncs.length, 1);
});

test('終了した旅行と、DB に無い旅行を除く集合を渡す。DB が読めなければ投げる（計画しない）', async (t) => {
  const w = await world(t);
  await w.tick();
  const f = await w.facts();
  assert.equal(f.data, w.data);
  assert.equal(f.plan({}).kind, 'sync');
  assert.deepEqual(w.planned, [[2, 9]]);
  w.trips.fail = true;
  await assert.rejects(w.facts());
  assert.equal(w.planned.length, 1);
});

test('材料を作った後でデータが変わったら、この回は何もしない', async (t) => {
  const w = await world(t);
  await w.tick();
  const f = await w.facts();
  await w.view.act(() => w.proplus.setState({ data: { reminders: [] } }));
  assert.deepEqual(f.plan({}), { kind: 'keep' });
  assert.equal(w.planned.length, 0);
});

test('権利の確定の前は1件も取り消さない。store の access が揃う前も流さない。full は確定を待たない', async (t) => {
  for (const [opts, expected] of [
    [{ access: 'read_only', settled: false }, null],
    [{ access: 'upsell', settled: false }, null],
    [{ access: 'full', storeAccess: 'hidden' }, null],
    [{ access: 'full', settled: false }, 'facts'],
    [{ access: 'read_only', settled: true }, 'facts'],
  ]) {
    await t.test(JSON.stringify(opts), async (t2) => {
      const w = await world(t2, opts);
      await w.tick();
      const f = await w.facts();
      assert.equal(f === null ? null : 'facts', expected);
    });
  }
});

test('full でない時は DB を読まない（DB が壊れていても取り消せる）。保存の結果が分からない間の full は何もしない', async (t) => {
  const w = await world(t, { access: 'read_only' });
  w.trips.fail = true;
  await w.tick();
  const f = await w.facts();
  assert.equal(w.calls.reads, 0);
  assert.equal(f.plan({}).kind, 'sync'); // 偽の計画（呼ばれた事を見る）
  await w.view.act(() => {
    w.rights.setState({ access: 'full' });
    w.proplus.setState({ access: 'full', saveUnknown: true });
  });
  await w.tick();
  assert.equal(await w.facts(), null);
});

test('full でない時の材料で、流す直前に full に戻っていたら、何もしない（終了した旅行を読んでいない）', async (t) => {
  const w = await world(t, { access: 'read_only' });
  await w.tick();
  const f = await w.facts();
  await w.view.act(() => {
    w.rights.setState({ access: 'full' });
    w.proplus.setState({ access: 'full' });
  });
  assert.deepEqual(f.plan({}), { kind: 'keep' });
});

test('通知を押した時：外の道 trip/reminders と同じ守り。公開の設定が閉じていれば（行き先がホーム）何もしない', async (t) => {
  // ホームへ `push` すると下タブがもう 1 枚（カメラが 2 つ）になる
  for (const [name, flags, pushes] of [['開', FLAGS, ['/proplus/reminders']], ['閉', { ...FLAGS, SHOW_PRO_PLUS: false }, []]]) {
    await t.test(name, async (t2) => {
      const w = await world(t2, { flags });
      w.tap();
      assert.deepEqual(w.calls.pushes, pushes);
    });
  }
});

// ─── 許可の案内 ───────────────────────────────────────────────────────────────────────

async function notice({ permission = 'undetermined', present = true, after = 'granted', fails = false } = {}) {
  const calls = { read: 0, request: 0, settings: 0 };
  const alerts = [];
  const Linking = { openSettings: async () => { calls.settings++; if (fails) throw new Error('x'); } };
  const appListeners = new Set();
  const state = { permission };
  const buttons = [];
  const bridge = {
    permission: async () => (calls.read++, state.permission),
    requestPermission: async () => (calls.request++, (state.permission = after)),
  };
  const { NotificationPermissionNotice } = load('components/proplus/notification-permission-notice.tsx', {
    'react-native': {
      AppState: { addEventListener: (_n, cb) => { appListeners.add(cb); return { remove: () => appListeners.delete(cb) }; } },
    },
    '@/lib/open-app-settings': load('lib/open-app-settings.ts', {
      'react-native': { Alert: { alert: (...args) => alerts.push(args) }, Linking },
      '@/i18n': { getT: () => (k) => k },
    }),
    '@/components/proplus/proplus-ui': { Notice: host('notice') },
    '@/components/ui/PrimaryButton': { PrimaryButton: (p) => (buttons.push(p), h('button', null, p.title)) },
    '@/i18n': { useT: () => (k) => k },
    '@/lib/proplus/notification-bridge': { notificationBridge: () => (present ? bridge : null) },
  });
  const seen = [];
  const view = await render(h(NotificationPermissionNotice, { onPermission: (p) => seen.push(p) }));
  return { view, calls, alerts, state, appListeners, seen, press: () => view.act(() => buttons.at(-1).onPress()) };
}

test('許可の案内：部品が無ければ何も描かず、口を1回も呼ばない', async () => {
  const w = await notice({ present: false });
  assert.equal(w.view.text(), '');
  assert.deepEqual([w.calls.read, w.calls.request, w.appListeners.size], [0, 0, 0]);
});

test('許可がまだ：案内とボタン。押すまで許可を求めない。許可されたら消える', async () => {
  const w = await notice();
  assert.match(w.view.text(), /notificationPermission\.ask.*notificationPermission\.allow/);
  assert.equal(w.calls.request, 0);
  await w.press();
  assert.equal(w.calls.request, 1);
  assert.equal(w.view.text(), '');
  // 画面へも、読めた許可と変わった許可を伝える（上限の文と行の印の出し分け）
  assert.deepEqual(w.seen, ['undetermined', 'granted']);
});

test('断られている：設定を開くボタン（許可は求めない）。設定から戻ったら読み直す', async () => {
  const w = await notice({ permission: 'denied' });
  assert.match(w.view.text(), /notificationPermission\.denied.*notificationPermission\.openSettings/);
  await w.press();
  assert.deepEqual([w.calls.settings, w.calls.request], [1, 0]);
  w.state.permission = 'granted';
  await w.view.act(() => w.appListeners.forEach((l) => l('active')));
  assert.equal(w.view.text(), '');
  assert.deepEqual(w.alerts, []);
});

test('断られている：設定が開けない時は、黙らず 1 回知らせる', async () => {
  const w = await notice({ permission: 'denied', fails: true });
  await w.press();
  assert.equal(w.calls.settings, 1);
  assert.deepEqual(w.alerts.map(([title]) => title), ['plan.alert.openFailed.title']);
});

test('画面の条件：鳴る側の状態で、リマインダーが1つ以上の時だけ案内を出す。旅行の終了・再開は合図を出す', () => {
  const screen = readFileSync('src/app/proplus/reminders.tsx', 'utf8');
  assert.match(screen, /\{\(rings\.kind === 'next' \|\| rings\.kind === 'none'\) && view\.items\.length > 0 && <NotificationPermissionNotice onPermission=\{setPermission\} \/>\}/);
  const trips = readFileSync('src/hooks/use-trips.native.ts', 'utf8').replace(/\r\n/g, '\n');
  assert.match(trips, /await archiveTrip\(db, id\);\n\s*requestNotificationSync\(\);/);
  assert.match(trips, /await restoreTripInDb\(db, id\);\n\s*requestNotificationSync\(\);/);
});

// ─── store の配線 ─────────────────────────────────────────────────────────────────────

test('store：部品が在れば取り消しの口を付ける（全部の取り消しには今のデータを渡す）。無ければ付けない', async () => {
  const loadStore = (notifications, companion = null, inbox = null) => {
    let deps;
    load('stores/proplus-store.ts', {
      '@/i18n': { getT: () => () => '' },
      '@/lib/proplus/proplus-engine-core': { createProPlusEngine: (d) => ((deps = d), { subscribe: () => () => {}, getState: () => ({ data: 'DATA' }) }), proPlusOps: {} },
      '@/lib/proplus/proplus-store-actions-core': { makeProPlusActions: () => ({}) },
      '@/lib/proplus/proplus-storage': { proPlusPlatform: {} },
      '@/lib/proplus/record-delete-signal': { onRecordsDeleted: () => () => {} },
      '@/lib/proplus/proplus-store-core': { newLocalId: () => 'id' },
      '@/lib/proplus/notification-bridge': { notificationBridge: () => notifications },
      '@/lib/proplus/widget-bridge': { appleCompanion: () => companion },
      '@/lib/proplus/share-inbox': { shareInbox: () => inbox },
    });
    return deps;
  };
  assert.equal(loadStore(null).hooks, undefined);
  const calls = [];
  const { hooks } = loadStore({ cancel: async (c) => calls.push(['one', c]), cancelAll: async (d) => calls.push(['all', d]) });
  assert.deepEqual(Object.keys(hooks), ['cancelNotifications', 'cancelAllNotifications']);
  await hooks.cancelNotifications(['x']);
  await hooks.cancelAllNotifications();
  assert.deepEqual(calls, [['one', ['x']], ['all', 'DATA']]);
  // 通知・ウィジェットと Watch・受け箱が在る組ごとに、在る物の口だけを付ける
  const n = { cancel: async () => {}, cancelAll: async () => {} };
  const c = { replaceProjection: async () => {}, clearWatchData: async () => {} };
  const i = { removeAll: () => {} };
  const names = (...a) => Object.keys(loadStore(...a).hooks ?? {});
  const N = ['cancelNotifications', 'cancelAllNotifications'];
  assert.deepEqual(names(n, c, i), [...N, 'replaceProjection', 'clearWatchData']);
  assert.deepEqual(names(n, null, i), [...N, 'clearWatchData']);
  assert.deepEqual(names(null, c, null), ['replaceProjection', 'clearWatchData']);
  assert.deepEqual(names(null, null, i), ['clearWatchData']);
  assert.deepEqual(names(null, null, null), []);
});

test('済まなかった同期は、間隔を空けて上限まで。合図では数え直さず、保存と前面への復帰で数え直す。済めば止まる', async (t) => {
  const w = await world(t);
  const R = 5_000;
  const count = () => w.calls.syncs.length;
  w.results.push(...Array(40).fill(false));
  await w.tick();
  for (let i = 0; i < 10; i++) await w.tick(R);
  assert.equal(count(), 4, '最初の1回とやり直し3回');
  await w.view.act(() => Signal.requestNotificationSync());
  await w.tick();
  for (let i = 0; i < 10; i++) await w.tick(R);
  assert.equal(count(), 5, '合図の分は1回だけ');
  await w.view.act(() => w.proplus.setState({ data: { reminders: [] } }));
  await w.tick();
  for (let i = 0; i < 10; i++) await w.tick(R);
  assert.equal(count(), 9);
  await w.app('background');
  assert.equal(count(), 10, '済んでいない分は背景へ移る時に流す');
  await w.app('active');
  for (let i = 0; i < 10; i++) await w.tick(R);
  assert.equal(count(), 14);
  w.results.length = 0;
  await w.app('background');
  assert.equal(count(), 15);
  for (let i = 0; i < 10; i++) await w.tick(R);
  await w.app('active');
  await w.app('background');
  assert.equal(count(), 16, '済んだ後は、復帰の1回だけ');
});

test('合図で始める同期は上限まで（遅い OS で、同期 → 遅れた取り消しの合図 → 同期、が続かない）。越えた分は背景へ移る時に1回。保存と復帰で数え直す', async (t) => {
  const w = await world(t);
  const count = () => w.calls.syncs.length;
  const signal = async (n) => {
    for (let i = 0; i < n; i++) {
      await w.view.act(() => Signal.requestNotificationSync());
      await w.tick();
    }
  };
  await w.tick();
  await signal(10);
  assert.equal(count(), 11);
  await signal(30);
  await w.tick(60_000);
  assert.equal(count(), 11, '越えた分は流さない');
  await w.app('background');
  assert.equal(count(), 12, '越えた分は背景へ移る時に1回');
  await w.app('active');
  assert.equal(count(), 13);
  await w.app('background');
  assert.equal(count(), 13, '流した後は持ち越さない');
  await w.app('active');
  await signal(12);
  assert.equal(count(), 24, '復帰で数え直す');
  await w.view.act(() => w.proplus.setState({ data: { reminders: [] } }));
  await w.tick();
  await signal(12);
  assert.equal(count(), 35, '保存で数え直す');
});

test('後から始めた同期が在る時は、前の同期の結果を使わない', async (t) => {
  const w = await world(t);
  const [first, second] = [Promise.withResolvers(), Promise.withResolvers()];
  w.results.push(first.promise, second.promise);
  await w.tick();
  await w.view.act(() => Signal.requestNotificationSync());
  await w.tick();
  assert.equal(w.calls.syncs.length, 2);
  await w.view.act(() => first.resolve(false));
  await w.view.act(() => second.resolve(true));
  await w.tick(60_000);
  assert.equal(w.calls.syncs.length, 2, '前の失敗でやり直さない');
});

test('外した後は、やり直しもしない', async (t) => {
  const w = await world(t);
  w.results.push(false);
  await w.tick();
  await w.view.unmount();
  await w.tick(60_000);
  assert.equal(w.calls.syncs.length, 1);
});

test('full で、ファイルが無いと確かめた時：OS に残った予約を全部取り消す（DB は読まない）。blocked・読み込み中・削除の途中・保存の結果が分からない間は何もしない', async (t) => {
  const w = await world(t);
  await w.view.act(() => w.proplus.setState({ loadStatus: { status: 'empty' } }));
  await w.tick();
  const f = await w.facts();
  assert.deepEqual(f.plan({ a: { osId: 'proplus-reminder:a', fireAt: '', sig: '' } }), { kind: 'cancel_all', cancel: [{ reminderId: 'a', osId: 'proplus-reminder:a' }] });
  assert.equal(w.calls.reads, 0);
  // 画面の「次に鳴る」が使う決めは変えていない
  assert.equal(Plan.notificationPlanKind('full', { status: 'empty' }), 'keep');
  for (const state of [{ loadStatus: { status: 'blocked' } }, { loadStatus: { status: 'loading' } }, { deleteIncomplete: true }, { saveUnknown: true }]) {
    await w.view.act(() => w.proplus.setState({ loadStatus: { status: 'empty' }, deleteIncomplete: false, saveUnknown: false, ...state }));
    assert.equal(await w.facts(), null, JSON.stringify(state));
    assert.deepEqual(f.plan({}), { kind: 'keep' });
  }
});

test('許可が読めない時は、案内を出さない', async () => {
  const w = await notice({ permission: null });
  assert.equal(w.view.text(), '');
});

test('旅行の終了・再開は、書いた直後に合図を出す（動かして確かめる）。聞き手が投げても止まらない', async (t) => {
  const log = [];
  const stubs = Object.fromEntries([...readFileSync('src/hooks/use-trips.native.ts', 'utf8').matchAll(/from '([^']+)'/g)].map((m) => [m[1], {}]));
  delete stubs.react;
  Object.assign(stubs, {
    'expo-sqlite': { useSQLiteContext: () => ({}) },
    '@/db/queries/trips': { archiveTrip: async () => void log.push('archive'), restoreTrip: async () => void log.push('restore') },
    '@/db/queries/trip-write-flow': { createDbTripOps: () => ({}) },
    '@/hooks/use-purchases': { useIsPro: () => true },
    '@/lib/trip-limit': { canRestoreTrip: () => true },
    '@/stores/trip-store': { useTripStore: () => ({ activeTrip: { id: 9 }, setActiveTrip: () => {} }) },
    '@/lib/proplus/notification-signal': Signal,
  });
  const source = readFileSync('src/hooks/use-trips.native.ts', 'utf8');
  const limits = source.match(/import \{[^}]*canRestoreTrip[^}]*\} from '([^']+)'/);
  if (limits) stubs[limits[1]] = { canRestoreTrip: () => true };
  const { useTrips } = load('hooks/use-trips.native.ts', stubs);
  let trips;
  const view = await render(h(function Probe() {
    trips = useTrips();
    return null;
  }));
  t.after(async () => {
    await view.unmount();
  });
  const off1 = Signal.onNotificationSyncRequest(() => {
    throw new Error('listener');
  });
  const off2 = Signal.onNotificationSyncRequest(() => log.push('signal'));
  t.after(() => {
    off1();
    off2();
  });
  await view.act(() => trips.removeTrip(1));
  assert.deepEqual(await trips.restoreTrip(1), { blocked: false });
  assert.deepEqual(log, ['archive', 'signal', 'restore', 'signal']);
});

test('出ている通知を消してよいのは、消した物だけ。終了した旅行・完了の物は残す。読めていない時は消さない', async (t) => {
  const w = await world(t);
  const row = (id, tripId, over = {}) => ({ id, tripId, deletedAt: null, target: { type: 'none' }, ...over });
  const data = { reminders: [row('live', 1), row('ended', 2), row('done', 1, { doneAt: 'x' }), row('off', 1, { enabled: false }), row('deleted', 1, { deletedAt: 'x' }), row('orphan', 9)] };
  await w.view.act(() => w.proplus.setState({ data }));
  await w.tick();
  const ids = [...data.reminders.map((r) => r.id), 'purged'];
  const goneNow = async () => {
    const f = await w.facts();
    return f === null ? [] : ids.filter((id) => f.gone(id));
  };
  assert.deepEqual(await goneNow(), ['deleted', 'orphan', 'purged']);
  const f = await w.facts();
  for (const state of [{ saveUnknown: true }, { deleteIncomplete: true }, { loadStatus: { status: 'blocked', reason: 'read_error' } }, { loadStatus: { status: 'loading' } }]) {
    await w.view.act(() => w.proplus.setState(state));
    assert.deepEqual(ids.filter((id) => f.gone(id)), [], JSON.stringify(state));
    await w.view.act(() => w.proplus.setState({ saveUnknown: false, deleteIncomplete: false, loadStatus: { status: 'ok' } }));
  }
  // データが読み直された後は、古い旅行の一覧で「旅行が無い」と言わない
  await w.view.act(() => w.proplus.setState({ data: { ...data } }));
  assert.deepEqual(ids.filter((id) => f.gone(id)), ['deleted', 'purged']);
  // full でない時は旅行を読まない：行で分かる物だけ
  await w.view.act(() => {
    w.rights.setState({ access: 'read_only' });
    w.proplus.setState({ access: 'read_only' });
  });
  assert.deepEqual(await goneNow(), ['deleted', 'purged']);
  // full でない時は計画が blocked でも「全部取り消す」側へ来る。空のデータで「消した」と言わない
  for (const state of [{ saveUnknown: true }, { deleteIncomplete: true }, { loadStatus: { status: 'blocked', reason: 'read_error' } }]) {
    await w.view.act(() => w.proplus.setState(state));
    assert.deepEqual(await goneNow(), [], JSON.stringify(state));
    await w.view.act(() => w.proplus.setState({ saveUnknown: false, deleteIncomplete: false, loadStatus: { status: 'ok' } }));
  }
  // full で、ファイルが無いと確かめた時：残っている物は1つも無い
  await w.view.act(() => {
    w.rights.setState({ access: 'full' });
    w.proplus.setState({ access: 'full', loadStatus: { status: 'empty' }, data: { reminders: [] } });
  });
  assert.deepEqual(await goneNow(), ids);
});

test('予定・項目を消すと、それに付いたリマインダー（行は残る）の出ている通知だけを消す。取り消し・取り込みで番号が変わらない物は残す', async (t) => {
  const w = await world(t);
  const c = { ...Fx.clock('2026-12-10T00:00:00.000Z'), t: (k) => k };
  const must = (r) => (assert.equal(r.ok, true, JSON.stringify(r.issues ?? r.errors)), r);
  const meta = { createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z', deletedAt: null };
  const event = (id) => ({ id, tripId: 1, kind: 'meal', title: id, startsLocal: '2026-12-29T10:00', endsLocal: null, tz: 'Europe/Paris', allDay: false, placeId: null, memo: '', ...meta });
  let s = { ...Fx.V2.EMPTY_PROPLUS_STATE_V2, events: [event('e1'), event('e2')] };
  const item = (title) => {
    const r = must(Fx.Lists.addListItem(s, { listKind: 'packing', tripId: 1, title, category: 'other' }, c));
    s = r.state;
    return r.value.id;
  };
  const [i1, i2] = [item('a'), item('b')];
  const ids = {};
  for (const [name, target] of [['e1', { type: 'event', eventId: 'e1' }], ['e1done', { type: 'event', eventId: 'e1' }], ['e2', { type: 'event', eventId: 'e2' }], ['i1', { type: 'listItem', listItemId: i1 }], ['i2', { type: 'listItem', listItemId: i2 }], ['none', { type: 'none' }]]) {
    const r = must(Fx.Reminders.addReminder(s, { tripId: 1, target, title: name, trigger: { kind: 'absolute', atLocal: '2026-12-28T09:00', tz: 'Asia/Tokyo' } }, c));
    s = r.state;
    ids[name] = r.value.id;
  }
  s = { ...s, reminders: s.reminders.map((r) => (r.id === ids.e1done ? { ...r, doneAt: '2026-12-10T00:00:00.000Z' } : r)) };
  const gone = async (data) => {
    await w.view.act(() => w.proplus.setState({ data }));
    await w.tick();
    const f = await w.facts();
    return Object.keys(ids).filter((name) => f.gone(ids[name]));
  };
  assert.deepEqual(await gone(s), []);

  // 相談の案：予定を動かして取り消す（番号は変わらない）。足した項目の取り消しは、ほかの通知に関わらない
  const draft = (change) => ({ key: JSON.stringify(change), selected: true, reason: 'r', change });
  const drafts = [draft({ kind: 'move_event', eventId: 'e1', before: { startsLocal: 'x', endsLocal: null }, after: { startsLocal: '2026-12-29T14:00', endsLocal: null }, baseUpdatedAt: meta.updatedAt }), draft({ kind: 'add_item', title: 'c', category: 'other' })];
  const applied = must(Assist.buildAssistApplyOp({ tripId: 1, drafts, tripRange: undefined, saved: new Map() })(s, c));
  assert.deepEqual(await gone(applied.state), []);
  const undone = must(Assist.buildAssistUndoOp(applied.value, new Map())(applied.state, c));
  assert.equal(undone.value.undone, 2);
  assert.deepEqual(await gone(undone.state), []);

  // 取り込み：足すだけで、今ある予定の番号は変わらない
  const imported = must(Import.buildImportOp({ tripId: 1, tripRange: undefined, drafts: [{ key: 'k', selected: true, place: { mode: 'none' }, event: { title: 'new', kind: 'other', allDay: true, date: '2026-12-29', endDate: '', time: '', endTime: '', tz: 'Europe/Paris', endsTz: '', placeId: null, memo: '' }, flags: [], lines: null }] })(s, c));
  assert.equal(imported.value.events, 1);
  assert.deepEqual(await gone(imported.state), []);

  // 予定を消す：その予定に付いた物だけ（完了した物も。行は残る）
  const noEvent = must(Fx.V2.deleteEventV2(s, 'e1', c)).state;
  assert.equal(noEvent.reminders.filter((r) => r.deletedAt === null).length, 6);
  assert.deepEqual(await gone(noEvent), ['e1', 'e1done']);
  // 同じ中身の予定を作り直しても番号は別（置き換え）：古い予定の通知は消えたまま、ほかは残る
  assert.deepEqual(await gone({ ...noEvent, events: [...noEvent.events, event('e1-again')] }), ['e1', 'e1done']);
  // 持ち物の項目を消す
  assert.deepEqual(await gone(must(Fx.Lists.deleteListItem(s, i1, c)).state), ['i1']);
});
