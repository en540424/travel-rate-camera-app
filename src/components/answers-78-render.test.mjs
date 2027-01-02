/**
 * 質問票 78（2026-12-25・おすすめどおり）：契約が切れた人・無い人の Pro+ の画面。
 * 1 端末のカレンダーへの追加は出したまま / 2 契約の無い人に「利用可」を出さない（UX-02 U11：出していた Pro+ のホームと機能の行は無くなった。AI 翻訳の行は `proplus-new-entries-render.test.mjs`）/ 3 機能と比較表にメモ等を足す /
 * 4 「保存したデータは消えません」 / 5 契約が切れた人の欄は文字だけ / 7 カレンダーの案内。6 は `proplus-shape-screens-render.test.mjs`。
 * 質問票 84-1：場所の画面の記録を、別の場所から付け替える前に確かめる（末尾）。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

import { h, host, load, render } from '../../tools/test-helpers/mini-render.mjs';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { DICTIONARIES } = await import('../i18n/dict/index.ts');
const { createTranslator } = await import('../i18n/i18n-core.ts');
const access = await import('../lib/proplus/proplus-access-core.ts');
const openedCore = await import('../lib/proplus/opened-trip-core.ts');
const { EMPTY_PROPLUS_STATE_V2 } = await import('../lib/proplus/proplus-v2-core.ts');
const t = createTranslator(DICTIONARIES, 'ja');

const TOOLS = ['proplus.notes.title', 'proplus.lists.packing.title', 'proplus.lists.shopping.title', 'proplus.reminders.title', 'proplus.attachments.title', 'proplus.search.title'];

/** 本物の `use-proplus`。`s.access`・`s.rights` を読む */
function hooks(s) {
  return load('hooks/use-proplus.ts', {
    'expo-router': {},
    'react-native': {},
    '@/config/ai-gateway': { AI_CONVERSATION_READY: false },
    '@/config/ai-gateway-resolved': { RESOLVED_AI_GATEWAY_URL: null },
    '@/config/feature-flags': { DEV_PRO_PLUS_PREVIEW: false, PRO_PLUS_QA: false, SHOW_PRO_PLUS: true },
    '@/config/limits': { FREE_LIMITS: { saves: 10, trips: 1 } },
    '@/i18n': { useT: () => t },
    '@/hooks/use-purchases': { useHasTier: () => true, usePurchases: () => ({}) },
    '@/lib/dev-plan-override': { useDevPlanOverride: () => null },
    '@/lib/proplus/proplus-access-core': { ...access, resolveProPlusFlags: () => ({ flagEnabled: true, simulateEntitlement: false }) },
    '@/lib/proplus/proplus-boot-core': { shouldLoadOnScreenOpen: () => false },
    '@/lib/proplus/proplus-permissions-core': { resolveProPlusAccess: () => s.access },
    '@/lib/proplus/proplus-purchase-core': load('lib/proplus/proplus-purchase-core.ts'),
    '@/lib/proplus/proplus-store-core': { hasAnyProPlusData: () => false },
    '@/lib/rights-settled-core': { rightsSettled: () => (s.rights ?? 'settled') === 'settled', rightsState: () => s.rights ?? 'settled' },
    '@/stores/proplus-store': { useProPlusStore: (pick) => (pick ? pick({ data: {}, loadStatus: 'ok' }) : { data: {}, loadStatus: { status: 'ok' } }) },
    '@/stores/purchases-store': { usePurchasesStore: (pick) => pick({}) },
  });
}

async function value(s, use) {
  const hook = hooks(s);
  let got;
  const Probe = () => { got = use(hook); return null; };
  const r = await render(h(Probe));
  await r.unmount();
  return got;
}

test('78-2・78-5 の判定：確認が済んで初めて「契約が無い」「契約が切れた」。確認中・確かめられない間は言わない', async () => {
  for (const rights of ['settled', 'checking', 'failed']) {
    for (const a of ['full', 'read_only', 'upsell']) {
      const s = { access: a, rights };
      const settled = rights === 'settled';
      equal(await value(s, (x) => x.useNoContract()), settled && a !== 'full', `${a} ${rights}`);
      equal(await value(s, (x) => x.useContractLapsed()), settled && a === 'read_only', `${a} ${rights}`);
    }
  }
});

test('78-3：機能の一覧と比較表に、メモ・持ち物・買い物リスト・リマインダー・添付・検索（13 言語。名前は画面の題と同じ）', () => {
  const core = load('lib/proplus/proplus-purchase-core.ts');
  for (const lang of Object.keys(DICTIONARIES)) {
    const tl = createTranslator(DICTIONARIES, lang);
    const features = core.proPlusFeatures({ aiTextConfigured: false, aiVoiceReady: false, aiSimulated: false }, tl);
    const rows = core.planComparison({ saves: 10, trips: 1 }, tl, 'preparing');
    for (const key of TOOLS) {
      const f = features.find((x) => x.label === tl(key));
      ok(f && f.status === 'available' && f.sub !== '' && !f.sub.startsWith('proplus.'), `${lang} ${key}`);
      deepEqual(rows.find((r) => r.label === tl(key)), { label: tl(key), free: '—', pro: '—', proPlus: '○' }, `${lang} ${key}`);
    }
  }
});

test('78-4：閲覧のみの知らせは「保存したデータは消えません」', () => {
  equal(t('proplus.ui.access.readOnly'), 'Pro+の契約が無いため閲覧のみです。保存したデータは消えません。');
});

test('78-7：カレンダーの案内は、契約の無い人・切れた人で別の文。確認中と契約中は今までの文', async () => {
  const body = (a, rights) => value({ access: a, rights }, (x) => x.useProPlusShortcutBodyKey('calendar.proPlus.body'));
  equal(t(await body('upsell')), 'Pro+ の機能です。下のカレンダーは保存した買い物の記録です。');
  equal(t(await body('read_only')), '予定は見るだけです。下のカレンダーは保存した買い物の記録です。');
  for (const a of ['upsell', 'read_only']) for (const rights of ['checking', 'failed']) equal(await body(a, rights), 'calendar.proPlus.body');
  equal(await body('full'), 'calendar.proPlus.body');
  // 履歴の画面の文は今までどおり
  equal(await value({ access: 'upsell' }, (x) => x.useProPlusShortcutBodyKey('history.proPlusMap.body')), 'itemDetail.place.upsell');
});

// ─── 予定・場所の画面（78-1・78-5） ───────────────────────────────────────────────

const AT = '2026-12-01T00:00:00.000Z';
const PLACE = { id: 'p1', name: '駅前の店', lat: 35, lng: 139, coordSource: 'manual', applePlaceId: null, memo: '場所のメモ', tripId: 1, createdAt: AT, updatedAt: AT, deletedAt: null };
const EVENT = { id: 'e1', tripId: 1, kind: 'sightseeing', title: '予定の名前', startsLocal: '2026-12-08T10:00', endsLocal: null, tz: 'Asia/Tokyo', allDay: false, placeId: 'p1', memo: '', createdAt: AT, updatedAt: AT, deletedAt: null };
const RECORDS = [1, 2].map((id) => ({ id, trip_id: 1, memo: `記録${id}`, category: null, is_purchased: 0, jpy_amount: 100, home_currency: 'JPY', created_at: '2026-12-08 10:00:00' }));

async function loadReal(path, stubs) {
  const { existsSync, readFileSync } = await import('node:fs');
  const { dirname, join, posix } = await import('node:path');
  const { fileURLToPath, pathToFileURL } = await import('node:url');
  const SRC = join(dirname(fileURLToPath(import.meta.url)), '..');
  const modules = { ...stubs };
  for (const [, name] of readFileSync(join(SRC, path), 'utf8').matchAll(/^(?:import|export)\s+(?!type\b)[^;]*?from '([^']+)';/gm)) {
    if (name === 'react' || name in modules) continue;
    const base = name.startsWith('@/') ? name.slice(2) : posix.join(posix.dirname(path), name);
    const file = [`${base}.ts`, `${base}.tsx`, `${base}/index.ts`].find((f) => existsSync(join(SRC, f)));
    modules[name] = await import(pathToFileURL(join(SRC, file)).href);
  }
  return load(path, modules);
}

/** 画面を描く。欄は本物の `FormInput`（`TextInput` は代役で、渡った物を覚える） */
async function screen(file, s) {
  const inputs = new Map();
  let buttons = [];
  let selectable = 0;
  let switches = 0;
  const chips = [];
  const alerts = [];
  const runs = [];
  const button = ({ title, onPress }) => { s.presses = { ...s.presses, [title]: onPress }; buttons.push(title); return h('button', null, title); };
  const nothing = () => null;
  const rn = {
    Alert: { alert: (title, body, actions) => alerts.push({ title, body, actions }) }, View: host('view'), ScrollView: host('scroll'), Text: host('text'), StyleSheet: { create: (x) => x },
    Switch: () => { switches += 1; return null; },
    TextInput: (props) => { inputs.set(props.accessibilityLabel, props); return h('field', null, props.value); },
    Pressable: ({ children, accessibilityState, onPress }) => {
      if (accessibilityState && 'selected' in accessibilityState) {
        selectable += 1;
        chips.push({ label: [children?.props?.children].flat().join(''), press: onPress });
      }
      return h('pressable', null, typeof children === 'function' ? children({ pressed: false }) : children);
    },
  };
  const tokens = await import('../theme/tokens.ts');
  const { FormInput } = load('components/ui/FormInput.tsx', { 'react-native': rn, '@/hooks/use-announce': { useAnnounce() {} }, '@/theme/tokens': tokens });
  const data = { ...EMPTY_PROPLUS_STATE_V2, places: s.places ?? [PLACE], events: s.events ?? [EVENT], links: s.links ?? [{ placeId: 'p1', historyId: 1, tripId: 1 }] };
  const activeTrip = { id: 1, name: '旅', started_at: null, ended_at: null };
  const Screen = (await loadReal(`app/proplus/${file}.tsx`, {
    '@/components/domain/FeatureHead': { FeatureBand: ({ text }) => h('band', null, text), FeatureCard: ({ title, children }) => h('head-card', null, h('text', null, title), children), FeatureTile: () => null },
    'expo-router': { router: { push() {} }, useLocalSearchParams: () => (s.create ? (s.params ?? {}) : { id: file === 'event-edit' ? 'e1' : 'p1' }), useIsFocused: () => true },
    'react-native': rn,
    '@/components/themed-text': { ThemedText: host('text') }, '@/components/ui/LineIcon': { LineIcon: () => null },
    '@/components/proplus/attachment-entry': { AttachmentEntry: nothing },
    '@/components/proplus/trip-links': { NoteEventLink: nothing, EventNotes: nothing },
    '@/components/proplus/assist-entry': { AssistEntry: nothing },
    '@/components/proplus/no-trip-guide': { NoTripGuide: nothing },
    '@/components/proplus/map-canvas': { MapCanvas: nothing },
    '@/components/proplus/map-link-paste-button': { MapLinkPasteButton: ({ onPaste }) => { s.paste = onPaste; return null; } },
    '@/components/proplus/proplus-ui': await loadReal('components/proplus/proplus-ui.tsx', {
      'expo-router': { router: { push() {} }, useIsFocused: () => true },
      'react-native': rn,
      '@/components/themed-text': { ThemedText: host('text') }, '@/components/ui/LineIcon': { LineIcon: () => null },
      '@/components/ui/SecondaryButton': { SecondaryButton: button },
      '@/hooks/use-announce': { useAnnounce() {}, useAnnounceTogether() {} },
      '@/hooks/use-proplus': { useRightsState: () => s.rights ?? 'settled', useRightsSettled: () => (s.rights ?? 'settled') === 'settled', useRetryRights: () => ({ busy: false, retry() {} }), useProPlusRightsRefresh: () => () => {} },
      '@/i18n': { useT: () => t },
      '@/theme/tokens': tokens,
    }),
    '@/components/ui/FormInput': { FormInput },
    '@/components/ui/GhostButton': { GhostButton: button },
    '@/components/ui/PrimaryButton': { PrimaryButton: button },
    '@/components/ui/SecondaryButton': { SecondaryButton: button },
    '@/components/ui/SectionCard': { SectionCard: host('card') },
    '@/components/ui/KeyboardDoneBar': { KeyboardDoneBar: nothing },
    '@/hooks/use-all-trip-names': { useAllTripNames: () => ({ trips: [] }) },
    '@/hooks/use-announce': { useAnnounce() {}, useAnnounceTogether() {} },
    '@/hooks/use-apply-flow': { useApplyFlow: () => ({ busy: s.busy === true, errors: [], deleting: false, run: (op) => runs.push(op) }) },
    '@/hooks/use-event-calendar': { useEventCalendar: () => ({ busy: false, errors: [], addToDevice() {}, addToGoogle() {} }) },
    '@/hooks/use-open-map-link': { useOpenMapLink: () => () => {} },
    '@/hooks/use-opened-trip': { useOpenedTrip: () => openedCore.OPENED_TRIP_IDLE },
    '@/hooks/use-place-location': { usePlaceLocation: () => ({ locating: false, locate(done) { s.located = done; } }) },
    '@/hooks/use-proplus': {
      useContractLapsed: () => s.access === 'read_only' && (s.rights ?? 'settled') === 'settled',
      useNoContract: () => s.access !== 'full' && (s.rights ?? 'settled') === 'settled',
      useRightsSettled: () => (s.rights ?? 'settled') === 'settled', useRightsState: () => s.rights ?? 'settled',
      useProPlusAccess: () => s.access, useProPlusData: () => ({ data, loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: s.saveUnknown === true }),
    },
    '@/hooks/use-trip-records': { useTripRecords: () => RECORDS },
    '@/i18n': { useT: () => t, useAppLanguage: () => 'ja' },
    '@/i18n/region-format': { REGION_FORMAT: { clock: '24h' } },
    '@/lib/proplus/device-services': { deviceTimeZone: () => 'Asia/Tokyo' },
    '@/stores/trip-store': { useTripStore: (pick) => pick({ activeTrip }) },
    '@/theme/tokens': tokens,
    '@/utils/format': { formatDisplayNumberText: (x) => x, formatHomeAmount: () => '¥100' },
  })).default;
  const reset = () => { inputs.clear(); buttons = []; selectable = 0; switches = 0; chips.length = 0; };
  let n = 0;
  const r = await render(h(Screen, { n }));
  return {
    r, inputs, chips, alerts, runs, data,
    get buttons() { return buttons; },
    get selectable() { return selectable; },
    get switches() { return switches; },
    async set(next) { Object.assign(s, next); reset(); n += 1; await r.rerender(h(Screen, { n })); },
  };
}

for (const [file, field, shown] of [['event-edit', 'proplus.event.title.label', ['駅前の店']], ['place-edit', 'proplus.place.name.label', ['記録1']]]) {
  test(`78-5 ${file}：契約が切れている間は文字だけ。切れる前の下書きは消えず、戻ればそのまま書ける`, async () => {
    const s = { access: 'full' };
    const v = await screen(file, s);
    const name = () => v.inputs.get(t(field));
    ok(name() && name().editable !== false, `${[...v.inputs.keys()]}`);
    await v.r.act(() => name().onChangeText('書きかけの名前'));
    ok(v.selectable > 0 || file === 'place-edit');
    await v.set({ access: 'read_only' });
    equal(name().value, '書きかけの名前');
    equal(name().editable, false);
    equal(name().placeholder, undefined);
    equal(name().multiline, true);
    for (const props of v.inputs.values()) ok(props.editable === false && props.value !== '', `${props.accessibilityLabel}`);
    equal(v.selectable, 0, '選ぶ札を出さない');
    equal(v.switches, 0);
    for (const word of shown) ok(v.r.text().includes(word), v.r.text());
    await v.set({ access: 'full' });
    equal(name().value, '書きかけの名前');
    ok(name().editable !== false);
    await v.r.unmount();
  });
  test(`78-5 ${file}：確認中・確かめられない間は、欄を文字だけにしない`, async () => {
    for (const rights of ['checking', 'failed']) {
      const v = await screen(file, { access: 'read_only', rights });
      equal(v.inputs.get(t(field)).multiline, undefined, rights);
      await v.r.unmount();
    }
  });
}

test('78-1：契約が切れた人の予定の画面にも「端末のカレンダーに追加」を出したままにする', async () => {
  const v = await screen('event-edit', { access: 'read_only' });
  ok(v.buttons.includes(t('proplus.event.calendar.addDevice')), v.buttons.join('|'));
  await v.r.unmount();
});

// ─── 記録の付け替え（84-1） ────────────────────────────────────────────────────────

const OTHER = { ...PLACE, id: 'p2', name: '別の店' };
const moveState = (over = {}) => ({ access: 'full', places: [PLACE, OTHER], links: [{ placeId: 'p1', historyId: 1, tripId: 1 }, { placeId: 'p2', historyId: 2, tripId: 1 }], ...over });
/** 描き直しのたびに札は積み直されるので、後から積んだ物を使う */
const chip = (v, memo) => v.chips.filter((c) => c.label.includes(memo)).at(-1);

test('84-1：別の場所の記録の札には、今の場所の名前を出す。この場所・どこにも無い記録の札は今までの文', async () => {
  const v = await screen('place-edit', moveState({ links: [{ placeId: 'p1', historyId: 1, tripId: 1 }, { placeId: 'p2', historyId: 2, tripId: 1 }] }));
  ok(chip(v, '記録2').label.includes('今は「別の店」'), chip(v, '記録2').label);
  ok(!chip(v, '記録1').label.includes('今は「'), chip(v, '記録1').label);
  await v.r.unmount();
});

test('84-1：別の場所の記録を押すと 1 回だけ聞き、「付け替える」を選んだ時だけ付け替える。取り消せる', async () => {
  const v = await screen('place-edit', moveState());
  await v.r.act(() => { chip(v, '記録2').press(); chip(v, '記録2').press(); });
  equal(v.runs.length, 0, '聞く前に書かない');
  equal(v.alerts.length, 1, '二重押しで 2 回聞かない');
  const [alert] = v.alerts;
  equal(alert.body, '今は「別の店」に結び付いています。この場所へ付け替えますか？');
  equal(alert.actions.length, 2);
  equal(alert.actions[0].style, 'cancel');
  equal(alert.actions[0].onPress, undefined);
  equal(alert.actions[1].text, t('proplus.place.record.move.confirm'));
  await v.r.act(() => alert.actions[1].onPress());
  equal(v.runs.length, 1);
  const applied = v.runs[0](v.data, { now: () => AT, newId: () => 'x', t });
  equal(applied.ok, true);
  equal(applied.state.links.filter((l) => l.historyId === 2).map((l) => l.placeId).join(), 'p1', '記録 2 が p1 に付く');
  await v.r.unmount();
});

test('84-1：この場所の記録（外す）・どこにも無い記録・消えた場所の記録は、聞かずに今までどおり', async () => {
  for (const [memo, links, places] of [
    ['記録1', [{ placeId: 'p1', historyId: 1, tripId: 1 }], [PLACE, OTHER]],
    ['記録2', [], [PLACE, OTHER]],
    ['記録2', [{ placeId: 'p2', historyId: 2, tripId: 1 }], [PLACE, { ...OTHER, deletedAt: AT }]],
    ['記録2', [{ placeId: 'gone', historyId: 2, tripId: 1 }], [PLACE]],
  ]) {
    const v = await screen('place-edit', moveState({ links, places }));
    ok(!chip(v, memo).label.includes('今は「'), chip(v, memo).label);
    await v.r.act(() => chip(v, memo).press());
    equal(v.alerts.length, 0, memo);
    equal(v.runs.length, 1, memo);
    await v.r.unmount();
  }
});

test('84-1：場所の名前が空でも空の「」にしない。長い名前はそのまま出す（13 言語で文がそろう）', async () => {
  for (const [name, shown] of [['', t('proplus.place.record.move.unnamed')], ['   ', t('proplus.place.record.move.unnamed')], ['長'.repeat(60), '長'.repeat(60)]]) {
    const v = await screen('place-edit', moveState({ places: [PLACE, { ...OTHER, name }] }));
    ok(chip(v, '記録2').label.includes(`「${shown}」`), chip(v, '記録2').label);
    await v.r.act(() => chip(v, '記録2').press());
    ok(v.alerts[0].body.includes(`「${shown}」`), v.alerts[0].body);
    await v.r.unmount();
  }
  for (const lang of Object.keys(DICTIONARIES)) {
    const tl = createTranslator(DICTIONARIES, lang);
    ok(tl('proplus.place.record.labelAt', { record: 'REC', place: 'PLACE' }).includes('REC'), lang);
    for (const key of ['proplus.place.record.labelAt', 'proplus.place.record.move.body']) ok(tl(key, { record: 'REC', place: 'PLACE' }).includes('PLACE'), `${lang} ${key}`);
  }
});

// ─── 検品の後の直し（文字だけの形の全部の欄・追加の途中の下書き・読むだけの欄の名前） ───────────

const { EVENT_KIND_KEYS } = await import('../lib/proplus/trip-events-core.ts');
/** 欄が全部「文字だけ」の形（書けない・折り返す・例の文字なし） */
const allPlain = (v, at) => {
  ok(v.inputs.size > 0, at);
  for (const [label, props] of v.inputs) {
    equal(props.editable, false, `${at} ${label}`);
    equal(props.multiline, true, `${at} ${label}`);
    equal(props.placeholder, undefined, `${at} ${label}`);
    ok(props.value !== '', `${at} ${label}`);
  }
};
const TIMED = { ...EVENT, kind: 'meal', endsLocal: '2026-12-09T11:00', endsTz: 'Asia/Seoul' };
const ALL_DAY = { ...EVENT, kind: 'transport', allDay: true, startsLocal: '2026-12-08', endsLocal: null };

for (const [name, event, count] of [['終日でない・終了の時刻帯あり', TIMED, 8], ['終日', ALL_DAY, 5]]) {
  test(`78-5 予定（${name}）：全部の欄が文字だけ。種類と終日は文で出し、札もスイッチも出さない`, async () => {
    const v = await screen('event-edit', { access: 'read_only', events: [event] });
    allPlain(v, name);
    equal(v.inputs.size, count, [...v.inputs.keys()].join('|'));
    equal(v.selectable, 0);
    equal(v.switches, 0);
    const words = v.r.text().split('|');
    ok(words.includes(t(EVENT_KIND_KEYS[event.kind])), v.r.text());
    equal(words.includes(t('proplus.event.allDay')), event.allDay, v.r.text());
    ok(v.buttons.includes(t('proplus.event.calendar.addDevice')), v.buttons.join('|'));
    ok(v.buttons.includes(t('proplus.event.calendar.addGoogle')), v.buttons.join('|'));
    await v.r.unmount();
  });
}

test('78-5 場所：名前・メモ・座標の全部の欄が文字だけ', async () => {
  const v = await screen('place-edit', { access: 'read_only' });
  allPlain(v, 'place');
  ok(v.inputs.has(t('proplus.place.memo.label')), [...v.inputs.keys()].join('|'));
  await v.r.unmount();
});

test('読むだけの欄の名前には、書き方の説明を付けない（13 言語にキー）。書ける時は今までの名前', async () => {
  const keys = ['date', 'start', 'end', 'endDate', 'endTz'];
  const v = await screen('event-edit', { access: 'read_only', events: [TIMED] });
  for (const k of keys) {
    ok(v.inputs.has(t(`proplus.event.${k}.name`)), `${k} ${[...v.inputs.keys()]}`);
    ok(!v.inputs.has(t(`proplus.event.${k}.label`)), k);
  }
  await v.set({ access: 'full' });
  for (const k of keys) ok(v.inputs.has(t(`proplus.event.${k}.label`)), k);
  await v.r.unmount();
  for (const [lang, dict] of Object.entries(DICTIONARIES)) {
    for (const k of keys) {
      const word = dict[`proplus.event.${k}.name`];
      ok(typeof word === 'string' && word !== '' && !/YYYY|HH|[(（]/.test(word), `${lang} ${k} ${word}`);
    }
  }
});

test('読むだけの予定の場所：名前が空なら「名前のない場所」、場所が無ければ「なし」', async () => {
  for (const [places, placeId, word] of [[[{ ...PLACE, name: '  ' }], 'p1', 'proplus.place.record.move.unnamed'], [[PLACE], null, 'proplus.event.place.none']]) {
    const v = await screen('event-edit', { access: 'read_only', places, events: [{ ...EVENT, placeId }] });
    ok(v.r.text().split('|').includes(t(word)), v.r.text());
    await v.r.unmount();
  }
});

for (const [file, field] of [['event-edit', 'proplus.event.title.label'], ['place-edit', 'proplus.place.name.label']]) {
  test(`追加の途中（${file}）で契約が切れても、入力中の値は残る。書き込みは止まり、戻れば続けて書ける`, async () => {
    // 前のデータがある人は read_only、無い人は upsell になる。確認中は見た目を変えないが、畳まない
    for (const [access, rights] of [['read_only', 'settled'], ['upsell', 'settled'], ['read_only', 'checking'], ['upsell', 'failed']]) {
      const at = `${access} ${rights}`;
      const v = await screen(file, { access: 'full', create: true });
      const name = () => v.inputs.get(t(field));
      await v.r.act(() => name().onChangeText('書きかけ'));
      await v.set({ access, rights });
      ok(name(), `${at}：フォームが畳まれた`);
      equal(name().value, '書きかけ', at);
      equal(name().editable, false, at);
      // 書けない理由の帯が出る
      const why = access === 'upsell' ? 'proplus.ui.access.upsell' : 'proplus.ui.access.readOnly';
      if (rights === 'settled') ok(v.r.text().includes(t(why)), `${at} ${v.r.text()}`);
      equal(name().multiline === true, rights === 'settled', at);
      ok(!v.buttons.includes(t('proplus.ui.add')), `${at} ${v.buttons}`);
      await v.r.act(() => name().onChangeText('書き換え'));
      equal(v.runs.length, 0, at);
      await v.set({ access: 'full', rights: 'settled' });
      equal(name().value, '書きかけ', at);
      ok(name().editable !== false, at);
      ok(v.buttons.includes(t('proplus.ui.add')), at);
      await v.r.unmount();
    }
  });
  test(`追加（${file}）：何も入力していなければ、今までどおり案内だけにする`, async () => {
    for (const access of ['read_only', 'upsell']) {
      const v = await screen(file, { access: 'full', create: true });
      await v.set({ access });
      equal(v.inputs.size, 0, access);
      await v.r.unmount();
    }
  });
}

test('追加（場所）：「現在地を入れる」を押しただけでも、途中で契約が切れて届いた座標ごと消えない。結果は親へ知らせない', async () => {
  const s = { access: 'full', create: true };
  const v = await screen('place-edit', s);
  await v.r.act(() => s.presses[t('proplus.place.fillHere')]());
  await v.r.act(() => s.located({ kind: 'found', lat: 35.5, lng: 139.5 }));
  await v.set({ access: 'read_only' });
  await v.set({ access: 'full' });
  await v.r.act(() => s.presses[t('proplus.place.manual.show')]());
  ok([...v.inputs.values()].some((p) => p.value === '35.500000'), [...v.inputs.values()].map((p) => p.value).join('|'));
  await v.r.unmount();
  const src = readFileSync(new URL('../app/proplus/place-edit.tsx', import.meta.url), 'utf8');
  const handler = src.slice(src.indexOf('function fillHere()'), src.indexOf('function fillHere()') + 800);
  ok(/typed\(\);\s+location\.locate\(/.test(handler) && !/\bset\(\{ lat/.test(handler), handler);
});

test('追加の途中の下書き：場所のリンクの貼り付けも入力に数える', () => {
  const src = readFileSync(new URL('../app/proplus/place-edit.tsx', import.meta.url), 'utf8');
  ok(/onPaste=\{\(text\) => \{ [^\n]*latest\.current = [^\n]*pastedLinkPatch[^\n]*; typed\(\); setDraft\(/.test(src));
});

// ─── fix2（まだ追加していない事の 1 文・場所と位置の欄の名前・経路の切り替え） ───

const NOT_ADDED = 'proplus.edit.notAdded';
for (const [file, field] of [['event-edit', 'proplus.event.title.label'], ['place-edit', 'proplus.place.name.label']]) {
  const typedThen = async () => {
    const v = await screen(file, { access: 'full', create: true });
    await v.r.act(() => v.inputs.get(t(field)).onChangeText('書きかけ'));
    return v;
  };
  const said = (v) => v.r.text().split('|').includes(t(NOT_ADDED));

  test(`小-1（${file}）：残した下書きが文字だけの時だけ「まだ追加していません」を出す`, async () => {
    const v = await typedThen();
    ok(!said(v), '書ける間は出さない');
    for (const access of ['read_only', 'upsell']) {
      await v.set({ access, rights: 'settled' });
      ok(said(v), `${access} ${v.r.text()}`);
      for (const rights of ['checking', 'failed']) {
        await v.set({ rights });
        ok(!said(v), `${access} ${rights}`);
      }
    }
    await v.r.unmount();
    const edit = await screen(file, { access: 'read_only' });
    ok(!said(edit), '編集の画面には出さない');
    await edit.r.unmount();
    for (const [lang, dict] of Object.entries(DICTIONARIES)) ok(typeof dict[NOT_ADDED] === 'string' && dict[NOT_ADDED] !== '', lang);
  });

  test(`小-4（${file}）：入力して切れた後に、経路が別の旅行へ替わったらフォームを出さない。戻っても出さない`, async () => {
    const v = await typedThen();
    await v.set({ access: 'read_only' });
    ok(v.inputs.size > 0);
    await v.set({ params: { tripId: '2' } });
    equal(v.inputs.size, 0, [...v.inputs.keys()].join('|'));
    await v.set({ params: {} });
    equal(v.inputs.size, 0, `戻った時 ${[...v.inputs.keys()].join('|')}`);
    await v.r.unmount();
  });
}

for (const [file, field] of [['event-edit', 'proplus.event.title.label'], ['place-edit', 'proplus.place.name.label']]) {
  const typedThen = async () => {
    const v = await screen(file, { access: 'full', create: true });
    await v.r.act(() => v.inputs.get(t(field)).onChangeText('書きかけ'));
    return v;
  };

  test(`追加（${file}）：保存の書き込みの途中と、保存の結果が分からない間は、「まだ追加していません」を出さない`, async () => {
    for (const [on, off] of [[{ busy: true }, { busy: false }], [{ saveUnknown: true }, { saveUnknown: false }]]) {
      const v = await typedThen();
      await v.set({ ...on, access: 'read_only' });
      equal(v.inputs.get(t(field))?.value, '書きかけ', Object.keys(on).join());
      ok(!v.r.text().split('|').includes(t(NOT_ADDED)), `${Object.keys(on)} ${v.r.text()}`);
      await v.set(off);
      ok(v.r.text().split('|').includes(t(NOT_ADDED)), v.r.text());
      await v.r.unmount();
    }
  });

  test(`追加（${file}）：保存の結果が分からずフォームが外れた後は、入力の印を残さない`, async () => {
    const v = await typedThen();
    await v.set({ saveUnknown: true });
    equal(v.inputs.size, 0);
    await v.set({ saveUnknown: false });
    equal(v.inputs.get(t(field)).value, '');
    await v.set({ access: 'read_only' });
    equal(v.inputs.size, 0, [...v.inputs.keys()].join('|'));
    await v.r.unmount();
  });
}

test('小-4：保存を押しただけ（linkChecked だけの変更）は、入力に数えない', async () => {
  const s = { access: 'full', create: true };
  const v = await screen('place-edit', s);
  await v.r.act(() => s.presses[t('proplus.ui.add')]());
  equal(v.runs.length, 1);
  await v.set({ access: 'read_only' });
  equal(v.inputs.size, 0, [...v.inputs.keys()].join('|'));
  await v.r.unmount();
});

test('小-2：読むだけの画面の場所・位置の見出しに「任意」を付けない。書ける時は今までの見出し', async () => {
  for (const [file, name, heading] of [['event-edit', 'proplus.event.place.name', 'proplus.event.place.heading'], ['place-edit', 'proplus.place.coord.name', 'proplus.place.coord.heading']]) {
    const v = await screen(file, { access: 'read_only' });
    const words = () => v.r.text().split('|');
    ok(words().includes(t(name)) && !words().includes(t(heading)), v.r.text());
    await v.set({ access: 'full' });
    ok(words().includes(t(heading)) && !words().includes(t(name)), v.r.text());
    await v.r.unmount();
    for (const [lang, dict] of Object.entries(DICTIONARIES)) ok(typeof dict[name] === 'string' && !/[(（]/.test(dict[name]), `${lang} ${name}`);
  }
});

for (const [file, field, memo] of [['event-edit', 'proplus.event.title.label', 'proplus.place.memo.label'], ['place-edit', 'proplus.place.name.label', 'proplus.place.memo.label']]) {
  test(`追加（${file}）：打って全部消してから切れたら案内だけ。描き直しを挟まない入力でも打った文は残る`, async () => {
    const v = await screen(file, { access: 'full', create: true });
    await v.r.act(() => v.inputs.get(t(field)).onChangeText('書きかけ'));
    await v.r.act(() => v.inputs.get(t(field)).onChangeText(''));
    await v.set({ access: 'read_only' });
    equal(v.inputs.size, 0, [...v.inputs.keys()].join('|'));
    await v.r.unmount();
    const together = async (pairs) => {
      const w = await screen(file, { access: 'full', create: true });
      await w.r.act(() => {
        const calls = pairs.map(([label, text]) => [w.inputs.get(t(label)).onChangeText, text]);
        for (const [call, text] of calls) call(text);
      });
      await w.set({ access: 'read_only' });
      return w;
    };
    const kept = await together([[field, '書きかけ'], [memo, '']]);
    equal(kept.inputs.get(t(field))?.value, '書きかけ');
    ok(kept.r.text().split('|').includes(t(NOT_ADDED)));
    await kept.r.unmount();
    const gone = await together([[field, '書きかけ'], [field, '']]);
    equal(gone.inputs.size, 0, [...gone.inputs.keys()].join('|'));
    await gone.r.unmount();
  });
}

test('追加（予定）：日付だけ変えたら残る。始めの日付へ戻したら案内だけ', async () => {
  const DATE = t('proplus.event.date.label');
  const v = await screen('event-edit', { access: 'full', create: true });
  const first = v.inputs.get(DATE).value;
  await v.r.act(() => v.inputs.get(DATE).onChangeText('2027-02-03'));
  await v.set({ access: 'read_only' });
  equal(v.inputs.get(t('proplus.event.date.name'))?.value, '2027-02-03', [...v.inputs.keys()].join('|'));
  await v.set({ access: 'full' });
  await v.r.act(() => v.inputs.get(DATE).onChangeText(first));
  await v.set({ access: 'read_only' });
  equal(v.inputs.size, 0, [...v.inputs.keys()].join('|'));
  await v.r.unmount();
});

test('追加（場所）：地図で選んだ座標つきで開いた時は、その座標との差で決める', async () => {
  const s = () => ({ access: 'full', create: true, params: { lat: '35.1', lng: '139.1' } });
  const NAME = t('proplus.place.name.label');
  const v = await screen('place-edit', s());
  await v.r.act(() => v.inputs.get(NAME).onChangeText('書きかけ'));
  await v.r.act(() => v.inputs.get(NAME).onChangeText(''));
  await v.set({ access: 'read_only' });
  equal(v.inputs.size, 0, [...v.inputs.keys()].join('|'));
  await v.r.unmount();
});

test('追加（場所）：現在地を取れなかった時は、何も打っていなければ案内だけ。取っている間に打って消しても、届く座標は残る', async () => {
  const FILL = t('proplus.place.fillHere');
  const NAME = t('proplus.place.name.label');
  const s = { access: 'full', create: true };
  const v = await screen('place-edit', s);
  await v.r.act(() => s.presses[FILL]());
  await v.r.act(() => s.located({ kind: 'denied', title: 'common.cancel', body: 'common.cancel' }));
  await v.set({ access: 'read_only' });
  equal(v.inputs.size, 0, [...v.inputs.keys()].join('|'));
  await v.r.unmount();
  const s2 = { access: 'full', create: true };
  const w = await screen('place-edit', s2);
  await w.r.act(() => s2.presses[FILL]());
  await w.r.act(() => w.inputs.get(NAME).onChangeText('書きかけ'));
  await w.r.act(() => w.inputs.get(NAME).onChangeText(''));
  await w.set({ access: 'read_only' });
  ok(w.inputs.size > 0, '座標を待っている間に畳んだ');
  // 座標が届いた後に打って消しても、座標が在るので残る
  await w.set({ access: 'full' });
  await w.r.act(() => s2.located({ kind: 'found', lat: 35.5, lng: 139.5 }));
  await w.r.act(() => w.inputs.get(NAME).onChangeText('もう一度'));
  await w.r.act(() => w.inputs.get(NAME).onChangeText(''));
  await w.set({ access: 'read_only' });
  ok(w.inputs.size > 0, '座標が在るのに畳んだ');
  await w.r.unmount();
});

test('追加（場所）：地図のリンクを貼っただけでも入力に数える。「リンクを消す」で始めの形へ戻したら案内だけ', async () => {
  const s = { access: 'full', create: true };
  const v = await screen('place-edit', s);
  await v.r.act(() => s.paste('https://maps.apple.com/?ll=35.1,139.1'));
  await v.set({ access: 'read_only' });
  ok(v.inputs.size > 0, '貼ったリンクごと畳んだ');
  await v.set({ access: 'full' });
  await v.r.act(() => s.presses[t('proplus.mapLink.clear')]());
  await v.set({ access: 'read_only' });
  equal(v.inputs.size, 0, [...v.inputs.keys()].join('|'));
  await v.r.unmount();
});

const DENIED = { kind: 'denied', title: 'common.cancel', body: 'common.cancel' };

test('追加（場所）：畳まれた古いフォームへ現在地の失敗が後から届いても、今のフォームの打った文は残る', async () => {
  const NAME = t('proplus.place.name.label');
  const FILL = t('proplus.place.fillHere');
  for (const [label, away, back] of [['経路が替わる', { params: { tripId: '1' } }, {}], ['保存の結果が不明で外れて戻る', { saveUnknown: true }, { saveUnknown: false }]]) {
    const s = { access: 'full', create: true };
    const v = await screen('place-edit', s);
    await v.r.act(() => s.presses[FILL]());
    const late = s.located;
    await v.set(away);
    await v.set(back);
    equal(v.inputs.get(NAME)?.value, '', `${label}：新しいフォームになっていない`);
    await v.r.act(() => v.inputs.get(NAME).onChangeText('書きかけ'));
    await v.r.act(() => late(DENIED));
    await v.set({ access: 'read_only' });
    equal(v.inputs.get(NAME)?.value, '書きかけ', `${label}：${v.r.text()}`);
    await v.r.unmount();
  }
});

test('追加（場所）：現在地を 2 回押して 1 回目が失敗しても、待っている間は畳まない', async () => {
  const FILL = t('proplus.place.fillHere');
  const s = { access: 'full', create: true };
  const v = await screen('place-edit', s);
  await v.r.act(() => s.presses[FILL]());
  const first = s.located;
  await v.r.act(() => s.presses[FILL]());
  const second = s.located;
  await v.r.act(() => first(DENIED));
  await v.set({ access: 'read_only' });
  ok(v.inputs.size > 0, '2 回目を待っている間に畳んだ');
  await v.r.act(() => second(DENIED));
  await v.r.unmount();
});

test('追加（場所）：打ってから現在地を待つ間に契約が切れ、現在地が失敗しても、打った文は残る', async () => {
  const NAME = t('proplus.place.name.label');
  const s = { access: 'full', create: true };
  const v = await screen('place-edit', s);
  await v.r.act(() => v.inputs.get(NAME).onChangeText('書きかけ'));
  await v.r.act(() => s.presses[t('proplus.place.fillHere')]());
  await v.set({ access: 'read_only' });
  await v.r.act(() => s.located(DENIED));
  await v.set({ access: 'read_only' }); // 欄の控えを、失敗の後の描画で取り直す
  equal(v.inputs.get(NAME)?.value, '書きかけ', v.r.text());
  await v.r.unmount();
});
