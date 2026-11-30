import { Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { ActionSheet } from '@/components/ui';
import { CurrencyFlagImage } from '@/components/domain/CurrencyFlagImage';
import type { TripRow } from '@/db/queries/trips';
import { useAllHistory } from '@/hooks/use-all-history';
import { color, radius } from '@/theme/tokens';
import { computeBudgetStatsFromTotals, EMPTY_BUDGET_TOTALS } from '@/utils/budget-core';
import { formatHomeAmount, formatShortRate } from '@/utils/format';
import { budgetUnitsForHome, isDomesticTrip, tripHomeCurrency } from '@/utils/home-currency-core';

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
  const { totalsByTrip } = useAllHistory();
  const { height: windowHeight } = useWindowDimensions();

  return (
    <ActionSheet visible={visible} onClose={onClose} onDismiss={onDismiss}>
      <ThemedText style={styles.title}>使う旅行を切り替え</ThemedText>
      <ThemedText style={styles.subtitle}>カメラと履歴が、選んだ旅行に切り替わります</ThemedText>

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
          const ratePart = isDomesticTrip(t) ? '国内' : formatShortRate(t.manual_rate, t.base_currency, tripHomeCurrency(t));
          const moneyPart = archived
            ? `使用 ${formatHomeAmount(used, tripHomeCurrency(t))}`
            : t.budget_jpy > 0
              ? `残り ${formatHomeAmount(remaining, tripHomeCurrency(t))}`
              : '予算未設定';

          return (
            <Pressable
              key={t.id}
              onPress={() => onSelect(t.id)}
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
                      <ThemedText style={styles.archivedTagText}>終了</ThemedText>
                    </View>
                  )}
                </View>
                <View style={styles.rowSubLine}>
                  <CurrencyFlagImage currency={t.base_currency} size={13} outlined />
                  <ThemedText style={styles.rowSub} numberOfLines={1}>
                    {ratePart}・{moneyPart}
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
        style={({ pressed }) => [styles.closeBtn, pressed && styles.rowPressed]}>
        <ThemedText style={styles.closeText}>閉じる</ThemedText>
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
