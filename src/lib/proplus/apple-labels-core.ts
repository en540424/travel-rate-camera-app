/**
 * ウィジェット・Watch・文字盤の文（単位 AW-03・設計書 pp12-16 §3-6）。射影（`apple-projection-core.ts`）の `labels` に渡す文の入れ物を作る純粋な関数。
 * 辞書（`src/i18n/dict`）は呼び手が `LabelTranslate`（`translate(dicts, lang, key, params)` に辞書と言語を束縛した関数）として渡す。
 * ここは辞書を import しない（`react-native`・expo・通信・async・時計も使わない）。**まだどの画面からも呼ばない**（つなぐのは AW-04）。
 *
 * ■ 鍵と辞書のキーの対応（`LABEL_DICT_KEYS`）
 * 射影の core が `labels` から引く鍵（`LABEL_KEYS` の22個）を、辞書のキーに1つずつ対応させる。
 * - 既にある文で足りる物は新しく作らず既存のキーを使う（タブ名・持ち物リスト・買い物リスト・リマインダー・今日・予定・準備中）。
 *   用語はアプリの今の文にそろう（記録でなく「履歴」・すべて・さらに n 件 など：H-X38 ①）
 * - 新しい文は `proplus.companion.*`（射影の `labels` に入る文）。
 * - ネイティブが射影を受け取る前・射影が読めない時に自分で出す文は `apple.*`（`NATIVE_DICT_KEYS`。生成の道具 `scripts/apple/gen-strings.mjs` が将来これを読む：設計 §3-6・§7-1 AW-03 の残り。まだ無い）。
 *   JS の `labels` には入らない（残り時間・同期の前・最終同期・版が新しい・期限切れ・「iPhone のアプリで編集」・「旅行の準備」）
 *
 * ■ 守ること
 * - 固定の文：locked の案内・見出し・空の文は引数を渡さずに引く（辞書の固定の文だけ。利用者の入力・件数が入る道を作らない）。
 *   引数を渡すのは件数（`list.packing.unchecked`・`list.shopping.unchecked` の `count`：そのリストの未チェックの数）だけで、有限の0以上の整数に直す
 * - 辞書に無い・引けない・空の文は、core が鍵の名前へ倒す（例外にしない）。ここでも例外を投げない
 */
import type { LabelKey, LabelParams, LabelSource } from './apple-projection-core';

/** 辞書を引く関数（`translate(dicts, language, key, params)` に辞書と言語を束縛した物） */
export type LabelTranslate = (key: string, params?: LabelParams) => string;

/** 射影の鍵 → 辞書のキー（全部の鍵に1つずつ。試験が `LABEL_KEYS` と過不足なく一致する事を確かめる） */
export const LABEL_DICT_KEYS: Readonly<Record<LabelKey, string>> = {
  'quick.camera': 'tabs.camera',
  'quick.translate': 'tabs.translation',
  'quick.history': 'tabs.history',
  'quick.calendar': 'tabs.calendar',
  'list.packing': 'proplus.lists.packing.title',
  'list.shopping': 'proplus.lists.shopping.title',
  'list.packing.unchecked': 'proplus.companion.uncheckedCount',
  'list.shopping.unchecked': 'proplus.companion.uncheckedCount',
  'today.title': 'proplus.companion.todayTitle',
  'today.next': 'proplus.companion.nextEvent',
  'empty.events': 'proplus.companion.emptyEvents',
  'empty.reminders': 'proplus.reminders.empty.title',
  'empty.packing': 'proplus.companion.emptyPacking',
  'empty.shopping': 'proplus.companion.emptyShopping',
  'watch.today': 'date.today',
  'watch.schedule': 'proplus.search.group.events',
  'watch.reminders': 'proplus.reminders.title',
  'watch.packing': 'proplus.lists.packing.title',
  'watch.shopping': 'proplus.lists.shopping.title',
  'locked.upsell': 'proplus.companion.lockedUpsell',
  'locked.expired': 'proplus.companion.lockedExpired',
  'locked.hidden': 'proplusPlans.badge.preparing',
  'trimmed.partial': 'proplus.companion.partial',
};

/** ネイティブが自分で出す文（`apple.*`）。JS の `labels` には入らない。引数の名前は `{count}`（分）・`{h}`・`{m}`（時間・分）・`{time}`（最終同期） */
export const NATIVE_DICT_KEYS = [
  'apple.inMinutes', 'apple.inHoursMinutes', 'apple.noSnapshot', 'apple.expired', 'apple.newerVersion', 'apple.tripPrep', 'apple.lastSync', 'apple.editInApp',
] as const;
export type NativeDictKey = (typeof NATIVE_DICT_KEYS)[number];

/** 引数を取る鍵（リストごとの未チェックの件数だけ）。それ以外の鍵は引数なしで引く（固定の文） */
const COUNT_KEYS: readonly LabelKey[] = ['list.packing.unchecked', 'list.shopping.unchecked'];

/** 件数：有限の0以上の整数。それ以外（`params` が null・undefined・件数が数でない・読むと投げる）は0。投げない */
function countOf(params: LabelParams | null | undefined): number {
  try {
    const n: unknown = params?.count;
    return typeof n === 'number' && Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
  } catch {
    return 0;
  }
}

/**
 * 射影の `labels` に渡す入れ物（`LabelSource` の関数）。`t` は辞書を引く関数。
 * 鍵が `LABEL_KEYS` に無い時は鍵の名前を返す（core が文として使う）。
 */
export function buildAppleLabels(t: LabelTranslate): LabelSource {
  return (key, params) => {
    if (!Object.prototype.hasOwnProperty.call(LABEL_DICT_KEYS, key)) return key;
    const dictKey = LABEL_DICT_KEYS[key];
    return COUNT_KEYS.includes(key) ? t(dictKey, { count: countOf(params) }) : t(dictKey);
  };
}
