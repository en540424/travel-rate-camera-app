/**
 * 3プランの比較表と Pro+ の機能一覧（Pro+ のプラン画面・Pro+ のホーム・Pro の画面で共通・2026-12-02 Pro+ の総点検）。
 * 機能の状態（使える／準備中／開発用の模擬）は `useProPlusFeatures`（`proPlusFeatures`）だけから作る。料金は出さない
 * （価格は StoreKit の値だけで、Pro+ のプラン画面の購入の欄が出す）。
 * `ProPlusPlanCallout` は Pro+ の入口が有効な Build（開発・Pro+ の検証用）だけに出る。本番（`SHOW_PRO_PLUS=false`）では何も描かない
 */
import { router, type Href } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { GhostButton } from '@/components/ui';
import { SHOW_PRO_PLUS } from '@/config/feature-flags';
import { useProPlusEntryVisible, useProPlusFeatures } from '@/hooks/use-proplus';
import { type TypedTranslator, useT } from '@/i18n';
import type { ComparisonRow, FeatureStatus, ProPlusFeature, ProPlusFeatureKey } from '@/lib/proplus/proplus-purchase-core';
import { internalHref } from '@/lib/proplus/screen-flow-core';
import { color, radius, shadow } from '@/theme/tokens';

/** 機能一覧の各行から開く画面（Pro+ のホーム用）。機能の鍵で引く */
export const PRO_PLUS_FEATURE_ROUTES: Readonly<Record<ProPlusFeatureKey, Href>> = {
  map: '/proplus/map',
  schedule: '/proplus/schedule',
  notes: '/proplus/notes',
  packing: { pathname: '/proplus/lists', params: { kind: 'packing' } },
  shopping: { pathname: '/proplus/lists', params: { kind: 'shopping' } },
  reminders: '/proplus/reminders',
  attachments: '/proplus/attachments',
  search: '/proplus/search',
  aiText: '/proplus/ai-translate',
  aiVoice: '/proplus/ai-translate',
};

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
        <ThemedText style={[styles.td, styles.th, styles.thPlus]}>Pro+</ThemedText>
      </View>
      {rows.map((row) => (
        <View key={row.label} style={styles.tr} accessible
          accessibilityLabel={compareRowLabel(t, row.label, [[t('proplusPlans.head.free'), row.free], ['Pro', row.pro], ['Pro+', row.proPlus]])}>
          <ThemedText style={[styles.td, styles.tdLabel]}>{row.label}</ThemedText>
          <ThemedText style={styles.td}>{row.free}</ThemedText>
          <ThemedText style={styles.td}>{row.pro}</ThemedText>
          <ThemedText style={[styles.td, styles.tdPlus]}>{row.proPlus}</ThemedText>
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

/** Pro+ の機能一覧。`routes` を渡すと各行を押してその画面を開ける（準備中の機能も、案内のある画面を開く） */
export function ProPlusFeatureList({ features, routes, hideAvailable = false }: {
  features: ProPlusFeature[]; routes?: Readonly<Record<ProPlusFeatureKey, Href>>;
  /** 契約の無い人には「利用可」を出さない（質問票 78-2）。「準備中」は出す */
  hideAvailable?: boolean;
}) {
  const t = useT();
  const statusLabel = useFeatureStatusLabel();
  return (
    <View style={styles.featureCard}>
      {features.map((f, i) => {
        const route = routes?.[f.key];
        const status = hideAvailable && f.status === 'available' ? null : statusLabel(f.status);
        const body = (
          <View style={styles.featureRow}>
            <View style={styles.featureText}>
              <ThemedText style={styles.featureTitle}>{f.label}</ThemedText>
              <ThemedText style={styles.featureSub}>{f.sub}</ThemedText>
            </View>
            {status !== null && <ThemedText style={[styles.badge, f.status !== 'available' && styles.badgePreparing]}>{status}</ThemedText>}
            {route != null && <ThemedText style={styles.chevron} accessibilityElementsHidden>›</ThemedText>}
          </View>
        );
        return (
          <View key={f.label}>
            {i > 0 && <View style={styles.sep} />}
            {route != null ? (
              <Pressable
                onPress={() => router.push(internalHref(route))}
                accessibilityRole="button"
                accessibilityLabel={status === null ? f.label : t('proplus.ui.listJoin', { a: f.label, b: status })}
                style={({ pressed }) => pressed && { opacity: 0.6 }}>
                {body}
              </Pressable>
            ) : (
              body
            )}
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
      <GhostButton title={t('proplusCallout.button')} tone="primary" onPress={() => router.push('/proplus/plans')} />
    </View>
  );
}

const styles = StyleSheet.create({
  table: { backgroundColor: color.card, borderRadius: radius.card, borderWidth: 1, borderColor: color.line, overflow: 'hidden', ...shadow.card },
  tr: { flexDirection: 'row', alignItems: 'center', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line2, paddingVertical: 10, paddingHorizontal: 10 },
  trHead: { borderTopWidth: 0, backgroundColor: color.bg },
  td: { flex: 1, fontSize: 12, color: color.body, textAlign: 'center' },
  tdLabel: { flex: 1.6, textAlign: 'left', fontWeight: '600', color: color.text },
  tdPlus: { fontWeight: '700', color: color.primaryDark },
  th: { fontWeight: '700', color: color.muted },
  thPlus: { color: color.primaryDark },
  featureCard: { backgroundColor: color.card, borderRadius: radius.card, borderWidth: 1, borderColor: color.line, overflow: 'hidden', ...shadow.card },
  featureRow: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14 },
  featureText: { flex: 1, gap: 2 },
  featureTitle: { fontSize: 15, fontWeight: '700', color: color.text },
  featureSub: { fontSize: 12.5, color: color.muted, lineHeight: 18 },
  badge: { fontSize: 11, fontWeight: '700', color: color.primaryDark, backgroundColor: color.primarySoft, borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 2, overflow: 'hidden' },
  badgePreparing: { color: color.muted, backgroundColor: color.bg },
  chevron: { fontSize: 18, color: color.faint, marginLeft: 2 },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: color.line2, marginLeft: 14 },
  callout: { gap: 10, marginTop: 4 },
  calloutTitle: { fontSize: 15, fontWeight: '700', color: color.text, paddingHorizontal: 4 },
  calloutBody: { fontSize: 12.5, fontWeight: '500', color: color.body, lineHeight: 19, paddingHorizontal: 4 },
});
