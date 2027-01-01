/**
 * H-X66：保存されなかった記録の写しを片付ける核（`unsaved-photo-core.ts`）。消してよい物と、消してはいけない物。
 * 記録の `image_uri` と旅行の表紙は本物の DB（node:sqlite）を本物の `getPhotosInUse` で読む。消す口だけが偽物。
 */
import { deepEqual, equal } from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

globalThis.__DEV__ = false;
register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { openExpoSqliteCompat } = await import('../../tools/store-assets/engine/fixtures/expo-sqlite-node.mjs');
const { migrateDatabase } = await import('../db/schema.ts');
const T = await import('../db/queries/trips.ts');
const { getPhotosInUse } = await import('../db/queries/trip-cover.ts');
const { discardUnsavedPhoto } = await import('./unsaved-photo-core.ts');

const DOCS = 'file:///var/mobile/Containers/Data/Application/NEW/Documents/';
const OLD = 'file:///var/mobile/Containers/Data/Application/OLD/Documents/';
const COPY = `${DOCS}photos/5000.jpg`;

/** `records`：`[trip_id, image_uri]` の並び。`covers`：`[trip_id, cover_photo]` の並び */
async function setup(records = [], covers = []) {
  const db = openExpoSqliteCompat(':memory:');
  await migrateDatabase(db, { allowV8: true });
  const trip = () => T.insertTrip(db, { name: 't', budget_jpy: 0, base_currency: 'USD', target_currency: 'JPY', manual_rate: 150 });
  const trips = { current: await trip(), other: await trip(), finished: await trip(), none: null };
  await db.runAsync("UPDATE trips SET archived_at = '2026-01-01 00:00:00' WHERE id = ?", trips.finished);
  for (const [where, uri] of records) {
    await db.runAsync(
      "INSERT INTO conversion_history (currency, foreign_amount, jpy_amount, rate_used, trip_id, image_uri) VALUES ('USD', 1, 150, 150, ?, ?)",
      trips[where],
      uri,
    );
  }
  for (const [where, name] of covers) await db.runAsync('UPDATE trips SET cover_photo = ? WHERE id = ?', name, trips[where]);
  const deleted = [];
  const deps = { docsDir: DOCS, readImageUris: () => getPhotosInUse(db), deletePhoto: async (uri) => void deleted.push(uri) };
  return { deps, deleted };
}

test('消す：どの記録も使っていない写し（ほかの写真を指す記録があっても、渡した写しだけ）', async () => {
  const { deps, deleted } = await setup([['current', `${DOCS}photos/111.jpg`], ['other', `${OLD}photos/222.jpg`], ['none', null]]);
  equal(await discardUnsavedPhoto(deps, COPY), 'removed');
  deepEqual(deleted, [COPY]);
});

const IN_USE = [
  ['同じ旅行', 'current', COPY],
  ['ほかの旅行', 'other', COPY],
  ['旅行なし', 'none', COPY],
  ['終了した旅行', 'finished', COPY],
  ['大小文字違い', 'current', `${DOCS}photos/5000.JPG`],
  ['古いコンテナのパス', 'current', `${OLD}photos/5000.jpg`],
  ['ファイル名だけ', 'current', '5000.jpg'],
];
for (const [name, where, uri] of IN_USE) {
  test(`残す：別の記録が同じ名前を指す（${name}）`, async () => {
    const { deps, deleted } = await setup([[where, uri]]);
    equal(await discardUnsavedPhoto(deps, COPY), 'kept');
    deepEqual(deleted, []);
  });
}

for (const [name, where, cover] of [['使用中の旅行', 'current', '5000.jpg'], ['終了した旅行', 'finished', '5000.jpg'], ['大小文字違い', 'other', '5000.JPG']]) {
  test(`残す：旅行の表紙が同じ名前を指す（${name}）`, async () => {
    const { deps, deleted } = await setup([], [[where, cover]]);
    equal(await discardUnsavedPhoto(deps, COPY), 'kept');
    deepEqual(deleted, []);
  });
}

test('消す：旅行の表紙が別の写真を指す', async () => {
  const { deps, deleted } = await setup([], [['current', '5001.jpg']]);
  equal(await discardUnsavedPhoto(deps, COPY), 'removed');
  deepEqual(deleted, [COPY]);
});

test('残す：photos/ の直下の名前でない物は、DB も読まない', async () => {
  const { deps, deleted } = await setup();
  let reads = 0;
  deps.readImageUris = async () => {
    reads += 1;
    return [];
  };
  for (const uri of [
    'file:///var/mobile/Containers/Data/Application/NEW/Library/Caches/ImagePicker/pick.jpg',
    `${DOCS}5000.jpg`,
    `${DOCS}photos/sub/5000.jpg`,
    `${DOCS}photos/../5000.jpg`,
    `${DOCS}photos/..`,
    `${DOCS}photos/`,
    'content://photos/5000.jpg',
  ]) {
    equal(await discardUnsavedPhoto(deps, uri), 'kept', uri);
  }
  equal(await discardUnsavedPhoto({ ...deps, docsDir: null }, COPY), 'kept');
  equal(reads, 0);
  deepEqual(deleted, []);
});

test('残す：DB を読めない。例外は外へ出ない', async () => {
  const { deps, deleted } = await setup();
  deps.readImageUris = async () => {
    throw new Error('read failed');
  };
  equal(await discardUnsavedPhoto(deps, COPY), 'kept');
  deepEqual(deleted, []);
});

test('消すのに失敗しても例外は外へ出ない', async () => {
  const { deps } = await setup();
  deps.deletePhoto = async () => {
    throw new Error('delete failed');
  };
  equal(await discardUnsavedPhoto(deps, COPY), 'kept');
});

test('写しが無ければ何もしない', async () => {
  const { deps, deleted } = await setup();
  deps.readImageUris = async () => {
    throw new Error('読まない');
  };
  for (const uri of [undefined, '']) equal(await discardUnsavedPhoto(deps, uri), 'none');
  deepEqual(deleted, []);
});

test('残す：記録の名前と大文字・小文字だけが違う', async () => {
  for (const [copy, used] of [['5000.JPG', '5000.jpg'], ['5000.jpg', '5000.JPG']]) {
    const { deps, deleted } = await setup();
    deps.readImageUris = async () => [`${deps.docsDir}photos/${used}`];
    equal(await discardUnsavedPhoto(deps, `${deps.docsDir}photos/${copy}`), 'kept', copy);
    deepEqual(deleted, []);
  }
});

test('残す：documentDirectory が無い時は、相対パスの写真も消さない（DB も読まない）', async () => {
  const { deps, deleted } = await setup();
  // 読めた上で、どの記録も使っていない形にする（消さない理由が「読めない」にならないように）
  let reads = 0;
  deps.readImageUris = async () => {
    reads += 1;
    return [];
  };
  for (const docsDir of [null, '']) equal(await discardUnsavedPhoto({ ...deps, docsDir }, 'photos/5000.jpg'), 'kept');
  deepEqual([deleted, reads], [[], 0]);
});
