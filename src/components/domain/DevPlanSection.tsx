/**
 * 設定の「DEV版：プランの切り替え（検証用）」（2026-12-02 Human 承認）。DEV旅レートの開発の Build だけに出す
 * （`DEV_PLAN_SWITCH_ALLOWED`。本番・preview・TestFlight・正式版の Bundle ID の Build では何も描かない）。
 * 選べるのは「本物の契約（切り替えない）／Free／Pro／Pro+」。機能の制限だけが変わり、購入・復元・契約・「現在のプラン」は本物のまま
 */
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { SettingRow, SettingSection } from '@/components/ui';
import { STANDALONE_DEV } from '@/config/feature-flags';
import { useT } from '@/i18n';
import { DEV_PLAN_EMBEDDED_BUNDLE_ID, DEV_PLAN_SWITCH_ALLOWED, useDevPlanStore } from '@/lib/dev-plan-override';
import type { DevPlanOverride } from '@/lib/dev-plan-override-core';
import { tierLabel } from '@/lib/proplus/proplus-purchase-core';
import { color, settingIconColor } from '@/theme/tokens';

const OPTIONS: readonly DevPlanOverride[] = [null, 'free', 'pro', 'pro_plus'];

export function DevPlanSection() {
  const t = useT();
  const override = useDevPlanStore((s) => s.override);
  const setOverride = useDevPlanStore((s) => s.setOverride);
  if (!DEV_PLAN_SWITCH_ALLOWED) {
    // 開発の版で使えない時だけ理由を1行出す（DEV旅レートで出ない時の切り分け用。本番は __DEV__ も STANDALONE_DEV も false で何も描かない）
    if (!__DEV__ && !STANDALONE_DEV) return null;
    return <ThemedText style={styles.caption}>{t('devPlan.unavailable', { id: DEV_PLAN_EMBEDDED_BUNDLE_ID ?? '-' })}</ThemedText>;
  }
  const label = (o: DevPlanOverride) => (o == null ? t('devPlan.option.real') : t('devPlan.option.as', { plan: tierLabel(o, t) }));
  return (
    <View>
      <SettingSection title={t('devPlan.title')} iconRows>
        {OPTIONS.map((o) => (
          <SettingRow key={o ?? 'real'} label={label(o)} value={o === override ? '✓' : undefined} icon={{ name: { ios: 'star', android: 'workspace_premium', web: 'workspace_premium' }, background: settingIconColor.plan }} onPress={() => {
              // 選んでいる行をもう一度押しても読み直さない（再監査 n1）
              if (o !== override) void setOverride(o);
            }} />
        ))}
      </SettingSection>
      <ThemedText style={styles.current}>
        {override == null ? t('devPlan.current.real') : t('devPlan.current.simulated', { plan: tierLabel(override, t) })}
      </ThemedText>
      <ThemedText style={styles.caption}>{t('devPlan.caption')}</ThemedText>
      <ThemedText style={styles.caption}>{t('devPlan.bundle', { id: DEV_PLAN_EMBEDDED_BUNDLE_ID ?? '-' })}</ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  current: { fontSize: 13, fontWeight: '700', color: color.pro, marginTop: 6, paddingHorizontal: 4 },
  caption: { fontSize: 12, lineHeight: 17, color: color.muted, marginTop: 4, paddingHorizontal: 4 },
  notice: { fontSize: 12, lineHeight: 17, fontWeight: '600', color: color.pro, marginBottom: 8 },
});

/**
 * プランを選んで試している間の注意書き（旅行タブの Pro+ の区画・プラン画面・Pro の購入画面の上）。選んでいない・有効でない Build では null。
 * 購入画面は本物の契約を出すので、模擬の Pro・Pro+ でも「無料版」に見えることを取り違えないように（監査 S2）
 */
export function useDevPlanNoticeText(): string | null {
  const t = useT();
  const override = useDevPlanStore((s) => s.override);
  if (!DEV_PLAN_SWITCH_ALLOWED || override == null) return null;
  return `${t('devPlan.current.simulated', { plan: tierLabel(override, t) })} ${t('devPlan.purchaseNote')}`;
}

/** 上の注意書きを1行で出す（無ければ何も描かない） */
export function DevPlanNotice() {
  const text = useDevPlanNoticeText();
  if (text == null) return null;
  return <ThemedText style={styles.notice}>{text}</ThemedText>;
}

