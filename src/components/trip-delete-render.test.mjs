/**
 * PX-07 の部品の**描く試験**（HD-09）：本物の `trip-delete.tsx` と `trip-delete-screen-core.ts`・`deleted-trips-store.ts` を描いて押す。
 * 偽物は端末の口（react-native・expo-router）と、削除の流れ・CSV・DB・課金・Pro+・辞書。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { h, host, load, render } from '../../tools/test-helpers/mini-render.mjs';

const tick = () => new Promise((r) => setImmediate(r));
const { makeEnv, loadScreen, tripRow } = await import('../../tools/test-helpers/screen-env-w10b.mjs');

async function mount({ pro = true, records = 3, db = { id: 'db' }, os = 'ios', proPlus = { loadStatus: { status: 'empty' }, data: {} }, visible = false, canDismiss = true } = {}) {
  const log = { alerts: [], flows: [], removed: [], exports: [], options: [], back: new Set(), nav: [], listeners: new Set(), announced: [], reloads: 0, row: null };
  const env = { focused: true, settle: null };
  /** 画面が外れる操作は、beforeRemove を通る */
  const leaving = (name) => {
    let prevented = false;
    log.listeners.forEach((l) => l({ preventDefault: () => (prevented = true) }));
    log.nav.push(prevented ? `blocked:${name}` : name);
  };
  const navigation = {
    addListener: (_, f) => (log.listeners.add(f), () => log.listeners.delete(f)),
    setOptions: (o) => log.options.push(o),
    isFocused: () => env.focused,
  };
  const router = {
    canDismiss: () => canDismiss,
    dismissAll: () => leaving('dismissAll'),
    navigate: (to) => log.nav.push(`navigate:${to}`),
    replace: (to) => leaving(`replace:${to}`),
  };
  const rn = {
    Platform: { OS: os },
    View: host('view'),
    Pressable: ({ children, onPress }) => {
      log.row = onPress;
      return h('btn', null, children);
    },
    ActivityIndicator: () => h('spinner', null, '(spinner)'),
    StyleSheet: { create: (o) => o, absoluteFill: {} },
    Alert: { alert: (title, body, buttons) => log.alerts.push({ title, body, buttons }) },
    BackHandler: { addEventListener: (_, f) => (log.back.add(f), { remove: () => log.back.delete(f) }) },
    Keyboard: { dismiss: () => {} },
    AccessibilityInfo: { announceForAccessibility: (m) => log.announced.push(m) },
  };
  const t = (key, params) => (params ? `${key}${JSON.stringify(params)}` : key);
  const core = load('lib/hard-delete/trip-delete-screen-core.ts');
  const store = load('stores/deleted-trips-store.ts');
  const { useTripDelete } = load('components/trip-delete.tsx', {
    'expo-router': { router, useNavigation: () => navigation },
    'react-native': rn,
    '@/components/themed-text': { ThemedText: host('text') },
    '@/hooks/use-hard-delete-db': { useHardDeleteDb: () => db },
    '@/hooks/use-proplus': { useProPlusEntryVisible: () => visible },
    '@/hooks/use-purchases': { useIsPro: () => pro },
    '@/i18n': { useT: () => t },
    '@/lib/hard-delete/trip-delete': {
      tripDeleteFor: (given) => {
        log.flows.push(given);
        return {
          deleteTrip: (id) => {
            log.removed.push(id);
            return new Promise((resolve) => (env.settle = resolve));
          },
        };
      },
    },
    '@/lib/hard-delete/trip-delete-screen-core': core,
    '@/lib/trip-csv-export': { exportTripCsv: async (given, trip) => (log.exports.push([given, trip]), { status: 'shared' }) },
    '@/stores/deleted-trips-store': store,
    '@/stores/proplus-store': { useProPlusStore: { getState: () => proPlus } },
    '@/theme/tokens': { color: {}, spacing: {}, typography: { bodyLg: {} } },
  });
  const totals = new Map([[7, { candidateCount: records > 0 ? 1 : 0, purchasedCount: Math.max(records - 1, 0) }]]);
  const trip = { id: 7, name: '台北', archived_at: null };
  let leavingNow = false;
  const Screen = ({ shown }) => {
    const del = useTripDelete({ totals, reload: async () => void (log.reloads += 1) });
    leavingNow = del.leaving;
    return h('screen', null, del.row(shown), del.overlay);
  };
  const view = await render(h(Screen, { shown: trip }));
  const alert = () => log.alerts.at(-1);
  const press = (label, from = alert()) => view.act(async () => {
    from.buttons.find((b) => b.text === label).onPress?.();
    await tick();
  });
  return {
    log, env, view, alert, press, store, Screen, trip,
    leaving: () => leavingNow,
    open: () => view.act(() => log.row()),
    settle: (result) => view.act(async () => {
      env.settle(result);
      await tick();
    }),
    leave: leaving,
  };
}

const counts = { droppedPhotos: 0, left: [] };

test('赤い行 → 確認 2 回 → 覆い → 旅行一覧と結果の文。2 回目の確認の前は、削除の流れを作りもしない', async () => {
  const s = await mount({ os: 'android' });
  equal(s.view.text(), 'hardDelete.trip.row');
  await s.open();
  equal(s.alert().title, 'hardDelete.trip.first.title{"name":"台北"}');
  ok(s.alert().body.startsWith('hardDelete.trip.first.body{"count":3}\n\n'));
  await s.press('hardDelete.next');
  deepEqual([s.log.flows, s.log.removed, s.log.options, s.log.back.size], [[], [], [], 0]);
  equal(s.view.text(), 'hardDelete.trip.row');

  const second = s.alert();
  await s.press('hardDelete.trip.confirm', second);
  await s.press('hardDelete.trip.confirm', second);
  deepEqual(s.log.removed, [7]);
  equal(s.view.text(), 'hardDelete.trip.row|(spinner)|hardDelete.running');
  equal(s.leaving(), true);
  deepEqual(s.log.options.at(-1), { gestureEnabled: false, headerBackVisible: false });
  ok([...s.log.back][0](), 'Android の戻るを止める');
  s.leave('back');
  equal(s.log.nav.at(-1), 'blocked:back');
  deepEqual(s.log.announced, ['hardDelete.running']);

  await s.settle({ kind: 'done', ...counts });
  deepEqual(s.log.nav.slice(1), ['dismissAll', 'navigate:/trip-list']);
  deepEqual(s.log.options.at(-1), { gestureEnabled: true, headerBackVisible: true });
  equal(s.log.back.size, 0);
  equal(s.alert().title, 'hardDelete.trip.done');
  equal(s.leaving(), true, '移り終わるまで、下の別表示に切り替えない');
  deepEqual([...s.store.useDeletedTripsStore.getState().ids], [7]);
});

test('確認を出した後で画面の旅行が替わっても、消すのは確認した旅行', async () => {
  const s = await mount();
  await s.open();
  await s.view.rerender(h(s.Screen, { shown: { id: 8, name: '別', archived_at: null } }));
  await s.press('hardDelete.next');
  await s.press('hardDelete.trip.confirm');
  deepEqual(s.log.removed, [7]);
});

test('失敗は画面に残り、覆いを外して読み直す。消えた旅行として覚えない', async () => {
  const s = await mount();
  await s.open();
  await s.press('hardDelete.next');
  await s.press('hardDelete.trip.confirm');
  await s.settle({ kind: 'not_started' });
  equal(s.view.text(), 'hardDelete.trip.row');
  equal(s.leaving(), false);
  deepEqual([s.log.nav, s.log.reloads, s.alert().body], [[], 1, 'hardDelete.failed.notStarted']);
  equal(s.store.useDeletedTripsStore.getState().ids.size, 0);
});

test('外れた画面の「完全に削除」は何もしない。手前でない時も同じ', async () => {
  for (const how of ['unmount', 'blur']) {
    const s = await mount();
    await s.open();
    await s.press('hardDelete.next');
    const second = s.alert();
    if (how === 'unmount') await s.view.unmount();
    else s.env.focused = false;
    await s.press('hardDelete.trip.confirm', second);
    deepEqual([s.log.flows, s.log.removed], [[], []], how);
  }
});

test('CSV のボタンは Pro 以上で記録が在り、DB が在る時だけ。書き出すのは確認した旅行で、1 回目の確認へ戻る', async () => {
  const labels = (s) => s.alert().buttons.map((b) => b.text);
  for (const [options, has] of [[{}, true], [{ pro: false }, false], [{ records: 0 }, false], [{ db: null }, false]]) {
    const s = await mount(options);
    await s.open();
    equal(labels(s).includes('hardDelete.exportCsv'), has, JSON.stringify(options));
    if (has) {
      await s.press('hardDelete.exportCsv');
      deepEqual(s.log.exports, [[{ id: 'db' }, { id: 7, name: '台北' }]]);
      equal(s.alert().title, 'hardDelete.trip.first.title{"name":"台北"}');
      deepEqual(s.log.removed, []);
    }
  }
});

test('Pro+ の 1 行：この旅行の生きた行が在る時。読めていない時は、Pro+ の入口が出る Build だけ', async () => {
  const data = (rows) => ({ places: [], events: rows, notes: [], listItems: [], reminders: [], attachments: [] });
  for (const [options, has] of [
    [{ proPlus: { loadStatus: { status: 'ok' }, data: data([{ tripId: 7, deletedAt: null }]) } }, true],
    [{ proPlus: { loadStatus: { status: 'ok' }, data: data([{ tripId: 8, deletedAt: null }, { tripId: 7, deletedAt: 'x' }]) } }, false],
    [{ proPlus: { loadStatus: { status: 'loading' }, data: data([]) } }, false],
    [{ proPlus: { loadStatus: { status: 'loading' }, data: data([]) }, visible: true }, true],
    [{ visible: true }, false],
  ]) {
    const s = await mount(options);
    await s.open();
    equal(s.alert().body.includes('hardDelete.trip.first.proPlus'), has, JSON.stringify(options));
  }
});

test('下に画面が無い時は、旅行一覧へ置き換える', async () => {
  const s = await mount({ canDismiss: false });
  await s.open();
  await s.press('hardDelete.next');
  await s.press('hardDelete.trip.confirm');
  await s.settle({ kind: 'done', ...counts });
  deepEqual(s.log.nav, ['replace:/trip-list']);
});

test('編集画面：無料版で使用中が移って「閲覧のみ」になっても、消している間は編集画面のまま（覆いが消えない）', async () => {
  const text = readFileSync(new URL('../app/trip-edit.tsx', import.meta.url), 'utf8');
  for (const leaving of [false, true]) {
    const env = await makeEnv({ screen: 'trip-edit', trip: tripRow({ is_active: 0 }), isReadOnly: true, tripDeleteLeaving: leaving });
    const s = await loadScreen(text, env, 'trip-edit.tsx');
    s.render();
    await s.settle();
    equal(JSON.stringify(s.snapshot()).includes('tripEdit.readOnly') || JSON.stringify(s.snapshot()).includes('Freeプランでは再開できません'), !leaving);
    s.unmount();
  }
  // 行はスクロールの一番下、覆いは画面の一番外の最後
  ok(/\{tripDelete\.row\(trip\)\}\s*<\/ScrollView>/.test(text));
  ok(/\{tripDelete\.overlay\}\s*<\/View>\s*\);\s*\}/.test(text));
});
