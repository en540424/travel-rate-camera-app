import { useState } from 'react';
import {
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';

import { useAnnounce } from '@/hooks/use-announce';
import { color, radius, spacing, typography } from '@/theme/tokens';

export interface FormInputProps extends Omit<TextInputProps, 'style' | 'value' | 'onChangeText'> {
  label?: string;
  value: string;
  onChangeText: (text: string) => void;
  /** 入力欄右側の単位表示（例: "円" "$"） */
  suffix?: string;
  /** フィールド単位のエラー文言。指定時は枠をdangerにし、下に文言を表示 */
  error?: string;
  containerStyle?: StyleProp<ViewStyle>;
  inputStyle?: StyleProp<TextStyle>;
  /** 欄へ入力の位置を移すための参照（要る画面だけ） */
  inputRef?: { current: { focus(): void } | null };
  /** 読むだけの形（枠と地を外して文字だけ。書けない・長い値は折り返す・空は「—」）。欄は畳まないので、外せば同じ値のまま書ける */
  plain?: boolean;
}

/**
 * 入力欄（金額/名称）。フォーカス枠＝primary。金額はnumeric（tabular-nums）を付与
 *
 * 1行の欄には `lineHeight` を当てない（2026-12-02 DEV旅レートの実機・場所の名前の欄）。
 * iOS は `lineHeight` があると文字に行の高さの差の半分だけベースラインのずらしを付ける（RN 0.85 Fabric
 * `RCTAttributedTextUtils.mm` の `RCTApplyBaselineOffset`）。日本語の変換を確定した直後は、UIKit が持つ文字の属性と
 * RN が付けた属性が食い違い、入力中の1行の欄で文字が下へずれて見切れていた（もう1文字打つ・欄を離れると直る）。
 * 1行の欄は欄の高さ（minHeight・alignItems）で縦の位置を決めるので、`lineHeight` が無くても見た目は変わらない。
 * 複数行の欄（メモ・AI 翻訳）は行の間隔のため今までどおり `lineHeight` を当てる
 */
export function FormInput({
  label,
  value,
  onChangeText,
  suffix,
  error,
  containerStyle,
  inputStyle,
  keyboardType,
  multiline,
  onFocus,
  onBlur,
  accessibilityLabel,
  inputRef,
  plain = false,
  ...rest
}: FormInputProps) {
  const [focused, setFocused] = useState(false);
  useAnnounce(error, { onAppear: true });

  const isNumeric = keyboardType === 'numeric' || keyboardType === 'decimal-pad' || keyboardType === 'number-pad';
  const borderColor = error != null ? color.danger : focused ? color.primary : color.inputBorder;

  return (
    <View style={[styles.container, containerStyle]}>
      {label != null && <Text style={styles.label}>{label}</Text>}
      <View style={[styles.field, { borderColor }, plain && styles.fieldPlain]}>
        <TextInput
          ref={(node) => {
            if (inputRef) inputRef.current = node;
          }}
          value={value}
          onChangeText={onChangeText}
          keyboardType={keyboardType}
          multiline={multiline}
          placeholderTextColor={color.faint2}
          style={[styles.input, multiline && styles.inputMultiline, isNumeric && styles.inputNumeric, inputStyle]}
          onFocus={(e) => {
            setFocused(true);
            onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            onBlur?.(e);
          }}
          {...rest}
          {...(plain ? { value: value === '' ? '—' : value, editable: false, multiline: true, placeholder: undefined } : null)}
          accessibilityLabel={accessibilityLabel ?? label}
        />
        {suffix != null && <Text style={styles.suffix}>{suffix}</Text>}
      </View>
      {error != null && <Text style={styles.errorText}>{error}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: spacing.xs,
  },
  label: {
    ...typography.label,
    color: color.muted,
  },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 50,
    borderWidth: 1.5,
    borderColor: color.inputBorder,
    borderRadius: radius.button,
    backgroundColor: color.card,
    paddingHorizontal: spacing.md,
  },
  fieldPlain: {
    minHeight: 0,
    borderWidth: 0,
    backgroundColor: 'transparent',
    paddingHorizontal: 0,
  },
  // 1行の欄は lineHeight を持たない（上の説明）。文字の大きさ・太さは typography.bodyLg と同じ
  input: {
    flex: 1,
    fontSize: typography.bodyLg.fontSize,
    fontWeight: typography.bodyLg.fontWeight,
    color: color.text,
    paddingVertical: spacing.sm,
  },
  inputMultiline: {
    lineHeight: typography.bodyLg.lineHeight,
  },
  inputNumeric: {
    fontVariant: ['tabular-nums'],
  },
  suffix: {
    ...typography.body,
    color: color.muted,
    marginLeft: spacing.xs,
  },
  errorText: {
    ...typography.caption,
    color: color.danger,
  },
});
