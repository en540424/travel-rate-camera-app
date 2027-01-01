/**
 * PP-01：Pro+ の旅行ホーム（旅行タブの上の部分。design/pp01-plus-home-design-2026-12.md §2・§5）。
 * 置くのは、契約中（`full`）で、使用中の旅行が終了していない時だけ。ここは読んで並べるだけで、値と文は `plus-home-core.ts`、描くのは `plus-home-parts.tsx`。
 * 出せない時（終了日の後・旅行や保存が読めない）は `classic`（今の見せ方）をそのまま返す。
 */
import { router } from 'expo-router';
import { type ReactNode, useLayoutEffect, useMemo, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AiTranslateEntry } from '@/components/domain/AiTranslateEntry';
import { useDevPlanNoticeText } from '@/components/domain/DevPlanSection';
import { useTripCover } from '@/components/domain/TripCover';
import { BudgetCard, CardGrid, HeroCard, HOME_GAP, HomeBand, HomeCoverBand, HomeHeader, HomeNote, HomeRows, SectionHeading } from '@/components/proplus/plus-home-parts';
import { Notice, pp } from '@/components/proplus/proplus-ui';
import { ShareInboxNotice } from '@/components/proplus/share-inbox-notice';
import { ThemedText } from '@/components/themed-text';
import { SettingRow, SettingSection } from '@/components/ui';
import { canConsult } from '@/config/assist-gate';
import { PRO_PLUS_QA } from '@/config/feature-flags';
import { tripColorOf } from '@/config/trip-colors';
import type { TripRow } from '@/db/queries/trips';
import { useNow } from '@/hooks/use-now';
import { useOpenMapLink } from '@/hooks/use-open-map-link';
import { usePlusWelcome } from '@/hooks/use-plus-welcome';
import { useProPlusDataOnFocus, useProPlusSimulated, useRightsSettled } from '@/hooks/use-proplus';
import { useRateLabels } from '@/hooks/use-rate-labels';
import { useTripHub } from '@/hooks/use-trip-hub';
import { useAppLanguage, useT } from '@/i18n';
import { REGION_FORMAT } from '@/i18n/region-format';
import { deviceTimeZone } from '@/lib/proplus/device-services';
import { buildPlusHome, type PlusHomeHref } from '@/lib/proplus/plus-home-core';
import { plusWelcomeReady } from '@/lib/proplus/plus-welcome-core';
import { internalHref } from '@/lib/proplus/screen-flow-core';
import { tripPalette } from '@/theme/tokens';
import { continuingUntil, formatClockTime, formatEventTimeLocal } from '@/utils/locale-date-core';

const open = (href: PlusHomeHref) => router.push(internalHref(href));

export function PlusHome({ classic, trip, onSwitch, onBand }: {
  classic: ReactNode; trip: TripRow; onSwitch: () => void;
  /**
   * 帯の色を置く側へ知らせる（帯が無い時は null）。帯の外の上の安全域を同じ色にするため。
   * `photo` は帯が写真の時だけ：写真は安全域（`top`）まで敷くので、置く側は空けない。`height` は帯の高さ
   */
  onBand?: (color: string | null, photo?: { height: number; top: number } | null) => void;
}) {
  const t = useT();
  const language = useAppLanguage();
  const rateLabels = useRateLabels();
  const now = useNow();
  const settled = useRightsSettled();
  const simulated = useProPlusSimulated();
  const devPlanNotice = useDevPlanNoticeText();
  const openMapLink = useOpenMapLink();
  const { base, plus, access } = useTripHub(trip.id, { departureByDevice: true });
  const { data, loadStatus, deleteIncomplete } = useProPlusDataOnFocus();
  const consult = canConsult(access, loadStatus, deleteIncomplete);
  const home = useMemo(
    () => (base.kind === 'trip' && base.phase !== 'after' && !base.trip.ended && plus.kind === 'ready' && plus.today !== null
      ? buildPlusHome({
        base, plus, data, now, deviceTz: deviceTimeZone(), consult, t, rateLabels,
        eventTime: (e) => formatEventTimeLocal(e, t, REGION_FORMAT.clock, language),
        untilText: (e, date) => continuingUntil(e, date, t, REGION_FORMAT.clock, language),
        clockText: (local) => formatClockTime(Number(local.slice(11, 13)), Number(local.slice(14, 16)), REGION_FORMAT.clock, language, t),
      })
      : null),
    [base, plus, data, now, consult, t, language, rateLabels],
  );
  // 新しいホームを出せる時だけ案内する（今の見せ方の人の 1 回きりの印を使わない）
  usePlusWelcome({ ready: plusWelcomeReady({ access, rightsSettled: settled, hasTrip: home !== null, loadStatus, deleteIncomplete }) });

  // 今の見せ方と決まる物を先に見る（読み込み中の見出しを一瞬出してから入れ替えない）
  const useClassic = base.kind === 'failed' || base.kind === 'missing' || base.kind === 'no_trip'
    || (base.kind === 'trip' && (base.phase === 'after' || base.trip.ended))
    || (plus.kind !== 'ready' && plus.kind !== 'loading')
    || (plus.kind === 'ready' && plus.today === null);
  const tripColor = tripPalette[tripColorOf(trip)].base;
  const band = useClassic ? null : tripColor;
  const { cover, onError } = useTripCover(trip);
  const { top } = useSafeAreaInsets();
  const [coverHeight, setCoverHeight] = useState(0);
  const photoHeight = band !== null && cover !== null ? coverHeight : null;
  // 描く前に知らせる（安全域と帯の色が、一瞬違って見えない）
  useLayoutEffect(() => {
    onBand?.(band, photoHeight === null ? null : { height: photoHeight, top });
    return () => onBand?.(null);
  }, [band, photoHeight, top, onBand]);
  if (useClassic) return classic;

  if (home === null || base.kind !== 'trip' || plus.kind !== 'ready') {
    return (
      <View style={styles.home}>
        {cover === null ? (
          <HomeBand tripColor={tripColor}>
            <HomeHeader name={trip.name} tripColor={tripColor} />
          </HomeBand>
        ) : (
          // 期間の行の分を空けておく（読み終わった時に高さが跳ねない）
          <HomeCoverBand name={trip.name} meta=" " tripColor={tripColor} cover={cover} onError={onError} top={top} onHeight={setCoverHeight} />
        )}
        <ThemedText style={pp.muted}>{t('proplus.ui.loading')}</ThemedText>
      </View>
    );
  }

  const budget = <BudgetCard budget={home.budget} open={open} />;
  const notices = (
    <>
      {simulated && <Notice>{t('proplus.home.devNotice')}</Notice>}
      {devPlanNotice != null && <Notice>{devPlanNotice}</Notice>}
      {PRO_PLUS_QA && <Notice>{t('proplus.home.qaNotice')}</Notice>}
      {plus.notice === 'saveUnknown' && <Notice tone="danger">{t('proplus.notes.saveUnknown')}</Notice>}
      <ShareInboxNotice />
    </>
  );
  return (
    <View style={styles.home}>
      {cover === null ? (
        <HomeBand tripColor={tripColor} overlap>
          <HomeHeader {...home.header} tripColor={tripColor} />
          {notices}
        </HomeBand>
      ) : (
        <HomeCoverBand {...home.header} tripColor={tripColor} cover={cover} onError={onError} overlap top={top} onHeight={setCoverHeight} />
      )}
      <HeroCard hero={home.hero} open={open} onMap={openMapLink} />
      {cover !== null && notices}
      {home.budgetPlace === 'afterHero' && budget}
      <SectionHeading text={home.heading} />
      <CardGrid cards={home.cards} open={open} />
      <HomeRows rows={home.rows} open={open} />
      {home.budgetPlace === 'afterCards' && budget}
      {home.note !== null && <HomeNote>{home.note}</HomeNote>}
      <SettingSection title={home.more.heading}>
        {home.more.rows.map((row) => (
          <View key={row.key}>
            <SettingRow label={row.label} value={row.value ?? undefined} shrinkValue onPress={() => open(row.href)} />
            {row.sub !== null && <ThemedText style={[pp.muted, styles.rowSub]}>{row.sub}</ThemedText>}
          </View>
        ))}
        {base.trip.recordable && (
          <SettingRow label={t('trip.action.edit')} wrapLabel onPress={() => router.push({ pathname: '/trip-edit', params: { id: String(trip.id) } })} />
        )}
        <SettingRow label={t('settings.hero.switch')} wrapLabel onPress={onSwitch} />
      </SettingSection>
      {/* 翻訳タブが出ない端末（`(tabs)/_layout.tsx` と同じ条件）は、ここが AI 翻訳の入口 */}
      {Platform.OS !== 'ios' && <AiTranslateEntry />}
    </View>
  );
}

const styles = StyleSheet.create({
  home: { gap: HOME_GAP },
  rowSub: { paddingHorizontal: 16, paddingBottom: 12 },
});
