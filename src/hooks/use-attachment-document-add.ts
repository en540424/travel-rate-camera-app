/**
 * 添付の PDF・ファイルの追加の流れ（PP-07）を、React の状態・store の `addAttachmentFile`・画面遷移に結ぶ**薄い** hook（`use-attachment-image-add.ts` と同じ作り）。
 * 違いは 2 段な事：「選ぶ」（題名の初めの値がファイル名。画面に残る）→「追加」。判断は `lib/proplus/attachments-file-core.ts`（`runFilePick`・`runFileAdd`）、
 * 部品の有無は `lib/proplus/document-picker-bridge.ts`（無ければ入口を出さない）。`cache` の写しは `keeper` が消す。
 * この hook の本文は `hook-frozen-bodies.mjs` と文ごとに比べて固定している。ファイル名・URI・中身をログへ出さない。
 */
import { router, useFocusEffect, useNavigation, type Href } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';

import { useTripReader } from '@/hooks/use-trip-reader';
import { useT } from '@/i18n';
import { runFileAdd, runFilePick, type PickedDocument } from '@/lib/proplus/attachments-file-core';
import { documentPickerBridge } from '@/lib/proplus/document-picker-bridge';
import type { AttachmentOwner } from '@/lib/proplus/proplus-v2-core';
import { buildApplyFlowDeps, createBusyGate, createLeaveDeferral, resumeDeferredLeave, runApplyFlow, type FlowTools } from '@/lib/proplus/screen-flow-core';
import { useProPlusStore } from '@/stores/proplus-store';

/** 「ファイル」の入口を出してよいか（部品の無い開発用アプリ・Web では出さない） */
export function documentAddAvailable(): boolean {
  return documentPickerBridge() !== null;
}

export function useAttachmentDocumentAdd(args: { fallback?: Href } = {}) {
  const t = useT();
  const navigation = useNavigation();
  const addAttachmentFile = useProPlusStore((s) => s.addAttachmentFile);
  const { readAllTrips } = useTripReader();
  const gate = useRef(createBusyGate());
  const deferral = useRef(createLeaveDeferral());
  const fallback = useRef<Href>('/proplus/attachments');
  useEffect(() => {
    fallback.current = args.fallback ?? '/proplus/attachments';
  });
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [, setDeleting] = useState(false);
  const fallbackError = t('proplus.error.saveFailed');
  const unavailableError = t('proplus.error.tripGone');

  const tools = useCallback((): FlowTools<Href> => ({
    gate: gate.current,
    deferral: deferral.current,
    readTrips: readAllTrips,
    isFocused: () => navigation.isFocused(),
    getStackIndex: () => navigation.getState()?.index,
    getFallback: () => fallback.current,
    back: () => router.back(),
    replace: (href) => router.replace(href),
    fallbackError,
    unavailableError,
    setBusy,
    setErrors,
    setDeleting,
    consumeShared: () => {}, // 共有の受け箱は使わない（`sharedItemId` を渡さない）
  }), [readAllTrips, navigation, fallbackError, unavailableError]);

  useFocusEffect(useCallback(() => {
    resumeDeferredLeave(tools());
  }, [tools]));

  /** 選んだ写しを返す先は `onPicked`。画面がもう無ければ、呼ばれた側が `release` する */
  const pick = useCallback((onPicked: (file: PickedDocument) => void): void => {
    const bridge = documentPickerBridge();
    if (bridge === null) return;
    void runApplyFlow(buildApplyFlowDeps(tools(), async () => {
      const outcome = await runFilePick(bridge.port, bridge.keeper, t);
      if (outcome.kind === 'rejected') return { ok: false, errors: [outcome.message] };
      if (outcome.kind === 'picked') onPicked(outcome.file);
      return { ok: true, stay: true };
    }, {}));
  }, [tools, t]);

  const release = useCallback((uri: string): void => {
    void documentPickerBridge()?.keeper.release(uri);
  }, []);

  /** 写しがもう使えなくなった時は `onDiscard` */
  const add = useCallback((req: { tripId: number; owner: AttachmentOwner; title: string }, file: PickedDocument, onDiscard: () => void): void => {
    const bridge = documentPickerBridge();
    if (bridge === null) return;
    // 旅行の確かめの間に画面を離れても、写しは流れが終わるまで消さない
    void bridge.keeper.use(file.uri, () => runApplyFlow(buildApplyFlowDeps(
      tools(),
      async () => {
        const result = await runFileAdd({ stat: bridge.port.stat, add: addAttachmentFile }, file, req, t);
        if (result.discard) {
          await bridge.keeper.release(file.uri);
          onDiscard();
        }
        return result;
      },
      { leaveOnSuccess: true, requireTripId: req.tripId },
    )));
  }, [addAttachmentFile, tools, t]);

  return { busy, errors, pick, add, release };
}
