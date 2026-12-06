/**
 * 記録の保存の直列化の印（H-X25 5-B・B6）。**「記録を追加」の道（`use-trip-record-add.ts`）だけが使う**：モジュールに1つ（`{ current: false }`）。
 *
 * `saveHistoryEntryToTrip` は `saving.current` が真の間、次の保存を受け付けず `{ blocked: false, busy: true }` を返す。
 * 画面の hook は描画のたびに作り直されるが、この印はモジュールに1つなので、**同じ画面を連打しても・画面を開き直しても**、実行中の保存は1つだけ。
 *
 * 範囲の注意：`use-history.ts` の `addEntry` の印は、hook ごとの `useRef(false)`（`savingRef`）で、この印とは**別の物**。
 * 両者を1つにするには `use-history.ts` の `savingRef` の宣言（W-07 ①の試験〈`use-history-hook-w07.test.mjs`〉が `useRef(false)` で1つと固定している保護領域）を変える必要があるので、
 * この単位では変えていない（親の判断待ち。報告に必要な差分と、混ざった時の影響の分析を書いた）。
 */
export const HISTORY_SAVE_MARK: { current: boolean } = { current: false };
