import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect } from 'react';

import { canCreateTrip, canRestoreTrip, canSwitchTrip, isTripReadOnly } from '@/config/limits';
import type { CurrencyCode } from '@/constants/currencies';
import {
  archiveTrip,
  changeTripHomeCurrency as changeTripHomeCurrencyInDb,
  getActiveTrips,
  getTripById,
  hasAnyTripData as hasAnyTripDataInDb,
  insertTrip,
  restoreTrip as restoreTripInDb,
  setActiveTrip as setActiveTripInDb,
  updateTrip,
} from '@/db/queries/trips';
import type { TripRow } from '@/db/queries/trips';
import {
  assertAutoRateForNewTrip,
  assertTripV8Columns,
  changeAutoTripLocalCurrency as changeAutoTripLocalCurrencyInDb,
  classifyTripEdit,
  planTripHomeChangeV8,
  reloadTripAfterWrite,
  setTripAutoRate as setTripAutoRateInDb,
  switchTripToAuto as switchTripToAutoInDb,
  switchTripToManual as switchTripToManualInDb,
  type AutoRateValue,
  type EditTripOutcome,
  type TripHomeChangeInputV8,
} from '@/db/queries/trip-auto-rate';
import { assertNewTripHome } from '@/db/queries/trips-core';
import { useIsPro } from '@/hooks/use-purchases';
import { useSettingsStore } from '@/stores/settings-store';
import { useTripStore } from '@/stores/trip-store';
import { resolveRecordingTripId } from '@/utils/trip-recording-core';

export function useTrips() {
  const db = useSQLiteContext();
  const isPro = useIsPro();
  const { activeTrip, setActiveTrip } = useTripStore();

  const loadTrips = useCallback(async (): Promise<TripRow[]> => {
    return getActiveTrips(db);
  }, [db]);

  /** 初回マウント時：is_active=1 の旅行、なければ最新をアクティブにする */
  useEffect(() => {
    if (activeTrip !== null) return;
    loadTrips().then((trips) => {
      const trip = trips.find((t) => t.is_active === 1) ?? trips[0] ?? null;
      if (trip) {
        setActiveTrip(trip);
        useSettingsStore.getState().setSelectedCurrency(trip.base_currency);
      }
    }).catch(console.error);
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
    // 基準通貨（C4）の検査は関数の先頭。後ろに置くと、下の「全旅行を非アクティブ化」の後で投げて、使用中の旅行が無い状態が残る。
    // undefined も投げる（insertTrip の「省略は JPY」へ黙って落ちない。Web と同じ）
    const targetCurrency = assertNewTripHome(home);
    // 自動のレートで作る時（W-08）：値の組・版 8 の列の検査も同じ理由で関数の先頭（全旅行の非アクティブ化の前）
    const auto = autoRate == null ? null : assertAutoRateForNewTrip(autoRate, currency, targetCurrency);
    if (auto !== null) await assertTripV8Columns(db);
    const active = await getActiveTrips(db);
    if (!canCreateTrip(isPro, active.length)) return null;
    // 既存を全て非アクティブ化してから新規作成
    await db.runAsync("UPDATE trips SET is_active = 0, updated_at = datetime('now')");
    const id = await insertTrip(db, {
      name,
      budget_jpy: budgetJpy,
      base_currency: currency,
      target_currency: targetCurrency, // 基準通貨（C4）。関数の先頭で検査した値
      manual_rate: rate,
      autoRate: auto, // 自動のレートで作る時だけ（W-08）。insertTrip が manual_rate=0 と6列を同じ INSERT で書く
    });
    await db.runAsync("UPDATE trips SET is_active = 1, updated_at = datetime('now') WHERE id = ?", id);
    const trip = await getTripById(db, id);
    if (!trip) throw new Error('Trip creation failed');
    setActiveTrip(trip);
    useSettingsStore.getState().setSelectedCurrency(trip.base_currency);
    return trip;
  }

  /**
   * 旅行を更新する。**自動の旅行へ `base_currency`・`manual_rate` を書く要求は何も書かずに拒む**（W-08・設計書 §3-3。
   * 戻り値が `{ ok: false, reason: 'auto_trip_rate_locked' }`。画面は「自動の旅行では、通貨とレートは専用の操作で変えます」を出す）。
   * 成功した時だけ store を更新する。
   */
  async function editTrip(
    id: number,
    fields: Partial<Pick<TripRow, 'name' | 'budget_jpy' | 'base_currency' | 'manual_rate' | 'started_at' | 'ended_at'>>,
  ): Promise<EditTripOutcome> {
    const changes = await updateTrip(db, id, fields);
    const updated = await getTripById(db, id);
    const outcome = classifyTripEdit(updated, fields, changes);
    if (outcome.ok && updated && activeTrip?.id === id) {
      setActiveTrip(updated);
      if (fields.base_currency) {
        useSettingsStore.getState().setSelectedCurrency(fields.base_currency);
      }
    }
    return outcome;
  }

  /**
   * 旅行の基準通貨を変える（C2・決定C）。**その旅行の記録が0件の時だけ**変わる（判定と更新は DB の1文）。
   * 記録が1件でもあれば何も書かずに `{ changed: false, reason: 'has_records' }`。レートと予算は新しい基準通貨の単位の値を
   * 同じ1文で書く。成功の後は `getTripById` で読み直し、使用中の旅行ならストアも更新する（旧い基準通貨の `activeTrip` を残さない）。
   * 画面（基準通貨を変える操作）は Human の承認の後に出す。今はこの関数を呼ぶ画面は無い。
   */
  async function changeTripHomeCurrency(
    id: number,
    input: TripHomeChangeInputV8,
  ): Promise<{ changed: true } | { changed: false; reason: 'not_found' | 'has_records' | 'invalid_currency' | 'invalid_rate' | 'invalid_budget' | 'invalid_auto_rate' }> {
    const trip = await getTripById(db, id);
    if (!trip) return { changed: false, reason: 'not_found' };
    const plan = planTripHomeChangeV8(trip, input);
    if (!plan.ok) return { changed: false, reason: plan.reason };
    const changed = await changeTripHomeCurrencyInDb(db, id, plan.values, plan.autoRate);
    if (!changed) return { changed: false, reason: 'has_records' };
    const updated = await getTripById(db, id);
    if (updated && activeTrip?.id === id) setActiveTrip(updated);
    return { changed: true };
  }

  /** 書いた後の読み直し（設計書 §4-3）：旅行を読み直し、使用中の旅行なら store へ反映する（L の変更の時は選択中の通貨も） */
  function reloadAfterWrite(id: number): Promise<TripRow | null> {
    return reloadTripAfterWrite(
      () => getTripById(db, id),
      activeTrip?.id,
      id,
      (trip) => {
        setActiveTrip(trip);
        useSettingsStore.getState().setSelectedCurrency(trip.base_currency);
      },
    );
  }

  /** 自動の値の更新（再取得・定期の更新・急変の確認）。組と方式の条件に合わなければ false（行は変わらない）。書いた後に読み直す */
  async function setTripAutoRate(id: number, value: AutoRateValue): Promise<boolean> {
    const changed = await setTripAutoRateInDb(db, id, value);
    await reloadAfterWrite(id);
    return changed;
  }

  /** 手動→自動・R3 の「自動に戻す」（前に入れた手入力のレートは消える）。書いた後に読み直す */
  async function switchTripToAuto(id: number, value: AutoRateValue): Promise<boolean> {
    const changed = await switchTripToAutoInDb(db, id, value);
    await reloadAfterWrite(id);
    return changed;
  }

  /** 自動→手動・R3 の「手動のまま使う」。`manualRate` は有限で >0。書いた後に読み直す */
  async function switchTripToManual(id: number, manualRate: number): Promise<boolean> {
    const changed = await switchTripToManualInDb(db, id, manualRate);
    await reloadAfterWrite(id);
    return changed;
  }

  /** 自動の旅行の L の変更（`value` が null なら取得不可＝6列 NULL。新しい L が H と同じなら国内）。書いた後に読み直す */
  async function changeAutoTripLocalCurrency(id: number, newLocal: CurrencyCode, value: AutoRateValue | null): Promise<boolean> {
    const changed = await changeAutoTripLocalCurrencyInDb(db, id, newLocal, value);
    await reloadAfterWrite(id);
    return changed;
  }

  /** 既存の利用者か（旅行〈アーカイブ済みを含む〉か記録が1件でもある）。既定の基準通貨の判定用（読み取りだけ） */
  const hasAnyTripData = useCallback((): Promise<boolean> => hasAnyTripDataInDb(db), [db]);

  async function removeTrip(id: number): Promise<void> {
    await archiveTrip(db, id);
    if (activeTrip?.id === id) {
      const remaining = await loadTrips();
      const next = remaining[0] ?? null;
      if (next) {
        // DB側のis_activeも新しいactive旅行に付け替える（switchTripと同じ経路を再利用）
        await setActiveTripInDb(db, next.id);
        const trip = await getTripById(db, next.id);
        setActiveTrip(trip);
        if (trip) useSettingsStore.getState().setSelectedCurrency(trip.base_currency);
      } else {
        setActiveTrip(null);
        useSettingsStore.getState().setSelectedCurrency('USD');
      }
    }
  }

  /**
   * 使用中の旅行を切り替える。切替処理そのもの（`setActiveTripInDb`）は従来どおりで、その手前に上限の判定だけを置く。
   *
   * 無料版は記録対象（記録中の旅行のうち使用中の1件）がある間、別の旅行へ切り替えない（`canSwitchTrip`）。
   * 終了済みの旅行へは切り替えない（再開はProの`restoreTrip`のみ）。
   * ブロック時はDBに触らず`{ blocked: true }`を返す（呼び出し側が「記録中の旅行は1件まで」の案内を出す）。
   */
  async function switchTrip(id: number): Promise<{ blocked: boolean }> {
    const live = await getActiveTrips(db);
    if (!live.some((t) => t.id === id)) return { blocked: true };
    if (!canSwitchTrip(isPro, id, resolveRecordingTripId(live))) return { blocked: true };
    await setActiveTripInDb(db, id);
    const trip = await getTripById(db, id);
    if (trip) {
      setActiveTrip(trip);
      useSettingsStore.getState().setSelectedCurrency(trip.base_currency);
    }
    return { blocked: false };
  }

  /**
   * 今の記録対象の旅行を終了（アーカイブ）して、新しい旅行を作成する。無料版の「記録中の旅行は1件まで」の案内から呼ぶ。
   *
   * 終了と作成は1つのtransactionで行う（途中で失敗しても「終了だけされて新しい旅行が無い」状態を残さない）。
   * 終了するのは記録対象の1件だけ。Proから戻って記録中の旅行が他にもある場合、それらは閲覧のみのまま残す
   * （ここで件数の判定をやり直すとそれらが数に入り、案内が繰り返し出てしまうため、判定はしない）。
   * 旅行・記録・写真は削除しない。
   */
  async function endCurrentAndCreateTrip(
    name: string,
    budgetJpy: number,
    currency: CurrencyCode,
    rate: number = 0,
    home: CurrencyCode,
    autoRate?: AutoRateValue | null,
  ): Promise<TripRow> {
    const targetCurrency = assertNewTripHome(home); // 基準通貨（C4）。transaction を始める前に検査する
    const auto = autoRate == null ? null : assertAutoRateForNewTrip(autoRate, currency, targetCurrency); // 自動のレートで作る時（W-08）も同じ
    if (auto !== null) await assertTripV8Columns(db);
    let id = 0;
    await db.withTransactionAsync(async () => {
      const recordingTripId = resolveRecordingTripId(await getActiveTrips(db));
      if (recordingTripId != null) await archiveTrip(db, recordingTripId);
      await db.runAsync("UPDATE trips SET is_active = 0, updated_at = datetime('now')");
      id = await insertTrip(db, {
        name,
        budget_jpy: budgetJpy,
        base_currency: currency,
        target_currency: targetCurrency, // 基準通貨（C4）
        manual_rate: rate,
        autoRate: auto, // W-08
      });
      await db.runAsync("UPDATE trips SET is_active = 1, updated_at = datetime('now') WHERE id = ?", id);
    });
    const trip = await getTripById(db, id);
    if (!trip) throw new Error('Trip creation failed');
    setActiveTrip(trip);
    useSettingsStore.getState().setSelectedCurrency(trip.base_currency);
    return trip;
  }

  /**
   * 今の記録対象の旅行を終了（アーカイブ）して、記録中の別の旅行へ切り替える（Proから戻って記録中の旅行が複数ある場合）。
   * 終了と切替は1つのtransactionで行う。切替先が記録中でなければ何もしない。旅行・記録・写真は削除しない。
   */
  async function endCurrentAndSwitchTrip(id: number): Promise<void> {
    await db.withTransactionAsync(async () => {
      const live = await getActiveTrips(db);
      if (!live.some((t) => t.id === id)) throw new Error('Switch target is not a live trip');
      const recordingTripId = resolveRecordingTripId(live);
      if (recordingTripId != null && recordingTripId !== id) await archiveTrip(db, recordingTripId);
      await setActiveTripInDb(db, id);
    });
    const trip = await getTripById(db, id);
    if (trip) {
      setActiveTrip(trip);
      useSettingsStore.getState().setSelectedCurrency(trip.base_currency);
    }
  }

  /**
   * アーカイブ済み旅行を復元（記録中へ戻す）。復元のみ行い、自動でのアクティブ化はしない（安全側）。
   *
   * 無料版は終了した旅行を再開できない（`canRestoreTrip`。記録中の旅行が0件でも不可）。Proは再開できる。
   * ブロック時はDBに触らず`{ blocked: true }`を返す。既存データ・アーカイブ済み旅行は削除しない。
   */
  async function restoreTrip(id: number): Promise<{ blocked: boolean }> {
    if (!canRestoreTrip(isPro)) return { blocked: true };
    await restoreTripInDb(db, id);
    return { blocked: false };
  }

  /**
   * この旅行が閲覧のみか（無料版で記録対象以外の旅行）。無料版の記録対象＝使用中の旅行
   * （無料版は記録対象から別の旅行へ切り替えられないため、使用中の旅行が常に記録対象になる）。
   */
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
