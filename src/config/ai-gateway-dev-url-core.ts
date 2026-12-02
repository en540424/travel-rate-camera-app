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

/**
 * QA（Pro+ の検証用 Build）が接続してよい中継の host。自分の Cloudflare アカウント（workers.dev の subdomain `wandering-limit-f916`）の
 * 開発用の中継 Worker（`tabirate-ai-gateway-dev`）ひとつだけ（完全一致）。本番の中継・他のアカウントの同名の Worker・独自ドメイン・IP・localhost は通さない。
 * 2026-12-02 に Human が deploy した URL に絞った（独立監査 S2：任意のアカウントの同名の Worker へ StoreKit の取引を送らない）。
 * アカウントの subdomain を変えたら、ここと eas.json の `testflight-proplus-qa.env` と試験を一緒に直す。
 */
export const QA_GATEWAY_HOST = 'tabirate-ai-gateway-dev.wandering-limit-f916.workers.dev';

/**
 * Pro+ の検証用 Build（`testflight-proplus-qa`）だけが、開発用の中継（Cloudflare Workers）へ接続するための上書き（純粋関数・試験済み）。
 * 公開の設定（`AI_GATEWAY_URL`）には触れない。`resolveDevGatewayUrl`（`__DEV__` ＋ dev-isolated）とは別の経路で、別の環境変数を読む。
 *
 * 次の**すべて**を満たす時だけ URL を返す。ひとつでも外れたら null（無視）：
 * 0. 実機の release の Bundle（`isDev` が真偽値の `false`＝`__DEV__` が false）で、アプリの種類（`variant`）が未設定（`undefined`）。
 *    開発サーバー・`dev-isolated` の開発専用アプリ（`.dev`）は QA の経路を使わない（開発専用は `resolveDevGatewayUrl` の経路）
 * 1. `qa` が真偽値の `true`（ビルド時の `PRO_PLUS_QA`。文字列 '1' や truthy は通さない）
 * 2. 値が文字列で、前後の空白を除いて空でなく、内部に空白・制御文字がない
 * 3. `https:` の URL で、ユーザー名・パスワード・ポート・クエリ・フラグメントを含まない（`?`・`#` を含む生の文字列も捨てる）
 * 4. パスは空か `/` だけ
 * 5. 解析した URL の hostname が `QA_GATEWAY_HOST`（自分のアカウントの開発用の中継の Worker）と完全に一致する
 * 返す値は、解析した hostname から組み直した `https://<hostname>`（生の文字列は返さない。末尾の `/` は付かない）。
 */
export function resolveQaGatewayUrl(input: { qa: unknown; raw: unknown; isDev: unknown; variant: unknown }): string | null {
  if (input.isDev !== false) return null;
  if (input.variant !== undefined) return null;
  if (input.qa !== true) return null;
  if (typeof input.raw !== 'string') return null;
  const trimmed = input.raw.trim();
  if (trimmed === '') return null;
  // URL の解析は内部のタブ・改行を黙って取り除くので、先に空白・制御文字を含むものを捨てる
  if (/[\s\u0000-\u001f\u007f]/.test(trimmed)) return null;
  // `?`・`#` と、URL の解析が `/` と同じに扱う `\` は、生の文字列の段階で捨てる
  if (trimmed.includes('?') || trimmed.includes('#') || trimmed.includes('\\')) return null;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:') return null;
  if (url.username !== '' || url.password !== '') return null;
  if (url.search !== '' || url.hash !== '') return null;
  // ポートは書かせない（既定の 443 を明示した場合は URL が port を空にするので、書かれた文字列の authority で見る）
  const afterScheme = trimmed.slice(trimmed.indexOf('//') + 2);
  const authority = afterScheme.split('/')[0];
  if (authority.includes(':') || authority.includes('@') || url.port !== '') return null;
  // パスは書かれた文字列で見る（URL の解析は `/.`・`/..` を `/` に直してしまうため）。空か `/` 1つだけ
  const rawPath = afterScheme.slice(authority.length);
  if (rawPath !== '' && rawPath !== '/') return null;
  if (url.pathname !== '/') return null;
  if (url.hostname !== QA_GATEWAY_HOST) return null;
  return `https://${url.hostname}`;
}
