import { router } from 'expo-router';
import { useMemo } from 'react';
import { StyleSheet, TouchableOpacity, View, useWindowDimensions } from 'react-native';

import { CurrencyFlagImage } from '@/components/domain/CurrencyFlagImage';
import { CoverPhoto, CoverShade, useTripCover } from '@/components/domain/TripCover';
import { ThemedText } from '@/components/themed-text';
import { FALLBACK_BUDGET_JPY } from '@/constants/camera-screen';
import { tripColorOf } from '@/config/trip-colors';
import type { TripRow } from '@/db/queries/trips';
import type { useActiveTripRate } from '@/hooks/use-active-trip-rate';
import type { useHistory } from '@/hooks/use-history';
import { useRateLabels } from '@/hooks/use-rate-labels';
import { useT } from '@/i18n';
import { color, onTripBase, radius, shadow, tripPalette } from '@/theme/tokens';
import { formatHomeAmount, formatManualRate } from '@/utils/format';
import { isDomesticTrip, tripHomeCurrency } from '@/utils/home-currency-core';
import { rateFormatSource } from '@/utils/rate-source-core';
import { formatTripPeriod } from '@/utils/trip-period-core';
import { getTripStatsForDisplay } from '@/utils/trip-stats';

/**
 * 現在の旅行のカード（見出し・カード・注記）。旅行の読み込み（`useTrips`・`useHistory`・`useActiveTripRate`）は画面がして、値を渡す。
 */
export function CurrentTripCard({
  activeTrip,
  budgetTotals,
  resolvedRate,
  onSwitch,
}: {
  activeTrip: TripRow | null;
  budgetTotals: ReturnType<typeof useHistory>['budgetTotals'];
  /** 使うレート（`useActiveTripRate(activeTrip)` の値） */
  resolvedRate: ReturnType<typeof useActiveTripRate>;
  /** 「旅行を切り替える」を押した時 */
  onSwitch: () => void;
}) {
  const t = useT();
  const rateLabels = useRateLabels();
  const rateSource = rateFormatSource(resolvedRate);

  const tripBudgetJpy = activeTrip?.budget_jpy ?? FALLBACK_BUDGET_JPY;
  // 表示の基準通貨（円の旅行は今と同じ円の表示）
  const homeCurrency = activeTrip ? tripHomeCurrency(activeTrip) : 'JPY';
  const stats = useMemo(
    // 第4引数：旅行の基準通貨（小数の基準通貨だけ残り予算を最小単位で引く。円の旅行は今の式のまま・GX-06 段階 c-2）
    () => getTripStatsForDisplay(budgetTotals, tripBudgetJpy, activeTrip?.id, activeTrip?.target_currency),
    [budgetTotals, tripBudgetJpy, activeTrip?.id, activeTrip?.target_currency],
  );

  // 月日の並びは辞書（date.monthDayShort）が持つ（GX-17）
  const dateRange = activeTrip ? formatTripPeriod(activeTrip.started_at, activeTrip.ended_at, t) : null;
  const tripColor = tripPalette[tripColorOf(activeTrip)].base;
  const { cover, onError } = useTripCover(activeTrip);
  const large = useWindowDimensions().fontScale >= 1.35;

  const top = activeTrip && (
    <View style={styles.heroTopRow}>
      <View style={styles.heroNameWrap}>
        <ThemedText style={styles.heroName} numberOfLines={large || cover ? undefined : 1}>
          {activeTrip.name}
        </ThemedText>
        <View style={styles.heroBadge}>
          <ThemedText style={[styles.heroBadgeText, { color: tripColor }]}>{t('trip.badge.inUse')}</ThemedText>
        </View>
      </View>
      {isDomesticTrip(activeTrip) ? (
        <View style={styles.heroCurrencyRow}>
          <CurrencyFlagImage currency={homeCurrency} size={13} outlined />
          <ThemedText style={styles.heroCurrency}>{t('rateSetup.hero.domestic')}</ThemedText>
        </View>
      ) : (
        <ThemedText style={styles.heroCurrency}>
          {`${activeTrip.base_currency} → ${homeCurrency}`}
        </ThemedText>
      )}
    </View>
  );
  const budget = activeTrip && (
    <View style={[styles.heroBudgetRow, large && styles.heroWrap]}>
      <View style={styles.heroBudgetCol}>
        <ThemedText style={styles.heroBudgetLabel}>{t('history.summary.remainingBudget')}</ThemedText>
        <ThemedText
          style={styles.heroBudgetValue}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.6}>
          {tripBudgetJpy > 0 ? formatHomeAmount(stats.remainingBudget, homeCurrency) : t('trip.budgetUnset')}
        </ThemedText>
      </View>
      <View style={styles.heroRateCol}>
        <ThemedText style={styles.heroRate}>
          {isDomesticTrip(activeTrip)
            ? homeCurrency === 'JPY'
              ? t('trip.homeOnly.jpy')
              : t('trip.homeOnly', { currency: homeCurrency })
            : resolvedRate != null && resolvedRate.rate > 0
              ? formatManualRate(resolvedRate.rate, activeTrip.base_currency, homeCurrency, rateLabels, rateSource)
              : t('converter.rateUnset')}
        </ThemedText>
        {dateRange != null && <ThemedText style={styles.heroDate}>{dateRange}</ThemedText>}
      </View>
    </View>
  );
  const actions = activeTrip && (
    <View style={styles.heroActions}>
      <TouchableOpacity
        style={[styles.heroAction, styles.heroActionSolid]}
        onPress={() => router.push({ pathname: '/trip-edit', params: { id: String(activeTrip.id) } })}
        accessibilityRole="button"
        activeOpacity={0.8}>
        <ThemedText style={[styles.heroActionText, { color: tripColor }]}>{t('trip.action.edit')}</ThemedText>
      </TouchableOpacity>
      <TouchableOpacity
        style={[styles.heroAction, styles.heroActionOutline]}
        onPress={onSwitch}
        accessibilityRole="button"
        activeOpacity={0.8}>
        <ThemedText style={[styles.heroActionText, { color: onTripBase.text }]}>{t('settings.hero.switch')}</ThemedText>
      </TouchableOpacity>
    </View>
  );

  return (
    <View style={styles.group}>
      <ThemedText style={styles.groupLabel}>{t('settings.currentTrip.label')}</ThemedText>
      {activeTrip ? (
        cover ? (
          <View style={[styles.coverHero, { backgroundColor: tripColor }]}>
            <View style={styles.coverFrame}>
              <CoverPhoto {...cover} onError={onError} />
              <CoverShade fade={60} style={styles.coverBody}>
                {top}
                {budget}
                {actions}
              </CoverShade>
            </View>
          </View>
        ) : (
          <View style={[styles.hero, { backgroundColor: tripColor }]}>
            {top}
            {budget}
            {actions}
          </View>
        )
      ) : (
        <View style={styles.hero}>
          <ThemedText style={styles.heroName}>{t('settings.hero.empty.title')}</ThemedText>
          <ThemedText style={styles.heroEmptyBody}>
            {t('settings.hero.empty.body')}
          </ThemedText>
          <TouchableOpacity
            style={styles.heroBtn}
            onPress={() => router.push('/trip-create')}
            accessibilityRole="button"
            activeOpacity={0.8}>
            <ThemedText style={styles.heroBtnText}>{t('settings.hero.empty.create')}</ThemedText>
          </TouchableOpacity>
        </View>
      )}
      {activeTrip != null && (
        <ThemedText style={styles.groupCaption}>
          {t('settings.hero.caption')}
        </ThemedText>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  // ── セクションのまとまり（見出し／カード／補足文を1ブロックとして扱う） ──
  group: { gap: 8 },
  groupLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: color.muted,
    letterSpacing: 0.3,
    paddingHorizontal: 4,
  },
  groupCaption: {
    fontSize: 12,
    fontWeight: '500',
    color: color.muted,
    lineHeight: 17,
    paddingHorizontal: 4,
  },

  // ── 現在の旅行（地は旅行の色で、上の文字は純白だけ。旅行が無い時は濃い色） ──
  hero: {
    backgroundColor: color.dark,
    borderRadius: radius.cardLg,
    padding: 18,
    gap: 16,
    ...shadow.raised,
  },
  // 名前の行を先に取り、通貨が入らない時は次の行へ送る
  heroTopRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  heroNameWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    flexShrink: 1,
  },
  heroName: {
    fontSize: 19,
    fontWeight: '700',
    color: '#FFFFFF',
    letterSpacing: -0.2,
    flexShrink: 1,
  },
  heroBadge: {
    backgroundColor: color.card,
    borderRadius: radius.pill,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  heroBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  heroCurrencyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  heroCurrency: {
    fontSize: 13,
    fontWeight: '700',
    color: onTripBase.text,
    flexShrink: 0,
  },
  heroEmptyBody: {
    fontSize: 13,
    fontWeight: '500',
    color: color.darkSub,
    lineHeight: 20,
  },
  heroBudgetRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 12,
  },
  heroBudgetCol: { flexShrink: 1 },
  heroWrap: { flexWrap: 'wrap' },
  heroBudgetLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: onTripBase.text,
    marginBottom: 2,
  },
  heroBudgetValue: {
    fontSize: 30,
    lineHeight: 36,
    fontWeight: '700',
    color: '#FFFFFF',
    letterSpacing: -0.4,
    fontVariant: ['tabular-nums'],
  },
  heroRateCol: { alignItems: 'flex-end', gap: 2 },
  heroRate: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
    color: onTripBase.text,
    fontVariant: ['tabular-nums'],
  },
  heroDate: {
    fontSize: 12,
    fontWeight: '500',
    color: onTripBase.text,
    fontVariant: ['tabular-nums'],
  },
  // 長い言語・狭い幅で 2 つが入らない時は、縦に並ぶ
  heroActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  heroAction: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 'auto',
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: radius.button,
    borderWidth: 1,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  heroActionSolid: { backgroundColor: color.card, borderColor: color.card },
  heroActionOutline: { backgroundColor: 'transparent', borderColor: onTripBase.outline },
  heroActionText: {
    fontSize: 14,
    fontWeight: '700',
    textAlign: 'center',
  },
  // 影は外側、写真を角丸で切るのは内側（同じ View に両方を置くと iPhone で影が消える）
  coverHero: { borderRadius: radius.cardLg, ...shadow.raised },
  // 上の 60 は、薄くなる帯が切れない分
  coverFrame: { borderRadius: radius.cardLg, overflow: 'hidden', minHeight: 276, paddingTop: 60, justifyContent: 'flex-end' },
  coverBody: { padding: 18, gap: 16 },
  heroBtn: {
    flex: 1,
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderRadius: radius.button,
    paddingVertical: 12,
    alignItems: 'center',
  },
  heroBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
