/**
 * HD-10 の描く試験：本物の `AllDataDeleteSheet.tsx`・`ActionSheet.tsx`・画面の決め・**本物の流れ**（`all-delete-flow-core.ts`）・本物の門を、
 * 本物の react と react-dom で描く。偽物は端末の口（react-native など）・kv・DB・Pro+。作り直し（Android の Activity）は、
 * 流れを残して React の木を外し、新しく描いて模す。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { register } from 'node:module';
import { mock, test } from 'node:test';

import { h, host, load, React, render } from '../../tools/test-helpers/mini-render.mjs';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { createAllDelete } = await import('../lib/hard-delete/all-delete-flow-core.ts');
const { DICTIONARIES } = await import('../i18n/dict/index.ts');
const ja = DICTIONARIES.ja;
const t = (key, params = {}) => String(typeof ja[key] === 'string' ? ja[key] : (ja[key]?.other ?? key)).replace(/\{(\w+)\}/g, (_, n) => params[n] ?? '');

const MARKER = 'all_data_delete_pending_v1';
const settle = () => React.act(async () => {
  for (let i = 0; i < 40; i++) await new Promise((resolve) => setImmediate(resolve));
});

/** 本物の流れ。`hang`：印の書き込みが返らない（`release()` で返る）。`writeFails`：印を書けない */
function device(options = {}) {
  const { reload = 'nothing', writeFails = false, hang = false, marker = null } = options;
  /** 後から変えられる：6 ファイルの検査の結果 */
  const world = { scan: 'clear' };
  const kv = new Map(marker ? [[MARKER, marker]] : []);
  const log = { writes: 0, reloads: 0, deleted: 0 };
  let release = () => {};
  const flow = createAllDelete({
    kv: {
      get: async (k) => kv.get(k) ?? null,
      set: async (k, v) => {
        log.writes++;
        if (hang) await new Promise((r) => (release = r));
        if (!writeFails) kv.set(k, v);
      },
      remove: async (k) => void kv.delete(k),
    },
    now: () => new Date(),
    schedule: (callback, ms) => {
      const id = setTimeout(callback, ms);
      return () => clearTimeout(id);
    },
    db: {
      ceiling: async () => ({ kind: 'ok', ceiling: { maxTripId: 1, maxHistoryId: 1 } }),
      deleteAll: async () => (log.deleted++, { kind: 'cleared' }),
      allEmpty: async () => ({ kind: 'cleared' }),
      keptNewer: async () => ({ kind: 'cleared' }),
      imageUris: async () => [],
    },
    proPlus: { scan: async () => world.scan, anyNewer: async () => false, reset: async () => ({ status: 'done', notAttached: [] }), anyFile: async () => false, load: async () => {} },
    files: [], photos: null, caches: [], kvItems: [], px06Items: [],
    reload: async () => {
      log.reloads++;
      if (reload === 'throws') throw new Error('x');
    },
  });
  return { flow, kv, log, world, release: () => release() };
}

/** 門を 1 つ描き、中にデータ管理の一番下の部品を置く。同じ `dev` でもう一度呼ぶと、作り直し */
async function mount(dev, { sheet = true, busy = () => false, csv = true, readOnlyNote = false, focused = () => true } = {}) {
  const log = { alerts: [], announced: [], buttons: {}, rows: {}, rowBusy: false, inputs: [], texts: [], modal: null, inner: null, overlayStyle: null, back: new Set(), childMounts: 0 };
  const reactNative = {
    Platform: { OS: 'android' },
    View: ({ children, style, pointerEvents, accessibilityElementsHidden, importantForAccessibility, accessibilityViewIsModal }) => {
      if (pointerEvents) log.inner = { pointerEvents, accessibilityElementsHidden, importantForAccessibility };
      if (accessibilityViewIsModal) log.overlayStyle = style;
      return h('view', null, children);
    },
    Text: host('text'),
    ScrollView: host('scroll'),
    KeyboardAvoidingView: ({ children, behavior }) => h('avoid', { 'data-behavior': behavior }, (log.avoid = behavior, children)),
    ActivityIndicator: () => h('spinner', null, '(spinner)'),
    Modal: ({ visible, children, onRequestClose }) => {
      log.modal = { visible, onRequestClose };
      return visible ? h('modal', null, children) : null;
    },
    Pressable: ({ children, onPress, disabled, accessibilityLabel, accessible }) => {
      if (accessibilityLabel) log.buttons[accessibilityLabel] = { onPress, disabled: !!disabled, accessible };
      return h('btn', null, typeof children === 'function' ? children({ pressed: false }) : children);
    },
    StyleSheet: { create: (o) => o, absoluteFill: 'absolute-fill' },
    Alert: { alert: (title, body, buttons) => log.alerts.push({ title, body, buttons }) },
    Keyboard: { dismiss: () => {} },
    AccessibilityInfo: { announceForAccessibility: (m) => log.announced.push(m) },
    BackHandler: { addEventListener: (_, f) => (log.back.add(f), { remove: () => log.back.delete(f) }) },
    AppState: { addEventListener: () => ({ remove: () => {} }) },
  };
  const tokens = load('theme/tokens.ts', { 'react-native': { Platform: { select: (o) => o.ios ?? o.default, OS: 'ios' } } });
  const insets = { useSafeAreaInsets: () => ({ top: 0, bottom: 0 }), SafeAreaView: host('safe') };
  const i18n = { useT: () => t };
  const gateCore = load('lib/hard-delete/gate-core.ts', {});
  const hook = load('hooks/use-hard-delete-resume.ts', {
    'react-native': reactNative,
    '@/hooks/use-hard-delete-db': { useHardDeleteDb: () => ({}), canOpenAtOnce: () => false },
    '@/lib/hard-delete/all-delete': { allDeleteFor: () => dev.flow },
    '@/lib/hard-delete/gate-core': gateCore,
    '@/lib/hard-delete/trip-delete': { tripDeleteFor: () => ({ resumeFront: async () => ({ kind: 'nothing' }), resume: async () => ({ kind: 'nothing' }) }) },
    '@/lib/hard-delete/trip-delete-screen-core': { goneByResume: () => [] },
    '@/stores/deleted-trips-store': { markTripsDeleted: () => {} },
    '@/stores/proplus-store': { useProPlusStore: { getState: () => ({ load: async () => {} }) } },
  });
  const { HardDeleteGate } = load('components/hard-delete-gate.tsx', {
    'expo-router': { SplashScreen: { hideAsync: async () => {} } },
    'react-native': reactNative,
    'react-native-safe-area-context': insets,
    '@/hooks/use-hard-delete-resume': hook,
    '@/i18n': i18n,
    '@/lib/hard-delete/gate-core': gateCore,
    '@/theme/tokens': tokens,
  });
  const { ActionSheet } = load('components/ui/ActionSheet.tsx', {
    'react-native': reactNative, 'react-native-safe-area-context': insets, '@/i18n': i18n, '@/theme/tokens': tokens,
  });
  const { AllDataDelete } = load('components/domain/AllDataDeleteSheet.tsx', {
    'expo-router': { router: { push: (href) => (log.pushed ??= []).push(href) }, useNavigation: () => ({ isFocused: focused }) },
    'react-native': reactNative,
    'react-native-safe-area-context': insets,
    '@/components/themed-text': { ThemedText: ({ children, selectable }) => (log.texts.push({ text: children, selectable: !!selectable }), h('text', null, children)) },
    '@/components/ui': {
      ActionSheet,
      FormInput: (props) => (log.inputs.push(props), h('field', null, `[${props.value}]`)),
      SettingRow: ({ label, onPress, busy }) => ((log.rows[label] = onPress), (log.rowBusy = !!busy), h('row', null, label)),
      SettingSection: ({ title, children }) => h('section', null, title, children),
    },
    '@/hooks/use-hard-delete-db': { useHardDeleteDb: () => ({}) },
    '@/i18n': i18n,
    '@/lib/hard-delete/all-delete': { allDeleteFor: () => dev.flow },
    '@/lib/hard-delete/all-delete-screen-core': load('lib/hard-delete/all-delete-screen-core.ts', {
      './confirm-word-core': load('lib/hard-delete/confirm-word-core.ts', {}),
    }),
    '@/lib/hard-delete/confirm-word-core': load('lib/hard-delete/confirm-word-core.ts', {}),
    '@/theme/tokens': tokens,
  });
  const Inside = ({ show }) => {
    React.useEffect(() => void (log.childMounts += 1), []);
    return show ? h(AllDataDelete, { busy, csv, readOnlyNote }) : h('other', null, 'other-screen');
  };
  const tree = (show) => h(HardDeleteGate, null, h(Inside, { show }));
  const ui = await render(tree(sheet));
  await settle();
  const api = {
    log,
    text: ui.text,
    unmount: ui.unmount,
    /** 中の画面が入れ替わる（リンクで別の画面へ移った時） */
    leaveScreen: async () => {
      await ui.rerender(tree(false));
      await settle();
    },
    act: async (run) => {
      await ui.act(run);
      await settle();
    },
    press: (title) => api.act(() => log.buttons[title].onPress()),
    alert: (label) => api.act(() => log.alerts.at(-1).buttons.find((b) => b.text === label).onPress()),
    type: (text) => api.act(() => log.inputs.at(-1).onChangeText(text)),
    /** 行 → 1 回目の確認 → シート */
    async toSheet() {
      await api.act(() => log.rows[t('hardDelete.all.row')]());
      await api.alert(t('hardDelete.next'));
    },
  };
  return api;
}

const REOPEN = ja['hardDelete.all.reopen'];
const confirmButton = (g) => g.log.buttons[ja['hardDelete.all.confirm']];

test('行 → 1 回目の確認（CSV の案内）→ シート。語が合うまで押せない。合うまで何も書かない', async () => {
  const dev = device();
  const g = await mount(dev);
  await g.act(() => g.log.rows[t('hardDelete.all.row')]());
  equal(g.log.alerts[0].title, ja['hardDelete.all.first.title']);
  equal(g.log.alerts[0].body, `${ja['hardDelete.all.first.body']}\n\n${ja['hardDelete.all.first.csv']}`);
  deepEqual(g.log.alerts[0].buttons.map((b) => b.text), [ja['common.cancel'], ja['hardDelete.exportCsv'], ja['hardDelete.next']]);
  equal(g.log.modal.visible, false);
  await g.alert(ja['hardDelete.next']);
  equal(g.log.modal.visible, true);
  for (const key of ['second.title', 'second.body', 'note.outside', 'note.plan']) ok(g.text().includes(ja[`hardDelete.all.${key}`]), key);
  ok(g.text().includes(ja['hardDelete.note.subscription']) && g.text().includes(ja['hardDelete.note.photos']));
  ok(g.text().includes('続けるには「削除」と入力してください'));
  const input = g.log.inputs.at(-1);
  deepEqual([input.autoCorrect, input.autoCapitalize, input.secureTextEntry, input.keyboardType], [false, 'none', undefined, undefined]);
  equal(g.log.avoid, 'padding');
  for (const wrong of ['', '削', '削除する', 'delete']) {
    await g.type(wrong);
    equal(confirmButton(g).disabled, true, wrong);
    // 押せないボタンの口を直に呼んでも、始まらない
    await g.act(() => confirmButton(g).onPress());
  }
  await g.type(' 削除 ');
  equal(confirmButton(g).disabled, false);
  // 直して書き戻さない
  equal(g.log.inputs.at(-1).value, ' 削除 ');
  deepEqual([dev.log.writes, dev.log.reloads, dev.kv.size, dev.flow.view().kind], [0, 0, 0, 'open']);
});

test('1 回目の確認の「CSVを書き出す」は旅行ごとの一覧を開くだけ。何も書かず、シートは出ない', async () => {
  const dev = device();
  const g = await mount(dev);
  await React.act(async () => g.log.rows[t('hardDelete.all.row')]());
  await settle();
  await React.act(async () => g.log.alerts.at(-1).buttons.find((b) => b.text === t('hardDelete.exportCsv')).onPress());
  await settle();
  deepEqual([g.log.pushed, dev.log.writes, g.log.alerts.length, g.log.modal?.visible ?? false], [['/trip-csv-export'], 0, 1, false]);
});

test('背景・Android の戻るでは閉じず、背景は「閉じる」と読ませない。「キャンセル」で閉じて入力が消える', async () => {
  const dev = device();
  const g = await mount(dev);
  await g.toSheet();
  await g.type('削除');
  await g.act(() => g.log.modal.onRequestClose());
  await g.act(() => g.log.buttons[ja['common.close']].onPress?.());
  equal(g.log.modal.visible, true);
  equal(g.log.buttons[ja['common.close']].accessible, false);
  await g.press(ja['common.cancel']);
  equal(g.log.modal.visible, false);
  await g.toSheet();
  equal(g.log.inputs.at(-1).value, '');
  equal(dev.log.writes, 0);
});

test('連打：印は 1 回だけ書き、読み直しも 1 回。読み直しが効かなければ、中を覆ったまま（中は作り直さない）', async () => {
  for (const reload of ['nothing', 'throws']) {
    const dev = device({ reload });
    const g = await mount(dev);
    await g.toSheet();
    await g.type('削除');
    const button = confirmButton(g);
    await g.act(() => {
      button.onPress();
      button.onPress();
      button.onPress();
    });
    deepEqual([dev.log.writes, dev.log.reloads, dev.log.deleted], [1, 1, 0]);
    equal(dev.flow.view().kind, 'handoff');
    deepEqual(g.log.inner, { pointerEvents: 'none', accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' });
    ok(g.log.back.size === 1 && [...g.log.back][0](), '戻るを止める');
    equal(g.log.childMounts, 1);
    // シートの中も同じ案内だけ（閉じる口は無い）
    equal(g.text().split(REOPEN).length - 1, 2);
    equal(g.log.buttons[ja['common.close']].accessible, false);
    ok(g.log.announced.includes(REOPEN));
    // 同じ流れへの 2 回目の確認は、何も書き直さない
    await g.act(async () => deepEqual(await dev.flow.confirm(), { kind: 'reloading' }));
    deepEqual([dev.log.writes, dev.log.reloads], [1, 1]);
    // シートの画面が外れても（リンクなど）、覆いは残る
    await g.leaveScreen();
    ok(g.text().includes(REOPEN));
    equal(g.log.inner.pointerEvents, 'none');
    await g.unmount();
  }
});

test('作り直し：読み直しが効かない後に新しく描いても、中は開かず、同じ案内', async () => {
  const dev = device();
  const first = await mount(dev);
  await first.toSheet();
  await first.type('削除');
  await first.press(ja['hardDelete.all.confirm']);
  await first.unmount();
  for (let i = 0; i < 2; i++) {
    const again = await mount(dev);
    equal(again.text(), `(spinner)|${REOPEN}`);
    deepEqual([again.log.childMounts, again.log.rows], [0, {}]);
    equal(again.log.back.size, 1);
    await again.unmount();
  }
  deepEqual([dev.log.writes, dev.log.deleted, dev.kv.has(MARKER)], [1, 0, true]);
});

test('作り直し：印の前の画面が「完了」（前の削除の後）でも、中は開かない', async () => {
  const marker = JSON.stringify({ v: 1, startedAt: new Date().toISOString(), stage: 'requested', maxTripId: 1, maxHistoryId: 1 });
  const dev = device({ marker });
  const first = await mount(dev);
  await first.press(ja['hardDelete.all.gate.open']);
  equal(dev.flow.view().kind, 'done');
  await first.toSheet();
  await first.type('削除');
  await first.press(ja['hardDelete.all.confirm']);
  await first.unmount();
  const again = await mount(dev);
  equal(again.text(), `(spinner)|${REOPEN}`);
  equal(again.log.childMounts, 0);
});

test('書き込みが返らない：30 秒で writeSlow（シートと覆い）。作り直しても中は開かない。後で書けたら読み直しを待つ', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const dev = device({ hang: true });
    const first = await mount(dev);
    await first.toSheet();
    await first.type('削除');
    await first.press(ja['hardDelete.all.confirm']);
    ok(first.text().includes(REOPEN));
    await first.act(() => mock.timers.tick(30_000));
    const slow = ja['hardDelete.all.writeSlow'];
    equal(first.text().split(slow).length - 1, 2);
    ok(!first.text().includes(REOPEN));
    await first.unmount();
    const again = await mount(dev);
    equal(again.text(), `(spinner)|${slow}`);
    equal(again.log.childMounts, 0);
    await again.act(() => dev.release());
    equal(again.text(), `(spinner)|${REOPEN}`);
    equal(dev.log.reloads, 1);
  } finally {
    mock.timers.reset();
  }
});

test('作り直しの後に「始められなかった」が返ったら、中を開き、古いシートは知らせる', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const dev = device({ hang: true, writeFails: true });
    const first = await mount(dev);
    await first.toSheet();
    await first.type('削除');
    await first.press(ja['hardDelete.all.confirm']);
    await first.unmount();
    const again = await mount(dev);
    equal(again.log.childMounts, 0);
    await again.act(() => dev.release());
    equal(dev.flow.view().kind, 'open');
    await again.act(() => mock.timers.tick(1_000));
    ok(again.text().includes(ja['hardDelete.all.row']), again.text());
    equal(again.log.childMounts, 1);
    deepEqual(first.log.alerts.at(-1).body, ja['hardDelete.failed.notStarted']);
    equal(dev.log.reloads, 0);
  } finally {
    mock.timers.reset();
  }
});

test('結果ごとの文：同じシートに出て、覆いは外れ、「閉じる」で戻る。読み上げる', async () => {
  const started = JSON.stringify({ v: 1, startedAt: new Date().toISOString(), stage: 'started', maxTripId: 1, maxHistoryId: 1 });
  for (const [options, message, change] of [
    [{ writeFails: true }, 'hardDelete.failed.notStarted'],
    [{}, 'hardDelete.failed.newerVersion', (dev) => (dev.world.scan = 'newer')],
    [{}, 'hardDelete.all.failed.unreadable', (dev) => (dev.world.scan = 'unreadable')],
    [{ writeFails: true }, 'hardDelete.all.failed.notStartedAfter', (dev) => dev.kv.set(MARKER, started)],
  ]) {
    const dev = device(options);
    const g = await mount(dev);
    await g.toSheet();
    change?.(dev);
    await g.type('削除');
    await g.press(ja['hardDelete.all.confirm']);
    ok(g.text().includes(ja[message]), `${message}: ${g.text()}`);
    equal(dev.flow.view().kind, 'open', message);
    deepEqual([g.log.inner.pointerEvents, g.log.back.size, dev.log.reloads, g.log.childMounts], ['auto', 0, 0, 1]);
    ok(g.log.announced.includes(ja[message]), message);
    await g.press(ja['common.close']);
    equal(g.log.modal.visible, false);
    await g.unmount();
  }
});

test('ほかの処理が動いている・無料版の注記・CSV の案内なし', async () => {
  const dev = device();
  const g = await mount(dev, { busy: () => true });
  await g.act(() => g.log.rows[t('hardDelete.all.row')]());
  equal(g.log.alerts.at(-1).body, ja['hardDelete.all.failed.busy']);
  await g.unmount();
  const free = await mount(dev, { csv: false, readOnlyNote: true });
  await free.act(() => free.log.rows[t('hardDelete.all.row')]());
  equal(free.log.alerts.at(-1).body, `${ja['hardDelete.all.first.body']}\n\n${ja['hardDelete.all.first.readOnlyTrips']}`);
  equal(dev.log.writes, 0);
});

test('語は、語だけの行を写せる（文の行は選べない。13 言語の語順はそのまま）', async () => {
  const g = await mount(device());
  await g.toSheet();
  const selectable = g.log.texts.filter((x) => x.selectable).map((x) => x.text);
  deepEqual([...new Set(selectable)], [ja['hardDelete.all.word']]);
  ok(g.log.texts.some((x) => x.text === t('hardDelete.all.prompt', { word: '削除' }) && !x.selectable));
});

test('キーボードの「完了」では消し始めない', async () => {
  const dev = device();
  const g = await mount(dev);
  await g.toSheet();
  await g.type('削除');
  await g.act(() => g.log.inputs.at(-1).onSubmitEditing?.({ nativeEvent: { text: '削除' } }));
  deepEqual([dev.log.writes, dev.flow.view().kind], [0, 'open']);
});

test('手前でない画面では、確認を出さない（部品の focused の結線）', async () => {
  const g = await mount(device(), { focused: () => false });
  await g.act(() => g.log.rows[t('hardDelete.all.row')]());
  deepEqual([g.log.alerts.length, g.log.modal.visible], [0, false]);
});

test('覆いは画面いっぱい', async () => {
  const g = await mount(device());
  await g.toSheet();
  await g.type('削除');
  await g.press(ja['hardDelete.all.confirm']);
  equal(g.log.overlayStyle, 'absolute-fill');
});

test('ActionSheet：頼まないシートは、キーボードを避ける部品を使わない（今までのシートを変えない）', async () => {
  const seen = [];
  const { ActionSheet } = load('components/ui/ActionSheet.tsx', {
    'react-native': {
      KeyboardAvoidingView: ({ children }) => (seen.push('avoid'), h('avoid', null, children)),
      View: host('view'), Modal: host('modal'), Pressable: host('btn'), StyleSheet: { create: (o) => o, absoluteFill: {} },
    },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) },
    '@/i18n': { useT: () => t },
    '@/theme/tokens': { color: {}, radius: {}, shadow: {}, spacing: {} },
  });
  await render(h(ActionSheet, { visible: true, onClose: () => {} }, 'x'));
  deepEqual(seen, []);
});

test('検査の間は、行が busy になって読み上げる。二重押しは効かない。終われば戻る', async () => {
  const dev = device();
  let calls = 0;
  let release;
  dev.flow.precheck = () => (calls++, new Promise((r) => (release = r)));
  const g = await mount(dev);
  equal(g.log.rowBusy, false);
  await g.act(() => g.log.rows[t('hardDelete.all.row')]());
  equal(g.log.rowBusy, true);
  ok(g.log.announced.includes(ja['hardDelete.all.gate.checking']));
  await g.act(() => g.log.rows[t('hardDelete.all.row')]());
  equal(calls, 1);
  await g.act(() => release('ok'));
  deepEqual([g.log.rowBusy, g.log.alerts.length], [false, 1]);
});

test('本物の SettingRow：busy は回る印・押せない・読み上げの状態。busy を渡さない行は今までどおり', async () => {
  let pressable;
  const { SettingRow } = load('components/ui/SettingRow.tsx', {
    'react-native': {
      ActivityIndicator: () => h('spinner', null, '(spinner)'), View: host('view'), StyleSheet: { create: (o) => o },
      Pressable: (props) => ((pressable = props), h('btn', null, props.children)),
    },
    '@/components/themed-text': { ThemedText: host('text') },
    '@/components/domain/ColorIcon': { ColorIcon: () => null },
    '@/theme/tokens': { color: {}, radius: {} },
  });
  const busy = await render(h(SettingRow, { label: 'x', onPress: () => {}, busy: true }));
  ok(busy.text().includes('(spinner)'));
  deepEqual([pressable.disabled, pressable.accessibilityState], [true, { busy: true, disabled: true }]);
  const idle = await render(h(SettingRow, { label: 'x', onPress: () => {} }));
  ok(!idle.text().includes('(spinner)'));
  deepEqual([pressable.disabled, pressable.accessibilityState], [false, undefined]);
});

test('本物の SettingRow：expanded を渡す行だけ、開いているかを読み上げへ渡す', async () => {
  let pressable;
  const { SettingRow } = load('components/ui/SettingRow.tsx', {
    'react-native': {
      ActivityIndicator: () => h('spinner', null, '(spinner)'), View: host('view'), StyleSheet: { create: (o) => o },
      Pressable: (props) => ((pressable = props), h('btn', null, props.children)),
    },
    '@/components/themed-text': { ThemedText: host('text') },
    '@/components/domain/ColorIcon': { ColorIcon: () => null },
    '@/theme/tokens': { color: {}, radius: {} },
  });
  for (const expanded of [true, false]) {
    await render(h(SettingRow, { label: 'x', onPress: () => {}, expanded }));
    deepEqual(pressable.accessibilityState, { expanded });
  }
});
