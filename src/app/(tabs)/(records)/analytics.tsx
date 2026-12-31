import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import {
  AnalysisSummaryCard,
  CategorySpendCard,
  CurrencyFlagImage,
  OtherHomeTotals,
  SpendBarChart,
} from '@/components/domain';
import { RecordsHeader } from '@/components/domain/RecordsHeader';
import { aggregateByCategory } from '@/config/categories';
import { SHOW_PRO } from '@/config/feature-flags';
import { tripColorOf } from '@/config/trip-colors';
import type { CurrencyCode } from '@/constants/currencies';
import { useAllHistory } from '@/hooks/use-all-history';
import { useIsPro } from '@/hooks/use-purchases';
import { useAppLanguage, useT } from '@/i18n';
import { REGION_FORMAT } from '@/i18n/region-format';
import { WEEKDAY_SHORT_KEYS } from '@/i18n/weekday-keys';
import { useTripStore } from '@/stores/trip-store';
import { color, radius, shadow, tripPalette } from '@/theme/tokens';
import { categoryTotalsFromMinor, rowsInPeriod, summarizePeriodSpending, type SpendEntry } from '@/utils/analytics-core';
import { formatHomeAmount } from '@/utils/format';
import { formatClockTime } from '@/utils/locale-date-core';
import {
  dateKeyRangeForPeriod,
  deviceOffsetMinutesAt,
  matchesPeriod,
  recordClock,
  rowToDateKey,
  toDateKey as toDateKeyFromDate,
  type AnalyticsPeriod,
} from '@/utils/history-date-core';
import {
  crossTripHomeTotals,
  normalizeHomeCurrency,
  otherHomeHasPurchased,
  tripPurchasedSummary,
} from '@/utils/home-currency-core';
import { registerTabScrollReset } from '@/utils/tab-scroll-reset';

type Period = AnalyticsPeriod;

const PERIOD_OPTIONS = [
  { key: 'today', labelKey: 'date.today', a11yKey: 'analytics.tab.today.a11y' },
  { key: 'month', labelKey: 'analytics.tab.month', a11yKey: 'analytics.tab.month.a11y' },
  { key: 'year', labelKey: 'analytics.tab.year', a11yKey: 'analytics.tab.year.a11y' },
] as const;

/**
 * 記録の分析の面（2026-10-20再設計）。上から
 *   期間切替 → まとめ（黒ヒーロー：購入済み合計を最初に読ませる）→ 縦棒グラフ（今日表示は購入済み一覧）
 *   → Pro：カテゴリー別 → 旅行別／無料版：旅行別 → カテゴリー別のPro導線（最下部）
 * 期間切替をまとめより上に置くのは、まとめ・グラフ・カテゴリー別の全てがこの期間で決まるため。
 * 無料版でPro導線を最下部に置くのは、無料で使える旅行別をPro導線で押し下げないため
 * （`design/旅レートカメラ_実装引き継ぎ資料.md`の「分析内Pro導線は最下部・控えめ」とも一致）。
 *
 * 無料版とProの違いは**カテゴリー別の集計だけ**（`SHOW_PRO && isPro`）。縦棒グラフ・まとめ・旅行別は
 * 無料版・Proで同じ部品をそのまま使う（Pro用に別の見た目を作らない）。
 */
export default function AnalyticsScreen() {
  // 下タブ「記録」か区切りの「分析」を押した時だけ先頭へ戻す。
  // (tabs)/_layout.tsxのtabPressからtriggerTabScrollResetで呼ばれる。
  const scrollRef = useRef<ScrollView>(null);
  useEffect(() => {
    return registerTabScrollReset('analytics', () => {
      scrollRef.current?.scrollTo({ y: 0, animated: false });
    });
  }, []);

  const t = useT();
  const language = useAppLanguage();
  const isPro = useIsPro();
  const [period, setPeriod] = useState<Period>('year');
  const [anchorDate, setAnchorDate] = useState(() => new Date());
  const [todayDate, setTodayDate] = useState(() => new Date());
  const [selectedBarKey, setSelectedBarKey] = useState<string | null>(null);

  const anchorYear = anchorDate.getFullYear();
  const anchorMonth = anchorDate.getMonth() + 1;
  const todayKey = toDateKeyFromDate(todayDate);

  // 選択中の期間（今日／月／年）に入り得る履歴だけをDBから読む（件数上限なし）。
  // 以前は最新2000件の窓をJS側で集計しており、2001件目以降が合計・グラフから黙って落ちていた。
  // 集計は従来どおり`matchesPeriod(rowToDateKey(row), ...)`で厳密に絞る（SQL側は前後1日広め）。
  const dateRange = useMemo(
    () => dateKeyRangeForPeriod(period, anchorYear, anchorMonth, todayKey),
    [period, anchorYear, anchorMonth, todayKey],
  );
  const { history, tripMap, reload } = useAllHistory({ dateRange });
  // 主な基準通貨の決め方（S5）で、期間内に記録が無い時だけ使う使用中の旅行の基準通貨（旅行が無ければ undefined＝'JPY'）
  const activeTripHome = useTripStore((s) => s.activeTrip?.target_currency);

  useFocusEffect(
    useCallback(() => {
      // 画面に戻った時に「今日」を読み直す（開いたまま日付をまたいでも新しい日になる。GX-18 G4・N9）
      setTodayDate(new Date());
      reload();
    }, [reload]),
  );

  function changePeriod(next: Period) {
    setPeriod(next);
    setSelectedBarKey(null);
  }

  function goPrev() {
    setSelectedBarKey(null);
    if (period === 'year') setAnchorDate((d) => new Date(d.getFullYear() - 1, d.getMonth(), 1));
    else if (period === 'month') setAnchorDate((d) => new Date(d.getFullYear(), d.getMonth() - 1, 1));
  }

  function goNext() {
    setSelectedBarKey(null);
    if (period === 'year') setAnchorDate((d) => new Date(d.getFullYear() + 1, d.getMonth(), 1));
    else if (period === 'month') setAnchorDate((d) => new Date(d.getFullYear(), d.getMonth() + 1, 1));
  }

  // 日付キーは履歴を読み直した時だけ作る（期間を切り替えるたびに全件の日付を作り直さない）
  const entries = useMemo<SpendEntry[]>(
    () =>
      history.map((row) => ({
        dateKey: rowToDateKey(row),
        isPurchased: row.is_purchased === 1,
        jpyAmount: row.jpy_amount,
        category: row.category,
        homeCurrency: normalizeHomeCurrency(row.home_currency),
      })),
    [history],
  );

  // 期間内の記録（候補＋購入済み）。SQL側は前後1日広めに読むので、まとめと同じ`matchesPeriod`で厳密に絞る
  const inPeriodRows = useMemo(
    () => rowsInPeriod(history, entries, (key) => matchesPeriod(key, period, anchorYear, anchorMonth, todayKey)),
    [history, entries, period, anchorYear, anchorMonth, todayKey],
  );

  /**
   * 主な基準通貨（GX-06 S5）：期間内の記録の基準通貨（1種類ならそれ、複数なら件数が最多・同数なら最新の記録）。
   * 記録が無い時だけ使用中の旅行の基準通貨。まとめ・棒・カテゴリー別はこの通貨の記録だけで出す（違う通貨の額を足さない）。
   * 今の利用者の記録はすべて円なので 'JPY'（＝今の画面と同じ）
   */
  const homeTotals = useMemo(
    () => crossTripHomeTotals(inPeriodRows, activeTripHome),
    [inPeriodRows, activeTripHome],
  );
  const primaryHome = homeTotals.primary;
  // 小数の基準通貨だけ最小単位で足す。円（0桁）は undefined＝今の`toRecordJpy`の足し算
  const primaryUnits = homeTotals.units;
  // 主な基準通貨以外の記録の通貨ごとの合計（記録の基準通貨が1種類なら空＝何も出さない）
  const otherHomeTotals = homeTotals.others;

  /**
   * まとめ・縦棒グラフ・カテゴリー別の入力を1回の走査で作る（`utils/analytics-core.ts`）。
   * 意味は再設計前のuseMemo群と同じ（テストで旧実装と同値であることを固定）。
   * 購入済み合計＝棒の合計＝カテゴリー別の合計が常に成り立つ。
   */
  const summary = useMemo(
    () =>
      summarizePeriodSpending(
        entries,
        (key) => matchesPeriod(key, period, anchorYear, anchorMonth, todayKey),
        period === 'today' ? 'none' : period,
        anchorYear,
        anchorMonth,
        { homeCurrency: primaryHome, units: primaryUnits },
      ),
    [entries, period, anchorYear, anchorMonth, todayKey, primaryHome, primaryUnits],
  );

  /**
   * カテゴリー別集計（Pro）。集計そのものは`config/categories.ts`の`aggregateByCategory`。
   * 小数の基準通貨では入力が最小単位の整数なので、整数で集計してから各行の合計を額へ戻す（円は同じ配列のまま）
   */
  const categorySummary = useMemo(
    () => categoryTotalsFromMinor(aggregateByCategory(summary.categoryInputs), summary, primaryUnits),
    [summary, primaryUnits],
  );

  // 今日表示専用：購入済みを新しい順で一覧表示するためのデータ
  const todayPurchases = useMemo(() => {
    const rows = history
      .filter((row) => row.is_purchased === 1 && rowToDateKey(row) === todayKey)
      .slice()
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    return rows.map((row) => {
      const { hours, minutes } = recordClock(row, deviceOffsetMinutesAt);
      const tripName = row.trip_id !== null ? (tripMap.get(row.trip_id)?.name ?? null) : null;
      return { id: row.id, hours, minutes, amount: row.jpy_amount, home: row.home_currency, tripName };
    });
  }, [history, tripMap, todayKey]);

  // 旅行別の購入済み合計（`tripPurchasedSummary`）：旅行の基準通貨で合計し、主な基準通貨の旅行 → 他の通貨は通貨ごと
  // → 金額の多い順。全旅行が円なら今の「1件ずつ円へ丸めて足し、金額の多い順（安定）」と同じ値・並び（テストで固定）
  const tripSummary = useMemo(
    () => tripPurchasedSummary(inPeriodRows, tripMap, primaryHome),
    [inPeriodRows, tripMap, primaryHome],
  );

  const hasChartAmount = summary.buckets.some((b) => b.amount > 0);

  const periodNavLabel =
    period === 'year'
      ? t('date.year', { year: anchorYear })
      : period === 'month'
        ? t('date.yearMonth', { year: anchorYear, month: anchorMonth })
        : t('date.yearMonthDayWeekday', {
            year: todayDate.getFullYear(),
            month: todayDate.getMonth() + 1,
            day: todayDate.getDate(),
            weekday: t(WEEKDAY_SHORT_KEYS[todayDate.getDay()]),
          });

  // 見出しの期間。過去の月・年を表示している時に「今月」「今年」と書かない（期間ごとに文全体をキーにする）
  const categoryTitle =
    period === 'year'
      ? t('analytics.categoryTitle.year', { year: anchorYear })
      : period === 'month'
        ? t('analytics.categoryTitle.month', { month: anchorMonth })
        : t('analytics.categoryTitle.today');
  const tripSummaryTitle =
    period === 'year'
      ? t('analytics.tripTitle.year', { year: anchorYear })
      : period === 'month'
        ? t('analytics.tripTitle.month', { month: anchorMonth })
        : t('analytics.tripTitle.today');

  // グラフを使うのは年表示・月表示のみ（今日表示は購入済み一覧を別途表示する）
  const chartTitle = period === 'year' ? t('analytics.chartTitle.year') : t('analytics.chartTitle.month');

  // 主な基準通貨に購入済みが無く、別の通貨には購入済みがある時だけ「主な通貨には無い」と分かる文にする（記録がすべて円なら今の文字列）
  const otherPurchased = otherHomeHasPurchased(otherHomeTotals);
  const chartEmptyMessage = otherPurchased
    ? t('totals.noPurchasedInHome')
    : period === 'year'
      ? t('analytics.chartEmpty.year')
      : t('analytics.chartEmpty.month');

  // カテゴリー別（Pro機能）。カテゴリーの保存自体は無料版でもできるが、集計はPro。
  // 無料版でも存在は隠さず、何が得られるのかが分かる小さな導線だけを出す（実際の集計値は出さない）。
  const categoryCard = SHOW_PRO ? (
    <CategorySpendCard
      title={categoryTitle}
      rows={categorySummary}
      purchasedTotal={summary.purchasedTotal}
      isPro={isPro}
      onPressPro={() => router.push('/pro')}
      homeCurrency={primaryHome}
      otherHomeHasPurchased={otherPurchased}
    />
  ) : null;

  return (
    <View style={styles.screen}>
      <SafeAreaView style={styles.safe} edges={['top']}>
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={styles.scroll}
          showsVerticalScrollIndicator={false}>

          <RecordsHeader face="analytics" />

          {/* 期間切替（今日／月／年） */}
          <View style={styles.periodSwitch} accessibilityRole="tablist">
            {PERIOD_OPTIONS.map((opt) => {
              const active = period === opt.key;
              return (
                <Pressable
                  key={opt.key}
                  // 見た目の高さ38に、外枠のpadding(4)ぶんのタップ範囲を足して46にする
                  hitSlop={{ top: 4, bottom: 4 }}
                  style={({ pressed }) => [
                    styles.periodSwitchBtn,
                    active && styles.periodSwitchBtnActive,
                    pressed && !active && styles.periodSwitchBtnPressed,
                  ]}
                  onPress={() => changePeriod(opt.key)}
                  accessibilityRole="tab"
                  accessibilityLabel={t(opt.a11yKey)}
                  accessibilityState={{ selected: active }}>
                  <ThemedText style={[styles.periodSwitchText, active && styles.periodSwitchTextActive]}>
                    {t(opt.labelKey)}
                  </ThemedText>
                </Pressable>
              );
            })}
          </View>

          {/* まとめ（期間の移動もここ） */}
          <AnalysisSummaryCard
            periodLabel={periodNavLabel}
            canNavigate={period !== 'today'}
            prevLabel={period === 'year' ? t('analytics.prev.year') : t('analytics.prev.month')}
            nextLabel={period === 'year' ? t('analytics.next.year') : t('analytics.next.month')}
            onPrev={goPrev}
            onNext={goNext}
            purchasedTotal={summary.purchasedTotal}
            purchasedCount={summary.purchasedCount}
            candidateTotal={summary.candidateTotal}
            totalCount={summary.totalCount}
            homeCurrency={primaryHome}
          />

          {/* 主な基準通貨以外の記録（違う基準通貨の旅行がある時だけ。上の合計・グラフには含めない） */}
          {otherHomeTotals.length > 0 && <OtherHomeTotals items={otherHomeTotals} style={styles.otherHomeCard} />}

          {/* 今日表示：グラフの代わりに購入済み一覧 */}
          {period === 'today' && (
            <View style={styles.card}>
              <ThemedText style={styles.cardTitle}>{t('analytics.today.title')}</ThemedText>
              {todayPurchases.length === 0 ? (
                <ThemedText style={styles.emptyText}>{t('analytics.today.empty')}</ThemedText>
              ) : (
                <View style={styles.list}>
                  {todayPurchases.map((p, i) => (
                    <View key={p.id} style={[styles.listRow, i > 0 && styles.listRowBorder]}>
                      <View style={styles.todayRowLeft}>
                        <ThemedText style={styles.todayTime}>{formatClockTime(p.hours, p.minutes, REGION_FORMAT.clock, language, t)}</ThemedText>
                        {p.tripName && (
                          <ThemedText style={styles.todayTrip} numberOfLines={1}>{p.tripName}</ThemedText>
                        )}
                      </View>
                      <ThemedText style={styles.listAmount}>{formatHomeAmount(p.amount, p.home)}</ThemedText>
                    </View>
                  ))}
                </View>
              )}
            </View>
          )}

          {/* 月表示・年表示：縦棒グラフ（無料版・Pro共通） */}
          {period !== 'today' && (
            <View style={styles.card}>
              <ThemedText style={styles.cardTitle}>{chartTitle}</ThemedText>
              {!hasChartAmount ? (
                <View style={styles.chartEmpty}>
                  <ThemedText style={styles.chartEmptyTitle}>{chartEmptyMessage}</ThemedText>
                  <ThemedText style={styles.chartEmptyBody}>
                    {/* 混在時は「棒は主な通貨だけ」と分かる文（Fable 5.2 の監査 S1）。記録がすべて円なら今の文 */}
                    {otherPurchased
                      ? t('totals.chartPrimaryHomeOnly')
                      : period === 'year'
                        ? t('analytics.chartEmptyBody.year')
                        : t('analytics.chartEmptyBody.month')}
                  </ThemedText>
                </View>
              ) : (
                <View style={styles.chartBody}>
                  <SpendBarChart
                    kind={period}
                    buckets={summary.buckets}
                    year={anchorYear}
                    month={anchorMonth}
                    todayKey={todayKey}
                    selectedKey={selectedBarKey}
                    onSelect={setSelectedBarKey}
                    homeCurrency={primaryHome}
                  />
                </View>
              )}
            </View>
          )}

          {/* Pro：縦棒グラフのすぐ下にカテゴリー別 */}
          {isPro && categoryCard}

          {/* 旅行別購入済み合計（データあり時のみ表示） */}
          {tripSummary.length > 0 && (
            <View style={styles.card}>
              <ThemedText style={styles.cardTitle}>{tripSummaryTitle}</ThemedText>
              <View style={styles.list}>
                {tripSummary.map((trip, i) => {
                  const row = tripMap.get(trip.tripId);
                  const dotColor = row ? tripPalette[tripColorOf(row)].base : color.faint2;
                  return (
                    <View key={i} style={[styles.listRow, i > 0 && styles.listRowBorder]}>
                      {/* 色の印は飾り（旅行は名前で分かる） */}
                      <View
                        style={[styles.tripDot, { backgroundColor: dotColor }]}
                        accessibilityElementsHidden
                        importantForAccessibility="no-hide-descendants"
                      />
                      <CurrencyFlagImage currency={trip.currency as CurrencyCode} size={16} outlined />
                      <ThemedText style={styles.tripName} numberOfLines={1}>{trip.name}</ThemedText>
                      <View style={styles.tripRight}>
                        <ThemedText style={styles.listAmount}>{formatHomeAmount(trip.purchased, trip.home)}</ThemedText>
                        <ThemedText style={styles.tripCount}>{t('count.records', { count: trip.count })}</ThemedText>
                      </View>
                    </View>
                  );
                })}
              </View>
            </View>
          )}

          {/* 無料版：カテゴリー別のPro導線は最下部 */}
          {!isPro && categoryCard}
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bgScreen },
  safe: { flex: 1 },
  scroll: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 96,
    gap: 14,
  },

  // ── 期間切替 ──
  periodSwitch: {
    flexDirection: 'row',
    backgroundColor: color.card,
    borderRadius: radius.pill,
    padding: 4,
    gap: 4,
    borderWidth: 1,
    borderColor: color.line,
    ...shadow.card,
  },
  periodSwitchBtn: {
    flex: 1,
    minHeight: 38,
    paddingVertical: 8,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  periodSwitchBtnActive: {
    backgroundColor: color.primary,
  },
  periodSwitchBtnPressed: {
    backgroundColor: color.primarySoft,
  },
  periodSwitchText: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '600',
    color: color.body,
  },
  periodSwitchTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },

  // ── カード共通 ──
  card: {
    backgroundColor: color.card,
    borderRadius: radius.cardLg,
    borderWidth: 1,
    borderColor: color.line,
    padding: 16,
    gap: 12,
    ...shadow.card,
  },
  cardTitle: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '700',
    color: color.text,
  },
  emptyText: {
    fontSize: 12,
    lineHeight: 18,
    color: color.muted,
    textAlign: 'center',
    paddingVertical: 20,
  },

  // ── 他の基準通貨の合計（違う基準通貨の記録がある時だけ） ──
  otherHomeCard: {
    backgroundColor: color.card,
    borderRadius: radius.cardLg,
    borderWidth: 1,
    borderColor: color.line,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },

  // ── 縦棒グラフ ──
  chartBody: { marginTop: 2 },
  chartEmpty: {
    alignItems: 'center',
    gap: 4,
    paddingVertical: 22,
    paddingHorizontal: 8,
  },
  chartEmptyTitle: {
    fontSize: 13,
    lineHeight: 19,
    fontWeight: '700',
    color: color.body,
    textAlign: 'center',
  },
  chartEmptyBody: {
    fontSize: 12,
    lineHeight: 18,
    color: color.muted,
    textAlign: 'center',
  },

  // ── 一覧（今日の購入済み・旅行別） ──
  list: { gap: 0 },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    gap: 8,
  },
  listRowBorder: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: color.line2,
  },
  listAmount: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '700',
    color: color.text,
    letterSpacing: -0.3,
    fontVariant: ['tabular-nums'],
  },
  todayRowLeft: {
    flex: 1,
    gap: 1,
  },
  todayTime: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '700',
    color: color.text,
    letterSpacing: -0.2,
    fontVariant: ['tabular-nums'],
  },
  todayTrip: {
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '500',
    color: color.muted,
  },
  tripDot: { width: 9, height: 9, borderRadius: radius.pill },
  tripName: {
    flex: 1,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '600',
    color: color.text,
  },
  tripRight: {
    alignItems: 'flex-end',
    gap: 1,
  },
  tripCount: {
    fontSize: 11,
    lineHeight: 15,
    fontWeight: '500',
    color: color.muted,
  },
});
