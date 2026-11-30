import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { useT } from '@/i18n';
import { color } from '@/theme/tokens';
import { formatHomeAmount } from '@/utils/format';
import type { HomeCurrencyTotals } from '@/utils/home-currency-core';

export interface OtherHomeTotalsProps {
  /** 主な基準通貨以外の通貨ごとの合計（`homeTotalsByCurrency(rows, primary)`）。空なら何も出さない */
  items: readonly HomeCurrencyTotals[];
  style?: StyleProp<ViewStyle>;
}

/**
 * 全旅行の横断の集計（分析・カレンダー）で、主な基準通貨と違う基準通貨の記録の合計を通貨ごとに1行ずつ出す
 * （GX-06 S4・S5・設計書 §5）。違う通貨の額は足さず、上の合計にも含めない。
 * 記録の基準通貨が1種類だけ（今の利用者はすべて円）の時は `items` が空で、何も描かない＝画面は今と同じ。
 */
export function OtherHomeTotals({ items, style }: OtherHomeTotalsProps) {
  const t = useT();
  if (items.length === 0) return null;
  return (
    <View style={[styles.box, style]}>
      <Text style={styles.title}>{t('totals.otherHome.title')}</Text>
      {items.map((item) => (
        <Text key={item.currency} style={styles.row}>
          {t('totals.otherHome.row', {
            currency: item.currency,
            purchased: formatHomeAmount(item.totals.purchasedTotalJpy, item.currency),
            candidate: formatHomeAmount(item.totals.candidateTotalJpy, item.currency),
            purchasedCount: t('count.records', { count: item.totals.purchasedCount }),
            candidateCount: t('count.records', { count: item.totals.candidateCount }),
          })}
        </Text>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: 2 },
  title: {
    fontSize: 11,
    lineHeight: 15,
    fontWeight: '600',
    color: color.muted,
  },
  row: {
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '600',
    color: color.body,
    fontVariant: ['tabular-nums'],
  },
});
