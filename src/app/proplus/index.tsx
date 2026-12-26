/**
 * `/proplus`（UX-02 U9b：Pro+ のホームは無い）。旅行タブへ移るだけ。入口は旅行タブの Pro+ の区画・右上の虫眼鏡・翻訳タブの行・設定の「データ」に在る。
 * 道は残す：Pro+ の画面の戻り先（保存の後・使えない画面から）と、外からのリンクがここへ来る。
 */
import { ForwardToTab } from '@/components/navigation/forward-to-tab';

export default function ProPlusHome() {
  return <ForwardToTab href="/trip" />;
}
