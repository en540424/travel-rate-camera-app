import { Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { ActionSheet } from '@/components/ui';
import { CurrencyFlagImage } from '@/components/domain/CurrencyFlagImage';
import type { TripRow } from '@/db/queries/trips';
import { useAllHistory } from '@/hooks/use-all-history';
import { useRateNow } from '@/hooks/use-resolved-trip-rate';
import { color, radius } from '@/theme/tokens';
import { computeBudgetStatsFromTotals, EMPTY_BUDGET_TOTALS } from '@/utils/budget-core';
import { useRateLabels } from '@/hooks/use-rate-labels';
import { formatHomeAmount } from '@/utils/format';
import { budgetUnitsForHome, isDomesticTrip, tripHomeCurrency } from '@/utils/home-currency-core';
import { useStaleOk } from '@/hooks/use-active-trip-rate';
import { tripShortRateText } from '@/utils/trip-rate-text';
import { useT } from '@/i18n';

export interface ActiveTripSwitchSheetProps {
  visible: boolean;
  onClose: () => void;
  trips: TripRow[];
  activeTripId: number | null;
  onSelect: (id: number) => void;
  /** 閉じ切った後（iOS専用。ActionSheetの`onDismiss`をそのまま渡す）。続けて別のシートを出すときに使う */
  onDismiss?: () => void;
}

/**
 * アクティブ旅行切り替えシート（design: アクティブ切替）。
 * 既存の switchTrip を呼ぶだけ（旅行切り替えロジックは変更しない）。
 * 各行にレートと残予算（アーカイブ済みは使用額）を併記。
 * 残り予算＝予算−購入済み合計（候補は差し引かない）。集計はSQL（totalsByTrip）で表示上限に依存しない。
 */
export function ActiveTripSwitchSheet({ visible, onClose, trips, activeTripId, onSelect, onDismiss }: ActiveTripSwitchSheetProps) {
  const { totalsByTrip, loaded } = useAllHistory();
  const { height: windowHeight } = useWindowDimensions();
  // このファイルでは旅行の行を `t` と呼ぶ（TripRow）ため、翻訳関数は `tr`
  const tr = useT();
  const rateLabels = useRateLabels();
  // 旅行ごとの使うレートは `resolveTripRate` で決める（`manual_rate` を直接読まない：設計書 §4-2-3）。`now` は自動の旅行がある間だけ1分ごとに進む
  const rateNow = useRateNow(trips.some((trip) => trip.rate_mode === 'auto'));
  const isStaleOk = useStaleOk();

  return (
    <ActionSheet visible={visible} onClose={onClose} onDismiss={onDismiss}>
      <ThemedText style={styles.title}>{tr('tripSwitch.title')}</ThemedText>
      <ThemedText style={styles.subtitle}>{tr('tripSwitch.subtitle')}</ThemedText>

      <ScrollView
        style={{ maxHeight: windowHeight * 0.55 }}
        contentContainerStyle={styles.list}
        showsVerticalScrollIndicator={false}>
        {trips.map((t) => {
          const selected = t.id === activeTripId;
          const archived = t.archived_at != null;
          const totals = totalsByTrip.get(t.id) ?? EMPTY_BUDGET_TOTALS;
          const used = totals.purchasedTotalJpy;
          const remaining = computeBudgetStatsFromTotals(totals, t.budget_jpy, budgetUnitsForHome(t.target_currency)).remainingBudget;
          const ratePart = isDomesticTrip(t) ? tr('rateSetup.hero.domestic') : tripShortRateText(t, rateNow, rateLabels, isStaleOk(t));
          // 合計を読み終えるまで、使った分に依る金額は出さない（0 とみなした残り予算を見せない）
          const moneyPart = !loaded && (archived || t.budget_jpy > 0)
            ? null
            : archived
            ? tr('trip.used', { amount: formatHomeAmount(used, tripHomeCurrency(t)) })
            : t.budget_jpy > 0
              ? tr('home.hero.remaining', { amount: formatHomeAmount(remaining, tripHomeCurrency(t)) })
              : tr('trip.budgetUnset');

          return (
            <Pressable
              key={t.id}
              onPress={() => onSelect(t.id)}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              style={({ pressed }) => [
                styles.row,
                selected && styles.rowSelected,
                archived && styles.rowArchived,
                pressed && styles.rowPressed,
              ]}>
              <View style={styles.rowText}>
                <View style={styles.rowNameLine}>
                  <ThemedText style={styles.rowName} numberOfLines={1}>
                    {t.name}
                  </ThemedText>
                  {archived && (
                    <View style={styles.archivedTag}>
                      <ThemedText style={styles.archivedTagText}>{tr('trip.badge.ended')}</ThemedText>
                    </View>
                  )}
                </View>
                <View style={styles.rowSubLine}>
                  <CurrencyFlagImage currency={t.base_currency} size={13} outlined />
                  <ThemedText style={styles.rowSub} numberOfLines={1}>
                    {moneyPart === null ? ratePart : tr('tripSwitch.rowSub', { rate: ratePart, money: moneyPart })}
                  </ThemedText>
                </View>
              </View>
              {selected && <ThemedText style={styles.check}>✓</ThemedText>}
            </Pressable>
          );
        })}
      </ScrollView>

      <Pressable
        onPress={onClose}
        accessibilityRole="button"
        style={({ pressed }) => [styles.closeBtn, pressed && styles.rowPressed]}>
        <ThemedText style={styles.closeText}>{tr('common.close')}</ThemedText>
      </Pressable>
    </ActionSheet>
  );
}

const styles = StyleSheet.create({
  title: {
    fontSize: 17,
    fontWeight: '700',
    color: color.text,
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 13,
    fontWeight: '500',
    color: color.muted,
    textAlign: 'center',
    marginTop: 4,
    marginBottom: 16,
  },
  list: {
    gap: 10,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: radius.card,
    borderWidth: 1.5,
    borderColor: color.line,
    backgroundColor: color.card,
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  rowSelected: {
    borderColor: color.primary,
    backgroundColor: color.primarySoft2,
  },
  rowArchived: {
    opacity: 0.55,
  },
  rowPressed: {
    opacity: 0.7,
  },
  rowText: {
    flex: 1,
    gap: 3,
  },
  rowNameLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  rowSubLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  rowName: {
    fontSize: 15,
    fontWeight: '700',
    color: color.text,
    flexShrink: 1,
  },
  archivedTag: {
    backgroundColor: color.line2,
    borderRadius: radius.pill,
    paddingHorizontal: 7,
    paddingVertical: 1,
  },
  archivedTagText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: color.muted,
  },
  rowSub: {
    fontSize: 12.5,
    fontWeight: '500',
    color: color.muted,
    fontVariant: ['tabular-nums'],
  },
  check: {
    fontSize: 18,
    fontWeight: '800',
    color: color.primary,
  },
  closeBtn: {
    marginTop: 14,
    borderRadius: radius.card,
    borderWidth: 1.5,
    borderColor: color.inputBorder,
    paddingVertical: 14,
    alignItems: 'center',
  },
  closeText: {
    fontSize: 15,
    fontWeight: '700',
    color: color.body,
  },
});
