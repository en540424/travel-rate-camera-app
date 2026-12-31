import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { CategoryAggregateRow } from '@/config/categories';
import { useT } from '@/i18n';
import { categoryColor, color, radius, shadow, spacing } from '@/theme/tokens';
import { buildShareLabels } from '@/utils/analytics-core';
import { formatHomeAmount } from '@/utils/format';

import { ProFeatureBadge } from './ProFeatureBadge';

export interface CategorySpendCardProps {
  /** 例：「今月のカテゴリー別」 */
  title: string;
  /** `aggregateByCategory`の結果（金額の降順。同額は定義順・未分類は最後） */
  rows: readonly CategoryAggregateRow[];
  /** 同じ期間の購入済み合計（上のまとめと同じ値）。内訳の見出しに出す */
  purchasedTotal: number;
  isPro: boolean;
  /** 無料版の「Proプランを見る」 */
  onPressPro: () => void;
  /** 金額の基準通貨（主な基準通貨。GX-06 S4・S5）。省略時は円＝今の表示 */
  homeCurrency?: string;
  /**
   * 主な基準通貨以外に購入済みの記録がある通貨があるか（`otherHomeHasPurchased`）。空の時の文だけを言い換える。
   * 省略・false＝今の「この期間の購入済み記録はまだありません」（記録がすべて円なら常に false）
   */
  otherHomeHasPurchased?: boolean;
}

/**
 * 分析画面のカテゴリー別（割合の帯と一覧）。**集計はPro**、カテゴリーの保存自体は無料版でも使える。
 *
 * - Pro：いちばん上に、金額の割合で分けた色の帯1本（0円より大きい部分は最低3px。飾りで、読み上げは一覧が持つ）。
 *   下の一覧は1カテゴリー2行（1行目＝色の印・名前・金額、2行目＝件数と%）。入りきらない時は折り返す
 * - 未分類（カテゴリーを選ばずに保存した記録）の行があるときだけ説明を1行出す
 * - 無料版：実際の集計値は一切出さず（ぼかしも使わない）、説明＋Pro導線だけの小さなカードにする
 */
export function CategorySpendCard({
  title,
  rows,
  purchasedTotal,
  isPro,
  onPressPro,
  homeCurrency,
  otherHomeHasPurchased = false,
}: CategorySpendCardProps) {
  return (
    <View style={styles.card}>
      <View style={styles.titleRow}>
        <Text style={styles.title} numberOfLines={1}>
          {title}
        </Text>
        {!isPro && <ProFeatureBadge />}
      </View>

      {isPro ? (
        <ProContent
          rows={rows}
          purchasedTotal={purchasedTotal}
          homeCurrency={homeCurrency}
          otherHomeHasPurchased={otherHomeHasPurchased}
        />
      ) : (
        <LockedContent onPressPro={onPressPro} />
      )}
    </View>
  );
}

function ProContent({
  rows,
  purchasedTotal,
  homeCurrency,
  otherHomeHasPurchased,
}: {
  rows: readonly CategoryAggregateRow[];
  purchasedTotal: number;
  homeCurrency?: string;
  otherHomeHasPurchased: boolean;
}) {
  const t = useT();
  if (rows.length === 0) {
    // 別の通貨に購入済みがある時だけ「主な通貨には無い」と分かる文にする（記録がすべて円なら今の文字列）
    return (
      <Text style={styles.emptyText}>
        {otherHomeHasPurchased
          ? t('totals.noPurchasedInHome')
          : t('categoryCard.empty')}
      </Text>
    );
  }

  const shareLabels = buildShareLabels(rows.map((r) => r.total));
  const hasUncategorized = rows.some((r) => r.id === null);

  return (
    <>
      <Text style={styles.subtitle}>
        {t('categoryCard.subtitle', { amount: formatHomeAmount(purchasedTotal, homeCurrency) })}
      </Text>
      {rows.some((r) => r.total > 0) && (
        <View style={styles.band} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {rows
            .filter((r) => r.total > 0)
            .map((r) => (
              <View
                key={r.id ?? 'none'}
                style={[styles.bandPart, { flexGrow: r.share * 100, backgroundColor: categoryColor[r.id ?? 'none'].chart }]}
              />
            ))}
        </View>
      )}
      <View style={styles.list}>
        {rows.map((r, i) => {
          return (
            <View
              key={r.id ?? 'uncategorized'}
              style={styles.row}
              accessible
              accessibilityLabel={t('categoryCard.row.a11y', {
                label: t(r.labelKey),
                amount: formatHomeAmount(r.total, homeCurrency),
                share: shareLabels[i],
                count: r.count,
              })}>
              <View style={styles.rowTop}>
                {/* 色の印と名前はまとめて折り返す（印だけが前の行に残らない） */}
                <View style={styles.rowName}>
                  <View style={[styles.rowMark, { backgroundColor: categoryColor[r.id ?? 'none'].chart }]} />
                  <Text style={styles.rowLabel}>{t(r.labelKey)}</Text>
                </View>
                <Text style={styles.rowAmount} numberOfLines={1}>
                  {formatHomeAmount(r.total, homeCurrency)}
                </Text>
              </View>
              <View style={styles.rowBottom}>
                <Text style={styles.rowCount} numberOfLines={1}>
                  {t('count.records', { count: r.count })}
                </Text>
                <Text style={styles.rowShare} numberOfLines={1}>
                  {shareLabels[i]}
                </Text>
              </View>
            </View>
          );
        })}
      </View>
      {hasUncategorized && (
        <Text style={styles.footnote}>
          {t('categoryCard.footnote.uncategorized')}
        </Text>
      )}
    </>
  );
}

function LockedContent({ onPressPro }: { onPressPro: () => void }) {
  const t = useT();
  return (
    <>
      <Text style={styles.lockedNote}>
        {t('categoryCard.locked.note')}
      </Text>
      {/* ProFeatureBadge自体は購入導線を持たない部品なので、ボタンで/proへ送る */}
      <Pressable
        onPress={onPressPro}
        style={({ pressed }) => [styles.lockedCta, pressed && styles.lockedCtaPressed]}
        accessibilityRole="button"
        accessibilityLabel={t('categoryCard.locked.cta')}>
        <Text style={styles.lockedCtaText}>{t('categoryCard.locked.cta')}</Text>
      </Pressable>
    </>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: color.card,
    borderRadius: radius.cardLg,
    borderWidth: 1,
    borderColor: color.line,
    padding: 16,
    ...shadow.card,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  title: {
    flexShrink: 1,
    fontSize: 15,
    fontWeight: '700',
    color: color.text,
  },
  subtitle: {
    marginTop: 3,
    fontSize: 12,
    fontWeight: '500',
    color: color.muted,
    fontVariant: ['tabular-nums'],
  },
  emptyText: {
    fontSize: 12,
    color: color.muted,
    textAlign: 'center',
    paddingVertical: 20,
  },

  // ── Pro：割合の帯とカテゴリー行 ──
  band: { flexDirection: 'row', gap: 1, height: 13, marginTop: 14, borderRadius: 7, overflow: 'hidden' },
  bandPart: { flexBasis: 0, minWidth: 3 },
  list: { marginTop: 14, gap: 14 },
  row: { gap: 2 },
  rowTop: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 8, rowGap: 2 },
  rowName: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1, maxWidth: '100%' },
  rowMark: { width: 10, height: 10, borderRadius: 3 },
  rowLabel: {
    flexShrink: 1,
    fontSize: 14,
    fontWeight: '700',
    color: color.text,
  },
  rowAmount: {
    marginLeft: 'auto',
    flexShrink: 0,
    fontSize: 15,
    fontWeight: '700',
    color: color.text,
    letterSpacing: -0.2,
    fontVariant: ['tabular-nums'],
  },
  // 2行目は名前の書き出しに合わせる（色の印10＋間8）
  rowBottom: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: 10, paddingLeft: 18 },
  rowCount: {
    fontSize: 11,
    fontWeight: '600',
    color: color.muted,
    fontVariant: ['tabular-nums'],
  },
  rowShare: {
    marginLeft: 'auto',
    fontSize: 12,
    fontWeight: '700',
    color: color.muted,
    fontVariant: ['tabular-nums'],
  },
  footnote: {
    marginTop: 14,
    fontSize: 11,
    lineHeight: 16,
    color: color.muted,
  },

  // ── 無料版：説明＋Pro導線 ──
  lockedNote: {
    marginTop: 10,
    fontSize: 12,
    lineHeight: 19,
    color: color.body,
  },
  lockedCta: {
    marginTop: 12,
    minHeight: 44,
    paddingVertical: 11,
    borderRadius: radius.button,
    borderWidth: 1.5,
    borderColor: color.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lockedCtaPressed: { opacity: 0.85 },
  lockedCtaText: {
    fontSize: 14,
    fontWeight: '700',
    color: color.primaryDark,
  },
});
