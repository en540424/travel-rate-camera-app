/**
 * PX-08（HD-06）の試験の道具（試験は持たない。名前を `.test.mjs` にしてあるのは、日本語の直書きの数え・為替の静的な検査が試験を除くため）。
 * **本物の実体**（`all-delete.native.ts`）を、本物の `migrateDatabase` で作った node:sqlite の DB・本物の HD-02 の文・本物の Pro+ の engine の上で流す。
 * 偽物は端末の口（ファイル・kv・画像のキャッシュ・読み直し）と時計だけで、全部この端末 1 台の中の Map と `:memory:` の DB に閉じる。
 * 全部の外への呼び出しに通し番号を振り、故障を入れる：`crash-before`・`crash-after`（落ちる）・`throw-before`・`throw-after`（投げる・効いたのに投げる）・
 * `hang`（返らない。起動は生きたままで、仮想の時計が時間の上限を進める）。
 */
import { deepEqual, ok } from 'node:assert/strict';
import { register } from 'node:module';
import { DatabaseSync } from 'node:sqlite';

import { makeFaultEnv } from '../proplus/proplus-fault-io.mjs';
import { V2 } from '../proplus/proplus-v2-fixtures.mjs';

// ─── 端末の口の差し替え ────────────────────────────────────────────────────────────

const STUBS = {
  expo: `export const reloadAppAsync = (r) => globalThis.__fake.reload(r);`,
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
  '@/lib/proplus/proplus-storage': `export const proPlusPlatform = { get io() { return globalThis.__fake.io; }, get layout() { return globalThis.__fake.layout; } };`,
  '@/stores/proplus-store': `export const useProPlusStore = { getState: () => globalThis.__fake.proPlusState() };`,
};
register(new URL('../proplus/ts-resolve-hook.mjs', import.meta.url));
register(`data:text/javascript,${encodeURIComponent(`
  const STUBS = ${JSON.stringify(STUBS)};
  export async function resolve(specifier, context, next) {
    if (Object.hasOwn(STUBS, specifier)) return { url: 'data:text/javascript,' + encodeURIComponent(STUBS[specifier]), shortCircuit: true };
    // Metro と同じ：iOS の実体からは .native の掃除の部品を読む
    if (specifier === '@/lib/hard-delete/temp-files' && context.parentURL?.includes('.native')) {
      return { url: new URL('./temp-files.native.ts', context.parentURL).href.split('?')[0], shortCircuit: true };
    }
    // Metro と同じ：Web の実体からは .web の消す口を読む
    if (specifier === '@/lib/fx/fx-storage-erase' && context.parentURL?.includes('/all-delete.ts')) {
      return { url: new URL('../fx/fx-storage-erase.web.ts', context.parentURL).href.split('?')[0], shortCircuit: true };
    }
    return next(specifier, context);
  }
`)}`);

globalThis.__DEV__ = false;
const { migrateDatabase } = await import('../../db/schema.ts');
export const E = await import('../proplus/proplus-engine-core.ts');
export const C = await import('../proplus/proplus-storage-core.ts');
export const M = await import('./marker-core.ts');
export const F = await import('./all-delete-flow-core.ts');
export const Q = await import('../../db/queries/hard-delete.ts');
const { FX_KV_KEYS } = await import('../fx/fx-storage-core.ts');
export const R = await import('./storage-registry-core.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator } = await import('../../i18n/i18n-core.ts');
const tJa = createTranslator(DICTIONARIES, 'ja');

export const DOC = 'file:///var/mobile/Containers/Data/Application/0000-AAAA/Documents/';
export const CACHE = 'file:///var/mobile/Containers/Data/Application/0000-AAAA/Library/Caches/';
export const LAYOUT = C.makeNativeLayout(DOC);
export const AKEY = M.ALL_DATA_DELETE_MARKER_KEY;
export const TKEY = M.TRIP_DELETE_MARKER_KEY;
export const NKEY = C.PROPLUS_KV_KEYS.notifications;
export const DKEY = C.PROPLUS_KV_KEYS.deletePending;
export const GATE_KEYS = R.gateKvKeys(FX_KV_KEYS);
export const FX_KEYS = Object.values(FX_KV_KEYS);
export const CONSENT = `${DOC}proplus/ai-consent-v1.json`;
export const NOW = new Date('2026-12-23T12:00:00.000Z');
export const AT = '2026-11-01T00:00:00.000Z';
export const SIX = [LAYOUT.v2.main, LAYOUT.v2.tmp, LAYOUT.v2.bak, LAYOUT.v1.main, LAYOUT.v1.tmp, LAYOUT.v1.bak];
export const photo = (name) => `${DOC}photos/${name}`;
const J = JSON.stringify;

export const marker = (o = {}) => J({
  v: 1, startedAt: new Date(NOW.getTime() - 5_000).toISOString(), stage: 'requested', maxTripId: 3, maxHistoryId: 6, ...o,
});

// 実体の `new Date()` を試験の時刻にする（`wall.ms` を進められる）
const RealDate = globalThis.Date;
export const wall = { ms: NOW.getTime() };
globalThis.Date = class extends RealDate {
  constructor(...args) {
    super(...(args.length ? args : [wall.ms]));
  }
  static now() {
    return wall.ms;
  }
};

// ─── 仮想の時計 ────────────────────────────────────────────────────────────────

const realSetTimeout = globalThis.setTimeout;
const flush = () => new Promise((resolve) => setImmediate(resolve));
export const clock = { now: 0, seq: 0, timers: new Map() };
globalThis.setTimeout = (fn, ms = 0) => {
  const id = ++clock.seq;
  clock.timers.set(id, { t: clock.now + ms, fn });
  return id;
};
globalThis.clearTimeout = (id) => void clock.timers.delete(id);
export { flush, realSetTimeout };

/** 次の時計を 1 つ進める。無ければ false */
export function tick() {
  let best = null;
  for (const [id, x] of clock.timers) if (!best || x.t < best[1].t || (x.t === best[1].t && id < best[0])) best = [id, x];
  if (!best) return false;
  clock.timers.delete(best[0]);
  clock.now = best[1].t;
  best[1].fn();
  return true;
}

// ─── 故障 ──────────────────────────────────────────────────────────────────────

export const MODES = ['crash-before', 'crash-after', 'throw-before', 'throw-after', 'hang'];

export function makeController() {
  const c = {
    n: 0, log: [], fault: null, sticky: [], dead: false, fired: null, releases: [],
    /** `effect` は同期でも非同期でもよい */
    async call(op, effect) {
      if (c.dead) return new Promise(() => {});
      c.n += 1;
      c.log.push(op);
      // 番号の故障がこの呼び出しに当たる時は、続く故障より先
      for (const s of c.fault?.at === c.n ? [] : c.sticky) {
        if (!s.match.test(op)) continue;
        if (s.mode === 'hang') return new Promise(() => {});
        if (s.mode === 'ignore') return undefined;
        throw new Error(`EIO(sticky) ${op}`);
      }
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
      if (mode === 'hang') {
        // 後から返せる（`releases`）
        return new Promise((resolve, reject) => c.releases.push(() => Promise.resolve().then(effect).then(resolve, reject)));
      }
      if (mode === 'crash-after') await effect();
      c.dead = true;
      clock.timers.clear();
      return new Promise(() => {});
    },
  };
  return c;
}

// ─── 始点 ──────────────────────────────────────────────────────────────────────

const base = (id) => ({ id, createdAt: AT, updatedAt: AT, deletedAt: null });
const event = (id, tripId) => ({ ...base(id), tripId, kind: 'meal', title: id, startsLocal: '2026-12-20T19:00', endsLocal: null, tz: 'Europe/Paris', allDay: false, placeId: null, memo: '' });
const attach = (id, tripId) => ({ ...base(id), tripId, owner: { type: 'trip' }, kind: 'pdf', title: id, relPath: `attachments/${id}.pdf`, url: null, mime: null, byteSize: 3 });
export const PROPLUS = { ...V2.EMPTY_PROPLUS_STATE_V2, events: [event('t1-ev', 1)], attachments: [attach('t1-a', 1)] };

const flat = (p) => (p.length === 1 && Array.isArray(p[0]) ? p[0] : p);

const template = new DatabaseSync(':memory:');
await migrateDatabase({
  execAsync: async (sql) => template.exec(sql),
  runAsync: async (sql, ...p) => template.prepare(sql).run(...flat(p)),
  getFirstAsync: async (sql, ...p) => template.prepare(sql).get(...flat(p)) ?? null,
  getAllAsync: async (sql, ...p) => template.prepare(sql).all(...flat(p)),
  async withTransactionAsync(task) {
    template.exec('BEGIN');
    await task();
    template.exec('COMMIT');
  },
}, { allowV8: true });
const SCHEMA = template.prepare("SELECT sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%'").all().map((r) => r.sql);

export function addTrip(dev, id, { active = 0, archived = null, cover = null } = {}) {
  dev.raw.prepare('INSERT INTO trips (id, name, base_currency, is_active, archived_at, created_at, updated_at, cover_photo) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, `trip${id}`, 'USD', active, archived, `2026-01-0${Math.min(id, 9)} 00:00:00`, AT, cover);
}
export function addRecord(dev, id, tripId, image = null) {
  dev.raw.prepare("INSERT INTO conversion_history (id, currency, foreign_amount, jpy_amount, rate_used, trip_id, image_uri) VALUES (?, 'USD', 1, 150, 150, ?, ?)")
    .run(id, tripId, image);
}

/** 端末 1 台。旅行 1〜3（3 は終了）・記録 1〜6（6 は旅行なし）・写真・Pro+・同意・kv・キャッシュが全部在る。`stored`：PX-08 の印 */
export function device(stored = marker()) {
  const raw = new DatabaseSync(':memory:');
  for (const sql of SCHEMA) raw.exec(sql);
  const dev = { raw, files: new Map(), dirs: new Set(), kv: new Map(), reloads: 0, images: 0, cancelledAll: 0 };
  addTrip(dev, 1, { active: 1, cover: 'cover1.jpg' });
  addTrip(dev, 2);
  addTrip(dev, 3, { archived: AT, cover: 'cover3.jpg' });
  for (const [id, tripId, name] of [[1, 1, 'a.jpg'], [2, 1, 'b.jpg'], [3, 2, 'c.jpg'], [4, 2, null], [5, 3, 'd.jpg'], [6, null, 'e.jpg']]) {
    addRecord(dev, id, tripId, name && photo(name));
  }
  raw.prepare("INSERT INTO exchange_rates (currency, rate) VALUES ('USD', 150)").run();
  const put = (p, text) => dev.files.set(p, { text, mtimeMs: Date.parse(AT) });
  for (const name of ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg', 'e.jpg', 'orphan.jpg', 'odd name.jpg', 'cover1.jpg', 'cover3.jpg']) put(photo(name), name);
  put(photo('folder/inner.jpg'), 'inner');
  dev.dirs.add(photo('folder'));
  put(LAYOUT.v2.main, J(PROPLUS));
  put(LAYOUT.v2.bak, J(PROPLUS));
  put(`${LAYOUT.attachmentsDir}t1-a.pdf`, 'PDF');
  put(CONSENT, J({ version: 2 }));
  put(`${CACHE}travelrate_history.csv`, 'csv');
  put(`${CACHE}Camera/x.jpg`, 'x');
  put(`${CACHE}ImagePicker/y.jpg`, 'y');
  put(`${CACHE}DocumentPicker/z.pdf`, 'z');
  put(`${CACHE}AttachmentShare/att-1/予約.pdf`, 's');
  put(`${CACHE}ImageManipulator/m.jpg`, 'm');
  put(`${CACHE}keep.txt`, 'keep');
  for (const key of GATE_KEYS) dev.kv.set(key, `value of ${key}`);
  dev.kv.set(TKEY, J({ v: 1, tripId: 9, startedAt: AT, wasActive: false, photos: [], done: true }));
  dev.kv.set(NKEY, J({ r: { osId: 'os-1', fireAt: AT } }));
  dev.kv.set('dev_plan_override_v1', 'keep');
  if (stored === null) dev.kv.delete(AKEY);
  else dev.kv.set(AKEY, stored);
  return dev;
}

let launches = 0;

/** 起動し直す：engine と流れは新しく、DB・ファイル・kv はそのまま */
export async function launch(dev, { ctl = makeController(), hooks = {}, engineHooks } = {}) {
  clock.timers.clear();
  // 落ちた起動の取引は、次に開いた時には戻っている
  if (dev.raw.isTransaction) dev.raw.exec('ROLLBACK');
  const faultEnv = makeFaultEnv();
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
  const under = (p) => (p.endsWith('/') ? p : `${p}/`);
  const has = (p) => [...dev.files.keys()].some((k) => k.startsWith(under(p)));
  const fs = {
    delete: (p) => ctl.call(`fs.delete:${p}`, () => {
      dev.files.delete(p);
      for (const k of [...dev.files.keys()]) if (k.startsWith(under(p))) dev.files.delete(k);
    }),
    readDirectory: (p) => ctl.call(`fs.readDirectory:${p}`, () => [...new Set([...dev.files.keys()]
      .filter((k) => k.startsWith(under(p))).map((k) => k.slice(under(p).length).split('/')[0]))]),
    getInfo: (p) => ctl.call(`fs.getInfo:${p}`, () => {
      const isDirectory = !dev.files.has(p) && (has(p) || dev.dirs.has(p));
      return { exists: dev.files.has(p) || isDirectory, isDirectory };
    }),
    clearDisk: () => ctl.call('image.clearDisk', () => void (dev.images += 1)),
    clearMemory: () => ctl.call('image.clearMemory', () => undefined),
  };
  const engine = E.createProPlusEngine({
    io, kv, layout: LAYOUT, attachmentsEnabled: true, now: () => NOW, newId: () => 'new-id', getT: () => tJa,
    hooks: engineHooks ?? {
      cancelNotifications: async () => {},
      cancelAllNotifications: async () => void (dev.cancelledAll += 1),
    },
  });
  globalThis.__fake = {
    fs, kv, io, layout: LAYOUT,
    reload: () => ctl.call('reload', () => void (dev.reloads += 1)),
    proPlusState: () => ({ ...engine.getState(), load: () => engine.load(), resetAllData: (c) => engine.resetAll(c) }),
  };
  launches += 1;
  const { allDeleteFor } = await import(`./all-delete.native.ts?launch=${launches}`);
  let deleting = false;
  const call = async (sql, run) => {
    const s = String(sql).trim().replace(/\s+/g, ' ');
    // 消す口が最初に呼ばれる時は、画面が必ず「削除しています」になっている（`drive` が見る）
    if (!deleting && /^DELETE /.test(s)) {
      deleting = true;
      const v = flow.view();
      if (v.kind !== 'running' || v.preparing) badViews.push({ firstDelete: s, view: v });
    }
    await hooks.before?.(s, dev.raw);
    return ctl.call(`db:${s}`, run);
  };
  const db = {
    execAsync: (sql) => call(sql, () => dev.raw.exec(sql)),
    runAsync: (sql, ...p) => call(sql, () => dev.raw.prepare(sql).run(...flat(p))),
    getFirstAsync: (sql, ...p) => call(sql, () => dev.raw.prepare(sql).get(...flat(p)) ?? null),
    getAllAsync: (sql, ...p) => call(sql, () => dev.raw.prepare(sql).all(...flat(p))),
    isInTransactionAsync: () => ctl.call('db:isInTransaction', () => hooks.inTransaction?.(dev.raw) ?? dev.raw.isTransaction),
  };
  const flow = allDeleteFor(db);
  // どの組でも出てはいけない画面：保存できていないのに開き直しを勧める（`drive` が見る）
  flow.subscribe(() => {
    const v = flow.view();
    if (v.kind === 'failed' && v.cannotStop && v.reopen) badViews.push(v);
  });
  return { flow, ctl, engine, db, allDeleteFor };
}

/**
 * 仕事を、返るか、進める物が無くなるまで流す。`stuck`：返らない（時計も無い）。`dead`：落ちた。
 * 仮想の時計は、ほかに動く物が無い時だけ進める
 */
const badViews = [];
export async function drive(ctl, job) {
  let settled = false;
  let value;
  job.then((v) => ((settled = true), (value = v)), (e) => ((settled = true), (value = { threw: e })));
  for (let guard = 0; guard < 2_000; guard++) {
    for (let i = 0; i < 3; i++) await flush();
    deepEqual(badViews, [], 'cannotStop と reopen が同時に出た・「削除しています」を出さずに消し始めた');
    if (ctl.dead) return { state: 'dead' };
    if (settled) {
      ok(!value?.threw, `流れは投げない：${value?.threw?.stack}`);
      return { state: 'settled', value };
    }
    if (!tick()) return { state: 'stuck' };
  }
  throw new Error('the clock never settles');
}

/**
 * 門を起動して、開くまで進める。`answer(view, round)` が押すボタンを返す（null で止める）。
 * 返り値：通った画面の列と、終わり方（`open`・`done`・`waiting`：操作待ち・`stuck`・`dead`）
 */
export async function runGate(h, answer = defaultAnswer) {
  const views = [];
  const unsubscribe = h.flow.subscribe(() => views.push(h.flow.view()));
  try {
    let r = await drive(h.ctl, h.flow.start());
    for (let round = 0; round < 8; round++) {
      if (r.state !== 'settled') return { views, end: r.state };
      const view = h.flow.view();
      if (view.kind === 'open' || view.kind === 'done') return { views, end: view.kind };
      // 出口：操作を待つ画面には、必ず押せる物が在る
      ok((view.kind === 'ask' || view.kind === 'failed') && view.actions.length > 0, `出口が無い：${J(view)}`);
      const action = answer(view, round);
      if (action === null) return { views, end: 'waiting' };
      ok(view.actions.includes(action), `${action} が出ていない：${J(view)}`);
      r = await drive(h.ctl, h.flow.choose(action));
    }
    return { views, end: 'waiting' };
  } finally {
    unsubscribe();
  }
}

/** 失敗は 1 回だけやり直し、次は出口から開く。聞かれたら、後の物を消さない方を選ぶ */
export function defaultAnswer(view, round) {
  const has = (a) => view.actions.includes(a);
  if (view.kind === 'ask') return has('stop') ? 'stop' : has('keep_new') ? 'keep_new' : 'delete_all';
  if (round === 0 && has('retry')) return 'retry';
  if (round === 0 && has('stop_again')) return 'stop_again';
  if (has('stop')) return 'stop';
  if (has('open_once')) return 'open_once';
  return null;
}

// ─── 見方 ──────────────────────────────────────────────────────────────────────

const rows = (dev, table) => dev.raw.prepare(`SELECT * FROM ${table} ORDER BY id`).all().map((r) => ({ ...r }));
export const snapshot = (dev) => ({
  trips: rows(dev, 'trips'),
  history: rows(dev, 'conversion_history'),
  rates: rows(dev, 'exchange_rates'),
  files: Object.fromEntries([...dev.files].map(([k, v]) => [k, v.text]).sort()),
  kv: Object.fromEntries([...dev.kv].filter(([k]) => k !== AKEY).sort()),
});
export const seq = (dev) => dev.raw.prepare('SELECT name, seq FROM sqlite_sequence ORDER BY name').all().map((r) => ({ ...r }));

/** 全部消えた端末に残ってよい物だけが在る。違う所の一覧（空なら全部消えた） */
export function leftovers(dev) {
  const out = [];
  for (const table of ['trips', 'conversion_history', 'exchange_rates']) {
    if (rows(dev, table).length) out.push(`db:${table}`);
  }
  const allowed = new Set([photo('odd name.jpg'), photo('folder/inner.jpg'), `${CACHE}keep.txt`]);
  for (const p of dev.files.keys()) if (!allowed.has(p)) out.push(p);
  for (const key of [...GATE_KEYS, AKEY, NKEY, DKEY]) if (dev.kv.has(key) && !(key === AKEY && dev.kv.get(key) === 'cancelled')) out.push(`kv:${key}`);
  if (dev.kv.get('dev_plan_override_v1') !== 'keep') out.push('dev_plan was removed');
  for (const p of allowed) if (!dev.files.has(p)) out.push(`removed: ${p}`);
  return out;
}

/** 確認の後に作った旅行（10。表紙つき）・記録（20）・前からある旅行への記録（21）と、その写真 */
export function addNewer(dev) {
  addTrip(dev, 10, { cover: 'new-cover.jpg' });
  addRecord(dev, 20, 10, photo('new.jpg'));
  addRecord(dev, 21, 1, photo('new-old-trip.jpg'));
  for (const name of ['new.jpg', 'new-old-trip.jpg', 'new-cover.jpg']) dev.files.set(photo(name), { text: name, mtimeMs: 0 });
}
export const newerIntact = (dev) => {
  ok(dev.raw.prepare('SELECT 1 FROM trips WHERE id = 10').get(), '後の旅行が消えた');
  ok(dev.raw.prepare('SELECT 1 FROM conversion_history WHERE id = 20').get(), '後の記録が消えた');
  ok(dev.files.has(photo('new.jpg')), '後の写真が消えた');
  ok(dev.files.has(photo('new-cover.jpg')), '後の旅行の表紙が消えた');
  // 前の旅行へ後から足した記録は、旅行が残っている限り在る
  if (dev.raw.prepare('SELECT 1 FROM trips WHERE id = 1').get()) ok(dev.raw.prepare('SELECT 1 FROM conversion_history WHERE id = 21').get(), '前の旅行の後の記録だけが消えた');
};
