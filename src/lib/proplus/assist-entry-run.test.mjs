/**
 * PP-09 単位 D：各画面の「AI で提案」。部品（`components/proplus/assist-entry.tsx`）と 4 つの画面は本物のソースで描き、
 * 「どの旅行・どの用途・どのメモで相談の画面を開くか」「いつ出さないか」を見る。相談の画面の側は `assist-screen-run.test.mjs`。
 */
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

import { h, host, load, render } from '../../../tools/test-helpers/mini-render.mjs';
import { findAll, mountScreen, readSource } from './schedule-screen-harness.mjs';

globalThis.__DEV__ = false;
register('./ts-resolve-hook.mjs', import.meta.url);

const REAL = {};
for (const spec of [
  '@/lib/proplus/ask-route-core', '@/lib/proplus/lists-ops-core', '@/lib/proplus/lists-screen-core', '@/lib/proplus/notes-ops-core', '@/lib/proplus/notes-screen-core',
  '@/lib/proplus/opened-trip-core', '@/lib/proplus/screen-flow-core', '@/i18n/weekday-keys', '@/config/categories', '@/lib/proplus/places-core', '@/theme/tokens',
]) {
  REAL[spec] = await import(new URL(`../../${spec.slice(2)}.ts`, import.meta.url));
}
const { EMPTY_PROPLUS_STATE_V2 } = await import('./proplus-v2-core.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator } = await import('../../i18n/i18n-core.ts');
const t = createTranslator(DICTIONARIES, 'ja');

const BUTTON = t('proplus.assist.entry.button');
const SAVE_FIRST = t('proplus.assist.entry.saveFirst');
// 「保存すると AI で提案を使えます」もボタンの語を含むので、その 1 行を除いて見る
const hasButton = (s) => s.app.text().replaceAll(SAVE_FIRST, '').includes(BUTTON);
const meta = { createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z', deletedAt: null };
const note = (id, tripId, body) => ({ id, tripId, eventId: null, title: `題${id}`, body, pinned: false, sortKey: 1, ...meta });
const OPENED = { id: 9, name: 'ローマの旅', ended: true, started_at: null, ended_at: null };

/** 本物の部品。`gateOpen` は公開の門・`world` は権利と読み込み */
function entry(world) {
  const gate = { ...load('config/assist-gate.ts', { './feature-flags': { SHOW_AI_ASSISTANT: false, DEV_PRO_PLUS_PREVIEW: true, PRO_PLUS_QA: false }, '@/lib/proplus/ask-route-core': REAL['@/lib/proplus/ask-route-core'] }) };
  const closed = load('config/assist-gate.ts', { './feature-flags': { SHOW_AI_ASSISTANT: false, DEV_PRO_PLUS_PREVIEW: false, PRO_PLUS_QA: false }, '@/lib/proplus/ask-route-core': REAL['@/lib/proplus/ask-route-core'] });
  return load('components/proplus/assist-entry.tsx', {
    'expo-router': { router: { push: (x) => world.pushes.push(x) } },
    '@/components/proplus/proplus-ui': { pp: {} },
    '@/components/themed-text': { ThemedText: host('text') },
    '@/components/ui/GhostButton': { GhostButton: ({ title, onPress }) => { world.press.set(title, onPress); return h('button', null, title); } },
    '@/config/assist-gate': world.gateOpen ? gate : closed,
    '@/hooks/use-proplus': { useProPlusAccess: () => world.access, useProPlusData: () => ({ loadStatus: world.loadStatus, deleteIncomplete: world.deleteIncomplete }) },
    '@/i18n': { useT: () => t },
    '@/lib/proplus/screen-flow-core': REAL['@/lib/proplus/screen-flow-core'],
  });
}

const newWorld = (o = {}) => ({
  pushes: [], press: new Map(), gateOpen: true, access: 'full', loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, busy: false,
  data: { ...EMPTY_PROPLUS_STATE_V2 }, params: {}, activeTrip: { id: 7, name: 'パリの旅' }, stubEntry: false, ...o,
});

function common(world) {
  return {
    ...REAL,
    'expo-router': { router: { push: (x) => world.pushes.push(x), navigate() {} }, useLocalSearchParams: () => world.params },
    '@/components/proplus/assist-entry': world.stubEntry ? { AssistEntry: () => null } : entry(world),
    '@/components/proplus/no-trip-guide': { NoTripGuide: () => null },
    '@/components/proplus/proplus-ui': {
      pp: {}, AccessNotice: () => null, Notice: host('notice'), Chip: ({ label }) => h('chip', null, label), Row: ({ title }) => h('row', null, title),
      joinSubParts: (parts) => parts.filter(Boolean).join(' · '),
    },
    '@/components/themed-text': { ThemedText: host('text') },
    '@/components/ui/EmptyState': { EmptyState: ({ title }) => h('empty', null, title) },
    '@/components/ui/FormInput': { FormInput: ({ label, value, onChangeText }) => { world.inputs.set(label, onChangeText); return h('field', null, value); } },
    '@/components/ui/GhostButton': { GhostButton: ({ title }) => h('button', null, title) },
    '@/components/ui/KeyboardDoneBar': { KeyboardDoneBar: () => null },
    '@/components/ui/PrimaryButton': { PrimaryButton: ({ title }) => h('button', null, title) },
    '@/components/ui/SecondaryButton': { SecondaryButton: ({ title }) => h('button', null, title) },
    '@/components/ui/SectionCard': { SectionCard: host('card') },
    '@/hooks/use-all-trip-names': { useAllTripNames: () => ({ status: 'ready', trips: [] }) },
    '@/hooks/use-apply-flow': { useApplyFlow: () => ({ busy: world.busy, deleting: false, errors: [], run() {}, clearErrors() {} }) },
    '@/hooks/use-opened-trip': { useOpenedTrip: (route) => (route.kind === 'id' && route.id !== 7 ? { status: 'ready', trip: route.id === 9 ? OPENED : null } : REAL['@/lib/proplus/opened-trip-core'].OPENED_TRIP_IDLE) },
    '@/hooks/use-proplus': {
      useProPlusAccess: () => world.access,
      useProPlusData: () => ({ data: world.data, loadStatus: world.loadStatus, deleteIncomplete: world.deleteIncomplete, saveUnknown: world.saveUnknown }),
    },
    '@/i18n': { useT: () => t, useAppLanguage: () => 'ja' },
    '@/stores/record-name-handoff': { putRecordName() {} },
    '@/stores/trip-store': { useTripStore: (sel) => sel({ activeTrip: world.activeTrip }) },
    '@/theme/tokens': { spacing: {} },
  };
}

async function open(path, rn, world) {
  world.inputs = new Map();
  const screen = load(path, { ...common(world), 'react-native': rn }).default;
  const app = await render(h(screen));
  return { app, rerender: () => app.rerender(h(screen)), press: async () => app.act(() => world.press.get(BUTTON)()) };
}
const RN = { Alert: { alert() {} }, ScrollView: host('scroll'), View: host('view'), Switch: () => null };
const lists = (world) => open('app/proplus/lists.tsx', RN, world);
const noteEdit = (world) => open('app/proplus/notes-edit.tsx', RN, world);

test('持ち物のリスト：その旅行の持ち物の提案を開く。経路で別の旅行を開いていれば、その旅行', async () => {
  for (const [params, tripId] of [[{}, '7'], [{ tripId: '7' }, '7'], [{ tripId: '9' }, '9']]) {
    const world = newWorld({ params });
    const s = await lists(world);
    assert.ok(hasButton(s), tripId);
    await s.press();
    assert.deepEqual(world.pushes, [{ pathname: '/proplus/assist', params: { tripId, use: 'packing_missing' } }]);
    // 連打で 2 枚重ねない
    await s.press();
    assert.equal(world.pushes.length, 1);
    await s.app.unmount();
  }
});

test('持ち物のリスト：買い物・日常・旅行なし・見つからない旅行・権利なし・読み込み中・門が閉じている時は出さない', async () => {
  for (const [name, o] of [
    ['買い物', { params: { kind: 'shopping' } }], ['日常の買い物', { params: { kind: 'shopping', scope: 'daily' } }], ['旅行なし', { activeTrip: null }],
    ['形が違う', { params: { tripId: 'x' } }], ['消えた旅行', { params: { tripId: '8' } }], ['閲覧のみ', { access: 'read_only' }], ['案内だけ', { access: 'upsell' }],
    ['読み込み中', { loadStatus: { status: 'loading' } }], ['削除の途中', { deleteIncomplete: true }], ['門が閉じている', { gateOpen: false }],
  ]) {
    const s = await lists(newWorld(o));
    assert.equal(hasButton(s), false, name);
    await s.app.unmount();
  }
});

const NOTES = [note('n1', 7, 'パン屋へ行く'), note('n2', 9, '切符を買う'), note('n3', 7, '  ')];
const noteWorld = (o = {}) => newWorld({ data: { ...EMPTY_PROPLUS_STATE_V2, notes: NOTES }, params: { id: 'n1' }, ...o });

test('メモの編集：保存済みのメモの旅行と id で開く（ほかの旅行のメモは、そのメモの旅行）', async () => {
  for (const [id, tripId] of [['n1', '7'], ['n2', '9']]) {
    const world = noteWorld({ params: { id } });
    const s = await noteEdit(world);
    await s.press();
    assert.deepEqual(world.pushes, [{ pathname: '/proplus/assist', params: { tripId, use: 'note_tidy', noteId: id } }]);
    await s.app.unmount();
  }
});

test('メモの編集：直しかけの間はボタンを出さず、保存すると使えると言う。元へ戻せばボタン', async () => {
  const world = noteWorld();
  const s = await noteEdit(world);
  const body = t('proplus.notes.field.body');
  assert.equal(s.app.text().includes(SAVE_FIRST), false);
  await s.app.act(() => world.inputs.get(body)('直した本文'));
  assert.ok(s.app.text().includes(SAVE_FIRST));
  assert.equal(hasButton(s), false);
  // 字数を超えて保存できない直しかけも、直しかけ
  await s.app.act(() => world.inputs.get(body)('あ'.repeat(100000)));
  assert.ok(s.app.text().includes(SAVE_FIRST));
  assert.equal(hasButton(s), false);
  await s.app.act(() => world.inputs.get(body)('パン屋へ行く'));
  assert.ok(hasButton(s));
  // 別の画面で保存済みの値が変わったら、開いた時の値でなく今の値と比べる
  world.data = { ...world.data, notes: [note('n1', 7, 'ほかで直した'), ...NOTES.slice(1)] };
  await s.rerender();
  assert.ok(s.app.text().includes(SAVE_FIRST));
  assert.equal(hasButton(s), false);
});

test('メモの編集：新規・本文が空・保存の途中・結果が不明・閲覧のみ・門が閉じている時は、ボタンも 1 行も出さない', async () => {
  for (const [name, o] of [
    ['新規', { params: {} }], ['本文が空', { params: { id: 'n3' } }], ['保存の途中', { busy: true }], ['結果が不明', { saveUnknown: true }],
    ['閲覧のみ', { access: 'read_only' }], ['門が閉じている', { gateOpen: false }],
  ]) {
    const s = await noteEdit(noteWorld(o));
    assert.equal(hasButton(s), false, name);
    assert.equal(s.app.text().includes(SAVE_FIRST), false, name);
    await s.app.unmount();
  }
});

test('公開の門が閉じている時、持ち物とメモの画面の描かれる物は、部品が無いのと同じ', async () => {
  for (const [open_, o] of [[lists, {}], [noteEdit, { data: { ...EMPTY_PROPLUS_STATE_V2, notes: NOTES }, params: { id: 'n1' } }]]) {
    const closed = await open_(newWorld({ ...o, gateOpen: false }));
    const without = await open_(newWorld({ ...o, stubEntry: true }));
    assert.equal(closed.app.text(), without.app.text());
  }
});

// ─── 予定・買い物マップ ────────────────────────────────────────────────────

const src = (name) => readSource(new URL(`../../app/proplus/${name}.tsx`, import.meta.url));
const ACTIVE = { id: 7, name: '旅', started_at: null, ended_at: null };
const event = (id, tripId) => ({ id, tripId, kind: 'sightseeing', title: id, startsLocal: '2026-12-29T10:00', endsLocal: null, tz: 'Asia/Tokyo', endsTz: null, allDay: false, placeId: null, memo: '', ...meta });
const place = (id, tripId) => ({ id, tripId, name: id, lat: null, lng: null, memo: '', ...meta });
const base = (o) => ({ access: 'full', deviceTz: 'Asia/Tokyo', nowMs: Date.parse('2026-12-28T00:00:00Z'), activeTrip: ACTIVE, params: {}, openedRows: { 9: OPENED }, data: { places: [], events: [], links: [] }, ...o });
const entries = (tree) => findAll(tree, 'AssistEntry').map((x) => x.props);
const ENTRY = { '@/components/proplus/assist-entry': { AssistEntry: 'AssistEntry' } };

test('予定：開いている旅行に予定が在る時だけ、その旅行の予定の見直し', () => {
  const shown = (o) => entries(mountScreen(src('schedule'), base({ ...o, requireOverrides: ENTRY })).render());
  const data = { places: [], events: [event('a', 7), event('b', 9)], links: [] };
  assert.deepEqual(shown({ data }), [{ consultTripId: 7, use: 'schedule_improve' }]);
  assert.deepEqual(shown({ data, params: { tripId: '9' } }), [{ consultTripId: 9, use: 'schedule_improve' }]);
  assert.deepEqual(shown({}), [], '予定が無い');
  assert.deepEqual(shown({ data, activeTrip: null }), []);
  assert.deepEqual(shown({ data, params: { tripId: '8' }, openedRows: { 8: 'failed' } }), []);
  assert.deepEqual(shown({ data, params: { tripId: '9' }, openedRows: { 9: 'loading' } }), []);
});

test('買い物マップ：「この旅行」の表示で、この旅行の場所が在る時だけ。「すべての旅行」では出さない', () => {
  const overrides = {
    ...ENTRY,
    'react-native': { Alert: { alert() {} }, Pressable: 'Pressable', ScrollView: 'ScrollView', StyleSheet: { create: (x) => x }, View: 'View' },
    '@/components/proplus/map-canvas': { MapCanvas: 'MapCanvas' },
    '@/components/ui/GhostButton': { GhostButton: 'GhostButton' },
    '@/config/categories': REAL['@/config/categories'],
    '@/hooks/use-trip-records': { useTripRecords: () => [] },
    '@/lib/proplus/device-services': { getCurrentLocation: async () => ({ status: 'denied' }), openExternalUrl: async () => true },
    '@/lib/proplus/places-core': REAL['@/lib/proplus/places-core'],
    '@/theme/tokens': REAL['@/theme/tokens'],
    '@/utils/format': { formatDisplayNumberText: (x) => x, formatHomeAmount: () => '' },
  };
  const mount = (o) => mountScreen(src('map'), base({ ...o, requireOverrides: overrides }));
  const data = { places: [place('p', 7), place('q', 9)], events: [], links: [] };
  const m = mount({ data });
  const tree = m.render();
  assert.deepEqual(entries(tree), [{ consultTripId: 7, use: 'place_link' }]);
  findAll(tree, 'Chip').find((c) => c.props.label === t('proplus.map.filter.allTrips')).props.onPress();
  assert.deepEqual(entries(m.render()), [], 'すべての旅行');
  assert.deepEqual(entries(mount({ data, params: { tripId: '9' } }).render()), [{ consultTripId: 9, use: 'place_link' }]);
  assert.deepEqual(entries(mount({ data: { ...data, places: [place('q', 9)] } }).render()), [], 'この旅行の場所が無い');
  assert.deepEqual(entries(mount({ data, activeTrip: null }).render()), []);
});
