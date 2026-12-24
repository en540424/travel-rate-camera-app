/**
 * PP-09 単位 D：各画面の「AI で提案」（設計書 design/pp09-consult-screen-design-2026-12.md §5）。
 * 出すかの条件（相談の入口と同じ `canConsult`）と行き先は、ここ 1 か所。画面は「どの旅行・どの用途・どのメモか」と、材料が在るかだけを決める。
 * ここは画面を開くだけで、通信も読み取りもしない。
 */
import { router } from 'expo-router';
import { useRef } from 'react';

import { pp } from '@/components/proplus/proplus-ui';
import { ThemedText } from '@/components/themed-text';
import { GhostButton } from '@/components/ui/GhostButton';
import { canConsult } from '@/config/assist-gate';
import { useProPlusAccess, useProPlusData } from '@/hooks/use-proplus';
import { useT } from '@/i18n';
import type { AssistRouteUse } from '@/lib/proplus/assist-screen-core';
import { createTapGate } from '@/lib/proplus/screen-flow-core';

/** `unsaved`＝直しかけが在る（送るのは保存済みの物だけなので、ボタンの代わりにそう言う） */
export function AssistEntry({ consultTripId, use, noteId, unsaved = false }: {
  /** その画面が今出している旅行。無ければ出さない */
  consultTripId: number | null;
  use: AssistRouteUse; noteId?: string; unsaved?: boolean;
}) {
  const t = useT();
  const access = useProPlusAccess();
  const { loadStatus, deleteIncomplete } = useProPlusData();
  const tapGate = useRef(createTapGate(Date.now));
  if (consultTripId === null || !canConsult(access, loadStatus, deleteIncomplete)) return null;
  if (unsaved) return <ThemedText style={pp.muted}>{t('proplus.assist.entry.saveFirst')}</ThemedText>;
  const open = () => {
    if (!tapGate.current.tap()) return;
    router.push({ pathname: '/proplus/assist', params: { tripId: String(consultTripId), use, ...(noteId === undefined ? {} : { noteId }) } });
  };
  return <GhostButton title={t('proplus.assist.entry.button')} tone="primary" onPress={open} />;
}
