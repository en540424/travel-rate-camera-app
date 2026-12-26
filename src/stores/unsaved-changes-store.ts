import { create } from 'zustand';

interface UnsavedChangesStore {
  /**
   * 商品編集画面で未保存の変更があるかどうか。
   * (tabs)/_layout.tsx のtabPressリスナーが下タブ移動の確認Alert判定に使う。
   */
  hasUnsavedChanges: boolean;
  setHasUnsavedChanges: (v: boolean) => void;
  /**
   * 「破棄して移動」が選ばれた時に、編集画面側の下書きを読み込み時点へ戻すための後始末。
   *
   * 下タブ移動（tabPress）では編集画面はアンマウントされず、履歴スタックに載ったまま残る。
   * そのためフラグを下ろすだけでは編集中のstateが生き続け、次にその画面へ戻った時に
   * 「破棄したはずの変更」が表示されてしまう。写真の場合は下書きfileを削除した後の
   * URIを指したままになり、サムネイルが壊れる。編集画面が自身のrevert処理をここへ
   * 登録し、ガード側は中身を知らないまま呼ぶ。
   */
  discardHandler: (() => void) | null;
  setDiscardHandler: (fn: (() => void) | null) => void;
  /**
   * 入力を持つ画面の登録（`hooks/use-unsaved-screen.ts`。null で外す）。画面は閉じるまで登録し、前面かどうかは問わない。
   * 下タブが聞く画面（`tab`）がどれか 1 つでも未保存なら `hasUnsavedChanges` が真で、`discardHandler` は未保存の `tab` の画面を全部戻す。
   * 後から開いた画面が、下の画面の未保存を消した事にしないため（編集画面は複数の Stack に同時に載り得る）
   */
  setScreen: (key: object, screen: UnsavedScreen | null) => void;
  /** 下タブが聞かない画面も含めて、未保存の画面が在る（外からのリンクだけが読む。下タブはこれらの画面の上には出ないので聞かない） */
  hasDirtyScreen: () => boolean;
  /** 未保存の画面を全部戻す（外からのリンクの「破棄」） */
  discardScreens: () => void;
  /** 下タブの印を、登録している値から数え直す */
  recount: () => void;
  /** 保存の途中の画面が在る */
  isHolding: () => boolean;
}

export interface UnsavedScreen {
  dirty: boolean;
  /** 保存の途中（外からのリンクを通さない） */
  holding?: () => boolean;
  /** 下書きを読み込み時点へ戻す */
  discard?: () => void;
  /** 下タブが聞く画面（下タブが見える画面だけ） */
  tab?: boolean;
}

export const useUnsavedChangesStore = create<UnsavedChangesStore>((set) => {
  const screens = new Map<object, UnsavedScreen>();
  const discardScreens = () => {
    for (const s of [...screens.values()]) if (s.dirty) s.discard?.();
  };
  const discardTabScreens = () => {
    for (const s of [...screens.values()]) if (s.dirty && s.tab) s.discard?.();
  };
  const tabDirty = () => [...screens.values()].some((s) => s.dirty && s.tab);
  return {
    hasUnsavedChanges: false,
    setHasUnsavedChanges: (v) => set({ hasUnsavedChanges: v }),
    discardHandler: null,
    setDiscardHandler: (fn) => set({ discardHandler: fn }),
    setScreen: (key, screen) => {
      if (screen) screens.set(key, screen);
      else screens.delete(key);
      set({ hasUnsavedChanges: tabDirty(), discardHandler: screens.size > 0 ? discardTabScreens : null });
    },
    discardScreens,
    recount: () => set({ hasUnsavedChanges: tabDirty() }),
    hasDirtyScreen: () => [...screens.values()].some((s) => s.dirty),
    isHolding: () => [...screens.values()].some((s) => s.holding?.() ?? false),
  };
});
