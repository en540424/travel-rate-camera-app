/**
 * UX-02 U9a：右上の虫眼鏡（`ProPlusSearchButton`）と翻訳タブの「AI 翻訳」の行（`AiTranslateEntry`）、それと「入口の表」（計画 §1-5）。
 * 部品・`use-proplus.ts`・権利の判定・機能の一覧は本物。store と端末の口だけが偽物。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

import { h, host, load, render, require } from '../../tools/test-helpers/mini-render.mjs';

globalThis.__DEV__ = false;
register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const boot = await import('../lib/proplus/proplus-boot-core.ts');
const accessCore = await import('../lib/proplus/proplus-access-core.ts');
const permissions = await import('../lib/proplus/proplus-permissions-core.ts');
const purchase = await import('../lib/proplus/proplus-purchase-core.ts');
const { FREE_LIMITS } = await import('../config/limits.ts');
const { DICTIONARIES } = await import('../i18n/dict/index.ts');
const { createTranslator } = await import('../i18n/i18n-core.ts');
const { create } = require('zustand');

const t = createTranslator(DICTIONARIES, 'ja');
const source = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
/** 権利の値ごとの、門・契約・端末のデータ */
const CASES = {
  hidden: { gate: false, pro: true, data: true },
  upsell: { gate: true, pro: false, data: false },
  read_only: { gate: true, pro: false, data: true },
  full: { gate: true, pro: true, data: false },
};

/** 本物の `use-proplus.ts` を、偽の store の上で読み込む */
function env(access, { url = 'https://gateway.invalid', devPreview = false, qa = false, loadStatus = { status: 'ok' } } = {}) {
  const { gate, pro, data } = CASES[access];
  const log = { loads: 0, router: [] };
  const store = create(() => ({ data: { any: data }, loadStatus, status: 'idle', blockedReason: null, saveUnknown: false, load: async () => void (log.loads += 1) }));
  const tier = create(() => ({ pro }));
  const hook = load('hooks/use-proplus.ts', {
    'expo-router': { useFocusEffect: () => {} },
    'react-native': { Alert: {} },
    '@/config/ai-gateway': { AI_CONVERSATION_READY: false },
    '@/config/ai-gateway-resolved': { RESOLVED_AI_GATEWAY_URL: url },
    '@/config/feature-flags': { SHOW_PRO_PLUS: gate, DEV_PRO_PLUS_PREVIEW: devPreview, PRO_PLUS_QA: qa },
    '@/config/limits': { FREE_LIMITS },
    '@/i18n': { useT: () => t },
    '@/hooks/use-purchases': { useHasTier: () => tier((s) => s.pro), usePurchases: () => ({}) },
    '@/lib/dev-plan-override': { useDevPlanOverride: () => null },
    // 開発の見本の契約（simulateEntitlement）は切る：契約の有無は `pro` で決める
    '@/lib/proplus/proplus-access-core': { ...accessCore, resolveProPlusFlags: (f) => ({ flagEnabled: f.showProPlus, simulateEntitlement: false }) },
    '@/lib/proplus/proplus-boot-core': boot,
    '@/lib/proplus/proplus-permissions-core': permissions,
    '@/lib/proplus/proplus-purchase-core': purchase,
    '@/lib/proplus/proplus-store-core': { hasAnyProPlusData: (d) => d.any },
    '@/lib/rights-settled-core': {},
    '@/stores/proplus-store': { useProPlusStore: store },
    '@/stores/purchases-store': {},
  });
  const router = { navigate: (to) => log.router.push(['navigate', to]), push: (to) => log.router.push(['push', to]) };
  return { log, store, tier, hook, router };
}

const drawn = { buttons: [], rows: [] };
const theme = load('theme/tokens.ts');
const passStyle = { create: (o) => o };

function searchButton(e) {
  return load('components/domain/ProPlusSearchButton.tsx', {
    'expo-router': { router: e.router },
    'expo-symbols': { SymbolView: () => null },
    'react-native': { StyleSheet: passStyle, TouchableOpacity: (props) => (drawn.buttons.push(props), h('v', null, props.children)) },
    '@/hooks/use-proplus': e.hook,
    '@/i18n': { useT: () => t },
    '@/lib/proplus/proplus-access-core': accessCore,
    '@/theme/tokens': theme,
  }).ProPlusSearchButton;
}

function aiEntry(e) {
  return load('components/domain/AiTranslateEntry.tsx', {
    'expo-router': { router: e.router },
    'react-native': { View: host('view') },
    '@/components/proplus/plan-compare': { useFeatureStatusLabel: () => (status) => `status:${status}` },
    '@/components/ui/SettingRow': { SettingRow: (props) => (drawn.rows.push(props), h('row', null, props.label)) },
    '@/components/ui/SettingSection': { SettingSection: host('section') },
    '@/hooks/use-proplus': e.hook,
    '@/i18n': { useT: () => t },
  }).AiTranslateEntry;
}

async function draw(make, access, options) {
  drawn.buttons.length = 0;
  drawn.rows.length = 0;
  const e = env(access, options);
  const app = await render(h(make(e)));
  return { e, app };
}

test('虫眼鏡：出すのは full と read_only だけ。歯車と同じ大きさ・色で、読み上げは検索の題。押すと検索（`navigate`）。保存は読みに行かない', async () => {
  for (const access of Object.keys(CASES)) {
    const { e, app } = await draw(searchButton, access);
    const shown = access === 'full' || access === 'read_only';
    equal(drawn.buttons.length, shown ? 1 : 0, access);
    if (shown) {
      const [button] = drawn.buttons;
      equal(button.accessibilityRole, 'button');
      equal(button.accessibilityLabel, t('proplus.search.title'));
      deepEqual([button.style.width, button.style.height], [44, 44]);
      const icon = button.children.props;
      deepEqual([icon.name.ios, icon.size, icon.tintColor], ['magnifyingglass', 24, theme.color.text]);
      button.onPress();
      deepEqual(e.log.router, [['navigate', '/proplus/search']]);
    } else {
      equal(app.text(), '', access);
    }
    equal(e.log.loads, 0, access);
    await app.unmount();
  }
});

test('記録の上の段：虫眼鏡は歯車の左。Pro+ の保存や契約が変わっても、上の段は描き直さない（権利の判定は虫眼鏡の中だけ）', async () => {
  for (const access of ['hidden', 'full', 'read_only', 'upsell']) {
    const e = env(access);
    const Search = searchButton(e);
    let searches = 0;
    let headers = 0;
    const order = [];
    const { RecordsHeader } = load('components/domain/RecordsHeader.tsx', {
      '@/components/domain/ProPlusSearchButton': { ProPlusSearchButton: () => (order.push('search'), h(Search)) },
      '@/components/domain/SettingsGearButton': { SettingsGearButton: () => (order.push('gear'), null) },
      '@/components/domain/TripTag': { TripTag: () => null },
      'expo-router': { useNavigation: () => ({ dispatch() {} }) },
      'expo-router/react-navigation': { TabActions: {} },
      'react-native': { StyleSheet: passStyle, TouchableOpacity: host('t'), useWindowDimensions: () => ({ fontScale: 1 }), View: host('view') },
      '@/components/themed-text': { ThemedText: host('text') },
      // 上の段が描かれるたびに 1 回だけ呼ばれる
      '@/i18n': { useT: () => ((headers += 1), t) },
      '@/theme/tokens': theme,
      '@/utils/tab-scroll-reset': { triggerTabScrollReset() {} },
    });
    drawn.buttons.length = 0;
    const app = await render(h(RecordsHeader, { face: 'history' }));
    deepEqual(order, ['search', 'gear'], access);
    searches = drawn.buttons.length;
    await app.act(() => e.store.setState({ data: { any: !CASES[access].data } }));
    await app.act(() => e.store.setState({ loadStatus: { status: 'blocked', reason: 'read_error' } }));
    await app.act(() => e.tier.setState({ pro: !CASES[access].pro }));
    equal(headers, 1, `${access}：上の段の描き直し`);
    equal(e.log.loads, 0, access);
    if (access === 'hidden') equal(searches + drawn.buttons.length, 0, '門が閉の間は、値が変わっても出ない');
    await app.unmount();
  }
});

test('AI 翻訳の行：門が閉なら何も描かない。開なら語・準備中の語・`Pro+` の印は権利と機能の状態のとおり', async () => {
  for (const access of Object.keys(CASES)) {
    const { e, app } = await draw(aiEntry, access);
    if (access === 'hidden') {
      equal(drawn.rows.length, 0);
      equal(app.text(), '');
    } else {
      equal(drawn.rows.length, 1, access);
      const [row] = drawn.rows;
      equal(row.label, t('proplus.feature.aiText.title'), access);
      equal(row.value, undefined, access);
      equal(row.badge, access === 'full' ? undefined : 'Pro+', access);
      equal(row.wrapLabel, true);
      row.onPress();
      deepEqual(e.log.router, [['navigate', '/proplus/ai-translate']], access);
    }
    equal(e.log.loads, 0, access);
    await app.unmount();
  }
});

test('AI 翻訳の行：機能が無い Build（中継が無い公開の形）は出ない。検証用の準備中は、その語を出して印は付けない', async () => {
  for (const access of ['full', 'upsell']) {
    const none = await draw(aiEntry, access, { url: null });
    equal(drawn.rows.length, 0, access);
    await none.app.unmount();
    const preparing = await draw(aiEntry, access, { url: null, qa: true });
    deepEqual(drawn.rows.map((r) => [r.value, r.badge]), [['status:preparing', undefined]], access);
    await preparing.app.unmount();
    const mock = await draw(aiEntry, access, { url: null, devPreview: true });
    deepEqual(drawn.rows.map((r) => [r.value, r.badge]), [['status:devMock', undefined]], access);
    await mock.app.unmount();
  }
});

test('翻訳タブ：AI 翻訳の行は、通常の形では一番下（言語の選択と入力を動かさない）。端末の翻訳が使えない形にも置く', () => {
  const tab = source('app/(tabs)/translation.tsx').replaceAll('\r\n', '\n');
  equal((tab.match(/<AiTranslateEntry\b/g) ?? []).length, 2);
  ok(/<AiTranslateEntry \/>\n\s*<\/ScrollView>/.test(tab), '通常の形：ScrollView の最後');
  const unavailable = tab.slice(tab.indexOf('if (osSupported === false) {'), tab.indexOf('<TranslationHost active='));
  ok(/body=\{t\('translation\.unavailable\.body'\)\}[\s\S]*<AiTranslateEntry style=\{styles\.aiEntryUnavailable\} \/>/.test(unavailable), '使えない形');
});

test('旅行タブ：題は縮む（虫眼鏡と歯車の 2 つが並んでも、大きい文字で押し出さない）', () => {
  ok(/\n  title: \{\s*flexShrink: 1,/.test(source('app/(tabs)/trip.tsx')));
});

test('旅行タブ：虫眼鏡は歯車の左', () => {
  ok(/<ProPlusSearchButton \/>\s*<SettingsGearButton \/>/.test(source('app/(tabs)/trip.tsx')));
});

// ─── 入口の表（計画 §1-5）：Pro+ のホームが無くなる時の行き先が、どれも `app/proplus/` と設定の外から開ける ───

/** 旅行タブの Pro+ の区画（`TripTabPlus`）が出す行き先。本物のしおりの核で組む */
async function tripTabDestinations() {
  const { buildTripTabHub } = await import('../lib/proplus/trip-tab-hub-core.ts');
  const { buildTripHubScreen } = await import('../lib/proplus/trip-hub-screen-core.ts');
  const { buildTripHubBase, buildTripHubPlus } = await import('../lib/proplus/trip-hub-core.ts');
  const { EMPTY_PROPLUS_STATE_V2 } = await import('../lib/proplus/proplus-v2-core.ts');
  const { parseRouteTripId } = await import('../lib/proplus/opened-trip-core.ts');
  const row = { id: 7, name: 'A', base_currency: 'THB', target_currency: 'JPY', manual_rate: 4.5, budget_jpy: 1, started_at: '2026-12-07', ended_at: '2026-12-10', archived_at: null, rate_mode: null, auto_rate: null, auto_rate_local: null, auto_rate_home: null, auto_rate_date: null, auto_rate_provider: null, auto_rate_fetched_at: null };
  const trip = { status: 'ready', tripId: 7, row };
  const now = new Date('2026-12-08T09:00:00+09:00');
  const totals = { status: 'ready', tripId: 7, totals: { purchasedCount: 0, candidateCount: 0, purchasedTotalJpy: 0, candidateTotalJpy: 0 } };
  const base = buildTripHubBase({ tripId: 7, trip, totals, activeTripId: 7, recordable: true, today: '2026-12-08', now, staleConfirmed: false });
  const state = EMPTY_PROPLUS_STATE_V2;
  const plus = buildTripHubPlus({ access: 'full', loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, state, tripId: 7, trip, today: { date: '2026-12-08', tz: 'Asia/Tokyo' }, now, endedTrips: { status: 'ready', ids: new Set() } });
  const hub = buildTripTabHub(
    buildTripHubScreen({ route: parseRouteTripId(undefined), base, plus, access: 'full', activeTripId: 7, data: state, introHidden: false, deviceTz: 'Asia/Tokyo', t, eventTime: () => '', untilText: () => '', rateLabels: { noConversion: '-', rateUnset: '-' }, consult: true }),
    'full',
  );
  const found = new Set();
  const walk = (x) => {
    if (typeof x === 'string') return void (x.startsWith('/proplus/') && found.add(x));
    if (x === null || typeof x !== 'object') return;
    if (typeof x.pathname === 'string') found.add(x.params?.kind ? `${x.pathname}?kind=${x.params.kind}` : x.pathname);
    else Object.values(x).forEach(walk);
  };
  walk(hub);
  return found;
}

/** 翻訳タブは、通常の形（`ScrollView` の最後）に在る事まで見る。端末の翻訳が使えない形だけに在っても、入口が在るとは数えない */
const placed = (component, path) =>
  path === 'app/(tabs)/translation.tsx' ? new RegExp(`<${component} />\\s*</ScrollView>`).test(source(path)) : new RegExp(`<${component}\\b`).test(source(path));

test('入口の表：検索・AI 翻訳・旅行タブの行の行き先が、どれも Pro+ の画面と設定の外から開ける', async () => {
  const opens = new Set(await tripTabDestinations());
  // 旅行タブに区画が置かれている事
  ok(source('app/(tabs)/trip.tsx').includes('<TripTabPlus />'));
  // 虫眼鏡・AI 翻訳の行：置く画面が実際に描く部品を、押して行き先を取る
  for (const [make, component, screens] of [
    [searchButton, 'ProPlusSearchButton', ['components/domain/RecordsHeader.tsx', 'app/(tabs)/trip.tsx']],
    [aiEntry, 'AiTranslateEntry', ['app/(tabs)/translation.tsx']],
  ]) {
    if (!screens.every((path) => placed(component, path))) continue;
    const { e, app } = await draw(make, 'full');
    for (const p of [...drawn.buttons, ...drawn.rows]) p.onPress();
    e.log.router.forEach(([, to]) => opens.add(to));
    await app.unmount();
  }
  const WANTED = [
    '/proplus/schedule', '/proplus/reminders', '/proplus/lists?kind=packing', '/proplus/lists?kind=shopping', '/proplus/notes', '/proplus/attachments', '/proplus/map',
    '/proplus/assist', '/proplus/search', '/proplus/ai-translate',
  ];
  deepEqual(WANTED.filter((path) => !opens.has(path)), [], [...opens].join(' '));
});

// ─── UX-02 U9b：Pro+ のホームと設定の Pro+ の節を消した後の入口 ───

const { makeSettingsEnv, loadSettingsTab } = await import('../../tools/test-helpers/settings-tab-env-w10c.mjs');
const { flatten } = await import('../../tools/test-helpers/screen-harness-w10b.mjs');

/** 本物の設定の画面を描く。`visible`＝Pro+ のデータの削除の行が出る条件（`useProPlusDataDelete`。中身は変えていない） */
async function settingsView(proPlusAccess, visible) {
  const { env, extra } = await makeSettingsEnv({ proPlusAccess });
  const run = () => {};
  extra['@/hooks/use-proplus'] = { ...extra['@/hooks/use-proplus'], useProPlusDataDelete: () => ({ visible, run }) };
  const screen = await loadSettingsTab(source('app/settings.tsx').replaceAll('\r\n', '\n'), env, extra);
  try {
    screen.render();
    await screen.settle();
    return flatten(screen.tree);
  } finally {
    screen.unmount();
  }
}

test('設定：Pro+ の節は無い。「Pro+のデータを削除」は「データ」の最後で、門が開で出る条件の時だけ', async () => {
  for (const access of ['hidden', 'shown']) for (const visible of [true, false]) {
    const view = await settingsView(access, visible);
    const label = `${access}/${visible}`;
    const sections = view.filter((x) => x.t === 'SettingSection').map((x) => x.title);
    ok(!sections.includes('Pro+'), label);
    const rows = view.filter((x) => x.t === 'SettingRow').map((x) => x.label);
    ok(rows.length >= 4, label);
    const data = rows.indexOf(t('settings.row.dataManagement'));
    const shown = access === 'shown' && visible;
    equal(rows.includes(t('proplus.dataDelete.row')), shown, label);
    if (shown) deepEqual(rows.slice(data, data + 3), [t('settings.row.dataManagement'), t('proplus.dataDelete.row'), t('settings.row.help')], label);
    deepEqual(rows.filter((r) => [t('proplus.feature.map.title'), t('proplus.feature.schedule.title'), t('proplus.compare.aiTranslate')].includes(r)), [], label);
  }
  const text = source('app/settings.tsx');
  ok(!/'\/proplus/.test(text), '設定から Pro+ の画面へ行く行は無い');
  ok(text.includes("{proPlusAccess !== 'hidden' && proPlusDelete.visible && <SettingRow label={t('proplus.dataDelete.row')} onPress={proPlusDelete.run} icon={{ name: { ios: 'trash', android: 'delete', web: 'delete' }, background: settingIconColor.plan }} />}"));
});

test('記録の地図のカードと予定のカードは残る（無料の人の地図・予定の案内への道）', () => {
  ok(/\{proPlusEntryVisible && \([\s\S]*?router\.push\('\/proplus\/map'\)/.test(source('app/(tabs)/(records)/history/index.tsx')));
  ok(/\{proPlusEntryVisible && \([\s\S]*?router\.push\('\/proplus\/schedule'\)/.test(source('app/(tabs)/(records)/calendar/index.tsx')));
});
