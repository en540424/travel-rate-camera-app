/**
 * Pro+ の添付のファイルの操作（W-13・INV-17）。パスの検査・置く手順（.part）・消す前の検査・一覧。偽のファイル（`proplus-fake-io.mjs`）の上で確かめる。
 */
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

register('./ts-resolve-hook.mjs', import.meta.url);
const A = await import('./attachment-files.ts');
const C = await import('./proplus-storage-core.ts');
const { createFakeEnv, CRASH_MODES } = await import('./proplus-fake-io.mjs');

const L = C.makeNativeLayout('file:///doc/');
const ATT = L.attachmentsDir;

test('normalizeUriPath：. .. // を畳む。\\ ・% ・制御文字・根より上へ出る .. は null', () => {
  assert.equal(A.normalizeUriPath('file:///doc/proplus/./attachments//a.png'), 'file:///doc/proplus/attachments/a.png');
  assert.equal(A.normalizeUriPath('file:///doc/proplus/x/../attachments/a.png'), 'file:///doc/proplus/attachments/a.png');
  for (const bad of ['', 'file:///doc/a\\b', 'file:///doc/%2e%2e/x', 'file:///doc/a\u0000b', 'file:///../x', '/../x', '..']) assert.equal(A.normalizeUriPath(bad), null, JSON.stringify(bad));
});

test('resolveAttachmentAbsPath：attachments/<名前> の1つのファイルだけ。他は全部 null', () => {
  assert.equal(A.resolveAttachmentAbsPath(L, 'attachments/a1.png'), `${ATT}a1.png`);
  assert.equal(A.resolveAttachmentAbsPath(L, 'attachments/a1.png.part'), `${ATT}a1.png.part`);
  const bad = [
    'attachments/', 'attachments//', 'attachments/.', 'attachments/..', 'attachments/../x', 'attachments/../../SQLite/travelrate.db',
    '../attachments/a.png', '..', '', '/doc/proplus/attachments/a.png', 'file:///doc/proplus/attachments/a.png', 'attachments/a/b.png', 'attachments/a\\b.png',
    'attachments/%2e%2e', 'attachments/a%2fb', 'a.png', 'attachment/a.png', 'ATTACHMENTS/a.png', null, undefined, 5, {},
  ];
  for (const rel of bad) assert.equal(A.resolveAttachmentAbsPath(L, rel), null, JSON.stringify(rel));
});

test('基準のフォルダが proplus/attachments/ でない配置（Web の空文字・別の場所・.. を含む）では、全部 null（消さない・置かない）', () => {
  for (const dir of ['', 'file:///doc/', 'file:///doc/proplus/', 'file:///doc/proplus/attachments', 'file:///doc/proplus/attachments/../', 'file:///doc/photos/']) {
    const layout = { ...L, attachmentsDir: dir };
    assert.equal(A.attachmentsAvailable(layout), false, dir);
    assert.equal(A.resolveAttachmentAbsPath(layout, 'attachments/a.png'), null, dir);
  }
  assert.equal(A.attachmentsAvailable(L), true);
});

test('removeAttachmentFile：外れるパスは rejected で何も呼ばない。ファイルが無くても removed。削除が失敗しても投げず failed', async () => {
  const e = createFakeEnv();
  e.put(`${ATT}a.png`, 'x');
  e.put('file:///doc/SQLite/travelrate.db', 'DB');
  e.resetCount();
  for (const rel of ['attachments/../../SQLite/travelrate.db', '../x', 'attachments/', 'attachments/.', null]) assert.equal(await A.removeAttachmentFile(e.io, L, rel), 'rejected', String(rel));
  assert.equal(e.ctl.mut, 0);
  assert.equal(await A.removeAttachmentFile(e.io, { ...L, attachmentsDir: '' }, 'attachments/a.png'), 'rejected');
  assert.equal(await A.removeAttachmentFile(e.io, L, 'attachments/none.png'), 'removed');
  assert.equal(await A.removeAttachmentFile(e.io, L, 'attachments/a.png'), 'removed');
  assert.equal(e.files.has(`${ATT}a.png`), false);
  assert.equal(e.files.get('file:///doc/SQLite/travelrate.db').text, 'DB');
  e.ctl.crashAt = { n: e.ctl.mut + 1, mode: 'throw' };
  e.put(`${ATT}b.png`, 'x');
  assert.equal(await A.removeAttachmentFile(e.io, L, 'attachments/b.png'), 'failed');
  assert.equal(e.files.has(`${ATT}b.png`), true);
});

test('placeAttachmentFile：<名前>.part へ写し → 大きさを確かめ → 本体の名前へ移す。.part は残らない・大きさを返す', async () => {
  const e = createFakeEnv();
  e.put('file:///picked/x.png', 'IMGDATA');
  e.resetCount();
  const r = await A.placeAttachmentFile(e.io, L, 'file:///picked/x.png', 'attachments/a1.png');
  assert.deepEqual(r, { byteSize: 7 });
  assert.deepEqual(e.ctl.log, [`mkdir ${ATT}`, `copy file:///picked/x.png -> ${ATT}a1.png.part`, `move ${ATT}a1.png.part -> ${ATT}a1.png`]);
  assert.deepEqual([...e.files.keys()].filter((k) => k.startsWith(ATT)), [`${ATT}a1.png`]);
  assert.equal(e.files.get('file:///picked/x.png').text, 'IMGDATA'); // 元のファイルは触らない
});

test('placeAttachmentFile：同じ名前が既にあれば上書きせず投げる／空のファイル・外れるパスは投げて .part を残さない', async () => {
  const e = createFakeEnv();
  e.put('file:///picked/x.png', 'IMG');
  e.put('file:///picked/empty.png', '');
  e.put(`${ATT}a1.png`, 'EXISTING');
  await assert.rejects(() => A.placeAttachmentFile(e.io, L, 'file:///picked/x.png', 'attachments/a1.png'));
  assert.equal(e.files.get(`${ATT}a1.png`).text, 'EXISTING');
  await assert.rejects(() => A.placeAttachmentFile(e.io, L, 'file:///picked/empty.png', 'attachments/a2.png'));
  assert.deepEqual([...e.files.keys()].filter((k) => k.startsWith(ATT)), [`${ATT}a1.png`]);
  e.resetCount();
  await assert.rejects(() => A.placeAttachmentFile(e.io, L, 'file:///picked/x.png', 'attachments/../../SQLite/x.db'));
  await assert.rejects(() => A.placeAttachmentFile(e.io, { ...L, attachmentsDir: '' }, 'file:///picked/x.png', 'attachments/a3.png'));
  assert.equal(e.ctl.mut, 0);
});

test('置く手順のどこで（落ちずに）失敗しても、置きかけのファイルは残らない／落とした時は残るのは .part だけ（掃除の対象）で本体の名前のファイルは出来ない', async () => {
  const dry = createFakeEnv();
  dry.put('file:///picked/x.png', 'IMGDATA');
  dry.resetCount();
  await A.placeAttachmentFile(dry.io, L, 'file:///picked/x.png', 'attachments/a1.png');
  const total = dry.ctl.mut;
  let cases = 0;
  for (let n = 1; n <= total; n++) {
    for (const mode of CRASH_MODES) {
      const e = createFakeEnv();
      e.put('file:///picked/x.png', 'IMGDATA');
      e.resetCount();
      e.ctl.crashAt = { n, mode };
      try {
        await A.placeAttachmentFile(e.io, L, 'file:///picked/x.png', 'attachments/a1.png');
      } catch {
        // 失敗・落ちた
      }
      e.revive();
      cases++;
      const left = [...e.files.keys()].filter((k) => k.startsWith(ATT));
      if (mode === 'throw') assert.deepEqual(left, [], `n=${n}`);
      else for (const k of left) assert.ok(k === `${ATT}a1.png.part` || (k === `${ATT}a1.png` && e.files.get(k).text === 'IMGDATA'), `n=${n} ${mode} ${k}`);
      assert.equal(e.files.get('file:///picked/x.png').text, 'IMGDATA');
    }
  }
  assert.equal(cases, total * CRASH_MODES.length);
});

test('listAttachmentFiles：attachments/ の直下のファイルだけ（ミリ秒の更新日時・読めなければ null）。フォルダ・attachments の外・v2 の本体は入らない', async () => {
  const e = createFakeEnv();
  e.put(`${ATT}a.png`, 'x', 1_700_000_000_000);
  e.put(`${ATT}b.pdf.part`, 'x', 1_700_000_100_000);
  e.put(`${ATT}c.png`, 'x', null);
  e.put(`${ATT}sub/deep.png`, 'x', 1);
  e.put(L.v2.main, '{}');
  e.put(L.v1.main, '{}');
  e.put('file:///doc/photos/p.jpg', 'x');
  const out = await A.listAttachmentFiles(e.io, L);
  assert.deepEqual(out.sort((x, y) => x.relPath.localeCompare(y.relPath)), [
    { relPath: 'attachments/a.png', modifiedAtMs: 1_700_000_000_000 },
    { relPath: 'attachments/b.pdf.part', modifiedAtMs: 1_700_000_100_000 },
    { relPath: 'attachments/c.png', modifiedAtMs: null },
  ]);
  assert.deepEqual(await A.listAttachmentFiles(e.io, { ...L, attachmentsDir: '' }), []);
  assert.equal(e.ctl.mut, 0);
});
