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
  '@/lib/proplus/ask-route-core', '@/lib/proplus/attachment-owner-core', '@/lib/proplus/lists-ops-core', '@/lib/proplus/lists-screen-core', '@/lib/proplus/notes-ops-core', '@/lib/proplus/notes-screen-core',
  '@/lib/proplus/opened-trip-core', '@/lib/proplus/screen-flow-core', '@/lib/proplus/draft-notice-core', '@/i18n/weekday-keys', '@/config/categories', '@/lib/proplus/places-core', '@/theme/tokens', '@/lib/proplus/schedule-nav-core', '@/lib/proplus/assist-screen-core',
]) {
  REAL[spec] = await import(new URL(`../../${spec.slice(2)}.ts`, import.meta.url));
}
const PROPLUS_CORES = {};
for (const name of ['proplus-access-core', 'proplus-boot-core', 'proplus-permissions-core', 'proplus-purchase-core', 'proplus-store-core']) {
  PROPLUS_CORES[`@/lib/proplus/${name}`] = await import(`./${name}.ts`);
}
const { EMPTY_PROPLUS_STATE_V2 } = await import('./proplus-v2-core.ts');
const { clock } = await import('./proplus-v2-fixtures.mjs');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator } = await import('../../i18n/i18n-core.ts');
const t = createTranslator(DICTIONARIES, 'ja');

const BUTTON = t('proplus.assist.entry.button');
const SAVE_FIRST = t('proplus.assist.entry.saveFirst');
// 「保存すると AI で提案を使えます」もボタンの語を含むので、その 1 行を除いて見る
const hasButton = (s) => s.app.text().replaceAll(SAVE_FIRST, '').includes(BUTTON);
const meta = { createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z', deletedAt: null };
const note = (id, tripId, body) => ({ id, tripId, eventId: null, title: `題${id}`, body, pinned: false, sortKey: 1, ...meta });
const OPENED = { id: 9, name: 'ローマの旅', ended: true, started_at: '2026-10-01T00:00:00.000Z', ended_at: '2026-10-05T00:00:00.000Z' };
const PARIS = { id: 7, name: 'パリの旅', started_at: '2026-12-20T00:00:00.000Z', ended_at: null };

const storeOf = (world) => ({
  data: world.data, loadStatus: world.loadStatus, deleteIncomplete: world.deleteIncomplete, saveUnknown: world.saveUnknown,
  status: world.loadStatus.status === 'ok' ? 'ready' : world.loadStatus.status, blockedReason: world.loadStatus.reason ?? null,
  // 読み直せば、保存の結果が分かる（本物の `load` と同じ）
  load: async () => { world.loads += 1; world.saveUnknown = false; },
});
/** 本物の `useProPlusData`（開いた時に読み直す分を数える）。store だけ偽物 */
const realData = (world) => load('hooks/use-proplus.ts', {
  'expo-router': {},
  'react-native': { Alert: { alert() {} } },
  '@/config/ai-gateway': { AI_CONVERSATION_READY: false },
  '@/config/ai-gateway-resolved': { RESOLVED_AI_GATEWAY_URL: null },
  '@/config/feature-flags': { DEV_PRO_PLUS_PREVIEW: true, PRO_PLUS_QA: false, SHOW_PRO_PLUS: true },
  '@/config/limits': { FREE_LIMITS: {} },
  '@/i18n': { useT: () => t },
  '@/hooks/use-purchases': { useHasTier: () => true },
  '@/lib/dev-plan-override': { useDevPlanOverride: () => null },
  ...PROPLUS_CORES,
  '@/stores/proplus-store': { useProPlusStore: Object.assign((sel) => (sel ? sel(storeOf(world)) : storeOf(world))) },
  '@/lib/rights-settled-core': { rightsSettled: () => true },
  '@/stores/purchases-store': { usePurchasesStore: () => true },
}).useProPlusData;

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
    '@/hooks/use-proplus': { useNoContract: () => world.access !== 'full', useProPlusAccess: () => world.access, useProPlusData: () => realData(world)() },
    '@/stores/proplus-store': { useProPlusStore: (sel) => sel(storeOf(world)) },
    '@/i18n': { useT: () => t },
    '@/lib/proplus/assist-screen-core': REAL['@/lib/proplus/assist-screen-core'],
    '@/lib/proplus/screen-flow-core': REAL['@/lib/proplus/screen-flow-core'],
    '@/lib/proplus/draft-notice-core': REAL['@/lib/proplus/draft-notice-core'],
  });
}

const newWorld = (o = {}) => ({
  pushes: [], press: new Map(), gateOpen: true, access: 'full', loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, busy: false, loads: 0, chips: new Map(), realHooks: false,
  data: { ...EMPTY_PROPLUS_STATE_V2 }, params: {}, activeTrip: PARIS, stubEntry: false, ...o,
});

function common(world) {
  return {
    ...REAL,
    'expo-router': { router: { push: (x) => world.pushes.push(x), navigate() {} }, useLocalSearchParams: () => world.params },
    '@/components/proplus/assist-entry': world.stubEntry ? { AssistEntry: () => null } : entry(world),
    '@/components/proplus/attachment-entry': { AttachmentEntry: () => null },
      '@/components/domain/FeatureHead': { FeatureBand: ({ text }) => h('band', null, text), FeatureCard: ({ title, children }) => h('head-card', null, h('text', null, title), children), FeatureTile: () => null },
    '@/components/proplus/trip-links': { NoteEventLink: () => null, EventNotes: () => null },
    '@/components/proplus/no-trip-guide': { NoTripGuide: () => null },
    '@/components/proplus/proplus-ui': {
      pp: {}, ProPlusError: ({ children }) => h('text', null, ...[children].flat()), ProPlusAnnounce: () => null, AccessNotice: () => null, Notice: host('notice'), Chip: ({ label, onPress }) => { world.chips.set(label, onPress); return h('chip', null, label); }, Row: ({ title }) => h('row', null, title),
      joinSubParts: (parts) => parts.filter(Boolean).join(' · '),
    },
    '@/components/themed-text': { ThemedText: host('text') },
    '@/components/ui/EmptyState': { EmptyState: ({ title }) => h('empty', null, title) },
    '@/components/ui/FormInput': { FormInput: ({ label, accessibilityLabel, value, onChangeText }) => { world.inputs.set(label ?? accessibilityLabel, onChangeText); return h('field', null, value); } },
    '@/components/ui/GhostButton': { GhostButton: ({ title }) => h('button', null, title) },
    '@/components/ui/KeyboardDoneBar': { KeyboardDoneBar: () => null },
    '@/components/ui/PrimaryButton': { PrimaryButton: ({ title, onPress, disabled }) => { world.buttons.set(title, disabled ? null : onPress); return h('button', null, title); } },
    '@/components/ui/SecondaryButton': { SecondaryButton: ({ title }) => h('button', null, title) },
    '@/components/ui/SectionCard': { SectionCard: host('card') },
    '@/hooks/use-all-trip-names': { useAllTripNames: () => ({ status: 'ready', trips: [] }) },
    '@/hooks/use-apply-flow': { useApplyFlow: () => ({ busy: world.busy, deleting: false, errors: [], run(op) { const r = op(world.data, { ...clock(), t }); if (r.ok) world.data = r.state; }, clearErrors() {} }) },
    '@/hooks/use-opened-trip': { useOpenedTrip: (route) => (route.kind === 'id' && route.id !== 7 ? { status: 'ready', trip: route.id === 9 ? OPENED : null } : REAL['@/lib/proplus/opened-trip-core'].OPENED_TRIP_IDLE) },
    '@/hooks/use-proplus': {
      useProPlusAccess: () => world.access,
      useNoContract: () => world.access !== 'full',
      // 画面の側は読み直しを数えない（数えるのは部品の分）
      useProPlusData: world.realHooks ? realData(world)
        : () => ({ data: world.data, loadStatus: world.loadStatus, deleteIncomplete: world.deleteIncomplete, saveUnknown: world.saveUnknown }),
    },
    '@/i18n': { useT: () => t, useAppLanguage: () => 'ja' },
    '@/stores/record-name-handoff': { putRecordName() {} },
    '@/components/navigation/open-tab': { openTab() {} },
    '@/stores/trip-store': { useTripStore: (sel) => sel({ activeTrip: world.activeTrip }) },
    '@/theme/tokens': { spacing: {}, featureColor: REAL['@/theme/tokens'].featureColor, color: REAL['@/theme/tokens'].color },
  };
}

async function open(path, rn, world) {
  world.inputs = new Map();
  world.buttons = new Map();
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

test('持ち物のリスト：旅行の日付も予定も無い旅行では出さない（開いた先が「送る内容がありません」になる）', async () => {
  const undated = { id: 7, name: '日付の無い旅', started_at: null, ended_at: null };
  const planned = { ...EMPTY_PROPLUS_STATE_V2, events: [event('a', 7)] };
  for (const [name, o, shown] of [
    ['材料なし', { activeTrip: undated }, false], ['別の旅行の予定だけ', { activeTrip: undated, data: { ...planned, events: [event('b', 9)] } }, false],
    ['予定あり', { activeTrip: undated, data: planned }, true], ['日付あり', {}, true],
    // 相談の画面は 1970〜2100 年の外の日付を読まない
    ['年が範囲の外', { activeTrip: { ...undated, started_at: '2206-12-20T00:00:00.000Z', ended_at: '2206-12-25T00:00:00.000Z' } }, false],
    ['年が範囲の外でも予定あり', { activeTrip: { ...undated, started_at: '2206-12-20T00:00:00.000Z' }, data: planned }, true],
    ['片方だけ範囲の内', { activeTrip: { ...undated, started_at: '1969-12-30T00:00:00.000Z', ended_at: '2026-12-25T00:00:00.000Z' } }, true],
  ]) {
    const s = await lists(newWorld(o));
    assert.equal(hasButton(s), shown, name);
    await s.app.unmount();
  }
});

test('予定・地図の部品：開いた先で送る物が在る時だけ出す', async () => {
  const at = (id, over = {}) => ({ ...event(id, 7), ...over });
  for (const [name, use, data, shown] of [
    ['予定が無い', 'schedule_improve', {}, false], ['予定がある', 'schedule_improve', { events: [at('a')] }, true],
    ['場所だけ', 'place_link', { places: [place('駅前', 7)] }, false], ['予定だけ', 'place_link', { events: [at('a')] }, false],
    ['場所の無い予定と場所', 'place_link', { events: [at('a')], places: [place('駅前', 7)] }, true],
    ['予定が全部結び付いている', 'place_link', { events: [at('a', { placeId: '駅前' })], places: [place('駅前', 7)] }, false],
    ['予定の名前に一致する場所がある', 'place_link', { events: [at('駅前で集合')], places: [place('駅前', 7)] }, true],
    // 旅行を決めていない場所は、予定に結べない（開いた先にも出ない）
    ['旅行を決めていない場所だけ', 'place_link', { events: [at('駅前で集合')], places: [place('駅前', null)] }, false],
    ['予定は旅行を決めていない場所の名前だけに一致', 'place_link', { events: [at('駅前で集合')], places: [place('駅前', null), place('美術館', 7)] }, false],
    ['一致する予定の外にも場所の無い予定がある', 'place_link', { events: [at('駅前で集合'), at('朝食')], places: [place('駅前', null), place('美術館', 7)] }, true],
  ]) {
    const world = newWorld({ data: { ...EMPTY_PROPLUS_STATE_V2, ...data } });
    const app = await render(h(entry(world).AssistEntry, { consultTripId: 7, use }));
    assert.equal(app.text().includes(BUTTON), shown, name);
    await app.unmount();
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
  // 直しかけは、開いた時の値でなく今の保存済みの値と比べる（同じになれば直しかけではない）
  await s.app.act(() => world.inputs.get(body)('ほかで直した'));
  world.data = { ...world.data, notes: [note('n1', 7, 'ほかで直した'), ...NOTES.slice(1)] };
  await s.rerender();
  assert.equal(s.app.text().includes(SAVE_FIRST), false);
  assert.ok(hasButton(s));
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

const SAVE = t('common.save');
const EVENT = { id: 'e1', tripId: 7, kind: 'sightseeing', title: '朝市', startsLocal: '2026-12-29T10:00', endsLocal: null, tz: 'Europe/Paris', endsTz: null, allDay: false, placeId: null, memo: '', ...meta };
const linkedWorld = () => noteWorld({ data: { ...EMPTY_PROPLUS_STATE_V2, events: [EVENT], notes: [{ ...NOTES[0], eventId: 'e1' }] } });
const later = (world, patch) => { world.data = { ...world.data, notes: world.data.notes.map((n) => (n.id === 'n1' ? { ...n, ...patch, updatedAt: '2026-12-01T00:00:00.000Z' } : n)) }; };

test('メモの編集：何も直していない間にほかで直されたら読み直す（後から足した本文が、題だけの保存で消えない）', async () => {
  const world = noteWorld();
  const s = await noteEdit(world);
  later(world, { body: 'パン屋へ行く\n後から足した行' });
  await s.rerender();
  assert.ok(s.app.text().includes('後から足した行'), s.app.text());
  assert.equal(s.app.text().includes(SAVE_FIRST), false);
  assert.ok(hasButton(s));
  // 開いた時の値もそろうので、直していない間は保存が押せない
  assert.equal(world.buttons.get(SAVE), null);
  await s.app.act(() => world.inputs.get(t('proplus.notes.field.title'))('題を直した'));
  await s.app.act(() => world.buttons.get(SAVE)());
  const saved = world.data.notes.find((n) => n.id === 'n1');
  assert.deepEqual([saved.title, saved.body], ['題を直した', 'パン屋へ行く\n後から足した行']);
});

test('メモの編集：結んだ予定が消えた時も行き止まりにしない', async () => {
  const world = linkedWorld();
  const s = await noteEdit(world);
  world.data = { ...world.data, events: [], notes: [{ ...world.data.notes[0], eventId: null }] };
  await s.rerender();
  assert.equal(s.app.text().includes(SAVE_FIRST), false, s.app.text());
  assert.ok(hasButton(s));
});

test('メモの編集：直しかけの文字は、ほかで直されても消さない（保存は押せる）', async () => {
  const world = noteWorld();
  const s = await noteEdit(world);
  await s.app.act(() => world.inputs.get(t('proplus.notes.field.body'))('直しかけの本文'));
  later(world, { body: 'ほかで直した' });
  await s.rerender();
  assert.ok(s.app.text().includes('直しかけの本文'));
  assert.ok(s.app.text().includes(SAVE_FIRST));
  assert.ok(world.buttons.get(SAVE), '保存が押せる');
});

test('メモの編集：直しかけがほかの直しと同じになったら、その後の直しにも追従する', async () => {
  const world = noteWorld();
  const s = await noteEdit(world);
  await s.app.act(() => world.inputs.get(t('proplus.notes.field.body'))('同じ直し'));
  later(world, { body: '同じ直し' });
  await s.rerender();
  assert.equal(world.buttons.get(SAVE), null, '保存する物は無い');
  later(world, { body: 'さらに後の直し' });
  await s.rerender();
  assert.ok(s.app.text().includes('さらに後の直し'), s.app.text());
  assert.equal(s.app.text().includes(SAVE_FIRST), false);
});

test('公開の門が閉じている時、持ち物とメモの画面の描かれる物は、部品が無いのと同じ', async () => {
  for (const [open_, o] of [[lists, {}], [noteEdit, { data: { ...EMPTY_PROPLUS_STATE_V2, notes: NOTES }, params: { id: 'n1' } }]]) {
    const closed = await open_(newWorld({ ...o, gateOpen: false }));
    const without = await open_(newWorld({ ...o, stubEntry: true }));
    assert.equal(closed.app.text(), without.app.text());
  }
});

test('部品は読み直さない（保存の結果が分からない時に、持ち物⇔買い物の切り替えで `load()` が増えない）', async () => {
  const world = newWorld({ saveUnknown: true });
  const app = await render(h('div'));
  const { AssistEntry } = entry(world);
  for (const shown of [true, false, true]) await app.rerender(h('div', null, shown ? h(AssistEntry, { consultTripId: 7, use: 'packing_missing' }) : null));
  assert.equal(world.loads, 0);
  await app.unmount();
  const closed = newWorld({ saveUnknown: true, gateOpen: false });
  await render(h(entry(closed).AssistEntry, { consultTripId: 7, use: 'packing_missing' }));
  assert.equal(closed.loads, 0);
});

test('持ち物のリスト：部品を置いても、持ち物⇔買い物の切り替えで `load()` は増えず、保存を止めている知らせは消えない', async () => {
  const seen = [];
  for (const stubEntry of [true, false]) {
    for (const gateOpen of [true, false]) {
      const world = newWorld({ realHooks: true, stubEntry, gateOpen });
      const s = await lists(world);
      // 画面を開いた後に、保存の結果が分からなくなる
      world.saveUnknown = true;
      await s.rerender();
      for (const kind of ['shopping', 'packing']) await s.app.act(() => world.chips.get(t(REAL['@/lib/proplus/lists-screen-core'].LIST_KIND_LABELS[kind]))());
      await s.rerender();
      seen.push([world.loads, s.app.text().includes(t('proplus.notes.saveUnknown'))]);
      await s.app.unmount();
    }
  }
  assert.deepEqual(seen, [[0, true], [0, true], [0, true], [0, true]]);
});

// ─── 予定・買い物マップ ────────────────────────────────────────────────────

const src = (name) => readSource(new URL(`../../app/proplus/${name}.tsx`, import.meta.url));
const ACTIVE = { id: 7, name: '旅', started_at: null, ended_at: null };
const event = (id, tripId) => ({ id, tripId, kind: 'sightseeing', title: id, startsLocal: '2026-12-29T10:00', endsLocal: null, tz: 'Asia/Tokyo', endsTz: null, allDay: false, placeId: null, memo: '', ...meta });
const place = (id, tripId) => ({ id, tripId, name: id, lat: null, lng: null, memo: '', ...meta });
const base = (o) => ({ access: 'full', deviceTz: 'Asia/Tokyo', nowMs: Date.parse('2026-12-28T00:00:00Z'), activeTrip: ACTIVE, params: {}, openedRows: { 9: OPENED }, data: { places: [], events: [], links: [] }, ...o });
// 画面が渡すのは旅行と用途まで（材料が在るかは部品が決める）
const entries = (tree) => findAll(tree, 'AssistEntry').map((x) => x.props).filter((p) => p.consultTripId !== null);
const ENTRY = { '@/components/proplus/assist-entry': { AssistEntry: 'AssistEntry' } };

test('予定：開いている旅行の、予定の見直し', () => {
  const shown = (o) => entries(mountScreen(src('schedule'), base({ ...o, requireOverrides: ENTRY })).render());
  const data = { places: [], events: [event('a', 7), event('b', 9)], links: [] };
  assert.deepEqual(shown({ data }), [{ consultTripId: 7, use: 'schedule_improve' }]);
  assert.deepEqual(shown({ data, params: { tripId: '9' } }), [{ consultTripId: 9, use: 'schedule_improve' }]);
  assert.deepEqual(shown({ data, activeTrip: null }), []);
  assert.deepEqual(shown({ data, params: { tripId: '8' }, openedRows: { 8: 'failed' } }), []);
  assert.deepEqual(shown({ data, params: { tripId: '9' }, openedRows: { 9: 'loading' } }), []);
});

test('買い物マップ：「この旅行」の表示の旅行。「すべての旅行」では出さない', () => {
  const overrides = {
    ...ENTRY,
    'react-native': { Alert: { alert() {} }, Pressable: 'Pressable', ScrollView: 'ScrollView', StyleSheet: { create: (x) => x }, View: 'View' },
    '@/components/proplus/map-canvas': { MapCanvas: 'MapCanvas' },
    '@/components/ui/GhostButton': { GhostButton: 'GhostButton' },
    '@/config/categories': REAL['@/config/categories'],
    '@/hooks/use-stack-when-wrapped': { useStackWhenWrapped: () => ({ rowStyle: null, buttonStyle: (s) => s, onTitleLayout: () => {} }) },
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
  assert.deepEqual(entries(mount({ data, activeTrip: null }).render()), []);
});
