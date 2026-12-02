/**
 * 開発専用の AI 翻訳中継 URL の上書き（純粋関数・試験済み）。公開の設定（`AI_GATEWAY_URL`）には触れない。
 *
 * 次の**すべて**を満たす時だけ URL を返す。ひとつでも外れたら null（無視）：
 * 1. `isDev`（`__DEV__`）が true
 * 2. アプリの種類が `dev-isolated`（Bundle ID `com.estep.travelratecamera.dev` の開発専用アプリ。app.config.js の `extra.appVariant`）
 * 3. 値が `https:` の URL で、ユーザー名・パスワードを含まない（http・空・壊れた値は捨てる）
 * 末尾の `/` は取り除く（呼び出し側は `${base}/v1/...` と連結する）。
 */
export const DEV_ISOLATED_VARIANT = 'dev-isolated';

export function resolveDevGatewayUrl(input: { isDev: boolean; variant: unknown; raw: unknown }): string | null {
  if (input.isDev !== true) return null;
  if (input.variant !== DEV_ISOLATED_VARIANT) return null;
  if (typeof input.raw !== 'string') return null;
  const trimmed = input.raw.trim();
  if (trimmed === '') return null;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:') return null;
  if (url.username !== '' || url.password !== '' || url.hostname === '') return null;
  // クエリ・フラグメントは付けられない（`${base}/v1/...` と連結するため）
  if (url.search !== '' || url.hash !== '' || trimmed.includes('?') || trimmed.includes('#')) return null;
  return trimmed.replace(/\/+$/, '');
}
