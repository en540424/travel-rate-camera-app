/**
 * 自社の中継 `GET /v1/fx/latest`（W-09・設計書 §4-6）。URL が空（`FX_RELAY_URL` は HX-2 の確定まで空）・https でない時は
 * **`fetch` を呼ばず** `unconfigured`。応答 → `FxSnapshot` の対応づけは `fx-response-core.ts` の `mapRelayResponse`（§4-6 の表）。
 * `fx-source*` の一部（`fx-service.ts` 以外は import しない）。
 */
import { FX_RELAY_URL } from '../../config/fx';
import { mapRelayResponse } from './fx-response-core';
import type { FxFetchResult, FxSource, FxSourceEnv } from './fx-source';
import { fetchJson, isConfiguredHttpsUrl } from './fx-source-http';

export function createRelaySource(env: FxSourceEnv): FxSource {
  return {
    id: 'relay',
    configured: () => isConfiguredHttpsUrl(env.relayUrl ?? FX_RELAY_URL),
    async fetchLatest(signal: AbortSignal): Promise<FxFetchResult> {
      const url = env.relayUrl ?? FX_RELAY_URL;
      if (!isConfiguredHttpsUrl(url)) return { ok: false, error: 'unconfigured' }; // fetch を参照もしない
      const res = await fetchJson(url, env, signal);
      if (!res.ok) return res;
      const snapshot = mapRelayResponse(res.body, (env.now ?? (() => new Date()))());
      return snapshot === null ? { ok: false, error: 'invalid' } : { ok: true, snapshot };
    },
  };
}
