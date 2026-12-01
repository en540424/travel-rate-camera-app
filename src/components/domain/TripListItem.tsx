import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { SectionCard } from '@/components/ui';
import { CurrencyFlagImage } from '@/components/domain/CurrencyFlagImage';
import type { CurrencyCode } from '@/constants/currencies';
import { color, spacing, typography } from '@/theme/tokens';
import { useRateLabels } from '@/hooks/use-rate-labels';
import { formatHomeAmount, formatTripRate } from '@/utils/format';
import { useT } from '@/i18n';

export interface TripListItemProps {
  name: string;
  currency: CurrencyCode;
  rate: number;
  budgetJpy: number;
  /** 進行中の旅行か */
  isActive?: boolean;
  /** 選択中（旅行切替シートなど） */
  selected?: boolean;
  /** 基準通貨（旅行の `target_currency`）。省略は円（今までと同じ表示） */
  homeCurrency?: string;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
}

/** 旅行の行（一覧/切替シート）。選択時はprimary枠＋チェック。TripRow相当 */
export function TripListItem({
  name,
  currency,
  rate,
  budgetJpy,
  isActive = false,
  selected = false,
  homeCurrency,
  onPress,
  style,
}: TripListItemProps) {
  const t = useT();
  const rateLabels = useRateLabels();
  return (
    <Pressable onPress={onPress} disabled={onPress == null}>
      <SectionCard padding={spacing.md} style={[styles.container, selected && styles.selected, style]}>
        <CurrencyFlagImage currency={currency} size={22} outlined />
        <View style={styles.body}>
          <View style={styles.nameRow}>
            <Text style={styles.name} numberOfLines={1}>
              {name}
            </Text>
            {isActive && (
              <View style={styles.activeBadge}>
                <Text style={styles.activeBadgeText}>{t('tripListItem.active')}</Text>
              </View>
            )}
          </View>
          <Text style={styles.meta}>
            {t('tripListItem.meta', { rate: formatTripRate(rate, currency, homeCurrency, rateLabels), budget: formatHomeAmount(budgetJpy, homeCurrency) })}
          </Text>
        </View>
        {selected && <View style={styles.check} />}
      </SectionCard>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  selected: {
    borderColor: color.primary,
    backgroundColor: color.primarySoft,
  },
  body: {
    flex: 1,
    gap: 2,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  name: {
    ...typography.bodyLg,
    color: color.text,
    flexShrink: 1,
  },
  meta: {
    ...typography.caption,
    color: color.muted,
    fontVariant: ['tabular-nums'],
  },
  activeBadge: {
    backgroundColor: color.primarySoft,
    borderRadius: 999,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
  activeBadgeText: {
    ...typography.caption,
    color: color.primaryDark,
  },
  check: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: color.primary,
  },
});
