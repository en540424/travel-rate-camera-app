/**
 * PP-09-C の C2：共有拡張の target（`@bacons/apple-targets` 5.0.0）。印 TABIRATE_SHARE_EXTENSION=1 が在る Build でだけ読まれる（今はどの profile にも無い。app.config.js の appleTargetDirs）。
 *
 * - Info.plist はこのフォルダーの物を使う（plugin は在る時は上書きしない。既定の `TRUEPREDICATE` にはならない）
 * - `bundleIdentifier` は `.` で始めると本体の ID の後ろに付く。variant の ID は app.config.js が先に変えた値になる
 * - 下限の iOS は本体と同じ（指定しないと plugin の既定は 18.0）
 */
const APP_GROUPS_KEY = 'com.apple.security.application-groups';

/** @type {import('@bacons/apple-targets/app.plugin').ConfigFunction} */
module.exports = (config) => {
  const group = `group.${config.ios?.bundleIdentifier}`;
  // 本体に同じ App Group が無いと、拡張が置いた物をアプリが読めない。黙って作らずに止める
  if (!config.ios?.entitlements?.[APP_GROUPS_KEY]?.includes(group)) {
    throw new Error(`本体の ios.entitlements に App Group ${group} が無い（design/pp09c-share-target-2026-12.md）`);
  }
  return {
    type: 'share',
    name: 'TabirateShare',
    // 言語ごとの名前は <言語>.lproj/InfoPlist.strings
    displayName: '旅レートカメラ',
    bundleIdentifier: '.share',
    deploymentTarget: '16.4',
    entitlements: { [APP_GROUPS_KEY]: [group] },
  };
};
