/**
 * 開いたままの記録の画面（HD-09。設計書 §6-1）の**描く試験**：本物の `item-detail.tsx`・`item-edit.tsx` を描き、旅行が消えた後に
 * 「見つかりません」になり、保存できない事を見る。生きた旅行の記録は隠さない。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';

import { h, host, load, React, render } from '../../tools/test-helpers/mini-render.mjs';

const record = (over = {}) => ({ id: 1, trip_id: 7, memo: 'メモ', image_uri: null, is_purchased: 0, category: null, currency: 'USD', home_currency: 'JPY', foreign_amount: 10, jpy_amount: 1500, rate_used: 150, created_at: '2026-12-01 00:00:00', ...over });
const nothing = () => null;

async function mount(screen, { row = record(), fromHistory = true } = {}) {
  const log = { writes: [], presses: {}, inputs: [], deleted: [], unsaved: null };
  const env = { history: fromHistory ? [row] : [] };
  const listeners = new Set();
  const store = load('stores/deleted-trips-store.ts');
  const unsaved = load('stores/unsaved-changes-store.ts');
  const write = (name) => async () => {
    log.writes.push(name);
    if (env.hold) await env.hold;
  };
  const rn = {
    Platform: { OS: 'ios' },
    View: host('view'),
    ScrollView: host('scroll'),
    Pressable: ({ children, onPress }) => {
      const label = JSON.stringify(children?.props?.children ?? '');
      log.presses[label.replaceAll('"', '')] = onPress;
      return h('btn', null, typeof children === 'function' ? children({ pressed: false }) : children);
    },
    TextInput: ({ value, onChangeText }) => {
      log.inputs.push(onChangeText);
      return h('field', null, value);
    },
    StyleSheet: { create: (o) => o, hairlineWidth: 1 },
    Alert: { alert: nothing },
    Keyboard: { addListener: () => ({ remove: nothing }) },
    useWindowDimensions: () => ({ width: 393, height: 852, fontScale: 1 }),
  };
  const common = {
    'expo-router': {
      router: { canGoBack: () => true, back: nothing, replace: nothing, push: nothing },
      useFocusEffect: (run) => React.useEffect(() => run(), [run]),
      useLocalSearchParams: () => ({ id: '1' }),
      useNavigation: () => React.useMemo(() => ({ addListener: () => nothing, setOptions: nothing, dispatch: nothing }), []),
      usePathname: () => '/history/item-edit',
    },
    'expo-sqlite': { useSQLiteContext: () => ({}) },
    'react-native': rn,
    '@/components/fit-photo': { FitPhoto: nothing },
    '@/components/photo-modal': { PhotoModal: nothing },
    '@/components/themed-text': { ThemedText: host('text') }, '@/components/ui/LineIcon': { LineIcon: () => null },
    '@/components/domain/CategoryTile': { CategoryTile: nothing },
    '@/components/domain': { CategorySelector: nothing, CurrencyFlagImage: nothing },
    '@/config/categories': { categoryLabelKey: () => 'category', normalizeCategoryId: (v) => v },
    '@/db/queries/history': { getHistoryById: async () => (env.gone ? null : row) },
    '@/hooks/use-history': {
      useHistory: () => {
        const [, bump] = React.useState(0);
        React.useEffect(() => (listeners.add(bump), () => void listeners.delete(bump)), []);
        const reload = React.useCallback(() => {}, []);
        return { history: env.history, reload, updateAmount: write('amount'), updateMemo: write('memo'), togglePurchased: write('purchased'), updateImageUri: write('photo'), updateCategory: write('category'), removeEntry: write('remove') };
      },
    },
    '@/hooks/use-rate-labels': { useRateLabels: () => ({}) },
    '@/stores/deleted-trips-store': store,
    '@/theme/tokens': { categoryColor: load('theme/tokens.ts').categoryColor, color: {}, radius: {}, shadow: { card: {}, cta: {} } },
    '@/utils/home-currency-core': { isDomesticRecord: () => false, normalizeHomeCurrency: (v) => v, editHomeContextFor: () => ({}) },
    '@/utils/item-route-core': { itemExitPathFor: () => '/history', itemEditPathnameFor: () => '/history/item-edit' },
    '@/utils/text-fit': { AMOUNT_BOXES: { historySummary: [430, 60], itemDetailHero: [480, 36], tripListActive: [480, 68] }, cardInnerWidth: () => 0, MIN_AMOUNT_SCALE: 0.6, shrinkFloorWidth: () => 0 },
    '@/utils/resolve-image-uri': { deleteStoredPhotoFile: async () => {} },
    '@/hooks/use-discard-unsaved-photo': { useDiscardUnsavedPhoto: () => async () => 'kept' },
    '@/utils/format': { formatForeign: String, formatHomeAmount: String, formatTripRate: String, formatManualRate: String, amountInputDecimals: () => 2, amountKeyboard: () => ({ keyboardType: 'decimal-pad' }) },
    '@/i18n': { useT: () => (key) => key, useAppLanguage: () => 'ja' },
  };
  const detail = {
    'expo-symbols': { SymbolView: nothing },
    '@/components/domain/CategoryBadge': { CategoryBadge: nothing },
    '@/components/domain/TripTag': { TripTag: nothing },
    '@/constants/currencies': { getRecordCurrencyText: () => 'USD' },
    '@/components/proplus/proplus-shortcut': { RecordPlaceRow: nothing },
    '@/hooks/use-proplus': { useProPlusEntryVisible: () => false, useProPlusShortcutBodyKey: (key) => key },
    '@/hooks/use-trips': { useTrips: () => ({ activeTrip: null, isReadOnlyTrip: () => false }) },
    '@/i18n/region-format': { REGION_FORMAT: { clock: '24h' } },
    '@/utils/history-date-core': { deviceOffsetMinutesAt: () => 0, monthDayOfKey: () => ({ month: 12, day: 1 }), recordClock: () => ({ hours: 0, minutes: 0 }), recordDateKey: () => '2026-12-01', relativeDay: () => 'other', toDateKey: () => '2026-12-02' },
    '@/utils/locale-date-core': { formatClockTime: () => '00:00' },
    '@/utils/rate-source-core': { recordRateSourceRowText: () => null },
  };
  // 片付けの関数は描き直しても同じ物（本物の hook と同じ）
  const discard = async (uri) => void log.deleted.push(uri);
  const edit = {
    '@/hooks/use-discard-unsaved-photo': { useDiscardUnsavedPhoto: () => discard },
    'expo-file-system/legacy': { deleteAsync: async (uri) => void log.deleted.push(uri), documentDirectory: 'file:///d/', makeDirectoryAsync: async () => {}, copyAsync: async () => {} },
    '@/lib/camera-denied-alert': { showCameraDeniedAlert() {} },
    'expo-image-picker': { launchImageLibraryAsync: async () => ({ canceled: false, assets: [{ uri: 'file:///tmp/a.jpg' }] }) },
    '@/components/domain/PhotoChangeSheet': { PhotoChangeSheet: ({ onPickLibrary }) => ((log.pick = onPickLibrary), null) },
    '@/constants/currencies': { CURRENCIES: { USD: { symbol: '$' } } },
    '@/stores/unsaved-changes-store': unsaved,
    '@/hooks/use-unsaved-screen': load('hooks/use-unsaved-screen.ts', { '@/stores/unsaved-changes-store': unsaved }),
    '@/lib/discard-confirm': load('lib/discard-confirm.ts', { 'react-native': rn, '@/i18n': { getT: () => (key) => key }, '@/stores/unsaved-changes-store': unsaved }),
    '@/utils/edit-amount-core': { initialAmountText: () => '10', previewHomeAmount: () => 1500, resolveEditedAmount: () => ({ ok: true, changed: false }) },
    '@/i18n/device-number-format': { deviceDecimalSeparator: () => '.' },
    '@/utils/decimal-input': { acceptAmountTextChange: () => true, localizeNumberText: (v) => v, parseEditAmountText: (text) => ({ text, parsed: { ok: true } }) },
    '@/hooks/use-amount-input-guard': { useAmountInputGuard: () => ({}) },
    '@/components/number-input-error': { NumberInputError: nothing, numberInputErrorMessage: () => null },
  };
  const Screen = load(`app/(tabs)/(records)/history/${screen}.tsx`, { ...common, ...(screen === 'item-detail' ? detail : edit) }).default;
  const view = await render(h(Screen));
  return {
    log, env, view,
    unsaved: () => unsaved.useUnsavedChangesStore.getState().hasUnsavedChanges,
    gone: (ids) => view.act(() => store.useDeletedTripsStore.getState().add(ids)),
    reload: (history) => view.act(() => {
      env.history = history;
      env.gone = history.length === 0;
      listeners.forEach((bump) => bump((n) => n + 1));
    }),
  };
}

for (const [screen, missing, alive] of [['item-detail', 'itemDetail.notFound', 'itemDetail.edit'], ['item-edit', 'itemEdit.notFound', 'itemEdit.photo.title']]) {
  for (const fromHistory of [true, false]) {
    test(`${screen}（${fromHistory ? '一覧の記録' : '1 件で読んだ記録'}）：ほかの旅行が消えても出たまま。この旅行が消えたら「見つかりません」`, async () => {
      const s = await mount(screen, { fromHistory });
      ok(s.view.text().includes(alive));
      await s.gone([8]);
      ok(s.view.text().includes(alive), '生きた旅行の記録を隠さない');
      await s.gone([7]);
      equal(s.view.text(), `${missing}|common.back`);
    });
  }
  test(`${screen}：旅行の無い記録は隠さない`, async () => {
    const s = await mount(screen, { row: record({ trip_id: null }) });
    await s.gone([7]);
    ok(s.view.text().includes(alive));
  });
}

test('item-edit：直しかけ（未保存）のまま旅行が消える → 保存の口は呼べず、戻る時の確認も出ない。一覧から記録が消えた後も同じ', async () => {
  for (const emptied of [false, true]) {
    const s = await mount('item-edit');
    await s.view.act(() => s.log.inputs.at(-1)('直した'));
    equal(s.unsaved(), true);
    const save = s.log.presses['itemEdit.save.action'];
    ok(save, `保存のボタン：${Object.keys(s.log.presses)}`);
    if (emptied) await s.reload([]);
    await s.gone([7]);
    equal(s.view.text(), 'itemEdit.notFound|common.back', String(emptied));
    equal(s.unsaved(), false, String(emptied));
    deepEqual(s.log.writes, []);
  }
});

test('item-edit：保存の途中で旅行が消えても、書き込み中の写真は消さない', async () => {
  const s = await mount('item-edit');
  const tick = () => new Promise((r) => setImmediate(r));
  await s.view.act(async () => {
    s.log.pick();
    await tick();
  });
  let done;
  s.env.hold = new Promise((r) => (done = r));
  await s.view.act(async () => {
    s.log.presses['itemEdit.save.action']();
    await tick();
  });
  deepEqual(s.log.writes, ['photo']);
  await s.gone([7]);
  deepEqual(s.log.deleted, []);
  await s.view.act(async () => {
    done();
    await tick();
  });
});

test('item-edit：まだ保存していない写真の下書きは、旅行が消えた時に消す（指す記録が無いまま残さない）', async () => {
  const s = await mount('item-edit');
  await s.view.act(async () => {
    s.log.pick();
    await new Promise((r) => setImmediate(r));
  });
  deepEqual(s.log.deleted, []);
  await s.gone([7]);
  equal(s.log.deleted.length, 1);
  ok(s.log.deleted[0].startsWith('file:///d/photos/'));
});
