import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { CurrencyFlagImage } from '@/components/domain';
import { TripLimitSheet } from '@/components/domain/TripLimitSheet';
import type { TripRow } from '@/db/queries/trips';
import { useAllHistory } from '@/hooks/use-all-history';
import { useTrips } from '@/hooks/use-trips';
import { color, radius, shadow } from '@/theme/tokens';
import { computeBudgetStatsFromTotals, EMPTY_BUDGET_TOTALS } from '@/utils/budget-core';
import { formatHomeAmount, formatShortRate } from '@/utils/format';
import { budgetUnitsForHome, isDomesticTrip, tripHomeCurrency } from '@/utils/home-currency-core';

function monthLabel(t: TripRow): string {
  const src = t.started_at ?? t.created_at;
  const m = src?.slice(5, 7);
  return m ? `${parseInt(m, 10)}月` : '';
}

export default function TripListScreen() {
  const { activeTrip, switchTrip, endCurrentAndSwitchTrip, isReadOnlyTrip } = useTrips();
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
        '旅行を切り替えできませんでした',
        'もう一度お試しください。',
        [{ text: 'OK' }],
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
      Alert.alert('旅行を切り替えできませんでした', 'もう一度お試しください。', [{ text: 'OK' }]);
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

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.topRow}>
          <ThemedText style={styles.title}>旅行</ThemedText>
          <Pressable
            onPress={() => router.push('/trip-create')}
            style={({ pressed }) => [styles.newBtn, pressed && styles.pressed]}>
            <ThemedText style={styles.newBtnText}>＋ 新規</ThemedText>
          </Pressable>
        </View>

        {/* アクティブ旅行（大カード） */}
        {active && (() => {
          const s = totalsByTrip.get(active.id) ?? EMPTY_BUDGET_TOTALS;
          const remaining = computeBudgetStatsFromTotals(s, active.budget_jpy, budgetUnitsForHome(active.target_currency)).remainingBudget;
          const cur = active.base_currency;
          return (
            <View style={styles.activeCard}>
              <View style={styles.activeTop}>
                <View style={styles.nameWrap}>
                  <ThemedText style={styles.activeName} numberOfLines={1}>{active.name}</ThemedText>
                  <View style={styles.usingBadge}><ThemedText style={styles.usingBadgeText}>使用中</ThemedText></View>
                </View>
                <View style={styles.rateFlagRow}>
                  <CurrencyFlagImage currency={cur} size={14} outlined />
                  <ThemedText style={styles.activeRate}>
                    {isDomesticTrip(active) ? '国内' : formatShortRate(active.manual_rate, active.base_currency, tripHomeCurrency(active))}
                  </ThemedText>
                </View>
              </View>
              <View style={styles.budgetRow}>
                <View>
                  <ThemedText style={styles.budgetLabel}>残り予算</ThemedText>
                  <ThemedText
                    style={styles.budgetValue}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.6}>
                    {active.budget_jpy > 0 ? formatHomeAmount(remaining, tripHomeCurrency(active)) : '予算未設定'}
                  </ThemedText>
                </View>
                <View style={styles.budgetMeta}>
                  <ThemedText style={styles.budgetMetaText}>
                    予算 {active.budget_jpy > 0 ? formatHomeAmount(active.budget_jpy, tripHomeCurrency(active)) : '—'}
                  </ThemedText>
                  {monthLabel(active) !== '' && <ThemedText style={styles.budgetMetaText}>{monthLabel(active)}</ThemedText>}
                </View>
              </View>
              <View style={styles.statBoxes}>
                <View style={[styles.statBox, styles.statBoxCandidate]}>
                  <ThemedText style={styles.statBoxLabel}>候補 {s.candidateCount}</ThemedText>
                  <ThemedText style={[styles.statBoxValue, { color: color.candidateText }]}>{formatHomeAmount(s.candidateTotalJpy, tripHomeCurrency(active))}</ThemedText>
                </View>
                <View style={[styles.statBox, styles.statBoxPurchased]}>
                  <ThemedText style={styles.statBoxLabel}>購入済み {s.purchasedCount}</ThemedText>
                  <ThemedText style={[styles.statBoxValue, { color: color.purchasedText }]}>{formatHomeAmount(s.purchasedTotalJpy, tripHomeCurrency(active))}</ThemedText>
                </View>
              </View>
              <View style={styles.activeActions}>
                <Pressable
                  onPress={() => router.push({ pathname: '/trip-edit', params: { id: String(active.id) } })}
                  style={({ pressed }) => [styles.actionBtn, pressed && styles.pressed]}>
                  <ThemedText style={styles.actionBtnText}>編集</ThemedText>
                </Pressable>
                <Pressable
                  onPress={() => { router.dismissAll(); router.navigate('/history'); }}
                  style={({ pressed }) => [styles.actionBtn, pressed && styles.pressed]}>
                  <ThemedText style={styles.actionBtnText}>履歴を見る</ThemedText>
                </Pressable>
              </View>
            </View>
          );
        })()}

        {/* ほかの旅行 */}
        {others.length > 0 && (
          <>
            <ThemedText style={styles.sectionLabel}>ほかの旅行</ThemedText>
            {others.map((t) => {
              const s = totalsByTrip.get(t.id) ?? EMPTY_BUDGET_TOTALS;
              const archived = t.archived_at != null;
              const remaining = computeBudgetStatsFromTotals(s, t.budget_jpy, budgetUnitsForHome(t.target_currency)).remainingBudget;
              const cur = t.base_currency;
              return (
                <Pressable
                  key={t.id}
                  onPress={() => openTrip(t)}
                  style={({ pressed }) => [styles.otherCard, archived && styles.otherCardArchived, pressed && styles.pressed]}>
                  <View style={styles.otherTop}>
                    <View style={styles.nameWrap}>
                      <ThemedText style={styles.otherName} numberOfLines={1}>{t.name}</ThemedText>
                      {archived && <View style={styles.endBadge}><ThemedText style={styles.endBadgeText}>終了</ThemedText></View>}
                    </View>
                    <View style={styles.rateFlagRow}>
                      <CurrencyFlagImage currency={cur} size={13} outlined />
                      {!isDomesticTrip(t) && (
                        <ThemedText style={styles.otherRate}>{formatShortRate(t.manual_rate, t.base_currency, tripHomeCurrency(t))}</ThemedText>
                      )}
                    </View>
                  </View>
                  {/* アーカイブ済みの「使用」は購入済み合計（候補は支出ではない） */}
                  <ThemedText style={styles.otherBudget}>
                    {archived ? `使用 ${formatHomeAmount(s.purchasedTotalJpy, tripHomeCurrency(t))}` : t.budget_jpy > 0 ? `残り ${formatHomeAmount(remaining, tripHomeCurrency(t))}` : '予算未設定'}
                  </ThemedText>
                  <ThemedText style={styles.otherMeta}>
                    候補{s.candidateCount}・購入{s.purchasedCount}{monthLabel(t) !== '' ? `・${monthLabel(t)}` : ''}
                  </ThemedText>
                  {archived ? (
                    <ThemedText style={styles.archivedHint}>タップして記録を見る</ThemedText>
                  ) : (
                    <Pressable
                      onPress={() => { void handleSwitchTrip(t.id); }}
                      style={({ pressed }) => [styles.useBtn, pressed && styles.pressed]}>
                      <ThemedText style={styles.useBtnText}>この旅行を使う</ThemedText>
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
        endCurrentLabel="今の旅行を終了して、この旅行に切り替える"
        confirmEndLabel="終了して切り替える"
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

  // 設定配下ページ（settings.tsxのhero等）と同じ黒ヒーローカード表現に統一。
  // 背景=color.dark、主要文字=白、補助文字/アクセント=color.primaryAccentに揃える。
  activeCard: {
    backgroundColor: color.dark,
    borderRadius: radius.cardLg,
    padding: 16,
    gap: 14,
    ...shadow.raised,
  },
  activeTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  rateFlagRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  nameWrap: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 },
  activeName: { fontSize: 18, fontWeight: '700', color: '#FFFFFF', flexShrink: 1 },
  usingBadge: { backgroundColor: color.primaryAccent, borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 2 },
  usingBadgeText: { fontSize: 11, fontWeight: '700', color: color.dark },
  activeRate: { fontSize: 12.5, lineHeight: 17, fontWeight: '700', color: color.primaryAccent, fontVariant: ['tabular-nums'] },
  budgetRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
  budgetLabel: { fontSize: 12, fontWeight: '700', color: color.primaryAccent, marginBottom: 2 },
  budgetValue: { fontSize: 30, lineHeight: 36, fontWeight: '700', color: '#FFFFFF', letterSpacing: -0.4, fontVariant: ['tabular-nums'] },
  budgetMeta: { alignItems: 'flex-end', gap: 2 },
  budgetMetaText: { fontSize: 12, fontWeight: '500', color: color.darkSub, fontVariant: ['tabular-nums'] },
  statBoxes: { flexDirection: 'row', gap: 10 },
  statBox: { flex: 1, borderRadius: radius.chip, paddingVertical: 10, paddingHorizontal: 12, gap: 2 },
  statBoxCandidate: { backgroundColor: color.candidateSoft },
  statBoxPurchased: { backgroundColor: color.primarySoft },
  statBoxLabel: { fontSize: 11.5, fontWeight: '700', color: color.body },
  statBoxValue: { fontSize: 15, lineHeight: 20, fontWeight: '700', fontVariant: ['tabular-nums'] },
  activeActions: { flexDirection: 'row', gap: 10 },
  actionBtn: { flex: 1, borderRadius: radius.button, borderWidth: 1.5, borderColor: color.primaryAccent, paddingVertical: 11, alignItems: 'center' },
  actionBtnText: { fontSize: 14, fontWeight: '700', color: color.primaryAccent },

  sectionLabel: { fontSize: 12, fontWeight: '700', color: color.muted, paddingHorizontal: 4, marginTop: 4 },
  otherCard: { backgroundColor: color.card, borderRadius: radius.card, borderWidth: 1, borderColor: color.line, padding: 14, gap: 6, ...shadow.card },
  otherCardArchived: { opacity: 0.6 },
  otherTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  otherName: { fontSize: 15, fontWeight: '700', color: color.text, flexShrink: 1 },
  endBadge: { backgroundColor: color.line2, borderRadius: radius.pill, paddingHorizontal: 7, paddingVertical: 1 },
  endBadgeText: { fontSize: 10.5, fontWeight: '700', color: color.muted },
  otherRate: { fontSize: 12, lineHeight: 16, fontWeight: '600', color: color.muted, fontVariant: ['tabular-nums'] },
  otherBudget: { fontSize: 16, lineHeight: 21, fontWeight: '700', color: color.text, fontVariant: ['tabular-nums'] },
  otherMeta: { fontSize: 12, fontWeight: '500', color: color.muted },
  archivedHint: { fontSize: 11.5, fontWeight: '600', color: color.muted, marginTop: 2 },
  useBtn: { backgroundColor: color.primary, borderRadius: radius.button, paddingVertical: 11, alignItems: 'center', marginTop: 4 },
  useBtnText: { fontSize: 14, fontWeight: '700', color: '#FFFFFF' },
  pressed: { opacity: 0.85 },
});
