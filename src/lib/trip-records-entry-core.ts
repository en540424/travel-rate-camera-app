/**
 * H-X25 5-B（B4）：旅行の記録の画面（`app/trip-records.tsx`）から、その旅行の Pro+ のデータ・手入力の記録の追加へ入る道の核（純粋関数。React・expo・辞書の値に依らない。`node --test` で検証）。
 *
 * 終了した旅行でも、Pro・Pro+ は「終了」を解かず、その旅行の記録・Pro+ のデータを開いて編集・追加できる。入口は2つ：
 * 1. **Pro+ の行**（旅のしおり〈PP-01 の旅行ハブ。一番上〉・メモ・予定・場所〈買い物マップ〉・リスト・リマインダー・添付）：押すと各一覧の画面へ、旅行の id を経路の引数 `tripId` で渡して開く
 *    （渡す形は `opened-trip-core.ts` の `routeTripParams` と同じ。一覧は `parseRouteTripId` で読むので、使用中の旅行へ落ちない）。
 *    **`access` が `hidden` の時は1行も出さない**（本番は公開フラグが無効＝どのプランでも `hidden`。Pro+ の入口は本番の画面を変えない）
 * 2. **「記録を追加」**（手入力の記録の画面〈B6〉）：**Pro・Pro+ で終了した旅行**の時だけ。**無料版は出さない**（H-X25 D1：無料版は終了した旅行へ記録を足さない＝2026-10-20 Human の決定のまま。
 *    Human の判断待ち。変える時はここの `canAddRecord` と B5 の保存の流れの判定だけ）。画面（B6 の `trip-record-add`）はこの `canAddRecord` が真の時だけボタンを置く
 *
 * 守ること：旅行の id が正しい形（`parseRouteTripId` が読める）でない時は、行も「記録を追加」も出さない（形の違う引数を作らない）。
 * この核は、使用中の旅行・store・DB・為替に触れない（旅行を勝手に選ばない・「終了」を解かない）。
 */
import type { MessageKey } from '@/i18n';
import { parseRouteTripId, routeTripParams } from '@/lib/proplus/opened-trip-core';
import type { ProPlusAccess } from '@/lib/proplus/proplus-access-core';

/** 手入力の「記録を追加」の画面（B6 で作る。ルートの Stack）。まだ画面に結ばない（行き先の定数だけ。引数は旅行の `tripId`〈`routeTripParams` と同じ形〉の予定で、B6 が確かめて結ぶ） */
export const TRIP_RECORD_ADD_PATHNAME = '/trip-record-add';

export type TripRecordsProPlusKey = 'hub' | 'notes' | 'schedule' | 'map' | 'lists' | 'reminders' | 'attachments';
export type TripRecordsProPlusPathname = '/proplus/trip-hub' | '/proplus/notes' | '/proplus/schedule' | '/proplus/map' | '/proplus/lists' | '/proplus/reminders' | '/proplus/attachments';

/** Pro+ の行：種類・題のキー（既存の Pro+ の語）・行き先（`pathname` と、旅行の id を持つ引数） */
export type TripRecordsProPlusRow = {
  key: TripRecordsProPlusKey;
  labelKey: MessageKey;
  href: { pathname: TripRecordsProPlusPathname; params: { tripId: string } };
};

export type TripRecordsEntry = {
  /** 出す Pro+ の行（並びは固定。`access` が `hidden`・旅行の id が正しくない時は空） */
  proPlusRows: TripRecordsProPlusRow[];
  /** 手入力の「記録を追加」を出してよいか（Pro・Pro+ で終了した旅行。Free は常に false＝D1） */
  canAddRecord: boolean;
};

/**
 * Pro+ の行の表（並び・題・行き先の画面）。リストは1行（種類の切り替えは画面の中にある。`kind` を渡さないと持ち物リスト）。
 * 「場所」（買い物マップ。`/proplus/map`）は予定の次（予定 ↔ 地図の対）：地図の画面も経路の引数 `tripId` で、その旅行の場所だけを開く（H-X25 5-B B3b。終了した旅行の場所・予定の「地図で開く」へ入る道）
 */
const PROPLUS_ROWS: readonly { key: TripRecordsProPlusKey; labelKey: MessageKey; pathname: TripRecordsProPlusPathname }[] = [
  { key: 'hub', labelKey: 'proplus.hub.title', pathname: '/proplus/trip-hub' },
  { key: 'notes', labelKey: 'proplus.notes.title', pathname: '/proplus/notes' },
  { key: 'schedule', labelKey: 'proplus.feature.schedule.title', pathname: '/proplus/schedule' },
  { key: 'map', labelKey: 'proplus.feature.map.title', pathname: '/proplus/map' },
  { key: 'lists', labelKey: 'proplus.lists.title', pathname: '/proplus/lists' },
  { key: 'reminders', labelKey: 'proplus.reminders.title', pathname: '/proplus/reminders' },
  { key: 'attachments', labelKey: 'proplus.attachments.title', pathname: '/proplus/attachments' },
];

/**
 * 旅行の記録の画面から出す入口。
 * @param args.access Pro+ の見え方（`useProPlusAccess()`。`hidden`＝公開フラグが無効の本番）
 * @param args.tripId 旅行の id（DB の行の `id`。経路の引数ではない）
 * @param args.ended 終了した旅行か（`archived_at` が入っている）
 * @param args.readOnly 無料版の「閲覧のみ」の旅行か（`isReadOnlyTrip(trip.id)`）
 * @param args.isPro Pro 以上（Pro・Pro+）か（`useIsPro()`）
 */
export function tripRecordsEntry(args: { access: ProPlusAccess; tripId: number; ended: boolean; readOnly: boolean; isPro: boolean }): TripRecordsEntry {
  const route = parseRouteTripId(String(args.tripId));
  if (route.kind !== 'id') return { proPlusRows: [], canAddRecord: false };
  const proPlusRows: TripRecordsProPlusRow[] = [];
  if (args.access !== 'hidden') {
    for (const r of PROPLUS_ROWS) {
      const params = routeTripParams(route);
      if (params !== undefined) proPlusRows.push({ key: r.key, labelKey: r.labelKey, href: { pathname: r.pathname, params } });
    }
  }
  return { proPlusRows, canAddRecord: args.isPro && args.ended && !args.readOnly };
}
