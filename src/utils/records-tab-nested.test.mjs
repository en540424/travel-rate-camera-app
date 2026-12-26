/**
 * UX-02 U1：下タブ 5 つの入れ子（root の Stack →（tabs）→（records）→ Stack）の道を、**本物の expo-router** で確かめる（N1〜N12）。
 * 土台は `tools/test-helpers/expo-router-app.mjs`（偽物は端末の口と native の画面の入れ物だけ）。下タブは本物の `BottomTabBar` のボタンを押す。
 * N1〜N11 は計画の形（`fiveTabRoutes`）。N12 は今の `src/app` の形と計画の形の両方で、**今の動きを記録する**。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, test } from 'node:test';

import { device, expoRouter, h, Host, load, mounted, React, require, screen, startApp, store } from '../../tools/test-helpers/expo-router-app.mjs';
import { currentRoutes, fiveTabRoutes, navigations, page, proPlusGate, reactNavigation, received, scrollReset, shared } from '../../tools/test-helpers/expo-router-routes.mjs';

const { TabActions } = reactNavigation;
/** 本物の移り方の部品（`components/navigation/open-tab.ts`） */
const { openTab } = load('components/navigation/open-tab.ts', { 'expo-router': expoRouter });
const source = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

let app;
const start = async (routes = fiveTabRoutes(), options) => (app = await startApp(routes, options));
afterEach(async () => {
  const closing = app;
  app = undefined;
  await closing?.close();
});

/** どの組でも見る 3 つ：`(tabs)` の数・前の画面・始めの `(tabs)` が作り直されていない事（`key`） */
function expect(front, key, label = front) {
  equal(app.tabs().length, 1, `(tabs) は 1 枚：${label}（${app.stack().join(' > ')}）`);
  if (key) equal(app.tabs()[0].key, key, `(tabs) を作り直さない：${label}`);
  equal(app.focused(), front, label);
  ok((mounted.get('(tabs)/index') ?? 0) <= 1, `カメラは 1 つまで：${label}`);
}
const RECORDS = '(tabs)/(records)';
const front = (face, screen = 'index') => `${RECORDS}/${face}/${screen}`;
/** 面の区切りを押す（計画の U5 の 4：`jumpTo`）。今の面の画面の navigation から送る */
const jump = (from, to) => app.act(() => navigations.get(`${RECORDS}/${from}/index`).dispatch(TabActions.jumpTo(to)));

test('N1：記録を初めて押すと履歴の一覧', async () => {
  await start();
  const key = app.tabs()[0].key;
  await app.press('tabs.records');
  expect(front('history'), key);
});

test('N2：`/history` へ移る → 面をカレンダーに → カメラ → 「記録」はカレンダーに戻る（前の `screen: history` は、もう一度効かない）', async () => {
  await start();
  const key = app.tabs()[0].key;
  await app.router('navigate', '/history');
  expect(front('history'), key);
  await jump('history', 'calendar');
  await app.press('tabs.camera');
  expect('(tabs)/index', key);
  equal(app.route('(tabs)', '(records)').params.screen, 'history', '前の引数は route に残っている（それでも効かない事を見る組）');
  await app.press('tabs.records');
  expect(front('calendar'), key);
});

test('N3：カレンダーの詳細を開く → カメラ → 「記録」は詳細のまま', async () => {
  await start();
  const key = app.tabs()[0].key;
  await app.press('tabs.records');
  await jump('history', 'calendar');
  await app.router('push', '/calendar/item-detail');
  await app.press('tabs.camera');
  await app.press('tabs.records');
  expect(front('calendar', 'item-detail'), key);
});

test('N4：履歴の詳細を開いたまま面を替えて戻すと、詳細が残る', async () => {
  await start();
  const key = app.tabs()[0].key;
  await app.press('tabs.records');
  await app.router('push', '/history/item-detail');
  await app.act(() => navigations.get(front('history', 'item-detail')).dispatch(TabActions.jumpTo('calendar')));
  expect(front('calendar'), key);
  await jump('calendar', 'history');
  expect(front('history', 'item-detail'), key);
});

test('N5：カレンダーの面の「戻る」は履歴へ行かない（`backBehavior: none`）。下タブの既定どおりカメラへ', async () => {
  await start();
  const key = app.tabs()[0].key;
  await app.press('tabs.records');
  await jump('history', 'calendar');
  await app.router('back');
  expect('(tabs)/index', key);
});

test('N6：設定（root）の上で `dismissTo(/trip)` は、設定を閉じて旅行タブ', async () => {
  await start();
  const key = app.tabs()[0].key;
  await app.press('tabs.converter');
  await app.router('navigate', '/settings');
  await app.router('navigate', '/settings');
  deepEqual(app.stack(), ['(tabs)', 'settings'], '歯車を 2 回でも設定は 1 枚');
  await app.router('dismissTo', '/trip');
  deepEqual(app.stack(), ['(tabs)']);
  expect('(tabs)/trip', key);
});

test('N7：`/proplus` は旅行タブへ転送。`/proplus/schedule` から `/proplus` へ置き換えても同じで、`proplus` は残らない', async () => {
  await start();
  const key = app.tabs()[0].key;
  await app.router('navigate', '/settings');
  await app.router('push', '/proplus');
  deepEqual(app.stack(), ['(tabs)']);
  expect('(tabs)/trip', key);

  await app.press('tabs.camera');
  await app.router('push', '/proplus/schedule');
  deepEqual(app.stack(), ['(tabs)', 'proplus']);
  await app.router('replace', '/proplus');
  deepEqual(app.stack(), ['(tabs)']);
  expect('(tabs)/trip', key);
});

test('N8：閉じた状態から `/proplus` だけで開く → `(tabs)` が 1 枚で旅行タブ', async () => {
  await start(fiveTabRoutes(), { url: 'travelratecameraapp:///proplus' });
  deepEqual(app.stack(), ['(tabs)']);
  expect('(tabs)/trip');
});

test('N9：旅行の一覧の「履歴を見る」は履歴の一覧', async () => {
  ok(source('app/trip-list.tsx').includes('onPress={() => openHistoryList(container)}'), 'trip-list の呼び方が変わった');
  for (const below of [[], ['/settings']]) {
    await start(withTripList(fiveTabRoutes()));
    const key = app.tabs()[0].key;
    for (const href of [...below, '/trip-list']) await app.router('push', href);
    await app.act(viewHistory);
    deepEqual(app.stack(), ['(tabs)']);
    expect(front('history'), key);
    await app.close();
    app = undefined;
  }
});

test('N10：旅行の完全削除の RESET（本物の `trip-delete.tsx`）は「タブ → 旅行一覧」', async () => {
  let settle;
  let pressRow;
  const rn = require('react-native');
  const { useTripDelete } = load('components/trip-delete.tsx', {
    'expo-router': expoRouter,
    'react-native': { ...rn, Platform: { OS: 'ios' }, View: Host, Pressable: ({ onPress }) => ((pressRow = onPress), h('btn', null, 'ROW')), ActivityIndicator: Host, StyleSheet: { create: (o) => o, absoluteFill: {} }, Alert: rn.Alert, BackHandler: rn.BackHandler, Keyboard: rn.Keyboard, AccessibilityInfo: rn.AccessibilityInfo },
    '@/components/themed-text': { ThemedText: Host },
    '@/hooks/use-hard-delete-db': { useHardDeleteDb: () => ({}) },
    '@/hooks/use-proplus': { useProPlusEntryVisible: () => false },
    '@/hooks/use-purchases': { useIsPro: () => true },
    '@/i18n': { useT: () => (key) => key },
    '@/lib/hard-delete/trip-delete': { readTripRecordCount: async () => 0, tripDeleteFor: () => ({ deleteTrip: () => new Promise((resolve) => (settle = resolve)) }) },
    '@/lib/hard-delete/trip-delete-screen-core': load('lib/hard-delete/trip-delete-screen-core.ts'),
    '@/lib/trip-csv-export': {},
    '@/stores/deleted-trips-store': load('stores/deleted-trips-store.ts'),
    '@/stores/proplus-store': { useProPlusStore: { getState: () => ({ loadStatus: { status: 'empty' }, data: {} }) } },
    '@/theme/tokens': { color: {}, spacing: {}, typography: { bodyLg: {} } },
  });
  const Edit = () => {
    const del = useTripDelete({ reload: async () => {} });
    return h('v', null, del.row({ id: 7, name: 'A', archived_at: null }), del.overlay);
  };
  await start(fiveTabRoutes({ 'trip-edit': page('trip-edit', Edit) }));
  await app.press('tabs.records');
  await app.router('push', '/trip-list');
  await app.router('push', '/trip-edit');
  const keys = () => app.root().routes.filter((r) => r.name === '(tabs)' || r.name === 'trip-list').map((r) => r.key);
  const before = keys();
  const button = (text) => device.alerts.at(-1).buttons.find((b) => b.text === text);
  await app.act(() => pressRow());
  await app.act(() => button('hardDelete.next').onPress());
  await app.act(() => button('hardDelete.trip.confirm').onPress());
  await app.act(() => settle({ kind: 'done', droppedPhotos: 0, left: [] }));
  deepEqual(app.stack(), ['(tabs)', 'trip-list']);
  deepEqual(keys(), before, 'タブと一覧は作り直さない');
  equal(app.focused(app.tabs()[0].state), '(records)/history/index', '下のタブの中も変わらない');
});

test('N11：起動中に外の道（`/x/calendar`・`/calendar`）が届くと、カレンダーの面', async () => {
  const cases = [
    ['下タブの中（カメラ）', []],
    ['面は履歴の詳細', ['/history', '/history/item-detail']],
    ['root の画面が上に在る', ['/settings']],
    ['Pro+ の画面が 2 枚上に在る', ['/proplus/schedule', '/proplus/lists']],
  ];
  for (const link of ['travelratecameraapp://x/calendar', 'travelratecameraapp:///calendar']) {
    for (const [label, before] of cases) {
      await start();
      const key = app.tabs()[0].key;
      for (const href of before) await app.router('push', href);
      await app.open(link);
      deepEqual(app.stack(), ['(tabs)'], `${link}・${label}`);
      expect(front('calendar'), key, `${link}・${label}`);
      await app.close();
      app = undefined;
    }
  }
});

/**
 * N12：「root の画面から下タブの中へ」の呼び方。`asIs` は製品のとおり（`code` がそのまま在る事を確かめてから送る。買い物リストと AI 翻訳は本物の `openTab`。
 * U9a の前は `navigate`・`push` で `(tabs)` が 2 枚になった）。
 * `open` は、その画面を開くまで。`depth` は `proplus` の Stack の枚数
 */
const handoff = { pathname: '/', params: { memo: 'm' } };
const openPro = (screen) => async (depth) => {
  await app.press('tabs.converter');
  if (depth === 2) await app.router('push', '/proplus/schedule');
  await app.router('push', `/proplus/${screen}`);
};
const picked = { pathname: '/translation', params: { picked: 'th', field: 'source', other: 'ja' } };
const N12 = [
  {
    label: '買い物リストの「記録として保存」',
    code: ['app/proplus/lists.tsx', 'openTab(internalHref(h));'],
    core: ['lib/proplus/lists-screen-core.ts', "export const RECORD_SAVE_PATHNAME = '/' as const;"],
    depths: [1, 2],
    open: openPro('lists'),
    href: handoff,
    asIs: () => app.act(() => openTab(handoff)),
    result: '(tabs)/index',
    /** `[(tabs) の数（製品のとおり・dismissTo・dismissAll+navigate）]` を depth ごとに */
    counts: { 1: [1, 1, 1], 2: [1, 1, 2] },
  },
  {
    label: 'AI 翻訳の「翻訳を開く」',
    code: ['app/proplus/ai-translate.tsx', "openTab('/translation')"],
    depths: [1, 2],
    open: openPro('ai-translate'),
    href: '/translation',
    asIs: () => app.act(() => openTab('/translation')),
    result: '(tabs)/translation',
    counts: { 1: [1, 1, 1], 2: [1, 1, 2] },
  },
  {
    label: '翻訳の言語の選択（本物の画面の行を押す）',
    code: ['app/translation-language-select.tsx', "router.dismissTo({ pathname: '/translation', params: { picked: code, field, other } });"],
    depths: [1],
    open: async () => {
      await app.press('tabs.translation');
      await app.router('push', { pathname: '/translation-language-select', params: { field: 'source', current: 'en', other: 'ja' } });
    },
    href: picked,
    asIs: () => app.act(() => device.pressables.find((p) => p.accessibilityState?.selected === false && typeof p.style === 'function').onPress()),
    result: '(tabs)/translation',
    counts: { 1: [1, 1, 1] },
    params: picked.params,
  },
];
const WAYS = [
  ['製品のとおり', (entry) => entry.asIs()],
  ['dismissTo', (entry) => app.router('dismissTo', entry.href)],
  ['dismissAll + navigate', (entry) => app.act(() => (expoRouter.router.dismissAll(), expoRouter.router.navigate(entry.href)))],
];

for (const [tree, routes] of [['今の形', currentRoutes], ['計画の形', fiveTabRoutes]]) {
  for (const entry of N12) {
    test(`N12（${tree}）：${entry.label}の \`(tabs)\` の数を記録する`, async () => {
      for (const [path, text] of [entry.code, ...(entry.core ? [entry.core] : [])]) ok(source(path).includes(text), `${path} の呼び方が変わった`);
      for (const depth of entry.depths) {
        for (const [i, [way, run]] of WAYS.entries()) {
          const label = `${way}・proplus ${depth} 枚`;
          await start(routes());
          await entry.open(depth);
          const key = app.tabs()[0].key;
          received.translation = null;
          await run(entry);
          equal(app.tabs().length, entry.counts[depth][i], `${label}：${app.stack().join(' > ')}`);
          equal(app.tabs()[0].key, key, `${label}：始めの (tabs) は下に残る`);
          equal(app.focused(), entry.result, label);
          if (entry.params) {
            deepEqual(received.translation, entry.params, `${label}：引数が翻訳の画面へ届く`);
            // 2 枚の時は翻訳の画面も 2 つ（入力中の文は下の古い画面に残る）
            equal(mounted.get('(tabs)/translation'), entry.counts[depth][i], `${label}：翻訳の画面の数`);
          }
          await app.close();
          app = undefined;
        }
      }
    });
  }
}

// ─── UX-02 U9a：`openTab`（買い物リストの「記録として保存」・AI 翻訳の「翻訳を開く」）───

const TARGETS = [
  ['買い物リストの「記録として保存」', 'lists', handoff, '(tabs)/index'],
  ['AI 翻訳の「翻訳を開く」', 'ai-translate', '/translation', '(tabs)/translation'],
];

test('U9a：AI 翻訳の「翻訳を開く」は 2 か所とも `openTab`（`router` で下タブの翻訳へ行く所は無い）', () => {
  const screen = source('app/proplus/ai-translate.tsx');
  equal(screen.split("openTab('/translation')").length - 1, 2);
  equal(/router\.\w+\(\s*'\/translation'/.test(screen), false);
});

test('U9a：どの下タブから開いても、proplus が 1 枚でも 2 枚でも、`(tabs)` は 1 枚のまま', async () => {
  for (const [label, screen, href, result] of TARGETS) {
    for (const from of ['tabs.camera', 'tabs.translation', 'tabs.records', 'tabs.trip']) {
      for (const before of [[], ['/proplus/schedule']]) {
        await start(currentRoutes());
        const key = app.tabs()[0].key;
        await app.press(from);
        for (const h2 of [...before, `/proplus/${screen}`]) await app.router('push', h2);
        await app.act(() => openTab(href));
        deepEqual(app.stack(), ['(tabs)'], `${label}・${from}・${before.length + 1} 枚`);
        expect(result, key, `${label}・${from}`);
        await app.close();
        app = undefined;
      }
    }
  }
});

test('U9a：閉じた状態から Pro+ の画面だけで開いて（下に `(tabs)` が無い）押しても、`(tabs)` は 1 枚', async () => {
  for (const [label, screen, href, result] of TARGETS) {
    await start(currentRoutes(), { url: `travelratecameraapp:///proplus/${screen}` });
    deepEqual(app.stack(), ['proplus'], label);
    await app.act(() => openTab(href));
    deepEqual(app.stack(), ['(tabs)'], label);
    expect(result, undefined, label);
    await app.close();
    app = undefined;
  }
});

test('U9a：記録タブに残した編集の画面は、`openTab` で閉じない（未保存の旗もそのまま）。面の前の引数も効き直さない', async () => {
  for (const [label, screen, href, result] of TARGETS) {
    await start(currentRoutes());
    const key = app.tabs()[0].key;
    await app.router('navigate', '/history');
    await jump('history', 'calendar');
    await app.router('push', '/calendar/item-detail');
    await app.router('push', '/calendar/item-edit');
    const records = () => JSON.stringify(app.route('(tabs)', '(records)').state.routes.map((r) => [r.key, r.state?.routes.map((x) => x.key)]));
    const before = records();
    await app.press('tabs.trip');
    shared.unsaved.useUnsavedChangesStore.getState().setHasUnsavedChanges(true);
    await app.router('push', `/proplus/${screen}`);
    await app.act(() => openTab(href));
    expect(result, key, label);
    equal(records(), before, `${label}：記録タブの中は同じ`);
    equal(shared.unsaved.useUnsavedChangesStore.getState().hasUnsavedChanges, true, label);
    equal(device.alerts.length, 0, label);
    shared.unsaved.useUnsavedChangesStore.getState().setHasUnsavedChanges(false);
    await app.press('tabs.records');
    expect(front('calendar', 'item-edit'), key, label);
    await app.close();
    app = undefined;
  }
});

test('U9a：「記録として保存」の名前は 1 回だけ届き、換算の画面の書きかけは残る（本物の受け口）', async () => {
  const core = load('utils/record-name-handoff-core.ts', { './memo-text': load('utils/memo-text.ts') });
  const store = load('stores/record-name-handoff.ts', { '@/utils/record-name-handoff-core': core });
  for (const [from, typed] of [['tabs.camera', '昼食'], ['tabs.camera', ''], ['tabs.converter', '']]) {
    const got = [];
    let camera;
    const Camera = () => {
      const [amount, setAmount] = React.useState('');
      const [memo, setMemo] = React.useState('');
      camera = { amount, memo, setAmount, setMemo };
      expoRouter.useFocusEffect(
        React.useCallback(() => {
          const name = store.takeRecordName();
          if (name === null) return;
          got.push(name);
          setMemo((cur) => core.applyHandoffToMemo(cur, name));
        }, []),
      );
      return null;
    };
    const routes = currentRoutes();
    routes['(tabs)/index'] = page('(tabs)/index', Camera);
    await start(routes);
    const key = app.tabs()[0].key;
    await app.act(() => (camera.setAmount('1200'), camera.setMemo(typed)));
    await app.press(from);
    await app.router('push', '/proplus/lists');
    await app.act(() => {
      store.putRecordName('牛乳');
      openTab(handoff);
    });
    expect('(tabs)/index', key, from);
    deepEqual(got, ['牛乳'], from);
    deepEqual([camera.amount, camera.memo], ['1200', typed || '牛乳'], from);
    equal(mounted.get('(tabs)/index'), 1);
    await app.press('tabs.trip');
    await app.press('tabs.camera');
    deepEqual(got, ['牛乳'], `${from}：戻っても入り直さない`);
    await app.close();
    app = undefined;
  }
});

test('U9a：翻訳タブの打ちかけの文と言語の選択は、AI 翻訳へ行って「翻訳を開く」で戻っても残る', async () => {
  let tab;
  const Draft = () => {
    const [text, setText] = React.useState('');
    const [language, setLanguage] = React.useState('en');
    tab = { text, language, setText, setLanguage };
    return null;
  };
  const routes = currentRoutes();
  routes['(tabs)/translation'] = page('(tabs)/translation', Draft);
  await start(routes);
  const key = app.tabs()[0].key;
  await app.press('tabs.translation');
  await app.act(() => (tab.setText('打ちかけ'), tab.setLanguage('th')));
  await app.router('navigate', '/proplus/ai-translate');
  await app.router('navigate', '/proplus/ai-translate');
  deepEqual(app.stack(), ['(tabs)', 'proplus']);
  equal(app.route('proplus').state.routes.length, 1, '2 回押しても AI 翻訳は 1 枚');
  await app.act(() => openTab('/translation'));
  expect('(tabs)/translation', key);
  deepEqual([tab.text, tab.language], ['打ちかけ', 'th']);
  equal(mounted.get('(tabs)/translation'), 1);
});

/** 本物の名前の置き場（`record-name-handoff`） */
const nameStore = () =>
  load('stores/record-name-handoff.ts', {
    '@/utils/record-name-handoff-core': load('utils/record-name-handoff-core.ts', { './memo-text': load('utils/memo-text.ts') }),
  });

/**
 * 相談の答えの画面の代わりに、本物の `useDiscardGuard` を持つ画面を `proplus/assist` に置いて起こす。
 * 確認と名前の置き場は本物。`asked` を渡すと、確認の代わりに「破棄」の関数を残す（番号の守りが無い形で、hook の守りだけを見る）
 */
async function guardedAssist({ asked } = {}) {
  const routes = currentRoutes();
  const names = nameStore();
  const { useDiscardGuard } = load('hooks/use-discard-guard.ts', {
    'expo-router': expoRouter,
    'expo-router/react-navigation': reactNavigation,
    '@/hooks/use-unsaved-screen': { useUnsavedScreen: () => {} },
    '@/i18n': { useT: () => (key) => key },
    '@/lib/discard-confirm': asked ? { confirmDiscard: (_, run) => asked.push(run) } : shared.confirm,
    '@/stores/record-name-handoff': names,
  });
  const Draft = () => {
    useDiscardGuard(true, { title: 'a', body: 'b' });
    return null;
  };
  routes['proplus/assist'] = page('proplus/assist', Draft);
  await start(routes);
  return names;
}
const answer = (style) => app.act(() => device.alerts.at(-1).buttons.find((b) => b.style === style).onPress());
/** `proplus` の Stack の画面の名前の並び */
const proPlus = () => app.route('proplus')?.state?.routes.map((r) => r.name) ?? [];
/** 相談の答え → リストの画面 →「記録として保存」（リストの画面の `openSave` と同じ 2 手） */
async function saveFromLists(names) {
  await app.router('push', '/proplus/assist');
  await app.router('push', '/proplus/lists');
  await app.act(() => {
    names.putRecordName('m');
    openTab(handoff);
  });
}

test('U9a：下に未保存の確認を持つ画面（相談の答えの画面など）が在る時は、黙って閉じない。「破棄」で保存の画面へ移り、名前は 1 回だけ届く', async () => {
  const names = await guardedAssist();
  await saveFromLists(names);
  equal(device.alerts.length, 1, '確認を出す');
  deepEqual(app.stack(), ['(tabs)', 'proplus'], '確認の前は何も閉じない');
  equal(app.focused(), 'proplus/lists');
  await answer('destructive');
  deepEqual([app.stack(), app.focused()], [['(tabs)'], '(tabs)/index']);
  equal(mounted.get('proplus/assist') ?? 0, 0, '相談の答えの画面は外れる');
  equal(device.alerts.length, 1, '確認は 1 回だけ');
  equal(names.takeRecordName(), 'm');
  equal(names.takeRecordName(), null);
});

test('U9a：「続ける」（と、答えずに閉じた）なら買い物の画面のまま。渡した名前は残さない（後でカメラへ行っても、押していない名前が入らない）', async () => {
  for (const close of [() => answer('cancel'), () => app.act(() => device.alerts.at(-1).options.onDismiss())]) {
    const names = await guardedAssist();
    await saveFromLists(names);
    await close();
    deepEqual([proPlus(), app.focused()], [['assist', 'lists'], 'proplus/lists']);
    equal(names.takeRecordName(), null);
    await app.close();
  }
  app = undefined;
});

test('U9a：確認が答えなしに消えた後、もう一度「記録として保存」→「破棄」：名前が入る。そこで「続ける」なら残らない', async () => {
  for (const [style, after, name] of [['destructive', ['(tabs)'], 'm'], ['cancel', ['(tabs)', 'proplus'], null]]) {
    const names = await guardedAssist();
    await saveFromLists(names);
    await app.act(() => {
      names.putRecordName('m');
      openTab(handoff);
    });
    equal(device.alerts.length, 2, '前の確認は答えないまま、新しい確認');
    await answer(style);
    deepEqual(app.stack(), after);
    equal(names.takeRecordName(), name);
    await app.close();
  }
  app = undefined;
});

test('戻る時の確認：戻る・`router.replace`・スワイプの形の `POP` は、「破棄」で 1 画面だけ', async () => {
  const swipe = () => {
    const stack = app.route('proplus').state;
    return app.act(() => navigations.get('proplus/assist').dispatch({ type: 'POP', payload: { count: 1 }, source: stack.routes.at(-1).key, target: stack.key }));
  };
  for (const [leave, after] of [
    [() => app.router('back'), ['trip-hub', 'lists']],
    [() => app.router('replace', '/proplus/schedule'), ['trip-hub', 'lists', 'schedule']],
    [swipe, ['trip-hub', 'lists']],
  ]) {
    await guardedAssist();
    for (const name of ['trip-hub', 'lists', 'assist']) await app.router('push', `/proplus/${name}`);
    await leave();
    equal(device.alerts.length, 1);
    deepEqual(proPlus(), ['trip-hub', 'lists', 'assist']);
    await answer('destructive');
    deepEqual(proPlus(), after);
    await app.close();
  }
  app = undefined;
});

test('戻る時の確認：2 つ重なって両方で破棄しても、2 画面戻らない', async () => {
  const asked = [];
  await guardedAssist({ asked });
  for (const name of ['trip-hub', 'lists', 'assist']) await app.router('push', `/proplus/${name}`);
  await app.router('back');
  await app.router('back');
  equal(asked.length, 2);
  await app.act(() => asked[0]());
  await app.act(() => asked[1]());
  deepEqual(proPlus(), ['trip-hub', 'lists']);
});

test('戻る時の確認：聞いている間に別の画面が上に載ったら、古い「戻る」は流さない（載った画面を閉じない）', async () => {
  await guardedAssist();
  await app.router('push', '/proplus/assist');
  await app.router('back');
  await app.router('push', '/proplus/lists');
  await answer('destructive');
  deepEqual([proPlus(), app.focused()], [['assist', 'lists'], 'proplus/lists']);
});

test('戻る時の確認：画面が `proplus` の Stack ごと外れた後の古い「破棄」は、何も閉じない', async () => {
  const asked = [];
  await guardedAssist({ asked });
  await app.router('push', '/proplus/assist');
  await app.router('push', '/proplus/lists');
  await app.act(() => openTab(handoff));
  await app.router('back');
  await app.router('back');
  equal(asked.length, 2, '[0] は下タブへの移り（前面でない時）、[1] は戻る');
  await app.act(() => asked[0]());
  deepEqual(app.stack(), ['(tabs)']);
  await app.router('push', '/settings');
  await app.act(() => asked[0]());
  await app.act(() => asked[1]());
  deepEqual([app.stack(), app.focused()], [['(tabs)', 'settings'], 'settings']);
});

// ─── UX-02 U2・U5：今の製品の形（`currentRoutes`。`(tabs)` と `(records)` の `_layout` は本物） ───

test('U2：動かした道は、前と同じ画面に当たる（URL は変わらず、ファイルは `(records)` の下）', async () => {
  await start(currentRoutes());
  for (const [href, screen] of [
    ['/history', 'history/index'],
    ['/history/item-detail', 'history/item-detail'],
    ['/history/item-edit', 'history/item-edit'],
    ['/calendar', 'calendar/index'],
    ['/calendar/item-detail', 'calendar/item-detail'],
    ['/calendar/item-edit', 'calendar/item-edit'],
    ['/analytics', 'analytics'],
  ]) {
    await app.router('navigate', href);
    equal(app.focused(), `(tabs)/(records)/${screen}`, href);
  }
});

test('U7a：下タブは 5 つ（カメラ・翻訳・換算・記録・旅行）。読み上げは「名前, tab, n of 5」', async () => {
  await start(currentRoutes());
  deepEqual(
    device.pressables.map((p) => p['aria-label']).filter((l) => l?.includes(', tab,')),
    ['camera', 'translation', 'converter', 'records', 'trip'].map((name, i) => `tabs.${name}, tab, ${i + 1} of 5`),
  );
});

test('U5：「記録」を開いた後も、下タブは 1 本で 5 つ（中の Tabs は下のバーを描かない）', async () => {
  await start(currentRoutes());
  await app.press('tabs.records');
  for (const face of ['calendar', 'analytics']) await app.act(() => navigations.get(app.focused()).dispatch(TabActions.jumpTo(face)));
  equal(device.pressables.filter((p) => p['aria-label']?.includes(', tab,')).length, 5);
});

/** 面ごとの先頭戻しを数える */
function countResets() {
  const reset = [];
  const unregister = ['history', 'calendar', 'analytics'].map((name) => scrollReset.registerTabScrollReset(name, () => reset.push(name)));
  return { reset, off: () => unregister.forEach((off) => off()) };
}

for (const face of ['history', 'calendar']) {
  test(`U5（本物の下タブ）：${face} の詳細は、別のタブから戻っても閉じない。もう一度押すと一覧、さらに押すと先頭`, async () => {
    await start(currentRoutes());
    const key = app.tabs()[0].key;
    await app.press('tabs.records');
    if (face !== 'history') await jump('history', face);
    await app.router('push', `/${face}/item-detail`);
    const counted = countResets();
    for (const away of ['tabs.camera', 'tabs.converter']) {
      await app.press(away);
      await app.press('tabs.records');
      expect(front(face, 'item-detail'), key);
    }
    deepEqual(counted.reset, [face, face], '戻った時は、その面の先頭戻しを呼ぶだけ');
    counted.reset.length = 0;
    await app.press('tabs.records');
    expect(front(face), key);
    deepEqual(counted.reset, [face]);
    await app.press('tabs.records');
    expect(front(face), key);
    deepEqual(counted.reset, [face, face], '一覧でもう一度押すと先頭');
    counted.off();
  });
}

test('U5（本物の下タブ）：分析の面でもう一度押しても、ほかの面の詳細は閉じない', async () => {
  await start(currentRoutes());
  await app.press('tabs.records');
  await app.router('push', '/history/item-detail');
  await app.act(() => navigations.get(front('history', 'item-detail')).dispatch(TabActions.jumpTo('analytics')));
  const counted = countResets();
  await app.press('tabs.records');
  equal(app.focused(), '(tabs)/(records)/analytics');
  deepEqual(counted.reset, ['analytics']);
  counted.off();
  await app.act(() => navigations.get(front('history', 'item-detail')).dispatch(TabActions.jumpTo('history')));
  equal(app.focused(), front('history', 'item-detail'));
});

test('U5（本物の下タブ）：未保存の確認。「続ける」は動かず、「破棄」は記録へ戻って編集の画面のまま（詳細も一覧も閉じない）', async () => {
  const routes = currentRoutes();
  const { useUnsavedChangesStore } = shared.unsaved;
  routes['(tabs)/_layout'] = load('app/(tabs)/_layout.tsx', {
    'expo-router': expoRouter,
    'expo-router/react-navigation': reactNavigation,
    'expo-symbols': { SymbolView: () => null },
    'react-native': require('react-native'),
    '@/i18n': { useT: () => (key) => key },
    '@/constants/designTokens': load('constants/designTokens.ts', { 'react-native': require('react-native') }),
    '@/theme/tokens': load('theme/tokens.ts'),
    '@/stores/unsaved-changes-store': shared.unsaved,
    '@/lib/discard-confirm': shared.confirm,
    '@/utils/records-tab-core': load('utils/records-tab-core.ts'),
    '@/utils/tab-scroll-reset': scrollReset,
  });
  await start(routes);
  const button = (style) => device.alerts.at(-1).buttons.find((b) => b.style === style);
  for (const face of ['history', 'calendar']) {
    await app.press('tabs.records');
    if (face === 'calendar') await jump('history', 'calendar');
    await app.router('push', `/${face}/item-detail`);
    await app.router('push', `/${face}/item-edit`);
    for (const tabName of ['tabs.camera', 'tabs.records']) {
      let discarded = 0;
      useUnsavedChangesStore.getState().setDiscardHandler(() => (discarded += 1));
      useUnsavedChangesStore.getState().setHasUnsavedChanges(true);
      const before = app.focused();
      await app.press(tabName);
      equal(app.focused(), before, '確認の前は動かない');
      await app.act(() => button('cancel').onPress?.());
      equal(app.focused(), before);
      equal(discarded, 0);
      await app.press(tabName);
      await app.act(() => button('destructive').onPress());
      equal(discarded, 1);
      equal(useUnsavedChangesStore.getState().hasUnsavedChanges, false);
      equal(app.focused(), tabName === 'tabs.camera' ? '(tabs)/index' : front(face, 'item-edit'), `${face}・${tabName}`);
      await app.press('tabs.records');
      if (tabName === 'tabs.camera') equal(app.focused(), front(face, 'item-edit'), '戻ると編集の画面のまま');
    }
    await app.router('navigate', `/${face}`);
  }
});

// ─── UX-02 U5 の直し：直接のリンクで記録の詳細・編集を開いても、「記録」の中で行き止まりにしない ───

/** `face` の Stack の画面（`名前#記録の番号`） */
const faceScreens = (face) => app.route('(tabs)', '(records)', face).state.routes.map((r) => (r.params?.id ? `${r.name}#${r.params.id}` : r.name));
/** いま前に在る画面から面を替える */
const jumpFromHere = (to) => app.act(() => navigations.get(app.focused()).dispatch(TabActions.jumpTo(to)));

/** 始め方。`link` を開くまで */
const STARTS = [
  ['アプリを閉じた状態', async (face, url) => void (await start(currentRoutes(), { url }))],
  ['カメラが前', async (face, url) => {
    await start(currentRoutes());
    await app.open(url);
  }],
  ['記録の別の面（分析）が前', async (face, url) => {
    await start(currentRoutes());
    await app.press('tabs.records');
    await jumpFromHere('analytics');
    await app.open(url);
  }],
  ['記録の別の面（分析）が前・行き先の面は未訪問', async (face, url) => {
    await start(currentRoutes(), { url: 'travelratecameraapp:///analytics' });
    equal(app.focused(), '(tabs)/(records)/analytics');
    const target = app.tabs()[0].state.routes.find((r) => r.name === '(records)').state.routes.find((r) => r.name === face);
    equal(target?.state, undefined, '行き先の面の Stack はまだ無い（在ると、この組は anchor を試さない）');
    await app.open(url);
  }],
  ['同じ面で別の記録の詳細が前', async (face, url) => {
    await start(currentRoutes());
    await app.router('navigate', `/${face}`);
    await app.router('push', `/${face}/item-detail?id=2`);
    await app.open(url);
  }],
];

for (const [label, open] of STARTS) {
  for (const face of ['history', 'calendar']) {
    for (const screenName of ['item-detail', 'item-edit']) {
      const url = `travelratecameraapp:///${face}/${screenName}?id=1`;
      /** 「同じ面で別の詳細」の上に編集を開く時だけ、もとの詳細（2 番）が下に残る */
      const under = label === '同じ面で別の記録の詳細が前' && screenName === 'item-edit' ? ['item-detail#2'] : [];
      const opened = async () => {
        await open(face, url);
        equal(app.focused(), front(face, screenName), 'リンクの画面');
        deepEqual(faceScreens(face), ['index', ...under, `${screenName}#1`], '下に一覧が在り、詳細は 2 枚重ならない');
        equal(app.tabs().length, 1);
      };

      test(`直接のリンク（${label}・${face}/${screenName}）：戻るで一覧（か、もとの画面）へ戻る`, async () => {
        await opened();
        for (const beneath of [...under].reverse()) {
          await app.router('back');
          equal(app.focused(), front(face, beneath.split('#')[0]));
        }
        await app.router('back');
        equal(app.focused(), front(face));
      });

      test(`直接のリンク（${label}・${face}/${screenName}）：「記録」で一覧へ戻り、3 つの面へ行ける`, async () => {
        await opened();
        await app.press('tabs.records');
        equal(app.focused(), front(face));
        deepEqual(faceScreens(face), ['index']);
        for (const to of ['history', 'calendar', 'analytics']) {
          await jumpFromHere(to);
          equal(app.focused(), to === 'analytics' ? '(tabs)/(records)/analytics' : front(to), to);
        }
      });
    }
  }
}

// ─── UX-02 U7a：設定は下タブの外の画面（今の製品の形） ───

/** 本物の `app/settings.tsx`（上の帯は root の `_layout` が出す。中身の部品は空に） */
function realSettings() {
  const none = () => null;
  const stubs = {
    'expo-router': expoRouter,
    'expo-router/react-navigation': reactNavigation,
    'react-native': { ...require('react-native'), ScrollView: Host, View: Host },
    '@/components/themed-text': { ThemedText: Host },
    '@/components/ui': { SettingRow: none, SettingSection: Host },
    '@/components/domain/AiConsentsRow': { AiConsentsRow: none, useAiConsentsRowVisible: () => false },
    '@/components/domain/CurrentPlanCard': { CurrentPlanCard: none },
    '@/components/domain/DevPlanSection': { DevPlanSection: none },
    '@/components/domain/LanguagePreviewSection': { LanguagePreviewSection: none },
    '@/config/feature-flags': { PRO_PLUS_QA: false, SHOW_PRO: true },
    '@/components/proplus/plan-compare': { useFeatureStatusLabel: () => none },
    '@/hooks/use-proplus': { useProPlusAccess: () => 'hidden', useProPlusDataDelete: () => ({ visible: false }), useProPlusFeatures: () => ({ features: [], hasVoice: false }) },
    '@/hooks/use-history': { useHistory: () => ({ totalCount: 0 }) },
    '@/hooks/use-trips': { useTrips: () => ({ hasAnyTripData: false }) },
    '@/lib/currency-picker-core': { requestCurrencyPick: () => none },
    '@/lib/home-currency-default-load': { loadDefaultHome: async () => ({ home: 'JPY' }) },
    '@/lib/home-currency-default': { saveHomeCurrency: async () => true },
    '@/lib/home-currency-default-core': { defaultHomeAfterSave: none },
    '@/stores/settings-store': { useSettingsStore: () => ({ selectedCurrency: 'USD' }) },
    '@/theme/tokens': load('theme/tokens.ts'),
    '@/i18n': { useT: () => (key) => key },
    '@/utils/budget-core': load('utils/budget-core.ts'),
  };
  return page('settings', load('app/settings.tsx', stubs).default);
}
/** 前に在る画面の、評価された後の上の帯の指定（expo-router の本物の値） */
const header = () => store.navigationRef.current.getCurrentOptions();
const headerBack = () => header().headerLeft;
/** 独自の戻るを押す（`headerLeft` が返す本物の `HeaderBackButton` の `onPress`） */
async function pressHeaderBack() {
  const button = headerBack()({});
  equal(button.type, reactNavigation.HeaderBackButton);
  equal(button.props.accessibilityLabel, 'common.back');
  await app.act(() => button.props.onPress());
}
const withSettings = () => {
  const routes = currentRoutes();
  routes.settings = realSettings();
  return routes;
};

test('U7a：歯車を 2 回でも設定は 1 枚。設定から別の画面 → 戻る → 戻るで、元の下タブ', async () => {
  await start(currentRoutes());
  const key = app.tabs()[0].key;
  await app.press('tabs.records');
  await jump('history', 'calendar');
  await app.router('navigate', '/settings');
  await app.router('navigate', '/settings');
  deepEqual(app.stack(), ['(tabs)', 'settings']);
  await app.router('push', '/help');
  await app.router('back');
  await app.router('back');
  deepEqual(app.stack(), ['(tabs)']);
  expect(front('calendar'), key);
});

test('U7a：`/settings` だけで起動すると戻るボタンが出て、`/trip` へ（`(tabs)` は 1 枚）。上に画面を載せて戻っても残る', async () => {
  await start(withSettings(), { url: 'travelratecameraapp:///settings' });
  deepEqual(app.stack(), ['settings']);
  ok(headerBack(), '戻るボタン');
  await app.router('push', '/help');
  await app.router('back');
  await pressHeaderBack();
  deepEqual(app.stack(), ['(tabs)']);
  expect('(tabs)/trip');
});

test('U7a：起動中の `/settings` のリンク（カメラ・換算・記録・旅行から）は、独自の戻るを足さない。戻ると元のタブで、`(tabs)` は 1 枚', async () => {
  for (const [tab, at] of [['tabs.camera', '(tabs)/index'], ['tabs.converter', '(tabs)/converter'], ['tabs.records', front('history')], ['tabs.trip', '(tabs)/trip']]) {
    await start(withSettings());
    const key = app.tabs()[0].key;
    await app.press(tab);
    await app.open('travelratecameraapp:///settings');
    deepEqual(app.stack(), ['(tabs)', 'settings'], tab);
    equal(headerBack(), undefined, tab);
    await app.router('back');
    deepEqual(app.stack(), ['(tabs)'], tab);
    expect(at, key, tab);
    await app.close();
    app = undefined;
  }
});

test('U7a：歯車（下タブの上）から開いた設定は、上の帯つきの普通の画面で、独自の戻るボタンを足さない', async () => {
  await start(withSettings());
  await app.router('navigate', '/settings');
  await app.router('push', '/help');
  await app.router('back');
  equal(headerBack(), undefined);
  equal(header().headerShown, true);
  equal(header().title, 'settings.title');
  equal(header().presentation, undefined, 'modal にしない');
});

test('U7a：`/pro` だけで起動 → 購入の完了の「設定へ」は `pro > settings`。独自の戻るで下タブ（`(tabs)` は 1 枚）へ出られる', async () => {
  await start(withSettings(), { url: 'travelratecameraapp:///pro' });
  deepEqual(app.stack(), ['pro']);
  for (const href of ['/purchase-confirm', '/purchase-complete']) await app.router('push', href);
  await app.act(() => (expoRouter.router.dismissAll(), expoRouter.router.navigate('/settings')));
  deepEqual(app.stack(), ['pro', 'settings']);
  await pressHeaderBack();
  deepEqual(app.stack(), ['pro', '(tabs)']);
  expect('(tabs)/trip');
});

test('U7a：購入の完了の「設定へ」（`dismissAll` → `navigate(/settings)`）は、`(tabs)` の上に設定が 1 枚。戻ると下タブ', async () => {
  ok(source('app/purchase-complete.tsx').includes("router.dismissAll(); router.navigate('/settings');"), 'purchase-complete の呼び方が変わった');
  await start(withSettings());
  const key = app.tabs()[0].key;
  for (const href of ['/settings', '/pro', '/purchase-confirm', '/purchase-complete']) await app.router('push', href);
  await app.act(() => (expoRouter.router.dismissAll(), expoRouter.router.navigate('/settings')));
  deepEqual(app.stack(), ['(tabs)', 'settings']);
  equal(headerBack(), undefined);
  await app.router('back');
  expect('(tabs)/index', key);
});

test('U7a：未保存の編集がある時に下の「旅行」を押すと、確認を出して移らない', async () => {
  await start(currentRoutes());
  const { useUnsavedChangesStore } = shared.unsaved;
  await app.press('tabs.records');
  await app.router('push', '/history/item-detail');
  await app.router('push', '/history/item-edit');
  useUnsavedChangesStore.getState().setHasUnsavedChanges(true);
  await app.press('tabs.trip');
  equal(device.alerts.length, 1);
  equal(app.focused(), front('history', 'item-edit'));
  useUnsavedChangesStore.getState().setHasUnsavedChanges(false);
});

test('U7a：下タブの中に未保存の編集がある時に、設定へ行って戻っても、編集の画面と未保存の旗が残る', async () => {
  await start(currentRoutes());
  const { useUnsavedChangesStore } = shared.unsaved;
  await app.press('tabs.records');
  await app.router('push', '/history/item-detail');
  await app.router('push', '/history/item-edit');
  useUnsavedChangesStore.getState().setHasUnsavedChanges(true);
  await app.router('navigate', '/settings');
  await app.router('back');
  equal(app.focused(), front('history', 'item-edit'));
  equal(useUnsavedChangesStore.getState().hasUnsavedChanges, true);
  equal(device.alerts.length, 0);
  useUnsavedChangesStore.getState().setHasUnsavedChanges(false);
});

test('U7a：ほかの面に未保存の編集を残して、旅行タブから設定へ行って戻っても、書きかけが残る', async () => {
  await start(currentRoutes());
  const { useUnsavedChangesStore } = shared.unsaved;
  await app.press('tabs.records');
  await app.router('push', '/history/item-detail');
  await app.router('push', '/history/item-edit');
  await app.press('tabs.trip');
  useUnsavedChangesStore.getState().setHasUnsavedChanges(true);
  await app.router('navigate', '/settings');
  await app.router('back');
  equal(app.focused(), '(tabs)/trip');
  equal(useUnsavedChangesStore.getState().hasUnsavedChanges, true);
  useUnsavedChangesStore.getState().setHasUnsavedChanges(false);
  await app.press('tabs.records');
  equal(app.focused(), front('history', 'item-edit'));
});

test('U7a：設定は開くたびに作り直す（件数は開き直すと読み直される）。起動中の直接のリンクは下タブの上に 1 枚で、戻ると元の画面', async () => {
  await start(currentRoutes());
  await app.press('tabs.trip');
  const settingsRoute = () => app.root().routes.find((r) => r.name === 'settings');
  await app.router('navigate', '/settings');
  equal(mounted.get('settings'), 1);
  const first = settingsRoute().key;
  await app.router('back');
  equal(mounted.get('settings'), 0, '閉じた設定は残さない');
  await app.open('travelratecameraapp:///settings');
  deepEqual(app.stack(), ['(tabs)', 'settings']);
  equal(mounted.get('settings'), 1);
  ok(settingsRoute().key !== first, '前の画面を使い回さない');
  await app.router('back');
  equal(app.focused(), '(tabs)/trip');
});

// ─── UX-02 U10：プランの画面を 1 つに（本物の `pro.tsx`・`proplus/plans.tsx`）───

/** 本物の 2 画面を入れた道。`buttons` は描いたボタンの押す物（名前 → onPress）。購入は成功を返す */
function planRoutes() {
  const routes = withSettings();
  const buttons = new Map();
  function Button({ title, onPress }) {
    React.useEffect(() => void buttons.set(title, onPress));
    return h('b', null, title);
  }
  const t = (key) => key;
  const theme = load('theme/tokens.ts');
  const rn = require('react-native');
  const empty = () => null;
  const openTabModule = load('components/navigation/open-tab.ts', { 'expo-router': expoRouter });
  const common = {
    'expo-router': expoRouter,
    'react-native': rn,
    '@/components/themed-text': { ThemedText: Host },
    '@/components/ui': { GhostButton: Button, PrimaryButton: Button, SecondaryButton: Button, ErrorMessage: empty },
    '@/components/domain/DevPlanSection': { DevPlanNotice: empty },
    '@/config/external-links': { EXTERNAL_LINKS: {} },
    '@/config/feature-flags': { SHOW_PRO: true, SHOW_PRO_PLUS: true, DEV_PRO_PLUS_PREVIEW: false, PRO_PLUS_QA: false },
    '@/config/limits': { FREE_LIMITS: { saves: 10, trips: 1 } },
    '@/i18n': { useT: () => t },
    '@/theme/tokens': theme,
  };
  const pkg = { product: { priceString: '¥1' } };
  const purchases = {
    usePurchases: () => ({ isPro: false, isPurchasing: false, isRestoring: false, purchase: async () => ({ status: 'success' }) }),
    usePlanTier: () => 'free',
    useProPlanDetails: () => ({}),
    useProPlusOffering: () => ({ isConfigured: true, isInitialized: true, state: 'loaded', monthly: pkg, annual: pkg }),
  };
  const proPlus = {
    useProPlusEntryVisible: () => true,
    useProPlusFeatures: () => ({ features: [], comparison: [], hasAi: false }),
    useProPlusSimulated: () => false,
    useRightsState: () => 'settled',
    useRetryRights: () => ({ busy: false, retry() {} }),
  };
  const plans = load('app/proplus/plans.tsx', {
    ...common,
    '@/components/navigation/open-tab': openTabModule,
    '@/components/proplus/plan-compare': { PlanComparisonTable: empty, ProPlusFeatureList: empty },
    '@/hooks/use-proplus': proPlus,
    '@/hooks/use-purchases': purchases,
    '@/lib/plan-change-core': load('lib/plan-change-core.ts'),
    '@/lib/plan-tier': { getPlanTier: () => 'free' },
    '@/lib/proplus/proplus-purchase-core': { ...load('lib/proplus/proplus-purchase-core.ts'), describePurchaseResult: () => ({ tone: 'complete', title: 'done', body: 'done' }) },
    '@/utils/history-date-core': {},
  });
  const { internalHref } = load('lib/proplus/screen-flow-core.ts');
  const { ProPlusBackButton } = load('components/proplus/proplus-back-button.tsx', {
    ...common,
    'expo-router/react-navigation': reactNavigation,
    '@/lib/proplus/proplus-nav-core': load('lib/proplus/proplus-nav-core.ts'),
    '@/lib/proplus/screen-flow-core': { internalHref },
  });
  const pro = load('app/pro.tsx', {
    ...common,
    '@/components/proplus/proplus-back-button': { ProPlusBackButton },
    '@/hooks/use-proplus': proPlus,
    '@/hooks/use-purchases': purchases,
    '@/lib/proplus/proplus-purchase-core': load('lib/proplus/proplus-purchase-core.ts'),
    '@/utils/history-date-core': {},
    './proplus/plans': plans,
  });
  routes.pro = screen('pro', pro.default);
  routes['proplus/plans'] = screen('proplus/plans', plans.default);
  return { routes, buttons };
}
const press = (buttons, title) => app.act(() => buttons.get(title)());
/** 独自の戻る（`ProPlusBackButton`）を押す */
async function pressPlansBack() {
  const element = headerBack()({});
  const inner = element.type(element.props);
  equal(inner.type, reactNavigation.HeaderBackButton);
  await app.act(() => inner.props.onPress());
}
/** 購入して、結果の「Pro+の機能を使う」を押す */
async function buyAndUse(buttons) {
  await press(buttons, 'purchaseConfirm.buy.annual');
  await press(buttons, 'proplusPlans.result.useFeatures');
}

test('U10：`/pro` と `/proplus/plans` は、同じ題で、下タブの上では標準の戻る', async () => {
  const { routes } = planRoutes();
  await start(routes);
  for (const href of ['/pro', '/proplus/plans']) {
    await app.router('push', href);
    equal(header().title, 'nav.plans', href);
    if (href === '/pro') equal(headerBack(), undefined, href);
    await app.router('back');
    deepEqual(app.stack(), ['(tabs)'], href);
  }
});

test('U10：閉じた状態から `/x/plans`・`/pro`・`/proplus/plans` で開いても行き止まりでない。戻ると旅行タブで `(tabs)` は 1 枚', async () => {
  for (const [link, name] of [['travelratecameraapp://x/plans', 'pro'], ['travelratecameraapp:///pro', 'pro'], ['travelratecameraapp:///proplus/plans', 'proplus']]) {
    const { routes } = planRoutes();
    await start(routes, { url: link });
    deepEqual(app.stack(), [name], link);
    ok(headerBack(), `戻るボタン：${link}`);
    // 上に画面を載せて戻っても残る
    await app.router('push', '/purchase-confirm');
    await app.router('back');
    if (name === 'pro') await pressPlansBack();
    else {
      // `proplus` の Stack の独自の戻るは、この土台では空の代役（本物の戻り先は `proPlusExitFallback('plans')`）
      await app.close();
      app = undefined;
      continue;
    }
    deepEqual(app.stack(), ['(tabs)'], link);
    expect('(tabs)/trip');
    await app.close();
    app = undefined;
  }
});

test('U10：起動中の `/x/plans` は、今の画面の上にプランの画面。戻ると元のタブ', async () => {
  const { routes } = planRoutes();
  await start(routes);
  const key = app.tabs()[0].key;
  await app.press('tabs.converter');
  await app.open('travelratecameraapp://x/plans');
  deepEqual(app.stack(), ['(tabs)', 'pro']);
  equal(headerBack(), undefined);
  await app.router('back');
  expect('(tabs)/converter', key);
});

test('U10：「Pro+の機能を使う」は旅行タブ。`(tabs)` は 1 枚で、戻ってもプランの画面に戻らない', async () => {
  for (const below of [['/settings', '/pro'], ['/pro'], ['/trip-create', '/pro'], ['/trip-list', '/trip-edit', '/pro'], ['/proplus/schedule', '/pro'], ['/proplus/plans']]) {
    const { routes, buttons } = planRoutes();
    await start(routes);
    const key = app.tabs()[0].key;
    for (const href of below) await app.router('push', href);
    await buyAndUse(buttons);
    deepEqual(app.stack(), ['(tabs)'], below.join(' '));
    expect('(tabs)/trip', key, below.join(' '));
    await app.close();
    app = undefined;
  }
  // 下に `(tabs)` が無い（閉じた状態からリンクで開いた）
  const { routes, buttons } = planRoutes();
  await start(routes, { url: 'travelratecameraapp://x/plans' });
  await buyAndUse(buttons);
  deepEqual(app.stack(), ['(tabs)']);
  expect('(tabs)/trip');
});

test('U10：下に未保存の確認を持つ画面が在る時の「Pro+の機能を使う」は、確認を出す。「続ける」なら何も閉じず、「破棄」で旅行タブ', async () => {
  for (const [style, after] of [['cancel', ['(tabs)', 'proplus', 'pro']], ['destructive', ['(tabs)']]]) {
    const { routes, buttons } = planRoutes();
    const { useDiscardGuard } = load('hooks/use-discard-guard.ts', {
      'expo-router': expoRouter,
      'expo-router/react-navigation': reactNavigation,
      '@/hooks/use-unsaved-screen': { useUnsavedScreen: () => {} },
      '@/i18n': { useT: () => (key) => key },
      '@/lib/discard-confirm': shared.confirm,
      '@/stores/record-name-handoff': nameStore(),
    });
    routes['proplus/assist'] = page('proplus/assist', () => (useDiscardGuard(true, { title: 'a', body: 'b' }), null));
    await start(routes);
    await app.router('push', '/proplus/assist');
    await app.router('push', '/pro');
    await buyAndUse(buttons);
    equal(device.alerts.length, 1, '確認を出す');
    deepEqual(app.stack(), ['(tabs)', 'proplus', 'pro'], '確認の前は何も閉じない');
    await answer(style);
    deepEqual(app.stack(), after, style);
    await app.close();
    app = undefined;
  }
});

test('U10：プランの画面の「Proの購入へ進む」→ 完了の 3 つの出口は、どれも行き止まりが無く `(tabs)` は 1 枚', async () => {
  const code = source('app/purchase-complete.tsx');
  const confirm = source('app/purchase-confirm.tsx');
  ok(confirm.includes("router.replace('/purchase-complete');"), 'purchase-confirm の呼び方が変わった');
  const exits = [
    ["openTab('/');", () => openTab('/')],
    ["router.dismissAll(); router.navigate('/settings');", () => (expoRouter.router.dismissAll(), expoRouter.router.navigate('/settings'))],
    ['onPress={() => router.dismissAll()}', () => expoRouter.router.dismissAll()],
  ];
  for (const url of [null, 'travelratecameraapp://x/plans']) {
    for (const [text, leave] of exits) {
      ok(code.includes(text), `purchase-complete の呼び方が変わった：${text}`);
      const { routes, buttons } = planRoutes();
      await start(routes, url ? { url } : undefined);
      if (!url) for (const href of ['/settings', '/pro']) await app.router('push', href);
      await press(buttons, 'plans.proCta');
      equal(app.focused(), 'purchase-confirm');
      await app.router('replace', '/purchase-complete');
      await app.act(leave);
      ok(app.tabs().length <= 1, `(tabs) は 1 枚まで：${text}（${app.stack().join(' > ')}）`);
      // 残った画面から下タブまで戻れる
      for (let i = 0; i < 4 && app.stack().at(-1) !== '(tabs)'; i += 1) {
        const left = headerBack();
        if (!left) await app.router('back');
        else if (app.focused() === 'settings') await pressHeaderBack();
        else await pressPlansBack();
      }
      equal(app.stack().at(-1), '(tabs)', `${url} ${text}（${app.stack().join(' > ')}）`);
      equal(app.tabs().length, 1, text);
      ok((mounted.get('(tabs)/index') ?? 0) <= 1, 'カメラは 1 つまで');
      await app.close();
      app = undefined;
    }
  }
});

// ─── UX-02 U11 の後：購入の完了の「カメラへ」（本物の `purchase-complete.tsx`）───

/** 本物の購入の完了の画面と、書きかけ（本物の `useDiscardGuard`）を入れた道。`draft` は書きかけを置く画面の名前 */
function completeRoutes(draft) {
  // `pro`・`purchase-confirm` は名前だけの画面（移り方だけを見るので、公開の門の開閉で同じ物でよい）
  const routes = withSettings();
  const buttons = new Map();
  const Button = ({ title, onPress }) => {
    React.useEffect(() => void buttons.set(title, onPress));
    return h('b', null, title);
  };
  const { default: Complete } = load('app/purchase-complete.tsx', {
    'expo-router': expoRouter,
    'react-native': require('react-native'),
    '@/components/navigation/open-tab': load('components/navigation/open-tab.ts', { 'expo-router': expoRouter }),
    '@/components/themed-text': { ThemedText: Host },
    '@/components/ui': { GhostButton: Button, PrimaryButton: Button, SecondaryButton: Button },
    '@/config/feature-flags': { SHOW_PRO: true },
    '@/i18n': { useT: () => (key) => key },
    '@/theme/tokens': load('theme/tokens.ts'),
  });
  routes['purchase-complete'] = screen('purchase-complete', Complete);
  if (draft) {
    const { useUnsavedScreen } = load('hooks/use-unsaved-screen.ts', { '@/stores/unsaved-changes-store': shared.unsaved });
    const { useDiscardGuard } = load('hooks/use-discard-guard.ts', {
      'expo-router': expoRouter,
      'expo-router/react-navigation': reactNavigation,
      '@/hooks/use-unsaved-screen': { useUnsavedScreen },
      '@/i18n': { useT: () => (key) => key },
      '@/lib/discard-confirm': shared.confirm,
      '@/stores/record-name-handoff': nameStore(),
    });
    routes[draft] = page(draft, () => (useDiscardGuard(true, { title: 'a', body: 'b' }), null));
  }
  return { routes, buttons };
}
/** プランの画面 → Pro の購入の画面 → 完了（`purchase-confirm` は置き換えで完了へ）→「カメラへ」 */
async function buyProAndGoCamera(buttons) {
  for (const href of ['/pro', '/purchase-confirm']) await app.router('push', href);
  await app.router('replace', '/purchase-complete');
  await app.act(() => buttons.get('purchaseComplete.toMain')());
}
/** 下に書きかけの在る組：門が開は相談・取り込み、公開の形（門が閉）は記録の追加 */
const DRAFTS = [['full', 'proplus/assist'], ['full', 'proplus/import'], ['hidden', 'trip-record-add']];

test('購入の完了の「カメラへ」：下に書きかけが在る時は確認が 1 回。「続ける」は書きかけが残り、「破棄」はカメラ。`(tabs)` は 1 枚', async () => {
  for (const [access, draft] of DRAFTS) {
    for (const style of ['cancel', 'destructive']) {
      proPlusGate.access = access;
      const where = `${access} ${draft} ${style}`;
      const { routes, buttons } = completeRoutes(draft);
      await start(routes);
      const key = app.tabs()[0].key;
      await app.router('push', `/${draft}`);
      await buyProAndGoCamera(buttons);
      equal(device.alerts.length, 1, where);
      equal(app.tabs().length, 1, where);
      await answer(style);
      equal(device.alerts.length, 1, `確認は 1 回：${where}`);
      equal(app.tabs().length, 1, `(tabs) は 1 枚：${where}（${app.stack().join(' > ')}）`);
      equal(app.tabs()[0].key, key, where);
      equal(mounted.get(draft), style === 'cancel' ? 1 : 0, `書きかけ：${where}`);
      if (style === 'destructive') {
        deepEqual(app.stack(), ['(tabs)'], where);
        expect('(tabs)/index', key, where);
      }
      await app.close();
      app = undefined;
    }
  }
  proPlusGate.access = 'full';
});

test('購入の完了の「カメラへ」：書きかけが無ければ、下タブのどこから来ても `(tabs)` が 1 枚でカメラ（門が開・閉）', async () => {
  for (const access of ['full', 'hidden']) {
    for (const tab of ['tabs.camera', 'tabs.translation', 'tabs.converter', 'tabs.records', 'tabs.trip']) {
      proPlusGate.access = access;
      const { routes, buttons } = completeRoutes();
      await start(routes);
      const key = app.tabs()[0].key;
      await app.press(tab);
      await buyProAndGoCamera(buttons);
      deepEqual(app.stack(), ['(tabs)'], `${access} ${tab}`);
      expect('(tabs)/index', key, `${access} ${tab}`);
      equal(device.alerts.length, 0, tab);
      await app.close();
      app = undefined;
    }
  }
  proPlusGate.access = 'full';
});

// ─── 旅行一覧の「履歴を見る」：履歴の一覧を 2 枚にしない ───

const { openHistoryList } = load('components/navigation/open-history-list.ts', {
  'expo-router': expoRouter,
  'expo-router/react-navigation': reactNavigation,
  '@/components/navigation/open-tab': { openTab },
  '@/utils/records-tab-core': load('utils/records-tab-core.ts'),
});
/** 旅行の一覧（名前だけの画面）に、画面が使うのと同じ `useNavigationContainerRef()` を持たせる */
let tripListContainer;
const withTripList = (routes) => ({ ...routes, 'trip-list': page('trip-list', () => ((tripListContainer = expoRouter.useNavigationContainerRef()), null)) });

/** `trip-list.tsx` の「履歴を見る」の押す口の中身を、そのまま実行する */
function viewHistory() {
  const code = source('app/trip-list.tsx');
  const found = [...code.matchAll(/onPress=\{\(\) => (\{[^\n]*\}|[^{\n][^\n]*)\}\r?\n[^\n]*\r?\n[^\n]*actionBtn[^\n]*\r?\n[^\n]*tripList\.viewHistory/g)];
  equal(found.length, 1, 'trip-list の「履歴を見る」の形が変わった');
  new Function('router', 'openTab', 'openHistoryList', 'container', found[0][1])(expoRouter.router, openTab, openHistoryList, tripListContainer);
}

/** 本物の `item-edit.tsx` と同じ形の守り（`useUnsavedScreen` と `beforeRemove` の確認 1 つ）を持つ、書きかけの画面 */
function draftPage(name) {
  const { useUnsavedScreen } = load('hooks/use-unsaved-screen.ts', { '@/stores/unsaved-changes-store': shared.unsaved });
  return page(name, () => {
    const navigation = expoRouter.useNavigation();
    const allow = React.useRef(false);
    useUnsavedScreen(true, { tab: true, discard: () => (allow.current = true) });
    React.useEffect(
      () =>
        navigation.addListener('beforeRemove', (e) => {
          if (allow.current) return;
          e.preventDefault();
          shared.confirm.confirmDiscard((key) => key, () => navigation.dispatch(e.data.action), { discard: () => (allow.current = true) });
        }),
      [navigation],
    );
    return null;
  });
}

/** 「記録」の中の状態を作る：履歴の面・カレンダーの面に何を開いたか、最後にどの面に居るか */
async function openRecords({ historyOpen, calendarOpen, face }) {
  const routes = withTripList(currentRoutes());
  if (historyOpen === 'draft') routes['(tabs)/(records)/history/item-edit'] = draftPage(front('history', 'item-edit'));
  if (calendarOpen === 'draft') routes['(tabs)/(records)/calendar/item-edit'] = draftPage(front('calendar', 'item-edit'));
  await start(routes);
  await app.press('tabs.records');
  const open = async (name, what) => {
    if (what === 'none') return;
    await app.router('push', `/${name}/item-detail`);
    if (what !== 'detail') await app.router('push', `/${name}/item-edit`);
  };
  await open('history', historyOpen);
  if (calendarOpen !== 'none') {
    await app.act(() => navigations.get(front('history', historyOpen === 'none' ? 'index' : historyOpen === 'detail' ? 'item-detail' : 'item-edit')).dispatch(TabActions.jumpTo('calendar')));
    await open('calendar', calendarOpen);
  }
  const now = app.focused().split('/')[2];
  if (now !== face) await app.act(() => navigations.get(app.focused()).dispatch(TabActions.jumpTo(face)));
}
const stackOf = (face) => app.route('(tabs)', '(records)').state.routes.find((r) => r.name === face)?.state?.routes.map((r) => r.name) ?? ['index'];

test('旅行一覧の「履歴を見る」：「記録」のどの面から・詳細や編集を開いたままでも、`(tabs)` は 1 枚・履歴の一覧は 1 枚・書きかけの確認は 1 回', async () => {
  for (const historyOpen of ['none', 'detail', 'edit', 'draft']) {
    for (const calendarOpen of ['none', 'detail', 'draft']) {
      for (const face of ['history', 'calendar', 'analytics']) {
        for (const style of historyOpen === 'draft' ? ['destructive', 'cancel'] : ['destructive']) {
          const where = `履歴=${historyOpen} カレンダー=${calendarOpen} 面=${face} ${style}`;
          await openRecords({ historyOpen, calendarOpen, face });
          const key = app.tabs()[0].key;
          const calendarBefore = stackOf('calendar');
          await app.router('push', '/trip-list');
          equal(device.alerts.length, 0, where);
          await app.act(viewHistory);
          equal(app.tabs().length, 1, `(tabs)：${where}（${app.stack().join(' > ')}）`);
          equal(app.tabs()[0].key, key, where);
          equal(device.alerts.length, historyOpen === 'draft' ? 1 : 0, `確認の回数：${where}`);
          if (historyOpen === 'draft') {
            await answer(style);
            equal(device.alerts.length, 1, `確認は 1 回：${where}`);
          }
          if (style === 'cancel') {
            equal(stackOf('history').filter((n) => n === 'item-edit').length, 1, `書きかけは残る：${where}`);
            equal(stackOf('history').filter((n) => n === 'index').length, 1, `${where}：${stackOf('history')}`);
          } else {
            deepEqual(app.stack(), ['(tabs)'], where);
            expect(front('history'), key, where);
            deepEqual(stackOf('history'), ['index'], `履歴の一覧は 1 枚：${where}`);
          }
          deepEqual(stackOf('calendar'), calendarBefore, `カレンダーの面は変えない：${where}`);
          await app.close();
          app = undefined;
        }
      }
    }
  }
});

test('旅行一覧の「履歴を見る」：下タブのどこから一覧を開いても、設定が下に在っても、履歴の一覧', async () => {
  for (const tab of ['tabs.camera', 'tabs.translation', 'tabs.converter', 'tabs.records', 'tabs.trip']) {
    for (const below of [[], ['/settings']]) {
      await start(withTripList(currentRoutes()));
      const key = app.tabs()[0].key;
      await app.press(tab);
      for (const href of [...below, '/trip-list']) await app.router('push', href);
      await app.act(viewHistory);
      deepEqual(app.stack(), ['(tabs)'], `${tab} ${below}`);
      expect(front('history'), key, `${tab} ${below}`);
      await app.close();
      app = undefined;
    }
  }
});
