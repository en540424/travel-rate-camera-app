/**
 * 旅行の表紙（H-X99）：旅行の一覧・無料と Pro の旅行タブのカード、文字を大きくした時の記録の一覧。
 * 本物の画面と本物の `TripCover`（写真の切り方まで）を描く。偽物は土台の部品と読み込みの hook だけ。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

import { h, load, React, render } from '../../tools/test-helpers/mini-render.mjs';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const [tokens, tripColors, coverConfig, crop, budgetCore, textFit, homeCore, periodCore, categories] = await Promise.all(
  ['theme/tokens', 'config/trip-colors', 'config/trip-cover', 'utils/cover-crop-core', 'utils/budget-core', 'utils/text-fit', 'utils/home-currency-core', 'utils/trip-period-core', 'config/categories']
    .map((p) => import(`../${p}.ts`)),
);
const { tripPalette } = tokens;

const t = (key, params) => (params ? `${key}${Object.values(params).join(',')}` : key);
const nothing = () => null;
const flat = (style) => Object.assign({}, ...[typeof style === 'function' ? style({ pressed: false }) : style].flat(Infinity).filter(Boolean));

/** 描いた節に、渡された props を残す（木をたどって見る） */
const host = (name) =>
  function Host(props) {
    return h(name, { ref: (node) => node && (node.props_ = props) }, typeof props.children === 'function' ? props.children({ pressed: false }) : props.children);
  };
const View = host('view');
const Text = host('text');

const screen = { width: 320, fontScale: 1 };
const rn = {
  View,
  ScrollView: host('scroll'),
  Pressable: host('pressable'),
  TouchableOpacity: host('button'),
  Platform: { OS: 'ios' },
  Alert: { alert: nothing },
  StyleSheet: { create: (o) => o, hairlineWidth: 1 },
  useWindowDimensions: () => ({ width: screen.width, height: 640, fontScale: screen.fontScale }),
  FlatList: ({ data, renderItem, ListHeaderComponent }) =>
    h(View, null, ListHeaderComponent, data.map((item) => h(React.Fragment, { key: item.id }, renderItem({ item })))),
};
const common = {
  'react-native': rn,
  '@/components/themed-text': { ThemedText: Text },
  '@/i18n': { useT: () => t, useAppLanguage: () => 'ja' },
  '@/theme/tokens': tokens,
  '@/config/trip-colors': tripColors,
};
const cover = load('components/domain/TripCover.tsx', {
  'expo-image': { Image: host('image') },
  'react-native': rn,
  '@/config/trip-cover': coverConfig,
  '@/lib/trip-cover-files': { coverPhotoUri: (photo) => `file:${photo}` },
  '@/theme/tokens': tokens,
  '@/utils/cover-crop-core': crop,
});

async function draw(element) {
  let box;
  const view = await render(h('box', { ref: (node) => node && (box = node) }, element));
  const all = (test_, node = box, out = []) => {
    if (node.props_ && test_(node)) out.push(node);
    for (const child of node.childNodes) all(test_, child, out);
    return out;
  };
  const words = (node) => (node.nodeType === 3 ? node.nodeValue : node.childNodes.map(words).join(''));
  const named = (name, from) => all((n) => n.nodeName === name, from);
  const textNode = (value) => {
    const found = named('TEXT').filter((n) => words(n) === value);
    equal(found.length, 1, `文が 1 つ：${value}`);
    return found[0];
  };
  return {
    view, all, named, words, textNode,
    has: (value) => named('TEXT').some((n) => words(n).includes(value)),
    styled: (test_) => named('VIEW').filter((n) => test_(flat(n.props_.style))),
    /** 枠と写真の大きさを届ける（iPhone の測定の代わり） */
    async load_(index = 0) {
      const frame = all((n) => n.props_.onLayout !== undefined)[index];
      await view.act(() => frame.props_.onLayout({ nativeEvent: { layout: { width: 288, height: 172 } } }));
      await view.act(() => named('IMAGE', frame)[0].props_.onLoad({ source: { width: 900, height: 1600 } }));
      return named('IMAGE', frame)[0];
    },
    async fail(uri) {
      const image = named('IMAGE').find((n) => n.props_.source.uri === uri);
      await view.act(() => image.props_.onError());
    },
  };
}
const parent = (root, node) => root.all((n) => n.childNodes.includes(node))[0];

/* ───────── 旅行の一覧 ───────── */

const trip = (id, over = {}) => ({
  id, name: `旅${id}`, color: 'sea', is_active: 0, archived_at: null, base_currency: 'USD', target_currency: 'JPY', budget_jpy: 60000,
  started_at: '2026-12-01', ended_at: '2026-12-05', created_at: '2026-11-01', cover_photo: null, ...over,
});
const LONG = 'とても長い名前の旅行。ハワイと台北とソウルをまわる年末年始の家族旅行';

async function list(trips, { fontScale = 1, width = 320 } = {}) {
  Object.assign(screen, { fontScale, width });
  const Screen = load('app/trip-list.tsx', {
    ...common,
    'expo-router': { router: { push: nothing }, useFocusEffect: nothing, useNavigationContainerRef: () => ({}) },
    'expo-symbols': { SymbolView: host('symbol') },
    '@/components/domain': { CurrencyFlagImage: nothing },
    '@/components/domain/TripCover': cover,
    '@/components/domain/TripLimitSheet': { TripLimitSheet: nothing },
    '@/components/navigation/open-history-list': { openHistoryList: nothing },
    '@/hooks/use-all-history': { useAllHistory: () => ({ tripMap: new Map(trips.map((x) => [x.id, x])), totalsByTrip: new Map(), reload: nothing }) },
    '@/hooks/use-resolved-trip-rate': { useRateNow: () => new Date(0) },
    '@/hooks/use-active-trip-rate': { useStaleOk: () => () => false },
    '@/hooks/use-trips': { useTrips: () => ({ activeTrip: trips[0], switchTrip: nothing, endCurrentAndSwitchTrip: nothing, isReadOnlyTrip: () => false }) },
    '@/hooks/use-rate-labels': { useRateLabels: () => ({}) },
    '@/utils/budget-core': budgetCore,
    '@/utils/format': { formatHomeAmount: String },
    '@/utils/home-currency-core': homeCore,
    '@/utils/text-fit': textFit,
    '@/utils/trip-period-core': periodCore,
    '@/utils/trip-rate-text': { tripShortRateText: () => '1 USD = 150円' },
  }).default;
  return draw(h(Screen));
}

const thumbs = (s) => s.styled((st) => st.width === 64 && st.height === 64);
const activeKept = (s) => {
  for (const value of ['history.summary.remainingBudget', '60000', 'trip.stat.candidate0', 'trip.stat.purchased0', 'common.edit', 'tripList.viewHistory']) ok(s.has(value), value);
};

test('一覧・表紙なし：使用中は今のカード、ほかは色の地にかばん。点・旅行名・期間・「終了」の札は残る', async () => {
  const s = await list([trip(1, { is_active: 1 }), trip(2, { color: 'forest' }), trip(3, { color: 'sand', archived_at: '2026-12-06' })]);
  equal(s.named('IMAGE').length, 0);
  activeKept(s);
  equal(s.styled((st) => st.minHeight === 172).length, 0);
  const boxes = thumbs(s);
  deepEqual(boxes.map((n) => flat(n.props_.style).backgroundColor), [tripPalette.forest.base, tripPalette.sand.base]);
  for (const box of boxes) {
    equal(flat(box.props_.style).borderRadius, 13);
    equal(box.props_.accessibilityElementsHidden, true, '小さい絵は読み上げない');
    equal(s.named('SYMBOL', box)[0].props_.name.ios, 'suitcase.fill');
  }
  equal(s.styled((st) => st.width === 10).length, 2);
  ok(s.has('trip.badge.ended') && s.has('tripList.useTrip') && s.has('tripList.archivedHint'));
});

test('一覧・表紙あり：使用中は 172pt の写真に「使用中」と旅行名・期間・通貨を重ね、予算とボタンは下に残る', async () => {
  const s = await list([trip(1, { is_active: 1, name: LONG, cover_photo: 'a.jpg' }), trip(2, { cover_photo: 'b.jpg' })]);
  const [frame] = s.styled((st) => st.minHeight === 172);
  equal(flat(frame.props_.style).overflow, 'hidden');
  equal(flat(frame.props_.style).height, undefined, '文字が多ければ伸びる');
  const inside = s.words(frame);
  for (const value of ['trip.badge.inUse', LONG, 'date.monthDayShort', '1 USD = 150円']) ok(inside.includes(value), value);
  ok(!inside.includes('history.summary.remainingBudget'), '予算は写真の下');
  activeKept(s);
  equal(s.textNode(LONG).props_.numberOfLines, undefined, '長い旅行名は切らない');
  equal(flat(s.textNode(LONG).props_.style).color, '#FFFFFF');
  equal(flat(s.textNode('trip.badge.inUse').props_.style).color, tripPalette.sea.base);
  ok(s.styled((st) => st.backgroundColor === tokens.coverColor.shade).length > 0, '文字の後ろを暗くする');
  const image = await s.load_(0);
  ok(flat(image.props_.style).width > 0, '測った後に写真を出す');
  equal(image.props_.source.uri, 'file:a.jpg');
  equal(thumbs(s).length, 1);
  equal(s.named('IMAGE', thumbs(s)[0])[0].props_.source.uri, 'file:b.jpg');
  equal(s.named('SYMBOL', thumbs(s)[0]).length, 0);
});

test('一覧：読めない写真は表紙なしと同じに戻る。ほかの行の写真は残る', async () => {
  const s = await list([trip(1, { is_active: 1, cover_photo: 'a.jpg' }), trip(2, { cover_photo: 'b.jpg' }), trip(3, { cover_photo: 'c.jpg' })]);
  await s.fail('file:b.jpg');
  deepEqual(s.named('IMAGE').map((n) => n.props_.source.uri), ['file:a.jpg', 'file:c.jpg']);
  equal(s.named('SYMBOL', thumbs(s)[0]).length, 1);
  await s.fail('file:a.jpg');
  equal(s.styled((st) => st.minHeight === 172).length, 0);
  equal(s.styled((st) => st.padding === 16 && st.backgroundColor === tripPalette.sea.base).length, 1, '今のカードに戻る');
  activeKept(s);
});

test('一覧：ほかの旅行の長い名前は等倍で 2 行まで、大きい文字では切らない。名前とレートは分けて折り返せる', async () => {
  for (const [fontScale, lines] of [[1, 2], [2, undefined]]) {
    const s = await list([trip(1, { is_active: 1 }), trip(2, { name: LONG })], { fontScale });
    equal(s.textNode(LONG).props_.numberOfLines, lines);
    equal(s.textNode('旅1').props_.numberOfLines, fontScale === 1 ? 1 : undefined);
    const top = parent(s, parent(s, s.textNode(LONG)));
    equal(flat(top.props_.style).flexWrap, 'wrap');
  }
});

test('一覧：「終了」の札は、等倍では名前の行の中、大きい文字では外', async () => {
  for (const [fontScale, inRow] of [[1, true], [2, false]]) {
    const s = await list([trip(1, { is_active: 1 }), trip(2, { archived_at: '2026-12-06' })], { fontScale });
    const nameWrap = parent(s, s.textNode('旅2'));
    equal(s.words(nameWrap).includes('trip.badge.ended'), inRow);
    ok(s.has('trip.badge.ended'));
  }
});

/* ───────── 旅行タブの「現在の旅行」カード ───────── */

async function card(activeTrip, { fontScale = 1 } = {}) {
  Object.assign(screen, { fontScale, width: 320 });
  const { CurrentTripCard } = load('components/domain/CurrentTripCard.tsx', {
    ...common,
    'expo-router': { router: { push: nothing } },
    '@/components/domain/CurrencyFlagImage': { CurrencyFlagImage: nothing },
    '@/components/domain/TripCover': cover,
    '@/constants/camera-screen': { FALLBACK_BUDGET_JPY: 0 },
    '@/hooks/use-rate-labels': { useRateLabels: () => ({}) },
    '@/utils/format': { formatHomeAmount: String, formatManualRate: () => '1 USD = 150円' },
    '@/utils/home-currency-core': homeCore,
    '@/utils/rate-source-core': { rateFormatSource: () => null },
    '@/utils/trip-period-core': periodCore,
    '@/utils/trip-stats': { getTripStatsForDisplay: () => ({ remainingBudget: 12345 }) },
  });
  return draw(h(CurrentTripCard, { activeTrip, budgetTotals: {}, resolvedRate: { rate: 150 }, onSwitch: nothing }));
}
const CARD_TEXTS = ['trip.badge.inUse', 'history.summary.remainingBudget', '12345', '1 USD = 150円', 'date.monthDayShort', 'trip.action.edit', 'settings.hero.switch'];

test('カード・表紙あり：276pt の写真に、今の文とボタン 2 つを全部載せる', async () => {
  const s = await card(trip(1, { name: LONG, cover_photo: 'a.jpg' }));
  const [frame] = s.styled((st) => st.minHeight === 276);
  equal(flat(frame.props_.style).overflow, 'hidden');
  equal(flat(frame.props_.style).height, undefined);
  ok(flat(frame.props_.style).paddingTop >= 60, '薄くなる帯が切れない');
  for (const value of [LONG, 'USD → JPY', ...CARD_TEXTS]) ok(s.words(frame).includes(value), value);
  equal(s.named('BUTTON', frame).length, 2);
  equal(s.named('IMAGE', frame)[0].props_.source.uri, 'file:a.jpg');
  equal(s.textNode(LONG).props_.numberOfLines, undefined, '写真のカードは長い旅行名を切らない');
  equal(flat(parent(s, s.textNode(LONG)).props_.style).flexWrap, 'wrap', '札が名前の幅を取らない');
});

test('カード：表紙なし・読めない写真は、旅行の色の地', async () => {
  const none = await card(trip(1));
  equal(none.named('IMAGE').length, 0);
  const broken = await card(trip(1, { cover_photo: 'a.jpg' }));
  await broken.fail('file:a.jpg');
  for (const s of [none, broken]) {
    equal(s.styled((st) => st.minHeight === 276).length, 0);
    equal(s.styled((st) => st.padding === 18 && st.backgroundColor === tripPalette.sea.base).length, 1);
    for (const value of CARD_TEXTS) ok(s.has(value), value);
  }
});

test('カード・幅 320：名前の行と通貨は別の子で、入らなければ次の行へ送る（写真の有無に関わらず）', async () => {
  for (const cover_photo of [null, 'a.jpg']) {
    const s = await card(trip(1, { name: 'ハワイ', cover_photo }));
    const nameWrap = parent(s, s.textNode('ハワイ'));
    const row = parent(s, nameWrap);
    equal(flat(row.props_.style).flexWrap, 'wrap');
    equal(s.words(nameWrap), 'ハワイtrip.badge.inUse', '通貨は名前の行の外');
    ok(s.words(row).includes('USD → JPY'));
  }
});

test('カード：旅行名は等倍で 1 行、大きい文字では切らず、予算とレートも折り返せる', async () => {
  const normal = await card(trip(1, { name: LONG }));
  equal(normal.textNode(LONG).props_.numberOfLines, 1);
  equal(normal.styled((st) => st.flexWrap === 'wrap' && st.alignItems === 'flex-end').length, 0);
  const large = await card(trip(1, { name: LONG }), { fontScale: 2 });
  equal(large.textNode(LONG).props_.numberOfLines, undefined);
  equal(large.styled((st) => st.flexWrap === 'wrap' && st.alignItems === 'flex-end').length, 1);
});

/* ───────── 記録の一覧 ───────── */

const record = { id: 1, trip_id: 1, memo: LONG, currency: 'USD', home_currency: 'JPY', foreign_amount: 10, jpy_amount: 123456789, is_purchased: 0, category: null, image_uri: null, created_at: '2026-12-01 00:00:00' };
const recordParts = {
  ...common,
  '@/components/domain': { CurrencyFlagImage: nothing },
  '@/components/domain/CategoryTile': { CategoryTile: nothing },
  '@/components/resilient-photo': { ResilientPhoto: nothing },
  '@/config/categories': categories,
  '@/utils/format': { formatForeign: String, formatHomeAmount: String, formatTripRate: String },
  '@/utils/home-currency-core': homeCore,
};

async function history({ fontScale }) {
  Object.assign(screen, { fontScale, width: 320 });
  const Screen = load('app/(tabs)/(records)/history/index.tsx', {
    ...recordParts,
    'expo-router': { router: { push: nothing }, useFocusEffect: nothing },
    'react-native-safe-area-context': { SafeAreaView: host('safe') },
    '@/components/domain/CategoryBadge': { CategoryBadge: nothing },
    '@/components/domain/RecordsHeader': { RecordsHeader: nothing },
    '@/components/domain/StatusBadge': { StatusBadge: nothing },
    '@/components/ui': { EmptyState: nothing },
    '@/components/proplus/proplus-shortcut': { ProPlusShortcut: nothing },
    '@/constants/camera-screen': { FALLBACK_BUDGET_JPY: 0 },
    '@/config/feature-flags': { SHOW_PRO: false },
    '@/db/queries/history': { FREE_HISTORY_LIMIT: 100, HISTORY_LIST_LIMIT: 500 },
    '@/hooks/use-history': { useHistory: () => ({ history: [record], totalCount: 1, budgetTotals: {}, reload: nothing }) },
    '@/hooks/use-purchases': { useIsPro: () => false },
    '@/hooks/use-proplus': { useProPlusEntryVisible: () => false, useProPlusShortcutBodyKey: (k) => k },
    '@/hooks/use-active-trip-rate': { useActiveTripRate: () => null },
    '@/hooks/use-trips': { useTrips: () => ({ activeTrip: trip(1) }) },
    '@/hooks/use-rate-labels': { useRateLabels: () => ({}) },
    '@/i18n/region-format': { REGION_FORMAT: {} },
    '@/utils/history-date-core': { deviceOffsetMinutesAt: () => 0, recordClock: () => ({ hours: 1, minutes: 2 }), recordDateKey: () => '2026-01-01', toDateKey: () => '2026-12-31', relativeDay: () => null, monthDayOfKey: () => ({ month: 1, day: 1 }) },
    '@/utils/locale-date-core': { formatClockTime: () => '01:02', monthDayOfKey: () => ({ month: 1, day: 1 }), relativeDay: () => null, toDateKey: () => '2026-12-31' },
    '@/utils/tab-scroll-reset': { registerTabScrollReset: () => nothing },
    '@/utils/text-fit': textFit,
    '@/utils/trip-stats': { getTripStatsForDisplay: () => ({ remainingBudget: 1, purchasedTotalJpy: 0, candidateTotalJpy: 0 }) },
  }).default;
  return draw(h(Screen));
}

async function tripRecords({ fontScale }) {
  Object.assign(screen, { fontScale, width: 320 });
  const Screen = load('app/trip-records.tsx', {
    ...recordParts,
    'expo-router': { router: { push: nothing, back: nothing }, useFocusEffect: (run) => React.useEffect(() => run(), [run]), useLocalSearchParams: () => ({ id: '1' }) },
    'expo-sqlite': { useSQLiteContext: () => db },
    '@/components/photo-modal': { PhotoModal: nothing },
    '@/components/trip-delete': { useTripDelete: () => ({ behind: {}, overlay: null, row: nothing, leaving: false }) },
    '@/components/ui': { PrimaryButton: nothing, SecondaryButton: nothing, SettingRow: nothing, SettingSection: nothing },
    '@/db/queries/history': {
      getBudgetTotalsForTrip: async () => budgetCore.EMPTY_BUDGET_TOTALS,
      getHistoryCountForTrip: async () => 1,
      getHistoryForTrip: async () => [record],
    },
    '@/db/queries/trips': { getTripById: async () => trip(1) },
    '@/hooks/use-discard-unsaved-photo': { useDiscardUnsavedPhoto: () => nothing },
    '@/hooks/use-proplus': { useProPlusAccess: () => 'hidden' },
    '@/hooks/use-purchases': { useIsPro: () => false },
    '@/hooks/use-trips': { useTrips: () => ({ isReadOnlyTrip: () => false }) },
    '@/lib/trip-records-entry-core': { tripRecordsEntry: () => ({ proPlusRows: [], canAddRecord: false }) },
    '@/stores/deleted-trips-store': { useDeletedTripsStore: (select) => select({ ids: new Set() }) },
    '@/utils/budget-core': budgetCore,
    '@/utils/history-date-core': { deviceOffsetMinutesAt: () => 0, recordDateKey: () => '2026-12-01' },
    '@/utils/trip-period-core': periodCore,
  }).default;
  const s = await draw(h(Screen));
  await s.view.act(() => new Promise((resolve) => setImmediate(resolve)));
  return s;
}
const db = {};

/** 品名・日付・額の行数と、それぞれを包む枠の形 */
function cardShape(s) {
  const title = s.textNode(LONG);
  const amount = s.textNode('123456789');
  const sub = s.named('TEXT').find((n) => s.words(n).startsWith('history.cardSub.foreign'));
  const mid = parent(s, title);
  const right = parent(s, amount);
  return { lines: [title, sub, amount].map((n) => n.props_.numberOfLines), mid: flat(mid.props_.style), right: flat(right.props_.style), row: flat(parent(s, mid).props_.style) };
}

test('記録の一覧（履歴）：等倍は今のまま 1 行で額は横。大きい文字は行数を絞らず、額は品名の下', async () => {
  const normal = cardShape(await history({ fontScale: 1.34 }));
  deepEqual(normal.lines, [1, 1, 1]);
  deepEqual([normal.row.flexDirection, normal.mid.flex], ['row', 1]);
  for (const fontScale of [1.35, 2]) {
    const large = cardShape(await history({ fontScale }));
    deepEqual(large.lines, [undefined, undefined, undefined]);
    deepEqual([large.row.flexDirection, large.mid.flex], ['column', 0]);
  }
});

test('記録の一覧（旅行の記録）：等倍は今のまま。大きい文字は行数を絞らず、額は次の行・操作も折り返す', async () => {
  const normal = await tripRecords({ fontScale: 1 });
  const before = cardShape(normal);
  deepEqual(before.lines, [1, 1, 1]);
  deepEqual([before.row.flexWrap, before.right.flexBasis], [undefined, undefined]);
  const s = await tripRecords({ fontScale: 2 });
  const large = cardShape(s);
  deepEqual(large.lines, [undefined, undefined, undefined]);
  deepEqual([large.row.flexWrap, large.right.flexBasis], ['wrap', '100%']);
  equal(flat(parent(s, parent(s, s.textNode('common.edit'))).props_.style).flexWrap, 'wrap');
});
