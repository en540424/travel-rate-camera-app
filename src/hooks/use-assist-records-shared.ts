/**
 * PP-09 記録の分類の読み書きの、ネイティブと Web で同じ部分。口（`AssistRecordIo`）だけを `use-assist-records.ts`（SQLite）と
 * `use-assist-records.web.ts`（localStorage）が渡す。
 * - 相談を開ける時だけ置く（画面の本体の中で呼ぶ）。画面に戻るたび・書いた後に読み直す。前の旅行の結果は捨てる
 * - 読み込み中・読めないを「0 件」にしない
 * - 書く直前の可否は、描画の時の値でなく、今の store を読む（権利が切れると画面の本体は外れるが、押した書き込みは続いているため）
 */
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { isTripReadOnly } from '@/config/limits';
import { useIsPro } from '@/hooks/use-purchases';
import {
  settleUnknownRecords, writeRecordCategories,
  type AssistRecordIo, type AssistRecordItem, type AssistRecordKind, type AssistRecordOutcome, type AssistRecordRow,
} from '@/lib/proplus/assist-records-core';
import { useDeletedTripsStore } from '@/stores/deleted-trips-store';
import { useProPlusStore } from '@/stores/proplus-store';
import { useTripStore } from '@/stores/trip-store';

export type AssistRecords = {
  status: 'loading' | 'failed' | 'ready';
  /** `ready` でなければ空 */
  rows: readonly AssistRecordRow[];
  /** 閲覧のみの旅行（書けない） */
  readOnly: boolean;
  write: (kind: AssistRecordKind, items: readonly AssistRecordItem[]) => Promise<AssistRecordOutcome[]>;
  settle: (kind: AssistRecordKind, outcomes: readonly AssistRecordOutcome[]) => Promise<AssistRecordOutcome[]>;
  reload: () => void;
};

type Read = { tripId: number; revision: number } & ({ status: 'ready'; rows: AssistRecordRow[] } | { status: 'failed' });

const NONE: readonly AssistRecordRow[] = [];

export function useAssistRecordsFrom(io: AssistRecordIo, tripId: number): AssistRecords {
  const isPro = useIsPro();
  const activeTrip = useTripStore((s) => s.activeTrip);
  const recordingTripId = activeTrip != null && activeTrip.archived_at == null ? activeTrip.id : null;
  const isProRef = useRef(isPro);
  useEffect(() => { isProRef.current = isPro; }, [isPro]);
  const [read, setRead] = useState<Read | null>(null);
  /** 書くたび・読み直しを頼むたびに進める。前の番号の読み取りは古い */
  const [revision, setRevision] = useState(0);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      io.list(tripId).then(
        (rows) => { if (alive) setRead({ tripId, revision, status: 'ready', rows }); },
        () => { if (alive) setRead({ tripId, revision, status: 'failed' }); },
      );
      return () => { alive = false; };
    }, [io, tripId, revision]),
  );

  const mayWrite = useCallback((): boolean => {
    const plus = useProPlusStore.getState();
    const active = useTripStore.getState().activeTrip;
    return plus.access === 'full' && (plus.loadStatus.status === 'ok' || plus.loadStatus.status === 'empty') && !plus.deleteIncomplete
      && !plus.saveUnknown && !useDeletedTripsStore.getState().ids.has(tripId)
      && !isTripReadOnly(isProRef.current, tripId, active != null && active.archived_at == null ? active.id : null);
  }, [tripId]);

  const write = useCallback(async (kind: AssistRecordKind, items: readonly AssistRecordItem[]) => {
    const out = await writeRecordCategories(io, kind, tripId, items, mayWrite);
    setRevision((n) => n + 1);
    return out;
  }, [io, tripId, mayWrite]);
  const settle = useCallback(
    (kind: AssistRecordKind, outcomes: readonly AssistRecordOutcome[]) => settleUnknownRecords(io, kind, tripId, outcomes),
    [io, tripId],
  );

  /** 一覧をもう一度読む（書かない） */
  const reload = useCallback(() => setRevision((n) => n + 1), []);

  const current = read !== null && read.tripId === tripId && read.revision === revision ? read : null;
  const status = current === null ? 'loading' : current.status;
  const rows = current?.status === 'ready' ? current.rows : NONE;
  const readOnly = isTripReadOnly(isPro, tripId, recordingTripId);
  return useMemo(() => ({ status, rows, readOnly, write, settle, reload }), [status, rows, readOnly, write, settle, reload]);
}
