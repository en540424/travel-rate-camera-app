import { router } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { GhostButton, PrimaryButton, SecondaryButton } from '@/components/ui';
import { useTrips } from '@/hooks/use-trips';
import { color, radius, shadow } from '@/theme/tokens';
import { formatHomeAmount, formatManualRate } from '@/utils/format';
import { isDomesticTrip, tripHomeCurrency } from '@/utils/home-currency-core';
import { useT } from '@/i18n';

function dateRange(start: string | null, end: string | null): string {
  const fmt = (s: string) => {
    const [, m, d] = s.split('-');
    return m && d ? `${parseInt(m, 10)}/${parseInt(d, 10)}` : s;
  };
  if (start && end) return `${fmt(start)} – ${fmt(end)}`;
  if (start) return `${fmt(start)} –`;
  return '未設定';
}

export default function TripCreatedScreen() {
  const { activeTrip } = useTrips();
  const t = useT();
  // 表示の基準通貨（円の旅行は今と同じ文字列・GX-06 S2）
  const homeCurrency = activeTrip ? tripHomeCurrency(activeTrip) : 'JPY';

  // レート必須の通貨で未設定（0）のまま作成された場合だけ強く誘導する（通常は作成時にレート入力が必須のため基本発生しない想定）。
  const rateNeedsSetup = !!activeTrip && !isDomesticTrip(activeTrip) && activeTrip.manual_rate <= 0;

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
          <View style={styles.check}><ThemedText style={styles.checkMark}>✓</ThemedText></View>
        </View>

        <ThemedText style={styles.title}>
          {activeTrip ? `${activeTrip.name} を作成しました` : '旅行を作成しました'}
        </ThemedText>
        <ThemedText style={styles.body}>
          {homeCurrency === 'JPY'
            ? 'この旅行がアクティブになりました。カメラで読み取った価格は円換算で記録されます。'
            : t('tripCreated.body', { currency: homeCurrency })}
        </ThemedText>

        {activeTrip && (
          <View style={styles.summary}>
            <View style={styles.sumRow}>
              <ThemedText style={styles.sumLabel}>レート</ThemedText>
              <ThemedText style={[styles.sumValue, rateNeedsSetup && styles.sumValueWarn]}>
                {isDomesticTrip(activeTrip)
                  ? homeCurrency === 'JPY'
                    ? '円のみ'
                    : t('trip.homeOnly', { currency: homeCurrency })
                  : activeTrip.manual_rate > 0
                    ? formatManualRate(activeTrip.manual_rate, activeTrip.base_currency, homeCurrency)
                    : '未設定'}
              </ThemedText>
            </View>
            <View style={styles.sumSep} />
            <View style={styles.sumRow}>
              <ThemedText style={styles.sumLabel}>予算</ThemedText>
              <ThemedText style={styles.sumValue}>
                {activeTrip.budget_jpy > 0 ? formatHomeAmount(activeTrip.budget_jpy, tripHomeCurrency(activeTrip)) : '未設定'}
              </ThemedText>
            </View>
            <View style={styles.sumSep} />
            <View style={styles.sumRow}>
              <ThemedText style={styles.sumLabel}>期間</ThemedText>
              <ThemedText style={styles.sumValue}>{dateRange(activeTrip.started_at, activeTrip.ended_at)}</ThemedText>
            </View>
          </View>
        )}

        {rateNeedsSetup ? (
          <ThemedText style={styles.rateHintWarn}>
            {homeCurrency === 'JPY'
              ? 'この旅行で使うレートを設定してください。設定するまで円換算は表示されません。'
              : t('tripCreated.rateHintWarn', { currency: homeCurrency })}
          </ThemedText>
        ) : (
          activeTrip && !isDomesticTrip(activeTrip) && (
            <ThemedText style={styles.rateHint}>
              レートはあとから設定画面で変更できます。
            </ThemedText>
          )
        )}

        <View style={styles.actions}>
          {rateNeedsSetup ? (
            <SecondaryButton title="レートを設定する" onPress={openRateSetup} />
          ) : null}
          <PrimaryButton title="📷 カメラを開く" onPress={openCamera} />
          <GhostButton title="旅行一覧へ" onPress={openList} />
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
