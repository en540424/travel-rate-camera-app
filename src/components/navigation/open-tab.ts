/**
 * root の画面から下タブの中へ移る（UX-02 U9a・計画 §2-3）。
 * `navigate`・`push` は `(tabs)` を新しく積み、下の分と 2 枚（カメラが 2 つ）になる。`dismissTo` は下に在る `(tabs)` まで戻る。
 * 渡すのは下タブの中の道だけ（静的な試験 `app-routes-static` が見る）。`src/components/proplus/` には置かない（静的な決まり P4b が `dismissTo` を禁じる）。
 */
import { router, type Href } from 'expo-router';

export function openTab(href: Href): void {
  router.dismissTo(href);
}
