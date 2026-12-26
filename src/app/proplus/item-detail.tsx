/**
 * 買い物マップの場所の一覧から開く記録（商品）の詳細画面（2026-12-02）。
 *
 * 中身は履歴タブの詳細画面（`(tabs)/(records)/history/item-detail.tsx`）と同一のコンポーネントを再利用する（別実装を持たない）。
 * 下タブのStackへpushすると下タブへ移り、戻っても買い物マップへ帰らないため、Pro+ の画面群のStackにも同じ画面を登録する
 * （カレンダーの `calendar/item-detail.tsx` と同じ方式。編集・戻れない時の行き先は `utils/item-route-core.ts`）。
 */
export { default } from '../(tabs)/(records)/history/item-detail';
