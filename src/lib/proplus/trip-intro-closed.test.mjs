/**
 * UX-02 U8b：旅行タブの Pro+ の紹介を×で閉じた旅行（`trip-intro-closed-core.ts`）。保存の読み書きの関数は偽物。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

const { createIntroClosedStore, INTRO_CLOSED_STORAGE_KEY, MAX_CLOSED_TRIPS } = await import('./trip-intro-closed-core.ts');

/** `fail` に入れた操作は投げる */
function memoryKv(initial = null) {
  const kv = {
    value: initial, reads: 0, writes: [], fail: new Set(),
    get: async () => { kv.reads += 1; if (kv.fail.has('get')) throw new Error('read'); return kv.value; },
    set: async (v) => { if (kv.fail.has('set')) throw new Error('write'); kv.writes.push(v); kv.value = v; },
  };
  return kv;
}
const settle = () => new Promise((resolve) => setImmediate(resolve));
const ids = (store) => [...store.getSnapshot().closed].sort((a, b) => a - b);

test('キーと上限', () => {
  assert.equal(INTRO_CLOSED_STORAGE_KEY, 'proplus_intro_closed_v1');
  assert.equal(MAX_CLOSED_TRIPS, 500);
});

test('作っただけでは読まない。読むのは 1 回。閉じた旅行は旅行ごとに覚え、作り直しても残る', async () => {
  const kv = memoryKv();
  const store = createIntroClosedStore(kv);
  assert.equal(kv.reads, 0);
  assert.equal(store.getSnapshot().loaded, false);
  await store.load();
  await store.load();
  assert.equal(kv.reads, 1);
  assert.deepEqual([store.getSnapshot().loaded, ids(store)], [true, []]);
  let told = 0;
  store.subscribe(() => { told += 1; });
  await store.close(7);
  assert.equal(kv.value, '[7]');
  assert.deepEqual(ids(store), [7]);
  assert.ok(told >= 1);
  await store.close(2);
  assert.equal(kv.value, '[7,2]', '閉じた順');
  const again = createIntroClosedStore(kv);
  await again.load();
  assert.deepEqual(ids(again), [2, 7]);
});

test('×は、読みの終わりを待たずに画面で閉じる。先に在った旅行は消えない', async () => {
  const kv = memoryKv('[3]');
  const store = createIntroClosedStore(kv);
  const done = store.close(7);
  assert.deepEqual(ids(store), [7]);
  await done;
  assert.equal(kv.value, '[3,7]');
  assert.deepEqual(ids(store), [3, 7]);
});

test('旅行の id でない物は何もしない', async () => {
  const kv = memoryKv();
  const store = createIntroClosedStore(kv);
  for (const bad of [0, -1, 1.5, NaN, null, undefined, '7']) await store.close(bad);
  assert.deepEqual([kv.writes, ids(store)], [[], []]);
});

test('500 件を超えたら古い物から捨てる（今閉じた旅行は残る）', async () => {
  const kv = memoryKv(JSON.stringify(Array.from({ length: 500 }, (_, i) => i + 1)));
  const store = createIntroClosedStore(kv);
  await store.load();
  await store.close(9000);
  const saved = JSON.parse(kv.value);
  assert.deepEqual([saved.length, saved[0], saved.at(-1)], [500, 2, 9000]);
});

test('壊れた中身は「閉じていない」。読むだけでは書き換えず、閉じた時に作り直す', async () => {
  for (const raw of ['{', '{"7":true}', 'null', '"7"', `[${'1,'.repeat(60_000)}1]`]) {
    const kv = memoryKv(raw);
    const store = createIntroClosedStore(kv);
    await store.load();
    assert.deepEqual([store.getSnapshot().loaded, ids(store), kv.writes], [true, [], []], raw.slice(0, 20));
    await store.close(7);
    assert.equal(kv.value, '[7]', raw.slice(0, 20));
  }
  // 形の違う値は、その値だけを捨てる
  const mixed = createIntroClosedStore(memoryKv('[1,"2",-3,4.5,null,5]'));
  await mixed.load();
  assert.deepEqual(ids(mixed), [1, 5]);
});

test('読みが投げる：「閉じていない」。画面では閉じ、読めるようになるまで書かない', async () => {
  const kv = memoryKv('[3]');
  kv.fail.add('get');
  const store = createIntroClosedStore(kv);
  await store.load();
  assert.deepEqual([store.getSnapshot().loaded, ids(store)], [true, []]);
  await store.close(7);
  assert.deepEqual([kv.value, kv.writes, ids(store)], ['[3]', [], [7]]);
  kv.fail.clear();
  await store.close(8);
  assert.equal(kv.value, '[3,7,8]', '前に書けなかった分もまとめて書く。元の旅行は残る');
});

test('書けない：投げずに画面では閉じたまま。起動し直すと閉じていない', async () => {
  const kv = memoryKv();
  kv.fail.add('set');
  const store = createIntroClosedStore(kv);
  await store.load();
  await store.close(7);
  assert.deepEqual([kv.value, ids(store)], [null, [7]]);
  const again = createIntroClosedStore(kv);
  await again.load();
  assert.deepEqual(ids(again), []);
});

test('続けて閉じても、順に書いて取りこぼさない', async () => {
  const kv = memoryKv();
  const slow = { get: async () => { await settle(); return kv.get(); }, set: async (v) => { await settle(); return kv.set(v); } };
  const store = createIntroClosedStore(slow);
  await Promise.all([store.close(1), store.close(2), store.close(3)]);
  assert.equal(kv.value, '[1,2,3]');
});

test('全データの削除で消えた後に閉じても、前の旅行を書き戻さない', async () => {
  const kv = memoryKv();
  const store = createIntroClosedStore(kv);
  await store.close(1);
  kv.value = null;
  await store.close(2);
  assert.equal(kv.value, '[2]');
});

test('置き場が無い（Web）：読み込み済みになり、画面の中でだけ覚える', async () => {
  const store = createIntroClosedStore(null);
  await store.load();
  assert.equal(store.getSnapshot().loaded, true);
  await store.close(7);
  assert.deepEqual(ids(store), [7]);
});

test('書けなかった旅行は、次に×を押した時に一緒に書く', async () => {
  const kv = memoryKv();
  const store = createIntroClosedStore(kv);
  kv.fail.add('set');
  await store.close(7);
  kv.fail.clear();
  await store.close(8);
  assert.equal(kv.value, '[7,8]');
});
