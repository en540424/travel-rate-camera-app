/**
 * PP-09-A：取り込みの画面を、本物の hook と模擬の中継で実行する（通信しない）。保存の部品へ直接つながらないことの静的な確かめ。
 * 公開フラグが偽の Build で「貼り付けて追加」が変わらないことは `import-screen.test.mjs` が本物の hook で固定する。
 */
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

register('./ts-resolve-hook.mjs', import.meta.url);
const { findAll, loadExports, mountScreen, readSource, textOf } = await import('./schedule-screen-harness.mjs');
const { readSource: readRepo, stripComments } = await import('./proplus-static-sources.mjs');
const { seeded, clock } = await import('./proplus-v2-fixtures.mjs');
const real = {};
for (const [name, path] of Object.entries({
  S: './import-screen-core.ts', C: './import-core.ts', Common: './edit-screen-common-core.ts', Events: './events-screen-core.ts', Opened: './opened-trip-core.ts',
  Flow: './screen-flow-core.ts', TripEvents: './trip-events-core.ts', Screen: './itinerary-screen-core.ts', Draft: './itinerary-draft-core.ts', Read: './itinerary-read-core.ts',
  Store: './proplus-store-core.ts', Mock: '../ai/ai-gateway-mock.ts',
})) real[name] = await import(path);
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator } = await import('../../i18n/i18n-core.ts');
const t = createTranslator(DICTIONARIES, 'ja');
const tick = async () => { for (let i = 0; i < 5; i += 1) await new Promise((r) => setImmediate(r)); };

const SRC = readSource(new URL('../../app/proplus/import.tsx', import.meta.url));
const HOOK = readSource(new URL('../../hooks/use-itinerary-import.ts', import.meta.url));
const EXPANDED = `${SRC.replace('export default function ImportScreen', 'function ImportScreen')}
export default function Expanded() { const el = ImportScreen(); return el.type(el.props); }
`;
const TEXT = '12/10 10:00 羽田空港に集合\n12/10 12:30 寿司を食べる';
const names = (...n) => Object.fromEntries(n.map((x) => [x, x]));

function screen(o = {}) {
  const runs = [];
  const sent = [];
  const counts = { quota: 0, consentRead: 0 };
  const mock = real.Mock.createMockGateway(o.mock ?? {});
  const gateway = {
    async getQuota() { counts.quota += 1; return o.quota ? o.quota() : mock.getQuota(); },
    async extractItinerary(req, key) { sent.push({ req, key }); return o.extract ? o.extract(req, key, mock) : mock.extractItinerary(req, key); },
  };
  let consented = o.consented ?? true;
  const flags = { SHOW_ITINERARY_IMPORT: false, DEV_PRO_PLUS_PREVIEW: true, PRO_PLUS_QA: false, ...o.flags };
  const state = {
    params: {}, access: 'full', busy: false, errors: [], deviceTz: 'Asia/Tokyo', nowMs: 1_000_000, data: { events: [], places: [] },
    activeTrip: { id: 1, name: '旅', started_at: '2026-12-08T00:00:00', ended_at: '2026-12-31T00:00:00' },
  };
  state.requireOverrides = {
    '@/hooks/use-discard-guard': { useDiscardGuard: (active, keys) => { state.guard = { active, keys }; } },
    'react-native': { ...names('ScrollView', 'View', 'Switch'), Alert: { alert: () => {} } },
    '@/components/proplus/map-link-paste-button': names('MapLinkPasteButton'),
    '@/components/proplus/itinerary-read-panel': names('ItineraryReadPanel'),
    '@/components/proplus/itinerary-review': names('ItineraryReview'),
    '@/components/proplus/proplus-ui': { ...names('AccessNotice', 'Chip', 'Notice'), pp: { h2: 'h2', muted: 'muted', error: 'error' }, joinSubParts: (p) => p.filter(Boolean).join('・') },
    '@/components/ui/FormInput': names('FormInput'),
    '@/components/ui/KeyboardDoneBar': names('KeyboardDoneBar'),
    '@/hooks/use-proplus': { useProPlusAccess: () => state.access, useProPlusData: () => ({ data: state.data, loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false }) },
    '@/hooks/use-apply-flow': { useApplyFlow: () => ({ busy: state.busy, errors: state.errors, deleting: false, run: (op, opts) => runs.push({ op, opts }) }) },
    '@/lib/proplus/edit-screen-common-core': real.Common,
    '@/lib/proplus/events-screen-core': real.Events,
    '@/lib/proplus/import-core': real.C,
    '@/lib/proplus/import-screen-core': real.S,
    '@/lib/proplus/itinerary-screen-core': real.Screen,
    '@/lib/proplus/opened-trip-core': real.Opened,
    '@/lib/proplus/screen-flow-core': real.Flow,
    '@/lib/proplus/trip-events-core': real.TripEvents,
  };
  state.extendRequire = (map) => ({
    '@/hooks/use-itinerary-import': loadExports(HOOK, {
      ...map,
      '@/config/feature-flags': flags,
      '@/lib/ai/ai-gateway-client': { getAiGateway: () => gateway },
      '@/lib/ai/ai-itinerary-consent': {
        hasAiItineraryConsent: async () => { counts.consentRead += 1; return consented; },
        saveAiItineraryConsent: async () => { if (o.saveFails) return false; consented = true; return true; },
      },
      '@/lib/proplus/itinerary-draft-core': real.Draft,
      '@/lib/proplus/itinerary-read-core': real.Read,
      '@/lib/proplus/itinerary-screen-core': real.Screen,
      '@/lib/proplus/proplus-store-core': real.Store,
    }),
  });
  const m = mountScreen(EXPANDED, state);
  const v = {
    state, runs, sent, counts, m,
    tree: () => m.render(),
    panel: () => findAll(m.render(), 'ItineraryReadPanel')[0]?.props.itinerary,
    review: () => findAll(m.render(), 'ItineraryReview')[0]?.props,
    input: () => findAll(m.render(), 'FormInput')[0],
    paste: (text) => findAll(m.render(), 'MapLinkPasteButton')[0].props.onPaste(text),
    async settle() { m.render(); await tick(); m.render(); },
    async read() { await v.panel().read(); await v.settle(); },
  };
  return v;
}
/** 貼って、照会が返るまで待つ */
async function ready(o, text = TEXT) {
  const s = screen(o);
  s.tree();
  s.paste(text);
  await s.settle();
  return s;
}

test('開いただけ・リンクだけの貼り付けでは、残量も同意も照会しない', async () => {
  const s = screen();
  await s.settle();
  s.paste('寿司A\nhttps://maps.app.goo.gl/AbC123');
  await s.settle();
  assert.deepEqual([s.counts.quota, s.counts.consentRead, s.sent.length], [0, 0, 0]);
  assert.equal(s.panel().readView.show, false);
});

test('旅程の文：貼っただけでは送らない。欄に残し、読み取りを出す', async () => {
  const s = await ready();
  assert.deepEqual([s.counts.quota, s.sent.length], [1, 0]);
  assert.equal(s.input().props.value, TEXT);
  assert.deepEqual([s.panel().readView.show, s.panel().readView.enabled, s.panel().readView.remaining], [true, true, 100]);
});

test('読み取り：確認の画面になる。送る中身は行と言語と旅行の日付だけ', async () => {
  const s = await ready();
  await s.read();
  assert.equal(s.sent.length, 1);
  assert.deepEqual(s.sent[0].req, { lines: TEXT.split('\n'), lang: 'ja', trip: { start: '2026-12-08', end: '2026-12-31' } });
  assert.equal(s.review().view.count, 2);
  assert.equal(findAll(s.tree(), 'FormInput').length, 0, '「貼り付けて追加」の欄は出さない');
  assert.deepEqual(s.state.guard, { active: true, keys: { title: 'proplus.import.leave.title', body: 'proplus.import.leave.body' } });
  assert.equal(s.runs.length, 0, '自動では保存しない');
});

test('追加：1 回の flow.run・開いた時の旅行へ。時刻帯を確かめる前は保存しない', async () => {
  const s = await ready();
  await s.read();
  s.review().onAdd();
  assert.equal(s.runs.length, 0);
  s.review().itinerary.change((x, c) => real.Screen.pressItineraryZoneOk(x, c));
  // 使用中の旅行が替わっても、開いた時の旅行へ
  s.state.activeTrip = { id: 2, name: '次', started_at: '2027-01-01T00:00:00', ended_at: null };
  s.state.openedRows = { 1: { id: 1, name: '旅', ended: false, started_at: '2026-12-08T00:00:00', ended_at: '2026-12-31T00:00:00' } };
  s.review().onAdd();
  assert.equal(s.runs.length, 1);
  assert.deepEqual(s.runs[0].opts, { leaveOnSuccess: true, requireTripId: 1 });
  const r = s.runs[0].op(seeded().s, { ...clock(), t });
  assert.equal(r.ok, true);
  assert.equal(r.value.events, 2);
});

test('追加：途中で Pro+ が失効したら保存せず、下書きは残す', async () => {
  const s = await ready();
  await s.read();
  s.review().itinerary.change((x, c) => real.Screen.pressItineraryZoneOk(x, c));
  s.state.access = 'read_only';
  assert.equal(s.review().editable, false);
  s.review().onAdd();
  assert.equal(s.runs.length, 0);
  assert.equal(s.review().view.count, 2);
});

test('同意：していなければ送らず欄を開く。同意して読み取る・記録できなければ送らない', async () => {
  const s = await ready({ consented: false });
  await s.read();
  assert.deepEqual([s.sent.length, s.panel().screen.consentOpen], [0, true]);
  assert.equal(await s.panel().agree(), true);
  await s.settle();
  assert.equal(s.sent.length, 1);
  const f = await ready({ consented: false, saveFails: true });
  await f.read();
  assert.equal(await f.panel().agree(), false);
  await f.settle();
  assert.equal(f.sent.length, 0);
});

test('二重押し：同じ描画の中で 2 回押しても 1 回だけ送る', async () => {
  const s = await ready();
  const p = s.panel();
  await Promise.all([p.read(), p.read()]);
  assert.equal(s.sent.length, 1);
});

test('画面を離れた後に届いた答えは捨てる', async () => {
  let finish;
  const s = await ready({ extract: (req, key, mock) => new Promise((r) => { finish = () => r(mock.extractItinerary(req, key)); }) });
  const running = s.panel().read();
  await tick();
  s.m.unmount();
  finish();
  await running;
  assert.equal(s.review(), undefined);
});

test('送っている間は欄に触れない。打ち替えても、下書きは送った行から作る', async () => {
  let finish;
  const s = await ready({ extract: (req, key, mock) => new Promise((r) => { finish = () => r(mock.extractItinerary(req, key)); }) });
  const running = s.panel().read();
  await tick();
  assert.equal(s.input().props.editable, false);
  assert.equal(findAll(s.tree(), 'MapLinkPasteButton').length, 0);
  s.input().props.onChangeText('12/20 08:00 別の文');
  finish();
  await running;
  await s.settle();
  assert.equal(s.review().view.count, 2);
  assert.equal(s.review().itinerary.screen.held, '12/20 08:00 別の文');
});

test('通信の失敗：文は残り、同じ本文の再送は同じキー。残量を取り直す', async () => {
  let n = 0;
  const s = await ready({ extract: (req, key, mock) => { n += 1; return n === 1 ? { ok: false, code: 'offline' } : mock.extractItinerary(req, key); } });
  await s.read();
  assert.equal(s.panel().screen.message.notice, 'offline');
  assert.equal(s.input().props.value, TEXT);
  assert.equal(s.counts.quota, 2);
  await s.read();
  assert.equal(s.sent[1].key, s.sent[0].key);
  assert.equal(s.review().view.count, 2);
});

test('中継が旅程を扱わない：読み取りを出さず、貼った文は「貼り付けて追加」へ返す', async () => {
  const s = await ready({ quota: () => ({ ok: true, quota: { textRemaining: 5 }, services: { text: true, voice: true } }) });
  assert.equal(s.panel().readView.show, false);
  assert.equal(s.panel().screen.held, null);
});

test('残量の照会に失敗：知らせて、押し直すまで繰り返さない', async () => {
  const s = await ready({ quota: () => ({ ok: false, code: 'offline' }) });
  await s.settle();
  await s.settle();
  assert.equal(s.counts.quota, 1);
  assert.equal(s.panel().quotaFailure.notice, 'offline');
  s.panel().retryQuota();
  await s.settle();
  assert.equal(s.counts.quota, 2);
});

test('公開の門が閉じた Build：旅程の文を貼っても、照会も同意の読み取りもしない', async () => {
  const s = await ready({ flags: { DEV_PRO_PLUS_PREVIEW: false } });
  assert.deepEqual([s.counts.quota, s.counts.consentRead, s.sent.length], [0, 0, 0]);
  assert.equal(s.panel().readView.show, false);
  assert.equal(s.panel().screen.held, null);
});

// ─── 部品を描く ───────────────────────────────────────────────────────────────

const pureReact = { useState: (v) => [v, () => {}], useCallback: (f) => f };
const part = (file, extra) => loadExports(readSource(new URL(`../../components/proplus/${file}`, import.meta.url)), {
  react: { ...pureReact, memo: (c) => c },
  'react-native': { ...names('View', 'Pressable', 'Switch'), StyleSheet: { create: (x) => x }, Keyboard: { dismiss() {} }, Alert: { alert() {} } },
  'expo-router': { router: { push() {} } },
  '@/components/proplus/proplus-ui': { ...names('Chip', 'Notice'), pp: { h2: 'h2', muted: 'muted', warn: 'warn', error: 'error' }, joinSubParts: (p) => p.filter(Boolean).join('・') },
  '@/components/themed-text': names('ThemedText'),
  '@/components/ui/FormInput': names('FormInput'),
  '@/components/ui/GhostButton': names('GhostButton'),
  '@/components/ui/PrimaryButton': names('PrimaryButton'),
  '@/components/ui/SecondaryButton': names('SecondaryButton'),
  '@/components/ui/SectionCard': names('SectionCard'),
  '@/i18n': { useT: () => t, useAppLanguage: () => 'ja' },
  '@/i18n/region-format': { REGION_FORMAT: { clock: '24h' } },
  '@/i18n/weekday-keys': weekday,
  '@/lib/proplus/itinerary-screen-core': real.Screen,
  '@/lib/proplus/trip-events-core': real.TripEvents,
  '@/utils/locale-date-core': localeDate,
  '@/theme/tokens': tokens,
  ...extra,
});
const weekday = await import('../../i18n/weekday-keys.ts');
const localeDate = await import('../../utils/locale-date-core.ts');
const tokens = await import('../../theme/tokens.ts');
const titles = (tree) => ['PrimaryButton', 'SecondaryButton', 'GhostButton'].flatMap((type) => findAll(tree, type).map((n) => n.props.title));

test('確認の画面の部品：件数・時刻帯の確かめ・追加の件数と押せる条件', async () => {
  const s = await ready();
  await s.read();
  const { ItineraryReview } = part('itinerary-review.tsx', { '@/components/proplus/itinerary-read-panel': names('ItineraryReadPanel'), '@/components/proplus/itinerary-row': names('ItineraryRowView') });
  const props = s.review();
  const tree = ItineraryReview(props);
  const texts = findAll(tree, 'ThemedText').map(textOf);
  assert.ok(texts.includes(t('proplus.itinerary.result', { count: 2 })));
  assert.ok(texts.includes(t('proplus.itinerary.aiNote')));
  assert.ok(titles(tree).includes(t('proplus.itinerary.tz.confirm')));
  const add = () => findAll(ItineraryReview(s.review()), 'PrimaryButton')[0].props;
  assert.equal(add().title, t('proplus.import.save', { count: 2 }));
  assert.equal(add().disabled, true);
  props.itinerary.change((x, c) => real.Screen.pressItineraryZoneOk(x, c));
  assert.equal(add().disabled, false);
  assert.equal(findAll(ItineraryReview({ ...s.review(), busy: true }), 'PrimaryButton')[0].props.disabled, true);
});

test('1 行の部品：時刻のある行に時刻帯・元の行・選ぶと直すは別の部品', async () => {
  const s = await ready();
  await s.read();
  const { ItineraryRowView } = part('itinerary-row.tsx');
  const row = s.review().view.groups[0].rows[0];
  const calls = [];
  const tree = ItineraryRowView({ row, buffer: null, places: null, tripId: 1, deviceTz: 'Asia/Tokyo', previousTz: undefined, editable: true, keyboardBarId: 'k', onToggle: () => calls.push('edit'), onSelect: () => calls.push('select'), change: () => {} });
  const all = findAll(tree, 'ThemedText').map(textOf).join('\n');
  assert.ok(all.includes('Asia/Tokyo'));
  assert.ok(all.includes('1  12/10 10:00 羽田空港に集合'));
  const [check, body] = findAll(tree, 'Pressable');
  assert.equal(check.props.accessibilityRole, 'checkbox');
  assert.deepEqual(check.props.accessibilityState, { checked: true, disabled: false });
  assert.equal(findAll(check, 'Pressable').length, 1, '入れ子にしない');
  check.props.onPress();
  body.props.onPress();
  assert.deepEqual(calls, ['select', 'edit']);
});

test('読み取りの欄の部品：使う枠・残り・同意の文・知らせと道', async () => {
  const s = await ready({ consented: false });
  const { ItineraryReadPanel } = part('itinerary-read-panel.tsx');
  const draw = () => ItineraryReadPanel({ itinerary: s.panel(), tripId: 1 });
  assert.ok(titles(draw()).includes(t('proplus.itinerary.read')));
  assert.ok(findAll(draw(), 'ThemedText').map(textOf).includes(t('proplus.itinerary.cost', { units: 2, count: 100 })));
  await s.read();
  assert.ok(titles(draw()).includes(t('proplus.itinerary.consent.agree')));
  assert.ok(findAll(draw(), 'ThemedText').map(textOf).includes(t('proplus.itinerary.consent.body', { app: t('app.name') })));
  const e = await ready({ extract: () => ({ ok: false, code: 'not_entitled' }) });
  await e.read();
  const tree = ItineraryReadPanel({ itinerary: e.panel(), tripId: 1 });
  assert.deepEqual(findAll(tree, 'Notice').map(textOf), [t('proplus.itinerary.error.proPlus')]);
  assert.ok(titles(tree).includes(t('plan.restore')));
  assert.ok(titles(tree).includes(t('proplus.schedule.add')));
});

// ─── 静的な確かめ（§5-1） ─────────────────────────────────────────────────────

test('読み取り・通信・確認のファイルは、保存の部品へ直接つながらない。端末に保存せず、ログを出さない', () => {
  const files = [
    'src/hooks/use-itinerary-import.ts', 'src/lib/proplus/itinerary-screen-core.ts', 'src/components/proplus/itinerary-read-panel.tsx',
    'src/components/proplus/itinerary-review.tsx', 'src/components/proplus/itinerary-row.tsx',
  ];
  for (const f of files) {
    const code = stripComments(readRepo(f));
    const valueImports = [...code.matchAll(/^import (?!type\b)[\s\S]*?from '([^']+)';/gm)].map((m) => m[1]);
    for (const from of valueImports) assert.equal(/use-apply-flow|\/stores\/|use-proplus|import-core|proplus-v2-ops|async-storage|expo-sqlite|expo-file-system|secure-store/.test(from), false, `${f} ${from}`);
    assert.equal(/\bapply\s*\(|buildImportOp|\.run\(|AsyncStorage|localStorage|console\.|\bfetch\b|getStringAsync/.test(code), false, f);
    assert.equal(/#[0-9a-fA-F]{3,8}\b/.test(code), false, `${f} 色の直書き`);
  }
  // 保存の部品を知るのは画面だけ
  assert.match(stripComments(readRepo('src/app/proplus/import.tsx')), /flow\.run\(buildImportOp\(\{ tripId, drafts, tripRange: itinerary\.tripRange \}\)/);
});

test('二重押しの 2 回目が、送っている最中の表示を消さない', async () => {
  let finish;
  const s = await ready({ extract: (req, key, mock) => new Promise((r) => { finish = () => r(mock.extractItinerary(req, key)); }) });
  const p = s.panel();
  const first = p.read();
  await p.read();
  await tick();
  assert.equal(s.panel().reading, true);
  assert.equal(s.input().props.editable, false);
  finish();
  await first;
  assert.equal(s.sent.length, 1);
});

const reviewPart = () => part('itinerary-review.tsx', { '@/components/proplus/itinerary-read-panel': names('ItineraryReadPanel'), '@/components/proplus/itinerary-row': names('ItineraryRowView') }).ItineraryReview;
const TEXT3 = `${TEXT}\n12/11 09:00 朝食`;
/** 1 回目は 2 件だけ読めて「続きがある」と答える中継 */
const partial = (lastLine, then) => {
  let n = 0;
  return async (req, key, mock) => {
    n += 1;
    const r = await mock.extractItinerary(req, key);
    if (n > 1) return then ? then(r) : r;
    return { ...r, body: { ...r.body, items: r.body.items.slice(0, 2), more: true, last_line: lastLine } };
  };
};
const zoneOk = (s) => s.review().itinerary.change((x, c) => real.Screen.pressItineraryZoneOk(x, c));

test('続きを読み取っている間は追加しない（答えと回数を失わない）', async () => {
  let finish;
  const s = await ready({ extract: partial(2, (r) => new Promise((done) => { finish = () => done(r); })) }, TEXT3);
  await s.read();
  zoneOk(s);
  const ItineraryReview = reviewPart();
  s.review().itinerary.change((x) => real.Screen.loadItineraryContinuation(x));
  const running = s.review().itinerary.read();
  await tick();
  assert.equal(findAll(ItineraryReview(s.review()), 'PrimaryButton')[0].props.disabled, true);
  s.review().onAdd();
  assert.equal(s.runs.length, 0);
  finish();
  await running;
  await s.settle();
  zoneOk(s);
  s.review().onAdd();
  assert.equal(s.runs.length, 1);
});

test('保存の途中は読み取りを送らない・同意して読み取るも送らない', async () => {
  const s = await ready({ extract: partial(2) }, TEXT3);
  await s.read();
  s.review().itinerary.change((x) => real.Screen.loadItineraryContinuation(x));
  s.state.busy = true;
  assert.equal(s.review().itinerary.readView.enabled, false);
  await s.review().itinerary.read();
  await s.review().itinerary.agree();
  assert.equal(s.sent.length, 1);
});

test('確認の画面の部品：続きのボタン（消した後も）・残りを読めていない行・予定にしなかった行・読めなかった件数', async () => {
  const s = await ready({ extract: partial(2) }, TEXT3);
  await s.read();
  const ItineraryReview = reviewPart();
  const loadButton = () => findAll(ItineraryReview(s.review()), 'SecondaryButton').find((b) => b.props.title === t('proplus.itinerary.continueLoad'));
  assert.ok(loadButton());
  loadButton().props.onPress();
  assert.equal(loadButton(), undefined);
  s.review().itinerary.input({ kind: 'type', text: '' });
  assert.ok(loadButton(), '全部消した後も出る');
  loadButton().props.onPress();
  assert.ok(s.review().itinerary.screen.held.includes('朝食'));

  const u = await ready({ extract: partial(null) }, TEXT3);
  await u.read();
  const view = u.review();
  const drawn = ItineraryReview({ ...view, view: { ...view.view, unused: [{ rootTextId: 't1', line: 9, text: '持ち物：傘' }], review: { ...view.view.review, dropped: 3 } } });
  const notices = findAll(drawn, 'Notice').map((n) => textOf(n));
  assert.ok(notices.includes(t('proplus.itinerary.incomplete')));
  assert.ok(notices.includes(t('proplus.itinerary.dropped', { count: 3 })));
  const texts = findAll(drawn, 'ThemedText').map(textOf);
  assert.ok(texts.includes('2  12/10 12:30 寿司を食べる'));
  assert.ok(texts.includes('9  持ち物：傘'));
  assert.equal(findAll(drawn, 'SecondaryButton').some((b) => b.props.title === t('proplus.itinerary.continueLoad')), false);
});

test('1 行の部品：形の合わない時刻を反映しても、落ちずに打った文字を出す', async () => {
  const s = await ready();
  await s.read();
  const { ItineraryRowView } = part('itinerary-row.tsx');
  const row = s.review().view.groups[0].rows[0];
  for (const [time, endTime] of [['9時', ''], ['25:99', ''], ['9:00', ''], ['10:00', 'よる'], ['', '']]) {
    const tree = ItineraryRowView({ row: { ...row, time, endTime }, buffer: null, places: null, tripId: 1, deviceTz: 'Asia/Tokyo', previousTz: undefined, editable: true, keyboardBarId: 'k', onToggle() {}, onSelect() {}, change() {} });
    const all = findAll(tree, 'ThemedText').map(textOf).join('\n');
    assert.equal(/NaN|undefined|Invalid/.test(all), false, `${time} ${endTime} ${all}`);
    for (const v of [time, endTime]) if (v !== '') assert.ok(all.includes(v), `${v}: ${all}`);
  }
});
