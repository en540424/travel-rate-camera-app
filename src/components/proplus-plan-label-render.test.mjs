/**
 * Pro+ の契約者に「Pro」と出ていた 3 か所（現在のプラン・Pro の画面・復元の知らせ）を、本物の部品で描いて確かめる。
 * - 無料と Pro（月額・年額・不明）は、直す前（`c0f3229`）の版と、文・様式・押せる物・読み上げ・行き先が全部同じ
 * - Pro+（月額・年額・不明）は Pro+ の題・札・文・読み上げ。比較の画面（`/pro-features`）も Pro+ との違いを出さない
 * - 開発の Build のプランの切り替えは反映しない（本物の契約で出す）
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { register } from 'node:module';
import { test } from 'node:test';

import { h, host, load, render } from '../../tools/test-helpers/mini-render.mjs';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { DICTIONARIES } = await import('../i18n/dict/index.ts');
const { createTranslator } = await import('../i18n/i18n-core.ts');

const BEFORE = 'c0f3229';
const before = (path) => execFileSync('git', ['show', `${BEFORE}:src/${path}`], { encoding: 'utf8', maxBuffer: 1 << 24 });
const LANGS = Object.keys(DICTIONARIES);
const PERIODS = ['monthly', 'annual', null];

const tierCore = load('lib/plan-tier-core.ts');
const planTierModule = load('lib/plan-tier.ts', {
  '@/config/revenuecat': { REVENUECAT_ENTITLEMENT_ID: 'pro', REVENUECAT_PRO_PLUS_ENTITLEMENT_ID: 'pro_plus' },
  '@/lib/plan-tier-core': tierCore,
});
const historyDate = load('utils/history-date-core.ts');
const purchaseCore = load('lib/proplus/proplus-purchase-core.ts');
const revenuecat = load('config/revenuecat.ts');
const changeCore = load('lib/plan-change-core.ts');

/** 契約の組。`override` は開発の Build のプランの切り替え */
const account = (tier, period = null, extra = {}) => ({ tier, period, override: null, closed: false, loading: false, initialized: true, error: null, ...extra });
const FREE_AND_PRO = [account('free'), ...PERIODS.map((p) => account('pro', p))];
const PRO_PLUS = PERIODS.map((p) => account('pro_plus', p));
const STATES = [{}, { loading: true }, { initialized: false }, { error: 'x' }];

function world(a, lang, old) {
  const t = createTranslator(DICTIONARIES, lang);
  const presses = [];
  const pushed = [];
  const alerts = [];
  const styles = [];
  const press = (label, onPress, more = {}) => presses.push({ label, onPress, ...more });
  const button = ({ title, onPress }) => {
    press(title, onPress);
    return h('button', null, title);
  };
  const rn = {
    Alert: { alert: (title, body, buttons) => alerts.push({ title, body, buttons }) },
    Linking: {},
    View: host('view'),
    ScrollView: host('scroll'),
    StyleSheet: { create: (s) => s, hairlineWidth: 1 },
    Pressable: ({ onPress, accessibilityLabel, accessibilityRole, accessible, disabled, children }) => {
      press(accessibilityLabel, onPress, { accessibilityRole, accessible, disabled });
      return h('pressable', null, typeof children === 'function' ? children({ pressed: false }) : children);
    },
  };
  const router = { canGoBack: () => true, push: (to) => pushed.push(to), back: () => pushed.push('back') };
  const customerInfo = { entitlements: { active: a.tier === 'free' ? {} : a.tier === 'pro' ? { pro: {} } : { pro: {}, pro_plus: {} } } };
  const hooks = {
    usePurchases: () => ({
      isPro: a.tier !== 'free', planTier: a.tier, isInitialized: a.initialized, isLoading: a.loading, error: a.error,
      isRestoring: false, monthlyPackage: null, annualPackage: null, refreshCustomerInfo: () => {},
      restore: async () => ({ status: 'success', customerInfo, hasEntitlement: a.tier !== 'free' }),
    }),
    useProPlanDetails: () => ({
      planPeriod: a.tier === 'pro' ? a.period : null,
      productTier: a.tier === 'free' || a.period == null ? null : a.tier,
      productPeriod: a.tier === 'free' ? null : a.period,
      expirationDate: a.tier === 'free' ? null : '2027-01-15T00:00:00Z',
      willRenew: a.tier === 'free' ? null : true,
      managementURL: null,
    }),
    usePlanTier: () => a.tier,
    // 切り替えを反映するフック。使っていれば下の試験が落ちる
    useHasTier: (required) => tierCore.isTierAtLeast(a.override ?? a.tier, required),
  };
  const titles = [];
  const Stack = { Screen: ({ options }) => (titles.push(options.title), null) };
  const stubs = {
    'expo-router': { router, Redirect: () => null, Stack },
    'react-native': rn,
    '@/components/themed-text': {
      ThemedText: ({ style, children }) => {
        styles.push(style);
        return h('text', null, children);
      },
    }, '@/components/ui/LineIcon': { LineIcon: () => null },
    '@/components/ui': { LineIcon: () => null, GhostButton: button, PrimaryButton: button },
    '@/components/domain/DevPlanSection': { DevPlanNotice: () => null }, '@/components/domain/ColorIcon': { ColorIcon: () => null }, '@/components/domain/feature-icons': {},
    '@/components/proplus/plan-compare': { ProPlusPlanCallout: () => h('text', null, 'CALLOUT'), compareRowLabel: (_, label) => label },
    '@/config/external-links': { EXTERNAL_LINKS: {} },
    // closed＝公開の設定で Pro+ の画面が閉じている版
    '@/config/feature-flags': { SHOW_PRO: true, SHOW_PRO_PLUS: !a.closed, DEV_PRO_PLUS_PREVIEW: false, PRO_PLUS_QA: false, ...(a.flag ? { [a.flag]: true } : {}) },
    '@/lib/proplus/proplus-purchase-core': purchaseCore,
    '@/config/limits': { FREE_LIMITS: { saves: 10, trips: 1 } },
    '@/hooks/use-purchases': hooks,
    '@/i18n': { useT: () => t },
    '@/lib/plan-tier': planTierModule,
    '@/theme/tokens': { color: new Proxy({}, { get: (_, k) => k }), radius: {}, settingIconColor: {}, shadow: {} },
    '@/utils/history-date-core': historyDate,
  };
  // `/pro` は公開の門が閉の版の画面を見る（UX-02 U10。門が開の時はプランの画面＝`plans-screen-render`）。閉の時、直前までの版の案内は何も描かない
  const proStubs = {
    // 「戻る」は戻り先が在る形（`canGoBack` が真）なので呼ばれない
    '@/components/navigation/open-tab': { openTab: () => {} },
    '@/components/proplus/plan-compare': { ProPlusPlanCallout: () => null },
    '@/components/proplus/proplus-back-button': { ProPlusBackButton: () => null },
    '@/hooks/use-proplus': { useProPlusEntryVisible: () => false },
    './proplus/plans': { default: () => null },
  };
  const part = (path) => load(path, path === 'app/pro.tsx' ? { ...stubs, ...proStubs } : stubs, old ? before(path) : undefined);
  return { t, presses, pushed, alerts, styles, titles, part };
}

/** 描いた文・様式・押せる物（読み上げ・行き先） */
async function draw(a, lang, path, pick, old = false) {
  const w = world(a, lang, old);
  const r = await render(h(pick(w.part(path))));
  const text = r.text();
  const presses = w.presses.map(({ onPress, ...rest }) => {
    const at = w.pushed.length;
    if (rest.accessibilityRole !== 'link') onPress?.();
    return { ...rest, to: w.pushed.slice(at) };
  });
  await r.unmount();
  return { text, styles: w.styles, presses };
}
const card = (a, lang = 'ja', old = false) => draw(a, lang, 'components/domain/CurrentPlanCard.tsx', (m) => m.CurrentPlanCard, old);
/** `/pro`。管理のボタンは押さない（URL を開くだけ） */
const proScreen = async (a, lang = 'ja', old = false) => {
  const w = world(a, lang, old);
  const r = await render(h(w.part('app/pro.tsx').default));
  const text = r.text();
  const manage = w.t('pro.manage.button');
  const presses = w.presses.map(({ label, onPress }) => {
    const at = w.pushed.length;
    if (label !== manage) onPress();
    return [label, w.pushed.slice(at)];
  });
  await r.unmount();
  return { text, styles: w.styles, presses, titles: w.titles };
};
async function restoreAlert(a, lang = 'ja', old = false) {
  const w = world(a, lang, old);
  const r = await render(h(w.part('app/purchase-restore.tsx').default));
  const restore = w.presses.find((p) => p.label === w.t('purchaseRestore.button'));
  await r.act(() => restore.onPress());
  await r.unmount();
  return w.alerts.map(({ title, body, buttons }) => ({ title, body, buttons: buttons?.map((b) => b.text) }));
}

const segments = (text) => text.split('|');
/** 様式は平らにして比べる（金の列は字の箱が 1 段増えるので、字の様式の配列の形が変わる） */
const flat = (style) => Object.assign({}, ...[style].flat(Infinity).filter(Boolean));
const flatStyles = (out) => ({ ...out, styles: out.styles.map(flat) });
/**
 * 直前の版の様式を、今の金の文字の色に置き換える（H-X98）。帯の題の `color.pro` と、比較の画面の Pro の列（緑の字だった）だけ。
 * Pro の列の幅（`flex`）は字を包む箱へ移った
 */
const goldStyles = (out) => ({
  ...out,
  styles: out.styles.map(flat).map((s) => {
    if (s.color === 'pro') return { ...s, color: 'candidateTextOnSoft' };
    if (s.color !== 'primaryDark' || s.flex !== 1) return s;
    const { flex, ...rest } = s;
    return { ...rest, color: 'candidateTextOnSoft' };
  }),
});
/** Pro の時の題・文（Pro+ の画面に 1 つも出てはいけない） */
const proOnly = (t) => [
  'PRO', t('currentPlan.pro.title'), t('currentPlan.pro.body'), t('currentPlan.pro.bodyMonthly'), t('currentPlan.pro.bodyAnnual'),
  t('pro.active.title'), t('pro.active.body'), t('purchaseRestore.alert.restored.body'),
];
const noProOnly = (t, out, where) => {
  for (const s of proOnly(t)) ok(!segments(out).includes(s), `${where}: ${s}`);
};
const bodyKey = (period) =>
  period === 'monthly' ? 'currentPlan.proPlus.bodyMonthly' : period === 'annual' ? 'currentPlan.proPlus.bodyAnnual' : 'currentPlan.proPlus.body';

test('無料と Pro：現在のプラン・Pro の画面・復元の知らせは、13 言語・全部の状態で直す前と同じ', async () => {
  for (const lang of LANGS) {
    for (const base of FREE_AND_PRO) {
      for (const state of STATES) {
        const a = { ...base, ...state };
        const where = `${lang} ${JSON.stringify(a)}`;
        // カードの頭に金の四角が並ぶので、アプリ名だけ縮められる（H-X98）。ほかは同じ
        const oldCard = await card(a, lang, true);
        oldCard.styles[1] = { flexShrink: 1, ...oldCard.styles[1] };
        deepEqual(await card(a, lang), oldCard, where);
        const { titles, ...now } = await proScreen(a, lang);
        const { titles: oldTitles, ...old } = await proScreen(a, lang, true);
        deepEqual(flatStyles(now), goldStyles(old), where);
        deepEqual([oldTitles, titles], [[], [world(a, lang).t('nav.pro')]], where);
      }
      deepEqual(await restoreAlert(base, lang), await restoreAlert(base, lang, true), `${lang} ${base.tier}`);
    }
  }
});

test('現在のプラン：Pro+ は題・札・中身の文・期間・読み上げが Pro+。行き先は /pro のまま', async () => {
  for (const lang of LANGS) {
    for (const a of PRO_PLUS) {
      const out = await card(a, lang);
      const { t } = world(a, lang);
      const where = `${lang} ${a.period}`;
      const title = t('currentPlan.proPlus.title');
      const body = t(bodyKey(a.period));
      const action = t('currentPlan.pro.action');
      deepEqual(segments(out.text).slice(0, 6), [t('currentPlan.groupLabel'), t('app.name'), 'PRO+', title, body, action], where);
      noProOnly(t, out.text, where);
      // 題・札・本文を合わせて Pro+ と分かる（本文だけでは繰り返さない）
      ok([title, 'PRO+', body].join(' ').includes('Pro+') && title.includes('Pro+'), `${where}: ${title}`);
      const label = t('currentPlan.proPlus.a11y.withAction', { title, body, action });
      deepEqual(out.presses, [{ label, accessibilityRole: 'button', accessible: true, disabled: false, to: ['/pro'] }], where);
      ok(label.startsWith(`${t('app.name')} Pro+`), `${where}: ${label}`);
      // 様式は Pro の時と同じ（見た目は変えない）
      deepEqual(out.styles, (await card({ ...a, tier: 'pro' }, lang)).styles, where);
    }
  }
});

test('現在のプラン：Pro+ の確認中は札も読み上げも Pro+ で、押せない', async () => {
  for (const lang of LANGS) {
    for (const state of [{ loading: true }, { initialized: false }]) {
      const a = { ...PRO_PLUS[0], ...state };
      const { t } = world(a, lang);
      const out = await card(a, lang);
      ok(segments(out.text).includes('PRO+'), lang);
      noProOnly(t, out.text, lang);
      const label = t('currentPlan.proPlus.a11y.titleOnly', { title: t('currentPlan.checking') });
      deepEqual(out.presses, [{ label, accessibilityRole: 'button', accessible: true, disabled: true, to: [] }], lang);
      ok(label.startsWith(`${t('app.name')} Pro+`), label);
    }
    // 取得の失敗が残っていても、権利の在る Pro+ は契約中の表示のまま（今の Pro と同じ動き）
    deepEqual(await card({ ...PRO_PLUS[0], error: 'x' }, lang), await card(PRO_PLUS[0], lang), lang);
  }
});

test('Pro の画面（門が閉の版の画面）：Pro+ は題・札・中身の文・期間が Pro+ で、Pro+ との違いの案内を出さない。ボタンと行き先は今と同じ', async () => {
  for (const lang of LANGS) {
    for (const a of PRO_PLUS) {
      const { t } = world(a, lang);
      const where = `${lang} ${a.period}`;
      const out = await proScreen(a, lang);
      const parts = segments(out.text);
      deepEqual(parts.slice(0, 3), ['PRO+', t('pro.active.proPlus.title'), t('proplus.result.success.body')], where);
      ok(t('pro.active.proPlus.title').includes('Pro+'), where);
      ok(t('proplus.result.success.body').includes('Pro+'), where);
      noProOnly(t, out.text, where);
      const plan = a.period ? t('pro.contract.plan', { plan: t(`plan.period.${a.period}`) }) : null;
      if (plan) ok(parts.includes(plan), `${where}: ${out.text}`);
      else ok(!out.text.includes(t('pro.contract.plan', { plan: '' })), where);
      ok(!parts.includes('CALLOUT'), where);
      deepEqual(out.titles, [t('nav.proPlus')], where);
      equal(t('nav.proPlus'), `${t('app.name')} Pro+`, where);
      const pro = await proScreen({ ...a, tier: 'pro' }, lang);
      ok(!segments(pro.text).includes('CALLOUT'), where);
      deepEqual(out.presses, pro.presses, where);
      deepEqual(pro.titles, [t('nav.pro')], where);
      deepEqual(out.styles, pro.styles, where);
    }
  }
});

test('復元の知らせ：結果が Pro+ の時だけ「Pro+が有効になりました」。題とボタンは今と同じ', async () => {
  for (const lang of LANGS) {
    const a = PRO_PLUS[0];
    const { t } = world(a, lang);
    deepEqual(await restoreAlert(a, lang), [
      { title: t('purchaseRestore.alert.restored.title'), body: t('purchaseRestore.alert.restored.bodyProPlus'), buttons: [t('common.ok')] },
    ], lang);
    // Pro の文と同じ結び（句点の有る言語は句点、th は無し）
    const mark = t('purchaseRestore.alert.restored.body').match(/[。.]$/)?.[0] ?? '';
    equal(t('purchaseRestore.alert.restored.bodyProPlus'), t('proplus.result.success.title') + mark, lang);
  }
  equal(createTranslator(DICTIONARIES, 'ja')('purchaseRestore.alert.restored.bodyProPlus'), 'Pro+が有効になりました。');
  // 復元の知らせは本物の CustomerInfo で分ける（開発の Build の切り替えでは変えない）
  const dev = account('pro', 'monthly', { override: 'pro_plus' });
  deepEqual(await restoreAlert(dev), await restoreAlert(dev, 'ja', true));
});

test('比較の画面：本物の契約が Pro+ の人には Pro+ との違いを出さない。無料と Pro は直す前と同じ', async () => {
  const features = (a, lang, old) => draw(a, lang, 'app/pro-features.tsx', (m) => m.default, old);
  for (const lang of LANGS) {
    const toCurrentPlan = (out) => ({ ...out, presses: out.presses.map((p) => (p.to[0] === '/purchase-confirm' ? { ...p, to: ['/pro'] } : p)) });
    for (const a of FREE_AND_PRO) {
      const old = goldStyles(await features(a, lang, true));
      deepEqual(flatStyles(await features(a, lang)), a.tier === 'free' ? old : toCurrentPlan(old), `${lang} ${a.tier}`);
    }
    for (const a of PRO_PLUS) {
      const out = await features(a, lang);
      const old = await features(a, lang, true);
      deepEqual(segments(out.text), segments(old.text).filter((x) => x !== 'CALLOUT'), lang);
      ok(segments(old.text).includes('CALLOUT'), lang);
      deepEqual(out.presses, toCurrentPlan(old).presses, lang);
      ok(!out.presses.some((p) => p.to[0] === '/purchase-confirm'), lang);
    }
  }
});

test('開発の Build の切り替えは反映しない：どれを選んでも、現在のプラン・Pro の画面・比較の画面は本物の契約のまま', async () => {
  const features = (a) => draw(a, 'ja', 'app/pro-features.tsx', (m) => m.default);
  for (const real of [...FREE_AND_PRO, ...PRO_PLUS]) {
    for (const state of STATES) {
      for (const override of ['free', 'pro', 'pro_plus']) {
        const a = { ...real, ...state };
        const dev = { ...a, override };
        const where = JSON.stringify(dev);
        deepEqual(await card(dev), await card(a), where);
        deepEqual(await proScreen(dev), await proScreen(a), where);
        deepEqual(await features(dev), await features(a), where);
      }
    }
  }
});

test('公開の設定で Pro+ の画面が閉じている版：題・札・読み上げは Pro+ のまま、中身の文は Pro の文（使えない機能を書かない）', async () => {
  for (const lang of LANGS) {
    for (const period of PERIODS) {
      const a = account('pro_plus', period, { closed: true });
      const { t } = world(a, lang);
      const suffix = period === 'monthly' ? 'Monthly' : period === 'annual' ? 'Annual' : '';
      const body = t(`currentPlan.pro.body${suffix}`);
      const title = t('currentPlan.proPlus.title');
      const c = await card(a, lang);
      deepEqual(segments(c.text).slice(2, 5), ['PRO+', title, body], lang);
      equal(c.presses[0].label, t('currentPlan.proPlus.a11y.withAction', { title, body, action: t('currentPlan.pro.action') }), lang);
      const p = await proScreen(a, lang);
      deepEqual(segments(p.text).slice(0, 3), ['PRO+', t('pro.active.proPlus.title'), t('pro.active.body')], lang);
      deepEqual(p.titles, [t('nav.proPlus')], lang);
      deepEqual(await restoreAlert(a, lang), await restoreAlert({ ...a, closed: false }, lang), lang);
    }
  }
});

test('読み上げに句点の重なりが無い・月額と年額の文が取り違わっていない（13 言語）', async () => {
  for (const lang of LANGS) {
    const { t } = world(account('free'), lang);
    for (const a of PRO_PLUS) {
      const label = (await card(a, lang)).presses[0].label;
      ok(!/\.\s*\.|…\s*[.。]|。\s*。/.test(label), `${lang} ${a.period}: ${label}`);
    }
    // Pro の月額・年額の文と同じ、末尾のかっこ書き
    const tail = (key) => t(key).match(/\s*[(（][^()（）]*[)）]$/)[0];
    const monthly = tail('currentPlan.pro.bodyMonthly');
    const annual = tail('currentPlan.pro.bodyAnnual');
    ok(monthly !== annual, lang);
    equal(t('currentPlan.proPlus.bodyMonthly'), t('currentPlan.proPlus.body') + monthly, lang);
    equal(t('currentPlan.proPlus.bodyAnnual'), t('currentPlan.proPlus.body') + annual, lang);
  }
});

// ── 本物の store と hook（代役が「商品＝契約」「復元の前後が同じ」にならないように） ──

const P = {
  proMonthly: revenuecat.REVENUECAT_MONTHLY_PRODUCT_ID,
  plusMonthly: revenuecat.REVENUECAT_PRO_PLUS_MONTHLY_PRODUCT_ID,
  plusAnnual: revenuecat.REVENUECAT_PRO_PLUS_ANNUAL_PRODUCT_ID,
};
const entitlement = (productIdentifier) => ({ productIdentifier, willRenew: true, expirationDate: '2027-01-15T00:00:00Z' });
const info = (active) => ({ entitlements: { active }, managementURL: null });
/** Pro+ の権利が Pro の商品に付いている */
const PLUS_ON_PRO_PRODUCT = info({ pro: entitlement(P.proMonthly), pro_plus: entitlement(P.proMonthly) });
/** 上げた直後：Pro の月額の権利が残り、Pro+ は年額 */
const JUST_UPGRADED = info({ pro: entitlement(P.proMonthly), pro_plus: entitlement(P.plusAnnual) });

function realWorld(customerInfo, { restoreTo = null, lang = 'ja' } = {}) {
  const t = createTranslator(DICTIONARIES, lang);
  const presses = [];
  const pushed = [];
  const alerts = [];
  const titles = [];
  const pkgCore = load('lib/revenuecat-package-core.ts');
  const storeModule = load('stores/purchases-store.ts', {
    '@/config/revenuecat': revenuecat, '@/lib/plan-tier': planTierModule, '@/lib/plan-tier-core': tierCore, '@/lib/revenuecat-package-core': pkgCore,
  });
  const store = storeModule.usePurchasesStore;
  store.getState().setConfigured(true);
  store.getState().setCustomerInfo(customerInfo);
  store.getState().setInitialized(true);
  const button = ({ title, onPress }) => {
    presses.push({ label: title, onPress });
    return h('button', null, title);
  };
  const rn = {
    Alert: { alert: (title, body) => alerts.push({ title, body }) },
    Linking: {},
    View: host('view'),
    ScrollView: host('scroll'),
    StyleSheet: { create: (x) => x, hairlineWidth: 1 },
    Pressable: ({ onPress, accessibilityLabel, children }) => {
      presses.push({ label: accessibilityLabel, onPress });
      return h('pressable', null, typeof children === 'function' ? children({ pressed: false }) : children);
    },
  };
  const hooks = load('hooks/use-purchases.ts', {
    'react-native': rn,
    '@/config/revenuecat': revenuecat,
    '@/lib/plan-change-core': changeCore,
    '@/lib/plan-tier-core': tierCore,
    '@/lib/revenuecat-package-core': pkgCore,
    '@/stores/purchases-store': storeModule,
    '@/lib/revenuecat': {
      fetchDefaultOffering: async () => null,
      restorePurchases: async () => ({ status: 'success', customerInfo: restoreTo, hasEntitlement: tierCore.hasProAccess(planTierModule.getPlanTier(restoreTo)) }),
    },
    '@/lib/dev-plan-override': { DEV_PLAN_SWITCH_ALLOWED: false, useDevPlanOverride: () => null },
    '@/lib/dev-plan-override-core': load('lib/dev-plan-override-core.ts'),
  });
  const router = { push: (to) => pushed.push(to), back: () => {}, replace: (to) => pushed.push(to) };
  const ui = { GhostButton: button, PrimaryButton: button, SecondaryButton: button, LineIcon: () => null, ErrorMessage: () => null };
  const stubs = {
    'expo-router': { router, Redirect: () => null, Stack: { Screen: ({ options }) => (titles.push(options.title), null) } },
    'react-native': rn,
    '@/components/themed-text': { ThemedText: host('text') }, '@/components/ui/LineIcon': { LineIcon: () => null },
    '@/components/ui': ui,
    '@/components/domain/DevPlanSection': { DevPlanNotice: () => null }, '@/components/domain/ColorIcon': { ColorIcon: () => null }, '@/components/domain/feature-icons': {},
    '@/components/proplus/plan-compare': { ProPlusPlanCallout: () => null, compareRowLabel: (_, label) => label, PlanComparisonTable: () => null, ProPlusFeatureList: () => null },
    '@/config/external-links': { EXTERNAL_LINKS: {} },
    '@/config/feature-flags': { SHOW_PRO: true, SHOW_PRO_PLUS: true, DEV_PRO_PLUS_PREVIEW: false, PRO_PLUS_QA: false },
    '@/config/limits': { FREE_LIMITS: { saves: 10, trips: 1 } },
    '@/hooks/use-purchases': hooks,
    '@/components/navigation/open-tab': { openTab: () => {} },
    '@/components/proplus/proplus-back-button': { ProPlusBackButton: () => null },
    './proplus/plans': { default: () => null },
    '@/hooks/use-proplus': { useProPlusEntryVisible: () => false, useProPlusFeatures: () => ({ features: [], comparison: [], hasAi: false }), useProPlusSimulated: () => false, useRightsSettled: () => true, useRightsState: () => 'settled', useRetryRights: () => ({ busy: false, retry() {} }) },
    '@/i18n': { useT: () => t },
    '@/lib/plan-change-core': changeCore,
    '@/lib/plan-tier': planTierModule,
    '@/lib/proplus/proplus-purchase-core': purchaseCore,
    '@/theme/tokens': { color: {}, radius: {}, settingIconColor: {}, shadow: {} },
    '@/utils/history-date-core': historyDate,
  };
  const draw = async (path, pick = (m) => m.default) => {
    const r = await render(h(pick(load(path, stubs))));
    return { r, text: r.text() };
  };
  return { t, store, presses, pushed, alerts, titles, draw };
}

/** カード・`/pro`・Pro+ のプランの画面に出ている期間 */
async function shownPeriods(customerInfo) {
  const w = realWorld(customerInfo);
  const { t } = w;
  const out = {};
  for (const [name, path, pick] of [['card', 'components/domain/CurrentPlanCard.tsx', (m) => m.CurrentPlanCard], ['pro', 'app/pro.tsx'], ['plans', 'app/proplus/plans.tsx']]) {
    const { r, text } = await w.draw(path, pick);
    const parts = segments(text);
    out[name] = ['monthly', 'annual'].filter((p) => {
      const label = t(`plan.period.${p}`);
      if (name === 'card') return parts.includes(t(p === 'monthly' ? 'currentPlan.proPlus.bodyMonthly' : 'currentPlan.proPlus.bodyAnnual'));
      return parts.includes(t(name === 'pro' ? 'pro.contract.plan' : 'proplusPlans.current.period', name === 'pro' ? { plan: label } : { period: label }));
    });
    await r.unmount();
  }
  return out;
}

test('本物の store・hook：Pro+ の権利が Pro の商品の時は、期間を出さない', async () => {
  deepEqual(await shownPeriods(PLUS_ON_PRO_PRODUCT), { card: [], pro: [], plans: [] });
});

test('本物の store・hook：上げた直後（Pro の月額の権利が残る）は、Pro+ の商品の期間（年額）', async () => {
  deepEqual(await shownPeriods(JUST_UPGRADED), { card: ['annual'], pro: ['annual'], plans: ['annual'] });
  deepEqual(await shownPeriods(info({ pro: entitlement(P.plusMonthly), pro_plus: entitlement(P.plusMonthly) })), { card: ['monthly'], pro: ['monthly'], plans: ['monthly'] });
});

test('本物の store・hook：無料で開いた復元の画面でも、結果が Pro+ なら Pro+ の知らせ', async () => {
  const w = realWorld(info({}), { restoreTo: JUST_UPGRADED });
  const { r } = await w.draw('app/purchase-restore.tsx');
  await r.act(() => w.presses.find((p) => p.label === w.t('purchaseRestore.button')).onPress());
  equal(w.store.getState().planTier, 'pro_plus');
  deepEqual(w.alerts, [{ title: w.t('purchaseRestore.alert.restored.title'), body: w.t('purchaseRestore.alert.restored.bodyProPlus') }]);
  await r.unmount();
});

test('本物の store・hook：比較の画面を開いたまま契約が付いたら、「プランを見る」は購入でなく現在のプラン（/pro）へ', async () => {
  for (const next of [JUST_UPGRADED, info({ pro: entitlement(P.proMonthly) })]) {
    const w = realWorld(info({}));
    const { r } = await w.draw('app/pro-features.tsx');
    const press = () => w.presses.filter((p) => p.label === w.t('plan.viewPlans')).at(-1).onPress();
    press();
    await r.act(() => w.store.getState().setCustomerInfo(next));
    press();
    deepEqual(w.pushed, ['/purchase-confirm', '/pro']);
    await r.unmount();
  }
});

test('本物の store・hook：/pro を開いたまま Pro+ が失効・切り替わると、上の題が戻る', async () => {
  for (const next of [info({}), info({ pro: entitlement(P.proMonthly) })]) {
    const w = realWorld(JUST_UPGRADED);
    const { r } = await w.draw('app/pro.tsx');
    equal(w.titles.at(-1), w.t('nav.proPlus'));
    await r.act(() => w.store.getState().setCustomerInfo(next));
    equal(w.titles.at(-1), w.t('nav.pro'));
    await r.unmount();
  }
});

test('Pro+ の入口の旗は、どれか 1 つが真なら開いている版：中身の文は Pro+ の文', async () => {
  for (const flag of ['SHOW_PRO_PLUS', 'DEV_PRO_PLUS_PREVIEW', 'PRO_PLUS_QA']) {
    const a = account('pro_plus', 'monthly', { closed: true, flag });
    const { t } = world(a, 'ja');
    equal(segments((await card(a)).text)[4], t('currentPlan.proPlus.bodyMonthly'), flag);
    equal(segments((await proScreen(a)).text)[2], t('proplus.result.success.body'), flag);
  }
});
