/**
 * AI 旅行アシスタント（PP-09）の、AI へ送る文脈の組み立て（U5）。
 * 設計：`design/pp01-pp09-pp10-data-and-logic-design-2026-12.md` §5-1・§5-3〜§5-5。型・上限・用途の表・数え方は `assist-contract-core.ts`。
 *
 * 純粋。読むだけ（store・保存・DB・通信を読まない）。画面の文は作らない。
 * - 送る物は、下で 1 欄ずつ組み立てた物だけ（行を `...` で写さない）。旅行名・予算・レート・金額・メモ欄・住所・座標・リンク・
 *   リマインダー・添付・id は読まない
 * - `preview` は出来上がった本文からだけ作る（番号 `n` を除く全部の欄を、欄の名前と値で。先頭に用途と答えの言語。項目名と種類の訳は画面が出す）
 * - 自由な文字の欄は、URL を印にして送る（`assist-links-core.ts`）。字数は印にした後で数える
 */
import type { AppLanguage } from '@/i18n/i18n-core';
import {
  ASSIST_EVENT_KINDS, ASSIST_LIMITS, ASSIST_PACKING_CATEGORIES, ASSIST_USE_RULES, assistBodyBytes, assistCharCount,
  assistHasVisible, assistIsCurrency, assistIsTz, assistStripInvisible,
  type AssistNeed, type AssistRef, type AssistRefs, type AssistRequestBody, type AssistSection, type AssistUse,
} from './assist-contract-core';
import { assistUrlSpans, createLinkMasker } from './assist-links-core';
import { localDateIn } from './proplus-projection-core';
import { isLive, type ListItem, type ProPlusStateV2 } from './proplus-v2-core';
import { endInStartZone, hasUsableEnd, isValidTimeZone, parseLocal, type TripEvent } from './trip-events-core';

export type AssistContextInput = {
  use: AssistUse;
  lang: AppLanguage;
  question: string;
  state: ProPlusStateV2;
  tripId: number;
  now: Date;
  trip: { startDate: string | null; endDate: string | null; tz: string; currency: string; regions: readonly string[] };
  /**
   * 利用者が選んだメモ 1 件。題と本文は `state` から読む。`range` は本文の中の送る所
   * （`state` の本文の UTF-16 の位置。`end` は含まない。画面の文字の選択の値と同じ）
   */
  note: { id: string; range?: { start: number; end: number } } | null;
  records: readonly { id: number; tripId: number | null; memo: string; category: string | null }[];
};

/** `field` は本文の欄の名前。`request` は用途と答えの言語。`rows` の 1 件は、本文の 1 行（`trip` は 1 件目が日付など・続きが地域 1 件ずつ） */
export type AssistPreviewField = { field: string; value: string | boolean };
export type AssistPreview = readonly { section: 'request' | AssistSection; rows: readonly (readonly AssistPreviewField[])[] }[];
/** 落とした区画だけ。`total` は送れる形の件数（空の題・読めない行は数えない）。`trip` は地域の件数 */
export type AssistDropped = readonly { section: AssistSection; used: number; total: number }[];

export type AssistContextResult =
  | {
    ok: true;
    /** `noteRange` は実際に送ったメモの範囲（広げた後。範囲を指定しない時と、メモを送らない時は null） */
    value: { body: AssistRequestBody; refs: AssistRefs; preview: AssistPreview; dropped: AssistDropped; noteRange: NoteRange | null };
  }
  | { ok: false; reason: 'nothing_to_send' | 'too_long' | 'bad_range' };
export type NoteRange = { start: number; end: number };

// ─── 文字の直し ───────────────────────────────────────────────────────────────

/** `u` 付きなので、対になっていないサロゲートだけに当たる */
const LONE_SURROGATE = /[\uD800-\uDFFF]/gu;
/** 中継が改行と数える文字（CR LF は 1 つ） */
const LINE_BREAKS = /\r\n|[\n\v\f\r\u0085\u2028\u2029]/g;
const CONTROLS_AND_SEPARATORS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g;
const CONTROLS_BUT_LF = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g;

/** 見えない文字を除き、NFC にする。見える字が残らなければ '' */
function finish(s: string): string {
  const v = assistStripInvisible(s).normalize('NFC').trim();
  return assistHasVisible(v) ? v : '';
}

/** 1 行の値にする（上限で切るのは、URL を印にした後） */
function oneLine(v: unknown): string {
  if (typeof v !== 'string') return '';
  return finish(v.replace(LONE_SURROGATE, '\uFFFD').replace(CONTROLS_AND_SEPARATORS, ' '));
}

/** 改行を `\n` にそろえて残す（メモの本文） */
function manyLines(v: unknown): string {
  if (typeof v !== 'string') return '';
  return finish(v.replace(LONE_SURROGATE, '\uFFFD').replace(LINE_BREAKS, '\n').replace(CONTROLS_BUT_LF, ' '));
}

/** 最初の空でない 1 行（どの改行の文字でも切る） */
function firstLine(v: unknown): string {
  if (typeof v !== 'string') return '';
  for (const line of v.split(LINE_BREAKS)) {
    const s = oneLine(line);
    if (s !== '') return s;
  }
  return '';
}

const timeZone = (v: string): string => (assistIsTz(v) && isValidTimeZone(v) ? v : '');

// ─── メモの範囲 ───────────────────────────────────────────────────────────────

/** 範囲の外・逆・空・整数でない物は null。字（サロゲートの組）と URL の途中に掛かる端は、丸ごと含む側へ広げる */
function widen(text: string, range: NoteRange): NoteRange | null {
  let { start, end } = range;
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end > text.length || start >= end) return null;
  const insidePair = (at: number): boolean => /^[\uD800-\uDBFF][\uDC00-\uDFFF]$/.test(text.slice(at - 1, at + 1));
  if (insidePair(start)) start -= 1;
  if (insidePair(end)) end += 1;
  for (const [from, to] of assistUrlSpans(text)) {
    if (from < start && start < to) start = from;
    if (from < end && end < to) end = to;
  }
  return { start, end };
}

// ─── 旅行 ───────────────────────────────────────────────────────────────────

const date = (v: string | null): string => (v !== null && parseLocal(v, true) ? v : '');

function tripFields(t: AssistContextInput['trip'], now: Date): Omit<AssistRequestBody['trip'], 'regions'> {
  let start = date(t.startDate);
  let end = date(t.endDate);
  // 中継は逆さの組を要求ごと断る
  if (start !== '' && end !== '' && end < start) start = end = '';
  const tz = timeZone(t.tz);
  const today = Number.isFinite(now.getTime()) ? localDateIn(now.getTime(), tz || 'UTC') : '';
  return { start, end, today, tz, currency: assistIsCurrency(t.currency) ? t.currency : '' };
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

function eventCandidates(i: AssistContextInput, today: string, withoutPlaceOnly: boolean): Candidate<'events'>[] {
  const places = new Map(i.state.places.filter(isLive).map((p) => [p.id, p]));
  // ほかの旅行に属するスポットの名前は、この旅行の予定に結ばれていても送らない（旅行に属さないスポットは送る）
  const placeName = (id: string | null): string => {
    const p = id === null ? undefined : places.get(id);
    return p && (p.tripId === i.tripId || p.tripId === null) ? oneLine(p.name) : '';
  };
  const zones = new Map<string, boolean>();
  const zone = (z: string): string => {
    let ok = zones.get(z);
    if (ok === undefined) zones.set(z, (ok = timeZone(z) !== ''));
    return ok ? z : '';
  };

  type Source = { e: TripEvent; title: string; end: string; upcoming: boolean };
  const sources: Source[] = [];
  for (const e of i.state.events) {
    if (!isLive(e) || e.tripId !== i.tripId) continue;
    // 保存（U7）は `placeId` が null の予定にだけ付けるので、消えたスポットに結ばれた予定も「場所あり」として送らない
    if (withoutPlaceOnly && e.placeId !== null) continue;
    const name = oneLine(e.title);
    if (name === '' || !parseLocal(e.startsLocal, e.allDay)) continue;
    // 中継の予定は時刻帯が 1 つなので、終わりは始まりの時刻帯の壁時計に直して送る。
    // 直した値が始まりより前の字になる時（夏時間の終わり・年が 9999 を越える）は、送らない。
    // 中継は終わりの形だけを見て、前後は検査しない（「終わり ≥ 始まり」を守るのはアプリの側）
    const converted = hasUsableEnd(e) ? endInStartZone(e) ?? '' : '';
    const end = converted >= e.startsLocal ? converted : '';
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

function itemCandidates(i: AssistContextInput, lists: readonly string[]): Candidate<'items'>[] {
  type Source = { it: ListItem; title: string };
  const sources: Source[] = [];
  for (const it of i.state.listItems) {
    if (!isLive(it) || it.tripId !== i.tripId || !lists.includes(it.listKind)) continue;
    const name = oneLine(it.title);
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

function placeCandidates(i: AssistContextInput): Candidate<'places'>[] {
  const sources = i.state.places
    .filter((p) => isLive(p) && p.tripId === i.tripId)
    .map((p) => ({ p, name: oneLine(p.name) }))
    .filter((x) => x.name !== '');
  return ranked<'places', (typeof sources)[number]>(sources, () => 0, ({ p, name }) => ({
    row: { n: 0, name }, ref: { kind: 'place', id: p.id, updatedAt: p.updatedAt },
  }));
}

/** 記録のメモの 1 行目（無ければ ''） */
export const assistMemoLine = (memo: string | null): string => firstLine(memo);

/** 分類の候補を頼める記録：この旅行の・分類が無く・メモの 1 行目が在る物（並びは渡した順）。最初の画面の件数もこれ */
export function assistRecordTargets(records: AssistContextInput['records'], tripId: number) {
  return records
    .filter((r) => r.tripId === tripId && (r.category === null || r.category === ''))
    .map((r) => ({ r, memo: firstLine(r.memo) }))
    .filter((x) => x.memo !== '');
}

/** 未分類の記録のメモの 1 行目だけ */
function recordCandidates(i: AssistContextInput): Candidate<'records'>[] {
  const sources = assistRecordTargets(i.records, i.tripId);
  return ranked<'records', (typeof sources)[number]>(sources, () => 0, ({ r, memo }) => ({
    row: { n: 0, memo }, ref: { kind: 'record', id: r.id, category: r.category },
  }));
}

// ─── 大きさ ──────────────────────────────────────────────────────────────────

const emptyBody = (use: AssistUse, lang: AppLanguage): AssistRequestBody => ({
  use, lang, question: '', trip: { start: '', end: '', today: '', tz: '', currency: '', regions: [] },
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
/** 行の中の、自由な文字の欄 */
const FREE_FIELDS = ['title', 'place', 'name', 'memo'];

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
  /** 番号 `n` を除く欄を、本文の順のまま */
  const fields = (row: object): AssistPreviewField[] =>
    Object.entries(row).filter(([field]) => field !== 'n').map(([field, value]) => ({ field, value: value as string | boolean }));
  const { regions, ...trip } = body.trip;
  const hasTrip = regions.length > 0 || Object.values(trip).some((v) => v !== '');
  const sections: AssistPreview = [
    { section: 'request', rows: [fields({ use: body.use, lang: body.lang })] },
    { section: 'question', rows: body.question === '' ? [] : [fields({ question: body.question })] },
    { section: 'trip', rows: hasTrip ? [fields(trip), ...regions.map((r) => fields({ regions: r }))] : [] },
    { section: 'events', rows: body.events.map(fields) },
    { section: 'items', rows: body.items.map(fields) },
    { section: 'places', rows: body.places.map(fields) },
    { section: 'note', rows: body.note.title === '' && body.note.body === '' ? [] : [fields(body.note)] },
    { section: 'records', rows: body.records.map(fields) },
  ];
  return sections.filter((s) => s.rows.length > 0);
}

export function buildAssistContext(i: AssistContextInput): AssistContextResult {
  const limits = ASSIST_LIMITS[i.use];
  const rule = ASSIST_USE_RULES[i.use];
  const uses = (s: AssistSection): boolean => rule.sections.includes(s);
  const max = limits.title_max_chars;
  const body = emptyBody(i.use, i.lang);

  // 送る候補の値（制御文字などを直した後・URL を印にする前）
  const question = uses('question') ? oneLine(i.question) : '';
  const picked = uses('note') && i.note !== null ? i.note.id : null;
  const note = i.state.notes.find((n) => n.id === picked && n.tripId === i.tripId && isLive(n));
  const range = note ? i.note?.range : undefined;
  const noteRange = range === undefined ? null : widen(note?.body ?? '', range);
  if (range !== undefined && noteRange === null) return { ok: false, reason: 'bad_range' };
  const noteBody = note ? manyLines(noteRange ? note.body.slice(noteRange.start, noteRange.end) : note.body) : '';
  // 選んだ所に見える字が無い
  if (noteRange !== null && noteBody === '') return { ok: false, reason: 'bad_range' };
  const noteTitle = noteBody === '' ? '' : oneLine(note?.title);
  if (uses('trip')) body.trip = { ...tripFields(i.trip, i.now), regions: [] };
  const regions = uses('trip') ? i.trip.regions.map(oneLine).filter((r) => r !== '') : [];
  const candidates: { [S in RowSection]: Candidate<S>[] } = {
    events: uses('events') ? eventCandidates(i, body.trip.today, rule.eventRows === 'without_place') : [],
    items: uses('items') ? itemCandidates(i, rule.itemLists) : [],
    places: uses('places') ? placeCandidates(i) : [],
    records: uses('records') ? recordCandidates(i) : [],
  };
  const masker = createLinkMasker([
    question, noteTitle, noteBody, ...regions,
    ...candidates.events.flatMap((c) => [c.row.title, c.row.place]), ...candidates.items.map((c) => c.row.title),
    ...candidates.places.map((c) => c.row.name), ...candidates.records.map((c) => c.row.memo),
  ]);

  // 問いとメモは落とさない。字数は URL を印にした後で数える
  const one = (value: string, limit?: number): string => masker.commit(masker.mask([value], limit))[0];
  body.question = one(question);
  if (assistCharCount(body.question) > limits.question_max_chars) return { ok: false, reason: 'too_long' };
  let noteId: string | null = null;
  if (note && noteBody !== '') {
    const text = one(noteBody);
    if (assistCharCount(text) > limits.note_max_chars) return { ok: false, reason: 'too_long' };
    body.note = { title: one(noteTitle, max), body: text };
    noteId = note.id;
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

  for (const region of regions.slice(0, limits.regions_max)) {
    const masked = masker.mask([region], max);
    const [text] = masked.texts;
    const more = assistBodyBytes({ ...empty, trip: { ...empty.trip, regions: [text] } }) - emptyBytes;
    const moreJson = jsonBytes(text) + 1;
    if (!fits(more, moreJson)) break;
    take(more, moreJson);
    masker.commit(masked);
    body.trip.regions.push(text);
  }
  if (body.trip.regions.length < regions.length) {
    dropped.push({ section: 'trip', used: body.trip.regions.length, total: regions.length });
  }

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
    // 自由な文字の欄は、URL を印にして上限で切ってから大きさを見る
    const row: Record<string, unknown> = { ...next.row };
    const keys = FREE_FIELDS.filter((key) => typeof row[key] === 'string');
    const masked = masker.mask(keys.map((key) => row[key] as string), max);
    keys.forEach((key, at) => { row[key] = masked.texts[at]; });
    const more = assistBodyBytes({ ...empty, [section]: [row] }) - emptyBytes;
    // 番号は後で振るので、大きい方の桁で見積もる
    const moreJson = jsonBytes({ ...row, n: 999 }) + 1;
    if (!fits(more, moreJson)) return false;
    take(more, moreJson);
    masker.commit(masked);
    picked.push({ ...next, row: row as Row<S> });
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
  return { ok: true, value: { body, refs: { byNumber, noteId, links: masker.links() }, preview: previewOf(body), dropped, noteRange } };
}
