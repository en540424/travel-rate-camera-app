/**
 * Pro+ を公開する形で、書けない人（無料・Pro・契約切れ）に合わない表示を出さない（PP-19 の点検で見つかった物）。
 * - 権利もデータも無い人（upsell）の地図・予定は案内だけ。読み込みの途中は決めない
 * - 見るだけの人（read_only）：場所のカードは「編集」と言わない・場所の画面は長押しを促さない・押せない札は押せない形
 * - 下タブの Pro+ のカードの説明
 * - 契約中（full）と今の公開の形（hidden）の画面は、直す前（`BEFORE`）と同じ
 * `SHAPE_OLD=1` で、直した側も直す前のソースで動かす（直す前のコードで落ちる事の確かめ）
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { register } from 'node:module';
import { dirname, join, posix } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { h, host, load, render } from '../../tools/test-helpers/mini-render.mjs';
import { findAll, mountScreen, textOf } from '../lib/proplus/schedule-screen-harness.mjs';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { DICTIONARIES } = await import('../i18n/dict/index.ts');
const { createTranslator } = await import('../i18n/i18n-core.ts');
const { EMPTY_PROPLUS_STATE_V2 } = await import('../lib/proplus/proplus-v2-core.ts');
const openedCore = await import('../lib/proplus/opened-trip-core.ts');
const t = createTranslator(DICTIONARIES, 'ja');

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..');
const BEFORE = '85fb3f0';
const NOW_OLD = process.env.SHAPE_OLD === '1';
const source = (path, old) => (old
  ? execFileSync('git', ['show', `${BEFORE}:src/${path}`], { encoding: 'utf8', maxBuffer: 1 << 24 })
  : readFileSync(join(SRC, path), 'utf8')).replace(/\r\n/g, '\n');

/** 直した部品・核。直す前の画面には、直す前の物を読ませる */
const CHANGED = ['components/proplus/proplus-ui.tsx', 'lib/proplus/places-screen-core.ts', 'hooks/use-proplus.ts'];

/** `path` の画面を読み込む。代役に無い取り込みは本物（直した物は `old` に合わせたソース）を使う */
async function loadScreen(path, stubs, old) {
  const text = source(path, old);
  const modules = { ...stubs };
  for (const [, name] of text.matchAll(/^(?:import|export)\s+(?!type\b)[^;]*?from '([^']+)';/gm)) {
    if (name === 'react' || name in modules) continue;
    const base = name.startsWith('@/') ? name.slice(2) : posix.join(posix.dirname(path), name);
    const file = [`${base}.ts`, `${base}.tsx`, `${base}/index.ts`].find((f) => existsSync(join(SRC, f)));
    ok(file, `${path}: ${name} が見つからない`);
    modules[name] = CHANGED.includes(file) ? await loadScreen(file, stubs, old) : await import(pathToFileURL(join(SRC, file)).href);
  }
  return load(path, modules, text);
}

// ─── 地図と予定 ───────────────────────────────────────────────────────────────────

const PLACE = { id: 'p1', name: '店', lat: 35, lng: 139, coordSource: 'manual', applePlaceId: null, memo: '', tripId: 1, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', deletedAt: null };
const EVENT = { id: 'e1', tripId: 1, kind: 'sightseeing', title: '予定', startsLocal: '2026-12-08T10:00', endsLocal: null, tz: 'Asia/Tokyo', allDay: false, placeId: 'p1', memo: '', createdAt: PLACE.createdAt, updatedAt: PLACE.createdAt, deletedAt: null };
const RECORDS = [1, 2, 3].map((id) => ({ id, trip_id: 1, memo: `記録${id}`, category: null, is_purchased: 0, jpy_amount: 100, home_currency: 'JPY', created_at: '2026-12-08 10:00:00' }));
const LINKS = RECORDS.map((r) => ({ placeId: 'p1', historyId: r.id, tripId: 1 }));
const MAP_OVERRIDES = {
  'react-native': { Alert: { alert() {} }, Pressable: 'Pressable', ScrollView: 'ScrollView', StyleSheet: { create: (x) => x }, View: 'View' },
  '@/components/proplus/map-canvas': { MapCanvas: 'MapCanvas' },
  '@/components/ui/GhostButton': { GhostButton: 'GhostButton' },
  '@/config/categories': await import('../config/categories.ts'),
  '@/hooks/use-trip-records': { useTripRecords: () => RECORDS },
  '@/lib/proplus/device-services': { getCurrentLocation: async () => ({ status: 'denied' }), openExternalUrl: async () => true },
  '@/lib/proplus/places-core': await import('../lib/proplus/places-core.ts'),
  '@/lib/proplus/proplus-access-core': await import('../lib/proplus/proplus-access-core.ts'),
  '@/theme/tokens': await import('../theme/tokens.ts'),
  '@/utils/format': { formatDisplayNumberText: (s) => s, formatHomeAmount: () => '¥100' },
};
/** 画面の中の部品（`PlaceCard`・`RecordLine`）も開いて、描く物だけの木にする */
const expand = (n) => {
  if (n === null || typeof n !== 'object') return n;
  if (typeof n.type === 'function') return expand(n.type(n.props));
  const props = Object.fromEntries(Object.entries(n.props).filter(([k, v]) => k !== 'children' && typeof v !== 'function'));
  return { type: n.type, props, children: n.children.map(expand) };
};
function drawScreen(file, o, old = NOW_OLD) {
  const state = {
    access: 'full', blocked: null, status: 'ready', deviceTz: 'Asia/Tokyo', nowMs: Date.parse('2026-12-08T10:00:00+09:00'),
    activeTrip: { id: 1, name: '旅', started_at: null, ended_at: null }, params: {}, data: { events: [EVENT], places: [PLACE], links: LINKS },
    ...(file === 'map' ? { requireOverrides: MAP_OVERRIDES } : {}), ...o,
  };
  // 代役の JSX の組み立て関数は `h`。地図の記録の行の引数 `h` と重なるので、名前を替えて読む
  const text = source(`app/proplus/${file}.tsx`, old).replace('shown.map((h, i)', 'shown.map((row, i)').replace('key={h.id} record={h}', 'key={row.id} record={row}');
  // 入れ子の中の関数（`action.onPress` など）は、比べる前に落とす
  return JSON.parse(JSON.stringify(expand(mountScreen(text, state).render())));
}
const types = (tree) => {
  const out = [];
  const walk = (n) => { if (n && typeof n === 'object') { out.push(n.type); n.children.forEach(walk); } };
  walk(tree);
  return out;
};

for (const file of ['map', 'schedule']) {
  test(`${file}：権利もデータも無い人には案内だけ（旅行が無い・開いた旅行が見つからない時も）`, () => {
    for (const [name, o] of [['旅行あり', {}], ['旅行なし', { activeTrip: null }], ['見つからない旅行', { params: { tripId: 'x' } }]]) {
      deepEqual(types(drawScreen(file, { access: 'upsell', data: { events: [], places: [], links: [] }, ...o })), ['ScrollView', 'AccessNotice'], name);
    }
  });
  test(`${file}：読み込みの途中・読めない時は、upsell に見えても案内だけにしない（直す前と同じ）`, () => {
    for (const o of [{ status: 'idle' }, { status: 'loading' }, { status: 'blocked', blocked: 'read_error' }]) {
      const s = { access: 'upsell', data: { events: [], places: [], links: [] }, ...o };
      deepEqual(drawScreen(file, s), drawScreen(file, s, true), JSON.stringify(o));
    }
  });
  test(`${file}：契約中と公開していない形の画面は、直す前と同じ`, () => {
    for (const access of ['full', 'hidden']) {
      // 読めない時は、記録の場所が無い組で比べる（読めない時は書けないので、場所のカードは「編集」と言わない側になる：次の試験）
      for (const o of [{}, { status: 'loading' }, { blocked: 'read_error', status: 'blocked', data: { events: [], places: [], links: [] } }, { activeTrip: null }, { params: { tripId: 'x' } }, { data: { events: [], places: [], links: [] } }]) {
        deepEqual(drawScreen(file, { access, ...o }), drawScreen(file, { access, ...o }, true), `${access} ${JSON.stringify(o)}`);
      }
    }
  });
}

test('地図：見るだけの人の場所のカードは「編集」と言わない（見える文・読み上げ・「ほか n件」の案内）', () => {
  const tree = drawScreen('map', { access: 'read_only' });
  const texts = findAll(tree, 'ThemedText').map(textOf);
  ok(!texts.join('|').includes(t('proplus.map.card.edit')), texts.join('|'));
  ok(texts.includes(`${t('itemDetail.place.label')} ›`));
  ok(texts.includes(t('proplus.place.events.more', { count: 1 })));
  const labels = findAll(tree, 'Pressable').map((p) => p.props.accessibilityLabel);
  ok(labels.includes(t('common.actionFor', { action: t('itemDetail.place.label'), name: '店' })), labels.join('|'));
  ok(!labels.includes(t('proplus.map.card.editA11y', { name: '店' })));
});

test('地図：契約中でも読めない時（書けない時）の場所のカードは「編集」と言わない', () => {
  const texts = findAll(drawScreen('map', { blocked: 'read_error', status: 'blocked' }), 'ThemedText').map(textOf);
  ok(texts.includes(`${t('itemDetail.place.label')} ›`), texts.join('|'));
});

test('地図：契約中の場所のカードは今までの文', () => {
  const texts = findAll(drawScreen('map', {}), 'ThemedText').map(textOf);
  ok(texts.includes(`${t('proplus.map.card.edit')} ›`));
  ok(texts.includes(t('proplus.map.card.more', { count: 1 })));
});

// ─── 予定・メモ・場所の編集 ─────────────────────────────────────────────────────────

const NOTE = { id: 'n1', tripId: 1, eventId: 'e1', title: 'メモ', body: '本文', pinned: false, order: 0, createdAt: PLACE.createdAt, updatedAt: PLACE.createdAt, deletedAt: null };

async function drawEdit(file, o = {}, old = NOW_OLD) {
  const s = { access: 'full', coordSource: 'manual', ...o };
  const pressables = [];
  const data = { ...EMPTY_PROPLUS_STATE_V2, places: [{ ...PLACE, coordSource: s.coordSource }], events: [EVENT], notes: [NOTE], links: LINKS.slice(0, 1) };
  const button = ({ title }) => h('button', null, title);
  const nothing = () => null;
  const activeTrip = { id: 1, name: '旅', started_at: null, ended_at: null };
  const stubs = {
    'expo-router': { router: { push() {} }, useLocalSearchParams: () => ({ id: { 'event-edit': 'e1', 'notes-edit': 'n1', 'place-edit': 'p1' }[file] }), useIsFocused: () => true },
    'react-native': {
      Alert: { alert() {} }, View: host('view'), ScrollView: host('scroll'), Switch: nothing, StyleSheet: { create: (x) => x },
      Pressable: ({ children, style, onPress, ...props }) => {
        pressables.push({ ...props, style: [style].flat().filter(Boolean) });
        return h('pressable', null, typeof children === 'function' ? children({ pressed: false }) : children);
      },
    },
    '@/components/themed-text': { ThemedText: host('text') },
    '@/components/proplus/attachment-entry': { AttachmentEntry: nothing },
    '@/components/proplus/assist-entry': { AssistEntry: nothing },
    '@/components/proplus/no-trip-guide': { NoTripGuide: nothing },
    '@/components/proplus/map-canvas': { MapCanvas: nothing },
    '@/components/proplus/map-link-paste-button': { MapLinkPasteButton: nothing },
    '@/components/ui/FormInput': { FormInput: ({ label }) => h('input-box', null, label) },
    '@/components/ui/GhostButton': { GhostButton: button },
    '@/components/ui/PrimaryButton': { PrimaryButton: button },
    '@/components/ui/SecondaryButton': { SecondaryButton: button },
    '@/components/ui/SectionCard': { SectionCard: host('card') },
    '@/components/ui/KeyboardDoneBar': { KeyboardDoneBar: nothing },
    '@/hooks/use-all-trip-names': { useAllTripNames: () => ({ trips: [] }) },
    '@/hooks/use-announce': { useAnnounce() {}, useAnnounceTogether() {} },
    '@/hooks/use-apply-flow': { useApplyFlow: () => ({ busy: false, errors: [], deleting: false, run() {} }) },
    '@/hooks/use-event-calendar': { useEventCalendar: () => ({ busy: false, errors: [], add() {}, addGoogle() {} }) },
    '@/hooks/use-open-map-link': { useOpenMapLink: () => () => {} },
    '@/hooks/use-opened-trip': { useOpenedTrip: () => openedCore.OPENED_TRIP_IDLE },
    '@/hooks/use-place-location': { usePlaceLocation: () => ({ locating: false, locate() {} }) },
    '@/hooks/use-proplus': { useProPlusAccess: () => s.access, useProPlusData: () => ({ data, loadStatus: s.loadStatus ?? { status: 'ok' }, deleteIncomplete: false, saveUnknown: s.saveUnknown ?? false }) },
    '@/hooks/use-trip-records': { useTripRecords: () => RECORDS },
    '@/i18n': { useT: () => t, useAppLanguage: () => 'ja' },
    '@/i18n/region-format': { REGION_FORMAT: { clock: '24h' } },
    '@/lib/proplus/device-services': { deviceTimeZone: () => 'Asia/Tokyo' },
    '@/stores/trip-store': { useTripStore: (pick) => pick({ activeTrip }) },
    '@/theme/tokens': MAP_OVERRIDES['@/theme/tokens'],
    '@/utils/format': MAP_OVERRIDES['@/utils/format'],
  };
  const Screen = (await loadScreen(`app/proplus/${file}.tsx`, stubs, old)).default;
  const r = await render(h(Screen));
  const text = r.text();
  await r.unmount();
  return { text, pressables };
}
/** 札（`Chip`）：選びの状態を持つ押せる物 */
const chips = (drawn) => drawn.pressables.filter((p) => p.accessibilityState && 'selected' in p.accessibilityState);
/** 比べる形。`Pressable` の `disabled={false}` は、渡さないのと同じ（押せる） */
const snapshot = (drawn) => JSON.parse(JSON.stringify(drawn, (k, v) => (k === 'disabled' && v === false ? undefined : v)));

for (const [file, count] of [['event-edit', 5], ['notes-edit', 2], ['place-edit', 3]]) {
  test(`${file}：見るだけの人の札は押せない形（選びは分かる）`, async () => {
    const found = chips(await drawEdit(file, { access: 'read_only' }));
    ok(found.length >= count, `${found.length}`);
    for (const c of found) {
      equal(c.disabled, true);
      equal(c.accessibilityState.disabled, true);
      ok(c.style.some((x) => x.opacity < 1), '薄く出す');
      equal(c.style.some((x) => 'backgroundColor' in x && x.borderColor === x.backgroundColor), c.accessibilityState.selected, '選んだ札の色は残る');
    }
    ok(found.some((c) => c.accessibilityState.selected));
  });
  test(`${file}：契約中と公開していない形の画面は、直す前と同じ`, async () => {
    for (const access of ['full', 'hidden']) {
      for (const coordSource of ['manual', 'device_gps']) {
        deepEqual(snapshot(await drawEdit(file, { access, coordSource })), snapshot(await drawEdit(file, { access, coordSource }, true)), `${access} ${coordSource}`);
      }
    }
  });
}

for (const file of ['event-edit', 'notes-edit', 'place-edit']) {
  test(`${file}：権利の無い人・読み込みの途中・読めない時は、直す前と同じ`, async () => {
    const cases = [{ access: 'upsell' }];
    for (const access of ['full', 'read_only', 'upsell']) cases.push({ access, loadStatus: { status: 'loading' } });
    for (const access of ['full', 'read_only']) cases.push({ access, loadStatus: { status: 'blocked', reason: 'read_error' } });
    for (const o of cases) deepEqual(snapshot(await drawEdit(file, o)), snapshot(await drawEdit(file, o, true)), JSON.stringify(o));
  });
  test(`${file}：契約中でも保存の結果が分からない間（書けない時）は、札が押せない形`, async () => {
    const drawn = await drawEdit(file, { saveUnknown: true });
    ok(chips(drawn).length > 0 && chips(drawn).every((c) => c.disabled === true));
    ok(!drawn.text.includes(t('proplus.place.coord.set')) && !drawn.text.includes(t('proplus.place.records.help')));
  });
}

for (const file of ['map', 'schedule']) {
  test(`${file}：見るだけの人の読み込みの途中・読めない時は、案内だけにしない`, () => {
    for (const o of [{ status: 'loading' }, { status: 'blocked', blocked: 'read_error' }]) {
      const s = { access: 'read_only', data: { events: [], places: [], links: [] }, ...o };
      deepEqual(drawScreen(file, s), drawScreen(file, s, true), JSON.stringify(o));
      ok(types(drawScreen(file, s)).length > 2);
    }
  });
}

test('場所の画面：見るだけの人には長押しを促す文と紐付けの説明を出さない。事実の文は残す', async () => {
  const manual = (await drawEdit('place-edit', { access: 'read_only' })).text;
  ok(!manual.includes(t('proplus.place.coord.set')), manual);
  ok(!manual.includes(t('proplus.place.records.help')), manual);
  ok(manual.includes(t('proplus.place.records.heading')));
  const gps = (await drawEdit('place-edit', { access: 'read_only', coordSource: 'device_gps' })).text;
  ok(gps.includes(t('proplus.place.coordFromDevice')), gps);
  const full = (await drawEdit('place-edit')).text;
  ok(full.includes(t('proplus.place.coord.set')) && full.includes(t('proplus.place.records.help')));
});

// ─── 下タブの Pro+ のカード ───────────────────────────────────────────────────────────

test('下タブの Pro+ のカードの説明：見るだけの人は閲覧のみ・権利の無い人は Pro+ の機能。契約中・公開していない形・読み込みの途中は画面の文のまま', async () => {
  let access = 'full';
  let status = 'ready';
  const hook = await loadScreen('hooks/use-proplus.ts', {
    'react-native': { Alert: {} },
    '@/config/ai-gateway': {},
    '@/config/ai-gateway-resolved': {},
    '@/config/feature-flags': {},
    '@/config/limits': {},
    '@/i18n': {},
    '@/hooks/use-purchases': { useHasTier: () => false },
    '@/lib/dev-plan-override': { useDevPlanOverride: () => null },
    '@/lib/proplus/proplus-access-core': { ...MAP_OVERRIDES['@/lib/proplus/proplus-access-core'], resolveProPlusFlags: () => ({ flagEnabled: true, simulateEntitlement: false }) },
    '@/lib/proplus/proplus-boot-core': {},
    '@/lib/proplus/proplus-permissions-core': { resolveProPlusAccess: () => access },
    '@/lib/proplus/proplus-purchase-core': {},
    '@/lib/proplus/proplus-store-core': { hasAnyProPlusData: () => false },
    '@/stores/proplus-store': { useProPlusStore: (pick) => pick({ data: {}, loadStatus: {}, status }) },
  }, NOW_OLD);
  const KEY = 'history.proPlusMap.body';
  const keys = [];
  for (access of ['full', 'read_only', 'upsell', 'hidden']) {
    for (status of ['idle', 'loading', 'ready', 'blocked']) {
      const Probe = () => { keys.push([access, status, hook.useProPlusShortcutBodyKey(KEY)]); return null; };
      const r = await render(h(Probe));
      await r.unmount();
    }
  }
  for (const [a, s, key] of keys) {
    const loaded = s === 'ready' || s === 'blocked';
    // hidden はカードそのものを出さないので、どのキーでも画面に出ない
    if (a === 'hidden') continue;
    const want = a === 'full' || !loaded ? KEY : a === 'read_only' ? 'proplus.ui.access.readOnly' : 'itemDetail.place.upsell';
    equal(key, want, `${a} ${s}`);
  }
});

test('履歴とカレンダーは、カードの説明だけをその hook の文にする', () => {
  for (const [path, key] of [['app/(tabs)/history/index.tsx', 'history.proPlusMap.body'], ['app/(tabs)/calendar/index.tsx', 'calendar.proPlus.body']]) {
    const text = source(path, NOW_OLD);
    ok(text.includes(`const proPlusBodyKey = useProPlusShortcutBodyKey('${key}');`), path);
    ok(text.includes('body={t(proPlusBodyKey)}'), path);
    // ほかの行は直す前と同じ
    const changed = /from '@\/hooks\/use-proplus'|ProPlusShortcutBodyKey|proPlusBodyKey|body=\{t\(/;
    deepEqual(text.split('\n').filter((l) => !changed.test(l)), source(path, true).split('\n').filter((l) => !changed.test(l)), path);
  }
});
