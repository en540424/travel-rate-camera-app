/**
 * 通知の部品の組み立ての設定（H-X04・PP-03）。この app は端末の中の通知だけで、プッシュ通知の印（`aps-environment`）を付けない。
 * 部品の config plugin は必ず足すので（`expo-notifications` の `withNotificationsIOS`）、app.config.js の小さな plugin が外す。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const dynamic = require('../../app.config.js');
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const appJson = JSON.parse(readFileSync(`${ROOT}app.json`, 'utf8')).expo;
const PLUGIN = './modules/local-notifications/with-local-notifications-only.js';

test('plugin はどの設定でも 1 つだけ足す。部品の plugin は app.json に書かない（書くと順番が逆になり、外せない）', () => {
  const out = dynamic({ config: structuredClone(appJson) });
  deepEqual(out.plugins.filter((p) => p === PLUGIN), [PLUGIN]);
  ok(!JSON.stringify(appJson.plugins).includes('expo-notifications'));
});

test('組み立ての道具に、プッシュ通知の鍵を作るかを聞かせない（依存に expo-notifications が在ると聞かれる）', () => {
  equal(JSON.parse(readFileSync(`${ROOT}eas.json`, 'utf8')).cli.promptToConfigurePushNotifications, false);
});

test('読み込みの結果（expo config の introspect）：aps-environment も、背景の通知・取得の mode も無い', () => {
  const base = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(TABIRATE_|EAS_|EXPO_)/.test(k)));
  // env なしと、印や部品がいちばん多く足される開発専用アプリ（dev-isolated の時だけ印が残る形を見逃さない）
  const isolated = { ...JSON.parse(readFileSync(`${ROOT}eas.json`, 'utf8')).build['development-isolated'].env, EAS_BUILD_PROFILE: 'development-isolated' };
  for (const [name, vars, bundleId] of [['env なし', {}, 'com.estep.travelratecamera'], ['development-isolated', isolated, 'com.estep.travelratecamera.dev']]) {
    const out = JSON.parse(execFileSync(process.execPath, [require.resolve('expo/bin/cli'), 'config', '--type', 'introspect', '--json'], {
      cwd: ROOT, env: { ...base, ...vars, EXPO_NO_DOTENV: '1', EXPO_OFFLINE: '1', EXPO_NO_TELEMETRY: '1' }, encoding: 'utf8', maxBuffer: 64e6, timeout: 90_000,
    }));
    const entitlements = out._internal.modResults.ios.entitlements;
    const infoPlist = out._internal.modResults.ios.infoPlist;
    equal(out.ios.bundleIdentifier, bundleId, name);
    equal(typeof infoPlist.NSCameraUsageDescription, 'string', `${name}：読めている`);
    ok(!('aps-environment' in entitlements), `${name}：${JSON.stringify(entitlements)}`);
    ok(!('aps-environment' in (out.ios.entitlements ?? {})), name);
    ok(!(infoPlist.UIBackgroundModes ?? []).some((m) => m === 'remote-notification' || m === 'fetch'), name);
  }
});

test('部品の plugin は印を足し、こちらの plugin がそれを外す（先に足した側が後で動く）', async () => {
  const notifications = require('expo-notifications/app.plugin.js').default;
  const run = async (plugins) => {
    let config = { name: 'x', slug: 'x', ios: {} };
    for (const p of plugins) config = p(config);
    return (await config.mods.ios.entitlements({ ...config, modResults: {}, modRequest: {} })).modResults;
  };
  deepEqual(await run([notifications]), { 'aps-environment': 'development' });
  deepEqual(await run([require(`../../${PLUGIN.slice(2)}`), notifications]), {});
});
