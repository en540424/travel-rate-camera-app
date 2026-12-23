/**
 * PX-07 の画面の部品（HD-09。設計書 §6-1）：編集画面（閲覧のみの旅行は記録一覧・H-X52）の一番下の赤い行 → 確認 2 回 → 消している間の覆い → 旅行一覧と結果の文。
 * 決めは `lib/hard-delete/trip-delete-screen-core.ts`。ここは口を結んで描くだけ。
 * 使う画面は `row(trip)`（閲覧のみの旅行は `row(trip, { readOnly: true })`）をスクロールの中の一番下に、`overlay` を画面の一番外の最後に置き（早期の別表示にも置く）、
 * `overlay` の下になる中身（スクロール・フッター）に `behind` を渡す（覆いの下を触れない・読み上げない）。`leaving` の間は別表示に切り替えない。
 */
import { useNavigation } from 'expo-router';
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { AccessibilityInfo, ActivityIndicator, Alert, BackHandler, Keyboard, Platform, Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import type { TripRow } from '@/db/queries/trips';
import { useHardDeleteDb } from '@/hooks/use-hard-delete-db';
import { useProPlusEntryVisible } from '@/hooks/use-proplus';
import { useIsPro } from '@/hooks/use-purchases';
import { useT } from '@/i18n';
import { readTripRecordCount, tripDeleteFor } from '@/lib/hard-delete/trip-delete';
import { createTripDeleteScreen, overlayTexts, type Msg, type TripDeleteScreenPorts } from '@/lib/hard-delete/trip-delete-screen-core';
import { exportTripCsv } from '@/lib/trip-csv-export';
import { markTripsDeleted } from '@/stores/deleted-trips-store';
import { useProPlusStore } from '@/stores/proplus-store';
import { color, spacing, typography } from '@/theme/tokens';

/** この旅行の Pro+ の行が在るか。まだ読めていない時は、Pro+ の入口が出る Build だけ「在り得る」にする（確認の前に読み込みは始めない） */
function hasProPlusRows(tripId: number, entryVisible: boolean): boolean {
  const { loadStatus, data } = useProPlusStore.getState();
  if (loadStatus.status === 'empty') return false;
  if (loadStatus.status !== 'ok') return entryVisible;
  return [data.places, data.events, data.notes, data.listItems, data.reminders, data.attachments].some((rows) =>
    rows.some((row) => row.tripId === tripId && row.deletedAt == null),
  );
}

/** この画面の stack（root）の今の形。必要な分だけ */
type StackState = { index: number; routes: { key?: string; name: string }[] };

/**
 * この画面の stack を「タブ → 旅行一覧」に畳む。消した旅行の編集画面と、その上下に積まれた画面（消している間の
 * リンクで開いた物も）は全部外れる。在るタブ・旅行一覧は作り直さない
 */
function toTripList(state: StackState) {
  const keep = (name: string) => state.routes.find((route) => route.name === name) ?? { name };
  return { type: 'RESET' as const, payload: { ...state, index: 1, routes: [keep('(tabs)'), keep('trip-list')] } };
}

/** `busy`：この画面の記録の切り替え・削除が動いている（押した時に呼ぶ。真の間は旅行の削除を始めず、そう知らせる） */
export function useTripDelete({ reload, busy }: { reload: () => Promise<void>; busy?: () => boolean }) {
  const t = useT();
  // Web は null（DB は無い。流れは localStorage を使い、CSV は出さない）
  const db = useHardDeleteDb();
  const isPro = useIsPro();
  const proPlusVisible = useProPlusEntryVisible();
  const navigation = useNavigation();
  const [screen] = useState(createTripDeleteScreen);
  /** 押してから件数を読み終わるまで（二度押しを止める） */
  const opening = useRef(false);
  const mounted = useRef(true);
  const { phase, slow } = useSyncExternalStore(screen.subscribe, screen.getState, screen.getState);
  const running = phase === 'running';

  useEffect(() => {
    screen.attach();
    mounted.current = true;
    const unsubscribe = navigation.addListener('beforeRemove', (e) => {
      if (screen.blocksLeaving()) e.preventDefault();
    });
    return () => {
      unsubscribe();
      screen.detach();
      mounted.current = false;
    };
  }, [screen, navigation]);

  // 消している間：スワイプ・ヘッダーの戻る・Android の戻るを止める（覆いはヘッダーを覆わない）
  useEffect(() => {
    if (!running) return undefined;
    navigation.setOptions({ gestureEnabled: false, headerBackVisible: false });
    const back = Platform.OS === 'android' ? BackHandler.addEventListener('hardwareBackPress', () => true) : null;
    return () => {
      back?.remove();
      navigation.setOptions({ gestureEnabled: undefined, headerBackVisible: undefined });
    };
  }, [running, navigation]);

  const covered = running || phase === 'exporting' || phase === 'finished';
  const texts = running
    ? overlayTexts(slow).map((key) => t(key))
    : phase === 'exporting'
      ? [t('dataManagement.export.running')]
      : [];
  const message = texts.join('\n');
  useEffect(() => {
    if (message) AccessibilityInfo.announceForAccessibility(message);
  }, [message]);

  const notice = (trip: TripRow, key: 'hardDelete.all.failed.busy' | 'hardDelete.failed.notStarted') =>
    Alert.alert(t('hardDelete.trip.name', { name: trip.name }), t(key), [{ text: t('common.ok') }]);

  function blockedByBusy(trip: TripRow): boolean {
    if (!busy?.()) return false;
    notice(trip, 'hardDelete.all.failed.busy');
    return true;
  }

  /** 確認に出す件数は、押した時に読み直す（画面が持つ合計は古い事がある）。読めなければ確認へ進まない */
  async function open(trip: TripRow, readOnly: boolean) {
    if (opening.current || screen.getState().phase !== 'idle' || blockedByBusy(trip)) return;
    opening.current = true;
    Keyboard.dismiss();
    let recordCount: number | null = null;
    try {
      recordCount = await readTripRecordCount(db!, trip.id);
    } catch (e) {
      console.warn('[trip delete count]', e);
    } finally {
      opening.current = false;
    }
    // 読む間に画面を離れた・記録の操作が始まった時は、確認を出さない
    if (!mounted.current || !navigation.isFocused()) return;
    if (recordCount === null) {
      notice(trip, 'hardDelete.failed.notStarted');
      return;
    }
    if (blockedByBusy(trip)) return;
    const say = (m: Msg) => t(m.key, m.params as never);
    const ports: TripDeleteScreenPorts = {
      alert: (title, body, buttons, onDismiss) =>
        Alert.alert(
          say(title),
          body.length > 0 ? body.map(say).join('\n\n') : undefined,
          buttons.map((b) => ({ text: say(b.label), style: b.style, onPress: b.onPress })),
          onDismiss ? { onDismiss } : undefined,
        ),
      focused: () => navigation.isFocused(),
      remove: (tripId, onSlow) => tripDeleteFor(db!).deleteTrip(tripId, { onSlow }),
      exportCsv: async (target) => (await exportTripCsv(db!, target, t)).status,
      markGone: markTripsDeleted,
      // `router` でなくこの画面の navigation を使う（`router` は、手前の入れ子の stack に効く）
      leave: () => {
        const before = navigation.getState() as StackState;
        navigation.dispatch({ ...toTripList(before), target: (before as StackState & { key?: string }).key });
        return (navigation.getState() as StackState | undefined) !== before;
      },
      stayed: () => void reload().catch((e) => console.warn('[trip delete reload]', e)),
    };
    screen.open(
      {
        id: trip.id,
        name: trip.name,
        archived: trip.archived_at != null,
        readOnly,
        recordCount,
        proPlus: hasProPlusRows(trip.id, proPlusVisible),
        canExport: isPro && recordCount > 0 && db !== null,
      },
      ports,
    );
  }

  const row = (trip: TripRow, { readOnly = false }: { readOnly?: boolean } = {}): ReactNode => (
    <Pressable onPress={() => void open(trip, readOnly)} accessibilityRole="button" style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
      <ThemedText style={styles.rowText}>{t('hardDelete.trip.row')}</ThemedText>
    </Pressable>
  );

  const overlay: ReactNode =
    covered ? (
      <View style={[StyleSheet.absoluteFill, styles.overlay]} accessibilityViewIsModal>
        <ActivityIndicator size="large" color={color.primary} />
        {texts.map((text) => (
          <ThemedText key={text} style={styles.overlayText}>{text}</ThemedText>
        ))}
      </View>
    ) : null;

  // 覆いの下：Android は `accessibilityViewIsModal` が無いので、下の側で触れない・読み上げないにする
  const behind = {
    pointerEvents: covered ? ('none' as const) : ('auto' as const),
    accessibilityElementsHidden: covered,
    importantForAccessibility: covered ? ('no-hide-descendants' as const) : ('auto' as const),
  };

  return { row, overlay, behind, leaving: running || phase === 'finished' };
}

const styles = StyleSheet.create({
  row: { alignItems: 'center', paddingVertical: spacing.lg },
  rowText: { ...typography.bodyLg, color: color.danger },
  pressed: { opacity: 0.8 },
  overlay: { alignItems: 'center', justifyContent: 'center', gap: spacing.lg, padding: spacing.xxl, backgroundColor: color.bgScreen },
  overlayText: { ...typography.bodyLg, color: color.text, textAlign: 'center' },
});
