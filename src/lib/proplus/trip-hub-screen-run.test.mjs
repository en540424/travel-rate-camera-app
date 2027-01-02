/**
 * PP-01 旅行ハブの画面（`app/proplus/trip-hub.tsx`）と切り替えの部品（`components/proplus/trip-hub-switch.tsx`）を、偽の部品で実際に描いて動かす。
 * 画面・読み取りの hook（`use-trip-hub-shared.ts`）・核は本物。偽物は端末の部品・store・読み方（DB）。
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

import { h, host, load, React, render } from '../../../tools/test-helpers/mini-render.mjs';

globalThis.__DEV__ = false;
register('./ts-resolve-hook.mjs', import.meta.url);

const REAL = {};
for (const spec of ['@/lib/proplus/trip-hub-core', '@/lib/proplus/trip-hub-screen-core', '@/lib/proplus/opened-trip-core', '@/lib/proplus/screen-flow-core', '@/lib/proplus/schedule-nav-core', '@/lib/proplus/schedule-day-flow-core', '@/lib/proplus/today-flow-core', '@/lib/proplus/plus-home-core', '@/utils/locale-date-core', '@/components/domain/feature-icons', '@/config/trip-colors']) {
  REAL[spec] = await import(new URL(`../../${spec.slice(2)}.ts`, import.meta.url));
}
const { EMPTY_PROPLUS_STATE_V2 } = await import('./proplus-v2-core.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator } = await import('../../i18n/i18n-core.ts');
// 配色の値は本物（色の試験が、どの旅行・どの機能の色が出たかを見る）
const { featureColor, onTripBase, tripPalette } = await import('../../theme/tokens.ts');
const TONES = { featureColor, onTripBase, tripPalette };
const t = createTranslator(DICTIONARIES, 'ja');

const flush = () => React.act(() => new Promise((r) => setTimeout(r, 5)));
const textOf = (node) => (node == null || typeof node === 'boolean' ? '' : Array.isArray(node) ? node.map(textOf).join('') : typeof node === 'object' ? textOf(node.props?.children) : String(node));
const tripRow = (id, over = {}) => ({
  id, name: `旅行${id}`, base_currency: 'THB', target_currency: 'JPY', manual_rate: 4.5, budget_jpy: 1000,
  started_at: null, ended_at: null, archived_at: null, rate_mode: null, auto_rate: null, auto_rate_local: null, auto_rate_home: null,
  auto_rate_date: null, auto_rate_provider: null, auto_rate_fetched_at: null, ...over,
});

async function mount({ gate = null, deviceTz = 'Asia/Tokyo', params = {}, access = 'full', activeTripId = 7, data = EMPTY_PROPLUS_STATE_V2, fail = false, over = {}, loadStatus = { status: 'ok' }, saveUnknown = false, readOnlyTrip = false, settled = true, deep = false, screenText, sectionsText, flowMarker = false, noFlow = false, regions = [], regionsFailed = false, colors = {} } = {}) {
  const world = { params, access, activeTripId, data, fail, deleted: new Set() };
  const log = { pushes: [], press: new Map(), reads: [], switches: [], notices: [] };
  const trips = new Map([[7, tripRow(7, over)], [8, tripRow(8, over)], [9, tripRow(9, { archived_at: '2026-01-01' })]]);
  for (const [id, color] of Object.entries(colors)) trips.get(Number(id)).color = color;
  const readers = {
    readTrip: async (id) => { log.reads.push(id); if (world.fail) throw new Error('x'); return trips.get(id) ?? null; },
    readTotals: async () => ({ purchasedCount: 1, candidateCount: 0, purchasedTotalJpy: 100, candidateTotalJpy: 0 }),
    readCategoryTotals: async () => null,
  };
  const press = (name, fn) => log.press.set(name, fn);
  const rn = {
    ScrollView: host('scroll'),
    View: host('view'),
    Pressable: ({ children, onPress, accessibilityLabel }) => {
      press(accessibilityLabel ?? textOf(children), onPress);
      return h('btn', null, children);
    },
    StyleSheet: { create: (o) => o },
  };
  const shared = load('hooks/use-trip-hub-shared.ts', {
    ...REAL,
    'expo-router': { useFocusEffect: (run) => React.useEffect(() => run(), [run]) },
    '@/config/feature-flags': { SHOW_PRO: true },
    '@/config/limits': { isTripReadOnly: () => readOnlyTrip },
    '@/hooks/use-now': { useNow: () => NOW },
    '@/hooks/use-proplus': { useProPlusAccess: () => world.access, useRightsSettled: () => true, useRightsState: () => 'settled' },
    '@/hooks/use-purchases': { useIsPro: () => true },
    '@/hooks/use-trip-reader': { useTripReader: () => ({ readAllTrips: ALL_TRIPS }) },
    '@/lib/proplus/device-services': { deviceTimeZone: () => deviceTz },
    '@/stores/deleted-trips-store': { useDeletedTripsStore: (sel) => sel({ ids: world.deleted }) },
    '@/stores/fx-store': { useStaleConfirmed: () => false },
    '@/stores/proplus-store': { useProPlusStore: (sel) => sel({ data: world.data, loadStatus, deleteIncomplete: false, saveUnknown }) },
    '@/stores/trip-store': { useTripStore: (sel) => sel({ activeTrip: activeTrip() }) },
  });
  let active = null;
  function activeTrip() {
    if (world.activeTripId === null) return null;
    if (active?.id !== world.activeTripId) active = { id: world.activeTripId, archived_at: null };
    return active;
  }
  const labels = { noConversion: '変換なし', rateUnset: 'レート未設定' };
  const stubs = {
    ...REAL,
    'expo-router': { router: { push: (x) => log.pushes.push(x) }, useLocalSearchParams: () => world.params },
    'react-native': rn,
    // 本物の判定と同じ形（門は開いている・権利と読み込みで決まる）
    '@/config/assist-gate': gate ?? { canConsult: (a, s, d) => a === 'full' && s.status === 'ok' && !d },
    '@/components/proplus/no-trip-guide': { NoTripGuide: () => h('guide', null, '(案内)') },
    '@/components/proplus/proplus-ui': {
      pp: {},
      AccessNotice: ({ blocked }) => h('access', null, `(blocked:${blocked})`),
      Notice: host('notice'),
      LinkRow: ({ title, sub, onPress }) => { press(title, onPress); return h('row', null, `${title}|${sub ?? ''}`); },
    },
    '@/components/proplus/trip-hub-switch': {
      TripHubSwitch: ({ visible }) => { log.switches.push(visible); return h('switch', null, visible ? '(切り替え中)' : '(切り替え)'); },
    },
    '@/components/themed-text': { ThemedText: host('text') },
    '@/components/ui/LineIcon': { LineIcon: () => null },
    '@/components/ui/SecondaryButton': { SecondaryButton: ({ title, onPress }) => { press(title, onPress); return h('button', null, title); } },
    '@/components/ui/SectionCard': { SectionCard: host('card') },
    '@/components/ui/SettingRow': { SettingRow: ({ label, value, onPress }) => { press(label, onPress); return h('row', null, `${label}=${value ?? ''}`); } },
    '@/hooks/use-proplus': { useRightsSettled: () => settled, useRightsState: () => (settled ? 'settled' : 'checking'), useProPlusData: () => ({ data: world.data, loadStatus, deleteIncomplete: false }) },
    '@/hooks/use-rate-labels': { useRateLabels: () => labels },
    '@/hooks/use-now': { useNow: () => NOW },
    '@/hooks/use-trip-hub-shared': shared,
    '@/components/ui/PrimaryButton': { PrimaryButton: ({ title, onPress }) => { press(title, onPress); return h('button', null, title); } },
    '@/hooks/use-trip-hub': { useTripHub: (id, options) => shared.useTripHubFrom(readers, id, options) },
    '@/hooks/use-trip-regions': { useTripRegions: () => ({ codes: regions, failed: regionsFailed }) },
    '@/lib/trip-regions-flag': { TRIP_REGIONS_ACTIVE: true },
    '@/i18n': { useT: () => t, useAppLanguage: () => 'ja' },
    '@/i18n/region-format': { REGION_FORMAT: { clock: '24h' } },
    '@/lib/proplus/device-services': { deviceTimeZone: () => deviceTz },
    '@/stores/trip-store': { useTripStore: (sel) => sel({ activeTrip: activeTrip() }) },
    '@/theme/tokens': { color: {}, radius: {}, spacing: {}, ...TONES },
    '@/components/domain/ColorIcon': { ColorIcon: () => null },
  };
  if (noFlow) stubs['@/lib/proplus/today-flow-core'] = { ...REAL['@/lib/proplus/today-flow-core'], buildTodayFlow: () => null };
  if (deep) Object.assign(stubs, recordingStubs(press));
  // 節ごとの描画の部品は本物（画面と同じ代役で読む）
  stubs['@/components/proplus/trip-hub-sections'] = load('components/proplus/trip-hub-sections.tsx', stubs, sectionsText);
  stubs['@/components/proplus/today-flow'] = flowMarker
    ? { TodayFlowSection: () => h('rec', null, FLOW_MARK) }
    : load('components/proplus/today-flow.tsx', stubs);
  const screen = load('app/proplus/trip-hub.tsx', stubs, screenText).default;
  const app = await render(h(screen));
  await flush();
  return {
    log, world,
    text: () => app.text(),
    tap: async (name) => { const fn = log.press.get(name); assert.ok(fn, `押せる物が無い：${name}（${[...log.press.keys()].join(' / ')}）`); await app.act(fn); await flush(); },
    rerender: async () => { await app.rerender(h(screen)); await flush(); },
  };
}
/** 部品の名前・属性（見た目の値も）・中身を、そのまま文にして描く代役（描画を丸ごと比べる） */
function recordingStubs(press) {
  const json = (v) => JSON.stringify(v, (_, x) => (typeof x === 'function' ? '関数' : x));
  const names = (prefix) => new Proxy({}, { get: (_, key) => `${prefix}.${String(key)}` });
  const rec = (name) => ({ children, ...props }) => h('rec', null, `<${name} ${json(props)}>`, typeof children === 'function' ? children({ pressed: false }) : children, `</${name}>`);
  const Pressable = (props) => { press(props.accessibilityLabel ?? textOf(props.children), props.onPress); return rec('Pressable')(props); };
  const pressed = (name, key, run) => (props) => { press(props[key], props[run]); return rec(name)(props); };
  return {
    'react-native': { ScrollView: rec('ScrollView'), View: rec('View'), Pressable, StyleSheet: { create: (o) => o } },
    '@/components/proplus/no-trip-guide': { NoTripGuide: rec('NoTripGuide') },
    '@/components/proplus/proplus-ui': { pp: names('pp'), AccessNotice: rec('AccessNotice'), Notice: rec('Notice'), LinkRow: pressed('LinkRow', 'title', 'onPress') },
    '@/components/themed-text': { ThemedText: rec('ThemedText') },
    '@/components/ui/LineIcon': { LineIcon: rec('LineIcon') },
    '@/components/ui/SecondaryButton': { SecondaryButton: pressed('SecondaryButton', 'title', 'onPress') },
    '@/components/ui/PrimaryButton': { PrimaryButton: pressed('PrimaryButton', 'title', 'onPress') },
    '@/components/ui/SectionCard': { SectionCard: rec('SectionCard') },
    '@/components/ui/SettingRow': { SettingRow: pressed('SettingRow', 'label', 'onPress') },
    '@/theme/tokens': { color: names('color'), radius: names('radius'), spacing: names('spacing'), ...TONES },
    '@/components/domain/ColorIcon': { ColorIcon: rec('ColorIcon') },
  };
}
const NOW = new Date('2026-12-08T00:00:00.000Z');
const FLOW_MARK = '(今日の流れ)';
/** 「今日の流れ」の見出しの右の押す物（流れが出ている印） */
const BY_DAY = `${t('proplus.todayFlow.byDay')} ›`;
const ALL_TRIPS = async () => [];
const lastSwitch = (s) => s.log.switches.at(-1);

test('使用中の旅行：読んで出す・行と欄を押すと行き先へ・切り替えのボタンで部品を開く', async () => {
  const s = await mount();
  assert.deepEqual(s.log.reads, [7]);
  assert.match(s.text(), /旅行7/);
  await s.tap('旅行を編集');
  await s.tap('旅行の記録');
  await s.tap('旅行の予定を開く');
  await s.tap(t('proplus.lists.shopping.title'));
  assert.deepEqual(s.log.pushes, [
    { pathname: '/trip-edit', params: { id: '7' } },
    { pathname: '/trip-records', params: { id: '7' } },
    { pathname: '/proplus/schedule', params: { tripId: '7' } },
    { pathname: '/proplus/lists', params: { tripId: '7', kind: 'shopping', scope: 'trip' } },
  ]);
  assert.equal(lastSwitch(s), false);
  await s.tap(t('settings.hero.switch'));
  assert.equal(lastSwitch(s), true);
});

const meta = { createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', deletedAt: null };
const event = {
  id: 'a', tripId: 7, kind: 'sightseeing', title: '寺院', placeId: null, memo: '', startsLocal: '2026-12-08T13:00', endsLocal: null, tz: 'Asia/Tokyo', endsTz: null, allDay: false, ...meta,
};
const listItem = (id, listKind, over) => ({
  id, listKind, tripId: 7, title: id, quantity: null, category: null, phase: null, checked: false, checkedAt: null, placeId: null, memo: '', sortKey: 1, sourceItemId: null, ...meta, ...over,
});

test('旅行中：主役の次の予定・次に鳴る・今日の流れの予定の行と「日ごとに見る」を押すと、その旅行の行き先へ', async () => {
  const reminder = { id: 'r', tripId: 7, target: { type: 'none' }, title: '集合', trigger: { kind: 'absolute', atLocal: '2026-12-08T12:00', tz: 'Asia/Tokyo' }, enabled: true, doneAt: null, ...meta };
  const s = await mount({ over: { started_at: '2026-12-07', ended_at: '2026-12-10' }, data: { ...EMPTY_PROPLUS_STATE_V2, events: [event], reminders: [reminder] } });
  const find = (part) => { const name = [...s.log.press.keys()].find((k) => part(k)); assert.ok(name, [...s.log.press.keys()].join(' / ')); return name; };
  const rowTitle = find((k) => k.startsWith(t('proplus.todayFlow.next')) && k.includes('13:00') && k.includes('寺院'));
  await s.tap(find((k) => k.startsWith(t('proplus.hub.next', { date: t('date.today') }))));
  await s.tap(find((k) => k.includes('集合')));
  await s.tap(rowTitle);
  await s.tap(BY_DAY);
  // 「今日」の節は「今日の流れ」に替わる（二重に出さない）
  assert.equal(s.log.press.has(t('proplus.hub.todayCount', { count: 1 })), false);
  assert.equal(s.log.press.has(t('proplus.event.rowTitle', { time: '13:00', title: '寺院' })), false);
  assert.deepEqual(s.log.pushes, [
    { pathname: '/proplus/schedule', params: { date: '2026-12-08', event: 'a' } },
    { pathname: '/proplus/reminders', params: { tripId: '7' } },
    { pathname: '/proplus/schedule', params: { date: '2026-12-08', event: 'a' } },
    { pathname: '/proplus/schedule', params: { date: '2026-12-08', tripId: '7' } },
  ]);
});

test('出発前の持ち物・旅行が無い時の「日常」の行を押すと行き先へ', async () => {
  const before = await mount({ over: { started_at: '2026-12-20', ended_at: '2026-12-22' }, data: { ...EMPTY_PROPLUS_STATE_V2, listItems: [listItem('p', 'packing', { phase: 'before_departure' })] } });
  await before.tap(t('proplus.hub.packing', { checked: 0, total: 1 }));
  assert.deepEqual(before.log.pushes, [{ pathname: '/proplus/lists', params: { tripId: '7', kind: 'packing', scope: 'trip' } }]);
  const none = await mount({ activeTripId: null, data: { ...EMPTY_PROPLUS_STATE_V2, listItems: [listItem('d', 'shopping', { tripId: null })] } });
  await none.tap(t('proplus.lists.shopping.title'));
  assert.deepEqual(none.log.pushes, [{ pathname: '/proplus/lists', params: { kind: 'shopping', scope: 'daily' } }]);
  assert.ok(none.text().includes(t('proplus.hub.shoppingDaily', { count: 1 })));
  // 旅行がある時は、買い物の行の下に「日常」の数
  const both = await mount({ data: { ...EMPTY_PROPLUS_STATE_V2, listItems: [listItem('t', 'shopping', {}), listItem('d1', 'shopping', { tripId: null }), listItem('d2', 'shopping', { tripId: null })] } });
  assert.ok(both.text().includes(t('proplus.hub.shoppingDaily', { count: 2 })));
});

test('tripId の 3 通り：無い＝使用中・正しい＝その旅行（切り替えを置かない）・形が違う＝見つからない（使用中の旅行を読まない）', async () => {
  const other = await mount({ params: { tripId: '9' } });
  assert.deepEqual(other.log.reads, [9]);
  assert.match(other.text(), /旅行9/);
  assert.ok(!other.text().includes('(切り替え'));
  assert.ok(!other.text().includes(t('settings.hero.switch')));
  // 使用中の旅行を引数で開いた時も置かない
  const same = await mount({ params: { tripId: '7' } });
  assert.ok(!same.text().includes('(切り替え'));
  for (const tripId of ['abc', '0', ['7', '9'], '']) {
    const bad = await mount({ params: { tripId } });
    assert.match(bad.text(), /旅行が見つかりません/);
    assert.deepEqual(bad.log.reads, []);
    assert.ok(!bad.text().includes('(案内)'));
  }
});

test('使用中の旅行が無い：案内を出し、切り替えの部品を置かない', async () => {
  const s = await mount({ activeTripId: null });
  assert.match(s.text(), /\(案内\)/);
  assert.ok(!s.text().includes('(切り替え'));
});

test('開いている間に完全削除された旅行は「旅行が見つかりません」（引数あり・使用中の両方）', async () => {
  for (const params of [{ tripId: '9' }, {}]) {
    const s = await mount({ params });
    const id = params.tripId ? 9 : 7;
    assert.match(s.text(), new RegExp(`旅行${id}`));
    s.world.deleted = new Set([id]);
    await s.rerender();
    assert.match(s.text(), /旅行が見つかりません/);
    assert.ok(!s.text().includes(`旅行${id}`));
  }
});

test('読めない：「読めませんでした」とやり直し（押すと読み直す）', async () => {
  const s = await mount({ fail: true });
  assert.match(s.text(), /読めませんでした/);
  s.world.fail = false;
  await s.tap('もう一度');
  assert.deepEqual(s.log.reads, [7, 7]);
  assert.match(s.text(), /旅行7/);
});

test('紹介の「×」：画面を開いている間だけ閉じる（押すと Pro+ のプラン）', async () => {
  const s = await mount({ access: 'upsell' });
  const upsell = `${t('proplus.hub.upsell')} ›`;
  await s.tap(upsell);
  assert.deepEqual(s.log.pushes, ['/pro']);
  await s.tap(t('common.close'));
  assert.ok(!s.text().includes(t('proplus.hub.upsell')));
  await s.rerender();
  assert.ok(!s.text().includes(t('proplus.hub.upsell')));
  assert.ok((await mount({ access: 'upsell' })).text().includes(t('proplus.hub.upsell')));
});

// ─── 切り替えの部品 ──────────────────────────────────────────────────────────────

async function mountSwitch({ os = 'ios', readOnly = false, blocked = false, failLoad = false, failSwitch = false, failEnd = false, load: loadRows = null } = {}) {
  const log = { calls: [], alerts: [], closed: 0, sheet: null, limit: null, pushes: [], live: 0, mounts: 0 };
  const api = {
    activeTrip: { id: 7, name: '旅行7' },
    loadTrips: async () => { log.calls.push('load'); if (failLoad) throw new Error('x'); return loadRows ? loadRows() : [{ id: 7 }, { id: 8 }]; },
    switchTrip: async (id) => { log.calls.push(`switch:${id}`); if (failSwitch) throw new Error('x'); return { blocked }; },
    endCurrentAndSwitchTrip: async (id) => { log.calls.push(`end:${id}`); if (failEnd) throw new Error('x'); },
    isReadOnlyTrip: () => readOnly,
  };
  const { TripHubSwitch } = load('components/proplus/trip-hub-switch.tsx', {
    'expo-router': { router: { push: (x) => log.pushes.push(x) } },
    'react-native': { Platform: { OS: os }, Alert: { alert: (...a) => log.alerts.push(a) } },
    '@/components/domain/ActiveTripSwitchSheet': { ActiveTripSwitchSheet: (p) => {
      log.sheet = p;
      React.useEffect(() => { log.live += 1; log.mounts += 1; return () => { log.live -= 1; }; }, []);
      return null;
    } },
    '@/components/domain/TripLimitSheet': { TripLimitSheet: (p) => { log.limit = p; return null; } },
    '@/hooks/use-trips': { useTrips: () => api },
    '@/i18n': { useT: () => t },
  });
  const onClose = () => { log.closed += 1; };
  const app = await render(h(TripHubSwitch, { visible: false, onClose }));
  const show = async (visible) => { await app.rerender(h(TripHubSwitch, { visible, onClose })); await flush(); };
  const act = async (fn) => { await app.act(fn); await flush(); };
  return { log, show, act };
}

test('切り替え：開いた時に読んでシートを出し、選んだ旅行へ切り替える', async () => {
  const s = await mountSwitch();
  await s.show(false);
  assert.deepEqual(s.log.calls, []);
  assert.equal(s.log.sheet, null);
  await s.show(true);
  assert.equal(s.log.sheet.visible, true);
  assert.deepEqual(s.log.sheet.trips.map((x) => x.id), [7, 8]);
  assert.equal(s.log.sheet.activeTripId, 7);
  await s.act(() => s.log.sheet.onSelect(8));
  assert.deepEqual(s.log.calls, ['load', 'switch:8']);
  assert.equal(s.log.closed, 1);
  assert.equal(s.log.limit.visible, false);
});

test('切り替え：記録対象でない旅行は切り替えず上限のシート（iOS は閉じ切った後・Android はすぐ）', async () => {
  const ios = await mountSwitch({ readOnly: true });
  await ios.show(true);
  await ios.act(() => ios.log.sheet.onSelect(8));
  assert.equal(ios.log.limit.visible, false);
  await ios.act(() => ios.log.sheet.onDismiss());
  assert.equal(ios.log.limit.visible, true);
  assert.deepEqual(ios.log.calls, ['load']);
  await ios.act(() => ios.log.limit.onEndCurrent());
  assert.deepEqual(ios.log.calls, ['load', 'end:8']);
  const android = await mountSwitch({ os: 'android', readOnly: true });
  await android.show(true);
  await android.act(() => android.log.sheet.onSelect(8));
  assert.equal(android.log.limit.visible, true);
  assert.deepEqual(android.log.calls, ['load']);
});

test('切り替え：止められたら上限のシート・読めなければ知らせて閉じる', async () => {
  const blocked = await mountSwitch({ blocked: true });
  await blocked.show(true);
  await blocked.act(() => blocked.log.sheet.onSelect(8));
  assert.equal(blocked.log.limit.visible, true);
  const failed = await mountSwitch({ failLoad: true });
  await failed.show(true);
  assert.equal(failed.log.sheet, null);
  assert.equal(failed.log.closed, 1);
  assert.equal(failed.log.alerts.length, 1);
});

// ─── 部品化（UX-02 U8a）：直す前の画面と同じ描画 ────────────────────────────────

// 2027-01-02：紹介を閉じる「×」は線のアイコンに替えた（Human 決定）。旧い版にも同じ直しだけを当てて比べる
const BASE_SCREEN = [
  ["import { ThemedText } from '@/components/themed-text';", "import { ThemedText } from '@/components/themed-text';\nimport { LineIcon } from '@/components/ui/LineIcon';"],
  [/hitSlop=\{12\} (onPress=\{[^\n]*\})>\n\s*<ThemedText style=\{styles\.close\}>×<\/ThemedText>/, "hitSlop={12} style={styles.close} $1><LineIcon name={{ ios: 'xmark', android: 'close', web: 'close' }} color={color.muted} size={16} />"],
  ['close: { fontSize: 20, color: color.muted }', "close: { minWidth: 24, minHeight: 24, alignItems: 'center', justifyContent: 'center' }"],
].reduce((text, [from, to]) => {
  const next = text.replace(from, to);
  assert.notEqual(next, text, String(from));
  return next;
}, execFileSync('git', ['show', '8cc0017a:src/app/proplus/trip-hub.tsx'], { encoding: 'utf8' }).replaceAll('\r\n', '\n'));

test('節ごとの描画を部品にしても、直す前（8cc0017a）と同じ描画：部品・属性・見た目の値・文・順が全部同じ（今日の流れを出す時は、今日の節だけが替わる）', async () => {
  const reminder = { id: 'r', tripId: 7, target: { type: 'none' }, title: '集合', trigger: { kind: 'absolute', atLocal: '2026-12-08T12:00', tz: 'Asia/Tokyo' }, enabled: true, doneAt: null, ...meta };
  const data = {
    ...EMPTY_PROPLUS_STATE_V2, events: [event], reminders: [reminder],
    listItems: [listItem('p', 'packing', { phase: 'before_departure' }), listItem('t', 'shopping', {}), listItem('d', 'shopping', { tripId: null })],
  };
  const trip = (started_at, ended_at) => ({ over: { started_at, ended_at }, data });
  const cases = {
    旅行中: trip('2026-12-07', '2026-12-10'),
    出発前: { over: { started_at: '2026-12-20', ended_at: '2026-12-22' }, data },
    終了した旅行: { params: { tripId: '9' }, data },
    予定なし: {},
    見るだけの権利: { ...trip('2026-12-07', '2026-12-10'), access: 'read_only' },
    閲覧のみの旅行: { readOnlyTrip: true, data },
    紹介: { access: 'upsell' },
    確認中: { access: 'upsell', settled: false },
    読めない保存: { loadStatus: { status: 'blocked', reason: 'newer_version' } },
    保存が不明: { saveUnknown: true, data },
    旅行なし: { activeTripId: null, data },
    読み込みの失敗: { fail: true },
    見つからない: { params: { tripId: 'abc' } },
  };
  // 使用中の旅行が旅行中か日付なしで契約中の場面だけ、「今日」の節が「今日の流れ」に替わる（PP-01 §6）。ほかは 1 文字も変わらない
  const withFlow = ['旅行中', '予定なし', '閲覧のみの旅行', '保存が不明'];
  // 直す前の画面は節を画面の中で描くので、その「今日」の節を描かない形にして比べる
  const noToday = BASE_SCREEN.replace(/case 'today':\r?\n/, "case 'today':\n        return null;\n");
  assert.notEqual(noToday, BASE_SCREEN);
  // 配色を渡さない描き方（旅行タブと同じ呼び方）が、直す前と同じ
  const current = source('app/proplus/trip-hub.tsx');
  const plain = current.replace('onSwitch, tint });', 'onSwitch });');
  assert.notEqual(plain, current);
  const seen = new Set();
  for (const [name, options] of Object.entries(cases)) {
    const flow = withFlow.includes(name);
    const before = await mount({ ...options, deep: true, screenText: flow ? noToday : BASE_SCREEN });
    const after = await mount({ ...options, deep: true, flowMarker: true, screenText: plain });
    // 配色を付けても、押せる物と並びは変わらない
    const painted = await mount({ ...options, deep: true, flowMarker: true });
    assert.deepEqual([...painted.log.press.keys()], [...after.log.press.keys()], name);
    assert.equal(after.text().includes(FLOW_MARK), flow, name);
    assert.equal(after.text().replace(`${FLOW_MARK}|`, ''), before.text(), name);
    assert.deepEqual([...after.log.press.keys()], [...before.log.press.keys()], name);
    for (const [, kind] of after.text().matchAll(/<(\w+) /g)) seen.add(kind);
  }
  // 空の画面どうしを比べていない
  assert.deepEqual([...seen].sort(), ['AccessNotice', 'LineIcon', 'LinkRow', 'NoTripGuide', 'Notice', 'Pressable', 'ScrollView', 'SecondaryButton', 'SectionCard', 'SettingRow', 'ThemedText', 'View'].sort());
});

// ─── 入口と登録 ──────────────────────────────────────────────────────────────────

const source = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

test('入口：Pro+ の layout に題つきで登録・使用中の旅行の中身は旅行タブの区画（旅行の記録の行は b4 の試験）', () => {
  assert.match(source('app/proplus/_layout.tsx'), /<Stack\.Screen name="trip-hub" options=\{\{ title: t\('proplus\.hub\.title'\) \}\} \/>/);
  // Pro+ のホームは無い（UX-02 U9b）。使用中の旅行のしおりの中身は、旅行タブの区画に出る
  assert.ok(source('app/(tabs)/trip.tsx').includes('{proPlusEntryVisible && <TripTabPlus />}'));
});

test('画面が知らせを描く：読めない・保存の結果が不明・閲覧のみの旅行・契約切れ', async () => {
  assert.match((await mount({ loadStatus: { status: 'blocked', reason: 'newer_version' } })).text(), /\(blocked:newer_version\)/);
  assert.ok((await mount({ saveUnknown: true })).text().includes(t('proplus.notes.saveUnknown')));
  assert.match((await mount({ access: 'read_only' })).text(), /\(blocked:null\)/);
  assert.ok(!(await mount()).text().includes('(blocked:'));
  assert.ok((await mount({ readOnlyTrip: true })).text().includes(t('itemDetail.readOnlyNote')));
});

test('切り替え：上限のシートから Pro の画面へ・続けて 2 回押しても終了と切り替えは 1 回・失敗は知らせる', async () => {
  const s = await mountSwitch({ os: 'android', readOnly: true });
  await s.show(true);
  await s.act(() => s.log.sheet.onSelect(8));
  await s.act(() => s.log.limit.onUpgrade());
  assert.deepEqual(s.log.pushes, ['/pro']);
  await s.act(() => s.log.sheet.onSelect(8));
  const end = s.log.limit.onEndCurrent;
  await s.act(async () => { end(); end(); });
  assert.equal(s.log.calls.filter((c) => c === 'end:8').length, 1);
  for (const opts of [{ failSwitch: true }, { failEnd: true, readOnly: true, os: 'android' }]) {
    const f = await mountSwitch(opts);
    await f.show(true);
    await f.act(() => f.log.sheet.onSelect(8));
    if (opts.failEnd) await f.act(() => f.log.limit.onEndCurrent());
    assert.equal(f.log.alerts.length, 1);
    assert.equal(f.log.alerts[0][0], t('trip.alert.switchFailed.title'));
  }
});

test('切り替え：閉じた後に届いた失敗は捨てる', async () => {
  let reject;
  const s = await mountSwitch({ load: () => new Promise((_, r) => { reject = r; }) });
  await s.show(true);
  await s.show(false);
  await s.act(() => reject(new Error('late')));
  assert.equal(s.log.alerts.length, 0);
  assert.equal(s.log.closed, 0);
});

test('切り替え：閉じてもシートは外さない（iOS の onDismiss）。開き直すと、読み終えるまで前の一覧を出さず、シートを作り直す', async () => {
  let open = null;
  const s = await mountSwitch({ load: () => (open === null ? Promise.resolve([{ id: 7 }]) : open.then(() => [{ id: 9 }])) });
  await s.show(true);
  await s.show(false);
  assert.equal(s.log.live, 1);
  assert.equal(s.log.sheet.visible, false);
  let release;
  open = new Promise((r) => { release = r; });
  await s.show(true);
  assert.equal(s.log.live, 0);
  await s.act(() => release());
  assert.deepEqual(s.log.sheet.trips.map((x) => x.id), [9]);
  assert.equal(s.log.mounts, 2);
});

test('切り替えのシート（本物）：合計を読み終えるまで、使った分に依る金額を出さない', async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const trip = (id, over = {}) => ({ id, name: `旅${id}`, budget_jpy: 50000, base_currency: 'THB', target_currency: 'JPY', manual_rate: 4.5, archived_at: null, rate_mode: null, ...over });
  const real = async (path) => import(new URL(`../../${path}.ts`, import.meta.url));
  const history = load('hooks/use-all-history.ts', {
    'expo-sqlite': { useSQLiteContext: () => DB },
    '@/db/queries/history': {
      deleteHistory: null, getHistoryInDateKeyRange: null, markPurchased: null,
      getBudgetTotalsByTrip: async () => { await gate; return new Map([[7, { purchasedCount: 1, candidateCount: 0, purchasedTotalJpy: 45000, candidateTotalJpy: 0 }]]); },
    },
    '@/db/queries/trips': { getAllTrips: async () => [] },
  });
  const { ActiveTripSwitchSheet } = load('components/domain/ActiveTripSwitchSheet.tsx', {
    'react-native': { ScrollView: host('scroll'), View: host('view'), Pressable: host('btn'), StyleSheet: { create: (o) => o }, useWindowDimensions: () => ({ height: 800 }) },
    '@/components/themed-text': { ThemedText: host('text') },
    '@/components/ui': { ActionSheet: host('sheet') },
    '@/components/domain/CurrencyFlagImage': { CurrencyFlagImage: () => null },
    '@/hooks/use-all-history': history,
    '@/hooks/use-resolved-trip-rate': { useRateNow: () => NOW },
    '@/hooks/use-active-trip-rate': { useStaleOk: () => () => false },
    '@/theme/tokens': { color: {}, radius: {} },
    '@/utils/budget-core': await real('utils/budget-core'),
    '@/hooks/use-rate-labels': { useRateLabels: () => ({ noConversion: 'x', rateUnset: 'y' }) },
    '@/utils/format': await real('utils/format'),
    '@/utils/home-currency-core': await real('utils/home-currency-core'),
    '@/utils/trip-rate-text': { tripShortRateText: () => 'レート' },
    '@/i18n': { useT: () => t },
  });
  const trips = [trip(7), trip(8, { archived_at: 'x' }), trip(9, { budget_jpy: 0 })];
  const app = await render(h(ActiveTripSwitchSheet, { visible: true, onClose: () => {}, onSelect: () => {}, trips, activeTripId: 7 }));
  await flush();
  assert.ok(!app.text().includes('50,000'), app.text());
  assert.ok(!app.text().includes('¥0'), app.text());
  assert.ok(app.text().includes(t('trip.budgetUnset')));
  await app.act(() => release());
  await flush();
  assert.ok(app.text().includes(t('home.hero.remaining', { amount: '¥5,000' })), app.text());
});
const DB = {};

test('PP-09「AI に相談」の行：相談を開ける時だけ出し、この旅行の id を渡す', async () => {
  const s = await mount();
  await s.tap(t('proplus.assist.title'));
  assert.deepEqual(s.log.pushes, [{ pathname: '/proplus/assist', params: { tripId: '7' } }]);
  const readOnly = await mount({ access: 'read_only' });
  assert.equal(readOnly.log.press.has(t('proplus.assist.title')), false);
  // 公開と同じ旗（全部 false）の本物の門：権利があっても行を出さない
  const ask = await import('./ask-route-core.ts');
  const closed = load('config/assist-gate.ts', { './feature-flags': { SHOW_AI_ASSISTANT: false, DEV_PRO_PLUS_PREVIEW: false, PRO_PLUS_QA: false }, '@/lib/proplus/ask-route-core': ask });
  assert.equal(closed.canConsult('full', { status: 'ok' }, false), false);
  const shut = await mount({ gate: closed });
  assert.equal(shut.log.press.has(t('proplus.assist.title')), false);
});

test('確認が済んでいない間：Pro+ の紹介の場所は黙って消さず、確認中・失敗の帯（AccessNotice）を出す', async () => {
  const before = await mount({ access: 'upsell', settled: false });
  assert.ok(before.text().includes('(blocked:undefined)'), before.text());
  assert.ok(!before.text().includes(t('proplus.hub.upsell')), before.text());
  const after = await mount({ access: 'upsell' });
  assert.ok(after.text().includes(t('proplus.hub.upsell')) && !after.text().includes('(blocked:'), after.text());
});

test('今日の流れは、使用中の旅行の旅行中（日付なしを含む）の契約中だけ。ほかは今の画面のまま', async () => {
  const during = { over: { started_at: '2026-12-07', ended_at: '2026-12-10' }, data: { ...EMPTY_PROPLUS_STATE_V2, events: [event] } };
  for (const options of [during, {}, { ...during, params: { tripId: '7' } }]) {
    const s = await mount(options);
    assert.equal(s.log.press.has(BY_DAY), true);
    assert.equal(s.log.press.has(t('proplus.tripHome.addEvent')), true);
  }
  const off = {
    契約切れ: { ...during, access: 'read_only' },
    紹介: { ...during, access: 'upsell' },
    公開の門が閉: { ...during, access: 'hidden' },
    ほかの旅行: { ...during, params: { tripId: '8' } },
    終了した旅行: { ...during, params: { tripId: '9' } },
    出発前: { over: { started_at: '2026-12-20', ended_at: '2026-12-22' }, data: during.data },
    端末ではまだ出発前: { over: { started_at: '2026-12-08', ended_at: '2026-12-10' }, data: during.data, deviceTz: 'America/Los_Angeles' },
    終了日の後: { over: { started_at: '2026-12-01', ended_at: '2026-12-03' }, data: during.data },
    読めない保存: { ...during, loadStatus: { status: 'blocked', reason: 'newer_version' } },
  };
  for (const [name, options] of Object.entries(off)) {
    const s = await mount(options);
    assert.match(s.text(), /旅行[789]/, name);
    assert.equal(s.log.press.has(BY_DAY), false, name);
    assert.equal(s.log.press.has(t('proplus.tripHome.addEvent')), false, name);
  }
  // 契約切れの旅行中は、今の「今日」の節のまま
  assert.equal((await mount(off.契約切れ)).log.press.has(t('proplus.hub.todayCount', { count: 1 })), true);
});

test('出発の日の境目：旅行ホームと同じ日付で、流れも今の「今日」の節も切り替わる', async () => {
  // 今（NOW）は東京の 12/8。端末がロサンゼルスなら、まだ 12/7：予定の「今日」の節も出さない
  const data = { ...EMPTY_PROPLUS_STATE_V2, events: [event] };
  const over = { started_at: '2026-12-08', ended_at: '2026-12-10' };
  const early = await mount({ over, data, deviceTz: 'America/Los_Angeles' });
  assert.equal([...early.log.press.keys()].some((x) => x.includes(t('proplus.hub.todayCount', { count: 1 }))), false);
  // 予定がロサンゼルスだけでも、端末（東京）が当日なら流れを出す
  const west = { ...EMPTY_PROPLUS_STATE_V2, events: [{ ...event, tz: 'America/Los_Angeles', startsLocal: '2026-12-08T15:00', endsLocal: null }] };
  const s = await mount({ over, data: west });
  assert.equal(s.log.press.has(BY_DAY), true);
  assert.ok(s.text().includes(t('proplus.hub.today', { date: (await import('./schedule-nav-core.ts')).formatDayLabel('2026-12-08', t) })), s.text());
});

test('流れが作れない（null）時は、今の「今日」の節のまま', async () => {
  const s = await mount({ noFlow: true, over: { started_at: '2026-12-07', ended_at: '2026-12-10' }, data: { ...EMPTY_PROPLUS_STATE_V2, events: [event] } });
  assert.equal(s.log.press.has(t('proplus.hub.todayCount', { count: 1 })), true);
  assert.equal(s.log.press.has(BY_DAY), false);
});

test('今日の流れの下のボタン：予定を足す・貼り付けて追加は、この旅行へ', async () => {
  const s = await mount({ over: { started_at: '2026-12-07', ended_at: '2026-12-10' } });
  await s.tap(t('proplus.tripHome.addEvent'));
  await s.tap(t('proplus.import.entry'));
  assert.deepEqual(s.log.pushes, [
    { pathname: '/proplus/event-edit', params: { tripId: '7', date: '2026-12-08' } },
    { pathname: '/proplus/import', params: { tripId: '7' } },
  ]);
});

test('行く国・地域：名前と期間の行に、表示言語の名前で出す。無ければ何も足さない', async () => {
  const s = await mount({ regions: ['FR', 'IT'] });
  assert.ok(s.text().includes(t('region.name.FR')) && s.text().includes(t('region.name.IT')), s.text());
  assert.ok(!(await mount()).text().includes(t('region.name.FR')));
});

test('行く国の読み取りが失敗した時だけ、旅のしおりに読めない事が出る', async () => {
  const failed = await mount({ regionsFailed: true });
  assert.ok(failed.text().includes(t('tripRegions.loadFailed')));
  const ok = await mount({});
  assert.ok(!ok.text().includes(t('tripRegions.loadFailed')));
});

// ─── 配色（設計書 app-colors §5-2） ──────────────────────────────────────────────

/** 頭の色の段の地の色（段が無ければ空） */
const headColors = (text) => [...text.matchAll(/"backgroundColor":"(#\w+)"\}\]\}>/g)].map((m) => m[1]);

test('頭の色は表示中の旅行：`tripId` で別の旅行を開いた時に、使用中の旅行の色を出さない。色の無い旅行は id から決まる色', async () => {
  const colors = { 7: 'sakura', 9: 'night' };
  const own = (await mount({ deep: true, colors })).text();
  assert.deepEqual(headColors(own), [tripPalette.sakura.base]);
  const other = (await mount({ deep: true, colors, params: { tripId: '9' } })).text();
  assert.deepEqual(headColors(other), [tripPalette.night.base]);
  assert.ok(!other.includes(tripPalette.sakura.base));
  const none = (await mount({ deep: true, colors: { 7: 'sakura' }, params: { tripId: '9' } })).text();
  assert.deepEqual(headColors(none), [tripPalette.forest.base]);
  assert.ok(!none.includes(tripPalette.sakura.base));
});

test('頭の上の文字は純白・行の四角と見出しと持ち物の進みは機能の色・リマインダーは押せる時だけ色。旅行が無い時の「日常」の行にも四角', async () => {
  const reminder = { id: 'r', tripId: 7, target: { type: 'none' }, title: '集合', trigger: { kind: 'absolute', atLocal: '2026-12-21T12:00', tz: 'Asia/Tokyo' }, enabled: true, doneAt: null, ...meta };
  const data = { ...EMPTY_PROPLUS_STATE_V2, reminders: [reminder], listItems: [listItem('p', 'packing', { phase: 'before_departure' })] };
  const text = (await mount({ deep: true, colors: { 7: 'sunset' }, data, over: { started_at: '2026-12-20', ended_at: '2026-12-22' } })).text();
  assert.ok(text.includes(`"color":"${onTripBase.text}"`));
  for (const feature of ['schedule', 'reminder', 'packing', 'shopping', 'note', 'attachment', 'map']) assert.ok(text.includes(`"background":"${featureColor[feature].strong}"`), feature);
  assert.ok(text.includes(`"color":"${featureColor.schedule.onSoft}"`));
  assert.ok(text.includes(`"backgroundColor":"${featureColor.packing.strong}"`));
  assert.ok(text.includes(`"color":"${featureColor.reminder.onSoft}"`));
  assert.ok(text.includes('"color":"color.candidateTextOnSoft"'));
  // 濃い地の上の期間と、淡い箱の中の小見出しは、薄い灰色（`pp.muted`）のままにしない
  const period = text.match(/<ThemedText \{"style":\[?"pp\.muted"[^>]*>\|?[^<]*→[^<]*/)?.[0];
  assert.ok(period?.includes(`"color":"${onTripBase.text}"`), period);
  for (const key of ['trip.stat.candidate', 'trip.stat.purchased']) {
    const label = t(key, { count: 0 }).replace(/\s*0.*$/, '');
    const box = [...text.matchAll(/<ThemedText ([^>]*)>([^<]*)/g)].find((m) => m[2].replaceAll('|', '').startsWith(label));
    assert.ok(box?.[1].includes('"color":"color.body"'), `${label} ${box?.[1]}`);
  }
  const none = (await mount({ deep: true, activeTripId: null, data: { ...EMPTY_PROPLUS_STATE_V2, listItems: [listItem('d', 'shopping', { tripId: null })] } })).text();
  assert.ok(none.includes(`"background":"${featureColor.shopping.strong}"`));
});
