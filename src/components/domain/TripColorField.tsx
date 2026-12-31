import { SymbolView } from 'expo-symbols';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { TRIP_COLOR_IDS, tripColorLabelKey, type TripColorId } from '@/config/trip-colors';
import { useT } from '@/i18n';
import { color, onTripBase, tripPalette } from '@/theme/tokens';

export interface TripColorFieldProps {
  value: TripColorId;
  onChange: (id: TripColorId) => void;
  disabled?: boolean;
}

/** 旅行の色を選ぶ欄（旅行を作る・編集） */
export function TripColorField({ value, onChange, disabled = false }: TripColorFieldProps) {
  const t = useT();
  const large = useWindowDimensions().fontScale >= 1.35;
  const columns = large ? 2 : 3;
  const rows: TripColorId[][] = [];
  for (let i = 0; i < TRIP_COLOR_IDS.length; i += columns) rows.push(TRIP_COLOR_IDS.slice(i, i + columns));

  return (
    <View style={styles.field}>
      <ThemedText style={styles.label}>{t('trip.color.label')}</ThemedText>
      <View style={styles.rows} accessibilityRole="radiogroup" accessibilityLabel={t('trip.color.label')}>
        {rows.map((row) => (
          <View key={row[0]} style={styles.row}>
            {row.map((id) => {
              const checked = id === value;
              const name = t(tripColorLabelKey(id));
              const { base } = tripPalette[id];
              return (
                <Pressable
                  key={id}
                  style={({ pressed }) => [styles.option, pressed && styles.pressed, disabled && styles.disabled]}
                  onPress={() => onChange(id)}
                  disabled={disabled}
                  accessibilityRole="radio"
                  accessibilityState={{ checked, disabled }}
                  accessibilityLabel={name}>
                  <View style={[styles.ring, checked && { borderColor: base }]}>
                    <View style={[styles.dot, { backgroundColor: base }]}>
                      {checked && (
                        <SymbolView name={{ ios: 'checkmark', android: 'check', web: 'check' }} tintColor={onTripBase.text} size={18} />
                      )}
                    </View>
                  </View>
                  {/* 大きい文字では行数を絞らない（名前が切れるため） */}
                  <ThemedText style={[styles.name, checked && styles.nameChecked]} numberOfLines={large ? undefined : 2}>
                    {name}
                  </ThemedText>
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: 8 },
  label: { fontSize: 13, fontWeight: '700', color: color.body },
  rows: { gap: 8 },
  row: { flexDirection: 'row', gap: 8 },
  option: { flex: 1, minWidth: 0, minHeight: 44, alignItems: 'center', paddingVertical: 4, gap: 4 },
  // 輪の枠は未選択でも透明で残す（選んでも位置がずれない）
  ring: { width: 42, height: 42, borderRadius: 21, borderWidth: 2, borderColor: 'transparent', alignItems: 'center', justifyContent: 'center' },
  dot: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  name: { alignSelf: 'stretch', textAlign: 'center', fontSize: 12, lineHeight: 17, fontWeight: '500', color: color.body },
  nameChecked: { fontWeight: '800', color: color.text },
  pressed: { opacity: 0.85 },
  disabled: { opacity: 0.5 },
});
