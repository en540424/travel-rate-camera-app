/**
 * Pro+の入口。買い物マップ・旅行の予定・AI翻訳へ。
 *
 * 使用中の旅行が無い時だけ、上に「進行中（使用中）の旅行がありません」の案内と、新しい旅行を作る・旅行の一覧へ行く道を出す（H-X28 3-A。`showHomeNoTripGuide`・`NoTripGuide`）。
 * 旅行は選ばない・書かない（`useTripStore((s) => s.activeTrip)` を読むだけ。使用中の旅行を読み込むのは Pro+ の layout の門 `ProPlusTripGate` だけで、
 * この画面は門が読み込みを終えた後（`content`）にしか描かれない。ここから `useTripBoot` を呼ばない）。
 */
import { router } from 'expo-router';
import { ScrollView } from 'react-native';

import { useDevPlanNoticeText } from '@/components/domain/DevPlanSection';
import { NoTripGuide } from '@/components/proplus/no-trip-guide';
import { PRO_PLUS_FEATURE_ROUTES, ProPlusFeatureList } from '@/components/proplus/plan-compare';
import { AccessNotice, Notice, pp } from '@/components/proplus/proplus-ui';
import { ShareInboxNotice } from '@/components/proplus/share-inbox-notice';
import { ThemedText } from '@/components/themed-text';
import { SectionCard } from '@/components/ui/SectionCard';
import { SettingRow } from '@/components/ui/SettingRow';
import { canConsult } from '@/config/assist-gate';
import { PRO_PLUS_QA } from '@/config/feature-flags';
import { useNoContract, useProPlusAccess, useProPlusData, useProPlusFeatures, useProPlusSimulated, useRightsState } from '@/hooks/use-proplus';
import { usePlanTier } from '@/hooks/use-purchases';
import { useT } from '@/i18n';
import { countLiveAttachments } from '@/lib/proplus/attachments-screen-core';
import { homeTripData } from '@/lib/proplus/home-counts-core';
import { countLiveListItems } from '@/lib/proplus/lists-screen-core';
import { showHomeNoTripGuide } from '@/lib/proplus/no-trip-guide-core';
import { countLiveNotes } from '@/lib/proplus/notes-screen-core';
import { countLiveReminders } from '@/lib/proplus/reminders-screen-core';
import { tierLabel } from '@/lib/proplus/proplus-purchase-core';
import { useTripStore } from '@/stores/trip-store';

export default function ProPlusHome() {
  const t = useT();
  const access = useProPlusAccess();
  const simulated = useProPlusSimulated();
  const devPlanNotice = useDevPlanNoticeText();
  const planTier = usePlanTier(); // 本物の契約（開発ビルドの「契約を装う」ではない）
  const rights = useRightsState(); // 済むまでは契約中の人も Free に見えるので、プランの名前を出さない。確認中だけ押せない（失敗の時の再試行はプラン画面にも在る）
  const { features, hasPreparing } = useProPlusFeatures();
  const noContract = useNoContract();
  const { data, blockedReason, loadStatus, deleteIncomplete } = useProPlusData();
  const activeTrip = useTripStore((s) => s.activeTrip);
  // 件数は、行を押した先に出る物（使用中の旅行の物）。旅行が無い時は、地図の場所のほかは件数を出さない（H-X87）
  const inTrip = activeTrip != null;
  const shown = homeTripData(data, activeTrip?.id ?? null);
  const places = shown.places.filter((p) => p.deletedAt === null).length;
  const events = shown.events.filter((e) => e.deletedAt === null).length;
  return (
    <ScrollView style={pp.screen} contentContainerStyle={pp.content}>
      {simulated && <Notice>{t('proplus.home.devNotice')}</Notice>}
      {devPlanNotice != null && <Notice>{devPlanNotice}</Notice>}
      {PRO_PLUS_QA && <Notice>{t('proplus.home.qaNotice')}</Notice>}
      <AccessNotice access={access} blocked={blockedReason} />
      <ShareInboxNotice />
      {/* 旅のしおり（PP-01 の旅行ハブ）。使用中の旅行がある時だけ */}
      {activeTrip != null && (
        <SectionCard padding={0}>
          <SettingRow label={t('proplus.hub.title')} value={activeTrip.name} shrinkValue onPress={() => router.push('/proplus/trip-hub')} />
          {canConsult(access, loadStatus, deleteIncomplete) && <SettingRow label={t('proplus.assist.title')} onPress={() => router.push('/proplus/assist')} />}
        </SectionCard>
      )}
      {/* 使用中の旅行が無い時だけ：案内と、新しい旅行を作る・旅行の一覧（終了した旅行を含む）への道（旅行は選ばない。H-X28 3-A） */}
      {showHomeNoTripGuide(activeTrip?.id ?? null) && <NoTripGuide />}
      {/* Pro+ の機能（説明と状態つき。押すとその画面へ）。状態は共通の hook から（2026-12-02 Pro+ の総点検） */}
      <ThemedText style={pp.h2} accessibilityRole="header">{t('proplusHome.section.features')}</ThemedText>
      <ThemedText style={pp.muted}>{t(hasPreparing ? 'proplusHome.intro' : 'proplusHome.introAllAvailable')}</ThemedText>
      <ProPlusFeatureList features={features} routes={PRO_PLUS_FEATURE_ROUTES} hideAvailable={noContract} />
      {/* 保存した件数（今までの行。地図・予定へ直接） */}
      <SectionCard padding={0}>
        <SettingRow label={t('proplus.feature.map.title')} value={t('proplus.home.placeCount', { count: places })} onPress={() => router.push('/proplus/map')} />
        <SettingRow label={t('proplus.feature.schedule.title')} wrapLabel value={inTrip ? t('proplus.home.eventCount', { count: events }) : undefined} onPress={() => router.push('/proplus/schedule')} />
        <SettingRow label={t('proplus.notes.title')} value={inTrip ? t('proplus.notes.home.count', { count: countLiveNotes(shown) }) : undefined} onPress={() => router.push('/proplus/notes')} />
        <SettingRow label={t('proplus.lists.packing.title')} value={inTrip ? t('proplus.lists.home.count', { count: countLiveListItems(shown, 'packing') }) : undefined} onPress={() => router.push({ pathname: '/proplus/lists', params: { kind: 'packing' } })} />
        <SettingRow label={t('proplus.lists.shopping.title')} value={inTrip ? t('proplus.lists.home.count', { count: countLiveListItems(shown, 'shopping') }) : undefined} onPress={() => router.push({ pathname: '/proplus/lists', params: { kind: 'shopping' } })} />
        <SettingRow label={t('proplus.reminders.title')} value={inTrip ? t('proplus.reminders.home.count', { count: countLiveReminders(shown) }) : undefined} onPress={() => router.push('/proplus/reminders')} />
        <SettingRow label={t('proplus.attachments.title')} wrapLabel value={inTrip ? t('proplus.attachments.home.count', { count: countLiveAttachments(shown) }) : undefined} onPress={() => router.push('/proplus/attachments')} />
        <SettingRow label={t('proplus.search.title')} value={t('proplus.search.home.value')} onPress={() => router.push('/proplus/search')} />
      </SectionCard>
      {/* 3プランの比較・購入・アップグレード・復元・現在の契約。既存のProの利用者のアップグレードもここから */}
      <SectionCard padding={0}>
        <SettingRow label={t('nav.proplus.plans')} value={rights === 'settled' ? tierLabel(planTier, t) : t(rights === 'checking' ? 'currentPlan.checking' : 'currentPlan.failed.title')} shrinkValue={rights !== 'settled'} onPress={rights === 'checking' ? undefined : () => router.push('/proplus/plans')} />
      </SectionCard>
    </ScrollView>
  );
}
