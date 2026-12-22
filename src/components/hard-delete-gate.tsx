/**
 * 起動の門の部品と画面（HD-07。設計書 §3-6〜§3-11）。Stack の外側に置き、開くまで中（`children`）を描かない。**一度描いた中は外さない**。
 * 印が無い普通の起動では何も描かず（スプラッシュが出たまま）、そのまま中を描く。
 * `Modal` は使わず、画面の代わりに描く。ボタンは折り返して全部を読めるようにし、スクロールで必ず届く（大きい文字・小さい画面）。
 */
import { SplashScreen } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { AccessibilityInfo, ActivityIndicator, BackHandler, Platform, Pressable, ScrollView, StyleSheet, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useHardDeleteResume } from '@/hooks/use-hard-delete-resume';
import { useT } from '@/i18n';
import { gateScreen, type GateTone } from '@/lib/hard-delete/gate-core';
import { button, color, spacing, typography } from '@/theme/tokens';

export function HardDeleteGate({ children }: { children: ReactNode }) {
  const t = useT();
  const { view, lastAction, mounted, press } = useHardDeleteResume();
  const screen = mounted ? null : gateScreen(view, lastAction);
  const message = screen ? screen.texts.map((text) => t(text.key, { count: text.count ?? 0 })).join('\n') : '';
  const blocking = screen !== null;
  /** 門の画面を出したことがある（スプラッシュはもう消えている） */
  const [shown, setShown] = useState(false);
  if (blocking && !shown) setShown(true);

  // ルーターがスプラッシュを消すのは Stack を描いた後なので、門の画面を出す時は自分で消す
  useEffect(() => {
    if (blocking) void SplashScreen.hideAsync();
  }, [blocking]);
  // 画面が替わった事を読み上げる
  useEffect(() => {
    if (message) AccessibilityInfo.announceForAccessibility(message);
  }, [message]);
  // Android の戻るで抜けさせない
  useEffect(() => {
    if (!shown || mounted || Platform.OS !== 'android') return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => subscription.remove();
  }, [shown, mounted]);

  if (mounted) return <>{children}</>;
  if (!screen && !shown) return null;
  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.content}>
        {(!screen || screen.busy) && <ActivityIndicator size="large" color={color.primary} />}
        {screen?.texts.map((text, i) => (
          <Text key={text.key} style={i === 0 ? styles.lead : styles.body}>
            {t(text.key, { count: text.count ?? 0 })}
          </Text>
        ))}
        {screen?.buttons.map((b) => (
          <GateButton key={b.action} title={t(b.labelKey)} tone={b.tone} onPress={() => press(b.action)} />
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

/** 共通のボタンは高さが固定で 1 行なので、門では折り返すボタンを使う（値は `button` のトークン） */
function GateButton({ title, tone, onPress }: { title: string; tone: GateTone; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={title}
      style={({ pressed }) => [styles.button, styles[tone], pressed && styles.pressed]}>
      <Text style={[styles.label, { color: button[tone].fg }]}>{title}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: color.bgScreen },
  content: { flexGrow: 1, justifyContent: 'center', padding: spacing.xxl, gap: spacing.lg },
  lead: { ...typography.bodyLg, color: color.text, textAlign: 'center' },
  body: { ...typography.bodyLg, color: color.body, textAlign: 'center' },
  button: {
    minHeight: button.primary.height,
    borderRadius: button.primary.radius,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primary: { backgroundColor: button.primary.bg },
  secondary: { backgroundColor: button.secondary.bg, borderWidth: button.secondary.borderWidth, borderColor: button.secondary.borderColor },
  danger: { backgroundColor: button.danger.bg },
  pressed: { opacity: 0.8 },
  label: { ...typography.title, textAlign: 'center' },
});
