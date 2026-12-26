/**
 * H-X87：予定の時刻帯。地名の候補の札と、「この端末」の既定のままの新しい予定を保存の前に 1 回確かめる事。画面は本物のソースで描く。
 */
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

import { h, host, load, render } from '../../../tools/test-helpers/mini-render.mjs';

globalThis.__DEV__ = false;
register('./ts-resolve-hook.mjs', import.meta.url);

const REAL = {};
for (const spec of [
  '@/theme/tokens', '@/lib/proplus/attachment-owner-core', '@/lib/proplus/edit-screen-common-core', '@/lib/proplus/events-ops-core', '@/lib/proplus/events-screen-core',
  '@/lib/proplus/opened-trip-core', '@/lib/proplus/schedule-nav-core', '@/lib/proplus/screen-flow-core', '@/lib/proplus/trip-events-core',
]) {
  REAL[spec] = await import(new URL(`../../${spec.slice(2)}.ts`, import.meta.url));
}
const { zoneCandidates } = REAL['@/lib/proplus/events-screen-core'];
const { EMPTY_PROPLUS_STATE_V2 } = await import('./proplus-v2-core.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator } = await import('../../i18n/i18n-core.ts');
const t = createTranslator(DICTIONARIES, 'ja');
const { CHIP_PLACES } = await import('./zone-chip-places-core.ts');
const { fold } = await import('./itinerary-line-core.ts');
const { zoneTextSupports } = await import('./itinerary-zone-core.ts');
const { isValidTimeZone } = REAL['@/lib/proplus/trip-events-core'];
const candidate = (place, tz) => t('proplus.event.tz.candidate', { place, tz });

test('地名の候補：打った地名の時刻帯が出る。今の値と同じ物・打ちかけ・空・長すぎる字は出ない', () => {
  for (const word of ['パリ', 'Paris', ' paris ', '巴黎', '파리', 'ＰＡＲＩＳ']) assert.deepEqual(zoneCandidates(word), ['Europe/Paris'], word);
  // 表の語を含むだけの字は出さない（違う土地の札が出る）
  for (const word of ['タイペイ', 'タイナン', 'タイムズスクエア', '中国地方', '東京からパリ', 'パリ 1 区']) assert.deepEqual(zoneCandidates(word), [], word);
  for (const [word, zone] of [['タイ', 'Asia/Bangkok'], ['台北', 'Asia/Taipei'], ['中国', 'Asia/Shanghai'], ['Roma', 'Europe/Rome'], ['Hong Kong', 'Asia/Hong_Kong'], ['New York', 'America/New_York']]) assert.deepEqual(zoneCandidates(word), [zone], word);
  for (const word of ['', '   ', 'Par', 'Europe/Paris', 'Asia/Tokyo', 'Europe/Rome', `パリ${'a'.repeat(60)}`]) assert.deepEqual(zoneCandidates(word), [], word);
});

test('地名の候補：13 言語の入力の見本に書いた地名は、その言語でも候補になる', () => {
  for (const [lang, dict] of Object.entries(DICTIONARIES)) {
    const sample = dict['proplus.event.tz.placeholderPlace'];
    const words = sample.replace(/Europe\/Paris/, '').split(/[\s,、：:.()（）]+/);
    assert.ok(words.some((w) => zoneCandidates(w).includes('Europe/Paris')), `${lang}: ${sample}`);
  }
});

test('札だけの表：全部の語が、打つとその時刻帯 1 つだけになる。時刻帯は Intl と保存の検査が受ける名前', () => {
  for (const [re, zone] of CHIP_PLACES) {
    assert.ok(isValidTimeZone(zone), zone);
    assert.doesNotThrow(() => new Intl.DateTimeFormat('en-US', { timeZone: zone }), zone);
    for (const word of re.source.replace(/\\\./g, '.').split('|')) {
      assert.equal(fold(word), word, `fold の後の形で書く：${word}`);
      assert.deepEqual(zoneCandidates(word), [zone], word);
    }
  }
});

test('札だけの表：旅行先の地名で札が出る。2 つ以上の時刻帯に当たる地名・国は出さない。取り込みの根拠の判定は変えない', () => {
  for (const [word, zone] of [
    ['グアム', 'Pacific/Guam'], ['Bali', 'Asia/Makassar'], ['ドバイ', 'Asia/Dubai'], ['シドニー', 'Australia/Sydney'], ['Manila', 'Asia/Manila'], ['バルセロナ', 'Europe/Madrid'],
    ['プーケット', 'Asia/Bangkok'], ['釜山', 'Asia/Seoul'], ['北海道', 'Asia/Tokyo'], ['沖縄', 'Asia/Tokyo'], ['Zurich', 'Europe/Zurich'], ['Zürich', 'Europe/Zurich'], ['セブ島', 'Asia/Manila'], ['Washington D.C.', 'America/New_York'],
  ]) assert.deepEqual(zoneCandidates(word), [zone], word);
  for (const word of ['Portland', 'San Jose', 'Birmingham', 'Santiago', 'Georgia', 'Valencia', 'Naples', 'ワシントン', 'アメリカ', 'USA', 'Australia', 'オーストラリア', 'Canada', 'カナダ', 'Mexico', 'Brazil', 'Russia', 'Indonesia', 'インドネシア', 'Portugal']) assert.deepEqual(zoneCandidates(word), [], word);
  // 札の表は根拠の判定には使わない（今までどおり「地名かもしれない」）
  assert.equal(zoneTextSupports('グアム', 'Europe/Paris', '2026-12-21'), 'unsure');
});

test('13 言語：案内の文の例の地名で Europe/Paris の札が出る。誤りの文にも例がある。札の文は打った字と時刻帯', () => {
  for (const [lang, dict] of Object.entries(DICTIONARIES)) {
    const words = dict['proplus.event.tz.hint'].replace(/Europe\/Paris|Asia\/Dubai/g, '').split(/[\s,、，：:.()（）。]+/);
    assert.ok(words.some((w) => zoneCandidates(w).includes('Europe/Paris')), `${lang}: ${dict['proplus.event.tz.hint']}`);
    assert.ok(dict['proplus.event.error.tzInvalid'].includes('Europe/Paris'), lang);
    const out = createTranslator(DICTIONARIES, lang)('proplus.event.tz.candidate', { place: 'X1', tz: 'Europe/Paris' });
    assert.ok(out.includes('X1') && out.includes('Europe/Paris') && out !== 'X1', lang);
  }
  assert.equal(candidate('パリ', 'Europe/Paris'), 'パリ（Europe/Paris）');
});

const meta = { createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z', deletedAt: null };
const ev = (id, over = {}) => ({ id, tripId: 7, title: `予定${id}`, kind: 'other', allDay: false, startsLocal: '2026-12-21T10:00', endsLocal: null, tz: 'Asia/Tokyo', endsTz: null, placeId: null, memo: '', ...meta, ...over });
const TRIP = { id: 7, name: '旅', started_at: '2026-12-20T00:00:00.000Z', ended_at: null };

async function open({ events = [], params = {}, access = 'full' } = {}) {
  const w = { alerts: [], runs: [], inputs: new Map(), values: new Map(), chips: new Map(), focused: [], save: null, tz: 'Asia/Tokyo' };
  const data = { ...EMPTY_PROPLUS_STATE_V2, events };
  const stubs = {
    ...REAL,
    'expo-router': { router: { push() {}, navigate() {} }, useLocalSearchParams: () => params },
    'react-native': { Alert: { alert: (title, body, buttons) => w.alerts.push({ title, body, buttons }) }, ScrollView: host('scroll'), View: host('view'), Switch: () => null },
    '@/components/proplus/attachment-entry': { AttachmentEntry: () => null },
    '@/components/proplus/no-trip-guide': { NoTripGuide: () => null },
    '@/components/proplus/proplus-ui': {
      pp: {}, ProPlusError: () => null, AccessNotice: () => null, Notice: host('notice'), joinSubParts: (parts) => parts.filter(Boolean).join(' · '),
      Chip: ({ label, accessibilityLabel, onPress }) => { w.chips.set(accessibilityLabel ?? label, onPress); return h('chip', null, label); },
    },
    '@/components/themed-text': { ThemedText: host('text') },
    '@/components/ui/FormInput': {
      FormInput: ({ label, value, onChangeText, inputRef }) => {
        w.inputs.set(label, onChangeText); w.values.set(label, value);
        if (inputRef) inputRef.current = { focus: () => w.focused.push(label) };
        return h('field', null, value);
      },
    },
    '@/components/ui/GhostButton': { GhostButton: () => null },
    '@/components/ui/KeyboardDoneBar': { KeyboardDoneBar: () => null },
    '@/components/ui/PrimaryButton': { PrimaryButton: ({ onPress }) => { w.save = onPress; return null; } },
    '@/components/ui/SecondaryButton': { SecondaryButton: () => null },
    '@/hooks/use-all-trip-names': { useAllTripNames: () => ({ status: 'ready', trips: [] }) },
    '@/hooks/use-apply-flow': { useApplyFlow: () => ({ busy: false, deleting: false, errors: [], run: (op) => w.runs.push(op), clearErrors() {} }) },
    '@/hooks/use-event-calendar': { useEventCalendar: () => ({ addToDevice() {}, addToGoogle() {} }) },
    '@/hooks/use-open-map-link': { useOpenMapLink: () => () => {} },
    '@/hooks/use-opened-trip': { useOpenedTrip: () => REAL['@/lib/proplus/opened-trip-core'].OPENED_TRIP_IDLE },
    '@/hooks/use-proplus': { useProPlusAccess: () => access, useProPlusData: () => ({ data, loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false }) },
    '@/i18n': { useT: () => t },
    '@/lib/proplus/device-services': { deviceTimeZone: () => w.tz },
    '@/stores/trip-store': { useTripStore: (sel) => sel({ activeTrip: TRIP }) },
  };
  const component = load('app/proplus/event-edit.tsx', stubs).default;
  const app = await render(h(component));
  const type = (label, v) => app.act(() => w.inputs.get(t(label))(v));
  const zone = () => w.values.get(t('proplus.event.tz.label'));
  return { w, app, type, zone, save: () => app.act(() => w.save()), press: (b) => app.act(() => w.alerts.at(-1).buttons[b].onPress()), chip: (label) => app.act(() => w.chips.get(label)()) };
}
const titled = async (o) => { const s = await open(o); await s.type('proplus.event.title.label', '夕食'); return s; };
const CHECK = t('proplus.event.tzCheck.title');

test('新しい予定で「この端末」のまま：保存の前に聞く。［このまま保存］で保存し、押し直しても聞かない', async () => {
  const s = await titled();
  await s.save();
  assert.equal(s.w.runs.length, 0);
  assert.equal(s.w.alerts.length, 1);
  assert.equal(s.w.alerts[0].title, CHECK);
  assert.equal(s.w.alerts[0].body, t('proplus.event.tzCheck.body', { tz: 'Asia/Tokyo' }));
  assert.deepEqual(s.w.alerts[0].buttons.map((b) => b.text), [t('proplus.event.tzCheck.choose'), t('proplus.event.tzCheck.keep')]);
  await s.press(1);
  assert.equal(s.w.runs.length, 1);
  await s.save();
  assert.deepEqual([s.w.alerts.length, s.w.runs.length], [1, 2]);
  await s.app.unmount();
});

test('［場所を選ぶ］：保存せず、時刻帯の欄を空にして入力の位置を移す。地名を打って札を押すと入り、そのまま保存できる', async () => {
  const s = await titled();
  await s.save();
  await s.press(0);
  assert.deepEqual([s.w.runs.length, s.zone(), s.w.focused], [0, '', [t('proplus.event.tz.label')]]);
  await s.type('proplus.event.tz.label', 'パリ');
  await s.chip(candidate('パリ', 'Europe/Paris'));
  assert.equal(s.zone(), 'Europe/Paris');
  await s.save();
  assert.deepEqual([s.w.alerts.length, s.w.runs.length], [1, 1]);
  await s.app.unmount();
});

test('聞かない：前の予定から引き継いだ時・編集の時・「この端末」の札を自分で押した時・欄を自分で変えた時', async () => {
  for (const [name, o, act] of [
    ['引き継ぎ（同じ端末の時刻帯でも）', { events: [ev('e1')] }, null],
    ['編集', { events: [ev('e1')], params: { id: 'e1' } }, null],
    ['札', {}, (s) => s.chip(t('proplus.event.tz.device', { tz: 'Asia/Tokyo' }))],
    ['手入力', {}, async (s) => { await s.type('proplus.event.tz.label', 'Asia/Toky'); await s.type('proplus.event.tz.label', 'Asia/Tokyo'); }],
  ]) {
    const s = await titled(o);
    if (act) await act(s);
    await s.save();
    assert.deepEqual([s.w.alerts.map((a) => a.title).includes(CHECK), s.w.runs.length], [false, 1], name);
    await s.app.unmount();
  }
});

test('題などの入力に誤りがある時は聞かずに、保存の理由を出す側へ渡す', async () => {
  const s = await open();
  await s.save();
  assert.deepEqual([s.w.alerts.length, s.w.runs.length], [0, 1]);
  await s.app.unmount();
});

test('終了のタイムゾーンの欄にも地名の候補が出る。押しても開始の時刻帯は「触った」にしない', async () => {
  const s = await titled();
  await s.type('proplus.event.end.label', '12:00');
  await s.type('proplus.event.endTz.label', 'ソウル');
  await s.chip(`${t('proplus.event.endTz.label')} · ${candidate('ソウル', 'Asia/Seoul')}`);
  assert.equal(s.w.values.get(t('proplus.event.endTz.label')), 'Asia/Seoul');
  await s.save();
  assert.equal(s.w.alerts[0]?.title, CHECK);
  await s.app.unmount();
});

test('保存を続けて 2 回押しても、確かめは 1 枚', async () => {
  const s = await titled();
  await s.save();
  await s.save();
  assert.deepEqual([s.w.alerts.length, s.w.runs.length], [1, 0]);
  await s.app.unmount();
});

test('時刻帯の欄の下に、札が出ない時の入れ方の 1 行（13 言語）', async () => {
  const s = await open();
  assert.ok(s.app.text().includes(t('proplus.event.tz.hint')));
  for (const [lang, dict] of Object.entries(DICTIONARIES)) assert.ok(dict['proplus.event.tz.hint'].includes('Asia/Dubai'), lang);
  await s.app.unmount();
});

test('入力の途中で端末の時刻帯が変わっても、開いた時に入った時刻帯のまま保存する前に聞く', async () => {
  const s = await titled();
  s.w.tz = 'Europe/Paris';
  await s.type('proplus.event.title.label', '夕食と散歩');
  await s.save();
  assert.deepEqual([s.w.runs.length, s.w.alerts[0]?.title, s.w.alerts[0]?.body], [0, CHECK, t('proplus.event.tzCheck.body', { tz: 'Asia/Tokyo' })]);
  await s.app.unmount();
});

test('時刻帯を聞かない時も、同じ予定があれば重複を確かめる', async () => {
  const s = await titled({ events: [ev('e1', { title: '夕食', startsLocal: '2026-12-20T10:00' })] });
  await s.save();
  assert.deepEqual([s.w.runs.length, s.w.alerts.map((a) => a.title)], [0, [t('proplus.event.duplicate.title')]]);
  await s.app.unmount();
});

test('見るだけの人には、時刻帯の入れ方の案内を出さない', async () => {
  const s = await open({ events: [ev('e1')], params: { id: 'e1' }, access: 'read_only' });
  assert.equal(s.w.values.get(t('proplus.event.tz.label')), 'Asia/Tokyo');
  assert.equal(s.app.text().includes(t('proplus.event.tz.hint')), false);
  await s.app.unmount();
});

test('FormInput は、入力の位置を移すための参照を入力の欄へ渡す（本物の部品）', async () => {
  const inputRef = { current: null };
  const { FormInput } = load('components/ui/FormInput.tsx', {
    'react-native': { StyleSheet: { create: (x) => x }, TextInput: 'textinput', View: host('view'), Text: host('text'), Pressable: host('pressable') },
    '@/components/themed-text': { ThemedText: host('text') },
    '@/theme/tokens': REAL['@/theme/tokens'],
    '@/hooks/use-announce': { useAnnounce() {} },
  });
  const app = await render(h(FormInput, { label: 'x', value: '', onChangeText() {}, inputRef }));
  assert.equal(inputRef.current?.tagName, 'TEXTINPUT');
  await app.unmount();
});
