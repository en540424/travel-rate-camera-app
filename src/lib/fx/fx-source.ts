/**
 * 為替の出所の抽象化 `FxSource`（W-09・設計書 §4-6）。**通信するのはここから先だけ**で、`import` してよいのは `lib/fx/fx-service.ts` だけ
 * （INV-10 の静的テスト 1。無料版・未同意・契機の判定 `shouldFetch` を1つの import ですり抜けられない）。
 *
 * - 選ぶのは Build の設定 `FX_SOURCE`（`config/fx.ts`）。実行中に切り替えない・失敗した時に別の出所へ落ちない
 * - **`fetch` は引数（`FxSourceEnv.fetch`）で受け取れる**（テストは偽の `fetch` を渡す。本物のネットワークへ出ない）。既定は `globalThis.fetch` で、
 *   **URL が空・https でない時は `fetch` を参照もしない**（`unconfigured`）
 * - 10秒で打ち切る（`AbortController`。`FX_SCHEDULE.fetchTimeoutMs`）。HTTP の 200 以外は `http`・JSON として読めない・形が違うは `invalid`
 * - `User-Agent` はアプリの名前と版だけ。利用者を識別する値（Cookie・認証・ID）を送らない（`credentials: 'omit'`・本文なし）
 * - ここが返すスナップショットは**検査の前**（`suspect` は空）。検査（`validateSnapshot`）は `fx-service` がする
 */
import type { FxSourceKind } from '../../config/fx';
import type { FxFetchError } from './fx-schedule-core';
import type { FxSnapshot } from './fx-snapshot-core';
import { createDirectSource } from './fx-source-direct';
import { createMockSource } from './fx-source-mock';
import { createRelaySource } from './fx-source-relay';

export type FxFetchResult = { ok: true; snapshot: FxSnapshot } | { ok: false; error: FxFetchError };

export interface FxSource {
  readonly id: FxSourceKind;
  /**
   * この Build で、出所が値を返せる状態か（W-10b）。中継は URL が https で設定されている時だけ真（空＝HX-2 の確定まで偽）・模擬は常に真・直接取得は URL と通貨が揃う時だけ真。
   * 画面は、偽の間は為替の入口を一切出さない（本番の Build は中継の URL が空なので、今の利用者の画面は変わらない）。省略時は真（試験の偽の出所）
   */
  readonly configured?: () => boolean;
  fetchLatest(signal: AbortSignal): Promise<FxFetchResult>;
}

/** 応答のうち使う部分だけ（本物の `Response` はこれを満たす） */
export type FxResponseLike = { status: number; text(): Promise<string> };

/** `fetch` の形（使う引数だけ）。本物の `fetch` はこれを満たす */
export type FxFetchLike = (
  url: string,
  init: { method: 'GET'; headers: Record<string, string>; credentials: 'omit'; signal: AbortSignal },
) => Promise<FxResponseLike>;

export type FxSourceEnv = {
  /** 省略時は `globalThis.fetch`（URL が設定されている時だけ参照する） */
  fetch?: FxFetchLike;
  now?: () => Date;
  /** 省略時は `config/fx.ts` の `FX_RELAY_URL`（空＝未設定） */
  relayUrl?: string;
  /** 直接取得の URL（省略時は `FRANKFURTER_RATES_URL`）・基準・取りたい通貨（`quotes`。空なら未設定） */
  frankfurterUrl?: string;
  frankfurterBase?: string;
  quotes?: readonly string[];
  /** `User-Agent`（アプリの名前と版だけ。`buildUserAgent`）。省略時は送らない */
  userAgent?: string;
  /** 打ち切り（ミリ秒。省略時は `FX_SCHEDULE.fetchTimeoutMs`） */
  timeoutMs?: number;
  setTimeout?: (fn: () => void, ms: number) => unknown;
  clearTimeout?: (id: unknown) => void;
};

/** `kind` は `config/fx.ts` の `FX_SOURCE`。知らない値は中継（`fxSourceFor` と同じく、開発かどうか分からない時に模擬へ倒さない） */
export function createFxSource(kind: FxSourceKind, env: FxSourceEnv = {}): FxSource {
  switch (kind) {
    case 'mock':
      return createMockSource(env);
    case 'frankfurter_direct':
      return createDirectSource(env);
    default:
      return createRelaySource(env);
  }
}
