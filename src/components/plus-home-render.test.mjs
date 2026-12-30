/**
 * PP-01：旅行タブの Pro+ の旅行ホーム（`components/proplus/plus-home.tsx`・`plus-home-parts.tsx`）。
 * 本物の旅行タブ・ホーム・部品・今の区画（`TripTabPlus`）・`use-proplus`・読み取り（`use-trip-hub-shared`）・値の核・案内の hook を描く。
 * 偽物は、store・権利・読み方・置き場・`useFocusEffect`・見た目の土台だけ。
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { register } from 'node:module';
import { test } from 'node:test';

import { h, host, load, React, render, require } from '../../tools/test-helpers/mini-render.mjs';

globalThis.__DEV__ = false;
register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);

const REAL = {};
for (const spec of [
  '@/lib/proplus/trip-hub-core', '@/lib/proplus/trip-hub-screen-core', '@/lib/proplus/trip-tab-hub-core', '@/lib/proplus/opened-trip-core',
  '@/lib/proplus/screen-flow-core', '@/lib/proplus/schedule-nav-core', '@/lib/proplus/proplus-access-core', '@/lib/proplus/proplus-permissions-core',
  '@/lib/proplus/ask-route-core', '@/lib/proplus/proplus-boot-core', '@/lib/proplus/proplus-store-core', '@/lib/proplus/trip-intro-closed-core',
  '@/lib/proplus/plus-home-core', '@/lib/proplus/plus-welcome-core', '@/lib/rights-settled-core', '@/lib/plan-tier-core', '@/utils/locale-date-core',
]) REAL[spec] = await import(new URL(`../${spec.slice(2)}.ts`, import.meta.url));
const { EMPTY_PROPLUS_STATE_V2 } = await import('../lib/proplus/proplus-v2-core.ts');
const { DICTIONARIES } = await import('../i18n/dict/index.ts');
const { createTranslator } = await import('../i18n/i18n-core.ts');
const t = createTranslator(DICTIONARIES, 'ja');
const { create } = require('zustand');

/** 旅行ホームを置く前の旅行タブ */
const BEFORE = execFileSync('git', ['show', '57e1716d:src/app/(tabs)/trip.tsx'], { encoding: 'utf8' });

const NOW = new Date('2026-12-08T09:00:00+09:00');
const NONE = new Set();
const MAP_URL = 'https://maps.app.goo.gl/abc';
const stamp = { createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', deletedAt: null };
const event = (id, startsLocal, over = {}) => ({
  id, tripId: 7, kind: 'sightseeing', title: `予定${id}`, placeId: null, memo: '', startsLocal, endsLocal: null, tz: 'Asia/Tokyo', endsTz: null, allDay: false, ...stamp, ...over,
});
const item = (id, listKind, over = {}) => ({
  id, tripId: 7, listKind, title: `品${id}`, quantity: null, category: null, phase: listKind === 'packing' ? 'before_departure' : null,
  checked: false, checkedAt: null, placeId: null, memo: '', sortKey: 1, sourceItemId: null, ...stamp, ...over,
});
const PLACE = { id: 'p', tripId: 7, name: '王宮', memo: '', lat: null, lng: null, mapUrl: MAP_URL, ...stamp };
const data = (over = {}) => ({
  ...EMPTY_PROPLUS_STATE_V2,
  places: [PLACE],
  events: [event('a', '2026-12-08T11:00', { placeId: 'p' }), event('b', '2026-12-09T10:00')],
  listItems: [item('s', 'shopping'), item('k', 'packing')],
  ...over,
});
const tripRow = (id, over = {}) => ({
  id, name: `旅行${id}`, base_currency: 'THB', target_currency: 'JPY', manual_rate: 4.5, budget_jpy: 50000,
  started_at: '2026-12-07', ended_at: '2026-12-12', archived_at: null, rate_mode: null, auto_rate: null, auto_rate_local: null, auto_rate_home: null,
  auto_rate_date: null, auto_rate_provider: null, auto_rate_fetched_at: null, ...over,
});

const RIGHTS = { isConfigured: true, isInitialized: true, isLoading: false, customerInfo: {} };

const focused = new Set();
const useFocusEffect = (callback) => {
  React.useEffect(() => {
    const entry = { callback, cleanup: callback() };
    focused.add(entry);
    return () => { focused.delete(entry); entry.cleanup?.(); };
  }, [callback]);
};

const textOf = (node) => (node == null || typeof node === 'boolean' ? '' : Array.isArray(node) ? node.map(textOf).join('') : typeof node === 'object' ? textOf(node.props?.children) : String(node));

/** 旅行タブ（`text` を渡すと、その版の `trip.tsx`）を描く */
async function mount(o = {}) {
  const {
    plan = 'pro_plus', state = data(), gate = true, loadStatus = { status: 'ok' }, activeTripId = 7, trip = {}, archived = null, failRead = false, failTotals = false, missing = false,
    saveUnknown = false, deleteIncomplete = false, qa = false, devPreview = false, planNotice = null, os = 'ios', fontScale = 1, seen = '1', slow = null, words = {}, readOnly = false,
  } = o;
  const log = { pushes: [], maps: [], kvReads: 0, cards: 0, sections: 0, switched: 0, viewNames: new Set(), texts: new Map(), lines: [] };
  const press = new Map();
  const world = { slow };
  const purchases = create(() => ({ ...RIGHTS, planTier: plan, isPro: plan !== 'free' }));
  const files = create(() => ({
    data: state, loadStatus, deleteIncomplete, saveUnknown, source: null, filesPresent: false,
    status: loadStatus.status === 'blocked' ? 'blocked' : loadStatus.status === 'loading' ? 'loading' : 'ready',
    blockedReason: loadStatus.status === 'blocked' ? loadStatus.reason : null,
    load: async () => {},
  }));
  const tripOf = new Map([7, 8].map((id) => [id, { id, name: `旅行${id}`, archived_at: archived }]));
  const trips = create(() => ({ activeTrip: activeTripId === null ? null : tripOf.get(activeTripId) }));

  const Text = ({ children, style, numberOfLines, adjustsFontSizeToFit }) => {
    log.lines.push({ text: textOf(children), lines: numberOfLines, fit: adjustsFontSizeToFit });
    log.texts.set(textOf(children), { size: (Array.isArray(style) ? style[0] : style)?.fontSize, lines: numberOfLines, fit: adjustsFontSizeToFit });
    return h('text', null, children, '\n');
  };
  // カードの並びの 1 行（高さをそろえる入れ物）と、1 行に 1 つの額だけに印を付ける
  const View = ({ children, style, accessibilityLabel }) => {
    if (accessibilityLabel !== undefined) log.viewNames.add(accessibilityLabel);
    return h('view', null, style?.alignItems === 'stretch' ? '(行)' : style?.width === '100%' ? '(段)' : null, children);
  };
  const Pressable = ({ children, onPress, accessibilityLabel, accessibilityRole }) => {
    const name = accessibilityLabel ?? textOf(children);
    press.set(name, { onPress, role: accessibilityRole, label: accessibilityLabel });
    return h('btn', null, children);
  };
  const rn = {
    ScrollView: host('scroll'), View, Pressable,
    TouchableOpacity: Pressable,
    StyleSheet: { create: (x) => x },
    Platform: { OS: os },
    useWindowDimensions: () => ({ width: 393, height: 800, fontScale }),
  };
  const router = { push: (x) => log.pushes.push(x), navigate: (x) => log.pushes.push(x) };
  const tokens = { color: {}, radius: {}, spacing: {}, shadow: { raised: {} } };
  const say = (key, ...rest) => words[key] ?? t(key, ...rest);
  const i18n = { useT: () => say, useAppLanguage: () => 'ja' };
  const flags = { SHOW_PRO: true, SHOW_PRO_PLUS: gate, DEV_PRO_PLUS_PREVIEW: devPreview, PRO_PLUS_QA: qa, SHOW_AI_ASSISTANT: true };
  const common = { ...REAL, 'react-native': rn, 'expo-router': { router, useFocusEffect, useIsFocused: () => true }, 'expo-symbols': { SymbolView: () => null }, '@/theme/tokens': tokens, '@/i18n': i18n };

  const useProplus = load('hooks/use-proplus.ts', {
    ...common,
    '@/config/ai-gateway': {}, '@/config/ai-gateway-resolved': {}, '@/config/feature-flags': flags, '@/config/limits': {},
    '@/hooks/use-purchases': { useHasTier: (tier) => purchases((s) => REAL['@/lib/plan-tier-core'].isTierAtLeast(s.planTier, tier)), usePurchases: () => ({ refreshCustomerInfo: () => {} }) },
    '@/lib/dev-plan-override': { useDevPlanOverride: () => null },
    '@/lib/proplus/proplus-purchase-core': {},
    '@/stores/proplus-store': { useProPlusStore: Object.assign((sel) => files(sel), { getState: files.getState }) },
    '@/stores/purchases-store': { usePurchasesStore: purchases },
  });
  const ui = load('components/proplus/proplus-ui.tsx', {
    ...common, '@/components/themed-text': { ThemedText: Text }, '@/hooks/use-proplus': useProplus,
    '@/hooks/use-announce': { useAnnounce: () => {}, useAnnounceTogether: () => {} },
  });
  const shared = load('hooks/use-trip-hub-shared.ts', {
    ...common,
    '@/config/feature-flags': flags, '@/config/limits': { isTripReadOnly: () => readOnly },
    '@/hooks/use-now': { useNow: () => NOW },
    '@/hooks/use-proplus': useProplus,
    '@/hooks/use-purchases': { useIsPro: () => true },
    '@/hooks/use-trip-reader': { useTripReader: () => ({ readAllTrips: ALL_TRIPS }) },
    '@/lib/proplus/device-services': { deviceTimeZone: () => 'Asia/Tokyo' },
    '@/stores/deleted-trips-store': { useDeletedTripsStore: (sel) => sel({ ids: NONE }) },
    '@/stores/fx-store': { useStaleConfirmed: () => false },
    '@/stores/proplus-store': { useProPlusStore: files },
    '@/stores/trip-store': { useTripStore: trips },
  });
  const readers = {
    readTrip: async (id) => { if (world.slow) await world.slow; if (failRead) throw new Error('x'); return missing ? null : tripRow(id, { archived_at: archived, ...trip }); },
    readTotals: async () => { if (failTotals) throw new Error('x'); return { purchasedCount: 1, candidateCount: 2, purchasedTotalJpy: 1200, candidateTotalJpy: 800 }; },
    readCategoryTotals: async () => null,
  };
  const row = ({ label, value, onPress }) => { press.set(label, { onPress, role: 'button' }); return h('row', null, `${label}=${value ?? ''}`, '\n'); };
  const section = ({ title, children }) => h('group', null, `[${title}]\n`, children);
  const parts = {
    '@/components/themed-text': { ThemedText: Text },
    '@/components/ui': { SettingRow: row, SettingSection: section },
    '@/components/ui/SecondaryButton': { SecondaryButton: ({ title, onPress }) => { press.set(title, { onPress, role: 'button' }); return h('button', null, title, '\n'); } },
    '@/components/ui/SectionCard': { SectionCard: View },
    '@/components/ui/SettingRow': { SettingRow: row },
    '@/components/proplus/proplus-ui': ui,
    '@/components/domain/AiTranslateEntry': { AiTranslateEntry: () => h('view', null, '(AI翻訳)\n') },
    '@/components/domain/DevPlanSection': { useDevPlanNoticeText: () => planNotice },
    '@/components/proplus/share-inbox-notice': { ShareInboxNotice: () => h('view', null, '(受け箱)\n') },
    '@/config/assist-gate': load('config/assist-gate.ts', { '@/lib/proplus/ask-route-core': REAL['@/lib/proplus/ask-route-core'], './feature-flags': flags }),
    '@/config/feature-flags': flags,
    '@/hooks/use-proplus': useProplus,
    '@/hooks/use-rate-labels': { useRateLabels: () => ({ noConversion: '変換なし', rateUnset: 'レート未設定' }) },
    '@/hooks/use-trip-hub': { useTripHub: (id, options) => shared.useTripHubFrom(readers, id, options) },
    '@/i18n/region-format': { REGION_FORMAT: { clock: '24h' } },
    '@/lib/proplus/device-services': { deviceTimeZone: () => 'Asia/Tokyo' },
  };
  const gear = load('components/domain/SettingsGearButton.tsx', common);
  const search = load('components/domain/ProPlusSearchButton.tsx', { ...common, ...parts });
  const sections = load('components/proplus/trip-hub-sections.tsx', { ...common, ...parts });
  const tab = load('components/proplus/trip-tab-plus.tsx', {
    ...common, ...parts, react: React,
    '@/components/proplus/trip-hub-sections': sections,
    '@/lib/proplus/trip-intro-closed': { tripIntroClosedStore: REAL['@/lib/proplus/trip-intro-closed-core'].createIntroClosedStore({ get: async () => null, set: async () => {} }) },
    '@/stores/trip-store': { useTripStore: trips },
  });
  const kv = { value: seen };
  const welcome = load('hooks/use-plus-welcome.ts', {
    ...common,
    '@/lib/proplus/plus-welcome': {
      plusWelcomeStore: REAL['@/lib/proplus/plus-welcome-core'].createPlusWelcomeStore({
        get: async () => { log.kvReads += 1; return kv.value; },
        set: async (v) => { kv.value = v; },
      }),
    },
  });
  const homeParts = load('components/proplus/plus-home-parts.tsx', {
    ...common, ...parts,
    '@/components/domain/SettingsGearButton': gear,
    '@/components/domain/ProPlusSearchButton': search,
  });
  const home = load('components/proplus/plus-home.tsx', {
    ...common, ...parts,
    '@/components/proplus/plus-home-parts': homeParts,
    '@/hooks/use-now': { useNow: () => NOW },
    '@/hooks/use-open-map-link': { useOpenMapLink: () => (place) => log.maps.push(place) },
    '@/hooks/use-plus-welcome': welcome,
  });
  const none = () => null;
  const screen = load('app/(tabs)/trip.tsx', {
    ...common,
    'react-native-safe-area-context': { SafeAreaView: View },
    '@/components/themed-text': { ThemedText: host('heading') },
    '@/components/ui': { SettingRow: row, SettingSection: section },
    '@/components/domain/ActiveTripSwitchSheets': { ActiveTripSwitchSheets: none },
    '@/components/domain/CurrentTripCard': {
      CurrentTripCard: ({ activeTrip, onSwitch }) => {
        log.cards += 1;
        press.set('(カードの切り替え)', { onPress: onSwitch, role: 'button' });
        return h('view', null, `(カード ${activeTrip?.id ?? 'なし'})\n`);
      },
    },
    '@/components/domain/SettingsGearButton': gear,
    '@/components/domain/ProPlusSearchButton': search,
    '@/components/proplus/plus-home': home,
    '@/components/proplus/trip-tab-plus': { TripTabPlus: () => { log.sections += 1; return h(tab.TripTabPlus); } },
    '@/hooks/use-active-trip-switch': { useActiveTripSwitch: () => ({ trips: [], setShowSwitch: (v) => { if (v) log.switched += 1; } }) },
    '@/hooks/use-active-trip-rate': { useActiveTripRate: () => null },
    '@/hooks/use-fx-actions': { useFxEntryVisible: () => true },
    '@/hooks/use-history': { useHistory: () => ({ budgetTotals: {}, reload: none }) },
    '@/hooks/use-proplus': useProplus,
    '@/hooks/use-rate-labels': { useRateLabels: () => ({}) },
    '@/hooks/use-trips': { useTrips: () => ({ activeTrip: trips((s) => s.activeTrip), isReadOnlyTrip: () => false }) },
    '@/utils/format': { formatShortRate: none },
    '@/utils/home-currency-core': { isDomesticTrip: () => false, tripHomeCurrency: () => 'JPY' },
    '@/utils/rate-source-core': { rateFormatSource: () => null },
    '@/utils/tab-scroll-reset': { registerTabScrollReset: () => () => {} },
  }, o.text).default;

  focused.clear();
  const app = await render(h(screen));
  const flush = () => app.act(() => new Promise((resolve) => setTimeout(resolve, 5)));
  await flush();
  return {
    log, world, press, flush,
    text: () => app.text().replaceAll('|', ''),
    names: () => [...press.keys()],
    /** 押して、増えた行き先を返す */
    tap: async (name) => {
      const found = press.get(name);
      assert.ok(found, `押せる物が無い：${name}（${[...press.keys()].join(' / ')}）`);
      const before = log.pushes.length;
      await app.act(found.onPress);
      return log.pushes.slice(before);
    },
    refocus: async () => { await app.act(() => { for (const e of focused) { e.cleanup?.(); e.cleanup = e.callback(); } }); await flush(); },
    switchTo: (id) => app.act(() => trips.setState({ activeTrip: tripOf.get(id) })),
    act: async (fn) => { await app.act(fn); await flush(); },
    close: () => app.unmount(),
  };
}
const ALL_TRIPS = async () => [];

/** 描いた物と、全部の押せる物の行き先 */
async function view(o) {
  const app = await mount(o);
  const text = app.text();
  // 押せる物の集まりを比べる（新しいホームの読み込み中の見出しが先に入るので、入った順は比べない）
  const names = app.names().sort();
  const pushed = [];
  for (const name of names) pushed.push([name, await app.tap(name)]);
  const out = { text, pushed, maps: app.log.maps.length, switched: app.log.switched };
  await app.close();
  return out;
}

/** 名前が `start` で始まる押せる物（1 つだけ） */
function named(app, start) {
  const found = app.names().filter((n) => n.startsWith(start));
  assert.equal(found.length, 1, `${start}：${app.names().join(' / ')}`);
  return found[0];
}
const at = async (app, start) => (await app.tap(named(app, start)))[0];
const inOrder = (text, ...parts) => {
  let from = 0;
  for (const part of parts) {
    const i = text.indexOf(part, from);
    assert.ok(i >= 0, `順に無い：${part}\n${text}`);
    from = i + part.length;
  }
};
const CLASSIC = '(カード';
const to = (pathname, params) => ({ pathname, params });

test('契約中で使用中の旅行が終了していない時のほかは、前の版の旅行タブと描く物も押した先も同じ', async () => {
  const cases = {
    hidden: { gate: false },
    upsell: { plan: 'free', state: EMPTY_PROPLUS_STATE_V2 },
    pro: { plan: 'pro', state: EMPTY_PROPLUS_STATE_V2 },
    read_only: { plan: 'free' },
    旅行なし: { activeTripId: null },
    終了した旅行: { archived: '2026-12-07T00:00:00.000Z' },
    行だけ終了: { trip: { archived_at: '2026-12-07T00:00:00.000Z' } },
    終了日の後: { trip: { started_at: '2026-12-01', ended_at: '2026-12-05' } },
    行を読めない: { failRead: true },
    行が無い: { missing: true },
    保存が読めない: { loadStatus: { status: 'blocked', reason: 'read_error' } },
    削除の途中: { deleteIncomplete: true },
  };
  for (const [label, o] of Object.entries(cases)) {
    for (const os of ['ios', 'android']) {
      const now = await view({ ...o, os });
      assert.ok(now.text.includes(CLASSIC), `${label}\n${now.text}`);
      assert.ok(!now.text.includes(t('proplus.tripHome.more.heading')), label);
      assert.deepEqual(now, await view({ ...o, os, text: BEFORE }), `${label}/${os}`);
    }
  }
});

test('旅行中の並び：見出し → 知らせ → 次の予定 → 予算 → カード → 行 → そのほかの機能 → 旅行とレート', async () => {
  const app = await mount({});
  const text = app.text();
  assert.ok(!text.includes(CLASSIC) && app.log.sections === 0, text);
  inOrder(
    text, '旅行7', t('proplus.tripHome.badge.day', { day: 2 }), '(受け箱)', t('proplus.tripHome.next.label'), '11:00', '予定a', t('history.summary.remainingBudget'),
    t('proplus.tripHome.heading.during'), 'Pro+', t('proplus.hub.title'), t('proplus.lists.shopping.title'), t('proplus.feature.map.title'), t('proplus.tripHome.card.packing'),
    t('proplus.reminders.title'), t('proplus.notes.title'), t('proplus.attachments.title'), t('proplus.tripHome.records'), `[${t('proplus.tripHome.more.heading')}]`,
    t('trip.action.edit'), t('settings.hero.switch'), `[${t('settings.section.tripRate')}]`,
  );
  assert.ok(!text.includes('(AI翻訳)'));
  await app.close();
  const android = await mount({ os: 'android' });
  inOrder(android.text(), t('settings.hero.switch'), '(AI翻訳)', `[${t('settings.section.tripRate')}]`);
  await android.close();
});

test('出発前の並び：出発まで → カード → 予算 → 案内。行は無い。日付なしは旅行中の並びで「◯日目」を出さない', async () => {
  const before = await mount({
    trip: { started_at: '2026-12-20', ended_at: '2026-12-23' },
    state: data({ events: [event('f', '2026-12-20T23:00', { kind: 'transport' })] }),
  });
  inOrder(
    before.text(), '旅行7', t('proplus.lists.phase.before_departure'), t('proplus.tripHome.before.label'), t('proplus.tripHome.before.days', { count: 12 }),
    '予定f', t('proplus.tripHome.before.packing'), t('proplus.tripHome.heading.before'), t('proplus.attachments.title'), t('tripCreated.summary.budget'),
    t('proplus.tripHome.before.note'), `[${t('proplus.tripHome.more.heading')}]`,
  );
  assert.ok(!before.text().includes(t('proplus.tripHome.records')));
  const departure = before.names().find((n) => n.includes('予定f') && !n.startsWith(t('proplus.hub.title')));
  assert.deepEqual(await before.tap(departure), [to('/proplus/schedule', { date: '2026-12-20', event: 'f' })]);
  assert.deepEqual(await at(before, t('proplus.tripHome.before.packing')), to('/proplus/lists', { kind: 'packing', scope: 'trip', tripId: '7' }));
  assert.equal((await at(before, t('proplus.attachments.title'))).pathname, '/proplus/attachments');
  await before.close();

  const undated = await mount({ trip: { started_at: null, ended_at: null } });
  assert.ok(undated.text().includes(t('proplus.tripHome.heading.during')) && !undated.text().includes(t('proplus.tripHome.badge.day', { day: 2 })), undated.text());
  await undated.close();
});

test('旅行中の押せる物は、全部が行き先を持つ。地図のボタンは外の地図を開く hook を呼ぶ', async () => {
  const app = await mount({});
  const scheduleTo = await at(app, t('proplus.tripHome.next.label'));
  assert.ok(scheduleTo.pathname.startsWith('/proplus/'), JSON.stringify(scheduleTo));
  assert.deepEqual(await app.tap(t('proplus.mapLink.open.a11y', { name: '王宮' })), []);
  assert.deepEqual(app.log.maps, [{ mapUrl: MAP_URL }]);
  const remind = app.names().find((n) => n.includes(t('proplus.tripHome.remind', { time: '10:30' })));
  assert.deepEqual(await app.tap(remind), [to('/proplus/reminders-edit', { tripId: '7', eventId: 'a' })]);
  const paths = {};
  for (const key of [
    'proplus.hub.title', 'proplus.lists.shopping.title', 'proplus.feature.map.title', 'proplus.tripHome.card.packing', 'proplus.reminders.title', 'proplus.notes.title',
    'proplus.attachments.title', 'proplus.tripHome.records', 'proplus.tripHome.more.daily', 'proplus.feature.schedule.title', 'proplus.assist.title', 'trip.action.edit',
    'proplus.search.title', 'settings.title', 'settings.row.tripList', 'settings.row.rateSetup', 'fx.settings.title', 'nav.tripRecords', 'nav.tripCreate',
  ]) {
    const name = app.names().find((n) => n === t(key)) ?? named(app, t(key));
    const [pushed] = await app.tap(name);
    paths[key] = typeof pushed === 'string' ? pushed : `${pushed.pathname}${pushed.params.kind ? `?${pushed.params.kind}&${pushed.params.scope}` : ''}`;
  }
  assert.deepEqual(paths, {
    'proplus.hub.title': '/proplus/trip-hub',
    'proplus.lists.shopping.title': '/proplus/lists?shopping&trip',
    'proplus.feature.map.title': '/proplus/map',
    'proplus.tripHome.card.packing': '/proplus/lists?packing&trip',
    'proplus.reminders.title': '/proplus/reminders',
    'proplus.notes.title': '/proplus/notes',
    'proplus.attachments.title': '/proplus/attachments',
    'proplus.tripHome.records': '/trip-records',
    'proplus.tripHome.more.daily': '/proplus/lists?shopping&daily',
    'proplus.feature.schedule.title': '/proplus/schedule',
    'proplus.assist.title': '/proplus/assist',
    'trip.action.edit': '/trip-edit',
    'proplus.search.title': '/proplus/search',
    'settings.title': '/settings',
    'settings.row.tripList': '/trip-list',
    'settings.row.rateSetup': '/rate-setup',
    'fx.settings.title': '/fx-settings',
    'nav.tripRecords': '/trip-records',
    'nav.tripCreate': '/trip-create',
  });
  await app.tap(t('settings.hero.switch'));
  assert.equal(app.log.switched, 1);
  for (const [name, found] of app.press) assert.equal(found.role, 'button', name);
  await app.close();
});

test('読み上げの名前：ホームの押せる物は全部が名前を持ち、カード・次の予定・予算は中の文をまとめて読む', async () => {
  // ホームの外（今の「旅行とレート」の行・切り替えなどの SettingRow）は名前を渡さない
  const outside = new Set([
    ...['settings.row.tripList', 'settings.row.rateSetup', 'fx.settings.title', 'nav.tripRecords', 'nav.tripCreate', 'trip.action.edit', 'settings.hero.switch', 'proplus.assist.title'].map((k) => t(k)),
    t('proplus.tripHome.more.daily'), t('proplus.feature.schedule.title'),
  ]);
  for (const o of [{}, { state: data({ events: [event('d', '2026-12-08T00:00', { allDay: true })] }) }, { trip: { started_at: '2026-12-20', ended_at: '2026-12-23' } }]) {
    const app = await mount(o);
    for (const [name, found] of app.press) if (!outside.has(name)) assert.equal(found.label, name, `名前が無い：${name}`);
    await app.close();
  }
  const app = await mount({});
  const names = app.names();
  for (const name of [
    [t('proplus.tripHome.next.label'), t('proplus.tripHome.next.left.hours', { hours: 2 }), '11:00', '予定a', '王宮'],
    [t('proplus.lists.shopping.title'), t('proplus.tripHome.card.toBuy', { count: 1 }), '品s'],
  ].map((parts) => parts.reduce((a, b) => t('proplus.ui.listJoin', { a, b })))) assert.ok(names.includes(name), `${name}\n${names.join(' / ')}`);
  assert.ok([...app.log.viewNames].some((x) => x.startsWith(t('history.summary.remainingBudget')) && x.includes(t('proplus.tripHome.budget.used', { percent: 2 }))), [...app.log.viewNames].join(' / '));
  await app.close();
});

test('今日の分が終わったら明日の予定。日付の付く時刻は小さい字で折り返し、ボタンも出す', async () => {
  const past = event('p', '2026-12-08T07:00');
  const app = await mount({ state: data({ events: [past, event('a', '2026-12-09T10:00')] }) });
  assert.ok(app.text().includes(t('proplus.todayFlow.next')) && !app.text().includes(t('proplus.tripHome.next.label')), app.text());
  assert.ok(!app.names().includes(t('proplus.tripHome.addEvent')), app.names().join(' / '));
  assert.deepEqual(app.log.texts.get('明日 10:00'), { size: 26, lines: undefined, fit: undefined });
  assert.deepEqual(await at(app, t('proplus.todayFlow.next')), to('/proplus/schedule', { date: '2026-12-09', event: 'a' }));
  const remind = app.names().find((n) => n.includes(t('proplus.tripHome.remind', { time: '09:30' })));
  assert.deepEqual(await app.tap(remind), [to('/proplus/reminders-edit', { tripId: '7', eventId: 'a' })]);
  await app.close();
  const later = await mount({ state: data({ events: [past, event('a', '2026-12-13T09:00')] }) });
  assert.equal(later.log.texts.get('12/13（日）09:00').size, 26);
  await later.close();
  const today = await mount({});
  assert.deepEqual(today.log.texts.get('11:00'), { size: 40, lines: 1, fit: true });
  await today.close();
});

test('旅行の終わりまで次が無い：続いている予定・予定を足す・貼り付けて追加', async () => {
  const over = await mount({ state: data({ events: [event('p', '2026-12-08T07:00')] }) });
  assert.ok(over.text().includes(t('proplus.tripHome.none.trip')), over.text());
  await over.close();
  const app = await mount({ state: data({ events: [event('d', '2026-12-07', { allDay: true, endsLocal: '2026-12-09' })] }) });
  assert.ok((await at(app, '予定d')).pathname.startsWith('/proplus/'));
  assert.deepEqual(await at(app, t('proplus.tripHome.addEvent')), to('/proplus/event-edit', { tripId: '7', date: '2026-12-08' }));
  assert.deepEqual(await at(app, t('proplus.import.entry')), to('/proplus/import', { tripId: '7' }));
  await app.close();
});

test('予算が未設定の時だけ、予算のカードが旅行の編集へ。名前に中の文が入る', async () => {
  const app = await mount({ trip: { budget_jpy: 0 } });
  const name = named(app, t('history.summary.remainingBudget'));
  assert.ok(name.includes(t('trip.budgetUnset')) && name.includes(t('converter.status.purchased')), name);
  assert.deepEqual(await app.tap(name), [to('/trip-edit', { id: '7' })]);
  await app.close();
  const set = await mount({});
  assert.ok(!set.names().some((n) => n.startsWith(t('history.summary.remainingBudget'))));
  await set.close();
});

test('長い「あと◯日」は字を小さくして折り返す。桁の多い額・大きい文字は 1 行に 1 つで、額は折らずに縮める。補足は 3 行', async () => {
  for (const [days, size] of [['Noch 3 Tage', 40], ['Noch 12 Tage', 28], ['Mancano 12 giorni', 28]]) {
    const app = await mount({ trip: { started_at: '2026-12-20', ended_at: '2026-12-23' }, words: { 'proplus.tripHome.before.days': days } });
    assert.deepEqual(app.log.texts.get(days), { size, lines: undefined, fit: undefined }, days);
    await app.close();
  }
  for (const [o, count] of [[{}, 0], [{ trip: { budget_jpy: 999999 } }, 0], [{ trip: { budget_jpy: 1000000 } }, 3], [{ fontScale: 1.35 }, 3],
    [{ trip: { target_currency: 'USD', budget_jpy: 9999 }, shown: '$9,999.00' }, 0], [{ trip: { target_currency: 'USD', budget_jpy: 10000 }, shown: '$10,000.00' }, 3]]) {
    const app = await mount(o);
    const texts = [...app.log.texts].filter(([text]) => /^[¥$]/.test(text));
    if (o.shown) assert.ok(app.log.texts.has(o.shown), JSON.stringify(texts));
    assert.equal(app.text().split('(段)').length - 1, count, JSON.stringify([o, texts]));
    for (const [text, { lines, fit }] of texts) assert.deepEqual([lines, fit], [1, true], text);
    assert.equal(app.log.texts.get('品s').lines, 3);
    await app.close();
  }
});

test('合計を読めない時は 1 行に 1 つにして、文は縮めず折り返す', async () => {
  const app = await mount({ failTotals: true });
  assert.equal(app.text().split('(段)').length - 1, 3, app.text());
  const failed = app.log.lines.filter((x) => x.text === t('tripCsvExport.failed'));
  // 見出しの右・購入済み・候補・予算と、この旅行の記録の行
  assert.ok(failed.length >= 5 && failed.every((x) => x.lines === undefined && x.fit === undefined), JSON.stringify(failed));
  await app.close();
});

test('閲覧のみの旅行には「旅行を編集」を出さない。ほかの入口は残る', async () => {
  const app = await mount({ readOnly: true });
  assert.ok(app.text().includes(t('proplus.tripHome.heading.during')), app.text());
  assert.ok(!app.names().includes(t('trip.action.edit')), app.names().join(' / '));
  assert.ok(app.names().includes(t('settings.hero.switch')));
  await app.close();
});

test('出発の日が来たかは端末の日付で見る（一番近い予定が、まだ前の日の国でも旅行中の並び）', async () => {
  const app = await mount({
    trip: { started_at: '2026-12-08', ended_at: '2026-12-12' },
    state: data({ events: [event('h', '2026-12-08T15:00', { kind: 'lodging', tz: 'America/New_York' })] }),
  });
  assert.ok(app.text().includes(t('proplus.tripHome.badge.day', { day: 1 })), app.text());
  assert.ok(!app.text().includes(t('proplus.tripHome.before.label')), app.text());
  await app.close();
});

test('読み込み中は、見出しと「読み込み中…」だけ。今の一覧は一瞬も描かない（旅行の切り替えの間も）', async () => {
  for (const o of [{ slow: new Promise(() => {}) }, { loadStatus: { status: 'loading' } }]) {
    const app = await mount(o);
    const text = app.text();
    inOrder(text, '旅行7', t('proplus.ui.loading'), `[${t('settings.section.tripRate')}]`);
    assert.ok(!text.includes(t('proplus.tripHome.more.heading')), text);
    assert.deepEqual([app.log.cards, app.log.sections], [0, 0]);
    assert.ok(app.names().includes(t('proplus.search.title')) && app.names().includes(t('settings.title')));
    await app.close();
  }
  const app = await mount({});
  let release;
  app.world.slow = new Promise((resolve) => { release = resolve; });
  await app.switchTo(8);
  inOrder(app.text(), '旅行8', t('proplus.ui.loading'));
  assert.ok(!app.text().includes('予定a'), app.text());
  await app.act(() => release());
  assert.ok(app.text().includes(t('proplus.tripHome.more.heading')), app.text());
  assert.deepEqual([app.log.cards, app.log.sections], [0, 0]);
  await app.close();
});

test('保存が不明の知らせ・開発と検証の知らせ・受け箱。保存が空でも新しいホーム', async () => {
  for (const [o, part] of [
    [{ saveUnknown: true }, t('proplus.notes.saveUnknown')], [{ devPreview: true }, t('proplus.home.devNotice')], [{ qa: true }, t('proplus.home.qaNotice')], [{ planNotice: '(選んだプラン)' }, '(選んだプラン)'],
  ]) {
    const app = await mount(o);
    inOrder(app.text(), part, '(受け箱)', t('proplus.tripHome.next.label'));
    await app.close();
  }
  const plain = await mount({ loadStatus: { status: 'empty' }, state: EMPTY_PROPLUS_STATE_V2 });
  assert.ok(plain.text().includes(t('proplus.tripHome.more.heading')), plain.text());
  for (const part of [t('proplus.notes.saveUnknown'), t('proplus.home.devNotice'), t('proplus.home.qaNotice')]) assert.ok(!plain.text().includes(part), part);
  await plain.close();
});

test('Pro+ の案内：新しいホームで 1 回だけ開く。今の見せ方の人では呼ばれない', async () => {
  for (const loadStatus of [{ status: 'ok' }, { status: 'empty' }]) {
    const app = await mount({ seen: null, loadStatus });
    await app.refocus();
    await app.refocus();
    assert.deepEqual(app.log.pushes, ['/proplus/welcome'], loadStatus.status);
    await app.close();
  }
  for (const o of [
    { gate: false }, { plan: 'free' }, { plan: 'pro', state: EMPTY_PROPLUS_STATE_V2 }, { activeTripId: null }, { archived: '2026-12-07T00:00:00.000Z' },
    { trip: { started_at: '2026-12-01', ended_at: '2026-12-05' } }, { failRead: true }, { missing: true },
  ]) {
    const app = await mount({ seen: null, ...o });
    await app.refocus();
    assert.deepEqual([app.log.kvReads, app.log.pushes], [0, []], JSON.stringify(o));
    await app.close();
  }
});

test('カードは 2 列、文字の大きさの設定が大きい時は 1 列', async () => {
  for (const [fontScale, lines] of [[1, 3], [1.34, 3], [1.35, 6]]) {
    const app = await mount({ fontScale });
    assert.equal(app.text().split('(行)').length - 1, lines, String(fontScale));
    await app.close();
  }
});
