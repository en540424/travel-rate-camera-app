/**
 * PP-08 横断検索（Pro+ のデータ）の純粋関数。設計書 §5-6。端末の中だけ・通信なし・AI なし。
 *
 * 比べる前に、検索語と対象の文字を両方 NFKC で正規化して小文字にする。**語のままの部分一致**が一番上の段。
 * 画面の言語（`opts.language`）を渡すと、分けた語・分野の語・同じ物の語でも探す（`search-terms-core` の `matchSearchFields`）。並びは段の順で、
 * 語のままの一致の中は今までどおり（更新の新しい順）で、いつも先頭。予定の残りは、`opts.nowMs` から見て
 * 分野でない語（地名・便名）が全部ある行 → まだ終わっていない物（段の順 → 近い順）→ 終わった物（段の順 → 新しい順）。予定の種類だけの一致（`kind`）は、予定にほかの一致が 1 件も無ければ全部出す。
 * ほかの一致がある時は、分野でない語が全部ある予定と、広い分野の語（`wideKinds`）の、まだ終わっていない予定だけを足す。言語を渡さなければ、語のままの一致だけ。
 * 対象：予定（題名・メモ）・場所（名前・メモ・開ける地図のリンク）・メモ（題名・本文）・持ち物と買い物（題名・メモ）・リマインダー（題名）・添付（題名・URL）。
 * 記録のメモ（`conversion_history.memo`）は別の読み取りだけのクエリ（`searchHistoryMemo`・W-18）。
 * 結果は種類ごとにまとめ、各 `searchPerKindMax` 件まで（`total` は上限で切る前の一致の件数）。削除済みは対象外。
 * アクセスの条件（`canViewProPlusData` が真の時だけ画面を出す）は画面の側。
 */
import { PROPLUS_LIMITS } from '@/config/proplus-limits';
import type { AppLanguage } from '@/i18n';

import {
  knownAttachment, knownListItem, knownNote, knownReminder,
  type Attachment, type ListItem, type ProPlusStateV2, type Reminder, type TripNote,
} from './proplus-v2-core';
import { openableMapUrl } from './map-link-core';
import type { Place } from './places-core';
import { eventRange, hasUsableEnd, isValidTimeZone, parseLocal, type TripEvent } from './trip-events-core';
import { normalizeForSearch, searchNeedle } from './search-normalize-core';
import { fieldHasTerm, isNameTerm, MATCH_TIERS, matchSearchFields, parseSearchTerms, type ParsedSearch } from './search-terms-core';

export { foldForSearch, foldTries, normalizeForSearch, searchNeedle } from './search-normalize-core';

/** `kindOnly`：予定だけ。狭い分野の語で、当たりが予定の種類だけ（画面は、このまとまりをほかの種類の後ろに置く） */
export type SearchGroup<T> = { items: T[]; total: number; kindOnly?: true };
export type SearchResult = {
  places: SearchGroup<Place>;
  events: SearchGroup<TripEvent>;
  notes: SearchGroup<TripNote>;
  listItems: SearchGroup<ListItem>;
  reminders: SearchGroup<Reminder>;
  attachments: SearchGroup<Attachment>;
};

/** 種類ごとの「探す欄」。段の判定（ここ）と抜粋（画面の側）で同じ並びを使う */
export const SEARCH_FIELDS = {
  places: (p: Place) => [p.name, p.memo, openableMapUrl(p) ?? ''],
  events: (e: TripEvent) => [e.title, e.memo],
  notes: (n: TripNote) => [n.title, n.body],
  listItems: (i: ListItem) => [i.title, i.memo],
  reminders: (r: Reminder) => [r.title],
  attachments: (a: Attachment) => [a.title, a.url],
};

/** 検索の語を作る。画面の言語が無ければ、語のままの一致だけ（分けない） */
export function parseSearchQuery(query: string, language: AppLanguage | undefined): ParsedSearch {
  return language === undefined ? { phrase: searchNeedle(query), questions: [], terms: [], eventKinds: [], wideKinds: [] } : parseSearchTerms(query, language);
}

const KIND_RANK = MATCH_TIERS.indexOf('kind');

// `whole`：分野でない語が全部ある（出すかの判定）。`named`：名指し（地名・便名）が全部ある行は 0、ほかは 1（並びの判定だけ）
// `folded`：畳んで（アクセント・`ß`。H-X82 ④）はじめて出る行は 1。畳まない時の結果の後ろに足す
type Hit<T> = { row: T; rank: number; whole: boolean; named: number; folded: number };
// メソッドの形にする（`pick` の行の型から予定の型へ、そのまま渡せる）
type When<T> = { upcoming(row: T): boolean; group(row: T): number; start(row: T): number };

function pick<T extends { id: string; updatedAt: string; deletedAt: string | null }>(
  rows: readonly T[], parsed: ParsedSearch, fields: (r: T) => (string | null | undefined)[], tripId: number | null | undefined, tripOf: (r: T) => number | null,
  /** 渡すと、結果の行をこの関数で「今の Build が知っている欄だけ」にする（知らない欄を外へ出さない。版 2 の新しい4種類） */
  toKnown?: (r: T) => T,
  /** 予定だけ：種類での弱い一致と、語のままでない一致の並び */
  event?: { kindOf: (r: T) => TripEvent['kind']; when: When<T> },
): SearchGroup<T> {
  let hits: Hit<T>[] = [];
  const others = parsed.terms.filter((x) => !x.domain);
  const names = others.filter(isNameTerm);
  const hasAll = (row: T, terms: typeof others, fold: boolean) => {
    if (terms.length === 0) return false;
    const texts = fields(row).filter((f): f is string => typeof f === 'string').map(normalizeForSearch);
    return terms.every((m) => texts.some((f) => fieldHasTerm(f, m, fold)));
  };
  for (const row of rows) {
    if (row.deletedAt !== null || (tripId !== undefined && tripOf(row) !== tripId)) continue;
    // 畳まない比べ方で当たる行の段・並びは、畳む比べ方を足す前と同じにする
    // 畳んでも当たらない行は、畳まなくても当たらない
    const any = matchSearchFields(fields(row), parsed, event?.kindOf(row));
    if (any === null) continue;
    const plain = matchSearchFields(fields(row), parsed, event?.kindOf(row), false);
    const tier = plain ?? any;
    const fold = plain === null;
    hits.push({ row, rank: MATCH_TIERS.indexOf(tier), whole: hasAll(row, others, fold), named: hasAll(row, names, fold) ? 0 : 1, folded: fold ? 1 : 0 });
  }
  // 上の段がある時、種類だけの一致は、分野でない語が全部ある予定と、広い分野の語の、まだ終わっていない予定だけ
  if (event && hits.some((h) => h.folded === 0 && h.rank < KIND_RANK)) {
    hits = hits.flatMap((h) => {
      if (h.rank < KIND_RANK || h.whole || (parsed.wideKinds.includes(event.kindOf(h.row)) && event.when.upcoming(h.row))) return [h];
      // ここで落ちる種類だけの一致でも、畳めば中身が当たる行は、畳んで当たる行として後ろへ足す
      const rank = MATCH_TIERS.indexOf(matchSearchFields(fields(h.row), parsed, event.kindOf(h.row)) ?? 'kind');
      return rank < KIND_RANK ? [{ ...h, rank, folded: 1 }] : [];
    });
  }
  // まだ終わっていない予定に名指しの行があれば、終わった名指しの行は上げない（出す・出さないは変えない）
  if (event && hits.some((h) => h.folded === 0 && h.named === 0 && event.when.upcoming(h.row))) {
    for (const h of hits) if (!event.when.upcoming(h.row)) h.named = 1;
  }
  // 畳んで当たるだけの行はいつも後ろ。その中と前の行は、それぞれ次の順：語のままの一致が先頭。次に分野でない語が全部ある行（終わった予定でも上）。予定の残りは、終わっていない物が先（段の順 → 近い順）
  hits.sort((a, b) => a.folded - b.folded
    || Number(a.rank > 0) - Number(b.rank > 0)
    || (a.rank > 0 ? a.named - b.named : 0)
    || (a.rank > 0 && event ? event.when.group(a.row) - event.when.group(b.row) : 0)
    || a.rank - b.rank
    || (a.rank > 0 && event ? event.when.start(a.row) - event.when.start(b.row) : 0)
    || (a.row.updatedAt < b.row.updatedAt ? 1 : a.row.updatedAt > b.row.updatedAt ? -1 : a.row.id.localeCompare(b.row.id)));
  const items = hits.slice(0, PROPLUS_LIMITS.searchPerKindMax).map((h) => h.row);
  const group: SearchGroup<T> = { items: toKnown ? items.map(toKnown) : items, total: hits.length };
  // 時・日を聞いている時と、分野でない語が全部ある予定がある時は、予定が答えなので後ろへ回さない
  const asksWhen = parsed.questions.some((x) => x.kind === 'time' || x.kind === 'date');
  if (event && !asksWhen && parsed.wideKinds.length === 0 && hits.length > 0 && hits[0].folded === 0 && hits.every((h) => h.folded === 1 || (h.rank === KIND_RANK && !h.whole))) group.kindOnly = true;
  return group;
}

/** これより今から離れた予定は、時刻帯を調べなくても「これから」か「過ぎた」かが決まる（時刻帯の差は 1 日より小さい） */
const ZONE_WINDOW_MS = 2 * 86400_000;

/** 現地の日時の数字を、そのまま UTC として読んだ値（時刻帯を調べない）。読めなければ null */
function localMs(local: string, allDay: boolean): number | null {
  const p = parseLocal(local, allDay);
  return p === null ? null : Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi);
}

/**
 * 予定の時期と並び：`group` は まだ終わっていない物（0）→ 終わった物（1）→ 日時が読めない物（2）。`start` は近い順・新しい順。開始の順は現地の日時（画面に出る日時）。
 * 終わったかどうかは、今の近くの予定だけ時刻帯で正確に調べる（`eventRange` は重いので、1 件につき多くても 1 回）
 */
function whenOf(nowMs: number | undefined): When<TripEvent> {
  if (nowMs === undefined) return { upcoming: () => false, group: () => 0, start: () => 0 };
  const cache = new Map<TripEvent, { group: number; start: number }>();
  const zones = new Map<string, boolean>();
  const zoneOk = (tz: string) => zones.get(tz) ?? zones.set(tz, isValidTimeZone(tz)).get(tz)!;
  const of = (e: TripEvent) => {
    let v = cache.get(e);
    if (v) return v;
    const start = localMs(e.startsLocal, e.allDay);
    if (start === null) {
      v = { group: 2, start: 0 };
    } else {
      // 逆順の行で「終わった」にしないように、始まりと終わりの遅い方を見る
      let last = Math.max(start, (e.endsLocal === null ? null : localMs(e.endsLocal, e.allDay)) ?? start);
      // 終わりの時刻帯が読めない予定は、遠くても終わりを使わない（名前だけ確かめる。`hasUsableEnd` と同じ扱い）
      if (last > start && !e.allDay && e.endsTz && !zoneOk(e.endsTz)) last = start;
      let upcoming = last > nowMs;
      if (Math.abs(last - nowMs) <= ZONE_WINDOW_MS) {
        // 使えない終わり（逆順・読めない）は、終わりなしと同じ長さで決める
        const range = eventRange(hasUsableEnd(e) ? e : { ...e, endsLocal: null });
        if (range !== null) upcoming = range.end.getTime() > nowMs;
      }
      v = upcoming ? { group: 0, start } : { group: 1, start: -start };
    }
    cache.set(e, v);
    return v;
  };
  return { upcoming: (e) => of(e).group === 0, group: (e) => of(e).group, start: (e) => of(e).start };
}

function empty<T>(): SearchGroup<T> {
  return { items: [], total: 0 };
}

/**
 * 検索語の前後の空白を除いて空なら、全部空。`opts.tripId` を渡すとその旅行のものだけ（場所は登録した旅行）。
 * `opts.language`（画面の言語）で分けた語でも探す。`opts.nowMs`（今の時刻）で、分けた語の段の予定をこれからの物から並べる
 */
export function searchProPlus(s: ProPlusStateV2, query: string, opts: { tripId?: number; language?: AppLanguage; nowMs?: number } = {}): SearchResult {
  const parsed = parseSearchQuery(query, opts.language);
  if (parsed.phrase === '') {
    return { places: empty(), events: empty(), notes: empty(), listItems: empty(), reminders: empty(), attachments: empty() };
  }
  const trip = opts.tripId;
  const F = SEARCH_FIELDS;
  return {
    places: pick(s.places, parsed, F.places, trip, (p) => p.tripId),
    events: pick(s.events, parsed, F.events, trip, (e) => e.tripId, undefined, { kindOf: (e) => e.kind, when: whenOf(opts.nowMs) }),
    notes: pick(s.notes, parsed, F.notes, trip, (n) => n.tripId, knownNote),
    listItems: pick(s.listItems, parsed, F.listItems, trip, (i) => i.tripId, knownListItem),
    reminders: pick(s.reminders, parsed, F.reminders, trip, (r) => r.tripId, knownReminder),
    attachments: pick(s.attachments, parsed, F.attachments, trip, (a) => a.tripId, knownAttachment),
  };
}
