import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect } from 'react';

import { canCreateTrip, canRestoreTrip, canSwitchTrip, isTripReadOnly } from '@/config/limits';
import type { TripColorId } from '@/config/trip-colors';
import type { CurrencyCode } from '@/constants/currencies';
import {
  archiveTrip,
  getActiveTrips,
  getTripById,
  hasAnyTripData as hasAnyTripDataInDb,
  insertTrip,
  restoreTrip as restoreTripInDb,
  setActiveTrip as setActiveTripInDb,
} from '@/db/queries/trips';
import type { TripRow } from '@/db/queries/trips';
import { assertNewTripColor, writeNewTripColor } from '@/db/queries/trip-color';
import { assertAutoRateForNewTrip, assertTripV8Columns, type AutoRateValue } from '@/db/queries/trip-auto-rate';
import { createDbTripOps, type TripStoreDeps } from '@/db/queries/trip-write-flow';
import { assertNewTripHome } from '@/db/queries/trips-core';
import { useIsPro } from '@/hooks/use-purchases';
import { requestNotificationSync } from '@/lib/proplus/notification-signal';
import { activateNextTrip } from '@/lib/hard-delete/active-after-removal-core';
import { useSettingsStore } from '@/stores/settings-store';
import { useTripStore } from '@/stores/trip-store';
import { resolveRecordingTripId } from '@/utils/trip-recording-core';

/**
 * 書いた後の store への出入り（`trip-write-flow.ts`）。使用中の旅行は**入れる直前に store から読む**（`getState()`）：
 * 描画の時の `activeTrip`（closure）で比べると、書き込みの await の間に別の旅行へ切り替えた時に、古い旅行を store へ戻してしまう。
 */
const tripStore: TripStoreDeps = {
  activeTripId: () => useTripStore.getState().activeTrip?.id ?? null,
  setActiveTrip: (trip) => useTripStore.getState().setActiveTrip(trip),
  setSelectedCurrency: (code) => useSettingsStore.getState().setSelectedCurrency(code),
};

export function useTrips() {
  const db = useSQLiteContext();
  const isPro = useIsPro();
  const { activeTrip, setActiveTrip } = useTripStore();
  // 旅行の書き込み（編集・基準通貨の変更・自動の値）：書く → 読み直す → store へ（`trip-write-flow.ts`）
  const tripOps = createDbTripOps(db, tripStore);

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
    color?: TripColorId | null,
  ): Promise<TripRow | null> {
    // 基準通貨（C4）の検査は関数の先頭。後ろに置くと、下の「全旅行を非アクティブ化」の後で投げて、使用中の旅行が無い状態が残る。
    // undefined も投げる（insertTrip の「省略は JPY」へ黙って落ちない。Web と同じ）
    const targetCurrency = assertNewTripHome(home);
    assertNewTripColor(color); // 知らない色も、何も書く前に投げる
    // 自動のレートで作る時（W-08）：値の組・版 8 の列の検査も同じ理由で関数の先頭（全旅行の非アクティブ化の前）
    const auto = autoRate == null ? null : assertAutoRateForNewTrip(autoRate, currency, targetCurrency);
    // HX-1-GUARD: merge の時に外す（守りが無くなれば、どの DB も版 8。この行と import を消す）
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
    // 旅行はもう出来ているので、色の書き込みの失敗では失敗にしない（次の起動で入るのは、選んだ色ではなく作った順の色）
    try {
      await writeNewTripColor(db, id, color);
    } catch (error) {
      console.warn('[trip color create]', error);
    }
    const trip = await getTripById(db, id);
    if (!trip) throw new Error('Trip creation failed');
    setActiveTrip(trip);
    useSettingsStore.getState().setSelectedCurrency(trip.base_currency);
    return trip;
  }

  /** 既存の利用者か（旅行〈アーカイブ済みを含む〉か記録が1件でもある）。既定の基準通貨の判定用（読み取りだけ） */
  const hasAnyTripData = useCallback((): Promise<boolean> => hasAnyTripDataInDb(db), [db]);

  async function removeTrip(id: number): Promise<void> {
    await archiveTrip(db, id);
    requestNotificationSync(); // 終了した旅行のリマインダーは鳴らさない（W-16b）
    if (activeTrip?.id === id) {
      const remaining = await loadTrips();
      // 付け替えは旅行の完全削除（`lib/hard-delete`）と同じ関数
      await activateNextTrip(
        remaining,
        async (next) => {
          // DB側のis_activeも新しいactive旅行に付け替える（switchTripと同じ経路を再利用）
          await setActiveTripInDb(db, next.id);
          return getTripById(db, next.id);
        },
        { setActiveTrip, setSelectedCurrency: tripStore.setSelectedCurrency },
      );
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
    color?: TripColorId | null,
  ): Promise<TripRow> {
    const targetCurrency = assertNewTripHome(home); // 基準通貨（C4）。transaction を始める前に検査する
    assertNewTripColor(color);
    const auto = autoRate == null ? null : assertAutoRateForNewTrip(autoRate, currency, targetCurrency); // 自動のレートで作る時（W-08）も同じ
    // HX-1-GUARD: merge の時に外す（上と同じ）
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
      // ここでは握らない：I/O・容量の失敗は SQLite が transaction ごと戻すことがあり、握って進むと「終了も作成も無し」を保てない
      await writeNewTripColor(db, id, color);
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
    requestNotificationSync(); // 再開した旅行の予約を戻す（W-16b）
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
    // 旅行の編集（自動の旅行への通貨・レートの書き込みは拒む）・基準通貨の変更（C2）・自動の値の4つ（W-08）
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
