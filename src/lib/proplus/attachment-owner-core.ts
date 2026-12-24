/**
 * PP-07 予定・メモ・リストの項目を持ち主にする添付の、経路の引数 `owner` の読み取りと持ち主の確かめ（純粋関数。設計 `design/pp07-owner-attachments-design-2026-12.md` §6）。
 *
 * **別の物に付けない**のが一番の決まり：引数の形が違う・持ち主が消えた・旅行を持たない（日常の買い物）・`tripId` が無い・持ち主の旅行と `tripId` が違う時は、
 * 全部 `ownerNotFound`（「付ける先が見つかりません」）。旅行の添付（`{ type: 'trip' }`）へ落とすのは、引数 `owner` が**無い**時だけ。
 */
import type { MessageKey } from '@/i18n';
import { routeTripParams, type RouteTripId } from './opened-trip-core';
import { isLive, type Attachment, type AttachmentOwner, type ProPlusStateV2 } from './proplus-v2-core';

export type ItemOwner = Exclude<AttachmentOwner, { type: 'trip' }>;

/** 持ち主を確かめるのに使う欄 */
export type OwnerRowsState = Pick<ProPlusStateV2, 'events' | 'notes' | 'listItems'>;

/** 経路の引数 `owner` の読み取り結果：無い／正しい／正しくない の3通りだけ */
export type RouteOwner = { kind: 'none' } | { kind: 'owner'; owner: ItemOwner } | { kind: 'invalid' };

const ROUTE_OWNER_PATTERN = /^(event|note|listItem):([A-Za-z0-9_-]{1,64})$/;

/** `undefined`（引数が無い）だけが `none`。それ以外は、`<種類>:<id>` の文字でなければ `invalid`（配列・空・知らない種類・長すぎ） */
export function parseRouteOwner(raw: unknown): RouteOwner {
  if (raw === undefined) return { kind: 'none' };
  const m = typeof raw === 'string' ? ROUTE_OWNER_PATTERN.exec(raw) : null;
  if (!m) return { kind: 'invalid' };
  return { kind: 'owner', owner: { type: m[1] as ItemOwner['type'], id: m[2] } };
}

/** 持ち主を表す文字（経路の引数の値・画面の `key`） */
export function attachmentOwnerKey(owner: AttachmentOwner): string {
  return owner.type === 'trip' ? 'trip' : `${owner.type}:${owner.id}`;
}

/** 生きている持ち主の行（旅行と題名）。無い・削除済みは null。日常の買い物は `tripId: null` */
export function findOwnerRow(state: OwnerRowsState, owner: ItemOwner): { tripId: number | null; title: string } | null {
  const rows: readonly { id: string; tripId: number | null; title: string; deletedAt: string | null }[] =
    owner.type === 'event' ? state.events : owner.type === 'note' ? state.notes : owner.type === 'listItem' ? state.listItems : [];
  const row = rows.find((r) => r.id === owner.id && isLive(r));
  return row ? { tripId: row.tripId, title: row.title } : null;
}

/** 添付の一覧・追加の画面が相手にする持ち主 */
export type AttachmentTarget =
  | { kind: 'trip' }
  | { kind: 'item'; owner: ItemOwner; tripId: number; title: string }
  | { kind: 'ownerNotFound' };

/**
 * 経路の引数から持ち主を決める。**`route`（経路の `tripId` の読み取り結果）そのものを見る**：使用中の旅行で補った id は使わない（`tripId` の無い持ち主は断る）。
 */
export function resolveAttachmentTarget(args: { state: OwnerRowsState; route: RouteTripId; ownerRoute: RouteOwner }): AttachmentTarget {
  const { state, route, ownerRoute } = args;
  if (ownerRoute.kind === 'none') return { kind: 'trip' };
  if (ownerRoute.kind !== 'owner' || route.kind !== 'id') return { kind: 'ownerNotFound' };
  const row = findOwnerRow(state, ownerRoute.owner);
  if (!row || row.tripId === null || row.tripId !== route.id) return { kind: 'ownerNotFound' };
  return { kind: 'item', owner: ownerRoute.owner, tripId: row.tripId, title: row.title };
}

/**
 * 一覧から追加の画面へ行く引数。持ち主が無ければ `routeAddParams` と同じ（`owner` の欄を作らない）。
 * 正しくない持ち主は**欄を省かず**、読むと `invalid` になる値を残す（省くと旅行の添付の追加になる）
 */
export function ownerAddParams<T extends Record<string, string>>(route: RouteTripId, ownerRoute: RouteOwner, base: T): T & { tripId?: string; owner?: string } {
  const out: T & { tripId?: string; owner?: string } = route.kind === 'id' ? { ...base, tripId: String(route.id) } : { ...base };
  if (ownerRoute.kind === 'none') return out;
  return { ...out, owner: ownerRoute.kind === 'owner' ? attachmentOwnerKey(ownerRoute.owner) : '' };
}

/** 持ち主の編集画面の入口が、添付の一覧へ渡す引数。旅行は持ち主の行から引く。消えた持ち主・日常の買い物は null（入口を出さない） */
export function ownerListParams(state: OwnerRowsState, owner: ItemOwner): { tripId: string; owner: string } | null {
  const row = findOwnerRow(state, owner);
  return row && row.tripId !== null ? { tripId: String(row.tripId), owner: attachmentOwnerKey(owner) } : null;
}

/** 持ち主1つに付いた、生きている添付の数（入口と一覧の行の「n件」） */
export function countOwnerAttachments(attachments: readonly Attachment[], owner: ItemOwner): number {
  return attachments.filter((a) => isLive(a) && a.owner.type !== 'trip' && a.owner.type === owner.type && a.owner.id === owner.id).length;
}

/**
 * 追加の画面の戻り先の引数（一覧を経ずに直接開かれた時）。持ち主が無ければ今まで通り（`routeTripParams`）・持ち主が在ればその持ち主の一覧。
 * 正しくない持ち主も旅行の一覧へ落とさない（`ownerAddParams` と同じ形）
 */
export function ownerFallbackParams(route: RouteTripId, ownerRoute: RouteOwner): { tripId?: string; owner?: string } | undefined {
  return ownerRoute.kind === 'none' ? routeTripParams(route) : ownerAddParams(route, ownerRoute, {});
}

/** 一覧の行の印（「添付n件」）。0 件は null（行は今と 1 文字も変えない） */
export function attachmentRowPart(attachments: readonly Attachment[], owner: ItemOwner): { key: MessageKey; params: { count: number } } | null {
  const count = countOwnerAttachments(attachments, owner);
  return count > 0 ? { key: 'proplus.attachments.row.count', params: { count } } : null;
}

/** 予定の削除の確認の本文。数えるのは、その予定が持ち主の添付だけ（結び付いたメモの添付は残るので数えない）。0 件は今の文 */
export function eventDeleteMessage(attachments: readonly Attachment[], eventId: string): { key: MessageKey; params?: { count: number } } {
  const count = countOwnerAttachments(attachments, { type: 'event', id: eventId });
  return count > 0 ? { key: 'proplus.event.delete.bodyAttachments', params: { count } } : { key: 'proplus.event.delete.body' };
}

/** 写せる元の旅行の持ち物（写される物）のどれかに添付が在るか（写す画面の「添付は写りません」を出すか） */
export function copySourcesHaveAttachments(args: {
  state: Pick<ProPlusStateV2, 'listItems' | 'attachments'>;
  sources: readonly { tripId: number }[];
}): boolean {
  const { state } = args;
  const from = new Set(args.sources.map((s) => s.tripId));
  return state.listItems.some(
    (i) => isLive(i) && i.listKind === 'packing' && i.tripId !== null && from.has(i.tripId) && countOwnerAttachments(state.attachments, { type: 'listItem', id: i.id }) > 0,
  );
}
