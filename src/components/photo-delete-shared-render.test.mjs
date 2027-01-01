/**
 * H-X69：記録を消す4か所（旅行の記録・記録の詳細・カレンダー・「この旅行の履歴をすべて削除」）は、どの記録も使っていない写真だけを消す。
 * 4画面の**本物のソース**を描いて消す（本物の React・node:sqlite・片付けの hook）。偽物はファイル・Alert・表示の部品だけ。
 * 実機のファイルと expo-sqlite は確かめない。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { register } from 'node:module';
import { afterEach, test } from 'node:test';

import { React, h, host, load, render } from '../../tools/test-helpers/mini-render.mjs';

globalThis.__DEV__ = false;
register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { openExpoSqliteCompat } = await import('../../tools/store-assets/engine/fixtures/expo-sqlite-node.mjs');
const { migrateDatabase } = await import('../db/schema.ts');
const T = await import('../db/queries/trips.ts');
const historyQueries = await import('../db/queries/history.ts');
const saveFlow = await import('../db/queries/history-save-flow.ts');
const tripCoverConfig = await import('../config/trip-cover.ts');
const limits = await import('../config/limits.ts');
const categories = await import('../config/categories.ts');
const currencies = await import('../constants/currencies.ts');
const homeCore = await import('../utils/home-currency-core.ts');
const budgetCore = await import('../utils/budget-core.ts');
const itemRoute = await import('../utils/item-route-core.ts');
const resolveCore = await import('../utils/resolve-image-uri-core.ts');
const photoNames = await import('../lib/hard-delete/photo-names-core.ts');
const historyDate = await import('../utils/history-date-core.ts');
const localeDate = await import('../utils/locale-date-core.ts');
const weekdayKeys = await import('../i18n/weekday-keys.ts');

const DOCS = 'file:///var/mobile/Containers/Data/Application/NEW/Documents/';
const OLD = 'file:///var/mobile/Containers/Data/Application/OLD/Documents/';
const A = `${DOCS}photos/111.jpg`;
const B = `${DOCS}photos/222.jpg`;
const A_OLD = `${OLD}photos/111.jpg`;
const OUTSIDE = 'file:///var/mobile/Containers/Data/Application/NEW/Library/Caches/ImagePicker/pick.jpg';
const NESTED = `${DOCS}other/111.jpg`;
/** 端末に在るファイル */
const FILES = [A, B, OUTSIDE, NESTED];

const realWarn = console.warn;
const mounted = [];
afterEach(async () => {
  while (mounted.length) await mounted.pop()();
  console.warn = realWarn;
});

const flush = async () => {
  for (let i = 0; i < 12; i++) await new Promise((resolve) => setImmediate(resolve));
};
const t = (key, params) => (params ? `${key}${JSON.stringify(params)}` : key);
const nothing = () => null;
/** 描く前の要素の木の文（どの記録のボタンかを見分ける） */
const textOf = (node) => (Array.isArray(node) ? node.map(textOf).join(' ') : typeof node === 'string' ? node : node?.props ? textOf(node.props.children) : '');

/**
 * records：`[image_uri, { trip: 1|2, purchased }]`。記録の名前（memo）は並びの番号 `r0`…。
 * 旅行1が使用中。旅行2は別の旅行
 */
async function openWorld(records) {
  const real = openExpoSqliteCompat(':memory:');
  await migrateDatabase(real);
  const trip = () => T.insertTrip(real, { name: 't', budget_jpy: 0, base_currency: 'USD', target_currency: 'JPY', manual_rate: 150 });
  const trips = [await trip(), await trip()];
  const ids = [];
  for (const [index, [uri, { trip: n = 1, purchased = 0 } = {}]] of records.entries()) {
    const { lastInsertRowId } = await real.runAsync(
      "INSERT INTO conversion_history (currency, foreign_amount, jpy_amount, rate_used, trip_id, image_uri, memo, is_purchased) VALUES ('USD', 1, 150, 150, ?, ?, ?, ?)",
      trips[n - 1], uri, `r${index}`, purchased,
    );
    ids.push(lastInsertRowId);
  }
  const w = { real, db: { ...real }, trips, ids, files: new Set(FILES), deletes: [], alerts: [], backs: 0, reads: 0, failRead: false, activeTrip: await T.getTripById(real, trips[0]) };
  // 片付けの読み直し（全部の記録）の口。hook にだけ渡すので、SQL の文に頼らず数えて失敗させられる
  w.cleanupQueries = {
    ...historyQueries,
    getImageUris: async (...args) => {
      w.reads += 1;
      if (w.failRead) throw new Error('read failed');
      return historyQueries.getImageUris(...args);
    },
  };
  w.memos = async () => (await real.getAllAsync('SELECT memo FROM conversion_history ORDER BY id')).map((r) => r.memo);
  w.deleted = () => FILES.filter((f) => !w.files.has(f));
  return w;
}

function commonStubs(w) {
  const fileSystem = {
    documentDirectory: DOCS,
    deleteAsync: async (uri) => {
      w.deletes.push(uri);
      // 片付けが終わらない間を作る（`w.holdDelete`）
      await w.holdDelete;
      w.files.delete(uri);
    },
  };
  const Alert = { alert: (title, body, buttons) => w.alerts.push({ title, body, buttons }) };
  const resolveImageUri = load('utils/resolve-image-uri.ts', {
    'expo-file-system/legacy': fileSystem,
    'react-native': { Platform: { OS: 'ios' } },
    './resolve-image-uri-core': resolveCore,
  });
  const press = [];
  const cards = [];
  const rn = {
    Alert,
    Platform: { OS: 'ios' },
    useWindowDimensions: () => ({ width: 393, height: 852, fontScale: 1 }),
    View: host('view'),
    ScrollView: host('scroll'),
    FlatList: ({ data, renderItem, ListHeaderComponent }) =>
      h('list', null, ListHeaderComponent, data.map((item) => h(React.Fragment, { key: item.id }, renderItem({ item })))),
    Pressable: ({ children, onPress, accessibilityLabel, onAccessibilityAction }) => {
      const shown = typeof children === 'function' ? children({ pressed: false }) : children;
      press.push({ label: accessibilityLabel ?? textOf(shown), onPress });
      if (onAccessibilityAction) cards.push({ text: textOf(shown), act: onAccessibilityAction });
      return h('btn', null, shown);
    },
    StyleSheet: { create: (o) => o, absoluteFill: {}, hairlineWidth: 1 },
  };
  const stubs = {
    'expo-file-system/legacy': fileSystem,
    'expo-sqlite': { useSQLiteContext: () => w.db },
    'expo-image': { Image: nothing },
    'expo-symbols': { SymbolView: nothing },
    'react-native': rn,
    'react-native-safe-area-context': { SafeAreaView: host('safe') },
    '@/components/themed-text': { ThemedText: host('text') },
    '@/components/domain': { CategoryBadge: nothing, CategoryTile: nothing, CurrencyFlagImage: nothing, OtherHomeTotals: nothing },
    '@/config/trip-colors': load('config/trip-colors.ts'),
    '@/components/domain/CategoryTile': { CategoryTile: nothing },
    '@/components/domain/CategoryBadge': { CategoryBadge: nothing },
    '@/components/domain/TripTag': { TripTag: nothing },
    '@/lib/proplus/proplus-access-core': load('lib/proplus/proplus-access-core.ts'),
    '@/utils/calendar-marks-core': load('utils/calendar-marks-core.ts', { '../lib/proplus/trip-events-core': load('lib/proplus/trip-events-core.ts') }),
    '@/components/domain/RecordsHeader': { RecordsHeader: nothing },
    '@/components/fit-photo': { FitPhoto: nothing },
    '@/components/photo-modal': { PhotoModal: nothing },
    '@/components/resilient-photo': { ResilientPhoto: nothing },
    '@/components/proplus/proplus-shortcut': { RecordPlaceRow: nothing, ProPlusShortcut: nothing },
    '@/config/categories': categories,
    '@/constants/currencies': currencies,
    '@/constants/flags': { FLAG_IMAGES: {} },
    '@/db/queries/history': historyQueries,
    '@/db/queries/trips': T,
    '@/hooks/use-proplus': { useProPlusAccess: () => 'hidden', useProPlusEntryVisible: () => false, useProPlusShortcutBodyKey: (key) => key, useProPlusDataOnFocus: () => ({ data: { events: [] }, status: 'idle', blockedReason: null }) },
    '@/hooks/use-purchases': { useIsPro: () => false },
    '@/hooks/use-rate-labels': { useRateLabels: () => ({}) },
    '@/hooks/use-trips': { useTrips: () => ({ activeTrip: w.activeTrip, isReadOnlyTrip: () => false, loadTrips: async () => [] }) },
    '@/i18n': { useT: () => t, useAppLanguage: () => 'ja' },
    '@/i18n/region-format': { REGION_FORMAT: { clock: '24', firstWeekday: 0, separators: { decimal: '.' } }, REGIONAL_FORMATS: false },
    '@/i18n/weekday-keys': weekdayKeys,
    '@/stores/deleted-trips-store': { useDeletedTripsStore: (select) => select({ ids: new Set() }) },
    '@/theme/tokens': { featureColor: { schedule: {} }, onTripBase: {}, onTripSoft: {}, tripPalette: load('theme/tokens.ts').tripPalette, color: {}, radius: {}, shadow: { card: {} }, spacing: {}, typography: { bodyLg: {}, title: {} }, categoryColor: load('theme/tokens.ts').categoryColor, statusColor: { purchased: {}, candidate: {} } },
    '@/utils/budget-core': budgetCore,
    '@/utils/format': { formatForeign: String, formatHomeAmount: String, formatPlainAmount: String, formatTripRate: String },
    '@/utils/history-date-core': historyDate,
    '@/utils/home-currency-core': homeCore,
    '@/utils/item-route-core': itemRoute,
    '@/utils/locale-date-core': localeDate,
    '@/utils/money-core': { joinSymbolAndAmount: String },
    '@/utils/rate-source-core': { recordRateSourceRowText: () => null },
    '@/utils/tab-scroll-reset': { registerTabScrollReset: () => () => {} },
    '@/utils/text-fit': { AMOUNT_BOXES: { historySummary: [430, 60], itemDetailHero: [480, 36], tripListActive: [480, 68] }, cardInnerWidth: () => 0, MIN_AMOUNT_SCALE: 0.6, shrinkFloorWidth: () => 0 },
    '@/utils/resolve-image-uri': resolveImageUri,
    get '@/hooks/use-discard-unsaved-photo'() {
      return load('hooks/use-discard-unsaved-photo.ts', {
        'expo-sqlite': { useSQLiteContext: () => w.db },
        'expo-file-system/legacy': fileSystem,
        '@/db/queries/trip-cover': load('db/queries/trip-cover.ts', { '@/config/trip-cover': tripCoverConfig, '@/db/queries/history': w.cleanupQueries }),
        '@/utils/resolve-image-uri': resolveImageUri,
        '@/utils/unsaved-photo-core': load('utils/unsaved-photo-core.ts', { '@/lib/hard-delete/photo-names-core': photoNames }),
      });
    },
  };
  const realHistory = () =>
    load('hooks/use-history.ts', {
      'expo-sqlite': stubs['expo-sqlite'],
      '@/config/limits': limits,
      '@/db/queries/history': historyQueries,
      '@/db/queries/history-save-flow': saveFlow,
      '@/hooks/use-purchases': { useIsPro: () => false },
      '@/stores/trip-store': {
        useTripStore: Object.assign((select) => select({ activeTrip: w.activeTrip }), { getState: () => ({ setActiveTrip: () => {} }) }),
      },
      '@/utils/budget-core': budgetCore,
    });
  return { stubs, press, cards, realHistory };
}

async function show(Screen) {
  const view = await render(h(Screen));
  mounted.push(() => view.unmount());
  const act = (run = () => {}) =>
    view.act(async () => {
      await run();
      await flush();
    });
  await act();
  await act();
  return act;
}

/** 最後の確認の「削除」を押す */
const confirm = (w, act) => act(() => void w.alerts.at(-1).buttons.find((b) => b.style === 'destructive').onPress());

/** 4画面。どれも `target` 番目の記録を消す（「すべて削除」は使用中の旅行の全部） */
const SCREENS = {
  '旅行の記録': async (w, target) => {
    const { stubs, press } = commonStubs(w);
    const tripId = (await w.real.getFirstAsync('SELECT trip_id FROM conversion_history WHERE id = ?', w.ids[target])).trip_id;
    Object.assign(stubs, {
      'expo-router': { router: { back: () => (w.backs += 1), push() {} }, useFocusEffect: (run) => React.useEffect(() => run(), [run]), useLocalSearchParams: () => ({ id: String(tripId) }) },
      '@/components/trip-delete': { useTripDelete: () => ({ leaving: false, overlay: null }) },
      '@/components/ui': { PrimaryButton: nothing, SecondaryButton: nothing, SettingRow: nothing, SettingSection: host('section') },
      '@/lib/trip-records-entry-core': { TRIP_RECORD_ADD_PATHNAME: '/trip-record-add', tripRecordsEntry: () => ({ proPlusRows: [], canAddRecord: false }) },
      '@/utils/trip-period-core': { formatTripPeriod: () => null },
    });
    const act = await show(load('app/trip-records.tsx', stubs).default);
    const label = t('common.actionFor', { action: 'common.delete', name: `r${target}` });
    await act(() => press.findLast((p) => p.label === label).onPress());
    await confirm(w, act);
  },
  '記録の詳細': async (w, target) => {
    const { stubs, press, realHistory } = commonStubs(w);
    Object.assign(stubs, {
      'expo-router': {
        router: { canGoBack: () => true, back: () => (w.backs += 1), push() {}, replace: () => (w.backs += 1) },
        useFocusEffect: (run) => React.useEffect(() => run(), [run]),
        useLocalSearchParams: () => ({ id: String(w.ids[target]) }),
        usePathname: () => '/history/item-detail',
      },
      '@/hooks/use-history': realHistory(),
    });
    const act = await show(load('app/(tabs)/(records)/history/item-detail.tsx', stubs).default);
    await act(() => press.findLast((p) => p.label === 'common.delete').onPress());
    await confirm(w, act);
  },
  'カレンダー': async (w, target) => {
    const { stubs, press, cards } = commonStubs(w);
    Object.assign(stubs, {
      'expo-router': { router: { push() {} }, useFocusEffect: (run) => React.useEffect(() => run(), [run]) },
      '@/hooks/use-all-history': load('hooks/use-all-history.ts', {
        'expo-sqlite': stubs['expo-sqlite'],
        '@/db/queries/history': historyQueries,
        '@/db/queries/trips': T,
      }),
    });
    const act = await show(load('app/(tabs)/(records)/calendar/index.tsx', stubs).default);
    await act(() => press.findLast((p) => p.label.includes('date.today')).onPress());
    const card = cards.findLast((c) => c.text.split(' ').includes(`r${target}`));
    await act(() => card.act({ nativeEvent: { actionName: 'delete' } }));
    await confirm(w, act);
  },
  'すべて削除': async (w) => {
    const { stubs, realHistory } = commonStubs(w);
    const rows = {};
    Object.assign(stubs, {
      'expo-router': { router: { push() {}, back() {} }, useFocusEffect: () => {} },
      '@/components/domain/AllDataDeleteSheet': { AllDataDelete: nothing },
      '@/components/ui': { SettingRow: ({ label, onPress }) => ((rows[label] = onPress), null), SettingSection: host('section') },
      '@/config/feature-flags': { SHOW_PRO: true },
      '@/hooks/data-work-mark': { DATA_WORK_MARK: (w.mark ??= { current: 0 }) },
      '@/hooks/history-save-mark': { HISTORY_SAVE_MARK: { current: false } },
      '@/hooks/use-history': realHistory(),
      '@/lib/csv-export-core': {},
      '@/lib/csv-format-preference': { createCsvFormatChoice: () => ({ current: () => 'comma' }) },
      '@/lib/trip-csv-export': {},
    });
    const act = await show(load('app/data-management.tsx', stubs).default);
    await act(() => rows['dataManagement.clear.row.trip']());
    await confirm(w, act);
  },
};

/**
 * [形の名前, 記録, 1件を消す3画面で消える写真, 「すべて削除」で消える写真]。消すのは 0 番目。
 * 「すべて削除」は使用中の旅行（1）の全部を消す
 */
const SHAPES = [
  ['その記録だけの写真', [[A], [B]], [A], [A, B]],
  ['同じ旅行の2件が同じ写真', [[A], [A]], [], [A]],
  ['別の旅行の記録が同じ写真', [[A], [A, { trip: 2 }]], [], []],
  ['購入済みと候補が同じ写真', [[A, { purchased: 1 }], [A, { purchased: 0 }]], [], [A]],
  ['相手は古いコンテナの絶対パス（別の旅行）', [[A], [A_OLD, { trip: 2 }]], [], []],
  ['消す側が古いコンテナの絶対パス・相手は今のパス（別の旅行）', [[A_OLD], [A, { trip: 2 }]], [], []],
  ['消す側が古いコンテナの絶対パス・使うのはその記録だけ', [[A_OLD], [B, { trip: 2 }]], [A], [A]],
  ['相手は相対パス（別の旅行）', [[A], ['photos/111.jpg', { trip: 2 }]], [], []],
  ['相手は大文字の名前（似ていたら残す）', [[A], [`${DOCS}photos/111.JPG`, { trip: 2 }]], [], []],
  ['photos/ の外の写真', [[OUTSIDE], [B, { trip: 2 }]], [], []],
  ['photos/ でないフォルダーの同じ名前', [[NESTED], [B, { trip: 2 }]], [], []],
  ['写真なし', [[null], [B, { trip: 2 }]], [], []],
];

for (const [screen, run] of Object.entries(SCREENS)) {
  const all = screen === 'すべて削除';
  for (const [name, records, one, many] of SHAPES) {
    test(`${screen}：${name}`, async () => {
      const w = await openWorld(records);
      await run(w, 0);
      deepEqual(await w.memos(), records.map((_, i) => `r${i}`).filter((_, i) => (all ? records[i][1]?.trip === 2 : i !== 0)), '記録は今までどおり消える');
      deepEqual(w.deleted(), all ? many : one);
    });
  }

  test(`${screen}：DB の読み直しが失敗したら、写真は残す（記録は消える）`, async () => {
    const w = await openWorld([[A]]);
    w.failRead = true;
    await run(w, 0);
    equal(w.reads, 1);
    deepEqual(await w.memos(), []);
    deepEqual(w.deletes, []);
  });

  test(`${screen}：記録の削除が失敗したら、写真は消さない`, async () => {
    console.warn = () => {};
    const w = await openWorld([[A]]);
    w.db.runAsync = async (sql, ...p) => {
      if (/DELETE FROM conversion_history/.test(sql)) throw new Error('delete failed');
      return w.real.runAsync(sql, ...p);
    };
    await run(w, 0);
    deepEqual(await w.memos(), ['r0']);
    deepEqual(w.deletes, []);
    equal(w.reads, 0, '写真の片付け（読み直し）へ進まない');
    equal(w.backs, 0, '画面を戻らない');
    equal(w.alerts.at(-1).title, all ? 'dataManagement.alert.clearFailed.title' : 'itemDetail.alert.deleteFailed.title');
  });

  test(`${screen}：記録が 500 件を超えても、読み直しは欠けない（最初と最後の記録が指す写真も残る）`, async () => {
    // 残る側：旅行2の、最初の記録と最後の記録。間の 600 件は別の日（カレンダーに描かない）
    const fillers = Array.from({ length: 600 }, (_, i) => [`${DOCS}photos/f${i}.jpg`, { trip: 2 }]);
    const records = [[A], [B], [A, { trip: 2 }], ...fillers, [B, { trip: 2 }]];
    const w = await openWorld(records);
    await w.real.runAsync("UPDATE conversion_history SET created_at = '2000-01-01 00:00:00' WHERE id BETWEEN ? AND ?", w.ids[3], w.ids[602]);
    await run(w, 0);
    if (!all) await run(w, 1);
    deepEqual((await w.memos()).slice(0, 1), ['r2']);
    deepEqual(w.deletes, []);
  });
}

test('記録の詳細：削除できた時は 1 回だけ画面を戻る', async () => {
  const w = await openWorld([[A]]);
  await SCREENS['記録の詳細'](w, 0);
  equal(w.backs, 1);
});

for (const failRead of [false, true]) {
  test(`すべて削除：写真 200 枚でも読み直しは 1 回${failRead ? '。失敗したら 1 枚も消さない' : ''}`, async () => {
    const photos = Array.from({ length: 200 }, (_, i) => `${DOCS}photos/${1000 + i}.jpg`);
    const w = await openWorld(photos.map((uri) => [uri]));
    for (const uri of photos) w.files.add(uri);
    w.failRead = failRead;
    await SCREENS['すべて削除'](w, 0);
    equal(w.reads, 1);
    deepEqual(await w.memos(), []);
    deepEqual([...w.deletes].sort(), failRead ? [] : [...photos].sort());
  });
}

test('使用中の旅行が無い：まとめて消す行が出ず、記録も写真も残る（H-X86）', async () => {
  const w = await openWorld([[A], [A, { trip: 2 }], [B, { trip: 2 }]]);
  w.activeTrip = null;
  const { stubs, realHistory } = commonStubs(w);
  const rows = {};
  Object.assign(stubs, {
    'expo-router': { router: { push() {}, back() {} }, useFocusEffect: () => {} },
    '@/components/domain/AllDataDeleteSheet': { AllDataDelete: nothing },
    '@/components/ui': { SettingRow: ({ label, onPress }) => ((rows[label] = onPress), null), SettingSection: host('section') },
    '@/config/feature-flags': { SHOW_PRO: true },
    '@/hooks/data-work-mark': { DATA_WORK_MARK: { current: 0 } },
    '@/hooks/history-save-mark': { HISTORY_SAVE_MARK: { current: false } },
    '@/hooks/use-history': realHistory(),
    '@/lib/csv-export-core': {},
    '@/lib/csv-format-preference': { createCsvFormatChoice: () => ({ current: () => 'comma' }) },
    '@/lib/trip-csv-export': {},
  });
  await show(load('app/data-management.tsx', stubs).default);
  deepEqual(Object.keys(rows).filter((key) => key.startsWith('dataManagement.clear')), []);
  deepEqual(await w.memos(), ['r0', 'r1', 'r2']);
  deepEqual([w.deletes, w.alerts.length], [[], 0]);
});

test('いろいろな共有の形（決まった種・60通り×4画面）：消えるのは消した記録の写真だけで、残る記録が指す写真は消えない', async () => {
  const URIS = [A, B, A_OLD, `${OLD}photos/222.jpg`, 'photos/111.jpg', OUTSIDE, NESTED, null];
  const fileOf = (uri) => (uri === null ? null : resolveCore.resolveImageUriWith(uri, DOCS, false));
  let seed = 7;
  const pick = (n) => (seed = (seed * 48271) % 2147483647) % n;
  let removed = 0;
  for (let round = 0; round < 60; round++) {
    const records = Array.from({ length: 2 + pick(4) }, (_, i) => [URIS[pick(URIS.length)], { trip: i === 0 ? 1 : 1 + pick(2), purchased: pick(2) }]);
    for (const [screen, run] of Object.entries(SCREENS)) {
      const w = await openWorld(records);
      await run(w, 0);
      const left = new Set(await w.memos());
      const gone = records.filter((_, i) => !left.has(`r${i}`)).map(([uri]) => fileOf(uri));
      const kept = records.filter((_, i) => left.has(`r${i}`)).map(([uri]) => uri);
      for (const file of w.deleted()) {
        const where = `${screen} ${round} ${file} ${JSON.stringify(records)}`;
        ok(gone.includes(file), `消した記録の写真ではない：${where}`);
        ok(!kept.some((uri) => uri !== null && (fileOf(uri) === file || (uri.startsWith('photos/') && file.endsWith(uri)))), `残る記録の写真：${where}`);
      }
      removed += w.deleted().length;
      while (mounted.length) await mounted.pop()();
    }
  }
  equal(removed > 0, true);
});

test('すべて削除：写真の片付けが終わるまで、データの作業の印を持つ', async () => {
  const w = await openWorld([[A]]);
  let release;
  w.holdDelete = new Promise((resolve) => (release = resolve));
  await SCREENS['すべて削除'](w, 0);
  deepEqual([w.deletes, w.mark.current], [[A], 1], '片付けの途中');
  release();
  await flush();
  equal(w.mark.current, 0);
});
