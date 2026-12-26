/**
 * 旅のしおり（PP-01 の旅行ハブ。設計書 design/pp01-hub-screen-and-pp02-day-flow-design-2026-12.md §1・§2）。
 * 並び・行き先・文は `lib/proplus/trip-hub-screen-core.ts` が決め、この画面は返った物を描くだけ。値は `useTripHub`。
 * 経路の引数 `tripId` があればその旅行（終了した旅行でもよい）。形が違えば「旅行が見つかりません」（使用中の旅行へ落とさない）。
 * この画面は何も書かない（旅行の切り替えは `TripHubSwitch`＝今の切り替えのシート）。「×」で閉じた紹介は、画面を開いている間だけ覚える。
 */
import { useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { ScrollView } from 'react-native';

import { NoTripGuide } from '@/components/proplus/no-trip-guide';
import { AccessNotice, Notice, pp } from '@/components/proplus/proplus-ui';
import { tripHubRenderers } from '@/components/proplus/trip-hub-sections';
import { TripHubSwitch } from '@/components/proplus/trip-hub-switch';
import { ThemedText } from '@/components/themed-text';
import { SecondaryButton } from '@/components/ui/SecondaryButton';
import { SectionCard } from '@/components/ui/SectionCard';
import { canConsult } from '@/config/assist-gate';
import { useProPlusData, useRightsSettled } from '@/hooks/use-proplus';
import { useRateLabels } from '@/hooks/use-rate-labels';
import { useTripHub } from '@/hooks/use-trip-hub';
import { useTripRegions } from '@/hooks/use-trip-regions';
import { useAppLanguage, useT } from '@/i18n';
import { REGION_FORMAT } from '@/i18n/region-format';
import { deviceTimeZone } from '@/lib/proplus/device-services';
import { parseRouteTripId, screenTripId, type RouteTripId } from '@/lib/proplus/opened-trip-core';
import { buildTripHubScreen } from '@/lib/proplus/trip-hub-screen-core';
import { TRIP_REGIONS_ACTIVE } from '@/lib/trip-regions-flag';
import { useTripStore } from '@/stores/trip-store';
import { continuingUntil, formatEventTimeLocal } from '@/utils/locale-date-core';

export default function TripHubScreen() {
  const params = useLocalSearchParams<{ tripId?: string | string[] }>();
  const route = parseRouteTripId(params.tripId);
  const activeTrip = useTripStore((s) => s.activeTrip);
  const activeTripId = activeTrip?.id ?? null;
  // 「やり直し」は本体を作り直して読み直す
  const [attempt, setAttempt] = useState(0);
  const [introHidden, setIntroHidden] = useState(false);
  const [switching, setSwitching] = useState(false);
  const closeSwitch = useCallback(() => setSwitching(false), []);
  return (
    <>
      <TripHubBody
        key={attempt}
        route={route}
        activeTripId={activeTripId}
        introHidden={introHidden}
        onHideIntro={() => setIntroHidden(true)}
        onRetry={() => setAttempt(attempt + 1)}
        onSwitch={() => setSwitching(true)}
      />
      {/* 切り替えの部品は、使用中の旅行がある時だけ置く（無い時に置くと、`useTrips()` が旅行を選ぶ） */}
      {route.kind === 'none' && activeTripId !== null && <TripHubSwitch visible={switching} onClose={closeSwitch} />}
    </>
  );
}

function TripHubBody({ route, activeTripId, introHidden, onHideIntro, onRetry, onSwitch }: {
  route: RouteTripId; activeTripId: number | null; introHidden: boolean; onHideIntro: () => void; onRetry: () => void; onSwitch: () => void;
}) {
  const t = useT();
  const language = useAppLanguage();
  const rateLabels = useRateLabels();
  const settled = useRightsSettled(); // 済むまでは契約中の人も紹介の対象に見えるので、紹介の場所に確認中・失敗の帯を出す
  // 形が違う引数は 0（どの旅行でもない＝何も読まない）
  const hub = useTripHub(route.kind === 'invalid' ? 0 : screenTripId(route, activeTripId));
  // 予定の題などを引く。Pro+ の保存を読み込んでいなければ、ここで読み込む
  const { data, loadStatus, deleteIncomplete } = useProPlusData();
  const consult = canConsult(hub.access, loadStatus, deleteIncomplete);
  const { codes: regions, failed: regionsFailed } = useTripRegions(hub.base.kind === 'trip' ? hub.base.trip.id : null, TRIP_REGIONS_ACTIVE);
  // 端末の時刻帯はこの中で読む（引数の無い呼び出しを描画の直下に置くと、React Compiler が最初の 1 回だけの計算にする）
  const screen = useMemo(
    () => buildTripHubScreen({
      route, base: hub.base, plus: hub.plus, access: hub.access, activeTripId, data, introHidden, consult, regions,
      deviceTz: deviceTimeZone(), t, rateLabels,
      eventTime: (e) => formatEventTimeLocal(e, t, REGION_FORMAT.clock, language),
      untilText: (e, date) => continuingUntil(e, date, t, REGION_FORMAT.clock, language),
    }),
    [route, hub.base, hub.plus, hub.access, activeTripId, data, introHidden, consult, regions, t, language, rateLabels],
  );

  // 節ごとの描画は部品（旅行タブと同じ物）
  const { navRow, section } = tripHubRenderers({ t, hub, settled, onHideIntro, onSwitch });

  return (
    <ScrollView style={pp.screen} contentContainerStyle={pp.content}>
      {(screen.kind === 'trip' || screen.kind === 'noTrip') && (
        <>
          {screen.accessNotice && <AccessNotice access={hub.access} blocked={screen.blocked} />}
          {screen.saveUnknown !== null && <Notice tone="danger">{screen.saveUnknown}</Notice>}
        </>
      )}
      {screen.kind === 'loading' && <ThemedText style={pp.muted}>{screen.text}</ThemedText>}
      {screen.kind === 'notFound' && <Notice tone="danger">{screen.text}</Notice>}
      {screen.kind === 'failed' && (
        <>
          <Notice tone="danger">{screen.text}</Notice>
          <SecondaryButton title={screen.retry} onPress={onRetry} />
        </>
      )}
      {screen.kind === 'noTrip' && (
        <>
          <NoTripGuide />
          {screen.daily !== null && <SectionCard padding={0}>{navRow(screen.daily)}</SectionCard>}
        </>
      )}
      {screen.kind === 'trip' && regionsFailed && <ThemedText style={pp.muted}>{t('tripRegions.loadFailed')}</ThemedText>}
      {screen.kind === 'trip' && screen.sections.map(section)}
    </ScrollView>
  );
}
