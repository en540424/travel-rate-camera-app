/**
 * H-X87 の 3：通知の予約（近い順に 50 件）に入らないリマインダーの見せ方。リマインダーの画面は本物のソースで描く。旅のしおり・相談の答えは本物の核。
 */
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

import { h, host, load, render } from '../../../tools/test-helpers/mini-render.mjs';

globalThis.__DEV__ = false;
register('./ts-resolve-hook.mjs', import.meta.url);

const REAL = {};
for (const spec of ['@/config/proplus-limits', '@/lib/proplus/opened-trip-core', '@/lib/proplus/reminders-ops-core', '@/lib/proplus/reminders-screen-core', '@/lib/proplus/screen-flow-core']) {
  REAL[spec] = await import(new URL(`../../${spec.slice(2)}.ts`, import.meta.url));
}
const H = await import('./trip-hub-core.ts');
const Screen = await import('./trip-hub-screen-core.ts');
const Ask = await import('./ask-route-core.ts');
const Assist = await import('./assist-screen-core.ts');
const { EMPTY_PROPLUS_STATE_V2 } = await import('./proplus-v2-core.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator } = await import('../../i18n/i18n-core.ts');
const t = createTranslator(DICTIONARIES, 'ja');

const NOW = new Date('2026-12-01T00:00:00.000Z');
const meta = { createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z', deletedAt: null };
const rem = (id, tripId, atLocal) => ({ id, tripId, target: { type: 'none' }, title: id, trigger: { kind: 'absolute', atLocal, tz: 'UTC' }, enabled: true, doneAt: null, ...meta });
const many = (tripId, n, day) => Array.from({ length: n }, (_, i) => rem(`t${tripId}-${i}`, tripId, `2026-12-${day}T${String(Math.floor(i / 6)).padStart(2, '0')}:${String((i % 6) * 10).padStart(2, '0')}`));
const state = (reminders) => ({ ...EMPTY_PROPLUS_STATE_V2, reminders });
/** 旅行 2 の早い 50 件で枠が埋まり、旅行 1 の 2 件は入らない */
const STARVED = state([...many(2, 50, '05'), ...many(1, 2, '10')]);
/** 旅行 1 だけで 51 件：最後の 1 件が入らない */
const OVER = state(many(1, 51, '05'));
const TRIP = { id: 1, name: '旅', started_at: '2026-12-01', ended_at: '2026-12-20', archived_at: null };

async function open(data, permission = 'granted') {
  const w = { rows: new Map(), permission: null };
  const component = load('app/proplus/reminders.tsx', {
    '@/components/domain/FeatureHead': { FeatureBand: ({ text }) => h('band', null, text), FeatureCard: ({ title, children }) => h('head-card', null, h('text', null, title), children), FeatureTile: () => null },
    ...REAL,
    'expo-router': { router: { push() {} }, useLocalSearchParams: () => ({}) },
    'react-native': { ScrollView: host('scroll'), View: host('view') },
    '@/components/proplus/no-trip-guide': { NoTripGuide: () => null },
    '@/components/proplus/notification-permission-notice': { NotificationPermissionNotice: ({ onPermission }) => { w.permission = onPermission; return null; } },
    '@/components/proplus/proplus-ui': {
      pp: {}, ProPlusError: () => null, AccessNotice: () => null, Notice: host('notice'), Chip: () => null,
      joinSubParts: (parts) => parts.filter(Boolean).join(' · '), Row: ({ title, sub }) => { w.rows.set(title, sub); return null; },
    },
    '@/components/themed-text': { ThemedText: host('text') },
    '@/components/ui/EmptyState': { EmptyState: () => null },
    '@/components/ui/PrimaryButton': { PrimaryButton: () => null },
    '@/components/ui/SectionCard': { SectionCard: host('card') },
    '@/hooks/use-all-trip-names': { useAllTripNames: () => ({ status: 'ready', trips: [] }) },
    '@/hooks/use-apply-flow': { useApplyFlow: () => ({ busy: false, errors: [], run() {} }) },
    '@/hooks/use-now': { useNow: () => NOW },
    '@/hooks/use-opened-trip': { useOpenedTrip: () => REAL['@/lib/proplus/opened-trip-core'].OPENED_TRIP_IDLE },
    '@/hooks/use-proplus': { useProPlusAccess: () => 'full', useProPlusData: () => ({ data, loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false }) },
    '@/i18n': { useT: () => t },
    '@/stores/trip-store': { useTripStore: (sel) => sel({ activeTrip: TRIP }) },
  }).default;
  const app = await render(h(component));
  const permit = (p) => app.act(() => w.permission(p));
  if (permission !== null) await permit(permission);
  return { w, app, permit };
}
const overflow = (count) => t('proplus.reminders.next.overflow', { limit: 50, count });
const MARK = t('proplus.reminders.row.unscheduled');
const marked = (w) => [...w.rows].filter(([, sub]) => sub.includes(MARK)).map(([title]) => title).sort();

test('画面：1 件も予約に入らない旅行でも、上限の文と件数を出し、行に印を付ける', async () => {
  const s = await open(STARVED);
  assert.ok(s.app.text().includes(t('proplus.reminders.next.none')));
  assert.ok(s.app.text().includes(overflow(2)), s.app.text());
  assert.deepEqual(marked(s.w), ['t1-0', 't1-1']);
  // 印は補足の先頭（2 行の末尾で切れない）
  assert.ok(s.w.rows.get('t1-0').startsWith(MARK), s.w.rows.get('t1-0'));
  await s.app.unmount();
});

test('画面：予約に入らない行だけに印を付ける', async () => {
  const s = await open(OVER);
  assert.ok(s.app.text().includes(overflow(1)));
  assert.deepEqual([s.w.rows.size, marked(s.w)], [51, ['t1-50']]);
  await s.app.unmount();
});

test('画面：通知の許可を読む前と、許可が無い間は、上限の文も行の印も出さない。許可されたら出る', async () => {
  const s = await open(STARVED, null);
  for (const p of [null, 'denied', 'undetermined']) {
    if (p !== null) await s.permit(p);
    assert.equal(s.app.text().includes(overflow(2)), false, p);
    assert.deepEqual(marked(s.w).length > 0 && s.w.rows.get('t1-0').includes(MARK), false, p);
  }
  await s.permit('granted');
  assert.ok(s.app.text().includes(overflow(2)));
  assert.deepEqual(marked(s.w), ['t1-0', 't1-1']);
  await s.app.unmount();
});

const hubInput = (data) => ({
  access: 'full', loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, state: data, tripId: 1,
  trip: { status: 'ready', tripId: 1, row: { ...TRIP, base_currency: 'EUR', target_currency: 'JPY', manual_rate: 160, budget_jpy: null } },
  today: { date: '2026-12-01', tz: 'UTC' }, now: NOW, endedTrips: { status: 'ready', ids: new Set() },
});
const UNSCHEDULED = t('proplus.hub.remindersUnscheduled', { count: 2 });

test('旅のしおり：予約に入っていない件数を捨てず、リマインダーの 1 行に出す', () => {
  const plus = H.buildTripHubPlus(hubInput(STARVED));
  assert.deepEqual(plus.sections.nextReminder, { state: 'none', unscheduled: 2 });
  const screen = Screen.buildTripHubScreen({
    route: { kind: 'none' }, base: H.buildTripHubBase({ tripId: 1, trip: hubInput(STARVED).trip, totals: { status: 'loading' }, activeTripId: 1, recordable: true, today: '2026-12-01', now: NOW, staleConfirmed: false }),
    plus, access: 'full', activeTripId: 1, data: STARVED, introHidden: false, deviceTz: 'UTC', t, eventTime: () => '', untilText: () => '', rateLabels: { noConversion: '', rateUnset: '' },
  });
  const hero = screen.sections.find((x) => x.kind === 'head').hero;
  assert.deepEqual(hero.reminder, { text: UNSCHEDULED, href: { pathname: '/proplus/reminders', params: { tripId: '1' } } });
});

test('相談の答え：「ありません」とだけ言わず、予約していない件数を言う', () => {
  const input = hubInput(STARVED);
  const route = Ask.routeConsult({
    text: '次のリマインダーはいつ？', language: 'ja', state: STARVED, nowMs: NOW.getTime(), history: { status: 'idle' },
    hub: { base: H.buildTripHubBase({ tripId: 1, trip: input.trip, totals: { status: 'loading' }, activeTripId: 1, recordable: true, today: '2026-12-01', now: NOW, staleConfirmed: false }), plus: H.buildTripHubPlus(input), categories: { state: 'idle' }, dayDigest: () => null },
    ai: { access: 'full', available: true, regionAllowed: true, online: true, remaining: 10, consented: true },
  });
  const [fact] = route.answer.facts;
  assert.deepEqual([fact.kind, fact.count], ['reminder_unscheduled', 2]);
  assert.deepEqual(Assist.factLines({ t, data: STARVED }, fact, 'next_reminder', 'k'), [{ kind: 'text', key: 'k', text: UNSCHEDULED }]);
});

test('次に鳴る物が在る旅行でも、予約していない件数を捨てない（しおり・相談の答え）', () => {
  const data = state([...many(2, 49, '05'), ...many(1, 2, '10')]);
  const input = hubInput(data);
  const count = t('proplus.hub.remindersUnscheduled', { count: 1 });
  const base = H.buildTripHubBase({ tripId: 1, trip: input.trip, totals: { status: 'loading' }, activeTripId: 1, recordable: true, today: '2026-12-01', now: NOW, staleConfirmed: false });
  const plus = H.buildTripHubPlus(input);
  const screen = Screen.buildTripHubScreen({
    route: { kind: 'none' }, base, plus, access: 'full', activeTripId: 1, data, introHidden: false, deviceTz: 'UTC', t, eventTime: () => '', untilText: () => '', rateLabels: { noConversion: '', rateUnset: '' },
  });
  const { reminder } = screen.sections.find((x) => x.kind === 'head').hero;
  assert.ok(reminder.text.includes('t1-0') && reminder.text.includes(count), reminder.text);
  const route = Ask.routeConsult({
    text: '次のリマインダーはいつ？', language: 'ja', state: data, nowMs: NOW.getTime(), history: { status: 'idle' },
    hub: { base, plus, categories: { state: 'idle' }, dayDigest: () => null },
    ai: { access: 'full', available: true, regionAllowed: true, online: true, remaining: 10, consented: true },
  });
  assert.deepEqual(route.answer.facts.map((x) => [x.kind, x.count ?? x.id]), [['reminder', 't1-0'], ['reminder_unscheduled', 1]]);
});
