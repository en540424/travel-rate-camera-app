/**
 * PP-04：旅のメモと予定の、相互の移動（`lib/proplus/trip-links-core.ts`・`components/proplus/trip-links.tsx`）。画面と部品は本物のソースで描く。
 */
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

import { h, host, load, render } from '../../../tools/test-helpers/mini-render.mjs';
import { mountScreen, readSource, summarize } from './schedule-screen-harness.mjs';

globalThis.__DEV__ = false;
register('./ts-resolve-hook.mjs', import.meta.url);

const REAL = {};
for (const spec of [
  '@/config/proplus-limits', '@/theme/tokens', '@/i18n/weekday-keys',
  '@/lib/proplus/attachment-owner-core', '@/lib/proplus/edit-screen-common-core', '@/lib/proplus/events-ops-core', '@/lib/proplus/events-screen-core',
  '@/lib/proplus/notes-ops-core', '@/lib/proplus/notes-screen-core', '@/lib/proplus/opened-trip-core', '@/lib/proplus/schedule-nav-core', '@/lib/proplus/screen-flow-core',
  '@/lib/proplus/draft-notice-core', '@/lib/proplus/trip-events-core', '@/lib/proplus/trip-links-core',
]) {
  REAL[spec] = await import(new URL(`../../${spec.slice(2)}.ts`, import.meta.url));
}
const Links = REAL['@/lib/proplus/trip-links-core'];
const { EMPTY_PROPLUS_STATE_V2 } = await import('./proplus-v2-core.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator } = await import('../../i18n/i18n-core.ts');
const t = createTranslator(DICTIONARIES, 'ja');

const meta = { createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z', deletedAt: null };
const ev = (id, tripId, over = {}) => ({ id, tripId, title: `予定${id}`, kind: 'other', allDay: false, startsLocal: '2026-12-21T10:00', endsLocal: null, tz: 'Asia/Tokyo', endsTz: null, placeId: null, memo: '', ...meta, ...over });
const note = (id, tripId, over = {}) => ({ id, tripId, eventId: null, title: `メモ${id}`, body: `本文${id}`, pinned: false, sortKey: 1, ...meta, ...over });

const DATA = {
  ...EMPTY_PROPLUS_STATE_V2,
  events: [ev('e1', 7), ev('e2', 7), ev('e9', 9)],
  notes: [
    note('n1', 7, { eventId: 'e1', sortKey: 2 }), note('n2', 7, { eventId: 'e1', sortKey: 1, body: '\n一行目\n二行目' }),
    note('nx', 7), note('nd', 7, { eventId: 'e1', deletedAt: meta.createdAt }), note('nt', 9, { eventId: 'e1' }), note('n9', 9, { eventId: 'e9' }),
  ],
};
const PARIS = { id: 7, name: 'パリの旅', started_at: '2026-12-20T00:00:00.000Z', ended_at: null };
const OPEN = t('proplus.links.openEvent');
const HEADING = (n) => t('proplus.event.notes.heading', { count: n });
const NONE = { kind: 'none' };

const newWorld = (o = {}) => ({
  roles: new Map(), pushes: [], moves: [], inputs: new Map(), values: new Map(), ghost: new Map(), rows: [], access: 'full', loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false,
  busy: false, params: {}, data: DATA, ...o,
});
const storeOf = (w) => ({ data: w.data, loadStatus: w.loadStatus, deleteIncomplete: w.deleteIncomplete, saveUnknown: w.saveUnknown });

const linksOf = (w) => load('components/proplus/trip-links.tsx', {
  '@/components/domain/FeatureHead': { FeatureTile: () => null },
  '@/theme/tokens': REAL['@/theme/tokens'],
  'expo-router': { router: { push: (x) => w.pushes.push(x) }, useLocalSearchParams: () => w.params },
  '@/components/proplus/proplus-ui': { pp: {}, Row: (p) => { w.rows.push(p); return h('row', null, `${p.title}/${p.sub}`); } },
  '@/components/themed-text': { ThemedText: (p) => { if (p.accessibilityRole !== undefined) w.roles.set([p.children].flat().join(''), p.accessibilityRole); return h('text', null, ...[p.children].flat()); } }, '@/components/ui/LineIcon': { LineIcon: () => null },
  '@/components/ui/GhostButton': { GhostButton: (p) => { w.ghost.set(p.title, p); return h('button', null, p.title); } },
  '@/components/ui/SectionCard': { SectionCard: host('card') },
  '@/hooks/use-proplus': { useProPlusAccess: () => w.access },
  '@/i18n': { useT: () => t },
  '@/lib/proplus/screen-flow-core': REAL['@/lib/proplus/screen-flow-core'],
  '@/lib/proplus/trip-links-core': Links,
  '@/stores/proplus-store': { useProPlusStore: (sel) => sel(storeOf(w)) },
});

const SCREENS = {
  event: { path: 'app/proplus/event-edit.tsx', titleLabel: t('proplus.event.title.label') },
  note: { path: 'app/proplus/notes-edit.tsx', titleLabel: t('proplus.notes.field.title') },
};

async function open(kind, w) {
  const stubs = {
    ...REAL,
    // 打ちかけの画面を残したまま移る道は push だけ。ほかの移り方は記録して、試験で 0 件を確かめる
    'expo-router': {
      router: { push: (x) => w.pushes.push(x), back: () => w.moves.push('back'), replace: () => w.moves.push('replace'), navigate: () => w.moves.push('navigate'), dismissTo: () => w.moves.push('dismissTo') },
      useLocalSearchParams: () => w.params,
    },
    'react-native': { Alert: { alert() {} }, ScrollView: host('scroll'), View: host('view'), Switch: () => null },
    '@/components/proplus/trip-links': linksOf(w),
      '@/components/domain/FeatureHead': { FeatureBand: ({ text }) => h('band', null, text), FeatureCard: ({ title, children }) => h('head-card', null, h('text', null, title), children), FeatureTile: () => null },
    '@/components/proplus/attachment-entry': { AttachmentEntry: () => null },
    '@/components/proplus/assist-entry': { AssistEntry: () => null },
    '@/components/proplus/no-trip-guide': { NoTripGuide: () => null },
    '@/components/proplus/proplus-ui': { pp: {}, ProPlusError: () => null, AccessNotice: () => null, Notice: host('notice'), Chip: ({ label, onPress }) => { w.chips ??= new Map(); w.chips.set(label, onPress); return h('chip', null, label); }, joinSubParts: (parts) => parts.filter(Boolean).join(' · ') },
    '@/components/themed-text': { ThemedText: host('text') }, '@/components/ui/LineIcon': { LineIcon: () => null },
    '@/components/ui/FormInput': { FormInput: ({ label = undefined, accessibilityLabel, value, onChangeText }) => { const name = label ?? accessibilityLabel; w.inputs.set(name, onChangeText); w.values.set(name, value); return h('field', null, value); } },
    '@/components/ui/GhostButton': { GhostButton: ({ title }) => h('button', null, title) },
    '@/components/ui/KeyboardDoneBar': { KeyboardDoneBar: () => null },
    '@/components/ui/PrimaryButton': { PrimaryButton: ({ title }) => h('save', null, title) },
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

// ─── メモ → 予定 ───

test('メモの編集：結び付けた予定を開く。打ちかけは残り、push のほかの移り方はしない。連打で 2 枚重ねない', async () => {
  const w = newWorld({ params: { id: 'n1' } });
  const o = await open('note', w);
  await o.app.act(() => w.inputs.get(SCREENS.note.titleLabel)('直しかけの題'));
  const button = w.ghost.get(OPEN);
  assert.equal(button.accessibilityLabel, t('proplus.links.openEvent.a11y', { title: '予定e1' }));
  assert.equal(button.disabled, false);
  await o.app.act(() => { button.onPress(); button.onPress(); });
  assert.deepEqual(w.pushes, [{ pathname: '/proplus/event-edit', params: { id: 'e1', linked: '1' } }]);
  assert.deepEqual(w.moves, []);
  await o.rerender();
  assert.equal(w.values.get(SCREENS.note.titleLabel), '直しかけの題');
  await o.app.unmount();
});

test('メモの編集：行き先は今えらんでいる予定。結び付けを外すと出さない', async () => {
  const w = newWorld({ params: { id: 'n1' } });
  const o = await open('note', w);
  const chip = (id) => [...w.chips.keys()].find((k) => k.includes(`予定${id}`));
  await o.app.act(() => w.chips.get(chip('e2'))());
  await o.app.act(() => w.ghost.get(OPEN).onPress());
  assert.equal(w.pushes[0].params.id, 'e2');
  await o.app.act(() => w.chips.get(t('proplus.notes.event.none'))());
  assert.equal(o.app.text().includes(OPEN), false, o.app.text());
  await o.app.unmount();
});

test('メモの編集：経路の旅行の指定（tripId）を引き継ぐ', async () => {
  const w = newWorld({ params: { id: 'n1', tripId: '7' } });
  const o = await open('note', w);
  await o.app.act(() => w.ghost.get(OPEN).onPress());
  assert.deepEqual(w.pushes[0].params, { id: 'e1', linked: '1', tripId: '7' });
  await o.app.unmount();
});

test('メモの編集：予定の側から来た時は「予定を開く」を出さない（積み重ねない）', async () => {
  for (const linked of ['1', '', ['1', '1']]) {
    const w = newWorld({ params: { id: 'n1', linked } });
    const o = await open('note', w);
    assert.equal(o.app.text().includes(OPEN), false, JSON.stringify(linked));
    await o.app.unmount();
  }
});

test('メモの追加の画面では、予定を選んでも出さない（保存してから開ける。上の画面の失敗で書きかけが消えるのを防ぐ）', async () => {
  const w = newWorld({ params: {} });
  const o = await open('note', w);
  await o.app.act(() => w.inputs.get(SCREENS.note.titleLabel)('打ちかけ'));
  await o.app.act(() => w.chips.get([...w.chips.keys()].find((k) => k.includes('予定e1')))());
  assert.equal(w.ghost.has(OPEN), false, o.app.text());
  assert.equal(Links.noteEventLink({ noteId: null, linked: false, eventId: 'e1', events: DATA.events, tripId: 7, route: NONE }), null);
  await o.app.unmount();
});

test('メモの編集：使用中と違う旅行のメモは、そのメモの旅行の予定を開く', async () => {
  const w = newWorld({ params: { id: 'n9', tripId: '9' } });
  const o = await open('note', w);
  await o.app.act(() => w.ghost.get(OPEN).onPress());
  assert.deepEqual(w.pushes, [{ pathname: '/proplus/event-edit', params: { id: 'e9', linked: '1', tripId: '9' } }]);
  await o.app.unmount();
});

test('読み上げの名前：13 言語とも見える文がそのまま入る。題の無い予定は、見える文のまま読む', async () => {
  for (const [lang, dict] of Object.entries(DICTIONARIES)) assert.ok(dict['proplus.links.openEvent.a11y'].includes(dict['proplus.links.openEvent']), lang);
  const w = newWorld({ params: { id: 'n1' }, data: { ...DATA, events: [ev('e1', 7, { title: ' ' }), ev('e2', 7)] } });
  const o = await open('note', w);
  assert.equal(w.ghost.get(OPEN).accessibilityLabel, undefined);
  await o.app.unmount();
});

test('押せないメモの行は、読み上げで「ボタン」にならない（本物の行の部品）', async () => {
  const roles = async (params) => {
    const found = [];
    const nothing = () => null;
    const { Row } = load('components/proplus/proplus-ui.tsx', {
      'expo-router': { router: {}, useIsFocused: () => true },
      'react-native': { Pressable: (p) => { found.push(p.accessibilityRole); return h('pressable', null); }, StyleSheet: { create: (x) => x }, View: host('view') },
      '@/components/themed-text': { ThemedText: host('text') }, '@/components/ui/LineIcon': { LineIcon: () => null },
      '@/components/ui/SecondaryButton': { SecondaryButton: nothing },
      '@/hooks/use-announce': { useAnnounce() {}, useAnnounceTogether() {} },
      '@/hooks/use-proplus': { useRetryRights: nothing, useRightsSettled: nothing, useRightsState: nothing },
      '@/i18n': { useT: () => t },
      '@/theme/tokens': REAL['@/theme/tokens'],
    });
    const w = newWorld({ params });
    const { EventNotes } = load('components/proplus/trip-links.tsx', {
      '@/components/domain/FeatureHead': { FeatureTile: () => null },
      '@/theme/tokens': REAL['@/theme/tokens'],
      'expo-router': { router: { push() {} }, useLocalSearchParams: () => w.params },
      '@/components/proplus/proplus-ui': { pp: {}, Row },
      '@/components/themed-text': { ThemedText: host('text') }, '@/components/ui/LineIcon': { LineIcon: () => null },
      '@/components/ui/GhostButton': { GhostButton: nothing },
      '@/components/ui/SectionCard': { SectionCard: host('card') },
      '@/hooks/use-proplus': { useProPlusAccess: () => 'full' },
      '@/i18n': { useT: () => t },
      '@/lib/proplus/screen-flow-core': REAL['@/lib/proplus/screen-flow-core'],
      '@/lib/proplus/trip-links-core': Links,
      '@/stores/proplus-store': { useProPlusStore: (sel) => sel(storeOf(w)) },
    });
    const app = await render(h(EventNotes, { eventId: 'e1', linkTripId: 7, route: NONE, locked: false }));
    await app.unmount();
    return [...new Set(found)];
  };
  assert.deepEqual(await roles({ id: 'e1' }), ['button']);
  assert.deepEqual(await roles({ id: 'e1', linked: '1' }), [undefined]);
});

test('メモの編集：見るだけの人にも出す。保存・削除の途中と、保存の結果が分からない間は押せない', async () => {
  for (const [over, disabled] of [[{ access: 'read_only' }, false], [{ busy: true }, true], [{ saveUnknown: true }, true]]) {
    const w = newWorld({ params: { id: 'n1' }, ...over });
    const o = await open('note', w);
    assert.equal(w.ghost.get(OPEN).disabled, disabled, JSON.stringify(over));
    await o.app.unmount();
  }
});

test('メモの編集：結び付いた先が無い（消えた・別の旅行・結び付けなし）・案内だけ・読み込み中・壊れた保存では出さない', async () => {
  const cases = [
    { params: { id: 'nx' } },
    { params: { id: 'n1' }, data: { ...DATA, events: [ev('e1', 7, { deletedAt: meta.createdAt }), ev('e2', 7)] } },
    { params: { id: 'n1' }, data: { ...DATA, events: [ev('e1', 9), ev('e2', 7)] } },
    { params: { id: 'n1' }, access: 'upsell' },
    { params: { id: 'n1' }, access: 'hidden' },
    { params: { id: 'n1' }, loadStatus: { status: 'loading' } },
    { params: { id: 'n1' }, loadStatus: { status: 'blocked', reason: 'read_error' } },
    { params: { id: 'gone' } },
  ];
  for (const over of cases) {
    const w = newWorld(over);
    const o = await open('note', w);
    assert.equal(w.ghost.has(OPEN), false, JSON.stringify(over));
    await o.app.unmount();
  }
});

// ─── 予定 → メモ ───

test('予定の編集：結び付いたメモを一覧の順で、題と本文の冒頭と件数で出す。押すとメモの編集へ。打ちかけは残る', async () => {
  const w = newWorld({ params: { id: 'e1' } });
  const o = await open('event', w);
  assert.deepEqual(w.rows.map((r) => [r.title, r.sub]), [['メモn2', '一行目'], ['メモn1', '本文n1']]);
  assert.ok(o.app.text().includes(HEADING(2)), o.app.text());
  assert.equal(w.roles.get(HEADING(2)), 'header', '見出しは読み上げでも見出し');
  await o.app.act(() => w.inputs.get(SCREENS.event.titleLabel)('直しかけの予定'));
  const row = w.rows.at(-1);
  await o.app.act(() => { row.onPress(); row.onPress(); });
  assert.deepEqual(w.pushes, [{ pathname: '/proplus/notes-edit', params: { id: 'n1', linked: '1' } }]);
  assert.deepEqual(w.moves, []);
  assert.equal(w.values.get(SCREENS.event.titleLabel), '直しかけの予定');
  await o.app.unmount();
});

test('予定の編集：経路の旅行の指定（tripId）を引き継ぐ', async () => {
  const w = newWorld({ params: { id: 'e1', tripId: '7' } });
  const o = await open('event', w);
  await o.app.act(() => w.rows.at(-1).onPress());
  assert.deepEqual(w.pushes[0].params, { id: 'n1', linked: '1', tripId: '7' });
  await o.app.unmount();
});

test('予定の編集：メモから来た時・保存の途中・保存の結果が分からない間は、行を押せない（一覧は読める）', async () => {
  for (const over of [{ params: { id: 'e1', linked: '1' } }, { params: { id: 'e1' }, busy: true }, { params: { id: 'e1' }, saveUnknown: true }]) {
    const w = newWorld(over);
    const o = await open('event', w);
    assert.equal(w.rows.length > 0, true);
    assert.equal(w.rows.every((r) => r.onPress === undefined), true, JSON.stringify(over));
    await o.app.unmount();
  }
});

test('予定の編集：見るだけの人も開ける。0 件・追加の画面・別の旅行の予定だけのメモでは、行も見出しも足さない', async () => {
  const readOnly = newWorld({ params: { id: 'e1' }, access: 'read_only' });
  const a = await open('event', readOnly);
  assert.equal(typeof readOnly.rows.at(-1).onPress, 'function');
  await a.app.unmount();
  for (const params of [{ id: 'e2' }, {}]) {
    const w = newWorld({ params });
    const b = await open('event', w);
    assert.deepEqual(w.rows, []);
    assert.equal(b.app.text().includes('この予定のメモ'), false, b.app.text());
    await b.app.unmount();
  }
  const other = newWorld({ params: { id: 'e9' } });
  const c = await open('event', other);
  assert.deepEqual(other.rows.map((r) => r.title), ['メモn9']);
  await c.app.unmount();
});

test('予定のメモの決め（全組）：閲覧できない権利では空。消えた予定・消えたメモ・別の旅行の物は数えない', () => {
  const rows = (over) => Links.eventNoteRows({ access: 'full', notes: DATA.notes, events: DATA.events, eventId: 'e1', tripId: 7, ...over }).map((r) => r.note.id);
  assert.deepEqual(rows({}), ['n2', 'n1']);
  assert.deepEqual(rows({ access: 'read_only' }), ['n2', 'n1']);
  for (const over of [{ access: 'upsell' }, { access: 'hidden' }, { eventId: null }, { eventId: 'gone' }, { tripId: 9 }, { events: [ev('e1', 7, { deletedAt: meta.createdAt })] }]) {
    assert.deepEqual(rows(over), [], JSON.stringify(over));
  }
});

test('行き先の決め：経路の指定が形違い・無しなら tripId を足さない', () => {
  assert.deepEqual(Links.noteOpenParams('n1', NONE), { id: 'n1', linked: '1' });
  assert.deepEqual(Links.noteOpenParams('n1', { kind: 'invalid' }), { id: 'n1', linked: '1' });
  assert.deepEqual(Links.eventOpenParams('e1', { kind: 'id', id: 7 }), { id: 'e1', linked: '1', tripId: '7' });
  assert.equal(Links.arrivedByLink(undefined), false);
});

// ─── 予定の一覧の印 ───

const scheduleSrc = readSource(new URL('../../app/proplus/schedule.tsx', import.meta.url));
const subsOf = (notes) => {
  const state = {
    access: 'full', data: { events: [ev('e1', 7)], places: [], notes }, activeTrip: PARIS, params: {}, deviceTz: 'Asia/Tokyo', nowMs: Date.parse('2026-12-01T00:00:00Z'),
  };
  const screen = mountScreen(scheduleSrc, state);
  const out = summarize(screen.render()).sections.flatMap((s) => s.rows).map((r) => r.sub);
  screen.unmount();
  return out;
};

test('予定の一覧：メモの件数は、その予定の行の最後に出る。0 件の行は今と 1 文字も違わない', () => {
  const plain = subsOf([]);
  assert.equal(plain.length, 1);
  assert.deepEqual(subsOf([note('a', 7), note('b', 9, { eventId: 'e1' }), note('c', 7, { eventId: 'e1', deletedAt: meta.createdAt })]), plain);
  assert.deepEqual(subsOf([note('a', 7, { eventId: 'e1' }), note('b', 7, { eventId: 'e1' })]), [t('proplus.ui.listJoin', { a: plain[0], b: t('proplus.event.notes.rowMark', { count: 2 }) })]);
});

// ─── 公開の形 ───

test('公開の形（SHOW_PRO_PLUS=false）：権利は hidden になり、足した部品は何も描かない', async () => {
  const { getProPlusAccess } = await import('./proplus-access-core.ts');
  const access = getProPlusAccess({ flagEnabled: false, hasProPlus: true, hasExistingData: true });
  assert.equal(access, 'hidden');
  for (const over of [{ kind: 'note', params: { id: 'n1' } }, { kind: 'event', params: { id: 'e1' } }]) {
    const w = newWorld({ params: over.params, access });
    const o = await open(over.kind, w);
    assert.equal(o.app.text(), '');
    assert.deepEqual([w.rows.length, w.ghost.size], [0, 0]);
    await o.app.unmount();
  }
});
