/**
 * 記録タブ（`(tabs)/(records)`）の中の 3 つの面（UX-02 U5）。純粋関数だけ（import 0）。
 */
export const RECORDS_ROUTE = '(records)';
export const RECORDS_FACES = ['history', 'calendar', 'analytics'] as const;
export type RecordsFace = (typeof RECORDS_FACES)[number];

type NavState = {
  type?: string;
  key?: string;
  index?: number;
  routes: readonly { key?: string; name: string; state?: NavState }[];
};

/**
 * 前に出ている面と、一覧へ戻す Stack の key（詳細・編集を開いている時だけ）。まだ開いていない時は履歴。
 * `tabs` は下タブの state（`navigation.getState()`）、`recordsRouteKey` は記録タブの route の key
 */
export function recordsFront(tabs: NavState | undefined, recordsRouteKey: string): { face: RecordsFace; popKey: string | null } {
  const records = tabs?.routes.find((r) => r.key === recordsRouteKey)?.state;
  const front = records?.routes[records.index ?? records.routes.length - 1];
  const face = RECORDS_FACES.find((f) => f === front?.name);
  if (!face) return { face: 'history', popKey: null };
  const stack = front?.state;
  const popKey = stack?.type === 'stack' && (stack.index ?? 0) > 0 && stack.key ? stack.key : null;
  return { face, popKey };
}
