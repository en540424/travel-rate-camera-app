/**
 * PX-05（監査 A-5）：予定・地図の「まだありません」は、読み込み中は読み込みの表示、書けない時は閲覧のみ用の文。読めなかった時は空の文を出さない。
 */
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

import { findAll, mountScreen, readSource, textOf } from './schedule-screen-harness.mjs';

register('./ts-resolve-hook.mjs', import.meta.url);
const { createTranslator } = await import('../../i18n/i18n-core.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');

const t = createTranslator(DICTIONARIES, 'ja');
/** 地図の画面だけが取り込む物の偽物 */
const MAP_OVERRIDES = {
  'react-native': { Alert: { alert() {} }, Pressable: 'Pressable', ScrollView: 'ScrollView', StyleSheet: { create: (x) => x }, View: 'View' },
  '@/components/proplus/map-canvas': { MapCanvas: 'MapCanvas' },
  '@/components/ui/GhostButton': { GhostButton: 'GhostButton' },
  '@/config/categories': await import('../../config/categories.ts'),
  '@/hooks/use-trip-records': { useTripRecords: () => [] },
  '@/hooks/use-stack-when-wrapped': { useStackWhenWrapped: () => ({ rowStyle: null, buttonStyle: (s) => s, onTitleLayout: () => {} }) },
  '@/hooks/use-stack-when-wrapped': { useStackWhenWrapped: () => ({ rowStyle: null, buttonStyle: (s) => s, onTitleLayout: () => {} }) },
  '@/lib/proplus/device-services': { getCurrentLocation: async () => ({ status: 'denied' }), openExternalUrl: async () => true },
  '@/lib/proplus/places-core': await import('./places-core.ts'),
  '@/theme/tokens': await import('../../theme/tokens.ts'),
  '@/utils/format': { formatDisplayNumberText: (s) => s, formatHomeAmount: () => '' },
};
const base = (o) => ({
  access: 'full', blocked: null, status: 'ready', deviceTz: 'Asia/Tokyo', nowMs: Date.parse('2026-12-08T10:00:00+09:00'),
  activeTrip: { id: 1, name: '旅', started_at: null, ended_at: null }, params: {}, data: { events: [], places: [] }, ...o,
});

for (const [file, key] of [['schedule', 'proplus.schedule'], ['map', 'proplus.map']]) {
  const source = readSource(new URL(`../../app/proplus/${file}.tsx`, import.meta.url));
  const draw = (o) => {
    const tree = mountScreen(source, base({ ...(file === 'map' ? { requireOverrides: MAP_OVERRIDES } : {}), ...o })).render();
    return {
      empty: findAll(tree, 'EmptyState').map((e) => [e.props.title, e.props.body]),
      loading: findAll(tree, 'ThemedText').map(textOf).includes(t('proplus.ui.loading')),
    };
  };
  test(`${file}：書ける時は今までどおり促す文、閲覧のみ・権利なしは閲覧のみ用の文`, () => {
    assert.deepEqual(draw().empty, [[t(`${key}.empty.title`), t(`${key}.empty.body`)]]);
    assert.deepEqual(draw({ access: 'read_only' }).empty, [[t(`${key}.empty.title`), t(`${key}.empty.readOnly`)]]);
    // 期待の変更：権利もデータも無い人には案内だけ（空の表示も出さない）
    assert.deepEqual(draw({ access: 'upsell' }).empty, []);
  });
  test(`${file}：読み込み中は読み込みの表示だけ。読めなかった時は空の文も読み込みの表示も出さない`, () => {
    for (const status of ['idle', 'loading']) assert.deepEqual(draw({ status }), { empty: [], loading: true }, status);
    assert.deepEqual(draw({ status: 'blocked', blocked: 'read_error' }), { empty: [], loading: false });
  });
}
