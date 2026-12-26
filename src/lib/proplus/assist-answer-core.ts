/**
 * AI 旅行アシスタント（PP-09）の U6：AI の答えの検査と、確認の画面へ渡す案への変換。
 * 設計：`design/pp01-pp09-pp10-data-and-logic-design-2026-12.md` §5-1〜§5-5。
 *
 * 純粋。保存の部品・store・DB・通信を import しない（何も保存しない・直さない）。
 *
 * ■ AI の答えは信用しない入力
 * - 形（欄の欠け・型違い）が違えば全体を失敗。中身の問題はその提案だけを捨てて数える。例外は外へ出さない
 * - AI の文は**文字としてだけ**扱う（解釈しない・リンクにしない）。文にできるのは、用途の表が許す 5 種類の案だけで、削除の種類は無い
 * - 案は全部 `selected: false`（約束の `AssistDraft`）。利用者が選んで確認するまで何も起きない
 */
import { isCategoryId } from '@/config/categories';
import type { TypedTranslator } from '@/i18n';

import { PROPLUS_LIMITS } from '@/config/proplus-limits';
import {
  ASSIST_LIMITS, ASSIST_LINK_MARK_PATTERN, ASSIST_USE_RULES, assistCharCount, assistHasUrl, assistHasVisible, assistStripInvisible,
  type AssistChange, type AssistDraft, type AssistLimits, type AssistLinks, type AssistProposal, type AssistRef, type AssistRefs,
  type AssistUse, type AssistUseRule, type EventTimes, type PlaceMatch,
} from './assist-contract-core';
import { assistMaskLinks, assistRestoreLinks } from './assist-links-core';
import { checkListDraft, EMPTY_LIST_DRAFT } from './lists-screen-core';
import { checkDraft } from './notes-screen-core';
import { isReminderActive, reminderFireAt } from './proplus-reminders-core';
import { isLive, type ProPlusIssue, type ProPlusStateV2, type TripNote } from './proplus-v2-core';
import {
  endZone, eventRange, findDuplicate, hasUsableEnd, isNotableOverlap, localToDate, parseLocal, validateEventInput, wallTextAt,
  type EventInput, type TripEvent,
} from './trip-events-core';

export type AssistReadResult =
  | { ok: true; answer: string; links: AssistRef[]; drafts: AssistDraft[]; discarded: number }
  | { ok: false };

export type AssistReadInput = {
  use: AssistUse;
  /** 送った時の番号の表 */
  refs: AssistRefs;
  /** 今の状態 */
  state: ProPlusStateV2;
  tripId: number;
  /** 書けるか。false（閲覧のみ）なら案を作らない */
  editable: boolean;
  t: TypedTranslator;
};

/**
 * 問題の印。`past`・`reminder_*`・`place_missing` の印の文は、画面がこの印から出す（`place_missing` は `errors` にも文が入る）。
 * - 保存できない（`errors` にも文が入る）：`read_only`・`gone`・`changed`・`same_target`・`place_missing`（予定が消えた場所を指したまま）
 * - 知らせるだけ：`duplicate_item`（`warnings` にも文が入る）・`past`（始まりが過去になる）・`reminder_moves`（相対の通知もいっしょに動く）・
 *   `reminder_past`（動いた通知の時刻が過去）・`reminder_again`（鳴り終わった相対の通知がもう一度鳴る）・
 *   `reminder_fixed`（始まりを変えても、まだ鳴っていない日時指定の通知は動かない）・`period`（旅行の期間の外。`warnings` にも文が入る）
 */
export type AssistProblemCode =
  | 'read_only' | 'gone' | 'changed' | 'same_target' | 'place_missing'
  | 'duplicate_item' | 'past' | 'reminder_moves' | 'reminder_past' | 'reminder_again' | 'reminder_fixed' | 'period';

export type AssistDraftCheck = { errors: string[]; warnings: string[]; codes: AssistProblemCode[] };

/** これより長い配列は、答えの形でないとみなす（用途の上限は 20 件。巨大な配列で固まらないため） */
const ARRAY_HARD_MAX = 1000;
/** 文は、上限の何倍かで先に切ってから整える（巨大な文字列で固まらないため） */
const RAW_FACTOR = 10;
/** これより前の年は受けない（`Date.UTC` は 0〜99 年を 1900 年代と読む） */
const YEAR_MIN = 1970;

const PROPOSAL_STRING_FIELDS = ['title', 'date', 'start', 'end', 'category', 'text', 'reason'] as const;

/** URL の始まりと、続く ASCII の URL の文字（日本語などの続きの文と、`[link1]` の印は残す） */
const URL_LIKE = /(?:(?:[a-z][a-z0-9+.-]{0,20})?:\/\/|www\.|http)[A-Za-z0-9\-._~:/?#@!$&'()*+,;=%]*/gi;
/** 制御文字（改行は別に扱う）・行の区切り（見えない文字は約束の `assistStripInvisible` が先に除く） */
const CONTROLS = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u2028\u2029]/g;
/** 対のサロゲート、または対になっていない 1 つ（Hermes での互換を優先し、Unicode のプロパティの正規表現は使わない） */
const SURROGATES = /[\ud800-\udbff][\udc00-\udfff]|[\ud800-\udfff]/g;
/** 上限で切った時に残る、途中までの印 */
const CUT_MARK = /\[(?:l(?:i(?:n(?:k[0-9]{0,3})?)?)?)?$/;
/** つなぎの文字（URL の字の間に挟んで判定をすり抜ける物） */
const JOINERS = /\u034f|[\u180b-\u180d\u180f\u200d\ufe00-\ufe0f]|\udb40[\udd00-\uddef]/g;

// ─── 文字の整え ──────────────────────────────────────────────────────────────────

function cleanBlock(s: string): string {
  return assistStripInvisible(s).replace(/\r\n?/g, '\n').replace(CONTROLS, ' ')
    .replace(SURROGATES, (m) => (m.length === 2 ? m : '\ufffd')).normalize('NFC').trim();
}

function cleanLine(s: string): string {
  return cleanBlock(s).replace(/\n/g, ' ');
}

/** AI の文の URL を除く。全角や、間につなぎの文字を挟んだ物は、半角に直してから除く */
function dropUrls(s: string): string {
  let out = s.replace(URL_LIKE, ' ');
  if (assistHasUrl(out)) out = out.replace(JOINERS, '').normalize('NFKC').replace(URL_LIKE, ' ');
  return assistHasUrl(out) ? '' : out;
}

/** 答え・理由：URL を除き、上限で切ってから、印を利用者の URL へ戻す */
function prose(s: string, max: number, clean: (v: string) => string, links: AssistLinks): string {
  const text = clean(dropUrls(clean(s.slice(0, max * RAW_FACTOR))));
  const chars = Array.from(text);
  const cut = chars.length > max ? chars.slice(0, max).join('').replace(CUT_MARK, '') : text;
  const out = assistRestoreLinks([cut.trim()], links).texts[0].trim();
  return assistHasVisible(out) ? out : '';
}

/** 題・整えたメモ：途中で切らない。URL がある・長すぎる物は null。見える文字が無ければ ''（印は戻していない） */
function exact(s: string, max: number, clean: (v: string) => string): string | null {
  if (s.length > max * RAW_FACTOR || assistHasUrl(s)) return null;
  const out = clean(s);
  if (assistCharCount(out) > max) return null;
  return assistHasVisible(out) ? out : '';
}

/** `urls` の印だけを外す（元から書いてある印は残す）。返す `urls` は外した物 */
function dropMarks(s: string, links: AssistLinks): { text: string; dropped: [number, string][] } {
  const dropped: [number, string][] = [];
  const text = s.replace(new RegExp(ASSIST_LINK_MARK_PATTERN, 'g'), (mark, n) => {
    const url = links.urls.get(Number(n));
    if (url === undefined) return mark;
    dropped.push([Number(n), url]);
    return '';
  });
  return { text: text.replace(/ {2,}/g, ' ').trim(), dropped };
}

/** 文の中にある、戻す表の番号 */
function marksOf(s: string, links: AssistLinks): number[] {
  return dropMarks(s, links).dropped.map(([n]) => n);
}

const titleFits = (s: string): boolean => assistCharCount(s) <= PROPLUS_LIMITS.listItemTitleMax;

/** 持ち物の題の印を戻す。戻すと長すぎる時は印を外す */
function restoredItemTitle(marked: string, c: BuildContext): string {
  const full = cleanLine(assistRestoreLinks([marked], c.refs.links).texts[0]);
  return titleFits(full) ? full : cleanLine(assistRestoreLinks([dropMarks(marked, c.refs.links).text], c.refs.links).texts[0]);
}

/**
 * 整えたメモの印を戻す。題が 80 字を超える時は、題の印を外して、その URL を本文の終わりに足す。
 * 本文の上限を超える分と、AI が印を落とした分は `missing`（画面が知らせる）。欠けたかは印の番号で見る（URL の文字の含み方では見ない）。
 */
function restoredNote(title: string, body: string, source: TripNote, c: BuildContext): { title: string; body: string; missing: string[] } {
  const links = c.refs.links;
  const restored = assistRestoreLinks([title, body], links);
  let outTitle = cleanLine(restored.texts[0]);
  let outBody = cleanBlock(restored.texts[1]);
  const inBody = new Set(marksOf(body, links));
  const present = new Set(marksOf(title, links));
  const fits = (b: string) => !checkDraft({ title: 't', body: b, pinned: false, eventId: null }).bodyOver;
  // 戻すと本文が上限を超える時は、本文の印を外して、URL は知らせる
  if (!fits(outBody)) {
    const bare = dropMarks(body, links);
    outBody = cleanBlock(assistRestoreLinks([bare.text], links).texts[0]);
    inBody.clear();
  }
  if (!titleFits(outTitle)) {
    const bare = dropMarks(title, links);
    outTitle = cleanLine(assistRestoreLinks([bare.text], links).texts[0]);
    for (const [n, url] of bare.dropped) {
      // 本文に残る印が同じ URL なら、足さなくても本文にある
      if ([...inBody].some((k) => links.urls.get(k) === url)) continue;
      const next = outBody === '' ? url : `${outBody}\n${url}`;
      if (fits(next)) {
        outBody = next;
        inBody.add(n);
      } else present.delete(n);
    }
  }
  inBody.forEach((n) => present.add(n));
  const lost = [...links.urls].filter(([n]) => !present.has(n)).map(([, url]) => url);
  if (!assistHasVisible(outTitle)) {
    outTitle = source.title;
    // 元の題の URL は題にある。同じ URL を 1 つずつ外す
    for (const url of assistMaskLinks([source.title]).links.urls.values()) {
      const at = lost.indexOf(url);
      if (at >= 0) lost.splice(at, 1);
    }
  }
  return { title: outTitle, body: outBody, missing: [...new Set(lost)] };
}

/** 持ち物を比べる形（`trip-events-core` の題の比べ方と同じ） */
function sameItemKey(title: string): string {
  return assistStripInvisible(title).normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
}

// ─── 形の検査 ────────────────────────────────────────────────────────────────────

type Shape = { answer: string; refs: number[]; proposals: AssistProposal[]; discarded: number };

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function boundedArray(v: unknown): unknown[] | null {
  return Array.isArray(v) && v.length <= ARRAY_HARD_MAX ? Array.from(v) : null;
}

/** 欄は 1 回だけ読んで写す */
function readShape(body: unknown): Shape | null {
  if (!isRecord(body)) return null;
  const { answer, quota, discarded } = body;
  const refs = boundedArray(body.refs);
  const rows = boundedArray(body.proposals);
  if (typeof answer !== 'string' || refs === null || rows === null || !isRecord(quota)) return null;
  if (typeof discarded !== 'number' || !Number.isInteger(discarded) || discarded < 0) return null;
  const remaining = quota.text_remaining;
  if (remaining !== null && typeof remaining !== 'number') return null;
  if (!refs.every((n) => typeof n === 'number')) return null;
  const proposals: AssistProposal[] = [];
  for (const row of rows) {
    if (!isRecord(row)) return null;
    const copy: Record<string, unknown> = { kind: row.kind, ref: row.ref, ref2: row.ref2 };
    for (const k of PROPOSAL_STRING_FIELDS) copy[k] = row[k];
    if (typeof copy.kind !== 'string' || typeof copy.ref !== 'number' || typeof copy.ref2 !== 'number') return null;
    if (!PROPOSAL_STRING_FIELDS.every((k) => typeof copy[k] === 'string')) return null;
    proposals.push(copy as AssistProposal);
  }
  return { answer, refs: refs as number[], proposals, discarded };
}

// ─── 相手の確認 ──────────────────────────────────────────────────────────────────

function liveEvent(state: ProPlusStateV2, id: string, tripId: number): TripEvent | null {
  return state.events.find((e) => e.id === id && isLive(e) && e.tripId === tripId) ?? null;
}

/** 予定の編集の画面の場所の選択肢と同じく、その旅行の生きている場所だけ */
function livePlace(state: ProPlusStateV2, id: string, tripId: number): boolean {
  return state.places.some((p) => p.id === id && isLive(p) && p.tripId === tripId);
}

/** 消えた場所を指したままの予定も「付いている」（U5 が送る条件・U7 が保存する条件と同じく、場所が無いのは null だけ） */
function hasPlace(e: TripEvent): boolean {
  return e.placeId !== null;
}

function packingTitles(state: ProPlusStateV2, tripId: number): string[] {
  return state.listItems.filter((i) => isLive(i) && i.listKind === 'packing' && i.tripId === tripId).map((i) => sameItemKey(i.title));
}

function liveLink(ref: AssistRef, state: ProPlusStateV2, tripId: number): boolean {
  if (ref.kind === 'record') return true; // 記録は state に無い（送った時の表だけで見る）
  if (ref.kind === 'event') return liveEvent(state, ref.id, tripId) !== null;
  if (ref.kind === 'place') return livePlace(state, ref.id, tripId);
  return state.listItems.some((i) => i.id === ref.id && isLive(i) && i.tripId === tripId);
}

// ─── 予定の時刻 ──────────────────────────────────────────────────────────────────

/** 壁時計を UTC の計算器で数にする（時刻帯の変換はしない） */
function wallMinutes(local: string, allDay: boolean): number | null {
  const p = parseLocal(local, allDay);
  return p && p.y >= YEAR_MIN ? Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi) / 60_000 : null;
}

function wallText(minutes: number, allDay: boolean): string {
  return new Date(minutes * 60_000).toISOString().slice(0, allDay ? 10 : 16);
}

const DAY_MIN = 1440;
const NEXT_DAY_MAX_MIN = 720;
/** 日付の通し番号 */
function dayNumber(local: string): number {
  return Date.UTC(Number(local.slice(0, 4)), Number(local.slice(5, 7)) - 1, Number(local.slice(8, 10))) / 86_400_000;
}

/** その時刻帯に、その壁時計の時刻があるか（夏時間の始まりで飛んだ時刻は無い） */
function existsInZone(local: string, tz: string): boolean {
  const at = localToDate(local, tz);
  if (!at) return false;
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  }).formatToParts(at);
  const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}` === local;
}

/**
 * 欄の形（`YYYY-MM-DD`・`HH:mm`）は、組み立てた文字列を `parseLocal` に通して確かめる。
 * `move_event` の欄（空＝今のまま）から、変えた後の時刻を作る。作れなければ null。
 * 終わりが空＝今の長さ（壁時計の差）を保つ。終わりが無い予定は無いまま。終日は日付だけを使い、日数を保つ。
 * 終わりの時刻帯が違う予定（H-X56）：終わりの指定がある案は作らない（どちらの時刻帯の時刻か決められない）。指定が無ければ絶対時刻の長さを保ち、
 * 終わりの時刻帯の壁時計に戻す。今の終わりが使えない予定は作らない。
 * 終わりが指定された時：今の長さが 24 時間未満（終わりが無い物も）なら「始まりの次に来るその時刻」。24 時間以上なら今の日付の差を保つ。 翌日へ送るのは、元が日をまたぐか、送った後が 12 時間未満の時だけ（ほかは捨てる）。
 */
function movedTimes(e: TripEvent, p: Pick<AssistProposal, 'date' | 'start' | 'end'>): EventTimes | null {
  const oldStart = wallMinutes(e.startsLocal, e.allDay);
  const oldEnd = e.endsLocal === null ? null : wallMinutes(e.endsLocal, e.allDay);
  if (oldStart === null || (e.endsLocal !== null && oldEnd === null)) return null;
  const date = p.date || e.startsLocal.slice(0, 10);
  let startsLocal = date;
  let explicitEnd = false;
  if (!e.allDay) {
    startsLocal = `${date}T${p.start || e.startsLocal.slice(11, 16)}`;
    explicitEnd = p.end !== '';
  }
  const start = wallMinutes(startsLocal, e.allDay);
  if (start === null) return null;
  let endsLocal: string | null = null;
  const zone = endZone(e);
  if (zone !== e.tz) {
    if (explicitEnd) return null;
    if (startsLocal === e.startsLocal) return { startsLocal, endsLocal: e.endsLocal };
    const range = hasUsableEnd(e) ? eventRange(e) : null;
    const from = localToDate(startsLocal, e.tz);
    if (!range || !from) return null;
    endsLocal = wallTextAt(from.getTime() + (range.end.getTime() - range.start.getTime()), zone);
  } else if (explicitEnd) {
    const long = oldEnd !== null && oldEnd - oldStart >= DAY_MIN;
    const days = long ? dayNumber(e.endsLocal as string) - dayNumber(e.startsLocal) : 0;
    endsLocal = `${wallText((dayNumber(startsLocal) + days) * DAY_MIN, true)}T${p.end}`;
    // 短い予定で、その日のその時刻が始まりより前なら翌日（同じ時刻は受けない）
    // 翌日へ送るのは、元が日をまたぐ予定か、送った後が 12 時間未満の時だけ
    if (!long && endsLocal < startsLocal) {
      endsLocal = `${wallText((dayNumber(startsLocal) + 1) * DAY_MIN, true)}T${p.end}`;
      const overnight = e.endsLocal !== null && dayNumber(e.endsLocal) > dayNumber(e.startsLocal);
      if (!overnight && (wallMinutes(endsLocal, false) as number) - start >= NEXT_DAY_MAX_MIN) return null;
    }
  } else if (oldEnd !== null) endsLocal = wallText(start + (oldEnd - oldStart), e.allDay);
  if (endsLocal !== null) {
    if (wallMinutes(endsLocal, e.allDay) === null) return null;
    if (explicitEnd && endsLocal <= startsLocal) return null;
  }
  return { startsLocal, endsLocal };
}

/**
 * 新しく置く時刻がその時刻帯にあり（今のままの値は問わない）、絶対時刻で終わりが始まりより前にならない。
 * 後の方は、元の始まりが存在しない時刻（先の時刻へ進む）で終わりだけを変える時に起きる。
 */
function timesProblem(e: TripEvent, after: EventTimes): 'gap' | 'order' | null {
  if (e.allDay) return null;
  if (after.startsLocal !== e.startsLocal && !existsInZone(after.startsLocal, e.tz)) return 'gap';
  if (after.endsLocal === null) return null;
  if (after.endsLocal !== e.endsLocal && !existsInZone(after.endsLocal, endZone(e))) return 'gap';
  const range = eventRange({ ...e, ...after });
  // `eventRange` は逆転を長さ 0 に直すので、終わりの瞬間は自分で求める
  const end = localToDate(after.endsLocal, endZone(e));
  return range === null || end === null || end.getTime() < range.start.getTime() ? 'order' : null;
}

function movedInput(e: TripEvent, after: EventTimes): EventInput {
  return {
    tripId: e.tripId, kind: e.kind, title: e.title, startsLocal: after.startsLocal, endsLocal: after.endsLocal, tz: e.tz,
    endsTz: e.endsTz ?? null, allDay: e.allDay, placeId: e.placeId, memo: e.memo,
  };
}

// ─── 提案 → 案 ───────────────────────────────────────────────────────────────────

type BuildContext = AssistReadInput & { rule: AssistUseRule; limits: Readonly<AssistLimits>; seen: Set<string> };
type Built = { change: AssistChange; missing?: string[] };

function refOf(c: BuildContext, n: number, kind: 'event' | 'place' | 'record' | null): AssistRef | null | 'bad' {
  if (kind === null) return n === 0 ? null : 'bad';
  const ref = c.refs.byNumber.get(n);
  return ref && ref.kind === kind ? ref : 'bad';
}

/** 送った時から変わっていない、この旅行の予定 */
function targetEvent(c: BuildContext, ref: AssistRef | null): TripEvent | null {
  if (!ref || ref.kind !== 'event') return null;
  const e = liveEvent(c.state, ref.id, c.tripId);
  return e && e.updatedAt === ref.updatedAt ? e : null;
}

function categoryAllowed(rule: AssistUseRule, category: string): boolean {
  return category === '' ? rule.categoryMayBeEmpty : rule.proposalCategories.includes(category);
}

/** 同じ中身の案の 2 つ目は null */
function once(c: BuildContext, signature: string, change: AssistChange, missing?: string[]): Built | null {
  if (c.seen.has(signature)) return null;
  c.seen.add(signature);
  return missing?.length ? { change, missing } : { change };
}

function changeOf(c: BuildContext, p: AssistProposal): Built | null {
  if (!c.rule.proposals.includes(p.kind)) return null;
  const ref = refOf(c, p.ref, c.rule.ref);
  const ref2 = refOf(c, p.ref2, c.rule.ref2);
  if (ref === 'bad' || ref2 === 'bad' || !categoryAllowed(c.rule, p.category)) return null;
  // URL のある提案は捨てる（長すぎる値は、判定の前に捨てる）
  const rawMax = Math.max(c.limits.proposal_title_max_chars, c.limits.text_max_chars, c.limits.title_max_chars) * RAW_FACTOR;
  if (p.title.length > rawMax || p.text.length > rawMax || assistHasUrl(p.title) || assistHasUrl(p.text)) return null;

  switch (p.kind) {
    case 'add_item': {
      const marked = exact(p.title, c.limits.proposal_title_max_chars, cleanLine);
      if (!marked) return null;
      const title = restoredItemTitle(marked, c);
      if (!assistHasVisible(title)) return null;
      if (!checkListDraft('packing', { ...EMPTY_LIST_DRAFT, title, category: p.category }).canSave) return null;
      const key = sameItemKey(title);
      if (packingTitles(c.state, c.tripId).includes(key)) return null;
      return once(c, `item:${key}`, { kind: 'add_item', title, category: p.category || null });
    }
    case 'add_note': {
      const source = c.state.notes.find((n) => n.id === c.refs.noteId && isLive(n) && n.tripId === c.tripId);
      const markedTitle = exact(p.title, c.limits.proposal_title_max_chars, cleanLine);
      const markedBody = exact(p.text, c.limits.text_max_chars, cleanBlock);
      if (!source || markedTitle === null || !markedBody) return null;
      const { title, body, missing } = restoredNote(markedTitle, markedBody, source, c);
      // 題が空なら元のメモの題で補っている（元も空ならここで落ちる）
      if (!assistHasVisible(body) || !checkDraft({ title, body, pinned: false, eventId: null }).canSave) return null;
      if (c.state.notes.some((n) => isLive(n) && n.tripId === c.tripId && n.title === title && n.body === body)) return null;
      return once(c, `note:${JSON.stringify([title, body])}`, { kind: 'add_note', fromNoteId: source.id, title, body }, missing);
    }
    case 'move_event': {
      const e = targetEvent(c, ref);
      if (!e) return null;
      const after = movedTimes(e, p);
      if (!after || (after.startsLocal === e.startsLocal && after.endsLocal === e.endsLocal)) return null;
      if (timesProblem(e, after) || !validateEventInput(movedInput(e, after), c.t).ok) return null;
      return once(c, `move:${JSON.stringify([e.id, after])}`, {
        kind: 'move_event', eventId: e.id, before: { startsLocal: e.startsLocal, endsLocal: e.endsLocal }, after, baseUpdatedAt: e.updatedAt,
      });
    }
    case 'link_place': {
      const e = targetEvent(c, ref);
      if (!e || hasPlace(e) || !ref2 || ref2.kind !== 'place') return null;
      const place = c.state.places.find((x) => x.id === ref2.id);
      if (!place || place.updatedAt !== ref2.updatedAt || !livePlace(c.state, ref2.id, c.tripId)) return null;
      return once(c, `link:${JSON.stringify([e.id, ref2.id])}`, { kind: 'link_place', eventId: e.id, placeId: ref2.id, baseUpdatedAt: e.updatedAt });
    }
    case 'set_category': {
      if (!ref || ref.kind !== 'record' || !isCategoryId(p.category) || ref.category === p.category) return null;
      return once(c, `category:${JSON.stringify([ref.id, p.category])}`, { kind: 'set_category', historyId: ref.id, before: ref.category, after: p.category });
    }
    default:
      return null;
  }
}

/** 中継の 200 の本文（`unknown`）を読み、画面に出す答え・行き先・案にする。例外を投げない */
export function readAssistAnswer(body: unknown, i: AssistReadInput): AssistReadResult {
  try {
    const shape = readShape(body);
    if (!shape) return { ok: false };
    const limits = ASSIST_LIMITS[i.use];
    const c: BuildContext = { ...i, rule: ASSIST_USE_RULES[i.use], limits, seen: new Set() };

    const links: AssistRef[] = [];
    for (const n of new Set(shape.refs)) {
      const ref = i.refs.byNumber.get(n);
      if (ref && liveLink(ref, i.state, i.tripId)) links.push(ref);
    }

    const head = shape.proposals.slice(0, limits.proposals_max);
    let discarded = shape.discarded + shape.proposals.length - head.length;
    const drafts: AssistDraft[] = [];
    head.forEach((p, index) => {
      const built = i.editable ? changeOf(c, p) : null;
      if (!built) {
        discarded += 1;
        return;
      }
      const draft: AssistDraft = {
        key: `ai:${index}`, selected: false, reason: prose(p.reason, limits.reason_max_chars, cleanLine, i.refs.links), change: built.change,
      };
      drafts.push(built.missing ? { ...draft, missingLinks: built.missing } : draft);
    });
    return { ok: true, answer: prose(shape.answer, limits.answer_max_chars, cleanBlock, i.refs.links), links, drafts, discarded };
  } catch {
    return { ok: false };
  }
}

// ─── 端末の名前の一致 → 案 ────────────────────────────────────────────────────────

/** U4 の名前の一致を `link_place` の案にする。予定と場所が生きていて同じ旅行・予定に場所が無い物だけ */
export function draftsFromPlaceMatches(matches: readonly PlaceMatch[], state: ProPlusStateV2): AssistDraft[] {
  const drafts = new Map<string, AssistDraft>();
  for (const m of matches) {
    const e = state.events.find((x) => x.id === m.eventId && isLive(x));
    if (!e || hasPlace(e)) continue;
    for (const placeId of m.placeIds) {
      if (!livePlace(state, placeId, e.tripId)) continue;
      const key = `match:${JSON.stringify([e.id, placeId])}`;
      drafts.set(key, { key, selected: false, reason: '', change: { kind: 'link_place', eventId: e.id, placeId, baseUpdatedAt: e.updatedAt } });
    }
  }
  return [...drafts.values()];
}

// ─── 選ぶ・検査 ──────────────────────────────────────────────────────────────────

/** 変える相手。足すだけの案は null */
function targetOf(change: AssistChange): string | null {
  if (change.kind === 'move_event' || change.kind === 'link_place') return `event:${change.eventId}`;
  return change.kind === 'set_category' ? `record:${change.historyId}` : null;
}

/** 選ぶ・外す。同じ相手への変更は 1 件だけ（選ぶと、同じ相手のほかの選びを外す） */
export function toggleAssistDraft(drafts: readonly AssistDraft[], key: string): AssistDraft[] {
  const hit = drafts.find((d) => d.key === key);
  if (!hit) return [...drafts];
  const selected = !hit.selected;
  const target = targetOf(hit.change);
  return drafts.map((d) => {
    if (d.key === key) return { ...d, selected };
    return selected && d.selected && target !== null && targetOf(d.change) === target ? { ...d, selected: false } : d;
  });
}

function issueText(issue: ProPlusIssue, t: TypedTranslator): string {
  switch (issue.code) {
    case 'list.titleRequired': return t('proplus.lists.error.titleRequired');
    case 'list.titleTooLong': return t('proplus.lists.error.titleTooLong', issue.params);
    case 'list.categoryInvalid': return t('proplus.lists.error.categoryInvalid');
    case 'note.titleRequired': return t('proplus.notes.error.titleRequired');
    case 'note.titleTooLong': return t('proplus.notes.error.titleTooLong', issue.params);
    case 'note.bodyTooLong': return t('proplus.notes.error.bodyTooLong', issue.params);
    default: return t('proplus.error.saveFailed');
  }
}

/** 選ばれた `move_event` を全部当てた後の、この旅行の予定（`draft` は選ばれていなくても当てる） */
function eventsAfterMoves(state: ProPlusStateV2, tripId: number, draft: AssistDraft, drafts: readonly AssistDraft[]): TripEvent[] {
  const after = new Map<string, EventTimes>();
  const target = targetOf(draft.change);
  for (const d of drafts) {
    if (d.selected && d.change.kind === 'move_event' && targetOf(d.change) !== target) after.set(d.change.eventId, d.change.after);
  }
  if (draft.change.kind === 'move_event') after.set(draft.change.eventId, draft.change.after);
  return state.events.filter((e) => e.tripId === tripId && isLive(e)).map((e) => (after.has(e.id) ? { ...e, ...after.get(e.id) } : e));
}

/** 予定の絶対時刻は作るのが重いので、同じ行は覚えて使い回す（行は作り直される物で、書き換えない） */
const ranges = new WeakMap<TripEvent, ReturnType<typeof eventRange>>();
function rangeOf(e: TripEvent): ReturnType<typeof eventRange> {
  let r = ranges.get(e);
  if (r === undefined) {
    r = eventRange(e);
    ranges.set(e, r);
  }
  return r;
}

/** 前後の日の予定だけと比べる（時刻帯の差の分、2 日の余裕を取る） */
const NEAR_DAYS = 2;

/** 時間の重なり（`findOverlaps` と同じ決め：終日は見ない。予定の画面と同じく `isNotableOverlap` の組だけ）。`moved` とほかの 1 件ずつを比べる */
function overlapsAny(moved: TripEvent, events: readonly TripEvent[]): boolean {
  if (moved.allDay) return false;
  const from = dayNumber(moved.startsLocal) - NEAR_DAYS;
  const to = dayNumber(moved.endsLocal ?? moved.startsLocal) + NEAR_DAYS;
  const mine = rangeOf(moved);
  if (!mine) return false;
  return events.some((o) => {
    if (o.id === moved.id || o.allDay || dayNumber(o.startsLocal) > to || dayNumber(o.endsLocal ?? o.startsLocal) < from) return false;
    const r = rangeOf(o);
    // 始まりの早い方の終わりより前に、遅い方が始まれば重なる
    return r !== null && (mine.start <= r.start ? r.start < mine.end : mine.start < r.end) && isNotableOverlap(moved, o, rangeOf);
  });
}

/** 動かした先の始まりが過去か（終日は、その時刻帯の日付が今日より前） */
function startsInPast(e: TripEvent, now: Date): boolean {
  const start = localToDate(e.startsLocal, e.tz, e.allDay);
  if (!start) return false;
  if (!e.allDay) return start.getTime() < now.getTime();
  const next = localToDate(wallText((dayNumber(e.startsLocal) + 1) * DAY_MIN, true), e.tz, true);
  return next !== null && next.getTime() <= now.getTime();
}

/** この予定に付いた通知への影響 */
function reminderCodes(state: ProPlusStateV2, tripId: number, before: TripEvent, moved: TripEvent, now: Date): AssistProblemCode[] {
  const codes = new Set<AssistProblemCode>();
  // 通知の時刻は始まりだけで決まる
  if (moved.startsLocal === before.startsLocal) return [];
  for (const r of state.reminders) {
    if (r.tripId !== tripId || r.target.type !== 'event' || r.target.eventId !== before.id || !isReminderActive(state, r)) continue;
    const old = reminderFireAt(state, r);
    const rung = old !== null && old.getTime() <= now.getTime();
    if (r.trigger.kind === 'absolute') {
      if (old !== null && !rung) codes.add('reminder_fixed');
    } else {
      codes.add('reminder_moves');
      const fire = reminderFireAt({ events: [moved] }, r);
      if (fire) {
        if (fire.getTime() <= now.getTime()) codes.add('reminder_past');
        else if (rung) codes.add('reminder_again');
      }
    }
  }
  return [...codes];
}

/**
 * 確認の画面の検査（`importDraftProblems` と同じ考え）。`errors` があれば保存できない・`warnings` は保存できる。
 * 利用者が直すたび・状態が変わるたびに引き直す。`drafts` は画面に並ぶ順の全部。
 * 記録（`set_category`）の今の値は state に無いので、ここでは見ない（保存の前に読み直す：W5）。
 */
export function assistDraftProblems(i: {
  draft: AssistDraft; drafts: readonly AssistDraft[]; state: ProPlusStateV2; tripId: number;
  tripRange: { startDate: string | null; endDate: string | null } | undefined; editable: boolean; now: Date;
  /** 終了した旅行の通知は鳴らないので、通知の印を出さない */
  tripEnded: boolean; t: TypedTranslator;
}): AssistDraftCheck {
  const { draft, drafts, state, tripId, t } = i;
  const { change } = draft;
  const errors = new Set<string>();
  const warnings = new Set<string>();
  const codes = new Set<AssistProblemCode>();
  const done = (): AssistDraftCheck => ({ errors: [...errors], warnings: [...warnings], codes: [...codes] });
  const block = (code: AssistProblemCode, message: string) => {
    codes.add(code);
    errors.add(message);
  };

  if (!i.editable) {
    block('read_only', t('proplus.error.readOnly'));
    return done();
  }
  const target = targetOf(change);
  if (draft.selected && target !== null && drafts.some((d) => d.key !== draft.key && d.selected && targetOf(d.change) === target)) {
    block('same_target', t('proplus.assist.error.sameTarget'));
  }

  if (change.kind === 'add_item') {
    for (const issue of checkListDraft('packing', { ...EMPTY_LIST_DRAFT, title: change.title, category: change.category ?? '' }).issues) {
      errors.add(issueText(issue, t));
    }
    const key = sameItemKey(change.title);
    const at = drafts.findIndex((d) => d.key === draft.key);
    const earlier = (at === -1 ? drafts : drafts.slice(0, at))
      .some((d) => d.selected && d.change.kind === 'add_item' && sameItemKey(d.change.title) === key);
    if (earlier || packingTitles(state, tripId).includes(key)) {
      codes.add('duplicate_item');
      warnings.add(t('proplus.assist.error.duplicateItem'));
    }
  } else if (change.kind === 'add_note') {
    if (!state.notes.some((n) => n.id === change.fromNoteId && isLive(n) && n.tripId === tripId)) block('gone', t('proplus.notes.error.notFound'));
    for (const issue of checkDraft({ title: change.title, body: change.body, pinned: false, eventId: null }).issues) errors.add(issueText(issue, t));
  } else if (change.kind === 'set_category') {
    if (!isCategoryId(change.after)) errors.add(t('proplus.lists.error.categoryInvalid'));
  } else {
    const e = liveEvent(state, change.eventId, tripId);
    if (!e) {
      block('gone', t('proplus.event.error.notFound'));
      return done();
    }
    if (e.updatedAt !== change.baseUpdatedAt) block('changed', t('proplus.assist.error.changed'));
    if (change.kind === 'link_place') {
      if (!livePlace(state, change.placeId, tripId)) block('gone', t('proplus.error.placeNotFound'));
      if (hasPlace(e)) block('changed', t('proplus.assist.error.changed'));
    } else {
      // 消えた場所を指したままの予定は、保存の時の場所の検査で失敗する
      if (e.placeId !== null && !state.places.some((p) => p.id === e.placeId && isLive(p))) {
        block('place_missing', t('proplus.error.eventPlaceNotFound'));
      }
      const v = validateEventInput(movedInput(e, change.after), t, i.tripRange);
      if (!v.ok) v.errors.forEach((m) => errors.add(m));
      const times = v.ok ? timesProblem(e, change.after) : null;
      if (times) errors.add(t(times === 'gap' ? 'proplus.assist.error.timeNotExist' : 'proplus.event.error.endBeforeStart'));
      else if (v.ok) {
        v.warnings.forEach((m) => warnings.add(m));
        const moved: TripEvent = { ...e, ...change.after };
        // 期間の外は終わりの日も見る
        const endDay = change.after.endsLocal?.slice(0, 10);
        if (endDay && i.tripRange?.endDate && endDay > i.tripRange.endDate) warnings.add(t('proplus.event.warning.afterTrip'));
        if (warnings.has(t('proplus.event.warning.beforeTrip')) || warnings.has(t('proplus.event.warning.afterTrip'))) codes.add('period');
        if (change.after.startsLocal !== e.startsLocal && startsInPast(moved, i.now)) codes.add('past');
        if (!i.tripEnded) reminderCodes(state, tripId, e, moved, i.now).forEach((c) => codes.add(c));
        const events = eventsAfterMoves(state, tripId, draft, drafts);
        if (overlapsAny(moved, events)) warnings.add(t('proplus.schedule.overlapRow'));
        if (findDuplicate(events, { tripId, title: e.title, startsLocal: change.after.startsLocal, tz: e.tz }, e.id)) {
          warnings.add(t('proplus.event.duplicate.title'));
        }
      }
    }
  }
  return done();
}
