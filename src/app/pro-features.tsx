import { Redirect, router } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';

import { compareRowLabel, ProPlusPlanCallout } from '@/components/proplus/plan-compare';
import { ThemedText } from '@/components/themed-text';
import { GhostButton, PrimaryButton } from '@/components/ui';
import { SHOW_PRO } from '@/config/feature-flags';
import { FREE_LIMITS } from '@/config/limits';
import { usePlanTier } from '@/hooks/use-purchases';
import { type MessageKey, type Params, useT } from '@/i18n';
import { color, radius, shadow } from '@/theme/tokens';

/** 比較表の1つのセル。文言は辞書のキー（数は補間。FREE_LIMITS の値をそのまま渡す）。`literal` は記号だけの値 */
type CompareCell = { key: MessageKey; params?: Params } | { literal: string };

interface CompareRow {
  labelKey: MessageKey;
  free: CompareCell;
  pro: CompareCell;
}

const ROWS: CompareRow[] = [
  // 保存上限は「1つの旅行につき」、旅行数は「記録中にできる件数」（終了した旅行は何件でも残り閲覧できる）。全体上限と誤読させない
  { labelKey: 'proFeatures.row.saves', free: { key: 'proFeatures.free.saves', params: { limit: FREE_LIMITS.saves } }, pro: { key: 'plan.value.unlimited' } },
  { labelKey: 'proFeatures.row.activeTrips', free: { key: 'proFeatures.free.trips', params: { limit: FREE_LIMITS.trips } }, pro: { key: 'plan.value.unlimited' } },
  // カテゴリーは「保存はFreeでもできる／絞り込みと分析はPro」という切り分けを表に出す
  { labelKey: 'proFeatures.row.categorySave', free: { literal: '○' }, pro: { literal: '○' } },
  { labelKey: 'plan.feature.categoryFilter', free: { literal: '—' }, pro: { literal: '○' } },
  { labelKey: 'plan.feature.categoryAnalysis', free: { literal: '—' }, pro: { literal: '○' } },
  { labelKey: 'plan.feature.csv', free: { literal: '—' }, pro: { literal: '○' } },
];

export default function ProFeaturesScreen() {
  const t = useT();
  const cell = (c: CompareCell) => ('literal' in c ? c.literal : t(c.key, c.params));
  // Hooksは早期returnより前に呼ぶ
  const planTier = usePlanTier();
  // SHOW_PRO が false の間は、ルート直接アクセスでも購入画面へ進めないようガードする（P0-02）
  if (!SHOW_PRO) {
    return <Redirect href="/settings" />;
  }
  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <ThemedText style={styles.lead}>{t('proFeatures.lead')}</ThemedText>

        {/* 比較表 */}
        <View style={styles.table}>
          <View style={styles.headRow}>
            <ThemedText style={[styles.headCell, styles.headFeature]}>{t('proFeatures.head.feature')}</ThemedText>
            <ThemedText style={[styles.headCell, styles.colFree]}>{t('proFeatures.head.free')}</ThemedText>
            <View style={[styles.colPro, styles.colProHead]}>
              <ThemedText style={[styles.headCell, styles.headPro]}>Pro</ThemedText>
            </View>
          </View>
          {ROWS.map((r, i) => (
            <View key={r.labelKey} style={[styles.row, i % 2 === 1 && styles.rowAlt]} accessible
              accessibilityLabel={compareRowLabel(t, t(r.labelKey), [[t('proFeatures.head.free'), cell(r.free)], ['Pro', cell(r.pro)]])}>
              <ThemedText style={styles.featureCell}>{t(r.labelKey)}</ThemedText>
              <ThemedText style={[styles.valueCell, styles.colFree]}>{cell(r.free)}</ThemedText>
              <View style={[styles.colPro, styles.colProRow]}>
                <ThemedText style={[styles.valueCell, styles.valuePro]}>{cell(r.pro)}</ThemedText>
              </View>
            </View>
          ))}
        </View>

        {/* 比較表と矛盾させない：CSV書き出し・カテゴリー分析は今回のProに含まれる。
            含まれないのはクラウド機能（高性能OCR等）だけ。PDF出力は未実装なのでここに書かない。 */}
        <ThemedText style={styles.scopeNote}>
          {t('plan.scopeNote')}
        </ThemedText>

        <View style={styles.actions}>
          {/* 契約がある人（この画面を開いたまま契約が付いた時）には、Pro の購入でなく現在のプランを見せる */}
          <PrimaryButton title={t('plan.viewPlans')} onPress={() => router.push(planTier === 'free' ? '/purchase-confirm' : '/pro')} />
          <GhostButton title={t('proFeatures.introLink')} onPress={() => router.push('/pro')} />
        </View>

        {/* Free・Pro・Pro+ の違い（Pro+ の入口が有効な Build だけ。本番は何も描かない・2026-12-02）。本物の契約が Pro+ の人には出さない */}
        {planTier !== 'pro_plus' && <ProPlusPlanCallout />}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bgScreen },
  scroll: {
    paddingHorizontal: 18,
    paddingTop: 18,
    paddingBottom: 60,
    gap: 16,
    maxWidth: 480,
    width: '100%',
    alignSelf: 'center',
  },
  lead: { fontSize: 13, fontWeight: '700', color: color.muted, letterSpacing: 0.3, paddingHorizontal: 4 },
  table: {
    backgroundColor: color.card,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: color.line,
    overflow: 'hidden',
    ...shadow.card,
  },
  headRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: color.bg,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  headCell: { fontSize: 12.5, fontWeight: '700', color: color.muted, textAlign: 'center' },
  headFeature: { flex: 1.4, textAlign: 'left' },
  headPro: { color: color.candidateTextOnSoft },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 13,
    paddingHorizontal: 14,
  },
  rowAlt: { backgroundColor: color.bgScreen },
  featureCell: { flex: 1.4, fontSize: 14, fontWeight: '600', color: color.text },
  valueCell: { fontSize: 13.5, fontWeight: '600', color: color.body, textAlign: 'center' },
  colFree: { flex: 1 },
  // 列の地が行の上下と右の余白（`headRow`・`row`）まで届くようにして、縦につなげる。`flexBasis` は右へ広げた分で、字は地の真ん中に置く
  colPro: { flexGrow: 1, flexShrink: 1, flexBasis: 14, alignSelf: 'stretch', justifyContent: 'center', marginRight: -14, paddingHorizontal: 4, backgroundColor: color.proSoft },
  colProHead: { marginVertical: -12, paddingVertical: 12 },
  colProRow: { marginVertical: -13, paddingVertical: 13 },
  valuePro: { color: color.candidateTextOnSoft, fontWeight: '700' },
  scopeNote: { fontSize: 12, fontWeight: '500', color: color.muted, paddingHorizontal: 4, lineHeight: 18 },
  actions: { gap: 10, marginTop: 2 },
});
