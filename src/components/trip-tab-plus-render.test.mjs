/**
 * UX-02 U8b：旅行タブの Pro+ の区画（`components/proplus/trip-tab-plus.tsx`）と、紹介の 1 行。
 * 本物の旅行タブ・区画・節の描画・帯（`AccessNotice`）・`use-proplus`・読み取り（`use-trip-hub-shared`）・画面の核・紹介の印の入れ物を描く。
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
  '@/lib/proplus/ask-route-core', '@/lib/proplus/proplus-boot-core', '@/lib/proplus/proplus-store-core', '@/lib/proplus/trip-intro-closed-core', '@/lib/rights-settled-core',
  '@/lib/plan-tier-core', '@/utils/locale-date-core',
]) REAL[spec] = await import(new URL(`../${spec.slice(2)}.ts`, import.meta.url));
const { EMPTY_PROPLUS_STATE_V2 } = await import('../lib/proplus/proplus-v2-core.ts');
const { DICTIONARIES } = await import('../i18n/dict/index.ts');
const { createTranslator } = await import('../i18n/i18n-core.ts');
const t = createTranslator(DICTIONARIES, 'ja');
const { settingIconColor: REAL_SETTING_ICON_COLOR } = await import('../theme/tokens.ts');
const { create } = require('zustand');

const textOf = (node) => (node == null || typeof node === 'boolean' ? '' : Array.isArray(node) ? node.map(textOf).join('') : typeof node === 'object' ? textOf(node.props?.children) : String(node));
const UPSELL = t('proplus.hub.upsell');
/** 紹介の行の文（押す物の名前） */
const INTRO = `${UPSELL} ›`;
const BANDS = [t('proplus.ui.access.readOnly'), t('proplus.ui.access.upsell'), t('currentPlan.checking'), t('currentPlan.failed.title')];
const stamp = { createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', deletedAt: null };
const item = (id, tripId) => ({ id, listKind: 'packing', tripId, title: id, quantity: null, category: null, phase: 'before_departure', checked: false, checkedAt: null, placeId: null, memo: '', sortKey: 1, sourceItemId: null, ...stamp });
const event = (tripId, title) => ({ id: `e${tripId}`, tripId, kind: 'sightseeing', title, placeId: null, memo: '', startsLocal: '2999-01-01T10:00', endsLocal: null, tz: 'Asia/Tokyo', endsTz: null, allDay: false, ...stamp });
/** 旅行 7 と 8 の予定が 1 件ずつ */
const DATA = { ...EMPTY_PROPLUS_STATE_V2, events: [event(7, '七の予定'), event(8, '八の予定')], listItems: [item('p', 7)] };
const tripRow = (id) => ({
  id, name: `旅行${id}`, base_currency: 'THB', target_currency: 'JPY', manual_rate: 4.5, budget_jpy: 1000,
  started_at: null, ended_at: null, archived_at: null, rate_mode: null, auto_rate: null, auto_rate_local: null, auto_rate_home: null,
  auto_rate_date: null, auto_rate_provider: null, auto_rate_fetched_at: null,
});

const RIGHTS = {
  settled: { isConfigured: true, isInitialized: true, isLoading: false, customerInfo: {} },
  checking: { isConfigured: true, isInitialized: false, isLoading: true, customerInfo: null },
  failed: { isConfigured: true, isInitialized: true, isLoading: false, customerInfo: null },
};

const focused = new Set();
const useFocusEffect = (callback) => {
  React.useEffect(() => {
    const entry = { callback, cleanup: callback() };
    focused.add(entry);
    return () => { focused.delete(entry); entry.cleanup?.(); };
  }, [callback]);
};

/** 置き場（kv）の偽物。`hold` の間は読みが返らない */
function memoryKv(initial = null) {
  const kv = { value: initial, reads: 0, hold: null };
  kv.get = async () => { kv.reads += 1; if (kv.hold) await kv.hold; return kv.value; };
  kv.set = async (v) => { kv.value = v; };
  return kv;
}

/**
 * @param {object} o `plan`・`data`・`rights`・`gate`（公開の門）・`kv`・`loadStatus`・`activeTripId`・`failRead`
 * 旅行タブ（本物の `trip.tsx`）を描く
 */
/** UX-02 U9a の直前の版の旅行タブ（虫眼鏡が無い） */
const BEFORE_U9A = execFileSync('git', ['show', '1a5d44f4:src/app/(tabs)/trip.tsx'], { encoding: 'utf8' });

async function mount(o = {}) {
  const { saveUnknown = false, qa = false, devPreview = false, planNotice = null, assistant = true, slow = null, plan = 'free', data = EMPTY_PROPLUS_STATE_V2, rights = 'settled', gate = true, kv = memoryKv(), loadStatus = { status: 'ok' }, activeTripId = 7, startsOn = null } = o;
  const log = { searches: 0, loads: 0, tripReads: [], sections: 0, pushes: [], press: new Map(), seen: [], retries: 0 };
  const world = { failRead: o.failRead ?? false, slow };
  const purchases = create(() => ({ ...RIGHTS[rights], planTier: plan, isPro: plan !== 'free' }));
  const files = create(() => ({
    data, loadStatus, deleteIncomplete: false, saveUnknown, source: null, filesPresent: false,
    status: loadStatus.status === 'blocked' ? 'blocked' : loadStatus.status === 'loading' ? 'loading' : 'idle',
    blockedReason: loadStatus.status === 'blocked' ? loadStatus.reason : null,
    load: async () => { log.loads += 1; },
  }));
  const tripOf = new Map([[7, { id: 7, archived_at: null }], [8, { id: 8, archived_at: null }]]);
  const trips = create(() => ({ activeTrip: activeTripId === null ? null : tripOf.get(activeTripId) }));
  const press = (name, fn) => log.press.set(name, fn);
  /** 描いた文は、その時の使用中の旅行と一緒に全部ためる（切り替えの直後の 1 回も見る） */
  const see = (text) => log.seen.push([trips.getState().activeTrip?.id ?? null, text]);
  const Text = ({ children }) => { see(textOf(children)); return h('text', null, children, '\n'); };
  const View = host('view');
  const rn = {
    ScrollView: host('scroll'), View,
    // 旅行タブの時計の後ろの濃さ（写真の帯は trip-cover-home-render.test.mjs）
    Animated: { Value: class { setValue() {} } },
    Pressable: ({ children, onPress, accessibilityLabel }) => { press(accessibilityLabel ?? textOf(children), onPress); return h('btn', null, children); },
    StyleSheet: { create: (x) => x },
  };
  const router = { push: (x) => log.pushes.push(x) };
  const tokens = { color: {}, radius: {}, spacing: {}, settingIconColor: REAL_SETTING_ICON_COLOR };
  const i18n = { useT: () => t, useAppLanguage: () => 'ja' };
  const flags = { SHOW_PRO: true, SHOW_PRO_PLUS: gate, DEV_PRO_PLUS_PREVIEW: devPreview, PRO_PLUS_QA: qa, SHOW_AI_ASSISTANT: assistant };
  const common = { ...REAL, 'react-native': rn, 'expo-router': { router, useFocusEffect, useIsFocused: () => true }, '@/theme/tokens': tokens, '@/i18n': i18n };

  const useProplus = load('hooks/use-proplus.ts', {
    ...common,
    '@/config/ai-gateway': {}, '@/config/ai-gateway-resolved': {}, '@/config/feature-flags': flags, '@/config/limits': {},
    '@/hooks/use-purchases': { useHasTier: (tier) => purchases((s) => REAL['@/lib/plan-tier-core'].isTierAtLeast(s.planTier, tier)), usePurchases: () => ({ refreshCustomerInfo: () => { log.retries += 1; } }) },
    '@/lib/dev-plan-override': { useDevPlanOverride: () => null },
    '@/lib/proplus/proplus-purchase-core': {},
    '@/stores/proplus-store': { useProPlusStore: files },
    '@/stores/purchases-store': { usePurchasesStore: purchases },
  });
  const ui = load('components/proplus/proplus-ui.tsx', {
    ...common, '@/components/themed-text': { ThemedText: Text }, '@/components/ui/LineIcon': { LineIcon: () => null }, '@/hooks/use-proplus': useProplus,
    '@/hooks/use-announce': { useAnnounce: () => {}, useAnnounceTogether: () => {} },
  });
  const shared = load('hooks/use-trip-hub-shared.ts', {
    ...common,
    '@/config/feature-flags': flags, '@/config/limits': { isTripReadOnly: () => false },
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
    readTrip: async (id) => { log.tripReads.push(id); if (world.slow) await world.slow; if (world.failRead) throw new Error('x'); return { ...tripRow(id), started_at: startsOn }; },
    readTotals: async () => ({ purchasedCount: 0, candidateCount: 0, purchasedTotalJpy: 0, candidateTotalJpy: 0 }),
    readCategoryTotals: async () => null,
  };
  const row = ({ label, value, onPress }) => { press(label, onPress); see(`${label}=${value ?? ''}`); return h('row', null, `${label}=${value ?? ''}`, '\n'); };
  const parts = {
    '@/components/themed-text': { ThemedText: Text }, '@/components/ui/LineIcon': { LineIcon: () => null },
    // 節の部品が配色のために読む物。旅行タブは配色を渡さないので、四角は描かれない（描かれたら落ちる）
    '@/components/domain/ColorIcon': { ColorIcon: () => { throw new Error('旅行タブに配色の四角は出さない'); } },
    '@/components/domain/feature-icons': load('components/domain/feature-icons.ts'),
    '@/config/trip-colors': load('config/trip-colors.ts'),
    '@/components/ui/SecondaryButton': { SecondaryButton: ({ title, onPress }) => { press(title, onPress); return h('button', null, title, '\n'); } },
    '@/components/ui/SectionCard': { SectionCard: View },
    '@/components/ui/SettingRow': { SettingRow: row },
    '@/components/proplus/proplus-ui': { ...ui, LinkRow: ({ title, sub }) => { see(`${title}|${sub ?? ''}`); return h('row', null, title, '\n'); } },
  };
  const sections = load('components/proplus/trip-hub-sections.tsx', { ...common, ...parts });
  const introStore = REAL['@/lib/proplus/trip-intro-closed-core'].createIntroClosedStore(kv);
  const plus = load('components/proplus/trip-tab-plus.tsx', {
    ...common, ...parts,
    react: React,
    // 翻訳タブが出ない端末（iOS 以外）だけ、区画の最後に AI 翻訳の行を置く。行の中身は proplus-new-entries-render.test.mjs
    'react-native': { ...rn, Platform: { OS: o.os ?? 'ios' } },
    '@/components/domain/AiTranslateEntry': { AiTranslateEntry: () => h('view', null, '(AI翻訳)\n') },
    '@/components/domain/DevPlanSection': { useDevPlanNoticeText: () => planNotice },
    '@/components/proplus/share-inbox-notice': { ShareInboxNotice: () => h('view', null, '(受け箱)\n') },
    '@/components/proplus/trip-hub-sections': sections,
    // AI の相談の入口は本物の門
    '@/config/assist-gate': load('config/assist-gate.ts', { '@/lib/proplus/ask-route-core': REAL['@/lib/proplus/ask-route-core'], './feature-flags': flags }),
    '@/config/feature-flags': flags,
    '@/hooks/use-proplus': useProplus,
    '@/hooks/use-rate-labels': { useRateLabels: () => ({ noConversion: '変換なし', rateUnset: 'レート未設定' }) },
    '@/hooks/use-trip-hub': { useTripHub: (id) => shared.useTripHubFrom(readers, id) },
    '@/i18n/region-format': { REGION_FORMAT: { clock: '24h' } },
    '@/lib/proplus/device-services': { deviceTimeZone: () => 'Asia/Tokyo' },
    '@/lib/proplus/trip-intro-closed': { tripIntroClosedStore: introStore },
    '@/stores/trip-store': { useTripStore: trips },
  });
  const none = () => null;
  // 虫眼鏡（UX-02 U9a）は本物。描いた押せる所を数える
  const search = load('components/domain/ProPlusSearchButton.tsx', {
    ...common,
    'react-native': { ...rn, TouchableOpacity: () => { log.searches += 1; return h('view', null, '(虫眼鏡)\n'); } },
    'expo-symbols': { SymbolView: none },
    '@/hooks/use-proplus': useProplus,
    '@/lib/proplus/proplus-access-core': await import('../lib/proplus/proplus-access-core.ts'),
  });
  const screen = load('app/(tabs)/trip.tsx', {
    ...common,
    'react-native-safe-area-context': { SafeAreaView: View },
    'expo-status-bar': { StatusBar: () => null },
    '@/components/themed-text': { ThemedText: host('heading') }, '@/components/ui/LineIcon': { LineIcon: () => null },
    '@/components/ui': { LineIcon: () => null, SettingRow: none, SettingSection: ({ title }) => h('group', null, `[${title}]\n`) },
    '@/components/domain/ActiveTripSwitchSheets': { ActiveTripSwitchSheets: none },
    '@/components/domain/CurrentTripCard': { CurrentTripCard: () => h('view', null, '(カード)\n') },
    '@/components/domain/SettingsGearButton': { SettingsGearButton: none },
    '@/components/domain/ProPlusSearchButton': search,
    '@/components/proplus/trip-tab-plus': { TripTabPlus: () => { log.sections += 1; return h(plus.TripTabPlus); } },
    // 下の `useTrips` は旅行なし＝契約中でも今の見せ方（区画の守りを残す）。新しいホームは plus-home-render.test.mjs
    '@/components/proplus/plus-home': { PlusHome: () => assert.fail('この試験では旅行ホームを置かない') },
    '@/hooks/use-active-trip-switch': { useActiveTripSwitch: () => ({ trips: [], setShowSwitch: none }) },
    '@/hooks/use-active-trip-rate': { useActiveTripRate: () => null },
    '@/hooks/use-fx-actions': { useFxEntryVisible: () => false },
    '@/hooks/use-history': { useHistory: () => ({ budgetTotals: {}, reload: none }) },
    '@/hooks/use-proplus': useProplus,
    '@/hooks/use-rate-labels': { useRateLabels: () => ({}) },
    '@/hooks/use-trips': { useTrips: () => ({ activeTrip: null, isReadOnlyTrip: () => false }) },
    '@/utils/format': { formatShortRate: none },
    '@/utils/home-currency-core': { isDomesticTrip: () => false, tripHomeCurrency: () => 'JPY' },
    '@/utils/rate-source-core': { rateFormatSource: () => null },
    '@/utils/tab-scroll-reset': { registerTabScrollReset: () => () => {} },
  }, o.tripText).default;

  focused.clear();
  const app = await render(h(screen));
  const flush = () => app.act(() => new Promise((resolve) => setTimeout(resolve, 5)));
  await flush();
  const count = (part) => app.text().split(part).length - 1;
  return {
    log, world, kv, files, purchases, flush,
    text: () => app.text(),
    intros: () => count(UPSELL),
    bands: () => BANDS.reduce((n, band) => n + count(band), 0),
    tap: async (name) => { const fn = log.press.get(name); assert.ok(fn, `押せる物が無い：${name}（${[...log.press.keys()].join(' / ')}）`); await app.act(fn); await flush(); },
    act: async (fn) => { await app.act(fn); await flush(); },
    switchTo: (id) => app.act(() => trips.setState({ activeTrip: tripOf.get(id) })),
    rerender: async () => { await app.rerender(h(screen)); await flush(); },
    refocus: async () => { await app.act(() => { for (const e of focused) { e.cleanup?.(); e.cleanup = e.callback(); } }); await flush(); },
    close: () => app.unmount(),
  };
}
const NOW = new Date('2026-12-08T09:00:00+09:00');
const NONE = new Set();
const ALL_TRIPS = async () => [];

test('公開の門が閉：部品を置かず、Pro+ の保存・紹介の印・しおりの旅行を読まない。見える物は今のまま', async () => {
  for (const plan of ['free', 'pro', 'pro_plus']) for (const data of [EMPTY_PROPLUS_STATE_V2, DATA]) for (const rights of Object.keys(RIGHTS)) {
    for (const loadStatus of [{ status: 'ok' }, { status: 'blocked', reason: 'read_error' }]) {
      const label = `${plan}/${rights}/${loadStatus.status}`;
      const app = await mount({ gate: false, plan, data, rights, loadStatus });
      await app.refocus();
      assert.deepEqual([app.log.sections, app.log.loads, app.kv.reads, app.log.tripReads.length], [0, 0, 0, 0], label);
      assert.equal(app.text(), `${t('tabs.trip')}|(カード)\n|[${t('settings.section.tripRate')}]\n`, label);
      assert.equal(app.log.searches, 0, label);
      const current = app.text();
      await app.close();
      const before = await mount({ gate: false, plan, data, rights, loadStatus, tripText: BEFORE_U9A });
      assert.equal(before.text(), current, `直前の版と同じ：${label}`);
      await before.close();
    }
  }
});

test('公開の門が開：同じ数え方で、部品は 1 つ・読みが在る（上の 0 が空振りでない事の確かめ）', async () => {
  const app = await mount({ loadStatus: { status: 'ok' } });
  assert.ok(app.log.sections >= 1);
  assert.deepEqual([app.log.loads, app.kv.reads, app.log.tripReads.length > 0], [1, 1, true]);
  // カードと「旅行とレート」の間
  const text = app.text();
  assert.ok(text.indexOf('(カード)') < text.indexOf(UPSELL) && text.indexOf(UPSELL) < text.indexOf(`[${t('settings.section.tripRate')}]`), text);
  await app.close();
  const pro = await mount({ plan: 'pro_plus', data: DATA });
  assert.ok(pro.log.searches >= 1 && pro.text().includes('(虫眼鏡)'), '門が開の Pro+ では虫眼鏡が出る（上の 0 が空振りでない）');
  await pro.close();
});

test('帯と紹介の数：権利 × 確認の状態 × 閉じた／閉じていない', async () => {
  const cases = [
    // [名前, プラン, データ, 確認, 閉じていない時の紹介, 帯]
    ['無料・データなし（払い戻しの後も同じ）', 'free', EMPTY_PROPLUS_STATE_V2, 'settled', 1, []],
    ['Pro・データなし', 'pro', EMPTY_PROPLUS_STATE_V2, 'settled', 1, []],
    ['確認中・データなし', 'free', EMPTY_PROPLUS_STATE_V2, 'checking', 0, [t('currentPlan.checking')]],
    ['確かめられない・データなし', 'free', EMPTY_PROPLUS_STATE_V2, 'failed', 0, [t('currentPlan.failed.title')]],
    ['期限切れ（見るだけ）', 'free', DATA, 'settled', 0, [t('proplus.ui.access.readOnly')]],
    ['確認中・データあり', 'free', DATA, 'checking', 0, [t('currentPlan.checking')]],
    ['確かめられない・データあり', 'free', DATA, 'failed', 0, [t('currentPlan.failed.title')]],
    ['契約中', 'pro_plus', DATA, 'settled', 0, []],
    ['契約中・データなし', 'pro_plus', EMPTY_PROPLUS_STATE_V2, 'settled', 0, []],
  ];
  for (const [name, plan, data, rights, intros, bands] of cases) {
    for (const closed of [false, true]) {
      const label = `${name}/閉じた=${closed}`;
      const app = await mount({ plan, data, rights, kv: memoryKv(closed ? '[7]' : null) });
      assert.equal(app.intros(), closed ? 0 : intros, `紹介：${label}\n${app.text()}`);
      assert.equal(app.bands(), bands.length, `帯：${label}\n${app.text()}`);
      for (const band of bands) assert.ok(app.text().includes(band), label);
      await app.close();
    }
  }
});

test('無料の人：紹介の行はプランへ。行も大きい 1 枚も出ない。×で、その旅行では描き直しても出ない。別の旅行では出る', async () => {
  const app = await mount({});
  assert.equal(app.intros(), 1);
  assert.ok(!app.text().includes(t('proplus.feature.schedule.title') + '=') && !app.text().includes(t('nav.tripRecords')), app.text());
  await app.tap(INTRO);
  assert.deepEqual(app.log.pushes, ['/pro']);
  await app.tap(t('common.close'));
  assert.equal(app.intros(), 0);
  assert.equal(app.kv.value, '[7]');
  await app.rerender();
  await app.refocus();
  assert.equal(app.intros(), 0);
  await app.switchTo(8);
  await app.flush();
  assert.equal(app.intros(), 1, '別の旅行では出る');
  await app.switchTo(7);
  await app.flush();
  assert.equal(app.intros(), 0);
  await app.close();
  const again = await mount({ kv: app.kv });
  assert.equal(again.intros(), 0, '起動し直しても出ない');
  await again.close();
});

test('紹介の印をまだ読めていない間は出さない。読めたら出る。閉じた旅行は一瞬も出ない', async () => {
  for (const [saved, after] of [[null, 1], ['[7]', 0]]) {
    const kv = memoryKv(saved);
    let release;
    kv.hold = new Promise((resolve) => { release = resolve; });
    const app = await mount({ kv });
    assert.equal(app.intros(), 0, '読めていない間');
    await app.act(() => release());
    assert.equal(app.intros(), after);
    assert.equal(app.log.seen.some(([, text]) => text === INTRO), after === 1);
    await app.close();
  }
});

test('Pro+：次の予定・行・AI に相談が 1 回ずつ。「旅行の記録」の行は無い。見るだけは帯 1 つと同じ行で、AI に相談は無い', async () => {
  const full = await mount({ plan: 'pro_plus', data: DATA });
  for (const part of ['七の予定', t('proplus.feature.schedule.title'), t('proplus.assist.title')]) assert.ok(full.text().includes(part), part);
  assert.equal(full.text().split('(受け箱)').length - 1, 1, '共有されたお店の知らせは 1 つ');
  assert.equal(full.text().split(`${t('proplus.assist.title')}=`).length - 1, 1);
  assert.ok(!full.text().includes(t('nav.tripRecords')));
  await full.tap(t('proplus.assist.title'));
  assert.deepEqual(full.log.pushes, [{ pathname: '/proplus/assist', params: { tripId: '7' } }]);
  await full.close();
  const readOnly = await mount({ data: DATA });
  assert.equal(readOnly.bands(), 1);
  assert.ok(readOnly.text().includes(t('proplus.feature.schedule.title')) && !readOnly.text().includes(t('proplus.assist.title')));
  // 帯 → 受け箱の知らせ → 次の予定 の順
  const text = readOnly.text();
  assert.ok(text.indexOf(t('proplus.ui.access.readOnly')) < text.indexOf('(受け箱)') && text.indexOf('(受け箱)') < text.indexOf('七の予定'), text);
  await readOnly.close();
});

test('旅行を切り替えた直後：前の旅行の持ち物の進みは 1 回も描かれない', async () => {
  // 出発前の旅行（持ち物の進みが出る）。旅行 7 は 1 個、旅行 8 は 2 個
  const data = { ...DATA, listItems: [item('p', 7), item('q', 8), item('r', 8)] };
  const [seven, eight] = [1, 2].map((total) => t('proplus.hub.packing', { checked: 0, total }));
  const app = await mount({ plan: 'pro_plus', data, startsOn: '2027-01-10' });
  assert.ok(app.log.seen.some(([id, text]) => id === 7 && text === seven), app.text());
  let release;
  app.world.slow = new Promise((resolve) => { release = resolve; });
  app.log.seen.length = 0;
  await app.switchTo(8);
  await app.act(() => release());
  assert.ok(app.log.seen.some(([id, text]) => id === 8 && text === eight), app.text());
  assert.deepEqual(app.log.seen.filter(([id, text]) => id === 8 && text === seven), []);
  await app.close();
});

test('旅行を切り替えた直後：前の旅行の予定は 1 回も描かれない（読みが返る前も後も）', async () => {
  const app = await mount({ plan: 'pro_plus', data: DATA });
  assert.ok(app.log.seen.some(([id, text]) => id === 7 && text.includes('七の予定')));
  let release;
  app.world.slow = new Promise((resolve) => { release = resolve; });
  app.log.seen.length = 0;
  await app.switchTo(8);
  await app.act(() => release());
  assert.ok(app.log.seen.some(([id, text]) => id === 8 && text.includes('八の予定')), '新しい旅行は出る');
  assert.deepEqual(app.log.seen.filter(([id, text]) => id === 8 && text.includes('七の予定')), []);
  await app.close();
});

test('読めない保存：帯 1 つ・紹介 0。戻るたびに 1 回だけ読み直す', async () => {
  const app = await mount({ loadStatus: { status: 'blocked', reason: 'read_error' } });
  assert.equal(app.intros(), 0);
  assert.equal(app.text().split(t('proplus.ui.access.blocked', { reason: 'read_error' })).length - 1, 1, app.text());
  assert.equal(app.log.loads, 1);
  await app.rerender();
  assert.equal(app.log.loads, 1);
  await app.refocus();
  assert.equal(app.log.loads, 2);
  await app.close();
});

test('旅行の行を読めない：Pro+ には文と「やり直し」（押すと読み直す）。無料の人には何も出さない', async () => {
  const full = await mount({ plan: 'pro_plus', data: DATA, failRead: true });
  assert.ok(full.text().includes(t('tripCsvExport.failed')), full.text());
  full.world.failRead = false;
  const before = full.log.tripReads.length;
  await full.tap(t('tripCsvExport.retry'));
  assert.ok(full.log.tripReads.length > before);
  assert.ok(full.text().includes('七の予定'), full.text());
  await full.close();
  const free = await mount({ failRead: true });
  assert.ok(!free.text().includes(t('tripCsvExport.failed')) && free.intros() === 0);
  await free.close();
});

test('無料の人に、Pro+ の保存の「読み込み中」を見せない', async () => {
  const app = await mount({ loadStatus: { status: 'loading' } });
  assert.ok(!app.text().includes(t('proplus.ui.loading')), app.text());
  assert.equal(app.intros(), 0);
  await app.close();
});

const place = (id, tripId, over = {}) => ({ id, tripId, name: id, ...stamp, ...over });
const MAP = t('proplus.feature.map.title');
const SHOPPING = t('proplus.lists.shopping.title');

test('旅行が無い：Pro+ のホームで開けた地図（全部の場所）と日常の買い物に、ここから行ける（UX-02 U9b）', async () => {
  const places = [place('a', 7), place('b', null), place('c', 8, { deletedAt: 'x' })];
  const withPlaces = { ...EMPTY_PROPLUS_STATE_V2, places };
  // Pro+：消した物を除く全部の場所の数と、まだ 1 件も無い日常の買い物
  const full = await mount({ plan: 'pro_plus', data: withPlaces, activeTripId: null });
  assert.ok(full.text().includes(`${MAP}=${t('proplus.home.placeCount', { count: 2 })}`), full.text());
  assert.ok(full.text().includes(`${SHOPPING}=${t('proplus.hub.shoppingDaily', { count: 0 })}`), full.text());
  await full.tap(MAP);
  await full.tap(SHOPPING);
  assert.deepEqual(full.log.pushes, ['/proplus/map', { pathname: '/proplus/lists', params: { kind: 'shopping', scope: 'daily' } }]);
  await full.close();
  // 見るだけ：地図は見られる。日常の買い物が 0 件なら、見る物が無いので行は無い（足せない）
  const lapsed = await mount({ plan: 'free', data: withPlaces, activeTripId: null });
  assert.ok(lapsed.text().includes(`${MAP}=`) && !lapsed.text().includes(`${SHOPPING}=`), lapsed.text());
  await lapsed.close();
  // 無料・Pro（データなし）と、読めない保存には出さない
  for (const o of [{ plan: 'free' }, { plan: 'pro' }, { plan: 'pro_plus', data: withPlaces, loadStatus: { status: 'blocked', reason: 'read_error' } }]) {
    const app = await mount({ ...o, activeTripId: null });
    assert.ok(!app.text().includes(`${MAP}=`) && !app.text().includes(`${SHOPPING}=`), app.text());
    await app.close();
  }
});

test('翻訳タブが出ない端末（iOS 以外）だけ、区画の最後に AI 翻訳の行。iPhone の画面には足さない（UX-02 U9b）', async () => {
  for (const o of [{ plan: 'pro_plus', data: DATA }, { plan: 'free' }, { plan: 'pro_plus', activeTripId: null }, { plan: 'free', failRead: true }, { plan: 'pro_plus', loadStatus: { status: 'loading' } }, { plan: 'free', data: DATA }]) {
    const ios = await mount(o);
    assert.ok(!ios.text().includes('(AI翻訳)'), JSON.stringify(o));
    await ios.close();
    for (const os of ['android', 'web']) {
      const other = await mount({ ...o, os });
      const text = other.text();
      assert.equal(text.split('(AI翻訳)').length, 2, `${os} ${JSON.stringify(o)}\n${text}`);
      assert.ok(text.indexOf('(AI翻訳)') > text.indexOf('(受け箱)'), text);
      await other.close();
    }
  }
  const shut = await mount({ os: 'android', gate: false });
  assert.ok(!shut.text().includes('(AI翻訳)'));
  await shut.close();
});

test('旅行が無い・無料の人には、日常の買い物の行も地図の行も出さず、Pro+ の人の日常の買い物の行は 1 つ', async () => {
  const listItems = [{ ...item('d', null), listKind: 'shopping', phase: null }];
  const app = await mount({ plan: 'pro_plus', data: { ...EMPTY_PROPLUS_STATE_V2, listItems }, activeTripId: null });
  assert.equal(app.text().split(`${SHOPPING}=`).length, 2, app.text());
  assert.ok(app.text().includes(`${SHOPPING}=${t('proplus.hub.shoppingDaily', { count: 1 })}`), app.text());
  await app.close();
});

test('旅行が無い：日常の買い物の行（紹介・案内は出さない）', async () => {
  const daily = { ...EMPTY_PROPLUS_STATE_V2, listItems: [{ ...item('d', null), listKind: 'shopping', phase: null }] };
  const app = await mount({ plan: 'pro_plus', data: daily, activeTripId: null });
  assert.ok(app.text().includes(t('proplus.lists.shopping.title')) && app.intros() === 0, app.text());
  assert.equal(app.log.tripReads.length, 0);
  await app.close();
});

/** 画面の帯と紹介の数（読めない保存の帯も数える） */
const notices = (app, reason) => app.bands() + app.intros() + (app.text().split(t('proplus.ui.access.blocked', { reason })).length - 1);

test('旅行が無い・旅行の行が読めない × 権利が決まっていない：帯（確かめられない時は再試行つき）がちょうど 1 つ', async () => {
  for (const rights of ['checking', 'failed']) {
    for (const data of [EMPTY_PROPLUS_STATE_V2, DATA]) {
      for (const [name, o] of [['旅行なし', { activeTripId: null }], ['行が読めない', { failRead: true }]]) {
        const label = `${name}/${rights}/データ=${data === DATA}`;
        const app = await mount({ rights, data, ...o });
        assert.equal(app.bands(), 1, `${label}\n${app.text()}`);
        assert.ok(app.text().includes(t(rights === 'checking' ? 'currentPlan.checking' : 'currentPlan.failed.title')), label);
        assert.equal(app.intros(), 0, label);
        if (rights === 'failed') {
          await app.tap(t('currentPlan.retry'));
          assert.equal(app.log.retries, 1, label);
        }
        await app.close();
      }
    }
  }
});

test('帯と紹介はどの組でも 2 つ以上にならない。決まった人の旅行なしには帯を足さない・読み込み中の保存には出さない', async () => {
  let combos = 0;
  for (const plan of ['free', 'pro', 'pro_plus']) for (const rights of Object.keys(RIGHTS)) for (const data of [EMPTY_PROPLUS_STATE_V2, DATA]) {
    for (const loadStatus of [{ status: 'ok' }, { status: 'loading' }, { status: 'blocked', reason: 'read_error' }]) {
      for (const trip of [{}, { activeTripId: null }, { failRead: true }]) for (const closed of [false, true]) {
        const label = `${plan}/${rights}/${data === DATA}/${loadStatus.status}/${JSON.stringify(trip)}/${closed}`;
        const app = await mount({ plan, rights, data, loadStatus, ...trip, kv: memoryKv(closed ? '[7]' : null) });
        const n = notices(app, 'read_error');
        assert.ok(n <= 1, `${label}\n${app.text()}`);
        if (rights === 'settled' && data !== DATA && trip.activeTripId === null) assert.equal(app.bands(), 0, label);
        if (loadStatus.status === 'loading' && data !== DATA && plan !== 'pro_plus') assert.equal(n, 0, label);
        combos += 1;
        await app.close();
      }
    }
  }
  assert.equal(combos, 324);
});

test('保存の結果が分からない時の文・読み込み中の文・開発と検証用の注意書き', async () => {
  const unknown = await mount({ plan: 'pro_plus', data: DATA, saveUnknown: true });
  assert.ok(unknown.text().includes(t('proplus.notes.saveUnknown')), unknown.text());
  await unknown.close();
  const slow = await mount({ plan: 'pro_plus', data: DATA, slow: new Promise(() => {}) });
  assert.ok(slow.text().includes(t('proplus.ui.loading')), slow.text());
  await slow.close();
  const none = await mount({});
  for (const key of ['proplus.home.devNotice', 'proplus.home.qaNotice']) assert.ok(!none.text().includes(t(key)), key);
  await none.close();
  // 開発の Build は契約を装う。検証用の Build は装わない
  for (const [o, part] of [[{ devPreview: true }, t('proplus.home.devNotice')], [{ qa: true }, t('proplus.home.qaNotice')], [{ planNotice: '(選んだプラン)' }, '(選んだプラン)']]) {
    const app = await mount(o);
    assert.ok(app.text().includes(part), part);
    await app.close();
  }
});

test('閉じた印を読むのは紹介の対象の人だけ。AI に相談の門が閉の Build は行を出さない', async () => {
  for (const [plan, data] of [['pro_plus', DATA], ['pro_plus', EMPTY_PROPLUS_STATE_V2], ['free', DATA]]) {
    const app = await mount({ plan, data });
    await app.refocus();
    assert.equal(app.kv.reads, 0, plan);
    await app.close();
  }
  const closed = await mount({ plan: 'pro_plus', data: DATA, assistant: false });
  assert.ok(!closed.text().includes(t('proplus.assist.title')), closed.text());
  await closed.close();
});
