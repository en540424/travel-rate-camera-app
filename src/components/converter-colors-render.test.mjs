/**
 * 換算のタブの配色（`design/app-colors-design-2026-12.md`）：本物の画面と本物の tokens を描いて、旅行のカードと候補・購入済みの選び方を見る。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { afterEach, test } from 'node:test';

import { h, load, render } from '../../tools/test-helpers/mini-render.mjs';

const tokens = load('theme/tokens.ts');
const tripColors = load('config/trip-colors.ts');
const { color, tripPalette } = tokens;
const WHITE = '#FFFFFF';

const drawn = [];
const pushed = [];
const record = (kind) =>
  function Recorded(props) {
    drawn.push({ kind, props });
    const children = typeof props.children === 'function' ? props.children({ pressed: false }) : props.children;
    return h(kind, null, children);
  };
const all = (kind) => drawn.filter((d) => d.kind === kind).map((d) => d.props);
const flat = (style) =>
  Array.isArray(style) ? Object.assign({}, ...style.map(flat)) : typeof style === 'function' ? flat(style({ pressed: false })) : style || {};

const world = { trip: null };
const Screen = load('app/(tabs)/converter.tsx', {
  'expo-file-system/legacy': {},
  'expo-image': { Image: record('image') },
  'expo-image-picker': {},
  'expo-router': { router: { push: (to) => pushed.push(to), navigate: (to) => pushed.push(to) } },
  'react-native': {
    Alert: {}, Platform: { OS: 'ios' }, StyleSheet: { create: (s) => s }, View: record('view'), Pressable: record('pressable'),
    ScrollView: record('scroll'), TextInput: record('input'),
  },
  'react-native-safe-area-context': { SafeAreaView: record('safe') },
  '@/components/themed-text': { ThemedText: record('text') }, '@/components/ui/LineIcon': { LineIcon: () => null },
  '@/components/domain': { CurrencyFlagImage: record('flag') },
  '@/components/domain/SaveLimitSheet': { SaveLimitSheet: () => null },
  '@/components/ui': { LineIcon: () => null, EmptyState: ({ title }) => h('v', null, title), PrimaryButton: record('primary') },
  '@/constants/currencies': { CURRENCIES: { TWD: { symbol: 'NT$' }, JPY: { symbol: '¥' } } },
  '@/config/limits': { FREE_LIMITS: { saves: 10 }, canSaveEntry: () => true },
  '@/config/trip-colors': tripColors,
  '@/hooks/use-history': { useHistory: () => ({ totalCount: 0, addEntry: async () => ({}) }) },
  '@/hooks/use-discard-unsaved-photo': { useDiscardUnsavedPhoto: () => async () => {} },
  '@/hooks/use-purchases': { useIsPro: () => false },
  '@/hooks/use-rates': { useRates: () => ({ rates: {} }) },
  '@/hooks/use-trips': { useTrips: () => ({ activeTrip: world.trip }) },
  '@/stores/settings-store': { useSettingsStore: () => ({ setPendingCameraAmount() {} }) },
  '@/theme/tokens': tokens,
  '@/hooks/use-rate-labels': { useRateLabels: () => ({}) },
  '@/utils/format': {
    amountInputDecimals: () => 2, amountKeyboard: () => ({ keyboardType: 'decimal-pad' }), amountTextForInput: String,
    formatForeign: String, formatHomeAmount: String, formatTripRate: () => '1 TWD = 4.7円', homeSymbol: String,
  },
  '@/i18n': { useT: () => (key, params) => (params ? `${key}:${Object.values(params).join(',')}` : key) },
  '@/utils/home-currency-core': { isDomesticTrip: (trip) => trip?.base_currency === 'JPY', tripHomeCurrency: () => 'JPY' },
  '@/utils/save-failure-core': {},
  '@/hooks/use-active-trip-rate': { useActiveTripRate: () => ({ rate: 4.7 }) },
  '@/lib/fx/trip-rate-core': { fallbackRateForResolved: () => undefined },
  '@/utils/save-values-core': { converterAmounts: () => ({ effectiveRate: 4.7, result: 0 }) },
  '@/i18n/device-number-format': { deviceDecimalSeparator: () => '.' },
  '@/utils/decimal-input': { acceptAmountTextChange: () => true, parseNumberInput: () => ({ ok: false }) },
  '@/hooks/use-amount-input-guard': { useAmountInputGuard: () => ({}) },
  '@/components/number-input-error': { NumberInputError: () => null },
}).default;

let view;
afterEach(async () => {
  await view?.unmount();
  view = undefined;
  drawn.length = 0;
  pushed.length = 0;
});
async function draw(trip) {
  await view?.unmount();
  drawn.length = 0;
  world.trip = trip;
  view = await render(h(Screen));
  return view;
}
const trip = (extra) => ({ id: 1, name: '台北', base_currency: 'TWD', target_currency: 'JPY', ...extra });
const textProps = (word) => all('text').find((p) => [p.children].flat().join('') === word);
const textColor = (word) => flat(textProps(word).style).color;
const cardViews = () => [...all('pressable'), ...all('view')].filter((p) => flat(p.style).flexWrap === 'wrap' && flat(p.style).backgroundColor);
/** 選び方のボタン（候補・購入済み）の、最後に描いた 2 つ */
const saveButtons = () => all('pressable').filter((p) => flat(p.style).borderWidth === 2).slice(-2);

test('旅行のカード：6 色と、色の無い行の予備。地は旅行の色、文字は全部純白', async () => {
  const cases = [...tripColors.TRIP_COLOR_IDS.map((id) => [trip({ color: id }), id]), [trip({ id: 2, color: null }), 'sunset'], [trip({ id: 3 }), 'forest']];
  for (const [row, id] of cases) {
    await draw(row);
    const [card] = cardViews();
    equal(flat(card.style).backgroundColor, tripPalette[id].base, id);
    ok(flat(card.style).minHeight >= 44);
    for (const word of ['台北', 'converter.tripSub:TWD,1 TWD = 4.7円', 'converter.editLink.trip']) equal(textColor(word), WHITE, `${id} ${word}`);
  }
});

test('旅行のカード：押すとレートの設定。国旗は白い枠の中', async () => {
  await draw(trip({ color: 'night' }));
  const [card] = cardViews();
  equal(card.accessibilityRole, 'button');
  await view.act(() => card.onPress());
  deepEqual(pushed, ['/rate-setup']);
  ok(all('view').some((p) => flat(p.style).backgroundColor === color.card && flat(p.style).padding === 2));
});

test('国内の旅行：同じ色と白い文字で、押せない', async () => {
  await draw(trip({ base_currency: 'JPY', color: 'sand' }));
  const [card] = cardViews();
  deepEqual([flat(card.style).backgroundColor, card.onPress], [tripPalette.sand.base, undefined]);
  for (const word of ['台北', 'converter.domesticTripSub.jpy']) equal(textColor(word), WHITE, word);
});

test('候補・購入済み：選んだ側は琥珀・緑の地と枠と文字。選んでいない側は地も枠も無い。44pt 以上', async () => {
  await draw(trip());
  const look = () => saveButtons().map((p) => [flat(p.style).backgroundColor, flat(p.style).borderColor, p.accessibilityState.selected]);
  ok(saveButtons().every((p) => flat(p.style).minHeight >= 44));
  deepEqual(look(), [[color.candidateSoft, color.candidateText, true], [undefined, 'transparent', false]]);
  equal(textColor('converter.status.candidate'), color.candidateTextOnSoft);
  equal(textColor('converter.status.purchased'), color.body);
  const [, purchased] = saveButtons();
  drawn.length = 0;
  await view.act(() => purchased.onPress());
  deepEqual(look(), [[undefined, 'transparent', false], [color.primarySoft, color.purchasedText, true]]);
  equal(textColor('converter.status.purchased'), color.purchasedText);
  equal(textColor('converter.status.candidate'), color.body);
});

test('旅行が無い時：カードも選び方も描かない', async () => {
  await draw(null);
  equal(view.text(), 'converter.empty.title');
  equal(cardViews().length, 0);
});
