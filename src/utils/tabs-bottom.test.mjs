/**
 * 下タブ（`(tabs)`）が並びに在るなら必ずいちばん下、を本物の expo-router で確かめる（土台は `tools/test-helpers/tabs-bottom-app.mjs`）。
 * ウィジェット・外のリンクで下タブの外の画面を直接開いた後は、下タブがその上に積まれる。下タブが現れた時に下の画面を外す。
 * 実機の動き（積み替えの見え方・リンク）は確かめていない。開いている時に届くリンクは `tabs-bottom-open-links.test.mjs`。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { afterEach, test } from 'node:test';

import { React, device, expoRouter, mounted } from '../../tools/test-helpers/expo-router-app.mjs';
import { page, shared } from '../../tools/test-helpers/expo-router-routes.mjs';
import {
  app,
  log,
  historyFilter,
  reset,
  routes,
  start,
  close,
  link,
  press,
  answer,
  openTab,
  shape,
  CAMERA,
  HISTORY,
  TRIP,
  ROOT_PATHS,
  MOVES,
  snapshot,
  sameAsBefore,
  use,
} from '../../tools/test-helpers/tabs-bottom-app.mjs';

afterEach(async () => {
  await close();
  reset();
});

test('直接開いた画面から下タブへ移る：下タブは 1 枚でいちばん下・同じ key と中身のまま・作り直さない・下の画面は外れる', async () => {
  for (const [path, above] of ROOT_PATHS.flatMap((p) => [[p, []], [p, ['/help']]])) {
    for (const [name, move, front] of MOVES) {
      const label = `${path} ${above} → ${name}`;
      await start(path);
      const below = app.stack().at(-1);
      for (const href of above) await app.router('push', href);
      await move();
      deepEqual(app.stack(), ['(tabs)'], label);
      equal(app.focused(), front, label);
      equal(mounted.get(below === 'proplus' ? 'proplus/schedule' : below) ?? 0, 0, `${label}：下の画面が残っている`);
      deepEqual([log.tabsMounts, log.tabsUnmounts, log.mounts, log.unmounts], [1, 0, [front], []], `${label}：下タブを作り直した`);
      // 積み替える前の `(tabs)` と、積み替えた後の `(tabs)` が同じ
      const stacked = log.states.filter((s) => s.routes.findIndex((r) => r.name === '(tabs)') > 0);
      const now = app.tabs()[0];
      for (const state of stacked) equal(state.routes.find((r) => r.name === '(tabs)').key, now.key, label);
      if (stacked.length > 0) {
        const then = stacked.at(-1).routes.find((r) => r.name === '(tabs)');
        if (then.state) equal(snapshot(now), snapshot(then), label);
        equal(log.resets, 1, `${label}：片付けは 1 回`);
      }
    }
  }
});

test('外れる画面の後始末（effect と focus の片付け）が走る', async () => {
  const options = {};
  await close();
  reset();
  const all = routes(options);
  all['proplus/schedule'] = page('proplus/schedule', () => {
    React.useEffect(() => () => void log.cleanups.push('effect'), []);
    expoRouter.useFocusEffect(React.useCallback(() => () => void log.cleanups.push('focus'), []));
    return null;
  });
  await use(all, { url: 'travelratecameraapp://x/trip/schedule' });
  await app.router('push', '/pro');
  await openTab('/');
  deepEqual(app.stack(), ['(tabs)']);
  deepEqual(log.cleanups.sort(), ['effect', 'focus']);
});

const EXITS = [
  ['trip-created', 'tripCreated.button.camera', ['(tabs)'], CAMERA],
  ['trip-created', 'tripCreated.button.list', ['(tabs)', 'trip-list'], 'trip-list'],
  ['trip-created', 'tripCreated.button.setRate', ['(tabs)', 'rate-setup'], 'rate-setup'],
  ['purchase-complete', 'purchaseComplete.toMain', ['(tabs)'], CAMERA],
  ['purchase-complete', 'purchaseComplete.toSettings', ['(tabs)', 'settings'], 'settings'],
  ['purchase-complete', 'common.close', ['(tabs)'], null],
];

test('ウィジェットで起動して下タブへ出た後の完了の画面の出口：下タブは閉じず、書きかけも消えない', async () => {
  for (const [screen, title, stack, front] of EXITS) {
    for (const draft of [false, true]) {
      const label = `${screen} ${title} 書きかけ=${draft}`;
      await start('/x/trip/schedule', { drafts: draft ? { '(tabs)/(records)/history/item-edit': { tab: true } } : {} });
      await app.router('push', '/pro');
      await openTab('/trip');
      if (draft) {
        await app.press('tabs.records');
        await app.router('push', '/history/item-edit');
      }
      const key = app.tabs()[0].key;
      await app.router('push', `/${screen}`);
      await press(title);
      deepEqual(app.stack(), stack, label);
      equal(app.tabs()[0].key, key, label);
      equal(device.alerts.length, 0, label);
      equal(app.focused(), front ?? (draft ? '(tabs)/(records)/history/item-edit' : TRIP), label);
      if (draft) ok(app.route('(tabs)', '(records)', 'history').state.routes.some((r) => r.name === 'item-edit'), label);
    }
  }
  for (const draft of [false, true]) {
    await start('/x/trip/schedule', { drafts: draft ? { '(tabs)/(records)/history/item-edit': { tab: true } } : {} });
    await app.router('push', '/pro');
    await openTab('/trip');
    if (draft) {
      await app.press('tabs.records');
      await app.router('push', '/history/item-edit');
    }
    const key = app.tabs()[0].key;
    await app.router('push', '/purchase-restore');
    await press('purchaseRestore.button');
    equal(device.alerts.length, 1, '復元の知らせだけ');
    await app.act(() => device.alerts.at(-1).buttons[0].onPress());
    deepEqual(shape(), [['(tabs)'], draft ? '(tabs)/(records)/history/item-edit' : TRIP], `復元 書きかけ=${draft}`);
    equal(device.alerts.length, 1, `復元 書きかけ=${draft}`);
    equal(app.tabs()[0].key, key);
    if (draft) equal(mounted.get('(tabs)/(records)/history/item-edit'), 1);
  }
});

test('下タブが 1 度も出ていない並びの完了の画面の出口：行き止まりにならない', async () => {
  const expected = {
    'tripCreated.button.camera': [['(tabs)'], CAMERA],
    'tripCreated.button.list': [['proplus', 'trip-list'], 'trip-list'],
    'purchaseComplete.toMain': [['(tabs)'], CAMERA],
    'purchaseComplete.toSettings': [['proplus', 'settings'], 'settings'],
    'common.close': [['proplus'], 'proplus/schedule'],
    'tripCreated.button.setRate': [['proplus', 'rate-setup'], 'rate-setup'],
  };
  for (const [screen, title, stack] of EXITS) {
    await start('/x/trip/schedule');
    await app.router('push', `/${screen === 'trip-created' ? 'trip-create' : 'purchase-confirm'}`);
    await app.router('replace', `/${screen}`);
    await press(title);
    deepEqual(shape(), expected[title], title);
    // 下タブが無い所に残っても、下タブへ出れば片付く
    if (stack && !app.stack().includes('(tabs)')) {
      await openTab('/');
      deepEqual(shape(), [['(tabs)'], CAMERA], title);
    }
  }
  await start('/x/trip/schedule');
  await app.router('push', '/purchase-restore');
  await press('purchaseRestore.button');
  await app.act(() => device.alerts.at(-1).buttons[0].onPress());
  deepEqual(shape(), [['proplus'], 'proplus/schedule']);
});

test('下タブへ出た後に同じウィジェットをもう一度押す・下タブの根で戻る：下タブは消えない', async () => {
  await start('/x/trip/schedule');
  await app.router('push', '/pro');
  await openTab('/');
  for (let i = 0; i < 2; i += 1) {
    await link('/x/trip/schedule');
    deepEqual(shape(), [['(tabs)', 'proplus'], 'proplus/schedule'], String(i));
  }
  await app.router('back');
  deepEqual(shape(), [['(tabs)'], CAMERA]);
  equal(expoRouter.router.canGoBack(), false);
  deepEqual([log.tabsMounts, log.tabsUnmounts], [1, 0]);
});

test('門が閉の `/pro` を直接開く：「あとで」「戻る」は旅行タブへ。戻れる時は直前の画面へ', async () => {
  for (const [isPro, title] of [[false, 'plan.later'], [true, 'common.back']]) {
    await start('/settings');
    log.isPro = isPro;
    await app.router('replace', '/pro');
    await press(title);
    deepEqual(shape(), [['(tabs)'], TRIP], title);
    await start(null);
    log.isPro = isPro;
    await app.router('push', '/settings');
    await app.router('push', '/pro');
    await press(title);
    deepEqual(shape(), [['(tabs)', 'settings'], 'settings'], title);
  }
});

test('閉じた状態からの道と「戻る」の行き先は、直す前と同じ', async () => {
  const back = () => (expoRouter.router.canGoBack() ? app.router('back') : undefined);
  // 最後は知らない道（`+not-found` は root の Stack の外）
  for (const path of [...ROOT_PATHS, '/x/history', '/x/calendar', '/x/scan', '/x/nothing', '/nothing/here']) await sameAsBefore(path, [back], path);
});

/** 開くまで中を描かない起動の門 */
function lateGate() {
  let release;
  const Gate = ({ children }) => {
    const [open, setOpen] = React.useState(false);
    release = () => setOpen(true);
    return open ? children : null;
  };
  return { Gate, open: () => app.act(() => release()) };
}

test('起動の途中（門が開く前）に届くリンクは、直す前と同じ', async () => {
  for (const path of [...ROOT_PATHS, '/x/history']) {
    const gate = lateGate();
    await sameAsBefore(null, [() => link(path), () => gate.open()], path, { gate: gate.Gate });
  }
});

test('ふつうの起動：片付けは走らず、下タブの描く回数は直す前と同じ', async () => {
  const scenario = async (before) => {
    await start(null, { before });
    const seen = [log.tabsRenders];
    await app.press('tabs.records');
    await app.act(() => historyFilter[HISTORY].setFilter('food'));
    for (const path of ['/settings', '/pro', '/trip-list']) {
      await app.router('push', path);
      seen.push(log.tabsRenders);
      await app.router('back');
      seen.push(log.tabsRenders);
    }
    await app.router('push', '/settings');
    await openTab('/trip');
    seen.push(log.tabsRenders);
    deepEqual([log.resets, log.tabsMounts, log.tabsUnmounts], [0, 1, 0]);
    equal(historyFilter[HISTORY].filter, 'food');
    return seen;
  };
  const before = await scenario(true);
  deepEqual(await scenario(false), before);
});

test('下に書きかけ・保存の途中の画面が在る時は外さない：確認を出さず、並びもその後の動きも直す前と同じ', async () => {
  for (const [name, options] of [['書きかけ', {}], ['保存の途中', { holding: true }]]) {
    for (const move of [() => openTab('/trip'), () => app.router('navigate', '/trip'), () => app.router('push', '/')]) {
      const steps = [
        move,
        () => (expoRouter.router.canGoBack() ? app.router('back') : undefined),
        () => (device.alerts.length > 0 ? answer('cancel') : undefined),
      ];
      await sameAsBefore('/proplus/import', steps, name, { drafts: { 'proplus/import': options } });
    }
  }
  // 下タブが上に積まれる形では、書きかけがそのまま残る
  await start('/proplus/import', { drafts: { 'proplus/import': {} } });
  await app.router('push', '/');
  deepEqual(app.stack(), ['proplus', '(tabs)']);
  equal(mounted.get('proplus/import'), 1);
  deepEqual([device.alerts.length, log.resets], [0, 0]);
});

test('片付けは下タブが現れた時だけ：見送った後は、保存が終わって下タブを描き直しても外さない', async () => {
  await start('/x/trip/schedule');
  const { setScreen } = shared.unsaved.useUnsavedChangesStore.getState();
  const saving = {};
  setScreen(saving, { dirty: false, holding: () => true });
  await app.router('push', '/');
  setScreen(saving, null);
  deepEqual(app.stack(), ['proplus', '(tabs)']);
  const renders = log.tabsRenders;
  await app.press('tabs.records');
  await app.act(() => historyFilter[HISTORY].setFilter('food'));
  await app.router('push', '/settings');
  await app.router('back');
  ok(log.tabsRenders >= renders);
  deepEqual([app.stack(), log.resets], [['proplus', '(tabs)'], 0]);
});

test('store に登録せず `beforeRemove` で止めるだけの画面（旅行の削除の途中の形）が下に在る時は、外れない：確認もエラーも出ない', async () => {
  const all = routes();
  await close();
  reset();
  all['trip-edit'] = page('trip-edit', () => {
    const navigation = expoRouter.useNavigation();
    React.useEffect(() => navigation.addListener('beforeRemove', (e) => (log.cleanups.push('止めた'), e.preventDefault())), [navigation]);
    return null;
  });
  await use(all, { url: 'travelratecameraapp://trip-edit?tripId=1' });
  deepEqual(app.stack(), ['trip-edit']);
  await app.router('push', '/');
  deepEqual(app.stack(), ['trip-edit', '(tabs)']);
  equal(app.focused(), CAMERA);
  deepEqual([log.cleanups, device.alerts.length, mounted.get('trip-edit')], [['止めた'], 0, 1]);
});

test('下タブの上にもう 1 枚の下タブが積まれる形（直す前から在る）は、下の下タブを外さない', async () => {
  const steps = [() => app.press('tabs.records'), () => app.router('push', '/settings'), () => app.router('navigate', '/trip')];
  await sameAsBefore(null, steps, 'navigate');
});
