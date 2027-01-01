/** PX-04 案B（A6）：AI 翻訳の画面の会話の節。出す物は `buildConversationView` が決め、ここは描くだけ */
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Notice, pp } from '@/components/proplus/proplus-ui';
import { ThemedText } from '@/components/themed-text';
import { GhostButton } from '@/components/ui/GhostButton';
import { PrimaryButton } from '@/components/ui/PrimaryButton';
import { SecondaryButton } from '@/components/ui/SecondaryButton';
import { SectionCard } from '@/components/ui/SectionCard';
import { Announce } from '@/hooks/use-announce';
import type { ConversationSide } from '@/lib/ai/ai-conversation-core';
import type { ConversationView } from '@/lib/ai/ai-conversation-screen-core';
import { button, featureColor, radius, spacing, translationColor, typography } from '@/theme/tokens';

export function ConversationPanel({ view, onStart, onEnd, onTalk, onDoneTalking, onStopSpeech, onRecovery }: {
  view: ConversationView;
  onStart: () => void;
  onEnd: () => void;
  onTalk: (side: ConversationSide) => void;
  onDoneTalking: () => void;
  onStopSpeech: () => void;
  onRecovery: (kind: 'translation' | 'restore' | 'retry' | 'settings') => void;
}) {
  const { recovery } = view;
  return (
    <>
      {view.intro && <ThemedText style={pp.muted}>{view.intro}</ThemedText>}
      {view.usage.map((line) => <ThemedText key={line} style={pp.muted}>{line}</ThemedText>)}
      {view.status && <ThemedText style={pp.muted} accessibilityLiveRegion="polite">{view.status}</ThemedText>}
      {/* 残り時間は刻々と変わるので、読むのは段が替わった時だけ */}
      <Announce message={view.statusSpoken} quiet={view.voiceBusy} />
      <Announce message={view.failureSpoken} hold={view.voiceBusy} />
      <Announce message={view.endedByUser ? null : view.error} hold={view.voiceBusy} />
      {view.languages.map((line, i) => <ThemedText key={`${i}-${line}`} style={pp.muted}>{line}</ThemedText>)}
      {view.notes.map((line) => <Notice key={line}>{line}</Notice>)}
      {view.activity && <ThemedText accessibilityLiveRegion="polite">{view.activity}</ThemedText>}
      {view.heard && <ThemedText style={pp.muted}>{view.heard}</ThemedText>}
      {view.talk.length > 0 && (
        <View style={pp.rowButtons}>
          {view.talk.map((b) => (
            // 2 つを横に並べる。長い言語名は折り返し、高さは文字に合わせて伸びる
            <Pressable
              key={b.side}
              onPress={() => onTalk(b.side)}
              disabled={b.disabled}
              accessibilityRole="button"
              accessibilityState={{ disabled: b.disabled }}
              style={({ pressed }) => [styles.talk, b.disabled && styles.talkDisabled, pressed && styles.pressed]}>
              <Text style={[styles.talkText, b.disabled && styles.talkTextDisabled]}>{b.label}</Text>
            </Pressable>
          ))}
        </View>
      )}
      {view.doneTalking && <PrimaryButton title={view.doneTalking} onPress={onDoneTalking} />}
      {view.stopSpeech && <GhostButton title={view.stopSpeech} tone="primary" onPress={onStopSpeech} />}
      {view.start && <PrimaryButton title={view.start.label} onPress={onStart} disabled={view.start.disabled} />}
      {view.end && <SecondaryButton title={view.end.label} onPress={onEnd} disabled={view.end.disabled} />}
      {(view.error || recovery) && (
        <SectionCard>
          {view.error && <ThemedText style={view.endedByUser ? pp.muted : pp.error}>{view.error}</ThemedText>}
          {recovery && <GhostButton title={recovery.label} tone="primary" onPress={() => onRecovery(recovery.kind)} />}
        </SectionCard>
      )}
      {view.rows.map((r) => (
        <SectionCard key={r.id}>
          <ThemedText style={pp.muted}>{r.pair}</ThemedText>
          <ThemedText selectable>{r.text}</ThemedText>
          {r.translation && (
            <View style={styles.translationBox}>
              <ThemedText selectable style={styles.translation}>{r.translation}</ThemedText>
            </View>
          )}
          {r.status && <ThemedText style={pp.warn}>{r.status}</ThemedText>}
          {r.speech && <ThemedText style={pp.muted}>{r.speech}</ThemedText>}
        </SectionCard>
      ))}
    </>
  );
}

const styles = StyleSheet.create({
  talk: {
    flex: 1,
    minHeight: button.primary.height,
    borderRadius: button.primary.radius,
    backgroundColor: button.primary.bg,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.md,
  },
  talkDisabled: { backgroundColor: button.disabled.bg },
  pressed: { opacity: 0.85 },
  talkText: { ...typography.title, color: button.primary.fg, textAlign: 'center' },
  talkTextDisabled: { color: button.disabled.fg },
  translationBox: { backgroundColor: featureColor.translation.soft, borderWidth: 1, borderColor: translationColor.border, borderRadius: radius.chip, padding: spacing.sm },
  translation: { fontSize: 18, lineHeight: 26, color: translationColor.ink },
});
