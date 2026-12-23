/**
 * 旅のしおりの「旅行を切り替える」。今の切り替えのシート（`ActiveTripSwitchSheet`）と上限のシートを、設定の画面と同じ順で使う（切り替えの処理は `useTrips()` のまま）。
 * `useTrips()` は使用中の旅行が無いと旅行を選ぶので、この部品は使用中の旅行がある時だけ置く。
 */
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, Platform } from 'react-native';

import { ActiveTripSwitchSheet } from '@/components/domain/ActiveTripSwitchSheet';
import { TripLimitSheet } from '@/components/domain/TripLimitSheet';
import type { TripRow } from '@/db/queries/trips';
import { useTrips } from '@/hooks/use-trips';
import { useT } from '@/i18n';

export function TripHubSwitch({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const t = useT();
  const { activeTrip, loadTrips, switchTrip, endCurrentAndSwitchTrip, isReadOnlyTrip } = useTrips();
  // 開いた回ごとに、一覧を読み直してシートを作り直す（シートが持つ合計も読み直る）。閉じただけでは外さない（iOS の `onDismiss` が要る）
  const [opening, setOpening] = useState({ visible: false, count: 0 });
  if (opening.visible !== visible) setOpening({ visible, count: visible ? opening.count + 1 : opening.count });
  const [read, setRead] = useState<{ count: number; trips: TripRow[] } | null>(null);
  const count = opening.count;
  const [limitTargetId, setLimitTargetId] = useState<number | null>(null);
  const pendingLimitTargetRef = useRef<number | null>(null);
  const endingRef = useRef(false);

  const failed = () => Alert.alert(t('trip.alert.switchFailed.title'), t('tripEdit.alert.tryAgain'), [{ text: t('common.ok') }]);

  // 読めるまでシートを出さない（前の回の一覧を見せない）
  useEffect(() => {
    if (!visible) return undefined;
    let alive = true;
    loadTrips().then(
      (rows) => { if (alive) setRead({ count, trips: rows }); },
      (err) => {
        console.warn('[trip-hub switch load]', err);
        if (!alive) return;
        onClose();
        Alert.alert(t('trip.alert.switchFailed.title'), t('tripEdit.alert.tryAgain'), [{ text: t('common.ok') }]);
      },
    );
    return () => { alive = false; };
  }, [visible, count, loadTrips, onClose, t]);

  async function handleSwitch(id: number) {
    try {
      const result = await switchTrip(id);
      if (result.blocked) setLimitTargetId(id);
    } catch (err) {
      console.warn('[trip-hub switch]', err);
      failed();
    }
  }

  /** 無料版で記録対象以外の旅行は、切り替えずに上限のシートを出す */
  function handleSelect(id: number) {
    onClose();
    if (!isReadOnlyTrip(id)) {
      void handleSwitch(id);
    } else if (Platform.OS === 'ios') {
      pendingLimitTargetRef.current = id;
    } else {
      setLimitTargetId(id);
    }
  }

  function handleDismiss() {
    const id = pendingLimitTargetRef.current;
    pendingLimitTargetRef.current = null;
    if (id != null) setLimitTargetId(id);
  }

  async function handleEndCurrentAndSwitch(id: number) {
    if (endingRef.current) return;
    endingRef.current = true;
    setLimitTargetId(null);
    try {
      await endCurrentAndSwitchTrip(id);
    } catch (err) {
      console.warn('[trip-hub end and switch]', err);
      failed();
    } finally {
      endingRef.current = false;
    }
  }

  return (
    <>
      {read !== null && read.count === count && (
        <ActiveTripSwitchSheet
          key={read.count}
          visible={visible}
          onClose={onClose}
          trips={read.trips}
          activeTripId={activeTrip?.id ?? null}
          onSelect={handleSelect}
          onDismiss={handleDismiss}
        />
      )}
      <TripLimitSheet
        visible={limitTargetId != null}
        onClose={() => setLimitTargetId(null)}
        onUpgrade={() => { setLimitTargetId(null); router.push('/pro'); }}
        currentTripName={activeTrip?.name}
        onEndCurrent={() => { if (limitTargetId != null) void handleEndCurrentAndSwitch(limitTargetId); }}
        endCurrentLabel={t('trip.limit.endAndSwitch')}
        confirmEndLabel={t('trip.limit.confirmEndAndSwitch')}
      />
    </>
  );
}
