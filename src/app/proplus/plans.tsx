/**
 * プランの画面（3プランの比較・月額／年額・アップグレード・購入・復元・現在の契約）。`/pro`（Pro+ の公開の門が開の時）と `/proplus/plans` が同じ部品を出す。
 *
 * - 公開フラグが無効（本番の既定）なら、どのプランでもこの画面は出ない（`/proplus/plans` は `proplus/_layout.tsx` が戻し、`/pro` は Pro だけの画面を出す）
 * - 契約が無いと言い切れる人にだけ、Pro の購入の道（今の `/purchase-confirm`）も出す
 * - 価格は StoreKit の表示値だけ（コードに持たない）。Pro+ の商品が取れない時は購入ボタンを無効にし、理由を分けて案内する
 * - 購入の成否は「Pro+ の Entitlement が付いたか」（`resolveTierPurchaseOutcome`）。付かなければ完了と見せない
 * - 「契約中か」は本物の CustomerInfo（`planTier`）で見る。development build の「契約を装う」（`DEV_PRO_PLUS_PREVIEW`）は使わない
 * - Pro の購入の画面（`purchase-confirm.tsx`）・復元画面は変えない
 * 状態と文言の判定は `lib/proplus/proplus-purchase-core.ts`（純粋関数・テストあり）。
 */
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Linking, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import type { PurchasesPackage } from 'react-native-purchases';

import { ColorIcon } from '@/components/domain/ColorIcon';
import { ThemedText } from '@/components/themed-text';
import { ErrorMessage, GhostButton, PrimaryButton, SecondaryButton } from '@/components/ui';
import { EXTERNAL_LINKS } from '@/config/external-links';
import { DEV_PRO_PLUS_PREVIEW, PRO_PLUS_QA, SHOW_AI_ASSISTANT, SHOW_ITINERARY_IMPORT } from '@/config/feature-flags';
import { DevPlanNotice } from '@/components/domain/DevPlanSection';
import { openTab } from '@/components/navigation/open-tab';
import { PlanComparisonTable, ProPlusFeatureList } from '@/components/proplus/plan-compare';
import { useProPlusFeatures, useProPlusSimulated, useRetryRights, useRightsState } from '@/hooks/use-proplus';
import { usePlanTier, useProPlanDetails, useProPlusOffering, usePurchases } from '@/hooks/use-purchases';
import { useT, type TypedTranslator } from '@/i18n';
import { classifyPlanChange, type PlanProduct } from '@/lib/plan-change-core';
import { getPlanTier } from '@/lib/plan-tier';
import {
  availabilityMessage,
  contractPeriod,
  describeIntroOffer,
  describePurchaseResult,
  describeRestoreResult,
  effectivePeriod,
  periodLabel,
  planActionFor,
  resolveProPlusAvailability,
  tierLabel,
  type PeriodLike,
  type ResultMessage,
} from '@/lib/proplus/proplus-purchase-core';
import { color, radius, settingIconColor, shadow } from '@/theme/tokens';
import { deviceOffsetMinutesAt, isoToLocalDateKey } from '@/utils/history-date-core';

async function openUrl(t: TypedTranslator, label: string, url: string) {
  try {
    if (!(await Linking.canOpenURL(url))) throw new Error('cannot open');
    await Linking.openURL(url);
  } catch {
    Alert.alert(t('plan.alert.openFailed.title'), t('proplusPlans.openFailed.body', { label }));
  }
}

export default function ProPlusPlansScreen() {
  const t = useT();
  // 機能の状態と比較表は共通の hook から（AI 翻訳は中継が無ければ「準備中」、開発の Build の模擬は「開発用の模擬」・比較表も同じ状態）
  const { features, comparison, hasAi, hasVoice, hasPreparing } = useProPlusFeatures();
  // 出していない機能は説明の文にも書かない（H-R2）。利用枠の残りは AI翻訳の画面が出す
  const featuresNote = hasPreparing ? t('proplusPlans.features.note') : hasAi ? t('proplusPlans.features.quotaNote') : null;
  // 旅程の読み取り・相談を出す Build では、地域の注記を AI の機能全体の言い方にする（開発・検証用の Build の出し方は各 hook と同じ）。
  // 公開用は、中継が在る時（`hasAi`）だけ。中継が無ければ AI は動かないので、注記も出さない
  const showsAiBeyondTranslation = DEV_PRO_PLUS_PREVIEW || PRO_PLUS_QA || (hasAi && (SHOW_ITINERARY_IMPORT || SHOW_AI_ASSISTANT));
  const regionNote = showsAiBeyondTranslation ? t('proplusPlans.features.regionNoteAll') : hasAi ? t('proplusPlans.features.regionNote') : null;
  const offering = useProPlusOffering();
  const { isPurchasing, isRestoring, purchase, restore } = usePurchases();
  const { busy: retrying, retry } = useRetryRights();
  const planTier = usePlanTier();
  const rights = useRightsState(); // 済むまでは契約中の人も Free に見えるので、現在の契約の札は確認中か失敗を言う
  const simulated = useProPlusSimulated();
  const details = useProPlanDetails();
  const currentPeriod = contractPeriod(planTier, details.productTier, details.productPeriod);
  const [selected, setSelected] = useState<PeriodLike>('annual');
  const [result, setResult] = useState<ResultMessage | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  // 期間の変更を受け付けた後は、次回の更新日まで同じ変更を重ねて押させない
  const [changeRequested, setChangeRequested] = useState(false);

  const availability = resolveProPlusAvailability({
    isConfigured: offering.isConfigured,
    isInitialized: offering.isInitialized,
    loadState: offering.state,
    hasMonthly: offering.monthly != null,
    hasAnnual: offering.annual != null,
  });
  const packages: Record<PeriodLike, PurchasesPackage | null> = { monthly: offering.monthly, annual: offering.annual };
  const period = effectivePeriod(selected, { monthly: packages.monthly != null, annual: packages.annual != null });
  const pkg = packages[period];

  const currentProduct: PlanProduct | null =
    details.productTier && details.productPeriod ? { tier: details.productTier, period: details.productPeriod } : null;
  const change = classifyPlanChange(planTier, currentProduct, { tier: 'pro_plus', period });
  // 購入と復元を同時に走らせない
  const action = planActionFor({ change, availability, price: pkg ? pkg.product.priceString : null, period, purchasing: isPurchasing || isRestoring || changeRequested }, t);
  const intro = pkg && planTier === 'free' ? describeIntroOffer(pkg.product.introPrice, t) : null;
  const message = availabilityMessage(availability, t);
  const manageUrl = details.managementURL ?? EXTERNAL_LINKS.appleSubscriptionManagement;
  const manageLabel = t('proplusPlans.manage.screenLabel');

  async function handleAction() {
    if (action.kind === 'manage') return openUrl(t, manageLabel, manageUrl);
    if (action.kind !== 'purchase' || !pkg) return;
    const changeAtPurchase = change; // 購入後に planTier が変わるので、購入前の種類で文言を決める
    const outcome = await purchase(pkg);
    const shown = describePurchaseResult(outcome.status, changeAtPurchase, t);
    if (!shown) return;
    if (shown.tone === 'restore') {
      Alert.alert(shown.title, shown.body, [
        { text: t('common.close'), style: 'cancel' },
        { text: t('plan.restore'), onPress: () => void handleRestore() },
      ]);
      return;
    }
    if (changeAtPurchase.kind === 'crossgrade' && outcome.status === 'success') setChangeRequested(true);
    setResult(shown);
  }

  async function handleRestore() {
    if (isPurchasing || isRestoring) return;
    const outcome = await restore();
    const shown = describeRestoreResult(outcome.status, outcome.status === 'success' ? getPlanTier(outcome.customerInfo) : null, t);
    if (shown.tone === 'complete') setResult(shown);
    else Alert.alert(shown.title, shown.body);
  }

  async function handleRefresh() {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await offering.refresh();
    } finally {
      setRefreshing(false);
    }
  }

  const expiration = details.expirationDate ? isoToLocalDateKey(details.expirationDate, deviceOffsetMinutesAt) : null;

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.scroll}>
        {PRO_PLUS_QA && <ThemedText style={styles.qa}>{t('proplusPlans.qa.build')}</ThemedText>}
        {simulated && (
          <ThemedText style={styles.qa}>{t('proplusPlans.qa.dev')}</ThemedText>
        )}
        <DevPlanNotice />

        {result && (
          <View style={[styles.resultCard, result.tone === 'complete' && styles.resultCardComplete]}>
            <ThemedText style={styles.resultTitle}>{result.title}</ThemedText>
            <ThemedText style={styles.resultBody}>{result.body}</ThemedText>
            {result.tone === 'complete' && <PrimaryButton title={t('proplusPlans.result.useFeatures')} onPress={() => openTab('/trip')} />}
          </View>
        )}

        <View style={styles.hero}>
          <View style={styles.tag}>
            <ThemedText style={styles.tagText}>PRO+</ThemedText>
          </View>
          <ThemedText style={styles.heroTitle}>{t('proplusPlans.hero.title')}</ThemedText>
          <ThemedText style={styles.heroBody}>{t(!hasAi ? 'proplusPlans.hero.bodyNoAi' : hasVoice ? 'proplusPlans.hero.body' : 'proplusPlans.hero.bodyTextOnly')}</ThemedText>
        </View>

        {/* 現在の契約（本物の CustomerInfo） */}
        {rights !== 'settled' ? (
          <View style={styles.currentCard}>
            <View style={styles.currentHead}>
              <ColorIcon name={{ ios: 'crown.fill', android: 'workspace_premium', web: 'workspace_premium' }} background={settingIconColor.plan} />
              <View style={styles.currentHeadText}>
                <ThemedText style={styles.currentTitle}>{t(rights === 'checking' || retrying ? 'currentPlan.checking' : 'currentPlan.failed.title')}</ThemedText>
              </View>
            </View>
            {rights === 'failed' && (
              <Pressable onPress={retry} disabled={retrying} hitSlop={{ top: 10, bottom: 10, left: 6, right: 6 }} accessibilityRole="button" accessibilityState={{ disabled: retrying, busy: retrying }}>
                <ThemedText style={styles.link}>{t('currentPlan.retry')}</ThemedText>
              </Pressable>
            )}
          </View>
        ) : (
          <View style={styles.currentCard}>
            <View style={styles.currentHead}>
              <ColorIcon name={{ ios: 'crown.fill', android: 'workspace_premium', web: 'workspace_premium' }} background={settingIconColor.plan} />
              <View style={styles.currentHeadText}>
                <ThemedText style={styles.currentTitle}>{t('proplusPlans.current.title', { plan: tierLabel(planTier, t) })}</ThemedText>
              </View>
            </View>
            {planTier !== 'free' && (
              <>
                {periodLabel(currentPeriod, t) && <ThemedText style={styles.currentBody}>{t('proplusPlans.current.period', { period: periodLabel(currentPeriod, t) ?? '' })}</ThemedText>}
                {expiration && (
                  <ThemedText style={styles.currentBody}>
                    {details.willRenew === true ? t('pro.contract.nextRenewal', { date: expiration }) : details.willRenew === false ? t('pro.contract.expiryAutoRenewOff', { date: expiration }) : t('pro.contract.expiry', { date: expiration })}
                  </ThemedText>
                )}
                <Pressable onPress={() => openUrl(t, manageLabel, manageUrl)} hitSlop={{ top: 10, bottom: 10, left: 6, right: 6 }} accessibilityRole="link">
                  <ThemedText style={styles.link}>{t('pro.manage.button')}</ThemedText>
                </Pressable>
              </>
            )}
          </View>
        )}

        {/* 3プランの比較 */}
        <ThemedText style={styles.sectionLabel}>{t('proplusPlans.section.compare')}</ThemedText>
        <PlanComparisonTable rows={comparison} />

        {/* Pro+ で増える機能（今の Build で使えるか） */}
        <ThemedText style={styles.sectionLabel}>{t('proplusPlans.section.features')}</ThemedText>
        <ProPlusFeatureList features={features} />
        {featuresNote != null && <ThemedText style={styles.note}>{featuresNote}</ThemedText>}
        {regionNote != null && <ThemedText style={styles.note}>{regionNote}</ThemedText>}

        {/* 月額・年額（StoreKit の価格） */}
        <View style={styles.toggle}>
          {(['annual', 'monthly'] as const).map((p) => (
            <Pressable
              key={p}
              onPress={() => setSelected(p)}
              disabled={!packages[p]}
              accessibilityRole="button"
              accessibilityState={{ selected: period === p, disabled: !packages[p] }}
              style={[styles.chip, period === p && styles.chipOn, !packages[p] && styles.chipOff]}>
              <ThemedText style={[styles.chipLabel, period === p && styles.chipLabelOn]}>{p === 'annual' ? t('plan.period.annual') : t('plan.period.monthly')}</ThemedText>
              <ThemedText style={[styles.chipSub, period === p && styles.chipLabelOn]}>{packages[p]?.product.priceString ?? '—'}</ThemedText>
            </Pressable>
          ))}
        </View>
        {period === 'annual' && pkg?.product.pricePerMonthString ? (
          <ThemedText style={styles.note}>{t('purchaseConfirm.perMonth', { price: pkg.product.pricePerMonthString })}</ThemedText>
        ) : null}
        {intro && <ThemedText style={styles.intro}>{intro}</ThemedText>}

        {message && (
          <>
            <ErrorMessage message={message} />
            {availability === 'fetch_failed' && (
              <GhostButton title={refreshing ? t('proplusPlans.refresh.loading') : t('proplusPlans.refresh.button')} onPress={handleRefresh} />
            )}
          </>
        )}

        {action.note && <ThemedText style={styles.changeNote}>{action.note}</ThemedText>}

        <View style={styles.actions}>
          {/* 権利の確認が済むまでは契約中の人も free に見えるので、購入は始めない（二重に買わせない）。契約の管理を開くのは押せる。理由は上の現在の契約の札が言う */}
          <PrimaryButton title={action.label} onPress={handleAction} loading={isPurchasing} disabled={action.disabled || (action.kind === 'purchase' && rights !== 'settled')} />
          {/* 権利の確認が済むまでは契約中の人も free に見えるので、`settled` の時だけ */}
          {rights === 'settled' && planTier === 'free' && (
            <SecondaryButton title={t('plans.proCta')} onPress={() => router.push('/purchase-confirm')} disabled={isPurchasing || isRestoring} />
          )}
          {planTier === 'pro_plus' && (
            <GhostButton title={t('proplusPlans.changeToPro')} onPress={() => openUrl(t, manageLabel, manageUrl)} />
          )}
          <GhostButton title={isRestoring ? t('proplusPlans.restore.checking') : t('plan.restore')} onPress={() => void handleRestore()} disabled={isPurchasing || isRestoring} />
        </View>

        <View style={styles.noteCard}>
          <ThemedText style={styles.noteText}>{t('purchaseConfirm.autoRenew.note')}</ThemedText>
          <View style={styles.legalRow}>
            {/* 区切りは前のリンクと組にする：入りきらず折り返した時に、行の頭に来ない */}
            <View style={styles.legalPair}>
              <Pressable onPress={() => openUrl(t, t('purchaseConfirm.legal.terms'), EXTERNAL_LINKS.terms)} hitSlop={{ top: 12, bottom: 12, left: 6, right: 6 }} accessibilityRole="link">
                <ThemedText style={styles.link}>{t('purchaseConfirm.legal.terms')}</ThemedText>
              </Pressable>
              <ThemedText style={styles.legalSep}>{t('purchaseConfirm.legal.separator')}</ThemedText>
            </View>
            <Pressable onPress={() => openUrl(t, t('purchaseConfirm.legal.privacy'), EXTERNAL_LINKS.privacyPolicy)} hitSlop={{ top: 12, bottom: 12, left: 6, right: 6 }} accessibilityRole="link">
              <ThemedText style={styles.link}>{t('purchaseConfirm.legal.privacy')}</ThemedText>
            </Pressable>
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bgScreen },
  scroll: { paddingHorizontal: 18, paddingTop: 18, paddingBottom: 60, gap: 14, maxWidth: 480, width: '100%', alignSelf: 'center' },
  qa: { fontSize: 12.5, color: color.primaryDark, backgroundColor: color.primarySoft, borderRadius: radius.card, padding: 12, lineHeight: 18 },
  resultCard: { backgroundColor: color.card, borderRadius: radius.card, borderWidth: 1, borderColor: color.line, padding: 16, gap: 8, ...shadow.card },
  resultCardComplete: { borderColor: color.primary },
  resultTitle: { fontSize: 17, fontWeight: '700', color: color.text },
  resultBody: { fontSize: 13, color: color.body, lineHeight: 20 },
  hero: { backgroundColor: color.dark, borderRadius: radius.cardLg, padding: 20, gap: 10, ...shadow.raised },
  tag: { alignSelf: 'flex-start', backgroundColor: color.proGoldB, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 3 },
  tagText: { fontSize: 11, fontWeight: '800', color: color.dark, letterSpacing: 1 },
  heroTitle: { fontSize: 21, fontWeight: '700', color: '#FFFFFF', letterSpacing: -0.4, lineHeight: 29 },
  heroBody: { fontSize: 13, fontWeight: '500', color: color.darkSub, lineHeight: 20 },
  currentCard: { backgroundColor: color.proSoft, borderRadius: radius.card, borderWidth: 1, borderColor: color.candidateBorder, padding: 14, gap: 4 },
  currentHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  currentHeadText: { flex: 1 },
  currentTitle: { fontSize: 14, fontWeight: '700', color: color.candidateTextOnSoft },
  currentBody: { fontSize: 12.5, fontWeight: '500', color: color.body, lineHeight: 20 },
  sectionLabel: { fontSize: 12, fontWeight: '700', color: color.muted, paddingHorizontal: 4, marginTop: 2 },
  note: { fontSize: 12, fontWeight: '500', color: color.muted, paddingHorizontal: 4, lineHeight: 18 },
  intro: { fontSize: 12.5, fontWeight: '600', color: color.primaryDark, paddingHorizontal: 4, lineHeight: 18 },
  toggle: { flexDirection: 'row', gap: 10 },
  chip: { flex: 1, borderRadius: radius.card, borderWidth: 1.5, borderColor: color.line, backgroundColor: color.card, paddingVertical: 12, alignItems: 'center', gap: 2 },
  chipOn: { borderColor: color.primary, backgroundColor: color.primarySoft },
  chipOff: { opacity: 0.45 },
  chipLabel: { fontSize: 14, fontWeight: '700', color: color.text },
  chipLabelOn: { color: color.primaryDark },
  chipSub: { fontSize: 12, fontWeight: '600', color: color.muted, fontVariant: ['tabular-nums'] },
  changeNote: { fontSize: 12.5, color: color.body, lineHeight: 19, paddingHorizontal: 4 },
  actions: { gap: 10, marginTop: 4 },
  noteCard: { backgroundColor: color.bg, borderRadius: radius.card, padding: 14 },
  noteText: { fontSize: 12.5, fontWeight: '500', color: color.body, lineHeight: 19 },
  legalRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', rowGap: 12, marginTop: 8 },
  legalPair: { flexDirection: 'row', alignItems: 'center' },
  link: { fontSize: 12.5, fontWeight: '700', color: color.primaryDark, textDecorationLine: 'underline' },
  legalSep: { fontSize: 12.5, color: color.muted, marginHorizontal: 4 },
});
