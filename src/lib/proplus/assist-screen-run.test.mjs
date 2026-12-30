/**
 * PP-09 AI の相談の画面（`app/proplus/assist.tsx` ＋ `components/proplus/assist-parts.tsx`）を、偽の端末の部品で実際に描いて動かす。
 * 画面・部品・`use-assistant`・記録のメモの検索の hook・旅行の行の読み取り（`use-trip-hub-shared`）・核は本物。偽物は端末の部品・store・DB・中継（通信しない）。
 */
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

import { h, host, load, React, render } from '../../../tools/test-helpers/mini-render.mjs';

globalThis.__DEV__ = false;
register('./ts-resolve-hook.mjs', import.meta.url);

const REAL = {};
for (const spec of [
  '@/config/categories', '@/lib/proplus/ask-route-core', '@/lib/proplus/assist-answer-core', '@/lib/proplus/assist-apply-core',
  '@/lib/proplus/assist-context-core', '@/lib/proplus/assist-flow-core', '@/lib/proplus/assist-read-core', '@/lib/proplus/assist-screen-core',
  '@/lib/proplus/opened-trip-core', '@/lib/proplus/proplus-store-core', '@/lib/proplus/screen-flow-core', '@/lib/proplus/search-screen-core',
  '@/lib/proplus/trip-hub-core', '@/lib/proplus/edit-screen-common-core', '@/utils/locale-date-core', '@/lib/proplus/schedule-nav-core',
  '@/config/proplus-limits', '@/lib/proplus/assist-records-core',
]) {
  REAL[spec] = await import(new URL(`../../${spec.slice(2)}.ts`, import.meta.url));
}
const { EMPTY_PROPLUS_STATE_V2 } = await import('./proplus-v2-core.ts');
const REAL_EVENTS = await import('./trip-events-core.ts');
const { clock } = await import('./proplus-v2-fixtures.mjs');
const Engine = await import('./proplus-engine-core.ts');
const { readSource, stripComments } = await import('./proplus-static-sources.mjs');
const StorageCore = await import('./proplus-storage-core.ts');
const { createFakeEnv } = await import('./proplus-fake-io.mjs');
const Mock = await import('../ai/ai-gateway-mock.ts');
const { openExpoSqliteCompat } = await import('../../../tools/store-assets/engine/fixtures/expo-sqlite-node.mjs');
const { migrateDatabase } = await import('../../db/schema.ts');
const RecordQueries = await import('../../db/queries/history-category-suggest.ts');

/** 本物の DB（node:sqlite）。`rows` は `[id, trip_id, memo, category]`（id が大きいほど新しい） */
async function recordDb(rows) {
  const db = openExpoSqliteCompat(':memory:');
  if (rows === null) return db;
  await migrateDatabase(db);
  for (const id of [7, 9]) await db.runAsync("INSERT INTO trips (id, name, budget_jpy, base_currency, target_currency, manual_rate) VALUES (?, 't', 0, 'EUR', 'JPY', 160)", id);
  for (const [id, trip, memo, category] of rows) {
    await db.runAsync(
      "INSERT INTO conversion_history (id, currency, foreign_amount, jpy_amount, rate_used, trip_id, memo, category, created_at) VALUES (?, 'EUR', 12.34, 1974, 160, ?, ?, ?, ?)",
      id, trip, memo, category, `2026-12-2${id} 00:00:00`,
    );
  }
  return db;
}
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator } = await import('../../i18n/i18n-core.ts');
const t = createTranslator(DICTIONARIES, 'ja');

const sleep = (ms) => React.act(() => new Promise((r) => setTimeout(r, ms)));
const flush = () => sleep(10);
const NOW = new Date('2026-12-28T06:00:00Z');
const meta = { createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z', deletedAt: null };
const event = (id, title, startsLocal) => ({
  id, tripId: 7, kind: 'sightseeing', title, startsLocal, endsLocal: null, tz: 'Europe/Paris', endsTz: null, allDay: false, placeId: null, memo: '', ...meta,
});
const DATA = () => ({
  ...EMPTY_PROPLUS_STATE_V2,
  events: [event('e1', 'ルーブル見学', '2026-12-29T10:00')],
  notes: [{ id: 'n1', tripId: 7, eventId: null, title: '買う物', body: 'パン屋へ行く', pinned: false, sortKey: 1, ...meta }],
});
const TRIP_ROW = {
  id: 7, name: 'パリの旅', base_currency: 'EUR', target_currency: 'JPY', manual_rate: 160, budget_jpy: 50000,
  started_at: '2026-12-28', ended_at: '2027-01-03', archived_at: null, rate_mode: null, auto_rate: null, auto_rate_local: null,
  auto_rate_home: null, auto_rate_date: null, auto_rate_provider: null, auto_rate_fetched_at: null,
};

async function mount({ gateOpen = true, access = 'full', loadStatus = { status: 'ok' }, activeTripId = 7, data = DATA(), params = {}, consented = false, search = null, names = NAMES, saveUnknown = false, tripFails = false, tripGate = null, engine: useEngine = false, tripRow = {}, answer = null, records = null, rowFails = false, consentHold = null, regions = [], regionsPending = false, regionsFailed = false } = {}) {
  const log = { press: new Map(), inputs: new Map(), views: 0, pushes: [], redirects: [], reads: [], opened: 0, searches: [], sent: [], quota: 0, guard: null, alerts: [], writes: [], refused: [], appSubs: new Set(), spoken: [] };
  const { useAnnounce } = load('hooks/use-announce.ts', { 'react-native': { AccessibilityInfo: { announceForAccessibility: (s) => log.spoken.push(s) }, Platform: { OS: 'ios' } } });
  const env = { consented, rowFails, saveFails: false, ask: null, quota: null, expanded: new Map(), hold: null, outcome: 'ok', tripReadOnly: false, listFails: false, listHold: null };
  const db = await recordDb(records);
  // 記録の口は本物の SQL。待たせる・読めなくするだけを足す
  const recordIo = records === null ? { list: async () => [] } : RecordQueries.assistRecordIo(db);
  const queries = {
    assistRecordIo: () => ({
      ...recordIo,
      list: async (id) => { if (env.listHold) await env.listHold; if (env.listFails) throw new Error('x'); return recordIo.list(id); },
      set: async (...a) => { log.sets += 1; if (env.hold) await env.hold; return env.set ? env.set(recordIo, ...a) : recordIo.set(...a); },
      clear: async (...a) => { log.clears += 1; if (env.hold) await env.hold; return env.clear ? env.clear(recordIo, ...a) : recordIo.clear(...a); },
      read: async (id) => { if (env.readHold) await env.readHold; if (env.readFails) throw new Error('x'); return recordIo.read(id); },
    }),
  };
  log.sets = 0;
  log.clears = 0;
  // 書き換えて描き直せる偽の store（本物の `apply` と同じく、失敗なら元のまま・結果が不明なら `saveUnknown`）
  const store = { data, access, loadStatus, saveUnknown, activeTrip: null, focus: 0, deleted: NONE, version: 0, listeners: new Set() };
  const subscribe = (run) => { store.listeners.add(run); return () => store.listeners.delete(run); };
  const useStore = () => { React.useSyncExternalStore(subscribe, () => store.version); return store; };
  const change = (patch) => { Object.assign(store, patch); store.version += 1; store.listeners.forEach((run) => run()); };
  const time = clock();
  // `engine: true`：本物の engine（ファイルだけ偽物）。書き込みの失敗・結果が不明・書いている途中は、こちらで流す
  let real = null;
  if (useEngine) {
    const fake = createFakeEnv();
    const layout = StorageCore.makeNativeLayout('file:///doc/');
    fake.put(layout.v2.main, JSON.stringify(data));
    let ms = Date.parse('2026-12-28T06:00:00.000Z');
    let made = 0;
    const io = { ...fake.io, writeText: async (p, x) => {
      if (env.holdWrite) await env.holdWrite;
      // 書き込みの失敗。`unknown` は、その後の読み取りもできない（結果が分からない）
      if (env.failWrite && env.failWrite !== 'landed') { const unknown = env.failWrite === 'unknown'; env.failWrite = false; if (unknown) for (const f of [layout.v2.main, layout.v2.tmp]) fake.ctl.failRead.add(f); throw new Error('EIO'); }
      return fake.io.writeText(p, x);
    },
    // `landed`＝書き込みは届くが、結果が分からない（本体へ移す所で落ちる。読み直すと新しい方が読める）
    move: async (a, b) => {
      if (env.failWrite === 'landed' && b === layout.v2.main) { env.failWrite = false; fake.ctl.failRead.add(layout.v2.tmp); throw new Error('EIO'); }
      return fake.io.move(a, b);
    } };
    const engine = Engine.createProPlusEngine({
      io, kv: fake.kv, layout, attachmentsEnabled: true, now: () => new Date((ms += 1000)), newId: () => `new-${(made += 1)}`, getT: () => t, hooks: {},
    });
    await engine.load();
    engine.setAccess(access);
    const mirror = () => { const e = engine.getState(); change({ data: e.data, loadStatus: e.loadStatus, saveUnknown: e.saveUnknown }); };
    mirror();
    engine.subscribe(mirror);
    real = { engine, fake, layout };
  }
  const apply = async (op) => {
    if (real) { const r = await real.engine.apply(op); log.writes.push(r); return r; }
    if (env.hold) await env.hold;
    // 本物の `apply`（proplus-engine-core の gate）と同じ入口の断り。画面が外れた後でも、ここは今の状態を見る
    if (store.saveUnknown || store.loadStatus.status === 'blocked') { log.refused.push(t('proplus.error.notLoaded')); return { ok: false, errors: [t('proplus.error.notLoaded')] }; }
    if (store.access !== 'full') { log.refused.push(t('proplus.error.readOnly')); return { ok: false, errors: [t('proplus.error.readOnly')] }; }
    const r = op(store.data, { ...time, t });
    log.writes.push(r);
    if (!r.ok) return r;
    if (env.outcome === 'unknown') { change({ saveUnknown: true }); return { ok: false, errors: [t('proplus.error.saveFailed')] }; }
    if (env.outcome === 'failed') return { ok: false, errors: [t('proplus.error.saveFailed')] };
    change({ data: r.state });
    return r;
  };
  const mock = Mock.createMockGateway({});
  const gateway = {
    async getQuota() { log.quota += 1; return env.quota ? env.quota(mock) : mock.getQuota(); },
    async askAssistant(req, key) {
      log.sent.push({ req, key });
      if (answer !== null) {
        const r = await mock.askAssistant(req, key);
        const blank = { ref: 0, ref2: 0, title: '', date: '', start: '', end: '', category: '', text: '', reason: '' };
        return { ...r, body: { ...r.body, refs: [], proposals: answer.map((x) => ({ ...blank, ...x })) } };
      }
      return env.ask ? env.ask(req, key, mock) : mock.askAssistant(req, key); },
  };
  const press = (name, fn, disabled) => log.press.set(name, disabled || !fn ? null : fn);
  const button = ({ title, onPress, disabled }) => { press(title, onPress, disabled); return h('button', null, title); };
  const rn = {
    ScrollView: host('scroll'), View: host('view'), StyleSheet: { create: (o) => o }, Keyboard: { dismiss() {} },
    Alert: { alert: (title, body, buttons) => log.alerts.push({ title, body, buttons }) },
    AppState: { addEventListener: (_type, fn) => { log.appSubs.add(fn); return { remove: () => log.appSubs.delete(fn) }; } },
  };
  const ui = {
    pp: {},
    AccessNotice: ({ blocked }) => h('access', null, `(blocked:${blocked})`),
    Notice: host('notice'),
    ProPlusAnnounce: () => null,
    // 回の印（token）の在る失敗の文は、本物の `useAnnounce` で読む
    ProPlusError: ({ children, token }) => {
      useAnnounce(token === undefined ? null : [children].flat().join('\n'), { token });
      return h('text', null, ...[children].flat());
    },
    LinkRow: ({ title, sub, onPress }) => { press(title, onPress); return h('row', null, `${title}|${sub}`); },
    Row: ({ title, onPress }) => { press(title, onPress); return h('row', null, title); },
    Chip: ({ label, accessibilityLabel, selected, onPress }) => { press(accessibilityLabel ?? label, onPress); return h('chip', null, selected ? `[*${label}]` : `[${label}]`); },
    joinSubParts: (parts) => parts.filter(Boolean).join(' · '),
  };
  const shared = load('hooks/use-trip-hub-shared.ts', {
    ...REAL,
    // `store.focus` を進めると、画面に戻った時と同じく読み直す
    'expo-router': { useFocusEffect: (run) => { const { focus } = useStore(); React.useEffect(() => run(), [run, focus]); } },
    '@/config/feature-flags': { SHOW_PRO: true },
    '@/config/limits': { isTripReadOnly: () => false },
    '@/hooks/use-now': { useNow: () => NOW },
    '@/hooks/use-proplus': { useProPlusAccess: () => useStore().access },
    '@/hooks/use-purchases': { useIsPro: () => true },
    '@/hooks/use-trip-reader': { useTripReader: () => ({ readAllTrips: ALL_TRIPS }) },
    '@/lib/proplus/device-services': { deviceTimeZone: () => 'Asia/Tokyo' },
    '@/stores/deleted-trips-store': { useDeletedTripsStore: (sel) => sel({ ids: useStore().deleted }) },
    '@/stores/fx-store': { useStaleConfirmed: () => false },
    '@/stores/proplus-store': { useProPlusStore: (sel) => sel({ ...useStore(), deleteIncomplete: false, saveUnknown: false }) },
    '@/stores/trip-store': { useTripStore: (sel) => sel({ activeTrip: useStore().activeTrip }) },
  });
  store.activeTrip = activeTripId === null ? null : { id: activeTripId, name: 'パリの旅', archived_at: null };
  const recordStores = {
    '@/stores/deleted-trips-store': { useDeletedTripsStore: Object.assign((sel) => sel({ ids: useStore().deleted }), { getState: () => ({ ids: store.deleted }) }) },
    '@/stores/proplus-store': { useProPlusStore: { getState: () => ({ deleteIncomplete: false, ...store }) } },
    '@/stores/trip-store': { useTripStore: Object.assign((sel) => sel({ activeTrip: useStore().activeTrip }), { getState: () => ({ activeTrip: store.activeTrip }) }) },
  };
  const recordShared = load('hooks/use-assist-records-shared.ts', {
    ...REAL,
    ...recordStores,
    'expo-router': { useFocusEffect: (run) => { const { focus } = useStore(); React.useEffect(() => run(), [run, focus]); } },
    '@/config/limits': { isTripReadOnly: () => env.tripReadOnly },
    '@/hooks/use-purchases': { useIsPro: () => true },
  });
  const DB_CONTEXT = {};
  const recordHook = load('hooks/use-assist-records.ts', {
    'expo-sqlite': { useSQLiteContext: () => DB_CONTEXT },
    '@/db/queries/history-category-suggest': queries,
    '@/hooks/use-assist-records-shared': recordShared,
  });
  const readers = {
    readTrip: async (id) => { log.reads.push(id); if (tripFails || env.rowFails) throw new Error('x'); if (tripGate) await tripGate; return id === 7 ? { ...TRIP_ROW, ...tripRow } : id === 9 ? { ...TRIP_ROW, id: 9, name: 'ローマの旅' } : null; },
    readTotals: async () => ({ purchasedCount: 1, candidateCount: 0, purchasedTotalJpy: 3000, candidateTotalJpy: 0 }),
    readCategoryTotals: async () => null,
  };
  const flags = { SHOW_AI_ASSISTANT: false, DEV_PRO_PLUS_PREVIEW: true, PRO_PLUS_QA: false };
  const gate = { ...load('config/assist-gate.ts', { './feature-flags': flags, '@/lib/proplus/ask-route-core': REAL['@/lib/proplus/ask-route-core'] }), ASSIST_GATE_OPEN: gateOpen };
  const searchHook = load('hooks/use-history-memo-search.ts', {
    ...REAL,
    'expo-sqlite': { useSQLiteContext: () => NONE },
    '@/db/queries/history-search': {
      HISTORY_MEMO_LIMIT_DEFAULT: 20,
      searchHistoryMemo: (_db, term) => { log.searches.push(term); return search ? search(term) : Promise.resolve({ rows: [], hasMore: false, scanCapped: false }); },
    },
    '@/i18n': { useAppLanguage: () => 'ja' },
  });
  const i18n = { useT: () => t, useAppLanguage: () => 'ja' };
  const assistantHook = load('hooks/use-assistant.ts', {
    ...REAL,
    'react-native': rn,
    // `store.focus` を進めると、画面に戻った時と同じ
    'expo-router': { useFocusEffect: (run) => { const { focus } = useStore(); React.useEffect(() => run(), [run, focus]); } },
    '@/config/assist-gate': gate,
    '@/config/feature-flags': flags,
    '@/hooks/use-now': { useNow: () => NOW },
    '@/hooks/use-announce': { Announce: () => null },
    '@/i18n': i18n,
    '@/lib/ai/ai-assistant-consent': {
      hasAiAssistantConsent: async () => { if (consentHold) await consentHold; return env.consented; },
      saveAiAssistantConsent: async () => { if (env.saveFails) return false; env.consented = true; return true; },
    },
    '@/lib/ai/ai-gateway-client': { getAiGateway: () => gateway },
    '@/lib/proplus/ask-count-storage': { recordAskCount: async () => {} },
    '@/stores/deleted-trips-store': { useDeletedTripsStore: (sel) => sel({ ids: useStore().deleted }) },
  });
  const applyFlow = load('hooks/use-apply-flow.ts', {
    ...REAL,
    'expo-router': {
      router: { back: () => log.pushes.push('back'), replace: (x) => log.pushes.push(x) },
      useFocusEffect: (run) => React.useEffect(() => run(), [run]),
      useNavigation: () => NAVIGATION,
    },
    '@/hooks/use-trip-reader': { useTripReader: () => ({ readAllTrips: TRIPS }) },
    '@/hooks/use-announce': { Announce: () => null },
    '@/i18n': i18n,
    '@/stores/proplus-store': { useProPlusStore: (sel) => sel({ apply }) },
    '@/stores/share-inbox-store': { consumeSharedItem: () => {} },
  });
  const parts = load('components/proplus/assist-parts.tsx', {
    ...REAL,
    'expo-router': { router: { push: (x) => log.pushes.push(x) } },
    'react-native': rn,
    '@/components/proplus/proplus-ui': ui,
    '@/components/themed-text': { ThemedText: host('text') },
    '@/components/ui/FormInput': { FormInput: ({ label, value, onChangeText }) => { log.inputs.set(label, onChangeText); return h('field', null, `[${label}:${value}]`); } },
    '@/components/ui/GhostButton': { GhostButton: button },
    '@/components/ui/PrimaryButton': { PrimaryButton: button },
    '@/components/ui/SecondaryButton': { SecondaryButton: button },
    '@/components/ui/SectionCard': { SectionCard: host('card') },
    '@/hooks/use-announce': { Announce: () => null },
    '@/i18n': i18n,
    '@/theme/tokens': { spacing: {} },
  });
  const core = REAL['@/lib/proplus/assist-screen-core'];
  const screen = load('app/proplus/assist.tsx', {
    ...REAL,
    '@/lib/proplus/assist-screen-core': { ...core, localView: (...a) => { log.views += 1; return core.localView(...a); } },
    'expo-router': {
      Redirect: ({ href }) => { log.redirects.push(href); return null; }, useLocalSearchParams: () => params,
      router: { back: () => log.pushes.push('back'), canGoBack: () => env.canGoBack !== false },
    },
    'react-native': rn,
    '@/components/proplus/assist-parts': parts,
    '@/components/proplus/no-trip-guide': { NoTripGuide: () => h('guide', null, '(案内)') },
    '@/components/proplus/proplus-ui': ui,
    '@/components/themed-text': { ThemedText: host('text') },
    '@/components/ui/FormInput': { FormInput: ({ label, value, onChangeText }) => { log.inputs.set(label, onChangeText); return h('field', null, `[${label}:${value}]`); } },
    '@/components/ui/GhostButton': { GhostButton: button },
    '@/components/ui/KeyboardDoneBar': { KeyboardDoneBar: () => null },
    '@/components/ui/PrimaryButton': { PrimaryButton: button },
    '@/components/ui/SecondaryButton': { SecondaryButton: button },
    '@/components/ui/SectionCard': { SectionCard: host('card') },
    '@/components/ui/SettingRow': { SettingRow: ({ label, onPress, expanded }) => { press(label, onPress); env.expanded.set(label, expanded); return h('row', null, label); } },
    '@/config/assist-gate': gate,
    '@/hooks/use-all-trip-names': { useAllTripNames: () => names },
    '@/hooks/use-apply-flow': applyFlow,
    '@/hooks/use-assist-records': recordHook,
    '@/hooks/use-assistant': assistantHook,
    '@/hooks/use-discard-guard': { useDiscardGuard: (active, keys, discard, holding) => { log.guard = { active, keys, discard, holding }; } },
    '@/hooks/use-history-memo-search': searchHook,
    '@/hooks/use-now': { useNow: () => NOW },
    '@/hooks/use-opened-trip': { useOpenedTrip: (route) => { log.opened += 1; const c = REAL['@/lib/proplus/opened-trip-core']; return route.kind === 'id' && (route.id !== 7 || activeTripId !== 7) ? { status: 'ready', trip: { id: route.id, name: route.id === 7 ? 'パリの旅' : 'ローマの旅', ended: false, started_at: null, ended_at: null } } : c.OPENED_TRIP_IDLE; } },
    '@/hooks/use-proplus': {
      useProPlusAccess: () => useStore().access,
      useProPlusData: () => { const x = useStore(); return { data: x.data, loadStatus: x.loadStatus, deleteIncomplete: false, saveUnknown: x.saveUnknown }; },
    },
    // 本物はメモ化している（同じ物を返す）
    '@/hooks/use-rate-labels': { useRateLabels: () => RATE_LABELS },
    '@/hooks/use-trip-hub': { useTripHub: (id, options) => shared.useTripHubFrom(readers, id, options) },
    // 行く国・地域（PP-01）：保存の置き場は代役。コードの一覧は描画の間で同じ物を返す
    '@/hooks/use-trip-regions': { useTripRegions: () => ({ loaded: !regionsPending && !regionsFailed, failed: regionsFailed, pending: regionsPending, codes: regions }) },
    '@/lib/trip-regions-flag': { TRIP_REGIONS_ACTIVE: true },
    '@/lib/proplus/assist-contract-core': await import('./assist-contract-core.ts'),
    '@/lib/trip-regions-core': await import('../trip-regions-core.ts'),
    '@/hooks/use-announce': { Announce: () => null },
    '@/i18n': i18n,
    '@/i18n/region-format': { REGION_FORMAT: { clock: '24h' } },
    '@/lib/proplus/device-services': { deviceTimeZone: () => 'Asia/Tokyo' },
    '@/stores/trip-store': { useTripStore: (sel) => sel({ activeTrip: useStore().activeTrip }) },
    '@/theme/tokens': { spacing: {} },
  }).default;
  const app = await render(h(screen));
  await flush();
  const shown = () => app.text();
  return {
    log, env, store, real, db,
    rows: () => db.getAllAsync('SELECT * FROM conversion_history ORDER BY id'),
    /** 押せる物を、今描かれている物だけにする（前の描画の押す口を残さない） */
    fresh: async () => { log.press.clear(); log.inputs.clear(); await app.rerender(h(screen)); await flush(); },
    /** 利用者の別の操作（engine を通して書く） */
    edit: async (next) => { await app.act(async () => { const r = await real.engine.apply((st) => ({ ok: true, state: next(st), value: null })); assert.equal(r.ok, true, JSON.stringify(r)); }); await flush(); },
    reload: async () => { await app.act(async () => { await real.engine.load(); }); await flush(); },
    change: async (patch) => { await app.act(() => change(patch)); await flush(); },
    back: async () => { await app.act(() => change({ focus: store.focus + 1 })); await flush(); },
    foreground: async () => { await app.act(() => { for (const fn of [...log.appSubs]) fn('active'); }); await flush(); },
    unmount: () => app.unmount(),
    text: shown,
    has: (part) => shown().includes(part),
    rerender: async () => { await app.rerender(h(screen)); await flush(); },
    tap: async (name) => {
      const fn = log.press.get(name);
      assert.ok(fn, `押せる物が無い：${name}（${[...log.press.keys()].join(' / ')}）`);
      // 前の描画の押せる物を残さない
      log.press.clear();
      await app.act(fn);
      await flush();
    },
    canTap: (name) => Boolean(log.press.get(name)),
    type: async (label, value) => { await app.act(() => log.inputs.get(label)(value)); await flush(); },
    run: async (fn) => { await app.act(fn); await flush(); },
  };
}
const RATE_LABELS = { noConversion: '変換なし', rateUnset: 'レート未設定' };
const NONE = new Set();
const ALL_TRIPS = async () => [];
const TRIPS = async () => [{ id: 7 }, { id: 9 }];
const NAVIGATION = { isFocused: () => true, getState: () => ({ index: 1 }) };
const NAMES = { status: 'ready', trips: [{ id: 7, name: 'パリの旅', ended: false }] };

const ASK = 'proplus.assist.ask.button';
const HEADING = t('proplus.assist.ask.heading');
const ask = async (s, text, label = HEADING) => { await s.type(label, text); await s.tap(t(ASK)); };

test('最初の画面 → 質問 → 端末の答え → AI に聞く → 確認 → 同意 → 確認 → 送る → 待ち → 答え → 別の相談（確認 1 回）', async () => {
  let release = null;
  const s = await mount();
  assert.ok(s.has('パリの旅'));
  assert.ok(s.has(t('proplus.assist.intro.heading')));
  assert.equal(s.log.quota, 0);
  assert.equal(s.log.searches.length, 0);
  assert.equal(s.canTap(t(ASK)), false, '空のままは押せない');

  await s.type(HEADING, '次の予定は？');
  assert.equal(s.log.searches.length, 0, '打っている途中は読まない');
  await s.tap(t(ASK));
  assert.deepEqual(s.log.searches, ['次の予定は？']);
  assert.ok(s.has(t('proplus.assist.local.heading')));
  assert.ok(s.has('ルーブル見学'));
  assert.ok(s.has(t('proplus.assist.offer.notSent')));
  assert.equal(s.log.sent.length, 0);
  assert.equal(s.log.guard.active, false);

  await s.tap(t('proplus.assist.offer.button'));
  assert.ok(s.has(t('proplus.assist.confirm.heading')));
  assert.ok(s.has('次の予定は？'));
  assert.ok(s.has(t('proplus.assist.confirm.notSent')));
  assert.equal(s.log.sent.length, 0);

  await s.tap(t('proplus.assist.send'));
  assert.ok(s.has(t('proplus.assist.consent.title')));
  assert.equal(s.canTap(t('proplus.assist.send')), false, '同意の間は同意の箱だけ');
  await s.tap(t('proplus.assist.consent.agree'));
  assert.ok(s.has(t('proplus.assist.confirm.heading')));
  assert.equal(s.log.sent.length, 0, '同意しただけでは送らない');

  s.env.ask = (req, key, mock) => new Promise((resolve) => { release = () => resolve(mock.askAssistant(req, key)); });
  await s.tap(t('proplus.assist.send'));
  assert.ok(s.has(t('proplus.assist.sending.thinking')));
  assert.equal(s.log.guard.active, true);
  assert.equal(s.log.guard.keys.title, 'proplus.assist.leave.sendingTitle');
  assert.equal(s.log.sent.length, 1);
  await s.run(() => release());
  assert.ok(s.has(t('proplus.assist.answer.heading')));
  assert.ok(s.has(t('proplus.assist.answer.mayBeWrong')));
  assert.equal(s.log.guard.keys.title, 'proplus.assist.leave.answerTitle');

  await s.tap(t('proplus.assist.another'));
  assert.equal(s.log.alerts.length, 1);
  assert.ok(s.has(t('proplus.assist.answer.heading')), '確かめる前は残る');
  await s.run(() => s.log.alerts[0].buttons[1].onPress());
  assert.ok(s.has(t('proplus.assist.intro.heading')));
  assert.equal(s.log.guard.active, false);
});

test('「今日」は一番近い予定の時刻帯のまま：出発の日の朝でも、画面と送る本文が同じ時刻帯（旅行ホームの決め方をここへ持ち込まない）', async () => {
  // 端末（東京）は 12/28＝開始日。予定のホノルルは、まだ 12/27
  const events = [{ ...event('h', '前の日の予定', '2026-12-27T21:00'), tz: 'Pacific/Honolulu' }, { ...event('i', '開始日の予定', '2026-12-28T21:00'), tz: 'Pacific/Honolulu' }];
  const s = await mount({ data: { ...DATA(), events }, consented: true });
  await ask(s, '今日の予定は？');
  assert.ok(s.has('前の日の予定') && !s.has('開始日の予定'), s.text());
  await s.tap(t('proplus.assist.offer.button'));
  await s.tap(t('proplus.assist.send'));
  // 本文の日付は送る瞬間の時計で決まるので、時刻帯を見る
  assert.equal(s.log.sent[0].req.trip.tz, 'Pacific/Honolulu');
});

test('外からのリンクの「破棄」（戻す処理）：答えの段でも送信中でも、最初の画面に戻り、次は聞かない', async () => {
  let release = null;
  const s = await mount();
  s.env.ask = (req, key, mock) => new Promise((resolve) => { release = () => resolve(mock.askAssistant(req, key)); });
  for (const sending of [false, true]) {
    await s.type(HEADING, '次の予定は？');
    await s.tap(t(ASK));
    await s.tap(t('proplus.assist.offer.button'));
    await s.tap(t('proplus.assist.send'));
    if (s.has(t('proplus.assist.consent.title'))) {
      await s.tap(t('proplus.assist.consent.agree'));
      await s.tap(t('proplus.assist.send'));
    }
    assert.ok(s.has(t('proplus.assist.sending.thinking')));
    if (!sending) await s.run(() => release());
    assert.equal(s.log.guard.active, true);
    await s.run(() => s.log.guard.discard());
    assert.ok(s.has(t('proplus.assist.intro.heading')), `sending=${sending}`);
    assert.equal(s.log.guard.active, false, `sending=${sending}`);
    if (sending) await s.run(() => release());
    assert.equal(s.log.guard.active, false, '遅れた答えで戻らない');
  }
});

test('送っている間の「やめる」・確認の「やめる」・失敗と「もう一度」（同じキー）', async () => {
  const s = await mount({ consented: true });
  await s.tap(t('proplus.assist.use.packing_missing'));
  assert.ok(s.has(t('proplus.assist.confirm.heading')));
  await s.tap(t('proplus.assist.stop'));
  assert.ok(s.has(t('proplus.assist.intro.heading')));
  assert.equal(s.log.sent.length, 0);

  s.env.ask = async () => ({ ok: false, code: 'offline' });
  await s.tap(t('proplus.assist.use.packing_missing'));
  await s.tap(t('proplus.assist.send'));
  assert.ok(s.has(t('proplus.assist.charge.unsaid')), '結果を失ったかもしれない時は言う');
  s.env.ask = () => new Promise(() => {});
  await s.tap(t('aiTranslate.recovery.retry'));
  assert.equal(s.log.sent.length, 2);
  assert.equal(s.log.sent[1].key, s.log.sent[0].key);
  await s.tap(t('proplus.assist.stop'));
  assert.equal(s.has(t('proplus.assist.sending.thinking')), false);
});

test('同意の版が合わない断り：アプリの更新を知らせ、同意の箱を開かない', async () => {
  const s = await mount({ consented: true });
  s.env.ask = async () => ({ ok: false, code: 'consent_required' });
  await s.tap(t('proplus.assist.use.packing_missing'));
  await s.tap(t('proplus.assist.send'));
  assert.ok(s.has(t(REAL['@/lib/proplus/assist-read-core'].ASSIST_NOTICE_KEYS.consent)), s.text());
  assert.equal(s.has(t('proplus.assist.consent.title')), false);
});

test('同意の保存に続けて 2 回失敗：回の数が替わり、同じ文を 2 回とも読む', async () => {
  const s = await mount();
  s.env.saveFails = true;
  await s.tap(t('proplus.assist.use.packing_missing'));
  await s.tap(t('proplus.assist.send'));
  s.log.spoken.length = 0;
  await s.tap(t('proplus.assist.consent.agree'));
  await s.tap(t('proplus.assist.consent.agree'));
  assert.deepEqual(s.log.spoken, Array(2).fill(t('proplus.itinerary.consent.saveFailed')));
  await s.unmount();
});

test('同意を保存できなければ、知らせて送らない', async () => {
  const s = await mount();
  s.env.saveFails = true;
  await s.tap(t('proplus.assist.use.packing_missing'));
  await s.tap(t('proplus.assist.send'));
  await s.tap(t('proplus.assist.consent.agree'));
  assert.ok(s.has(t('proplus.itinerary.consent.saveFailed')));
  await s.tap(t('proplus.assist.consent.decline'));
  assert.ok(s.has(t('proplus.assist.confirm.heading')));
  assert.equal(s.log.sent.length, 0);
});

test('記録のメモを読めていない間に待ち切れたら、読み込み中のまま答える（「無い」と言わない）', async () => {
  const s = await mount({ search: () => new Promise(() => {}) });
  await ask(s, 'パン屋');
  assert.ok(s.has(t('proplus.assist.intro.heading')), '読み終えるのを待つ');
  await sleep(1700);
  assert.ok(s.has(t('proplus.assist.local.historyUnread')), s.text());
});

test('前の文の記録のメモの結果を、次の文の答えにしない', async () => {
  const resolvers = new Map();
  const found = (memo) => ({ rows: [{ id: 1, trip_id: 7, memo, created_at: '2026-12-28T00:00:00Z', entry_date: null }], hasMore: false, scanCapped: false });
  const s = await mount({ search: (term) => new Promise((resolve) => resolvers.set(term, resolve)) });
  await ask(s, 'クレープ');
  await s.run(() => resolvers.get('クレープ')(found('クレープ屋の記録')));
  assert.ok(s.has('クレープ屋の記録'), s.text());
  await ask(s, 'パン屋', t('proplus.assist.ask.followUp'));
  assert.ok(s.has('クレープ'), '前の答えのまま待つ');
  assert.deepEqual(s.log.searches, ['クレープ', 'パン屋']);
  await s.run(() => resolvers.get('パン屋')(found('角のパン屋の記録')));
  assert.ok(s.has('角のパン屋の記録'), s.text());
  assert.equal(s.has('クレープ屋の記録'), false);
  assert.equal(s.has(t('proplus.assist.local.historyUnread')), false);
});

test('質問を待っている間に「AI に聞く」へ進んだら、後から端末の答えで上書きしない', async () => {
  const s = await mount({ search: (term) => (term === '次の予定は？' ? Promise.resolve({ rows: [], hasMore: false, scanCapped: false }) : new Promise(() => {})) });
  await ask(s, '次の予定は？');
  await ask(s, 'パン屋', t('proplus.assist.ask.followUp'));
  await s.tap(t('proplus.assist.offer.button'));
  assert.ok(s.canTap(t('proplus.assist.send')), s.text());
  await sleep(1700);
  // 「送る内容」の文字は端末の答えの箱にもあるので、送るボタンで見る
  assert.equal(s.has(t('proplus.assist.local.heading')), false, s.text());
  assert.ok(s.has(t('proplus.assist.send')), s.text());
});

test('答えの行から元の画面へ：確かめずに行く', async () => {
  const s = await mount();
  await ask(s, '次の予定は？');
  await s.tap('ルーブル見学');
  assert.equal(s.log.pushes.length, 1);
  assert.equal(s.log.pushes[0].pathname, '/proplus/schedule');
  assert.equal(s.log.alerts.length, 0);
});

test('旅行が無い：案内だけ', async () => {
  const s = await mount({ activeTripId: null });
  assert.ok(s.has('(案内)'));
  assert.equal(s.log.quota, 0);
  assert.equal(s.log.reads.length, 0);
});

for (const [name, options] of [['門が閉じている', { gateOpen: false }], ['契約が無い', { access: 'upsell' }], ['閲覧のみ（契約が切れた）', { access: 'read_only' }], ['非表示の Build', { access: 'hidden' }]]) {
  test(`${name}：/proplus へ戻し、何も読まず通信しない`, async () => {
    const s = await mount(options);
    assert.deepEqual([...new Set(s.log.redirects)], ['/proplus']);
    assert.deepEqual([s.log.reads.length, s.log.opened, s.log.searches.length, s.log.quota, s.log.sent.length], [0, 0, 0, 0, 0]);
  });
}

test('保存の読み込み中は戻さない', async () => {
  const s = await mount({ access: 'read_only', loadStatus: { status: 'loading' } });
  assert.equal(s.log.redirects.length, 0);
  assert.ok(s.has(t('proplus.ui.loading')));
});

// ─── 検品の指摘（単位 A の直し 1 回目） ─────────────────────────────────────
const OTHER = () => {
  const d = DATA();
  return {
    ...d,
    events: [...d.events, { ...event('e9', 'コロッセオ見学', '2026-12-30T10:00'), tripId: 9 }],
    listItems: [{ id: 'i9', listKind: 'packing', tripId: 9, title: '変換プラグ', quantity: null, category: null, phase: null, checked: false, checkedAt: null, placeId: null, memo: '', sortKey: 1, sourceItemId: null, ...meta }],
  };
};

test('中1：別の旅行の物を答える時は、範囲は全部の旅行・行に旅行名。名前を読めなければ別の旅行と言う', async () => {
  const two = { status: 'ready', trips: [{ id: 7, name: 'パリの旅', ended: false }, { id: 9, name: 'ローマの旅', ended: false }] };
  const s = await mount({ data: OTHER(), names: two });
  await ask(s, '変換プラグはチェックした？');
  assert.ok(s.has(t('proplus.assist.local.scope.allTrips')), s.text());
  assert.equal(s.has(t('proplus.assist.local.scope.trip')), false, s.text());
  assert.ok(s.has('変換プラグ|ローマの旅'), s.text());
  const unread = await mount({ data: OTHER(), names: { status: 'failed', trips: [] } });
  await ask(unread, '変換プラグはチェックした？');
  assert.ok(unread.has(t('proplus.assist.local.otherTrip')), unread.text());
});

test('中2：日を聞かれて予定が無い時は、その日を範囲にして「予定はありません」', async () => {
  const s = await mount();
  await ask(s, '今日の予定は？');
  assert.ok(s.has(t('proplus.assist.local.scope.day', { date: t('date.today') })), s.text());
  assert.ok(s.has(t('proplus.assist.local.noEvents')), s.text());
  assert.equal(s.has(t('proplus.ask.notRegistered')), false, s.text());
  const o = await mount();
  await ask(o, '今日の予定は重なっている？');
  assert.ok(o.has(t('proplus.assist.local.scope.day', { date: t('date.today') })), o.text());
});

test('中4：照会に失敗した後も「AI に聞く」で確認へ行き直せる。端末の答えの段に「別の相談をする」', async () => {
  const s = await mount({ consented: true });
  s.env.quota = async () => ({ ok: false, code: 'offline' });
  await s.tap(t('proplus.assist.use.packing_missing'));
  await s.tap(t('proplus.assist.stop'));
  await ask(s, '次の予定は？');
  assert.ok(s.canTap(t('proplus.assist.offer.button')), s.text());
  assert.ok(s.canTap(t('proplus.assist.another')), s.text());
  await s.tap(t('proplus.assist.offer.button'));
  assert.ok(s.has(t('proplus.assist.confirm.heading')), s.text());
  assert.ok(s.has('通信できませんでした'), s.text());
  assert.equal(s.canTap(t('proplus.assist.send')), false);
  s.env.quota = null;
  await s.tap(t('aiTranslate.recovery.retry'));
  assert.ok(s.canTap(t('proplus.assist.send')), s.text());
});

test('中7：記録のメモを読めなかった後、同じ文で聞き直すと読み直す', async () => {
  let calls = 0;
  const found = { rows: [{ id: 1, trip_id: 7, memo: '角のパン屋の記録', created_at: '2026-12-28T00:00:00Z', entry_date: null }], hasMore: false, scanCapped: false };
  let release = null;
  const s = await mount({ search: () => { calls += 1; return calls === 1 ? Promise.reject(new Error('x')) : new Promise((r) => { release = () => r(found); }); } });
  await ask(s, 'パン屋');
  assert.ok(s.has(t('proplus.assist.local.historyUnread')), s.text());
  await ask(s, 'パン屋', t('proplus.assist.ask.followUp'));
  assert.equal(calls, 2);
  await s.run(() => release());
  assert.ok(s.has('角のパン屋の記録'), s.text());
  assert.equal(s.has(t('proplus.assist.local.historyUnread')), false, s.text());
});

test('小：記録のメモの要らない質問は待たず、読めていないとも言わない', async () => {
  const s = await mount({ search: () => new Promise(() => {}) });
  await ask(s, '次の予定は？');
  assert.ok(s.has('ルーブル見学'), s.text());
  assert.equal(s.has(t('proplus.assist.local.historyUnread')), false, s.text());
});

test('小：検索の上限で切れた時は、検索の画面と同じ文で知らせる', async () => {
  const s = await mount({ search: async () => ({ rows: [], hasMore: false, scanCapped: true }) });
  await ask(s, 'パン屋');
  assert.ok(s.has(t('proplus.search.history.scanCapped')), s.text());
});

test('小：やめた後に遅れて答えが届いた時、「まだ何も送っていません」を一緒に出さない', async () => {
  let release = null;
  const s = await mount({ consented: true });
  s.env.ask = (req, key, mock) => new Promise((resolve) => { release = () => resolve(mock.askAssistant(req, key)); });
  await s.tap(t('proplus.assist.use.packing_missing'));
  await s.tap(t('proplus.assist.send'));
  await s.tap(t('proplus.assist.stop'));
  await ask(s, '次の予定は？');
  assert.equal(s.has(t('proplus.assist.offer.notSent')), false, '返事を待っている間');
  await s.run(() => release());
  assert.ok(s.has(t('proplus.assist.charge.charged')), s.text());
  assert.equal(s.has(t('proplus.assist.offer.notSent')), false, s.text());
});

test('小：開閉する行は、開いているかを読み上げへ渡す', async () => {
  const s = await mount();
  const label = t('proplus.assist.use.packing_destination');
  assert.equal(s.env.expanded.get(label), false);
  await s.tap(label);
  assert.equal(s.env.expanded.get(label), true);
  assert.equal(s.env.expanded.get(t('proplus.assist.use.packing_missing')), undefined);
});

test('失敗の段の知らせは出る', async () => {
  const s = await mount({ consented: true });
  s.env.ask = async () => ({ ok: false, code: 'offline' });
  await s.tap(t('proplus.assist.use.packing_missing'));
  s.env.quota = async (mock) => { const r = await mock.getQuota(); return { ...r, services: { ...r.services, assistant: false } }; };
  await s.tap(t('proplus.assist.send'));
  await s.tap(t('aiTranslate.recovery.retry'));
  assert.ok(s.has(t('proplus.ask.blocked.unavailable')), s.text());
});

test('保存の結果が不明の知らせを出し、相談はできる', async () => {
  const s = await mount({ saveUnknown: true });
  assert.ok(s.has(t('proplus.notes.saveUnknown')), s.text());
  assert.ok(s.canTap(t('proplus.assist.use.packing_missing')));
});

test('旅行が替わると本体を作り直す', async () => {
  const params = { tripId: '7' };
  const s = await mount({ params });
  await ask(s, '次の予定は？');
  assert.ok(s.has(t('proplus.assist.local.heading')));
  await s.type(t('proplus.assist.ask.followUp'), '前の旅行で打った字');
  params.tripId = '9';
  await s.rerender();
  await flush();
  assert.equal(s.has(t('proplus.assist.local.heading')), false, s.text());
  assert.ok(s.has(t('proplus.assist.intro.heading')), s.text());
  assert.equal(s.has('前の旅行で打った字'), false, s.text());
});

test('消えた物は「もとにした項目」に出さない', async () => {
  const data = DATA();
  const s = await mount({ consented: true, data });
  await s.tap(t('proplus.assist.use.schedule_improve'));
  await s.tap(t('proplus.assist.send'));
  assert.ok(s.has(t('proplus.assist.answer.links')), s.text());
  data.events = data.events.map((e) => ({ ...e, deletedAt: meta.createdAt }));
  await s.rerender();
  assert.equal(s.has(t('proplus.assist.answer.links')), false, s.text());
});

test('記録のメモを読めず、端末でも答えられない時は、読めていないと言う', async () => {
  const s = await mount({ search: async () => { throw new Error('x'); } });
  await ask(s, 'zzzzqqq');
  assert.ok(s.has(t('proplus.assist.local.offerNone')), s.text());
  assert.ok(s.has(t('proplus.assist.local.historyUnread')), s.text());
});

// ─── 送った本文の値は、全部が確認の画面に在る ──────────────────────────────
const FULL = () => {
  const d = DATA();
  const item = (id, listKind, title, o = {}) => ({ id, listKind, tripId: 7, title, quantity: null, category: null, phase: null, checked: false, checkedAt: null, placeId: null, memo: 'ITEMMEMO', sortKey: 1, sourceItemId: null, ...meta, ...o });
  return {
    ...d,
    attachments: [{ id: 'at1', tripId: 7, owner: { type: 'trip' }, kind: 'image', title: 'PHOTOTITLE', relPath: 'attachments/PHOTOFILE.jpg', url: null, mime: 'image/jpeg', byteSize: 10, ...meta }],
    places: [{ id: 'pl1', tripId: 7, name: 'オルセー美術館', lat: 48.8599, lng: 2.3266, coordSource: null, applePlaceId: null, memo: 'PLACEMEMO', ...meta }],
    events: [
      { ...event('e1', 'ルーブル見学', '2026-12-29T10:00'), memo: 'EVENTMEMO', endsLocal: '2026-12-29T12:00' },
      { ...event('e2', '夜行列車', '2026-12-30T22:00'), tz: 'Europe/Berlin', endsTz: null, kind: 'transport' },
      ...Array.from({ length: 80 }, (_, n) => event(`x${n}`, `予定その${n}`, '2027-01-02T09:00')),
    ],
    listItems: [item('i1', 'packing', '充電器', { checked: true, checkedAt: meta.createdAt, category: 'electronics' }), item('i2', 'shopping', 'お土産')],
  };
};
const LEAF = (v, key = '') => (Array.isArray(v) ? v.flatMap((x) => LEAF(x, key)) : v !== null && typeof v === 'object' ? Object.entries(v).flatMap(([k, x]) => LEAF(x, k)) : [[key, v]]);
const shownAs = (key, v) => {
  if (typeof v === 'boolean') return t(v ? 'proplus.assist.value.yes' : 'proplus.assist.value.no');
  if (v === '') return t('proplus.assist.value.empty');
  if (key === 'use') return t(`proplus.assist.use.${v}`);
  if (key === 'lang') return t(`language.name.${v}`);
  if (key === 'kind') return t(REAL_EVENTS.EVENT_KIND_KEYS[v]);
  if (key === 'list') return t(v === 'packing' ? 'proplus.lists.packing.title' : 'proplus.lists.shopping.title');
  if (key === 'category') return t(`proplus.lists.category.${v}`);
  return String(v);
};
const USES = {
  packing_missing: async (s) => s.tap(t('proplus.assist.use.packing_missing')),
  packing_destination: async (s) => { await s.tap(t('proplus.assist.use.packing_destination')); await s.type(t('proplus.assist.start.destinationLabel'), 'リヨン'); await s.tap(t('proplus.assist.start.destinationSend')); },
  schedule_improve: async (s) => s.tap(t('proplus.assist.use.schedule_improve')),
  note_tidy: async (s) => { await s.tap(t('proplus.assist.use.note_tidy')); await s.tap('買う物'); },
  place_link: async (s) => s.tap(t('proplus.assist.use.place_link')),
  trip_question: async (s) => { await ask(s, '雨の日は何をすればいい'); await s.tap(t('proplus.assist.offer.button')); },
};
for (const [use, open] of Object.entries(USES)) {
  test(`送る内容：${use} の本文の値は全部が確認の画面に在る`, async () => {
    const s = await mount({ consented: true, data: FULL() });
    let sent = null;
    s.env.ask = (req) => { sent = req; return new Promise(() => {}); };
    await open(s);
    const screenText = s.text();
    await s.tap(t('proplus.assist.send'));
    assert.ok(sent, screenText);
    assert.equal(sent.use, use);
    for (const [key, v] of LEAF(sent)) {
      // 空の欄は本文の型の穴埋めで、確認にも区画が出ない
      if (key === 'n' || v === '') continue;
      assert.ok(screenText.includes(shownAs(key, v)), `${use} ${key}=${v}`);
    }
    const body = JSON.stringify(sent);
    if (use !== 'note_tidy') assert.equal(body.includes('パン屋へ行く'), false, `${use}：メモの本文`);
    for (const hidden of ['EVENTMEMO', 'PLACEMEMO', 'ITEMMEMO', 'パリの旅', '50000', '160', 'PHOTOTITLE', 'PHOTOFILE', '48.8599', '2.3266']) assert.equal(body.includes(hidden), false, `${use}：${hidden}`);
    if (sent.events.length > 0 && sent.events.length < 80) assert.ok(screenText.includes(t('proplus.assist.dropped', { section: t('proplus.assist.section.events'), used: sent.events.length, total: 82 })), screenText);
  });
}

test('小：端末の答えの行は、打つたびには作り直さない', async () => {
  const s = await mount();
  await ask(s, '次の予定は？');
  const built = s.log.views;
  assert.ok(built > 0);
  for (const value of ['明', '明日', '明日の']) await s.type(t('proplus.assist.ask.followUp'), value);
  assert.equal(s.log.views, built);
});

const TWO = { status: 'ready', trips: [{ id: 7, name: 'パリの旅', ended: false }, { id: 9, name: 'ローマの旅', ended: false }] };

test('中1：旅行の行を読めなくても、別の旅行の物はそう見せる。押せない理由も出す', async () => {
  const s = await mount({ data: OTHER(), names: TWO, tripFails: true });
  await ask(s, '変換プラグはチェックした？');
  assert.ok(s.has(t('proplus.assist.local.scope.allTrips')), s.text());
  assert.equal(s.has(t('proplus.assist.local.scope.trip')), false, s.text());
  assert.ok(s.has('ローマの旅'), s.text());
  assert.equal(s.canTap(t('proplus.assist.offer.button')), false);
  assert.ok(s.has(t('proplus.ask.unreadable')), s.text());
});

test('中1：別の旅行の予定の時刻は、旅行名を日時より前に', async () => {
  const s = await mount({ data: OTHER(), names: TWO });
  await ask(s, 'コロッセオ何時');
  assert.ok(s.has('コロッセオ見学|ローマの旅'), s.text());
});

test('中1：別の旅行のメモと場所の行にも旅行名（読めなければ別の旅行）。抜き書きより前に', async () => {
  const data = () => ({
    ...DATA(),
    notes: [{ id: 'n9', tripId: 9, title: 'トレビの泉', body: 'コインを投げるトレビ', ...meta }],
    places: [{ id: 'p9', tripId: 9, name: 'トレビ広場', lat: null, lng: null, coordSource: null, applePlaceId: null, memo: '', ...meta }],
  });
  for (const [names, label] of [[TWO, 'ローマの旅'], [{ status: 'failed', trips: [] }, t('proplus.assist.local.otherTrip')]]) {
    const s = await mount({ data: data(), names });
    await ask(s, 'トレビ');
    for (const title of ['トレビの泉', 'トレビ広場']) assert.match(s.text(), new RegExp(`${title}\\|[^|]*${label}`));
    assert.ok(s.text().includes(`${label}・コインを投げる`), s.text());
  }
});

test('中2：2 日を聞かれたら、範囲に両方の日。片方が空でも同じ', async () => {
  const empty = await mount({ data: { ...DATA(), events: [] } });
  await ask(empty, '今日と明日の予定は？');
  const one = await mount();
  await ask(one, '今日と明日の予定は？');
  for (const s of [empty, one]) assert.ok(s.has(t('proplus.assist.local.scope.day', { date: t('proplus.ui.listJoin', { a: t('date.today'), b: '12月29日（火）' }) })), s.text());
});

test('中6：普段の文のとおり、題に書いた金額は送る', async () => {
  const data = DATA();
  data.events = data.events.map((e) => ({ ...e, title: `${e.title} 30EUR` }));
  const s = await mount({ consented: true, data });
  let sent = null;
  s.env.ask = (req) => { sent = req; return new Promise(() => {}); };
  await s.tap(t('proplus.assist.use.schedule_improve'));
  await s.tap(t('proplus.assist.send'));
  assert.ok(sent.events[0].title.includes('30EUR'));
});

test('中6：メモを整える時は、選んだメモの中の金額と住所も送り、ほかのメモは送らない', async () => {
  const data = DATA();
  data.notes = [
    { ...data.notes[0], body: '12EUR のパン。住所は 5 Rue Cler' },
    { ...data.notes[0], id: 'n2', title: 'OTHERNOTE', body: 'OTHERBODY' },
  ];
  const s = await mount({ consented: true, data });
  let sent = null;
  s.env.ask = (req) => { sent = req; return new Promise(() => {}); };
  await s.tap(t('proplus.assist.use.note_tidy'));
  await s.tap(data.notes[0].title);
  await s.tap(t('proplus.assist.send'));
  const body = JSON.stringify(sent);
  for (const inside of ['12EUR', '5 Rue Cler']) assert.ok(body.includes(inside), body);
  for (const other of ['OTHERNOTE', 'OTHERBODY']) assert.equal(body.includes(other), false, body);
});

test('小：当たりの規則の質問（予定の時刻）も、記録のメモを待たない', async () => {
  const s = await mount({ search: () => new Promise(() => {}) });
  await ask(s, 'ルーブル何時');
  assert.ok(s.has('ルーブル見学'), s.text());
});

test('中1：別の旅行の記録の行にも、別の旅行と付ける', async () => {
  const found = { rows: [{ id: 5, trip_id: 9, memo: '角のパン屋の記録', created_at: '2026-12-28T00:00:00Z', entry_date: null }], hasMore: false, scanCapped: false };
  const s = await mount({ names: { status: 'failed', trips: [] }, search: async () => found });
  await ask(s, 'パン屋の記録');
  assert.match(s.text(), new RegExp(`角のパン屋の記録[^\n]*${t('proplus.assist.local.otherTrip')}`));
});

// ─── 確認の検品の残り ──────────────────────────────────────────────────────
const MILK = () => {
  const item = (id, tripId, checked) => ({ id, listKind: 'shopping', tripId, title: '牛乳', quantity: null, category: null, phase: null, checked, checkedAt: checked ? meta.createdAt : null, placeId: null, memo: '', sortKey: 1, sourceItemId: null, ...meta });
  return { ...DATA(), listItems: [item('m1', 7, true), item('m2', null, false)] };
};

test('この旅行と日常の物が混じる時は、行に所属を付け、範囲の文も両方を言う', async () => {
  const s = await mount({ data: MILK() });
  await ask(s, '牛乳は入れた？');
  const daily = t('proplus.lists.scope.daily');
  assert.ok(s.has('牛乳|パリの旅'), s.text());
  assert.ok(s.has(`牛乳|${daily}`), s.text());
  assert.ok(s.has(t('proplus.ui.listJoin', { a: t('proplus.assist.local.scope.trip'), b: daily })), s.text());
});

test('旅行の行を読んでいる間に聞いても、読めたら答える（「読み込み中」で固まらない）', async () => {
  let release;
  const s = await mount({ tripGate: new Promise((r) => { release = r; }) });
  await ask(s, '次の予定は？');
  assert.equal(s.has(t('proplus.assist.local.heading')), false, s.text());
  await s.run(() => release());
  assert.ok(s.has('ルーブル見学'), s.text());
  assert.equal(s.has(t('proplus.ui.loading')), false, s.text());
});

test('旅行の行が 1.5 秒たっても読めなければ、読み込み中のまま答える', async () => {
  const s = await mount({ tripGate: new Promise(() => {}) });
  await ask(s, '次の予定は？');
  await sleep(1600);
  assert.ok(s.has(t('proplus.assist.local.heading')), s.text());
});

test('本当に停止中の時は「AI に聞く」を押せず、理由を出す', async () => {
  const s = await mount({ consented: true });
  s.env.quota = async (mock) => { const r = await mock.getQuota(); return { ...r, services: { ...r.services, assistant: false } }; };
  await s.tap(t('proplus.assist.use.packing_missing'));
  await s.tap(t('proplus.assist.stop'));
  await ask(s, '次の予定は？');
  assert.equal(s.canTap(t('proplus.assist.offer.button')), false, s.text());
  assert.ok(s.has(t('proplus.ask.blocked.unavailable')), s.text());
});

// ─── 単位 B：選ぶ・直す・保存する・取り消す ──────────────────────────────────
const SELECT = t('proplus.assist.draft.select');
const SELECTED = t('proplus.assist.draft.selected');
const UNDO = t('proplus.assist.saved.undo');
const ADD = t('proplus.assist.save.add');
const review = (count) => t('proplus.assist.save.review', { count });
/** 案の印の読み上げの名前は「印の文 · 何をする案 · 名前」 */
const markName = (s, label) => [...s.log.press.keys()].find((k) => k.startsWith(`${label} · `));
const pick = (s) => s.tap(markName(s, SELECT));
const answered = async (use = 'packing_missing', options = {}) => {
  const s = await mount({ consented: true, ...options });
  await s.tap(t(`proplus.assist.use.${use}`));
  if (use === 'note_tidy') await s.tap('買う物');
  await s.tap(t('proplus.assist.send'));
  assert.ok(s.has(t('proplus.assist.answer.heading')), s.text());
  return s;
};
const toConfirm = async (s) => { await pick(s); await s.tap(review(1)); assert.ok(s.has(t('proplus.assist.save.heading')), s.text()); };
const items = (s) => s.store.data.listItems.filter((x) => x.deletedAt === null);

test('選ぶ → 確認 → 直す → 追加 → 行き先 → 取り消す（自分で離れない）', async () => {
  const s = await answered();
  assert.equal(markName(s, SELECTED), undefined, '初めは全部外れ');
  assert.equal(s.canTap(review(0)), false);
  assert.equal(s.has(UNDO), false);
  await toConfirm(s);
  assert.equal(s.log.writes.length, 0, '確認を開いただけでは書かない');
  await s.type(t('proplus.lists.field.title'), '直した傘');
  await s.tap(ADD);
  assert.deepEqual(items(s).map((x) => x.title), ['直した傘']);
  assert.ok(s.has(t('proplus.assist.saved.items', { count: 1 })), s.text());
  assert.ok(s.has(t('proplus.assist.draft.added')), s.text());
  assert.ok(s.has(t('proplus.assist.saved.undoNote')), s.text());
  assert.equal(markName(s, SELECT) ?? markName(s, SELECTED), undefined, '保存した案は選べない');
  assert.deepEqual(s.log.pushes, [], '保存しても画面を離れない');
  await s.tap(t('proplus.assist.saved.openPacking'));
  assert.deepEqual(s.log.pushes, [{ pathname: '/proplus/lists', params: { tripId: '7', kind: 'packing', scope: 'trip' } }]);
  assert.equal(s.log.alerts.length, 0, '行き先を開く時は確かめない');
  await sleep(750);
  await s.rerender();
  await s.tap(UNDO);
  assert.deepEqual(items(s), []);
  assert.ok(s.has(t('proplus.assist.undo.done', { count: 1 })), s.text());
  assert.equal(s.has(t('proplus.assist.draft.added')), false, s.text());
  assert.equal(s.has(UNDO), false);
});

test('保存の途中の印：書いている間だけ真（外からのリンクを通さない）。確認は重ねない', async () => {
  const s = await answered();
  await toConfirm(s);
  assert.equal(s.log.guard.holding(), false);
  const during = [];
  const add = s.log.press.get(ADD);
  await s.run(() => { add(); during.push(s.log.guard.holding()); });
  assert.deepEqual(during, [true]);
  assert.equal(s.log.writes.length, 1);
  assert.equal(s.log.guard.holding(), false);
});

test('二重に押しても 1 回だけ書く', async () => {
  const s = await answered();
  await toConfirm(s);
  const add = s.log.press.get(ADD);
  await s.run(() => { add(); add(); });
  assert.equal(s.log.writes.length, 1);
  assert.equal(items(s).length, 1);
});

test('題を空にしても確認は残り、追加は押せない。戻ってから直し直せる', async () => {
  const s = await answered();
  await toConfirm(s);
  await s.type(t('proplus.lists.field.title'), '');
  assert.ok(s.has(t('proplus.assist.save.heading')), s.text());
  assert.ok(s.has(t('proplus.lists.error.titleRequired')), s.text());
  assert.equal(s.canTap(ADD), false);
  await s.tap(t('proplus.assist.save.back'));
  assert.ok(s.canTap(review(1)), 'エラーが在っても開き直せる');
  await s.tap(review(1));
  await s.type(t('proplus.lists.field.title'), '傘');
  assert.ok(s.canTap(ADD));
  assert.equal(s.log.writes.length, 0);
});

test('メモ：題と本文を直して足す。元のメモは残る', async () => {
  const s = await answered('note_tidy');
  assert.ok(s.has(t('proplus.assist.draft.keepSource')), s.text());
  await toConfirm(s);
  await s.type(t('proplus.notes.field.body'), '直した本文');
  await s.tap(ADD);
  assert.deepEqual(s.store.data.notes.filter((n) => n.deletedAt === null).map((n) => n.body), ['パン屋へ行く', '直した本文']);
  assert.ok(s.has(t('proplus.assist.saved.notes', { count: 1 })), s.text());
  assert.ok(s.canTap(t('proplus.assist.saved.openNotes')));
});

test('予定：変える → ほかで直すと、「取り消す」と予定の行き先は消える', async () => {
  const s = await answered('schedule_improve');
  await pick(s);
  await s.tap(review(1));
  await s.tap(t('proplus.assist.save.change'));
  assert.ok(s.has(t('proplus.assist.saved.times', { count: 1 })), s.text());
  assert.ok(s.has(t('proplus.assist.draft.changed')), s.text());
  await s.change({ data: { ...s.store.data, events: s.store.data.events.map((e) => ({ ...e, updatedAt: '2027-01-01T00:00:00.000Z' })) } });
  await s.fresh();
  assert.equal(s.canTap(UNDO), false, '直した予定は取り消せない');
  assert.equal(s.canTap(t('proplus.assist.saved.openSchedule')), false, s.text());
});

test('取り消しで残した物は、名前と理由を出す', async () => {
  const s = await answered('note_tidy');
  await toConfirm(s);
  await s.tap(ADD);
  const made = s.store.data.notes.at(-1);
  await s.change({ data: { ...s.store.data, attachments: [{ id: 'at9', tripId: 7, owner: { type: 'note', id: made.id }, kind: 'url', title: 'u', relPath: null, url: 'https://a.example', mime: null, byteSize: null, ...meta }] } });
  await sleep(750);
  await s.rerender();
  await s.tap(UNDO);
  assert.ok(s.has(t('proplus.assist.undo.done', { count: 0 })), s.text());
  assert.ok(s.has(`${made.title} · ${t('proplus.assist.undo.keptAttached')}`) || s.has(t('proplus.ui.listJoin', { a: made.title, b: t('proplus.assist.undo.keptAttached') })), s.text());
});

test('予定が案の後に直されたら、前の日時を見せず、押せない理由を出す。消えた予定の案も行が残り、外せる', async () => {
  const s = await answered('schedule_improve');
  await pick(s);
  await s.change({ data: { ...s.store.data, events: s.store.data.events.map((e) => ({ ...e, updatedAt: '2027-01-01T00:00:00.000Z' })) } });
  assert.ok(s.has(t('proplus.assist.error.changed')), s.text());
  assert.equal(s.has(' → '), false, s.text());
  await s.tap(review(1));
  assert.equal(s.canTap(t('proplus.assist.save.change')), false, s.text());
  await s.tap(t('proplus.assist.save.back'));
  await s.change({ data: { ...s.store.data, events: s.store.data.events.map((e) => ({ ...e, deletedAt: meta.createdAt })) } });
  assert.ok(s.has(t('proplus.event.error.notFound')), s.text());
  await s.tap(markName(s, SELECTED));
  assert.equal(s.canTap(review(0)), false);
  assert.equal(s.log.writes.length, 0);
});

test('保存の結果が不明になったら、確認を閉じ、「入った」とも言わず、「契約」の文も出さない。戻っても確認は勝手に開かない', async () => {
  const s = await answered();
  await toConfirm(s);
  await s.change({ saveUnknown: true });
  assert.equal(s.has(t('proplus.assist.save.heading')), false, s.text());
  assert.ok(s.has(t('proplus.notes.saveUnknown')), s.text());
  assert.equal(s.has(t('proplus.error.readOnly')), false, s.text());
  assert.equal(s.canTap(review(1)), false);
  await s.change({ saveUnknown: false });
  assert.equal(s.has(t('proplus.assist.save.heading')), false, '勝手に開き直さない');
  assert.ok(s.canTap(review(1)));
});

test('保存して結果が不明：追加済み・件数・失敗の文を出さない', async () => {
  const s = await answered();
  await toConfirm(s);
  s.env.outcome = 'unknown';
  await s.tap(ADD);
  assert.ok(s.has(t('proplus.notes.saveUnknown')), s.text());
  for (const key of ['proplus.assist.draft.added', 'proplus.error.saveFailed', 'proplus.error.readOnly']) assert.equal(s.has(t(key)), false, key);
  assert.equal(s.has(t('proplus.assist.saved.items', { count: 1 })), false, s.text());
});

test('保存できなかった：理由を出して確認に残る。入った表示にしない', async () => {
  const s = await answered();
  await toConfirm(s);
  s.env.outcome = 'failed';
  await s.tap(ADD);
  assert.ok(s.has(t('proplus.error.saveFailed')), s.text());
  assert.ok(s.has(t('proplus.assist.save.heading')), s.text());
  assert.equal(s.has(t('proplus.assist.saved.items', { count: 1 })), false, s.text());
  await s.tap(t('proplus.assist.save.back'));
  assert.equal(s.has(t('proplus.error.saveFailed')), false, '戻ったら前の理由は消す');
});

test('権利が切れたら戻し、読めなければ読めないと言う（どちらも確認は残らない）', async () => {
  const s = await answered();
  await toConfirm(s);
  await s.change({ access: 'read_only' });
  assert.deepEqual([...new Set(s.log.redirects)], ['/proplus']);
  assert.equal(s.has(t('proplus.assist.save.heading')), false);
  const o = await answered();
  await toConfirm(o);
  await o.change({ loadStatus: { status: 'blocked', reason: 'read_error' } });
  assert.ok(o.has('(blocked:read_error)'), o.text());
  assert.equal(o.has(t('proplus.assist.save.heading')), false);
});

test('旅行が消えたら、確認を閉じて前の答えを残さない', async () => {
  const s = await answered();
  await toConfirm(s);
  await s.change({ deleted: new Set([7]) });
  assert.equal(s.has(t('proplus.assist.save.heading')), false, s.text());
  assert.equal(s.log.writes.length, 0);
});

test('保存の途中：選び直し・戻る・別の相談が効かず、誤報が出ず、離れる確認を重ねない', async () => {
  const s = await answered();
  await toConfirm(s);
  let release;
  s.env.hold = new Promise((r) => { release = r; });
  await s.tap(ADD);
  assert.equal(s.log.guard.active, false);
  assert.equal(s.canTap(t('proplus.assist.save.back')), false);
  assert.ok(s.has(t('proplus.assist.save.heading')), s.text());
  await s.run(() => release());
  assert.equal(s.has(t('proplus.assist.error.changed')), false, s.text());
  assert.equal(items(s).length, 1);
  assert.equal(s.log.guard.active, true, '答えは残っている');
});

test('保存の途中に画面を離れても、押した追加はそのまま入る', async () => {
  const s = await answered();
  await toConfirm(s);
  let release;
  s.env.hold = new Promise((r) => { release = r; });
  await s.tap(ADD);
  await s.unmount();
  await React.act(async () => { release(); await new Promise((r) => setTimeout(r, 10)); });
  assert.equal(items(s).length, 1);
  assert.deepEqual(s.log.pushes, []);
});

test('保存の途中に保存の結果が不明になった：書かない', async () => {
  const s = await answered();
  await toConfirm(s);
  let release;
  s.env.hold = new Promise((r) => { release = r; });
  await s.tap(ADD);
  await s.change({ saveUnknown: true });
  await s.run(() => release());
  assert.deepEqual(s.log.refused, [t('proplus.error.notLoaded')]);
  assert.equal(items(s).length, 0);
});

test('名前の一致：選びがあると、離れる確認と「残りを AI に聞く」の確認を 1 回出す', async () => {
  const data = DATA();
  data.places = [{ id: 'pl1', tripId: 7, name: 'ルーブル', lat: null, lng: null, coordSource: null, applePlaceId: null, memo: '', ...meta }];
  data.events.push(event('e2', '朝食', '2026-12-30T08:00'));
  const s = await mount({ consented: true, data });
  await s.tap(t('proplus.assist.use.place_link'));
  assert.equal(s.log.guard.active, false);
  await pick(s);
  assert.equal(s.log.guard.active, true);
  assert.equal(s.log.guard.keys.title, 'proplus.assist.leave.draftsTitle');
  await s.tap(t('proplus.assist.matches.rest'));
  assert.equal(s.log.alerts.length, 1);
  assert.equal(s.log.alerts[0].body, t('proplus.assist.leave.draftsBody'));
  assert.equal(s.canTap(t('proplus.assist.send')), false);
  await s.run(() => s.log.alerts[0].buttons[1].onPress());
  assert.ok(s.canTap(t('proplus.assist.send')), s.text());
});

/** 保存（または取り消し）を流し、書く直前で止めて、その間に起こす */
async function during(s, label, happen) {
  let release;
  s.env.hold = new Promise((r) => { release = r; });
  await s.tap(label);
  await happen();
  await React.act(async () => { release(); await new Promise((r) => setTimeout(r, 10)); });
  s.env.hold = null;
}
for (const [name, patch, reason] of [
  ['権利が切れた', { access: 'read_only' }, 'proplus.error.readOnly'],
  ['読み込めなくなった', { loadStatus: { status: 'blocked', reason: 'read_error' } }, 'proplus.error.notLoaded'],
]) {
  test(`保存の途中に${name}（画面の本体が外れる）：追加も取り消しも書かない`, async () => {
    const s = await answered();
    await toConfirm(s);
    await during(s, ADD, () => s.change(patch));
    assert.deepEqual([items(s).length, s.log.refused], [0, [t(reason)]]);
    const u = await answered();
    await toConfirm(u);
    await u.tap(ADD);
    await sleep(750);
    await u.rerender();
    await during(u, UNDO, () => u.change(patch));
    assert.deepEqual([items(u).length, u.log.refused], [1, [t(reason)]]);
  });
}

test('保存の途中に使用中の旅行が替わった：画面は開いた旅行のまま。確認した旅行へ入る', async () => {
  const s = await answered();
  await toConfirm(s);
  await during(s, ADD, () => s.change({ activeTrip: { id: 9, name: 'ローマの旅', archived_at: null } }));
  assert.deepEqual(items(s).map((x) => x.tripId), [7]);
  assert.ok(s.has(t('proplus.assist.saved.items', { count: 1 })), s.text());
});

// ─── 静的な約束 ──────────────────────────────────────────────────────────
test('検品 M28：書き込みを流すのは追加と取り消しの 2 か所で、どちらも旅行の確かめ付き', () => {
  const hook = stripComments(readSource('src/hooks/use-assistant.ts'));
  assert.equal([...hook.matchAll(/args\.save\(/g)].length, 2);
  assert.equal([...hook.matchAll(/\{ requireTripId: [\w.]+ \}/g)].length, 2);
});

// ─── 単位 B の独立検品の直し（書き込みの失敗と途中は、本物の engine） ──────────
const items2 = [1, 2, 3].map((n) => ({ kind: 'add_item', title: `物${n}`, category: 'other', reason: `理由${n}` }));
const chipNames = (s, label) => [...s.log.press].filter(([k, f]) => f && k.startsWith(`${label} · `)).map(([k]) => k);
const nth = async (s, n, label = SELECT) => { await s.fresh(); await s.tap(chipNames(s, label)[n]); };
const openSave = async (s) => { await s.fresh(); await s.tap([...s.log.press.keys()].find((k) => k === review(1) || k === review(2) || k === review(3))); };
const wait = async (s) => { await sleep(750); await s.fresh(); };
const saveNth = async (s, ...ns) => {
  await s.fresh();
  const names = chipNames(s, SELECT);
  for (const n of ns) { await s.fresh(); await s.tap(names[n]); }
  await openSave(s);
  await s.tap(s.has(t('proplus.assist.save.change')) ? t('proplus.assist.save.change') : ADD);
  await wait(s);
};
const attach = (s, title) => s.edit((st) => ({
  ...st,
  attachments: [...st.attachments, { id: `at-${title}`, tripId: 7, owner: { type: 'listItem', id: st.listItems.find((x) => x.title === title).id }, kind: 'url', title: 'u', relPath: null, url: 'https://a.example', mime: null, byteSize: null, ...meta }],
}));
const real = (options = {}) => answered('packing_missing', { engine: true, answer: items2, ...options });
const alive = (s) => items(s).map((x) => x.title);
const breakWrite = (s) => { s.env.failWrite = true; };
const held = async (s, label, happen) => {
  let release;
  s.env.holdWrite = new Promise((r) => { release = r; });
  await s.tap(label);
  await s.fresh();
  await happen();
  await s.run(async () => { release(); await sleep(20); });
  s.env.holdWrite = null;
  await s.fresh();
};
const saidItems = (s, count) => s.has(t('proplus.assist.saved.items', { count }));
const noResultWords = (s) => {
  assert.equal(s.has(t('proplus.assist.draft.added')), false, s.text());
  for (const count of [1, 2, 3]) assert.equal(saidItems(s, count), false, s.text());
  assert.equal(s.canTap(UNDO), false, s.text());
};

test('検品 中-1：一部だけ取り消せた後は、残った物だけを数え、次の「取り消す」は前の保存へ進む', async () => {
  const s = await real();
  await saveNth(s, 0);
  await saveNth(s, 0, 1);
  await attach(s, '物2');
  await s.tap(UNDO);
  await wait(s);
  assert.deepEqual(alive(s), ['物1', '物2']);
  assert.ok(s.has(t('proplus.assist.undo.done', { count: 1 })), s.text());
  assert.ok(saidItems(s, 1) && !saidItems(s, 2), s.text());
  await s.tap(UNDO);
  await wait(s);
  assert.deepEqual(alive(s), ['物2'], s.text());
  assert.equal(s.has(t('proplus.assist.undo.keptGone')), false, s.text());
  assert.ok(saidItems(s, 1), '残した 1 件は数える');
  assert.equal(s.canTap(UNDO), false, s.text());
});

test('検品 中-1・小-4：取り消しの書き込みが失敗したら「取り消す」は残り、元に戻せなかったと言う', async () => {
  const s = await real();
  await saveNth(s, 0, 1);
  await attach(s, '物2');
  breakWrite(s);
  await s.tap(UNDO);
  await wait(s);
  assert.deepEqual(alive(s), ['物1', '物2']);
  assert.ok(s.has(t('proplus.assist.undo.failed')), s.text());
  assert.equal(s.has(t('proplus.error.saveFailed')), false, s.text());
  assert.equal(s.has(t('proplus.assist.undo.done', { count: 1 })), false, s.text());
  assert.ok(s.canTap(UNDO), s.text());
  await s.tap(UNDO);
  await wait(s);
  assert.deepEqual(alive(s), ['物2']);
  assert.equal(s.has(t('proplus.assist.undo.failed')), false, s.text());
});

test('検品 中-2：追加を書いている途中は確認の画面のまま。失敗したら直した内容と選びが残り、理由が出る', async () => {
  const s = await real();
  await nth(s, 0);
  await openSave(s);
  await s.type(t('proplus.lists.field.title'), '直した物');
  await s.fresh();
  breakWrite(s);
  await held(s, ADD, async () => {
    assert.ok(s.has(t('proplus.assist.save.heading')), s.text());
    noResultWords(s);
  });
  assert.ok(s.has(t('proplus.assist.save.heading')), s.text());
  assert.ok(s.has(t('proplus.error.saveFailed')), s.text());
  assert.ok(s.has(`[${t('proplus.lists.field.title')}:直した物]`), s.text());
  assert.ok(s.canTap(ADD), s.text());
  noResultWords(s);
  // 二重押しの門（700ms）の後で、もう一度押す
  await wait(s);
  await held(s, ADD, async () => { noResultWords(s); });
  assert.deepEqual(alive(s), ['直した物']);
  assert.ok(saidItems(s, 1), s.text());
});

test('検品 中-2：取り消しを書いている途中は、追加済み・件数・「取り消す」・結果を出さない', async () => {
  for (const fail of [false, true]) {
    const s = await real();
    await saveNth(s, 0);
    if (fail) breakWrite(s);
    await held(s, UNDO, async () => {
      noResultWords(s);
      assert.equal(s.has(t('proplus.assist.undo.done', { count: 1 })), false, s.text());
    });
    assert.equal(s.has(t('proplus.assist.undo.done', { count: 1 })), !fail, s.text());
    assert.equal(saidItems(s, 1), fail, s.text());
  }
});

test('検品 小-3：保存した物を後で消しても「選択中」に戻さない', async () => {
  const s = await real();
  await saveNth(s, 0);
  await s.edit((st) => ({ ...st, listItems: st.listItems.map((x) => ({ ...x, deletedAt: meta.createdAt })) }));
  await s.fresh();
  assert.deepEqual([chipNames(s, SELECTED).length, chipNames(s, SELECT).length], [0, 3], s.text());
  assert.ok(s.canTap(review(0)) === false, s.text());
});

test('検品 小-3：保存した予定を後で直したら、一度保存した事を言う。選びは戻さない', async () => {
  const s = await answered('schedule_improve', { engine: true, answer: [{ kind: 'move_event', ref: 1, start: '12:00' }] });
  await saveNth(s, 0);
  await s.edit((st) => ({ ...st, events: st.events.map((e) => ({ ...e, updatedAt: '2027-01-01T00:00:00.000Z' })) }));
  await s.fresh();
  assert.ok(s.has(t('proplus.assist.error.changedAfterSave')), s.text());
  assert.equal(s.has(t('proplus.assist.error.changed')), false, s.text());
  assert.equal(chipNames(s, SELECTED).length, 0, s.text());
});

for (const [mode, landed] of [['landed', true], ['unknown', false]]) {
  const name = landed ? '入っていたら失敗の文を消す' : '入っていなければ失敗の文を残す';
  test(`検品 小-4：追加の結果が不明 → 読み直して、${name}`, async () => {
    const s = await real();
    await nth(s, 0);
    await openSave(s);
    await s.fresh();
    await held(s, ADD, async () => { s.env.failWrite = mode; });
    assert.ok(s.has(t('proplus.notes.saveUnknown')), s.text());
    assert.equal(s.has(t('proplus.error.saveFailed')), false, s.text());
    s.real.fake.ctl.failRead.clear();
    await s.reload();
    await s.fresh();
    assert.equal(s.has(t('proplus.notes.saveUnknown')), false, s.text());
    assert.deepEqual(alive(s), landed ? ['物1'] : []);
    assert.equal(s.has(t('proplus.error.saveFailed')), !landed, s.text());
    assert.equal(saidItems(s, 1), landed, s.text());
  });
  test(`検品 小-4：取り消しの結果が不明 → 読み直して、${landed ? '戻っていたら戻したと言う' : '戻っていなければ戻せなかったと言う'}`, async () => {
    const s = await real();
    await saveNth(s, 0);
    await held(s, UNDO, async () => { s.env.failWrite = mode; });
    s.real.fake.ctl.failRead.clear();
    await s.reload();
    await s.fresh();
    assert.deepEqual(alive(s), landed ? [] : ['物1']);
    assert.equal(s.has(t('proplus.assist.undo.done', { count: 1 })), landed, s.text());
    assert.equal(s.has(t('proplus.assist.undo.failed')), !landed, s.text());
    assert.equal(s.has(t('proplus.error.saveFailed')), false, s.text());
  });
}

test('検品 M21・M20：確認の画面は選んだ案だけ。メモの題の直しは題に入る', async () => {
  const s = await real();
  await nth(s, 1);
  await openSave(s);
  assert.ok(s.has('理由2') && !s.has('理由1') && !s.has('理由3'), s.text());
  const n = await answered('note_tidy');
  await toConfirm(n);
  await n.type(t('proplus.notes.field.title'), '直した題');
  assert.ok(n.has(`[${t('proplus.notes.field.title')}:直した題]`), n.text());
  assert.equal(n.has(`[${t('proplus.notes.field.body')}:直した題]`), false, n.text());
});

test('検品 M18・M19：分類を選び直す・外すと、その分類で入る', async () => {
  for (const [chip, category] of [[t('proplus.lists.category.clothes'), 'clothes'], [t('proplus.lists.category.none'), null]]) {
    const s = await answered();
    await toConfirm(s);
    await s.tap(chip);
    await s.tap(ADD);
    assert.deepEqual(items(s).map((x) => x.category), [category]);
  }
});

test('検品 M11：行き先は使用中の旅行でなく、開いた旅行。確認の画面に、入れる旅行を言う', async () => {
  const s = await answered('packing_missing', { activeTripId: 9, params: { tripId: '7' } });
  await toConfirm(s);
  assert.ok(s.has(t('proplus.openedTrip.other', { name: 'パリの旅' })), s.text());
  assert.equal(s.has(t('proplus.openedTrip.other', { name: 'ローマの旅' })), false, s.text());
  await s.tap(ADD);
  await s.tap(t('proplus.assist.saved.openPacking'));
  assert.equal(s.log.pushes.at(-1).params.tripId, '7');
});

test('使用中の旅行が開いた後に替わった時も、確認の画面に入れる旅行を言う', async () => {
  const s = await answered();
  await pick(s);
  await s.change({ activeTrip: { id: 9, name: 'ローマの旅', archived_at: null } });
  await s.tap(review(1));
  assert.ok(s.has(t('proplus.openedTrip.other', { name: 'パリの旅' })), s.text());
});

const withReminder = () => {
  const d = DATA();
  d.events[0].startsLocal = '2026-12-29T10:00';
  d.reminders = [{ id: 'r1', tripId: 7, target: { type: 'event', eventId: 'e1' }, title: 'r', trigger: { kind: 'relative', minutesBefore: 30 }, enabled: true, doneAt: null, ...meta }];
  return d;
};

test('検品 M12：終了した旅行では、通知の印を出さない', async () => {
  const open = await answered('schedule_improve', { data: withReminder() });
  assert.ok(open.has(t('proplus.assist.warn.reminderMoves')), open.text());
  const ended = await answered('schedule_improve', { data: withReminder(), tripRow: { archived_at: '2027-01-04T00:00:00Z' } });
  assert.equal(ended.has(t('proplus.assist.warn.reminderMoves')), false, ended.text());
});

test('検品 M13・M24：旅行の期間の外・同じ持ち物は、案に警告を出す', async () => {
  const d = DATA();
  d.events[0].startsLocal = '2027-01-10T10:00';
  const s = await answered('schedule_improve', { data: d });
  assert.ok(s.has(t('proplus.event.warning.afterTrip')), s.text());
  const p = DATA();
  p.listItems = [{ id: 'i1', listKind: 'packing', tripId: 7, title: '[mock] item', quantity: null, category: null, phase: null, checked: false, checkedAt: null, placeId: null, memo: '', sortKey: 1, sourceItemId: null, ...meta }];
  const q = await answered('packing_missing', { engine: true, data: p, answer: items2 });
  await nth(q, 0);
  await openSave(q);
  await q.type(t('proplus.lists.field.title'), '[mock] item');
  assert.ok(q.has(t('proplus.assist.error.duplicateItem')), q.text());
});

test('検品 小：同じ予定への 2 案は、読み上げの名前で区別できる。片方を保存して取り消すと、もう片方も使える', async () => {
  const two = [{ kind: 'move_event', ref: 1, start: '12:00' }, { kind: 'move_event', ref: 1, start: '14:00' }];
  const s = await answered('schedule_improve', { engine: true, answer: two });
  await s.fresh();
  const names = chipNames(s, SELECT);
  assert.equal(new Set(names).size, 2, names.join(' | '));
  await saveNth(s, 0);
  await s.tap(UNDO);
  await wait(s);
  assert.equal(s.has(t('proplus.assist.error.changed')), false, s.text());
  await saveNth(s, 1);
  assert.equal(s.real.engine.getState().data.events[0].startsLocal.slice(11), '14:00', s.text());
});

const matched = () => {
  const d = DATA();
  d.places = [{ id: 'pl1', tripId: 7, name: 'ルーブル', lat: null, lng: null, coordSource: null, applePlaceId: null, memo: '', ...meta }];
  return d;
};

test('検品 小：名前の一致で、送る残りが無ければ確認を出さず、選びは残す', async () => {
  const s = await mount({ consented: true, data: matched() });
  await s.tap(t('proplus.assist.use.place_link'));
  await pick(s);
  await s.tap(t('proplus.assist.matches.rest'));
  assert.equal(s.log.alerts.length, 0);
  assert.ok(s.has(t('proplus.assist.error.nothingToSend')), s.text());
  await s.fresh();
  assert.equal(chipNames(s, SELECTED).length, 1, s.text());
});

test('検品 小：名前の一致で保存した後の「残りを AI に聞く」「別の相談をする」は、取り消すが消える事を確かめる', async () => {
  for (const label of ['proplus.assist.matches.rest', 'proplus.assist.another']) {
    const d = matched();
    d.events.push(event('e2', '朝食', '2026-12-30T08:00'));
    const s = await mount({ consented: true, data: d });
    await s.tap(t('proplus.assist.use.place_link'));
    await pick(s);
    await s.tap(review(1));
    await s.tap(t('proplus.assist.save.change'));
    await wait(s);
    await s.tap(t(label));
    assert.equal(s.log.alerts.length, 1, label);
    assert.equal(s.log.alerts[0].title, t('proplus.assist.leave.undoTitle'), label);
    await s.fresh();
    assert.ok(s.canTap(UNDO), label);
  }
});

test('検品 M25：答えの後で旅行の行を読めなくなったら、保存できない理由を一覧に出す', async () => {
  const s = await answered();
  await pick(s);
  assert.equal(s.has(t('proplus.ask.unreadable')), false, s.text());
  s.env.rowFails = true;
  await s.change({ focus: 1 });
  await s.fresh();
  assert.ok(s.has(t('proplus.assist.answer.heading')), s.text());
  assert.ok(s.has(t('proplus.ask.unreadable')), s.text());
  assert.equal(s.canTap(review(1)), false, s.text());
});

const check = (s, title) => s.edit((st) => ({
  ...st, listItems: st.listItems.map((x) => (x.title === title ? { ...x, checked: true, checkedAt: '2027-01-01T00:00:00.000Z', updatedAt: '2027-01-01T00:00:00.000Z' } : x)),
}));
const done1 = () => t('proplus.assist.undo.done', { count: 1 });

test('確認の検品：取り消しの書き込みが失敗した後に、その物にチェックを付けても「元に戻しました」と言わない。後で消しても言わない', async () => {
  const s = await real();
  await saveNth(s, 0);
  breakWrite(s);
  await s.tap(UNDO);
  await wait(s);
  await check(s, '物1');
  await s.fresh();
  assert.deepEqual(alive(s), ['物1']);
  assert.equal(s.has(done1()), false, s.text());
  await s.edit((st) => ({ ...st, listItems: st.listItems.map((x) => ({ ...x, deletedAt: meta.createdAt })) }));
  await s.fresh();
  assert.equal(s.has(done1()), false, s.text());
});

test('確認の検品：予定の取り消しの書き込みが失敗した後に、その予定を直しても「元に戻しました」と言わない', async () => {
  const s = await answered('schedule_improve', { engine: true, answer: [{ kind: 'move_event', ref: 1, start: '12:00' }] });
  await saveNth(s, 0);
  breakWrite(s);
  await s.tap(UNDO);
  await wait(s);
  await s.edit((st) => ({ ...st, events: st.events.map((e) => ({ ...e, updatedAt: '2027-01-01T00:00:00.000Z' })) }));
  await s.fresh();
  assert.equal(s.has(done1()), false, s.text());
});

test('N11：取り消しの後の追加の失敗は「元に戻せませんでした」と言わない', async () => {
  const s = await real();
  await saveNth(s, 0);
  await s.tap(UNDO);
  await wait(s);
  await nth(s, 0);
  await openSave(s);
  breakWrite(s);
  await s.tap(ADD);
  await s.fresh();
  assert.ok(s.has(t('proplus.error.saveFailed')), s.text());
  assert.equal(s.has(t('proplus.assist.undo.failed')), false, s.text());
});

test('N16：取り消しを書いている間は、取り消しを押した時のデータを見せる（前の追加の時の物ではない）', async () => {
  const s = await real();
  await saveNth(s, 0);
  await held(s, UNDO, async () => {
    // 押した時には 1 件目は保存済みで、選ぶ印は残り 2 件だけ
    assert.equal(chipNames(s, SELECT).length, 2, s.text());
  });
});

// ─── 単位 C：記録の分類（本物の DB） ───────────────────────────────────────
const RECORDS = [
  [1, 7, 'クロワッサン\n2行目の秘密', null],
  [2, 7, '地下鉄の切符', ''],
  [3, 7, 'お土産の缶', 'souvenir'],
  [4, 9, '別の旅行のメモ', null],
  [5, 7, null, null],
];
const USE = t('proplus.assist.use.record_category');
const CHANGE = t('proplus.assist.save.change');
const SELECT_MARK = t('proplus.assist.draft.select');
const food = t('category.food');
const transport = t('category.transport');
const draftLine = (memo, label) => t('proplus.assist.draft.change', { before: memo, after: label });
const recordName = (memo, label) => [SELECT_MARK, t('proplus.assist.draft.setCategory'), [memo, label].reduce((a, b) => t('proplus.ui.listJoin', { a, b }))].join(' · ');
// 番号は新しい順：1＝地下鉄（記録 2）・2＝クロワッサン（記録 1）
const PROPOSALS = [{ kind: 'set_category', ref: 1, category: 'transport' }, { kind: 'set_category', ref: 2, category: 'food' }];
const categories = async (s) => (await s.rows()).map((r) => r.category);
const rest = async (s) => (await s.rows()).map(({ category, updated_at, ...others }) => others);
const START = [null, '', 'souvenir', null, null];

async function recordAnswer(options = {}) {
  const s = await mount({ consented: true, records: RECORDS, answer: PROPOSALS, ...options });
  await s.tap(USE);
  await s.tap(t('proplus.assist.send'));
  assert.ok(s.has(t('proplus.assist.answer.heading')), s.text());
  return s;
}
const chooseBoth = async (s) => {
  await s.tap(recordName('地下鉄の切符', transport));
  await s.tap(recordName('クロワッサン', food));
  await s.tap(review(2));
  assert.ok(s.has(t('proplus.assist.save.heading')), s.text());
};
/** 書き込みを止めて流し、その間に `happen` を起こす */
async function writing(s, label, happen) {
  let release;
  s.env.hold = new Promise((r) => { release = r; });
  await s.tap(label);
  await happen();
  await React.act(async () => { release(); await new Promise((r) => setTimeout(r, 20)); });
  s.env.hold = null;
  await flush();
}

test('記録の分類：押す → 確認（1 行目だけ）→ 送る → 選ぶ → 付ける → 取り消す → 別の相談で読み直す', async () => {
  const s = await mount({ consented: true, records: RECORDS, answer: PROPOSALS });
  const before = await rest(s);
  assert.ok(s.has(t('proplus.assist.start.uncategorized', { count: 2 })), s.text());
  await s.tap(USE);
  assert.ok(s.has(t('proplus.assist.confirm.heading')));
  assert.ok(s.has('地下鉄の切符') && s.has('クロワッサン'), s.text());
  assert.ok(s.has(t('proplus.assist.confirm.notSentRecords')));
  for (const secret of ['2行目の秘密', 'お土産の缶', '別の旅行のメモ', '1974']) assert.equal(s.has(secret), false, secret);
  await s.tap(t('proplus.assist.send'));
  assert.deepEqual(s.log.sent[0].req.records, [{ n: 1, memo: '地下鉄の切符' }, { n: 2, memo: 'クロワッサン' }]);
  assert.doesNotMatch(JSON.stringify(s.log.sent[0].req), /秘密|1974|12\.34|2026|パリの旅|お土産/);
  assert.ok(s.has(draftLine('地下鉄の切符', transport)), s.text());
  assert.ok(s.has(draftLine('クロワッサン', food)), s.text());
  assert.deepEqual(await categories(s), START, '答えが出ただけでは書かない');

  await chooseBoth(s);
  assert.deepEqual(await categories(s), START, '確認を開いただけでは書かない');
  await s.tap(CHANGE);
  assert.deepEqual(await categories(s), ['food', 'transport', 'souvenir', null, null]);
  assert.deepEqual(await rest(s), before, 'ほかの列は変わらない');
  assert.equal(s.log.writes.length, 0, 'Pro+ のデータは書かない');
  assert.ok(s.has(t('proplus.assist.records.saved', { count: 2 })), s.text());
  assert.ok(s.has(t('proplus.assist.draft.changed')));
  assert.equal(s.has(t('proplus.assist.save.heading')), false);

  // 二重押しの守りの時間を空ける
  await sleep(750);
  await s.rerender();
  await s.tap(UNDO);
  assert.deepEqual(await categories(s), [null, null, 'souvenir', null, null]);
  assert.deepEqual(await rest(s), before);
  assert.ok(s.has(t('proplus.assist.undo.done', { count: 2 })), s.text());
  assert.equal(s.has(t('proplus.assist.records.saved', { count: 2 })), false);
  assert.equal(s.canTap(UNDO), false);
  assert.ok(s.canTap(recordName('クロワッサン', food)), '戻した後は、また選べる');

  await s.tap(t('proplus.assist.another'));
  await s.run(() => s.log.alerts.at(-1).buttons[1].onPress());
  assert.ok(s.has(t('proplus.assist.start.uncategorized', { count: 2 })), s.text());
});

test('記録の分類：案を見ている間に、分類が付いた・別の旅行へ移った記録は上書きしない。件数を理由ごとに言う', async () => {
  const s = await recordAnswer();
  await chooseBoth(s);
  await s.db.runAsync("UPDATE conversion_history SET category = 'other' WHERE id = 1");
  await s.db.runAsync('UPDATE conversion_history SET trip_id = 9 WHERE id = 2');
  await s.tap(CHANGE);
  assert.deepEqual(await categories(s), ['other', '', 'souvenir', null, null]);
  assert.ok(s.has(t('proplus.assist.records.skippedAlready', { count: 1 })), s.text());
  assert.ok(s.has(t('proplus.assist.records.skippedGone', { count: 1 })), s.text());
  assert.equal(s.has(t('proplus.assist.records.saved', { count: 1 })), false);
  assert.ok(s.has(t('proplus.assist.records.already')), s.text());
  assert.ok(s.has(t('proplus.assist.records.missing')), s.text());
  assert.equal(s.canTap(recordName('クロワッサン', food)), false);
  assert.equal(s.canTap(UNDO), false);
});

test('記録の分類：画面に戻って読み直した時、付けられなくなった記録は選びを外す', async () => {
  const s = await recordAnswer();
  await s.tap(recordName('クロワッサン', food));
  assert.ok(s.canTap(review(1)));
  await s.db.runAsync('DELETE FROM conversion_history WHERE id = 1');
  await s.change({ focus: 1 });
  await s.fresh();
  assert.ok(s.has(t('proplus.assist.records.missing')), s.text());
  assert.equal(s.canTap(review(1)), false);
});

test('記録の分類：1 件だけ書けない。入った物は入ったと言い、残りは選んだまま', async () => {
  const s = await recordAnswer();
  await s.db.execAsync("CREATE TRIGGER t BEFORE UPDATE ON conversion_history WHEN old.id = 1 BEGIN SELECT RAISE(ABORT, 'disk'); END");
  await chooseBoth(s);
  await s.tap(CHANGE);
  assert.deepEqual(await categories(s), [null, 'transport', 'souvenir', null, null]);
  assert.ok(s.has(t('proplus.assist.records.saved', { count: 1 })), s.text());
  assert.ok(s.has(t('proplus.assist.records.skippedFailed', { count: 1 })), s.text());
  assert.ok(s.canTap(review(1)), s.text());
  assert.ok(s.canTap(UNDO));
});

test('記録の分類：書けたか分からない時は、付いたとも付かないとも言わない。読めるようになったら決め直して、取り消せる', async () => {
  const s = await recordAnswer();
  await s.tap(recordName('クロワッサン', food));
  await s.tap(review(1));
  s.env.set = async (io, ...a) => { await io.set(...a); throw new Error('after'); };
  s.env.readFails = true;
  s.env.listFails = true;
  await s.tap(CHANGE);
  assert.ok(s.has(t('proplus.assist.records.unknown', { count: 1 })), s.text());
  assert.equal(s.has(t('proplus.assist.records.saved', { count: 1 })), false);
  assert.equal(s.has(t('proplus.assist.draft.changed')), false);
  s.env.readFails = false;
  s.env.listFails = false;
  await s.change({ focus: 1 });
  assert.ok(s.has(t('proplus.assist.records.saved', { count: 1 })), s.text());
  assert.equal(s.has(t('proplus.assist.records.unknown', { count: 1 })), false);
  await sleep(750);
  await s.rerender();
  await s.tap(UNDO);
  assert.deepEqual(await categories(s), START.map((c, n) => (n === 0 ? null : c)));
});

test('記録の分類：書いている間は確認の画面のまま・「済み」と言わない・戻れない。二重に押しても 1 回', async () => {
  const s = await recordAnswer();
  await chooseBoth(s);
  const save = s.log.press.get(CHANGE);
  await writing(s, CHANGE, async () => {
    await s.run(() => save());
    assert.ok(s.has(t('proplus.assist.save.heading')), s.text());
    assert.equal(s.has(t('proplus.assist.draft.changed')), false);
    assert.equal(s.has(t('proplus.assist.records.saved', { count: 2 })), false);
    assert.equal(s.canTap(CHANGE), false);
    assert.equal(s.canTap(t('proplus.assist.save.back')), false);
    assert.equal(s.log.guard.active, false);
    // 記録へ書いている間も、保存の途中の印（`flow` を通らない書き込み）
    assert.equal(s.log.guard.holding(), true);
  });
  assert.equal(s.log.guard.holding(), false);
  assert.equal(s.log.sets, 2);
  assert.ok(s.has(t('proplus.assist.records.saved', { count: 2 })), s.text());
});

test('記録の分類：押した直後（描き直しの前）も、保存の途中の印が立つ', async () => {
  const s = await recordAnswer();
  await chooseBoth(s);
  // 押す前に画面が渡した読み手を、描き直しを待たずに呼ぶ
  const { holding } = s.log.guard;
  assert.equal(holding(), false);
  const press = s.log.press.get(CHANGE);
  let release;
  s.env.hold = new Promise((r) => { release = r; });
  const during = [];
  await s.run(() => { press(); during.push(holding()); });
  assert.deepEqual(during, [true]);
  await React.act(async () => { release(); await new Promise((r) => setTimeout(r, 20)); });
  s.env.hold = null;
  await flush();
  assert.equal(holding(), false);
});

for (const [name, patch] of [['権利が切れた', { access: 'read_only' }], ['旅行が完全削除の一覧に入った', { deleted: new Set([7]) }],
  ['Pro+ の保存の結果が不明になった', { saveUnknown: true }], ['Pro+ の完全削除が途中になった', { deleteIncomplete: true }],
  ['Pro+ のデータが読めなくなった', { loadStatus: { status: 'unreadable' } }]]) {
  test(`記録の分類：書いている途中に${name} → 残りは書かない`, async () => {
    const s = await recordAnswer();
    await chooseBoth(s);
    // 1 件目は SQL へ渡った後。2 件目は、書く直前の確かめで止まる
    await writing(s, CHANGE, () => s.change(patch));
    assert.equal(s.log.sets, 1);
    assert.deepEqual((await categories(s)).filter((c) => c === 'food' || c === 'transport').length, 1);
  });
}

test('記録の分類：閲覧のみの旅行は、行を押せず理由を出す。答えの後に閲覧のみになったら書かない', async () => {
  const s = await recordAnswer();
  await chooseBoth(s);
  s.env.tripReadOnly = true;
  await s.tap(CHANGE);
  assert.deepEqual([s.log.sets, await categories(s)], [0, START]);
  assert.ok(s.has(t('proplus.assist.records.skippedBlocked', { count: 2 })), s.text());
  assert.ok(s.has(t('proplus.assist.records.tripReadOnly')), s.text());

  const o = await mount({ records: RECORDS });
  o.env.tripReadOnly = true;
  await o.change({ focus: 1 });
  assert.ok(o.has(t('proplus.assist.records.tripReadOnly')), o.text());
  assert.equal(o.canTap(USE), false);
});

test('記録の分類：読み込み中・読めない時は理由を出して押せない（0 件と言わない）。0 件なら行を出さない', async () => {
  const s = await mount({ records: RECORDS });
  s.env.listHold = new Promise(() => {});
  await s.change({ focus: 1 });
  assert.ok(s.canTap(USE), '読み直しの間は前の値');
  const failed = await mount({ records: RECORDS });
  failed.env.listFails = true;
  await failed.change({ focus: 1 });
  assert.ok(failed.has(USE) && failed.has(t('proplus.ask.unreadable')), failed.text());
  assert.equal(failed.canTap(USE), false);
  assert.equal(failed.has(t('proplus.assist.start.uncategorized', { count: 0 })), false);
  const none = await mount({ records: [[3, 7, 'お土産の缶', 'souvenir'], [4, 9, '別の旅行', null]] });
  assert.equal(none.has(USE), false, none.text());
});

test('記録の読み取り：旅行が替わったら、前の旅行の結果を出さない。読み終えるまでは loading', async () => {
  const seen = [];
  const pending = new Map();
  const shared = load('hooks/use-assist-records-shared.ts', {
    ...REAL,
    'expo-router': { useFocusEffect: (run) => React.useEffect(() => run(), [run]) },
    '@/config/limits': { isTripReadOnly: () => false },
    '@/hooks/use-purchases': { useIsPro: () => true },
    '@/stores/deleted-trips-store': { useDeletedTripsStore: {} },
    '@/stores/proplus-store': { useProPlusStore: {} },
    '@/stores/trip-store': { useTripStore: (sel) => sel({ activeTrip: null }) },
  });
  const io = { list: (id) => new Promise((resolve) => pending.set(id, resolve)) };
  function Probe({ id }) {
    const r = shared.useAssistRecordsFrom(io, id);
    seen.push([id, r.status, r.rows.map((x) => x.id)]);
    return null;
  }
  const app = await render(h(Probe, { id: 7 }));
  await app.rerender(h(Probe, { id: 9 }));
  await app.act(() => pending.get(7)([{ id: 70 }]));
  assert.deepEqual(seen.at(-1), [9, 'loading', []]);
  await app.act(() => pending.get(9)([{ id: 90 }]));
  assert.deepEqual(seen.at(-1), [9, 'ready', [90]]);
  await app.rerender(h(Probe, { id: 7 }));
  assert.deepEqual(seen.at(-1), [7, 'loading', []]);
});

/** 2 件付けて、二重押しの守りの時間を空けた所 */
async function recordsAdded() {
  const s = await recordAnswer();
  await chooseBoth(s);
  await s.tap(CHANGE);
  await sleep(750);
  await s.rerender();
  return s;
}
const undone = (count) => t('proplus.assist.undo.done', { count });

for (const reread of [false, true]) {
  test(`記録の分類の取り消し：直された記録は戻さない。件数は戻した分だけ（${reread ? '画面に戻って読み直した後' : '読み直す前'}）`, async () => {
    const s = await recordsAdded();
    await s.db.runAsync("UPDATE conversion_history SET category = 'other' WHERE id = 1");
    if (reread) { await s.change({ focus: 1 }); await s.fresh(); assert.ok(s.has(t('proplus.assist.records.already')), s.text()); }
    await s.tap(UNDO);
    assert.deepEqual(await categories(s), ['other', null, 'souvenir', null, null]);
    assert.ok(s.has(undone(1)), s.text());
    assert.equal(s.has(undone(2)), false);
    assert.equal(s.has(t('proplus.assist.records.keptChanged', { count: 1 })), !reread, s.text());
    await s.fresh();
    assert.equal(s.canTap(UNDO), false);
  });
}

test('記録の分類の取り消し：書けない時は「戻しました」と言わず、もう一度取り消せる', async () => {
  const s = await recordsAdded();
  await s.db.execAsync("CREATE TRIGGER t BEFORE UPDATE ON conversion_history BEGIN SELECT RAISE(ABORT, 'disk'); END");
  await s.tap(UNDO);
  assert.deepEqual(await categories(s), ['food', 'transport', 'souvenir', null, null]);
  assert.ok(s.has(t('proplus.assist.records.keptFailed', { count: 2 })), s.text());
  assert.equal(s.has(undone(1)) || s.has(undone(2)), false, s.text());
  await s.db.execAsync('DROP TRIGGER t');
  await sleep(750);
  await s.rerender();
  await s.tap(UNDO);
  assert.deepEqual(await categories(s), [null, null, 'souvenir', null, null]);
  assert.ok(s.has(undone(2)), s.text());
});

test('記録の分類の取り消し：書いている間は「戻しました」と言わない', async () => {
  const s = await recordsAdded();
  await writing(s, UNDO, async () => {
    assert.equal(s.has(undone(1)) || s.has(undone(2)), false, s.text());
    assert.equal(s.canTap(UNDO), false);
  });
  assert.ok(s.has(undone(2)), s.text());
});

// ─── 単位 C の独立検品：書けたか分からない間は、次の「付ける」「取り消す」を受けない ───
const RELOAD = t('proplus.ui.tripLoadRetry');
const saidUnknown = (s, kind, count) => s.has(t(kind === 'add' ? 'proplus.assist.records.unknown' : 'proplus.assist.records.undoUnknown', { count }));
/** 本物の SQL で書いた後に投げ、行の読み直しと一覧の読み直しも失敗させる */
const loseResult = (s, key, only = () => true) => {
  s.env[key] = async (io, ...a) => { const n = await io[key](...a); if (!only(a[0])) return n; s.env.readFails = true; s.env.listFails = true; throw new Error('after'); };
};
const recover = async (s) => {
  s.env.set = null; s.env.clear = null; s.env.readFails = false; s.env.listFails = false;
  await s.tap(RELOAD);
  await s.fresh();
};
const gate = async (s) => { await sleep(750); await s.rerender(); };
/** 押せるなら押す（押せてしまった時に、事実と違う文が出るのを見るため） */
const tapIf = async (s, name) => { const can = s.canTap(name); if (can) await s.tap(name); return can; };

test('検品 中：付ける → 不明 → もう一度は受けない。読み直せたら「付けた」と言う', async () => {
  const s = await recordAnswer();
  await s.tap(recordName('クロワッサン', food));
  await s.tap(review(1));
  const oldSave = s.log.press.get(CHANGE);
  loseResult(s, 'set');
  await s.tap(CHANGE);
  await s.fresh();
  s.env.set = null;
  await gate(s);
  if (await tapIf(s, review(1))) await tapIf(s, CHANGE);
  await s.run(() => oldSave());
  assert.equal(s.has(t('proplus.assist.records.skippedFailed', { count: 1 })), false, s.text());
  assert.ok(saidUnknown(s, 'add', 1), s.text());
  assert.equal(s.canTap(review(1)), false);
  assert.equal(s.log.sets, 1);
  // 読み直しも失敗：同じ表示のまま
  await s.tap(RELOAD);
  await s.fresh();
  assert.ok(saidUnknown(s, 'add', 1), s.text());
  assert.equal(s.has(t('proplus.assist.records.skippedFailed', { count: 1 })), false, s.text());
  await recover(s);
  assert.ok(s.has(t('proplus.assist.records.saved', { count: 1 })), s.text());
  assert.equal(saidUnknown(s, 'add', 1), false);
  assert.equal(s.has(RELOAD), false);
});

test('検品 中：取り消す → 不明 → もう一度は受けない。読み直せたら「戻した」と言う', async () => {
  const s = await recordsAdded();
  const oldUndo = s.log.press.get(UNDO);
  loseResult(s, 'clear');
  await s.tap(UNDO);
  await s.fresh();
  s.env.clear = null;
  await gate(s);
  await tapIf(s, UNDO);
  const clears = s.log.clears;
  await gate(s);
  await s.run(() => oldUndo());
  assert.equal(s.log.clears, clears, '前に描いた時のボタンでも書かない');
  assert.equal(s.has(t('proplus.assist.records.keptFailed', { count: 2 })), false, s.text());
  assert.equal(s.has(t('proplus.assist.records.keptFailed', { count: 1 })), false, s.text());
  assert.ok(saidUnknown(s, 'undo', 2), s.text());
  assert.equal(s.canTap(UNDO), false);
  await recover(s);
  assert.equal(saidUnknown(s, 'undo', 2), false, s.text());
  assert.ok(s.has(undone(2)), s.text());
});

test('検品 中：1 件は付き 1 件は不明 → 取り消しは受けない。決め直した物は同じ 1 回分に入り、1 回で両方戻る', async () => {
  const s = await recordAnswer();
  await chooseBoth(s);
  // 記録 1（クロワッサン）の書き込みだけ結果を失う
  loseResult(s, 'set', (id) => id === 1);
  await s.tap(CHANGE);
  await s.fresh();
  await gate(s);
  await tapIf(s, UNDO);
  assert.deepEqual(await categories(s), ['food', 'transport', 'souvenir', null, null]);
  assert.equal(s.canTap(UNDO), false);
  assert.ok(saidUnknown(s, 'add', 1) && s.has(t('proplus.assist.records.saved', { count: 1 })), s.text());
  await recover(s);
  assert.ok(s.has(t('proplus.assist.records.saved', { count: 2 })), s.text());
  await gate(s);
  await s.tap(UNDO);
  assert.deepEqual(await categories(s), [null, null, 'souvenir', null, null]);
  assert.ok(s.has(undone(2)), s.text());
  assert.equal(s.canTap(UNDO), false);
});

test('検品 中：決め直しの途中も、次の操作を受けない', async () => {
  const s = await recordAnswer();
  await chooseBoth(s);
  loseResult(s, 'set', (id) => id === 1);
  await s.tap(CHANGE);
  await s.fresh();
  let release;
  s.env.readHold = new Promise((r) => { release = r; });
  await recover(s);
  await gate(s);
  assert.equal(s.canTap(UNDO), false, s.text());
  assert.equal(s.canTap(review(1)), false, s.text());
  await s.run(async () => { release(); await sleep(20); });
  s.env.readHold = null;
  await s.fresh();
  assert.ok(s.canTap(UNDO), s.text());
});

test('記録の分類：書いた後の「別の相談」は本体を作り直して読み直す。書いていなければ読み直さない', async () => {
  const another = async (s) => {
    await s.tap(t('proplus.assist.another'));
    await s.run(() => s.log.alerts.at(-1).buttons[1].onPress());
    await s.fresh();
  };
  const unwritten = await recordAnswer();
  const before = unwritten.log.reads.length;
  await another(unwritten);
  assert.equal(unwritten.log.reads.length, before);
  const s = await recordsAdded();
  const reads = s.log.reads.length;
  await another(s);
  assert.ok(s.log.reads.length > reads, String(s.log.reads.length));
});

test('記録の分類：16 件以上は、最初の件数は全部・確認は「16件のうち15件」', async () => {
  const s = await mount({ consented: true, records: Array.from({ length: 16 }, (_, n) => [n + 10, 7, `メモ${n}`, null]) });
  assert.ok(s.has(t('proplus.assist.start.uncategorized', { count: 16 })), s.text());
  await s.tap(USE);
  assert.ok(s.has(t('proplus.assist.dropped', { section: t('proplus.assist.section.records'), used: 15, total: 16 })), s.text());
});

test('記録の分類：案の横のメモは今の値（1 行目）', async () => {
  const s = await recordAnswer();
  await s.db.runAsync("UPDATE conversion_history SET memo = '直したメモ' || char(10) || '2行目' WHERE id = 1");
  await s.change({ focus: 1 });
  await s.fresh();
  assert.ok(s.has(draftLine('直したメモ', food)), s.text());
  assert.equal(s.has(draftLine('クロワッサン', food)), false);
  assert.equal(s.has('2行目'), false);
});

test('取り消しで残した予定：戻した件数と残した予定を言い、失敗にしない', async () => {
  const data = DATA();
  data.events.push(event('e2', '朝食', '2026-12-30T08:00'));
  const s = await answered('schedule_improve', { engine: true, data, answer: [{ kind: 'move_event', ref: 1, start: '12:00' }, { kind: 'move_event', ref: 2, start: '09:00' }] });
  await saveNth(s, 0, 1);
  await s.edit((st) => ({ ...st, events: st.events.map((e) => (e.id === 'e2' ? { ...e, updatedAt: '2027-01-01T00:00:00.000Z' } : e)) }));
  await s.fresh();
  await s.tap(UNDO);
  await wait(s);
  assert.ok(s.has('朝食') && s.has(t('proplus.assist.undo.done', { count: 1 })), s.text());
  assert.equal(s.has(t('proplus.error.saveFailed')) || s.has(t('proplus.assist.undo.failed')), false, s.text());
});

for (const [name, kind, category, after] of [
  ['付けた後でメモが直された', 'add', undefined, 'food'],
  ['付けた後で別の分類に直された', 'add', 'other', 'other'],
  ['取り消した後でメモが直された', 'undo', undefined, null],
]) {
  test(`検品 小：不明の間に${name} → 決め直しは「確かめられません」。違う理由を言わない`, async () => {
    const s = await recordAnswer();
    await s.tap(recordName('クロワッサン', food));
    await s.tap(review(1));
    if (kind === 'undo') {
      await s.tap(CHANGE);
      await gate(s);
      loseResult(s, 'clear');
      await s.tap(UNDO);
    } else {
      loseResult(s, 'set');
      await s.tap(CHANGE);
    }
    await s.fresh();
    await s.db.runAsync(`UPDATE conversion_history SET memo = '直した', ${category ? `category = '${category}', ` : ''}updated_at = '2027-01-01 00:00:00' WHERE id = 1`);
    await recover(s);
    assert.equal((await categories(s))[0], after);
    assert.ok(saidUnknown(s, kind, 1), s.text());
    for (const key of ['skippedAlready', 'skippedFailed', 'keptChanged', 'keptFailed', 'saved']) assert.equal(s.has(t(`proplus.assist.records.${key}`, { count: 1 })), false, `${key} ${s.text()}`);
    assert.equal(s.has(RELOAD), false);
    assert.equal(s.canTap(UNDO), false);
  });
}

// ─── 単位 D：各画面の「AI で提案」から開く（経路の `use`・`noteId`） ─────────────
const CONFIRM = t('proplus.assist.confirm.heading');
const INTRO = t('proplus.assist.intro.heading');
const CHECK = t('proplus.assist.quota.check');
const SEND = t('proplus.assist.send');
const STOP = t('proplus.assist.stop');
const ITEMS = () => ({
  ...DATA(),
  listItems: [{ id: 'i1', tripId: 7, listKind: 'packing', title: 'パスポート', checked: false, category: null, placeId: null, memo: '', sortKey: 1, ...meta }],
  places: [{ id: 'p1', tripId: 7, name: 'オルセー', lat: null, lng: null, memo: '', ...meta }],
});
const silent = (s) => { assert.equal(s.log.quota, 0, '照会しない'); assert.equal(s.log.sent.length, 0, '送らない'); };

for (const [use, extra, shows] of [
  ['packing_missing', {}, 'パスポート'], ['schedule_improve', {}, 'ルーブル見学'], ['note_tidy', { noteId: 'n1' }, 'パン屋へ行く'], ['place_link', {}, 'オルセー'],
]) {
  test(`経路 ${use}：同意の後でも、開いただけでは通信せず、送る内容の確認。「やめる」は元の画面へ`, async () => {
    const s = await mount({ consented: true, data: ITEMS(), params: { tripId: '7', use, ...extra } });
    assert.ok(s.has(CONFIRM), s.text());
    assert.ok(s.has(shows), s.text());
    assert.ok(s.has(t(REAL['@/lib/proplus/assist-screen-core'].ASSIST_USE_KEYS[use])), s.text());
    assert.equal(s.has(INTRO), false);
    assert.equal(s.has(t('proplus.assist.quota.pending')), false, '照会していないのに「確認中」と言わない');
    assert.equal(s.canTap(SEND), false, '回数が分からない間は送れない');
    silent(s);
    await s.rerender();
    silent(s);
    await s.tap(STOP);
    assert.deepEqual(s.log.pushes, ['back']);
    assert.ok(s.has(CONFIRM), '戻る前に最初の画面へ変えない');
  });
}

test('経路から：残りの回数を確かめて、送る', async () => {
  const s = await mount({ consented: true, data: ITEMS(), params: { tripId: '7', use: 'packing_missing' } });
  await s.tap(CHECK);
  assert.equal(s.log.quota, 1);
  assert.equal(s.has(CHECK), false);
  assert.equal(s.log.sent.length, 0);
  await s.tap(SEND);
  assert.equal(s.log.sent.length, 1);
  assert.ok(s.has(t('proplus.assist.answer.heading')), s.text());
});

test('経路から：同意の前は「送る」で同意へ。開いただけでは通信しない', async () => {
  const s = await mount({ data: ITEMS(), params: { tripId: '7', use: 'packing_missing' } });
  assert.ok(s.has(CONFIRM));
  assert.equal(s.has(CHECK), false);
  silent(s);
  await s.tap(SEND);
  assert.ok(s.has(t('proplus.assist.consent.title')));
  silent(s);
  await s.tap(t('proplus.assist.consent.agree'));
  assert.ok(s.has(CONFIRM));
  assert.equal(s.log.sent.length, 0);
});

test('経路から：戻る先が無ければ最初の画面へ。最初の画面の行から始めた確認の「やめる」は、最初の画面へ（照会は今まで通り）', async () => {
  const s = await mount({ consented: true, data: ITEMS(), params: { tripId: '7', use: 'packing_missing' } });
  s.env.canGoBack = false;
  await s.tap(STOP);
  assert.ok(s.has(INTRO));
  assert.deepEqual(s.log.pushes, []);
  await s.fresh();
  assert.ok(s.has(INTRO), '描き直しで確認へ戻さない');
  s.env.canGoBack = true;
  await s.tap(t('proplus.assist.use.packing_missing'));
  assert.equal(s.log.quota, 1);
  await s.tap(STOP);
  assert.ok(s.has(INTRO));
  assert.deepEqual(s.log.pushes, []);
});

test('経路の引数が変わったら 1 回だけ始め直す。同じ引数へ戻っても始めない', async () => {
  const params = { tripId: '7', use: 'packing_missing' };
  const s = await mount({ data: ITEMS(), params });
  s.env.canGoBack = false;
  await s.tap(STOP);
  params.use = 'schedule_improve';
  await s.fresh();
  assert.ok(s.has(CONFIRM), s.text());
  assert.ok(s.has(t('proplus.assist.use.schedule_improve')));
  await s.tap(STOP);
  params.use = 'packing_missing';
  await s.fresh();
  assert.ok(s.has(INTRO), s.text());
  silent(s);
});

test('経路の引数が確認の段で変わっても、今の確認を差し替えない。やめた後にも始めない', async () => {
  const params = { tripId: '7', use: 'packing_missing' };
  const s = await mount({ data: ITEMS(), params });
  params.use = 'schedule_improve';
  await s.fresh();
  assert.ok(s.has(t('proplus.assist.use.packing_missing')));
  assert.equal(s.has(t('proplus.assist.use.schedule_improve')), false);
  s.env.canGoBack = false;
  await s.tap(STOP);
  assert.ok(s.has(INTRO), s.text());
});

test('経路：知らない語・受けない用途・別の旅行や消えた・本文の無いメモは、黙って最初の画面', async () => {
  const data = { ...ITEMS(), notes: [...DATA().notes,
    { ...DATA().notes[0], id: 'other', tripId: 9 }, { ...DATA().notes[0], id: 'gone', deletedAt: '2026-12-01T00:00:00.000Z' }, { ...DATA().notes[0], id: 'blank', body: ' ' }] };
  for (const extra of [
    { use: 'zzz' }, { use: ['packing_missing'] }, { use: 'trip_question' }, { use: 'record_category' }, { use: 'packing_destination' }, { use: 'toString' },
    { use: 'note_tidy' }, { use: 'note_tidy', noteId: 'other' }, { use: 'note_tidy', noteId: 'gone' }, { use: 'note_tidy', noteId: 'blank' }, { use: 'note_tidy', noteId: 'nope' },
  ]) {
    const s = await mount({ consented: true, data, params: { tripId: '7', ...extra } });
    assert.ok(s.has(INTRO), JSON.stringify(extra));
    assert.equal(s.has(CONFIRM), false, JSON.stringify(extra));
    assert.equal(s.has(t('proplus.assist.error.nothingToSend')), false, JSON.stringify(extra));
    silent(s);
    await s.unmount();
  }
});

test('経路：使用中でない旅行は、その旅行の内容だけ', async () => {
  const data = { ...ITEMS(), events: [...DATA().events, { ...DATA().events[0], id: 'r1', tripId: 9, title: 'コロッセオ' }] };
  const s = await mount({ data, params: { tripId: '9', use: 'schedule_improve' } });
  assert.ok(s.has('コロッセオ'), s.text());
  assert.equal(s.has('ルーブル見学'), false);
});

test('経路：送る物が無ければ、最初の画面でその事を言う。その後の「やめる」は最初の画面へ', async () => {
  const s = await mount({ data: { ...DATA(), events: [] }, params: { tripId: '7', use: 'schedule_improve' } });
  assert.ok(s.has(INTRO), s.text());
  assert.ok(s.has(t(REAL['@/lib/proplus/assist-read-core'].ASSIST_CONTEXT_KEYS.nothing_to_send)), s.text());
  await s.tap(t('proplus.assist.use.packing_missing'));
  await s.tap(STOP);
  assert.ok(s.has(INTRO));
  assert.deepEqual(s.log.pushes, []);
});

test('経路：旅行の行を読み終えるまで最初の画面を見せず、読めた後に始める', async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const s = await mount({ data: ITEMS(), params: { tripId: '7', use: 'packing_missing' }, tripGate: gate });
  assert.equal(s.has(INTRO), false, s.text());
  assert.ok(s.has(t('proplus.ui.loading')));
  await s.run(() => release());
  assert.ok(s.has(CONFIRM), s.text());
});

test('経路：旅行の行を読めない時は失敗を言い、「もう一度」で読めたら始める', async () => {
  const s = await mount({ consented: true, data: ITEMS(), params: { tripId: '7', use: 'packing_missing' }, rowFails: true });
  assert.ok(s.has(t('tripCsvExport.failed')), s.text());
  assert.equal(s.has(CONFIRM), false);
  s.env.rowFails = false;
  await s.tap(t('tripCsvExport.retry'));
  assert.ok(s.has(CONFIRM), s.text());
  silent(s);
});

test('経路：同意の記録を読んでいる間も「確認中」と言わず、確かめるボタンも出さない', async () => {
  let release;
  const s = await mount({ consented: true, data: ITEMS(), params: { tripId: '7', use: 'packing_missing' }, consentHold: new Promise((r) => { release = r; }) });
  assert.ok(s.has(CONFIRM), s.text());
  assert.equal(s.has(t('proplus.assist.quota.pending')), false, s.text());
  assert.equal(s.has(CHECK), false);
  await s.run(() => release());
  assert.ok(s.has(CHECK), s.text());
  silent(s);
});

for (const [name, options] of [['門が閉じている', { gateOpen: false }], ['閲覧のみ', { access: 'read_only' }]]) {
  test(`経路つきでも、${name}時は /proplus へ戻し、何も読まず通信しない`, async () => {
    const s = await mount({ ...options, consented: true, params: { tripId: '7', use: 'packing_missing' } });
    assert.ok(s.log.redirects.includes('/proplus'));
    assert.equal(s.log.reads.length, 0);
    silent(s);
  });
}

test('経路から答えを見ている間に、門が一度閉じて開いても、確認の段へ戻らない', async () => {
  const s = await mount({ consented: true, data: ITEMS(), params: { tripId: '7', use: 'packing_missing' } });
  await s.tap(CHECK);
  await s.tap(SEND);
  assert.ok(s.has(t('proplus.assist.answer.heading')), s.text());
  await s.change({ loadStatus: { status: 'loading' } });
  await s.change({ loadStatus: { status: 'ok' } });
  assert.equal(s.has(CONFIRM), false, s.text());
  assert.ok(s.has(INTRO), s.text());
});

test('経路：旅行を後から読めた時に質問の欄へ打っていたら始めない。欄を空にした後も始めない', async () => {
  const s = await mount({ consented: true, data: ITEMS(), params: { tripId: '7', use: 'packing_missing' }, rowFails: true });
  await s.type(HEADING, 'パン屋の予定');
  s.env.rowFails = false;
  await s.change({ focus: s.store.focus + 1 });
  assert.ok(s.has('パリの旅'), s.text());
  assert.equal(s.has(CONFIRM), false, s.text());
  assert.ok(s.has('パン屋の予定'), '打った字は残る');
  await s.type(HEADING, '');
  assert.equal(s.has(CONFIRM), false, s.text());
});

test('経路：質問の待ちの間に引数が経路の用途へ変わっても、始めない', async () => {
  const params = { tripId: '7' };
  const s = await mount({ data: ITEMS(), params, search: () => new Promise(() => {}) });
  await ask(s, 'まったく分からない言葉');
  await s.type(HEADING, '');
  params.use = 'schedule_improve';
  await s.rerender();
  assert.equal(s.has(CONFIRM), false, s.text());
});

test('経路：始め終えた印は旅行ごと・メモごと（同じ画面で旅行だけ・メモだけが変わっても、1 回ずつ始める）', async () => {
  const other = OTHER();
  const data = { ...ITEMS(), events: other.events, listItems: [...ITEMS().listItems, ...other.listItems.filter((x) => x.tripId === 9)],
    notes: [...DATA().notes, { ...DATA().notes[0], id: 'n-second', body: '切符を買う' }] };
  for (const [first, next, shows] of [
    [{ tripId: '7', use: 'schedule_improve' }, { tripId: '9' }, 'コロッセオ見学'],
    [{ tripId: '7', use: 'note_tidy', noteId: 'n1' }, { noteId: 'n-second' }, '切符を買う'],
  ]) {
    const params = { ...first };
    const s = await mount({ data, params });
    s.env.canGoBack = false;
    await s.tap(STOP);
    assert.ok(s.has(INTRO), s.text());
    Object.assign(params, next);
    await s.fresh();
    assert.ok(s.has(CONFIRM), s.text());
    assert.ok(s.has(shows), s.text());
    await s.unmount();
  }
});

test('経路：名前の一致は、開いただけでは照会 0 回。「残りを AI に聞く」を押した時に 1 回', async () => {
  const data = { ...ITEMS(), events: [...DATA().events, { ...DATA().events[0], id: 'm1', title: 'オルセー見学', placeId: null }] };
  const s = await mount({ consented: true, data, params: { tripId: '7', use: 'place_link' } });
  assert.ok(s.has(t('proplus.assist.matches.heading')), s.text());
  silent(s);
  await s.tap(t('proplus.assist.matches.rest'));
  assert.ok(s.has(CONFIRM), s.text());
  assert.equal(s.log.quota, 1);
  assert.equal(s.log.sent.length, 0);
});

// 旅行を決めていない場所は結べないので一覧に出ず、名前が一致した予定は送る内容から外れる
const TRIPLESS = () => ({
  ...DATA(), events: [{ ...DATA().events[0], id: 'st', title: '駅前で集合', placeId: null }],
  places: [{ id: 'free', tripId: null, name: '駅前', lat: null, lng: null, memo: '', ...meta }, { id: 'here', tripId: 7, name: '美術館', lat: null, lng: null, memo: '', ...meta }],
});

test('経路：名前の一致が旅行を決めていない場所だけの予定は、送る物が無い', async () => {
  const s = await mount({ data: TRIPLESS(), params: { tripId: '7', use: 'place_link' } });
  assert.ok(s.has(t(REAL['@/lib/proplus/assist-read-core'].ASSIST_CONTEXT_KEYS.nothing_to_send)), s.text());
});

// ─── T48：地域で断られた後の動き ───────────────────────────────────────────
test('T48 中1：地域の外の間は、戻る・前面に戻るで 1 回ずつ取り直し、使えるに変われば「AI に聞く」が押せる。直った後は増やさない', async () => {
  const s = await mount({ consented: true });
  let region = 'unavailable';
  s.env.quota = async (mock) => ({ ...(await mock.getQuota()), region: { assistant: region } });
  await s.tap(t('proplus.assist.use.packing_missing'));
  await s.tap(t('proplus.assist.stop'));
  await ask(s, '次の予定は？');
  assert.equal(s.canTap(t('proplus.assist.offer.button')), false, s.text());
  assert.ok(s.has(t('proplus.ask.blocked.region')), s.text());
  const at = s.log.quota;
  await s.back();
  assert.equal(s.log.quota, at + 1);
  await s.foreground();
  assert.equal(s.log.quota, at + 2);
  s.env.consented = false;
  await s.back();
  await s.foreground();
  assert.equal(s.log.quota, at + 2, '同意の記録が無ければ取り直さない');
  s.env.consented = true;
  region = 'available';
  await s.back();
  assert.equal(s.log.quota, at + 3);
  assert.equal(s.has(t('proplus.ask.blocked.region')), false, s.text());
  assert.ok(s.canTap(t('proplus.assist.offer.button')));
  await s.back();
  await s.foreground();
  assert.equal(s.log.quota, at + 3);
});

test('T48 中1：「もう一度」は取り直した答えで判定し、地域の外なら送らずに知らせる。使えるに変われば知らせを消す', async () => {
  const s = await mount({ consented: true });
  let region = 'available';
  s.env.quota = async (mock) => ({ ...(await mock.getQuota()), region: { assistant: region } });
  s.env.ask = async () => ({ ok: false, code: 'offline' });
  await s.tap(t('proplus.assist.use.packing_missing'));
  region = 'unavailable';
  await s.tap(t('proplus.assist.send'));
  // 届いたか分からない送信の後の取り直しで、地域の外と分かる
  assert.equal(s.log.sent.length, 1);
  await s.tap(t('aiTranslate.recovery.retry'));
  assert.equal(s.log.sent.length, 1, '地域の外の間は送らない');
  assert.ok(s.has(t('proplus.ask.blocked.region')), s.text());
  region = 'available';
  await s.back();
  assert.equal(s.has(t('proplus.ask.blocked.region')), false, s.text());
  region = 'unavailable';
  await s.tap(t('aiTranslate.recovery.retry'));
  assert.equal(s.log.sent.length, 2, '使える時は押した時に取り直さない');
});

test('T48 中1：「送る」を押した時は、取り直した答えで送る', async () => {
  const s = await mount({ consented: true });
  let region = 'available';
  s.env.quota = async (mock) => ({ ...(await mock.getQuota()), region: { assistant: region } });
  s.env.ask = async () => ({ ok: false, code: 'offline' });
  await s.tap(t('proplus.assist.use.packing_missing'));
  region = 'unavailable';
  await s.tap(t('proplus.assist.send'));
  region = 'available';
  await s.tap(t('aiTranslate.recovery.retry'));
  assert.equal(s.log.sent.length, 2, s.text());
});

test('T48 中1：使える時は戻っても照会を増やさない。同意していなければ 0 回', async () => {
  const s = await mount({ consented: true });
  await s.tap(t('proplus.assist.use.packing_missing'));
  const at = s.log.quota;
  await s.back();
  await s.foreground();
  assert.equal(s.log.quota, at);
  const before = await mount();
  await before.back();
  await before.foreground();
  assert.equal(before.log.quota, 0);
});

// ─── 行く国・地域（PP-01） ───────────────────────────────────────────────────

test('行く国・地域：送る内容の確認に出て、そのまま中継へ渡る', async () => {
  const s = await mount({ regions: ['FR'], consented: true, params: { tripId: '7', use: 'packing_missing' } });
  assert.ok(s.has(t('proplus.assist.confirm.heading')), s.text());
  assert.ok(s.has(t('region.name.FR')), s.text());
  await s.tap(t('proplus.assist.quota.check'));
  await s.tap(t('proplus.assist.send'));
  assert.deepEqual(s.log.sent.map((x) => x.req.trip.regions), [[t('region.name.FR')]]);
});

test('行く国・地域：この送信だけ外せる（確認の内容からも本文からも消える）', async () => {
  const s = await mount({ regions: ['FR'], consented: true, params: { tripId: '7', use: 'packing_missing' } });
  await s.tap(t('proplus.assist.confirm.dropRegions'));
  assert.ok(s.has(t('proplus.assist.confirm.heading')), s.text());
  assert.ok(!s.has(t('region.name.FR')), s.text());
  assert.ok(!s.canTap(t('proplus.assist.confirm.dropRegions')));
  await s.tap(t('proplus.assist.quota.check'));
  await s.tap(t('proplus.assist.send'));
  assert.deepEqual(s.log.sent.map((x) => x.req.trip.regions), [[]]);
});

test('行く国・地域が無ければ、外すボタンは無い。読み終えるまでは、経路からでも送る内容を組まない', async () => {
  const none = await mount({ consented: true, params: { tripId: '7', use: 'packing_missing' } });
  assert.ok(none.has(t('proplus.assist.confirm.heading')));
  assert.ok(!none.canTap(t('proplus.assist.confirm.dropRegions')));
  const pending = await mount({ regionsPending: true, params: { tripId: '7', use: 'packing_missing' } });
  assert.ok(!pending.has(t('proplus.assist.confirm.heading')), pending.text());
});

test('行き先に合う持ち物：国・地域が在れば、行き先の欄の初めの値にする', async () => {
  const s = await mount({ regions: ['FR', 'IT'] });
  await s.tap(t('proplus.assist.use.packing_destination'));
  const label = t('proplus.assist.start.destinationLabel');
  assert.ok(s.has(`[${label}:${t('proplus.ui.listJoin', { a: t('region.name.FR'), b: t('region.name.IT') })}]`), s.text());
});

test('入口の説明：アプリの中の情報で答える（ネットの検索はしない）・一から作る相談は短い案だけ', async () => {
  const s = await mount();
  assert.ok(s.has(t('proplus.assist.intro.scope')), s.text());
  assert.ok(s.has(t('proplus.assist.intro.newTrip')), s.text());
});

test('行く国・地域：行き先の欄の初めの値のまま外すと、本文のどこにも国名が残らない', async () => {
  const s = await mount({ regions: ['FR'], consented: true });
  await s.tap(t('proplus.assist.use.packing_destination'));
  await s.tap(t('proplus.assist.start.destinationSend'));
  assert.ok(s.has(t('region.name.FR')), s.text());
  await s.tap(t('proplus.assist.confirm.dropRegions'));
  assert.ok(!s.has(t('region.name.FR')), s.text());
  if (s.canTap(t('proplus.assist.quota.check'))) await s.tap(t('proplus.assist.quota.check'));
  await s.tap(t('proplus.assist.send'));
  assert.equal(s.log.sent.length, 1);
  assert.ok(!JSON.stringify(s.log.sent[0].req).includes(t('region.name.FR')), JSON.stringify(s.log.sent[0].req));
});

test('行く国・地域：外した後に同意の段を通っても、戻らない', async () => {
  const s = await mount({ regions: ['FR'], params: { tripId: '7', use: 'packing_missing' } });
  await s.tap(t('proplus.assist.confirm.dropRegions'));
  if (s.canTap(t('proplus.assist.quota.check'))) await s.tap(t('proplus.assist.quota.check'));
  await s.tap(t('proplus.assist.send'));
  await s.tap(t('proplus.assist.consent.agree'));
  if (s.log.sent.length === 0) await s.tap(t('proplus.assist.send'));
  assert.deepEqual(s.log.sent.map((x) => x.req.trip.regions), [[]]);
});

test('行く国・地域を読めない時は、確認の段でそう言う（国を使わない用途では言わない・読めていれば言わない）', async () => {
  const failed = await mount({ regionsFailed: true, params: { tripId: '7', use: 'packing_missing' } });
  assert.ok(failed.has(t('proplus.assist.confirm.heading')) && failed.has(t('tripRegions.loadFailed')), failed.text());
  const ok = await mount({ params: { tripId: '7', use: 'packing_missing' } });
  assert.ok(!ok.has(t('tripRegions.loadFailed')));
});

test('行く国・地域を外す：行き先の欄に書き足してあっても、国の名前だけを除く。画面と本文が一致する', async () => {
  const [fr, it] = [t('region.name.FR'), t('region.name.IT')];
  for (const [typed, want] of [[`${fr}、パリ`, 'パリ'], [`  ${fr} `, ''], [`${it}、${fr}の南`, 'の南'], ['パリ', 'パリ']]) {
    const s = await mount({ regions: ['FR', 'IT'], consented: true });
    await s.tap(t('proplus.assist.use.packing_destination'));
    await s.type(t('proplus.assist.start.destinationLabel'), typed);
    await s.tap(t('proplus.assist.start.destinationSend'));
    await s.tap(t('proplus.assist.confirm.dropRegions'));
    assert.ok(!s.has(fr) && !s.has(it), s.text());
    if (want !== '') assert.ok(s.has(want), s.text());
    if (s.canTap(t('proplus.assist.quota.check'))) await s.tap(t('proplus.assist.quota.check'));
    await s.tap(t('proplus.assist.send'));
    assert.deepEqual([s.log.sent[0].req.question, s.log.sent[0].req.trip.regions], [want, []], typed);
  }
});
