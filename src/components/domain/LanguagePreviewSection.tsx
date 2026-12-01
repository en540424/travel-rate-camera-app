/**
 * 設定の「表示言語」（GX-02・H-GX02 の仮決定）。開発のプレビューと、多言語を有効にした後の Web だけに出す。
 * 本番の iPhone では出さない（iOS の「設定 → アプリ → 言語」に従う）。各言語の名前はその言語で出す（迷子にならないように）
 */
import { SettingRow, SettingSection } from '@/components/ui';
import { APP_LANGUAGES, canSwitchLanguageInApp, getTranslatorFor, useAppLanguage, useI18nStore, useT } from '@/i18n';

export function LanguagePreviewSection() {
  const t = useT();
  const current = useAppLanguage();
  if (!canSwitchLanguageInApp()) return null;
  return (
    <SettingSection title={t('settings.language.title')}>
      {APP_LANGUAGES.map((lang) => (
        <SettingRow
          key={lang}
          label={getTranslatorFor(lang)(`language.name.${lang}`)}
          value={lang === current ? '✓' : undefined}
          onPress={() => useI18nStore.getState().setLanguage(lang)}
        />
      ))}
    </SettingSection>
  );
}
