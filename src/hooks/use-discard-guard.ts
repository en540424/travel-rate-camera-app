/**
 * 入力がある画面から戻る時の確認（H-X50・2026-12-22 Human 決定）。ボタンの文は、合わない画面だけ `keep`・`leave` で替える。
 * `usePreventRemove` は、標準の戻るボタン・スワイプ・Android の戻る・`router.back`／`replace` で画面が外れる前に、ここへ戻す。
 * 「破棄」は受け取った action を流す。止めるかの判断は呼ぶ側の純粋関数。
 * - `source: undefined` を先に置く：画面の `dispatch` は、`source` の無い action にこの画面の key を足す。直接開いた時の `router.replace` は外側の Stack が対象で、
 *   この key が付くと「見つからない＝何も変わらない」になり出られない。元の action に `source` があればそれが残る
 * - 「破棄」は、この画面が並びに残り（unmount で見る。`getState()` は Stack ごと外れた後も始めの並びを返す）、前面で聞いたなら今も前面の時だけ流す（古い「破棄」で別の画面を閉じない）
 * - 「続ける」なら移らなかったので、「記録として保存」で渡す途中の名前を捨てる（後でカメラへ行った時に入らないように）
 * 外からのリンクは上を通らないので、`useUnsavedScreen` にも登録する。`discard` は、リンクの「破棄」で画面が残る時に入力を始めの形へ戻す。
 * 確認は `confirmDiscard` を通す（リンクの確認と 2 枚にしない）。
 * `holding` は保存の途中の印（`useUnsavedScreen` と同じ）。確認は出さず、外からのリンクと下タブの積み直しから画面を外させない。
 * この hook の本文は `hook-frozen-bodies.mjs` と文ごとに比べて固定している。
 */
import { useNavigation } from 'expo-router';
import { usePreventRemove } from 'expo-router/react-navigation';
import { useEffect, useRef } from 'react';
import { useUnsavedScreen } from '@/hooks/use-unsaved-screen';
import { useT, type MessageKey } from '@/i18n';
import { confirmDiscard } from '@/lib/discard-confirm';
import { recordNameDropper } from '@/stores/record-name-handoff';

export function useDiscardGuard(active: boolean, keys: { title: MessageKey; body: MessageKey; keep?: MessageKey; leave?: MessageKey }, discard?: () => void, holding?: () => boolean): void {
  const t = useT();
  const navigation = useNavigation();
  const inStack = useRef(true);
  useEffect(() => {
    inStack.current = true;
    return () => {
      inStack.current = false;
    };
  }, []);
  useUnsavedScreen(active, { discard, holding });
  usePreventRemove(active, ({ data }) => {
    // 戻る時は画面が外れるので、入力は戻さない
    const front = navigation.isFocused();
    confirmDiscard(
      t,
      () => {
        if (inStack.current && (!front || navigation.isFocused())) navigation.dispatch({ source: undefined, ...data.action });
      },
      { discard: () => {}, keys, stay: recordNameDropper() },
    );
  });
}
