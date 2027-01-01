/**
 * 買い物マップと横断検索の配色（`design/app-colors-design-2026-12.md` §5-2）：記録の状態の札の色の組・場所のカードの頭・検索の種類ごとの色。
 * 画面は本物、端末の口と保存は代役。
 */
import { deepEqual } from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

import { h, host, load, render } from '../../tools/test-helpers/mini-render.mjs';
import { findAll, mountScreen, readSource, textOf } from '../lib/proplus/schedule-screen-harness.mjs';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const tokens = await import('../theme/tokens.ts');
const { color, featureColor } = tokens;
const flat = (style) => (Array.isArray(style) ? Object.assign({}, ...style.map(flat)) : style || {});
const at = '2026-12-01T00:00:00.000Z';

test('マップ：場所のカードの頭はマップの淡い地、記録の状態の札は候補・購入済みの組', async () => {
  const place = { id: 'p1', name: '店', lat: 35, lng: 139, coordSource: 'manual', applePlaceId: null, memo: '', tripId: 1, createdAt: at, updatedAt: at, deletedAt: null };
  const records = [0, 1].map((purchased) => ({ id: purchased + 1, trip_id: 1, memo: `記録${purchased}`, category: null, is_purchased: purchased, jpy_amount: 100, home_currency: 'JPY', created_at: '2026-12-08 10:00:00' }));
  // 代役の JSX の組み立て関数は `h`。地図の記録の行の引数 `h` と重なるので、名前を替えて読む
  const source = readSource(new URL('../app/proplus/map.tsx', import.meta.url)).replace('shown.map((h, i)', 'shown.map((row, i)').replace('key={h.id} record={h}', 'key={row.id} record={row}');
  const tree = mountScreen(source, {
    access: 'full', deviceTz: 'Asia/Tokyo', nowMs: 0, activeTrip: { id: 1, name: '旅', started_at: null, ended_at: null }, params: {},
    data: { events: [], places: [place], links: records.map((r) => ({ placeId: 'p1', historyId: r.id, tripId: 1 })) },
    requireOverrides: {
      'react-native': { Alert: {}, Pressable: 'Pressable', ScrollView: 'ScrollView', StyleSheet: { create: (x) => x }, View: 'View' },
      '@/components/proplus/map-canvas': { MapCanvas: 'MapCanvas' },
      '@/components/ui/GhostButton': { GhostButton: 'GhostButton' },
      '@/config/categories': await import('../config/categories.ts'),
      '@/hooks/use-trip-records': { useTripRecords: () => records },
      '@/hooks/use-stack-when-wrapped': { useStackWhenWrapped: () => ({ rowStyle: null, buttonStyle: (s) => s, onTitleLayout: () => {} }) },
      '@/lib/proplus/device-services': {},
      '@/lib/proplus/places-core': await import('../lib/proplus/places-core.ts'),
      '@/utils/format': { formatDisplayNumberText: (s) => s, formatHomeAmount: () => '¥100' },
    },
  }).render();
  const open = (n) => (n === null || typeof n !== 'object' ? n : typeof n.type === 'function' ? open(n.type(n.props)) : { ...n, children: n.children.map(open) });
  const drawn = open(tree);
  const pills = findAll(drawn, 'View')
    .filter((v) => v.children.length === 1 && v.children[0].type === 'ThemedText' && flat(v.props.style).paddingVertical === 2)
    .map((v) => [textOf(v), flat(v.props.style).backgroundColor, flat(v.children[0].props.style).color]);
  deepEqual(pills.sort(), [
    ['候補', color.candidateSoft, color.candidateTextOnSoft],
    ['購入済み', color.primarySoft, color.purchasedText],
  ].sort());
  const head = findAll(drawn, 'View').find((v) => v.children.some((c) => c.type === 'ThemedText' && textOf(c) === '店'));
  deepEqual(flat(head.props.style).backgroundColor, featureColor.map.soft);
});

test('横断検索：種類ごとの機能の色。持ち物・買い物は色を付けず、記録は買い物の色と記録のアイコン', async () => {
  const kinds = ['events', 'places', 'notes', 'listItems', 'reminders', 'attachments', 'history'];
  const groups = kinds.map((kind) => ({
    kind, count: 1, more: { kind: 'none' },
    rows: [{ key: `${kind}:1`, title: kind, excerpt: '', fact: null, scope: null, target: { kind: 'none' } }],
  }));
  const cards = [];
  const plain = [];
  const icons = load('components/domain/feature-icons.ts');
  const { RECORDS_ICON } = icons;
  const Screen = load('app/proplus/search.tsx', {
    'expo-router': { router: {} },
    'react-native': { ScrollView: host('scroll'), View: host('view') },
    '@/components/domain/feature-icons': icons,
    '@/components/domain/FeatureHead': { FeatureCard: ({ children, ...props }) => { cards.push(props); return h('card', null, children); } },
    '@/components/proplus/proplus-ui': { AccessNotice: () => null, joinSubParts: () => '', Notice: host('notice'), pp: {}, Row: ({ title }) => h('row', null, title) },
    '@/components/themed-text': { ThemedText: host('text') },
    '@/components/ui/EmptyState': { EmptyState: () => null },
    '@/components/ui/FormInput': { FormInput: () => null },
    '@/components/ui/KeyboardDoneBar': { KeyboardDoneBar: () => null },
    '@/components/ui/SectionCard': { SectionCard: ({ children }) => { plain.push(children.map((row) => row.props.title)); return h('plain', null, children); } },
    '@/hooks/use-all-trip-names': { useAllTripNames: () => ({}) },
    '@/hooks/use-ask-search-count': { useAskSearchCount: () => () => {} },
    '@/hooks/use-debounced-value': { useDebouncedValue: (v) => v },
    '@/hooks/use-history-memo-search': { useHistoryMemoSearch: () => ({}) },
    '@/hooks/use-proplus': { useProPlusAccess: () => 'full', useProPlusData: () => ({}) },
    '@/hooks/use-search-view': { useSearchView: () => ({ kind: 'results', groups, history: { status: 'idle' }, empty: false }) },
    '@/i18n': { useT: () => (key, params) => (params ? `${params.label}` : key), useAppLanguage: () => 'ja' },
    '@/i18n/region-format': { REGION_FORMAT: {} },
    '@/lib/proplus/device-services': { deviceTimeZone: () => 'Asia/Tokyo' },
    '@/lib/proplus/screen-flow-core': { createTapGate: () => ({ tap: () => true }), internalHref: (x) => x },
    '@/lib/proplus/search-screen-core': {
      factText: () => '', scopeText: () => '', groupHeadingCountKey: () => 'count', pickSearchTerm: () => '', resolveSearchScreen: () => ({ kind: 'ready', notice: null }),
      SEARCH_DEBOUNCE_MS: 0, SEARCH_QUERY_MAX_LENGTH: 100, SEARCH_NOTICE_KEYS: {}, SEARCH_GROUP_HEADINGS: Object.fromEntries(kinds.map((k) => [k, k])),
    },
    '@/utils/format': { formatDisplayNumberText: (s) => s },
    '@/utils/locale-date-core': { formatEventTimeLocal: () => '' },
  }).default;
  const view = await render(h(Screen));
  deepEqual(cards.map((c) => [c.title, c.feature, c.icon, c.heading]), [
    ['events', 'schedule', undefined, true],
    ['places', 'map', undefined, true],
    ['notes', 'note', undefined, true],
    ['reminders', 'reminder', undefined, true],
    ['attachments', 'attachment', undefined, true],
    ['history', 'shopping', RECORDS_ICON, true],
  ]);
  deepEqual(plain, [['listItems']]);
  await view.unmount();
});
