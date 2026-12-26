/**
 * プッシュ通知の印を外す config plugin（app.config.js から、全部の Build で足す）。この app の通知は端末の中の予約だけ。
 * `expo-notifications` の plugin は自動で当たり、`aps-environment` を必ず足す（plugin/build/withNotificationsIOS.js）。
 * その印は署名と Apple への登録（プッシュ通知の capability）を増やすので外す。mods は後から足した物が先に動くので、
 * app の設定の plugin（先に足す）は、自動の plugin（後で足す）の後に動く。**app.json の plugins に `expo-notifications` を書くと順番が逆になる。**
 */
const { withEntitlementsPlist } = require('expo/config-plugins');

module.exports = (config) =>
  withEntitlementsPlist(config, (c) => {
    delete c.modResults['aps-environment'];
    return c;
  });
