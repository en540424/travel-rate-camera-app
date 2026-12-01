import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import type { CustomerInfo, PurchasesPackage } from 'react-native-purchases';

import {
  REVENUECAT_ANNUAL_PRODUCT_ID,
  REVENUECAT_ENTITLEMENT_ID,
  REVENUECAT_MONTHLY_PRODUCT_ID,
  REVENUECAT_PRO_PLUS_ANNUAL_PRODUCT_ID,
  REVENUECAT_PRO_PLUS_ENTITLEMENT_ID,
  REVENUECAT_PRO_PLUS_MONTHLY_PRODUCT_ID,
} from '@/config/revenuecat';
import { identifyPlanProduct, purchaseTargetTier, type PlanProductCatalog } from '@/lib/plan-change-core';
import {
  addCustomerInfoListener,
  configureRevenueCat,
  fetchCustomerInfo,
  fetchDefaultOffering,
  fetchProPlusOffering,
  isRevenueCatConfigured,
  purchasePackage as purchasePackageOnDevice,
  removeCustomerInfoListener,
  restorePurchases as restorePurchasesOnDevice,
} from '@/lib/revenuecat';
import type { PurchaseOutcome, RestoreOutcome } from '@/lib/revenuecat';
import { DEV_PLAN_SWITCH_ALLOWED, useDevPlanOverride } from '@/lib/dev-plan-override';
import { effectivePlanTier } from '@/lib/dev-plan-override-core';
import { hasProAccess, isTierAtLeast, type PlanTier } from '@/lib/plan-tier-core';
import { diagnosePurchaseSetup } from '@/lib/revenuecat-package-core';
import { usePurchasesStore } from '@/stores/purchases-store';

/** 4つの商品のProduct ID（Pro+は暫定・未登録。`config/revenuecat.ts`） */
const PLAN_PRODUCT_CATALOG: PlanProductCatalog = {
  proMonthly: REVENUECAT_MONTHLY_PRODUCT_ID,
  proAnnual: REVENUECAT_ANNUAL_PRODUCT_ID,
  proPlusMonthly: REVENUECAT_PRO_PLUS_MONTHLY_PRODUCT_ID,
  proPlusAnnual: REVENUECAT_PRO_PLUS_ANNUAL_PRODUCT_ID,
};

/**
 * 価格が出ない原因を次回Buildで切り分けるための診断ログ。
 *
 * 出すのは**件数とidentifierだけ**。APIキー・レシート・ユーザー識別子・
 * CustomerInfoの中身は一切出さない（identifierはApp Store Connect上の公開値）。
 * `console.warn`で出すのは、Preview Build（release JS）でもXcode/Consoleから拾えるようにするため。
 */
function logPurchaseDiagnostics(): void {
  const state = usePurchasesStore.getState();
  const diagnosis = diagnosePurchaseSetup({
    isConfigured: state.isConfigured,
    offering: state.offering,
    monthlyResolved: state.monthlyPackage != null,
    annualResolved: state.annualPackage != null,
  });
  const packages = state.offering?.availablePackages ?? [];
  console.warn(
    '[PurchaseDiag]',
    JSON.stringify({
      diagnosis,
      configured: state.isConfigured,
      // どれが欠けているかを一目で切り分けるための最小情報
      offeringId: state.offering?.identifier ?? null,
      packageCount: packages.length,
      packageIds: packages.map((p) => p.identifier),
      packageTypes: packages.map((p) => p.packageType),
      productIds: packages.map((p) => p.product?.identifier ?? null),
      monthlyResolved: state.monthlyPackage != null,
      annualResolved: state.annualPackage != null,
    }),
  );
}

/**
 * Offeringの取得を1本に束ねる（重複要求の防止）。
 *
 * 起動時・画面mount時・フォアグラウンド復帰時から同時に呼ばれても、実行中の要求があれば
 * それを共有し、SDKへ二重に問い合わせない。取得できたかどうかに関わらず要求は1回で終わる
 * （無限retryはしない。再試行は次のトリガー＝画面再入場・復帰・「再試行」操作でのみ起きる）。
 * `fetchDefaultOffering()`はOffering未定義のとき**nullを正常値として返す**ため、
 * 「nullだから失敗」とみなしてループさせない。
 */
let offeringsRequest: Promise<void> | null = null;

function loadOfferingsOnce(): Promise<void> {
  if (offeringsRequest) return offeringsRequest;
  offeringsRequest = (async () => {
    try {
      const offering = await fetchDefaultOffering();
      usePurchasesStore.getState().setOffering(offering);
    } catch {
      // 価格未取得のまま。購入画面は「価格情報を取得できませんでした」＋再試行で扱う。
      // CustomerInfo（Pro権利）とは独立した失敗なので、storeのerror（プラン確認失敗）には流さない。
    } finally {
      offeringsRequest = null;
    }
  })();
  return offeringsRequest;
}

/**
 * Pro+専用のOffering（`pro_plus`）の取得を1本に束ねる。Pro+の購入画面を開いた時と、再取得の操作でだけ呼ぶ
 * （起動時・フォアグラウンド復帰では呼ばない＝Free・Proの利用者の通信と挙動を増やさない）。
 * 取得の失敗（`failed`）とOffering未作成（`loaded`でnull＝準備中）を分ける。無限retryはしない。
 */
let proPlusOfferingRequest: Promise<void> | null = null;

function loadProPlusOfferingOnce(): Promise<void> {
  if (proPlusOfferingRequest) return proPlusOfferingRequest;
  usePurchasesStore.getState().setProPlusOfferingState('loading');
  proPlusOfferingRequest = (async () => {
    try {
      const offering = await fetchProPlusOffering();
      usePurchasesStore.getState().setProPlusOffering(offering);
    } catch {
      usePurchasesStore.getState().setProPlusOfferingState('failed');
    } finally {
      proPlusOfferingRequest = null;
    }
  })();
  return proPlusOfferingRequest;
}

/**
 * Pro+の購入画面用：Pro+の商品の取得状態と、Pro+の月額・年額のPackage。画面のmountごとに1回だけ読み、
 * 以後は利用者の「再取得」でだけ読み直す。
 */
export function useProPlusOffering() {
  const isConfigured = usePurchasesStore((s) => s.isConfigured);
  const isInitialized = usePurchasesStore((s) => s.isInitialized);
  const state = usePurchasesStore((s) => s.proPlusOfferingState);
  const monthly = usePurchasesStore((s) => s.proPlusMonthlyPackage);
  const annual = usePurchasesStore((s) => s.proPlusAnnualPackage);
  const attemptedRef = useRef(false);

  useEffect(() => {
    if (!isConfigured || !isInitialized || attemptedRef.current) return;
    attemptedRef.current = true;
    void loadProPlusOfferingOnce();
  }, [isConfigured, isInitialized]);

  const refresh = useCallback(async () => {
    if (!usePurchasesStore.getState().isConfigured) return;
    await loadProPlusOfferingOnce();
  }, []);

  return { isConfigured, isInitialized, state, monthly, annual, refresh };
}

/**
 * アプリ起動時に1回だけ呼び出す初期化hook。RootLayoutなど単一の場所からのみ呼ぶこと。
 * RevenueCat通信の完了を待たずに呼び出し元の描画をブロックしない（非同期・fire-and-forget）。
 */
export function usePurchasesInit(): void {
  useEffect(() => {
    let mounted = true;
    const listener = (info: CustomerInfo) => {
      if (mounted) usePurchasesStore.getState().setCustomerInfo(info);
    };

    async function init() {
      const configured = configureRevenueCat();
      usePurchasesStore.getState().setConfigured(configured);

      if (!configured) {
        usePurchasesStore.getState().setInitialized(true);
        // ここで止まる＝iOS以外か、EXPO_PUBLIC_REVENUECAT_IOS_KEYがBuildへ埋まっていない。
        // 前者はWeb/Android、後者はEAS環境変数の未設定が原因になる。
        logPurchaseDiagnostics();
        return;
      }

      usePurchasesStore.getState().setLoading(true);
      addCustomerInfoListener(listener);

      // CustomerInfo（Pro権利）とOffering（価格）は独立して反映する。
      // 片方の失敗でもう片方の成功結果を捨てない（旧Promise.allでは一方の失敗で両方未反映になっていた）。
      // Offeringの失敗は価格未取得として画面側で扱い、Pro権利の確認失敗（error）とは区別する。
      const [customerInfoResult] = await Promise.allSettled([
        fetchCustomerInfo(),
        loadOfferingsOnce(),
      ]);
      if (!mounted) return;
      if (customerInfoResult.status === 'fulfilled') {
        usePurchasesStore.getState().setCustomerInfo(customerInfoResult.value);
        usePurchasesStore.getState().setError(null);
      } else {
        // RevenueCat通信失敗時も無料機能を止めない。詳細はユーザー画面・ログへ露出しない。
        usePurchasesStore.getState().setError('revenuecat_init_failed');
      }
      usePurchasesStore.getState().setLoading(false);
      usePurchasesStore.getState().setInitialized(true);
      logPurchaseDiagnostics();
    }

    init();

    return () => {
      mounted = false;
      removeCustomerInfoListener(listener);
    };
  }, []);

  // アプリがバックグラウンドから復帰した時にCustomerInfoを再取得する。
  // 他端末での購入・解約・期限切れなどをできるだけ早く反映するため。
  // オフライン時はSDK側の端末内キャッシュがそのまま返る（ここでは独自キャッシュを持たない）。
  useEffect(() => {
    const appState = { current: AppState.currentState };
    const subscription = AppState.addEventListener('change', (next: AppStateStatus) => {
      const cameToForeground = appState.current.match(/inactive|background/) && next === 'active';
      appState.current = next;
      if (!cameToForeground) return;
      if (!isRevenueCatConfigured()) return;
      fetchCustomerInfo()
        .then((info) => usePurchasesStore.getState().setCustomerInfo(info))
        .catch(() => {
          /* オフライン等は無視。無料機能は継続利用可能なまま */
        });
      // offline起動→online復帰で価格が永久に「—」のままにならないよう、
      // Offering未取得のときだけ復帰ごとに1回だけ取り直す（取得済みなら触らない）。
      if (usePurchasesStore.getState().offering == null) void loadOfferingsOnce();
    });
    return () => subscription.remove();
  }, []);
}

/** Pro状態・Offering情報・購入/復元処理を画面から参照するためのhook。 */
export function usePurchases() {
  const state = usePurchasesStore();
  const [isPurchasing, setIsPurchasing] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);
  // 二重タップ防止用。setStateの非同期反映を待たず即座に判定するためrefでも保持する。
  const purchasingRef = useRef(false);
  const restoringRef = useRef(false);
  // Offering未取得のまま画面（購入画面等）へ入った時の取り直しは、mountごとに1回だけ。
  // `offering == null`はOffering未定義の正常値でもあり得るため、依存配列で追いかけてループさせない。
  const offeringsAttemptedRef = useRef(false);

  const { isConfigured, isInitialized, offering } = state;
  useEffect(() => {
    if (!isConfigured || !isInitialized || offering != null) return;
    if (offeringsAttemptedRef.current) return;
    offeringsAttemptedRef.current = true;
    void loadOfferingsOnce();
  }, [isConfigured, isInitialized, offering]);

  const refreshCustomerInfo = useCallback(async () => {
    if (!usePurchasesStore.getState().isConfigured) return;
    try {
      const info = await fetchCustomerInfo();
      usePurchasesStore.getState().setCustomerInfo(info);
      usePurchasesStore.getState().setError(null);
    } catch {
      usePurchasesStore.getState().setError('revenuecat_refresh_customer_info_failed');
    }
  }, []);

  /** 価格情報（Offering）の取り直し。購入画面の「再取得」など明示操作から呼ぶ。実行中なら相乗りする */
  const refreshOfferings = useCallback(async () => {
    if (!usePurchasesStore.getState().isConfigured) return;
    await loadOfferingsOnce();
  }, []);

  const purchase = useCallback(async (pkg: PurchasesPackage): Promise<PurchaseOutcome> => {
    if (purchasingRef.current) return { status: 'error' };
    if (!usePurchasesStore.getState().isConfigured) return { status: 'error' };
    purchasingRef.current = true;
    setIsPurchasing(true);
    try {
      // 購入前の契約プランと、この商品のプランを渡す（例外後の救済で既存の契約を今回の成功と誤認しないため）。
      // 目標は商品から決める：Pro+の商品ならpro_plus、Proの商品（と知らない商品）はpro＝従来と同じ判定
      const outcome = await purchasePackageOnDevice(pkg, {
        tierBefore: usePurchasesStore.getState().planTier,
        targetTier: purchaseTargetTier(pkg.product?.identifier, PLAN_PRODUCT_CATALOG),
      });
      if (outcome.status === 'success') {
        usePurchasesStore.getState().setCustomerInfo(outcome.customerInfo);
        usePurchasesStore.getState().setError(null);
      } else if (outcome.status === 'entitlement_missing' && outcome.customerInfo) {
        // 最新のCustomerInfo（pro無効）は反映しておく。Pro開放はしない
        usePurchasesStore.getState().setCustomerInfo(outcome.customerInfo);
      }
      return outcome;
    } finally {
      purchasingRef.current = false;
      setIsPurchasing(false);
    }
  }, []);

  const restore = useCallback(async (): Promise<RestoreOutcome> => {
    if (restoringRef.current) return { status: 'error' };
    if (!usePurchasesStore.getState().isConfigured) return { status: 'error' };
    restoringRef.current = true;
    setIsRestoring(true);
    try {
      const outcome = await restorePurchasesOnDevice();
      if (outcome.status === 'success') {
        usePurchasesStore.getState().setCustomerInfo(outcome.customerInfo);
        usePurchasesStore.getState().setError(null);
      }
      return outcome;
    } finally {
      restoringRef.current = false;
      setIsRestoring(false);
    }
  }, []);

  return { ...state, isPurchasing, isRestoring, refreshCustomerInfo, refreshOfferings, purchase, restore };
}

/**
 * Pro以上（Pro・Pro+）の権利の有無だけを参照する軽量セレクタ。正本はRevenueCatのCustomerInfo。
 * Pro+はProを包含するため、従来Pro限定だった機能はPro+でも使える（判定は`lib/plan-tier-core.ts`）。
 */
export function useIsPro(): boolean {
  const isPro = usePurchasesStore((s) => s.isPro);
  const tier = usePurchasesStore((s) => s.planTier);
  const devOverride = useDevPlanOverride();
  // DEV版のプランの切り替え（DEV旅レートの開発の Build だけ）。選んでいない・本番では本物の isPro をそのまま返す
  return devOverride == null ? isPro : hasProAccess(effectivePlanTier(tier, devOverride, DEV_PLAN_SWITCH_ALLOWED));
}

/**
 * 現在の契約プラン（free / pro / pro_plus）。**本物の契約**（DEV版のプランの切り替えは反映しない）。
 * 購入・プラン変更の画面（`proplus/plans.tsx`）と「現在のプラン」の表示が使う。機能の制限には `useHasTier`・`useIsPro` を使う
 */
export function usePlanTier(): PlanTier {
  return usePurchasesStore((s) => s.planTier);
}

/** 機能の制限：プランが`required`以上か。例：`useHasTier('pro_plus')`。DEV版のプランの切り替えを反映する（本番は本物の契約） */
export function useHasTier(required: PlanTier): boolean {
  const tier = usePurchasesStore((s) => s.planTier);
  const devOverride = useDevPlanOverride();
  return isTierAtLeast(effectivePlanTier(tier, devOverride, DEV_PLAN_SWITCH_ALLOWED), required);
}

export interface ProPlanDetails {
  /** Product IDから確実に判定できた場合のみ 'monthly' / 'annual'。判定できなければnull（推測しない）。 */
  planPeriod: 'monthly' | 'annual' | null;
  /** 契約中の商品のプラン（'pro' / 'pro_plus'）。Product IDから確実に判定できた場合のみ。判定できなければnull */
  productTier: 'pro' | 'pro_plus' | null;
  /** 契約中の商品の期間（Pro・Pro+のどちらでも）。Product IDから確実に判定できた場合のみ */
  productPeriod: 'monthly' | 'annual' | null;
  /** pro Entitlementの有効期限（ISO8601）。買い切り等でnullの場合あり。 */
  expirationDate: string | null;
  /** 自動更新されるか。CustomerInfoから取得できない場合はnull。 */
  willRenew: boolean | null;
  /** iOSの正規サブスクリプション管理画面URL。RevenueCatが返せない場合はnull（呼び出し側でフォールバックURLを使う）。 */
  managementURL: string | null;
}

/**
 * 現在のPro契約の詳細（月額/年額・有効期限・自動更新・管理URL）をCustomerInfoからのみ導出するセレクタ。
 * ローカルの推測や「最後に選んだプラン」は使わない。確実に判定できない項目はnullを返す。
 */
export function useProPlanDetails(): ProPlanDetails {
  const customerInfo = usePurchasesStore((s) => s.customerInfo);
  const planTier = usePurchasesStore((s) => s.planTier);
  const active = customerInfo?.entitlements.active;
  // Pro+の契約中はPro+のEntitlementを読む（Pro+の商品が`pro_plus`だけに紐付いていても期限・自動更新が欠けないように）。
  // `pro_plus`がどの商品にも紐付いていない現時点では、従来どおり`pro`だけを読むのと同じ結果になる
  const entitlement =
    (planTier === 'pro_plus' ? active?.[REVENUECAT_PRO_PLUS_ENTITLEMENT_ID] : undefined) ??
    active?.[REVENUECAT_ENTITLEMENT_ID] ??
    null;
  const product = identifyPlanProduct(entitlement?.productIdentifier ?? null, PLAN_PRODUCT_CATALOG);

  return {
    // 既存の画面（pro.tsx・CurrentPlanCard）は「Proの月額/年額」として表示するので、Proの商品の時だけ返す（従来どおり）。
    // Pro+の商品の期間は`productPeriod`＋`productTier`で読む（Pro+の表示を作る時に使う）
    planPeriod: product?.tier === 'pro' ? product.period : null,
    productTier: product?.tier ?? null,
    productPeriod: product?.period ?? null,
    expirationDate: entitlement?.expirationDate ?? null,
    willRenew: entitlement?.willRenew ?? null,
    managementURL: customerInfo?.managementURL ?? null,
  };
}
