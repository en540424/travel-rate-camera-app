import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useT } from '@/i18n';
import { color, radius, shadow, spacing } from '@/theme/tokens';

export interface ActionSheetProps {
  visible: boolean;
  onClose: () => void;
  children: ReactNode;
  /** 背面を暗くするか（既定: true） */
  dimmed?: boolean;
  /** 背面タップで閉じるか（既定: true） */
  closeOnBackdropPress?: boolean;
  /**
   * dismissアニメーションが完全に終わった後に呼ばれる（RN Modalの`onDismiss`をそのまま公開）。
   * **iOS専用**。閉じ切る前に別のnativeモーダル（ImagePicker等）をpresentすると
   * 競合して無言で失敗するため、その起動タイミングを取るために使う。
   */
  onDismiss?: () => void;
  /**
   * キーボードの高さだけシートを持ち上げる（入力欄のあるシート）。避ける部品は画面いっぱいの根に置く
   * （下端のシートの中に置くと、位置の計算が合わない）
   */
  avoidKeyboard?: boolean;
  style?: StyleProp<ViewStyle>;
  /** 中身が画面より高い時だけスクロールする（中に自分のスクロールを持たないシート） */
  scroll?: boolean;
}

/** ボトムシート（操作/確認/上限/OCR）。上端radius22・shadow.sheet・背面dim */
export function ActionSheet({
  visible,
  onClose,
  children,
  dimmed = true,
  closeOnBackdropPress = true,
  onDismiss,
  avoidKeyboard = false,
  style,
  scroll = false,
}: ActionSheetProps) {
  const insets = useSafeAreaInsets();
  const t = useT();
  const Root = avoidKeyboard ? KeyboardAvoidingView : View;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} onDismiss={onDismiss}>
      <Root style={styles.root} {...(avoidKeyboard ? { behavior: 'padding' as const } : null)}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('common.close')}
          // 閉じない背景は、「閉じる」ボタンとして読ませない
          accessible={closeOnBackdropPress}
          style={[StyleSheet.absoluteFill, dimmed && styles.backdropDimmed]}
          onPress={closeOnBackdropPress ? onClose : undefined}
        />
        {scroll ? (
          // 余白は中身の側に置く（外に置くと、主ボタンの影がスクロールの端で切れる）
          <View style={[styles.sheet, styles.sheetScroll, { marginTop: insets.top }, style]}>
            <ScrollView
              style={styles.scroll}
              contentContainerStyle={[styles.scrollContent, { paddingBottom: Math.max(insets.bottom, spacing.lg) }]}
              alwaysBounceVertical={false}
              keyboardShouldPersistTaps="handled">
              {children}
            </ScrollView>
          </View>
        ) : (
          <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, spacing.lg) }, style]}>
            {children}
          </View>
        )}
      </Root>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdropDimmed: {
    backgroundColor: 'rgba(17, 32, 30, 0.4)',
  },
  sheet: {
    backgroundColor: color.card,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    paddingTop: spacing.lg,
    paddingHorizontal: spacing.xl,
    ...shadow.sheet,
  },
  sheetScroll: {
    flexShrink: 1,
    paddingTop: 0,
    paddingHorizontal: 0,
  },
  scroll: {
    flexGrow: 0,
    flexShrink: 1,
  },
  scrollContent: {
    paddingTop: spacing.lg,
    paddingHorizontal: spacing.xl,
  },
});
