/**
 * PP-01 場所の編集の画面（`app/proplus/place-edit.tsx`）の純粋関数（React・expo・辞書の値に依らない。`node --test` で検証）。
 * メモ・リマインダー・添付の編集の画面（`notes-screen-core.ts` など）と同じ「操作の流れ」の型（`useApplyFlow`）に乗せるための、状態の決め・下書き・入力の組み立て。
 *
 * 今までの画面（`apply` を直接呼ぶ）からの変更点は2つだけ：
 * - **消えた id（削除済み・古い検索結果）を開くと `notFound`**（今までは「新しい場所の追加フォーム」になっていた）
 * - 追加は**開いた時の旅行**（記録の詳細から来た時は、その記録の旅行）へ保存する。他の旅行の場所を id で直接開いた時は、その旅行の名前を出す
 * 場所の保存・削除・紐付け・値（`places-core`・engine・保存の形）は今までと同じ。入力の組み立て（`placeFormInput`）は今までの画面の式のまま
 * （`places-screen-core.test.mjs` が、昔の式を写して同じ結果になることを確かめる）。
 *
 * **旅行が無くても場所は追加できる**（今までと同じ。`Place.tripId` は null を許す）。予定・メモと違い、旅行を選ぶ案内（`noTrip`）で止めない
 *
 * H-X25 5-B（B2b）：入口の引数 `tripId`（新しい場所だけ）は、**「その場所を追加する旅行」の1つの引数**（記録の詳細から来た時はその記録の旅行・開いている旅行の一覧から来た時はその旅行）。
 * 画面が `parseRouteTripId`（核）で厳密に読み、追加の旅行は 経路の旅行 → 無ければ開いた時の旅行（`pinOpenedTripId`）。以前の `linkTripId`（`/^\d+$/` で読む別の引数）は、この経路の旅行と**同じ引数**なので1つにまとめた。
 * **今までと変わるのは1点（D11）**：形が違う `tripId`（`0`・`012`・17桁以上・安全な整数を超える値・`1.5`・`abc`・空・配列）は、以前は使用中の旅行へ落ちて（または存在しない旅行 id のまま）保存を始めたが、
 * いまは「旅行が見つかりません」（`tripNotFound`）で止める。旅行を持たない場所は、引数が無い時にだけ作れる（形が違う引数で黙って旅行なしの場所を作らない）
 */
import type { MapPin } from '@/components/proplus/map-canvas.types';

import { applyReloadPatch, resolveEditGate, type EditWriteNotice } from './edit-screen-common-core';
import { findMapLinks, hasHttpMapLink, openableMapUrl, parseMapLink, type MapLinkApp } from './map-link-core';
import type { OpenedTripGate } from './opened-trip-core';
import { hasCoordinate, type CoordSource, type Place, type PlaceInput, type RecordPlaceLink } from './places-core';
import type { ProPlusAccess } from './proplus-access-core';
import { proPlusCapability } from './proplus-permissions-core';
import { coordText, parsePickedCoord } from './proplus-nav-core';
import { isLive, type ProPlusBlockedReason, type ProPlusLoadStatus } from './proplus-v2-core';
import type { MessageKey } from '@/i18n';

// ─── 入口の引数（URL で受ける） ───────────────────────────────────────────────────────

export type PlaceEntryParams = {
  /** 開く場所の id（無ければ追加） */
  id: string | null;
  /** 地図で選んだ地点（買い物マップの長押し）。新しい場所だけ */
  picked: { lat: number; lng: number } | null;
  /** 場所を紐付ける記録（記録の詳細の「場所を登録」から）。新しい場所だけ */
  linkHistoryId: number | null;
  /**
   * 場所を追加する旅行の経路の引数 `tripId`（**読む前の値**。使用中の旅行と違うことがある）。新しい場所だけ（既存の場所は `undefined`＝引数が無い扱い）。
   * 画面が `parseRouteTripId` で厳密に読む（形が違えば旅行なし。使用中の旅行へ落とさない）。以前の `linkTripId`（`/^\d+$/`）の後継（B2b・D11）
   */
  tripParam: string | string[] | undefined;
};

/** URL の引数を読む。**新しい場所だけ**：地図で選んだ地点・紐付ける記録・追加する旅行の引数（既存の場所の座標・旅行は上書きしない） */
export function parsePlaceEntryParams(params: { id?: string; lat?: string; lng?: string; linkHistoryId?: string; tripId?: string | string[] }): PlaceEntryParams {
  const id = params.id ?? null;
  const isNew = !id;
  return {
    id,
    picked: isNew ? parsePickedCoord(params.lat, params.lng) : null,
    linkHistoryId: isNew && params.linkHistoryId != null && /^\d+$/.test(params.linkHistoryId) ? Number(params.linkHistoryId) : null,
    tripParam: isNew ? params.tripId ?? undefined : undefined,
  };
}

// ─── 画面の状態 ────────────────────────────────────────────────────────────────────

export type PlaceEditState =
  | { kind: 'hidden' } | { kind: 'loading' } | { kind: 'blocked'; reason: ProPlusBlockedReason } | { kind: 'upsell' }
  /** `id` を渡した時に場所が無い（削除された・別の端末で消えた）。空の追加フォームにしない */
  | { kind: 'notFound' }
  /** 追加の旅行（経路の引数 `tripId` で開いた旅行）が見つからない（形が違う・消えた・読めない。H-X25 5-B）。旅行なしの追加フォームにしない・使用中の旅行へ落とさない */
  | { kind: 'tripNotFound' }
  /** 見るだけの利用者が追加の画面を直接開いた（ディープリンク）。フォームを出さず、閲覧のみの案内だけ */
  | { kind: 'denied' }
  /** 書ける人が追加の画面を開いたが、保存の結果が分からない間は書き込みが止まっている。入力欄の無い空のフォームを出さず、理由の案内だけ */
  | { kind: 'writeBlocked'; notice: EditWriteNotice }
  /** `tripId`：追加は（経路の旅行 ?? 開いた時の旅行。旅行が無ければ null）・編集はその場所自身の旅行（旅行を持たない場所は null） */
  | { kind: 'form'; mode: 'create' | 'edit'; tripId: number | null; editable: boolean; notice: EditWriteNotice | null };

export type PlaceEditInput = {
  access: ProPlusAccess;
  loadStatus: ProPlusLoadStatus;
  deleteIncomplete: boolean;
  saveUnknown: boolean;
  /** 開いた時に固定した旅行（`settleOpenedPin` の結果。経路の旅行〈記録の詳細から来た時はその記録の旅行〉が先・使用中の旅行を直接渡さない） */
  tripId: number | null;
  /**
   * 経路で開いた追加先の旅行の行を読み終えたか（H-X25 5-B。`openedTripView().gate`）。**追加の時だけ**見る（編集はその場所自身の旅行を使う）。
   * 場所は旅行なし（null）でも作れるので、形が違う・見つからない旅行を `noTrip` 扱いで通すと、旅行を持たない場所が黙って作られる。**型は必須**（画面が渡し忘れない）。
   * 値が無い（試験など）時は `ready` と同じ（経路で旅行を開いていない：今まで通り）
   */
  openedGate: OpenedTripGate;
  placeId: string | null;
  places: readonly Place[];
  /** この場所の削除を保存している最中（削除済みの行も同じ場所として扱い、フォームを保つ） */
  deleting: boolean;
  /** 追加の画面で、もう何か入力した（途中で契約が切れても、フォームを畳まない） */
  keepDraft?: boolean;
};

export function resolvePlaceEdit(i: PlaceEditInput): PlaceEditState {
  const gate = resolveEditGate('place', i);
  // 追加の途中で書けなくなった（契約が切れた・確かめ直し）：入力のあるフォームは、書けない形で残す（契約が戻れば続けて書ける）
  const noWrite = gate.kind === 'upsell' || (gate.kind === 'open' && !gate.canWrite);
  if (i.placeId === null && i.keepDraft === true && noWrite) return { kind: 'form', mode: 'create', tripId: i.tripId, editable: false, notice: null };
  if (gate.kind !== 'open') return gate;
  if (i.placeId === null) {
    if (!gate.canWrite) return { kind: 'denied' };
    if (gate.notice !== null) return { kind: 'writeBlocked', notice: gate.notice };
    // 経路で開いた旅行の行を読んでいる間・見つからない旅行（形が違う引数を含む）は、旅行なしの追加フォームより先（旅行なしでも作れる場所が、黙って旅行なしで作られない）
    if (i.openedGate === 'loading') return { kind: 'loading' };
    if (i.openedGate === 'missing') return { kind: 'tripNotFound' };
    return { kind: 'form', mode: 'create', tripId: i.tripId, editable: true, notice: null };
  }
  const cur = i.places.find((p) => p.id === i.placeId && (isLive(p) || i.deleting));
  if (!cur) return { kind: 'notFound' };
  // 既存の場所は登録時の旅行のまま（旅行の無い場所を、編集で使用中の旅行へ付け替えない）
  return { kind: 'form', mode: 'edit', tripId: cur.tripId, editable: gate.editable, notice: gate.notice };
}

// ─── 下書き ───────────────────────────────────────────────────────────────────────

export type PlaceDraft = {
  name: string; memo: string; lat: string; lng: string; coordSource: CoordSource | null;
  /** 地図のリンクの入力欄の文字（空・欄なし＝触っていない） */
  linkText?: string;
  /** 貼り付けボタンで決めたリンク・「リンクを消す」（null）。欄なし＝触っていない。入力欄に文字がある間は、入力欄が先 */
  linkPick?: string | null;
  /** 入力欄の案内を出してよいか（欄を離れた・貼り付けた・保存を押した）。打っている途中は出さない */
  linkChecked?: boolean;
  /** 貼り付けボタンの直前の 1 回の押し（知らせを項目ごとに出し直さないための記録） */
  linkBurst?: PasteBurst | null;
  /** 貼った後の知らせ（前のリンクのまま・リンクを替えた） */
  linkNotice?: MessageKey | null;
};

/** 生きている場所（無ければ null） */
export function livePlaceById(places: readonly Place[], placeId: string | null): Place | null {
  return placeId === null ? null : places.find((p) => p.id === placeId && isLive(p)) ?? null;
}

/**
 * フォームを開いた時の下書き。編集はその場所の値、追加は空（地図で選んだ地点があれば座標と `manual`）。
 * 座標の文字は小数6桁（`coordText`。入力欄と URL に入れる値）
 */
export function openPlaceDraft(place: Place | null, picked: { lat: number; lng: number } | null): PlaceDraft {
  return {
    name: place?.name ?? '',
    memo: place?.memo ?? '',
    lat: place?.lat != null ? String(place.lat) : picked ? coordText(picked.lat) : '',
    lng: place?.lng != null ? String(place.lng) : picked ? coordText(picked.lng) : '',
    coordSource: place?.coordSource ?? (picked ? 'manual' : null),
  };
}

/** 下書きが同じか（追加の画面で「何も打っていない」かを比べる）。見える値だけを比べる（座標の種類・リンクの案内の出し方は数えない） */
export function samePlaceDraft(a: PlaceDraft, b: PlaceDraft): boolean {
  return a.name === b.name && a.memo === b.memo && a.lat === b.lat && a.lng === b.lng
    && (a.linkText ?? '') === (b.linkText ?? '') && (a.linkPick ?? null) === (b.linkPick ?? null);
}

/**
 * 読み直しの「同じか」。座標の種類も比べる（ほかで替わった種類を、保存で戻さない）。「リンクを消す」（`linkPick: null`）は、触っていない（欄なし）と別に数える。
 * 欄を離れた印・貼り付けの知らせは数えない
 */
export function samePlaceSaved(a: PlaceDraft, b: PlaceDraft): boolean {
  return samePlaceDraft(a, b) && a.coordSource === b.coordSource && a.linkPick === b.linkPick;
}

/** 読み直しを下書きへ入れる。欄を離れた印などは残して、保存済みの値だけを替える。その間に直していたら、下書きはそのまま */
export function applyPlaceReloadPatch(current: PlaceDraft, original: PlaceDraft, next: PlaceDraft): PlaceDraft {
  return applyReloadPatch(current, original, { ...current, ...next }, samePlaceSaved);
}

/** 下書きを変える（入力・地図・現在地は全部これを通る）。**触れない時は変えない**（見るだけで、どこかの部品から値が変わらないように） */
export function applyPlaceDraftPatch(draft: PlaceDraft, patch: Partial<PlaceDraft>, fieldsEditable: boolean): PlaceDraft {
  return fieldsEditable ? { ...draft, ...patch } : draft;
}

/** 地図を長押しして選んだ地点：座標を入れ、種類は `manual`（利用者が選んだ値。値の種類は増やさない＝保存の JSON・DB v8 の下書きに波及させない） */
export function pickedCoordPatch(c: { lat: number; lng: number }): Pick<PlaceDraft, 'lat' | 'lng' | 'coordSource'> {
  return { lat: coordText(c.lat), lng: coordText(c.lng), coordSource: 'manual' };
}

/** 緯度・経度の手入力：入れた値と、種類は `manual` */
export function manualCoordPatch(field: 'lat' | 'lng', value: string): Pick<PlaceDraft, 'coordSource'> & Partial<Pick<PlaceDraft, 'lat' | 'lng'>> {
  return field === 'lat' ? { lat: value, coordSource: 'manual' } : { lng: value, coordSource: 'manual' };
}

/** 地図のピンと現在地の下書き：今の座標（入力の文字列から読めた時だけ） */
export function chosenCoord(draft: Pick<PlaceDraft, 'lat' | 'lng'>): { lat: number; lng: number } | null {
  return parsePickedCoord(draft.lat, draft.lng);
}

/** 地図に出す、選んだ地点（保存済みのピンと色を変えて出す）。名前が空なら `fallbackTitle` */
export function placeDraftPin(chosen: { lat: number; lng: number } | null, name: string, fallbackTitle: string): { lat: number; lng: number; title: string } | null {
  return chosen ? { ...chosen, title: name.trim() || fallbackTitle } : null;
}

/** 地図に出す、同じ旅行のほかの場所（位置の目安）。この場所自身は除く */
export function placeOtherPins(places: readonly Place[], excludeId: string | null, tripId: number | null): MapPin[] {
  return places
    .filter((p) => isLive(p) && p.id !== excludeId && p.tripId === tripId && hasCoordinate(p))
    .map((p) => ({ id: p.id, lat: p.lat as number, lng: p.lng as number, title: p.name, kind: 'place' as const }));
}

// ─── 入力の組み立て（今までの画面の式のまま） ──────────────────────────────────────────

/**
 * 保存する入力。今までの画面の式：座標の種類が無ければ `manual`・旅行はフォームの旅行。
 * **`mapUrl` は、利用者が地図のリンクの欄を変えた時だけ入れる**（INV-PP09-01。いつも渡すと、許可の表に無いリンクを持つ場所は名前も直せなくなる）
 */
export function placeFormInput(draft: PlaceDraft, tripId: number | null): PlaceInput {
  const input: PlaceInput = { name: draft.name, memo: draft.memo, lat: draft.lat, lng: draft.lng, coordSource: draft.coordSource ?? 'manual', tripId };
  const { value } = mapLinkEntry(draft);
  return value === undefined ? input : { ...input, mapUrl: value };
}

// ─── 地図のリンクの欄（PP-09-B） ──────────────────────────────────────────────────────

/** 入力欄の文字が 1 つのリンクに決まらない時に保存へ渡す値。`parseMapLink` が必ず断る（黙って捨てて保存せず、理由を出して残る） */
export const REJECTED_MAP_LINK = 'rejected:map-link';

/** 欄の今の値。`value`：保存へ渡すリンク（undefined＝触っていない・null＝消す）。`issue`：入力欄の文字の案内 */
export function mapLinkEntry(draft: Pick<PlaceDraft, 'linkText' | 'linkPick'>): { value: string | null | undefined; issue: MessageKey | null } {
  const text = (draft.linkText ?? '').trim();
  // 空の入力欄は「消す」ではない（打って消しただけで、今のリンクが消えない）
  if (text === '') return { value: draft.linkPick, issue: null };
  const links = findMapLinks(text);
  if (links.length === 1) return { value: links[0].url, issue: null };
  const issue: MessageKey = links.length > 1 ? 'proplus.mapLink.onlyOne' : hasHttpMapLink(text) ? 'proplus.mapLink.http' : 'proplus.mapLink.none';
  return { value: REJECTED_MAP_LINK, issue };
}

type LinkFields = Pick<PlaceDraft, 'linkText' | 'linkPick' | 'linkChecked' | 'linkBurst' | 'linkNotice'>;

/** 貼り付けボタンは、写した物の項目の数だけ続けて呼ぶ。この時間の内の呼び出しは 1 回の押しとして扱う */
export const PASTE_BURST_MS = 1000;

/** 1 回の押し。`from`：押す前のリンク（無ければ null）。`got`：この押しでリンクの項目があった。`http`：`http:` の地図のリンクの項目があった */
export type PasteBurst = { at: number; from: string | null; got: boolean; http: boolean };

export function nextPasteBurst(prev: PasteBurst | null | undefined, at: number, current: string | null, gotLink: boolean, gotHttp: boolean): PasteBurst {
  const same = prev != null && at >= prev.at && at - prev.at < PASTE_BURST_MS ? prev : null;
  return { at, from: same ? same.from : current, got: (same?.got ?? false) || gotLink, http: (same?.http ?? false) || gotHttp };
}

/** 押した後の知らせ。前のリンクが無ければ出さない */
export function pasteNotice(burst: PasteBurst, now: string | null): 'proplus.mapLink.pasteKept' | 'proplus.mapLink.replaced' | null {
  if (burst.from === null) return null;
  if (!burst.got) return 'proplus.mapLink.pasteKept';
  return now === burst.from ? null : 'proplus.mapLink.replaced';
}

/** 受けた文の取り込み。リンクが 1 つなら決めて入力欄は空にする（URL の文字を出さない）。そうでなければ入力欄へ入れて案内を出す。空は何もしない */
function takeLinkPatch(text: string): LinkFields {
  if (text.trim() === '') return {};
  const links = findMapLinks(text);
  if (links.length === 1) return { linkText: '', linkPick: links[0].url, linkChecked: true };
  return { linkText: text, linkChecked: true };
}

/**
 * 公式の貼り付けボタンで受けた文。`at`：受けた時刻・`storedUrl`：保存済みのリンク。
 * リンクの無い文は、今のリンクがあれば残して知らせる（黙って捨てない）。欄に打ったままのリンクがあれば取り込む。
 * 別のリンクに替わった時も知らせる。ボタンが項目ごとに続けて呼ぶ分は 1 回の押しとして扱う
 */
export function pastedLinkPatch(draft: LinkFields, text: string, at: number, storedUrl: string | null | undefined): LinkFields {
  if (text.trim() === '') return {};
  const links = findMapLinks(text);
  const box = (draft.linkText ?? '').trim();
  const typed = findMapLinks(box);
  const takeTyped = links.length === 0 && typed.length === 1;
  // 押す前のリンクがあればそれと比べる（打ったリンクを取り込んで替わった時は「替えた」）
  const before = draft.linkPick === undefined ? storedUrl || null : draft.linkPick;
  const current = before ?? (takeTyped ? typed[0].url : null);
  const typedReplaced = takeTyped && before !== null && typed[0].url !== before;
  const patch: LinkFields = takeTyped ? { linkText: '', linkPick: typed[0].url, linkChecked: true }
    : links.length === 0 && current !== null && box === '' ? {}
    : takeLinkPatch(text);
  const linkBurst = nextPasteBurst(draft.linkBurst, at, current, links.length > 0 || typedReplaced, links.length === 0 && hasHttpMapLink(text));
  // 複数のリンクは入力欄に出て案内が付くので、知らせは足さない
  const linkNotice = links.length > 1 || (links.length === 0 && patch.linkText !== undefined && !takeTyped) ? null : pasteNotice(linkBurst, patch.linkPick ?? current);
  return { ...patch, linkBurst, linkNotice };
}

/** 入力欄を離れた時：1 つのリンクは取り込み、そうでなければ案内を出す */
export function blurredLinkPatch(draft: LinkFields): LinkFields {
  return { ...takeLinkPatch(draft.linkText ?? ''), linkChecked: true };
}

/**
 * 「リンクを消す」。入力欄の文字・まだ保存していない貼り付けがある時は、それだけを捨てて触っていない状態へ戻す（保存済みのリンクは消さない）。
 * 保存済みのリンクを出している時だけ、消す指定にする
 */
export function clearedLinkPatch(draft: LinkFields, storedUrl: string | null | undefined): LinkFields {
  const pending = (draft.linkText ?? '').trim() !== '' || typeof draft.linkPick === 'string';
  return { linkText: '', linkPick: !pending && storedUrl ? null : undefined, linkChecked: false, linkBurst: null, linkNotice: null };
}

/**
 * 欄の見え方。`app`・`openUrl`：出すリンク（開けない値なら null）。入力欄が 1 つのリンクに決まらない間は、保存済みのリンクを出さない（貼った物と取り違えない）。
 * `issue`：案内（欄を離れた・貼った・保存を押した後だけ）。`canClear`：捨てる入力か、消せるリンクがある（開けない保存済みの値も消せる）
 */
export function placeLinkView(draft: LinkFields, storedUrl: string | null | undefined): {
  app: MapLinkApp | null; openUrl: string | null; issue: MessageKey | null; canClear: boolean;
} {
  const { value, issue } = mapLinkEntry(draft);
  // 1 つに決まらない間の `value` は、開けない値（`REJECTED_MAP_LINK`）
  const current = value === undefined ? storedUrl : value;
  const openUrl = openableMapUrl({ mapUrl: current });
  const pending = (draft.linkText ?? '').trim() !== '' || typeof draft.linkPick === 'string';
  return { app: parseMapLink(openUrl)?.app ?? null, openUrl, issue: draft.linkChecked ? issue : null, canClear: pending || Boolean(current) };
}

// ─── 記録との紐付け ───────────────────────────────────────────────────────────────

/** この場所に紐付いている記録の id（`placeId` が null＝追加の画面なら空） */
export function placeLinkedHistoryIds(links: readonly RecordPlaceLink[], placeId: string | null): ReadonlySet<number> {
  return new Set(links.filter((l) => l.placeId === placeId).map((l) => l.historyId));
}

/** 追加の画面で紐付ける記録（URL の `linkHistoryId` の記録が、この旅行の記録に無ければ null） */
export function linkRecordOf<R extends { id: number }>(records: readonly R[], linkHistoryId: number | null): R | null {
  return linkHistoryId !== null ? records.find((h) => h.id === linkHistoryId) ?? null : null;
}

/** 記録のチップの数の上限（今までと同じ） */
export const PLACE_RECORD_CHIPS_MAX = 60;

/**
 * 場所の画面に並べる記録。閲覧のみ（見られるが書けない）の人には、この場所に紐付いた物だけ（押せない札が並ぶと、全部が紐付いて見える）。
 * ほかは旅行の記録の全部で、この場所に紐付いた物（`pinned`＝画面を開いた時の紐付き。押すたびに札が動かないように）を先に並べ、
 * `pages` 回ぶんの上限まで出す。`more` はまだ出していない件数（閲覧のみの紐付いた物も同じ区切り）
 */
export function buildPlaceRecordsView<R extends { id: number }>(a: {
  access: ProPlusAccess; records: readonly R[]; linked: ReadonlySet<number>; pinned: ReadonlySet<number>; pages: number;
}): { rows: R[]; more: number } {
  const can = proPlusCapability(a.access, 'place');
  const ordered = can.view && !can.edit
    ? a.records.filter((h) => a.linked.has(h.id))
    : [...a.records.filter((h) => a.pinned.has(h.id)), ...a.records.filter((h) => !a.pinned.has(h.id))];
  const rows = ordered.slice(0, PLACE_RECORD_CHIPS_MAX * a.pages);
  return { rows, more: ordered.length - rows.length };
}

// ─── 部品の出し分け ───────────────────────────────────────────────────────────────────

export type PlaceFormControls = {
  /** 入力欄・地図の長押し・現在地・手入力・記録のチップを触れるか（見るだけ・保存の結果が分からない間は触れない） */
  fieldsEditable: boolean;
  showSave: boolean;
  /** 保存の押せる・押せない：書ける・保存中でない（入力の誤りは、押した後に理由を出す＝今までと同じ） */
  saveEnabled: boolean;
  saveLabel: MessageKey;
  showDelete: boolean;
  deleteEnabled: boolean;
  /** 「現在地を入れる」・手入力の切り替えを出すか */
  showLocationTools: boolean;
  /** 記録の紐付け（チップ）の欄は、編集の画面だけ */
  showRecords: boolean;
  /** 記録のチップを押した時に付け外しの操作を呼んでよいか：編集の画面で、書ける時だけ（閲覧のみ・保存の結果が分からない間は呼ばない） */
  toggleLinkEnabled: boolean;
};

export function placeFormControls(a: { mode: 'create' | 'edit'; editable: boolean; busy: boolean }): PlaceFormControls {
  return {
    fieldsEditable: a.editable,
    showSave: a.editable,
    saveEnabled: a.editable && !a.busy,
    saveLabel: a.mode === 'edit' ? 'common.save' : 'proplus.ui.add',
    showDelete: a.mode === 'edit' && a.editable,
    deleteEnabled: !a.busy,
    showLocationTools: a.editable,
    showRecords: a.mode === 'edit',
    toggleLinkEnabled: a.mode === 'edit' && a.editable,
  };
}

/**
 * 座標の下の説明の文（地図で選んだ → 現在地から → 設定済み。無ければ、書ける人には選び方・見るだけの人には「ありません」）。
 * 見るだけの人には、長押しで位置を変える事を言う文を出さない（null）
 */
export function coordNoteKey(a: { chosen: boolean; pickedOnMap: boolean; coordSource: CoordSource | null; editable: boolean }): MessageKey | null {
  if (!a.chosen) return a.editable ? 'proplus.place.coord.none' : 'proplus.place.coord.noneReadOnly';
  if (!a.pickedOnMap && a.coordSource === 'device_gps') return 'proplus.place.coordFromDevice';
  if (!a.editable) return null;
  return a.pickedOnMap ? 'proplus.place.coord.fromMap' : 'proplus.place.coord.set';
}

/** 現在地を取った結果。`ok` なら座標・そうでなければ案内の題と本文の辞書のキー（許可されなかった時と、取れなかった時で題を変える） */
export type LocationOutcome =
  | { kind: 'found'; lat: number; lng: number }
  | { kind: 'failed'; title: MessageKey; body: MessageKey };

export function locationOutcome(r: { status: 'ok'; lat: number; lng: number } | { status: 'denied' | 'unavailable' | 'error' }): LocationOutcome {
  if (r.status === 'ok') return { kind: 'found', lat: r.lat, lng: r.lng };
  return {
    kind: 'failed',
    title: r.status === 'denied' ? 'proplus.ui.location.denied.title' : 'proplus.ui.location.failed.title',
    body: 'proplus.place.locationFailed.body',
  };
}
