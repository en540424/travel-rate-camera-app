/**
 * Pro+ のホームの件数（H-X87）：行を押した先の画面に出る物だけを数える。押した先は使用中の旅行の物を出す（地図は「この旅行」が既定）。
 * 使用中の旅行が無い時、地図は全部の場所を出すので場所は全部。ほかの行は旅行を選ぶ案内になるので、件数を出さない（呼ぶ側）。
 * 消した物はここでは除かない（数える関数が除く）。日常の買い物は旅行に属さないので入らない（押した先の最初の表示は旅行の買い物）
 */
import type { ProPlusStateV2 } from './proplus-v2-core';

export function homeTripData(data: ProPlusStateV2, activeTripId: number | null): ProPlusStateV2 {
  const mine = <T extends { tripId: number | null }>(rows: readonly T[]): T[] => (activeTripId === null ? [] : rows.filter((r) => r.tripId === activeTripId));
  return {
    ...data,
    places: activeTripId === null ? data.places : mine(data.places),
    events: mine(data.events),
    notes: mine(data.notes),
    listItems: mine(data.listItems),
    reminders: mine(data.reminders),
    attachments: mine(data.attachments),
  };
}
