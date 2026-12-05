/**
 * 日時（ISO）を、端末の今のタイムゾーンの「今日 15:10」「昨日 15:10」「12月3日 15:10」にする（W-10c・為替の「{time}以降に再取得できます」「最後の取得：{time}」）。
 * **純粋**（値の import は他の純粋な核だけ。node のテストから直接読む）。記録の詳細の `formatSavedAt` と同じ部品・同じ辞書キー（`itemDetail.savedAt.*`）を使う
 * （時刻の文字は `formatClockTime`＝24時間は `HH:MM`・12時間は端末の設定のとき。日付の読み方は `history-date-core.ts`）。
 * 時差・今・時計の形は引数で受ける（テストが固定の表で作れる）。読めない日時は文字列のまま返す（空の文を出さない）。
 */
import type { AppLanguage, TypedTranslator } from '@/i18n';

import { localPartsOf, monthDayOfKey, relativeDay, type OffsetMinutesAt } from './history-date-core';
import { formatClockTime } from './locale-date-core';

export function formatInstantText(
  iso: string,
  ctx: { now: Date; t: TypedTranslator; clock: '24h' | '12h'; language: AppLanguage | string; offsetAt: OffsetMinutesAt },
): string {
  const ms = Date.parse(iso);
  const nowMs = ctx.now.getTime();
  if (!Number.isFinite(ms) || !Number.isFinite(nowMs)) return iso;
  const at = localPartsOf(ms, ctx.offsetAt);
  const time = formatClockTime(at.hours, at.minutes, ctx.clock, ctx.language, ctx.t);
  const rel = relativeDay(localPartsOf(nowMs, ctx.offsetAt).dateKey, at.dateKey);
  if (rel === 'today') return ctx.t('itemDetail.savedAt.today', { time });
  if (rel === 'yesterday') return ctx.t('itemDetail.savedAt.yesterday', { time });
  const { month, day } = monthDayOfKey(at.dateKey);
  return ctx.t('itemDetail.savedAt.monthDay', { month, day, time });
}
