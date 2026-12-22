/**
 * AI 旅行アシスタント（PP-09）の、AI へ送る文脈の組み立て（U5）。
 * 設計：`design/pp01-pp09-pp10-data-and-logic-design-2026-12.md` §5-1・§5-3〜§5-5。型・上限・用途の表・数え方は `assist-contract-core.ts`。
 *
 * 純粋。読むだけ（store・保存・DB・通信を読まない）。画面の文は作らない。
 * - 送る物は、下で 1 欄ずつ組み立てた物だけ（行を `...` で写さない）。旅行名・予算・レート・金額・メモ欄・住所・座標・リンク・
 *   リマインダー・添付・id は読まない
 * - `preview` は出来上がった本文からだけ作る（本文の文字の値はそのまま全部出す。足すのは欄の間の区切り ` / ` だけ。`use`・`lang`・番号・真偽は行に無い）
 * - 呼ぶ側の責任：`records` は旅行の id を持たないので、この旅行の記録だけを渡す
 */
import type { AppLanguage } from '@/i18n/i18n-core';
import {
  ASSIST_EVENT_KINDS, ASSIST_LIMITS, ASSIST_PACKING_CATEGORIES, ASSIST_USE_RULES, assistBodyBytes, assistCharCount,
  type AssistNeed, type AssistRef, type AssistRefs, type AssistRequestBody, type AssistSection, type AssistUse,
} from './assist-contract-core';
import { localDateIn } from './proplus-projection-core';
import { isLive, type ListItem, type ProPlusStateV2 } from './proplus-v2-core';
import { isValidTimeZone, parseLocal, type TripEvent } from './trip-events-core';

export type AssistContextInput = {
  use: AssistUse;
  lang: AppLanguage;
  question: string;
  state: ProPlusStateV2;
  tripId: number;
  now: Date;
  trip: { startDate: string | null; endDate: string | null; tz: string; currency: string; regions: readonly string[] };
  /** 利用者が選んだメモ 1 件（`body` は選んだ範囲） */
  note: { id: string; title: string; body: string } | null;
  records: readonly { id: number; memo: string; category: string | null }[];
};

export type AssistPreview = readonly { section: AssistSection; lines: readonly string[] }[];
/** 落とした区画だけ。`total` は送れる形の件数（空の題・読めない行は数えない）。`trip` は地域の件数 */
export type AssistDropped = readonly { section: AssistSection; used: number; total: number }[];

export type AssistContextResult =
  | { ok: true; value: { body: AssistRequestBody; refs: AssistRefs; preview: AssistPreview; dropped: AssistDropped } }
  | { ok: false; reason: 'nothing_to_send' | 'too_long' };

// ─── 文字の直し ───────────────────────────────────────────────────────────────

/** `u` 付きなので、対になっていないサロゲートだけに当たる */
const LONE_SURROGATE = /[\uD800-\uDFFF]/gu;
/** 中継が改行と数える文字（CR LF は 1 つ） */
const LINE_BREAKS = /\r\n|[\n\v\f\r\u0085\u2028\u2029]/g;
const CONTROLS_AND_SEPARATORS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g;
const CONTROLS_BUT_LF = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g;
/** 見える字が 1 つも無い（空白と、幅の無い字だけ） */
const INVISIBLE_ONLY = /^[\s\u200b-\u200f\u2060\ufeff]*$/;

const visible = (s: string): string => (INVISIBLE_ONLY.test(s) ? '' : s);

/** 1 行の値にする */
function oneLine(v: unknown): string {
  if (typeof v !== 'string') return '';
  return visible(v.replace(LONE_SURROGATE, '\uFFFD').replace(CONTROLS_AND_SEPARATORS, ' ').normalize('NFC').trim());
}

/** 改行を `\n` にそろえて残す（メモの本文） */
function manyLines(v: unknown): string {
  if (typeof v !== 'string') return '';
  return visible(v.replace(LONE_SURROGATE, '\uFFFD').replace(LINE_BREAKS, '\n').replace(CONTROLS_BUT_LF, ' ').normalize('NFC').trim());
}

/** 上限を超える題は、上限 - 1 字＋「…」（コードポイントで数える） */
function title(v: unknown, max: number): string {
  const s = oneLine(v);
  return assistCharCount(s) > max ? `${Array.from(s).slice(0, max - 1).join('')}\u2026` : s;
}

/** 最初の空でない 1 行（どの改行の文字でも切る） */
function firstLine(v: unknown, max: number): string {
  if (typeof v !== 'string') return '';
  for (const line of v.split(LINE_BREAKS)) {
    const s = title(line, max);
    if (s !== '') return s;
  }
  return '';
}

// ─── 旅行 ───────────────────────────────────────────────────────────────────

const date = (v: string | null): string => (v !== null && parseLocal(v, true) ? v : '');

function tripFields(t: AssistContextInput['trip']): Omit<AssistRequestBody['trip'], 'regions'> {
  let start = date(t.startDate);
  let end = date(t.endDate);
  // 中継は逆さの組を要求ごと断る
  if (start !== '' && end !== '' && end < start) start = end = '';
  return { start, end, tz: isValidTimeZone(t.tz) ? t.tz : '', currency: /^[A-Z]{3}$/.test(t.currency) ? t.currency : '' };
}

// ─── 行の候補 ─────────────────────────────────────────────────────────────────

type RowSection = 'events' | 'items' | 'places' | 'records';
type Row<S extends RowSection> = AssistRequestBody[S][number];
/** 配列の並びは送る順（先の物から入れる）、`order` は本文の中の並び */
type Candidate<S extends RowSection> = { row: Row<S>; ref: AssistRef; order: number };

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** 本文の並びの物を、送る順に並べた候補にする */
function ranked<S extends RowSection, T>(
  sorted: readonly T[], priority: (a: T, b: T) => number, make: (t: T) => { row: Row<S>; ref: AssistRef },
): Candidate<S>[] {
  return sorted
    .map((source, order) => ({ source, order }))
    .sort((a, b) => priority(a.source, b.source) || a.order - b.order)
    .map(({ source, order }) => ({ ...make(source), order }));
}

function eventCandidates(i: AssistContextInput, max: number, withoutPlaceOnly: boolean): Candidate<'events'>[] {
  const places = new Map(i.state.places.filter(isLive).map((p) => [p.id, p]));
  // ほかの旅行に属するスポットの名前は、この旅行の予定に結ばれていても送らない（旅行に属さないスポットは送る）
  const placeName = (id: string | null): string => {
    const p = id === null ? undefined : places.get(id);
    return p && (p.tripId === i.tripId || p.tripId === null) ? title(p.name, max) : '';
  };
  const zones = new Map<string, boolean>();
  const zone = (z: string): string => {
    let ok = zones.get(z);
    if (ok === undefined) zones.set(z, (ok = isValidTimeZone(z)));
    return ok ? z : '';
  };
  const today = Number.isFinite(i.now.getTime()) ? localDateIn(i.now.getTime(), zone(i.trip.tz) || 'UTC') : '';

  type Source = { e: TripEvent; title: string; end: string; upcoming: boolean };
  const sources: Source[] = [];
  for (const e of i.state.events) {
    if (!isLive(e) || e.tripId !== i.tripId) continue;
    // 保存（U7）は `placeId` が null の予定にだけ付けるので、消えたスポットに結ばれた予定も「場所あり」として送らない
    if (withoutPlaceOnly && e.placeId !== null) continue;
    const name = title(e.title, max);
    if (name === '' || !parseLocal(e.startsLocal, e.allDay)) continue;
    const end = e.endsLocal !== null && parseLocal(e.endsLocal, e.allDay) && e.endsLocal >= e.startsLocal ? e.endsLocal : '';
    sources.push({ e, title: name, end, upcoming: (end || e.startsLocal).slice(0, 10) >= today });
  }
  sources.sort((a, b) => compare(a.e.startsLocal, b.e.startsLocal) || compare(a.title, b.title) || compare(a.e.id, b.e.id));

  return ranked<'events', Source>(
    sources,
    // 今日以降の近い順 → 過ぎた物の新しい順
    (a, b) => Number(b.upcoming) - Number(a.upcoming)
      || (a.upcoming ? compare(a.e.startsLocal, b.e.startsLocal) : compare(b.e.startsLocal, a.e.startsLocal)),
    ({ e, title: name, end }) => ({
      row: {
        n: 0,
        title: name,
        kind: ASSIST_EVENT_KINDS.includes(e.kind) ? e.kind : 'other',
        start: e.startsLocal,
        end,
        all_day: e.allDay === true,
        tz: zone(e.tz),
        place: placeName(e.placeId),
      },
      ref: { kind: 'event', id: e.id, updatedAt: e.updatedAt },
    }),
  );
}

function itemCandidates(i: AssistContextInput, lists: readonly string[], max: number): Candidate<'items'>[] {
  type Source = { it: ListItem; title: string };
  const sources: Source[] = [];
  for (const it of i.state.listItems) {
    if (!isLive(it) || it.tripId !== i.tripId || !lists.includes(it.listKind)) continue;
    const name = title(it.title, max);
    if (name !== '') sources.push({ it, title: name });
  }
  sources.sort((a, b) => lists.indexOf(a.it.listKind) - lists.indexOf(b.it.listKind)
    || a.it.sortKey - b.it.sortKey || compare(a.it.id, b.it.id));

  return ranked<'items', Source>(
    sources,
    (a, b) => Number(a.it.checked === true) - Number(b.it.checked === true),
    ({ it, title: name }) => ({
      row: {
        n: 0,
        list: it.listKind,
        title: name,
        // 買い物の分類は自由な文字なので送らない。持ち物も一覧の値だけ
        category: it.listKind === 'packing' && (ASSIST_PACKING_CATEGORIES as readonly (string | null)[]).includes(it.category)
          ? (it.category as string) : '',
        checked: it.checked === true,
      },
      ref: { kind: 'listItem', id: it.id, updatedAt: it.updatedAt },
    }),
  );
}

function placeCandidates(i: AssistContextInput, max: number): Candidate<'places'>[] {
  const sources = i.state.places
    .filter((p) => isLive(p) && p.tripId === i.tripId)
    .map((p) => ({ p, name: title(p.name, max) }))
    .filter((x) => x.name !== '');
  return ranked<'places', (typeof sources)[number]>(sources, () => 0, ({ p, name }) => ({
    row: { n: 0, name }, ref: { kind: 'place', id: p.id, updatedAt: p.updatedAt },
  }));
}

/** 未分類の記録のメモの 1 行目だけ */
function recordCandidates(i: AssistContextInput, max: number): Candidate<'records'>[] {
  const sources = i.records
    .filter((r) => r.category === null || r.category === '')
    .map((r) => ({ r, memo: firstLine(r.memo, max) }))
    .filter((x) => x.memo !== '');
  return ranked<'records', (typeof sources)[number]>(sources, () => 0, ({ r, memo }) => ({
    row: { n: 0, memo }, ref: { kind: 'record', id: r.id, category: r.category },
  }));
}

// ─── 大きさ ──────────────────────────────────────────────────────────────────

const emptyBody = (use: AssistUse, lang: AppLanguage): AssistRequestBody => ({
  use, lang, question: '', trip: { start: '', end: '', tz: '', currency: '', regions: [] },
  events: [], items: [], places: [], note: { title: '', body: '' }, records: [],
});

/** JSON にした物の UTF-8 のバイト数（数え方は約束の `assistBodyBytes` を使う） */
const jsonBytes = (v: unknown): number => assistBodyBytes({ ...emptyBody('trip_question', 'en'), question: JSON.stringify(v) });

// ─── 組み立て ─────────────────────────────────────────────────────────────────

/** 落とす時の入れる順。内側の配列の区画は 1 件ずつ交互に入れる（§5-3） */
const FILL_ORDER: Record<AssistUse, readonly (readonly RowSection[])[]> = {
  packing_missing: [['items'], ['events']],
  packing_destination: [['items'], ['events']],
  schedule_improve: [['events']],
  note_tidy: [],
  place_link: [['events', 'places']],
  record_category: [['records']],
  trip_question: [['events'], ['items']],
};

const ROW_SECTIONS: readonly RowSection[] = ['events', 'items', 'places', 'records'];

function meets(body: AssistRequestBody, needs: readonly (readonly AssistNeed[])[]): boolean {
  const has: Record<AssistNeed, boolean> = {
    question: body.question !== '',
    trip_dates: body.trip.start !== '' || body.trip.end !== '',
    regions: body.trip.regions.length > 0,
    events: body.events.length > 0,
    places: body.places.length > 0,
    note_body: body.note.body !== '',
    records: body.records.length > 0,
  };
  return needs.every((group) => group.some((need) => has[need]));
}

function previewOf(body: AssistRequestBody): AssistPreview {
  const line = (...values: string[]): string => values.filter((v) => v !== '').join(' / ');
  const lines: Record<AssistSection, string[]> = {
    question: [body.question],
    trip: [line(body.trip.start, body.trip.end, body.trip.tz, body.trip.currency), ...body.trip.regions],
    events: body.events.map((e) => line(e.title, e.kind, e.start, e.end, e.tz, e.place)),
    items: body.items.map((x) => line(x.list, x.title, x.category)),
    places: body.places.map((p) => p.name),
    // 本文の中の空の行も、送る文字なので残す
    note: [...(body.note.title === '' ? [] : [body.note.title]), ...(body.note.body === '' ? [] : body.note.body.split('\n'))],
    records: body.records.map((r) => r.memo),
  };
  return (['question', 'trip', 'events', 'items', 'places', 'note', 'records'] as const)
    .map((section) => ({ section, lines: section === 'note' ? lines[section] : lines[section].filter((l) => l !== '') }))
    .filter((s) => s.lines.length > 0);
}

export function buildAssistContext(i: AssistContextInput): AssistContextResult {
  const limits = ASSIST_LIMITS[i.use];
  const rule = ASSIST_USE_RULES[i.use];
  const uses = (s: AssistSection): boolean => rule.sections.includes(s);
  const max = limits.title_max_chars;
  const body = emptyBody(i.use, i.lang);

  // 問いとメモは落とさない
  if (uses('question')) {
    body.question = oneLine(i.question);
    if (assistCharCount(body.question) > limits.question_max_chars) return { ok: false, reason: 'too_long' };
  }
  let noteId: string | null = null;
  const note = i.note;
  if (uses('note') && note !== null && i.state.notes.some((n) => n.id === note.id && n.tripId === i.tripId && isLive(n))) {
    const text = manyLines(note.body);
    if (assistCharCount(text) > limits.note_max_chars) return { ok: false, reason: 'too_long' };
    if (text !== '') {
      body.note = { title: title(note.title, max), body: text };
      noteId = note.id;
    }
  }
  let regions: string[] = [];
  if (uses('trip')) {
    body.trip = { ...tripFields(i.trip), regions: [] };
    regions = i.trip.regions.map((r) => title(r, max)).filter((r) => r !== '');
  }

  let bytes = assistBodyBytes(body);
  let json = jsonBytes(body);
  const fits = (more: number, moreJson: number): boolean =>
    bytes + more <= limits.max_bytes && json + moreJson <= limits.body_max_bytes;
  const take = (more: number, moreJson: number): void => {
    bytes += more;
    json += moreJson;
  };
  if (!fits(0, 0)) return { ok: false, reason: 'too_long' };

  const dropped: { section: AssistSection; used: number; total: number }[] = [];
  const empty = emptyBody(i.use, i.lang);
  const emptyBytes = assistBodyBytes(empty);

  for (const region of regions) {
    const more = assistBodyBytes({ ...empty, trip: { ...empty.trip, regions: [region] } }) - emptyBytes;
    const moreJson = jsonBytes(region) + 1;
    if (!fits(more, moreJson)) break;
    take(more, moreJson);
    body.trip.regions.push(region);
  }
  if (body.trip.regions.length < regions.length) {
    dropped.push({ section: 'trip', used: body.trip.regions.length, total: regions.length });
  }

  const candidates: { [S in RowSection]: Candidate<S>[] } = {
    events: uses('events') ? eventCandidates(i, max, rule.eventRows === 'without_place') : [],
    items: uses('items') ? itemCandidates(i, rule.itemLists, max) : [],
    places: uses('places') ? placeCandidates(i, max) : [],
    records: uses('records') ? recordCandidates(i, max) : [],
  };

  // 送る物がそもそも無いのか、大きさで入らなかったのかを分けるため、候補だけで先に見る
  const everything = {
    ...body,
    trip: { ...body.trip, regions },
    events: candidates.events.map((c) => c.row),
    items: candidates.items.map((c) => c.row),
    places: candidates.places.map((c) => c.row),
    records: candidates.records.map((c) => c.row),
  };
  if (!meets(everything, rule.needs)) return { ok: false, reason: 'nothing_to_send' };

  const chosen: { [S in RowSection]: Candidate<S>[] } = { events: [], items: [], places: [], records: [] };
  /** 1 件入れる。件数か大きさで入らなければ false（その区画はそこで終わり。残るのは送る順の先頭からになる） */
  const add = <S extends RowSection>(section: S): boolean => {
    const picked = chosen[section] as Candidate<S>[];
    const next = (candidates[section] as Candidate<S>[])[picked.length];
    if (next === undefined || picked.length >= limits[`${section}_max`]) return false;
    const more = assistBodyBytes({ ...empty, [section]: [next.row] }) - emptyBytes;
    // 番号は後で振るので、大きい方の桁で見積もる
    const moreJson = jsonBytes({ ...next.row, n: 999 }) + 1;
    if (!fits(more, moreJson)) return false;
    take(more, moreJson);
    picked.push(next);
    return true;
  };
  for (const group of FILL_ORDER[i.use]) {
    let open = [...group];
    while (open.length > 0) open = open.filter(add);
  }

  const byNumber = new Map<number, AssistRef>();
  let n = 0;
  const place = <S extends RowSection>(section: S): Row<S>[] =>
    [...(chosen[section] as Candidate<S>[])].sort((a, b) => a.order - b.order).map((c) => {
      n += 1;
      byNumber.set(n, c.ref);
      return { ...c.row, n };
    });
  body.events = place('events');
  body.items = place('items');
  body.places = place('places');
  body.records = place('records');

  for (const section of ROW_SECTIONS) {
    const used = chosen[section].length;
    const total = candidates[section].length;
    if (used < total) dropped.push({ section, used, total });
  }

  if (!meets(body, rule.needs)) return { ok: false, reason: 'too_long' };
  return { ok: true, value: { body, refs: { byNumber, noteId }, preview: previewOf(body), dropped } };
}
