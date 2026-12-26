/**
 * 質問票 78（2026-12-25・おすすめどおり）：契約が切れた人・無い人の Pro+ の画面。
 * 1 端末のカレンダーへの追加は出したまま / 2 契約の無い人に「利用可」を出さない / 3 機能と比較表にメモ等を足す /
 * 4 「保存したデータは消えません」 / 5 契約が切れた人の欄は文字だけ / 7 カレンダーの案内。6 は `proplus-shape-screens-render.test.mjs`。
 * 質問票 84-1：場所の画面の記録を、別の場所から付け替える前に確かめる（末尾）。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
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

test('78-2：Pro+ のホームの機能の行は、契約の無い人には「利用可」を出さない（読み上げも）。「準備中」は出す', async () => {
  const labels = [];
  const compare = load('components/proplus/plan-compare.tsx', {
    'expo-router': { router: { push() {} } },
    'react-native': {
      View: host('view'), StyleSheet: { create: (x) => x, hairlineWidth: 1 },
      Pressable: ({ children, accessibilityLabel }) => { labels.push(accessibilityLabel); return h('pressable', null, typeof children === 'function' ? children({ pressed: false }) : children); },
    },
    '@/components/themed-text': { ThemedText: host('text') },
    '@/components/ui': { GhostButton: () => null },
    '@/config/feature-flags': {},
    '@/hooks/use-proplus': {},
    '@/i18n': { useT: () => t },
    '@/lib/proplus/screen-flow-core': { internalHref: (x) => x },
    '@/theme/tokens': { color: {}, radius: {}, shadow: {} },
  });
  const features = [{ key: 'map', label: '地図', sub: '説明', status: 'available' }, { key: 'aiVoice', label: '音声', sub: '説明2', status: 'preparing' }];
  const draw = async (hideAvailable) => {
    labels.length = 0;
    const r = await render(h(compare.ProPlusFeatureList, { features, routes: compare.PRO_PLUS_FEATURE_ROUTES, hideAvailable }));
    const text = r.text();
    await r.unmount();
    return { text, labels: [...labels] };
  };
  const shown = await draw(false);
  ok(shown.text.includes(t('plan.value.available')), shown.text);
  const hidden = await draw(true);
  ok(!hidden.text.includes(t('plan.value.available')), hidden.text);
  ok(hidden.text.includes(t('proplusPlans.badge.preparing')), hidden.text);
  deepEqual(hidden.labels, ['地図', t('proplus.ui.listJoin', { a: '音声', b: t('proplusPlans.badge.preparing') })]);
  for (const key of ['notes', 'packing', 'shopping', 'reminders', 'attachments', 'search']) ok(compare.PRO_PLUS_FEATURE_ROUTES[key], key);
  deepEqual(compare.PRO_PLUS_FEATURE_ROUTES.packing, { pathname: '/proplus/lists', params: { kind: 'packing' } });
  deepEqual(compare.PRO_PLUS_FEATURE_ROUTES.shopping, { pathname: '/proplus/lists', params: { kind: 'shopping' } });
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
  const button = ({ title }) => { buttons.push(title); return h('button', null, title); };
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
  const data = { ...EMPTY_PROPLUS_STATE_V2, places: s.places ?? [PLACE], events: [EVENT], links: s.links ?? [{ placeId: 'p1', historyId: 1, tripId: 1 }] };
  const activeTrip = { id: 1, name: '旅', started_at: null, ended_at: null };
  const Screen = (await loadReal(`app/proplus/${file}.tsx`, {
    'expo-router': { router: { push() {} }, useLocalSearchParams: () => ({ id: file === 'event-edit' ? 'e1' : 'p1' }), useIsFocused: () => true },
    'react-native': rn,
    '@/components/themed-text': { ThemedText: host('text') },
    '@/components/proplus/attachment-entry': { AttachmentEntry: nothing },
    '@/components/proplus/assist-entry': { AssistEntry: nothing },
    '@/components/proplus/no-trip-guide': { NoTripGuide: nothing },
    '@/components/proplus/map-canvas': { MapCanvas: nothing },
    '@/components/proplus/map-link-paste-button': { MapLinkPasteButton: nothing },
    '@/components/proplus/proplus-ui': await loadReal('components/proplus/proplus-ui.tsx', {
      'expo-router': { router: { push() {} }, useIsFocused: () => true },
      'react-native': rn,
      '@/components/themed-text': { ThemedText: host('text') },
      '@/components/ui/SecondaryButton': { SecondaryButton: button },
      '@/hooks/use-announce': { useAnnounce() {}, useAnnounceTogether() {} },
      '@/hooks/use-proplus': { useRightsState: () => 'settled', useProPlusRightsRefresh: () => () => {} },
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
    '@/hooks/use-apply-flow': { useApplyFlow: () => ({ busy: false, errors: [], deleting: false, run: (op) => runs.push(op) }) },
    '@/hooks/use-event-calendar': { useEventCalendar: () => ({ busy: false, errors: [], addToDevice() {}, addToGoogle() {} }) },
    '@/hooks/use-open-map-link': { useOpenMapLink: () => () => {} },
    '@/hooks/use-opened-trip': { useOpenedTrip: () => openedCore.OPENED_TRIP_IDLE },
    '@/hooks/use-place-location': { usePlaceLocation: () => ({ locating: false, locate() {} }) },
    '@/hooks/use-proplus': {
      useContractLapsed: () => s.access === 'read_only' && (s.rights ?? 'settled') === 'settled',
      useRightsSettled: () => (s.rights ?? 'settled') === 'settled', useRightsState: () => s.rights ?? 'settled',
      useProPlusAccess: () => s.access, useProPlusData: () => ({ data, loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false }),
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
