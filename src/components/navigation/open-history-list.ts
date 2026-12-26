/**
 * root の画面から履歴の一覧へ移る（旅行の一覧の「履歴を見る」）。履歴の面に詳細・編集を開いたままの時、`openTab`（`dismissTo`）は分かれ目が外の Stack なので、
 * 中の Stack には 2 枚目の一覧を積む。その時は、上の画面を閉じて履歴の面を前に出し、履歴の Stack を名指しで先頭へ戻す（下タブの「もう一度押し」と同じ `popToTop`）。
 * 書きかけの編集の画面は `beforeRemove` で確認を 1 回出す（「続ける」なら編集の画面が前に残る）。
 * 閉じるのは下タブ（`(tabs)`）の上に在る画面だけ。下タブの下にも画面が在る並び（ウィジェット・外のリンクで起動した後）で `dismissAll` を使うと、下タブごと消える。
 * 入れ子の引数の `pop`（`dismissTo` の `params`）は使わない：一覧は 1 枚になるが、`beforeRemove` を通らず書きかけが黙って消える。
 */
import { router } from 'expo-router';
import { StackActions, TabActions } from 'expo-router/react-navigation';

import { openTab } from '@/components/navigation/open-tab';
import { RECORDS_ROUTE } from '@/utils/records-tab-core';

type NavState = { key?: string; index?: number; routes: readonly { name: string; state?: NavState }[] };
type Container = { getRootState(): NavState | undefined; dispatch(action: { type: string; target?: string }): void };

/** `name` の route の state を、入れ子の中まで探す */
function stateOf(state: NavState | undefined, name: string): NavState | undefined {
  for (const route of state?.routes ?? []) {
    const found = route.name === name ? route.state : stateOf(route.state, name);
    if (found) return found;
  }
  return undefined;
}

/** 下タブを持つ Stack で、下タブの上に在る画面の枚数 */
function screensAboveTabs(state: NavState | undefined): number {
  const routes = state?.routes ?? [];
  const at = routes.findIndex((route) => route.name === '(tabs)');
  if (at >= 0) return routes.length - 1 - at;
  return routes.reduce((found, route) => found || screensAboveTabs(route.state), 0);
}

export function openHistoryList(container: Container): void {
  const tabs = stateOf(container.getRootState(), '(tabs)');
  const records = stateOf(tabs, RECORDS_ROUTE);
  const history = stateOf(records, 'history');
  if (!history?.key || (history.index ?? 0) === 0) {
    openTab('/history');
    return;
  }
  const above = screensAboveTabs(container.getRootState());
  if (above > 0) router.dismiss(above);
  container.dispatch({ ...TabActions.jumpTo(RECORDS_ROUTE), target: tabs?.key });
  container.dispatch({ ...TabActions.jumpTo('history'), target: records?.key });
  container.dispatch({ ...StackActions.popToTop(), target: history.key });
}
