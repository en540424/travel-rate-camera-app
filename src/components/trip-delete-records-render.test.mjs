/**
 * HD-12（H-X52）：閲覧のみの旅行の記録一覧の一番下の削除の入口の**描く試験**。本物の `trip-records.tsx`・`trip-delete.tsx`・
 * `trip-delete-screen-core.ts`・`deleted-trips-store.ts`。偽物は端末の口・DB の読み書き・削除の流れ。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';

import { h, host, load, React, render } from '../../tools/test-helpers/mini-render.mjs';

const tick = () => new Promise((r) => setImmediate(r));
const flush = async () => {
  for (let i = 0; i < 20; i += 1) await tick();
};
const deferred = () => {
  let resolve;
  const promise = new Promise((a) => (resolve = a));
  return { promise, resolve };
};
const nothing = () => null;
const DB = {};

/** 見ている旅行は 2（経路の引数）。使用中の旅行は 1 */
async function mount({ readOnly = true, archived = true, counts = [1, 2], moves = true, deletedBefore = [] } = {}) {
  const log = { reads: 0, alerts: [], removed: [], nav: [], press: new Map(), behind: {}, warns: [] };
  const world = {
    trip: { id: 2, name: '台北', archived_at: archived ? '2026-01-01' : null, base_currency: 'TWD', started_at: null, ended_at: null },
    fail: false,
    write: null,
    settle: null,
  };
  const store = load('stores/deleted-trips-store.ts');
  if (deletedBefore.length > 0) store.markTripsDeleted(deletedBefore);
  const t = (key, params) => (params ? `${key}${JSON.stringify(params)}` : key);
  const text = (node) =>
    node == null || typeof node === 'boolean' ? '' : Array.isArray(node) ? node.map(text).join('') : typeof node === 'object' ? text(node.props?.children ?? node.props?.title) : String(node);
  let state = { key: 'root', index: 2, routes: [{ name: '(tabs)' }, { name: 'trip-list' }, { name: 'trip-records' }] };
  const navigation = {
    addListener: () => () => {},
    setOptions: () => {},
    isFocused: () => world.focused !== false,
    getState: () => state,
    dispatch: (action) => {
      log.nav.push(`${action.type}:${action.payload.routes.map((r) => r.name).join(',')}`);
      if (moves) state = { ...action.payload };
    },
  };
  const rn = {
    Platform: { OS: 'ios' },
    useWindowDimensions: () => ({ width: 390, height: 844, fontScale: 1 }),
    View: ({ children, pointerEvents }) => {
      if (pointerEvents !== undefined) log.behind.footer = pointerEvents;
      return h('view', null, children);
    },
    FlatList: ({ data, renderItem, ListHeaderComponent, ListFooterComponent, ListEmptyComponent, pointerEvents }) => {
      log.behind.list = pointerEvents;
      return h(
        'list', null, ListHeaderComponent,
        data.length > 0 ? data.map((item) => h(React.Fragment, { key: item.id }, renderItem({ item }))) : ListEmptyComponent,
        ListFooterComponent,
      );
    },
    Pressable: ({ children, onPress }) => {
      const shown = typeof children === 'function' ? children({ pressed: false }) : children;
      log.press.set(text(shown), onPress);
      return h('btn', null, shown);
    },
    ActivityIndicator: () => h('spinner', null, '(覆い)'),
    StyleSheet: { create: (o) => o, absoluteFill: {}, hairlineWidth: 1 },
    Alert: { alert: (title, body, buttons) => log.alerts.push({ title, body, buttons }) },
    BackHandler: { addEventListener: () => ({ remove() {} }) },
    Keyboard: { dismiss() {} },
    AccessibilityInfo: { announceForAccessibility() {} },
  };
  const expoRouter = {
    router: { back: () => {}, push: () => {} },
    useNavigation: () => navigation,
    useFocusEffect: (run) => React.useEffect(() => run(), [run]),
    useLocalSearchParams: () => ({ id: '2' }),
  };
  const theme = { tripPalette: load('theme/tokens.ts').tripPalette, color: {}, radius: {}, shadow: { card: {} }, spacing: {}, typography: { bodyLg: {} }, statusColor: { purchased: {}, candidate: {} } };
  const tripDelete = load('components/trip-delete.tsx', {
    'expo-router': expoRouter,
    'react-native': rn,
    '@/components/themed-text': { ThemedText: host('text') },
    '@/hooks/use-hard-delete-db': { useHardDeleteDb: () => ({}) },
    '@/hooks/use-proplus': { useProPlusEntryVisible: () => false },
    '@/hooks/use-purchases': { useIsPro: () => false },
    '@/i18n': { useT: () => t },
    '@/lib/hard-delete/trip-delete': {
      readTripRecordCount: async () => {
        log.reads += 1;
        if (world.countHold) await world.countHold.promise;
        if (world.countFail) throw new Error('count');
        return world.freshCount ?? total;
      },
      tripDeleteFor: () => ({
        deleteTrip: (id) => {
          log.removed.push(id);
          return new Promise((resolve) => (world.settle = resolve));
        },
      }),
    },
    '@/lib/hard-delete/trip-delete-screen-core': load('lib/hard-delete/trip-delete-screen-core.ts'),
    '@/lib/trip-csv-export': { exportTripCsv: async () => ({ status: 'shared' }) },
    '@/stores/deleted-trips-store': store,
    '@/stores/proplus-store': { useProPlusStore: { getState: () => ({ loadStatus: { status: 'empty' }, data: {} }) } },
    '@/theme/tokens': theme,
  });
  const row = { id: 11, trip_id: 2, memo: 'メモ', image_uri: null, is_purchased: 0, currency: 'TWD', home_currency: 'JPY', foreign_amount: 1, jpy_amount: 5, created_at: '2026-01-01 00:00:00' };
  const read = async (value) => {
    if (world.fail) throw new Error('read');
    return value;
  };
  const total = counts[0] + counts[1];
  const Records = load('app/trip-records.tsx', {
    'expo-router': expoRouter,
    'expo-sqlite': { useSQLiteContext: () => DB },
    'react-native': rn,
    '@/components/domain': { CurrencyFlagImage: nothing },
    '@/components/domain/CategoryTile': { CategoryTile: nothing },
    '@/config/trip-colors': load('config/trip-colors.ts'),
    '@/components/photo-modal': { PhotoModal: nothing },
    '@/components/resilient-photo': { ResilientPhoto: nothing },
    '@/components/themed-text': { ThemedText: host('text') },
    '@/components/trip-delete': tripDelete,
    '@/components/ui': { PrimaryButton: nothing, SecondaryButton: nothing, SettingRow: nothing, SettingSection: host('section') },
    '@/db/queries/history': {
      deleteHistory: async () => world.write?.promise,
      markPurchased: async () => world.write?.promise,
      getBudgetTotalsForTrip: async () => read({ candidateCount: counts[0], purchasedCount: counts[1], candidateTotalJpy: 0, purchasedTotalJpy: 0 }),
      getHistoryCountForTrip: async () => read(total),
      getHistoryForTrip: async () => read(total > 0 ? [row] : []),
    },
    '@/db/queries/trips': { getTripById: async () => read(world.trip) },
    '@/hooks/use-proplus': { useProPlusAccess: () => 'hidden' },
    '@/hooks/use-purchases': { useIsPro: () => false },
    '@/hooks/use-trips': { useTrips: () => ({ activeTrip: { id: 1 }, isReadOnlyTrip: () => readOnly }) },
    '@/lib/trip-records-entry-core': { TRIP_RECORD_ADD_PATHNAME: '/trip-record-add', tripRecordsEntry: () => ({ proPlusRows: [], canAddRecord: false }) },
    '@/stores/deleted-trips-store': store,
    '@/theme/tokens': theme,
    '@/utils/budget-core': { EMPTY_BUDGET_TOTALS: { candidateCount: 0, purchasedCount: 0, candidateTotalJpy: 0, purchasedTotalJpy: 0 } },
    '@/utils/format': { formatForeign: String, formatHomeAmount: String },
    '@/utils/history-date-core': { deviceOffsetMinutesAt: () => 0, recordDateKey: () => '2026-01-01' },
    '@/utils/home-currency-core': { isDomesticRecord: () => false, isDomesticTrip: () => false, normalizeHomeCurrency: (v) => v, tripHomeCurrency: () => 'JPY' },
    '@/utils/resolve-image-uri': { deleteStoredPhotoFile: async () => {} },
    '@/hooks/use-discard-unsaved-photo': { useDiscardUnsavedPhoto: () => async () => 'kept' },
    '@/i18n': { useT: () => t },
    '@/utils/trip-period-core': { formatTripPeriod: () => null },
  }).default;
  const view = await render(h(Records));
  await view.act(flush);
  const act = (run) =>
    view.act(async () => {
      await run();
      await flush();
    });
  const last = () => log.alerts.at(-1);
  return {
    log, world, store, view, act, last,
    hasRow: () => view.text().includes('hardDelete.trip.row'),
    press: (label) => act(() => void log.press.get(label)()),
    alertPress: (label, alert = last()) => act(() => alert.buttons.find((b) => b.text === label).onPress?.()),
  };
}

const ROW = 'hardDelete.trip.row';

test('閲覧のみの旅行だけ赤い行。消すのは今見ている旅行（使用中の旅行ではない）。覆いの間は一覧と下のボタンを触れない', async () => {
  const s = await mount();
  ok(s.hasRow(), s.view.text());
  await s.press(ROW);
  ok(s.last().body.startsWith('hardDelete.trip.first.body{"count":3}\n\nhardDelete.trip.first.archived'), s.last().body);
  await s.alertPress('hardDelete.next');
  ok(s.last().body.startsWith('hardDelete.trip.second.bodyArchived'), s.last().body);
  deepEqual(s.log.removed, []);
  await s.alertPress('hardDelete.trip.confirm');
  deepEqual(s.log.removed, [2]);
  ok(s.view.text().includes('(覆い)'));
  deepEqual(s.log.behind, { list: 'none', footer: 'none' });
  await s.act(() => s.world.settle({ kind: 'done', droppedPhotos: 0, left: [] }));
  deepEqual(s.log.nav, ['RESET:(tabs),trip-list']);
  ok(s.view.text().includes('(覆い)'), '離れるまで覆う');
  ok(!s.view.text().includes('tripEdit.notFound'), s.view.text());

  const other = await mount({ readOnly: false });
  ok(!other.hasRow(), other.view.text());
});

test('終了していない閲覧のみの旅行：アーカイブを案内しない（1 回目は専用の文・2 回目は bodyArchived）', async () => {
  const s = await mount({ archived: false });
  await s.press(ROW);
  ok(s.last().body.includes('hardDelete.trip.first.readOnly'), s.last().body);
  ok(!s.last().body.includes('hardDelete.trip.first.archive'), s.last().body);
  await s.alertPress('hardDelete.next');
  ok(s.last().body.startsWith('hardDelete.trip.second.bodyArchived'), s.last().body);
});

test('記録が 0 件でも出す。件数は 0', async () => {
  const s = await mount({ counts: [0, 0] });
  await s.press(ROW);
  ok(s.last().body.startsWith('hardDelete.trip.first.body{"count":0}'), s.last().body);
});

test('読み直しで合計が読めなかった時は赤い行を出さない（0 件と言わない）。読み直せたら出る', async () => {
  const warn = console.warn;
  console.warn = () => {};
  try {
    const s = await mount();
    ok(s.hasRow());
    s.world.fail = true;
    await s.press('converter.status.candidate');
    ok(!s.hasRow(), s.view.text());
    s.world.fail = false;
    await s.press('converter.status.candidate');
    ok(s.hasRow(), '読み直せたら出る');
  } finally {
    console.warn = warn;
  }
});

test('記録の切り替え・記録の削除が動いている間は、旅行の削除を始めない', async () => {
  for (const start of [
    async (s) => s.press('converter.status.candidate'),
    async (s) => {
      await s.press('common.delete');
      await s.act(() => void s.last().buttons.find((b) => b.style === 'destructive').onPress());
    },
  ]) {
    const s = await mount();
    s.world.write = deferred();
    await start(s);
    const shown = s.log.alerts.length;
    await s.press(ROW);
    equal(s.log.alerts.length, shown + 1);
    deepEqual([s.last().title, s.last().body, s.log.reads], ['hardDelete.trip.name{"name":"台北"}', 'hardDelete.all.failed.busy', 0]);
    await s.act(() => s.world.write.resolve());
    await s.press(ROW);
    equal(s.last().title, 'hardDelete.trip.first.title{"name":"台北"}');
  }
});

test('消えた旅行の記録一覧は「見つかりません」。移れずに残った時も同じ', async () => {
  const gone = await mount({ deletedBefore: [2] });
  ok(gone.view.text().includes('tripEdit.notFound') && !gone.hasRow(), gone.view.text());
  const s = await mount({ moves: false });
  await s.press(ROW);
  await s.alertPress('hardDelete.next');
  await s.alertPress('hardDelete.trip.confirm');
  await s.act(() => s.world.settle({ kind: 'done', droppedPhotos: 0, left: [] }));
  ok(s.view.text().includes('tripEdit.notFound') && !s.hasRow() && !s.view.text().includes('(覆い)'), s.view.text());
});

test('確認の件数は、押した時に読み直した数（画面の合計が古くても）', async () => {
  const s = await mount();
  s.world.freshCount = 8;
  await s.press(ROW);
  ok(s.last().body.startsWith('hardDelete.trip.first.body{"count":8}'), s.last().body);
});

test('件数を読めない時は確認へ進まない。もう一度押せる', async () => {
  const warn = console.warn;
  console.warn = () => {};
  try {
    const s = await mount();
    s.world.countFail = true;
    await s.press(ROW);
    deepEqual([s.log.alerts.length, s.last().body], [1, 'hardDelete.failed.notStarted']);
    s.world.countFail = false;
    await s.press(ROW);
    equal(s.last().title, 'hardDelete.trip.first.title{"name":"台北"}');
  } finally {
    console.warn = warn;
  }
});

test('件数を読んでいる間の 2 度目の押しは読まない。確認は 1 つ', async () => {
  const s = await mount();
  s.world.countHold = deferred();
  await s.press(ROW);
  await s.press(ROW);
  deepEqual([s.log.reads, s.log.alerts.length], [1, 0]);
  await s.act(() => s.world.countHold.resolve());
  equal(s.log.alerts.length, 1);
});

test('件数を読む間に画面を離れた・記録の操作が始まった時は、確認を出さない', async () => {
  const away = await mount();
  away.world.countHold = deferred();
  await away.press(ROW);
  away.world.focused = false;
  await away.act(() => away.world.countHold.resolve());
  equal(away.log.alerts.length, 0);

  const s = await mount();
  s.world.countHold = deferred();
  s.world.write = deferred();
  await s.press(ROW);
  await s.press('converter.status.candidate');
  await s.act(() => s.world.countHold.resolve());
  deepEqual([s.log.alerts.length, s.last().body], [1, 'hardDelete.all.failed.busy']);
});
