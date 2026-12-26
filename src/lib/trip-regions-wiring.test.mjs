/**
 * 「行く国・地域」の配線：公開の値の門・本物の hook と置き場（端末・Web）を偽の kv で・旅行の完全削除の口。
 *
 * 実行: node --test src/lib/trip-regions-wiring.test.mjs
 */
import assert, { deepStrictEqual as deepEqual, strictEqual as equal } from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

import { loadModuleText, makeRuntime, readSrc } from '../../tools/test-helpers/screen-harness-w10b.mjs';

register('./proplus/ts-resolve-hook.mjs', import.meta.url);
globalThis.__DEV__ = false;
const R = await import('./trip-regions-core.ts');

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const load = (path, requires) => loadModuleText(readSrc(path), path.split('/').at(-1), requires, {});

test('公開の値では、門は偽', async () => {
  const flags = await import('../config/feature-flags.ts');
  const gate = load('lib/trip-regions-flag.ts', { '@/config/feature-flags': flags });
  equal(gate.TRIP_REGIONS_ACTIVE, false);
});

/** 偽の kv（端末の `Storage` と Web の `localStorage`） */
function fakes(initial = {}) {
  const data = new Map(Object.entries(initial));
  const calls = { get: [], set: [] };
  const fail = { get: false };
  const get = (key) => { calls.get.push(key); if (fail.get) throw new Error('x'); return data.get(key) ?? null; };
  const set = (key, value) => { calls.set.push(key); data.set(key, value); };
  return {
    data, calls, fail,
    Storage: { getItemAsync: async (key) => get(key), setItemAsync: async (key, value) => set(key, value), removeItemAsync: async (key) => data.delete(key) },
    localStorage: { getItem: get, setItem: set, removeItem: (key) => data.delete(key) },
  };
}
const nativeStore = (f) => load('lib/trip-regions-preferences.ts', { 'expo-sqlite/kv-store': { Storage: f.Storage }, '@/lib/trip-regions-core': R }).tripRegionsStore;
const webStore = (f) => {
  globalThis.localStorage = f.localStorage;
  return load('lib/trip-regions-preferences.web.ts', { '@/lib/trip-regions-core': R }).tripRegionsStore;
};

test('端末と Web の置き場：決まったキーに書いて、同じキーから読む', async () => {
  for (const [make, key] of [[nativeStore, 'trip_regions_v1'], [webStore, 'travelrate:trip_regions_v1']]) {
    const f = fakes();
    equal(await make(f).save(5, ['FR']), true);
    deepEqual([...new Set([...f.calls.get, ...f.calls.set])], [key]);
    deepEqual(JSON.parse(f.data.get(key)), { 5: ['FR'] });
  }
});

/** 本物の hook を、本物の置き場（偽の kv）で描く */
function mountHook(f, tripId, enabled) {
  const rt = makeRuntime();
  const store = nativeStore(f);
  const hook = load('hooks/use-trip-regions.ts', {
    react: { useCallback: rt.R.useCallback, useSyncExternalStore: (_subscribe, snapshot) => snapshot() },
    'expo-router': { useFocusEffect: (run) => rt.R.useEffect(run, [run]) },
    '@/lib/trip-regions-core': R,
    '@/lib/trip-regions-preferences': { tripRegionsStore: store },
  });
  rt.setComponent(() => hook.useTripRegions(tripId, enabled));
  return { first: rt.render(), after: async () => { await tick(); return rt.render(); } };
}

test('hook：門が閉じている時は kv を読まず、空。読み込み中でもない', async () => {
  const f = fakes({ trip_regions_v1: '{"5":["FR"]}' });
  const s = mountHook(f, 5, false);
  deepEqual(await s.after(), { loaded: false, failed: false, pending: false, codes: [] });
  deepEqual(f.calls.get, []);
});

test('hook：読み込み中は pending。読めたら、その旅行の国', async () => {
  const s = mountHook(fakes({ trip_regions_v1: '{"5":["FR"]}' }), 5, true);
  deepEqual(s.first, { loaded: false, failed: false, pending: true, codes: [] });
  deepEqual(await s.after(), { loaded: true, failed: false, pending: false, codes: ['FR'] });
});

test('hook：読み取りの失敗は読めた扱いにしない。壊れた入れ物は、空の欄と同じに選べる', async () => {
  const thrown = fakes();
  thrown.fail.get = true;
  deepEqual(await mountHook(thrown, 5, true).after(), { loaded: false, failed: true, pending: false, codes: [] });
  for (const f of [fakes({ trip_regions_v1: '{"5":["FR"]' }), fakes({ trip_regions_v1: '[]' })]) {
    deepEqual(await mountHook(f, 5, true).after(), { loaded: true, failed: false, pending: false, codes: [] });
  }
});

test('旅行の完全な削除の口（端末・Web）は、置き場からその旅行の行を消す', async () => {
  for (const [path, make, key] of [['lib/hard-delete/trip-delete.native.ts', nativeStore, 'trip_regions_v1'], ['lib/hard-delete/trip-delete.ts', webStore, 'travelrate:trip_regions_v1']]) {
    const f = fakes({ [key]: '{"5":["FR"],"6":["KR"]}' });
    const source = readSrc(path);
    // 読み込む物は、国の置き場と流れの口だけが本物。ほかは名前だけ
    const requires = Object.fromEntries([...source.matchAll(/from '([^']+)';/g)].map((m) => [m[1], {}]));
    requires['@/lib/trip-regions-preferences'] = { tripRegionsStore: make(f) };
    requires['@/lib/hard-delete/trip-delete-flow-core'] = { createTripDelete: (ports) => ports, createTripDeleteQueue: () => ({}), TRIP_DELETE_WAIT_AFTER_MS: 0 };
    const ports = load(path, requires).tripDeleteFor(null);
    assert.equal(await ports.tripRegions.remove(5), true, path);
    deepEqual(JSON.parse(f.data.get(key)), { 6: ['KR'] }, path);
  }
});

test('端末と Web の置き場：壊れた入れ物は、旅行の完全な削除でそのキーが消える', async () => {
  for (const [make, key] of [[nativeStore, 'trip_regions_v1'], [webStore, 'travelrate:trip_regions_v1']]) {
    const f = fakes({ [key]: '{broken', other: '1' });
    equal(await make(f).remove(5), true);
    deepEqual([f.data.has(key), f.data.get('other')], [false, '1']);
  }
});
