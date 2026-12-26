/**
 * 購入の権利の確認が終わったか（終わる前は、有料の人も `free` に見える）。下タブの Pro+ のカード・ウィジェット／Watch の橋渡し・通知の予約が同じ条件を使う。
 * 初期化が済み、かつ契約の情報を取れた（購入の設定が無い Build は取る物が無いので、初期化だけでよい）。取得に失敗した間は「終わっていない」
 */
export const rightsSettled = (s: { isInitialized: boolean; customerInfo: unknown; isConfigured: boolean }): boolean =>
  s.isInitialized && (s.customerInfo !== null || !s.isConfigured);

/** 画面に出す言い分け：`settled`＝確認が済んだ・`checking`＝確認中・`failed`＝確認を終えたが契約の情報を取れなかった（「契約が無い」とは言わない） */
export type RightsState = 'checking' | 'failed' | 'settled';
export const rightsState = (s: Parameters<typeof rightsSettled>[0] & { isLoading: boolean }): RightsState =>
  rightsSettled(s) ? 'settled' : !s.isInitialized || s.isLoading ? 'checking' : 'failed';
