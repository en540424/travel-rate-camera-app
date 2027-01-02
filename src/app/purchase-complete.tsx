import { Redirect, router } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';

import { openTab } from '@/components/navigation/open-tab';
import { ThemedText } from '@/components/themed-text';
import { GhostButton, LineIcon, PrimaryButton, SecondaryButton } from '@/components/ui';
import { SHOW_PRO } from '@/config/feature-flags';
import { type MessageKey, useT } from '@/i18n';
import { color, radius, settingIconColor, shadow } from '@/theme/tokens';

/** 購入画面（purchase-confirm.tsx の INCLUDED）と同じ現行Pro 5項目。片方だけ増減させない */
const UNLOCKED: { labelKey: MessageKey; valueKey: MessageKey }[] = [
  { labelKey: 'plan.feature.saves', valueKey: 'plan.value.unlimited' },
  { labelKey: 'plan.feature.multiTrip', valueKey: 'plan.value.available' },
  { labelKey: 'plan.feature.categoryFilter', valueKey: 'plan.value.available' },
  { labelKey: 'plan.feature.categoryAnalysis', valueKey: 'plan.value.available' },
  { labelKey: 'plan.feature.csv', valueKey: 'plan.value.available' },
];

export default function PurchaseCompleteScreen() {
  const t = useT();
  function toMain() { openTab('/'); }
  function toSettings() { router.dismissAll(); router.navigate('/settings'); }

  // SHOW_PRO が false の間は、ルート直接アクセスでも購入完了画面へ進めないようガードする（P0-02）
  if (!SHOW_PRO) {
    return <Redirect href="/settings" />;
  }

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.checkWrap}>
          <View style={styles.check}><ThemedText style={styles.checkMark} accessible={false}>✓</ThemedText></View>
          <View style={styles.star}><LineIcon name={{ ios: 'star.fill', android: 'star', web: 'star' }} color={color.card} size={14} /></View>
        </View>

        <ThemedText style={styles.title}>{t('purchaseComplete.title')}</ThemedText>
        <ThemedText style={styles.body}>
          {t('purchaseComplete.body')}
        </ThemedText>

        <View style={styles.list}>
          {UNLOCKED.map((u, i) => (
            <View key={u.labelKey}>
              {i > 0 && <View style={styles.sep} />}
              <View style={styles.row}>
                <LineIcon name={{ ios: 'lock.open', android: 'lock_open', web: 'lock_open' }} color={color.text} size={16} />
                <ThemedText style={styles.rowLabel}>{t(u.labelKey)}</ThemedText>
                <ThemedText style={styles.rowValue}>{t(u.valueKey)}</ThemedText>
              </View>
            </View>
          ))}
        </View>

        <View style={styles.actions}>
          <PrimaryButton title={t('purchaseComplete.toMain')} onPress={toMain} />
          <SecondaryButton title={t('purchaseComplete.toSettings')} onPress={toSettings} />
          <GhostButton title={t('common.close')} onPress={() => router.dismissAll()} />
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bgScreen },
  scroll: { padding: 24, paddingTop: 48, gap: 12, alignItems: 'center', maxWidth: 480, width: '100%', alignSelf: 'center' },
  checkWrap: { width: 80, height: 80, marginBottom: 8 },
  check: { width: 72, height: 72, borderRadius: 36, backgroundColor: settingIconColor.plan, alignItems: 'center', justifyContent: 'center', ...shadow.card },
  checkMark: { fontSize: 36, fontWeight: '800', color: '#FFFFFF' },
  star: { position: 'absolute', top: -2, right: -2, width: 28, height: 28, borderRadius: 14, backgroundColor: color.proGoldB, borderWidth: 2, borderColor: color.bgScreen, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 21, fontWeight: '700', color: color.text, textAlign: 'center', letterSpacing: -0.3 },
  body: { fontSize: 13.5, fontWeight: '500', color: color.muted, textAlign: 'center', lineHeight: 21, paddingHorizontal: 8 },
  list: { width: '100%', backgroundColor: color.card, borderRadius: radius.card, borderWidth: 1, borderColor: color.line, marginTop: 8, ...shadow.card },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 14, paddingHorizontal: 16 },
  rowLabel: { flex: 1, fontSize: 15, fontWeight: '600', color: color.text },
  rowValue: { fontSize: 14, fontWeight: '700', color: color.primaryDark },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: color.line2, marginLeft: 16 },
  actions: { width: '100%', gap: 10, marginTop: 16 },
});
