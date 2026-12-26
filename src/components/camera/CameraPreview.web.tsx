// Web用 カメラプレビューモック（明示的 .web.tsx — Metro が .native.tsx より優先採用する）
// OCR・カメラ処理は一切実行しない。金額入力・換算は index.tsx の inputCard で行う。
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import type { CurrencyCode } from '@/constants/currencies';
import { useT } from '@/i18n';
import type { LocalLanguageChoice } from '@/lib/trip-local-language-core';
import type { TranslationPlan } from '@/lib/translation-plan-core';
import type { ShownConversion } from '@/utils/conversion-display-core';

export interface CameraPreviewProps {
  currency: CurrencyCode;
  rate: number;
  remainingIfSaved?: number | null;
  amountText?: string;
  onAmountChange?: (text: string) => void;
  onOcrResult?: (rawText: string | null) => void;
  onPhotoCapture?: (uri: string) => void;
  /** native版でのみ使用（カメラsessionを画面フォーカス中だけ動かす）。この版では無視する */
  active?: boolean;
  /** native版（iOS）でのみ使用するスマートカメラ設定。この版では無視する */
  smartCamera?: {
    plan: TranslationPlan | null;
    supported: readonly string[] | null;
    targetLanguage: string | null;
    unsupportedTarget: string | null;
    fallbackFrom: string | null;
    localLanguage: LocalLanguageChoice | null;
    onChooseLocalLanguage: (code: string) => void;
    enabled: boolean;
    onToggle: () => void;
    conversion: ShownConversion | null;
  } | null;
}

export function CameraPreview(_props: CameraPreviewProps) {
  const t = useT();
  return (
    <View style={styles.feed}>
      {/* ビューファインダー四隅 */}
      <View style={[styles.corner, styles.cornerTL]} />
      <View style={[styles.corner, styles.cornerTR]} />
      <View style={[styles.corner, styles.cornerBL]} />
      <View style={[styles.corner, styles.cornerBR]} />

      {/* スキャン案内文 */}
      <View style={styles.scanHint}>
        <ThemedText style={styles.scanHintText}>{t('camera.scanHint')}</ThemedText>
        <ThemedText style={styles.webNote}>{t('camera.webNote')}</ThemedText>
      </View>
    </View>
  );
}

const CORNER = 22;
const CORNER_W = 2;
const CORNER_C = 'rgba(255,255,255,0.75)';

const styles = StyleSheet.create({
  feed: {
    backgroundColor: '#0A0A0C',
    width: '100%',
    height: 268,
    position: 'relative',
  },

  corner: { position: 'absolute', width: CORNER, height: CORNER },
  cornerTL: {
    top: 12, left: 12,
    borderTopWidth: CORNER_W, borderLeftWidth: CORNER_W,
    borderColor: CORNER_C, borderTopLeftRadius: 3,
  },
  cornerTR: {
    top: 12, right: 12,
    borderTopWidth: CORNER_W, borderRightWidth: CORNER_W,
    borderColor: CORNER_C, borderTopRightRadius: 3,
  },
  cornerBL: {
    bottom: 12, left: 12,
    borderBottomWidth: CORNER_W, borderLeftWidth: CORNER_W,
    borderColor: CORNER_C, borderBottomLeftRadius: 3,
  },
  cornerBR: {
    bottom: 12, right: 12,
    borderBottomWidth: CORNER_W, borderRightWidth: CORNER_W,
    borderColor: CORNER_C, borderBottomRightRadius: 3,
  },

  scanHint: {
    ...StyleSheet.absoluteFill,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
  },
  scanHintText: {
    fontSize: 12,
    fontWeight: '600',
    color: 'rgba(255,255,255,0.45)',
    letterSpacing: 0.4,
  },
  webNote: {
    fontSize: 11,
    color: 'rgba(255,255,255,0.25)',
    fontWeight: '500',
  },
});
