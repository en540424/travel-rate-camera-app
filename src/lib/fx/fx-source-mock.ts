/**
 * 模擬の出所（W-09・設計書 §4-6）：通信しない。開発（`__DEV__`）の既定。通貨の表の `rateExampleJpy`（桁感の例）から決まった値を返す。
 * 値は決まっているが、**日付は渡された今（`now`）から作る**（固定の日付だと、30日を超えた後に検査〈`validateSnapshot`〉で全通貨が落ちる）。
 * 模擬の値（`provider: 'mock'`・`via: 'mock'`）は `validateSnapshot` の `allowMock` が真の時だけ通る（本番の Build は渡さない）。
 * `fx-source*` の一部（`fx-service.ts` 以外は import しない）。
 */
import { CURRENCY_CODES, CURRENCY_TABLE } from '../../constants/currencies';
import type { FxRateEntry } from './fx-snapshot-core';
import type { FxFetchResult, FxSource, FxSourceEnv } from './fx-source';

/** 1 USD あたりのその通貨（`rateExampleJpy` の比から。USD 自身は 1） */
export function mockPerUsdRates(now: Date): Record<string, FxRateEntry> {
  const date = now.toISOString().slice(0, 10);
  const usdJpy = Number(CURRENCY_TABLE.USD.rateExampleJpy);
  const rates: Record<string, FxRateEntry> = {};
  for (const code of CURRENCY_CODES) {
    const jpy = Number(CURRENCY_TABLE[code].rateExampleJpy);
    if (!Number.isFinite(jpy) || jpy <= 0) continue;
    rates[code] = { rate: code === 'USD' ? 1 : usdJpy / jpy, date };
  }
  return rates;
}

export function createMockSource(env: FxSourceEnv): FxSource {
  return {
    id: 'mock',
    configured: () => true,
    async fetchLatest(): Promise<FxFetchResult> {
      const now = (env.now ?? (() => new Date()))();
      if (!Number.isFinite(now.getTime())) return { ok: false, error: 'invalid' };
      const iso = now.toISOString();
      return {
        ok: true,
        snapshot: {
          schema: 1,
          base: 'USD',
          provider: 'mock',
          via: 'mock',
          fetchedAt: iso,
          receivedAt: iso,
          rates: mockPerUsdRates(now),
          suspect: [],
        },
      };
    },
  };
}
