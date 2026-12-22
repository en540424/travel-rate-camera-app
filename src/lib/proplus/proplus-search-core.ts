/**
 * PP-08 横断検索（Pro+ のデータ）の純粋関数。設計書 §5-6。端末の中だけ・通信なし・AI なし。
 *
 * 比べる前に、検索語と対象の文字を両方 NFKC で正規化して小文字にし、部分一致する。
 * 対象：予定（題名・メモ）・場所（名前・メモ・開ける地図のリンク）・メモ（題名・本文）・持ち物と買い物（題名・メモ）・リマインダー（題名）・添付（題名・URL）。
 * 記録のメモ（`conversion_history.memo`）は別の読み取りだけのクエリ（`searchHistoryMemo`・W-18）。
 * 結果は種類ごとにまとめ、各 `searchPerKindMax` 件まで（`total` は上限で切る前の一致の件数）。削除済みは対象外。
 * アクセスの条件（`canViewProPlusData` が真の時だけ画面を出す）は画面の側。
 */
import { PROPLUS_LIMITS } from '@/config/proplus-limits';

import {
  knownAttachment, knownListItem, knownNote, knownReminder,
  type Attachment, type ListItem, type ProPlusStateV2, type Reminder, type TripNote,
} from './proplus-v2-core';
import { openableMapUrl } from './map-link-core';
import type { Place } from './places-core';
import type { TripEvent } from './trip-events-core';

/**
 * 検索のための正規化（NFKC → 小文字 → 小文字化の癖を揃える）。**メモリの検索・記録のメモの検索（JS の側）・検索語は、すべてこの1つを使う**。
 * 小文字化（`toLowerCase`）の癖を2つ揃える（独立検品 P の指摘）：
 * - 語末のシグマ：`Σ` は語末で `ς`、それ以外で `σ` に小文字化される（`ΟΣ` → `ος`・`ΟΣΑ` → `οσα`）。`ς` → `σ` に揃え、`ΟΣ` が `ΟΣΑ` で見つかる
 * - `İ`（ドット付きの大文字 I）は `i` + U+0307（結合ドット）に小文字化される。`i` の後の U+0307 を外し、`İSTANBUL` が `istanbul` で見つかる
 * **設計に決めが無いので、変えない点**（今の動きを保つ。直すなら Human の決めが要る）：`ß` と `SS`（`straße` は `STRASSE` に当たらない）・アクセントの同一視
 * （`cafe` は `Café` に当たらない。`é` の合成・分解の違いだけは NFKC で同じになる）・ひらがなとカタカナ
 */
export function normalizeForSearch(s: string): string {
  return s.normalize('NFKC').toLowerCase().replace(/\u03C2/g, '\u03C3').replace(/i\u0307/g, 'i');
}

/**
 * 検索語から「比べる語」を作る（正規化 → 前後の空白を除く）。**メモリの検索・記録のメモの検索・空かどうかの判定は、すべてこの1つを使う**
 * （片方だけ正規化する・別々に作ると、全角の空白だけの語・全角の英数の語の扱いが画面ごとにずれる）。文字列でなければ空。空なら「検索しない」
 */
export function searchNeedle(query: unknown): string {
  return normalizeForSearch(typeof query === 'string' ? query : '').trim();
}

export type SearchGroup<T> = { items: T[]; total: number };
export type SearchResult = {
  places: SearchGroup<Place>;
  events: SearchGroup<TripEvent>;
  notes: SearchGroup<TripNote>;
  listItems: SearchGroup<ListItem>;
  reminders: SearchGroup<Reminder>;
  attachments: SearchGroup<Attachment>;
};

function pick<T extends { id: string; updatedAt: string; deletedAt: string | null }>(
  rows: readonly T[], needle: string, fields: (r: T) => (string | null | undefined)[], tripId: number | null | undefined, tripOf: (r: T) => number | null,
  /** 渡すと、結果の行をこの関数で「今の Build が知っている欄だけ」にする（知らない欄を外へ出さない。版 2 の新しい4種類） */
  toKnown?: (r: T) => T,
): SearchGroup<T> {
  const hits = rows
    .filter((r) => r.deletedAt === null)
    .filter((r) => tripId === undefined || tripOf(r) === tripId)
    .filter((r) => fields(r).some((f) => typeof f === 'string' && normalizeForSearch(f).includes(needle)))
    .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : a.id.localeCompare(b.id)));
  const items = hits.slice(0, PROPLUS_LIMITS.searchPerKindMax);
  return { items: toKnown ? items.map(toKnown) : items, total: hits.length };
}

function empty<T>(): SearchGroup<T> {
  return { items: [], total: 0 };
}

/** 検索語の前後の空白を除いて空なら、全部空。`opts.tripId` を渡すとその旅行のものだけ（場所は登録した旅行） */
export function searchProPlus(s: ProPlusStateV2, query: string, opts: { tripId?: number } = {}): SearchResult {
  const needle = searchNeedle(query);
  if (needle === '') {
    return { places: empty(), events: empty(), notes: empty(), listItems: empty(), reminders: empty(), attachments: empty() };
  }
  const trip = opts.tripId;
  return {
    places: pick(s.places, needle, (p) => [p.name, p.memo, openableMapUrl(p) ?? ''], trip, (p) => p.tripId),
    events: pick(s.events, needle, (e) => [e.title, e.memo], trip, (e) => e.tripId),
    notes: pick(s.notes, needle, (n) => [n.title, n.body], trip, (n) => n.tripId, knownNote),
    listItems: pick(s.listItems, needle, (i) => [i.title, i.memo], trip, (i) => i.tripId, knownListItem),
    reminders: pick(s.reminders, needle, (r) => [r.title], trip, (r) => r.tripId, knownReminder),
    attachments: pick(s.attachments, needle, (a) => [a.title, a.url], trip, (a) => a.tripId, knownAttachment),
  };
}
