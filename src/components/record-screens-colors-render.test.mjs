/**
 * H-X98（配色）：記録の詳細・編集・追加・旅行の記録の一覧の色と、別の旅行の色を出さない事。
 * 本物の画面と、本物の旅行の札・カテゴリーの札と四角を描く。偽物は土台の部品と読み込みの hook だけ。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

import { h, load, React, render } from '../../tools/test-helpers/mini-render.mjs';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const categories = await import('../config/categories.ts');
const tripColors = await import('../config/trip-colors.ts');
const tokens = await import('../theme/tokens.ts');
const homeCore = await import('../utils/home-currency-core.ts');
const { color, categoryColor, tripPalette } = tokens;

const DETAIL = 'app/(tabs)/(records)/history/item-detail.tsx';
const EDIT = 'app/(tabs)/(records)/history/item-edit.tsx';
const ADD = 'app/trip-record-add.tsx';
const RECORDS = 'app/trip-records.tsx';
const t = (key) => key;
const nothing = () => null;
const flat = (style) => Object.assign({}, ...[typeof style === 'function' ? style({ pressed: false }) : style].flat(Infinity).filter(Boolean));

/** 描いた節に、渡された props を残す（木をたどって見る） */
const host = (name) =>
  function Host(props) {
    return h(name, { ref: (node) => node && (node.props_ = props) }, typeof props.children === 'function' ? props.children({ pressed: false }) : props.children);
  };
const View = host('view');
const Text = host('text');
const rn = {
  View,
  ScrollView: host('scroll'),
  Pressable: host('pressable'),
  TextInput: host('input'),
  Platform: { OS: 'ios' },
  Alert: { alert: nothing },
  Keyboard: { addListener: () => ({ remove: nothing }) },
  StyleSheet: { create: (o) => o, hairlineWidth: 1 },
  useWindowDimensions: () => ({ width: 320, height: 640, fontScale: 1 }),
  FlatList: ({ data, renderItem, ListHeaderComponent }) =>
    h(View, null, ListHeaderComponent, data.map((item) => h(View, { key: item.id }, renderItem({ item })))),
};

const realNodes = (root, name, out = []) => {
  if (root.nodeName === name && root.props_) out.push(root);
  for (const child of root.childNodes) realNodes(child, name, out);
  return out;
};

const row = (over = {}) => ({
  id: 1, trip_id: 1, memo: 'メモ', image_uri: null, is_purchased: 0, category: null, currency: 'USD', home_currency: 'JPY',
  foreign_amount: 10, jpy_amount: 1500, rate_used: 150, created_at: '2026-12-01 00:00:00', ...over,
});
const TAIPEI = { id: 1, name: '台北', color: 'sea', base_currency: 'USD', archived_at: null };

/** `edits` は [ファイル, 元の文, 替える文]（守りを壊して落ちる事を見る） */
function reader(edits) {
  return (path, stubs) => {
    let text = readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
    for (const [file, from, to] of edits) {
      if (file !== path) continue;
      if (!text.includes(from)) throw new Error(`壊す行が無い：${from}`);
      text = text.replace(from, to);
    }
    return load(path, stubs, text);
  };
}

const db = {};
const discard = async () => {};

function parts(read, activeTrip) {
  const base = {
    'react-native': rn,
    '@/components/themed-text': { ThemedText: Text }, '@/components/ui/LineIcon': { LineIcon: () => null },
    '@/i18n': { useT: () => t, useAppLanguage: () => 'ja' },
    '@/config/categories': categories,
    '@/theme/tokens': tokens,
  };
  const pick = (...names) => Object.fromEntries(names.map((n) => [n, base[n]]));
  const icons = read('components/domain/category-icons.ts', {});
  const symbol = { SymbolView: host('symbol') };
  const badge = read('components/domain/CategoryBadge.tsx', { ...base, 'expo-symbols': symbol, '@/components/domain/category-icons': icons });
  const tile = read('components/domain/CategoryTile.tsx', { ...pick('react-native', '@/config/categories', '@/theme/tokens'), 'expo-symbols': symbol, '@/components/domain/category-icons': icons });
  const tag = read('components/domain/TripTag.tsx', {
    ...base,
    '@/config/trip-colors': tripColors,
    '@/stores/trip-store': { useTripStore: (select) => select({ activeTrip }) },
  });
  const selector = read('components/domain/CategorySelector.tsx', base);
  return {
    base,
    stubs: {
      ...base,
      'expo-symbols': symbol,
      'expo-sqlite': { useSQLiteContext: () => db },
      '@/components/domain': { CurrencyFlagImage: nothing, CategorySelector: selector.CategorySelector },
      '@/components/domain/CategoryBadge': badge,
      '@/components/domain/CategoryTile': tile,
      '@/components/domain/TripTag': tag,
      '@/components/domain/PhotoChangeSheet': { PhotoChangeSheet: nothing },
      '@/components/fit-photo': { FitPhoto: nothing },
      '@/components/photo-modal': { PhotoModal: nothing },
      '@/components/number-input-error': { NumberInputError: nothing, numberInputErrorMessage: () => null },
      '@/hooks/use-discard-unsaved-photo': { useDiscardUnsavedPhoto: () => discard },
      '@/hooks/use-rate-labels': { useRateLabels: () => ({}) },
      '@/hooks/use-amount-input-guard': { useAmountInputGuard: () => ({}) },
      '@/hooks/use-unsaved-screen': { useUnsavedScreen: () => nothing, recountUnsaved: nothing },
      '@/lib/camera-denied-alert': { showCameraDeniedAlert: nothing },
      '@/lib/discard-confirm': { confirmDiscard: nothing },
      '@/stores/deleted-trips-store': { useDeletedTripsStore: (select) => select({ ids: new Set() }) },
      '@/utils/home-currency-core': homeCore,
      '@/utils/format': { formatForeign: String, formatHomeAmount: String, formatTripRate: String, formatManualRate: String, formatNumberForInput: String, amountInputDecimals: () => 2, amountKeyboard: () => ({ keyboardType: 'decimal-pad' }) },
      '@/utils/item-route-core': { itemExitPathFor: () => '/history', itemEditPathnameFor: () => '/history/item-edit' },
      '@/i18n/device-number-format': { deviceDecimalSeparator: () => '.' },
      'expo-file-system/legacy': {},
      'expo-image-picker': {},
    },
  };
}

const router = {
  router: { canGoBack: () => true, back: nothing, replace: nothing, push: nothing },
  useFocusEffect: (run) => React.useEffect(() => run(), [run]),
  useLocalSearchParams: () => ({ id: '1', tripId: '1' }),
  useNavigation: () => React.useMemo(() => ({ addListener: () => nothing, setOptions: nothing, dispatch: nothing }), []),
  usePathname: () => '/history/item-detail',
};

/** 描いた結果を、本物の木の根から見る口。`render` は根を返さないので、最初の節の ref から親をたどる */
async function draw(element) {
  let anchor = null;
  const view = await render(h('anchor', { ref: (node) => node && (anchor = node) }, element));
  const words = (node) => (node.nodeType === 3 ? node.nodeValue : node.childNodes.map(words).join(''));
  const all = (name) => realNodes(anchor, name);
  return {
    view,
    all,
    texts: (value) => all('TEXT').filter((n) => words(n) === value),
    text: (value) => {
      const found = all('TEXT').filter((n) => words(n) === value);
      equal(found.length, 1, `文「${value}」が ${found.length} 個`);
      return flat(found[0].props_.style).color;
    },
    backgrounds: () => ['VIEW', 'PRESSABLE'].flatMap(all).map((n) => flat(n.props_.style).backgroundColor).filter(Boolean),
    press: (label) => {
      const found = all('PRESSABLE').find((n) => words(n) === label);
      ok(found, `押す所が無い：${label}`);
      return view.act(() => found.props_.onPress());
    },
    bgOf: (label) => flat(all('PRESSABLE').find((n) => words(n) === label).props_.style).backgroundColor,
  };
}

async function detail({ item = row(), activeTrip = TAIPEI, edits = [] } = {}) {
  const read = reader(edits);
  const { stubs } = parts(read, activeTrip);
  const history = [item];
  const Screen = read(DETAIL, {
    ...stubs,
    'expo-router': router,
    '@/constants/currencies': { getRecordCurrencyText: () => 'USD' },
    '@/db/queries/history': { getHistoryById: async () => item },
    '@/components/proplus/proplus-shortcut': { RecordPlaceRow: nothing },
    '@/hooks/use-history': { useHistory: () => ({ history, reload: nothing, removeEntry: nothing }) },
    '@/hooks/use-proplus': { useProPlusEntryVisible: () => false },
    '@/hooks/use-trips': { useTrips: () => ({ activeTrip, isReadOnlyTrip: () => false }) },
    '@/i18n/region-format': { REGION_FORMAT: { clock: '24h' } },
    '@/utils/history-date-core': { deviceOffsetMinutesAt: () => 0, monthDayOfKey: () => ({ month: 12, day: 1 }), recordClock: () => ({ hours: 0, minutes: 0 }), recordDateKey: () => '2026-12-01', relativeDay: () => 'other', toDateKey: () => '2026-12-02' },
    '@/utils/locale-date-core': { formatClockTime: () => '00:00' },
    '@/utils/rate-source-core': { recordRateSourceRowText: () => null },
    '@/utils/text-fit': { AMOUNT_BOXES: { itemDetailHero: [480, 36] }, cardInnerWidth: () => 0, MIN_AMOUNT_SCALE: 0.6, shrinkFloorWidth: () => 0 },
  }).default;
  return draw(h(Screen));
}

const tripBases = Object.values(tripPalette).map((p) => p.base);
const tripTags = (screen) => screen.backgrounds().filter((c) => tripBases.includes(c));

async function checkOtherTripDetail(edits = []) {
  // 使用中は旅行 1（海）。開いた記録は旅行 2・旅行なし・使用中の旅行なし
  for (const over of [{ item: row({ trip_id: 2 }) }, { item: row({ trip_id: null }) }, { activeTrip: null }]) {
    const screen = await detail({ ...over, edits });
    equal(screen.texts('台北').length, 0, '使用中の旅行の名前を出さない');
    deepEqual(tripTags(screen), [], '使用中の旅行の色を出さない');
    equal(screen.texts('—').length, 1);
  }
}

test('詳細：別の旅行の記録では、使用中の旅行の名前も色も出さない', () => checkOtherTripDetail());

test('詳細：使用中の旅行の記録は、その旅行の色の札。読み上げは旅行名だけ', async () => {
  const screen = await detail();
  deepEqual(tripTags(screen), [tripPalette.sea.base]);
  const tag = screen.all('VIEW').find((n) => n.props_.accessibilityRole === 'text');
  equal(tag.props_.accessibilityLabel, '台北');
  equal(screen.texts('台北').length, 1);
});

test('詳細：長い旅行名は省略しない。札が項目名の横に入らない時は下の行へ', async () => {
  const name = 'とても長い旅行の名前'.repeat(6);
  const screen = await detail({ activeTrip: { ...TAIPEI, name } });
  const [text] = screen.texts(name);
  equal(text.props_.numberOfLines, undefined);
  const rows = screen.all('VIEW').filter((n) => flat(n.props_.style).flexWrap === 'wrap' && flat(n.props_.style).justifyContent === 'space-between');
  ok(rows.some((n) => realNodes(n, 'TEXT').includes(text)), '旅行の行が折り返さない');
});

test('詳細：写真なしの枠とカテゴリーの札はカテゴリーの色（文字は残す）。状態の札の組', async () => {
  for (const [category, id] of [['souvenir', 'souvenir'], [null, 'none']]) {
    const screen = await detail({ item: row({ category }) });
    const tone = categoryColor[id];
    equal(screen.text('itemDetail.noPhoto'), tone.onSoft);
    equal(screen.text(categories.categoryLabelKey(category)), tone.onSoft);
    ok(screen.all('SYMBOL').some((n) => n.props_.tintColor === tone.strong), 'カテゴリーのアイコン');
    ok(screen.backgrounds().filter((c) => c === tone.soft).length >= 2);
  }
  const candidate = await detail();
  equal(candidate.text('converter.status.candidate'), color.candidateTextOnSoft);
  ok(candidate.backgrounds().includes(color.candidateSoft));
  const purchased = await detail({ item: row({ is_purchased: 1 }) });
  equal(purchased.text('converter.status.purchased'), color.purchasedText);
  ok(purchased.backgrounds().includes(color.primarySoft));
});

test('詳細：削除はゴミ箱のアイコン。読み上げの名前は同じ', async () => {
  const screen = await detail();
  const button = screen.all('PRESSABLE').find((n) => n.props_.accessibilityLabel === 'common.delete');
  const [icon] = realNodes(button, 'SYMBOL');
  equal(icon.props_.name.ios, 'trash');
  equal(icon.props_.tintColor, color.danger);
});

/** 「候補／購入済み」の切り替えの地と文字、選んだカテゴリーのチップの色 */
async function checkToggleAndChips(screen) {
  equal(screen.bgOf('converter.status.candidate'), color.candidateSoft);
  equal(screen.text('converter.status.candidate'), color.candidateTextOnSoft);
  await screen.press('converter.status.purchased');
  equal(screen.bgOf('converter.status.purchased'), color.primarySoft);
  equal(screen.text('converter.status.purchased'), color.purchasedText);
  const label = categories.categoryLabelKey('transport');
  await screen.press(label);
  equal(screen.bgOf(label), categoryColor.transport.soft);
}

test('編集：写真なしのサムネは選んでいるカテゴリーの色。切り替えとチップの組', async () => {
  const read = reader([]);
  const { stubs } = parts(read, TAIPEI);
  const item = row();
  const history = [item];
  const Screen = read(EDIT, {
    ...stubs,
    'expo-router': router,
    '@/constants/currencies': { CURRENCIES: { USD: { symbol: '$' } } },
    '@/db/queries/history': { getHistoryById: async () => item },
    '@/hooks/use-history': { useHistory: () => ({ history, reload: nothing }) },
    '@/utils/edit-amount-core': { initialAmountText: () => '10', previewHomeAmount: () => 1500, resolveEditedAmount: nothing },
    '@/utils/decimal-input': { acceptAmountTextChange: () => true, localizeNumberText: (v) => v, parseEditAmountText: (text) => ({ text, parsed: { ok: true } }) },
  }).default;
  const screen = await draw(h(Screen));
  equal(screen.text('itemEdit.photo.none'), categoryColor.none.onSoft);
  await checkToggleAndChips(screen);
  equal(screen.text('itemEdit.photo.none'), categoryColor.transport.onSoft);
});

test('追加：切り替えとチップの組', async () => {
  const read = reader([]);
  const { stubs } = parts(read, TAIPEI);
  const add = {
    gate: { kind: 'ready', trip: { id: 1, base_currency: 'USD', started_at: null, ended_at: null } },
    plan: { kind: 'trip', resolved: { basis: { home: 'JPY' }, rate: 150 } },
    defaultDate: '2026-12-01',
    range: {},
    saving: false,
    evaluate: () => null,
  };
  const Screen = read(ADD, {
    ...stubs,
    'expo-router': router,
    '@/components/ui': { LineIcon: () => null, PrimaryButton: nothing },
    '@/constants/currencies': { CURRENCIES: { USD: { symbol: '$' } } },
    '@/hooks/use-trip-record-add': { useTripRecordAdd: () => add },
    '@/i18n/weekday-keys': { WEEKDAY_SHORT_KEYS: [] },
    '@/utils/decimal-input': { acceptAmountTextChange: () => true, formatNumberForInput: String },
    '@/utils/trip-period-core': { formatTripPeriod: () => null },
    '@/utils/trip-record-add-core': { addAmountDecimals: () => 2, hasAddDraft: () => false, recordDateParts: () => null, stepRecordDate: (date) => date },
  }).default;
  await checkToggleAndChips(await draw(h(Screen)));
});

async function records({ activeTrip = TAIPEI, edits = [] } = {}) {
  const read = reader(edits);
  const { stubs } = parts(read, activeTrip);
  const trip = { id: 2, name: 'Paris', color: 'forest', base_currency: 'EUR', home_currency: 'JPY', archived_at: '2026-01-01', started_at: null, ended_at: null };
  const Screen = read(RECORDS, {
    ...stubs,
    'expo-router': router,
    '@/components/resilient-photo': { ResilientPhoto: nothing },
    '@/components/trip-delete': { useTripDelete: () => ({ behind: {}, overlay: null, row: nothing, leaving: false }) },
    '@/components/ui': { LineIcon: () => null, PrimaryButton: nothing, SecondaryButton: nothing, SettingRow: nothing, SettingSection: nothing },
    '@/config/trip-colors': tripColors,
    '@/db/queries/history': {
      getBudgetTotalsForTrip: async () => ({ candidateCount: 1, candidateTotalJpy: 111, purchasedCount: 1, purchasedTotalJpy: 222 }),
      getHistoryCountForTrip: async () => 2,
      getHistoryForTrip: async () => [row({ id: 1, trip_id: 2, category: 'food' }), row({ id: 2, trip_id: 2, is_purchased: 1 })],
    },
    '@/db/queries/trips': { getTripById: async () => trip },
    '@/hooks/use-proplus': { useProPlusAccess: () => 'hidden' },
    '@/hooks/use-purchases': { useIsPro: () => false },
    '@/hooks/use-trips': { useTrips: () => ({ activeTrip, isReadOnlyTrip: () => false }) },
    '@/lib/trip-records-entry-core': { tripRecordsEntry: () => ({ proPlusRows: [], canAddRecord: false }) },
    '@/utils/budget-core': { EMPTY_BUDGET_TOTALS: { candidateCount: 0, purchasedCount: 0 } },
    '@/utils/history-date-core': { deviceOffsetMinutesAt: () => 0, recordDateKey: () => '2026-12-01' },
    '@/utils/trip-period-core': { formatTripPeriod: () => null },
  }).default;
  const screen = await draw(h(Screen));
  await screen.view.act(() => new Promise((resolve) => setImmediate(resolve)));
  return screen;
}

async function checkRecordsDot(edits = []) {
  const screen = await records({ edits });
  deepEqual(tripTags(screen), [tripPalette.forest.base], '点は開いた旅行の色（使用中の旅行の色ではない）');
  equal(screen.texts('台北').length, 0);
}

test('旅行の記録の一覧：旅行名の前の点は、開いた旅行の色', () => checkRecordsDot());

test('旅行の記録の一覧：写真なしはカテゴリーの四角（読み上げは、四角を押す所の名前）。状態の札と合計の箱の組', async () => {
  const screen = await records();
  equal(screen.all('PRESSABLE').filter((n) => n.props_.accessibilityLabel === 'history.noPhoto').length, 2);
  for (const id of ['food', 'none']) {
    ok(screen.backgrounds().includes(categoryColor[id].soft));
    ok(screen.all('SYMBOL').some((n) => n.props_.tintColor === categoryColor[id].strong), id);
  }
  equal(screen.text('converter.status.candidate'), color.candidateTextOnSoft);
  equal(screen.text('calendar.badge.purchased'), color.purchasedText);
  equal(screen.text('111'), color.candidateTextOnSoft);
  equal(screen.text('222'), color.purchasedText);
});

test('守りを壊すと落ちる', async () => {
  const { AssertionError } = await import('node:assert');
  for (const [check, ...edit] of [
    [checkOtherTripDetail, DETAIL, 'activeTrip != null && item.trip_id === activeTrip.id', 'activeTrip != null'],
    [checkOtherTripDetail, DETAIL, '<TripTag trip={activeTrip} label={activeTrip.name} maxWidth="100%" wrap />\n              </View>\n            ) : (\n              <ThemedText style={styles.infoValue}>—</ThemedText>', '<TripTag />\n              </View>\n            ) : (\n              <><TripTag /><ThemedText style={styles.infoValue}>—</ThemedText></>'],
    [checkRecordsDot, RECORDS, 'tripPalette[tripColorOf(trip)].base', "tripPalette.sea.base"],
  ]) {
    let error = null;
    await check([edit]).catch((e) => (error = e));
    ok(error instanceof AssertionError, `壊しても落ちない（または別の理由）：${edit[1]} ${error}`);
  }
});
