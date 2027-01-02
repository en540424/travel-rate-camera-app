/**
 * H-X67：記録の追加・記録の編集の画面は、どの記録も使っていない写真だけを消す。
 * 2つの画面の**本物のソース**を描いて押す（本物の React・node:sqlite・保存の hook）。偽物はファイル・Alert・移動・表示の部品だけ。
 * 「保存された記録の写真が残る」側と「使われない写真が消える」側の両方を見る。実機のファイルと expo-sqlite は確かめない（TEST_CHECKLIST #200）。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { afterEach, beforeEach, test } from 'node:test';

import { React, h, host, load, render } from '../../tools/test-helpers/mini-render.mjs';

globalThis.__DEV__ = false;
register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { openExpoSqliteCompat } = await import('../../tools/store-assets/engine/fixtures/expo-sqlite-node.mjs');
const { migrateDatabase } = await import('../db/schema.ts');
const T = await import('../db/queries/trips.ts');
const historyQueries = await import('../db/queries/history.ts');
const saveFlow = await import('../db/queries/history-save-flow.ts');
const tripCoverConfig = await import('../config/trip-cover.ts');
const limits = await import('../config/limits.ts');
const categories = await import('../config/categories.ts');
const currencies = await import('../constants/currencies.ts');
const homeCore = await import('../utils/home-currency-core.ts');
const editAmountCore = await import('../utils/edit-amount-core.ts');
const itemRoute = await import('../utils/item-route-core.ts');
const decimalInput = await import('../utils/decimal-input.ts');
const budgetCore = await import('../utils/budget-core.ts');
const clockCore = await import('../lib/fx/trip-rate-clock-core.ts');
const resolveCore = await import('../utils/resolve-image-uri-core.ts');
const photoNames = await import('../lib/hard-delete/photo-names-core.ts');
const openedTrip = await import('../lib/proplus/opened-trip-core.ts');
const historyDate = await import('../utils/history-date-core.ts');
const addCore = await import('../utils/trip-record-add-core.ts');
const periodCore = await import('../utils/trip-period-core.ts');
const weekdayKeys = await import('../i18n/weekday-keys.ts');

const DOCS = 'file:///var/mobile/Containers/Data/Application/NEW/Documents/';
const OLD_DOCS = 'file:///var/mobile/Containers/Data/Application/OLD/Documents/';
const SOURCE = 'file:///var/mobile/Containers/Data/Application/NEW/Library/Caches/ImagePicker/pick.jpg';
const OTHER = `${DOCS}photos/111.jpg`;
const ORIG = `${DOCS}photos/222.jpg`;
const copyName = (n) => `${DOCS}photos/${n}.jpg`;

let world;
const realNow = Date.now;
const realWarn = console.warn;
const realError = console.error;
const mounted = [];
beforeEach(() => {
  world = { files: new Map([[SOURCE, 'picked'], [OTHER, 'other']]), now: 5000, copies: [], deletes: [], alerts: [], backs: 0, copyHold: null, deleteHold: null };
  Date.now = () => world.now;
  console.warn = () => {};
  console.error = () => {};
});
afterEach(async () => {
  while (mounted.length) await mounted.pop()();
  Date.now = realNow;
  console.warn = realWarn;
  console.error = realError;
});

const fileSystem = {
  documentDirectory: DOCS,
  makeDirectoryAsync: async () => {},
  copyAsync: async ({ from, to }) => {
    if (world.copyHold) await world.copyHold;
    ok(world.files.has(from), `写し元が無い：${from}`);
    world.files.set(to, world.files.get(from));
    world.copies.push(to);
    world.now += 1;
  },
  deleteAsync: async (uri) => {
    world.deletes.push(uri);
    if (world.deleteHold) await world.deleteHold;
    world.files.delete(uri);
  },
};
const t = (key) => key;
const nothing = () => null;

const flush = async () => {
  for (let i = 0; i < 12; i++) await new Promise((resolve) => setImmediate(resolve));
};
function deferred() {
  let resolve;
  const promise = new Promise((r) => (resolve = r));
  return { promise, resolve };
}
const has = (uri) => world.files.has(uri);
/** どの試験でも、選んだ写真の写し元と、ほかの記録の写真は残る */
const untouched = () => ok(has(SOURCE) && has(OTHER), '写し元とほかの記録の写真');

/* ───────────── DB ───────────── */

async function openDb({ image = ORIG, others = [], ended = false } = {}) {
  const real = openExpoSqliteCompat(':memory:');
  await migrateDatabase(real);
  const tripId = await T.insertTrip(real, { name: 't', budget_jpy: 0, base_currency: 'USD', target_currency: 'JPY', manual_rate: 150 });
  if (ended) await real.runAsync("UPDATE trips SET archived_at = '2026-12-01 00:00:00', is_active = 0 WHERE id = ?", tripId);
  const insert = async (uri) =>
    (await real.runAsync(
      "INSERT INTO conversion_history (currency, foreign_amount, jpy_amount, rate_used, trip_id, image_uri) VALUES ('USD', 1, 150, 150, ?, ?)",
      tripId,
      uri,
    )).lastInsertRowId;
  await insert(OTHER);
  let recordId = null;
  if (!ended) {
    recordId = await insert(image);
    if (image) world.files.set(resolveCore.resolveImageUriWith(image, DOCS, false), 'orig');
  }
  for (const uri of others) await insert(uri);
  const db = { ...real };
  return { real, db, tripId, recordId, activeTrip: await T.getTripById(real, tripId) };
}

const rows = async (w) => (await w.real.getAllAsync('SELECT image_uri FROM conversion_history ORDER BY id')).map((r) => r.image_uri);
const imageOf = async (w, id) => (await w.real.getFirstAsync('SELECT image_uri FROM conversion_history WHERE id = ?', id))?.image_uri;

const PHOTO_WRITE = /UPDATE conversion_history[\s\S]*SET image_uri/;
const INSERT = /INSERT INTO conversion_history/;
const MEMO_WRITE = /UPDATE conversion_history[\s\S]*SET memo/;

/** 書き込みの失敗。`commit` が真なら、書けた後に投げる（`finalizeAsync` が投げる形） */
function failWrite(s, pattern, { commit }) {
  s.db.runAsync = async (sql, ...p) => {
    if (!pattern.test(sql)) return s.real.runAsync(sql, ...p);
    if (commit) await s.real.runAsync(sql, ...p);
    throw new Error('write failed');
  };
}
/** 書き込みを止める。`release('ok' | 'fail' | 'commitThrow')` */
function holdWrite(s, pattern) {
  const gate = deferred();
  const state = { reached: false };
  s.db.runAsync = async (sql, ...p) => {
    if (!pattern.test(sql)) return s.real.runAsync(sql, ...p);
    state.reached = true;
    const how = await gate.promise;
    if (how === 'fail') throw new Error('disk full');
    const result = await s.real.runAsync(sql, ...p);
    if (how === 'commitThrow') throw new Error('finalize failed');
    return result;
  };
  return { state, release: (how = 'ok') => gate.resolve(how) };
}
const IN_USE_READ = /SELECT DISTINCT image_uri/;
function failRead(s) {
  const all = s.real.getAllAsync;
  s.db.getAllAsync = async (sql, ...p) => {
    if (IN_USE_READ.test(sql)) throw new Error('read failed');
    return all(sql, ...p);
  };
}
/** 読むのは止める前（保存より前の中身を読んだ後で、返事だけが遅れる形） */
function holdRead(s) {
  const gate = deferred();
  const all = s.real.getAllAsync;
  s.db.getAllAsync = async (sql, ...p) => {
    const result = await all(sql, ...p);
    if (IN_USE_READ.test(sql)) await gate.promise;
    return result;
  };
  return { release: () => gate.resolve() };
}

/* ───────────── 画面の共通 ───────────── */

const textOf = (node) => (Array.isArray(node) ? node.map(textOf).join('') : typeof node === 'string' ? node : node?.props ? textOf(node.props.children) : '');

function screenStubs(w, ui) {
  const rn = {
    Alert: { alert: (title, body, buttons) => world.alerts.push({ title, body, buttons }) },
    Platform: { OS: 'ios' },
    View: host('view'),
    ScrollView: host('scroll'),
    Pressable: ({ children, onPress }) => {
      const shown = typeof children === 'function' ? children({ pressed: false }) : children;
      ui.press.set(textOf(shown), onPress);
      return h('btn', null, shown);
    },
    TextInput: ({ value, onChangeText, placeholder }) => {
      if (placeholder === 'itemEdit.memo.placeholder') Object.assign(ui, { memoValue: value, memo: onChangeText });
      else Object.assign(ui, { amountValue: value, amount: onChangeText });
      return h('field', null, value);
    },
    StyleSheet: { create: (o) => o, hairlineWidth: 1 },
    Keyboard: { addListener: () => ({ remove() {} }), dismiss() {} },
  };
  const nav = {
    listener: null,
    addListener: (_name, fn) => {
      nav.listener = fn;
      return () => {};
    },
    isFocused: () => true,
    setOptions() {},
    dispatch() {},
  };
  ui.nav = nav;
  const reactNative = { Platform: rn.Platform };
  const resolveImageUri = load('utils/resolve-image-uri.ts', {
    'expo-file-system/legacy': fileSystem,
    'react-native': reactNative,
    './resolve-image-uri-core': resolveCore,
  });
  return {
    'expo-file-system/legacy': fileSystem,
    'expo-image-picker': {
      launchImageLibraryAsync: async () => ({ canceled: false, assets: [{ uri: SOURCE }] }),
      requestCameraPermissionsAsync: async () => {
        world.asked = (world.asked ?? 0) + 1;
        return world.permission ?? { granted: true };
      },
      launchCameraAsync: async () => {
        world.launched = (world.launched ?? 0) + 1;
        return { canceled: false, assets: [{ uri: SOURCE }] };
      },
    },
    'expo-sqlite': { useSQLiteContext: () => w.db },
    'react-native': rn,
    '@/lib/camera-denied-alert': load('lib/camera-denied-alert.ts', {
      'react-native': { Alert: rn.Alert },
      '@/lib/open-app-settings': load('lib/open-app-settings.ts', {
        'react-native': { Alert: rn.Alert, Linking: { openSettings: async () => void (world.settings = (world.settings ?? 0) + 1) } },
        '@/i18n': { getT: () => (key) => key },
      }),
    }),
    '@/components/domain': { CategorySelector: nothing },
    '@/components/domain/CategoryTile': { CategoryTile: nothing },
    '@/components/domain/PhotoChangeSheet': {
      PhotoChangeSheet: ({ onPickLibrary, onTakePhoto, onDelete }) => {
        Object.assign(ui, { pick: onPickLibrary, take: onTakePhoto, remove: onDelete });
        return null;
      },
    },
    '@/components/fit-photo': {
      FitPhoto: ({ uri }) => {
        ui.shown = uri;
        return h('photo', null, 'photo');
      },
    },
    '@/components/photo-modal': { PhotoModal: nothing },
    '@/components/themed-text': { ThemedText: host('text') }, '@/components/ui/LineIcon': { LineIcon: () => null },
    '@/components/number-input-error': { NumberInputError: nothing, numberInputErrorMessage: () => null },
    '@/components/ui': {
      LineIcon: () => null,
      PrimaryButton: ({ onPress }) => {
        ui.primary = onPress;
        return null;
      },
    },
    '@/constants/currencies': currencies,
    '@/hooks/use-amount-input-guard': { useAmountInputGuard: () => ({}) },
    '@/hooks/use-rate-labels': { useRateLabels: () => ({}) },
    '@/i18n': { useT: () => t },
    '@/i18n/device-number-format': { deviceDecimalSeparator: () => '.' },
    '@/theme/tokens': { categoryColor: load('theme/tokens.ts').categoryColor, color: {}, radius: {}, shadow: { card: {}, cta: {} } },
    '@/utils/decimal-input': decimalInput,
    '@/utils/format': {
      formatForeign: String,
      formatHomeAmount: String,
      formatManualRate: String,
      amountInputDecimals: () => 2,
      amountKeyboard: () => ({ keyboardType: 'decimal-pad' }),
    },
    '@/utils/home-currency-core': homeCore,
    // 直す前のソースは読み、直した後のソースは読まない
    '@/utils/resolve-image-uri': resolveImageUri,
    get '@/hooks/use-discard-unsaved-photo'() {
      return load('hooks/use-discard-unsaved-photo.ts', {
        'expo-sqlite': { useSQLiteContext: () => w.db },
        'expo-file-system/legacy': fileSystem,
        '@/db/queries/trip-cover': load('db/queries/trip-cover.ts', { '@/config/trip-cover': tripCoverConfig, '@/db/queries/history': historyQueries }),
        '@/utils/resolve-image-uri': resolveImageUri,
        '@/utils/unsaved-photo-core': load('utils/unsaved-photo-core.ts', { '@/lib/hard-delete/photo-names-core': photoNames }),
      });
    },
  };
}

async function driver(w, ui, Screen) {
  const view = await render(h(Screen));
  let open = true;
  const act = (run = () => {}) =>
    view.act(async () => {
      await run();
      await flush();
    });
  const close = async () => {
    if (!open) return;
    open = false;
    await view.unmount();
    await act();
  };
  mounted.push(close);
  await act();
  await act();
  return {
    ...w,
    w,
    ui,
    view,
    act,
    close,
    pick: () => act(() => void ui.pick()),
    take: () => act(() => void ui.take()),
    remove: () => act(() => void ui.remove()),
    memo: (v) => act(() => ui.memo(v)),
    amount: (v) => act(() => ui.amount(v)),
    /** 戻る操作。確認が出たら「破棄して移動」を押す */
    leave: async ({ discard = true } = {}) => {
      let prevented = false;
      const before = world.alerts.length;
      await act(() => ui.nav.listener?.({ preventDefault: () => (prevented = true), data: { action: {} } }));
      if (prevented && discard) await act(() => world.alerts[before].buttons[1].onPress());
      return prevented;
    },
  };
}

/* ───────────── 記録の編集 ───────────── */

async function mountEdit(options) {
  const w = await openDb(options);
  const ui = { press: new Map() };
  const stubs = screenStubs(w, ui);
  const realHistory = load('hooks/use-history.ts', {
    'expo-sqlite': { useSQLiteContext: () => w.db },
    '@/config/limits': limits,
    '@/db/queries/history': historyQueries,
    '@/db/queries/history-save-flow': saveFlow,
    '@/hooks/use-purchases': { useIsPro: () => false },
    '@/stores/trip-store': {
      useTripStore: Object.assign((select) => select({ activeTrip: w.activeTrip }), { getState: () => ({ setActiveTrip: () => {} }) }),
    },
    '@/utils/budget-core': budgetCore,
  });
  const unsaved = load('stores/unsaved-changes-store.ts', {});
  Object.assign(stubs, {
    'expo-router': {
      router: { canGoBack: () => true, back: () => world.backs++, replace() {}, push() {} },
      useFocusEffect: (run) => React.useEffect(() => run(), [run]),
      useLocalSearchParams: () => ({ id: String(w.recordId) }),
      useNavigation: () => ui.nav,
      usePathname: () => '/history/item-edit',
    },
    '@/config/categories': categories,
    '@/db/queries/history': historyQueries,
    '@/hooks/use-history': { useHistory: () => realHistory.useHistory() },
    '@/stores/deleted-trips-store': load('stores/deleted-trips-store.ts', {}),
    '@/stores/unsaved-changes-store': unsaved,
    '@/hooks/use-unsaved-screen': load('hooks/use-unsaved-screen.ts', { '@/stores/unsaved-changes-store': unsaved }),
    '@/lib/discard-confirm': load('lib/discard-confirm.ts', { 'react-native': stubs['react-native'], '@/i18n': { getT: () => t }, '@/stores/unsaved-changes-store': unsaved }),
    '@/utils/edit-amount-core': editAmountCore,
    '@/utils/item-route-core': itemRoute,
  });
  const s = await driver(w, ui, load('app/(tabs)/(records)/history/item-edit.tsx', stubs).default);
  ok(ui.press.has('itemEdit.save.action'), '記録が出ている');
  return Object.assign(s, {
    id: w.recordId,
    save: () => s.act(() => void ui.press.get('itemEdit.save.action')()),
    deleteRecord: async () => {
      const before = world.alerts.length;
      await s.act(() => void ui.press.get('itemEdit.deleteLink')());
      await s.act(() => void world.alerts[before].buttons[1].onPress());
    },
    discard: () => unsaved.useUnsavedChangesStore.getState().discardHandler(),
    tabDiscard: () => s.act(() => unsaved.useUnsavedChangesStore.getState().discardHandler()),
  });
}

/* ───────────── 記録の追加 ───────────── */

async function mountAdd(options = {}) {
  const w = await openDb({ ...options, ended: true });
  const ui = { press: new Map() };
  const stubs = screenStubs(w, ui);
  const addHook = load('hooks/use-trip-record-add.ts', {
    'expo-sqlite': { useSQLiteContext: () => w.db },
    '@/config/limits': limits,
    '@/db/queries/history-save-flow': saveFlow,
    '@/db/queries/trips': T,
    '@/hooks/history-save-mark': { HISTORY_SAVE_MARK: { current: false } },
    '@/hooks/use-purchases': { useIsPro: () => true },
    '@/hooks/use-active-trip-rate': {
      useActiveTripRate: (trip) => React.useMemo(() => (trip === null ? null : clockCore.resolveForRender(trip, new Date(), false)), [trip]),
    },
    '@/lib/proplus/opened-trip-core': openedTrip,
    '@/utils/history-date-core': historyDate,
    '@/utils/trip-record-add-core': addCore,
  });
  const params = { tripId: String(w.tripId) };
  Object.assign(stubs, {
    '@/hooks/use-unsaved-screen': load('hooks/use-unsaved-screen.ts', { '@/stores/unsaved-changes-store': load('stores/unsaved-changes-store.ts', {}) }),
    '@/lib/discard-confirm': load('lib/discard-confirm.ts', { 'react-native': stubs['react-native'], '@/i18n': { getT: () => t }, '@/stores/unsaved-changes-store': load('stores/unsaved-changes-store.ts', {}) }),
    'expo-router': {
      router: { canGoBack: () => true, back: () => world.backs++, replace() {} },
      useLocalSearchParams: () => params,
      useNavigation: () => ui.nav,
    },
    '@/hooks/use-trip-record-add': addHook,
    '@/i18n/weekday-keys': weekdayKeys,
    '@/utils/trip-period-core': periodCore,
    '@/utils/trip-record-add-core': addCore,
  });
  const s = await driver(w, ui, load('app/trip-record-add.tsx', stubs).default);
  ok(ui.primary, '入力の欄が出ている');
  await s.amount('10');
  return Object.assign(s, { save: () => s.act(() => void ui.primary()) });
}

/** 記録の編集で、下書きの写真を1枚選ぶ。追加の画面も同じ */
async function picked(mount, options) {
  const s = await mount(options);
  await s.pick();
  ok(has(copyName(5000)), '下書きが写っている');
  return s;
}

/* ═════════════ 残す側 ═════════════ */

const EDIT_AFTER = [
  ['戻る→破棄する', (s) => s.leave()],
  ['下タブの破棄', (s) => s.tabDiscard()],
  ['写真を差し替える', (s) => s.pick()],
  ['写真を削除する', (s) => s.remove()],
  ['画面を閉じる', (s) => s.close()],
];
for (const [name, run] of EDIT_AFTER) {
  test(`編集・残す：写真の UPDATE が確定した後に例外 → ${name} → 記録の写真が残る`, async () => {
    const s = await picked(mountEdit);
    failWrite(s, PHOTO_WRITE, { commit: true });
    await s.save();
    equal(await imageOf(s, s.id), copyName(5000));
    equal(world.alerts.at(-1).title, 'itemEdit.alert.saveFailed.title');
    s.db.runAsync = s.real.runAsync;
    await run(s);
    await s.close();
    ok(has(copyName(5000)), '記録の写真');
    untouched();
  });
}

const ADD_AFTER = [
  ['戻る→破棄する', async (s) => { await s.leave(); await s.close(); }],
  ['写真を差し替える', (s) => s.pick()],
  ['写真を削除する', (s) => s.remove()],
  ['画面を閉じる', (s) => s.close()],
];
for (const [name, run] of ADD_AFTER) {
  test(`追加・残す：INSERT が確定した後に例外 → ${name} → 記録の写真が残る`, async () => {
    const s = await picked(mountAdd);
    failWrite(s, INSERT, { commit: true });
    await s.save();
    deepEqual(await rows(s), [OTHER, copyName(5000)]);
    await run(s);
    await s.close();
    ok(has(copyName(5000)), '記録の写真');
    untouched();
  });
}

test('編集・残す：保存の途中で離れ、UPDATE が確定してから例外 → 記録の写真が残る', async () => {
  const s = await picked(mountEdit);
  const hold = holdWrite(s, PHOTO_WRITE);
  await s.save();
  ok(hold.state.reached);
  await s.close();
  await s.act(() => hold.release('commitThrow'));
  equal(await imageOf(s, s.id), copyName(5000));
  ok(has(copyName(5000)), '記録の写真');
  untouched();
});

test('追加・残す：保存の途中で離れ、INSERT が確定してから例外 → 記録の写真が残る', async () => {
  const s = await picked(mountAdd);
  const hold = holdWrite(s, INSERT);
  await s.save();
  ok(hold.state.reached);
  equal(await s.leave(), false, '保存の途中は素通し');
  await s.close();
  await s.act(() => hold.release('commitThrow'));
  deepEqual(await rows(s), [OTHER, copyName(5000)]);
  ok(has(copyName(5000)), '記録の写真');
  untouched();
});

/** 記録の編集で、元の写真を指す記録がもう1件ある（名前の大小・古いコンテナのパスの違いも同じ写真） */
const SHARED = [
  ['同じ URI', ORIG],
  ['古いコンテナのパス', `${OLD_DOCS}photos/222.jpg`],
  ['名前の大文字小文字が違う', `${DOCS}photos/222.JPG`],
];
for (const [name, uri] of SHARED) {
  test(`編集・残す：ほかの記録が${name}で指す → 差し替えの保存で元の写真が残る`, async () => {
    const s = await picked(mountEdit, { others: [uri] });
    await s.save();
    equal(await imageOf(s, s.id), copyName(5000));
    equal(world.backs, 1);
    ok(has(ORIG), 'ほかの記録の写真');
    ok(has(copyName(5000)));
    untouched();
  });
  test(`編集・残す：ほかの記録が${name}で指す → 記録の削除で写真が残り、下書きは消える`, async () => {
    const s = await picked(mountEdit, { others: [uri] });
    await s.deleteRecord();
    await s.close();
    equal(await imageOf(s, s.id), undefined);
    equal(world.backs, 1);
    ok(has(ORIG), 'ほかの記録の写真');
    ok(!has(copyName(5000)), '下書き');
    untouched();
  });
}

test('追加・残す：ほかの記録が同じ名前を（古いコンテナのパス・大文字で）指す → 保存の失敗の後に閉じても残る', async () => {
  const s = await picked(mountAdd, { others: [`${OLD_DOCS}photos/5000.JPG`] });
  failWrite(s, INSERT, { commit: false });
  await s.save();
  await s.close();
  ok(has(copyName(5000)));
  untouched();
});

test('編集・残す：DB を読めない → 差し替えの保存の元の写真が残る・戻り方は変わらない', async () => {
  const s = await picked(mountEdit);
  failRead(s);
  await s.save();
  equal(world.backs, 1);
  ok(has(ORIG) && has(copyName(5000)));
  untouched();
});
test('編集・残す：DB を読めない → 記録の削除で写真も下書きも残る・戻り方は変わらない', async () => {
  const s = await picked(mountEdit);
  failRead(s);
  await s.deleteRecord();
  equal(world.backs, 1);
  ok(has(ORIG) && has(copyName(5000)));
  untouched();
});
for (const [label, mount] of [['編集', mountEdit], ['追加', mountAdd]]) {
  test(`${label}・残す：DB を読めない → 下書きの削除・差し替え・閉じる、のどれでも残る`, async () => {
    const s = await picked(mount);
    failRead(s);
    await s.pick();
    await s.remove();
    await s.pick();
    await s.close();
    for (const n of [5000, 5001, 5002]) ok(has(copyName(n)), String(n));
    deepEqual(world.deletes, []);
    untouched();
  });

  test(`${label}・残す：写真を選んだ後、メモと金額を打って何度も描き直しても、下書きが残る`, async () => {
    const s = await picked(mount);
    for (const v of ['1', '12', '123', 'a', 'ab']) {
      await s.memo(v);
      await s.amount(String(v.length + 1));
    }
    equal(s.ui.memoValue, 'ab', '描き直している');
    ok(has(copyName(5000)));
    deepEqual(world.deletes, []);
    await s.save();
    ok((await rows(s)).includes(copyName(5000)));
    ok(has(copyName(5000)));
    untouched();
  });
}

test('編集・残す：photos/ の外を指す記録の写真は、差し替えの保存で消さない', async () => {
  const outside = `${DOCS}other/333.jpg`;
  const s = await picked(mountEdit, { image: outside });
  await s.save();
  equal(world.backs, 1);
  ok(has(outside));
  untouched();
});
test('編集・残す：photos/ の外を指す記録の写真は、記録の削除で消さない', async () => {
  const outside = `${DOCS}other/333.jpg`;
  const s = await mountEdit({ image: outside });
  await s.deleteRecord();
  equal(world.backs, 1);
  ok(has(outside));
  untouched();
});

test('編集・残す：写真の書き込みを止めたまま閉じる → 書き込みが確定 → 写真が残る', async () => {
  const s = await picked(mountEdit);
  const hold = holdWrite(s, PHOTO_WRITE);
  await s.save();
  ok(hold.state.reached);
  await s.close();
  await s.act(() => hold.release('ok'));
  equal(await imageOf(s, s.id), copyName(5000));
  ok(has(copyName(5000)));
  untouched();
});
test('追加・残す：INSERT を止めたまま閉じる → 書き込みが確定 → 写真が残る', async () => {
  const s = await picked(mountAdd);
  const hold = holdWrite(s, INSERT);
  await s.save();
  ok(hold.state.reached);
  await s.close();
  await s.act(() => hold.release('ok'));
  deepEqual(await rows(s), [OTHER, copyName(5000)]);
  ok(has(copyName(5000)));
  untouched();
});
for (const commit of [false, true]) {
  test(`編集・残す：写真は書けて、続くメモの書き込みが失敗（確定 ${commit}）→ 閉じる → 新しい写真が残る`, async () => {
    const s = await picked(mountEdit);
    await s.memo('m');
    failWrite(s, MEMO_WRITE, { commit });
    await s.save();
    equal(world.alerts.at(-1).title, 'itemEdit.alert.saveFailed.title');
    await s.close();
    equal(await imageOf(s, s.id), copyName(5000));
    ok(has(copyName(5000)));
    untouched();
  });
}

/* 片付けの読み取り・消す処理を止めている間に「保存」を押す */
for (const [label, mount] of [['編集', mountEdit], ['追加', mountAdd]]) {
  test(`${label}・残す：差し替えの片付けを止めて「保存」→ 記録が指す写真が残る`, async () => {
    const s = await picked(mount);
    const read = holdRead(s);
    const del = deferred();
    world.deleteHold = del.promise;
    await s.pick();
    await s.save();
    await s.act(() => {
      read.release();
      del.resolve();
    });
    await s.close();
    const saved = (await rows(s)).filter((u) => u !== OTHER);
    equal(saved.length, 1);
    ok(has(saved[0]), `記録が指す写真：${saved[0]}`);
    untouched();
  });
}

test('編集・残す：写しを止めたまま「保存」（書き込み中に写し終わる）→ 記録が指す写真が残り、使わない写しは残らない', async () => {
  const s = await picked(mountEdit);
  const copy = deferred();
  world.copyHold = copy.promise;
  await s.pick();
  const hold = holdWrite(s, PHOTO_WRITE);
  await s.save();
  ok(hold.state.reached);
  await s.act(() => copy.resolve());
  await s.act(() => hold.release('ok'));
  await s.close();
  equal(await imageOf(s, s.id), copyName(5000));
  ok(has(copyName(5000)), '記録が指す写真');
  ok(!has(copyName(5001)), '使わない写し');
  untouched();
});
test('追加・残す：写しを止めたまま「保存」（書き込み中に写し終わる）→ 記録が指す写真が残り、使わない写しは残らない', async () => {
  const s = await picked(mountAdd);
  const copy = deferred();
  world.copyHold = copy.promise;
  await s.pick();
  const hold = holdWrite(s, INSERT);
  await s.save();
  ok(hold.state.reached);
  await s.act(() => copy.resolve());
  await s.act(() => hold.release('ok'));
  await s.close();
  deepEqual(await rows(s), [OTHER, copyName(5000)]);
  ok(has(copyName(5000)), '記録が指す写真');
  ok(!has(copyName(5001)), '使わない写し');
  untouched();
});
for (const [label, mount, pattern] of [['編集', mountEdit, PHOTO_WRITE], ['追加', mountAdd, INSERT]]) {
  test(`${label}・消す：写しを止めたまま「保存」→ 書き込み中に写し終わり、書き込みが失敗 → 閉じると下書きも遅れた写しも残らない`, async () => {
    const s = await picked(mount);
    const copy = deferred();
    world.copyHold = copy.promise;
    await s.pick();
    const hold = holdWrite(s, pattern);
    await s.save();
    ok(hold.state.reached);
    await s.act(() => copy.resolve());
    await s.act(() => hold.release('fail'));
    equal(s.ui.shown, copyName(5000), '保存に使った下書きが出たまま');
    await s.close();
    ok(!has(copyName(5000)), '下書き');
    ok(!has(copyName(5001)), '遅れた写し');
    untouched();
  });
}
test('追加・残す：写しを止めたまま保存が終わり、閉じる前に写し終わる → 使わない写しは残らない', async () => {
  const s = await picked(mountAdd);
  const copy = deferred();
  world.copyHold = copy.promise;
  await s.pick();
  await s.save();
  equal(world.backs, 1);
  await s.act(() => copy.resolve());
  await s.close();
  ok(has(copyName(5000)));
  ok(!has(copyName(5001)), '使わない写し');
  untouched();
});
for (const [label, mount] of [['編集', mountEdit], ['追加', mountAdd]]) {
  test(`${label}・消す：写しを止めたまま閉じる → 写し終わっても残らない`, async () => {
    const s = await mount();
    const copy = deferred();
    world.copyHold = copy.promise;
    await s.pick();
    await s.close();
    await s.act(() => copy.resolve());
    deepEqual(world.copies, [copyName(5000)]);
    ok(!has(copyName(5000)));
    untouched();
  });
}

/* ═════════════ 消す側 ═════════════ */

for (const [label, mount, pattern] of [['編集', mountEdit, PHOTO_WRITE], ['追加', mountAdd, INSERT]]) {
  test(`${label}・消す：保存されなかった後に破棄して離れる → 下書きが消える`, async () => {
    const s = await picked(mount);
    failWrite(s, pattern, { commit: false });
    await s.save();
    equal(await s.leave(), true);
    await s.close();
    ok(!has(copyName(5000)));
    untouched();
  });
  test(`${label}・消す：保存されなかった後に画面を閉じる → 下書きが消える`, async () => {
    const s = await picked(mount);
    failWrite(s, pattern, { commit: false });
    await s.save();
    ok(has(copyName(5000)), '閉じるまでは下書き');
    await s.close();
    ok(!has(copyName(5000)));
    untouched();
  });
  test(`${label}・消す：下書きの差し替え → 古い方が消える。写真の削除 → 消える（撮影でも同じ）`, async () => {
    const s = await picked(mount);
    await s.take();
    ok(!has(copyName(5000)), '古い下書き');
    ok(has(copyName(5001)));
    equal(s.ui.shown, copyName(5001));
    await s.remove();
    ok(!has(copyName(5001)), '削除した下書き');
    untouched();
  });
  test(`${label}・消す：保存せずに画面を閉じる → 下書きが消える`, async () => {
    const s = await picked(mount);
    await s.close();
    ok(!has(copyName(5000)));
    untouched();
  });
  test(`${label}・消す：書き込みを止めたまま閉じる → 書き込みが失敗 → 新しい写真が消える`, async () => {
    const s = await picked(mount);
    const hold = holdWrite(s, pattern);
    await s.save();
    ok(hold.state.reached);
    await s.close();
    ok(has(copyName(5000)), '書き込みの間は消さない');
    await s.act(() => hold.release('fail'));
    ok(!has(copyName(5000)));
    equal(world.alerts.length, 1, '知らせは出る');
    untouched();
  });
}

test('編集・消す：下タブの破棄 → 下書きが消えて、元の写真は残る', async () => {
  const s = await picked(mountEdit);
  await s.tabDiscard();
  ok(!has(copyName(5000)));
  ok(has(ORIG));
  untouched();
});
test('編集・消す：書き込みが失敗して画面に残る → もう一度保存でき、元の写真が消える', async () => {
  const s = await picked(mountEdit);
  failWrite(s, PHOTO_WRITE, { commit: false });
  await s.save();
  s.db.runAsync = s.real.runAsync;
  await s.save();
  await s.close();
  equal(await imageOf(s, s.id), copyName(5000));
  ok(has(copyName(5000)));
  ok(!has(ORIG));
  untouched();
});
for (const [name, uri] of [['今のパス', ORIG], ['古いコンテナのパス', `${OLD_DOCS}photos/222.jpg`]]) {
  test(`編集・消す：差し替えの保存の後、元の写真（${name}で保存）が消える`, async () => {
    const s = await picked(mountEdit, { image: uri });
    await s.save();
    await s.close();
    equal(world.backs, 1);
    ok(!has(ORIG), '元の写真');
    ok(has(copyName(5000)));
    untouched();
  });
}
test('編集・消す：写真を削除して保存 → 元の写真が消える', async () => {
  const s = await mountEdit();
  await s.remove();
  await s.save();
  equal(await imageOf(s, s.id), null);
  ok(!has(ORIG));
  untouched();
});
test('編集・消す：記録の削除 → その記録の写真と下書きが消える', async () => {
  const s = await picked(mountEdit);
  await s.deleteRecord();
  equal(world.backs, 1);
  ok(!has(ORIG), '記録の写真');
  ok(!has(copyName(5000)), '下書き');
  untouched();
});

/* ───────────── 選び直し・削除・破棄の直後（描き直す前）に、前の描画の「保存」が動く ───────────── */

/**
 * `change` の後、描き直す前に、前の描画の「保存」を呼ぶ。片付けの DB の読み取りは（保存より前の中身を読んだ所で）止め、保存を先に終わらせてから進める。
 * `saveNow` は今描かれている押し手を返す（呼ぶ時点で同じ物＝描き直していない事を確かめる）
 */
async function staleSave(s, saveNow, change) {
  const stale = saveNow();
  const read = holdRead(s);
  await s.act(async () => {
    change();
    await flush();
    equal(saveNow(), stale, '描き直す前');
    stale();
    await flush();
  });
  await s.act(() => read.release());
  await s.close();
}
const editSave = (s) => () => s.ui.press.get('itemEdit.save.action');
const addSave = (s) => () => s.ui.primary;
const added = async (s) => (await rows(s)).filter((u) => u !== OTHER);

test('編集・前の「保存」：下書きを選び直した直後 → 新しい写真が保存され、ファイルが在る', async () => {
  const s = await picked(mountEdit);
  await staleSave(s, editSave(s), () => void s.ui.pick());
  equal(await imageOf(s, s.id), copyName(5001));
  ok(has(copyName(5001)), '記録が指す写真');
  ok(!has(copyName(5000)) && !has(ORIG), '前の下書きと元の写真');
  untouched();
});
test('編集・前の「保存」：元の写真から初めて選んだ直後 → 新しい写真が保存される', async () => {
  const s = await mountEdit();
  const stale = editSave(s)();
  await s.act(async () => {
    void s.ui.pick();
    await flush();
    equal(editSave(s)(), stale, '描き直す前');
    stale();
  });
  await s.close();
  equal(await imageOf(s, s.id), copyName(5000));
  ok(has(copyName(5000)));
  ok(!has(ORIG));
  untouched();
});
test('編集・前の「保存」：下書きを削除した直後 → 写真なしで保存される', async () => {
  const s = await picked(mountEdit);
  await staleSave(s, editSave(s), () => void s.ui.remove());
  equal(await imageOf(s, s.id), null);
  ok(!has(copyName(5000)) && !has(ORIG));
  untouched();
});
test('編集・前の「保存」：元の写真を削除した直後 → 写真なしで保存される', async () => {
  const s = await mountEdit();
  await staleSave(s, editSave(s), () => void s.ui.remove());
  equal(await imageOf(s, s.id), null);
  ok(!has(ORIG));
  untouched();
});
test('編集・前の「保存」：下書きを破棄した直後 → 記録は元の写真のままで、ファイルが在る', async () => {
  const s = await picked(mountEdit);
  await staleSave(s, editSave(s), () => s.discard());
  equal(await imageOf(s, s.id), ORIG);
  ok(has(ORIG), '元の写真');
  ok(!has(copyName(5000)), '下書き');
  untouched();
});
test('追加・前の「保存」：下書きを選び直した直後 → 新しい写真が保存され、ファイルが在る', async () => {
  const s = await picked(mountAdd);
  await staleSave(s, addSave(s), () => void s.ui.pick());
  deepEqual(await added(s), [copyName(5001)]);
  ok(has(copyName(5001)), '記録が指す写真');
  ok(!has(copyName(5000)), '前の下書き');
  untouched();
});
test('追加・前の「保存」：初めて選んだ直後 → その写真が保存される', async () => {
  const s = await mountAdd();
  const stale = addSave(s)();
  await s.act(async () => {
    void s.ui.pick();
    await flush();
    equal(addSave(s)(), stale, '描き直す前');
    stale();
  });
  await s.close();
  deepEqual(await added(s), [copyName(5000)]);
  ok(has(copyName(5000)));
  untouched();
});
test('追加・前の「保存」：下書きを削除した直後 → 写真なしで保存される', async () => {
  const s = await picked(mountAdd);
  await staleSave(s, addSave(s), () => void s.ui.remove());
  deepEqual(await added(s), [null]);
  ok(!has(copyName(5000)));
  untouched();
});

test('構文：記録の編集の下書きの写真は、描画の値と同期の値（draftPhotoRef）を1つの関数で一緒に替える', () => {
  const source = readFileSync(new URL('../app/(tabs)/(records)/history/item-edit.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  equal(source.split('setDraftPhotoUri(').length - 1, 1, '直に呼ぶのはまとめた関数の中の1か所だけ');
  ok(/const setDraftPhoto = useCallback\(\(uri: string \| null\) => \{\s*draftPhotoRef\.current = uri;\s*setDraftPhotoUri\(uri\);\s*\}, \[\]\);/.test(source));
  equal(source.split('setDraftPhoto(').length - 1, 4, '読み込み・破棄・採用・削除');
  equal(source.split('draftPhotoRef.current =').length - 1, 1);
});

/* ═════════════ 独立検品の残り（2026-12-24） ═════════════ */

for (const [label, mount] of [['編集', mountEdit], ['追加', mountAdd]]) {
  test(`${label}・残す：DB の接続の物が替わって描き直しても下書きが残る。閉じる時は新しい接続で確かめて消す`, async () => {
    const s = await picked(mount);
    s.w.db = { ...s.real };
    await s.memo('m');
    ok(has(copyName(5000)), '下書き');
    deepEqual(world.deletes, []);
    // 古い接続は読めなくする：古い接続で確かめると「残す」になり、下の確かめが落ちる
    failRead(s);
    await s.close();
    ok(!has(copyName(5000)), '閉じた後の下書き');
    untouched();
  });
}

test('追加・残す：保存を押した後、描き直す前の「削除」は効かない（保存に失敗しても表示と下書きが一致する）', async () => {
  const s = await picked(mountAdd);
  const oldRemove = s.ui.remove;
  const hold = holdWrite(s, INSERT);
  await s.save();
  ok(hold.state.reached);
  await s.act(() => void oldRemove());
  await s.act(() => hold.release('fail'));
  s.ui.shown = undefined;
  await s.memo('m');
  equal(s.ui.shown, copyName(5000), '削除していない写真が出ている');
  s.db.runAsync = s.real.runAsync;
  await s.save();
  deepEqual(await rows(s), [OTHER, copyName(5000)]);
  ok(has(copyName(5000)));
  untouched();
});
for (const [name, key] of [['写真を選ぶ', 'pick'], ['写真を撮る', 'take']]) {
  test(`追加・残す：保存を押した後、描き直す前の「${name}」は写しを作らない`, async () => {
    const s = await picked(mountAdd);
    const old = s.ui[key];
    const hold = holdWrite(s, INSERT);
    await s.save();
    ok(hold.state.reached);
    await s.act(() => void old());
    equal(world.copies.length, 1);
    await s.act(() => hold.release('ok'));
    deepEqual(await rows(s), [OTHER, copyName(5000)]);
    ok(has(copyName(5000)));
    untouched();
  });
}

test('編集・残す：写真の UPDATE が例外で終わった時は（確定していても）、元の写真に触らない', async () => {
  const s = await picked(mountEdit);
  failWrite(s, PHOTO_WRITE, { commit: true });
  await s.save();
  await s.leave();
  await s.close();
  ok(has(ORIG), '元の写真');
  ok(has(copyName(5000)), '記録の写真');
  untouched();
});

test('編集・残す：保存の途中の下タブの破棄は何もしない（書き込みに失敗した後、下書きとメモが残り、もう一度保存できる）', async () => {
  const s = await picked(mountEdit);
  await s.memo('m');
  const hold = holdWrite(s, PHOTO_WRITE);
  await s.save();
  ok(hold.state.reached);
  await s.tabDiscard();
  await s.act(() => hold.release('fail'));
  s.ui.shown = undefined;
  await s.amount('2');
  equal(s.ui.shown, copyName(5000), '下書き');
  equal(s.ui.memoValue, 'm');
  s.db.runAsync = s.real.runAsync;
  await s.save();
  equal(await imageOf(s, s.id), copyName(5000));
  ok(has(copyName(5000)));
  untouched();
});

/* ═════════════ カメラを許可していない時の案内 ═════════════ */

for (const [label, mount] of [['編集', mountEdit], ['追加', mountAdd]]) {
  for (const canAskAgain of [true, false]) {
    test(`${label}・カメラの不許可（もう一度聞ける=${canAskAgain}）：案内を出し、カメラは開かない`, async () => {
      const s = await mount();
      world.permission = { granted: false, canAskAgain };
      const before = world.alerts.length;
      await s.take();
      equal(world.alerts.length, before + 1, '案内は1つ');
      const alert = world.alerts[before];
      deepEqual([alert.title, alert.body], ['home.alert.cameraDenied.title', 'home.alert.cameraDenied.body']);
      equal(alert.buttons[0].style, canAskAgain ? undefined : 'cancel', '「あとで」は取り消しの形');
      deepEqual(
        alert.buttons.map((b) => b.text),
        canAskAgain ? ['common.ok'] : ['home.alert.cameraDenied.later', 'home.alert.cameraDenied.openSettings'],
      );
      equal(world.launched ?? 0, 0);
      deepEqual(world.copies, []);
      await s.act(() => alert.buttons.at(-1).onPress?.());
      equal(world.settings ?? 0, canAskAgain ? 0 : 1, '設定アプリへ');
    });
  }
  test(`${label}・カメラを許可している：案内は出ず、撮った写真を採る`, async () => {
    const s = await mount();
    const before = world.alerts.length;
    await s.take();
    equal(world.alerts.length, before);
    equal(world.launched, 1);
    equal(world.copies.length, 1);
  });
}

test('編集・保存の途中は「撮る」を押しても権限を聞かない', async () => {
  const s = await mountEdit();
  await s.memo('m');
  const hold = holdWrite(s, MEMO_WRITE);
  await s.save();
  ok(hold.state.reached, '保存の途中');
  await s.take();
  deepEqual([world.asked ?? 0, world.launched ?? 0], [0, 0]);
  await s.act(() => hold.release('ok'));
});

test('配線：カメラの不許可の案内は、ホーム・記録の編集・記録の追加が同じ部品を通る', () => {
  for (const path of ['../app/(tabs)/index.tsx', '../app/(tabs)/(records)/history/item-edit.tsx', '../app/trip-record-add.tsx']) {
    const source = readFileSync(new URL(path, import.meta.url), 'utf8');
    equal(source.split('showCameraDeniedAlert(t, perm.canAskAgain)').length - 1, 1, path);
    ok(!source.includes("t('home.alert.cameraDenied."), path);
  }
});
