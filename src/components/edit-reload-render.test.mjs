/**
 * 予定・リストの項目・場所・リマインダーの編集の画面が開いたままの間に、ほかで直された値の読み直し（決まりはメモの編集と同じ）。
 * 画面と `use-apply-flow` は本物のソースで描き、書き込みは本物の engine（偽のファイル）へ通す。ほかでの直しは、engine の本体を直接替える。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { register } from 'node:module';
import { dirname, join, posix } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { h, host, load, React, render } from '../../tools/test-helpers/mini-render.mjs';

globalThis.__DEV__ = false;
register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { DICTIONARIES } = await import('../i18n/dict/index.ts');
const { createTranslator } = await import('../i18n/i18n-core.ts');
const E = await import('../lib/proplus/proplus-engine-core.ts');
const C = await import('../lib/proplus/proplus-storage-core.ts');
const { EMPTY_PROPLUS_STATE_V2 } = await import('../lib/proplus/proplus-v2-core.ts');
const { createFakeEnv } = await import('../lib/proplus/proplus-fake-io.mjs');
const openedCore = await import('../lib/proplus/opened-trip-core.ts');
const tokens = await import('../theme/tokens.ts');
const t = createTranslator(DICTIONARIES, 'ja');

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..');
const L = C.makeNativeLayout('file:///doc/');
const AT = '2026-12-01T00:00:00.000Z';
const STAMP = { createdAt: AT, updatedAt: AT, deletedAt: null };
const PLACE = { id: 'p1', name: '駅前の店', lat: 35, lng: 139, coordSource: 'manual', applePlaceId: null, memo: '場所のメモ', tripId: 1, ...STAMP };
const EVENT = { id: 'e1', tripId: 1, kind: 'sightseeing', title: '予定の名前', startsLocal: '2026-12-28T10:00', endsLocal: null, tz: 'Asia/Tokyo', allDay: false, placeId: null, memo: '予定のメモ書き', ...STAMP };
const ITEM = { id: 'i1', listKind: 'packing', tripId: 1, title: '充電器', quantity: 1, category: null, phase: null, placeId: null, checked: false, checkChangedAt: null, memo: '白', sortKey: 1, ...STAMP };
const SHOPPING = { ...ITEM, id: 'i2', listKind: 'shopping', title: 'お土産', placeId: 'p1', sortKey: 2 };
const REMINDER = { id: 'r1', tripId: 1, target: { type: 'none' }, title: '薬を飲む', trigger: { kind: 'absolute', atLocal: '2026-12-29T08:30', tz: 'Asia/Seoul' }, enabled: true, doneAt: null, ...STAMP };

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

async function makeEngine() {
  const env = createFakeEnv();
  env.ctl.nowMs = Date.parse('2026-12-26T00:00:00.000Z');
  env.put(L.v2.main, JSON.stringify({ ...EMPTY_PROPLUS_STATE_V2, places: [PLACE], events: [EVENT], listItems: [ITEM, SHOPPING], reminders: [REMINDER], links: [] }));
  let n = 0;
  const engine = E.createProPlusEngine({
    io: env.io, kv: env.kv, layout: L, attachmentsEnabled: true, now: () => new Date(env.ctl.nowMs), newId: () => `new-${++n}`, getT: () => t,
    hooks: { removeProcessedOps: async () => {}, cancelNotifications: async () => {}, replaceProjection: async () => {}, clearWatchData: async () => {} },
  });
  await engine.load();
  engine.setAccess('full');
  equal(engine.getState().loadStatus.status, 'ok');
  return { env, engine };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

async function screen(file, params) {
  const s = { access: 'full', params, deviceTz: 'Asia/Tokyo', trip: { id: 1, name: '旅', started_at: null, ended_at: null } };
  const { engine } = await makeEngine();
  const inputs = new Map();
  const chips = new Map();
  const switches = new Map();
  const buttons = new Map();
  const map = { mounts: 0, focus: null };
  let alerted = [];
  const rn = {
    Platform: { OS: 'ios' }, Alert: { alert: (_title, _body, list) => { alerted = list ?? []; } }, View: host('view'), ScrollView: host('scroll'), Text: host('text'), StyleSheet: { create: (x) => x },
    Switch: (props) => { switches.set(props.accessibilityLabel, props); return null; },
    TextInput: (props) => { inputs.set(props.accessibilityLabel, props); return h('field', null, props.value); },
    Pressable: ({ children, accessibilityState, onPress, disabled }) => {
      if (accessibilityState && 'selected' in accessibilityState) chips.set([children?.props?.children].flat().join(''), { press: onPress, selected: accessibilityState.selected === true, disabled: disabled === true });
      return h('pressable', null, typeof children === 'function' ? children({ pressed: false }) : children);
    },
  };
  const button = ({ title, onPress, disabled }) => { buttons.set(title, { onPress, disabled: disabled === true }); return h('button', null, title); };
  const nothing = () => null;
  const MapCanvas = ({ focus }) => {
    React.useEffect(() => { map.mounts += 1; }, []);
    map.focus = focus;
    return null;
  };
  const router = { push() {}, back() { }, replace() {} };
  const navigation = { isFocused: () => true, getState: () => ({ index: 1 }) };
  const expoRouter = { router, useLocalSearchParams: () => s.params, useIsFocused: () => true, useNavigation: () => navigation, useFocusEffect() {} };
  const useProPlusStore = (pick) => pick({ apply: (op) => (s.hold ? s.hold.then(() => engine.apply(op)) : engine.apply(op)) });
  const applyFlow = await loadReal('hooks/use-apply-flow.ts', {
    'expo-router': expoRouter,
    '@/hooks/use-trip-reader': { useTripReader: () => ({ readAllTrips: async () => [{ id: 1, name: '旅' }] }) },
    '@/i18n': { useT: () => t },
    '@/stores/proplus-store': { useProPlusStore },
    '@/stores/share-inbox-store': { consumeSharedItem() {} },
  });
  const proplusHooks = {
    useContractLapsed: () => s.access === 'read_only',
    useNoContract: () => s.access !== 'full',
    useRightsSettled: () => true, useRightsState: () => 'settled',
    useProPlusAccess: () => s.access,
    useProPlusData: () => { const x = engine.getState(); return { data: x.data, loadStatus: x.loadStatus, deleteIncomplete: false, saveUnknown: false }; },
  };
  const { FormInput } = load('components/ui/FormInput.tsx', { 'react-native': rn, '@/hooks/use-announce': { useAnnounce() {} }, '@/theme/tokens': tokens });
  const Screen = (await loadReal(`app/proplus/${file}.tsx`, {
    '@/components/domain/FeatureHead': { FeatureBand: ({ text }) => h('band', null, text), FeatureCard: ({ title, children }) => h('head-card', null, h('text', null, title), children), FeatureTile: () => null },
    'expo-router': expoRouter,
    'react-native': rn,
    '@/components/themed-text': { ThemedText: host('text') }, '@/components/ui/LineIcon': { LineIcon: () => null },
    '@/components/proplus/attachment-entry': { AttachmentEntry: nothing },
    '@/components/proplus/trip-links': { EventNotes: nothing },
    '@/components/proplus/map-canvas': { MapCanvas },
    '@/components/proplus/map-link-paste-button': { MapLinkPasteButton: ({ onPaste }) => { s.paste = onPaste; return null; } },
    '@/components/proplus/no-trip-guide': { NoTripGuide: nothing },
    '@/components/proplus/proplus-ui': await loadReal('components/proplus/proplus-ui.tsx', {
      'expo-router': expoRouter,
      'react-native': rn,
      '@/components/themed-text': { ThemedText: host('text') }, '@/components/ui/LineIcon': { LineIcon: () => null },
      '@/components/ui/SecondaryButton': { SecondaryButton: button },
      '@/hooks/use-announce': { useAnnounce() {}, useAnnounceTogether() {} },
      '@/hooks/use-proplus': { ...proplusHooks, useRetryRights: () => ({ busy: false, retry() {} }), useProPlusRightsRefresh: () => () => {} },
      '@/i18n': { useT: () => t },
      '@/theme/tokens': tokens,
    }),
    '@/components/ui/FormInput': { FormInput },
    '@/components/ui/GhostButton': { GhostButton: button },
    '@/components/ui/PrimaryButton': { PrimaryButton: button },
    '@/components/ui/SecondaryButton': { SecondaryButton: button },
    '@/components/ui/KeyboardDoneBar': { KeyboardDoneBar: nothing },
    '@/hooks/use-all-trip-names': { useAllTripNames: () => ({ status: 'ready', trips: [] }) },
    // `keepForm`：削除中の印だけが立つ形（消えた物のフォームが、忙しくないまま残る）を作る
    '@/hooks/use-apply-flow': { useApplyFlow: (args) => { const flow = applyFlow.useApplyFlow(args); return s.keepForm ? { ...flow, deleting: true } : flow; } },
    '@/hooks/use-event-calendar': { useEventCalendar: () => ({ busy: false, errors: [], addToDevice() {}, addToGoogle() {} }) },
    '@/hooks/use-now': { useNow: () => new Date('2026-12-26T00:00:00.000Z') },
    '@/hooks/use-open-map-link': { useOpenMapLink: () => () => {} },
    '@/hooks/use-opened-trip': { useOpenedTrip: () => openedCore.OPENED_TRIP_IDLE },
    '@/hooks/use-place-location': { usePlaceLocation: () => ({ locating: false, locate() {} }) },
    '@/hooks/use-proplus': proplusHooks,
    '@/hooks/use-trip-records': { useTripRecords: () => [] },
    '@/i18n': { useT: () => t, useAppLanguage: () => 'ja' },
    '@/i18n/region-format': { REGION_FORMAT: { clock: '24h' } },
    '@/lib/proplus/device-services': { deviceTimeZone: () => s.deviceTz },
    '@/stores/trip-store': { useTripStore: (pick) => pick({ activeTrip: s.trip }) },
    '@/theme/tokens': tokens,
    '@/utils/format': { formatHomeAmount: () => '¥100' },
  })).default;
  let n = 0;
  const r = await render(h(Screen, { n }));
  const rerender = async () => { inputs.clear(); chips.clear(); switches.clear(); buttons.clear(); n += 1; await r.rerender(h(Screen, { n })); };
  /** ほかの画面での直し：本体の 1 行を替えて、この画面を描き直す */
  const elsewhere = async (key, id, fields) => {
    engine.setAccess('full');
    const made = await engine.apply((state) => ({ ok: true, state: { ...state, [key]: state[key].map((x) => (x.id === id ? { ...x, ...fields } : x)) }, value: null }));
    ok(made.ok, JSON.stringify(made));
    engine.setAccess(s.access);
    await r.act(() => {});
    await rerender();
  };
  return {
    r, s, engine, inputs, chips, switches, buttons, map, elsewhere, rerender,
    words: () => r.text().split('|'),
    async set(next) { Object.assign(s, next); if (next.access !== undefined) engine.setAccess(next.access); await rerender(); },
    type: (label, text) => r.act(() => inputs.get(label).onChangeText(text)),
    value: (label) => inputs.get(label)?.value,
    press: (title) => r.act(async () => { const b = buttons.get(title); equal(b.disabled, false, `${title} が押せない`); b.onPress(); await settle(); await settle(); }),
    /** 削除を押して、確かめの「削除」も押す */
    async remove(title) {
      await r.act(() => buttons.get(title).onPress());
      await r.act(async () => { alerted.find((a) => a.style === 'destructive').onPress(); await settle(); });
    },
    row: (key, id) => engine.getState().data[key].find((x) => x.id === id),
  };
}

const SAVE = t('common.save');
const L_EVENT = { title: t('proplus.event.title.label'), memo: t('proplus.place.memo.label'), date: t('proplus.event.date.label'), start: t('proplus.event.start.label'), end: t('proplus.event.end.label'), endDate: t('proplus.event.endDate.label'), tz: t('proplus.event.tz.label'), endTz: t('proplus.event.endTz.label') };
const L_LIST = { title: t('proplus.lists.field.title'), memo: t('proplus.lists.field.memo'), quantity: t('proplus.lists.field.quantity') };
const L_PLACE = { title: t('proplus.place.name.label'), memo: t('proplus.place.memo.label') };
const L_REM = { title: t('proplus.reminders.field.title'), time: t('proplus.reminders.field.time'), date: t('proplus.event.date.label'), tz: t('proplus.event.tz.label') };

/** `title`・`memo` 欄は FormInput の名前。`other` は、ほかで直す 2 つ目の欄（画面の欄の名前・行の値・見える文字） */
const CASES = [
  {
    label: '予定', file: 'event-edit', key: 'events', id: 'e1', names: L_EVENT, needsChange: false, del: t('proplus.event.delete.button'),
    other: { label: L_EVENT.start, fields: { startsLocal: '2026-12-28T15:45' }, shown: '15:45', before: '10:00', saved: (row) => equal(row.startsLocal, '2026-12-28T15:45') },
    mine: { label: L_EVENT.memo, text: '自分のメモ', saved: (row) => equal(row.memo, '自分のメモ') },
  },
  {
    label: 'リストの項目', file: 'lists-edit', key: 'listItems', id: 'i1', names: L_LIST, needsChange: true, del: t('proplus.lists.delete.button'), summaryShown: '数量：7',
    other: { label: L_LIST.quantity, fields: { quantity: 7 }, shown: '7', before: '1', saved: (row) => equal(row.quantity, 7) },
    mine: { label: L_LIST.memo, text: '自分のメモ', saved: (row) => equal(row.memo, '自分のメモ') },
  },
  {
    label: '場所', file: 'place-edit', key: 'places', id: 'p1', names: L_PLACE, needsChange: false, del: t('proplus.place.delete.button'),
    other: { label: L_PLACE.memo, fields: { memo: 'ほかで直したメモ' }, shown: 'ほかで直したメモ', before: '場所のメモ', saved: (row) => equal(row.memo, 'ほかで直したメモ') },
    mine: { label: L_PLACE.title, text: '自分の名前', saved: (row) => equal(row.name, '自分の名前') },
    titleKey: 'name',
  },
  {
    label: 'リマインダー', file: 'reminders-edit', key: 'reminders', id: 'r1', names: L_REM, needsChange: true, del: t('proplus.reminders.delete.button'), summaryShown: '21:15',
    other: { label: L_REM.time, fields: { trigger: { kind: 'absolute', atLocal: '2026-12-29T21:15', tz: 'Asia/Seoul' } }, shown: '21:15', before: '08:30', saved: (row) => equal(row.trigger.atLocal, '2026-12-29T21:15') },
    mine: { label: L_REM.title, text: '自分の題', saved: (row) => equal(row.title, '自分の題') },
  },
];

const open = (c) => screen(c.file, { id: c.id });
/** 1 つ目の直し（題・名前）と 2 つ目の直し */
const titleKey = (c) => c.titleKey ?? 'title';
const changed = (c) => ({ [titleKey(c)]: 'ほかで直した題', ...c.other.fields });
/** `mine` が題の欄の時は、ほかの直しは 2 つ目の欄だけを見る */
const titleIsMine = (c) => c.mine.label === c.names.title;

for (const c of CASES) {
  test(`${c.label}：開いたままの間にほかで直されると新しい値が出る。何も直さず保存しても、後の直しは戻らない`, async () => {
    const v = await open(c);
    equal(v.value(c.other.label), c.other.before);
    await v.elsewhere(c.key, c.id, changed(c));
    equal(v.value(c.names.title), 'ほかで直した題');
    equal(v.value(c.other.label), c.other.shown);
    if (c.needsChange) equal(v.buttons.get(SAVE).disabled, true, '何も直していないのに保存できる');
    else await v.press(SAVE);
    equal(v.row(c.key, c.id)[titleKey(c)], 'ほかで直した題');
    c.other.saved(v.row(c.key, c.id));
    await v.r.unmount();
  });

  test(`${c.label}：読み直した後に 1 か所直して保存すると、ほかの直しが残る`, async () => {
    const v = await open(c);
    await v.elsewhere(c.key, c.id, changed(c));
    await v.type(c.mine.label, c.mine.text);
    await v.press(SAVE);
    const row = v.row(c.key, c.id);
    c.mine.saved(row);
    c.other.saved(row);
    if (!titleIsMine(c)) equal(row[titleKey(c)], 'ほかで直した題');
    await v.r.unmount();
  });

  test(`${c.label}：2 回目の直しも読み直す。下書きが今の保存済みと同じ時は、そこを新しい開いた時の値にする`, async () => {
    const v = await open(c);
    await v.elsewhere(c.key, c.id, changed(c));
    await v.elsewhere(c.key, c.id, { [titleKey(c)]: '2 回目の題' });
    equal(v.value(c.names.title), '2 回目の題');
    // 自分で打った値と同じ直しがほかで入る → その後の直しもそろう
    await v.type(c.names.title, '同じ題');
    await v.elsewhere(c.key, c.id, { [titleKey(c)]: '同じ題' });
    if (c.needsChange) equal(v.buttons.get(SAVE).disabled, true, '保存済みと同じなのに「直した」のまま');
    await v.elsewhere(c.key, c.id, { [titleKey(c)]: '3 回目の題' });
    equal(v.value(c.names.title), '3 回目の題');
    await v.r.unmount();
  });

  test(`${c.label}：直しかけの下書きは消えない（打っていない欄も動かさない）`, async () => {
    const v = await open(c);
    await v.type(c.mine.label, c.mine.text);
    await v.elsewhere(c.key, c.id, changed(c));
    equal(v.value(c.mine.label), c.mine.text);
    equal(v.value(c.other.label), c.other.before);
    await v.rerender();
    equal(v.value(c.mine.label), c.mine.text);
    await v.r.unmount();
  });

  test(`${c.label}：削除の保存の途中にほかで直されても、下書きは動かない。消えた後も初めの値に化けない`, async () => {
    const v = await open(c);
    let release;
    v.s.hold = new Promise((r) => { release = r; });
    await v.remove(c.del);
    await v.elsewhere(c.key, c.id, changed(c));
    equal(v.value(c.other.label), c.other.before, '保存の途中に下書きが揺れた');
    await v.r.act(async () => { release(); await settle(); await settle(); });
    await v.rerender();
    ok(v.row(c.key, c.id).deletedAt !== null, '削除できていない');
    // 消えた後：読み直さない（消える直前の値のまま、または途中で読み直した値でもない）
    equal(v.value(c.other.label), c.other.before);
    await v.r.unmount();
  });

  test(`${c.label}：ほかで消された時は、今までどおり「見つかりません」`, async () => {
    const v = await open(c);
    await v.elsewhere(c.key, c.id, { deletedAt: AT });
    equal(v.inputs.size, 0);
    await v.r.unmount();
  });

  test(`${c.label}：見るだけの間は読み直さない（書けるように戻れば読み直す）`, async () => {
    const v = await open(c);
    await v.set({ access: 'read_only' });
    await v.elsewhere(c.key, c.id, changed(c));
    ok(!v.words().includes('ほかで直した題') && v.value(c.names.title) !== 'ほかで直した題', v.words().join('|'));
    await v.set({ access: 'full' });
    equal(v.value(c.names.title), 'ほかで直した題');
    await v.r.unmount();
  });
}

test('追加の画面は、ほかで何が変わっても打った中身のまま', async () => {
  for (const [file, params, names, key, id] of [
    ['event-edit', {}, L_EVENT, 'events', 'e1'], ['lists-edit', { kind: 'packing' }, L_LIST, 'listItems', 'i1'],
    ['place-edit', {}, L_PLACE, 'places', 'p1'], ['reminders-edit', {}, L_REM, 'reminders', 'r1'],
  ]) {
    const v = await screen(file, params);
    const blank = v.value(names.title);
    await v.elsewhere(key, id, { title: 'ほかの題', name: 'ほかの名前' });
    equal(v.value(names.title), blank, file);
    await v.type(names.title, '書きかけ');
    await v.elsewhere(key, id, { title: 'ほかの題 2', name: 'ほかの名前 2' });
    equal(v.value(names.title), '書きかけ', file);
    await v.r.unmount();
  }
});

test('予定：保存の途中にほかで直されても、下書きは動かない', async () => {
  const v = await screen('event-edit', { id: 'e1' });
  let release;
  v.s.hold = new Promise((r) => { release = r; });
  await v.press(SAVE);
  await v.elsewhere('events', 'e1', { title: '途中の直し' });
  equal(v.value(L_EVENT.title), '予定の名前');
  await v.r.act(async () => { release(); await settle(); await settle(); });
  await v.r.unmount();
});

test('予定：終日と時刻あり・終わりの日・終わりの時間帯の直しも読み直す。時刻と時間帯は保存の文字のまま', async () => {
  const v = await screen('event-edit', { id: 'e1' });
  // 端末の時間帯・ほかの予定の時間帯・旅行の日付（開いた後に変わる既定の値）は「直した」に数えない
  await v.set({ deviceTz: 'America/New_York', trip: { id: 1, name: '旅', started_at: '2027-01-01T00:00:00.000Z', ended_at: null } });
  await v.engine.apply((state) => ({ ok: true, state: { ...state, events: [...state.events, { ...EVENT, id: 'e2', tz: 'Europe/Paris' }] }, value: null }));
  await v.elsewhere('events', 'e1', { startsLocal: '2026-12-30T23:30', endsLocal: '2026-12-31T06:10', tz: 'Asia/Seoul', endsTz: 'Europe/London' });
  deepEqual([L_EVENT.date, L_EVENT.start, L_EVENT.end, L_EVENT.endDate, L_EVENT.tz, L_EVENT.endTz].map(v.value), ['2026-12-30', '23:30', '06:10', '2026-12-31', 'Asia/Seoul', 'Europe/London']);
  await v.press(SAVE);
  const row = v.row('events', 'e1');
  deepEqual([row.startsLocal, row.endsLocal, row.tz, row.endsTz, row.allDay], ['2026-12-30T23:30', '2026-12-31T06:10', 'Asia/Seoul', 'Europe/London', false]);
  await v.r.unmount();

  const w = await screen('event-edit', { id: 'e1' });
  await w.elsewhere('events', 'e1', { allDay: true, startsLocal: '2026-12-29' });
  equal(w.value(L_EVENT.start), undefined);
  equal(w.value(L_EVENT.date), '2026-12-29');
  equal(w.switches.get(t('proplus.event.allDay')).value, true);
  await w.r.unmount();
});

test('場所：座標の直しは読み直して、地図を作り直す。座標の種類だけの直しも、保存で戻さない', async () => {
  const v = await screen('place-edit', { id: 'p1' });
  equal(v.map.mounts, 1);
  await v.elsewhere('places', 'p1', { memo: '座標は同じ' });
  equal(v.map.mounts, 1, '座標が同じなのに地図を作り直した');
  await v.elsewhere('places', 'p1', { lat: 36.5, lng: 140.25 });
  equal(v.map.mounts, 2);
  deepEqual([v.map.focus.lat, v.map.focus.lng], [36.5, 140.25]);
  // 緯度だけ・経度だけが動いても作り直す
  await v.elsewhere('places', 'p1', { lat: 37.5 });
  equal(v.map.mounts, 3, '緯度だけ');
  await v.elsewhere('places', 'p1', { lng: 141.5 });
  equal(v.map.mounts, 4, '経度だけ');
  deepEqual([v.map.focus.lat, v.map.focus.lng], [37.5, 141.5]);
  await v.elsewhere('places', 'p1', { coordSource: 'device_gps' });
  await v.press(SAVE);
  const row = v.row('places', 'p1');
  deepEqual([row.lat, row.lng, row.coordSource], [37.5, 141.5, 'device_gps']);
  await v.r.unmount();
});

test('場所：「リンクを消す」を押した・リンクを打った下書きは、直しかけ（読み直さない）', async () => {
  const stored = 'https://maps.apple.com/?q=a';
  for (const [edit, expected] of [
    [(v) => v.r.act(() => v.buttons.get(t('proplus.mapLink.clear')).onPress()), null],
    [(v) => v.type(t('proplus.mapLink.label'), 'https://maps.apple.com/?q=b'), 'https://maps.apple.com/?q=b'],
  ]) {
    const v = await screen('place-edit', { id: 'p1' });
    await v.elsewhere('places', 'p1', { mapUrl: stored });
    await edit(v);
    await v.elsewhere('places', 'p1', { memo: 'ほかで直したメモ' });
    equal(v.value(L_PLACE.memo), '場所のメモ');
    await v.press(SAVE);
    equal(v.row('places', 'p1').mapUrl ?? null, expected);
    await v.r.unmount();
  }
});

test('場所：欄を離れた印だけの下書きは、直しかけに数えない', async () => {
  const v = await screen('place-edit', { id: 'p1' });
  await v.r.act(() => v.inputs.get(t('proplus.mapLink.label')).onBlur());
  await v.elsewhere('places', 'p1', { memo: 'ほかで直したメモ' });
  equal(v.value(L_PLACE.memo), 'ほかで直したメモ');
  await v.r.unmount();
});

for (const c of CASES) {
  test(`${c.label}：直しかけを開いた時の値へ戻したら、その時点で読み直す（直しかけの間は、開いた時の値を動かさない）`, async () => {
    const v = await open(c);
    const before = v.value(c.mine.label);
    await v.type(c.mine.label, c.mine.text);
    await v.elsewhere(c.key, c.id, changed(c));
    await v.type(c.mine.label, before);
    equal(v.value(c.other.label), c.other.shown);
    if (!titleIsMine(c)) equal(v.value(c.names.title), 'ほかで直した題');
    await v.r.unmount();
  });

  test(`${c.label}：消えた物のフォームが忙しくないまま残っても、欄は初めの値に化けない`, async () => {
    const v = await open(c);
    const shown = v.value(c.names.title);
    v.s.keepForm = true;
    await v.elsewhere(c.key, c.id, { deletedAt: AT });
    equal(v.value(c.names.title), shown);
    equal(v.value(c.other.label), c.other.before);
    await v.r.unmount();
  });
}

for (const c of CASES.filter((x) => x.needsChange)) {
  test(`${c.label}：読み直した後に見るだけになった時、内容の 1 行も新しい値（開いた時の行を残さない）`, async () => {
    const v = await open(c);
    await v.elsewhere(c.key, c.id, changed(c));
    await v.set({ access: 'read_only' });
    const line = v.words().join('|');
    ok(line.includes(c.summaryShown), line);
    await v.r.unmount();
  });
}

test('買い物の項目：ほかで直された後にメモを直して保存しても、買う場所は残る', async () => {
  const v = await screen('lists-edit', { id: 'i2' });
  await v.elsewhere('listItems', 'i2', { title: 'ほかで直した題' });
  equal(v.value(L_LIST.title), 'ほかで直した題');
  equal(v.chips.get('駅前の店').selected, true);
  await v.type(L_LIST.memo, '自分のメモ');
  await v.press(SAVE);
  const row = v.row('listItems', 'i2');
  deepEqual([row.title, row.memo, row.placeId], ['ほかで直した題', '自分のメモ', 'p1']);
  await v.r.unmount();
});

test('場所：読み直しても、貼り付けの知らせ（下書きの値でない印）は残る', async () => {
  const v = await screen('place-edit', { id: 'p1' });
  await v.elsewhere('places', 'p1', { mapUrl: 'https://maps.apple.com/?q=a' });
  await v.r.act(() => v.s.paste('リンクの無い文'));
  ok(v.words().includes(t('proplus.mapLink.pasteKept')), v.words().join('|'));
  await v.elsewhere('places', 'p1', { memo: 'ほかで直したメモ' });
  equal(v.value(L_PLACE.memo), 'ほかで直したメモ');
  ok(v.words().includes(t('proplus.mapLink.pasteKept')), v.words().join('|'));
  await v.r.unmount();
});

const NONE = t('proplus.event.place.none');
const HEADING = t('proplus.event.place.heading');
const OTHER = { ...PLACE, id: 'p2', name: '別の店' };
/** 場所 p1 を結んだ予定の編集を開き、メモを直しかけにしてから、ほかで p1 を消す */
async function lostPlace({ another }) {
  const v = await screen('event-edit', { id: 'e1' });
  if (another) await v.engine.apply((state) => ({ ok: true, state: { ...state, places: [...state.places, OTHER] }, value: null }));
  await v.elsewhere('events', 'e1', { placeId: 'p1' });
  await v.type(L_EVENT.memo, '自分のメモ');
  await v.elsewhere('places', 'p1', { deletedAt: AT });
  return v;
}

for (const [another, pick, expected] of [[false, NONE, null], [true, NONE, null], [true, '別の店', 'p2']]) {
  test(`予定：結んだ場所がほかで消えても（ほかの場所 ${another ? '在り' : '無し'}）、「${pick}」を選べば保存できる。黙って外さない`, async () => {
    const v = await lostPlace({ another });
    ok(v.words().includes(HEADING), v.words().join('|'));
    equal(v.chips.get(NONE)?.selected, false, '人が選ぶ前に「なし」になっている');
    await v.press(SAVE);
    equal(v.row('events', 'e1').memo, '予定のメモ書き', '消えた場所を指したまま保存できた');
    await v.r.act(() => v.chips.get(pick).press());
    await v.press(SAVE);
    const row = v.row('events', 'e1');
    deepEqual([row.placeId, row.memo], [expected, '自分のメモ']);
    await v.r.unmount();
  });
}

test('予定：場所が 0 件で結びつけも無い時は、場所の見出しも札も出さない', async () => {
  const v = await screen('event-edit', { id: 'e1' });
  await v.elsewhere('places', 'p1', { deletedAt: AT });
  ok(!v.words().includes(HEADING), v.words().join('|'));
  equal(v.chips.has(NONE), false);
  await v.r.unmount();
});

test('予定：見るだけの形は今のまま（場所が 0 件なら、消えた場所を指していても何も出さない）', async () => {
  const v = await lostPlace({ another: false });
  await v.set({ access: 'read_only' });
  ok(!v.words().includes(t('proplus.event.place.name')) && !v.words().includes(NONE), v.words().join('|'));
  await v.r.unmount();
});
