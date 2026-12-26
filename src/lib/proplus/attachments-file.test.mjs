/**
 * PP-07 添付の PDF・ファイル：判断（`attachments-file-core.ts`）と、本物の engine・偽のファイルの上の「選ぶ → 追加」。
 * 見る事：種類の全組・名前の変な形・上限の境目・途中の失敗の後に「行の無いファイル・ファイルの無い行・cache の残り」が 0・人の元のファイルを消さない。
 */
/* global Buffer */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { load } from '../../../tools/test-helpers/mini-render.mjs';
import { Limits, V2 } from './proplus-v2-fixtures.mjs';

const E = await import('./proplus-engine-core.ts');
const C = await import('./proplus-storage-core.ts');
const F = await import('./attachments-file-core.ts');
const S = await import('./attachments-screen-core.ts');
const Q = await import('./search-screen-core.ts');
const { createFakeEnv, CRASH_MODES } = await import('./proplus-fake-io.mjs');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator } = await import('../../i18n/i18n-core.ts');

const t = createTranslator(DICTIONARIES, 'ja');
const L = C.makeNativeLayout('file:///doc/');
const CACHE = 'file:///cache/';
const COPIES = `${CACHE}DocumentPicker/`;
const ORIGINAL = 'file:///user/original.pdf';
const MAX = Limits.fileMaxBytes;
const maxMb = MAX / (1024 * 1024);
const PDF = '%PDF-1.7 body';

/** 偽の端末：部品は選ぶたびに `cache` へ写しを作る */
async function world(pickOf = {}, preload = V2.EMPTY_PROPLUS_STATE_V2) {
  const e = createFakeEnv();
  e.put(L.v2.main, JSON.stringify(preload));
  e.put(ORIGINAL, PDF);
  let n = 0;
  let ids = 0;
  const engine = E.createProPlusEngine({
    io: e.io, kv: e.kv, layout: L, attachmentsEnabled: true, now: () => new Date(e.ctl.nowMs), newId: () => `att-${++ids}`, getT: () => t,
    hooks: { removeProcessedOps: async () => {}, cancelNotifications: async () => {}, replaceProjection: async () => {}, clearWatchData: async () => {} },
  });
  await engine.load();
  engine.setAccess('full');
  const w = { e, engine, next: { name: 'チケット.pdf', text: PDF, size: undefined, mimeType: 'application/pdf', ...pickOf }, removed: [] };
  w.port = {
    cacheDirectory: CACHE,
    async pick() {
      const x = w.next;
      const uri = `${COPIES}copy-${++n}.pdf`;
      if (x.gone !== true) e.put(uri, x.text);
      if (x.throws) throw new Error('copy failed');
      return { canceled: false, assets: [{ uri, name: x.name, size: x.size ?? x.text.length, mimeType: x.mimeType }] };
    },
    async stat(uri) {
      if (w.next.folder) return { isDirectory: true, size: 64 };
      const st = await e.io.stat(uri);
      return st && { isDirectory: st.isDirectory, size: w.next.actual ?? st.size };
    },
    async readHeadBase64(uri) {
      if (w.next.headThrows) throw new Error('EIO');
      return Buffer.from(e.files.get(uri).text.slice(0, F.PDF_HEAD_LENGTH)).toString('base64');
    },
    async remove(uri) {
      w.removed.push(uri);
      e.files.delete(uri);
    },
    list: (dir) => e.io.listDir(dir),
  };
  w.keeper = F.createCopyKeeper(w.port);
  w.pick = () => F.runFilePick(w.port, w.keeper, t);
  w.add = (file, args = {}, add = (r) => engine.addAttachmentFile(r)) => F.runFileAdd({ stat: w.port.stat, add }, file, { tripId: 1, owner: { type: 'trip' }, title: file.title, ...args }, t);
  return w;
}

const copies = (e) => [...e.files.keys()].filter((k) => k.startsWith(COPIES));
const attFiles = (e) => [...e.files.keys()].filter((k) => k.startsWith(L.attachmentsDir)).sort();
const live = (engine) => engine.getState().data.attachments.filter((a) => a.deletedAt === null);

// ─── 種類 ─────────────────────────────────────────────────────────────────────────

test('種類は中身の頭で決める（名前・申告の全組）。PDF の頭なら pdf・ほかは file', () => {
  const head = (s) => Buffer.from(s.slice(0, 5)).toString('base64');
  assert.equal(head('%PDF-'), F.PDF_HEAD_BASE64);
  for (const name of ['a.pdf', 'a.txt', 'a.html', 'a', '']) {
    for (const mime of ['application/pdf', 'text/html', 'Application/PDF', undefined, '']) {
      assert.deepEqual(F.documentKind(head('%PDF-1.4'), name, mime), { kind: 'pdf', ext: 'pdf', mime: 'application/pdf' }, `${name} ${mime}`);
      for (const body of ['<html>', ' %PDF-', '%pdf-', '%PDF', '']) {
        const r = F.documentKind(head(body), name, mime);
        assert.equal(r.kind, 'file', `${name} ${mime} ${body}`);
        assert.equal(r.ext, name.includes('.') ? name.split('.').pop() : '');
        assert.equal(r.mime, mime === undefined || mime === '' || mime.toLowerCase() === 'application/pdf' ? null : mime.toLowerCase());
      }
    }
  }
  assert.equal(F.documentKind(`${F.PDF_HEAD_BASE64}\r\n`, 'x', '').kind, 'pdf', '改行付きの base64（iOS）');
});

test('題名の初めの値：制御文字・向きの制御文字を除く・NFC・80 文字（拡張子を残す）・空なら代わりの名前・絵文字の結合は残す', () => {
  const of = (n) => F.documentTitle(n, 'ファイル');
  assert.equal(of('  予約 確認.pdf  '), '予約 確認.pdf');
  assert.equal(of('a\u0000b\nc\u007f\u009f.pdf'), 'abc.pdf');
  assert.equal(of('invoice\u202Efdp.exe'), 'invoicefdp.exe');
  assert.equal(of('\u200E\u2066x\u2069\uFEFF'), 'x');
  assert.equal(of('か\u3099.pdf'), 'が.pdf');
  for (const empty of ['', '   ', '\u0000\u202E', undefined, null, 5]) assert.equal(of(empty), 'ファイル', String(empty));
  const family = '👨\u200D👩\u200D👧';
  assert.equal(of(family), family);
  const max = Limits.attachmentTitleMax;
  assert.equal(of('a'.repeat(max)), 'a'.repeat(max));
  assert.equal(of('a'.repeat(max + 1)), 'a'.repeat(max));
  const long = of(`${'あ'.repeat(200)}.docx`);
  assert.equal(Array.from(long).length, max);
  assert.ok(long.endsWith('.docx'));
  assert.equal(Array.from(of('😀'.repeat(200))).length, max, 'コードポイントで数える');
});

test('写しの場所：消してよいのは cache の DocumentPicker/ の直下の 1 つだけ', () => {
  const ok = (u) => F.documentCopyPath(CACHE, u);
  assert.equal(ok(`${COPIES}a.pdf`), `${COPIES}a.pdf`);
  assert.equal(ok(`${COPIES}a.%E3%81%82`), `${COPIES}a.%E3%81%82`, '% で書かれた拡張子も消せる');
  // 前置きより長い、よその場所の名前（切り出した残りが 1 段に見える形）
  for (const bad of ['file:///user/documents/the-original-booking-confirmation.pdf', ORIGINAL, CACHE, COPIES, `${CACHE}a.pdf`, `${CACHE}DocumentPickerX/a.pdf`, `${COPIES}d/a.pdf`, `${COPIES}..`, `${COPIES}.`, `${COPIES}%2E%2E`,
    `${COPIES}..%2Fa`, `${COPIES}%2e%2e%2f..`, `${COPIES}a%5Cb`, `${COPIES}../../doc/proplus/proplus-v2.json`, 'content://x/y', undefined, 3]) {
    assert.equal(ok(bad), null, String(bad));
  }
  for (const cache of [null, '', 'file:///cache', 'content:///c/']) assert.equal(F.documentCopyPath(cache, `${COPIES}a.pdf`), null, String(cache));
});

// ─── 選ぶ ─────────────────────────────────────────────────────────────────────────

test('選ぶ：上限ちょうどは通る。超え（申告・実際）・0 バイト・フォルダー・消えた・読めない・選択の失敗は断り、写しを残さない', async () => {
  for (const [label, over, key, params] of [
    ['申告が超え', { size: MAX + 1 }, 'fileTooLarge', { maxMb }],
    ['実際が超え', { actual: MAX + 1 }, 'fileTooLarge', { maxMb }],
    ['0 バイト', { text: '' }, 'fileEmpty'],
    ['フォルダー', { folder: true }, 'fileFolder'],
    ['消えた', { gone: true }, 'fileUnreadable'],
    ['頭が読めない', { headThrows: true }, 'fileUnreadable'],
    ['選択の失敗（途中の写しが残る）', { throws: true }, 'filePickFailed'],
  ]) {
    const w = await world(over);
    assert.deepEqual(await w.pick(), { kind: 'rejected', message: t(`proplus.attachments.error.${key}`, params) }, label);
    assert.deepEqual(copies(w.e), [], label);
    assert.ok(w.e.files.has(ORIGINAL), label);
  }
  for (const over of [{ size: MAX }, { actual: MAX }]) {
    const w = await world(over);
    assert.equal((await w.pick()).kind, 'picked', JSON.stringify(over));
    assert.equal(copies(w.e).length, 1);
  }
  const w = await world();
  w.port.pick = async () => ({ canceled: true, assets: null });
  assert.deepEqual(await w.pick(), { kind: 'canceled' });
  w.port.pick = async () => ({ canceled: false, assets: [] });
  assert.equal((await w.pick()).kind, 'rejected');
});

test('選ぶ：前に残った写しは次の選択で消える。持っている写しは消さない。写しでない URI は消さない', async () => {
  const w = await world();
  w.e.put(`${COPIES}stale.bin`, 'x');
  const first = (await w.pick()).file;
  assert.deepEqual(copies(w.e), [first.uri]);
  w.next = { ...w.next, throws: true };
  await w.pick();
  assert.deepEqual(copies(w.e), [first.uri]);
  await w.keeper.release(ORIGINAL);
  await w.keeper.release(first.uri);
  assert.deepEqual(copies(w.e), []);
  assert.ok(w.e.files.has(ORIGINAL));
  assert.ok(w.removed.every((u) => u.startsWith(COPIES)), w.removed.join());
});

// ─── 追加 ─────────────────────────────────────────────────────────────────────────

test('追加：PDF は pdf・ほかは file で、行・ファイル・大きさ・題名が合う。成功は写しが要らない', async () => {
  for (const [over, kind, ext, mime] of [
    [{}, 'pdf', 'pdf', 'application/pdf'],
    [{ name: 'page.html', text: '<script>', mimeType: 'text/html' }, 'file', 'html', 'text/html'],
    [{ name: 'fake.pdf', text: 'not a pdf', mimeType: 'application/pdf' }, 'file', 'pdf', null],
    [{ name: 'noext', text: 'x', mimeType: 'application/octet-stream' }, 'file', 'bin', 'application/octet-stream'],
  ]) {
    const w = await world(over);
    const { file } = await w.pick();
    assert.deepEqual(await w.add(file), { ok: true, discard: true }, over.name);
    const [row] = live(w.engine);
    assert.deepEqual([row.kind, row.relPath, row.mime, row.byteSize, row.title], [kind, `attachments/att-1.${ext}`, mime, w.next.text.length, w.next.name]);
    assert.deepEqual(attFiles(w.e), [`${L.dir}${row.relPath}`]);
  }
});

test('追加：選んだ後に消えた・engine が失敗した・題名・旅行の合計・数の上限', async () => {
  const gone = await world();
  let { file } = await gone.pick();
  gone.e.files.delete(file.uri);
  assert.deepEqual(await gone.add(file), { ok: false, errors: [t('proplus.attachments.error.fileGone')], discard: true });
  assert.deepEqual([live(gone.engine).length, attFiles(gone.e).length], [0, 0]);

  const title = await world();
  ({ file } = await title.pick());
  assert.deepEqual(await title.add(file, { title: ' ' }), { ok: false, errors: [t('proplus.attachments.error.titleRequired')] }, '直して続けられる（写しは残す）');

  const vanishing = await world();
  ({ file } = await vanishing.pick());
  const r = await vanishing.add(file, {}, async (req) => { vanishing.e.files.delete(req.sourceUri); return vanishing.engine.addAttachmentFile(req); });
  assert.deepEqual(r, { ok: false, errors: [t('proplus.attachments.error.fileGone')], discard: true });

  // 旅行の合計：10MB × 10 で丁度。次の 1 バイトで断り、この写しは使えない
  const big = { ...V2.EMPTY_PROPLUS_STATE_V2, attachments: Array.from({ length: 10 }, (_, i) => ({ id: `s${i}`, tripId: 1, owner: { type: 'event', id: `e${i}` }, kind: 'file', title: 't', relPath: `attachments/s${i}.bin`, url: null, mime: null, byteSize: MAX, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', deletedAt: null })) };
  const full = await world({ actual: MAX }, big);
  ({ file } = await full.pick());
  assert.deepEqual(await full.add(file), { ok: false, errors: [t('proplus.attachments.error.tripTotalTooLarge', { maxMb: Limits.attachmentsPerTripMaxBytes / 1048576 })], discard: true });

  const many = await world();
  for (let i = 0; i < Limits.attachmentsPerOwner; i++) assert.equal((await many.engine.addAttachmentFile({ kind: 'url', tripId: 1, owner: { type: 'trip' }, title: 'u', url: 'https://example.com/' })).ok, true);
  ({ file } = await many.pick());
  assert.deepEqual(await many.add(file), { ok: false, errors: [t('proplus.attachments.error.tooManyForOwner', { max: Limits.attachmentsPerOwner })] });
  assert.deepEqual(attFiles(many.e), []);
});

test('追加：置く・保存の全ての書き込みの位置の失敗で、行とファイルが一致し、写しは片付く', async () => {
  const dry = await world();
  const d = (await dry.pick()).file;
  dry.e.resetCount();
  await dry.add(d);
  const total = dry.e.ctl.mut;
  assert.ok(total >= 3);
  for (let n = 1; n <= total; n++) {
    const w = await world();
    const { file } = await w.pick();
    w.e.resetCount();
    w.e.ctl.crashAt = { n, mode: 'throw' };
    const r = await w.keeper.use(file.uri, () => w.add(file));
    const rows = live(w.engine);
    assert.equal(r.ok, rows.length === 1, `n=${n}`);
    assert.deepEqual(attFiles(w.e).filter((p) => !p.endsWith('.part')), rows.map((a) => `${L.dir}${a.relPath}`), `n=${n}`);
    assert.deepEqual(attFiles(w.e).filter((p) => p.endsWith('.part')), [], `n=${n}`);
    await w.keeper.release(file.uri);
    assert.deepEqual(copies(w.e), [], `n=${n}`);
  }
  assert.ok(CRASH_MODES.includes('throw'));
});

test('写し：追加で使っている間の release は、終わってから消す（engine の列で待つ間に消さない）', async () => {
  const w = await world();
  const { file } = await w.pick();
  let during;
  const r = await w.keeper.use(file.uri, async () => {
    await w.keeper.release(file.uri);
    during = w.e.files.has(file.uri);
    await w.keeper.sweep();
    return w.add(file);
  });
  assert.equal(during, true);
  assert.equal(r.ok, true);
  assert.deepEqual(copies(w.e), []);
  await assert.rejects(() => w.keeper.use(`${COPIES}x`, async () => { throw new Error('boom'); }));
});

// ─── 開く ─────────────────────────────────────────────────────────────────────────

test('開く：在れば共有の窓へ。無い・使えない・失敗は結果で返し、投げない', async () => {
  const shared = [];
  const deps = (o = {}) => ({ exists: async () => true, isAvailable: async () => true, share: async (...a) => { shared.push(a); }, ...o });
  assert.equal(await F.shareAttachmentFile(deps(), 'file:///doc/x.pdf', '題'), 'shared');
  assert.deepEqual(shared, [['file:///doc/x.pdf', '題']]);
  assert.equal(await F.shareAttachmentFile(deps({ exists: async () => false }), 'u', 't'), 'missing');
  assert.equal(await F.shareAttachmentFile(deps({ isAvailable: async () => false }), 'u', 't'), 'failed');
  assert.equal(await F.shareAttachmentFile(deps({ share: async () => { throw new Error('x'); } }), 'u', 't'), 'failed');
  assert.equal(shared.length, 1);
});

// ─── 画面の決め ───────────────────────────────────────────────────────────────────

test('追加の種類・部品の出し分け・詳細の開く先・検索の行の補足', () => {
  assert.equal(S.parseAddMode('file', true), 'file');
  assert.equal(S.parseAddMode('file'), 'image', '部品が無ければ画像（今と同じ）');
  assert.equal(S.parseAddMode('url', true), 'url');
  const base = { mode: 'file', editable: true, busy: false, draft: { title: 't', url: '' }, block: null };
  const c = (o) => S.attachmentAddControls({ ...base, ...o });
  assert.deepEqual([c({}).saveEnabled, c({}).pickEnabled], [false, true]);
  assert.equal(c({ picked: true }).saveEnabled, true);
  assert.equal(c({ picked: true, draft: { title: '', url: '' } }).saveEnabled, false);
  for (const o of [{ editable: false }, { busy: true }, { block: 'count' }]) assert.deepEqual([c({ ...o, picked: true }).saveEnabled, c(o).pickEnabled], [false, false], JSON.stringify(o));
  assert.equal(S.attachmentFileMaxMb(), maxMb);
  const att = (kind, over = {}) => ({ id: kind, tripId: 1, owner: { type: 'trip' }, kind, title: `需要 ${kind}`, relPath: kind === 'url' ? null : `attachments/${kind}.x`, url: kind === 'url' ? 'https://example.com/' : null, mime: null, byteSize: kind === 'url' ? null : 1.5 * 1048576, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', deletedAt: null, ...over });
  const detail = (a) => S.buildAttachmentDetail(a, S.ATTACHMENT_ACTIONS_NONE);
  assert.deepEqual(['image', 'pdf', 'file', 'url'].map((k) => detail(att(k)).fileRelPath), [null, 'attachments/pdf.x', 'attachments/file.x', null]);
  assert.equal(detail(att('file', { relPath: '../x' })).fileRelPath, null);
  assert.equal(detail(att('file')).imageRelPath, null, 'ファイルはアプリの中で描かない');

  const view = Q.buildSearchView({ state: { ...V2.EMPTY_PROPLUS_STATE_V2, attachments: ['image', 'pdf', 'file', 'url'].map((k) => att(k)) }, term: '需要', names: { status: 'ready', trips: [{ id: 1, name: 'P' }] }, history: { status: 'idle' }, language: 'ja', nowMs: 0 });
  const facts = Object.fromEntries(view.groups.find((g) => g.kind === 'attachments').rows.map((row) => [row.key, Q.factText(row.fact, t, { deviceTz: 'Asia/Tokyo', timeOf: () => '', numberText: (n) => n.replace('.', ',') })]));
  const line = (kind) => t('proplus.ui.listJoin', { a: t(`proplus.attachments.kind.${kind}`), b: t('proplus.attachments.row.size', { mb: '1,5' }) });
  assert.deepEqual(facts, { 'attachments:image': null, 'attachments:pdf': line('pdf'), 'attachments:file': line('file'), 'attachments:url': null });
});

// ─── 部品の有無 ───────────────────────────────────────────────────────────────────

test('部品が無い（今の開発用アプリ・Web）時は null で、部品の JS を読まない', () => {
  for (const [os, present, want] of [['ios', false, false], ['web', true, false], ['ios', true, true], ['android', true, true]]) {
    const read = [];
    const stubs = {
      expo: { requireOptionalNativeModule: (name) => { assert.equal(name, 'ExpoDocumentPicker'); return present ? {} : null; } },
      'react-native': { Platform: { OS: os } },
      './attachments-file-core': F,
    };
    for (const name of ['expo-document-picker', 'expo-file-system/legacy']) Object.defineProperty(stubs, name, { enumerable: true, get: () => { read.push(name); return { cacheDirectory: CACHE }; } });
    const bridge = load('lib/proplus/document-picker-bridge.ts', stubs).documentPickerBridge();
    assert.equal(bridge !== null, want, `${os} ${present}`);
    assert.equal(read.length > 0, want, `${os} ${present}`);
  }
});
