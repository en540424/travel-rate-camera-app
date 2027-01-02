/**
 * 初回MVPリリース時の機能フラグ。単一ソース。
 *
 * SHOW_PRO: Pro導線・保存/旅行数上限の露出を一括制御する。
 * 現在は true（購入・復元・実価格表示に加え、FREE_LIMITS実制御（保存/旅行数上限のブロックとPro導線表示）
 * まで接続済み。2026-07-13確認、詳細は`.claude/mvp-tasks.md`項目7参照）。
 * 設定画面の導線・Pro関連ルート（pro / pro-features / purchase-confirm / purchase-complete / purchase-restore）・
 * 保存上限バナーがこのフラグで一括制御される。
 */
export const SHOW_PRO = true;

/**
 * STANDALONE_DEV: PC の配信が要らない DEV旅レート（`eas.json` の `standalone-isolated`。画面の中身をアプリに入れた Release の組み立て・2027-01-02 Human 決定）か。
 * Release では `__DEV__` が false になるので、検証に要る物（Pro+ の入口・プランの切り替え・言語・見本の中継と為替）だけをこの印で開く。
 * 開発の道具（OCR の比較・翻訳の PoC・ログ・開発用の中継の URL）は `__DEV__` のままで、この版には出ない。
 * 印は `standalone-isolated` だけが持つ。ほかの profile か、開発専用アプリの印（`TABIRATE_APP_VARIANT`）の無い組み立てに入っていたら `app.config.js` が Build を止める
 * ＝正式の Bundle ID のアプリでは常に false。この式は `scripts/release/release-lib.mjs` の FIXED が固定する。
 */
export const STANDALONE_DEV = process.env.EXPO_PUBLIC_TABIRATE_STANDALONE === '1';

/**
 * DEV_BYPASS_FREE_LIMITS: development build／__DEV__時（と PC の要らない DEV旅レート＝STANDALONE_DEV）のみ、無料版の旅行数・保存数上限と
 * それに伴うPro案内シート表示を無視する（実機検証専用）。
 * __DEV__はMetro接続のdevelopment client（distribution: internal, developmentClient: true）でのみtrueになり、
 * preview/production/TestFlightビルドはJSがrelease modeでバンドルされ、STANDALONE_DEV の印も無いため常にfalse。
 * RevenueCat Entitlement・isPro・Pro画面表示・FREE_LIMITSの数値そのものには一切影響しない。
 * DEV旅レートの「DEV版：プランの切り替え」でプランを選んでいる間は止まる（`config/limits.ts` の `setDevLimitBypassSuspended`・2026-12-02）。
 */
export const DEV_BYPASS_FREE_LIMITS = __DEV__ || STANDALONE_DEV;

/**
 * SHOW_PRO_PLUS: Pro+（買い物マップ・旅行スケジュール・AI翻訳）の入口を出すか。**初回の正式公開まではfalse。**
 * Pro+の商品（ASC・RevenueCat）・価格・利用枠・DB v8（H-P5）・AIの中継サーバーがHuman承認前のため、本番では一切出さない。
 * 判定は `lib/proplus/proplus-access-core.ts`（フラグ無効なら全プランで非表示）。
 */
export const SHOW_PRO_PLUS = false;

/**
 * DEV_PRO_PLUS_PREVIEW: development build／__DEV__時（と STANDALONE_DEV）のみ、Pro+の入口を出し、Pro+の契約がある扱いにする（実機検証専用）。
 * preview/production/TestFlightビルドでは常にfalse（`DEV_BYPASS_FREE_LIMITS`と同じ考え方）。
 * RevenueCatの判定（planTier・isPro）・購入・復元には一切影響しない。
 */
export const DEV_PRO_PLUS_PREVIEW = __DEV__ || STANDALONE_DEV;

/**
 * PRO_PLUS_QA: Pro+の検証用ビルドだけで、Pro+の入口を出し、**権利は本物（RevenueCatのCustomerInfo）で判定する**。
 * Sandbox購入でPro+の購入・復元・失効・閲覧のみを確かめるためのもの（`SHOW_PRO_PLUS=false`のTestFlightでは入口が無く、
 * development buildは`DEV_PRO_PLUS_PREVIEW`が契約を装うため、どちらでも本物の権利を確かめられない）。
 * ビルド時の環境変数`EXPO_PUBLIC_PRO_PLUS_QA=1`の時だけtrue。`eas.json`の`production`には設定しない（本番の既定はfalse）。
 * trueの時は`DEV_PRO_PLUS_PREVIEW`の「契約を装う」を止める（判定は`lib/proplus/proplus-access-core.ts`の`resolveProPlusFlags`）。
 */
export const PRO_PLUS_QA = process.env.EXPO_PUBLIC_PRO_PLUS_QA === '1';

/**
 * 多言語の画面（GX-01〜GX-08・2026-11-28）。訳とキー化が揃うまでは false（表示言語を常に日本語にする）。
 * 途中の版で英語と日本語が混ざった画面を出さないため。開発中は `__DEV__`（と STANDALONE_DEV）の時だけ端末の言語・切り替えを使う。
 * true にするのは GX-08（全キーの訳）と GX-12（言語別の確認）の後。
 * **`SHOW_REGIONAL_FORMATS`（表示の桁区切り・小数点）と同じ値に保つ**（片方だけ true だと、表示は `1.234,56` で入力欄は `.`、またはその逆になる）。
 * 同時に切り替える。守りは `src/config/feature-flags-pair.test.mjs`。この値が真の時だけ、端末の小数点で入力を読み、貼り付けの書式（GX-18 G2）も受ける。
 * **写し `src/config/multilingual-ui-flag.json` も同じ値にする**（`app.config.js` が写しを読み、権限の文の13言語の `locales` を足す条件に使う。`permission-strings-wiring` の W1 が見張る）。
 */
export const SHOW_MULTILINGUAL_UI = false;
export const DEV_MULTILINGUAL_PREVIEW = __DEV__ || STANDALONE_DEV;

/**
 * SHOW_REGIONAL_FORMATS: 地域の書式（金額・レートの桁区切りと小数点・週の始まり・日付の並び・12/24時間・CSV の形式）を端末の地域の設定に合わせるか
 * （GX-18・設計書 `design/gx18-locale-formats-design-2026-12.md` §2-14）。**公開まで false**（`true` にする時期は H-GX18-5・`SHOW_MULTILINGUAL_UI` と同じ時）。
 * 効くのは `SHOW_REGIONAL_FORMATS || DEV_MULTILINGUAL_PREVIEW`（開発の Build では地域の書式を見られる）。
 * false の間は、どの地域の端末でも、数値・日付・時刻・週の書式は変更前と1文字も変わらない（INV-GX18-03）。端末の値も読まない。
 * **`SHOW_MULTILINGUAL_UI`（入力の小数点・貼り付けの書式）と同じ値に保つ**（同時に切り替える。守りは `src/config/feature-flags-pair.test.mjs`）。
 */
export const SHOW_REGIONAL_FORMATS = false;

/**
 * SHOW_ITINERARY_IMPORT: 旅程の貼り付け取り込み（PP-09-A・AI）の入口を出すか。**公開の Build で true にするのは、中継の本番の反映・本物の API の試験の後**
 * （H-X47・H-X48 は決定済み）。開発の Build と検証用の Build（`DEV_PRO_PLUS_PREVIEW`・`PRO_PLUS_QA`）では false でも入口を出して試せる。
 * どの Build でも中継の `services.itinerary` は必ず見る（判定は `lib/proplus/itinerary-read-core.ts` の `itineraryEntrance`）。
 */
export const SHOW_ITINERARY_IMPORT = false;

/**
 * SHOW_AI_ASSISTANT: AI への相談（PP-09）の入口を出すか。**公開の Build で true にするのは、中継の本番の反映・本物の API の試験の後**。
 * 開発の Build と検証用の Build（`DEV_PRO_PLUS_PREVIEW`・`PRO_PLUS_QA`）では false でも入口を出して試せる。
 * どの Build でも中継の `services.assistant` は必ず見る（判定は `lib/proplus/assist-read-core.ts` の `assistEntrance`）。
 */
export const SHOW_AI_ASSISTANT = false;
