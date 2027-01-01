import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Pressable, StyleSheet, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { CurrencyFlagImage } from '@/components/domain';
import { CategoryBadge } from '@/components/domain/CategoryBadge';
import { CategoryTile } from '@/components/domain/CategoryTile';
import { RecordsHeader } from '@/components/domain/RecordsHeader';
import { StatusBadge } from '@/components/domain/StatusBadge';
import { EmptyState } from '@/components/ui';
import { ResilientPhoto } from '@/components/resilient-photo';
import { CATEGORIES, normalizeCategoryId, type CategoryId } from '@/config/categories';
import { tripColorOf } from '@/config/trip-colors';
import { FALLBACK_BUDGET_JPY } from '@/constants/camera-screen';
import { SHOW_PRO } from '@/config/feature-flags';
import { FREE_HISTORY_LIMIT, HISTORY_LIST_LIMIT } from '@/db/queries/history';
import type { HistoryRow } from '@/db/queries/history';
import { useHistory } from '@/hooks/use-history';
import { useIsPro } from '@/hooks/use-purchases';
import { ProPlusShortcut } from '@/components/proplus/proplus-shortcut';
import { useProPlusEntryVisible, useProPlusShortcutBodyKey } from '@/hooks/use-proplus';
import { useActiveTripRate } from '@/hooks/use-active-trip-rate';
import { useTrips } from '@/hooks/use-trips';
import { type AppLanguage, type MessageKey, type TypedTranslator, useAppLanguage, useT } from '@/i18n';
import { REGION_FORMAT } from '@/i18n/region-format';
import { categoryColor, color, onTripBase, radius, shadow, statusColor, tripPalette } from '@/theme/tokens';
import { useRateLabels } from '@/hooks/use-rate-labels';
import { formatForeign, formatHomeAmount, formatTripRate } from '@/utils/format';
import { deviceOffsetMinutesAt, monthDayOfKey, recordClock, recordDateKey, relativeDay, toDateKey } from '@/utils/history-date-core';
import { formatClockTime } from '@/utils/locale-date-core';
import { isDomesticRecord, normalizeHomeCurrency, tripHomeCurrency } from '@/utils/home-currency-core';
import { registerTabScrollReset } from '@/utils/tab-scroll-reset';
import { getTripStatsForDisplay } from '@/utils/trip-stats';
import { AMOUNT_BOXES, cardInnerWidth, MIN_AMOUNT_SCALE, shrinkFloorWidth } from '@/utils/text-fit';

// 履歴メイン画面 v4（design 濃いタブ「履歴」/ history-v4-main）。
// 上のすべて/候補/購入済みで絞り込み、残り予算を主役に、購入済み（ティール）・
// 候補（アンバー）を点で色分け。カードタップで商品詳細画面へ遷移。
type FilterMode = 'all' | 'candidate' | 'purchased';

/** 絞り込みの札の、選んでいる時の色 */
type FilterTone = { bg: string; fg: string; border: string };

const ALL_TONE: FilterTone = { bg: color.primarySoft, fg: color.primaryDark, border: color.primary };

const SEGMENTS: { mode: FilterMode; labelKey: MessageKey; tone: FilterTone }[] = [
  { mode: 'all', labelKey: 'history.filter.all', tone: ALL_TONE },
  {
    mode: 'candidate',
    labelKey: 'converter.status.candidate',
    tone: { bg: color.candidateSoft, fg: color.candidateTextOnSoft, border: color.candidateStrong },
  },
  {
    mode: 'purchased',
    labelKey: 'converter.status.purchased',
    tone: { bg: color.primarySoft, fg: color.purchasedText, border: color.purchased },
  },
];

/** カード副題用の日付。「今日 12:09」「昨日 15:08」「6月12日」 */
// `t` は画面の useT() から渡す（item-detail の formatSavedAt と同じ形）
function formatCardDate(row: HistoryRow, t: TypedTranslator, language: AppLanguage): string {
  // 記録の日時の読み方は `history-date-core.ts` の1か所（GX-18 G4）
  const { hours, minutes } = recordClock(row, deviceOffsetMinutesAt);
  // 時刻の文字は `locale-date-core.ts` の `formatClockTime`（24時間は今の `HH:MM`・12時間は端末の設定のとき。G6）
  const time = formatClockTime(hours, minutes, REGION_FORMAT.clock, language, t);
  const dateKey = recordDateKey(row, deviceOffsetMinutesAt);
  const rel = relativeDay(toDateKey(new Date()), dateKey);
  if (rel === 'today') return t('history.date.today', { time });
  if (rel === 'yesterday') return t('history.date.yesterday', { time });
  const { month, day } = monthDayOfKey(dateKey);
  return t('history.date.monthDay', { month, day });
}

function openDetail(id: number) {
  router.push({ pathname: '/history/item-detail', params: { id: String(id) } });
}

export default function HistoryScreen() {
  const t = useT();
  const { fontScale, width } = useWindowDimensions();
  // 文字が大きい時は、記録の札の文を切らず、額を品名の下へ送る
  const large = fontScale >= 1.35;
  const language = useAppLanguage();
  const rateLabels = useRateLabels();
  // 下タブ「記録」か区切りの「履歴」を押した時だけ先頭へ戻す。
  // (tabs)/_layout.tsxのtabPress（Tabsナビゲーター側）からtriggerTabScrollResetで呼ばれる。
  // 履歴の面は内部にStack（history/_layout.tsx）を持つが、ルート名ベースのこの仕組みなら
  // Stackを意識せず登録できる。詳細/編集画面から戻る操作ではtabPressは発火しないため、
  // スクロール位置の維持は壊れない。
  const listRef = useRef<FlatList<HistoryRow>>(null);
  useEffect(() => {
    return registerTabScrollReset('history', () => {
      listRef.current?.scrollToOffset({ offset: 0, animated: false });
    });
  }, []);

  const { history, totalCount, budgetTotals, reload } = useHistory();
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  /** カテゴリー絞り込み（Pro機能）。`null`は絞り込みなし */
  const [categoryFilter, setCategoryFilter] = useState<CategoryId | null>(null);
  const isPro = useIsPro();
  const isLimited = !isPro && totalCount >= FREE_HISTORY_LIMIT;
  const { activeTrip } = useTrips();
  const proPlusEntryVisible = useProPlusEntryVisible();
  const proPlusBodyKey = useProPlusShortcutBodyKey('history.proPlusMap.body');
  // 表示の基準通貨（旅行の `target_currency`。円の旅行は今と同じ円の表示）
  const homeCurrency = activeTrip ? tripHomeCurrency(activeTrip) : 'JPY';

  const tripBudgetJpy = activeTrip?.budget_jpy ?? FALLBACK_BUDGET_JPY;

  const stats = useMemo(
    // 第4引数：旅行の基準通貨（小数の基準通貨だけ残り予算を最小単位で引く。円の旅行は今の式のまま・GX-06 段階 c-2）
    () => getTripStatsForDisplay(budgetTotals, tripBudgetJpy, activeTrip?.id, activeTrip?.target_currency),
    [budgetTotals, tripBudgetJpy, activeTrip?.id, activeTrip?.target_currency],
  );

  const budgetText = tripBudgetJpy > 0 ? formatHomeAmount(stats.remainingBudget, homeCurrency) : t('history.summary.unset');
  // 一覧は新しい順に上限の件数まで（`useHistory`）。切れている時の件数は、合計の金額と同じ全件から出す。
  // 上限まで読んでいない時は切れていない（行と件数の読みの間に保存が挟まっても、知らせを出さない）
  const truncated = history.length >= HISTORY_LIST_LIMIT && totalCount > history.length;

  const counts = useMemo(() => {
    if (truncated) return { all: totalCount, candidate: budgetTotals.candidateCount, purchased: budgetTotals.purchasedCount };
    let candidate = 0;
    let purchased = 0;
    for (const r of history) {
      if ((r.is_purchased ?? 0) === 1) purchased += 1;
      else candidate += 1;
    }
    return { all: history.length, candidate, purchased };
  }, [history, truncated, totalCount, budgetTotals]);

  const displayHistory = useMemo(() => {
    let rows = history;
    if (filterMode === 'candidate') rows = rows.filter((r) => (r.is_purchased ?? 0) === 0);
    else if (filterMode === 'purchased') rows = rows.filter((r) => (r.is_purchased ?? 0) === 1);
    // カテゴリー絞り込みはPro専用。無料版ではUI自体を出さないが、
    // 解約等でisProがfalseへ戻った時に絞り込みが残り続けないよう、ここでも条件に含める。
    if (isPro && categoryFilter !== null) {
      rows = rows.filter((r) => normalizeCategoryId(r.category) === categoryFilter);
    }
    return rows;
  }, [history, filterMode, isPro, categoryFilter]);

  // 切れている知らせの数。購入済み・候補の絞り込みの間は、その状態の「表示中／全件」。
  // 分類は全件の数が手元に無いので、読んだ範囲（500件／全件）を出す。絞り込みの結果が0件の時も同じ
  const byStatus =
    filterMode !== 'all' && !(isPro && categoryFilter !== null) && displayHistory.length > 0;
  const shownCount = byStatus ? displayHistory.length : history.length;
  const shownTotal = byStatus ? counts[filterMode] : totalCount;
  // 絞り込んだ状態の記録が全体でも 0 件なら、知らせる物が無い
  const noneOfStatus = filterMode !== 'all' && counts[filterMode] === 0;

  useFocusEffect(
    useCallback(() => {
      reload();
    }, [reload]),
  );

  function renderItem({ item }: { item: HistoryRow }) {
    const isPurchased = (item.is_purchased ?? 0) === 1;
    const isForeign = !isDomesticRecord(item);
    const tone = isPurchased ? statusColor.purchased : statusColor.candidate;
    const hasMemo = !!item.memo?.trim();
    const titleText = hasMemo ? item.memo!.trim() : t('history.noMemo');

    const subtitle = isForeign
      ? t('history.cardSub.foreign', { foreign: formatForeign(item.foreign_amount, item.currency), date: formatCardDate(item, t, language) })
      : formatCardDate(item, t, language);

    return (
      <Pressable
        style={[styles.card, { borderLeftColor: tone.dot }]}
        onPress={() => openDetail(item.id)}
        accessibilityRole="button"
        android_ripple={{ color: color.line2 }}>
        {/* 写真の無い四角は絵だけなので、読み上げの「写真なし」はここで残す */}
        <View style={styles.thumb} accessibilityLabel={item.image_uri ? undefined : t('history.noPhoto')}>
          {item.image_uri ? (
            <ResilientPhoto uri={item.image_uri} style={styles.thumbImage} contentFit="cover" />
          ) : (
            <CategoryTile category={item.category} size={styles.thumb.width} />
          )}
        </View>

        <View style={styles.cardBody}>
          <View style={[styles.cardTop, large && styles.cardTopLarge]}>
            <View style={[styles.cardMid, large && styles.cardMidLarge]}>
              <ThemedText style={[styles.cardTitle, !hasMemo && styles.cardTitleMuted]} numberOfLines={large ? undefined : 1}>
                {titleText}
              </ThemedText>
              <ThemedText style={styles.cardSub} numberOfLines={large ? undefined : 1}>
                {subtitle}
              </ThemedText>
            </View>

            <View style={styles.cardRight}>
              <ThemedText style={styles.cardJpy} numberOfLines={large ? undefined : 1}>
                {formatHomeAmount(item.jpy_amount, item.home_currency)}
              </ThemedText>
              <ThemedText style={styles.cardJpyLabel}>
                {normalizeHomeCurrency(item.home_currency) === 'JPY' ? t('history.cardHome.jpy') : item.home_currency}
              </ThemedText>
            </View>
          </View>
          <View style={styles.cardBadges}>
            <CategoryBadge category={item.category} />
            <StatusBadge purchased={isPurchased} />
          </View>
        </View>
      </Pressable>
    );
  }

  // 使うレート（自動の旅行は自動の値。手動・国内の旅行は今の `manual_rate ?? 0` と同じ値。設計書 §4-2-3）
  const tripRate = useActiveTripRate(activeTrip)?.rate ?? 0;

  const listHeader = activeTrip && (
    <View style={styles.headerBlock}>
      <RecordsHeader face="history" />
      {/* レート・残り予算（旅行の色の地）と、購入済み・候補の小計（白い地）を1枚にまとめる */}
      <View style={styles.summaryCard}>
        <View style={[styles.summaryTop, { backgroundColor: tripPalette[tripColorOf(activeTrip)].base }]}>
          <View style={styles.rateRow}>
            <CurrencyFlagImage currency={activeTrip.base_currency} size={14} outlined />
            <ThemedText style={styles.rateText}>
              {formatTripRate(tripRate, activeTrip.base_currency, homeCurrency, rateLabels)}
            </ThemedText>
          </View>
          <View style={[styles.budgetCol, { minWidth: shrinkFloorWidth(budgetText, styles.budgetValue.fontSize, fontScale, cardInnerWidth(width, ...AMOUNT_BOXES.historySummary)) }]}>
            <ThemedText style={styles.budgetLabel}>{t('history.summary.remainingBudget')}</ThemedText>
            <ThemedText style={styles.budgetValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={MIN_AMOUNT_SCALE}>
              {budgetText}
            </ThemedText>
          </View>
        </View>
        <View style={styles.statusTotals}>
          <View style={[styles.statusLine, { backgroundColor: color.primarySoft }]}>
            <View style={[styles.statusDot, { backgroundColor: color.purchased }]} />
            <ThemedText style={[styles.statusLineLabel, { color: color.purchasedText }]}>{t('converter.status.purchased')}</ThemedText>
            <ThemedText style={[styles.statusLineValue, { color: color.purchasedText }]}>{formatHomeAmount(stats.purchasedTotalJpy, homeCurrency)}</ThemedText>
          </View>
          <View style={[styles.statusLine, { backgroundColor: color.candidateSoft }]}>
            <View style={[styles.statusDot, { backgroundColor: color.candidate }]} />
            <ThemedText style={[styles.statusLineLabel, { color: color.candidateTextOnSoft }]}>{t('converter.status.candidate')}</ThemedText>
            <ThemedText style={[styles.statusLineValue, { color: color.candidateTextOnSoft }]}>{formatHomeAmount(stats.candidateTotalJpy, homeCurrency)}</ThemedText>
          </View>
        </View>
      </View>

      {/* 保存上限のPro導線。SHOW_PRO が false の間は出さない（P0-01/P0-03） */}
      {SHOW_PRO && isLimited && (
        <TouchableOpacity style={styles.proBanner} onPress={() => router.push('/pro')} accessibilityRole="button">
          <ThemedText style={styles.proBannerText}>
            {t('history.proBanner', { limit: FREE_HISTORY_LIMIT })}
          </ThemedText>
        </TouchableOpacity>
      )}

      {/* Pro+ の買い物マップへの入口（買った・気になったお店を地図で）。Pro+ の入口が有効な Build だけ（本番は出ない・2026-12-02 実機） */}
      {proPlusEntryVisible && (
        <ProPlusShortcut
          title={t('history.proPlusMap.title')}
          body={t(proPlusBodyKey)}
          actions={[{ label: t('history.proPlusMap.open'), onPress: () => router.push('/proplus/map') }]}
        />
      )}

      {history.length > 0 && (
        <View style={styles.segment}>
          {SEGMENTS.map(({ mode, labelKey, tone }) => {
            const active = filterMode === mode;
            const { bg, fg, border } = tone;
            return (
              <TouchableOpacity
                key={mode}
                style={[styles.segmentBtn, active && { backgroundColor: bg, borderColor: border }]}
                onPress={() => setFilterMode(mode)}
                accessibilityRole="button"
                hitSlop={{ top: 3, bottom: 3 }}
                accessibilityState={{ selected: active }}
                activeOpacity={0.8}>
                <ThemedText style={[styles.segmentText, active && styles.segmentTextActive, active && { color: fg }]}>
                  {t(labelKey)}
                  <ThemedText style={[styles.segmentCount, active && { color: fg }]}>
                    {counts[mode]}
                  </ThemedText>
                </ThemedText>
              </TouchableOpacity>
            );
          })}
        </View>
      )}

      {/* カテゴリー絞り込み（Pro機能）。カテゴリーの保存自体は無料版でもできるが、絞り込みはPro。
          既存のすべて/候補/購入済みセグメントは壊さず、その下に横並びチップとして足すだけに留める。 */}
      {SHOW_PRO && isPro && history.length > 0 && (
        <View style={styles.categoryFilterRow}>
          <TouchableOpacity
            style={[
              styles.categoryFilterChip,
              categoryFilter === null && { backgroundColor: ALL_TONE.bg, borderColor: ALL_TONE.border },
            ]}
            onPress={() => setCategoryFilter(null)}
            accessibilityRole="button"
            hitSlop={{ top: 3, bottom: 3 }}
            accessibilityState={{ selected: categoryFilter === null }}
            activeOpacity={0.8}>
            <ThemedText
              style={[
                styles.categoryFilterText,
                categoryFilter === null && styles.categoryFilterTextActive,
                categoryFilter === null && { color: ALL_TONE.fg },
              ]}>
              {t('history.categoryFilter.all')}
            </ThemedText>
          </TouchableOpacity>
          {CATEGORIES.map((c) => {
            const active = categoryFilter === c.id;
            return (
              <TouchableOpacity
                key={c.id}
                style={[
                  styles.categoryFilterChip,
                  active && { backgroundColor: categoryColor[c.id].soft, borderColor: categoryColor[c.id].strong },
                ]}
                onPress={() => setCategoryFilter(active ? null : c.id)}
                accessibilityRole="button"
                hitSlop={{ top: 3, bottom: 3 }}
                accessibilityState={{ selected: active }}
                activeOpacity={0.8}>
                <ThemedText
                  style={[
                    styles.categoryFilterText,
                    active && styles.categoryFilterTextActive,
                    active && { color: categoryColor[c.id].onSoft },
                  ]}>
                  {t(c.labelKey)}
                </ThemedText>
              </TouchableOpacity>
            );
          })}
        </View>
      )}

      {truncated && !noneOfStatus && shownTotal > shownCount && (
        <ThemedText style={styles.limitNote}>{t('tripRecords.limitNote', { shown: shownCount, total: shownTotal })}</ThemedText>
      )}
    </View>
  );

  // 旅行未選択状態（引き継ぎ資料 §6-B）
  if (!activeTrip) {
    return (
      <View style={styles.screen}>
        <SafeAreaView style={styles.safe} edges={['top']}>
          <View style={styles.noTripTitleRow}>
            <RecordsHeader face="history" />
          </View>
          <View style={styles.noTripWrap}>
            <EmptyState
              tone="neutral"
              title={t('history.noTrip.title')}
              body={t('history.noTrip.body')}
              primary={{ title: t('history.noTrip.action'), onPress: () => router.push('/trip') }}
            />
          </View>
        </SafeAreaView>
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <SafeAreaView style={styles.safe} edges={['top']}>
        <FlatList
          ref={listRef}
          data={displayHistory}
          keyExtractor={(item) => String(item.id)}
          renderItem={renderItem}
          contentContainerStyle={styles.listContent}
          ItemSeparatorComponent={() => <View style={styles.cardGap} />}
          ListHeaderComponent={listHeader}
          ListEmptyComponent={
            <View style={styles.empty}>
              {history.length === 0 ? (
                <EmptyState
                  title={t('history.empty.title')}
                  body={t('history.empty.body')}
                  primary={{ title: t('history.empty.action'), onPress: () => router.push('/') }}
                />
              ) : (
                <EmptyState
                  tone="neutral"
                  title={t('history.noMatch.title')}
                  body={t('history.noMatch.body')}
                  primary={{ title: t('history.noMatch.action'), onPress: () => setFilterMode('all') }}
                />
              )}
            </View>
          }
        />
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bgScreen },
  safe: { flex: 1 },
  listContent: {
    paddingHorizontal: 15,
    paddingBottom: 96,
    maxWidth: 430,
    width: '100%',
    alignSelf: 'center',
  },

  headerBlock: {
    paddingTop: 8,
    paddingBottom: 14,
    gap: 16,
  },
  // 残り予算・購入済み・候補をまとめるカード。背景から分離させるための
  // 薄い枠線＋薄い影のみ（他画面のカードと同じ強さ）。
  summaryCard: {
    backgroundColor: color.card,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: color.line,
    ...shadow.card,
  },
  // 角は枠線の内側に合わせる（カードに `overflow` を足すと影が消える）
  summaryTop: {
    padding: 14,
    gap: 8,
    borderTopLeftRadius: radius.card - 1,
    borderTopRightRadius: radius.card - 1,
  },
  rateRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  rateText: { flexShrink: 1, fontSize: 13, fontWeight: '700', color: onTripBase.text },
  budgetCol: { alignSelf: 'stretch' },
  budgetLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: onTripBase.text,
    letterSpacing: 0.2,
    marginBottom: 2,
  },
  budgetValue: {
    fontSize: 33,
    fontWeight: '700',
    color: onTripBase.text,
    letterSpacing: -1.0,
    lineHeight: 39,
    fontVariant: ['tabular-nums'],
  },
  statusTotals: {
    padding: 14,
    gap: 6,
  },
  statusLine: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: radius.chip,
  },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  statusLineLabel: { flexGrow: 1, flexShrink: 1, fontSize: 12, fontWeight: '600' },
  statusLineValue: {
    marginLeft: 'auto',
    fontSize: 13,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    textAlign: 'right',
  },

  proBanner: {
    backgroundColor: color.primarySoft,
    borderRadius: radius.chip,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: color.primaryBorder,
  },
  proBannerText: {
    color: color.primaryDark,
    textAlign: 'center',
    fontSize: 12,
    fontWeight: '700',
  },

  segment: {
    flexDirection: 'row',
    gap: 6,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.chip,
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: color.card,
  },
  segmentText: { fontSize: 12.5, fontWeight: '600', color: color.body, textAlign: 'center' },
  segmentTextActive: { fontWeight: '700' },
  segmentCount: { fontSize: 12.5, fontWeight: '600', color: color.body },

  // カテゴリー絞り込み（Pro）。上のsegmentとは別物と分かるよう、
  // 横幅を分けないpillチップで軽く見せる。
  categoryFilterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  categoryFilterChip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: color.card,
  },
  categoryFilterText: { fontSize: 12, fontWeight: '600', color: color.body },
  categoryFilterTextActive: { fontWeight: '700' },

  limitNote: { fontSize: 12, fontWeight: '500', color: color.muted, lineHeight: 18, paddingHorizontal: 4 },

  cardGap: { height: 10 },
  // カレンダー画面の商品カードと同じ思想（白カード＋左端の購入済み/候補アクセント）。
  // borderLeftColorは描画時にtone.dot（購入済み=緑/候補=黄色）で上書きする。
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    backgroundColor: color.card,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: color.line,
    borderLeftWidth: 3,
    paddingVertical: 9,
    paddingHorizontal: 9,
    ...shadow.card,
  },
  thumb: {
    width: 58,
    height: 58,
    borderRadius: radius.chip,
    overflow: 'hidden',
    flexShrink: 0,
  },
  thumbImage: { width: '100%', height: '100%', backgroundColor: color.line2 },
  cardBody: { flex: 1, minWidth: 0, gap: 4 },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cardMid: { flex: 1, minWidth: 0, gap: 3 },
  cardTopLarge: { flexDirection: 'column', alignItems: 'stretch', gap: 3 },
  cardMidLarge: { flex: 0 },
  cardBadges: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  cardTitle: {
    flexShrink: 1,
    fontSize: 13,
    fontWeight: '600',
    color: color.text,
    letterSpacing: -0.2,
    lineHeight: 18,
  },
  cardTitleMuted: { fontWeight: '600', color: color.faint },
  cardSub: {
    fontSize: 11,
    lineHeight: 16,
    fontWeight: '500',
    color: color.muted,
    fontVariant: ['tabular-nums'],
  },
  cardRight: { alignItems: 'flex-end', flexShrink: 0 },
  cardJpy: {
    fontSize: 17,
    lineHeight: 22,
    fontWeight: '700',
    color: color.text,
    letterSpacing: -0.4,
    fontVariant: ['tabular-nums'],
  },
  cardJpyLabel: { fontSize: 10, lineHeight: 14, fontWeight: '500', color: color.faint2, marginTop: 1 },

  empty: { paddingTop: 40 },
  noTripTitleRow: {
    paddingHorizontal: 15,
    paddingTop: 8,
    maxWidth: 430,
    width: '100%',
    alignSelf: 'center',
  },
  noTripWrap: {
    flex: 1,
    justifyContent: 'center',
    paddingBottom: 60,
  },
});
