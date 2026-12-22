/**
 * PP-09 取り込みの「下書き → 確認 → 1 回の保存」（純粋関数。画面の部品・通信・ログを持たない）。設計書 pp09 §3-4・§4-1・§13。
 * 画面は、入力を `openLinkForm` で作った 1 つの形に持ち、`linkFormDraft` で下書きにして、`importDraftProblems` で検査して、`flow.run(buildImportOp(…), …)` で保存する。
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

// ─── 画面の入力（フォーム）と、そこから下書きを導く ──────────────────────────────────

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

export type LinkPlaceChoice = { kind: 'new' } | { kind: 'existing'; placeId: string };

/**
 * リンク 1 つを登録する画面の、入力の全部。画面は `{ ...form, name }` のように直すだけで、どの切り替えも入力を捨てない。
 * 保存や検査に渡す形は `linkFormDraft` がその都度作る（直すたびに値を移し替えない）。
 */
export type LinkForm = {
  link: MapLink;
  /** 「予定にも入れる」 */
  useEvent: boolean;
  placeChoice: LinkPlaceChoice;
  /** 新しいスポットの名前（今ある場所を選んでいる間も残す） */
  name: string;
  /** 欄は 1 つ。予定があれば予定の、無ければ新しいスポットのメモになる */
  memo: string;
  /**
   * 予定の題。null＝利用者がまだ直していない（場所の名前に付いて行く）。直したら文字列。
   * 空にした時も文字列の '' のまま（打ち直しの途中で名前が入り直さない。保存の前の検査で「題が必要」になる）
   */
  title: string | null;
} & Pick<EventDraft, 'date' | 'time' | 'endTime' | 'kind' | 'tz' | 'endDate' | 'endsTz'>;

/**
 * 初期値。同じリンクの場所があれば、それを選ぶ（先頭の 1 件）。予定は `schedule` から来た時だけ入れる。
 * `eventBase` は `openEventDraft` の返り値（日付・種類・タイムゾーンを使う。時刻は空＝選んでいない時刻を入れない）。
 */
export function openLinkForm(args: {
  link: MapLink; entry: ImportEntry; eventBase: EventDraft; tripId: number; places: readonly Place[];
}): LinkForm {
  const same = placesWithSameLink(args.places, args.tripId, args.link.url)[0];
  const { date, kind, tz } = args.eventBase;
  return {
    link: args.link,
    useEvent: args.entry === 'schedule',
    placeChoice: same ? { kind: 'existing', placeId: same.id } : { kind: 'new' },
    name: '', memo: '', title: null, date, time: '', endTime: '', endDate: '', endsTz: '', kind, tz,
  };
}

/** 予定が終日になるか（開始と終了の時刻が両方空の時だけ） */
export function linkFormAllDay(form: Pick<LinkForm, 'time' | 'endTime'>): boolean {
  return form.time.trim() === '' && form.endTime.trim() === '';
}

/** 終わりの欄の出し分けと長さの行に渡す形（下書きと同じ「終日かどうか」を足す） */
export function linkFormTimes(form: LinkForm): LinkForm & { allDay: boolean } {
  return { ...form, allDay: linkFormAllDay(form) };
}

/** 画面に出す題 */
export function linkFormTitle(form: LinkForm, places: readonly Place[]): string {
  if (form.title !== null) return form.title;
  const choice = form.placeChoice;
  return choice.kind === 'new' ? form.name : places.find((p) => p.id === choice.placeId)?.name ?? '';
}

/** メモの欄を出すか。今ある場所で予定なしの時は書く所が無いので隠す（入力は `form.memo` に残る） */
export function linkFormHasMemo(form: LinkForm): boolean {
  return form.useEvent || form.placeChoice.kind === 'new';
}

/** 保存と検査に渡す下書き。開始と終了の時刻が両方空なら終日（終了日は落とさない）。終了の時刻だけがある時は時刻ありのまま渡し、検査で理由を出す */
export function linkFormDraft(form: LinkForm, args: { key: string; places: readonly Place[] }): ImportDraft {
  const choice = form.placeChoice;
  let place: ImportPlace;
  if (choice.kind === 'new') {
    place = { mode: 'new', name: form.name, mapUrl: form.link.url, memo: form.useEvent ? '' : form.memo };
  } else {
    const cur = args.places.find((p) => p.id === choice.placeId);
    place = { mode: 'existing', placeId: choice.placeId, addMapUrl: cur && canOfferAddMapUrl(cur) ? form.link.url : null };
  }
  const time = form.time.trim();
  const allDay = linkFormAllDay(form);
  const event: EventDraft | null = form.useEvent
    ? {
      title: linkFormTitle(form, args.places), kind: form.kind, allDay, date: form.date, time, endTime: allDay ? '' : form.endTime,
      tz: form.tz, placeId: null, memo: form.memo, endDate: form.endDate, endsTz: form.endsTz,
    }
    : null;
  return { key: args.key, selected: true, place, event, flags: [], lines: null };
}

/** 利用者の入力が初期値から変わったか（元へ戻せば false。ただし題は、一度直すと同じ文字へ戻しても true）。「貼り付けて追加」の戻る時の確認には使わない（`importHasInput`） */
export function linkFormDirty(form: LinkForm, initial: LinkForm): boolean {
  const input = (f: LinkForm) => JSON.stringify([
    f.useEvent, f.placeChoice.kind, f.placeChoice.kind === 'existing' ? f.placeChoice.placeId : null,
    f.name, f.memo, f.title, f.date, f.time, f.endTime, f.kind, f.tz, f.endDate, f.endsTz,
  ]);
  return input(form) !== input(initial);
}

/** 保存して何かが変わる下書きがあるか（画面の「登録」を押せるかに使う） */
export function importHasWork(drafts: readonly ImportDraft[]): boolean {
  return drafts.some((d) => d.selected
    && (d.event !== null || d.place.mode === 'new' || (d.place.mode === 'existing' && d.place.addMapUrl !== null)));
}

// ─── 名前の候補 ───────────────────────────────────────────────────────────────────

/** 前の文字に空白なしで続いても、ここで切る（英字の店名が scheme の一部に見えないように先に探す） */
const HTTP_START = /https?:\/\//i;
/** そのほかの URL（`scheme://` と、scheme を省いた地図のリンク・`www.`）の始まり。ここから後ろは候補にしない */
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
    const http = raw.search(HTTP_START);
    const head = http === -1 ? raw : raw.slice(0, http);
    const other = head.search(URL_START);
    const at = other === -1 ? http : other;
    const line = (at === -1 ? raw : trimOpeners(raw.slice(0, at))).trim();
    if (!ONLY_MARKS.test(line)) return clipName(line, PLACE_NAME_MAX);
  }
  return null;
}

/** 同じスポットになる下書きのメモを改行でつなぐ（同じ文は 1 回） */
function spotMemo(drafts: readonly ImportDraft[], key: string): string {
  const memos = new Set<string>();
  for (const { place } of drafts) {
    if (place.mode === 'new' && spotKey(place) === key && place.memo.trim() !== '') memos.add(place.memo.trim());
  }
  return [...memos].join('\n');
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
    // 選ばれた下書きは、同じスポットになるほかの下書きとつないだメモで見る（保存の時の形）
    const memo = draft.selected
      ? spotMemo([draft, ...otherDrafts.filter((d) => d.selected && d.key !== draft.key)], spotKey(place))
      : place.memo;
    const v = validatePlaceInput({ name: place.name, memo, mapUrl: place.mapUrl, tripId }, t, parseMapLink);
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
};

/** 同じ名前・同じリンクの新しいスポットは 1 つにする。リンクの形でない値は、そのまま鍵に残して検査で落とす */
function spotKey(place: { name: string; mapUrl: string | null }): string {
  const raw = place.mapUrl?.trim() || null;
  return JSON.stringify([place.name.trim(), raw === null ? null : parseMapLink(raw)?.url ?? raw]);
}

/**
 * 選んだ下書きを全部足す 1 つの操作。1 件でも失敗したら失敗だけを返す（状態は変わらない）。
 * 選んだ下書きが 0 件なら失敗。`tripRange` は予定の追加の画面と同じ物（`eventTripRange`）。
 * 足そうとした場所に、保存の時の状態で別のリンクがあれば、全体を失敗にする（画面は今の場所の一覧から下書きを作り直すので、次の操作は通る）。
 * 成功の `warnings` は予定の期間の外の警告（同じ文は 1 つ）。
 * 旅行が消えた事はここでは分からないので、画面は `flow.run(…, { requireTripId: tripId })` で呼ぶ。
 */
export function buildImportOp(args: { tripId: number; drafts: readonly ImportDraft[]; tripRange: TripRange | undefined }) {
  const { tripId, tripRange } = args;
  const drafts = args.drafts.filter((d) => d.selected);
  return (s: ProPlusStateV2, c: OpContext): OpResultV2<ImportCounts> => {
    if (drafts.length === 0) return { ok: false, errors: [c.t('proplus.error.saveFailed')] };
    const spots = new Map<string, string>();
    const counts: ImportCounts = { places: 0, events: 0, linksAdded: 0 };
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
          // 同じリンクがもう付いているのは成功。別の値なら、黙って落とさずに全体をやめる
          else if (r.value.place.mapUrl !== parseMapLink(place.addMapUrl.trim())?.url) return { ok: false, errors: [c.t('proplus.mapLink.kept')] };
        }
      } else if (place.mode === 'new') {
        const key = spotKey(place);
        placeId = spots.get(key) ?? null;
        if (placeId === null) {
          const r = proPlusOps.addPlace(state, { name: place.name, memo: spotMemo(drafts, key), mapUrl: place.mapUrl, tripId }, c);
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
