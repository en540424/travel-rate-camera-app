// 下タブ切替時のスクロール先頭リセット用の小さな登録簿。
// 各画面（キーは index＝カメラ・history／calendar／analytics＝記録の 3 つの面・trip＝旅行）が自身のscrollToTop関数を
// registerTabScrollResetで登録し、(tabs)/_layout.tsxのtabPress（タブバー押下）イベントから
// triggerTabScrollResetで該当の関数だけを呼び出す（記録の面は、区切り `RecordsHeader` を押した時も）。
// タブ内の詳細/編集画面から戻る操作ではtabPressが発火しないため、この仕組みはスクロール位置の
// 維持を壊さない。
type ResetFn = () => void;

const registry = new Map<string, ResetFn>();

export function registerTabScrollReset(routeName: string, fn: ResetFn): () => void {
  registry.set(routeName, fn);
  return () => {
    if (registry.get(routeName) === fn) registry.delete(routeName);
  };
}

export function triggerTabScrollReset(routeName: string): void {
  registry.get(routeName)?.();
}
