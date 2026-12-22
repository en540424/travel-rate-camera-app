/**
 * PX-07 の画面の部品（HD-09。設計書 §6-1）：編集画面の一番下の赤い行 → 確認 2 回 → 消している間の覆い → 旅行一覧と結果の文。
 * 決めは `lib/hard-delete/trip-delete-screen-core.ts`。ここは口を結んで描くだけ。
 * 使う画面は `row(trip)` をスクロールの中の一番下に、`overlay` を画面の一番外の最後に置き、`leaving` の間は早期の別表示にしない。
 */
import { router, useNavigation } from 'expo-router';
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { AccessibilityInfo, ActivityIndicator, Alert, BackHandler, Keyboard, Platform, Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import type { TripRow } from '@/db/queries/trips';
import { useHardDeleteDb } from '@/hooks/use-hard-delete-db';
import { useProPlusEntryVisible } from '@/hooks/use-proplus';
import { useIsPro } from '@/hooks/use-purchases';
import { useT } from '@/i18n';
import { tripDeleteFor } from '@/lib/hard-delete/trip-delete';
import { createTripDeleteScreen, overlayTexts, type Msg, type TripDeleteScreenPorts } from '@/lib/hard-delete/trip-delete-screen-core';
import { exportTripCsv } from '@/lib/trip-csv-export';
import { markTripsDeleted } from '@/stores/deleted-trips-store';
import { useProPlusStore } from '@/stores/proplus-store';
import { color, spacing, typography } from '@/theme/tokens';
import type { BudgetTotals } from '@/utils/budget-core';

/** この旅行の Pro+ の行が在るか。まだ読めていない時は、Pro+ の入口が出る Build だけ「在り得る」にする（確認の前に読み込みは始めない） */
function hasProPlusRows(tripId: number, entryVisible: boolean): boolean {
  const { loadStatus, data } = useProPlusStore.getState();
  if (loadStatus.status === 'empty') return false;
  if (loadStatus.status !== 'ok') return entryVisible;
  return [data.places, data.events, data.notes, data.listItems, data.reminders, data.attachments].some((rows) =>
    rows.some((row) => row.tripId === tripId && row.deletedAt == null),
  );
}

export function useTripDelete({ totals, reload }: { totals: ReadonlyMap<number, BudgetTotals>; reload: () => Promise<void> }) {
  const t = useT();
  // Web は null（DB は無い。流れは localStorage を使い、CSV は出さない）
  const db = useHardDeleteDb();
  const isPro = useIsPro();
  const proPlusVisible = useProPlusEntryVisible();
  const navigation = useNavigation();
  const [screen] = useState(createTripDeleteScreen);
  const { phase, slow } = useSyncExternalStore(screen.subscribe, screen.getState, screen.getState);
  const running = phase === 'running';

  useEffect(() => {
    screen.attach();
    const unsubscribe = navigation.addListener('beforeRemove', (e) => {
      if (screen.blocksLeaving()) e.preventDefault();
    });
    return () => {
      unsubscribe();
      screen.detach();
    };
  }, [screen, navigation]);

  // 消している間：スワイプ・ヘッダーの戻る・Android の戻るを止める（覆いはヘッダーを覆わない）
  useEffect(() => {
    if (!running) return undefined;
    navigation.setOptions({ gestureEnabled: false, headerBackVisible: false });
    const back = Platform.OS === 'android' ? BackHandler.addEventListener('hardwareBackPress', () => true) : null;
    return () => {
      back?.remove();
      navigation.setOptions({ gestureEnabled: true, headerBackVisible: true });
    };
  }, [running, navigation]);

  const texts = running ? overlayTexts(slow).map((key) => t(key)) : [];
  const message = texts.join('\n');
  useEffect(() => {
    if (message) AccessibilityInfo.announceForAccessibility(message);
  }, [message]);

  function open(trip: TripRow) {
    const say = (m: Msg) => t(m.key, m.params as never);
    const counts = totals.get(trip.id);
    const recordCount = counts ? counts.candidateCount + counts.purchasedCount : 0;
    const ports: TripDeleteScreenPorts = {
      alert: (title, body, buttons) =>
        Alert.alert(
          say(title),
          body.length > 0 ? body.map(say).join('\n\n') : undefined,
          buttons.map((b) => ({ text: say(b.label), style: b.style, onPress: b.onPress })),
        ),
      focused: () => navigation.isFocused(),
      remove: (tripId, onSlow) => tripDeleteFor(db!).deleteTrip(tripId, { onSlow }),
      exportCsv: async (target) => (await exportTripCsv(db!, target, t)).status,
      markGone: markTripsDeleted,
      leave: () => {
        if (router.canDismiss()) {
          router.dismissAll();
          router.navigate('/trip-list');
        } else {
          router.replace('/trip-list');
        }
      },
      stayed: () => void reload().catch((e) => console.warn('[trip delete reload]', e)),
    };
    Keyboard.dismiss();
    screen.open(
      {
        id: trip.id,
        name: trip.name,
        archived: trip.archived_at != null,
        recordCount,
        proPlus: hasProPlusRows(trip.id, proPlusVisible),
        canExport: isPro && recordCount > 0 && db !== null,
      },
      ports,
    );
  }

  const row = (trip: TripRow): ReactNode => (
    <Pressable onPress={() => open(trip)} accessibilityRole="button" style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
      <ThemedText style={styles.rowText}>{t('hardDelete.trip.row')}</ThemedText>
    </Pressable>
  );

  const overlay: ReactNode =
    running || phase === 'exporting' ? (
      <View style={[StyleSheet.absoluteFill, styles.overlay]} accessibilityViewIsModal>
        <ActivityIndicator size="large" color={color.primary} />
        {texts.map((text) => (
          <ThemedText key={text} style={styles.overlayText}>{text}</ThemedText>
        ))}
      </View>
    ) : null;

  return { row, overlay, leaving: running || phase === 'finished' };
}

const styles = StyleSheet.create({
  row: { alignItems: 'center', paddingVertical: spacing.lg },
  rowText: { ...typography.bodyLg, color: color.danger },
  pressed: { opacity: 0.8 },
  overlay: { alignItems: 'center', justifyContent: 'center', gap: spacing.lg, padding: spacing.xxl, backgroundColor: color.bgScreen },
  overlayText: { ...typography.bodyLg, color: color.text, textAlign: 'center' },
});
