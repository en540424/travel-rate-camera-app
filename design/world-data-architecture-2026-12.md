# 世界対応のデータ設計：基準通貨・対応通貨・為替の自動取得・Pro+ の旅行データ（2026-12-03）

正本の関係：Human 決定は Vault `AI-Workflow-System/07_project-kits/tabirate-camera/旅レートカメラ_全正式仕様完成_Human決定の反映・全要求追跡索引_2026-12-03.md` §1（D3・D5・D6・D7・D10）。機能の採用範囲は PP 正本 §4・GX 正本 §4。為替の出所の調査は `旅レートカメラ_GX14_為替レート自動取得_出所の比較・推奨_2026-12-03.md`（以下「調査」）。基準通貨の既存の設計は `design/gx05-home-currency-design.md`（以下「gx05」。**§11〜§14 は本書より優先**。本書は gx05 を覆さず、足す所だけを書く）。

**この文書は設計だけで、コード・設定・テスト・他の文書は変えていない。** 審査：§7 と DB を書く経路（§3-2・§3-3・§4-2・§4-3・§4-13。単位では W-04・W-05・W-07・W-08）は db-guardian、金額・為替の計算と Pro+ のデータ保護（§2・§4・§5）は独立検品（§8-1 の「審査」の列）。

| 項目 | 値 |
|---|---|
| 読んだ版 | アプリ `C:\Users\envie\trc-tier-foundation`・`feat/i18n-multicurrency`・ref `613240e` の作業ツリー（本書と関係のない未 commit の変更を含む：§9-4）。中継 `C:\Users\envie\tabirate-ai-gateway-claude`・`feat/world-region-language`（`src/api/gateway.mjs` だけ） |
| 行番号 | 本書の `ファイル:行` は上の版で実際に読んだもの。gx05 §3 の行の一覧（2026-11-28 時点）は写していない |
| 範囲 | GX-06（C4・C2・SF4 の残り）・GX-14・GX-15・GX-16・GX-19 との境界・PP-01〜PP-08・PP-12〜PP-16 のデータ・PP-20・PX-05・PX-06 |
| 範囲外 | 画面の情報設計（UX-01・H-X05）・AI 機能（PP-09〜PP-11・PX-03・PX-04）・13言語の訳文そのもの（GX-17）・地域別の数値と日付の書式（GX-18）・OCR の通貨ごとの解析（GX-19 の本体） |

## 0. 用語

| 語 | 意味 |
|---|---|
| L（現地通貨） | 旅行の `trips.base_currency`。値札の通貨 |
| H（基準通貨） | 旅行の `trips.target_currency`。換算先。記録の基準通貨は gx05 §11 C1 の副問い合わせ（`history.ts:54`）で行に載る `home_currency` |
| レート r | 「1 L あたりの H」。既存の `manual_rate`・`rate_used` と同じ向き（gx05 §1） |
| 国内 | L＝H。換算しない（`home-currency-core.ts:82-86` の `isDomesticTrip`） |
| スナップショット | 為替の1回の取得の結果（USD を基準にした通貨ごとのレートと日付・出所・取得日時）。§4-2 |
| 自動の値 | スナップショットから作った旅行のレート。v8 で足す `trips.auto_rate` に入れる（§4-2）。**`manual_rate` には入れない** |
| 方式 | 旅行のレートの持ち方。手動（`rate_mode` が NULL か 'manual'）／自動（'auto'） |
| アクセス | Pro+ の権利の状態。`proplus-access-core.ts:12-18` の `hidden`・`upsell`・`read_only`・`full` |

## 1. 前提と不変条件

### 1-1. 既存の保存値の意味（変えない）

| 保存先 | 値 | 意味（gx05 §1 の拡張後） | 既存の行 |
|---|---|---|---|
| `trips.base_currency` | TEXT | 旅行の現地通貨 L | 変わらない |
| `trips.target_currency` | TEXT NOT NULL DEFAULT 'JPY'（`schema.ts:38`） | 旅行の基準通貨 H | すべて 'JPY'（書く経路がまだ無い。`trips.ts:46-58` の `insertTrip` は列を指定しない） |
| `trips.manual_rate` | REAL | **利用者が入れた**レート（1 L あたりの H）。**自動の処理は書かない**（INV-08） | 変わらない |
| `trips.budget_jpy` | REAL | 予算（H） | 変わらない |
| `conversion_history.currency`・`foreign_amount` | | 記録の現地通貨とその額 | 変わらない |
| `conversion_history.jpy_amount` | REAL | 記録の基準通貨の額（H は記録の旅行の `target_currency`。旅行なしは 'JPY'） | H='JPY' なので円の額のまま |
| `conversion_history.rate_used` | REAL | 保存時の 1 L あたりの H。**保存の後は誰も書かない** | 変わらない |
| `exchange_rates.rate` | REAL | 1単位あたりの円（円を軸にした手入力の予備の表）。書くのは H='JPY' かつ L≠'JPY' の時だけ（gx05 §12-1 S1） | 変わらない。**為替の自動取得は書かない**（INV-08） |
| Pro+ の JSON | `documentDirectory/proplus/proplus-v1.json`（`proplus-storage.ts:17-20`） | 場所・紐付け・予定（版 1・`proplus-store-core.ts:23`） | 移行で書き換えない（§5-3） |
| kv（`expo-sqlite/kv-store`。`travelrate.db` とは別の保存先：`dev-plan-override.ts:6`） | `dev_plan_override_v1`（`dev-plan-override-core.ts:32`）・`smart_camera_enabled_v1`（`smart-camera-preferences.ts:9`）・`tts_voice_preferences_v1`（`tts-voice-preferences.ts:25`） | DEV のプランの切り替え・スマートカメラ・読み上げの設定。**本書は既存のキーに触れない**（新しいキーだけを足す・§7-3） | 変わらない |

### 1-2. 既存の確定事項（本書はこの上に立つ）

- 保存時レート固定・過去の記録を今のレートで再計算しない（Vault `tabirate-safe-rules.md` §1・§2）
- `FREE_LIMITS`（`limits.ts:27-30`：`trips: 1`・`saves: 10`）と、その scope（保存は旅行ごと＝`getHistoryCountForTrip`・旅行は記録中の1件）。数値の単一の置き場は `limits.ts` だけ
- gx05 §11 C1〜C6・§12 B1〜B3・S1〜S11・§13 SF1〜SF4・§14 決定C・決定D。特に：記録の基準通貨は副問い合わせ（C1）・基準通貨の変更は1文で記録0件の時だけ（C2・決定C）・表に無い基準通貨は 'JPY' と読む（C3）・作成時だけ列を書く（C4）・保存の直前に基準通貨を読み直す（SF4）
- 旅行は物理削除しない（`DELETE FROM trips` は無い・gx05 §11 の確認）。アーカイブ（`trips.ts:84-89`）だけ
- 全データ削除（`use-history.ts:133-143` の `clearAll`）は記録だけを消し、旅行と Pro+ の JSON は残す
- 保存と写真の片付けの順：データを先に消し、その後でファイルを消す（`use-history.ts:128-132` の注記）
- Pro+ の JSON は、壊れた・新しい版のファイルを上書きしない（`proplus-storage.ts:10`・`proplus-store-core.ts:42-53`）。削除は論理削除

### 1-3. 不変条件（番号つき）と、守るテストの形

テストは `npm test`（`node --test "src/**/*.test.mjs"`）に入る形で書く。「SQL の実行」は既存の `tools/store-assets/engine/fixtures/expo-sqlite-node.mjs` の `openExpoSqliteCompat` で本物の `migrateDatabase` と `src/db/queries/*.ts` を node:sqlite に掛ける（`history-home-currency.test.mjs:15-19` と同じ方式）。

| ID | 不変条件 | テストの形（機械で判定） |
|---|---|---|
| INV-01 | **保存済みの記録の `currency`・`foreign_amount`・`jpy_amount`・`rate_used` を、為替の取得・更新・方式の切り替え・プランの変更・通貨の追加・既定の基準通貨の変更・Pro+ の操作のどれも書き換えない**（書き換えてよいのは既存の記録の編集 `updateAmount`〈`history.ts:280-294`・利用者の操作〉だけ） | ①SQL の実行：記録を入れた v7 の DB を v8 へ移行し、§4-13 の全経路の関数を実行して、前後で `SELECT * FROM conversion_history ORDER BY id` が `deepEqual`（v8 で足した3列だけは移行の前に無いので、移行の後の値で比べる）②静的：`src/` の SQL の文字列のうち `UPDATE conversion_history` を含むものに `rate_used`・`rate_source`・`rate_date`・`rate_provider` が出ない |
| INV-02 | 過去の記録を今のレートで再計算しない。記録の表示・集計・CSV は保存値だけから作る | ①静的：記録の表示・集計の関数（`utils/format.ts`・`utils/home-currency-core.ts`・`utils/budget-core.ts`・`lib/csv-export-core.ts`・`utils/analytics-core.ts`）が `lib/fx/` と `trip-rates` を import しない ②スナップショットと旅行の自動の値を変えた前後で、同じ記録の表示の文字列が同じ |
| INV-03 | 既存のすべての行は H='JPY' のまま（移行が `target_currency` を書かない） | v2・v3・v7 の DB を v8 へ移行し、`target_currency` が全行で移行の前と同じ |
| INV-04 | **移行は足すだけ**。v8 は `ALTER TABLE … ADD COLUMN`（NULL を許す・既定値なし）と `PRAGMA user_version` だけ。`UPDATE`・`DELETE`・`DROP`・表の作り直しをしない。JSON は新しいファイルを作り、v1 のファイルを書き換えない | ①静的：v8 の関数の SQL の文字列に `UPDATE`・`DELETE`・`DROP`・`RENAME` が無い ②SQL の実行：移行の前の全列の値が全行で同じ・新しい列は全行 NULL ③JSON：v1 のファイルのバイト列が移行の前後で同じ |
| INV-05 | `FREE_LIMITS` の数値と scope を変えない。定義は `limits.ts` の1か所 | 既存のテスト＋静的：`FREE_LIMITS = {` の定義が `src/` に1か所 |
| INV-06 | **既存7通貨の定義（コード・記号・小数の桁）を変えない。通貨の表から通貨を消さない（足すだけ）** | ①7通貨の行が固定値と同じ ②一度公開した通貨コードの一覧（テストの中に固定）が表に全部ある |
| INV-07 | 基準通貨が円の旅行・円だけの利用者の**保存の4つの値（`currency`・`foreign_amount`・`jpy_amount`・`rate_used`）・集計・CSV・金額とレートの書式**は1文字も変わらない（gx05 §14-2-6）。**意図した追加は除く**：v8 の後の新しい記録の出所の3列（§4-2-4）と、記録の詳細の出所の行（「（手動）」など） | 既存の回帰テスト（`save-values-core.test.mjs`・`csv-export-home.test.mjs` ほか）がそのまま通る＋通貨の表示の格子比較（§2-8） |
| INV-08 | **自動の処理（為替の取得・更新）は `trips.manual_rate` と `exchange_rates` を書かない**。書くのは kv の為替のキーと、`rate_mode = 'auto'` の旅行の `auto_*` の列だけで、旅行の L・H が取得した時の組と同じ時だけ（1文の条件つき UPDATE） | ①SQL の実行：自動の更新の後で `manual_rate`・`exchange_rates` の全行が同じ ②旅行の L を変えた後に古い組で更新を流すと `changes = 0` |
| INV-09 | 無料版と「自動取得を使わない」設定（未選択を含む）では外部通信が0回 | `FxSource.fetchLatest` を spy にして、無料版・設定 off・未選択で全契機（§4-9）を流し、呼び出しが0回 |
| INV-10 | OCR・換算・保存・表示のたびに外部 API を呼ばない。通信は §4-9 の契機だけ | ①静的：`src/app/(tabs)/*`・`src/components/camera/*`・`src/components/live-text/*`・`src/utils/*` が `lib/fx/fx-source*`・`fx-service*` を import しない ②契機の判定は純粋関数で、§4-9 の表の全組をテスト |
| INV-11 | クロスレートは1つのスナップショットの値だけで作る。出所・取得の違う値を混ぜない | ①型：`crossRate(snapshot, L, H)`・`pairFromSnapshot` はスナップショットを1つだけ受け取る ②SQL の実行：取得（模擬の出所）→ 旅行へ反映の後、旅行の `auto_rate`・`auto_rate_date`・`auto_rate_provider`・`auto_rate_fetched_at` が、kv に保存した**同じ1つの**スナップショットから `pairFromSnapshot` で作った値・`provider`・`fetchedAt` と一致する（前回のスナップショットと値を変えて流し、混ざれば不一致になる） |
| INV-12 | 記録の `rate_used` と出所・レート日付は、画面が換算に使ったのと同じ1つの値（`resolveTripRate` の結果）から作る | 純粋関数が `rate` と `provenance` を1つの戻り値で返し、保存の4つの値の関数がそれだけを受け取る（§4-2-4）。3経路それぞれのテスト |
| INV-13 | 記録が1件でもある旅行の `target_currency` は変わらない（決定C・C2）。保存の直前に基準通貨を読み直す（決定D・SF4） | gx05 §14-3 の回帰テストの一覧（本書は条件を変えない。§3-3 で SET の列だけ増える） |
| INV-14 | Pro+ の失効でデータを消さない・書き換えない。失効の後は閲覧のみ。**どの種類の Pro+ のデータが残っていても閲覧のみになる** | `hasAnyProPlusData` が v2 の全種類（場所・予定・メモ・持ち物・買い物リスト・リマインダー・添付・旅行の情報）の生きている行で true になる（今は場所と予定だけ：`proplus-store-core.ts:55-57`） |
| INV-15 | 読めない・新しい版の Pro+ のファイルを上書きしない。v2 が読めない時に古い v1 へ黙って戻らない | 壊れた v2・版 3 の v2・v1 だけ・v1 と v2 の両方・`.tmp` だけ、の各ファイルの組で読み込みの結果を固定 |
| INV-16 | 記録（`conversion_history`）と Pro+ のデータを混ぜない。買い物リストは記録ではない（PP-06）・予定は記録に入れない | 買い物リスト・持ち物・メモの操作の前後で、記録の件数・旅行ごとの合計・分析の値が同じ |
| INV-17 | 添付のファイルは `documentDirectory/proplus/attachments/` の下に**相対パス**で持つ。データ（JSON）の削除を保存した後でファイルを消す。記録の写真（`documentDirectory/photos/`・`image_uri`）・OCR の画像と混ぜない | パスの検査（相対・`..` を含まない・`attachments/` で始まる）＋削除の順のテスト（保存に失敗するとファイルが残る） |
| INV-18 | 通知はアクセスが `full` の時だけ予約する。`full` でなくなったら次の起動・前面復帰で全部取り消す | 予約の差分を作る純粋関数のテスト（アクセスの4状態 × リマインダーの状態） |
| INV-19 | ウィジェット・Watch へ出すデータはアクセスに従う。`full` 以外の時は中身（項目名・予定）を出さない | 射影の関数のテスト（`full` 以外は項目の配列が空・題名が無い） |
| INV-20 | 新しい画面の文言は辞書のキーで書く（GX-13） | 既存の `ja-literals.test.mjs`（基準値を増やさない） |

## 2. 対応通貨の拡張（GX-16）

### 2-1. 選定の基準と初回の一覧

基準（3つを全部満たす通貨だけを足す）：

1. ISO 4217 の小数の桁（minor unit）が定まっている
2. 為替の出所にある：調査 §1 の33通貨の一覧（Frankfurter v2 の `/v2/rates?base=USD` で33通貨すべてを実測・調査 §2-4）
3. アプリの表示と丸め（`money-core.ts` の `toMinorUnits`・`formatMoney`）が正しくできる桁と記号を決められる

**初回は調査の33通貨（既存7＋追加26）。** ISO の桁は ISO 4217 の表の値（本書の作成時に外部の表を開いて照合していない。W-01 の作業で ISO 4217 の公表の表と照合し、食い違いがあれば表を直す）。

| コード | 名前（ja の辞書の値の案） | ISO の桁 | アプリの桁（`decimals`） | 記号（`symbol`） | 記号の位置 | ECB（予備）にあるか | 注意 |
|---|---|---|---|---|---|---|---|
| JPY | 円 | 0 | 0 | `¥` | 前 | ○ | 既存（変えない） |
| USD | 米ドル | 2 | 2 | `$` | 前 | ○ | 既存（変えない）。スナップショットの基準 |
| EUR | ユーロ | 2 | 2 | `€` | 前 | （ECB の基準） | 既存（変えない） |
| GBP | 英ポンド | 2 | 2 | `£` | 前 | ○ | 既存（変えない） |
| KRW | 韓国ウォン | 0 | 0 | `₩` | 前 | ○ | 既存（変えない） |
| TWD | 台湾ドル | 2 | **0** | `NT$` | 前 | **×** | 既存（変えない）。ISO と違う（店頭は整数）。予備の出所に無い |
| THB | タイバーツ | 2 | 2 | `฿` | 前 | ○ | 既存（変えない） |
| CNY | 人民元 | 2 | 2 | `CN¥` | 前 | ○ | `¥` は JPY が使う |
| HKD | 香港ドル | 2 | 2 | `HK$` | 前 | ○ | |
| SGD | シンガポールドル | 2 | 2 | `S$` | 前 | ○ | |
| AUD | 豪ドル | 2 | 2 | `A$` | 前 | ○ | |
| CAD | カナダドル | 2 | 2 | `CA$` | 前 | ○ | |
| NZD | ニュージーランドドル | 2 | 2 | `NZ$` | 前 | ○ | |
| CHF | スイスフラン | 2 | 2 | `CHF` | 前（空白あり） | ○ | |
| VND | ベトナムドン | 0 | 0 | `₫` | 前 | **×** | 出所が間接（調査 §2-4 注） |
| IDR | インドネシアルピア | 2 | **0** | `Rp` | 前（空白あり） | ○ | ISO と違う（店頭は整数） |
| MYR | マレーシアリンギット | 2 | 2 | `RM` | 前（空白あり） | ○ | |
| PHP | フィリピンペソ | 2 | 2 | `₱` | 前 | ○ | |
| INR | インドルピー | 2 | 2 | `₹` | 前 | ○ | |
| MXN | メキシコペソ | 2 | 2 | `MX$` | 前 | ○ | |
| BRL | ブラジルレアル | 2 | 2 | `R$` | 前 | ○ | |
| AED | UAE ディルハム | 2 | 2 | `AED` | 前（空白あり） | **×** | ドル固定（調査 §2-4 注） |
| SAR | サウジアラビアリヤル | 2 | 2 | `SAR` | 前（空白あり） | **×** | ドル固定 |
| TRY | トルコリラ | 2 | 2 | `₺` | 前 | ○ | 変動が大きい（§4-7 の急変の検査に掛かりやすい） |
| ZAR | 南アフリカランド | 2 | 2 | `R` | 前（空白あり） | ○ | |
| SEK | スウェーデンクローナ | 2 | 2 | `SEK` | 前（空白あり） | ○ | `kr` は3通貨で重なるのでコード |
| NOK | ノルウェークローネ | 2 | 2 | `NOK` | 前（空白あり） | ○ | 同上 |
| DKK | デンマーククローネ | 2 | 2 | `DKK` | 前（空白あり） | ○ | 同上 |
| PLN | ポーランドズウォティ | 2 | 2 | `zł` | **後**（空白あり） | ○ | |
| CZK | チェココルナ | 2 | 2 | `Kč` | **後**（空白あり） | ○ | |
| HUF | ハンガリーフォリント | 2 | **0** | `Ft` | **後**（空白あり） | ○ | ISO と違う（店頭は整数） |
| ILS | イスラエル新シェケル | 2 | 2 | `₪` | 前 | ○ | |
| EGP | エジプトポンド | 2 | 2 | `E£` | 前 | **×** | 変動が大きい |

- **アプリの桁の正本はアプリの表**（ISO ではない）。ISO と違うのは TWD（既存）・IDR・HUF の3つで、どれも店頭の価格が整数の通貨。理由：桁は記録の丸め・入力のキーボード（`format.ts` の `amountKeyboard`）・合計の経路（0桁は SQL の `BUDGET_GROUP_SQL`〈`history.ts:147-149`〉、小数は JS の最小単位〈`home-currency-core.ts:119-122`〉）を決めるので、店頭で使わない小数を入れさせない
- **一度公開した通貨の桁・記号は変えない**（INV-06。変えると保存済みの記録の表示・丸め・合計の経路が変わる）。公開の前（追加の26通貨に記録が無い間）だけ直してよい
- 出所に無い通貨は足さない。ECB（予備）に無い5通貨（TWD・VND・AED・SAR・EGP）は、予備の出所の時「取得不可」（§4-8）になる（調査 §3 案1 と同じ）

### 2-2. 0桁・2桁・3桁の扱い

| 桁 | 通貨（初回） | 扱い |
|---|---|---|
| 0 | JPY・KRW・TWD・VND・IDR・HUF | 基準通貨の合計は今の SQL（`BUDGET_GROUP_SQL`）のまま（gx05 §12-2 S7。`fractionalHomeCurrency` が null を返す通貨）。VND・IDR は1件の額が 10^6〜10^8 になるが、`toMinorUnits` が正確なのは 2^53（約 9×10^15）未満なので合計でも足りる。レートは 1 VND＝約 0.00004 GBP まで小さくなるが、`formatRateNumber`（`money-core.ts:163-174`）は 1 未満を有効数字4桁、1 以上を小数4桁（100 以上は2桁）で出し、'0' になるのは 1e-6 未満だけ。レートの文（`describeRate`・`:183`）は既定で数が1以上になる向きで出す |
| 2 | 残りの27通貨 | 合計は JS の最小単位（今の小数の通貨と同じ） |
| 3 | **初回は入れない**（KWD・BHD・JOD・OMR・TND） | 理由：①調査の実測の33通貨に無く、Frankfurter v2 にレートがあるかを確かめていない（`/v2/currencies` に通貨 161 とあるだけ）②足しても使う利用者が少ない。**ただし `money-core` は桁を引数で扱っている（`decimalRoundToMinor`・`money-core.ts:42-56`）ので、d=3 の性質テスト（丸め・最小単位の足し算・書式）を W-01 で先に持つ**。足す時は「出所での実測 → 表に1行足す → 3桁の入力・表示の実機」の順 |

型：`Currency.decimals` は `0 | 2 | 3` にする（今は `number`・`currencies.ts:11`）。

### 2-3. `CurrencyCode` の型の持ち方

**決定：表から導く。** 1つの `as const` の表（`CURRENCY_TABLE`）を正本にし、`export type CurrencyCode = keyof typeof CURRENCY_TABLE`。今の手書きのユニオン（`currencies.ts:3`）は消す。

- 理由：通貨を足す作業を「表に1行」にし、ユニオンと表の食い違いを構造で無くす。`Record<CurrencyCode, …>` の網羅は tsc が検査する
- 既存の公開名は残す：`CURRENCIES: Record<CurrencyCode, Currency>`（`currencies.ts:15`）・`CURRENCY_CODES`（`:56`）・`getCurrencyName`。呼び出し側は変えない
- 表の欄（足すもの）：`isoMinorUnits`（照合用）・`placement: 'prefix' | 'suffix'`・`rateExampleJpy`（今の `RATE_INPUT_EXAMPLE`〈`currencies.ts:78-86`〉を表へ移す。桁感だけの例で実勢ではない）・`region`（ISO 3166 の国コード。ECB の有無や国旗の代わりの表示に使う。EUR は 'EU'）
- 実行時の判定 `isCurrencyCode(x: unknown): x is CurrencyCode`（`Object.prototype.hasOwnProperty.call(CURRENCIES, x)`。`normalizeHomeCurrency`〈`home-currency-core.ts:24-28`〉と同じ書き方）を `currencies.ts` に置く
- 表に無い L への備え：`base_currency` には読み取りの正規化が無く、表に無い値を読むと `CURRENCIES[code].decimals`（`money-core.ts:22-24`）で落ちる。INV-06（消さない）で表に無い値は起きないが、版を戻した端末などのために、表示の入口 `currencyOf(code)` を置き、表に無いコードはコードの文字だけを記号にした仮の定義（桁 2）で表示し、その旅行では保存させない（`isCurrencyCode` で判定）

### 2-4. `Record<CurrencyCode, …>` の網羅が要るファイル（2026-12-03 の grep）

| ファイル:行 | 今 | GX-16 での扱い |
|---|---|---|
| `src/constants/currencies.ts:15` `CURRENCIES` | 7行 | 表から導く（§2-3） |
| `src/constants/currencies.ts:26` `CURRENCY_NAME_KEYS` | 7行 | `currency.name.${code}` の型（テンプレートの型）で全コードを作る。辞書に全コードのキーが要る（§2-6） |
| `src/constants/currencies.ts:78` `RATE_INPUT_EXAMPLE` | 7行 | 表の `rateExampleJpy` へ |
| `src/constants/flags.ts:8` `FLAG_IMAGES` | `Record`・PNG 7枚（`assets/flags/` は7枚だけ） | `Partial<Record<…>>` にする。`flags.ts:3-6` に「PNG を編集・追加しない」とあるので、**画像の無い通貨は `CurrencyFlagImage`（`CurrencyFlagImage.tsx:20-29`）でコードの文字の小さな札を出す**（絵文字の `flag` は端末で見た目が揃わないので使わない）。PNG を足すかは画面の設計（UX-01）の判断として分ける |
| `src/app/(tabs)/calendar/index.tsx:44` `FLAG_IMAGES`（写し）・`:58` `FLAG_IMAGE_COMPACT_CURRENCIES` | `Partial` | 写しを消して `flags.ts` を使う。画像の無い通貨は同じ札 |
| `src/config/ocr-languages.ts:9` `CURRENCY_OCR_LANGUAGES` | `Record`・7行・「推測で追加しない」 | `Partial` にし、無い通貨は `['en-US']`。**値を決めるのは GX-19**（§2-7） |
| `src/config/translation-languages.ts:17` `CURRENCY_TRANSLATION_SOURCE` | `Record`・7行 | `Partial` にし、無い通貨は `null`（翻訳しない）。言語を決めるのは GX-09・GX-19 |
| `src/db/queries/rates.ts:16-21` `getAllRates` | `CURRENCY_CODES` から作る | 変えない（自動で33通貨になる。予備の表は円を軸のまま） |
| `src/stores/rate-store.ts:8-10` `DEFAULT_RATES` | `FOREIGN_CURRENCY_CODES` から作る | 変えない |
| 辞書 `src/i18n/dict/*.ts` の `currency.name.*` | 7キー（例 `ja.ts:911-917`） | 33キー（§2-6）。辞書の束（`dict/index.ts`）に登録済みは4言語、残り9言語は GX-17 で登録 |

一覧で選ばせている所：`trip-create.tsx:158`・`trip-edit.tsx:263` は `CURRENCY_CODES.map` で全通貨のボタンを並べる。33通貨では並べきれないので、「よく使う通貨（使用中の旅行・既定の基準通貨・端末の地域の通貨・最近使った通貨）」＋「すべての通貨」→ 既存の検索つきの画面 `currency-select.tsx`（`:21` で `matchesCurrencyQuery`）にする。ホームの通貨チップ（`index.tsx:844`・`index.web.tsx:115` の `currencyChipAction(…, FOREIGN_CURRENCY_CODES)`）は旅行の外では順に回すので、32通貨では回さず `currency-select` を開く。画面の形は UX-01 の判断で、データは変えない。

### 2-5. 記号の重複と表示の規則

- **規則1：記号は表の中で重ならない**（テストで全行の `symbol` が異なることを固定）。`$` は USD だけ、`¥` は JPY だけ。他の `$` の通貨は `HK$`・`S$`・`A$`・`CA$`・`NZ$`・`MX$`・`R$`・`NT$`（既存）。人民元は `CN¥`。`kr` の3通貨はコード（`SEK`・`NOK`・`DKK`）
- **規則2：記号が文字で終わる時（`CHF`・`Rp`・`RM`・`AED`・`SAR`・`R`・`SEK`…）は記号と数の間に改行しない空白（U+00A0）を入れる**。`placement: 'suffix'`（PLN・CZK・HUF）は数の後に空白と記号。既存7通貨の記号はどれも文字で終わらず `prefix` なので、`formatMoney`（`money-core.ts:144-152`）・`formatForeign`（`format.ts:30-37`）・`formatJpy`（`format.ts:21-24`）の出力は1文字も変わらない（INV-07）
- 3桁の区切りは今のまま `en-US` の `,`（`money-core.ts:136`）。地域ごとの区切り・記号の位置の言語別の変更は GX-18（本書では変えない）
- 退けた案：「その組（L・H）で重なる時だけ `US$` などに変える」。理由：分析・カレンダーのように基準通貨の違う額を並べる画面では組が1つに決まらず、同じ記号が別の通貨を指す。表で一意にすれば文脈に依らない
- レートの文は今どおりコードで書く（`describeRate` の `1 USD = 1,370 KRW`・`money-core.ts:183-198`）。基準通貨が円の旅行の `formatRate`（`format.ts:43-52`）は変えない

### 2-6. 通貨名の辞書キー

- キー：`currency.name.<CODE>`（33個）。値は「その言語での通貨の正式な名前」。13言語の辞書に全部要る（GX-03 の検査）
- **既存の矛盾（直す）：`currency.name.JPY` の値が全言語で「国内」を含む**（`ja.ts:917` の「円（国内）」・`en.ts:917` の「Yen (domestic)」・`zh-Hant.ts:914` の「日圓（國內）」ほか13言語）。これは「円＝基準通貨＝国内」を前提にした文で、基準通貨が円でない利用者（訪日客）には誤り
  - 直し方：`currency.name.JPY` を素の名前（ja「円」・en「Yen」…）にし、新しいキー `currency.label.domestic`（ja「{name}（国内）」・en「{name} (domestic)」…）を足す。選ぶ画面は `getCurrencyLabel(code, home, t)` ＝ `code === home` なら `t('currency.label.domestic', { name })`、それ以外は名前
  - 守ること：**H='JPY' の時の JPY の表示は13言語とも今と同じ文字列**（テスト：今の辞書の `currency.name.JPY` の値と、新しい関数の H='JPY' の出力を言語ごとに比べる）。各言語の「国内」の括弧の形は今の値から写す
  - 他の通貨も H と同じなら「（国内）」が付く（米国の利用者が米国を旅行する時の USD）
- 検索（`matchesCurrencyQuery`・`currencies.ts:45-53`）は素の名前で引く（「国内」では引けなくなる。影響は小さい）

### 2-7. OCR の記号の解釈との境界（GX-19 へ渡す所）

事実：`extract-prices.ts:238-290` の `extractPriceReadings` は JPY・KRW・THB・TWD・GBP・EUR だけ専用の分岐を持ち、それ以外は USD 型の小数の解析に流す。追加の通貨には「.」を3桁の区切りに使う通貨（IDR `Rp25.000`・VND `25.000₫`・TRY・BRL・DKK など）があり、USD 型で読むと `25.000` が 25 と読まれ、そのまま候補になる。ライブの換算の `detectCurrencyMarkers`（`live-text-core.ts:1527-1540`）は `元` を TWD（`:1530`）、`¥` を JPY と決めている（CNY と重なる）。

**決定（GX-16 と GX-19 の境界）**：

1. **専用の解析が無い通貨では、カメラの価格の候補を出さない（手入力）**。判定は純粋関数 `ocrPriceReadingEnabled(code)`（今の7通貨だけ true）。カメラの画面は false の時に OCR の価格の解析を呼ばず、「この通貨の値札の自動読み取りは準備中です。金額を入力してください」（辞書キー `camera.ocrUnsupported.*`）を出す。これは GX-19 の最初の一手（W-02）で、**追加の通貨を利用者に出す前に入れる**
2. 通貨ごとの解析（区切り・記号・単位の語）は GX-19 の本体（W-20）。1通貨ずつ、実際の値札の文字列の見本でテストを置いてから `ocrPriceReadingEnabled` を true にする
3. `ocr-languages.ts`・`translation-languages.ts` は §2-4 のとおり既定値で網羅だけを満たす。認識の言語・翻訳の元の言語の値は GX-19・GX-09 が決める
4. `detectCurrencyMarkers`（ライブの換算）は GX-19 で「旅行の L が CNY なら `元`・`¥` は CNY」にする。それまで追加の通貨の旅行ではライブの換算を出さない（gx05 §12-2 S9 の「訪日客の換算は GX-09 で扱い、それまで出さない」と同じ扱い）

回帰テストの形：既存7通貨では `extractPriceReadings` の全既存テストがそのまま通る／`ocrPriceReadingEnabled` が7通貨だけ true／カメラの価格の解析を呼ぶ関数が、false の通貨では解析の関数を呼ばない（spy）。

### 2-8. 既存7通貨の保存値と表示が変わらないことの確かめ方

1. 表のテスト：7通貨の `code`・`symbol`・`decimals`・`placement` が固定値と同じ（INV-06）
2. 書式の格子比較：`formatMoney`・`formatHomeAmount`・`formatForeign`・`formatJpy`・`formatTripRate`・`formatShortRate`・`formatManualRate`・`formatAxisLabelsForHome` を、7通貨 × 額の格子（0・小数・0.5 の境目・大きい額・負）で、変更の前の commit の関数の出力と文字列で比べる（gx05 の段階 d と同じ「切り出す前の式と `Object.is`」の方式）
3. 保存の4つの値：`save-values-core.test.mjs`（commit `1bf69ce` の式との比較）がそのまま通る
4. 基準通貨の正規化：今は有効でない値（`'XYZ'`・`'jpy'`・空文字など）が引き続き 'JPY' になる。**`history-home-currency.test.mjs:202` は `'CNY'` を「無効な値」の例に使っているので、CNY を足すと前提が崩れる**。ISO の「通貨なし」の `'XXX'` と試験用の `'XTS'`（どちらも表に足さない）に置き換える（W-01 の作業）
5. tsc が `Record<CurrencyCode, …>` の網羅を検査する（§2-4 の Partial にした所を除く）

## 3. 基準通貨の選択（GX-06 の C4・C2・SF4）

### 3-1. 既定の基準通貨

- 保存先：kv のキー `home_currency_v1`（gx05 §2 と同じ名前）。値は通貨コードの文字列。Web は localStorage の `travelrate:home_currency_v1`。**利用者が選んだ時だけ書く**（自動では書かない）
- 決め方（純粋関数 `resolveDefaultHome({ stored, hasExistingData, deviceCurrency })`）：
  1. 保存された値が表にあれば、それ
  2. 無く、既存の利用者（`getAllTrips`〈アーカイブを含む・`trips.ts:31-35`〉が1件以上、または記録が1件以上：gx05 §11 C6）なら 'JPY'（今の利用者の挙動を変えない）
  3. 無く、新しい利用者で、端末の地域の通貨（`expo-localization` の `getLocales()[0].currencyCode`）が表にあれば、それを**候補**にする
  4. それ以外は**候補なし**（gx05 §2 の「無ければ 'JPY'」から変える：§3-7 の矛盾 1）
- 最初の旅行の作成画面で基準通貨を選ばせる。候補があれば選んだ状態で出し、候補なしなら選ぶまで作成のボタンを押せない（自動で決め切らない＝gx05 §2 の方針）。作成した時に、選んだ値を `home_currency_v1` に書く
- 設定の画面に「基準通貨（新しい旅行の既定）」を置き、いつでも変えられる。**変えても既存の旅行の `target_currency` は変わらない**（変わるのは次に作る旅行だけ）
- 端末の地域の通貨を読むため、`device-locale-core.ts:9-12` の `DeviceLocale` に `currencyCode?: string | null` を足す（パッケージは既に依存にある：`package.json:21`）。Web では null（`device-locale-core.ts:5`）なので候補なし

### 3-2. 旅行の作成時に書く経路（C4）

- `insertTrip`（`trips.ts:46-58`）の引数に `target_currency` を足し、INSERT の列に入れる。**新規作成だけ**（gx05 §11 C4）。'JPY' の時は既定値と同じ行になる
- 作成の4経路で同じ値を渡す：ネイティブ `createTrip`（`use-trips.native.ts:43-65`）・`endCurrentAndCreateTrip`（`use-trips.native.ts:127-151`）、Web `createTrip`（`use-trips.ts:70-99`。今は `target_currency: 'JPY'` の直書き `:85`）・`endCurrentAndCreateTrip`（`use-trips.ts:166-198`・`:184`）
- 自動のレートで作る時（Pro）は、同じ INSERT で `rate_mode`・`auto_*` も書く（§4-3。v8 の後）
- 作成画面：現地通貨 L・基準通貨 H（§3-1 の既定）・レート（手動の入力、または Pro の自動）。L＝H なら国内でレートを聞かない（今の国内の扱い）

### 3-3. 変更の規則（決定C・C2）

- 条件と形は gx05 §11 C2・§12-2 S6・§13 SF2・§14 のまま（記録が1件でもあれば変えない・判定と更新は1文・旅行の id の bind は1か所・拒否なら何も書かない・成功の後 `getTripById` → `setActiveTrip`）
- **v8 の後は、同じ1文で為替の列も新しい基準通貨の値にする**（足すのは SET の列だけ。条件は変えない）：

```sql
UPDATE trips
   SET target_currency = ?, manual_rate = ?, budget_jpy = ?,
       rate_mode = ?, auto_rate = ?, auto_rate_date = ?, auto_rate_provider = ?, auto_rate_fetched_at = ?,
       updated_at = datetime('now')
 WHERE id = ?
   AND NOT EXISTS (SELECT 1 FROM conversion_history WHERE conversion_history.trip_id = trips.id)
```

  `auto_*` は、画面が持つスナップショットから新しい組で作った値（作れなければ NULL）。旧い基準通貨の単位の自動の値を残さない（`manual_rate`・`budget_jpy` を同じ文で SET する S6 と同じ理由）
- 「購入記録」の数え方は H-GX13 の推奨②（候補を含む全記録）のまま（§9-2 HX-4）
- 現地通貨 L の変更（`trip-edit`）は既存の確定仕様のまま（記録があっても確認の後に変えられる・H-GX11 の注記）。自動の旅行で L を変える時は、`base_currency` と `auto_*`（新しい組の値か NULL）を**同じ1文**で書く（§4-3）
- `updateTrip`（`trips.ts:61-75`）は `Object.keys` をそのまま SET 句に使っている。gx05 §11 C2 のとおり実行時の列名の許可リストを持たせる。許可する列：`name`・`budget_jpy`・`base_currency`・`manual_rate`・`started_at`・`ended_at`・`is_active`（今の型の列）＋ v8 の `rate_mode`。**`target_currency` と `auto_*` は許可しない**（前者は C2 の専用の関数、後者は §4 の専用の関数だけが書く）

### 3-4. 保存の直前の読み直し（SF4）

- gx05 §13 SF4・§14-2-4 のまま：`addEntry`（ネイティブ `use-history.ts:86-121`・Web `use-history.web.ts:103-143`）は INSERT の直前に旅行の `target_currency` を読み直し、画面が使った基準通貨と違えば保存しない（拒否を足すだけ・4つの値は変えない）
- **本書は SF4 の条件を広げない**。レート（自動の値）が画面の表示の後に更新されても拒否しない。理由：記録には「画面が換算に使ったレート」を入れるのが正しい（INV-12）。自動の更新と保存がぶつかるたびに保存が失敗すると、Pro+ の定期の更新で保存が不安定になる
- 足すのは、`addEntry` が出所（§4-2-4 の `provenance`）を受け取って INSERT に入れることだけ（W-07）

### 3-5. 「JPY の旅行＝国内」の一般化

一般化は GX-06 の段階 b〜d で入っている（`isDomesticTrip`・`isDomesticRecord`・`home-currency-core.ts:82-94`。保存の4つの値も L＝H で判定：`save-values-core.ts:89-92`）。本書で残りを決める：

| 残っている円の前提 | 場所 | 扱い |
|---|---|---|
| 通貨名の「（国内）」 | 13言語の `currency.name.JPY` | §2-6 で直す |
| `FOREIGN_CURRENCY_CODES`（JPY を除いた一覧） | `currencies.ts:59` | 意味を「円を軸にした予備の表（`exchange_rates`）の対象」と注記して残す。旅行の外の通貨チップは §2-4 のとおり `currency-select` へ |
| 予備のレートの表が円を軸 | `exchange_rates`・`rate-setup.tsx` | 変えない（gx05 §6・S1）。H≠'JPY' では使わない |
| 入力例が1単位あたりの円 | `currencies.ts:78-109` | 表の `rateExampleJpy` から `getRateInputExampleForHome` で作る（今の関数のまま） |
| 翻訳の元の言語で JPY は翻訳しない | `translation-languages.ts:17-27` | GX-09（「現地の言語＝表示言語なら翻訳しない」へ） |
| 換算の向きの型名 `'TO_JPY' \| 'FROM_JPY'` | `currencies.ts:62` | 名前だけ（意味は「基準通貨へ／から」）。変えない（呼び出しが多く、名前の変更は値を変えない） |
| `formatRate` の `code === 'JPY'` → 「変換なし」 | `format.ts:44` | H='JPY' の時だけ呼ばれる（`formatTripRate`・`format.ts:97-102`）ので正しい。変えない |

### 3-6. Web 版

- 旅行と記録は localStorage（`use-trips.ts:14`・`use-history.web.ts:20`）。C4 は §3-2 の Web の2経路。C2 は gx05 §12-2 S6 のとおり同じ条件（記録0件）と許可リストを Web の `editTrip`（`use-trips.ts:101-117`。今は `{ ...t, ...fields }` で許可リストなし）にも入れる
- 既定の基準通貨は localStorage の `travelrate:home_currency_v1`
- 為替の自動取得：Web は配布していない検証用の画面なので、**開発の時（`__DEV__`）だけ模擬の出所（`FxSource` の模擬）で画面を確かめ、それ以外の Web では自動取得の画面を出さない（手入力だけ）**。Web の trips の読み込み（`use-trips.ts:17-38` の `loadAll`）は v8 の列を `?? null` で補う
- Pro+ の JSON の Web の保存先は §5-3

### 3-7. gx05 との矛盾・補足（列挙）

| # | gx05 の記述 | 本書 | 扱い |
|---|---|---|---|
| 1 | §2「端末の地域の通貨が7通貨にあればそれ、無ければ 'JPY'」 | 表に無ければ**候補なし**（選ぶまで作成できない） | 本文（§1〜§9）の変更。§11〜§14 とは矛盾しない。世界の利用者に円を既定で出すと、訪日客が L＝H＝JPY の「国内」の旅行を作ってしまうため |
| 2 | §0「DB v8 下書きの『既存の表へ列を足さない』原則と矛盾しない」・`proplus-db-v8-draft.md` の同じ原則 | v8 で `trips` に5列・`conversion_history` に3列を足す（§7-1） | **矛盾**。Human の確認（§9-2 HX-1）。足すだけで既存の行は書き換えない |
| 3 | §11 C3「7通貨に無い `target_currency` は 'JPY'」 | 「通貨の表に無い」へ読み替え（33通貨） | 振る舞いは同じ形のまま広がる |
| 4 | §11 C2 の SQL | v8 の後は SET の列が増える（§3-3） | 条件は変えない。db-guardian の再確認の対象 |
| 5 | §1 の表 `manual_rate`＝「1 L あたりの H」 | 「**利用者が入れた**1 L あたりの H」。自動の値は `auto_rate` | 意味を狭めて明確にした（既存の行の値は全部手入力なので同じ） |
| 6 | §9「前の版へ戻しても DB は読める」 | 通貨を足した後に前の版へ戻すと、表に無い L の旅行を古い版が読んで落ちる | 「Build は前へ進めるだけ」（gx05 §9）を守る。§7-5 |
| 7 | `currencies.ts:64-76` の注記「本アプリは為替APIを持たず、レートはユーザーの手入力が正本」 | 自動取得を足す | 注記を W-03（`currencies.ts` を触る単位）で直す（入力例の扱いは変わらない） |

## 4. 為替の自動取得と更新（GX-14・GX-15）

### 4-1. 方針（要約）

- **取得した値は「旅行の自動の値」（`trips.auto_*`）と端末のスナップショット（kv）にだけ入れる。** `manual_rate`・`exchange_rates`・保存済みの記録には入れない（INV-01・INV-08）
- 記録の保存は今と同じ INSERT の1回で、`rate_used` には画面が換算に使ったレートを入れる。出所・レート日付を新しい列に一緒に入れる（INV-12）
- 通信は Pro 以上・同意済み・決まった契機（§4-9）だけ。無料版・未同意・換算・OCR・表示では通信しない（INV-09・INV-10）
- 出所は `FxSource` で抽象化し、自社の中継と Frankfurter への直接取得を Build の設定で切り替える。**実行中に黙って出所を切り替えない**（調査 §7-1）

### 4-2. データモデル

#### 4-2-1. スナップショット（kv。DB の表は作らない）

理由：スナップショットは「最後に成功した1件」があれば足り、履歴を問い合わせることがない。DB の表にすると v8 の移行（保護領域）が増える。kv は `travelrate.db` と別の保存先なので、壊れても記録に影響しない（`dev-plan-override.ts:6` の注記と同じ理由）。

| kv のキー（Web は `travelrate:` を前に付けて localStorage） | 値（JSON） | 書く時 |
|---|---|---|
| `fx_snapshot_v1` | `FxSnapshot`（下） | 検査（§4-7）を通った取得の後だけ。失敗した取得では書かない（最後の成功を残す） |
| `fx_state_v1` | `{ lastAttemptAt: string \| null, lastSuccessAt: string \| null, lastError: 'network' \| 'timeout' \| 'http' \| 'invalid' \| 'unconfigured' \| null, consecutiveFailures: number, nextAutoAttemptAt: string \| null }` | 取得の試みのたび |
| `fx_settings_v1` | `{ consent: { version: number, acceptedAt: string } \| null, periodicUpdate: boolean }` | 利用者の操作の時だけ（同意・取り消し・定期更新の切り替え） |

```ts
// src/lib/fx/fx-snapshot-core.ts
export type FxProvider = 'frankfurter' | 'ecb' | 'mock';
export type FxVia = 'relay' | 'direct' | 'mock';
export type FxSnapshot = {
  schema: 1;
  base: 'USD';                 // レートは「1 USD あたりのその通貨」。USD 自身は 1
  provider: FxProvider;        // 値の出所（中継が予備へ切り替えたら 'ecb'）
  via: FxVia;                  // どこから受け取ったか
  fetchedAt: string;           // 出所から値を取った日時（ISO 8601・UTC）。中継の時は中継の fetched_at
  receivedAt: string;          // 端末が受け取った日時（ISO 8601・UTC。間隔の判定に使う）
  rates: Partial<Record<CurrencyCode, { rate: number; date: string /* YYYY-MM-DD */ }>>;
  suspect: CurrencyCode[];     // 前回のスナップショットとの比較で急変した通貨（§4-7）
};
```

- 日時はすべて UTC の ISO 文字列。表示だけ端末の時刻帯にする
- 読み込みで `schema !== 1`・形が違う時は「スナップショットなし」として扱い、上書きは次の成功した取得の時だけ（壊れた値で計算しない）

#### 4-2-2. 旅行の列（v8 で `trips` に足す。NULL を許す・既定値なし・CHECK なし）

| 列 | 型 | 意味 | 既存の行 | 読む時の正規化 |
|---|---|---|---|---|
| `rate_mode` | TEXT | 'auto'＝自動。NULL・'manual'・それ以外＝手動 | NULL（＝手動。今と同じ） | `rateModeOf(v) = v === 'auto' ? 'auto' : 'manual'` |
| `auto_rate` | REAL | 自動の値。1 L あたりの H。**丸めない**（調査 §4「丸めは表示時だけ」） | NULL | 有限で >0 の時だけ有効。それ以外は「値なし」 |
| `auto_rate_date` | TEXT | その組のレート日付（L と H の日付の**古い方**・調査 §3） | NULL | `YYYY-MM-DD` 以外は「値なし」 |
| `auto_rate_provider` | TEXT | `FxProvider` | NULL | 知らない値はそのまま表示しない（出典なしと表示） |
| `auto_rate_fetched_at` | TEXT | 元のスナップショットの `fetchedAt` | NULL | ISO として読めない時は「値なし」 |

- CHECK を付けない理由：SQLite の `ADD COLUMN` に CHECK を付けると、既存の行の検査の扱いを審査で確かめる必要が出る。値の範囲は読む時の正規化と書く関数（§4-3）の型で守る
- 国内の旅行（L＝H）では `rate_mode`・`auto_*` を書かない（NULL のまま）。読んでも使わない（§4-2-3）
- `TripRow`（`trips.ts:5-18`）に5つを `?: … | null` で足す。Web の旅行（localStorage）にも同じ名前で持ち、読み込み（`use-trips.ts:17-38`）で `?? null` を補う

#### 4-2-3. 使うレートを決める純粋関数 `resolveTripRate`

```ts
// src/lib/fx/trip-rate-core.ts
export type RateProvenance = { source: 'manual' | 'auto' | 'none'; date: string | null; provider: FxProvider | null };
export type FxStaleness = 'fresh' | 'stale' | 'needs_confirmation' | 'unavailable';
export type ResolvedTripRate = {
  rate: number;                 // 画面の換算と保存に使う値。使えない時は 0（＝今の「レート未設定」と同じ扱い）
  provenance: RateProvenance;
  mode: 'domestic' | 'manual' | 'auto';
  staleness: FxStaleness | null; // 自動の時だけ
};
export function resolveTripRate(
  trip: Pick<TripRow, 'base_currency' | 'target_currency' | 'manual_rate' | 'rate_mode' | 'auto_rate' | 'auto_rate_date' | 'auto_rate_provider' | 'auto_rate_fetched_at'>,
  now: Date,
  staleConfirmed: boolean,      // 7日超の値を使うと利用者が確かめたか（メモリだけ・旅行ごと）
): ResolvedTripRate;
```

| 旅行の状態 | `rate` | `provenance` |
|---|---|---|
| 国内（`isDomesticTrip`。`rate_mode` に依らない） | `manual_rate ?? 0`（今の画面の値と同じ。国内の1は今どおり保存の4つの値の関数が決める：`save-values-core.ts:89-92`） | `{ source: 'none', date: null, provider: null }`（`mode: 'domestic'`） |
| 手動（`rate_mode` が 'auto' 以外） | `manual_rate ?? 0`（**今の画面の `activeTrip?.manual_rate ?? 0` と同じ値**） | `{ source: 'manual', … null }` |
| 自動・`fresh` または `stale` | `auto_rate` | `{ source: 'auto', date: auto_rate_date, provider: auto_rate_provider }` |
| 自動・`needs_confirmation` | `staleConfirmed` なら `auto_rate`、でなければ 0 | 同上（0 の時も同じ。保存はできないので記録には入らない） |
| 自動・`unavailable`（値なし・14日超） | 0 | 同上 |

- 自動で使えない時に `manual_rate` へ黙って戻らない（出所を黙って切り替えない・調査 §7-1）。画面は「レートを確認してください」と「再取得」「手動に切り替え」を出す
- 古さ（`staleness`）は §4-8 の `fxStaleness(auto_rate_fetched_at, auto_rate_date, now)`
- 今のレートの読み手（2026-12-03 の grep：`.manual_rate` を読む画面は `converter.tsx:81`・`index.tsx:285`・`index.tsx:913`・`index.web.tsx:68`・`history/index.tsx:175`・`translation.tsx:318-324`・`settings.tsx:200-201,254`・`trip-created.tsx:31,71-72`・`trip-list.tsx:119,189`・`ActiveTripSwitchSheet.tsx:53`・`trip-edit.tsx:58,157`・`rate-setup.tsx:33,52,101-102`、関数は `live-text-core.ts:1512-1519` の `resolveTripPriceConversion`・`format.ts:105,115-116`）を2つに分ける：
  - **「今のレート」を使う所**（換算・保存・表示・翻訳の換算・旅行の一覧）→ `resolveTripRate(...).rate` に置き換える
  - **「利用者が入れた値」を編集する所**（`trip-edit.tsx`・`rate-setup.tsx` の入力欄の初期値）→ `manual_rate` のまま
  - 静的テスト：`.manual_rate` を読んでよいファイルの許可リスト（`db/queries/trips.ts`・`hooks/use-trips*.ts`・`lib/fx/trip-rate-core.ts`・`trip-edit.tsx`・`rate-setup.tsx`・型の定義）を持ち、それ以外の `src/app`・`src/components`・`src/lib`・`src/utils` の `.manual_rate` は失敗にする（読み残すと自動の旅行が「未設定」に見える）。判定はコメント（`//`・`/* */`）を除いた本文の、プロパティの読み出しの形（`.manual_rate`・`?.manual_rate`・分割代入の `manual_rate`）だけを見る（`currencies.ts:69`・`format.ts` のコメントの `trips.manual_rate` を拾わない）

#### 4-2-4. 記録の列（v8 で `conversion_history` に足す。NULL を許す・既定値なし）

| 列 | 型 | 値 | 既存の行 |
|---|---|---|---|
| `rate_source` | TEXT | 'manual' \| 'auto' \| 'none'（国内） | NULL（＝v8 より前。出所は不明として表示しない） |
| `rate_date` | TEXT | 自動の時のレート日付（`YYYY-MM-DD`）。手動・国内は NULL | NULL |
| `rate_provider` | TEXT | 自動の時の `FxProvider`。手動・国内は NULL | NULL |

- **書くのは `insertHistory`（`history.ts:238-261`）の INSERT だけ**。引数に `provenance?: RateProvenance` を足し、無い時は3列とも NULL（呼び出しを1つずつ移せる）。UPDATE する関数は作らない
- 保存の4つの値の関数（`nativeHomeSaveValues`〈`save-values-core.ts:80-94`〉・`converterSaveValues`〈`:127`〉・`webHomeSaveValues`〈`:171`〉）に `resolved: ResolvedTripRate` を渡し、戻り値に `provenance` を足す。`rate` は今の式のまま（`rateToSave = currencyToSave === home ? 1 : manualRate` の `manualRate` に `resolved.rate` を入れる）。`provenance` は、国内（関数が `rate = 1` を使う時）は `{ source: 'none' }`、それ以外は `resolved.provenance`。**H='JPY'・手動の旅行では4つの値が今と同じ**（回帰テスト）
- 換算タブの予備のレート（`save-values-core.ts:113-117`：旅行のレートが0で H='JPY' なら `exchange_rates` の値を使う）は、**手動の旅行の時だけ**残す。自動の旅行で値が使えない時は予備に落ちない（自動と手入力の表の値を黙って混ぜない）。予備を使った保存の `provenance` は `{ source: 'manual' }`（`exchange_rates` は手入力の表）
- `addEntry`（ネイティブ `use-history.ts:86-121`・Web `use-history.web.ts:103-143`）は `provenance` を受け取って `insertHistory` に渡すだけ。Web は記録の JSON に `rate_source`・`rate_date`・`rate_provider` を足す
- 記録の詳細の画面に「レート：1 USD = 150.2 円（自動・2026-12-02・Frankfurter）」「（手動）」を出す。NULL は今の表示のまま
- CSV（`src/lib/csv-export-core.ts`）には**今回は足さない**（INV-07：CSV の出力を変えない。足すなら列の追加を別に決める）

#### 4-2-5. `exchange_rates`・`trips.manual_rate` との関係

| 保存先 | 誰が書くか | 自動の値との関係 |
|---|---|---|
| `exchange_rates` | 利用者（`rate-setup` → `upsertRate`・H='JPY' かつ L≠'JPY' の時だけ） | **自動の処理は読まない・書かない**。画面に「自動の値で埋める」ボタンも作らない（`trip-rate-input-core.ts:5-13` に記録された「KRW の旅行に USD の 162 が入った」と同じ形の取り違えを、表どうしの写しで作らないため） |
| `trips.manual_rate` | 利用者（旅行の作成・編集・レートの設定） | 自動の処理は書かない。自動→手動の切り替えの時、入力欄の初期値に今の自動の値を**提案として**出してよい（保存は利用者の確定の操作） |
| `trips.auto_*` | 自動の処理（§4-3 の関数だけ） | — |
| `conversion_history.rate_used` | `insertHistory` の INSERT だけ | 自動の旅行では、その時の `auto_rate` の値の写し。その後で `auto_rate` が変わっても記録は変わらない |

### 4-3. 旅行の自動の値を書く関数（`src/db/queries/trip-auto-rate.ts` に集める）

| 関数 | SQL（1文） | 呼ぶ所 |
|---|---|---|
| `insertTrip`（拡張） | 今の INSERT に `target_currency`（C4）と、自動で作る時だけ `rate_mode`・`auto_*` を足す。`manual_rate` は利用者の入力（自動で作った時は 0） | 作成の4経路（§3-2） |
| `setTripAutoRate(db, id, expect: { local, home }, v)` | `UPDATE trips SET auto_rate=?, auto_rate_date=?, auto_rate_provider=?, auto_rate_fetched_at=? WHERE id=? AND rate_mode='auto' AND base_currency=? AND target_currency=?` | 再取得・定期の更新。**`updated_at` を変えない**（利用者の編集ではない。旅行の並びは `is_active`・`created_at` で `updated_at` を使わない：`trips.ts:24-35`）。戻り値の `changes` が 0 なら「旅行の組が変わった」として何もしない |
| `switchTripToAuto(db, id, expect, v)` | `UPDATE trips SET rate_mode='auto', auto_rate=?, auto_rate_date=?, auto_rate_provider=?, auto_rate_fetched_at=?, updated_at=datetime('now') WHERE id=? AND base_currency=? AND target_currency=? AND base_currency <> target_currency` | 手動→自動（利用者の操作） |
| `switchTripToManual(db, id, manualRate)` | `UPDATE trips SET rate_mode='manual', manual_rate=?, updated_at=datetime('now') WHERE id=?` | 自動→手動（利用者がレートを確定した時）。`auto_*` は消さない（使われない） |
| `changeAutoTripLocalCurrency(db, id, newLocal, v \| null)` | `UPDATE trips SET base_currency=?, auto_rate=?, auto_rate_date=?, auto_rate_provider=?, auto_rate_fetched_at=?, updated_at=datetime('now') WHERE id=? AND rate_mode='auto'` | 自動の旅行で L を変えた時（新しい組の値。スナップショットに無ければ NULL＝取得不可） |
| C2 の関数（§3-3） | 基準通貨の変更の1文に `rate_mode`・`auto_*` を足す | 基準通貨の変更 |

- どの関数も `conversion_history` を書かない。`exchange_rates` を書かない。`manual_rate` を書くのは `switchTripToManual`（利用者の確定）と既存の編集だけ
- `updateTrip`（`trips.ts:61-75`）の許可リスト（§3-3）に `auto_*` を入れない（自動の値はこの表の関数だけが書く）

### 4-4. プランごとの動き

プランは `resolvePlanTier`（`plan-tier-core.ts:54`）・`isTierAtLeast`（`:80`）で判定する。`FREE_LIMITS` は変えない。

| 場面 | 無料版 | Pro | Pro+ |
|---|---|---|---|
| 旅行の作成のレート | 手入力だけ。「参考レートを取得（Pro）」の案内を出してよい（押すと購入の画面。通信しない） | 「参考レートを取得」を押すと、同意（§4-10）の後で取得 → 値と出所・日付を見せ、「この値で作成」で自動の旅行として作る（手入力も選べる） | Pro と同じ |
| 手動の再取得 | なし | あり（成功の後1時間は通信せずキャッシュを使う。§4-9） | あり |
| キャッシュ・オフライン | — | 最後の成功を使う。古さは §4-8 | 同じ |
| 手動への切り替え | — | いつでも | いつでも |
| 定期の自動更新 | なし | なし（自動の旅行の値は、作成と手動の再取得の時だけ変わる） | 設定 `periodicUpdate` が on の時、起動・前面復帰で（§4-9） |
| 最終取得日時・出典・状態の表示 | — | 出所・レート日付・状態を出す | 加えて最終取得日時・次の自動更新の目安・最後の失敗の理由 |

### 4-5. プランが下がった時

- **DB と kv を書かない**（下がった時の書き込みの処理を作らない）。自動の旅行は `rate_mode='auto'` のまま、最後の `auto_rate` を §4-8 の古さの規則で使い続ける（利用者が既に得た値で、消すと旅行のレートが突然無くなる）
- Pro+ → Pro：定期の更新が止まる（`isTierAtLeast(tier, 'proplus')` が偽になり、契機の判定が通信しない）。`periodicUpdate` の設定値は残す（戻った時に同じ動き）
- Pro → 無料版：通信はすべて止まる。値が 7日を超えたら確認の後に使え、14日を超えたら使えない（`rate = 0`）。手動への切り替えは無料版でもできる（手入力は無料の機能）
- 無料版の旅行の数・保存の数の上限は今のまま（自動の旅行も1件と数える）

### 4-6. 出所の抽象化（`FxSource`）

```ts
// src/lib/fx/fx-source.ts
export type FxFetchResult =
  | { ok: true; snapshot: FxSnapshot }
  | { ok: false; error: 'network' | 'timeout' | 'http' | 'invalid' | 'unconfigured' };
export interface FxSource {
  readonly id: 'relay' | 'frankfurter_direct' | 'mock';
  fetchLatest(signal: AbortSignal): Promise<FxFetchResult>;
}
export function createFxSource(kind: FxSourceKind): FxSource; // kind は src/config/fx.ts の FX_SOURCE
```

- 選ぶのは Build の設定 `FX_SOURCE`（`src/config/fx.ts` の1か所）。実行中に切り替えない・失敗した時に別の `FxSource` へ落ちない。中継の中で予備（ECB）へ切り替えるのは中継の判断で、応答の `provider` が変わり画面にも出る（調査 §7-1）
- 開発（`__DEV__`）の既定は `mock`（固定の値・日付を返す。通信しない）。本番の値は §9-2 HX-2

**自社の中継の応答の契約 `GET /v1/fx/latest`**（中継の repo には今 `/v1/fx/*` が無い：`gateway.mjs:341-342` の経路の一覧。作るのは W-11）

| 項目 | 決め |
|---|---|
| 要求 | `GET /v1/fx/latest`。引数なし（全端末が同じ URL＝CDN のキャッシュが効く）。本人の認証なし（利用者を識別する値を送らない）。`User-Agent` はアプリの名前と版だけ |
| 応答 200 | `{ "schema": 1, "base": "USD", "provider": "frankfurter" \| "ecb", "fetched_at": "<ISO UTC>", "next_update_after": "<ISO UTC>", "status": "ok" \| "stale", "rates": { "<CODE>": { "rate": <number>, "date": "YYYY-MM-DD" }, … } }`。`rates` はアプリの通貨の表の通貨だけ（中継側にも同じ一覧を持つ）。`status: "stale"` は「出所から取れず最後の成功を配っている」 |
| 応答 503 | `{ "error": "unavailable" }`（一度も取れていない時だけ）。他の失敗は最後の成功を 200 の `stale` で返す |
| キャッシュ | `Cache-Control: public, max-age=3600` |
| 中継の取得 | 要求を受けた時に、持っている値が `next_update_after` を過ぎていれば出所から取り直す（Cron を使わない。Workers の Cron の要否は H-P12 と一緒に Human）。出所：Frankfurter v2 `GET https://api.frankfurter.dev/v2/rates?base=USD&quotes=<表の通貨を並べた固定の文字列>`（応答は `[{ date, base, quote, rate }]`：調査 §2-6）。失敗したら 1時間後・3時間後に再試行し、それも失敗なら最後の成功を配る（調査 §7-2）。予備は ECB（調査 §3 案1）。**ブレンド値だけを配り、`providers` の中身は配らない**（調査 §5） |
| 中継の記録 | 利用者の IP・要求の中身をログに残さない（AI 翻訳の中継と同じ扱い） |
| 地域の制御 | 中継の「要求元の国・地域による 451」（commit `bd34873`）は AI の事業者の対応地域のためのもの。FX は AI の事業者を呼ばないので掛けない（中継の設計として W-11 で明記） |

**直接取得 `frankfurter_direct`**：端末から上の Frankfurter v2 の URL（中継と同じ固定の URL）を `User-Agent` つきで取り、`[{date, base, quote, rate}]` を `FxSnapshot` へ直す（`provider: 'frankfurter'`・`via: 'direct'`・`fetchedAt` は受け取った時刻）。予備の出所は持たない（失敗はキャッシュで受ける）。React Native の `fetch` で `User-Agent` の見出しが送られるかは未確認（W-10 の実機の確認項目）。

**取得の共通**：`AbortController` で 10秒で打ち切る（`timeout`）。HTTP の 200 以外は `http`。JSON として読めない・形が違う・§4-7 の検査で全通貨が落ちる時は `invalid`。

### 4-7. 検査

1. **形の検査**（`validateSnapshot`・純粋関数）：`schema === 1`・`base === 'USD'`・通貨ごとに `rate` が有限で >0・`date` が `YYYY-MM-DD` で、端末の UTC の日付の翌日より後でなく 30日より前でない。合わない通貨は**その通貨だけ落とす**（取得不可になる）。USD は 1 を補う。表に無い通貨は捨てる。残りが USD だけなら `invalid`
2. **急変の検査（スナップショット）**：前回のスナップショットがあれば、通貨ごとに `|新 / 旧 − 1| > 0.30` の通貨を `suspect` に入れる（値は捨てない。1つのスナップショットの中で計算するため）
3. **急変の検査（旅行）**：自動の旅行へ新しい値を入れる前に、旅行の今の `auto_rate` と比べて `|新 / 旧 − 1| > 0.30` なら**入れない**（`setTripAutoRate` を呼ばない）。画面に「新しいレートが大きく変わっています（要確認）」と新旧の値を出し、利用者が「新しい値を使う」を押した時だけ入れる。旅行に値が無い・組の通貨が `suspect` の時の作成も同じ確認を出す
4. **クロスレート**（INV-11）：`crossRate(snapshot, local, home) = rates[home].rate / rates[local].rate`（1 L あたりの H）。組の日付は2つの `date` の古い方、出所は `snapshot.provider`。どちらかが無ければ取得不可
5. 閾値（0.30・30日）は `src/config/fx.ts` に置く

### 4-8. 古さの4状態（調査 §7）

`fxStaleness(fetchedAt, rateDate, now)`（純粋関数。`age = now − fetchedAt`、`dateAge = 端末の UTC の今日 − rateDate`）：

| 状態 | 条件（上から順に判定） | 表示・動き |
|---|---|---|
| `unavailable`（取得不可） | 値が無い・`age > 14日` | 使わない（`rate = 0`）。「手動で入力」「再取得」 |
| `needs_confirmation`（古い・要確認） | `age > 7日` | 既定は使わない。「◯日前のレートです。使いますか」→ 確かめたら使う（旅行ごと・アプリを閉じるまで。メモリだけ）。保存した記録は `rate_source='auto'` とその日付が残る |
| `stale`（古い・使用可） | `age > 36時間`、または `dateAge > 5日` | 使う。「◯日前のレートです」 |
| `fresh`（最新） | それ以外 | 通常の表示 |

境目の値（36時間ちょうど・7日ちょうど・14日ちょうど・`dateAge` 5日ちょうど）はテストで固定する（ちょうどは軽い方の状態）。数値は `src/config/fx.ts`。端末の時計が狂っていると判定がずれる（限界として表示の画面に取得日時を出す）。

### 4-9. 取得の契機と間隔（iOS の背景の処理を使わない）

背景の取得（Background Fetch・BGTaskScheduler）は使わない。理由：iOS は実行の時刻を保証せず、依存（`expo-background-task` など）と実機の確認（H-X04）が増える。**更新はアプリを開いている時だけ**起き、開かなければ値は古くなる（古さは §4-8 で必ず見える）。

判定は純粋関数 `shouldFetch(trigger, ctx)`（`fx-schedule-core.ts`）。`ctx = { tier, settings, state, snapshot, activeTrip, now }`。

| 契機 `trigger` | 通信する条件（全部を満たす） |
|---|---|
| `create`（旅行の作成で「参考レートを取得」） | Pro 以上・同意あり・**キャッシュの `receivedAt` から1時間以上**（1時間未満はキャッシュを使い通信しない） |
| `manual`（再取得のボタン） | Pro 以上・同意あり・キャッシュから1時間以上・最後の試みから60秒以上（連打の防止） |
| `launch` / `foreground`（起動・前面復帰。`AppState` が 'active' になった時） | Pro+・同意あり・`periodicUpdate`・使用中の旅行が自動（`rate_mode='auto'` かつ国内でない）・最後の成功から12時間以上・`nextAutoAttemptAt` を過ぎた |
| 換算・保存・OCR・表示・カメラ | **常に通信しない**（この契機は無い） |

- 失敗の時：`consecutiveFailures` を足し、`nextAutoAttemptAt = now + [1, 3, 6, 24][min(n−1, 3)] 時間`（自動の契機だけに効く。手動は60秒の間隔だけ）。成功で0に戻す
- 成功の後：使用中の旅行（`getActiveTrips` の `is_active = 1`・`trips.ts:24-28`）が自動なら、§4-7-3 の検査を通して `setTripAutoRate`。**アーカイブした旅行・使用中でない旅行は更新しない**（作った時・最後に使った時の値のまま）
- 1回に通信するのは1本。実行中に別の契機が来たら同じ Promise を待つ（重ねない）
- 数値（1時間・60秒・12時間・失敗の間隔・10秒）は `src/config/fx.ts` の1か所

### 4-10. 表示・同意・失敗の時

| 項目 | 決め |
|---|---|
| 同意 | 初めて「参考レートを取得」を押した時に説明を出す：通信先（中継、または Frankfurter）・送るもの（利用者を識別する値は送らない。直接取得では端末の IP が Frankfurter に届く）・参考値であること・設定でいつでも止められること。「使う」で `fx_settings_v1.consent = { version: 1, acceptedAt }`。Pro+ はこの画面で「旅行中は自動で更新する」（`periodicUpdate`・既定 on）を選べる。**断った時は何も保存せず、通信しない**（次に利用者が押した時にまた出す） |
| 同意の取り消し | 設定の「為替レートの自動取得」を off → `consent = null`。以後通信しない。自動の旅行は最後の値を古さの規則で使い、手動へ切り替えられる。説明の版（`version`）を上げたら次の取得の前にまた同意を取る |
| 注意の文 | レートの近くに常に「為替レートは参考値です。…」（調査 §6-1）、同意の画面と設定に「税務・会計・投資の判断には使用しないでください。」（§6-2）。辞書キー `fx.notice.reference`・`fx.notice.usage`。**文言の確定は Human**（§9-2 HX-3） |
| 出所の行 | 自動：「レート日付 2026-12-02 ／ 取得 12/03 15:10 ／ 出典 Frankfurter ／ 状態：最新」（調査 §6-3）。手動：「手動」。キー `fx.provenance.*`・`fx.provider.frankfurter`・`fx.provider.ecb`・`fx.state.fresh|stale|needsConfirmation|unavailable`。出典の名前は中継の文字列ではなく辞書から出す（13言語） |
| 出典の表示（帰属） | 設定の「為替レートについて」に調査 §3 案1 の出典の文（予備が ECB の時の「加工した旨」「無料で入手できる旨」を含む）。キー `fx.attribution.frankfurter`・`fx.attribution.ecb` |
| 失敗・オフライン | 自動の契機の失敗は黙って記録（`fx_state_v1`）し、出所の行に「前回 12/03 15:10 の値」を出すだけ（何度も知らせない）。手動の再取得の失敗は1回知らせる（「取得できませんでした。前回の値を使っています」）。**使える状態の値があれば保存を止めない** |
| 急変 | §4-7-3 の確認 |

### 4-11. ファイルの構成

| ファイル（新規） | 中身 | import してよいもの |
|---|---|---|
| `src/config/fx.ts` | `FX_SOURCE`・中継の URL（値は §9-2 HX-2 の後）・Frankfurter の URL・閾値の全部 | なし |
| `src/lib/fx/fx-snapshot-core.ts` | 型・`validateSnapshot`・`crossRate`・`pairFromSnapshot`・急変の判定 | `constants/currencies`・`config/fx` |
| `src/lib/fx/fx-staleness-core.ts` | `fxStaleness` | `config/fx` |
| `src/lib/fx/fx-schedule-core.ts` | `shouldFetch`・失敗の間隔 | 上の core・`lib/plan-tier-core` |
| `src/lib/fx/trip-rate-core.ts` | `resolveTripRate`・`rateModeOf` | 上の core・`utils/home-currency-core` |
| `src/lib/fx/fx-source.ts`・`fx-source-mock.ts` | `FxSource` と実装 | `fetch`・上の core |
| `src/lib/fx/fx-storage.ts` | kv（Web は localStorage）の読み書き | `expo-sqlite/kv-store` |
| `src/lib/fx/fx-service.ts` | 契機 → 判定 → 取得 → 検査 → 保存 → 旅行へ反映 | 上の全部・`db/queries/trip-auto-rate`・`db/queries/trips`。**`db/queries/history` は import しない** |
| `src/db/queries/trip-auto-rate.ts` | §4-3 の関数 | `expo-sqlite` の型 |
| `src/stores/fx-store.ts`・`src/hooks/use-fx.ts`・`use-fx-auto-refresh.ts` | 画面用の状態・`AppState` の監視（ルートの layout で1回） | `fx-service` |

静的テスト（INV-10）：`fx-source*`・`fx-service` を import してよいのは `use-fx*.ts`・`stores/fx-store.ts`・`app/_layout.tsx`・`trip-create.tsx`・旅行のレートの画面・設定の画面だけ。カメラ・OCR・換算・保存・記録の表示のファイルが import したら失敗。

### 4-12. Web

§3-6 のとおり。`fx-storage` の Web 版は localStorage。`FX_SOURCE` は Web では開発の時だけ `mock`、それ以外の Web では自動取得の画面を出さない（`Platform.OS === 'web' && !__DEV__` で取得の入口を隠す）。

### 4-13. 「保存済みの記録の保存時レートを書き換えない」の示し方（全経路）

| # | 経路 | 書く先 | `conversion_history` |
|---|---|---|---|
| F1 | 取得（全契機・成功） | kv `fx_snapshot_v1`・`fx_state_v1` | 書かない |
| F2 | 取得（失敗・タイムアウト・検査で不合格） | kv `fx_state_v1` | 書かない |
| F3 | 旅行の作成（自動） | `trips` の新しい行の INSERT | 書かない（新しい旅行の記録は0件） |
| F4 | 自動の値の更新（手動の再取得・定期） | `trips.auto_*`（`setTripAutoRate`・条件つき1文） | 書かない |
| F5 | 急変の確認で「新しい値を使う」 | F4 と同じ | 書かない |
| F6 | 手動→自動 | `trips.rate_mode`・`auto_*`（`switchTripToAuto`） | 書かない |
| F7 | 自動→手動 | `trips.rate_mode`・`manual_rate`（利用者の値） | 書かない |
| F8 | 自動の旅行の L の変更 | `trips.base_currency`・`auto_*` | 書かない |
| F9 | 基準通貨の変更（C2） | `trips` の1文（記録0件の時だけ） | 書かない（そもそも記録が無い） |
| F10 | プランの低下・同意の取り消し・定期更新の off | kv `fx_settings_v1`（取り消し・off の時だけ）。DB は書かない | 書かない |
| F11 | 出所の切り替え（Build の `FX_SOURCE`・中継の予備への切り替え） | 次の取得の F1 だけ | 書かない |
| F12 | 7日超の値の確認 | メモリだけ | 書かない |
| F13 | 新しい記録の保存 | `conversion_history` の **INSERT**（新しい行。`rate_used` と出所はその時の `resolveTripRate` の値） | 既存の行は変わらない |
| F14 | 既存の記録の金額の編集（今の機能） | `updateAmount`（`history.ts:280-294`）。新しい額は記録自身の `rate_used` で計算する（`edit-amount-core.ts:79,107`）。旅行の今のレートも自動の値も使わない | `rate_used`・出所の列は変わらない |

なぜ他に経路が無いと言えるか：
1. `src/` 全体（テストを除く `.ts`・`.tsx`）を `UPDATE conversion_history` で grep すると、`history.ts` の6か所だけ：`:271`（`markPurchased`）・`:288`（`updateAmount`：`foreign_amount`・`jpy_amount`）・`:304`（`updateMemo`）・`:319`（`updateCategory`）・`:344`（`updateImageUri`）・`:359`（`updateEntryDate`）。どれも `rate_used` を SET しない（2026-12-03 の作業ツリー）。v8 でも出所の3列を SET する関数を作らない
2. FX のモジュールは `db/queries/history` を import しない（§4-11 の静的テスト）ので、上の関数も呼べない
3. 移行（v8）は `ADD COLUMN` だけ（INV-04）

テスト（機械で判定）：
- **T-FX-1（静的）**：`src/` の全 `.ts`・`.tsx` の文字列の中で `UPDATE conversion_history` を含む SQL に `rate_used`・`rate_source`・`rate_date`・`rate_provider` が現れない
- **T-FX-2（静的）**：`src/lib/fx/**` と `src/db/queries/trip-auto-rate.ts` が `db/queries/history` を import しない・SQL の文字列に `conversion_history` を書く文（`UPDATE`・`INSERT`・`DELETE`）を含まない（C2 の `NOT EXISTS (SELECT …)` の読み取りは許す）
- **T-FX-3（SQL の実行）**：v7 の DB に手動・国内・円・円以外の旅行と記録を入れて v8 へ移行 → `SELECT * FROM conversion_history ORDER BY id` を取る → F1〜F12・F14 の関数を、組が一致する場合と一致しない場合の両方で実行（取得は `mock` の `FxSource`）→ もう一度取り、`deepEqual`。F14 は額の2列だけが変わり `rate_used` と出所の列が同じ
- **T-FX-4（SQL の実行）**：F4 を、旅行の L・H・`rate_mode` を変えた後の古い組で呼ぶと `changes = 0` で、`trips` の行が同じ
- **T-FX-5（SQL の実行）**：自動の旅行で保存 → `setTripAutoRate` で別の値へ更新 → 保存済みの記録の `rate_used` が保存した時の値のまま・新しい記録は新しい値

## 5. Pro+ の旅行データ（PP-02 の拡張・PP-03〜PP-07・PP-08・PP-12〜PP-16 のデータ）

### 5-1. 保存先の比較（JSON の版 2 か、SQLite v8 か：H-P5）

今：Pro+ のデータは `travelrate.db` と別の JSON（`documentDirectory/proplus/proplus-v1.json`・`.tmp`・`.bak` の3つで置き換える：`proplus-storage.ts:5-11,17-20,61-70`）。版は 1（`proplus-store-core.ts:23`）。DB v8 の下書き（`design/proplus-db-v8-draft.md`）は places・record_places・trip_events を `travelrate.db` に作る案。Web では `documentDirectory` が無く保存できない（`proplus-storage.ts:62` で投げる。Web の Pro+ の保存は未確認＝PP-19）。

| 観点 | A：JSON の版 2（別ファイル） | B：SQLite v8（`travelrate.db` に表を足す） |
|---|---|---|
| 横断検索（PP-08） | メモリ上で全件を走査（量は1利用者で数千件程度。§5-6）。記録のメモは別に SQL の LIKE | SQL の LIKE で表をまたいで引ける。記録と1つの問い合わせにできる（B が少し有利） |
| ウィジェット・Watch（App Group） | どちらのファイルも App Group の外。**どちらの案でも App Group へ書き出す派生のファイル（射影）を読ませる**（§5-5）。`travelrate.db` を App Group へ移す案は記録のデータを動かすので採らない | 同左（差が無い） |
| 同期の競合（Watch） | 項目ごとの `updatedAt` と端末 ID で後勝ち（§5-5）。保存先に依らない | 同左 |
| 添付ファイル | 本体のファイルはどちらもファイルシステム。メタデータは JSON に入り、他のデータと1回で保存される | メタデータは表。ファイルとの順序の規則は同じ |
| データの削除（PX-06） | Pro+ のファイルとフォルダを消すだけ。`travelrate.db` に触れない | `travelrate.db` の表の行を DELETE する（保護領域の中の削除の処理が増える） |
| バックアップ | どちらも `documentDirectory` の中（端末のバックアップの対象。対象から外す設定はしない） | 同左 |
| 移行の安全 | **新しいファイルを作り、v1 のファイルを書き換えない**。`travelrate.db` に触れない。失敗しても元が残る | 記録と同じ DB に表を足す（戻せない）。JSON → DB の移行はファイルと DB をまたぎ1つのトランザクションにできない |
| Web | localStorage に同じ JSON を置ける（記録の Web 版と同じ方式） | Web の記録は localStorage で、SQLite の版が無い。Pro+ だけ別の方式が要る |
| テスト | 純粋関数を素のオブジェクトで試せる（今の `proplus-store-core.test.mjs`） | node:sqlite で試せる |
| 量 | 保存のたびにファイル全体を書く。数千件（1〜2MB）までは問題にならない見込み（未計測） | 行ごとに書ける（B が有利） |
| 記録との結び付き（場所の紐付け） | 外部キーが無い。`reconcileWithRecords`（`proplus-store-core.ts:102`）で整える（今の方式） | 外部キーにできるが、下書きも既存の表への外部キーは持たない方針 |

**決定：A（JSON の版 2・新しいファイル `proplus-v2.json`）。** 理由：①記録の DB（保護領域）に触れずに Pro+ の全機能を作れる ②移行で元のファイルを書き換えない ③Web とテストが今の方式のまま ④B の利点（検索・量）は今の量では効かない。
- 見直す条件（記録）：`proplus-v2.json` が 5MB を超える、または保存1回が中位の端末で 200ms を超えると実機で測れた時。その時は `travelrate.db` ではなく別の DB ファイル（`proplus.db`）へ移す案を設計する
- これにより **v8 は Pro+ の表を作らない**（§7 の v8 は為替の列だけ）。`proplus-db-v8-draft.md` は採らない案として残す（他の文書は変えない。§9-3 の矛盾 2）

### 5-2. 版 2 の実体

全種類に共通：`id: string`（`newLocalId`・`proplus-store-core.ts:170`＝UUID）・`createdAt`・`updatedAt`（ISO 8601・UTC）・`deletedAt: string | null`（論理削除。行は消さない＝同期の墓標）。旅行との結び付きは `tripId: number`（`trips.id`。旅行は物理削除されないので切れない）。文字の上限は種類ごとに `*_MAX` の定数（今の `EVENT_TITLE_MAX = 80`・`EVENT_MEMO_MAX = 1000` に揃える）。

```ts
// src/lib/proplus/proplus-store-core.ts（版 2）
export const PROPLUS_STATE_VERSION = 2;
export type ProPlusStateV2 = {
  version: 2;
  places: Place[];              // v1 のまま（places-core.ts）
  links: RecordPlaceLink[];     // v1 のまま
  events: TripEvent[];          // v1 のまま（trip-events-core.ts:32-48）。PP-02 の「説明」は既存の memo を使う
  notes: TripNote[];            // PP-04
  listItems: ListItem[];        // PP-05・PP-06
  reminders: Reminder[];        // PP-03
  attachments: Attachment[];    // PP-07
};
```

| 種類 | 欄（共通の欄を除く） | 規則 |
|---|---|---|
| `TripNote`（PP-04） | `tripId: number`・`eventId: string \| null`（予定のメモにする時）・`title: string`（≤80）・`body: string`（≤5000）・`pinned: boolean`・`sortKey: number` | 予定の `memo`（短い説明）とは別。予定を論理削除してもメモは残し `eventId` だけ外す（`deletePlace` が予定の場所を外すのと同じ形：`proplus-store-core.ts:59-91`） |
| `ListItem`（PP-05・PP-06） | `listKind: 'packing' \| 'shopping'`・`tripId: number \| null`（**買い物だけ** null＝旅行に属さない日常のリスト）・`title`（≤80）・`quantity: number \| null`・`category: string \| null`（持ち物：`'clothes' \| 'documents' \| 'electronics' \| 'toiletries' \| 'medicine' \| 'other'` の固定のキー。買い物：自由な文字 ≤30）・`phase: 'before_departure' \| 'before_return' \| null`（持ち物だけ）・`checked: boolean`・`checkedAt: string \| null`・`placeId: string \| null`（買い物：買う場所）・`memo`（≤500）・`sortKey: number`・`sourceItemId: string \| null`（再利用の元） | 持ち物の `tripId` は必須。**買い物リストは記録（`conversion_history`）ではない**（INV-16）。「買った」にしても記録を作らない。H-PP05（確認の区分）：買った時に「記録として保存」のボタンを出し、押すと保存の画面を名前（メモ）だけ入れた状態で開く（金額・レート・保存は今の画面の規則どおり利用者が行う。自動で記録を作らない） |
| `Reminder`（PP-03） | `tripId: number`・`target: { type: 'event'; eventId: string } \| { type: 'listItem'; listItemId: string } \| { type: 'none' }`・`title`（≤80）・`trigger: { kind: 'relative'; offsetMinutes: number /* 予定の開始の何分前。0〜10080 */ } \| { kind: 'absolute'; atLocal: string /* YYYY-MM-DDTHH:mm */; tz: string /* IANA */ }`・`enabled: boolean`・`doneAt: string \| null` | 相対は `target.type === 'event'` の時だけ。鳴る時刻は `localToDate`（`trip-events-core.ts:105-115`：夏時間の無い時刻は直後へ・重なる時刻は早い方）で絶対時刻にする。**OS の通知の ID はここに持たない**（端末ごとに違う。§5-4） |
| `Attachment`（PP-07） | `tripId: number`・`owner: { type: 'trip' } \| { type: 'event' \| 'note' \| 'listItem'; id: string }`・`kind: 'image' \| 'pdf' \| 'file' \| 'url'`・`title`（≤80）・`relPath: string \| null`（`attachments/<id>.<ext>`。`proplus/` からの相対。`url` 以外で必須）・`url: string \| null`（`kind === 'url'` の時だけ。`https:` だけ）・`mime: string \| null`・`byteSize: number \| null` | 絶対パスを保存しない（iOS ではアプリのコンテナの絶対パスが変わり得る。記録の写真はこのために表示の時に組み直している：`resolve-image-uri-core.ts:1-11`。添付は最初から相対で持つ）。§5-3 の手順 |

- **並び**：`sortKey`（小数）。間に入れる時は前後の平均。差が `1e-9` 未満になったら、そのリスト（同じ `tripId`・`listKind`）だけ 1, 2, 3… に振り直す（利用者の並べ替えの操作の中で行う。Pro+ のデータで、記録ではない）。予定は今どおり時刻の順（`groupEventsByDay`・`trip-events-core.ts:221`）
- **再利用（PP-05）**：「前の旅行の持ち物を写す」＝選んだ旅行の生きている持ち物を、新しい `id`・`checked: false`・`sourceItemId` に元の id で、今の旅行へ写す。元は変えない。型紙（テンプレート）の種類は今回は作らない（足すなら版 3 で追加だけ）
- **時刻と時刻帯**：予定・リマインダーは「現地の壁時計＋IANA の時刻帯」（今の予定の規則と同じ。端末の時刻帯に依らない）。`createdAt` などは UTC
- **`hasAnyProPlusData`**（`proplus-store-core.ts:55-57`）を版 2 の全種類（`places`・`events`・`notes`・`listItems`・`reminders`・`attachments`）の生きている行に広げる（INV-14。`links` は場所が要るので数えない）。広げないと、持ち物だけを持つ人が失効すると 'upsell' になりデータが見えなくなる
- 読み込みの検査（`parseProPlusState`・`proplus-store-core.ts:42-53`）：版 2 の各配列が無い時は空の配列で補う（版 2 の中での追加に備える）。各行の必須の欄が欠けた行は**捨てずに**読み込みを `invalid` にする（黙って消さない）。`version > 2` は `newer_version`（上書きしない）

### 5-3. 版の移行・保存・削除の手順

**ファイル**：`documentDirectory/proplus/proplus-v2.json`（＋`.tmp`・`.bak`。置き換えの手順は今の `saveProPlusState` と同じ3段：`proplus-storage.ts:61-70`）。添付は `documentDirectory/proplus/attachments/`。Web は localStorage の `travelrate:proplus_v2`（添付は `url` だけ。ファイルの添付は Web では出さない）。

**読み込みの順**（`loadProPlusStateV2`）：
1. v2 の本体を読む。読めた → 使う。**壊れている・版が新しい → `blocked`**（v1 へ戻らない・INV-15）
2. v2 の本体が無い → v2 の `.tmp` → `.bak`（今の復旧の順）。読めた → 使う。版が新しい → `blocked`
3. v2 のファイルが1つも無い → 今の `loadProPlusState`（v1：本体 → `.tmp` → `.bak`）
   - `ok` → `migrateV1toV2`（純粋関数：v1 の3配列をそのまま写し、新しい4配列を空で足す。値は変えない）→ v2 として保存（3段の手順）→ 使う。**v1 のファイルは読むだけで、書き換え・改名・削除をしない**
   - v2 の保存に失敗 → 移行した状態をメモリで使い、次の保存の時に v2 へ書く。次の起動では v1 からもう一度移行する（同じ v1 から同じ v2 ができる）
   - `empty` → 空の v2（最初の保存まで書かない）
   - `blocked` → `blocked`（v2 を作らない。v1 を上書きしない）
4. `blocked` の間は全部の書き込みを止める（今の `proplus-store.ts` の動き）

**v1 のファイルの扱い**：移行の後も残す（読み取り専用の控え）。消すのは PX-06（利用者がデータを消す時）だけ。古い Build（v1 しか読まない）に戻すと移行の時点の v1 が見え、そこでの変更は新しい Build に反映されない（Build は前へ進めるだけ・§7-5）。

**添付の追加**：
1. 上限（§5-7）を確かめる（旅行の合計は生きている添付の `byteSize` の和）
2. 選んだファイルを `attachments/<id>.<ext>.part` に写す → `attachments/<id>.<ext>` へ移す
3. JSON に `Attachment` を足して保存（3段）
4. 3 が失敗したら 2 のファイルを消す（データが無いのにファイルだけ残さない）

**添付の削除**（論理削除）：`deletedAt` を入れて JSON を保存 → **保存できた後で**ファイルを消す（`use-history.ts:128-132` の「データを先に、ファイルを後に」と同じ順）。ファイルの削除に失敗しても JSON は戻さない（次の掃除で消える）。

**掃除**（起動の時・1日1回まで）：`attachments/` の中で、生きている添付の `relPath` に無く、更新日時が24時間より前のファイルを消す（追加の途中のファイルを消さないため24時間を待つ）。

**PX-06（Pro+ のデータを全部消す）**：設定の「Pro+ のデータを削除」→ 確認 → `proplus-v2.json`（＋`.tmp`・`.bak`）・`proplus-v1.json`（＋`.tmp`・`.bak`）・`attachments/` を消す → 予約済みの通知を全部取り消す（§5-4）→ App Group の射影を消す（§5-5）→ kv の `proplus_notifications_v1`・`proplus_watch_ops_v1` を消す。**旅行・記録・写真（`documentDirectory/photos/`）は消さない**。アクセスが `full`・`read_only` のどちらでもできる（失効の後も自分のデータを消せる）。消した後は `hasAnyProPlusData` が偽になり、アクセスは 'upsell'。全データ削除（`use-history.ts:133-143` の `clearAll`）は今どおり Pro+ のデータに触れない。

### 5-4. リマインダーの通知（PP-03）

- 依存：`expo-notifications`（`package.json` に無い＝Build が要る・Human。§9-2 HX-5）。予約は `scheduleNotificationAsync`（日付の trigger）・取り消しは `cancelScheduledNotificationAsync`・一覧は `getAllScheduledNotificationsAsync`（Expo の文書で確認。2026-12-03）
- **予約の窓**：これから14日以内に鳴る、`enabled` で `doneAt` が無いリマインダーのうち、早い順に50件まで。理由：iOS のアプリごとの予約の上限（64件と広く言われる。Apple の文書では未確認）に余裕を残し、失効の後に鳴り続ける期間を短くする
- **予約し直す時**：起動・前面復帰・リマインダーと予定の変更の保存の後・アクセスの変化。純粋関数 `planNotifications(state, access, now)` が「あるべき予約の集合」（キー＝`reminderId` と鳴る時刻）を返し、kv `proplus_notifications_v1`（`{ [reminderId]: { osId, fireAt } }`）との差だけを取り消し・予約する
- **アクセスが `full` でない時は、あるべき集合は空**（INV-18）＝全部取り消す。データは消さない
- 限界：失効の後にアプリを一度も開かないと、既に予約した分（最長14日）は鳴る。端末の通知の許可が無い時は予約しない（画面に案内）。Watch への通知は iPhone の通知の転送に任せる
- 通知の文：リマインダーの `title` と予定の名前。翻訳の内容は入れない

### 5-5. ウィジェット・Watch とのデータの共有（PP-12〜PP-16）

ネイティブの target・App Group・Watch のアプリは H-X04（Mac・Xcode・EAS・実機）の後。**ここではアプリ側のデータの形と規則だけを決め、純粋関数とテストまでを先に作る。**

- **射影のファイル**：App Group の共有の場所（`expo-file-system` の `Paths.appleSharedContainers`。Expo の文書で、App Group の entitlement の設定が前提と確認）に `widget-snapshot-v1.json` を書く。中身は `buildWidgetSnapshot(state, trips, access, now)`（純粋関数）：
  - 全プラン：`{ version: 1, generatedAt, access, quickLaunch: true }`（PP-12-A クイック起動は全プランで使える。画面の行き先だけ）
  - `access === 'full'` の時だけ：使用中の旅行の名前・今日と次の予定（3件まで）・今日の未完了のリマインダー（5件まで）・未チェックの持ち物と買い物（各5件まで）
  - それ以外：中身の配列を空にし、`locked: true`（INV-19）
- 書く時：Pro+ のデータの保存の後・アクセスの変化・起動（1日1回の日付の変わり目）。書いた後に WidgetKit の再読み込みを頼むのはネイティブの部分（H-X04 の後）
- **Watch**（PP-14・PP-16）：iPhone が正本。iPhone から Watch へは上の射影と同じ形の `watch-context`（WatchConnectivity の applicationContext）を送る。Watch からの変更は**操作の記録**だけ：`{ opId: string, kind: 'check_list_item' \| 'uncheck_list_item' \| 'complete_reminder', targetId, at: string /* UTC */, deviceId }`
  - iPhone は `applyWatchOps(state, ops, access)`（純粋関数）で反映する。**後勝ち**：`op.at` が対象の行の `updatedAt` より新しい時だけ反映し、同じ時刻なら `deviceId` の文字列の大きい方。対象が論理削除されていれば捨てる。`opId` は kv `proplus_watch_ops_v1`（直近500件）で重複を捨てる
  - `access !== 'full'` の時は全部捨てる（閲覧のみ）
  - Watch で項目を作る・消す・文章を変える操作は今回は作らない（PP-14 の採用範囲は「確認・チェック・完了」）

### 5-6. 横断検索（PP-08）

- 対象：予定（題名・メモ）・場所（名前・メモ）・メモ（題名・本文）・持ち物と買い物（題名・メモ）・リマインダー（題名）・添付（題名・URL）・記録のメモ（`conversion_history.memo`）
- 方式：端末の中だけ・通信なし・AI なし（PP-10 の最初の層）。比べる前に両方を NFKC で正規化して小文字にし、部分一致。Pro+ のデータは `searchProPlus(state, query)`（純粋関数・メモリ）、記録のメモは読み取りだけの新しいクエリ `searchHistoryMemo(db, query, limit)`（`memo LIKE ? ESCAPE '\'`。`%`・`_`・`\` を逃がす）。結果は種類ごとにまとめ、各50件まで
- アクセス：横断検索の画面は Pro+ の機能で、`canViewProPlusData`（`proplus-access-core.ts:39-41`）が真（`full`・`read_only`）の時だけ出す。記録のメモもこの画面の中でだけ対象（無料版・Pro の今の画面は変えない）

### 5-7. 上限（H-PP04：「推奨案で進め、報告で確認」の区分）

| 項目 | 値（推奨案） | 置き場 |
|---|---|---|
| 1項目の添付の数 | 5 | `src/config/proplus-limits.ts`（数値はここだけ） |
| PDF・ファイル1つ | 10MB | 同上 |
| 画像1つ | 10MB（取り込みの時に長辺 2048px・JPEG に縮める） | 同上 |
| 旅行ごとの添付の合計 | 100MB | 同上 |
| メモの本文 | 5000 文字 | 同上 |

これらは Pro+ の機能の上限で、`FREE_LIMITS`（無料版の上限）とは別のもの（`limits.ts` は変えない）。画像を縮める `expo-image-manipulator` は `package.json` に無い（2026-12-03。あるのは `expo-image-picker`：`package.json:19`）。足すのは Build と一緒（Human・§9-2 HX-5）で、それまでは縮めずに 10MB の上限だけを当てる（表の「長辺 2048px」は依存が入ってから）。

## 6. 権限の表

### 6-1. 判定の土台

- プラン：`resolvePlanTier`（`plan-tier-core.ts:54`）・`isTierAtLeast`（`:80`）・`hasProAccess`（`:91`）
- Pro+ の機能：`getProPlusAccess({ flagEnabled, hasProPlus, hasExistingData })`（`proplus-access-core.ts:14-18`）が `hidden`（公開フラグ off）・`upsell`（Pro+ でなくデータなし）・`read_only`（Pro+ でなくデータあり＝失効・解約・ダウングレード）・`full`（Pro+）を返す。編集は `canEditProPlusData`（`:35`＝`full` だけ）、閲覧は `canViewProPlusData`（`:39`＝`full` か `read_only`）
- **`hasExistingData` は §5-2 で広げた `hasAnyProPlusData`**（版 2 の全種類）
- 新しい純粋関数 `proPlusCapability(access, dataKind)` を `src/lib/proplus/proplus-permissions-core.ts` に置き、下の表をそのまま持つ（画面は直接 `access === …` を書かない）。テストは表の全セル

### 6-2. 表（「見る／作る・編集／通知／ウィジェット・Watch」）

「失効後」＝今のプランが無料版か Pro で、Pro+ のデータが残っている（`read_only`）。Pro+ のデータが無い無料版・Pro は `upsell`（入口に購入の案内だけ）。公開フラグが off（`hidden`）の間は Pro+ の行はすべて入口なし。

| データ | 無料版 | Pro | Pro+（`full`） | Pro+ 失効後（`read_only`） |
|---|---|---|---|---|
| 記録・写真・予算・集計・分析・CSV | 今の規則（`FREE_LIMITS`：保存は旅行ごと10件・旅行1件。`limits.ts:27-30`） | 制限なし | 制限なし | 今のプランの規則（変えない） |
| 旅行（作成・切り替え・アーカイブ） | 今の規則（`canCreateTrip`・`canSwitchTrip`・`isTripReadOnly`：`limits.ts:36-69`） | 制限なし | 制限なし | 今のプランの規則 |
| 基準通貨の選択（旅行の H・既定） | ○（D1：全プラン） | ○ | ○ | ○ |
| 33通貨（L・H として使う） | ○ | ○ | ○ | ○ |
| レートの手入力・手動への切り替え | ○ | ○ | ○ | ○ |
| 為替の取得（作成時・手動の再取得） | ×（通信しない。入口は購入の案内） | ○（同意の後） | ○ | 今のプランに従う（Pro なら ○・無料版なら ×） |
| 為替の定期の自動更新（起動・前面復帰） | × | × | ○（設定で on/off） | × |
| 取得済みの自動の値を使う | 値があれば古さの規則で使う（§4-5） | ○ | ○ | 同左 |
| 出所・日付・状態の表示 | 自動の値がある旅行では出す | ○ | ○（最終取得日時・次の更新の目安も） | 今のプランに従う |
| 場所・記録と場所の紐付け（買い物マップ） | upsell | upsell | 見る・作る・編集 | 見るだけ |
| 予定（PP-02） | upsell | upsell | 見る・作る・編集・端末のカレンダーへ追加 | 見るだけ（端末のカレンダーへの追加も不可） |
| メモ（PP-04） | upsell | upsell | 見る・作る・編集 | 見るだけ |
| 持ち物（PP-05） | upsell | upsell | 見る・作る・編集・チェック・前の旅行から写す | 見るだけ（チェックも不可） |
| 買い物リスト（PP-06） | upsell | upsell | 見る・作る・編集・チェック・「記録として保存」の導線 | 見るだけ（導線も出さない） |
| リマインダー（PP-03） | upsell | upsell | 見る・作る・編集・**通知する** | 見るだけ・**通知しない**（予約を全部取り消す・INV-18） |
| 添付（PP-07） | upsell | upsell | 見る（開く）・足す・消す | 見る（開く）だけ |
| 横断検索（PP-08） | upsell | upsell | 記録のメモ＋Pro+ の全データ | 記録のメモ＋Pro+ のデータ（見るだけの機能なので検索はできる） |
| Pro+ のデータの削除（PX-06） | —（データなし） | — | ○ | ○（自分のデータを消せる） |
| ウィジェット A（クイック起動） | ○（行き先は今のプランの権限に従う） | ○ | ○ | ○ |
| ウィジェット B（マイリスト）・C（今日の確認） | 案内だけ | 案内だけ | 中身を出す | **中身を出さない**（`locked`・INV-19） |
| Watch のアプリ・文字盤 | 案内だけ | 案内だけ | 見る・チェック・完了 | **中身を出さない**・Watch からの操作は捨てる |

- 失効の後の変化は**書き込みを伴わない**（データ・設定を書き換えない）。予約した通知の取り消しと射影の書き直しだけ（どちらもデータの元ではない）
- 再契約（`read_only` → `full`）で元に戻る（データはそのまま）。通知は次の予約し直しで戻る
- PX-05（失効後の権限・待ち:H-R4）は Sandbox の確認が Human。表とテストはここで決める

## 7. 移行と版

### 7-1. SQLite v8（`src/db/schema.ts` の `migrateDatabase`・`:120` 以降に足す）

**足すのは列だけ（8列）。表・索引・既存の行の書き換えは無い。** すべて NULL を許し、既定値なし（v7 の `category` と同じ形：`schema.ts:186-192`）。

```ts
// v8：為替の自動取得（GX-14・GX-15）。既存の行を一切書き換えないため、NULL を許す・既定値なしの列の追加だけ。
// 9文（列8つ＋版）を1つのトランザクションにし、全部が成功した時だけ版を 8 にする（v3 と同じ：`schema.ts:59-110`）。
async function migrateToV8(db: SQLiteDatabase): Promise<void> {
  await db.withTransactionAsync(async () => {
    for (const sql of [
      'ALTER TABLE trips ADD COLUMN rate_mode TEXT',
      'ALTER TABLE trips ADD COLUMN auto_rate REAL',
      'ALTER TABLE trips ADD COLUMN auto_rate_date TEXT',
      'ALTER TABLE trips ADD COLUMN auto_rate_provider TEXT',
      'ALTER TABLE trips ADD COLUMN auto_rate_fetched_at TEXT',
      'ALTER TABLE conversion_history ADD COLUMN rate_source TEXT',
      'ALTER TABLE conversion_history ADD COLUMN rate_date TEXT',
      'ALTER TABLE conversion_history ADD COLUMN rate_provider TEXT',
    ]) {
      await addColumnIfMissing(db, sql); // schema.ts:10-17：重複列だけを無視し、他は投げる
    }
    await db.runAsync('PRAGMA user_version = 8');
  });
}
// migrateDatabase の末尾（v7 の後）
if (currentVersion < 8) {
  await migrateToV8(db);
}
```

- トランザクションにする理由：v4〜v7 は列1つずつで版を進めた（`schema.ts:172-192`）が、v8 は8列あり、途中で落ちると「一部の列だけある v7」ができる。`addColumnIfMissing` が重複列を無視するので再実行でも直るが、1つにまとめれば中間の状態が残らない
- `withTransactionAsync` の中は他のクエリと混ざり得る（expo-sqlite の注意）が、移行は `SQLiteProvider` の `onInit` で他の処理の前に走るので問題にならない（今の v3 と同じ前提）
- `NOT NULL`・`DEFAULT`・`CHECK`・`REFERENCES` を付けない（db-guardian の STOP の条件に当たらない形）。値の範囲は §4-2 の読む時の正規化と書く関数で守る
- `TRIPS_V3_CREATE_SQL`（`schema.ts:33-48`）は変えない（v3 の再作成の定義で、v8 の列は v8 で足す）

### 7-2. Pro+ の JSON の版

| ファイル | 版 | 扱い |
|---|---|---|
| `proplus/proplus-v1.json`（＋`.tmp`・`.bak`） | 1 | 移行の後も読み取り専用で残す。書き換え・改名・削除をしない（PX-06 の時だけ消す） |
| `proplus/proplus-v2.json`（＋`.tmp`・`.bak`） | 2 | 新しい正本。§5-3 の順で読む・作る |
| `proplus/attachments/` | — | 添付の本体（§5-3） |
| App Group の `widget-snapshot-v1.json` | 1 | 派生（いつでも作り直せる。消えても元のデータは失われない） |
| Web：`travelrate:proplus_v2` | 2 | localStorage。Web には v1 が無い（今は Web で Pro+ を保存できない）ので移行なし |

### 7-3. kv のキー（新しく足す。既存のキーは触れない）

| キー（Web は前に `travelrate:`） | 中身 | 章 |
|---|---|---|
| `home_currency_v1` | 既定の基準通貨のコード | §3-1 |
| `currency_recent_v1` | 最近使った通貨（最大8件の配列） | §2-4 |
| `fx_snapshot_v1`・`fx_state_v1`・`fx_settings_v1` | 為替 | §4-2-1 |
| `proplus_notifications_v1` | リマインダーの ID → OS の通知の ID と鳴る時刻（端末ごと） | §5-4 |
| `proplus_watch_ops_v1` | Watch の操作の重複除け（直近500件の `opId`） | §5-5 |

kv の値が読めない（JSON でない・形が違う）時は「無い」として扱い、次に正しく書く時に上書きする（kv は設定と派生の値だけで、利用者の作ったデータの正本を置かない）。

### 7-4. 適用の順と失敗の時

| 順 | 何を | 失敗した時 |
|---|---|---|
| 1 | SQLite の移行（`onInit` → `migrateDatabase`。v7 → v8） | トランザクションが戻り、版は 7 のまま・列は増えない。例外は今の `onInit` の扱いのまま（アプリは DB を使えない）。次の起動でもう一度試す。**既存の行は読み書きしていないので失われない** |
| 2 | kv の読み込み（既定の基準通貨・為替の設定とスナップショット） | 「無い」として扱う（§7-3）。通信は同意が無いので起きない |
| 3 | Pro+ の読み込みと v1 → v2（§5-3） | `blocked` なら Pro+ の書き込みを止め、画面に「データを読み込めませんでした」。v1・v2 のファイルは触らない |
| 4 | 予約の差分（§5-4）・射影の書き出し（§5-5）・為替の自動の契機（§4-9） | どれも派生の処理。失敗しても次の契機でやり直す。データの正本を書かない |

1 と 3 は独立（別の保存先）。1 が失敗しても 3 は動く（Pro+ は記録の DB に依らない。ただし場所の紐付けの整え〈`reconcileWithRecords`〉は 1 の成功の後だけ）。

### 7-5. 戻せないもの（明記）

1. **v8 の列は消さない**（SQLite の `DROP COLUMN` を使わない。戻す移行を作らない）。前の Build へ戻すと、版 8 の DB を v7 の Build が開く：`currentVersion < N` がどれも偽で移行は走らず、`SELECT *` の余分な列は使われない。自動の旅行は `manual_rate`（自動で作った時は 0）を読むので「レート未設定」に見える（データは失われない）
2. **33通貨のどれかで作った旅行・記録は、前の Build で開くと落ち得る**（`base_currency` は読む時に正規化されず、表に無い通貨で `CURRENCIES[code].decimals` を読む：`money-core.ts:22-24`。基準通貨は 'JPY' と読まれ、記録の額を円として表示する：gx05 §9 と同じ危険）。**Build は前へ進めるだけ**（gx05 §9）。TestFlight で古い Build を配らない
3. **JSON v2 は v1 へ戻せない**（v1 は移行の時点のまま残るが、その後の変更は v2 にだけある）
4. 公開した通貨の桁・記号を変えられない（INV-06）

### 7-6. 移行のテスト（`openExpoSqliteCompat` で古い版の DB を開く）

| テスト | 作り方 | 判定 |
|---|---|---|
| M-1 v7 → v8 | `migrateDatabase` で v7 まで作る → 手動・国内・円以外の基準通貨の旅行（生の UPDATE）・記録（`category`・`memo`・`image_uri` あり）を入れる → 全表の `SELECT *` を取る → v8 の関数だけを走らせる | 版が 8・新しい8列がある・既存の列の値が全行で同じ（`deepEqual`）・新しい列は全行 NULL |
| M-2 v2・v3 → v8 | 版 2・版 3 の表の定義（今の `schema.ts` の v1〜v3 の文）で DB を作り行を入れる → `migrateDatabase` | M-1 と同じ判定に加え、v3 の旅行の作り直しの後の値が今のテスト（`schema-migration-core.test.mjs`）の期待と同じ |
| M-3 二度目 | v8 の DB で `migrateDatabase` をもう一度 | 何も変わらない・例外なし |
| M-4 途中の失敗 | 6番目の `ALTER` で投げる DB の包み（`runAsync` を差し替える）で v7 → v8。互換層の `withTransactionAsync` は `BEGIN`・`COMMIT`・失敗で `ROLLBACK` を出す（`tools/store-assets/engine/fixtures/expo-sqlite-node.mjs:22-24`）ので、互換層を変えずに試せる | 例外が出る・版は 7・新しい列は1つも無い（トランザクションが戻る）・既存の値が同じ。包みを外してもう一度 → 成功 |
| M-5 一部の列が既にある v7 | v7 に `rate_mode` だけ手で足す → `migrateDatabase` | 成功・版 8・`rate_mode` の既存の値が同じ |
| M-6 静的 | `migrateToV8` の文字列 | `UPDATE`・`DELETE`・`DROP`・`RENAME`・`NOT NULL`・`DEFAULT` を含まない |
| J-1 v1 → v2 | v1 の本体だけ・`.tmp` だけ・`.bak` だけ・壊れた v1・版 3 の v1 | 期待の `LoadResult`。v1 のファイルのバイト列が前後で同じ |
| J-2 v2 の優先 | v1 と v2 の両方（中身が違う）・壊れた v2 と正しい v1 | v2 を使う／`blocked`（v1 へ戻らない） |
| J-3 保存の失敗 | v2 の保存で投げる → 次の読み込み | v1 から同じ状態が移行される |

JSON のテストは `proplus-storage` のファイルの操作を差し替えられる形（`FileSystem` の関数を引数で受ける純粋な層）にして `node --test` で行う（今の `proplus-store-core.test.mjs` の方式に合わせる）。

## 8. 実装の分け方

画面の置き場は `design/ux01-information-architecture-2026-12.md`（N09：為替の設定と状態・N10：基準通貨の選択・E25：新しい旅行の通貨・P8）に従う。本書はデータと規則だけを決める。

### 8-1. 単位（触るファイル・辞書のキーの名前空間・合格の線・審査）

辞書の名前空間は単位ごとに分け、他の単位の名前空間に足さない。辞書のファイル（`src/i18n/dict/` の13言語＝`de en es fr id it ja ko pt th vi zh-Hans zh-Hant`）は全単位が触るので、**W-01 が13ファイルに名前空間ごとの区切りのコメント（`// --- fx ---` など）を先に置き、各単位は自分の区切りの下にだけ足す**（差分の塊が離れて衝突しない）。`src/i18n/ja-literals-baseline.json` は増やさない（INV-20）。減らす変更は最後に入る単位が取り込み直す。

| 単位 | 中身 | 主に触るファイル | 辞書の名前空間 | 合格の線（自動テストで判定） | 審査 |
|---|---|---|---|---|---|
| **W-01**（共通・最初） | 通貨の表の土台（§2-3）：`CURRENCY_TABLE` から導く `CurrencyCode`・`isCurrencyCode`・`currencyOf`・`placement`・`isoMinorUnits`・`rateExampleJpy`。**通貨は7つのまま**。`FLAG_IMAGES` などの Partial 化と代わりの表示（§2-4）・カレンダーの写しの削除・`history-home-currency.test.mjs:202` の 'CNY' の置き換え（§2-8-4）・`money-core` の d=3 の性質テスト・辞書の区切りのコメント | `constants/currencies.ts`・`constants/flags.ts`・`components/domain/CurrencyFlagImage.tsx`・`app/(tabs)/calendar/index.tsx`・`config/ocr-languages.ts`・`config/translation-languages.ts`・`utils/money-core.test.mjs`・辞書13ファイル（コメントだけ） | なし | tsc・`npm test` が通る／§2-8 の 1・2・4 が通る（既存7通貨の書式の出力が前と同じ）／記号の一意のテスト | 独立検品 |
| **W-02**（W-01 の後） | OCR の門（§2-7-1）：`ocrPriceReadingEnabled`・カメラの価格の解析の前の判定・案内の文 | `config/ocr-languages.ts`（判定の関数）・カメラの価格の解析を呼ぶ所（呼び出しの1か所。W-02 の最初に grep で特定） | `camera.ocrUnsupported.*` | 7通貨だけ true／false の通貨で解析の関数が呼ばれない（spy）／`extract-prices` の既存テストが全部通る | 独立検品 |
| **W-03**（W-01・W-02 の後） | 26通貨を表に足す（§2-1）・通貨名の辞書（26×13）・`currency.name.JPY` を素の名前に・`currency.label.domestic`・`getCurrencyLabel`・通貨の選択（よく使う通貨＋検索。`currency_recent_v1`） | `constants/currencies.ts`・`app/trip-create.tsx`・`app/trip-edit.tsx`・`app/currency-select.tsx`・ホームの通貨チップ（`index.tsx:844`・`index.web.tsx:115`）・辞書13ファイル | `currency.*` | 33通貨の全辞書キー（GX-03 の検査）／**H='JPY' の JPY の表示が13言語で前と同じ文字列**（§2-6）／§2-8 の 2 を33通貨へ広げて丸めと書式の性質テスト | 独立検品 |
| **W-04**（Human の承認 HX-1 の後） | SQLite v8（§7-1）と移行のテスト M-1〜M-6 | `db/schema.ts`・`db/schema-migration-*.test.mjs`・`db/queries/trips.ts`（`TripRow` の型だけ） | なし | M-1〜M-6 が通る | **db-guardian**・独立検品 |
| **W-05**（W-01 の後。W-04 と並行可） | GX-06 の残り：C4（作成の4経路で `target_currency`）・C2（記録0件の時だけの1文。v8 の列はまだ SET しない）・SF4（保存の直前の読み直し）・`updateTrip`・Web の `editTrip` の許可リスト・既定の基準通貨（§3-1：`home_currency_v1`・`resolveDefaultHome`・`DeviceLocale.currencyCode`）・N10 の画面 | `db/queries/trips.ts`・`hooks/use-trips.native.ts`・`hooks/use-trips.ts`・`hooks/use-history.ts`・`hooks/use-history.web.ts`・`i18n/device-locale-core.ts`・`lib/home-currency-default*.ts`（新規）・`app/trip-create.tsx`・設定の画面 | `homeCurrency.*` | gx05 §14-3 のテストの一覧／`resolveDefaultHome` の全組（保存あり・既存の利用者・端末の通貨が表にある／無い・Web の null）／許可リストに無い列が SET 句に入らない | **db-guardian**・独立検品 |
| **W-06**（いつでも・並行可） | 為替の純粋な core（§4-2-1・§4-2-3・§4-7・§4-8・§4-9）と `config/fx.ts` | `lib/fx/fx-snapshot-core.ts`・`fx-staleness-core.ts`・`fx-schedule-core.ts`・`trip-rate-core.ts`・`config/fx.ts`（全部新規） | なし | 境目の値（36時間・5日・7日・14日・30%）／`crossRate` の性質（同じスナップショットだけ・`crossRate(L,H) × crossRate(H,L) ≈ 1`）／`shouldFetch` の全契機 × プラン × 同意 × 設定で、無料版・未同意は常に偽（INV-09）／`rate_mode≠'auto'` または国内なら `resolveTripRate(...).rate` は必ず `manual_rate ?? 0`（性質テスト） | 独立検品 |
| **W-07**（W-04・W-05・W-06 の後） | 保存の出所（§4-2-4）：`insertHistory` の `provenance`・保存の4つの値の関数・`addEntry`・3つの画面の `resolveTripRate` への置き換え・`.manual_rate` の読み手の置き換え（§4-2-3）と許可リストの静的テスト・記録の詳細の表示・Web の記録の JSON | `db/queries/history.ts`（`insertHistory` だけ）・`utils/save-values-core.ts`・`hooks/use-history*.ts`・`app/(tabs)/index.tsx`・`converter.tsx`・`index.web.tsx`・§4-2-3 の一覧の画面 | `record.rateSource.*` | 既存の `save-values-core.test.mjs` がそのまま通る（手動・H='JPY' で4つの値が同じ）／T-FX-1／新しい記録に出所が入り、v8 より前の行は NULL のまま／`.manual_rate` の許可リストのテスト | **db-guardian**・独立検品 |
| **W-08**（W-04・W-05・W-06 の後） | 旅行の自動の値を書く関数（§4-3）・C2 の SET の拡張・`insertTrip` の自動 | `db/queries/trip-auto-rate.ts`（新規）・`db/queries/trips.ts` | なし | T-FX-2〜T-FX-5／C2 の1文で `auto_*` が新しい組の値になり、記録が1件でもあれば何も変わらない | **db-guardian**・独立検品 |
| **W-09**（W-06・W-08 の後） | `FxSource`（中継・直接・模擬）・`fx-storage`・`fx-service`・`fx-store`・`use-fx*`（`AppState`） | `lib/fx/fx-source*.ts`・`fx-storage.ts`・`fx-service.ts`・`stores/fx-store.ts`・`hooks/use-fx*.ts`・`app/_layout.tsx`（1行） | なし | 模擬の `fetch` で：200・503・タイムアウト・壊れた JSON・形の違い・急変／失敗の後の間隔／同時の契機が1本になる／INV-09・INV-10 の静的テスト／T-FX-3 を `fx-service` の経由で | 独立検品 |
| **W-10**（W-07・W-09 の後） | 為替の画面（N09・作成時の取得・再取得・出所の行・同意・設定・7日超の確認・急変の確認） | `app/trip-create.tsx`・レートの画面・設定の画面・`components/fx/*`（新規） | `fx.*` | 画面の状態の純粋関数（状態 → 表示する文と押せるボタン）の全組／`ja-literals` が増えない | 独立検品。実機（UA の見出し・前面復帰）は Human |
| **W-11**（中継の repo。W-06 の契約が決まれば並行可） | `GET /v1/fx/latest`（§4-6）。本番の deploy は H-P12（Human） | 中継 `src/api/gateway.mjs` の経路・`src/fx/*`（新規）・テスト | なし | 模擬の出所で：正常・出所の失敗で最後の成功を `stale` で返す・一度も取れていない時の 503・`next_update_after` の前は出所を呼ばない・`providers` を返さない・地域の 451 を掛けない | 独立検品 |
| **W-12**（いつでも・並行可） | Pro+ 版 2 の core（§5-2）：型・`parseProPlusState` の版 2・`migrateV1toV2`・`hasAnyProPlusData` の拡張・メモ・リスト・リマインダー・添付の操作（論理削除）・`sortKey`・`planNotifications`・`buildWidgetSnapshot`・`applyWatchOps`・`searchProPlus`・`proplus-permissions-core`（§6） | `lib/proplus/proplus-store-core.ts`・`lib/proplus/*-core.ts`（新規）・`config/proplus-limits.ts`（新規） | `proplus.notes.*`・`proplus.lists.*`・`proplus.reminders.*`・`proplus.attachments.*`（検証の文だけ） | INV-14・INV-16・INV-18・INV-19 のテスト／§6-2 の全セル／後勝ちの規則の全組／移行で v1 の値が変わらない | 独立検品 |
| **W-13**（W-12 の後） | Pro+ 版 2 の保存（§5-3）：読み込みの順・v2 の3段の保存・Web の localStorage・添付のファイルの手順・掃除・PX-06 | `lib/proplus/proplus-storage.ts`（＋`.web.ts` 新規）・`stores/proplus-store.ts`・`lib/proplus/attachment-files.ts`（新規）・設定の「Pro+ のデータを削除」 | `proplus.dataDelete.*` | J-1〜J-3／添付の追加の途中の失敗でファイルが残らない・削除で JSON の保存が失敗したらファイルが残る（INV-17）／PX-06 で旅行・記録・写真が残る | 独立検品（データ保護・PP-20） |
| **W-14**（W-13 の後） | PP-04 メモの画面 | `app/proplus/notes*.tsx`（新規） | `proplus.notes.*` | 画面の状態の純粋関数のテスト／`read_only` で編集の操作が出ない | 独立検品 |
| **W-15**（W-13 の後・W-14 と並行可） | PP-05・PP-06 のリストの画面・前の旅行から写す・「記録として保存」の導線 | `app/proplus/lists*.tsx`（新規） | `proplus.lists.*` | INV-16／導線が保存の画面を開くだけで記録を作らない | 独立検品 |
| **W-16a**（W-13 の後） | PP-03 リマインダーのデータと画面（通知なし） | `app/proplus/reminders*.tsx`（新規） | `proplus.reminders.*` | 相対・絶対の鳴る時刻（夏時間の境目を含む） | 独立検品 |
| **W-16b**（W-16a と Build の後） | 通知の予約（`expo-notifications`） | `lib/proplus/notification-scheduler.ts`（新規） | なし | 模擬の Notifications で差分だけを予約・取り消し／アクセスが `full` でない時に全部取り消す | 独立検品。実機は Human |
| **W-17**（W-13 の後。PDF・ファイルは Build の後） | PP-07 添付の画面（画像は `expo-image-picker`・URL。PDF・ファイルは `expo-document-picker` が入ってから） | `app/proplus/attachments*.tsx`（新規）・`components/proplus/*` | `proplus.attachments.*` | 上限（§5-7）の判定の全境目／INV-17 | 独立検品 |
| **W-18**（W-12・W-13 の後） | PP-08 横断検索の画面・`searchHistoryMemo` | `app/proplus/search.tsx`（新規）・`db/queries/history-search.ts`（新規・読み取りだけ） | `proplus.search.*` | NFKC・`%`・`_` の逃がし／`read_only` で検索できる・`upsell` で出ない | 独立検品（読み取りだけなので db-guardian は不要） |
| **W-19**（W-12 の後。ネイティブは H-X04 の後） | ウィジェットの射影の書き出し・Watch の操作の受け取り（JS の側）。ネイティブの target は H-X04 の後 | `lib/proplus/widget-bridge.ts`（新規） | `proplus.widget.*`・`proplus.watch.*` | INV-19／射影の形のテスト | 独立検品。実機は Human |
| **W-20**（W-02 の後・通貨ごと） | GX-19：通貨ごとの値札の解析（1通貨ずつ。見本の文字列のテストを置いてから `ocrPriceReadingEnabled` を true） | `utils/extract-prices.ts`・`lib/live-text-core.ts` | `camera.*`（必要な時だけ） | 通貨ごとの見本（`Rp25.000`→25000・`25.000₫`→25000・`CN¥` と `元` の CNY など）／既存7通貨のテストが全部通る | 独立検品 |

### 8-2. 順と並行

| 単位 | 前提（先に入っていること） |
|---|---|
| W-01・W-06・W-12 | なし（いつでも） |
| W-02 | W-01 |
| W-05 | W-01（`app/trip-create.tsx` の変更だけは W-03 の後） |
| W-03 | W-01・W-02 |
| W-04 | Human の承認 HX-1 |
| W-07・W-08 | W-04・W-05・W-06 |
| W-09 | W-06・W-08 |
| W-10 | W-03・W-05・W-07・W-09 |
| W-11（中継） | W-06（契約の型が決まっていること） |
| W-13 | W-12 |
| W-14・W-15・W-16a・W-17 | W-13 |
| W-18 | W-12・W-13 |
| W-16b | W-16a・Build（HX-5） |
| W-19 | W-12（ネイティブの部分は H-X04） |
| W-20 | W-02（通貨ごとに1つずつ） |

- 同時に走らせてよい組：{W-06・W-11・W-12} はいつでも。{W-02・W-05} は W-01 の後に並行。{W-14・W-15・W-16a・W-17・W-18} は W-13 の後に並行
- **直列にする組**：`db/queries/trips.ts` を触る W-04・W-05・W-08。`db/queries/history.ts` を触るのは W-07 だけ（W-18 は新しいファイル `history-search.ts` に置き、`history.ts` を触らない）。`hooks/use-history.ts`・`use-history.web.ts` を触る W-05（SF4）と W-07（出所）は W-05 → W-07 の順。`constants/currencies.ts` を触る W-01・W-03。`app/trip-create.tsx` を触る W-03・W-05・W-10 は W-03 → W-05 → W-10 の順
- 追加の通貨（W-03）を利用者に出す前に W-02 が入っていること（追加の通貨で値札の誤読を出さない）
- 為替の画面（W-10）を本番で出す前に HX-2・HX-3・HX-4（§9-2）が済んでいること。それまでは `FX_SOURCE = 'mock'` の開発の Build だけで出す

## 9. 決定・代わりの案・Human の項目

### 9-1. 本書で決めたこと（理由と退けた案）

| # | 決定 | 理由 | 退けた案 |
|---|---|---|---|
| D-01 | 初回の通貨は調査の33通貨。3桁の通貨は入れない | 出所で全部の実測がある。3桁は出所の有無が未実測 | ISO の全通貨（出所に無い通貨はレートが取れない）／KWD などを今入れる（未実測） |
| D-02 | 桁の正本はアプリの表。TWD・IDR・HUF は0桁。公開した桁・記号は変えない | 店頭の価格に合わせ、保存済みの記録の丸めと合計を変えない | ISO のまま（IDR の 25,000.00 のような入力を許す） |
| D-03 | `CurrencyCode` を表から導く | 網羅を tsc が検査し、食い違いが構造で無くなる | 手書きのユニオンを保つ（33通貨で食い違いやすい） |
| D-04 | 記号は表の中で一意（`CN¥`・`CA$`・`SEK` など）。文字で終わる記号は空白を入れる | 画面の文脈に依らず読める。既存7通貨の出力は変わらない | 組の中で重なる時だけ区別（分析・カレンダーで組が1つに決まらない） |
| D-05 | 「（国内）」を名前から外し、L＝H の時だけ付ける | 訪日客に円を「国内」と出さない。H='JPY' の表示は同じ | 言語ごとに名前を直すだけ（L＝H の一般化にならない） |
| D-06 | 専用の解析の無い通貨は OCR の価格の候補を出さない | 「25.000」を 25 と読んで保存する誤りを出さない | USD 型のまま出す（誤読）／桁だけで汎用の解析（区切りの規則が通貨で違い、検証できない） |
| D-07 | 既定の基準通貨：既存の利用者は JPY、新しい利用者は端末の地域の通貨が表にあれば候補、無ければ候補なしで選ばせる | 今の利用者を変えない。世界の利用者に円を既定にしない | 表に無ければ JPY（gx05 §2。訪日客が国内の旅行を作る） |
| D-08 | 自動の値は `trips` の新しい列（`auto_*`）。`manual_rate` に入れない | 利用者の入力と自動の値を混ぜない。C2・L の変更を1文で守れる。読む時に結合が要らない | 別の表 `trip_fx`（1文の原子性が崩れ、結合が要る）／`manual_rate` へ書く（利用者の値が黙って変わる・取り違えの危険） |
| D-09 | 記録に出所（`rate_source`・`rate_date`・`rate_provider`）を INSERT の時だけ入れる | 調査 §4・§7-5（レート・日付・出所を残す）。保存時レート固定の説明ができる | 残さない（自動と手動の区別が後から分からない） |
| D-10 | スナップショットは kv（DB の表を作らない） | 最後の成功1件で足りる。記録の DB を増やさない | DB の表（移行が増える） |
| D-11 | `FxSource` を Build の設定で選ぶ。実行中に切り替えない。中継を推奨 | 調査 §5・§7-1 | 失敗の時に直接取得へ自動で落ちる（黙って出所が変わり、IP の扱いも変わる） |
| D-12 | 背景の取得を使わず、起動・前面復帰で Pro+ だけ自動更新 | iOS は実行の時刻を保証しない。依存と実機の確認が増える | Background Fetch（効果が不確か・Build が要る） |
| D-13 | 無料版は通信なし。プランが下がっても値を消さず、書き込まない | INV-09。利用者が得た値を突然消さない | 下がった時に自動の旅行を手動へ戻す（DB の書き込みが要り、`manual_rate` の意味が変わる） |
| D-14 | 急変（±30%）は採らず確認を求める | 調査 §4・§7-4 | 黙って採る／黙って捨てる |
| D-15 | Pro+ は JSON の版 2（新しいファイル）。SQLite に入れない | §5-1 | SQLite v8（記録の DB に触れる・Web が別方式） |
| D-16 | 通知は14日・50件の窓で予約し直す | 予約の上限・失効の後に鳴る期間を短く | 全部を予約（上限を超える） |
| D-17 | ウィジェット・Watch は App Group の射影と操作の記録・後勝ち | 正本を1つ（iPhone）に保つ。`travelrate.db` を動かさない | DB を App Group へ移す（記録の移動の危険） |
| D-18 | 買い物リストを「買った」にしても記録を作らない。保存の画面への導線だけ | INV-16・H-PP05 の推奨（確認の区分） | 自動で記録を作る（`FREE_LIMITS` と保存時レートの規則を迂回する） |
| D-19 | 横断検索は端末の中・AI なし・Pro+ の機能 | PP-08・PP-10 の最初の層 | 索引の表を作る（今の量では要らない） |
| D-20 | 国旗の画像が無い通貨はコードの札。PNG は足さない | `flags.ts:3-6` の注記を守る | 絵文字の国旗（端末で見た目が揃わない）／PNG を足す（画面の設計 UX-01 で判断） |

### 9-2. Human の項目（費用・戻せない・法務だけ）

| # | 何を決めるか | 選択肢 | 推奨 | 影響 |
|---|---|---|---|---|
| **HX-1** | **DB v8 の承認**（`trips` に5列・`conversion_history` に3列。保護領域・戻せない・H-P5）。`proplus-db-v8-draft.md` と gx05 §0 の「既存の表へ列を足さない」原則と矛盾する | A：本書の §7-1 のとおり／B：`trips` の5列だけ（記録の出所を残さない）／C：別の表（`trip_fx`・`history_rate_meta`）を作り既存の表に列を足さない | **A**。足すだけで既存の行を書き換えず、v4〜v7 と同じ形。C は原則を守れるが、C2 と L の変更の1文の原子性が崩れ、読むたびに結合が要る | 承認まで W-04・W-07・W-08・W-09・W-10 が止まる（W-06・W-11・W-12 などは進められる）。前の Build へ戻すと自動の旅行が「レート未設定」に見える（§7-5-1） |
| **HX-2** | 為替の本番の出所（H-X02 は「推奨案で進め報告で確認」の区分。中継の本番は H-P12） | A：自社の中継（Workers の本番・deploy は Human。Cron の要否・Workers Paid の要否も）／B：Frankfurter への直接取得（サーバー不要。利用者の IP が Frankfurter と Cloudflare に届く）／C：A を本番、B を中継が間に合わない時の Build の設定として残す | **C**（本番は A。公開までに中継が本番にならない時だけ B の Build を出し、HX-4 の文を B に合わせる）。出所は調査の案1（Frankfurter v2・予備 ECB） | A は Workers の費用（Paid の要否は未確認）と運用。B はプライバシーの説明が増え、出所の差し替えにアプリの更新が要る |
| **HX-3** | 注意と出典の文言（法務） | A：調査 §6 と §3 案1 の文案のまま／B：専門家の確認の後で確定 | **A で実装し、公開の前に B**（ECB の「販売される文書」の条件の解釈は専門家の確認が望ましい：調査 §8-3） | 文言は辞書のキーなので、確定で直すのは辞書だけ |
| **HX-4** | プライバシーポリシー・App Store のプライバシーの申告の更新（法務の確定・D10） | 為替の通信（中継か直接か）・添付は端末の中だけ・Watch とウィジェットへの共有 | HX-2 の決定に合わせて更新 | 公開の前に必須。為替の画面（W-10）を本番に出す条件 |
| **HX-5** | ネイティブの依存と Build・実機（H-X04） | `expo-notifications`（PP-03）・`expo-document-picker`（PP-07 の PDF・ファイル）・`expo-image-manipulator`（画像を縮める）・App Group の entitlement・ウィジェットと Watch の target | 依存はまとめて1回の Build で入れる | W-16b・W-17 の一部・W-19 のネイティブが止まる（JS の側と純粋関数は先に作れる） |

報告で確認する項目（「推奨案で進め報告で確認」の区分。本書は推奨案で書いた）：H-PP04（§5-7 の上限）・H-PP05（§5-2：導線だけ・自動で記録を作らない）・H-GX13（候補を含む全記録で数える：§3-3）。

Human ではないと判断したもの：3桁の通貨の追加（出所の実測と表の追加・テストで AI ができる）・国旗の PNG（画面の設計 UX-01）・通知の窓の数値・為替の閾値（`config/fx.ts` の値。調査の推奨値を使い、実測で直す）。

### 9-3. 既存の設計・コードとの矛盾（見つけたもの）

| # | どこ | 内容 | 本書の扱い |
|---|---|---|---|
| 1 | 13言語の辞書の `currency.name.JPY`（`ja.ts:917`・`en.ts:917`・`zh-Hant.ts:914` ほか） | 円の名前に「国内」が入っている。基準通貨が円でない利用者に誤り | §2-6 で直す（H='JPY' の表示は同じ） |
| 2 | `design/proplus-db-v8-draft.md`・gx05 §0 | 「既存の表へ列を足さない」原則／Pro+ を `travelrate.db` に入れる案 | v8 で為替の列を足す（HX-1）。Pro+ は JSON（D-15）。他の文書は変えていない |
| 3 | `constants/flags.ts:3-6` | PNG を追加しない注記と、`Record<CurrencyCode>` の網羅 | Partial と代わりの表示（D-20） |
| 4 | `constants/currencies.ts:59` `FOREIGN_CURRENCY_CODES` | JPY を除く＝円が基準の前提 | 意味を「予備の表の対象」と注記して残す（§3-5） |
| 5 | `config/translation-languages.ts:17-27` | 「JPY は国内なので翻訳しない」 | GX-09 で扱う（§3-5） |
| 6 | `utils/extract-prices.ts:238-290` | 専用の分岐の無い通貨を USD 型で読む | OCR の門（D-06・W-02） |
| 7 | `lib/live-text-core.ts:1530` | `元` を TWD と決める（CNY と重なる） | GX-19（§2-7-4） |
| 8 | `constants/currencies.ts:64-76` の注記 | 「本アプリは為替 API を持たない」 | W-03 で注記を直す（§3-7 #7 と同じ） |
| 9 | `db/queries/trips.ts:61-75` `updateTrip` | 実行時の許可リストが無い（gx05 §11 C2 の要求が未実装） | W-05 |
| 10 | `hooks/use-trips.ts:85,184` | Web の作成が `target_currency: 'JPY'` の直書き | W-05（C4） |
| 11 | `stores/settings-store.ts` の `selectedCurrency` | 保存されない（メモリだけ）。既定 'USD' | 本書では変えない（「新しい旅行の通貨」E25 は UX-01 の範囲）。既定の基準通貨は別のキー `home_currency_v1` |
| 12 | gx05 §2 | 表に無い端末の通貨 → 'JPY' | 候補なし（D-07・§3-7-1） |
| 13 | gx05 §9 | 前の版へ戻しても読める | 追加の通貨の旅行は前の版で落ち得る（§7-5-2） |
| 14 | `proplus-store-core.ts:55-57` `hasAnyProPlusData` | 場所と予定だけを見る | 版 2 の全種類へ（INV-14） |
| 15 | `history-home-currency.test.mjs:202` | 'CNY' を無効な値の例に使う | W-01 で 'XXX'・'XTS' に置き換え |
| 16 | `converter.tsx:98-106`・`save-values-core.ts:113-117` | 旅行のレートが0なら予備の表の値を使う | 手動の旅行の時だけ（§4-2-4） |

### 9-4. 未確認の点と懸念

- ISO 4217 の桁の値は外部の表と照合していない（W-01 で照合）
- Frankfurter v2 に3桁の通貨のレートがあるか（未実測）
- iOS のローカル通知の予約の上限（64件は通説。Apple の文書で未確認）
- React Native の `fetch` で `User-Agent` の見出しを変えられるか（W-10 の実機）
- Hermes の `Intl.DateTimeFormat` の `timeZone`（`localToDate` が使う）が全 IANA の時刻帯で動くか（既存の予定の機能と同じ前提。実機は一部だけ確認：PP-02 の実機 #126）
- Workers の Cron・Workers Paid の要否（調査 §5 で未確認）。本書の中継は Cron を使わない形にした
- Web で Pro+ のデータを保存できるか（今は `documentDirectory` が無く保存しない。PP-19）
- `proplus-v2.json` の量と保存の速さ（実機で未計測。§5-1 の見直しの条件）
- 作業ツリーには本書より前からの未 commit の変更がある（`TEST_CHECKLIST.md`・`app.config.js`・`scripts/i18n/ja-literals.mjs`・`src/i18n/dict/index.ts`・`src/i18n/i18n-core.ts` と i18n のテストなど。別の作業の途中と見られる）。本書の `ファイル:行` はその作業ツリーを読んだもので、i18n のファイル（辞書の束の登録が4言語：§2-4）の行と中身は、その作業の commit でずれ得る
