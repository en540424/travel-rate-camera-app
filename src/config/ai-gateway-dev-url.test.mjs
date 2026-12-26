/**
 * 開発専用の AI 翻訳中継 URL の上書き（2026-12-02）。
 * - 純粋関数 `resolveDevGatewayUrl`：__DEV__ かつ dev-isolated かつ https（認証情報なし）の時だけ URL を返す。それ以外は null
 * - 公開の設定は変わらない：AI_GATEWAY_URL=null・AI_VOICE_CAPTURE_READY=false・eas.json のどのプロファイルにも開発専用の上書きの env（EXPO_PUBLIC_AI_GATEWAY_DEV_URL）を置かない（QA の変数は別の試験 ai-gateway-qa-url.test.mjs が見る）
 * - 優先順位：公開の URL があればそれ、無ければ上書き。getAiGateway と use-proplus は同じ値（RESOLVED_AI_GATEWAY_URL）を使う
 */
import { equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { resolveDevGatewayUrl, DEV_ISOLATED_VARIANT } = await import('./ai-gateway-dev-url-core.ts');
const root = new URL('../../', import.meta.url);
const read = (f) => readFileSync(new URL(f, root), 'utf8');

const good = { isDev: true, variant: 'dev-isolated', raw: 'https://tabirate-ai-gateway-dev.example.workers.dev' };

test('dev-isolated の開発サーバー＋https の URL は通る（末尾の / は取り除く・前後の空白は捨てる）', () => {
  equal(DEV_ISOLATED_VARIANT, 'dev-isolated');
  equal(resolveDevGatewayUrl(good), 'https://tabirate-ai-gateway-dev.example.workers.dev');
  equal(resolveDevGatewayUrl({ ...good, raw: 'https://gw.example.workers.dev/' }), 'https://gw.example.workers.dev');
  equal(resolveDevGatewayUrl({ ...good, raw: 'https://gw.example.workers.dev///' }), 'https://gw.example.workers.dev');
  equal(resolveDevGatewayUrl({ ...good, raw: '  https://gw.example.workers.dev/  ' }), 'https://gw.example.workers.dev');
  equal(resolveDevGatewayUrl({ ...good, raw: 'https://gw.example.workers.dev/base/' }), 'https://gw.example.workers.dev/base');
});

test('http・認証情報つき・空・壊れた値・クエリ・他のスキームは無視する', () => {
  for (const raw of [
    'http://gw.example.workers.dev', 'http://192.168.0.10:8787', 'ws://gw.example.workers.dev', 'wss://gw.example.workers.dev',
    'https://user@gw.example.workers.dev', 'https://user:pass@gw.example.workers.dev', 'https://:pass@gw.example.workers.dev',
    '', '   ', 'gw.example.workers.dev', 'https://', 'not a url', 'https://gw.example.workers.dev/?a=1', 'https://gw.example.workers.dev/#x',
    'https://gw.example.workers.dev?', undefined, null, 123, {},
  ]) equal(resolveDevGatewayUrl({ ...good, raw }), null, String(raw));
});

test('開発サーバー（__DEV__）でない・開発専用アプリでないなら、正しい https でも無視する', () => {
  equal(resolveDevGatewayUrl({ ...good, isDev: false }), null, 'release');
  equal(resolveDevGatewayUrl({ ...good, isDev: undefined }), null);
  for (const variant of [undefined, null, '', 'dev', 'production', 'preview', 'Dev-Isolated', 'dev-isolated ', 1]) {
    equal(resolveDevGatewayUrl({ ...good, variant }), null, String(variant));
  }
});

test('公開の設定は変わらない：AI_GATEWAY_URL は null・音声の準備は false・eas.json のどの profile にも開発専用の上書きの env（DEV_URL）を置かない', () => {
  const pub = read('src/config/ai-gateway.ts');
  ok(/export const AI_GATEWAY_URL: string \| null = null;/.test(pub));
  ok(/export const AI_VOICE_CAPTURE_READY = false;/.test(pub));
  const eas = JSON.parse(read('eas.json')).build;
  for (const [name, p] of Object.entries(eas)) ok(!('EXPO_PUBLIC_AI_GATEWAY_DEV_URL' in (p.env ?? {})), name);
  ok(!read('eas.json').includes('EXPO_PUBLIC_AI_GATEWAY_DEV_URL'));
  ok(/SHOW_PRO_PLUS\s*=\s*false/.test(read('src/config/feature-flags.ts')));
  // .env.local は Git に入れない
  ok(/^\.env\*\.local$/m.test(read('.gitignore')));
});

test('優先順位：公開の URL が先、無ければ上書き。getAiGateway と use-proplus は同じ値を使い、上書きの env は埋め込まれる書き方（ドット記法）で読む', () => {
  const resolved = read('src/config/ai-gateway-resolved.ts');
  ok(/RESOLVED_AI_GATEWAY_URL: string \| null = AI_GATEWAY_URL \?\? DEV_GATEWAY_URL_OVERRIDE \?\? QA_GATEWAY_URL_OVERRIDE;/.test(resolved));
  ok(/isDev: __DEV__,/.test(resolved));
  ok(/variant: APP_VARIANT,/.test(resolved));
  ok(/Constants\.expoConfig\?\.extra\?\.appVariant/.test(resolved));
  ok(/raw: process\.env\.EXPO_PUBLIC_AI_GATEWAY_DEV_URL,/.test(resolved));
  const client = read('src/lib/ai/ai-gateway-client.ts');
  ok(/if \(RESOLVED_AI_GATEWAY_URL\) cached = createHttpGateway\(RESOLVED_AI_GATEWAY_URL\.replace/.test(client));
  ok(/else if \(DEV_PRO_PLUS_PREVIEW\) cached = createMockGateway\(\);/.test(client), '上書きなしの開発は今までどおり模擬');
  ok(/aiGatewayConfigured: RESOLVED_AI_GATEWAY_URL !== null/.test(read('src/hooks/use-proplus.ts')));
  // 認証の通信は、中継（createHttpGateway）の base をそのまま受け取る（URL を自分で読まない）
  ok(!/AI_GATEWAY_URL/.test(read('src/lib/ai/ai-auth-client.ts')));
});

test('テキストの翻訳の要求は、同意の版を見出し x-ai-consent-version で付ける（中継の登録表の anthropic の版 2 と同じ・2026-12-02）', () => {
  const client = read('src/lib/ai/ai-gateway-client.ts');
  ok(/headers: \{ 'idempotency-key': key, 'x-ai-consent-version': String\(AI_CONSENT_VERSION\) \}/.test(client));
  ok(/import \{ AI_CONSENT_VERSION, hasAiConsent \} from '\.\/ai-consent';/.test(client));
  // 中継 tabirate-ai-gateway の src/provider/registry.mjs（anthropic の consent_versions: [2]）と同じ版。版を上げる時は中継の登録表も同じ commit の組で変える
  ok(/export const AI_CONSENT_VERSION = 2;/.test(read('src/lib/ai/ai-consent.ts')));
});
