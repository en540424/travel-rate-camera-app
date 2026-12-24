/**
 * Pro+ の失敗の文の読み上げ：本物の `ProPlusError`・`Notice`・`useAnnounce` を描いて、読む回数を数える（添付の追加の画面）。
 * 受け箱の確認の画面（`import.tsx`）の回数は `src/lib/proplus/share-inbox.test.mjs`
 */
import { deepEqual, equal } from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

import { h, host, load, React, render } from '../../tools/test-helpers/mini-render.mjs';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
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
    useFocusEffect: (run) => {
      const focused = React.useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f); }, () => on);
      React.useEffect(() => (focused ? run() : undefined), [run, focused]);
    },
  };
}

function kit() {
  const said = [];
  const focus = screenFocus();
  const announce = load('hooks/use-announce.ts', { 'react-native': { AccessibilityInfo: { announceForAccessibility: (s) => said.push(s) }, Platform: { OS: 'ios' } } });
  const ui = load('components/proplus/proplus-ui.tsx', {
    'expo-router': { router: {}, useFocusEffect: focus.useFocusEffect },
    'react-native': { Pressable: host('pressable'), View: host('view'), StyleSheet: { create: (s) => s } },
    '@/components/themed-text': { ThemedText: host('text') },
    '@/hooks/use-announce': announce,
    '@/i18n': { useT: () => (key) => key },
    '@/theme/tokens': { color: {}, radius: {}, spacing: {} },
  });
  return { said, ui, focus };
}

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
    'expo-router': { useLocalSearchParams: () => ({ mode: 'url' }) },
    'react-native': { ScrollView: host('scroll'), View: host('view') },
    '@/components/proplus/no-trip-guide': { NoTripGuide: none },
    '@/components/proplus/proplus-ui': { ...ui, AccessNotice: none },
    '@/components/themed-text': { ThemedText: host('text') },
    '@/components/ui/FormInput': { FormInput: none },
    '@/components/ui/KeyboardDoneBar': { KeyboardDoneBar: none },
    '@/components/ui/PrimaryButton': { PrimaryButton: none },
    '@/hooks/use-apply-flow': { useApplyFlow: () => ({ busy: false, deleting: false, errors: React.useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f); }, () => errors), run() {} }) },
    '@/hooks/use-attachment-image-add': { useAttachmentImageAdd: () => ({ busy: false, errors: [], add() {} }) },
    '@/hooks/use-opened-trip': { useOpenedTrip: () => Opened.OPENED_TRIP_IDLE },
    '@/hooks/use-proplus': { useProPlusAccess: () => 'full', useProPlusData: () => ({ data: EMPTY_PROPLUS_STATE_V2, loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false }) },
    '@/i18n': { useT: () => (key) => key },
    '@/lib/proplus/attachment-owner-core': Owner,
    '@/lib/proplus/attachments-ops-core': Ops,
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
