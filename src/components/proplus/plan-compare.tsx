/**
 * 3プランの比較表と Pro+ の機能一覧（Pro+ のプラン画面・Pro の画面で共通・2026-12-02 Pro+ の総点検）。
 * 機能の状態（使える／準備中／開発用の模擬）は `useProPlusFeatures`（`proPlusFeatures`）だけから作る。料金は出さない
 * （価格は StoreKit の値だけで、Pro+ のプラン画面の購入の欄が出す）。
 * `ProPlusPlanCallout` は Pro+ の入口が有効な Build（開発・Pro+ の検証用）だけに出る。本番（`SHOW_PRO_PLUS=false`）では何も描かない
 */
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { FeatureTile } from '@/components/domain/FeatureHead';
import type { FeatureId } from '@/components/domain/feature-icons';
import { ThemedText } from '@/components/themed-text';
import { GhostButton } from '@/components/ui';
import { SHOW_PRO_PLUS } from '@/config/feature-flags';
import { useProPlusEntryVisible, useProPlusFeatures } from '@/hooks/use-proplus';
import { type TypedTranslator, useT } from '@/i18n';
import type { ComparisonRow, FeatureStatus, ProPlusFeature, ProPlusFeatureKey } from '@/lib/proplus/proplus-purchase-core';
import { color, radius, shadow } from '@/theme/tokens';

/** 比較の表の 1 行を、読み上げで「項目・列名 値・…」の 1 文にする。記号（○・—）は言葉にする */
export function compareRowLabel(t: TypedTranslator, label: string, cells: readonly (readonly [column: string, value: string])[]): string {
  const spoken = (value: string) => (value === '○' ? t('plan.value.available') : value === '—' ? t('plan.value.unavailable') : value);
  return cells.reduce((acc, [column, value]) => t('proplus.ui.listJoin', { a: acc, b: `${column} ${spoken(value)}` }), label);
}

export function PlanComparisonTable({ rows }: { rows: ComparisonRow[] }) {
  const t = useT();
  return (
    <View style={styles.table}>
      <View style={[styles.tr, styles.trHead]}>
        <ThemedText style={[styles.td, styles.tdLabel, styles.th]}> </ThemedText>
        <ThemedText style={[styles.td, styles.th]}>{t('proplusPlans.head.free')}</ThemedText>
        <ThemedText style={[styles.td, styles.th]}>Pro</ThemedText>
        <View style={styles.colPlus}>
          <ThemedText style={[styles.cell, styles.th, styles.thPlus]}>Pro+</ThemedText>
        </View>
      </View>
      {rows.map((row) => (
        <View key={row.label} style={styles.tr} accessible
          accessibilityLabel={compareRowLabel(t, row.label, [[t('proplusPlans.head.free'), row.free], ['Pro', row.pro], ['Pro+', row.proPlus]])}>
          <ThemedText style={[styles.td, styles.tdLabel]}>{row.label}</ThemedText>
          <ThemedText style={styles.td}>{row.free}</ThemedText>
          <ThemedText style={styles.td}>{row.pro}</ThemedText>
          <View style={styles.colPlus}>
            <ThemedText style={[styles.cell, styles.tdPlus]}>{row.proPlus}</ThemedText>
          </View>
        </View>
      ))}
    </View>
  );
}

/** 状態の表示名（使える・準備中・開発用の模擬） */
export function useFeatureStatusLabel(): (status: FeatureStatus) => string {
  const t = useT();
  return (status) =>
    status === 'available' ? t('plan.value.available') : status === 'devMock' ? t('proplusPlans.badge.devMock') : t('proplusPlans.badge.preparing');
}

/** 行の頭の四角。決めた色が無い機能（横断検索）は null */
const FEATURE_TILE: Record<ProPlusFeatureKey, FeatureId | null> = {
  map: 'map',
  schedule: 'schedule',
  notes: 'note',
  packing: 'packing',
  shopping: 'shopping',
  reminders: 'reminder',
  attachments: 'attachment',
  search: null,
  aiText: 'translation',
  aiVoice: 'translation',
};

/** Pro+ の機能一覧（行は押せない。Pro+ のプランの画面が出す） */
export function ProPlusFeatureList({ features }: { features: ProPlusFeature[] }) {
  const statusLabel = useFeatureStatusLabel();
  return (
    <View style={styles.featureCard}>
      {features.map((f, i) => {
        const tile = FEATURE_TILE[f.key];
        return (
          <View key={f.label}>
            {i > 0 && <View style={styles.sep} />}
            <View style={styles.featureRow}>
              {tile ? <FeatureTile feature={tile} /> : <View style={styles.tileSpace} />}
              <View style={styles.featureText}>
                <ThemedText style={styles.featureTitle}>{f.label}</ThemedText>
                <ThemedText style={styles.featureSub}>{f.sub}</ThemedText>
              </View>
              <ThemedText style={[styles.badge, f.status !== 'available' && styles.badgePreparing]}>{statusLabel(f.status)}</ThemedText>
            </View>
          </View>
        );
      })}
    </View>
  );
}

/**
 * Pro の画面（購入の案内・Pro の内容・Free と Pro の違い）に出す「Free・Pro・Pro+ の違い」。Pro+ の入口が有効な Build だけ。
 * Pro の購入の処理・ボタンには触れない（ここから Pro+ のプラン画面へ移るだけ）
 */
export function ProPlusPlanCallout() {
  const t = useT();
  const visible = useProPlusEntryVisible();
  const { comparison, hasPreparing } = useProPlusFeatures();
  if (!visible) return null;
  return (
    <View style={styles.callout}>
      <ThemedText style={styles.calloutTitle}>{t('proplusCallout.title')}</ThemedText>
      <ThemedText style={styles.calloutBody}>{t(hasPreparing ? 'proplusCallout.body' : 'proplusCallout.bodyAllAvailable')}</ThemedText>
      {/* 公開前の間だけ（本番で Pro+ を出したら消える＝固定の「開発中」の文を出し続けない・監査 nit） */}
      {!SHOW_PRO_PLUS && <ThemedText style={styles.calloutBody}>{t('proplusCallout.devNote')}</ThemedText>}
      <PlanComparisonTable rows={comparison} />
      <GhostButton title={t('proplusCallout.button')} tone="primary" onPress={() => router.push('/pro')} />
    </View>
  );
}

const styles = StyleSheet.create({
  table: { backgroundColor: color.card, borderRadius: radius.card, borderWidth: 1, borderColor: color.line, overflow: 'hidden', ...shadow.card },
  tr: { flexDirection: 'row', alignItems: 'center', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line2, paddingVertical: 10, paddingHorizontal: 10 },
  trHead: { borderTopWidth: 0, backgroundColor: color.bg },
  td: { flex: 1, fontSize: 12, color: color.body, textAlign: 'center' },
  tdLabel: { flex: 1.6, textAlign: 'left', fontWeight: '600', color: color.text },
  // 列の地が行の上下と右の余白まで届くようにして、縦につなげる（区切り線は行の側に残る）。`flexBasis` は右へ広げた分で、字は地の真ん中に置く
  colPlus: { flexGrow: 1, flexShrink: 1, flexBasis: 10, alignSelf: 'stretch', justifyContent: 'center', marginVertical: -10, paddingVertical: 10, marginRight: -10, paddingHorizontal: 2, backgroundColor: color.proSoft },
  // 列の箱の中の字。`td` の `flex` は縦の並びでは高さを潰すので付けない
  cell: { fontSize: 12, textAlign: 'center' },
  tdPlus: { fontWeight: '700', color: color.candidateTextOnSoft },
  th: { fontWeight: '700', color: color.muted },
  thPlus: { color: color.candidateTextOnSoft },
  featureCard: { backgroundColor: color.card, borderRadius: radius.card, borderWidth: 1, borderColor: color.line, overflow: 'hidden', ...shadow.card },
  // 幅が狭い・字が大きい時は、札を次の行へ送る（四角の分だけ題の幅が狭くなるため）
  featureRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10, padding: 14 },
  tileSpace: { width: 32 },
  featureText: { flexGrow: 1, flexShrink: 1, flexBasis: 100, gap: 2 },
  featureTitle: { fontSize: 15, fontWeight: '700', color: color.text },
  featureSub: { fontSize: 12.5, color: color.muted, lineHeight: 18 },
  badge: { marginLeft: 'auto', fontSize: 11, fontWeight: '700', color: color.primaryDark, backgroundColor: color.primarySoft, borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 2, overflow: 'hidden' },
  badgePreparing: { color: color.muted, backgroundColor: color.bg },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: color.line2, marginLeft: 14 },
  callout: { gap: 10, marginTop: 4 },
  calloutTitle: { fontSize: 15, fontWeight: '700', color: color.text, paddingHorizontal: 4 },
  calloutBody: { fontSize: 12.5, fontWeight: '500', color: color.body, lineHeight: 19, paddingHorizontal: 4 },
});
