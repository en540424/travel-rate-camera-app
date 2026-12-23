/**
 * Pro+ のデータの操作の列（W-13・設計書 §5-3・§6-3・INV-14・INV-17・INV-23・INV-24・§7-6 の J-6）。偽のファイル・kv（`proplus-fake-io.mjs`）の上で、
 * 入口の権限の検査の全組・`blocked` の時に書き込み・削除が1回も呼ばれないこと・添付の順・掃除・PX-06・Watch の取り込みの条件を数えて確かめる。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

import { Attachments, clock as fixtureClock, seeded, V2 } from './proplus-v2-fixtures.mjs';

const E = await import('./proplus-engine-core.ts');
const C = await import('./proplus-storage-core.ts');
const Perm = await import('./proplus-permissions-core.ts');
const Boot = await import('./proplus-boot-core.ts');
const { createFakeEnv } = await import('./proplus-fake-io.mjs');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator } = await import('../../i18n/i18n-core.ts');

const tJa = createTranslator(DICTIONARIES, 'ja');
const L = C.makeNativeLayout('file:///doc/');
const V2P = { main: L.v2.main, tmp: L.v2.tmp, bak: L.v2.bak };
const ATT = L.attachmentsDir;
const NOW = Date.parse('2026-12-03T00:00:00.000Z');
const HOUR = 3_600_000;

const base = seeded().s;
const stateA = { ...V2.EMPTY_PROPLUS_STATE_V2, places: base.places, links: [{ historyId: 7, placeId: 'pl1' }], events: base.events };
const place = { name: 'Bakery', lat: 48.85, lng: 2.35, coordSource: 'device_gps', tripId: 1 };

function mkEnv(files = {}) {
  const e = createFakeEnv();
  e.ctl.nowMs = NOW;
  for (const [p, text] of Object.entries(files)) e.put(p, text);
  return e;
}

function mkEngine(e, opts = {}) {
  let n = 0;
  const hooks = opts.hooks ?? {};
  const calls = { removedOps: [], cancel: [], projection: [], watch: 0 };
  const engine = E.createProPlusEngine({
    io: e.io, kv: e.kv, layout: opts.layout ?? L, attachmentsEnabled: opts.attachmentsEnabled ?? true,
    now: () => new Date(e.ctl.nowMs), newId: () => `${opts.idPrefix ?? 'att'}-${++n}`, getT: () => tJa,
    hooks: {
      removeProcessedOps: async (ids) => { calls.removedOps.push(ids); },
      cancelNotifications: async (c) => { calls.cancel.push(c); },
      replaceProjection: async (s) => { calls.projection.push(s); },
      clearWatchData: async () => { calls.watch++; },
      ...hooks,
    },
  });
  return { engine, calls };
}

/** 読み込みの状態の6つ。`setup(e)` で偽のファイルを作り、`load` するか */
const LOAD_KINDS = {
  ok: { setup: (e) => e.put(V2P.main, JSON.stringify(stateA)), load: true, expect: 'ok' },
  empty: { setup: () => {}, load: true, expect: 'empty' },
  'blocked:invalid': { setup: (e) => e.put(V2P.main, '{broken'), load: true, expect: 'blocked' },
  'blocked:newer_version': { setup: (e) => e.put(V2P.main, JSON.stringify({ ...stateA, version: 9 })), load: true, expect: 'blocked' },
  'blocked:read_error': { setup: (e) => { e.put(V2P.main, JSON.stringify(stateA)); e.ctl.failRead.add(V2P.main); }, load: true, expect: 'blocked' },
  loading: { setup: (e) => e.put(V2P.main, JSON.stringify(stateA)), load: false, expect: 'loading' },
};
const ACCESS = ['hidden', 'upsell', 'read_only', 'full'];

async function prepared(kind, access) {
  const e = mkEnv();
  LOAD_KINDS[kind].setup(e);
  const h = mkEngine(e);
  if (LOAD_KINDS[kind].load) await h.engine.load();
  h.engine.setAccess(access);
  assert.equal(h.engine.getState().loadStatus.status, LOAD_KINDS[kind].expect, kind);
  e.resetCount();
  return { e, ...h };
}

// ─── 読み込み ────────────────────────────────────────────────────────────────────────

test('読み込み：status は今までの idle・loading・ready・blocked。loadStatus は loading・ok・empty・blocked（理由つき）', async () => {
  const e = mkEnv({ [V2P.main]: JSON.stringify(stateA) });
  const { engine } = mkEngine(e);
  assert.deepEqual([engine.getState().status, engine.getState().loadStatus.status, engine.getState().access], ['idle', 'loading', 'hidden']);
  const seen = [];
  engine.subscribe(() => seen.push(engine.getState().status));
  await engine.load();
  assert.deepEqual(seen[0], 'loading');
  assert.deepEqual([engine.getState().status, engine.getState().loadStatus.status, engine.getState().blockedReason], ['ready', 'ok', null]);
  const eb = mkEnv({ [V2P.main]: '{x' });
  const hb = mkEngine(eb);
  await hb.engine.load();
  assert.deepEqual([hb.engine.getState().status, hb.engine.getState().loadStatus, hb.engine.getState().blockedReason], ['blocked', { status: 'blocked', reason: 'invalid' }, 'invalid']);
  // 空の状態を返して「データなし」と読ませない：blocked の data は空だが loadStatus が blocked
  assert.equal(hb.engine.getState().data.places.length, 0);
});

test('読み込みは1回だけ（2回目以降は何もしない）。投げない', async () => {
  const e = mkEnv({ [V2P.main]: JSON.stringify(stateA) });
  const { engine } = mkEngine(e);
  await Promise.all([engine.load(), engine.load(), engine.load()]);
  await engine.load();
  assert.equal(engine.getState().status, 'ready');
  const e2 = mkEnv();
  e2.io.exists = async () => { throw new Error('boom'); };
  const h2 = mkEngine(e2);
  await h2.engine.load();
  assert.equal(h2.engine.getState().loadStatus.status, 'blocked');
});

test('版 1 の実データがある端末：読み込むと v2 に移行され、版 1 の3配列（場所・紐付け・予定）が1件も欠けずに見える。v1 のファイルは変わらない', async () => {
  const v1 = { version: 1, places: base.places, links: [{ historyId: 7, placeId: 'pl1' }], events: base.events };
  const text = JSON.stringify(v1);
  const e = mkEnv({ [L.v1.main]: text, [L.v1.bak]: text });
  const { engine } = mkEngine(e);
  await engine.load();
  const s = engine.getState();
  assert.equal(s.loadStatus.status, 'ok');
  assert.equal(s.source, 'v1');
  assert.deepEqual(s.data.places, base.places);
  assert.deepEqual(s.data.links, v1.links);
  assert.deepEqual(s.data.events, base.events);
  assert.equal(e.files.get(L.v1.main).text, text);
  assert.equal(e.files.get(L.v1.bak).text, text);
  assert.equal(V2.parseProPlusStateV2(JSON.parse(e.files.get(V2P.main).text)).ok, true);
});

// ─── 入口の権限の検査（§6-3・INV-24） ────────────────────────────────────────────────────

test('INV-24：apply が通るのは「アクセスが full × 読み込みが ok・empty」の組だけ。それ以外は op を1回も呼ばず、ファイルも kv も変えず、理由を返す（4 × 6 の全組）', async () => {
  let cells = 0;
  for (const access of ACCESS) {
    for (const kind of Object.keys(LOAD_KINDS)) {
      const { e, engine } = await prepared(kind, access);
      const before = e.snapshot();
      let opCalls = 0;
      const r = await engine.apply((s, c) => { opCalls++; return E.proPlusOps.addPlace(s, place, c); });
      const allowed = access === 'full' && (kind === 'ok' || kind === 'empty');
      cells++;
      const label = `${access} × ${kind}`;
      if (allowed) {
        assert.equal(r.ok, true, label);
        assert.equal(opCalls, 1, label);
        assert.equal(engine.getState().data.places.length, kind === 'ok' ? 2 : 1, label);
        assert.ok(e.ctl.mut > 0, label);
      } else {
        assert.equal(r.ok, false, label);
        assert.equal(opCalls, 0, label);
        assert.equal(e.ctl.mut, 0, label);
        assert.deepEqual(e.snapshot(), before, label);
        // 理由：読み込めていない（blocked・読み込み中）は notLoaded、権利が足りないのは readOnly
        const notLoaded = kind.startsWith('blocked') || kind === 'loading';
        assert.deepEqual(r.errors, [tJa(notLoaded ? 'proplus.error.notLoaded' : 'proplus.error.readOnly')], label);
      }
      assert.equal(Perm.canApplyProPlusOp(access, engine.getState().loadStatus), allowed, label);
    }
  }
  assert.equal(cells, 24);
});

test('INV-24：reconcileAllRecords・添付の追加と削除・Watch の取り込みも同じ入口。通らない組では何も書かない（4 × 6）', async () => {
  const rows = [{ name: 'u', file: false }];
  void rows;
  for (const access of ACCESS) {
    for (const kind of Object.keys(LOAD_KINDS)) {
      const { e, engine, calls } = await prepared(kind, access);
      const before = e.snapshot();
      const allowed = access === 'full' && (kind === 'ok' || kind === 'empty');
      const drain = await engine.drainWatchOps([{ opId: 'o1', kind: 'check_list_item', targetId: 'x', at: '2026-12-03T00:00:00Z', deviceId: 'watch-1' }]); // 添付の追加（empty を ok に進める）より先に
      const recon = await engine.reconcileAllRecords(new Set());
      assert.equal(recon, undefined);
      const add = await engine.addAttachmentFile({ kind: 'url', tripId: 1, owner: { type: 'trip' }, title: 'Link', url: 'https://example.com/a' });
      const del = await engine.deleteAttachmentFile('nope');
      const label = `${access} × ${kind}`;
      assert.equal(add.ok, allowed, label);
      if (!allowed) {
        assert.equal(del.ok, false, label);
        assert.equal(del.reason, 'gate', label);
        assert.deepEqual(e.snapshot(), before, label);
        assert.equal(e.ctl.mut, 0, label);
      }
      // Watch の取り込みは full × ok だけ（empty も通さない）
      assert.equal(drain.drained, access === 'full' && kind === 'ok', label);
      if (!(access === 'full' && kind === 'ok')) assert.deepEqual(calls.removedOps, [], label);
    }
  }
});

test('INV-23：blocked の各理由・読み込み中では、あらゆる経路で書き込み・削除が1回も呼ばれない（偽の層で数える）。ファイルと kv は1バイトも変わらない', async () => {
  const kinds = ['blocked:invalid', 'blocked:newer_version', 'blocked:read_error', 'loading'];
  for (const kind of kinds) {
    for (const access of ACCESS) {
      const { e, engine, calls } = await prepared(kind, access);
      const before = e.snapshot();
      e.put(`${ATT}old.png`, 'x', NOW - 48 * HOUR);
      e.put(`${ATT}old.png.part`, 'x', NOW - 48 * HOUR);
      const withAtt = e.snapshot();
      e.resetCount();
      const label = `${kind} ${access}`;
      await engine.apply((s, c) => E.proPlusOps.addPlace(s, place, c));
      await engine.apply((s, c) => E.proPlusOps.deletePlace(s, 'pl1', c));
      await engine.apply((s, c) => E.proPlusOps.deleteEvent(s, 'ev1', c));
      await engine.reconcileAllRecords(new Set());
      await engine.addAttachmentFile({ kind: 'url', tripId: 1, owner: { type: 'trip' }, title: 'L', url: 'https://example.com/' });
      await engine.addAttachmentFile({ kind: 'image', tripId: 1, owner: { type: 'trip' }, title: 'I', sourceUri: 'file:///tmp/x.png', ext: 'png' });
      await engine.deleteAttachmentFile('a1');
      await engine.runCleanup({ force: true });
      await engine.drainWatchOps([{ opId: 'o', kind: 'complete_reminder', targetId: 'r', at: '2026-12-03T00:00:00Z', deviceId: 'watch-1' }]);
      if (kind === 'blocked:newer_version') {
        const d = await engine.deleteAll({ confirmed: true });
        assert.deepEqual(d, { ok: false, reason: 'newer_version' }, label);
      }
      if (kind === 'loading') {
        const d = await engine.deleteAll({ confirmed: true });
        assert.equal(d.ok, false, label);
      }
      assert.equal(e.ctl.mut, 0, `${label}: ${e.ctl.log.join(' | ')}`);
      assert.deepEqual(e.snapshot(), withAtt, label);
      assert.notDeepEqual(before, withAtt);
      assert.deepEqual(calls.removedOps, []);
      assert.deepEqual([calls.cancel, calls.projection, calls.watch], [[], [], 0]);
    }
  }
});

test('INV-23：empty の時も、掃除・Watch の取り込み・通知の予約の差分は動かさない（apply と PX-06 だけが書ける）。load 自体は何も書かない', async () => {
  const e = mkEnv();
  e.put(`${ATT}old.png`, 'x', NOW - 48 * HOUR);
  const { engine, calls } = mkEngine(e);
  await engine.load();
  assert.equal(e.ctl.mut, 0); // empty の読み込みは何も書かない
  engine.setAccess('full');
  const c = await engine.runCleanup({ force: true });
  assert.deepEqual(c, { ran: false, removed: [] });
  const d = await engine.drainWatchOps([]);
  assert.equal(d.drained, false);
  assert.equal(e.files.has(`${ATT}old.png`), true);
  assert.equal(e.ctl.mut, 0);
  assert.deepEqual(calls.removedOps, []);
  // 通知：empty の時は keep（予約をそのままにする）
  assert.deepEqual(engine.planNotifications({ r1: { osId: 'o1', fireAt: '2026-12-10T00:00:00.000Z' } }, new Set()), { kind: 'keep' }); // 終了した旅行の id（H-X25）は必須。ここは「終了した旅行が無い」
});

test('通知・射影の計画：アクセスが full でなければ全部取り消す・locked の射影（読み込みに依らない）／blocked・読み込み中は keep・射影を書かない', async () => {
  const sched = { r1: { osId: 'o1', fireAt: '2026-12-10T00:00:00.000Z' } };
  for (const kind of ['blocked:invalid', 'blocked:read_error', 'loading', 'ok', 'empty']) {
    const { engine } = await prepared(kind, 'read_only');
    const p = engine.planNotifications(sched, new Set());
    assert.equal(p.kind, 'cancel_all', kind);
    assert.deepEqual(p.cancel, [{ reminderId: 'r1', osId: 'o1' }], kind);
    const w = engine.planProjection({ trip: null, tz: null, endedTripIds: new Set() });
    assert.equal(w.write, true, kind);
    assert.equal(w.snapshot.locked, true, kind);
    assert.deepEqual(w.snapshot.events, [], kind);
  }
  for (const kind of ['blocked:invalid', 'blocked:newer_version', 'blocked:read_error', 'loading']) {
    const { engine } = await prepared(kind, 'full');
    assert.deepEqual(engine.planNotifications(sched, new Set()), { kind: 'keep' }, kind);
    assert.deepEqual(engine.planProjection({ trip: null, tz: null, endedTripIds: new Set() }), { write: false, reason: 'load_not_ok' }, kind);
  }
  const { engine: ok } = await prepared('ok', 'full');
  assert.equal(ok.planNotifications(sched, new Set()).kind, 'sync');
  const w = ok.planProjection({ trip: { id: 1, name: 'Paris' }, tz: 'Europe/Paris', endedTripIds: new Set() });
  assert.equal(w.write, true);
  assert.equal(w.snapshot.locked, false);
  const { engine: empty } = await prepared('empty', 'full');
  const we = empty.planProjection({ trip: null, tz: null, endedTripIds: new Set() });
  assert.equal(we.write, true);
  assert.equal(we.snapshot.locked, false);
  assert.deepEqual([we.snapshot.events, we.snapshot.packing.items], [[], []]);
});

// ─── 保存 ────────────────────────────────────────────────────────────────────────────

test('成功した保存の後に empty が ok に進む。保存に失敗したら状態も loadStatus も元に戻る（empty のまま）', async () => {
  const { e, engine } = await prepared('empty', 'full');
  e.ctl.crashAt = { n: 2, mode: 'throw' }; // 1: mkdir・2: .tmp の書き込み
  const r = await engine.apply((s, c) => E.proPlusOps.addPlace(s, place, c));
  assert.deepEqual([r.ok, r.errors], [false, [tJa('proplus.error.saveFailed')]]);
  assert.equal(engine.getState().data.places.length, 0);
  assert.equal(engine.getState().loadStatus.status, 'empty');
  assert.equal(e.files.has(V2P.main), false);
  const r2 = await engine.apply((s, c) => E.proPlusOps.addPlace(s, place, c));
  assert.equal(r2.ok, true);
  assert.equal(engine.getState().loadStatus.status, 'ok');
  assert.equal(V2.parseProPlusStateV2(JSON.parse(e.files.get(V2P.main).text)).state.places.length, 1);
});

test('保存に失敗したら、画面の状態を直前に戻してエラーを返す（ok の時）', async () => {
  const { e, engine } = await prepared('ok', 'full');
  const before = JSON.stringify(engine.getState().data);
  e.ctl.crashAt = { n: 2, mode: 'throw' };
  const r = await engine.apply((s, c) => E.proPlusOps.addPlace(s, place, c));
  assert.equal(r.ok, false);
  assert.equal(JSON.stringify(engine.getState().data), before);
  assert.equal(e.files.get(V2P.main).text, JSON.stringify(stateA));
});

test('保存の直前の assertSerializableV2：NaN を含む状態は保存せず（.tmp も書かず）、状態を戻して失敗を返す', async () => {
  const { e, engine } = await prepared('ok', 'full');
  const before = e.snapshot();
  const r = await engine.apply((s) => ({ ok: true, state: { ...s, places: [...s.places, { ...s.places[0], id: 'pl2', lat: Number.NaN }] }, value: null }));
  assert.deepEqual([r.ok, r.errors], [false, [tJa('proplus.error.saveFailed')]]);
  assert.equal(e.ctl.log.some((l) => l.startsWith('write')), false);
  assert.deepEqual(e.snapshot(), before);
  assert.equal(engine.getState().data.places.length, 1);
});

test('操作が失敗（検証エラー）した時は保存しない。op の失敗の errors はそのまま返る', async () => {
  const { e, engine } = await prepared('ok', 'full');
  const r = await engine.apply((s, c) => E.proPlusOps.addPlace(s, { ...place, name: '' }, c));
  assert.equal(r.ok, false);
  assert.ok(r.errors.length > 0);
  assert.equal(e.ctl.mut, 0);
});

test('操作と保存は1本の列：連打しても順番に保存され、後の保存が前の保存を追い越さない', async () => {
  const { e, engine } = await prepared('ok', 'full');
  const names = ['A', 'B', 'C', 'D', 'E'];
  const rs = await Promise.all(names.map((n) => engine.apply((s, c) => E.proPlusOps.addPlace(s, { ...place, name: n }, c))));
  assert.ok(rs.every((r) => r.ok));
  const saved = V2.parseProPlusStateV2(JSON.parse(e.files.get(V2P.main).text)).state;
  assert.deepEqual(saved.places.map((p) => p.name), ['Bakery', ...names]);
});

test('PX-06 と保存が並んだ時、削除の後に前の保存の第4段が本体を作り直さない（列で順番に流れる）', async () => {
  const { e, engine } = await prepared('ok', 'full');
  const p1 = engine.apply((s, c) => E.proPlusOps.addPlace(s, { ...place, name: 'before-delete' }, c));
  const pd = engine.deleteAll({ confirmed: true });
  const p2 = engine.apply((s, c) => E.proPlusOps.addPlace(s, { ...place, name: 'after-delete' }, c));
  const [r1, rd, r2] = await Promise.all([p1, pd, p2]);
  assert.deepEqual([r1.ok, rd.ok, r2.ok], [true, true, true]);
  const saved = V2.parseProPlusStateV2(JSON.parse(e.files.get(V2P.main).text)).state;
  assert.deepEqual(saved.places.map((p) => p.name), ['after-delete']); // 消したデータが戻らない
});

// ─── 画面が今までの名前で呼ぶ操作（proPlusOps） ──────────────────────────────────────────

test('proPlusOps：今の画面の使い方（追加→紐付けの連鎖・更新・予定）が版 2 の状態の上で同じ値を返す。保存して読み直すと同じ', async () => {
  const { e, engine } = await prepared('empty', 'full');
  const r = await engine.apply((s, c) => {
    const added = E.proPlusOps.addPlace(s, place, c);
    if (!added.ok) return added;
    const link = E.proPlusOps.setRecordPlace(added.state, 11, added.value.id, c);
    return link.ok ? { ...link, value: added.value } : link;
  });
  assert.equal(r.ok, true);
  const placeId = r.value.id;
  const ev = await engine.apply((s, c) => E.proPlusOps.addEvent(s, { tripId: 1, kind: 'meal', title: 'Dinner', startsLocal: '2026-12-20T19:00', endsLocal: null, tz: 'Europe/Paris', allDay: false, placeId, memo: '' }, c));
  assert.equal(ev.ok, true);
  const up = await engine.apply((s, c) => E.proPlusOps.updatePlace(s, placeId, { name: 'Bakery 2' }, c));
  assert.equal(up.ok, true);
  const saved = V2.parseProPlusStateV2(JSON.parse(e.files.get(V2P.main).text)).state;
  assert.deepEqual(saved.places.map((p) => p.name), ['Bakery 2']);
  assert.deepEqual(saved.links, [{ historyId: 11, placeId }]);
  assert.equal(saved.events.length, 1);
  assert.deepEqual(saved.notes, []);
  const bad = await engine.apply((s, c) => E.proPlusOps.updatePlace(s, 'missing', { name: 'x' }, c));
  assert.deepEqual(bad.errors, [tJa('proplus.error.placeNotFound')]);
});

test('版 2 の削除：場所を消すと持ち物の placeId・予定の場所が外れ、予定を消すとメモの eventId が外れ・添付が論理削除される。保存の後で添付のファイルが消える（版 1 の削除は使わない）', async () => {
  const c = fixtureClock();
  let s = { ...V2.EMPTY_PROPLUS_STATE_V2, places: base.places, events: base.events };
  s = { ...s, listItems: [{ id: 'li1', createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', deletedAt: null, listKind: 'shopping', tripId: null, title: 'Cheese', quantity: null, category: null, phase: null, checked: false, checkedAt: null, checkChangedAt: null, placeId: 'pl1', memo: '', sortKey: 1, sourceItemId: null }] };
  s = { ...s, notes: [{ id: 'n1', createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', deletedAt: null, tripId: 1, eventId: 'ev1', title: 'note', body: 'b', pinned: false, sortKey: 1 }] };
  const att = Attachments.addAttachment(s, { id: 'a1', tripId: 1, owner: { type: 'event', id: 'ev1' }, kind: 'image', title: 'Ticket', relPath: 'attachments/a1.png', byteSize: 3 }, c);
  assert.equal(att.ok, true);
  const e = mkEnv({ [V2P.main]: JSON.stringify(att.state), [`${ATT}a1.png`]: 'img', [`${ATT}keep.png`]: 'k' });
  const { engine } = mkEngine(e);
  await engine.load();
  engine.setAccess('full');
  e.resetCount();
  const r = await engine.apply((st, ctx) => E.proPlusOps.deleteEvent(st, 'ev1', ctx));
  assert.equal(r.ok, true);
  const d = engine.getState().data;
  assert.equal(d.notes[0].eventId, null); // メモは残して eventId だけ外す
  assert.notEqual(d.attachments[0].deletedAt, null); // 添付は論理削除
  assert.equal(e.files.has(`${ATT}a1.png`), false); // 保存の後でファイルを消す
  assert.equal(e.files.has(`${ATT}keep.png`), true);
  const idxSaved = e.ctl.log.findIndex((l) => l === `move ${V2P.tmp} -> ${V2P.main}`);
  const idxRemoved = e.ctl.log.findIndex((l) => l === `remove ${ATT}a1.png`);
  assert.ok(idxSaved >= 0 && idxRemoved > idxSaved, e.ctl.log.join(' | '));
  const r2 = await engine.apply((st, ctx) => E.proPlusOps.deletePlace(st, 'pl1', ctx));
  assert.equal(r2.ok, true);
  assert.equal(engine.getState().data.listItems[0].placeId, null); // 買い物の「買う場所」を外す
  assert.deepEqual((await engine.apply((st, ctx) => E.proPlusOps.deletePlace(st, 'pl1', ctx))).errors, [tJa('proplus.error.placeNotFound')]);
  assert.deepEqual((await engine.apply((st, ctx) => E.proPlusOps.deleteEvent(st, 'ev1', ctx))).errors, [tJa('proplus.error.eventNotFound')]);
});

test('静的：engine・store は版 1 の削除（deletePlace・deleteEvent・reconcileWithRecords）を import せず、liftV1Op には削除を渡さない', () => {
  for (const f of ['proplus-engine-core.ts', '../../stores/proplus-store.ts']) {
    const text = fs.readFileSync(new URL(f, import.meta.url), 'utf8');
    for (const m of text.matchAll(/import\s*\{([^}]*)\}\s*from\s*'[^']*proplus-store-core'/g)) {
      const names = m[1].split(',').map((x) => x.trim().replace(/^type\s+/, ''));
      for (const bad of ['deletePlace', 'deleteEvent', 'reconcileWithRecords']) assert.equal(names.includes(bad), false, `${f} imports ${bad}`);
    }
    assert.equal(/liftV1Op\([^)]*delete/.test(text), false, f);
  }
  const eng = fs.readFileSync(new URL('proplus-engine-core.ts', import.meta.url), 'utf8');
  assert.ok(eng.includes('deletePlaceV2') && eng.includes('deleteEventV2') && eng.includes('reconcileWithRecordsV2'));
});

// ─── 添付（INV-17） ───────────────────────────────────────────────────────────────────

const imageReq = { kind: 'image', tripId: 1, owner: { type: 'trip' }, title: 'Ticket', sourceUri: 'file:///picked/x.png', ext: 'png', mime: 'image/png' };

async function withSource() {
  const h = await prepared('ok', 'full');
  h.e.put('file:///picked/x.png', 'IMGDATA');
  h.e.resetCount();
  return h;
}

test('添付の追加：id を決める → ファイルを置く → 行を足して保存。.part は残らない', async () => {
  const { e, engine } = await withSource();
  const r = await engine.addAttachmentFile(imageReq);
  assert.equal(r.ok, true);
  assert.equal(r.value.relPath, 'attachments/att-1.png');
  assert.equal(e.files.get(`${ATT}att-1.png`).text, 'IMGDATA');
  assert.equal([...e.files.keys()].some((k) => k.endsWith('.part')), false);
  const saved = V2.parseProPlusStateV2(JSON.parse(e.files.get(V2P.main).text)).state;
  assert.equal(saved.attachments.length, 1);
  assert.equal(saved.attachments[0].byteSize, 7);
  const iPlaced = e.ctl.log.findIndex((l) => l === `move ${ATT}att-1.png.part -> ${ATT}att-1.png`);
  const iSaved = e.ctl.log.findIndex((l) => l === `move ${V2P.tmp} -> ${V2P.main}`);
  assert.ok(iPlaced >= 0 && iSaved > iPlaced);
});

test('添付の追加：保存の途中のどこで（落ちずに）失敗しても、返り値・行・ファイルが一致する（失敗＝ファイルも行も無い／成功＝ファイルも行もある）', async () => {
  // 第2.3版（M-1）：最後の移動の失敗などで、次の起動が新しい状態を読む位置は、成功として扱う（行もファイルも残す）。以前は全位置を失敗としていた
  const dry = await withSource();
  await dry.engine.addAttachmentFile(imageReq);
  const total = dry.e.ctl.mut;
  let failedSaves = 0;
  let settledAsSaved = 0;
  for (let n = 1; n <= total; n++) {
    const { e, engine } = await withSource();
    e.ctl.crashAt = { n, mode: 'throw' };
    const r = await engine.addAttachmentFile(imageReq);
    const files = [...e.files.keys()].filter((k) => k.startsWith(ATT));
    if (r.ok) {
      settledAsSaved++;
      assert.equal(files.length, 1, `n=${n}: ${e.ctl.log.join(' | ')}`);
      assert.equal(engine.getState().data.attachments.length, 1, `n=${n}`);
      continue;
    }
    assert.deepEqual(files, [], `n=${n}: ${e.ctl.log.join(' | ')}`);
    assert.equal(engine.getState().data.attachments.length, 0, `n=${n}`);
    failedSaves++;
  }
  assert.equal(failedSaves + settledAsSaved, total);
  assert.ok(settledAsSaved >= 1 && failedSaves >= 1);
});

test('添付の追加：行を足せない（題名が空）なら置いたファイルを消す／写す前に分かる上限は写さない', async () => {
  const { e, engine } = await withSource();
  const r = await engine.addAttachmentFile({ ...imageReq, title: '' });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'issues');
  assert.deepEqual([...e.files.keys()].filter((k) => k.startsWith(ATT)), []);
  e.resetCount();
  const big = await engine.addAttachmentFile({ ...imageReq, byteSize: 11 * 1024 * 1024 });
  assert.equal(big.ok, false);
  assert.equal(big.reason, 'issues');
  assert.equal(e.ctl.log.some((l) => l.startsWith('copy')), false); // 写す前に止まる
  assert.equal(e.ctl.mut, 0);
});

test('添付の削除：行を論理削除して保存 → 保存できた後でファイルを消す。保存に失敗したらファイルは残り、行も生きたまま（INV-17）', async () => {
  const { e, engine } = await withSource();
  const add = await engine.addAttachmentFile(imageReq);
  const id = add.value.id;
  // 保存の失敗：ファイルは消さない
  e.resetCount();
  e.ctl.crashAt = { n: 2, mode: 'throw' };
  const bad = await engine.deleteAttachmentFile(id);
  assert.equal(bad.ok, false);
  assert.equal(bad.reason, 'save');
  assert.equal(e.files.has(`${ATT}att-1.png`), true);
  assert.equal(engine.getState().data.attachments[0].deletedAt, null);
  assert.equal(e.ctl.log.some((l) => l.startsWith(`remove ${ATT}`)), false); // 添付のファイルは消さない（書きかけの .tmp の後始末は別）
  // 保存の成功：保存の後でファイルを消す
  e.resetCount();
  const ok = await engine.deleteAttachmentFile(id);
  assert.equal(ok.ok, true);
  assert.equal(e.files.has(`${ATT}att-1.png`), false);
  const iSaved = e.ctl.log.findIndex((l) => l === `move ${V2P.tmp} -> ${V2P.main}`);
  const iRemoved = e.ctl.log.findIndex((l) => l === `remove ${ATT}att-1.png`);
  assert.ok(iSaved >= 0 && iRemoved > iSaved);
  // 行は消えない（論理削除）
  assert.notEqual(V2.parseProPlusStateV2(JSON.parse(e.files.get(V2P.main).text)).state.attachments[0].deletedAt, null);
  assert.equal((await engine.deleteAttachmentFile('no-such-id')).ok, false); // 無い id
});

test('添付の削除：ファイルの削除が失敗しても行は戻さない（次の掃除で消える）', async () => {
  const { e, engine } = await withSource();
  const add = await engine.addAttachmentFile(imageReq);
  const realRemove = e.io.remove;
  e.io.remove = async (p) => { if (p.startsWith(ATT)) throw new Error('EIO'); return realRemove(p); };
  const r = await engine.deleteAttachmentFile(add.value.id);
  assert.equal(r.ok, true);
  assert.notEqual(engine.getState().data.attachments[0].deletedAt, null);
  assert.equal(e.files.has(`${ATT}att-1.png`), true);
});

test('添付：保存済みの行のパスが外れていても（読み込みは止めない）、アプリの外のファイルは消さない', async () => {
  const c = fixtureClock();
  const ok = Attachments.addAttachment(V2.EMPTY_PROPLUS_STATE_V2, { id: 'a1', tripId: 1, owner: { type: 'trip' }, kind: 'image', title: 'T', relPath: 'attachments/a1.png', byteSize: 3 }, c);
  const evil = { ...ok.state, attachments: [{ ...ok.state.attachments[0], relPath: '../../SQLite/travelrate.db' }, { ...ok.state.attachments[0], id: 'a2', relPath: 'attachments/../../SQLite/travelrate.db' }] };
  const e = mkEnv({ [V2P.main]: JSON.stringify(evil), 'file:///doc/SQLite/travelrate.db': 'DB', [`${ATT}a1.png`]: 'x' });
  const { engine } = mkEngine(e);
  await engine.load();
  engine.setAccess('full');
  assert.equal(engine.getState().loadStatus.status, 'ok'); // 読み込みは止めない
  assert.equal((await engine.deleteAttachmentFile('a1')).ok, true);
  assert.equal((await engine.deleteAttachmentFile('a2')).ok, true);
  assert.equal(e.files.get('file:///doc/SQLite/travelrate.db').text, 'DB');
  assert.equal(e.ctl.log.some((l) => l.startsWith('remove') && !l.startsWith(`remove ${ATT}`)), false);
  assert.equal(e.files.get(`${ATT}a1.png`).text, 'x'); // パスが外れた行はファイルを消さない
});

test('Web（添付のファイルを持たない環境）：url の添付は足せる・ファイルの添付は拒む（何も置かない）', async () => {
  const e = mkEnv({ [V2P.main]: JSON.stringify(stateA), 'file:///picked/x.png': 'x' });
  const { engine } = mkEngine(e, { attachmentsEnabled: false });
  await engine.load();
  engine.setAccess('full');
  e.resetCount();
  const f = await engine.addAttachmentFile(imageReq);
  assert.deepEqual([f.ok, f.reason], [false, 'unavailable']);
  assert.equal(e.ctl.mut, 0);
  const u = await engine.addAttachmentFile({ kind: 'url', tripId: 1, owner: { type: 'trip' }, title: 'L', url: 'https://example.com/x' });
  assert.equal(u.ok, true);
  assert.equal((await engine.runCleanup({ force: true })).ran, false);
});

// ─── 掃除（J-6） ──────────────────────────────────────────────────────────────────────

function cleanupSetup(e) {
  e.put(`${ATT}used.png`, 'u', NOW - 100 * HOUR); // 生きている添付の relPath
  e.put(`${ATT}old.png`, 'o', NOW - 25 * HOUR); // 孤児・24時間より前 → 消す
  e.put(`${ATT}old2.pdf.part`, 'p', NOW - 30 * HOUR); // 追加の途中のまま古い → 消す
  e.put(`${ATT}recent.png`, 'r', NOW - 23 * HOUR); // 孤児・24時間以内 → 残す
  e.put(`${ATT}unknownmtime.png`, 'x', null); // 更新日時を読めない → 残す
  e.put(`${L.dir}other.txt`, 'k', NOW - 100 * HOUR); // attachments/ の外 → 一覧に入らない
  e.put('file:///doc/photos/p1.jpg', 'PHOTO', NOW - 100 * HOUR);
}
const cleanupV2 = () => {
  const c = fixtureClock();
  return Attachments.addAttachment(V2.EMPTY_PROPLUS_STATE_V2, { id: 'used', tripId: 1, owner: { type: 'trip' }, kind: 'image', title: 'U', relPath: 'attachments/used.png', byteSize: 1 }, c).state;
};

test('掃除（J-6）：読み込みが ok の時だけ。生きている添付に無く24時間より前のファイルだけを消す。proplus-v2.json・.tmp・.bak・v1・photos は一覧に入らず残る', async () => {
  const e = mkEnv({ [V2P.main]: JSON.stringify(cleanupV2()), [V2P.bak]: JSON.stringify(cleanupV2()), [L.v1.main]: '{}' });
  cleanupSetup(e);
  e.put(V2P.tmp.replace('.tmp', '.tmpx'), 'z');
  const { engine } = mkEngine(e);
  await engine.load();
  engine.setAccess('read_only'); // アクセスに依らない（読み込みが ok なら）
  e.resetCount();
  const r = await engine.runCleanup();
  assert.equal(r.ran, true);
  assert.deepEqual(r.removed.sort(), ['attachments/old.png', 'attachments/old2.pdf.part']);
  assert.deepEqual([...e.files.keys()].filter((k) => k.startsWith(ATT)).sort(), [`${ATT}recent.png`, `${ATT}unknownmtime.png`, `${ATT}used.png`]);
  for (const k of [V2P.main, V2P.bak, L.v1.main, `${L.dir}other.txt`, 'file:///doc/photos/p1.jpg']) assert.equal(e.files.has(k), true, k);
  assert.ok(e.ctl.log.every((l) => l.startsWith(`remove ${ATT}`)), e.ctl.log.join(' | '));
  // 同じ起動で24時間に1回まで
  assert.equal((await engine.runCleanup()).ran, false);
  e.ctl.nowMs += 25 * HOUR;
  assert.equal((await engine.runCleanup()).ran, true);
});

test('掃除（J-6）：blocked の3つの理由・empty・読み込み中では、24時間より前の孤児があっても1つも減らない（強制しても）', async () => {
  for (const kind of ['blocked:invalid', 'blocked:newer_version', 'blocked:read_error', 'empty', 'loading']) {
    const { e, engine } = await prepared(kind, 'full');
    cleanupSetup(e);
    const before = e.snapshot();
    e.resetCount();
    const r = await engine.runCleanup({ force: true });
    assert.deepEqual(r, { ran: false, removed: [] }, kind);
    assert.equal(e.ctl.mut, 0, kind);
    assert.deepEqual(e.snapshot(), before, kind);
  }
});

test('掃除：一覧の取得に失敗したら何も消さず、投げない', async () => {
  const e = mkEnv({ [V2P.main]: JSON.stringify(cleanupV2()) });
  cleanupSetup(e);
  const { engine } = mkEngine(e);
  await engine.load();
  e.ctl.failRead.add(ATT);
  e.resetCount();
  assert.deepEqual(await engine.runCleanup(), { ran: false, removed: [] });
  assert.equal(e.ctl.mut, 0);
});

// ─── Watch の取り込み（canDrainWatchOps） ─────────────────────────────────────────────────

test('Watch の取り込み：full × ok だけ。反映して保存できた後で ops のファイルを消す差し込み口を呼ぶ。保存に失敗したら呼ばない', async () => {
  const li = { id: 'li1', createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', deletedAt: null, listKind: 'packing', tripId: 1, title: 'Passport', quantity: null, category: 'documents', phase: null, checked: false, checkedAt: null, checkChangedAt: null, placeId: null, memo: '', sortKey: 1, sourceItemId: null };
  const s = { ...stateA, listItems: [li] };
  const op = { opId: 'o1', kind: 'check_list_item', targetId: 'li1', at: '2026-12-02T10:00:00Z', deviceId: 'watch-1' };
  const e = mkEnv({ [V2P.main]: JSON.stringify(s) });
  const { engine, calls } = mkEngine(e);
  await engine.load();
  engine.setAccess('full');
  e.resetCount();
  e.ctl.crashAt = { n: 2, mode: 'throw' };
  assert.equal((await engine.drainWatchOps([op])).drained, false);
  assert.deepEqual(calls.removedOps, []);
  assert.equal(engine.getState().data.listItems[0].checked, false);
  const r = await engine.drainWatchOps([op]);
  assert.equal(r.drained, true);
  assert.deepEqual(r.results, [{ opId: 'o1', result: 'applied' }]);
  assert.deepEqual(calls.removedOps, [['o1']]);
  assert.equal(engine.getState().data.listItems[0].checked, true);
  // 負けた操作（stale）は保存せず、ファイルは消してよい（処理済み）
  e.resetCount();
  const r2 = await engine.drainWatchOps([{ ...op, opId: 'o2', at: '2026-12-01T10:00:00Z' }]);
  assert.deepEqual(r2.results, [{ opId: 'o2', result: 'stale' }]);
  assert.equal(e.ctl.mut, 0);
  assert.deepEqual(calls.removedOps, [['o1'], ['o2']]);
});

// ─── PX-06（engine） ──────────────────────────────────────────────────────────────────

function fillAll(e) {
  e.put(L.v1.main, '{"version":1,"places":[],"links":[],"events":[]}');
  e.put(V2P.bak, JSON.stringify(stateA));
  e.put(`${ATT}a.png`, 'x');
  e.put('file:///doc/photos/p1.jpg', 'PHOTO');
  e.put('file:///doc/SQLite/travelrate.db', 'DB');
  e.kvStore.set(C.PROPLUS_KV_KEYS.notifications, JSON.stringify({ r1: { osId: 'o1', fireAt: '2026-12-10T00:00:00.000Z' } }));
  e.kvStore.set(C.PROPLUS_KV_KEYS.watchOps, '[]');
}

test('PX-06 が通る組は canDeleteAllProPlusData と同じ（4 × 6）。通る時は旅行・記録・写真を残して全部消し、empty になる。通らない時は何も書かない', async () => {
  let allowedCount = 0;
  for (const access of ACCESS) {
    for (const kind of Object.keys(LOAD_KINDS)) {
      const { e, engine } = await prepared(kind, access);
      fillAll(e);
      // 読めないファイルは、消せれば「無い」と確かめられる（消した後の `exists` は投げない）
      const remove = e.io.remove;
      e.io.remove = async (p) => { await remove(p); e.ctl.failRead.delete(p); };
      e.resetCount();
      const before = e.snapshot();
      // 第2.4版：`upsell` でも Pro+ のファイル・添付が残っていれば通す（`fillAll` で残っている）。`newer_version` は新しい版の検査で拒む
      const allowedBy = Boot.canDeleteProPlusDataNow(access, engine.getState().loadStatus, true);
      const r = await engine.deleteAll({ confirmed: true });
      const label = `${access} × ${kind}`;
      assert.equal(r.ok, allowedBy, label);
      if (allowedBy) {
        allowedCount++;
        for (const p of [L.v1.main, V2P.main, V2P.bak, V2P.tmp]) assert.equal(e.files.has(p), false, `${label} ${p}`);
        assert.equal([...e.files.keys()].some((k) => k.startsWith(ATT)), false, label);
        assert.equal(e.files.get('file:///doc/photos/p1.jpg').text, 'PHOTO', label);
        assert.equal(e.files.get('file:///doc/SQLite/travelrate.db').text, 'DB', label);
        assert.equal(e.kvStore.has(C.PROPLUS_KV_KEYS.deletePending), false, label);
        assert.deepEqual([engine.getState().status, engine.getState().loadStatus.status, engine.getState().data.places.length], ['ready', 'empty', 0], label);
        e.ctl.failRead.clear();
        assert.equal((await C.loadProPlusStateV2(e.io, L)).status, 'empty', label);
      } else {
        assert.equal(e.ctl.mut, 0, label);
        assert.deepEqual(e.snapshot(), before, label);
      }
    }
  }
  assert.equal(allowedCount, 12, 'full・read_only・upsell（ファイルが残っている時）× (ok・empty・invalid・read_error)。newer_version・読み込み中・hidden は不可');
});

test('PX-06：消した後も「無い」と確かめられないファイルが在る間は、成功と言わず印を残す', async () => {
  const { e, engine } = await prepared('blocked:read_error', 'full');
  assert.deepEqual(await engine.deleteAll({ confirmed: true }), { ok: false, reason: 'failed' });
  assert.equal(e.kvStore.has(C.PROPLUS_KV_KEYS.deletePending), true);
  assert.equal(engine.getState().deleteIncomplete, true);
});

test('PX-06：確認（confirmed: true）が無い呼び出しは動かない。自動で動く経路は印の続き（読み込みの先頭）だけ', async () => {
  const { e, engine } = await prepared('ok', 'full');
  for (const arg of [undefined, {}, { confirmed: false }, { confirmed: 'yes' }, null]) {
    assert.deepEqual(await engine.deleteAll(arg), { ok: false, reason: 'not_confirmed' });
  }
  assert.equal(e.ctl.mut, 0);
  // 静的：実コードで deleteAllData / deleteAll を呼ぶのは「確認の画面の後の onPress」の1か所だけ
  const root = new URL('../../', import.meta.url);
  const hits = [];
  const walk = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = new URL(`${ent.name}${ent.isDirectory() ? '/' : ''}`, dir);
      if (ent.isDirectory()) walk(p);
      else if (/\.(ts|tsx)$/.test(ent.name)) {
        const text = fs.readFileSync(p, 'utf8');
        if (/\b(deleteAllData|deleteAllProPlusFiles|runProPlusDeleteSteps)\(/.test(text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, ''))) hits.push(p.pathname.split('/src/')[1]);
      }
    }
  };
  walk(root);
  assert.deepEqual(hits.sort(), ['hooks/use-proplus.ts', 'lib/proplus/proplus-engine-core.ts', 'lib/proplus/proplus-storage-core.ts'].sort(), hits.join(',')); // engine は confirmed: true を確かめた後でだけ呼ぶ（上の assert）
  const hook = fs.readFileSync(new URL('../../hooks/use-proplus.ts', import.meta.url), 'utf8');
  const i = hook.indexOf('deleteAllData({ confirmed: true })');
  assert.ok(i > hook.indexOf("style: 'destructive'") && hook.indexOf("style: 'destructive'") > hook.indexOf('Alert.alert(t(\'proplus.dataDelete.confirm.title\')'));
});

test('PX-06：印を書けなければ何も消さない（marker_failed）。手順の途中で失敗したら印が残り、データを使わず書かない。もう一度の操作で続きを流して終わる', async () => {
  const { e, engine } = await prepared('ok', 'full');
  fillAll(e);
  e.resetCount();
  const before = e.snapshot();
  e.ctl.crashAt = { n: 1, mode: 'throw' };
  assert.deepEqual(await engine.deleteAll({ confirmed: true }), { ok: false, reason: 'marker_failed' });
  assert.deepEqual(e.snapshot(), before);
  assert.equal(engine.getState().data.places.length, 1);

  e.resetCount();
  e.ctl.crashAt = { n: 4, mode: 'throw' }; // 印の後の3つめの削除
  assert.deepEqual(await engine.deleteAll({ confirmed: true }), { ok: false, reason: 'failed' });
  assert.equal(e.kvStore.has(C.PROPLUS_KV_KEYS.deletePending), true);
  assert.equal(engine.getState().deleteIncomplete, true);
  // 終わるまでデータを使わず・書かない
  const w = await engine.apply((s, c) => E.proPlusOps.addPlace(s, place, c));
  assert.equal(w.ok, false);
  assert.deepEqual(w.errors, [tJa('proplus.error.notLoaded')]);
  assert.equal((await engine.runCleanup({ force: true })).ran, false);
  assert.equal((await engine.drainWatchOps([])).drained, false);
  // 続き
  assert.deepEqual(await engine.deleteAll({ confirmed: true }), { ok: true });
  assert.equal(engine.getState().deleteIncomplete, false);
  assert.equal(e.files.has(V2P.main), false);
  assert.equal(e.kvStore.has(C.PROPLUS_KV_KEYS.deletePending), false);
});

test('起動の時：印があれば、読み込みの前に続きを流す。データが戻らず empty。印の続きが失敗してデータのファイルが残る時は blocked(read_error) で使わない', async () => {
  const e = mkEnv({ [V2P.main]: JSON.stringify(stateA), [L.v1.main]: '{"version":1,"places":[],"links":[],"events":[]}', [`${ATT}a.png`]: 'x' });
  e.kvStore.set(C.PROPLUS_KV_KEYS.deletePending, JSON.stringify({ startedAt: '2026-12-02T00:00:00.000Z' }));
  const { engine } = mkEngine(e);
  await engine.load();
  assert.equal(engine.getState().loadStatus.status, 'empty');
  assert.equal(e.files.has(V2P.main), false);
  assert.equal(e.files.has(L.v1.main), false);
  assert.equal(e.kvStore.has(C.PROPLUS_KV_KEYS.deletePending), false);

  const e2 = mkEnv({ [V2P.main]: JSON.stringify(stateA) });
  e2.kvStore.set(C.PROPLUS_KV_KEYS.deletePending, JSON.stringify({ startedAt: '2026-12-02T00:00:00.000Z' }));
  e2.ctl.crashAt = { n: 1, mode: 'throw' }; // 最初の削除が失敗
  const h2 = mkEngine(e2);
  await h2.engine.load();
  assert.deepEqual([h2.engine.getState().status, h2.engine.getState().blockedReason, h2.engine.getState().deleteIncomplete], ['blocked', 'read_error', true]);
  assert.equal(e2.files.has(V2P.main), true); // 続きを流せなかったが、データを使わせず（blocked）、新しい操作で上書きもさせない
  h2.engine.setAccess('full');
  assert.equal((await h2.engine.apply((s, c) => E.proPlusOps.addPlace(s, place, c))).ok, false);
  // blocked(read_error) でも PX-06 は通る（明示の操作）
  assert.deepEqual(await h2.engine.deleteAll({ confirmed: true }), { ok: true });
  assert.equal(e2.files.has(V2P.main), false);
});

test('起動の時：印が無ければ何も書かない（hidden の本番も含め、読み込みは読み取りだけ）', async () => {
  const e = mkEnv({ [V2P.main]: JSON.stringify(stateA) });
  const { engine } = mkEngine(e);
  await engine.load();
  assert.equal(e.ctl.mut, 0);
});

// ─── store の静的な形（画面が今までの名前で使う） ────────────────────────────────────────

// `purgeTrip`（PX-07）は公開の名前に足した。INV-24（書き込みは full だけ）の例外：旅行の完全削除の一部なので権利を見ない（`proplus-purge-trip.test.mjs` が全部の権利で確かめる）
test('store：今までの名前（status・blockedReason・data・load・apply・reconcileAllRecords・proPlusOps）を保ち、loadStatus・access が増える', () => {
  const text = fs.readFileSync(new URL('../../stores/proplus-store.ts', import.meta.url), 'utf8');
  for (const name of ['status', 'blockedReason', 'data', 'load', 'apply', 'reconcileAllRecords', 'loadStatus', 'access', 'setAccess', 'deleteAllData', 'purgeTrip', 'proPlusOps']) {
    assert.ok(new RegExp(`\\b${name}\\b`).test(text), name);
  }
});

test('実体の層：iOS の更新日時は秒を1000倍してミリ秒にする（掃除の24時間の判定）。入出力の層は同じ型を満たす', () => {
  const native = fs.readFileSync(new URL('proplus-storage.ts', import.meta.url), 'utf8');
  assert.ok(native.includes('modificationTimeToMs(info.modificationTime)')); // 秒→ミリ秒・0 以下は null は `modificationTimeToMs`（`proplus-storage-core.test.mjs`）
  assert.ok(native.includes('satisfies ProPlusPlatform'));
  const web = fs.readFileSync(new URL('proplus-storage.web.ts', import.meta.url), 'utf8');
  assert.ok(web.includes('satisfies ProPlusPlatform'));
  assert.ok(web.includes('attachmentsEnabled: false'));
  // deleteAsync は idempotent（無くてもエラーにしない）
  assert.ok(native.includes('idempotent: true'));
});
