/** 旅行の表紙の写真のファイル（`trip-cover-files.native.ts`）と、選ぶ部品の呼び方（`trip-cover-pick.ts`）。部品は偽物 */
import { deepEqual, equal, rejects } from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

import { load } from '../../tools/test-helpers/mini-render.mjs';

register('./proplus/ts-resolve-hook.mjs', import.meta.url);
const MARKER = await import('./hard-delete/marker-core.ts');
const CORE = await import('./trip-cover-core.ts');

const DOCS = 'file:///docs/';

function files({ docs = DOCS, info = { exists: true, size: 123 }, copyFails = false } = {}) {
  const log = [];
  const api = load('lib/trip-cover-files.native.ts', {
    'expo-file-system/legacy': {
      documentDirectory: docs,
      makeDirectoryAsync: async (uri, options) => void log.push(['mkdir', uri, options]),
      copyAsync: async ({ from, to }) => {
        if (copyFails) throw new Error('copy failed');
        log.push(['copy', from, to]);
      },
      getInfoAsync: async () => info,
    },
    '@/lib/hard-delete/marker-core': MARKER,
  });
  return { api, log };
}

test('置き場は `photos/`。名前の形でない物・置き場が分からない時は URI を作らない', () => {
  const { api } = files();
  equal(api.coverPhotoUri('trip-cover-1-a.jpg'), `${DOCS}photos/trip-cover-1-a.jpg`);
  for (const bad of ['', '.', '..', '../a.jpg', 'a/b.jpg', 'a\\b.jpg', 'file:///docs/photos/a.jpg', 'a%2Fb.jpg']) equal(api.coverPhotoUri(bad), null, bad);
  equal(files({ docs: null }).api.coverPhotoUri('a.jpg'), null);
});

test('写し：置き場を作ってから写し、`cover_photo` に書く名前を返す。形でない名前は何もせず投げる', async () => {
  const { api, log } = files();
  equal(await api.storeCoverPhoto('file:///cache/ImagePicker/x.jpg', 'trip-cover-1-a.jpg'), 'trip-cover-1-a.jpg');
  deepEqual(log, [['mkdir', `${DOCS}photos/`, { intermediates: true }], ['copy', 'file:///cache/ImagePicker/x.jpg', `${DOCS}photos/trip-cover-1-a.jpg`]]);
  log.length = 0;
  await rejects(api.storeCoverPhoto('file:///cache/x.jpg', '../a.jpg'));
  await rejects(files({ docs: null }).api.storeCoverPhoto('file:///cache/x.jpg', 'a.jpg'));
  deepEqual(log, []);
  await rejects(files({ copyFails: true }).api.storeCoverPhoto('file:///cache/x.jpg', 'a.jpg'));
});

test('大きさ：有る時だけ返す', async () => {
  equal(await files().api.coverSourceSize('file:///a'), 123);
  equal(await files({ info: { exists: false } }).api.coverSourceSize('file:///a'), null);
  equal(await files({ info: { exists: true } }).api.coverSourceSize('file:///a'), null);
});

test('選ぶ部品：写真を 1 枚・編集なし・`quality: 1`。縮める時は表紙の計画を渡す', async () => {
  const calls = { options: [], plans: [] };
  const { pickTripCoverPhoto } = load('lib/trip-cover-pick.ts', {
    'expo-image-picker': { launchImageLibraryAsync: async (options) => (calls.options.push(options), { canceled: false, assets: [{ uri: 'file:///cache/a.heic', mimeType: 'image/heic', width: 12000, height: 3600 }] }) },
    '@/lib/proplus/attachment-share': { removePickedImageCopy: async () => {} },
    '@/lib/proplus/attachments-shrink-core': { shrinkImage: async (_bridge, _source, plan) => (calls.plans.push(plan), null) },
    '@/lib/proplus/image-shrink-bridge': { imageShrinkBridge: () => ({}) },
    '@/lib/trip-cover-core': CORE,
    '@/lib/trip-cover-files': { coverSourceSize: async () => 10 },
  });
  equal((await pickTripCoverPhoto()).kind, 'picked');
  deepEqual(calls.options, [{ mediaTypes: ['images'], allowsMultipleSelection: false, allowsEditing: false, quality: 1 }]);
  deepEqual(calls.plans, [CORE.planCoverShrink]);
});
