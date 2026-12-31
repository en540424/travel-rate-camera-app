/**
 * 設定の「表示言語」（GX-02・H-GX02）。表示言語の基準は iOS のアプリ別言語。
 * - 多言語を出す iPhone：今の言語の名前（その言語の表記）と、iOS の設定のこのアプリの画面を開く行
 * - 開発のプレビューと、多言語を有効にした後の Web：アプリの中で切り替える（各言語の名前はその言語で出す＝迷子にならないように）
 * - 多言語を出していない（`SHOW_MULTILINGUAL_UI` が偽）本番・Android：何も出さない
 */
import { Platform, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { SettingRow, SettingSection } from '@/components/ui';
import { APP_LANGUAGES, getTranslatorFor, languageSettingMode, useAppLanguage, useI18nStore, useT, type AppLanguage } from '@/i18n';
import { openAppSettings } from '@/lib/open-app-settings';
import { color, settingIconColor } from '@/theme/tokens';

const ICON = { name: { ios: 'globe', android: 'language', web: 'language' }, background: settingIconColor.language } as const;

const endonym = (lang: AppLanguage) => getTranslatorFor(lang)(`language.name.${lang}`);

export function LanguagePreviewSection() {
  const t = useT();
  const current = useAppLanguage();
  const mode = languageSettingMode(Platform.OS === 'ios');
  if (mode === 'none') return null;
  if (mode === 'system') {
    return (
      <View style={styles.group}>
        <SettingSection title={t('settings.language.title')} iconRows>
          <SettingRow icon={ICON} label={endonym(current)} />
          <SettingRow icon={ICON} label={t('settings.language.openSystemSettings')} wrapLabel onPress={() => void openAppSettings()} />
        </SettingSection>
        <ThemedText style={styles.caption}>{t('settings.language.followsSystem')}</ThemedText>
        <ThemedText style={styles.caption}>{t('settings.language.missingHint')}</ThemedText>
      </View>
    );
  }
  return (
    <SettingSection title={t('settings.language.title')} iconRows>
      {APP_LANGUAGES.map((lang) => (
        <SettingRow
          icon={ICON}
          key={lang}
          label={endonym(lang)}
          value={lang === current ? '✓' : undefined}
          onPress={() => useI18nStore.getState().setLanguage(lang)}
        />
      ))}
    </SettingSection>
  );
}

const styles = StyleSheet.create({
  group: { gap: 8 },
  caption: { fontSize: 12, lineHeight: 17, color: color.muted, paddingHorizontal: 4 },
});
