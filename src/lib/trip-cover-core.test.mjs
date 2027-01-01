/** 旅行の表紙を選ぶ・保存する流れ（`trip-cover-core.ts`） */
import { deepEqual, equal, match, notEqual, ok } from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

globalThis.__DEV__ = false;
register('./proplus/ts-resolve-hook.mjs', import.meta.url);
const C = await import('./trip-cover-core.ts');
const { PROPLUS_LIMITS } = await import('../config/proplus-limits.ts');
const { isPhotoFileName } = await import('./hard-delete/marker-core.ts');

const quiet = async (job) => {
  const warn = console.warn;
  console.warn = () => {};
  try {
    return await job();
  } finally {
    console.warn = warn;
  }
};

// ─── 選ぶ ────────────────────────────────────────────────

const ASSET = { uri: 'file:///cache/a.jpg', width: 4032, height: 3024, mimeType: 'image/jpeg', fileName: 'a.jpg', fileSize: 1000 };
const pickWith = (over = {}) => C.pickCoverPhoto({
  pick: async () => ({ canceled: false, assets: [ASSET] }),
  shrink: async () => null,
  size: async () => 1000,
  dropCopy: async () => {},
  ...over,
});
const PICK_FAILED = { kind: 'failed', error: { key: 'proplus.attachments.error.pickFailed' } };

test('選ぶ：小さくしない時は選んだ写しのまま・小さくした時はその写し（元の写しの大きさは見ない）', async () => {
  deepEqual(await pickWith(), { kind: 'picked', uri: ASSET.uri, ext: 'jpg' });
  const sources = [];
  const shrunk = await pickWith({
    shrink: async (source) => (sources.push(source), { sourceUri: 'file:///cache/small.jpg', ext: 'jpg', mime: 'image/jpeg', byteSize: 10, discard: async () => {} }),
    pick: async () => ({ canceled: false, assets: [{ ...ASSET, fileSize: PROPLUS_LIMITS.imageMaxBytes * 3 }] }),
    size: async (uri) => (uri.includes('small') ? 10 : PROPLUS_LIMITS.imageMaxBytes * 3),
  });
  deepEqual(shrunk, { kind: 'picked', uri: 'file:///cache/small.jpg', ext: 'jpg' });
  deepEqual(sources, [{ uri: ASSET.uri, ext: 'jpg', byteSize: PROPLUS_LIMITS.imageMaxBytes * 3, width: 4032, height: 3024 }]);
});

test('選ぶ：使わない元の写しだけを消す（小さくした時・断った時。使う写しは消さない）', async () => {
  const dropsOf = async (over) => {
    const drops = [];
    await pickWith({ dropCopy: async (uri) => void drops.push(uri), ...over });
    return drops;
  };
  const small = { sourceUri: 'file:///cache/small.jpg', ext: 'jpg', mime: 'image/jpeg', byteSize: 10, discard: async () => {} };
  deepEqual(await dropsOf({}), []);
  deepEqual(await dropsOf({ pick: async () => ({ canceled: true, assets: null }) }), []);
  deepEqual(await dropsOf({ shrink: async () => small }), [ASSET.uri]);
  deepEqual(await dropsOf({ size: async () => PROPLUS_LIMITS.imageMaxBytes + 1 }), [ASSET.uri]);
  deepEqual(await dropsOf({ size: async () => { throw new Error('boom'); } }), [ASSET.uri]);
  deepEqual(await dropsOf({ pick: async () => ({ canceled: false, assets: [{ ...ASSET, mimeType: 'video/mp4', fileName: 'a.mp4' }] }) }), [ASSET.uri]);
});

test('選ぶ：やめた時は何もしない・読めない・写真でない・投げた時は失敗を返す（投げない）', async () => {
  deepEqual(await pickWith({ pick: async () => ({ canceled: true, assets: null }) }), { kind: 'canceled' });
  for (const assets of [null, [], [{ ...ASSET, uri: '' }], [{ ...ASSET, uri: undefined }]]) {
    deepEqual(await pickWith({ pick: async () => ({ canceled: false, assets }) }), PICK_FAILED);
  }
  deepEqual(await pickWith({ pick: async () => ({ canceled: false, assets: [{ ...ASSET, mimeType: 'video/mp4', fileName: 'a.mp4' }] }) }),
    { kind: 'failed', error: { key: 'proplus.attachments.error.unsupportedImage' } });
  for (const broken of ['pick', 'shrink', 'size']) {
    deepEqual(await pickWith({ [broken]: async () => { throw new Error('boom'); } }), PICK_FAILED, broken);
  }
});

test('選ぶ：上限を超えた写真は断る（ちょうどは通す・大きさが読めない時は申告を見る）', async () => {
  const max = PROPLUS_LIMITS.imageMaxBytes;
  const tooLarge = { kind: 'failed', error: { key: 'proplus.attachments.error.fileTooLarge', maxMb: 10 } };
  equal((await pickWith({ size: async () => max })).kind, 'picked');
  deepEqual(await pickWith({ size: async () => max + 1 }), tooLarge);
  const reported = (fileSize) => ({ size: async () => null, pick: async () => ({ canceled: false, assets: [{ ...ASSET, fileSize }] }) });
  deepEqual(await pickWith(reported(max + 1)), tooLarge);
  equal((await pickWith(reported(undefined))).kind, 'picked');
  // 小さくしても超える：写しは捨てる
  let discarded = 0;
  deepEqual(await pickWith({ size: async () => max + 1, shrink: async () => ({ sourceUri: 'file:///cache/s.jpg', ext: 'jpg', mime: 'image/jpeg', byteSize: 1, discard: async () => void discarded++ }) }), tooLarge);
  equal(discarded, 1);
});

// ─── 下書き ────────────────────────────────────────────────

test('下書き：保存した表紙から作る・同じかの見分け', () => {
  equal(C.coverDraftOf(null), null);
  equal(C.coverDraftOf({ cover_photo: null }), null);
  const saved = C.coverDraftOf({ cover_photo: 'a.jpg', cover_x: 0.2, cover_y: 0.3, cover_scale: 2 });
  deepEqual(saved, { source: { kind: 'saved', photo: 'a.jpg' }, x: 0.2, y: 0.3, scale: 2 });
  const same = (a, b) => C.sameCoverDraft(a, b);
  equal(same(null, null), true);
  equal(same(saved, null), false);
  equal(same(null, saved), false);
  equal(same(saved, { ...saved, source: { ...saved.source } }), true);
  for (const change of [{ x: 0.21 }, { y: 0.31 }, { scale: 2.1 }, { source: { kind: 'saved', photo: 'b.jpg' } }, { source: { kind: 'picked', uri: 'a.jpg', ext: 'jpg' } }]) {
    equal(same(saved, { ...saved, ...change }), false, JSON.stringify(change));
  }
});

test('ファイル名：旅行の削除が扱える名前・記録の写真と違う名前・同じ時刻でも乱数で分かれる', () => {
  const name = C.newCoverPhotoName('JPG', 1700000000000, 0.123456789);
  match(name, /^trip-cover-1700000000000-[0-9a-z]+\.jpg$/);
  equal(isPhotoFileName(name), true);
  notEqual(name, C.newCoverPhotoName('jpg', 1700000000000, 0.5));
});

// ─── 保存 ────────────────────────────────────────────────

/** `cover`：DB の 1 行。`files`：`photos/` の中。`used`：記録が使っている名前 */
function world({ cover = null, files = [], used = [], ...over } = {}) {
  const w = { cover, files: new Set(files), writes: [], stores: [], discards: [], n: 0 };
  w.deps = {
    readPhoto: async () => w.cover?.photo ?? null,
    store: async (uri, name) => (w.stores.push(uri), w.files.add(name), name),
    write: async (_id, next) => (w.writes.push(next), (w.cover = next), true),
    discard: async (photo) => {
      w.discards.push(photo);
      if (photo !== w.cover?.photo && !used.includes(photo)) w.files.delete(photo);
    },
    newName: (ext) => `new${++w.n}.${ext}`,
    ...over,
  };
  w.save = (draft) => quiet(() => C.saveTripCover(w.deps, 1, draft));
  return w;
}
const PLACE = { x: 0.1, y: 0.2, scale: 1.5 };
const PICKED = { source: { kind: 'picked', uri: 'file:///cache/p.jpg', ext: 'jpg' }, ...PLACE };
const savedDraft = (photo) => ({ source: { kind: 'saved', photo }, ...PLACE });

test('初めて入れる：写してから書き、写しは残る。返った下書きで 2 回目を保存しても写し直さない', async () => {
  const w = world();
  const first = await w.save(PICKED);
  deepEqual(first, { ok: true, draft: savedDraft('new1.jpg') });
  deepEqual(w.writes, [{ photo: 'new1.jpg', ...PLACE }]);
  deepEqual([...w.files], ['new1.jpg']);
  const second = await w.save({ ...first.draft, x: 0.9 });
  equal(second.ok, true);
  equal(w.stores.length, 1);
  deepEqual([...w.files], ['new1.jpg']);
  deepEqual(w.cover, { photo: 'new1.jpg', ...PLACE, x: 0.9 });
});

test('替える：前の写真は片付く。記録も使っている写真なら残る', async () => {
  const w = world({ cover: { photo: 'old.jpg', ...PLACE }, files: ['old.jpg'] });
  equal((await w.save(PICKED)).ok, true);
  deepEqual([...w.files], ['new1.jpg']);
  const shared = world({ cover: { photo: 'old.jpg', ...PLACE }, files: ['old.jpg'], used: ['old.jpg'] });
  await shared.save(PICKED);
  deepEqual([...shared.files].sort(), ['new1.jpg', 'old.jpg']);
});

test('外す：4 つの欄を空にし、写真を片付ける。無い物を外しても何も壊れない', async () => {
  const w = world({ cover: { photo: 'old.jpg', ...PLACE }, files: ['old.jpg', 'other.jpg'] });
  deepEqual(await w.save(null), { ok: true, draft: null });
  deepEqual([w.cover, [...w.files]], [null, ['other.jpg']]);
  deepEqual(await world().save(null), { ok: true, draft: null });
});

test('書けない：元の表紙と写真は残り、新しい写しだけが片付く', async () => {
  for (const write of [async () => false, async () => { throw new Error('disk'); }]) {
    const w = world({ cover: { photo: 'old.jpg', ...PLACE }, files: ['old.jpg'], write });
    deepEqual(await w.save(PICKED), { ok: false });
    deepEqual([w.cover.photo, [...w.files]], ['old.jpg', ['old.jpg']]);
  }
});

test('書けた後に投げた：新しい写真が表紙になっているので、消さない', async () => {
  const w = world({ cover: { photo: 'old.jpg', ...PLACE }, files: ['old.jpg'] });
  w.deps.write = async (_id, next) => {
    w.cover = next;
    throw new Error('late');
  };
  deepEqual(await w.save(PICKED), { ok: false });
  deepEqual([w.cover.photo, [...w.files]], ['new1.jpg', ['new1.jpg']]);
});

test('古い下書き（表紙がほかで替わった・外された）：書かず、どの写真も消さない', async () => {
  const w = world({ cover: { photo: 'now.jpg', ...PLACE }, files: ['now.jpg'] });
  deepEqual(await w.save({ ...savedDraft('old.jpg'), x: 0.9 }), { ok: false });
  deepEqual([w.writes, w.discards, w.cover.photo, [...w.files]], [[], [], 'now.jpg', ['now.jpg']]);
  const gone = world();
  deepEqual(await gone.save(savedDraft('old.jpg')), { ok: false });
  deepEqual([gone.writes, gone.cover], [[], null]);
});

test('本物の片付けとつなぐ（`photos/` までの場所で渡す）：前の写真だけが消え、新しい写真・記録も使う写真は残る', async () => {
  const { discardUnsavedPhoto } = await import('../utils/unsaved-photo-core.ts');
  const DOCS = 'file:///docs/';
  for (const [records, left] of [[[], ['new1.jpg']], [[`${DOCS}photos/old.jpg`], ['new1.jpg', 'old.jpg']]]) {
    const w = world({ cover: { photo: 'old.jpg', ...PLACE }, files: ['old.jpg'] });
    const real = { docsDir: DOCS, readImageUris: async () => [...records, w.cover.photo], deletePhoto: async (uri) => void w.files.delete(uri.slice(`${DOCS}photos/`.length)) };
    w.deps.discard = (photo) => discardUnsavedPhoto(real, `${DOCS}photos/${photo}`);
    equal((await w.save(PICKED)).ok, true);
    deepEqual([...w.files].sort(), left);
  }
});

test('写せない・前の名前を読めない：DB に書かず、写しかけも残さない', async () => {
  const half = world({ cover: { photo: 'old.jpg', ...PLACE }, files: ['old.jpg'] });
  half.deps.store = async (_uri, name) => {
    half.files.add(name);
    throw new Error('no space');
  };
  deepEqual(await half.save(PICKED), { ok: false });
  deepEqual([half.writes, [...half.files], half.cover.photo], [[], ['old.jpg'], 'old.jpg']);
  const unread = world({ readPhoto: async () => { throw new Error('locked'); } });
  deepEqual(await unread.save(PICKED), { ok: false });
  ok(unread.stores.length === 0 && unread.writes.length === 0 && unread.discards.length === 0);
});

// ─── 位置を決める画面との受け渡し ────────────────────────────────────

test('位置の画面へ渡し、1 回だけ受け取る。呼び手が消えた後・後から開いた物の後始末は、ほかの受け取り口を消さない', async () => {
  const S = await import('./cover-position-session.ts');
  equal(S.currentCoverPosition(), null);
  equal(S.deliverCoverPosition(PICKED), false);
  const got = [];
  const request = (tag) => ({ draft: PICKED, name: 'n', meta: 'm', onDone: (d) => got.push([tag, d]) });
  const closeA = S.openCoverPosition(request('a'));
  const closeB = S.openCoverPosition(request('b'));
  closeA();
  equal(S.currentCoverPosition().draft, PICKED);
  equal(S.deliverCoverPosition({ ...PICKED, x: 0.9 }), true);
  equal(S.deliverCoverPosition(PICKED), false);
  deepEqual(got, [['b', { ...PICKED, x: 0.9 }]]);
  closeB();
  const closeC = S.openCoverPosition(request('c'));
  closeC();
  equal(S.currentCoverPosition(), null);
  equal(S.deliverCoverPosition(PICKED), false);
});

// ─── 縮め方 ────────────────────────────────────────────────

const S = await import('./proplus/attachments-shrink-core.ts');
const jpegTo = (width, height) => ({ format: 'jpeg', size: { width, height } });

for (const [name, ext, bytes, width, height, want] of [
  ['4032×3024 は長辺 2048', 'jpg', 100, 4032, 3024, jpegTo(2048, 1536)],
  ['4032×2268 は短い辺が 1200 残る', 'jpg', 100, 4032, 2268, jpegTo(2133, 1200)],
  ['縦長も同じ', 'jpg', 100, 2268, 4032, jpegTo(1200, 2133)],
  ['12000×3600', 'heic', 100, 12000, 3600, jpegTo(4000, 1200)],
  ['16382×3844 は長辺 4096 まで', 'heic', 100, 16382, 3844, jpegTo(4096, 961)],
  ['とても細長い物も縮める', 'jpg', 100, 20000, 1000, jpegTo(4096, 205)],
  ['PNG は PNG のまま', 'png', 100, 1290, 2796, { format: 'png', size: { width: 1200, height: 2601 } }],
  ['目安の中の JPEG はそのまま', 'jpg', 100, 2048, 1536, null],
  ['目安の中の PNG はそのまま', 'png', 100, 800, 600, null],
  ['目安の中でも 1 枚の上限を超える JPEG は作り直す', 'jpg', PROPLUS_LIMITS.imageMaxBytes + 1, 800, 600, { format: 'jpeg', size: null }],
  ['HEIC は小さくても JPEG', 'HEIC', 100, 800, 600, { format: 'jpeg', size: null }],
  ['GIF はそのまま', 'gif', 100, 8000, 6000, null],
  ['WebP はそのまま', 'webp', 100, 8000, 6000, null],
  ['画素数が上限を超える物は開かない', 'jpg', 100, 9000, 8000, null],
]) {
  test(`表紙の縮め方：${name}`, () => deepEqual(C.planCoverShrink(ext, bytes, { width, height }), want));
}

test('表紙の縮め方：寸法が読めない時は開いて測り、渡した計画で縮める。渡さない添付は今までと同じ', async () => {
  const run = async (...plan) => {
    const renders = [];
    const port = {
      open: () => ({
        async render(size) {
          renders.push(size ?? null);
          return { width: size?.width ?? 16382, height: size?.height ?? 3844, save: async () => 'file:///cache/out.jpg', release() {} };
        },
        release() {},
      }),
      discard: async () => {},
      size: async () => 10,
    };
    const made = await S.shrinkImage(port, { uri: 'file:///cache/a.heic', ext: 'heic', byteSize: null, width: undefined, height: undefined }, ...plan);
    return [renders, made?.ext];
  };
  deepEqual(await run(C.planCoverShrink), [[null, { width: 4096, height: 961 }], 'jpg']);
  // 添付：とても細長いので、開いて測った後もそのまま
  deepEqual(await run(), [[null], undefined]);
});

test('選ぶ：画素数が上限を超える写真は、開かずに断って元の写しを消す', async () => {
  const drops = [];
  let opened = 0;
  deepEqual(await pickWith({
    pick: async () => ({ canceled: false, assets: [{ ...ASSET, width: 9000, height: 8000 }] }),
    shrink: async () => ((opened += 1), null),
    dropCopy: async (uri) => void drops.push(uri),
  }), PICK_FAILED);
  deepEqual([opened, drops], [0, [ASSET.uri]]);
});
