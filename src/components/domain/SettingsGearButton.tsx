/**
 * 右上の歯車（UX-02 U7a）。設定は下タブの外の画面。置くのは記録の 3 つの面（`RecordsHeader`）と旅行タブだけ。
 */
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { type StyleProp, StyleSheet, TouchableOpacity, type ViewStyle } from 'react-native';

import { useT } from '@/i18n';
import { color } from '@/theme/tokens';

export function SettingsGearButton({ tint = color.text, boxStyle }: { tint?: string; boxStyle?: StyleProp<ViewStyle> } = {}) {
  const t = useT();
  return (
    <TouchableOpacity
      style={boxStyle === undefined ? styles.button : [styles.button, boxStyle]}
      // `navigate`：続けて速く押しても、設定は 2 枚にならない
      onPress={() => router.navigate('/settings')}
      accessibilityRole="button"
      accessibilityLabel={t('settings.title')}
      activeOpacity={0.6}>
      <SymbolView name={{ ios: 'gearshape', android: 'settings', web: 'settings' }} tintColor={tint} size={24} />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  button: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
});
