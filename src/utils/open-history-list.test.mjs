/**
 * 旅行の一覧の「履歴を見る」（`components/navigation/open-history-list.ts`）を、**本物の expo-router** で確かめる。
 * 下タブの入れ子の試験の土台は `records-tab-nested.test.mjs` と同じ。あちらが 2 分に収まるように、この道だけ分けた。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, test } from 'node:test';

import { device, expoRouter, load, mounted, React, startApp } from '../../tools/test-helpers/expo-router-app.mjs';
import { currentRoutes, fiveTabRoutes, navigations, page, proPlusGate, reactNavigation, shared } from '../../tools/test-helpers/expo-router-routes.mjs';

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
const front = (face, screen = 'index') => `(tabs)/(records)/${face}/${screen}`;
const answer = (style) => app.act(() => device.alerts.at(-1).buttons.find((b) => b.style === style).onPress());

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

test('旅行の一覧の「履歴を見る」は履歴の一覧', async () => {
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

test('旅行一覧の「履歴を見る」：履歴の詳細を開いたまま旅行タブへ移ってから一覧を開いても、記録の履歴の一覧が前に出る', async () => {
  await start(withTripList(currentRoutes()));
  const key = app.tabs()[0].key;
  await app.press('tabs.records');
  await app.router('push', '/history/item-detail');
  await app.press('tabs.trip');
  await app.router('push', '/trip-list');
  await app.act(viewHistory);
  deepEqual(app.stack(), ['(tabs)']);
  expect(front('history'), key);
  deepEqual(stackOf('history'), ['index']);
});

/**
 * `url` で起動して、`pre` で下タブへ出る道。下タブが出た所で下の画面は外れる（下タブは必ずいちばん下）。
 * 下タブが出た時に保存の途中の画面が在ると外さないので、下に画面が残る並びはその形で組む（`holding`）
 */
const BELOW_TABS = [
  ['ウィジェット（予定）で起動 → 旅行の無い案内 → 一覧 → 履歴を見る', 'x/trip/schedule', 'full', [() => app.router('push', '/trip-list'), () => app.act(viewHistory)]],
  ['外のリンクのプランで起動 → 購入 → カメラへ', 'x/plans', 'full', [() => app.router('push', '/purchase-confirm'), () => app.router('replace', '/purchase-complete'), () => app.act(() => openTab('/'))]],
  ['ウィジェット（予定）で起動 → プラン → 旅行へ', 'x/trip/schedule', 'full', [() => app.router('push', '/pro'), () => app.act(() => openTab('/trip'))]],
  ...['settings', 'trip-create', 'trip-records?tripId=1', 'pro'].map((url) => [
    `直接リンク /${url}（門が閉）→ 一覧 → 履歴を見る`, url, 'hidden', [() => app.router('push', '/trip-list'), () => app.act(viewHistory)],
  ]),
];

test('旅行一覧の「履歴を見る」：下タブの下に別の画面が在っても、下タブを消さず履歴の一覧へ移る（書きかけの確認は 1 回）', async () => {
  for (const [[label, url, access, pre], holding] of BELOW_TABS.flatMap((c) => [[c, false], [c, true]])) {
    for (const style of [null, 'cancel', 'destructive']) {
      // 上に閉じる画面が 2 枚（設定 → 一覧）の時も、1 組だけ見る
      const over = style === null && url === 'x/plans' ? ['/settings'] : [];
      const where = `${label} 書きかけ=${style} 上=${over} 下が保存の途中=${holding}`;
      proPlusGate.access = access;
      const routes = withTripList(currentRoutes());
      if (style) routes['(tabs)/(records)/history/item-edit'] = draftPage(front('history', 'item-edit'));
      await start(routes, { url: `travelratecameraapp://${url}` });
      const saving = {};
      const { setScreen } = shared.unsaved.useUnsavedChangesStore.getState();
      if (holding) setScreen(saving, { dirty: false, holding: () => true });
      for (const step of pre) await step();
      setScreen(saving, null);
      const below = app.stack();
      if (holding) ok(below.indexOf('(tabs)') > 0 && below.at(-1) === '(tabs)', `下タブの下に画面が在る形になっていない：${where}（${below}）`);
      else deepEqual(below, ['(tabs)'], `下タブの下の画面が外れていない：${where}`);
      const key = app.tabs()[0].key;
      await app.press('tabs.records');
      await app.router('push', '/history/item-detail');
      if (style) await app.router('push', '/history/item-edit');
      else await app.press('tabs.trip');
      for (const href of [...over, '/trip-list']) await app.router('push', href);
      await app.act(viewHistory);
      equal(app.tabs().length, 1, `(tabs)：${where}（${app.stack()}）`);
      equal(app.tabs()[0].key, key, where);
      deepEqual(app.stack(), below, `下タブより下はそのまま・一覧は閉じる：${where}`);
      equal(device.alerts.length, style ? 1 : 0, `確認の回数：${where}`);
      if (style) await answer(style);
      equal(device.alerts.length, style ? 1 : 0, `確認は 1 回：${where}`);
      deepEqual(app.stack(), below, where);
      equal(app.focused(), front('history', style === 'cancel' ? 'item-edit' : 'index'), where);
      equal(stackOf('history').filter((n) => n === 'index').length, 1, `履歴の一覧は 1 枚：${where}`);
      if (style !== 'cancel') deepEqual(stackOf('history'), ['index'], where);
      await app.close();
      app = undefined;
    }
  }
  proPlusGate.access = 'full';
});
