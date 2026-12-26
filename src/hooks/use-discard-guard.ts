/**
 * 入力がある画面から戻る時の確認（H-X50・2026-12-22 Human 決定）。ボタンの文は、合わない画面だけ `keep`・`leave` で替える。
 * `usePreventRemove` は、標準の戻るボタン・スワイプ・Android の戻る・`router.back`／`replace` で画面が外れる前に、ここへ戻す。
 * 「破棄」は受け取った action を流す。止めるかの判断は呼ぶ側の純粋関数。
 * - `source: undefined` を先に置く：画面の `dispatch` は、`source` の無い action にこの画面の key を足す。直接開いた時の `router.replace` は外側の Stack が対象で、
 *   この key が付くと「見つからない＝何も変わらない」になり出られない。元の action に `source` があればそれが残る
 * - 前面でない時は流さない（確認が 2 つ重なって両方で破棄しても、2 画面戻らない）
 * 外からのリンクは上を通らないので、`useUnsavedScreen` にも登録する。
 * この hook の本文は `hook-frozen-bodies.mjs` と文ごとに比べて固定している。
 */
import { useNavigation } from 'expo-router';
import { usePreventRemove } from 'expo-router/react-navigation';
import { Alert } from 'react-native';

import { useUnsavedScreen } from '@/hooks/use-unsaved-screen';
import { useT, type MessageKey } from '@/i18n';

export function useDiscardGuard(active: boolean, keys: { title: MessageKey; body: MessageKey; keep?: MessageKey; leave?: MessageKey }): void {
  const t = useT();
  const navigation = useNavigation();
  useUnsavedScreen(active);
  usePreventRemove(active, ({ data }) => {
    Alert.alert(t(keys.title), t(keys.body), [
      { text: t(keys.keep ?? 'itemEdit.alert.discard.keep'), style: 'cancel' },
      { text: t(keys.leave ?? 'itemEdit.alert.discard.confirm'), style: 'destructive', onPress: () => { if (navigation.isFocused()) navigation.dispatch({ source: undefined, ...data.action }); } },
    ]);
  });
}
