/**
 * 未保存の入力が在る時に、外からのリンク（ウィジェット・直接のリンク）が届いても、確認なしに書きかけが消えない事を、
 * **本物の expo-router** と**本物の `item-edit.tsx`・`trip-record-add.tsx`・`+native-intent.tsx`・`(tabs)/_layout.tsx`** で確かめる。
 * 偽物は端末の口・DB の読み書き・写真の file。実機のリンクは確かめていない（TEST_CHECKLIST #229）。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { register } from 'node:module';
import { afterEach, test } from 'node:test';

import { React, device, expoRouter, h, Host, load, require, startApp } from '../../tools/test-helpers/expo-router-app.mjs';
import { currentRoutes, page, reactNavigation, shared } from '../../tools/test-helpers/expo-router-routes.mjs';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const categories = await import('../config/categories.ts');
const currencies = await import('../constants/currencies.ts');
const homeCore = await import('./home-currency-core.ts');
const editAmountCore = await import('./edit-amount-core.ts');
const itemRoute = await import('./item-route-core.ts');
const decimalInput = await import('./decimal-input.ts');
const addCore = await import('./trip-record-add-core.ts');
const periodCore = await import('./trip-period-core.ts');
const weekdayKeys = await import('../i18n/weekday-keys.ts');

const { create } = require('zustand');
const rn = require('react-native');
const nothing = () => null;

const record = (id) => ({ id, trip_id: 1, currency: 'JPY', home_currency: 'JPY', jpy_amount: 100 * id, foreign_amount: 100 * id, rate_used: 1, memo: `memo${id}`, is_purchased: 0, category: null, image_uri: null });
const records = create(() => ({ rows: [record(1), record(2)] }));
const patch = (id, change) => records.setState({ rows: records.getState().rows.map((r) => (r.id === id ? { ...r, ...change } : r)) });

/** 止める物と記録 */
let world;
const reset = () => {
  records.setState({ rows: [record(1), record(2)] });
  world = { memoHold: null, memoFails: false, discardHold: null, discarded: [], fields: new Map(), buttons: new Map(), photo: new Map(), gesture: new Map() };
};
reset();

/** 画面（route の key）ごとに、入力の欄とボタンを覚える */
const useRouteKey = () => reactNavigation.useRoute().key;
const textOf = (node) => (Array.isArray(node) ? node.map(textOf).join('') : typeof node === 'string' ? node : node?.props ? textOf(node.props.children) : '');
const screenNative = {
  ...rn,
  View: Host,
  ScrollView: Host,
  Pressable: ({ children, onPress }) => {
    const key = useRouteKey();
    const shown = typeof children === 'function' ? children({ pressed: false }) : children;
    world.buttons.set(`${key} ${textOf(shown)}`, onPress);
    return h('v', null, shown);
  },
  TextInput: ({ value, onChangeText, placeholder }) => {
    const key = useRouteKey();
    world.fields.set(`${key} ${placeholder === 'itemEdit.memo.placeholder' ? 'memo' : 'amount'}`, { value, set: onChangeText });
    return h('v', null, value);
  },
};
/** 本物の navigation のまま、画面ごとのスワイプバックの可否を覚える */
const watchedRouter = {
  ...expoRouter,
  useNavigation: () => {
    const navigation = expoRouter.useNavigation();
    const key = useRouteKey();
    return React.useMemo(
      () => ({
        ...navigation,
        setOptions: (options) => {
          if ('gestureEnabled' in options) world.gesture.set(key, options.gestureEnabled);
          navigation.setOptions(options);
        },
      }),
      [navigation, key],
    );
  },
};
const PhotoChangeSheet = ({ onPickLibrary }) => {
  world.photo.set(useRouteKey(), onPickLibrary);
  return null;
};
const t = (key) => key;
let copies = 0;
const commonStubs = () => ({
  'expo-file-system/legacy': { documentDirectory: 'file:///docs/', makeDirectoryAsync: async () => {}, copyAsync: async () => { if (world.copyHold) await world.copyHold; } },
  'expo-image-picker': { launchImageLibraryAsync: async () => { if (world.pickHold) await world.pickHold; return { canceled: false, assets: [{ uri: `file:///cache/${++copies}.jpg` }] }; } },
  '@/lib/camera-denied-alert': { showCameraDeniedAlert: nothing },
  '@/components/domain': { CategorySelector: nothing },
  '@/components/domain/CategoryTile': { CategoryTile: nothing },
  '@/components/domain/PhotoChangeSheet': { PhotoChangeSheet },
  '@/components/fit-photo': { FitPhoto: nothing },
  '@/components/photo-modal': { PhotoModal: nothing },
  '@/components/themed-text': { ThemedText: Host }, '@/components/ui/LineIcon': { LineIcon: () => null },
  '@/components/number-input-error': { NumberInputError: nothing, numberInputErrorMessage: () => null },
  '@/constants/currencies': currencies,
  '@/hooks/use-amount-input-guard': { useAmountInputGuard: () => ({}) },
  '@/hooks/use-rate-labels': { useRateLabels: () => ({}) },
  '@/hooks/use-discard-unsaved-photo': {
    useDiscardUnsavedPhoto: () => async (uri) => {
      if (world.discardHold) await world.discardHold;
      world.discarded.push(uri);
    },
  },
  '@/i18n': { useT: () => t },
  '@/i18n/device-number-format': { deviceDecimalSeparator: () => '.' },
  '@/theme/tokens': { categoryColor: load('theme/tokens.ts').categoryColor, color: {}, radius: {}, shadow: { card: {}, cta: {} } },
  '@/utils/decimal-input': decimalInput,
  '@/utils/format': { formatForeign: String, formatHomeAmount: String, formatManualRate: String, amountInputDecimals: () => 0, amountKeyboard: () => ({ keyboardType: 'number-pad' }) },
  '@/utils/home-currency-core': homeCore,
});
/** 直す前のソースは、この取り込みを読まない（getter なので、読んだ時だけ作る） */
const screenHook = (stubs) =>
  Object.defineProperty(stubs, '@/hooks/use-unsaved-screen', {
    enumerable: true,
    get: () => load('hooks/use-unsaved-screen.ts', { '@/stores/unsaved-changes-store': shared.unsaved }),
  });

const itemEdit = () =>
  load(
    'app/(tabs)/(records)/history/item-edit.tsx',
    screenHook({
      ...commonStubs(),
      'expo-router': watchedRouter,
      'expo-sqlite': { useSQLiteContext: () => ({}) },
      'react-native': screenNative,
      '@/config/categories': categories,
      '@/db/queries/history': { getHistoryById: async (_db, id) => records.getState().rows.find((r) => r.id === id) ?? null },
      '@/hooks/use-history': {
        useHistory: () => ({
          history: records((s) => s.rows),
          reload: nothing,
          updateAmount: async (id, foreign_amount, jpy_amount) => patch(id, { foreign_amount, jpy_amount }),
          updateMemo: async (id, memo) => {
            if (world.memoHold) await world.memoHold;
            if (world.memoFails) throw new Error('write');
            patch(id, { memo });
          },
          togglePurchased: async () => {},
          updateImageUri: async (id, image_uri) => patch(id, { image_uri }),
          updateCategory: async () => {},
          removeEntry: async (id) => {
            if (world.removeHold) await world.removeHold;
            if (world.removeFails) throw new Error('delete');
            records.setState({ rows: records.getState().rows.filter((r) => r.id !== id) });
          },
        }),
      },
      '@/stores/deleted-trips-store': load('stores/deleted-trips-store.ts'),
      '@/stores/unsaved-changes-store': shared.unsaved,
      '@/lib/discard-confirm': shared.confirm,
      '@/utils/edit-amount-core': editAmountCore,
      '@/utils/item-route-core': itemRoute,
    }),
  );

const EDITORS = ['(tabs)/(records)/history/item-edit', '(tabs)/(records)/calendar/item-edit', 'trip-record-edit', 'proplus/item-edit'];
function routesWithEditors(extra = () => ({})) {
  const routes = currentRoutes();
  const module = itemEdit();
  for (const name of EDITORS) routes[name] = module;
  return { ...routes, ...extra() };
}

let app;
const start = async (routes = routesWithEditors(), options) => (app = await startApp(routes, options));
const close = async () => {
  const closing = app;
  app = undefined;
  try {
    await closing?.close();
  } catch (err) {
    // 戻る先が無い画面の `router.back` は、開発用の知らせを出す（アプリの今の動き。その試験だけ許す）
    const others = err.message.split('console.error：').join('').split('The action ').filter((part) => part && !part.startsWith("'GO_BACK' was not handled"));
    if (!world.noBack || others.length > 0) throw err;
  }
};
afterEach(async () => {
  await close();
  reset();
});

const SCHEME = 'travelratecameraapp:///';
const open = (path) => app.open(SCHEME + path);
/** 前の画面の route の key */
const frontKey = (state = app.root()) => {
  const route = state.routes[state.index ?? state.routes.length - 1];
  return route.state ? frontKey(route.state) : route.key;
};
const field = (name = 'memo', key = frontKey()) => world.fields.get(`${key} ${name}`);
const type = (value, key = frontKey()) => app.act(() => field('memo', key).set(value));
const tap = (label, key = frontKey()) => app.act(() => void world.buttons.get(`${key} ${label}`)());
const alerts = () => device.alerts.length;
const answer = (style) => app.act(() => device.alerts.at(-1).buttons.find((b) => b.style === style).onPress?.());
/** 画面の並び（名前と引数）。key は比べない */
const shape = (state = app.root()) =>
  state.routes.map((r, i) => ({ name: r.name, id: r.params?.id, front: i === (state.index ?? state.routes.length - 1), in: r.state ? shape(r.state) : undefined }));

/** 書きかけの画面を開く道。`[開く手順, 前に来る画面]` */
const FROM = {
  history: ['/history', '/history/item-edit?id=1'],
  calendar: ['/calendar', '/calendar/item-edit?id=1'],
  'trip-record-edit': ['/trip-list', '/trip-records', '/trip-record-edit?id=1'],
  'proplus/item-edit': ['/proplus/schedule', '/proplus/item-edit?id=1'],
};
async function editing(from = 'history', routes) {
  await start(routes);
  for (const href of FROM[from]) await app.router('push', href);
  equal(field().value, 'memo1', `${from}：記録が出ている`);
}

const LINKS = ['x/history', 'history', 'history/item-detail?id=2', 'history/item-edit?id=2', 'x/calendar', 'x/translate', 'trip-record-edit?id=2', 'proplus/item-edit?id=2'];
const CASES = [...LINKS.map((l) => ['history', l]), ['calendar', 'x/calendar'], ['trip-record-edit', 'x/history'], ['proplus/item-edit', 'x/history']];

for (const [from, link] of CASES) {
  test(`${from} で編集中に ${link}：聞く。「続ける」は変わらず、「破棄」は未保存が無い時と同じ行き先`, async () => {
    await editing(from);
    await open(link);
    equal(alerts(), 0, '未保存が無ければ聞かない');
    const clean = shape();
    await close();
    reset();

    await editing(from);
    const editor = frontKey();
    await type('書きかけ');
    const before = shape();
    await open(link);
    equal(alerts(), 1, '聞く');
    equal(device.alerts[0].title, 'itemEdit.alert.discard.title');
    deepEqual(shape(), before, '聞いている間は動かない');
    await answer('cancel');
    deepEqual(shape(), before);
    equal(field('memo', editor).value, '書きかけ');

    await open(link);
    equal(alerts(), 2);
    await answer('destructive');
    deepEqual(shape(), clean, '未保存が無い時と同じ行き先・同じ重なり方');
    equal(records.getState().rows[0].memo, 'memo1', '書いていない');
    // 編集画面が残る道では、下書きは読み込み時点へ戻っている（同じ画面を 2 番で使い回した時は 2 番の値）
    if (JSON.stringify(app.root()).includes(editor)) equal(field('memo', editor).value, link === 'history/item-edit?id=2' ? 'memo2' : 'memo1');
  });
}

test('下書きの写真：「続ける」では消さず、「破棄」で片付ける', async () => {
  await editing();
  await app.act(() => void world.photo.get(frontKey())());
  equal(world.discarded.length, 0);
  await open('x/translate');
  await answer('cancel');
  equal(world.discarded.length, 0);
  await open('x/translate');
  await answer('destructive');
  equal(world.discarded.length, 1);
  ok(world.discarded[0].startsWith('file:///docs/photos/'));
});

test('確認の間に次のリンク：Alert は 1 つのまま、後の行き先を採る。「続ける」はどちらも移らない', async () => {
  await editing();
  await type('書きかけ');
  const before = shape();
  await open('x/translate');
  await open('x/calendar');
  equal(alerts(), 1);
  await answer('cancel');
  deepEqual(shape(), before);
  await open('x/translate');
  await open('x/calendar');
  equal(alerts(), 2);
  await answer('destructive');
  equal(app.focused(), '(tabs)/(records)/calendar/index');
});

test('下タブの確認の間にリンク：Alert は 1 つのまま、リンクの行き先へ', async () => {
  await editing();
  await type('書きかけ');
  await app.press('tabs.camera');
  await open('x/translate');
  equal(alerts(), 1);
  await answer('destructive');
  equal(app.focused(), '(tabs)/translation');
});

test('編集画面が 2 枚：後から開いた画面が、下の書きかけを消した事にしない。「破棄」は下の画面も戻す', async () => {
  await editing();
  const under = frontKey();
  await type('下の書きかけ');
  await app.router('push', '/proplus/reminders');
  await app.router('push', '/proplus/item-edit?id=2');
  equal(field().value, 'memo2');
  await open('x/history');
  equal(alerts(), 1, '上の画面が未保存でなくても聞く');
  await answer('cancel');
  await app.router('back');
  await app.router('back');
  equal(field('memo', under).value, '下の書きかけ');
  await app.router('push', '/proplus/reminders');
  await open('x/translate');
  equal(alerts(), 2, '上の画面を閉じた後も聞く');
  await answer('destructive');
  equal(field('memo', under).value, 'memo1', '前面でない編集画面の下書きも戻る');
});

test('戻るの確認の間にリンク：Alert は 1 つのまま、リンクの行き先へ。下の編集画面も戻る', async () => {
  await editing();
  await type('書きかけ');
  await app.router('back');
  equal(alerts(), 1);
  await open('x/translate');
  equal(alerts(), 1);
  await answer('destructive');
  equal(app.focused(), '(tabs)/translation');
});

test('戻るの確認の「破棄」は、その画面だけを戻す（下の編集画面の書きかけは残る）', async () => {
  await editing();
  const under = frontKey();
  await type('下の書きかけ');
  await app.router('push', '/proplus/reminders');
  await app.router('push', '/proplus/item-edit?id=2');
  await type('上の書きかけ');
  await app.router('back');
  await answer('destructive');
  equal(app.focused(), 'proplus/reminders');
  equal(field('memo', under).value, '下の書きかけ');
});

test('通知から開く道（push）：聞かず、下書きが残る', async () => {
  await editing();
  const editor = frontKey();
  await type('書きかけ');
  await app.router('push', shared.intent.externalPath('/x/trip/reminders'));
  equal(app.focused(), 'proplus/reminders');
  equal(alerts(), 0);
  await app.router('back');
  equal(field('memo', editor).value, '書きかけ');
});

test('+native-intent：聞く必要が無ければ同期で同じ値（Promise でない）。起動の時と行き先が無い時は聞かない', async () => {
  await editing();
  const go = (path, initial = false) => shared.intent.redirectSystemPath({ path, initial });
  equal(go('/x/history'), '/history');
  equal(go('/x/unknown'), null);
  await type('書きかけ');
  equal(go('/x/history', true), '/history');
  equal(go('/x/unknown'), null);
  equal(alerts(), 0);
});

test('+native-intent：次のリンクが来たら前の Promise は null で終え、「破棄」で後の行き先を返す。聞けない時は移らない', { timeout: 10_000 }, async () => {
  await editing();
  await type('書きかけ');
  const go = (path) => shared.intent.redirectSystemPath({ path, initial: false });
  const first = go('/x/history');
  const second = go('/x/camera');
  ok(first instanceof Promise && second instanceof Promise);
  equal(await Promise.race([first, new Promise((resolve) => setTimeout(resolve, 100, '終わらない'))]), null);
  await answer('destructive');
  equal(await second, '/');
  equal(alerts(), 1);
  await type('また書く');
  const alert = rn.Alert.alert;
  rn.Alert.alert = () => {
    throw new Error('no alert');
  };
  try {
    equal(await go('/x/history'), null);
  } finally {
    rn.Alert.alert = alert;
  }
});

test('起動のリンクは聞かない', async () => {
  await start(routesWithEditors(), { url: `${SCHEME}history/item-edit?id=1` });
  equal(app.focused(), '(tabs)/(records)/history/item-edit');
  equal(alerts(), 0);
});

/* ── 保存の途中 ── */

const gate = () => {
  let release;
  const promise = new Promise((resolve) => (release = resolve));
  return { promise, release };
};

for (const [name, hold] of [
  ['DB へ書く間', 'memoHold'],
  ['書き終えて、前の写真を片付ける間（未保存は無い）', 'discardHold'],
]) {
  test(`保存の途中（${name}）のリンク：聞かずに捨て、保存は 1 回だけ戻る`, async () => {
    patch(1, { image_uri: 'file:///docs/photos/old.jpg' });
    await editing();
    await app.act(() => void world.photo.get(frontKey())());
    const held = gate();
    world[hold] = held.promise;
    await tap('itemEdit.save.action');
    const before = shape();
    for (const link of ['history/item-edit?id=2', 'x/translate']) await open(link);
    equal(alerts(), 0);
    deepEqual(shape(), before, '移らない');
    await app.act(() => held.release());
    equal(app.focused(), '(tabs)/(records)/history/index', '保存の戻る 1 回だけ');
    ok(records.getState().rows[0].image_uri.startsWith('file:///docs/photos/'));
    deepEqual(world.discarded, ['file:///docs/photos/old.jpg'], '確定した写真は消さない');
    await open('x/translate');
    equal(app.focused(), '(tabs)/translation', '保存の後のリンクは通る');
    equal(alerts(), 0);
  });
}

test('保存の途中のリンク：保存が失敗したら、書きかけは画面に残る', async () => {
  await editing();
  await type('書きかけ');
  const held = gate();
  world.memoHold = held.promise;
  world.memoFails = true;
  const warn = console.warn;
  console.warn = nothing;
  await tap('itemEdit.save.action');
  await open('x/translate');
  await app.act(() => held.release());
  console.warn = warn;
  equal(app.focused(), '(tabs)/(records)/history/item-edit');
  equal(field().value, '書きかけ');
  equal(device.alerts.at(-1).title, 'itemEdit.alert.saveFailed.title');
  await open('x/translate');
  equal(device.alerts.at(-1).title, 'itemEdit.alert.discard.title', '失敗の後は、また聞く');
});

/* ── 破棄の後の戻るの守り（allowLeaveRef） ── */

const DISCARDS = [
  ['別の記録へのリンク（同じ画面を使い回す）', () => open('history/item-edit?id=2')],
  ['同じ記録へのリンク（読み込み直さない）', () => open('history/item-edit?id=1')],
  ['下タブの「記録」', async () => {
    await app.press('tabs.records');
    await app.router('push', '/history/item-edit?id=1');
  }],
];
for (const [name, leave] of DISCARDS) {
  test(`破棄の後（${name}）：次の書きかけを戻る時に、また聞く`, async () => {
    await editing();
    await type('1 回目');
    await leave();
    if (alerts() === 0) throw new Error('聞いていない');
    await answer('destructive');
    // 「記録」で一覧へ戻る道では、もう一度開く
    if (!app.focused().endsWith('item-edit')) await app.router('push', '/history/item-edit?id=1');
    await type('2 回目');
    const count = alerts();
    await app.router('back');
    equal(alerts(), count + 1, '確認なしに戻らない');
    equal(app.focused(), '(tabs)/(records)/history/item-edit');
  });
}

/* ── ほかの確認を持つ画面 ── */

const addScreen = (state) =>
  load(
    'app/trip-record-add.tsx',
    screenHook({
      ...commonStubs(),
      'expo-router': expoRouter,
      'react-native': screenNative,
      '@/components/ui': { LineIcon: () => null, PrimaryButton: ({ onPress }) => ((state.save = onPress), null) },
      '@/hooks/use-trip-record-add': {
        useTripRecordAdd: () => {
          const [saving, setSaving] = React.useState(false);
          return {
            gate: { kind: 'ready', trip: { id: 1, name: 'A', base_currency: 'JPY', started_at: '2026-01-01', ended_at: '2026-01-03' } },
            plan: { kind: 'domestic', resolved: { basis: { home: 'JPY' } } },
            saving,
            defaultDate: '2026-01-03',
            range: { from: '2026-01-01', to: '2026-01-03' },
            evaluate: () => ({ input: {}, preview: null, amountParse: null, rateParse: null }),
            save: async () => {
              setSaving(true);
              try {
                await state.hold;
                return { kind: 'saved' };
              } finally {
                setSaving(false);
              }
            },
          };
        },
      },
      '@/i18n/weekday-keys': weekdayKeys,
      '@/utils/trip-period-core': periodCore,
      '@/utils/trip-record-add-core': addCore,
      '@/lib/discard-confirm': shared.confirm,
    }),
  ).default;

async function adding(state = {}) {
  await start(routesWithEditors(() => ({ 'trip-record-add': page('trip-record-add', addScreen(state)) })));
  for (const href of ['/trip-list', '/trip-records', '/trip-record-add?tripId=1']) await app.router('push', href);
}

test('記録の追加：入力したままリンクが届くと聞く。何も打っていなければ聞かない', async () => {
  await adding();
  await open('x/history');
  equal(alerts(), 0);
  await close();
  await adding();
  await type('書きかけ');
  const before = shape();
  await open('x/history');
  equal(alerts(), 1);
  await answer('cancel');
  deepEqual(shape(), before);
  await open('x/history');
  await answer('destructive');
  equal(app.focused(), '(tabs)/(records)/history/index');
});

test('記録の追加：保存の途中のリンクは、聞かずに捨てる。保存の後の戻るは 1 回', async () => {
  const held = gate();
  const state = { hold: held.promise };
  await adding(state);
  await type('書きかけ');
  await app.act(() => void state.save());
  const before = shape();
  await open('x/trip/reminders');
  await open('x/translate');
  equal(alerts(), 0);
  deepEqual(shape(), before);
  await app.act(() => held.release());
  equal(app.focused(), 'trip-records');
  await open('x/translate');
  equal(app.focused(), '(tabs)/translation');
  equal(alerts(), 0);
});

test('画面が閉じたら登録を外す：保存が返らないまま戻った後も、リンクは通る', async () => {
  const held = gate();
  const state = { hold: held.promise };
  await adding(state);
  await type('書きかけ');
  await app.act(() => void state.save());
  await app.router('back');
  equal(app.focused(), 'trip-records');
  await open('x/translate');
  equal(app.focused(), '(tabs)/translation');
  await app.act(() => held.release());
});

test('下タブは、戻せない画面（記録の追加・取り込み）の下書きでは聞かない', async () => {
  const ctl = {};
  await start(routesWithEditors(() => ({ 'proplus/import': page('proplus/import', guarded(ctl)) })));
  await app.router('push', '/proplus/import');
  await app.act(() => ctl.set(true));
  await app.router('push', '/proplus/lists');
  await app.router('navigate', { pathname: '/', params: { memo: 'm' } });
  equal(app.tabs().length, 2, '(tabs) が取り込みの上に重なる');
  const button = device.pressables.filter((p) => p['aria-label']?.startsWith('camera, tab,') || p['aria-label']?.startsWith('tabs.camera, tab,')).at(-1);
  const converter = device.pressables.filter((p) => p['aria-label']?.startsWith('tabs.converter, tab,')).at(-1);
  ok(button && converter);
  await app.act(() => converter.onPress({ preventDefault() {}, defaultPrevented: false }));
  equal(alerts(), 0);
  equal(app.focused(), '(tabs)/converter');
});

/** assist・取り込みが使う、本物の `useDiscardGuard` */
const guarded = (ctl) => {
  const guard = load(
    'hooks/use-discard-guard.ts',
    screenHook({ 'expo-router': expoRouter, 'expo-router/react-navigation': reactNavigation, 'react-native': rn, '@/i18n': { useT: () => t }, '@/lib/discard-confirm': shared.confirm, '@/stores/record-name-handoff': { recordNameDropper: () => () => {} } }),
  );
  return function Guarded() {
    const [active, setActive] = React.useState(false);
    ctl.set = setActive;
    guard.useDiscardGuard(active, { title: 'title', body: 'body' }, () => setActive(false));
    return h('p', null, 'guarded');
  };
};
for (const name of ['proplus/assist', 'proplus/import']) {
  test(`${name}（useDiscardGuard）：入力が在る時だけ、リンクで聞く`, async () => {
    const ctl = {};
    await start(routesWithEditors(() => ({ [name]: page(name, guarded(ctl)) })));
    await app.router('push', `/${name}`);
    await open('x/history');
    equal(alerts(), 0);
    await app.router('navigate', `/${name}`);
    await app.act(() => ctl.set(true));
    await open('x/history');
    equal(alerts(), 1);
    equal(app.focused(), name);
    await answer('destructive');
    equal(app.focused(), '(tabs)/(records)/history/index');
  });
}

/** 保存の途中の印を持つ `useDiscardGuard` の画面（assist・取り込みの形：保存の途中は確認を出さず、途中の印だけを伝える） */
const savingScreen = (ctl) => {
  const guard = load(
    'hooks/use-discard-guard.ts',
    screenHook({ 'expo-router': expoRouter, 'expo-router/react-navigation': reactNavigation, 'react-native': rn, '@/i18n': { useT: () => t }, '@/lib/discard-confirm': shared.confirm, '@/stores/record-name-handoff': { recordNameDropper: () => () => {} } }),
  );
  return function Saving() {
    guard.useDiscardGuard(false, { title: 'title', body: 'body' }, () => {}, () => ctl.writing);
    return h('p', null, 'saving');
  };
};
for (const name of ['proplus/assist', 'proplus/import']) {
  test(`${name}：直接開いて保存している途中のリンクは、聞かずに捨てる（下タブが下に積まれて画面が外れ、結果が届かなくならない）`, async () => {
    const ctl = { writing: true };
    await start(routesWithEditors(() => ({ [name]: page(name, savingScreen(ctl)) })), { url: `${SCHEME}${name}` });
    equal(app.tabs().length, 0, '下タブの無い形で始まる');
    const before = shape();
    await open('x/history');
    equal(alerts(), 0);
    deepEqual(shape(), before);
    ctl.writing = false;
    await open('x/history');
    equal(app.focused(), '(tabs)/(records)/history/index');
  });
}

/* ── A：確認が答えなしに消えても、次に押した物は聞く ── */

/** 下タブと戻るを、確認が出たままのはずの所でもう一度押す */
for (const [name, again] of [['下タブ', () => app.press('tabs.camera')], ['戻る', () => app.router('back')]]) {
  for (const [first, ask] of [['下タブ', () => app.press('tabs.camera')], ['リンク', () => open('x/translate')]]) {
    test(`${first}の確認が答えなしに消えた後の${name}：新しい確認が出て、古い方は何もしない`, async () => {
      await editing();
      await type('書きかけ');
      await ask();
      const lost = device.alerts.at(-1);
      const before = shape();
      await again();
      equal(alerts(), 2);
      // Android は、前の Alert の閉じた知らせを後から返す。新しい方は生きている
      await app.act(() => lost.options?.onDismiss?.());
      await app.act(() => lost.buttons.find((b) => b.style === 'destructive').onPress());
      deepEqual(shape(), before, '古い方は何もしない');
      equal(field().value, '書きかけ');
      await answer('destructive');
      equal(app.focused(), name === '下タブ' ? '(tabs)/index' : '(tabs)/(records)/history/index');
    });
  }
}

test('確認が閉じられた知らせ（Android の onDismiss）は「続ける」。次のリンクでまた聞く', async () => {
  await editing();
  await type('書きかけ');
  const first = shared.intent.redirectSystemPath({ path: '/x/history', initial: false });
  await app.act(() => device.alerts.at(-1).options?.onDismiss?.());
  equal(await Promise.race([first, new Promise((resolve) => setTimeout(resolve, 100, '終わらない'))]), null);
  equal(field().value, '書きかけ');
  await open('x/translate');
  equal(alerts(), 2);
  await answer('destructive');
  equal(app.focused(), '(tabs)/translation');
});

test('確認を出せなかった（例外）後も、次は聞く', async () => {
  await editing();
  await type('書きかけ');
  const alert = rn.Alert.alert;
  rn.Alert.alert = () => {
    throw new Error('no alert');
  };
  try {
    equal(await shared.intent.redirectSystemPath({ path: '/x/history', initial: false }), null);
  } finally {
    rn.Alert.alert = alert;
  }
  await open('x/translate');
  equal(alerts(), 1);
});

/* ── B・C：保存・削除の後に画面が残っても、印が下りる ── */

const flagged = () => shared.unsaved.useUnsavedChangesStore.getState().hasDirtyScreen?.() ?? shared.unsaved.useUnsavedChangesStore.getState().hasUnsavedChanges;
/** 保存・削除の後：リンクは聞かない */
async function linkPasses() {
  const count = alerts();
  await open('x/translate');
  equal(alerts(), count, '聞かない');
  equal(app.focused(), '(tabs)/translation');
}
const launch = async (path) => {
  world.noBack = true;
  await start(routesWithEditors(), { url: SCHEME + path });
  equal(field().value, 'memo1');
};

test('保存の途中に通知の画面が載る：保存の後は聞かない', async () => {
  await editing();
  await type('書きかけ');
  const held = gate();
  world.memoHold = held.promise;
  await tap('itemEdit.save.action');
  await app.router('push', '/proplus/reminders');
  await app.act(() => held.release());
  equal(flagged(), false);
  await linkPasses();
});

test('保存の途中に通知の画面が載る：戻って直し、戻るを押すと聞く', async () => {
  await editing();
  await type('書きかけ');
  const editor = frontKey();
  const held = gate();
  world.memoHold = held.promise;
  await tap('itemEdit.save.action');
  await app.router('push', '/proplus/reminders');
  await app.act(() => held.release());
  if (app.focused() === 'proplus/reminders') await app.router('back');
  equal(frontKey(), editor, '編集画面が残る道');
  await type('また書く');
  const count = alerts();
  await app.router('back');
  equal(alerts(), count + 1);
  equal(frontKey(), editor);
  await answer('cancel');
});

test('保存の途中に下タブで「破棄」：保存の後は聞かない', async () => {
  await editing();
  await type('書きかけ');
  const held = gate();
  world.memoHold = held.promise;
  await tap('itemEdit.save.action');
  await app.press('tabs.converter');
  await answer('destructive');
  await app.act(() => held.release());
  equal(flagged(), false);
  await linkPasses();
});

for (const path of ['proplus/item-edit?id=1', 'trip-record-edit?id=1']) {
  test(`戻る先が無い ${path} で保存：聞かない。その後でまた直すと聞き、戻るでも聞く`, async () => {
    await launch(path);
    const editor = frontKey();
    await type('書きかけ');
    await tap('itemEdit.save.action');
    equal(records.getState().rows[0].memo, '書きかけ');
    equal(flagged(), false);
    const count = alerts();
    await open('x/trip/reminders');
    equal(alerts(), count);
    await app.router('back');
    await type('また書く', editor);
    await open('x/translate');
    equal(alerts(), count + 1, 'また聞く');
    await answer('cancel');
    await app.router('navigate', '/history');
  });

  test(`戻る先が無い ${path} で未保存のまま削除：聞かない`, async () => {
    await launch(path);
    await type('書きかけ');
    await tap('itemEdit.deleteLink');
    await answer('destructive');
    equal(records.getState().rows.length, 1);
    equal(flagged(), false);
    await linkPasses();
  });
}

test('戻る先が無い画面で保存した後、直して戻ると聞く（素通しを持ち越さない）', async () => {
  await launch('trip-record-edit?id=1');
  await type('書きかけ');
  await tap('itemEdit.save.action');
  await type('また書く');
  await app.router('push', '/proplus/reminders');
  await app.router('back');
  const count = alerts();
  await open('x/translate');
  equal(alerts(), count + 1);
  await answer('cancel');
});

/* ── D・E：記録の追加・相談・取り込みの保存の後と「破棄」 ── */

test('記録の追加：保存できた後のフォームが残っても、聞かない', async () => {
  const held = gate();
  const state = { hold: held.promise };
  await adding(state);
  await type('書きかけ');
  const form = frontKey();
  await app.act(() => void state.save());
  await app.router('push', '/proplus/reminders');
  await app.act(() => held.release());
  ok(JSON.stringify(app.root()).includes(form) || app.stack().includes('trip-record-add'), '追加の画面が残る道');
  equal(flagged(), false);
  await linkPasses();
});

test('記録の追加：上に画面が載るリンクで「破棄」すると、入力は始めの形へ戻り、写真は片付き、次は聞かない', async () => {
  await adding();
  const form = frontKey();
  await type('書きかけ');
  await app.act(() => void world.photo.get(form)());
  await open('x/trip/reminders');
  await answer('destructive');
  equal(app.focused(), 'proplus/reminders');
  equal(field('memo', form).value, '');
  equal(world.discarded.length, 1);
  await open('x/history');
  equal(alerts(), 1);
  equal(app.focused(), '(tabs)/(records)/history/index');
});

test('useDiscardGuard の画面：上に画面が載るリンクで「破棄」すると戻り、次は聞かない', async () => {
  const ctl = {};
  await start(routesWithEditors(() => ({ 'proplus/assist': page('proplus/assist', guarded(ctl)) })));
  await app.router('push', '/proplus/assist');
  await app.act(() => ctl.set(true));
  await open('x/trip/reminders');
  await answer('destructive');
  await open('x/history');
  equal(alerts(), 1);
});

/* ── F：「戻る」の確認の間にリンクが来ても、2 枚にしない ── */

test('記録の追加の戻るの確認の間にリンク：1 枚のまま、移った先を閉じない', async () => {
  await adding();
  await type('書きかけ');
  await app.router('back');
  await open('x/translate');
  equal(alerts(), 1);
  await answer('destructive');
  equal(app.focused(), '(tabs)/translation');
});

test('useDiscardGuard の戻るの確認の間にリンク：1 枚のまま、移った先を閉じない', async () => {
  const ctl = {};
  await start(routesWithEditors(() => ({ 'proplus/assist': page('proplus/assist', guarded(ctl)) })));
  await app.router('push', '/proplus/assist');
  await app.act(() => ctl.set(true));
  await app.router('back');
  await open('x/translate');
  equal(alerts(), 1);
  equal(device.alerts[0].title, 'title');
  await answer('destructive');
  equal(app.focused(), '(tabs)/translation');
});

/* ── H：写真の写し・選択の途中に別の記録へ移ったら、採らない ── */

for (const [name, hold] of [['写しの途中', 'copyHold'], ['写真の選択を開いている間', 'pickHold']]) {
  test(`${name}に history/item-edit?id=2：2 番の下書きへ入れず、作った file は片付ける`, async () => {
    await editing();
    const held = gate();
    world[hold] = held.promise;
    await app.act(() => void world.photo.get(frontKey())());
    await open('history/item-edit?id=2');
    equal(field().value, 'memo2');
    await app.act(() => held.release());
    equal(flagged(), false, '2 番は直していない');
    equal(world.discarded.length, 1);
    await tap('itemEdit.save.action');
    deepEqual(records.getState().rows.map((r) => r.image_uri), [null, null]);
  });
}

/* ── 戻す処理は最新の値を使う・旗は最後の画面だけで決めない ── */

test('写真・カテゴリー・使った印が在る記録を直して「破棄」：全部、読み込み時点へ戻る', async () => {
  patch(1, { image_uri: 'file:///docs/photos/old.jpg', category: 'food', is_purchased: 1 });
  await editing();
  await type('書きかけ');
  await app.act(() => void world.photo.get(frontKey())());
  await open('x/translate');
  await answer('destructive');
  equal(flagged(), false);
  ok(!world.discarded.includes('file:///docs/photos/old.jpg'));
});

test('下の編集画面だけが未保存（後の画面は直していない）：下タブで聞く', async () => {
  await editing();
  const under = frontKey();
  await type('下の書きかけ');
  await app.router('push', '/calendar/item-edit?id=2');
  await app.press('tabs.converter');
  equal(alerts(), 1);
  await answer('destructive');
  equal(field('memo', under).value, 'memo1');
});

test('確認が答えなしに消え、未保存が無くなった後のリンク：その次に直した時のリンクは、また聞く', async () => {
  await editing();
  await type('書きかけ');
  await open('x/translate');
  await type('memo1');
  await open('history/item-edit?id=2');
  await type('また書く');
  await open('x/translate');
  equal(alerts(), 2);
});

/** 欄は保存の途中も打てる。打ち足した分は書かれていないので、画面が残るなら聞く */
async function typedWhileSaving() {
  await editing();
  await type('書きかけ');
  const editor = frontKey();
  const held = gate();
  world.memoHold = held.promise;
  await tap('itemEdit.save.action');
  await type('打ち足し');
  await app.router('push', '/proplus/reminders');
  await app.act(() => held.release());
  equal(records.getState().rows[0].memo, '書きかけ');
  return editor;
}

test('保存の途中に打ち足して画面が残る：次のリンクは聞く', async () => {
  const editor = await typedWhileSaving();
  const count = alerts();
  await open('x/translate');
  equal(alerts(), count + 1);
  await answer('cancel');
  equal(field('memo', editor).value, '打ち足し');
});

test('保存の途中に打ち足して画面が残る：戻って戻るを押すと聞く', async () => {
  const editor = await typedWhileSaving();
  if (app.focused() === 'proplus/reminders') await app.router('back');
  equal(frontKey(), editor);
  const count = alerts();
  await app.router('back');
  equal(alerts(), count + 1);
  equal(frontKey(), editor);
  await answer('cancel');
});

test('写しの途中に下タブで「破棄」：写し終わった写真は、下書きに入らない', async () => {
  await editing();
  const editor = frontKey();
  await type('書きかけ');
  const held = gate();
  world.copyHold = held.promise;
  await app.act(() => void world.photo.get(editor)());
  await app.press('tabs.converter');
  await answer('destructive');
  await app.act(() => held.release());
  equal(flagged(), false);
});

/* ── 保存の描き直しが飲まれた後（戻るの確認と、下書きの作り直し） ── */

/** 保存の途中に画面から離れ、保存が終わって編集画面が前に戻った所。`[開いた手順の名前, 離れ方]` */
const AWAY = [
  ['通知の画面が載る', () => app.router('push', '/proplus/reminders')],
  ['下タブで「破棄」', async () => {
    await app.press('tabs.converter');
    await answer('destructive');
  }],
];
async function savedAway(leaveScreen) {
  await editing();
  await type('書きかけ');
  const editor = frontKey();
  const held = gate();
  world.memoHold = held.promise;
  await tap('itemEdit.save.action');
  await leaveScreen();
  await app.act(() => held.release());
  // 下タブで離れた道は、記録のタブへ戻ると編集画面が前に来る
  if (frontKey() !== editor) await app.press('tabs.records');
  return editor;
}
for (const [name, leaveScreen] of AWAY) {
  test(`保存の途中に${name}：保存の後、編集画面の戻るは聞かない`, async () => {
    const editor = await savedAway(leaveScreen);
    equal(frontKey(), editor, '編集画面が残る道');
    equal(world.gesture.get(editor), true, 'スワイプバックも戻る');
    const count = alerts();
    await app.router('back');
    equal(alerts(), count);
    ok(frontKey() !== editor);
  });

  test(`保存の途中に${name}：保存の後、よそで直した値が欄に出て、保存しても DB は戻らない`, async () => {
    const editor = await savedAway(leaveScreen);
    equal(frontKey(), editor, '編集画面が残る道');
    await app.router('push', '/proplus/schedule');
    await app.act(() => patch(1, { memo: 'よそで直した' }));
    await app.router('back');
    equal(frontKey(), editor);
    equal(field().value, 'よそで直した');
    await tap('itemEdit.save.action');
    equal(records.getState().rows[0].memo, 'よそで直した');
  });
}

test('保存の途中に打ち足した分は、よそを回って戻っても残る', async () => {
  const editor = await typedWhileSaving();
  equal(frontKey(), editor);
  await app.router('push', '/proplus/schedule');
  await app.router('back');
  equal(field().value, '打ち足し');
});

test('写しの途中に削除（戻る先が無い）：リンクは聞かず、写しの file も片付く', async () => {
  await launch('proplus/item-edit?id=1');
  const held = gate();
  world.copyHold = held.promise;
  await app.act(() => void world.photo.get(frontKey())());
  await tap('itemEdit.deleteLink');
  await answer('destructive');
  await app.act(() => held.release());
  equal(world.discarded.length, 1);
  equal(flagged(), false);
  await linkPasses();
});

test('削除の途中のリンクは捨てる。削除が終われば通る', async () => {
  await editing();
  const held = gate();
  world.removeHold = held.promise;
  await tap('itemEdit.deleteLink');
  // 削除は止めたままなので、押した結果は待たない
  await app.act(() => void device.alerts.at(-1).buttons.find((b) => b.style === 'destructive').onPress());
  const before = shape();
  await open('history/item-edit?id=2');
  deepEqual(shape(), before);
  await app.act(() => held.release());
  equal(records.getState().rows.length, 1);
  await open('x/translate');
  equal(app.focused(), '(tabs)/translation');
});

test('削除が失敗した後のリンクは、捨てない', async () => {
  await editing();
  world.removeFails = true;
  await tap('itemEdit.deleteLink');
  await answer('destructive');
  await open('x/translate');
  equal(app.focused(), '(tabs)/translation');
});

/** 保存の途中に下タブで「破棄」して離れ、保存が失敗する所まで。`returned`＝失敗の前に編集画面へ戻る */
async function failedAfterTabDiscard(returned) {
  await editing();
  await type('書きかけ');
  const editor = frontKey();
  const held = gate();
  world.memoHold = held.promise;
  world.memoFails = true;
  await tap('itemEdit.save.action');
  await app.press('tabs.converter');
  await answer('destructive');
  if (returned) await app.press('tabs.records');
  await app.act(() => held.release());
  equal(field('memo', editor).value, '書きかけ');
  return editor;
}
/** 編集画面に居る所から、下タブを押すと聞く（「続ける」で残り、書きかけはそのまま） */
async function tabAsks(editor) {
  const count = alerts();
  await app.press('tabs.camera');
  equal(alerts(), count + 1);
  equal(device.alerts.at(-1).title, 'itemEdit.alert.discard.title');
  await answer('cancel');
  equal(frontKey(), editor);
  equal(field('memo', editor).value, '書きかけ');
}

test('保存の途中に下タブで「破棄」し、離れたまま保存が失敗：下タブで聞かずに編集画面へ戻れて、そこから下タブを押すと聞く', async () => {
  const editor = await failedAfterTabDiscard(false);
  const count = alerts();
  await app.press('tabs.camera');
  await app.press('tabs.records');
  equal(alerts(), count, '離れている間の下タブは聞かない');
  equal(frontKey(), editor);
  equal(field('memo', editor).value, '書きかけ');
  await tabAsks(editor);
});

test('保存の途中に下タブで「破棄」し、離れたまま保存が失敗：リンクは離れている間も聞く', async () => {
  const editor = await failedAfterTabDiscard(false);
  const count = alerts();
  await open('x/translate');
  equal(alerts(), count + 1);
  await answer('cancel');
  equal(field('memo', editor).value, '書きかけ');
});

test('保存の途中に下タブで「破棄」し、失敗の前に編集画面へ戻る：下タブも戻るも聞く', async () => {
  const editor = await failedAfterTabDiscard(true);
  equal(frontKey(), editor);
  await tabAsks(editor);
  const count = alerts();
  await app.router('back');
  equal(alerts(), count + 1);
  await answer('cancel');
});

test('保存の途中に下タブで「破棄」して戻る（保存はまだ途中）：数え直さず、下タブは聞かない', async () => {
  await editing();
  await type('書きかけ');
  const held = gate();
  world.memoHold = held.promise;
  await tap('itemEdit.save.action');
  await app.press('tabs.converter');
  await answer('destructive');
  await app.press('tabs.records');
  const count = alerts();
  await app.press('tabs.camera');
  equal(alerts(), count);
  // 後片付け：戻る先の無い `router.back` を避けるため、失敗させて終える
  world.memoFails = true;
  await app.act(() => held.release());
});
