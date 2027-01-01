/**
 * PX-07 の試験の共通の準備（試験は持たない。名前を `.test.mjs` にしてあるのは、静的な検査が試験を除くため）。
 * PX-07 の流れと実体（HD-05。設計書 `design/px07-08-hard-delete-design-2026-12.md` §3-1〜3-5）。
 * **本物の実体**（`trip-delete.native.ts`・`trip-delete.ts`）を、本物の `migrateDatabase` で作った node:sqlite の DB・本物の HD-02 の文・
 * 本物の Pro+ の engine の上で流す。端末の口（ファイル・kv・画像のキャッシュ・localStorage）だけが偽物。
 * 全部の外への呼び出し（SQL・取引の確かめ・ファイル・kv）に通し番号を振り、1 つずつ故障を入れる：
 * `crash-before`・`crash-after`（落ちる）・`throw-before`・`throw-after`（投げる・効いたのに投げる）・`hang`（返らない → 起動し直し）。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { register } from 'node:module';
import { DatabaseSync } from 'node:sqlite';

import { makeFaultEnv } from '../proplus/proplus-fault-io.mjs';
import { V2 } from '../proplus/proplus-v2-fixtures.mjs';

// ─── 端末の口の差し替え ────────────────────────────────────────────────────────────

export const STUBS = {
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
  '@/lib/trip-regions-preferences': `export const tripRegionsStore = { remove: (id) => globalThis.__fake.regions.remove(id) };`,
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
export const { migrateDatabase } = await import('../../db/schema.ts');
export const E = await import('../proplus/proplus-engine-core.ts');
export const C = await import('../proplus/proplus-storage-core.ts');
export const L10N = await import('../trip-local-language-core.ts');
export const R = await import('../trip-regions-core.ts');
export const M = await import('./marker-core.ts');
export const F = await import('./trip-delete-flow-core.ts');
export const { useTripStore } = await import('../../stores/trip-store.ts');
export const { useSettingsStore } = await import('../../stores/settings-store.ts');
export const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
export const { createTranslator } = await import('../../i18n/i18n-core.ts');

export const tJa = createTranslator(DICTIONARIES, 'ja');
export const DOC = 'file:///var/mobile/Containers/Data/Application/0000-AAAA/Documents/';
export const CACHE = 'file:///var/mobile/Containers/Data/Application/0000-AAAA/Library/Caches/';
export const OLD = 'file:///var/mobile/Containers/Data/Application/9999-OLD/Documents/';
export const LAYOUT = C.makeNativeLayout(DOC);
export const NKEY = C.PROPLUS_KV_KEYS.notifications;
export const PKEY = M.TRIP_DELETE_MARKER_KEY;
export const AKEY = M.ALL_DATA_DELETE_MARKER_KEY;
export const LKEY = L10N.LOCAL_LANGUAGE_STORAGE_KEY;
export const RKEY = R.TRIP_REGIONS_STORAGE_KEY;
export const AT = '2026-11-01T00:00:00.000Z';
export const J = JSON.stringify;

export const realSetTimeout = globalThis.setTimeout;
/** 落ちた起動の時計を全部止める（死んだ処理が後から動かないように） */
export const timers = new Set();
globalThis.setTimeout = (fn, ms, ...rest) => {
  const id = realSetTimeout(() => {
    timers.delete(id);
    fn(...rest);
  }, ms);
  timers.add(id);
  return id;
};
export const killTimers = () => {
  for (const id of timers) clearTimeout(id);
  timers.clear();
};

// ─── 故障 ──────────────────────────────────────────────────────────────────────

export const MODES = ['crash-before', 'crash-after', 'throw-before', 'throw-after', 'hang'];
export class Dead extends Error {}

export function makeController() {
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

export const base = (id, o = {}) => ({ id, createdAt: AT, updatedAt: AT, deletedAt: null, ...o });
export const place = (id, tripId) => base(id, { name: id, lat: null, lng: null, coordSource: null, applePlaceId: null, memo: '', tripId });
export const event = (id, tripId, placeId = null) => base(id, { tripId, kind: 'meal', title: id, startsLocal: '2026-12-20T19:00', endsLocal: null, tz: 'Europe/Paris', allDay: false, placeId, memo: '' });
export const note = (id, tripId) => base(id, { tripId, eventId: null, title: id, body: '', pinned: false, sortKey: 1 });
export const reminder = (id, tripId) => base(id, { tripId, target: { type: 'none' }, title: id, trigger: { kind: 'absolute', atLocal: '2027-01-20T09:00', tz: 'UTC' }, enabled: true, doneAt: null });
export const attach = (id, tripId) => base(id, { tripId, owner: { type: 'trip' }, kind: 'pdf', title: id, relPath: `attachments/${id}.pdf`, url: null, mime: null, byteSize: 3 });

/** `t<旅行>-…` の id の行は、その旅行の行 */
export const PROPLUS = {
  ...V2.EMPTY_PROPLUS_STATE_V2,
  places: [1, 2, 3].map((t) => place(`t${t}-pl`, t)),
  links: [{ historyId: 1, placeId: 't1-pl' }, { historyId: 3, placeId: 't2-pl' }, { historyId: 6, placeId: 't3-pl' }],
  events: [1, 2, 3].map((t) => event(`t${t}-ev`, t, `t${t}-pl`)),
  notes: [1, 2, 3].map((t) => note(`t${t}-no`, t)),
  reminders: [1, 2, 3].map((t) => reminder(`t${t}-r`, t)),
  attachments: [1, 2, 3].map((t) => attach(`t${t}-a`, t)),
};
export const SCHEDULED = Object.fromEntries([1, 2, 3].map((t) => [`t${t}-r`, { osId: `os-${t}`, fireAt: AT }]));
export const SIX = [LAYOUT.v2.main, LAYOUT.v2.tmp, LAYOUT.v2.bak, LAYOUT.v1.main, LAYOUT.v1.tmp, LAYOUT.v1.bak];
/** `cov1`：旅行 1 の表紙だけが使う。`cov2`：旅行 2・3 の両方の表紙 */
export const PHOTOS = ['a1', 'a2', 'shared', 'b', 'c', 'orphan', 'free', 'cov1', 'cov2'];
export const COVERS = { 1: 'cov1.jpg', 2: 'cov2.jpg', 3: 'cov2.jpg' };
export const photo = (name) => `${DOC}photos/${name}.jpg`;

export const flat = (p) => (p.length === 1 && Array.isArray(p[0]) ? p[0] : p);

/** 本物の expo-sqlite と同じ形の包み。全部の呼び出しを故障の口に通す */
export function wrapDb(raw, ctl, hooks) {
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
 * 7=(1,a2・旧コンテナの URI)・8=(旅行なし,free)・9=(行の無い旅行 99,orphan)・10=(1,外の場所)。表紙は `COVERS`
 */
export async function device({ active = 1, only = null, pro = PROPLUS } = {}) {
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
  const cover = raw.prepare('UPDATE trips SET cover_photo = ?, cover_x = 0.5, cover_y = 0.25, cover_scale = 2 WHERE id = ?');
  for (const id of tripIds) cover.run(COVERS[id], id);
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
  const kv = new Map([[LKEY, J({ 1: 'en', 2: 'fr', 3: 'ko' })], [RKEY, J({ 1: ['US'], 2: ['FR'], 3: ['KR'] })]]);
  if (pro) kv.set(NKEY, J(SCHEDULED));
  return { raw, files, kv, image: 0, cancelled: [] };
}

let launches = 0;
/** 実体を新しく読み込む時の番号 */
export const nextLaunch = () => ++launches;

/** 起動し直す：engine・列・store は新しく、DB・ファイル・kv はそのまま */
export async function launch(dev, ctl = makeController(), { hooks = {}, engineHooks } = {}) {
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
  const language = L10N.createTripLocalLanguageStore({ get: () => kv.get(LKEY), set: (v) => kv.set(LKEY, v), remove: () => kv.remove(LKEY) });
  const regions = R.createTripRegionsStore({ get: () => kv.get(RKEY), set: (v) => kv.set(RKEY, v), remove: () => kv.remove(RKEY) });
  globalThis.__fake = {
    fs, kv, io, layout: LAYOUT, language, regions,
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
export async function run(ctl, job) {
  const done = job.then((v) => v, (e) => ({ kind: 'threw', error: e }));
  const r = await Promise.race([done, ctl.signal]);
  if (r === 'dead') await Promise.race([done, new Promise((resolve) => realSetTimeout(resolve, 1))]);
  return ctl.dead ? 'dead' : r;
}

/** 次の起動 2 回：前半 → 後半 → 再試行、次の起動でもう一度 */
export async function recover(dev, fault) {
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

export const rows = (dev, table) => dev.raw.prepare(`SELECT * FROM ${table} ORDER BY id`).all().map((r) => ({ ...r }));
export const snapshot = (dev) => ({
  trips: rows(dev, 'trips'),
  history: rows(dev, 'conversion_history'),
  rates: rows(dev, 'exchange_rates'),
  seq: dev.raw.prepare('SELECT name, seq FROM sqlite_sequence ORDER BY name').all().map((r) => ({ ...r })),
  files: Object.fromEntries([...dev.files].map(([k, v]) => [k, v.text]).sort()),
  language: dev.kv.get(LKEY),
  regions: dev.kv.get(RKEY),
});
/** 故障の無い時に触れてよい物を除いた、利用者のデータ（移行・予備の控えの違いは見ない） */
export const userData = (s) => ({
  ...s,
  files: Object.fromEntries(Object.entries(s.files).filter(([k]) => !k.startsWith(`${DOC}proplus/proplus-v`))),
});
export const proPlusRows = (dev, t) => SIX.flatMap((p) => {
  const f = dev.files.get(p);
  return f && f.text.includes(`"t${t}-`) ? [p] : [];
});

/** I-1〜I-9：X が残るなら何も変わらず、消えたなら X の物だけが全部消えている */
export function checkFinal(dev, before, X, tag, { markerGone = true } = {}) {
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
  const used = new Set([...after.history.map((h) => h.image_uri?.split('/').pop()), ...after.trips.map((t) => t.cover_photo)]);
  const names = new Set([
    ...before.history.filter((h) => h.trip_id === X && h.image_uri?.includes('/photos/')).map((h) => h.image_uri.split('/').pop()),
    before.trips.find((t) => t.id === X)?.cover_photo,
  ]);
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
  const regions = JSON.parse(before.regions);
  delete regions[X];
  deepEqual(JSON.parse(after.regions), regions, `${tag}: 行く国・地域`);
  // 使用中（I-15・I-20）
  const activeIds = (list) => list.filter((t) => t.is_active === 1).map((t) => t.id);
  if (!activeIds(before.trips).includes(X)) deepEqual(activeIds(after.trips), activeIds(before.trips), `${tag}: 使用中が変わった`);
  else equal(activeIds(after.trips).length, after.trips.some((t) => t.archived_at === null) ? 1 : 0, `${tag}: 使用中の数`);
  if (markerGone) equal(dev.kv.has(PKEY), false, `${tag}: 印が残った`);
  return 'deleted';
}

/** 返した語と、その時の本当の状態 */
export function checkTruth(dev, before, X, result, tag) {
  const exists = rows(dev, 'trips').some((t) => t.id === X);
  if (result.kind === 'done') {
    equal(exists, false, `${tag}: done なのに旅行が在る`);
    equal(rows(dev, 'conversion_history').filter((h) => h.trip_id === X).length, 0, `${tag}: done なのに記録が在る`);
    deepEqual(proPlusRows(dev, X), [], `${tag}: done なのに Pro+ の行が在る`);
    equal(JSON.parse(dev.kv.get(LKEY))[X], undefined, `${tag}: done なのに言語の行が在る`);
    equal(JSON.parse(dev.kv.get(RKEY))[X], undefined, `${tag}: done なのに国・地域の行が在る`);
    for (const name of ['a1', 'a2', 'cov1']) if (X === 1) equal(dev.files.has(photo(name)), false, `${tag}: done なのに写真が在る`);
  } else if (result.kind === 'partial') {
    equal(exists, false, `${tag}: partial なのに旅行が在る`);
    ok(dev.kv.has(PKEY), `${tag}: partial なのに印が無い`);
  } else if (result.kind !== 'unsettled') {
    equal(exists, true, `${tag}: ${result.kind} なのに旅行が無い`);
    deepEqual(userData(snapshot(dev)), userData(before), `${tag}: ${result.kind} なのに何かが変わった`);
  }
}


// ─── 落ちる位置の表（§3-5）─────────────────────────────────────────────────────

export const INSERT_MARKER_WRITE = new RegExp(`^kv\\.set:${PKEY}`);
export const COMMIT = /^db:DELETE FROM trips/;
export const SWEEP_DELETE = /^db:DELETE FROM conversion_history/;
/** hooks の `before` が受ける SQL（`db:` 無し） */
export const SWEEP_BARE = /^DELETE FROM conversion_history/;

export async function count(options, X) {
  const dev = await device(options);
  const h = await launch(dev);
  equal((await h.flow.deleteTrip(X)).kind, 'done');
  return h.ctl.n;
}

export async function faulted(options, X, fault, second) {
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

export function urlDeletes(dev) {
  const del = dev.files.delete.bind(dev.files);
  dev.files.delete = (p) => {
    if (!String(p).includes('/photos/')) return del(p);
    const path = new URL(p).href.replace(/[?#].*$/, '');
    if (!path.endsWith('/')) return del(path);
    for (const k of [...dev.files.keys()]) if (k.startsWith(path)) del(k);
    return true;
  };
}
export const setImage = (dev, id, uri) => dev.raw.prepare('UPDATE conversion_history SET image_uri = ? WHERE id = ?').run(uri, id);
export const storeId = () => useTripStore.getState().activeTrip?.id ?? null;
export const row = (dev, id) => rows(dev, 'trips').find((t) => t.id === id);
export const actives = (dev) => rows(dev, 'trips').filter((t) => t.is_active === 1 && t.archived_at === null).map((t) => t.id);
export const addTrip = (dev, id, createdAt) =>
  dev.raw.prepare("INSERT INTO trips (id, name, base_currency, is_active, created_at, updated_at) VALUES (?, 'more', 'THB', 0, ?, '')").run(id, createdAt);
export const onSql = (pattern, act, when = () => true) => {
  let done = false;
  return (sql, raw) => {
    if (!done && pattern.test(sql) && when()) {
      done = true;
      act(raw);
    }
  };
};
export const A1 = { match: /^fs\.delete:.*\/a1\.jpg$/ };
export const marker = (dev) => JSON.parse(dev.kv.get(PKEY));
/** 長い待ち（`ms`）だけを縮める */
export async function shortened(ms, job) {
  const real = globalThis.setTimeout;
  globalThis.setTimeout = (callback, wait, ...rest) => real(callback, wait === ms ? 20 : wait, ...rest);
  try {
    return await job();
  } finally {
    globalThis.setTimeout = real;
  }
}
/** 旅行 1 の a1 だけが消せないまま、旅行 1 が partial で終わった端末 */
export async function stuckPhoto() {
  const dev = await device();
  const h = await launch(dev);
  h.ctl.sticky = [A1];
  const first = await h.flow.deleteTrip(1);
  deepEqual([first.kind, first.remaining], ['partial', ['photos']]);
  return { dev, h };
}
