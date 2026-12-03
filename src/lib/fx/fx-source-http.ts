/**
 * 出所の共通の通信（W-09・設計書 §4-6「取得の共通」）：10秒で打ち切る・200 以外は `http`・JSON として読めなければ `invalid`。
 * `fx-source*` の一部（`fx-service.ts` 以外は import しない）。
 *
 * - 打ち切りは `AbortController` で、**本文を読み終わるまで**が10秒（`res.text()` も同じ時計）。分類は**打ち切りの印**で決める（エラーの名前を見ない）
 * - `fetch` が `signal` を無視して返ってこない場合も、時計が先に切れれば `timeout` を返す（競争させる）
 * - 呼び手の `signal`（`fx-service` が渡す）が先に中止されたら `network`（利用者の中止・打ち切りではない）
 * - 利用者を識別する値は送らない：見出しは `User-Agent`（あれば）と `Accept` だけ・本文なし・`credentials: 'omit'`
 * - 本文が大きすぎる（`MAX_BODY_CHARS` 文字）時は `invalid`（全通貨でも数十 KB）
 */
import { FX_SCHEDULE } from '../../config/fx';
import type { FxFetchError } from './fx-schedule-core';
import type { FxFetchLike, FxSourceEnv } from './fx-source';

/** 本文の上限（文字数）。33通貨の応答は数 KB。これを超える応答は読まない */
export const MAX_BODY_CHARS = 1_000_000;

export type HttpJsonResult = { ok: true; body: unknown } | { ok: false; error: FxFetchError };

/** `https://` で始まる URL か（空・空白・平文の `http://` は未設定として扱う） */
export function isConfiguredHttpsUrl(url: unknown): url is string {
  return typeof url === 'string' && /^https:\/\/\S+$/.test(url.trim()) && url.trim() === url;
}

function resolveFetch(env: FxSourceEnv): FxFetchLike | null {
  if (typeof env.fetch === 'function') return env.fetch;
  const g = (globalThis as { fetch?: unknown }).fetch;
  return typeof g === 'function' ? (g as FxFetchLike).bind(globalThis) : null;
}

const TIMEOUT = Symbol('fx-timeout');

export async function fetchJson(
  url: string,
  env: FxSourceEnv,
  outer: AbortSignal | undefined,
): Promise<HttpJsonResult> {
  const doFetch = resolveFetch(env);
  if (doFetch === null) return { ok: false, error: 'network' };
  const timeoutMs = typeof env.timeoutMs === 'number' && env.timeoutMs > 0 ? env.timeoutMs : FX_SCHEDULE.fetchTimeoutMs;
  const setT = env.setTimeout ?? ((fn: () => void, ms: number) => globalThis.setTimeout(fn, ms));
  const clearT = env.clearTimeout ?? ((id: unknown) => globalThis.clearTimeout(id as never));
  const controller = new AbortController();
  let timedOut = false;
  let timer: unknown;
  const onOuterAbort = () => controller.abort();
  if (outer?.aborted) controller.abort();
  else outer?.addEventListener?.('abort', onOuterAbort, { once: true });
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (typeof env.userAgent === 'string' && env.userAgent !== '') headers['User-Agent'] = env.userAgent;

  const timeoutPromise = new Promise<typeof TIMEOUT>((resolve) => {
    timer = setT(() => {
      timedOut = true;
      controller.abort();
      resolve(TIMEOUT);
    }, timeoutMs);
  });

  const work = (async (): Promise<HttpJsonResult> => {
    const res = await doFetch(url, { method: 'GET', headers, credentials: 'omit', signal: controller.signal });
    if (res.status !== 200) return { ok: false, error: 'http' };
    const text = await res.text();
    if (typeof text !== 'string' || text.length > MAX_BODY_CHARS) return { ok: false, error: 'invalid' };
    try {
      return { ok: true, body: JSON.parse(text) as unknown };
    } catch {
      return { ok: false, error: 'invalid' };
    }
  })();

  try {
    const winner = await Promise.race([work, timeoutPromise]);
    if (winner === TIMEOUT) {
      work.catch(() => undefined); // 打ち切った後の失敗は捨てる（未処理の拒否を出さない）
      return { ok: false, error: 'timeout' };
    }
    return winner;
  } catch {
    return { ok: false, error: timedOut ? 'timeout' : 'network' };
  } finally {
    clearT(timer);
    outer?.removeEventListener?.('abort', onOuterAbort);
  }
}
