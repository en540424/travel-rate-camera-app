/**
 * PP-09 取り込みの「下書き → 確認 → 1 回の保存」（純粋関数。画面の部品・通信・ログを持たない）。設計書 pp09 §3-4・§4-1・§13。
 * 画面は、下書きを `linkDraft` で作り、下の小さい関数で直し、`importDraftProblems` で検査して、`flow.run(buildImportOp(…), …)` で保存する。
 * 利用者に見せる文は、呼び出し側の翻訳関数で、今の予定・場所の検査と同じ物を使う。
 */
import type { TypedTranslator } from '@/i18n';

import { clipChars } from './apple-projection-core';
import { eventDuplicate, eventFormInput, type EventDraft } from './events-screen-core';
import { parseMapLink, openableMapUrl, type MapLink } from './map-link-core';
import { PLACE_NAME_MAX, validatePlaceInput, type Place } from './places-core';
import { proPlusOps, type OpResultV2 } from './proplus-engine-core';
import type { OpContext } from './proplus-store-core';
import { isLive, type ProPlusStateV2 } from './proplus-v2-core';
import { validateEventInput, type TripEvent } from './trip-events-core';

// ─── 型 ──────────────────────────────────────────────────────────────────────────

/** 確認の画面に出す印（§5-5）。B では付けない（旅程の読み取りの単位が使う） */
export type ImportFlag =
  | 'yearEstimated' | 'timeZoneCandidate' | 'dateMissing' | 'dateCheck' | 'endCheck' | 'sourceUnverified' | 'titleFromPlace' | 'duplicate';

export type ImportPlace =
  | { mode: 'none' }
  /** この旅行の今ある場所。`addMapUrl`：その場所にリンクが無い時だけ足す（別のリンクがある時は null） */
  | { mode: 'existing'; placeId: string; addMapUrl: string | null }
  | { mode: 'new'; name: string; mapUrl: string | null; memo: string };

export type ImportDraft = {
  key: string;
  selected: boolean;
  place: ImportPlace;
  /** null＝スポットだけを登録する。`event.placeId` は保存の時に `place` から決める（ここの値は使わない） */
  event: EventDraft | null;
  flags: readonly ImportFlag[];
  /** 元の文の行（旅程の読み取りだけ。1 始まり・両端を含む） */
  lines: { textId: string; from: number; to: number; dateLine: number | null } | null;
};

export type ImportEntry = 'schedule' | 'map';

type TripRange = { startDate: string | null; endDate: string | null };

// ─── 下書きを作る・直す ────────────────────────────────────────────────────────────

/** 取り込みで予定を入れる時の形：題は場所の名前・時刻は空で終日（選んでいない時刻を入れない） */
function importEvent(base: EventDraft, title: string, memo: string): EventDraft {
  return { ...base, title, memo, allDay: true, time: '', endTime: '', placeId: null };
}

/** この旅行の、同じリンクを持つ今ある場所。`url` が地図のリンクでなければ空 */
export function placesWithSameLink(places: readonly Place[], tripId: number, url: string): Place[] {
  const link = parseMapLink(url);
  if (link === null) return [];
  return places.filter((p) => isLive(p) && p.tripId === tripId && openableMapUrl(p) === link.url);
}

/** `setPlaceMapUrl` が足す条件と同じ（null・undefined だけが「無い」。開けない値でも上書きしない） */
export function canOfferAddMapUrl(place: Pick<Place, 'mapUrl'>): boolean {
  return place.mapUrl === null || place.mapUrl === undefined;
}

/**
 * 見分けたリンク 1 つと入り口から下書きの初期値を作る。同じリンクの場所があれば、それを使う（先頭の 1 件）。
 * 無ければ名前が空の新しいスポット。予定は `schedule` から来た時だけ入れる。`eventBase` は `openEventDraft` の返り値。
 */
export function linkDraft(args: {
  key: string; link: MapLink; entry: ImportEntry; eventBase: EventDraft; tripId: number; places: readonly Place[];
}): ImportDraft {
  const same = placesWithSameLink(args.places, args.tripId, args.link.url)[0];
  const place: ImportPlace = same
    ? { mode: 'existing', placeId: same.id, addMapUrl: null }
    : { mode: 'new', name: '', mapUrl: args.link.url, memo: '' };
  const event = args.entry === 'schedule' ? importEvent(args.eventBase, same?.name ?? '', '') : null;
  return { key: args.key, selected: true, place, event, flags: [], lines: null };
}

/** 新しいスポットの名前を変える。予定の題は、今の名前と同じ間だけ追い掛ける（利用者が直した題は変えない） */
export function setImportName(draft: ImportDraft, name: string): ImportDraft {
  if (draft.place.mode !== 'new') return draft;
  const event = draft.event && draft.event.title === draft.place.name ? { ...draft.event, title: name } : draft.event;
  return { ...draft, place: { ...draft.place, name }, event };
}

/** メモの欄の値：予定があれば予定の、無ければ新しいスポットの。今ある場所で予定が無い時は、書く所が無いので null */
export function importMemo(draft: ImportDraft): string | null {
  if (draft.event) return draft.event.memo;
  return draft.place.mode === 'new' ? draft.place.memo : null;
}

export function setImportMemo(draft: ImportDraft, memo: string): ImportDraft {
  if (draft.event) return { ...draft, event: { ...draft.event, memo } };
  return draft.place.mode === 'new' ? { ...draft, place: { ...draft.place, memo } } : draft;
}

/**
 * 「予定にも入れる」の切り替え。`eventBase` があれば入れ（スポットのメモを予定へ移す）、null なら外す（予定のメモをスポットへ移す）。
 * `existingName` は、今ある場所を使う時の題の初期値。今ある場所で外すと、予定のメモは捨てる（今ある場所のメモは変えない）
 */
export function setImportEvent(draft: ImportDraft, eventBase: EventDraft | null, existingName = ''): ImportDraft {
  const { place, event } = draft;
  if (eventBase !== null) {
    if (event !== null) return draft;
    const next = importEvent(eventBase, place.mode === 'new' ? place.name : existingName, place.mode === 'new' ? place.memo : '');
    return { ...draft, event: next, place: place.mode === 'new' ? { ...place, memo: '' } : place };
  }
  if (event === null) return draft;
  return { ...draft, event: null, place: place.mode === 'new' ? { ...place, memo: event.memo } : place };
}

/** 時刻を入れたら終日を外し、空に戻したら終日へ戻す（§4-1 の 4） */
export function setImportTime(draft: ImportDraft, time: string): ImportDraft {
  if (draft.event === null) return draft;
  return { ...draft, event: { ...draft.event, time, allDay: time.trim() === '' } };
}

/**
 * 同じリンクの場所がある時の「今ある場所を使う／新しく作る」の切り替え。予定の題は、今の場所の名前と同じ間だけ切り替え先の名前にする。
 * メモは予定にあれば残る。予定が無い時に今ある場所へ切り替えると、新しいスポットのメモは捨てる
 */
export function chooseImportPlace(
  draft: ImportDraft, choice: { kind: 'existing'; place: Place } | { kind: 'new' }, url: string, places: readonly Place[],
): ImportDraft {
  const cur = draft.place;
  // 今の選びをもう一度押しても、入力を消さない
  if (choice.kind === 'new' ? cur.mode === 'new' : cur.mode === 'existing' && cur.placeId === choice.place.id) return draft;
  const curName = cur.mode === 'new' ? cur.name : cur.mode === 'existing' ? places.find((p) => p.id === cur.placeId)?.name ?? '' : '';
  const place: ImportPlace = choice.kind === 'existing'
    ? { mode: 'existing', placeId: choice.place.id, addMapUrl: canOfferAddMapUrl(choice.place) ? url : null }
    : { mode: 'new', name: '', mapUrl: url, memo: '' };
  const nextName = choice.kind === 'existing' ? choice.place.name : '';
  const event = draft.event && draft.event.title === curName ? { ...draft.event, title: nextName } : draft.event;
  return { ...draft, place, event };
}

/** 保存して何かが変わる下書きがあるか（画面の「登録」を押せるかに使う） */
export function importHasWork(drafts: readonly ImportDraft[]): boolean {
  return drafts.some((d) => d.selected
    && (d.event !== null || d.place.mode === 'new' || (d.place.mode === 'existing' && d.place.addMapUrl !== null)));
}

// ─── 名前の候補 ───────────────────────────────────────────────────────────────────

/** URL（`scheme://` と、scheme を省いた地図のリンク・`www.`）の始まり。ここから後ろは候補にしない */
const URL_START = /[a-z][a-z0-9+.-]{0,20}:\/\/|www\.|maps\.app\.goo\.gl\/|goo\.gl\/|maps\.apple|(?:maps\.)?google\.[a-z.]+\/maps/i;
/** URL を外した後ろに残る、開きかっこ・区切りの記号（1 文字） */
const TRAILING_OPENER = /[\s([{<:\-|・：（［【「『〈《、,]/;
/** 記号と空白だけの行は名前にしない */
const ONLY_MARKS = /^[\s!-/:-@[-`{-~\u2010-\u2027\u3000-\u303f\uff01-\uff0f\uff1a-\uff20\uff3b-\uff40\uff5b-\uff65・]*$/;

/** 末尾の記号を外す（繰り返し＋`$` の正規表現は、長く続く入力で遅くなるので使わない） */
function trimOpeners(s: string): string {
  let end = s.length;
  while (end > 0 && TRAILING_OPENER.test(s[end - 1])) end -= 1;
  return s.slice(0, end);
}

/** `.length`（名前の上限の数え方）で `max` 以下に切る。絵文字の途中では切らない */
function clipName(s: string, max: number): string {
  let n = max;
  let out = clipChars(s, n);
  while (out.length > max) {
    n -= 1;
    out = clipChars(s, n);
  }
  return out.trim();
}

/** 貼った文の、URL 以外の最初の空でない行（60 字まで）。無ければ null */
export function nameCandidate(text: string): string | null {
  for (const raw of text.split(/\r\n|\r|\n|\u2028|\u2029/)) {
    const at = raw.search(URL_START);
    const line = (at === -1 ? raw : trimOpeners(raw.slice(0, at))).trim();
    if (!ONLY_MARKS.test(line)) return clipName(line, PLACE_NAME_MAX);
  }
  return null;
}

// ─── 検査 ────────────────────────────────────────────────────────────────────────

/**
 * 保存の前の検査。`errors` があれば保存できない・`warnings` は保存できる。
 * `otherDrafts` は画面に並ぶ順の下書きの全部。同じ予定の判定は、保存済みの予定と、**自分の `key` より前**の選ばれた下書きとだけ比べる
 * （自分が含まれない時は、渡された全部を前の物とする）。今ある場所が生きているかは、保存の時に `buildImportOp` が見る。
 */
export function importDraftProblems(args: {
  draft: ImportDraft; otherDrafts: readonly ImportDraft[]; tripId: number; events: readonly TripEvent[]; tripRange: TripRange | undefined; t: TypedTranslator;
}): { errors: string[]; warnings: string[] } {
  const { draft, otherDrafts, tripId, events, tripRange, t } = args;
  const errors: string[] = [];
  const warnings: string[] = [];
  const { place } = draft;
  if (place.mode === 'new') {
    const v = validatePlaceInput({ name: place.name, memo: place.memo, mapUrl: place.mapUrl, tripId }, t, parseMapLink);
    if (!v.ok) errors.push(...v.errors);
  } else if (place.mode === 'existing' && place.addMapUrl !== null && parseMapLink(place.addMapUrl.trim()) === null) {
    errors.push(t('proplus.place.error.mapUrlInvalid'));
  }
  if (draft.event) {
    const v = validateEventInput(eventFormInput(draft.event, tripId), t, tripRange);
    if (!v.ok) errors.push(...v.errors);
    else {
      warnings.push(...v.warnings);
      const self = otherDrafts.findIndex((d) => d.key === draft.key);
      const earlier: TripEvent[] = [];
      for (const d of self === -1 ? otherDrafts : otherDrafts.slice(0, self)) {
        if (!d.selected || d.event === null) continue;
        const o = validateEventInput(eventFormInput(d.event, tripId), t);
        if (o.ok) earlier.push({ ...o.value, id: d.key, createdAt: '', updatedAt: '', deletedAt: null });
      }
      if (eventDuplicate({ draft: draft.event, tripId, events: [...events, ...earlier], eventId: null }) !== null) {
        warnings.push(t('proplus.event.duplicate.title'));
      }
    }
  }
  return { errors: [...new Set(errors)], warnings };
}

// ─── 1 回の保存 ──────────────────────────────────────────────────────────────────

export type ImportCounts = {
  /** 新しく作ったスポットの数 */
  places: number;
  /** 足した予定の数 */
  events: number;
  /** 今ある場所へリンクを足した数 */
  linksAdded: number;
  /** 足そうとしたが、もうリンクがあって変えなかった数 */
  linksKept: number;
};

/** 同じ名前・同じリンクの新しいスポットは 1 つにする。リンクの形でない値は、そのまま鍵に残して検査で落とす */
function spotKey(place: { name: string; mapUrl: string | null }): string {
  const raw = place.mapUrl?.trim() || null;
  return JSON.stringify([place.name.trim(), raw === null ? null : parseMapLink(raw)?.url ?? raw]);
}

/**
 * 選んだ下書きを全部足す 1 つの操作。1 件でも失敗したら失敗だけを返す（状態は変わらない）。
 * 選んだ下書きが 0 件なら失敗。`tripRange` は予定の追加の画面と同じ物（`eventTripRange`）。
 * 成功の `warnings` は予定の期間の外の警告（同じ文は 1 つ）。
 * 旅行が消えた事はここでは分からないので、画面は `flow.run(…, { requireTripId: tripId })` で呼ぶ。
 */
export function buildImportOp(args: { tripId: number; drafts: readonly ImportDraft[]; tripRange: TripRange | undefined }) {
  const { tripId, tripRange } = args;
  const drafts = args.drafts.filter((d) => d.selected);
  return (s: ProPlusStateV2, c: OpContext): OpResultV2<ImportCounts> => {
    if (drafts.length === 0) return { ok: false, errors: [c.t('proplus.error.saveFailed')] };
    // 共有するスポットのメモは、最初に書かれている物
    const spotMemos = new Map<string, string>();
    for (const d of drafts) {
      if (d.place.mode === 'new' && d.place.memo.trim() !== '' && !spotMemos.has(spotKey(d.place))) spotMemos.set(spotKey(d.place), d.place.memo);
    }
    const spots = new Map<string, string>();
    const counts: ImportCounts = { places: 0, events: 0, linksAdded: 0, linksKept: 0 };
    let state = s;
    const warnings = new Set<string>();
    for (const d of drafts) {
      const { place } = d;
      let placeId: string | null = null;
      if (place.mode === 'existing') {
        // 保存の時の状態で見る（`addEvent` は場所の旅行を見ない）
        if (!state.places.some((p) => p.id === place.placeId && isLive(p) && p.tripId === tripId)) {
          return { ok: false, errors: [c.t('proplus.error.placeNotFound')] };
        }
        placeId = place.placeId;
        if (place.addMapUrl !== null) {
          const r = proPlusOps.setPlaceMapUrl(state, place.placeId, place.addMapUrl, c);
          if (!r.ok) return r;
          state = r.state;
          if (r.value.added) counts.linksAdded += 1;
          else counts.linksKept += 1;
        }
      } else if (place.mode === 'new') {
        const key = spotKey(place);
        placeId = spots.get(key) ?? null;
        if (placeId === null) {
          const r = proPlusOps.addPlace(state, { name: place.name, memo: spotMemos.get(key) ?? place.memo, mapUrl: place.mapUrl, tripId }, c);
          if (!r.ok) return r;
          state = r.state;
          placeId = r.value.id;
          spots.set(key, placeId);
          counts.places += 1;
        }
      }
      if (d.event) {
        const r = proPlusOps.addEvent(state, { ...eventFormInput(d.event, tripId), placeId }, c, tripRange);
        if (!r.ok) return r;
        state = r.state;
        counts.events += 1;
        for (const w of r.warnings ?? []) warnings.add(w);
      }
    }
    return { ok: true, state, value: counts, warnings: [...warnings] };
  };
}
