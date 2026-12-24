/**
 * 購入の権利の確認が終わったか（終わる前は、有料の人も `free` に見える）。下タブの Pro+ のカード・ウィジェット／Watch の橋渡し・通知の予約が同じ条件を使う。
 * 初期化が済み、かつ契約の情報を取れた（購入の設定が無い Build は取る物が無いので、初期化だけでよい）。取得に失敗した間は「終わっていない」
 */
export const rightsSettled = (s: { isInitialized: boolean; customerInfo: unknown; isConfigured: boolean }): boolean =>
  s.isInitialized && (s.customerInfo !== null || !s.isConfigured);
