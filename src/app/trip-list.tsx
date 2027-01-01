import { router, useFocusEffect, useNavigationContainerRef } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useCallback, useMemo, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { CurrencyFlagImage } from '@/components/domain';
import { CoverPhoto, CoverShade, useTripCover } from '@/components/domain/TripCover';
import { TripLimitSheet } from '@/components/domain/TripLimitSheet';
import { openHistoryList } from '@/components/navigation/open-history-list';
import { tripColorOf } from '@/config/trip-colors';
import type { TripRow } from '@/db/queries/trips';
import { useAllHistory } from '@/hooks/use-all-history';
import { useRateNow } from '@/hooks/use-resolved-trip-rate';
import { useTrips } from '@/hooks/use-trips';
import { color, onTripBase, radius, shadow, tripPalette } from '@/theme/tokens';
import { computeBudgetStatsFromTotals, EMPTY_BUDGET_TOTALS } from '@/utils/budget-core';
import { useRateLabels } from '@/hooks/use-rate-labels';
import { formatHomeAmount } from '@/utils/format';
import { budgetUnitsForHome, isDomesticTrip, tripHomeCurrency } from '@/utils/home-currency-core';
import { useStaleOk } from '@/hooks/use-active-trip-rate';
import { formatTripPeriod } from '@/utils/trip-period-core';
import { tripShortRateText } from '@/utils/trip-rate-text';
import { AMOUNT_BOXES, cardInnerWidth, MIN_AMOUNT_SCALE, shrinkFloorWidth } from '@/utils/text-fit';
import { type TypedTranslator, useT } from '@/i18n';

function monthLabel(t: TripRow, tr: TypedTranslator): string {
  const src = t.started_at ?? t.created_at;
  const m = src?.slice(5, 7);
  return m ? tr('tripList.month', { month: parseInt(m, 10) }) : '';
}

/** ほかの旅行の小さい写真（飾り）。写真が無い・読めない旅行は、色の地にかばん */
function OtherTripThumb({ trip }: { trip: TripRow }) {
  const { cover, onError } = useTripCover(trip);
  return (
    <View
      style={[styles.thumb, { backgroundColor: tripPalette[tripColorOf(trip)].base }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants">
      {cover ? (
        <CoverPhoto {...cover} onError={onError} />
      ) : (
        <SymbolView name={{ ios: 'suitcase.fill', android: 'luggage', web: 'luggage' }} tintColor={onTripBase.text} size={28} />
      )}
    </View>
  );
}

export default function TripListScreen() {
  const { activeTrip, switchTrip, endCurrentAndSwitchTrip, isReadOnlyTrip } = useTrips();
  // このファイルでは旅行の行を `t` と呼ぶ箇所が多い（TripRow）ため、翻訳関数は `tr`
  const tr = useT();
  const { fontScale, width } = useWindowDimensions();
  const rateLabels = useRateLabels();
  const container = useNavigationContainerRef();
  // 集計は表示用2000件ではなくSQL集計（totalsByTrip）を使う。残り予算＝予算−購入済み（候補は差し引かない）
  const { tripMap, totalsByTrip, reload } = useAllHistory();
  /** 無料版で切替がブロックされた切替先（「記録中の旅行は1件まで」シートを出す） */
  const [limitTargetId, setLimitTargetId] = useState<number | null>(null);
  // 終了＋切替の処理中。連打で同じ処理を並行させない（trip-createのcreatingRefと同じ考え方）
  const endingRef = useRef(false);

  // 旅行切替失敗時に無言で終わらないよう try/catch + Alert を追加（S-08）。切替処理本体は変更しない。
  async function handleSwitchTrip(id: number) {
    try {
      const result = await switchTrip(id);
      if (result.blocked) setLimitTargetId(id);
    } catch (err) {
      console.warn('[trip-list switch error]', err);
      Alert.alert(
        tr('trip.alert.switchFailed.title'),
        tr('tripEdit.alert.tryAgain'),
        [{ text: tr('common.ok') }],
      );
    }
  }

  /** シートで「今の旅行を終了して切り替える」を確認した後。終了した旅行の記録はそのまま残る */
  async function handleEndCurrentAndSwitch(id: number) {
    if (endingRef.current) return;
    endingRef.current = true;
    setLimitTargetId(null);
    try {
      await endCurrentAndSwitchTrip(id);
      await reload();
    } catch (err) {
      console.warn('[trip-list end and switch error]', err);
      Alert.alert(tr('trip.alert.switchFailed.title'), tr('tripEdit.alert.tryAgain'), [{ text: tr('common.ok') }]);
    } finally {
      endingRef.current = false;
    }
  }

  /** 終了済み・無料版で閲覧のみの旅行は記録一覧へ、それ以外は従来どおり編集画面へ */
  function openTrip(t: TripRow) {
    if (t.archived_at != null || isReadOnlyTrip(t.id)) {
      router.push({ pathname: '/trip-records', params: { id: String(t.id) } });
    } else {
      router.push({ pathname: '/trip-edit', params: { id: String(t.id) } });
    }
  }

  useFocusEffect(
    useCallback(() => {
      reload();
    }, [reload]),
  );

  const trips = useMemo(() => {
    const all = [...tripMap.values()];
    const live = all.filter((t) => t.archived_at == null).sort((a, b) => b.is_active - a.is_active);
    const archived = all.filter((t) => t.archived_at != null);
    return [...live, ...archived];
  }, [tripMap]);

  const active = trips.find((t) => t.id === activeTrip?.id) ?? null;
  const others = trips.filter((t) => t.id !== active?.id);
  const { cover: activeCover, onError: onActiveCoverError } = useTripCover(active);
  // 旅行ごとの使うレートは `resolveTripRate` で決める（`manual_rate` を直接読まない。自動の旅行を「未設定」に見せない：設計書 §4-2-3）。
  // `now` は自動の旅行がある間だけ1分ごとに進む
  const rateNow = useRateNow(trips.some((trip) => trip.rate_mode === 'auto'));
  const isStaleOk = useStaleOk();

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.topRow}>
          <ThemedText style={styles.title}>{tr('tripList.title')}</ThemedText>
          <Pressable
            onPress={() => router.push('/trip-create')}
            accessibilityRole="button"
            hitSlop={{ top: 4, bottom: 4 }}
            style={({ pressed }) => [styles.newBtn, pressed && styles.pressed]}>
            <ThemedText style={styles.newBtnText}>{tr('tripList.new')}</ThemedText>
          </Pressable>
        </View>

        {/* アクティブ旅行（大カード） */}
        {active && (() => {
          const s = totalsByTrip.get(active.id) ?? EMPTY_BUDGET_TOTALS;
          const remaining = computeBudgetStatsFromTotals(s, active.budget_jpy, budgetUnitsForHome(active.target_currency)).remainingBudget;
          const cur = active.base_currency;
          const { base } = tripPalette[tripColorOf(active)];
          const badge = (
            <View style={styles.usingBadge}><ThemedText style={[styles.usingBadgeText, { color: base }]}>{tr('trip.badge.inUse')}</ThemedText></View>
          );
          const rate = (
            <View style={styles.rateFlagRow}>
              <CurrencyFlagImage currency={cur} size={14} outlined />
              <ThemedText style={styles.activeRate}>
                {isDomesticTrip(active) ? tr('rateSetup.hero.domestic') : tripShortRateText(active, rateNow, rateLabels, isStaleOk(active))}
              </ThemedText>
            </View>
          );
          const budget = (
            <View style={styles.budgetRow}>
              <View style={[styles.budgetMain, { minWidth: shrinkFloorWidth(active.budget_jpy > 0 ? formatHomeAmount(remaining, tripHomeCurrency(active)) : tr('trip.budgetUnset'), styles.budgetValue.fontSize, fontScale, cardInnerWidth(width, ...AMOUNT_BOXES.tripListActive)) }]}>
                <ThemedText style={styles.budgetLabel}>{tr('history.summary.remainingBudget')}</ThemedText>
                <ThemedText
                  style={styles.budgetValue}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={MIN_AMOUNT_SCALE}>
                  {active.budget_jpy > 0 ? formatHomeAmount(remaining, tripHomeCurrency(active)) : tr('trip.budgetUnset')}
                </ThemedText>
              </View>
              <View style={styles.budgetMeta}>
                <ThemedText style={styles.budgetMetaText}>
                  {tr('tripList.budget', { amount: active.budget_jpy > 0 ? formatHomeAmount(active.budget_jpy, tripHomeCurrency(active)) : '—' })}
                </ThemedText>
                {monthLabel(active, tr) !== '' && <ThemedText style={styles.budgetMetaText}>{monthLabel(active, tr)}</ThemedText>}
              </View>
            </View>
          );
          const stats = (
            <View style={styles.statBoxes}>
              <View style={[styles.statBox, styles.statBoxCandidate]}>
                <ThemedText style={styles.statBoxLabel}>{tr('trip.stat.candidate', { count: s.candidateCount })}</ThemedText>
                <ThemedText style={[styles.statBoxValue, { color: color.candidateTextOnSoft }]}>{formatHomeAmount(s.candidateTotalJpy, tripHomeCurrency(active))}</ThemedText>
              </View>
              <View style={[styles.statBox, styles.statBoxPurchased]}>
                <ThemedText style={styles.statBoxLabel}>{tr('trip.stat.purchased', { count: s.purchasedCount })}</ThemedText>
                <ThemedText style={[styles.statBoxValue, { color: color.purchasedText }]}>{formatHomeAmount(s.purchasedTotalJpy, tripHomeCurrency(active))}</ThemedText>
              </View>
            </View>
          );
          const actions = (
            <View style={styles.activeActions}>
              <Pressable
                onPress={() => router.push({ pathname: '/trip-edit', params: { id: String(active.id) } })}
                accessibilityRole="button"
                style={({ pressed }) => [styles.actionBtn, pressed && styles.pressed]}>
                <ThemedText style={styles.actionBtnText}>{tr('common.edit')}</ThemedText>
              </Pressable>
              <Pressable
                // `dismissAll`＋`navigate` は、開いたままの詳細の上に 2 枚目の履歴の一覧を積む
                onPress={() => openHistoryList(container)}
                accessibilityRole="button"
                style={({ pressed }) => [styles.actionBtn, pressed && styles.pressed]}>
                <ThemedText style={styles.actionBtnText}>{tr('tripList.viewHistory')}</ThemedText>
              </Pressable>
            </View>
          );
          if (activeCover) {
            const period = formatTripPeriod(active.started_at, active.ended_at, tr);
            return (
              <View style={[styles.activeCover, { backgroundColor: base }]}>
                <View style={styles.coverFrame}>
                  <CoverPhoto {...activeCover} onError={onActiveCoverError} />
                  <View style={styles.coverBadgeRow}>{badge}</View>
                  <CoverShade fade={46} style={styles.coverCaption}>
                    <ThemedText style={styles.activeName}>{active.name}</ThemedText>
                    <View style={styles.coverMeta}>
                      {period != null && <ThemedText style={styles.activeRate}>{period}</ThemedText>}
                      {rate}
                    </View>
                  </CoverShade>
                </View>
                <View style={styles.coverBody}>
                  {budget}
                  {stats}
                  {actions}
                </View>
              </View>
            );
          }
          return (
            <View style={[styles.activeCard, { backgroundColor: base }]}>
              <View style={styles.activeTop}>
                <View style={styles.nameWrap}>
                  <ThemedText style={styles.activeName} numberOfLines={fontScale >= 1.35 ? undefined : 1}>{active.name}</ThemedText>
                  {badge}
                </View>
                {rate}
              </View>
              {budget}
              {stats}
              {actions}
            </View>
          );
        })()}

        {/* ほかの旅行 */}
        {others.length > 0 && (
          <>
            <ThemedText style={styles.sectionLabel}>{tr('tripList.others')}</ThemedText>
            {others.map((t) => {
              const s = totalsByTrip.get(t.id) ?? EMPTY_BUDGET_TOTALS;
              const archived = t.archived_at != null;
              const remaining = computeBudgetStatsFromTotals(s, t.budget_jpy, budgetUnitsForHome(t.target_currency)).remainingBudget;
              const cur = t.base_currency;
              return (
                <Pressable
                  key={t.id}
                  onPress={() => openTrip(t)}
                  accessibilityRole="button"
                  style={({ pressed }) => [styles.otherCard, archived && styles.otherCardArchived, pressed && styles.pressed]}
                  // 読み上げではカードが 1 つの要素になるので、中の「この旅行を使う」は操作として出す
                  accessibilityActions={archived ? undefined : [{ name: 'use', label: tr('tripList.useTrip') }]}
                  onAccessibilityAction={({ nativeEvent: { actionName } }) => { if (actionName === 'use' && !archived) void handleSwitchTrip(t.id); }}>
                  <View style={styles.otherHead}>
                    <OtherTripThumb trip={t} />
                    <View style={styles.otherBody}>
                      <View style={styles.otherTop}>
                        <View style={styles.nameWrap}>
                          <View style={[styles.colorDot, { backgroundColor: tripPalette[tripColorOf(t)].base }]} />
                          {/* 小さい写真の分だけ幅が狭いので、1 行で切らない */}
                          <ThemedText style={styles.otherName} numberOfLines={fontScale >= 1.35 ? undefined : 2}>{t.name}</ThemedText>
                        </View>
                        {/* 札が名前の幅を取らないように、名前の行の外に置く */}
                        {archived && <View style={styles.endBadge}><ThemedText style={styles.endBadgeText}>{tr('trip.badge.ended')}</ThemedText></View>}
                        <View style={styles.rateFlagRow}>
                          <CurrencyFlagImage currency={cur} size={13} outlined />
                          {!isDomesticTrip(t) && (
                            <ThemedText style={styles.otherRate}>{tripShortRateText(t, rateNow, rateLabels, isStaleOk(t))}</ThemedText>
                          )}
                        </View>
                      </View>
                      {/* アーカイブ済みの「使用」は購入済み合計（候補は支出ではない） */}
                      <ThemedText style={styles.otherBudget}>
                        {archived ? tr('trip.used', { amount: formatHomeAmount(s.purchasedTotalJpy, tripHomeCurrency(t)) }) : t.budget_jpy > 0 ? tr('home.hero.remaining', { amount: formatHomeAmount(remaining, tripHomeCurrency(t)) }) : tr('trip.budgetUnset')}
                      </ThemedText>
                      <ThemedText style={styles.otherMeta}>
                        {monthLabel(t, tr) !== ''
                          ? tr('tripList.metaWithMonth', { candidate: s.candidateCount, purchased: s.purchasedCount, month: monthLabel(t, tr) })
                          : tr('tripList.meta', { candidate: s.candidateCount, purchased: s.purchasedCount })}
                      </ThemedText>
                    </View>
                  </View>
                  {archived ? (
                    <ThemedText style={styles.archivedHint}>{tr('tripList.archivedHint')}</ThemedText>
                  ) : (
                    <Pressable
                      onPress={() => { void handleSwitchTrip(t.id); }}
                      accessibilityRole="button"
                      style={({ pressed }) => [styles.useBtn, pressed && styles.pressed]}
                      accessibilityElementsHidden>
                      <ThemedText style={styles.useBtnText}>{tr('tripList.useTrip')}</ThemedText>
                    </Pressable>
                  )}
                </Pressable>
              );
            })}
          </>
        )}
      </ScrollView>

      <TripLimitSheet
        visible={limitTargetId != null}
        onClose={() => setLimitTargetId(null)}
        onUpgrade={() => { setLimitTargetId(null); router.push('/pro'); }}
        currentTripName={active?.name}
        onEndCurrent={() => { if (limitTargetId != null) void handleEndCurrentAndSwitch(limitTargetId); }}
        endCurrentLabel={tr('trip.limit.endAndSwitch')}
        confirmEndLabel={tr('trip.limit.confirmEndAndSwitch')}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bgScreen },
  scroll: { padding: 18, paddingBottom: 60, gap: 14, maxWidth: 480, width: '100%', alignSelf: 'center' },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: 24, fontWeight: '700', color: color.text, letterSpacing: -0.4 },
  newBtn: { backgroundColor: color.primary, borderRadius: radius.pill, paddingHorizontal: 16, paddingVertical: 8, ...shadow.cta },
  newBtnText: { fontSize: 14, fontWeight: '700', color: '#FFFFFF' },

  // 地は旅行の色（描画で指定）。その上の文字は純白だけ（半透明やほかの色は 4.5:1 に届かない）
  activeCard: {
    borderRadius: radius.cardLg,
    padding: 16,
    gap: 14,
    ...shadow.raised,
  },
  activeTop: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 10, rowGap: 4 },
  // 幅が足りない時は、レートの字が札の外へ出ずに折り返す（iPhone の字は、縮めてよいと書かないと縮まない）
  rateFlagRow: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 },
  nameWrap: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 },
  activeName: { fontSize: 18, fontWeight: '700', color: onTripBase.text, flexShrink: 1 },
  usingBadge: { backgroundColor: color.card, borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 2 },
  usingBadgeText: { fontSize: 11, fontWeight: '700' },
  activeRate: { flexShrink: 1, fontSize: 12.5, lineHeight: 17, fontWeight: '700', color: onTripBase.text, fontVariant: ['tabular-nums'] },
  budgetRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between', rowGap: 6 },
  budgetMain: { flexGrow: 1, flexShrink: 1, flexBasis: 0 },
  budgetLabel: { fontSize: 12, fontWeight: '700', color: onTripBase.text, marginBottom: 2 },
  budgetValue: { fontSize: 30, lineHeight: 36, fontWeight: '700', color: onTripBase.text, letterSpacing: -0.4, fontVariant: ['tabular-nums'] },
  budgetMeta: { alignItems: 'flex-end', gap: 2, marginLeft: 'auto' },
  budgetMetaText: { fontSize: 12, fontWeight: '500', color: onTripBase.text, fontVariant: ['tabular-nums'] },
  statBoxes: { flexDirection: 'row', gap: 10 },
  statBox: { flex: 1, borderRadius: radius.chip, paddingVertical: 10, paddingHorizontal: 12, gap: 2 },
  statBoxCandidate: { backgroundColor: color.candidateSoft },
  statBoxPurchased: { backgroundColor: color.primarySoft },
  statBoxLabel: { fontSize: 11.5, fontWeight: '700', color: color.body },
  statBoxValue: { fontSize: 15, lineHeight: 20, fontWeight: '700', fontVariant: ['tabular-nums'] },
  activeActions: { flexDirection: 'row', gap: 10 },
  actionBtn: { flex: 1, borderRadius: radius.button, borderWidth: 1.5, borderColor: onTripBase.outline, paddingVertical: 11, alignItems: 'center' },
  actionBtnText: { fontSize: 14, fontWeight: '700', color: onTripBase.text },

  // 表紙のあるカード：影は外側、写真を角丸で切るのは内側
  activeCover: { borderRadius: radius.cardLg, ...shadow.raised },
  coverFrame: { borderTopLeftRadius: radius.cardLg, borderTopRightRadius: radius.cardLg, overflow: 'hidden', minHeight: 172, justifyContent: 'space-between' },
  // 下の 46 は、薄くなる帯が「使用中」の札にかからない分
  coverBadgeRow: { alignItems: 'flex-start', paddingTop: 12, paddingHorizontal: 16, paddingBottom: 46 },
  coverCaption: { paddingHorizontal: 16, paddingTop: 2, paddingBottom: 12, gap: 4 },
  coverMeta: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 10, rowGap: 2 },
  coverBody: { padding: 16, gap: 14 },

  sectionLabel: { fontSize: 12, fontWeight: '700', color: color.muted, paddingHorizontal: 4, marginTop: 4 },
  otherCard: { backgroundColor: color.card, borderRadius: radius.card, borderWidth: 1, borderColor: color.line, padding: 14, gap: 6, ...shadow.card },
  otherCardArchived: { opacity: 0.6 },
  // 名前とレートが 1 行に入らない時は、名前を切らずにレートを次の行へ送る
  otherTop: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 8, rowGap: 4 },
  otherHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  otherBody: { flex: 1, minWidth: 0, gap: 6 },
  thumb: { width: 64, height: 64, borderRadius: 13, overflow: 'hidden', flexShrink: 0, alignItems: 'center', justifyContent: 'center' },
  colorDot: { width: 10, height: 10, borderRadius: 5, flexShrink: 0 },
  otherName: { fontSize: 15, fontWeight: '700', color: color.text, flexShrink: 1 },
  // `marginRight`：名前のすぐ隣に付ける（行の空きの真ん中に浮かせない）
  endBadge: { marginRight: 'auto', backgroundColor: color.line2, borderRadius: radius.pill, paddingHorizontal: 7, paddingVertical: 1 },
  endBadgeText: { fontSize: 10.5, fontWeight: '700', color: color.muted },
  otherRate: { flexShrink: 1, fontSize: 12, lineHeight: 16, fontWeight: '600', color: color.muted, fontVariant: ['tabular-nums'] },
  otherBudget: { fontSize: 16, lineHeight: 21, fontWeight: '700', color: color.text, fontVariant: ['tabular-nums'] },
  otherMeta: { fontSize: 12, fontWeight: '500', color: color.muted },
  archivedHint: { fontSize: 11.5, fontWeight: '600', color: color.muted, marginTop: 2 },
  useBtn: { backgroundColor: color.primary, borderRadius: radius.button, paddingVertical: 11, alignItems: 'center', marginTop: 4 },
  useBtnText: { fontSize: 14, fontWeight: '700', color: '#FFFFFF' },
  pressed: { opacity: 0.85 },
});
