/**
 * Pro+ の購入画面の状態と文言の判定（純粋関数・import は型だけ・`node --test`で検証）。
 *
 * 画面（`app/proplus/plans.tsx`）はここの結果だけで表示を決める。権利の判定（gate）はしない：権利は常に
 * CustomerInfo の有効な Entitlement から決める（`plan-tier-core.ts`）。購入の成否は `resolveTierPurchaseOutcome`
 * （`revenuecat-purchase-core.ts`）が「目標のプラン（Pro+）の Entitlement が付いたか」で決め、ここはその結果の見せ方だけを決める。
 *
 * ■ 守ること
 *   - 価格はコードに持たない。StoreKit の `priceString` だけを表示する（Pro+ の価格は Human の決定前・H-P1）
 *   - 商品が取れない（未登録・取得失敗・購入できない環境）時は購入ボタンを無効にし、理由を分けて案内する。存在しない商品を
 *     買えるように見せない
 *   - 無料体験の文言は StoreKit の introPrice があった時だけ出す（体験の有無は H-7 で未決定）
 *   - 今の Build で使えない機能（AI 翻訳が中継の未接続で動かない等）を「利用可」と書かない
 *   - 月額⇔年額（Crossgrade）の購入は、購入後も Pro+ のままなので `success` になる。これを「Pro+ が有効になりました」と
 *     見せない（切り替わりは次回の更新日から）
 *   - 表示の文は、呼び出し側が渡す翻訳関数 `t`（GX-07）で作る。ここは `useT`・`getT` を呼ばない（純粋なまま・型だけ import する）
 */
import type { MessageKey, TypedTranslator } from '@/i18n';

export type PaidTierLike = 'pro' | 'pro_plus';
export type TierLike = 'free' | PaidTierLike;
export type PeriodLike = 'monthly' | 'annual';

// ── 商品の取得状態 ──

export type OfferingLoadState = 'idle' | 'loading' | 'loaded' | 'failed';

export type ProPlusAvailability =
  /** 購入できない環境（iOS以外・RevenueCat の鍵が Build に無い） */
  | 'store_unavailable'
  /** 読み込み中 */
  | 'loading'
  /** 通信の失敗など。再取得できる */
  | 'fetch_failed'
  /** Offering・商品が無い（ASC・RevenueCat で未登録）。準備中として案内する */
  | 'not_registered'
  /** 少なくとも月額・年額の一方を買える */
  | 'ready';

export function resolveProPlusAvailability(input: {
  isConfigured: boolean;
  isInitialized: boolean;
  loadState: OfferingLoadState;
  hasMonthly: boolean;
  hasAnnual: boolean;
}): ProPlusAvailability {
  if (!input.isInitialized) return 'loading';
  if (!input.isConfigured) return 'store_unavailable';
  if (input.loadState === 'idle' || input.loadState === 'loading') return 'loading';
  if (input.loadState === 'failed') return 'fetch_failed';
  return input.hasMonthly || input.hasAnnual ? 'ready' : 'not_registered';
}

export function availabilityMessage(a: ProPlusAvailability, t: TypedTranslator): string | null {
  switch (a) {
    case 'store_unavailable':
      return t('proplus.avail.storeUnavailable');
    case 'loading':
      return null;
    case 'fetch_failed':
      return t('proplus.avail.fetchFailed');
    case 'not_registered':
      return t('proplus.avail.notRegistered');
    default:
      return null;
  }
}

// ── プランの選択と購入ボタン ──

/** 選んだ期間の商品が無ければ、ある方へ寄せる（年額を先に見る＝既存の Pro の購入画面と同じ並び） */
export function effectivePeriod(selected: PeriodLike, has: { monthly: boolean; annual: boolean }): PeriodLike {
  if (has[selected]) return selected;
  if (has.annual) return 'annual';
  if (has.monthly) return 'monthly';
  return selected;
}

/** `plan-change-core.ts` の `classifyPlanChange` の結果（ここでは値だけを受け取る） */
export type PlanChangeLike = {
  kind: 'new' | 'upgrade' | 'downgrade' | 'crossgrade' | 'same' | 'unknown';
  timing: 'immediate' | 'next_renewal' | 'none';
};

export type PlanAction = {
  /** purchase＝購入の処理へ／manage＝App Storeのサブスクリプション管理へ／none＝押せない */
  kind: 'purchase' | 'manage' | 'none';
  label: string;
  /** 押す前に見せる切り替わりの説明 */
  note: string | null;
  disabled: boolean;
};

/**
 * 選んだ Pro+ の商品に対する購入ボタン。
 * @param price 例「¥980」（StoreKit の表示値。期間は付けない）。商品が無ければ null。「/月」「/年」は期間（`period`）から、文全体の訳で付く
 */
export function planActionFor(
  input: { change: PlanChangeLike; availability: ProPlusAvailability; price: string | null; period: PeriodLike; purchasing: boolean },
  t: TypedTranslator,
): PlanAction {
  const { change, availability, price, period } = input;
  if (change.kind === 'same') return { kind: 'none', label: t('proplus.action.same'), note: null, disabled: true };
  if (change.kind === 'unknown' || change.kind === 'downgrade') {
    return {
      kind: 'manage',
      label: t('pro.manage.button'),
      note: change.kind === 'downgrade' ? t('proplus.action.note.downgrade') : t('proplus.action.note.unknown'),
      disabled: false,
    };
  }
  if (availability === 'loading') return { kind: 'none', label: t('purchaseConfirm.loading'), note: null, disabled: true };
  if (availability !== 'ready' || price === null) return { kind: 'none', label: availability === 'not_registered' ? t('proplusPlans.badge.preparing') : t('purchaseConfirm.buy.unavailable'), note: null, disabled: true };

  const note =
    change.kind === 'upgrade'
      ? t('proplus.action.note.upgrade')
      : change.kind === 'crossgrade'
        ? t('proplus.action.note.crossgrade')
        : null;
  const annual = period === 'annual';
  const label =
    change.kind === 'upgrade'
      ? t(annual ? 'proplus.action.label.upgrade.annual' : 'proplus.action.label.upgrade.monthly', { price })
      : change.kind === 'crossgrade'
        ? t(annual ? 'proplus.action.label.change.annual' : 'proplus.action.label.change.monthly', { price })
        : t(annual ? 'purchaseConfirm.buy.annual' : 'purchaseConfirm.buy.monthly', { price });
  return { kind: 'purchase', label, note, disabled: input.purchasing };
}

// ── 購入・復元の結果 ──

export type PurchaseStatusLike = 'success' | 'cancelled' | 'entitlement_missing' | 'error';

export type ResultMessage = {
  title: string;
  body: string;
  /** complete＝購入の完了として見せる／restore＝復元へ案内する／info＝知らせるだけ */
  tone: 'complete' | 'restore' | 'info';
};

/** 購入の結果の文言。キャンセルは何も出さない（null） */
export function describePurchaseResult(status: PurchaseStatusLike, change: PlanChangeLike, t: TypedTranslator): ResultMessage | null {
  switch (status) {
    case 'cancelled':
      return null;
    case 'success':
      if (change.kind === 'crossgrade') {
        return { title: t('proplus.result.crossgrade.title'), body: t('proplus.result.crossgrade.body'), tone: 'info' };
      }
      return {
        title: t('proplus.result.success.title'),
        body: t('proplus.result.success.body'),
        tone: 'complete',
      };
    case 'entitlement_missing':
      return {
        title: t('proplus.result.missing.title'),
        body: t('proplus.result.missing.body'),
        tone: 'restore',
      };
    default:
      return {
        title: t('purchaseConfirm.alert.failed.title'),
        body: t('proplus.result.failed.body'),
        tone: 'restore',
      };
  }
}

/** 復元の結果の文言。`tierAfter` は復元後の CustomerInfo から求めたプラン（取得できなければ null） */
export function describeRestoreResult(status: 'success' | 'error', tierAfter: TierLike | null, t: TypedTranslator): ResultMessage {
  if (status !== 'success' || tierAfter === null) {
    return { title: t('purchaseRestore.alert.checkFailed.title'), body: t('proplus.restore.checkFailed.body'), tone: 'info' };
  }
  if (tierAfter === 'pro_plus') return { title: t('proplus.restore.proPlus.title'), body: t('proplus.restore.proPlus.body'), tone: 'complete' };
  if (tierAfter === 'pro') {
    return { title: t('proplus.restore.pro.title'), body: t('proplus.restore.pro.body'), tone: 'info' };
  }
  return { title: t('purchaseRestore.alert.notFound.title'), body: t('purchaseRestore.alert.notFound.body'), tone: 'info' };
}

// ── 表示 ──

export function tierLabel(tier: TierLike, t: TypedTranslator): string {
  return tier === 'pro_plus' ? 'Pro+' : tier === 'pro' ? 'Pro' : t('proplusPlans.head.free');
}

/** 契約中の表示に出す期間。商品のプランが契約のプランと違う・不明の時は出さない（Pro+ の権利に Pro の商品の期間を付けない） */
export function contractPeriod(planTier: TierLike, productTier: TierLike | null, productPeriod: PeriodLike | null): PeriodLike | null {
  return productTier === planTier ? productPeriod : null;
}

export function periodLabel(period: PeriodLike | null, t: TypedTranslator): string | null {
  return period === 'monthly' ? t('plan.period.monthly') : period === 'annual' ? t('plan.period.annual') : null;
}

/**
 * StoreKit の introPrice（無料体験・お試し価格）。無ければ null。体験の有無は ASC の設定で決まり、コードでは決めない。
 * 体験は1グループ1人1回で、以前に使った人は対象外になる。ここでは対象かどうかを確かめないので、「必ず無料」とは書かず、
 * 対象かどうかは App Store の購入確認画面に出ると書く（2026-11-25 独立検収 S8）
 */
export type IntroPriceLike = { price: number; priceString: string; periodUnit: string; periodNumberOfUnits: number; cycles: number } | null | undefined;

/** StoreKit の期間の単位 → 期間（「7日」「3か月」）の文のキー。ここに無い単位は体験の文言を出さない */
const UNIT_KEY: Partial<Record<string, MessageKey>> = {
  DAY: 'proplus.intro.span.day',
  WEEK: 'proplus.intro.span.week',
  MONTH: 'proplus.intro.span.month',
  YEAR: 'proplus.intro.span.year',
};

export function describeIntroOffer(intro: IntroPriceLike, t: TypedTranslator): string | null {
  if (!intro || !Number.isFinite(intro.periodNumberOfUnits) || intro.periodNumberOfUnits <= 0) return null;
  const unitKey = Object.hasOwn(UNIT_KEY, intro.periodUnit) ? UNIT_KEY[intro.periodUnit] : undefined;
  if (!unitKey) return null;
  const cycles = Math.max(1, intro.cycles || 1);
  const span = t(unitKey, { count: intro.periodNumberOfUnits * cycles });
  const note = t('proplus.intro.note');
  if (intro.price === 0) return t('proplus.intro.free', { span, note });
  // PP-Q2（2026-12-01）：RevenueCat の `price` は1回の請求期間の価格、`cycles` は割引が続く請求の回数
  // （react-native-purchases の PurchasesIntroPrice）。2回以上なら「期間ごとに price」と書く
  // （以前は「最初の3か月が¥120」＝総額¥120と読めたが、実際は¥120×3回の請求）
  if (cycles > 1) {
    const period = t(unitKey, { count: intro.periodNumberOfUnits });
    return t('proplus.intro.paidPerPeriod', { span, period, price: intro.priceString, note });
  }
  return t('proplus.intro.paid', { span, price: intro.priceString, note });
}

export type ComparisonRow = { label: string; free: string; pro: string; proPlus: string };

/** 地図・予定・AI のほかの Pro+ の機能（質問票 78-3）。名前は画面の題と同じキー */
const PLUS_TOOLS = [
  { key: 'notes', label: 'proplus.notes.title', sub: 'proplus.feature.notes.sub' },
  { key: 'packing', label: 'proplus.lists.packing.title', sub: 'proplus.feature.packing.sub' },
  { key: 'shopping', label: 'proplus.lists.shopping.title', sub: 'proplus.feature.shopping.sub' },
  { key: 'reminders', label: 'proplus.reminders.title', sub: 'proplus.feature.reminders.sub' },
  { key: 'attachments', label: 'proplus.attachments.title', sub: 'proplus.feature.attachments.sub' },
  { key: 'search', label: 'proplus.search.title', sub: 'proplus.feature.search.sub' },
] as const;

/**
 * 3プランの比較。`aiStatus` が null の時は AI の行を出さない。`aiLabel` は AI の行の名前（どちらも `shownProPlusFeatures` が決める）。数値は `FREE_LIMITS`（`config/limits.ts`）を呼び出し側から渡す。
 * AI翻訳の Pro+ の欄は `aiStatus`（`proPlusFeatures` の AI テキストと音声の弱い方＝`weakerStatus`）から作る：提供できる時だけ「○」、それ以外は
 * 「準備中」（以前は常に「○」で、同じ画面の機能一覧の「準備中」と食い違っていた・2026-12-02 Pro+ の総点検）
 */
export function planComparison(
  limits: { saves: number; trips: number },
  t: TypedTranslator,
  aiStatus: FeatureStatus | null,
  aiLabel: string = t('proplus.compare.aiTranslate'),
): ComparisonRow[] {
  const unlimited = t('plan.value.unlimited');
  const multiple = t('proplus.compare.multiple');
  return [
    { label: t('plan.feature.saves'), free: t('proplus.compare.savesPerTrip', { limit: limits.saves }), pro: unlimited, proPlus: unlimited },
    { label: t('proplus.compare.recordingTrips'), free: t('proplus.compare.tripsCount', { count: limits.trips }), pro: multiple, proPlus: multiple },
    { label: t('proplus.compare.categoryCsv'), free: '—', pro: '○', proPlus: '○' },
    { label: t('proplus.feature.map.title'), free: '—', pro: '—', proPlus: '○' },
    { label: t('proplus.feature.schedule.title'), free: '—', pro: '—', proPlus: '○' },
    ...PLUS_TOOLS.map((f) => ({ label: t(f.label), free: '—', pro: '—', proPlus: '○' })),
    ...(aiStatus === null ? [] : [{ label: aiLabel, free: '—', pro: '—', proPlus: aiStatus === 'available' ? '○' : t('proplusPlans.badge.preparing') }]),
  ];
}

/**
 * 機能の状態。
 * - available：この Build で使える
 * - preparing：まだ提供していない（中継の未設定・音声の取り込みの未確認など）
 * - devMock：開発の Build の模擬の中継でだけ画面を試せる（翻訳ではない・通信しない）。利用者に提供できる状態ではない
 */
export type FeatureStatus = 'available' | 'preparing' | 'devMock';
/** 機能の鍵。行き先や行の有無は、並びの番号でなく鍵で引く（公開用の Build では準備中の行が抜ける） */
export type ProPlusFeatureKey = 'map' | 'schedule' | (typeof PLUS_TOOLS)[number]['key'] | 'aiText' | 'aiVoice';
export type ProPlusFeature = { key: ProPlusFeatureKey; label: string; sub: string; status: FeatureStatus };

/** 2つの状態の弱い方（使える ＞ 開発用の模擬 ＞ 準備中）。どちらかが使えなければ「使える」にしない */
export function weakerStatus(a: FeatureStatus, b: FeatureStatus): FeatureStatus {
  const rank: Record<FeatureStatus, number> = { available: 2, devMock: 1, preparing: 0 };
  return rank[a] <= rank[b] ? a : b;
}

/**
 * Pro+ で増える機能と、今の Build で使えるか。AI 翻訳は中継（`config/ai-gateway.ts`）が設定されるまで「準備中」
 * （開発の Build で模擬の中継を使う時は「開発用の模擬」）。リアルタイム音声は端末の音声の取り込み・再生を実機で確かめるまで
 * 「準備中」（開発の Build では模擬で試せる）
 */
export function proPlusFeatures(
  input: { aiGatewayConfigured: boolean; voiceReady: boolean; devMockGateway?: boolean },
  t: TypedTranslator,
): ProPlusFeature[] {
  const mock = input.devMockGateway === true && !input.aiGatewayConfigured;
  const text: FeatureStatus = input.aiGatewayConfigured ? 'available' : mock ? 'devMock' : 'preparing';
  const voice: FeatureStatus = input.aiGatewayConfigured && input.voiceReady ? 'available' : mock ? 'devMock' : 'preparing';
  return [
    { key: 'map', label: t('proplus.feature.map.title'), sub: t('proplus.feature.map.sub'), status: 'available' },
    { key: 'schedule', label: t('proplus.feature.schedule.title'), sub: t('proplus.feature.schedule.sub'), status: 'available' },
    ...PLUS_TOOLS.map((f) => ({ key: f.key, label: t(f.label), sub: t(f.sub), status: 'available' as const })),
    { key: 'aiText', label: t('proplus.feature.aiText.title'), sub: t('proplus.feature.aiText.sub'), status: text },
    { key: 'aiVoice', label: t('proplus.feature.aiVoice.title'), sub: t('proplus.feature.aiVoice.sub'), status: voice },
  ];
}

/**
 * 今の Build の画面に出す Pro+ の機能と、比較表の AI の行（H-R2：未完成の入口を公開版に出さない）。
 * 公開用の Build（開発でも検証用でもない）では「準備中」の機能を行ごと出さない。開発用と検証用の Build は全部出す。
 * `ai`（比較表の行）は出す AI の機能の弱い方で、1つも出さなければ null。片方だけ出す時は、その機能の名前を行の名前にする
 * （「AI翻訳　○」だと、出していない音声も使えると読めるため）
 * `hasVoice`＝AI の音声翻訳を出すか。偽なら AI翻訳の画面の音声の節と音声の残りを出さず、機能の名前で呼ぶ所（設定の行・その画面の題）は「AIテキスト翻訳」にする。
 * プラン画面の注記2つ（`quotaNote`・`regionNote`）は機能が付くという主張でなく条件の文なので、「AI翻訳」のままにする
 * 説明の文の出し分けもここで決める：`hasAi`＝AI の機能を1つでも出す／`hasPreparing`＝使えない（準備中・開発用の模擬）行を1つでも出す
 */
export function shownProPlusFeatures(
  features: ProPlusFeature[],
  build: { devPreview: boolean; qa: boolean },
  t: TypedTranslator,
): { features: ProPlusFeature[]; ai: { label: string; status: FeatureStatus } | null; hasAi: boolean; hasVoice: boolean; hasPreparing: boolean } {
  const publicBuild = !build.devPreview && !build.qa;
  const shown = publicBuild ? features.filter((f) => f.status !== 'preparing') : features;
  const ai = shown.filter((f) => f.key === 'aiText' || f.key === 'aiVoice');
  // 開発用の模擬も数える（比較表に「準備中」と出るため）
  const hasPreparing = shown.some((f) => f.status !== 'available');
  const hasVoice = ai.some((f) => f.key === 'aiVoice');
  if (ai.length === 0) return { features: shown, ai: null, hasAi: false, hasVoice, hasPreparing };
  const label = ai.length === 1 ? ai[0].label : t('proplus.compare.aiTranslate');
  return { features: shown, ai: { label, status: ai.map((f) => f.status).reduce(weakerStatus) }, hasAi: true, hasVoice, hasPreparing };
}
