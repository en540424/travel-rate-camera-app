/**
 * PP-09-C の C1：受け箱を読む契機（起動・前面に戻った時・権利の確認が済んだ時）。ルートの layout に `<ShareInboxBoot />` を 1 つ置く。
 * 期限の片付けは起動の時に 1 回（権利に依らない）。**受け箱が無い環境（今の全部の Build）では、何も購読せず・読まない**
 */
import { createElement, useCallback, useEffect, useRef, type ReactElement } from 'react';
import { AppState } from 'react-native';

import { useProPlusAccess } from '@/hooks/use-proplus';
import { shareInbox } from '@/lib/proplus/share-inbox';
import { canReadInbox } from '@/lib/proplus/share-inbox-core';
import { useProPlusStore } from '@/stores/proplus-store';
import { usePurchasesStore } from '@/stores/purchases-store';
import { expireShareInbox, refreshShareInbox } from '@/stores/share-inbox-store';

export function ShareInboxBoot(): ReactElement | null {
  return shareInbox() ? createElement(Running) : null;
}

function Running(): null {
  const access = useProPlusAccess();
  const initialized = usePurchasesStore((s) => s.isInitialized);
  const data = useProPlusStore((s) => s.data);
  const loadState = useProPlusStore((s) => s.loadStatus.status);
  const unsure = useProPlusStore((s) => s.deleteIncomplete || s.saveUnknown);
  const accessRef = useRef(access);
  useEffect(() => {
    accessRef.current = access;
  }, [access]);

  const refresh = useCallback(() => {
    const { loadStatus, deleteIncomplete, saveUnknown } = useProPlusStore.getState();
    const { isInitialized } = usePurchasesStore.getState();
    refreshShareInbox(canReadInbox({ isInitialized, access: accessRef.current, loadStatus, deleteIncomplete, saveUnknown }));
  }, []);

  useEffect(() => {
    expireShareInbox();
  }, []);

  // `data` も見る：Pro+ のデータの削除の後に、件数を古いままにしない
  useEffect(() => {
    refresh();
  }, [access, initialized, data, loadState, unsure, refresh]);

  useEffect(() => {
    let last = AppState.currentState;
    const app = AppState.addEventListener('change', (next) => {
      const back = last !== 'active' && next === 'active';
      last = next;
      if (back) refresh();
    });
    return () => app.remove();
  }, [refresh]);

  return null;
}
