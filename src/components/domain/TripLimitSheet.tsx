import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { ActionSheet, GhostButton, LineIcon, PrimaryButton, SecondaryButton } from '@/components/ui';
import { FREE_LIMITS } from '@/config/limits';
import { useT } from '@/i18n';
import { color } from '@/theme/tokens';

export interface TripLimitSheetProps {
  visible: boolean;
  onClose: () => void;
  onUpgrade: () => void;
  /** 今の記録中の旅行の名前（終了の確認に出す） */
  currentTripName?: string | null;
  /**
   * 今の旅行を終了して進める操作（新しい旅行を始める／この旅行に切り替える）。確認のあとで呼ぶ。
   * 未指定なら「今の旅行を終了」の選択肢を出さない（終了済み旅行の再開など）。
   */
  onEndCurrent?: () => void;
  /** 「今の旅行を終了」の選択肢の文言（例：今の旅行を終了して、新しい旅行を始める） */
  endCurrentLabel?: string;
  /** 終了の確認で押すボタンの文言（例：終了して新しい旅行を始める） */
  confirmEndLabel?: string;
}

/**
 * 無料版の「記録中の旅行は1件まで」シート。SaveLimitSheetと同じトーンで、責めずに選択肢を出す。
 * トリガーは旅行作成（trip-create.tsx）・旅行の切替（trip-list.tsx／settings.tsx）・終了済み旅行の再開（trip-edit.tsx）。
 *
 * 選択肢：今の旅行を終了して進める／Proで複数の旅行を管理／キャンセル。
 * 終了を選んだら、このシートの中で「終了するとFreeでは記録を追加できない・記録はいつでも見られる」を確認してから進める
 * （確認を別のAlertにしないのは、閉じかけのModalの上に出すと無言で失敗することがあるため）。ここはUI部品のみ。
 */
export function TripLimitSheet({
  visible,
  onClose,
  onUpgrade,
  currentTripName,
  onEndCurrent,
  endCurrentLabel: endCurrentLabelProp,
  confirmEndLabel: confirmEndLabelProp,
}: TripLimitSheetProps) {
  const t = useT();
  const [confirming, setConfirming] = useState(false);
  // 既定の文言は呼び出し側が渡さない時（undefined）だけ使う
  const endCurrentLabel = endCurrentLabelProp === undefined ? t('tripCreate.limit.endCurrent') : endCurrentLabelProp;
  const confirmEndLabel = confirmEndLabelProp === undefined ? t('tripLimit.confirmEnd.default') : confirmEndLabelProp;

  // どの経路で閉じても、次に開いた時は最初の選択肢から
  function close() {
    setConfirming(false);
    onClose();
  }
  function upgrade() {
    setConfirming(false);
    onUpgrade();
  }
  function endCurrent() {
    setConfirming(false);
    onEndCurrent?.();
  }

  if (confirming && onEndCurrent) {
    return (
      <ActionSheet visible={visible} onClose={close} scroll>
        <View style={styles.iconWrap}><LineIcon name={{ ios: 'archivebox', android: 'inventory_2', web: 'inventory_2' }} color={color.candidateStrong} size={24} /></View>
        <ThemedText style={styles.title}>{currentTripName ? t('tripLimit.confirm.title.named', { name: currentTripName }) : t('tripLimit.confirm.title.current')}</ThemedText>
        <ThemedText style={styles.body}>{t('tripLimit.confirm.body')}</ThemedText>
        <View style={styles.actions}>
          <PrimaryButton title={confirmEndLabel} onPress={endCurrent} />
          <GhostButton title={t('common.back')} onPress={() => setConfirming(false)} />
        </View>
      </ActionSheet>
    );
  }

  return (
    <ActionSheet visible={visible} onClose={close} scroll>
      <View style={styles.iconWrap}><LineIcon name={{ ios: 'suitcase', android: 'luggage', web: 'luggage' }} color={color.candidateStrong} size={24} /></View>
      {/* 「累積1件」ではなく「記録中（非アーカイブ）の旅行が1件」。終了した旅行は件数に関係なく残り、閲覧できる */}
      <ThemedText style={styles.title}>{t('tripLimit.title', { limit: FREE_LIMITS.trips })}</ThemedText>
      <ThemedText style={styles.body}>
        {onEndCurrent
          ? currentTripName
            ? t('tripLimit.body.endable.named', { name: currentTripName })
            : t('tripLimit.body.endable.current')
          : t('tripLimit.body.noEnd')}
      </ThemedText>

      <View style={styles.quota}>
        <ThemedText style={styles.quotaLabel}>{t('tripLimit.quota.label')}</ThemedText>
        <ThemedText style={styles.quotaValue}>{t('proFeatures.free.trips', { limit: FREE_LIMITS.trips })}</ThemedText>
      </View>

      <View style={styles.actions}>
        {onEndCurrent ? (
          <>
            <PrimaryButton title={endCurrentLabel} onPress={() => setConfirming(true)} />
            <SecondaryButton title={t('tripRecords.proCta')} onPress={upgrade} />
          </>
        ) : (
          <PrimaryButton title={t('tripRecords.proCta')} onPress={upgrade} />
        )}
        <GhostButton title={t('common.cancel')} onPress={close} />
      </View>
    </ActionSheet>
  );
}

const styles = StyleSheet.create({
  iconWrap: { alignSelf: 'center', width: 52, height: 52, borderRadius: 26, backgroundColor: color.candidateSoft, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  title: { fontSize: 17, fontWeight: '700', color: color.text, textAlign: 'center' },
  body: { fontSize: 13, fontWeight: '500', color: color.muted, textAlign: 'center', lineHeight: 20, marginTop: 6 },
  quota: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 8, rowGap: 2, marginTop: 16 },
  quotaLabel: { fontSize: 12.5, fontWeight: '600', color: color.body },
  quotaValue: { marginLeft: 'auto', fontSize: 13, fontWeight: '700', color: color.candidateStrong, fontVariant: ['tabular-nums'] },
  actions: { gap: 8, marginTop: 18 },
});
