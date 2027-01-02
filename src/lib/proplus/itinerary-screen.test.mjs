import { readFileSync } from 'node:fs';
/**
 * PP-09-A：取り込みの画面を、本物の hook と模擬の中継で実行する（通信しない）。保存の部品へ直接つながらないことの静的な確かめ。
 * 公開フラグが偽の Build で「貼り付けて追加」が変わらないことは `import-screen.test.mjs` が本物の hook で固定する。
 */
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

register('./ts-resolve-hook.mjs', import.meta.url);
const { findAll, loadExports, mountScreen, ProPlusErrorStub, readSource, textOf } = await import('./schedule-screen-harness.mjs');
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
  const counts = { quota: 0, consentRead: 0, gateway: 0 };
  const mock = real.Mock.createMockGateway(o.mock ?? {});
  const gateway = {
    async getQuota() { counts.quota += 1; return o.quota ? o.quota() : mock.getQuota(); },
    async extractItinerary(req, key) { sent.push({ req, key }); return o.extract ? o.extract(req, key, mock) : mock.extractItinerary(req, key); },
  };
  let consented = o.consented ?? true;
  const flags = { SHOW_ITINERARY_IMPORT: false, DEV_PRO_PLUS_PREVIEW: true, PRO_PLUS_QA: false, ...o.flags };
  const appSubs = new Set();
  const AppState = { addEventListener: (_type, fn) => { appSubs.add(fn); return { remove: () => appSubs.delete(fn) }; } };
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
    '@/components/proplus/proplus-ui': { ProPlusError: ProPlusErrorStub, ...names('AccessNotice', 'Chip', 'Notice'), pp: { h2: 'h2', muted: 'muted', error: 'error' }, joinSubParts: (p) => p.filter(Boolean).join('・') },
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
      'react-native': { AppState },
      '@/config/feature-flags': flags,
      '@/lib/ai/ai-gateway-client': { getAiGateway: () => { counts.gateway += 1; return gateway; } },
      '@/lib/ai/ai-itinerary-consent': {
        hasAiItineraryConsent: async () => { counts.consentRead += 1; await o.consentHold?.(counts.consentRead); const now = consented; o.afterConsentRead?.(() => { consented = false; }, counts.consentRead); return now; },
        saveAiItineraryConsent: async () => { if (o.saveFails) return false; consented = true; return true; },
      },
      '@/lib/proplus/itinerary-draft-core': real.Draft,
      '@/lib/proplus/itinerary-read-core': real.Read,
      '@/lib/proplus/itinerary-screen-core': real.Screen,
      '@/lib/proplus/proplus-store-core': real.Store,
    }, { Date: class extends Date { static now() { return state.nowMs; } } }),
  });
  const m = mountScreen(EXPANDED, state);
  const v = {
    state, runs, sent, counts, m,
    foreground: async () => { for (const fn of [...appSubs]) fn('active'); await v.settle(); },
    back: async () => { m.focus(); await v.settle(); },
    subscribed: () => appSubs.size,
    revokeConsent: () => { consented = false; },
    tree: () => m.render(),
    panel: () => findAll(m.render(), 'ItineraryReadPanel')[0]?.props.itinerary,
    review: () => findAll(m.render(), 'ItineraryReview')[0]?.props,
    input: () => findAll(m.render(), 'FormInput')[0],
    paste: (text) => findAll(m.render(), 'MapLinkPasteButton')[0].props.onPaste(text),
    async settle() { for (let i = 0; i < 3; i += 1) { m.render(); await tick(); } m.render(); },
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
  s.state.nowMs += 1000;
  s.review().itinerary.change((x, c) => real.Screen.pressItineraryZoneOk(x, c));
  // 使用中の旅行が替わっても、開いた時の旅行へ
  s.state.activeTrip = { id: 2, name: '次', started_at: '2027-01-01T00:00:00', ended_at: null };
  s.state.openedRows = { 1: { id: 1, name: '旅', ended: false, started_at: '2026-12-08T00:00:00', ended_at: '2026-12-31T00:00:00' } };
  s.review().onAdd();
  assert.equal(s.runs.length, 1);
  assert.deepEqual(s.runs[0].opts, { leaveOnSuccess: true, requireTripId: 1, sharedItemId: null });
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

test('同意の前は通信を 1 つもしない（翻訳の画面の決定 S4）：入口は出て、使う回数だけを出す', async () => {
  const s = await ready({ consented: false });
  assert.deepEqual([s.counts.gateway, s.counts.quota, s.sent.length], [0, 0, 0]);
  assert.deepEqual([s.panel().readView.show, s.panel().readView.enabled, s.panel().readView.remaining, s.panel().readView.units], [true, true, null, 2]);
  s.input().props.onChangeText(`${TEXT}\n12/11 09:00 朝`);
  await s.settle();
  await s.read();
  assert.equal(s.panel().screen.consentOpen, true);
  s.panel().closeConsent();
  await s.settle();
  assert.deepEqual([s.counts.gateway, s.counts.quota, s.sent.length], [0, 0, 0]);
});

test('同意の後の照会は 1 回（打つたびに呼ばない）', async () => {
  const s = await ready();
  for (const more of ['a', 'ab', 'abc']) { s.input().props.onChangeText(`${TEXT}\n${more}`); await s.settle(); }
  assert.equal(s.counts.quota, 1);
});

test('照会の途中は「確認しています」', async () => {
  let finish;
  const s = await ready({ quota: () => new Promise((r) => { finish = r; }) });
  assert.equal(s.panel().checking, true);
  finish({ ok: true, quota: { textRemaining: 5 }, services: { itinerary: true }, region: { itinerary: 'available' } });
  await s.settle();
  assert.equal(s.panel().checking, false);
});

test('中継が旅程を扱わない：同意の後に分かる。知らせて、貼った文は残し、送らない', async () => {
  const quota = () => ({ ok: true, quota: { textRemaining: 5 }, services: { text: true, voice: true } });
  const s = await ready({ consented: false, quota });
  await s.read();
  assert.equal(await s.panel().agree(), true);
  await s.settle();
  assert.equal(s.sent.length, 0);
  assert.equal(s.panel().entranceNotice.notice, 'unavailable');
  assert.equal(s.panel().readView.show, false);
  assert.equal(s.input().props.value, TEXT);
});

test('同意の後に、地域の外・残り不足が分かる：§5-8 の文で知らせ、送らず、文は残す', async () => {
  for (const [over, notice] of [[{ region: { itinerary: 'unavailable' } }, 'region'], [{ quota: { textRemaining: 1 } }, 'quota_short']]) {
    const s = await ready({ consented: false, quota: () => ({ ok: true, quota: { textRemaining: 5 }, services: { itinerary: true }, region: { itinerary: 'available' }, ...over }) });
    await s.read();
    await s.panel().agree();
    await s.settle();
    assert.equal(s.sent.length, 0, notice);
    assert.equal(s.panel().screen.message.notice, notice);
    assert.equal(s.input().props.value, TEXT);
  }
});

test('同意の確認の途中に画面を離れたら送らない', async () => {
  const s = await ready({ consented: false });
  await s.read();
  const running = s.panel().agree();
  s.m.unmount();
  await running;
  await tick();
  assert.deepEqual([s.sent.length, s.counts.quota], [0, 0]);
  const late = await ready();
  const p = late.panel().read();
  late.m.unmount();
  await p;
  assert.equal(late.sent.length, 0);
});

test('結果を失った時も残りを取り直す', async () => {
  const s = await ready({ extract: () => ({ ok: false, code: 'already_processed', counted: true }) });
  await s.read();
  await s.settle();
  assert.equal(s.panel().screen.message.notice, 'result_lost');
  assert.equal(s.counts.quota, 2);
});

test('途中で使用中の旅行が替わり、旅行の行を読めない：理由ともう一度。行は開いた旅行を読み直す', async () => {
  const s = await ready();
  s.state.activeTrip = { id: 2, name: '次', started_at: null, ended_at: null };
  s.state.openedRows = { 1: 'failed' };
  await s.settle();
  assert.equal(s.panel().tripState, 'failed');
  assert.equal(s.panel().readView.enabled, false);
  s.state.openedRows = { 1: 'loading' };
  assert.equal(s.panel().tripState, 'loading');
  // もう一度：読む経路を 1 度外す（その描画では行を読まない）→ 戻して読み直す
  const reads = [];
  s.state.openedRows = new Proxy({ 1: 'failed' }, { get: (rows, id) => { reads.push(id); return rows[id]; } });
  s.tree();
  assert.ok(reads.includes('1'));
  s.panel().retryTripRead();
  reads.length = 0;
  s.tree();
  assert.deepEqual(reads, []);
  await new Promise((r) => setTimeout(r, 5));
  s.state.openedRows = { 1: { id: 1, name: '旅', ended: false, started_at: '2026-12-08T00:00:00', ended_at: '2026-12-31T00:00:00' } };
  await s.settle();
  assert.deepEqual([s.panel().tripState, s.panel().readView.enabled], [null, true]);
});

test('リンクを取り込んだ後に店名だけが届いても、確認の欄は消えない（入口が開いた Build）', async () => {
  const s = screen();
  s.tree();
  s.paste('https://maps.app.goo.gl/AbC123');
  s.paste('寿司A');
  await s.settle();
  assert.equal(s.panel().screen.held, null);
  assert.ok(findAll(s.tree(), 'FormInput').some((n) => n.props.label === t('proplus.place.name.label')));
});

test('読み取りの途中に戻る時は、回数を失い得る事を言う', async () => {
  let finish;
  const s = await ready({ extract: (req, key, mock) => new Promise((r) => { finish = () => r(mock.extractItinerary(req, key)); }) });
  const running = s.panel().read();
  await tick();
  s.tree();
  assert.equal(s.state.guard.keys.body, 'proplus.itinerary.leaveReading');
  finish();
  await running;
});

test('公開の門が閉じた Build：旅程の文を貼っても、照会も同意の読み取りもしない', async () => {
  const s = await ready({ flags: { DEV_PRO_PLUS_PREVIEW: false } });
  assert.deepEqual([s.counts.quota, s.counts.consentRead, s.sent.length], [0, 0, 0]);
  assert.equal(s.panel().readView.show, false);
  assert.equal(s.panel().screen.held, null);
});

test('閲覧のみ：貼る口を出さない。貼った後に Pro+ が切れたら、読み取りの口を閉じ、照会も送信もしない', async () => {
  const s = screen({ consented: false });
  s.tree();
  s.paste(TEXT);
  await s.settle();
  assert.equal(s.panel().readView.show, true);
  s.state.access = 'read_only';
  await s.settle();
  assert.equal(findAll(s.tree(), 'MapLinkPasteButton').length, 0);
  assert.equal(s.panel()?.readView.show ?? false, false);
  await s.panel()?.read();
  await s.panel()?.agree();
  await s.settle();
  assert.deepEqual([s.counts.quota, s.sent.length], [0, 0]);
});

// ─── 部品を描く ───────────────────────────────────────────────────────────────

const pureReact = { useState: (v) => [v, () => {}], useCallback: (f) => f };
const part = (file, extra) => loadExports(readSource(new URL(`../../components/proplus/${file}`, import.meta.url)), {
  react: { ...pureReact, memo: (c) => c },
  'react-native': { ...names('View', 'Pressable', 'Switch'), StyleSheet: { create: (x) => x }, Keyboard: { dismiss() {} }, Alert: { alert() {} } },
  'expo-router': { router: { push() {} } },
  '@/components/proplus/proplus-ui': { ProPlusError: ProPlusErrorStub, ...names('Chip', 'Notice', 'ProPlusResultAnnounce'), pp: { h2: 'h2', muted: 'muted', warn: 'warn', error: 'error' }, joinSubParts: (p) => p.filter(Boolean).join('・') },
  '@/components/themed-text': names('ThemedText'),
  '@/components/ui/FormInput': names('FormInput'),
  '@/components/ui/LineIcon': names('LineIcon'),
  '@/components/ui/GhostButton': names('GhostButton'),
  '@/components/ui/PrimaryButton': names('PrimaryButton'),
  '@/components/ui/SecondaryButton': names('SecondaryButton'),
  '@/components/ui/SectionCard': names('SectionCard'),
  '@/hooks/use-announce': names('Announce'),
  '@/i18n': { useT: () => t, useAppLanguage: () => 'ja' },
  '@/i18n/region-format': { REGION_FORMAT: { clock: '24h' } },
  '@/i18n/weekday-keys': weekday,
  '@/lib/proplus/events-screen-core': eventsScreen,
  '@/lib/proplus/itinerary-screen-core': real.Screen,
  '@/lib/proplus/trip-events-core': real.TripEvents,
  '@/utils/locale-date-core': localeDate,
  '@/theme/tokens': tokens,
  ...extra,
});
const weekday = await import('../../i18n/weekday-keys.ts');
const eventsScreen = await import('./events-screen-core.ts');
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

test('1 行の部品：直す欄の終了日と終了のタイムゾーンは、その欄に入る。終日では終了のタイムゾーンを出さない', async () => {
  const s = await ready();
  await s.read();
  const { ItineraryRowView } = part('itinerary-row.tsx');
  const row = s.review().view.groups[0].rows[0];
  let screen = { editing: { key: row.key, title: 'x', date: '2026-12-10', time: '10:00', endTime: '12:00', endDate: '', endsTz: '', allDay: false, kind: 'other', tz: 'Asia/Tokyo', memo: '', place: { mode: 'none' } } };
  const editor = () => {
    const tree = ItineraryRowView({ row, buffer: screen.editing, places: [], tripId: 1, deviceTz: 'Asia/Tokyo', previousZones: ['Europe/Paris'], editable: true, keyboardBarId: 'k', onToggle() {}, onSelect() {}, change: (next) => { screen = next(screen); } });
    const [el] = [tree].flatMap(function find(n) { return n === null || typeof n !== 'object' ? [] : typeof n.type === 'function' ? [n] : (n.children ?? []).flatMap(find); });
    return el.type(el.props);
  };
  const input = (key) => findAll(editor(), 'FormInput').find((n) => n.props.label === t(key));
  input('proplus.event.endDate.label').props.onChangeText('2026-12-11');
  input('proplus.event.endTz.label').props.onChangeText('Asia/Bangkok');
  assert.deepEqual([screen.editing.endDate, screen.editing.endsTz, screen.editing.date, screen.editing.tz], ['2026-12-11', 'Asia/Bangkok', '2026-12-10', 'Asia/Tokyo']);
  assert.ok(findAll(editor(), 'ThemedText').map(textOf).includes(t('proplus.event.length.time', { hours: 28, minutes: 0 })));
  const chip = findAll(editor(), 'Chip').find((n) => n.props.accessibilityLabel === `${t('proplus.event.endTz.label')}・${t('proplus.event.tz.previous', { tz: 'Europe/Paris' })}`);
  chip.props.onPress();
  assert.deepEqual([screen.editing.endsTz, screen.editing.tz], ['Europe/Paris', 'Asia/Tokyo']);
  // 終日の間は時刻と終了のタイムゾーンの欄を隠す（予定の編集画面と同じ）。終了日は出す。OFF に戻すと残した値の欄が出る
  const times = () => ['proplus.event.start.label', 'proplus.event.end.label', 'proplus.event.endTz.label'].map((k) => input(k)?.props.value);
  screen = { editing: { ...screen.editing, allDay: true } };
  assert.deepEqual(times(), [undefined, undefined, undefined]);
  assert.equal(input('proplus.event.endDate.label').props.value, '2026-12-11');
  screen = { editing: { ...screen.editing, allDay: false } };
  assert.deepEqual(times(), ['10:00', '12:00', 'Europe/Paris']);
  assert.equal(input('proplus.event.endDate.label').props.value, '2026-12-11');
});

test('1 行の部品：時刻を 1 字ずつ消しても終日へ切り替わらず、欄が残って打ち直せる（開始だけ・終了だけ・両方）', async () => {
  const s = await ready();
  await s.read();
  const { ItineraryRowView } = part('itinerary-row.tsx');
  const row = s.review().view.groups[0].rows[0];
  const labels = { time: 'proplus.event.start.label', endTime: 'proplus.event.end.label' };
  for (const start of [{ time: '12:00', endTime: '' }, { time: '', endTime: '13:00' }, { time: '12:00', endTime: '13:00' }]) {
    let screen = { editing: { key: row.key, title: 'x', date: '2026-12-10', endDate: '', endsTz: '', allDay: false, kind: 'other', tz: 'Asia/Tokyo', memo: '', place: { mode: 'none' }, ...start } };
    const input = (field) => {
      const tree = ItineraryRowView({ row, buffer: screen.editing, places: [], tripId: 1, deviceTz: 'Asia/Tokyo', previousZones: [], editable: true, keyboardBarId: 'k', onToggle() {}, onSelect() {}, change: (next) => { screen = next(screen); } });
      const [el] = [tree].flatMap(function find(n) { return n === null || typeof n !== 'object' ? [] : typeof n.type === 'function' ? [n] : (n.children ?? []).flatMap(find); });
      const found = findAll(el.type(el.props), 'FormInput').find((n) => n.props.label === t(labels[field]));
      assert.ok(found, `${JSON.stringify(start)} の ${field} の欄が無い`);
      return found.props;
    };
    const filled = Object.keys(labels).filter((field) => start[field] !== '');
    for (const field of filled) {
      while (input(field).value !== '') input(field).onChangeText(input(field).value.slice(0, -1));
    }
    assert.deepEqual([screen.editing.allDay, input('time').value, input('endTime').value], [false, '', '']);
    for (const field of filled) {
      for (let i = 1; i <= start[field].length; i += 1) input(field).onChangeText(start[field].slice(0, i));
    }
    assert.deepEqual([screen.editing.allDay, input('time').value, input('endTime').value], [false, start.time, start.endTime]);
  }
});

test('1 行の部品：終了日と到着地の時刻帯が行の文に出る。形の合わない終了日・日付なしでも落ちない', async () => {
  const s = await ready();
  await s.read();
  const { ItineraryRowView } = part('itinerary-row.tsx');
  const row = { ...s.review().view.groups[0].rows[0], date: '2026-12-10', time: '23:55', endTime: '05:00', endDate: '2026-12-11', tz: 'Asia/Tokyo', endsTz: 'Asia/Bangkok', allDay: false, sharedZone: false };
  const textsOf = (over) => findAll(ItineraryRowView({ row: { ...row, ...over }, buffer: null, places: null, tripId: 1, deviceTz: 'Asia/Tokyo', previousZones: null, editable: true, keyboardBarId: 'k', onToggle() {}, onSelect() {}, change() {} }), 'ThemedText').map(textOf).join('\n');
  const monthDay = t('date.monthDayShort', { month: '12', day: '11' });
  const flight = textsOf({});
  assert.ok(flight.includes(`${monthDay} 05:00`) && flight.includes('（Bangkok）'), flight);
  assert.ok(flight.includes(t('proplus.event.timeZonesNote', { start: 'Asia/Tokyo', end: 'Asia/Bangkok' })), flight);
  const days = textsOf({ allDay: true, time: '', endTime: '', endsTz: '' });
  assert.ok(days.includes(t('proplus.event.allDayUntil', { date: monthDay })), days);
  assert.ok(textsOf({ endDate: 'abc', endsTz: 'x' }).includes('23:55'));
  assert.ok(textsOf({ date: '' }).includes('23:55'));
  // 時刻が欠けた行は終日と出さず、入っている値を出す
  for (const [over, shown] of [[{ time: '', endDate: '', endsTz: '' }, '05:00'], [{ endTime: '', endsTz: '' }, `23:55`], [{ endTime: '', endsTz: '' }, monthDay], [{ time: '', endTime: '', endsTz: '' }, monthDay]]) {
    const text = textsOf(over);
    assert.ok(text.includes(shown) && !text.includes(t('proplus.event.allDay')), `${JSON.stringify(over)} ${text}`);
  }
});

test('1 行の部品：時刻のある行に時刻帯・元の行・選ぶと直すは別の部品', async () => {
  const s = await ready();
  await s.read();
  const { ItineraryRowView } = part('itinerary-row.tsx');
  const row = s.review().view.groups[0].rows[0];
  const calls = [];
  const tree = ItineraryRowView({ row, buffer: null, places: null, tripId: 1, deviceTz: 'Asia/Tokyo', previousZones: [], editable: true, keyboardBarId: 'k', onToggle: () => calls.push('edit'), onSelect: () => calls.push('select'), change: () => {} });
  const all = findAll(tree, 'ThemedText').map(textOf).join('\n');
  assert.ok(all.includes('Asia/Tokyo'));
  assert.ok(all.includes('1  12/10 10:00 羽田空港に集合'));
  const [check, body] = findAll(tree, 'Pressable');
  assert.equal(check.props.accessibilityRole, 'checkbox');
  assert.deepEqual(check.props.accessibilityState, { checked: true, disabled: false });
  assert.equal(findAll(check, 'Pressable').length, 1, '入れ子にしない');
  // 選んでいるかは、目では四角のアイコンで分かる
  assert.deepEqual(findAll(check, 'LineIcon').map((i) => [i.props.name.ios, i.props.size]), [['checkmark.square.fill', 22]]);
  const off = ItineraryRowView({ row: { ...row, selected: false }, buffer: null, places: null, tripId: 1, deviceTz: 'Asia/Tokyo', previousZones: [], editable: true, keyboardBarId: 'k', onToggle: () => {}, onSelect: () => {}, change: () => {} });
  assert.deepEqual(findAll(findAll(off, 'Pressable')[0], 'LineIcon').map((i) => i.props.name.ios), ['square']);
  check.props.onPress();
  body.props.onPress();
  assert.deepEqual(calls, ['select', 'edit']);
});

test('読み取りの欄の部品：使う枠・残り・同意の文・知らせと道', async () => {
  const s = await ready({ consented: false });
  const { ItineraryReadPanel } = part('itinerary-read-panel.tsx');
  const draw = () => ItineraryReadPanel({ itinerary: s.panel(), tripId: 1 });
  assert.ok(titles(draw()).includes(t('proplus.itinerary.read')));
  assert.ok(findAll(draw(), 'ThemedText').map(textOf).includes(t('proplus.itinerary.costUnknown', { units: 2 })), '同意の前は残りを出さない');
  assert.ok(findAll(draw(), 'ThemedText').map(textOf).includes(t('proplus.itinerary.sendNote')));
  const agreed = await ready();
  assert.ok(findAll(ItineraryReadPanel({ itinerary: agreed.panel(), tripId: 1 }), 'ThemedText').map(textOf).includes(t('proplus.itinerary.cost', { units: 2, count: 100 })));
  await s.read();
  assert.ok(titles(draw()).includes(t('proplus.itinerary.consent.agree')));
  assert.ok(findAll(draw(), 'ThemedText').map(textOf).includes(t('proplus.itinerary.consent.body', { app: t('app.name') })));
  const e = await ready({ extract: () => ({ ok: false, code: 'not_entitled' }) });
  await e.read();
  const tree = ItineraryReadPanel({ itinerary: e.panel(), tripId: 1 });
  assert.ok(findAll(tree, 'View').some((v) => v.props.accessibilityLiveRegion === 'polite' && findAll(v, 'Notice').length === 1), '読み上げで知らせる');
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
  // 1 回目は「続きが残っている」で止まる。知らせを済ませてから、読み取り中の門を見る
  s.review().onAdd();
  assert.equal(s.runs.length, 0);
  s.state.nowMs += 1000;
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
    const tree = ItineraryRowView({ row: { ...row, time, endTime }, buffer: null, places: null, tripId: 1, deviceTz: 'Asia/Tokyo', previousZones: [], editable: true, keyboardBarId: 'k', onToggle() {}, onSelect() {}, change() {} });
    const all = findAll(tree, 'ThemedText').map(textOf).join('\n');
    assert.equal(/NaN|undefined|Invalid/.test(all), false, `${time} ${endTime} ${all}`);
    for (const v of [time, endTime]) if (v !== '') assert.ok(all.includes(v), `${v}: ${all}`);
  }
});

test('確認の画面の部品：打っただけの時刻帯は追加を押せる・止めた理由を出す・閲覧のみは時刻帯のボタンを押せない', async () => {
  const s = await ready();
  await s.read();
  const ItineraryReview = reviewPart();
  const draw = () => ItineraryReview(s.review());
  const add = () => findAll(draw(), 'PrimaryButton')[0].props;
  const change = (f) => s.review().itinerary.change(f);
  change((x, c) => real.Screen.openItineraryZone(x, c));
  change((x) => real.Screen.typeItineraryZone(x, 'Europe/Paris'));
  assert.equal(add().disabled, false);
  s.review().onAdd();
  assert.equal(s.runs.length, 0);
  assert.ok(findAll(draw(), 'Notice').map(textOf).includes(t('proplus.itinerary.held.applied')));
  change((x, c) => real.Screen.pressItinerarySelect(x, s.review().view.groups[0].rows[0].key, c));
  assert.equal(findAll(draw(), 'Notice').map(textOf).includes(t('proplus.itinerary.held.applied')), false);
  change((x, c) => real.Screen.openItineraryZone(x, c));
  s.state.access = 'read_only';
  const zoneButtons = findAll(draw(), 'SecondaryButton').filter((b) => [t('proplus.itinerary.tz.apply'), t('proplus.event.tz.device', { tz: 'Asia/Tokyo' })].includes(b.props.title));
  assert.equal(zoneButtons.length, 2);
  for (const b of zoneButtons) assert.equal(b.props.disabled, true);
});

test('1 行の部品：印・誤り・相手・直したが選んでいない事を出す', async () => {
  const s = await ready();
  await s.read();
  const { ItineraryRowView } = part('itinerary-row.tsx');
  const row = { ...s.review().view.groups[0].rows[0], marks: ['duplicate'], errors: ['誤りの文'], warnings: ['警告の文'], partners: [{ title: '相手', start: '2026-12-10 10:00' }], editedUnselected: true, linkConflict: true };
  const tree = ItineraryRowView({ row, buffer: null, places: null, tripId: 1, deviceTz: 'Asia/Tokyo', previousZones: [], editable: true, keyboardBarId: 'k', onToggle() {}, onSelect() {}, change() {} });
  // 注意の行（印・警告）は、左に注意のアイコンが付く
  assert.deepEqual(findAll(tree, 'LineIcon').filter((i) => i.props.name.ios === 'exclamationmark.triangle').length, 2);
  const texts = findAll(tree, 'ThemedText').map(textOf);
  for (const v of [t('proplus.itinerary.flag.duplicate'), '誤りの文', '警告の文', t('proplus.itinerary.partner', { title: '相手', start: '2026-12-10 10:00' }), t('proplus.itinerary.editedUnselected'), t('proplus.itinerary.linkConflict')]) assert.ok(texts.includes(v), v);
});

test('確認の画面の部品：下書きが 1 件も無く続きも無い時は、文を欄へ戻す道を出す', async () => {
  const s = await ready();
  await s.read();
  const ItineraryReview = reviewPart();
  const titlesOf = (p) => findAll(ItineraryReview(p), 'SecondaryButton').map((b) => b.props.title);
  assert.equal(titlesOf(s.review()).includes(t('proplus.itinerary.restart')), false);
  const bad = await ready({ extract: (req, key, mock) => mock.extractItinerary(req, key).then((r) => ({ ...r, body: { ...r.body, items: r.body.items.map((i) => ({ ...i, from: 99, to: 99, title: '' })) } })) });
  await bad.read();
  await bad.settle();
  assert.equal(bad.review().view.count, 0);
  assert.ok(titlesOf(bad.review()).includes(t('proplus.itinerary.restart')));
});

test('1 行の部品：元の文の行は読める濃さの色', () => {
  const src = readFileSync(new URL('../../components/proplus/itinerary-row.tsx', import.meta.url), 'utf8');
  assert.match(src, /source: \{ fontSize: 12, color: color\.body \}/);
});

test('止めた「追加」は、行ごとに何が変わったかを描く：選んでいない・同じ予定・期間の外', async () => {
  const s = await ready();
  await s.read();
  const ItineraryReview = reviewPart();
  const draw = () => ItineraryReview(s.review());
  const texts = () => findAll(draw(), 'ThemedText').map(textOf);
  const change = (f) => s.review().itinerary.change(f);
  change((x, c) => real.Screen.pressItineraryZoneOk(x, c));
  const row = () => s.review().view.groups.flatMap((g) => g.rows)[0];
  const first = row();
  const hold = { applied: true, keys: [first.key], left: true };
  const shown = (over) => {
    const p = s.review();
    const patched = { ...first, ...over };
    return findAll(ItineraryReview({ ...p, itinerary: { ...p.itinerary, screen: { ...p.itinerary.screen, hold } }, view: { ...p.view, groups: [{ ...p.view.groups[0], rows: [patched] }] } }), 'ThemedText').map(textOf);
  };
  const base = texts();
  const unselected = t('proplus.itinerary.held.unselected', { title: first.title });
  assert.ok(shown({ selected: false }).includes(unselected) && !base.includes(unselected));
  assert.ok(shown({ marks: ['duplicate'] }).includes([first.title, t('proplus.itinerary.flag.duplicate')].join('・')));
  // 期間の外：実際に直して「追加」
  change((x, c) => real.Screen.toggleItineraryRow(x, first.key, c));
  change((x) => real.Screen.typeItineraryEdit(x, { date: '2027-02-01' }));
  s.review().onAdd();
  assert.equal(s.runs.length, 0);
  const warned = s.review().view.groups.flatMap((g) => g.rows).find((r) => r.key === first.key);
  assert.ok(warned.warnings.length > 0);
  assert.ok(texts().includes([warned.title, warned.warnings[0]].join('・')));
  assert.ok(findAll(draw(), 'Notice').map(textOf).includes(t('proplus.itinerary.held.applied')));
});

test('貼り付けた時刻は押した時に決める（状態の更新の中で読まない）', () => {
  const src = readFileSync(new URL('../../app/proplus/import.tsx', import.meta.url), 'utf8');
  assert.ok(src.includes("itinerary.input({ kind: 'paste', text, at: Date.now() })"));
  assert.equal(/setDraft\([^\n]*Date\.now\(\)/.test(src), false);
});

test('照会の途中で画面を離れたら送らない', async () => {
  let finish;
  const s = await ready({ consented: false, quota: () => new Promise((r) => { finish = r; }) });
  await s.read();
  const running = s.panel().agree();
  await tick();
  s.m.unmount();
  finish({ ok: true, quota: { textRemaining: 5 }, services: { itinerary: true }, region: { itinerary: 'available' } });
  await running;
  assert.deepEqual([s.counts.quota, s.sent.length], [1, 0]);
});

test('照会に失敗したら、残りが分からないまま送らない。自動では照会し直さない', async () => {
  const s = await ready({ quota: () => ({ ok: false, code: 'offline' }) });
  await s.settle();
  assert.equal(s.counts.quota, 1, '圏外で繰り返さない');
  await s.read();
  await s.settle();
  assert.deepEqual([s.counts.quota, s.sent.length], [2, 0], '押した時だけもう一度');
  assert.equal(s.panel().quotaFailure.notice, 'offline');
});

test('追加の二度押し：止めた直後は受けず、理由は出たまま。間を置いた次の押しで保存する', async () => {
  const s = await ready();
  await s.read();
  zoneOk(s);
  s.review().itinerary.change((x, c) => real.Screen.toggleItineraryRow(x, s.review().view.groups[0].rows[0].key, c));
  s.review().itinerary.change((x) => real.Screen.typeItineraryEdit(x, { title: '直した' }));
  s.review().onAdd();
  const hold = s.review().itinerary.screen.hold;
  assert.equal(hold.applied, true);
  for (const wait of [0, 699]) {
    s.state.nowMs = 1_000_000 + wait;
    s.review().onAdd();
    assert.equal(s.runs.length, 0, String(wait));
    assert.deepEqual(s.review().itinerary.screen.hold, hold);
  }
  s.state.nowMs = 1_000_700;
  s.review().onAdd();
  assert.equal(s.runs.length, 1);
});

test('中継が旅程を扱わないと分かった後：持っている文のリンクを貼っても無反応にしない', async () => {
  const two = '店A\nhttps://maps.app.goo.gl/AbC123\nhttps://maps.app.goo.gl/XyZ789';
  const s = await ready({ quota: () => ({ ok: true, quota: { textRemaining: 5 }, services: {} }) }, two);
  assert.equal(s.panel().entranceNotice.notice, 'unavailable');
  s.paste('https://maps.app.goo.gl/AbC123');
  await s.settle();
  assert.equal(s.panel().screen.held, null);
  assert.ok(s.input().props.value.includes('AbC123') || findAll(s.tree(), 'FormInput').length > 1, '「貼り付けて追加」が受ける');
});

test('確認の画面の部品：「合っています」は閲覧のみで押せない', async () => {
  const s = await ready();
  await s.read();
  const ItineraryReview = reviewPart();
  const confirm = () => findAll(ItineraryReview(s.review()), 'SecondaryButton').find((b) => b.props.title === t('proplus.itinerary.tz.confirm'));
  assert.equal(confirm().props.disabled, false);
  s.state.access = 'read_only';
  assert.equal(confirm().props.disabled, true);
});

test('読み取りの欄の部品：「確認しています」と、旅行の行を読めない時の理由ともう一度', async () => {
  const { ItineraryReadPanel } = part('itinerary-read-panel.tsx');
  const s = await ready();
  const draw = (over) => ItineraryReadPanel({ itinerary: { ...s.panel(), ...over }, tripId: 1 });
  const texts = (tree) => findAll(tree, 'ThemedText').map(textOf);
  const checking = t('proplus.itinerary.checking');
  assert.equal(texts(draw({})).includes(checking), false);
  assert.ok(texts(draw({ checking: true })).includes(checking));
  assert.ok(texts(draw({ tripState: 'loading' })).includes(checking));
  const failed = draw({ tripState: 'failed' });
  assert.ok(findAll(failed, 'Notice').map(textOf).includes(t('proplus.itinerary.tripFailed')));
  assert.ok(findAll(failed, 'SecondaryButton').some((b) => b.props.title === t('aiTranslate.recovery.retry')));
  assert.equal(findAll(draw({}), 'Notice').map(textOf).includes(t('proplus.itinerary.tripFailed')), false);
});

test('PX-05 A-6：読み取りを押した後、残量の照会を待つ間に失効したら送らない（貼った文は残し、今ある知らせを出す）', async () => {
  let hold = null;
  const s = screen({ quota: () => new Promise((r) => { const ask = () => r(real.Mock.createMockGateway({}).getQuota()); if (hold === null) hold = ask; else ask(); }) });
  s.tree();
  s.paste(TEXT);
  await s.settle();
  const running = s.panel().read();
  await tick();
  s.state.access = 'read_only';
  s.tree();
  await tick();
  s.tree();
  hold();
  await running;
  await s.settle();
  assert.equal(s.sent.length, 0);
  assert.equal(s.panel().screen.message.notice, 'pro_plus');
  assert.equal(s.input().props.value, TEXT);
});

test('PX-05 A-6：権利が切れて戻った人は、同じ画面のまま読み取りを送れる', async () => {
  const s = screen();
  s.tree();
  s.state.access = 'read_only';
  s.tree();
  await tick();
  s.state.access = 'full';
  s.tree();
  await tick();
  s.paste(TEXT);
  await s.settle();
  await s.panel().read();
  await s.settle();
  assert.equal(s.sent.length, 1);
});

// ─── T48：地域で断られた後の動き ───────────────────────────────────────────
const inRegion = (itinerary) => ({ ok: true, quota: { textRemaining: 5 }, services: { itinerary: true }, region: { itinerary } });

test('T48 中1：地域の外の間は、戻る・前面に戻るで 1 回ずつ取り直し、使えるに変われば知らせを消す。直った後は増やさない', async () => {
  let region = 'unavailable';
  const s = await ready({ quota: () => inRegion(region) });
  await s.read();
  assert.equal(s.panel().screen.message.notice, 'region');
  assert.deepEqual([s.counts.quota, s.sent.length], [2, 0], '押した時は取り直してから断る');
  await s.back();
  assert.equal(s.counts.quota, 3);
  await s.foreground();
  assert.equal(s.counts.quota, 4);
  assert.equal(s.panel().screen.message.notice, 'region');
  region = 'available';
  await s.back();
  assert.equal(s.counts.quota, 5);
  assert.equal(s.panel().screen.message, null);
  await s.back();
  await s.foreground();
  assert.equal(s.counts.quota, 5);
  s.m.unmount();
  assert.equal(s.subscribed(), 0, '購読を外す');
});

test('T48 中1：「読み取る」を押した時は、取り直した答えで判定して送る', async () => {
  let region = 'unavailable';
  const s = await ready({ quota: () => inRegion(region) });
  region = 'available';
  await s.read();
  assert.deepEqual([s.counts.quota, s.sent.length], [2, 1]);
});

test('T48 中1：使える・分からない時は増やさない。同意の前・失効の後は 0 回', async () => {
  for (const region of ['available', undefined]) {
    const s = await ready({ quota: () => inRegion(region) });
    await s.back();
    await s.foreground();
    await s.read();
    assert.equal(s.counts.quota, 1, String(region));
  }
  const before = await ready({ consented: false });
  await before.back();
  await before.foreground();
  assert.equal(before.counts.quota, 0);
  const lapsed = await ready({ quota: () => inRegion('unavailable') });
  lapsed.state.access = 'read_only';
  await lapsed.settle();
  await lapsed.back();
  await lapsed.foreground();
  assert.equal(lapsed.counts.quota, 1);
  // 同意の記録が無くなっていたら、取り直さない（照会は利用者の記号を送る）
  const revoked = await ready({ quota: () => inRegion('unavailable') });
  revoked.revokeConsent();
  await revoked.back();
  await revoked.foreground();
  assert.equal(revoked.counts.quota, 1);
});

test('T48 中1：続けて戻っても照会は同時に 1 本', async () => {
  const waiting = [];
  let first = true;
  const s = await ready({ quota: () => { if (first) { first = false; return inRegion('unavailable'); } return new Promise((r) => waiting.push(r)); } });
  await s.back();
  await s.back();
  await s.foreground();
  assert.deepEqual([s.counts.quota, waiting.length], [2, 1]);
  assert.equal(s.panel().checking, false, '戻った時の取り直しは「確認しています」を出さない（読み上げを増やさない）');
  waiting[0](inRegion('available'));
  await s.settle();
  await s.back();
  assert.equal(s.counts.quota, 2);
});

test('H-X87：利用者が読み取りを押していない照会は、直前に同意を読み直す（取り消した後は照会しない）', async () => {
  // 貼った直後の 1 回：1 度目の読み取りの後で取り消された
  const first = await ready({ afterConsentRead: (revoke, n) => { if (n === 1) revoke(); } });
  assert.equal(first.counts.quota, 0);
  // 照会の「もう一度」
  const retry = await ready({ quota: () => ({ ok: false, code: 'offline' }) });
  assert.equal(retry.counts.quota, 1);
  retry.revokeConsent();
  retry.panel().retryQuota();
  await retry.settle();
  assert.equal(retry.counts.quota, 1);
  // 結果を失った後の取り直し
  let s;
  s = await ready({ extract: async () => { s.revokeConsent(); return { ok: false, code: 'offline' }; } });
  await s.read();
  assert.deepEqual([s.sent.length, s.counts.quota], [1, 1]);
});

test('端末が同意の無さで送るのを止めた時は、アプリの更新ではなく同意が要ると言う。中継の断りは今までどおり', async () => {
  for (const [sent, key] of [[false, 'proplus.ask.blocked.consent'], [undefined, 'proplus.itinerary.error.update']]) {
    const s = await ready({ extract: async () => ({ ok: false, code: 'consent_required', ...(sent === false ? { sent } : {}) }) });
    await s.read();
    assert.equal(real.Screen.itineraryNoticeView(s.panel().screen.message).key, key);
  }
});

test('H-X87：同意の無さで止まった後の「もう一度」は、同意の欄を開く。照会の失敗の後に取り消した「もう一度」は、古い知らせを消す', async () => {
  let s;
  s = await ready({ extract: async () => { s.revokeConsent(); return { ok: false, code: 'consent_required', sent: false }; } });
  await s.read();
  assert.equal(s.panel().screen.message.retry, true);
  await s.read();
  assert.deepEqual([s.sent.length, s.panel().screen.consentOpen], [1, true]);
  const q = await ready({ quota: () => ({ ok: false, code: 'offline' }) });
  assert.ok(q.panel().quotaFailure);
  q.revokeConsent();
  q.panel().retryQuota();
  await q.settle();
  assert.deepEqual([q.counts.quota, q.panel().quotaFailure], [1, null]);
});

test('H-X87：開いた後の 1 回の照会は、同意を読んでいる間に重ねない。待つ間に「読み取る」が照会していたら足さない', async () => {
  let release;
  const s = await ready({ consentHold: (n) => (n === 2 ? new Promise((r) => { release = r; }) : undefined) });
  await s.settle();
  await s.settle();
  assert.deepEqual([s.counts.consentRead, s.counts.quota], [2, 0]);
  await s.read();
  const asked = s.counts.quota;
  release();
  await s.settle();
  assert.deepEqual([asked, s.counts.quota], [1, 1]);
});
