import { router } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { GhostButton, LineIcon, PrimaryButton, SecondaryButton } from '@/components/ui';
import { useTrips } from '@/hooks/use-trips';
import { button, color, radius, shadow } from '@/theme/tokens';
import { useRateLabels } from '@/hooks/use-rate-labels';
import { useActiveTripRate } from '@/hooks/use-active-trip-rate';
import { formatHomeAmount, formatManualRate } from '@/utils/format';
import { isDomesticTrip, tripHomeCurrency } from '@/utils/home-currency-core';
import { rateFormatSource } from '@/utils/rate-source-core';
import { type TypedTranslator, useT } from '@/i18n';
import { formatTripPeriod } from '@/utils/trip-period-core';

function dateRange(start: string | null, end: string | null, t: TypedTranslator): string {
  // 月日の並びは辞書（date.monthDayShort）が持つ（GX-17）
  return formatTripPeriod(start, end, t) ?? t('tripCreated.unset');
}

export default function TripCreatedScreen() {
  const { activeTrip } = useTrips();
  const t = useT();
  const rateLabels = useRateLabels();
  // 表示の基準通貨（円の旅行は今と同じ文字列・GX-06 S2）
  const homeCurrency = activeTrip ? tripHomeCurrency(activeTrip) : 'JPY';
  // 使うレート（自動の旅行は自動の値。手動・国内の旅行は今の `manual_rate` と同じ値。設計書 §4-2-3）
  const resolvedRate = useActiveTripRate(activeTrip);
  const tripRate = resolvedRate?.rate ?? 0;

  // レート必須の通貨で未設定（0）のまま作成された場合だけ強く誘導する（通常は作成時にレート入力が必須のため基本発生しない想定）。
  const rateNeedsSetup = !!activeTrip && !isDomesticTrip(activeTrip) && tripRate <= 0;

  function openCamera() {
    router.dismissAll();
    router.navigate('/');
  }
  function openList() {
    router.dismissAll();
    router.navigate('/trip-list');
  }
  function openRateSetup() {
    router.dismissAll();
    router.navigate('/rate-setup');
  }

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.checkWrap}>
          <View style={styles.check}><ThemedText style={styles.checkMark} accessible={false}>✓</ThemedText></View>
        </View>

        <ThemedText style={styles.title}>
          {activeTrip ? t('tripCreated.title.named', { name: activeTrip.name }) : t('tripCreated.title.plain')}
        </ThemedText>
        <ThemedText style={styles.body}>
          {homeCurrency === 'JPY'
            ? t('tripCreated.body.jpy')
            : t('tripCreated.body', { currency: homeCurrency })}
        </ThemedText>

        {activeTrip && (
          <View style={styles.summary}>
            <View style={styles.sumRow}>
              <ThemedText style={styles.sumLabel}>{t('tripCreated.summary.rate')}</ThemedText>
              <ThemedText style={[styles.sumValue, rateNeedsSetup && styles.sumValueWarn]}>
                {isDomesticTrip(activeTrip)
                  ? homeCurrency === 'JPY'
                    ? t('trip.homeOnly.jpy')
                    : t('trip.homeOnly', { currency: homeCurrency })
                  : tripRate > 0
                    ? formatManualRate(tripRate, activeTrip.base_currency, homeCurrency, rateLabels, rateFormatSource(resolvedRate))
                    : t('tripCreated.unset')}
              </ThemedText>
            </View>
            <View style={styles.sumSep} />
            <View style={styles.sumRow}>
              <ThemedText style={styles.sumLabel}>{t('tripCreated.summary.budget')}</ThemedText>
              <ThemedText style={styles.sumValue}>
                {activeTrip.budget_jpy > 0 ? formatHomeAmount(activeTrip.budget_jpy, tripHomeCurrency(activeTrip)) : t('tripCreated.unset')}
              </ThemedText>
            </View>
            <View style={styles.sumSep} />
            <View style={styles.sumRow}>
              <ThemedText style={styles.sumLabel}>{t('tripCreated.summary.period')}</ThemedText>
              <ThemedText style={styles.sumValue}>{dateRange(activeTrip.started_at, activeTrip.ended_at, t)}</ThemedText>
            </View>
          </View>
        )}

        {rateNeedsSetup ? (
          <ThemedText style={styles.rateHintWarn}>
            {homeCurrency === 'JPY'
              ? t('tripCreated.rateHintWarn.jpy')
              : t('tripCreated.rateHintWarn', { currency: homeCurrency })}
          </ThemedText>
        ) : (
          activeTrip && !isDomesticTrip(activeTrip) && (
            <ThemedText style={styles.rateHint}>
              {t('tripCreated.rateHint')}
            </ThemedText>
          )
        )}

        <View style={styles.actions}>
          {rateNeedsSetup ? (
            <SecondaryButton title={t('tripCreated.button.setRate')} onPress={openRateSetup} />
          ) : null}
          <PrimaryButton title={t('tripCreated.button.camera')} onPress={openCamera} icon={<LineIcon name={{ ios: 'camera', android: 'photo_camera', web: 'photo_camera' }} color={button.primary.fg} size={18} />} />
          <GhostButton title={t('tripCreated.button.list')} onPress={openList} />
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bgScreen },
  scroll: { padding: 24, paddingTop: 48, gap: 12, alignItems: 'center', maxWidth: 480, width: '100%', alignSelf: 'center' },
  checkWrap: { marginBottom: 8 },
  check: { width: 72, height: 72, borderRadius: 36, backgroundColor: color.primarySoft, alignItems: 'center', justifyContent: 'center' },
  checkMark: { fontSize: 36, fontWeight: '800', color: color.primary },
  title: { fontSize: 20, fontWeight: '700', color: color.text, textAlign: 'center', letterSpacing: -0.3 },
  body: { fontSize: 13.5, fontWeight: '500', color: color.muted, textAlign: 'center', lineHeight: 21, paddingHorizontal: 8 },
  summary: {
    width: '100%', backgroundColor: color.card, borderRadius: radius.card, borderWidth: 1, borderColor: color.line,
    marginTop: 8, ...shadow.card,
  },
  sumRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 14, paddingHorizontal: 16 },
  sumLabel: { fontSize: 13, fontWeight: '600', color: color.muted },
  sumValue: { fontSize: 14, fontWeight: '700', color: color.text, fontVariant: ['tabular-nums'] },
  sumSep: { height: StyleSheet.hairlineWidth, backgroundColor: color.line2, marginLeft: 16 },
  sumValueWarn: { color: color.candidateText },
  rateHint: { fontSize: 12, fontWeight: '500', color: color.muted, textAlign: 'center', marginTop: 8, paddingHorizontal: 8 },
  rateHintWarn: {
    fontSize: 12.5, fontWeight: '600', color: color.candidateText, textAlign: 'center',
    marginTop: 10, paddingHorizontal: 12,
  },
  actions: { width: '100%', gap: 10, marginTop: 16 },
});
