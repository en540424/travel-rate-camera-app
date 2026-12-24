/**
 * T09（H-R2：未完成の入口を公開版に出さない）：Pro+ のホーム・比較表・設定を、本物の hook（`use-proplus.ts`）と部品で描いて確かめる。
 * - 公開用の Build（`__DEV__` でなく `PRO_PLUS_QA` でもない）で中継が無い時：AI の行・入口が無く、「準備中」の行が 1 つも無い。押せる行の行き先は正しい
 * - 中継が入ると自動で出る（音声が準備中なら、テキストだけを出し、比較表の行の名前もテキスト翻訳にする）
 * - 開発用と検証用の Build：`652b7c0`（直す前）の版と、見える文・押せる物・行き先が全部同じ
 * 説明の文の中の「準備中」（`proplusHome.intro`・`proplusCallout.body`）は行ではないので、辞書の文は変えず、数える時に除く。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { register } from 'node:module';
import { test } from 'node:test';

import { h, host, load, render } from '../../tools/test-helpers/mini-render.mjs';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { DICTIONARIES } = await import('../i18n/dict/index.ts');
const { createTranslator } = await import('../i18n/i18n-core.ts');
const { makeSettingsEnv, loadSettingsTab } = await import('../../tools/test-helpers/settings-tab-env-w10c.mjs');
const t = createTranslator(DICTIONARIES, 'ja');

const BEFORE = '652b7c0';
const before = (path) => execFileSync('git', ['show', `${BEFORE}:src/${path}`], { encoding: 'utf8', maxBuffer: 1 << 24 });
const PREPARING = t('proplusPlans.badge.preparing');
const NOTES = [t('proplusHome.intro'), t('proplusCallout.body')];

const BUILDS = { public: { dev: false, qa: false }, dev: { dev: true, qa: false }, qa: { dev: false, qa: true } };
const GATEWAYS = { none: { url: null, voice: false }, text: { url: 'https://relay.example', voice: false }, voice: { url: 'https://relay.example', voice: true } };

/** 1 つの Build・中継の組で、Pro+ の hook・部品・ホームを読み込む。`old` は直す前の版 */
function world(build, gateway, old = false) {
  const { dev, qa } = BUILDS[build];
  const source = (path) => (old ? before(path) : undefined);
  const pushed = [];
  const presses = [];
  const router = { push: (to) => pushed.push(typeof to === 'string' ? to : `${to.pathname}?${Object.values(to.params).join(',')}`) };
  const rn = {
    Alert: { alert: () => {} }, View: host('view'), ScrollView: host('scroll'), StyleSheet: { create: (s) => s, hairlineWidth: 1 },
    Pressable: ({ onPress, accessibilityLabel, children }) => {
      presses.push({ label: accessibilityLabel, run: onPress });
      return h('pressable', null, typeof children === 'function' ? children({ pressed: false }) : children);
    },
  };
  const flags = { DEV_PRO_PLUS_PREVIEW: dev, PRO_PLUS_QA: qa, SHOW_PRO_PLUS: build === 'public' };
  const i18n = { useT: () => t };
  const core = load('lib/proplus/proplus-purchase-core.ts', {}, source('lib/proplus/proplus-purchase-core.ts'));
  const hook = load('hooks/use-proplus.ts', {
    'react-native': rn,
    '@/config/ai-gateway': { AI_CONVERSATION_READY: GATEWAYS[gateway].voice },
    '@/config/ai-gateway-resolved': { RESOLVED_AI_GATEWAY_URL: GATEWAYS[gateway].url },
    '@/config/feature-flags': flags,
    '@/config/limits': { FREE_LIMITS: { saves: 10, trips: 1 } },
    '@/i18n': i18n,
    '@/hooks/use-purchases': { useHasTier: () => true },
    '@/lib/dev-plan-override': { useDevPlanOverride: () => null },
    '@/lib/proplus/proplus-access-core': { resolveProPlusFlags: () => ({ flagEnabled: true, simulateEntitlement: false }) },
    '@/lib/proplus/proplus-boot-core': { shouldLoadOnScreenOpen: () => false },
    '@/lib/proplus/proplus-permissions-core': { resolveProPlusAccess: () => 'full' },
    '@/lib/proplus/proplus-purchase-core': core,
    '@/lib/proplus/proplus-store-core': { hasAnyProPlusData: () => false },
    '@/stores/proplus-store': { useProPlusStore: (pick) => (pick ? pick({ data: {}, loadStatus: 'ok' }) : { data: { places: [], events: [] }, loadStatus: 'ok' }) },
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
    '@/config/assist-gate': { canConsult: () => false },
    '@/config/feature-flags': flags,
    '@/hooks/use-proplus': hook,
    '@/hooks/use-purchases': { usePlanTier: () => 'pro_plus' },
    '@/i18n': i18n,
    '@/lib/proplus/attachments-screen-core': { countLiveAttachments: zero },
    '@/lib/proplus/lists-screen-core': { countLiveListItems: zero },
    '@/lib/proplus/no-trip-guide-core': { showHomeNoTripGuide: () => false },
    '@/lib/proplus/notes-screen-core': { countLiveNotes: zero },
    '@/lib/proplus/reminders-screen-core': { countLiveReminders: zero },
    '@/lib/proplus/proplus-purchase-core': core,
    '@/stores/trip-store': { useTripStore: () => null },
  }, source('app/proplus/index.tsx')).default;
  return { hook, compare, home, presses, pushed };
}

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
});

/** 設定タブの見える物と、AI翻訳の行 */
async function settings(w, old = false) {
  const { env, extra } = await makeSettingsEnv({ proPlusAccess: 'shown' });
  extra['@/hooks/use-proplus'] = { ...extra['@/hooks/use-proplus'], useProPlusFeatures: () => w.hook.useProPlusFeatures() };
  extra['@/components/proplus/plan-compare'] = w.compare;
  const text = (old ? before('app/(tabs)/settings.tsx') : (await import('node:fs')).readFileSync(new URL('../app/(tabs)/settings.tsx', import.meta.url), 'utf8')).replace(/\r\n/g, '\n');
  const s = await loadSettingsTab(text, env, extra);
  try {
    s.render();
    await s.settle();
    return s.snapshot();
  } finally {
    s.unmount();
  }
}
const aiRow = (view) => view.filter((x) => x.t === 'SettingRow' && x.label === t('proplus.compare.aiTranslate'));
const without = (text) => NOTES.reduce((all, note) => all.split(note).join(''), text);

test('公開用の Build・中継なし：Pro+ のホーム・比較表・案内・設定に、AI の行も「準備中」も無い。押した先は行のとおり', async () => {
  const w = world('public', 'none');
  const drawn = await screens(w);
  for (const [name, { text }] of Object.entries(drawn)) {
    ok(!without(text).includes(PREPARING), `${name}: ${text}`);
    ok(!text.includes('AI'), `${name}: ${text}`);
  }
  ok(drawn.table.text.includes(t('proplus.feature.schedule.title')), '比較表は描けている');
  ok(!drawn.home.presses.some(([, to]) => to === '/proplus/ai-translate'), 'AI翻訳の画面への入口が無い');
  deepEqual(drawn.home.presses.slice(0, 2), [
    [t('proplus.ui.listJoin', { a: t('proplus.feature.map.title'), b: t('plan.value.available') }), '/proplus/map'],
    [t('proplus.ui.listJoin', { a: t('proplus.feature.schedule.title'), b: t('plan.value.available') }), '/proplus/schedule'],
  ]);
  const view = await settings(w);
  equal(aiRow(view).length, 0);
  ok(!JSON.stringify(view).includes(PREPARING));
  ok(view.some((x) => x.t === 'SettingRow' && x.label === t('proplus.feature.map.title')), '設定の Pro+ の節は描けている');
});

test('公開用の Build・中継あり：テキスト翻訳が出る。音声が準備中なら音声の行は無く、比較表の行はテキスト翻訳の名前', async () => {
  for (const gateway of ['text', 'voice']) {
    const w = world('public', gateway);
    const drawn = await screens(w);
    for (const { text } of Object.values(drawn)) ok(!without(text).includes(PREPARING), `${gateway}: ${text}`);
    const voice = t('proplus.feature.aiVoice.title');
    equal(drawn.home.text.includes(voice), gateway === 'voice', gateway);
    equal(drawn.home.presses.filter(([, to]) => to === '/proplus/ai-translate').length, gateway === 'voice' ? 2 : 1, gateway);
    const label = gateway === 'voice' ? t('proplus.compare.aiTranslate') : t('proplus.feature.aiText.title');
    ok(drawn.table.text.endsWith(`${label}|—|—|○`), `${gateway}: ${drawn.table.text}`);
    const view = await settings(w);
    deepEqual(aiRow(view).map((x) => x.value), [null], gateway);
  }
});

test(`開発用と検証用の Build：見える文・押せる物・行き先が直す前（${BEFORE}）と全部同じ`, async () => {
  for (const build of ['dev', 'qa']) {
    for (const gateway of Object.keys(GATEWAYS)) {
      const oldWorld = world(build, gateway, true);
      const newWorld = world(build, gateway);
      deepEqual(await screens(newWorld), await screens(oldWorld), `${build}/${gateway}`);
      deepEqual(await settings(newWorld), await settings(oldWorld, true), `${build}/${gateway} 設定`);
    }
  }
});

test('感度：公開用の Build は直す前の版と違う（直す前は「準備中」の行が出ていた）', async () => {
  const old = await screens(world('public', 'none', true));
  ok(without(old.home.text).includes(PREPARING));
  ok(old.table.text.includes(PREPARING));
  equal(aiRow(await settings(world('public', 'none', true), true)).length, 1);
});
