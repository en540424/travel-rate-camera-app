/**
 * UX-02 U10：プランの画面を 1 つに。本物の `pro.tsx`・`proplus/plans.tsx`・`plan-compare.tsx`・`use-proplus.ts`・`CurrentPlanCard.tsx` を描く。
 * - 公開の門が閉（今の公開の形）の `/pro` は、直前の版（`f6381551`）と、文・様式・押せる物・読み上げ・行き先・帯の題が全部同じ
 * - 門が開の `/pro` はプランの画面。無料の人にだけ Pro と Pro+ の 2 つの道。復元・自動更新の説明・規約・プライバシーは、どの形でも在る
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { register } from 'node:module';
import { test } from 'node:test';

import { h, host, load, render } from '../../tools/test-helpers/mini-render.mjs';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { DICTIONARIES } = await import('../i18n/dict/index.ts');
const { createTranslator } = await import('../i18n/i18n-core.ts');
const accessCore = await import('../lib/proplus/proplus-access-core.ts');
const permissionsCore = await import('../lib/proplus/proplus-permissions-core.ts');
const rightsCore = await import('../lib/rights-settled-core.ts');

const BEFORE = 'f6381551';
const before = (path) => execFileSync('git', ['show', `${BEFORE}:src/${path}`], { encoding: 'utf8', maxBuffer: 1 << 24 });
const LANGS = Object.keys(DICTIONARIES);
const tierCore = load('lib/plan-tier-core.ts');
const planTierModule = load('lib/plan-tier.ts', {
  '@/config/revenuecat': { REVENUECAT_ENTITLEMENT_ID: 'pro', REVENUECAT_PRO_PLUS_ENTITLEMENT_ID: 'pro_plus' },
  '@/lib/plan-tier-core': tierCore,
});
const historyDate = load('utils/history-date-core.ts');
const purchaseCore = load('lib/proplus/proplus-purchase-core.ts');
const changeCore = load('lib/plan-change-core.ts');

/**
 * 契約の形。`isPro`・`tier` は store の値（確認中・確かめられないは、契約の情報が無いので無料に見える）。
 * `loading`・`initialized`・`info`・`error` が確認の形、`hasData` は端末の Pro+ のデータ
 */
const account = (tier, extra = {}) => ({ tier, period: tier === 'free' ? null : 'annual', initialized: true, loading: false, info: true, error: null, hasData: false, price: true, ...extra });
const FORMS = {
  無料: account('free'),
  Pro: account('pro'),
  'Pro+': account('pro_plus', { hasData: true }),
  見るだけ: account('free', { hasData: true }),
  // 有効な権利が無いので、無料と同じ形（期限の切れた契約は権利に残らない）
  期限切れ: account('free'),
  確認中: account('free', { loading: true, info: false }),
  確かめられない: account('free', { info: false, error: 'x' }),
};
/** 門が閉で比べる組：上の形に、月額・価格なし・確認の途中の組を足す */
const CLOSED_CASES = [
  ...Object.values(FORMS),
  account('pro', { period: 'monthly' }),
  account('pro_plus', { period: null }),
  account('free', { price: false }),
  account('free', { initialized: false, info: false }),
  account('pro', { loading: true }),
  account('pro_plus', { error: 'x' }),
];

/** `open` は公開の門。`old` は直す前の版を読む */
function world(a, lang, { open, old = false } = {}) {
  const t = createTranslator(DICTIONARIES, lang);
  const presses = [];
  const pushed = [];
  const styles = [];
  const titles = [];
  const opened = [];
  const tiles = [];
  /** 箱の地と、頭の四角の地 */
  const views = [];
  const icons = [];
  const press = (label, onPress, more = {}) => presses.push({ label, onPress, ...more });
  const button = (kind) => ({ title, onPress, disabled, loading }) => {
    press(title, onPress, { kind, disabled: !!disabled, loading: !!loading });
    return h('button', null, title);
  };
  const rn = {
    Alert: { alert: () => {} },
    Linking: {},
    View: ({ style, children }) => {
      views.push(style);
      return h('view', null, children);
    },
    ScrollView: host('scroll'),
    StyleSheet: { create: (s) => s, hairlineWidth: 1 },
    Pressable: ({ onPress, accessibilityLabel, accessibilityRole, disabled, children }) => {
      const child = [children?.props?.children].flat().join('');
      press(accessibilityLabel ?? child, onPress, { accessibilityRole, disabled: !!disabled });
      return h('pressable', null, typeof children === 'function' ? children({ pressed: false }) : children);
    },
  };
  const router = { canGoBack: () => true, push: (to) => pushed.push(to), back: () => pushed.push('back'), replace: (to) => pushed.push(`replace ${to}`) };
  const flags = { SHOW_PRO: true, SHOW_PRO_PLUS: false, DEV_PRO_PLUS_PREVIEW: false, PRO_PLUS_QA: open };
  const pkg = a.price ? { product: { priceString: '¥1', introPrice: null } } : null;
  const purchases = {
    usePurchases: () => ({
      isPro: a.tier !== 'free', planTier: a.tier, isInitialized: a.initialized, isLoading: a.loading, error: a.error,
      monthlyPackage: pkg, annualPackage: pkg, isPurchasing: !!a.purchasing, isRestoring: !!a.restoring,
      purchase: async () => ({ status: 'cancelled' }), restore: async () => ({ status: 'error' }), refreshCustomerInfo: () => {},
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
    useHasTier: (required) => tierCore.isTierAtLeast(a.tier, required),
    useProPlusOffering: () => ({ isConfigured: true, isInitialized: a.initialized, state: a.price ? 'loaded' : 'error', monthly: pkg, annual: pkg, refresh: async () => {} }),
  };
  const i18n = { useT: () => t };
  const theme = { color: new Proxy({}, { get: (_, key) => key }), radius: {}, settingIconColor: { plan: 'gold' }, shadow: {} };
  const rightsState = { isInitialized: a.initialized, isLoading: a.loading, customerInfo: a.info ? {} : null, isConfigured: true };
  const proPlus = load('hooks/use-proplus.ts', {
    'expo-router': {},
    'react-native': rn,
    '@/config/ai-gateway': { AI_CONVERSATION_READY: false },
    '@/config/ai-gateway-resolved': { RESOLVED_AI_GATEWAY_URL: null },
    '@/config/feature-flags': flags,
    '@/config/limits': { FREE_LIMITS: { saves: 10, trips: 1 } },
    '@/i18n': i18n,
    '@/hooks/use-purchases': purchases,
    '@/lib/dev-plan-override': { useDevPlanOverride: () => null },
    '@/lib/proplus/proplus-access-core': accessCore,
    '@/lib/proplus/proplus-boot-core': { shouldLoadOnScreenOpen: () => false },
    '@/lib/proplus/proplus-permissions-core': permissionsCore,
    '@/lib/proplus/proplus-purchase-core': purchaseCore,
    '@/lib/proplus/proplus-store-core': { hasAnyProPlusData: () => a.hasData },
    '@/lib/rights-settled-core': rightsCore,
    '@/stores/proplus-store': { useProPlusStore: (pick) => pick({ data: {}, loadStatus: { status: 'ok' } }) },
    '@/stores/purchases-store': { usePurchasesStore: (pick) => pick(rightsState) },
  });
  const ui = {
    ThemedText: ({ style, children }) => {
      styles.push(style);
      return h('text', null, children);
    },
  };
  const uiButtons = { GhostButton: button('ghost'), PrimaryButton: button('primary'), SecondaryButton: button('secondary'), ErrorMessage: ({ message }) => h('error', null, message) };
  const expoRouter = {
    router,
    Redirect: ({ href }) => h('redirect', null, href),
    Stack: { Screen: ({ options }) => (titles.push(options.title), null) },
    useNavigation: () => ({ getState: () => ({ routes: [{ name: '(tabs)' }] }) }),
  };
  const common = {
    'expo-router': expoRouter,
    'react-native': rn,
    '@/components/themed-text': ui,
    '@/components/ui': uiButtons,
    '@/components/domain/DevPlanSection': { DevPlanNotice: () => null },
    '@/components/domain/ColorIcon': { ColorIcon: ({ background }) => (icons.push(background), null) },
    '@/components/domain/feature-icons': {},
    // 渡った鍵を残す（文で引いていないかを 13 言語で比べる）
    '@/components/domain/FeatureHead': { FeatureTile: ({ feature }) => (tiles.push(feature), null) },
    // 「戻る」は戻り先が在る形（`canGoBack` が真）なので呼ばれない。無い時の行き先は `utils/tabs-bottom.test.mjs`
    '@/components/navigation/open-tab': { openTab: () => {} },
    '@/config/external-links': { EXTERNAL_LINKS: { terms: 'T', privacyPolicy: 'P' } },
    '@/config/feature-flags': flags,
    '@/config/limits': { FREE_LIMITS: { saves: 10, trips: 1 } },
    '@/hooks/use-purchases': purchases,
    '@/hooks/use-proplus': proPlus,
    '@/i18n': i18n,
    '@/theme/tokens': theme,
  };
  const source = (path) => (old ? before(path) : undefined);
  const compare = load('components/proplus/plan-compare.tsx', { ...common, '@/lib/proplus/screen-flow-core': { internalHref: (x) => x } }, source('components/proplus/plan-compare.tsx'));
  const stubs = {
    ...common,
    '@/components/proplus/plan-compare': compare,
    '@/components/proplus/proplus-back-button': { ProPlusBackButton: () => null },
    '@/components/navigation/open-tab': { openTab: (href) => opened.push(href) },
    '@/lib/plan-change-core': changeCore,
    '@/lib/plan-tier': planTierModule,
    '@/lib/proplus/proplus-purchase-core': purchaseCore,
    '@/utils/history-date-core': historyDate,
  };
  const plans = () => load('app/proplus/plans.tsx', stubs, source('app/proplus/plans.tsx'));
  const pro = () => load('app/pro.tsx', old ? stubs : { ...stubs, './proplus/plans': plans() }, source('app/pro.tsx'));
  const card = () => load('components/domain/CurrentPlanCard.tsx', { ...common, '@/lib/proplus/proplus-purchase-core': purchaseCore });
  const features = () => load('app/pro-features.tsx', stubs);
  return { t, presses, pushed, styles, titles, opened, tiles, views, icons, pro, plans, card, compare, features };
}

/** 描いて、押せる物を順に押した行き先まで。`skip` は押さない物（URL を開く・購入する） */
async function draw(w, View, { pressAll = true } = {}) {
  const r = await render(h(View));
  const text = r.text();
  // 描いた時点の様式・題を残す（押した後の描き直しは数えない）
  const styles = [...w.styles];
  const titles = [...w.titles];
  const presses = [];
  for (const { onPress, ...rest } of [...w.presses]) {
    const at = w.pushed.length;
    if (pressAll && !rest.disabled && rest.accessibilityRole !== 'link' && rest.label !== w.t('pro.manage.button')) await r.act(() => onPress?.());
    presses.push({ ...rest, to: w.pushed.slice(at) });
  }
  await r.unmount();
  return { text, presses, styles, titles };
}
const drawPro = async (a, lang, options) => {
  const w = world(a, lang, options);
  return { ...(await draw(w, w.pro().default)), t: w.t };
};
const segments = (text) => text.split('|');
const label = (presses, text) => presses.find((p) => p.label === text);
const proPath = (out) => label(out.presses, out.t('plans.proCta'));

/** 直前の版の様式を、今の金の文字の色（淡い金の地で読める方）に置き換える。ほかの違いは許さない */
const gold = (style) =>
  Array.isArray(style) ? style.map(gold) : style?.color === 'pro' ? { ...style, color: 'candidateTextOnSoft' } : style;

test('門が閉の /pro は、直前の版と、文・押せる物・行き先・帯の題が同じ。様式の違いは金の文字の色だけ（13 言語 × 契約の形）。Pro+ の語・プランの表は出ない', async () => {
  for (const lang of LANGS) {
    for (const a of CLOSED_CASES) {
      const where = `${lang} ${JSON.stringify(a)}`;
      const { t, ...now } = await drawPro(a, lang, { open: false });
      const { t: _, ...old } = await drawPro(a, lang, { open: false, old: true });
      deepEqual(now, { ...old, styles: old.styles.map(gold) }, where);
      ok(now.text.includes(t('plan.restore')), where);
      ok(!now.text.includes(t('proplusPlans.section.compare')), where);
      ok(!now.text.includes(t('plans.proCta')), where);
    }
  }
});

test('門が開の /pro はプランの画面（3 プランの表・題は「プラン」）。/proplus/plans と同じ中身', async () => {
  for (const lang of LANGS) {
    for (const [name, a] of Object.entries(FORMS)) {
      const where = `${lang} ${name}`;
      const out = await drawPro(a, lang, { open: true });
      const { t } = out;
      for (const key of ['proplusPlans.hero.title', 'proplusPlans.section.compare', 'proplusPlans.section.features']) ok(segments(out.text).includes(t(key)), `${where}: ${key}`);
      deepEqual(out.titles, [t('nav.plans')], where);
      const w = world(a, lang, { open: true });
      const plans = await draw(w, w.plans().default);
      equal(out.text, plans.text, where);
      deepEqual(out.presses, plans.presses, where);
    }
  }
});

test('どの形でも、復元・自動更新の説明・規約・プライバシーが在る（App Review 3.1.2）', async () => {
  for (const lang of LANGS) {
    for (const [name, a] of Object.entries({ ...FORMS, 価格なし: account('free', { price: false }) })) {
      const where = `${lang} ${name}`;
      const out = await drawPro(a, lang, { open: true });
      const { t } = out;
      ok(segments(out.text).includes(t('purchaseConfirm.autoRenew.note')), where);
      ok(label(out.presses, t('plan.restore')) && !label(out.presses, t('plan.restore')).disabled, `${where}: 復元`);
      for (const key of ['purchaseConfirm.legal.terms', 'purchaseConfirm.legal.privacy']) equal(label(out.presses, t(key))?.accessibilityRole, 'link', `${where}: ${key}`);
    }
  }
});

test('Pro の購入の道は、契約が無いと言い切れる人にだけ。行き先は今の Pro の購入の画面', async () => {
  for (const lang of LANGS) {
    for (const [name, a] of Object.entries(FORMS)) {
      const where = `${lang} ${name}`;
      const out = await drawPro(a, lang, { open: true });
      if (['無料', '見るだけ', '期限切れ'].includes(name)) {
        const cta = proPath(out);
        deepEqual([cta?.kind, cta?.disabled, cta?.to], ['secondary', false, ['/purchase-confirm']], where);
        // Pro+ の購入のボタンの下
        const at = out.presses.findIndex((p) => p.kind === 'primary');
        equal(out.presses[at + 1], cta, where);
      } else {
        equal(proPath(out), undefined, where);
        ok(!out.presses.some((p) => p.to.includes('/purchase-confirm')), where);
      }
    }
  }
});

test('契約中の人の道：Pro は Pro+ の購入だけ、Pro+ は管理。確認中・確かめられないは契約を言い切らない', async () => {
  const lang = 'ja';
  const t = createTranslator(DICTIONARIES, lang);
  const pro = await drawPro(FORMS.Pro, lang, { open: true });
  ok(label(pro.presses, t('proplus.action.label.upgrade.annual', { price: '¥1' })));
  ok(label(pro.presses, t('pro.manage.button')));
  const plus = await drawPro(FORMS['Pro+'], lang, { open: true });
  ok(label(plus.presses, t('proplus.action.same'))?.disabled);
  ok(label(plus.presses, t('pro.manage.button')));
  ok(label(plus.presses, t('proplusPlans.changeToPro')));
  ok(!plus.presses.some((p) => p.to.includes('/purchase-confirm')));
  for (const name of ['確認中', '確かめられない']) {
    const out = await drawPro(FORMS[name], lang, { open: true });
    ok(!segments(out.text).includes(t('proplusPlans.current.title', { plan: t('proplus.compare.free') })), name);
    ok(segments(out.text).includes(t(name === '確認中' ? 'currentPlan.checking' : 'currentPlan.failed.title')), name);
  }
});

test('購入・復元の途中は、Pro の道も押せない', async () => {
  for (const extra of [{ purchasing: true }, { restoring: true }]) {
    const out = await drawPro(account('free', extra), 'ja', { open: true });
    equal(proPath(out)?.disabled, true, JSON.stringify(extra));
  }
});

test('設定の「現在のプラン」から /pro へ：確認中・確かめられない間はカードは押せない（今のまま）。ほかの 5 つの形は押せる', async () => {
  for (const [name, a] of Object.entries(FORMS)) {
    const w = world(a, 'ja', { open: true });
    const out = await draw(w, w.card().CurrentPlanCard);
    const cardPress = out.presses[0];
    if (name === '確認中') deepEqual([cardPress.disabled, cardPress.to], [true, []], name);
    else if (name === '確かめられない') {
      // 「確かめられない」＝カードでは `error` が在る形。押せるのは「再試行」だけ
      deepEqual([cardPress.disabled, out.presses.map((p) => p.to)], [true, [[], []]], name);
      ok(label(out.presses, w.t('currentPlan.retry')), name);
    } else deepEqual([cardPress.disabled, cardPress.to], [false, ['/pro']], name);
  }
});

// ─── 配色（金の印・機能の四角） ───

test('機能の一覧の四角は鍵で引く：13 言語で同じ並び。決めた色の無い横断検索には付けない', async () => {
  const expected = ['map', 'schedule', 'note', 'packing', 'shopping', 'reminder', 'attachment', 'translation', 'translation'];
  for (const lang of LANGS) {
    const w = world(FORMS.無料, lang, { open: true });
    const features = purchaseCore.proPlusFeatures({ aiGatewayConfigured: true, voiceReady: true }, w.t);
    ok(features.some((f) => f.key === 'search'), lang);
    const r = await render(h(w.compare.ProPlusFeatureList, { features }));
    deepEqual(w.tiles, expected, lang);
    // 四角の無い行も、題の左端をそろえる
    equal(count(w.views, (x) => x.width === 32), 1, lang);
    await r.unmount();
  }
});

const count = (list, test) => list.filter((s) => [s].flat().some((x) => x && test(x))).length;
const goldText = (x) => x.color === 'candidateTextOnSoft';
const goldGround = (x) => x.backgroundColor === 'proSoft';

test('表の Pro+（Pro との違いの画面では Pro）の列は、見出しと全部の行が淡い金の地に金の文字', async () => {
  const w = world(FORMS['Pro+'], 'ja', { open: false });
  const rows = purchaseCore.planComparison({ saves: 10, trips: 1 }, w.t, 'available');
  const r = await render(h(w.compare.PlanComparisonTable, { rows }));
  // 見出し 1 つと、行ごとの値 1 つずつ
  deepEqual([count(w.views, goldGround), count(w.styles, goldText)], [rows.length + 1, rows.length + 1]);
  await r.unmount();

  const f = world(FORMS['無料'], 'ja', { open: false });
  const screen = await render(h(f.features().default));
  deepEqual([count(f.views, goldGround), count(f.styles, goldText)], [7, 7]);
  await screen.unmount();
});

test('現在のプランの帯は、頭に金の四角・淡い金の地に読める金の文字（`color.pro` は使わない）', async () => {
  for (const a of [FORMS['無料'], FORMS['Pro+'], FORMS['確認中'], FORMS['確かめられない']]) {
    const w = world(a, 'ja', { open: true });
    const out = await draw(w, w.plans().default, { pressAll: false });
    deepEqual(w.icons.slice(0, 1), ['gold']);
    // 帯の題（14pt）。表の列の字は数えない
    equal(count(out.styles, (x) => x.fontSize === 14 && goldText(x)), 1);
    equal(count(out.styles, (x) => x.color === 'pro'), 0);
  }
});

// ─── 契約が未確定の間は購入を始めない（本物の store・`use-purchases`・`use-proplus`・`plans.tsx`・`PrimaryButton`）───

const revenuecat = load('config/revenuecat.ts');
const packageCore = load('lib/revenuecat-package-core.ts');
const plusOffering = {
  availablePackages: [
    { identifier: 'a', packageType: 'ANNUAL', product: { identifier: revenuecat.REVENUECAT_PRO_PLUS_ANNUAL_PRODUCT_ID, priceString: '¥1', introPrice: null } },
    { identifier: 'm', packageType: 'MONTHLY', product: { identifier: revenuecat.REVENUECAT_PRO_PLUS_MONTHLY_PRODUCT_ID, priceString: '¥2', introPrice: null } },
  ],
};
const entitled = (...names) => ({
  entitlements: { active: Object.fromEntries(names.map((n) => [n, { productIdentifier: n === 'pro_plus' ? revenuecat.REVENUECAT_PRO_PLUS_ANNUAL_PRODUCT_ID : revenuecat.REVENUECAT_MONTHLY_PRODUCT_ID, willRenew: true, expirationDate: '2027-01-15T00:00:00Z' }])) },
  managementURL: null,
});
const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((a, b) => ((resolve = a), (reject = b)));
  return { promise, resolve, reject };
};

/**
 * プランの画面を本物の権利の道で描く。偽物は SDK の口（`lib/revenuecat`）と見た目の部品だけ。
 * 起動の形は「初期化は済み・契約の情報の取得に失敗・Pro+ の商品は画面が取る」
 */
async function liveWorld({ info = null } = {}) {
  const t = createTranslator(DICTIONARIES, 'ja');
  const calls = { purchase: 0, restore: 0 };
  const sdk = { purchase: deferred(), customerInfo: deferred() };
  const pressables = new Map();
  const alerts = [];
  const rn = {
    AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) },
    Alert: { alert: (title, body) => alerts.push({ title, body }) },
    Linking: {},
    ActivityIndicator: host('spinner'),
    Text: host('text'),
    View: host('view'),
    ScrollView: host('scroll'),
    StyleSheet: { create: (s) => s, hairlineWidth: 1 },
    Pressable: ({ onPress, disabled, accessibilityLabel, accessibilityState, children }) => {
      const label = accessibilityLabel ?? [children?.props?.children].flat().join('');
      pressables.set(label, { onPress, disabled: !!disabled, busy: !!accessibilityState?.busy });
      return h('pressable', null, typeof children === 'function' ? children({ pressed: false }) : children);
    },
  };
  const storeModule = load('stores/purchases-store.ts', {
    '@/config/revenuecat': revenuecat, '@/lib/plan-tier': planTierModule, '@/lib/plan-tier-core': tierCore, '@/lib/revenuecat-package-core': packageCore,
  });
  const store = storeModule.usePurchasesStore;
  store.getState().setConfigured(true);
  store.getState().setCustomerInfo(info);
  if (!info) store.getState().setError('revenuecat_init_failed');
  store.getState().setInitialized(true);
  const purchases = load('hooks/use-purchases.ts', {
    'react-native': rn,
    '@/config/revenuecat': revenuecat,
    '@/lib/plan-change-core': changeCore,
    '@/lib/plan-tier-core': tierCore,
    '@/lib/revenuecat-package-core': packageCore,
    '@/stores/purchases-store': storeModule,
    '@/lib/revenuecat': {
      fetchCustomerInfo: () => sdk.customerInfo.promise,
      fetchProPlusOffering: async () => plusOffering,
      purchasePackage: () => ((calls.purchase += 1), sdk.purchase.promise),
      restorePurchases: async () => ((calls.restore += 1), { status: 'error' }),
    },
    '@/lib/dev-plan-override': { DEV_PLAN_SWITCH_ALLOWED: false, useDevPlanOverride: () => null },
    '@/lib/dev-plan-override-core': load('lib/dev-plan-override-core.ts'),
  });
  const flags = { SHOW_PRO: true, SHOW_PRO_PLUS: false, DEV_PRO_PLUS_PREVIEW: false, PRO_PLUS_QA: true };
  const i18n = { useT: () => t };
  const theme = { color: new Proxy({}, { get: (_, key) => key }), radius: {}, settingIconColor: {}, shadow: {}, button: new Proxy({}, { get: () => ({}) }), spacing: {}, typography: {} };
  const proPlus = load('hooks/use-proplus.ts', {
    'expo-router': {},
    'react-native': rn,
    '@/config/ai-gateway': { AI_CONVERSATION_READY: false },
    '@/config/ai-gateway-resolved': { RESOLVED_AI_GATEWAY_URL: null },
    '@/config/feature-flags': flags,
    '@/config/limits': { FREE_LIMITS: { saves: 10, trips: 1 } },
    '@/i18n': i18n,
    '@/hooks/use-purchases': purchases,
    '@/lib/dev-plan-override': { useDevPlanOverride: () => null },
    '@/lib/proplus/proplus-access-core': accessCore,
    '@/lib/proplus/proplus-boot-core': { shouldLoadOnScreenOpen: () => false },
    '@/lib/proplus/proplus-permissions-core': permissionsCore,
    '@/lib/proplus/proplus-purchase-core': purchaseCore,
    '@/lib/proplus/proplus-store-core': { hasAnyProPlusData: () => false },
    '@/lib/rights-settled-core': rightsCore,
    '@/stores/proplus-store': { useProPlusStore: (pick) => pick({ data: {}, loadStatus: { status: 'ok' } }) },
    '@/stores/purchases-store': storeModule,
  });
  const { PrimaryButton } = load('components/ui/PrimaryButton.tsx', { 'react-native': rn, '@/theme/tokens': theme });
  const plain = ({ title, onPress, disabled }) => h(rn.Pressable, { onPress, disabled, accessibilityLabel: title }, title);
  const Screen = load('app/proplus/plans.tsx', {
    'expo-router': { router: { push() {} } },
    'react-native': rn,
    '@/components/themed-text': { ThemedText: host('text') },
    '@/components/ui': { PrimaryButton, GhostButton: plain, SecondaryButton: plain, ErrorMessage: ({ message }) => h('error', null, message) },
    '@/components/domain/DevPlanSection': { DevPlanNotice: () => null },
    '@/components/domain/ColorIcon': { ColorIcon: () => null },
    '@/components/domain/feature-icons': {},
    '@/components/navigation/open-tab': { openTab() {} },
    '@/components/proplus/plan-compare': { PlanComparisonTable: () => null, ProPlusFeatureList: () => null },
    '@/config/external-links': { EXTERNAL_LINKS: {} },
    '@/config/feature-flags': flags,
    '@/hooks/use-proplus': proPlus,
    '@/hooks/use-purchases': purchases,
    '@/i18n': i18n,
    '@/lib/plan-change-core': changeCore,
    '@/lib/plan-tier': planTierModule,
    '@/lib/proplus/proplus-purchase-core': purchaseCore,
    '@/theme/tokens': theme,
    '@/utils/history-date-core': historyDate,
  }).default;
  const r = await render(h(Screen));
  await r.act(async () => {});
  const buy = t('purchaseConfirm.buy.annual', { price: '¥1' });
  const button = (label) => pressables.get(label);
  /** 押す。`force`＝部品の `disabled` を通り抜けた時も始まらないかは見ない（本物の部品は `disabled` で止める） */
  const press = async (label) => {
    const b = button(label);
    ok(b, `ボタンが無い：${label}`);
    if (!b.disabled) await r.act(() => void b.onPress());
  };
  return { t, r, store, sdk, calls, alerts, button, press, buy };
}

test('契約の情報の取得に失敗・商品は取れた：購入は始まらない。復元は押せる', async () => {
  const w = await liveWorld();
  ok(w.r.text().includes(w.t('currentPlan.failed.title')));
  await w.press(w.buy);
  equal(w.calls.purchase, 0);
  equal(w.button(w.buy).disabled, true);
  await w.press(w.t('plan.restore'));
  equal(w.calls.restore, 1);
  await w.r.unmount();
});

test('初期化の後の取り直し中（再試行・確認中の形）：購入は始まらない。取れたら、その契約に合ったボタンになる', async () => {
  for (const [active, label, kind] of [[[], (w) => w.buy, 'new'], [['pro'], (w) => w.t('proplus.action.label.upgrade.annual', { price: '¥1' }), 'upgrade'], [['pro', 'pro_plus'], (w) => w.t('proplus.action.same'), 'same']]) {
    const w = await liveWorld();
    await w.press(w.t('currentPlan.retry'));
    ok(w.r.text().includes(w.t('currentPlan.checking')), kind);
    await w.press(w.buy);
    // store が取り直し中（`isLoading`）の形でも同じ
    await w.r.act(() => w.store.getState().setLoading(true));
    await w.press(w.buy);
    equal(w.calls.purchase, 0, kind);
    await w.r.act(async () => {
      w.store.getState().setLoading(false);
      w.sdk.customerInfo.resolve(entitled(...active));
    });
    equal(w.button(label(w)).disabled, kind === 'same', kind);
    await w.press(label(w));
    equal(w.calls.purchase, kind === 'same' ? 0 : 1, kind);
    await w.r.unmount();
  }
});

test('購入の途中に契約が未確定へ変わっても、進み具合・結果の札・失敗の知らせは消えない', async () => {
  for (const status of ['success', 'error']) {
    const w = await liveWorld({ info: entitled() });
    await w.press(w.buy);
    equal(w.calls.purchase, 1);
    await w.r.act(() => (w.store.getState().setCustomerInfo(null), w.store.getState().setLoading(true)));
    equal(w.button(w.buy).busy, true, '進み具合の表示');
    await w.press(w.buy);
    equal(w.calls.purchase, 1);
    await w.r.act(async () => w.sdk.purchase.resolve(status === 'success' ? { status, customerInfo: entitled('pro_plus') } : { status }));
    const shown = purchaseCore.describePurchaseResult(status, { kind: 'new' }, w.t);
    ok(w.r.text().includes(shown.title) || w.alerts.some((a) => a.title === shown.title), `${status}: ${shown.title}`);
    if (status === 'success') ok(w.r.text().includes(w.t('proplusPlans.result.useFeatures')));
    await w.r.unmount();
  }
});

test('購入が済んだ直後の取り直し中も、もう一度は押せない', async () => {
  const w = await liveWorld({ info: entitled() });
  await w.press(w.buy);
  await w.r.act(async () => w.sdk.purchase.resolve({ status: 'success', customerInfo: entitled('pro_plus') }));
  await w.r.act(() => w.store.getState().setLoading(true));
  const same = w.t('proplus.action.same');
  equal(w.button(same).disabled, true);
  await w.press(same);
  equal(w.calls.purchase, 1);
  await w.r.unmount();
});
