/** 買い物カレンダーの配色と印（H-X98）：旅行の期間の帯・選んだ日の丸・予定と買い物の点・凡例・予定の行・買い物の行 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { register } from 'node:module';
import { afterEach, mock, test } from 'node:test';

import { h, load, React, render } from '../../tools/test-helpers/mini-render.mjs';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { DICTIONARIES } = await import('../i18n/dict/index.ts');
const { translate } = await import('../i18n/i18n-core.ts');
const { WEEKDAY_SHORT_KEYS } = await import('../i18n/weekday-keys.ts');

const t = (key, params) => translate(DICTIONARIES, 'ja', key, params);
const tokens = load('theme/tokens.ts');
const { color, tripPalette, onTripSoft, featureColor, statusColor } = tokens;

const pressables = [];
const View = ({ children }) => h('view', null, children);
const Text = ({ children }) => h('text', null, children);
const Pressable = (props) => {
  pressables.push(props);
  return h('btn', null, typeof props.children === 'function' ? props.children({ pressed: false }) : props.children);
};
const Image = () => null;
const SymbolView = () => null;
const flags = [];
const Flag = (props) => {
  flags.push(props);
  return null;
};
const CategoryTile = () => null;
const CategoryBadge = () => null;
const Photo = () => null;
const nothing = () => null;

const flat = (style) =>
  Array.isArray(style) ? Object.assign({}, ...style.map(flat)) : typeof style === 'function' ? flat(style({ pressed: false })) : (style || {});
/** 描く前の要素の木を、上から順に平らにする */
function elements(node, out = []) {
  if (Array.isArray(node)) node.forEach((n) => elements(n, out));
  else if (React.isValidElement(node)) {
    out.push(node);
    elements(node.props.children, out);
  }
  return out;
}

const state = {};
const pushed = [];
const screen = load('app/(tabs)/(records)/calendar/index.tsx', {
  'expo-router': { router: { push: (to) => pushed.push(to) }, useFocusEffect: () => {} },
  'expo-image': { Image },
  'expo-symbols': { SymbolView },
  'react-native': {
    Alert: {}, Platform: { OS: 'ios' }, useWindowDimensions: () => ({ width: 320, height: 640, fontScale: 1 }),
    View, ScrollView: View, Pressable, StyleSheet: { create: (s) => s, hairlineWidth: 1 },
  },
  'react-native-safe-area-context': { SafeAreaView: View },
  '@/components/photo-modal': { PhotoModal: nothing },
  '@/components/resilient-photo': { ResilientPhoto: Photo },
  '@/components/themed-text': { ThemedText: Text },
  '@/components/domain': { CategoryBadge, CategoryTile, CurrencyFlagImage: Flag, OtherHomeTotals: nothing },
  '@/components/domain/RecordsHeader': { RecordsHeader: nothing },
  '@/config/trip-colors': load('config/trip-colors.ts'),
  '@/constants/currencies': await import('../constants/currencies.ts'),
  '@/constants/flags': { FLAG_IMAGES: { JPY: 1, USD: 2 } },
  '@/hooks/use-all-history': { useAllHistory: () => state.all },
  '@/components/proplus/proplus-shortcut': { ProPlusShortcut: nothing },
  '@/hooks/use-discard-unsaved-photo': { useDiscardUnsavedPhoto: () => async () => {} },
  '@/hooks/use-proplus': {
    useProPlusAccess: () => state.access,
    useProPlusDataOnFocus: () => state.proplus,
    useProPlusEntryVisible: () => state.access !== 'hidden',
    useProPlusShortcutBodyKey: (key) => key,
  },
  '@/hooks/use-trips': { useTrips: () => ({ activeTrip: state.active }) },
  '@/i18n': { useT: () => t },
  '@/i18n/region-format': { REGION_FORMAT: { firstWeekday: 0 } },
  '@/i18n/weekday-keys': { WEEKDAY_SHORT_KEYS },
  '@/lib/proplus/proplus-access-core': load('lib/proplus/proplus-access-core.ts'),
  '@/theme/tokens': tokens,
  '@/hooks/use-rate-labels': { useRateLabels: () => ({}) },
  '@/utils/calendar-marks-core': load('utils/calendar-marks-core.ts', { '../lib/proplus/trip-events-core': load('lib/proplus/trip-events-core.ts') }),
  '@/utils/format': { formatHomeAmount: String, formatPlainAmount: String, formatTripRate: String },
  '@/utils/locale-date-core': await import('../utils/locale-date-core.ts'),
  '@/utils/money-core': { joinSymbolAndAmount: (c, v) => v },
  '@/utils/history-date-core': await import('../utils/history-date-core.ts'),
  '@/utils/home-currency-core': await import('../utils/home-currency-core.ts'),
  '@/utils/tab-scroll-reset': { registerTabScrollReset: () => () => {} },
}).default;

const trip = (id, name, color_, started_at, ended_at, extra = {}) => ({
  id, name, color: color_, started_at, ended_at, created_at: `2026-01-0${id} 00:00:00`, base_currency: 'USD', ...extra,
});
const TAIPEI = trip(1, '台北', 'sea', '2026-06-04', '2026-06-09');
const PARIS = trip(2, 'パリ', 'sakura', '2026-06-20', '2026-06-21');
const record = (id, day, extra = {}) => ({
  id, trip_id: 1, currency: 'USD', entry_date: day, created_at: `${day} 00:00:00`, is_purchased: 1, jpy_amount: 100, foreign_amount: 1,
  rate_used: 100, home_currency: 'JPY', memo: null, image_uri: null, category: 'food', ...extra,
});
const plan = (id, tripId, day) => ({ id, tripId, kind: 'other', title: id, startsLocal: `${day}T10:00`, endsLocal: null, tz: 'Asia/Tokyo', allDay: false, deletedAt: null });

let view;
afterEach(async () => {
  await view?.unmount();
  view = undefined;
  pressables.length = 0;
  pushed.length = 0;
  flags.length = 0;
  mock.timers.reset();
});

/** 今日は 2026-06-15（月） */
async function draw({ trips = [TAIPEI, PARIS], active = TAIPEI, history = [], events = [], access = 'full', status = 'ready', blockedReason = null } = {}) {
  mock.timers.enable({ apis: ['Date'], now: new Date(2026, 5, 15, 12) });
  state.all = { history, tripMap: new Map(trips.map((x) => [x.id, x])), togglePurchased() {}, removeEntry() {}, reload() {} };
  Object.assign(state, { active, access, proplus: { data: { events }, status, blockedReason } });
  view = await render(h(screen));
}
const dayLabel = (day) => t('history.date.monthDay', { month: 6, day });
const cell = (day) => pressables.findLast((p) => p.accessibilityLabel === dayLabel(day) || p.accessibilityLabel?.startsWith(`${dayLabel(day)}, `));
const select = (day) => view.act(() => cell(day).onPress());
const inside = (day) => elements(cell(day).children);
const band = (day) => {
  const found = inside(day).find((e) => e.type === View && flat(e.props.style).position === 'absolute');
  return found && flat(found.props.style);
};
const numberOf = (day) => flat(inside(day).find((e) => e.type === Text && e.props.children === day).props.style);
const dots = (day) => inside(day).filter((e) => e.type === View && flat(e.props.style).width === 6).map((e) => flat(e.props.style).backgroundColor);
const circle = (day) => inside(day).map((e) => flat(e.props.style)).find((s) => s.minWidth >= 20);
const texts = () => view.text().split('|');
const legend = () => ['calendar.legend.trip', 'calendar.legend.plan', 'calendar.legend.purchase'].map((k) => texts().includes(t(k)));
const planRow = () => pressables.findLast((p) => flat(p.style).backgroundColor === featureColor.schedule.soft);

test('旅行の期間の日をその旅行の薄い色で塗り、端だけ丸める。期間の外は塗らない', async () => {
  await draw({ trips: [TAIPEI, PARIS, trip(3, '終わり無し', 'forest', '2026-06-01', null)] });
  for (const day of [4, 5, 6, 7, 8, 9]) equal(band(day).backgroundColor, tripPalette.sea.soft, String(day));
  for (const day of [1, 3, 10, 19]) equal(band(day), undefined, String(day));
  equal(band(20).backgroundColor, tripPalette.sakura.soft);
  deepEqual([4, 5, 9].map((day) => [band(day).borderTopLeftRadius ?? 0, band(day).borderTopRightRadius ?? 0]), [[14, 0], [0, 0], [0, 14]]);
  // 右の升へ続く帯は隙間を埋める。週の端（土曜 6/6）と終了日は埋めない
  deepEqual([4, 6, 9].map((day) => band(day).right), [-4, -1, -1]);
});

test('塗った日の数字：平日は本文の色・土日は濃い赤と青。白い地の日は今のまま', async () => {
  await draw();
  deepEqual([5, 6, 7].map((day) => numberOf(day).color), [color.text, onTripSoft.saturday, onTripSoft.sunday]);
  deepEqual([13, 14].map((day) => numberOf(day).color), ['#3F7EEB', '#E24D4A']);
});

test('選んだ日は旅行の色の丸に純白の数字：期間の中はその旅行・外は使用中の旅行', async () => {
  await draw();
  await select(20);
  deepEqual([circle(20).backgroundColor, numberOf(20).color], [tripPalette.sakura.base, '#FFFFFF']);
  equal(cell(20).accessibilityState.selected, true);
  await select(12);
  equal(circle(12).backgroundColor, tripPalette.sea.base);
  equal(circle(20), undefined);
  await select(7);
  equal(numberOf(7).color, '#FFFFFF');
});

test('旅行が無ければ選んだ丸は緑。今日を選ぶと、丸の外に今日の黒い輪が残る', async () => {
  await draw({ trips: [], active: null });
  const todayBubble = () => inside(15).map((e) => flat(e.props.style)).find((s) => s.backgroundColor === '#1F2933');
  ok(todayBubble());
  await select(15);
  equal(circle(15).backgroundColor, color.primaryDark);
  ok(inside(15).some((e) => flat(e.props.style).borderColor === '#1F2933'));
});

test('点：予定の日は緑・記録のある日は琥珀。国旗は残り、+N は塗った日では本文の色', async () => {
  await draw({
    history: [record(1, '2026-06-05'), record(2, '2026-06-05', { currency: 'JPY', is_purchased: 0 }), record(3, '2026-06-12')],
    events: [plan('a', 1, '2026-06-05'), plan('b', 2, '2026-06-11')],
  });
  deepEqual([dots(5), dots(11), dots(12), dots(13)], [[color.primary, color.candidate], [color.primary], [color.candidate], []]);
  for (const day of [5, 12]) ok(inside(day).some((e) => e.type === Image), String(day));
  equal(flat(inside(5).find((e) => e.type === Text && Array.isArray(e.props.children)).props.style).color, color.text);
  equal(cell(5).accessibilityLabel, [
    dayLabel(5), t('count.records', { count: 2 }), t('converter.status.candidate'), t('converter.status.purchased'),
    `${t('calendar.legend.trip')} 台北`, t('calendar.dayPlans', { count: 1 }), t('calendar.legend.purchase'),
  ].join(', '));
});

test('凡例：期間は塗った月だけ。予定は見られる人だけ。候補・購入済みの点の凡例は無い', async () => {
  await draw();
  deepEqual(legend(), [true, true, true]);
  await view.unmount();
  mock.timers.reset();
  await draw({ trips: [], active: null, access: 'hidden' });
  deepEqual(legend(), [false, false, true]);
});

test('予定の点・件数・行・凡例は、見られる人で読み込めた時だけ。ほかの時は 0 件とも言わない', async () => {
  const events = [plan('a', 1, '2026-06-05')];
  for (const [o, shown] of [
    [{ access: 'full' }, true], [{ access: 'read_only' }, true], [{ access: 'upsell' }, false], [{ access: 'hidden' }, false],
    [{ status: 'loading' }, false], [{ status: 'idle' }, false], [{ status: 'blocked', blockedReason: 'read_error' }, false],
    [{ blockedReason: 'newer_version' }, false],
  ]) {
    await draw({ events, ...o });
    await select(5);
    const why = JSON.stringify(o);
    equal(dots(5).includes(color.primary), shown, why);
    equal(planRow() !== undefined, shown, why);
    equal(legend()[1], shown, why);
    equal(view.text().includes('予定 1件'), shown, why);
    ok(!view.text().includes('予定 0件'), why);
    await view.unmount();
    view = undefined;
    pressables.length = 0;
    mock.timers.reset();
  }
});

test('予定の行：件数を出し、記録が無い日でも押すとしおりのその日へ。予定の無い日は出さない', async () => {
  await draw({ events: [plan('a', 1, '2026-06-05'), plan('b', 2, '2026-06-05'), plan('c', 2, '2026-06-11')] });
  await select(5);
  // 2 つの旅行に予定が在る日は、旅行ごとの行（件数は開いた先と同じ）と旅行名
  const planRows = () => pressables.filter((p) => flat(p.style).backgroundColor === featureColor.schedule.soft);
  const [active, other] = planRows().slice(-2);
  deepEqual([active.accessibilityRole, active.accessibilityLabel, flat(active.style).minHeight], ['button', `予定 1件 ${TAIPEI.name}`, 44]);
  equal(other.accessibilityLabel, `予定 1件 ${PARIS.name}`);
  active.onPress();
  other.onPress();
  await select(11);
  const row = planRow();
  equal(row.accessibilityLabel, '予定 1件', '1 つの旅行だけなら旅行名を添えない');
  row.onPress();
  deepEqual(pushed, [
    { pathname: '/proplus/schedule', params: { date: '2026-06-05' } },
    { pathname: '/proplus/schedule', params: { date: '2026-06-05', tripId: '2' } },
    { pathname: '/proplus/schedule', params: { date: '2026-06-11', tripId: '2' } },
  ]);
  const before = pressables.length;
  await select(12);
  ok(!pressables.slice(before).some((p) => flat(p.style).backgroundColor === featureColor.schedule.soft));
});

test('買い物の行：写真の無い記録はカテゴリーの四角。札はカテゴリー 1 つと、今の切り替えのボタン', async () => {
  await draw({ history: [record(1, '2026-06-05'), record(2, '2026-06-05', { image_uri: 'file:///a.jpg', is_purchased: 0, category: null })] });
  await select(5);
  const cards = pressables.filter((p) => p.accessibilityActions);
  const parts = cards.slice(-2).map((c) => elements(c.children));
  const count = (list, type) => list.filter((e) => e.type === type).length;
  deepEqual(parts.map((p) => [count(p, CategoryTile), count(p, Photo), count(p, CategoryBadge)]), [[1, 0, 1], [0, 1, 1]]);
  equal(parts[1].find((e) => e.type === CategoryBadge).props.category, null);
  deepEqual(parts.map((p) => p.find((e) => e.type === CategoryBadge).props.withIcon), [false, true], '写真が在る行は、札の中にカテゴリーのアイコン');
  const toggles = parts.map((p) => p.find((e) => e.type === Pressable && flat(e.props.style).paddingHorizontal === 8));
  deepEqual(toggles.map((e) => flat(e.props.style).backgroundColor), [statusColor.purchased.badgeBg, statusColor.candidate.badgeBg]);
});

test('画面の中の旅行名の札は無い。使用中の旅行の国旗は題の横に残る', async () => {
  await draw();
  ok(!texts().includes('台北'));
  ok(view.text().includes(t('calendar.title')));
  deepEqual([...new Set(flags.map((f) => f.currency))], ['USD']);
});
