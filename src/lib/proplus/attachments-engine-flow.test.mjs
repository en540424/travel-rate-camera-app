/**
 * PP-07 添付（W-17）を、本物の engine（`proplus-engine-core.ts`）と偽のファイル（`proplus-fake-io.mjs`）の上で実行して確かめる：
 *  - 権利3段（hidden・upsell・read_only・full）× 操作（URL の追加・画像の追加・削除。apply の道と store の道の両方）。通らない組は書き込みが1回も無い
 *  - URL の追加・上限（5件目は通る・6件目は止まる）・別の旅行（数えない）・削除（行は論理削除・ファイルは保存の後で消す・消せなくても行は戻さない）
 *  - 画像の追加（選ぶ → 置く → 行を足す）の、あらゆる書き込みの位置での失敗・落ちた後の次の起動（行とファイルが一致・掃除で孤児が消える）
 *  - 掃除（設計書 §5-3・J-6）：追加の途中のファイルは、更新日時が古くても消さない（掃除と追加が同じ直列の列に載るため。更新日時に頼らない）
 * 設計書 §5-3・§6-2・INV-17・INV-23・INV-24。画面の純粋な部分は `attachments-screen-core.test.mjs`。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Limits, V2 } from './proplus-v2-fixtures.mjs';

const E = await import('./proplus-engine-core.ts');
const C = await import('./proplus-storage-core.ts');
const S = await import('./attachments-screen-core.ts');
const O = await import('./attachments-ops-core.ts');
const { createFakeEnv, CRASH_MODES } = await import('./proplus-fake-io.mjs');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator } = await import('../../i18n/i18n-core.ts');

const tJa = createTranslator(DICTIONARIES, 'ja');
const L = C.makeNativeLayout('file:///doc/');
const MAIN = L.v2.main;
const ATT = L.attachmentsDir;
const NOW = Date.parse('2026-12-03T00:00:00.000Z');
const HOUR = 3_600_000;
const OLD = NOW - 1000 * HOUR;
const ACCESS = ['hidden', 'upsell', 'read_only', 'full'];
const SRC = 'file:///picked/x.png';

const url = (title, u = 'https://example.com/') => ({ kind: 'url', tripId: 1, owner: { type: 'trip' }, title, url: u });
const imageReq = { kind: 'image', tripId: 1, owner: { type: 'trip' }, title: 'Ticket', sourceUri: SRC, ext: 'png', mime: 'image/png' };

function mkEnv() {
  const e = createFakeEnv();
  e.ctl.nowMs = NOW;
  return e;
}

function mkEngine(e, opts = {}) {
  let n = opts.startId ?? 0;
  return E.createProPlusEngine({
    io: e.io, kv: e.kv, layout: L, attachmentsEnabled: true, now: () => new Date(e.ctl.nowMs), newId: () => `${opts.idPrefix ?? 'att'}-${++n}`, getT: () => tJa,
    hooks: { removeProcessedOps: async () => {}, cancelNotifications: async () => {}, replaceProjection: async () => {}, clearWatchData: async () => {} },
  });
}

/** 版 2 の本体がある（読み込みは ok・出所は v2）状態で、アクセスを決めた engine。選んだ画像の元のファイルもある */
async function ready(access = 'full', preload = V2.EMPTY_PROPLUS_STATE_V2) {
  const e = mkEnv();
  e.put(MAIN, JSON.stringify({ ...preload, places: [], links: [] }));
  e.put(SRC, 'IMGDATA');
  const engine = mkEngine(e);
  await engine.load();
  engine.setAccess(access);
  assert.equal(engine.getState().loadStatus.status, 'ok');
  e.resetCount();
  return { e, engine };
}

const liveRows = (engine) => engine.getState().data.attachments.filter((a) => a.deletedAt === null);
const abs = (rel) => `${L.dir}${rel}`;
const attFiles = (e) => [...e.files.keys()].filter((k) => k.startsWith(ATT)).sort();
const savedRows = (e) => V2.parseProPlusStateV2(JSON.parse(e.files.get(MAIN).text)).state.attachments;

/** 画面と同じ道：`runImageAdd` に、選んだ結果（偽）と engine の追加を渡す */
function imageAdd(engine, over = {}, owner = { type: 'trip' }) {
  return S.runImageAdd(
    { pick: async () => ({ canceled: false, assets: [{ uri: SRC, mimeType: 'image/png', fileSize: 7 }] }), add: (r) => engine.addAttachmentFile(r), ...over },
    { tripId: 1, owner, title: 'Ticket' },
    tJa,
  );
}

// ─── 権利3段 × 操作 ───────────────────────────────────────────────────────────────

test('権利3段 × 操作：full だけが追加・削除できる。hidden・upsell・read_only は URL の追加・画像の追加・削除（apply の道・store の道）が全部断られ、書き込みが1回も無い', async () => {
  for (const access of ACCESS) {
    // 削除の対象があるように、full の間に1件足しておく
    const { e, engine } = await ready('full');
    const seed = await engine.addAttachmentFile(url('seed'));
    const seed2 = await engine.addAttachmentFile(url('seed2'));
    assert.equal(seed.ok && seed2.ok, true);
    const seedImg = await engine.addAttachmentFile(imageReq);
    assert.equal(seedImg.ok, true);
    engine.setAccess(access);
    const before = e.snapshot();
    e.resetCount();
    // 削除を先に（full の時、数の上限に当たらないように）
    const results = {
      applyRemove: await engine.apply(O.buildRemoveAttachmentOp(seed.value.id)),
      remove: await engine.deleteAttachmentFile(seed2.value.id),
      removeImage: await engine.deleteAttachmentFile(seedImg.value.id),
      applyUrl: await engine.apply(O.buildSaveUrlOp({ tripId: 1, owner: { type: 'trip' }, draft: { title: 'x', url: 'https://example.com/n' } })),
      addUrl: await engine.addAttachmentFile(url('y')),
      addImage: await engine.addAttachmentFile(imageReq),
      imageFlow: await imageAdd(engine),
    };
    if (access === 'full') {
      for (const [k, r] of Object.entries(results)) assert.equal(r.ok, true, `${access} ${k}`);
      assert.ok(e.ctl.mut > 0);
      continue;
    }
    for (const [k, r] of Object.entries(results)) assert.equal(r.ok, false, `${access} ${k}`);
    assert.equal(e.ctl.mut, 0, `${access}: 書き込み・削除が1回も無い`);
    assert.deepEqual(e.snapshot(), before, `${access}: ファイルも変わらない`);
    assert.equal(liveRows(engine).length, 3, `${access}: 行が減らない`);
    assert.equal(attFiles(e).length, 1, `${access}: 画像のファイルが残る`);
    // 画像の流れは、画面の文（辞書）を返す（空の文ではない）
    assert.ok(results.imageFlow.errors.length > 0 && results.imageFlow.errors.every((m) => typeof m === 'string' && m !== ''), access);
  }
});

test('権利 × 読み込みの状態：full でも blocked（3つの理由）・読み込み中は追加・削除が断られ、書き込みが1回も無い', async () => {
  const setups = {
    'blocked:invalid': (e) => e.put(MAIN, '{broken'),
    'blocked:newer_version': (e) => e.put(MAIN, JSON.stringify({ ...V2.EMPTY_PROPLUS_STATE_V2, version: 9 })),
    'blocked:read_error': (e) => { e.put(MAIN, JSON.stringify(V2.EMPTY_PROPLUS_STATE_V2)); e.ctl.failRead.add(MAIN); },
    loading: (e) => e.put(MAIN, JSON.stringify(V2.EMPTY_PROPLUS_STATE_V2)),
  };
  for (const [kind, setup] of Object.entries(setups)) {
    const e = mkEnv();
    e.put(SRC, 'IMG');
    setup(e);
    const engine = mkEngine(e);
    if (kind !== 'loading') await engine.load();
    engine.setAccess('full');
    e.resetCount();
    for (const r of [await engine.addAttachmentFile(url('a')), await engine.addAttachmentFile(imageReq), await engine.deleteAttachmentFile('x'), await engine.apply(O.buildRemoveAttachmentOp('x'))]) {
      assert.equal(r.ok, false, kind);
    }
    assert.equal(e.ctl.mut, 0, kind);
  }
});

// ─── URL の追加・上限・別の旅行 ────────────────────────────────────────────────────

test('URL の追加（apply）：保存されて再読み込みでも残る。5件目は通り、6件目は止まる（書き込みなし）。別の旅行は数えない', async () => {
  const { e, engine } = await ready('full');
  const max = Limits.attachmentsPerOwner;
  for (let i = 0; i < max; i++) {
    const r = await engine.apply(O.buildSaveUrlOp({ tripId: 1, owner: { type: 'trip' }, draft: { title: `L${i}`, url: `https://example.com/${i}` } }));
    assert.equal(r.ok, true, `${i + 1}件目`);
  }
  assert.equal(savedRows(e).length, max);
  assert.equal(S.attachmentLimitView(engine.getState().data.attachments, 1, { type: 'trip' }).block, 'count');
  e.resetCount();
  const over = await engine.apply(O.buildSaveUrlOp({ tripId: 1, owner: { type: 'trip' }, draft: { title: 'over', url: 'https://example.com/over' } }));
  assert.deepEqual(over, { ok: false, errors: [tJa('proplus.attachments.error.tooManyForOwner', { max })] });
  assert.equal(e.ctl.mut, 0, '止まった追加は書かない');
  const overStore = await engine.addAttachmentFile(url('over2'));
  assert.equal(overStore.ok, false);
  assert.equal(overStore.reason, 'issues');
  assert.equal(e.ctl.mut, 0);
  // 別の旅行は別に数える
  const t2 = await engine.apply(O.buildSaveUrlOp({ tripId: 2, owner: { type: 'trip' }, draft: { title: 'trip2', url: 'https://example.com/t2' } }));
  assert.equal(t2.ok, true);
  assert.equal(S.attachmentLimitView(engine.getState().data.attachments, 2, { type: 'trip' }).count, 1);
  assert.equal(S.attachmentLimitView(engine.getState().data.attachments, 1, { type: 'trip' }).count, max);
  // 一覧は旅行ごと
  assert.equal(S.buildAttachmentRows(engine.getState().data, 1, { type: 'trip' }).length, max);
  assert.deepEqual(S.buildAttachmentRows(engine.getState().data, 2, { type: 'trip' }).map((r) => r.attachment.title), ['trip2']);
  // 開き直しても同じ（版 2 のファイルに保存されている）
  const again = mkEngine(e, { idPrefix: 'again' });
  await again.load();
  assert.equal(again.getState().data.attachments.length, max + 1);
  // 1つ消すと、また足せる
  const gone = await engine.deleteAttachmentFile(engine.getState().data.attachments[0].id);
  assert.equal(gone.ok, true);
  assert.equal((await engine.addAttachmentFile(url('again'))).ok, true);
});

test('別の旅行の添付：id で消せる（旅行を跨いだ id でも他の旅行の行・ファイルを巻き込まない）', async () => {
  const { e, engine } = await ready('full');
  const a = await engine.addAttachmentFile(imageReq);
  const t2 = await engine.addAttachmentFile({ ...imageReq, tripId: 2, title: 'T2' });
  assert.equal(a.ok && t2.ok, true);
  assert.equal(attFiles(e).length, 2);
  const del = await engine.deleteAttachmentFile(t2.value.id);
  assert.equal(del.ok, true);
  assert.deepEqual(liveRows(engine).map((r) => r.tripId), [1]);
  assert.deepEqual(attFiles(e), [`${ATT}${a.value.id}.png`], '消えたのは指した添付のファイルだけ');
  const nf = await engine.deleteAttachmentFile('nope');
  assert.deepEqual([nf.ok, nf.reason], [false, 'issues']);
  const nf2 = await engine.apply(O.buildRemoveAttachmentOp('nope'));
  assert.deepEqual(nf2, { ok: false, errors: [tJa('proplus.attachments.error.notFound')] });
});

// ─── 画像の追加：上限・失敗 ────────────────────────────────────────────────────────

test('画像の追加：1つの大きさ（ちょうど10MB は通り、1バイト超は写す前に止まる）。写した後の実際の大きさが優先される（選んだ側の申告が小さくても）', async () => {
  const { e, engine } = await ready('full');
  const per = Limits.imageMaxBytes;
  const big = await imageAdd(engine, { pick: async () => ({ canceled: false, assets: [{ uri: SRC, mimeType: 'image/png', fileSize: per + 1 }] }) });
  assert.deepEqual(big, { ok: false, errors: [tJa('proplus.attachments.error.fileTooLarge', { maxMb: per / (1024 * 1024) })] });
  assert.equal(e.ctl.mut, 0, '申告で分かる上限超えは写さない');
  assert.deepEqual(attFiles(e), []);
  const exact = await imageAdd(engine, { pick: async () => ({ canceled: false, assets: [{ uri: SRC, mimeType: 'image/png', fileSize: per }] }) });
  assert.deepEqual(exact, { ok: true }, '申告がちょうど上限なら通る（実際は7バイト）');
  assert.equal(liveRows(engine)[0].byteSize, 7, '行には実際の大きさを残す');
  assert.equal(attFiles(e).length, 1);
});

test('画像の追加：写した後で行を足せない（上限・題名）と、写したファイルを消す。上限の理由は辞書の文で返る', async () => {
  const { e, engine } = await ready('full');
  for (let i = 0; i < Limits.attachmentsPerOwner; i++) assert.equal((await engine.addAttachmentFile(url(`u${i}`))).ok, true);
  e.resetCount();
  const r = await imageAdd(engine);
  assert.deepEqual(r, { ok: false, errors: [tJa('proplus.attachments.error.tooManyForOwner', { max: Limits.attachmentsPerOwner })] });
  assert.deepEqual(attFiles(e), [], '置いていない（または消した）');
  assert.equal(e.files.has(SRC), true, '選んだ元のファイルには触れない');
});

test('画像の追加：置く・保存の全ての書き込みの位置での失敗（throw）で、返り値・行・ファイルが一致する。失敗は画面へ理由の文を返し、成功＝行もファイルもある', async () => {
  const dry = await ready('full');
  assert.equal((await imageAdd(dry.engine)).ok, true);
  const total = dry.e.ctl.mut;
  assert.ok(total >= 3, `置く・保存の書き込みが数回ある: ${total}`);
  let failed = 0;
  let settled = 0;
  for (let n = 1; n <= total; n++) {
    const { e, engine } = await ready('full');
    e.ctl.crashAt = { n, mode: 'throw' };
    const r = await imageAdd(engine);
    const files = attFiles(e);
    if (r.ok) {
      settled++;
      assert.equal(files.length, 1, `n=${n}: ${e.ctl.log.join(' | ')}`);
      assert.equal(liveRows(engine).length, 1, `n=${n}`);
      continue;
    }
    failed++;
    assert.ok(r.errors.length > 0 && r.errors.every((m) => m !== ''), `n=${n}: 失敗には理由の文がある`);
    assert.deepEqual(files, [], `n=${n}: 失敗ならファイルも .part も残さない: ${e.ctl.log.join(' | ')}`);
    assert.equal(liveRows(engine).length, 0, `n=${n}`);
    assert.equal(engine.getState().saveUnknown, false, `n=${n}: 保存の結果は確かに失敗`);
  }
  assert.equal(failed + settled, total);
  assert.ok(failed >= 1);
});

test('画像の追加：置いた後の行の保存だけが失敗（コピーは成功）→ 置いたファイルを消す。コピーが失敗 → .part を残さない。どちらも次の追加が普通に通る', async () => {
  // コピーの失敗
  const a = await ready('full');
  a.e.ctl.crashAt = { n: 1, mode: 'throw' };
  // 1番目の書き込みがコピーとは限らないので、コピーを直接失敗させる
  a.e.ctl.crashAt = null;
  const realCopy = a.e.io.copy;
  a.e.io.copy = async () => { throw new Error('EIO copy'); };
  const r1 = await imageAdd(a.engine);
  assert.equal(r1.ok, false);
  assert.ok(r1.errors.length > 0);
  assert.deepEqual(attFiles(a.e), []);
  assert.equal(liveRows(a.engine).length, 0);
  a.e.io.copy = realCopy;
  assert.equal((await imageAdd(a.engine)).ok, true, '失敗の後も追加できる（門が戻っている）');
  // 行の保存の失敗：保存の tmp への書き込みで落とす
  const b = await ready('full');
  const realWrite = b.e.io.writeText;
  b.e.io.writeText = async (p, t) => { if (p === L.v2.tmp) throw new Error('EIO write'); return realWrite(p, t); };
  const r2 = await imageAdd(b.engine);
  assert.equal(r2.ok, false);
  assert.deepEqual(attFiles(b.e), [], '置いたファイルを消した');
  assert.equal(liveRows(b.engine).length, 0);
  assert.equal(b.engine.getState().saveUnknown, false);
  b.e.io.writeText = realWrite;
  assert.equal((await imageAdd(b.engine)).ok, true);
  assert.equal(attFiles(b.e).length, 1);
});

// ─── 落ちた後の次の起動 ────────────────────────────────────────────────────────────

test('画像の追加の途中で落ちる（5つの落とし方 × 全ての書き込みの位置）→ 次の起動：読み込みが ok・行があるならファイルもある・24時間後の掃除でファイルの孤児と .part が消える', async () => {
  const dry = await ready('full');
  await imageAdd(dry.engine);
  const total = dry.e.ctl.mut;
  let cases = 0;
  let withRow = 0;
  let recovered = 0;
  for (const mode of CRASH_MODES) for (let n = 1; n <= total; n++) {
    const { e, engine } = await ready('full');
    e.ctl.crashAt = { n, mode };
    await imageAdd(engine).catch(() => null);
    e.revive();
    // 次の起動：新しい engine
    const next = mkEngine(e, { idPrefix: 'next' });
    await next.load();
    next.setAccess('full');
    const label = `${mode}/n=${n}: ${e.ctl.log.join(' | ')}`;
    assert.equal(next.getState().loadStatus.status, 'ok', label);
    const rows = liveRows(next);
    // 行があるならファイルがある（行は置いた後で保存するため）
    for (const row of rows) assert.ok(e.files.has(abs(row.relPath)), `${label}: 行のファイルがある`);
    if (rows.length > 0) withRow++;
    // 24時間後の掃除：出所が版 2 の本体なら、行に無いファイル（置いただけ・.part）が消え、行のファイルは残る。
    // 一時・控えから復旧した起動は、古いかもしれない状態を正として消さない（掃除は動かない）
    e.ctl.nowMs = NOW + 25 * HOUR;
    e.ctl.crashAt = null;
    const c = await next.runCleanup({ force: true });
    if (next.getState().source === 'v2') {
      assert.equal(c.ran, true, label);
      assert.deepEqual(attFiles(e), rows.map((row) => abs(row.relPath)).sort(), `${label}: 掃除の後は行とファイルが1対1`);
    } else {
      assert.deepEqual(c, { ran: false, removed: [] }, `${label}: 復旧した起動は掃除しない`);
      recovered++;
    }
    // 次の追加が通る（本体を書き直す）→ その次の起動は版 2 の本体から読み、掃除で行とファイルが1対1になる
    const again = await imageAdd(next);
    assert.equal(again.ok, true, label);
    const third = mkEngine(e, { idPrefix: 'third' });
    await third.load();
    third.setAccess('full');
    assert.equal(third.getState().source, 'v2', label);
    e.ctl.nowMs += 25 * HOUR;
    assert.equal((await third.runCleanup({ force: true })).ran, true, label);
    assert.deepEqual(attFiles(e), liveRows(third).map((row) => abs(row.relPath)).sort(), `${label}: 2回目の起動の掃除の後は行とファイルが1対1`);
    cases++;
  }
  assert.equal(cases, CRASH_MODES.length * total);
  assert.ok(withRow >= 1, '保存まで進んだ位置もある');
  assert.ok(recovered >= 1, '一時・控えから復旧する位置もある');
});

// ─── 削除 ─────────────────────────────────────────────────────────────────────────

test('削除（apply の道）：論理削除して保存 → 保存できた後でファイルを消す。保存の失敗ではファイルも行も残る。ファイルが消せなくても行は戻さず ok', async () => {
  const { e, engine } = await ready('full');
  const add = await engine.addAttachmentFile(imageReq);
  const id = add.value.id;
  const file = `${ATT}${id}.png`;
  // 保存の失敗
  e.resetCount();
  e.ctl.crashAt = { n: 2, mode: 'throw' };
  const bad = await engine.apply(O.buildRemoveAttachmentOp(id));
  assert.equal(bad.ok, false);
  assert.equal(e.files.has(file), true, '保存に失敗したらファイルを消さない');
  assert.equal(liveRows(engine).length, 1);
  // ファイルが消せない
  const realRemove = e.io.remove;
  e.io.remove = async (p) => { if (p.startsWith(ATT)) throw new Error('EIO'); return realRemove(p); };
  e.resetCount();
  const ok = await engine.apply(O.buildRemoveAttachmentOp(id));
  assert.equal(ok.ok, true);
  assert.equal(liveRows(engine).length, 0, '行は戻さない');
  assert.notEqual(savedRows(e)[0].deletedAt, null, '論理削除が保存されている');
  assert.equal(e.files.has(file), true, 'ファイルは残る');
  // 次の掃除（24時間後）で消える
  e.io.remove = realRemove;
  e.ctl.nowMs = NOW + 25 * HOUR;
  const c = await engine.runCleanup({ force: true });
  assert.deepEqual(c.removed, [`attachments/${id}.png`]);
  assert.equal(e.files.has(file), false);
  // 24時間以内の掃除は消さない（追加の途中かもしれない）
  const again = await engine.addAttachmentFile(imageReq);
  e.ctl.nowMs += 1000;
  assert.equal(await engine.deleteAttachmentFile(again.value.id).then((r) => r.ok), true);
});

test('削除：URL の添付はファイルを消さない（他の添付のファイルを消さない）。削除済みの添付は一覧・数・合計に入らない', async () => {
  const { e, engine } = await ready('full');
  const img = await engine.addAttachmentFile(imageReq);
  const u = await engine.addAttachmentFile(url('L'));
  e.resetCount();
  assert.equal((await engine.deleteAttachmentFile(u.value.id)).ok, true);
  assert.equal(e.ctl.log.some((l) => l.startsWith(`remove ${ATT}`)), false);
  assert.equal(e.files.has(`${ATT}${img.value.id}.png`), true);
  assert.equal((await engine.deleteAttachmentFile(img.value.id)).ok, true);
  assert.equal(S.countLiveAttachments(engine.getState().data), 0);
  assert.equal(S.attachmentLimitView(engine.getState().data.attachments, 1, { type: 'trip' }).count, 0);
  assert.deepEqual(S.buildAttachmentRows(engine.getState().data, 1, { type: 'trip' }), []);
});

// ─── 掃除と追加の同時（deliverable 8：更新日時に頼らない） ──────────────────────────────

test('掃除：追加の途中のファイルは、更新日時が古くても消さない（掃除は追加と同じ直列の列に載り、追加が終わってから動く）', async () => {
  const { e, engine } = await ready('full');
  // 偽のファイルの層：コピーは元の更新日時を引き継ぐ（実機でそうなるかは未確認。そうなっても守れることを示す）。.part から本来の場所への移動の所で止める
  const realCopy = e.io.copy;
  e.io.copy = async (from, to) => {
    await realCopy(from, to);
    e.files.set(to, { ...e.files.get(to), mtimeMs: OLD });
  };
  const realMove = e.io.move;
  let reached;
  const reachedP = new Promise((r) => { reached = r; });
  let release;
  const gate = new Promise((r) => { release = r; });
  let held = false;
  e.io.move = async (from, to) => {
    if (!held && from.startsWith(ATT) && from.endsWith('.part')) {
      held = true;
      reached();
      await gate;
    }
    return realMove(from, to);
  };
  const addP = engine.addAttachmentFile(imageReq);
  await reachedP;
  // この時点：.part があり、更新日時は24時間よりずっと前（掃除の対象の見かけ）
  const partKey = attFiles(e).find((k) => k.endsWith('.part'));
  assert.ok(partKey, '追加の途中の .part がある');
  assert.equal(e.files.get(partKey).mtimeMs, OLD);
  let cleaned = false;
  const cleanP = engine.runCleanup({ force: true }).then((r) => { cleaned = true; return r; });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(cleaned, false, '掃除は追加が終わるまで待つ（直列の列）');
  assert.equal(e.files.has(partKey), true, '途中のファイルはまだある');
  release();
  const [added, cleanR] = await Promise.all([addP, cleanP]);
  assert.equal(added.ok, true, '追加は壊れず成功する');
  assert.equal(cleanR.ran, true);
  assert.deepEqual(cleanR.removed, [], '追加した添付のファイルは、行があるので消さない');
  assert.deepEqual(attFiles(e), [`${ATT}${added.value.id}.png`]);
  assert.equal(liveRows(engine).length, 1);
});

test('掃除と追加の逆の順：掃除が先に始まっていれば（消す途中）、追加はその後で動く。掃除が追加のファイルを消さない', async () => {
  const { e, engine } = await ready('full');
  e.put(`${ATT}orphan.png`, 'o', OLD);
  const realRemove = e.io.remove;
  let reached;
  const reachedP = new Promise((r) => { reached = r; });
  let release;
  const gate = new Promise((r) => { release = r; });
  e.io.remove = async (p) => {
    if (p === `${ATT}orphan.png`) {
      reached();
      await gate;
    }
    return realRemove(p);
  };
  const cleanP = engine.runCleanup({ force: true });
  await reachedP;
  let added = false;
  const addP = engine.addAttachmentFile(imageReq).then((r) => { added = true; return r; });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(added, false, '追加は掃除が終わるまで待つ');
  release();
  const [cleanR, addR] = await Promise.all([cleanP, addP]);
  assert.deepEqual(cleanR.removed, ['attachments/orphan.png']);
  assert.equal(addR.ok, true);
  assert.deepEqual(attFiles(e), [`${ATT}${addR.value.id}.png`]);
});

test('掃除：行が無い古いファイル（.part・孤児）は消し、更新日時が新しい・読めないファイルは残す（既存の猶予は残したまま）', async () => {
  const { e, engine } = await ready('full');
  e.put(`${ATT}old.png`, 'o', OLD);
  e.put(`${ATT}old.png.part`, 'p', OLD);
  e.put(`${ATT}fresh.png`, 'f', NOW - 1 * HOUR);
  e.put(`${ATT}nomtime.png`, 'n', null);
  const r = await engine.runCleanup({ force: true });
  assert.deepEqual(r.removed.sort(), ['attachments/old.png', 'attachments/old.png.part']);
  assert.deepEqual(attFiles(e), [`${ATT}fresh.png`, `${ATT}nomtime.png`]);
});

test('画像の追加（持ち主つき）：写真を選んでいる間に予定が消えたら、行もファイルも残さず「付ける先が見つかりません」（旅行の添付にしない）。消えなければその予定に付く', async () => {
  // PP-07：engine は変えていない。持ち主の依頼が、そのまま core の持ち主の検査を通る事を見る
  const EVENT = { id: 'e1', tripId: 1, kind: 'other', title: '夕食', startsLocal: '2026-12-01', endsLocal: null, tz: 'Asia/Tokyo', endsTz: null, placeId: null, memo: '', createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z', deletedAt: null };
  const owner = { type: 'event', id: 'e1' };
  const picked = { canceled: false, assets: [{ uri: SRC, mimeType: 'image/png', fileSize: 7 }] };

  const kept = await ready('full', { ...V2.EMPTY_PROPLUS_STATE_V2, events: [EVENT] });
  assert.deepEqual(await imageAdd(kept.engine, {}, owner), { ok: true });
  assert.deepEqual(liveRows(kept.engine).map((a) => a.owner), [owner]);
  assert.equal(attFiles(kept.e).length, 1);

  const { e, engine } = await ready('full', { ...V2.EMPTY_PROPLUS_STATE_V2, events: [EVENT] });
  const pick = async () => {
    const gone = await engine.apply((s) => ({ ok: true, state: { ...s, events: [{ ...s.events[0], deletedAt: '2026-11-02T00:00:00.000Z' }] }, value: null }));
    assert.equal(gone.ok, true, '前提：選んでいる間に予定を消せた');
    return picked;
  };
  assert.deepEqual(await imageAdd(engine, { pick }, owner), { ok: false, errors: [tJa('proplus.attachments.error.ownerNotFound')] });
  assert.deepEqual(engine.getState().data.attachments, []);
  assert.deepEqual(attFiles(e), []);
});
