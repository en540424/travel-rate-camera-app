/**
 * 旅行の作成・編集の「行く国・地域（なくてもよい）」の欄と、複数を選ぶ画面（PP-01・H-PP02）。見た目は通貨の選択の画面に合わせる。
 * 通貨からの推測は「候補」として上に出すだけで、勝手には入れない。ここは何も保存しない（呼ぶ側が旅行の保存の後に書く）。
 */
import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { getSourceT, useT } from '@/i18n';
import { MAX_TRIP_REGIONS, REGION_CODES, regionNameKey, searchRegions, suggestedRegions, type RegionCode } from '@/lib/trip-regions-core';
import { color, radius } from '@/theme/tokens';

export function TripRegionsField({ codes, currency, loaded, failed, onChange }: {
  codes: readonly RegionCode[];
  currency: string;
  /** 偽の間（読み込み中・読めない）は選べない（空で上書きしない） */
  loaded: boolean;
  failed?: boolean;
  onChange: (codes: RegionCode[]) => void;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const source = getSourceT();
  const name = (code: RegionCode) => t(regionNameKey(code));
  const full = codes.length >= MAX_TRIP_REGIONS;

  const toggle = (code: RegionCode) => {
    if (codes.includes(code)) onChange(codes.filter((c) => c !== code));
    else if (!full) onChange([...codes, code]);
  };
  const close = () => {
    setOpen(false);
    setQuery('');
  };

  const rows = (list: readonly RegionCode[]) => list.map((code, i) => {
    const selected = codes.includes(code);
    const disabled = !selected && full;
    return (
      <View key={code}>
        {i > 0 && <View style={styles.sep} />}
        <Pressable
          onPress={() => toggle(code)}
          disabled={disabled}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: selected, disabled }}
          style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
          <ThemedText style={[styles.name, disabled && styles.nameDisabled]}>{name(code)}</ThemedText>
          {selected && <ThemedText style={styles.check}>✓</ThemedText>}
        </Pressable>
      </View>
    );
  });
  const section = (label: string, list: readonly RegionCode[]) => (
    <>
      <ThemedText style={styles.sectionLabel}>{label}</ThemedText>
      <View style={styles.card}>{rows(list)}</View>
    </>
  );

  const searching = query.trim() !== '';
  const results = searching ? searchRegions(query, [name, (code) => source(regionNameKey(code))]) : [];
  const suggested = suggestedRegions(currency);

  return (
    <View style={styles.field}>
      <ThemedText style={styles.label}>{t('tripRegions.label')}</ThemedText>
      <View style={styles.chips}>
        {codes.map((code) => (
          <Pressable
            key={code}
            style={[styles.chip, styles.chipSelected]}
            onPress={() => toggle(code)}
            accessibilityRole="button"
            accessibilityLabel={t('tripRegions.remove', { name: name(code) })}>
            <ThemedText style={[styles.chipText, styles.chipTextSelected]}>{`${name(code)} ×`}</ThemedText>
          </Pressable>
        ))}
        {loaded && (
          <Pressable style={styles.chip} onPress={() => setOpen(true)} accessibilityRole="button">
            <ThemedText style={styles.chipText}>{t('tripRegions.choose')}</ThemedText>
          </Pressable>
        )}
      </View>

      {failed && <ThemedText style={styles.hint}>{t('tripRegions.loadFailed')}</ThemedText>}

      <Modal visible={open} animationType="slide" presentationStyle="pageSheet" onRequestClose={close}>
        <View style={styles.screen}>
          <View style={styles.header}>
            <ThemedText style={styles.title} accessibilityRole="header">{t('tripRegions.title')}</ThemedText>
            <Pressable onPress={close} accessibilityRole="button" hitSlop={12}>
              <ThemedText style={styles.done}>{t('common.done')}</ThemedText>
            </Pressable>
          </View>
          <View style={styles.searchWrap}>
            <TextInput
              style={styles.search}
              value={query}
              accessibilityLabel={t('tripRegions.search')}
              onChangeText={setQuery}
              placeholder={t('tripRegions.search')}
              placeholderTextColor={color.faint2}
              autoCorrect={false}
            />
          </View>
          <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
            {full && <ThemedText style={styles.hint}>{t('tripRegions.limit', { max: MAX_TRIP_REGIONS })}</ThemedText>}
            {searching ? (
              <>
                {section(t('tripRegions.results'), results)}
                {results.length === 0 && <ThemedText style={styles.hint}>{t('tripRegions.noResult')}</ThemedText>}
              </>
            ) : (
              <>
                {suggested.length > 0 && section(t('tripRegions.suggested'), suggested)}
                {section(t('tripRegions.all'), REGION_CODES)}
              </>
            )}
          </ScrollView>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: 8 },
  label: { fontSize: 13, fontWeight: '700', color: color.body },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: radius.pill,
    borderWidth: 1.5,
    borderColor: color.inputBorder,
    backgroundColor: color.card,
  },
  chipSelected: { borderColor: color.primary, backgroundColor: color.primarySoft },
  chipText: { fontSize: 13, fontWeight: '600', color: color.body },
  chipTextSelected: { color: color.primaryDark, fontWeight: '700' },
  screen: { flex: 1, backgroundColor: color.bgScreen },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingHorizontal: 22, paddingTop: 18 },
  title: { fontSize: 15, fontWeight: '700', color: color.text, flexShrink: 1 },
  done: { fontSize: 15, fontWeight: '700', color: color.primaryDark },
  searchWrap: { paddingHorizontal: 18, paddingTop: 14, paddingBottom: 8 },
  search: {
    backgroundColor: color.card,
    borderRadius: radius.chip,
    borderWidth: 1.5,
    borderColor: color.inputBorder,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    color: color.text,
  },
  scroll: { paddingHorizontal: 18, paddingBottom: 60, gap: 8, maxWidth: 480, width: '100%', alignSelf: 'center' },
  sectionLabel: { fontSize: 12, fontWeight: '700', color: color.muted, paddingHorizontal: 4 },
  card: { backgroundColor: color.card, borderRadius: radius.card, borderWidth: 1, borderColor: color.line, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 13, paddingHorizontal: 14 },
  pressed: { backgroundColor: color.line3 },
  name: { flex: 1, fontSize: 15, fontWeight: '600', color: color.text },
  nameDisabled: { color: color.faint2 },
  check: { fontSize: 18, fontWeight: '800', color: color.primary },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: color.line2, marginLeft: 14 },
  hint: { fontSize: 12, fontWeight: '500', color: color.muted, paddingHorizontal: 4 },
});
