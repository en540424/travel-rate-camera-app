/**
 * 為替の値の古さの4状態（W-06・設計書 §4-8）。純粋関数。react-native・expo・辞書を import しない。
 *
 * 判定は上から順（最初に当たったものを使う）：
 *   unavailable        値が無い・読めない、または `age > 14日`
 *   needs_confirmation `age > 7日`、または**未来**（下）
 *   stale              `age > 36時間`、または `dateAge > 5日`
 *   fresh              それ以外
 * `age` ＝ `now − fetchedAt`、`dateAge` ＝ 端末の UTC の今日 − レート日付（日数）。
 * **境目ちょうどは軽い方の状態**（「より大きい」だけが重くなる）。数値は `config/fx.ts`。
 *
 * **未来の値**（端末の時計のずれ・時計を戻した跡・壊れた値）は `fresh` にしない：
 *   `fetchedAt` が `now` より `FX_VALIDATION.futureToleranceMs` を超えて先、または
 *   レート日付が UTC の今日より `rateDateMaxFutureDays` を超えて先 → `needs_confirmation`
 *   （既定は使わない。利用者が確かめれば使える）。幅の内側の未来は古さ 0 として今までどおり
 */
import { FX_STALENESS, FX_TIME, FX_VALIDATION } from '../../config/fx';

export type FxStaleness = 'fresh' | 'stale' | 'needs_confirmation' | 'unavailable';

const YMD = /^(\d{4})-(\d{2})-(\d{2})$/;
/** 時刻帯（`Z` か `±hh:mm`）つきの ISO 8601。時刻帯が無いと `Date.parse` が端末の時刻帯で読むので受け付けない */
const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

/** `YYYY-MM-DD` の実在の日付なら、その日の UTC 0時のミリ秒。そうでなければ null（`2026-02-30` も null） */
export function ymdToUtcMs(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const m = YMD.exec(value);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const ms = Date.UTC(y, mo - 1, d);
  const back = new Date(ms);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) return null;
  return ms;
}

/** ISO 8601 の日時として読める文字列ならそのミリ秒、そうでなければ null */
export function isoInstantToMs(value: unknown): number | null {
  if (typeof value !== 'string' || !ISO_INSTANT.test(value)) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

/** `now` の UTC の日付の 0時のミリ秒 */
export function utcDayStartMs(now: Date): number {
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
}

/**
 * レート日付が今日（UTC）より何日前か（日数の整数。未来は負）。読めない日付は null。
 */
export function rateDateAgeDays(rateDate: unknown, now: Date): number | null {
  const ms = ymdToUtcMs(rateDate);
  if (ms === null) return null;
  return Math.round((utcDayStartMs(now) - ms) / FX_TIME.DAY_MS);
}

/**
 * 値の古さ。`fetchedAt`・`rateDate` のどちらかが無い・読めない時は `unavailable`（値が無いのと同じ）。
 * 未来の値の扱いは冒頭のとおり：幅（`FX_VALIDATION.futureToleranceMs`・`rateDateMaxFutureDays`）の内側は `age` を 0 として
 * 扱い（古くはならない）、幅を超えて先なら `needs_confirmation`。
 */
export function fxStaleness(
  fetchedAt: string | null | undefined,
  rateDate: string | null | undefined,
  now: Date,
): FxStaleness {
  if (!(now instanceof Date)) return 'unavailable';
  const nowMs = now.getTime();
  const fetchedMs = isoInstantToMs(fetchedAt);
  const dateAge = rateDateAgeDays(rateDate, now);
  if (fetchedMs === null || dateAge === null || !Number.isFinite(nowMs)) return 'unavailable';
  const age = Math.max(0, nowMs - fetchedMs);
  if (age > FX_STALENESS.unavailableAfterMs) return 'unavailable';
  // 未来の値：時計のずれの許容の幅（取得日時）・今日の翌日まで（レート日付）を超えて先なら、fresh にしない
  if (
    fetchedMs - nowMs > FX_VALIDATION.futureToleranceMs ||
    dateAge < -FX_VALIDATION.rateDateMaxFutureDays
  ) {
    return 'needs_confirmation';
  }
  if (age > FX_STALENESS.needsConfirmationAfterMs) return 'needs_confirmation';
  if (age > FX_STALENESS.staleAfterMs || dateAge > FX_STALENESS.staleRateDateDays) return 'stale';
  return 'fresh';
}
