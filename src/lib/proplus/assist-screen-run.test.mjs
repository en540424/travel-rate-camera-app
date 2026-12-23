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
]) {
  REAL[spec] = await import(new URL(`../../${spec.slice(2)}.ts`, import.meta.url));
}
const { EMPTY_PROPLUS_STATE_V2 } = await import('./proplus-v2-core.ts');
const Mock = await import('../ai/ai-gateway-mock.ts');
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

async function mount({ gateOpen = true, access = 'full', loadStatus = { status: 'ok' }, activeTripId = 7, data = DATA(), params = {}, consented = false, search = null } = {}) {
  const log = { press: new Map(), inputs: new Map(), pushes: [], redirects: [], reads: [], opened: 0, searches: [], sent: [], quota: 0, guard: null, alerts: [] };
  const env = { consented, saveFails: false, ask: null };
  const mock = Mock.createMockGateway({});
  const gateway = {
    async getQuota() { log.quota += 1; return mock.getQuota(); },
    async askAssistant(req, key) { log.sent.push({ req, key }); return env.ask ? env.ask(req, key, mock) : mock.askAssistant(req, key); },
  };
  const press = (name, fn, disabled) => log.press.set(name, disabled || !fn ? null : fn);
  const button = ({ title, onPress, disabled }) => { press(title, onPress, disabled); return h('button', null, title); };
  const rn = {
    ScrollView: host('scroll'), View: host('view'), StyleSheet: { create: (o) => o }, Keyboard: { dismiss() {} },
    Alert: { alert: (title, body, buttons) => log.alerts.push({ title, body, buttons }) },
  };
  const ui = {
    pp: {},
    AccessNotice: ({ blocked }) => h('access', null, `(blocked:${blocked})`),
    Notice: host('notice'),
    LinkRow: ({ title, sub, onPress }) => { press(title, onPress); return h('row', null, `${title}|${sub}`); },
    Row: ({ title, onPress }) => { press(title, onPress); return h('row', null, title); },
    joinSubParts: (parts) => parts.filter(Boolean).join(' · '),
  };
  const shared = load('hooks/use-trip-hub-shared.ts', {
    ...REAL,
    'expo-router': { useFocusEffect: (run) => React.useEffect(() => run(), [run]) },
    '@/config/feature-flags': { SHOW_PRO: true },
    '@/config/limits': { isTripReadOnly: () => false },
    '@/hooks/use-now': { useNow: () => NOW },
    '@/hooks/use-proplus': { useProPlusAccess: () => access },
    '@/hooks/use-purchases': { useIsPro: () => true },
    '@/hooks/use-trip-reader': { useTripReader: () => ({ readAllTrips: ALL_TRIPS }) },
    '@/lib/proplus/device-services': { deviceTimeZone: () => 'Asia/Tokyo' },
    '@/stores/deleted-trips-store': { useDeletedTripsStore: (sel) => sel({ ids: NONE }) },
    '@/stores/fx-store': { useStaleConfirmed: () => false },
    '@/stores/proplus-store': { useProPlusStore: (sel) => sel({ data, loadStatus, deleteIncomplete: false, saveUnknown: false }) },
    '@/stores/trip-store': { useTripStore: (sel) => sel({ activeTrip }) },
  });
  const activeTrip = activeTripId === null ? null : { id: activeTripId, name: 'パリの旅', archived_at: null };
  const readers = {
    readTrip: async (id) => { log.reads.push(id); return id === 7 ? TRIP_ROW : null; },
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
    '@/config/assist-gate': gate,
    '@/config/feature-flags': flags,
    '@/hooks/use-now': { useNow: () => NOW },
    '@/i18n': i18n,
    '@/lib/ai/ai-assistant-consent': {
      hasAiAssistantConsent: async () => env.consented,
      saveAiAssistantConsent: async () => { if (env.saveFails) return false; env.consented = true; return true; },
    },
    '@/lib/ai/ai-gateway-client': { getAiGateway: () => gateway },
    '@/lib/proplus/ask-count-storage': { recordAskCount: async () => {} },
    '@/stores/deleted-trips-store': { useDeletedTripsStore: (sel) => sel({ ids: NONE }) },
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
    '@/i18n': i18n,
    '@/theme/tokens': { spacing: {} },
  });
  const screen = load('app/proplus/assist.tsx', {
    ...REAL,
    'expo-router': { Redirect: ({ href }) => { log.redirects.push(href); return null; }, useLocalSearchParams: () => params },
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
    '@/components/ui/SettingRow': { SettingRow: ({ label, onPress }) => { press(label, onPress); return h('row', null, label); } },
    '@/config/assist-gate': gate,
    '@/hooks/use-all-trip-names': { useAllTripNames: () => NAMES },
    '@/hooks/use-assistant': assistantHook,
    '@/hooks/use-discard-guard': { useDiscardGuard: (active, keys) => { log.guard = { active, keys }; } },
    '@/hooks/use-history-memo-search': searchHook,
    '@/hooks/use-now': { useNow: () => NOW },
    '@/hooks/use-opened-trip': { useOpenedTrip: () => { log.opened += 1; return REAL['@/lib/proplus/opened-trip-core'].OPENED_TRIP_IDLE; } },
    '@/hooks/use-proplus': { useProPlusAccess: () => access, useProPlusData: () => ({ data, loadStatus, deleteIncomplete: false, saveUnknown: false }) },
    '@/hooks/use-rate-labels': { useRateLabels: () => ({ noConversion: '変換なし', rateUnset: 'レート未設定' }) },
    '@/hooks/use-trip-hub': { useTripHub: (id, options) => shared.useTripHubFrom(readers, id, options) },
    '@/i18n': i18n,
    '@/i18n/region-format': { REGION_FORMAT: { clock: '24h' } },
    '@/lib/proplus/device-services': { deviceTimeZone: () => 'Asia/Tokyo' },
    '@/stores/trip-store': { useTripStore: (sel) => sel({ activeTrip }) },
    '@/theme/tokens': { spacing: {} },
  }).default;
  const app = await render(h(screen));
  await flush();
  const shown = () => app.text();
  return {
    log, env,
    text: shown,
    has: (part) => shown().includes(part),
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
const NONE = new Set();
const ALL_TRIPS = async () => [];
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
  const found = (memo) => ({ rows: [{ id: 1, tripId: 7, tripName: 'パリの旅', memo, createdAt: '2026-12-28T00:00:00Z', ended: false }], hasMore: false, scanCapped: false });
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

for (const [name, options] of [['門が閉じている', { gateOpen: false }], ['契約が無い', { access: 'none' }], ['契約が切れた', { access: 'lapsed' }], ['非表示の Build', { access: 'hidden' }]]) {
  test(`${name}：/proplus へ戻し、何も読まず通信しない`, async () => {
    const s = await mount(options);
    assert.deepEqual([...new Set(s.log.redirects)], ['/proplus']);
    assert.deepEqual([s.log.reads.length, s.log.opened, s.log.searches.length, s.log.quota, s.log.sent.length], [0, 0, 0, 0, 0]);
  });
}

test('保存の読み込み中は戻さない', async () => {
  const s = await mount({ access: 'lapsed', loadStatus: { status: 'loading' } });
  assert.equal(s.log.redirects.length, 0);
  assert.ok(s.has(t('proplus.ui.loading')));
});
