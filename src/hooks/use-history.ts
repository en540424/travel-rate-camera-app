import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useRef, useState } from 'react';

import { canSaveEntry } from '@/config/limits';
import type { CurrencyCode } from '@/constants/currencies';
import {
  clearHistory,
  clearHistoryForTrip,
  deleteHistory,
  getBudgetTotalsForTrip,
  getHistory,
  getHistoryCount,
  getHistoryCountForTrip,
  getHistoryForTrip,
  getImageUris,
  hasHistoryV8Columns,
  insertHistory,
  markPurchased as markPurchasedQuery,
  updateAmount as updateAmountQuery,
  updateCategory as updateCategoryQuery,
  updateEntryDate as updateEntryDateQuery,
  updateImageUri as updateImageUriQuery,
  updateMemo as updateMemoQuery,
} from '@/db/queries/history';
import type { HistoryRow } from '@/db/queries/history';
import { getTripById, getTripHomeCurrency } from '@/db/queries/trips';
import { useIsPro } from '@/hooks/use-purchases';
import { runSaveEntryFlow } from '@/hooks/use-history-core';
import type { RateProvenance } from '@/lib/fx/trip-rate-core';
import { useTripStore } from '@/stores/trip-store';
import { EMPTY_BUDGET_TOTALS, sumBudgetTotals, type BudgetTotals } from '@/utils/budget-core';

export function useHistory() {
  const db = useSQLiteContext();
  const isPro = useIsPro();
  const activeTrip = useTripStore((s) => s.activeTrip);

  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  /**
   * 現在の旅行の候補/購入済み件数・合計。表示用の`history`（最新500件）ではなく
   * SQL集計（全件）から作る。購入合計・残り予算はこちらを使う（501件目以降が集計から落ちない）。
   */
  const [budgetTotals, setBudgetTotals] = useState<BudgetTotals>(EMPTY_BUDGET_TOTALS);
  // 保存の直列化。setStateの反映を待たずに即判定するためrefで持つ（購入処理のpurchasingRefと同じ考え方）。
  const savingRef = useRef(false);

  const load = useCallback(async () => {
    // 初回MVPは保存上限を露出しない方針のため、表示件数はFREE_HISTORY_LIMIT（FREE_LIMITS.saves）で切らない（P0-04）。
    // Pro側と同じ上限(500)を無料版でも使う。FREE_LIMITS.saves自体は変更しない。
    const limit = 500;
    const [rows, count, totals] = await Promise.all([
      activeTrip ? getHistoryForTrip(db, activeTrip.id, limit) : getHistory(db, limit),
      activeTrip ? getHistoryCountForTrip(db, activeTrip.id) : getHistoryCount(db),
      // 旅行未選択時は保存もできないため、表示行からの集計で足りる
      // （全旅行の行が混ざり基準通貨も混ざり得るが、その合計の金額はどの画面にも出さない。件数だけ使う・GX-06 段階 c-2）
      activeTrip ? getBudgetTotalsForTrip(db, activeTrip.id) : null,
    ]);
    setHistory(rows);
    setTotalCount(count);
    setBudgetTotals(totals ?? sumBudgetTotals(rows));
  }, [db, activeTrip]);

  useEffect(() => {
    load().catch(console.error);
  }, [load]);

  /**
   * DB書き込み**成功後**の再読込。ここでの失敗（SELECT失敗）は書き込みの成否と無関係なので
   * 呼び出し側へ投げず記録だけする。投げると「DBは更新済みなのに保存失敗扱い」になり、
   * 編集画面側で保存済み写真を下書き扱いで削除する経路（Codex S2-4）が成立してしまう。
   */
  const reloadAfterWrite = useCallback(async () => {
    try {
      await load();
    } catch (e) {
      console.warn('[history reload after write]', e);
    }
  }, [load]);

  /**
   * 無料版は保存件数がFREE_LIMITS.saves以上ならブロックする（Proは無制限）。保存処理の唯一の入口。
   *
   * ■ 連打・並行呼び出し
   *   実行中にもう一度呼ばれた場合はDBへ触らず`{ blocked: false, busy: true }`を返す
   *   （呼び出し側は保存成功として扱わない）。上限判定はReact stateの`totalCount`ではなく、
   *   INSERT直前にDBから読み直した件数で行う（stateの反映遅れによる上限突破を防ぐ）。
   *   数える対象（現在の旅行の件数＝`getHistoryCountForTrip`）はこれまでと同じで変更しない。
   *
   * ■ 基準通貨の読み直し（SF4・設計書 §3-4）
   *   INSERT の直前に旅行の `target_currency` を DB から読み直し、画面が換算に使った基準通貨（`expectedHome`。省略時は
   *   使用中の旅行〈ストア〉の基準通貨）と違えば（旅行の行が読めない時も）保存せずに `TripHomeCurrencyChangedError` を投げる
   *   （記録は1件も増えない。保存する4つの値は変えない）。投げる前に使用中の旅行のストアを DB の行へ読み直し、
   *   画面が新しい基準通貨で計算し直せるようにする。レート（自動の値）の更新では拒否しない（設計書 §3-4）。
   *
   * ■ レートの出所（W-07・設計書 §4-2-4）
   *   `provenance` は画面が描画で作った `resolved` から保存の関数（`utils/save-values-core.ts`）が作った値。**受け取って `insertHistory` に渡すだけ**
   *   （ここで `resolveTripRate` を呼び直さない・時刻を取り直さない：INV-12）。`expectedHome` には画面が換算に使った基準通貨
   *   （`resolved.basis.home`）を渡す。渡さない呼び出しは出所なし（4列は NULL）。
   */
  async function addEntry(
    currency: CurrencyCode,
    foreignAmount: number,
    jpyAmount: number,
    rateUsed: number,
    memo?: string,
    imageUri?: string,
    isPurchased?: boolean,
    category?: string | null,
    expectedHome?: string,
    provenance?: RateProvenance,
  ): Promise<{ blocked: boolean; busy?: boolean }> {
    if (!activeTrip) return { blocked: false };
    if (savingRef.current) return { blocked: false, busy: true };
    savingRef.current = true;
    try {
      // 件数の確認 → 旅行の基準通貨の読み直し（SF4）→ INSERT の順序と拒否の規則は `runSaveEntryFlow`（use-history-core.ts）。
      // ここは依存（数える・読む・書く）を渡すだけ
      const tripId = activeTrip.id;
      // 出所を書く列があるか（版 7 の DB〈本番〉にはまだ無い）は、件数・SF4 の確認の**前**に確かめて `insertHistory` へ渡す。
      // SF4 の読み直しと INSERT の間に await を増やさない（W-07 検品の小-3。出所なしの保存は何も増えない）。失敗は「列なし」
      const v8Columns = provenance === undefined ? undefined : await hasHistoryV8Columns(db);
      const result = await runSaveEntryFlow(
        {
          countForTrip: () => getHistoryCountForTrip(db, tripId),
          canSave: (count) => canSaveEntry(isPro, count),
          readTripHome: () => getTripHomeCurrency(db, tripId),
          insert: () =>
            insertHistory(
              db,
              {
                currency,
                foreign_amount: foreignAmount,
                jpy_amount: jpyAmount,
                rate_used: rateUsed,
                trip_id: tripId,
              },
              memo,
              imageUri,
              isPurchased,
              category,
              provenance,
              v8Columns,
            ),
          onHomeChanged: async () => {
            const fresh = await getTripById(db, tripId);
            if (fresh) useTripStore.getState().setActiveTrip(fresh);
          },
        },
        { expectedHome, activeTripHome: activeTrip.target_currency, whenTripMissing: 'reject' },
      );
      if (result.blocked) return { blocked: true };
    } finally {
      savingRef.current = false;
    }
    await reloadAfterWrite();
    return { blocked: false };
  }

  async function removeEntry(id: number) {
    await deleteHistory(db, id);
    await reloadAfterWrite();
  }

  /**
   * 現在の旅行（なければ全件）の履歴を削除する。
   * 戻り値は削除した記録が参照していた写真URI。**DB削除が成功した後**に呼び出し側がfileを片付ける
   * （fileを先に消してDB削除が失敗すると「記録は残るのに写真だけ無い」状態になるため、順序を逆にしない）。
   */
  async function clearAll(): Promise<{ imageUris: string[] }> {
    const tripId = activeTrip?.id ?? null;
    const imageUris = await getImageUris(db, tripId);
    if (tripId != null) {
      await clearHistoryForTrip(db, tripId);
    } else {
      await clearHistory(db);
    }
    await reloadAfterWrite();
    return { imageUris };
  }

  async function togglePurchased(id: number, currentValue: 0 | 1) {
    await markPurchasedQuery(db, id, currentValue === 0);
    await reloadAfterWrite();
  }

  async function updateAmount(id: number, foreignAmount: number, jpyAmount: number) {
    await updateAmountQuery(db, id, foreignAmount, jpyAmount);
    await reloadAfterWrite();
  }

  async function updateMemo(id: number, memo: string | null) {
    await updateMemoQuery(db, id, memo);
    await reloadAfterWrite();
  }

  async function updateEntryDate(id: number, entryDate: string | null) {
    await updateEntryDateQuery(db, id, entryDate);
    await reloadAfterWrite();
  }

  /** カテゴリーを更新（null で未分類へ戻す） */
  async function updateCategory(id: number, category: string | null) {
    await updateCategoryQuery(db, id, category);
    await reloadAfterWrite();
  }

  async function updateImageUri(id: number, imageUri: string | null) {
    await updateImageUriQuery(db, id, imageUri);
    await reloadAfterWrite();
  }

  const isAtFreeLimit = !canSaveEntry(isPro, totalCount);

  return {
    history,
    totalCount,
    budgetTotals,
    isAtFreeLimit,
    addEntry,
    removeEntry,
    clearAll,
    togglePurchased,
    updateAmount,
    updateMemo,
    updateEntryDate,
    updateImageUri,
    updateCategory,
    reload: load,
  };
}
