/**
 * 旅のしおり（PP-01 の旅行ハブ。設計書 design/pp01-hub-screen-and-pp02-day-flow-design-2026-12.md §1・§2）。
 * 並び・行き先・文は `lib/proplus/trip-hub-screen-core.ts` が決め、この画面は返った物を描くだけ。値は `useTripHub`。
 * 経路の引数 `tripId` があればその旅行（終了した旅行でもよい）。形が違えば「旅行が見つかりません」（使用中の旅行へ落とさない）。
 * この画面は何も書かない（旅行の切り替えは `TripHubSwitch`＝今の切り替えのシート）。「×」で閉じた紹介は、画面を開いている間だけ覚える。
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { NoTripGuide } from '@/components/proplus/no-trip-guide';
import { AccessNotice, LinkRow, Notice, pp } from '@/components/proplus/proplus-ui';
import { TripHubSwitch } from '@/components/proplus/trip-hub-switch';
import { ThemedText } from '@/components/themed-text';
import { SecondaryButton } from '@/components/ui/SecondaryButton';
import { SectionCard } from '@/components/ui/SectionCard';
import { SettingRow } from '@/components/ui/SettingRow';
import { canConsult } from '@/config/assist-gate';
import { useProPlusData, useRightsSettled } from '@/hooks/use-proplus';
import { useRateLabels } from '@/hooks/use-rate-labels';
import { useTripHub } from '@/hooks/use-trip-hub';
import { useTripRegions } from '@/hooks/use-trip-regions';
import { useAppLanguage, useT } from '@/i18n';
import { REGION_FORMAT } from '@/i18n/region-format';
import { deviceTimeZone } from '@/lib/proplus/device-services';
import { parseRouteTripId, screenTripId, type RouteTripId } from '@/lib/proplus/opened-trip-core';
import { internalHref } from '@/lib/proplus/screen-flow-core';
import { buildTripHubScreen, type HubHero, type HubHref, type HubNavRow, type HubSection } from '@/lib/proplus/trip-hub-screen-core';
import { TRIP_REGIONS_ACTIVE } from '@/lib/trip-regions-flag';
import { useTripStore } from '@/stores/trip-store';
import { color, radius, spacing } from '@/theme/tokens';
import { continuingUntil, formatEventTimeLocal } from '@/utils/locale-date-core';

const open = (href: HubHref) => router.push(internalHref(href));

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
  const regions = useTripRegions(hub.base.kind === 'trip' ? hub.base.trip.id : null, TRIP_REGIONS_ACTIVE).codes;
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

  const navRow = (row: HubNavRow) => (
    <View key={row.key}>
      <SettingRow label={row.label} value={row.value ?? undefined} shrinkValue onPress={() => open(row.href)} />
      {row.sub !== null && <ThemedText style={[pp.muted, styles.rowSub]}>{row.sub}</ThemedText>}
    </View>
  );

  const hero = (h: HubHero) => {
    if (h.kind === 'loading' || h.kind === 'failed') return <ThemedText style={pp.muted}>{h.text}</ThemedText>;
    if (h.kind === 'money') {
      const body = (
        <>
          <ThemedText style={pp.muted}>{h.label}</ThemedText>
          <ThemedText style={h.big ? styles.star : pp.muted}>{h.value}</ThemedText>
          {h.sub !== null && <ThemedText style={pp.muted}>{h.sub}</ThemedText>}
        </>
      );
      const href = h.href;
      return href === null ? <View>{body}</View> : <Pressable accessibilityRole="button" onPress={() => open(href)}>{body}</Pressable>;
    }
    const reminder = h.reminder;
    const href = reminder?.href ?? null;
    const reminderLine = reminder === null ? null : (
      <Pressable accessibilityRole={href === null ? undefined : 'button'} disabled={href === null} onPress={() => { if (href !== null) open(href); }}>
        <ThemedText style={[pp.muted, styles.reminder]}>{reminder.text}</ThemedText>
      </Pressable>
    );
    if (h.kind === 'next') {
      return (
        <>
          <Pressable accessibilityRole="button" onPress={() => open(h.href)}>
            <ThemedText style={pp.muted}>{h.label}</ThemedText>
            <ThemedText style={styles.star}>{h.time}</ThemedText>
            <ThemedText style={styles.heroTitle}>{h.title}</ThemedText>
            {h.sub !== '' && <ThemedText style={pp.muted}>{h.sub}</ThemedText>}
          </Pressable>
          {reminderLine}
        </>
      );
    }
    return (
      <>
        <ThemedText style={styles.heroTitle}>{h.title}</ThemedText>
        {h.body !== null && <ThemedText style={pp.muted}>{h.body}</ThemedText>}
        <SecondaryButton title={h.button.label} onPress={() => open(h.button.href)} style={styles.heroButton} />
        {reminderLine}
      </>
    );
  };

  const section = (s: HubSection) => {
    switch (s.kind) {
      case 'head': {
        const edit = s.edit;
        return (
          <SectionCard key={s.kind} style={styles.card}>
            <View style={styles.nameRow}>
              <ThemedText style={styles.name}>{s.name}</ThemedText>
              {s.badge !== null && (
                <View style={[styles.badge, s.badge.live && styles.badgeLive]}>
                  <ThemedText style={[styles.badgeText, s.badge.live && styles.badgeTextLive]}>{s.badge.text}</ThemedText>
                </View>
              )}
            </View>
            {s.meta !== '' && <ThemedText style={pp.muted}>{s.meta}</ThemedText>}
            <View style={styles.hero}>{hero(s.hero)}</View>
            {edit !== null && <SecondaryButton title={edit.label} onPress={() => open(edit.href)} />}
            {s.canSwitch && <SecondaryButton title={t('settings.hero.switch')} onPress={onSwitch} />}
          </SectionCard>
        );
      }
      case 'readOnly':
        return <Notice key={s.kind}>{s.text}</Notice>;
      case 'today':
        return (
          <View key={s.kind}>
            <ThemedText style={pp.h2} accessibilityRole="header">{s.heading}</ThemedText>
            <SectionCard>
              {s.rows.map((row) => <LinkRow key={row.id} title={row.title} sub={row.sub} onPress={() => open(row.href)} />)}
              <LinkRow title={s.count.label} onPress={() => open(s.count.href)} />
            </SectionCard>
          </View>
        );
      case 'packing':
        return (
          <Pressable key={s.kind} accessibilityRole="button" onPress={() => open(s.href)}>
            <SectionCard style={styles.card}>
              <ThemedText style={styles.heroTitle}>{s.text}</ThemedText>
              <View style={styles.track}>
                <View style={[styles.fill, { width: `${Math.round(s.ratio * 100)}%` }]} />
              </View>
            </SectionCard>
          </Pressable>
        );
      case 'money':
        return (
          <View key={s.kind}>
            <ThemedText style={pp.h2} accessibilityRole="header">{s.heading}</ThemedText>
            <SectionCard style={styles.card}>
              {s.budget !== null && (
                <View style={styles.line}>
                  <ThemedText style={pp.muted}>{s.budget.label}</ThemedText>
                  <ThemedText style={styles.heroTitle}>{s.budget.value}</ThemedText>
                </View>
              )}
              {s.records.kind === 'note' ? <ThemedText style={pp.muted}>{s.records.text}</ThemedText> : (
                <View style={styles.boxes}>
                  <View style={[styles.box, { backgroundColor: color.candidateSoft }]}>
                    <ThemedText style={pp.muted}>{s.records.candidate.label}</ThemedText>
                    <ThemedText style={[styles.boxValue, { color: color.candidateText }]}>{s.records.candidate.value}</ThemedText>
                  </View>
                  <View style={[styles.box, { backgroundColor: color.primarySoft }]}>
                    <ThemedText style={pp.muted}>{s.records.purchased.label}</ThemedText>
                    <ThemedText style={[styles.boxValue, { color: color.purchasedText }]}>{s.records.purchased.value}</ThemedText>
                  </View>
                </View>
              )}
              {s.rate.map((text) => <ThemedText key={text} style={pp.muted}>{text}</ThemedText>)}
            </SectionCard>
          </View>
        );
      case 'intro':
        // 確認中・失敗の帯（再試行）は `AccessNotice` が描く
        if (!settled) return <AccessNotice key={s.kind} access={hub.access} />;
        return (
          <SectionCard key={s.kind}>
            <View style={styles.intro}>
              <Pressable accessibilityRole="button" style={styles.introText} onPress={() => open(s.href)}>
                <ThemedText style={styles.introLabel}>{s.text} ›</ThemedText>
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel={t('common.close')} hitSlop={12} onPress={onHideIntro}>
                <ThemedText style={styles.close}>×</ThemedText>
              </Pressable>
            </View>
          </SectionCard>
        );
      case 'rows':
        return (
          <View key={s.kind}>
            <ThemedText style={pp.h2} accessibilityRole="header">{s.heading}</ThemedText>
            {s.loading !== null && <ThemedText style={pp.muted}>{s.loading}</ThemedText>}
            <SectionCard padding={0}>{s.rows.map(navRow)}</SectionCard>
          </View>
        );
    }
  };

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
      {screen.kind === 'trip' && screen.sections.map(section)}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing.sm },
  nameRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm },
  name: { fontSize: 17, fontWeight: '700', color: color.text, flexShrink: 1 },
  badge: { backgroundColor: color.line2, borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 2 },
  badgeLive: { backgroundColor: color.primarySoft },
  badgeText: { fontSize: 11, fontWeight: '700', color: color.muted },
  badgeTextLive: { color: color.primaryDark },
  hero: { paddingVertical: spacing.sm, gap: spacing.sm },
  star: { fontSize: 30, lineHeight: 38, fontWeight: '700', color: color.text, fontVariant: ['tabular-nums'] },
  heroTitle: { fontSize: 15, fontWeight: '700', color: color.text },
  heroButton: { marginTop: spacing.sm },
  reminder: { paddingVertical: spacing.sm },
  track: { height: 6, borderRadius: radius.pill, backgroundColor: color.line2, overflow: 'hidden' },
  fill: { height: '100%', backgroundColor: color.primary },
  line: { gap: 2 },
  boxes: { flexDirection: 'row', gap: spacing.sm },
  box: { flex: 1, borderRadius: radius.chip, padding: spacing.md, gap: 2 },
  boxValue: { fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
  rowSub: { paddingHorizontal: 16, paddingBottom: spacing.sm },
  intro: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  introText: { flex: 1 },
  introLabel: { fontSize: 13, color: color.primaryDark, lineHeight: 19 },
  close: { fontSize: 20, color: color.muted },
});
