// Web用: expo-sqlite を使わず localStorage にフォールバック。
// Metro は .native.ts を iOS/Android で優先採用するため、
// use-trips.native.ts（expo-sqlite 使用）はネイティブのみで使われる。
import { useCallback, useEffect } from 'react';

import { canCreateTrip, canRestoreTrip, canSwitchTrip, isTripReadOnly } from '@/config/limits';
import { nextTripColor, type TripColorId } from '@/config/trip-colors';
import { copyCoverColumns } from '@/config/trip-cover';
import type { CurrencyCode } from '@/constants/currencies';
import type { TripRow } from '@/db/queries/trips';
import { assertNewTripColor, fillTripColors } from '@/db/queries/trip-color';
import { assertAutoRateForNewTrip, autoTripColumns, type AutoRateValue } from '@/db/queries/trip-auto-rate';
import { createWebTripOps, type TripStoreDeps } from '@/db/queries/trip-write-flow';
import { assertNewTripHome, hasAnyTripDataFromWeb } from '@/db/queries/trips-core';
import { useIsPro } from '@/hooks/use-purchases';
import { applyActiveTrip } from '@/lib/hard-delete/active-after-removal-core';
import { useSettingsStore } from '@/stores/settings-store';
import { useTripStore } from '@/stores/trip-store';
import { resolveRecordingTripId, sortLiveTrips } from '@/utils/trip-recording-core';

const STORAGE_KEY = 'travelrate:trips';
/** 記録の保存先（`use-history.web.ts` の `STORAGE_KEY` と同じ）。基準通貨を変える前に旅行の記録を数えるためだけに読む */
const HISTORY_STORAGE_KEY = 'travelrate:history';
let idCounter = Date.now();

function loadAll(): TripRow[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    return fillTripColors((JSON.parse(raw) as Partial<TripRow>[]).map((t) => ({
      id: t.id ?? 0,
      name: t.name ?? '',
      base_currency: (t.base_currency ?? (t as Record<string, unknown>).currency ?? 'USD') as CurrencyCode,
      target_currency: t.target_currency ?? 'JPY',
      manual_rate: t.manual_rate ?? (t as Record<string, unknown>).rate as number ?? 0,
      budget_jpy: t.budget_jpy ?? 0,
      started_at: t.started_at ?? null,
      ended_at: t.ended_at ?? null,
      is_active: (t.is_active === 1 ? 1 : 0) as 0 | 1,
      created_at: t.created_at ?? '',
      updated_at: t.updated_at ?? t.created_at ?? '',
      archived_at: t.archived_at ?? null,
      // v8 の7欄（W-08・T-FX-7）：写さないと、次の書き戻し（`persistAll` は全行を書く）で自動の値が消える
      rate_mode: t.rate_mode ?? null,
      auto_rate: t.auto_rate ?? null,
      auto_rate_local: t.auto_rate_local ?? null,
      auto_rate_home: t.auto_rate_home ?? null,
      auto_rate_date: t.auto_rate_date ?? null,
      auto_rate_provider: t.auto_rate_provider ?? null,
      auto_rate_fetched_at: t.auto_rate_fetched_at ?? null,
      // 旅行の色：写さないと次の書き戻しで消える。色の無い旧い行は `fillTripColors` が作った順の色で補う
      color: t.color ?? null,
      ...copyCoverColumns(t),
    })));
  } catch {
    return [];
  }
}

function persistAll(rows: TripRow[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(rows));
  } catch {}
}

/** 書いた後の store への出入り（`trip-write-flow.ts`。native 版と同じ）。使用中の旅行は入れる直前に store から読む */
const tripStore: TripStoreDeps = {
  activeTripId: () => useTripStore.getState().activeTrip?.id ?? null,
  setActiveTrip: (trip) => useTripStore.getState().setActiveTrip(trip),
  setSelectedCurrency: (code) => useSettingsStore.getState().setSelectedCurrency(code),
};

/** 旅行の書き込みの保存先（localStorage）。配列の書き換えは `trip-auto-rate.ts` の純粋な関数・流れは `trip-write-flow.ts` */
const tripOps = createWebTripOps(
  {
    load: loadAll,
    persist: persistAll,
    now: () => new Date().toISOString().replace('T', ' ').slice(0, 19),
    readHistoryRaw: () => localStorage.getItem(HISTORY_STORAGE_KEY),
  },
  tripStore,
);

export function useTrips() {
  const isPro = useIsPro();
  const { activeTrip, setActiveTrip } = useTripStore();

  const loadTrips = useCallback((): Promise<TripRow[]> => {
    return Promise.resolve(
      loadAll()
        .filter((t) => t.archived_at === null)
        .sort((a, b) => b.is_active - a.is_active),
    );
  }, []);

  useEffect(() => {
    if (activeTrip !== null) return;
    loadTrips().then((trips) => {
      const trip = trips.find((t) => t.is_active === 1) ?? trips[0] ?? null;
      if (trip) {
        setActiveTrip(trip);
        useSettingsStore.getState().setSelectedCurrency(trip.base_currency);
      }
    });
  }, [activeTrip, loadTrips, setActiveTrip]);

  /** 無料版は非アーカイブの旅行数がFREE_LIMITS.trips以上ならブロックする（Proは無制限。development／__DEV__時はDEV_BYPASS_FREE_LIMITSで無視）。旅行新規作成の唯一の入口。 */
  async function createTrip(
    name: string,
    budgetJpy: number,
    currency: CurrencyCode,
    rate: number = 0,
    home: CurrencyCode,
    autoRate?: AutoRateValue | null,
    color?: TripColorId | null,
  ): Promise<TripRow | null> {
    const targetCurrency = assertNewTripHome(home); // 基準通貨（C4）。表に無い値は投げる
    assertNewTripColor(color);
    const auto = autoRate == null ? null : assertAutoRateForNewTrip(autoRate, currency, targetCurrency); // 自動のレートで作る時（W-08）
    const activeCount = loadAll().filter((t) => t.archived_at === null).length;
    if (!canCreateTrip(isPro, activeCount)) return null;
    const now = new Date().toISOString().replace('T', ' ').slice(0, 19);
    // 既存を全て非アクティブ化
    const all = loadAll().map((t) => ({ ...t, is_active: 0 as 0 | 1, updated_at: now }));
    const trip: TripRow = {
      id: idCounter++,
      name,
      base_currency: currency,
      target_currency: targetCurrency,
      manual_rate: auto === null ? rate : 0, // 自動のレートで作る時は 0（INV-21）
      budget_jpy: budgetJpy,
      started_at: null,
      ended_at: null,
      is_active: 1,
      created_at: now,
      updated_at: now,
      archived_at: null,
      ...(auto === null ? {} : autoTripColumns(auto)),
      color: color ?? nextTripColor(all),
    };
    persistAll([trip, ...all]);
    setActiveTrip(trip);
    useSettingsStore.getState().setSelectedCurrency(trip.base_currency);
    return trip;
  }

  /** 既存の利用者か（旅行〈アーカイブ済みを含む〉か記録が1件でもある）。既定の基準通貨の判定用 */
  const hasAnyTripData = useCallback(
    async (): Promise<boolean> =>
      // 読めない時は既存の利用者とみなす（'JPY' の既定のまま。端末の地域の通貨を黙って既定にしない）
      hasAnyTripDataFromWeb(loadAll().length, () => localStorage.getItem(HISTORY_STORAGE_KEY)),
    [],
  );

  async function removeTrip(id: number): Promise<void> {
    const now = new Date().toISOString().replace('T', ' ').slice(0, 19);
    const archived = loadAll().map((t) =>
      t.id === id ? { ...t, archived_at: now, is_active: 0 as 0 | 1, updated_at: now } : t,
    );
    if (activeTrip?.id !== id) {
      persistAll(archived);
      return;
    }
    const remaining = archived.filter((t) => t.archived_at === null);
    const next = remaining[0] ?? null;
    // DB(localStorage)側のis_activeも新しいactive旅行に付け替える（switchTripと同じ考え方）
    const all = archived.map((t) => ({
      ...t,
      is_active: (next != null && t.id === next.id ? 1 : 0) as 0 | 1,
    }));
    persistAll(all);
    const updatedNext = next ? all.find((t) => t.id === next.id) ?? null : null;
    applyActiveTrip(next, updatedNext, { setActiveTrip, setSelectedCurrency: tripStore.setSelectedCurrency });
  }

  /** 使用中の旅行を切り替える。無料版は記録対象がある間、別の旅行へ切り替えない（native版と同じ契約） */
  async function switchTrip(id: number): Promise<{ blocked: boolean }> {
    const live = loadAll().filter((t) => t.archived_at === null);
    if (!live.some((t) => t.id === id)) return { blocked: true };
    if (!canSwitchTrip(isPro, id, resolveRecordingTripId(live))) return { blocked: true };
    const now = new Date().toISOString().replace('T', ' ').slice(0, 19);
    const all = loadAll().map((t) => ({
      ...t,
      is_active: (t.id === id ? 1 : 0) as 0 | 1,
      updated_at: now,
    }));
    persistAll(all);
    const trip = all.find((t) => t.id === id) ?? null;
    if (trip) {
      setActiveTrip(trip);
      useSettingsStore.getState().setSelectedCurrency(trip.base_currency);
    }
    return { blocked: false };
  }

  /** 今の記録対象の旅行を終了して、新しい旅行を作成する（native版と同じ契約。件数の判定はしない） */
  async function endCurrentAndCreateTrip(
    name: string,
    budgetJpy: number,
    currency: CurrencyCode,
    rate: number = 0,
    home: CurrencyCode,
    autoRate?: AutoRateValue | null,
    color?: TripColorId | null,
  ): Promise<TripRow> {
    const targetCurrency = assertNewTripHome(home); // 基準通貨（C4）
    assertNewTripColor(color);
    const auto = autoRate == null ? null : assertAutoRateForNewTrip(autoRate, currency, targetCurrency); // 自動のレートで作る時（W-08）
    const now = new Date().toISOString().replace('T', ' ').slice(0, 19);
    const recordingTripId = resolveRecordingTripId(loadAll());
    const all = loadAll().map((t) => ({
      ...t,
      archived_at: t.id === recordingTripId ? now : t.archived_at,
      is_active: 0 as 0 | 1,
      updated_at: now,
    }));
    const trip: TripRow = {
      id: idCounter++,
      name,
      base_currency: currency,
      target_currency: targetCurrency,
      manual_rate: auto === null ? rate : 0, // 自動のレートで作る時は 0（INV-21）
      budget_jpy: budgetJpy,
      started_at: null,
      ended_at: null,
      is_active: 1,
      created_at: now,
      updated_at: now,
      archived_at: null,
      ...(auto === null ? {} : autoTripColumns(auto)),
      color: color ?? nextTripColor(all),
    };
    persistAll([trip, ...all]);
    setActiveTrip(trip);
    useSettingsStore.getState().setSelectedCurrency(trip.base_currency);
    return trip;
  }

  /** 今の記録対象の旅行を終了して、記録中の別の旅行へ切り替える（native版と同じ契約） */
  async function endCurrentAndSwitchTrip(id: number): Promise<void> {
    const live = sortLiveTrips(loadAll());
    if (!live.some((t) => t.id === id)) throw new Error('Switch target is not a live trip');
    const recordingTripId = resolveRecordingTripId(live);
    const now = new Date().toISOString().replace('T', ' ').slice(0, 19);
    const all = loadAll().map((t) => ({
      ...t,
      archived_at: t.id === recordingTripId && t.id !== id ? now : t.archived_at,
      is_active: (t.id === id ? 1 : 0) as 0 | 1,
      updated_at: now,
    }));
    persistAll(all);
    const trip = all.find((t) => t.id === id) ?? null;
    if (trip) {
      setActiveTrip(trip);
      useSettingsStore.getState().setSelectedCurrency(trip.base_currency);
    }
  }

  /**
   * アーカイブ済み旅行を復元。復元のみ行い、自動でのアクティブ化はしない（安全側）。
   * 無料版は終了した旅行を再開できない（native版と同じ契約）。
   */
  async function restoreTrip(id: number): Promise<{ blocked: boolean }> {
    if (!canRestoreTrip(isPro)) return { blocked: true };
    const now = new Date().toISOString().replace('T', ' ').slice(0, 19);
    const all = loadAll().map((t) =>
      t.id === id ? { ...t, archived_at: null, updated_at: now } : t,
    );
    persistAll(all);
    return { blocked: false };
  }

  /** この旅行が閲覧のみか（native版と同じ契約） */
  function isReadOnlyTrip(tripId: number | null | undefined): boolean {
    const recordingTripId = activeTrip != null && activeTrip.archived_at == null ? activeTrip.id : null;
    return isTripReadOnly(isPro, tripId, recordingTripId);
  }

  return {
    activeTrip,
    loadTrips,
    createTrip,
    endCurrentAndCreateTrip,
    // 旅行の編集（自動の旅行への通貨・レートの書き込みは拒む）・基準通貨の変更（C2）・自動の値の4つ（W-08。native 版と同じ契約）
    editTrip: tripOps.editTrip,
    changeTripHomeCurrency: tripOps.changeTripHomeCurrency,
    setTripAutoRate: tripOps.setTripAutoRate,
    confirmTripAutoRate: tripOps.confirmTripAutoRate,
    switchTripToAuto: tripOps.switchTripToAuto,
    switchTripToManual: tripOps.switchTripToManual,
    changeAutoTripLocalCurrency: tripOps.changeAutoTripLocalCurrency,
    setTripColor: tripOps.setTripColor,
    setTripCover: tripOps.setTripCover,
    readTripCoverPhoto: tripOps.readTripCoverPhoto,
    tripCoverSupported: tripOps.tripCoverSupported,
    hasAnyTripData,
    removeTrip,
    switchTrip,
    endCurrentAndSwitchTrip,
    restoreTrip,
    isReadOnlyTrip,
  };
}
