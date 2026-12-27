/**
 * PP-07 添付の画面の純粋関数（W-17。React・expo・辞書の値に依らない。`node --test` で検証）。
 * 設計書 §5-2（`Attachment`）・§5-3（添付の追加・削除・掃除）・§5-7（上限）・§6-2/§6-3（権限）・INV-14・INV-17・INV-24。
 *
 * 追加は、**画像**（`expo-image-picker`）・**URL**・**PDF とファイル**（`expo-document-picker`。部品が無い環境では入口を出さない。選ぶ所の判断は `attachments-file-core.ts`）。
 * 画像は、保存の前に小さくする（`attachments-shrink-core.ts`。部品が無い・できない時はそのまま）。上限（`PROPLUS_LIMITS.imageMaxBytes`）を超える画像は断る。
 * 添付の持ち主は、旅行（経路の引数 `owner` が無い）か、予定・メモ・リストの項目（`owner` がある）。持ち主の読み取りと確かめは `attachment-owner-core.ts`。
 * **持ち主を取る関数の引数は省略できない**（省略が旅行の添付にならないように）。
 *
 * 画面の状態（`resolveAttachmentsScreen`・上から順に最初に当たったもの）は、メモの画面と同じ順：`hidden`・`loading`（アクセスより先）・`blocked`
 * （削除の途中も同じ）・`upsell`（中身を出さない）・`ownerNotFound`（付ける先が無い）・`noTrip`・`ready`
 * （H-X25 5-B B3a：経路の引数 `tripId` で旅行を開いた時は、`upsell` の次に旅行の行の読み込み〈`openedGate`：`loading`・`tripNotFound`〉が `noTrip` より先）。`editable`（`full` かつ書ける読み込みの状態）の時だけ追加・削除の操作を出す。
 * **書き込みを止めるのは store の入口**（`apply`・`addAttachmentFile`・`deleteAttachmentFile` の `gate`）で、ここの `editable` は表示を決めるだけ。
 *
 * 数値の上限は `PROPLUS_LIMITS`（`src/config/proplus-limits.ts`）だけから引く。ここに上限の数を書かない（MiB への換算の単位だけ `BYTES_PER_MIB`）。
 * 添付の中身・URL・題名をログへ出さない（このファイルは `console` を使わない）。
 */
import { PROPLUS_LIMITS } from '@/config/proplus-limits';
import type { MessageKey, Params } from '@/i18n';

import { attachmentOwnerKey, countOwnerAttachments, findOwnerRow, ownerListParams, type AttachmentTarget, type ItemOwner, type OwnerRowsState } from './attachment-owner-core';
import { NO_TRIP_MESSAGE_KEY } from './no-trip-guide-core';
import type { ShrinkSource, ShrunkImage } from './attachments-shrink-core';
import type { OpenedTripGate } from './opened-trip-core';
import type { ProPlusAccess } from './proplus-access-core';
import { checkAttachmentLimits, httpsUrlHost, isHttpsUrl, isValidAttachmentRelPath, normalizeHttpsUrl, tripAttachmentBytes } from './proplus-attachments-core';
import type { AddAttachmentRequest, AttachmentResult } from './proplus-engine-core';
import { canApplyProPlusOp, proPlusCapability } from './proplus-permissions-core';
import {
  exceedsMaxChars, isLive, trimmed,
  type Attachment, type AttachmentKind, type AttachmentOwner, type ProPlusBlockedReason, type ProPlusIssue, type ProPlusIssueCode, type ProPlusLoadStatus, type ProPlusStateV2,
} from './proplus-v2-core';

/** バイト → MiB の換算の単位（上限の数ではない。上限は `PROPLUS_LIMITS`） */
export const BYTES_PER_MIB = 1024 * 1024;

export type Translate = (key: MessageKey, params?: Params) => string;

// ─── 画面の状態 ───────────────────────────────────────────────────────────────────

export type AttachmentActions = { add: boolean; delete: boolean };
export const ATTACHMENT_ACTIONS_ALL: AttachmentActions = { add: true, delete: true };
export const ATTACHMENT_ACTIONS_NONE: AttachmentActions = { add: false, delete: false };

export type AttachmentsScreenInput = {
  access: ProPlusAccess;
  loadStatus: ProPlusLoadStatus;
  /** store の `deleteIncomplete`（PX-06 の途中。データを使わず・書かない） */
  deleteIncomplete: boolean;
  /** store の `saveUnknown`（直前の保存の結果が分からない。書き込みを止めている） */
  saveUnknown: boolean;
  /** 一覧に出す旅行（無ければ null）。経路の引数 `tripId` で開いた時は、その旅行（`screenTripId`。形が違えば null）・引数が無ければ使用中の旅行 */
  tripId: number | null;
  /**
   * 経路で開いた旅行の行を読み終えたか（H-X25 5-B。`openedTripView().gate`）。省略＝`ready`（経路で旅行を開いていない。今まで通り）。
   * 追加・詳細の画面（`resolveAttachmentEdit`）は、この欄を**外して**一覧の決めを呼ぶ（追加の時だけ別に見る）
   */
  openedGate?: OpenedTripGate;
  /** 持ち主（`resolveAttachmentTarget` の結果）。省略できない。渡らなければ `ownerNotFound`（旅行の添付にしない） */
  target: AttachmentTarget;
};

export type AttachmentsWriteNotice = 'saveUnknown';
export const ATTACHMENT_WRITE_NOTICE_KEYS: Record<AttachmentsWriteNotice, MessageKey> = { saveUnknown: 'proplus.notes.saveUnknown' };

export type AttachmentsScreenState =
  | { kind: 'hidden' }
  | { kind: 'loading' }
  | { kind: 'blocked'; reason: ProPlusBlockedReason }
  | { kind: 'upsell' }
  /** 経路で開いた旅行が見つからない（形が違う・消えた・読めない。H-X25 5-B）。`noTrip`（使用中の旅行が無い）とは別。使用中の旅行へ落とさない */
  | { kind: 'tripNotFound' }
  /** 付ける先（持ち主）が見つからない：引数が正しくない・消えた・旅行を持たない・`tripId` が無い／合わない。旅行の添付へ落とさない */
  | { kind: 'ownerNotFound' }
  | { kind: 'noTrip'; editable: boolean }
  | { kind: 'ready'; tripId: number; owner: AttachmentOwner; editable: boolean; actions: AttachmentActions; notice: AttachmentsWriteNotice | null };

/** 書ける組か：権限の表（§6-2 の `attachment` の行）と store の入口の組（`canApplyProPlusOp`）の両方を満たし、PX-06 の途中・保存の結果が分からない状態でもない時だけ */
export function canEditAttachments(access: ProPlusAccess, loadStatus: ProPlusLoadStatus, deleteIncomplete: boolean, saveUnknown: boolean): boolean {
  return !deleteIncomplete && !saveUnknown && proPlusCapability(access, 'attachment').edit && canApplyProPlusOp(access, loadStatus);
}

/** 持ち主が、この旅行へ付けてよい物か。渡らない・`ownerNotFound`・旅行の食い違いは null */
function targetOwner(target: AttachmentTarget | undefined, tripId: number | null): AttachmentOwner | null {
  if (target?.kind === 'trip') return { type: 'trip' };
  return target?.kind === 'item' && target.tripId === tripId ? target.owner : null;
}

export function resolveAttachmentsScreen(i: AttachmentsScreenInput): AttachmentsScreenState {
  if (i.access === 'hidden') return { kind: 'hidden' };
  if (i.loadStatus.status === 'loading') return { kind: 'loading' };
  if (i.loadStatus.status === 'blocked') return { kind: 'blocked', reason: i.loadStatus.reason };
  if (i.deleteIncomplete) return { kind: 'blocked', reason: 'read_error' };
  if (i.access === 'upsell') return { kind: 'upsell' };
  // 持ち主は、読み込み・案内の後、旅行より先に見る（読み込みの途中に「見つかりません」を出さない）
  const owner = targetOwner(i.target, i.tripId);
  if (owner === null) return { kind: 'ownerNotFound' };
  // 経路で開いた旅行の行を読んでいる間・見つからない旅行は、使用中の旅行が無い案内（noTrip）より先（形が違う引数は旅行なし〈null〉で来る）
  if (i.openedGate === 'loading') return { kind: 'loading' };
  if (i.openedGate === 'missing') return { kind: 'tripNotFound' };
  if (i.tripId === null) return { kind: 'noTrip', editable: canEditAttachments(i.access, i.loadStatus, i.deleteIncomplete, false) };
  const editable = canEditAttachments(i.access, i.loadStatus, i.deleteIncomplete, i.saveUnknown);
  return { kind: 'ready', tripId: i.tripId, owner, editable, actions: editable ? ATTACHMENT_ACTIONS_ALL : ATTACHMENT_ACTIONS_NONE, notice: i.saveUnknown ? 'saveUnknown' : null };
}

/**
 * 使用中の旅行が無い時の案内の文（H-X28 3-A：「進行中（使用中）の旅行がありません。」）。書ける人にも見るだけの人にも同じ文（旅行を選んだ後に何ができるかは言わない）なので、
 * `editable` は文を変えない（以前は「追加できます」「表示されます」を言い分けていた。署名と呼び出しは残す）。文のキーは `no-trip-guide-core.ts` と同じ
 */
export function attachmentsNoTripMessageKey(_editable: boolean): MessageKey {
  return NO_TRIP_MESSAGE_KEY;
}

/** 追加の画面の種類（画像・URL・PDF とファイル） */
export type AttachmentAddMode = 'image' | 'url' | 'file';

/** 画面の引数（`mode`）から追加の種類を決める。`url` は URL・`file` は部品がある時だけファイル、それ以外（無い・知らない値）は画像 */
export function parseAddMode(param: unknown, filesAvailable = false): AttachmentAddMode {
  if (param === 'file' && filesAvailable) return 'file';
  return param === 'url' ? 'url' : 'image';
}

/** 追加・詳細の画面の状態。`id` を渡した時に添付が無い（削除された・別の端末で消えた）なら、空のフォームにせず `notFound` */
export type AttachmentEditState =
  | { kind: 'hidden' } | { kind: 'loading' } | { kind: 'blocked'; reason: ProPlusBlockedReason } | { kind: 'upsell' } | { kind: 'noTrip' }
  /** 追加の旅行（経路の引数 `tripId` で開いた旅行）が見つからない（形が違う・消えた・読めない。H-X25 5-B）。`noTrip` とは別。使用中の旅行へ落とさない */
  | { kind: 'tripNotFound' }
  /** 追加の付ける先（持ち主）が見つからない。詳細の画面では出ない（添付は `id` で開く） */
  | { kind: 'ownerNotFound' }
  | { kind: 'notFound' }
  /** 見るだけの利用者が追加の画面を直接開いた（ディープリンク）。旅行の有無より先に判定する。フォームを出さず、閲覧のみの案内だけ */
  | { kind: 'denied' }
  /** 書ける人が追加の画面を開いたが、保存の結果が分からない間は書き込みが止まっている。理由の案内だけ */
  | { kind: 'writeBlocked'; notice: AttachmentsWriteNotice }
  /** 追加の入力欄を出す（書ける人）。`editable: false` が付くのは、追加の途中で書けなくなって残した下書きだけ */
  | { kind: 'create'; tripId: number; owner: AttachmentOwner; editable?: false }
  /** 添付の詳細（開く・削除）。`tripId` は添付自身の旅行 */
  | { kind: 'detail'; attachment: Attachment; tripId: number; editable: boolean; actions: AttachmentActions; notice: AttachmentsWriteNotice | null };

/**
 * 追加（`attachmentId === null`）・詳細（`attachmentId` あり）の画面の状態。
 * - 追加：見るだけの人は、旅行の有無・保存の結果が分からない間に依らず `denied`。旅行が要る（無ければ旅行を選ぶ案内）。
 *   H-X25 5-B：経路で開いた旅行の行の読み込み（`openedGate`）は**追加の時だけ**見る（詳細は添付自身の旅行を使う）。順は denied → writeBlocked → ownerNotFound → loading・tripNotFound → noTrip
 *   持ち主（`target`）も追加の時だけ見る（追加は省略できない）。保存に使う持ち主は、返した `owner` だけ
 * - 詳細：添付自身の旅行を使う（旅行が未選択でも開ける）。**生きていない添付（削除済み・無い id）は `notFound`**。
 *   `deleting`：この添付の削除を保存している最中は、削除済みの行も同じ添付として扱い、画面を保つ（失敗した時に理由を出す）
 */
export function resolveAttachmentEdit(
  i: Omit<AttachmentsScreenInput, 'target'> & {
    attachments: readonly Attachment[]; deleting: boolean;
    /** 追加の画面で、もう何か入力した（途中で契約が切れても、フォームを畳まない） */
    keepDraft?: boolean;
  }
    & ({ attachmentId: null; target: AttachmentTarget } | { attachmentId: string; target?: undefined }),
): AttachmentEditState {
  const { openedGate, target, ...rest } = i;
  const base = resolveAttachmentsScreen({ ...rest, target: { kind: 'trip' } });
  // 追加の途中で書けなくなった（契約が切れた・確かめ直し）：入力のあるフォームは、書けない形で残す（予定・場所と同じ）
  if (i.attachmentId === null && i.keepDraft === true && i.tripId !== null && (base.kind === 'upsell' || base.kind === 'noTrip' || base.kind === 'ready')
    && !canEditAttachments(i.access, i.loadStatus, i.deleteIncomplete, false)) {
    const kept = targetOwner(i.target, i.tripId);
    if (kept !== null) return { kind: 'create', tripId: i.tripId, owner: kept, editable: false };
  }
  if (base.kind !== 'noTrip' && base.kind !== 'ready') return base;
  const notice: AttachmentsWriteNotice | null = i.saveUnknown ? 'saveUnknown' : null;
  if (i.attachmentId === null) {
    if (!canEditAttachments(i.access, i.loadStatus, i.deleteIncomplete, false)) return { kind: 'denied' };
    if (notice !== null) return { kind: 'writeBlocked', notice };
    const owner = targetOwner(target, i.tripId);
    if (owner === null) return { kind: 'ownerNotFound' };
    if (openedGate === 'loading') return { kind: 'loading' };
    if (openedGate === 'missing') return { kind: 'tripNotFound' };
    if (i.tripId === null) return { kind: 'noTrip' };
    return { kind: 'create', tripId: i.tripId, owner };
  }
  const editable = canEditAttachments(i.access, i.loadStatus, i.deleteIncomplete, i.saveUnknown);
  const cur = i.attachments.find((a) => a.id === i.attachmentId && (isLive(a) || i.deleting));
  if (!cur) return { kind: 'notFound' };
  return { kind: 'detail', attachment: cur, tripId: cur.tripId, editable, actions: editable ? ATTACHMENT_ACTIONS_ALL : ATTACHMENT_ACTIONS_NONE, notice };
}

/**
 * 追加の画面が使う旅行：開いた時の旅行に固定する（途中で使用中の旅行が変わっても、別の旅行へ保存しない）。まだ決まっていなければ最初に決まった旅行。
 * H-X25 5-B：経路の引数 `tripId`（`route`）があればその旅行が先。定義は `opened-trip-core.ts` の1つ（ここは再 export）
 */
export { pinOpenedTripId } from './opened-trip-core';

/** 開いた添付の旅行が使用中の旅行と違う時の案内（別の旅行の添付を id で直接開いた時。検索から来た時を含む）。同じなら null。名前が引けなければ `name: null` */
export function attachmentOtherTripNotice(args: {
  formTripId: number; activeTripId: number | null; trips: readonly { id: number; name: string }[];
}): { name: string | null } | null {
  if (args.activeTripId === args.formTripId) return null;
  const name = args.trips.find((t) => t.id === args.formTripId)?.name ?? null;
  return { name: name !== null && name.trim() !== '' ? name : null };
}

// ─── 一覧 ──────────────────────────────────────────────────────────────────────────

/** 種類の名前の辞書のキー */
export const ATTACHMENT_KIND_KEYS: Record<AttachmentKind, MessageKey> = {
  image: 'proplus.attachments.kind.image',
  url: 'proplus.attachments.kind.url',
  pdf: 'proplus.attachments.kind.pdf',
  file: 'proplus.attachments.kind.file',
};

/** 持ち主が旅行でない添付の、持ち主の種類の辞書のキー */
export const ATTACHMENT_OWNER_KEYS = {
  event: 'proplus.attachments.owner.event',
  note: 'proplus.attachments.owner.note',
  listItem: 'proplus.attachments.owner.listItem',
} as const satisfies Record<'event' | 'note' | 'listItem', MessageKey>;

export type AttachmentRow = {
  attachment: Attachment;
  kindKey: MessageKey;
  /** URL の添付の、開く先のホスト名（表示用）。URL でない・読めない時は null */
  host: string | null;
  /** ファイルの大きさ（MB を小数1桁に切り上げた文字）。ファイルの添付だけ */
  sizeMb: string | null;
  /** 持ち主の行の補足の辞書のキー（持ち主で絞った一覧・旅行の持ち主の行は null） */
  ownerKey: MessageKey | null;
  /** `ownerKey` の文へ入れる値（持ち主の題名） */
  ownerParams?: Params;
};

/** 持ち主の題名を出す文の辞書のキー */
export const ATTACHMENT_OWNER_OF_KEYS = {
  event: 'proplus.attachments.ownerOf.event',
  note: 'proplus.attachments.ownerOf.note',
  listItem: 'proplus.attachments.ownerOf.listItem',
} as const satisfies Record<ItemOwner['type'], MessageKey>;

/** 持ち主で絞った一覧の題の下の文の辞書のキー */
export const ATTACHMENT_SUBTITLE_KEYS = {
  event: 'proplus.attachments.subtitle.event',
  note: 'proplus.attachments.subtitle.note',
  listItem: 'proplus.attachments.subtitle.listItem',
} as const satisfies Record<ItemOwner['type'], MessageKey>;

/** 持ち主の補足：題名が引ければ題名つきの文、引けなければ種類だけの文。旅行の持ち主は無し */
function ownerLine(owner: AttachmentOwner, state: Partial<OwnerRowsState> | undefined): { ownerKey: MessageKey | null; ownerParams?: Params } {
  if (owner.type === 'trip') return { ownerKey: null };
  const row = state?.events && state.notes && state.listItems ? findOwnerRow(state as OwnerRowsState, owner) : null;
  return row ? { ownerKey: ATTACHMENT_OWNER_OF_KEYS[owner.type], ownerParams: { title: row.title ?? '' } } : { ownerKey: ATTACHMENT_OWNER_KEYS[owner.type] };
}

export function formatMegabytes(bytes: number): string {
  return (Math.ceil((bytes / BYTES_PER_MIB) * 10) / 10).toFixed(1);
}

/**
 * 一覧・詳細に出す URL のホスト名（ポートがあれば `host:port`）。**開く先（`normalizeHttpsUrl` の `href`）の権限部**から取る（出すホスト名＝開く先のホスト名）。
 * 文字列の切り出し（`split('/')` など）や `new URL` の別の解釈では取らない。今の規則に通らない URL（古い保存の値）は null
 */
export function urlHost(url: string | null): string | null {
  return httpsUrlHost(url);
}

/** 持ち主が同じか（旅行の持ち主は、行の旅行は呼ぶ側で見る） */
function sameOwner(a: AttachmentOwner, b: ItemOwner): boolean {
  return a.type !== 'trip' && a.type === b.type && a.id === b.id;
}

/**
 * 旅行の生きている添付を、作った順に。`owner` が旅行なら**持ち主を問わず全部**（持ち主つきの行は補足で持ち主を言う）・
 * 予定などの持ち主なら、その持ち主の行だけ（題の下で持ち主を言うので、行の補足には出さない）
 */
export function buildAttachmentRows(state: Pick<ProPlusStateV2, 'attachments'> & Partial<OwnerRowsState>, tripId: number, owner: AttachmentOwner): AttachmentRow[] {
  return state.attachments
    .filter((a) => isLive(a) && a.tripId === tripId)
    .filter((a) => owner.type === 'trip' || sameOwner(a.owner, owner))
    .sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id.localeCompare(b.id)))
    .map((attachment): AttachmentRow => ({
      attachment,
      kindKey: ATTACHMENT_KIND_KEYS[attachment.kind],
      host: attachment.kind === 'url' ? urlHost(attachment.url) : null,
      sizeMb: attachment.kind !== 'url' && typeof attachment.byteSize === 'number' ? formatMegabytes(attachment.byteSize) : null,
      ...(owner.type === 'trip' ? ownerLine(attachment.owner, state) : { ownerKey: null }),
    }));
}

/** Pro+ のまとめの画面に出す件数：生きている添付の数（全旅行） */
export function countLiveAttachments(state: Pick<ProPlusStateV2, 'attachments'>): number {
  return state.attachments.filter(isLive).length;
}

// ─── 上限（§5-7） ─────────────────────────────────────────────────────────────────

export type AttachmentAddBlock = 'count' | 'total';

export type AttachmentLimitView = {
  /** この持ち主の生きている添付の数（旅行の持ち主なら、この旅行に直接付けた物だけ） */
  count: number;
  /** 持ち主1つあたりの上限（`PROPLUS_LIMITS.attachmentsPerOwner`） */
  max: number;
  /** 追加を断る理由（数の上限・旅行の合計の上限）。追加できるなら null */
  block: AttachmentAddBlock | null;
  /** 1つあたり・旅行の合計の上限（MB の整数。文に入れる） */
  imageMaxMb: number;
  tripMaxMb: number;
  /** URL の長さの上限（コードポイント） */
  urlMax: number;
  /** 断る理由ごとの案内の文のキー（旅行の持ち主と、予定などの持ち主で文が違う） */
  blockKeys: Record<AttachmentAddBlock, MessageKey>;
};

/**
 * この持ち主へ添付を足せるか。**判定は core の `checkAttachmentLimits` と同じ関数**で行う（数の上限＝持ち主あたり・合計＝既に上限に達している）。
 * 大きさが分からない追加の前の見立てで、実際の大きさでの判定（1つの上限・合計を超える）は追加の時に core が行う
 */
export function attachmentLimitView(attachments: readonly Attachment[], tripId: number, owner: AttachmentOwner): AttachmentLimitView {
  const issues = checkAttachmentLimits({ attachments: [...attachments] }, { tripId, owner, kind: 'image', byteSize: 1 });
  const codes = issues.map((i) => i.code);
  const block: AttachmentAddBlock | null = codes.includes('attachment.tooManyForOwner') ? 'count' : codes.includes('attachment.tripTotalTooLarge') ? 'total' : null;
  return {
    count: attachments.filter((a) => isLive(a) && (owner.type === 'trip' ? a.owner.type === 'trip' && a.tripId === tripId : sameOwner(a.owner, owner))).length,
    max: PROPLUS_LIMITS.attachmentsPerOwner,
    block,
    imageMaxMb: Math.floor(PROPLUS_LIMITS.imageMaxBytes / BYTES_PER_MIB),
    tripMaxMb: Math.floor(PROPLUS_LIMITS.attachmentsPerTripMaxBytes / BYTES_PER_MIB),
    urlMax: PROPLUS_LIMITS.attachmentUrlMax,
    blockKeys: owner.type === 'trip' ? ATTACHMENT_BLOCK_KEYS : ATTACHMENT_OWNER_BLOCK_KEYS,
  };
}

export const ATTACHMENT_BLOCK_KEYS: Record<AttachmentAddBlock, MessageKey> = {
  count: 'proplus.attachments.limit.count',
  total: 'proplus.attachments.limit.total',
};

export const ATTACHMENT_OWNER_BLOCK_KEYS: Record<AttachmentAddBlock, MessageKey> = {
  count: 'proplus.attachments.limit.countOwner',
  total: 'proplus.attachments.limit.totalOwner',
};

/** 上限の案内の文に入れる値（辞書の `{max}`・`{maxMb}`） */
export function attachmentBlockParams(view: AttachmentLimitView, block: AttachmentAddBlock): Params {
  return block === 'count' ? { max: view.max } : { maxMb: view.tripMaxMb };
}

export type AttachmentsListView = {
  rows: AttachmentRow[];
  limit: AttachmentLimitView;
  empty: 'invite' | 'plain' | null;
  /** 追加の入口（画像・URL）を出すか：書ける時だけ */
  showAdd: boolean;
  /** 入口は出すが、上限で押せない（理由の案内を出す） */
  addBlock: AttachmentAddBlock | null;
  /** 行ごとの削除を出すか（詳細の画面で出す。一覧では行を押して開く） */
  canDelete: boolean;
  /** 持ち主で絞った一覧の題の下の文。旅行の一覧は null（画面が旅行の名前を出す） */
  subtitle: { key: MessageKey; params: Params } | null;
  /** 見るだけで空の時の本文のキー */
  readOnlyEmptyKey: MessageKey;
};

export function buildAttachmentsListView(args: {
  state: Pick<ProPlusStateV2, 'attachments'> & Partial<OwnerRowsState>; tripId: number; actions: AttachmentActions; owner: AttachmentOwner;
}): AttachmentsListView {
  const { owner } = args;
  const rows = buildAttachmentRows(args.state, args.tripId, owner);
  const limit = attachmentLimitView(args.state.attachments, args.tripId, owner);
  const row = owner.type === 'trip' ? null : findOwnerRow({ events: [], notes: [], listItems: [], ...args.state }, owner);
  return {
    subtitle: owner.type === 'trip' || row === null ? null : { key: ATTACHMENT_SUBTITLE_KEYS[owner.type], params: { title: row.title ?? '' } },
    readOnlyEmptyKey: owner.type === 'trip' ? 'proplus.attachments.empty.readOnly' : 'proplus.attachments.empty.readOnlyOwner',
    rows,
    limit,
    empty: rows.length === 0 ? (args.actions.add ? 'invite' : 'plain') : null,
    showAdd: args.actions.add,
    addBlock: args.actions.add ? limit.block : null,
    canDelete: args.actions.delete,
  };
}

// ─── 失敗の文 ─────────────────────────────────────────────────────────────────────

/** core の issue code → 辞書のキー（`attachment.<名前>` → `proplus.attachments.error.<名前>`）。知らない code は一般の失敗の文 */
export const ATTACHMENT_ISSUE_KEYS = {
  'attachment.notFound': 'proplus.attachments.error.notFound',
  // 保存の時に持ち主が消えていた・旅行が合わない：どちらも同じ「付ける先が見つかりません」
  'attachment.ownerNotFound': 'proplus.attachments.error.ownerNotFound',
  'attachment.ownerTripMismatch': 'proplus.attachments.error.ownerNotFound',
  'attachment.titleRequired': 'proplus.attachments.error.titleRequired',
  'attachment.titleTooLong': 'proplus.attachments.error.titleTooLong',
  'attachment.urlInvalid': 'proplus.attachments.error.urlInvalid',
  'attachment.tooManyForOwner': 'proplus.attachments.error.tooManyForOwner',
  'attachment.fileTooLarge': 'proplus.attachments.error.fileTooLarge',
  'attachment.tripTotalTooLarge': 'proplus.attachments.error.tripTotalTooLarge',
  'attachment.sizeInvalid': 'proplus.attachments.error.sizeInvalid',
} as const satisfies Partial<Record<ProPlusIssueCode, MessageKey>>;

export function attachmentIssueMessage(issue: ProPlusIssue, t: Translate): string {
  if (!Object.hasOwn(ATTACHMENT_ISSUE_KEYS, issue.code)) return t('proplus.error.saveFailed');
  const key = ATTACHMENT_ISSUE_KEYS[issue.code as keyof typeof ATTACHMENT_ISSUE_KEYS];
  const p = issue.params ?? {};
  const params: Record<string, string | number> = { ...p };
  // 大きさの上限は、バイトで持っている数を MB の整数にして文へ入れる
  if (typeof p.maxBytes === 'number') params.maxMb = Math.floor(p.maxBytes / BYTES_PER_MIB);
  if (issue.code === 'attachment.urlInvalid') params.max = PROPLUS_LIMITS.attachmentUrlMax;
  return t(key, params);
}

// ─── 入力（URL の追加） ────────────────────────────────────────────────────────────

export type AttachmentDraft = { title: string; url: string };
export const EMPTY_ATTACHMENT_DRAFT: AttachmentDraft = { title: '', url: '' };

export function charCount(s: string): number {
  return Array.from(s).length;
}

export type AttachmentDraftCheck = {
  issues: ProPlusIssue[];
  canSave: boolean;
  titleRemaining: number;
  titleOver: boolean;
  /** URL が空でないのに https の URL として通らない（長さ超過を含む） */
  urlInvalid: boolean;
};

/** core の `addAttachment` が返す題名・URL の失敗と同じ判定。`mode: 'image'`・`'file'` は題名だけ見る */
export function checkAttachmentDraft(d: AttachmentDraft, mode: AttachmentAddMode): AttachmentDraftCheck {
  const title = trimmed(d.title);
  const issues: ProPlusIssue[] = [];
  const titleOver = exceedsMaxChars(title, PROPLUS_LIMITS.attachmentTitleMax);
  if (title === '') issues.push({ code: 'attachment.titleRequired' });
  else if (titleOver) issues.push({ code: 'attachment.titleTooLong', params: { max: PROPLUS_LIMITS.attachmentTitleMax } });
  const url = trimmed(d.url);
  let urlInvalid = false;
  if (mode === 'url') {
    if (!isHttpsUrl(url)) {
      issues.push({ code: 'attachment.urlInvalid' });
      urlInvalid = url !== '';
    }
  }
  return { issues, canSave: issues.length === 0, titleRemaining: PROPLUS_LIMITS.attachmentTitleMax - charCount(title), titleOver, urlInvalid };
}

/** PDF・ファイル1つの上限（MB の整数。案内の文へ入れる） */
export function attachmentFileMaxMb(): number {
  return Math.floor(PROPLUS_LIMITS.fileMaxBytes / BYTES_PER_MIB);
}

/** 追加の部品の出し分け（画面はこの結果を描くだけ） */
export type AttachmentAddControls = {
  fieldsEditable: boolean;
  showUrlField: boolean;
  /** 追加（URL）・写真を選ぶ（画像）を押せるか：書ける・保存中でない・入力が通る・上限で止まっていない */
  saveEnabled: boolean;
  saveLabel: MessageKey;
  /** ファイルを選ぶ（`mode: 'file'` だけ）を押せるか。題名は選んだ後でも直せるので見ない */
  pickEnabled?: boolean;
};

export function attachmentAddControls(a: {
  mode: AttachmentAddMode; editable: boolean; busy: boolean; draft: AttachmentDraft; block: AttachmentAddBlock | null;
  /** `mode: 'file'`：ファイルを選んである */
  picked?: boolean;
}): AttachmentAddControls {
  const open = a.editable && !a.busy && a.block === null;
  return {
    fieldsEditable: a.editable,
    showUrlField: a.mode === 'url',
    saveEnabled: open && (a.mode !== 'file' || a.picked === true) && checkAttachmentDraft(a.draft, a.mode).canSave,
    saveLabel: a.mode === 'image' ? 'proplus.attachments.image.pick' : 'proplus.ui.add',
    ...(a.mode === 'file' ? { pickEnabled: open } : {}),
  };
}

/** 下書きが同じか（追加の画面で「何も打っていない」かを比べる） */
export function sameAttachmentDraft(a: AttachmentDraft, b: AttachmentDraft): boolean {
  return a.title === b.title && a.url === b.url;
}

/** 下書きを変える（入力は全部これを通る）。触れない時は変えない */
export function applyAttachmentPatch(draft: AttachmentDraft, patch: Partial<AttachmentDraft>, fieldsEditable: boolean): AttachmentDraft {
  return fieldsEditable ? { ...draft, ...patch } : draft;
}

// ─── 詳細（開く・削除） ────────────────────────────────────────────────────────────

export type AttachmentDetailView = {
  attachment: Attachment;
  kindKey: MessageKey;
  /** 外のアプリで開く URL＝`href`（種類が URL で、今の規則に通る時だけ）。それ以外は null */
  openUrl: string | null;
  /** 種類が URL の時に画面へ出す文字（通る時は `openUrl`＝開く値そのもの・通らない古い値は保存してある文字のまま）。URL でない時は null */
  urlText: string | null;
  /** 種類が URL なのに、今の規則に通らず開けない（古い保存の値）。画面は理由を出し、開くボタンを出さない */
  openRefused: boolean;
  /** アプリの中で見せる画像（種類が画像で、相対パスの検査を通る時だけ）の相対パス */
  imageRelPath: string | null;
  /** 共有の窓で開くファイル（種類が PDF・ファイルで、相対パスの検査を通る時だけ）の相対パス。アプリの中では描かない */
  fileRelPath: string | null;
  sizeMb: string | null;
  ownerKey: MessageKey | null;
  ownerParams?: Params;
  canDelete: boolean;
};

/** `owners`：持ち主の題名を引く行（検索から来た人にも、どの予定・メモ・項目の添付かが分かるように） */
export function buildAttachmentDetail(attachment: Attachment, actions: AttachmentActions, owners?: { state: OwnerRowsState }): AttachmentDetailView {
  const openUrl = attachment.kind === 'url' ? normalizeHttpsUrl(attachment.url) : null;
  return {
    attachment,
    kindKey: ATTACHMENT_KIND_KEYS[attachment.kind],
    openUrl,
    urlText: attachment.kind !== 'url' ? null : openUrl ?? (typeof attachment.url === 'string' ? attachment.url : null),
    openRefused: attachment.kind === 'url' && openUrl === null,
    imageRelPath: attachment.kind === 'image' && isValidAttachmentRelPath(attachment.relPath) ? attachment.relPath : null,
    fileRelPath: (attachment.kind === 'pdf' || attachment.kind === 'file') && isValidAttachmentRelPath(attachment.relPath) ? attachment.relPath : null,
    sizeMb: attachment.kind !== 'url' && typeof attachment.byteSize === 'number' ? formatMegabytes(attachment.byteSize) : null,
    ...ownerLine(attachment.owner, owners?.state),
    canDelete: actions.delete,
  };
}

/** 削除の確認の文のキー：この添付に付いた添付はない（添付は子を持たない）ので1種類 */
export const ATTACHMENT_DELETE_KEYS = {
  title: 'proplus.attachments.delete.title',
  body: 'proplus.attachments.delete.body',
  button: 'proplus.attachments.delete.button',
} as const satisfies Record<string, MessageKey>;

// ─── 外のアプリで URL を開く ───────────────────────────────────────────────────────

export type OpenUrlDeps = { canOpen: (url: string) => Promise<boolean>; open: (url: string) => Promise<void> };
export type OpenUrlOutcome = 'opened' | 'invalid' | 'unavailable' | 'failed';

/**
 * https の URL を外のアプリ（ブラウザー）で開く。**今の規則（`normalizeHttpsUrl`）に通らないものは開かない**（`javascript:`・`mailto:`・`file:`・`http:`・userinfo・ASCII でないホストなど。
 * 保存してある値でも、開く直前にもう一度検べる）。**開くのは検べた後の `href`**（保存した値と同じ）。開けない・失敗は結果で返し、投げない。URL・結果をログへ出さない
 */
export async function openHttpsUrl(deps: OpenUrlDeps, url: unknown): Promise<OpenUrlOutcome> {
  const href = normalizeHttpsUrl(url);
  if (href === null) return 'invalid';
  try {
    if (!(await deps.canOpen(href))) return 'unavailable';
    await deps.open(href);
    return 'opened';
  } catch {
    return 'failed';
  }
}

export const OPEN_URL_ERROR_KEYS: Record<Exclude<OpenUrlOutcome, 'opened'>, MessageKey> = {
  invalid: 'proplus.attachments.error.urlInvalid',
  unavailable: 'proplus.attachments.error.openFailed',
  failed: 'proplus.attachments.error.openFailed',
};

/** 開いた結果の、利用者に見せる文（開けた時は null＝何も出さない）。`invalid` の文には URL の長さの上限を入れる */
export function openOutcomeMessage(outcome: OpenUrlOutcome, t: Translate): string | null {
  if (outcome === 'opened') return null;
  return t(OPEN_URL_ERROR_KEYS[outcome], { max: PROPLUS_LIMITS.attachmentUrlMax });
}

// ─── 画像の追加（選ぶ → 置く → 行を足す） ───────────────────────────────────────────

/** `expo-image-picker` の結果のうち、使う欄だけ（型は緩く受け、ここで検べる） */
export type PickedImageAsset = { uri?: unknown; mimeType?: unknown; fileName?: unknown; fileSize?: unknown; width?: unknown; height?: unknown };
export type PickImageResult = { canceled?: unknown; assets?: readonly PickedImageAsset[] | null };

const IMAGE_EXT_BY_MIME: Readonly<Record<string, string>> = {
  'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/png': 'png', 'image/heic': 'heic', 'image/heif': 'heif', 'image/gif': 'gif', 'image/webp': 'webp',
};
const IMAGE_EXTS: readonly string[] = ['jpg', 'jpeg', 'png', 'heic', 'heif', 'gif', 'webp'];

/** 画像の拡張子：MIME から（表にあるもの）、無ければファイル名の拡張子（許す一覧にあるもの）。決まらなければ null */
export function imageExtension(mimeType: unknown, fileName: unknown): { ext: string; mime: string | null } | null {
  if (typeof mimeType === 'string' && mimeType !== '') {
    const m = mimeType.toLowerCase();
    if (Object.hasOwn(IMAGE_EXT_BY_MIME, m)) return { ext: IMAGE_EXT_BY_MIME[m], mime: m };
    return null; // 画像でない・知らない形式（MIME が分かっているのに表に無いものは断る）
  }
  if (typeof fileName === 'string') {
    const dot = fileName.lastIndexOf('.');
    const e = dot >= 0 ? fileName.slice(dot + 1).toLowerCase() : '';
    if (IMAGE_EXTS.includes(e)) return { ext: e, mime: null };
  }
  return null;
}

export type ImageAddPlan =
  | { kind: 'canceled' }
  | { kind: 'invalid'; messageKey: MessageKey }
  | { kind: 'add'; request: AddAttachmentRequest };

/** 選んだ結果から、追加の依頼を作る。選ばなかった（取り消し）は `canceled`。使える画像でなければ `invalid`。依頼は元の画像のまま（小さくするのは `runImageAdd`） */
export function planImageAdd(picked: PickImageResult, args: { tripId: number; owner: AttachmentOwner; title: string }): ImageAddPlan {
  if (picked.canceled === true) return { kind: 'canceled' };
  const asset = Array.isArray(picked.assets) ? picked.assets[0] : undefined;
  if (!asset || typeof asset.uri !== 'string' || asset.uri === '') return { kind: 'invalid', messageKey: 'proplus.attachments.error.pickFailed' };
  const ext = imageExtension(asset.mimeType, asset.fileName);
  if (ext === null) return { kind: 'invalid', messageKey: 'proplus.attachments.error.unsupportedImage' };
  const size = typeof asset.fileSize === 'number' && Number.isInteger(asset.fileSize) && asset.fileSize > 0 ? asset.fileSize : null;
  return {
    kind: 'add',
    request: { kind: 'image', tripId: args.tripId, owner: args.owner, title: args.title, sourceUri: asset.uri, ext: ext.ext, mime: ext.mime, byteSize: size },
  };
}

/** 流れ（`runApplyFlow`）が読む結果。`stay`：成功だが画面に残る（選ぶのを取り消した） */
export type ImageAddResult = { ok: boolean; errors?: string[]; stay?: true };

export type ImageAddDeps = {
  /** 画像を選ぶ（`ImagePicker.launchImageLibraryAsync`）。投げたら失敗として扱う */
  pick: () => Promise<PickImageResult>;
  /** store の `addAttachmentFile` */
  add: (request: AddAttachmentRequest) => Promise<AttachmentResult>;
  /** 写真を小さくする（部品が在る時だけ渡す）。そのまま使う時は null。投げない（`shrinkImage`） */
  shrink?: (source: ShrinkSource) => Promise<ShrunkImage | null>;
  /** 追加を試みた後に 1 回。`sourceUri` は選んだ・撮った元の写し、`added` は足せたか。投げない */
  settled?: (picked: PickImageResult, sourceUri: string, added: boolean) => void | Promise<void>;
};

/** 撮ったのに足せなかった 1 枚（画面に居る間だけ持つ）。`key` は撮った時の旅行と持ち主 */
export type KeptShot = { picked: PickImageResult; key: string };

export function keptShotKey(tripId: number, owner: AttachmentOwner): string {
  return `${tripId}:${attachmentOwnerKey(owner)}`;
}

/** 旅行の合計の残りが少なく、撮っても入らないかもしれない時の文（カメラを開かない）。そうでなければ null。写真を選ぶ方には使わない */
export function cameraSpaceMessage(attachments: readonly Attachment[], tripId: number, t: Translate): string | null {
  const free = PROPLUS_LIMITS.attachmentsPerTripMaxBytes - tripAttachmentBytes(attachments, tripId);
  if (free >= PROPLUS_LIMITS.cameraMinFreeBytes) return null;
  return t('proplus.attachments.image.cameraSpace', { maxMb: Math.floor(PROPLUS_LIMITS.attachmentsPerTripMaxBytes / BYTES_PER_MIB) });
}

/** 撮った 1 枚を持っている画面か（写真の追加で、撮った時と同じ旅行と持ち主）。真の間は、書けなくなってもフォームを畳まない */
export function holdsShot(keptKey: string | null, mode: AttachmentAddMode, tripId: number | null, target: AttachmentTarget): boolean {
  if (keptKey === null || mode !== 'image' || tripId === null || target.kind === 'ownerNotFound') return false;
  return keptKey === keptShotKey(tripId, target.kind === 'item' ? target.owner : { type: 'trip' });
}

/** カメラの道具（`ImagePicker` の許可と撮影・断られた時の案内） */
export type CameraPickDeps = {
  request: () => Promise<{ granted: boolean; canAskAgain: boolean }>;
  launch: () => Promise<PickImageResult>;
  onDenied: (canAskAgain: boolean) => void;
};

/**
 * 撮って追加する時の `runImageAdd` の `pick`。許可を断られたら案内だけ出して「取り消し」と同じ形を返す（失敗の文を重ねない）。
 * 撮った結果の `fileSize` は渡さない：Android の部品は圧縮する前の元の大きさを返すので、上限は置いたファイルを engine が測って見る
 */
export async function pickFromCamera(deps: CameraPickDeps): Promise<PickImageResult> {
  const permission = await deps.request();
  if (!permission.granted) {
    deps.onDenied(permission.canAskAgain);
    return { canceled: true, assets: null };
  }
  const shot = await deps.launch();
  return { canceled: shot.canceled, assets: shot.assets?.map((a) => ({ uri: a.uri, mimeType: a.mimeType, fileName: a.fileName, width: a.width, height: a.height })) };
}

/**
 * 画像の追加の一連：題名を確かめる（通らなければ選ばない）→ 選ぶ → 依頼を作る → 小さくする → 追加（上限の判定・置く・行を足して保存は engine）。
 * 失敗の理由は、core の `issues` があればそれを辞書の文にして返す。選ぶのを取り消したら `{ ok: true, stay: true }`（画面に残る・何も保存しない）
 */
export async function runImageAdd(deps: ImageAddDeps, args: { tripId: number; owner: AttachmentOwner; title: string }, t: Translate): Promise<ImageAddResult> {
  const check = checkAttachmentDraft({ title: args.title, url: '' }, 'image');
  if (!check.canSave) return { ok: false, errors: check.issues.map((i) => attachmentIssueMessage(i, t)) };
  let picked: PickImageResult;
  try {
    picked = await deps.pick();
  } catch {
    return { ok: false, errors: [t('proplus.attachments.error.pickFailed')] };
  }
  const plan = planImageAdd(picked, { tripId: args.tripId, owner: args.owner, title: trimmed(args.title) });
  if (plan.kind === 'canceled') return { ok: true, stay: true };
  if (plan.kind === 'invalid') return { ok: false, errors: [t(plan.messageKey)] };
  let request = plan.request;
  // 選んだ・撮った元の写し（小さくすると `request` は作った写しに替わる）
  const original = request.kind === 'url' ? '' : request.sourceUri;
  let shrunk: ShrunkImage | null = null;
  if (deps.shrink && request.kind === 'image') {
    const asset = picked.assets?.[0];
    shrunk = await deps.shrink({ uri: request.sourceUri, ext: request.ext, byteSize: request.byteSize ?? null, width: asset?.width, height: asset?.height });
    // 小さくした後の大きさは、engine が置いたファイルを測る（元の申告では断らない）
    if (shrunk !== null) request = { ...request, sourceUri: shrunk.sourceUri, ext: shrunk.ext, mime: shrunk.mime, byteSize: null };
  }
  let result: AttachmentResult;
  try {
    result = await deps.add(request);
  } catch {
    await deps.settled?.(picked, original, false);
    return { ok: false, errors: [t('proplus.error.saveFailed')] };
  } finally {
    // 写しは、保存できてもできなくても消す（`discard` は投げない）
    await shrunk?.discard();
  }
  await deps.settled?.(picked, original, result.ok);
  if (result.ok) return { ok: true };
  const lines = result.issues && result.issues.length > 0 ? result.issues.map((i) => attachmentIssueMessage(i, t)) : result.errors;
  return { ok: false, errors: lines };
}

/** 持ち主の編集画面に出す物。出さない／保存した後に付けられるの案内／入口（件数と一覧への引数） */
export type AttachmentEntryView =
  | { kind: 'none' }
  | { kind: 'saveFirst' }
  | { kind: 'entry'; count: number; params: { tripId: string; owner: string } };

/**
 * PP-07：編集画面の入口の出し分け（設計 §1・§2）。`ownerId` が null は追加の画面（書ける人にだけ案内。日常の買い物には出さない）。
 * 編集の画面は、書ける人には 0 件でも出し、見るだけの人には 1 件以上の時だけ。消えた持ち主・日常の買い物には出さない
 */
export function attachmentEntryView(args: {
  access: ProPlusAccess; loadStatus: ProPlusLoadStatus; deleteIncomplete: boolean; saveUnknown: boolean;
  state: OwnerRowsState & Pick<ProPlusStateV2, 'attachments'>;
  ownerType: ItemOwner['type']; ownerId: string | null; daily: boolean;
}): AttachmentEntryView {
  const editable = canEditAttachments(args.access, args.loadStatus, args.deleteIncomplete, args.saveUnknown);
  if (args.ownerId === null) return editable && !args.daily ? { kind: 'saveFirst' } : { kind: 'none' };
  if (!proPlusCapability(args.access, 'attachment').view) return { kind: 'none' };
  const owner: ItemOwner = { type: args.ownerType, id: args.ownerId };
  const params = ownerListParams(args.state, owner);
  const count = countOwnerAttachments(args.state.attachments, owner);
  if (params === null || (count === 0 && !editable)) return { kind: 'none' };
  return { kind: 'entry', count, params };
}
