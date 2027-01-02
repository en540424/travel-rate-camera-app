import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { ActionSheet, GhostButton, LineIcon, PrimaryButton } from '@/components/ui';
import { FREE_LIMITS } from '@/config/limits';
import { useT } from '@/i18n';
import { color } from '@/theme/tokens';

export interface SaveLimitSheetProps {
  visible: boolean;
  onClose: () => void;
  onUpgrade: () => void;
  /** 現在の保存件数（既定は上限） */
  saved?: number;
  limit?: number;
}

/**
 * 保存上限シート（design 濃いタブ「保存上限」）。責めず「もっと使いたいならPro」。
 * 上限は「1つの旅行につき10件」（旅行ごと。端末全体ではない。2026-09-11 Human確定）。
 * 文言は「この旅行の件数」だと分かるようにし、全体上限と誤読させない。
 * ※トリガーは保存フロー側。ここはUI部品のみ（接続は保護領域につき別途）。
 */
export function SaveLimitSheet({ visible, onClose, onUpgrade, saved, limit = FREE_LIMITS.saves }: SaveLimitSheetProps) {
  const t = useT();
  const count = saved ?? limit;
  const ratio = Math.min(1, count / limit);
  return (
    <ActionSheet visible={visible} onClose={onClose} scroll>
      <View style={styles.iconWrap}><LineIcon name={{ ios: 'tray.full', android: 'inbox', web: 'inbox' }} color={color.candidateStrong} size={24} /></View>
      <ThemedText style={styles.title}>{t('saveLimit.title')}</ThemedText>
      <ThemedText style={styles.body}>{t('saveLimit.body', { limit })}</ThemedText>

      <View style={styles.quota}>
        <ThemedText style={styles.quotaLabel}>{t('saveLimit.quota.label')}</ThemedText>
        <ThemedText style={styles.quotaValue}>{t('saveLimit.quota.value', { count, limit })}</ThemedText>
      </View>
      <View style={styles.barTrack}>
        <View style={[styles.barFill, { width: `${ratio * 100}%` }]} />
      </View>

      <View style={styles.actions}>
        <PrimaryButton title={t('saveLimit.upgrade')} onPress={onUpgrade} />
        <GhostButton title={t('plan.later')} onPress={onClose} />
      </View>
    </ActionSheet>
  );
}

const styles = StyleSheet.create({
  iconWrap: { alignSelf: 'center', width: 52, height: 52, borderRadius: 26, backgroundColor: color.candidateSoft, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  title: { fontSize: 17, fontWeight: '700', color: color.text, textAlign: 'center' },
  body: { fontSize: 13, fontWeight: '500', color: color.muted, textAlign: 'center', lineHeight: 20, marginTop: 6 },
  quota: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 16 },
  quotaLabel: { fontSize: 12.5, fontWeight: '600', color: color.body },
  quotaValue: { fontSize: 13, fontWeight: '700', color: color.candidateStrong, fontVariant: ['tabular-nums'] },
  barTrack: { height: 8, borderRadius: 4, backgroundColor: color.line2, marginTop: 6, overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: 4, backgroundColor: color.candidate },
  actions: { gap: 8, marginTop: 18 },
});
