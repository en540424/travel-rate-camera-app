import { Alert, Linking, ScrollView, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { SettingRow, SettingSection } from '@/components/ui';
import { EXTERNAL_LINKS } from '@/config/external-links';
import { getT, useT } from '@/i18n';
import { color, radius, shadow } from '@/theme/tokens';

// app.json の version を正とする（手動同期）
const APP_VERSION = '1.0.0';

async function openExternalUrl(label: string, url: string) {
  // 画面の外の非同期の処理なので、その時点の表示言語の翻訳関数を getT() で引く
  const t = getT();
  try {
    const canOpen = await Linking.canOpenURL(url);
    if (!canOpen) {
      Alert.alert(t('plan.alert.openFailed.title'), t('purchaseConfirm.openFailed.body', { label }));
      return;
    }
    await Linking.openURL(url);
  } catch {
    Alert.alert(t('plan.alert.openFailed.title'), t('purchaseConfirm.openFailed.body', { label }));
  }
}

export default function AppInfoScreen() {
  const t = useT();

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.identity}>
          <View style={styles.appIcon}>
            <ThemedText style={styles.appIconText} accessible={false}>{t('appInfo.iconMark')}</ThemedText>
          </View>
          <ThemedText style={styles.appName}>{t('app.name')}</ThemedText>
          <ThemedText style={styles.tagline}>{t('appInfo.tagline')}</ThemedText>
          <View style={styles.versionPill}>
            <ThemedText style={styles.versionText}>{t('appInfo.version', { version: APP_VERSION })}</ThemedText>
          </View>
        </View>

        <SettingSection title={t('appInfo.section.legal')}>
          <SettingRow
            label={t('purchaseConfirm.legal.privacy')}
            onPress={() => openExternalUrl(t('purchaseConfirm.legal.privacy'), EXTERNAL_LINKS.privacyPolicy)}
          />
          <SettingRow
            label={t('purchaseConfirm.legal.terms')}
            onPress={() => openExternalUrl(t('purchaseConfirm.legal.terms'), EXTERNAL_LINKS.terms)}
          />
          <SettingRow
            label={t('appInfo.licenses')}
            onPress={() => openExternalUrl(t('appInfo.licenses'), EXTERNAL_LINKS.licenses)}
          />
        </SettingSection>

        <SettingSection title={t('settings.section.support')}>
          <SettingRow
            label={t('appInfo.contact')}
            onPress={() => openExternalUrl(t('appInfo.contact'), EXTERNAL_LINKS.contact)}
          />
        </SettingSection>

        <ThemedText style={styles.copyright}>{t('appInfo.copyright')}</ThemedText>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bgScreen },
  scroll: {
    paddingHorizontal: 18,
    paddingTop: 24,
    paddingBottom: 60,
    gap: 18,
    maxWidth: 480,
    width: '100%',
    alignSelf: 'center',
  },
  identity: {
    alignItems: 'center',
    gap: 8,
    paddingVertical: 12,
  },
  appIcon: {
    width: 72,
    height: 72,
    borderRadius: 18,
    backgroundColor: color.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
    ...shadow.card,
  },
  appIconText: {
    fontSize: 34,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  appName: {
    fontSize: 22,
    fontWeight: '700',
    color: color.text,
    letterSpacing: -0.3,
  },
  tagline: {
    fontSize: 13,
    fontWeight: '500',
    color: color.muted,
  },
  versionPill: {
    backgroundColor: color.primarySoft,
    borderRadius: radius.pill,
    paddingHorizontal: 12,
    paddingVertical: 5,
    marginTop: 4,
  },
  versionText: {
    fontSize: 12,
    fontWeight: '700',
    color: color.primaryDark,
    fontVariant: ['tabular-nums'],
  },
  copyright: {
    fontSize: 12,
    fontWeight: '500',
    color: color.faint2,
    textAlign: 'center',
    paddingTop: 8,
  },
});
