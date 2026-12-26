/**
 * T09（H-R2：未完成の入口を公開版に出さない）：Pro+ のホーム・比較表・設定を、本物の hook（`use-proplus.ts`）と部品で描いて確かめる。
 * - 公開用の Build（`__DEV__` でなく `PRO_PLUS_QA` でもない）で中継が無い時：AI の行・入口が無く、「準備中」の行が 1 つも無い。押せる行の行き先は正しい
 * - 中継が入ると自動で出る（音声が準備中なら、テキストだけを出し、比較表の行の名前もテキスト翻訳にする）
 * - 開発用と検証用の Build：`652b7c0`（直す前）の版と、見える文・押せる物・行き先が全部同じ
 * - 説明の文（ホームの前置き・Pro の画面の案内・プラン画面）も出している機能に合わせる：公開用・中継なしでは、13 言語のどれでも
 *   「準備中」と「AI」の語が本文に 1 つも出ない。出し分けの条件は `useProPlusFeatures` の `hasAi`・`hasPreparing` だけ
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { register } from 'node:module';
import { test } from 'node:test';

import { h, host, load, React, render } from '../../tools/test-helpers/mini-render.mjs';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { DICTIONARIES } = await import('../i18n/dict/index.ts');
const { createTranslator } = await import('../i18n/i18n-core.ts');
const { makeSettingsEnv, loadSettingsTab } = await import('../../tools/test-helpers/settings-tab-env-w10c.mjs');
const { flatten } = await import('../../tools/test-helpers/screen-harness-w10b.mjs');
const t = createTranslator(DICTIONARIES, 'ja');
const accessCore = await import('../lib/proplus/proplus-access-core.ts');
const rightsCore = await import('../lib/rights-settled-core.ts');
const { create } = await import('zustand');

const BEFORE = '652b7c0';
const before = (path) => execFileSync('git', ['show', `${BEFORE}:src/${path}`], { encoding: 'utf8', maxBuffer: 1 << 24 });
const PREPARING = t('proplusPlans.badge.preparing');
/** 各言語で「AI」に当たる語（辞書の訳の語） */
const AI_WORD = { ja: 'AI', en: 'AI', de: 'KI', es: 'IA', fr: 'IA', id: 'AI', it: 'IA', ko: 'AI', pt: 'IA', th: 'AI', vi: 'AI', 'zh-Hans': 'AI', 'zh-Hant': 'AI' };
const hasWords = (lang, text) => {
  const preparing = createTranslator(DICTIONARIES, lang)('proplusPlans.badge.preparing');
  return new RegExp(`(?<![A-Za-z])${AI_WORD[lang]}(?![A-Za-z])`).test(text) || text.toLowerCase().includes(preparing.toLowerCase());
};

const BUILDS = { public: { dev: false, qa: false }, dev: { dev: true, qa: false }, qa: { dev: false, qa: true } };
const GATEWAYS = { none: { url: null, voice: false }, text: { url: 'https://relay.example', voice: false }, voice: { url: 'https://relay.example', voice: true } };

/** 1 つの Build・中継の組で、Pro+ の hook・部品・ホームを読み込む。`old` は直す前の版 */
/** `rights`：購入の権利の確認の形（本物の判定と store）。渡さなければ確認済み */
function world(build, gateway, old = false, lang = 'ja', extraFlags = {}, rights = null, access = 'full') {
  const t = createTranslator(DICTIONARIES, lang);
  const { dev, qa } = BUILDS[build];
  const source = (path) => (old ? before(path) : undefined);
  const pushed = [];
  const presses = [];
  const router = { push: (to) => pushed.push(typeof to === 'string' ? to : `${to.pathname}?${Object.values(to.params).join(',')}`) };
  const rn = {
    Alert: { alert: () => {} }, View: host('view'), ScrollView: host('scroll'), StyleSheet: { create: (s) => s, hairlineWidth: 1 },
    Pressable: ({ onPress, accessibilityLabel, children }) => {
      presses.push({ label: accessibilityLabel, run: onPress, child: children?.props?.children });
      return h('pressable', null, typeof children === 'function' ? children({ pressed: false }) : children);
    },
  };
  const flags = { DEV_PRO_PLUS_PREVIEW: dev, PRO_PLUS_QA: qa, SHOW_PRO_PLUS: build === 'public', ...extraFlags };
  const i18n = { useT: () => t };
  const core = load('lib/proplus/proplus-purchase-core.ts', {}, source('lib/proplus/proplus-purchase-core.ts'));
  const hook = load('hooks/use-proplus.ts', {
    'expo-router': {},
    'react-native': rn,
    '@/config/ai-gateway': { AI_CONVERSATION_READY: GATEWAYS[gateway].voice },
    '@/config/ai-gateway-resolved': { RESOLVED_AI_GATEWAY_URL: GATEWAYS[gateway].url },
    '@/config/feature-flags': flags,
    '@/config/limits': { FREE_LIMITS: { saves: 10, trips: 1 } },
    '@/i18n': i18n,
    '@/hooks/use-purchases': { useHasTier: () => true, usePurchases: () => ({ refreshCustomerInfo: rights?.refresh }) },
    '@/lib/dev-plan-override': { useDevPlanOverride: () => null },
    '@/lib/proplus/proplus-access-core': { ...accessCore, resolveProPlusFlags: () => ({ flagEnabled: true, simulateEntitlement: false }) },
    '@/lib/proplus/proplus-boot-core': { shouldLoadOnScreenOpen: () => false },
    '@/lib/proplus/proplus-permissions-core': { resolveProPlusAccess: () => access },
    '@/lib/proplus/proplus-purchase-core': core,
    '@/lib/proplus/proplus-store-core': { hasAnyProPlusData: () => false },
    '@/stores/proplus-store': { useProPlusStore: (pick) => (pick ? pick({ data: {}, loadStatus: 'ok' }) : { data: { places: [], events: [] }, loadStatus: 'ok' }) },
    '@/lib/rights-settled-core': rights ? rightsCore : { rightsSettled: () => true, rightsState: () => 'settled' },
    '@/stores/purchases-store': { usePurchasesStore: rights ? rights.store : (pick) => pick({}) },
  }, source('hooks/use-proplus.ts'));
  const ui = { ThemedText: host('text') };
  const compare = load('components/proplus/plan-compare.tsx', {
    'expo-router': { router },
    'react-native': rn,
    '@/components/themed-text': ui,
    '@/components/ui': { GhostButton: ({ title }) => h('button', null, title) },
    '@/config/feature-flags': flags,
    '@/hooks/use-proplus': hook,
    '@/i18n': i18n,
    '@/lib/proplus/screen-flow-core': { internalHref: (x) => x },
    '@/theme/tokens': { color: {}, radius: {}, shadow: {} },
  }, source('components/proplus/plan-compare.tsx'));
  const zero = () => 0;
  const home = load('app/proplus/index.tsx', {
    'expo-router': { router },
    'react-native': rn,
    '@/components/domain/DevPlanSection': { useDevPlanNoticeText: () => null },
    '@/components/proplus/no-trip-guide': { NoTripGuide: () => null },
    '@/components/proplus/plan-compare': compare,
    '@/components/proplus/proplus-ui': { AccessNotice: () => null, Notice: host('notice'), pp: {} },
    '@/components/themed-text': ui,
    '@/components/ui/SectionCard': { SectionCard: host('card') },
    '@/components/ui/SettingRow': {
      SettingRow: ({ label, value, onPress }) => {
        presses.push({ label, run: onPress });
        return h('row', null, label, value ?? '');
      },
    },
    '@/components/proplus/share-inbox-notice': { ShareInboxNotice: () => null },
    '@/config/assist-gate': { canConsult: () => false },
    '@/config/feature-flags': flags,
    '@/hooks/use-proplus': hook,
    '@/hooks/use-purchases': { usePlanTier: () => 'pro_plus' },
    '@/i18n': i18n,
    '@/lib/proplus/attachments-screen-core': { countLiveAttachments: zero },
    '@/lib/proplus/lists-screen-core': { countLiveListItems: zero },
    '@/lib/proplus/home-counts-core': { homeTripData: (d) => ({ ...d, places: d.places ?? [], events: d.events ?? [] }) },
    '@/lib/proplus/no-trip-guide-core': { showHomeNoTripGuide: () => false },
    '@/lib/proplus/notes-screen-core': { countLiveNotes: zero },
    '@/lib/proplus/reminders-screen-core': { countLiveReminders: zero },
    '@/lib/proplus/proplus-purchase-core': core,
    '@/stores/trip-store': { useTripStore: () => null },
  }, source('app/proplus/index.tsx')).default;
  /** 描いた `ThemedText`（プラン画面の注記の欄を数える） */
  const texts = [];
  const button = ({ title }) => h('button', null, title);
  const plans = load('app/proplus/plans.tsx', {
    'expo-router': { router },
    'react-native': { ...rn, Linking: {} },
    '@/components/themed-text': { ThemedText: ({ style, children }) => { texts.push({ style, text: [children].flat().join('') }); return h('text', null, children); } },
    '@/components/ui': { ErrorMessage: ({ message }) => h('error', null, message), GhostButton: button, PrimaryButton: button },
    '@/config/external-links': { EXTERNAL_LINKS: {} },
    '@/config/feature-flags': flags,
    '@/components/domain/DevPlanSection': { DevPlanNotice: () => null },
    '@/components/proplus/plan-compare': compare,
    '@/hooks/use-proplus': hook,
    '@/hooks/use-purchases': {
      usePlanTier: () => 'free',
      useProPlanDetails: () => ({}),
      // 商品は取れている（取れない時の「準備中」は購入の状態で、機能の行ではない）
      useProPlusOffering: () => ({ isConfigured: true, isInitialized: true, state: 'loaded', monthly: { product: { priceString: 'm' } }, annual: { product: { priceString: 'y' } } }),
      usePurchases: () => ({ isPurchasing: false, isRestoring: false, refreshCustomerInfo: rights?.refresh }),
    },
    '@/i18n': i18n,
    '@/lib/plan-change-core': { classifyPlanChange: () => ({ kind: 'new', timing: 'immediate' }) },
    '@/lib/plan-tier': { getPlanTier: () => 'free' },
    '@/lib/proplus/proplus-purchase-core': core,
    '@/theme/tokens': { color: {}, radius: {}, shadow: {} },
    '@/utils/history-date-core': {},
  }, source('app/proplus/plans.tsx')).default;
  return { hook, compare, home, plans, presses, pushed, texts, t, lang };
}

/** プラン画面の注記の欄（12pt・行の高さ 18 の文）。出さない時は欄そのものが無い */
const noteTexts = (w) => w.texts.filter((x) => x.style?.fontSize === 12 && x.style?.lineHeight === 18).map((x) => x.text);

/** 描いた文と、押せる物を順に押した行き先 */
async function draw(w, element) {
  w.presses.length = 0;
  w.pushed.length = 0;
  const r = await render(element);
  const presses = w.presses.map((p) => {
    const at = w.pushed.length;
    p.run();
    return [p.label, w.pushed[at]];
  });
  const text = r.text();
  await r.unmount();
  return { text, presses };
}

const Table = ({ w }) => h(w.compare.PlanComparisonTable, { rows: w.hook.useProPlusFeatures().comparison });
const screens = async (w) => ({
  home: await draw(w, h(w.home)),
  table: await draw(w, h(Table, { w })),
  callout: await draw(w, h(w.compare.ProPlusPlanCallout)),
  plans: (w.texts.length = 0, await draw(w, h(w.plans))),
});

/** 設定タブの見える物と、AI翻訳の行 */
async function settings(w, old = false, { proPlusOnly = false } = {}) {
  const { env, extra } = await makeSettingsEnv({ proPlusAccess: 'shown' });
  extra['@/i18n'] = { ...env.modules['@/i18n'], useT: () => w.t };
  extra['@/hooks/use-proplus'] = { ...extra['@/hooks/use-proplus'], useProPlusFeatures: () => w.hook.useProPlusFeatures() };
  extra['@/components/proplus/plan-compare'] = w.compare;
  const text = (old ? before('app/(tabs)/settings.tsx') : (await import('node:fs')).readFileSync(new URL('../app/settings.tsx', import.meta.url), 'utf8')).replace(/\r\n/g, '\n');
  const s = await loadSettingsTab(text, env, extra);
  try {
    s.render();
    await s.settle();
    if (!proPlusOnly) return s.snapshot();
    const section = proPlusSectionOf(s.tree);
    ok(section, 'Pro+ の節が在る');
    return flatten(section);
  } finally {
    s.unmount();
  }
}
function proPlusSectionOf(node) {
  if (node === null || typeof node !== 'object') return null;
  if (!Array.isArray(node) && node.type?.displayName === 'SettingSection' && node.props.title === 'Pro+') return node;
  for (const child of Array.isArray(node) ? node : node.children) {
    const found = proPlusSectionOf(child);
    if (found) return found;
  }
  return null;
}
const aiRow = (view) => view.filter((x) => x.t === 'SettingRow' && x.label === t('proplus.compare.aiTranslate'));
/** 設定タブの本文（行の名前・値と、地の文） */
const bodyOf = (view) => view.flatMap((x) => [x.label, x.value, x.t === 'text' ? x.v : null]).filter(Boolean).join('|');

test('公開用の Build・中継なし：13 言語のどれでも、ホーム・比較表・案内・設定・プラン画面に「準備中」も「AI」も無い。押した先は行のとおり', async () => {
  deepEqual(Object.keys(AI_WORD).sort(), Object.keys(DICTIONARIES).sort());
  for (const lang of Object.keys(DICTIONARIES)) {
    const w = world('public', 'none', false, lang);
    const drawn = await screens(w);
    for (const [name, { text }] of Object.entries(drawn)) ok(!hasWords(lang, text), `${lang} ${name}: ${text}`);
    // 出さない注記の欄は、空の欄も残さない
    deepEqual(noteTexts(w), [], lang);
    ok(w.texts.every((x) => x.text !== ''), `${lang}: 空の文の欄がある`);
    ok(drawn.plans.text.includes(w.t('proplusPlans.hero.bodyNoAi')), lang);
    ok(drawn.home.text.includes(w.t('proplusHome.introAllAvailable')), lang);
    ok(drawn.callout.text.includes(w.t('proplusCallout.bodyAllAvailable')), lang);
    ok(drawn.table.text.includes(w.t('proplus.feature.schedule.title')), `${lang}: 比較表は描けている`);
    ok(!drawn.home.presses.some(([, to]) => to === '/proplus/ai-translate'), 'AI翻訳の画面への入口が無い');
    deepEqual(drawn.home.presses.slice(0, 2), [
      [w.t('proplus.ui.listJoin', { a: w.t('proplus.feature.map.title'), b: w.t('plan.value.available') }), '/proplus/map'],
      [w.t('proplus.ui.listJoin', { a: w.t('proplus.feature.schedule.title'), b: w.t('plan.value.available') }), '/proplus/schedule'],
    ], lang);
    const view = await settings(w);
    equal(view.filter((x) => x.t === 'SettingRow' && x.label === w.t('proplus.compare.aiTranslate')).length, 0, lang);
    ok(!hasWords(lang, bodyOf(view)), `${lang} 設定: ${bodyOf(view)}`);
    ok(view.some((x) => x.t === 'SettingRow' && x.label === w.t('proplus.feature.map.title')), `${lang}: 設定の Pro+ の節は描けている`);
  }
});

test('公開用の Build・中継あり：テキスト翻訳が出る。音声が準備中なら音声の行は無い。説明は今の AI の文と、利用枠だけの注記', async () => {
  for (const gateway of ['text', 'voice']) {
    for (const lang of Object.keys(DICTIONARIES)) {
      const w = world('public', gateway, false, lang);
      const drawn = await screens(w);
      const preparing = w.t('proplusPlans.badge.preparing').toLowerCase();
      for (const { text } of Object.values(drawn)) ok(!text.toLowerCase().includes(preparing), `${lang} ${gateway}: ${text}`);
      deepEqual(noteTexts(w), [w.t('proplusPlans.features.quotaNote'), w.t('proplusPlans.features.regionNote')], `${lang} ${gateway}`);
      // テキストだけの組は、AI を「AIテキスト翻訳」と呼ぶ（「AI翻訳」だと音声も使えると読める）
      const hero = w.t(gateway === 'voice' ? 'proplusPlans.hero.body' : 'proplusPlans.hero.bodyTextOnly');
      ok(drawn.plans.text.includes(hero), `${lang} ${gateway}: ${drawn.plans.text}`);
      // テキストだけの前置きは、機能の名前（AIテキスト翻訳）で言う
      if (gateway === 'text') ok(hero.toLowerCase().includes(w.t('proplus.feature.aiText.title').toLowerCase()), `${lang}: ${hero}`);
      ok(drawn.home.text.includes(w.t('proplusHome.introAllAvailable')), lang);
      ok(drawn.callout.text.includes(w.t('proplusCallout.bodyAllAvailable')), lang);
      const voice = w.t('proplus.feature.aiVoice.title');
      equal(drawn.home.text.includes(voice), gateway === 'voice', gateway);
      equal(drawn.home.presses.filter(([, to]) => to === '/proplus/ai-translate').length, gateway === 'voice' ? 2 : 1, gateway);
      const label = gateway === 'voice' ? w.t('proplus.compare.aiTranslate') : w.t('proplus.feature.aiText.title');
      ok(drawn.table.text.endsWith(`${label}|—|—|○`), `${gateway}: ${drawn.table.text}`);
      const view = await settings(w);
      deepEqual(view.filter((x) => x.t === 'SettingRow' && x.label === label).map((x) => x.value), [null], gateway);
      if (gateway === 'text') {
        const whole = w.t('proplus.compare.aiTranslate');
        // 言語によっては「AIテキスト翻訳」の中に「AI翻訳」の綴りが入る（it など）。テキストの名前を除いてから探す
        const said = (text) => text.split(label).join('').includes(whole);
        for (const name of ['home', 'table', 'callout']) ok(!said(drawn[name].text), `${lang} ${name}: ${drawn[name].text}`);
        ok(!said(bodyOf(view)), `${lang} 設定`);
        ok(!drawn.plans.text.includes(w.t('proplusPlans.hero.body')), lang);
      }
    }
  }
});

test('公開用の Build：旅程の読み取り・相談を開けても、中継が無ければ AI の地域の注記を出さない。中継が在れば AI の機能全体の注記', async () => {
  for (const extra of [{}, { SHOW_AI_ASSISTANT: true }, { SHOW_ITINERARY_IMPORT: true }]) {
    for (const lang of Object.keys(DICTIONARIES)) {
      const w = world('public', 'none', false, lang, extra);
      const drawn = await draw(w, h(w.plans));
      deepEqual(noteTexts(w), [], `${lang} ${JSON.stringify(extra)}`);
      ok(!hasWords(lang, drawn.text), `${lang} ${JSON.stringify(extra)}: ${drawn.text}`);
    }
  }
  for (const extra of [{ SHOW_AI_ASSISTANT: true }, { SHOW_ITINERARY_IMPORT: true }]) {
    const w = world('public', 'text', false, 'ja', extra);
    await draw(w, h(w.plans));
    deepEqual(noteTexts(w), [t('proplusPlans.features.quotaNote'), t('proplusPlans.features.regionNoteAll')], JSON.stringify(extra));
  }
});

const cores = {
  '@/lib/ai/ai-conversation-screen-core': await import('../lib/ai/ai-conversation-screen-core.ts'),
  '@/lib/ai/ai-language-core': await import('../lib/ai/ai-language-core.ts'),
  '@/lib/ai/ai-speech-core': await import('../lib/ai/ai-speech-core.ts'),
  '@/lib/ai/ai-translation-core': await import('../lib/ai/ai-translation-core.ts'),
  '@/lib/proplus/proplus-access-core': await import('../lib/proplus/proplus-access-core.ts'),
};
const { CONVERSATION_IDLE } = await import('../lib/ai/ai-conversation-core.ts');

/** AI翻訳の画面を描く（会話の節と文の判定は本物・端末と中継は偽物）。中継なしは 'unconfigured' */
async function aiScreen(build, gateway) {
  const w = world(build, gateway);
  const ready = GATEWAYS[gateway].voice;
  const part = (name) => ({ [name]: ({ title, label, message, children }) => h(name.toLowerCase(), null, title ?? label ?? message ?? children ?? null) });
  const ui = { ...part('AccessNotice'), ...part('Chip'), ...part('Notice'), pp: {} };
  const rn = { Alert: { alert: () => {} }, Keyboard: { dismiss: () => {} }, ScrollView: host('scroll'), View: host('view'), Pressable: host('pressable'), Text: host('text'), StyleSheet: { create: (s) => s } };
  const common = {
    'react-native': rn,
    '@/components/proplus/proplus-ui': ui,
    '@/components/themed-text': { ThemedText: host('text') },
    '@/components/ui/GhostButton': part('GhostButton'),
    '@/components/ui/PrimaryButton': part('PrimaryButton'),
    '@/components/navigation/open-tab': { openTab() {} },
    '@/components/ui/SecondaryButton': part('SecondaryButton'),
    '@/components/ui/SectionCard': { SectionCard: host('card') },
    '@/hooks/use-announce': { Announce: () => null },
  };
  const panel = load('components/proplus/conversation-panel.tsx', { ...common, '@/theme/tokens': { button: new Proxy({}, { get: () => ({}) }), spacing: {}, typography: {}, color: {}, radius: {} } });
  const relay = {
    kind: gateway === 'none' ? 'unconfigured' : 'relay',
    getQuota: async () => ({ ok: true, quota: { textRemaining: 9, voiceRemainingMs: 600_000 }, services: { text: true, voice: true } }),
  };
  const Screen = load('app/proplus/ai-translate.tsx', {
    ...common,
    ...cores,
    'expo-router': { router: {}, useFocusEffect: (run) => React.useEffect(run, [run]), Redirect: ({ href }) => h('redirect', null, `戻る:${href}`) },
    '@/components/proplus/conversation-panel': panel,
    '@/components/ui/FormInput': part('FormInput'),
    '@/components/ui/KeyboardDoneBar': { KeyboardDoneBar: () => null },
    '@/config/external-links': { EXTERNAL_LINKS: {} },
    '@/config/speech-locales': {},
    '@/config/translation-language-names': { getLanguageDisplayName: (l) => l },
    '@/hooks/use-conversation-session': { useConversationSession: () => ({ state: CONVERSATION_IDLE, availability: null, devSample: false, ready, returned: 0, end: () => {}, revoke: () => {} }) },
    '@/hooks/use-proplus': { ...w.hook, useProPlusAccess: () => 'full' },
    '@/i18n': { useT: () => w.t, useAppLanguage: () => 'ja' },
    '@/lib/ai/ai-consent': { hasAiConsent: async () => true, saveAiConsent: async () => true },
    '@/lib/ai/ai-gateway-client': { getAiGateway: () => relay },
    '@/lib/proplus/device-services': {},
    '@/lib/proplus/proplus-store-core': {},
    '@/lib/speech-synthesis-service': { stopSpeaking: async () => {} },
    '@/lib/tts-voice-preferences': {},
  }).default;
  const r = await render(h(Screen));
  for (let i = 0; i < 3; i += 1) await r.act(() => new Promise((done) => setTimeout(done, 0)));
  const text = r.text();
  await r.unmount();
  return text;
}

test('AI翻訳の画面：公開用で音声が準備中なら、音声の節も音声の残りも出さない。音声まで使える時と開発用は出す', async () => {
  const heading = t('aiTranslate.voice.heading');
  const start = t('aiTranslate.voice.start');
  const notReady = t('aiTranslate.voice.notReady');
  const textLeft = t('aiTranslation.quota.text', { count: 9 });
  const voiceLeft = t('aiTranslation.quota.voice', { duration: cores['@/lib/ai/ai-translation-core'].formatDurationMs(600_000, t) });
  const has = (text, words) => words.map((x) => text.includes(x));

  const none = await aiScreen('public', 'none');
  // 期待の変更：設定の行が出ない組（公開用・中継なし）は、直の URL で開いても画面を出さず Pro+ のホームへ戻す
  equal(none, '戻る:/proplus');
  // 開発用と検証用の Build は行が出るので、中継が無くても今までどおり開く
  for (const build of ['dev', 'qa']) ok((await aiScreen(build, 'none')).includes(t('aiTranslation.error.unconfigured')), build);
  // 画面が開くのは、設定の行が出る組だけ
  for (const build of Object.keys(BUILDS)) {
    for (const gateway of Object.keys(GATEWAYS)) {
      const row = world(build, gateway);
      let shown = false;
      const Probe = () => { shown = row.hook.useProPlusFeatures().features.some((f) => f.key === 'aiText'); return null; };
      await (await render(h(Probe))).unmount();
      equal((await aiScreen(build, gateway)) !== '戻る:/proplus', shown, `${build}/${gateway}`);
    }
  }

  const textOnly = await aiScreen('public', 'text');
  deepEqual(has(textOnly, [t('aiTranslate.text.heading'), textLeft]), [true, true], textOnly);
  deepEqual(has(textOnly, [heading, start, notReady, voiceLeft]), [false, false, false, false], textOnly);
  ok(!textOnly.includes(PREPARING), textOnly);

  const voice = await aiScreen('public', 'voice');
  deepEqual(has(voice, [heading, start, notReady, textLeft, voiceLeft]), [true, true, false, true, true], voice);

  for (const build of ['dev', 'qa']) {
    const kept = await aiScreen(build, 'text');
    deepEqual(has(kept, [heading, start, notReady, textLeft, voiceLeft]), [true, true, true, true, true], `${build}: ${kept}`);
  }
});

test('AI翻訳の画面の題：音声翻訳を出さない版では「AIテキスト翻訳」（設定の行と同じ名前）。開発用・検証用・公開用', async () => {
  const title = async (build, gateway) => {
    const w = world(build, gateway);
    const titles = {};
    const Stack = ({ children }) => h('stack', null, children);
    Stack.Screen = function Screen({ name, options }) { titles[name] = options.title; return null; };
    const Layout = load('app/proplus/_layout.tsx', {
      'expo-router': { Redirect: () => null, Stack },
      '@/components/proplus/proplus-back-button': { ProPlusBackButton: () => null },
      '@/components/proplus/proplus-trip-gate': { ProPlusTripGate: ({ children }) => h('gate', null, children) },
      '@/hooks/use-proplus': { ...w.hook, useProPlusAccess: () => 'full' },
      '@/i18n': { useT: () => w.t },
      '@/lib/proplus/proplus-nav-core': { isFirstInStack: () => false },
    }).default;
    const r = await render(h(Layout));
    await r.unmount();
    return titles['ai-translate'];
  };
  const voice = t('proplus.compare.aiTranslate');
  const text = t('proplus.feature.aiText.title');
  const expected = { dev: [voice, voice, voice], qa: [voice, voice, voice], public: [text, text, voice] };
  for (const [build, titles] of Object.entries(expected)) {
    deepEqual([await title(build, 'none'), await title(build, 'text'), await title(build, 'voice')], titles, build);
  }
});

/** 使えない行が 1 つも無い時に替わる文（直す前の文 → 今の文） */
const SHORTENED = [
  ['proplusHome.intro', 'proplusHome.introAllAvailable'],
  ['proplusCallout.body', 'proplusCallout.bodyAllAvailable'],
  ['proplusPlans.features.note', 'proplusPlans.features.quotaNote'],
];

/** 足した機能の行（質問票 78-3）。在る事を確かめてから外して、直す前と比べる */
function withoutAddedTools(drawn) {
  const rows = ['notes', 'packing', 'shopping', 'reminders', 'attachments', 'search'];
  const names = ['proplus.notes.title', 'proplus.lists.packing.title', 'proplus.lists.shopping.title', 'proplus.reminders.title', 'proplus.attachments.title', 'proplus.search.title'].map((k) => t(k));
  const cut = (screen, part) => {
    equal(screen.text.split(part).length, 2, `足した行は 1 か所：${part} ／ ${screen.text}`);
    screen.text = screen.text.replace(part, '');
  };
  rows.forEach((key, i) => {
    const sub = t(`proplus.feature.${key}.sub`);
    cut(drawn.home, `|${names[i]}|${sub}|${t('plan.value.available')}|›`);
    cut(drawn.plans, `|${names[i]}|${sub}|${t('plan.value.available')}`);
    cut(drawn.table, `|${names[i]}|—|—|○`);
    cut(drawn.callout, `|${names[i]}|—|—|○`);
    cut(drawn.plans, `|${names[i]}|—|—|○`);
  });
  const added = names.map((name) => t('proplus.ui.listJoin', { a: name, b: t('plan.value.available') }));
  equal(drawn.home.presses.filter(([label]) => added.includes(label)).length, rows.length);
  drawn.home.presses = drawn.home.presses.filter(([label]) => !added.includes(label));
  return drawn;
}

test(`開発用と検証用の Build：直す前（${BEFORE}）と同じ。違うのは、使えない行が 1 つも無い時（音声まで使える）の説明の文だけ`, async () => {
  for (const build of ['dev', 'qa']) {
    for (const gateway of Object.keys(GATEWAYS)) {
      const oldWorld = world(build, gateway, true);
      const newWorld = world(build, gateway);
      const expected = await screens(oldWorld);
      if (gateway === 'voice') {
        for (const screen of Object.values(expected)) {
          for (const [from, to] of SHORTENED) screen.text = screen.text.replace(t(from), t(to));
        }
      }
      // T48：開発用・検証用の Build は旅程の読み取りと相談も出すので、プラン画面の地域の注記だけは AI の機能全体の言い方に変わる
      for (const screen of Object.values(expected)) screen.text = screen.text.replace(t('proplusPlans.features.regionNote'), t('proplusPlans.features.regionNoteAll'));
      // H-X87：使用中の旅行が無い時、ホームの件数の行は地図の場所のほかは件数を出さない。替わる並びだけを完全一致で当ててから比べる
      const rows = ['proplus.feature.schedule.title', 'proplus.notes.title', 'proplus.lists.packing.title', 'proplus.lists.shopping.title', 'proplus.reminders.title', 'proplus.attachments.title'];
      const counts = ['proplus.home.eventCount', 'proplus.notes.home.count', 'proplus.lists.home.count', 'proplus.lists.home.count', 'proplus.reminders.home.count', 'proplus.attachments.home.count'];
      const counted = `|${rows.map((label, i) => `${t(label)}|${t(counts[i], { count: 0 })}`).join('|')}|`;
      equal(expected.home.text.split(counted).length, 2, '直す前の版の件数の並び');
      expected.home.text = expected.home.text.replace(counted, `|${rows.map((label) => t(label)).join('|')}|`);
      deepEqual(withoutAddedTools(await screens(newWorld)), expected, `${build}/${gateway}`);
      // UX-02 U7a で設定から旅行の行が移ったので、比べるのは Pro+ の節の行だけ
      const proPlus = await settings(newWorld, false, { proPlusOnly: true });
      ok(proPlus.filter((x) => x.t === 'SettingRow').length >= 4, `${build}/${gateway}: 空どうしを比べていない`);
      deepEqual(proPlus, await settings(oldWorld, true, { proPlusOnly: true }), `${build}/${gateway} 設定`);
    }
  }
});

test('感度：直す前の版は、公開用・中継なしで「準備中」と「AI」の語が出ていた（13 言語）', async () => {
  for (const lang of Object.keys(DICTIONARIES)) {
    const old = await screens(world('public', 'none', true, lang));
    for (const name of ['home', 'table', 'callout', 'plans']) ok(hasWords(lang, old[name].text), `${lang} ${name}`);
  }
  equal(aiRow(await settings(world('public', 'none', true), true)).length, 1);
});

test('ホームとプラン画面：確認中と取得の失敗を描く。プランの名前を出さず、再試行は押している間は重ねない', async () => {
  const store = create(() => ({ isConfigured: true, isInitialized: false, isLoading: true, customerInfo: null }));
  let calls = 0;
  let finish = null;
  const refresh = () => { calls += 1; return new Promise((resolve) => { finish = resolve; }); };
  const w = world('public', 'none', false, 'ja', {}, { store, refresh });
  const home = await render(h(w.home));
  const planRow = () => { const p = w.presses.filter((x) => x.label === t('nav.proplus.plans')).at(-1); return p.run; };
  ok(home.text().includes(`${t('nav.proplus.plans')}|${t('currentPlan.checking')}`), home.text());
  equal(planRow(), undefined, '確認中は押せない');
  await home.act(() => store.setState({ isInitialized: true, isLoading: false }));
  ok(home.text().includes(`${t('nav.proplus.plans')}|${t('currentPlan.failed.title')}`), home.text());
  equal(typeof planRow(), 'function', '失敗の時はプラン画面（再試行が在る）へ行ける');
  await home.unmount();

  const plans = await render(h(w.plans));
  const retry = () => w.presses.filter((x) => x.child === t('currentPlan.retry')).at(-1)?.run;
  ok(plans.text().includes(t('currentPlan.failed.title')), plans.text());
  await plans.act(() => { retry()(); retry()(); });
  equal(calls, 1, '取得を重ねない');
  ok(plans.text().includes(t('currentPlan.checking')) && !plans.text().includes(t('currentPlan.failed.title')), plans.text());
  await plans.act(async () => { finish(); });
  ok(plans.text().includes(t('currentPlan.failed.title')), '取れないままなら失敗に戻る');
  await plans.act(() => store.setState({ customerInfo: {} }));
  ok(!plans.text().includes(t('currentPlan.failed.title')) && !plans.text().includes(t('currentPlan.retry')), plans.text());
  await plans.unmount();
});

test('ホームの結線（質問票 78-2）：契約の無い人・切れた人には「利用可」を出さない。確認中・確かめられない間は今までどおり', async () => {
  const store = (state) => ({ store: create(() => ({ isConfigured: true, customerInfo: null, ...state })), refresh: async () => {} });
  const home = async (access, rights) => {
    const w = world('public', 'none', false, 'ja', {}, rights, access);
    const r = await render(h(w.home));
    const text = r.text();
    await r.unmount();
    return text;
  };
  const available = `|${t('plan.value.available')}|`;
  for (const access of ['upsell', 'read_only']) {
    ok(!(await home(access, null)).includes(available), `${access} 確認済み`);
    ok((await home(access, store({ isInitialized: false, isLoading: true }))).includes(available), `${access} 確認中`);
    ok((await home(access, store({ isInitialized: true, isLoading: false }))).includes(available), `${access} 確かめられない`);
  }
  ok((await home('full', null)).includes(available));
});
