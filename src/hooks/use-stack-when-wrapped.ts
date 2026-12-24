import { useState } from 'react';
import { useWindowDimensions, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';

import { typography } from '@/theme/tokens';

/**
 * 横並びのボタン：どれかの題が 1 行に入らない時だけ縦に積む（入る時は横並びのまま）。
 * 題・画面の幅・文字の大きさが変わると、横並びに戻してから測り直す。
 */
export function useStackWhenWrapped(titles: string[]) {
  const { width, fontScale } = useWindowDimensions();
  const key = `${titles.join('|')}|${width}|${fontScale}`;
  const [stackedKey, setStackedKey] = useState<string | null>(null);
  const stacked = stackedKey === key;
  return {
    rowStyle: stacked ? ({ flexDirection: 'column' } as const) : ({ alignItems: 'flex-start' } as const),
    /** 縦に積んだ時は、横並び用の指定（`flex: 1`）を外す（縦では高さがつぶれる） */
    buttonStyle: (style: StyleProp<ViewStyle>) => (stacked ? undefined : style),
    onTitleLayout: (e: LayoutChangeEvent) => {
      // 題の字の大きさの 2 倍より高ければ 2 行になっている
      if (!stacked && e.nativeEvent.layout.height > typography.title.fontSize * fontScale * 2) setStackedKey(key);
    },
  };
}
