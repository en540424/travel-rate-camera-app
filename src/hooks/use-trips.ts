// Web用: expo-sqlite を使わず localStorage にフォールバック。
// Metro は .native.ts を iOS/Android で優先採用するため、
// use-trips.native.ts（expo-sqlite 使用）はネイティブのみで使われる。
import { useCallback, useEffect } from 'react';

import { canCreateTrip, canRestoreTrip, canSwitchTrip, isTripReadOnly } from '@/config/limits';
import type { CurrencyCode } from '@/constants/currencies';
import type { TripRow } from '@/db/queries/trips';
import {
  assertAutoRateForNewTrip,
  autoTripColumns,
  changeAutoTripLocalCurrencyInRows,
  changeTripHomeInRowsV8,
  editTripInRows,
  planTripHomeChangeV8,
  reloadTripAfterWrite,
  setTripAutoRateInRows,
  switchTripToAutoInRows,
  switchTripToManualInRows,
  type AutoRateValue,
  type EditTripOutcome,
  type TripHomeChangeInputV8,
  type TripRowsResult,
} from '@/db/queries/trip-auto-rate';
import { assertNewTripHome, hasAnyTripDataFromWeb, readHistoryRowsForCount } from '@/db/queries/trips-core';
import { useIsPro } from '@/hooks/use-purchases';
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
    return (JSON.parse(raw) as Partial<TripRow>[]).map((t) => ({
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
    }));
  } catch {
    return [];
  }
}

function persistAll(rows: TripRow[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(rows));
  } catch {}
}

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
  ): Promise<TripRow | null> {
    const targetCurrency = assertNewTripHome(home); // 基準通貨（C4）。表に無い値は投げる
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
    };
    persistAll([trip, ...all]);
    setActiveTrip(trip);
    useSettingsStore.getState().setSelectedCurrency(trip.base_currency);
    return trip;
  }

  /**
   * 旅行を更新する（native版と同じ契約）。許可リストの列だけ。**自動の旅行へ `base_currency`・`manual_rate` を書く要求は何も書かずに拒む**
   * （W-08・設計書 §3-3。戻り値が `{ ok: false, reason: 'auto_trip_rate_locked' }`）。成功した時だけ store を更新する。
   */
  async function editTrip(
    id: number,
    fields: Partial<Pick<TripRow, 'name' | 'budget_jpy' | 'base_currency' | 'manual_rate' | 'started_at' | 'ended_at'>>,
  ): Promise<EditTripOutcome> {
    const now = new Date().toISOString().replace('T', ' ').slice(0, 19);
    // 更新できる列は許可リストだけ（`target_currency` などが来たら何も書かずに投げる）＋自動の行の拒否
    const result = editTripInRows(loadAll(), id, fields, now);
    if (!result.outcome.ok) return result.outcome;
    persistAll(result.rows);
    const updated = result.rows.find((t) => t.id === id) ?? null;
    if (updated && activeTrip?.id === id) {
      setActiveTrip(updated);
      if (fields.base_currency) {
        useSettingsStore.getState().setSelectedCurrency(fields.base_currency);
      }
    }
    return result.outcome;
  }

  /**
   * 旅行の基準通貨を変える（C2・決定C。ネイティブ版と同じ契約）。その旅行の記録が0件の時だけ変わる。
   * 旅行と記録を読んで書くまでの間に await を挟まない（件数の確認と書き込みの間に隙間を作らない）。
   * 記録の読み込みに失敗した時は変えない。画面は Human の承認の後に出す（今はこの関数を呼ぶ画面は無い）。
   */
  async function changeTripHomeCurrency(
    id: number,
    input: TripHomeChangeInputV8,
  ): Promise<{ changed: true } | { changed: false; reason: 'not_found' | 'has_records' | 'invalid_currency' | 'invalid_rate' | 'invalid_budget' | 'invalid_auto_rate' }> {
    const trips = loadAll();
    const trip = trips.find((t) => t.id === id);
    if (!trip) return { changed: false, reason: 'not_found' };
    const plan = planTripHomeChangeV8(trip, input);
    if (!plan.ok) return { changed: false, reason: plan.reason };
    let historyRows: { trip_id: number | null }[] | null = null;
    try {
      historyRows = readHistoryRowsForCount(localStorage.getItem(HISTORY_STORAGE_KEY));
    } catch {
      historyRows = null;
    }
    const now = new Date().toISOString().replace('T', ' ').slice(0, 19);
    const result = changeTripHomeInRowsV8(trips, historyRows, id, plan.values, plan.autoRate, now); // 方式と6列も同じ同期の処理の中で書く（W-08）
    if (!result.changed) return { changed: false, reason: 'has_records' };
    persistAll(result.trips);
    const updated = result.trips.find((t) => t.id === id) ?? null;
    if (updated && activeTrip?.id === id) setActiveTrip(updated);
    return { changed: true };
  }

  /**
   * 自動の値を書く4つの関数（W-08・設計書 §4-3。native版と同じ名前・同じ条件）。配列の書き換えは `trip-auto-rate.ts` の純粋な関数で、
   * await を挟まず「読む→書き換え→保存」を行う。書いた後は保存した行を読み直して、使用中の旅行なら store へ反映する。
   */
  async function writeAutoRows(
    id: number,
    write: (rows: TripRow[], now: string) => TripRowsResult,
  ): Promise<boolean> {
    const now = new Date().toISOString().replace('T', ' ').slice(0, 19);
    const result = write(loadAll(), now);
    if (result.changed) persistAll(result.rows);
    await reloadTripAfterWrite(
      async () => loadAll().find((t) => t.id === id) ?? null,
      activeTrip?.id,
      id,
      (trip) => {
        setActiveTrip(trip);
        useSettingsStore.getState().setSelectedCurrency(trip.base_currency);
      },
    );
    return result.changed;
  }

  /** 自動の値の更新（再取得・定期の更新・急変の確認）。組と方式の条件に合わなければ false（行は変わらない） */
  const setTripAutoRate = (id: number, value: AutoRateValue): Promise<boolean> =>
    writeAutoRows(id, (rows) => setTripAutoRateInRows(rows, id, value));

  /** 手動→自動・R3 の「自動に戻す」（前に入れた手入力のレートは消える） */
  const switchTripToAuto = (id: number, value: AutoRateValue): Promise<boolean> =>
    writeAutoRows(id, (rows, now) => switchTripToAutoInRows(rows, id, value, now));

  /** 自動→手動・R3 の「手動のまま使う」。`manualRate` は有限で >0 */
  const switchTripToManual = (id: number, manualRate: number): Promise<boolean> =>
    writeAutoRows(id, (rows, now) => switchTripToManualInRows(rows, id, manualRate, now));

  /** 自動の旅行の L の変更（`value` が null なら取得不可＝6列 NULL。新しい L が H と同じなら国内） */
  const changeAutoTripLocalCurrency = (id: number, newLocal: CurrencyCode, value: AutoRateValue | null): Promise<boolean> =>
    writeAutoRows(id, (rows, now) => changeAutoTripLocalCurrencyInRows(rows, id, newLocal, value, now));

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
    setActiveTrip(updatedNext);
    if (updatedNext) {
      useSettingsStore.getState().setSelectedCurrency(updatedNext.base_currency);
    } else {
      useSettingsStore.getState().setSelectedCurrency('USD');
    }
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
  ): Promise<TripRow> {
    const targetCurrency = assertNewTripHome(home); // 基準通貨（C4）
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
    editTrip,
    changeTripHomeCurrency,
    setTripAutoRate,
    switchTripToAuto,
    switchTripToManual,
    changeAutoTripLocalCurrency,
    hasAnyTripData,
    removeTrip,
    switchTrip,
    endCurrentAndSwitchTrip,
    restoreTrip,
    isReadOnlyTrip,
  };
}
