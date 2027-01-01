/**
 * Pro+ になった時の案内（`/proplus/welcome`）と、リマインダーの追加に渡す `eventId`。核・hook・画面は本物。偽物は端末の部品・store・置き場。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

import { h, host, load, React, render } from '../../../tools/test-helpers/mini-render.mjs';

globalThis.__DEV__ = false;
register('./ts-resolve-hook.mjs', import.meta.url);
const W = await import('./plus-welcome-core.ts');
const R = await import('./reminders-screen-core.ts');
const { PROPLUS_LIMITS } = await import('../../config/proplus-limits.ts');
const { internalHref } = await import('./screen-flow-core.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator } = await import('../../i18n/i18n-core.ts');
const tokens = await import('../../theme/tokens.ts');
const featureIcons = await import('../../components/domain/feature-icons.ts');
const t = createTranslator(DICTIONARIES, 'ja');
const settle = () => new Promise((resolve) => setImmediate(resolve));

const READY = { access: 'full', rightsSettled: true, hasTrip: true, loadStatus: { status: 'ok' }, deleteIncomplete: false };

test('出すかの判断：全部そろった時だけ', () => {
  assert.equal(W.plusWelcomeReady(READY), true);
  assert.equal(W.plusWelcomeReady({ ...READY, loadStatus: { status: 'empty' } }), true, 'まだ何も入れていない人にも出す');
  for (const missing of [
    { access: 'hidden' }, { access: 'upsell' }, { access: 'read_only' }, { rightsSettled: false }, { hasTrip: false },
    { loadStatus: { status: 'loading' } }, { loadStatus: { status: 'blocked', reason: 'read_error' } }, { deleteIncomplete: true },
  ]) assert.equal(W.plusWelcomeReady({ ...READY, ...missing }), false, JSON.stringify(missing));
});

/** `fail` に入れた操作は投げる。`hold` は読み・書きを止める */
function memoryKv(initial = null) {
  const kv = {
    value: initial, reads: 0, writes: [], fail: new Set(), hold: {},
    get: async () => { kv.reads += 1; await kv.hold.get; if (kv.fail.has('get')) throw new Error('read'); return kv.value; },
    set: async (v) => { await kv.hold.set; if (kv.fail.has('set')) throw new Error('write'); kv.writes.push(v); kv.value = v; },
  };
  return kv;
}
const gate = () => { let open; const promise = new Promise((r) => { open = r; }); return { promise, open }; };

test('印：未見なら付けて 1 回だけ開く。重ねて呼んでも読み書きは 1 組。次の起動では開かない', async () => {
  assert.equal(W.PLUS_WELCOME_STORAGE_KEY, 'proplus_welcome_seen_v1');
  const kv = memoryKv();
  const store = W.createPlusWelcomeStore(kv);
  assert.equal(kv.reads, 0);
  await Promise.all([store.claim(), store.claim()]);
  assert.deepEqual([kv.reads, kv.writes], [1, ['1']]);
  assert.deepEqual([store.takeOpen(), store.takeOpen()], [true, false]);
  await store.claim();
  assert.equal(store.takeOpen(), false);
  const next = W.createPlusWelcomeStore(kv);
  await next.claim();
  assert.equal(next.takeOpen(), false);
});

test('印：読めない・書けない時と、値が在る時は出さない。直れば次の機会に出す', async () => {
  for (const op of ['get', 'set']) {
    const kv = memoryKv();
    kv.fail.add(op);
    const store = W.createPlusWelcomeStore(kv);
    await store.claim();
    assert.deepEqual([store.takeOpen(), kv.value], [false, null], op);
    kv.fail.clear();
    await store.claim();
    assert.equal(store.takeOpen(), true, op);
  }
  for (const seen of ['1', '', '0', 'x']) {
    const kv = memoryKv(seen);
    const store = W.createPlusWelcomeStore(kv);
    await store.claim();
    assert.deepEqual([store.takeOpen(), kv.writes], [false, []], JSON.stringify(seen));
  }
  const web = W.createPlusWelcomeStore(null);
  await web.claim();
  assert.equal(web.takeOpen(), false);
});

/** hook を描く。`set({ focused, ready })`。`twice`＝前面に来た effect を掛けて外して掛け直す（開発の二重の effect） */
async function mountHook(kv, { twice = false, store = W.createPlusWelcomeStore(kv) } = {}) {
  const pushes = [];
  const world = { focused: true, ready: true };
  const { usePlusWelcome } = load('hooks/use-plus-welcome.ts', {
    'expo-router': {
      router: { push: (x) => pushes.push(x) },
      useFocusEffect: (run) => {
        const { focused } = world;
        React.useEffect(() => {
          if (!focused) return undefined;
          if (twice) run()?.();
          return run();
        }, [run, focused]);
      },
    },
    '@/lib/proplus/plus-welcome': { plusWelcomeStore: store },
  });
  const Probe = () => { usePlusWelcome({ ready: world.ready }); return null; };
  let n = 0;
  const r = await render(h(Probe, { n }));
  return {
    pushes, store,
    set: async (next) => { Object.assign(world, next); n += 1; await r.rerender(h(Probe, { n })); await r.act(settle); },
    wait: () => r.act(settle),
    unmount: () => r.unmount(),
  };
}

test('hook：前面で ready なら 1 回だけ開く。描き直し・前面に戻る・二重の effect・部品の作り直しで増えない', async () => {
  const kv = memoryKv();
  const v = await mountHook(kv, { twice: true });
  await v.wait();
  assert.deepEqual(v.pushes, ['/proplus/welcome']);
  await v.set({});
  await v.set({ focused: false });
  await v.set({ focused: true });
  await v.set({ ready: false });
  await v.set({ ready: true });
  await v.unmount();
  const again = await mountHook(kv, { store: v.store });
  await again.wait();
  assert.deepEqual([v.pushes.length, again.pushes.length, kv.writes.length], [1, 0, 1]);
});

test('hook：ready でない間・前面でない間は読みもしない', async () => {
  const kv = memoryKv();
  const pushes = [];
  const { usePlusWelcome } = load('hooks/use-plus-welcome.ts', {
    'expo-router': { router: { push: (x) => pushes.push(x) }, useFocusEffect: (run) => React.useEffect(() => run(), [run]) },
    '@/lib/proplus/plus-welcome': { plusWelcomeStore: W.createPlusWelcomeStore(kv) },
  });
  const r = await render(h(() => { usePlusWelcome({ ready: false }); return null; }));
  await r.act(settle);
  const behind = load('hooks/use-plus-welcome.ts', {
    'expo-router': { router: { push: (x) => pushes.push(x) }, useFocusEffect: () => {} },
    '@/lib/proplus/plus-welcome': { plusWelcomeStore: W.createPlusWelcomeStore(kv) },
  });
  const back = await render(h(() => { behind.usePlusWelcome({ ready: true }); return null; }));
  await back.act(settle);
  assert.deepEqual([kv.reads, kv.writes, pushes], [0, [], []]);
});

test('hook：読み書きの間に離れたら開かず、次に前面へ来た時に 1 回開く', async () => {
  for (const op of ['get', 'set']) {
    const kv = memoryKv();
    const wait = gate();
    kv.hold[op] = wait.promise;
    const v = await mountHook(kv);
    await v.set({ focused: false });
    wait.open();
    await v.wait();
    assert.deepEqual(v.pushes, [], op);
    await v.set({ focused: true });
    assert.deepEqual(v.pushes, ['/proplus/welcome'], op);
    await v.set({ focused: false });
    await v.set({ focused: true });
    assert.equal(v.pushes.length, 1, op);
  }
});

test('hook：印が書けない時は開かない', async () => {
  const kv = memoryKv();
  kv.fail.add('set');
  const v = await mountHook(kv);
  await v.wait();
  assert.deepEqual(v.pushes, []);
});

const TRIP = { id: 7, name: 'ソウル' };
const view = (over = {}) => W.buildPlusWelcome({ access: 'full', trip: TRIP, itineraryOpen: true, t, ...over });

test('画面の中身：門の開閉で、しおりの行の文と行き先が替わる。行き先は 3 つ', () => {
  const open = view();
  assert.equal(open.kind, 'ready');
  assert.equal(open.body, t('proplus.welcome.body', { name: 'ソウル' }));
  assert.deepEqual(open.rows.map((r) => r.href), [
    { pathname: '/proplus/import', params: { tripId: '7' } },
    { pathname: '/proplus/lists', params: { kind: 'packing', scope: 'trip', tripId: '7' } },
    { pathname: '/proplus/lists', params: { kind: 'shopping', scope: 'trip', tripId: '7' } },
  ]);
  assert.equal(open.rows[0].sub, t('proplus.welcome.schedule.paste'));
  const closed = view({ itineraryOpen: false });
  assert.deepEqual(closed.rows[0].href, { pathname: '/proplus/schedule', params: { tripId: '7' } });
  assert.equal(closed.rows[0].sub, t('proplus.welcome.schedule.manual'));
  assert.deepEqual(closed.rows.slice(1), open.rows.slice(1));
  assert.equal(open.more.text, ['proplus.feature.map.title', 'proplus.reminders.title', 'proplus.notes.title', 'proplus.attachments.title']
    .map((k) => t(k)).reduce((a, b) => t('proplus.ui.listJoin', { a, b })));
  for (const r of open.rows) assert.ok(r.a11y.includes(r.title) && r.a11y.includes(r.sub));
});

test('画面の中身：直に開いた時、full でなければ案内・旅行が無ければ旅行の道', () => {
  for (const access of ['hidden', 'upsell', 'read_only']) assert.equal(view({ access }).kind, 'denied');
  assert.equal(view({ trip: null }).kind, 'noTrip');
});

test('画面：行は行き先へ・2 つのボタンは旅行タブへ', async () => {
  const calls = [];
  const press = new Map();
  const button = ({ title, onPress }) => { press.set(title, onPress); return h('button', null, title); };
  const world = { access: 'full', trip: TRIP };
  const icons = [];
  const Screen = load('app/proplus/welcome.tsx', {
    // 行の四角は、行き先の機能の色とアイコン
    '@/components/domain/ColorIcon': { ColorIcon: (props) => { icons.push(props); return null; } },
    '@/components/domain/feature-icons': featureIcons,
    'expo-router': { router: { navigate: (x) => calls.push(['navigate', x]) } },
    'expo-symbols': { SymbolView: () => null },
    'react-native': {
      ScrollView: host('scroll'), View: host('view'), StyleSheet: { create: (o) => o },
      Pressable: ({ children, onPress, accessibilityLabel }) => { press.set(accessibilityLabel, onPress); return h('btn', null, typeof children === 'function' ? children({ pressed: false }) : children); },
    },
    '@/components/navigation/open-tab': { openTab: (x) => calls.push(['openTab', x]) },
    '@/components/proplus/no-trip-guide': { NoTripGuide: () => h('guide', null, '(旅行なし)') },
    '@/components/proplus/proplus-ui': { AccessNotice: ({ access }) => h('notice', null, `(案内 ${access})`), pp: {} },
    '@/components/themed-text': { ThemedText: host('text') },
    '@/components/ui/GhostButton': { GhostButton: button },
    '@/components/ui/PrimaryButton': { PrimaryButton: button },
    '@/config/itinerary-gate': { ITINERARY_GATE_OPEN: false },
    '@/hooks/use-proplus': { useProPlusAccess: () => world.access },
    '@/i18n': { useT: () => t },
    '@/lib/proplus/plus-welcome-core': W,
    '@/lib/proplus/screen-flow-core': { internalHref },
    '@/stores/trip-store': { useTripStore: (pick) => pick({ activeTrip: world.trip }) },
    '@/theme/tokens': tokens,
  }).default;
  const r = await render(h(Screen, { n: 0 }));
  const shown = view({ itineraryOpen: false });
  assert.deepEqual(
    icons.slice(0, shown.rows.length).map((i) => [i.name, i.background, i.size]),
    shown.rows.map((row) => [featureIcons.FEATURE_ICONS[row.key], tokens.featureColor[row.key].strong, 44]),
  );
  assert.deepEqual(shown.rows.map((row) => row.key), ['schedule', 'packing', 'shopping']);
  for (const row of shown.rows) await r.act(() => press.get(row.a11y)());
  await r.act(() => press.get(shown.open)());
  await r.act(() => press.get(shown.later)());
  assert.deepEqual(calls, [...shown.rows.map((row) => ['navigate', row.href]), ['openTab', '/trip'], ['openTab', '/trip']]);
  assert.ok(r.text().includes(shown.tag) && r.text().includes(shown.more.text));
  world.access = 'upsell';
  await r.rerender(h(Screen, { n: 1 }));
  assert.equal(r.text(), '(案内 upsell)');
  world.access = 'full';
  world.trip = null;
  await r.rerender(h(Screen, { n: 2 }));
  assert.equal(r.text(), '(旅行なし)');
});

test('旅程の門は、読み取りの hook の GATE_OPEN と同じ式', () => {
  const expression = (path, name) => new RegExp(`const ${name} = ([^;]+);`).exec(readFileSync(path, 'utf8'))?.[1];
  const hook = expression('src/hooks/use-itinerary-import.ts', 'GATE_OPEN');
  assert.equal(hook, 'SHOW_ITINERARY_IMPORT || DEV_PRO_PLUS_PREVIEW || PRO_PLUS_QA');
  assert.equal(expression('src/config/itinerary-gate.ts', 'ITINERARY_GATE_OPEN'), hook);
});

// ─── リマインダーの追加に渡す eventId ─────────────────────────────────────

const EVENT = (id, over = {}) => ({ id, tripId: 1, title: `予定${id}`, startsLocal: '2026-12-28T10:00', tz: 'Asia/Tokyo', allDay: false, deletedAt: null, ...over });
const EVENTS = [EVENT('a'), EVENT('other', { tripId: 2 }), EVENT('gone', { deletedAt: '2026-12-01T00:00:00.000Z' }), EVENT('day', { allDay: true })];
const DEFAULTS = { todayYmd: '2026-12-01', deviceTz: 'UTC' };
const draft = (eventId, events = EVENTS) => R.newReminderDraft({ state: { events }, tripId: 1, defaults: DEFAULTS, ...(eventId === undefined ? {} : { eventId }) });

test('eventId：その旅行の生きている終日でない予定は、対象・題・30 分前の形', () => {
  const d = draft('a');
  assert.deepEqual([d.targetType, d.targetId, d.title, d.trigger, d.amountText, d.unit], ['event', 'a', '予定a', 'relative', R.DEFAULT_RELATIVE_AMOUNT_TEXT, 'minute']);
  assert.deepEqual({ ...d, title: '', targetId: null }, draft(undefined));
});

test('eventId：別の旅行・消えた・終日・配列・空・無しは、今の初めの形と同じ', () => {
  const plain = draft(undefined);
  for (const bad of ['other', 'gone', 'day', 'nothing', ['a'], ['a', 'a'], '', null, 1]) assert.deepEqual(draft(bad), plain, JSON.stringify(bad));
  assert.deepEqual([plain.title, plain.targetId], ['', null]);
  assert.equal(draft('day', [EVENT('day', { allDay: true })]).trigger, 'absolute');
});

test('eventId：題は上限をコードポイントで切る', () => {
  const max = PROPLUS_LIMITS.reminderTitleMax;
  const long = '𠮷'.repeat(max + 5);
  const d = draft('a', [EVENT('a', { title: long })]);
  assert.equal(d.title, '𠮷'.repeat(max));
  assert.equal(R.checkReminderDraft(d, { state: { events: [EVENT('a')], listItems: [] }, tripId: 1 }).canSave, true);
});
