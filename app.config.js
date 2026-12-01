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
  let found = 0;
  const plugins = (config.plugins ?? []).map((plugin) => {
    // app.json では設定なしの文字列で置く（設定を持たせると、ここで丸ごと置き換えて消してしまうため止める）
    if (plugin !== 'expo-localization') {
      if (Array.isArray(plugin) && plugin[0] === 'expo-localization') throw new Error('app.json の expo-localization は設定なしの文字列で置く（app.config.js）');
      return plugin;
    }
    found += 1;
    return ['expo-localization', { supportedLocales: { ios: IOS_APP_LANGUAGES } }];
  });
  // 言語のメニューを頼んだのに plugin が無い時は、黙って宣言の無い Build を作らない
  if (found !== 1) throw new Error('app.json の plugins に expo-localization が1つ要る（app.config.js）');
  return { ...config, plugins };
};
