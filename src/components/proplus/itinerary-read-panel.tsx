/**
 * PP-09-A：「旅程として読み取る（AI）」のボタン・使う枠・同意・読み取り中・使えない時の知らせ（設計書 pp09 §5-1・§5-7・§5-8）。
 * 何を出すかは `useItineraryImport`（判断は core）が決め、ここは描くだけ。保存の部品を持たない。
 */
import { router } from 'expo-router';
import { Alert, Keyboard, View } from 'react-native';

import { Chip, Notice, pp } from '@/components/proplus/proplus-ui';
import { ThemedText } from '@/components/themed-text';
import { GhostButton } from '@/components/ui/GhostButton';
import { PrimaryButton } from '@/components/ui/PrimaryButton';
import { SecondaryButton } from '@/components/ui/SecondaryButton';
import { SectionCard } from '@/components/ui/SectionCard';
import { Announce } from '@/hooks/use-announce';
import type { ItineraryImport } from '@/hooks/use-itinerary-import';
import { useT } from '@/i18n';
import { itineraryNoticeView, type ItineraryMessage } from '@/lib/proplus/itinerary-screen-core';
import { featureColor } from '@/theme/tokens';

export function ItineraryReadPanel({ itinerary, tripId }: { itinerary: ItineraryImport; tripId: number | null }) {
  const t = useT();
  const { screen, readView, reading, quota, quotaFailure, checking, entranceNotice, tripState } = itinerary;

  function agree() {
    void itinerary.agree().then((saved) => {
      if (!saved) Alert.alert(t('proplus.itinerary.consent.saveFailed'));
    });
  }

  function notice(message: ItineraryMessage, onRetry: () => void) {
    const view = itineraryNoticeView(message, quota);
    return (
      <>
        {/* 結果と失敗は読み上げでも知らせる */}
        <View accessibilityLiveRegion="polite">
          <Notice tone="danger" quiet>{t(view.key, view.params)}</Notice>
          <Announce message={t(view.key, view.params)} />
        </View>
        {view.retry && <SecondaryButton title={t('aiTranslate.recovery.retry')} onPress={onRetry} />}
        {view.restore && <GhostButton title={t('plan.restore')} tone="primary" onPress={() => router.push('/purchase-restore')} />}
        {view.restore && <GhostButton title={t('nav.proplus.plans')} tone="primary" onPress={() => router.push('/pro')} />}
        {view.manual && (
          <>
            <ThemedText style={pp.muted}>{t('proplus.itinerary.manual')}</ThemedText>
            {tripId !== null && (
              <GhostButton title={t('proplus.schedule.add')} tone="primary" onPress={() => router.push({ pathname: '/proplus/event-edit', params: { tripId: String(tripId) } })} />
            )}
          </>
        )}
      </>
    );
  }

  return (
    <>
      {readView.linksOnly && (
        <Chip label={t('proplus.itinerary.linksOnly')} onPress={() => itinerary.linksOnly(Date.now())} />
      )}
      {readView.show && !screen.consentOpen && (
        <>
          <PrimaryButton title={t('proplus.itinerary.read')} onPress={() => { Keyboard.dismiss(); void itinerary.read(); }} loading={reading} disabled={!readView.enabled} />
          <ThemedText style={pp.muted}>
            {readView.remaining === null
              ? t('proplus.itinerary.costUnknown', { units: readView.units })
              : t('proplus.itinerary.cost', { units: readView.units, count: readView.remaining })}
          </ThemedText>
          <ThemedText style={pp.muted}>{t('proplus.itinerary.sendNote')}</ThemedText>
        </>
      )}
      {readView.show && screen.consentOpen && (
        <SectionCard>
          <ThemedText style={[pp.h2, { color: featureColor.schedule.onSoft }]} accessibilityRole="header">{t('proplus.itinerary.consent.title')}</ThemedText>
          <ThemedText style={pp.muted}>{t('proplus.itinerary.consent.body', { app: t('app.name') })}</ThemedText>
          <PrimaryButton title={t('proplus.itinerary.consent.agree')} onPress={agree} loading={reading} disabled={!readView.enabled} />
          <GhostButton title={t('common.cancel')} tone="primary" onPress={itinerary.closeConsent} />
        </SectionCard>
      )}
      {(checking || tripState === 'loading') && <ThemedText style={pp.muted} accessibilityLiveRegion="polite">{t('proplus.itinerary.checking')}</ThemedText>}
      {(checking || tripState === 'loading') && <Announce message={t('proplus.itinerary.checking')} />}
      {reading && !checking && <ThemedText style={pp.muted} accessibilityLiveRegion="polite">{t('proplus.itinerary.reading')}</ThemedText>}
      {reading && !checking && <Announce message={t('proplus.itinerary.reading')} />}
      {tripState === 'failed' && (
        <>
          <Notice tone="danger">{t('proplus.itinerary.tripFailed')}</Notice>
          <SecondaryButton title={t('aiTranslate.recovery.retry')} onPress={itinerary.retryTripRead} />
        </>
      )}
      {quotaFailure !== null && notice(quotaFailure, itinerary.retryQuota)}
      {entranceNotice !== null && notice(entranceNotice, itinerary.retryQuota)}
      {!reading && entranceNotice === null && screen.message !== null && notice(screen.message, () => { void itinerary.read(); })}
    </>
  );
}
