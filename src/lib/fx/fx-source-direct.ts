/**
 * Frankfurter v2 への直接取得（W-09・設計書 §4-6「直接取得 `frankfurter_direct`」）。**どの Build も選ばない**（`fxSourceFor` は `mock` か `relay` だけ）。
 * 端末から `GET https://api.frankfurter.dev/v2/rates?base=USD&quotes=…`（中継と同じ固定の URL）を取り、`[{ date, base, quote, rate }]` を
 * `FxSnapshot`（`provider: 'frankfurter'`・`via: 'direct'`・`fetchedAt` は受け取った時刻）へ直す。予備の出所は持たない。
 * `quotes`（取りたい通貨）が空なら `unconfigured`（呼び手が通貨の表から作って渡す）。`fx-source*` の一部（`fx-service.ts` 以外は import しない）。
 */
import { FRANKFURTER_BASE, FRANKFURTER_RATES_URL } from '../../config/fx';
import { mapFrankfurterResponse } from './fx-response-core';
import type { FxFetchResult, FxSource, FxSourceEnv } from './fx-source';
import { fetchJson, isConfiguredHttpsUrl } from './fx-source-http';

const CODE = /^[A-Z]{3}$/;

/** 直接取得の URL（`quotes` は英大文字3字だけ・重ねない）。作れなければ null */
export function buildFrankfurterUrl(env: FxSourceEnv): string | null {
  const base = env.frankfurterUrl ?? FRANKFURTER_RATES_URL;
  const from = env.frankfurterBase ?? FRANKFURTER_BASE;
  if (!isConfiguredHttpsUrl(base) || !CODE.test(from)) return null;
  const quotes = [...new Set((env.quotes ?? []).filter((c) => typeof c === 'string' && CODE.test(c) && c !== from))];
  if (quotes.length === 0) return null;
  return `${base}?base=${from}&quotes=${quotes.join(',')}`;
}

export function createDirectSource(env: FxSourceEnv): FxSource {
  return {
    id: 'frankfurter_direct',
    configured: () => buildFrankfurterUrl(env) !== null,
    async fetchLatest(signal: AbortSignal): Promise<FxFetchResult> {
      const url = buildFrankfurterUrl(env);
      if (url === null) return { ok: false, error: 'unconfigured' };
      const res = await fetchJson(url, env, signal);
      if (!res.ok) return res;
      const snapshot = mapFrankfurterResponse(res.body, (env.now ?? (() => new Date()))());
      return snapshot === null ? { ok: false, error: 'invalid' } : { ok: true, snapshot };
    },
  };
}
