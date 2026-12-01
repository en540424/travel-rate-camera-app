/**
 * app.json を土台にした動的な設定（GX-02・2026-12-01）。
 *
 * iOS の「設定 → 旅レートカメラ → 言語」（アプリ別の言語）に4言語を出すのは、eas.json の development のプロファイル
 * （env の TABIRATE_IOS_LANGUAGE_MENU=1）の時だけ。本番・preview・Pro+ の検証用の Build は Build 9 と同じく宣言しない。
 * 多言語の画面（SHOW_MULTILINGUAL_UI）は false のままなので、本番で言語のメニューを出すと「英語を選んでも画面は日本語」になるため。
 * 本番にも入れるのは、多言語を有効にする時（GX-02 の残り・RELEASE_PREP.md）。
 */
const IOS_APP_LANGUAGES = ['ja', 'en', 'ko', 'zh-Hant'];

module.exports = ({ config }) => {
  if (process.env.TABIRATE_IOS_LANGUAGE_MENU !== '1') return config;
  const plugins = (config.plugins ?? []).map((plugin) => {
    const name = Array.isArray(plugin) ? plugin[0] : plugin;
    return name === 'expo-localization' ? ['expo-localization', { supportedLocales: { ios: IOS_APP_LANGUAGES } }] : plugin;
  });
  return { ...config, plugins };
};
