/**
 * PP-09 AI の相談の画面の部品。何を出すか・押せるかは `lib/proplus/assist-screen-core.ts` が決め、ここは描くだけ。
 * 送る内容・答え・案の文は、切らず（`numberOfLines` を付けない）、ただの文字として出す（リンクにしない）。
 */
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { LinkRow, Notice, pp } from '@/components/proplus/proplus-ui';
import { ThemedText } from '@/components/themed-text';
import { FormInput } from '@/components/ui/FormInput';
import { GhostButton } from '@/components/ui/GhostButton';
import { PrimaryButton } from '@/components/ui/PrimaryButton';
import { SecondaryButton } from '@/components/ui/SecondaryButton';
import { SectionCard } from '@/components/ui/SectionCard';
import { useT } from '@/i18n';
import type { AssistDraftView, AssistHref, AssistLine, AssistPreviewView, AssistSendView } from '@/lib/proplus/assist-screen-core';
import { internalHref } from '@/lib/proplus/screen-flow-core';
import { spacing } from '@/theme/tokens';

export const openAssistHref = (href: AssistHref) => router.push(internalHref(href));

export function AssistLines({ lines }: { lines: readonly AssistLine[] }) {
  return (
    <>
      {lines.map((line) => {
        if (line.kind === 'row') {
          const href = line.href;
          return <LinkRow key={line.key} title={line.title} sub={line.sub} onPress={href === null ? undefined : () => openAssistHref(href)} />;
        }
        return <ThemedText key={line.key} style={line.kind === 'heading' ? pp.h2 : line.muted ? pp.muted : undefined}>{line.text}</ThemedText>;
      })}
    </>
  );
}

export function AssistAskBox({ label, value, onChange, onAsk, busy, blank, keyboardBarId }: {
  label: string; value: string; onChange: (v: string) => void; onAsk: () => void; busy: boolean; blank: boolean; keyboardBarId: string;
}) {
  const t = useT();
  return (
    <>
      <FormInput label={label} accessibilityLabel={label} value={value} onChangeText={onChange} multiline
        placeholder={t('proplus.assist.ask.placeholder')} inputAccessoryViewID={keyboardBarId} />
      <ThemedText style={pp.muted}>{t('proplus.assist.ask.hint')}</ThemedText>
      <PrimaryButton title={t('proplus.assist.ask.button')} onPress={onAsk} loading={busy} disabled={blank} />
    </>
  );
}

/** AI の提案の箱（端末の答えと同じ目立ち方） */
export function AssistOfferBox({ button, untouched, reason, disabled, onPress }: {
  button: string; untouched: boolean; reason: string | null; disabled: boolean; onPress: () => void;
}) {
  const t = useT();
  return (
    <SectionCard style={styles.card}>
      <ThemedText style={pp.h2} accessibilityRole="header">{t('proplus.assist.offer.title')}</ThemedText>
      <ThemedText style={pp.muted}>{t('proplus.assist.offer.preview')}</ThemedText>
      {untouched && <ThemedText style={pp.muted}>{t('proplus.assist.offer.notSent')}</ThemedText>}
      {reason !== null && <ThemedText style={pp.error}>{reason}</ThemedText>}
      <SecondaryButton title={button} onPress={onPress} disabled={disabled} />
    </SectionCard>
  );
}

export function AssistPreviewList({ view }: { view: AssistPreviewView }) {
  return (
    <>
      {view.sections.map((section) => (
        <View key={section.key} style={styles.card}>
          <ThemedText style={pp.h2} accessibilityRole="header">{section.title}</ThemedText>
          {section.rows.map((row) => (
            <SectionCard key={row.key}>
              {row.fields.map((f) => (
                <View key={f.key}>
                  <ThemedText style={pp.muted}>{f.label}</ThemedText>
                  <ThemedText>{f.value}</ThemedText>
                </View>
              ))}
            </SectionCard>
          ))}
        </View>
      ))}
      {view.dropped.map((text) => <Notice key={text}>{text}</Notice>)}
      <ThemedText style={pp.muted}>{view.notSent}</ThemedText>
    </>
  );
}

export function AssistSendBox({ view, onCancel, onSend, onRetryQuota }: { view: AssistSendView; onCancel: () => void; onSend: () => void; onRetryQuota: () => void }) {
  const t = useT();
  return (
    <>
      {view.quota !== null && <View accessibilityLiveRegion="polite">{view.quota.map((text, n) => <ThemedText key={n} style={pp.muted}>{text}</ThemedText>)}</View>}
      {view.failure !== null && (
        <>
          <Notice tone="danger">{view.failure}</Notice>
          <SecondaryButton title={t('aiTranslate.recovery.retry')} onPress={onRetryQuota} />
        </>
      )}
      {view.reason !== null && <Notice tone="danger">{view.reason}</Notice>}
      {view.waiting && <ThemedText style={pp.muted} accessibilityLiveRegion="polite">{t('proplus.assist.error.busy')}</ThemedText>}
      <PrimaryButton title={t('proplus.assist.send')} onPress={onSend} disabled={!view.enabled} />
      <GhostButton title={t('proplus.assist.stop')} tone="primary" onPress={onCancel} />
    </>
  );
}

export function AssistConsentBox({ failed, onAgree, onDecline }: { failed: boolean; onAgree: () => void; onDecline: () => void }) {
  const t = useT();
  return (
    <SectionCard style={styles.card}>
      <ThemedText style={pp.h2} accessibilityRole="header">{t('proplus.assist.consent.title')}</ThemedText>
      <ThemedText style={pp.muted}>{t('proplus.assist.consent.body', { app: t('app.name') })}</ThemedText>
      {failed && <ThemedText style={pp.error}>{t('proplus.itinerary.consent.saveFailed')}</ThemedText>}
      <PrimaryButton title={t('proplus.assist.consent.agree')} onPress={onAgree} />
      <GhostButton title={t('proplus.assist.consent.decline')} tone="primary" onPress={onDecline} />
    </SectionCard>
  );
}

export function AssistDraftList({ drafts }: { drafts: readonly AssistDraftView[] }) {
  const t = useT();
  if (drafts.length === 0) return null;
  return (
    <>
      <ThemedText style={pp.h2} accessibilityRole="header">{t('proplus.assist.answer.proposals')}</ThemedText>
      {drafts.map((d) => (
        <SectionCard key={d.key}>
          {d.lines.map((line, n) => <ThemedText key={n} style={n === 0 ? pp.muted : undefined}>{line}</ThemedText>)}
        </SectionCard>
      ))}
    </>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing.sm },
});
