/**
 * PX-07：編集画面とつないだ描く試験（HD-09）。本物の `trip-edit.tsx`・`trip-delete.tsx`・`trip-delete-screen-core.ts`・
 * `deleted-trips-store.ts`・削除の流れ（`trip-delete-flow-core.ts`）。偽物は端末の口・DB・保存の口。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

import { React, h, host, load, render } from '../../tools/test-helpers/mini-render.mjs';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const FLOW = await import('../lib/hard-delete/trip-delete-flow-core.ts');
const { makeEnv, tripRow } = await import('../../tools/test-helpers/screen-env-w10b.mjs');

const tick = () => new Promise((r) => setImmediate(r));
const flush = async () => {
  for (let i = 0; i < 60; i += 1) await tick();
  await new Promise((r) => setTimeout(r, 20));
};

const A = (over = {}) => tripRow({ id: 1, name: 'A', is_active: 1, ...over });
const B = (over = {}) => tripRow({ id: 2, name: 'B', is_active: 0, ...over });

/** `moves: false` はほかの画面が移動を止めた時。`hold` を解くまで、旅行の行は消えない */
async function mount({ trips = [A(), B()], id = 2, moves = true, deletedBefore = [], hold = null } = {}) {
  const env = await makeEnv({ screen: 'trip-edit', trip: tripRow() });
  const t = env.t;
  const world = { trips: new Map(trips.map((x) => [x.id, x])), counts: new Map([[1, 4], [2, 600]]), kv: new Map(), active: trips.find((x) => x.is_active)?.id ?? null };
  const log = { alerts: [], nav: [], edits: [], removed: [], restored: [], press: new Map(), behind: {}, reload: null };
  const listeners = new Set();
  const bump = () => listeners.forEach((f) => f((n) => n + 1));
  const store = load('stores/deleted-trips-store.ts');
  if (deletedBefore.length > 0) store.markTripsDeleted(deletedBefore);
  const proPlus = { status: 'ok', loadStatus: { status: 'empty' }, blockedReason: null, deleteIncomplete: false, saveUnknown: false, data: {} };
  const ports = {
    kv: { get: async (k) => world.kv.get(k) ?? null, set: async (k, v) => void world.kv.set(k, v), remove: async (k) => void world.kv.delete(k) },
    now: () => new Date(),
    schedule: (f, ms) => {
      const timer = setTimeout(f, ms > 1000 ? ms : 1);
      timer.unref?.();
      return () => clearTimeout(timer);
    },
    db: {
      presence: async (x) => (world.trips.has(x) ? { kind: 'present', isActive: world.trips.get(x).is_active === 1 } : { kind: 'absent' }),
      deleteRow: async (x) => {
        if (hold) await hold;
        world.trips.delete(x);
        return { kind: 'deleted' };
      },
      sweep: async (x) => (world.counts.delete(x), { kind: 'done' }),
      surviving: async () => ({ kind: 'ok', records: [] }),
      imageUris: async () => [],
      coverPhoto: async () => null,
      liveTrips: async () => [...world.trips.values()].filter((x) => !x.archived_at),
      activateIfNone: async (x) => ({ ...x, is_active: 1 }),
      moveActive: async () => {},
    },
    activeStore: { activeTripId: () => world.active, setActiveTrip: (x) => void (world.active = x?.id ?? null), setSelectedCurrency: () => {} },
    proPlus: { load: async () => {}, view: () => proPlus, scan: async () => 'clear', purge: async () => ({ status: 'done' }) },
    files: null,
    localLanguage: { remove: async () => true },
    tripRegions: { remove: async () => true },
  };
  let state = { key: 'root', index: 2, routes: [{ name: '(tabs)' }, { name: 'trip-list' }, { name: 'trip-edit' }] };
  const navigation = {
    addListener: () => () => {},
    setOptions: () => {},
    isFocused: () => true,
    getState: () => state,
    dispatch: (action) => {
      log.nav.push(action.type);
      if (moves) state = { ...action.payload };
    },
  };
  const text = (node) =>
    node == null || typeof node === 'boolean' ? '' : Array.isArray(node) ? node.map(text).join('') : typeof node === 'object' ? text(node.props?.children) : String(node);
  const rn = {
    ...env.modules['react-native'],
    View: ({ children, pointerEvents }) => {
      if (pointerEvents !== undefined) log.behind.footer = pointerEvents;
      return h('view', null, children);
    },
    ScrollView: ({ children, pointerEvents }) => {
      log.behind.scroll = pointerEvents;
      return h('scroll', null, children);
    },
    Pressable: ({ children, onPress }) => {
      const shown = typeof children === 'function' ? children({ pressed: false }) : children;
      log.press.set(text(shown), onPress);
      return h('btn', null, shown);
    },
    TextInput: ({ value }) => h('field', null, `<${value}>`),
    ActivityIndicator: () => h('spinner', null, '(覆い)'),
    StyleSheet: { create: (o) => o, absoluteFill: {}, hairlineWidth: 1 },
    Alert: { alert: (title, body, buttons) => log.alerts.push({ title, body, buttons }) },
    BackHandler: { addEventListener: () => ({ remove() {} }) },
    Keyboard: { dismiss() {} },
    AccessibilityInfo: { announceForAccessibility() {} },
  };
  const router = { back: () => log.nav.push('back'), push: () => {}, replace: () => {} };
  const base = {
    ...env.modules,
    'expo-router': { router, useNavigation: () => navigation, useFocusEffect: (f) => React.useEffect(() => f(), [f]), useLocalSearchParams: () => ({ id: String(id) }) },
    'react-native': rn,
    '@/components/themed-text': { ThemedText: host('text') }, '@/components/ui/LineIcon': { LineIcon: () => null },
    '@/components/domain': { CurrencyFlagImage: () => null },
    '@/components/domain/TripLimitSheet': { TripLimitSheet: () => null },
    '@/components/domain/TripColorField': { TripColorField: () => null },
    '@/components/domain/TripCoverField': { TripCoverField: () => null, TripCoverHint: () => null, TripCoverBusy: () => null },
    '@/components/number-input-error': { NumberInputError: () => null },
    '@/hooks/use-purchases': { useIsPro: () => true },
    '@/hooks/use-fx-trip-screen': { useFxTripScreen: () => ({ editPlan: { auto: false, summary: null, toRateSetup: null }, refreshStored() {} }) },
    // 基準通貨の行は出さない（削除の試験には関わらない）
    '@/hooks/use-trip-home-change': { useTripHomeChange: () => ({ visible: false, picked: null, autoPending: false, autoLines: null, budgetRequired: false }) },
    '@/stores/deleted-trips-store': store,
    '@/theme/tokens': { color: {}, radius: {}, spacing: {}, typography: { bodyLg: {} }, shadow: { cta: {}, raised: {}, card: {} } },
  };
  const tripDelete = load('components/trip-delete.tsx', {
    ...base,
    '@/hooks/use-hard-delete-db': { useHardDeleteDb: () => ({}) },
    '@/hooks/use-proplus': { useProPlusEntryVisible: () => false },
    '@/lib/hard-delete/trip-delete': {
      readTripRecordCount: async (_db, tripId) => world.counts.get(tripId) ?? 0,
      tripDeleteFor: () => FLOW.createTripDelete(ports, FLOW.createTripDeleteQueue()),
    },
    '@/lib/hard-delete/trip-delete-screen-core': load('lib/hard-delete/trip-delete-screen-core.ts'),
    '@/lib/trip-csv-export': { exportTripCsv: async () => ({ status: 'shared' }) },
    '@/stores/proplus-store': { useProPlusStore: { getState: () => proPlus } },
  });
  const read = () => ({
    tripMap: new Map(world.trips),
    totalsByTrip: new Map([...world.counts].map(([k, n]) => [k, { candidateCount: n - 1, purchasedCount: 1 }])),
  });
  const useAllHistory = () => {
    const [data, set] = React.useState(read);
    const reload = React.useCallback(async () => set(read()), []);
    log.reload = reload;
    return { ...data, reload };
  };
  const useTrips = () => {
    const [, set] = React.useState(0);
    React.useEffect(() => (listeners.add(set), () => void listeners.delete(set)), []);
    return {
      activeTrip: world.trips.get(world.active) ?? null,
      isReadOnlyTrip: () => false,
      editTrip: async (i) => (log.edits.push(i), { status: 'ok' }),
      switchTrip: async () => ({ blocked: false }),
      removeTrip: async (i) => void log.removed.push(i),
      restoreTrip: async (i) => (log.restored.push(i), { blocked: false }),
    };
  };
  const Edit = load('app/trip-edit.tsx', { ...base, '@/components/trip-delete': tripDelete, '@/hooks/use-all-history': { useAllHistory }, '@/hooks/use-trips': { useTrips } }).default;
  const view = await render(h(Edit));
  const act = (run) =>
    view.act(async () => {
      await run();
      await flush();
    });
  const press = (label) => {
    const found = log.press.get(label);
    ok(found, `押せる物が無い：${label}（${[...log.press.keys()]}）`);
    return act(found);
  };
  const alertPress = (label, alert = log.alerts.at(-1)) => act(() => alert.buttons.find((b) => b.text === label).onPress?.());
  return { t, world, log, store, view, act, press, alertPress, bump, last: () => log.alerts.at(-1) };
}

const ROW = (s) => s.t('hardDelete.trip.row');
const SAVE = (s) => s.t('tripEdit.button.save');

test('編集画面の件数が 1 回目の確認に出る。2 回目の確定まで何も消さない。消した後は離れるまで覆う', async () => {
  const s = await mount();
  await s.press(ROW(s));
  ok(s.last().body.includes(s.t('hardDelete.trip.first.body', { count: 600 })), s.last().body);
  ok(s.last().body.includes(s.t('hardDelete.trip.first.archive')), s.last().body);
  await s.alertPress(s.t('hardDelete.next'));
  deepEqual([[...s.world.trips.keys()], s.world.kv.size, s.log.nav], [[1, 2], 0, []]);
  await s.alertPress(s.t('hardDelete.trip.confirm'));
  deepEqual([...s.world.trips.keys()], [1]);
  deepEqual(s.log.nav, ['RESET']);
  ok(s.view.text().includes('(覆い)'));
  ok(!s.view.text().includes(s.t('tripEdit.notFound')));
  deepEqual(s.log.behind, { scroll: 'none', footer: 'none' });
});

test('画面の合計が古くても、確認には押した時の件数が出る', async () => {
  const s = await mount();
  s.world.counts.set(2, 601);
  await s.press(ROW(s));
  ok(s.last().body.includes(s.t('hardDelete.trip.first.body', { count: 601 })), s.last().body);
});

test('終了した旅行は、終了した旅行の案内を出す', async () => {
  const s = await mount({ trips: [A(), B({ archived_at: '2026-01-01' })] });
  await s.press(ROW(s));
  ok(s.last().body.includes(s.t('hardDelete.trip.first.archived')), s.last().body);
});

test('消している間に読み直しで旅行が先に無くなっても、覆いは外れない', async () => {
  let open;
  const s = await mount({ hold: new Promise((r) => (open = r)) });
  await s.press(ROW(s));
  await s.alertPress(s.t('hardDelete.next'));
  await s.alertPress(s.t('hardDelete.trip.confirm'));
  s.world.trips.delete(2);
  await s.act(() => s.log.reload());
  ok(s.view.text().includes(s.t('tripEdit.notFound')));
  ok(s.view.text().includes('(覆い)'));
  await s.act(() => open());
});

test('移れずに残った編集画面は「見つかりません」。保存も、もう一度の削除もできない', async () => {
  const s = await mount({ moves: false });
  await s.press(ROW(s));
  await s.alertPress(s.t('hardDelete.next'));
  await s.alertPress(s.t('hardDelete.trip.confirm'));
  const shown = s.view.text();
  ok(shown.includes(s.t('tripEdit.notFound')), shown);
  ok(!shown.includes('(覆い)') && !shown.includes(SAVE(s)) && !shown.includes(ROW(s)), shown);
});

test('消した id で編集画面を開くと「見つかりません」（読み直しの前で旅行が残っていても）', async () => {
  const s = await mount({ deletedBefore: [2] });
  const shown = s.view.text();
  ok(shown.includes(s.t('tripEdit.notFound')), shown);
  ok(!shown.includes(SAVE(s)) && !shown.includes(ROW(s)), shown);
  const other = await mount({ deletedBefore: [2], id: 1 });
  ok(other.view.text().includes(SAVE(other)), '生きた旅行は隠さない');
});

test('開いたままの確認を後から押しても、消した旅行には保存・終了・再開をしない', async () => {
  for (const [trips, button, confirm] of [
    [[A(), B()], 'tripEdit.button.archive', 'tripEdit.alert.archive.confirm'],
    [[A(), B({ archived_at: '2026-01-01' })], 'tripEdit.button.restore', 'tripEdit.alert.restore.confirm'],
  ]) {
    for (const gone of [false, true]) {
      const s = await mount({ trips });
      await s.press(s.t(button));
      const open = s.last();
      if (gone) await s.act(() => s.store.markTripsDeleted([2]));
      await s.alertPress(s.t(confirm), open);
      equal(s.log.removed.length + s.log.restored.length, gone ? 0 : 1, `${button} ${gone}`);
    }
  }
  for (const gone of [false, true]) {
    const s = await mount();
    const save = s.log.press.get(SAVE(s));
    if (gone) s.store.markTripsDeleted([2]);
    await s.act(save);
    equal(s.log.edits.length, gone ? 0 : 1, `save ${gone}`);
  }
});
