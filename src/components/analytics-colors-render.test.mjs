/**
 * 分析の面の配色（2026-12-31 Human 決定）：積み上げの棒・凡例・カテゴリー別の帯と一覧・旅行の色の点を、本物のソースと本物の辞書で描く。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { register } from 'node:module';
import { afterEach, test } from 'node:test';

import { h, load, React, render } from '../../tools/test-helpers/mini-render.mjs';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { DICTIONARIES } = await import('../i18n/dict/index.ts');
const { translate } = await import('../i18n/i18n-core.ts');
const analyticsCore = await import('../utils/analytics-core.ts');
const format = await import('../utils/format.ts');
const historyDate = await import('../utils/history-date-core.ts');
const homeCurrency = await import('../utils/home-currency-core.ts');
const localeDate = await import('../utils/locale-date-core.ts');

const drawn = [];
const record = (kind) =>
  function Recorded(props) {
    drawn.push({ kind, props });
    const children = typeof props.children === 'function' ? props.children({ pressed: false }) : props.children;
    return h(kind, null, children);
  };
const all = (kind) => drawn.filter((d) => d.kind === kind).map((d) => d.props);
const flat = (style) =>
  Array.isArray(style) ? Object.assign({}, ...style.map(flat)) : typeof style === 'function' ? flat(style({ pressed: false })) : style || {};

const reactNative = {
  StyleSheet: { create: (s) => s, hairlineWidth: 1 },
  View: record('view'),
  Text: record('text'),
  Pressable: record('pressable'),
  ScrollView: record('scroll'),
};
const tokens = load('theme/tokens.ts');
const categories = load('config/categories.ts');
const tripColors = load('config/trip-colors.ts');
const i18n = {
  useT: () => (key, params) => translate(DICTIONARIES, 'ja', key, params),
  useAppLanguage: () => 'ja',
};
const weekdayKeys = load('i18n/weekday-keys.ts');
const stubs = {
  'react-native': reactNative,
  '@/i18n': i18n,
  '@/i18n/weekday-keys': weekdayKeys,
  '@/theme/tokens': tokens,
  '@/config/categories': categories,
  '@/utils/analytics-core': analyticsCore,
  '@/utils/format': format,
};
const { SpendBarChart } = load('components/domain/SpendBarChart.tsx', stubs);
const { CategorySpendCard } = load('components/domain/CategorySpendCard.tsx', {
  ...stubs,
  './ProFeatureBadge': { ProFeatureBadge: record('badge') },
});

const { categoryColor, tripPalette } = tokens;
let view;
afterEach(async () => {
  await view?.unmount();
  view = undefined;
  drawn.length = 0;
});
async function draw(element) {
  await view?.unmount();
  drawn.length = 0;
  view = await render(element);
  return view;
}
const hidden = (props) => props.accessibilityElementsHidden === true && props.importantForAccessibility === 'no-hide-descendants';

const entry = (dateKey, jpyAmount, category) => ({ dateKey, isPurchased: true, jpyAmount, category });
const ENTRIES = [
  entry('2026-03-01', 500, null),
  entry('2026-03-01', 3000, 'transport'),
  entry('2026-03-01', 1000, 'food'),
  entry('2026-04-01', 9000, 'souvenir'),
];
const summaryOf = (kind) => analyticsCore.summarizePeriodSpending(ENTRIES, () => true, kind, 2026, 3);
const chart = (kind, extra = {}) =>
  h(SpendBarChart, { kind, buckets: summaryOf(kind).buckets, year: 2026, month: 3, todayKey: '2025-01-01', selectedKey: null, onSelect: () => {}, ...extra });
const bars = () => all('view').filter((p) => flat(p.style).flexDirection === 'column-reverse');
const colorsOf = (bar) => React.Children.toArray(bar.children).map((c) => c.props.style.backgroundColor);
const legendMarks = () => all('view').filter((p) => flat(p.style).width === 10 && flat(p.style).height === 10);

test('棒：定義順に下から積み（未分類は最後）、部分の高さと隙間の合計は今までの棒の高さ', async () => {
  await draw(chart('year'));
  const [march, april] = bars();
  deepEqual(colorsOf(march), [categoryColor.food.chart, categoryColor.transport.chart, categoryColor.none.chart]);
  deepEqual(colorsOf(april), [categoryColor.souvenir.chart]);
  const axisMax = analyticsCore.niceAxisMax(9000);
  for (const [bar, amount] of [[march, 4500], [april, 9000]]) {
    const style = flat(bar.style);
    const heights = React.Children.toArray(bar.children).map((c) => c.props.style.height);
    equal(style.height, analyticsCore.barHeightPx(amount, axisMax, 148));
    equal(heights.reduce((a, b) => a + b, 0) + style.gap * (heights.length - 1), style.height);
    deepEqual([style.overflow, style.borderTopLeftRadius, style.opacity], ['hidden', 6, undefined]);
  }
});

test('棒：選んだ棒は色のまま・ほかは薄い。読み上げと押し先は内訳を足す前と同じ', async () => {
  const pressed = [];
  await draw(chart('year', { selectedKey: 'm3', onSelect: (key) => pressed.push(key) }));
  const [march, april] = bars();
  deepEqual([flat(march.style).opacity, flat(april.style).opacity], [undefined, 0.45]);
  deepEqual(colorsOf(march)[0], categoryColor.food.chart);
  const cols = all('pressable');
  equal(cols.length, 12);
  deepEqual(cols[2].accessibilityState, { selected: true, disabled: false });
  equal(cols[2].accessibilityLabel, translate(DICTIONARIES, 'ja', 'chart.a11y.purchased', {
    label: translate(DICTIONARIES, 'ja', 'date.yearMonth', { year: 2026, month: 3 }),
    amount: format.formatHomeAmount(4500),
  }));
  cols[2].onPress();
  cols[3].onPress();
  deepEqual(pressed, [null, 'm4']);
  ok(view.text().includes('選択中'));
});

test('凡例：この期間の棒に出ているカテゴリーだけを定義順で。色の印は読み上げない（月表示も）', async () => {
  await draw(chart('year'));
  deepEqual(legendMarks().map((p) => flat(p.style).backgroundColor), [
    categoryColor.food.chart,
    categoryColor.souvenir.chart,
    categoryColor.transport.chart,
    categoryColor.none.chart,
  ]);
  ok(legendMarks().every(hidden));
  for (const name of ['食事', 'お土産', '交通', '未分類']) ok(view.text().includes(name), name);
  ok(!view.text().includes('衣類'));

  await draw(chart('month'));
  const area = all('view').find((p) => p.onLayout);
  await view.act(() => area.onLayout({ nativeEvent: { layout: { width: 320 } } }));
  ok(bars().length >= 1);
  ok(!view.text().includes('お土産'), '4月の記録は3月の凡例に出ない');
});

const card = (isPro) => {
  const summary = summaryOf('year');
  return h(CategorySpendCard, {
    title: '今年のカテゴリー別',
    rows: categories.aggregateByCategory(summary.categoryInputs),
    purchasedTotal: summary.purchasedTotal,
    isPro,
    onPressPro: () => {},
  });
};
const band = () => all('view').find((p) => flat(p.style).height === 13);

test('カテゴリー別：割合の帯1本と、色の印・名前・件数・割合・金額の一覧', async () => {
  await draw(card(true));
  const strip = band();
  ok(hidden(strip));
  const parts = React.Children.toArray(strip.children).map((c) => flat(c.props.style));
  const expected = [['souvenir', 9000], ['transport', 3000], ['food', 1000], ['none', 500]];
  deepEqual(parts.map((p) => [p.backgroundColor, p.flexGrow]), expected.map(([id, total]) => [categoryColor[id].chart, (total / 13500) * 100]));
  ok(parts.every((p) => p.minWidth >= 1) && flat(strip.style).gap >= 1);
  deepEqual(legendMarks().map((p) => flat(p.style).backgroundColor), expected.map(([id]) => categoryColor[id].chart));
  for (const word of ['お土産', '交通', '食事', '未分類', '1件', '¥9,000', '67%', translate(DICTIONARIES, 'ja', 'categoryCard.footnote.uncategorized')]) {
    ok(view.text().includes(word), word);
  }
  const rows = all('view').filter((p) => p.accessible);
  equal(rows.length, 4);
  ok(rows[0].accessibilityLabel.startsWith('お土産 ¥9,000'));
});

test('カテゴリー別：合計が1に届かない小数の基準通貨でも、帯の伸びの合計は100（右が空かない）', async () => {
  const rows = categories.aggregateByCategory([{ category: 'food', jpyAmount: 0.1 }, { category: 'other', jpyAmount: 0.2 }]);
  await draw(h(CategorySpendCard, { title: '', rows, purchasedTotal: 0.3, isPro: true, onPressPro: () => {}, homeCurrency: 'USD' }));
  const grow = React.Children.toArray(band().children).map((c) => flat(c.props.style).flexGrow);
  ok(Math.abs(grow.reduce((a, b) => a + b, 0) - 100) < 1e-9);
});

test('カテゴリー別：無料版は帯も一覧も出さない（Pro の門は今のまま）', async () => {
  await draw(card(false));
  equal(band(), undefined);
  equal(legendMarks().length, 0);
  ok(!view.text().includes('お土産') && !view.text().includes('¥9,000'));
  ok(view.text().includes('Proプランを見る'));
});

// ── 画面（旅行別の点・凡例と Pro の門） ──
const history = [
  { id: 1, trip_id: 1, category: 'food' },
  { id: 2, trip_id: 2, category: null },
].map((r) => ({
  ...r,
  entry_date: historyDate.toDateKey(new Date()),
  created_at: '2000-01-01 00:00:00',
  is_purchased: 1,
  jpy_amount: r.id * 100,
  home_currency: 'JPY',
}));
const trips = new Map([[1, { id: 1, name: '台北', base_currency: 'TWD', target_currency: 'JPY', color: 'sakura' }]]);
trips.set(2, { id: 2, name: '京都', base_currency: 'JPY', target_currency: 'JPY', color: 'sand' });

async function screen(isPro) {
  const none = () => null;
  const { default: AnalyticsScreen } = load('app/(tabs)/(records)/analytics.tsx', {
    ...stubs,
    'expo-router': { router: {}, useFocusEffect: () => {} },
    'react-native-safe-area-context': { SafeAreaView: record('safe') },
    '@/components/themed-text': { ThemedText: record('text') },
    '@/components/domain': {
      AnalysisSummaryCard: none,
      CategorySpendCard,
      CurrencyFlagImage: record('flag'),
      OtherHomeTotals: none,
      SpendBarChart,
    },
    '@/components/domain/RecordsHeader': { RecordsHeader: none },
    '@/config/feature-flags': { SHOW_PRO: true },
    '@/config/trip-colors': tripColors,
    '@/hooks/use-all-history': { useAllHistory: () => ({ history, tripMap: trips, reload: () => {} }) },
    '@/hooks/use-purchases': { useIsPro: () => isPro },
    '@/i18n/region-format': { REGION_FORMAT: { clock: '24h' } },
    '@/stores/trip-store': { useTripStore: (select) => select({ activeTrip: null }) },
    '@/utils/history-date-core': historyDate,
    '@/utils/home-currency-core': homeCurrency,
    '@/utils/locale-date-core': localeDate,
    '@/utils/tab-scroll-reset': { registerTabScrollReset: () => () => {} },
  });
  await draw(h(AnalyticsScreen));
}
const dots = () => all('view').filter((p) => flat(p.style).width === 9);

test('旅行別：行の前に旅行の色の点（読み上げない）。国旗は残る', async () => {
  await screen(false);
  deepEqual(dots().map((p) => flat(p.style).backgroundColor), [tripPalette.sand.base, tripPalette.sakura.base]);
  ok(dots().every(hidden));
  equal(all('flag').length, 2);
});

test('画面：無料版でも棒の凡例は出る。カテゴリー別の帯は Pro だけ', async () => {
  await screen(false);
  equal(band(), undefined);
  deepEqual(legendMarks().map((p) => flat(p.style).backgroundColor), [categoryColor.food.chart, categoryColor.none.chart]);
  await screen(true);
  ok(band());
});
