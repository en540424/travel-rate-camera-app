import { Redirect, router } from 'expo-router';
import { useState } from 'react';
import { Alert, Linking, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import type { PurchasesPackage } from 'react-native-purchases';

import { ThemedText } from '@/components/themed-text';
import { ErrorMessage, GhostButton, PrimaryButton } from '@/components/ui';
import { EXTERNAL_LINKS } from '@/config/external-links';
import { SHOW_PRO } from '@/config/feature-flags';
import { usePurchases } from '@/hooks/use-purchases';
import { type MessageKey, type TypedTranslator, useT } from '@/i18n';
import { color, radius, shadow } from '@/theme/tokens';

type PlanKey = 'monthly' | 'annual';

/** 規約・ポリシーへの外部リンク（app-info.tsxと同じ開き方。失敗時は同じ文言で案内） */
async function openLegalUrl(label: string, url: string, t: TypedTranslator) {
  try {
    const canOpen = await Linking.canOpenURL(url);
    if (!canOpen) {
      Alert.alert(t('plan.alert.openFailed.title'), t('purchaseConfirm.openFailed.body', { label }));
      return;
    }
    await Linking.openURL(url);
  } catch {
    Alert.alert(t('plan.alert.openFailed.title'), t('purchaseConfirm.openFailed.body', { label }));
  }
}

interface IncludedFeature {
  labelKey: MessageKey;
  valueKey: MessageKey;
}

/**
 * 購入画面に出す「含まれる機能」。**実際に今のBuildで使えるものだけを載せる。**
 * 未実装の機能（為替レート自動取得など）をここへ先に書かない
 * （購入直後に「無い」と分かる状態を作らない）。
 */
const INCLUDED: IncludedFeature[] = [
  { labelKey: 'plan.feature.saves', valueKey: 'plan.value.unlimited' },
  { labelKey: 'plan.feature.multiTrip', valueKey: 'plan.value.available' },
  { labelKey: 'plan.feature.categoryFilter', valueKey: 'plan.value.available' },
  { labelKey: 'plan.feature.categoryAnalysis', valueKey: 'plan.value.available' },
  { labelKey: 'plan.feature.csv', valueKey: 'plan.value.available' },
];

export default function PurchaseConfirmScreen() {
  const t = useT();
  // Hooksは早期returnより前に呼ぶ（SHOW_PRO=falseでも呼び出し順を変えない）
  const { isInitialized, isLoading, monthlyPackage, annualPackage, isPurchasing, purchase, refreshOfferings } = usePurchases();
  const [isRefreshingPrices, setIsRefreshingPrices] = useState(false);
  const [selectedPlan, setSelectedPlan] = useState<PlanKey>('annual');

  // SHOW_PRO が false の間は、ルート直接アクセスでも購入画面へ進めないようガードする（P0-02）
  if (!SHOW_PRO) {
    return <Redirect href="/(tabs)/settings" />;
  }

  const packagesByPlan: Record<PlanKey, PurchasesPackage | null> = {
    monthly: monthlyPackage,
    annual: annualPackage,
  };
  // 選択中プランのPackageが無ければ、取得できている方へ自動的に寄せる
  const effectivePlan: PlanKey =
    packagesByPlan[selectedPlan] != null
      ? selectedPlan
      : packagesByPlan.annual != null
        ? 'annual'
        : packagesByPlan.monthly != null
          ? 'monthly'
          : selectedPlan;
  const selectedPackage = packagesByPlan[effectivePlan];

  const priceLoading = !isInitialized || isLoading;
  const noPackagesAvailable = isInitialized && !isLoading && !monthlyPackage && !annualPackage;

  async function handlePurchase() {
    if (!selectedPackage) return;
    const outcome = await purchase(selectedPackage);
    if (outcome.status === 'success') {
      router.replace('/purchase-complete');
      return;
    }
    if (outcome.status === 'cancelled') return; // ユーザーキャンセルはエラー表示しない
    if (outcome.status === 'entitlement_missing') {
      // 決済処理は終わったがProが有効になっていない。二重購入はさせず、復元（Entitlement再確認）へ誘導する
      Alert.alert(
        t('purchaseConfirm.alert.entitlementMissing.title'),
        t('purchaseConfirm.alert.entitlementMissing.body'),
        [
          { text: t('common.close'), style: 'cancel' },
          { text: t('plan.restore'), onPress: () => router.push('/purchase-restore') },
        ],
      );
      return;
    }
    Alert.alert(
      t('purchaseConfirm.alert.failed.title'),
      t('purchaseConfirm.alert.failed.body'),
      [
        { text: t('common.close'), style: 'cancel' },
        { text: t('plan.restore'), onPress: () => router.push('/purchase-restore') },
      ],
    );
  }

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.scroll}>
        {/* プラン選択 */}
        <View style={styles.planToggle}>
          <PlanChip
            label={t('plan.period.annual')}
            sub={annualPackage ? annualPackage.product.priceString : '—'}
            selected={effectivePlan === 'annual'}
            disabled={!annualPackage}
            onPress={() => setSelectedPlan('annual')}
          />
          <PlanChip
            label={t('plan.period.monthly')}
            sub={monthlyPackage ? monthlyPackage.product.priceString : '—'}
            selected={effectivePlan === 'monthly'}
            disabled={!monthlyPackage}
            onPress={() => setSelectedPlan('monthly')}
          />
        </View>

        {/* 選択プラン（黒ヒーロー） */}
        <View style={styles.planCard}>
          <View style={styles.planTopRow}>
            <View style={styles.planTag}>
              <ThemedText style={styles.planTagText}>
                {effectivePlan === 'annual' ? t('purchaseConfirm.tag.annual') : t('purchaseConfirm.tag.monthly')}
              </ThemedText>
            </View>
            {effectivePlan === 'annual' && (
              <View style={styles.recommendTag}>
                <ThemedText style={styles.recommendText}>{t('purchaseConfirm.recommended')}</ThemedText>
              </View>
            )}
          </View>
          <ThemedText style={styles.planName}>
            {effectivePlan === 'annual' ? t('purchaseConfirm.name.annual') : t('purchaseConfirm.name.monthly')}
          </ThemedText>
          <View style={styles.planPriceRow}>
            {effectivePlan === 'annual' && annualPackage?.product.pricePerMonthString ? (
              <ThemedText style={styles.planSub}>
                {t('purchaseConfirm.perMonth', { price: annualPackage.product.pricePerMonthString })}
              </ThemedText>
            ) : (
              <View />
            )}
            <ThemedText style={styles.planPrice}>
              {priceLoading
                ? t('purchaseConfirm.loading')
                : (selectedPackage?.product.priceString ?? t('purchaseConfirm.price.unavailable'))}
              <ThemedText style={styles.planPriceUnit}>
                {effectivePlan === 'annual' ? t('purchaseConfirm.unit.annual') : t('purchaseConfirm.unit.monthly')}
              </ThemedText>
            </ThemedText>
          </View>
        </View>

        {/* 含まれる機能 */}
        <ThemedText style={styles.sectionLabel}>{t('purchaseConfirm.included.title')}</ThemedText>
        <View style={styles.featureCard}>
          {INCLUDED.map((f, i) => (
            <View key={f.labelKey}>
              {i > 0 && <View style={styles.sep} />}
              <View style={styles.featureRow}>
                <ThemedText style={styles.check} accessible={false}>✓</ThemedText>
                <ThemedText style={styles.featureLabel}>{t(f.labelKey)}</ThemedText>
                <ThemedText style={styles.featureValue}>{t(f.valueKey)}</ThemedText>
              </View>
            </View>
          ))}
        </View>
        <ThemedText style={styles.scopeNote}>
          {t('plan.scopeNote')}
        </ThemedText>

        {/* 自動更新の明記＋規約・ポリシーへの直接導線（購入前に確認できる位置に置く） */}
        <View style={styles.noteCard}>
          <ThemedText style={styles.noteText}>
            {t('purchaseConfirm.autoRenew.note')}
          </ThemedText>
          <View style={styles.legalRow}>
            {/* 区切りは前のリンクと組にする：入りきらず折り返した時に、行の頭に来ない */}
            <View style={styles.legalPair}>
              <Pressable onPress={() => openLegalUrl(t('purchaseConfirm.legal.terms'), EXTERNAL_LINKS.terms, t)} hitSlop={{ top: 12, bottom: 12, left: 6, right: 6 }} accessibilityRole="link">
                <ThemedText style={styles.legalLink}>{t('purchaseConfirm.legal.terms')}</ThemedText>
              </Pressable>
              {/* 2つのリンクは別々に押す部品なので文にできない。区切りだけのキーは例外（Fable 5.2 の監査 N1） */}
              <ThemedText style={styles.legalSep}>{t('purchaseConfirm.legal.separator')}</ThemedText>
            </View>
            <Pressable onPress={() => openLegalUrl(t('purchaseConfirm.legal.privacy'), EXTERNAL_LINKS.privacyPolicy, t)} hitSlop={{ top: 12, bottom: 12, left: 6, right: 6 }} accessibilityRole="link">
              <ThemedText style={styles.legalLink}>{t('purchaseConfirm.legal.privacy')}</ThemedText>
            </Pressable>
          </View>
        </View>

        {noPackagesAvailable && (
          <>
            <ErrorMessage message={t('purchaseConfirm.offerings.unavailable')} />
            {/* 通信復帰後にアプリ再起動なしで価格を取り直せる導線（1回の要求のみ。自動連打はしない） */}
            <GhostButton
              title={isRefreshingPrices ? t('purchaseConfirm.offerings.refreshing') : t('purchaseConfirm.offerings.refresh')}
              onPress={async () => {
                if (isRefreshingPrices) return;
                setIsRefreshingPrices(true);
                try {
                  await refreshOfferings();
                } finally {
                  setIsRefreshingPrices(false);
                }
              }}
            />
          </>
        )}

        <View style={styles.actions}>
          <PrimaryButton
            title={
              priceLoading
                ? t('purchaseConfirm.loading')
                : selectedPackage
                  ? t(effectivePlan === 'annual' ? 'purchaseConfirm.buy.annual' : 'purchaseConfirm.buy.monthly', {
                      price: selectedPackage.product.priceString,
                    })
                  : t('purchaseConfirm.buy.unavailable')
            }
            onPress={handlePurchase}
            loading={isPurchasing}
            disabled={priceLoading || !selectedPackage}
          />
          <GhostButton title={t('plan.later')} onPress={() => router.back()} />
        </View>
      </ScrollView>
    </View>
  );
}

function PlanChip({
  label,
  sub,
  selected,
  disabled,
  onPress,
}: {
  label: string;
  sub: string;
  selected: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ selected, disabled }}
      style={[styles.planChip, selected && styles.planChipSelected, disabled && styles.planChipDisabled]}>
      <ThemedText style={[styles.planChipLabel, selected && styles.planChipLabelSelected]}>{label}</ThemedText>
      <ThemedText style={[styles.planChipSub, selected && styles.planChipSubSelected]}>{sub}</ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bgScreen },
  scroll: {
    paddingHorizontal: 18,
    paddingTop: 18,
    paddingBottom: 60,
    gap: 14,
    maxWidth: 480,
    width: '100%',
    alignSelf: 'center',
  },
  planToggle: { flexDirection: 'row', gap: 10 },
  planChip: {
    flex: 1,
    borderRadius: radius.card,
    borderWidth: 1.5,
    borderColor: color.line,
    backgroundColor: color.card,
    paddingVertical: 12,
    alignItems: 'center',
    gap: 2,
  },
  planChipSelected: { borderColor: color.primary, backgroundColor: color.primarySoft },
  planChipDisabled: { opacity: 0.45 },
  planChipLabel: { fontSize: 14, fontWeight: '700', color: color.text },
  planChipLabelSelected: { color: color.primaryDark },
  planChipSub: { fontSize: 12, fontWeight: '600', color: color.muted, fontVariant: ['tabular-nums'] },
  planChipSubSelected: { color: color.primaryDark },
  planCard: {
    backgroundColor: color.dark,
    borderRadius: radius.cardLg,
    padding: 18,
    gap: 10,
    ...shadow.raised,
  },
  planTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  planTag: {
    backgroundColor: color.proGoldB,
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  planTagText: { fontSize: 11, fontWeight: '800', color: color.dark, letterSpacing: 0.5 },
  recommendTag: {
    backgroundColor: color.primaryAccent,
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  recommendText: { fontSize: 11, fontWeight: '700', color: color.dark },
  planName: { fontSize: 20, fontWeight: '700', color: '#FFFFFF', letterSpacing: -0.3 },
  planPriceRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 10,
  },
  planSub: { fontSize: 12, fontWeight: '500', color: color.darkSub, flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 80 },
  planPrice: {
    marginLeft: 'auto',
    fontSize: 26,
    lineHeight: 32,
    fontWeight: '700',
    color: '#FFFFFF',
    letterSpacing: -0.3,
    fontVariant: ['tabular-nums'],
  },
  planPriceUnit: { fontSize: 14, fontWeight: '600', color: color.darkSub },
  sectionLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: color.muted,
    paddingHorizontal: 4,
    marginTop: 2,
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
    alignItems: 'center',
    gap: 10,
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  check: { fontSize: 15, fontWeight: '800', color: color.primary },
  featureLabel: { flex: 1, fontSize: 15, fontWeight: '600', color: color.text },
  featureValue: { fontSize: 13, fontWeight: '700', color: color.primaryDark },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: color.line2, marginLeft: 16 },
  scopeNote: { fontSize: 12, fontWeight: '500', color: color.muted, paddingHorizontal: 4 },
  noteCard: {
    backgroundColor: color.bg,
    borderRadius: radius.card,
    padding: 14,
  },
  noteText: { fontSize: 12.5, fontWeight: '500', color: color.body, lineHeight: 19 },
  legalRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', rowGap: 12, marginTop: 8 },
  legalPair: { flexDirection: 'row', alignItems: 'center' },
  legalLink: { fontSize: 12.5, fontWeight: '700', color: color.primaryDark, textDecorationLine: 'underline' },
  legalSep: { fontSize: 12.5, color: color.muted, marginHorizontal: 4 },
  actions: { gap: 10, marginTop: 4 },
});
