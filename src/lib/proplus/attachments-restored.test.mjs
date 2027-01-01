/**
 * H-X82 ①：Pro+ のデータを控え（`.bak`）から読んだ時だけ、添付の一覧で知らせる。画面は本物のソースで描き、読み込みは本物の `readProPlusStateV2`。
 */
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

import { h, host, load, render } from '../../../tools/test-helpers/mini-render.mjs';
import { createFakeEnv } from './proplus-fake-io.mjs';

globalThis.__DEV__ = false;
register('./ts-resolve-hook.mjs', import.meta.url);

const REAL = {};
for (const spec of ['@/lib/proplus/attachment-owner-core', '@/lib/proplus/attachments-screen-core', '@/lib/proplus/opened-trip-core', '@/lib/proplus/screen-flow-core']) {
  REAL[spec] = await import(new URL(`../../${spec.slice(2)}.ts`, import.meta.url));
}
const C = await import('./proplus-storage-core.ts');
const { EMPTY_PROPLUS_STATE_V2 } = await import('./proplus-v2-core.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator, APP_LANGUAGES } = await import('../../i18n/i18n-core.ts');
const L = C.makeNativeLayout('file:///d/');

async function shown(source, lang = 'ja', given) {
  const t = createTranslator(DICTIONARIES, lang);
  const store = given ?? { data: EMPTY_PROPLUS_STATE_V2, loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, source };
  const screen = load('app/proplus/attachments.tsx', {
    '@/components/domain/FeatureHead': { FeatureBand: ({ text }) => h('band', null, text), FeatureCard: ({ title, children }) => h('head-card', null, h('text', null, title), children), FeatureTile: () => null },
    'expo-router': { router: { push() {} }, useLocalSearchParams: () => ({}) },
    'react-native': { ScrollView: host('scroll'), View: host('view') },
    '@/components/proplus/no-trip-guide': { NoTripGuide: host('guide') },
    '@/components/proplus/proplus-ui': { AccessNotice: () => null, joinSubParts: () => '', Notice: ({ children }) => h('notice', null, `[${children}]`), pp: {}, Row: host('row') },
    '@/components/themed-text': { ThemedText: host('text') },
    '@/components/ui/EmptyState': { EmptyState: () => null },
    '@/components/ui/PrimaryButton': { PrimaryButton: () => null },
    '@/components/ui/SectionCard': { SectionCard: host('card') },
    '@/hooks/use-attachment-document-add': { documentAddAvailable: () => false },
    '@/hooks/use-opened-trip': { useOpenedTrip: () => undefined },
    '@/hooks/use-proplus': { useProPlusAccess: () => 'full', useProPlusData: () => store },
    '@/hooks/use-stack-when-wrapped': { useStackWhenWrapped: () => ({ rowStyle: null, buttonStyle: (s) => s, onTitleLayout: () => {} }) },
    '@/i18n': { useT: () => t },
    ...REAL,
    '@/stores/trip-store': { useTripStore: (sel) => sel({ activeTrip: { id: 7, name: 'x', ended_at: null } }) },
    '@/utils/format': { formatDisplayNumberText: String },
  }).default;
  const view = await render(h(screen));
  const text = view.text();
  await view.unmount();
  return text.includes(`[${t('proplus.attachments.restored')}]`);
}

test('控えから読んだ時だけ知らせる（13 の表示言語）', async () => {
  for (const lang of APP_LANGUAGES) assert.equal(await shown('v2_bak', lang), true, lang);
  for (const source of ['v2', 'v2_tmp', 'v1', null]) assert.equal(await shown(source), false, String(source));
});

test('「控えから読んだ」になるのは、本体が無くて `.bak` だけが読める時（本体が壊れている時は読めない扱い）', async () => {
  const env = createFakeEnv();
  await C.saveProPlusStateV2(env.io, L, EMPTY_PROPLUS_STATE_V2);
  await C.saveProPlusStateV2(env.io, L, EMPTY_PROPLUS_STATE_V2);
  const source = async () => {
    const r = await C.readProPlusStateV2(env.io, L);
    return r.status === 'ok' ? r.source : r.status;
  };
  assert.equal(await source(), 'v2');
  env.files.set(L.v2.main, { text: '{broken', mtimeMs: 0 });
  assert.equal(await source(), 'blocked');
  env.files.delete(L.v2.main);
  assert.equal(await source(), 'v2_bak');
});

test('本物の store が、読み込みの元（source）を画面へ渡す：控えから読むと知らせが出る', async () => {
  const env = createFakeEnv();
  await C.saveProPlusStateV2(env.io, L, EMPTY_PROPLUS_STATE_V2);
  await C.saveProPlusStateV2(env.io, L, EMPTY_PROPLUS_STATE_V2);
  env.files.delete(L.v2.main);
  const { useProPlusStore } = load('stores/proplus-store.ts', {
    '@/i18n': { getT: () => createTranslator(DICTIONARIES, 'ja') },
    '@/lib/proplus/notification-bridge': { notificationBridge: () => null },
    '@/lib/proplus/proplus-engine-core': await import('./proplus-engine-core.ts'),
    '@/lib/proplus/proplus-store-actions-core': await import('./proplus-store-actions-core.ts'),
    '@/lib/proplus/proplus-storage': { proPlusPlatform: { io: env.io, kv: env.kv, layout: L, attachmentsEnabled: false } },
    '@/lib/proplus/record-delete-signal': { onRecordsDeleted: () => {} },
    '@/lib/proplus/proplus-store-core': await import('./proplus-store-core.ts'),
    '@/lib/proplus/share-inbox': { shareInbox: () => null },
    '@/lib/proplus/widget-bridge': { appleCompanion: () => null },
  });
  useProPlusStore.getState().setAccess('full');
  await useProPlusStore.getState().load();
  const store = useProPlusStore.getState();
  assert.equal(store.source, 'v2_bak');
  assert.equal(await shown(undefined, 'ja', store), true);
});
