/**
 * app.json を土台にした動的な設定（GX-02・2026-12-01）。値は app.json が正で、ここは env がある時だけ一部を変える。
 *
 * 1. iOS の「設定 → 旅レートカメラ → 言語」（アプリ別の言語）に4言語を出すのは、eas.json の development 系のプロファイル
 *    （env の TABIRATE_IOS_LANGUAGE_MENU=1）の時だけ。本番・preview・Pro+ の検証用の Build は Build 9 と同じく宣言しない。
 *    多言語の画面（SHOW_MULTILINGUAL_UI）は false のままなので、本番で言語のメニューを出すと「英語を選んでも画面は日本語」になるため。
 *    本番にも入れるのは、多言語を有効にする時（GX-02 の残り・RELEASE_PREP.md）。
 * 2. 既存のアプリと並べて入れる開発専用のアプリ（2026-12-01 Human 決定・env の TABIRATE_APP_VARIANT=dev-isolated＝
 *    eas.json の development-isolated だけ）：Bundle ID・ホーム画面の名前・URL scheme だけを変える。iOS はアプリごとに保存領域を分けるので、
 *    既存のアプリ（com.estep.travelratecamera）の DB・写真・設定には触れない。正式の Bundle ID は変えない。
 *    Expo の文書「Configure multiple app variants」（https://docs.expo.dev/tutorial/eas/multiple-app-variants/）の方式。
 */
const IOS_APP_LANGUAGES = ['ja', 'en', 'ko', 'zh-Hant'];

const VARIANTS = {
  'dev-isolated': {
    bundleIdentifier: 'com.estep.travelratecamera.dev',
    // ホーム画面の名前（Info.plist の CFBundleDisplayName）だけを変える。`name` を変えると Xcode のプロジェクト名・ターゲット・
    // 実行ファイル名が `app` から別の名前に変わる（英数字だけが残るため）。Build で確かめた形（`app`）のままにする（独立監査 S1）
    // ホーム画面で正式版と見分けやすいよう、区別の語を先頭に置いた短い名前（2026-12-01 Human 指定）
    displayName: 'DEV旅レート',
    // 既存のアプリと同じ scheme だと、リンクがどちらで開くか決まらない
    scheme: 'travelratecameraappdev',
  },
};

function withLanguageMenu(config) {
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
}

function withVariant(config, name) {
  const variant = VARIANTS[name];
  // 知らない値で黙って正式の Bundle ID の Build を作らない
  if (!variant) throw new Error(`TABIRATE_APP_VARIANT の値が分からない：${name}（app.config.js）`);
  if (config.ios?.bundleIdentifier !== 'com.estep.travelratecamera') throw new Error('app.json の ios.bundleIdentifier が想定と違う（app.config.js）');
  return {
    ...config,
    scheme: variant.scheme,
    // 実行時にアプリの種類を知らせる（expo-constants の `Constants.expoConfig.extra.appVariant`）。開発専用の AI 中継 URL の上書きが、
    // この開発専用アプリでだけ効くための印（src/config/ai-gateway-resolved.ts）。正式版の Build では extra に入らない
    extra: { ...config.extra, appVariant: name },
    ios: {
      ...config.ios,
      bundleIdentifier: variant.bundleIdentifier,
      infoPlist: { ...config.ios.infoPlist, CFBundleDisplayName: variant.displayName },
    },
  };
}

module.exports = ({ config }) => {
  let out = config;
  if (process.env.TABIRATE_IOS_LANGUAGE_MENU === '1') out = withLanguageMenu(out);
  const variant = process.env.TABIRATE_APP_VARIANT;
  if (variant !== undefined && variant !== '') out = withVariant(out, variant);
  return out;
};
