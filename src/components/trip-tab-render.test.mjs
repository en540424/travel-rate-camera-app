/**
 * UX-02 U6・U7a：「旅行」タブの画面（`src/app/(tabs)/trip.tsx`）の行の並びと行き先。
 * 本物のソース（分けた部品を含む）を、設定タブの道具（`settings-tab-env-w10c.mjs`）で動かす。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

/** 表紙の無い旅行（カードが読む物だけ。表紙のある形は trip-cover の試験） */
const NO_COVER = { useTripCover: () => ({ cover: null, onError: () => {} }), CoverPhoto: () => null, CoverShade: () => null };

globalThis.__DEV__ = false;

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { tripRow } = await import('../../tools/test-helpers/screen-env-w10b.mjs');
const { loadModuleText, readSrc, real, textOf } = await import('../../tools/test-helpers/screen-harness-w10b.mjs');
const { openExpoSqliteCompat } = await import('../../tools/store-assets/engine/fixtures/expo-sqlite-node.mjs');
const { migrateDatabase } = await import('../db/schema.ts');
const T = await import('../db/queries/trips.ts');
const { makeSettingsEnv, loadSettingsTab } = await import('../../tools/test-helpers/settings-tab-env-w10c.mjs');
const { DICTIONARIES } = await import('../i18n/dict/index.ts');

const RESET = await real('utils/tab-scroll-reset.ts');
const { settingIconColor } = await real('theme/tokens.ts');
const TRIP = readSrc('app/(tabs)/trip.tsx');
const ja = (key) => DICTIONARIES.ja[key];

/** `name` の部品（文字列の種類は文字列で、偽の部品は `displayName`）を順に集める */
function find(node, name, out = []) {
  if (node === null || typeof node !== 'object') return out;
  if (Array.isArray(node)) { node.forEach((n) => find(n, name, out)); return out; }
  if ((typeof node.type === 'string' ? node.type : node.type?.displayName) === name) out.push(node);
  return find(node.children, name, out);
}

async function open(scn, { trips, text = TRIP } = {}) {
  const made = await makeSettingsEnv(scn);
  made.extra['@/components/domain/TripCover'] = NO_COVER;
  made.extra['react-native'] = { ...made.extra['react-native'], useWindowDimensions: () => ({ width: 390, height: 844, fontScale: 1 }), Animated: { Value: class { setValue() {} } } };
  const { env, extra } = made;
  extra['@/utils/tab-scroll-reset'] = RESET;
  if (trips) extra['@/hooks/use-trips'] = { useTrips: () => trips };
  const s = await loadSettingsTab(text, env, extra, 'trip.tsx');
  s.render();
  await s.settle();
  const rows = () => find(s.tree, 'SettingRow').map((n) => n.props);
  return {
    s, env, rows,
    async press(label) {
      const found = rows().filter((p) => p.label === label);
      equal(found.length, 1, `行：${label}`);
      found[0].onPress();
      await s.settle();
    },
    pushed: () => env.log.router.filter((r) => r[0] === 'push').map((r) => r[1]),
  };
}

test('U6 行の並びと行き先：無料・Pro × 旅行あり／なし × 為替の入口あり／なし', async () => {
  for (const plan of ['free', 'pro']) for (const trip of [tripRow(), null]) for (const fx of [false, true]) {
    const label = `${plan}/trip=${trip !== null}/fx=${fx}`;
    const app = await open({ plan, trip, sourceReady: fx, web: false, consent: 'present' });
    const expected = [
      [ja('settings.row.tripList'), '/trip-list'],
      [ja('settings.row.rateSetup'), '/rate-setup'],
      ...(fx ? [[ja('fx.settings.title'), '/fx-settings']] : []),
      ...(trip ? [[ja('nav.tripRecords'), { pathname: '/trip-records', params: { id: String(trip.id) } }]] : []),
      [ja('nav.tripCreate'), '/trip-create'],
    ];
    deepEqual(app.rows().map((p) => p.label), expected.map(([l]) => l), label);
    for (const [row] of expected) await app.press(row);
    deepEqual(app.pushed(), expected.map(([, to]) => to), label);
    // 題・節の題・カード・シート
    const sections = find(app.s.tree, 'SettingSection');
    deepEqual(sections.map((n) => n.props.title), [ja('settings.section.tripRate')], label);
    const texts = find(app.s.tree, 'ThemedText').map(textOf);
    equal(texts[0], ja('tabs.trip'), label);
    equal(find(app.s.tree, 'ThemedText')[0].props.accessibilityRole, 'header', `${label}: 題は見出し`);
    ok(texts.includes(ja('settings.currentTrip.label')), label);
    ok(texts.includes(trip ? ja('settings.hero.caption') : ja('settings.hero.empty.title')), label);
    // 通貨の説明は設定の物（この画面には通貨の行が無い）
    ok(!texts.includes(ja('settings.currency.caption')), label);
    equal(find(app.s.tree, 'ActiveTripSwitchSheet').length, 1, label);
    equal(find(app.s.tree, 'TripLimitSheet').length, 1, label);
    equal(find(app.s.tree, 'SettingsGearButton').length, 1, `${label}: 右上の歯車`);
    equal(find(app.s.tree, 'TripTabPlus').length, 0, `${label}: 公開の門が閉なら Pro+ の区画は置かない`);
    equal(app.env.log.kvWrites + app.env.log.refresh.length + app.env.log.consentWrites.length + app.env.log.periodicWrites.length, 0, label);
    app.s.unmount();
  }
});

test('U8b 公開の門が開：Pro+ の区画は 1 つ。無料・Pro × 旅行あり／なしで、行の並びは変わらない', async () => {
  for (const plan of ['free', 'pro']) for (const trip of [tripRow(), null]) {
    const open1 = await open({ plan, trip, proPlusAccess: 'shown' });
    const closed = await open({ plan, trip });
    equal(find(open1.s.tree, 'TripTabPlus').length, 1);
    equal(find(closed.s.tree, 'TripTabPlus').length, 0);
    deepEqual(open1.rows().map((p) => p.label), closed.rows().map((p) => p.label));
    open1.s.unmount();
    closed.s.unmount();
  }
});

test('PP-01 旅行ホームを置くのは、契約中（`full`）で終了していない使用中の旅行がある時だけ。「旅行とレート」の節は同じ', async () => {
  const ended = { ...tripRow(), archived_at: '2026-12-01T00:00:00.000Z' };
  for (const [proPlusAccess, trip, home] of [
    ['full', tripRow(), true], ['full', ended, false], ['full', null, false],
    ['read_only', tripRow(), false], ['upsell', tripRow(), false], ['hidden', tripRow(), false],
  ]) {
    const label = `${proPlusAccess}/${trip === null ? 'なし' : trip.archived_at === null ? '使用中' : '終了'}`;
    const app = await open({ plan: 'pro', trip, proPlusAccess });
    const plusHome = find(app.s.tree, 'PlusHome');
    equal(plusHome.length, home ? 1 : 0, label);
    equal(find(app.s.tree, 'TripTabPlus').length, !home && proPlusAccess !== 'hidden' ? 1 : 0, label);
    equal(find(app.s.tree, 'SettingsGearButton').length, home ? 0 : 1, label);
    deepEqual(find(app.s.tree, 'SettingSection').map((n) => n.props.title), [ja('settings.section.tripRate')], label);
    if (home) {
      equal(plusHome[0].props.trip.id, trip.id);
      // 切り替えは、今と同じシートを開く
      plusHome[0].props.onSwitch();
      await app.s.settle();
      equal(find(app.s.tree, 'ActiveTripSwitchSheet')[0].props.visible, true);
    }
    app.s.unmount();
  }
});

test('U6 使用中の旅行を切り替えた直後の「旅行の記録」は、新しい旅行の id で開く', async () => {
  const first = tripRow();
  const second = tripRow({ id: 2, name: '台北' });
  const api = {
    activeTrip: first, hasAnyTripData: true,
    loadTrips: async () => [first, second],
    switchTrip: async (id) => { api.activeTrip = id === 2 ? second : first; return { blocked: false }; },
    endCurrentAndSwitchTrip: async () => {},
    isReadOnlyTrip: () => false,
  };
  const app = await open({ plan: 'pro', trip: first }, { trips: api });
  find(app.s.tree, 'ActiveTripSwitchSheet')[0].props.onSelect(2);
  await app.s.settle();
  app.s.render();
  await app.s.settle();
  await app.press(ja('nav.tripRecords'));
  deepEqual(app.pushed(), [{ pathname: '/trip-records', params: { id: '2' } }]);
  // 旅行管理の件数は、読み直した一覧の数
  equal(app.rows()[0].value, DICTIONARIES.ja['settings.row.tripCount'].other.replace('{count}', '2'));
  app.s.unmount();
});

test('U6 下タブの先頭戻しは、道の名前 `trip` で登録し、離れたら外す', async () => {
  const app = await open({ plan: 'free', trip: tripRow() });
  const [scroll] = find(app.s.tree, 'ScrollView');
  const calls = [];
  scroll.props.ref.current = { scrollTo: (x) => calls.push(x) };
  RESET.triggerTabScrollReset('trip');
  deepEqual(calls, [{ y: 0, animated: false }]);
  app.s.unmount();
  RESET.triggerTabScrollReset('trip');
  equal(calls.length, 1, '外した後は呼ばない');
});

/* ───────────── カードの残り予算（本物の `use-history.ts`・偽の DB は node:sqlite） ───────────── */

/** `use-history.ts` が読む本物の物。購入の状態・store・`expo-sqlite` だけが偽 */
const HISTORY_DEPS = Object.fromEntries(await Promise.all(
  [['@/config/limits', 'config/limits.ts'], ['@/db/queries/history', 'db/queries/history.ts'], ['@/db/queries/history-save-flow', 'db/queries/history-save-flow.ts'], ['@/utils/budget-core', 'utils/budget-core.ts']]
    .map(async ([spec, rel]) => [spec, await real(rel)]),
));
const HOME = await real('utils/home-currency-core.ts');

async function openWithDb({ noTrip = false, text = TRIP } = {}) {
  const raw = openExpoSqliteCompat(':memory:');
  await migrateDatabase(raw);
  const id = await T.insertTrip(raw, { name: 't', budget_jpy: 100000, base_currency: 'USD', target_currency: 'JPY', manual_rate: 150 });
  const trip = noTrip ? null : await T.getTripById(raw, id);
  const reads = { count: 0 };
  const db = {
    ...raw,
    getAllAsync: (...a) => { reads.count += 1; return raw.getAllAsync(...a); },
    getFirstAsync: (...a) => { reads.count += 1; return raw.getFirstAsync(...a); },
  };
  const { env, extra } = await makeSettingsEnv({ plan: 'free', trip });
  extra['@/components/domain/TripCover'] = NO_COVER;
  extra['react-native'] = { ...extra['react-native'], useWindowDimensions: () => ({ width: 390, height: 844, fontScale: 1 }), Animated: { Value: class { setValue() {} } } };
  extra['@/hooks/use-history'] = loadModuleText(readSrc('hooks/use-history.ts'), 'use-history.ts', {
    ...HISTORY_DEPS,
    react: env.React,
    'expo-sqlite': { useSQLiteContext: () => db },
    '@/hooks/use-purchases': { useIsPro: () => false },
    '@/stores/trip-store': { useTripStore: (select) => select({ activeTrip: trip }) },
  }, env.React);
  extra['@/utils/trip-stats'] = loadModuleText(readSrc('utils/trip-stats.ts'), 'trip-stats.ts', {
    'react-native': { Platform: { OS: 'ios' } },
    '@/utils/budget-core': HISTORY_DEPS['@/utils/budget-core'],
    '@/utils/home-currency-core': HOME,
  }, env.React);
  const s = await loadSettingsTab(text, env, extra, 'trip.tsx');
  s.render();
  await s.settle();
  return {
    raw, s, reads, tripId: id,
    remaining: () => find(s.tree, 'ThemedText').map(textOf).find((x) => x.startsWith('home:')),
  };
}

test('U6 残り予算：前に来た時に読み直す（購入で減り、記録を消すと戻る）。開いた直後の読みは 1 回ぶん', async () => {
  const app = await openWithDb();
  // 1 回の読み込み：記録の一覧・件数・合計（2 回の問い合わせ）
  equal(app.reads.count, 4, '開いた直後は 1 回ぶん');
  equal(app.remaining(), 'home:100000:JPY');
  await app.raw.runAsync("INSERT INTO conversion_history (currency, foreign_amount, jpy_amount, rate_used, trip_id, is_purchased) VALUES ('USD', 200, 30000, 150, ?, 1)", app.tripId);
  await app.s.refocus();
  equal(app.remaining(), 'home:70000:JPY');
  equal(app.reads.count, 8, '前に来るごとに 1 回ぶん');
  await app.raw.runAsync('DELETE FROM conversion_history');
  await app.s.refocus();
  equal(app.remaining(), 'home:100000:JPY');
  equal(app.reads.count, 12);
  app.s.unmount();
});

test('U6 残り予算：旅行が無くても、前に来て投げない', async () => {
  const app = await openWithDb({ noTrip: true });
  equal(app.reads.count, 2, '一覧と件数だけ');
  await app.s.refocus();
  equal(app.reads.count, 4);
  equal(app.remaining(), undefined);
  app.s.unmount();
});

/* ───────────── 切り替えの配線 ───────────── */

/** 旅行 1（使用中）と 2。呼び出しを残す。関数は毎回同じ物（`useFocusEffect` の deps が変わらないように） */
function switchApi(over = {}) {
  const calls = [];
  const first = tripRow();
  const second = tripRow({ id: 2, name: '台北' });
  const api = {
    activeTrip: first, hasAnyTripData: true,
    loadTrips: async () => { calls.push(['loadTrips']); return [first, second]; },
    switchTrip: async (id) => { calls.push(['switchTrip', id]); return { blocked: false }; },
    endCurrentAndSwitchTrip: (id) => { calls.push(['endCurrentAndSwitchTrip', id]); return new Promise((resolve) => setImmediate(resolve)); },
    isReadOnlyTrip: () => false,
    ...over,
  };
  return { api, calls, first };
}

async function openSwitch(over) {
  const { api, calls, first } = switchApi(over);
  const app = await open({ plan: 'free', trip: first }, { trips: api });
  const one = (name) => { const found = find(app.s.tree, name); equal(found.length, 1, `${name} は 1 つ`); return found[0].props; };
  return {
    ...app, calls,
    sheet: () => one('ActiveTripSwitchSheet'),
    limit: () => one('TripLimitSheet'),
    async act(fn) { fn(); await app.s.settle(); },
    async pressSwitch() {
      const found = find(app.s.tree, 'TouchableOpacity').filter((n) => textOf(n) === ja('settings.hero.switch'));
      equal(found.length, 1);
      found[0].props.onPress();
      await app.s.settle();
    },
  };
}
const only = (calls, name) => calls.filter(([n]) => n === name);

test('U6「旅行を切り替える」で切り替えのシートが開き、選ぶと切り替える', async () => {
  const app = await openSwitch();
  equal(app.sheet().visible, false);
  await app.pressSwitch();
  equal(app.sheet().visible, true);
  await app.act(() => app.sheet().onSelect(2));
  equal(app.sheet().visible, false);
  deepEqual(only(app.calls, 'switchTrip'), [['switchTrip', 2]]);
  app.s.unmount();
});

test('U6 無料版で記録中でない旅行を選ぶ：切り替えず上限のシート。「終了して切り替える」は 2 度押しでも 1 回', async () => {
  const app = await openSwitch({ isReadOnlyTrip: (id) => id === 2 });
  await app.pressSwitch();
  await app.act(() => app.sheet().onSelect(2));
  equal(app.limit().visible, false, '切り替えのシートが閉じ切る前は、上限のシートを出さない');
  await app.act(() => app.sheet().onDismiss());
  equal(app.limit().visible, true);
  deepEqual(only(app.calls, 'switchTrip'), [], '切り替えない');
  const { onEndCurrent } = app.limit();
  await app.act(() => { onEndCurrent(); onEndCurrent(); });
  deepEqual(only(app.calls, 'endCurrentAndSwitchTrip'), [['endCurrentAndSwitchTrip', 2]]);
  equal(app.limit().visible, false);
  app.s.unmount();
});

test('U6 旅行の一覧の読み込みは、開いた時に 1 回・前に来るごとに 1 回', async () => {
  const app = await openSwitch();
  equal(only(app.calls, 'loadTrips').length, 1);
  await app.s.refocus();
  equal(only(app.calls, 'loadTrips').length, 2);
  app.s.unmount();
});

/* ───────────── 行の頭の色の四角 ───────────── */

test('「旅行とレート」の行の全部に頭の四角：記号（iPhone・Android・Web）と色。節は区切り線を文字の頭にそろえる', async () => {
  const app = await open({ plan: 'free', trip: tripRow(), sourceReady: true, web: false, consent: 'present' });
  const icon = (ios, other, background) => ({ name: { ios, android: other, web: other }, background });
  deepEqual(app.rows().map((p) => [p.label, p.icon]), [
    [ja('settings.row.tripList'), icon('list.bullet', 'list', settingIconColor.trip)],
    [ja('settings.row.rateSetup'), icon('arrow.left.arrow.right', 'currency_exchange', settingIconColor.rate)],
    [ja('fx.settings.title'), icon('arrow.triangle.2.circlepath', 'sync', settingIconColor.rate)],
    [ja('nav.tripRecords'), icon('list.bullet.rectangle', 'receipt_long', settingIconColor.trip)],
    [ja('nav.tripCreate'), icon('plus', 'add', settingIconColor.trip)],
  ]);
  equal(find(app.s.tree, 'SettingSection')[0].props.iconRows, true);
  app.s.unmount();
});

/* ───────────── 旅行ホームの帯の外 ───────────── */

const flat = (style) => Object.assign({}, ...[style].flat(Infinity).filter(Boolean));
const outside = (app) => {
  const [safe] = find(app.s.tree, 'SafeAreaView');
  const [scroll] = find(app.s.tree, 'ScrollView');
  const bars = find(app.s.tree, 'StatusBar');
  return [flat(safe.props.style).backgroundColor, flat(scroll.props.style).backgroundColor, bars.map((n) => n.props.style)];
};

test('帯の色が来ている間だけ、上の安全域がその色・一覧の地は画面の色・時刻の字は白（画面が前の時だけ）', async () => {
  for (const focused of [true, false]) {
    const app = await open({ plan: 'pro', trip: tripRow(), proPlusAccess: 'full', focused });
    const { color } = app.env.modules['@/theme/tokens'];
    deepEqual(outside(app), [undefined, undefined, []], `${focused}: 帯が来る前`);
    const { onBand } = find(app.s.tree, 'PlusHome')[0].props;
    onBand('#2E7D57');
    await app.s.settle();
    deepEqual(outside(app), ['#2E7D57', color.bgScreen, focused ? ['light'] : []], `${focused}: 帯`);
    onBand(null);
    await app.s.settle();
    deepEqual(outside(app), [undefined, undefined, []], `${focused}: 帯が無くなった`);
    app.s.unmount();
  }
});

test('Pro+ でない人は、安全域・一覧の地・時刻の字が今のまま', async () => {
  for (const proPlusAccess of ['hidden', 'upsell', 'read_only']) {
    const app = await open({ plan: 'free', trip: tripRow(), proPlusAccess });
    deepEqual(outside(app), [undefined, undefined, []], proPlusAccess);
    app.s.unmount();
  }
});

test('帯の外の感度：守りを外した版は落ちる', async () => {
  const mutants = [
    ['ほかの画面が前でも白い字', 'band !== null && focused && <StatusBar', 'band !== null && <StatusBar', false],
    ['上の安全域を塗らない', 'band !== null && { backgroundColor: band }', 'false', true],
    ['一覧の地まで帯の色', 'style={band !== null && styles.scrollOnBand}', '', true],
  ];
  for (const [label, from, to, focused] of mutants) {
    equal(TRIP.split(from).length, 2, `当て先が 1 つ：${label}`);
    const app = await open({ plan: 'pro', trip: tripRow(), proPlusAccess: 'full', focused }, { text: TRIP.replace(from, to) });
    const { color } = app.env.modules['@/theme/tokens'];
    find(app.s.tree, 'PlusHome')[0].props.onBand('#2E7D57');
    await app.s.settle();
    const [safe, scroll, bars] = outside(app);
    ok(!(safe === '#2E7D57' && scroll === color.bgScreen && bars.length === (focused ? 1 : 0)), `変異が見つからない：${label}`);
    app.s.unmount();
  }
});
