/**
 * 旅行の作成・編集の「行く国・地域（なくてもよい）」の欄と、複数を選ぶ画面（PP-01・H-PP02）。見た目は通貨の選択の画面に合わせる。
 * 通貨からの推測は「候補」として上に出すだけで、勝手には入れない。ここは何も保存しない（呼ぶ側が旅行の保存の後に書く）。
 */
import { useMemo, useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { LineIcon } from '@/components/ui/LineIcon';
import { getSourceT, useAppLanguage, useT } from '@/i18n';
import { MAX_TRIP_REGIONS, REGION_CODES, regionNameKey, searchRegions, sortRegionsByName, suggestedRegions, type RegionCode } from '@/lib/trip-regions-core';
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
  const language = useAppLanguage();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const source = getSourceT();
  const name = (code: RegionCode) => t(regionNameKey(code));
  const full = codes.length >= MAX_TRIP_REGIONS;
  // 表示の言語の名前の順。開いた時に 1 回だけ並べる
  const sorted = useMemo(
    () => (open ? sortRegionsByName(REGION_CODES, (code) => t(regionNameKey(code)), language) : []),
    [open, language, t],
  );

  const toggle = (code: RegionCode) => {
    if (codes.includes(code)) onChange(codes.filter((c) => c !== code));
    else if (!full) onChange([...codes, code]);
  };
  const close = () => {
    setOpen(false);
    setQuery('');
  };

  /** 1 行。`first`・`last` は、まとまりの角と線 */
  const row = (code: RegionCode, first: boolean, last: boolean) => {
    const selected = codes.includes(code);
    const disabled = !selected && full;
    return (
      <View key={code} style={[styles.item, first && styles.first, last && styles.last]}>
        {!first && <View style={styles.sep} />}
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
  };

  const searching = query.trim() !== '';
  const listed = searching ? searchRegions(query, [name, (code) => source(regionNameKey(code))], sorted) : sorted;
  const near = new Set(suggestedRegions(currency));
  const suggested = searching ? [] : sorted.filter((code) => near.has(code));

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
            <ThemedText style={[styles.chipText, styles.chipTextSelected]}>{name(code)}</ThemedText>
            <LineIcon name={{ ios: 'xmark', android: 'close', web: 'close' }} color={color.primaryDark} size={11} />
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
            <View style={styles.searchBox}>
              <TextInput
                style={styles.search}
                value={query}
                accessibilityLabel={t('tripRegions.search')}
                onChangeText={setQuery}
                placeholder={t('tripRegions.search')}
                placeholderTextColor={color.faint2}
                autoCorrect={false}
              />
              <View style={styles.searchIcon} pointerEvents="none">
                <LineIcon name={{ ios: 'magnifyingglass', android: 'search', web: 'search' }} color={color.faint2} size={16} />
              </View>
            </View>
          </View>
          {/* 約 250 行あるので、見える所から描く */}
          <FlatList
            data={listed}
            extraData={codes}
            keyExtractor={(code) => code}
            renderItem={({ item, index }) => row(item, index === 0, index === listed.length - 1)}
            initialNumToRender={20}
            contentContainerStyle={styles.scroll}
            keyboardShouldPersistTaps="handled"
            automaticallyAdjustKeyboardInsets
            ListHeaderComponent={
              <View style={styles.head}>
                {full && <ThemedText style={styles.hint}>{t('tripRegions.limit', { max: MAX_TRIP_REGIONS })}</ThemedText>}
                {suggested.length > 0 && (
                  <>
                    <ThemedText style={styles.sectionLabel}>{t('tripRegions.suggested')}</ThemedText>
                    <View>{suggested.map((code, i) => row(code, i === 0, i === suggested.length - 1))}</View>
                  </>
                )}
                <ThemedText style={styles.sectionLabel}>{t(searching ? 'tripRegions.results' : 'tripRegions.all')}</ThemedText>
              </View>
            }
            ListEmptyComponent={searching ? <ThemedText style={styles.hint}>{t('tripRegions.noResult')}</ThemedText> : null}
          />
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
  chipSelected: { flexDirection: 'row', alignItems: 'center', gap: 6, borderColor: color.primary, backgroundColor: color.primarySoft },
  chipText: { fontSize: 13, fontWeight: '600', color: color.body },
  chipTextSelected: { flexShrink: 1, color: color.primaryDark, fontWeight: '700' },
  screen: { flex: 1, backgroundColor: color.bgScreen },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingHorizontal: 22, paddingTop: 18 },
  title: { fontSize: 15, fontWeight: '700', color: color.text, flexShrink: 1 },
  done: { fontSize: 15, fontWeight: '700', color: color.primaryDark },
  searchWrap: { paddingHorizontal: 18, paddingTop: 14, paddingBottom: 8 },
  searchBox: { justifyContent: 'center' },
  searchIcon: { position: 'absolute', left: 14, top: 0, bottom: 0, justifyContent: 'center' },
  search: {
    backgroundColor: color.card,
    borderRadius: radius.chip,
    borderWidth: 1.5,
    borderColor: color.inputBorder,
    paddingLeft: 38,
    paddingRight: 14,
    paddingVertical: 12,
    fontSize: 15,
    color: color.text,
  },
  scroll: { paddingHorizontal: 18, paddingBottom: 60, maxWidth: 480, width: '100%', alignSelf: 'center' },
  head: { gap: 8, paddingBottom: 8 },
  sectionLabel: { fontSize: 12, fontWeight: '700', color: color.muted, paddingHorizontal: 4 },
  item: { backgroundColor: color.card, borderLeftWidth: 1, borderRightWidth: 1, borderColor: color.line, overflow: 'hidden' },
  first: { borderTopWidth: 1, borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card },
  last: { borderBottomWidth: 1, borderBottomLeftRadius: radius.card, borderBottomRightRadius: radius.card },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 13, paddingHorizontal: 14 },
  pressed: { backgroundColor: color.line3 },
  name: { flex: 1, fontSize: 15, fontWeight: '600', color: color.text },
  nameDisabled: { color: color.faint2 },
  check: { fontSize: 18, fontWeight: '800', color: color.primary },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: color.line2, marginLeft: 14 },
  hint: { fontSize: 12, fontWeight: '500', color: color.muted, paddingHorizontal: 4 },
});
