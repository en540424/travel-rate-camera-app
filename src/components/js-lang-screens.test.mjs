/**
 * 言葉まわりの画面：設定の「表示言語」（GX-02）・AI 翻訳と通常の翻訳の違い（PX-03）・ヘルプの言語の質問・現地の言語の行の印（GX-09）。
 *
 * 実行: node --test src/components/js-lang-screens.test.mjs
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

import { h, host, load, render } from '../../tools/test-helpers/mini-render.mjs';

globalThis.__DEV__ = false;
register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { DICTIONARIES } = await import('../i18n/dict/index.ts');
const C = await import('../i18n/i18n-core.ts');
const { APP_LANGUAGES, createTranslator } = C;
const flags = await import('../config/feature-flags.ts');

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

test('表示言語の出し方：本番の今は出さない。多言語を出す iPhone は iOS の設定へ。開発と Web はアプリ内で切替。Android は出さない', () => {
  const cases = [
    [{ devPreview: false, multilingualUi: false, isWeb: false, isIos: true }, 'none'],
    [{ devPreview: false, multilingualUi: false, isWeb: true, isIos: false }, 'none'],
    [{ devPreview: false, multilingualUi: true, isWeb: false, isIos: true }, 'system'],
    [{ devPreview: false, multilingualUi: true, isWeb: false, isIos: false }, 'none'],
    [{ devPreview: false, multilingualUi: true, isWeb: true, isIos: false }, 'switch'],
    [{ devPreview: true, multilingualUi: false, isWeb: false, isIos: true }, 'switch'],
  ];
  for (const [input, want] of cases) equal(C.decideLanguageSetting(input), want, JSON.stringify(input));
  equal(flags.SHOW_MULTILINGUAL_UI, false);
});

async function section(mode, lang, { fails = false } = {}) {
  const log = { opened: 0, alerts: [], rows: [] };
  const t = createTranslator(DICTIONARIES, lang);
  const Alert = { alert: (...args) => log.alerts.push(args) };
  const Linking = { openSettings: () => { log.opened += 1; return fails ? Promise.reject(new Error('x')) : Promise.resolve(); } };
  const { LanguagePreviewSection } = load('components/domain/LanguagePreviewSection.tsx', {
    'react-native': {
      Platform: { OS: 'ios' }, View: host('view'), StyleSheet: { create: (s) => s },
    },
    '@/lib/open-app-settings': load('lib/open-app-settings.ts', { 'react-native': { Alert, Linking }, '@/i18n': { getT: () => t } }),
    '@/components/themed-text': { ThemedText: host('text') },
    '@/components/ui': {
      SettingRow: (props) => { log.rows.push(props); return h('row', null, props.label, props.value ?? ''); },
      SettingSection: ({ title, children }) => h('section', null, title, children),
    },
    '@/theme/tokens': { color: {}, settingIconColor: { language: '#3F55B8' } },
    '@/i18n': {
      APP_LANGUAGES, languageSettingMode: () => mode, useT: () => t, useAppLanguage: () => lang,
      getTranslatorFor: (l) => createTranslator(DICTIONARIES, l), useI18nStore: { getState: () => ({ setLanguage: () => {} }) },
    },
  });
  const r = await render(h(LanguagePreviewSection));
  const text = r.text();
  return { log, text, r, t };
}

test('多言語を出す iPhone：今の言語の名前（その言語の表記）・案内・「設定」を開く行。押すと開く', async () => {
  for (const lang of APP_LANGUAGES) {
    const { log, text, r, t } = await section('system', lang);
    const name = createTranslator(DICTIONARIES, lang)(`language.name.${lang}`);
    deepEqual(log.rows.map((row) => row.label), [name, t('settings.language.openSystemSettings')], lang);
    ok(text.includes(t('settings.language.missingHint')), lang);
    ok(text.includes(t('settings.language.title')) && text.includes(t('settings.language.followsSystem')), lang);
    equal(log.rows[0].onPress, undefined, '今の言語の行は押せない');
    await r.act(async () => { log.rows[1].onPress(); await tick(); });
    equal(log.opened, 1);
    deepEqual(log.alerts, []);
    await r.unmount();
  }
});

test('「設定」が開けない時は、落ちずに知らせる', async () => {
  const { log, r, t } = await section('system', 'ja', { fails: true });
  await r.act(async () => { log.rows[1].onPress(); await tick(); });
  equal(log.alerts.length, 1);
  equal(log.alerts[0][0], t('plan.alert.openFailed.title'));
  await r.unmount();
});

test('出さない形では何も描かない。アプリ内の切替は今のまま（13 言語の行）', async () => {
  const none = await section('none', 'ja');
  equal(none.text, '');
  const sw = await section('switch', 'ja');
  equal(sw.log.rows.length, APP_LANGUAGES.length);
  ok(!sw.text.includes(sw.t('settings.language.followsSystem')));
});

async function help(show, os, lang) {
  const t = createTranslator(DICTIONARIES, lang);
  const presses = [];
  const screen = load('app/help.tsx', {
    'react-native': {
      Platform: { OS: os }, View: host('view'), ScrollView: host('scroll'), StyleSheet: { create: (s) => s },
      Pressable: ({ onPress, children }) => { presses.push(onPress); return h('pressable', null, typeof children === 'function' ? children({ pressed: false }) : children); },
    },
    '@/components/themed-text': { ThemedText: host('text') },
    '@/config/feature-flags': { SHOW_PRO_PLUS: false, DEV_PRO_PLUS_PREVIEW: false, PRO_PLUS_QA: false, SHOW_MULTILINGUAL_UI: show },
    '@/config/limits': { FREE_LIMITS: { saves: 10, trips: 1 } },
    '@/i18n': { useT: () => t },
    '@/theme/tokens': { color: {}, radius: {}, shadow: {} },
  }).default;
  const r = await render(h(screen));
  const before = r.text();
  const count = presses.length;
  if (count === 6) await r.act(() => presses[5]());
  const after = r.text();
  await r.unmount();
  return { before, after, count, t };
}

test('ヘルプの言語の質問：多言語を出す iPhone だけ、末尾に 1 つ足す。ほかは今の 5 問', async () => {
  for (const lang of APP_LANGUAGES) {
    for (const [show, os] of [[false, 'ios'], [false, 'web'], [true, 'web'], [true, 'android']]) {
      const out = await help(show, os, lang);
      equal(out.count, 5, `${lang} ${show} ${os}`);
      ok(!out.before.includes(out.t('help.faq.language.q')));
    }
    const open = await help(true, 'ios', lang);
    equal(open.count, 6, lang);
    ok(open.after.includes(open.t('help.faq.language.a')), lang);
  }
});

test('現地の言語の行：国・地域からの候補の時だけ、印の文にする', async () => {
  const t = createTranslator(DICTIONARIES, 'ja');
  const lines = [];
  const { LocalLanguageRow } = load('components/live-text/LocalLanguageRow.tsx', {
    'react-native': { Alert: { alert: () => {} }, Pressable: ({ children }) => h('pressable', null, children), StyleSheet: { create: (s) => s } },
    '@/components/themed-text': { ThemedText: ({ numberOfLines, children }) => { lines.push(numberOfLines); return h('text', null, children); } },
    '@/config/translation-language-names': { getLanguageDisplayName: (code) => code },
    '@/i18n': { useT: () => t },
    '@/theme/tokens': { color: {}, radius: {} },
  });
  for (const [fromRegions, key] of [[true, 'translation.localLanguage.fromRegion'], [undefined, 'translation.localLanguage.current']]) {
    const r = await render(h(LocalLanguageRow, { choice: { choices: ['fr', 'es'], chosen: 'es', guidance: false, fromRegions }, onChoose: () => {}, variant: 'tab' }));
    equal(r.text(), t(key, { language: 'es' }));
    // 印は文の末尾なので、長い言語でも切れないように 2 行まで
    equal(lines.at(-1), fromRegions ? 2 : 1);
    await r.unmount();
  }
});
