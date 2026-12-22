/**
 * 入力がある画面から戻る時の確認（H-X50・2026-12-22 Human 決定。今は「貼り付けて追加」だけが使う）。
 * `usePreventRemove` は、標準の戻るボタン・スワイプ・Android の戻る・`router.back`／`replace` で画面が外れる前に、ここへ戻す。
 * 「破棄」は受け取った action をそのまま流す。止めるかの判断は呼ぶ側の純粋関数。
 * この hook の本文は `hook-frozen-bodies.mjs` と文ごとに比べて固定している。
 */
import { useNavigation } from 'expo-router';
import { usePreventRemove } from 'expo-router/react-navigation';
import { Alert } from 'react-native';

import { useT, type MessageKey } from '@/i18n';

export function useDiscardGuard(active: boolean, keys: { title: MessageKey; body: MessageKey }): void {
  const t = useT();
  const navigation = useNavigation();
  usePreventRemove(active, ({ data }) => {
    Alert.alert(t(keys.title), t(keys.body), [
      { text: t('itemEdit.alert.discard.keep'), style: 'cancel' },
      { text: t('itemEdit.alert.discard.confirm'), style: 'destructive', onPress: () => navigation.dispatch(data.action) },
    ]);
  });
}
