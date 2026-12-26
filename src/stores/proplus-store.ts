/**
 * Pro+のデータの状態（版 2：場所・記録との紐付け・予定・メモ・持ち物と買い物・リマインダー・添付）。
 * 操作・読み込み・保存・入口の権限の検査・添付・掃除・PX-06 の中身は `lib/proplus/proplus-engine-core.ts`（React・expo に依らない・偽の入出力でテスト済み）。
 * ここは、その状態を React（zustand）へ渡すだけ。実体の入出力は `lib/proplus/proplus-storage.ts`（Web は `.web.ts`）。設計書 §5-3・§6-3。
 *
 * - 操作と保存は1本の列で順番に流す。連打しても保存が重ならず、一時ファイルを取り合わない
 * - 保存に失敗したら状態を戻し、呼び出し側へエラーを返す（画面は保存されたと誤認しない）
 * - **読み込めないファイルがある時（`blocked`）・読み込み中は、書き込み・削除をしない**（掃除・Watch の取り込みも）。`status` は今までの `idle`・`loading`・
 *   `ready`（`ok`・`empty`）・`blocked`。詳しい状態は `loadStatus`（`loading`・`ok`・`empty`・`blocked`）
 * - **書き込みの入口で権利（`access`）を検査する**（INV-24）：`full` でなければ `apply` は操作を呼ばず `proplus.error.readOnly` を返す。
 *   `access` は ルートの `ProPlusBoot`（`hooks/use-proplus.ts`）が入れる。入れるまでは `hidden`（閉じる側）
 */
import { create } from 'zustand';

import { getT } from '@/i18n';
import { notificationBridge } from '@/lib/proplus/notification-bridge';
import {
  createProPlusEngine, proPlusOps as proPlusOpsV2, type AddAttachmentRequest, type AttachmentResult, type DeleteAllResult, type ProPlusEngine,
  type OpResultV2, type ProPlusEngineState, type ProPlusStatus, type PurgeTripResult, type ReadSurvivingHistory, type ResetAllResult,
} from '@/lib/proplus/proplus-engine-core';
import type { ProPlusAccess } from '@/lib/proplus/proplus-access-core';
import type { NotificationCancel, NotificationPlan, ScheduledMap } from '@/lib/proplus/proplus-notifications-core';
import type { ProjectionTrip, WidgetSnapshotResult, WidgetSnapshotV1 } from '@/lib/proplus/proplus-projection-core';
import { makeProPlusActions } from '@/lib/proplus/proplus-store-actions-core';
import { proPlusPlatform } from '@/lib/proplus/proplus-storage';
import { onRecordsDeleted } from '@/lib/proplus/record-delete-signal';
import { newLocalId, type OpContext } from '@/lib/proplus/proplus-store-core';
import { shareInbox } from '@/lib/proplus/share-inbox';
import type { ProPlusStateV2 } from '@/lib/proplus/proplus-v2-core';
import type { WatchOp, WatchOpAck } from '@/lib/proplus/proplus-watch-ops-core';
import { appleCompanion } from '@/lib/proplus/widget-bridge';

// ウィジェット・Watch の控えを消す口（PX-06・PX-08 の手順 6）。起動の門の削除は画面より先に動くので、ここで付ける。橋渡しが無い Build では付けない
const companion = appleCompanion();
// 通知の予約を取り消す口（W-16b。PX-06・PX-07・PX-08）。部品が無い Build では付けない
const notifications = notificationBridge();
// 共有メニューの受け箱（PP-09-C）も同じ手順 6 で消す。条件は橋渡しと同じ
const inbox = shareInbox();

const engine: ProPlusEngine = createProPlusEngine({
  ...proPlusPlatform,
  now: () => new Date(),
  newId: newLocalId,
  getT,
  hooks: companion || inbox || notifications ? {
    ...(notifications ? {
      cancelNotifications: (cancel: NotificationCancel[]) => notifications.cancel(cancel),
      cancelAllNotifications: () => notifications.cancelAll(engine.getState().data),
    } : {}),
    ...(companion ? {
      replaceProjection: (snapshot: WidgetSnapshotV1) => companion.replaceProjection(snapshot.access, engine.getState().data),
    } : {}),
    // 受け箱が失敗しても橋渡しは試し、失敗は投げる（印が残り、続きが流れる）。受け箱が先（Watch への送りは待つ事がある）
    // `resume`：削除の続きの回。受け箱は、削除を始めた後に共有された物を残す
    ...(companion || inbox ? {
      clearWatchData: async (resume?: { startedAt: string }) => {
        try {
          inbox?.removeAll(resume ? Date.parse(resume.startedAt) : undefined);
        } finally {
          await companion?.clearWatchData();
        }
      },
    } : {}),
  } : undefined,
});

type ProPlusStore = Pick<ProPlusEngineState, 'loadStatus' | 'access' | 'deleteIncomplete' | 'saveUnknown' | 'filesPresent' | 'source'> & {
  status: ProPlusStatus;
  blockedReason: string | null;
  data: ProPlusStateV2;
  /** 読み込む（PX-06 の印があれば続きを流してから）。最初の1回と、`blocked(read_error)`・保存の結果が分からない時の呼び直し。投げない */
  load: () => Promise<void>;
  /** 純粋な操作を適用して保存する。保存に失敗したら元に戻してエラーを返す。入口の検査を通らない時は操作を呼ばない */
  apply: <T>(op: (s: ProPlusStateV2, c: OpContext) => OpResultV2<T>) => Promise<OpResultV2<T>>;
  /**
   * 記録の削除後に、消えた記録への紐付けを整理する。**全旅行の記録IDを渡すこと**
   * （一部だけを渡すと、渡さなかった記録の結び付きが外れる）。記録の削除の合図で呼ぶ（このファイルの末尾）
   */
  reconcileAllRecords: ProPlusEngine['reconcileAllRecords'];
  setAccess: (access: ProPlusAccess) => void;
  /** PX-06。**確認の画面の後の利用者の操作からだけ**呼ぶ（自動で呼ばない） */
  deleteAllData: (confirm: { confirmed: true }) => Promise<DeleteAllResult>;
  /** PX-08：Pro+ のデータを全部消す。**起動の門からだけ**呼ぶ（`started` の印を engine が読み直す。権利は条件にしない） */
  resetAllData: (confirm: { confirmed: true; keepNewShared?: boolean }) => Promise<ResetAllResult>;
  /** PX-07：旅行 1 件の Pro+ のデータを消す（`stale_memory` の時は `load` してからもう 1 回）。**旅行の完全削除の流れからだけ**呼ぶ（権利は条件にしない） */
  purgeTrip: (tripId: number, readSurvivingHistory: ReadSurvivingHistory) => Promise<PurgeTripResult>;
  addAttachmentFile: (req: AddAttachmentRequest) => Promise<AttachmentResult>;
  deleteAttachmentFile: (id: string) => ReturnType<typeof engine.deleteAttachmentFile>;
  /** 添付の掃除（読み込みが `ok` の時だけ・同じ起動で24時間に1回まで） */
  runCleanup: () => Promise<{ ran: boolean; removed: string[] }>;
  /** Watch・ウィジェットの操作の取り込み（`full` × `ok` の時だけ。W-19 が呼ぶ） */
  drainWatchOps: (ops: readonly WatchOp[]) => Promise<{ drained: false } | { drained: true; results: WatchOpAck[] }>;
  /**
   * 通知の予約の計画（W-16b が呼ぶ）・射影の計画（W-19 が呼ぶ）。**`endedTripIds`（終了した旅行の id。DB の `archived_at IS NOT NULL`）は必須**：
   * 終了した旅行のリマインダーは鳴らさない・射影に出さない（H-X25）。渡し忘れを型で止める（空の集合を既定にしない）
   */
  planNotifications: (scheduled: ScheduledMap, endedTripIds: ReadonlySet<number>) => NotificationPlan;
  planProjection: (input: { trip: ProjectionTrip | null; tz: string | null; entitlementExpiresAt?: string | null; endedTripIds: ReadonlySet<number> }) => WidgetSnapshotResult;
};

function view(s: ProPlusEngineState) {
  return {
    status: s.status, loadStatus: s.loadStatus, blockedReason: s.blockedReason, data: s.data, access: s.access,
    deleteIncomplete: s.deleteIncomplete, saveUnknown: s.saveUnknown, filesPresent: s.filesPresent, source: s.source,
  };
}

/**
 * PX-06 の後は、`cache` の添付の写しも消す（削除の結果がどれでも。確認つきの操作）。engine の手順には入れず、片付けは待たない（結果と失敗は削除のまま）
 */
function thenRemoveAttachmentCopies<A, R>(action: (arg: A) => Promise<R>): (arg: A) => Promise<R> {
  return (arg) => action(arg).finally(() => {
    void import('@/lib/proplus/attachment-share').then((m) => m.removeAttachmentCopies()).catch(() => undefined);
  });
}

export const useProPlusStore = create<ProPlusStore>((set) => {
  engine.subscribe(() => set(view(engine.getState())));
  return {
    ...view(engine.getState()),
    ...makeProPlusActions(engine),
    // 削除の配線はそのまま（引数も結果も触らない）。後ろに写しの片付けを足すだけ
    deleteAllData: thenRemoveAttachmentCopies(makeProPlusActions(engine).deleteAllData),
  };
});

// 記録を消した後の、場所との結び付きの片付け（H-X82 ③）。失敗しても記録の削除には響かせない（次の削除の時にまた合わせる）
onRecordsDeleted((read) => useProPlusStore.getState().reconcileAllRecords(read).catch(() => undefined));

export const proPlusOps = proPlusOpsV2;
