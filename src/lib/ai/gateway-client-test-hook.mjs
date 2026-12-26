// テスト専用：`ai-gateway-client.ts`（本物の HTTP の中継の口）を `node --test` で読むための差し替え（Node の解決フック）。
// 端末の部品（購入の状態・本人認証の通信・設定の定数）だけを固定の値に替え、中継への通信は呼び出し側が `globalThis.fetch` を偽にして見る。
// 本物の中継・事業者へは通信しない。`ts-resolve-hook.mjs` の後に register する（先に呼ばれる）。
const STUBS = {
  '@/config/ai-gateway-resolved': "export const RESOLVED_AI_GATEWAY_URL = globalThis.__noRelay ? null : 'https://relay.test';",
  '@/config/feature-flags': 'export const DEV_PRO_PLUS_PREVIEW = false;',
  '@/stores/purchases-store': "export const usePurchasesStore = { getState: () => ({ customerInfo: { originalAppUserId: 'user-test' } }) };",
  './ai-consent': 'export const AI_CONSENT_VERSION = 1; export async function hasAiConsent() { return globalThis.__revoked !== "translate"; }',
  // 翻訳の版と違う数にして、見出しの取り違えが分かるようにする
  './ai-itinerary-consent': 'export const AI_ITINERARY_CONSENT_VERSION = 7; export async function hasAiItineraryConsent() { return globalThis.__revoked !== "itinerary"; }',
  './ai-assistant-consent': 'export const AI_ASSISTANT_CONSENT_VERSION = 9; export async function hasAiAssistantConsent() { return globalThis.__revoked !== "assistant"; }',
  './ai-auth-client': [
    "export async function getGatewayToken(_base, _id, options) { globalThis.__tokenOptions = options; globalThis.__tokenCalls = (globalThis.__tokenCalls ?? 0) + 1; return globalThis.__token ?? { ok: true, token: 'tok-test' }; }",
    'export function forgetGatewayToken() { globalThis.__forgets = (globalThis.__forgets ?? 0) + 1; }',
    'export async function reexchangeAfterDenied() { return globalThis.__reexchange ?? null; }',
  ].join('\n'),
};

export async function resolve(specifier, context, next) {
  const code = STUBS[specifier];
  if (code !== undefined && (!specifier.startsWith('./') || String(context.parentURL).endsWith('/ai-gateway-client.ts'))) {
    return { url: `data:text/javascript,${encodeURIComponent(code)}`, shortCircuit: true };
  }
  return next(specifier, context);
}
