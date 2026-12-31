import { useCallback, useRef, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { useAppLanguage, useT } from '@/i18n';
import { WEEKDAY_SHORT_KEYS } from '@/i18n/weekday-keys';
import { CATEGORIES, categoryLabelKey } from '@/config/categories';
import { categoryColor, color, spacing } from '@/theme/tokens';
import {
  axisUnitSystemOf,
  barHeightPx,
  findPeakBucket,
  niceAxisMax,
  splitBarHeight,
  type SpendBucket,
} from '@/utils/analytics-core';
import { AXIS_BASE_WIDTH, axisMaxForHome, axisWidthForHome, formatAxisLabelsForHome, formatHomeAmount } from '@/utils/format';

/** 棒を描く領域の高さ（ラベル行は含まない） */
const CHART_H = 148;
/** 右側の縦軸目盛りの幅（「¥80,000」が標準の文字サイズで収まる幅。文字拡大で収まらなければ縮小） */
// 円はこの幅のまま。円以外で目盛りが長い時（「₩1,500,000」）だけ `axisWidthForHome` で広げる
const Y_AXIS_W = AXIS_BASE_WIDTH;
/** 目盛りの文字を、対応する目盛り線の高さに縦中央で合わせるためのずらし量（yLabelのlineHeightの半分） */
const Y_LABEL_OFFSET = 7;
// 月表示は31日分を横スクロールで表示する（2026-07のHuman実機確認で確定した方式）。
// 初期表示でだいたい10日分が見える幅にする
const MONTH_VISIBLE_DAYS = 10;
const DAY_COL_MIN_WIDTH = 28;
/** 月表示：日付ラベル（日＋曜日）の高さ。行の高さ(15+13)×文字拡大の上限1.3に余白1 */
const MONTH_LABEL_H = 38;
const LABELS_MARGIN_TOP = 6;
/** 目盛り・日付ラベルは文字拡大で棒の領域を押し潰さないよう上限を設ける */
const LABEL_MAX_SCALE = 1.3;

export interface SpendBarChartProps {
  /** 年表示＝月別12本、月表示＝日別（横スクロール） */
  kind: 'year' | 'month';
  buckets: readonly SpendBucket[];
  year: number;
  month: number;
  /** 今日の日付キー（`YYYY-MM-DD`）。今月・今日の列ラベルを強調し、月表示の初期位置に使う */
  todayKey: string;
  selectedKey: string | null;
  onSelect: (key: string | null) => void;
  /** 金額の基準通貨（主な基準通貨。GX-06 S4・S5）。省略時は円＝今の表示 */
  homeCurrency?: string;
}

/**
 * 購入済み金額の縦棒グラフ（分析画面。無料版・Proで同じものを使う）。
 * グラフライブラリは使わずViewの高さ指定だけで描く（`design/旅レートカメラ_実装引き継ぎ資料.md`のMiniBarChart方針）。
 *
 * - 棒はカテゴリーの色の積み上げ（`categoryColor[…].chart`。下から定義順・未分類が最後）。選択中は他の棒を薄くする
 * - 棒の下に、この期間の棒に出ているカテゴリーの色と名前の凡例を置く（色の意味が分かるように）
 * - 上の読み取り欄は高さ固定で、未選択時は「いちばん多い日（月）」、選択時はその棒の日付と金額を文字で出す
 *   （色だけで選択状態を伝えない）
 * - 縦軸の上端はきりのいい金額（`niceAxisMax`）。目盛り線は上端・半分・0の3本だけで、
 *   3本とも金額を添えて「いちばん上がいくら・下端は0円」が一目で分かるようにする（2026-10-20 Human実機確認の要望）
 */
export function SpendBarChart({
  kind,
  buckets,
  year,
  month,
  todayKey,
  selectedKey,
  onSelect,
  homeCurrency,
}: SpendBarChartProps) {
  const t = useT();
  const language = useAppLanguage();
  // 棒の領域の実幅（月表示の列幅と初期スクロール位置に使う）
  const [plotWidth, setPlotWidth] = useState<number | null>(null);
  const onPlotLayout = useCallback((e: LayoutChangeEvent) => {
    const w = Math.round(e.nativeEvent.layout.width);
    setPlotWidth((prev) => (prev === w ? prev : w));
  }, []);

  const maxAmount = Math.max(0, ...buckets.map((b) => b.amount));
  // 0桁の円以外の通貨（KRW・TWD）だけ、上端が奇数なら偶数へ切り上げて半分の目盛りを整数にする（円は今のまま）
  const axisMax = axisMaxForHome(niceAxisMax(maxAmount), homeCurrency);
  // 円の目盛りの短縮の単位は表示言語に合わせる（GX-08：ja「万・億」・ko「만・억」・zh-Hant「萬・億」・en「K・M」）
  const axisLabels = formatAxisLabelsForHome(axisMax, homeCurrency, {
    system: axisUnitSystemOf(language),
    small: t('analytics.axis.unit.small'),
    medium: t('analytics.axis.unit.medium'),
  });
  const axisWidth = axisWidthForHome(axisLabels, homeCurrency);
  const selected = buckets.find((b) => b.key === selectedKey && b.amount > 0) ?? null;
  const peak = findPeakBucket(buckets);
  const shown = selected ?? peak;

  const [todayYear, todayMonth, todayDay] = todayKey.split('-').map(Number);
  const currentIndex =
    kind === 'year'
      ? todayYear === year
        ? todayMonth
        : null
      : todayYear === year && todayMonth === month
        ? todayDay
        : null;

  const bucketLabel = (b: SpendBucket) =>
    kind === 'year'
      ? t('date.yearMonth', { year, month: b.index })
      : t('date.monthDayWeekday', { month, day: b.index, weekday: t(WEEKDAY_SHORT_KEYS[b.weekday ?? 0]) });

  // 読み上げ用。今日（今月）は緑の丸・太字の見た目だけでなく、言葉でも伝える
  const a11yLabel = (b: SpendBucket) => {
    const label =
      b.index === currentIndex
        ? t(kind === 'year' ? 'chart.a11y.currentMonth' : 'chart.a11y.currentDay', { label: bucketLabel(b) })
        : bucketLabel(b);
    return b.amount > 0
      ? t('chart.a11y.purchased', { label, amount: formatHomeAmount(b.amount, homeCurrency) })
      : t('chart.a11y.none', { label });
  };

  // この期間の棒に出ているカテゴリーだけ。並びは棒の内訳と同じ定義順（未分類は最後）
  const shownIds = new Set(buckets.flatMap((b) => b.parts.filter((p) => p.amount > 0).map((p) => p.id)));
  const legendIds = [...CATEGORIES.map((c) => c.id), null].filter((id) => shownIds.has(id));

  const handlePress = (key: string) => onSelect(selectedKey === key ? null : key);

  return (
    <View>
      {/* 読み取り欄：高さを固定し、選択の有無で下のグラフが上下に動かないようにする */}
      <View style={styles.readout}>
        {shown ? (
          <>
            <View style={styles.readoutLeft}>
              <Text style={styles.readoutCaption} numberOfLines={1}>
                {selected
                  ? t('chart.readout.selected')
                  : kind === 'year'
                    ? t('chart.readout.peakMonth')
                    : t('chart.readout.peakDay')}
              </Text>
              <Text style={styles.readoutLabel} numberOfLines={1}>
                {bucketLabel(shown)}
              </Text>
            </View>
            <Text
              style={[styles.readoutAmount, selected && styles.readoutAmountSelected]}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.6}>
              {formatHomeAmount(shown.amount, homeCurrency)}
            </Text>
          </>
        ) : null}
      </View>

      <View style={styles.plotRow}>
        <View style={styles.plotArea} onLayout={onPlotLayout}>
          {/* 目盛り線（棒の後ろに固定。月表示は棒だけが横にスクロールする） */}
          <View style={[styles.gridLayer, { height: CHART_H }]} pointerEvents="none">
            <View style={[styles.gridLine, { top: 0 }]} />
            <View style={[styles.gridLine, { top: CHART_H / 2 }]} />
            <View style={[styles.baseline, { top: CHART_H - 1 }]} />
          </View>

          {kind === 'year' ? (
            <YearBars
              buckets={buckets}
              axisMax={axisMax}
              selectedKey={selected?.key ?? null}
              currentIndex={currentIndex}
              a11yLabel={a11yLabel}
              onPress={handlePress}
            />
          ) : plotWidth !== null ? (
            // 列幅は実幅が測れてから決める（概算の幅で初期スクロール位置を決めてずれるのを避ける）
            <MonthBars
              key={`${year}-${month}`}
              buckets={buckets}
              axisMax={axisMax}
              selectedKey={selected?.key ?? null}
              currentIndex={currentIndex}
              colWidth={Math.max(DAY_COL_MIN_WIDTH, Math.floor(plotWidth / MONTH_VISIBLE_DAYS))}
              visibleWidth={plotWidth}
              a11yLabel={a11yLabel}
              onPress={handlePress}
            />
          ) : (
            <View style={{ height: CHART_H + LABELS_MARGIN_TOP + MONTH_LABEL_H }} />
          )}
        </View>

        {/* 縦軸の目盛り（上端・半分・0）。棒の領域の外に置くので横スクロールしても動かない。
            金額は読み取り欄と各棒の読み上げで伝わるので、目盛りは読み上げ対象から外す */}
        <View
          style={[styles.yAxis, { height: CHART_H, width: axisWidth }]}
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants">
          {[
            { key: 'top', y: 0, label: axisLabels.top },
            { key: 'half', y: CHART_H / 2, label: axisLabels.half },
            { key: 'zero', y: CHART_H, label: axisLabels.zero },
          ].map((tick) => (
            <Text
              key={tick.key}
              style={[styles.yLabel, { top: tick.y - Y_LABEL_OFFSET }]}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.75}
              maxFontSizeMultiplier={LABEL_MAX_SCALE}>
              {tick.label}
            </Text>
          ))}
        </View>
      </View>

      {legendIds.length > 0 && (
        <View style={styles.legend}>
          {legendIds.map((id) => (
            <View key={id ?? 'none'} style={styles.legendItem}>
              <View
                style={[styles.legendMark, { backgroundColor: categoryColor[id ?? 'none'].chart }]}
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
              />
              <Text style={styles.legendText}>{t(categoryLabelKey(id))}</Text>
            </View>
          ))}
        </View>
      )}

      <Text style={styles.hint}>
        {kind === 'month' ? t('chart.hint.month') : t('chart.hint.year')}
      </Text>
    </View>
  );
}

interface BarsProps {
  buckets: readonly SpendBucket[];
  axisMax: number;
  selectedKey: string | null;
  /** 今月（年表示）・今日（月表示）の位置。期間外ならnull */
  currentIndex: number | null;
  a11yLabel: (b: SpendBucket) => string;
  onPress: (key: string) => void;
}

/** 棒1本。内訳の色を下から積む。全体の高さは`height`のままで、隙間はその中に含める */
function StackedBar({
  bucket,
  height,
  widthStyle,
  dimmed,
}: {
  bucket: SpendBucket;
  height: number;
  widthStyle: StyleProp<ViewStyle>;
  dimmed: boolean;
}) {
  const { gap, segments } = splitBarHeight(bucket.parts, height);
  return (
    <View style={[styles.bar, widthStyle, { height, gap }, dimmed && styles.barDimmed]}>
      {segments.map((s) => {
        const key = s.id ?? 'none';
        return <View key={key} style={{ height: s.height, backgroundColor: categoryColor[key].chart }} />;
      })}
    </View>
  );
}

/** 年表示：12か月分を1画面に収める */
function YearBars({ buckets, axisMax, selectedKey, currentIndex, a11yLabel, onPress }: BarsProps) {
  return (
    <>
      <View style={[styles.barsRow, { height: CHART_H }]}>
        {buckets.map((b) => {
          const h = barHeightPx(b.amount, axisMax, CHART_H);
          return (
            <Pressable
              key={b.key}
              style={styles.yearCol}
              disabled={b.amount <= 0}
              onPress={() => onPress(b.key)}
              accessible={b.amount > 0}
              accessibilityRole="button"
              accessibilityLabel={a11yLabel(b)}
              accessibilityState={{ selected: b.key === selectedKey, disabled: b.amount <= 0 }}>
              {h > 0 && (
                <StackedBar
                  bucket={b}
                  height={h}
                  widthStyle={styles.yearBar}
                  dimmed={selectedKey !== null && b.key !== selectedKey}
                />
              )}
            </Pressable>
          );
        })}
      </View>
      {/* ラベルは各棒の読み上げに含めるので、ここは読み上げ対象から外す */}
      <View style={styles.labelsRow} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {buckets.map((b) => {
          const isCurrent = b.index === currentIndex;
          return (
            <View key={b.key} style={styles.yearLabelCol}>
              <View style={[styles.dayPill, isCurrent && styles.dayPillCurrent]}>
                <Text
                  style={[
                    styles.xLabel,
                    isCurrent && styles.xLabelOnPill,
                    !isCurrent && b.key === selectedKey && styles.xLabelSelected,
                  ]}
                  numberOfLines={1}
                  maxFontSizeMultiplier={LABEL_MAX_SCALE}>
                  {b.index}
                </Text>
              </View>
            </View>
          );
        })}
      </View>
    </>
  );
}

/**
 * 月表示：31日分を1画面に収めず、日付が読める列幅で横スクロールする。
 * 棒の行とラベルの行は同じ列幅・同じgap(0)にする（gapがずれると右へ行くほど棒とラベルがずれる）。
 * 今月を開いたときは今日の列が右寄りに見える位置から始める（それ以外の月は1日から）。
 */
function MonthBars({
  buckets,
  axisMax,
  selectedKey,
  currentIndex,
  a11yLabel,
  onPress,
  colWidth,
  visibleWidth,
}: BarsProps & { colWidth: number; visibleWidth: number }) {
  const t = useT();
  const scrollRef = useRef<ScrollView>(null);
  const didInitialScroll = useRef(false);

  const onContentSizeChange = (contentWidth: number) => {
    if (didInitialScroll.current) return;
    didInitialScroll.current = true;
    if (currentIndex === null) return;
    const maxX = Math.max(0, contentWidth - visibleWidth);
    // 列の途中で切れないよう、列幅の倍数に揃える
    const x = Math.min(maxX, Math.max(0, Math.round((currentIndex * colWidth - visibleWidth * 0.85) / colWidth) * colWidth));
    if (x > 0) scrollRef.current?.scrollTo({ x, animated: false });
  };

  const barWidth = Math.min(14, Math.round(colWidth * 0.5));

  return (
    <ScrollView
      ref={scrollRef}
      horizontal
      showsHorizontalScrollIndicator={false}
      onContentSizeChange={onContentSizeChange}>
      <View>
        <View style={[styles.barsRow, { height: CHART_H }]}>
          {buckets.map((b) => {
            const h = barHeightPx(b.amount, axisMax, CHART_H);
            return (
              <Pressable
                key={b.key}
                style={[styles.monthCol, { width: colWidth }]}
                disabled={b.amount <= 0}
                onPress={() => onPress(b.key)}
                accessible={b.amount > 0}
                accessibilityRole="button"
                accessibilityLabel={a11yLabel(b)}
                accessibilityState={{ selected: b.key === selectedKey, disabled: b.amount <= 0 }}>
                {h > 0 && (
                  <StackedBar
                    bucket={b}
                    height={h}
                    widthStyle={{ width: barWidth }}
                    dimmed={selectedKey !== null && b.key !== selectedKey}
                  />
                )}
              </Pressable>
            );
          })}
        </View>
        {/* ラベルは各棒の読み上げに含めるので、ここは読み上げ対象から外す */}
        <View
          style={[styles.labelsRow, { height: MONTH_LABEL_H }]}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants">
          {buckets.map((b) => {
            const isCurrent = b.index === currentIndex;
            const isSelected = b.key === selectedKey;
            return (
              <View key={b.key} style={[styles.monthLabelCol, { width: colWidth }]}>
                <View style={[styles.dayPill, isCurrent && styles.dayPillCurrent]}>
                  <Text
                    style={[
                      styles.xLabel,
                      isCurrent && styles.xLabelOnPill,
                      !isCurrent && isSelected && styles.xLabelSelected,
                    ]}
                    numberOfLines={1}
                    maxFontSizeMultiplier={LABEL_MAX_SCALE}>
                    {b.index}
                  </Text>
                </View>
                <Text
                  style={[
                    styles.weekdayLabel,
                    b.weekday === 6 && styles.weekdaySat,
                    b.weekday === 0 && styles.weekdaySun,
                  ]}
                  numberOfLines={1}
                  maxFontSizeMultiplier={LABEL_MAX_SCALE}>
                  {t(WEEKDAY_SHORT_KEYS[b.weekday ?? 0])}
                </Text>
              </View>
            );
          })}
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  // ── 読み取り欄 ──
  readout: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: spacing.md,
    minHeight: 46,
    marginBottom: 14,
  },
  readoutLeft: { flexShrink: 1, gap: 2 },
  readoutCaption: {
    fontSize: 11,
    fontWeight: '600',
    color: color.muted,
  },
  readoutLabel: {
    fontSize: 14,
    fontWeight: '700',
    color: color.text,
  },
  readoutAmount: {
    flexShrink: 0,
    maxWidth: '60%',
    fontSize: 22,
    lineHeight: 28,
    fontWeight: '700',
    color: color.text,
    fontVariant: ['tabular-nums'],
  },
  readoutAmountSelected: { color: color.primaryDark },

  // ── グラフ本体 ──
  plotRow: { flexDirection: 'row' },
  plotArea: { flex: 1 },
  gridLayer: { position: 'absolute', left: 0, right: 0, top: 0 },
  gridLine: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: StyleSheet.hairlineWidth,
    backgroundColor: color.inputBorder,
    opacity: 0.6,
  },
  baseline: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 1,
    backgroundColor: color.inputBorder,
  },
  yAxis: { width: Y_AXIS_W },
  yLabel: {
    position: 'absolute',
    left: 6,
    right: 0,
    fontSize: 10,
    lineHeight: Y_LABEL_OFFSET * 2,
    fontWeight: '600',
    color: color.body,
    fontVariant: ['tabular-nums'],
  },

  barsRow: { flexDirection: 'row', alignItems: 'flex-end' },
  yearCol: { flex: 1, height: '100%', alignItems: 'center', justifyContent: 'flex-end' },
  monthCol: { height: '100%', alignItems: 'center', justifyContent: 'flex-end' },
  bar: {
    // 内訳は定義順（先頭が一番下）。地は白：部分の間の隙間から目盛り線が透けないようにする
    flexDirection: 'column-reverse',
    overflow: 'hidden',
    backgroundColor: color.card,
    borderTopLeftRadius: 6,
    borderTopRightRadius: 6,
    borderBottomLeftRadius: 2,
    borderBottomRightRadius: 2,
  },
  yearBar: { width: '58%', maxWidth: 20 },
  barDimmed: { opacity: 0.45 },

  labelsRow: { flexDirection: 'row', marginTop: LABELS_MARGIN_TOP },
  xLabel: {
    fontSize: 11,
    lineHeight: 15,
    fontWeight: '600',
    color: color.muted,
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  yearLabelCol: { flex: 1, alignItems: 'center' },
  xLabelSelected: { color: color.primaryDark, fontWeight: '800' },
  monthLabelCol: { alignItems: 'center', gap: 1 },
  dayPill: {
    minWidth: 22,
    paddingHorizontal: 3,
    borderRadius: 999,
    alignItems: 'center',
  },
  dayPillCurrent: { backgroundColor: color.primary },
  xLabelOnPill: { color: '#FFFFFF', fontWeight: '800' },
  weekdayLabel: {
    fontSize: 9.5,
    lineHeight: 13,
    fontWeight: '600',
    color: color.muted,
    textAlign: 'center',
  },
  weekdaySat: { color: color.saturdayBlue },
  weekdaySun: { color: color.sundayRed },

  legend: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 10, columnGap: spacing.md, rowGap: spacing.xs },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5, maxWidth: '100%' },
  legendMark: { width: 10, height: 10, borderRadius: 3 },
  legendText: { flexShrink: 1, fontSize: 11, lineHeight: 16, fontWeight: '600', color: color.body },

  hint: {
    marginTop: 10,
    fontSize: 11,
    lineHeight: 16,
    fontWeight: '500',
    color: color.muted,
  },
});
