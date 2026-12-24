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

/** 契約の組。`override` は開発の Build のプランの切り替え */
const account = (tier, period = null, extra = {}) => ({ tier, period, override: null, loading: false, initialized: true, error: null, ...extra });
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
  const router = { push: (to) => pushed.push(to), back: () => pushed.push('back') };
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
  const stubs = {
    'expo-router': { router, Redirect: () => null },
    'react-native': rn,
    '@/components/themed-text': {
      ThemedText: ({ style, children }) => {
        styles.push(style);
        return h('text', null, children);
      },
    },
    '@/components/ui': { GhostButton: button, PrimaryButton: button },
    '@/components/domain/DevPlanSection': { DevPlanNotice: () => null },
    '@/components/proplus/plan-compare': { ProPlusPlanCallout: () => h('text', null, 'CALLOUT'), compareRowLabel: (_, label) => label },
    '@/config/external-links': { EXTERNAL_LINKS: {} },
    '@/config/feature-flags': { SHOW_PRO: true },
    '@/config/limits': { FREE_LIMITS: { saves: 10, trips: 1 } },
    '@/hooks/use-purchases': hooks,
    '@/i18n': { useT: () => t },
    '@/lib/plan-tier': planTierModule,
    '@/theme/tokens': { color: new Proxy({}, { get: (_, k) => k }), radius: {}, shadow: {} },
    '@/utils/history-date-core': historyDate,
  };
  const part = (path) => load(path, stubs, old ? before(path) : undefined);
  return { t, presses, pushed, alerts, styles, part };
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
  return { text, styles: w.styles, presses };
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
        deepEqual(await card(a, lang), await card(a, lang, true), where);
        deepEqual(await proScreen(a, lang), await proScreen(a, lang, true), where);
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

test('Pro の画面：Pro+ は題・札・中身の文・期間が Pro+ で、Pro+ との違いの案内を出さない。ボタンと行き先は今と同じ', async () => {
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
      const pro = await proScreen({ ...a, tier: 'pro' }, lang);
      ok(segments(pro.text).includes('CALLOUT'), where);
      deepEqual(out.presses, pro.presses, where);
      deepEqual(out.styles, pro.styles, where);
    }
  }
});

test('復元の知らせ：結果が Pro+ の時だけ「Pro+が有効になりました」。題とボタンは今と同じ', async () => {
  for (const lang of LANGS) {
    const a = PRO_PLUS[0];
    const { t } = world(a, lang);
    deepEqual(await restoreAlert(a, lang), [
      { title: t('purchaseRestore.alert.restored.title'), body: t('proplus.result.success.title'), buttons: [t('common.ok')] },
    ], lang);
    ok(t('proplus.result.success.title').includes('Pro+'), lang);
  }
  equal(createTranslator(DICTIONARIES, 'ja')('proplus.result.success.title'), 'Pro+が有効になりました');
  // 復元の知らせは本物の CustomerInfo で分ける（開発の Build の切り替えでは変えない）
  const dev = account('pro', 'monthly', { override: 'pro_plus' });
  deepEqual(await restoreAlert(dev), await restoreAlert(dev, 'ja', true));
});

test('比較の画面：本物の契約が Pro+ の人には Pro+ との違いを出さない。無料と Pro は直す前と同じ', async () => {
  const features = (a, lang, old) => draw(a, lang, 'app/pro-features.tsx', (m) => m.default, old);
  for (const lang of LANGS) {
    for (const a of FREE_AND_PRO) deepEqual(await features(a, lang), await features(a, lang, true), `${lang} ${a.tier}`);
    for (const a of PRO_PLUS) {
      const out = await features(a, lang);
      const old = await features(a, lang, true);
      deepEqual(segments(out.text), segments(old.text).filter((x) => x !== 'CALLOUT'), lang);
      ok(segments(old.text).includes('CALLOUT'), lang);
      deepEqual(out.presses, old.presses, lang);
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
