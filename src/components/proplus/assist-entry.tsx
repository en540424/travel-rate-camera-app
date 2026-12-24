/**
 * PP-09 単位 D：各画面の「AI で提案」（設計書 design/pp09-consult-screen-design-2026-12.md §5）。
 * 出すかの条件（相談の入口と同じ `canConsult` と、開いた先で送る物が在ること）と行き先は、ここ 1 か所。画面は「どの旅行・どの用途・どのメモか」だけを決める。
 * ここは画面を開くだけで、通信も読み取りもしない（手元の値を読むだけ）。
 */
import { router } from 'expo-router';
import { useRef } from 'react';

import { pp } from '@/components/proplus/proplus-ui';
import { ThemedText } from '@/components/themed-text';
import { GhostButton } from '@/components/ui/GhostButton';
import { canConsult } from '@/config/assist-gate';
import { useProPlusAccess } from '@/hooks/use-proplus';
import { useT } from '@/i18n';
import { assistEntryHasMaterial, type AssistRouteUse } from '@/lib/proplus/assist-screen-core';
import { createTapGate } from '@/lib/proplus/screen-flow-core';
import { useProPlusStore } from '@/stores/proplus-store';

/** 直しかけが在る時は、送るのは保存済みの物だけなので、ボタンの代わりにそう言う */
export function AssistEntry({ consultTripId, use, noteId, noteBody, tripDates = null }: {
  /** その画面が今出している旅行。無ければ出さない */
  consultTripId: number | null;
  use: AssistRouteUse; noteId?: string;
  /** 直しかけの本文。在れば、ボタンの代わりに「保存すると使える」と言う */
  noteBody?: string;
  /** 旅行の日付（持ち物の提案の材料） */
  tripDates?: { startDate: string | null; endDate: string | null } | null;
}) {
  const t = useT();
  const access = useProPlusAccess();
  // `useProPlusData` は呼ばない（開いた時の読み直しが、門が閉じている時にも画面の知らせを消すことがある）
  const loadStatus = useProPlusStore((s) => s.loadStatus);
  const deleteIncomplete = useProPlusStore((s) => s.deleteIncomplete);
  const data = useProPlusStore((s) => s.data);
  const tapGate = useRef(createTapGate(Date.now));
  if (consultTripId === null || !canConsult(access, loadStatus, deleteIncomplete)) return null;
  if (!assistEntryHasMaterial({ use, data, tripId: consultTripId, tripDates, noteId, noteBody })) return null;
  if (noteBody !== undefined) return <ThemedText style={pp.muted}>{t('proplus.assist.entry.saveFirst')}</ThemedText>;
  const open = () => {
    if (!tapGate.current.tap()) return;
    router.push({ pathname: '/proplus/assist', params: { tripId: String(consultTripId), use, ...(noteId === undefined ? {} : { noteId }) } });
  };
  return <GhostButton title={t('proplus.assist.entry.button')} tone="primary" onPress={open} />;
}
