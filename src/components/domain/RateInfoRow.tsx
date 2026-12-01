import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { CurrencyFlagImage } from '@/components/domain/CurrencyFlagImage';
import type { CurrencyCode } from '@/constants/currencies';
import { color, radius, spacing, typography } from '@/theme/tokens';
import { useRateLabels } from '@/hooks/use-rate-labels';
import { formatTripRate } from '@/utils/format';

export interface RateInfoRowProps {
  currency: CurrencyCode;
  rate: number;
  /** 基準通貨（旅行の `target_currency`）。省略は円（今までと同じ表示） */
  homeCurrency?: string;
  style?: StyleProp<ViewStyle>;
}

/** 「1 USD = ¥150.00」のレート確認行。RatePreviewCard相当 */
export function RateInfoRow({ currency, rate, homeCurrency, style }: RateInfoRowProps) {
  const rateLabels = useRateLabels();
  return (
    <View style={[styles.container, style]}>
      <CurrencyFlagImage currency={currency} size={16} outlined />
      <Text style={styles.text}>{formatTripRate(rate, currency, homeCurrency, rateLabels)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: color.primarySoft,
    borderRadius: radius.chip,
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.md,
    alignSelf: 'flex-start',
  },
  text: {
    ...typography.label,
    color: color.primaryDark,
    fontVariant: ['tabular-nums'],
  },
});
