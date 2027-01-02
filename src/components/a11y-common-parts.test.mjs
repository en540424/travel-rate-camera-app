/** UX-03 の単位 1：共通の部品の読み上げの名前・役・状態・知らせ・押せる広さ。部品の実物を、props を覚える代役で描く */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';

import { h, load, render } from '../../tools/test-helpers/mini-render.mjs';

const tokens = await import('../theme/tokens.ts');

function kit() {
  const seen = [];
  const said = [];
  const rec = (name) => function Rec(props) {
    seen.push({ name, props });
    return h(`x-${name.toLowerCase()}`, null, typeof props.children === 'function' ? null : props.children);
  };
  const of = (name) => seen.filter((x) => x.name === name).map((x) => x.props);
  const t = (key, params) => (key === 'proplus.ui.listJoin' ? `${params.a}・${params.b}` : key);
  const rn = {
    ...Object.fromEntries(['View', 'Text', 'Pressable', 'TextInput', 'ActivityIndicator', 'Modal', 'ScrollView', 'TouchableOpacity'].map((n) => [n, rec(n)])),
    StyleSheet: { create: (x) => x, hairlineWidth: 1 },
    Animated: { Value: class { setValue() {} }, timing: () => ({ start() {} }), View: rec('AnimatedView') },
    Dimensions: { get: () => ({ width: 375, height: 812 }) },
    Platform: { OS: 'ios' },
    AccessibilityInfo: { announceForAccessibility: (text) => said.push(text) },
  };
  const announce = load('hooks/use-announce.ts', { 'react-native': rn });
  const part = (path, extra = {}) => load(path, {
    'react-native': rn,
    '@/hooks/use-announce': announce,
    '@/components/themed-text': { ThemedText: rec('ThemedText') }, '@/components/ui/LineIcon': { LineIcon: () => null },
    '@/theme/tokens': tokens,
    '@/i18n': { useT: () => t },
    '@/hooks/use-proplus': { useRightsSettled: () => true, useRightsState: () => 'settled' },
    ...extra,
  });
  return { seen, said, of, rec, t, part };
}
const noop = () => {};

test('FormInput：名前は指定が無ければ見出し（明示の undefined でも）・指定が勝つ・エラーは 1 回読む', async () => {
  const k = kit();
  const { FormInput } = k.part('components/ui/FormInput.tsx');
  const base = { label: '場所の名前', value: '', onChangeText: noop };
  const screen = await render(h(FormInput, { ...base, accessibilityLabel: undefined }));
  assert.equal(k.of('TextInput').at(-1).accessibilityLabel, '場所の名前');
  await screen.rerender(h(FormInput, { ...base, accessibilityLabel: '別の名前', error: '長すぎます' }));
  assert.equal(k.of('TextInput').at(-1).accessibilityLabel, '別の名前');
  await screen.rerender(h(FormInput, { ...base, value: 'a', error: '長すぎます' }));
  await screen.rerender(h(FormInput, { ...base, value: 'ab', error: 'あと 2 文字です' }));
  assert.deepEqual(k.said, ['長すぎます']);
});

test('PrimaryButton・SecondaryButton：待ちの間も名前が残り、busy と disabled を伝える', async () => {
  for (const name of ['PrimaryButton', 'SecondaryButton']) {
    const k = kit();
    const Button = k.part(`components/ui/${name}.tsx`)[name];
    await render(h(Button, { title: '保存する', onPress: noop, loading: true }));
    const props = k.of('Pressable').at(-1);
    assert.equal(props.accessibilityLabel, '保存する', name);
    assert.equal(props.accessibilityRole, 'button', name);
    assert.deepEqual(props.accessibilityState, { disabled: true, busy: true }, name);
  }
});

test('アイコンつきのボタンは文を 3 行まで出す（アイコンの分だけ狭いので、2 行だと大きい文字で「…」になる）', async () => {
  for (const name of ['PrimaryButton', 'SecondaryButton']) for (const [icon, lines] of [[undefined, 2], [h('icon'), 3]]) {
    const k = kit();
    await render(h(k.part(`components/ui/${name}.tsx`)[name], { title: '保存する', onPress: noop, icon }));
    assert.equal(k.of('Text').find((p) => p.children === '保存する').numberOfLines, lines, name);
  }
});

test('LineIcon：名前・色・大きさを渡す。読み上げず、押す操作も受けない', async () => {
  const k = kit();
  const { LineIcon } = k.part('components/ui/LineIcon.tsx', { 'expo-symbols': { SymbolView: k.rec('SymbolView') } });
  const name = { ios: 'trash', android: 'delete', web: 'delete' };
  await render(h(LineIcon, { name, color: '#123456', size: 15, style: { marginTop: 2 } }));
  assert.deepEqual(k.of('SymbolView').at(-1), { name, tintColor: '#123456', size: 15 });
  const { children: _, ...box } = k.of('View').at(-1);
  assert.deepEqual(box, { style: { marginTop: 2 }, accessible: false, 'aria-hidden': true, accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants', pointerEvents: 'none' });
});

test('SettingRow は押せる時だけボタン・SettingSection の題は見出し', async () => {
  const k = kit();
  const { SettingRow } = k.part('components/ui/SettingRow.tsx', { '@/components/domain/ColorIcon': { ColorIcon: () => null } });
  const { SettingSection } = k.part('components/ui/SettingSection.tsx');
  await render(h(SettingRow, { label: 'a', onPress: noop }));
  assert.equal(k.of('Pressable').at(-1).accessibilityRole, 'button');
  await render(h(SettingRow, { label: 'a', value: 'b' }));
  assert.equal(k.of('Pressable').at(-1).accessibilityRole, undefined);
  assert.equal(k.of('Pressable').at(-1).accessibilityLabel, undefined, '名前を足すと値が読まれなくなる');
  await render(h(SettingRow, { label: 'a', onPress: noop, selected: true }));
  assert.deepEqual(k.of('Pressable').at(-1).accessibilityState, { selected: true });
  await render(h(SettingSection, { title: '題' }, null));
  assert.equal(k.of('ThemedText').find((p) => p.children === '題').accessibilityRole, 'header');
});

test('SettingRow の頭の四角：題より前・読み上げの役と状態は同じ。四角の在る行は題も値も「…」にしない', async () => {
  const k = kit();
  const icons = [];
  const { SettingRow } = k.part('components/ui/SettingRow.tsx', { '@/components/domain/ColorIcon': { ColorIcon: (p) => (icons.push(p), null) } });
  const icon = { name: { ios: 'plus' }, background: '#000000' };
  await render(h(SettingRow, { label: '題', value: '値', icon, onPress: noop }));
  assert.deepEqual(icons, [{ name: icon.name, background: icon.background }], '大きさは 30pt（指定しない）');
  const press = k.of('Pressable').at(-1);
  assert.equal(press.accessibilityRole, 'button');
  assert.equal(press.accessibilityLabel, undefined);
  for (const text of ['題', '値']) assert.equal(k.of('ThemedText').find((p) => p.children === text).numberOfLines, undefined, text);
});

test('SettingSection の区切り線：四角の在る節は、左の端を文字の頭（16＋30＋12）にそろえる。ほかは今のまま', async () => {
  for (const [iconRows, left] of [[false, 16], [true, 58]]) {
    const k = kit();
    const { SettingSection } = k.part('components/ui/SettingSection.tsx');
    await render(h(SettingSection, { iconRows }, h('a'), h('b')));
    const lines = k.of('View').map((p) => Object.assign({}, ...[p.style].flat().filter(Boolean))).filter((s) => s.marginLeft !== undefined);
    assert.deepEqual(lines.map((s) => s.marginLeft), [left], String(iconRows));
  }
});

test('Toast・ErrorMessage・NumberInputError：出た文を 1 回読む（Toast は補足も）', async () => {
  const k = kit();
  const { Toast } = k.part('components/ui/Toast.tsx');
  const { ErrorMessage } = k.part('components/ui/ErrorMessage.tsx');
  const { NumberInputError } = k.part('components/number-input-error.tsx');
  const toast = await render(h(Toast, { message: null }));
  await toast.rerender(h(Toast, { message: '保存しました' }));
  await toast.rerender(h(Toast, { message: null }));
  await toast.rerender(h(Toast, { message: '保存しました', caption: '候補' }));
  await toast.unmount();
  await render(h(ErrorMessage, { message: '作成できません' }));
  const number = await render(h(NumberInputError, { result: { ok: false, error: 'empty' } }));
  await number.rerender(h(NumberInputError, { result: { ok: false, error: 'negative' } }));
  assert.deepEqual(k.said, ['保存しました', '保存しました\n候補', '作成できません', 'numberInput.error.negative']);
});

test('photo-modal の閉じるボタンに役と名前', async () => {
  const k = kit();
  const { PhotoModal } = k.part('components/photo-modal.tsx', { '@/components/resilient-photo': { ResilientPhoto: k.rec('Photo') } });
  const onClose = () => {};
  await render(h(PhotoModal, { uri: 'file:///a.jpg', onClose }));
  const close = k.of('TouchableOpacity').at(-1);
  assert.deepEqual([close.accessibilityRole, close.accessibilityLabel, close.onPress === onClose], ['button', 'common.close', true]);
});

test('Chip は上下 4 が既定（渡せば勝つ）・Row と LinkRow の本体は押せる時だけボタン', async () => {
  const k = kit();
  const ui = k.part('components/proplus/proplus-ui.tsx', { 'expo-router': { router: {} } });
  await render(h(ui.Chip, { label: 'a', onPress: noop }));
  assert.deepEqual(k.of('Pressable').at(-1).hitSlop, { top: 4, bottom: 4 });
  // `disabled` を渡さなければ押せる札（読み上げにも「使えない」を言わない）
  assert.ok(!k.of('Pressable').at(-1).disabled);
  assert.ok(!k.of('Pressable').at(-1).accessibilityState.disabled);
  await render(h(ui.Chip, { label: 'a', onPress: noop, hitSlop: 6 }));
  assert.equal(k.of('Pressable').at(-1).hitSlop, 6);
  assert.ok(ui.pp.chips.gap >= 8, '隣の行と重ならない間');
  for (const [component, props] of [[ui.Row, { title: 'a' }], [ui.LinkRow, { title: 'a' }]]) {
    await render(h(component, { ...props, onPress: noop }));
    assert.equal(k.of('Pressable').at(-1).accessibilityRole, 'button');
    await render(h(component, props));
    assert.equal(k.of('Pressable').at(-1).accessibilityRole, undefined);
  }
});

test('CurrentPlanCard：取得に失敗した時だけ外側を 1 つの要素にせず、再試行に届く', async () => {
  for (const failed of [true, false]) {
    const k = kit();
    const icons = [];
    const { CurrentPlanCard } = k.part('components/domain/CurrentPlanCard.tsx', {
      '@/components/domain/ColorIcon': { ColorIcon: (p) => (icons.push(p), null) }, '@/components/domain/feature-icons': k.part('components/domain/feature-icons.ts', {}),
      'expo-router': { router: {} },
      '@/config/feature-flags': { SHOW_PRO_PLUS: false, DEV_PRO_PLUS_PREVIEW: false, PRO_PLUS_QA: false },
      '@/config/limits': { FREE_LIMITS: { saves: 1, trips: 1 } },
      '@/lib/proplus/proplus-purchase-core': {},
      '@/hooks/use-purchases': {
        usePurchases: () => ({ isPro: false, isInitialized: true, isLoading: false, error: failed ? 'x' : null, refreshCustomerInfo: noop }),
        useProPlanDetails: () => ({ planPeriod: null }),
        usePlanTier: () => 'free',
      },
    });
    await render(h(CurrentPlanCard));
    // 題の頭の四角は、設定のプランの金（H-X98）
    assert.deepEqual(icons.map((p) => [p.name.ios, p.background]), [['crown.fill', tokens.settingIconColor.plan]]);
    const [card, retry] = k.of('Pressable');
    assert.equal(card.accessible, !failed);
    assert.equal(retry?.accessibilityLabel, failed ? 'currentPlan.retry' : undefined);
  }
});

test('比較の表の 1 行は 1 つの要素：項目・列の名前と値。記号は言葉にする', async () => {
  const k = kit();
  const compare = k.part('components/proplus/plan-compare.tsx', {
    'expo-router': { router: {} },
    '@/components/domain/FeatureHead': { FeatureTile: k.rec('FeatureTile') },
    '@/components/ui': { LineIcon: () => null, GhostButton: k.rec('GhostButton') },
    '@/config/feature-flags': { SHOW_PRO_PLUS: false },
    '@/hooks/use-proplus': {},
    '@/lib/proplus/screen-flow-core': {},
  });
  await render(h(compare.PlanComparisonTable, { rows: [{ label: '地図', free: '—', pro: '○', proPlus: '準備中' }] }));
  const row = k.of('View').find((p) => p.accessible);
  assert.equal(row.accessibilityLabel, '地図・proplusPlans.head.free plan.value.unavailable・Pro plan.value.available・Pro+ 準備中');
  const pro = readFileSync(new URL('../app/pro-features.tsx', import.meta.url), 'utf8');
  assert.match(pro, /accessible\s+accessibilityLabel=\{compareRowLabel\(t, t\(r\.labelKey\), \[\[t\('proFeatures\.head\.free'\), cell\(r\.free\)\], \['Pro', cell\(r\.pro\)\]\]\)\}/);
});

const SRC = new URL('../', import.meta.url);
const sources = readdirSync(SRC, { recursive: true }).map((f) => f.replaceAll('\\', '/')).filter((f) => f.endsWith('.tsx'))
  .map((file) => ({ file, text: readFileSync(new URL(file, SRC), 'utf8') }));

test('Pro+ の節の題（pp.h2）は見出し。例外は待ちの状態の文 1 つだけ', () => {
  const missing = sources.flatMap(({ file, text }) => text.split('\n')
    .filter((line) => /pp\.h2\b/.test(line) && !/accessibilityRole=(?:"header"|\{[^}]*'header')/.test(line))
    .map((line) => `${file}: ${line.trim()}`));
  assert.deepEqual(missing, ["app/proplus/assist.tsx: <ThemedText style={pp.h2}>{t('proplus.assist.sending.thinking')}</ThemedText>"]);
});

test('accessibilityLiveRegion（iOS では何もしない）を足したファイルは、同じ数より少なくない知らせも置く', () => {
  const count = (text, pattern) => text.match(pattern)?.length ?? 0;
  const files = sources.filter(({ text }) => text.includes('accessibilityLiveRegion='));
  assert.ok(files.length >= 6);
  for (const { file, text } of files) {
    assert.ok(count(text, /<(?:Announce message|ProPlusResultAnnounce result)=/g) >= count(text, /accessibilityLiveRegion=/g), file);
  }
});

test('値札の読み取り：1 回終わるたびに読む（同じ文が続いても）。候補を使う・残すでは読まない', async () => {
  const { said, Announce } = (() => { const k = kit(); return { said: k.said, ...k.part('hooks/use-announce.ts') }; })();
  const scan = (id) => h(Announce, { key: id, message: '読み取りました' });
  const screen = await render(h('x-screen', null, scan(1)));
  await screen.rerender(h('x-screen', null, scan(1)));
  await screen.rerender(h('x-screen', null, scan(2)));
  assert.deepEqual(said, ['読み取りました', '読み取りました']);
  const text = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');
  assert.equal(text.match(/setScanSpoken\(/g).length, 1, '読み取りの完了だけが番号を進める');
  assert.ok(text.indexOf('setScanSpoken((') < text.indexOf('if (hasComparableReading('), '候補になる読み直しでも進める');
  assert.match(text, /key=\{scanSpoken\.id\}/);
});

test('会話の節：残り時間が変わっても読み直さない（読むのは段の状態）', async () => {
  const k = kit();
  const stubs = Object.fromEntries(['GhostButton', 'PrimaryButton', 'SecondaryButton', 'SectionCard'].map((n) => [`@/components/ui/${n}`, { [n]: k.rec(n) }]));
  const { ConversationPanel } = k.part('components/proplus/conversation-panel.tsx', { ...stubs, '@/components/proplus/proplus-ui': { Notice: k.rec('Notice'), pp: {} } });
  const view = (status) => ({ usage: [], languages: [], notes: [], talk: [], rows: [], status, statusSpoken: '接続中' });
  const screen = await render(h(ConversationPanel, { view: view('接続中・残り 1:00') }));
  await screen.rerender(h(ConversationPanel, { view: view('接続中・残り 0:59') }));
  assert.deepEqual(k.said, ['接続中']);
  const core = readFileSync(new URL('../lib/ai/ai-conversation-screen-core.ts', import.meta.url), 'utf8');
  assert.match(core, /view\.statusSpoken = t\('aiTranslate\.voice\.status', \{ phase \}\);/);
});

test('会話の節：聞き取り中・読み上げ中は読まず、失敗は止まった後に 1 回', async () => {
  const k = kit();
  const stubs = Object.fromEntries(['GhostButton', 'PrimaryButton', 'SecondaryButton', 'SectionCard'].map((n) => [`@/components/ui/${n}`, { [n]: k.rec(n) }]));
  const { ConversationPanel } = k.part('components/proplus/conversation-panel.tsx', { ...stubs, '@/components/proplus/proplus-ui': { Notice: k.rec('Notice'), pp: {} } });
  const view = (over) => ({ usage: [], languages: [], notes: [], talk: [], rows: [], statusSpoken: '通訳中', voiceBusy: false, ...over });
  const screen = await render(h(ConversationPanel, { view: view({ voiceBusy: true, statusSpoken: '接続中', activity: 'マイクで聞き取り中。話してください' }) }));
  await screen.rerender(h(ConversationPanel, { view: view({ voiceBusy: true, activity: '訳を読み上げています…', failureSpoken: '中断されました' }) }));
  assert.deepEqual(k.said, []);
  await screen.rerender(h(ConversationPanel, { view: view({ failureSpoken: '中断されました' }) }));
  assert.deepEqual(k.said, ['中断されました']);
  await screen.rerender(h(ConversationPanel, { view: view({ statusSpoken: null, error: '自分で終えました', endedByUser: true }) }));
  assert.deepEqual(k.said, ['中断されました']);
});
