import { Redirect, router } from 'expo-router';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { LineIcon, PrimaryButton } from '@/components/ui';
import { DEV_PRO_PLUS_PREVIEW, PRO_PLUS_QA, SHOW_PRO, SHOW_PRO_PLUS } from '@/config/feature-flags';
import { usePurchases } from '@/hooks/use-purchases';
import { useT } from '@/i18n';
import { getPlanTier } from '@/lib/plan-tier';
import { color, radius, shadow } from '@/theme/tokens';

// Pro+ の入口が有効な Build だけ、案内に Pro+ を出す（公開版は今の文のまま。質問票 74-1）
const PRO_PLUS_OPEN = SHOW_PRO_PLUS || DEV_PRO_PLUS_PREVIEW || PRO_PLUS_QA;

export default function PurchaseRestoreScreen() {
  const t = useT();
  // Hooksは早期returnより前に呼ぶ（SHOW_PRO=falseでも呼び出し順を変えない）
  const { isRestoring, restore } = usePurchases();

  // SHOW_PRO が false の間は、ルート直接アクセスでも購入復元画面へ進めないようガードする（P0-02）
  if (!SHOW_PRO) {
    return <Redirect href="/settings" />;
  }

  async function handleRestore() {
    const outcome = await restore();
    if (outcome.status !== 'success') {
      Alert.alert(
        t('purchaseRestore.alert.checkFailed.title'),
        t('purchaseRestore.alert.checkFailed.body'),
      );
      return;
    }
    if (outcome.hasEntitlement) {
      // Pro+かは、復元後のCustomerInfoのEntitlementから決める（`hasEntitlement`はPro・Pro+のどちらでもtrue）
      const restoredProPlus = getPlanTier(outcome.customerInfo) === 'pro_plus';
      Alert.alert(t('purchaseRestore.alert.restored.title'), t(restoredProPlus ? 'purchaseRestore.alert.restored.bodyProPlus' : 'purchaseRestore.alert.restored.body'), [{ text: t('common.ok'), onPress: () => router.back() }]);
    } else {
      Alert.alert(
        t('purchaseRestore.alert.notFound.title'),
        t('purchaseRestore.alert.notFound.body'),
      );
    }
  }

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.card}>
          <View style={styles.iconWrap}>
            <LineIcon name={{ ios: 'arrow.counterclockwise', android: 'restart_alt', web: 'restart_alt' }} color={color.candidateTextOnSoft} size={30} />
          </View>
          <ThemedText style={styles.title}>{t('purchaseRestore.title')}</ThemedText>
          <ThemedText style={styles.body}>
            {t(PRO_PLUS_OPEN ? 'purchaseRestore.bodyProPlus' : 'purchaseRestore.body')}
          </ThemedText>
        </View>

        <PrimaryButton
          title={t('purchaseRestore.button')}
          onPress={handleRestore}
          loading={isRestoring}
          disabled={isRestoring}
        />

        <View style={styles.note}>
          <ThemedText style={styles.noteTitle}>{t('purchaseRestore.note.title')}</ThemedText>
          <ThemedText style={styles.noteBody}>
            {t('purchaseRestore.note.body')}
          </ThemedText>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bgScreen },
  scroll: { padding: 18, paddingTop: 24, gap: 16, maxWidth: 480, width: '100%', alignSelf: 'center' },
  card: {
    backgroundColor: color.card, borderRadius: radius.cardLg, borderWidth: 1, borderColor: color.line,
    padding: 24, alignItems: 'center', gap: 10, ...shadow.card,
  },
  iconWrap: { width: 64, height: 64, borderRadius: 32, backgroundColor: color.proSoft, alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
  title: { fontSize: 18, fontWeight: '700', color: color.text },
  body: { fontSize: 13.5, fontWeight: '500', color: color.muted, textAlign: 'center', lineHeight: 21 },
  note: { backgroundColor: color.proSoft, borderRadius: radius.card, borderWidth: 1, borderColor: color.candidateBorder, padding: 14, gap: 4 },
  noteTitle: { fontSize: 13, fontWeight: '700', color: color.candidateTextOnSoft },
  noteBody: { fontSize: 12.5, fontWeight: '500', color: color.body, lineHeight: 20 },
});
