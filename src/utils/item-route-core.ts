/**
 * 商品の詳細・編集画面のroute（純粋関数）。
 *
 * **react-native・`@/`エイリアス・相対の値importを一切持たない自己完結モジュール。**
 * `node --test`から直接importして検証できる状態を保つ（`analytics-core.ts`等と同じ規律）。
 *
 * ■ 詳細・編集は2つのタブのStackに同じ画面として登録している
 *   - 履歴タブ：`(tabs)/(records)/history/_layout.tsx`（`/history/item-detail`・`/history/item-edit`）
 *   - カレンダータブ：`(tabs)/(records)/calendar/_layout.tsx`（`/calendar/item-detail`・`/calendar/item-edit`。中身は再export）
 *   別のタブに属するURLへpushすると下タブがそちらへ切り替わり、戻るとそのタブのStackをpopする
 *   （Expo Router公式「Going back to the tab you came from」）。2026-10-25まではカレンダーから
 *   `/history/item-detail`へpushしていたため、戻ると履歴一覧へ着いていた。
 *   詳細から開く編集・戻れない時の戻り先は、**いま詳細を開いているタブのStackの中**で決める。
 * ■ Pro+ の買い物マップから開く記録の詳細（2026-12-02 DEV旅レートの実機の要望）
 *   Pro+ の画面群の Stack（`app/proplus/_layout.tsx`。`/proplus/item-detail`・`/proplus/item-edit`。中身は再export）にも登録する。
 *   下タブのStackへpushすると下タブへ移り、戻っても地図へ帰らないため（カレンダーと同じ理由）。
 *   戻れない時（直接開かれた時）の行き先は、Pro+ のホームではなく記録を開いた買い物マップ
 */

export type ItemStackBase = '/history' | '/calendar' | '/proplus';

/**
 * いま開いている画面のpathname（`usePathname()`。route groupの`(tabs)`は含まない）から、
 * 詳細・編集を積むStackを返す。カレンダータブの中なら`/calendar`、Pro+ の画面群の中なら`/proplus`、
 * それ以外はすべて従来どおり`/history`。
 */
export function itemStackBaseOf(pathname: string | null | undefined): ItemStackBase {
  if (typeof pathname !== 'string') return '/history';
  if (pathname === '/calendar' || pathname.startsWith('/calendar/')) return '/calendar';
  if (pathname.startsWith('/proplus/')) return '/proplus';
  return '/history';
}

/** 詳細・編集から戻れない時（直接開かれた時）の行き先。下タブはそのタブの一覧、Pro+ は買い物マップ */
export function itemExitPathFor(pathname: string | null | undefined): '/history' | '/calendar' | '/proplus/map' {
  const base = itemStackBaseOf(pathname);
  return base === '/proplus' ? '/proplus/map' : base;
}

/** 詳細画面の「編集する」で開く編集画面のpathname（詳細と同じタブのStackへ積む） */
export function itemEditPathnameFor(pathname: string | null | undefined): `${ItemStackBase}/item-edit` {
  return `${itemStackBaseOf(pathname)}/item-edit`;
}
