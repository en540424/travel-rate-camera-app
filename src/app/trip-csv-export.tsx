/**
 * 旅行ごとの CSV の書き出しの一覧（H-X55・設計書 §15-2）：データ管理の CSV の行と、全データの削除の 1 回目の確認から開く。Pro 以上・Web 以外。
 * 決めは `lib/trip-csv-export-screen-core.ts`。ここは口を結んで描くだけ（読み取りと書き出しだけ。何も消さない）。
 */
import { Redirect, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { AccessibilityInfo, ActivityIndicator, Alert, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { SecondaryButton, SettingSection } from '@/components/ui';
import { SHOW_PRO } from '@/config/feature-flags';
import { getBudgetTotalsByTrip, getHistoryCountWithoutTrip } from '@/db/queries/history';
import { getAllTrips } from '@/db/queries/trips';
import { DATA_WORK_MARK } from '@/hooks/data-work-mark';
import { useIsPro } from '@/hooks/use-purchases';
import { useT } from '@/i18n';
import { exportTripCsv, exportWithoutTripCsv } from '@/lib/trip-csv-export';
import { canPressCsvRow, createTripCsvScreen, type CsvTripRow } from '@/lib/trip-csv-export-screen-core';
import { color, radius, spacing, typography } from '@/theme/tokens';

export default function TripCsvExportRoute() {
  const isPro = useIsPro();
  // 出してはいけない人が開いたら、DB を読む前にデータ管理へ移す
  if (!SHOW_PRO || Platform.OS === 'web' || !isPro) return <Redirect href="/data-management" />;
  return <TripCsvExportScreen />;
}

function TripCsvExportScreen() {
  const db = useSQLiteContext();
  const t = useT();
  const [screen] = useState(createTripCsvScreen);
  const state = useSyncExternalStore(screen.subscribe, screen.getState, screen.getState);

  useEffect(() => {
    screen.attach();
    return () => screen.detach();
  }, [screen]);

  const load = useCallback(() => {
    void screen.load(async () => {
      const [trips, totals, withoutTrip] = await Promise.all([getAllTrips(db), getBudgetTotalsByTrip(db), getHistoryCountWithoutTrip(db)]);
      return { trips, totals, withoutTrip };
    });
  }, [screen, db]);
  useFocusEffect(load);

  const running = state.exporting !== null ? t('dataManagement.export.running') : '';
  useEffect(() => {
    if (running) AccessibilityInfo.announceForAccessibility(running);
  }, [running]);

  const nameOf = (row: CsvTripRow) => (row.tripId === null ? t('tripCsvExport.orphan') : row.name);
  const press = (row: CsvTripRow) =>
    void screen.press(row, {
      exportCsv: async (target) =>
        (target.tripId === null
          ? await exportWithoutTripCsv(db, nameOf(target), t)
          : await exportTripCsv(db, { id: target.tripId, name: target.name }, t)
        ).status,
      alert: (title, body) => Alert.alert(t(title), t(body), [{ text: t('common.ok') }]),
      mark: DATA_WORK_MARK,
    });

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <ThemedText style={styles.note}>{t('tripCsvExport.note')}</ThemedText>
        {state.status === 'loading' && <ActivityIndicator size="large" color={color.primary} />}
        {state.status === 'error' && (
          <>
            <ThemedText style={styles.message}>{t('tripCsvExport.failed')}</ThemedText>
            <SecondaryButton title={t('tripCsvExport.retry')} onPress={load} />
          </>
        )}
        {state.status === 'ready' && state.rows.length === 0 && <ThemedText style={styles.message}>{t('tripCsvExport.empty')}</ThemedText>}
        {state.status === 'ready' && state.rows.length > 0 && (
          <SettingSection>
            {state.rows.map((row) => {
              const busy = state.exporting === row.key;
              const disabled = !canPressCsvRow(state, row);
              const name = nameOf(row);
              const ended = row.ended ? t('trip.badge.ended') : null;
              const count = row.count > 0 ? t('dataManagement.export.count', { count: row.count }) : t('tripCsvExport.empty');
              return (
                <Pressable
                  key={row.key}
                  onPress={() => press(row)}
                  disabled={disabled}
                  accessibilityRole="button"
                  accessibilityLabel={[name, ended, count].filter(Boolean).join(', ')}
                  accessibilityState={{ disabled, busy }}
                  style={({ pressed }) => [styles.row, pressed && !disabled && styles.pressed]}>
                  <View style={styles.main}>
                    <View style={styles.nameLine}>
                      <ThemedText style={[styles.name, row.count === 0 && styles.muted]}>{name}</ThemedText>
                      {ended !== null && (
                        <View style={styles.badge}>
                          <ThemedText style={styles.badgeText}>{ended}</ThemedText>
                        </View>
                      )}
                    </View>
                    <ThemedText style={styles.count}>{count}</ThemedText>
                  </View>
                  {busy && <ActivityIndicator size="small" color={color.primary} />}
                </Pressable>
              );
            })}
          </SettingSection>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bgScreen },
  scroll: { padding: spacing.xl, paddingBottom: spacing.xxl, gap: spacing.lg, maxWidth: 480, width: '100%', alignSelf: 'center' },
  note: { ...typography.bodyLg, color: color.body },
  message: { ...typography.bodyLg, color: color.muted, textAlign: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.lg, paddingHorizontal: spacing.xl },
  pressed: { backgroundColor: color.line3 },
  main: { flex: 1, gap: spacing.xs },
  nameLine: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  name: { ...typography.bodyLg, color: color.text, flexShrink: 1 },
  muted: { color: color.muted },
  badge: { backgroundColor: color.line2, borderRadius: radius.pill, paddingHorizontal: spacing.sm },
  badgeText: { ...typography.label, color: color.muted },
  count: { ...typography.body, color: color.muted, fontVariant: ['tabular-nums'] },
});
