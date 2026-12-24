/**
 * PP-09 AI の相談の画面の部品。何を出すか・押せるかは `lib/proplus/assist-screen-core.ts` が決め、ここは描くだけ。
 * 送る内容・答え・案の文は、切らず（`numberOfLines` を付けない）、ただの文字として出す（リンクにしない）。
 */
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { Chip, joinSubParts, LinkRow, Notice, pp, ProPlusAnnounce, ProPlusError } from '@/components/proplus/proplus-ui';
import { ThemedText } from '@/components/themed-text';
import { FormInput } from '@/components/ui/FormInput';
import { GhostButton } from '@/components/ui/GhostButton';
import { PrimaryButton } from '@/components/ui/PrimaryButton';
import { SecondaryButton } from '@/components/ui/SecondaryButton';
import { SectionCard } from '@/components/ui/SectionCard';
import { PACKING_CATEGORIES } from '@/config/proplus-limits';
import { Announce } from '@/hooks/use-announce';
import { useT, type MessageKey } from '@/i18n';
import type { AssistDraftPatch } from '@/lib/proplus/assist-flow-core';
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
        return <ThemedText key={line.key} accessibilityRole={line.kind === 'heading' ? 'header' : undefined} style={line.kind === 'heading' ? pp.h2 : line.muted ? pp.muted : undefined}>{line.text}</ThemedText>;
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
      {reason !== null && <ProPlusError quiet={reason === t('proplus.ui.loading')}>{reason}</ProPlusError>}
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
      {view.quota !== null && <Announce message={view.quota.join('\n')} />}
      {view.check && <SecondaryButton title={t('proplus.assist.quota.check')} onPress={onRetryQuota} />}
      {view.failure !== null && (
        <>
          <Notice tone="danger">{view.failure}</Notice>
          <SecondaryButton title={t('aiTranslate.recovery.retry')} onPress={onRetryQuota} />
        </>
      )}
      {view.reason !== null && <Notice tone="danger">{view.reason}</Notice>}
      {view.waiting && <ThemedText style={pp.muted} accessibilityLiveRegion="polite">{t('proplus.assist.error.busy')}</ThemedText>}
      {view.waiting && <Announce message={t('proplus.assist.error.busy')} />}
      <PrimaryButton title={t('proplus.assist.send')} onPress={onSend} disabled={!view.enabled} />
      <GhostButton title={t('proplus.assist.stop')} tone="primary" onPress={onCancel} />
    </>
  );
}

export function AssistConsentBox({ failed, attempt, onAgree, onDecline }: { failed: boolean; attempt?: number; onAgree: () => void; onDecline: () => void }) {
  const t = useT();
  return (
    <SectionCard style={styles.card}>
      <ThemedText style={pp.h2} accessibilityRole="header">{t('proplus.assist.consent.title')}</ThemedText>
      <ThemedText style={pp.muted}>{t('proplus.assist.consent.body', { app: t('app.name') })}</ThemedText>
      {failed && <ProPlusError token={attempt}>{t('proplus.itinerary.consent.saveFailed')}</ProPlusError>}
      <PrimaryButton title={t('proplus.assist.consent.agree')} onPress={onAgree} />
      <GhostButton title={t('proplus.assist.consent.decline')} tone="primary" onPress={onDecline} />
    </SectionCard>
  );
}

/** 案の下の文。誤りは案ごとには読まない（件数分が重なる）。保存の前の確認では、`AssistSaveConfirm` がまとめて読む */
function DraftMessages({ view }: { view: AssistDraftView }) {
  return (
    <>
      {view.notes.map((text, n) => <ThemedText key={`n${n}`} style={pp.muted}>{text}</ThemedText>)}
      {view.warnings.map((text, n) => <ThemedText key={`w${n}`} style={pp.warn}>{text}</ThemedText>)}
      <ProPlusError quiet>{view.errors}</ProPlusError>
    </>
  );
}

/** 案の一覧。選ぶ印は、保存できて未保存の案だけ */
export function AssistDraftList({ drafts, onToggle }: { drafts: readonly AssistDraftView[]; onToggle: (key: string) => void }) {
  const t = useT();
  if (drafts.length === 0) return null;
  return (
    <>
      <ThemedText style={pp.h2} accessibilityRole="header">{t('proplus.assist.answer.proposals')}</ThemedText>
      {drafts.map((d) => {
        const mark = t(d.selected ? 'proplus.assist.draft.selected' : 'proplus.assist.draft.select');
        return (
          <SectionCard key={d.key} style={styles.card}>
            <ThemedText style={pp.muted}>{d.head}</ThemedText>
            {d.lines.map((line, n) => <ThemedText key={n}>{line}</ThemedText>)}
            <DraftMessages view={d} />
            {d.done !== null && <ThemedText style={pp.muted}>{d.done}</ThemedText>}
            {d.selectable && (
              <View style={pp.chips}>
                <Chip label={mark} accessibilityLabel={joinSubParts([mark, d.head, d.name], t)} selected={d.selected} onPress={() => onToggle(d.key)} />
              </View>
            )}
          </SectionCard>
        );
      })}
    </>
  );
}

const CATEGORY_KEY = (v: string) => `proplus.lists.category.${v}` as MessageKey;

/** 保存の前の確認：選んだ案だけ。持ち物の題と分類、メモの題と本文は直せる */
export function AssistSaveConfirm({ drafts, saveLabel, canSave, busy, keyboardBarId, onEdit, onSave, onBack }: {
  drafts: readonly AssistDraftView[]; saveLabel: string; canSave: boolean; busy: boolean; keyboardBarId: string;
  onEdit: (key: string, patch: AssistDraftPatch) => void; onSave: () => void; onBack: () => void;
}) {
  const t = useT();
  return (
    <>
      <ThemedText style={pp.h2} accessibilityRole="header">{t('proplus.assist.save.heading')}</ThemedText>
      {drafts.map((d) => {
        const { edit } = d;
        return (
          <SectionCard key={d.key} style={styles.card}>
            <ThemedText style={pp.muted}>{d.head}</ThemedText>
            {edit === null && d.lines.map((line, n) => <ThemedText key={n}>{line}</ThemedText>)}
            {edit?.kind === 'add_item' && (
              <>
                <FormInput label={t('proplus.lists.field.title')} accessibilityLabel={t('proplus.lists.field.title')} value={edit.title}
                  onChangeText={(title) => onEdit(d.key, { title })} editable={!busy} inputAccessoryViewID={keyboardBarId} />
                <ThemedText style={pp.muted}>{t('proplus.lists.field.category')}</ThemedText>
                <View style={pp.chips}>
                  <Chip label={t('proplus.lists.category.none')} selected={edit.category === ''} onPress={() => onEdit(d.key, { category: null })} />
                  {PACKING_CATEGORIES.map((c) => <Chip key={c} label={t(CATEGORY_KEY(c))} selected={edit.category === c} onPress={() => onEdit(d.key, { category: c })} />)}
                </View>
              </>
            )}
            {edit?.kind === 'add_note' && (
              <>
                <FormInput label={t('proplus.notes.field.title')} accessibilityLabel={t('proplus.notes.field.title')} value={edit.title}
                  onChangeText={(title) => onEdit(d.key, { title })} editable={!busy} inputAccessoryViewID={keyboardBarId} />
                <FormInput label={t('proplus.notes.field.body')} accessibilityLabel={t('proplus.notes.field.body')} value={edit.body}
                  onChangeText={(body) => onEdit(d.key, { body })} editable={!busy} multiline inputAccessoryViewID={keyboardBarId} />
              </>
            )}
            <DraftMessages view={d} />
          </SectionCard>
        );
      })}
      <ProPlusAnnounce lines={drafts.flatMap((d) => d.errors)} kinds={drafts.flatMap((d) => d.errors.map((text) => `${d.key}:${text}`))} />
      <PrimaryButton title={saveLabel} onPress={onSave} loading={busy} disabled={!canSave} />
      <GhostButton title={t('proplus.assist.save.back')} tone="primary" onPress={onBack} disabled={busy} />
    </>
  );
}

/** 保存の後：入れた物・取り消し・行き先・取り消しの結果 */
export function AssistSavedBox({ added, canUndo, destinations, undone, onUndo }: {
  added: readonly string[]; canUndo: boolean; destinations: readonly { key: string; title: string; href: AssistHref }[]; undone: readonly string[]; onUndo: () => void;
}) {
  const t = useT();
  if (added.length === 0 && destinations.length === 0 && undone.length === 0) return null;
  return (
    <SectionCard style={styles.card}>
      <View accessibilityLiveRegion="polite" style={styles.card}>
        {undone.map((text, n) => <ThemedText key={`u${n}`}>{text}</ThemedText>)}
        {added.map((text, n) => <ThemedText key={`a${n}`}>{text}</ThemedText>)}
      </View>
      <Announce message={[...undone, ...added].join('\n')} />
      {canUndo && (
        <>
          <SecondaryButton title={t('proplus.assist.saved.undo')} onPress={onUndo} />
          <ThemedText style={pp.muted}>{t('proplus.assist.saved.undoNote')}</ThemedText>
        </>
      )}
      {destinations.map((d) => <LinkRow key={d.key} title={d.title} sub="" onPress={() => openAssistHref(d.href)} />)}
    </SectionCard>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing.sm },
});
