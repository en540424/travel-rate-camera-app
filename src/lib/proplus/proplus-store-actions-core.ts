/**
 * store（`stores/proplus-store.ts`）が画面へ出す操作の配線（React・zustand・expo に依らない）。store はこれを展開するだけ。
 * 配線を純粋な関数に出したのは、**確認の引数（`{ confirmed: true }`）をそのまま engine へ渡す**ことを偽の入出力で確かめるため（H5。
 * 呼び手が確認していないのに常に `{ confirmed: true }` を渡す配線にすると、確認なしで全データの削除が走る）。
 */
import type { ProPlusEngine } from './proplus-engine-core';

export function makeProPlusActions(engine: ProPlusEngine) {
  return {
    load: () => engine.load(),
    apply: engine.apply,
    reconcileAllRecords: (records: Parameters<ProPlusEngine['reconcileAllRecords']>[0]) => engine.reconcileAllRecords(records),
    setAccess: (access: Parameters<ProPlusEngine['setAccess']>[0]) => engine.setAccess(access),
    /** PX-06。引数は呼び手のものをそのまま渡す（ここで `{ confirmed: true }` を作らない） */
    deleteAllData: (confirm: { confirmed: true }) => engine.deleteAll(confirm),
    /** PX-08（起動の門だけ）。引数は呼び手のものをそのまま渡す（ここで `{ confirmed: true }` を作らない） */
    resetAllData: (confirm: { confirmed: true; keepNewShared?: boolean }) => engine.resetAll(confirm),
    /** PX-07。引数は呼び手のものをそのまま渡す（ここで空の対応表を作らない） */
    purgeTrip: (tripId: Parameters<ProPlusEngine['purgeTrip']>[0], readSurvivingHistory: Parameters<ProPlusEngine['purgeTrip']>[1]) => engine.purgeTrip(tripId, readSurvivingHistory),
    addAttachmentFile: (req: Parameters<ProPlusEngine['addAttachmentFile']>[0]) => engine.addAttachmentFile(req),
    deleteAttachmentFile: (id: string) => engine.deleteAttachmentFile(id),
    runCleanup: () => engine.runCleanup(),
    drainWatchOps: (ops: Parameters<ProPlusEngine['drainWatchOps']>[0]) => engine.drainWatchOps(ops),
    /** `endedTripIds`（終了した旅行の id。H-X25）は呼び手のものをそのまま渡す（ここで空の集合を作らない） */
    planNotifications: (scheduled: Parameters<ProPlusEngine['planNotifications']>[0], endedTripIds: Parameters<ProPlusEngine['planNotifications']>[1]) => engine.planNotifications(scheduled, endedTripIds),
    planProjection: (input: Parameters<ProPlusEngine['planProjection']>[0]) => engine.planProjection(input),
  };
}
