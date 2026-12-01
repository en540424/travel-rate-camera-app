/**
 * 金額欄のちらつき防止（`maxLength` とカーソルの位置）。判定は `utils/decimal-input.ts` の `amountInputMaxLength`（テストあり）。
 * TextInput に `{...guard}` で渡す。`onChangeText` の `acceptAmountTextChange` はそのまま残す（Web・Android の守り）
 */
import { useState } from 'react';
import type { NativeSyntheticEvent, TextInputSelectionChangeEventData } from 'react-native';

import { amountInputMaxLength, type DecimalSeparator } from '@/utils/decimal-input';

export function useAmountInputGuard(
  text: string,
  options: { decimalSeparator: DecimalSeparator | null; maxFractionDigits: number },
): {
  maxLength: number | undefined;
  onSelectionChange: (e: NativeSyntheticEvent<TextInputSelectionChangeEventData>) => void;
} {
  const [selection, setSelection] = useState<{ start: number; end: number } | null>(null);
  return {
    maxLength: amountInputMaxLength(text, selection, options),
    onSelectionChange: (e) => setSelection(e.nativeEvent.selection),
  };
}
