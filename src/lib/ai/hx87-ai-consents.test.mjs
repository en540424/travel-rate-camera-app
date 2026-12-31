/**
 * H-X87：AI の同意の取り消し。記録の読み取りと削除・取り消しの画面・設定の行の出し分け。記録の置き場は偽のファイル。
 */
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

import { h, host, load, render } from '../../../tools/test-helpers/mini-render.mjs';

globalThis.__DEV__ = false;
register('../proplus/ts-resolve-hook.mjs', import.meta.url);
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator } = await import('../../i18n/i18n-core.ts');
const theme = await import('../../theme/tokens.ts');
const t = createTranslator(DICTIONARIES, 'ja');

function world() {
  const fs = { files: new Map(), failDelete: false, failRead: false };
  const stub = {
    documentDirectory: 'file:///doc/',
    getInfoAsync: async (p) => ({ exists: fs.files.has(p) || p.endsWith('/') }),
    readAsStringAsync: async (p) => { if (fs.failRead) throw new Error('read'); return fs.files.get(p); },
    writeAsStringAsync: async (p, v) => { fs.files.set(p, v); },
    makeDirectoryAsync: async () => {},
    deleteAsync: async (p) => { if (fs.failDelete) throw new Error('delete'); fs.files.delete(p); },
  };
  const modules = { 'expo-file-system/legacy': stub };
  const libs = {
    translate: load('lib/ai/ai-consent.ts', modules),
    assistant: load('lib/ai/ai-assistant-consent.ts', modules),
    itinerary: load('lib/ai/ai-itinerary-consent.ts', modules),
  };
  const all = load('lib/ai/ai-consents.ts', { ...modules, './ai-consent': libs.translate, './ai-assistant-consent': libs.assistant, './ai-itinerary-consent': libs.itinerary });
  const save = { translate: libs.translate.saveAiConsent, assistant: libs.assistant.saveAiAssistantConsent, itinerary: libs.itinerary.saveAiItineraryConsent };
  const has = { translate: libs.translate.hasAiConsent, assistant: libs.assistant.hasAiAssistantConsent, itinerary: libs.itinerary.hasAiItineraryConsent };
  return { fs, libs, all, save, has };
}

test('状態：無い・同意済み・古い版（効かないので無い）・読めない（「同意していない」にしない）', async () => {
  const w = world();
  assert.deepEqual(await w.all.readAiConsentStates(), { translate: 'none', assistant: 'none', itinerary: 'none' });
  await w.save.translate();
  await w.save.itinerary();
  assert.deepEqual(await w.all.readAiConsentStates(), { translate: 'given', assistant: 'none', itinerary: 'given' });
  w.fs.files.set(w.libs.translate.AI_CONSENT_FILE, JSON.stringify({ version: 1 }));
  assert.equal((await w.all.readAiConsentStates()).translate, 'none');
  w.fs.files.set(w.libs.translate.AI_CONSENT_FILE, '{');
  assert.equal((await w.all.readAiConsentStates()).translate, 'unknown');
  w.fs.failRead = true;
  assert.equal((await w.all.readAiConsentStates()).itinerary, 'unknown');
});

test('取り消し：選んだ 1 つだけが消え、その機能は次に同意の画面から。消せなければ false で残る', async () => {
  for (const kind of ['translate', 'assistant', 'itinerary']) {
    const w = world();
    for (const save of Object.values(w.save)) await save();
    assert.equal(await w.all.revokeAiConsent(kind), true);
    for (const [other, has] of Object.entries(w.has)) assert.equal(await has(), other !== kind, `${kind}/${other}`);
    w.fs.failDelete = true;
    const rest = kind === 'translate' ? 'assistant' : 'translate';
    assert.equal(await w.all.revokeAiConsent(rest), false);
    assert.equal(await w.has[rest](), true);
  }
});

async function openScreen(w, open = { translate: false, assistant: false, itinerary: false }, hasVoice = true) {
  const alerts = [];
  let buttons = [];
  const component = load('app/ai-consents.tsx', {
    'expo-router': { useFocusEffect: (cb) => w.React.useEffect(cb, [cb]) },
    'react-native': { Alert: { alert: (title, body, b) => alerts.push({ title, body, buttons: b }) }, ScrollView: host('scroll'), View: host('view'), StyleSheet: { create: (x) => x }, Pressable: ({ children, onPress, accessibilityLabel }) => { buttons.push({ label: accessibilityLabel, onPress }); return h('button', null, children); } },
    '@/components/themed-text': { ThemedText: host('text') },
    '@/components/domain/AiConsentsRow': { useAiConsentEntrances: () => open },
    '@/hooks/use-proplus': { useProPlusFeatures: () => ({ hasVoice }) },
    '@/i18n': { useT: () => t },
    '@/lib/ai/ai-consents': w.all,
    '@/theme/tokens': theme,
  }).default;
  const app = await render(h(component));
  const labelOf = (key) => t('common.actionFor', { action: t('fx.settings.revoke'), name: t(key) });
  const press = (label) => app.act(async () => { const b = buttons.findLast((x) => x.label === label); assert.ok(b, label); b.onPress(); });
  return { app, alerts, labelOf, press, shown: () => app.text(), reset: () => { buttons = []; }, labels: () => [...new Set(buttons.map((b) => b.label))] };
}
const { createRequire } = await import('node:module');
const React = createRequire(import.meta.url)('react');
const settle = () => new Promise((r) => setTimeout(r, 0));

test('画面：同意している物だけに「同意を取り消す」。確かめてから消し、消えたら状態が変わる', async () => {
  const w = { ...world(), React };
  await w.save.translate();
  await w.save.assistant();
  const s = await openScreen(w);
  await s.app.act(settle);
  assert.deepEqual(s.labels().sort(), [s.labelOf('proplus.compare.aiTranslate'), s.labelOf('proplus.assist.title')].sort());
  await s.press(s.labelOf('proplus.assist.title'));
  assert.equal(s.alerts[0].title, t('aiConsents.confirm.title'));
  assert.deepEqual(s.alerts[0].buttons.map((b) => [b.text, b.style]), [[t('common.cancel'), 'cancel'], [t('fx.settings.revoke'), 'destructive']]);
  assert.equal(await w.has.assistant(), true, '確かめるまで消さない');
  s.reset();
  await s.app.act(async () => { s.alerts[0].buttons[1].onPress(); await settle(); await settle(); });
  assert.deepEqual([await w.has.assistant(), await w.has.translate(), s.alerts.length], [false, true, 1]);
  assert.deepEqual(s.labels(), [s.labelOf('proplus.compare.aiTranslate')]);
  await s.app.unmount();
});

test('画面：消せなかった時は失敗と出し、同意している表示のまま', async () => {
  const w = { ...world(), React };
  await w.save.itinerary();
  const s = await openScreen(w);
  await s.app.act(settle);
  w.fs.failDelete = true;
  await s.press(s.labelOf('aiConsents.itinerary'));
  s.reset();
  await s.app.act(async () => { s.alerts[0].buttons[1].onPress(); await settle(); await settle(); });
  assert.equal(s.alerts[1].title, t('aiConsents.failed.title'));
  assert.ok(s.shown().includes(t('aiConsents.state.given')), s.shown());
  assert.deepEqual(s.labels(), [s.labelOf('aiConsents.itinerary')]);
  await s.app.unmount();
});

test('画面：記録の無い物は、入口が開いている機能だけを並べる', async () => {
  const w = { ...world(), React };
  await w.save.itinerary();
  const names = (s) => ['proplus.compare.aiTranslate', 'proplus.assist.title', 'aiConsents.itinerary'].filter((k) => s.shown().includes(t(k)));
  let s = await openScreen(w);
  await s.app.act(settle);
  assert.deepEqual(names(s), ['aiConsents.itinerary']);
  await s.app.unmount();
  s = await openScreen(w, { translate: true, assistant: false, itinerary: false });
  await s.app.act(settle);
  assert.deepEqual(names(s), ['proplus.compare.aiTranslate', 'aiConsents.itinerary']);
  await s.app.unmount();
});

test('画面：入口が閉じた人が最後の同意を取り消しても、画面は空にならず「同意していません」が残る', async () => {
  const w = { ...world(), React };
  await w.save.translate();
  const s = await openScreen(w);
  await s.app.act(settle);
  await s.press(s.labelOf('proplus.compare.aiTranslate'));
  s.reset();
  await s.app.act(async () => { s.alerts[0].buttons[1].onPress(); await settle(); await settle(); });
  assert.equal(await w.has.translate(), false);
  assert.ok(s.shown().includes(t('proplus.compare.aiTranslate')) && s.shown().includes(t('aiConsents.state.none')), s.shown());
  assert.deepEqual([s.labels(), s.alerts.length], [[], 1]);
  await s.app.unmount();
});

test('記録を読めない時：画面は「確かめられない」と取り消すボタンを出し、設定の行も出る', async () => {
  const w = { ...world(), React };
  await w.save.translate();
  w.fs.failRead = true;
  const s = await openScreen(w);
  await s.app.act(settle);
  assert.ok(s.shown().includes(t('aiConsents.state.unknown')), s.shown());
  assert.ok(s.labels().includes(s.labelOf('proplus.compare.aiTranslate')));
  await s.app.unmount();
  assert.equal(await settingsRowVisible(w, 'hidden', false, { gate: false, flags: false, os: 'ios' }), true);
});

async function settingsRowVisible(w, access, hasAi, env) {
  let visible = null;
  const lib = load('components/domain/AiConsentsRow.tsx', {
    'expo-router': { router: { push: () => {} }, useFocusEffect: (cb) => React.useEffect(cb, [cb]) },
    'react-native': { Platform: { OS: env.os } },
    '@/components/ui': { SettingRow: () => null },
    '@/theme/tokens': theme,
    '@/config/assist-gate': { ASSIST_GATE_OPEN: env.gate },
    '@/config/feature-flags': { SHOW_ITINERARY_IMPORT: env.flags, DEV_PRO_PLUS_PREVIEW: false, PRO_PLUS_QA: false },
    '@/hooks/use-proplus': { useProPlusAccess: () => access, useProPlusFeatures: () => ({ hasAi }) },
    '@/i18n': { useT: () => t },
    '@/lib/ai/ai-consents': w.all,
  });
  const app = await render(h(() => { visible = lib.useAiConsentsRowVisible(); return null; }));
  await app.act(settle);
  await app.unmount();
  return visible;
}

test('設定の行を出すか：同意が残っていれば契約が切れた人にも。同意が無ければ入口が開いている人だけ。Web では出さない', async () => {
  const off = { gate: false, flags: false, os: 'ios' };
  const cases = [
    ['hidden', true, false, off, false], ['upsell', true, false, off, false], ['read_only', true, false, off, false], ['full', false, false, off, false],
    ['full', true, false, off, true], ['full', false, false, { ...off, gate: true }, true], ['full', false, false, { ...off, flags: true }, true],
    ['hidden', false, true, off, true], ['upsell', false, true, off, true], ['read_only', true, true, off, true], ['full', true, true, { ...off, os: 'web' }, false],
  ];
  for (const [access, hasAi, consented, env, shown] of cases) {
    const w = world();
    if (consented) await w.save.translate();
    let visible = null;
    const pushed = [];
    let row = null;
    const lib = load('components/domain/AiConsentsRow.tsx', {
      'expo-router': { router: { push: (x) => pushed.push(x) }, useFocusEffect: (cb) => React.useEffect(cb, [cb]) },
      'react-native': { Platform: { OS: env.os } },
      '@/components/ui': { SettingRow: (p) => { row = p; return h('row', null, p.label); } },
      '@/theme/tokens': theme,
      '@/config/assist-gate': { ASSIST_GATE_OPEN: env.gate },
      '@/config/feature-flags': { SHOW_ITINERARY_IMPORT: env.flags, DEV_PRO_PLUS_PREVIEW: false, PRO_PLUS_QA: false },
      '@/hooks/use-proplus': { useProPlusAccess: () => access, useProPlusFeatures: () => ({ hasAi }) },
      '@/i18n': { useT: () => t },
      '@/lib/ai/ai-consents': w.all,
    });
    const Probe = () => { visible = lib.useAiConsentsRowVisible(); return h(lib.AiConsentsRow); };
    const app = await render(h(Probe));
    await app.act(settle);
    assert.equal(visible, shown, `${access}/${hasAi}/${consented}/${env.os}`);
    row.onPress();
    assert.deepEqual([row.label, pushed], [t('aiConsents.title'), ['/ai-consents']]);
    assert.deepEqual(row.icon, { name: { ios: 'hand.raised', android: 'front_hand', web: 'front_hand' }, background: theme.settingIconColor.consent });
    await app.unmount();
  }
});

test('設定の画面：行は出す時だけ子にする（区切り線が余らない）', async () => {
  const { readFileSync } = await import('node:fs');
  const screen = readFileSync(new URL('../../app/settings.tsx', import.meta.url), 'utf8');
  assert.match(screen, /const showAiConsents = useAiConsentsRowVisible\(\);/);
  assert.match(screen, /\{showAiConsents && <AiConsentsRow \/>\}/);
  assert.equal(screen.split('<AiConsentsRow').length - 1, 1);
});

test('翻訳の行の名前は、翻訳の画面の題と同じ分け方（音声の無い版は「テキスト翻訳」の名前）', async () => {
  for (const [hasVoice, key, other] of [[true, 'proplus.compare.aiTranslate', 'proplus.feature.aiText.title'], [false, 'proplus.feature.aiText.title', 'proplus.compare.aiTranslate']]) {
    const w = { ...world(), React };
    await w.save.translate();
    const s = await openScreen(w, undefined, hasVoice);
    await s.app.act(settle);
    assert.ok(s.shown().includes(t(key)) && !s.shown().includes(t(other)), s.shown());
    assert.deepEqual(s.labels(), [s.labelOf(key)]);
    await s.press(s.labelOf(key));
    assert.equal(s.alerts[0].body, t('aiConsents.confirm.body', { name: t(key) }));
    await s.app.unmount();
  }
});

test('送る前の確認：記録を読めない・壊れている時は「同意していない」側（送らない側）', async () => {
  for (const kind of ['translate', 'assistant', 'itinerary']) {
    const w = world();
    await w.save[kind]();
    assert.equal(await w.has[kind](), true);
    w.fs.failRead = true;
    assert.equal(await w.has[kind](), false, `${kind} 読めない`);
    w.fs.failRead = false;
    for (const key of w.fs.files.keys()) w.fs.files.set(key, '{');
    assert.equal(await w.has[kind](), false, `${kind} 壊れている`);
  }
});

test('画面：確かめの「取り消す」を続けて 2 回押しても、取り消しは 1 回だけ（失敗の知らせを重ねない）', async () => {
  const w = { ...world(), React };
  await w.save.translate();
  const s = await openScreen(w);
  await s.app.act(settle);
  w.fs.failDelete = true;
  await s.press(s.labelOf('proplus.compare.aiTranslate'));
  await s.app.act(async () => {
    s.alerts[0].buttons[1].onPress();
    s.alerts[0].buttons[1].onPress();
    await settle();
    await settle();
  });
  assert.deepEqual(s.alerts.map((a) => a.title), [t('aiConsents.confirm.title'), t('aiConsents.failed.title')]);
  await s.app.unmount();
});
