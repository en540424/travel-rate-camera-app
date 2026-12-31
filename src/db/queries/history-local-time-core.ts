/**
 * 記録を保存した瞬間の「現地の日時」を復元する情報（`conversion_history` の `created_utc_offset_min`・`created_time_zone`）の純粋な部分
 * （H-X18・2026-12-05 Human 決定・設計書 `hx18-design` §1・§3）。react-native・expo・DB を import しない
 * （`node --test` から直接 import できる。値の import は `utils/history-date-core.ts`〈自己完結〉の検査の1つだけ。`history-provenance-core.ts` と同じ規律）。
 *
 * ■ 方式：時差の分が復元の正、名前は札
 *   - `created_utc_offset_min`（INTEGER）：保存した瞬間の端末の時刻帯の UTC との時差（分。東京 +540・ホノルル −600）。
 *     現地の日時は `created_at`（UTC）＋ この分の足し算だけで復元する（時刻帯の表〈tzdata〉・`Intl` に頼らない。後で表が直っても変わらない）
 *   - `created_time_zone`（TEXT）：保存した時の端末の IANA の名前（札）。**計算には使わない**（時差が NULL の行は、名前があっても今の規則＝見ている端末の時刻帯）
 *   - どちらも NULL 可・既定値なし。**旧い行は NULL のまま**（推定しない・補わない）。NULL＝「分からない」
 * ■ 書く所
 *   `history.ts` の `insertHistory` の v8 の INSERT だけ（Web は `use-history-web-rows-core.ts` の `buildWebHistoryRow`〈`use-history.web.ts` の `addEntry` が呼ぶ〉）。保存済みの行を書き換える関数は2列に触れない。
 *   `created_at`・時差・名前は**同じ1つの `Date`** から作る（`captureSaveTime`）：別々に時刻を取ると、夏時間の切り替えの瞬間に1時間ずれた組が残り得る
 */

import { isValidUtcOffsetMin } from '@/utils/history-date-core';

/**
 * 保存時の時差（分）として書いてよい・読んでよい値か：整数で −720（UTC−12:00）以上 +840（UTC+14:00）以下。**書く時（ここ）と読む時（`history-date-core.ts` の `recordOffsetAt`）で同じ1つの検査**を使う
 * （範囲は SQL の広めの窓〈`history-date-core.ts` の「from−1日 ≦ … ＜ to+2日」〉が足りる範囲でもある）。
 */
export { isValidUtcOffsetMin, UTC_OFFSET_MIN_LOWER, UTC_OFFSET_MIN_UPPER } from '@/utils/history-date-core';

/** v8 で `conversion_history` に足した、保存時の現地の情報の2列（`V8_COLUMNS` の #12・#13 と同じ並び） */
export const HISTORY_LOCAL_TIME_COLUMNS = ['created_utc_offset_min', 'created_time_zone'] as const;

/** IANA の名前の形：`Asia/Tokyo`・`America/Argentina/Buenos_Aires`・`Etc/GMT+9`・`UTC` を通す */
const TIME_ZONE_NAME = /^[A-Za-z][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+-]+){0,2}$/;
const TIME_ZONE_NAME_MAX = 64;

/**
 * 時刻帯の名前（札）として書いてよい形なら、そのままの文字列。それ以外は null（`''`・長さ 65 以上・形の違う文字・文字でない値）。
 * **読めない時に `'UTC'` を補わない**（見ていない時刻帯を書くことになる。`device-services.ts` の `deviceTimeZone()` は使わない）
 */
export function normalizeTimeZoneName(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  if (value.length < 1 || value.length > TIME_ZONE_NAME_MAX) return null;
  return TIME_ZONE_NAME.test(value) ? value : null;
}

/** `created_at` の形（`datetime('now')` と同じ `YYYY-MM-DD HH:MM:SS`・UTC・Z なし） */
export function toStoredUtc(at: Date): string {
  return at.toISOString().replace('T', ' ').slice(0, 19);
}

export interface SavedLocalTime {
  /** `YYYY-MM-DD HH:MM:SS`（UTC）。`created_at` に明示して書く */
  createdAt: string;
  /** 保存した瞬間の時差（分）。検査を通らなければ null */
  utcOffsetMin: number | null;
  /** 保存した時の時刻帯の名前（札）。読めない・形が違う・例外は null（時差とは別々に null になり得る） */
  timeZone: string | null;
}

/**
 * 1つの `Date`（保存の瞬間）から、`created_at`・時差・名前を作る。
 * - 時差は `-at.getTimezoneOffset()`（`Date` だけ。`Intl` に頼らない）。UTC の `-0` は `0` にする
 * - 名前は `readZone()`（端末の時刻帯の名前を読む関数。`lib/device-time-zone.ts`）を try で読み、`normalizeTimeZoneName` を通す。例外は null
 * - 同期の関数（await を含まない）。SF4 の読み直しと INSERT の間に await を作らない
 */
export function captureSaveTime(at: Date, readZone: () => unknown): SavedLocalTime {
  const createdAt = toStoredUtc(at);
  const offset = -at.getTimezoneOffset();
  const utcOffsetMin = isValidUtcOffsetMin(offset) ? (offset === 0 ? 0 : offset) : null;
  let timeZone: string | null = null;
  try {
    timeZone = normalizeTimeZoneName(readZone());
  } catch {
    timeZone = null;
  }
  return { createdAt, utcOffsetMin, timeZone };
}
