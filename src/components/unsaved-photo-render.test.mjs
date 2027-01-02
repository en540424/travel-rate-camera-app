/**
 * H-X66：保存されなかった記録のために写した写真を消す。
 * 画面の**本物のソース**の保存の関数を動かす。換算の画面（`converter.tsx`）は描いてボタンを押す。ホーム（`index.tsx`）は大きいので、
 * 構文木で `handleSaveCandidate`・`doSaveCandidate` を切り出し、使っている名前を渡して動かす（式を試験に写さない）。
 * `addEntry` は本物（`use-history.ts` → `saveHistoryEntry` → node:sqlite）。偽物はファイル・Alert・Haptics・購入の状態・store・表示の部品だけ。
 * 保存中の印は知らせ・上限のシートとの順で確かめる。再描画の見え方と実機のファイルは確かめない（TEST_CHECKLIST）。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { beforeEach, test } from 'node:test';

import { React, h, host, load, render } from '../../tools/test-helpers/mini-render.mjs';

globalThis.__DEV__ = false;
register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { openExpoSqliteCompat } = await import('../../tools/store-assets/engine/fixtures/expo-sqlite-node.mjs');
const { loadUseHistory } = await import('../../tools/test-helpers/hook-slice-w07.mjs');
const { migrateDatabase } = await import('../db/schema.ts');
const T = await import('../db/queries/trips.ts');
const historyQueries = await import('../db/queries/history.ts');
const saveFlow = await import('../db/queries/history-save-flow.ts');
const tripCoverConfig = await import('../config/trip-cover.ts');
const limits = await import('../config/limits.ts');
const currencies = await import('../constants/currencies.ts');
const homeCore = await import('../utils/home-currency-core.ts');
const saveFailure = await import('../utils/save-failure-core.ts');
const saveValues = await import('../utils/save-values-core.ts');
const savePhotoState = await import('../utils/save-photo-state.ts');
const decimalInput = await import('../utils/decimal-input.ts');
const budgetCore = await import('../utils/budget-core.ts');
const tripRateCore = await import('../lib/fx/trip-rate-core.ts');
const clockCore = await import('../lib/fx/trip-rate-clock-core.ts');
const resolveCore = await import('../utils/resolve-image-uri-core.ts');
const photoNames = await import('../lib/hard-delete/photo-names-core.ts');
const ts = (await import('typescript')).default;

const DOCS = 'file:///var/mobile/Containers/Data/Application/NEW/Documents/';
const SOURCE = 'file:///var/mobile/Containers/Data/Application/NEW/Library/Caches/ImagePicker/pick.jpg';
const OTHER = `${DOCS}photos/111.jpg`;
const copyName = (n) => `${DOCS}photos/${n}.jpg`;

let world;
const realNow = Date.now;
const realWarn = console.warn;
const realError = console.error;
beforeEach(() => {
  world = {
    files: new Map([[SOURCE, 'picked'], [OTHER, 'other']]),
    now: 5000,
    copies: [],
    deletes: [],
    alerts: [],
    warns: [],
    sheet: false,
    busyFlag: false,
    platform: 'ios',
  };
  Date.now = () => world.now;
  console.warn = (...args) => world.warns.push(args);
  console.error = (...args) => world.warns.push(args);
});
test.afterEach(() => {
  Date.now = realNow;
  console.warn = realWarn;
  console.error = realError;
});

const fileSystem = {
  documentDirectory: DOCS,
  makeDirectoryAsync: async () => {},
  copyAsync: async ({ from, to }) => {
    if (world.copyFail) throw new Error('copy failed');
    ok(world.files.has(from), `写し元が無い：${from}`);
    world.files.set(to, world.files.get(from));
    world.copies.push(to);
    world.now += 1;
  },
  deleteAsync: async (uri) => {
    world.deletes.push(uri);
    if (world.deleteHold) await world.deleteHold;
    if (world.deleteFail) throw new Error('delete failed');
    world.files.delete(uri);
  },
};
const Alert = { alert: (title, body) => world.alerts.push({ title, body }) };
const haptics = { notificationAsync: async () => {}, NotificationFeedbackType: { Success: 'success' } };
const t = (key) => key;

/** 画面が使う片付けの hook（本物の TS）。直す前のソースは読みに来ないので、ここは呼ばれない */
function loadDiscardHook(db) {
  const reactNative = { Platform: { get OS() { return world.platform; } } };
  return load('hooks/use-discard-unsaved-photo.ts', {
    'expo-sqlite': { useSQLiteContext: () => db },
    'expo-file-system/legacy': fileSystem,
    '@/db/queries/trip-cover': load('db/queries/trip-cover.ts', { '@/config/trip-cover': tripCoverConfig, '@/db/queries/history': historyQueries }),
    '@/utils/resolve-image-uri': load('utils/resolve-image-uri.ts', {
      'expo-file-system/legacy': fileSystem,
      'react-native': reactNative,
      './resolve-image-uri-core': resolveCore,
    }),
    '@/utils/unsaved-photo-core': load('utils/unsaved-photo-core.ts', { '@/lib/hard-delete/photo-names-core': photoNames }),
  });
}

/** 本物の DB。`w.db` の文を試験ごとに差し替えられる */
async function openDb() {
  const real = openExpoSqliteCompat(':memory:');
  await migrateDatabase(real);
  const tripId = await T.insertTrip(real, { name: 't', budget_jpy: 0, base_currency: 'USD', target_currency: 'JPY', manual_rate: 150 });
  await insertRow(real, tripId, OTHER);
  const db = { ...real };
  return { real, db, tripId, activeTrip: await T.getTripById(real, tripId) };
}
function insertRow(db, tripId, imageUri = null) {
  return db.runAsync(
    "INSERT INTO conversion_history (currency, foreign_amount, jpy_amount, rate_used, trip_id, image_uri) VALUES ('USD', 1, 150, 150, ?, ?)",
    tripId,
    imageUri,
  );
}
const rows = async (w) => (await w.real.getAllAsync('SELECT image_uri FROM conversion_history ORDER BY id')).map((r) => r.image_uri);
const files = () => [...world.files.keys()].sort();
const UNTOUCHED = [SOURCE, OTHER].sort();
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
function deferred() {
  let resolve;
  const promise = new Promise((r) => (resolve = r));
  return { promise, resolve };
}

/* ───────────── 換算の画面（描いて押す） ───────────── */

async function mountConverter({ photo = true } = {}) {
  const w = await openDb();
  const press = new Map();
  const ui = {};
  const text = (node) => (Array.isArray(node) ? node.map(text).join('') : typeof node === 'string' ? node : node?.props ? text(node.props.children) : '');
  const rn = {
    Alert,
    Platform: { get OS() { return world.platform; } },
    View: host('view'),
    ScrollView: host('scroll'),
    Pressable: ({ children, onPress }) => {
      const shown = typeof children === 'function' ? children({ pressed: false }) : children;
      press.set(text(shown), onPress);
      return h('btn', null, shown);
    },
    TextInput: ({ value, onChangeText }) => {
      Object.assign(ui, { value, onChangeText });
      return null;
    },
    StyleSheet: { create: (o) => o, hairlineWidth: 1 },
  };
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
  const stubs = {
    'expo-file-system/legacy': fileSystem,
    'expo-image': { Image: () => null },
    'expo-image-picker': { launchImageLibraryAsync: async () => ({ canceled: false, assets: [{ uri: SOURCE }] }) },
    'expo-router': { router: { push() {}, navigate() {} } },
    'expo-haptics': haptics,
    'react-native': rn,
    'react-native-safe-area-context': { SafeAreaView: host('safe') },
    '@/components/themed-text': { ThemedText: host('text') }, '@/components/ui/LineIcon': { LineIcon: () => null },
    '@/components/domain': { CurrencyFlagImage: () => null },
    '@/components/domain/SaveLimitSheet': {
      SaveLimitSheet: ({ visible }) => {
        world.sheet = visible;
        return null;
      },
    },
    '@/components/ui': {
      LineIcon: () => null,
      EmptyState: () => null,
      PrimaryButton: ({ onPress, disabled, loading }) => {
        Object.assign(ui, { save: onPress, disabled, loading });
        return null;
      },
    },
    '@/components/number-input-error': { NumberInputError: () => null },
    '@/constants/currencies': currencies,
    '@/config/limits': limits,
    '@/hooks/use-history': {
      useHistory: () => {
        w.history = realHistory.useHistory();
        return w.history;
      },
    },
    '@/hooks/use-purchases': { useIsPro: () => false },
    '@/hooks/use-rates': { useRates: () => ({ rates: {} }) },
    '@/hooks/use-trips': { useTrips: () => ({ activeTrip: w.activeTrip }) },
    '@/stores/settings-store': { useSettingsStore: () => ({ setPendingCameraAmount() {} }) },
    '@/theme/tokens': load('theme/tokens.ts'),
    '@/config/trip-colors': load('config/trip-colors.ts'),
    '@/hooks/use-rate-labels': { useRateLabels: () => ({}) },
    '@/utils/format': {
      amountInputDecimals: () => 2,
      amountKeyboard: () => ({ keyboardType: 'decimal-pad' }),
      amountTextForInput: String,
      formatForeign: String,
      formatHomeAmount: String,
      formatTripRate: String,
      homeSymbol: String,
    },
    '@/i18n': { useT: () => t },
    '@/utils/home-currency-core': homeCore,
    '@/utils/save-failure-core': saveFailure,
    '@/hooks/use-resolved-trip-rate': {
      useResolvedTripRate: (trip) => React.useMemo(() => clockCore.resolveForRender(trip, new Date(), false), [trip]),
    },
    '@/hooks/use-active-trip-rate': {
      useActiveTripRate: (trip) => React.useMemo(() => clockCore.resolveForRender(trip, new Date(), false), [trip]),
    },
    '@/lib/fx/trip-rate-core': tripRateCore,
    '@/utils/save-values-core': saveValues,
    '@/i18n/device-number-format': { deviceDecimalSeparator: () => '.' },
    '@/utils/decimal-input': decimalInput,
    '@/hooks/use-amount-input-guard': { useAmountInputGuard: () => ({}) },
    get '@/hooks/use-discard-unsaved-photo'() {
      return loadDiscardHook(w.db);
    },
  };
  const Screen = load('app/(tabs)/converter.tsx', stubs).default;
  const view = await render(h(Screen));
  const act = (run) =>
    view.act(async () => {
      await run();
      await flush();
    });
  await act(() => ui.onChangeText('10'));
  if (photo) await act(() => press.get('converter.image.add')());
  return {
    ...w,
    w,
    act,
    press: () => act(() => void ui.save()),
    selected: () => press.has('converter.image.remove') && view.text().includes('converter.image.remove'),
    amount: () => ui.value,
    saving: () => ui.loading === true,
    keptInput: () => ui.value === '10' && (!photo || view.text().includes('converter.image.remove')),
    addEntry: (...args) => w.history.addEntry(...args),
    failBody: 'converter.alert.saveFailed.body',
  };
}

/* ───────────── ホーム（保存の関数を切り出す） ───────────── */

const INDEX_SRC = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');
const INDEX_AST = ts.createSourceFile('index.tsx', INDEX_SRC, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TSX);
function findAll(pred, root = INDEX_AST) {
  const out = [];
  const visit = (n) => {
    if (pred(n)) out.push(n);
    ts.forEachChild(n, visit);
  };
  visit(root);
  return out;
}
const functionText = (name) => findAll((n) => ts.isFunctionDeclaration(n) && n.name?.text === name)[0].getText(INDEX_AST);
const discardDecl = findAll((n) => ts.isVariableDeclaration(n) && n.name.getText(INDEX_AST) === 'discardUnsavedPhoto')[0];

async function mountHome({ photo = true } = {}) {
  const w = await openDb();
  const history = await loadUseHistory({ db: w.db, isPro: false, activeTrip: w.activeTrip });
  const addEntry = history.render().addEntry;
  const input = { nativeAmount: '10', memo: 'メモ', savePhoto: photo ? savePhotoState.captureFirstScanPhoto(savePhotoState.EMPTY_SAVE_PHOTO_STATE, SOURCE) : savePhotoState.EMPTY_SAVE_PHOTO_STATE };
  const noop = () => {};
  const scope = {
    require: (name) => {
      if (name === 'expo-file-system/legacy') return fileSystem;
      if (name === 'expo-haptics') return haptics;
      throw new Error(`代役の無い import：${name}`);
    },
    canSave: true,
    activeTrip: w.activeTrip,
    savingRef: { current: false },
    setIsSaving: (v) => (world.busyFlag = v),
    setShowSaveLimitSheet: (v) => (world.sheet = v),
    canSaveEntry: limits.canSaveEntry,
    isPro: false,
    totalCount: 0,
    resolved: clockCore.resolveForRender(w.activeTrip, new Date(), false),
    foreignAmount: 10,
    jpyAmount: 1500,
    nativeHomeSaveValuesResolved: saveValues.nativeHomeSaveValuesResolved,
    Alert,
    t,
    photoUriToSave: savePhotoState.photoUriToSave,
    savePhoto: input.savePhoto,
    Platform: { get OS() { return world.platform; } },
    memo: input.memo,
    addEntry,
    saveAsPurchased: false,
    saveCategory: null,
    pickSaveFailureMessage: saveFailure.pickSaveFailureMessage,
    setToastMessage: noop,
    setToastCaption: noop,
    setNativeAmount: (v) => (input.nativeAmount = v),
    setMemo: (v) => (input.memo = v),
    setSaveCategory: noop,
    setAddedMemoEntries: noop,
    setOcrResult: noop,
    startMemoTranslation: noop,
    setCameraLive: noop,
    setOcrRawExpanded: noop,
    setSavePhoto: (v) => (input.savePhoto = v),
    EMPTY_SAVE_PHOTO_STATE: savePhotoState.EMPTY_SAVE_PHOTO_STATE,
    photoSessionRef: { current: 0 },
    setPhotoSession: noop,
    lastScannedPhotoUriRef: { current: null },
    setOcrResultCandidate: noop,
    setPhotoPreviewVisible: noop,
    setSaveAsPurchased: noop,
    setShowManualInput: noop,
  };
  if (discardDecl) scope.useDiscardUnsavedPhoto = loadDiscardHook(w.db).useDiscardUnsavedPhoto;
  const code = ts.transpileModule(
    `${discardDecl ? `const ${discardDecl.getText(INDEX_AST)};` : ''}\n${functionText('handleSaveCandidate')}\n${functionText('doSaveCandidate')}\nreturn handleSaveCandidate;`,
    { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } },
  ).outputText;
  const handleSave = new Function('scope', `with (scope) {\n${code}\n}`)(scope);
  return {
    ...w,
    w,
    act: async (run) => {
      await run();
      await flush();
    },
    press: async () => {
      void handleSave();
      for (let i = 0; i < 5; i++) await flush();
    },
    saving: () => world.busyFlag === true,
    keptInput: () => input.nativeAmount === '10' && input.memo === 'メモ' && input.savePhoto.pendingPhotoUri === (photo ? SOURCE : null),
    addEntry,
    failBody: 'home.alert.saveFailed.body',
  };
}

/* ───────────── 両方の画面で同じ事を確かめる ───────────── */

const SCREENS = [['換算の画面', mountConverter], ['ホーム', mountHome]];

async function fillToLimit(s) {
  for (let i = 1; i < limits.FREE_LIMITS.saves; i++) await insertRow(s.real, s.tripId);
}

/** 失敗の場合：`arrange` で失敗を作る。`expect` はその失敗だと分かる事 */
const FAILURES = [
  {
    name: '件数の上限（Free）',
    arrange: fillToLimit,
    expect: (s) => {
      equal(world.sheet, true, '上限のシート');
      deepEqual(world.alerts, []);
    },
    count: limits.FREE_LIMITS.saves,
  },
  {
    name: '基準通貨が変わった拒否',
    arrange: (s) => s.real.runAsync("UPDATE trips SET target_currency = 'USD' WHERE id = ?", s.tripId),
    expect: () => deepEqual(world.alerts.map((a) => a.body), ['homeCurrency.saveBlocked']),
    count: 1,
  },
  {
    name: '旅行の行が無い拒否',
    arrange: (s) => {
      const get = s.real.getFirstAsync;
      s.w.db.getFirstAsync = async (sql, ...p) => (/FROM trips/.test(sql) ? null : get(sql, ...p));
    },
    // 旅行の行が読めない拒否（`reason: 'missing'`）は、汎用の失敗の文
    expect: (s) => {
      deepEqual(world.alerts.map((a) => a.body), [s.failBody]);
      deepEqual(world.warns.map((w) => w[1]?.reason), ['missing']);
    },
    count: 1,
  },
  {
    name: 'INSERT そのものの失敗',
    arrange: (s) => {
      s.w.db.runAsync = async (sql, ...p) => {
        if (/INSERT INTO conversion_history/.test(sql)) throw new Error('disk full');
        return s.real.runAsync(sql, ...p);
      };
    },
    expect: (s) => deepEqual(world.alerts.map((a) => a.body), [s.failBody]),
    count: 1,
  },
];

for (const [label, mount] of SCREENS) {
  for (const failure of FAILURES) {
    test(`${label}・消す：${failure.name} → 写した写真だけが消える（写し元とほかの写真は残る）`, async () => {
      const s = await mount();
      await failure.arrange(s);
      await s.press();
      deepEqual(world.copies, [copyName(5000)], '写しは1回');
      failure.expect(s);
      equal((await rows(s)).length, failure.count, '記録は増えない');
      ok(s.keptInput(), '入力は残る');
      equal(s.saving(), false);
      deepEqual(files(), UNTOUCHED, '写した写真が残っていない');
      deepEqual(world.deletes, [copyName(5000)]);
    });
  }

  test(`${label}・消す：別の保存が進行中（busy）→ 写した写真だけが消える`, async () => {
    const s = await mount();
    const gate = deferred();
    const get = s.real.getFirstAsync;
    let held = false;
    s.w.db.getFirstAsync = async (...args) => {
      if (!held) {
        held = true;
        await gate.promise;
      }
      return get(...args);
    };
    const first = s.addEntry('USD', 1, 150, 150, undefined, undefined, false, undefined, 'JPY');
    await s.press();
    deepEqual(world.copies, [copyName(5000)]);
    equal((await rows(s)).length, 1, 'この時点では増えていない（先の保存は止めてある）');
    deepEqual(files(), UNTOUCHED, '写した写真が残っていない');
    deepEqual(world.alerts, []);
    equal(world.sheet, false);
    ok(s.keptInput());
    await s.act(async () => {
      gate.resolve();
      await first;
    });
  });

  test(`${label}・消さない：保存の成功`, async () => {
    const s = await mount();
    await s.press();
    deepEqual(world.alerts, []);
    deepEqual(await rows(s), [OTHER, copyName(5000)]);
    deepEqual(files(), [...UNTOUCHED, copyName(5000)].sort());
    deepEqual(world.deletes, []);
  });

  test(`${label}・消さない：INSERT が確定した後の例外（finalizeAsync が投げる形）→ 記録が1件増え、写真が残る`, async () => {
    const s = await mount();
    s.w.db.runAsync = async (sql, ...p) => {
      const result = await s.real.runAsync(sql, ...p);
      if (/INSERT INTO conversion_history/.test(sql)) throw new Error('finalize failed');
      return result;
    };
    await s.press();
    deepEqual(world.alerts.map((a) => a.body), [s.failBody]);
    deepEqual(await rows(s), [OTHER, copyName(5000)]);
    deepEqual(files(), [...UNTOUCHED, copyName(5000)].sort());
    deepEqual(world.deletes, []);
  });

  test(`${label}・消さない：DB の読み直しが失敗`, async () => {
    const s = await mount();
    await fillToLimit(s);
    const all = s.real.getAllAsync;
    s.w.db.getAllAsync = async (sql, ...p) => {
      if (/SELECT DISTINCT image_uri/.test(sql)) throw new Error('read failed');
      return all(sql, ...p);
    };
    await s.press();
    equal(world.sheet, true);
    deepEqual(files(), [...UNTOUCHED, copyName(5000)].sort());
    deepEqual(world.deletes, []);
  });

  test(`${label}・消さない：別の記録（旅行なし・古いコンテナのパス）が同じ名前を指す`, async () => {
    const s = await mount();
    await insertRow(s.real, null, 'file:///var/mobile/Containers/Data/Application/OLD/Documents/photos/5000.JPG');
    await fillToLimit(s);
    await s.press();
    equal(world.sheet, true);
    deepEqual(world.copies, [copyName(5000)]);
    ok(world.files.has(copyName(5000)));
    deepEqual(world.deletes, []);
  });

  test(`${label}・消さない：写真なしの保存の失敗`, async () => {
    const s = await mount({ photo: false });
    await fillToLimit(s);
    await s.press();
    equal(world.sheet, true);
    deepEqual(world.copies, []);
    deepEqual(world.deletes, []);
    deepEqual(files(), UNTOUCHED);
  });

  test(`${label}・順：知らせが先 → 片付け → 保存中の印が外れる。消すのに失敗しても知らせと入力は残り、もう一度保存できる`, async () => {
    for (const deleteFail of [false, true]) {
      Object.assign(world, { files: new Map([[SOURCE, 'picked'], [OTHER, 'other']]), now: 5000, copies: [], deletes: [], alerts: [], sheet: false, deleteFail });
      const s = await mount();
      let fail = true;
      s.w.db.runAsync = async (sql, ...p) => {
        if (fail && /INSERT INTO conversion_history/.test(sql)) throw new Error('disk full');
        return s.real.runAsync(sql, ...p);
      };
      const hold = deferred();
      world.deleteHold = hold.promise;
      await s.press();
      deepEqual(world.deletes, [copyName(5000)], '片付けを始めている');
      deepEqual(world.alerts.map((a) => a.body), [s.failBody], '知らせは片付けより先');
      equal(s.saving(), true, '片付けの間は保存中');
      await s.press();
      equal(world.copies.length, 1, '保存中の2度目は何もしない');
      await s.act(() => hold.resolve());
      equal(s.saving(), false);
      ok(s.keptInput(), '入力は残る');
      equal(world.files.has(copyName(5000)), deleteFail);

      fail = false;
      world.deleteHold = null;
      await s.press();
      deepEqual(world.copies, [copyName(5000), copyName(5001)]);
      deepEqual(await rows(s), [OTHER, copyName(5001)]);
      ok(world.files.has(copyName(5001)), '2回目の写真は残る');
      deepEqual(world.deletes, [copyName(5000)]);
      equal(world.alerts.length, 1);
    }
  });

  test(`${label}・順：上限のシートが先 → 片付け → 保存中の印が外れる`, async () => {
    const s = await mount();
    await fillToLimit(s);
    const hold = deferred();
    world.deleteHold = hold.promise;
    await s.press();
    deepEqual(world.deletes, [copyName(5000)], '片付けを始めている');
    equal(world.sheet, true, 'シートは片付けより先');
    equal(s.saving(), true, '片付けの間は保存中');
    await s.act(() => hold.resolve());
    equal(s.saving(), false);
    deepEqual(files(), UNTOUCHED);
  });

  test(`${label}・上限のシートは、消すのに失敗しても出る`, async () => {
    const s = await mount();
    await fillToLimit(s);
    world.deleteFail = true;
    await s.press();
    equal(world.sheet, true);
    deepEqual(world.alerts, []);
    deepEqual(world.deletes, [copyName(5000)]);
    ok(s.keptInput());
    equal(s.saving(), false);
  });
}

test('ホーム・消さない：写しの失敗で URI が無い（写真なしで保存に進み、その保存も失敗）', async () => {
  const s = await mountHome();
  await fillToLimit(s);
  world.copyFail = true;
  await s.press();
  equal(world.sheet, true);
  deepEqual(world.deletes, []);
  deepEqual(files(), UNTOUCHED);
});

test('換算の画面・消さない：Web（写真を写さない）', async () => {
  const s = await mountConverter();
  await fillToLimit(s);
  world.platform = 'web';
  await s.press();
  equal(world.sheet, true);
  deepEqual(world.copies, []);
  deepEqual(world.deletes, []);
});

/* ───────────── H-X81：換算の画面の写しの失敗 ───────────── */

for (const step of ['copyAsync', 'makeDirectoryAsync']) {
  test(`換算の画面・写しの失敗（${step}）：保存できませんでしたと知らせ、記録は作らず、入力と写真は残り、もう一度保存できる`, async () => {
    const s = await mountConverter();
    const real = fileSystem[step];
    if (step === 'copyAsync') world.copyFail = true;
    else fileSystem.makeDirectoryAsync = async () => { throw new Error('mkdir failed'); };
    try {
      await s.press();
    } finally {
      fileSystem[step] = real;
      world.copyFail = false;
    }
    deepEqual(world.alerts, [{ title: 'converter.alert.saveFailed.title', body: s.failBody }]);
    deepEqual(await rows(s), [OTHER], '記録は作らない');
    deepEqual(files(), UNTOUCHED);
    deepEqual(world.deletes, []);
    ok(s.keptInput(), '入力は残る');
    equal(s.saving(), false);
    await s.press();
    deepEqual(await rows(s), [OTHER, copyName(5000)]);
    equal(world.alerts.length, 1);
  });
}

test('換算の画面・写真なしの保存の成功：写しを作らず、写真なしの記録が 1 件', async () => {
  const s = await mountConverter({ photo: false });
  await s.press();
  deepEqual(world.alerts, []);
  deepEqual(await rows(s), [OTHER, null]);
  deepEqual(world.copies, []);
  deepEqual(world.deletes, []);
  equal(s.amount(), '');
});

test('Web の片付けは何もしない（DB もファイルも読み込まない）', async () => {
  const hook = load('hooks/use-discard-unsaved-photo.web.ts', {});
  equal(await hook.useDiscardUnsavedPhoto()(copyName(1)), 'none');
});

test('構文：ホームと換算の画面の片付けは hook の物で、その呼び出しの写し先だけを3つの道で渡す', () => {
  for (const [file, variable] of [['index.tsx', 'savedPhotoUri'], ['converter.tsx', 'savedUri']]) {
    const source = readFileSync(new URL(`../app/(tabs)/${file}`, import.meta.url), 'utf8');
    const ast = ts.createSourceFile(file, source, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TSX);
    const decls = findAll((n) => ts.isVariableDeclaration(n) && n.name.getText(ast) === 'discardUnsavedPhoto', ast);
    deepEqual(decls.map((d) => d.initializer.getText(ast)), ['useDiscardUnsavedPhoto()'], file);
    const calls = findAll((n) => ts.isCallExpression(n) && n.expression.getText(ast) === 'discardUnsavedPhoto', ast);
    deepEqual(calls.map((c) => c.getText(ast)), Array(3).fill(`discardUnsavedPhoto(${variable})`), file);
    ok(calls.every((c) => ts.isAwaitExpression(c.parent)), `${file}：待ってから印を外す`);
  }
});
