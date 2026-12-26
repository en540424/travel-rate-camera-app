import { router } from 'expo-router';

import { ActiveTripSwitchSheet } from '@/components/domain/ActiveTripSwitchSheet';
import { TripLimitSheet } from '@/components/domain/TripLimitSheet';
import type { TripRow } from '@/db/queries/trips';
import type { ActiveTripSwitch } from '@/hooks/use-active-trip-switch';
import { useT } from '@/i18n';

/** 使用中の旅行の切り替えのシート 2 枚。スクロールの外に置く。状態と処理は `useActiveTripSwitch` */
export function ActiveTripSwitchSheets({ activeTrip, state }: { activeTrip: TripRow | null; state: ActiveTripSwitch }) {
  const t = useT();
  const {
    trips,
    showSwitch,
    setShowSwitch,
    limitTargetId,
    setLimitTargetId,
    handleSelectTrip,
    handleSwitchSheetDismiss,
    handleEndCurrentAndSwitch,
  } = state;

  return (
    <>
      <ActiveTripSwitchSheet
        visible={showSwitch}
        onClose={() => setShowSwitch(false)}
        trips={trips}
        activeTripId={activeTrip?.id ?? null}
        onSelect={handleSelectTrip}
        onDismiss={handleSwitchSheetDismiss}
      />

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
