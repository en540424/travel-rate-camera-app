/**
 * 全データの削除（PX-06）の「途中の印」まわりの安全（W-13 の検品の指摘 M-3・S-4・S-11・S-3・D6・H5）。設計書 §5-3・§7-3・INV-23。
 * 守ること：**確認なしで削除が走る経路が無い**（印が無い・壊れている・読めない のどれでも走らない）／読めない時は何も書かない・消さない。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { V2 } from './proplus-v2-fixtures.mjs';
import { makeFaultEnv } from './proplus-fault-io.mjs';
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
const ISO = '2026-12-01T00:00:00.000Z';
const note = (id) => ({ id, createdAt: ISO, updatedAt: ISO, deletedAt: null, tripId: 1, eventId: null, title: `N-${id}`, body: 'b', pinned: false, sortKey: 1 });
const J = (s) => JSON.stringify(s);
const stateB = { ...V2.EMPTY_PROPLUS_STATE_V2, notes: [note('n1')] };
const MARKER = C.PROPLUS_KV_KEYS.deletePending;
const OUTSIDE = { [`${DOC}SQLite/travelrate.db`]: 'DB', [`${DOC}photos/1.jpg`]: 'P1', [`${DOC}proplus/other.json`]: 'OTHER' };
const v1Text = J({ version: 1, places: [], links: [], events: [] });

function mkEnv(files = {}, kv = {}) {
  const e = makeFaultEnv();
  for (const [p, t] of Object.entries(OUTSIDE)) e.put(p, t);
  for (const [p, t] of Object.entries(files)) e.put(p, t);
  for (const [k, v] of Object.entries(kv)) e.kvStore.set(k, v);
  return e;
}
function mkEngine(e, access = 'full') {
  const calls = { cancel: 0 };
  const engine = E.createProPlusEngine({
    io: e.io, kv: e.kv, layout: L, attachmentsEnabled: true, now: () => new Date(e.st.nowMs), newId: () => 'id', getT: () => tJa,
    hooks: { cancelNotifications: async () => { calls.cancel++; }, replaceProjection: async () => {}, clearWatchData: async () => {} },
  });
  engine.setAccess(access);
  return engine;
}
const dataFiles = (e) => Object.keys(e.snap().files).filter((p) => p.startsWith(`${DOC}proplus/`) || p.startsWith(`${DOC}SQLite`) || p.startsWith(`${DOC}photos`));
const removes = (e) => e.st.log.filter((l) => l.op === 'remove');

// ─── S-11：印の形 ───────────────────────────────────────────────────────────────────

test('S-11：parseDeleteMarker は startedAt が日付として読める空でない文字列の時だけ印とみなす', () => {
  for (const raw of [null, '', 'not json', '{}', '[]', 'null', '5', J({ startedAt: '' }), J({ startedAt: '   ' }), J({ startedAt: 'yesterday' }), J({ startedAt: 5 }), J({ startedAt: null }), J([{ startedAt: ISO }])]) {
    assert.equal(C.parseDeleteMarker(raw), null, String(raw));
  }
  assert.deepEqual(C.parseDeleteMarker(J({ startedAt: ISO })), { startedAt: ISO });
  assert.deepEqual(C.parseDeleteMarker(J({ startedAt: '2026-12-03', other: 1 })), { startedAt: '2026-12-03' });
});

// ─── M-3 (b)：印の読み取りの例外は「分からない」 ────────────────────────────────────────────

test('M-3(b)：起動の時に印の読み取りが例外なら、データを使わせず（blocked read_error）、何も書かない・消さない。印なし・壊れた印は今までどおり普通に読み込む', async () => {
  const start = { [L.v2.main]: J(stateB), [`${ATT}a.jpg`]: 'JPG' };
  // 例外
  let e = mkEnv(start);
  e.st.sticky = [{ op: 'kv.get' }];
  const before = e.snap();
  let engine = mkEngine(e);
  await engine.load();
  assert.deepEqual([engine.getState().status, engine.getState().loadStatus, engine.getState().blockedReason], ['blocked', { status: 'blocked', reason: 'read_error' }, 'read_error']);
  assert.equal(engine.getState().data.notes.length, 0);
  assert.equal(e.st.muts.length, 0);
  assert.deepEqual(e.snap(), before);
  assert.equal(e.st.log.some((l) => l.op === 'readText'), false); // データのファイルは読みにも行かない（使わせない）
  // 書き込み・掃除も止まっている
  const w = await engine.apply((s) => ({ ok: true, state: { ...s, notes: [note('x')] }, value: null }));
  assert.equal(w.ok, false);
  assert.equal((await engine.runCleanup({ force: true })).ran, false);
  assert.equal(e.st.muts.length, 0);
  // 印なし・壊れた印（JSON でない・形が違う・日付でない）は、普通に読み込む。削除は走らない
  for (const raw of [undefined, 'not json', '{}', J({ startedAt: '' }), J({ startedAt: 'x' })]) {
    e = mkEnv(start, raw === undefined ? {} : { [MARKER]: raw });
    engine = mkEngine(e);
    await engine.load();
    assert.equal(engine.getState().loadStatus.status, 'ok', String(raw));
    assert.equal(removes(e).length, 0, String(raw));
    assert.equal(e.files.has(L.v2.main), true);
    assert.equal(e.files.has(`${ATT}a.jpg`), true);
  }
});

test('M-3：確認なしで削除が走る経路が無い。印が無い・壊れている・読めない のどれでも、起動の読み込みは Pro+ のファイルを1つも消さない（各種の始点）', async () => {
  const starts = {
    v2: { [L.v2.main]: J(stateB) },
    'v2+att': { [L.v2.main]: J(stateB), [`${ATT}a.jpg`]: 'JPG' },
    v1: { [L.v1.main]: v1Text },
    broken: { [L.v2.main]: '{x' },
    none: {},
  };
  const markers = { none: undefined, garbled: 'zzz', empty: J({ startedAt: '' }), notDate: J({ startedAt: 'abc' }), array: '[]' };
  let runs = 0;
  for (const [sn, files] of Object.entries(starts)) {
    for (const [mn, raw] of Object.entries(markers)) {
      for (const unreadable of [false, true]) {
        const e = mkEnv(files, raw === undefined ? {} : { [MARKER]: raw });
        if (unreadable) e.st.sticky = [{ op: 'kv.get' }];
        const engine = mkEngine(e);
        await engine.load();
        runs++;
        const tag = `${sn}/${mn}/unreadable=${unreadable}`;
        for (const [p, t] of Object.entries(files)) assert.equal(e.files.get(p)?.text, t, tag); // 元のファイルは1つも変わらない（v1 は移行で v2 が増えるだけ）
        assert.equal(removes(e).filter((l) => l.args[0] !== L.v2.tmp).length, 0, tag); // 一時ファイルの後始末以外で消さない
        for (const p of Object.keys(OUTSIDE)) assert.equal(e.files.has(p), true, tag);
        if (unreadable) assert.equal(e.st.muts.length, 0, tag);
      }
    }
  }
  assert.equal(runs, 50);
});
test('M-3：印が正しく残っている（利用者が確認した削除の続き）なら、起動の時に最後まで流す。そのデータは使わない', async () => {
  const e = mkEnv({ [L.v2.main]: J(stateB), [L.v2.bak]: J(stateB), [L.v1.main]: v1Text, [`${ATT}a.jpg`]: 'JPG' }, { [MARKER]: J({ startedAt: ISO }) });
  const engine = mkEngine(e);
  await engine.load();
  assert.equal(engine.getState().loadStatus.status, 'empty');
  assert.deepEqual(dataFiles(e).sort(), Object.keys(OUTSIDE).sort());
  assert.equal(e.kvStore.has(MARKER), false);
});

// ─── S-4：新しい版のファイルがある時は続きを走らせない ─────────────────────────────────

test('S-4：印があっても、新しい版（newer_version）のファイルがある時は続きを走らせない。blocked(newer_version) のまま・印は残す・何も消さない', async () => {
  const newer = J({ ...stateB, version: 9 });
  const cases = {
    'v2 本体が新しい': { [L.v2.main]: newer },
    'v2 一時が新しい（本体は壊れている）': { [L.v2.main]: '{x', [L.v2.tmp]: newer },
    'v2 控えが新しい（本体・一時は無い）': { [L.v2.bak]: newer },
    'v1 本体が新しい': { [L.v1.main]: J({ version: 9, places: [], links: [], events: [] }) },
    'v2 本体は読める・v1 の控えが新しい': { [L.v2.main]: J(stateB), [L.v1.bak]: J({ version: 9, places: [], links: [], events: [] }) },
  };
  for (const [name, files] of Object.entries(cases)) {
    const all = { ...files, [`${ATT}a.jpg`]: 'JPG' };
    const e = mkEnv(all, { [MARKER]: J({ startedAt: ISO }) });
    const before = e.snap();
    const engine = mkEngine(e);
    await engine.load();
    assert.deepEqual([engine.getState().loadStatus, engine.getState().blockedReason], [{ status: 'blocked', reason: 'newer_version' }, 'newer_version'], name);
    assert.equal(e.st.muts.length, 0, name);
    assert.deepEqual(e.snap(), before, name);
    assert.equal(e.kvStore.has(MARKER), true, name);
    // この Build は削除も許さない（newer_version）
    assert.deepEqual(await engine.deleteAll({ confirmed: true }), { ok: false, reason: 'newer_version' }, name);
    assert.equal(e.st.muts.length, 0, name);
  }
  // 読めないファイルがあって新しい版でないと言い切れない時も流さない（blocked read_error・何も消さない）
  const e = mkEnv({ [L.v2.main]: J(stateB) }, { [MARKER]: J({ startedAt: ISO }) });
  e.st.sticky = [{ op: 'readText', path: L.v2.main }];
  const before = e.snap();
  const engine = mkEngine(e);
  await engine.load();
  assert.equal(engine.getState().blockedReason, 'read_error');
  assert.deepEqual(e.snap(), before);
  assert.equal(e.st.muts.length, 0);
});

// ─── M-3 (a)：印の書き込みの失敗 ───────────────────────────────────────────────────────

test('M-3(a)：印の書き込みが「書けなかった」→ 印を消し直し、無いと確かめて通常に戻す（marker_failed。データはそのまま・次の起動でも消えない）', async () => {
  const files = { [L.v2.main]: J(stateB), [`${ATT}a.jpg`]: 'JPG' };
  for (const mode of ['throw-before', 'throw-after', 'throw-torn']) {
    const e = mkEnv(files);
    const engine = mkEngine(e);
    await engine.load();
    e.resetCount();
    e.st.fault = { op: 'kv.set', mode };
    assert.deepEqual(await engine.deleteAll({ confirmed: true }), { ok: false, reason: 'marker_failed' }, mode);
    assert.equal(e.st.faultHit.op, 'kv.set');
    assert.equal(e.kvStore.has(MARKER), false, mode); // 書けていても消し直した
    assert.equal(engine.getState().deleteIncomplete, false);
    assert.equal(engine.getState().data.notes.length, 1);
    assert.equal(e.files.has(L.v2.main), true);
    assert.equal(e.files.has(`${ATT}a.jpg`), true);
    // 通常に戻る：書き込みができる
    assert.equal((await engine.apply((s) => ({ ok: true, state: { ...s, notes: [...s.notes, note('n2')] }, value: null }))).ok, true, mode);
    // その間に足した分も、次の起動で確認なしに消えない
    const e2 = e.clone();
    const engine2 = mkEngine(e2);
    await engine2.load();
    assert.equal(engine2.getState().data.notes.length, 2, mode);
    assert.equal(removes(e2).filter((l) => l.args[0] !== L.v2.tmp).length, 0);
  }
});

test('M-3(a)：印が残っている・読めない → 削除の途中（deleteIncomplete）。書き込みを止め、開き直すと続きから削除する。印が無いと確かめられた時だけ通常に戻る', async () => {
  const files = { [L.v2.main]: J(stateB), [`${ATT}a.jpg`]: 'JPG' };
  const scenarios = {
    // 呼び出しの順：kv.get（前の印）→ kv.set → kv.remove（消し直し）→ kv.get（読み直し）
    '書けたのに例外・消し直しも失敗（印が残る）': (e) => { e.st.fault = { op: 'kv.set', mode: 'throw-after' }; e.st.sticky = [{ op: 'kv.remove' }]; },
    '書けたのに例外・読み直しが失敗': (e) => { e.st.faults = [{ op: 'kv.set', mode: 'throw-after' }, { op: 'kv.get', nth: 2, mode: 'throw-before' }]; },
    '消し直しも読み直しも失敗': (e) => { e.st.faults = [{ op: 'kv.set', mode: 'throw-before' }, { op: 'kv.remove', mode: 'throw-before' }, { op: 'kv.get', nth: 2, mode: 'throw-before' }]; },
  };
  for (const [name, arm] of Object.entries(scenarios)) {
    const e = mkEnv(files);
    const engine = mkEngine(e);
    await engine.load();
    e.resetCount();
    arm(e);
    const r = await engine.deleteAll({ confirmed: true });
    e.st.sticky = [];
    e.st.faults = [];
    e.st.fault = null;
    assert.deepEqual(r, { ok: false, reason: 'failed' }, name);
    assert.equal(engine.getState().deleteIncomplete, true, name);
    assert.equal(e.files.has(L.v2.main), true, `${name}: 何も消していない`);
    // 書き込みを止める（その間に足した分は、次の起動の続きの削除に巻き込まれるので、足させない）
    const w = await engine.apply((s) => ({ ok: true, state: { ...s, notes: [...s.notes, note('n2')] }, value: null }));
    assert.equal(w.ok, false, name);
    assert.equal(w.errors[0], tJa('proplus.error.notLoaded'));
    assert.equal(engine.getState().data.notes.length, 1, name);
    // 開き直すと、利用者が確認した削除を続きから流す（印が残っている場合）
    if (e.kvStore.has(MARKER)) {
      const e2 = e.clone();
      const engine2 = mkEngine(e2);
      await engine2.load();
      assert.equal(engine2.getState().loadStatus.status, 'empty', name);
      assert.deepEqual(dataFiles(e2).sort(), Object.keys(OUTSIDE).sort(), name);
    }
  }
});

test('M-3(a)：前の（途中で止まった）削除の印が残っている時は、書き直しに失敗しても印を消さない（前の印が続きを流す）', async () => {
  const e = mkEnv({ [L.v2.main]: J(stateB) }, { [MARKER]: J({ startedAt: ISO }) });
  const deps = { kv: e.kv, now: () => new Date(e.st.nowMs) };
  e.resetCount();
  e.st.fault = { op: 'kv.set', mode: 'throw-before' };
  assert.equal(await C.writeDeleteMarker(deps), 'unsettled');
  assert.equal(e.kvStore.has(MARKER), true);
  assert.equal(e.st.muts.filter((m) => m.op === 'kv.remove').length, 0);
});

// ─── PX-06 の続き：D6・手順 ──────────────────────────────────────────────────────────

test('D6：添付のフォルダーを消す手順は isSafeAttachmentsDir を通った時だけ。documentDirectory・proplus/ ・外のフォルダーを指す layout では消さない', async () => {
  const bad = [DOC, `${DOC}proplus/`, `${DOC}photos/`, `${DOC}proplus/attachments/../`, `${DOC}proplus-x/attachments/`, '', `${DOC}proplus/attachments`];
  for (const attachmentsDir of bad) {
    const layout = { ...L, attachmentsDir };
    const e = mkEnv({ [L.v2.main]: J(stateB), [`${ATT}a.jpg`]: 'JPG' });
    await C.runProPlusDeleteSteps({ io: e.io, kv: e.kv, layout, access: 'full', now: () => new Date(e.st.nowMs) });
    assert.equal(removes(e).some((l) => l.args[0] === attachmentsDir), false, `layout.attachmentsDir=${attachmentsDir}`);
    for (const p of Object.keys(OUTSIDE)) assert.equal(e.files.has(p), true, `${attachmentsDir}: ${p}`);
    assert.equal(e.files.has(`${ATT}a.jpg`), true, `${attachmentsDir}: 正しい添付のフォルダーは消えない（別の場所を指しているので）`);
  }
  // 正しい layout では添付のフォルダーが消える
  const e = mkEnv({ [`${ATT}a.jpg`]: 'JPG' });
  await C.runProPlusDeleteSteps({ io: e.io, kv: e.kv, layout: L, access: 'full', now: () => new Date(e.st.nowMs) });
  assert.equal(e.files.has(`${ATT}a.jpg`), false);
  for (const p of Object.keys(OUTSIDE)) assert.equal(e.files.has(p), true, p);
});

// ─── S-3：確認・権限の検査を通らずに呼べる関数にしない ────────────────────────────────

test('S-3：deleteAllProPlusFiles・runProPlusDeleteSteps・writeDeleteMarker・saveProPlusStateV2 を import するのは engine のファイルだけ（画面・hook・store から直接呼べない）', () => {
  const importers = (name) => listSources()
    .filter((f) => !/\/proplus-storage-core\.ts$/.test(f.path))
    .filter((f) => new RegExp(`import\\s*\\{[^}]*\\b${name}\\b[^}]*\\}\\s*from\\s*['"][^'"]*proplus-storage-core['"]`).test(f.code))
    .map((f) => f.path);
  assert.deepEqual(importers('deleteAllProPlusFiles'), []); // 実コードでは engine も使わない（テストだけ）
  assert.deepEqual(importers('runProPlusDeleteSteps'), ['src/lib/proplus/proplus-engine-core.ts']);
  assert.deepEqual(importers('writeDeleteMarker'), ['src/lib/proplus/proplus-engine-core.ts']);
  assert.deepEqual(importers('saveProPlusStateV2'), ['src/lib/proplus/proplus-engine-core.ts']);
  assert.deepEqual(importers('settleProPlusSave'), ['src/lib/proplus/proplus-engine-core.ts']);
  // PX-07：控えと版 1 を消す関数も engine の `purgeTrip` だけ
  assert.deepEqual(importers('removeProPlusCopiesAfterPurge'), ['src/lib/proplus/proplus-engine-core.ts']);
  // PX-07 の `purgeTrip` を呼んでよいのは、旅行の削除の実体（HD-05）だけ。画面・hook からは直接呼ばない
  assert.deepEqual(importers('compareProPlusDisk'), ['src/lib/proplus/proplus-engine-core.ts']);
  // 呼び出しの形でなく語の出現で数える（取り出して別の名で呼ぶ・関数の値として渡す、も止める）
  const purgeCallers = listSources().filter((f) => /\bpurgeTrip\b/.test(f.code)).map((f) => f.path).sort();
  assert.deepEqual(purgeCallers, [
    'src/lib/hard-delete/trip-delete.native.ts', 'src/lib/hard-delete/trip-delete.ts',
    'src/lib/proplus/proplus-engine-core.ts', 'src/lib/proplus/proplus-store-actions-core.ts', 'src/stores/proplus-store.ts',
  ]);
  // 呼び出しも同じ（別名の import・再 export で迂回しない）
  const calls = listSources().filter((f) => /\b(deleteAllProPlusFiles|runProPlusDeleteSteps|saveProPlusStateV2)\s*\(/.test(f.code)).map((f) => f.path).sort();
  assert.deepEqual(calls, ['src/lib/proplus/proplus-engine-core.ts', 'src/lib/proplus/proplus-storage-core.ts']);
  assert.equal(listSources().some((f) => /export\s*\{[^}]*\b(deleteAllProPlusFiles|runProPlusDeleteSteps|saveProPlusStateV2)\b/.test(f.code) || /export\s*\*\s*from\s*['"][^'"]*proplus-storage-core/.test(f.code)), false);
});

// ─── H5：確認の引数を渡す ───────────────────────────────────────────────────────────────

test('H5：store の deleteAllData は呼び手の確認の引数をそのまま engine へ渡す（常に { confirmed: true } にしない）', async () => {
  const e = mkEnv({ [L.v2.main]: J(stateB), [`${ATT}a.jpg`]: 'JPG' });
  const engine = mkEngine(e);
  await engine.load();
  const actions = makeProPlusActions(engine);
  e.resetCount();
  for (const arg of [undefined, {}, { confirmed: false }, { confirmed: 'yes' }, null]) {
    assert.deepEqual(await actions.deleteAllData(arg), { ok: false, reason: 'not_confirmed' }, String(J(arg)));
  }
  assert.equal(e.st.muts.length, 0);
  assert.equal(e.files.has(L.v2.main), true);
  assert.deepEqual(await actions.deleteAllData({ confirmed: true }), { ok: true });
  assert.equal(e.files.has(L.v2.main), false);
  // 静的：store は配線を makeProPlusActions から展開するだけで、`confirmed: true` を自分で作らない。呼び手（確認の後の onPress）は1か所
  const store = readSource('src/stores/proplus-store.ts').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  assert.ok(/\.\.\.makeProPlusActions\(engine\)/.test(store));
  assert.equal(/deleteAll\s*\(/.test(store), false);
  const actionsSrc = readSource('src/lib/proplus/proplus-store-actions-core.ts').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  assert.ok(/deleteAllData:\s*\(confirm[^)]*\)\s*=>\s*engine\.deleteAll\(confirm\)/.test(actionsSrc));
  assert.equal(/deleteAll\(\s*\{/.test(actionsSrc), false); // 呼び手の引数以外（オブジェクトの直書き）を渡さない
});
