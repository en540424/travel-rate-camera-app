/**
 * 記録を1件保存する流れ（`addEntry` の本体。W-07 独立検品の新中-1・設計書 §4-2-4）。
 *
 * `hooks/use-history.ts` の `addEntry` から切り出した、**依存を引数で受け取る関数**（W-08 の `trip-write-flow.ts` と同じ形）。
 * react・zustand・expo-sqlite の実体を import しない（DB・上限の判定・store への入れ方は呼び手が渡す）ので、node の試験で
 * 版 7・版 8 の本物の DB（node:sqlite）に対して、本物の関数をそのまま動かして確かめられる（`history-save-flow-w07.test.mjs`）。hook は結ぶだけ。
 *
 * 順（SQL の発行の順。版 7 の保存は変更前〈`4f64935`〉と同じ）：
 *   ①列の確認（`PRAGMA table_info`。出所を渡された時だけ）→ ②件数 → ③旅行の基準通貨の読み直し（SF4）→ ④INSERT → ⑤再読み込み
 *   **③と④の間に await を増やさない**（列の確認を②の前に置くのはそのため。W-07 検品の小-3）。
 *
 * 規則：
 * - 保存の直列化：実行中にもう一度呼ばれたら DB に触れず `{ blocked: false, busy: true }`。例外の時も直列化の印は戻す
 * - 件数の上限は INSERT 直前に DB から読み直した件数で判定する（React の state は使わない）。上限なら `{ blocked: true }`・記録は増えない
 * - 基準通貨が食い違う・旅行の行が読めない時は INSERT せず `TripHomeCurrencyChangedError`（`use-history-core.ts` の `runSaveEntryFlow`）
 * - 書き込みが成功した後の再読み込みの失敗は呼び手（`reloadAfterWrite`）が握る（ここは書き込みの成否だけを返す）
 * - 出所（`provenance`）は**受け取って `insertHistory` に渡すだけ**。`resolveTripRate` を呼ばず、時刻も取らない（INV-12）
 */
import type { SQLiteDatabase } from 'expo-sqlite';

import type { CurrencyCode } from '@/constants/currencies';
import { getHistoryCountForTrip, hasHistoryV8Columns, insertHistory } from '@/db/queries/history';
import { getTripById, getTripHomeCurrency, type TripRow } from '@/db/queries/trips';
import { runSaveEntryFlow } from '@/hooks/use-history-core';
import type { RateProvenance } from '@/lib/fx/trip-rate-core';

/** 呼び手（hook）が渡す依存 */
export interface HistorySaveDeps {
  db: SQLiteDatabase;
  /** 件数で保存してよいか（無料版の上限。hook は `canSaveEntry(isPro, count)` を渡す） */
  canSave: (count: number) => boolean;
  /** 保存の直列化の印（hook は `useRef(false)` を渡す） */
  saving: { current: boolean };
  /** 基準通貨が食い違った時に、読み直した旅行の行を使用中の旅行の store へ入れる（失敗しても保存の拒否は変わらない） */
  setActiveTrip: (trip: TripRow) => void;
  /** 書き込み成功後の再読み込み（失敗は呼び手が握る） */
  reloadAfterWrite: () => Promise<void>;
}

/** 使用中の旅行（`id` と、画面が換算に使った基準通貨の既定） */
export interface HistorySaveTrip {
  id: number;
  target_currency: string;
}

/** 保存する値。`addEntry` の引数と同じ並びの名前つき */
export interface HistorySaveInput {
  currency: CurrencyCode;
  foreignAmount: number;
  jpyAmount: number;
  rateUsed: number;
  memo?: string;
  imageUri?: string;
  isPurchased?: boolean;
  category?: string | null;
  /** 画面が換算に使った基準通貨（`resolved.basis.home`）。渡さなければ使用中の旅行の基準通貨 */
  expectedHome?: string;
  provenance?: RateProvenance;
}

export async function saveHistoryEntry(
  deps: HistorySaveDeps,
  activeTrip: HistorySaveTrip | null | undefined,
  input: HistorySaveInput,
): Promise<{ blocked: boolean; busy?: boolean }> {
  if (!activeTrip) return { blocked: false };
  if (deps.saving.current) return { blocked: false, busy: true };
  deps.saving.current = true;
  try {
    const { db } = deps;
    const tripId = activeTrip.id;
    // 出所を書く列があるか（版 7 の DB〈本番〉にはまだ無い）は、件数・SF4 の確認の**前**に確かめて `insertHistory` へ渡す。
    // SF4 の読み直しと INSERT の間に await を増やさない。出所なしの保存は何も増えない。失敗は「列なし」
    const v8Columns = input.provenance === undefined ? undefined : await hasHistoryV8Columns(db);
    const result = await runSaveEntryFlow(
      {
        countForTrip: () => getHistoryCountForTrip(db, tripId),
        canSave: deps.canSave,
        readTripHome: () => getTripHomeCurrency(db, tripId),
        insert: () =>
          insertHistory(
            db,
            {
              currency: input.currency,
              foreign_amount: input.foreignAmount,
              jpy_amount: input.jpyAmount,
              rate_used: input.rateUsed,
              trip_id: tripId,
            },
            input.memo,
            input.imageUri,
            input.isPurchased,
            input.category,
            input.provenance,
            v8Columns,
          ),
        onHomeChanged: async () => {
          const fresh = await getTripById(db, tripId);
          if (fresh) deps.setActiveTrip(fresh);
        },
      },
      { expectedHome: input.expectedHome, activeTripHome: activeTrip.target_currency, whenTripMissing: 'reject' },
    );
    if (result.blocked) return { blocked: true };
  } finally {
    deps.saving.current = false;
  }
  await deps.reloadAfterWrite();
  return { blocked: false };
}
