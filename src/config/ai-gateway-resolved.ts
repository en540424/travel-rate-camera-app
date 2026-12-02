/**
 * AI 翻訳の中継の URL（実際に使う値）。優先順位は `AI_GATEWAY_URL ?? 開発専用の上書き ?? QA の上書き`。
 * 公開の設定 `AI_GATEWAY_URL`（`ai-gateway.ts`）が常に先で、今は null。
 *
 * 1. 開発専用の上書き（`__DEV__` ＋ 開発専用アプリ `dev-isolated` ＋ `EXPO_PUBLIC_AI_GATEWAY_DEV_URL` が https）。判定は `ai-gateway-dev-url-core.ts` の `resolveDevGatewayUrl`。release では `__DEV__` が false なので常に無視される
 * 2. QA の上書き（Pro+ の検証用 Build＝`PRO_PLUS_QA` の時だけ。`EXPO_PUBLIC_AI_GATEWAY_QA_URL`）。判定は同じファイルの `resolveQaGatewayUrl`：
 *    実機の release の Bundle（`__DEV__` が false）で、アプリの種類が未設定（`.dev` の開発専用アプリ・開発サーバーでは使わない）。
 *    解析した hostname が開発用の中継 Worker（`tabirate-ai-gateway-dev.<label>.workers.dev`）の形に合う https の URL だけ通す。本番の中継・独自ドメイン・IP・localhost は通らない
 *
 * 二重の壁：開発用の中継（APPLE_ENVIRONMENTS=Sandbox）は Sandbox の取引だけを受け付け、本物（Production）の購入には使えない。
 * ただしこの壁が止めるのは「使うこと」で、「接続すること」ではない。QA の上書きが通れば、アプリは Sandbox の署名つきの取引（JWS）を先に中継へ送り、中継が拒否するのはその後。
 * だから接続先そのものを、上の host の検査・eas.json の置き場所・app.config.js の検査で固く絞っている。
 * 運用の注意：`EXPO_PUBLIC_AI_GATEWAY_QA_URL` は **eas.json の `build.testflight-proplus-qa.env` にだけ**置く。QA のプロファイルは `environment: production` を使うので、
 * expo.dev の環境変数（production 環境）に置くと正式版の Build にも入ってしまう。そこには置かない（`ai-gateway-qa-url.test.mjs` が eas.json を検査する）。
 */
import Constants from 'expo-constants';

import { AI_GATEWAY_URL } from '@/config/ai-gateway';
import { PRO_PLUS_QA } from '@/config/feature-flags';

import { resolveDevGatewayUrl, resolveQaGatewayUrl } from './ai-gateway-dev-url-core';

/** 開発専用アプリの種類（app.config.js の `extra.appVariant`。TABIRATE_APP_VARIANT を build・開発サーバーの解決時に写したもの） */
const APP_VARIANT: unknown = Constants.expoConfig?.extra?.appVariant;

/** 開発専用の上書きの URL（無効なら null）。`process.env.EXPO_PUBLIC_*` は Metro が文字列として埋め込むので、この書き方（ドット記法）のまま使う */
const DEV_GATEWAY_URL_OVERRIDE: string | null = resolveDevGatewayUrl({
  isDev: __DEV__,
  variant: APP_VARIANT,
  raw: process.env.EXPO_PUBLIC_AI_GATEWAY_DEV_URL,
});

/** QA の上書きの URL（Pro+ の検証用 Build の時だけ・開発用の中継の host だけ。無効なら null）。ドット記法のまま読む（上と同じ理由） */
const QA_GATEWAY_URL_OVERRIDE: string | null = resolveQaGatewayUrl({
  qa: PRO_PLUS_QA,
  isDev: __DEV__,
  variant: APP_VARIANT,
  raw: process.env.EXPO_PUBLIC_AI_GATEWAY_QA_URL,
});

/** 実際に使う中継の URL。null＝未設定（本番の現状）または開発で模擬 */
export const RESOLVED_AI_GATEWAY_URL: string | null = AI_GATEWAY_URL ?? DEV_GATEWAY_URL_OVERRIDE ?? QA_GATEWAY_URL_OVERRIDE;
