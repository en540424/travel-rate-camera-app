/**
 * リスト・メモ・リマインダー・添付の画面の配色（`design/app-colors-design-2026-12.md` §5-2）。画面・帯・行・札・旅行の色の決めは本物のソースで描く。
 * - 別の旅行を開いた時の点は、その旅行の色。使用中の旅行の色はどこにも出ない
 * - 旅行名が文に無い帯（日常の買い物・持ち主で絞った添付・使用中の旅行へ写す画面）に点は付かない
 * - 持ち物と買い物で色が替わる。範囲の札は緑のまま
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { register } from 'node:module';
import { dirname, join, posix } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { h, host, load, render } from '../../tools/test-helpers/mini-render.mjs';

globalThis.__DEV__ = false;
register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { DICTIONARIES } = await import('../i18n/dict/index.ts');
const { createTranslator } = await import('../i18n/i18n-core.ts');
const { EMPTY_PROPLUS_STATE_V2 } = await import('../lib/proplus/proplus-v2-core.ts');
const tokens = await import('../theme/tokens.ts');
const tripColors = await import('../config/trip-colors.ts');
const t = createTranslator(DICTIONARIES, 'ja');
const { color, featureColor, tripPalette } = tokens;

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..');
async function loadReal(path, stubs) {
  const modules = { ...stubs };
  for (const [, name] of readFileSync(join(SRC, path), 'utf8').matchAll(/^(?:import|export)\s+(?!type\b)[^;]*?from '([^']+)';/gm)) {
    if (name === 'react' || name in modules) continue;
    const base = name.startsWith('@/') ? name.slice(2) : posix.join(posix.dirname(path), name);
    const file = [`${base}.ts`, `${base}.tsx`, `${base}/index.ts`].find((f) => existsSync(join(SRC, f)));
    modules[name] = await import(pathToFileURL(join(SRC, file)).href);
  }
  return load(path, modules);
}

const AT = '2026-12-01T00:00:00.000Z';
const STAMP = { createdAt: AT, updatedAt: AT, deletedAt: null };
const ITEM = { id: 'i1', listKind: 'packing', tripId: 2, title: '充電器', quantity: 1, category: null, phase: null, placeId: null, checked: false, checkChangedAt: null, memo: '', sortKey: 1, ...STAMP };
const DATA = {
  ...EMPTY_PROPLUS_STATE_V2,
  events: [{ id: 'e1', tripId: 2, kind: 'sightseeing', title: '予定の名前', startsLocal: '2026-12-28T10:00', endsLocal: null, tz: 'Asia/Tokyo', allDay: false, placeId: null, memo: '', ...STAMP }],
  listItems: [ITEM, { ...ITEM, id: 'i2', listKind: 'shopping', title: 'お土産' }, { ...ITEM, id: 'i3', listKind: 'shopping', tripId: null, title: '洗剤' }],
  notes: [{ id: 'n1', tripId: 2, eventId: null, title: 'メモの題', body: '本文', pinned: false, sortKey: 1, ...STAMP }],
  reminders: [{ id: 'r1', tripId: 2, target: { type: 'none' }, title: '薬を飲む', trigger: { kind: 'absolute', atLocal: '2026-12-29T08:30', tz: 'Asia/Seoul' }, enabled: true, doneAt: null, ...STAMP }],
  attachments: ['image', 'url', 'pdf', 'file'].map((kind, n) => ({
    id: `a${n}`, tripId: 2, owner: { type: 'trip' }, kind, title: `添付${kind}`, ...(kind === 'url' ? { url: 'https://example.com/' } : { relPath: `attachments/a${n}`, mime: 'x/y', byteSize: 1 }), ...STAMP,
  })),
};
const ACTIVE = { id: 1, name: '使用中の旅行', color: 'sakura', started_at: null, ended_at: null };
const OPENED = { id: 2, name: '開いた旅行', color: 'forest', ended: false, started_at: null, ended_at: null };

const drawn = [];
const flat = (style) => (Array.isArray(style) ? Object.assign({}, ...style.map(flat)) : typeof style === 'function' ? flat(style({ pressed: false })) : style || {});
const record = (kind) => function Recorded(props) {
  drawn.push({ kind, props, style: flat(props.style) });
  const children = typeof props.children === 'function' ? props.children({ pressed: false }) : props.children;
  return h(kind, null, children);
};
const reactNative = {
  Platform: { OS: 'ios' }, Alert: { alert() {} }, StyleSheet: { create: (x) => x },
  View: record('view'), ScrollView: host('scroll'), Pressable: record('pressable'), Switch: () => null,
};
const nothing = () => null;
const button = ({ title }) => h('button', null, title);
const themed = { ThemedText: record('text') };

const proplusUi = (expoRouter, proplusHooks) => loadReal('components/proplus/proplus-ui.tsx', {
  'expo-router': expoRouter, 'react-native': reactNative, '@/components/themed-text': themed, '@/components/ui/LineIcon': { LineIcon: () => null }, '@/hooks/use-proplus': proplusHooks,
  '@/hooks/use-announce': { useAnnounce() {}, useAnnounceTogether() {} }, '@/i18n': { useT: () => t }, '@/theme/tokens': tokens,
});

async function draw(file, { params = {}, access = 'full' } = {}) {
  drawn.length = 0;
  const expoRouter = { router: { push() {} }, useLocalSearchParams: () => params, useIsFocused: () => true };
  const proplusHooks = {
    useProPlusAccess: () => access, useNoContract: () => false, useRightsSettled: () => true, useRightsState: () => 'settled',
    useRetryRights: () => ({ busy: false, retry() {} }),
    useProPlusData: () => ({ data: DATA, loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, source: 'v2' }),
  };
  const colorIcon = load('components/domain/ColorIcon.tsx', { 'react-native': reactNative, 'expo-symbols': { SymbolView: record('symbol') }, '@/theme/tokens': tokens });
  const head = load('components/domain/FeatureHead.tsx', {
    'react-native': reactNative, 'expo-symbols': { SymbolView: record('symbol') }, '@/theme/tokens': tokens, '@/config/trip-colors': tripColors,
    '@/components/domain/ColorIcon': colorIcon, '@/components/domain/feature-icons': load('components/domain/feature-icons.ts'),
    '@/components/themed-text': themed, '@/components/ui/LineIcon': { LineIcon: () => null },
  });
  const ui = await proplusUi(expoRouter, proplusHooks);
  const Screen = (await loadReal(`app/proplus/${file}.tsx`, {
    'expo-router': expoRouter,
    'react-native': reactNative,
    '@/components/domain/FeatureHead': head,
    '@/components/proplus/proplus-ui': ui,
    '@/components/themed-text': themed, '@/components/ui/LineIcon': { LineIcon: () => null },
    '@/components/navigation/open-tab': { openTab() {} },
    '@/components/proplus/assist-entry': { AssistEntry: nothing },
    '@/components/proplus/attachment-entry': { AttachmentEntry: nothing },
    '@/components/proplus/trip-links': { NoteEventLink: nothing },
    '@/components/proplus/no-trip-guide': { NoTripGuide: nothing },
    '@/components/proplus/notification-permission-notice': { NotificationPermissionNotice: nothing },
    '@/components/ui/EmptyState': { EmptyState: nothing },
    '@/components/ui/FormInput': { FormInput: record('input') },
    '@/components/ui/GhostButton': { GhostButton: button },
    '@/components/ui/KeyboardDoneBar': { KeyboardDoneBar: nothing },
    '@/components/ui/PrimaryButton': { PrimaryButton: button },
    '@/components/ui/SecondaryButton': { SecondaryButton: button },
    '@/components/ui/SectionCard': { SectionCard: host('card') },
    '@/hooks/use-all-trip-names': { useAllTripNames: () => ({ status: 'ready', trips: [] }) },
    '@/hooks/use-apply-flow': { useApplyFlow: () => ({ busy: false, errors: [], deleting: false, run() {}, clearErrors() {} }) },
    '@/hooks/use-attachment-document-add': { documentAddAvailable: () => false },
    '@/hooks/use-now': { useNow: () => new Date('2026-12-26T00:00:00.000Z') },
    '@/hooks/use-opened-trip': { useOpenedTrip: (route) => (route.kind === 'id' ? { status: 'ready', trip: OPENED } : { status: 'idle', trip: null }) },
    '@/hooks/use-proplus': proplusHooks,
    '@/hooks/use-stack-when-wrapped': { useStackWhenWrapped: () => ({ rowStyle: {}, buttonStyle: () => ({}), onTitleLayout() {} }) },
    '@/i18n': { useT: () => t },
    '@/lib/proplus/device-services': { deviceTimeZone: () => 'Asia/Tokyo' },
    '@/stores/record-name-handoff': { putRecordName() {} },
    '@/stores/trip-store': { useTripStore: (pick) => pick({ activeTrip: ACTIVE }) },
    '@/theme/tokens': tokens,
    '@/utils/format': { formatDisplayNumberText: (s) => s },
  })).default;
  const r = await render(h(Screen));
  const text = r.text();
  await r.unmount();
  return text;
}

const painted = () => drawn.flatMap((d) => [d.style.backgroundColor, d.style.borderColor, d.style.color, d.props.tintColor]).filter(Boolean);
const dots = () => drawn.filter((d) => d.kind === 'view' && d.style.width === 10 && d.style.height === 10).map((d) => d.style.backgroundColor);
const textStyle = (words) => drawn.find((d) => d.kind === 'text' && [d.props.children].flat().join('') === words)?.style;
const chip = (label) => drawn.find((d) => d.kind === 'pressable' && d.props.accessibilityState && 'selected' in d.props.accessibilityState && d.props.children.props.children === label);
const noTripColor = (id) => ok(!painted().some((c) => c === tripPalette[id].base || c === tripPalette[id].soft), `${id} の色が出ている`);

const LISTS = [
  ['notes', 'note', t('proplus.notes.subtitle', { name: OPENED.name })],
  ['reminders', 'reminder', t('proplus.reminders.subtitle', { name: OPENED.name })],
  ['attachments', 'attachment', t('proplus.attachments.subtitle', { name: OPENED.name })],
  ['lists', 'packing', t('proplus.lists.subtitle.packing', { name: OPENED.name })],
];

for (const [file, feature, line] of LISTS) {
  test(`${file}：別の旅行を開くと帯の点はその旅行の色で、使用中の旅行の色は出ない`, async () => {
    await draw(file, { params: { tripId: '2' } });
    equal(textStyle(line).color, featureColor[feature].onSoft);
    deepEqual(dots(), [tripPalette.forest.base]);
    noTripColor('sakura');
  });
}

test('reminders：「次に鳴る」の案内はリマインダーの淡い地', async () => {
  const text = await draw('reminders', { params: { tripId: '2' } });
  ok(text.includes('薬を飲む'));
  const at = drawn.findIndex((d) => d.kind === 'view' && d.style.backgroundColor === featureColor.reminder.soft && d.style.padding === tokens.spacing.md && d.style.gap === undefined);
  ok(at >= 0);
  equal(drawn.slice(at).find((d) => d.kind === 'text').style.color, featureColor.reminder.onSoft);
});

test('札の色（tone）は、選んでいて押せる時だけ。押せない札は押せない形の色のまま', async () => {
  const { Chip } = await proplusUi({ useIsFocused: () => true }, {});
  const tone = { bg: '#111111', border: '#222222', fg: '#333333' };
  const colors = async (props) => {
    drawn.length = 0;
    const r = await render(h(Chip, { label: 'x', onPress() {}, ...props }));
    await r.unmount();
    return painted();
  };
  deepEqual(await colors({ selected: true, tone }), [tone.bg, tone.border, tone.fg]);
  deepEqual(await colors({ selected: false, tone }), await colors({ selected: false }));
  deepEqual(await colors({ selected: true, disabled: true, tone }), await colors({ selected: true, disabled: true }));
});

test('行の頭の四角：メモ・リマインダー・添付は機能の色。持ち物には付けない', async () => {
  // 帯の濃い四角（同じ大きさ）は除く
  const tiles = () => drawn.filter((d) => d.kind === 'view' && d.style.width === 32 && !Object.values(featureColor).some((f) => f.strong === d.style.backgroundColor));
  for (const [file, feature, count] of [['notes', 'note', 1], ['reminders', 'reminder', 1], ['attachments', 'attachment', 4], ['lists', 'packing', 0]]) {
    await draw(file, { params: { tripId: '2' } });
    deepEqual(tiles().map((d) => d.style.backgroundColor), Array(count).fill(featureColor[feature].soft), file);
  }
  await draw('attachments', { params: { tripId: '2' } });
  deepEqual(drawn.filter((d) => d.kind === 'symbol' && d.props.size === 18).map((d) => d.props.name.ios), ['photo', 'link', 'doc', 'doc']);
});

test('lists：持ち物と買い物で帯・進みのカード・種類の札の色が替わる。範囲の札は緑のまま。日常には点が無い', async () => {
  for (const kind of ['packing', 'shopping']) {
    const other = kind === 'packing' ? 'shopping' : 'packing';
    const tone = featureColor[kind];
    await draw('lists', { params: { tripId: '2', kind } });
    equal(textStyle(t(`proplus.lists.subtitle.${kind}`, { name: OPENED.name })).color, tone.onSoft);
    equal(textStyle(t('proplus.lists.progress', { checked: 0, total: 1 })).color, tone.onSoft);
    const on = chip(t(`proplus.lists.${kind}.title`));
    deepEqual([on.style.backgroundColor, on.style.borderColor], [tone.soft, tone.strong]);
    equal(chip(t(`proplus.lists.${other}.title`)).style.backgroundColor, color.card);
    ok(!painted().includes(featureColor[other].soft), `${other} の色が残っている`);
  }
  await draw('lists', { params: { tripId: '2', kind: 'shopping', scope: 'daily' } });
  equal(textStyle(t('proplus.lists.subtitle.daily')).color, featureColor.shopping.onSoft);
  deepEqual(dots(), []);
  noTripColor('sakura');
  noTripColor('forest');
  equal(chip(t('proplus.lists.scope.daily')).style.backgroundColor, color.primary);
});

test('attachments：持ち主で絞った帯には旅行の点が無い', async () => {
  await draw('attachments', { params: { tripId: '2', owner: 'event:e1' } });
  equal(textStyle(t('proplus.attachments.subtitle.event', { title: '予定の名前' })).color, featureColor.attachment.onSoft);
  deepEqual(dots(), []);
});

test('lists-copy：写す先の名前が文に在る時だけ、その旅行の色の点', async () => {
  await draw('lists-copy', { params: { tripId: '2' } });
  deepEqual(dots(), [tripPalette.forest.base]);
  noTripColor('sakura');
  await draw('lists-copy');
  equal(textStyle(t('proplus.lists.copy.intro')).color, featureColor.packing.onSoft);
  deepEqual(dots(), []);
});

test('編集の最初の欄：名前はカードの題に出て、欄の読み上げの名前は同じ。見出しは機能の色', async () => {
  for (const [file, params, name, feature, heading] of [
    ['notes-edit', { id: 'n1' }, t('proplus.notes.field.title'), 'note', t('proplus.notes.field.event')],
    ['lists-edit', { id: 'i1' }, t('proplus.lists.field.title'), 'packing', t('proplus.lists.field.category')],
    ['lists-edit', { id: 'i2' }, t('proplus.lists.field.title'), 'shopping', null],
    ['reminders-edit', { id: 'r1' }, t('proplus.reminders.field.title'), 'reminder', t('proplus.reminders.field.trigger')],
  ]) {
    await draw(file, { params });
    equal(textStyle(name).color, featureColor[feature].onSoft, file);
    const first = drawn.find((d) => d.kind === 'input');
    deepEqual([first.props.label, first.props.accessibilityLabel], [undefined, name], file);
    if (heading !== null) equal(textStyle(heading).color, featureColor[feature].onSoft, file);
  }
});
