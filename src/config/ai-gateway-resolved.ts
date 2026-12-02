/**
 * AI 翻訳の中継の URL（実際に使う値）。公開の設定 `AI_GATEWAY_URL`（`ai-gateway.ts`）が優先で、null の時だけ
 * 開発専用の上書き（`__DEV__` ＋ 開発専用アプリ `dev-isolated` ＋ `EXPO_PUBLIC_AI_GATEWAY_DEV_URL` が https）を見る。判定は `ai-gateway-dev-url-core.ts`。
 * release では `__DEV__` が false なので、上書きは常に無視される。
 */
import Constants from 'expo-constants';

import { AI_GATEWAY_URL } from '@/config/ai-gateway';

import { resolveDevGatewayUrl } from './ai-gateway-dev-url-core';

/** 開発専用アプリの種類（app.config.js の `extra.appVariant`。TABIRATE_APP_VARIANT を build・開発サーバーの解決時に写したもの） */
const APP_VARIANT: unknown = Constants.expoConfig?.extra?.appVariant;

/** 上書きの URL（無効なら null）。`process.env.EXPO_PUBLIC_*` は Metro が文字列として埋め込むので、この書き方（ドット記法）のまま使う */
const DEV_GATEWAY_URL_OVERRIDE: string | null = resolveDevGatewayUrl({
  isDev: __DEV__,
  variant: APP_VARIANT,
  raw: process.env.EXPO_PUBLIC_AI_GATEWAY_DEV_URL,
});

/** 実際に使う中継の URL。null＝未設定（本番の現状）または開発で模擬 */
export const RESOLVED_AI_GATEWAY_URL: string | null = AI_GATEWAY_URL ?? DEV_GATEWAY_URL_OVERRIDE;
