/**
 * 追加の途中で契約が切れた時の下書き（メモ・持ち物と買い物・リマインダー・添付）。予定・場所（`answers-78-render.test.mjs`）と同じ形。
 * 画面・部品・`use-apply-flow`・画像の追加の hook は本物のソースで描き、書き込みは本物の engine（偽のファイル）へ通す：
 * 切れた後の画面からも、切れる前に取っておいた押す口からも、1 件も書けない事を、行・本体の中身・置いたファイルで見る。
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
const E = await import('../lib/proplus/proplus-engine-core.ts');
const C = await import('../lib/proplus/proplus-storage-core.ts');
const { EMPTY_PROPLUS_STATE_V2 } = await import('../lib/proplus/proplus-v2-core.ts');
const { createFakeEnv } = await import('../lib/proplus/proplus-fake-io.mjs');
const openedCore = await import('../lib/proplus/opened-trip-core.ts');
const tokens = await import('../theme/tokens.ts');
const t = createTranslator(DICTIONARIES, 'ja');

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..');
const L = C.makeNativeLayout('file:///doc/');
const PICKED = 'file:///picked/x.png';
const AT = '2026-12-01T00:00:00.000Z';
const PLACE = { id: 'p1', name: '駅前の店', lat: 35, lng: 139, coordSource: 'manual', applePlaceId: null, memo: '', tripId: 1, createdAt: AT, updatedAt: AT, deletedAt: null };
const EVENT = { id: 'e1', tripId: 1, kind: 'sightseeing', title: '予定の名前', startsLocal: '2026-12-28T10:00', endsLocal: null, tz: 'Asia/Tokyo', allDay: false, placeId: null, memo: '', createdAt: AT, updatedAt: AT, deletedAt: null };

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

/** 本体を持つ engine（読み込みは ok・`full`） */
async function makeEngine() {
  const env = createFakeEnv();
  env.ctl.nowMs = Date.parse('2026-12-26T00:00:00.000Z');
  env.put(L.v2.main, JSON.stringify({ ...EMPTY_PROPLUS_STATE_V2, places: [PLACE], events: [EVENT], links: [] }));
  env.put(PICKED, 'IMGDATA');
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

/** 画面を描く。`s.access`・`s.rights`・`s.params` を読む。書き込みは engine へ */
async function screen(file, params, s = {}) {
  Object.assign(s, { access: 'full', rights: 'settled', params, ...s });
  const { env, engine } = await makeEngine();
  const inputs = new Map();
  const chips = new Map();
  const switches = new Map();
  const buttons = new Map();
  const calls = { apply: 0, addFile: 0 };
  const rn = {
    Platform: { OS: 'ios' }, Alert: { alert() {} }, View: host('view'), ScrollView: host('scroll'), Text: host('text'), StyleSheet: { create: (x) => x },
    Switch: (props) => { switches.set(props.accessibilityLabel, props); return null; },
    TextInput: (props) => { inputs.set(props.accessibilityLabel, props); return h('field', null, props.value); },
    Pressable: ({ children, accessibilityState, onPress, disabled }) => {
      if (accessibilityState && 'selected' in accessibilityState) chips.set([children?.props?.children].flat().join(''), { press: onPress, disabled: disabled === true });
      return h('pressable', null, typeof children === 'function' ? children({ pressed: false }) : children);
    },
  };
  const button = ({ title, onPress, disabled }) => { buttons.set(title, { onPress, disabled: disabled === true }); return h('button', null, title); };
  const nothing = () => null;
  const router = { push() {}, back() {}, replace() {} };
  const navigation = { isFocused: () => true, getState: () => ({ index: 1 }) };
  const expoRouter = { router, useLocalSearchParams: () => s.params, useIsFocused: () => true, useNavigation: () => navigation, useFocusEffect() {} };
  const useProPlusStore = (pick) => pick({
    apply: (op) => { calls.apply += 1; return s.hold ? s.hold.then(() => engine.apply(op)) : engine.apply(op); },
    addAttachmentFile: (req) => { calls.addFile += 1; return s.hold ? s.hold.then(() => engine.addAttachmentFile(req)) : engine.addAttachmentFile(req); },
  });
  const trips = { useTripReader: () => ({ readAllTrips: async () => [{ id: 1, name: '旅' }] }) };
  const flowStubs = {
    'expo-router': expoRouter,
    '@/hooks/use-trip-reader': trips,
    '@/i18n': { useT: () => t },
    '@/stores/proplus-store': { useProPlusStore },
    '@/stores/share-inbox-store': { consumeSharedItem() {} },
  };
  const applyFlow = await loadReal('hooks/use-apply-flow.ts', flowStubs);
  const imageAdd = await loadReal('hooks/use-attachment-image-add.ts', {
    '@/lib/proplus/image-shrink-bridge': { imageShrinkBridge: () => null },
    '@/lib/proplus/attachment-share': { removePickedImageCopy: async () => {} },
    ...flowStubs,
    'react-native': rn,
    '@/lib/camera-denied-alert': { showCameraDeniedAlert() {} },
    'expo-image-picker': { requestCameraPermissionsAsync: async () => ({ granted: true, canAskAgain: true }), launchCameraAsync: async () => ({ canceled: true, assets: null }), launchImageLibraryAsync: async () => ({ canceled: false, assets: [{ uri: PICKED, mimeType: 'image/png', fileSize: 7 }] }) },
  });
  // ファイルの部品は無い（今の開発用アプリと同じ）：ファイルの入口は出ず、写真・URL の動きは変わらない
  const documentAdd = await loadReal('hooks/use-attachment-document-add.ts', {
    ...flowStubs,
    '@/lib/proplus/document-picker-bridge': { documentPickerBridge: () => null },
  });
  const settled = () => s.rights === 'settled';
  const proplusHooks = {
    useContractLapsed: () => settled() && s.access === 'read_only',
    useNoContract: () => settled() && s.access !== 'full',
    useRightsSettled: settled, useRightsState: () => s.rights,
    useProPlusAccess: () => s.access,
    useProPlusData: () => { const x = engine.getState(); return { data: x.data, loadStatus: s.loadStatus ?? x.loadStatus, deleteIncomplete: false, saveUnknown: s.saveUnknown === true }; },
  };
  const { FormInput } = load('components/ui/FormInput.tsx', { 'react-native': rn, '@/hooks/use-announce': { useAnnounce() {} }, '@/theme/tokens': tokens });
  const Screen = (await loadReal(`app/proplus/${file}.tsx`, {
    '@/components/domain/FeatureHead': { FeatureBand: ({ text }) => h('band', null, text), FeatureCard: ({ title, children }) => h('head-card', null, h('text', null, title), children), FeatureTile: () => null },
    'expo-router': expoRouter,
    'react-native': rn,
    '@/components/themed-text': { ThemedText: host('text') }, '@/components/ui/LineIcon': { LineIcon: () => null },
    '@/components/proplus/attachment-entry': { AttachmentEntry: nothing },
    '@/components/proplus/trip-links': { NoteEventLink: nothing, EventNotes: nothing },
    '@/components/proplus/assist-entry': { AssistEntry: nothing },
    '@/components/proplus/no-trip-guide': { NoTripGuide: () => h('text', null, 'NO-TRIP') },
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
    '@/components/ui/KeyboardDoneBar': { KeyboardDoneBar: nothing },
    '@/hooks/use-all-trip-names': { useAllTripNames: () => ({ status: 'ready', trips: [] }) },
    '@/hooks/use-apply-flow': applyFlow,
    '@/hooks/use-attachment-image-add': imageAdd,
    '@/hooks/use-attachment-document-add': documentAdd,
    '@/hooks/use-now': { useNow: () => new Date('2026-12-26T00:00:00.000Z') },
    '@/hooks/use-opened-trip': { useOpenedTrip: () => openedCore.OPENED_TRIP_IDLE },
    '@/hooks/use-proplus': proplusHooks,
    '@/i18n': { useT: () => t },
    '@/lib/proplus/device-services': { deviceTimeZone: () => 'Asia/Tokyo' },
    '@/stores/trip-store': { useTripStore: (pick) => pick({ activeTrip: { id: 1, name: '旅', started_at: null, ended_at: null } }) },
    '@/theme/tokens': tokens,
  })).default;
  let n = 0;
  const r = await render(h(Screen, { n }));
  const clear = () => { inputs.clear(); chips.clear(); switches.clear(); buttons.clear(); };
  const v = {
    r, s, env, engine, inputs, chips, switches, buttons, calls,
    words: () => r.text().split('|'),
    async set(next) {
      Object.assign(s, next);
      // engine の権利も同じにする（確認中は、直前の権利のまま）
      if (next.access !== undefined) engine.setAccess(next.access);
      clear(); n += 1; await r.rerender(h(Screen, { n }));
    },
    type: (label, text) => r.act(() => inputs.get(label).onChangeText(text)),
    value: (label) => inputs.get(label)?.value,
    press: (title) => r.act(async () => { buttons.get(title).onPress(); await settle(); await settle(); }),
    stored: () => env.files.get(L.v2.main).text,
    files: () => [...env.files.keys()].sort().join('\n'),
    live: (key) => engine.getState().data[key].filter((x) => x.deletedAt === null && x.id !== 'e1' && x.id !== 'p1'),
  };
  return v;
}

const ADD = t('proplus.ui.add');
const PICK = t('proplus.attachments.image.pick');
const NOT_ADDED = t('proplus.edit.notAdded');

/** 画面ごとの「打つ・選ぶ」と「残って見える事」。`texts` は打った欄の名前と値 */
const CASES = [
  {
    label: 'メモ', file: 'notes-edit', params: {}, rows: 'notes', submit: ADD,
    texts: [[t('proplus.notes.field.title'), '書きかけの題'], [t('proplus.notes.field.body'), '長い本文\n2 行目']],
    async choose(v) {
      await v.r.act(() => v.switches.get(t('proplus.notes.field.pinned')).onValueChange(true));
      await v.r.act(() => [...v.chips].find(([label]) => label.includes('予定の名前'))[1].press());
    },
    shown: () => [t('proplus.notes.field.pinned'), '予定の名前'],
    saved(row) { deepEqual([row.title, row.body, row.pinned, row.eventId], ['書きかけの題', '長い本文\n2 行目', true, 'e1']); },
  },
  {
    label: '持ち物', file: 'lists-edit', params: { kind: 'packing' }, rows: 'listItems', submit: ADD,
    texts: [[t('proplus.lists.field.title'), '充電器'], [t('proplus.lists.field.quantity'), '3'], [t('proplus.lists.field.memo'), '白い方']],
    async choose(v) {
      await v.r.act(() => v.chips.get(t('proplus.lists.phase.before_return')).press());
      await v.r.act(() => v.chips.get(t('proplus.lists.category.electronics')).press());
    },
    shown: () => [t('proplus.lists.phase.before_return'), t('proplus.lists.category.electronics')],
    saved(row) { deepEqual([row.title, row.quantity, row.memo, row.phase, row.category], ['充電器', 3, '白い方', 'before_return', 'electronics']); },
  },
  {
    label: '買い物', file: 'lists-edit', params: { kind: 'shopping' }, rows: 'listItems', submit: ADD,
    texts: [[t('proplus.lists.field.title'), 'お土産'], [t('proplus.lists.field.quantity'), '2'], [t('proplus.lists.field.category'), '菓子'], [t('proplus.lists.field.memo'), '母へ']],
    async choose(v) { await v.r.act(() => v.chips.get('駅前の店').press()); },
    shown: () => ['駅前の店'],
    saved(row) { deepEqual([row.title, row.quantity, row.category, row.memo, row.placeId], ['お土産', 2, '菓子', '母へ', 'p1']); },
  },
  {
    label: '日常の買い物', file: 'lists-edit', params: { kind: 'shopping', scope: 'daily' }, rows: 'listItems', submit: ADD,
    texts: [[t('proplus.lists.field.title'), '洗剤']],
    async choose() {},
    shown: () => [t('proplus.lists.place.none')],
    saved(row) { deepEqual([row.title, row.tripId], ['洗剤', null]); },
  },
  {
    label: 'リマインダー（日時）', file: 'reminders-edit', params: {}, rows: 'reminders', submit: ADD,
    texts: [[t('proplus.reminders.field.title'), '薬を飲む'], [t('proplus.event.date.label'), '2026-12-29'], [t('proplus.reminders.field.time'), '08:30'], [t('proplus.event.tz.label'), 'Asia/Seoul']],
    async choose(v) {
      await v.r.act(() => v.chips.get(t('proplus.reminders.trigger.absolute')).press());
      await v.r.act(() => v.chips.get(t('proplus.reminders.target.none')).press());
    },
    shown: () => [t('proplus.reminders.trigger.absolute'), t('proplus.reminders.target.none'), t('proplus.reminders.field.enabled')],
    saved(row) { deepEqual([row.title, row.trigger.kind, row.trigger.atLocal, row.trigger.tz], ['薬を飲む', 'absolute', '2026-12-29T08:30', 'Asia/Seoul']); },
  },
  {
    label: 'リマインダー（予定の前）', file: 'reminders-edit', params: {}, rows: 'reminders', submit: ADD,
    texts: [[t('proplus.reminders.field.title'), '出発の支度'], [t('proplus.reminders.field.amount'), '45']],
    async choose(v) {
      await v.r.act(() => v.chips.get(t('proplus.reminders.trigger.relative')).press());
      await v.r.act(() => [...v.chips].find(([label]) => label.includes('予定の名前'))[1].press());
      await v.r.act(() => v.chips.get(t('proplus.reminders.unit.hour')).press());
    },
    shown: () => [t('proplus.reminders.trigger.relative'), '予定の名前', t('proplus.reminders.unit.hour')],
    saved(row) { deepEqual([row.title, row.target.eventId, row.trigger.kind], ['出発の支度', 'e1', 'relative']); },
  },
  {
    label: '添付（URL）', file: 'attachments-add', params: { mode: 'url' }, rows: 'attachments', submit: ADD,
    texts: [[t('proplus.notes.field.title'), '予約の控え'], [t('proplus.attachments.field.url'), 'https://example.com/booking']],
    async choose() {},
    shown: () => [],
    saved(row) { deepEqual([row.title, row.url], ['予約の控え', 'https://example.com/booking']); },
  },
  {
    label: '添付（画像）', file: 'attachments-add', params: { mode: 'image' }, rows: 'attachments', submit: PICK,
    texts: [[t('proplus.notes.field.title'), '切符の写真']],
    async choose() {},
    shown: () => [],
    saved(row) { deepEqual([row.title, row.kind], ['切符の写真', 'image']); },
  },
];

async function typed(c) {
  const v = await screen(c.file, c.params);
  await c.choose(v);
  for (const [label, text] of c.texts) await v.type(label, text);
  return v;
}

for (const c of CASES) {
  for (const [access, rights] of [['read_only', 'settled'], ['upsell', 'settled'], ['read_only', 'checking'], ['upsell', 'failed']]) {
    test(`${c.label}の追加の途中で切れる（${access}・${rights}）：打った中身が残る・1 件も書けない・戻れば続けて保存できる`, async () => {
      const v = await typed(c);
      equal(v.buttons.get(c.submit)?.disabled, false, '切れる前は押せる');
      const stale = v.buttons.get(c.submit).onPress;
      const before = v.stored();
      const beforeFiles = v.files();

      await v.set({ access, rights });
      // 読むだけの形の日付の欄の名前には、書き方の説明を付けない（予定と同じ）
      const shownAs = (label) => (rights === 'settled' && label === t('proplus.event.date.label') ? t('proplus.event.date.name') : label);
      for (const [name, text] of c.texts) {
        const label = shownAs(name);
        ok(v.inputs.has(label), `欄が無い：${label}（${v.words().join('|')}）`);
        equal(v.value(label), text, label);
        equal(v.inputs.get(label).editable, false, label);
      }
      for (const word of c.shown()) ok(v.words().some((w) => w.includes(word)), `${word} が見えない：${v.words().join('|')}`);
      const plain = rights === 'settled';
      // 確認が済んでいれば文字だけの形（枠なし・例の文字なし）。確認中・確かめられない間は、欄の形を変えない
      if (plain) for (const [label, props] of v.inputs) ok(props.multiline === true && props.placeholder === undefined, label);
      else ok(v.inputs.get(c.texts[0][0]).multiline !== true, '確認中に文字だけの形にした');
      equal(v.words().includes(NOT_ADDED), plain, v.words().join('|'));
      if (plain) {
        equal(v.chips.size, 0, `選ぶ札を出さない：${[...v.chips.keys()]}`);
        equal(v.switches.size, 0);
        ok(v.words().join('|').includes(t(access === 'upsell' ? 'proplus.ui.access.upsell' : 'proplus.ui.access.readOnly')), v.words().join('|'));
      } else {
        for (const [label, chip] of v.chips) equal(chip.disabled, true, label);
        for (const [label, sw] of v.switches) equal(sw.disabled, true, label);
      }
      ok(!v.buttons.has(c.submit), `書き込みの入口：${[...v.buttons.keys()]}`);

      // 欄へ打っても変わらない。押す口は、切れる前に取っておいた古い物を使う
      for (const [name, text] of c.texts) { await v.type(shownAs(name), '書き換え'); equal(v.value(shownAs(name)), text, `打てた：${name}`); }
      // 確認中は engine の権利も切れている（上の `set`）
      const reached = v.calls.apply + v.calls.addFile;
      await v.r.act(async () => { stale(); await settle(); await settle(); });
      // 古い口は画面を通り抜けて engine まで届く。断るのは保存の側の門
      equal(v.calls.apply + v.calls.addFile, reached + 1, 'engine まで届いていない');
      equal(v.live(c.rows).length, 0, '行が増えた');
      equal(v.stored(), before, '本体が変わった');
      equal(v.files(), beforeFiles, 'ファイルが増えた');

      await v.set({ access: 'full', rights: 'settled' });
      for (const [label, text] of c.texts) {
        equal(v.value(label), text, label);
        ok(v.inputs.get(label).editable !== false, label);
      }
      ok(!v.words().includes(NOT_ADDED));
      await v.press(c.submit);
      const rows = v.live(c.rows);
      equal(rows.length, 1, `保存できない：${v.words().join('|')}`);
      c.saved(rows[0]);
      await v.r.unmount();
    });
  }
}

const FIRST = [['notes-edit', {}], ['lists-edit', { kind: 'packing' }], ['reminders-edit', {}], ['attachments-add', { mode: 'url' }], ['attachments-add', { mode: 'image' }]];
for (const [file, params] of FIRST) {
  test(`${file} ${JSON.stringify(params)}：何も打っていなければ、今までどおり案内だけ`, async () => {
    for (const access of ['read_only', 'upsell']) {
      const v = await screen(file, params);
      await v.set({ access });
      equal(v.inputs.size, 0, `${access} ${[...v.inputs.keys()]}`);
      ok(!v.words().includes(NOT_ADDED));
      await v.r.unmount();
    }
  });
}

test('選んだだけ（札・スイッチ）でも入力に数える', async () => {
  for (const [file, params, pick, field] of [
    ['notes-edit', {}, (v) => v.switches.get(t('proplus.notes.field.pinned')).onValueChange(true), t('proplus.notes.field.title')],
    ['lists-edit', { kind: 'packing' }, (v) => v.chips.get(t('proplus.lists.phase.before_return')).press(), t('proplus.lists.field.title')],
    ['reminders-edit', {}, (v) => v.chips.get(t('proplus.reminders.trigger.absolute')).press(), t('proplus.reminders.field.title')],
  ]) {
    const v = await screen(file, params);
    await v.r.act(() => pick(v));
    await v.set({ access: 'read_only' });
    ok(v.inputs.has(field), `${file} ${v.words().join('|')}`);
    await v.r.unmount();
  }
});

test('入力して切れた後に、経路が替わったら（旅行・添付の種類と持ち主）フォームを残さない。戻っても出さない', async () => {
  for (const [file, params, next, field] of [
    ['notes-edit', {}, { tripId: '2' }, t('proplus.notes.field.title')],
    ['lists-edit', { kind: 'packing' }, { kind: 'packing', tripId: '2' }, t('proplus.lists.field.title')],
    ['reminders-edit', {}, { tripId: '2' }, t('proplus.reminders.field.title')],
    ['attachments-add', { mode: 'url' }, { mode: 'image' }, t('proplus.notes.field.title')],
    ['attachments-add', { mode: 'url' }, { mode: 'url', owner: 'event:e1' }, t('proplus.notes.field.title')],
  ]) {
    const v = await screen(file, params);
    await v.type(field, '書きかけ');
    await v.set({ access: 'read_only' });
    ok(v.inputs.size > 0, file);
    await v.set({ params: next });
    equal(v.inputs.size, 0, `${file} ${JSON.stringify(next)} ${[...v.inputs.keys()]}`);
    await v.set({ params });
    equal(v.inputs.size, 0, `${file} 戻った時`);
    await v.r.unmount();
  }
});

test('編集の途中（id つき）で切れた時：メモは直しかけの題と本文が文字で残る。書けない', async () => {
  const v = await screen('notes-edit', {});
  const made = await v.engine.apply((state) => ({ ok: true, state: { ...state, notes: [{ id: 'n1', tripId: 1, eventId: null, title: '保存済み', body: '', pinned: false, sortKey: 1, createdAt: AT, updatedAt: AT, deletedAt: null }] }, value: null }));
  ok(made.ok);
  await v.set({ params: { id: 'n1' } });
  await v.type(t('proplus.notes.field.title'), '直しかけ');
  const before = v.stored();
  await v.set({ access: 'read_only' });
  ok(v.words().includes('直しかけ'), v.words().join('|'));
  ok(!v.words().includes(NOT_ADDED));
  equal(v.buttons.has(t('common.save')), false);
  equal(v.stored(), before);
  await v.r.unmount();
});

test('core：下書きを残すのは追加で書けない時だけ。読み込み中・読めない・門が閉・編集は今までどおり', async () => {
  const N = await import('../lib/proplus/notes-screen-core.ts');
  const Li = await import('../lib/proplus/lists-screen-core.ts');
  const R = await import('../lib/proplus/reminders-screen-core.ts');
  const A = await import('../lib/proplus/attachments-screen-core.ts');
  const base = { loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, tripId: 1, openedGate: 'ready', deleting: false, keepDraft: true };
  const resolvers = [
    (x) => N.resolveNoteEdit({ ...x, noteId: null, notes: [] }),
    (x) => Li.resolveListEdit({ ...x, list: 'packing', scope: 'trip', itemId: null, items: [] }),
    (x) => R.resolveReminderEdit({ ...x, reminderId: null, reminders: [] }),
    (x) => A.resolveAttachmentEdit({ ...x, attachmentId: null, attachments: [], target: { kind: 'trip' } }),
  ];
  for (const resolve of resolvers) {
    equal(resolve({ ...base, access: 'hidden' }).kind, 'hidden');
    equal(resolve({ ...base, access: 'read_only', loadStatus: { status: 'loading' } }).kind, 'loading');
    equal(resolve({ ...base, access: 'read_only', loadStatus: { status: 'blocked', reason: 'read_error' } }).kind, 'blocked');
    equal(resolve({ ...base, access: 'upsell', deleteIncomplete: true }).kind, 'blocked');
    for (const access of ['read_only', 'upsell']) {
      const kept = resolve({ ...base, access });
      equal(kept.editable, false, access);
      equal(kept.kind === 'form' || kept.kind === 'create', true, access);
      if (kept.actions) ok(Object.values(kept.actions).every((x) => x === false), JSON.stringify(kept.actions));
      equal(resolve({ ...base, access, keepDraft: false }).kind, access === 'upsell' ? 'upsell' : 'denied');
      equal(resolve({ ...base, access, tripId: null }).kind, access === 'upsell' ? 'upsell' : 'denied');
    }
    equal(resolve({ ...base, access: 'full' }).editable ?? true, true);
    // 保存の結果が分からない間：書ける人は今までどおり理由の案内だけ（下書きの形にしない）。切れた人の下書きは残す
    equal(resolve({ ...base, access: 'full', saveUnknown: true }).kind, 'writeBlocked');
    for (const access of ['read_only', 'upsell']) equal(resolve({ ...base, access, saveUnknown: true }).editable, false, `saveUnknown ${access}`);
  }
  // 編集（id あり）は `keepDraft` を見ない
  equal(N.resolveNoteEdit({ ...base, access: 'upsell', noteId: 'x', notes: [] }).kind, 'upsell');
  equal(Li.resolveListEdit({ ...base, access: 'upsell', list: 'packing', scope: 'trip', itemId: 'x', items: [] }).kind, 'upsell');
  equal(R.resolveReminderEdit({ ...base, access: 'upsell', reminderId: 'x', reminders: [] }).kind, 'upsell');
});

const TITLES = [
  ['notes-edit', {}, t('proplus.notes.field.title'), 'notes'],
  ['lists-edit', { kind: 'packing' }, t('proplus.lists.field.title'), 'listItems'],
  ['reminders-edit', {}, t('proplus.reminders.field.title'), 'reminders'],
  ['attachments-add', { mode: 'url' }, t('proplus.notes.field.title'), 'attachments'],
];

test('保存の結果が分からない・読めなくなってフォームが外れた後は、入力の印を残さない（直って切れても、案内だけ）', async () => {
  for (const [file, params, field] of TITLES) {
    for (const broken of [{ saveUnknown: true }, { loadStatus: { status: 'blocked', reason: 'read_error' } }]) {
      const where = `${file} ${Object.keys(broken)}`;
      const v = await screen(file, params);
      await v.type(field, '書きかけ');
      await v.set(broken);
      equal(v.inputs.size, 0, where);
      await v.set({ saveUnknown: false, loadStatus: undefined });
      equal(v.value(field), '', where);
      await v.set({ access: 'read_only' });
      equal(v.inputs.size, 0, `${where} ${[...v.inputs.keys()]}`);
      ok(!v.words().includes(NOT_ADDED), where);
      await v.r.unmount();
    }
  }
});

test('打った文を全部消してから切れたら、案内だけ（空の書けないフォームと「まだ追加していません」を出さない）', async () => {
  // 添付は「書きかけか」の判定が無いので、ここでは見ない
  for (const [file, params, field] of TITLES.slice(0, 3)) {
    const v = await screen(file, params);
    await v.type(field, '書きかけ');
    await v.type(field, '');
    await v.set({ access: 'read_only' });
    equal(v.inputs.size, 0, `${file} ${[...v.inputs.keys()]}`);
    ok(!v.words().includes(NOT_ADDED), file);
    await v.r.unmount();
  }
});

/** 題のほかに、保存できる日時を入れる */
async function reminderAt(v) {
  await v.r.act(() => v.chips.get(t('proplus.reminders.trigger.absolute')).press());
  await v.r.act(() => v.chips.get(t('proplus.reminders.target.none')).press());
  await v.type(t('proplus.event.date.label'), '2027-01-05');
}

/** 保存できる所まで埋めて追加し、できた行を返す */
async function addOne(v, file, field, text, rows) {
  if (file === 'reminders-edit') await reminderAt(v);
  await v.type(field, text);
  await v.press(ADD);
  const [row] = v.live(rows);
  ok(row, `追加できない：${file} ${v.words().join('|')}`);
  return row;
}

test('同じ画面のまま引数が「追加 → 編集 → 追加」と替わったら、入力の印を残さない', async () => {
  for (const [file, params, field, rows] of TITLES.slice(0, 3)) {
    const v = await screen(file, params);
    const row = await addOne(v, file, field, '一つ目', rows);
    await v.set({ params: { ...params, id: row.id } });
    equal(v.value(field), '一つ目', file);
    await v.set({ params });
    equal(v.value(field), '', file);
    await v.set({ access: 'read_only' });
    equal(v.inputs.size, 0, `${file} ${[...v.inputs.keys()]}`);
    await v.r.unmount();
  }
});

test('保存の書き込みの途中と、保存の結果が分からない間は、「まだ追加していません」を出さない', async () => {
  for (const [file, params, field, submit] of [
    ...TITLES.map(([file, params, field]) => [file, params, field, ADD]),
    ['attachments-add', { mode: 'image' }, t('proplus.notes.field.title'), PICK],
  ]) {
    const where = `${file} ${JSON.stringify(params)}`;
    const v = await screen(file, params);
    if (file === 'reminders-edit') await reminderAt(v);
    await v.type(field, '書きかけ');
    if (params.mode === 'url') await v.type(t('proplus.attachments.field.url'), 'https://example.com/a');
    let release;
    v.s.hold = new Promise((r) => (release = r));
    await v.press(submit);
    equal(v.calls.apply + v.calls.addFile, 1, `書き込みが始まっていない：${where}`);
    await v.set({ access: 'read_only' });
    equal(v.value(field), '書きかけ', where);
    ok(!v.words().includes(NOT_ADDED), `書き込みの途中：${where}`);
    // 切れた後に届いた書き込みは断られる → そこで「追加していない」と言える
    await v.r.act(async () => { release(); await settle(); await settle(); });
    ok(v.words().includes(NOT_ADDED), `終わった後：${where} ${v.words().join('|')}`);
    await v.set({ saveUnknown: true });
    equal(v.value(field), '書きかけ', where);
    ok(!v.words().includes(NOT_ADDED), `保存の結果が不明：${where}`);
    await v.r.unmount();
  }
});

test('持ち物・リマインダーの編集で契約が切れても、「まだ追加していません」は出さない', async () => {
  for (const [file, params, field, rows] of TITLES.slice(1, 3)) {
    // 追加した画面は「保存の途中」のままなので、できた行を別の画面へ入れて編集で開く
    const made = await screen(file, params);
    const row = await addOne(made, file, field, '保存済み', rows);
    await made.r.unmount();
    const v = await screen(file, params);
    ok((await v.engine.apply((state) => ({ ok: true, state: { ...state, [rows]: [row] }, value: null }))).ok);
    await v.set({ params: { ...params, id: row.id } });
    await v.set({ access: 'read_only' });
    ok(v.words().join('|').includes('保存済み') || v.value(field) === '保存済み', `${file} ${v.words().join('|')}`);
    ok(!v.words().includes(NOT_ADDED), `${file} ${v.words().join('|')}`);
    await v.r.unmount();
  }
});

/** 描き直しを挟まずに、欄の入力の口を続けて呼ぶ（口は呼ぶ前の描画の物） */
const together = (v, pairs) => v.r.act(() => {
  const calls = pairs.map(([label, text]) => [v.inputs.get(label).onChangeText, text]);
  for (const [call, text] of calls) call(text);
});

test('描き直しを挟まずに入力が 2 つ続いた直後に切れても、打った文が残る', async () => {
  for (const [file, params, title, other] of [
    ['notes-edit', {}, t('proplus.notes.field.title'), t('proplus.notes.field.body')],
    ['lists-edit', { kind: 'packing' }, t('proplus.lists.field.title'), t('proplus.lists.field.memo')],
    ['reminders-edit', {}, t('proplus.reminders.field.title'), t('proplus.reminders.field.amount')],
    ['attachments-add', { mode: 'url' }, t('proplus.notes.field.title'), t('proplus.attachments.field.url')],
  ]) {
    const v = await screen(file, params);
    // 2 つ目は、いまの値のまま（古い下書きと比べると「初めの形」に見える）
    await together(v, [[title, '書きかけ'], [other, v.value(other)]]);
    await v.set({ access: 'read_only' });
    equal(v.value(title), '書きかけ', `${file} ${v.words().join('|')}`);
    ok(v.words().includes(NOT_ADDED), file);
    await v.r.unmount();
    // 打ってすぐ消した時は、残す物が無い
    const w = await screen(file, params);
    await together(w, [[title, '書きかけ'], [title, '']]);
    await w.set({ access: 'read_only' });
    equal(w.inputs.size, 0, `${file} 消した ${[...w.inputs.keys()]}`);
    await w.r.unmount();
  }
});

test('添付：打って全部消してから切れたら案内だけ。画像の題は、始めの題との差で決める', async () => {
  const TITLE = t('proplus.notes.field.title');
  const URL_FIELD = t('proplus.attachments.field.url');
  const DEFAULT = t('proplus.attachments.image.defaultTitle');
  for (const [mode, field, back] of [['url', TITLE, ''], ['url', URL_FIELD, ''], ['image', TITLE, DEFAULT]]) {
    const v = await screen('attachments-add', { mode });
    await v.type(field, '書きかけ');
    await v.type(field, back);
    await v.set({ access: 'read_only' });
    equal(v.inputs.size, 0, `${mode} ${field} ${[...v.inputs.keys()]}`);
    ok(!v.words().includes(NOT_ADDED));
    await v.r.unmount();
  }
  // 画像の始めの題は空でないので、空にしたのは差
  const v = await screen('attachments-add', { mode: 'image' });
  await v.type(TITLE, '');
  await v.set({ access: 'read_only' });
  ok(v.inputs.has(TITLE), v.words().join('|'));
  await v.r.unmount();
});

test('添付（画像）：打って消してから写真を選んでいる途中に切れたら、フォームを残す', async () => {
  const TITLE = t('proplus.notes.field.title');
  const v = await screen('attachments-add', { mode: 'image' });
  await v.type(TITLE, '書きかけ');
  await v.type(TITLE, t('proplus.attachments.image.defaultTitle'));
  let release;
  v.s.hold = new Promise((r) => (release = r));
  await v.press(PICK);
  equal(v.calls.addFile, 1);
  const before = v.files();
  await v.set({ access: 'read_only' });
  equal(v.value(TITLE), t('proplus.attachments.image.defaultTitle'), v.words().join('|'));
  ok(!v.words().includes(NOT_ADDED), '途中では言わない');
  await v.r.act(async () => { release(); await settle(); await settle(); });
  equal(v.files(), before, '切れた後に届いた追加は書けない');
  await v.r.unmount();
});

test('リマインダーの追加：経路の eventId の予定を選んだ形で開く。eventId が替わったら前の下書きも入力の印も残さない', async () => {
  const title = t('proplus.reminders.field.title');
  const v = await screen('reminders-edit', { eventId: 'e1' });
  equal(v.value(title), '予定の名前');
  // 何も打っていなければ、切れた時にフォームは残らない（初めの形が基準）
  await v.set({ access: 'read_only' });
  equal(v.inputs.size, 0, '初めの形のまま');
  await v.set({ access: 'full' });
  await v.type(title, '書きかけ');
  await v.set({ params: { eventId: 'none' } });
  equal(v.value(title), '', '別の eventId は作り直し');
  await v.set({ access: 'read_only' });
  equal(v.inputs.size, 0, '前の下書きの印は持ち越さない');
  await v.r.unmount();
});

test('リマインダーの追加：選んだ予定のまま保存すると、その予定の 30 分前になる', async () => {
  const v = await screen('reminders-edit', { eventId: 'e1' });
  await v.press(ADD);
  deepEqual(v.live('reminders').map((r) => [r.title, r.target.eventId, r.trigger.kind, r.trigger.offsetMinutes]), [['予定の名前', 'e1', 'relative', 30]]);
  await v.r.unmount();
});
