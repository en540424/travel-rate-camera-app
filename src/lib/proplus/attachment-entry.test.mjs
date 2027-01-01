/**
 * PP-07 U3・U4：予定・メモ・リストの項目の編集画面の入口（`components/proplus/attachment-entry.tsx`）・保存前の案内・予定の削除の文・一覧の行の印・
 * 写す画面の文・追加の画面の戻り先。画面と部品は本物のソースで描く。
 */
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

import { h, host, load, render } from '../../../tools/test-helpers/mini-render.mjs';

globalThis.__DEV__ = false;
register('./ts-resolve-hook.mjs', import.meta.url);

const REAL = {};
for (const spec of [
  '@/config/proplus-limits', '@/theme/tokens', '@/i18n/weekday-keys',
  '@/lib/proplus/attachment-owner-core', '@/lib/proplus/attachments-screen-core', '@/lib/proplus/edit-screen-common-core', '@/lib/proplus/events-ops-core', '@/lib/proplus/events-screen-core',
  '@/lib/proplus/lists-ops-core', '@/lib/proplus/lists-screen-core', '@/lib/proplus/notes-ops-core', '@/lib/proplus/notes-screen-core', '@/lib/proplus/opened-trip-core',
  '@/lib/proplus/schedule-nav-core', '@/lib/proplus/screen-flow-core', '@/lib/proplus/draft-notice-core', '@/lib/proplus/trip-events-core',
]) {
  REAL[spec] = await import(new URL(`../../${spec.slice(2)}.ts`, import.meta.url));
}
const Owner = REAL['@/lib/proplus/attachment-owner-core'];
const Screen = REAL['@/lib/proplus/attachments-screen-core'];
const Lists = REAL['@/lib/proplus/lists-screen-core'];
const { EMPTY_PROPLUS_STATE_V2 } = await import('./proplus-v2-core.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator } = await import('../../i18n/i18n-core.ts');
const t = createTranslator(DICTIONARIES, 'ja');

const meta = { createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z', deletedAt: null };
const ev = (id, tripId, over = {}) => ({ id, tripId, title: `予定${id}`, kind: 'other', allDay: false, startsLocal: '2026-12-21T10:00', endsLocal: null, tz: 'Asia/Tokyo', endsTz: null, placeId: null, memo: '', ...meta, ...over });
const note = (id, tripId, over = {}) => ({ id, tripId, eventId: null, title: `メモ${id}`, body: '本文', pinned: false, sortKey: 1, ...meta, ...over });
const item = (id, tripId, over = {}) => ({ id, listKind: tripId === null ? 'shopping' : 'packing', tripId, title: `項目${id}`, quantity: null, category: null, phase: null, checked: false, checkedAt: null, checkChangedAt: null, placeId: null, memo: '', sortKey: 1, sourceItemId: null, ...meta, ...over });
let seq = 0;
const att = (type, id, over = {}) => ({ id: `a${++seq}`, tripId: 7, owner: type === 'trip' ? { type } : { type, id }, kind: 'url', url: 'https://example.com/', relPath: null, mime: null, sizeBytes: null, title: 't', ...meta, ...over });
/** 数えてはいけない物：旅行の添付・別の持ち主・同じ id で種類が違う物・消した物 */
const noise = (type, id) => [
  att('trip'), att(type, `${id}x`), ...['event', 'note', 'listItem'].filter((k) => k !== type).map((k) => att(k, id)), att(type, id, { deletedAt: meta.createdAt }),
];

const DATA = {
  ...EMPTY_PROPLUS_STATE_V2,
  events: [ev('e1', 7)],
  notes: [note('n1', 7, { eventId: 'e1' }), note('n9', 9)],
  listItems: [item('i1', 7), item('d1', null), item('i9', 9)],
};
const PARIS = { id: 7, name: 'パリの旅', started_at: '2026-12-20T00:00:00.000Z', ended_at: null };

const SCREENS = {
  event: { path: 'app/proplus/event-edit.tsx', id: 'e1', titleLabel: t('proplus.event.title.label'), trip: '7' },
  note: { path: 'app/proplus/notes-edit.tsx', id: 'n1', titleLabel: t('proplus.notes.field.title'), trip: '7' },
  listItem: { path: 'app/proplus/lists-edit.tsx', id: 'i1', titleLabel: t('proplus.lists.field.title'), trip: '7' },
};
const ENTRY = t('proplus.attachments.title');
const SAVE_FIRST = t('proplus.attachments.saveFirst');
const count = (n) => t('proplus.attachments.home.count', { count: n });

const newWorld = (o = {}) => ({
  pushes: [], alerts: [], inputs: new Map(), values: new Map(), ghost: new Map(), row: null, access: 'full', loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false,
  busy: false, params: {}, data: DATA, ...o,
});
const storeOf = (w) => ({ data: w.data, loadStatus: w.loadStatus, deleteIncomplete: w.deleteIncomplete, saveUnknown: w.saveUnknown });

const entryOf = (w) => load('components/proplus/attachment-entry.tsx', {
  '@/components/domain/feature-icons': load('components/domain/feature-icons.ts'),
  '@/theme/tokens': REAL['@/theme/tokens'],
  'expo-router': { router: { push: (x) => w.pushes.push(x) } },
  '@/components/proplus/proplus-ui': { pp: {} },
  '@/components/themed-text': { ThemedText: host('text') },
  '@/components/ui/SectionCard': { SectionCard: host('card') },
  '@/components/ui/SettingRow': { SettingRow: ({ label, value, onPress }) => { w.row = { label, value, onPress }; return h('setting', null, `${label}:${value}`); } },
  '@/hooks/use-proplus': { useProPlusAccess: () => w.access },
  '@/i18n': { useT: () => t },
  '@/lib/proplus/attachments-screen-core': Screen,
  '@/lib/proplus/screen-flow-core': REAL['@/lib/proplus/screen-flow-core'],
  '@/lib/proplus/draft-notice-core': REAL['@/lib/proplus/draft-notice-core'],
  '@/stores/proplus-store': { useProPlusStore: (sel) => sel(storeOf(w)) },
});

async function open(kind, w) {
  const stubs = {
    ...REAL,
    'expo-router': { router: { push: (x) => w.pushes.push(x), navigate() {} }, useLocalSearchParams: () => w.params },
    'react-native': { Alert: { alert: (title, body, buttons) => w.alerts.push({ title, body, buttons }) }, ScrollView: host('scroll'), View: host('view'), Switch: () => null },
    '@/components/proplus/attachment-entry': entryOf(w),
    '@/components/domain/FeatureHead': { FeatureBand: ({ text }) => h('band', null, text), FeatureCard: ({ title, children }) => h('head-card', null, h('text', null, title), children), FeatureTile: () => null },
    '@/components/proplus/trip-links': { NoteEventLink: () => null, EventNotes: () => null },
    '@/components/proplus/assist-entry': { AssistEntry: () => null },
    '@/components/proplus/no-trip-guide': { NoTripGuide: () => null },
    '@/components/proplus/proplus-ui': { pp: {}, ProPlusError: ({ children }) => h('text', null, ...[children].flat()), AccessNotice: () => null, Notice: host('notice'), Chip: ({ label }) => h('chip', null, label), joinSubParts: (parts) => parts.filter(Boolean).join(' · ') },
    '@/components/themed-text': { ThemedText: host('text') },
    '@/components/ui/FormInput': { FormInput: ({ label = undefined, accessibilityLabel, value, onChangeText }) => { const name = label ?? accessibilityLabel; w.inputs.set(name, onChangeText); w.values.set(name, value); return h('field', null, value); } },
    '@/components/ui/GhostButton': { GhostButton: ({ title, onPress }) => { w.ghost.set(title, onPress); return h('button', null, title); } },
    '@/components/ui/KeyboardDoneBar': { KeyboardDoneBar: () => null },
    '@/components/ui/PrimaryButton': { PrimaryButton: ({ title }) => { w.save = title; return h('save', null, title); } },
    '@/components/ui/SecondaryButton': { SecondaryButton: ({ title }) => h('button', null, title) },
    '@/hooks/use-all-trip-names': { useAllTripNames: () => ({ status: 'ready', trips: [] }) },
    '@/hooks/use-apply-flow': { useApplyFlow: () => ({ busy: w.busy, deleting: false, errors: [], run() {}, clearErrors() {} }) },
    '@/hooks/use-event-calendar': { useEventCalendar: () => ({ addToDevice() {}, addToGoogle() {} }) },
    '@/hooks/use-open-map-link': { useOpenMapLink: () => () => {} },
    '@/hooks/use-opened-trip': { useOpenedTrip: () => REAL['@/lib/proplus/opened-trip-core'].OPENED_TRIP_IDLE },
    '@/hooks/use-proplus': { useContractLapsed: () => w.access === 'read_only', useNoContract: () => w.access !== 'full', useProPlusAccess: () => w.access, useProPlusData: () => storeOf(w) },
    '@/i18n': { useT: () => t },
    '@/lib/proplus/device-services': { deviceTimeZone: () => 'Asia/Tokyo' },
    '@/stores/trip-store': { useTripStore: (sel) => sel({ activeTrip: PARIS }) },
  };
  const component = load(SCREENS[kind].path, stubs).default;
  const app = await render(h(component));
  return { app, rerender: () => app.rerender(h(component)) };
}

for (const [kind, s] of Object.entries(SCREENS)) {
  test(`${kind} の編集：入口は自分の添付だけを数え、自分の旅行と持ち主で一覧を開く。直しかけは、添付が増えて戻っても残る`, async () => {
    const w = newWorld({ params: { id: s.id }, data: { ...DATA, attachments: noise(kind, s.id) } });
    const o = await open(kind, w);
    assert.deepEqual([w.row.label, w.row.value], [ENTRY, count(0)]);
    await o.app.act(() => w.inputs.get(s.titleLabel)('直しかけの題'));
    await o.app.act(() => { w.row.onPress(); w.row.onPress(); });
    assert.deepEqual(w.pushes, [{ pathname: '/proplus/attachments', params: { tripId: s.trip, owner: `${kind}:${s.id}` } }], '連打で 2 枚重ねない');
    // 添付の画面で 1 件足して戻る
    w.data = { ...w.data, attachments: [...w.data.attachments, att(kind, s.id)] };
    await o.rerender();
    assert.equal(w.row.value, count(1));
    assert.equal(w.values.get(s.titleLabel), '直しかけの題');
    // 保存ボタンのすぐ下
    const lines = o.app.text().split('|');
    assert.equal(lines[lines.indexOf(w.save) + 1], `${ENTRY}:${count(1)}`, lines.join('|'));
    await o.app.unmount();
  });

  test(`${kind} の編集：保存・削除の途中は押せない。見るだけの人は 1 件以上の時だけ`, async () => {
    const busy = newWorld({ params: { id: s.id }, busy: true });
    const a = await open(kind, busy);
    assert.equal(busy.row.onPress, undefined);
    await a.app.unmount();
    for (const [attachments, shown] of [[noise(kind, s.id), false], [[att(kind, s.id)], true]]) {
      const w = newWorld({ params: { id: s.id }, access: 'read_only', data: { ...DATA, attachments } });
      const b = await open(kind, w);
      assert.equal(w.row !== null, shown);
      await b.app.unmount();
    }
  });

  test(`${kind} の追加：保存した後に付けられる、の 1 文だけ（入口は出さない）`, async () => {
    const w = newWorld({ params: kind === 'listItem' ? { kind: 'packing' } : {} });
    const o = await open(kind, w);
    assert.ok(o.app.text().includes(SAVE_FIRST), o.app.text());
    assert.equal(w.row, null);
    await o.app.unmount();
  });
}

test('日常の買い物：追加にも編集にも出さない', async () => {
  for (const params of [{ kind: 'shopping', scope: 'daily' }, { id: 'd1' }]) {
    const w = newWorld({ params, data: { ...DATA, attachments: [att('listItem', 'd1')] } });
    const o = await open('listItem', w);
    assert.equal(o.app.text().includes(SAVE_FIRST), false);
    assert.equal(w.row, null);
    await o.app.unmount();
  }
});

test('ほかの旅行の物を開いた時は、その物の旅行で一覧を開く（使用中の旅行ではない）', async () => {
  for (const [kind, id] of [['note', 'n9'], ['listItem', 'i9']]) {
    const w = newWorld({ params: { id } });
    const o = await open(kind, w);
    await o.app.act(() => w.row.onPress());
    assert.deepEqual(w.pushes[0].params, { tripId: '9', owner: `${kind}:${id}` });
    await o.app.unmount();
  }
});

test('入口の出し分け（全組）：hidden・upsell は出さない。書けない時は 1 件以上だけ。消えた持ち主は出さない', () => {
  const base = { loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, ownerType: 'event', daily: false };
  for (const access of ['hidden', 'upsell', 'read_only', 'full']) {
    for (const [attachments, n] of [[[], 0], [[att('event', 'e1')], 1]]) {
      const state = { ...DATA, attachments };
      const edit = Screen.attachmentEntryView({ ...base, access, state, ownerId: 'e1' });
      const shown = access === 'full' || (access === 'read_only' && n > 0);
      assert.deepEqual(edit, shown ? { kind: 'entry', count: n, params: { tripId: '7', owner: 'event:e1' } } : { kind: 'none' }, `${access}/${n}`);
      assert.equal(Screen.attachmentEntryView({ ...base, access, state, ownerId: null }).kind, access === 'full' ? 'saveFirst' : 'none');
      assert.equal(Screen.attachmentEntryView({ ...base, access, state, ownerId: 'gone' }).kind, 'none');
    }
  }
});

test('予定の削除の確認：数えるのはその予定の添付だけ（結び付いたメモの添付は数えない）。0 件は今の文', async () => {
  for (const [own, body] of [
    [[], t('proplus.event.delete.body')],
    [[att('event', 'e1')], t('proplus.event.delete.bodyAttachments', { count: 1 })],
    [[att('event', 'e1'), att('event', 'e1')], t('proplus.event.delete.bodyAttachments', { count: 2 })],
  ]) {
    const w = newWorld({ params: { id: 'e1' }, data: { ...DATA, attachments: [...noise('event', 'e1'), att('note', 'n1'), ...own] } });
    const o = await open('event', w);
    await o.app.act(() => w.ghost.get(t('proplus.event.delete.button'))());
    assert.equal(w.alerts[0].body, body);
    await o.app.unmount();
  }
});

test('リストの行：0 件は今と 1 文字も違わない。印は場所の後・メモの冒頭の前。編集の画面の行には足さない', () => {
  const rows = [item('i1', 7, { placeId: 'p', memo: 'メモの冒頭', checked: true, quantity: 2 }), item('i2', 7)];
  const state = { listItems: rows, places: [{ id: 'p', name: '店', tripId: 7, ...meta }], attachments: [] };
  const view = (attachments) => Lists.buildListsView({ state: { ...state, attachments }, list: 'packing', tripId: 7, actions: Lists.listActionsFor('packing', true) });
  const before = rows.map((r) => Lists.buildListRow(r, state.places));
  assert.deepEqual(view(noise('listItem', 'i1')).rows, before);
  const marked = view([...noise('listItem', 'i1'), att('listItem', 'i1'), att('listItem', 'i1')]).rows;
  const parts = marked[0].parts;
  assert.deepEqual(parts.at(-2), { key: 'proplus.attachments.row.count', params: { count: 2 } });
  assert.deepEqual(parts.filter((p) => p.key !== 'proplus.attachments.row.count'), before[0].parts);
  assert.deepEqual(marked[1], before[1]);
  assert.deepEqual(Lists.openListRow('i1', rows, state.places), before[0]);
});

test('メモの一覧の行：0 件は今のまま。件数は予定の後・冒頭の前（描く）', async () => {
  const subs = async (attachments) => {
    const out = [];
    const data = { ...DATA, notes: [note('n1', 7, { eventId: 'e1', pinned: true })], attachments };
    const component = load('app/proplus/notes.tsx', {
      '@/components/domain/FeatureHead': { FeatureBand: ({ text }) => h('band', null, text), FeatureCard: ({ title, children }) => h('head-card', null, h('text', null, title), children), FeatureTile: () => null },
      ...REAL,
      'expo-router': { router: { push() {} }, useLocalSearchParams: () => ({}) },
      'react-native': { ScrollView: host('scroll'), View: host('view') },
      '@/components/proplus/no-trip-guide': { NoTripGuide: () => null },
      '@/components/proplus/proplus-ui': { pp: {}, ProPlusError: ({ children }) => h('text', null, ...[children].flat()), AccessNotice: () => null, Notice: host('notice'), Chip: () => null, Row: ({ sub }) => { out.push(sub); return null; }, joinSubParts: (parts) => parts.filter(Boolean).join(' · ') },
      '@/components/themed-text': { ThemedText: host('text') },
      '@/components/ui/EmptyState': { EmptyState: () => null },
      '@/components/ui/PrimaryButton': { PrimaryButton: () => null },
      '@/components/ui/SectionCard': { SectionCard: host('card') },
      '@/hooks/use-apply-flow': { useApplyFlow: () => ({ busy: false, errors: [], run() {} }) },
      '@/hooks/use-opened-trip': { useOpenedTrip: () => REAL['@/lib/proplus/opened-trip-core'].OPENED_TRIP_IDLE },
      '@/hooks/use-proplus': { useContractLapsed: () => false, useNoContract: () => false, useProPlusAccess: () => 'full', useProPlusData: () => ({ data, loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false }) },
      '@/i18n': { useT: () => t },
      '@/stores/trip-store': { useTripStore: (sel) => sel({ activeTrip: PARIS }) },
    }).default;
    const app = await render(h(component));
    await app.unmount();
    return out.at(-1);
  };
  const plain = [t('proplus.notes.row.pinned'), t('proplus.notes.row.event', { title: '予定e1' }), '本文'];
  assert.equal(await subs(noise('note', 'n1')), plain.join(' · '));
  assert.equal(await subs([...noise('note', 'n1'), att('note', 'n1')]), [plain[0], plain[1], t('proplus.attachments.row.count', { count: 1 }), plain[2]].join(' · '));
});

test('写す画面の文：写せる持ち物のどれかに添付がある時だけ', () => {
  const state = { listItems: [item('i1', 1), item('i2', 2), item('s2', 2, { listKind: 'shopping' }), item('g', 2, { deletedAt: meta.createdAt })], attachments: [] };
  const has = (attachments, sources = [{ tripId: 2 }]) => Owner.copySourcesHaveAttachments({ state: { ...state, attachments }, sources });
  assert.equal(has([att('listItem', 'i2')]), true);
  for (const a of [att('listItem', 'i1'), att('listItem', 's2'), att('listItem', 'g'), att('note', 'i2'), att('trip'), att('listItem', 'i2', { deletedAt: meta.createdAt })]) assert.equal(has([a]), false, JSON.stringify(a.owner));
  assert.equal(has([att('listItem', 'i2')], []), false);
});

test('写す画面：写せる持ち物に添付があれば文を出し、無ければ出さない（描く）', async () => {
  const NOTE = t('proplus.lists.copy.noAttachments');
  for (const [attachments, shown] of [[[att('listItem', 'i9')], true], [[att('listItem', 'i1'), att('trip')], false]]) {
    const data = { ...DATA, attachments };
    const component = load('app/proplus/lists-copy.tsx', {
      '@/components/domain/FeatureHead': { FeatureBand: ({ text }) => h('band', null, text), FeatureCard: ({ title, children }) => h('head-card', null, h('text', null, title), children), FeatureTile: () => null },
      ...REAL,
      'expo-router': { useLocalSearchParams: () => ({}) },
      'react-native': { Alert: { alert() {} }, ScrollView: host('scroll'), View: host('view') },
      '@/components/proplus/no-trip-guide': { NoTripGuide: () => null },
      '@/components/proplus/proplus-ui': { pp: {}, ProPlusError: ({ children }) => h('text', null, ...[children].flat()), AccessNotice: () => null, Notice: host('notice'), Row: ({ title }) => h('row', null, title) },
      '@/components/themed-text': { ThemedText: host('text') },
      '@/components/ui/SectionCard': { SectionCard: host('card') },
      '@/hooks/use-all-trip-names': { useAllTripNames: () => ({ status: 'ready', trips: [{ id: 9, name: 'ローマ' }] }) },
      '@/hooks/use-apply-flow': { useApplyFlow: () => ({ busy: false, errors: [], run() {} }) },
      '@/hooks/use-opened-trip': { useOpenedTrip: () => REAL['@/lib/proplus/opened-trip-core'].OPENED_TRIP_IDLE },
      '@/hooks/use-proplus': { useContractLapsed: () => false, useNoContract: () => false, useProPlusAccess: () => 'full', useProPlusData: () => ({ data, loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false }) },
      '@/i18n': { useT: () => t },
      '@/stores/trip-store': { useTripStore: (sel) => sel({ activeTrip: PARIS }) },
    }).default;
    const app = await render(h(component));
    assert.ok(app.text().includes('ローマ'), app.text());
    assert.equal(app.text().includes(NOTE), shown, app.text());
    await app.unmount();
  }
});

test('追加の画面の戻り先：持ち主が無ければ今まで通り・在ればその持ち主・正しくなければ旅行へ落とさない', () => {
  const route = { kind: 'id', id: 7 };
  const none = { kind: 'none' };
  assert.deepEqual(Owner.ownerFallbackParams(route, none), { tripId: '7' });
  assert.equal(Owner.ownerFallbackParams({ kind: 'none' }, none), undefined);
  assert.deepEqual(Owner.ownerFallbackParams(route, Owner.parseRouteOwner('note:n1')), { tripId: '7', owner: 'note:n1' });
  assert.deepEqual(Owner.ownerFallbackParams(route, Owner.parseRouteOwner(['x'])), { tripId: '7', owner: '' });
  assert.equal(Owner.parseRouteOwner('').kind, 'invalid');
});
