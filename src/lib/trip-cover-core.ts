/**
 * 旅行の表紙の下書きと、選ぶ・保存する流れ（純粋な部品。道具は引数で受け取る。`design/trip-cover-design-2027-01.md` §2）。
 *
 * 選んだ写真は、「保存」を押すまでキャッシュの写しのまま持つ（やめた時に `photos/` へ何も残さない）。
 */
import { PROPLUS_LIMITS } from '@/config/proplus-limits';
import { tripCoverOf, type CoverPlacement, type TripCover, type TripCoverFields } from '@/config/trip-cover';
import { BYTES_PER_MIB, imageExtension, type PickImageResult } from '@/lib/proplus/attachments-screen-core';
import type { planImageShrink, ShrinkSource, ShrunkImage } from '@/lib/proplus/attachments-shrink-core';

/** `saved`：旅行の行にある写真。`picked`：選んだばかりの写し（まだ `photos/` に無い） */
export type CoverSource = { kind: 'saved'; photo: string } | { kind: 'picked'; uri: string; ext: string };
export type CoverDraft = CoverPlacement & { source: CoverSource };

/** 保存してある表紙を下書きにする（無ければ null） */
export function coverDraftOf(trip: TripCoverFields | null | undefined): CoverDraft | null {
  const cover = tripCoverOf(trip);
  return cover === null ? null : { source: { kind: 'saved', photo: cover.photo }, x: cover.x, y: cover.y, scale: cover.scale };
}

const sourceKey = (source: CoverSource): string => (source.kind === 'saved' ? `saved:${source.photo}` : `picked:${source.uri}`);

/** 2 つの下書きが同じ物か（同じなら、保存で何も書かない） */
export function sameCoverDraft(a: CoverDraft | null, b: CoverDraft | null): boolean {
  if (a === null || b === null) return a === b;
  return sourceKey(a.source) === sourceKey(b.source) && a.x === b.x && a.y === b.y && a.scale === b.scale;
}

// ─── 縮め方 ────────────────────────────────────────────────

/** 表紙は枠を埋めて切るので、短い辺にもこれくらいの画素を残す */
const COVER_SHORT_EDGE = 1200;
/** それでも長辺はこれまで（とても細長い写真を元の大きさで持たない） */
const COVER_LONG_EDGE_MAX = 4096;

/** 表紙の写真の縮め方（添付の `planImageShrink` と違い、細長くても必ず縮める）。そのまま使うなら null */
export const planCoverShrink: typeof planImageShrink = (ext, byteSize, { width, height }) => {
  const e = ext.toLowerCase();
  const source = e === 'jpg' || e === 'jpeg' ? 'jpeg' : e === 'heic' || e === 'heif' ? 'heic' : e === 'png' ? 'png' : null;
  if (source === null || width * height > PROPLUS_LIMITS.imageShrinkMaxInputPixels) return null;
  const long = Math.max(width, height);
  const short = Math.min(width, height);
  const edge = Math.max(PROPLUS_LIMITS.imageShrinkMaxEdge, Math.min(COVER_LONG_EDGE_MAX, Math.round((long * COVER_SHORT_EDGE) / short)));
  const large = long > edge;
  const over = byteSize !== null && byteSize > PROPLUS_LIMITS.imageMaxBytes;
  if (!large && (source === 'png' || (source === 'jpeg' && !over))) return null;
  const other = Math.max(1, Math.round((short * edge) / long));
  const size = !large ? null : width >= height ? { width: edge, height: other } : { width: other, height: edge };
  return { format: source === 'png' ? 'png' : 'jpeg', size };
};

// ─── 選ぶ ────────────────────────────────────────────────

export type CoverPickDeps = {
  /** 写真を 1 枚選ぶ（編集なし） */
  pick: () => Promise<PickImageResult>;
  /** 小さくする（部品が無い・要らない時は null。投げない） */
  shrink: (source: ShrinkSource) => Promise<ShrunkImage | null>;
  size: (uri: string) => Promise<number | null>;
  /** 選ぶ部品が作った写しを消す（使わない時だけ呼ぶ。投げない） */
  dropCopy: (uri: string) => Promise<void>;
};
export type CoverPickError =
  | { key: 'proplus.attachments.error.pickFailed' | 'proplus.attachments.error.unsupportedImage' }
  | { key: 'proplus.attachments.error.fileTooLarge'; maxMb: number };
export type CoverPickOutcome = { kind: 'canceled' } | { kind: 'failed'; error: CoverPickError } | { kind: 'picked'; uri: string; ext: string };

/**
 * 1 枚選んで小さくする。小さくしなかった時は、選んだ写しそのものを使う（呼び手は消さない）。使わない写しはここで消す。
 * 小さくした後も 1 枚の上限を超える物は断る。写真の縦横は返さない（選ぶ画面の申告は、向きを直す前の事がある）。
 */
export async function pickCoverPhoto(deps: CoverPickDeps): Promise<CoverPickOutcome> {
  const unreadable: CoverPickOutcome = { kind: 'failed', error: { key: 'proplus.attachments.error.pickFailed' } };
  let original: string | null = null;
  let used: string | null = null;
  try {
    const picked = await deps.pick();
    if (picked.canceled === true) return { kind: 'canceled' };
    const asset = picked.assets?.[0];
    if (!asset || typeof asset.uri !== 'string' || asset.uri === '') return unreadable;
    original = asset.uri;
    const type = imageExtension(asset.mimeType, asset.fileName);
    if (type === null) return { kind: 'failed', error: { key: 'proplus.attachments.error.unsupportedImage' } };
    // 大きすぎる写真は、縮めるために開くだけでも落ち得る
    if (Number(asset.width) * Number(asset.height) > PROPLUS_LIMITS.imageShrinkMaxInputPixels) return unreadable;
    const reported = typeof asset.fileSize === 'number' && asset.fileSize > 0 ? asset.fileSize : null;
    const shrunk = await deps.shrink({ uri: asset.uri, ext: type.ext, byteSize: reported, width: asset.width, height: asset.height });
    const photo = shrunk === null ? { uri: asset.uri, ext: type.ext } : { uri: shrunk.sourceUri, ext: shrunk.ext };
    const size = (await deps.size(photo.uri)) ?? (shrunk === null ? reported : null);
    if (size !== null && size > PROPLUS_LIMITS.imageMaxBytes) {
      await shrunk?.discard();
      return { kind: 'failed', error: { key: 'proplus.attachments.error.fileTooLarge', maxMb: Math.floor(PROPLUS_LIMITS.imageMaxBytes / BYTES_PER_MIB) } };
    }
    used = photo.uri;
    return { kind: 'picked', ...photo };
  } catch {
    return unreadable;
  } finally {
    if (original !== null && used !== original) await deps.dropCopy(original);
  }
}

// ─── 保存する ────────────────────────────────────────────────

export type SaveCoverDeps = {
  /** 今の表紙の写真の名前（DB から） */
  readPhoto: (tripId: number) => Promise<string | null>;
  /** 写しを `photos/<name>` へ置き、`cover_photo` に書く値を返す */
  store: (sourceUri: string, name: string) => Promise<string>;
  write: (tripId: number, cover: TripCover | null) => Promise<boolean>;
  /** `photos/` の中の 1 枚を、記録も旅行の表紙も使っていない時だけ消す。投げない */
  discard: (photo: string) => Promise<unknown>;
  newName: (ext: string) => string;
};
/** `draft`：書けた後の下書き（次に保存しても、同じ写真を写し直さない） */
export type SaveCoverResult = { ok: true; draft: CoverDraft | null } | { ok: false };

/** 表紙の写真のファイル名。記録の写真と違う名前にする */
export function newCoverPhotoName(ext: string, now: number, random: number): string {
  return `trip-cover-${now}-${Math.floor(random * 1e9).toString(36)}.${ext.toLowerCase()}`;
}

/**
 * 表紙を保存する：写す → DB に書く → 使わなくなった写真を片付ける。投げない。
 * DB の書き込みは、書けた後に投げる事がある。成否で決めずに、前の写真と新しい写しの両方を「使っていない時だけ消す」口へ通す。
 */
export async function saveTripCover(deps: SaveCoverDeps, tripId: number, draft: CoverDraft | null): Promise<SaveCoverResult> {
  const leftovers = new Set<string>();
  let result: SaveCoverResult = { ok: false };
  try {
    const previous = await deps.readPhoto(tripId);
    // 下書きの元の写真が、今の表紙ではない（ほかで替わった）：書くと、片付いたファイルを指し、今の表紙も消える
    if (draft?.source.kind === 'saved' && draft.source.photo !== previous) return result;
    if (previous !== null) leftovers.add(previous);
    let photo: string | null = null;
    if (draft?.source.kind === 'saved') photo = draft.source.photo;
    if (draft?.source.kind === 'picked') {
      const name = deps.newName(draft.source.ext);
      leftovers.add(name); // 写す途中で止まった物も片付ける
      photo = await deps.store(draft.source.uri, name);
    }
    const placement = draft === null ? null : { x: draft.x, y: draft.y, scale: draft.scale };
    const cover = photo === null || placement === null ? null : { photo, ...placement };
    if (await deps.write(tripId, cover)) {
      result = { ok: true, draft: cover === null ? null : { source: { kind: 'saved', photo: cover.photo }, x: cover.x, y: cover.y, scale: cover.scale } };
    }
  } catch (error) {
    console.warn('[trip cover save]', error);
  }
  for (const photo of leftovers) await deps.discard(photo);
  return result;
}
