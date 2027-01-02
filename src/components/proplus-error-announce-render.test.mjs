/**
 * Pro+ の失敗の文の読み上げ：本物の `ProPlusError`・`Notice`・`useAnnounce` を描いて、読む回数を数える（添付の追加の画面）。
 * 受け箱の確認の画面（`import.tsx`）の回数は `src/lib/proplus/share-inbox.test.mjs`
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire, register } from 'node:module';
import { test } from 'node:test';

import { h, host, load, React, render } from '../../tools/test-helpers/mini-render.mjs';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const Flow = await import('../lib/proplus/screen-flow-core.ts');
const DraftNotice = await import('../lib/proplus/draft-notice-core.ts');
const NAVIGATION = { isFocused: () => true, getState: () => ({ index: 1 }) };
const READ = async () => [];
const Owner = await import('../lib/proplus/attachment-owner-core.ts');
const Ops = await import('../lib/proplus/attachments-ops-core.ts');
const ScreenCore = await import('../lib/proplus/attachments-screen-core.ts');
const Opened = await import('../lib/proplus/opened-trip-core.ts');
const { EMPTY_PROPLUS_STATE_V2 } = await import('../lib/proplus/proplus-v2-core.ts');

/** `focus`：画面の前面・裏（`set(false)` で裏へ） */
function screenFocus() {
  let on = true;
  const listeners = new Set();
  return {
    set: (next) => { on = next; for (const f of listeners) f(); },
    useIsFocused: () => React.useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f); }, () => on),
  };
}

function kit({ Text = host('text'), View = host('view'), useIsFocused, settled = true } = {}) {
  const said = [];
  const focus = screenFocus();
  const announce = load('hooks/use-announce.ts', { 'react-native': { AccessibilityInfo: { announceForAccessibility: (s) => said.push(s) }, Platform: { OS: 'ios' } } });
  const ui = load('components/proplus/proplus-ui.tsx', {
    'expo-router': { router: {}, useIsFocused: useIsFocused ?? focus.useIsFocused },
    'react-native': { Pressable: host('pressable'), View, StyleSheet: { create: (s) => s } },
    '@/components/themed-text': { ThemedText: Text }, '@/components/ui/LineIcon': { LineIcon: () => null },
    '@/hooks/use-announce': announce,
    '@/hooks/use-proplus': { useRightsSettled: () => settled, useRightsState: () => (settled ? 'settled' : 'checking'), useRetryRights: () => () => {} },
    '@/i18n': { useT: () => (key) => key },
    '@/theme/tokens': { color: {}, radius: {}, spacing: {} },
  });
  return { said, ui, focus, announce };
}

test('AccessNotice：権利の確認が済むまで契約の帯を出さない。読めない時の理由は待たずに出す', async () => {
  for (const settled of [false, true]) {
    const { ui } = kit({ settled });
    for (const [access, key] of [['read_only', 'proplus.ui.access.readOnly'], ['upsell', 'proplus.ui.access.upsell']]) {
      const screen = await render(h(ui.AccessNotice, { access }));
      equal(screen.text(), settled ? `${key}|nav.proplus.plans| ›` : 'currentPlan.checking', `${access} ${settled}`);
      await screen.unmount();
    }
    const notice = await render(h(ui.Notice, { contract: true }, '案内'));
    equal(notice.text(), settled ? '案内' : '');
    await notice.unmount();
    const plain = await render(h(ui.Notice, {}, '案内'));
    equal(plain.text(), '案内');
    await plain.unmount();
    const full = await render(h(ui.AccessNotice, { access: 'full' }));
    equal(full.text(), '');
    await full.unmount();
    const blocked = await render(h(ui.AccessNotice, { access: 'read_only', blocked: 'x' }));
    equal(blocked.text(), 'proplus.ui.access.blocked');
    await blocked.unmount();
  }
});

test('ProPlusError：出た時に 1 回・描き直しでは読まない・消えてまた出たら読む・何行でも 1 回', async () => {
  const { said, ui } = kit();
  const at = (lines, extra) => h(ui.ProPlusError, extra, lines);
  const screen = await render(at([]));
  deepEqual(said, []);
  await screen.rerender(at(['失敗A']));
  await screen.rerender(at(['失敗A']));
  deepEqual(said, ['失敗A']);
  await screen.rerender(at([]));
  await screen.rerender(at(['失敗A']));
  deepEqual(said, ['失敗A', '失敗A']);
  await screen.rerender(at(['失敗B', '失敗C']));
  deepEqual(said.slice(2), ['失敗B\n失敗C']);
  equal(screen.text(), '失敗B|失敗C');
  await screen.unmount();
});

test('ProPlusError：quiet は読まない。onAppear は出た時だけ（出たままの間に替わっても読まない）', async () => {
  const { said, ui } = kit();
  const quiet = await render(h(ui.ProPlusError, { quiet: true }, '行の誤り'));
  await quiet.unmount();
  deepEqual(said, []);
  const at = (lines) => h(ui.ProPlusError, { onAppear: true }, lines);
  const screen = await render(at(['題が要ります', '日付が要ります']));
  await screen.rerender(at(['日付が要ります']));
  deepEqual(said, ['題が要ります\n日付が要ります']);
  await screen.unmount();
});

test('Notice：失敗は 1 回読む。案内（info）と quiet は読まない', async () => {
  const { said, ui } = kit();
  for (const element of [h(ui.Notice, null, '案内'), h(ui.Notice, { tone: 'danger', quiet: true }, '別に読む失敗')]) {
    const r = await render(element);
    await r.unmount();
  }
  deepEqual(said, []);
  const screen = await render(h(ui.Notice, { tone: 'danger' }, '見つかりません'));
  await screen.rerender(h(ui.Notice, { tone: 'danger' }, '見つかりません'));
  deepEqual(said, ['見つかりません']);
  await screen.unmount();
});

test('前面に無い画面：Notice は読まず、戻っても読まない。ProPlusError は戻った時に 1 回読む', async () => {
  const { said, ui, focus } = kit();
  const at = (notice, lines) => h('view', null, h(ui.Notice, { tone: 'danger' }, notice), h(ui.ProPlusError, null, lines));
  const screen = await render(at('', []));
  await screen.act(() => focus.set(false));
  await screen.rerender(at('結果を確かめられません', ['保存できません']));
  deepEqual(said, []);
  await screen.act(() => focus.set(true));
  deepEqual(said, ['保存できません']);
  await screen.unmount();
});

test('保存の結果が分からない知らせの後の保存の失敗は読まない。onAppear は行が減っても読み直さない', async () => {
  const { said, ui } = kit();
  const at = (notice, lines) => h('view', null, notice && h(ui.Notice, { tone: 'danger' }, notice), h(ui.ProPlusError, { quiet: notice !== null }, lines));
  const screen = await render(at(null, []));
  await screen.rerender(at('結果を確かめられません', []));
  await screen.rerender(at('結果を確かめられません', ['保存できません']));
  deepEqual(said, ['結果を確かめられません']);
  await screen.unmount();
  const blocks = (lines) => h(ui.ProPlusError, { onAppear: true }, lines);
  const review = await render(blocks(['直す行があります', '時刻帯を確かめてください']));
  await review.rerender(blocks(['直す行があります']));
  deepEqual(said.slice(1), ['直す行があります\n時刻帯を確かめてください']);
  await review.unmount();
});

test('添付の追加の画面：開いただけでは読まない。追加の失敗を 1 回読み、描き直しでは読まず、もう一度の失敗はまた読む', async () => {
  const { said, ui } = kit();
  let errors = [];
  const listeners = new Set();
  const setErrors = (next) => { errors = next; for (const f of listeners) f(); };
  const none = () => null;
  const Screen = load('app/proplus/attachments-add.tsx', {
    '@/components/domain/FeatureHead': { FeatureCard: ({ title, children }) => h('view', null, title, children) },
    'expo-router': { useLocalSearchParams: () => ({ mode: 'url' }) },
    'react-native': { ScrollView: host('scroll'), View: host('view') },
    '@/components/proplus/no-trip-guide': { NoTripGuide: none },
    '@/components/proplus/proplus-ui': { ...ui, AccessNotice: none },
    '@/components/themed-text': { ThemedText: host('text') }, '@/components/ui/LineIcon': { LineIcon: () => null },
    '@/components/ui/FormInput': { FormInput: none },
    '@/components/ui/GhostButton': { GhostButton: none },
    '@/components/ui/KeyboardDoneBar': { KeyboardDoneBar: none },
    '@/components/ui/PrimaryButton': { PrimaryButton: none },
    '@/hooks/use-attachment-document-add': { documentAddAvailable: () => false, useAttachmentDocumentAdd: () => ({ busy: false, errors: [], pick() {}, add() {}, release() {} }) },
    '@/utils/format': { formatDisplayNumberText: (x) => x },
    '@/hooks/use-apply-flow': { useApplyFlow: () => ({ busy: false, deleting: false, errors: React.useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f); }, () => errors), run() {} }) },
    '@/hooks/use-attachment-image-add': { cameraAddAvailable: () => false, useAttachmentImageAdd: () => ({ keptKey: null, busy: false, errors: [], add() {} }) },
    '@/hooks/use-opened-trip': { useOpenedTrip: () => Opened.OPENED_TRIP_IDLE },
    '@/hooks/use-proplus': { useNoContract: () => false, useProPlusAccess: () => 'full', useProPlusData: () => ({ data: EMPTY_PROPLUS_STATE_V2, loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false }) },
    '@/i18n': { useT: () => (key) => key },
    '@/lib/proplus/attachment-owner-core': Owner,
    '@/lib/proplus/attachments-ops-core': Ops,
    '@/lib/proplus/draft-notice-core': DraftNotice,
    '@/lib/proplus/attachments-screen-core': ScreenCore,
    '@/lib/proplus/opened-trip-core': Opened,
    '@/stores/trip-store': { useTripStore: (pick) => pick({ activeTrip: { id: 1, name: '旅', ended_at: null } }) },
  }).default;
  const screen = await render(h(Screen));
  deepEqual(said, []);
  await screen.act(() => setErrors(['保存できません']));
  await screen.rerender(h(Screen));
  deepEqual(said, ['保存できません']);
  await screen.act(() => setErrors([]));
  await screen.act(() => setErrors(['保存できません']));
  deepEqual(said, ['保存できません', '保存できません']);
  await screen.unmount();
});

test('裏に居る間に新しく描かれた Notice・ProPlusError は読まない。戻ると ProPlusError だけ 1 回読む', async () => {
  const { said, ui, focus } = kit();
  focus.set(false);
  const screen = await render(h('view', null, h(ui.Notice, { tone: 'danger' }, '結果を確かめられません'), h(ui.ProPlusError, null, '保存できません')));
  deepEqual(said, []);
  await screen.act(() => focus.set(true));
  deepEqual(said, ['保存できません']);
  await screen.unmount();
});

test('ProPlusError の行は pp.error の色で、包む箱を足さない', async () => {
  const styles = [];
  let views = 0;
  const { ui } = kit({ Text: ({ style, children }) => { styles.push(style); return h('text', null, children); }, View: ({ children }) => { views += 1; return h('view', null, children); } });
  const screen = await render(h(ui.ProPlusError, null, ['失敗A', '失敗B']));
  equal(views, 0);
  equal(styles.length, 2);
  ok(styles.every((style) => style === ui.pp.error));
  await screen.unmount();
  // 返す形：読み上げ（何も描かない）と、行の文だけ
  const tree = ui.ProPlusError({ children: ['失敗A'] });
  equal(tree.type, React.Fragment);
});

test('同じ文の失敗は、回の印（token）が替われば読み直す', async () => {
  const { said, ui } = kit();
  const at = (token) => h(ui.ProPlusError, { token }, '失敗');
  const screen = await render(at(1));
  await screen.rerender(at(1));
  await screen.rerender(at(2));
  await screen.rerender(at(3));
  deepEqual(said, ['失敗', '失敗', '失敗']);
  await screen.unmount();
});

test('本物の useApplyFlow：待ちの無い同じ失敗を 2 回目からも読む', async () => {
  const { said, ui } = kit();
  const t = (key) => key;
  let flow;
  const useApplyFlow = load('hooks/use-apply-flow.ts', {
    'expo-router': { router: { back() {}, replace() {} }, useFocusEffect: (run) => React.useEffect(() => run(), [run]), useNavigation: () => NAVIGATION },
    '@/hooks/use-trip-reader': { useTripReader: () => ({ readAllTrips: READ }) },
    '@/i18n': { useT: () => t },
    '@/lib/proplus/screen-flow-core': Flow,
    '@/lib/proplus/draft-notice-core': DraftNotice,
    '@/stores/proplus-store': { useProPlusStore: (pick) => pick({ apply: async (op) => op() }) },
    '@/stores/share-inbox-store': { consumeSharedItem() {} },
  }).useApplyFlow;
  const Screen = () => {
    flow = useApplyFlow();
    return h(ui.ProPlusError, { token: flow.errors }, flow.errors);
  };
  const screen = await render(h(Screen));
  for (let i = 0; i < 3; i += 1) await screen.act(() => new Promise((done) => { flow.run(() => ({ ok: false, errors: ['見つかりません'] })); setTimeout(done, 5); }));
  deepEqual(said, ['見つかりません', '見つかりません', '見つかりません']);
  await screen.unmount();
});

test('本物の useOpenAttachmentUrl と同意の箱：同じ失敗を 3 回とも読む', async () => {
  const { said, ui } = kit();
  const useOpen = load('hooks/use-open-attachment-url.ts', {
    'react-native': { Linking: { canOpenURL: async () => false, openURL: async () => {} } },
    '@/i18n': { useT: () => (key) => key },
    '@/lib/proplus/attachments-screen-core': ScreenCore,
  }).useOpenAttachmentUrl;
  let opener;
  const Opener = () => {
    opener = useOpen();
    return opener.error !== null && h(ui.ProPlusError, { token: opener.failures }, opener.error);
  };
  const screen = await render(h(Opener));
  for (let i = 0; i < 3; i += 1) await screen.act(() => new Promise((done) => { opener.open('https://example.com/'); setTimeout(done, 5); }));
  equal(said.length, 3, said.join());
  await screen.unmount();

  said.length = 0;
  const parts = assistParts(ui);
  const box = (attempt) => h(parts.AssistConsentBox, { failed: attempt > 0, attempt, onAgree() {}, onDecline() {} });
  const consent = await render(box(0));
  for (const n of [1, 2, 3]) await consent.rerender(box(n));
  deepEqual(said, Array(3).fill('proplus.itinerary.consent.saveFailed'));
  await consent.unmount();
});

test('相談の保存の確認：案の誤りは 1 つの知らせにまとめる。増えた時だけ読み直す', async () => {
  const { said, ui, focus } = kit();
  const parts = assistParts(ui);
  const draft = (key, errors) => ({ key, head: key, name: key, lines: [], notes: [], warnings: [], errors, edit: null });
  const at = (...drafts) => h(parts.AssistSaveConfirm, { drafts, saveLabel: 's', canSave: false, busy: false, keyboardBarId: 'k', onEdit() {}, onSave() {}, onBack() {} });
  const screen = await render(at(draft('a', ['題が長い']), draft('b', ['日付が違う'])));
  deepEqual(said, ['題が長い\n日付が違う']);
  await screen.rerender(at(draft('a', []), draft('b', ['日付が違う'])));
  equal(said.length, 1);
  await screen.rerender(at(draft('a', ['題が要る']), draft('b', ['日付が違う'])));
  deepEqual(said.slice(1), ['題が要る\n日付が違う']);
  // 全部消えて、同じ誤りが戻ったら読む
  await screen.rerender(at(draft('a', []), draft('b', [])));
  await screen.rerender(at(draft('a', ['題が要る']), draft('b', ['日付が違う'])));
  deepEqual(said.slice(2), ['題が要る\n日付が違う']);
  // 裏に居る間に増えた分は、戻って 1 回読む
  await screen.act(() => focus.set(false));
  await screen.rerender(at(draft('a', ['題が要る']), draft('b', ['日付が違う', '場所が無い'])));
  equal(said.length, 3);
  await screen.act(() => focus.set(true));
  await screen.rerender(at(draft('a', ['題が要る']), draft('b', ['日付が違う', '場所が無い'])));
  deepEqual(said.slice(3), ['題が要る\n日付が違う\n場所が無い']);
  await screen.unmount();
});

test('旅程の確認（本物）：件数と止める理由は 1 つの知らせ。後は増えた理由・変わった件数だけ。0 件で断る時は断りだけ', async () => {
  const { said, ui, announce, focus } = kit();
  const none = () => null;
  const Review = load('components/proplus/itinerary-review.tsx', {
    'react-native': { View: host('view') },
    '@/components/proplus/itinerary-read-panel': { ItineraryReadPanel: none },
    '@/components/proplus/itinerary-row': { ItineraryRowView: none },
    '@/components/proplus/proplus-ui': ui,
    '@/components/themed-text': { ThemedText: host('text') }, '@/components/ui/LineIcon': { LineIcon: () => null },
    '@/components/ui/FormInput': { FormInput: none },
    '@/components/ui/GhostButton': { GhostButton: none },
    '@/components/ui/PrimaryButton': { PrimaryButton: none },
    '@/components/ui/SecondaryButton': { SecondaryButton: none },
    '@/hooks/use-announce': announce,
    '@/i18n': { useT: () => (key, params) => (params?.titles !== undefined ? `${key}:${params.titles}` : params?.count !== undefined ? `${key}:${params.count}` : key) },
    '@/i18n/weekday-keys': { WEEKDAY_SHORT_KEYS: [] },
    '@/lib/proplus/itinerary-screen-core': { itineraryAddEnabled: () => false, itineraryZonePending: () => false, itineraryCanLoadContinuation: () => false },
    '@/theme/tokens': { featureColor: { schedule: {} } },
  }).ItineraryReview;
  const screen = { hold: null, texts: {}, zoneInput: null, continuation: { kind: 'done' }, skipped: [], remainder: [], held: null, zoneInvalid: false };
  const at = (count, blocks, errorTitles = ['A']) => h(Review, {
    itinerary: { screen, change() {}, input() {}, reading: false },
    view: { count, groups: [], errorTitles, unused: [], review: { zoneSource: 'device', zone: 'Asia/Tokyo', dropped: 0 }, add: { blocks, needsZoneCheck: false, saveCount: count, editedUnselectedKeys: [] } },
    places: [], tripId: 1, deviceTz: 'Asia/Tokyo', previousZones: [], editable: true, busy: false, keyboardBarId: 'k', onAdd() {},
  });
  const all = ['rowErrors', 'linkConflict', 'timeZoneUnconfirmed'];
  const texts = ['proplus.itinerary.block.rowErrors:A', 'proplus.itinerary.linkConflict', 'proplus.itinerary.tz.check'];
  const drawn = await render(at(2, all));
  deepEqual(said, [['proplus.itinerary.result:2', ...texts].join('\n')]);
  for (const text of texts) ok(drawn.text().includes(text), text);
  // 描き直し・減った・題が替わっただけでは読まない
  await drawn.rerender(at(2, all));
  await drawn.rerender(at(2, ['rowErrors', 'linkConflict']));
  await drawn.rerender(at(2, ['rowErrors'], ['B']));
  equal(said.length, 1);
  // 理由だけ増えた
  await drawn.rerender(at(2, ['rowErrors', 'timeZoneUnconfirmed'], ['B']));
  deepEqual(said.slice(1), ['proplus.itinerary.block.rowErrors:B\nproplus.itinerary.tz.check']);
  // 件数だけ変わった
  await drawn.rerender(at(3, ['rowErrors', 'timeZoneUnconfirmed'], ['B']));
  deepEqual(said.slice(2), ['proplus.itinerary.result:3']);
  // 後から同じ回に両方変わっても 1 つ
  await drawn.rerender(at(4, all, ['B']));
  deepEqual(said.slice(3), [['proplus.itinerary.result:4', 'proplus.itinerary.block.rowErrors:B', ...texts.slice(1)].join('\n')]);
  // 理由が消えて戻ったら読む
  await drawn.rerender(at(4, []));
  await drawn.rerender(at(4, ['linkConflict']));
  deepEqual(said.slice(4), ['proplus.itinerary.linkConflict']);
  // 裏に居る間：件数は今と同じくその場で、理由は戻った時に 1 回
  await drawn.act(() => focus.set(false));
  await drawn.rerender(at(5, ['linkConflict', 'timeZoneUnconfirmed']));
  deepEqual(said.slice(5), ['proplus.itinerary.result:5']);
  await drawn.act(() => focus.set(true));
  await drawn.rerender(at(5, ['linkConflict', 'timeZoneUnconfirmed']));
  deepEqual(said.slice(6), ['proplus.itinerary.linkConflict\nproplus.itinerary.tz.check']);
  await drawn.unmount();
  for (const blocks of [[], all]) {
    said.length = 0;
    const empty = await render(at(0, blocks));
    deepEqual(said, ['proplus.itinerary.error.rejected']);
    await empty.unmount();
  }
  // 続きが在る 0 件は断らない：件数と理由を読む
  said.length = 0;
  screen.continuation = { kind: 'continue' };
  const more = await render(at(0, ['linkConflict']));
  deepEqual(said, ['proplus.itinerary.result:0\nproplus.itinerary.linkConflict']);
  ok(!more.text().includes('proplus.itinerary.error.rejected'));
  await more.unmount();
});

test('useAnnounceTogether：iOS だけで読む。読み上げが投げても画面は落ちない', async () => {
  for (const os of ['ios', 'android', 'web', 'throws']) {
    const said = [];
    const { useAnnounceTogether } = load('hooks/use-announce.ts', {
      'react-native': {
        AccessibilityInfo: { announceForAccessibility: (s) => { said.push(s); if (os === 'throws') throw new Error('読み上げの失敗'); } },
        Platform: { OS: os === 'throws' ? 'ios' : os },
      },
    });
    const Screen = () => {
      useAnnounceTogether([{ text: '件数', kinds: ['件数'] }]);
      return h('text', null, '画面');
    };
    const screen = await render(h(Screen));
    equal(screen.text(), '画面', os);
    deepEqual(said, os === 'android' || os === 'web' ? [] : ['件数'], os);
    await screen.unmount();
  }
});

/** 本物の `assist-parts.tsx`（画面の部品は何も描かない代役） */
function assistParts(ui) {
  const anything = new Proxy({}, { get: (_t, k) => (k === '__esModule' ? true : host(String(k))) });
  const source = readFileSync(new URL('./proplus/assist-parts.tsx', import.meta.url), 'utf8');
  const stubs = Object.fromEntries([...source.matchAll(/from '([^']+)'/g)].map((m) => [m[1], anything]));
  return load('components/proplus/assist-parts.tsx', {
    ...stubs,
    'react-native': { StyleSheet: { create: (x) => x }, View: host('view') },
    '@/components/proplus/proplus-ui': ui,
    '@/i18n': { useT: () => (key) => key },
    '@/theme/tokens': { spacing: {} },
    '@/config/proplus-limits': { PACKING_CATEGORIES: [] },
  });
}

test('本物の useIsFocused：裏の画面に新しく描いた知らせは、最初の描画から読まない。前面へ戻ると ProPlusError だけ 1 回', async () => {
  // expo-router の本物の hook を読み込み、navigation だけ代役にする
  const listeners = { focus: new Set(), blur: new Set() };
  const navigation = {
    focused: false,
    isFocused: () => navigation.focused,
    addListener: (event, f) => { listeners[event].add(f); return () => listeners[event].delete(f); },
  };
  const module = { exports: {} };
  const require = createRequire(import.meta.url);
  const code = readFileSync(require.resolve('expo-router/build/react-navigation/core/useIsFocused.js'), 'utf8');
  new Function('require', 'module', 'exports', code)((name) => (name === 'react' ? React : { useNavigation: () => navigation }), module, module.exports);
  const { said, ui } = kit({ useIsFocused: module.exports.useIsFocused });
  const screen = await render(h('view', null, h(ui.Notice, { tone: 'danger' }, '結果を確かめられません'), h(ui.ProPlusError, null, '保存できません')));
  deepEqual(said, []);
  await screen.act(() => { navigation.focused = true; for (const f of listeners.focus) f(); });
  deepEqual(said, ['保存できません']);
  await screen.unmount();
});
