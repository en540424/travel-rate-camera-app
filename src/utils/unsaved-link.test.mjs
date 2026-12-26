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
  world = { memoHold: null, memoFails: false, discardHold: null, discarded: [], fields: new Map(), buttons: new Map(), photo: new Map() };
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
const PhotoChangeSheet = ({ onPickLibrary }) => {
  world.photo.set(useRouteKey(), onPickLibrary);
  return null;
};
const t = (key) => key;
let copies = 0;
const commonStubs = () => ({
  'expo-file-system/legacy': { documentDirectory: 'file:///docs/', makeDirectoryAsync: async () => {}, copyAsync: async () => {} },
  'expo-image-picker': { launchImageLibraryAsync: async () => ({ canceled: false, assets: [{ uri: `file:///cache/${++copies}.jpg` }] }) },
  '@/lib/camera-denied-alert': { showCameraDeniedAlert: nothing },
  '@/components/domain': { CategorySelector: nothing },
  '@/components/domain/PhotoChangeSheet': { PhotoChangeSheet },
  '@/components/fit-photo': { FitPhoto: nothing },
  '@/components/photo-modal': { PhotoModal: nothing },
  '@/components/themed-text': { ThemedText: Host },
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
  '@/theme/tokens': { color: {}, radius: {}, shadow: { card: {}, cta: {} } },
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
      'expo-router': expoRouter,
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
          removeEntry: async () => {},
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
  await closing?.close();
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
      '@/components/ui': { PrimaryButton: ({ onPress }) => ((state.save = onPress), null) },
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
              await state.hold;
              return { kind: 'saved' };
            },
          };
        },
      },
      '@/i18n/weekday-keys': weekdayKeys,
      '@/utils/trip-period-core': periodCore,
      '@/utils/trip-record-add-core': addCore,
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

test('記録の追加：上に画面が載るリンクで「破棄」しても下書きは残るので、次のリンクでもまた聞く', async () => {
  await adding();
  await type('書きかけ');
  await open('x/trip/reminders');
  await answer('destructive');
  equal(app.focused(), 'proplus/reminders');
  await open('x/history');
  equal(alerts(), 2);
});

test('記録の追加：保存の途中は聞かずに通し（今の決まり）、保存が終わっても戻るを重ねない', async () => {
  const held = gate();
  const state = { hold: held.promise };
  await adding(state);
  await type('書きかけ');
  await app.act(() => void state.save());
  await open('x/translate');
  equal(alerts(), 0);
  equal(app.focused(), '(tabs)/translation');
  await app.act(() => held.release());
  equal(app.focused(), '(tabs)/translation');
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
    screenHook({ 'expo-router': expoRouter, 'expo-router/react-navigation': reactNavigation, 'react-native': rn, '@/i18n': { useT: () => t } }),
  );
  return function Guarded() {
    const [active, setActive] = React.useState(false);
    ctl.set = setActive;
    guard.useDiscardGuard(active, { title: 'title', body: 'body' });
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
