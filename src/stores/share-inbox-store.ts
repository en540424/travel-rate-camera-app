/**
 * PP-09-C の C1：受け箱の今の中身（画面が件数と 1 件目を読む）と、消す口。読む契機は `hooks/use-share-inbox.ts`。
 * 消すのは：保存が成功した後（`use-apply-flow`）・利用者の「捨てる」（取り込みの画面）・14 日の期限（起動の時）。
 * 利用者の全データ／Pro+ のデータの削除は `proplus-store.ts` が口を直接呼ぶ
 */
import { create } from 'zustand';

import { shareInbox } from '@/lib/proplus/share-inbox';
import { expiredInboxNames, inboxItems, type InboxItem } from '@/lib/proplus/share-inbox-core';

type ShareInboxState = {
  items: readonly InboxItem[];
  /** この起動で保存・破棄した物。ファイルを消せなくても、もう出さない */
  consumed: ReadonlySet<string>;
};

export const useShareInboxStore = create<ShareInboxState>(() => ({ items: [], consumed: new Set<string>() }));

/** 読み直す。`canRead` が偽なら、ファイルに触らずに画面の一覧だけを空にする */
export function refreshShareInbox(canRead: boolean): void {
  const port = shareInbox();
  if (!port) return;
  const files = canRead ? port.read() : null;
  const { consumed } = useShareInboxStore.getState();
  // 前に消せなかった物は、もう一度消す
  for (const { name } of files ?? []) {
    if (!consumed.has(name)) continue;
    try {
      port.remove(name);
    } catch {
      // 次の読み直しで
    }
  }
  useShareInboxStore.setState({ items: files ? inboxItems(files, Date.now()).filter((i) => !consumed.has(i.id)) : [] });
}

/** 14 日の期限の片付け（権利に依らない）。消せなかった物は次の起動でもう一度 */
export function expireShareInbox(): void {
  const port = shareInbox();
  if (!port) return;
  for (const name of expiredInboxNames(port.read() ?? [], Date.now())) {
    try {
      port.remove(name);
    } catch {
      // 次の起動で
    }
  }
}

/** 1 件を消す（保存が成功した後・利用者の「捨てる」）。2 回目は何もしない。投げない */
export function consumeSharedItem(id: string): void {
  const { items, consumed } = useShareInboxStore.getState();
  if (consumed.has(id)) return;
  useShareInboxStore.setState({ items: items.filter((i) => i.id !== id), consumed: new Set(consumed).add(id) });
  try {
    shareInbox()?.remove(id);
  } catch {
    // ファイルは残る（14 日の期限で消える）
  }
}
