/** Pro+の入口。買い物マップ・旅行の予定・AI翻訳へ。 */
import { router } from 'expo-router';
import { ScrollView } from 'react-native';

import { useDevPlanNoticeText } from '@/components/domain/DevPlanSection';
import { AccessNotice, Notice, pp } from '@/components/proplus/proplus-ui';
import { SectionCard } from '@/components/ui/SectionCard';
import { SettingRow } from '@/components/ui/SettingRow';
import { PRO_PLUS_QA } from '@/config/feature-flags';
import { useProPlusAccess, useProPlusData, useProPlusSimulated } from '@/hooks/use-proplus';
import { usePlanTier } from '@/hooks/use-purchases';
import { useT } from '@/i18n';
import { tierLabel } from '@/lib/proplus/proplus-purchase-core';

export default function ProPlusHome() {
  const t = useT();
  const access = useProPlusAccess();
  const simulated = useProPlusSimulated();
  const devPlanNotice = useDevPlanNoticeText();
  const planTier = usePlanTier(); // 本物の契約（開発ビルドの「契約を装う」ではない）
  const { data, blockedReason } = useProPlusData();
  const places = data.places.filter((p) => p.deletedAt === null).length;
  const events = data.events.filter((e) => e.deletedAt === null).length;
  return (
    <ScrollView style={pp.screen} contentContainerStyle={pp.content}>
      {simulated && <Notice>{t('proplus.home.devNotice')}</Notice>}
      {devPlanNotice != null && <Notice>{devPlanNotice}</Notice>}
      {PRO_PLUS_QA && <Notice>{t('proplus.home.qaNotice')}</Notice>}
      <AccessNotice access={access} blocked={blockedReason} />
      <SectionCard padding={0}>
        <SettingRow label={t('proplus.feature.map.title')} value={t('proplus.home.placeCount', { count: places })} onPress={() => router.push('/proplus/map')} />
        <SettingRow label={t('proplus.feature.schedule.title')} value={t('proplus.home.eventCount', { count: events })} onPress={() => router.push('/proplus/schedule')} />
        <SettingRow label={t('proplus.compare.aiTranslate')} onPress={() => router.push('/proplus/ai-translate')} />
      </SectionCard>
      {/* 3プランの比較・購入・アップグレード・復元・現在の契約。既存のProの利用者のアップグレードもここから */}
      <SectionCard padding={0}>
        <SettingRow label={t('nav.proplus.plans')} value={tierLabel(planTier, t)} onPress={() => router.push('/proplus/plans')} />
      </SectionCard>
    </ScrollView>
  );
}
