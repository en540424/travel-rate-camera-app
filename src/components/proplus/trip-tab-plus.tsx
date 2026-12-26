/**
 * UX-02 U8b：旅行タブの Pro+ の区画。**公開の門が閉の間は置かない**（置かなければ、Pro+ の保存も読まない）。置く側は `useProPlusEntryVisible()` で決める。
 * 出す物は旅のしおりと同じ核（`buildTripHubScreen`）の出来た物から `buildTripTabHub` が選び、節は同じ部品（`trip-hub-sections.tsx`）が描く。
 * 旅行は選ばない（使用中の旅行を store から読むだけ。`useTrips()` を呼ばない）。
 * 何も出さない形では、空の入れ物も置かない（旅行タブの節の間が広がらない）。
 */
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { Platform, StyleSheet } from 'react-native';

import { AiTranslateEntry } from '@/components/domain/AiTranslateEntry';
import { useDevPlanNoticeText } from '@/components/domain/DevPlanSection';
import { AccessNotice, Notice, pp } from '@/components/proplus/proplus-ui';
import { ShareInboxNotice } from '@/components/proplus/share-inbox-notice';
import { tripHubRenderers } from '@/components/proplus/trip-hub-sections';
import { ThemedText } from '@/components/themed-text';
import { SecondaryButton } from '@/components/ui/SecondaryButton';
import { SectionCard } from '@/components/ui/SectionCard';
import { canConsult } from '@/config/assist-gate';
import { PRO_PLUS_QA } from '@/config/feature-flags';
import { useProPlusDataOnFocus, useProPlusSimulated, useRightsSettled } from '@/hooks/use-proplus';
import { useRateLabels } from '@/hooks/use-rate-labels';
import { useTripHub } from '@/hooks/use-trip-hub';
import { useAppLanguage, useT } from '@/i18n';
import { REGION_FORMAT } from '@/i18n/region-format';
import { deviceTimeZone } from '@/lib/proplus/device-services';
import { parseRouteTripId } from '@/lib/proplus/opened-trip-core';
import { tripIntroClosedStore } from '@/lib/proplus/trip-intro-closed';
import { buildTripHubScreen, type HubNavRow } from '@/lib/proplus/trip-hub-screen-core';
import { buildTripTabHub, needsRightsNotice } from '@/lib/proplus/trip-tab-hub-core';
import { useTripStore } from '@/stores/trip-store';
import { spacing } from '@/theme/tokens';
import { continuingUntil, formatEventTimeLocal } from '@/utils/locale-date-core';

/** 旅行タブは経路の引数を持たない（いつも使用中の旅行） */
const NO_ROUTE = parseRouteTripId(undefined);

export function TripTabPlus() {
  // 「やり直し」は本体を作り直して読み直す
  const [attempt, setAttempt] = useState(0);
  return <TripTabPlusBody key={attempt} onRetry={() => setAttempt(attempt + 1)} />;
}

function TripTabPlusBody({ onRetry }: { onRetry: () => void }) {
  const t = useT();
  const language = useAppLanguage();
  const rateLabels = useRateLabels();
  const settled = useRightsSettled();
  const simulated = useProPlusSimulated();
  const devPlanNotice = useDevPlanNoticeText();
  const activeTripId = useTripStore((s) => s.activeTrip?.id ?? null);
  const hub = useTripHub(activeTripId);
  const { data, loadStatus, deleteIncomplete } = useProPlusDataOnFocus();
  const consult = canConsult(hub.access, loadStatus, deleteIncomplete);
  const intro = useSyncExternalStore(tripIntroClosedStore.subscribe, tripIntroClosedStore.getSnapshot, tripIntroClosedStore.getSnapshot);
  // 閉じた印を読むのは、紹介の対象の人だけ
  const upsell = hub.access === 'upsell';
  useEffect(() => {
    if (upsell) void tripIntroClosedStore.load();
  }, [upsell]);
  // 確認中・確かめられない間は隠さない（紹介の場所に帯が出る）。読めていない間は、紹介が一瞬見えて消えるのを防ぐために隠す
  const introHidden = settled && (!intro.loaded || (activeTripId !== null && intro.closed.has(activeTripId)));
  const source = useMemo(
    () => buildTripHubScreen({
      route: NO_ROUTE, base: hub.base, plus: hub.plus, access: hub.access, activeTripId, data, introHidden, consult,
      deviceTz: deviceTimeZone(), t, rateLabels,
      eventTime: (e) => formatEventTimeLocal(e, t, REGION_FORMAT.clock, language),
      untilText: (e, date) => continuingUntil(e, date, t, REGION_FORMAT.clock, language),
    }),
    [hub.base, hub.plus, hub.access, activeTripId, data, introHidden, consult, t, language, rateLabels],
  );
  const screen = buildTripTabHub(source, hub.access);
  // 使用中の旅行が無い時の地図（全部の場所）と日常の買い物（UX-02 U9b：無くなった Pro+ のホームで開けた物）。
  // 保存が読めた Pro+・見るだけの人だけ（`no_trip`）。日常の買い物が 0 件の行は、足せる人にだけ出す
  const noTripRows: HubNavRow[] = screen.kind !== 'noTrip' ? [] : [
    ...(screen.daily !== null ? [screen.daily] : hub.plus.kind === 'no_trip' && hub.access === 'full' ? [{
      key: 'daily', label: t('proplus.lists.shopping.title'), value: t('proplus.hub.shoppingDaily', { count: 0 }), sub: null,
      href: { pathname: '/proplus/lists' as const, params: { kind: 'shopping' as const, scope: 'daily' as const } },
    }] : []),
    ...(hub.plus.kind === 'no_trip' ? [{
      key: 'map', label: t('proplus.feature.map.title'), value: t('proplus.home.placeCount', { count: data.places.filter((p) => p.deletedAt === null).length }), sub: null,
      href: '/proplus/map' as const,
    }] : []),
  ];
  const rightsNotice = needsRightsNotice(source, hub.access, settled, hub.plus.kind === 'loading');
  const { navRow, hero, section } = tripHubRenderers({
    t, hub, settled,
    onHideIntro: () => void tripIntroClosedStore.close(activeTripId),
    // 切り替えはカードに在る（頭の節は出さない）
    onSwitch: () => {},
  });

  return (
    <>
      {simulated && <Notice>{t('proplus.home.devNotice')}</Notice>}
      {devPlanNotice != null && <Notice>{devPlanNotice}</Notice>}
      {PRO_PLUS_QA && <Notice>{t('proplus.home.qaNotice')}</Notice>}
      {rightsNotice && <AccessNotice access={hub.access} />}
      {(screen.kind === 'trip' || screen.kind === 'noTrip') && (
        <>
          {screen.accessNotice && <AccessNotice access={hub.access} blocked={screen.blocked} />}
          {screen.saveUnknown !== null && <Notice tone="danger">{screen.saveUnknown}</Notice>}
        </>
      )}
      <ShareInboxNotice />
      {screen.kind === 'loading' && <ThemedText style={pp.muted}>{screen.text}</ThemedText>}
      {screen.kind === 'failed' && (
        <>
          <Notice tone="danger">{screen.text}</Notice>
          <SecondaryButton title={screen.retry} onPress={onRetry} />
        </>
      )}
      {noTripRows.length > 0 && <SectionCard padding={0}>{noTripRows.map(navRow)}</SectionCard>}
      {screen.kind === 'trip' && (
        <>
          {screen.hero !== null && <SectionCard style={styles.hero}>{hero(screen.hero)}</SectionCard>}
          {screen.sections.map(section)}
        </>
      )}
      {/* 翻訳タブが出ない端末（`(tabs)/_layout.tsx` と同じ条件）は、ここが AI 翻訳の入口 */}
      {Platform.OS !== 'ios' && <AiTranslateEntry />}
    </>
  );
}

const styles = StyleSheet.create({
  hero: { gap: spacing.sm },
});
