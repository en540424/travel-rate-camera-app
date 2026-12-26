/**
 * Pro+ のデータの「操作の列」（読み込み・入口の権限の検査・保存・添付・掃除・PX-06・PX-07）。Zustand・React・expo に依らない（`stores/proplus-store.ts` が包む）。
 * 設計書 §5-3（読み込みの表・保存・添付・掃除・PX-06・W-13 が守ること）・§6-3・INV-14・INV-17・INV-23・INV-24・§7-6（J-6・J-7）。
 *
 * ■ 守ること
 * - **全部の書き込みを1本の列（`queue`）で順番に流す**（連打しても保存が重ならない・PX-06 の途中に保存が割り込まない）。権限・読み込みの状態の検査は
 *   **列で順番が来た時に**行う（要求を出した時の値で通さない）
 * - **入口の検査（INV-24）**：`apply`・`reconcileAllRecords`・添付の追加と削除は、`canApplyProPlusOp(access, loadStatus)`（`full` × `ok`・`empty`）の時だけ。
 *   それ以外は操作（`op`）を呼ばず、保存のファイルに触れず、理由を返す（`blocked`・読み込み中は `proplus.error.notLoaded`・権限は `proplus.error.readOnly`）
 * - **`blocked`・読み込み中は何も書かない・消さない**（掃除・Watch の取り込み・全部の書き込み。INV-23）。PX-06 は明示の操作だけ（`canDeleteAllProPlusData`）
 * - **保存の直前に `assertSerializableV2`**：通らない状態は保存せず（`.tmp` も書かず）、状態を戻して失敗を返す。成功した保存の後に `empty` を `ok` へ進める
 * - 保存に失敗したら状態を戻す（画面は保存されたと誤認しない）。版 1 の削除は使わず、版 2 の削除（`deletePlaceV2`・`deleteEventV2`）だけ
 * - **保存の返り値・メモリ・ファイルを一致させる（M-1）**：保存が投げた時は、**失敗を返す前に**読み取りだけで「次の起動が読む状態」を確かめる
 *   （`settleProPlusSave`）。新しい状態なら**成功**（メモリを新しい状態に・添付のファイルは消さない）・前の状態なら失敗（メモリを戻す）・
 *   確かめられないなら失敗として扱い、**`saveUnknown`**（以後の書き込み・添付・掃除・**Watch の取り込み**を止め、通知・射影の計画は `keep`・書かない。次の `load` が成功するまで。
 *   データ・添付・操作のファイルは消さない。この間は「メモリ＝前・ファイル＝新」があり得るので、一致は『確かめられた時』の性質）
 * - 添付：追加は「id を決める → ファイルを置く → 行を足して保存」で、保存に失敗したら置いたファイルを消す。削除は「行を論理削除して保存 → **保存できた後で**ファイルを消す」。
 *   消す前に絶対パスが `proplus/attachments/` の下かを確かめる（`attachment-files.ts`）。掃除は**読み込みの出所が版 2 の本体（`source === 'v2'`）の時だけ**（M-2：移行・復旧した状態は古いかもしれないので、それを正にして消さない）・一覧は `attachments/` の下だけ
 * - PX-06 は利用者が確認した操作（`deleteAll({ confirmed: true })`）からだけ動く。自動で動くのは、印（途中で落ちた削除）の続きだけ（`load` の先頭）
 * - 印が残ったまま削除が終わっていない間は、データを使わず・書かない（`deleteIncomplete`）
 * - **PX-07（`purgeTrip`。旅行 1 件の Pro+ のデータを消す。`design/px07-08-hard-delete-design-2026-12.md` §3-3）**：列の 1 つの job の中で、
 *   新しい版の確かめ → **メモリとディスクの一致の確かめ** → 残る記録の読み取り → 通知の取り消し → 保存 → **本体の確かめ** → 控えと版 1 の削除 → 添付のファイルの削除。
 *   済んだ旅行の id はこの起動の間覚え、その旅行宛ての行を足す・付け替える操作を断る（次の起動の分は HD-05 がもう一度流す）。
 *   権利（`access`）は条件にしない（INV-24 の例外：利用者が確認した旅行の削除の一部で、失効した人の旅行も消せる必要がある）
 * - **PX-08 の印（`design/px07-08-hard-delete-design-2026-12.md` §3-6・§3-7）**：正しい印が在る・読めない間は、`load` は PX-06 の続きより前に
 *   `blocked(read_error)` にし（印が消えれば読み直せる）、`deleteAll` は断る（I-10）。新しい版・形が違う印では止めない。
 *   `apply`・`purgeTrip` は毎回は印を読まない（`load` の後は読み込みの状態が断る。PX-07 は呼び手の流れも印を見る）
 * - **`resetAll`（PX-08 の門だけが呼ぶ）**：権利と読み込みの状態に依らず、`started` の正しい PX-08 の印を自分で読み直してから PX-06 と同じ手順を流す。
 *   結果は例外の有無でなく、手順の後の読み直し（6 ファイル・添付・PX-06 の印）で決める
 * - **通知・射影・Watch の口は、1 回 10 秒まで**（PX-07 の通知の取り消しは、通して 30 秒まで）（§3-9。超えたらその口の失敗）。engine に渡す所で包むので、PX-06 と起動の時の続きにも効く
 */
import type { TypedTranslator } from '@/i18n';

import type { ProPlusAccess } from './proplus-access-core';
import { checkAttachmentLimits, addAttachment, attachmentRelPath, deleteAttachment, planAttachmentCleanup, type AttachmentInput } from './proplus-attachments-core';
import { listAttachmentFiles, placeAttachmentFile, removeAttachmentFile, resolveAttachmentAbsPath, attachmentsAvailable } from './attachment-files';
import {
  allDataMarkerHoldsProPlus, readAllDataDeleteMarker, type AllDataDeleteMarker, type MarkerRead,
} from '../hard-delete/marker-core';
import { planNotifications, type NotificationPlan, type ScheduledMap } from './proplus-notifications-core';
import { canApplyProPlusOp, canDrainWatchOps } from './proplus-permissions-core';
import { canDeleteProPlusDataNow } from './proplus-boot-core';
import { buildWidgetSnapshot, type ProjectionTrip, type WidgetSnapshotResult } from './proplus-projection-core';
import {
  anyNewerVersionFile, anyProPlusDataFileExists, compareProPlusDisk, loadProPlusStateV2, PROPLUS_KV_KEYS, readDeleteMarker, removeProPlusCopiesAfterPurge,
  resumeProPlusDelete, runProPlusDeleteSteps, saveProPlusStateV2, scanForNewerVersionFile, settleProPlusSave, writeDeleteMarker,
  type ProPlusDeleteDeps, type ProPlusDeleteHooks, type ProPlusDeletePart, type ProPlusIoPort, type ProPlusKvPort, type ProPlusLayout,
} from './proplus-storage-core';
import {
  addEvent, addPlace, setRecordPlace, updateEvent, updatePlace, type Clock, type OpContext,
} from './proplus-store-core';
import { parseMapLink } from './map-link-core';
import { setPlaceMapUrl } from './place-map-url-core';
import { purgeTripFromState } from './proplus-trip-purge-core';
import { applyWatchOps, type WatchOp, type WatchOpAck } from './proplus-watch-ops-core';
import {
  assertSerializableV2, deleteEventV2, deletePlaceV2, EMPTY_PROPLUS_STATE_V2, liftV1Op, reconcileWithRecordsV2,
  type Attachment, type AttachmentKind, type AttachmentOwner, type ProPlusBlockedReason, type ProPlusIssue, type ProPlusLoadStatus, type ProPlusStateV2,
} from './proplus-v2-core';

// ─── 型 ──────────────────────────────────────────────────────────────────────────────

/** 画面の側の読み込みの状態（今までの名前のまま）。`ready` は `ok`・`empty` */
export type ProPlusStatus = 'idle' | 'loading' | 'ready' | 'blocked';

export const LOAD_LOADING: ProPlusLoadStatus = { status: 'loading' };
export const LOAD_OK: ProPlusLoadStatus = { status: 'ok' };
export const LOAD_EMPTY: ProPlusLoadStatus = { status: 'empty' };
const LOAD_BLOCKED: Record<ProPlusBlockedReason, ProPlusLoadStatus> = {
  newer_version: { status: 'blocked', reason: 'newer_version' },
  invalid: { status: 'blocked', reason: 'invalid' },
  read_error: { status: 'blocked', reason: 'read_error' },
};

export type ProPlusEngineState = {
  status: ProPlusStatus;
  loadStatus: ProPlusLoadStatus;
  /** `blocked` の理由（`invalid`・`newer_version`・`read_error`）。画面の注意書きの `{reason}` に入る。`blocked` でなければ null */
  blockedReason: ProPlusBlockedReason | null;
  data: ProPlusStateV2;
  /** store が持つ権利の状態。入れるまでは `hidden`（閉じる側に倒す：§6-3 の 1） */
  access: ProPlusAccess;
  /** PX-06 の印が残ったまま削除が終わっていない（データを使わず・書かない） */
  deleteIncomplete: boolean;
  /** 保存が投げて、次の起動が何を読むかを確かめられなかった（M-1。書き込みを止める。次の `load` が成功するまで）。データのファイルは消していない */
  saveUnknown: boolean;
  /** Pro+ のファイル（6つ）か添付のフォルダーの中身が残っているか（設定の削除の行を出す条件：S-1）。読めない時は true。最初の読み込みまでは false */
  filesPresent: boolean;
  /** 読み込みで、本体が無く `.tmp`・`.bak` から読んだ時・v1 から移行した時の元 */
  source: 'v2' | 'v2_tmp' | 'v2_bak' | 'v1' | null;
};

/** 操作の結果（版 1 の `OpResult` の版 2 版）。`removedAttachmentPaths` は、保存できた後で消す添付のファイル（相対パス。store が消す） */
export type OpResultV2<T> =
  | { ok: true; state: ProPlusStateV2; value: T; warnings?: string[]; removedAttachmentPaths?: string[] }
  | { ok: false; errors: string[] };

export type ProPlusEngineHooks = ProPlusDeleteHooks & {
  /** Watch の操作を反映して保存できた後で、App Group の `ops/` のファイルを消す（W-19） */
  removeProcessedOps?: (opIds: string[]) => Promise<void>;
};

export type ProPlusEngineDeps = {
  io: ProPlusIoPort;
  kv: ProPlusKvPort;
  layout: ProPlusLayout;
  /** 添付のファイルを置ける環境か（Web は false） */
  attachmentsEnabled: boolean;
  now: () => Date;
  newId: () => string;
  /** 操作を始めた時点の表示言語の翻訳関数 */
  getT: () => TypedTranslator;
  hooks?: ProPlusEngineHooks;
  /** 口の 1 回ごと・`readSurvivingHistory` の時間の上限（ミリ秒）。付けない時は `PROPLUS_HOOK_TIMEOUT_MS`（試験が待たないための差し替え） */
  hookTimeoutMs?: number;
  /** PX-07 の通知の取り消しの、通し全体の上限（ミリ秒）。付けない時は `PROPLUS_CANCEL_TOTAL_TIMEOUT_MS` */
  cancelTotalTimeoutMs?: number;
};

export type AddAttachmentRequest =
  | { kind: 'url'; tripId: number; owner: AttachmentOwner; title: string; url: string }
  | {
    kind: Exclude<AttachmentKind, 'url'>; tripId: number; owner: AttachmentOwner; title: string;
    /** 選んだファイルの場所（端末の一時の場所）。`attachments/<id>.<ext>` へ写す */
    sourceUri: string; ext: string; mime?: string | null;
    /** 分かっている時だけ（写す前に上限を確かめる）。置いたファイルの実際の大きさが優先される */
    byteSize?: number | null;
  };

export type AttachmentResult =
  | { ok: true; value: Attachment }
  | { ok: false; reason: 'gate' | 'unavailable' | 'issues' | 'file' | 'save'; errors: string[]; issues?: ProPlusIssue[] };

export type DeleteAllResult =
  | { ok: true }
  /**
   * `marker_failed`：始められなかった（印が無いと確かめた＝データはそのまま）。`failed`：途中まで進んだ・印の結果が確かめられない
   * （印が残る＝開き直すと続きから削除する）。`newer_version`・`not_allowed`（読み込み中など）：今は削除できない
   */
  | { ok: false; reason: 'not_confirmed' | 'newer_version' | 'not_allowed' | 'marker_failed' | 'failed' };

/** `resetAll` で残り得る物。`marker`：ほかは全部済んで、PX-06 の印だけが残る */
export type ProPlusResetLeft = ProPlusDeletePart | 'marker';

export type ProPlusDeletePortName = keyof ProPlusDeleteHooks;

export type ResetAllFailure =
  /** この回では始めていない（何も書かない・消さない。前の回が途中まで消している事はある）。`not_marked`：`started` の正しい PX-08 の印が無い。`marker_failed`：PX-06 の印を書けず、無いと確かめた */
  | 'not_confirmed' | 'not_marked' | 'marker_unreadable' | 'newer_version' | 'marker_failed'
  /** この回では何も消していないが、PX-06 の印が残ったかもしれない（次の `load` が続きを流し得る） */
  | 'marker_unsettled'
  /** 6 ファイルか添付が残っている・無いと確かめられない */
  | 'files_left'
  /** 6 ファイルと添付は無いが、残りを続きが流すと約束できない（PX-06 の印を読めない・無いのに手順が済んでいない） */
  | 'incomplete';

export type ResetAllResult =
  /**
   * 6 ファイル・添付・PX-06 の印が無い。`notAttached`：付いていない口（この回ではその相手に何もしていない。続きも流れない）。
   * `cancelAllNotifications` が入る時は、対応表に無い OS の予約が残っていないとは言えない
   */
  | { status: 'done'; notAttached: ProPlusDeletePortName[] }
  /** `derived_left`：6 ファイルと添付は無く、`left` は済んだと確かめていない物。PX-06 の印が残り、次の `load` が続きを流す */
  | { status: 'derived_left'; left: ProPlusResetLeft[]; notAttached: ProPlusDeletePortName[]; error?: unknown }
  | { status: 'failed'; reason: ResetAllFailure; error?: unknown };

const DELETE_PORTS: readonly ProPlusDeletePortName[] = ['cancelNotifications', 'cancelAllNotifications', 'replaceProjection', 'clearWatchData'];
const DELETE_PARTS: readonly ProPlusDeletePart[] = ['notifications', 'projection', 'watch'];

/**
 * 残る記録の読み取りの結果（HD-02 の `SurvivingRecordsResult` と同じ形。engine は DB を import しないので、形だけを書く）。
 * `records`：**X の記録を除いた全件**（旅行の無い記録・旅行の行が無い記録は `trip_id: null`）
 */
export type SurvivingHistoryRead =
  | { kind: 'ok'; records: readonly { id: number; trip_id: number | null }[] }
  | { kind: 'unknown'; error?: unknown }
  | { kind: 'invalid' };

/** `purgeTrip` の 2 つ目の引数。engine が消す旅行の id を渡して呼ぶ */
export type ReadSurvivingHistory = (tripId: number) => Promise<SurvivingHistoryRead>;

/**
 * - `invalid_trip`：旅行の id が正の整数でない。`not_ready`：読み込み前・読み込み中・`blocked`・削除の途中・保存の結果が不明。`newer_version`：新しい版のファイルがある
 * - `files_unreadable`：ファイルを読めない。`stale_memory`：メモリがディスクと違う（何も書かず `saveUnknown` を立てる。**`load` してからもう 1 回呼ぶ**）
 * - `history_unreadable`：残る記録を読めない（`ok` でない・時間切れ・例外）・行の id や旅行の id が正しくない・X の旅行の記録が入っている
 * - `not_serializable`・`save_failed`：保存できない（本体は前のまま）。`save_unknown`：保存の結果が分からない（以後の書き込みも止まる。`load` で戻る）
 * - `main_unverified`：保存の後の本体を確かめられない（控え・版 1・添付は消していない）
 */
export type PurgeTripStopReason =
  | 'invalid_trip' | 'not_ready' | 'newer_version' | 'files_unreadable' | 'stale_memory' | 'history_unreadable' | 'not_serializable' | 'save_failed' | 'save_unknown' | 'main_unverified';

/**
 * 残った物。`copies`：控え・版 1 のファイル（**もう一度呼べば消せる**）。`notifications`・`attachments`：もう一度呼んでも探せない（行がもう無い）。
 * 通知は次の同期が「行の無いリマインダー」として取り消し、添付のファイルは掃除（`runCleanup`）が消す
 */
export type PurgeTripLeft = 'notifications' | 'copies' | 'attachments';

export type PurgeTripResult =
  /**
   * Pro+ のファイルに旅行の行が残っていない。**通知・添付のファイルも消えたとは限らない**：1 回目が止まった後のやり直しは、行がもう無いので残りを知らない
   * （呼び手は 1 回目の結果を見る）
   */
  | { status: 'done' }
  /** 本体から旅行の行は消えたが、残りがある。`error` は最初に捕まえた例外（口が付いていない・消したのに在る時は無い） */
  | { status: 'left'; left: PurgeTripLeft[]; error?: unknown }
  | { status: 'stopped'; reason: PurgeTripStopReason; error?: unknown };

export const PROPLUS_HOOK_TIMEOUT_MS = 10_000;
export const PROPLUS_CANCEL_TOTAL_TIMEOUT_MS = 30_000;

export class ProPlusHookTimeoutError extends Error {
  constructor() {
    super('proplus hook timeout');
    this.name = 'ProPlusHookTimeoutError';
  }
}

/** 返らない口で列を止めない。時間切れの後に口が返っても・投げても、結果は使わない（通知の予約も使う） */
export function withTimeLimit<T>(run: () => Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new ProPlusHookTimeoutError()), ms);
  });
  return Promise.race([(async () => run())(), limit]).finally(() => clearTimeout(timer));
}

/**
 * 通知・射影・Watch の控えの口を時間の上限で包む。**呼ぶ時に** `deps.hooks` を見る（後から付けた口も使い、`this` を保つ）。
 * 付いていない口は付いていないまま（「無い」と「成功した」を混ぜない）
 */
function limitHooks(read: () => ProPlusDeleteHooks | undefined, ms: number): ProPlusDeleteHooks {
  return {
    get cancelNotifications() {
      const h = read();
      return h?.cancelNotifications && ((c: Parameters<NonNullable<ProPlusDeleteHooks['cancelNotifications']>>[0]) => withTimeLimit(() => h.cancelNotifications!(c), ms));
    },
    get cancelAllNotifications() {
      const h = read();
      return h?.cancelAllNotifications && (() => withTimeLimit(() => h.cancelAllNotifications!(), ms));
    },
    get replaceProjection() {
      const h = read();
      return h?.replaceProjection && ((s: Parameters<NonNullable<ProPlusDeleteHooks['replaceProjection']>>[0]) => withTimeLimit(() => h.replaceProjection!(s), ms));
    },
    get clearWatchData() {
      const h = read();
      return h?.clearWatchData && ((resume?: { startedAt: string }) => withTimeLimit(() => (resume ? h.clearWatchData!(resume) : h.clearWatchData!()), ms));
    },
  };
}

/** 行が `tripId` を持つ表（旅行宛ての行） */
const TRIP_ROW_TABLES = ['places', 'events', 'notes', 'listItems', 'reminders', 'attachments'] as const;

/** `next` が、`purged` の旅行宛ての行を足している・付け替えている */
function addsRowsFor(purged: ReadonlySet<number>, prev: ProPlusStateV2, next: ProPlusStateV2): boolean {
  if (purged.size === 0 || prev === next) return false;
  const to = (row: { tripId: number | null }): boolean => row.tripId !== null && purged.has(row.tripId);
  return TRIP_ROW_TABLES.some((k) => {
    const before = new Set(prev[k].filter(to).map((r) => r.id));
    return next[k].some((r) => to(r) && !before.has(r.id));
  });
}

/** 残る記録の結果を対応表にする。`ok` でない・1 件でも正しくない行があれば null（空で代えると全部の紐付けが消える） */
function toSurvivingMap(read: SurvivingHistoryRead, tripId: number): Map<number, number | null> | null {
  if (read?.kind !== 'ok' || !Array.isArray(read.records)) return null;
  const isId = (v: unknown): boolean => Number.isSafeInteger(v) && (v as number) >= 1;
  const map = new Map<number, number | null>();
  for (const row of read.records) {
    if (!row || !isId(row.id) || !(row.trip_id === null || (isId(row.trip_id) && row.trip_id !== tripId))) return null;
    map.set(row.id, row.trip_id);
  }
  return map;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function issueMessage(i: ProPlusIssue, t: TypedTranslator): string {
  if (i.code === 'place.notFound') return t('proplus.error.placeNotFound');
  if (i.code === 'event.notFound') return t('proplus.error.eventNotFound');
  return t('proplus.error.saveFailed');
}

// ─── 画面が今までの名前で呼ぶ操作（版 1 の操作を版 2 の状態へ持ち上げ、削除は版 2 の関数） ──────────────

/**
 * `apply((s, c) => proPlusOps.xxx(s, …, c))` の `proPlusOps`。追加・更新・紐付けは版 1 の関数を `liftV1Op` で版 2 の状態へ掛ける。
 * `setPlaceMapUrl` だけは版 2 の状態を直に受ける（変化なしの時に同じ参照の状態を返すため）。
 * **削除は版 1 の `deletePlace`・`deleteEvent` を使わず**、版 2 の `deletePlaceV2`・`deleteEventV2`（メモの `eventId`・持ち物の `placeId` を外し、
 * 添付を論理削除する）。論理削除した添付のファイルは `removedAttachmentPaths` で返し、store が保存できた後で消す
 */
export const proPlusOps = {
  addPlace: (s: ProPlusStateV2, input: Parameters<typeof addPlace>[1], c: OpContext) => liftV1Op(s, (v1) => addPlace(v1, input, c, parseMapLink)),
  updatePlace: (s: ProPlusStateV2, id: string, input: Parameters<typeof updatePlace>[2], c: OpContext) => liftV1Op(s, (v1) => updatePlace(v1, id, input, c, parseMapLink)),
  setPlaceMapUrl,
  setRecordPlace: (s: ProPlusStateV2, historyId: number, placeId: string | null, c: OpContext) => liftV1Op(s, (v1) => setRecordPlace(v1, historyId, placeId, c)),
  addEvent: (s: ProPlusStateV2, input: Parameters<typeof addEvent>[1], c: OpContext, trip?: Parameters<typeof addEvent>[3]) => liftV1Op(s, (v1) => addEvent(v1, input, c, trip)),
  updateEvent: (s: ProPlusStateV2, id: string, input: Parameters<typeof updateEvent>[2], c: OpContext, trip?: Parameters<typeof updateEvent>[4]) => liftV1Op(s, (v1) => updateEvent(v1, id, input, c, trip)),
  deletePlace: (s: ProPlusStateV2, id: string, c: OpContext): OpResultV2<null> => {
    const r = deletePlaceV2(s, id, c);
    return r.ok
      ? { ok: true, state: r.state, value: null, removedAttachmentPaths: r.value.removedAttachmentPaths }
      : { ok: false, errors: r.issues.map((i) => issueMessage(i, c.t)) };
  },
  deleteEvent: (s: ProPlusStateV2, id: string, c: OpContext): OpResultV2<null> => {
    const r = deleteEventV2(s, id, c);
    return r.ok
      ? { ok: true, state: r.state, value: null, removedAttachmentPaths: r.value.removedAttachmentPaths }
      : { ok: false, errors: r.issues.map((i) => issueMessage(i, c.t)) };
  },
};

// ─── 操作の列 ────────────────────────────────────────────────────────────────────────

export function createProPlusEngine(deps: ProPlusEngineDeps) {
  const { io, kv, layout } = deps;
  const attachmentsEnabled = deps.attachmentsEnabled && attachmentsAvailable(layout);
  const hookMs = deps.hookTimeoutMs ?? PROPLUS_HOOK_TIMEOUT_MS;
  const hooks = limitHooks(() => deps.hooks, hookMs);
  /** この起動の間に `purgeTrip` が済んだ旅行。旅行の id は再利用されない（AUTOINCREMENT） */
  const purgedTrips = new Set<number>();
  let state: ProPlusEngineState = {
    status: 'idle', loadStatus: LOAD_LOADING, blockedReason: null, data: EMPTY_PROPLUS_STATE_V2, access: 'hidden', deleteIncomplete: false,
    saveUnknown: false, filesPresent: false, source: null,
  };
  const listeners = new Set<() => void>();
  let lastCleanupMs: number | null = null;
  let reloading = false;

  function set(patch: Partial<ProPlusEngineState>): void {
    state = { ...state, ...patch };
    for (const l of [...listeners]) l();
  }

  // 操作と保存を1本ずつ流す列
  let queue: Promise<unknown> = Promise.resolve();
  function enqueue<T>(job: () => Promise<T>): Promise<T> {
    const run = queue.then(job, job);
    queue = run.catch(() => undefined);
    return run;
  }

  const clock = (): Clock => ({ now: () => deps.now().toISOString(), newId: deps.newId });
  const deleteDeps = (): ProPlusDeleteDeps => ({ io, kv, layout, access: state.access, now: deps.now, hooks });

  /** PX-08 の印が Pro+ を止めているか（読むだけ）。時間切れ・例外は「読めない」＝止める */
  async function allDataHolds(): Promise<boolean> {
    const read = await withTimeLimit(() => readAllDataDeleteMarker(kv), hookMs)
      .catch((): MarkerRead<AllDataDeleteMarker> => ({ kind: 'unreadable' }));
    return allDataMarkerHoldsProPlus(read);
  }

  /** 入口の検査（INV-24）。通らなければ利用者に見せる理由、通れば null */
  function gate(t: TypedTranslator): string | null {
    const ls = state.loadStatus;
    if (state.deleteIncomplete || state.saveUnknown || ls.status === 'loading' || ls.status === 'blocked') return t('proplus.error.notLoaded');
    if (!canApplyProPlusOp(state.access, ls)) return t('proplus.error.readOnly');
    return null;
  }

  /**
   * 状態を保存する（列の中だけで呼ぶ）。先に `assertSerializableV2`、通ったら状態を入れて保存し、失敗したら戻す。保存できたら `empty` を `ok` に進める。
   * **保存が投げた時は、返す前に `settleProPlusSave` でファイルの今の状態を確かめる**（M-1）：`new`（次の起動が新しい状態を読む）なら成功として扱う・
   * `prev` なら失敗（メモリを戻す）・`unknown` なら失敗で `saveUnknown`（以後の書き込みを止める）
   */
  async function commit(next: ProPlusStateV2): Promise<'ok' | 'not_serializable' | 'save_failed' | 'unknown'> {
    if (!assertSerializableV2(next).ok) return 'not_serializable';
    const prev = state.data;
    set({ data: next });
    let outcome: 'ok' | 'save_failed' | 'unknown' = 'ok';
    try {
      await saveProPlusStateV2(io, layout, next);
    } catch (e) {
      if (typeof __DEV__ !== 'undefined' && __DEV__) console.warn('[proplus] save failed', e);
      const settled = await settleProPlusSave(io, layout, prev, next);
      if (settled === 'prev') outcome = 'save_failed';
      else if (settled === 'unknown') outcome = 'unknown';
    }
    if (outcome === 'ok') {
      if (state.loadStatus.status === 'empty') set({ loadStatus: LOAD_OK });
      set({ filesPresent: true });
      return 'ok';
    }
    set(outcome === 'unknown' ? { data: prev, saveUnknown: true } : { data: prev });
    return outcome;
  }

  /** 派生の書き出しの計画に渡す読み込みの状態。データを信用できない間（削除の途中・保存の結果が分からない）は `blocked`（`read_error`）として渡す */
  function effectiveLoadStatus(): ProPlusLoadStatus {
    return state.deleteIncomplete || state.saveUnknown ? LOAD_BLOCKED.read_error : state.loadStatus;
  }

  /** Pro+ のファイルか添付のフォルダーの中身が残っているか（読み取りだけ。読めなければ true） */
  async function measureFilesPresent(): Promise<boolean> {
    if (await anyProPlusDataFileExists(io, layout)) return true;
    if (!attachmentsEnabled) return false;
    try {
      return (await io.listDir(layout.attachmentsDir)).length > 0;
    } catch {
      return true;
    }
  }

  async function removeFiles(paths: readonly string[] | undefined): Promise<void> {
    if (!paths || !attachmentsEnabled) return;
    for (const p of paths) await removeAttachmentFile(io, layout, p); // 失敗しても戻さない（次の掃除で消える）
  }

  /**
   * PX-07：消すリマインダーの通知を 1 件ずつ取り消し、**成功した分だけ**を対応表から外す（列の中だけで呼ぶ）。`left` は、取り消し切れなかったか。
   * 残るリマインダーと同じ `osId` は取り消さない（項目だけ外す）。対応表は読んだ形のまま書き戻す（知らない欄・形の合わない項目を落とさない）。
   * 口が付いていない時は外さない。時間切れ（1 回・通し全体）なら残りは試さない（§3-3 の 4・§3-9）
   */
  async function cancelPurgedReminders(reminderIds: readonly string[]): Promise<{ left: boolean; error?: unknown }> {
    if (reminderIds.length === 0) return { left: false };
    let failure: unknown;
    try {
      const raw = await kv.get(PROPLUS_KV_KEYS.notifications);
      if (raw === null) return { left: false };
      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { left: true };
      const map = parsed as Record<string, unknown>;
      const osIdOf = (entry: unknown): string | null => {
        const id = (entry as { osId?: unknown } | null)?.osId;
        return typeof id === 'string' ? id : null;
      };
      const purged = new Set(reminderIds);
      const keptOsIds = new Set(Object.keys(map).filter((k) => !purged.has(k)).map((k) => osIdOf(map[k])));
      const deadline = Date.now() + (deps.cancelTotalTimeoutMs ?? PROPLUS_CANCEL_TOTAL_TIMEOUT_MS);
      let left = false;
      let removed = 0;
      for (const reminderId of purged) {
        if (!Object.prototype.hasOwnProperty.call(map, reminderId)) continue;
        const osId = osIdOf(map[reminderId]);
        if (osId === null) {
          left = true;
          continue;
        }
        if (!keptOsIds.has(osId)) {
          const cancel = hooks.cancelNotifications;
          const rest = deadline - Date.now();
          if (!cancel || rest <= 0) {
            left = true;
            continue;
          }
          try {
            await withTimeLimit(() => cancel([{ reminderId, osId }]), rest);
          } catch (e) {
            failure ??= e;
            left = true;
            if (e instanceof ProPlusHookTimeoutError) break;
            continue;
          }
        }
        delete map[reminderId];
        removed++;
      }
      if (removed > 0) await kv.set(PROPLUS_KV_KEYS.notifications, JSON.stringify(map));
      return { left, error: failure };
    } catch (e) {
      return { left: true, error: failure ?? e }; // 対応表を読めない・書けない：残った分は次の同期が取り消す。削除は続ける
    }
  }

  /** PX-07 の添付のファイルを消し、無いと確かめる（列の中だけで呼ぶ）。`left` は、残ったか */
  async function removePurgedFiles(paths: readonly string[]): Promise<{ left: boolean; error?: unknown }> {
    if (!attachmentsEnabled) return { left: false };
    let left = false;
    let failure: unknown;
    for (const p of paths) {
      await removeAttachmentFile(io, layout, p);
      const abs = resolveAttachmentAbsPath(layout, p);
      try {
        if (abs !== null && (await io.exists(abs))) left = true;
      } catch (e) {
        left = true;
        failure ??= e;
      }
    }
    return { left, error: failure };
  }

  /** PX-07 の手順（列の 1 つの job）。順を変えない（§3-3） */
  async function purgeTripJob(tripId: number, readSurvivingHistory: ReadSurvivingHistory): Promise<PurgeTripResult> {
    const stop = (reason: PurgeTripStopReason, error?: unknown): PurgeTripResult => ({ status: 'stopped', reason, error });
    if (!Number.isSafeInteger(tripId) || tripId < 1) return stop('invalid_trip');
    const ls = state.loadStatus;
    if (ls.status === 'blocked' && ls.reason === 'newer_version') return stop('newer_version');
    if (state.saveUnknown || state.deleteIncomplete || ls.status === 'loading' || ls.status === 'blocked') return stop('not_ready');
    // 1：新しい版のファイルがある・言い切れない時は、何も書かない・消さない
    const scan = await scanForNewerVersionFile(io, layout);
    if (scan !== 'clear') return stop(scan === 'newer' ? 'newer_version' : 'files_unreadable');
    // メモリを信じて保存・削除する前に、ディスクと同じ事を確かめる（起動の読み込みが古い控えを読んでいると、新しい方を消してしまう）
    const disk = await compareProPlusDisk(io, layout, state.data);
    if (disk === 'unreadable') return stop('files_unreadable');
    if (disk === 'different') {
      set({ saveUnknown: true }); // 以後の書き込みを止め、`load` で読み直せるようにする
      return stop('stale_memory');
    }
    if (ls.status === 'empty') {
      purgedTrips.add(tripId);
      return { status: 'done' };
    }
    // 2：残る記録は、この job の中で読む。読めなかった時に空で代えない（全部の紐付けが消える）。ここまで何も書いていないので、時間切れは止めるだけ
    let history: Map<number, number | null> | null;
    try {
      history = toSurvivingMap(await withTimeLimit(() => readSurvivingHistory(tripId), hookMs), tripId);
    } catch (e) {
      return stop('history_unreadable', e);
    }
    if (history === null) return stop('history_unreadable');
    // 3〜4
    const purge = purgeTripFromState(state.data, tripId, history, deps.now().toISOString());
    const left: PurgeTripLeft[] = [];
    const notified = await cancelPurgedReminders(purge.reminderIds);
    if (notified.left) left.push('notifications');
    // 5：変わった時と、v2 の本体が無い時（`.tmp`・`.bak`・v1 から読んでいる）は保存する
    let mainExists: boolean;
    try {
      mainExists = await io.exists(layout.v2.main);
    } catch (e) {
      return stop('files_unreadable', e);
    }
    if (purge.changed || !mainExists) {
      const saved = await commit(purge.state);
      if (saved !== 'ok') return stop(saved === 'unknown' ? 'save_unknown' : saved);
    }
    // 6・7：本体を確かめた後だけ控えを消す。変わりが無くても行う（保存の直後に落ちた続き）
    const cleanup = await removeProPlusCopiesAfterPurge(io, layout, state.data);
    if (cleanup.status === 'main_unverified') return stop('main_unverified', cleanup.error);
    if (cleanup.status === 'copies_left') left.push('copies');
    // 8：添付は保存の後（INV-17）
    const files = await removePurgedFiles(purge.attachmentPaths);
    if (files.left) left.push('attachments');
    purgedTrips.add(tripId);
    set({ filesPresent: await measureFilesPresent() });
    if (left.length === 0) return { status: 'done' };
    return { status: 'left', left, error: notified.error ?? (cleanup.status === 'copies_left' ? cleanup.error : undefined) ?? files.error };
  }

  /** PX-08 の門の手順 4（列の 1 つの job） */
  async function resetAllJob(confirm: { confirmed: true; keepNewShared?: boolean }): Promise<ResetAllResult> {
    const fail = (reason: ResetAllFailure, error?: unknown): ResetAllResult => ({ status: 'failed', reason, error });
    if (confirm?.confirmed !== true) return fail('not_confirmed');
    // 呼び手の言い分でなく、印そのものを確認の証拠にする（I-13）
    let read: MarkerRead<AllDataDeleteMarker>;
    try {
      read = await withTimeLimit(() => readAllDataDeleteMarker(kv), hookMs);
    } catch (e) {
      return fail('marker_unreadable', e);
    }
    if (read.kind === 'unreadable') return fail('marker_unreadable');
    if (read.kind !== 'ok' || read.marker.stage !== 'started') return fail('not_marked');
    if (await anyNewerVersionFile(io, layout)) return fail('newer_version'); // 読めないだけのファイルは進む（全部消すので読めなくてよい）
    // 後から共有した物を残すかは呼び手（利用者の選び）が決める。線は全データの削除の印の時刻（Pro+ の印は書き直される）
    const resumedSince = confirm.keepNewShared ? read.marker.startedAt : undefined;
    const marker = await writeDeleteMarker(deleteDeps());
    if (marker === 'not_written') return fail('marker_failed');
    if (marker === 'unsettled') return fail('marker_unsettled');
    // ここから消す。メモリに古い状態があると書き戻るので、読み込み前へ戻す（次の `load` が読み直す）
    set({
      status: reloading ? 'loading' : 'idle', loadStatus: LOAD_LOADING, blockedReason: null, data: EMPTY_PROPLUS_STATE_V2,
      deleteIncomplete: false, saveUnknown: false, filesPresent: false, source: null,
    });
    const notAttached = DELETE_PORTS.filter((name) => !hooks[name]);
    const done = new Set<ProPlusDeletePart>();
    let error: unknown;
    try {
      await runProPlusDeleteSteps({ ...deleteDeps(), resumedSince }, done);
    } catch (e) {
      error = e;
    }
    // 投げた・投げないでなく、今の状態を読み直して決める（効いたのに投げる・黙って効かない、の両方があり得る）
    if (await measureFilesPresent()) return fail('files_left', error);
    const pending = await readDeleteMarker(kv);
    if (pending === 'unreadable') return fail('incomplete', error);
    const left: ProPlusResetLeft[] = DELETE_PARTS.filter((p) => !done.has(p));
    if (pending === 'none') return left.length === 0 ? { status: 'done', notAttached } : fail('incomplete', error);
    return { status: 'derived_left', left: left.length === 0 ? ['marker'] : left, notAttached, error };
  }

  return {
    getState: (): ProPlusEngineState => state,
    subscribe(l: () => void): () => void {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },

    /** store が持つ権利の状態を入れる（ルートの `ProPlusBoot` が `useProPlusAccess()` の値を入れる） */
    setAccess(access: ProPlusAccess): void {
      if (state.access !== access) set({ access });
    },

    /**
     * 読み込む。順：PX-08 の印が在る・読めないなら `blocked(read_error)` で終わる（何も書かない・消さない） → PX-06 の印があれば続きを流す → v2 の読み込み（§5-3 の表）。投げない。`idle` の時（最初の1回）に加えて、
     * **`blocked(read_error)` の時と `saveUnknown` の時は、呼び直して読み直せる**（S-5：読み直しは**起動の手順と同じ**：正しい印があれば削除の続きを流し、v1 だけなら移行の保存を書く。読めないままの間は何も書かない・消さない）。読み込み中の重ね掛けは捨てる。
     * 呼ぶ所：ルートの `ProPlusBoot`（起動）・Pro+ の画面を開いた時（`useProPlusData`：`idle`・`blocked(read_error)`・`saveUnknown` の時の1回。`shouldLoadOnScreenOpen`）
     * - 印の読み取りが例外：「分からない」＝データを使わせない（`blocked(read_error)`。何も書かない・消さない：M-3 の b）
     * - 印があり、新しい版のファイルがある：続きを流さず `blocked(newer_version)`（印は残す：S-4）
     * - 印の続きが失敗した時はデータを使わない（データのファイルが残っていれば `blocked: read_error`）
     */
    async load(): Promise<void> {
      const reload = state.status === 'blocked' && state.blockedReason === 'read_error';
      if (state.status === 'idle') set({ status: 'loading' });
      else if ((!reload && !state.saveUnknown) || reloading) return;
      reloading = true;
      try {
        await enqueue(async () => {
          try {
            if (await allDataHolds()) {
              set({ status: 'blocked', loadStatus: LOAD_BLOCKED.read_error, blockedReason: 'read_error', data: EMPTY_PROPLUS_STATE_V2, source: null });
              return;
            }
            const resumed = await resumeProPlusDelete(deleteDeps());
            if (resumed === 'unreadable') {
              set({ status: 'blocked', loadStatus: LOAD_BLOCKED.read_error, blockedReason: 'read_error', data: EMPTY_PROPLUS_STATE_V2, source: null });
              return;
            }
            if (resumed === 'newer_version') {
              set({ status: 'blocked', loadStatus: LOAD_BLOCKED.newer_version, blockedReason: 'newer_version', data: EMPTY_PROPLUS_STATE_V2, source: null });
              return;
            }
            set({ deleteIncomplete: false });
            if (resumed === 'failed') {
              set({ deleteIncomplete: true });
              if (await anyProPlusDataFileExists(io, layout)) {
                set({ status: 'blocked', loadStatus: LOAD_BLOCKED.read_error, blockedReason: 'read_error', data: EMPTY_PROPLUS_STATE_V2, source: null });
                return;
              }
            }
            const r = await loadProPlusStateV2(io, layout);
            if (r.status === 'blocked') {
              set({ status: 'blocked', loadStatus: LOAD_BLOCKED[r.reason], blockedReason: r.reason, data: r.state, source: null, saveUnknown: r.reason === 'read_error' ? state.saveUnknown : false });
            } else if (r.status === 'empty') {
              set({ status: 'ready', loadStatus: LOAD_EMPTY, blockedReason: null, data: r.state, source: null, saveUnknown: false });
            } else {
              set({ status: 'ready', loadStatus: LOAD_OK, blockedReason: null, data: r.state, source: r.source, saveUnknown: false });
            }
          } catch {
            set({ status: 'blocked', loadStatus: LOAD_BLOCKED.read_error, blockedReason: 'read_error', data: EMPTY_PROPLUS_STATE_V2, source: null });
          }
          set({ filesPresent: await measureFilesPresent() });
        });
      } finally {
        reloading = false;
      }
    },

    /** 操作を当てて保存する。保存に失敗したら元に戻してエラーを返す。`op` は入口の検査を通った時だけ呼ぶ */
    apply<T>(op: (s: ProPlusStateV2, c: OpContext) => OpResultV2<T>): Promise<OpResultV2<T>> {
      return enqueue(async (): Promise<OpResultV2<T>> => {
        const t = deps.getT(); // 操作を始めた時点の表示言語
        const denied = gate(t);
        if (denied) return { ok: false, errors: [denied] };
        const r = op(state.data, { ...clock(), t });
        if (!r.ok) return r;
        // `setRecordPlace` で、消した旅行の記録を残る旅行の場所へ付けるのは止められない（行の `tripId` が増えないため）。次の purge が紐付けを片付ける
        if (addsRowsFor(purgedTrips, state.data, r.state)) return { ok: false, errors: [t('proplus.error.tripGone')] };
        const c = await commit(r.state);
        if (c !== 'ok') return { ok: false, errors: [t('proplus.error.saveFailed')] };
        await removeFiles(r.removedAttachmentPaths);
        return r;
      });
    },

    /**
     * 記録の削除後に、消えた記録への紐付けを整理する（版 2 の `reconcileWithRecordsV2`。紐付けを外すだけで、場所は残す）。**全旅行の記録IDを渡すこと**
     * （一部だけを渡すと、渡さなかった記録の結び付きが外れる）。入口の検査を通らない時は何もしない。
     * 関数を渡すと、この job の中で「紐付けのある記録のうち、まだ在る物」を読む（先に読んだ一覧だと、後から足した記録の紐付けが消える）。
     * 読めなければ何も書かずに投げる（空の一覧で代えない）
     */
    reconcileAllRecords(records: ReadonlySet<number> | ((linked: number[]) => Promise<number[]>)): Promise<void> {
      return enqueue(async () => {
        // 控え（`.bak`）から読んだ起動では動かさない：ここで保存すると、記録を消しただけで古い控えが本体になり、知らせが消え、控えに無い添付のファイルが掃除される
        if (gate(deps.getT()) !== null || state.source === 'v2_bak') return;
        let existing: ReadonlySet<number>;
        if (typeof records === 'function') {
          const linked = [...new Set(state.data.links.map((l) => l.historyId))];
          if (linked.length === 0) return;
          existing = new Set(await withTimeLimit(() => records(linked), hookMs));
          if (gate(deps.getT()) !== null) return;
        } else {
          existing = records;
        }
        const prev = state.data;
        const next = reconcileWithRecordsV2(prev, existing, clock(), { keepPlaces: true });
        if (next === prev) return;
        await commit(next);
      });
    },

    /**
     * 添付を足す（§5-3）。ファイルは「id を決める → `attachments/<id>.<ext>` へ置く → 行を足して保存」。行を足せない・保存に失敗したら置いたファイルを消す。
     * `url` の添付はファイルを置かない（Web でも使える）
     */
    addAttachmentFile(req: AddAttachmentRequest): Promise<AttachmentResult> {
      return enqueue(async (): Promise<AttachmentResult> => {
        const t = deps.getT();
        const denied = gate(t);
        if (denied) return { ok: false, reason: 'gate', errors: [denied] };
        // `issues` は付けない（画面は `issues` があると `errors` を捨てて、辞書の別の文にする）
        if (purgedTrips.has(req.tripId)) return { ok: false, reason: 'issues', errors: [t('proplus.error.tripGone')] };
        const c = clock();
        if (req.kind === 'url') {
          const r = addAttachment(state.data, { tripId: req.tripId, owner: req.owner, kind: 'url', title: req.title, url: req.url }, c);
          if (!r.ok) return { ok: false, reason: 'issues', issues: r.issues, errors: [t('proplus.error.saveFailed')] };
          if ((await commit(r.state)) !== 'ok') return { ok: false, reason: 'save', errors: [t('proplus.error.saveFailed')] };
          return { ok: true, value: r.value };
        }
        if (!attachmentsEnabled) return { ok: false, reason: 'unavailable', errors: [t('proplus.error.saveFailed')] };
        const id = c.newId();
        const relPath = attachmentRelPath(id, req.ext);
        if (typeof req.byteSize === 'number') {
          const issues = checkAttachmentLimits(state.data, { tripId: req.tripId, owner: req.owner, kind: req.kind, byteSize: req.byteSize });
          if (issues.length > 0) return { ok: false, reason: 'issues', issues, errors: [t('proplus.error.saveFailed')] };
        }
        let byteSize: number;
        try {
          byteSize = (await placeAttachmentFile(io, layout, req.sourceUri, relPath)).byteSize;
        } catch {
          return { ok: false, reason: 'file', errors: [t('proplus.error.saveFailed')] };
        }
        const input: AttachmentInput = {
          id, tripId: req.tripId, owner: req.owner, kind: req.kind, title: req.title, relPath, mime: req.mime ?? null, byteSize,
        };
        const r = addAttachment(state.data, input, c);
        if (!r.ok) {
          await removeAttachmentFile(io, layout, relPath);
          return { ok: false, reason: 'issues', issues: r.issues, errors: [t('proplus.error.saveFailed')] };
        }
        const saved = await commit(r.state);
        if (saved !== 'ok') {
          // 前の状態と確かめた時だけ消す（データが無いのにファイルだけ残さない：INV-17）。結果が分からない時は消さない（孤児になっても後の掃除が拾う）
          if (saved !== 'unknown') await removeAttachmentFile(io, layout, relPath);
          return { ok: false, reason: 'save', errors: [t('proplus.error.saveFailed')] };
        }
        return { ok: true, value: r.value };
      });
    },

    /** 添付を論理削除して保存し、**保存できた後で**ファイルを消す（ファイルの削除に失敗しても行は戻さない） */
    deleteAttachmentFile(id: string): Promise<{ ok: true } | { ok: false; reason: 'gate' | 'issues' | 'save'; errors: string[]; issues?: ProPlusIssue[] }> {
      return enqueue(async () => {
        const t = deps.getT();
        const denied = gate(t);
        if (denied) return { ok: false as const, reason: 'gate' as const, errors: [denied] };
        const r = deleteAttachment(state.data, id, clock());
        if (!r.ok) return { ok: false as const, reason: 'issues' as const, issues: r.issues, errors: [t('proplus.error.saveFailed')] };
        if ((await commit(r.state)) !== 'ok') return { ok: false as const, reason: 'save' as const, errors: [t('proplus.error.saveFailed')] };
        await removeFiles(r.value.relPath ? [r.value.relPath] : []);
        return { ok: true as const };
      });
    },

    /**
     * 添付の掃除（起動の時。24時間に1回まで・同じ起動の中）。**読み込みが `ok` で、出所が版 2 の本体（`source === 'v2'`）の時だけ**
     * （版 1 からの移行・一時・控えからの復旧は、古いかもしれない状態を正として消さない。その起動の中で保存に成功しても動かさない：M-2）。一覧は `attachments/` の下だけ、
     * 消すのは「生きている添付の `relPath` に無く、更新日時が24時間より前」のファイル（`planAttachmentCleanup`）
     */
    runCleanup(opts: { force?: boolean } = {}): Promise<{ ran: boolean; removed: string[] }> {
      return enqueue(async () => {
        const nowMs = deps.now().getTime();
        if (!attachmentsEnabled || state.deleteIncomplete || state.saveUnknown || state.loadStatus.status !== 'ok' || state.source !== 'v2') return { ran: false, removed: [] };
        if (!opts.force && lastCleanupMs !== null && nowMs - lastCleanupMs < DAY_MS) return { ran: false, removed: [] };
        try {
          const files = await listAttachmentFiles(io, layout);
          const targets = planAttachmentCleanup(state.data, state.loadStatus, files, nowMs);
          const removed: string[] = [];
          for (const p of targets) if ((await removeAttachmentFile(io, layout, p)) === 'removed') removed.push(p);
          lastCleanupMs = nowMs;
          return { ran: true, removed };
        } catch {
          return { ran: false, removed: [] };
        }
      });
    },

    /**
     * Watch・ウィジェットの操作の取り込み。**`canDrainWatchOps`（`full` × `ok`）の時だけ**。反映して保存できた後で、`removeProcessedOps` の差し込み口を呼ぶ
     * （App Group の `ops/` のファイルを消す＝W-19）。`empty`・`blocked`・読み込み中は何もしない（操作を捨てない・ファイルを消さない）。
     * **削除の途中（`deleteIncomplete`）・保存の結果が分からない間（`saveUnknown`）も何もしない**（前の状態へ操作を当てて本体を書き直すと、ファイルにある新しい状態が消える。
     * 操作のファイルも消さない：次の読み込みが成功した後で取り込む）
     */
    drainWatchOps(ops: readonly WatchOp[]): Promise<{ drained: false } | { drained: true; results: WatchOpAck[] }> {
      return enqueue(async () => {
        if (state.deleteIncomplete || state.saveUnknown || !canDrainWatchOps(state.access, state.loadStatus)) return { drained: false as const };
        const res = applyWatchOps(state.data, ops, state.access, deps.now().toISOString());
        if (res.state !== state.data && (await commit(res.state)) !== 'ok') return { drained: false as const };
        try {
          await deps.hooks?.removeProcessedOps?.(ops.map((o) => o.opId));
        } catch {
          // ファイルを消せなくても、次の取り込みで重複除けが捨てる
        }
        return { drained: true as const, results: res.results };
      });
    },

    /**
     * PX-06：Pro+ のデータを全部消す（§5-3）。**利用者が確認した操作からだけ**（`confirmed: true`）。`canDeleteAllProPlusData` の組だけ
     * （`newer_version`・読み込み中は不可）に加えて、**`upsell`（Pro+ でなくデータが無い）でも Pro+ のファイルか添付が残っていれば通す**（全部が論理削除の失効者が消す手段：
     * `canDeleteProPlusDataNow`）。**印を書く前に、起動の時の続きと同じ調べ方（6つのファイル）で新しい版を確かめ、あれば拒否する**（`newer_version`。さもないと、印を書いた直後に
     * 落ちた次の起動が `blocked(newer_version)` で続きを拒み、印だけが残る出口の無い状態になる）。印を書けなければ何も消さない。
     * 手順 2〜7 で失敗したら印が残り、次の起動か、もう一度のこの操作で続きを流す。
     * **PX-08 の印が在る・読めない間は `not_allowed`**（通すと `empty` になって書けるようになり、新しいデータが次の門で消える）
     */
    deleteAll(confirm: { confirmed: true }): Promise<DeleteAllResult> {
      return enqueue(async (): Promise<DeleteAllResult> => {
        if (confirm?.confirmed !== true) return { ok: false, reason: 'not_confirmed' };
        const ls = state.loadStatus;
        if (ls.status === 'blocked' && ls.reason === 'newer_version') return { ok: false, reason: 'newer_version' };
        if (await allDataHolds()) return { ok: false, reason: 'not_allowed' };
        const residual = state.access === 'upsell' ? (await measureFilesPresent()) || state.deleteIncomplete : false;
        if (!canDeleteProPlusDataNow(state.access, ls, residual)) return { ok: false, reason: 'not_allowed' };
        if (await anyNewerVersionFile(io, layout)) return { ok: false, reason: 'newer_version' }; // 何も書かない・消さない（読めないファイルが在っても 6 つ全部を見る）
        const marker = await writeDeleteMarker(deleteDeps());
        if (marker === 'not_written') return { ok: false, reason: 'marker_failed' }; // 印が無いと確かめた＝何も消していない。通常に戻す
        if (marker === 'unsettled') {
          set({ deleteIncomplete: true }); // 印が残っているか読めない：削除の途中として書き込みを止める（開き直すと続きから削除する）
          return { ok: false, reason: 'failed' };
        }
        try {
          await runProPlusDeleteSteps(deleteDeps());
        } catch {
          set({ deleteIncomplete: true });
          return { ok: false, reason: 'failed' };
        }
        set({ status: 'ready', loadStatus: LOAD_EMPTY, blockedReason: null, data: EMPTY_PROPLUS_STATE_V2, deleteIncomplete: false, saveUnknown: false, source: null });
        set({ filesPresent: await measureFilesPresent() });
        return { ok: true };
      });
    },

    /**
     * PX-08 の門の手順 4：Pro+ のデータを全部消す。**起動の門（HD-06）からだけ**呼ぶ。権利と読み込みの状態に依らない。何度呼んでもよい。
     * `state` は読み込み前（`idle`）のまま・戻す（門の後の `load` が普通に動く）。口の 1 回は 10 秒まで・ファイルと kv が返らない時の上限は無い（門が持つ）
     */
    resetAll(confirm: { confirmed: true; keepNewShared?: boolean }): Promise<ResetAllResult> {
      return enqueue(() => resetAllJob(confirm));
    },

    /**
     * PX-07：旅行 1 件の Pro+ のデータを消す（§3-3）。**旅行の行を DB から消した後の流れ（HD-05）からだけ**呼ぶ。何度呼んでもよい。
     * `readSurvivingHistory` は job の中で呼ぶ（10 秒まで）：**その中から engine の操作を呼ばない**（時間切れまで列が止まる）。
     * ファイル・kv が返らない時の上限は無い（遅れて効くと次の保存と重なるため）。想定外の例外は握らず reject する
     */
    purgeTrip(tripId: number, readSurvivingHistory: ReadSurvivingHistory): Promise<PurgeTripResult> {
      return enqueue(() => purgeTripJob(tripId, readSurvivingHistory));
    },

    // ─── 派生の書き出しの計画（実際の予約・App Group への書き込みは W-16b・W-19） ───

    /**
     * 通知の予約の計画（`planNotifications`）。`access` と読み込みの状態は store の今の値。**削除の途中・保存の結果が分からない間は、データを信用できない状態
     * （`blocked` と同じ）として渡す**：`full` では `keep`（予約をそのままにする。前の状態で予約を同期し直して、ファイルにある新しいリマインダーの通知を取り消さない）。
     * アクセスが `full` でなければ全部の取り消し（データに依らない：INV-18）。
     * `endedTripIds`：終了した（アーカイブ済み）旅行の id（DB の `archived_at IS NOT NULL`。H-X25）。**必須**。呼び手（W-16b）が旅行の表から取って渡す
     * （Pro+ のデータのファイルは旅行の状態を持たない）。その旅行のリマインダーは予約しない・予約済みなら取り消す（`sync` の時）。データ（行）は消さない
     */
    planNotifications(scheduled: ScheduledMap, endedTripIds: ReadonlySet<number>): NotificationPlan {
      return planNotifications({ state: state.data, access: state.access, loadStatus: effectiveLoadStatus(), now: deps.now(), scheduled, endedTripIds });
    },

    /**
     * ウィジェットの射影の計画（`buildWidgetSnapshot`。`projectionWriteMode` に従う）。削除の途中・保存の結果が分からない間は `blocked` と同じ（`full` では書かない）。
     * `endedTripIds`（**必須**）：終了した旅行のリマインダーは「次のリマインダー」に出さない（通知の予約と同じ。H-X25）
     */
    planProjection(input: { trip: ProjectionTrip | null; tz: string | null; entitlementExpiresAt?: string | null; endedTripIds: ReadonlySet<number> }): WidgetSnapshotResult {
      return buildWidgetSnapshot({ state: state.data, access: state.access, loadStatus: effectiveLoadStatus(), now: deps.now(), ...input });
    },
  };
}

export type ProPlusEngine = ReturnType<typeof createProPlusEngine>;
