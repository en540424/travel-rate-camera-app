/**
 * app.json を土台にした動的な設定（GX-02・2026-12-01）。値は app.json が正で、ここは env がある時だけ一部を変える。
 *
 * 1. iOS の「設定 → 旅レートカメラ → 言語」（アプリ別の言語）に13言語（`APP_LANGUAGES` と同じ並び）を出すのは、eas.json の development 系のプロファイル
 *    （env の TABIRATE_IOS_LANGUAGE_MENU=1）の時だけ。本番・preview・Pro+ の検証用の Build は Build 9 と同じく宣言しない。
 *    多言語の画面（SHOW_MULTILINGUAL_UI）は false のままなので、本番で言語のメニューを出すと「英語を選んでも画面は日本語」になるため。
 *    本番にも入れるのは、多言語を有効にする時（GX-02 の残り・RELEASE_PREP.md）。
 * 2. 既存のアプリと並べて入れる開発専用のアプリ（2026-12-01 Human 決定・env の TABIRATE_APP_VARIANT=dev-isolated＝
 *    eas.json の development-isolated だけ）：Bundle ID・ホーム画面の名前・URL scheme だけを変える。iOS はアプリごとに保存領域を分けるので、
 *    既存のアプリ（com.estep.travelratecamera）の DB・写真・設定には触れない。正式の Bundle ID は変えない。
 *    Expo の文書「Configure multiple app variants」（https://docs.expo.dev/tutorial/eas/multiple-app-variants/）の方式。
 * 3. Pro+ の検証用の env（EXPO_PUBLIC_PRO_PLUS_QA=1・EXPO_PUBLIC_AI_GATEWAY_QA_URL）は、EAS の Build で profile が testflight-proplus-qa の時だけ許す。
 *    それ以外の profile でこの env が入っていたら（expo.dev の環境変数の誤設定など）、Build を失敗させる（assertQaEnvOnlyInQaProfile）。
 *    eas.json の production・preview・development・development-isolated は、この2つを中立の値（"0"・"off"）で固定している（eas.json の env が expo.dev の値に勝つ）。
 * 4. iOS の権限の確認に出る文の13言語（`locales`＝言語ごとの文のファイルへの参照。GX-17p ②・H-X41・Human 承認 2026-12-05）は、次のどちらかの時だけ足す。
 *    app.json には `locales` を書かない（書くと全 profile の本番の Build にも13の言語の宣言が出来て、設定アプリの言語の一覧に13言語が出る見込みのため。GX-02 の守りを越える）。
 *    - 多言語の公開フラグ（`SHOW_MULTILINGUAL_UI`）が真：本番に多言語を出す時に、言語の宣言も一緒に入る。
 *      フラグの値は TS の定数（src/config/feature-flags.ts）なので、ここからは読めない。同じ値の写し（src/config/multilingual-ui-flag.json）を読む。
 *      **フラグを変える時は写しも同じ値にする**（食い違いは src/i18n/permission-strings-wiring.test.mjs が落とす）。
 *    - 開発の版の環境（上の 1・2 の印：言語のメニューの印 TABIRATE_IOS_LANGUAGE_MENU=1＝eas.json の development・development-isolated、
 *      または開発専用アプリの印 TABIRATE_APP_VARIANT）：開発の Build で13言語の確認の文を見られる。
 *    本番・preview・Pro+ の検証用の Build は、フラグが偽の間は足さない（今の Build と同じ）。
 *    expo.dev の環境変数の誤設定などで、本番相当の profile（production・preview・testflight-proplus-qa）に上の開発の印（TABIRATE_IOS_LANGUAGE_MENU=1・
 *    TABIRATE_APP_VARIANT）が入っていたら、言語のメニューも locales も黙って本番へ入ってしまうので、Build を止める（assertNoDevelopmentMarkInReleaseProfile。
 *    3 の QA の env の守りと同じ形）。EAS の Build でない時（EAS_BUILD_PROFILE が無い・空。手元の expo start など）は止めない。
 *    言語のファイルには、言語別のアプリの名前（CFBundleDisplayName・H-W7）も入る。InfoPlist.strings の値は Info.plist の値より優先されるので、
 *    開発専用のアプリ（上の 2）では、どの言語でも開発の版の名前に置き換える（withVariantDisplayName。置き換えないと正式版と見分けが付かない）。
 *    `locales` を足す時は、`ios.infoPlist.CFBundleAllowMixedLocalizations` も一緒に足す（app.json には書かない）。実機で確かめる事は RELEASE_PREP.md の §9・TEST_CHECKLIST.md の #149。
 * 5. iPhone のウィジェット・Apple Watch・文字盤（TABIRATE_APPLE_COMPANION=1）と共有メニューの拡張（TABIRATE_SHARE_EXTENSION=1）は、印が在る時だけ足す
 *    （Human 決定 2026-12-25：1 回目は、いつものアプリと並ぶ別のアプリ＝development-isolated だけ）。印の無い時は、設定を読んだ結果が 1 文字も変わらない。
 *    開発専用アプリの印（TABIRATE_APP_VARIANT=dev-isolated）が無い時・EAS の Build で profile が development-isolated でない時は、Build を止める。
 *    公開用に入れる日は、Human の決定のうえで withAppleTargets の守りを直す（手順は design/build-prep-2026-12.md）。
 *    同じ開発専用アプリを、画面の中身を入れて PC の配信なしで動かす組み立て（standalone-isolated・2027-01-02 Human 決定）でも足す。
 * 6. 通知の部品（expo-notifications・H-X04）は端末の中の通知だけに使う。部品の plugin が自動で足すプッシュ通知の印（aps-environment）は、
 *    全部の Build で外す（modules/local-notifications）。
 * 7. PC の要らない DEV旅レート（EXPO_PUBLIC_TABIRATE_STANDALONE=1＝eas.json の standalone-isolated だけ）：Release の組み立てで、Pro+ の入口とプランの切り替えを開く印
 *    （src/config/feature-flags.ts の STANDALONE_DEV）。正式の Bundle ID のアプリに入ると、だれでも Pro+ を使えてしまうので、ほかの profile・開発専用アプリの印の無い
 *    組み立てに入っていたら Build を止める（assertStandaloneOnlyInDevApp）。
 * 8. 開発の部品（expo-dev-menu）が画面の右上に浮かべる歯車のボタンは、アプリの検索・歯車のボタンに重なるので、開発の版では出さない
 *    （withDevMenuButtonHidden。メニューは端末を振るか、3 本の指の長押しで開く）。Release の組み立てには、この部品が入らない。
 */
const IOS_APP_LANGUAGES = ['ja', 'en', 'ko', 'zh-Hans', 'zh-Hant', 'th', 'es', 'fr', 'de', 'pt', 'id', 'vi', 'it']; // src/i18n/i18n-core.ts の APP_LANGUAGES と同じ並び（src/i18n/gx02-prep.test.mjs が一致を検査）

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

// 多言語の公開フラグ（src/config/feature-flags.ts の SHOW_MULTILINGUAL_UI）の写し。上の 4 のとおり、同じ値に保つ（この写しの値は変えない・フラグが偽の間は偽）
const MULTILINGUAL_UI_FLAG = require('./src/config/multilingual-ui-flag.json').SHOW_MULTILINGUAL_UI;

/**
 * 開発の版の環境か：言語のメニューの印（eas.json の development・development-isolated）か、開発専用アプリの印（development-isolated）がある。
 * 本番・preview・Pro+ の検証用の profile には、どちらの印も無い（src/i18n/gx02-prep.test.mjs・src/config/app-variant.test.mjs が eas.json で固定。
 * expo.dev の環境変数から入った場合は assertNoDevelopmentMarkInReleaseProfile が Build を止める）。純粋関数。
 */
function isDevelopmentBuild(env) {
  return env.TABIRATE_IOS_LANGUAGE_MENU === '1' || (env.TABIRATE_APP_VARIANT !== undefined && env.TABIRATE_APP_VARIANT !== '');
}

/** 権限の文の `locales` を足すか（H-X41）：多言語の公開フラグが真、または開発の版の環境。フラグが真偽値でなければ止める（打ち間違いで黙って無効にしない）。純粋関数 */
function shouldAddPermissionLocales({ env, showMultilingualUi }) {
  if (typeof showMultilingualUi !== 'boolean') throw new Error('src/config/multilingual-ui-flag.json の SHOW_MULTILINGUAL_UI が true か false でない（app.config.js）');
  return showMultilingualUi === true || isDevelopmentBuild(env);
}

/** app.json に `locales` を直に書かせない（書くと、条件に関係なく本番の Build にも13言語の宣言が出来る）。足すのはこのファイルだけ */
function assertNoStaticLocales(config) {
  if (config.locales !== undefined) throw new Error('app.json に locales がある。権限の文の locales は app.config.js が条件つきで足す（app.json には書かない）（app.config.js）');
}

/** 13言語（`IOS_APP_LANGUAGES` の並び）の権限の文のファイルへの参照と、`CFBundleAllowMixedLocalizations` を足す。元の設定は書き換えない */
function withPermissionLocales(config) {
  assertNoStaticLocales(config);
  const locales = {};
  for (const lang of IOS_APP_LANGUAGES) locales[lang] = `./locales/ios/${lang}.json`;
  // Expo の文書（https://docs.expo.dev/guides/localization/ の Translating app metadata）：`locales` を使う時は、先にこの値を立てる
  return { ...config, locales, ios: { ...config.ios, infoPlist: { ...config.ios?.infoPlist, CFBundleAllowMixedLocalizations: true } } };
}

/** 開発専用のアプリ：言語別の名前を、開発の版の名前に置き換える。ファイルの参照の代わりに中身を直に持たせる（文のファイルは書き換えない） */
function withVariantDisplayName(config, name) {
  const named = {};
  for (const [lang, file] of Object.entries(config.locales)) {
    named[lang] = { ios: { ...require(file).ios, CFBundleDisplayName: VARIANTS[name].displayName } };
  }
  return { ...config, locales: named };
}

const QA_PROFILE = 'testflight-proplus-qa';

/**
 * EAS の Build（EAS_BUILD_PROFILE がある）で、Pro+ の検証用 profile 以外に QA の env が入っていたら止める（正式版に QA の接続先・権利の扱いを入れない）。
 * 中立の値は "0"（PRO_PLUS_QA）と "off"（QA の URL）。空の値・未設定は許す。純粋関数（env を引数に取る・試験済み）。
 */
function assertQaEnvOnlyInQaProfile(env) {
  const profile = env.EAS_BUILD_PROFILE;
  if (profile === undefined || profile === '' || profile === QA_PROFILE) return;
  const qaUrl = env.EXPO_PUBLIC_AI_GATEWAY_QA_URL;
  const qaOn = env.EXPO_PUBLIC_PRO_PLUS_QA === '1';
  const qaUrlSet = typeof qaUrl === 'string' && qaUrl !== '' && qaUrl !== 'off';
  if (qaOn || qaUrlSet) {
    throw new Error(
      `Pro+ の検証用の環境変数（EXPO_PUBLIC_PRO_PLUS_QA=1 または EXPO_PUBLIC_AI_GATEWAY_QA_URL）が、検証用以外の profile「${profile}」の Build に入っている。` +
        `Build を止める。expo.dev の環境変数からこの2つを外す（値は eas.json の ${QA_PROFILE} にだけ置く）（app.config.js）`,
    );
  }
}

// 本番相当の profile（開発の印が入ってはいけない）。eas.json の production・preview と、production を引き継ぐ Pro+ の検証用
const RELEASE_PROFILES = ['production', 'preview', QA_PROFILE];

/**
 * EAS の Build で、本番相当の profile（RELEASE_PROFILES）に開発の版の印（isDevelopmentBuild）が入っていたら止める。
 * eas.json の本番相当の profile はこの印を持たないので、印が入るのは expo.dev の環境変数（production・preview の環境）の誤設定など。
 * 止めないと、言語のメニュー（expo-localization の対応言語）と権限の文の locales が、フラグが偽の本番にも黙って入る。
 * EAS_BUILD_PROFILE が無い・空・本番相当でない profile（development など）では何もしない。純粋関数（env を引数に取る・試験済み）。
 */
function assertNoDevelopmentMarkInReleaseProfile(env) {
  const profile = env.EAS_BUILD_PROFILE;
  if (!RELEASE_PROFILES.includes(profile)) return;
  if (isDevelopmentBuild(env)) {
    throw new Error(
      `開発の版の印（TABIRATE_IOS_LANGUAGE_MENU=1 または TABIRATE_APP_VARIANT）が、本番相当の profile「${profile}」の Build に入っている。` +
        'Build を止める。expo.dev の環境変数からこの2つを外す（値は eas.json の development・development-isolated にだけ置く）（app.config.js）',
    );
  }
}

const STANDALONE_PROFILE = 'standalone-isolated';

/**
 * PC の要らない DEV旅レートの印（上の 7）の取り違えを止める。純粋関数（env を引数に取る・試験済み）。
 * - 印が在る：開発専用アプリの印が要る。EAS の Build なら profile は standalone-isolated だけ
 * - standalone-isolated なのに印が無い：Pro+ の入口もプランの切り替えも無い物になるので止める
 */
function assertStandaloneOnlyInDevApp(env) {
  const value = env.EXPO_PUBLIC_TABIRATE_STANDALONE ?? '';
  const profile = env.EAS_BUILD_PROFILE ?? '';
  if (!['', '0', '1'].includes(value)) throw new Error('EXPO_PUBLIC_TABIRATE_STANDALONE の値が分からない（"1" か "0"）（app.config.js）');
  if (value !== '1') {
    if (profile === STANDALONE_PROFILE) throw new Error(`${STANDALONE_PROFILE} の Build に、印 EXPO_PUBLIC_TABIRATE_STANDALONE=1 が無い（app.config.js）`);
    return;
  }
  if (env.TABIRATE_APP_VARIANT !== 'dev-isolated' || (profile !== '' && profile !== STANDALONE_PROFILE)) {
    throw new Error(
      `PC の要らない DEV旅レートの印（EXPO_PUBLIC_TABIRATE_STANDALONE=1）が、${STANDALONE_PROFILE} 以外の Build に入っている。今の profile は「${profile || 'なし'}」。` +
        'Build を止める。expo.dev の環境変数からこの印を外す（app.config.js）',
    );
  }
}

/** 開発の部品が画面に浮かべる歯車のボタンを出さない（上の 8）。元の設定は書き換えない */
function withDevMenuButtonHidden(config) {
  return { ...config, ios: { ...config.ios, infoPlist: { ...config.ios?.infoPlist, EXDevMenuShowFloatingActionButton: false } } };
}

const APPLE_TARGET_PROFILES = ['development-isolated', STANDALONE_PROFILE];
const APP_GROUPS = 'com.apple.security.application-groups';

/**
 * 印から、足す target のフォルダー（`targets/<名前>`）の並びを決める。印が無ければ空。取り違えの恐れが在れば止める。純粋関数。
 * 並びは変えない：plugin の変更は後ろの物から順に動き、`watch-widgets` は `watch` が先に在る時だけ Watch アプリの中へ入る
 * （逆だと、警告だけで iPhone のアプリの中へ入る。@bacons/apple-targets 5.0.0 の build/with-xcode-changes.js）。
 */
function appleTargetDirs(env) {
  const on = (name) => {
    const value = env[name] ?? '';
    if (!['', '0', '1'].includes(value)) throw new Error(`${name} の値が分からない（"1" か "0"）（app.config.js）`);
    return value === '1';
  };
  const companion = on('TABIRATE_APPLE_COMPANION');
  const share = on('TABIRATE_SHARE_EXTENSION');
  if (!companion && !share) return [];
  const profile = env.EAS_BUILD_PROFILE;
  if (env.TABIRATE_APP_VARIANT !== 'dev-isolated' || (profile !== undefined && profile !== '' && !APPLE_TARGET_PROFILES.includes(profile))) {
    throw new Error(
      `ウィジェット・Watch・共有メニューの印（TABIRATE_APPLE_COMPANION・TABIRATE_SHARE_EXTENSION）は、開発専用アプリ（${APPLE_TARGET_PROFILES.join('・')}）だけに使える。` +
        `今の profile は「${profile || 'なし'}」。Build を止める（app.config.js）`,
    );
  }
  // 受け箱を読む部品（modules/apple-companion）が無いと、共有で置いた物をアプリが読めない
  if (!companion) throw new Error('TABIRATE_SHARE_EXTENSION=1 には TABIRATE_APPLE_COMPANION=1 も要る（app.config.js）');
  return ['widgets', 'watch-widgets', 'watch', ...(share ? ['share'] : [])];
}

/** target・App Group・橋渡しの部品を足す。元の設定は書き換えない。Bundle ID を変えた後に呼ぶ（App Group と target の ID がそれに続くため） */
function withAppleTargets(config, dirs, env) {
  const group = `group.${config.ios.bundleIdentifier}`;
  const buildNumber = env.EAS_BUILD_IOS_BUILD_NUMBER;
  return {
    ...config,
    plugins: [
      ...(config.plugins ?? []),
      // 2 回に分けて足せない（1 回ごとに Xcode の設定の読み書き役を登録するため）。1 つの match にまとめる
      ['@bacons/apple-targets', { match: `{${dirs.join(',')}}` }],
      './modules/apple-companion/with-apple-companion.js',
    ],
    ios: {
      ...config.ios,
      // target の Build 番号を本体にそろえる（plugin は ios.buildNumber が無いと 1 にする）
      ...(buildNumber ? { buildNumber } : {}),
      entitlements: { ...config.ios.entitlements, [APP_GROUPS]: [group] },
      // 橋渡しの部品は、この値が在る時だけ働く
      infoPlist: { ...config.ios.infoPlist, TabirateAppGroup: group },
    },
  };
}

/** プッシュ通知の印を外す plugin を足す（上の 6）。元の設定は書き換えない */
function withLocalNotificationsOnly(config) {
  return { ...config, plugins: [...(config.plugins ?? []), './modules/local-notifications/with-local-notifications-only.js'] };
}

module.exports = ({ config }) => {
  assertQaEnvOnlyInQaProfile(process.env);
  assertNoDevelopmentMarkInReleaseProfile(process.env);
  assertStandaloneOnlyInDevApp(process.env);
  const appleDirs = appleTargetDirs(process.env);
  assertNoStaticLocales(config);
  let out = config;
  if (process.env.TABIRATE_IOS_LANGUAGE_MENU === '1') out = withLanguageMenu(out);
  const variant = process.env.TABIRATE_APP_VARIANT;
  if (variant !== undefined && variant !== '') out = withVariant(out, variant);
  if (isDevelopmentBuild(process.env)) out = withDevMenuButtonHidden(out);
  out = withLocalNotificationsOnly(out);
  if (appleDirs.length > 0) out = withAppleTargets(out, appleDirs, process.env);
  // 権限の文の locales は最後に足す（前の段が `...config` を取りこぼしても、足した物が消えない）
  if (shouldAddPermissionLocales({ env: process.env, showMultilingualUi: MULTILINGUAL_UI_FLAG })) out = withPermissionLocales(out);
  if (variant !== undefined && variant !== '' && out.locales !== undefined) out = withVariantDisplayName(out, variant);
  return out;
};
module.exports.assertQaEnvOnlyInQaProfile = assertQaEnvOnlyInQaProfile;
module.exports.assertNoDevelopmentMarkInReleaseProfile = assertNoDevelopmentMarkInReleaseProfile;
module.exports.assertStandaloneOnlyInDevApp = assertStandaloneOnlyInDevApp;
module.exports.isDevelopmentBuild = isDevelopmentBuild;
module.exports.shouldAddPermissionLocales = shouldAddPermissionLocales;
module.exports.withPermissionLocales = withPermissionLocales;
module.exports.appleTargetDirs = appleTargetDirs;
