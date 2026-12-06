/**
 * engine の公開の操作 × 状態（`saveUnknown`・`deleteIncomplete`・`blocked` 3種・読み込み中）の表（W-13 再検品の N-1・N-2・N-3）と、
 * 全部が論理削除の `upsell` の削除（設計書 §6-3 の 5）。守ること：データを信用できない状態では、**書く・消す・外へ出す経路が無い**
 * （本体・添付・kv の書き込み 0・`removeProcessedOps` を呼ばない）。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { V2 } from './proplus-v2-fixtures.mjs';
import { makeFaultEnv } from './proplus-fault-io.mjs';

const E = await import('./proplus-engine-core.ts');
const C = await import('./proplus-storage-core.ts');
const B = await import('./proplus-boot-core.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator } = await import('../../i18n/i18n-core.ts');

const tJa = createTranslator(DICTIONARIES, 'ja');
const DOC = 'file:///var/mobile/Containers/Data/Application/0000-AAAA/Documents/';
const L = C.makeNativeLayout(DOC);
const ATT = L.attachmentsDir;
const ISO = '2026-12-01T00:00:00.000Z';
const J = (s) => JSON.stringify(s);
const note = (id, extra = {}) => ({ id, createdAt: ISO, updatedAt: ISO, deletedAt: null, tripId: 1, eventId: null, title: `N-${id}`, body: 'b', pinned: false, sortKey: 1, ...extra });
const li = { id: 'li1', createdAt: ISO, updatedAt: ISO, deletedAt: null, listKind: 'packing', tripId: 1, title: 'Passport', quantity: null, category: 'documents', phase: null, checked: false, checkedAt: null, checkChangedAt: null, placeId: null, memo: '', sortKey: 1, sourceItemId: null };
const reminder = { id: 'r1', createdAt: ISO, updatedAt: ISO, deletedAt: null, tripId: 1, owner: { type: 'trip' }, title: 'R', dueLocal: '2026-12-20T10:00', tz: 'Asia/Tokyo', enabled: true, completedAt: null };
void reminder;
const base = { ...V2.EMPTY_PROPLUS_STATE_V2, notes: [note('n1')], listItems: [li] };
const watchOp = { opId: 'o1', kind: 'check_list_item', targetId: 'li1', at: '2026-12-02T10:00:00Z', deviceId: 'watch-1' };
const MARKER = C.PROPLUS_KV_KEYS.deletePending;
const SCHEDULED = { r1: { osId: 'os1', fireAt: '2026-12-10T00:00:00.000Z' } };

function mkEnv(files = {}) {
  const e = makeFaultEnv();
  e.put(`${DOC}SQLite/travelrate.db`, 'DB');
  e.put(`${DOC}photos/1.jpg`, 'P1');
  for (const [p, t] of Object.entries(files)) e.put(p, t);
  return e;
}
function mkEngine(e, access = 'full') {
  const calls = { removedOps: [], cancel: [], projection: [], watch: 0 };
  const engine = E.createProPlusEngine({
    io: e.io, kv: e.kv, layout: L, attachmentsEnabled: true, now: () => new Date(e.st.nowMs), newId: () => 'id-1', getT: () => tJa,
    hooks: {
      removeProcessedOps: async (ids) => { calls.removedOps.push(ids); },
      cancelNotifications: async (c) => { calls.cancel.push(c); },
      replaceProjection: async (s) => { calls.projection.push(s); },
      clearWatchData: async () => { calls.watch++; },
    },
  });
  engine.setAccess(access);
  return { engine, calls };
}
const addNote = (id) => (s) => ({ ok: true, state: { ...s, notes: [...s.notes, note(id)] }, value: null });

/** 状態を作る。`saveUnknown`：保存の最後の移動が「成功したのに例外」で、確かめの読み取りも失敗（メモリ＝前・ファイル＝新）。`deleteIncomplete`：印が残る */
async function build(kind, access = 'full') {
  const files = { [L.v2.main]: J(base), [`${ATT}a.jpg`]: 'JPG' };
  if (kind === 'blocked:invalid') files[L.v2.main] = '{x';
  if (kind === 'blocked:newer_version') files[L.v2.main] = J({ ...base, version: 9 });
  const e = mkEnv(files);
  if (kind === 'blocked:read_error') e.st.sticky = [{ op: 'readText', path: L.v2.main }];
  const { engine, calls } = mkEngine(e, access);
  if (kind !== 'loading') await engine.load();
  if (kind === 'blocked:read_error') e.st.sticky = [];
  if (kind === 'saveUnknown') {
    e.resetCount();
    e.st.faults = [{ op: 'move', nth: 2, mode: 'throw-after' }, { op: 'exists', nth: 3, mode: 'throw-before' }];
    const r = await engine.apply(addNote('NEW'));
    e.st.faults = [];
    assert.equal(r.ok, false);
    assert.equal(engine.getState().saveUnknown, true);
    assert.equal(engine.getState().data.notes.length, 1); // メモリ＝前
    assert.equal(JSON.parse(e.files.get(L.v2.main).text).notes.length, 2); // ファイル＝新
  }
  if (kind === 'deleteIncomplete') {
    e.st.faults = [{ op: 'kv.set', mode: 'throw-after' }];
    e.st.sticky = [{ op: 'kv.remove' }];
    const r = await engine.deleteAll({ confirmed: true });
    e.st.faults = [];
    e.st.sticky = [];
    assert.deepEqual(r, { ok: false, reason: 'failed' });
    assert.equal(engine.getState().deleteIncomplete, true);
    assert.equal(e.kvStore.has(MARKER), true);
  }
  e.resetCount();
  return { e, engine, calls };
}
const KINDS = ['ok', 'saveUnknown', 'deleteIncomplete', 'blocked:invalid', 'blocked:newer_version', 'blocked:read_error', 'loading'];

// ─── N-1：engine の公開の操作 × 状態 ───────────────────────────────────────────────────

test('N-1：saveUnknown の再現。腕時計の取り込みが前の状態＋操作で本体を書き直し、ファイルの新しいメモを消し、操作のファイルを消していた。今は何も書かない・消さない', async () => {
  const { e, engine, calls } = await build('saveUnknown');
  const before = e.snap();
  const r = await engine.drainWatchOps([watchOp]);
  assert.deepEqual(r, { drained: false });
  assert.equal(e.st.muts.length, 0);
  assert.deepEqual(e.snap(), before);
  assert.equal(JSON.parse(e.files.get(L.v2.main).text).notes.length, 2); // ファイルにあった新しいメモが残る
  assert.deepEqual(calls.removedOps, []); // 操作のファイルを消さない（次の読み込みが成功した後で取り込む）
  // 読み直して成功すれば、メモリ＝ファイルになり、取り込める
  await engine.load();
  assert.equal(engine.getState().saveUnknown, false);
  assert.equal(engine.getState().data.notes.length, 2);
  const r2 = await engine.drainWatchOps([watchOp]);
  assert.equal(r2.drained, true);
  assert.deepEqual(calls.removedOps, [['o1']]);
  assert.equal(JSON.parse(e.files.get(L.v2.main).text).notes.length, 2);
  assert.equal(JSON.parse(e.files.get(L.v2.main).text).listItems[0].checked, true);
});

test('N-1：engine の公開の操作 × 状態の表。ok 以外の全部の状態で、書き込み・削除・外への書き出し（removeProcessedOps）が0。ファイルが変わらない', async () => {
  const OPS = {
    apply: (en) => en.apply(addNote('X')),
    reconcileAllRecords: (en) => en.reconcileAllRecords(new Set()),
    'addAttachmentFile(url)': (en) => en.addAttachmentFile({ kind: 'url', tripId: 1, owner: { type: 'trip' }, title: 'Link', url: 'https://example.com/a' }),
    'addAttachmentFile(file)': (en) => en.addAttachmentFile({ kind: 'image', tripId: 1, owner: { type: 'trip' }, title: 'I', sourceUri: 'file:///picked/x.png', ext: 'png' }),
    deleteAttachmentFile: (en) => en.deleteAttachmentFile('a1'),
    'runCleanup(force)': (en) => en.runCleanup({ force: true }),
    drainWatchOps: (en) => en.drainWatchOps([watchOp]),
    setAccess: (en) => { en.setAccess('read_only'); en.setAccess('full'); },
  };
  let cells = 0;
  for (const kind of KINDS) {
    for (const [name, run] of Object.entries(OPS)) {
      const { e, engine, calls } = await build(kind);
      e.put('file:///picked/x.png', 'PNG');
      const before = e.snap();
      e.resetCount();
      const r = await run(engine);
      const tag = `${kind} × ${name}`;
      cells++;
      if (kind === 'ok') {
        if (['apply', 'addAttachmentFile(url)', 'drainWatchOps'].includes(name)) assert.ok(e.st.muts.length > 0 && (r.ok === true || r.drained === true), tag);
        continue;
      }
      assert.equal(e.st.muts.length, 0, `${tag}: ${e.st.log.map((l) => l.op).join(',')}`);
      assert.deepEqual(e.snap(), before, tag);
      assert.deepEqual(calls.removedOps, [], tag);
      assert.deepEqual([calls.cancel, calls.projection, calls.watch], [[], [], 0], tag);
      if (r && 'ok' in r) assert.equal(r.ok, false, tag);
      if (r && 'drained' in r) assert.equal(r.drained, false, tag);
      if (r && 'ran' in r) assert.equal(r.ran, false, tag);
    }
  }
  assert.equal(cells, KINDS.length * 8);
});

test('N-1：planNotifications・planProjection は、saveUnknown・deleteIncomplete・blocked・読み込み中では「予約をそのまま（keep）」「射影を書かない」（前の状態で同期し直さない）。full でなければデータに依らず取り消し・locked', async () => {
  for (const kind of KINDS) {
    const { e, engine } = await build(kind, 'full');
    e.resetCount();
    const plan = engine.planNotifications(SCHEDULED, new Set()); // 終了した旅行の id（H-X25）は必須。ここは「終了した旅行が無い」
    const proj = engine.planProjection({ trip: null, tz: null, endedTripIds: new Set() });
    assert.equal(e.st.n, 0, kind); // 計画は読み書きしない
    if (kind === 'ok') {
      assert.notDeepEqual(plan, { kind: 'keep' }, kind); // 通常は同期の計画
      assert.equal(proj.write, true, kind);
    } else {
      assert.deepEqual(plan, { kind: 'keep' }, kind);
      assert.deepEqual(proj, { write: false, reason: 'load_not_ok' }, kind);
    }
    for (const access of ['read_only', 'upsell']) {
      engine.setAccess(access);
      assert.equal(engine.planNotifications(SCHEDULED, new Set()).kind, 'cancel_all', `${kind}/${access}`);
      const p = engine.planProjection({ trip: null, tz: null, endedTripIds: new Set() });
      assert.equal(p.write === true && p.snapshot.locked === true, true, `${kind}/${access}`);
    }
  }
});

test('N-1：deleteAll（利用者が確認した操作）は saveUnknown・deleteIncomplete・blocked(invalid・read_error) でも通る。newer_version・読み込み中は通らない（何も書かない）', async () => {
  const expected = { ok: true, saveUnknown: true, deleteIncomplete: true, 'blocked:invalid': true, 'blocked:read_error': true, 'blocked:newer_version': false, loading: false };
  for (const kind of KINDS) {
    const { e, engine } = await build(kind);
    const before = e.snap();
    const r = await engine.deleteAll({ confirmed: true });
    assert.equal(r.ok, expected[kind], kind);
    if (!expected[kind]) {
      assert.equal(e.st.muts.length, 0, kind);
      assert.deepEqual(e.snap(), before, kind);
    } else {
      assert.equal(e.files.has(L.v2.main), false, kind);
      assert.equal(engine.getState().saveUnknown, false, kind);
      assert.equal(engine.getState().deleteIncomplete, false, kind);
    }
  }
});

// ─── N-2：saveUnknown から戻る ──────────────────────────────────────────────────────────

test('N-2：shouldLoadOnScreenOpen は saveUnknown（ready）でも読み直す。フラグ off では読まない（全組）', () => {
  for (const flagEnabled of [true, false]) {
    for (const status of ['idle', 'loading', 'ready', 'blocked']) {
      for (const blockedReason of [null, 'invalid', 'newer_version', 'read_error']) {
        for (const saveUnknown of [false, true, undefined]) {
          const expected = flagEnabled && (status === 'idle' || (status === 'blocked' && blockedReason === 'read_error') || (saveUnknown === true && status === 'ready'));
          assert.equal(B.shouldLoadOnScreenOpen({ flagEnabled, status, blockedReason, saveUnknown }), expected, `${flagEnabled}/${status}/${blockedReason}/${saveUnknown}`);
        }
      }
    }
  }
});

test('N-2：saveUnknown の間の読み直しが失敗し続ける間は書かない（書き込み0・ファイルが変わらない・saveUnknown のまま）。成功したらメモリ＝ファイルになって書ける', async () => {
  const { e, engine } = await build('saveUnknown');
  const before = e.snap();
  e.st.sticky = [{ op: 'readText' }];
  for (let i = 0; i < 3; i++) {
    await engine.load();
    assert.equal(engine.getState().saveUnknown, true);
    assert.equal((await engine.apply(addNote('X'))).ok, false);
  }
  assert.equal(e.st.muts.length, 0);
  assert.deepEqual(e.snap(), before);
  e.st.sticky = [];
  await engine.load();
  assert.equal(engine.getState().saveUnknown, false);
  assert.equal(engine.getState().data.notes.length, 2);
  const w = await engine.apply(addNote('X'));
  assert.equal(w.ok, true);
  assert.equal(JSON.parse(e.files.get(L.v2.main).text).notes.length, 3); // ファイルにあった新しいメモの上に乗る
});

// ─── N-3：確認つきの削除と「続き」の新しい版の調べ方 ────────────────────────────────────

test('N-3：確認つきの削除は、印を書く前に6つのファイルを調べ、新しい版があれば拒否する（何も書かない・消さない）。起動の時の続きと同じ調べ方', async () => {
  const cases = {
    '本体は読める・一時が新しい版': { [L.v2.main]: J(base), [L.v2.tmp]: J({ ...base, version: 9 }) },
    '本体は読める・v1 の控えが新しい版': { [L.v2.main]: J(base), [L.v1.bak]: J({ version: 9, places: [], links: [], events: [] }) },
    '本体が壊れている（invalid）・控えが新しい版': { [L.v2.main]: '{x', [L.v2.bak]: J({ ...base, version: 9 }) },
    '本体は読める・控えが新しい版': { [L.v2.main]: J(base), [L.v2.bak]: J({ ...base, version: 9 }) },
  };
  for (const [name, files] of Object.entries(cases)) {
    for (const withAttachments of [true, false]) {
      const e = mkEnv({ ...files, ...(withAttachments ? { [`${ATT}a.jpg`]: 'JPG' } : {}) });
      const { engine } = mkEngine(e);
      await engine.load();
      e.resetCount();
      const before = e.snap();
      const r = await engine.deleteAll({ confirmed: true });
      assert.deepEqual(r, { ok: false, reason: 'newer_version' }, name);
      assert.equal(e.st.muts.length, 0, name);
      assert.deepEqual(e.snap(), before, name);
      assert.equal(e.kvStore.has(MARKER), false, `${name}: 印を書いていない`);
      assert.equal(tJa(B.deleteFailureMessageKey(r.reason)), tJa('proplus.dataDelete.newerVersion'));
      // 起動の時の続きの判定と同じ結果（出口の無い状態に入らない）
      assert.equal(await C.scanForNewerVersionFile(e.io, L), 'newer', name);
    }
  }
  // 新しい版が無ければ通る。読めないファイルがある時は拒まない（読み取りの失敗では、新しい版と決めつけない。出口を残す）
  const ok = mkEnv({ [L.v2.main]: J(base), [L.v2.bak]: J(base) });
  const { engine } = mkEngine(ok);
  await engine.load();
  assert.deepEqual(await engine.deleteAll({ confirmed: true }), { ok: true });
  const unreadable = mkEnv({ [L.v2.main]: J(base), [L.v2.bak]: J(base) });
  const h = mkEngine(unreadable);
  await h.engine.load();
  unreadable.st.sticky = [{ op: 'readText', path: L.v2.bak }];
  assert.deepEqual(await h.engine.deleteAll({ confirmed: true }), { ok: true });
});

// ─── N-4：生き残った変異 ────────────────────────────────────────────────────────────────

test('N-4（X7）：確かめで「6つとも無い」は、前が空の時だけ「前の状態」。前が空でない時は「分からない」', async () => {
  const prev = { ...V2.EMPTY_PROPLUS_STATE_V2, notes: [note('n1')] };
  const next = { ...prev, notes: [note('n1'), note('n2')] };
  let e = makeFaultEnv(); // 6つとも無い
  assert.equal(await C.settleProPlusSave(e.io, L, prev, next), 'unknown');
  e = makeFaultEnv();
  assert.equal(await C.settleProPlusSave(e.io, L, V2.EMPTY_PROPLUS_STATE_V2, next), 'prev');
  // エンジン：前が空でない時に、保存が投げてファイルが全部消えた（異常）→ 失敗＋saveUnknown（「前の状態」と決めつけて続けて書かない）
  const files = { [L.v2.main]: J(prev) };
  const env = mkEnv(files);
  const { engine } = mkEngine(env);
  await engine.load();
  env.st.faults = [{ op: 'write', mode: 'throw-before' }];
  const origExists = env.io.exists;
  env.io.exists = async (p) => (env.st.faults.length === 0 && p.includes('proplus-v') ? false : origExists(p)); // 書き込みの失敗の後（読み取りだけが続く）は、何も見えない
  const origWrite = env.io.writeText;
  env.io.writeText = async (p, t) => { try { await origWrite(p, t); } finally { env.st.faults = []; env.files.clear(); } };
  const r = await engine.apply(addNote('X'));
  assert.equal(r.ok, false);
  assert.equal(engine.getState().saveUnknown, true);
});

test('N-4（X19）：印の書き込みの前の読み取りが例外なら「前の印があるかもしれない」。書き直しに失敗しても、前の印を消さない（unsettled）', async () => {
  const e = mkEnv();
  e.kvStore.set(MARKER, J({ startedAt: ISO })); // 前の（止まった）削除の印
  e.st.faults = [{ op: 'kv.get', nth: 1, mode: 'throw-before' }, { op: 'kv.set', mode: 'throw-before' }];
  const r = await C.writeDeleteMarker({ kv: e.kv, now: () => new Date(e.st.nowMs) });
  assert.equal(r, 'unsettled');
  assert.equal(e.kvStore.has(MARKER), true); // 前の印が続きを流せる
  assert.equal(e.st.muts.filter((m) => m.op === 'kv.remove').length, 0);
  // 前の印が無く、読み取りだけが例外 → 書き直しに失敗して無いと確かめられた時は書けなかった
  const e2 = mkEnv();
  e2.st.faults = [{ op: 'kv.get', nth: 1, mode: 'throw-before' }, { op: 'kv.set', mode: 'throw-before' }];
  assert.equal(await C.writeDeleteMarker({ kv: e2.kv, now: () => new Date(e2.st.nowMs) }), 'unsettled'); // 読めなかったので「あるかもしれない」＝消さない
});

// ─── 全部が論理削除で Pro+ でない人（upsell） ───────────────────────────────────────────────

test('upsell：Pro+ のファイルか添付が残っていれば全データの削除が通る（確認は必須）。無ければ通らない。hidden は残っていても通らない。削除の後は行が消える', async () => {
  const allDeleted = { ...V2.EMPTY_PROPLUS_STATE_V2, notes: [note('n1', { deletedAt: ISO })] };
  // 残っている：本体
  let e = mkEnv({ [L.v2.main]: J(allDeleted), [`${ATT}a.jpg`]: 'JPG' });
  let { engine } = mkEngine(e, 'upsell');
  await engine.load();
  assert.equal(engine.getState().filesPresent, true);
  const rowOf = (en) => B.proPlusDataDeleteRow({ access: 'upsell', loadStatus: en.getState().loadStatus, hasLiveData: false, filesPresent: en.getState().filesPresent, deleteIncomplete: en.getState().deleteIncomplete });
  assert.equal(rowOf(engine).visible, true);
  e.resetCount();
  assert.deepEqual(await engine.deleteAll({}), { ok: false, reason: 'not_confirmed' });
  assert.equal(e.st.muts.length, 0);
  assert.deepEqual(await engine.deleteAll({ confirmed: true }), { ok: true });
  assert.equal(e.files.has(L.v2.main), false);
  assert.equal(e.files.has(`${ATT}a.jpg`), false);
  assert.equal(e.files.get(`${DOC}photos/1.jpg`).text, 'P1');
  assert.equal(engine.getState().filesPresent, false);
  assert.equal(rowOf(engine).visible, false); // 削除の後は行が消える
  // 添付だけが残っている（本体は無い）
  e = mkEnv({ [`${ATT}orphan.jpg`]: 'X' });
  ({ engine } = mkEngine(e, 'upsell'));
  await engine.load();
  assert.equal(engine.getState().loadStatus.status, 'empty');
  assert.equal(rowOf(engine).visible, true);
  assert.deepEqual(await engine.deleteAll({ confirmed: true }), { ok: true });
  assert.equal(e.files.has(`${ATT}orphan.jpg`), false);
  // 何も残っていない：通らない（何も書かない）
  e = mkEnv();
  ({ engine } = mkEngine(e, 'upsell'));
  await engine.load();
  e.resetCount();
  assert.deepEqual(await engine.deleteAll({ confirmed: true }), { ok: false, reason: 'not_allowed' });
  assert.equal(e.st.muts.length, 0);
  assert.equal(rowOf(engine).visible, false);
  // 新しい版が残っている upsell は通らない（読み込みが newer_version）
  e = mkEnv({ [L.v2.main]: J({ ...base, version: 9 }) });
  ({ engine } = mkEngine(e, 'upsell'));
  await engine.load();
  const before = e.snap();
  assert.deepEqual(await engine.deleteAll({ confirmed: true }), { ok: false, reason: 'newer_version' });
  assert.deepEqual(e.snap(), before);
  // hidden（公開フラグ off）：ファイルが残っていても通らない・行も出ない
  e = mkEnv({ [L.v2.main]: J(allDeleted) });
  ({ engine } = mkEngine(e, 'hidden'));
  await engine.load();
  const before2 = e.snap();
  e.resetCount();
  assert.deepEqual(await engine.deleteAll({ confirmed: true }), { ok: false, reason: 'not_allowed' });
  assert.equal(e.st.muts.length, 0);
  assert.deepEqual(e.snap(), before2);
  assert.equal(B.proPlusDataDeleteRow({ access: 'hidden', loadStatus: { status: 'ok' }, hasLiveData: false, filesPresent: true, deleteIncomplete: false }).visible, false);
});

test('upsell・hidden：フラグ off の端末（読み込みをしない）では、ファイルを読まない・作らない・フォルダーを作らない。削除の判定だけでは何も呼ばない', async () => {
  const e = mkEnv({ [L.v2.main]: J(base) });
  const { engine } = mkEngine(e, 'hidden');
  e.resetCount();
  engine.setAccess('upsell');
  engine.setAccess('hidden');
  B.proPlusDataDeleteRow({ access: 'hidden', loadStatus: engine.getState().loadStatus, hasLiveData: false, filesPresent: false, deleteIncomplete: false });
  assert.equal(e.st.n, 0);
  assert.equal(B.shouldLoadProPlusOnBoot({ flagEnabled: false }), false);
  assert.equal(B.canDeleteProPlusDataNow('hidden', { status: 'ok' }, true), false);
  for (const access of ['hidden', 'upsell', 'read_only', 'full']) {
    for (const ls of [{ status: 'loading' }, { status: 'ok' }, { status: 'empty' }, { status: 'blocked', reason: 'invalid' }, { status: 'blocked', reason: 'read_error' }, { status: 'blocked', reason: 'newer_version' }]) {
      for (const residual of [false, true]) {
        const expected = (access === 'full' || access === 'read_only' ? ls.status !== 'loading' && !(ls.status === 'blocked' && ls.reason === 'newer_version') : access === 'upsell' && residual && ls.status !== 'loading' && !(ls.status === 'blocked' && ls.reason === 'newer_version'));
        assert.equal(B.canDeleteProPlusDataNow(access, ls, residual), expected, `${access}/${JSON.stringify(ls)}/${residual}`);
      }
    }
  }
});
