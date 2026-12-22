/**
 * PX-07 の流れと実体（HD-05。設計書 `design/px07-08-hard-delete-design-2026-12.md` §3-1〜3-5）。
 * **本物の実体**（`trip-delete.native.ts`・`trip-delete.ts`）を、本物の `migrateDatabase` で作った node:sqlite の DB・本物の HD-02 の文・
 * 本物の Pro+ の engine の上で流す。端末の口（ファイル・kv・画像のキャッシュ・localStorage）だけが偽物。
 * 全部の外への呼び出し（SQL・取引の確かめ・ファイル・kv）に通し番号を振り、1 つずつ故障を入れる：
 * `crash-before`・`crash-after`（落ちる）・`throw-before`・`throw-after`（投げる・効いたのに投げる）・`hang`（返らない → 起動し直し）。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { register } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { describe, test } from 'node:test';

import { makeFaultEnv } from '../proplus/proplus-fault-io.mjs';
import { V2 } from '../proplus/proplus-v2-fixtures.mjs';

// ─── 端末の口の差し替え ────────────────────────────────────────────────────────────

const STUBS = {
  'react-native': `export const Platform = { OS: 'ios' };`,
  'expo-file-system/legacy': `const f = () => globalThis.__fake.fs;
    export let documentDirectory = 'file:///var/mobile/Containers/Data/Application/0000-AAAA/Documents/';
    globalThis.__setDocs = (v) => { documentDirectory = v; };
    export const cacheDirectory = 'file:///var/mobile/Containers/Data/Application/0000-AAAA/Library/Caches/';
    export const deleteAsync = (p) => f().delete(p);
    export const readDirectoryAsync = (p) => f().readDirectory(p);
    export const getInfoAsync = (p) => f().getInfo(p);`,
  'expo-image': `export const Image = { clearDiskCache: () => globalThis.__fake.fs.clearDisk(), clearMemoryCache: () => globalThis.__fake.fs.clearMemory() };`,
  'expo-sqlite/kv-store': `const k = () => globalThis.__fake.kv;
    export const Storage = { getItemAsync: (a) => k().get(a), setItemAsync: (a, b) => k().set(a, b), removeItemAsync: (a) => k().remove(a) };`,
  '@/lib/trip-local-language-preferences': `export const tripLocalLanguageStore = { remove: (id) => globalThis.__fake.language.remove(id) };`,
  '@/lib/proplus/proplus-storage': `export const proPlusPlatform = { get io() { return globalThis.__fake.io; }, get layout() { return globalThis.__fake.layout; } };`,
  '@/stores/proplus-store': `export const useProPlusStore = { getState: () => globalThis.__fake.proPlusState() };`,
};
register(new URL('../proplus/ts-resolve-hook.mjs', import.meta.url));
register(`data:text/javascript,${encodeURIComponent(`
  const STUBS = ${JSON.stringify(STUBS)};
  export async function resolve(specifier, context, next) {
    if (Object.hasOwn(STUBS, specifier)) return { url: 'data:text/javascript,' + encodeURIComponent(STUBS[specifier]), shortCircuit: true };
    // Metro と同じ：iOS の実体からは .native の掃除の部品を読む
    if (specifier === '@/lib/hard-delete/temp-files' && context.parentURL?.includes('trip-delete.native')) {
      return { url: new URL('./temp-files.native.ts', context.parentURL).href.split('?')[0], shortCircuit: true };
    }
    return next(specifier, context);
  }
`)}`);

globalThis.__DEV__ = false;
const { migrateDatabase } = await import('../../db/schema.ts');
const E = await import('../proplus/proplus-engine-core.ts');
const C = await import('../proplus/proplus-storage-core.ts');
const L10N = await import('../trip-local-language-core.ts');
const M = await import('./marker-core.ts');
const F = await import('./trip-delete-flow-core.ts');
const { useTripStore } = await import('../../stores/trip-store.ts');
const { useSettingsStore } = await import('../../stores/settings-store.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator } = await import('../../i18n/i18n-core.ts');

const tJa = createTranslator(DICTIONARIES, 'ja');
const DOC = 'file:///var/mobile/Containers/Data/Application/0000-AAAA/Documents/';
const CACHE = 'file:///var/mobile/Containers/Data/Application/0000-AAAA/Library/Caches/';
const OLD = 'file:///var/mobile/Containers/Data/Application/9999-OLD/Documents/';
const LAYOUT = C.makeNativeLayout(DOC);
const NKEY = C.PROPLUS_KV_KEYS.notifications;
const PKEY = M.TRIP_DELETE_MARKER_KEY;
const AKEY = M.ALL_DATA_DELETE_MARKER_KEY;
const LKEY = L10N.LOCAL_LANGUAGE_STORAGE_KEY;
const AT = '2026-11-01T00:00:00.000Z';
const J = JSON.stringify;

const realSetTimeout = globalThis.setTimeout;
/** 落ちた起動の時計を全部止める（死んだ処理が後から動かないように） */
const timers = new Set();
globalThis.setTimeout = (fn, ms, ...rest) => {
  const id = realSetTimeout(() => {
    timers.delete(id);
    fn(...rest);
  }, ms);
  timers.add(id);
  return id;
};
const killTimers = () => {
  for (const id of timers) clearTimeout(id);
  timers.clear();
};

// ─── 故障 ──────────────────────────────────────────────────────────────────────

const MODES = ['crash-before', 'crash-after', 'throw-before', 'throw-after', 'hang'];
class Dead extends Error {}

function makeController() {
  const c = {
    n: 0, log: [], fault: null, sticky: [], dead: false, signal: null, die: null,
    reset() {
      c.n = 0;
      c.log = [];
      c.fault = null;
      c.sticky = [];
      c.dead = false;
      c.signal = new Promise((resolve) => (c.die = resolve));
    },
    kill() {
      c.dead = true;
      killTimers();
      c.die('dead');
    },
    /** `effect` は同期でも非同期でもよい */
    async call(op, effect) {
      if (c.dead) throw new Dead('dead');
      c.n += 1;
      c.log.push(op);
      for (const s of c.sticky) if (s.match.test(op)) throw new Error(`EIO(sticky) ${op}`);
      let mode = null;
      const f = c.fault;
      if (f) {
        if (f.at !== undefined) mode = f.at === c.n ? f.mode : null;
        else if (f.match.test(op)) {
          f.seen = (f.seen ?? 0) + 1;
          mode = f.seen === (f.nth ?? 1) ? f.mode : null;
        }
      }
      if (mode === null) return effect();
      c.fired = op;
      if (mode === 'throw-before') throw new Error(`EIO ${op}`);
      if (mode === 'throw-after') {
        await effect();
        throw new Error(`EIO-after ${op}`);
      }
      if (mode === 'crash-after') await effect();
      c.kill();
      if (mode === 'hang') return new Promise(() => {});
      throw new Dead(mode);
    },
  };
  c.reset();
  return c;
}

// ─── 始点 ──────────────────────────────────────────────────────────────────────

const base = (id, o = {}) => ({ id, createdAt: AT, updatedAt: AT, deletedAt: null, ...o });
const place = (id, tripId) => base(id, { name: id, lat: null, lng: null, coordSource: null, applePlaceId: null, memo: '', tripId });
const event = (id, tripId, placeId = null) => base(id, { tripId, kind: 'meal', title: id, startsLocal: '2026-12-20T19:00', endsLocal: null, tz: 'Europe/Paris', allDay: false, placeId, memo: '' });
const note = (id, tripId) => base(id, { tripId, eventId: null, title: id, body: '', pinned: false, sortKey: 1 });
const reminder = (id, tripId) => base(id, { tripId, target: { type: 'none' }, title: id, trigger: { kind: 'absolute', atLocal: '2027-01-20T09:00', tz: 'UTC' }, enabled: true, doneAt: null });
const attach = (id, tripId) => base(id, { tripId, owner: { type: 'trip' }, kind: 'pdf', title: id, relPath: `attachments/${id}.pdf`, url: null, mime: null, byteSize: 3 });

/** `t<旅行>-…` の id の行は、その旅行の行 */
const PROPLUS = {
  ...V2.EMPTY_PROPLUS_STATE_V2,
  places: [1, 2, 3].map((t) => place(`t${t}-pl`, t)),
  links: [{ historyId: 1, placeId: 't1-pl' }, { historyId: 3, placeId: 't2-pl' }, { historyId: 6, placeId: 't3-pl' }],
  events: [1, 2, 3].map((t) => event(`t${t}-ev`, t, `t${t}-pl`)),
  notes: [1, 2, 3].map((t) => note(`t${t}-no`, t)),
  reminders: [1, 2, 3].map((t) => reminder(`t${t}-r`, t)),
  attachments: [1, 2, 3].map((t) => attach(`t${t}-a`, t)),
};
const SCHEDULED = Object.fromEntries([1, 2, 3].map((t) => [`t${t}-r`, { osId: `os-${t}`, fireAt: AT }]));
const SIX = [LAYOUT.v2.main, LAYOUT.v2.tmp, LAYOUT.v2.bak, LAYOUT.v1.main, LAYOUT.v1.tmp, LAYOUT.v1.bak];
const PHOTOS = ['a1', 'a2', 'shared', 'b', 'c', 'orphan', 'free'];
const photo = (name) => `${DOC}photos/${name}.jpg`;

const flat = (p) => (p.length === 1 && Array.isArray(p[0]) ? p[0] : p);

/** 本物の expo-sqlite と同じ形の包み。全部の呼び出しを故障の口に通す */
function wrapDb(raw, ctl, hooks) {
  const call = async (kind, sql, params, run) => {
    const s = String(sql).trim().replace(/\s+/g, ' ');
    await hooks.before?.(s, raw);
    return ctl.call(`db:${s}`, () => run(s));
  };
  return {
    execAsync: (sql) => call('exec', sql, [], () => raw.exec(sql)),
    runAsync: (sql, ...p) => call('run', sql, p, () => {
      const r = raw.prepare(sql).run(...flat(p));
      return { changes: Number(r.changes), lastInsertRowId: Number(r.lastInsertRowid) };
    }),
    getFirstAsync: (sql, ...p) => call('first', sql, p, () => raw.prepare(sql).get(...flat(p)) ?? null),
    getAllAsync: (sql, ...p) => call('all', sql, p, () => raw.prepare(sql).all(...flat(p))),
    isInTransactionAsync: () => ctl.call('db:isInTransaction', async () => (await hooks.inTransaction?.(raw)) ?? raw.isTransaction),
  };
}

/**
 * 端末 1 台。旅行 1・2（使用中は `active`）と 3（終了）。記録：1=(1,a1)・2=(1,shared)・3=(2,shared)・4=(2,b)・5=(1,写真なし)・6=(3,c)・
 * 7=(1,a2・旧コンテナの URI)・8=(旅行なし,free)・9=(行の無い旅行 99,orphan)・10=(1,外の場所)
 */
async function device({ active = 1, only = null, pro = PROPLUS } = {}) {
  const raw = new DatabaseSync(':memory:');
  const plain = {
    execAsync: async (sql) => raw.exec(sql),
    runAsync: async (sql, ...p) => raw.prepare(sql).run(...flat(p)),
    getFirstAsync: async (sql, ...p) => raw.prepare(sql).get(...flat(p)) ?? null,
    getAllAsync: async (sql, ...p) => raw.prepare(sql).all(...flat(p)),
    async withTransactionAsync(task) {
      raw.exec('BEGIN');
      await task();
      raw.exec('COMMIT');
    },
  };
  await migrateDatabase(plain, { allowV8: true });
  const trip = raw.prepare('INSERT INTO trips (id, name, base_currency, is_active, archived_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
  const tripIds = only === null ? [1, 2, 3] : only;
  for (const id of tripIds) {
    trip.run(id, `trip${id}`, ['', 'USD', 'EUR', 'KRW'][id], id === active ? 1 : 0, id === 3 ? AT : null, `2026-0${id}-01 00:00:00`, AT);
  }
  const rec = raw.prepare("INSERT INTO conversion_history (id, currency, foreign_amount, jpy_amount, rate_used, trip_id, image_uri) VALUES (?, 'USD', 1, 150, 150, ?, ?)");
  for (const [id, tripId, image] of [
    [1, 1, photo('a1')], [2, 1, photo('shared')], [3, 2, photo('shared')], [4, 2, photo('b')], [5, 1, null],
    [6, 3, photo('c')], [7, 1, `${OLD}photos/a2.jpg`], [8, null, photo('free')], [9, 99, photo('orphan')], [10, 1, `${DOC}other/b.jpg`],
  ]) {
    if (only !== null && tripId !== null && tripId !== 99 && !only.includes(tripId)) continue;
    rec.run(id, tripId, image);
  }
  raw.prepare("INSERT INTO exchange_rates (currency, rate) VALUES ('USD', 150)").run();

  const files = new Map();
  const put = (p, text) => files.set(p, { text, mtimeMs: Date.parse(AT) });
  for (const name of PHOTOS) put(photo(name), name);
  put(`${DOC}other/b.jpg`, 'other');
  if (pro) {
    put(LAYOUT.v2.main, J(pro));
    put(LAYOUT.v2.bak, J(pro));
    for (const t of [1, 2, 3]) put(`${LAYOUT.attachmentsDir}t${t}-a.pdf`, 'PDF');
  }
  put(`${CACHE}travelrate_history.csv`, 'csv');
  put(`${CACHE}keep.txt`, 'txt');
  const kv = new Map([[LKEY, J({ 1: 'en', 2: 'fr', 3: 'ko' })]]);
  if (pro) kv.set(NKEY, J(SCHEDULED));
  return { raw, files, kv, image: 0, cancelled: [] };
}

let launches = 0;

/** 起動し直す：engine・列・store は新しく、DB・ファイル・kv はそのまま */
async function launch(dev, ctl = makeController(), { hooks = {}, engineHooks } = {}) {
  ctl.reset();
  const faultEnv = makeFaultEnv();
  faultEnv.files.clear();
  // proplus-fault-io の io を、この端末のファイルの上で使う
  const inner = faultEnv.io;
  const syncIn = () => {
    faultEnv.files.clear();
    for (const [k, v] of dev.files) faultEnv.files.set(k, v);
  };
  const syncOut = () => {
    dev.files.clear();
    for (const [k, v] of faultEnv.files) dev.files.set(k, v);
  };
  const io = {};
  for (const name of Object.keys(inner)) {
    io[name] = (...args) => ctl.call(`io.${name}:${args[0]}`, async () => {
      syncIn();
      try {
        return await inner[name](...args);
      } finally {
        syncOut();
      }
    });
  }
  const kv = {
    get: (k) => ctl.call(`kv.get:${k}`, () => (dev.kv.has(k) ? dev.kv.get(k) : null)),
    set: (k, v) => ctl.call(`kv.set:${k}`, () => void dev.kv.set(k, v)),
    remove: (k) => ctl.call(`kv.remove:${k}`, () => void dev.kv.delete(k)),
  };
  const fs = {
    delete: (p) => ctl.call(`fs.delete:${p}`, () => void dev.files.delete(p)),
    readDirectory: (p) => ctl.call(`fs.readDirectory:${p}`, () => [...dev.files.keys()].filter((k) => k.startsWith(p)).map((k) => k.slice(p.length))),
    getInfo: (p) => ctl.call(`fs.getInfo:${p}`, () => ({ exists: dev.files.has(p), isDirectory: false })),
    clearDisk: () => ctl.call('image.clearDisk', () => void (dev.image += 1)),
    clearMemory: () => ctl.call('image.clearMemory', () => undefined),
  };
  const engine = E.createProPlusEngine({
    io, kv, layout: LAYOUT, attachmentsEnabled: true, now: () => new Date('2026-12-23T00:00:00Z'), newId: () => 'new-id', getT: () => tJa,
    hooks: engineHooks ?? { cancelNotifications: async (c) => void dev.cancelled.push(...c) },
  });
  const language = L10N.createTripLocalLanguageStore({ get: () => kv.get(LKEY), set: (v) => kv.set(LKEY, v) });
  globalThis.__fake = {
    fs, kv, io, layout: LAYOUT, language,
    proPlusState: () => ({ ...engine.getState(), load: () => engine.load(), purgeTrip: (id, read) => engine.purgeTrip(id, read) }),
  };
  launches += 1;
  const { tripDeleteFor } = await import(`./trip-delete.native.ts?launch=${launches}`);
  const db = wrapDb(dev.raw, ctl, hooks);
  const flow = tripDeleteFor(db);
  useTripStore.getState().setActiveTrip(null);
  useSettingsStore.getState().setSelectedCurrency('USD');
  // 起動の時の store（`use-trips` の最初の読み込みと同じ選び方）
  const shown = dev.raw.prepare('SELECT * FROM trips WHERE archived_at IS NULL ORDER BY is_active DESC, created_at DESC, id DESC').get();
  if (shown) {
    useTripStore.getState().setActiveTrip({ ...shown });
    useSettingsStore.getState().setSelectedCurrency(shown.base_currency);
  }
  return { flow, ctl, engine, language };
}

/** 仕事を流し、落ちた（返らない）なら 'dead' */
async function run(ctl, job) {
  const done = job.then((v) => v, (e) => ({ kind: 'threw', error: e }));
  const r = await Promise.race([done, ctl.signal]);
  if (r === 'dead') await Promise.race([done, new Promise((resolve) => realSetTimeout(resolve, 1))]);
  return ctl.dead ? 'dead' : r;
}

/** 次の起動 2 回：前半 → 後半 → 再試行、次の起動でもう一度 */
async function recover(dev, fault) {
  const results = [];
  for (let i = 0; i < 2; i++) {
    const h = await launch(dev);
    if (i === 0 && fault) h.ctl.fault = fault;
    for (const step of ['resumeFront', 'resume', 'resume']) {
      const r = await run(h.ctl, h.flow[step]());
      if (r === 'dead') break;
      results.push(r);
    }
  }
  return results;
}

// ─── 見方 ──────────────────────────────────────────────────────────────────────

const rows = (dev, table) => dev.raw.prepare(`SELECT * FROM ${table} ORDER BY id`).all().map((r) => ({ ...r }));
const snapshot = (dev) => ({
  trips: rows(dev, 'trips'),
  history: rows(dev, 'conversion_history'),
  rates: rows(dev, 'exchange_rates'),
  seq: dev.raw.prepare('SELECT name, seq FROM sqlite_sequence ORDER BY name').all().map((r) => ({ ...r })),
  files: Object.fromEntries([...dev.files].map(([k, v]) => [k, v.text]).sort()),
  language: dev.kv.get(LKEY),
});
/** 故障の無い時に触れてよい物を除いた、利用者のデータ（移行・予備の控えの違いは見ない） */
const userData = (s) => ({
  ...s,
  files: Object.fromEntries(Object.entries(s.files).filter(([k]) => !k.startsWith(`${DOC}proplus/proplus-v`))),
});
const proPlusRows = (dev, t) => SIX.flatMap((p) => {
  const f = dev.files.get(p);
  return f && f.text.includes(`"t${t}-`) ? [p] : [];
});

/** I-1〜I-9：X が残るなら何も変わらず、消えたなら X の物だけが全部消えている */
function checkFinal(dev, before, X, tag, { markerGone = true } = {}) {
  const after = snapshot(dev);
  if (after.trips.some((t) => t.id === X)) {
    deepEqual(userData(after), userData(before), `${tag}: X が在るのに何かが変わった`);
    equal(dev.kv.has(PKEY), false, `${tag}: 印が残った`);
    return 'kept';
  }
  deepEqual(after.history, before.history.filter((h) => h.trip_id !== X), `${tag}: 記録`);
  deepEqual(after.rates, before.rates, `${tag}: レート`);
  deepEqual(after.seq, before.seq, `${tag}: sqlite_sequence`);
  const others = (list) => list.filter((t) => t.id !== X).map(({ is_active, updated_at, ...t }) => t);
  deepEqual(others(after.trips), others(before.trips), `${tag}: ほかの旅行`);
  const used = new Set(after.history.map((h) => h.image_uri?.split('/').pop()));
  const names = new Set(before.history.filter((h) => h.trip_id === X && h.image_uri?.includes('/photos/')).map((h) => h.image_uri.split('/').pop()));
  for (const name of PHOTOS) {
    const file = `${name}.jpg`;
    equal(dev.files.has(photo(name)), !(names.has(file) && !used.has(file)), `${tag}: 写真 ${name}`);
  }
  equal(dev.files.has(`${DOC}other/b.jpg`), true, `${tag}: photos の外`);
  deepEqual(proPlusRows(dev, X), [], `${tag}: Pro+ に X の行が残った`);
  for (const t of [1, 2, 3].filter((t) => t !== X)) {
    const main = JSON.parse(dev.files.get(LAYOUT.v2.main).text);
    for (const kind of ['places', 'events', 'notes', 'reminders', 'attachments']) {
      deepEqual(main[kind].filter((r) => r.id.startsWith(`t${t}-`)), PROPLUS[kind].filter((r) => r.id.startsWith(`t${t}-`)), `${tag}: Pro+ の旅行 ${t} の ${kind}`);
    }
    equal(dev.files.has(`${LAYOUT.attachmentsDir}t${t}-a.pdf`), true, `${tag}: 添付 ${t}`);
  }
  const language = JSON.parse(before.language);
  delete language[X];
  deepEqual(JSON.parse(after.language), language, `${tag}: 現地の言語`);
  // 使用中（I-15・I-20）
  const activeIds = (list) => list.filter((t) => t.is_active === 1).map((t) => t.id);
  if (!activeIds(before.trips).includes(X)) deepEqual(activeIds(after.trips), activeIds(before.trips), `${tag}: 使用中が変わった`);
  else equal(activeIds(after.trips).length, after.trips.some((t) => t.archived_at === null) ? 1 : 0, `${tag}: 使用中の数`);
  if (markerGone) equal(dev.kv.has(PKEY), false, `${tag}: 印が残った`);
  return 'deleted';
}

/** 返した語と、その時の本当の状態 */
function checkTruth(dev, before, X, result, tag) {
  const exists = rows(dev, 'trips').some((t) => t.id === X);
  if (result.kind === 'done') {
    equal(exists, false, `${tag}: done なのに旅行が在る`);
    equal(rows(dev, 'conversion_history').filter((h) => h.trip_id === X).length, 0, `${tag}: done なのに記録が在る`);
    deepEqual(proPlusRows(dev, X), [], `${tag}: done なのに Pro+ の行が在る`);
    equal(JSON.parse(dev.kv.get(LKEY))[X], undefined, `${tag}: done なのに言語の行が在る`);
    for (const name of ['a1', 'a2']) if (X === 1) equal(dev.files.has(photo(name)), false, `${tag}: done なのに写真が在る`);
  } else if (result.kind === 'partial') {
    equal(exists, false, `${tag}: partial なのに旅行が在る`);
    ok(dev.kv.has(PKEY), `${tag}: partial なのに印が無い`);
  } else if (result.kind !== 'unsettled') {
    equal(exists, true, `${tag}: ${result.kind} なのに旅行が無い`);
    deepEqual(userData(snapshot(dev)), userData(before), `${tag}: ${result.kind} なのに何かが変わった`);
  }
}

// ─── 普通の流れ ────────────────────────────────────────────────────────────────

describe('普通の流れ', () => {
  for (const [title, X, options] of [
    ['使用中の旅行', 1, {}], ['使用中でない旅行', 2, {}], ['終了した旅行', 3, {}],
    ['最後の 1 件（孤児の記録と旅行の無い記録が在る）', 1, { only: [1] }],
  ]) {
    test(`${title}：done → 次の起動で印が消える`, async () => {
      const dev = await device(options);
      const before = snapshot(dev);
      const h = await launch(dev);
      const result = await run(h.ctl, h.flow.deleteTrip(X));
      equal(result.kind, 'done', J(result));
      equal(result.droppedPhotos, X === 1 ? 1 : 0);
      deepEqual(result.left, []);
      checkTruth(dev, before, X, result, title);
      equal(JSON.parse(dev.kv.get(PKEY)).done, true);
      equal(dev.files.has(`${CACHE}travelrate_history.csv`), false);
      equal(dev.files.has(`${CACHE}keep.txt`), true);
      equal(dev.image, 1);
      const store = useTripStore.getState().activeTrip;
      if (title.startsWith('最後')) {
        equal(store, null);
        equal(useSettingsStore.getState().selectedCurrency, 'USD');
      } else {
        equal(store.id, X === 1 ? 2 : 1);
        equal(useSettingsStore.getState().selectedCurrency, store.base_currency);
      }
      // この起動の再試行は、済みの印に触れない
      deepEqual(await h.flow.resume(), { kind: 'nothing' });
      equal(dev.kv.has(PKEY), true);
      const next = await launch(dev);
      equal((await next.flow.resumeFront()).kind, 'front_done');
      equal((await next.flow.resume()).kind, 'swept');
      if (only(options)) equal(dev.kv.has(PKEY), false);
      else checkFinal(dev, before, X, title);
    });
  }
  const only = (o) => Boolean(o.only);

  test('済みの後に飛んでいた保存が記録と Pro+ の行を足した：次の起動の掃きが消す（D1）', async () => {
    const dev = await device();
    const before = snapshot(dev);
    const h = await launch(dev);
    equal((await h.flow.deleteTrip(1)).kind, 'done');
    dev.raw.prepare("INSERT INTO conversion_history (id, currency, foreign_amount, jpy_amount, rate_used, trip_id, image_uri) VALUES (11, 'USD', 1, 1, 1, 1, ?)").run(photo('late'));
    dev.files.set(photo('late'), { text: 'late', mtimeMs: 0 });
    const main = JSON.parse(dev.files.get(LAYOUT.v2.main).text);
    main.notes.push(note('t1-late', 1));
    dev.files.set(LAYOUT.v2.main, { text: J(main), mtimeMs: 0 });
    const next = await launch(dev);
    equal((await next.flow.resume()).kind, 'swept');
    equal(dev.files.has(photo('late')), false);
    equal(rows(dev, 'conversion_history').some((r) => r.id === 11), false);
    dev.raw.prepare("UPDATE sqlite_sequence SET seq = 10 WHERE name = 'conversion_history'").run();
    checkFinal(dev, before, 1, 'D1');
  });

  test('2 度押しは busy・起動の続きと重なった削除は列で待つ', async () => {
    const dev = await device();
    const h = await launch(dev);
    const first = h.flow.deleteTrip(1);
    deepEqual(await h.flow.deleteTrip(1), { kind: 'busy' });
    deepEqual(await h.flow.deleteTrip(2), { kind: 'busy' });
    equal((await first).kind, 'done');
    const resume = h.flow.resume();
    const second = h.flow.deleteTrip(2);
    deepEqual(await resume, { kind: 'nothing' });
    equal((await second).kind, 'done');
  });

  test('無い旅行・正しくない id は trip_missing（何も変えない）', async () => {
    const dev = await device();
    const before = snapshot(dev);
    const h = await launch(dev);
    for (const id of [77, 0, -1, 1.5, NaN, '1']) deepEqual(await h.flow.deleteTrip(id), { kind: 'trip_missing' }, String(id));
    deepEqual(userData(snapshot(dev)), userData(before));
    equal(dev.kv.has(PKEY), false);
  });

  test('Pro+ のファイルが無い端末：空振りで done', async () => {
    const dev = await device({ pro: null });
    const h = await launch(dev);
    equal((await h.flow.deleteTrip(1)).kind, 'done');
    equal([...dev.files.keys()].some((k) => k.startsWith(`${DOC}proplus/`)), false);
  });
});

// ─── 始める前に断る ────────────────────────────────────────────────────────────

describe('コミットの前に断る（I-2）', () => {
  const marker = (o) => J({ v: 1, tripId: 2, startedAt: AT, wasActive: false, photos: [], done: false, ...o });
  const refuses = async (title, kind, setup, options) => {
    test(title, async () => {
      const dev = await device();
      setup(dev);
      const before = snapshot(dev);
      const h = await launch(dev, undefined, options);
      const result = await run(h.ctl, h.flow.deleteTrip(1));
      deepEqual(result, { kind });
      checkTruth(dev, before, 1, result, title);
    });
  };
  refuses('正しい PX-08 の印が在る', 'not_ready', (d) => d.kv.set(AKEY, J({ v: 1, startedAt: AT, stage: 'requested', maxTripId: 3, maxHistoryId: 10 })));
  refuses('Pro+ が壊れている', 'proplus_invalid', (d) => d.files.set(LAYOUT.v2.main, { text: '{', mtimeMs: 0 }));
  refuses('Pro+ の新しい版', 'newer_version', (d) => d.files.set(LAYOUT.v2.tmp, { text: J({ version: 99 }), mtimeMs: 0 }));
  refuses('前の印が新しい版', 'previous_pending', (d) => d.kv.set(PKEY, J({ v: 2 })));
  refuses('ほかの取引が終わらない', 'not_started', (d) => d.raw.exec('BEGIN'));

  for (const mode of ['投げる', '効かない']) {
    test(`印が書けない（${mode}）→ コミットしない`, async () => {
      const dev = await device();
      const before = snapshot(dev);
      const h = await launch(dev);
      if (mode === '投げる') h.ctl.sticky = [{ match: new RegExp(`^kv\\.set:${PKEY}`) }];
      else dev.kv.set = (key, value) => (key === PKEY ? dev.kv : Map.prototype.set.call(dev.kv, key, value));
      const result = await h.flow.deleteTrip(1);
      deepEqual(result, { kind: 'not_started' });
      checkTruth(dev, before, 1, result, mode);
      equal(h.ctl.log.some((op) => COMMIT.test(op)), false);
    });
  }

  test('PX-08 の印が読めない → not_ready', async () => {
    const dev = await device();
    const h = await launch(dev);
    h.ctl.sticky = [{ match: new RegExp(`^kv\\.get:${AKEY}`) }];
    deepEqual(await h.flow.deleteTrip(1), { kind: 'not_ready' });
  });

  test('前の印が読めない → previous_pending（印に触れない）', async () => {
    const dev = await device();
    dev.kv.set(PKEY, marker());
    const h = await launch(dev);
    h.ctl.sticky = [{ match: new RegExp(`^kv\\.get:${PKEY}`) }];
    deepEqual(await h.flow.deleteTrip(1), { kind: 'previous_pending' });
    equal(dev.kv.get(PKEY), marker());
  });

  test('PX-08 の新しい版の印だけなら止めない', async () => {
    const dev = await device();
    dev.kv.set(AKEY, J({ v: 2 }));
    const h = await launch(dev);
    equal((await h.flow.deleteTrip(1)).kind, 'done');
  });

  test('別の旅行の続き待ち：先に済ませてから始める', async () => {
    const dev = await device();
    dev.raw.prepare('DELETE FROM trips WHERE id = 2').run();
    dev.kv.set(PKEY, marker());
    const h = await launch(dev);
    equal((await h.flow.deleteTrip(1)).kind, 'done');
    deepEqual(rows(dev, 'conversion_history').map((r) => r.id), [6, 8, 9]);
    deepEqual(proPlusRows(dev, 2), []);
    equal(dev.files.has(photo('shared')), false, '両方の旅行が消えた後は、共有の写真も消える');
  });

  test('別の旅行の続きが済まない → previous_pending（今の旅行は変えない）', async () => {
    const dev = await device();
    dev.raw.prepare('DELETE FROM trips WHERE id = 2').run();
    dev.kv.set(PKEY, marker());
    const h = await launch(dev);
    h.ctl.sticky = [{ match: /^db:DELETE FROM conversion_history/ }];
    // 前の旅行の行は無いと確かめたので、知らせる物が空でも `settled` を付ける（§12 の ②）
    deepEqual(await h.flow.deleteTrip(1), { kind: 'previous_pending', settled: { tripId: 2, droppedPhotos: 0, left: [] } });
    ok(rows(dev, 'trips').some((t) => t.id === 1));
    equal(JSON.parse(dev.kv.get(PKEY)).tripId, 2);
  });

  test('前の旅行が在る印・形の違う印は消して始める（I-1）', async () => {
    for (const text of [marker({ done: true }), marker(), '{', J({ v: 1, tripId: 0 })]) {
      const dev = await device();
      dev.kv.set(PKEY, text);
      const h = await launch(dev);
      equal((await h.flow.deleteTrip(1)).kind, 'done', text);
      ok(rows(dev, 'trips').some((t) => t.id === 2), text);
    }
  });
});

describe('起動の続きと印（I-1）', () => {
  test('X が在る・形が違う → 印だけ消す。新しい版・読めない・X が読めない → 何もしない', async () => {
    const good = J({ v: 1, tripId: 2, startedAt: AT, wasActive: true, photos: ['b.jpg'], done: false });
    for (const [text, sticky, expected] of [
      [good, null, 'cleared'], [good.replace('false}', 'true}'), null, 'cleared'], ['{', null, 'cleared'], ['cancelled', null, 'cleared'],
      [J({ v: 2 }), null, 'waiting'], [good, /^kv\.get:trip_delete/, 'waiting'], [good, /^db:SELECT is_active/, 'waiting'],
      [good, /^db:isInTransaction/, 'waiting'], [null, null, 'nothing'],
    ]) {
      const dev = await device();
      if (text !== null) dev.kv.set(PKEY, text);
      const before = snapshot(dev);
      const h = await launch(dev);
      h.ctl.sticky = sticky ? [{ match: sticky }] : [];
      for (const step of ['resumeFront', 'resume']) {
        const r = await h.flow[step]();
        equal(r.kind, expected === 'cleared' && step === 'resume' ? 'nothing' : expected, `${text} ${sticky} ${step}`);
      }
      deepEqual(userData(snapshot(dev)), userData(before), String(text));
      equal(dev.kv.get(PKEY) ?? null, expected === 'waiting' ? text : null);
    }
  });
});

// ─── 落ちる位置の表（§3-5）─────────────────────────────────────────────────────

const INSERT_MARKER_WRITE = new RegExp(`^kv\\.set:${PKEY}`);
const COMMIT = /^db:DELETE FROM trips/;
const SWEEP_DELETE = /^db:DELETE FROM conversion_history/;
/** hooks の `before` が受ける SQL（`db:` 無し） */
const SWEEP_BARE = /^DELETE FROM conversion_history/;

describe('落ちる位置の表（§3-5）', () => {
  const cases = [
    ['A1 印を書く前', { match: INSERT_MARKER_WRITE, mode: 'crash-before' }, 'kept'],
    ['A2 印の後・コミットの前', { match: COMMIT, mode: 'crash-before' }, 'kept'],
    ['B1 コミットの直後', { match: COMMIT, mode: 'crash-after' }, 'deleted'],
    ['B2 掃きの途中（写真の名前を書いた後）', { match: SWEEP_DELETE, mode: 'crash-before' }, 'deleted'],
    ['B3 掃きの後・付け替えの前', { match: /^db:UPDATE trips SET is_active = 1/, mode: 'crash-before' }, 'deleted'],
    ['B5 Pro+ の保存の後', { match: new RegExp(`^io\\.remove:${LAYOUT.v2.bak}`), mode: 'crash-before' }, 'deleted'],
    ['B6 添付を消す途中', { match: /^io\.remove:.*t1-a\.pdf/, mode: 'crash-before' }, 'deleted'],
    ['B7 写真の途中', { match: /^fs\.delete:.*photos/, nth: 2, mode: 'crash-before' }, 'deleted'],
    ['B7 言語の行', { match: new RegExp(`^kv\\.set:${LKEY}`), mode: 'crash-before' }, 'deleted'],
    ['B8 済みを書く前', { match: INSERT_MARKER_WRITE, nth: 3, mode: 'crash-before' }, 'deleted'],
  ];
  for (const [title, fault, expected] of cases) {
    test(title, async () => {
      const dev = await device();
      const before = snapshot(dev);
      const h = await launch(dev);
      h.ctl.fault = { ...fault };
      equal(await run(h.ctl, h.flow.deleteTrip(1)), 'dead', '故障の位置に届いていない');
      await recover(dev);
      equal(checkFinal(dev, before, 1, title), expected);
    });
  }

  test('B4 使用中でない旅行：使用中には触れない', async () => {
    const dev = await device();
    const before = snapshot(dev);
    const h = await launch(dev);
    h.ctl.fault = { match: SWEEP_DELETE, mode: 'crash-after' };
    equal(await run(h.ctl, h.flow.deleteTrip(2)), 'dead');
    await recover(dev);
    equal(checkFinal(dev, before, 2, 'B4'), 'deleted');
    equal(rows(dev, 'trips').find((t) => t.id === 1).updated_at, AT);
  });

  test('A3 コミットがほかの取引に混ざって戻った → not_started・何も変わらない', async () => {
    const dev = await device();
    const before = snapshot(dev);
    let inside = false;
    const h = await launch(dev, undefined, {
      hooks: {
        before: (sql, raw) => {
          if (COMMIT.test(`db:${sql}`)) {
            raw.exec('BEGIN');
            inside = true;
          }
        },
        inTransaction: (raw) => {
          if (!inside) return undefined;
          raw.exec('ROLLBACK');
          inside = false;
          return true;
        },
      },
    });
    const result = await h.flow.deleteTrip(1);
    deepEqual(result, { kind: 'not_started' });
    checkTruth(dev, before, 1, result, 'A3');
    equal(dev.kv.has(PKEY), false);
  });

  for (const committed of [true, false]) {
    test(`A4 コミットの確かめが分からない（実際は${committed ? '消えた' : '残った'}）→ unsettled・次の起動で決まる`, async () => {
      const dev = await device();
      const before = snapshot(dev);
      let broken = false;
      const h = await launch(dev, undefined, {
        hooks: {
          before: (sql) => {
            if (COMMIT.test(`db:${sql}`)) {
              broken = true;
              if (!committed) throw new Error('no commit');
            }
          },
          inTransaction: () => {
            if (broken) throw new Error('unknown');
            return undefined;
          },
        },
      });
      const result = await h.flow.deleteTrip(1);
      deepEqual(result, { kind: 'unsettled' });
      equal(JSON.parse(dev.kv.get(PKEY)).done, false);
      await recover(dev);
      equal(checkFinal(dev, before, 1, 'A4'), committed ? 'deleted' : 'kept');
    });
  }

  test('C1 掃きが失敗し続ける → partial。Pro+ の X の行と場所は残らない', async () => {
    const dev = await device();
    const h = await launch(dev);
    h.ctl.sticky = [{ match: SWEEP_DELETE }];
    const result = await h.flow.deleteTrip(1);
    equal(result.kind, 'partial');
    deepEqual(result.remaining, ['history']);
    deepEqual(proPlusRows(dev, 1), []);
    for (const name of ['a1', 'a2', 'shared']) equal(dev.files.has(photo(name)), true, name);
    equal(useTripStore.getState().activeTrip.id, 2, '掃きが失敗しても付け替える');
  });

  test('C2 コミットの後に新しい版の Pro+ が現れた → partial。Pro+ のファイルに触れない（I-9）', async () => {
    const dev = await device();
    const newer = J({ version: 99 });
    const h = await launch(dev, undefined, {
      hooks: { before: (sql) => { if (COMMIT.test(`db:${sql}`)) dev.files.set(LAYOUT.v2.tmp, { text: newer, mtimeMs: 0 }); } },
    });
    const main = dev.files.get(LAYOUT.v2.main).text;
    const result = await h.flow.deleteTrip(1);
    equal(result.kind, 'partial');
    deepEqual(result.remaining, ['proplus']);
    equal(dev.files.get(LAYOUT.v2.main).text, main);
    equal(dev.files.get(LAYOUT.v2.tmp).text, newer);
    equal(rows(dev, 'conversion_history').some((r) => r.trip_id === 1), false);
  });

  test('C3 掃きも Pro+ も失敗し続ける → partial・何度起動しても印が残る → 直れば片付く', async () => {
    const dev = await device();
    const before = snapshot(dev);
    const h = await launch(dev);
    h.ctl.sticky = [{ match: SWEEP_DELETE }, { match: /^io\.writeText:/ }];
    deepEqual((await h.flow.deleteTrip(1)).remaining, ['history', 'proplus']);
    for (let i = 0; i < 2; i++) {
      const next = await launch(dev);
      next.ctl.sticky = [{ match: SWEEP_DELETE }, { match: /^io\.writeText:/ }];
      equal((await next.flow.resume()).kind, 'partial');
    }
    await recover(dev);
    checkFinal(dev, before, 1, 'C3');
  });

  test('D2 何も残っていない済みの印：空振りして消す。D3 消せなくても害が無く、次の削除は始められる', async () => {
    const dev = await device();
    const h = await launch(dev);
    equal((await h.flow.deleteTrip(1)).kind, 'done');
    const stuck = await launch(dev);
    stuck.ctl.sticky = [{ match: new RegExp(`^kv\\.(set|remove):${PKEY}`) }];
    equal((await stuck.flow.resume()).kind, 'swept');
    equal(dev.kv.has(PKEY), true);
    const next = await launch(dev);
    equal((await next.flow.deleteTrip(2)).kind, 'done');
  });

  test('前の仕事が返らない：onSlow は waiting（まだ何も変えていない）。返れば削除は始まる', async () => {
    const dev = await device();
    dev.raw.exec('DELETE FROM trips WHERE id = 2');
    dev.kv.set(PKEY, J({ v: 1, tripId: 2, startedAt: AT, wasActive: false, photos: [], done: false }));
    let release;
    const gate = new Promise((resolve) => (release = resolve));
    let held = false;
    const h = await launch(dev, undefined, {
      hooks: {
        before: async (sql) => {
          if (!held && SWEEP_DELETE.test(`db:${sql}`)) {
            held = true;
            await gate;
          }
        },
      },
    });
    const resume = h.flow.resume();
    while (!held) await new Promise((resolve) => realSetTimeout(resolve, 1));
    const fire = [];
    const patched = globalThis.setTimeout;
    globalThis.setTimeout = (fn, ms) => (ms === F.TRIP_DELETE_SLOW_MS ? fire.push(fn) : patched(fn, ms));
    const slow = [];
    const job = h.flow.deleteTrip(1, { onSlow: (s) => slow.push(s) });
    equal(fire.length, 1, '列で待つ前に時計を掛ける');
    fire[0]();
    deepEqual(slow, ['waiting']);
    ok(rows(dev, 'trips').some((t) => t.id === 1));
    release();
    await resume;
    equal((await job).kind, 'done');
    globalThis.setTimeout = patched;
  });

  test('大きいデータ（記録 3 万件・写真 3 千枚。U-5）：done', async (t) => {
    const dev = await device();
    const insert = dev.raw.prepare("INSERT INTO conversion_history (id, currency, foreign_amount, jpy_amount, rate_used, trip_id, image_uri) VALUES (?, 'USD', 1, 1, 1, 1, ?)");
    dev.raw.exec('BEGIN');
    for (let i = 0; i < 30_000; i++) {
      const image = i < 3_000 ? photo(`big-${i}`) : null;
      insert.run(100 + i, image);
      if (image) dev.files.set(image, { text: 'x', mtimeMs: 0 });
    }
    dev.raw.exec('COMMIT');
    const h = await launch(dev);
    let longest = 0;
    const set = dev.kv.set.bind(dev.kv);
    dev.kv.set = (key, value) => {
      if (key === PKEY) longest = Math.max(longest, value.length);
      return set(key, value);
    };
    const started = performance.now();
    equal((await h.flow.deleteTrip(1)).kind, 'done');
    t.diagnostic(`時間 ${Math.round(performance.now() - started)}ms・印の最長 ${longest} 文字`);
    equal(rows(dev, 'conversion_history').some((r) => r.trip_id === 1), false);
    equal([...dev.files.keys()].some((k) => k.includes('/photos/big-')), false);
  });

  test('DELETE が返らない：onSlow は unsettled・列は空けない。後から返れば続ける。コミットの後は partial', async () => {
    for (const [pattern, expected] of [[COMMIT, 'unsettled'], [/^db:SELECT MAX\(id\)/, 'partial']]) {
      const dev = await device();
      let release;
      const gate = new Promise((resolve) => (release = resolve));
      let held = false;
      const h = await launch(dev, undefined, {
        hooks: {
          before: async (sql) => {
            if (!held && pattern.test(`db:${sql}`)) {
              held = true;
              await gate;
            }
          },
        },
      });
      const fire = [];
      const patched = globalThis.setTimeout;
      globalThis.setTimeout = (fn, ms) => (ms === F.TRIP_DELETE_SLOW_MS ? fire.push(fn) : patched(fn, ms));
      const slow = [];
      const job = h.flow.deleteTrip(1, { onSlow: (s) => slow.push(s) });
      while (!held) await new Promise((resolve) => realSetTimeout(resolve, 1));
      fire.at(-1)();
      deepEqual(slow, [expected]);
      let resumed = false;
      const resume = h.flow.resume().then(() => (resumed = true));
      await new Promise((resolve) => realSetTimeout(resolve, 5));
      equal(resumed, false, '列を空けない');
      equal(dev.kv.has(PKEY), true);
      release();
      equal((await job).kind, 'done');
      await resume;
      globalThis.setTimeout = patched;
    }
  });
});

// ─── 途中で状況が変わった時 ──────────────────────────────────────────────────────

describe('途中で状況が変わった時', () => {
  const once = (pattern, act) => {
    let done = false;
    return (sql, raw) => {
      if (!done && pattern.test(sql)) {
        done = true;
        act(raw);
      }
    };
  };
  const addRecord = (dev, id, tripId, name) => {
    dev.raw.prepare("INSERT INTO conversion_history (id, currency, foreign_amount, jpy_amount, rate_used, trip_id, image_uri) VALUES (?, 'USD', 1, 1, 1, ?, ?)").run(id, tripId, photo(name));
    dev.files.set(photo(name), { text: name, mtimeMs: 0 });
  };

  test('掃きの後に旅行の行が戻った → 残りを全部やめて印を消す（Pro+・写真・言語に触れない）', async () => {
    const dev = await device();
    const language = dev.kv.get(LKEY);
    const h = await launch(dev, undefined, {
      hooks: { before: once(/^UPDATE trips SET is_active = 1/, (raw) => raw.exec("INSERT INTO trips (id, name, created_at, updated_at) VALUES (1, 'back', '', '')")) },
    });
    // 記録は掃きで消えた後なので「始められなかった」とは言わない
    deepEqual(await h.flow.deleteTrip(1), { kind: 'unsettled' });
    equal(rows(dev, 'conversion_history').some((r) => r.trip_id === 1), false);
    ok(proPlusRows(dev, 1).length > 0);
    for (const name of ['a1', 'a2']) equal(dev.files.has(photo(name)), true, name);
    equal(dev.kv.get(LKEY), language);
    equal(dev.kv.has(PKEY), false);
  });

  test('掃きの後に旅行の行が読めない → Pro+・写真・言語は消さずに残す', async () => {
    const dev = await device();
    const language = dev.kv.get(LKEY);
    let broken = false;
    const h = await launch(dev, undefined, {
      hooks: {
        before: once(/^UPDATE trips SET is_active = 1/, () => (broken = true)),
        inTransaction: () => {
          if (broken) throw new Error('unknown');
          return undefined;
        },
      },
    });
    const result = await h.flow.deleteTrip(1);
    equal(result.kind, 'partial');
    ok(proPlusRows(dev, 1).length > 0);
    for (const name of ['a1', 'a2']) equal(dev.files.has(photo(name)), true, name);
    equal(dev.kv.get(LKEY), language);
  });

  test('掃きの途中で増えた記録：前の回の写真も後の写真も消す', async () => {
    const dev = await device();
    const h = await launch(dev, undefined, { hooks: { before: once(/^DELETE FROM conversion_history/, () => addRecord(dev, 11, 1, 'late')) } });
    equal((await h.flow.deleteTrip(1)).kind, 'done');
    for (const name of ['a1', 'a2', 'late']) equal(dev.files.has(photo(name)), false, name);
  });

  test('写真の手順の後に足された記録：手順 8 がこの回で拾い、写真も消す', async () => {
    const dev = await device();
    const h = await launch(dev);
    const remove = h.language.remove;
    h.language.remove = (id) => {
      addRecord(dev, 11, 1, 'late');
      return remove(id);
    };
    equal((await h.flow.deleteTrip(1)).kind, 'done');
    equal(rows(dev, 'conversion_history').some((r) => r.id === 11), false);
    equal(dev.files.has(photo('late')), false);
  });

  test('写真の一覧を、ほかの処理の取引の中で読んだ → その一覧は使わず、読み直す', async () => {
    const dev = await device();
    let inside = false;
    const h = await launch(dev, undefined, {
      hooks: {
        // 未確定の書き換え（旅行 2 の写真の参照を外す）の中で一覧を読ませる
        before: once(/^SELECT DISTINCT image_uri FROM conversion_history WHERE image_uri/, (raw) => {
          raw.exec('BEGIN');
          raw.exec('UPDATE conversion_history SET image_uri = NULL WHERE id = 3');
          inside = true;
        }),
        inTransaction: (raw) => {
          if (!inside) return undefined;
          inside = false;
          setImmediate(() => raw.exec('ROLLBACK'));
          return true;
        },
      },
    });
    const result = await h.flow.deleteTrip(1);
    // 読み直して、確定した一覧で消す
    equal(result.kind, 'done');
    equal(dev.files.has(photo('shared')), true);
    equal(dev.files.has(photo('a1')), false);
  });

  for (const [title, setup] of [
    ['在る', (dev) => dev.kv.set(AKEY, J({ v: 1, startedAt: AT, stage: 'started', maxTripId: 3, maxHistoryId: 10 }))],
    ['読めない', (_dev, ctl) => (ctl.sticky = [{ match: new RegExp(`^kv\\.get:${AKEY}`) }])],
  ]) {
    test(`起動の続き：PX-08 の印が${title}間は Pro+ に書かない（I-10）`, async () => {
      const dev = await device();
      const h = await launch(dev);
      h.ctl.fault = { match: SWEEP_DELETE, mode: 'crash-before' };
      equal(await run(h.ctl, h.flow.deleteTrip(1)), 'dead');
      const next = await launch(dev);
      setup(dev, next.ctl);
      const result = await next.flow.resume();
      equal(result.kind, 'partial');
      deepEqual(result.remaining, ['proplus']);
      ok(proPlusRows(dev, 1).length > 0);
    });
  }

  test('使用中が 0 件で、消すのが使用中でない旅行 → 使用中も通貨も変えない（I-15）', async () => {
    const dev = await device({ active: 0 });
    const h = await launch(dev);
    const currency = useSettingsStore.getState().selectedCurrency;
    equal((await h.flow.deleteTrip(1)).kind, 'done');
    deepEqual(rows(dev, 'trips').map((t) => t.is_active), [0, 0]);
    equal(useSettingsStore.getState().selectedCurrency, currency);
  });

  test('続きの時に別の使用中が既に在る → DB は変えない（store が別の旅行を見ていても）', async () => {
    const dev = await device({ active: 2 });
    dev.raw.exec("INSERT INTO trips (id, name, created_at, updated_at) VALUES (4, 'four', '2026-04-01', '')");
    dev.raw.exec('DELETE FROM trips WHERE id = 1');
    dev.kv.set(PKEY, J({ v: 1, tripId: 1, startedAt: AT, wasActive: true, photos: [], done: false }));
    const h = await launch(dev);
    useTripStore.getState().setActiveTrip({ ...rows(dev, 'trips').find((t) => t.id === 4) });
    equal((await h.flow.resume()).kind, 'done');
    deepEqual(rows(dev, 'trips').filter((t) => t.is_active === 1).map((t) => t.id), [2]);
    equal(useTripStore.getState().activeTrip.id, 4);
  });
});

// ─── 総当たり ──────────────────────────────────────────────────────────────────

async function count(options, X) {
  const dev = await device(options);
  const h = await launch(dev);
  equal((await h.flow.deleteTrip(X)).kind, 'done');
  return h.ctl.n;
}

async function faulted(options, X, fault, second) {
  const dev = await device(options);
  const before = snapshot(dev);
  const h = await launch(dev);
  h.ctl.fault = { ...fault };
  const result = await run(h.ctl, h.flow.deleteTrip(X));
  const tag = `X=${X} ${J(fault)} ${h.ctl.fired}${second ? ` + ${J(second)}` : ''}`;
  if (result !== 'dead') checkTruth(dev, before, X, result, tag);
  await recover(dev, second && { ...second });
  if (second) await recover(dev);
  return checkFinal(dev, before, X, tag);
}

describe('故障の総当たり：全部の呼び出し × 5 通り', () => {
  for (const [title, X, options] of [['使用中', 1, {}], ['終了した旅行', 3, {}]]) {
    test(title, async (t) => {
      const total = await count(options, X);
      ok(total > 40, String(total));
      const seen = { kept: 0, deleted: 0 };
      for (let at = 1; at <= total; at++) {
        for (const mode of MODES) seen[await faulted(options, X, { at, mode })] += 1;
      }
      t.diagnostic(`呼び出し ${total} × ${MODES.length}：残った ${seen.kept}・消えた ${seen.deleted}`);
      ok(seen.kept > 0 && seen.deleted > 0);
    });
  }

  test('起動の続きの全部の呼び出し × 5 通り（2 回目の故障）', async (t) => {
    const first = { match: COMMIT, mode: 'crash-after' };
    const dev = await device();
    const h = await launch(dev);
    h.ctl.fault = { ...first };
    await run(h.ctl, h.flow.deleteTrip(1));
    const next = await launch(dev);
    await next.flow.resume();
    const total = next.ctl.n;
    for (let at = 1; at <= total; at++) for (const mode of MODES) await faulted({}, 1, first, { at, mode });
    t.diagnostic(`続きの呼び出し ${total} × ${MODES.length}`);
  });

  test('2 重の故障の無作為の列', async () => {
    let seed = 20261223;
    const random = (n) => {
      seed = (seed * 48271) % 2147483647;
      return seed % n;
    };
    const total = await count({}, 1);
    for (let i = 0; i < 250; i++) {
      const X = 1 + random(3);
      await faulted({ active: 1 + random(2) }, X, { at: 1 + random(total), mode: MODES[random(5)] }, { at: 1 + random(total), mode: MODES[random(5)] });
    }
  });
});

// ─── 独立検品の直し ────────────────────────────────────────────────────────────

/** 端末の口と同じに、文字列を URL として読んで消す偽のファイル口（`#`・`?` から後ろは落ちる。`/` で終わればフォルダーごと） */
function urlDeletes(dev) {
  const del = dev.files.delete.bind(dev.files);
  dev.files.delete = (p) => {
    if (!String(p).includes('/photos/')) return del(p);
    const path = new URL(p).href.replace(/[?#].*$/, '');
    if (!path.endsWith('/')) return del(path);
    for (const k of [...dev.files.keys()]) if (k.startsWith(path)) del(k);
    return true;
  };
}
const setImage = (dev, id, uri) => dev.raw.prepare('UPDATE conversion_history SET image_uri = ? WHERE id = ?').run(uri, id);
const storeId = () => useTripStore.getState().activeTrip?.id ?? null;
const row = (dev, id) => rows(dev, 'trips').find((t) => t.id === id);
const actives = (dev) => rows(dev, 'trips').filter((t) => t.is_active === 1 && t.archived_at === null).map((t) => t.id);
const addTrip = (dev, id, createdAt) =>
  dev.raw.prepare("INSERT INTO trips (id, name, base_currency, is_active, created_at, updated_at) VALUES (?, 'more', 'THB', 0, ?, '')").run(id, createdAt);
const onSql = (pattern, act, when = () => true) => {
  let done = false;
  return (sql, raw) => {
    if (!done && pattern.test(sql) && when()) {
      done = true;
      act(raw);
    }
  };
};
const A1 = { match: /^fs\.delete:.*\/a1\.jpg$/ };
const marker = (dev) => JSON.parse(dev.kv.get(PKEY));
/** 長い待ち（`ms`）だけを縮める */
async function shortened(ms, job) {
  const real = globalThis.setTimeout;
  globalThis.setTimeout = (callback, wait, ...rest) => real(callback, wait === ms ? 20 : wait, ...rest);
  try {
    return await job();
  } finally {
    globalThis.setTimeout = real;
  }
}
/** 旅行 1 の a1 だけが消せないまま、旅行 1 が partial で終わった端末 */
async function stuckPhoto() {
  const dev = await device();
  const h = await launch(dev);
  h.ctl.sticky = [A1];
  const first = await h.flow.deleteTrip(1);
  deepEqual([first.kind, first.remaining], ['partial', ['photos']]);
  return { dev, h };
}

describe('写真の名前（別の物を消さない）', () => {
  for (const bad of ['a.jpg#1', '#x.jpg', '?x', 'b.jpg?v=2']) {
    test(`URL として読むと別の物を指す名前は消さない：${bad}`, async () => {
      const dev = await device();
      setImage(dev, 1, `${DOC}photos/${bad}`);
      urlDeletes(dev);
      const h = await launch(dev);
      const result = await h.flow.deleteTrip(1);
      // 記録 10（photos の外）の 1 件と合わせて 2 件
      deepEqual([result.kind, result.droppedPhotos], ['done', 2]);
      for (const name of ['b', 'c', 'free', 'orphan']) equal(dev.files.has(photo(name)), true, name);
    });
  }

  for (const [mine, other] of [['z.jpg', 'z.jpg?v=1'], ['z.jpg', 'z.jpg#x'], ['Z.jpg', 'z.jpg']]) {
    test(`ほかの記録の似た名前は使っている扱い：${mine} と ${other}`, async () => {
      const dev = await device();
      setImage(dev, 1, `${DOC}photos/${mine}`);
      setImage(dev, 4, `${DOC}photos/${other}`);
      const h = await launch(dev);
      equal((await h.flow.deleteTrip(1)).kind, 'done');
      ok(!h.ctl.log.includes(`fs.delete:${DOC}photos/${mine}`));
    });
  }

  test('写真の場所が分からなければ、始めない', async () => {
    const dev = await device();
    const before = userData(snapshot(dev));
    globalThis.__setDocs('');
    try {
      const h = await launch(dev);
      deepEqual(await h.flow.deleteTrip(1), { kind: 'not_started' });
    } finally {
      globalThis.__setDocs(DOC);
    }
    deepEqual(userData(snapshot(dev)), before);
    equal(dev.kv.has(PKEY), false);
  });

  test('続きで写真の場所が分からなければ、記録を消さない', async () => {
    const dev = await device();
    let h = await launch(dev);
    h.ctl.fault = { match: COMMIT, mode: 'crash-after' };
    await run(h.ctl, h.flow.deleteTrip(1));
    globalThis.__setDocs('');
    try {
      h = await launch(dev);
      equal((await h.flow.resume()).kind, 'partial');
    } finally {
      globalThis.__setDocs(DOC);
    }
    ok(rows(dev, 'conversion_history').some((r) => r.trip_id === 1));
  });
});

describe('消せない写真があっても、次の削除を止めない', () => {
  test('名前を新しい印へ引き継ぐ。キャッシュと CSV は写真の成否に関係なく消す', async () => {
    const { dev, h } = await stuckPhoto();
    ok(dev.image > 0, '画像のキャッシュ');
    ok(h.ctl.log.some((op) => op.startsWith('fs.readDirectory:')), 'CSV の写し');
    const second = await h.flow.deleteTrip(2);
    deepEqual([second.kind, second.remaining, second.settled], ['partial', ['photos'], { tripId: 1, droppedPhotos: 0, left: [] }]);
    deepEqual([marker(dev).tripId, marker(dev).photos.includes('a1.jpg')], [2, true]);
    equal(dev.files.has(photo('b')), false);
    h.ctl.sticky = [];
    equal((await h.flow.resume()).kind, 'done');
    equal(dev.files.has(photo('a1')), false);
    for (const name of ['c', 'free', 'orphan']) equal(dev.files.has(photo(name)), true, name);
  });

  test('引き継いだ名前も、使っているかを毎回確かめる', async () => {
    const { dev, h } = await stuckPhoto();
    setImage(dev, 6, photo('a1'));
    h.ctl.sticky = [];
    equal((await h.flow.deleteTrip(2)).kind, 'done');
    equal(dev.files.has(photo('a1')), true);
  });

  test('新しい削除がコミットできなければ、前の印を書き戻す', async () => {
    const { dev, h } = await stuckPhoto();
    const before = marker(dev);
    h.ctl.fault = { match: COMMIT, mode: 'throw-before' };
    const second = await h.flow.deleteTrip(2);
    deepEqual([second.kind, second.settled?.tripId], ['not_started', 1]);
    deepEqual(marker(dev), before);
    ok(row(dev, 2));
  });

  test('新しい印が書けなくても、前の印を書き戻す', async () => {
    const { dev, h } = await stuckPhoto();
    const before = marker(dev);
    const set = dev.kv.set.bind(dev.kv);
    let thrown = false;
    dev.kv.set = (key, value) => {
      if (key === PKEY && value.includes('"tripId":2')) {
        thrown = true;
        throw new Error('EIO');
      }
      return set(key, value);
    };
    equal((await h.flow.deleteTrip(2)).kind, 'not_started');
    ok(thrown);
    deepEqual(marker(dev), before);
  });

  test('引き継ぎの削除の全部の呼び出し × 5 通り：ほかの写真は消えない・名前を失うのは旅行 2 が残る時だけ', async () => {
    const total = await (async () => {
      const { h } = await stuckPhoto();
      h.ctl.sticky = [];
      const n = h.ctl.n;
      await h.flow.deleteTrip(2);
      return h.ctl.n - n;
    })();
    for (let k = 1; k <= total; k++) {
      for (const mode of MODES) {
        const tag = `${k} ${mode}`;
        const { dev, h } = await stuckPhoto();
        h.ctl.sticky = [];
        h.ctl.fault = { at: h.ctl.n + k, mode };
        await run(h.ctl, h.flow.deleteTrip(2));
        await recover(dev);
        for (const name of ['c', 'free', 'orphan']) equal(dev.files.has(photo(name)), true, `${tag}: ${name}`);
        if (row(dev, 2)) for (const name of ['b', 'shared']) equal(dev.files.has(photo(name)), true, `${tag}: ${name}`);
        // 旅行 2 が残っても、前の印を書き戻していれば続きで消える（落ちた・返らない時は、コミット前に名前を失う限界がある）
        if (!row(dev, 2) || mode.startsWith('throw')) equal(dev.files.has(photo('a1')), false, `${tag}: a1 が残った`);
      }
    }
  });
});

describe('結果に渡す物', () => {
  test('同じ旅行をもう一度：続きを流して partial／done。片付いた後は trip_missing。ほかの id は前の印があっても trip_missing', async () => {
    const dev = await device();
    let h = await launch(dev);
    h.ctl.sticky = [{ match: SWEEP_DELETE }];
    equal((await h.flow.deleteTrip(1)).kind, 'partial');
    equal((await h.flow.deleteTrip(1)).kind, 'partial');
    deepEqual(await h.flow.deleteTrip(9), { kind: 'trip_missing' });
    h.ctl.sticky = [];
    equal((await h.flow.deleteTrip(1)).kind, 'done');
    h = await launch(dev);
    await h.flow.resume();
    deepEqual(await h.flow.deleteTrip(1), { kind: 'trip_missing' });
  });

  test('続きの結果と、片付けた前の旅行に id が付く', async () => {
    const dev = await device();
    let h = await launch(dev);
    h.ctl.fault = { match: COMMIT, mode: 'crash-after' };
    await run(h.ctl, h.flow.deleteTrip(1));
    h = await launch(dev);
    const front = await h.flow.resumeFront();
    deepEqual([front.kind, front.tripId], ['front_done', 1]);
    const next = await h.flow.deleteTrip(2);
    deepEqual([next.kind, next.settled?.tripId], ['done', 1]);
  });
});

describe('Pro+ の読み込み中', () => {
  test('走っている読み込みは待ってから判定する', async () => {
    const dev = await device();
    const h = await launch(dev);
    const loading = h.engine.load();
    equal((await h.flow.deleteTrip(1)).kind, 'done');
    await loading;
  });

  const stubbed = async (view) => {
    const dev = await device();
    const h = await launch(dev);
    const state = globalThis.__fake.proPlusState;
    globalThis.__fake.proPlusState = () => ({ ...state(), load: async () => {}, ...view });
    return h;
  };

  test('読み込みが始まらない状態（idle）は待たない', async () => {
    const h = await stubbed({ status: 'idle', loadStatus: { status: 'loading' } });
    const started = Date.now();
    deepEqual(await h.flow.deleteTrip(1), { kind: 'not_ready' });
    ok(Date.now() - started < 3_000);
  });

  test('終わらない読み込みは上限で not_ready', async () => {
    const h = await stubbed({ status: 'loading', loadStatus: { status: 'loading' }, load: () => new Promise(() => {}) });
    deepEqual(await shortened(F.TRIP_DELETE_LOAD_WAIT_MS, () => h.flow.deleteTrip(1)), { kind: 'not_ready' });
  });
});

describe('使用中の付け替え（取引の外で確かめる）', () => {
  test('付け替えの途中に利用者が切り替えた：利用者の旅行が勝ち、使用中は 1 件', async () => {
    const dev = await device();
    addTrip(dev, 4, '2026-01-15');
    const h = await launch(dev, undefined, {
      hooks: {
        before: onSql(/^UPDATE trips SET is_active = 1/, (raw) => {
          raw.exec('UPDATE trips SET is_active = 0');
          raw.exec('UPDATE trips SET is_active = 1 WHERE id = 4');
          useTripStore.getState().setActiveTrip({ ...row(dev, 4) });
          useSettingsStore.getState().setSelectedCurrency('GBP');
        }),
      },
    });
    equal((await h.flow.deleteTrip(1)).kind, 'done');
    deepEqual([actives(dev), storeId(), useSettingsStore.getState().selectedCurrency], [[4], 4, 'GBP']);
  });

  test('付け替えが巻き戻された：読み直してもう一度', async () => {
    const dev = await device();
    let undo = false;
    const h = await launch(dev, undefined, {
      hooks: {
        before: onSql(/^SELECT \* FROM trips WHERE id/, () => { undo = true; }),
      },
    });
    const call = h.ctl.call.bind(h.ctl);
    let undone = false;
    h.ctl.call = async (op, effect) => {
      const value = await call(op, effect);
      if (undo && !undone) {
        undone = true;
        dev.raw.exec('UPDATE trips SET is_active = 0');
      }
      return value;
    };
    equal((await h.flow.deleteTrip(1)).kind, 'done');
    deepEqual([actives(dev), storeId()], [[2], 2]);
  });

  test('何度直しても 1 件にならなければ active を残す', async () => {
    const dev = await device();
    const h = await launch(dev, undefined, {
      hooks: { before: (sql, raw) => { if (/^SELECT \* FROM trips WHERE archived_at IS NULL/.test(sql)) raw.exec('UPDATE trips SET is_active = 0'); } },
    });
    const result = await h.flow.deleteTrip(1);
    deepEqual([result.kind, result.remaining], ['partial', ['active']]);
  });

  test('済みの印の掃き：使用中が 2 件になっていたら、新しい方に直す', async () => {
    const dev = await device();
    addTrip(dev, 4, '2026-01-15');
    let h = await launch(dev);
    equal((await h.flow.deleteTrip(1)).kind, 'done');
    dev.raw.exec("UPDATE trips SET is_active = 1, updated_at = '2027-01-01 00:00:00' WHERE id = 4");
    equal(actives(dev).length, 2);
    h = await launch(dev);
    useTripStore.getState().setActiveTrip(null);
    equal((await h.flow.resume()).kind, 'swept');
    deepEqual([actives(dev), storeId()], [[4], 4]);
  });

  test('使用中が 1 件で store が別の生きた旅行なら触らない（切り替えは DB が先）', async () => {
    const dev = await device();
    addTrip(dev, 4, '2026-01-15');
    const h = await launch(dev, undefined, {
      hooks: { before: onSql(SWEEP_BARE, (raw) => { raw.exec('UPDATE trips SET is_active = 1 WHERE id = 4'); useTripStore.getState().setActiveTrip({ ...row(dev, 2) }); }) },
    });
    equal((await h.flow.deleteTrip(1)).kind, 'done');
    deepEqual([actives(dev), storeId()], [[4], 2]);
  });

  test('付け替えの途中に選んだ旅行が終了された：次の旅行を選び、store もそれにする', async () => {
    const dev = await device();
    addTrip(dev, 4, '2026-01-15');
    const h = await launch(dev, undefined, {
      // 付ける 1 文の直前に終了される（終了した旅行には付かない）
      hooks: { before: onSql(/^UPDATE trips SET is_active = 1/, (raw) => raw.exec("UPDATE trips SET archived_at = 'x', is_active = 0 WHERE id = 2")) },
    });
    equal((await h.flow.deleteTrip(1)).kind, 'done');
    deepEqual([actives(dev), storeId(), useSettingsStore.getState().selectedCurrency], [[4], 4, 'THB']);
  });

  test('使用中が 2 件なら、古くても store が出している旅行が勝つ', async () => {
    const dev = await device();
    addTrip(dev, 4, '2026-01-15');
    const h = await launch(dev, undefined, {
      hooks: {
        before: onSql(SWEEP_BARE, (raw) => {
          raw.exec("UPDATE trips SET is_active = 1, updated_at = '2027-01-01 00:00:00' WHERE id = 4");
          raw.exec('UPDATE trips SET is_active = 1 WHERE id = 2');
          useTripStore.getState().setActiveTrip({ ...row(dev, 2) });
        }),
      },
    });
    equal((await h.flow.deleteTrip(1)).kind, 'done');
    deepEqual([actives(dev), storeId()], [[2], 2]);
    // 利用者の旅行を一度で選ぶ（いったん別の旅行にしない）
    equal(h.ctl.log.filter((op) => op.startsWith('db:UPDATE trips SET is_active')).length, 1);
  });

  test('こちらの付け替えが利用者の選択を上書きしたら、利用者の旅行に直す', async () => {
    const dev = await device();
    addTrip(dev, 4, '2026-01-15');
    const h = await launch(dev, undefined, {
      hooks: { before: onSql(/^SELECT \* FROM trips WHERE id/, () => useTripStore.getState().setActiveTrip({ ...row(dev, 4) })) },
    });
    equal((await h.flow.deleteTrip(1)).kind, 'done');
    deepEqual([actives(dev), storeId()], [[4], 4]);
  });

  test('旅行の一覧を、ほかの処理の取引の中で読んだ → その一覧は使わず、読み直す', async () => {
    const dev = await device();
    let open = false;
    const h = await launch(dev, undefined, {
      hooks: {
        before: onSql(/^SELECT \* FROM trips WHERE archived_at IS NULL/, (raw) => {
          raw.exec('BEGIN');
          raw.exec('UPDATE trips SET is_active = 1 WHERE id = 2');
          open = true;
        }),
        inTransaction: (raw) => {
          if (!open) return undefined;
          open = false;
          raw.exec('ROLLBACK');
          return true;
        },
      },
    });
    equal((await h.flow.deleteTrip(1)).kind, 'done');
    deepEqual(actives(dev), [2]);
  });

  test('使用中が 0 件なら、store が出している旅行を選ぶ', async () => {
    const dev = await device();
    addTrip(dev, 4, '2026-09-15');
    const h = await launch(dev, undefined, { hooks: { before: onSql(SWEEP_BARE, () => useTripStore.getState().setActiveTrip({ ...row(dev, 2) })) } });
    equal((await h.flow.deleteTrip(1)).kind, 'done');
    deepEqual(actives(dev), [2]);
  });

  test('使用中が別に在って store が X なら、store をその旅行へ', async () => {
    const dev = await device({ active: 2 });
    const h = await launch(dev);
    useTripStore.getState().setActiveTrip({ ...row(dev, 1) });
    equal((await h.flow.deleteTrip(1)).kind, 'done');
    deepEqual([storeId(), useSettingsStore.getState().selectedCurrency], [2, 'EUR']);
  });

  test('旅行が 0 件で store が別の物なら触らない', async () => {
    const dev = await device({ only: [1, 3] });
    const h = await launch(dev, undefined, { hooks: { before: onSql(SWEEP_BARE, () => useTripStore.getState().setActiveTrip({ ...row(dev, 3) })) } });
    equal((await h.flow.deleteTrip(1)).kind, 'done');
    equal(storeId(), 3);
  });

  test('旅行が 0 件で store が null の再試行は、選んだ通貨を戻さない', async () => {
    const dev = await device({ only: [1] });
    const h = await launch(dev);
    h.ctl.sticky = [A1];
    equal((await h.flow.deleteTrip(1)).kind, 'partial');
    useSettingsStore.getState().setSelectedCurrency('THB');
    h.ctl.sticky = [];
    equal((await h.flow.resume()).kind, 'done');
    equal(useSettingsStore.getState().selectedCurrency, 'THB');
  });

  test('一覧に X が戻っていたら、付け替えない', async () => {
    const dev = await device();
    const h = await launch(dev, undefined, {
      hooks: {
        before: onSql(/^SELECT \* FROM trips WHERE archived_at IS NULL/, (raw) => {
          raw.exec("INSERT INTO trips (id, name, created_at, updated_at) VALUES (1, 'back', '', '')");
          useTripStore.getState().setActiveTrip({ ...row(dev, 1) });
        }),
      },
    });
    equal((await h.flow.deleteTrip(1)).kind, 'unsettled');
    equal(row(dev, 1).is_active, 0);
  });

  test('手順 8：store が X へ戻っていたら付け替え直す', async () => {
    const dev = await device();
    const h = await launch(dev);
    const call = h.ctl.call.bind(h.ctl);
    let back = false;
    h.ctl.call = (op, effect) => {
      if (!back && op === `kv.get:${LKEY}`) {
        back = true;
        useTripStore.getState().setActiveTrip({ id: 1, base_currency: 'USD' });
      }
      return call(op, effect);
    };
    equal((await h.flow.deleteTrip(1)).kind, 'done');
    equal(storeId(), 2);
  });
});

describe('ほかの守り', () => {
  test('写真の手順の前に旅行の行が戻っていたら、写真に触らない', async () => {
    const dev = await device();
    const purged = () => proPlusRows(dev, 1).length === 0;
    const h = await launch(dev, undefined, {
      hooks: { before: onSql(/^SELECT is_active FROM trips/, (raw) => raw.exec("INSERT INTO trips (id, name, created_at, updated_at) VALUES (1, 'back', '', '')"), purged) },
    });
    equal((await h.flow.deleteTrip(1)).kind, 'unsettled');
    equal(dev.files.has(photo('a1')), true);
  });

  test('写真の一覧は、読む前にも取引の外を確かめる', async () => {
    const dev = await device();
    const h = await launch(dev);
    const call = h.ctl.call.bind(h.ctl);
    const purged = () => proPlusRows(dev, 1).length === 0;
    let armed = false;
    let state = 'idle';
    const rollback = () => { dev.raw.exec('ROLLBACK'); state = 'done'; };
    h.ctl.call = async (op, effect) => {
      // 写真の手順の `gone` の後の確かめが終わった所で、未確定の書き換えを始める
      if (state === 'open' && op === 'db:isInTransaction') {
        const value = await call(op, effect);
        rollback();
        return value;
      }
      const value = await call(op, effect);
      if (state === 'idle' && op.startsWith('db:SELECT is_active') && purged()) armed = true;
      else if (state === 'idle' && armed && op === 'db:isInTransaction') {
        dev.raw.exec('BEGIN');
        dev.raw.exec('UPDATE conversion_history SET image_uri = NULL WHERE id = 3');
        state = 'open';
      }
      if (state === 'open' && op.startsWith('db:SELECT DISTINCT image_uri')) rollback();
      return value;
    };
    equal((await h.flow.deleteTrip(1)).kind, 'done');
    equal(state, 'done');
    equal(dev.files.has(photo('shared')), true);
  });

  test('写真の一覧が短い取引と 1 回重なっただけなら、読み直して消す', async () => {
    const dev = await device();
    let on = false;
    let used = false;
    const h = await launch(dev, undefined, {
      hooks: {
        before: onSql(/^SELECT DISTINCT image_uri FROM conversion_history WHERE image_uri/, () => { on = true; }),
        inTransaction: () => {
          if (!on || used) return undefined;
          used = true;
          return true;
        },
      },
    });
    equal((await h.flow.deleteTrip(1)).kind, 'done');
  });

  test('キャッシュの掃除が返らなくても、上限で先へ進む', async () => {
    const dev = await device();
    const h = await launch(dev);
    globalThis.__fake.fs.clearDisk = () => new Promise(() => {});
    equal((await shortened(F.TRIP_DELETE_TEMP_FILES_MS, () => h.flow.deleteTrip(1))).kind, 'done');
  });
});

// ─── Pro+ の結果の扱い ─────────────────────────────────────────────────────────

describe('Pro+ の結果', () => {
  async function withPurge(results) {
    const dev = await device();
    const calls = { load: 0, purge: 0 };
    const state = { loadStatus: { status: 'ok' }, blockedReason: null, deleteIncomplete: false, saveUnknown: false };
    await launch(dev);
    const { tripDeleteFor } = await import(`./trip-delete.native.ts?launch=${++launches}`);
    const purgeTrip = async (id, read) => {
      deepEqual((await read(id)).records.map((r) => [r.id, r.trip_id]), [[3, 2], [4, 2], [6, 3], [8, null], [9, null]]);
      return results[Math.min(calls.purge++, results.length - 1)];
    };
    globalThis.__fake.proPlusState = () => ({ ...state, load: async () => void (calls.load += 1), purgeTrip });
    const flow = tripDeleteFor(wrapDb(dev.raw, makeController(), {}));
    return { dev, calls, result: await flow.deleteTrip(1) };
  }

  test('stale_memory は load してからもう 1 回だけ', async () => {
    const stale = { status: 'stopped', reason: 'stale_memory' };
    const once = await withPurge([stale, { status: 'done' }]);
    equal(once.result.kind, 'done');
    deepEqual(once.calls, { load: 3, purge: 2 });
    const twice = await withPurge([stale]);
    equal(twice.result.kind, 'partial');
    equal(twice.calls.purge, 2);
  });

  test('ほかの理由の stopped と copies は残す・通知と添付の残りは done で知らせる', async () => {
    for (const reason of ['not_ready', 'save_failed', 'history_unreadable']) {
      const r = await withPurge([{ status: 'stopped', reason }]);
      deepEqual(r.result.remaining, ['proplus'], reason);
      equal(r.calls.purge, 1);
    }
    deepEqual((await withPurge([{ status: 'left', left: ['copies'] }])).result.remaining, ['proplus']);
    const left = await withPurge([{ status: 'left', left: ['notifications', 'attachments'] }]);
    equal(left.result.kind, 'done');
    deepEqual(left.result.left, ['notifications', 'attachments']);
  });

  test('proPlusTripState（§5 の表）', () => {
    const v = (o) => F.proPlusTripState({ loadStatus: { status: 'ok' }, blockedReason: null, deleteIncomplete: false, saveUnknown: false, ...o });
    equal(v({}), 'ready');
    equal(v({ loadStatus: { status: 'empty' } }), 'ready');
    equal(v({ loadStatus: { status: 'loading' } }), 'not_ready');
    equal(v({ loadStatus: { status: 'blocked', reason: 'read_error' }, blockedReason: 'read_error' }), 'not_ready');
    equal(v({ blockedReason: 'invalid' }), 'proplus_invalid');
    equal(v({ blockedReason: 'newer_version' }), 'newer_version');
    equal(v({ deleteIncomplete: true }), 'not_ready');
    equal(v({ saveUnknown: true }), 'not_ready');
  });
});

// ─── Web の実体 ────────────────────────────────────────────────────────────────

describe('Web の実体', () => {
  async function web({ broken } = {}) {
    const items = new Map([
      ['travelrate:trips', J([
        { id: 1, name: 'a', base_currency: 'USD', is_active: 1, archived_at: null },
        { id: 2, name: 'b', currency: 'EUR', is_active: 0, archived_at: null },
      ])],
      ['travelrate:history', broken ?? J([{ id: 1, trip_id: 1 }, { id: 2, trip_id: 2 }, { id: 3, trip_id: null }])],
    ]);
    const dev = await device({ pro: null });
    await launch(dev);
    globalThis.localStorage = {
      getItem: (k) => items.get(k) ?? null,
      setItem: (k, v) => void items.set(k, v),
      removeItem: (k) => void items.delete(k),
    };
    const { tripDeleteFor } = await import(`./trip-delete.ts?launch=${++launches}`);
    useTripStore.getState().setActiveTrip({ id: 1, base_currency: 'USD' });
    const flow = tripDeleteFor(null);
    return { flow, items };
  }

  test('旅行の 1 件と記録だけを消し、次の旅行へ付け替える。印は travelrate: の下', async () => {
    const { flow, items } = await web();
    equal((await flow.deleteTrip(1)).kind, 'done');
    deepEqual(JSON.parse(items.get('travelrate:trips')).map((t) => [t.id, t.is_active]), [[2, 1]]);
    deepEqual(JSON.parse(items.get('travelrate:history')).map((r) => r.id), [2, 3]);
    equal(JSON.parse(items.get(`travelrate:${PKEY}`)).done, true);
    equal(useSettingsStore.getState().selectedCurrency, 'EUR');
  });

  test('壊れた記録の入れ物には書かない → partial', async () => {
    const { flow, items } = await web({ broken: '{' });
    const result = await flow.deleteTrip(1);
    equal(result.kind, 'partial');
    equal(items.get('travelrate:history'), '{');
  });
});
