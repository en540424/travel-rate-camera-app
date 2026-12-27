/**
 * PP-07 添付の写真を、保存の前に小さくする判断と手順、部品を探す所。部品は偽物（実機の画質・向き・メモリはここでは確かめられない）。
 */
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

import { load } from '../../../tools/test-helpers/mini-render.mjs';

register('./ts-resolve-hook.mjs', import.meta.url);
const S = await import('./attachments-shrink-core.ts');
const F = await import('./attachments-file-core.ts');
const { PROPLUS_LIMITS: LIMITS } = await import('../../config/proplus-limits.ts');

const MIB = 1024 * 1024;
const CACHE = 'file:///cache/';

test('値：長辺 2048・JPEG 0.9・細長い画像の下限 640・画素数の上限は 48MP の写真が通る。10MB と旅行の合計と個数は変えない', () => {
  assert.deepEqual(
    [LIMITS.imageShrinkMaxEdge, LIMITS.imageShrinkCompress, LIMITS.imageShrinkMinShortEdge, LIMITS.imageShrinkMaxInputPixels],
    [2048, 0.9, 640, 64_000_000],
  );
  assert.ok(8064 * 6048 <= LIMITS.imageShrinkMaxInputPixels);
  assert.deepEqual([LIMITS.imageMaxBytes, LIMITS.attachmentsPerTripMaxBytes, LIMITS.attachmentsPerOwner], [10 * MIB, 100 * MIB, 5]);
});

const jpeg = (size) => ({ format: 'jpeg', size });
const png = (size) => ({ format: 'png', size });
const W = { width: 2048 };
const H = { height: 2048 };

for (const [name, ext, bytes, width, height, want] of [
  ['JPEG・大きい・横', 'jpg', 100, 4032, 3024, jpeg(W)],
  ['JPEG・大きい・縦', 'jpeg', 100, 3024, 4032, jpeg(H)],
  ['JPEG・大きい・正方形', 'jpg', null, 3000, 3000, jpeg(W)],
  ['JPEG・ちょうど 2048・上限の中はそのまま', 'jpg', 100, 2048, 1000, null],
  ['JPEG・2049 は縮める', 'jpg', 100, 2049, 1000, jpeg(W)],
  ['JPEG・小さい・ちょうど 10MB はそのまま', 'jpg', 10 * MIB, 800, 600, null],
  ['JPEG・小さいが 10MB を超える：大きさは変えずに作り直す', 'jpg', 10 * MIB + 1, 800, 600, jpeg(null)],
  ['JPEG・小さい・大きさが分からないはそのまま', 'jpg', null, 800, 600, null],
  ['HEIC・小さくても JPEG', 'heic', 100, 800, 600, jpeg(null)],
  ['HEIF・大きい', 'heif', 100, 4032, 3024, jpeg(W)],
  ['PNG・小さいはそのまま（10MB を超えても）', 'png', 11 * MIB, 2048, 2048, null],
  ['PNG・大きいは PNG のまま縮める', 'png', 100, 1290, 2796, png(H)],
  ['GIF はそのまま', 'gif', 11 * MIB, 4000, 4000, null],
  ['WebP はそのまま', 'webp', 100, 4000, 4000, null],
  ['拡張子は大文字でも同じ', 'JPG', 100, 4032, 3024, jpeg(W)],
  ['画素数が上限ちょうどは縮める', 'jpg', 100, 8000, 8000, jpeg(W)],
  ['画素数が上限を超える物は開かない', 'jpg', 100, 8001, 8000, null],
  ['細長い：短い辺が 640 ちょうどは縮める', 'jpg', 100, 1280, 4096, jpeg(H)],
  ['細長い：640 未満になる物は、上限の中ならそのまま', 'png', 100, 1279, 4096, null],
  ['細長い：上限を超える時は縮める', 'jpg', 11 * MIB, 1000, 12000, jpeg(H)],
]) {
  test(`形と大きさ：${name}`, () => assert.deepEqual(S.planImageShrink(ext, bytes, { width, height }), want));
}

/** 偽の部品。`width`・`height` は向きを直した後の寸法 */
function fakePort({ width = 4032, height = 3024, failAt = null, ...rest } = {}) {
  const log = { opened: [], renders: [], saved: [], released: [], discarded: [] };
  const fail = (at) => { if (failAt === at) throw new Error(at); };
  const port = {
    open(uri) {
      fail('open');
      log.opened.push(uri);
      return {
        async render(size) {
          fail(size ? 'resize' : 'render');
          log.renders.push(size ?? null);
          const id = log.renders.length;
          const scale = size ? ('width' in size ? size.width / width : size.height / height) : 1;
          return {
            width: Math.round(width * scale), height: Math.round(height * scale),
            async save(format, compress) { fail('save'); log.saved.push([id, format, compress]); return `${CACHE}ImageManipulator/out.${format}`; },
            release: () => log.released.push(id),
          };
        },
        release: () => log.released.push('context'),
      };
    },
    async discard(uri) { log.discarded.push(uri); },
    ...rest,
  };
  return { port, log };
}

const source = (over = {}) => ({ uri: 'file:///cache/ImagePicker/a.heic', ext: 'heic', byteSize: 100, width: 3024, height: 4032, ...over });

test('手順：合わせる辺は、部品の申告でなく向きを直した後の寸法で決める。作った物は JPEG の名前と形になる。全部放す', async () => {
  const { port, log } = fakePort();
  const out = await S.shrinkImage(port, source());
  assert.deepEqual(log.renders, [null, { width: 2048 }]);
  assert.deepEqual(log.saved, [[2, 'jpeg', 0.9]]);
  assert.deepEqual([out.sourceUri, out.ext, out.mime], [`${CACHE}ImageManipulator/out.jpeg`, 'jpg', 'image/jpeg']);
  assert.deepEqual(log.released, [1, 2, 'context']);
  assert.deepEqual(log.discarded, []);
  await out.discard();
  assert.deepEqual(log.discarded, [out.sourceUri]);
});

test('手順：PNG は PNG のまま。大きさを変えない作り直しは 1 回だけ開く', async () => {
  const big = fakePort({ width: 1290, height: 2796 });
  const a = await S.shrinkImage(big.port, source({ ext: 'png', width: 1290, height: 2796 }));
  assert.deepEqual([a.ext, a.mime, big.log.saved[0][1]], ['png', 'image/png', 'png']);
  const small = fakePort({ width: 800, height: 600 });
  await S.shrinkImage(small.port, source({ width: 800, height: 600 }));
  assert.deepEqual([small.log.renders, small.log.saved.map((s) => s[0]), small.log.released], [[null], [1], [1, 'context']]);
});

test('手順：申告の寸法で要らないと分かる時は開かない。寸法が無い・0 の時は開いて決め、要らなければ作らず放す', async () => {
  const skip = fakePort();
  assert.equal(await S.shrinkImage(skip.port, source({ ext: 'jpg', width: 800, height: 600 })), null);
  assert.deepEqual(skip.log.opened, []);
  for (const dims of [{ width: undefined, height: undefined }, { width: 0, height: 0 }]) {
    const { port, log } = fakePort({ width: 800, height: 600 });
    assert.equal(await S.shrinkImage(port, source({ ext: 'jpg', ...dims })), null);
    assert.deepEqual([log.opened.length, log.saved.length, log.released], [1, 0, [1, 'context']]);
  }
});

for (const [failAt, released] of [['open', []], ['render', ['context']], ['resize', [1, 'context']], ['save', [1, 2, 'context']]]) {
  test(`手順：部品が ${failAt} で失敗したら null（投げない）。開いた物は放す`, async () => {
    const { port, log } = fakePort({ failAt });
    assert.equal(await S.shrinkImage(port, source()), null);
    assert.deepEqual(log.released, released);
  });
}

test('消してよい写しは `<cache>ImageManipulator/<1 つの名前>` だけ', () => {
  assert.equal(F.imageCopyPath(CACHE, `${CACHE}ImageManipulator/a.jpg`), `${CACHE}ImageManipulator/a.jpg`);
  for (const uri of [`${CACHE}ImagePicker/a.jpg`, `${CACHE}ImageManipulator/`, `${CACHE}ImageManipulator/..`, `${CACHE}ImageManipulator/a/b.jpg`, `${CACHE}ImageManipulator/%2e%2e`, 'file:///doc/ImageManipulator/a.jpg', null]) {
    assert.equal(F.imageCopyPath(CACHE, uri), null, String(uri));
  }
  assert.equal(F.imageCopyPath(null, `${CACHE}ImageManipulator/a.jpg`), null);
});

test('部品を探す：iOS・Android で native が在る時だけ読み込む。無い環境では null（本体を読まない）', () => {
  for (const [os, present, want] of [['ios', false, false], ['web', true, false], ['ios', true, true], ['android', true, true]]) {
    const read = [];
    const stubs = {
      expo: { requireOptionalNativeModule: (name) => { assert.equal(name, 'ExpoImageManipulator'); return present ? {} : null; } },
      'react-native': { Platform: { OS: os } },
      './attachments-file-core': F,
    };
    for (const name of ['expo-image-manipulator', 'expo-file-system/legacy']) Object.defineProperty(stubs, name, { enumerable: true, get: () => { read.push(name); return {}; } });
    const bridge = load('lib/proplus/image-shrink-bridge.ts', stubs).imageShrinkBridge();
    assert.equal(bridge !== null, want, `${os} ${present}`);
    assert.equal(read.length > 0, want, `${os} ${present}`);
  }
});

test('部品を探す：本体の読み込みが投げても null', () => {
  const stubs = { expo: { requireOptionalNativeModule: () => ({}) }, 'react-native': { Platform: { OS: 'ios' } }, './attachments-file-core': F };
  Object.defineProperty(stubs, 'expo-image-manipulator', { enumerable: true, get: () => { throw new Error('no module'); } });
  assert.equal(load('lib/proplus/image-shrink-bridge.ts', stubs).imageShrinkBridge(), null);
});

test('部品へ渡す引数と返り値。消すのは自分の写しだけ（消せなくても投げない）', async () => {
  const calls = [];
  const image = (w, h) => ({ width: w, height: h, saveAsync: async (o) => { calls.push(['save', o]); return { uri: 'file:///out' }; }, release: () => calls.push(['release image']) });
  const context = { resize: (s) => calls.push(['resize', s]), renderAsync: async () => image(10, 20), release: () => calls.push(['release context']) };
  let broken = false;
  const port = load('lib/proplus/image-shrink-bridge.ts', {
    expo: { requireOptionalNativeModule: () => ({}) },
    'react-native': { Platform: { OS: 'ios' } },
    './attachments-file-core': F,
    'expo-image-manipulator': { ImageManipulator: { manipulate: (uri) => { calls.push(['open', uri]); return context; } }, SaveFormat: { JPEG: 'jpeg', PNG: 'png' } },
    'expo-file-system/legacy': { cacheDirectory: CACHE, deleteAsync: async (uri, o) => { calls.push(['delete', uri, o]); if (broken) throw new Error('EIO'); } },
  }).imageShrinkBridge();
  const opened = port.open('file:///in');
  const first = await opened.render();
  const second = await opened.render({ width: 2048 });
  assert.deepEqual([second.width, second.height], [10, 20]);
  assert.equal(await second.save('jpeg', 0.9), 'file:///out');
  await second.save('png', 0.9);
  first.release();
  opened.release();
  assert.deepEqual(calls, [['open', 'file:///in'], ['resize', { width: 2048 }], ['save', { format: 'jpeg', compress: 0.9 }], ['save', { format: 'png', compress: 0.9 }], ['release image'], ['release context']]);
  calls.length = 0;
  await port.discard('file:///cache/ImagePicker/a.jpg');
  await port.discard('file:///doc/proplus/attachments/a.jpg');
  assert.deepEqual(calls, []);
  await port.discard(`${CACHE}ImageManipulator/a.jpg`);
  broken = true;
  await port.discard(`${CACHE}ImageManipulator/b.jpg`);
  assert.deepEqual(calls.map((c) => c[1]), [`${CACHE}ImageManipulator/a.jpg`, `${CACHE}ImageManipulator/b.jpg`]);
});
