/**
 * 使用中の旅行の切り替え（切り替えのシートと、無料版の上限のシートの状態と処理）。設定の画面から処理をそのまま移した物。
 * `useTrips()` は中で呼ばない（画面が呼んだ物を引数でもらう＝DB の読みを増やさない）。描画は `ActiveTripSwitchSheets`。
 */
import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Alert, Platform } from 'react-native';

import type { TripRow } from '@/db/queries/trips';
import type { useTrips } from '@/hooks/use-trips';
import { useT } from '@/i18n';

export function useActiveTripSwitch({
  loadTrips,
  switchTrip,
  endCurrentAndSwitchTrip,
  isReadOnlyTrip,
}: Pick<ReturnType<typeof useTrips>, 'loadTrips' | 'switchTrip' | 'endCurrentAndSwitchTrip' | 'isReadOnlyTrip'>) {
  const t = useT();

  const [trips, setTrips] = useState<TripRow[]>([]);
  const [showSwitch, setShowSwitch] = useState(false);
  /** 無料版で切替がブロックされた切替先（「記録中の旅行は1件まで」シートを出す） */
  const [limitTargetId, setLimitTargetId] = useState<number | null>(null);
  /**
   * 切替シートが閉じ切ってから上限シートを出すための保留（iOS）。閉じかけのModalの上に別のModalを
   * presentすると無言で失敗することがあるため（PhotoChangeSheetと同じ理由）、`onDismiss`で出す。
   */
  const pendingLimitTargetRef = useRef<number | null>(null);
  // 終了＋切替の処理中。連打で同じ処理を並行させない
  const endingRef = useRef(false);

  // 一覧件数を表示するため、フォーカス時に旅行リストを読み込む
  useFocusEffect(
    useCallback(() => {
      loadTrips().then(setTrips).catch(() => {});
    }, [loadTrips]),
  );

  // 旅行切替失敗時に無言で終わらないよう try/catch + Alert を追加（S-08）。切替処理本体は変更しない。
  async function handleSwitch(id: number) {
    try {
      const result = await switchTrip(id);
      setShowSwitch(false);
      if (result.blocked) setLimitTargetId(id);
    } catch (err) {
      console.warn('[settings switch error]', err);
      Alert.alert(
        t('trip.alert.switchFailed.title'),
        t('tripEdit.alert.tryAgain'),
        [{ text: t('common.ok') }],
      );
    }
  }

  /** 切替シートで旅行を選んだ時。無料版で記録対象以外の旅行なら、切り替えずに上限シートを出す */
  function handleSelectTrip(id: number) {
    if (isReadOnlyTrip(id)) {
      if (Platform.OS === 'ios') {
        pendingLimitTargetRef.current = id;
        setShowSwitch(false);
      } else {
        setShowSwitch(false);
        setLimitTargetId(id);
      }
      return;
    }
    setShowSwitch(false);
    handleSwitch(id);
  }

  function handleSwitchSheetDismiss() {
    const id = pendingLimitTargetRef.current;
    pendingLimitTargetRef.current = null;
    if (id != null) setLimitTargetId(id);
  }

  /** 上限シートで「今の旅行を終了して切り替える」を確認した後。終了した旅行の記録はそのまま残る */
  async function handleEndCurrentAndSwitch(id: number) {
    if (endingRef.current) return;
    endingRef.current = true;
    setLimitTargetId(null);
    try {
      await endCurrentAndSwitchTrip(id);
      setTrips(await loadTrips());
    } catch (err) {
      console.warn('[settings end and switch error]', err);
      Alert.alert(t('trip.alert.switchFailed.title'), t('tripEdit.alert.tryAgain'), [{ text: t('common.ok') }]);
    } finally {
      endingRef.current = false;
    }
  }

  return {
    trips,
    showSwitch,
    setShowSwitch,
    limitTargetId,
    setLimitTargetId,
    handleSelectTrip,
    handleSwitchSheetDismiss,
    handleEndCurrentAndSwitch,
  };
}

export type ActiveTripSwitch = ReturnType<typeof useActiveTripSwitch>;
