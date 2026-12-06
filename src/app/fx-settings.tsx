import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { useFxSettingsScreen } from '@/hooks/use-fx-settings-screen';
import { useFxLine } from '@/i18n/use-fx-line';
import { color, radius } from '@/theme/tokens';

/**
 * 為替の自動取得の設定の画面（W-10c・GX-14）。入口を出せない Build（出所が設定されていない）・Web の本番（`enabled` が偽）では、画面は空。
 * 無料版も、同意が残っていれば開ける（Pro から下がった後も同意を撤回できる＝Human の決定 2026-12-05。無料版には撤回だけを出す）。
 * **ここは同意を書かない**：「自動で取得する」を on にする操作は同意の画面（`/fx-consent`）へ進むだけ。off（取り消し）と定期更新の切り替えだけを書く。
 */
export default function FxSettingsScreen() {
  const fxLine = useFxLine();
  const fxs = useFxSettingsScreen();
  const { view, reload } = fxs;

  // 同意の画面から戻った時：同意の状態を読み直す（開いた直後の1回目は hook が読むので重ねない）
  const firstFocus = useRef(true);
  useFocusEffect(
    useCallback(() => {
      if (firstFocus.current) {
        firstFocus.current = false;
        return;
      }
      void reload();
    }, [reload]),
  );

  async function handleAutoFetch(next: boolean) {
    const r = await fxs.toggleAutoFetch(next);
    if (r === 'consent') router.push('/fx-consent');
  }

  // 定期更新が未設定（Pro で同意した後に Pro+ になった人など）：同意の画面へ進むだけ（書かない）
  function handlePeriodicSetup() {
    if (fxs.openPeriodicSetup() === 'consent') router.push('/fx-consent');
  }

  if (!view.available) return <View style={styles.screen} />;

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.scroll}>
        {view.guide !== null && (
          <View style={styles.card}>
            <ThemedText style={styles.line}>{fxLine(view.guide)}</ThemedText>
          </View>
        )}

        {view.autoFetch.shown && view.autoFetch.label !== null && (
          <View style={styles.card}>
            <View style={styles.switchRow}>
              <ThemedText style={styles.switchLabel}>{fxLine(view.autoFetch.label)}</ThemedText>
              <Switch
                value={view.autoFetch.on}
                onValueChange={(next) => { void handleAutoFetch(next); }}
                disabled={!view.autoFetch.enabled || fxs.busy}
                accessibilityLabel={fxLine(view.autoFetch.label)}
              />
            </View>
            {view.revokeBody !== null && <ThemedText style={styles.line}>{fxLine(view.revokeBody)}</ThemedText>}
            {view.revoke.shown && (
              <Pressable
                onPress={() => { void handleAutoFetch(false); }}
                disabled={fxs.busy}
                accessibilityRole="button"
                style={[styles.button, fxs.busy && styles.disabled]}>
                <ThemedText style={styles.buttonText}>{fxLine(view.revoke.label)}</ThemedText>
              </Pressable>
            )}
          </View>
        )}

        {view.periodic.shown && view.periodic.label !== null && (
          <View style={styles.card}>
            {view.periodic.control === 'switch' ? (
              <View style={styles.switchRow}>
                <ThemedText style={styles.switchLabel}>{fxLine(view.periodic.label)}</ThemedText>
                <Switch
                  value={view.periodic.on}
                  onValueChange={(next) => { void fxs.setPeriodic(next); }}
                  disabled={fxs.busy}
                  accessibilityLabel={fxLine(view.periodic.label)}
                />
              </View>
            ) : (
              <ThemedText style={styles.switchLabel}>{fxLine(view.periodic.label)}</ThemedText>
            )}
            {view.periodic.hint !== null && <ThemedText style={styles.line}>{fxLine(view.periodic.hint)}</ThemedText>}
            {view.periodic.setup.shown && view.periodic.setup.label !== null && (
              <Pressable
                onPress={handlePeriodicSetup}
                disabled={fxs.busy}
                accessibilityRole="button"
                style={[styles.button, fxs.busy && styles.disabled]}>
                <ThemedText style={styles.buttonText}>{fxLine(view.periodic.setup.label)}</ThemedText>
              </Pressable>
            )}
          </View>
        )}

        {fxs.notice.lines.length > 0 && (
          <View style={styles.card}>
            {fxs.notice.lines.map((line, i) => (
              <ThemedText key={`${line.key}:${i}`} style={fxs.notice.failure ? styles.failure : styles.line}>
                {fxLine(line)}
              </ThemedText>
            ))}
          </View>
        )}

        {(view.statusLines.length > 0 || view.planNotice !== null) && (
          <View style={styles.card}>
            {view.planNotice !== null && <ThemedText style={styles.line}>{fxLine(view.planNotice)}</ThemedText>}
            {view.statusLines.map((line, i) => (
              <ThemedText key={`${line.key}:${i}`} style={styles.line}>{fxLine(line)}</ThemedText>
            ))}
          </View>
        )}

        <View style={styles.card}>
          {view.notices.map((line, i) => (
            <ThemedText key={`${line.key}:${i}`} style={styles.note}>{fxLine(line)}</ThemedText>
          ))}
          {view.attribution.map((line, i) => (
            <ThemedText key={`${line.key}:${i}`} style={styles.note}>{fxLine(line)}</ThemedText>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bgScreen },
  scroll: { padding: 18, paddingBottom: 40, gap: 16, maxWidth: 480, width: '100%', alignSelf: 'center' },
  card: { backgroundColor: color.card, borderRadius: radius.card, borderWidth: 1, borderColor: color.line, padding: 16, gap: 10 },
  line: { fontSize: 13.5, fontWeight: '500', color: color.body, lineHeight: 20 },
  failure: { fontSize: 13.5, fontWeight: '600', color: color.body, lineHeight: 20 },
  note: { fontSize: 12, fontWeight: '500', color: color.muted, lineHeight: 18 },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  switchLabel: { flex: 1, fontSize: 15, fontWeight: '600', color: color.text, lineHeight: 21 },
  button: { alignSelf: 'flex-start', paddingHorizontal: 14, paddingVertical: 9, borderRadius: radius.pill, borderWidth: 1.5, borderColor: color.primary, backgroundColor: color.card },
  buttonText: { fontSize: 13, fontWeight: '700', color: color.primaryDark },
  disabled: { opacity: 0.45 },
});
