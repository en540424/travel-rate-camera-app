import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { ColorIcon } from '@/components/domain/ColorIcon';
import { ThemedText } from '@/components/themed-text';
import { DEV_PRO_PLUS_PREVIEW, PRO_PLUS_QA, SHOW_PRO_PLUS } from '@/config/feature-flags';
import { FREE_LIMITS } from '@/config/limits';
import { usePlanTier, usePurchases, useProPlanDetails } from '@/hooks/use-purchases';
import { useT } from '@/i18n';
import { contractPeriod } from '@/lib/proplus/proplus-purchase-core';
import { color, radius, settingIconColor, shadow } from '@/theme/tokens';

/** Pro+ の画面の入口が在る版か。閉じている版では、Pro+ の人にも使える物だけ（Pro の文）を書く */
const PRO_PLUS_OPEN = SHOW_PRO_PLUS || DEV_PRO_PLUS_PREVIEW || PRO_PLUS_QA;

/**
 * 設定の一番上の「現在のプラン」表示。
 * 無料/Proとも同じ黒カード（既存の黒ヒーローカード資産＝pro.tsxのヒーロー・settings.tsxの
 * 「現在の旅行」カードと同じ color.dark / proGoldB / heroBtn 相当のトークンの組み合わせ）を使い、
 * 状態だけを切り替える。カード自体の外観（黒・角丸・影）は無料/Proで変えない。
 * Pro判定はCustomerInfoのpro Entitlement（isPro）を正とし、ローカルの推測は行わない。
 * 状態確認中は「無料」と誤表示せず、取得失敗時も無料と断定しない。
 * Pro+の時は題・札・文・読み上げをPro+にする（`usePlanTier`＝本物の契約。開発のBuildのプランの切り替えは反映しない）。
 */
export function CurrentPlanCard() {
  const t = useT();
  const { isPro, isInitialized, isLoading, error, refreshCustomerInfo } = usePurchases();
  const { planPeriod, productTier, productPeriod } = useProPlanDetails();
  const isProPlus = usePlanTier() === 'pro_plus';

  const checking = !isInitialized || isLoading;
  const failed = !checking && error != null && !isPro;
  // 確認中・取得失敗時はPro画面へ誘導しない（状態未確定のまま遷移させない）。再試行は専用ボタンで扱う。
  const canNavigate = !checking && !failed;

  let statusTitle: string;
  let statusBody: string;
  let actionText: string | null = null;
  if (checking) {
    statusTitle = t('currentPlan.checking');
    statusBody = '';
  } else if (failed) {
    statusTitle = t('currentPlan.failed.title');
    statusBody = t('currentPlan.failed.body');
  } else if (isProPlus) {
    const period = contractPeriod('pro_plus', productTier, productPeriod);
    statusTitle = t('currentPlan.proPlus.title');
    statusBody =
      period === 'monthly'
        ? t(PRO_PLUS_OPEN ? 'currentPlan.proPlus.bodyMonthly' : 'currentPlan.pro.bodyMonthly')
        : period === 'annual'
          ? t(PRO_PLUS_OPEN ? 'currentPlan.proPlus.bodyAnnual' : 'currentPlan.pro.bodyAnnual')
          : t(PRO_PLUS_OPEN ? 'currentPlan.proPlus.body' : 'currentPlan.pro.body');
    actionText = t('currentPlan.pro.action');
  } else if (isPro) {
    statusTitle = t('currentPlan.pro.title');
    statusBody =
      planPeriod === 'monthly'
        ? t('currentPlan.pro.bodyMonthly')
        : planPeriod === 'annual'
          ? t('currentPlan.pro.bodyAnnual')
          : t('currentPlan.pro.body');
    actionText = t('currentPlan.pro.action');
  } else {
    statusTitle = t('currentPlan.free.title');
    // 保存上限は「1つの旅行につき」・旅行数は「記録中の旅行」（累積ではない）。全体上限と誤読させない
    statusBody = t('currentPlan.free.body', { saves: FREE_LIMITS.saves, trips: FREE_LIMITS.trips });
    actionText = t('currentPlan.free.action');
  }

  const accessibilityLabel =
    actionText != null
      ? t(isProPlus ? 'currentPlan.proPlus.a11y.withAction' : 'currentPlan.a11y.withAction', { title: statusTitle, body: statusBody, action: actionText })
      : statusBody
        ? t('currentPlan.a11y.titleBody', { title: statusTitle, body: statusBody })
        : t(isProPlus ? 'currentPlan.proPlus.a11y.titleOnly' : 'currentPlan.a11y.titleOnly', { title: statusTitle });

  return (
    <View style={styles.group}>
      <ThemedText style={styles.groupLabel}>{t('currentPlan.groupLabel')}</ThemedText>
      <Pressable
        onPress={canNavigate ? () => router.push('/pro') : undefined}
        disabled={!canNavigate}
        // 取得に失敗した時は、カードを 1 つの要素にしない（中の「再試行」に読み上げで届くようにする）
        accessible={!failed}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        style={({ pressed }) => [styles.card, pressed && canNavigate && styles.cardPressed]}>
        <View style={styles.titleRow}>
          <ColorIcon name={{ ios: 'crown.fill', android: 'workspace_premium', web: 'workspace_premium' }} background={settingIconColor.plan} />
          <ThemedText style={styles.appName}>{t('app.name')}</ThemedText>
          {isPro && (
            <View style={styles.proTag}>
              <ThemedText style={styles.proTagText}>{isProPlus ? 'PRO+' : 'PRO'}</ThemedText>
            </View>
          )}
        </View>

        <ThemedText style={[styles.statusTitle, isPro && !checking && !failed && styles.statusTitlePro]}>
          {statusTitle}
        </ThemedText>
        {statusBody !== '' && <ThemedText style={styles.statusBody}>{statusBody}</ThemedText>}

        {failed ? (
          <Pressable
            onPress={() => refreshCustomerInfo()}
            style={styles.actionBtn}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={t('currentPlan.retry')}>
            <ThemedText style={styles.actionBtnText}>{t('currentPlan.retry')}</ThemedText>
          </Pressable>
        ) : (
          actionText != null && (
            // カード全体が単一のPressableのため、このボタンは非インタラクティブな見た目のみ（タップはカード全体で受ける）
            <View style={styles.actionBtn}>
              <ThemedText style={styles.actionBtnText}>{actionText}</ThemedText>
              <ThemedText style={styles.actionBtnChevron} accessibilityElementsHidden>›</ThemedText>
            </View>
          )
        )}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: 8 },
  groupLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: color.muted,
    letterSpacing: 0.3,
    paddingHorizontal: 4,
  },
  card: {
    // 無料/Pro/確認中/取得失敗のいずれも同じ黒カード（既存の黒ヒーローカードと同じトークン）。状態は中身だけで表す。
    backgroundColor: color.dark,
    borderRadius: radius.cardLg,
    padding: 16,
    gap: 6,
    ...shadow.raised,
  },
  cardPressed: {
    opacity: 0.9,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  appName: {
    flexShrink: 1,
    fontSize: 17,
    fontWeight: '700',
    color: '#FFFFFF',
    letterSpacing: -0.2,
  },
  // PROバッジ：ゴールド系。既存のPro導線カード（pro.tsxのproTag）と同じ組み合わせを再利用
  proTag: {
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
  statusTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  // Pro時のみ、ティールを小さな補助アクセントとして使用
  statusTitlePro: {
    color: color.primaryAccent,
  },
  statusBody: {
    fontSize: 12.5,
    fontWeight: '500',
    color: color.darkSub,
    lineHeight: 18,
  },
  // CTA：既存の黒カード内ボタン（settings.tsxの「現在の旅行」heroBtn）と同じ半透明白ピルを再利用
  actionBtn: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    backgroundColor: 'rgba(255,255,255,0.14)',
    borderRadius: radius.button,
    paddingHorizontal: 14,
    paddingVertical: 9,
    marginTop: 8,
  },
  actionBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  actionBtnChevron: {
    fontSize: 15,
    fontWeight: '700',
    color: color.darkSub,
  },
});
