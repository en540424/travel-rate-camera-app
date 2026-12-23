// テスト専用：`ai-auth-client.ts` を `node --test` で読むための差し替え（Node の解決フック）。端末の証拠は `globalThis.__proofs` が返す。
const STUBS = {
  'react-native': "export const Platform = { OS: 'ios' };",
  '@/config/revenuecat': "export const REVENUECAT_PRO_PLUS_MONTHLY_PRODUCT_ID = 'm'; export const REVENUECAT_PRO_PLUS_ANNUAL_PRODUCT_ID = 'a';",
  '../../../modules/storekit-proof': 'export const currentEntitlementProofs = () => globalThis.__proofs();',
};

export async function resolve(specifier, context, next) {
  if (STUBS[specifier] && String(context.parentURL).includes('/ai-auth-client.ts')) return { url: `data:text/javascript,${encodeURIComponent(STUBS[specifier])}`, shortCircuit: true };
  return next(specifier, context);
}
