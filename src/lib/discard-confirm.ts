/**
 * 未保存の「破棄しますか？」（下タブ・戻る・外からのリンクで使う）。
 * 利用者が押した物（下タブ・戻る）は、前の確認が出たままのはずでも新しい Alert を出す（答えなしに消えると、以後が全部黙って飲まれるため）。
 * リンクだけは、出ている Alert の行き先を差し替える。古い Alert のボタンと閉じた知らせは何もしない。
 */
import { Alert } from 'react-native';

import { getT, type MessageKey, type TypedTranslator } from '@/i18n';
import { useUnsavedChangesStore } from '@/stores/unsaved-changes-store';

type Pending = { leave: () => void; stay?: () => void; discard: () => void };
type Keys = { title: MessageKey; body: MessageKey; keep?: MessageKey; leave?: MessageKey };

export interface ConfirmOptions {
  /** 「続ける」・閉じた・次の依頼が来た時 */
  stay?: () => void;
  /** 「破棄」の時の戻し方。既定は下タブ用（下タブが聞く画面だけ戻す） */
  discard?: () => void;
  /** 画面ごとの文 */
  keys?: Keys;
}

const DISCARD_KEYS: Keys = { title: 'itemEdit.alert.discard.title', body: 'itemEdit.alert.discard.body' };

let pending: Pending | null = null;
/** 今の Alert の番号（0 は出ていない） */
let shown = 0;
let count = 0;

function answer(id: number, discard: boolean): void {
  if (id !== shown) return;
  shown = 0;
  const next = pending;
  pending = null;
  if (!next) return;
  if (!discard) return next.stay?.();
  next.discard();
  next.leave();
}

function discardTabScreens(): void {
  // 下タブ移動では編集画面がアンマウントされないため、編集画面が登録した
  // revert処理を呼んで下書きを読み込み時点へ戻す（未保存の写真fileの削除を含む）。
  // これを省くと「破棄」したのに編集中の値が画面に残り続ける。
  useUnsavedChangesStore.getState().discardHandler?.();
  useUnsavedChangesStore.getState().setHasUnsavedChanges(false);
}

/** 外からのリンク：戻せる画面を全部戻す */
function discardAll(): void {
  useUnsavedChangesStore.getState().discardScreens();
  useUnsavedChangesStore.getState().setHasUnsavedChanges(false);
}

/** 前に待っていた依頼をやめる */
function drop(): void {
  pending?.stay?.();
  pending = null;
}

function show(t: TypedTranslator, keys: Keys): void {
  const id = ++count;
  shown = id;
  try {
    Alert.alert(
      t(keys.title),
      t(keys.body),
      [
        { text: t(keys.keep ?? 'itemEdit.alert.discard.keep'), style: 'cancel', onPress: () => answer(id, false) },
        { text: t(keys.leave ?? 'itemEdit.alert.discard.confirm'), style: 'destructive', onPress: () => answer(id, true) },
      ],
      // Android は、別の Alert が出ると前の Alert を閉じて、この知らせだけを返す
      { onDismiss: () => answer(id, false) },
    );
  } catch (err) {
    shown = 0;
    pending = null;
    throw err;
  }
}

/** 下タブ・戻る：「破棄」なら `discard` の後に `leave` */
export function confirmDiscard(t: TypedTranslator, leave: () => void, { stay, discard = discardTabScreens, keys = DISCARD_KEYS }: ConfirmOptions = {}): void {
  drop();
  pending = { leave, stay, discard };
  show(t, keys);
}

/**
 * 開いている間に届いたリンクの行き先 `to` を、通してよいか決める（`+native-intent`）。`null` は今の画面のまま。
 * - 保存の途中：聞かずに捨てる（保存の続きが、行き先の画面を戻る事と、書き途中の下書きを差し替える事を防ぐ）
 * - 未保存が無い：`to` を同期でそのまま返す
 * - 未保存が在る：聞いてから（Promise）。確認が出ている間は Alert を増やさず、後の行き先を採る
 */
export function holdLinkIfUnsaved(to: string): string | null | Promise<string | null> {
  const store = useUnsavedChangesStore.getState();
  if (store.isHolding()) return null;
  if (!store.hasUnsavedChanges && !store.hasDirtyScreen()) {
    drop();
    // 前の確認が答えなしに消えていても、次の書きかけでまた聞けるようにする（出たままでも、そのボタンはもう何もしない）
    shown = 0;
    return to;
  }
  return new Promise((resolve) => {
    drop();
    pending = { leave: () => resolve(to), stay: () => resolve(null), discard: discardAll };
    if (shown !== 0) return;
    try {
      show(getT(), DISCARD_KEYS);
    } catch {
      // 聞けない時は移らない（書きかけを守る）
      resolve(null);
    }
  });
}
