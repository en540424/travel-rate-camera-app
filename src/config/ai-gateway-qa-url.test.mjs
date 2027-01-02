/**
 * Pro+ の検証用 Build（testflight-proplus-qa）だけが、開発用の中継（Cloudflare Workers）へ接続する上書き。
 * - 純粋関数 `resolveQaGatewayUrl`：実機の release の Bundle（isDev=false）・アプリの種類なし（variant=undefined）・qa が true で、
 *   https・認証情報なし・ポートなし・クエリなし・パスなしで、解析した hostname が自分のアカウントの開発用の中継（QA_GATEWAY_HOST）と完全に一致する時だけ URL を返す。それ以外は null
 * - 公開の設定は変わらない：AI_GATEWAY_URL=null・優先順位は 公開 ?? 開発専用 ?? QA・上書きの env はドット記法で読む
 * - eas.json の守り：QA が有効になる値（PRO_PLUS_QA="1"・QA の URL が resolveQaGatewayUrl を通る値）は testflight-proplus-qa の有効な env（extends を辿った結果）にだけある。
 *   正式版（production）・preview・development・development-isolated は、expo.dev の環境変数が入っても eas.json の env が勝つよう、中立の値（"0"・"off"）で固定する
 * - app.config.js の守り：検証用以外の EAS profile に QA の env が入っていたら Build を止める
 * - リポジトリに入っている .env* は、QA・開発専用の上書きを有効にしない
 */
import { deepEqual, equal, ok, throws } from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire, register } from 'node:module';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const require = createRequire(import.meta.url);
const { resolveQaGatewayUrl, QA_GATEWAY_HOST } = await import('./ai-gateway-dev-url-core.ts');
const root = new URL('../../', import.meta.url);
const read = (f) => readFileSync(new URL(f, root), 'utf8');

const HOST = 'tabirate-ai-gateway-dev.wandering-limit-f916.workers.dev';
// 実機の release の Bundle（__DEV__=false）・アプリの種類なし（.dev の開発専用アプリではない）・QA ビルド
const good = { isDev: false, variant: undefined, qa: true, raw: `https://${HOST}` };

test('QA ビルド＋開発用の中継の https の URL は通る（末尾の / は取り除く・前後の空白は捨てる・host は小文字に直る）', () => {
  equal(resolveQaGatewayUrl(good), `https://${HOST}`);
  equal(resolveQaGatewayUrl({ ...good, raw: `https://${HOST}/` }), `https://${HOST}`);
  equal(resolveQaGatewayUrl({ ...good, raw: `  https://${HOST}/  ` }), `https://${HOST}`);
  equal(resolveQaGatewayUrl({ ...good, raw: `HTTPS://${HOST.toUpperCase()}` }), `https://${HOST}`, '大文字は URL が小文字に直す');
  equal(QA_GATEWAY_HOST, HOST, '接続先は2026-12-02に deploy した自分のアカウントの開発用の中継ひとつ');
});

test('host が開発用の中継の Worker でないものは通らない（本番の中継・独自ドメイン・IP・localhost・似せた host・大文字小文字の細工）', () => {
  for (const host of [
    'tabirate-ai-gateway.example-account.workers.dev', // 本番の中継
    'tabirate-ai-gateway-dev.workers.dev', // アカウントの label がない
    'tabirate-ai-gateway-dev.a1-b2.workers.dev', // 他のアカウントの同名の Worker（独立監査 S2）
    'tabirate-ai-gateway-dev.example-account.workers.dev', // 他のアカウント
    'tabirate-ai-gateway-dev.wandering-limit-f917.workers.dev', // 1文字違い
    'tabirate-ai-gateway.wandering-limit-f916.workers.dev', // 自分のアカウントの本番の名前
    'other-worker.wandering-limit-f916.workers.dev', // 自分のアカウントの他の Worker
    'tabirate-ai-gateway-dev.workers.dev.evil.com',
    'tabirate-ai-gateway-dev.example-account.workers.dev.evil.com',
    'evil.com',
    'evil.com.tabirate-ai-gateway-dev.example-account.workers.dev.evil.com',
    'xtabirate-ai-gateway-dev.example-account.workers.dev',
    'tabirate-ai-gateway-dev.a.b.workers.dev', // label が2段
    'tabirate-ai-gateway-dev.example-account.workers.dev.', // 末尾のドット
    'tabirate-ai-gateway-dev.example-account.workers.devx',
    'tabirate-ai-gateway-dev.example_account.workers.dev', // アンダースコア
    'tabirate-ai-gateway-dev.example-account.pages.dev',
    'tabirate-ai-gateway-dev.example.com',
    'api.example.com',
    '127.0.0.1',
    '192.168.0.10',
    '[::1]',
    'localhost',
    'localhost.workers.dev',
  ]) equal(resolveQaGatewayUrl({ ...good, raw: `https://${host}` }), null, host);
  // userinfo で host を偽装する形（実際の host は右側）
  equal(resolveQaGatewayUrl({ ...good, raw: `https://${HOST}@evil.com` }), null);
  equal(resolveQaGatewayUrl({ ...good, raw: `https://evil.com\\@${HOST}` }), null, 'バックスラッシュ');
  equal(resolveQaGatewayUrl({ ...good, raw: `https://evil.com/@${HOST}` }), null);
  // 大文字は URL が小文字に正規化するので、本物の host の大文字は通り、偽の host の大文字は通らない
  equal(resolveQaGatewayUrl({ ...good, raw: 'https://TABIRATE-AI-GATEWAY.example-account.WORKERS.DEV' }), null);
  equal(resolveQaGatewayUrl({ ...good, raw: 'https://TABIRATE-AI-GATEWAY-DEV.example-account.WORKERS.DEV.evil.com' }), null);
});

test('http・他のスキーム・認証情報つき・ポートつき・クエリ・フラグメント・パスつき・空・壊れた値・文字列でない値は通らない', () => {
  for (const raw of [
    `http://${HOST}`, `ws://${HOST}`, `wss://${HOST}`, `ftp://${HOST}`, HOST, `//${HOST}`,
    `https://user@${HOST}`, `https://user:pass@${HOST}`, `https://:pass@${HOST}`,
    `https://${HOST}:8787`, `https://${HOST}:443`, `https://${HOST}:`, `https://${HOST}:443/`,
    `https://${HOST}?`, `https://${HOST}/?a=1`, `https://${HOST}?a=1`, `https://${HOST}#`, `https://${HOST}/#x`, `https://${HOST}#x`,
    `https://${HOST}/v1`, `https://${HOST}/v1/`, `https://${HOST}/base/`, `https://${HOST}//`, `https://${HOST}///`, `https://${HOST}/.`, `https://${HOST}/..`,
    `https://${HOST}/%2F`, `https://${HOST}\\`,
    '', '   ', '\n', 'https://', 'not a url', `https://${HOST.slice(0, 10)}\t${HOST.slice(10)}`, `https://${HOST.slice(0, 10)} ${HOST.slice(10)}`,
    undefined, null, 123, true, {}, [], [`https://${HOST}`],
  ]) equal(resolveQaGatewayUrl({ ...good, raw }), null, JSON.stringify(raw));
});

test('QA ビルドでなければ（false・未定義・文字列 "1"・truthy な値）、正しい URL でも通らない', () => {
  equal(resolveQaGatewayUrl({ ...good, qa: false }), null);
  equal(resolveQaGatewayUrl({ ...good, qa: undefined }), null);
  equal(resolveQaGatewayUrl({ ...good, qa: null }), null);
  equal(resolveQaGatewayUrl({ ...good, qa: '1' }), null, '文字列の 1 は通さない（ビルド時の真偽値だけ）');
  equal(resolveQaGatewayUrl({ ...good, qa: 'true' }), null);
  equal(resolveQaGatewayUrl({ ...good, qa: 1 }), null);
  equal(resolveQaGatewayUrl({ ...good, qa: {} }), null);
  equal(resolveQaGatewayUrl({ raw: good.raw }), null, 'qa が無い');
});

test('実機の release の Bundle でなければ（開発サーバー・.dev の開発専用アプリ・種類が不明）、QA ビルド＋正しい URL でも通らない', () => {
  equal(resolveQaGatewayUrl(good), `https://${HOST}`, '基準は通る');
  equal(resolveQaGatewayUrl({ ...good, isDev: true }), null, '開発サーバー（__DEV__）');
  for (const isDev of [undefined, null, 0, '', 'false', 'true', 1]) equal(resolveQaGatewayUrl({ ...good, isDev }), null, `isDev=${String(isDev)}`);
  equal(resolveQaGatewayUrl({ ...good, variant: 'dev-isolated' }), null, '.dev の開発専用アプリ');
  equal(resolveQaGatewayUrl({ ...good, isDev: true, variant: 'dev-isolated' }), null, '開発サーバー＋.dev');
  for (const variant of [null, '', 'production', 'preview', 'dev', 0, {}]) equal(resolveQaGatewayUrl({ ...good, variant }), null, `variant=${JSON.stringify(variant)}`);
  const { isDev: _i, ...noIsDev } = good;
  equal(resolveQaGatewayUrl(noIsDev), null, 'isDev が無い');
});

test('公開の設定は変わらない：AI_GATEWAY_URL は null・音声の準備は false・優先順位は 公開 ?? 開発専用 ?? QA・QA の env はドット記法で読む', () => {
  const pub = read('src/config/ai-gateway.ts');
  ok(/export const AI_GATEWAY_URL: string \| null = null;/.test(pub));
  ok(/export const AI_VOICE_CAPTURE_READY = false;/.test(pub));
  const resolved = read('src/config/ai-gateway-resolved.ts');
  ok(/RESOLVED_AI_GATEWAY_URL: string \| null = AI_GATEWAY_URL \?\? DEV_GATEWAY_URL_OVERRIDE \?\? QA_GATEWAY_URL_OVERRIDE;/.test(resolved));
  ok(/qa: PRO_PLUS_QA,/.test(resolved), 'ビルド時の PRO_PLUS_QA（真偽値）をそのまま渡す');
  const qaCall = resolved.slice(resolved.indexOf('resolveQaGatewayUrl({'), resolved.indexOf('RESOLVED_AI_GATEWAY_URL: string'));
  ok(/isDev: __DEV__,/.test(qaCall), 'QA の経路にも __DEV__ を渡す（開発サーバーでは使わない）');
  ok(/variant: APP_VARIANT,/.test(qaCall), 'QA の経路にもアプリの種類を渡す（.dev では使わない）');
  ok(/import \{ PRO_PLUS_QA \} from '@\/config\/feature-flags';/.test(resolved));
  ok(/raw: process\.env\.EXPO_PUBLIC_AI_GATEWAY_QA_URL,/.test(resolved), 'Metro が埋め込めるドット記法');
  // 開発専用の変数とは別の変数を読む（QA の経路が開発専用の変数を読まない・逆も同じ）
  const qaBlock = resolved.slice(resolved.indexOf('QA_GATEWAY_URL_OVERRIDE: string | null'));
  ok(!/EXPO_PUBLIC_AI_GATEWAY_DEV_URL/.test(qaBlock.slice(0, qaBlock.indexOf('export const'))));
  ok(/PRO_PLUS_QA = process\.env\.EXPO_PUBLIC_PRO_PLUS_QA === '1';/.test(read('src/config/feature-flags.ts')));
  ok(/SHOW_PRO_PLUS\s*=\s*false/.test(read('src/config/feature-flags.ts')));
});

// ---- eas.json の守り ----
const QA_PROFILE = 'testflight-proplus-qa';
const QA_URL_VAR = 'EXPO_PUBLIC_AI_GATEWAY_QA_URL';
const QA_FLAG_VAR = 'EXPO_PUBLIC_PRO_PLUS_QA';
const DEV_URL_VAR = 'EXPO_PUBLIC_AI_GATEWAY_DEV_URL';
/** expo.dev の環境変数が入っても eas.json の env が勝つ（eas-cli は `{...serverEnvVars, ...buildProfile.env}`）ので、QA 以外の profile はこの中立の値で固定する */
const NEUTRAL = { [QA_FLAG_VAR]: '0', [QA_URL_VAR]: 'off' };
const NON_QA = ['production', 'preview', 'development', 'development-isolated', 'standalone-isolated'];
const eas = JSON.parse(read('eas.json')).build;

/** extends を辿った有効な env（親が先・子が上書き）。存在しない親・循環は失敗にする */
function effectiveEnv(name, seen = []) {
  ok(!seen.includes(name), `extends が循環している：${[...seen, name].join(' -> ')}`);
  const p = eas[name];
  ok(p, `profile が無い：${name}`);
  const parent = typeof p.extends === 'string' ? effectiveEnv(p.extends, [...seen, name]) : {};
  return { ...parent, ...(p.env ?? {}) };
}
/** extends の連鎖（自分を含む） */
function chain(name) {
  const out = [name];
  for (let p = eas[name]; typeof p?.extends === 'string'; p = eas[p.extends]) out.push(p.extends);
  return out;
}

test('eas.json：production・preview・development・development-isolated は、自分の env も extends 込みの有効な env も、PRO_PLUS_QA が "0"・QA の URL が resolveQaGatewayUrl を通らない値（中立）で、開発専用の変数は無い', () => {
  for (const name of NON_QA) {
    ok(eas[name], `${name} が eas.json に無い`);
    // 自分の env に中立の値を持つ（expo.dev の環境変数を eas.json の env が上書きする）
    equal(eas[name].env?.[QA_FLAG_VAR], '0', `${name} の env の ${QA_FLAG_VAR}`);
    equal(eas[name].env?.[QA_URL_VAR], 'off', `${name} の env の ${QA_URL_VAR}`);
    const eff = effectiveEnv(name);
    equal(eff[QA_FLAG_VAR], '0', `${name} の有効な env（extends 込み）の ${QA_FLAG_VAR}`);
    // QA の URL は、QA が有効（qa=true）で release の Bundle でも、通る値ではない
    equal(resolveQaGatewayUrl({ isDev: false, variant: undefined, qa: true, raw: eff[QA_URL_VAR] }), null, `${name} の有効な env の ${QA_URL_VAR}（${eff[QA_URL_VAR]}）が通る`);
    ok(!(DEV_URL_VAR in eff), `${name} の有効な env（extends 込み）に ${DEV_URL_VAR}`);
    ok(!(DEV_URL_VAR in (eas[name].env ?? {})), `${name} の env に ${DEV_URL_VAR}`);
    ok(!chain(name).includes(QA_PROFILE), `${name} が ${QA_PROFILE} を extends している`);
  }
});

test('eas.json：QA を有効にする値を持つのは testflight-proplus-qa だけ（他のどの profile も、extends 込みで中立の値・QA を extends しない）', () => {
  for (const name of Object.keys(eas)) {
    if (name === QA_PROFILE) continue;
    const eff = effectiveEnv(name);
    ok(eff[QA_FLAG_VAR] !== '1', `${name} が extends 込みで ${QA_FLAG_VAR}=1 を持つ`);
    equal(resolveQaGatewayUrl({ isDev: false, variant: undefined, qa: true, raw: eff[QA_URL_VAR] }), null, `${name} の QA の URL が通る`);
    ok(!chain(name).includes(QA_PROFILE), `${name} が ${QA_PROFILE} を extends している`);
  }
  // 文字列としても、QA・開発専用の変数は「中立の値」か QA の profile の env の中にしか出てこない
  const stripped = JSON.parse(read('eas.json'));
  delete stripped.build[QA_PROFILE].env;
  for (const p of Object.values(stripped.build)) {
    for (const [k, v] of Object.entries(p.env ?? {})) {
      if (k === QA_FLAG_VAR) equal(v, '0', `${QA_PROFILE}.env の外の ${QA_FLAG_VAR}`);
      if (k === QA_URL_VAR) equal(v, 'off', `${QA_PROFILE}.env の外の ${QA_URL_VAR}`);
    }
  }
  ok(!JSON.stringify(stripped).includes(DEV_URL_VAR), `${DEV_URL_VAR} が eas.json にある`);
  deepEqual(NEUTRAL, { [QA_FLAG_VAR]: '0', [QA_URL_VAR]: 'off' });
});

test('eas.json：testflight-proplus-qa は PRO_PLUS_QA="1" を持ち、QA の URL を自分の env に置くなら resolveQaGatewayUrl を通る値だけ（置くまでは継承した "off" で無効）。開発専用の変数は置かない', () => {
  const eff = effectiveEnv(QA_PROFILE);
  equal(eas[QA_PROFILE].env.EXPO_PUBLIC_PRO_PLUS_QA, '1', 'QA の profile 自身の env に "1"（文字列）');
  equal(eff.EXPO_PUBLIC_PRO_PLUS_QA, '1', 'production から継承した "0" を上書きする');
  ok(!(DEV_URL_VAR in eff), '開発専用の変数は QA の profile にも置かない');
  if (QA_URL_VAR in (eas[QA_PROFILE].env ?? {})) {
    const raw = eas[QA_PROFILE].env[QA_URL_VAR];
    ok(resolveQaGatewayUrl({ isDev: false, variant: undefined, qa: true, raw }) !== null, `${QA_URL_VAR} が resolveQaGatewayUrl を通らない：${raw}`);
  } else {
    // まだ自分の env に無い間は、production から継承した中立の値（通らない）になる
    equal(eff[QA_URL_VAR], 'off');
    equal(resolveQaGatewayUrl({ isDev: false, variant: undefined, qa: true, raw: eff[QA_URL_VAR] }), null);
  }
  // QA の URL は、QA の profile 以外の祖先（extends 先）には中立の値だけ
  for (const parent of chain(QA_PROFILE).slice(1)) equal(eas[parent].env?.[QA_URL_VAR], 'off', `${parent} の ${QA_URL_VAR}`);
});

test('eas.json の確認の関数そのものの確認：QA の profile は production を extends し、その env を有効な env として拾う', () => {
  // 守りの関数が extends を辿っていることを、今の eas.json で確かめる（循環・欠けた親は effectiveEnv が失敗にする）
  equal(effectiveEnv(QA_PROFILE).TABIRATE_IOS_LANGUAGE_MENU, undefined);
  for (const k of Object.keys(eas.production.env)) ok(k in effectiveEnv(QA_PROFILE), `親（production）の env の ${k} を拾っている`);
  // 子（QA）の env が親の中立の値に勝つ
  equal(effectiveEnv(QA_PROFILE)[QA_URL_VAR], eas[QA_PROFILE].env[QA_URL_VAR] ?? 'off');
  equal(effectiveEnv(QA_PROFILE).EXPO_PUBLIC_PRO_PLUS_QA, '1');
  deepEqual(chain(QA_PROFILE), [QA_PROFILE, 'production']);
});

// ---- app.config.js の守り（検証用以外の EAS profile に QA の env が入ったら Build を止める） ----
const dynamic = require('../../app.config.js');
const { assertQaEnvOnlyInQaProfile } = dynamic;

test('app.config.js：検証用以外の EAS profile で、PRO_PLUS_QA=1 または QA の URL（"off"・空以外）が入っていたら止める', () => {
  const HOSTURL = `https://${HOST}`;
  for (const profile of [...NON_QA, 'unknown-profile']) {
    throws(() => assertQaEnvOnlyInQaProfile({ EAS_BUILD_PROFILE: profile, [QA_FLAG_VAR]: '1' }), /検証用/, `${profile} PRO_PLUS_QA=1`);
    throws(() => assertQaEnvOnlyInQaProfile({ EAS_BUILD_PROFILE: profile, [QA_URL_VAR]: HOSTURL }), /検証用/, `${profile} QA_URL`);
    throws(() => assertQaEnvOnlyInQaProfile({ EAS_BUILD_PROFILE: profile, [QA_URL_VAR]: 'https://evil.example.com' }), /検証用/, `${profile} 他の URL`);
    throws(() => assertQaEnvOnlyInQaProfile({ EAS_BUILD_PROFILE: profile, [QA_FLAG_VAR]: '1', [QA_URL_VAR]: 'off' }), /検証用/, `${profile} 両方`);
    // 中立の値・未設定・空は通る
    assertQaEnvOnlyInQaProfile({ EAS_BUILD_PROFILE: profile, ...NEUTRAL });
    assertQaEnvOnlyInQaProfile({ EAS_BUILD_PROFILE: profile });
    assertQaEnvOnlyInQaProfile({ EAS_BUILD_PROFILE: profile, [QA_FLAG_VAR]: '', [QA_URL_VAR]: '' });
  }
  // eas.json の中立の値は、そのまま通る（Build を止めない）
  for (const name of NON_QA) assertQaEnvOnlyInQaProfile({ EAS_BUILD_PROFILE: name, ...effectiveEnv(name) });
});

test('app.config.js：QA の profile では QA の env を許す。EAS の Build でなければ（EAS_BUILD_PROFILE なし・空）検査しない', () => {
  assertQaEnvOnlyInQaProfile({ EAS_BUILD_PROFILE: QA_PROFILE, [QA_FLAG_VAR]: '1', [QA_URL_VAR]: `https://${HOST}` });
  assertQaEnvOnlyInQaProfile({ [QA_FLAG_VAR]: '1', [QA_URL_VAR]: `https://${HOST}` });
  assertQaEnvOnlyInQaProfile({ EAS_BUILD_PROFILE: '', [QA_FLAG_VAR]: '1' });
});

test('app.config.js：エクスポートされた設定の関数が、実際の process.env でこの検査を呼ぶ（検査だけ別にあって使われていない、を防ぐ）', () => {
  const keys = ['EXPO_PUBLIC_TABIRATE_STANDALONE', 'EAS_BUILD_PROFILE', QA_FLAG_VAR, QA_URL_VAR, 'TABIRATE_APP_VARIANT', 'TABIRATE_IOS_LANGUAGE_MENU'];
  const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  const appJson = JSON.parse(read('app.json')).expo;
  try {
    for (const k of keys) delete process.env[k];
    process.env.EAS_BUILD_PROFILE = 'production';
    process.env[QA_FLAG_VAR] = '1';
    throws(() => dynamic({ config: structuredClone(appJson) }), /検証用/);
    process.env.EAS_BUILD_PROFILE = QA_PROFILE;
    ok(dynamic({ config: structuredClone(appJson) }));
    process.env.EAS_BUILD_PROFILE = 'production';
    Object.assign(process.env, NEUTRAL);
    ok(dynamic({ config: structuredClone(appJson) }));
  } finally {
    for (const k of keys) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
});

// ---- リポジトリに入っている .env* の守り ----
test('Git に入っている .env*（.env.example を除く）は、PRO_PLUS_QA=1・QA の URL・開発専用の URL を有効にしない（.env.local 等は Git の管理外）', () => {
  const tracked = execFileSync('git', ['ls-files', '-z', '--', '.env*'], { cwd: fileURLToPath(root), encoding: 'utf8' })
    .split('\0')
    .filter((f) => f !== '');
  for (const f of tracked) {
    if (f === '.env.example' || f.endsWith('/.env.example')) continue;
    const text = read(f);
    for (const line of text.split(/\r?\n/)) {
      const m = /^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
      if (!m) continue;
      const [, key, value] = m;
      const v = value.replace(/^["']|["']$/g, '');
      if (key === QA_FLAG_VAR) ok(v !== '1', `${f} が ${QA_FLAG_VAR}=1 を設定している`);
      if (key === QA_URL_VAR) ok(v === '' || v === 'off', `${f} が ${QA_URL_VAR} を設定している`);
      if (key === DEV_URL_VAR) ok(v === '' || v === 'off', `${f} が ${DEV_URL_VAR} を設定している`);
    }
  }
  // .env.example 自体も、これらの変数を有効な値で持たない
  const example = read('.env.example');
  for (const key of [QA_URL_VAR, DEV_URL_VAR]) ok(!new RegExp(`^\\s*${key}\\s*=\\s*\\S`, 'm').test(example), `.env.example に ${key}`);
  ok(!new RegExp(`^\\s*${QA_FLAG_VAR}\\s*=\\s*1`, 'm').test(example), `.env.example に ${QA_FLAG_VAR}=1`);
});
