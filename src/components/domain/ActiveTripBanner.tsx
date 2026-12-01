import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { CurrencyFlagImage } from '@/components/domain/CurrencyFlagImage';
import type { CurrencyCode } from '@/constants/currencies';
import { color, radius, spacing, typography } from '@/theme/tokens';
import { useRateLabels } from '@/hooks/use-rate-labels';
import { formatHomeAmount, formatTripRate } from '@/utils/format';
import { useT } from '@/i18n';

export interface ActiveTripBannerProps {
  tripName: string;
  currency: CurrencyCode;
  rate: number;
  budgetJpy: number;
  /** 指定すると「残り」を右側に表示 */
  remainingBudgetJpy?: number;
  /** 基準通貨（旅行の `target_currency`）。省略は円（今までと同じ表示） */
  homeCurrency?: string;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
}

/** 現在の旅行カード（黒ヒーロー型）。旅行名・通貨・レート・予算/残予算。TripCard相当 */
export function ActiveTripBanner({
  tripName,
  currency,
  rate,
  budgetJpy,
  remainingBudgetJpy,
  homeCurrency,
  onPress,
  style,
}: ActiveTripBannerProps) {
  const t = useT();
  const rateLabels = useRateLabels();
  return (
    <Pressable onPress={onPress} disabled={onPress == null} style={[styles.container, style]}>
      <View style={styles.header}>
        <CurrencyFlagImage currency={currency} size={20} outlined />
        <Text style={styles.name} numberOfLines={1}>
          {tripName}
        </Text>
      </View>
      <Text style={styles.rate}>{formatTripRate(rate, currency, homeCurrency, rateLabels)}</Text>
      <View style={styles.budgetRow}>
        <View>
          <Text style={styles.budgetLabel}>{t('tripCreated.summary.budget')}</Text>
          <Text style={styles.budgetValue}>{formatHomeAmount(budgetJpy, homeCurrency)}</Text>
        </View>
        {remainingBudgetJpy != null && (
          <View style={styles.budgetItemRight}>
            <Text style={styles.budgetLabel}>{t('home.summary.remainingLabel')}</Text>
            <Text style={[styles.budgetValue, styles.remaining]}>{formatHomeAmount(remainingBudgetJpy, homeCurrency)}</Text>
          </View>
        )}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: color.dark,
    borderRadius: radius.cardLg,
    padding: spacing.xl,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  name: {
    ...typography.h2,
    color: '#FFFFFF',
    flexShrink: 1,
  },
  rate: {
    ...typography.body,
    color: color.darkSub,
    marginBottom: spacing.lg,
    fontVariant: ['tabular-nums'],
  },
  budgetRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  budgetItemRight: {
    alignItems: 'flex-end',
  },
  budgetLabel: {
    ...typography.caption,
    color: color.darkMuted,
    marginBottom: 2,
  },
  budgetValue: {
    ...typography.h2,
    color: '#FFFFFF',
    fontVariant: ['tabular-nums'],
  },
  remaining: {
    color: color.primaryAccent,
  },
});
