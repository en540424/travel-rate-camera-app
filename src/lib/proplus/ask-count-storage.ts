/**
 * PP-10 の層ごとの件数の保存（kv の `ask_route_counts_v1`。設計書 pp01-pp09-pp10 §3-8）。端末の外へ送らない。
 * 数え方・壊れた値の扱い・残す月（今月と前の月）は `countAsk`。読めない・書けない時は数えないだけで、画面の動きは止めない。
 */
import { Storage } from 'expo-sqlite/kv-store';

import type { AskCount } from './ask-count-events-core';
import { countAsk } from './ask-route-core';

export const ASK_COUNTS_KEY = 'ask_route_counts_v1';

/** 読んで足して書くのを 1 件ずつ（並ぶと件数が消える） */
let tail: Promise<void> = Promise.resolve();

async function add(count: AskCount, month: string): Promise<void> {
  try {
    const raw = await Storage.getItemAsync(ASK_COUNTS_KEY);
    let saved: unknown = null;
    try {
      saved = raw === null ? null : JSON.parse(raw);
    } catch {
      // 壊れていれば 0 から
    }
    await Storage.setItemAsync(ASK_COUNTS_KEY, JSON.stringify(countAsk(saved, { ...count, month })));
  } catch {
    // 数えられなくても何もしない
  }
}

/** `now` は端末の時刻（月だけを使う） */
export function recordAskCount(count: AskCount, now: Date = new Date()): Promise<void> {
  const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  tail = tail.then(() => add(count, month));
  return tail;
}
