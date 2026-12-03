/**
 * 為替の出所の応答 → `FxSnapshot`（検査の前の形）への対応づけと、取得日時の整え方（W-09・設計書 §4-6・§4-9・§4-3）。
 * 純粋関数。react-native・expo・`fetch` を import しない（`fx-source-*.ts` と `fx-apply-core.ts` が使う）。
 *
 * - ここが返す `FxSnapshot` は**検査の前**（`suspect` は空）。検査は `fx-service` が `validateSnapshot` で行う（形・値の範囲・日付・
 *   未来の取得日時・模擬の出所）。形が違う（配列・`rates` が無い・`schema` が違う・知らない出所）時は null（＝取得は `invalid`）
 * - 中継の応答の対応づけは §4-6 の表のとおり：`fetched_at` → `fetchedAt`・`provider` → `provider`・`rates` → `rates`（そのまま）・
 *   `via` は `'relay'`・**`receivedAt` は端末の今**（応答の中身ではない）。**`status`・`next_update_after` は入れない**
 * - 直接取得（Frankfurter v2）の `[{ date, base, quote, rate }]` は `provider: 'frankfurter'`・`via: 'direct'`・`fetchedAt` も `receivedAt` も端末の今
 */
import { isoInstantToMs } from './fx-staleness-core';
import { isFxCurrencyCode, isFxProvider, type FxRateEntry, type FxSnapshot } from './fx-snapshot-core';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isoOf(date: Date): string | null {
  if (!(date instanceof Date) || !Number.isFinite(date.getTime())) return null;
  return date.toISOString();
}

/** 自社の中継の `GET /v1/fx/latest` の 200 の本文 → 検査の前のスナップショット。形が違えば null */
export function mapRelayResponse(body: unknown, receivedAt: Date): FxSnapshot | null {
  if (!isRecord(body)) return null; // 配列・null・文字列などは形の違い
  if (body.schema !== 1 || body.base !== 'USD') return null;
  const provider = body.provider;
  if (!isFxProvider(provider)) return null;
  if (typeof body.fetched_at !== 'string') return null;
  if (!isRecord(body.rates)) return null;
  const received = isoOf(receivedAt);
  if (received === null) return null;
  return {
    schema: 1,
    base: 'USD',
    provider,
    via: 'relay',
    fetchedAt: body.fetched_at,
    receivedAt: received, // 端末の今（応答の値ではない）
    rates: body.rates as Record<string, FxRateEntry | undefined>,
    suspect: [],
  };
}

/** Frankfurter v2 の `GET /v2/rates?base=USD&quotes=…` の本文（`[{ date, base, quote, rate }]`）→ 検査の前のスナップショット。使える行が無ければ null */
export function mapFrankfurterResponse(body: unknown, now: Date): FxSnapshot | null {
  if (!Array.isArray(body)) return null;
  const nowIso = isoOf(now);
  if (nowIso === null) return null;
  const rates: Record<string, FxRateEntry | undefined> = {};
  let count = 0;
  for (const item of body) {
    if (!isRecord(item)) continue;
    const { base, quote, rate, date } = item;
    if (base !== 'USD' || !isFxCurrencyCode(quote) || quote === 'USD') continue; // `__proto__` などは形で落ちる
    if (typeof rate !== 'number' || typeof date !== 'string') continue;
    rates[quote] = { rate, date };
    count += 1;
  }
  if (count === 0) return null;
  return {
    schema: 1,
    base: 'USD',
    provider: 'frankfurter',
    via: 'direct',
    fetchedAt: nowIso,
    receivedAt: nowIso,
    rates,
    suspect: [],
  };
}

/**
 * 旅行の自動の値へ書く取得日時の形に揃える：`new Date(isoInstantToMs(x)).toISOString()`（`YYYY-MM-DDTHH:MM:SS.sssZ`）。
 * `trip-auto-rate.ts` は `YYYY-MM-DDTHH:MM:SS(.sss)?Z` だけを通す。中継の `fetched_at` が秒の小数なし・`+00:00` の形でも落とさない。
 * 読めない値は null（**`new Date(null)` は 1970 年になって形の検査を通るので、null を日時にしない**）
 */
export function normalizeFetchedAt(value: unknown): string | null {
  const ms = isoInstantToMs(value);
  if (ms === null) return null;
  try {
    return new Date(ms).toISOString();
  } catch {
    return null;
  }
}

/** `User-Agent` に入れるアプリの名前（英数字だけ） */
export const FX_USER_AGENT_NAME = 'TravelRateCamera';

/** `User-Agent`：アプリの名前と版だけ（利用者を識別する値を入れない）。名前・版は英数字と `.`・`_`・`-` だけにする */
export function buildUserAgent(name: string, version?: string | null): string {
  const clean = (s: string) => s.replace(/[^A-Za-z0-9._-]/g, '');
  const n = clean(String(name)) || 'App';
  const v = typeof version === 'string' ? clean(version) : '';
  return v === '' ? n : `${n}/${v}`;
}
