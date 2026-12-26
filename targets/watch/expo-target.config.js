/**
 * AW-08：Apple Watch アプリの target（`@bacons/apple-targets`）。印の在る Build でだけ読まれる（app.config.js の withAppleTargets）。設計は design/pp12-16-widgets-watch-design-2026-12.md。
 * このフォルダーの物は、Info.plist とこのファイルのほかは全部 target に入る。説明の文書を置かない。`Shared/` は scripts/apple/sync-shared.mjs の写し。
 */
const APP_GROUPS_KEY = 'com.apple.security.application-groups';

/** @type {import('@bacons/apple-targets/app.plugin').ConfigFunction} */
module.exports = (config) => {
  const group = `group.${config.ios?.bundleIdentifier}`;
  // 本体に同じ App Group が無いと、データを受け渡しできない。黙って作らずに止める
  if (!config.ios?.entitlements?.[APP_GROUPS_KEY]?.includes(group)) {
    throw new Error(`本体の ios.entitlements に App Group ${group} が無い（app.config.js の withAppleTargets）`);
  }
  return {
    type: 'watch',
    name: 'TabirateWatch',
    // ホーム画面の名前と同じにする（開発専用アプリは区別の名前）
    displayName: config.ios.infoPlist?.CFBundleDisplayName ?? config.name,
    bundleIdentifier: '.watchkitapp',
    // 指定しないと plugin の既定（iOS 18・watchOS 11）になる
    deploymentTarget: '10.0',
    icon: '../../assets/images/icon.png',
    entitlements: { [APP_GROUPS_KEY]: [group] },
  };
};
