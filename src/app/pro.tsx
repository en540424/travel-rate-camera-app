import { Redirect, router, Stack, useNavigation } from 'expo-router';
import { Alert, Linking, ScrollView, StyleSheet, View, type ColorValue } from 'react-native';

import { ColorIcon } from '@/components/domain/ColorIcon';
import { DevPlanNotice } from '@/components/domain/DevPlanSection';
import { openTab } from '@/components/navigation/open-tab';
import { ProPlusBackButton } from '@/components/proplus/proplus-back-button';
import { ThemedText } from '@/components/themed-text';
import { GhostButton, PrimaryButton } from '@/components/ui';
import { EXTERNAL_LINKS } from '@/config/external-links';
import { DEV_PRO_PLUS_PREVIEW, PRO_PLUS_QA, SHOW_PRO, SHOW_PRO_PLUS } from '@/config/feature-flags';
import { FREE_LIMITS } from '@/config/limits';
import { useProPlusEntryVisible } from '@/hooks/use-proplus';
import { usePlanTier, usePurchases, useProPlanDetails } from '@/hooks/use-purchases';
import { type MessageKey, type Params, type TypedTranslator, useT } from '@/i18n';
import { contractPeriod } from '@/lib/proplus/proplus-purchase-core';
import { color, radius, settingIconColor, shadow } from '@/theme/tokens';
import { deviceOffsetMinutesAt, isoToLocalDateKey } from '@/utils/history-date-core';
import ProPlusPlansScreen from './proplus/plans';

/** Pro+ の画面の入口が在る版か。閉じている版では、Pro+ の人にも使える物だけ（Pro の文）を書く */
const PRO_PLUS_OPEN = SHOW_PRO_PLUS || DEV_PRO_PLUS_PREVIEW || PRO_PLUS_QA;

/** iOSの正規サブスクリプション管理画面を開く。CustomerInfo.managementURLが無ければApple既定URLへフォールバック。 */
async function openSubscriptionManagement(managementURL: string | null, t: TypedTranslator) {
  const target = managementURL ?? EXTERNAL_LINKS.appleSubscriptionManagement;
  try {
    const canOpen = await Linking.canOpenURL(target);
    if (!canOpen) {
      Alert.alert(t('plan.alert.openFailed.title'), t('pro.alert.manageOpenFailed.body'));
      return;
    }
    await Linking.openURL(target);
  } catch {
    Alert.alert(t('plan.alert.openFailed.title'), t('pro.alert.manageOpenFailed.body'));
  }
}

interface Feature {
  titleKey: MessageKey;
  subKey: MessageKey;
  subParams?: Params;
}

const FEATURES: Feature[] = [
  // 上限は旅行ごと（1つの旅行につきN件）。端末全体の上限ではない
  { titleKey: 'pro.feature.saves.title', subKey: 'pro.feature.saves.sub', subParams: { limit: FREE_LIMITS.saves } },
  // 旅行は「記録中にできる数」の違い（終了した旅行は無料版でも何件でも残り、閲覧できる）
  { titleKey: 'plan.feature.multiTrip', subKey: 'pro.feature.multiTrip.sub', subParams: { limit: FREE_LIMITS.trips } },
  {
    titleKey: 'pro.feature.category.title',
    subKey: 'pro.feature.category.sub',
  },
  {
    titleKey: 'pro.feature.csv.title',
    subKey: 'pro.feature.csv.sub',
  },
];

/**
 * プランの画面（UX-02 U10）。Pro+ の公開の門が開なら 3 プランの画面（`/proplus/plans` と同じ部品）、閉なら Pro だけの画面。
 * 門は公開フラグで決まり、起動中は変わらない
 */
export default function ProScreen() {
  const plusOpen = useProPlusEntryVisible();
  // SHOW_PRO が false の間は、ルート直接アクセス（ディープリンク等）でも購入画面へ進めないようガードする（P0-02）
  if (!SHOW_PRO) {
    return <Redirect href="/settings" />;
  }
  return plusOpen ? <PlansWithHeader /> : <ProOnlyScreen />;
}

/**
 * 3 プランの画面と上の帯。この画面が root の一番下（リンクで直接開いた）の時は標準の戻るが出ないので、
 * `/proplus/plans` と同じ戻るボタン（戻れなければ旅行タブへ）を出す
 */
function PlansWithHeader() {
  const t = useT();
  const bottom = useNavigation().getState()?.routes[0]?.name === 'pro';
  return (
    <>
      <Stack.Screen
        options={{
          title: t('nav.plans'),
          ...(bottom ? { headerLeft: ({ tintColor }: { tintColor?: ColorValue }) => <ProPlusBackButton routeName="plans" tintColor={tintColor} /> } : {}),
        }}
      />
      <ProPlusPlansScreen />
    </>
  );
}

/** 「あとで」「戻る」。リンクで直接開いて戻り先が無い時は、旅行タブへ */
function leave() {
  if (router.canGoBack()) router.back();
  else openTab('/trip');
}

/** Pro+ の公開の門が閉の版の画面（今の公開の形）。`SHOW_PRO` の確かめは `ProScreen` が済ませている */
function ProOnlyScreen() {
  const t = useT();
  // Hooksは早期returnより前に呼ぶ（SHOW_PRO=falseでも呼び出し順を変えない）
  const { isPro, isInitialized, isLoading, monthlyPackage, annualPackage } = usePurchases();
  const { planPeriod, productTier, productPeriod, expirationDate, willRenew, managementURL } = useProPlanDetails();
  const isProPlus = usePlanTier() === 'pro_plus';

  const priceLoading = !isInitialized || isLoading;
  const priceText = priceLoading
    ? t('pro.price.loading')
    : monthlyPackage || annualPackage
      ? [
          monthlyPackage ? t('pro.price.monthly', { price: monthlyPackage.product.priceString }) : null,
          annualPackage ? t('pro.price.annual', { price: annualPackage.product.priceString }) : null,
        ]
          .filter(Boolean)
          .join(' / ')
      : t('pro.price.unavailable');

  // Pro・Pro+有効時：購入を促す画面ではなく、契約状態の確認・管理画面として表示する
  if (isPro) {
    const period = isProPlus ? contractPeriod('pro_plus', productTier, productPeriod) : planPeriod;
    const planLabel = period === 'monthly' ? t('plan.period.monthly') : period === 'annual' ? t('plan.period.annual') : null;
    const expirationLabel = expirationDate ? isoToLocalDateKey(expirationDate, deviceOffsetMinutesAt) : null;

    return (
      <View style={styles.screen}>
        {/* 上の題は契約に合わせていつも渡す（開いたまま失効・切り替わった時に Pro+ の題が残らないように） */}
        <Stack.Screen options={{ title: t(isProPlus ? 'nav.proPlus' : 'nav.pro') }} />
        <ScrollView contentContainerStyle={styles.scroll}>
          <DevPlanNotice />
          <View style={styles.hero}>
            <View style={styles.proTag}>
              <ThemedText style={styles.proTagText}>{isProPlus ? 'PRO+' : 'PRO'}</ThemedText>
            </View>
            <ThemedText style={styles.heroTitle}>{t(isProPlus ? 'pro.active.proPlus.title' : 'pro.active.title')}</ThemedText>
            <ThemedText style={styles.heroBody}>
              {t(isProPlus && PRO_PLUS_OPEN ? 'proplus.result.success.body' : 'pro.active.body')}
            </ThemedText>
          </View>

          {(planLabel != null || expirationLabel != null) && (
            <View style={styles.priceNoteCard}>
              <View style={styles.contractHead}>
                <ColorIcon name={{ ios: 'crown.fill', android: 'workspace_premium', web: 'workspace_premium' }} background={settingIconColor.plan} />
                <View style={styles.contractHeadText}>
                  <ThemedText style={styles.priceNoteTitle}>{t('pro.contract.title')}</ThemedText>
                </View>
              </View>
              {planLabel != null && (
                <ThemedText style={styles.priceNoteBody}>{t('pro.contract.plan', { plan: planLabel })}</ThemedText>
              )}
              {expirationLabel != null && (
                <ThemedText style={styles.priceNoteBody}>
                  {willRenew === true
                    ? t('pro.contract.nextRenewal', { date: expirationLabel })
                    : willRenew === false
                      ? t('pro.contract.expiryAutoRenewOff', { date: expirationLabel })
                      : t('pro.contract.expiry', { date: expirationLabel })}
                </ThemedText>
              )}
            </View>
          )}

          <View style={styles.actions}>
            <PrimaryButton
              title={t('pro.manage.button')}
              onPress={() => openSubscriptionManagement(managementURL, t)}
            />
            <GhostButton title={t('plan.restore')} onPress={() => router.push('/purchase-restore')} />
            <GhostButton title={t('common.back')} onPress={leave} />
          </View>
        </ScrollView>
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: t(isProPlus ? 'nav.proPlus' : 'nav.pro') }} />
      <ScrollView contentContainerStyle={styles.scroll}>
        <DevPlanNotice />
        {/* 黒ヒーロー */}
        <View style={styles.hero}>
          <View style={styles.proTag}>
            <ThemedText style={styles.proTagText}>PRO</ThemedText>
          </View>
          <ThemedText style={styles.heroTitle}>{t('pro.hero.title')}</ThemedText>
          <ThemedText style={styles.heroBody}>
            {t('pro.hero.body')}
          </ThemedText>
        </View>

        {/* 機能リスト */}
        <View style={styles.featureCard}>
          {FEATURES.map((f, i) => (
            <View key={f.titleKey}>
              {i > 0 && <View style={styles.sep} />}
              <View style={styles.featureRow}>
                <View style={styles.check}>
                  <ThemedText style={styles.checkMark} accessible={false}>✓</ThemedText>
                </View>
                <View style={styles.featureTextWrap}>
                  <ThemedText style={styles.featureTitle}>{t(f.titleKey)}</ThemedText>
                  <ThemedText style={styles.featureSub}>{t(f.subKey, f.subParams)}</ThemedText>
                </View>
              </View>
            </View>
          ))}
        </View>

        <ThemedText style={styles.scopeNote}>
          {t('plan.scopeNote')}
        </ThemedText>

        {/* 価格 */}
        <View style={styles.priceNoteCard}>
          <ThemedText style={styles.priceNoteTitle}>{t('pro.pricing.title')}</ThemedText>
          <ThemedText style={styles.priceNoteBody}>{priceText}</ThemedText>
        </View>

        <View style={styles.actions}>
          <PrimaryButton title={t('plan.viewPlans')} onPress={() => router.push('/purchase-confirm')} />
          <GhostButton title={t('pro.viewDifferences')} onPress={() => router.push('/pro-features')} />
          <GhostButton title={t('plan.restore')} onPress={() => router.push('/purchase-restore')} />
          <GhostButton title={t('plan.later')} onPress={leave} />
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bgScreen },
  scroll: {
    paddingHorizontal: 18,
    paddingTop: 18,
    paddingBottom: 60,
    gap: 16,
    maxWidth: 480,
    width: '100%',
    alignSelf: 'center',
  },
  hero: {
    backgroundColor: color.dark,
    borderRadius: radius.cardLg,
    padding: 20,
    gap: 10,
    ...shadow.raised,
  },
  proTag: {
    alignSelf: 'flex-start',
    backgroundColor: color.proGoldB,
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  proTagText: {
    fontSize: 11,
    fontWeight: '800',
    color: color.dark,
    letterSpacing: 1,
  },
  heroTitle: {
    fontSize: 22,
    fontWeight: '700',
    color: '#FFFFFF',
    letterSpacing: -0.4,
    lineHeight: 30,
  },
  heroBody: {
    fontSize: 13,
    fontWeight: '500',
    color: color.darkSub,
    lineHeight: 20,
  },
  featureCard: {
    backgroundColor: color.card,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: color.line,
    overflow: 'hidden',
    ...shadow.card,
  },
  featureRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    padding: 16,
  },
  check: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: color.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  checkMark: {
    fontSize: 13,
    fontWeight: '800',
    color: color.primary,
  },
  featureTextWrap: { flex: 1, gap: 2 },
  featureTitle: { fontSize: 15, fontWeight: '700', color: color.text },
  featureSub: { fontSize: 12.5, fontWeight: '500', color: color.muted, lineHeight: 18 },
  sep: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: color.line2,
    marginLeft: 52,
  },
  scopeNote: { fontSize: 12, fontWeight: '500', color: color.muted, paddingHorizontal: 4 },
  priceNoteCard: {
    backgroundColor: color.proSoft,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: color.candidateBorder,
    padding: 14,
    gap: 4,
  },
  contractHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  contractHeadText: { flex: 1 },
  priceNoteTitle: { fontSize: 14, fontWeight: '700', color: color.candidateTextOnSoft },
  priceNoteBody: { fontSize: 12.5, fontWeight: '500', color: color.body, lineHeight: 20 },
  actions: { gap: 10, marginTop: 4 },
});
