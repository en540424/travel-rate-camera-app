/**
 * 未保存の「破棄しますか？」（下タブ・外からのリンク・記録の編集の戻るで使う）。Alert は 1 つだけで、出ている間の次の依頼は行き先を差し替える。
 */
import { Alert } from 'react-native';

import { getT, type TypedTranslator } from '@/i18n';
import { useUnsavedChangesStore } from '@/stores/unsaved-changes-store';

type Pending = { leave: () => void; stay?: () => void; discard: () => void };

let pending: Pending | null = null;
let showing = false;

function answer(discard: boolean): void {
  showing = false;
  const next = pending;
  pending = null;
  if (!next) return;
  if (!discard) return next.stay?.();
  next.discard();
  next.leave();
}

function discardAll(): void {
  // 下タブ移動では編集画面がアンマウントされないため、編集画面が登録した
  // revert処理を呼んで下書きを読み込み時点へ戻す（未保存の写真fileの削除を含む）。
  // これを省くと「破棄」したのに編集中の値が画面に残り続ける。
  useUnsavedChangesStore.getState().discardHandler?.();
  useUnsavedChangesStore.getState().setHasUnsavedChanges(false);
}

/** 前に待っていた依頼をやめる（出ている Alert は閉じられないので、押しても何も起きない） */
function drop(): void {
  pending?.stay?.();
  pending = null;
}

/** 「破棄」なら下書きを戻して（`discard`。既定は未保存の画面の全部）`leave`、「続ける」か次の依頼が来たら `stay` */
export function confirmDiscard(t: TypedTranslator, leave: () => void, stay?: () => void, discard: () => void = discardAll): void {
  drop();
  pending = { leave, stay, discard };
  if (showing) return;
  Alert.alert(t('itemEdit.alert.discard.title'), t('itemEdit.alert.discard.body'), [
    { text: t('itemEdit.alert.discard.keep'), style: 'cancel', onPress: () => answer(false) },
    { text: t('itemEdit.alert.discard.confirm'), style: 'destructive', onPress: () => answer(true) },
  ]);
  showing = true;
}

/**
 * 開いている間に届いたリンクの行き先 `to` を、通してよいか決める（`+native-intent`）。`null` は今の画面のまま。
 * - 保存の途中：聞かずに捨てる（保存の続きが、行き先の画面を戻る事と、書き途中の下書きを差し替える事を防ぐ）
 * - 未保存が無い：`to` を同期でそのまま返す
 * - 未保存が在る：聞いてから（Promise）
 */
export function holdLinkIfUnsaved(to: string): string | null | Promise<string | null> {
  const store = useUnsavedChangesStore.getState();
  if (store.isHolding()) return null;
  if (!store.hasUnsavedChanges && !store.hasDirtyScreen()) {
    drop();
    return to;
  }
  return new Promise((resolve) => {
    try {
      confirmDiscard(getT(), () => resolve(to), () => resolve(null));
    } catch {
      // 聞けない時は移らない（書きかけを守る）
      resolve(null);
    }
  });
}
