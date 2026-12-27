/**
 * H-X56：追加・編集（event-edit）と「貼り付けて追加」（import）の、終わりの欄の結線を**画面を偽の部品で実行して**固定する。
 * 打った値がどの欄に入るか（終了日 → 終了日・終了のタイムゾーン → 終了のタイムゾーン。開始の側は変わらない）・触れるか（editable）・
 * 終了側のチップが終了のタイムゾーンを書く事と読み上げの名前・終日でも終了日の欄が出る事。画面は `schedule-screen-harness.mjs` で描く（日本語）。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { findAll, loadExports, mountScreen, readSource, ProPlusErrorStub } from './schedule-screen-harness.mjs';

const S = await import('./import-screen-core.ts');
const ItineraryScreen = await import('./itinerary-screen-core.ts');
const ItineraryDraft = await import('./itinerary-draft-core.ts');
const ItineraryRead = await import('./itinerary-read-core.ts');
const C = await import('./import-core.ts');
const Events = await import('./events-screen-core.ts');
const EventOps = await import('./events-ops-core.ts');
const Common = await import('./edit-screen-common-core.ts');
const Opened = await import('./opened-trip-core.ts');
const AttachmentOwner = await import('./attachment-owner-core.ts');
const Flow = await import('./screen-flow-core.ts');
const DraftNotice = await import('./draft-notice-core.ts');
const TripEvents = await import('./trip-events-core.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator } = await import('../../i18n/i18n-core.ts');
const t = createTranslator(DICTIONARIES, 'ja');

const names = (...n) => Object.fromEntries(n.map((x) => [x, x]));
const DEVICE = 'Asia/Tokyo';
const PREVIOUS = {
  id: 'prev', tripId: 1, kind: 'other', title: '前', startsLocal: '2026-12-19T10:00', endsLocal: null, tz: 'Europe/Paris', allDay: false,
  placeId: null, memo: '', createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', deletedAt: null,
};

/** 画面を立ち上げる。`name` は `event-edit`・`import`。親が返すフォームの部品を続けて呼ぶ入口に替える（ハーネスは部品を展開しない） */
function mount(name, component, o = {}) {
  const src = readSource(new URL(`../../app/proplus/${name}.tsx`, import.meta.url));
  const expanded = `${src.replace(`export default function ${component}`, `function ${component}`)}
export default function Expanded() { const el = ${component}(); return el.type(el.props); }
`;
  const state = {
    params: o.params ?? {}, access: o.access ?? 'full', deviceTz: DEVICE, nowMs: 1_000_000, data: { events: [PREVIOUS], places: [] },
    activeTrip: { id: 1, name: '旅', started_at: '2026-12-20T00:00:00', ended_at: null },
  };
  state.requireOverrides = {
    'react-native': { ...names('ScrollView', 'View', 'Switch'), Alert: { alert: () => {} } },
    '@/components/proplus/attachment-entry': names('AttachmentEntry'),
    '@/components/proplus/trip-links': names('NoteEventLink', 'EventNotes'),
    '@/lib/proplus/attachment-owner-core': AttachmentOwner,
    '@/components/proplus/proplus-ui': { ProPlusError: ProPlusErrorStub, ...names('AccessNotice', 'Chip', 'Notice'), pp: {}, joinSubParts: (p) => p.filter(Boolean).join('・') },
    '@/components/proplus/map-link-paste-button': names('MapLinkPasteButton'),
    '@/components/ui/FormInput': names('FormInput'),
    '@/components/ui/GhostButton': names('GhostButton'),
    '@/components/ui/KeyboardDoneBar': names('KeyboardDoneBar'),
    '@/hooks/use-discard-guard': { useDiscardGuard: () => {} },
    '@/hooks/use-all-trip-names': { useAllTripNames: () => ({ trips: [] }) },
    '@/hooks/use-event-calendar': { useEventCalendar: () => ({}) },
    '@/hooks/use-proplus': { useContractLapsed: () => state.access === 'read_only', useNoContract: () => state.access !== 'full', useProPlusAccess: () => state.access, useProPlusData: () => ({ data: state.data, loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false }) },
    '@/hooks/use-apply-flow': { useApplyFlow: () => ({ busy: false, errors: [], deleting: false, run: () => {} }) },
    '@/lib/proplus/edit-screen-common-core': Common,
    '@/lib/proplus/events-ops-core': EventOps,
    '@/lib/proplus/events-screen-core': Events,
    '@/lib/proplus/import-core': C,
    '@/lib/proplus/import-screen-core': S,
    '@/lib/proplus/opened-trip-core': Opened,
    '@/lib/proplus/screen-flow-core': Flow,
    '@/lib/proplus/draft-notice-core': DraftNotice,
    '@/lib/proplus/trip-events-core': TripEvents,
    '@/components/proplus/itinerary-read-panel': names('ItineraryReadPanel'),
    '@/components/proplus/itinerary-review': names('ItineraryReview'),
    '@/lib/proplus/itinerary-screen-core': ItineraryScreen,
  };
  // 旅程の hook は本物を、公開フラグが偽の Build として動かす（`import-screen.test.mjs` と同じ）
  const forbidden = () => { throw new Error('公開フラグが偽の時は呼ばない'); };
  if (name === 'import') {
    state.extendRequire = (map) => ({
      '@/hooks/use-itinerary-import': loadExports(readSource(new URL('../../hooks/use-itinerary-import.ts', import.meta.url)), {
        ...map,
        'react-native': { AppState: { addEventListener: () => ({ remove() {} }) } },
        '@/config/feature-flags': { SHOW_ITINERARY_IMPORT: false, DEV_PRO_PLUS_PREVIEW: false, PRO_PLUS_QA: false },
        '@/lib/ai/ai-gateway-client': { getAiGateway: forbidden },
        '@/lib/ai/ai-itinerary-consent': { hasAiItineraryConsent: forbidden, saveAiItineraryConsent: forbidden },
        '@/lib/proplus/itinerary-draft-core': ItineraryDraft,
        '@/lib/proplus/itinerary-read-core': ItineraryRead,
        '@/lib/proplus/itinerary-screen-core': ItineraryScreen,
        '@/lib/proplus/proplus-store-core': { newLocalId: forbidden },
      }),
    });
  }
  const m = mountScreen(expanded, state);
  const all = (type) => findAll(m.render(), type);
  return {
    all,
    input: (key) => all('FormInput').find((n) => n.props.label === t(key)),
    type: (key, value) => all('FormInput').find((n) => n.props.label === t(key)).props.onChangeText(value),
    chip: (a11y) => all('Chip').find((n) => n.props.accessibilityLabel === a11y),
  };
}

/** 時刻ありの予定の欄が出た状態にする。`fill` は開始の日・時刻・終了の時刻を打つ */
const SCREENS = [
  ['event-edit', (o) => {
    const s = mount('event-edit', 'EventEditScreen', o);
    return s;
  }, (s) => { s.type('proplus.event.date.label', '2026-12-20'); s.type('proplus.event.start.label', '10:00'); s.type('proplus.event.end.label', '12:00'); }],
  ['import', (o) => {
    const s = mount('import', 'ImportScreen', o);
    s.all('MapLinkPasteButton')[0]?.props.onPaste('店\nhttps://maps.app.goo.gl/AbC123');
    return s;
  }, (s) => { s.type('proplus.event.date.label', '2026-12-20'); s.type('proplus.event.start.label', '10:00'); s.type('proplus.event.end.label', '12:00'); }],
];

for (const [name, open, fill] of SCREENS) {
  const value = (s, key) => s.input(key).props.value;

  test(`${name}：終了日と終了のタイムゾーンに打った値はその欄に入る。開始の日とタイムゾーンは変わらない。欄は触れて、読み上げの名前がある`, () => {
    const s = open();
    fill(s);
    const before = [value(s, 'proplus.event.date.label'), value(s, 'proplus.event.tz.label')];
    s.type('proplus.event.endDate.label', '2026-12-22');
    s.type('proplus.event.endTz.label', 'Asia/Bangkok');
    assert.equal(value(s, 'proplus.event.endDate.label'), '2026-12-22');
    assert.equal(value(s, 'proplus.event.endTz.label'), 'Asia/Bangkok');
    assert.deepEqual([value(s, 'proplus.event.date.label'), value(s, 'proplus.event.tz.label')], before);
    for (const key of ['proplus.event.endDate.label', 'proplus.event.endTz.label']) {
      assert.equal(s.input(key).props.editable, true, key);
      assert.equal(s.input(key).props.accessibilityLabel, t(key), key);
    }
  });

  test(`${name}：終了側の「この端末」「前の予定」のチップは終了のタイムゾーンを書き、名前に「終了のタイムゾーン」が入る`, () => {
    const s = open();
    fill(s);
    const before = value(s, 'proplus.event.tz.label');
    for (const [key, zone] of [['proplus.event.tz.previous', 'Europe/Paris'], ['proplus.event.tz.device', DEVICE]]) {
      const chip = s.chip(`${t('proplus.event.endTz.label')}・${t(key, { tz: zone })}`);
      assert.ok(chip, key);
      chip.props.onPress();
      assert.equal(value(s, 'proplus.event.endTz.label'), zone, key);
      assert.equal(value(s, 'proplus.event.tz.label'), before, key);
      assert.equal(s.chip(`${t('proplus.event.endTz.label')}・${t(key, { tz: zone })}`).props.selected, true, key);
    }
  });
}

test('event-edit：終日にしても終了日の欄は出て、打てる。終了のタイムゾーンの欄は出ない', () => {
  const s = SCREENS[0][1]();
  s.all('Switch')[0].props.onValueChange(true);
  assert.equal(s.input('proplus.event.start.label'), undefined);
  assert.equal(s.input('proplus.event.endTz.label'), undefined);
  s.type('proplus.event.endDate.label', '2026-12-22');
  assert.equal(s.input('proplus.event.endDate.label').props.value, '2026-12-22');
});

test('import：開始と終了の時刻が空（終日）でも終了日の欄は出て、打てる', () => {
  const s = SCREENS[1][1]();
  assert.equal(s.input('proplus.event.end.label'), undefined);
  s.type('proplus.event.endDate.label', '2026-12-22');
  assert.equal(s.input('proplus.event.endDate.label').props.value, '2026-12-22');
});

test('event-edit：閲覧のみでは、終了日と終了のタイムゾーンの欄は触れない（打っても変わらない）', () => {
  const s = mount('event-edit', 'EventEditScreen', { access: 'read_only', params: { id: 'prev' } });
  const input = s.input('proplus.event.endDate.name');
  assert.equal(input.props.editable, false);
  input.props.onChangeText('2026-12-22');
  assert.equal(s.input('proplus.event.endDate.name').props.value, '');
});
