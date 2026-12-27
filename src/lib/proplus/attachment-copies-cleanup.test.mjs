/**
 * PP-07：添付の写し（`cache` の `DocumentPicker`・`AttachmentShare`・`ImageManipulator`）の片付け。「Pro+ のデータを削除」の後と、起動の 1 回。
 * 見る事：消すのはこの 3 つだけ・1 つが失敗しても次を試す・返らなくても削除の結果は返る・公開フラグが閉の起動と Web では触らない。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

import { h, load, render } from '../../../tools/test-helpers/mini-render.mjs';

register('./ts-resolve-hook.mjs', import.meta.url);
const F = await import('./attachments-file-core.ts');
const E = await import('./proplus-engine-core.ts');
const C = await import('./proplus-storage-core.ts');
const A = await import('./proplus-store-actions-core.ts');
const SC = await import('./proplus-store-core.ts');
const BOOT = await import('./proplus-boot-core.ts');
const { EMPTY_PROPLUS_STATE_V2 } = await import('./proplus-v2-core.ts');
const { createFakeEnv } = await import('./proplus-fake-io.mjs');

const CACHE = 'file:///cache/';
const BOTH = [`${CACHE}DocumentPicker`, `${CACHE}AttachmentShare`, `${CACHE}ImageManipulator`];
const L = C.makeNativeLayout('file:///doc/');
const settle = async () => { for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0)); };

test('消すのは cache の 3 つのフォルダーだけ。1 つが失敗しても次を試し、投げない。場所が分からない時は何もしない', async () => {
  for (const failing of [null, ...BOTH]) {
    const removed = [];
    await F.removeAttachmentCacheCopies({ cacheRoot: async () => CACHE, remove: async (u) => { removed.push(u); if (u === failing) throw new Error('EIO'); } });
    assert.deepEqual(removed, BOTH, String(failing));
  }
  for (const root of [async () => null, async () => undefined, async () => 'file:///cache', async () => 'content:///c/', async () => { throw new Error('x'); }]) {
    let calls = 0;
    await F.removeAttachmentCacheCopies({ cacheRoot: root, remove: async () => { calls += 1; } });
    assert.equal(calls, 0);
  }
});

/** 本物の `attachment-share.ts`。ファイルの部品だけ偽物で、`files` の上で消す */
function shareModule(files, { cacheDirectory = CACHE, remove } = {}) {
  const deleted = [];
  const module = load('lib/proplus/attachment-share.ts', {
    './attachments-file-core': F,
    'expo-file-system/legacy': {
      cacheDirectory,
      deleteAsync: async (uri, options) => {
        deleted.push([uri, options]);
        if (remove) return remove(uri);
        for (const k of [...files.keys()]) if (k === uri || k.startsWith(`${uri}/`)) files.delete(k);
      },
    },
  });
  return { module, deleted };
}

test('部品の口：3 つを中身ごと消す。Web（cache の場所が無い）では何も消さない', async () => {
  const native = shareModule(new Map());
  await native.module.removeAttachmentCopies();
  assert.deepEqual(native.deleted, BOTH.map((u) => [u, { idempotent: true }]));
  const web = shareModule(new Map(), { cacheDirectory: null });
  await web.module.removeAttachmentCopies();
  assert.deepEqual(web.deleted, []);
});

/** 本物の store と engine。`share` は片付けの部品 */
async function store(share, engineModule = E) {
  const env = createFakeEnv();
  env.put(L.v2.main, JSON.stringify(EMPTY_PROPLUS_STATE_V2));
  const { useProPlusStore } = load('stores/proplus-store.ts', {
    '@/i18n': { getT: () => (k) => k },
    '@/lib/proplus/notification-bridge': { notificationBridge: () => null },
    '@/lib/proplus/proplus-engine-core': engineModule,
    '@/lib/proplus/proplus-store-actions-core': A,
    '@/lib/proplus/proplus-storage': { proPlusPlatform: { io: env.io, kv: env.kv, layout: L, attachmentsEnabled: true } },
    '@/lib/proplus/record-delete-signal': { onRecordsDeleted: () => {} },
    '@/lib/proplus/proplus-store-core': SC,
    '@/lib/proplus/share-inbox': { shareInbox: () => null },
    '@/lib/proplus/widget-bridge': { appleCompanion: () => null },
    ...(share ? { '@/lib/proplus/attachment-share': share } : {}),
  });
  useProPlusStore.getState().setAccess('full');
  await useProPlusStore.getState().load();
  return { env, state: () => useProPlusStore.getState() };
}

const COPIES = [`${BOTH[0]}/a.pdf`, `${BOTH[1]}/id/予約.pdf`, `${BOTH[2]}/s.jpg`, `${CACHE}keep.txt`];
const withCopies = () => new Map(COPIES.map((k) => [k, 'x']));

test('「Pro+ のデータを削除」の後は、3 つのフォルダーが空（削除の結果がどれでも）', async () => {
  const files = withCopies();
  const s = await store(shareModule(files).module);
  assert.deepEqual(await s.state().deleteAllData({ confirmed: true }), { ok: true });
  await settle();
  assert.deepEqual([...files.keys()], [`${CACHE}keep.txt`]);
  assert.equal(s.env.files.has(L.v2.main), false);

  // 削除が断られた時（印を書けない）も片付ける。結果は変えない
  const left = withCopies();
  const failed = await store(shareModule(left).module);
  failed.env.kv.set = async () => { throw new Error('EIO'); };
  assert.deepEqual(await failed.state().deleteAllData({ confirmed: true }), { ok: false, reason: 'marker_failed' });
  await settle();
  assert.deepEqual([...left.keys()], [`${CACHE}keep.txt`]);
});

test('片付けが返らない・失敗する・読み込めない時も、削除の結果はそのまま返る。engine が投げた時は、そのまま投げる', async () => {
  for (const [label, share] of [
    ['返らない', shareModule(new Map(), { remove: () => new Promise(() => {}) }).module],
    ['失敗', { removeAttachmentCopies: async () => { throw new Error('x'); } }],
    ['読み込めない', null],
  ]) {
    const s = await store(share);
    assert.deepEqual(await s.state().deleteAllData({ confirmed: true }), { ok: true }, label);
    await settle();
  }
  const boom = new Error('boom');
  let cleaned = 0;
  const s = await store({ removeAttachmentCopies: async () => { cleaned += 1; } }, {
    ...E,
    createProPlusEngine: (d) => ({ ...E.createProPlusEngine(d), deleteAll: async () => { throw boom; } }),
  });
  await assert.rejects(() => s.state().deleteAllData({ confirmed: true }), boom);
  await settle();
  assert.equal(cleaned, 1);
});

/** 本物の `use-proplus.ts` の `ProPlusBoot`。`share` は片付けの部品 */
function boot(flagEnabled, share) {
  return load('hooks/use-proplus.ts', {
    'expo-router': {},
    'react-native': {},
    '@/config/ai-gateway': { AI_CONVERSATION_READY: false },
    '@/config/ai-gateway-resolved': { RESOLVED_AI_GATEWAY_URL: null },
    '@/config/feature-flags': { DEV_PRO_PLUS_PREVIEW: false, PRO_PLUS_QA: false, SHOW_PRO_PLUS: flagEnabled },
    '@/config/limits': { FREE_LIMITS: {} },
    '@/i18n': { useT: () => (k) => k },
    '@/hooks/use-purchases': { useHasTier: () => true, usePurchases: () => ({}) },
    '@/lib/dev-plan-override': { useDevPlanOverride: () => null },
    '@/lib/proplus/proplus-access-core': { resolveProPlusFlags: () => ({ flagEnabled, simulateEntitlement: false }) },
    '@/lib/proplus/proplus-boot-core': BOOT,
    '@/lib/proplus/proplus-permissions-core': { resolveProPlusAccess: () => 'full' },
    '@/lib/proplus/proplus-purchase-core': {},
    '@/lib/proplus/proplus-store-core': { hasAnyProPlusData: () => false },
    '@/lib/rights-settled-core': {},
    '@/stores/proplus-store': { useProPlusStore: (pick) => pick({ data: {}, loadStatus: { status: 'empty' }, source: null, setAccess() {}, load: async () => {}, runCleanup: async () => {} }) },
    '@/stores/purchases-store': { usePurchasesStore: () => false },
    '@/lib/proplus/attachment-share': share,
  }).ProPlusBoot;
}

test('起動の片付けは、公開フラグが有効な起動の 1 回だけ（描き直し・作り直しで流れない）。閉の時は部品も読まない', async () => {
  for (const flagEnabled of [true, false]) {
    let calls = 0;
    let loaded = 0;
    const share = {};
    Object.defineProperty(share, 'removeAttachmentCopies', { enumerable: true, get: () => { loaded += 1; return async () => { calls += 1; }; } });
    const Boot = boot(flagEnabled, share);
    const first = await render(h(Boot, { n: 1 }));
    await settle();
    await first.rerender(h(Boot, { n: 2 }));
    await first.unmount();
    const again = await render(h(Boot, { n: 3 }));
    await settle();
    await again.unmount();
    assert.equal(calls, flagEnabled ? 1 : 0, String(flagEnabled));
    if (!flagEnabled) assert.equal(loaded, 0);
  }
});

test('起動の片付けの失敗は、起動を止めない', async () => {
  const Boot = boot(true, { removeAttachmentCopies: async () => { throw new Error('x'); } });
  const r = await render(h(Boot));
  await settle();
  await r.unmount();
});

test('静的：起動の時の import は増やさない（片付けの部品は押した後・起動の effect で読む）', () => {
  for (const file of ['../../stores/proplus-store.ts', '../../hooks/use-proplus.ts']) {
    const text = readFileSync(new URL(file, import.meta.url), 'utf8');
    assert.equal(/^import[^;]*(attachment-share|attachments-file-core)/m.test(text), false, file);
    assert.ok(/import\('@\/lib\/proplus\/attachment-share'\)/.test(text), file);
  }
});
