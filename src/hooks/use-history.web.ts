// Web版履歴フック: expo-sqlite を使わず localStorage にフォールバック。
// Metro は .web.ts を Web ビルドで優先採用するため、
// use-history.ts（expo-sqlite 使用）は iOS/Android のみで使われる。
import { useCallback, useEffect, useRef, useState } from 'react';

import { canSaveEntry } from '@/config/limits';
import type { CurrencyCode } from '@/constants/currencies';
import { HISTORY_LIST_LIMIT, type HistoryRow, type StoredHistoryRow } from '@/db/queries/history';
import { runSaveEntryFlow } from '@/hooks/use-history-core';
import {
  buildWebHistoryRow,
  entryDateRows,
  storedHistoryRowFromJson,
  togglePurchasedRows,
  type StoredHistoryJson,
} from '@/hooks/use-history-web-rows-core';
import { readDeviceTimeZoneName } from '@/lib/device-time-zone';
import type { RateProvenance } from '@/lib/fx/trip-rate-core';
import { useIsPro } from '@/hooks/use-purchases';
import { useTripStore } from '@/stores/trip-store';
import { EMPTY_BUDGET_TOTALS, sumBudgetTotals, type BudgetTotals } from '@/utils/budget-core';
import {
  attachHomeCurrencyFromTrips,
  budgetTotalsForHome,
  homeCurrencyOfTrip,
  stripHomeCurrency,
  tripHomesFromJson,
} from '@/utils/home-currency-core';

const STORAGE_KEY = 'travelrate:history';
/** 旅行の保存先（`use-trips.ts` の `STORAGE_KEY` と同じ）。記録の基準通貨を引くためだけに読む */
const TRIPS_STORAGE_KEY = 'travelrate:trips';

let idCounter = Date.now();

function loadAll(): StoredHistoryRow[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    // 欄の写し（v8 の6欄を落とさない）は `use-history-web-rows-core.ts`（`use-all-history.web.ts` と同じ1つの関数）。写さないと、次の書き戻し（`persistAll`）で全記録の出所・現地の情報が消える
    return (JSON.parse(raw) as StoredHistoryJson[]).map((r) => storedHistoryRowFromJson(r));
  } catch {
    return [];
  }
}

/** 記録の基準通貨を引くための旅行（id と基準通貨だけ）。localStorage が使えない時は空（全記録を 'JPY' と読む） */
function loadTripHomes(): { id: number; target_currency: unknown }[] {
  try {
    return tripHomesFromJson(localStorage.getItem(TRIPS_STORAGE_KEY));
  } catch {
    return [];
  }
}

/** 読み出し専用の `home_currency` は書かない（型では余分なキーを止められないので実行時に落とす。設計書 §13） */
function persistAll(rows: readonly StoredHistoryRow[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(rows.map(stripHomeCurrency)));
  } catch {}
}

export function useHistory() {
  const isPro = useIsPro();
  const activeTrip = useTripStore((s) => s.activeTrip);
  const [history, setHistoryState] = useState<HistoryRow[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  // 現在の旅行の全件から集計（native版のSQL集計と同じ意味）
  const [budgetTotals, setBudgetTotals] = useState<BudgetTotals>(EMPTY_BUDGET_TOTALS);
  // 保存の直列化（native版と同じ契約。実行中は busy を返す）
  const savingRef = useRef(false);

  const load = useCallback(() => {
    const all = loadAll();
    const rows = activeTrip
      ? all.filter((r) => r.trip_id === activeTrip.id)
      : all;
    setTotalCount(rows.length);
    // 記録の基準通貨は、記録と同じ同期処理の中で読んだ旅行から引く（store の activeTrip は使わない。GX-06 段階 a）
    const tripHomes = loadTripHomes();
    // 合計は旅行の基準通貨の桁で（小数の基準通貨だけ最小単位で足す。GX-06 段階 c-2）。
    // 旅行が選ばれていない時は全旅行の行が混ざるが、その合計の金額はどの画面にも出さない（件数だけ使う）ので今の式のまま
    setBudgetTotals(
      activeTrip ? budgetTotalsForHome(rows, homeCurrencyOfTrip(activeTrip.id, tripHomes)) : sumBudgetTotals(rows),
    );
    // 初回MVPは保存上限を露出しない方針のため、表示件数はFREE_HISTORY_LIMIT（FREE_LIMITS.saves）で切らない（P0-04）。
    const limit = HISTORY_LIST_LIMIT;
    setHistoryState(
      attachHomeCurrencyFromTrips(rows.slice(0, limit), tripHomes),
    );
  }, [activeTrip]);

  useEffect(() => {
    load();
  }, [load]);

  /** 無料版は保存件数がFREE_LIMITS.saves以上ならブロックする（Proは無制限）。保存処理の唯一の入口。 */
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
      // 件数の確認（stateではなく保存直前の実件数）→ 旅行の基準通貨の読み直し（SF4）→ 書く、の順序と拒否の規則は
      // `runSaveEntryFlow`（use-history-core.ts。native版と同じ契約）。ここは依存を渡すだけ。
      // 旅行の行が localStorage に無い時（保存先が使えない環境）は比べられないので止めない（`whenTripMissing: 'allow'`）
      const tripId = activeTrip.id;
      const result = await runSaveEntryFlow(
        {
          countForTrip: () => loadAll().filter((r) => r.trip_id === tripId).length,
          canSave: (count) => canSaveEntry(isPro, count),
          readTripHome: () => loadTripHomes().find((t) => t.id === tripId)?.target_currency,
          insert: () => {
            // 行の組み立ては `use-history-web-rows-core.ts` の `buildWebHistoryRow`：`created_at`・時差・名前を同じ1つの `Date` から作り（native の `insertHistory` と同じ。同期）、
            // 出所は `insertHistory` と同じ検査（形が正しくなければ何も書かずに投げる）。`persistAll` はその後
            const entry = buildWebHistoryRow(
              { id: idCounter++, currency, foreignAmount, jpyAmount, rateUsed, tripId, isPurchased, memo, imageUri, category, provenance },
              new Date(),
              readDeviceTimeZoneName,
            );
            persistAll([entry, ...loadAll()]);
          },
        },
        { expectedHome, activeTripHome: activeTrip.target_currency, whenTripMissing: 'allow' },
      );
      if (result.blocked) return { blocked: true };
    } finally {
      savingRef.current = false;
    }
    load();
    return { blocked: false };
  }

  async function removeEntry(id: number) {
    persistAll(loadAll().filter((r) => r.id !== id));
    load();
  }

  /** native版と同じ契約：削除した記録の写真URIを返す（Webでは写真fileは扱わないが形を揃える） */
  async function clearAll(): Promise<{ imageUris: string[] }> {
    const all = loadAll();
    const target = activeTrip ? all.filter((r) => r.trip_id === activeTrip.id) : all;
    const imageUris = Array.from(new Set(target.map((r) => r.image_uri).filter((u): u is string => !!u)));
    if (activeTrip) {
      persistAll(all.filter((r) => r.trip_id !== activeTrip.id));
    } else {
      persistAll([]);
    }
    load();
    return { imageUris };
  }

  async function togglePurchased(id: number, currentValue: 0 | 1) {
    const now = new Date().toISOString().replace('T', ' ').slice(0, 19);
    // 書き換えは `togglePurchasedRows`（購入の欄だけ。時差・名前は触れない）
    persistAll(togglePurchasedRows(loadAll(), id, currentValue, now));
    load();
  }

  async function updateAmount(id: number, foreignAmount: number, jpyAmount: number) {
    const now = new Date().toISOString().replace('T', ' ').slice(0, 19);
    persistAll(
      loadAll().map((r) =>
        r.id === id
          ? { ...r, foreign_amount: foreignAmount, jpy_amount: jpyAmount, updated_at: now }
          : r,
      ),
    );
    load();
  }

  async function updateMemo(id: number, memo: string | null) {
    const now = new Date().toISOString().replace('T', ' ').slice(0, 19);
    persistAll(
      loadAll().map((r) =>
        r.id === id ? { ...r, memo, updated_at: now } : r,
      ),
    );
    load();
  }

  async function updateEntryDate(id: number, entryDate: string | null) {
    const now = new Date().toISOString().replace('T', ' ').slice(0, 19);
    // 書き換えは `entryDateRows`（記録日だけ。保存時の時差・名前は書き換えない）
    persistAll(entryDateRows(loadAll(), id, entryDate, now));
    load();
  }

  async function updateImageUri(id: number, imageUri: string | null) {
    const now = new Date().toISOString().replace('T', ' ').slice(0, 19);
    persistAll(
      loadAll().map((r) =>
        r.id === id ? { ...r, image_uri: imageUri, updated_at: now } : r,
      ),
    );
    load();
  }

  /** カテゴリーを更新（null で未分類へ戻す） */
  async function updateCategory(id: number, category: string | null) {
    const now = new Date().toISOString().replace('T', ' ').slice(0, 19);
    persistAll(
      loadAll().map((r) =>
        r.id === id ? { ...r, category, updated_at: now } : r,
      ),
    );
    load();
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
