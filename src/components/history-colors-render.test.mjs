/**
 * H-X98（配色）：履歴の面と記録の上の段の色と出し分け。
 * 本物の `history/index.tsx`・`RecordsHeader`・旅行の札・カテゴリーと状態の札・写真の部品を描く。偽物は土台の部品と読み込みの hook だけ。
 */
import { deepEqual, equal, notEqual, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

import { h, load, render } from '../../tools/test-helpers/mini-render.mjs';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const categories = await import('../config/categories.ts');
const tripColors = await import('../config/trip-colors.ts');
const tokens = await import('../theme/tokens.ts');
const historyDate = await import('../utils/history-date-core.ts');
const homeCore = await import('../utils/home-currency-core.ts');
const textFit = await import('../utils/text-fit.ts');
const { color, categoryColor, tripPalette } = tokens;

const WHITE = '#FFFFFF';
const HISTORY = 'app/(tabs)/(records)/history/index.tsx';
const t = (key) => key;
const flat = (style) => Object.assign({}, ...[style].flat(Infinity).filter(Boolean));

/** 描いた節に、渡された props を残す（木をたどって見る） */
const host = (name) =>
  function Host(props) {
    return h(name, { ref: (node) => node && (node.props_ = props) }, typeof props.children === 'function' ? props.children({ pressed: false }) : props.children);
  };
const View = host('view');
const Text = host('text');
const rn = {
  View,
  Pressable: host('pressable'),
  TouchableOpacity: host('button'),
  StyleSheet: { create: (o) => o },
  useWindowDimensions: () => ({ width: 320, height: 640, fontScale: 1 }),
  FlatList: ({ data, renderItem, ListHeaderComponent, ListEmptyComponent }) =>
    h(View, null, ListHeaderComponent, data.length === 0 ? ListEmptyComponent : data.map((item) => h(View, { key: item.id }, renderItem({ item })))),
};

const all = (node, test_, out = []) => {
  if (node.props_ && test_(node)) out.push(node);
  for (const child of node.childNodes) all(child, test_, out);
  return out;
};
const words = (node) => (node.nodeType === 3 ? node.nodeValue : node.childNodes.map(words).join(''));
const texts = (node) => all(node, (n) => n.nodeName === 'TEXT');
const textOf = (node, value) => texts(node).filter((n) => words(n) === value);
const bg = (node) => flat(node.props_.style).backgroundColor;

const row = (id, over = {}) => ({
  id, currency: 'USD', foreign_amount: 1, jpy_amount: 150, rate_used: 150, home_currency: 'JPY', trip_id: 1,
  is_purchased: 0, category: null, image_uri: null, memo: `メモ${id}`, created_at: '2026-01-01 00:00:00', ...over,
});

/** `edits` は [ファイル, 元の文, 替える文]（守りを壊して落ちる事を見る） */
async function mount({ trip = { id: 1, name: '台北', color: 'sea', base_currency: 'USD', budget_jpy: 1000 }, rows = [row(1)], remaining = 500, isPro = true, edits = [] } = {}) {
  const read = (path, stubs) => {
    let text = readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
    for (const [file, from, to] of edits) {
      if (file !== path) continue;
      // 判定の失敗（ERR_ASSERTION）と分ける：壊す行が無いのを「落ちた」と数えない
      if (!text.includes(from)) throw new Error(`壊す行が無い：${from}`);
      text = text.replace(from, to);
    }
    return load(path, stubs, text);
  };
  const themed = { '@/components/themed-text': { ThemedText: Text } };
  const i18n = { '@/i18n': { useT: () => t, useAppLanguage: () => 'ja' } };
  const badge = read('components/domain/CategoryBadge.tsx', { 'expo-symbols': { SymbolView: host('symbol') }, '@/components/domain/category-icons': read('components/domain/category-icons.ts', {}), 'react-native': rn, ...themed, ...i18n, '@/config/categories': categories, '@/theme/tokens': tokens });
  const status = read('components/domain/StatusBadge.tsx', { 'react-native': rn, ...themed, ...i18n, '@/components/domain/CategoryBadge': badge, '@/theme/tokens': tokens });
  const tile = read('components/domain/CategoryTile.tsx', {
    'react-native': rn,
    'expo-symbols': { SymbolView: host('symbol') },
    '@/components/domain/category-icons': read('components/domain/category-icons.ts', {}),
    '@/config/categories': categories,
    '@/theme/tokens': tokens,
  });
  const tag = read('components/domain/TripTag.tsx', {
    'react-native': rn, ...themed, ...i18n,
    '@/config/trip-colors': tripColors,
    '@/stores/trip-store': { useTripStore: (select) => select({ activeTrip: trip }) },
    '@/theme/tokens': tokens,
  });
  const header = read('components/domain/RecordsHeader.tsx', {
    'react-native': rn, ...themed, ...i18n,
    'expo-router': { useNavigation: () => ({ dispatch() {} }) },
    'expo-router/react-navigation': { TabActions: {} },
    '@/components/domain/ProPlusSearchButton': { ProPlusSearchButton: () => null },
    '@/components/domain/SettingsGearButton': { SettingsGearButton: () => null },
    '@/components/domain/TripTag': tag,
    '@/theme/tokens': tokens,
    '@/utils/tab-scroll-reset': { triggerTabScrollReset() {} },
  });
  const photo = read('components/resilient-photo.tsx', {
    'expo-image': { Image: host('image') },
    'react-native': rn, ...themed, ...i18n,
    '@/theme/tokens': tokens,
    // `broken` で始まる写真は、端末に無い（読めない）
    '@/utils/resolve-image-uri': { resolveImageUri: (uri) => (uri.startsWith('broken') ? null : uri) },
  });
  const totals = { candidateCount: 0, purchasedCount: 0 };
  const Screen = read(HISTORY, {
    'expo-router': { router: { push() {} }, useFocusEffect: () => {} },
    'react-native': rn,
    'react-native-safe-area-context': { SafeAreaView: host('safe') },
    ...themed, ...i18n,
    '@/components/domain': { CurrencyFlagImage: () => null },
    '@/components/domain/CategoryBadge': badge,
    '@/components/domain/CategoryTile': tile,
    '@/components/domain/RecordsHeader': header,
    '@/components/domain/StatusBadge': status,
    '@/components/ui': { EmptyState: () => null },
    '@/components/resilient-photo': photo,
    '@/config/categories': categories,
    '@/config/trip-colors': tripColors,
    '@/constants/camera-screen': { FALLBACK_BUDGET_JPY: 0 },
    '@/config/feature-flags': { SHOW_PRO: true },
    '@/db/queries/history': { FREE_HISTORY_LIMIT: 100, HISTORY_LIST_LIMIT: 500 },
    '@/hooks/use-history': { useHistory: () => ({ history: rows, totalCount: rows.length, budgetTotals: totals, reload() {} }) },
    '@/hooks/use-purchases': { useIsPro: () => isPro },
    '@/components/proplus/proplus-shortcut': { ProPlusShortcut: () => null },
    '@/hooks/use-proplus': { useProPlusEntryVisible: () => false, useProPlusShortcutBodyKey: (k) => k },
    '@/hooks/use-active-trip-rate': { useActiveTripRate: () => null },
    '@/hooks/use-trips': { useTrips: () => ({ activeTrip: trip }) },
    '@/i18n/region-format': { REGION_FORMAT: {} },
    '@/theme/tokens': tokens,
    '@/hooks/use-rate-labels': { useRateLabels: () => ({}) },
    '@/utils/format': { formatForeign: String, formatHomeAmount: (v) => `¥${v}`, formatTripRate: () => 'RATE' },
    '@/utils/history-date-core': historyDate,
    '@/utils/locale-date-core': { formatClockTime: () => '' },
    '@/utils/home-currency-core': homeCore,
    '@/utils/text-fit': textFit,
    '@/utils/tab-scroll-reset': { registerTabScrollReset: () => () => {} },
    '@/utils/trip-stats': { getTripStatsForDisplay: () => ({ remainingBudget: remaining, purchasedTotalJpy: 300, candidateTotalJpy: 200 }) },
  }).default;

  let root;
  const view = await render(h('root', { ref: (node) => node && (root = node) }, h(Screen)));
  const tree = () => root;
  /** 中にその文がある、いちばん内側の箱 */
  const boxOf = (value) => all(tree(), (n) => n.nodeName === 'VIEW' && n.childNodes.some((c) => c.nodeName === 'TEXT' && words(c) === value)).at(-1);
  const buttons = () => all(tree(), (n) => n.nodeName === 'BUTTON' && n.props_.accessibilityState);
  const button = (label) => buttons().find((n) => words(n).startsWith(label));
  const press = (label) => view.act(() => button(label).props_.onPress());
  const rowNodes = () => all(tree(), (n) => n.nodeName === 'PRESSABLE');
  return { tree, boxOf, button, press, rowNodes, header, text: () => words(tree()), unmount: () => view.unmount() };
}

/** 残り予算のカードの上の部分 */
const top = (s) => all(s.tree(), (n) => n.nodeName === 'VIEW' && words(n).includes('history.summary.remainingBudget') && bg(n) && bg(n) !== color.card && bg(n) !== color.bgScreen).at(-1);

async function checkTop(options, expected) {
  const s = await mount(options);
  const box = top(s);
  equal(bg(box), expected);
  const drawn = texts(box);
  deepEqual(drawn.map(words), ['RATE', 'history.summary.remainingBudget', '¥500']);
  for (const node of drawn) equal(flat(node.props_.style).color, WHITE, words(node));
  await s.unmount();
}

test('残り予算の上の部分：旅行の色 6 色と予備の色の地に、文字は全部純白', async () => {
  for (const id of tripColors.TRIP_COLOR_IDS) {
    await checkTop({ trip: { id: 1, name: '台北', color: id, base_currency: 'USD', budget_jpy: 1000 } }, tripPalette[id].base);
  }
  // 色の無い行は id から決まる色
  await checkTop({ trip: { id: 3, name: '台北', color: null, base_currency: 'USD', budget_jpy: 1000 } }, tripPalette.forest.base);
});

test('超えた時はマイナスの記号のまま純白・未設定はその文', async () => {
  const over = await mount({ remaining: -700 });
  equal(flat(textOf(top(over), '¥-700')[0].props_.style).color, WHITE);
  await over.unmount();
  const unset = await mount({ trip: { id: 1, name: '台北', color: 'sea', base_currency: 'USD', budget_jpy: 0 } });
  equal(flat(textOf(top(unset), 'history.summary.unset')[0].props_.style).color, WHITE);
  await unset.unmount();
});

async function checkTotals(options) {
  const s = await mount({ rows: [], ...options });
  for (const [key, amount, soft, ink] of [
    ['converter.status.purchased', '¥300', color.primarySoft, color.purchasedText],
    ['converter.status.candidate', '¥200', color.candidateSoft, color.candidateTextOnSoft],
  ]) {
    const line = s.boxOf(amount);
    equal(bg(line), soft, key);
    deepEqual(texts(line).map(words), [key, amount]);
    for (const node of texts(line)) equal(flat(node.props_.style).color, ink, key);
  }
  await s.unmount();
}

test('小計：購入済みは緑の淡い地、候補は琥珀の淡い地。名前と額は同じ色', async () => {
  await checkTotals({});
});

const look = (node) => {
  const box = flat(node.props_.style);
  const label = flat(texts(node)[0].props_.style);
  return [box.backgroundColor, box.borderColor, box.borderWidth, label.color, label.fontWeight];
};
const OFF = [color.card, color.line, 1, color.body, '600'];

async function checkFilters(options) {
  const s = await mount({ rows: [row(1)], ...options });
  const chosen = {
    'history.filter.all': [color.primarySoft, color.primary, 1, color.primaryDark, '700'],
    'converter.status.candidate': [color.candidateSoft, color.candidateStrong, 1, color.candidateTextOnSoft, '700'],
    'converter.status.purchased': [color.primarySoft, color.purchased, 1, color.purchasedText, '700'],
  };
  for (const label of Object.keys(chosen)) {
    await s.press(label);
    for (const other of Object.keys(chosen)) {
      deepEqual(look(s.button(other)), other === label ? chosen[label] : OFF, `${label} を選んだ時の ${other}`);
      // 件数も同じ色
      equal(flat(texts(s.button(other))[1].props_.style).color, other === label ? chosen[label][3] : color.body, other);
    }
  }
  deepEqual(look(s.button('history.categoryFilter.all')), chosen['history.filter.all']);
  for (const c of categories.CATEGORIES) {
    await s.press(c.labelKey);
    const { soft, strong, onSoft } = categoryColor[c.id];
    deepEqual(look(s.button(c.labelKey)), [soft, strong, 1, onSoft, '700'], c.id);
    deepEqual(look(s.button('history.categoryFilter.all')), OFF, c.id);
    await s.press(c.labelKey);
    deepEqual(look(s.button(c.labelKey)), OFF, c.id);
  }
  await s.unmount();
}

test('絞り込みの札：選んだ物はその色の地・枠・太字、ほかは白い地と枠', async () => {
  await checkFilters({});
});

test('カテゴリーの絞り込みは Pro だけ（門は今のまま）', async () => {
  const s = await mount({ isPro: false });
  ok(!s.button('history.categoryFilter.all'));
  ok(s.button('history.filter.all'));
  await s.unmount();
});

async function checkBadges(options) {
  const values = [...categories.CATEGORIES.map((c) => c.id), null, 'unknown'];
  const s = await mount({ rows: values.map((category, i) => row(i + 1, { category, is_purchased: i % 2 })), ...options });
  const nodes = s.rowNodes();
  equal(nodes.length, values.length);
  values.forEach((value, i) => {
    const id = categories.normalizeCategoryId(value) ?? 'none';
    const labels = textOf(nodes[i], categories.categoryLabelKey(value));
    equal(labels.length, 1, String(value));
    equal(flat(labels[0].props_.style).color, categoryColor[id].onSoft, String(value));
    equal(bg(labels[0].parentNode), categoryColor[id].soft, String(value));
    const key = i % 2 ? 'converter.status.purchased' : 'converter.status.candidate';
    equal(textOf(nodes[i], key).length, 1, `状態の札は 1 つ：${key}`);
    equal(bg(textOf(nodes[i], key)[0].parentNode), i % 2 ? color.primarySoft : color.candidateSoft);
    const badges = labels[0].parentNode.parentNode;
    deepEqual([flat(badges.props_.style).flexDirection, flat(badges.props_.style).flexWrap], ['row', 'wrap']);
    // 金額・現地の額・メモは消さない
    for (const want of [`メモ${i + 1}`, '¥150', 'history.cardHome.jpy']) equal(textOf(nodes[i], want).length, 1, want);
  });
  await s.unmount();
}

test('記録の行：カテゴリーの札（6 種類・未分類・未知の値）と状態の札が 1 つずつ', async () => {
  await checkBadges({});
});

async function checkPhotos(options) {
  const s = await mount({ rows: [row(1, { category: 'food' }), row(2, { image_uri: 'file:///a.jpg' }), row(3, { image_uri: 'broken.jpg' })], ...options });
  const [none, has, broken] = s.rowNodes().map((node) => ({
    tile: all(node, (n) => n.nodeName === 'SYMBOL'),
    image: all(node, (n) => n.nodeName === 'IMAGE'),
    label: all(node, (n) => n.props_.accessibilityLabel !== undefined).map((n) => n.props_.accessibilityLabel),
    unavailable: textOf(node, 'photo.unavailable').length,
    noPhotoText: textOf(node, 'history.noPhoto').length,
    own: node.props_.accessibilityLabel,
  }));
  deepEqual([none.tile.length, none.image.length, none.unavailable], [1, 0, 0]);
  equal(bg(none.tile[0].parentNode), categoryColor.food.soft);
  equal(flat(none.tile[0].parentNode.props_.style).width, 58);
  deepEqual([none.label, none.noPhotoText], [['history.noPhoto'], 0]);
  deepEqual([has.tile.length, has.image.length, has.label], [0, 1, []]);
  deepEqual([broken.tile.length, broken.image.length, broken.unavailable, broken.label], [0, 0, 1, []]);
  // 行そのものには名前を付けない（付けると、中の文が読まれなくなる）
  deepEqual([none.own, has.own, broken.own], [undefined, undefined, undefined]);
  await s.unmount();
}

test('写真：無い＝カテゴリーの四角（読み上げは「写真なし」）・在る＝写真・読めない＝今の表示', async () => {
  await checkPhotos({});
});

test('旅行が無い時：札もカードも出ない', async () => {
  const s = await mount({ trip: null, rows: [] });
  ok(!s.text().includes('history.summary.remainingBudget'));
  equal(all(s.tree(), (n) => n.props_.accessibilityRole === 'text').length, 0);
  ok(s.text().includes('tabs.records'));
  await s.unmount();
});

async function checkTag(options) {
  const s = await mount(options);
  equal(textOf(s.tree(), '台北').length, 1, '旅行名は札の 1 回だけ');
  const tags = all(s.tree(), (n) => n.props_.accessibilityRole === 'text');
  equal(tags.length, 1);
  equal(bg(tags[0]), tripPalette.sea.base);
  const slot = tags[0].parentNode;
  deepEqual([flat(slot.props_.style).flex, flat(slot.props_.style).minWidth, flat(slot.props_.style).flexDirection], [1, 0, 'row']);
  await s.unmount();

  for (const face of ['history', 'calendar', 'analytics']) {
    const s2 = await mount(options);
    let root;
    const view = await render(h('root', { ref: (node) => node && (root = node) }, h(s2.header.RecordsHeader, { face })));
    equal(all(root, (n) => n.props_.accessibilityRole === 'text').length, 1, face);
    await view.unmount();
    await s2.unmount();
  }
}

test('旅行の札：上の段に 1 回だけ（3 つの面とも）。札の置き場は幅の残りを使う', async () => {
  await checkTag({});
});

test('守りを壊すと落ちる', async () => {
  const CARD = 'app/(tabs)/(records)/history/index.tsx';
  const broken = [
    [() => checkTop, [CARD, 'backgroundColor: tripPalette[tripColorOf(activeTrip)].base', 'backgroundColor: color.primary']],
    [() => checkTop, [CARD, "color: onTripBase.text,\n    letterSpacing: -1.0", "color: color.text,\n    letterSpacing: -1.0"]],
    [() => checkTotals, [CARD, '{ color: color.candidateTextOnSoft }]}>{t(', '{ color: color.candidateText }]}>{t(']],
    [() => checkFilters, [CARD, 'borderColor: categoryColor[c.id].strong', 'borderColor: color.line']],
    [() => checkFilters, [CARD, "segmentTextActive: { fontWeight: '700' }", 'segmentTextActive: {}']],
    [() => checkBadges, [CARD, '<CategoryBadge category={item.category} />', '']],
    [() => checkPhotos, [CARD, "item.image_uri ? undefined : t('history.noPhoto')", 'undefined']],
    [() => checkTag, ['components/domain/RecordsHeader.tsx', '{!tagBelow && <TripTag />}', '<TripTag />\n          <TripTag />']],
  ];
  notEqual(broken.length, 0);
  for (const [check, edit] of broken) {
    const options = { edits: [edit] };
    const run = check() === checkTop ? checkTop(options, tripPalette.sea.base) : check()(options);
    await run.then(
      () => ok(false, `落ちない：${edit[1]}`),
      (error) => equal(error.code, 'ERR_ASSERTION', `${edit[1]}: ${error.message}`),
    );
  }
});
