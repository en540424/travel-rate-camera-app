/**
 * PP-09-C の C1：共有メニューの受け箱（設計書 pp09 §6-3・§6-4・§10「受け箱（C）」）。本物の core・ファイルの口・store・操作の流れ・画面を、偽の `expo-file-system` で動かす。
 * 見るのは：消してよい時だけ消える（保存の成功・「捨てる」・14 日・利用者の削除）／権利の確認の前や使えない人では 1 件も消えない／共有の場所が無ければ何もしない。
 * 実機の App Group・共有拡張は見ない。
 */
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { register } from 'node:module';
import { test } from 'node:test';

import { h, host, load, React, render, require as req } from '../../../tools/test-helpers/mini-render.mjs';
import { clock, seeded } from './proplus-v2-fixtures.mjs';
import { createFakeEnv } from './proplus-fake-io.mjs';
import { findAll, mountScreen, readSource } from './schedule-screen-harness.mjs';

register('./ts-resolve-hook.mjs', import.meta.url);
const Core = await import('./share-inbox-core.ts');
const Flow = await import('./screen-flow-core.ts');
const E = await import('./proplus-engine-core.ts');
const Storage = await import('./proplus-storage-core.ts');
const V2 = await import('./proplus-v2-core.ts');
const ImportCore = await import('./import-core.ts');
const ImportScreenCore = await import('./import-screen-core.ts');
const Events = await import('./events-screen-core.ts');
const TripEvents = await import('./trip-events-core.ts');
const Common = await import('./edit-screen-common-core.ts');
const Opened = await import('./opened-trip-core.ts');
const ItineraryScreen = await import('./itinerary-screen-core.ts');
const ItineraryDraft = await import('./itinerary-draft-core.ts');
const ItineraryRead = await import('./itinerary-read-core.ts');
const Companion = await import('../../config/apple-companion.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator, APP_LANGUAGES } = await import('../../i18n/i18n-core.ts');
const { create } = req('zustand');

const t = createTranslator(DICTIONARIES, 'ja');
const DAY = 86_400_000;
const NOW = Date.parse('2026-12-24T03:00:00.000Z');
const G = 'https://maps.app.goo.gl/AbC123';
const G2 = 'https://maps.app.goo.gl/Zz9';
const name = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}.json`;
const body = (o = {}) => JSON.stringify({ v: 1, url: G, text: null, at: NOW - DAY, ...o });
const file = (n, raw = body(), mtime = NOW - DAY) => ({ name: n, mtime, body: { kind: 'read', raw } });
const flush = () => new Promise((r) => setImmediate(r));

// ─── 純粋関数 ─────────────────────────────────────────────────────────────────────

test('形：読める物だけを出す。形の違い・名前の違い・4KB 超・読めない物は出さない', () => {
  const ok = [
    file(name(1)), file(name(2).toUpperCase().replace('JSON', 'json'), body({ url: null, text: '寿司' })), file(name(3), body({ extra: 1 })),
    file(name(4), `{"v":1,"url":"${G}","text":null,"at":${NOW},"__proto__":{"v":9}}`),
  ];
  assert.equal(Core.inboxItems(ok, NOW).length, 4);
  const bad = [
    'x', '', 'null', '[]', '1', '"a"', '{}', body({ v: 2 }), body({ v: '1' }), body({ url: null, text: null }), body({ url: '  ', text: '' }),
    body({ url: 1 }), body({ text: {} }), body({ at: '2026-12-20' }), body({ at: null }), body({ at: 1e300 }), body({ at: -1 }), body({ at: 0 }),
    body({ at: Math.floor(NOW / 1000) }), body({ at: Core.SHARE_INBOX_MIN_AT - 1 }), body().replace(String(NOW - DAY), '1e999'),
    `{"__proto__":{"v":1,"url":"${G}","at":${NOW}}}`, '{"constructor":1,"toString":2}', body({ text: 'あ'.repeat(1400) }),
  ];
  for (const raw of bad) assert.deepEqual(Core.inboxItems([file(name(1), raw)], NOW), [], raw.slice(0, 80));
  for (const n of ['a.json', `${name(1)}.tmp`, `.${name(1)}`, name(1).replace('json', 'txt'), '__proto__', 'constructor']) assert.deepEqual(Core.inboxItems([file(n)], NOW), [], n);
  for (const kind of ['ioError', 'tooLarge']) assert.deepEqual(Core.inboxItems([{ name: name(1), mtime: NOW, body: { kind } }], NOW), []);
});

test('大きさはバイトで数える：4,096 バイトは読み、4,097 バイトは読まない', () => {
  const sized = (bytes) => {
    const head = body({ text: '' });
    return body({ text: 'a'.repeat(bytes - head.length) });
  };
  assert.equal(Buffer.byteLength(sized(4096)), 4096);
  assert.equal(Core.inboxItems([file(name(1), sized(4096))], NOW).length, 1);
  assert.equal(Core.inboxItems([file(name(1), sized(4097))], NOW).length, 0);
});

test('並び：古い順。未来の時刻は更新時刻で並べ、どちらも分からない物は最後。21 件目以降も出す', () => {
  const future = NOW + 30 * DAY;
  const list = [
    file(name(1), body({ at: future }), null), file(name(2), body({ at: NOW - DAY })), file(name(3), body({ at: NOW - 2 * DAY })),
    file(name(4), body({ at: future }), NOW - 3 * DAY), file(name(5), body({ at: future }), future),
  ];
  assert.deepEqual(Core.inboxItems(list, NOW).map((i) => i.id), [name(4), name(3), name(2), name(1), name(5)]);
  const many = Array.from({ length: 25 }, (_, i) => file(name(i), body({ at: NOW - DAY + i })));
  assert.equal(Core.inboxItems(many, NOW).length, 25);
  assert.deepEqual(Core.expiredInboxNames(many, NOW), []);
});

test('期限：14 日を過ぎた物だけ。ちょうど 14 日・未来の時刻・読めない物・時刻の分からない形違いは残す', () => {
  const old = NOW - 14 * DAY - 1;
  const gone = (f) => Core.expiredInboxNames([f], NOW).length === 1;
  assert.equal(gone(file(name(1), body({ at: old }), NOW)), true, 'at で決める（更新時刻が新しくても）');
  assert.equal(gone(file(name(1), body({ at: NOW - 14 * DAY }), old)), false);
  assert.equal(gone(file(name(1), body({ at: NOW - DAY }), old)), false, '更新時刻が古くても at が新しい');
  assert.equal(gone(file(name(1), body({ at: NOW + DAY }), old)), false, '未来の時刻は消さない');
  assert.equal(gone(file(name(1), body({ at: NOW + 30 * DAY }), old)), false, '14 日より先の未来の時刻も消さない');
  assert.equal(gone(file(name(1), 'broken', old)), true);
  assert.equal(gone(file(name(1), 'broken', NOW)), false);
  assert.equal(gone(file(name(1), 'broken', null)), false);
  assert.equal(gone(file(name(1), body({ at: 0 }), NOW)), false, '形違いの小さい at では消さない');
  assert.equal(gone({ name: name(1), mtime: old, body: { kind: 'tooLarge' } }), true);
  assert.equal(gone({ name: name(1), mtime: old, body: { kind: 'ioError' } }), false, '読めなかった物は消さない');
});

test('読んでよいのは、権利の確認が済み・full で・読み込みが ok か empty で・データを信用できる時だけ', () => {
  const base = { isInitialized: true, access: 'full', loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false };
  assert.equal(Core.canReadInbox(base), true);
  assert.equal(Core.canReadInbox({ ...base, loadStatus: { status: 'empty' } }), true);
  for (const o of [
    { isInitialized: false }, { access: 'read_only' }, { access: 'upsell' }, { access: 'hidden' }, { loadStatus: { status: 'loading' } },
    { loadStatus: { status: 'blocked', reason: 'read_error' } }, { loadStatus: { status: 'blocked', reason: 'newer_version' } }, { deleteIncomplete: true }, { saveUnknown: true },
  ]) assert.equal(Core.canReadInbox({ ...base, ...o }), false, JSON.stringify(o));
});

test('入れる文は URL が先。保存するリンクがこの 1 件の物かを確かめる', () => {
  const item = { id: name(1), url: G, text: `店\n${G2}`, order: NOW };
  assert.equal(Core.inboxInputText(item), G);
  assert.equal(Core.inboxInputText({ ...item, url: null }), `店\n${G2}`);
  const done = (i, url, saved) => Core.inboxLinkCompletes(i, url, saved && new Set(saved));
  assert.equal(done({ ...item, text: '店' }, G), true);
  assert.equal(done({ ...item, text: G }, G), true, '同じリンクは 1 つ');
  assert.equal(done({ ...item, url: null }, G2), true);
  assert.equal(done(item, G), false, '文にもう 1 つある');
  assert.equal(done(item, G, [G2]), true, '残りの 1 つは保存済み');
  assert.equal(done(item, G, [G]), false, '同じ物を 2 回保存してもそろわない');
  assert.equal(done({ ...item, text: null }, G2), false, '1 件に無いリンク');
  assert.equal(done({ ...item, text: null }, G2, [G]), false);
  assert.deepEqual(Core.inboxItemLinks(item), [G, G2]);
  assert.deepEqual([Core.isShareEntry('share'), Core.isShareEntry('map'), Core.isShareEntry(['share']), Core.isShareEntry(undefined)], [true, false, false, false]);
});

test('文言：13 言語にあり、件数の文は {count} を持つ', () => {
  for (const lang of APP_LANGUAGES) {
    const tr = createTranslator(DICTIONARIES, lang);
    for (const count of [1, 2]) assert.ok(tr('shareInbox.notice', { count }).includes(String(count)), lang);
    for (const key of ['shareInbox.discard', 'shareInbox.discard.title', 'shareInbox.discard.body']) {
      assert.ok(DICTIONARIES[lang][key], `${lang} ${key}`);
    }
  }
});

// ─── ファイルの口と store ─────────────────────────────────────────────────────────

function world(opts = {}) {
  const files = new Map();
  const log = [];
  const fail = { list: false, delete: false, only: null, read: new Set() };
  const calls = { fileSystem: 0 };
  const DIR = 'grp/share-inbox';
  class Entry {
    constructor(...parts) { this.uri = parts.map((p) => (typeof p === 'string' ? p : p.uri)).join('/'); }
    get name() { return this.uri.slice(this.uri.lastIndexOf('/') + 1); }
  }
  class File extends Entry {
    get size() { return Buffer.byteLength(files.get(this.uri).raw); }
    get modificationTime() { return files.get(this.uri).mtime; }
    textSync() {
      if (fail.read.has(this.name)) throw new Error('EIO read');
      log.push(`read ${this.name}`);
      return files.get(this.uri).raw;
    }
    delete() {
      if (fail.delete || fail.only === this.name) throw new Error('EIO delete');
      log.push(`delete ${this.name}`);
      files.delete(this.uri);
    }
  }
  class Directory extends Entry {
    get exists() { return [...files.keys()].some((k) => k.startsWith(`${this.uri}/`)); }
    list() {
      if (fail.list) throw new Error('EIO list');
      return [...files.keys()].filter((k) => k.startsWith(`${this.uri}/`)).map((k) => new File(k));
    }
  }
  const containers = opts.containers ?? { [Companion.APPLE_COMPANION_NATIVE.appGroups.prod]: 'grp' };
  const stubs = {
    '@/config/apple-companion': Companion,
    expo: { requireOptionalNativeModule: () => (opts.native === null ? null : {}) },
    'react-native': { Platform: { OS: opts.os ?? 'ios' } },
  };
  const location = load('lib/proplus/apple-shared-location.ts', stubs);
  const portModule = load('lib/proplus/share-inbox.ts', {
    './apple-shared-location': location,
    './share-inbox-core': Core,
    get 'expo-file-system'() {
      calls.fileSystem++;
      return { File, Directory, Paths: { appleSharedContainers: Object.fromEntries(Object.entries(containers).map(([k, v]) => [k, new Directory(v)])) } };
    },
  });
  const storeModule = load('stores/share-inbox-store.ts', { '@/lib/proplus/share-inbox': portModule, '@/lib/proplus/share-inbox-core': Core });
  const put = (n, raw = body(), mtime = NOW - DAY) => files.set(`${DIR}/${n}`, { raw, mtime });
  const names = () => [...files.keys()].map((k) => k.slice(DIR.length + 1)).sort();
  const ids = () => storeModule.useShareInboxStore.getState().items.map((i) => i.id);
  return { files, log, fail, calls, put, names, ids, portModule, store: storeModule, deletes: () => log.filter((l) => l.startsWith('delete')) };
}

const clockAt = (tc, ms = NOW) => tc.mock.timers.enable({ apis: ['Date'], now: ms });

test('共有の場所が無い環境（iOS 以外・module が無い・App Group が無い）：口は null。読まない・消さない・expo-file-system も読み込まない', () => {
  for (const opts of [{ os: 'android' }, { os: 'web' }, { native: null }, { containers: {} }]) {
    const w = world(opts);
    w.put(name(1), body({ at: 1 }), 0);
    assert.equal(w.portModule.shareInbox(), null, JSON.stringify(opts));
    w.store.refreshShareInbox(true);
    w.store.expireShareInbox();
    w.store.consumeSharedItem(name(1));
    assert.deepEqual(w.log, []);
    assert.equal(w.names().length, 1);
    assert.equal(w.calls.fileSystem, opts.containers ? 1 : 0);
  }
});

test('読んでよくない間は、ファイルを読まず・消さず、画面の一覧は空。よくなれば出る', (tc) => {
  clockAt(tc);
  const w = world();
  w.put(name(1));
  w.put(name(2), 'broken', 0);
  w.store.refreshShareInbox(false);
  assert.deepEqual([w.log, w.ids(), w.names().length], [[], [], 2]);
  w.store.refreshShareInbox(true);
  assert.deepEqual(w.ids(), [name(1)]);
  w.store.refreshShareInbox(false);
  assert.deepEqual([w.ids(), w.deletes(), w.names().length], [[], [], 2]);
});

test('14 日の片付け：期限の物だけを消す。一覧や 1 件が読めなければ消さない。消せなくても投げない', (tc) => {
  clockAt(tc);
  const w = world();
  const old = NOW - 15 * DAY;
  w.put(name(1), body({ at: old }));
  w.put(name(2), body({ at: NOW - DAY }));
  w.put(name(3), body({ at: old }));
  w.fail.read.add(name(3));
  w.fail.list = true;
  w.store.expireShareInbox();
  assert.equal(w.names().length, 3);
  w.fail.list = false;
  w.fail.delete = true;
  w.store.expireShareInbox();
  assert.equal(w.names().length, 3);
  w.fail.delete = false;
  w.store.expireShareInbox();
  assert.deepEqual(w.names(), [name(2), name(3)]);
});

test('1 件を消す：その名前だけ。2 回目は何もしない。消せなくても、もう出さない', (tc) => {
  clockAt(tc);
  const w = world();
  w.put(name(1), body({ at: NOW - 2 * DAY }));
  w.put(name(2), body({ url: G2 }));
  w.store.refreshShareInbox(true);
  w.store.consumeSharedItem(name(2));
  w.store.consumeSharedItem(name(2));
  assert.deepEqual([w.deletes(), w.names(), w.ids()], [[`delete ${name(2)}`], [name(1)], [name(1)]]);
  w.fail.delete = true;
  w.store.consumeSharedItem(name(1));
  w.store.refreshShareInbox(true);
  assert.deepEqual([w.ids(), w.names()], [[], [name(1)]]);
});

test('地図のリンクの保存：1 件のリンクが全部そろうまで消さない。一覧に無い 1 件は、残りが分からないので消さない', (tc) => {
  clockAt(tc);
  const w = world();
  w.put(name(1), body({ url: null, text: `${G}\n${G2}` }));
  w.store.refreshShareInbox(true);
  const links = Core.inboxItemLinks(w.store.useShareInboxStore.getState().items[0]);
  assert.equal(links.length, 2);
  w.store.refreshShareInbox(false);
  w.store.consumeSharedItem(name(1), links[0]);
  assert.deepEqual([w.deletes(), w.names()], [[], [name(1)]]);
  w.store.refreshShareInbox(true);
  assert.deepEqual(w.ids(), [name(1)]);
  w.store.consumeSharedItem(name(1), links[1]);
  assert.deepEqual([w.deletes(), w.ids()], [[`delete ${name(1)}`], []]);
});

// ─── 読む契機 ─────────────────────────────────────────────────────────────────────

async function boot(w, init = {}) {
  const rights = create(() => ({ access: init.access ?? 'full' }));
  const purchases = create(() => ({ isInitialized: init.isInitialized ?? true }));
  const proplus = create(() => ({ data: {}, loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false }));
  const app = new Set();
  let subscribed = 0;
  const hook = load('hooks/use-share-inbox.ts', {
    'react-native': { AppState: { currentState: 'active', addEventListener: (_n, cb) => { subscribed++; app.add(cb); return { remove: () => app.delete(cb) }; } } },
    '@/hooks/use-proplus': { useProPlusAccess: () => rights((s) => s.access) },
    '@/lib/proplus/share-inbox': w.portModule,
    '@/lib/proplus/share-inbox-core': Core,
    '@/stores/proplus-store': { useProPlusStore: proplus },
    '@/stores/purchases-store': { usePurchasesStore: purchases },
    '@/stores/share-inbox-store': w.store,
  });
  const view = await render(h(hook.ShareInboxBoot));
  const emit = (state) => view.act(() => app.forEach((l) => l(state)));
  return { view, rights, purchases, proplus, emit, subscribed: () => subscribed };
}

test('起動：権利の確認の前・失敗・無料・Pro・失効・データが読めない時は読まず、1 件も消さない', async (tc) => {
  clockAt(tc);
  for (const [label, init, state] of [
    ['確認の前', { isInitialized: false }, null], ['確認の前で free に見える', { isInitialized: false, access: 'upsell' }, null],
    ['無料・Pro', { access: 'upsell' }, null], ['失効', { access: 'read_only' }, null], ['隠れた', { access: 'hidden' }, null],
    ['読み込み中', {}, { loadStatus: { status: 'loading' } }], ['読めない', {}, { loadStatus: { status: 'blocked', reason: 'read_error' } }],
    ['削除の途中', {}, { deleteIncomplete: true }], ['保存の結果が不明', {}, { saveUnknown: true }],
  ]) {
    const w = world();
    w.put(name(1));
    w.put(name(2), 'broken');
    const b = await boot(w, state ? { ...init, isInitialized: false } : init);
    if (state) {
      await b.view.act(() => b.proplus.setState(state));
      await b.view.act(() => b.purchases.setState({ isInitialized: true }));
    }
    await b.emit('background');
    await b.emit('active');
    assert.deepEqual([w.ids(), w.deletes(), w.names().length], [[], [], 2], label);
    await b.view.unmount();
  }
});

test('起動：期限の片付けは、権利の確認の前・無料でも動く', async (tc) => {
  clockAt(tc);
  const w = world();
  w.put(name(1), body({ at: NOW - 15 * DAY }));
  w.put(name(2));
  const b = await boot(w, { isInitialized: false, access: 'upsell' });
  assert.deepEqual([w.names(), w.ids()], [[name(2)], []]);
  await b.view.unmount();
});

test('権利の確認が済んだ時に読む。前面に戻るのを 3 回続けても、同じ一覧で 1 件も消えない', async (tc) => {
  clockAt(tc);
  const w = world();
  w.put(name(1));
  const b = await boot(w, { isInitialized: false });
  assert.deepEqual(w.ids(), []);
  await b.view.act(() => b.purchases.setState({ isInitialized: true }));
  assert.deepEqual(w.ids(), [name(1)]);
  w.put(name(2), body({ url: G2 }));
  for (let i = 0; i < 3; i++) {
    await b.emit('background');
    await b.emit('active');
  }
  assert.deepEqual([w.ids(), w.deletes()], [[name(1), name(2)], []]);
  await b.view.act(() => b.rights.setState({ access: 'read_only' }));
  assert.deepEqual([w.ids(), w.deletes()], [[], []]);
  await b.view.unmount();
});

test('共有の場所が無い Build：購読しない・読まない', async () => {
  const w = world({ containers: {} });
  const b = await boot(w);
  assert.deepEqual([b.subscribed(), w.log], [0, []]);
  await b.view.unmount();
});

// ─── 操作の流れ：保存が成功した時だけ消す ─────────────────────────────────────────

function flowTools(over = {}) {
  const consumed = [];
  const tools = {
    gate: Flow.createBusyGate(), deferral: Flow.createLeaveDeferral(), readTrips: async () => [{ id: 1 }], isFocused: () => true, getStackIndex: () => 1,
    getFallback: () => '/proplus', back() {}, replace() {}, fallbackError: 'x', unavailableError: 'y', setBusy() {}, setErrors() {}, setDeleting() {},
    consumeShared: (id) => consumed.push(id), ...over,
  };
  return { tools, consumed };
}

test('流れ：成功した時だけ消す。失敗・例外・形の違う結果・旅行が無い時は消さない。消すのに失敗しても保存は成功のまま', async () => {
  const run = (apply, opts, over) => {
    const f = flowTools(over);
    return Flow.runApplyFlow(Flow.buildApplyFlowDeps(f.tools, apply, opts)).then((action) => [action, f.consumed]);
  };
  const opts = { leaveOnSuccess: true, requireTripId: 1, sharedItemId: 'a' };
  assert.deepEqual(await run(async () => ({ ok: true }), opts), ['leave', ['a']]);
  assert.deepEqual(await run(async () => ({ ok: true }), opts, { isFocused: () => false }), ['none', ['a']], '画面を離れた後の成功でも消す');
  assert.deepEqual(await run(async () => ({ ok: false, errors: ['e'] }), opts), ['failed', []]);
  assert.deepEqual(await run(async () => { throw new Error('save'); }, opts), ['failed', []]);
  assert.deepEqual(await run(async () => undefined, opts), ['failed', []]);
  assert.deepEqual(await run(async () => ({ ok: true }), opts, { readTrips: async () => [] }), ['failed', []]);
  assert.deepEqual(await run(async () => ({ ok: true }), { leaveOnSuccess: true, sharedItemId: null }), ['leave', []]);
  assert.equal((await run(async () => ({ ok: true }), opts, { consumeShared: () => { throw new Error('io'); } }))[0], 'leave');
});

// ─── 画面（本物の react・流れ・store・ファイルの口） ──────────────────────────────

async function screen(w, o = {}) {
  const live = new Map();
  const cap = (type) => function Cap(props) {
    const id = React.useId();
    React.useEffect(() => { live.set(id, { type, props }); });
    React.useEffect(() => () => { live.delete(id); }, [id]);
    return h(type, null, typeof props.children === 'function' ? null : props.children);
  };
  const names = (...n) => Object.fromEntries(n.map((x) => [x, cap(x)]));
  const errorLine = cap('ThemedText');
  const alerts = [];
  const saves = [];
  const nav = { backs: 0 };
  const data = { current: seeded().s };
  const ctl = { hold: false, result: { ok: true } };
  const apply = (op) => new Promise((resolve) => {
    saves.push({ op, finish: (r = ctl.result) => resolve(r) });
    if (!ctl.hold) resolve(ctl.result);
  });
  const activeTrip = { id: 1, name: '旅', started_at: '2026-12-08T00:00:00', ended_at: null };
  const rights = create(() => ({ access: o.access ?? 'full' }));
  const i18n = { useT: () => t, useAppLanguage: () => 'ja' };
  const useOpenedTrip = () => Opened.OPENED_TRIP_IDLE;
  const useApplyFlow = load('hooks/use-apply-flow.ts', {
    'expo-router': { router: { back: () => { nav.backs++; }, replace: () => { nav.backs++; } }, useFocusEffect: () => {}, useNavigation: () => ({ isFocused: () => true, getState: () => ({ index: 1 }) }) },
    '@/hooks/use-trip-reader': { useTripReader: () => ({ readAllTrips: async () => [{ id: 1 }] }) },
    '@/i18n': i18n,
    '@/lib/proplus/screen-flow-core': Flow,
    '@/stores/proplus-store': { useProPlusStore: (sel) => sel({ apply }) },
    '@/stores/share-inbox-store': w.store,
  });
  const forbidden = () => { throw new Error('公開フラグが偽の時は呼ばない'); };
  const useItineraryImport = load('hooks/use-itinerary-import.ts', {
    'expo-router': { useFocusEffect: () => {} },
    'react-native': { AppState: { addEventListener: () => ({ remove() {} }) } },
    '@/config/feature-flags': { SHOW_ITINERARY_IMPORT: false, DEV_PRO_PLUS_PREVIEW: false, PRO_PLUS_QA: false },
    '@/hooks/use-opened-trip': { useOpenedTrip },
    '@/i18n': i18n,
    '@/lib/ai/ai-gateway-client': { getAiGateway: forbidden },
    '@/lib/ai/ai-itinerary-consent': { hasAiItineraryConsent: forbidden, saveAiItineraryConsent: forbidden },
    '@/lib/proplus/events-screen-core': Events,
    '@/lib/proplus/itinerary-draft-core': ItineraryDraft,
    '@/lib/proplus/itinerary-read-core': ItineraryRead,
    '@/lib/proplus/itinerary-screen-core': ItineraryScreen,
    '@/lib/proplus/opened-trip-core': Opened,
    '@/lib/proplus/proplus-store-core': { newLocalId: forbidden },
    '@/lib/proplus/screen-flow-core': Flow,
  });
  const params = create(() => ({ from: o.from ?? 'share' }));
  const Screen = load('app/proplus/import.tsx', {
    'expo-router': { useLocalSearchParams: () => ({ from: params((s) => s.from) }) },
    'react-native': { ScrollView: host('scroll'), View: host('view'), Switch: cap('Switch'), Alert: { alert: (...a) => alerts.push(a) } },
    '@/components/proplus/itinerary-read-panel': names('ItineraryReadPanel'),
    '@/components/proplus/itinerary-review': names('ItineraryReview'),
    '@/components/proplus/map-link-paste-button': names('MapLinkPasteButton'),
    '@/components/proplus/no-trip-guide': names('NoTripGuide'),
    '@/components/proplus/proplus-ui': { ProPlusError: o.ProPlusError ?? (({ children }) => [children].flat().map((line) => h(errorLine, { key: line, style: 'error' }, line))), ...names('AccessNotice', 'Chip', 'Notice'), pp: {}, joinSubParts: (p) => p.filter(Boolean).join('・') },
    '@/components/themed-text': names('ThemedText'),
    '@/components/ui/FormInput': names('FormInput'),
    '@/components/ui/KeyboardDoneBar': names('KeyboardDoneBar'),
    '@/components/ui/PrimaryButton': names('PrimaryButton'),
    '@/components/ui/SecondaryButton': names('SecondaryButton'),
    '@/hooks/use-apply-flow': useApplyFlow,
    '@/hooks/use-discard-guard': { useDiscardGuard: (active, keys, discard) => { ctl.guard = active; ctl.discard = discard; } },
    '@/hooks/use-itinerary-import': o.itinerary ? { useItineraryImport: () => o.itinerary } : useItineraryImport,
    '@/hooks/use-opened-trip': { useOpenedTrip },
    '@/hooks/use-proplus': { useProPlusAccess: () => rights((s) => s.access), useProPlusData: () => ({ data: data.current, loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false }) },
    '@/i18n': i18n,
    '@/lib/proplus/device-services': { deviceTimeZone: () => 'Asia/Tokyo' },
    '@/lib/proplus/edit-screen-common-core': Common,
    '@/lib/proplus/events-screen-core': Events,
    '@/lib/proplus/import-core': ImportCore,
    '@/lib/proplus/import-screen-core': ImportScreenCore,
    '@/lib/proplus/itinerary-screen-core': ItineraryScreen,
    '@/lib/proplus/opened-trip-core': Opened,
    '@/lib/proplus/screen-flow-core': Flow,
    '@/lib/proplus/share-inbox-core': Core,
    '@/lib/proplus/trip-events-core': TripEvents,
    '@/stores/share-inbox-store': w.store,
    '@/stores/trip-store': { useTripStore: (sel) => sel({ activeTrip }) },
  }).default;
  const view = await render(h(Screen));
  const all = (type) => [...live.values()].filter((c) => c.type === type).map((c) => c.props);
  const find = (type, key, value) => all(type).find((p) => p[key] === value);
  const api = {
    view, saves, ctl, nav, alerts, rights, params,
    texts: () => all('ThemedText').map((p) => p.children),
    act: (run) => view.act(async () => { run(); await flush(); }),
    nameInput: () => find('FormInput', 'label', t('proplus.place.name.label')),
    input: () => find('FormInput', 'label', t('proplus.import.input.label')),
    add: () => find('PrimaryButton', 'title', t('proplus.ui.add')),
    discard: () => find('SecondaryButton', 'title', t('shareInbox.discard')),
    all,
    async type(value) { await api.act(() => api.nameInput().onChangeText(value)); },
    async save() { await api.act(() => api.add().onPress()); },
  };
  return api;
}

function filled(tc, items) {
  clockAt(tc);
  const w = world();
  items.forEach(([n, url], i) => w.put(n, body({ url, at: NOW - DAY + i })));
  w.store.refreshShareInbox(true);
  return w;
}
const urlOf = (s) => {
  const r = s.saves.at(-1).op(seeded().s, { ...clock(), t });
  return r.state.places.at(-1).mapUrl;
};

test('画面：1 件目が入る。保存が成功したら、その 1 件だけを消して次へ（戻らない）。最後の 1 件の後は戻る', async (tc) => {
  const w = filled(tc, [[name(1), G], [name(2), G2]]);
  const s = await screen(w);
  assert.equal(s.nameInput().value, '', '名前は利用者が入れる');
  assert.equal(s.saves.length, 0, '開いただけでは保存しない');
  await s.type('一軒目');
  await s.save();
  assert.equal(urlOf(s), G);
  assert.deepEqual([w.names(), w.deletes(), s.nav.backs], [[name(2)], [`delete ${name(1)}`], 0]);
  assert.equal(s.nameInput().value, '', '次の 1 件の空のフォーム');
  await s.type('二軒目');
  await s.save();
  assert.equal(urlOf(s), G2);
  assert.deepEqual([w.names(), s.nav.backs], [[], 1]);
});

test('画面：保存が失敗したら残る。もう一度押して成功したら消える', async (tc) => {
  const w = filled(tc, [[name(1), G]]);
  const s = await screen(w);
  await s.type('店');
  s.ctl.result = { ok: false, errors: ['保存できません'] };
  await s.save();
  assert.deepEqual([w.names(), w.ids(), s.nav.backs], [[name(1)], [name(1)], 0]);
  assert.equal(s.nameInput().value, '店');
  s.ctl.result = { ok: true };
  await s.save();
  assert.deepEqual([w.names(), s.nav.backs], [[], 1]);
});

test('画面（受け箱の確認）：保存の失敗は、本物の部品で 1 回読む。開いただけでは読まず、もう一度の失敗はまた読む', async (tc) => {
  const said = [];
  const announce = load('hooks/use-announce.ts', { 'react-native': { AccessibilityInfo: { announceForAccessibility: (x) => said.push(x) }, Platform: { OS: 'ios' } } });
  const ui = load('components/proplus/proplus-ui.tsx', {
    'expo-router': { router: {}, useIsFocused: () => true },
    'react-native': { Pressable: host('pressable'), View: host('view'), StyleSheet: { create: (x) => x } },
    '@/components/themed-text': { ThemedText: host('text') },
    '@/hooks/use-announce': announce,
    '@/hooks/use-proplus': { useRightsSettled: () => true, useRightsState: () => 'settled' },
    '@/i18n': { useT: () => t },
    '@/theme/tokens': { color: {}, radius: {}, spacing: {} },
  });
  const w = filled(tc, [[name(1), G]]);
  const s = await screen(w, { ProPlusError: ui.ProPlusError });
  await s.type('店');
  assert.deepEqual(said, []);
  s.ctl.result = { ok: false, errors: ['保存できません'] };
  await s.save();
  await s.type('店 2');
  assert.deepEqual(said, ['保存できません']);
  // 保存を待っている間に前の失敗が消え、また失敗する（ファイルへの保存は待ちが入る）
  s.ctl.hold = true;
  await s.save();
  await s.act(() => s.saves.at(-1).finish({ ok: false, errors: ['保存できません'] }));
  assert.deepEqual(said, ['保存できません', '保存できません']);
});

test('画面：保存の途中は 2 回押しても 1 回。途中で画面を閉じても、成功した後に消す。失敗なら残る', async (tc) => {
  for (const ok of [true, false]) {
    tc.mock.timers.reset();
    const w = filled(tc, [[name(1), G]]);
    const s = await screen(w);
    await s.type('店');
    s.ctl.hold = true;
    await s.act(() => { const add = s.add(); add.onPress(); add.onPress(); });
    assert.equal(s.saves.length, 1);
    assert.equal(s.discard().disabled, true, '保存の途中は捨てられない');
    await s.act(() => s.discard().onPress());
    assert.equal(s.alerts.length, 0);
    assert.equal(w.names().length, 1, '保存の途中はまだ消さない');
    await s.view.unmount();
    s.saves[0].finish({ ok });
    await flush();
    assert.deepEqual(w.names(), ok ? [] : [name(1)]);
  }
});

test('画面：前面に戻るのを 3 回続けても、打った名前は消えない・入れ直さない', async (tc) => {
  const w = filled(tc, [[name(1), G]]);
  const s = await screen(w);
  await s.type('打った名前');
  w.put(name(0), body({ url: G2, at: NOW - 3 * DAY }));
  for (let i = 0; i < 3; i++) await s.act(() => w.store.refreshShareInbox(true));
  assert.equal(s.nameInput().value, '打った名前');
  await s.save();
  assert.equal(urlOf(s), G);
  assert.deepEqual(w.names(), [name(0)], '入っていた 1 件を消す（先頭ではない）');
});

test('画面：別のリンクを貼り直して保存した時は、受け箱を消さない', async (tc) => {
  const w = filled(tc, [[name(1), G], [name(2), 'https://maps.app.goo.gl/other']]);
  const s = await screen(w);
  await s.act(() => s.all('MapLinkPasteButton')[0].onPaste(G2));
  await s.type('別の店');
  await s.save();
  assert.equal(urlOf(s), G2);
  assert.deepEqual([w.names(), s.nav.backs], [[name(1), name(2)], 1]);
});

test('画面：「捨てる」は確認を 1 回。やめれば残り、捨てれば入っていた 1 件だけを消して次へ。最後は空の画面', async (tc) => {
  const w = filled(tc, [[name(1), G], [name(2), G2]]);
  const s = await screen(w);
  await s.act(() => s.discard().onPress());
  assert.equal(s.alerts.length, 1);
  assert.deepEqual(s.alerts[0].slice(0, 2), [t('shareInbox.discard.title'), t('shareInbox.discard.body')]);
  assert.equal(s.alerts[0][2][0].style, 'cancel');
  assert.equal(s.alerts[0][2][0].onPress, undefined);
  assert.equal(w.names().length, 2, '聞いただけでは消さない');
  await s.act(() => s.alerts[0][2][1].onPress());
  assert.deepEqual(w.names(), [name(2)]);
  await s.type('二');
  await s.save();
  assert.equal(urlOf(s), G2);

  tc.mock.timers.reset();
  const one = filled(tc, [[name(3), G]]);
  const last = await screen(one);
  await last.act(() => last.discard().onPress());
  await last.act(() => last.alerts[0][2][1].onPress());
  assert.deepEqual(one.names(), []);
  assert.deepEqual([last.nameInput(), last.add(), last.discard()], [undefined, undefined, undefined]);
  assert.equal(last.saves.length, 0);
});

test('画面：共有から開いていなければ受け箱を使わない。権利が無ければ入れない・消さない', async (tc) => {
  const w = filled(tc, [[name(1), G]]);
  const normal = await screen(w, { from: 'map' });
  assert.deepEqual([normal.add(), normal.discard()], [undefined, undefined]);
  await normal.view.unmount();
  for (const access of ['read_only', 'upsell', 'hidden']) {
    const s = await screen(w, { access });
    assert.deepEqual([s.add(), s.discard()], [undefined, undefined], access);
    await s.view.unmount();
  }
  assert.deepEqual([w.names(), w.deletes()], [[name(1)], []]);
});

test('画面：地図のリンクでない共有は入力欄に入り、保存できない。捨てられる', async (tc) => {
  const w = filled(tc, [[name(1), 'https://example.com/shop']]);
  const s = await screen(w);
  assert.equal(s.input().value, 'https://example.com/shop');
  assert.equal(s.add(), undefined);
  assert.ok(s.discard());
  assert.equal(w.names().length, 1);
});

test('画面：欄を消した後に別の 1 件が先頭になっても、勝手に入れ直さない', async (tc) => {
  const w = filled(tc, [[name(1), 'https://example.com/shop']]);
  const s = await screen(w);
  await s.act(() => s.input().onChangeText(''));
  w.put(name(0), body({ url: G2, at: NOW - 3 * DAY }));
  await s.act(() => w.store.refreshShareInbox(true));
  assert.equal(s.input().value, '');
  assert.equal(s.add(), undefined);
});

test('画面：最後の 1 件を捨てた後に手で打った物は、次の共有が届いても消えない', async (tc) => {
  const w = filled(tc, [[name(1), G]]);
  const s = await screen(w);
  await s.act(() => s.discard().onPress());
  await s.act(() => s.alerts[0][2][1].onPress());
  await s.act(() => s.input().onChangeText('手で打った'));
  w.put(name(2), body({ url: G2 }));
  await s.act(() => w.store.refreshShareInbox(true));
  assert.equal(s.input().value, '手で打った');
  assert.deepEqual(w.names(), [name(2)]);
});

// ─── 一部だけの保存では消さない ───────────────────────────────────────────────────

test('画面：地図のリンクが 2 つある共有は、片方では消さず、この起動で両方を保存したら消す', async (tc) => {
  clockAt(tc);
  const w = world();
  w.put(name(1), body({ url: null, text: `A ${G}\nB ${G2}` }));
  w.put(name(2), body({ url: 'https://maps.app.goo.gl/next' }));
  w.store.refreshShareInbox(true);
  const s = await screen(w);
  await s.act(() => s.all('Chip').find((p) => p.label.includes('1')).onPress());
  await s.type('店');
  await s.save();
  assert.equal(s.saves.length, 1);
  assert.deepEqual([w.names(), w.deletes(), s.nav.backs], [[name(1), name(2)], [], 1]);
  await s.view.unmount();

  const pick = async (screenNow, url) => {
    await screenNow.act(() => screenNow.all('Chip').find((p) => p.label.includes(url === G ? '1' : '2')).onPress());
    await screenNow.type('店');
    await screenNow.save();
    assert.equal(urlOf(screenNow), url);
  };
  const again = await screen(w);
  await pick(again, G);
  assert.equal(w.names().length, 2, '同じ物をもう一度では消えない');
  await again.view.unmount();
  const second = await screen(w);
  second.ctl.result = { ok: false, errors: ['x'] };
  await pick(second, G2);
  assert.equal(w.names().length, 2, '失敗は数えない');
  second.ctl.result = { ok: true };
  await second.save();
  assert.deepEqual([w.names(), second.nav.backs], [[name(2)], 0], '全部そろって消え、次の 1 件へ');
  assert.equal(second.nameInput().value, '');
});

function fakeItinerary(drafts, extra = {}) {
  const it = {
    screen: ItineraryScreen.ITINERARY_SCREEN_EMPTY, view: null, offered: false, reading: false, readView: { show: false },
    input: () => { it.view = {}; }, pressAdd: () => drafts, tripRange: undefined, ...extra,
  };
  return it;
}
const draft = (selected = true) => ({ key: 'k', selected, lines: null, itinerary: { originLines: [], rootTextId: 't', readStart: '' }, event: { time: '', endTime: '' } });
const review = (s) => s.all('ItineraryReview')[0];

test('画面（旅程の確認）：読み取った行を全部追加した時だけ消す。「捨てる」も在り、読み取りの途中は押せない', async (tc) => {
  for (const [drafts, gone] of [[[draft(), draft()], true], [[draft(), draft(false)], false]]) {
    tc.mock.timers.reset();
    const w = filled(tc, [[name(1), G]]);
    const s = await screen(w, { itinerary: fakeItinerary(drafts) });
    assert.ok(s.discard(), '確認の画面にも捨てる');
    await s.act(() => review(s).onAdd());
    assert.equal(s.saves.length, 1);
    assert.deepEqual([w.names(), s.nav.backs], [gone ? [] : [name(1)], 1], String(gone));
    await s.view.unmount();
  }
  tc.mock.timers.reset();
  const w = filled(tc, [[name(1), G]]);
  const s = await screen(w, { itinerary: fakeItinerary([draft()], { reading: true }) });
  assert.equal(s.discard().disabled, true);
  await s.act(() => s.discard().onPress());
  assert.equal(s.alerts.length, 0);
});

test('画面：欄を打ち直した後の旅程の追加では消さない', async (tc) => {
  const w = filled(tc, [[name(1), G]]);
  const it = fakeItinerary([draft()], { input: () => {} });
  const s = await screen(w, { itinerary: it });
  await s.act(() => { it.view = {}; s.input().onChangeText('別の旅程'); });
  await s.act(() => w.store.refreshShareInbox(true));
  await s.act(() => review(s).onAdd());
  assert.deepEqual([w.names(), s.nav.backs], [[name(1)], 1]);
});

test('全部追加したか：選んでいない行・続き・残り・飛ばした行が在れば違う', () => {
  const base = ItineraryScreen.ITINERARY_SCREEN_EMPTY;
  const all = (screenState, drafts = [draft()]) => ItineraryScreen.itineraryTookAll(screenState, drafts);
  const line = { rootTextId: 't', line: 1, text: '寿司' };
  assert.equal(all(base), true);
  assert.equal(all(base, [draft(false)]), false);
  assert.equal(all({ ...base, continuation: { kind: 'unavailable' } }), false);
  assert.equal(all({ ...base, remainder: [line] }), false);
  assert.equal(all({ ...base, skipped: [line] }), false);
  assert.equal(all({ ...base, processed: [line] }), true, '予定にしなかった行は数えない');
});

// ─── 画面が 2 枚・開き直し ─────────────────────────────────────────────────────────

test('画面が 2 枚：片方で最後の 1 件を保存すると、もう片方のフォームも空になる', async (tc) => {
  const w = filled(tc, [[name(1), G]]);
  const a = await screen(w);
  const b = await screen(w);
  await a.type('店');
  await a.save();
  await b.act(() => {});
  assert.deepEqual([b.add(), b.nameInput(), b.discard()], [undefined, undefined, undefined]);
  assert.equal(a.nameInput().value, '店', '保存して戻る側は作り直さない');
  assert.equal(a.nav.backs, 1);
});

test('画面が 2 枚：打ちかけのフォームは、別の画面の保存で消えない。その後の保存は受け箱に印を付けない', async (tc) => {
  for (const items of [[[name(1), G]], [[name(1), G], [name(2), G2]]]) {
    tc.mock.timers.reset();
    const w = filled(tc, items);
    const a = await screen(w);
    const b = await screen(w);
    await b.type('打ちかけ');
    await a.type('店');
    await a.save();
    await b.act(() => {});
    assert.equal(b.nameInput().value, '打ちかけ', String(items.length));
    assert.equal(b.discard(), undefined);
    await b.save();
    assert.equal(urlOf(b), G);
    assert.deepEqual(w.names(), items.slice(1).map(([n]) => n), '次の 1 件は消さない');
    await a.view.unmount();
    await b.view.unmount();
  }
});

test('画面が 2 枚：変えていないフォームは、次の 1 件へ作り直す。失敗した後のフォームも別の画面の保存で消えない', async (tc) => {
  const w = filled(tc, [[name(1), G], [name(2), G2]]);
  const a = await screen(w);
  const b = await screen(w);
  await a.type('店');
  await a.save();
  await b.act(() => {});
  await b.type('二');
  await b.save();
  assert.equal(urlOf(b), G2);
  assert.deepEqual(w.names(), []);

  tc.mock.timers.reset();
  const other = filled(tc, [[name(3), G], [name(4), G2]]);
  const c = await screen(other);
  const d = await screen(other);
  await d.type('失敗する');
  d.ctl.result = { ok: false, errors: ['x'] };
  await d.save();
  await c.type('店');
  await c.save();
  await d.act(() => {});
  assert.equal(d.nameInput().value, '失敗する');
});

test('画面：読み取り中と、読み取った確認の画面は、戻る時に聞く', async (tc) => {
  const w = filled(tc, [[name(1), G]]);
  const reading = await screen(w, { itinerary: fakeItinerary([draft()], { reading: true }) });
  assert.equal(reading.ctl.guard, true);
  await reading.view.unmount();
  const it = fakeItinerary([draft()]);
  const s = await screen(w, { itinerary: it });
  assert.equal(s.ctl.guard, false);
  it.screen = { ...ItineraryScreen.ITINERARY_SCREEN_EMPTY, review: { drafts: [] } };
  await s.act(() => w.store.useShareInboxStore.setState((x) => ({ items: [...x.items] })));
  assert.equal(s.ctl.guard, true);
});

test('保存の途中で戻って開き直す：保存が済むと、開き直した画面の 1 件は消える', async (tc) => {
  const w = filled(tc, [[name(1), G]]);
  const a = await screen(w);
  await a.type('店');
  a.ctl.hold = true;
  await a.save();
  await a.view.unmount();
  const b = await screen(w);
  assert.ok(b.nameInput());
  await b.act(() => a.saves[0].finish({ ok: true }));
  assert.deepEqual([b.add(), b.nameInput()], [undefined, undefined]);
});

test('2 件以上で、保存の途中に一覧が読めなくなっても、保存済みのフォームは残らない', async (tc) => {
  const w = filled(tc, [[name(1), G], [name(2), G2]]);
  const s = await screen(w);
  await s.type('店');
  s.ctl.hold = true;
  await s.save();
  w.fail.list = true;
  await s.act(() => w.store.refreshShareInbox(true));
  await s.act(() => s.saves[0].finish({ ok: true }));
  assert.deepEqual([s.add(), s.nameInput(), s.nav.backs], [undefined, undefined, 0]);
});

test('画面：失敗の文は、捨てた後の次の 1 件に残らない', async (tc) => {
  const w = filled(tc, [[name(1), G], [name(2), G2]]);
  const s = await screen(w);
  await s.type('店');
  s.ctl.result = { ok: false, errors: ['保存できません'] };
  await s.save();
  assert.ok(s.texts().includes('保存できません'));
  await s.act(() => s.discard().onPress());
  await s.act(() => s.alerts[0][2][1].onPress());
  assert.ok(!s.texts().includes('保存できません'));
  assert.ok(s.nameInput());
});

test('画面：開いた後に書けなくなったら「捨てる」を出さない', async (tc) => {
  const w = filled(tc, [[name(1), G]]);
  const s = await screen(w);
  await s.type('店');
  await s.act(() => s.rights.setState({ access: 'read_only' }));
  assert.equal(s.discard(), undefined);
  assert.equal(w.names().length, 1);
});

test('画面：共有の 1 件を開いて何も変えなければ、戻る時に聞かない。変えたら聞く', async (tc) => {
  const w = filled(tc, [[name(1), G]]);
  const s = await screen(w);
  assert.equal(s.ctl.guard, false);
  await s.act(() => s.input().onBlur());
  assert.equal(s.ctl.guard, false, '欄を離れただけ');
  await s.type('あ');
  assert.equal(s.ctl.guard, true);
  tc.mock.timers.reset();
  const other = filled(tc, [[name(2), G]]);
  const b = await screen(other);
  await b.act(() => b.input().onChangeText('x'));
  assert.equal(b.ctl.guard, true);
  tc.mock.timers.reset();
  const plain = filled(tc, [[name(3), G]]);
  const c = await screen(plain, { from: 'map' });
  assert.equal(c.ctl.guard, false);
  await c.act(() => c.input().onChangeText('x'));
  assert.equal(c.ctl.guard, true, '受け箱でない時は今のまま');
});

test('画面：入力中に共有のリンクが来て「破棄」を選ぶと、前の入力は消え、共有の 1 件が入る', async (tc) => {
  const w = filled(tc, [[name(1), G]]);
  const s = await screen(w, { from: 'map' });
  await s.act(() => s.input().onChangeText('打ちかけ'));
  assert.equal(s.ctl.guard, true);
  // `x/trip/import` の確認で「破棄」（戻す処理）→ 同じ画面の経路の引数が替わる
  await s.act(() => s.ctl.discard());
  await s.act(() => s.params.setState({ from: 'share' }));
  assert.equal(s.ctl.guard, false, '共有の 1 件を開いて何も変えていない');
  assert.equal(s.input().value, '');
  await s.type('店');
  await s.save();
  assert.equal(urlOf(s), G);
  assert.deepEqual(w.names(), []);
});

test('画面：共有の 1 件を直した後に「破棄」すると、直しは消え、同じ 1 件が入り直す', async (tc) => {
  const w = filled(tc, [[name(1), G]]);
  const s = await screen(w);
  await s.type('打ちかけ');
  await s.act(() => s.ctl.discard());
  assert.equal(s.nameInput().value, '');
  assert.equal(s.ctl.guard, false);
  assert.deepEqual(w.names(), [name(1)], '受け箱は消さない');
});

test('画面：保存に失敗した後に「破棄」すると、失敗の文も残らない', async (tc) => {
  const w = filled(tc, [[name(1), G]]);
  const s = await screen(w);
  s.ctl.result = { ok: false, errors: ['保存できませんでした'] };
  await s.type('店');
  await s.save();
  assert.ok(s.texts().includes('保存できませんでした'));
  await s.act(() => s.ctl.discard());
  assert.equal(s.texts().includes('保存できませんでした'), false);
});

test('画面：「破棄」で作り直したフォームは「変えていない」に戻る（別の画面がその 1 件を保存すると、次の 1 件へ作り直す）', async (tc) => {
  const w = filled(tc, [[name(1), G], [name(2), G2]]);
  const s = await screen(w);
  await s.type('打ちかけ');
  await s.act(() => s.ctl.discard());
  await s.act(() => w.store.consumeSharedItem(name(1)));
  await s.type('二軒目');
  await s.save();
  assert.equal(urlOf(s), G2);
});

// ─── 読み直し・削除の続き ───────────────────────────────────────────────────────────

test('消せなかった物は、読み直しの時にもう一度消す', (tc) => {
  clockAt(tc);
  const w = world();
  w.put(name(1));
  w.put(name(2), body({ url: G2 }));
  w.store.refreshShareInbox(true);
  w.fail.delete = true;
  w.store.consumeSharedItem(name(1));
  w.store.refreshShareInbox(true);
  assert.equal(w.names().length, 2);
  w.fail.delete = false;
  w.store.refreshShareInbox(false);
  assert.equal(w.names().length, 2, '読んでよくない間は触らない');
  w.store.refreshShareInbox(true);
  assert.deepEqual([w.names(), w.ids()], [[name(2)], [name(2)]]);
});

test('削除の続き：始めた時刻より前に受け取った物だけ。時刻の分からない物は消す。消せない物が在っても残りは消して、投げる', () => {
  const w = world();
  w.put(name(1), body({ at: NOW - 1 }));
  w.put(name(2), body({ at: NOW }));
  w.put(name(3), body({ at: NOW + 1000 }), NOW - DAY);
  w.put(name(4), 'broken', null);
  w.put(name(5), 'broken', NOW - 1);
  w.put(name(6), 'broken', NOW + 1);
  w.portModule.shareInbox().removeAll(NOW);
  assert.deepEqual(w.names(), [name(2), name(3), name(6)]);
  w.fail.only = name(2);
  assert.throws(() => w.portModule.shareInbox().removeAll());
  assert.deepEqual(w.names(), [name(2)]);
});

test('削除（本物の engine）：1 回目は全部。続きの回は、削除を始めた後に共有した物を残す', async () => {
  for (const kind of ['px06', 'px08']) {
    const w = world();
    const env = createFakeEnv();
    const layout = Storage.makeNativeLayout('file:///doc/');
    env.put(layout.v2.main, JSON.stringify(V2.EMPTY_PROPLUS_STATE_V2));
    let clockNow = NOW;
    const make = () => E.createProPlusEngine({
      io: env.io, kv: env.kv, layout, attachmentsEnabled: true, now: () => new Date(clockNow), newId: () => 'id', getT: () => t, hooks: storeHooks(w, null),
    });
    const engine = make();
    await engine.load();
    engine.setAccess('full');
    if (kind === 'px08') env.kvStore.set('all_data_delete_pending_v1', JSON.stringify({ v: 1, startedAt: new Date(NOW).toISOString(), stage: 'started', maxTripId: 3, maxHistoryId: 9 }));
    const run = (keepNewShared) => (kind === 'px06' ? engine.deleteAll({ confirmed: true }) : engine.resetAll({ confirmed: true, keepNewShared }));
    w.put(name(1), body({ at: NOW - DAY }));
    w.put(name(2), body({ at: NOW + DAY }));
    w.fail.only = name(1);
    await run();
    assert.deepEqual(w.names(), [name(1)], `${kind}：1 回目は未来の時刻の物も消す`);
    w.put(name(3), body({ at: NOW + 1000 }));
    w.fail.only = null;
    clockNow = NOW + 5000;
    if (kind === 'px06') await make().load();
    else await run(true);
    assert.deepEqual(w.names(), [name(3)], kind);
  }
});

test('削除（本物の engine）：「すべて削除」は、前の回の Pro+ の印が在っても全部消す', async () => {
  const w = world();
  const env = createFakeEnv();
  const layout = Storage.makeNativeLayout('file:///doc/');
  env.put(layout.v2.main, JSON.stringify(V2.EMPTY_PROPLUS_STATE_V2));
  const engine = E.createProPlusEngine({ io: env.io, kv: env.kv, layout, attachmentsEnabled: true, now: () => new Date(NOW), newId: () => 'id', getT: () => t, hooks: storeHooks(w, null) });
  await engine.load();
  env.kvStore.set('proplus_delete_pending_v1', JSON.stringify({ startedAt: new Date(NOW - DAY).toISOString() }));
  env.kvStore.set('all_data_delete_pending_v1', JSON.stringify({ v: 1, startedAt: new Date(NOW).toISOString(), stage: 'started', maxTripId: 3, maxHistoryId: 9 }));
  w.put(name(1), body({ at: NOW + 1000 }));
  await engine.resetAll({ confirmed: true, keepNewShared: false });
  assert.deepEqual(w.names(), []);
});

test('起動：データが変わった時・削除の途中や保存の不明が変わった時に読み直す。期限の片付けは起動の 1 回だけ', async (tc) => {
  clockAt(tc);
  const w = world();
  w.put(name(1));
  const b = await boot(w);
  w.put(name(2), body({ url: G2 }));
  await b.view.act(() => b.proplus.setState({ data: {} }));
  assert.deepEqual(w.ids(), [name(1), name(2)]);
  await b.view.act(() => b.proplus.setState({ deleteIncomplete: true }));
  assert.deepEqual(w.ids(), []);
  await b.view.act(() => b.proplus.setState({ deleteIncomplete: false }));
  assert.equal(w.ids().length, 2);
  w.put(name(3), body({ at: NOW - 30 * DAY }));
  await b.emit('background');
  await b.emit('active');
  await b.view.act(() => b.proplus.setState({ data: {} }));
  await b.view.act(() => b.purchases.setState({ isInitialized: false }));
  await b.view.act(() => b.purchases.setState({ isInitialized: true }));
  assert.deepEqual([w.deletes(), w.names().length], [[], 3]);
  await b.view.unmount();
});

test('App Group は公開版が先', () => {
  const { appGroups } = Companion.APPLE_COMPANION_NATIVE;
  const location = load('lib/proplus/apple-shared-location.ts', { '@/config/apple-companion': Companion, expo: {}, 'react-native': {} });
  assert.deepEqual(location.findAppGroup({ [appGroups['dev-isolated']]: 'd', [appGroups.prod]: 'p' }), { root: 'p', variant: 'prod' });
  assert.deepEqual(location.findAppGroup({ [appGroups['dev-isolated']]: 'd' }), { root: 'd', variant: 'dev-isolated' });
});

// ─── 案内の置き場 ─────────────────────────────────────────────────────────────────

const SNAPSHOT = { loaded: true, closed: new Set() };

test('案内の置き場：ホームに 1 つ。予定は書ける時だけで、開いている旅行を渡す', async () => {
  const names = (...n) => Object.fromEntries(n.map((x) => [x, host(x)]));
  const fn = () => 0;
  const Home = load('app/proplus/index.tsx', {
    'expo-router': { router: {} }, 'react-native': { ScrollView: host('scroll') },
    '@/components/domain/DevPlanSection': { useDevPlanNoticeText: () => null },
    '@/components/proplus/no-trip-guide': names('NoTripGuide'),
    '@/components/proplus/plan-compare': { PRO_PLUS_FEATURE_ROUTES: {}, ...names('ProPlusFeatureList') },
    '@/components/proplus/proplus-ui': { ...names('AccessNotice', 'Notice'), pp: {} },
    '@/components/proplus/share-inbox-notice': { ShareInboxNotice: () => h('view', null, 'INBOX') },
    '@/components/themed-text': names('ThemedText'), '@/components/ui/SectionCard': names('SectionCard'), '@/components/ui/SettingRow': names('SettingRow'),
    '@/config/assist-gate': { canConsult: () => false }, '@/config/feature-flags': { PRO_PLUS_QA: false },
    '@/hooks/use-proplus': { useProPlusAccess: () => 'full', useProPlusData: () => ({ data: { places: [], events: [] }, loadStatus: { status: 'ok' } }), useProPlusFeatures: () => ({ features: [] }), useProPlusSimulated: () => false, useNoContract: () => false, useRightsSettled: () => true, useRightsState: () => 'settled' },
    '@/hooks/use-purchases': { usePlanTier: () => 'proplus' }, '@/i18n': { useT: () => t },
    '@/lib/proplus/attachments-screen-core': { countLiveAttachments: fn }, '@/lib/proplus/lists-screen-core': { countLiveListItems: fn },
    '@/lib/proplus/no-trip-guide-core': { showHomeNoTripGuide: () => false }, '@/lib/proplus/notes-screen-core': { countLiveNotes: fn }, '@/lib/proplus/home-counts-core': { homeTripData: (d) => d },
    '@/lib/proplus/reminders-screen-core': { countLiveReminders: fn }, '@/lib/proplus/proplus-purchase-core': { tierLabel: () => '' },
    '@/stores/trip-store': { useTripStore: (sel) => sel({ activeTrip: null }) },
  }).default;
  const home = await render(h(Home));
  assert.equal(home.text().split('INBOX').length, 2);

  const source = readSource(new URL('../../app/proplus/schedule.tsx', import.meta.url));
  const notices = (o) => findAll(mountScreen(source, {
    access: 'full', blocked: null, status: 'ready', deviceTz: 'Asia/Tokyo', nowMs: NOW, params: {}, data: { events: [], places: [] },
    activeTrip: { id: 1, name: '旅', started_at: null, ended_at: null }, ...o,
  }).render(), 'ShareInboxNotice');
  assert.equal(notices().length, 1);
  assert.deepEqual(notices({ params: { tripId: '7' }, openedRows: { 7: { id: 7, name: '終', started_at: null, ended_at: '2026-12-01T00:00:00' } } }).map((n) => n.props.query), [{ tripId: '7' }]);
  for (const access of ['read_only', 'upsell']) assert.equal(notices({ access }).length, 0, access);

  // 旅行タブの Pro+ の区画（UX-02 U8b）：知らせは 1 つ。引数を渡さない（使用中の旅行）
  const queries = [];
  const Plus = load('components/proplus/trip-tab-plus.tsx', {
    'react-native': { StyleSheet: { create: (o) => o } },
    '@/components/domain/DevPlanSection': { useDevPlanNoticeText: () => null },
    '@/components/proplus/proplus-ui': { ...names('AccessNotice', 'Notice'), pp: {} },
    '@/components/proplus/share-inbox-notice': { ShareInboxNotice: (props) => { queries.push(props.query); return h('view', null, 'INBOX'); } },
    '@/components/proplus/trip-hub-sections': { tripHubRenderers: () => ({}) },
    '@/components/themed-text': names('ThemedText'), '@/components/ui/SecondaryButton': names('SecondaryButton'), '@/components/ui/SectionCard': names('SectionCard'),
    '@/config/assist-gate': { canConsult: () => false }, '@/config/feature-flags': { PRO_PLUS_QA: false },
    '@/hooks/use-proplus': { useProPlusDataOnFocus: () => ({ data: {}, loadStatus: { status: 'ok' } }), useProPlusSimulated: () => false, useRightsSettled: () => true },
    '@/hooks/use-rate-labels': { useRateLabels: () => ({}) }, '@/hooks/use-trip-hub': { useTripHub: () => ({ access: 'full', plus: { kind: 'ready' } }) },
    '@/i18n': { useT: () => t, useAppLanguage: () => 'ja' }, '@/i18n/region-format': { REGION_FORMAT: {} },
    '@/lib/proplus/device-services': { deviceTimeZone: () => 'Asia/Tokyo' }, '@/lib/proplus/opened-trip-core': { parseRouteTripId: () => ({ kind: 'none' }) },
    '@/lib/proplus/trip-intro-closed': { tripIntroClosedStore: { subscribe: () => () => {}, getSnapshot: () => SNAPSHOT } },
    '@/lib/proplus/trip-hub-screen-core': { buildTripHubScreen: () => ({}) }, '@/lib/proplus/trip-tab-hub-core': { buildTripTabHub: () => ({ kind: 'none' }), needsRightsNotice: () => false },
    '@/stores/trip-store': { useTripStore: (sel) => sel({ activeTrip: { id: 1 } }) }, '@/theme/tokens': { spacing: {} },
    '@/utils/locale-date-core': {},
  });
  const plus = await render(h(Plus.TripTabPlus));
  assert.equal(plus.text().split('INBOX').length, 2);
  assert.deepEqual([...new Set(queries)], [undefined]);
});

// ─── 案内 ─────────────────────────────────────────────────────────────────────────

test('案内：0 件なら何も描かない。件数を出し、押すと固定の値だけを持って確認の画面へ', async (tc) => {
  clockAt(tc);
  const w = world();
  const pushes = [];
  const buttons = [];
  const notice = load('components/proplus/share-inbox-notice.tsx', {
    'expo-router': { router: { push: (x) => pushes.push(x) } },
    '@/components/ui/SecondaryButton': { SecondaryButton: (p) => { buttons.push(p); return h('button', null, p.title); } },
    '@/i18n': { useT: () => t },
    '@/lib/proplus/screen-flow-core': Flow,
    '@/stores/share-inbox-store': w.store,
  });
  const view = await render(h(notice.ShareInboxNotice, { query: { tripId: '7' } }));
  assert.equal(view.text(), '');
  w.put(name(1));
  w.put(name(2), body({ url: G2 }));
  await view.act(() => w.store.refreshShareInbox(true));
  assert.equal(view.text(), t('shareInbox.notice', { count: 2 }));
  buttons.at(-1).onPress();
  buttons.at(-1).onPress();
  assert.deepEqual(pushes, [{ pathname: '/proplus/import', params: { tripId: '7', from: 'share' } }]);
  assert.deepEqual(w.deletes(), []);
});

// ─── 利用者の削除（PX-06・PX-08） ─────────────────────────────────────────────────

function storeHooks(w, companion) {
  let deps;
  load('stores/proplus-store.ts', {
    '@/i18n': { getT: () => () => '' },
    '@/lib/proplus/proplus-engine-core': { createProPlusEngine: (d) => { deps = d; return { subscribe: () => () => {}, getState: () => ({ data: 'DATA' }) }; }, proPlusOps: {} },
    '@/lib/proplus/proplus-store-actions-core': { makeProPlusActions: () => ({}) },
    '@/lib/proplus/proplus-storage': { proPlusPlatform: {} },
    '@/lib/proplus/record-delete-signal': { onRecordsDeleted: () => () => {} },
    '@/lib/proplus/proplus-store-core': { newLocalId: () => 'id' },
    '@/lib/proplus/notification-bridge': { notificationBridge: () => null },
    '@/lib/proplus/share-inbox': w.portModule,
    '@/lib/proplus/widget-bridge': { appleCompanion: () => companion },
  });
  return deps.hooks;
}

test('削除の口：共有の場所が在れば受け箱を全部消す。どちらかが失敗しても両方を試し、失敗は投げる', async () => {
  const w = world();
  const fill = () => { w.put(name(1)); w.put(name(2), 'broken'); w.put('x.tmp', ''); };
  let watch = 0;
  fill();
  await storeHooks(w, null).clearWatchData();
  assert.deepEqual(w.names(), []);
  fill();
  await storeHooks(w, { clearWatchData: async () => { watch++; } }).clearWatchData();
  assert.deepEqual([w.names(), watch], [[], 1]);
  fill();
  w.fail.delete = true;
  await assert.rejects(storeHooks(w, { clearWatchData: async () => { watch++; } }).clearWatchData());
  assert.deepEqual([w.names().length, watch], [3, 2]);
  w.fail.delete = false;
  await assert.rejects(storeHooks(w, { clearWatchData: async () => { throw new Error('watch'); } }).clearWatchData());
  assert.deepEqual(w.names(), []);
  assert.equal(storeHooks(world({ containers: {} }), null), undefined);
});

test('削除（本物の engine）：Pro+ の削除と全データの削除で受け箱が消える。消せなければ残りが続きになり、次の読み込みで消える', async () => {
  for (const kind of ['px06', 'px08']) {
    const w = world();
    const env = createFakeEnv();
    const layout = Storage.makeNativeLayout('file:///doc/');
    env.put(layout.v2.main, JSON.stringify(V2.EMPTY_PROPLUS_STATE_V2));
    const make = () => E.createProPlusEngine({
      io: env.io, kv: env.kv, layout, attachmentsEnabled: true, now: () => new Date(NOW), newId: () => 'id', getT: () => t, hooks: storeHooks(w, null),
    });
    const engine = make();
    await engine.load();
    engine.setAccess('full');
    w.put(name(1));
    w.fail.delete = true;
    if (kind === 'px06') assert.notDeepEqual(await engine.deleteAll({ confirmed: true }), { ok: true });
    else {
      env.kvStore.set('all_data_delete_pending_v1', JSON.stringify({ v: 1, startedAt: new Date(NOW).toISOString(), stage: 'started', maxTripId: 3, maxHistoryId: 9 }));
      const r = await engine.resetAll({ confirmed: true });
      assert.deepEqual([r.status, r.left], ['derived_left', ['watch']], JSON.stringify(r));
      env.kvStore.delete('all_data_delete_pending_v1');
    }
    assert.equal(w.names().length, 1);
    w.fail.delete = false;
    await make().load();
    assert.deepEqual(w.names(), [], kind);
  }
});
