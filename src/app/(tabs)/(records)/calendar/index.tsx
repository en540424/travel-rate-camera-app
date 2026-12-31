import { router, useFocusEffect } from 'expo-router';
import { Image } from 'expo-image';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, View, type ImageStyle, type StyleProp } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PhotoModal } from '@/components/photo-modal';
import { ResilientPhoto } from '@/components/resilient-photo';
import { ThemedText } from '@/components/themed-text';
import { CategoryBadge, CategoryTile, CurrencyFlagImage, OtherHomeTotals } from '@/components/domain';
import { RecordsHeader } from '@/components/domain/RecordsHeader';
import { tripColorOf } from '@/config/trip-colors';
import type { CurrencyCode } from '@/constants/currencies';
import { currencyOf } from '@/constants/currencies';
import { FLAG_IMAGES } from '@/constants/flags';
import type { HistoryRow } from '@/db/queries/history';
import { useAllHistory } from '@/hooks/use-all-history';
import { ProPlusShortcut } from '@/components/proplus/proplus-shortcut';
import { useDiscardUnsavedPhoto } from '@/hooks/use-discard-unsaved-photo';
import { useProPlusAccess, useProPlusDataOnFocus, useProPlusEntryVisible, useProPlusShortcutBodyKey } from '@/hooks/use-proplus';
import { useTrips } from '@/hooks/use-trips';
import { type TypedTranslator, useT } from '@/i18n';
import { REGION_FORMAT } from '@/i18n/region-format';
import { WEEKDAY_SHORT_KEYS } from '@/i18n/weekday-keys';
import { canViewProPlusData } from '@/lib/proplus/proplus-access-core';
import { color, featureColor, onTripBase, onTripSoft, radius, shadow, statusColor, tripPalette, typography } from '@/theme/tokens';
import { useRateLabels } from '@/hooks/use-rate-labels';
import { calendarBands, legendTrip, planDayRows, planTripIdsByDay } from '@/utils/calendar-marks-core';
import { formatHomeAmount, formatPlainAmount, formatTripRate } from '@/utils/format';
import { buildMonthGrid, type MonthCell, weekdayColumns } from '@/utils/locale-date-core';
import { joinSymbolAndAmount } from '@/utils/money-core';
import { monthDateKeyRange, rowToDateKey, toDateKey } from '@/utils/history-date-core';
import {
  crossTripHomeTotals,
  isDomesticRecord,
  tripGroupHomeTotals,
  tripHomeCurrency,
} from '@/utils/home-currency-core';
import { registerTabScrollReset } from '@/utils/tab-scroll-reset';

// ─── 日付ユーティリティ ──────────────────────────────────────────
// `toDateKey` / `rowToDateKey`は`utils/history-date-core.ts`（分析画面と共通・純粋関数）

// `t` は画面の useT() から渡す（history の formatCardDate と同じ形。言語の切替に追随させるため）
function formatDateLabel(dateKey: string, t: TypedTranslator): string {
  const [, m, d] = dateKey.split('-');
  return t('history.date.monthDay', { month: parseInt(m, 10), day: parseInt(d, 10) });
}

// ─── 国旗PNG ────────────────────────────────────────────────────
// 画像は `@/constants/flags` の `FLAG_IMAGES`（アプリ共通。ここに写しは持たない）。
// 画像の無い通貨は `CurrencyFlagImage` のコードの文字の札で出す（外枠と同じ 32×21。絵文字の旗は端末で揃わないので使わない）。

// 表示styleだけの微調整（PNGは一切編集しない）。
// 日本・韓国は標準サイズのまま一切触らない（白背景のため余白を作っても見た目上意味がない）。
// 外枠（flagWrapper）は全通貨で同じ固定サイズのまま変えない。
// 米/英/台/タイ/EURだけ、その同じ外枠の中で画像を少し小さくし、上下左右に余白ができるようにする。
const FLAG_IMAGE_COMPACT_CURRENCIES = new Set<CurrencyCode>(['USD', 'GBP', 'TWD', 'THB', 'EUR']);

function getFlagImageStyle(currency: CurrencyCode | null): StyleProp<ImageStyle> {
  if (currency != null && FLAG_IMAGE_COMPACT_CURRENCIES.has(currency)) {
    return styles.flagImageCompact;
  }
  return styles.flagImage;
}

function getDayCurrency(rows: HistoryRow[]): CurrencyCode | null {
  for (const r of rows) return r.currency as CurrencyCode;
  return null;
}

function getDayFlagCount(rows: HistoryRow[]): number {
  const seen = new Set<CurrencyCode>();
  for (const r of rows) seen.add(r.currency as CurrencyCode);
  return seen.size;
}

// ─── カレンダーグリッド ─────────────────────────────────────────
// 格子は `utils/locale-date-core.ts` の `buildMonthGrid`（週の始まりは `REGION_FORMAT.firstWeekday`。起動の時に決まる定数。フラグが偽の間は日曜始まり＝変更前の格子と同じ）

// ─── メイン画面 ─────────────────────────────────────────────────

export default function CalendarScreen() {
  const { fontScale } = useWindowDimensions();
  const t = useT();
  const proPlusEntryVisible = useProPlusEntryVisible();
  // 予定の追加のボタンは Pro+ の時だけ（Free・Pro は「予定を見る」から案内・以前のデータは閲覧のみ）
  const proPlusCanAdd = useProPlusAccess() === 'full';
  const proPlusBodyKey = useProPlusShortcutBodyKey('calendar.proPlus.body');
  const rateLabels = useRateLabels();
  const today = new Date();
  const todayKey = toDateKey(today);

  const [displayYear, setDisplayYear] = useState(today.getFullYear());
  const [displayMonth, setDisplayMonth] = useState(today.getMonth());
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  // 下タブ「記録」か区切りの「カレンダー」を押した時だけ先頭へ戻す。
  // (tabs)/_layout.tsxのtabPress（タブバー押下）からtriggerTabScrollResetで呼ばれる。
  // 記録の詳細・編集（このタブのStack）から戻る時はtabPressが発火しないので、表示月・選択日・
  // スクロール位置はそのまま残る（この画面はStackの下でマウントされたまま）。
  const scrollRef = useRef<ScrollView>(null);
  useEffect(() => {
    return registerTabScrollReset('calendar', () => {
      scrollRef.current?.scrollTo({ y: 0, animated: false });
    });
  }, []);

  // 表示月に入り得る履歴だけをDBから読む（件数上限なし）。
  // 以前は最新2000件の窓で、2001件目以降の古い月の記録がカレンダーに出なかった。
  // 下の`grouped`／`monthRows`は従来どおり`rowToDateKey`で厳密に日付へ割り当てる（SQL側は前後1日広め）。
  const dateRange = useMemo(
    () => monthDateKeyRange(displayYear, displayMonth + 1),
    [displayYear, displayMonth],
  );
  const { history, tripMap, togglePurchased, removeEntry, reload } = useAllHistory({ dateRange });
  const { activeTrip } = useTrips();
  const discardUnsavedPhoto = useDiscardUnsavedPhoto(); // 写真は、どの記録も使っていない時だけ消す（H-X69）
  const [photoModalUri, setPhotoModalUri] = useState<string | null>(null);

  // 予定の点・件数・凡例は、予定を見られる人（契約中と、切れた後の閲覧）で、読み込めた時だけ（読み込み前・失敗は 0 件と言わない）
  const proPlusAccess = useProPlusAccess();
  const { data: proPlusData, status: proPlusStatus, blockedReason } = useProPlusDataOnFocus();
  const showPlans = canViewProPlusData(proPlusAccess) && proPlusStatus === 'ready' && !blockedReason;

  useFocusEffect(
    useCallback(() => {
      reload();
    }, [reload]),
  );

  // 日付 → 履歴行 のマップ（全旅行・表示月分）。前後月のはみ出しセルは記録を表示しない（`hasEntries`）
  const grouped = useMemo(() => {
    const map = new Map<string, HistoryRow[]>();
    for (const row of history) {
      const key = rowToDateKey(row);
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(row);
    }
    return map;
  }, [history]);

  // 表示月の集計
  const monthRows = useMemo(() => {
    const prefix = `${displayYear}-${String(displayMonth + 1).padStart(2, '0')}`;
    return history.filter((r) => rowToDateKey(r).startsWith(prefix));
  }, [history, displayYear, displayMonth]);

  /**
   * 月合計の基準通貨（主な基準通貨・GX-06 S5）：表示月の記録の基準通貨（1種類ならそれ、複数なら件数が最多・同数なら最新の記録）。
   * 記録が無い時だけ使用中の旅行の基準通貨（旅行が無ければ 'JPY'）。今の利用者の記録はすべて円なので 'JPY'
   */
  const activeTripHome = activeTrip ? tripHomeCurrency(activeTrip) : undefined;
  // 合計は履歴・旅行管理・残り予算と同じ規則（`crossTripHomeTotals`→`budgetTotalsForHome`：円など0桁の基準通貨は
  // `sumBudgetTotals`＝1件ずつ円へ丸めてから足す、小数の基準通貨は最小単位）。主な基準通貨の記録だけを足す（違う基準通貨の額は
  // 足さない）。記録がすべて円なら今の`sumBudgetTotals(monthRows)`と同じ値（テストで固定）。
  // 生値を足してから丸めると、一覧の各記録の円額の合計と1円ずれることがあった（2026-10-25）
  const monthHomeTotals = useMemo(() => crossTripHomeTotals(monthRows, activeTripHome), [monthRows, activeTripHome]);
  const monthHome = monthHomeTotals.primary;
  const monthTotals = monthHomeTotals.totals;
  // 主な基準通貨以外の記録の通貨ごとの合計（記録の基準通貨が1種類なら空＝何も出さない）
  const monthOtherHomeTotals = monthHomeTotals.others;
  const monthPurchasedTotal = monthTotals.purchasedTotalJpy;
  const monthCandidateTotal = monthTotals.candidateTotalJpy;

  const cells = useMemo(
    () => buildMonthGrid(displayYear, displayMonth + 1, REGION_FORMAT.firstWeekday),
    [displayYear, displayMonth],
  );

  const activeTripId = activeTrip?.id ?? null;
  const bands = useMemo(() => calendarBands(cells, tripMap.values(), activeTripId), [cells, tripMap, activeTripId]);
  const plans = useMemo(
    () => (showPlans ? planTripIdsByDay(proPlusData.events, cells.filter((c) => c.inMonth).map((c) => c.dateKey)) : new Map<string, number[]>()),
    [showPlans, proPlusData, cells],
  );
  const periodLegend = legendTrip(bands, activeTripId);
  const selectedPlans = selectedDate ? planDayRows(selectedDate, plans.get(selectedDate) ?? [], tripMap.values(), activeTripId) : [];
  // 選んだ日の丸：期間の中ならその旅行の色・外なら使用中の旅行の色・旅行が無ければ濃い緑（白い数字が読める方）
  const selectedTrip = (selectedDate ? bands.get(selectedDate)?.trip : undefined)
    ?? (activeTrip ? (tripMap.get(activeTrip.id) ?? activeTrip) : null);
  const selectedColor = selectedTrip ? tripPalette[tripColorOf(selectedTrip)].base : color.primaryDark;

  function prevMonth() {
    if (displayMonth === 0) {
      setDisplayYear((y) => y - 1);
      setDisplayMonth(11);
    } else {
      setDisplayMonth((m) => m - 1);
    }
    setSelectedDate(null);
  }

  function nextMonth() {
    if (displayMonth === 11) {
      setDisplayYear((y) => y + 1);
      setDisplayMonth(0);
    } else {
      setDisplayMonth((m) => m + 1);
    }
    setSelectedDate(null);
  }

  function handleDayPress(cell: MonthCell) {
    if (!cell.inMonth) return;
    setSelectedDate(cell.dateKey);
  }

  const selectedRows = useMemo(
    () => (selectedDate ? (grouped.get(selectedDate) ?? []) : []),
    [selectedDate, grouped],
  );

  const tripGroups = useMemo(() => {
    const groups = new Map<number | null, HistoryRow[]>();
    for (const r of selectedRows) {
      const key = r.trip_id ?? null;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(r);
    }
    return groups;
  }, [selectedRows]);

  function handleDeleteItem(item: HistoryRow) {
    Alert.alert(
      t('calendar.alert.delete.title'),
      t('calendar.alert.delete.body'),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('common.delete'),
          style: 'destructive',
          onPress: async () => {
            // DB削除が成功してから写真fileを消す（逆順だとDB削除失敗時に記録だけ残り写真が消える）
            try {
              await removeEntry(item.id);
            } catch (err) {
              console.warn('[calendar delete error]', err);
              Alert.alert(t('itemDetail.alert.deleteFailed.title'), t('itemDetail.alert.deleteFailed.body'), [{ text: t('common.ok') }]);
              return;
            }
            if (item.image_uri && Platform.OS !== 'web') {
              try { await discardUnsavedPhoto(item.image_uri); } catch {}
            }
          },
        },
      ],
    );
  }

  return (
    <View style={styles.screen}>
      <SafeAreaView style={styles.safe} edges={['top']}>
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={styles.scroll}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled">

          <RecordsHeader face="calendar" />

          {/* ── ヘッダー ── */}
          <View style={styles.header}>
            {activeTrip && <CurrencyFlagImage currency={activeTrip.base_currency} size={16} outlined />}
            <ThemedText style={styles.screenTitle}>{t('calendar.title')}</ThemedText>
          </View>

          {/* Pro+ の旅行の予定への入口（このカレンダー＝買い物の記録とは別の画面・別のデータ）。Pro+ の入口が有効な Build だけ（本番は出ない）。
              2026-12-02 DEV旅レートの実機：小さな文字のリンクでは見つけにくく、記録のカレンダーとの違いも分からなかったので、
              説明と「予定を見る」「予定を追加」（日付を選んでいればその日）のカードにした */}
          {proPlusEntryVisible && (
            <ProPlusShortcut
              title={t('proplus.feature.schedule.title')}
              body={t(proPlusBodyKey)}
              actions={[
                { label: t('calendar.proPlus.view'), onPress: () => router.push('/proplus/schedule') },
                ...(proPlusCanAdd
                  ? [{
                      label: t('calendar.proPlus.add'),
                      primary: true,
                      onPress: () => router.push({ pathname: '/proplus/event-edit', params: selectedDate ? { date: selectedDate } : {} }),
                    }]
                  : []),
              ]}
            />
          )}

          {/* ── カレンダーカード ── */}
          <View style={styles.calCard}>

            {/* 月ナビ */}
            <View style={styles.monthNav}>
              <Pressable
                onPress={prevMonth}
                accessibilityRole="button"
                accessibilityLabel={t('analytics.prev.month')}
                hitSlop={12}
                style={({ pressed }) => pressed && styles.pressed}>
                <ThemedText style={styles.navArrow}>‹</ThemedText>
              </Pressable>
              <ThemedText style={styles.monthLabel}>
                {t('date.yearMonth', { year: displayYear, month: displayMonth + 1 })}
              </ThemedText>
              <Pressable
                onPress={nextMonth}
                accessibilityRole="button"
                accessibilityLabel={t('analytics.next.month')}
                hitSlop={12}
                style={({ pressed }) => pressed && styles.pressed}>
                <ThemedText style={styles.navArrow}>›</ThemedText>
              </Pressable>
            </View>

            {/* 曜日ヘッダー */}
            <View style={styles.weekRow}>
              {weekdayColumns(REGION_FORMAT.firstWeekday).map((weekday) => (
                <ThemedText
                  key={weekday}
                  style={[
                    styles.weekLabel,
                    weekday === 0 && styles.sunday,
                    weekday === 6 && styles.saturday,
                  ]}>
                  {t(WEEKDAY_SHORT_KEYS[weekday])}
                </ThemedText>
              ))}
            </View>

            {/* 日付グリッド（必要週数 × 7列） */}
            <View style={styles.calGrid}>
            {Array.from({ length: cells.length / 7 }, (_, rowIdx) => (
              <View key={rowIdx} style={styles.weekRow}>
                {cells.slice(rowIdx * 7, rowIdx * 7 + 7).map((cell) => {
                  const rows = grouped.get(cell.dateKey) ?? [];
                  const hasEntries = rows.length > 0 && cell.inMonth;
                  const isToday = cell.dateKey === todayKey;
                  const isSelected = cell.dateKey === selectedDate;
                  const flagCurrency = hasEntries ? getDayCurrency(rows) : null;
                  const flagCount = hasEntries ? getDayFlagCount(rows) : 0;
                  const flagImage = flagCurrency != null ? FLAG_IMAGES[flagCurrency] : undefined;
                  const hasPurchased = hasEntries && rows.some((r) => r.is_purchased === 1);
                  const hasCandidate = hasEntries && rows.some((r) => r.is_purchased === 0);
                  const band = bands.get(cell.dateKey);
                  const planCount = plans.get(cell.dateKey)?.length ?? 0;
                  const dayNumber = (
                    <ThemedText
                      style={[
                        styles.dayNum,
                        !cell.inMonth && styles.dayNumOther,
                        !isSelected && cell.inMonth && cell.weekday === 0 && styles.sunday,
                        !isSelected && cell.inMonth && cell.weekday === 6 && styles.saturday,
                        // 旅行の色の薄い版の上は、白い地の赤と青では薄い
                        band && { color: cell.weekday === 0 ? onTripSoft.sunday : cell.weekday === 6 ? onTripSoft.saturday : color.text },
                        isSelected && styles.dayNumSelected,
                      ]}>
                      {cell.day}
                    </ThemedText>
                  );
                  const selectedCircle = <View style={[styles.selectedCircle, isToday && styles.selectedCircleToday, { backgroundColor: selectedColor }]}>{dayNumber}</View>;

                  return (
                    <Pressable
                      key={cell.dateKey}
                      style={({ pressed }) => [
                        styles.dayCell,
                        cell.inMonth ? styles.dayCellNormal : styles.dayCellOther,
                        band && styles.dayCellPainted,
                        pressed && cell.inMonth && !isSelected && (band ? styles.pressed : styles.dayCellPressed),
                      ]}
                      onPress={() => handleDayPress(cell)}
                      accessibilityRole="button"
                      disabled={!cell.inMonth}
                      // 日付・今日・件数・候補／購入済み・旅行の期間・予定・買い物。中の文（日の数字と +N）の代わりに読む
                      accessibilityLabel={[
                        formatDateLabel(cell.dateKey, t),
                        isToday ? t('date.today') : null,
                        hasEntries ? t('count.records', { count: rows.length }) : null,
                        hasCandidate ? t('converter.status.candidate') : null,
                        hasPurchased ? t('converter.status.purchased') : null,
                        band ? `${t('calendar.legend.trip')} ${band.trip.name}` : null,
                        planCount > 0 ? t('calendar.dayPlans', { count: planCount }) : null,
                        hasEntries ? t('calendar.legend.purchase') : null,
                      ].filter(Boolean).join(', ')}
                      accessibilityState={{ selected: isSelected }}>
                      {band && (
                        <View
                          pointerEvents="none"
                          style={[
                            styles.band,
                            { backgroundColor: tripPalette[tripColorOf(band.trip)].soft },
                            band.roundStart && styles.bandStart,
                            band.roundEnd && styles.bandEnd,
                            band.bridgeRight && styles.bandBridge,
                          ]}
                        />
                      )}
                      {/* 上部：日付（選んだ日は旅行の色の丸・今日は黒い丸）と、その下に予定・買い物の点 */}
                      <View style={styles.dayCellTop}>
                        {/* 高さを決めた枠に入れる（選んでも週の行の高さが変わらない） */}
                        <View style={styles.dayNumSlot}>
                          {isSelected ? (
                            isToday ? <View style={styles.todayRing}>{selectedCircle}</View> : selectedCircle
                          ) : isToday ? (
                            <View style={styles.todayBubble}>
                              <ThemedText style={[styles.dayNum, styles.dayNumToday]}>
                                {cell.day}
                              </ThemedText>
                            </View>
                          ) : (
                            dayNumber
                          )}
                        </View>
                        {(planCount > 0 || hasEntries) && (
                          <View style={styles.dotsRow}>
                            {planCount > 0 && <View style={[styles.markDot, styles.markPlan]} />}
                            {hasEntries && <View style={[styles.markDot, styles.markPurchase]} />}
                          </View>
                        )}
                      </View>
                      {/* 中央〜下部：国旗PNG */}
                      {flagCurrency != null ? (
                        <View style={styles.dayCellFlagArea}>
                          {flagImage != null ? (
                            <View style={styles.flagWrapper}>
                              <Image
                                source={flagImage}
                                style={getFlagImageStyle(flagCurrency)}
                                contentFit="cover"
                              />
                            </View>
                          ) : (
                            <CurrencyFlagImage currency={flagCurrency} size={21} outlined />
                          )}
                          {flagCount > 1 && (
                            <ThemedText style={[styles.flagExtra, band && { color: color.text }]}>+{flagCount - 1}</ThemedText>
                          )}
                        </View>
                      ) : null}
                    </Pressable>
                  );
                })}
              </View>
            ))}
            </View>

            {/* 凡例 */}
            <View style={styles.legend}>
              <View style={styles.legendItem}>
                <View style={styles.legendTodayBox} />
                <ThemedText style={styles.legendText}>{t('date.today')}</ThemedText>
              </View>
              {periodLegend && (
                <View style={styles.legendItem}>
                  <View style={[styles.legendBand, { backgroundColor: tripPalette[tripColorOf(periodLegend)].soft }]} />
                  <ThemedText style={styles.legendText}>{t('calendar.legend.trip')}</ThemedText>
                </View>
              )}
              {showPlans && (
                <View style={styles.legendItem}>
                  <View style={[styles.legendDot, styles.markPlan]} />
                  <ThemedText style={styles.legendText}>{t('calendar.legend.plan')}</ThemedText>
                </View>
              )}
              <View style={styles.legendItem}>
                <View style={[styles.legendDot, styles.markPurchase]} />
                <ThemedText style={styles.legendText}>{t('calendar.legend.purchase')}</ThemedText>
              </View>
            </View>
          </View>

          {/* ── 月集計カード ── */}
          <View style={styles.summaryCard}>
            <ThemedText style={styles.summaryCardTitle}>{t('calendar.monthTotal.title')}</ThemedText>
            <View style={styles.summaryTwoCol}>
              <View style={[styles.summaryStatItem, styles.summaryStatPurchased]}>
                <View style={styles.summaryStatHeader}>
                  <View style={[styles.dot, styles.dotPurchased]} />
                  <ThemedText style={styles.summaryStatLabel}>{t('converter.status.purchased')}</ThemedText>
                </View>
                <ThemedText style={[styles.summaryStatValue, styles.purchasedValue]} numberOfLines={1}>
                  {formatHomeAmount(monthPurchasedTotal, monthHome)}
                </ThemedText>
              </View>
              <View style={[styles.summaryStatItem, styles.summaryStatCandidate]}>
                <View style={styles.summaryStatHeader}>
                  <View style={[styles.dot, styles.dotCandidate]} />
                  <ThemedText style={styles.summaryStatLabel}>{t('converter.status.candidate')}</ThemedText>
                </View>
                <ThemedText style={[styles.summaryStatValue, styles.candidateValue]} numberOfLines={1}>
                  {formatHomeAmount(monthCandidateTotal, monthHome)}
                </ThemedText>
              </View>
            </View>
            {/* 主な基準通貨以外の記録（違う基準通貨の旅行がある時だけ。上の合計には含めない） */}
            <OtherHomeTotals items={monthOtherHomeTotals} style={styles.summaryOtherHome} />
          </View>

          {/* ── 当日詳細パネル（日付選択後のみ表示） ── */}
          {selectedDate !== null && (
          <View style={styles.detailCard}>
            {(
              <>
                <ThemedText style={styles.detailTitle}>
                  {t('calendar.selectedDay', { date: formatDateLabel(selectedDate, t) })}
                </ThemedText>

                {selectedPlans.map((plan) => {
                  const label = t('calendar.dayPlans', { count: plan.count });
                  // 2 つ以上の旅行に予定が在る日だけ、どの旅行の予定かを添える
                  const planTrip = selectedPlans.length > 1 ? plan.trip?.name : undefined;
                  return (
                  <Pressable
                    key={plan.tripId}
                    onPress={() => router.push({ pathname: '/proplus/schedule', params: plan.params })}
                    accessibilityRole="button"
                    accessibilityLabel={planTrip === undefined ? label : `${label} ${planTrip}`}
                    style={({ pressed }) => [styles.planRow, pressed && styles.pressed]}>
                    <SymbolView name={{ ios: 'calendar', android: 'calendar_month', web: 'calendar_month' }} tintColor={featureColor.schedule.onSoft} size={18} />
                    <View style={styles.planRowLabel}>
                      <ThemedText style={styles.planRowText}>{label}</ThemedText>
                      {planTrip !== undefined && <ThemedText style={styles.planRowTrip}>{planTrip}</ThemedText>}
                    </View>
                    <ThemedText style={styles.planRowText}>›</ThemedText>
                  </Pressable>
                  );
                })}

                {selectedRows.length === 0 ? (
                  <View style={styles.emptyRow}>
                    <ThemedText style={styles.detailEmpty}>
                      {t('calendar.dayEmpty.title')}
                    </ThemedText>
                    <ThemedText style={styles.detailEmptyHint}>
                      {t('calendar.dayEmpty.hint')}
                    </ThemedText>
                  </View>
                ) : (
                  Array.from(tripGroups.entries()).map(([tripId, rows], groupIndex) => {
                    const trip = tripId !== null ? tripMap.get(tripId) : undefined;
                    const tripName = trip?.name ?? (tripId !== null ? t('calendar.tripFallback', { id: tripId }) : t('calendar.noTrip'));

                    // 旅行ごとの組なので基準通貨は1つ（旅行が無い・見つからない記録は 'JPY'）。月の合計と同じ規則で、
                    // その基準通貨の桁で足す（円は今と同じ`sumBudgetTotals`＝1件ずつ円へ丸めてから足す）
                    const {
                      home: groupHome,
                      totals: { purchasedTotalJpy: purchasedTotal, candidateTotalJpy: candidateTotal },
                    } = tripGroupHomeTotals(rows);

                    return (
                      <View
                        key={String(tripId)}
                        style={[styles.tripGroup, groupIndex > 0 && styles.tripGroupBorder]}>

                        {/* 旅行ヘッダー */}
                        <View style={styles.tripGroupHeader}>
                          {trip && (
                            <CurrencyFlagImage currency={trip.base_currency} size={16} outlined />
                          )}
                          <ThemedText style={styles.tripGroupName}>{tripName}</ThemedText>
                        </View>

                        {/* 選択日の合計 */}
                        <ThemedText style={styles.sectionLabel}>{t('calendar.daySummary.title')}</ThemedText>
                        <View style={styles.daySummaryRow}>
                          <View style={[styles.daySummaryItem, styles.daySummaryItemPurchased]}>
                            <View style={styles.daySummaryItemHeader}>
                              <View style={[styles.dot, styles.dotPurchased]} />
                              <ThemedText style={styles.daySummaryLabel}>{t('calendar.daySummary.purchasedTotal')}</ThemedText>
                            </View>
                            <ThemedText style={[styles.daySummaryValue, styles.purchasedValue]}>
                              {formatHomeAmount(purchasedTotal, groupHome)}
                            </ThemedText>
                          </View>
                          <View style={[styles.daySummaryItem, styles.daySummaryItemCandidate]}>
                            <View style={styles.daySummaryItemHeader}>
                              <View style={[styles.dot, styles.dotCandidate]} />
                              <ThemedText style={styles.daySummaryLabel}>{t('home.web.summary.candidateTotal')}</ThemedText>
                            </View>
                            <ThemedText style={[styles.daySummaryValue, styles.candidateValue]}>
                              {formatHomeAmount(candidateTotal, groupHome)}
                            </ThemedText>
                          </View>
                        </View>

                        {/* 選択日の記録 */}
                        <ThemedText style={[styles.sectionLabel, styles.sectionLabelRecords]}>{t('calendar.dayRecords.title')}</ThemedText>
                        <View style={styles.cardList}>
                          {rows.map((item) => {
                            const isPurchased = item.is_purchased === 1;
                            const c = currencyOf(item.currency);
                            return (
                              <Pressable
                                key={item.id}
                                onPress={() =>
                                  // カレンダーの面のStackへ積む（`calendar/_layout.tsx`）。`/history/item-detail`へ
                                  // pushすると履歴の面へ切り替わり、戻ると履歴一覧へ着いてしまう
                                  router.push({
                                    pathname: '/calendar/item-detail',
                                    params: { id: String(item.id) },
                                  })
                                }
                                accessibilityRole="button"
                                style={({ pressed }) => [
                                  styles.historyCard,
                                  isPurchased ? styles.historyCardPurchased : styles.historyCardCandidate,
                                  pressed && styles.pressed,
                                ]}
                                // 読み上げではカードが 1 つの要素になるので、中のボタン（写真・切り替え・削除）は操作として出す
                                accessibilityActions={[
                                  ...(item.image_uri ? [{ name: 'photo', label: t('photoTranslation.zoom.a11y') }] : []),
                                  { name: 'status', label: isPurchased ? t('home.saveTarget.candidate') : t('home.saveTarget.purchased') },
                                  { name: 'delete', label: t('common.delete') },
                                ]}
                                onAccessibilityAction={({ nativeEvent: { actionName } }) => {
                                  if (actionName === 'photo') setPhotoModalUri(item.image_uri!);
                                  else if (actionName === 'status') togglePurchased(item.id, item.is_purchased ?? 0);
                                  else if (actionName === 'delete') handleDeleteItem(item);
                                }}>
                                <View style={styles.calCardRow}>
                                  {!item.image_uri && <CategoryTile category={item.category} />}
                                  {item.image_uri && (
                                    <Pressable
                                      onPress={() => setPhotoModalUri(item.image_uri!)}
                                      accessibilityRole="button"
                                      style={styles.calThumbCol}
                                      accessibilityLabel={t('photoTranslation.zoom.a11y')}
                                      accessibilityElementsHidden>
                                      <ResilientPhoto
                                        uri={item.image_uri}
                                        style={styles.calThumb}
                                        contentFit="cover"
                                      />
                                    </Pressable>
                                  )}
                                  <View style={styles.calCardRight}>
                                    <View style={styles.cardTop}>
                                      <View style={[styles.cardFlagCol, { height: (isDomesticRecord(item) ? 24 : 49) * fontScale }]}>
                                        <View style={styles.cardFlagBadge}>
                                          <CurrencyFlagImage
                                            currency={item.currency as CurrencyCode}
                                            size={14}
                                            outlined
                                          />
                                        </View>
                                      </View>
                                      {/* 「外貨＋レート」と「金額＋バッジ」の 2 行。行ごとに、入らない時だけ右が下へ回る。
                                          削除ボタンはここには置かず、下のメモ行の右端に配置する。 */}
                                      <View style={styles.cardLines}>
                                        <View style={styles.cardLine}>
                                          {isDomesticRecord(item) ? (
                                            <ThemedText
                                              style={[
                                                styles.cardJpy,
                                                isPurchased && styles.cardJpyPurchased,
                                              ]}>
                                              {formatHomeAmount(item.jpy_amount, item.home_currency)}
                                            </ThemedText>
                                          ) : (
                                            <ThemedText style={styles.cardForeign}>
                                              {joinSymbolAndAmount(c, formatPlainAmount(item.foreign_amount))}
                                            </ThemedText>
                                          )}
                                          <ThemedText style={[styles.cardRate, styles.cardLineEnd]} numberOfLines={1}>
                                            {formatTripRate(item.rate_used, item.currency, item.home_currency, rateLabels)}
                                          </ThemedText>
                                        </View>
                                        <View style={styles.cardLine}>
                                          {!isDomesticRecord(item) && (
                                            <ThemedText
                                              style={[
                                                styles.cardJpy,
                                                isPurchased && styles.cardJpyPurchased,
                                              ]}>
                                              {t('calendar.amountApprox', { amount: formatHomeAmount(item.jpy_amount, item.home_currency) })}
                                            </ThemedText>
                                          )}
                                          <Pressable
                                            style={[
                                              styles.badge,
                                              isPurchased && styles.badgePurchased,
                                              styles.cardBadgeEnd,
                                            ]}
                                            onPress={() =>
                                              togglePurchased(item.id, item.is_purchased ?? 0)
                                            }
                                            accessibilityRole="button"
                                            hitSlop={8}>
                                            <ThemedText
                                              style={[
                                                styles.badgeText,
                                                isPurchased && styles.badgeTextPurchased,
                                              ]}>
                                              {isPurchased ? t('calendar.badge.purchased') : t('converter.status.candidate')}
                                            </ThemedText>
                                          </Pressable>
                                        </View>
                                      </View>
                                    </View>

                                    <CategoryBadge category={item.category} withIcon={!!item.image_uri} />

                                    {/* 下段：メモ（あれば左〜中央）＋削除（常に右端）を同じ行に置く。
                                        メモが無くても削除だけのための余白を作らないよう、この行自体は
                                        常にコンパクトな1行として存在させる。 */}
                                    <View style={styles.cardMemoRow}>
                                      {item.memo ? (
                                        <View style={[styles.memoChip, styles.memoChipInRow]}>
                                          <ThemedText style={styles.memoChipText} numberOfLines={3}>
                                            {item.memo}
                                          </ThemedText>
                                        </View>
                                      ) : (
                                        <View style={styles.memoRowSpacer} />
                                      )}
                                      <Pressable onPress={() => handleDeleteItem(item)} accessibilityRole="button" hitSlop={8} accessibilityElementsHidden>
                                        <ThemedText style={styles.deleteLink}>{t('common.delete')}</ThemedText>
                                      </Pressable>
                                    </View>
                                  </View>
                                </View>
                              </Pressable>
                            );
                          })}
                        </View>
                      </View>
                    );
                  })
                )}
              </>
            )}
          </View>
          )}

        </ScrollView>
      </SafeAreaView>

      <PhotoModal uri={photoModalUri} onClose={() => setPhotoModalUri(null)} />
    </View>
  );
}

// ─── カレンダー専用カラーセット ──────────────────────────────────────

const CALENDAR_REFINED = {
  // 他タブ（index/converter/settings/history）と同じ画面背景（color.bgScreen）に合わせる。
  // 以前の値（#FCFFFE）は他タブより緑/青がかって見えていた。
  screenBg: color.bgScreen,
  cardBg: '#FFFFFF',
  calendarCardBg: '#FFFFFF',
  // 他ページ（history/analytics等）のカードと同じ、ほぼ見えない薄さの枠線に揃える。
  // 以前の値（#BFCDC9）は他ページより濃く、黒っぽい枠線に見えていた。
  calendarCardBorder: color.line,
  calendarGridBase: '#FFFFFF',
  dayCellBg: '#FFFFFF',
  otherMonthCellBg: '#F3F6F5',
  textMain: '#0E2421',
  textSub: '#516461',
  textMuted: '#6D7E7A',
  textFaint: '#9DA8A5',
  primary: color.primary,
  primaryStrong: color.primaryDark,
  // 今日の強調は、購入済みドット/選択日枠と同じティール系だと意味が被るため、
  // チャコール塗りつぶし＋白文字（B案）にする。
  todayBg: '#1F2933',
  todayText: '#FFFFFF',
  // 候補・購入済みはほかの画面と同じ色（H-X98）
  purchased: color.purchased,
  purchasedText: color.purchasedText,
  purchasedSoft: color.primarySoft,
  candidate: color.candidate,
  candidateText: color.candidateTextOnSoft,
  candidateSoft: color.candidateSoft,
  sunday: '#E24D4A',
  saturday: '#3F7EEB',
  flagBorder: '#C3D2CE',
  line: '#C7D4D0',
  // 月合計/選択日カード・記録カードの枠線。他ページと同じ薄さ（color.line）に揃える。
  lineStrong: color.line,
  lineSoft: '#DCE5E2',
  detailInnerBg: '#F5F7F6',
  chipBg: '#E9EDEC',
  danger: '#D84A4A',
} as const;

// 選択日の親カード（detailCard）の中にある子カード（購入済み/候補・記録カード）用の影。
// shadow.card（親カードにも使用）のままだと、親子で濃さが同じで同化して見えるため、
// 子カード側だけ少し強めにして「カードの中にカードがある」浮き出し感を出す。
const NESTED_CARD_SHADOW = {
  shadowColor: '#10211F',
  shadowOpacity: 0.1,
  shadowRadius: 5,
  shadowOffset: { width: 0, height: 2 },
  elevation: 3,
} as const;

// ─── スタイル ────────────────────────────────────────────────────

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: CALENDAR_REFINED.screenBg },
  safe: { flex: 1 },
  scroll: {
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 24,
    gap: 12,
  },

  // ── ヘッダー ──
  header: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  // 画面の題は上の `RecordsHeader`。この行は小見出し
  screenTitle: {
    fontSize: typography.title.fontSize,
    fontWeight: typography.title.fontWeight,
    color: CALENDAR_REFINED.textMain,
    letterSpacing: -0.3,
    flexShrink: 1,
  },
  // ── 月集計カード ──
  summaryCard: {
    backgroundColor: CALENDAR_REFINED.cardBg,
    borderRadius: radius.card,
    padding: 10,
    borderWidth: 1,
    borderColor: CALENDAR_REFINED.lineStrong,
    ...shadow.card,
  },
  summaryCardTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: CALENDAR_REFINED.primaryStrong,
    marginBottom: 8,
    letterSpacing: 0.2,
  },
  summaryTwoCol: { flexDirection: 'row', gap: 6 },
  summaryOtherHome: { marginTop: 8 },
  summaryStatItem: { flex: 1, borderRadius: radius.chip, padding: 8, gap: 3 },
  summaryStatPurchased: { backgroundColor: CALENDAR_REFINED.purchasedSoft },
  summaryStatCandidate: { backgroundColor: CALENDAR_REFINED.candidateSoft },
  summaryStatHeader: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  summaryStatLabel: { fontSize: 10, fontWeight: '600' as const, color: CALENDAR_REFINED.textSub },
  summaryStatValue: {
    fontSize: 15,
    fontWeight: '700' as const,
    fontVariant: ['tabular-nums'],
  },
  purchasedValue: { color: CALENDAR_REFINED.purchasedText },
  candidateValue: { color: CALENDAR_REFINED.candidateText },

  // ── カレンダーカード ──
  calCard: {
    backgroundColor: CALENDAR_REFINED.calendarCardBg,
    borderRadius: radius.card,
    padding: 12,
    borderWidth: 1,
    borderColor: CALENDAR_REFINED.calendarCardBorder,
    ...shadow.card,
  },

  monthNav: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
    marginBottom: 6,
  },
  navArrow: {
    fontSize: 26,
    fontWeight: '300',
    color: CALENDAR_REFINED.primary,
    lineHeight: 32,
  },
  monthLabel: {
    fontSize: 16,
    fontWeight: '700',
    color: CALENDAR_REFINED.textMain,
    letterSpacing: -0.2,
  },

  calGrid: {
    backgroundColor: CALENDAR_REFINED.calendarGridBase,
    borderRadius: 6,
    padding: 3,
    gap: 3,
  },
  weekRow: { flexDirection: 'row', gap: 3 },
  weekLabel: {
    flex: 1,
    textAlign: 'center',
    fontSize: 11,
    fontWeight: '600',
    color: CALENDAR_REFINED.textMuted,
    paddingVertical: 4,
  },
  sunday:   { color: CALENDAR_REFINED.sunday },
  saturday: { color: CALENDAR_REFINED.saturday },

  dayCell: {
    flex: 1,
    paddingHorizontal: 3,
    paddingTop: 3,
    paddingBottom: 3,
    borderRadius: 8,
    minHeight: 62,
  },
  dayCellTop: { alignItems: 'center', gap: 1 },
  dayNumSlot: { minHeight: 26, alignItems: 'center', justifyContent: 'center' },
  dayCellFlagArea: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingBottom: 2,
    gap: 2,
  },
  dayCellNormal:   { backgroundColor: CALENDAR_REFINED.dayCellBg, borderWidth: 1, borderColor: CALENDAR_REFINED.lineSoft },
  dayCellOther:    { backgroundColor: CALENDAR_REFINED.otherMonthCellBg },
  dayCellPressed:  { backgroundColor: color.line2 },
  dayCellPainted:  { borderColor: 'transparent' },
  // 升の枠の外側まで塗る（絶対配置は枠の内側が基準なので 1 ずつ外へ）。右は升の隙間（`weekRow` の 3）と右の升の枠まで
  band: { position: 'absolute', top: -1, bottom: -1, left: -1, right: -1 },
  bandStart: { borderTopLeftRadius: 14, borderBottomLeftRadius: 14 },
  bandEnd: { borderTopRightRadius: 14, borderBottomRightRadius: 14 },
  bandBridge: { right: -4 },

  dayNum: {
    fontSize: 13,
    fontWeight: '600',
    color: CALENDAR_REFINED.textMain,
    lineHeight: 15,
  },
  todayBubble: {
    minWidth: 18,
    minHeight: 18,
    borderRadius: 9,
    backgroundColor: CALENDAR_REFINED.todayBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayNumOther:    { color: CALENDAR_REFINED.textFaint, fontWeight: '400' },
  dayNumToday:    { color: CALENDAR_REFINED.todayText, fontWeight: '700' },
  dayNumSelected: { color: onTripBase.text, fontWeight: '700' },
  selectedCircle: {
    minWidth: 25,
    minHeight: 25,
    paddingHorizontal: 3,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // 外の黒い輪（6）と合わせて枠の高さに収める
  selectedCircleToday: { minWidth: 20, minHeight: 20 },
  // 今日を選んだ時：旅行の色の丸の外に、白を挟んで今日の黒い輪
  todayRing: {
    borderWidth: 1.5,
    borderColor: CALENDAR_REFINED.todayBg,
    backgroundColor: color.card,
    borderRadius: radius.pill,
    padding: 1.5,
  },

  flagWrapper: {
    // 外枠は全通貨共通の固定サイズ（通貨によって枠自体が大きくなったり小さくなったりしない）
    width: 32,
    height: 21,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: CALENDAR_REFINED.flagBorder,
    borderRadius: 4,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  flagImage: { width: 28, height: 18 }, // JPY/KRWの標準サイズ（この2通貨は一切触らない）
  flagImageCompact: { width: 24, height: 16 }, // USD/GBP/TWD/THB/EURのみ。同じ外枠の中で少し小さく収める
  flagExtra: { fontSize: 9, fontWeight: '700' as const, color: CALENDAR_REFINED.textFaint, lineHeight: 11 },

  dotsRow: {
    flexDirection: 'row',
    gap: 2,
    alignItems: 'center',
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  dotCandidate: { backgroundColor: CALENDAR_REFINED.candidate },
  dotPurchased: { backgroundColor: CALENDAR_REFINED.purchased },
  markDot: { width: 6, height: 6, borderRadius: 3 },
  markPlan: { backgroundColor: color.primary },
  markPurchase: { backgroundColor: color.candidate },

  // 凡例
  legend: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: 14,
    rowGap: 6,
    justifyContent: 'center',
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: CALENDAR_REFINED.lineSoft,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  legendDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  legendTodayBox: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: CALENDAR_REFINED.todayBg,
  },
  legendBand: { width: 18, height: 10, borderRadius: 5 },
  legendText: {
    fontSize: 11,
    fontWeight: '500',
    color: CALENDAR_REFINED.textSub,
  },

  // ── 詳細パネル ──
  // 選択日エリア全体を1枚の白カード＋薄い影でまとめる（他ページのカードに近い見た目）。
  // 枠線は目立たせない薄さ（lineStrong＝color.line）にする。
  detailCard: {
    backgroundColor: CALENDAR_REFINED.cardBg,
    borderRadius: radius.card,
    padding: 16,
    borderWidth: 1,
    borderColor: CALENDAR_REFINED.lineStrong,
    ...shadow.card,
    gap: 12,
  },
  detailHintRow: {
    paddingVertical: 10,
    alignItems: 'center',
  },
  detailHint: {
    fontSize: 13,
    fontWeight: '500',
    color: CALENDAR_REFINED.textSub,
  },
  detailTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: CALENDAR_REFINED.textMain,
  },
  emptyRow: {
    alignItems: 'center',
    gap: 5,
    paddingVertical: 10,
  },
  detailEmpty: {
    fontSize: 14,
    fontWeight: '500',
    color: CALENDAR_REFINED.textSub,
    textAlign: 'center',
  },
  detailEmptyHint: {
    fontSize: 12,
    fontWeight: '400',
    color: CALENDAR_REFINED.textFaint,
    textAlign: 'center',
  },

  planRow: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.chip,
    backgroundColor: featureColor.schedule.soft,
  },
  planRowText: { fontSize: 14, fontWeight: '700', color: featureColor.schedule.onSoft },
  planRowLabel: { flex: 1 },
  planRowTrip: { fontSize: 12, lineHeight: 17, color: featureColor.schedule.onSoft },

  // ── 旅行グループ ──
  tripGroup: { gap: 10 },
  tripGroupBorder: {
    paddingTop: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: CALENDAR_REFINED.line,
  },
  tripGroupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  tripGroupName: {
    fontSize: 14,
    fontWeight: '700',
    color: CALENDAR_REFINED.textMain,
  },

  // 選択日の合計・選択日の記録の小見出し
  sectionLabel: {
    fontSize: 12.5,
    fontWeight: '700',
    color: CALENDAR_REFINED.primaryStrong,
    marginBottom: 8,
    letterSpacing: 0.2,
  },
  sectionLabelRecords: { marginTop: 10 },

  // 選択日の合計
  daySummaryRow: {
    flexDirection: 'row',
    gap: 8,
  },
  // 月合計（summaryStatItem＝全面カラーカード）とは別カードタイプにする。
  // 白カード＋左アクセントバーで、月合計の「再掲」に見えないようにしつつ、
  // カード感（角丸・影）は残す。
  // 左だけborderLeftWidthで太くしていたが、右/上/下に枠が無いと親カード（白背景）と
  // 同化して見えるため、記録カード（historyCard）と同じ薄い枠線を全周に敷いた上で
  // 左だけ色付きアクセントを重ねる。
  daySummaryItem: {
    flex: 1,
    backgroundColor: CALENDAR_REFINED.cardBg,
    borderRadius: 8,
    paddingVertical: 6,
    paddingHorizontal: 8,
    gap: 2,
    borderWidth: 1,
    borderColor: CALENDAR_REFINED.lineStrong,
    borderLeftWidth: 3,
    ...NESTED_CARD_SHADOW,
  },
  daySummaryItemPurchased: { borderLeftColor: CALENDAR_REFINED.purchased },
  daySummaryItemCandidate: { borderLeftColor: CALENDAR_REFINED.candidate },
  daySummaryItemHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  daySummaryLabel: {
    fontSize: 10,
    fontWeight: '600',
    color: CALENDAR_REFINED.textSub,
  },
  daySummaryValue: {
    fontSize: 14,
    fontWeight: '700',
    color: CALENDAR_REFINED.textMain,
    fontVariant: ['tabular-nums'],
  },

  cardList: { gap: 8 },

  // 商品カード（他ページと同じく、枠線だけでなく薄い影で浮かせる）。
  // 選択日合計カードと同じ考え方で、左端だけ購入済み/候補の色アクセントを重ねる。
  historyCard: {
    backgroundColor: CALENDAR_REFINED.cardBg,
    borderRadius: radius.chip,
    padding: 10,
    gap: 6,
    borderWidth: 1,
    borderColor: CALENDAR_REFINED.lineStrong,
    borderLeftWidth: 3,
    ...NESTED_CARD_SHADOW,
  },
  historyCardPurchased: { borderLeftColor: CALENDAR_REFINED.purchased },
  historyCardCandidate: { borderLeftColor: CALENDAR_REFINED.candidate },
  calCardRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  calThumbCol: { flexShrink: 0 },
  calCardRight: { flex: 1, gap: 4 },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  // 旗は金額の 2 行（国内の記録は 1 行）の中ほど。高さは行の高さ×文字の大きさ（標準で 49 と 24）
  cardFlagCol: { justifyContent: 'center' },
  cardLines: { flex: 1, gap: 1 },
  // 金額が入らない時は、右の物が下の段の右端へ回る（重ねない）
  cardLine: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },
  cardLineEnd: { marginLeft: 'auto' },
  cardBadgeEnd: { marginLeft: 'auto', marginTop: 2 },
  cardFlagBadge: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: CALENDAR_REFINED.flagBorder,
    borderRadius: 4,
    paddingHorizontal: 3,
    paddingVertical: 2,
  },
  cardForeign: {
    fontSize: 12,
    fontWeight: '600',
    color: CALENDAR_REFINED.textSub,
  },
  cardJpy: {
    fontSize: 17,
    fontWeight: '700',
    color: CALENDAR_REFINED.textMain,
    letterSpacing: -0.3,
    fontVariant: ['tabular-nums'],
  },
  cardJpyPurchased: { color: color.muted },

  badge: {
    backgroundColor: statusColor.candidate.badgeBg,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  badgePurchased: { backgroundColor: statusColor.purchased.badgeBg },
  badgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: color.candidateTextOnSoft,
    letterSpacing: 0.3,
  },
  badgeTextPurchased: { color: statusColor.purchased.text },

  memoChip: {
    alignSelf: 'flex-start',
    backgroundColor: CALENDAR_REFINED.chipBg,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  // メモ行（cardMemoRow）内で使う場合、alignSelf: flex-startを打ち消し
  // （行の中で他要素と正しく並ぶように）、長文時のみ削除ボタン分の幅を
  // 譲って縮む（flexShrink）。短文時は自分の文字幅のまま伸びない。
  memoChipInRow: {
    alignSelf: 'auto',
    flexShrink: 1,
  },
  memoChipText: {
    fontSize: 11,
    color: CALENDAR_REFINED.textSub,
    fontWeight: '500',
  },
  // メモ＋削除の行。justifyContent: space-betweenにより、メモが短い時は
  // メモチップが自分の文字幅のまま左に留まり、削除は右端に来る（間は空くだけで、
  // メモの背景が無駄に伸びない）。メモが無い時は空のスペーサーを置き、
  // 2要素構成を保って削除だけを右端に固定する（行自体の高さはほぼ変わらない）。
  cardMemoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 4,
  },
  memoRowSpacer: { flex: 1 },

  cardRate: {
    fontSize: 11,
    color: CALENDAR_REFINED.textMuted,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
  },
  deleteLink: {
    fontSize: 12,
    color: CALENDAR_REFINED.danger,
    fontWeight: '500',
  },

  calThumb: {
    width: 72,
    height: 54,
    borderRadius: 8,
    backgroundColor: color.line2,
  },
  pressed: { opacity: 0.8 },
});
