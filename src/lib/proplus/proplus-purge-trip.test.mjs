/**
 * PX-07 の Pro+ の手順（engine の `purgeTrip`・設計書 `design/px07-08-hard-delete-design-2026-12.md` §3-3・§3-9・§11・§12 の HD-04a）。
 * 偽のファイル・kv（`proplus-fault-io.mjs`）の上で、全部の呼び出し（ファイル・kv・残る記録の読み取り・通知の取り消し）に故障を 1 つずつ入れる。
 * 「旅行 X の行」は id が `x-` で始まる行（と X の記録 1 の紐付け）。ほかは元と同じでなければならない。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { makeFaultEnv } from './proplus-fault-io.mjs';
import { V2 } from './proplus-v2-fixtures.mjs';
import { listSources, readSource } from './proplus-static-sources.mjs';

const E = await import('./proplus-engine-core.ts');
const C = await import('./proplus-storage-core.ts');
const { makeProPlusActions } = await import('./proplus-store-actions-core.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator } = await import('../../i18n/i18n-core.ts');

const tJa = createTranslator(DICTIONARIES, 'ja');
const DOC = 'file:///var/mobile/Containers/Data/Application/0000-AAAA/Documents/';
const L = C.makeNativeLayout(DOC);
const ATT = L.attachmentsDir;
const NKEY = C.PROPLUS_KV_KEYS.notifications;
const AT = '2026-11-01T00:00:00.000Z';
const X = 1;
const J = JSON.stringify;
const SIX = [L.v2.main, L.v2.tmp, L.v2.bak, L.v1.main, L.v1.tmp, L.v1.bak];
const COPIES = [L.v2.tmp, L.v2.bak, L.v1.tmp, L.v1.bak, L.v1.main];
const KINDS = ['places', 'events', 'notes', 'listItems', 'reminders', 'attachments', 'links'];

/** 列が返らない壊れ方を、試験が固まる形でなく失敗にする */
function within(promise, tag) {
  let timer;
  const limit = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`返らない: ${tag}`)), 1000); });
  return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
}

// ─── 始点の状態 ──────────────────────────────────────────────────────────────────────

const base = (id, o = {}) => ({ id, createdAt: AT, updatedAt: AT, deletedAt: null, ...o });
const place = (id, tripId) => base(id, { name: id, lat: null, lng: null, coordSource: null, applePlaceId: null, memo: '', tripId });
const event = (id, tripId, placeId = null) => base(id, { tripId, kind: 'meal', title: id, startsLocal: '2026-12-20T19:00', endsLocal: null, tz: 'Europe/Paris', allDay: false, placeId, memo: '' });
const note = (id, tripId) => base(id, { tripId, eventId: null, title: id, body: '', pinned: false, sortKey: 1 });
const item = (id, tripId) => base(id, { listKind: 'shopping', tripId, title: id, quantity: null, category: null, phase: null, checked: false, checkedAt: null, placeId: null, memo: '', sortKey: 1, sourceItemId: null });
const reminder = (id, tripId) => base(id, { tripId, target: { type: 'none' }, title: id, trigger: { kind: 'absolute', atLocal: '2027-01-20T09:00', tz: 'UTC' }, enabled: true, doneAt: null });
const attach = (id, tripId) => base(id, { tripId, owner: { type: 'trip' }, kind: 'pdf', title: id, relPath: `attachments/${id}.pdf`, url: null, mime: null, byteSize: 3 });

const FULL = {
  ...V2.EMPTY_PROPLUS_STATE_V2,
  places: [place('x-pl', X), place('shared', X), place('o-pl', 2)],
  links: [{ historyId: 1, placeId: 'x-pl' }, { historyId: 10, placeId: 'o-pl' }],
  events: [event('x-ev', X, 'x-pl'), event('o-ev', 2, 'shared'), event('o-ev3', 3)],
  notes: [note('x-no', X), note('o-no', 2)],
  listItems: [item('x-it', X), item('o-it', 2), item('o-free', null)],
  reminders: [reminder('x-r1', X), reminder('x-r2', X), reminder('o-r', 2)],
  attachments: [attach('x-a', X), attach('o-a', 2)],
};
const PURGED = {
  ...FULL,
  places: [{ ...FULL.places[1], tripId: 2 }, FULL.places[2]],
  links: [FULL.links[1]],
  events: FULL.events.slice(1), notes: FULL.notes.slice(1), listItems: FULL.listItems.slice(1), reminders: FULL.reminders.slice(2), attachments: FULL.attachments.slice(1),
};
const V1TEXT = J({ version: 1, places: FULL.places.map(({ tripId, memo, ...p }) => ({ ...p, memo, tripId, deletedAt: undefined })), links: FULL.links, events: FULL.events });
const records = (...pairs) => ({ kind: 'ok', records: pairs.map(([id, trip_id]) => ({ id, trip_id })) });
const HISTORY = () => records([10, 2], [11, null], [12, 3]);
const SCHEDULED = { 'x-r1': { osId: 'os-x1', fireAt: AT }, 'x-r2': { osId: 'os-x2', fireAt: AT }, 'o-r': { osId: 'os-o', fireAt: AT } };
const OUTSIDE = { [`${DOC}SQLite/travelrate.db`]: 'DB', [`${DOC}photos/1.jpg`]: 'P1' };
const ATTFILES = { [`${ATT}x-a.pdf`]: 'XXX', [`${ATT}o-a.pdf`]: 'OOO' };

/** 始点：`files` は端末に在る物。`migrationFails` は読み込みの移行の保存が落ちた端末（v1 だけのまま） */
const STARTS = {
  'v2': { files: { [L.v2.main]: J(FULL) } },
  'v2+bak+v1': { files: { [L.v2.main]: J(FULL), [L.v2.bak]: J(FULL), [L.v1.main]: V1TEXT, [L.v1.tmp]: V1TEXT, [L.v1.bak]: V1TEXT } },
  'tmp だけ': { files: { [L.v2.tmp]: J(FULL) } },
  'bak だけ': { files: { [L.v2.bak]: J(FULL), [L.v1.main]: V1TEXT } },
  'v1 だけ（移行の保存が失敗）': { files: { [L.v1.main]: V1TEXT }, migrationFails: true },
  '続き（本体は済み・控えに X が残る）': { files: { [L.v2.main]: J(PURGED), [L.v2.bak]: J(FULL), [L.v1.main]: V1TEXT } },
};

function mkEnv(files, kv = { [NKEY]: J(SCHEDULED) }) {
  const e = makeFaultEnv();
  for (const [p, t] of Object.entries({ ...OUTSIDE, ...ATTFILES, ...files })) e.put(p, t);
  for (const [k, v] of Object.entries(kv)) e.kvStore.set(k, v);
  return e;
}

function mkEngine(e, { io = e.io, kv = e.kv, hooks, access = 'full', hookTimeoutMs = 5, cancelTotalTimeoutMs } = {}) {
  const cancelled = [];
  const engine = E.createProPlusEngine({
    io, kv, layout: L, attachmentsEnabled: true, now: () => new Date(e.st.nowMs), newId: () => 'new-id', getT: () => tJa, hookTimeoutMs, cancelTotalTimeoutMs,
    hooks: hooks ?? { cancelNotifications: async (c) => { cancelled.push(...c); } },
  });
  engine.setAccess(access);
  return { engine, cancelled };
}

async function loaded(start, opts) {
  const e = mkEnv(start.files, opts?.kv);
  const h = mkEngine(e, opts);
  if (start.migrationFails) e.st.sticky = [{ op: 'write', path: L.v2.tmp }];
  await h.engine.load();
  e.st.sticky = [];
  assert.equal(h.engine.getState().loadStatus.status, 'ok');
  e.resetCount();
  return { e, ...h };
}

// ─── 見方 ────────────────────────────────────────────────────────────────────────────

const isX = (kind, row) => (kind === 'links' ? row.historyId === 1 : row.id.startsWith('x-'));
/** ほかの旅行の行（付け替わる場所 `shared` は id と名前だけを見る） */
const others = (s) => Object.fromEntries(KINDS.map((k) => [k, s[k].filter((r) => !isX(k, r)).map((r) => (r.id === 'shared' ? { id: r.id, name: r.name } : r))]));
const xRows = (s) => KINDS.flatMap((k) => s[k].filter((r) => isX(k, r)).map((r) => (k === 'links' ? 'link1' : r.id))).sort();
const textHasX = (text) => /"x-[a-z0-9]+"|"historyId":1[,}]/.test(text);

/** 端末の写しから起動して読むだけ。ほかの旅行の行が元と同じ・X の行は全部在るか全部無いか */
async function assertSafeOnBoot(e, orig, tag) {
  const c = e.clone();
  const { engine } = mkEngine(c);
  await engine.load();
  const s = engine.getState();
  assert.equal(s.loadStatus.status, 'ok', `${tag}: 起動で読めない`);
  assert.deepEqual(others(s.data), others(orig), `${tag}: ほかの旅行の行`);
  const x = xRows(s.data);
  assert.ok(x.length === 0 || J(x) === J(xRows(orig)), `${tag}: X の行が半端 ${x}`);
  for (const [p, t] of Object.entries(OUTSIDE)) assert.equal(c.files.get(p)?.text, t, tag);
  assert.equal(c.files.get(`${ATT}o-a.pdf`)?.text, 'OOO', tag);
}

/** 「済み」の時に本当に残っていないか（添付のファイルは呼び手が見る） */
function assertNothingLeft(e, orig, tag) {
  for (const p of COPIES) assert.equal(e.files.has(p), false, `${tag}: ${p} が残っている`);
  const main = e.files.get(L.v2.main);
  assert.ok(main, `${tag}: 本体が無い`);
  assert.equal(textHasX(main.text), false, `${tag}: 本体に X が残っている`);
  assert.deepEqual(others(JSON.parse(main.text)), others(orig), `${tag}: ほかの旅行の行`);
}

/** 消した旅行が戻らない：起動し直しても X が無い。X の添付のファイルは、無いか、誰も指さず 24 時間後の掃除で消える */
async function assertGoneAfterBoot(e, orig, tag) {
  const c = e.clone();
  const { engine } = mkEngine(c);
  await engine.load();
  assert.deepEqual(xRows(engine.getState().data), [], `${tag}: 起動し直すと X が戻る`);
  if (c.files.has(`${ATT}x-a.pdf`)) {
    c.st.nowMs += 25 * 60 * 60 * 1000;
    await engine.runCleanup({ force: true });
    assert.equal(c.files.has(`${ATT}x-a.pdf`), false, `${tag}: 孤児の添付が掃除で消えない`);
  }
  if (orig.attachments.some((a) => a.id === 'o-a')) assert.equal(c.files.get(`${ATT}o-a.pdf`)?.text, 'OOO', tag);
  assertNothingLeft(c, orig, tag);
}

// ─── 故障を入れる層 ──────────────────────────────────────────────────────────────────

const READS = new Set(['exists', 'readText', 'listDir', 'stat', 'kv.get']);
const IO_NAMES = { exists: 'exists', readText: 'readText', writeText: 'write', move: 'move', copy: 'copy', remove: 'remove', makeDir: 'mkdir', listDir: 'listDir', stat: 'stat' };
function modesFor(op) {
  if (op === 'history') return ['crash-before', 'throw-before', 'hang'];
  if (op === 'cancel') return ['crash-before', 'crash-after', 'throw-before', 'throw-after', 'hang', 'hang-after'];
  if (READS.has(op)) return ['crash-before', 'throw-before', 'lie', 'hang'];
  return ['crash-before', 'crash-after', 'crash-torn', 'throw-before', 'throw-after', 'throw-torn', 'drop', 'hang', 'hang-after'];
}

/**
 * ファイル・kv・残る記録の読み取り・通知の取り消しに通し番号を振り、`fault.at` 番目に故障を入れる。共用の偽の層に無い 2 つをここで足す：
 * `drop`（投げずに何もしない＝書けていない）・`hang`／`hang-after`（返らない）
 */
function inject(e, fault) {
  const calls = [];
  const cancelled = [];
  let signalHang;
  const hung = new Promise((r) => { signalHang = r; });
  const never = () => new Promise(() => {});
  let crashed = false;
  async function through(op, run, isPort) {
    calls.push(op);
    if (e.st.dead) throw new Error('dead');
    if (!fault || calls.length !== fault.at) return run();
    const mode = fault.mode;
    if (mode.startsWith('crash')) crashed = true;
    if (mode === 'drop') return undefined;
    if (mode === 'hang' || mode === 'hang-after') {
      if (mode === 'hang-after') await run();
      if (op !== 'cancel' && op !== 'history') { crashed = true; signalHang(); } // 上限の無い口が返らない＝その場でアプリが終わったのと同じ
      return never();
    }
    if (!isPort) { e.st.fault = { at: e.st.n + 1, mode }; return run(); }
    if (mode === 'crash-before') { e.st.dead = true; throw new Error('crash'); }
    if (mode === 'throw-before') throw new Error(`EIO ${op}`);
    await run();
    if (mode === 'crash-after') e.st.dead = true;
    throw new Error(`EIO-after ${op}`);
  }
  const io = Object.fromEntries(Object.entries(IO_NAMES).map(([m, op]) => [m, (...a) => through(op, () => e.io[m](...a))]));
  const kv = Object.fromEntries(['get', 'set', 'remove'].map((m) => [m, (...a) => through(`kv.${m}`, () => e.kv[m](...a))]));
  const hooks = { cancelNotifications: (c) => through('cancel', async () => { cancelled.push(...c); }, true) };
  const history = () => through('history', async () => HISTORY(), true);
  return { io, kv, hooks, history, calls, cancelled, hung, isCrashed: () => crashed };
}

/** 始点を読み込んだ engine の `purgeTrip` を、故障の層を通して 1 回流す */
async function runWithFault(start, fault) {
  const e = mkEnv(start.files);
  let armed = null;
  let probe = null;
  const via = (name) => (...a) => (armed ? armed[name.port][name.method](...a) : e[name.port][name.method](...a));
  const io = Object.fromEntries(Object.keys(IO_NAMES).map((m) => [m, via({ port: 'io', method: m })]));
  const kv = Object.fromEntries(['get', 'set', 'remove'].map((m) => [m, via({ port: 'kv', method: m })]));
  const late = { cancelNotifications: async (c) => { if (armed) return armed.hooks.cancelNotifications(c); probe?.cancelled.push(...c); return undefined; } };
  const { engine } = mkEngine(e, { io, kv, hooks: late });
  if (start.migrationFails) e.st.sticky = [{ op: 'write', path: L.v2.tmp }];
  await engine.load();
  e.st.sticky = [];
  const orig = engine.getState().data;
  e.resetCount();
  armed = inject(e, fault);
  probe = armed;
  const result = await within(Promise.race([engine.purgeTrip(X, probe.history), probe.hung.then(() => null)]), J(fault));
  armed = null;
  return { e, engine, orig, probe, result, crashed: probe.isCrashed() };
}

// ─── 故障の総当たり ──────────────────────────────────────────────────────────────────

for (const [name, start] of Object.entries(STARTS)) {
  test(`故障の総当たり（${name}）：どの呼び出しがどう落ちても、ほかの旅行は元のまま・X は戻らない・「済み」なら残っていない`, async () => {
    const clean = await runWithFault(start, null);
    assert.deepEqual(clean.result, { status: 'done' });
    assertNothingLeft(clean.e, clean.orig, name);
    // 始点の状態が X の添付の行を持つ時だけ、ファイルまで消える（版 1・本体が済みの続きでは行が無いので、掃除が消す）
    const hasAttachment = xRows(clean.orig).includes('x-a');
    assert.equal(clean.e.files.has(`${ATT}x-a.pdf`), !hasAttachment);
    let runs = 0;
    for (let at = 1; at <= clean.probe.calls.length; at++) {
      for (const mode of modesFor(clean.probe.calls[at - 1])) {
        const tag = `${name} #${at} ${clean.probe.calls[at - 1]} ${mode}`;
        const { e, engine, orig, probe, result, crashed } = await runWithFault(start, { at, mode });
        runs++;
        e.revive();
        // 1：次の起動は、何もしなくても安全
        await assertSafeOnBoot(e, orig, tag);
        // 2：「済み」と言った時は本当に残っていない
        if (!crashed && result.status === 'done') {
          assertNothingLeft(e, orig, tag);
          if (hasAttachment) assert.equal(e.files.has(`${ATT}x-a.pdf`), false, `${tag}: 済みなのに添付が残る`);
          // 通知は取り消してある（対応表の書き込みが黙って落ちた時だけ、取り消し済みの番号が表に残り得る。次の同期がもう一度取り消すだけ）
          const notCancelled = xRows(orig).filter((id) => id.startsWith('x-r') && !probe.cancelled.some((c) => c.reminderId === id));
          assert.deepEqual(notCancelled, [], `${tag}: 済みなのに通知が残る`);
        }
        // 対応表：取り消していない通知は外さない
        const map = JSON.parse(e.kvStore.get(NKEY));
        assert.deepEqual(map['o-r'], SCHEDULED['o-r'], tag);
        for (const id of ['x-r1', 'x-r2']) if (!(id in map)) assert.ok(probe.cancelled.some((c) => c.reminderId === id), `${tag}: ${id} を取り消さずに外した`);
        // 3：次の起動でもう一度流すと済む
        const again = e.clone();
        const next = mkEngine(again);
        await next.engine.load();
        assert.deepEqual(await next.engine.purgeTrip(X, async () => HISTORY()), { status: 'done' }, `${tag}: 起動し直した後`);
        await assertGoneAfterBoot(again, orig, `${tag}（起動し直し）`);
        // 4：アプリを開いたままもう一度流しても済む
        if (!crashed) {
          if (engine.getState().saveUnknown) await engine.load();
          assert.deepEqual(await engine.purgeTrip(X, async () => HISTORY()), { status: 'done' }, `${tag}: 同じ起動の 2 回目`);
          await assertGoneAfterBoot(e, orig, `${tag}（同じ起動）`);
        }
      }
    }
    assert.ok(runs > 80, `${name}: ${runs}`);
  });
}

// ─── 順と保存 ────────────────────────────────────────────────────────────────────────

test('順：通知の取り消し → 保存 → 本体の確かめ → v2 の .tmp・.bak → v1 の .tmp・.bak・本体 → 添付（INV-17）', async () => {
  const { result, probe, e, orig } = await runWithFault(STARTS['v2+bak+v1'], null);
  assert.deepEqual(result, { status: 'done' });
  assert.deepEqual(probe.cancelled, [{ reminderId: 'x-r1', osId: 'os-x1' }, { reminderId: 'x-r2', osId: 'os-x2' }]);
  assert.deepEqual(JSON.parse(e.kvStore.get(NKEY)), { 'o-r': SCHEDULED['o-r'] });
  const removes = e.st.log.filter((l) => l.op === 'remove').map((l) => l.args[0]);
  assert.deepEqual(removes, [L.v2.tmp, L.v1.tmp, L.v1.bak, L.v1.main, L.v2.bak, `${ATT}x-a.pdf`]);
  assert.ok(probe.calls.indexOf('cancel') < probe.calls.indexOf('write'));
  assert.deepEqual(others(orig), others(JSON.parse(e.files.get(L.v2.main).text)));
  assert.equal(JSON.parse(e.files.get(L.v2.main).text).places.find((p) => p.id === 'shared').tripId, 2);
});

test('変わりが無く本体が在る時は書かない。控えと版 1 は消す（保存の直後に落ちた続き）', async () => {
  const { engine, e } = await loaded(STARTS['続き（本体は済み・控えに X が残る）']);
  assert.deepEqual(await engine.purgeTrip(X, async () => HISTORY()), { status: 'done' });
  assert.equal(e.st.log.filter((l) => ['write', 'move'].includes(l.op)).length, 0);
  for (const p of COPIES) assert.equal(e.files.has(p), false, p);
});

test('変わりが無くても、本体が無ければ保存してから控えを消す', async () => {
  for (const files of [{ [L.v2.tmp]: J(PURGED) }, { [L.v2.bak]: J(PURGED) }]) {
    const { engine, e } = await loaded({ files });
    assert.deepEqual(await engine.purgeTrip(X, async () => HISTORY()), { status: 'done' });
    assert.deepEqual(JSON.parse(e.files.get(L.v2.main).text), PURGED);
  }
});

test('保存の④が失敗して本体が無い（.tmp＝新・.bak＝旧）：commit は成功と読むが、本体を確かめられないので何も消さない', async () => {
  const { engine, e } = await loaded(STARTS['v2+bak+v1']);
  e.st.fault = { op: 'move', nth: 2, mode: 'throw-before' };
  const r = await engine.purgeTrip(X, async () => HISTORY());
  assert.deepEqual([r.status, r.reason], ['stopped', 'main_unverified']);
  assert.equal(e.files.has(L.v2.main), false);
  for (const p of [L.v2.tmp, L.v2.bak, L.v1.main, `${ATT}x-a.pdf`]) assert.equal(e.files.has(p), true, p);
  assert.deepEqual(await engine.purgeTrip(X, async () => HISTORY()), { status: 'done' });
});

test('removeProPlusCopiesAfterPurge：本体が無い・壊れている・違う・読めない時は 1 つも消さない（控えからは確かめない）', async () => {
  const cases = { '無い': undefined, '壊れている': '{x', '違う': J(FULL), '新しい版': J({ ...PURGED, version: 9 }) };
  for (const [name, main] of Object.entries(cases)) {
    const files = { [L.v2.tmp]: J(PURGED), [L.v2.bak]: J(PURGED), [L.v1.main]: V1TEXT, ...(main === undefined ? {} : { [L.v2.main]: main }) };
    const e = mkEnv(files);
    const r = await C.removeProPlusCopiesAfterPurge(e.io, L, PURGED);
    assert.equal(r.status, 'main_unverified', name);
    assert.equal(e.st.muts.length, 0, name);
  }
  // 直列化して読み直せない状態が期待値でも、壊れた本体を「同じ」にしない
  const broken = mkEnv({ [L.v2.main]: '{x', [L.v2.bak]: J(PURGED) });
  assert.equal((await C.removeProPlusCopiesAfterPurge(broken.io, L, { version: 2 })).status, 'main_unverified');
  assert.equal(broken.st.muts.length, 0);
});

test('控えを 1 つ消せなくても残りは消し、left: copies。もう一度で済む。添付は先に消える', async () => {
  const { engine, e } = await loaded(STARTS['v2+bak+v1']);
  e.st.sticky = [{ op: 'remove', path: L.v2.bak }];
  const r = await engine.purgeTrip(X, async () => HISTORY());
  assert.deepEqual([r.status, r.left], ['left', ['copies']]);
  assert.match(String(r.error), /EIO/);
  assert.deepEqual(SIX.filter((p) => e.files.has(p)), [L.v2.main, L.v2.bak]);
  assert.equal(e.files.has(`${ATT}x-a.pdf`), false);
  e.st.sticky = [];
  assert.deepEqual(await engine.purgeTrip(X, async () => HISTORY()), { status: 'done' });
});

test('添付のファイルを消せない時は left: attachments（2 回目は探せないので、掃除が消す）', async () => {
  const { engine, e, orig } = await (async () => { const h = await loaded(STARTS['v2']); return { ...h, orig: h.engine.getState().data }; })();
  e.st.sticky = [{ op: 'remove', path: `${ATT}x-a.pdf` }];
  const r = await engine.purgeTrip(X, async () => HISTORY());
  assert.deepEqual([r.status, r.left], ['left', ['attachments']]);
  e.st.sticky = [];
  const other = await loaded(STARTS['v2']);
  other.e.st.sticky = [{ op: 'exists', path: `${ATT}x-a.pdf` }];
  const unsure = await other.engine.purgeTrip(X, async () => HISTORY());
  assert.deepEqual(unsure.left, ['attachments']);
  assert.match(String(unsure.error), /EIO/);
  e.st.sticky = [];
  await assertGoneAfterBoot(e, orig, 'attachments');
});

test('保存できない・保存の結果が分からない：stopped。前の本体のまま、または以後の書き込みを止める', async () => {
  let h = await loaded(STARTS['v2']);
  h.e.st.sticky = [{ op: 'write', path: L.v2.tmp }];
  let r = await h.engine.purgeTrip(X, async () => HISTORY());
  assert.deepEqual([r.status, r.reason], ['stopped', 'save_failed']);
  assert.deepEqual(JSON.parse(h.e.files.get(L.v2.main).text), FULL);
  assert.deepEqual(xRows(h.engine.getState().data), xRows(FULL));
  h = await loaded(STARTS['v2']);
  h.e.st.sticky = [{ op: 'write', path: L.v2.tmp }];
  const realWrite = h.e.io.writeText;
  h.e.io.writeText = async (...a) => { h.e.st.sticky.push({ op: 'readText', path: L.v2.main }); return realWrite(...a); };
  r = await h.engine.purgeTrip(X, async () => HISTORY());
  assert.deepEqual([r.status, r.reason], ['stopped', 'save_unknown']);
  assert.equal(h.engine.getState().saveUnknown, true);
  const again = await h.engine.purgeTrip(X, async () => HISTORY());
  assert.deepEqual([again.status, again.reason], ['stopped', 'not_ready']);
});

// ─── 始める前の条件 ──────────────────────────────────────────────────────────────────

test('権利は条件にしない（hidden・upsell・read_only・full のどれでも消す。INV-24 の例外）', async () => {
  for (const access of ['hidden', 'upsell', 'read_only', 'full']) {
    const { engine, e } = await loaded(STARTS['v2'], { access });
    assert.deepEqual(await engine.purgeTrip(X, async () => HISTORY()), { status: 'done' }, access);
    assert.deepEqual(xRows(JSON.parse(e.files.get(L.v2.main).text)), [], access);
  }
});

const neverRead = async () => { throw new Error('呼ばれないはず'); };
async function assertStopped(h, reason, tag, read = neverRead) {
  const before = h.e.snap();
  h.e.resetCount();
  const r = await h.engine.purgeTrip(X, read);
  assert.deepEqual([r.status, r.reason], ['stopped', reason], tag);
  assert.equal(h.e.st.muts.length, 0, tag);
  assert.deepEqual(h.e.snap(), before, tag);
  assert.deepEqual(h.cancelled, [], tag);
}

test('読み込み前・blocked・削除の途中は止める。何も書かない・消さない・残る記録も読まない', async () => {
  let e = mkEnv({ [L.v2.main]: J(FULL) });
  await assertStopped({ e, ...mkEngine(e) }, 'not_ready', 'idle');
  for (const [tag, files, sticky, reason] of [
    ['invalid', { [L.v2.main]: '{x' }, [], 'not_ready'],
    ['newer', { [L.v2.main]: J({ ...FULL, version: 9 }) }, [], 'newer_version'],
    ['read_error', { [L.v2.main]: J(FULL) }, [{ op: 'readText' }], 'not_ready'],
  ]) {
    e = mkEnv(files);
    const h = { e, ...mkEngine(e) };
    e.st.sticky = sticky;
    await h.engine.load();
    e.st.sticky = [];
    await assertStopped(h, reason, tag);
  }
  e = mkEnv({ [L.v2.main]: J(FULL) });
  const h = { e, ...mkEngine(e) };
  await h.engine.load();
  e.st.faults = [{ op: 'kv.set', mode: 'throw-after' }];
  e.st.sticky = [{ op: 'kv.remove' }];
  await h.engine.deleteAll({ confirmed: true });
  e.st.faults = [];
  e.st.sticky = [];
  assert.equal(h.engine.getState().deleteIncomplete, true);
  await assertStopped(h, 'not_ready', 'deleteIncomplete');
});

test('旅行の id が正の整数でなければ止める（tripId が null の行を消さない）', async () => {
  const h = await loaded(STARTS['v2']);
  for (const id of [null, undefined, 0, -1, 1.5, NaN, '1']) {
    const r = await h.engine.purgeTrip(id, neverRead);
    assert.deepEqual([r.status, r.reason], ['stopped', 'invalid_trip'], String(id));
  }
  assert.equal(h.e.st.log.length, 0);
});

test('新しい版のファイルが 6 つのどれかに在れば始めない・読めなければ止める（I-9）', async () => {
  for (const path of SIX.slice(1)) {
    const h = await loaded(STARTS['v2']);
    h.e.put(path, J({ version: 9, places: [], links: [], events: [] }));
    await assertStopped(h, 'newer_version', path);
  }
  const h = await loaded(STARTS['v2+bak+v1']);
  h.e.st.sticky = [{ op: 'readText', path: L.v2.bak }];
  await assertStopped(h, 'files_unreadable', 'unreadable');
});

test('empty は何も書かずに済み。残る記録も読まない', async () => {
  const e = mkEnv({});
  const h = mkEngine(e);
  await h.engine.load();
  e.resetCount();
  assert.deepEqual(await h.engine.purgeTrip(X, neverRead), { status: 'done' });
  assert.equal(e.st.muts.length, 0);
});

test('残る記録の口は旅行の id を受け取り、`ok` だけを受ける。行が 1 件でも正しくなければ止める。0 件の `ok` は「記録が 0 件」', async () => {
  const bad = {
    '同期の例外': () => { throw new Error('db'); },
    '非同期の例外': async () => { throw new Error('db'); },
    'undefined': async () => undefined,
    'Map（前の形）': async () => new Map([[10, 2]]),
    'unknown': async () => ({ kind: 'unknown', error: new Error('db') }),
    'invalid': async () => ({ kind: 'invalid' }),
    'ok でないのに records': async () => ({ ...HISTORY(), kind: 'unknown' }),
    'records が無い': async () => ({ kind: 'ok' }),
    '行が null': async () => ({ kind: 'ok', records: [null] }),
    'X の旅行の記録': async () => records([10, 2], [1, X]),
    'id が文字': async () => records(['10', 2]),
    'id が 0': async () => records([0, 2]),
    'id が小数': async () => records([1.5, 2]),
    'trip_id が文字': async () => records([10, '2']),
    'trip_id が undefined': async () => ({ kind: 'ok', records: [{ id: 10 }] }),
    'trip_id が NaN': async () => records([10, NaN]),
    'trip_id が 0': async () => records([10, 0]),
  };
  for (const [tag, read] of Object.entries(bad)) await assertStopped(await loaded(STARTS['v2']), 'history_unreadable', tag, read);
  const h = await loaded(STARTS['v2']);
  const got = [];
  assert.deepEqual(await h.engine.purgeTrip(X, async (...a) => { got.push(a); return records(); }), { status: 'done' });
  assert.deepEqual(got, [[X]]);
  assert.deepEqual(JSON.parse(h.e.files.get(L.v2.main).text).links, []);
});

test('残る記録が返らない：時間切れで history_unreadable。何も書かず、列は進む', async () => {
  const h = await loaded(STARTS['v2']);
  const purge = h.engine.purgeTrip(X, () => new Promise(() => {}));
  const next = h.engine.apply(addNote('o-next'));
  const r = await within(purge, 'history');
  assert.deepEqual([r.status, r.reason], ['stopped', 'history_unreadable']);
  assert.ok(r.error instanceof E.ProPlusHookTimeoutError);
  assert.equal((await within(next, 'apply')).ok, true);
});

test('残る記録は job の順番が来てから読む（前の job が止まっている間は呼ばない）', async () => {
  const h = await loaded(STARTS['v2']);
  let release;
  const gate = new Promise((r) => { release = r; });
  const write = h.e.io.writeText;
  h.e.io.writeText = async (...a) => { await gate; return write(...a); };
  const before = h.engine.apply(addNote('o-held'));
  let called = 0;
  const purge = h.engine.purgeTrip(X, async () => { called++; return HISTORY(); });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(called, 0);
  release();
  assert.deepEqual([(await before).ok, await purge, called], [true, { status: 'done' }, 1]);
});

// ─── メモリとディスクの一致 ──────────────────────────────────────────────────────────

test('起動の読み込みが古い控えを読んでいた：何も書かず stale_memory。load してもう 1 回で済み、新しい行は残る', async () => {
  const newer = { ...FULL, notes: [...FULL.notes, note('o-new', 2)] };
  const e = mkEnv({ [L.v2.main]: J(newer), [L.v2.bak]: J(FULL) });
  const h = { e, ...mkEngine(e) };
  e.st.faults = [{ op: 'exists', nth: 1, mode: 'lie' }];
  await h.engine.load();
  e.st.faults = [];
  assert.equal(h.engine.getState().source, 'v2_bak');
  await assertStopped(h, 'stale_memory', 'stale');
  assert.equal(h.engine.getState().saveUnknown, true);
  assert.equal((await h.engine.apply(addNote('o-z'))).ok, false);
  await h.engine.load();
  assert.equal(h.engine.getState().saveUnknown, false);
  assert.deepEqual(await h.engine.purgeTrip(X, async () => HISTORY()), { status: 'done' });
  assert.deepEqual(JSON.parse(e.files.get(L.v2.main).text).notes.map((n) => n.id), ['o-no', 'o-new']);
});

test('メモリが empty なのにファイルが在る：done と言わず stale_memory。load してもう 1 回で消える', async () => {
  const e = mkEnv({});
  const h = { e, ...mkEngine(e) };
  await h.engine.load();
  e.put(L.v2.main, J(FULL));
  await assertStopped(h, 'stale_memory', 'empty');
  await h.engine.load();
  assert.deepEqual(await h.engine.purgeTrip(X, async () => HISTORY()), { status: 'done' });
  assert.deepEqual(xRows(JSON.parse(e.files.get(L.v2.main).text)), []);
});

test('始めの読み直しで読めない（本体が壊れている）：何も書かず files_unreadable。書き込みは止めない', async () => {
  const h = await loaded(STARTS['v2+bak+v1']);
  h.e.put(L.v2.main, '{x');
  await assertStopped(h, 'files_unreadable', 'broken');
  assert.equal(h.engine.getState().saveUnknown, false);
});

test('保存の移動が黙って効かなかった続き：stale_memory から load で戻る（main_unverified のまま続かない）', async () => {
  const h = await loaded(STARTS['v2']);
  const move = h.e.io.move;
  h.e.io.move = async () => {};
  assert.equal((await h.engine.purgeTrip(X, async () => HISTORY())).reason, 'main_unverified');
  h.e.io.move = move;
  // この時点の次の起動は `.tmp`（新しい）でなく本体（古い）を読む
  assert.equal((await h.engine.purgeTrip(X, async () => HISTORY())).reason, 'stale_memory');
  await h.engine.load();
  assert.deepEqual(await h.engine.purgeTrip(X, async () => HISTORY()), { status: 'done' });
});

test('本体の比べは知らない最上位の欄まで。exists が投げる時は clean にしない', async () => {
  const withFuture = { ...PURGED, futureTop: { a: 1 } };
  let e = mkEnv({ [L.v2.main]: J({ ...PURGED, futureTop: { a: 2 } }), [L.v2.bak]: J(FULL) });
  assert.equal((await C.removeProPlusCopiesAfterPurge(e.io, L, withFuture)).status, 'main_unverified');
  assert.equal(e.st.muts.length, 0);
  for (const path of [L.v1.main, L.v2.bak]) {
    e = mkEnv({ [L.v2.main]: J(PURGED) });
    e.st.sticky = [{ op: 'exists', path }];
    assert.equal((await C.removeProPlusCopiesAfterPurge(e.io, L, PURGED)).status, 'copies_left', path);
  }
});

test('版 1 の控えが消せない間は v2 の .bak に触れない', async () => {
  const h = await loaded(STARTS['v2+bak+v1']);
  h.e.st.sticky = [{ op: 'remove', path: L.v1.bak }];
  assert.deepEqual((await h.engine.purgeTrip(X, async () => HISTORY())).left, ['copies']);
  assert.deepEqual(SIX.filter((p) => h.e.files.has(p)), [L.v2.main, L.v2.bak, L.v1.bak]);
});

// ─── 済んだ旅行宛ての保存を断る ──────────────────────────────────────────────────────

test('済んだ旅行宛ての行を足す・付け替える操作は断る（添付はファイルも置かない）。ほかの旅行と、止めた旅行は通る', async () => {
  const h = await loaded(STARTS['v2']);
  const stopped = await h.engine.purgeTrip(X, async () => ({ kind: 'unknown' }));
  assert.equal(stopped.status, 'stopped');
  assert.equal((await h.engine.apply(addNote('x-again', X))).ok, true);
  assert.deepEqual(await h.engine.purgeTrip(X, async () => HISTORY()), { status: 'done' });
  h.e.resetCount();
  const denied = { ok: false, errors: [tJa('proplus.error.tripGone')] };
  assert.deepEqual(await h.engine.apply(addNote('x-late', X)), denied);
  assert.deepEqual(await h.engine.apply((s, c) => E.proPlusOps.addPlace(s, { name: 'late', lat: null, lng: null, coordSource: null, memo: '', tripId: X }, c)), denied);
  assert.deepEqual(await h.engine.apply((s) => ({ ok: true, state: { ...s, events: s.events.map((r) => ({ ...r, tripId: X })) }, value: null })), denied);
  const att = await h.engine.addAttachmentFile({ kind: 'pdf', tripId: X, owner: { type: 'trip' }, title: 't', sourceUri: `${DOC}photos/1.jpg`, ext: 'pdf' });
  // `issues` が在ると画面は `errors` を捨てる（`runImageAdd`）ので、付けない
  assert.deepEqual([att.ok, att.reason, att.errors, att.issues], [false, 'issues', denied.errors, undefined]);
  assert.equal(h.e.st.muts.length, 0);
  assert.equal((await h.engine.apply(addNote('o-ok'))).ok, true);
  // 別の旅行も済めば覚える
  assert.deepEqual(await h.engine.purgeTrip(3, async () => records([10, 2])), { status: 'done' });
  assert.deepEqual(await h.engine.apply(addNote('o3-late', 3)), denied);
});

/** 旅行 `tripId` 宛ての行を足そうとして、断られる事を確かめる */
const refused = async (engine, tripId = X) => assert.deepEqual(await engine.apply(addNote('x-late', tripId)), { ok: false, errors: [tJa('proplus.error.tripGone')] });

test('Pro+ が空で済んだ旅行も覚える', async () => {
  const h = mkEngine(mkEnv({}));
  await h.engine.load();
  assert.equal(h.engine.getState().loadStatus.status, 'empty');
  assert.deepEqual(await h.engine.purgeTrip(X, async () => HISTORY()), { status: 'done' });
  await refused(h.engine);
});

test('残りが在る（left）で終わった旅行も覚える', async () => {
  const h = await loaded(STARTS['v2+bak+v1']);
  h.e.st.sticky = [{ op: 'remove', path: L.v1.bak }];
  assert.equal((await h.engine.purgeTrip(X, async () => HISTORY())).status, 'left');
  h.e.st.sticky = [];
  await refused(h.engine);
});

test('済んだ旅行宛ての行は、6 表のどれに足しても断る', async () => {
  const rows = { places: place('x-n', X), events: event('x-n', X), notes: note('x-n', X), listItems: item('x-n', X), reminders: reminder('x-n', X), attachments: attach('x-n', X) };
  const h = await loaded(STARTS['v2']);
  assert.deepEqual(await h.engine.purgeTrip(X, async () => HISTORY()), { status: 'done' });
  h.e.resetCount();
  for (const [table, row] of Object.entries(rows)) {
    const r = await h.engine.apply((s) => ({ ok: true, state: { ...s, [table]: [...s[table], row] }, value: null }));
    assert.deepEqual(r, { ok: false, errors: [tJa('proplus.error.tripGone')] }, table);
  }
  assert.equal(h.e.st.muts.length, 0);
});

// ─── 同時 ────────────────────────────────────────────────────────────────────────────

const addNote = (id, tripId = 2) => (s) => ({ ok: true, state: { ...s, notes: [...s.notes, note(id, tripId)] }, value: null });

test('普通の保存との同時：列の順に流れ、どちらの結果も残る。残る記録は job の中で読む', async () => {
  const h = await loaded(STARTS['v2']);
  let seen = null;
  const before = h.engine.apply(addNote('o-before'));
  const purge = h.engine.purgeTrip(X, async () => { seen = h.engine.getState().data.notes.map((n) => n.id); return HISTORY(); });
  const after = h.engine.apply(addNote('o-after'));
  assert.deepEqual([(await before).ok, await purge, (await after).ok], [true, { status: 'done' }, true]);
  assert.ok(seen.includes('o-before') && !seen.includes('o-after'));
  assert.deepEqual(JSON.parse(h.e.files.get(L.v2.main).text).notes.map((n) => n.id), ['o-no', 'o-before', 'o-after']);
});

test('読み込み中：load の後ろに並んで動く', async () => {
  const e = mkEnv({ [L.v2.main]: J(FULL) });
  const { engine } = mkEngine(e);
  const load = engine.load();
  const early = engine.purgeTrip(X, async () => HISTORY());
  await load;
  // 呼んだ時点は読み込み中でも、順番が来た時の状態で決める
  assert.deepEqual(await early, { status: 'done' });
});

test('二重の呼び出し：両方とも済み。通知の取り消しは 1 回ずつ', async () => {
  const h = await loaded(STARTS['v2+bak+v1']);
  const [a, b] = await Promise.all([h.engine.purgeTrip(X, async () => HISTORY()), h.engine.purgeTrip(X, async () => HISTORY())]);
  assert.deepEqual([a, b], [{ status: 'done' }, { status: 'done' }]);
  assert.deepEqual(h.cancelled.map((c) => c.reminderId), ['x-r1', 'x-r2']);
});

// ─── 通知の取り消しと時間の上限 ──────────────────────────────────────────────────────

async function purgeWithHook(cancelNotifications, kv) {
  const e = mkEnv({ [L.v2.main]: J(FULL) }, kv);
  const { engine } = mkEngine(e, { hooks: cancelNotifications ? { cancelNotifications } : {} });
  await engine.load();
  const result = await within(engine.purgeTrip(X, async () => HISTORY()), 'hook');
  const raw = e.kvStore.get(NKEY);
  return { e, engine, result, map: raw?.startsWith('{') ? Object.keys(JSON.parse(raw)) : null };
}

test('通知：1 件の失敗は次へ進み、成功した分だけ外す。削除は続ける', async () => {
  const calls = [];
  const r = await purgeWithHook(async (c) => { calls.push(c.map((x) => x.reminderId)); if (c[0].reminderId === 'x-r1') throw new Error('os'); });
  assert.deepEqual(calls, [['x-r1'], ['x-r2']]);
  assert.deepEqual([r.result.status, r.result.left, r.map], ['left', ['notifications'], ['x-r1', 'o-r']]);
  assert.match(String(r.result.error), /os/);
  assert.deepEqual(xRows(JSON.parse(r.e.files.get(L.v2.main).text)), []);
});

test('通知：返らない（時間切れ）なら残りは試さない。遅れて投げても何も起きない', async () => {
  const calls = [];
  let late;
  const r = await purgeWithHook((c) => { calls.push(c[0].reminderId); return new Promise((_, reject) => { late = reject; }); });
  late(new Error('late'));
  await new Promise((res) => setTimeout(res, 5));
  assert.deepEqual(calls, ['x-r1']);
  assert.deepEqual([r.result.left, r.map], [['notifications'], ['x-r1', 'x-r2', 'o-r']]);
  assert.ok(r.result.error instanceof E.ProPlusHookTimeoutError);
});

test('通知：対応表を読めない・書けない時も削除は続け、例外は結果に載せる', async () => {
  for (const op of ['kv.get', 'kv.set']) {
    const h = await loaded(STARTS['v2']);
    h.e.st.sticky = [{ op }];
    const r = await h.engine.purgeTrip(X, async () => HISTORY());
    assert.deepEqual([r.status, r.left], ['left', ['notifications']], op);
    assert.match(String(r.error), /EIO/, op);
    assert.deepEqual(xRows(JSON.parse(h.e.files.get(L.v2.main).text)), [], op);
  }
});

test('通知：口が無い時は対応表から外さない。対応表に無い・空・壊れている時は口を呼ばない', async () => {
  const none = await purgeWithHook(null);
  assert.deepEqual([none.result.left, none.map], [['notifications'], ['x-r1', 'x-r2', 'o-r']]);
  for (const kv of [{}, { [NKEY]: J({ 'o-r': SCHEDULED['o-r'] }) }]) {
    const calls = [];
    const r = await purgeWithHook(async (c) => { calls.push(c); }, kv);
    assert.deepEqual([r.result, calls, r.e.kvStore.get(NKEY)], [{ status: 'done' }, [], kv[NKEY]]);
  }
});

test('時間の上限：既定は 10 秒。PX-06 の口が返らない時は、その口の失敗（印が残り、続きで終わる）', async () => {
  assert.equal(E.PROPLUS_HOOK_TIMEOUT_MS, 10_000);
  const hang = () => new Promise(() => {});
  for (const name of ['cancelNotifications', 'replaceProjection', 'clearWatchData']) {
    const e = mkEnv({ [L.v2.main]: J(FULL) });
    const { engine } = mkEngine(e, { hooks: { [name]: hang } });
    await engine.load();
    assert.deepEqual(await within(engine.deleteAll({ confirmed: true }), name), { ok: false, reason: 'failed' }, name);
    assert.equal(e.kvStore.has(C.PROPLUS_KV_KEYS.deletePending), true, name);
  }
});

test('通知：対応表が読めない・項目の形が違う時は left。知らない欄と形の合わない項目は落とさない', async () => {
  for (const raw of ['zzz', '[]', '5', 'null']) {
    const calls = [];
    const r = await purgeWithHook(async (c) => { calls.push(c); }, { [NKEY]: raw });
    assert.deepEqual([r.result.left, calls, r.e.kvStore.get(NKEY)], [['notifications'], [], raw], raw);
  }
  const map = { 'x-r1': { osId: 5 }, 'x-r2': { osId: 'os-x2' }, 'o-r': { osId: 'os-o', extra: 1 }, 'o-odd': 'text' };
  const calls = [];
  const r = await purgeWithHook(async (c) => { calls.push(...c); }, { [NKEY]: J(map) });
  assert.deepEqual([r.result.left, calls], [['notifications'], [{ reminderId: 'x-r2', osId: 'os-x2' }]]);
  assert.deepEqual(JSON.parse(r.e.kvStore.get(NKEY)), { 'x-r1': { osId: 5 }, 'o-r': map['o-r'], 'o-odd': 'text' });
});

test('通知：残るリマインダーと同じ osId は取り消さず、項目だけ外す', async () => {
  const calls = [];
  const r = await purgeWithHook(async (c) => { calls.push(...c); }, { [NKEY]: J({ ...SCHEDULED, 'o-r': { osId: 'os-x1', fireAt: AT } }) });
  assert.deepEqual([r.result, calls.map((c) => c.osId), r.map], [{ status: 'done' }, ['os-x2'], ['o-r']]);
});

test('通知：id が対応表に無ければ呼ばない（`constructor` などの名前でも）', async () => {
  const state = { ...FULL, reminders: [reminder('constructor', X), reminder('o-r', 2)] };
  const h = await loaded({ files: { [L.v2.main]: J(state) } });
  assert.deepEqual(await h.engine.purgeTrip(X, async () => HISTORY()), { status: 'done' });
  assert.deepEqual(h.cancelled, []);
});

test('通知：通し全体の上限（既定 30 秒）を過ぎたら残りは left', async () => {
  assert.equal(E.PROPLUS_CANCEL_TOTAL_TIMEOUT_MS, 30_000);
  const e = mkEnv({ [L.v2.main]: J(FULL) });
  const calls = [];
  const slow = (c) => { calls.push(c[0].reminderId); return new Promise((r) => setTimeout(r, 40)); };
  const { engine } = mkEngine(e, { hooks: { cancelNotifications: slow }, hookTimeoutMs: 1000, cancelTotalTimeoutMs: 20 });
  await engine.load();
  const r = await within(engine.purgeTrip(X, async () => HISTORY()), 'total');
  assert.deepEqual([r.left, calls], [['notifications'], ['x-r1']]);
});

test('口は呼ぶ時に見る：後から付けた口も使い、this を保つ', async () => {
  class Hooks {
    calls = [];
    async cancelNotifications(c) { this.calls.push(...c); }
  }
  for (const hooks of [new Hooks(), {}]) {
    const e = mkEnv({ [L.v2.main]: J(FULL) });
    const { engine } = mkEngine(e, { hooks });
    const later = new Hooks();
    if (!(hooks instanceof Hooks)) hooks.cancelNotifications = (c) => later.cancelNotifications(c);
    await engine.load();
    assert.deepEqual(await engine.purgeTrip(X, async () => HISTORY()), { status: 'done' });
    assert.equal((hooks instanceof Hooks ? hooks : later).calls.length, 2);
  }
});

// ─── 配線と静的な守り ────────────────────────────────────────────────────────────────

test('配線：store の purgeTrip は引数をそのまま engine へ渡す（空の対応表を作らない）', async () => {
  const got = [];
  const actions = makeProPlusActions({ purgeTrip: async (...a) => { got.push(a); return { status: 'done' }; } });
  const read = async () => HISTORY();
  await actions.purgeTrip(7, read);
  assert.deepEqual(got, [[7, read]]);
  assert.match(readSource('src/stores/proplus-store.ts'), /purgeTrip: \(tripId: number, readSurvivingHistory: ReadSurvivingHistory\) => Promise<PurgeTripResult>/);
});

test('静的：engine は DB を import しない', () => {
  const engine = listSources().find((f) => f.path === 'src/lib/proplus/proplus-engine-core.ts');
  assert.equal(/from\s*['"][^'"]*(\/db\/|expo-sqlite)/.test(engine.code), false);
});
