/**
 * PP-09-B「貼り付けて追加」の画面（`app/proplus/import.tsx`）の判断（純粋関数。画面の部品・通信・ログを持たない）。設計書 pp09 §4-1・§7。
 * 保存の形と検査は `import-core.ts`、リンクの見分けは `map-link-core.ts`。ここは、状態の出し分け・貼った文の読み方・入力の直し方・押せるかを決める。
 */
import type { MessageKey, TypedTranslator } from '@/i18n';

import { resolveEventEdit, duplicateParams, eventDuplicate, eventSaveWarnings, type EventDraft, type EventEditInput, type EventEditState } from './events-screen-core';
import {
  canOfferAddMapUrl, importDraftProblems, importHasWork, linkFormDraft, nameCandidate, openLinkForm, placesWithSameLink,
  type ImportDraft, type ImportEntry, type LinkForm,
} from './import-core';
import { findMapLinks, hasHttpMapLink, openableMapUrl, type MapLink } from './map-link-core';
import type { Place } from './places-core';
import { isLive } from './proplus-v2-core';
import type { TripEvent } from './trip-events-core';

// ─── 経路の引数 ───────────────────────────────────────────────────────────────────

/** 入り口。固定の値 `map` だけが買い物マップ。ほか（無い・配列・別の文字）は全部スケジュール扱い（経路から中身は受けない） */
export function parseImportEntry(from: unknown): ImportEntry {
  return from === 'map' ? 'map' : 'schedule';
}

// ─── 画面の状態 ────────────────────────────────────────────────────────────────────

export type ImportEditState = EventEditState;

/** 旅行と権限と読み込みからの状態。予定の新規追加と同じ規則（終了した旅行・閲覧のみ・旅行なし・保存の結果が分からない） */
export function resolveImportEdit(i: Omit<EventEditInput, 'eventId' | 'events' | 'deleting'>): ImportEditState {
  return resolveEventEdit({ ...i, eventId: null, events: [], deleting: false });
}

export type ImportScreenView =
  | { kind: 'hidden' }
  /** `lock`：入力の途中で書けなくなった理由。null なら使える */
  | { kind: 'form'; editable: boolean; lock: Exclude<ImportEditState, { kind: 'hidden' | 'form' }> | null }
  | Exclude<ImportEditState, { kind: 'hidden' | 'form' }>;

/** 入力がある間は、書けなくなってもフォームを畳まない（入力を残し、触れない形にして理由を出す） */
export function importScreenView(state: ImportEditState, hasInput: boolean): ImportScreenView {
  if (state.kind === 'hidden') return state;
  if (state.kind === 'form') return { kind: 'form', editable: state.editable, lock: null };
  return hasInput ? { kind: 'form', editable: false, lock: state } : state;
}

// ─── 貼った文 ─────────────────────────────────────────────────────────────────────

export type PastedKind = 'empty' | 'none' | 'http' | 'one' | 'many';

export function analyzePasted(text: string): { kind: PastedKind; links: MapLink[] } {
  if (text.trim() === '') return { kind: 'empty', links: [] };
  const links = findMapLinks(text);
  if (links.length > 0) return { kind: links.length === 1 ? 'one' : 'many', links };
  return { kind: hasHttpMapLink(text) ? 'http' : 'none', links };
}

/** 選ぶための一覧。手がかりは、そのリンクの前（同じ行か、前のリンクより後の行）の最初の文。URL の中の文字は出さない */
export function linkChoices(pasted: string): { number: number; url: string; app: MapLink['app']; hint: string | null }[] {
  const hints = new Map<string, string | null>();
  let pending: string | null = null;
  for (const line of pasted.split(/\r\n|\r|\n|\u2028|\u2029/)) {
    const found = findMapLinks(line);
    const text = nameCandidate(line);
    if (found.length === 0) {
      pending ??= text;
      continue;
    }
    for (const link of found) if (!hints.has(link.url)) hints.set(link.url, text ?? pending);
    pending = null;
  }
  return findMapLinks(pasted).map((l, i) => ({ number: i + 1, url: l.url, app: l.app, hint: hints.get(l.url) ?? null }));
}

/** 名前に使う候補。1 つの時は貼った文の最初の文、複数の時は選んだリンクの手がかり（別の店の名前を出さない） */
export function importNameCandidate(pasted: string, url: string | null): string | null {
  if (url === null) return null;
  const choices = linkChoices(pasted);
  return choices.length > 1 ? choices.find((c) => c.url === url)?.hint ?? null : nameCandidate(pasted);
}

// ─── 画面の入力 ───────────────────────────────────────────────────────────────────

export type ImportScreenDraft = {
  /** 入力欄の文字（まだ取り込んでいない） */
  text: string;
  /** リンクを取り込んだ文 */
  pasted: string;
  /** 選んでいるリンク。null＝無い・まだ選んでいない */
  url: string | null;
  /** 確認の欄の入力。一度できたら、貼り直しても捨てない */
  form: LinkForm | null; settled: boolean;
};

export const EMPTY_IMPORT_DRAFT: ImportScreenDraft = Object.freeze({ text: '', pasted: '', url: null, form: null, settled: false });

export type ImportContext = { entry: ImportEntry; eventBase: EventDraft; tripId: number; places: readonly Place[] };

export type ImportPatch =
  | { kind: 'type'; text: string }
  /** 貼り付けボタン */
  | { kind: 'paste'; text: string; context: ImportContext | null }
  /** 入力欄を離れた */
  | { kind: 'commit'; context: ImportContext | null }
  | { kind: 'pick'; url: string; context: ImportContext | null }
  | { kind: 'form'; patch: Partial<Omit<LinkForm, 'link'>> };

/** 別のリンクへ替える。替えるのはリンクと場所の選びだけ（書いた物は残す）。同じリンクなら何も替えない */
export function relinkForm(form: LinkForm, link: MapLink, context: Pick<ImportContext, 'tripId' | 'places'>): LinkForm {
  if (form.link.url === link.url) return form;
  const same = placesWithSameLink(context.places, context.tripId, link.url)[0];
  return { ...form, link, placeChoice: same ? { kind: 'existing', placeId: same.id } : { kind: 'new' } };
}

function choose(d: ImportScreenDraft, link: MapLink, context: ImportContext): ImportScreenDraft {
  const form = d.form === null
    ? openLinkForm({ link, entry: context.entry, eventBase: context.eventBase, tripId: context.tripId, places: context.places })
    : relinkForm(d.form, link, context);
  return { ...d, url: link.url, form };
}

/** 入力欄の文に出す案内。打っている間は出さない。地図でない https の URL は、添付へ保存できる事も知らせる（添付は旅行に付ける） */
export function importTextIssues(d: ImportScreenDraft): MessageKey[] {
  if (!d.settled) return [];
  const { kind } = analyzePasted(d.text);
  if (kind === 'http') return ['proplus.mapLink.http'];
  if (kind !== 'none') return [];
  return /https:\/\/\S/i.test(d.text) ? ['proplus.mapLink.none', 'proplus.import.toAttachment'] : ['proplus.mapLink.none'];
}

function takeText(d: ImportScreenDraft, text: string, context: ImportContext | null, fromButton: boolean): ImportScreenDraft {
  const { kind, links } = analyzePasted(text);
  if (kind === 'empty' || context === null) return d;
  // 貼り付けボタンは、写した物の項目の数だけ呼ばれる。後から来たリンクの無い文で、先に取り込んだリンクを消さない
  if (links.length === 0 && fromButton && d.pasted !== '') return d;
  // 手で直した文が見つからない時は、入力欄に残して直せるようにする。前のリンクは登録しない
  if (links.length === 0) return { ...d, text, pasted: '', url: null, settled: true };
  const taken = { ...d, text: '', pasted: text, settled: true };
  // 同じリンクだけの項目が後から来ても、店名のある先の文を残す
  if (links.length === 1 && d.url === links[0].url && importNameCandidate(text, links[0].url) === null) return { ...d, text: '' };
  if (links.length === 1) return choose(taken, links[0], context);
  const kept = links.find((l) => l.url === d.form?.link.url);
  return kept ? choose(taken, kept, context) : { ...taken, url: null };
}

/** 下書きを変える。触れない時は変えない */
export function applyImportPatch(d: ImportScreenDraft, patch: ImportPatch, editable: boolean): ImportScreenDraft {
  if (!editable) return d;
  switch (patch.kind) {
    case 'type':
      return { ...d, text: patch.text, settled: false };
    case 'paste':
      return takeText(d, patch.text, patch.context, true);
    case 'commit':
      return takeText(d, d.text, patch.context, false);
    case 'pick': {
      const link = analyzePasted(d.pasted).links.find((l) => l.url === patch.url);
      return link && patch.context ? choose(d, link, patch.context) : d;
    }
    case 'form':
      return d.form === null ? d : { ...d, form: { ...d.form, ...patch.patch } };
  }
}

export function importHasInput(d: ImportScreenDraft): boolean {
  return d.text.trim() !== '' || d.pasted !== '' || d.form !== null;
}

/** 確認の欄を出す入力（選んだリンクがあり、入力欄に取り込んでいない文が無い） */
export function importActiveForm(d: ImportScreenDraft): LinkForm | null {
  return d.url !== null && d.text.trim() === '' && d.form?.link.url === d.url ? d.form : null;
}

// ─── 場所の選び ───────────────────────────────────────────────────────────────────

export type ImportPlaceView = {
  /** 「今ある場所を使う／新しく作る」を出すか。今ある場所を選んでいる間は、候補が無くなっても出す */
  show: boolean;
  /** 「今ある場所を使う」で選ぶ場所（選んでいる場所 → 同じリンクの最初の場所）。無ければ null */
  existing: Place | null;
  /** 選んでいる今ある場所についての理由（消えた・別のリンクに替わった） */
  issue: MessageKey | null;
};

export function importPlaceView(form: LinkForm, places: readonly Place[], tripId: number): ImportPlaceView {
  const same = placesWithSameLink(places, tripId, form.link.url);
  const choice = form.placeChoice;
  if (choice.kind === 'new') return { show: same.length > 0, existing: same[0] ?? null, issue: null };
  const chosen = places.find((p) => p.id === choice.placeId && isLive(p) && p.tripId === tripId);
  if (!chosen) return { show: true, existing: same[0] ?? null, issue: 'proplus.error.placeNotFound' };
  const replaced = !canOfferAddMapUrl(chosen) && openableMapUrl(chosen) !== form.link.url;
  return { show: true, existing: chosen, issue: replaced ? 'proplus.mapLink.kept' : null };
}

// ─── 押した時 ─────────────────────────────────────────────────────────────────────

export type ImportSubmit = {
  drafts: ImportDraft[];
  /** 保存できない理由（あれば保存しない） */
  errors: string[];
  /** 旅行の期間の外などの知らせ（保存はできる） */
  warnings: string[];
  /** 同じ予定（あれば「追加しますか？」を聞く） */
  duplicate: { title: string; start: string } | null;
  /** 保存しても何も変わらない時の理由（ボタンを押せなくする）。場所の理由が出ている時は null（二重に出さない） */
  nothingKey: MessageKey | null;
  hasWork: boolean;
};

/** 今の場所の一覧から下書きを作り直して調べる（古い下書きを持ち回らない） */
export function importSubmit(args: {
  form: LinkForm; tripId: number; places: readonly Place[]; events: readonly TripEvent[];
  tripRange: { startDate: string | null; endDate: string | null } | undefined; t: TypedTranslator;
}): ImportSubmit {
  const { form, tripId, places, events, tripRange, t } = args;
  const draft = linkFormDraft(form, { key: 'link', places });
  const drafts = [draft];
  const { errors } = importDraftProblems({ draft, otherDrafts: drafts, tripId, events, tripRange, t });
  const event = draft.event;
  const dup = event === null ? null : eventDuplicate({ draft: event, tripId, events, eventId: null });
  const hasWork = importHasWork(drafts);
  const placeIssue = importPlaceView(form, places, tripId).issue;
  return {
    drafts,
    errors,
    warnings: event === null ? [] : eventSaveWarnings({ draft: event, tripId, tripRange, t }),
    duplicate: dup === null ? null : duplicateParams(dup),
    nothingKey: !hasWork && placeIssue === null ? 'proplus.import.alreadySaved' : null,
    hasWork,
  };
}

export function importControls(a: { editable: boolean; busy: boolean; hasWork: boolean }): { fieldsEditable: boolean; saveEnabled: boolean } {
  return { fieldsEditable: a.editable, saveEnabled: a.editable && !a.busy && a.hasWork };
}
