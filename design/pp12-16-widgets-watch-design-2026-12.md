# PP-12〜PP-16 設計：iPhone ウィジェット・データ共有と権限・Apple Watch アプリ・文字盤・同期（2026-12-03）

正本の関係：機能の仕様は Vault `AI-Workflow-System/07_project-kits/tabirate-camera/旅レートカメラ_ProPlus総合旅行アプリ化_機能正本・実装追跡表_2026-11-26.md`（以下「PP 正本」）§4。Human 決定と状態は同フォルダ `旅レートカメラ_全正式仕様完成_Human決定の反映・全要求追跡索引_2026-12-03.md`（以下「索引」）。アプリ側のデータの形と権限は `design/world-data-architecture-2026-12.md`（以下「world-data」）§5-5・§6。画面の地図は `design/ux01-information-architecture-2026-12.md`（以下「ux01」）。

**この文書は設計だけで、コード・設定・依存・他の文書は変えていない。** `npm install`・`npx expo prebuild`・`eas` のコマンドは実行していない。

| 項目 | 値 |
|---|---|
| 読んだ版 | アプリ `C:\Users\envie\trc-tier-foundation`・`feat/i18n-multicurrency`（2026-12-03）。world-data は**第2版（最終・commit `eae61a1`・1351行）**を §番号で引く |
| 範囲 | PP-12（A〜C）・PP-13・PP-14（A〜D）・PP-15・PP-16 と、それに関わる PP-19・PP-20・PX-05・PX-06・UX-03 の部分 |
| 範囲外 | 各機能の iPhone 側の画面とデータ（PP-02〜PP-06・world-data の W-12〜W-18）・通知（W-16b）・ナビゲーションの統合（UX-02） |
| 確認日 | 公式文書は 2026-12-03 に読んだ（§10） |

## 改訂の記録

| 版 | 日付 | 内容 |
|---|---|---|
| 第1版 | 2026-12-03 | 初版（commit `5c4e8d7`） |
| 第2版 | 2026-12-03 | world-data の第2版（commit `eae61a1`）との整合。**§番号は変えていない** |
| 第2.1版 | 2026-12-03 | 第2.1版（2026-12-03）：W-12 の独立検品（commit `a5d8367`）の反映。world-data 第2.2版と同じ言葉に合わせた。**§番号は変えていない**。直した節：§3-2・§3-4（`full` × `empty` は空の射影）・§3-5・§3-7・§5-5（`at` の形・`min(op.at, now)`・取り込みは `ok` の時だけ・空の context で Watch の未送信の一覧を捨てない）・§9-1 #11 |
| 第2.2版 | 2026-12-04 | AW-01・AW-02 の独立検品（commit `90f5d87`）の反映（AW-01b・AW-02b）。**§番号は変えていない**。直した節：§3-2（Watch の `totals`〈削っても残る全件数〉・`trimmed`〈削った種類〉・ウィジェットの `trimmed`・`ack` の `opId` の形・locked の `lang`/`variant`）・§3-3（例に `trimmed`・`totals`）・§3-4（大きさの削りの全段と最後の手段〈持ち物と買い物を同じ割合で〉・現実の件数の表・Watch の日付の窓は**今日を含む**60日・locked は投げない）・§4-5（`date` の年は 1970〜2100）。件数と最後の手段の順は **Human が決める**（§3-4・H-AW11） |
| 第2.3版 | 2026-12-04 | AW-01・AW-02 の確認の検品（commit `b05dd7e`）の反映（AW-01c）。**§番号は変えていない**。直した節：§3-2（`ack` の `opId` の形の約束・ウィジェットの `eventId` の注・`labels` の注）・§3-4（Watch の窓の元の範囲は「旅行の期間 ∪ その旅行の予定の日の最小〜最大」・窓に入れるかは端末の時刻帯の日付も見る・件数の表は見本に依る・`ack` を見る行数の上限）・§3-5（`opId` の形）。world-data §5-5 に `opId` の形 |
| 第2.4版 | 2026-12-04 | AW-03（ウィジェット・Watch・文字盤の文の 13 言語）。**§番号は変えていない**。直した節：§3-6（文の鍵と辞書のキーの対応・`proplus.companion.*`・`apple.*` の17文・字数の目安・純粋な関数 `apple-labels-core.ts`）。`gen-strings.mjs`・`xcstrings` の生成は未着手（§7-1 AW-03 の残り） |
| 第2.5版 | 2026-12-04 | AW-01c・AW-03 の独立検品（commit `de17ecb`）の反映（AW-01d）。**§番号は変えていない**。直した節：§3-3（見本の文を辞書の今の文に・未チェックの件数は持ち物と買い物で別の鍵）・§3-4（**Watch の窓は「期間の日 ∪ 期間の外の予定のある日」の集合になり、`days` は連続とは限らない**＝Swift は連続を前提にしない・遠い1件の予定が窓を引っ張らない・`dateLocal` が `days` に無い予定の出る日・`ack` の行数）・§3-6（`list.uncheckedCount` をやめて `list.packing.unchecked`・`list.shopping.unchecked`・タイ文字の結合記号の幅は 0・`apple.inMinutes`/`apple.inHoursMinutes` の選び方・`{time}` は時刻だけ・文字を切る時の規則と `Intl.Segmenter` を使わない理由）。AW-03 の17文のうち11の値を直した |
| 第2.6版 | 2026-12-05 | AW-01d の確認の検品（commit `2d91f45`）の反映（AW-01e）。**§番号は変えていない**。直した節：§3-2（`days` の型の注記・`totals` の件数の文の鍵）・§3-4（Watch の窓の候補に「予定の日付が今日より前で、開始が今日の始まり以降の予定」の端末の日付を足す・例外の規則を「`dateLocal` が `days` に在ればその日、無い時だけ端末の日付の日」に書き直した・今日が `days` に無い時の Watch の扱い〈案〉）・§3-6（文字を切る規則：末尾の ZWJ を落とす繰り返し・空になる条件）。**Human が決める事（H-X38）**：窓へ足す日の決め方・最初に開く日と「今日」のページ |
| 第2.7版 | 2026-12-05 | AW-01e の確認の検品（commit `492ec74`）の反映（AW-01f）。**§番号は変えていない**。直した節：§3-4（窓へ足す日の足し方を「予定の日付だけで窓を一度求め、予定の日付がその窓に無い予定だけ、予定の端末の日付を足して求め直す」に改めた〈足した日が空の日にならず、古い日を押し出さない〉・足す日は今日か明日だけで最大 2 日・押し出されるのは最大 2 日・「今日が `days` に入るのは」に端末の日付が明日になる形を足した・新-3 の「Swift が行う」を案の言い方にした）。試作 `wp-days`：「今日が一覧に無い」を別の種類（gap）にし、最初に開く日に ▶ を付けた。**Human が決める事（H-X38）**：窓へ足す日の足し方（今の形・窓を 61 日以上にする・足さない・AW-01e の形）・最初に開く日と「今日」のページ |
| 第2.8版 | 2026-12-05 | AW-01f の確認の検品（commit `5b7c1b8`）の反映（AW-01g）。**§番号は変えていない**。直した節：§3-4（足して窓が変わると別の予定の予定の日付の日が押し出されてその予定が窓から消える事があったので、求め直した窓でも同じ確かめを繰り返す〈新しく足す日が出るのは最大 2 回〉・押し出される日の言い方を「今日以降が 60 日いっぱいなら一番遠い日・そうでなければ過去の一番古い日」に直した）。**Human が決める事（H-X38）**：変わらない（足し方の選択肢は第 2.7 版のとおり） |
| 第2.9版 | 2026-12-24 | AW-04（JS の橋渡し）の独立検品の反映。**§番号は変えていない**。直した節：§3-8（知らせの口を `addListener('onOps', cb)` に・AW-05〜AW-08 への約束を足した） |
| 第2.10版 | 2026-12-24 | AW-10（Swift の共通の論理と見本）。**§番号は変えていない**。親の決定：共通の置き場を `targets/` の外の `apple-shared/` に・`ack` を待つ操作は一度に 100 件まで・ウィジェットの overlay は `ops/` の残りから作る。直した節：§3-3・§3-7・§4-3・§5-5・§5-6・§6-1・§6-2・§7-1・§8（H-AW15〜H-AW18） |
| 第2.11版 | 2026-12-24 | AW-10 の独立検品（条件つき合格）の直し。**§番号は変えていない**。日付が変わった後の「今日」・中身の入口を 1 つに（`visible`）・件数の上限で予定が落ちた時も `trimmed.events`・半端なサロゲート・進んだ時計の操作の順・取り込んだ回の読み直し。直した節：§3-2・§3-4・§3-6・§3-7・§4-3・§8（H-AW15・H-AW17・H-AW18） |
| 第2.12版 | 2026-12-25 | AW-10 の確認の検品（条件つき合格）の直し。**§番号は変えていない**。`trimmed.upcoming` と `laterReminderAt` の欄（射影の版は 1 のまま：まだ Build に入れていない）・Watch の空の日の決まり・「一部だけ表示」を出す時は AW-07 で決める。直した節：§3-2・§3-3・§3-4・§3-6・§4-3 |
| 第2.13版 | 2026-12-26 | AW-05〜AW-09・AW-11 を書いた（**Swift は未コンパイル**・見た目は仮）。**§番号と本文は変えていない**。本文と違う所：①plugin の登録は 1 回だけ（2 回足すと止まる）。共有拡張も同じ登録に入れる ②橋渡しの部品は `modules/apple-companion/tabirate-apple-companion/`。1 段深く置き、印の在る Build だけにつなぐ（未コンパイルの Swift で公開用の Build を止めないため） ③AW-11 の起動は手で押した時だけ（§6-2・H-AW07 の「専用の branch への push」でなく） ④§3-8 の「前の表示を保つ」は、短く待って読み直す形（前の中身を拡張の側に残さない） ⑤「次の予定」は、今日でない日は日付だけ（質問票 73-8 A。`TabirateDisplay.nextTime`） ⑥次のリマインダーは文字盤に時刻と件数だけを出す（§5-4 の表は「時刻と題名」。決定 26 の「題名は次の予定の 1 つ」に合わせた）。組み立ての手順は `design/build-prep-2026-12.md` |

第2版で直した節（world-data の第2版の決め。分担は world-data D-27・§5-5：射影の型の細部〈欄・件数・大きさ・`validUntil`・`labels`・`links`・`timelineHints`・`ack`〉の正本は本書 §3-2〜§3-5、権限・入れないもの・止める条件〈INV-19・INV-23〉・操作の種類・競合の規則の正本は world-data §5-5）：

| 点 | 内容 | 直した節 |
|---|---|---|
| 1 | Watch に送る形：本書の `WatchContextV1` を正とした（world-data §5-5 の表の 1・D-27） | §3-2 の注記だけ（形は変更なし） |
| 2 | ウィジェットの件数：本書の各最大10件を正とした（world-data §5-5 の表の 2） | 変更なし |
| 3 | 競合の規則：欄ごとの時刻（`ListItem.checkChangedAt`・`Reminder.doneChangedAt`）と比べる・同じか古い時は `stale`・同じ回の操作は `(at, deviceId, opId)` の順に当てる（world-data §5-5・D-17） | §3-5・§3-7・§5-5・§6-1・§6-4（A-3）・§9-1 #3 |
| 4 | 操作は4種類（`uncomplete_reminder` を足した：world-data §5-5・§6-2・D-17） | §1-2（PP-14-B）・§3-3・§3-5・§5-2・§5-3・§5-5・§8（H-AW08）・§9-1 #4 |
| 5 | §9-1 の #1〜#5・#11 の解消。射影を書き出さない条件を world-data §5-3・§5-5 の INV-23 に合わせた（`full` で読み込みが `ok` でない時は書き出さず前の射影を残す。`locked` は `access !== 'full'` だけで決める） | §3-2（`locked`・`lockedReason` から `blocked` を外した）・§3-4（契機・PX-06）・§6-1・§9-1（#17 を足した） |
| 6 | world-data の単位（W-12・W-19）との関係を world-data §8-1 と同じ言い方にした | §7（前書き・AW-01・AW-04・§7-2） |
| 7 | 読んだ版の記載を world-data 第2版 `eae61a1` に直した | 冒頭の表 |

---

## 0. 結論（先に読む部分）

### 0-1. 採る方式

1. **3つのネイティブの target を、config plugin `@bacons/apple-targets` で足す**（Continuous Native Generation のまま。`ios/` フォルダは持たない）
   - `TabirateWidgets`：iPhone のウィジェットの拡張（WidgetKit・SwiftUI）。3種類（A クイック起動／B マイリスト／C 今日の確認）を1つの拡張に入れる
   - `TabirateWatch`：Apple Watch アプリ（SwiftUI・iPhone のアプリと組になる Watch アプリ）
   - `TabirateWatchWidgets`：Watch の文字盤のコンプリケーションと Smart Stack（watchOS の WidgetKit）
   - Swift のコードは repo の `targets/` に置く（`ios/` の外。prebuild のたびに作り直されない）
2. **iPhone 側の橋渡しは、自作のローカル Expo Module `modules/apple-companion`**（既存の `modules/storekit-proof` と同じ作り方）。役目は ①ウィジェットの再読み込み（`WidgetCenter`）②WatchConnectivity のセッション（起動の時に有効化・Watch から届いた操作をネイティブ側で保存）の2つだけ
3. **データは「iPhone が正本」。** アプリ（JS）が純粋関数で**射影**（ウィジェット用・Watch 用）を作り、ウィジェットへは App Group の共有の場所のファイルで、Watch へは WatchConnectivity の `updateApplicationContext` で渡す。ウィジェットと Watch からの変更は**操作の記録**（world-data §5-5 の形）だけを送り、iPhone のアプリが `applyWatchOps` で反映する（world-data §5-5 と同じ規則）
4. **13言語の文字は JS が作って渡す**（射影の中に、その時のアプリの言語で作った文字列を入れる）。JS が動く前に出る固定の文字（ウィジェットのギャラリーの名前・空の状態など）だけはネイティブ側に要るので、`src/i18n/dict` から**生成**する（Swift 側に辞書を手で持たない）
5. **金額は、ウィジェット・Watch・文字盤のどこにも出さない**（射影に金額を入れない）。だから多通貨の書式はこの範囲では要らない

推奨の理由（§2 の要約）：Watch アプリと文字盤（PP-14・PP-15）を作れる道具は、公式の Expo には無い（`expo-widgets` は iPhone のウィジェットだけ）。ウィジェットと Watch を1つの仕組みで作ると、App Group・署名・EAS の申告が1か所に集まる。ウィジェットの行ごとの行き先・チェックの操作を元のデータへ反映する道（PP-13）は、Swift の App Intent なら作れるが、`expo-widgets` では文書で確かめられなかった。

**危うい点と代わりの案（延期にはしない）**：`@bacons/apple-targets` は Expo 社の公式の道具ではなく、作者自身が「全部の種類は試していない」「署名は理論上 EAS で扱える」と書いている（§2-2）。最初の EAS Build で署名と Watch の target が通らない時は、①同じ `targets/` の Swift をそのまま使い、target を足す部分だけを自作の config plugin に置き換える ②ウィジェットだけが通らない時は `expo-widgets` に替える（その時は PP-12 の行ごとの行き先とチェックの操作を Human に確認）。

### 0-2. 作る順（build の回数を最小にする順）

| 段 | 中身 | build |
|---|---|---|
| 1 | 画面の案（ウィジェット3種類・Watch の画面・文字盤）を Web の試作で作り、H-PP06 の承認を受ける（AW-00） | 不要 |
| 2 | JS の射影・操作の反映・行き先の表・文字の生成（AW-01〜AW-04）。world-data の W-12・W-19 の上に足す | 不要 |
| 3 | 設定（plugin・App Group・target の設定ファイル）と Swift のコード（AW-05〜AW-10）。Swift の共通の論理は JSON の見本で TS と同じ結果になるように作る | 不要（書くだけ） |
| 4 | Mac の CI（公開 repo の無料のランナー）で Swift をコンパイル・XCTest（AW-11。**Human の承認が要る**） | EAS の枠を使わない |
| 5 | EAS Build 1回目：全部の target と、world-data §9-2 HX-5 の依存（通知・ファイル選択・画像の縮小）をまとめて入れる。署名・App Group・インストールを確かめる（AW-12） | EAS 1回 |
| 6 | 直した後の EAS Build 2回目 → Human の実機確認（AW-13） | EAS 1回 |

見込み：**EAS Build は 2回、最悪 4回**（4 の Mac の CI が無い時は、1回目を「空の target だけ」の署名の確認にするので 1回増える）。

### 0-3. Human が決めること（§8 の要約）

H-AW01 方式と依存の追加／H-AW02 target と bundle ID／H-AW03 App Group の ID／H-AW04 Apple Developer での登録（Human-only）／H-AW05 EAS の枠と profile／H-AW06 Watch の実機・iOS と watchOS の下限／H-AW07 Mac の CI の追加／H-AW08 ウィジェット上のチェック（PP-12 の未決定）／H-AW09 ロック画面と文字盤の表示の範囲／H-AW10 失効後の形（PP-13 §6-3）／H-AW11 射影の有効期限の上限／H-AW12 公開の Build に入れる条件／H-AW13 H-PP06（Watch の UX と文字盤の表示の種類）／H-AW14 プライバシーの記載／H-AW15 残り時間の出し方／H-AW16 終日の予定の見せ方／H-AW17 辞書に無い文／H-AW18 Watch の「今日」の時刻帯。

### 0-4. build なしで確かめられる範囲・確かめられない範囲

| 確かめられる（Windows・node） | 確かめられない（build・実機が要る） |
|---|---|
| 射影の中身・権限（`full` 以外で中身が空）・大きさの上限・有効期限・時刻の計算（node のテスト） | Swift がコンパイルできるか（Windows には SwiftUI・WidgetKit・WatchConnectivity が無い。Mac の CI があれば確かめられる） |
| 操作の反映の規則（後勝ち・重複・失効の時に捨てる）・Watch の未反映の操作の扱い（TS と Swift で共有する JSON の見本） | 署名・provisioning・App Group の entitlement が EAS で通るか |
| 行き先の表（外の道 → アプリの中のルート）と、今の DEV の Build での deep link の動作（既存の Build で Safari から開ける） | ウィジェットがホーム画面・ロック画面に出るか・再読み込みの予算・時刻での切り替え |
| 13言語の文字の生成（キーが全言語にある・生成物が最新） | WatchConnectivity の配達（applicationContext・transferUserInfo）・iPhone が背景で起こされるか |
| `app.config.js` の出力（variant ごとの ID・plugin の設定。関数を node で呼ぶ） | Watch の画面の操作性・Digital Crown・文字盤と Smart Stack・ロック中の伏せ字 |
| Web の試作で画面の案と導線（PP-19：画面の案まで） | 失効・再契約の時の実際の表示（Sandbox の購読が要る） |

---

## 1. 要求の整理

### 1-1. 正本の写し（言い換えない）

出所：PP 正本 = `旅レートカメラ_ProPlus総合旅行アプリ化_機能正本・実装追跡表_2026-11-26.md`（Vault）。行番号は 2026-12-03 に開いた版。

**共通（PP 正本 §4 冒頭：139 行・141 行）**

> 共通の約束：Pro+ 専用の機能は**ウィジェット・Watch・通知・検索の経路でも Pro+ の権限を守る**。データは端末内を基本候補とし、PP-20 の要件をすべての機能の完了条件に含める。

> **完了の条件（全機能共通・2026-11-26 独立照合の指摘で明記）**：各機能の「検証条件」は代表的な確認であって、それだけで完了にしない。**完了＝その機能の「採用」欄の全項目が実装され、検証条件を満たし、PP-20 を満たすこと。** Pro+ 専用の機能は Free と Pro（中間プラン）の両方で開けないことも確かめる。Web UI の確認は実機の確認の代わりにならない（PP-19）。

**言語（PP 正本 46 行・2026-12-03 の注記）**

> **言語**：新しい画面はキー前提（GX-13）で、**13言語**が対象（ウィジェット・Watch・通知を含む）

**Human 決定5（PP 正本 §2：109 行）**

> iPhone ウィジェットと Apple Watch に対応する。**Apple Watch は iPhone 画面の縮小版ではなく、独立した Watch 専用アプリとして設計する**

**PP-12 iPhone ホーム画面ウィジェット（3系統）（PP 正本 §4：261〜271 行）**

> - **採用**：種類を無制限に増やさない。基本の3系統
>   - **PP-12-A クイック起動**：価格カメラ・翻訳画面・既存の買い物記録を開く・必要ならカレンダーへ。**既存機能へのショートカットで、Free・Pro・Pro+ それぞれの権限に従う**（Pro+ 専用ではない）
>   - **PP-12-B マイリスト（Pro+）**：買い物リスト・持ち物リスト・未完了の項目・チェック状態。表示する対象を利用者が選ぶ
>   - **PP-12-C 今日の確認（Pro+）**：リマインダー・旅行の準備・直近の重要な予定・今日の確認事項
> - 小・中・大のサイズへの対応を検討し、サイズごとに表示を調整する。リマインダーや買い物リストを Free へ自動で開放しない。**WidgetKit でできる操作と、ネイティブの実機検証が要る操作を区別する**
> - **未決定**：対応するサイズの範囲（詳細設計）。ウィジェット上でチェックを変えられるようにするか（WidgetKit の操作の可否による）
> - **既存実装**：未着手（検索：`WidgetKit`・`widget`。痕跡は `package-lock.json` だけ）。ウィジェットは iOS のネイティブの拡張で、Expo の managed の構成だけでは作れない（追加の target が要る。方式は設計時に確認する）
> - **依存**：PP-05・PP-06・PP-03・PP-13・アプリとウィジェットのデータ共有の方式
> - **検証条件**：iPhone 実機で3系統が表示され、タップで該当画面が開く

**PP-13 ウィジェットの権限制御（PP 正本 §4：273〜279 行）**

> - **採用**：Pro+ 専用の機能はウィジェットでも Pro+ の権限を守る。契約中は使える／契約終了後は表示・操作を制限する／**保存データは勝手に削除しない**／再契約の後に適切に戻る／チェックの変更はアプリの元データへ反映する／**古いキャッシュから情報が漏れない**／オフライン時の扱いを設計する。ウィジェットの更新がリアルタイムとは限らないことを考える。**表示だけでなく、実際の操作の経路でも権限を守る**
> - **既存実装**：未着手。アプリ側の権限の判定は既存（`useProPlusAccess`：失効後でデータがあれば閲覧のみ・11-25 資料 §2-2）で、ウィジェットへ広げる候補
> - **依存**：PP-12・本人認証と権利の判定
> - **未決定**：契約終了後の制限の形（アプリ本体の既存の判定は失効後で「閲覧のみ」〈`proplus-access-core.ts` の `read_only`〉。ウィジェットで閲覧のみにするか表示しないかは §6-3 で設計）
> - **検証条件**：Sandbox で Pro+ を失効させた後、ウィジェットの表示と操作が決めた制限どおりになり、操作の経路からも変更できない。古いキャッシュの内容が出ない。チェックの変更が元データへ反映される。オフラインでも決めた扱いになる。再契約で戻る。データは消えていない

**PP-14 Apple Watch 専用アプリ（PP 正本 §4：281〜296 行）**

> - **採用（重要な Human 決定）**：**iPhone アプリの小さい画面版として作らない。Watch 専用の独立した UI・画面構成を設計する。** iPhone アプリとデータ連携する Watch アプリを作る。**「Watch 対応＝iPhone の通知の転送だけ」と解釈しない。** 原文は 14-A（スケジュール）の中で「iPhone で詳細な予定の登録・編集、Watch で閲覧・確認を中心」とする。14-B〜D はチェックの操作も採用している
> - **主要4機能（採用決定済み）**
>
> | 子 ID | 機能 | 採用した内容 |
> |---|---|---|
> | PP-14-A | 旅行スケジュール・カレンダー | 日付切り替え・時刻順・上下のスクロール・Digital Crown でのスクロール・予定の詳細・場所・メモ・次の予定・関連するリマインダー。Watch アプリの主要画面の候補 |
> | PP-14-B | リマインダー | 今日の確認・直近の予定・通知の内容・完了の状況・必要なチェックの操作 |
> | PP-14-C | 持ち物チェックリスト | 持ち物の一覧・未チェックの持ち物・チェックの変更・出発前と帰国前の確認 |
> | PP-14-D | 買い物リスト | 買い物リストの表示・未購入品・購入済みのチェック・日常の買い物にも対応 |
>
> - **未決定**：Watch 専用 UI の詳細（画面サイズと操作性を踏まえて設計・H-PP06）
> - **既存実装**：未着手（検索：`watchOS`・`WatchConnectivity`・`apple-watch`・`targets/watch`。痕跡はアイコンの設定ファイルの `watchOS` の語とストア素材のテストだけ）。Watch アプリはネイティブの target が要る（React Native の画面は Watch では動かない。方式は設計時に確認する）
> - **依存**：PP-02・PP-03・PP-05・PP-06・PP-16・PP-19（画面案）
> - **検証条件**：Watch 実機で4機能が動く。Watch だけで閲覧と必要なチェックができる

**PP-15 Apple Watch の文字盤（コンプリケーション）・Smart Stack（PP 正本 §4：298〜304 行）**

> - **採用（方針）**：Watch アプリ本体に加えて、文字盤のコンプリケーションと Smart Stack と連携する。表示の候補：次の旅行の予定・集合までの残り時間・リマインダー・未チェックの持ち物・買い物リストの未購入数。**細かな情報を文字盤へ詰め込まず、詳細は Watch アプリ本体で見る**
> - **未決定**：正式な表示の種類・配置・サイズ（Watch 専用 UX の設計で確定・H-PP06）
> - **既存実装**：未着手（PP-14 と同じ検索）
> - **依存**：PP-14・PP-16
> - **検証条件**：Watch 実機で文字盤と Smart Stack に表示され、タップで Watch アプリの該当画面が開く

**PP-16 iPhone と Apple Watch の同期（PP 正本 §4：306〜313 行）**

> - **採用**：iPhone の予定とリマインダーを Watch に反映・持ち物と買い物リストのチェック状態を同期・Watch 側の変更を iPhone へ反映・オフラインで同期済みの情報を見る・通信が戻った時に同期・**競合した時に安全に整合する**・Pro+ の権利を反映・データ保護
> - **未決定**：Watch 側の保存構造と同期方式（技術設計で確定）
> - **禁止**：既存データを壊す移行
> - **既存実装**：未着手（PP-14 と同じ検索）
> - **依存**：PP-20・PP-05・PP-06・PP-02・PP-03
> - **検証条件**：iPhone と Watch で同じ項目を同時に変えた時に、決めた規則どおりに整合し、データが消えない。契約が切れた時に Watch の表示も制限される

**関わる共通要件の写し**

- PP-19（PP 正本 336・337・339 行）：「対象：…・ウィジェットの案・Apple Watch 専用画面の案。」「iOS の通知・GPS・StoreKit・ウィジェットのネイティブの動作・Watch 実機の動作は、**Web プレビューで検証完了にしない。** UI の確認と実機の機能検証を分ける」「Watch・ウィジェットの案は Web では「画面の案」までしか確かめられない」
- PP-20（PP 正本 344 行）：「…iPhone と Watch の同期の競合を防ぐ・**Pro+ の契約終了でデータを勝手に削除しない**・機種変更・復元・バックアップを考える…」
- PP 正本 §6-3（430 行）：「…ウィジェットのサイズ・契約終了後のウィジェットの制限の形（閲覧のみか非表示か・PP-13）…Watch の保存構造と同期方式…」
- H-PP06（PP 正本 §6-1：415 行）：「Watch 専用 UX と文字盤・Smart Stack の表示の種類の承認（AI が設計案を作った後）」
- 索引 §1 D5（63 行）：「**初回13言語**：ja・en・ko・zh-Hans・zh-Hant（台湾）・th・es・fr・de・pt・id・vi・it。対象は画面・権限の説明・ネイティブの表示・課金画面・ヘルプ・エラー・通知・ウィジェット・Watch・ストアの文章と素材・LP。…」
- 索引 §3（132〜143 行）：PP-12・12-A・12-B・12-C・PP-13・PP-14・14-A・14-B・14-C・14-D・PP-15・PP-16 の13行。区分はすべて「初回」・状態はすべて「未着手」・PP-13 以外の HR は「待ち:H-X04」
- 索引 §4 H-X04（248 行）：「ウィジェットと Watch はネイティブの target と実機が要る。今の PC（Windows）では build・実機確認ができない。EAS の枠（12月は残り13）も使う」・推奨「EAS Build＋Human の実機。コードと設定は AI が先に作る」・止まらないもの「設計・Swift のコード・config plugin・データ共有の層・iPhone 側の機能」

> 発注文は PP-13 を「データ共有と関連の要求」、PP-15 を「Watch の表示の種類」と呼んでいる。正本の名前は PP-13＝「ウィジェットの権限制御」、PP-15＝「文字盤（コンプリケーション）・Smart Stack」。本書は正本の名前を使い、データ共有の方式は PP-12 の依存「アプリとウィジェットのデータ共有の方式」と PP-16 として §3 で扱う（§9 #10）。

### 1-2. 要求ごとの表（表示・操作・プラン・失効後・13言語・多通貨）

記号：**正本**＝正本に書いてある／**設計**＝正本に無く本書で決めた／**H**＝正本に無く Human に確認（§8）。

| ID | 表示するもの | 操作 | プランの条件 | 失効後 | 13言語 | 多通貨 |
|---|---|---|---|---|---|---|
| PP-12-A | 価格カメラ・翻訳・買い物記録・カレンダーへの入口（**正本**） | タップで該当画面（**正本**）。小さいサイズは行き先1つ（**設計**：§4-2） | 全プラン。行き先の画面が各プランの権限に従う（**正本**） | 変わらない（Pro+ 専用ではない）（**設計**：world-data §6-2 の行と同じ） | ボタンの名前は射影の文字（JS）、ギャラリーの名前は生成した文字（**設計**：§3-6） | 金額を出さない（**設計**） |
| PP-12-B | 買い物リスト・持ち物リスト・未完了の項目・チェック状態。表示する対象を利用者が選ぶ（**正本**）。対象の選び方はウィジェットの設定（**設計**：§4-3） | タップで該当のリスト（**正本**：検証条件）。ウィジェット上のチェックは**正本で未決定** → 推奨は iOS 17 以上で App Intent による操作の記録（**H**：H-AW08） | Pro+（`full`）だけ中身（**正本**）。無料版・Pro は案内1行（**設計**：world-data §6-2「案内だけ」） | 中身を出さない（world-data §6-2・INV-19）。ux01 では未決（**H**：H-AW10） | 項目名は利用者の入力のまま。見出し・件数の文は JS（**設計**） | 金額を出さない。買い物リストは価格を持たない（PP 正本 PP-06・world-data §5-2 `ListItem` に金額の欄なし） |
| PP-12-C | リマインダー・旅行の準備・直近の重要な予定・今日の確認事項（**正本**） | タップで今日の予定・リマインダー（**正本**：検証条件）。リマインダーの完了をウィジェットで押すか（**H**：H-AW08） | Pro+ だけ中身（**正本**） | 中身を出さない（同上） | 予定の時刻は JS が旅行先の時刻帯で文字にする・残り時間は Swift の標準の書式に言語を渡す（**設計**：§3-6） | 金額なし（**設計**） |
| PP-13 | ―（PP-12 の権限の規則） | 操作の経路でも権限を守る（**正本**）：ウィジェットの操作は射影が `full` で有効期限の中の時だけ受け、アプリが反映の時にもう一度検査（**設計**：§3-5） | Pro+ | 表示・操作を制限・データを消さない・古いキャッシュを出さない・再契約で戻る（**正本**）。古いキャッシュ対策は有効期限 `validUntil`（**設計**：§3-4・**H**：H-AW11） | ― | ― |
| PP-14（全体） | Watch 専用の画面構成（**正本**）。構成案は §5-1（**H**：H-PP06） | 閲覧・確認が中心。14-B〜D はチェック（**正本**）。作る・消す・文を変えるは Watch に置かない（**設計**：world-data §5-5 と同じ） | Pro+ だけ中身（world-data §6-2） | 中身を出さない・Watch の中の控えを消す・Watch からの操作は捨てる（**設計**：world-data §6-2 に足す） | 中身は JS が作った文字・Watch の固定の文字は生成（**設計**） | 金額なし（**設計**） |
| PP-14-A | 日付切り替え・時刻順・スクロール・Digital Crown・予定の詳細・場所・メモ・次の予定・関連するリマインダー（**正本**） | 閲覧だけ（**正本**：「Watch で閲覧・確認を中心」） | Pro+ | 同上 | 日付・時刻は JS で文字にした値と ISO の両方を渡す（**設計**） | なし |
| PP-14-B | 今日の確認・直近の予定・通知の内容・完了の状況（**正本**） | 必要なチェックの操作＝完了（**正本**）。押し間違いの取り消し（完了を戻す）は `uncomplete_reminder`（**設計**：world-data §5-5 の操作4種類） | Pro+ | 同上 | 同上 | なし |
| PP-14-C | 持ち物の一覧・未チェックの持ち物・出発前と帰国前の確認（**正本**） | チェックの変更（**正本**） | Pro+ | 同上 | 分類の名前（固定のキー）は JS（**設計**） | なし |
| PP-14-D | 買い物リストの表示・未購入品・日常の買い物にも対応（**正本**） | 購入済みのチェック（**正本**）。「記録として保存」は Watch に出さない（**設計**：保存の画面は iPhone だけ・H-PP05 の導線） | Pro+ | 同上 | 同上 | 価格を持たない（PP-06） |
| PP-15 | 次の旅行の予定・集合までの残り時間・リマインダー・未チェックの持ち物・買い物リストの未購入数（**正本**：候補）。種類・配置・サイズは H-PP06（**正本**）。案は §5-4 | タップで Watch アプリの該当画面（**正本**） | Pro+ だけ中身（**設計**：world-data §6-2「Watch のアプリ・文字盤」） | 中身を出さない（同上） | 残り時間は Swift の標準の書式に言語を渡す（**設計**） | なし |
| PP-16 | ― | iPhone → Watch の反映・Watch → iPhone の反映・オフラインで見る・戻った時に同期・競合で安全に整合（**正本**）。規則は §3-7（後勝ちは world-data §5-5） | Pro+ の権利を反映（**正本**） | Watch の表示も制限（**正本**） | ― | ― |

---

## 2. 方式の比較

### 2-1. 候補

| 記号 | 候補 | 中身 |
|---|---|---|
| A | `expo-widgets`（Expo の公式の package） | ウィジェットを JS（`'widget'` の印・`@expo/ui/swift-ui` の部品）で書く。config plugin が拡張の target と App Group を作る |
| B | `@bacons/apple-targets`（Expo の外の config plugin） | `targets/<名前>/expo-target.config.js` と Swift のファイルで、ウィジェット・Watch アプリ・Watch の文字盤などの target を作る |
| C | 自作の config plugin | `withXcodeProject` などで target を足す処理を自分で書く |
| D | prebuild をやめて `ios/` を持つ（bare） | Xcode のプロジェクトを repo に置き、target を直接足す |
| A+B | ウィジェットは A、Watch と文字盤は B | 2つの plugin を併用 |

### 2-2. 比較（各主張の出典は右端。番号は §10）

| 観点 | A expo-widgets | B apple-targets | C 自作の plugin | D ios を持つ | 出典 |
|---|---|---|---|---|---|
| 公式か | 公式。SDK 56 で stable（「SDK 56 promotes expo-widgets to stable.」） | 外部（作者は個人の repo。Expo の公式の文書に載っていない＝**未確認**：公式の扱いの記載を見つけられなかった） | 自分 | 公式の仕組みの外 | [S3][S4][S6] |
| Watch アプリ（PP-14）・文字盤（PP-15） | **作れない**（Watch アプリ・文字盤を作る記載が無い。文書の watchOS の語は、Live Activity の小さい表示が「CarPlay and WatchOS」に出るという説明だけ） | 種類 `watch`（Watch App with companion iOS App）・`watch-widget`（Watch Face Complication）がある。ただし「I haven't tested all of these and they may not work.」 | 作れる（全部を自分で書く） | 作れる（Xcode が要る） | [S1][S3][S6] |
| ウィジェットの書き方 | JS（hooks・async・import を使えない。別の JS の実行環境で動く） | Swift・SwiftUI | Swift | Swift | [S1][S6] |
| 行ごとの行き先（PP-12 の検証条件「タップで該当画面」） | `widgetURL` は1つのウィジェットに1つ（`@expo/ui` の modifier）。行ごとの `Link` は**未確認** | SwiftUI の `widgetURL`・`Link` をそのまま使える | 同 B | 同 B | [S2][S12] |
| ウィジェットの操作を元のデータへ反映（PP-13） | Button の `onPress` は新しい props を返す。アプリへ伝える `addUserInteractionListener` は「only fires while the app process is alive」＝アプリが動いていない時の操作は元のデータへ届かない | App Intent（iOS 17）の `perform()` を Swift で書き、App Group へ操作の記録を書ける | 同 B | 同 B | [S1][S13] |
| Continuous Native Generation | 対応（plugin が prebuild で target を作る） | 対応（「all the benefits of Continuous Native Generation」・Swift は `ios/` の外の `targets/`） | 対応（書き方次第） | **不可**：`ios/` があると「Expo Build will not run Prebuild」。`app.config.js` の variant（`dev-isolated` の bundle ID）と QA の検査が native に反映されなくなる | [S1][S6][S8] |
| EAS Build の署名 | 文書に記載なし（**未確認**） | 「The codesigning is theoretically handled entirely by EAS Build.」plugin が `extra.eas.build.experimental.ios.appExtensions` を書く（5.0.0 の `build/with-eas-credentials.js` で確認） | 自分で `appExtensions` を書く | EAS CLI が Xcode のプロジェクトから「automatically detect」 | [S6][S7][S9] |
| `appExtensions` の扱い | ― | ― | ― | ― | EAS は CNG の申告を「(experimental support)」と書く [S7] |
| App Group | plugin の `groupIdentifier`（既定 `group.<bundle ID>`） | アプリの `ios.entitlements['com.apple.security.application-groups']` を target へ写す | 自分で | 自分で | [S1][S6] |
| New Architecture（RN 0.85） | 拡張の中は別の JS の実行環境。アプリ本体の New Architecture とは別 | target は RN を使わない（Swift だけ）。影響なし | 同 B | 同 B | [S1][S6] |
| 版の相性 | SDK 56 の版（文書の推奨 `~56.0.27`） | 5.0.0（2026-07-17）。依存に `@expo/prebuild-config ~55.0.6`（SDK 55 系）。**SDK 56 との相性は未確認** | ― | ― | [S1][S10] |
| Windows での開発 | JS だけで書ける。ただし拡張の中の動作は build と実機でしか確かめられない | Swift は Windows で型の検査ができない（§6-2）。設定は node で確かめられる | 同 B。Xcode のプロジェクトの変更を確かめる道がさらに少ない | pbxproj を Windows で直すのは危うい（Xcode が無い） | [S11] |
| 保守 | Expo の版と一緒に更新される | 作者1人に依存。リリースは 2026-07-17 から無い | 全部自分 | 全部自分・Expo の更新のたびに native の差分を手で合わせる | [S10] |
| リスク | Watch を作れない。操作の反映ができない | 署名・Watch が未検証。SDK 56 との相性 | 工数が最大。Xcode のプロジェクトの形の誤り | variant の仕組みが崩れる | |
| A+B 併用のリスク | 2つの plugin が同じ pbxproj を書き、`appExtensions` に両方が書き、App Group の既定の ID が違い得る（A：`group.<bundle ID>`・B：アプリの entitlements の写し）。衝突は**未確認** | | | | [S1][S6] |

### 2-3. 推奨：B（`@bacons/apple-targets` で3つの target を作る）

理由：
1. Watch アプリと文字盤は A では作れないので、B か C は必ず要る。B ならウィジェットも同じ仕組みで作れ、App Group・署名の申告・target の作り方が1つにまとまる（A+B の衝突を避ける）
2. PP-12 の「タップで該当画面」（行ごとの行き先）と PP-13 の「チェックの変更はアプリの元データへ反映」「操作の経路でも権限を守る」を、Swift の `Link`・App Intent で満たせる。A ではこの2点を文書で確かめられなかった
3. CNG を保てる（`app.config.js` の variant と QA の検査を変えずに済む）。D はこれを壊す
4. C より工数が小さい。B が動かない時に C へ移っても、`targets/` の Swift はそのまま使える（target の作り方だけを差し替える）

退けた案：A（Watch を作れない・操作の反映の道が無い）／D（CNG の仕組みが崩れる）／C を最初から（工数が大きい。B の失敗の時の代わりの案として残す）／A+B（衝突の恐れ）。

最初の EAS Build で確かめること（§6-4）：apple-targets 5.0.0 が SDK 56 で prebuild できるか・3つの target の署名・App Group・Watch アプリが iPhone のアプリと一緒に入るか。

---

## 3. データの共有

### 3-1. 全体の流れ

```
iPhone アプリ（JS・正本：proplus-v2.json）
  ├─ buildWidgetSnapshot(...)  → App Group: widget-snapshot-v1.json ──→ ウィジェット（読むだけ）
  │      └─ modules/apple-companion.reloadWidgets()（WidgetCenter）
  ├─ buildWatchContext(...)    → WCSession.updateApplicationContext ──→ Watch アプリ（Watch の中に控えを保存）
  │                                                                     └─ Watch の App Group → 文字盤（読むだけ）
  └─ drainOps() ← App Group: ops/*.json ←┬─ ウィジェットの App Intent（iOS 17+）が書く
                                          └─ modules/apple-companion（WCSession の受け手）が書く ← Watch の transferUserInfo
        └─ applyWatchOps(state, ops, access) → 保存 → 射影を書き直す
```

- **iPhone が正本**（world-data §5-5・D-17）。ウィジェットと Watch は射影を読むだけで、変更は操作の記録として iPhone へ送る
- **iPhone の App Group は Watch の端末には届かない**（別の端末）。Watch アプリと Watch の文字盤の拡張は、**Watch の中で別の共有の場所**（同じ ID の App Group を Watch 側の bundle にも付ける：§8 H-AW03）を使う。Apple の見本も「受け取ったデータを共有の UserDefaults に置いて文字盤の timeline を再読み込み」の形（[S15]）

### 3-2. 射影の型（TypeScript の型の案）

置き場：`src/lib/proplus/apple-projection-core.ts`（新規・純粋関数・import は型と純粋な core だけ）。world-data §5-5 の `buildWidgetSnapshot` の**形を広げる**（版 1 のまま。world-data §5-5 は形の細部を本書に委ねる（D-27）。§9 #1・#2 は解消）。

```ts
// 共通の外枠（ウィジェット・Watch の両方）
export const PROJECTION_VERSION = 1;
export type ProjectionLocked = 'none' | 'not_proplus' | 'expired_view_only' | 'hidden';
export type ProjectionEnvelope = {
  version: 1;
  generatedAt: string;            // UTC ISO 8601
  validUntil: string | null;      // UTC ISO。この時刻を過ぎたら受け手は locked として扱う（§3-4）。locked の時は null
  access: ProPlusAccess;          // 'hidden' | 'upsell' | 'read_only' | 'full'（proplus-access-core.ts:12）
  locked: boolean;                // access !== 'full'（INV-19）。full × ok は中身つき、full × empty は中身が空で locked: false の射影を書く、full で blocked・読み込み中は書き出さない（INV-23：§3-4）
  lockedReason: ProjectionLocked; // 案内の文を選ぶため（中身は出さない）
  lang: AppLanguage;              // 文字を作った言語（13言語のどれか。locked でも入力のまま。一覧に無い値は 'en'）
  variant: 'prod' | 'dev-isolated'; // 一覧に無い値は 'prod'（正式の scheme。dev へ流さない）
  links: DeepLinks;               // scheme まで含めた URL（§4-5。Swift 側で組み立てない）
  labels: Record<LabelKey, string>; // その時の言語で作った見出し・件数の文（§3-6）
};

export type DeepLinks = {
  camera: string; translate: string; history: string; calendar: string; plans: string;
  schedule: string; reminders: string; packing: string; shopping: string;
};

// 予定の1行（ウィジェット・Watch 共通）
export type ProjEvent = {
  id: string;
  title: string;                  // ≤80（EVENT_TITLE_MAX）。利用者の入力のまま
  startsAt: string;               // UTC ISO（localToDate で絶対時刻にした値。終日は旅行先のその日の 00:00）
  endsAt: string | null;
  allDay: boolean;
  timeText: string;               // 旅行先の時刻帯での表示（formatEventTime の結果。例 "09:30–11:00"）
  dateLocal: string;              // YYYY-MM-DD（旅行先）
  tz: string;                     // IANA
  link: string;                   // 予定（その日）を開く URL
};

export type ProjReminder = {
  id: string; title: string;       // ≤80
  fireAt: string | null;           // UTC ISO（鳴る時刻。無効なら null）
  timeText: string | null;
  done: boolean;
  eventId: string | null;
};

export type ProjListItem = {
  id: string; title: string;       // ≤80
  listKind: 'packing' | 'shopping';
  checked: boolean;
  category: string | null;         // 持ち物は固定のキーを JS が訳した文字。買い物は自由な文字（≤30）
  phase: 'before_departure' | 'before_return' | null;
  tripId: number | null;           // 買い物の日常のリストは null
};

// ウィジェット用（App Group のファイル widget-snapshot-v1.json）
export type WidgetSnapshotV1 = ProjectionEnvelope & {
  kind: 'widget';
  quickLaunch: true;               // A は全プラン
  trip: { id: number; name: string } | null;   // locked の時は null
  today: { dateLocal: string; tz: string } | null;
  events: ProjEvent[];             // 今日と次の予定。最大 WIDGET_MAX_EVENTS（10）
  reminders: ProjReminder[];       // 今日の未完了。最大 10
  packing: { items: ProjListItem[]; total: number; unchecked: number };   // 未チェックを先に最大 10
  shopping: { items: ProjListItem[]; total: number; unchecked: number };  // 同上（旅行の分＋日常の分）
  timelineHints: string[];         // UTC ISO。ウィジェットが entry を置く時刻（予定の開始・日付の変わり目・validUntil）最大 24。多い時は予定を早い方から残し、日付の変わり目と validUntil は必ず残す
  laterReminderAt: string | null;  // 作った日より後で最初に鳴るリマインダーの時刻（validUntil を含む日の終わりまで）。無い・locked は null
  trimmed: TrimmedKinds;           // 大きさの上限で削った種類。events は件数の上限で落ちた時も true（下の注）。upcoming は作った時刻より後に始まる予定が載っていない時 true。locked は全部 false
};

export type TrimmedKinds = { events: boolean; reminders: boolean; packing: boolean; shopping: boolean };

// Watch 用（WCSession の applicationContext に JSON の文字列1つで入れる）
export type WatchContextV1 = ProjectionEnvelope & {
  kind: 'watch';
  trip: { id: number; name: string; startDate: string | null; endDate: string | null } | null;
  days: { dateLocal: string; label: string }[];         // 日付切り替えの一覧。「旅行の期間の日 ∪ 期間の外で予定のある日」のうち、今日以降を先に最大 60 日（昇順・重複なし・**連続とは限らない**。§3-4「日付の窓」）
  events: (ProjEvent & { placeName: string | null; memo: string; reminderIds: string[] })[]; // 窓の中の生きている予定。memo は先頭 300 文字
  reminders: ProjReminder[];       // 有効なもの（今日以降と今日完了したもの）最大 100。eventId はこの射影に載っている予定を指す時だけ（無ければ null）
  packing: ProjListItem[];         // 旅行の持ち物（最大 300）
  shopping: ProjListItem[];        // 旅行の買い物＋日常の買い物（最大 300）
  ack: { opId: string; result: 'applied' | 'stale' | 'rejected_locked' | 'missing' }[]; // 直近 100 件。opId は長さ 1〜64・英数字と _ . : - だけ（形の合わない物は入れない）
  totals: WatchTotals | null;      // 種類ごとの全件数（件数の上限・大きさの削りの前の数。削っても残る欄）。locked の時は null（件数も Pro+ の中身）
  trimmed: TrimmedKinds & { memo: boolean }; // 大きさの上限で削った種類（events は件数の上限も・upcoming はウィジェットと同じで、日付の窓の外も数える）。memo は予定のメモを 100 文字へ縮めたか
};

export type WatchTotals = {
  events: number;                  // 窓の中の生きている予定の数
  reminders: number;               // 有効なリマインダーの数
  packing: { total: number; unchecked: number };
  shopping: { total: number; unchecked: number };
};
```

- **`eventId` の読み方（検品 小-3・注）**：`reminders[].eventId` は、**この射影に載っている予定を指す時だけ**入る。指す予定が載っていない（ウィジェットは載せた 10 件に無い・Watch は窓や大きさの削りで落ちた）時は `null`。Swift は「`eventId` が null ＝予定に紐づかないリマインダー」とは読まない（「紐づく予定は、この射影には無い」の場合がある）
- **`labels` の鍵の名前（検品 小-8・注）**：`full` の射影で `labels` の関数が投げる・表に無い・空の時、その文は**鍵の名前**（例 `watch.today`）になる。利用者に鍵の名前が見えるが、前の射影を残す案より中身の更新を優先している。**書くか、前の射影を残すか（`write: false`）は Human が決める**（H-X38 ⑬）
- **「空」と「削られた」を見分ける**（検品 中-1）：`packing` が 0 件でも、`totals.packing.total` が 0 より大きく `trimmed.packing` が `true` なら「削られた」で、利用者に「一部だけ表示」と出す（`labels['trimmed.partial']` は文。`trimmed` は機械が読む欄）。`trimmed.X` は**大きさの上限で削った時**に `true`（リマインダー100・リスト300の件数の上限で切れた分は `totals` と配列の長さを比べる）。**`trimmed.events` だけは件数の上限で予定が落ちた時も `true`**（第2.11版。受け手が後の日の一覧を「全部」と言えるかを決めるため）：ウィジェット（10件）は `validUntil` を含む日（`today.tz`）の終わりより前に始まる予定が落ちた時、Watch（200件）は1件でも落ちた時。その時は `labels` にも「一部だけ表示」を入れる。`totals` の `unchecked` は未チェックの全件数（`labels['list.packing.unchecked']`・`labels['list.shopping.unchecked']` の数もこれ。持ち物と買い物で別々の数）

- **入れないもの**（最小限）：金額・レート・記録（`conversion_history`）・写真・添付・位置の座標・メモ（旅行メモ PP-04）・AI の内容・利用者 ID。予定のメモ（`memo`）は Watch にだけ 300 文字まで（PP-14-A「メモ」）。場所は名前だけ（座標を送らない）
- `locked` の時は `trip`・`events`・`reminders`・`packing`・`shopping`・`days` を**空**にし、`totals` は `null`・`trimmed` は全部 `false` にする（INV-19。題名も件数も残さない）。`labels` は案内の文だけ・`links` は残す（プランの画面へ行ける）。**locked の射影を作る道は、どんな入力でも例外を投げない**（`labels` が投げる・`null`・`now` が不正・`lang`/`variant` が一覧に無い・入力そのものが壊れている、のどれでも locked の形を返す）。呼び手が例外を握りつぶして、前の `full` の射影が外に残る事を防ぐ。`full` で入力の形が不正（`now` が不正・`state` が壊れている・`loadStatus` が読めない）な時は例外にせず `write: false`（前の射影を残す）
- **書き出す・書き出さないの条件は world-data §5-3（表）・§5-5 が正本**：`access !== 'full'` なら読み込みの状態に依らず `locked` の射影を書く。`access === 'full'` で読み込みが `ok` の時だけ中身を書く。`access === 'full'` で読み込みが `ok` でない（`blocked`・`empty`・読み込み中）時は**書き出さず前の射影を残す**（INV-23。空の状態で上書きしない）。前の射影は `validUntil` で期限が切れる（§3-4）

### 3-3. 例（JSON）

ウィジェット（Pro+・契約中）：

```json
{
  "version": 1, "kind": "widget",
  "generatedAt": "2026-12-20T00:10:00.000Z", "validUntil": "2026-12-27T00:10:00.000Z",
  "access": "full", "locked": false, "lockedReason": "none",
  "lang": "ja", "variant": "prod",
  "links": {
    "camera": "travelratecameraapp://x/camera", "translate": "travelratecameraapp://x/translate",
    "history": "travelratecameraapp://x/history", "calendar": "travelratecameraapp://x/calendar",
    "plans": "travelratecameraapp://x/plans", "schedule": "travelratecameraapp://x/trip/schedule",
    "reminders": "travelratecameraapp://x/trip/reminders", "packing": "travelratecameraapp://x/trip/packing",
    "shopping": "travelratecameraapp://x/trip/shopping"
  },
  "labels": { "quick.camera": "カメラ", "quick.translate": "翻訳", "quick.history": "履歴", "quick.calendar": "カレンダー",
              "list.packing": "持ち物リスト", "list.shopping": "買い物リスト",
              "list.packing.unchecked": "未チェック 3", "list.shopping.unchecked": "未チェック 5",
              "today.title": "今日の確認", "today.next": "次の予定", "empty.events": "今日の予定はありません" },
  "quickLaunch": true,
  "trip": { "id": 12, "name": "パリ 2026冬" },
  "today": { "dateLocal": "2026-12-20", "tz": "Europe/Paris" },
  "events": [
    { "id": "e1", "title": "ルーブル美術館", "startsAt": "2026-12-20T08:30:00.000Z", "endsAt": "2026-12-20T11:00:00.000Z",
      "allDay": false, "timeText": "09:30–12:00", "dateLocal": "2026-12-20", "tz": "Europe/Paris",
      "link": "travelratecameraapp://x/trip/schedule?date=2026-12-20&event=e1" }
  ],
  "reminders": [ { "id": "r1", "title": "集合 ホテルのロビー", "fireAt": "2026-12-20T07:45:00.000Z", "timeText": "08:45", "done": false, "eventId": "e1" } ],
  "packing": { "items": [ { "id": "p1", "title": "充電器", "listKind": "packing", "checked": false, "category": "電子機器", "phase": "before_return", "tripId": 12 } ], "total": 18, "unchecked": 3 },
  "shopping": { "items": [], "total": 0, "unchecked": 0 },
  "laterReminderAt": null, "timelineHints": [ "2026-12-20T08:30:00.000Z", "2026-12-20T23:00:00.000Z", "2026-12-27T00:10:00.000Z" ],
  "trimmed": { "events": false, "reminders": false, "packing": false, "shopping": false, "upcoming": false }
}
```

Watch の context で新しい欄だけ（持ち物と買い物が大きさの上限で削られた時。ほかの欄は省く）：

```json
{ "kind": "watch", "packing": [ "…250件…" ], "shopping": [ "…250件…" ],
  "totals": { "events": 100, "reminders": 50, "packing": { "total": 300, "unchecked": 300 }, "shopping": { "total": 300, "unchecked": 300 } },
  "trimmed": { "events": false, "reminders": false, "packing": true, "shopping": true, "memo": false, "upcoming": false },
  "labels": { "trimmed.partial": "一部だけ表示" } }
```

ウィジェット（Pro+ の失効の後・データあり）：

```json
{
  "version": 1, "kind": "widget", "generatedAt": "2027-01-05T03:00:00.000Z", "validUntil": null,
  "access": "read_only", "locked": true, "lockedReason": "expired_view_only",
  "lang": "en", "variant": "prod",
  "links": { "camera": "travelratecameraapp://x/camera", "translate": "travelratecameraapp://x/translate",
             "history": "travelratecameraapp://x/history", "calendar": "travelratecameraapp://x/calendar",
             "plans": "travelratecameraapp://x/plans", "schedule": "travelratecameraapp://x/trip/schedule",
             "reminders": "travelratecameraapp://x/trip/reminders", "packing": "travelratecameraapp://x/trip/packing",
             "shopping": "travelratecameraapp://x/trip/shopping" },
  "labels": { "quick.camera": "Camera", "quick.translate": "Translate", "quick.history": "Records", "quick.calendar": "Calendar",
              "locked.expired": "Open the app to view your Pro+ data" },
  "quickLaunch": true, "trip": null, "today": null, "events": [], "reminders": [],
  "packing": { "items": [], "total": 0, "unchecked": 0 }, "shopping": { "items": [], "total": 0, "unchecked": 0 },
  "laterReminderAt": null, "timelineHints": [], "trimmed": { "events": false, "reminders": false, "packing": false, "shopping": false, "upcoming": false }
}
```

Watch からの操作（world-data §5-5 の `WatchOp` の形のまま。`kind` は `check_list_item`・`uncheck_list_item`・`complete_reminder`・`uncomplete_reminder` の4つ。`transferUserInfo` の辞書に JSON の文字列で入れる）：

```json
{ "opId": "8f1c…", "kind": "check_list_item", "targetId": "p1", "at": "2026-12-20T09:02:11.000Z", "deviceId": "watch-3b2e…" }
{ "opId": "c47a…", "kind": "uncomplete_reminder", "targetId": "r1", "at": "2026-12-20T09:05:40.000Z", "deviceId": "watch-3b2e…" }
```

（2026-12-24 に追加）Watch は、`ack` の来ていない操作を**古い順に 100 件まで**しか送らない（§3-7）。ウィジェットの `ops/` の操作も `ack` の 100 件の枠を使う。

### 3-4. 版・有効期限・大きさ・書く契機

**版**：`version: 1`。受け手（Swift）は `version > 1` を読まず「iPhone のアプリを更新してください」の固定の文を出す（world-data の `newer_version` と同じ考え）。版を上げるのは欄の意味を変える時だけ。欄を足すだけなら版 1 のまま（受け手は知らない欄を無視する）。

**有効期限 `validUntil`（PP-13「古いキャッシュから情報が漏れない」）**：失効の後に iPhone のアプリが開かれないと、射影は `full` のまま残る。そこで
- `validUntil` は、権利の期限 `E`（RevenueCat の `expirationDate`：`useProPlanDetails()`・`src/hooks/use-purchases.ts:374`）が**今より後の時だけ** `min(E, generatedAt + PROJECTION_MAX_AGE_DAYS)`、それ以外（期限が無い・DEV の切り替え・取れない・**権利が有効なのに期限が過去**）は `generatedAt + PROJECTION_MAX_AGE_DAYS`。`access` が `full` かどうかは権利の有無（`getProPlusAccess`）だけで決め、期限の時刻では決めない（PP-13「契約中は使える」）
  - 理由：請求の再試行・猶予期間の間は権利が有効のまま期限の値が動く。RevenueCat の文書は「Grace periods will extend expiration dates」と書き、一方で「Until then, RevenueCat reflects the store's last known expiration」（店から猶予の報告が届くまでは前の期限のまま）とも書く（[S21]）。期限が過去の値で届いても、契約中の人のウィジェットと Watch を locked にしない。猶予中の `expirationDate` の実際の値は Sandbox で**未確認**
- `PROJECTION_MAX_AGE_DAYS` は **7**（案。値は `src/config/` の1か所。H-AW11）
- ウィジェットは `validUntil` の時刻に timeline の entry を置き、そこから先は locked の表示にする（再読み込みの予算を使わない：timeline の先の entry）。Watch と文字盤も同じ時刻で locked にし、Watch は控えの中身を消す（§5-6）
- 代償：契約中でも、7日アプリを開かないとウィジェット・Watch が案内の表示になる（開けば戻る）。自動更新の購読は期限の後に更新されても、アプリを開くまで分からないため
- 権利の取り消し（返金など）が7日の間に起きても、最長7日は前の内容が出る（限界。§9-4）

**大きさの上限**：ウィジェットの射影 32KB・Watch の context 128KB（UTF-8 の JSON の長さ）。Apple の文書で applicationContext の上限を確かめられなかった（**未確認**）ので、自前の上限を置き、node のテストで検査する。超える時は、**収まった所で止めて**次の順で削る（実装の `fitToLimit`。各段の後で収まるかを確かめる）。

| 段 | 削る内容 | 対象 |
|---|---|---|
| 1 | `memo` を 300 → 100 文字へ（`trimmed.memo`） | Watch だけ |
| 2 | 今日より前の予定 | 両方 |
| 3 | 完了したリマインダー | 両方 |
| 4 | チェック済みの項目（未チェックは残す） | 両方 |
| 5（最後の手段） | **持ち物と買い物を同じ割合で**減らす（未チェックを先に残す。1件ずつ余りを足せる所まで）→ それでも収まらない時は、両方を空にしてリマインダーを新しい方から減らす → 予定を新しい方から減らす | 両方 |

- 段 5 の割合：長い方の件数を基準に `残す件数 = ceil(件数 × p / 基準)` とし、収まる最大の `p` を二分探索で決め、余りは持ち物・買い物の順に1件ずつ足す。**両方が空になっても収まらない時は、片方だけを残さず**次の段（リマインダー）へ進む。`reminders`・`events` の段は新しい方（後ろ）から削り、収まる最大の件数で止める
- 削った種類は `trimmed`（機械が読む欄）に出る。削った時は `labels` に「一部だけ表示」（`trimmed.partial`）の文を入れる。削らず、予定が件数の上限で落ちてもいない時は、`trimmed` が全部 `false`・この文は無い。`totals`（Watch）は削る前の全件数なので、「0 件」と「削られて 0 件」を見分けられる
- 「一部だけ表示」の文（`labels['trimmed.partial']`）を画面のどこで・いつ出すかは AW-07 で決める（件数の上限で予定が落ちただけの時も文は入る）
- **文字（第2.11版）**：射影に入れる文字の半端なサロゲート（対にならない片方）は U+FFFD にする（残すと受け手の JSON の読み取りが射影の全体を失敗にする）
- **受け手の期限の見方（第2.11版）**：`validUntil` までの残りが上限（7日）と1時間を越える時は、端末の時計が戻されたとみて期限切れにする
- 全部削っても上限に収まらない時は書かない（`too_large`・前の射影を残す）

**現実の件数での大きさ（検品 中-1・未確定。値は Human が決める＝H-AW11。表の数は見本〈題名・メモ・id の長さ〉に依る：検品者の見本では上限いっぱい〈200／300／300／100〉で予定 183 件・100／300／300／50 で持ち物 173・買い物 172 だった）**：件数の上限（予定200・リマインダー100・持ち物300・買い物300）と 128KB は両立しない。検品の測定（題名 36 文字相当の id・メモ 300 文字の予定を含む）：

| 件数（予定／持ち物／買い物／リマインダー） | 削らない時の大きさ | 実装（第2.2版）の結果 |
|---|---|---|
| 60／300／300／20 | 約 138KB | 持ち物・買い物を同じ割合で減らして 128KB に収める（予定・リマインダーはそのまま） |
| 100／300／300／50 | 128KB 超 | 持ち物 210・買い物 209 ほど（同じ割合）。予定・リマインダーはそのまま |
| 200／300／300／100 | 128KB を大きく超える | リストとリマインダーを空にして予定を 199 件まで減らす（約 128KB） |

- **Human が決める点**：①件数の上限の数（今は予定200・リマインダー100・リスト300。表の最後の行のように、上限どおりに満たすと 128KB を超えて予定まで削られる）②最後の手段の順（今は「リスト → リマインダー → 予定」の順に減らす。上限いっぱいでは予定がリストより先に残る）③リストを減らした時の見せ方（`totals` と `trimmed` を使った「一部だけ表示」で足りるか）。実装の値は `src/config/apple-companion.ts` の1か所で、確定した値ではない（**候補**）

**Watch の日付の窓（検品 中-2・AW-01d 中-1 で集合に改め、AW-01e 新-2 で候補に今日の予定の日を足した）**：`days` と `events` は、**「旅行の期間の日 ∪ 期間の外に予定のある日」の集合**のうち、今日以降を先に最大 60 日、足りない分を今日より前の新しい方から足した物（最大 60 日。`APPLE_COMPANION.watchMaxDays`）。60 日を超える旅行で今日の予定が消えないようにしつつ、期間の外の予定（出発前の準備・帰国後の予定。アプリは期間の外の予定を警告だけで保存できる〈`trip-events-core.ts`〉）も出す。
- **`days` は連続とは限らない**（AW-01d 中-1）：期間の外の予定の日だけが、期間の日の間を飛び越えて入る。受け手（Swift）は `days` が連続した日だと前提せず、日付の切り替えは `days` の並びのとおりに出す（隣の日が +1 日とは限らない）。昇順・重複なしは保証する。
- 期間（開始・終了）がある時：集合は「期間の日」と「期間の外で予定のある日」の和。今日以降を先に取る（期間の中では今日から。今日が期間の前なら期間の最初から）。足りない分は、期間の中の今日より前〈終わった旅行なら終わりの日から遡って〉と期間の外の今日より前の予定の日から、新しい方（今日に近い方）を足す。途中の長い旅行は従来どおり「今日から先 60 日」。**遠い1件の予定（年を間違えた予定・半年先の予定）が窓を引き伸ばさない**（再現：R1 出発前日 12-10 の準備予定つき 3/1〜3/7 の旅行 → 8 日・R2 終わった旅行と半年先の予定 → 12 日・R3 5 日の旅行と年違いの予定 → 6 日）。`trip.startDate`・`endDate` は旅行の期間のまま。
- 期間が無い時：予定のある日（重複なし）のうち今日以降の先頭 60 日、足りない分を今日より前の新しい方から足す。予定の日だけが 60 日を超える時も、今日に近い方が残る
- 今日が `days` に入るのは、今日が期間の中、今日に予定がある時（予定の日付が今日）、または**足す日が今日になる時**（下の「今日の予定を窓から押し出さない」：予定の日付が今日より前で窓に残らず、開始が今日の始まり以降で、端末の日付が今日の予定がある時）。**端末の日付が明日になる予定**（例：端末 Kiritimati の今日 12-20 14:00 に、Etc/GMT+12 の 12-19 23:00 ＝ 端末 12-21 01:00）で足されるのは**明日**で、今日は入らない。どれでもない時（期間の前後で今日に予定が無い時）は今日を足さない（そのときの Watch の扱いは下の「今日が `days` に無い時」）。窓は空にならない（期間も予定も無い時を除く）。
- **今日の予定を窓から押し出さない（AW-01e 新-2・AW-01f 小〜中-1 で足す条件を絞った。決め方は Human が変えられる：H-X38）**：まず**予定の日付（`dateLocal`）だけで窓を一度求める**。そのうえで、「予定の日付が今日より前で、開始が今日の始まり以降（ウィジェットが「今日の予定」「次の予定」に出す）で、**予定の日付がその窓に無い**」予定の**端末の日付**を候補に足して、窓を求め直す。**求め直した窓でも同じ確かめを繰り返す**（足すと窓が変わり、別の予定の予定の日付の日が押し出されて、その予定が窓から消える事があるため：AW-01g A）。足す日は今日と明日の 2 つだけなので、新しく足す日が出るのは最大 2 回で、そこで止まる（2 日とも足した後は、条件の予定の端末の日付は必ず足した日のどれかで、足した日は窓の先頭に入る）。予定の日付が窓に残る予定には足さない：予定は新-1 の規則で予定の日付の日に並ぶので、足した日が空の日になり、窓に空きが無ければ古い日（その日の予定を含む）を押し出すため（AW-01e の足し方〈予定の日付が窓に残る予定にも足す〉の不具合。検品者の乱択 1,500 件のうち日を足した 341 件中 118 件で足した日が空になり、32 件で過去の日を 1〜2 日押し出した）。足した日には、足す理由になった予定が必ず並ぶ（空の日にならない）。
  - **再現 1（前の版）**：端末 Tokyo・今 12-20 12:00・旅行 12-22〜3/31・予定「12-19 22:00 America/Los_Angeles」（＝ Tokyo 12-20 15:00）。ウィジェットはこの予定を「今日の予定」の先頭に出すが、予定の日付 12-19 は窓（12-22〜2/19 の 60 日）に無く、今日（期間の外）も候補に無いので、足さないと Watch に出ない（`38248db` では無し・`de17ecb` では入っていた形）。足すと 12-20 が先頭に入る（`days` は 12-20・12-22〜2/18 の 60 日。予定は 12-20 の日に並ぶ）。
  - **再現 2（AW-01e の足し方の不具合）**：端末 Tokyo・今 12-20 12:00・終わった旅行 10-01〜12-15・予定 12-19 22:00 America/Los_Angeles と 10-18 10:00 Tokyo。予定の日付 12-19 は窓に残る（`days` は 10-18〜12-15 と 12-19 の 60 日）ので、何も足さない。AW-01e の形では 12-20 が足されて空の日になり、10-18 が押し出されて、その日の予定が Watch から消えた。
  - **再現 3（AW-01f の不具合）**：端末 Pacific/Kiritimati・今 12-20 14:30Z（今日 12-21）・旅行 12-23〜2027-02-19（59 日）・予定 X 12-19 23:30 と Y 12-20 23:30（どちらも Pacific/Pago_Pago。端末の日付は 12-21 と 12-22）。一度目の窓は 12-20・12-23〜2/19（過去の日は新しい方の 12-20 だけが入る）で、X の予定の日付 12-19 が窓に無いので 12-21 を足すと、今日以降が 60 日になって 12-20 が押し出され、Y の予定の日付も端末の日付も窓に無くなる（ウィジェットは Y を出す）。求め直した窓で確かめ直して 12-22 も足すと、`days` は 12-21・12-22・12-23〜2/18（2/19 が押し出される）で、X・Y が Watch に在る。
  - **足す日は今日か明日だけ**（予定の日付が今日より前で開始が今日の始まり以降なら、端末の日付は今日か明日。時刻帯の差が最大 26 時間〈UTC-12〜UTC+14〉のため）。足す日は最大 **2 日**（今日と明日の両方）で、押し出されるのは、今日以降の日が 60 日いっぱいなら窓の**一番遠い日**、そうでなければ**過去の一番古い日**（どちらも最大 2 日。過去の日が押し出される時は、その日の予定が Watch から消える事があるが、足した日の予定〈ウィジェットが今日の予定として出す物〉は残る）。例：端末 Pacific/Kiritimati・今 12-20 14:30Z（今日 12-21）・旅行 12-24〜2027-04-01・予定 12-20 23:00 と 12-19 23:00（どちらも Pacific/Pago_Pago。端末の日付は 12-22 と 12-21）では、12-21 と 12-22 が足され、`days` は 12-21・12-22・12-24〜2/19 で、2/20・2/21 が押し出される。
  - 予定の日付が今日以降の予定の端末の日付は足さない（予定の日付が今日以降で窓に残らないのは、窓の先の予定の時だけ。その端末の日付は窓の外か窓の端の隣で、足しても窓の端の日を別の日に入れ替えるだけになる）。試験で固定：予定の日付が今日ちょうど・端末の日付が明日・窓が 60 日いっぱいで、明日を足さない。
  - 決め方を変える（足さない〈ウィジェットの今日の予定が Watch に無い事がある〉・窓を 61 日以上にして足した日の分を押し出さない・予定の日付が窓に残る予定にも足す〈AW-01e の形〉など）かは Human が決める（H-X38）。
- **窓に入れる予定の決め方（検品 小-1）**：予定の日付（`dateLocal`＝予定の時刻帯の日付）が窓の中、**または、その予定の開始の時刻の「この端末の時刻帯での日付」が窓の中**なら入れる。ウィジェットは「開始の時刻が今日の始まり以降」で今日・次の予定を決める（端末の日付）ので、別の時刻帯で入れた予定〈今日が Tokyo の 12-21・LA 時間 12-20 20:00 の便〉も Watch に入る。大きさで削る段の「今日より前の予定」・予定が 200 件を超える時の「今日以降を先に」も同じ決め方（開始の時刻が今日の始まり以降か。今日の始まりちょうどは「今日以降」・今の時刻では決めない）
- **例外の規則（AW-01d 小-1・AW-01e 新-1 で書き直した）**：予定の `dateLocal` が `days` に無い事がある（期間の中でも、今日から先 60 日の外になる日など。別の時刻帯で入れた予定）。受け手（Swift）は予定を次の規則で日ごとに並べる：**`dateLocal` が `days` に在れば、その日。無い時だけ、`startsAt` を端末の時刻帯に直した日付の日**（窓に入れた条件がそうなので、`dateLocal` か端末の日付のどちらかは必ず `days` に在る）。**全部の予定を `startsAt` の端末の日付で並べてはいけない**：端末の日付が `days` に無い予定が在り、その予定がどの日にも出なくなる。例（端末 Tokyo・今日 12-20）：パリ旅行 3/1〜3/7 の最終日の夕食 3/7 20:00 Paris（端末の日付は 3/8・`days` は 3/1〜3/7）／期間の外の予定 1/15 19:00 America/Los_Angeles（端末の日付は 1/16・`days` に在るのは 1/15）。検品者の乱択では、Watch に入った予定の約 6.5% が、この形で端末の日付が `days` に無かった。試験：Watch の全部の予定で、`dateLocal` か端末の日付のどちらかが `days` に在り、上の規則で必ずどれかの日に並ぶ（格子 2,208 件と乱択〈AW-01e：480 件・予定 1,207 件〉で反例 0。範囲は試験の入力の範囲）。
- **今日が `days` に無い時の Watch の扱い（AW-01e 新-3。案：Human の確認が要る：H-X38）**：今日を足さない場合（期間の前後で、今日に予定が無い時）に、日付の切り替えで**最初に開く日**と、「今日」のページが何を出すかを決める必要がある。案：①最初に開く日＝今日が `days` に在れば今日、無ければ今日より後の最初の日、それも無ければ最後の日 ②「今日」のページ（ページ 1）は、`startsAt` の端末の日付が今日の予定を出す（ウィジェットの「今日の予定」と同じ決め方）。この判断を Swift（AW-04 以降）に任せ、JS の射影は `days`（昇順・重複なし・連続とは限らない）と予定を渡すだけにする案（判断の関数を JS に持たない案。決めるのは Human：H-X38）。**ページ 1（端末の日付）とページ 2 の日ごとの並び（`dateLocal` 優先）は、別の時刻帯の予定で食い違う事がある**（例：端末 Tokyo・今日 12-20・LA の 12-19 22:00 の便は、ページ 1 では「今日」の予定・ページ 2 では 12-19 が `days` に在れば 12-19 の日）。どちらを正とするかも Human が決める（H-X38）。試作 `wp-days` に、今日が一覧に無い見本を別の種類（`gap`：旅行 3/1〜3/7 と出発前の予定の日 12-10。今日 12-20 の予定は 0 件）として足し、最初に開く日に ▶ を付けた（`design/pp12-16-preview/index.html`。コードで起き得る状態：今日が期間の外で、今日に予定が無い時）。
- 代償：Watch は、窓より先（60 日より後）の予定を持たない（次の予定が 60 日より先の時は出ない）。窓の中では、ウィジェットにある「今日の予定」「次の予定」は Watch にもある（予定の端末の日付が今日〜窓の最後の日の物。試験で固定：期間 × 予定の日・時刻 × 今日の位置 × 時刻帯の格子〈2,208 件〉と、窓が 60 日いっぱいになる旅行を含む乱択〈AW-01e：480 件〉）。ウィジェットの規則は変えていない。窓の格子の試験では、**以前の窓（`38248db`）で見えていた予定の 162 件が 60 日の上限で落ちる**（60 日いっぱいの旅行に期間の外の予定が続く時。今日に近い方を残す）
- 大きさとの釣り合い：窓を集合にしても、件数の表（60／300／300／20 → 持ち物・予定とも 279／279）は悪くならない（試験で固定）

**書く契機**（どれも iPhone のアプリが前面にある時に起きる）：
1. Pro+ のデータの保存の後（store の `apply` が成功した後。1秒の debounce）
2. アクセスの変化（購入・復元・失効の検出・DEV の切り替え・PX-06 の削除）
3. 起動・前面への復帰（日付が変わっていれば作り直す）
4. アプリの言語の変更・使用中の旅行の切り替え
5. `drainOps` で操作を反映した後
- どの契機でも、書き出すかどうかは §3-2 の条件（world-data §5-3・§5-5・INV-23）に従う（実装の `projectionWriteMode(access, loadStatus)`：`full` × `ok` は中身つき・**`full` × `empty` は中身が空で `locked: false` の射影を書く**〈利用者がデータを消した後・まだ作っていない時に、前の射影の古い中身を残さない。`validUntil` は `ok` の時と同じ決め方。`empty` は「v1・v2 の本体と `.tmp`・`.bak` が全部無い」か「PX-06 の直後」だけで、読み込みの失敗は必ず `blocked`〉・`full` で `blocked`・読み込み中は書かない〈前の射影を残す〉・`full` でなければ `locked`）
- PX-06 の後の射影も、いつも `locked` ではなく同じ規則に従う（データが無くなった後、アクセスが `full` なら空で `locked: false`、それ以外は `locked: true`）
- **中身が前と同じなら書かない・再読み込みを頼まない**（射影の JSON の内容から作った値で比べる。`generatedAt` は比べない）
- Apple の文書：アプリが前面にある時のウィジェットの再読み込みは予算に数えない（[S14]）。だから前面の時だけ頼めば予算を減らさない

**書き方**：`expo-file-system`（`package.json:14`）の `Paths.appleSharedContainers['<App Group ID>']` へ、`.tmp` に書いてから置き換える。App Group の entitlement が前提（[S5]）。Watch へは `modules/apple-companion` の `updateWatchContext(json)`。

**失効した時（閲覧のみ・消す）**：
- アクセスが `full` でなくなったら、locked の射影を**すぐ**書き、ウィジェットを再読み込み・Watch へ locked の context を送る。**データ（`proplus-v2.json`）は消さない・書き換えない**（INV-14）
- PX-06（Pro+ のデータを全部消す）：world-data §5-3 の PX-06 の手順 6（第2版でこの具体化を取り込んだ）のとおり、①`widget-snapshot-v1.json` を消して、上の規則（`projectionWriteMode`）に従う射影を書く〈データが無いので、アクセスが `full` なら空で `locked: false`、それ以外は `locked`〉 ②`ops/` の中を消す ③Watch へ中身の無い context（`trip: null`）を送り、Watch の控えを消させる ④kv の `proplus_watch_ops_v1` を消す。各手順は「無ければ何もしない」（途中で落ちた時の続きは world-data §5-3）
- 再契約：次の書く契機（購入・復元の後）で `full` の射影に戻る。データは消していないので元に戻る

**オフライン時の扱い（PP-13「オフライン時の扱いを設計する」）**：
- ウィジェットも Watch も**自分では通信しない**。表示は最後に受けた射影だけで決まる。アクセスは「アプリが最後に判定した `access`」と `validUntil` で決まり、通信が無くても `validUntil` を過ぎれば locked になる（通信の有無で権限が緩まない）
- iPhone のアプリの権利の判定（RevenueCat の `customerInfo`）がオフラインで最後の値のままの時は、射影もその値のまま（アプリの画面と同じ判定。ウィジェットだけ別の判定をしない）
- ウィジェットの App Intent（チェック）はオフラインでも App Group の `ops/` に書ける（端末の中だけの処理）。反映はアプリが次に前面に来た時
- Watch はオフライン（iPhone が近くに無い）でも、控えの閲覧とチェックができる（§3-7）

### 3-5. 操作の記録（ウィジェット・Watch → iPhone）と権限

- 型は world-data §5-5 の `WatchOp` のまま：`{ opId, kind: 'check_list_item' | 'uncheck_list_item' | 'complete_reminder' | 'uncomplete_reminder', targetId, at, deviceId }`（操作は4種類。種類と競合の規則の正本は world-data §5-5）。反映は world-data の `applyWatchOps(state, ops, access, now)`（W-12）。**取り込み（反映と `ops/` のファイルの削除）は `canDrainWatchOps(access, loadStatus)`＝アクセスが `full` で読み込みが `ok` の時だけ**（`empty`・`blocked`・読み込み中は動かさず、ファイルを消さない：空の状態へ当てると全部 `missing` で捨てられ、操作が失われるため）
- **`opId` の形の約束（検品 小-6）**：射影の `ack` に出せる `opId` は `^[A-Za-z0-9_.:-]{1,64}$`（`APPLE_COMPANION.ackOpIdPattern`）の形だけ。**この形の内**：UUID（`8f1c…` のハイフンつき）・`urn:uuid:<UUID>`・`watch-<UUID>`・ULID・base64url（`-` と `_`・パディングなし）。**この形の外**：`{UUID}`（波括弧）・65 文字以上・標準の base64（`+`・`/`・`=` を含む）・空白を含む物。**形の外の `opId` は `ack` に出ず、Watch の outbox に残り続ける**（Watch は未送信の一覧を `ack` に載った操作だけで捨てるため）。したがって **Watch の側は、形の内の id を作る**（iPhone の取り込みは形の外の `opId` も反映する。出ないのは `ack` だけ）。`ack` の入力は、後ろから `APPLE_COMPANION.watchAckScanMax`（1000）行までしか見ない（形の合わない行が続く巨大な配列を最後まで見ない）
- **受け手（ウィジェット・Watch）の検査**：射影が `locked` でなく、今が `validUntil` より前で、対象の id が射影にある時だけ操作を受ける。それ以外は操作を作らず「iPhone で開く」の行き先へ
- **iPhone の検査（必ずもう一度）**：`applyWatchOps` が `access !== 'full'` の時は全部捨てる（world-data §5-5）。受け手の検査だけを信じない（PP-13「操作の経路でも権限を守る」）
- **置き場**：App Group の `ops/` に1操作1ファイル（`<at>-<opId>.json`）。書くのはウィジェットの App Intent（iPhone の中）と `modules/apple-companion`（Watch から届いた時）。読むのは JS の `drainOps`（起動・前面復帰・ネイティブからの知らせ）。**反映して保存できた後で**ファイルを消す（保存に失敗したら残し、次に流す。`opId` の重複は world-data の kv `proplus_watch_ops_v1` で捨てる）
- `deviceId`：iPhone のウィジェットは App Group に1回作る `widget-<UUID>`、Watch は Watch の中に1回作る `watch-<UUID>`
- `ack`：反映の結果（`applied`・`stale`＝`min(op.at, now)` が対象の欄の時刻と同じか古い、または `op.at` の形が「`Z` か `±hh:mm` 付きの ISO 8601」でない〈iPhone の値が残る〉・`rejected_locked`・`missing`＝対象が無い/論理削除）を Watch の context に直近100件入れる。Watch は届いた ack で未反映の操作の一覧から外す（§3-7）

### 3-6. 言語と時刻の表記（13言語の辞書を Swift に二重に持たない）

| 文字の種類 | 作る所 | 方法 |
|---|---|---|
| 射影の中の見出し・件数・案内・日付の名前・時刻の文 | JS | 既存の `translate(dicts, language, key, params)`（`src/i18n/i18n-core.ts:177`）と `formatEventTime`（`trip-events-core.ts:238`）で、その時のアプリの言語の文字にして `labels`・`timeText` に入れる。キーの名前空間は world-data §8-1 の `proplus.widget.*`・`proplus.watch.*` |
| 利用者が入れた題名・メモ | ― | そのまま（訳さない） |
| ウィジェットのギャラリーの名前と説明・設定の項目名・射影がまだ無い時の文・Watch の同期の前の文・文字盤の placeholder・App Intent の名前 | ネイティブ（JS が動く前に出る） | **生成**：`scripts/apple/gen-strings.mjs` が `src/i18n/dict/*.ts` から target ごとに決めた鍵（`apple.*` と、`tabs.*`・`proplus.*`・`home.candidates.showMore` の一部。一覧は同じファイルの `TARGET_KEYS`）を読み、各 target の `Localizable.xcstrings` を作る。生成物は commit し、`npm test` が「全13言語にキーがある」「生成物が最新」を検査する。辞書の正本は `src/i18n/dict` だけ |
| 残り時間（「あと 25 分」） | Swift | `Text(timerInterval:)`・`Text(date, style: .relative)`（再読み込みなしで進む：[S14] の考え）。言語は `.environment(\.locale, Locale(identifier: lang))` で射影の `lang` に合わせる |

- ギャラリーの文は iOS の言語（端末・アプリ別の言語の設定）で選ばれ、射影の文はアプリの言語で作られる。アプリの中で言語を変えられる Build（今は開発用だけ：`canSwitchLanguageInApp`・`i18n-core.ts:216`）では、2つが違って見えることがある（§9 #12）
- `xcstrings` の言語の名前：`ja en ko zh-Hans zh-Hant th es fr de pt id vi it`（`app.config.js:16` の `IOS_APP_LANGUAGES` と同じ並び）。`pt` はブラジルの語彙（索引 H-X11 (1) の推奨と同じ）
- **射影の文と辞書のキーの対応（AW-03）**：射影の core が `labels` から引く鍵（`LABEL_KEYS` の23個）は、`src/lib/proplus/apple-labels-core.ts` の `LABEL_DICT_KEYS` で辞書のキーに1つずつ対応する。既にある文で足りる物は新しく作らず既存のキーを使う（`tabs.camera`・`tabs.translation`・`tabs.history`・`tabs.calendar`・`proplus.lists.packing.title`・`proplus.lists.shopping.title`・`proplus.reminders.empty.title`・`proplus.reminders.title`・`proplus.search.group.events`・`date.today`・`proplusPlans.badge.preparing`）。用語はアプリの今の文にそろえる（記録でなく「履歴」・「持ち物リスト」・「買い物リスト」：H-X38 ①）。試作で辞書に無いと分かった17文は、辞書の末尾の区切りへ13言語で足した：射影の `labels` に入る9文は `proplus.companion.*`（`todayTitle`・`nextEvent`・`emptyEvents`・`emptyPacking`・`emptyShopping`・`uncheckedCount`・`lockedUpsell`・`lockedExpired`・`partial`）、ネイティブが自分で出す8文は `apple.*`（`inMinutes`・`inHoursMinutes`・`noSnapshot`・`expired`・`newerVersion`・`tripPrep`・`lastSync`・`editInApp`）。関数 `buildAppleLabels(t)` は、辞書を引く関数 `t`（`translate` に辞書と言語を束縛した物）を受けて射影の `labels` に渡す入れ物を返す。locked の案内・見出し・空の文は引数なしで引く（固定の辞書の文だけ）。引数は件数（`list.packing.unchecked`・`list.shopping.unchecked`。どちらも辞書の `proplus.companion.uncheckedCount` を引く。**リストごとの件数**で、2つのリストの合計の鍵は置かない：試作のどの面も合計を出さない）だけで、0以上の整数に直す（`null`・`undefined`・数でない値・読むと投げる引数は 0）。locked の文には件数が入らない。まだどの画面からも呼ばない（つなぐのは AW-04）
- **文のきまり（AW-03）**：「今日の確認」（`proplus.companion.todayTitle`）は、どの言語でも「今日」（`date.today`）と同じ文にしない（英語は “Today at a glance”。“check” は米語で「勘定」の意味にもなる）。`apple.inMinutes`・`apple.inHoursMinutes` は差し込みの位置が言語ごとに違う（`{count}`・`{h}`・`{m}`）ので語順は辞書の文に任せる。数で語形が変わる書き方（単数・複数の別）は使わず、「n 件」を持つ `proplus.companion.uncheckedCount` も1つの文の中で済ませる（件数が1でも2でも文が成り立つ書き方）。locked の案内と見出しは固定の文だけ
- **字数の目安（案・AW-03）**：表示の幅（全角・ハングル・かな・漢字は2・そのほかは1・差し込みは2桁・`00:00` として数える）で、見出し・短い文は 24 以内、文は 32 以内、locked の案内（`lockedExpired`）は 40 以内。13言語の全部が守る事を `apple-labels-core.test.mjs` が確かめる。目安は案で、実機の幅で決める（UX-03・H-AW09）
- **幅の数え方の追記（AW-01d 小-4）**：タイ文字の結合記号（母音の上下の記号・声調記号：U+0E31・U+0E34〜U+0E3A・U+0E47〜U+0E4E）は**幅 0**に数える（字の上下に重なって幅を取らないため）。それ以外のタイ文字は 1。
- **残り時間の文の選び方（AW-01d 小-3）**：ネイティブ（Swift）は、予定の開始までの残りを**分に切り捨てて**次のとおり選ぶ。残りが 60 分未満 → `apple.inMinutes`（`{count}` は 1〜59。**0 分にはしない**：残りが 1 分未満でも `count: 1`〈始まっていれば「次の予定」に出さない〉）。60 分以上 → `apple.inHoursMinutes`（`{h}` は時間・`{m}` は 0〜59 の分）。**ちょうど「2 時間」の時は `m: 0` で「あと 2 時間 0 分」になる**。専用の文（`apple.inHours`）は**足さない**と決めた：文字の増えは小さく（13言語 × 1文・辞書の鍵が18になり固定の試験・幅の試験が増える）、読めば意味は取れるため。言い回しを整えたい時は H-X08 で決める。`{time}` を取る `apple.lastSync` は**時刻だけ**（例「12:30」）を入れる。日付は入れない（「最後の同期」が今日でない時の見せ方は実機の確認〈UX-03〉）。
- **文字を切る規則（AW-01d 小-5）**：題名・メモなどを上限の文字数で切る時（`clipChars`）は、絵文字の連なり・国旗・肌色・keycap・結合記号・ヴィラーマ（インド系の子音の結合）・ハングルの結合・タイ文字の母音記号などの**途中で切らず、手前の安全な所へ戻る**。末尾に `ZWJ` や片方だけの国旗を残さない。**1つの連なりが上限より長い時**（最初の字が「国旗の片方」や ZWJ で、手前へ戻り切って空になる時など）は、割って切るが、末尾の `ZWJ`・片方の国旗は、**落とせる物が無くなるまで繰り返して**落とす（国旗の片方を落とすと、その手前の ZWJ が末尾に出る事があるため：`clipChars('a\u200d🇯🇵', 3)` は `'a'`。AW-01e 新-4）。その結果、**上限が 1 以上でも空になる事がある**。空になるのは、**最初の字が ZWJ か国旗の片方で、先頭から続く ZWJ・国旗の字が上限を覆う時だけ**（普通の字で始まる入力が空になる形は無い。全列挙〈字 7 種・長さ 6 まで・1,075,181 回〉で、空になった出力は全部この形）。例：上限 1 で最初が国旗の字・ZWJ／上限 2 の「国旗の片方＋ZWJ」・「ZWJ 2 つ」。現実の入力で起きるのは「上限 1 で国旗で始まる」だけで、上限 1 を使う所は無い。検品者の測定では、実際の上限（30・80・100・120・300）で空になるのは、ZWJ が上限の数だけ先頭に並ぶ入力（悪意の入力・見えない字）だけだった。「上限 1 以上で空にならない」より「壊れた字を出さない」を優先すると決めた（試験で固定）。`Intl.Segmenter` は使わない：Hermes（React Native の JS エンジン）に無い、または端末で差があるため。代わりに結合の範囲の表を持ち、**確かめた範囲を端ごとに固定**している（範囲の両端は続き・1つ外は続きでない）。範囲はインド系・タイ・ラオ・アラビア・ヘブライ・ベンガル・タミルまで広げた。ここにない文字体系の結合は途中で切れる事がある（限界）。
- 13言語の文字切れ（UX-03）は Web の試作の格子（`#lang=`・ux01 §9 と同じ方式）で先に見て、実機で確かめる
- 日付が変わった後の表示と「ありません」と言える条件（第2.11・2.12版）は §4-3

### 3-7. Watch への送り方・iPhone が近くに無い時・競合の規則（PP-16）

| API | 向き | 使う物 | 理由（Apple の文書 [S16]） |
|---|---|---|---|
| `updateApplicationContext` | iPhone → Watch | `WatchContextV1`（全部） | 「現在の状態」を送る。前の未配達の分は上書きされる＝いつも最新の1つだけが届く |
| `transferUserInfo` | Watch → iPhone | 操作の記録（1件ずつ） | 配達が保証され、順に届く。iPhone のアプリが動いていない時も後で届く |
| `sendMessage` | 使わない（初回） | ― | 相手が「reachable」の時だけ。Watch から送ると iPhone のアプリを背景で起こす。即時性が要るのは iPhone の画面を開いている時だけで、その時は context の更新で足りる |
| `transferCurrentComplicationUserInfo` | 使わない | ― | 文字盤は Watch アプリが context を受けた時に timeline を再読み込みする（[S15] の見本の形） |

- **iPhone が近くに無い時**：Watch は最後に受けた context（Watch の中の控え）を見せ、「最終同期 12:34」を出す。チェック・完了は Watch の中ですぐ表示に反映し（楽観的）、操作を未送信の一覧（outbox）に入れて `transferUserInfo` に渡す。つながったら OS が届ける
- **iPhone の受け取り**：`modules/apple-companion` が `ExpoAppDelegateSubscriber`（[S18]）で起動の時に `WCSession` を有効化し、`didReceiveUserInfo` で操作を App Group の `ops/` に書く（JS が動いていなくても失われない）。JS が動いていれば知らせ、`drainOps` が反映する。iOS が Watch からの `transferUserInfo` で iPhone のアプリを背景で起こすか・その時に JS が動くかは**未確認**（動かなくても、次に前面に来た時に反映する）
- **競合の規則**（正本は world-data §5-5 の「競合の規則」・D-17。ここは要点の写し）：**iPhone が正本・操作の対象の欄ごとの時刻で後勝ち**
  - 比べる時刻：`check_list_item`・`uncheck_list_item` は `ListItem.checkChangedAt`、`complete_reminder`・`uncomplete_reminder` は `Reminder.doneChangedAt`。欄の時刻が無い行は `createdAt` と比べる
  - `min(op.at, now)` がその時刻より**新しい時だけ**反映する（欄の値と、欄の時刻 `= min(op.at, now)` を書く。`now` は iPhone が反映した時刻）。**同じか古い時は `stale`**（捨てる。iPhone の値が残る）。対象が無い・論理削除されている時は `missing`
  - **`at` の形は「`Z` か `±hh:mm` 付きの ISO 8601」だけ**（`2026-12-03T10:00:00Z`・`2026-12-03T19:00:00.000+09:00`。秒・小数は省いてよい）。時刻帯の無い文字列・日付だけ・暦に無い日付・文字列でない値は `stale`。送り手（Swift）は、時刻帯つきの ISO 8601 で `at` を作る
  - **未来の `at` は `now` で頭を押さえる**：比べる時刻も欄に書く時刻も `min(op.at, now)`。Watch の時計が進んでいても、欄の時刻が未来にならず、その後の正しい時計の操作が負け続けない（同じ回に未来の `at` が複数あると2件目以降は `stale`）
  - 同じ回に届いた複数の操作は `(at, deviceId, opId)` の順に並べてから1件ずつ当てる（届いた順に結果が依らない）。この3つが同じで中身が違う操作は、種類 → 対象の id の順に並べる（全順列で結果が1つに決まる）
  - iPhone の画面でチェック・完了を切り替えた時は欄の時刻も今の時刻にする。**題名・メモ・並び・分類など他の欄の変更は欄の時刻を変えない**（`updatedAt` だけ）。したがって iPhone で題名を直した後に届いた Watch のチェックは負けない
  - Watch は context を受けたら、その中の状態を正とし、outbox の操作のうち `ack` に出たものを外す。`ack` が `stale`・`missing`・`rejected_locked` の時は、表示を context の値に戻す（短い通知の文：「iPhone 側の変更を使いました」）
  - **中身が空の context（`full` × `empty`・`trip: null`）を受けても、Watch は outbox（未送信の一覧）を捨てない**。外すのは `ack` に出た操作だけ（`locked` の context で outbox を捨てるのは §5-6 のとおり、操作が反映されない時だけ）。`empty` の間は iPhone が操作を取り込まないので `ack` が返らず、outbox に残り、`ok` に戻った後で取り込まれる
  - **データが消えない**：操作は2つの欄（チェック・完了）を変えるだけで、項目を作る・消す操作は Watch に無い。負けた操作は捨てても元のデータは残る
- **送る数（2026-12-24 に追加）**：`ack` は直近 100 件で、outbox は 500 件まで持つ。Watch は **outbox の古い順の先頭 100 件（`APPLE_COMPANION.watchMaxAck`）だけ**を `transferUserInfo` に渡し、`ack` で消えた分だけ次を送る。送り直し（`takeResend`）は、起動の時・前面に戻った時・context を受けた時（`ack` を外した後）に呼び、同じ 100 件の枠の中で、OS の未配達の一覧に無い物を送る（未送信の物も含むので、この時は `takeUnsent` を続けて呼ばない。操作を足した時は `takeUnsent`）。`transferUserInfo` が失敗した操作は送り直す。outbox が 500 件で一杯の時は新しい操作を断る（古い物を黙って捨てない。案内の文が要る：H-AW17）
  - iPhone の側（`widget-bridge-runtime.ts`）：同じ `opId` は反映せず、控え（kv・500 件）の末尾へ移して `ack` を返し直す。したがって、同じ回にウィジェットの操作が混ざって `ack` から落ちた操作も、送り直しで戻る。届いたのに `ack` が来ない操作の送り直しは起動の時だけなので、それまで 100 件の枠がふさがり得る
  - 後の回に届いた古い操作は `stale`（届く順が変わっても値は同じ）。**時計が進んだ Watch（第2.11版で直した）**：同じ回に同じ欄を変えた操作は、`now` に切られて同時刻になっても元の `at` が後の方が勝ち、どちらも `applied`（iPhone で変えた値には、今までどおり `min(op.at, now)` が欄の時刻より新しい時だけ勝つ）。**限界**：後に押した操作が先の回に届き、前に押した操作が次の回に届いて、その `at` がまだ未来なら、前の操作が勝つ（`apple-watch-window.test.mjs` が固定）
- **時刻のずれ**：`at` は送り手の端末の時刻。Watch と iPhone の時刻は通常そろうが、ずれは検査できない（§9-4）

### 3-8. ウィジェットの更新を JS から頼む道

`modules/apple-companion`（Swift・iOS）の関数 `reloadWidgets(kinds?: string[])` が `WidgetCenter.shared.reloadTimelines(ofKind:)`（[S14]）を呼ぶ。kind は `TabirateQuickLaunch`・`TabirateMyList`・`TabirateToday`。A（クイック起動）は言語・プランが変わった時だけ、B・C は中身が変わった時。

```ts
// modules/apple-companion/index.ts（案。iOS でだけ動的に読み込む＝storekit-proof と同じ規律）
export type AppleCompanion = {
  reloadWidgets(kinds?: string[]): void;
  updateWatchContext(json: string): Promise<'sent' | 'no_watch' | 'not_installed' | 'inactive'>;
  pendingOpCount(): Promise<number>;            // ops/ の件数（JS の drain の契機）
  addListener(event: 'onOps', cb: () => void): { remove(): void }; // Watch から届いた時の知らせ（JS が動いている時だけ）。イベント名は JS の `APPLE_COMPANION_NATIVE.opsEvent`
  watchState(): Promise<{ paired: boolean; installed: boolean; reachable: boolean }>;
};
```

**AW-05〜AW-08 への約束**（AW-04 の独立検品）：

- `updateWatchContext` は reject しない・5 秒以内に返す（JS は 5 秒で待つのをやめる）・呼んだ順に処理する。`inactive` の時は最後の 1 件を持ち、接続の準備ができたら送る
- 操作は別の拡張子で書いてから `.json` へ改名する。5 つの欄は全部、文字列
- 置き換えの途中は本体が一瞬無くなる。ウィジェットは前の表示を保つ。**ただし保つのは前の表示の `validUntil` まで。次の読み直しでも本体が無ければ、題名などの中身を出さない**（locked を書けずに古い本体を消した時も、本体が無い形になるため）
- 普段の送り（削除の時以外）は、JS の側に待つ上限が無い。返さないと、同じ内容は送り直されない
- module 名・App Group・イベント名が JS と Swift で一致する事を見る試験を、Swift を足す単位で必ず作る（ずれると橋が null のまま静的な見張りを通る）
- Watch の context に時刻帯の欄が無い。JS の「今日」は旅行先、Swift の規則は端末の時刻帯で、出発前は食い違い得る（H-X38 と一緒に決める）

---

## 4. ウィジェット（PP-12）

### 4-1. 3種類の大きさと中身

| 種類（kind） | 大きさ | 表示 | タップ先（外の道：§4-5） |
|---|---|---|---|
| A クイック起動 `TabirateQuickLaunch` | systemSmall | 1つの行き先（既定：カメラ。設定で翻訳・記録・カレンダーへ変えられる・iOS 17+） | 選んだ行き先 |
| | systemMedium | 4つのボタン（カメラ・翻訳・記録・カレンダー） | 各ボタンの行き先（`Link`） |
| | accessoryCircular（ロック画面） | カメラのアイコン | `/x/camera` |
| B マイリスト `TabirateMyList` | systemSmall | 選んだリストの名前・未チェックの件数・上から3件の題名 | そのリスト |
| | systemMedium | 未チェックの上から5件（チェックの印つき） | 行ごとにそのリスト（`Link`）。iOS 17+ はチェックの印が App Intent（H-AW08） |
| | systemLarge | 未チェックの上から10件＋「ほか n 件」 | 同上 |
| | accessoryCircular | 未チェックの件数だけ（題名なし） | そのリスト |
| C 今日の確認 `TabirateToday` | systemSmall | 次の予定の時刻と題名・残り時間 | 予定（今日） |
| | systemMedium | 次の予定1件＋今日の未完了のリマインダー3件 | 予定・リマインダー |
| | systemLarge | 今日の予定（最大6）＋未完了のリマインダー（最大4）＋持ち物の未チェック件数（「旅行の準備」） | 各行 |
| | accessoryRectangular | 次の予定の時刻と残り時間・未完了の件数（**題名なし**） | 予定（今日） |
| | accessoryInline | 次の予定の時刻だけ | 予定（今日） |

- systemExtraLarge は iPad だけ（[S1]）。アプリは iPhone の縦向きなので作らない（設計）
- B の「表示する対象を利用者が選ぶ」（PP-12-B）：ウィジェットの設定（`AppIntentConfiguration`・iOS 17+）で「持ち物／買い物リスト／両方」と「今の旅行／日常の買い物リスト」を選ぶ。iOS 16.4〜16.x は「両方」で固定（設定の画面は iOS 17 の仕組み。iOS 16 の `IntentConfiguration` は SiriKit の定義ファイルが要るので作らない＝設計）
- systemSmall は行ごとのタップ先を持てず、ウィジェット全体で1つの行き先になる前提で設計した（Apple の文書の該当の文は**未確認**。実機で確かめる）

### 4-2. タップ先と行き先

- 行き先はすべて射影の `links`（JS が作った URL）を使い、Swift で URL を組み立てない
- 小さいサイズは `widgetURL`（[S12]。1つのウィジェットに1つ）、中・大は行ごとの `Link`

### 4-3. timeline の方針と予算

- Apple の文書：よく見られるウィジェットの1日の予算は「in der Regel 40 bis 70」回、entry は「mindestens etwa 5 Minuten」離す、アプリが前面にある時の再読み込み・App Intent の実行は予算に数えない（[S14]）
- 方針：
  1. 再読み込みは**アプリが前面の時に中身が変わった時だけ**頼む（§3-4）。前面の時は予算に数えない
  2. 時刻で変わる表示（次の予定・今日の日付・有効期限）は、射影の `timelineHints` の時刻に entry を並べて1回の timeline で済ませる（最大24個）。`policy` は `.after(最後の hint か、次の日付の変わり目)`
  3. 残り時間は `Text(timerInterval:)` で、entry を増やさない
  4. App Intent（チェック）の後は、（2026-12-24 に変更）overlay のファイル `widget-overlay-v1.json` は**作らない**。timeline を再読み込み（予算に数えない）し、拡張が **`ops/` に残っている `.json`（まだ反映していない操作。Watch から届いた物を含む）を射影の上に重ねて**表示する（`Logic` の `TabirateOps.pending`・`overlay`）
     - iPhone が `ops/` のファイルを消すのは、**保存と控え（kv）の後・射影の書き直しの前**（`drainOps` の後に `publish`）。消してから書き直すまでの間にウィジェットが読み直すと、一瞬だけ古い値に戻る。JS は書き直しの時に読み直しを頼むので、直る（消す順は変えない）
     - **取り込みが成功した回（`ops/` を消した回）は、射影が同じでも読み直しを 1 回頼む**（第2.11版。全部が `stale` の回でも、重ねた値が残らない）。頼むのは取り込みの中ではなく、次の書き直し（`publish`）の時
- 更新はリアルタイムではない（PP-13 の注記）：iPhone で変えた後、アプリが前面の間に反映される。背景での更新はしない（world-data D-12 と同じ考え）

**日付が変わった後の「今日」（第2.11版。アプリを開かない間）**：

- timeline には、`today.tz` の 0:00 を `validUntil` まで全部置く（暦で求める。86400 秒を足さない）
- 予定：射影を作った日（`today.dateLocal`）は載っている物を出す。後の日は、**その日の予定が全部載っていると言える時だけ**一覧を出す（`trimmed.events` が `false`、または、その日より後の日の予定が射影に在る：予定は開始の順に載る）
- リマインダー：`fireAt` がその日の物だけ。ウィジェットの射影は作った日の分しか持たない。後の日は、旅行が無い・後の分が無い（`laterReminderAt` が `null`）・次に鳴る日より前なら「ありません」、それ以後は `apple.expired`。旅行が無い時はどの日も空の一覧。`fireAt` の無い完了済み（Watch）は作った日にだけ出す
- 出せない日は「ありません」ではなく `apple.expired`（アプリを開いて最新に）。「次の予定」が無く `trimmed.upcoming` が `true` の時も同じ（落ちたのが過去の予定だけなら「ありません」）
- Watch の日ごとの予定：`trimmed.events` が `true` の時、空の日を「ありません」と言えるのは、その日より後の日の予定が context に在り、かつ、その日が作った日（`generatedAt`）より後か、その日より前の日の予定も在る時だけ（過去の予定は古い方から落ちるため。呼び手の決まり。AW-08）
- Watch の 60 日の窓の外にだけ次の予定が在る時（`trimmed.upcoming` は `true`・一覧に先の予定が無い）の出し方は、AW-08 で決める
- Watch の今日のリマインダー：一覧が空で、全部載っているとも後の分が在るとも言えない時は、作った日でも「ありません」と言わない（`apple.expired`）
- 中身を読む関数は、`full` の時だけ返る値（`TabirateVisible`）だけを受ける（`state` を見ずに中身を出せない形）
- 中身を出せない状態の案内の文は `lockedMessage` で取る（画面は読み取りの結果を自分で開かない）

### 4-4. プランごとの表示・空の状態

| 状態（射影） | A | B・C |
|---|---|---|
| `full`・データあり | 行き先 | 中身 |
| `full`・旅行・項目が無い | 行き先 | 空の文（「持ち物はまだありません」・「今日の予定はありません」）と「追加する」の行き先 |
| `upsell`（無料版・Pro・Pro+ のデータなし） | 行き先（各画面が今のプランの権限に従う） | 案内1行「Pro+ で使えます」と `/x/plans`。中身なし |
| `read_only`（失効・データあり） | 同上 | 「アプリで Pro+ のデータを見られます」と `/x/trip/...`（アプリの中で閲覧のみ）。**中身はウィジェットに出さない**（world-data §6-2・INV-19。H-AW10） |
| `hidden`（公開フラグ off） | 同上 | B・C は Build に入れない（§8 H-AW12）。入っている開発の Build では「準備中」の1行 |
| 射影がまだ無い（入れた直後） | 生成した固定の文で行き先を出す（`travelratecameraapp://` は Info.plist の変数から） | 「アプリを開いて同期してください」（生成した文） |
| `validUntil` を過ぎた | 同上 | 「アプリを開いて最新にしてください」。中身なし |
| `version` が新しい | 同上 | 「アプリを更新してください」 |

### 4-5. deep link の形（外の道）

- scheme は**実際の値**：正式 `travelratecameraapp`（`app.json:8`）・DEV `travelratecameraappdev`（`app.config.js:26`）。ux01 §6-5 の例の `tabirate://` は使わない（§9 #8）
- 外の道は `/x/` で始める固定の一覧（アプリの今のルートと重ならない）：`/x/camera`・`/x/translate`・`/x/history`・`/x/calendar`・`/x/plans`・`/x/trip/schedule?date=YYYY-MM-DD&event=<id>`・`/x/trip/reminders`・`/x/trip/packing`・`/x/trip/shopping?list=trip|daily`
- アプリの中では `src/app/+native-intent.tsx` の `redirectSystemPath`（Expo Router の仕組み：[S17]）が、純粋関数の表 `resolveExternalPath(path, ctx)`（`src/lib/deep-link-core.ts`・新規）で今のルートへつなぐ（当面 `/proplus/...`。UX-02 の後は旅行タブの下）。ux01 §7-1 の「外の道を固定し、中のルートは表でつなぐ」と同じ。例外は投げず、知らない道は `null`（今の画面のまま）
- クエリは行き先ごとの許可のキーだけを読み、形を検査して合わない値は落とす（`date`：暦にある `YYYY-MM-DD` で、**年は 1970〜2100**〈`APPLE_EXTERNAL_LINK.dateYearMin`・`dateYearMax`〉・`event`：`[A-Za-z0-9_-]{1,64}`・`list`：`trip`/`daily`）。射影の予定の `link` の `date` も同じ年の範囲。この検査は入口 `/x/...` を通る道にだけ効く（直接の道 `proplus/schedule?date=…` には効かない）ので、予定の画面が `date`・`event` を読むようにする時は画面の側でも同じ検査を通す
- Pro+ の行き先でも、開いた画面が今のアクセスで判定する（ウィジェットの表示を信じない）

### 4-6. プライバシー（ロック画面）

- 金額はどこにも出さない（射影に入れない）
- ロック画面（accessory）は**件数・時刻だけ**で、題名を出さない（設計。H-AW09）。ホーム画面の B・C は題名を出す（端末の持ち主の画面）
- 中身の行には `.privacySensitive()` を付け、端末がロック中の時に伏せ字になるかを実機で確かめる（効き方は**未確認**）
- App Group のファイルは iOS の既定の保護（最初のロック解除の後に読める）のまま。ロック中にウィジェットが読めないと空になるため（保護の種類の既定値は**未確認**。実機で確かめる）

---

## 5. Watch（PP-14〜PP-16）

### 5-1. 画面の構成（案。H-PP06 で承認を受ける）

iPhone の縮小版にしない（決定5）。Watch で「今すぐ見る・押す」ことだけに絞る。

```
起動 → 「今日」（縦のページ：Digital Crown で次のページへ）
  ページ1 今日：次の予定（時刻・残り時間・場所の名前）／未完了のリマインダーの件数／持ち物・買い物の未チェックの件数
  ページ2 予定（PP-14-A）：上に日付（◀ 12/20 ▶・タップで日付の一覧）→ 時刻順の行 → 行を押すと詳細
            詳細：題名・時刻（旅行先の時刻帯の名前つき）・場所の名前・メモ（300 文字）・関連するリマインダー
  ページ3 リマインダー（PP-14-B）：今日・これから。行の右の丸で完了（完了の印・振動）
  ページ4 持ち物（PP-14-C）：上部の切り替え「出発前／帰国前／全部」→ 未チェックを上に。行を押すとチェックの切り替え
  ページ5 買い物（PP-14-D）：「この旅行／日常」→ 未購入を上に。行を押すと購入済みの切り替え
共通：上に「最終同期 12:34」（iPhone から離れている時）。locked の時は全ページの代わりに案内1枚
```

- 区画の名前は ux01 §6-5 の1組のキー（予定・リマインダー・持ち物・買い物リスト）を使う
- Watch で作る・消す・題名を変える・「記録として保存」は置かない（world-data §5-5・PP-14 の採用範囲）。iPhone で開く道は Watch に無い（Watch から iPhone の画面は開けない）ので、「iPhone のアプリで編集」の1行の案内だけ
- 画面の案は Web の試作（AW-00・PP-19）で 41mm・45mm・49mm の3つの幅と13言語で見る

### 5-2. 操作

| 画面 | 操作 | 送るもの |
|---|---|---|
| 予定 | 日付の切り替え・スクロール・詳細を開く | 送らない（閲覧だけ） |
| リマインダー | 完了・完了を戻す | `complete_reminder`・完了を戻す → `uncomplete_reminder` |
| 持ち物 | チェック・チェックを外す | `check_list_item`・`uncheck_list_item` |
| 買い物 | 購入済み・戻す | 同上 |

- 操作は world-data §5-5 の4種類だけ（項目を作る・消す・文を変える操作は作らない）。押す前の確認は入れない（押し間違いは同じ画面で戻す）
- `uncomplete_reminder` が反映されると、その通知は iPhone の次の予約し直し（world-data §5-4）で戻る

### 5-3. iPhone との役割の分担（Watch 単体でできること）

| できる（Watch だけ・iPhone が近くに無くても） | できない |
|---|---|
| 最後に同期した予定・リマインダー・持ち物・買い物を見る | 新しい予定・項目を作る・消す・文を変える |
| チェック・完了とその取り消し（後で iPhone へ届く） | Pro+ の購入・復元・権利の確認（Watch は iPhone の context の `access` だけを信じる） |
| 文字盤・Smart Stack を見る | iPhone のアプリが無い状態で入れる（Watch アプリは iPhone のアプリと組。単独のインストールは作らない＝設計） |
| リマインダーの通知を見る（iPhone のローカル通知の転送：world-data §5-4） | AI・検索・地図・カメラ |

### 5-4. コンプリケーション・Smart Stack（PP-15。H-PP06）

watchOS の WidgetKit（`TabirateWatchWidgets`）で作る。

| 種類（案） | 表示 | タップ先（Watch アプリの中） |
|---|---|---|
| accessoryCircular | 次の予定までの残り時間（輪のゲージ）／未チェックの持ち物の件数／未完了のリマインダーの件数（設定で選ぶ） | 今日／持ち物／リマインダー |
| accessoryRectangular | 次の予定の時刻と残り時間＋題名（**題名を出すかは H-AW09**）／次のリマインダーの時刻と題名（設定で選ぶ） | 予定／リマインダー |
| accessoryInline | 次の予定の時刻／次のリマインダーの時刻（設定で選ぶ） | 予定／リマインダー |
| accessoryCorner | 買い物リストの未購入数 | 買い物 |
| Smart Stack | accessoryRectangular と同じ。次の予定の前に上へ出るよう、entry に関連度を付ける（watchOS の関連度の API の版ごとの差は**未確認**） | 予定 |

- 「細かな情報を文字盤へ詰め込まず」（PP-15）：題名は1件だけ・件数と時刻を主にする
- Watch の行き先：`widgetURL` に Watch アプリ用の URL（`travelratecameraapp-watch://today` など・Watch の中だけで使う）を入れ、Watch アプリの `onOpenURL` でページを選ぶ

### 5-5. 同期と競合

§3-7 のとおり（競合の規則の正本は world-data §5-5：操作の対象の欄〈`ListItem.checkChangedAt`・`Reminder.doneChangedAt`。無い時は `createdAt`〉の時刻より `min(op.at, now)` が新しい時だけ反映し、同じか古い時は `stale` で iPhone の値が残る。`at` は `Z`・`±hh:mm` 付きの ISO 8601 だけ。取り込みは `full` × `ok` の時だけ。同じ回に届いた操作は `(at, deviceId, opId)` の順に当てる。iPhone での題名などの変更は欄の時刻を変えない）。Watch 側の流れ：
1. `didReceiveApplicationContext` → `version` を確かめる → 控え `context-v1.json` に保存（`.tmp` から置き換え）→ outbox から `ack` に出た操作を外す → 画面を更新 → Watch の App Group へ文字盤用の要約を書き、文字盤の timeline を再読み込み
2. チェック・完了・その取り消し → 表示へすぐ反映（overlay）→ outbox `outbox-v1.json` に足す → `transferUserInfo`（2026-12-24 に変更：古い順の先頭 100 件だけ。§3-7）
3. 起動の時：outbox に残っていて `transferUserInfo` の未配達の一覧（`outstandingUserInfoTransfers`）に無い操作を送り直す（2026-12-24 に変更：先頭 100 件の枠の中で）（重複は iPhone が `opId` で捨てる）

### 5-6. Watch 側の保存

| ファイル（Watch の中） | 中身 | 消す時 |
|---|---|---|
| `context-v1.json` | 最後に受けた `WatchContextV1` | locked の context を受けた時・`validUntil` を過ぎた時は**中身の配列を消し**、外枠（locked・案内の文）だけを残す |
| `outbox-v1.json` | 未反映の操作（最大 500。2026-12-24 に追加：一杯の時は新しい操作を断る・送るのは古い順の先頭 100 件だけ〈§3-7〉） | `ack` を受けた時。locked の時は捨てる（反映されないので）。**中身が空の context（`empty`）では捨てない**（§3-7） |
| Watch の App Group の `complication-v1.json` | 文字盤用の要約（次の予定・件数） | context と同じ |

- **失効の後に Watch に古い中身を残さない**（PP-13 の考えを Watch にも当てる）：locked・期限切れで中身を消す。iPhone のデータは残るので、再契約の後の context で戻る
- 機種変更・Watch の再ペアリング：Watch の控えは捨ててよい（iPhone が正本。次の context で戻る）。outbox に未送信の操作が残ったまま Watch を初期化すると、その操作は失われる（元のデータは iPhone に残る）
- **データ保護（PP-16「データ保護」）**：Watch の中の3つのファイルは、Watch のアプリの保存領域と Watch の App Group にだけ置き、iCloud・外部へ送らない。ファイルの保護の種類は iOS と同じ「最初のロック解除の後に読める」を指定する（文字盤がロック中にも読むため。watchOS での効き方は**未確認**）。中身は §3-2 の最小限（金額・記録・座標・添付なし）

### 5-7. 課金の状態の伝え方（Watch で Pro+ をどう判定するか）

- Watch は**自分で購読を確かめない**。iPhone のアプリが判定した `access`（`getProPlusAccess`：`proplus-access-core.ts:14-18`）と `validUntil` を context で受け、それだけで判定する
- 判定：`access === 'full'` かつ `locked === false` かつ 今 < `validUntil` → 中身・操作／それ以外 → locked
- iPhone の側の最終の守り：Watch の操作は `applyWatchOps` が `full` でなければ捨てる（§3-5）
- 代わりの案（採らない・記録）：Watch や拡張の中で StoreKit の `Transaction.currentEntitlements` を読む。RevenueCat の判定（`plan-tier-core.ts`）と2つの判定ができ、DEV のプランの切り替え・暫定の商品 ID（H-R4）と食い違うため

---

## 6. build なしで確かめる方法

### 6-1. (a) JS の射影の層（純粋関数・node のテスト）

`npm test`（`node --test "src/**/*.test.mjs"`）に入れる。

| テスト | 判定 |
|---|---|
| アクセスの4状態 × 読み込みの状態（ok・empty・blocked・読み込み中） × データの有無 | `full` 以外は読み込みの状態に依らず `locked` の射影で `trip === null` かつ全配列が空・題名の文字列が JSON に1つも無い（INV-19）。`full` で `ok` でない時は**書き出さない**（関数が「書かない」を返し、前の射影が残る：INV-23・world-data §5-3 の表） |
| `validUntil` | 期限あり・なし・期限が7日より先・過去の全組で式どおり。**権利が有効で期限が過去の時も `locked === false` で `validUntil = generatedAt + 7日`**。locked の時は null |
| 大きさ | 最大の量の見本（予定 200・項目 300×2・メモ 1000 文字）で、ウィジェット ≤32KB・Watch ≤128KB。削る順のとおりに削れる |
| 時刻 | 夏時間の境目・日付変更線をまたぐ旅行で `startsAt` と `dateLocal` が `localToDate` の結果と一致・`timelineHints` が昇順・24個以下 |
| 行き先 | `resolveExternalPath` の全道 × アクセス × variant。知らない道は `null`・例外を投げない |
| 操作 | `applyWatchOps`（4種類・欄ごとの時刻の規則）のテストは world-data W-12（world-data §5-5 のテスト①〜⑥）。本書はその上に、ウィジェットの `deviceId`（`widget-<UUID>`）の操作と、結果から `ack`（直近100件）を作る部分を足す |
| 金額が無い | 射影の型と JSON に `amount`・`rate`・`currency` の欄が無い（静的） |
| 文字 | `apple.*` のキーが13言語にある・`Localizable.xcstrings` が `gen-strings.mjs` の出力と一致 |
| 見本の共有 | `apple-shared/fixtures/*.json`（2026-12-24 に変更）（射影・操作・ack の見本）を TS の関数で作り直すと一致する（Swift の XCTest が同じ見本を読む：§6-2） |

### 6-2. (b) Swift のコードを Windows でどこまで検査できるか

- **この PC には Swift の toolchain が無い**（2026-12-03 に `swift`・`swiftc` が無いことを確認）
- Swift の公式の Windows 版（6.4.3・winget・Visual Studio 2022 が前提）はある（[S11]）。ただしその文書は SwiftUI・WidgetKit・WatchConnectivity に触れておらず、これらは Apple の SDK の部品なので、**Windows ではウィジェット・Watch の画面のコードの構文・型の検査はできない**（Foundation と XCTest が Windows 版に入っているかも、その文書では**未確認**）
- できる工夫：
  1. Swift の論理（JSON の読み書き・locked の判定・outbox・ack の処理）を `apple-shared/Logic/*.swift`（2026-12-24 に変更） に分け、SwiftUI・WidgetKit を import しない。Windows に toolchain を入れれば（Human の判断）その部分だけは型の検査ができる見込み（**未確認**）
  2. 同じ論理を TS にも持ち（§6-1 の見本の共有）、結果が同じことを見本の JSON で揃える
  3. 型・構文の検査の本命は **Mac の CI**（次項）

**Mac の CI（EAS の枠を使わない）**：この repo は公開で、`.github/workflows/store-assets-ios.yml` が既に無料の `macos-26` のランナーで `npx expo prebuild --platform ios --no-install`（:78）→ `pod install` → `xcodebuild … -sdk iphonesimulator … CODE_SIGNING_ALLOWED=NO`（:94-96）を実行している。同じ形の別のワークフロー `apple-companion-compile.yml` で
1. `xcodebuild` で iPhone のアプリとウィジェットの拡張を simulator 向けにコンパイル（署名なし）
2. Watch アプリと文字盤の scheme を `-sdk watchsimulator` でコンパイル
3. `apple-shared/` の XCTest（見本の JSON）を simulator で実行
を行えば、Swift のコンパイルの誤りを EAS の前に全部見つけられる。**署名・provisioning はこれでは確かめられない**。追加は Human の承認（H-AW07：Swift のコードとログが公開になる・secrets を使わない・起動は専用の branch への push だけ）

### 6-3. (c) config plugin の出力を Windows で確かめる方法

- `npx expo prebuild --platform ios --no-install` が Windows で動くかは、Expo の文書に記載が無い（CNG の文書は `--no-install` を「useful for testing generation quickly」とだけ書く：[S8]）。**本書では実行していない**（作業ツリーを書き換えるため）
- `npx expo config --type introspect` は prebuild の結果を**メモリの上で**評価し書き出さない。ただし対象は `ios.infoPlist`・`ios.entitlements`・`ios.expoPlist`・`ios.podfileProperties` などの一部だけで（[S19]）、**target の追加（Xcode のプロジェクトの変更）は見えない**。App Group の entitlement の確認には使える（本書では実行していない）
- `app.config.js` は関数（`module.exports = ({ config }) => …`）なので、node のテストで env の組（本番・`dev-isolated`・companion の on/off）ごとに呼び、bundle ID・App Group・plugin の設定・`apple-targets` の `targets/` の設定ファイルの値が正しいことを判定できる（既存の `assertQaEnvOnlyInQaProfile` と同じ形）
- prebuild の本物の出力（Xcode のプロジェクト・`appExtensions`）は Mac の CI で確かめ、ログに `appExtensions` と target の一覧を出す

### 6-4. (d) EAS Build 1回で確かめること・Human が実機で確かめること

**EAS Build 1回目（AW-12）で確かめる**：
1. prebuild が SDK 56 と apple-targets 5.0.0 で通る
2. 5つの bundle（アプリ・ウィジェット・Watch アプリ・Watch の文字盤・共有拡張。共有拡張を同じ Build に入れない時は 4つ）の署名と provisioning が作られる（EAS の画面の credentials に同じ数だけ並ぶ）
3. App Group の entitlement が4つに付く（Apple の側の登録は Human：H-AW04）
4. Build がインストールでき、ホーム画面のウィジェットのギャラリーに3種類が出る・Watch に Watch アプリが入る
5. 同じ Build に world-data §9-2 HX-5 の依存（`expo-notifications`・`expo-document-picker`・`expo-image-manipulator`）が入り、既存の機能（カメラ・OCR・保存・課金）が壊れていない

**TEST_CHECKLIST に足す項目の案**（番号は足す時に続きの番号を振る。今の最後は #132）：

| 案 | 内容 | 合格 |
|---|---|---|
| W-1 | ウィジェット A：小・中・ロック画面を置き、各ボタンで該当の画面が開く（無料版・Pro・Pro+ で） | 4つの行き先が開く。無料版でも Pro+ の画面に入らない |
| W-2 | ウィジェット B：持ち物／買い物／両方を設定で選び、小・中・大で件数・題名・チェックの印が合う | アプリの一覧と同じ |
| W-3 | ウィジェット B：iOS 17 以上でチェックを押す → アプリを開くと元のデータに反映 | 反映される。アプリが閉じていても次に開いた時に反映 |
| W-4 | ウィジェット C：次の予定の時刻・残り時間・予定の開始の後に次の予定へ切り替わる・日付の変わり目 | アプリを開かずに切り替わる |
| W-5 | 失効（Sandbox）：Pro+ を失効させアプリを開く → B・C が案内だけ・題名が残らない・チェックが押せない・データはアプリで閲覧のみで残る・再契約で戻る | PP-13 の検証条件の全部 |
| W-6 | 有効期限：アプリを開かずに `validUntil` を過ぎる（検証用の Build で期限を短くする設定） | B・C・Watch・文字盤が案内だけになる |
| W-7 | 機内モード・ロック中：ウィジェットの表示（前の内容・伏せ字） | 決めた扱いどおり |
| W-8 | 13言語：アプリの言語・端末の言語を変えてウィジェットの文字・ギャラリーの名前・文字切れ | 切れない・言語が合う |
| A-1 | Watch：4つのページ（今日・予定・リマインダー・持ち物・買い物）を Digital Crown で見る・予定の日付の切り替え・詳細 | PP-14-A〜D の表示の全項目 |
| A-2 | Watch：チェック・完了 → iPhone のアプリに反映 | 反映される |
| A-3 | Watch：iPhone の Bluetooth と Wi-Fi を切ってチェック → 戻すと反映。その間 iPhone でも同じ項目を変える | 欄ごとの時刻の後勝ち（world-data §5-5）どおり・iPhone で題名だけを変えた時は Watch のチェックが残る・データが消えない（PP-16 の検証条件） |
| A-4 | Watch：失効・再契約・PX-06 の削除で Watch の中身が消える・戻る | PP-16「契約が切れた時に Watch の表示も制限」 |
| A-5 | 文字盤：4種類を置き、タップで該当のページが開く・Smart Stack に出る | PP-15 の検証条件 |
| A-6 | Watch：13言語・最小の画面幅で文字切れ | 切れない |

---

## 7. 実装の分け方

既存の単位を重ねない（world-data §8-1 と同じ言い方）：
- world-data **W-12**＝Pro+ 版 2 の core。`buildWidgetSnapshot`（world-data §5-5 が決める範囲：外枠・入れないもの・INV-19・INV-23・件数）・`applyWatchOps`（**操作4種類・欄ごとの時刻の規則**：world-data §5-5 のテスト①〜⑥）・権限の表（`proplus-permissions-core`）。**W-12 は別の担当が実装中**（world-data §5-5 が求める所まで）
- world-data **W-19**＝ウィジェットの射影の書き出し・Watch の操作の受け取りの JS の側（`widget-bridge.ts`）
- **射影の型の広げ（AW-01）と橋渡しの細部（AW-04：App Group の `ops/`・`drainOps`・契機）は、本書の単位が W-12・W-19 の上に足す**。本書の単位（AW）はその上に足すものだけで、W-12・W-19 の中身を作り直さないネイティブの依存の追加は world-data §9-2 **HX-5** と同じ1回の Build にまとめる。

### 7-1. 単位

| 単位 | 中身 | 主に触るファイル | 合格の線（機械で判定） | 審査 | build |
|---|---|---|---|---|---|
| **AW-00** | 画面の案：ウィジェット3種類×大きさ・Watch の5ページ・文字盤4種類を Web の試作で（13言語・プラン・失効の切り替え） | `design/pp12-16-preview/index.html`（新規） | 試作の全状態が URL の `#` で開ける（ux01 の試作と同じ形）・Playwright で全状態を開いてエラー0 | H-PP06（Human） | 不要 |
| **AW-01**（W-12 の後） | 射影の型の広げ（W-12 の `buildWidgetSnapshot` の上に足す）：`WidgetSnapshotV1`・`WatchContextV1`・`validUntil`・大きさの上限と削り方・`timelineHints`・`labels`・`links`・`ack` の形（§3-2〜§3-5。D-27 で本書が正本） | `src/lib/proplus/apple-projection-core.ts`（新規）・`src/config/apple-companion.ts`（上限・件数・日数。W-12 が件数の定数を先に要して作った時は、そこへ足す） | §6-1 の射影・時刻・大きさ・金額のテストが通る／INV-19 | 独立検品（データ保護・権限） | 不要 |
| **AW-02** | 行き先の表と `+native-intent` | `src/lib/deep-link-core.ts`（新規）・`src/app/+native-intent.tsx`（新規） | `resolveExternalPath` の全組のテスト／既存のルートの道（`/proplus/...` など）を変えない（入力がそのまま返る）テスト | 独立検品 | 不要（今の DEV の Build で Safari から `travelratecameraappdev://x/...` を開いて確かめられる） |
| **AW-03** | 文字の生成 | `scripts/apple/gen-strings.mjs`（新規）・辞書13ファイルの `apple.*` の区切り・`targets/*/Localizable.xcstrings`（生成物） | 全13言語にキー／生成物が最新（テストで生成し直して一致）／`ja-literals` を増やさない | 独立検品（訳は H-X08） | 不要 |
| **AW-04**（W-19 の上に足す・AW-01 の後） | 橋渡しの細部（JS）：射影を書く（App Group・`.tmp` から置き換え・同じなら書かない・`full` × `empty` は空の射影・`full` で `blocked`・読み込み中は書かない）・App Group の `ops/`・`drainOps`・契機（保存・アクセス・前面）・Watch への context と `ack`・PX-06 の手順 6 の App Group と Watch の部分（world-data §5-3） | `src/lib/proplus/widget-bridge.ts`（W-19 が作る）・`src/hooks/use-apple-companion.ts`（新規）・`src/app/_layout.tsx`（1行） | 模擬の `expo-file-system` と模擬の native で：同じ内容なら書かない・反映の保存の失敗で `ops/` が残る・locked への変化で即書く・iOS 以外では何もしない | 独立検品（データ保護） | 不要（native が無い時は何もしない形で動く） |
| **AW-05** | ネイティブの橋渡しの module | `modules/apple-companion/`（新規：`expo-module.config.json`・podspec・`AppleCompanionModule.swift`・`AppleCompanionAppDelegate.swift`・`index.ts`・`.web.ts`） | TS の側：型と web の空の実装のテスト。Swift：Mac の CI でコンパイル | 独立検品 | **Mac の CI／EAS** |
| **AW-06** | 設定：plugin・App Group・target の設定・variant と公開の条件 | `package.json`（`@bacons/apple-targets`）・`app.json`（plugin・`ios.entitlements`）・`app.config.js`（variant の App Group と target の ID・companion の on/off）・`eas.json`（env）・`targets/*/expo-target.config.js` | `app.config.js` のテスト：env の組ごとに bundle ID（共有拡張も入れて 5つ）・App Group・plugin の有無が表どおり（§8 H-AW02・H-AW12）／既存の QA の検査のテストが通る | 独立検品・**Human の承認（H-AW01〜H-AW03）** | 確かめるのは Mac の CI／EAS |
| **AW-07** | iPhone のウィジェット（3種類・timeline・App Intent・設定） | `targets/widgets/*.swift`・`Info.plist` | Mac の CI でコンパイル／XCTest：見本の射影で各状態の表示の分岐（locked・期限切れ・新しい版） | 独立検品 | Mac の CI／EAS・実機 |
| **AW-08** | Watch アプリ（5ページ・控え・outbox・ack） | `targets/watch/*.swift` | Mac の CI でコンパイル／XCTest：outbox と ack・locked で控えを消す | 独立検品 | Mac の CI／EAS・実機 |
| **AW-09** | Watch の文字盤・Smart Stack | `targets/watch-widgets/*.swift` | Mac の CI でコンパイル | 独立検品 | Mac の CI／EAS・実機 |
| **AW-10** | Swift の共通の論理と見本 | `apple-shared/Logic/*.swift`・`apple-shared/fixtures/*.json`・`apple-shared/Tests/*.swift`・`scripts/apple/sync-shared.mjs`（`Logic/` だけを各 target の `Shared/` へ写す）。2026-12-24 に変更：`targets/_shared/` は apple-targets が本体と全部の target につなぐので使わない | 写しが元と一致（node のテスト）／TS で作り直した見本が一致（§6-1） | 独立検品 | 不要（Swift の実行は Mac の CI） |
| **AW-11** | Mac の CI | `.github/workflows/apple-companion-compile.yml`（新規） | 専用の branch への push で、3つの scheme のコンパイルと XCTest が通る | **Human の承認（H-AW07）** | EAS の枠を使わない |
| **AW-12** | EAS Build 1回目 | `scripts/apple/check-ipa.mjs`（新規：成果物の検査。Build は Human が `eas build`） | 成果物の `.ipa` を検査するスクリプトが合格：①`Payload/*.app/PlugIns/TabirateWidgets.appex` がある ②`Payload/*.app/Watch/` の下に Watch アプリがあり、その中に文字盤の `.appex` がある ③入れた bundle の全部（共有拡張も入れる時は 5つ・入れない時は 4つ）の `embedded.mobileprovision`（署名付きの plist。`openssl cms -verify -noverify` か `openssl smime` で中を読む）の entitlements に App Group の ID がある ④それぞれの bundle ID が H-AW02 の表どおり。展開は Git Bash の `unzip`（Windows で動く）。EAS のログの prebuild の成功と既存の機能の確認（§6-4 の 5）は Human | Human・スクリプト | **EAS** |
| **AW-13** | 実機確認 | `TEST_CHECKLIST.md`（W-1〜W-8・A-1〜A-6 を足す。文書だけなので AW-00 の後いつでも） | TEST_CHECKLIST の W-1〜A-6 の全項目に Human が合格を記録 | Human | **EAS・実機** |

### 7-2. 順と並行

| 単位 | 前提 |
|---|---|
| AW-00 | なし（いつでも） |
| AW-01 | world-data W-12 |
| AW-02・AW-03・AW-10 | なし（AW-10 の見本は AW-01 の後で埋める） |
| AW-04 | AW-01・AW-02・world-data W-13（保存）・W-19（JS の側） |
| AW-05・AW-07・AW-08・AW-09 | AW-03・AW-10（画面の分岐は AW-00 の承認の後に確定） |
| AW-06 | H-AW01〜H-AW03 |
| AW-11 | H-AW07・AW-05〜AW-09 |
| AW-12 | AW-04〜AW-09（AW-11 が通っていること。無い時は AW-12 を「空の target の署名の確認」にして1回増やす）・H-AW04・H-AW05・HX-5 の依存 |
| AW-13 | AW-12 |

- **build なしで進められる単位**：AW-00・AW-01・AW-02・AW-03・AW-04・AW-10（と AW-05〜AW-09 の「書く」所まで・AW-13 の文書）
- **Mac の CI が要る単位**（EAS の枠は使わない）：AW-05・AW-07・AW-08・AW-09 のコンパイルの確認・AW-11
- **EAS Build・実機が要る単位**：AW-06 の最終確認・AW-12・AW-13
- build の回数を最小にする要点：①Swift のコンパイルを Mac の CI で済ませる ②HX-5 の依存と target を同じ Build に入れる ③実機の項目（W-1〜A-6）を1回の Build でまとめて確かめる

---

## 8. Human の項目

| # | 何を決めるか | 選択肢 | 推奨 | 理由 | 止まるもの |
|---|---|---|---|---|---|
| **H-AW01** | 方式とネイティブの依存の追加（H-X04） | A `expo-widgets`＋Watch は別／**B `@bacons/apple-targets`**／C 自作の plugin／D `ios/` を持つ | **B**（失敗の時は C、ウィジェットだけ失敗なら A） | §2-3 | AW-06 以降 |
| **H-AW02** | target と bundle ID | 正式：`com.estep.travelratecamera.widgets`・`.watchkitapp`・`.watchkitapp.widgets`・`.share`（共有拡張。pp09 §6）／DEV：同じ名前を `com.estep.travelratecamera.dev` の下に | **左のとおり**。Watch アプリは「`[Bundle ID].watchkitapp`」の形（Apple の文書：[S20]） | 正式と DEV で別のアプリの保存領域を保つ（`app.config.js:8-10` の方針） | AW-06 |
| **H-AW03** | App Group の ID | 正式 `group.com.estep.travelratecamera`・DEV `group.com.estep.travelratecamera.dev`。Watch 側の2つの bundle にも同じ ID を付けるか、Watch 用に別の ID か | **variant ごとに1つ・全部の bundle（共有拡張も）で同じ ID**（iPhone と Watch は別の端末なので中身は共有されない） | 登録の数が少ない。DEV と正式の共有の場所が混ざらない | AW-04 の本物の書き込み・AW-06 |
| **H-AW04** | Apple Developer での登録（**Human-only**） | EAS の自動の登録（App Group の割り当ては「Apple cookies authentication (running locally)」が要る＝Human の PC で対話の `eas build`：[S9]）／Apple Developer の画面で手で登録 | **1回目は Human の PC で対話の `eas build`**（App ID 5つ×2 variant（本体・ウィジェット・Watch・文字盤・共有拡張）・App Group 2つ・capability）。あわせて `ios.appleTeamId`（apple-targets の README の手順3が設定を求める。`app.json` には今この値が無い）を Human が入れる。秘密の値ではないがアカウントの情報なので AI は入れない。EAS の署名に必須かは**未確認** | EAS の自動の登録の範囲が文書で示されている | AW-12 |
| **H-AW05** | EAS の枠と profile | `development-isolated`（ad hoc）／`testflight-proplus-qa`（TestFlight） | **`development-isolated` で 1回目、Watch の実機の確認に ad hoc で Watch の登録が要る時は `testflight-proplus-qa`**（ad hoc で Watch の端末の登録が要るかは**未確認**） | 12月の残り13回（索引 H-X04）のうち 2〜4 回を使う見込み | AW-12・AW-13 |
| **H-AW06** | Watch の実機・下限の版 | Watch の機種と watchOS の版の有無／iOS の下限（今の ExpoModulesCore は 16.4：`node_modules/expo-modules-core/ExpoModulesCore.podspec:54`）／watchOS の下限 10 か 11 | **watchOS 10 以上**（縦のページ・Smart Stack）・iOS は今のまま（ウィジェットのチェックと設定は iOS 17 以上だけ） | 実機が無いと PP-14〜PP-16 の検証条件を満たせない | AW-13 |
| **H-AW07** | Mac の CI の追加 | 追加する（`macos-26`・公開 repo で無料・secrets なし・起動は専用 branch への push）／追加しない（EAS の回数が増える） | **追加する** | 既存の `store-assets-ios.yml` と同じ形・EAS の枠を使わない | AW-11（無い時は AW-12 が1回増える） |
| **H-AW08** | ウィジェット上でチェックを変えるか（PP-12 の未決定） | ①押すとアプリを開くだけ ②iOS 17 以上で App Intent が操作の記録を残す（アプリが次に開いた時に反映） | **②** | WidgetKit で操作でき、PP-13 の「元データへ反映」「操作の経路でも権限」を §3-5 で守れる。代償：反映はアプリを開いた時。**ウィジェットで完了を押せるようにする時は、戻す操作（`uncomplete_reminder`）も同じ規則**（App Intent が操作の記録を `ops/` に残し、world-data §5-5 の欄ごとの時刻で反映） | AW-07 の App Intent |
| **H-AW09** | ロック画面・文字盤に出す範囲（正本に無い） | 題名を出す／件数と時刻だけ | **ロック画面は件数と時刻だけ。文字盤の accessoryRectangular だけ次の予定の題名1件** | 他人に見える画面に予定の中身を出さない。文字盤は PP-15 が「次の旅行の予定」を候補にしている | AW-07・AW-09 |
| **H-AW10** | 失効後の形（PP-13・PP 正本 §6-3・ux01 Q7） | 閲覧のみ（中身を出し操作だけ止める）／中身を出さない | **中身を出さない**（world-data §6-2・INV-19 と同じ） | 失効の後に射影を更新できない場面（アプリを開かない）で、閲覧のみにすると古い中身が残り続ける | AW-01 の確定 |
| **H-AW11** | 射影の有効期限の上限 | 3日／**7日**／14日 | **7日** | 返金・取り消しの後に中身が出る期間と、アプリを開かない旅行中の不便の釣り合い | AW-01（値は1か所なので後で変えられる） |
| **H-AW12** | 公開の Build に入れる条件 | ①ウィジェット A は Pro+ の公開と関係なく入れ、B・C・Watch は Pro+ の公開（`SHOW_PRO_PLUS`：`src/config/feature-flags.ts:27`）と同じ Build で入れる ②全部を Pro+ の公開と同じ Build で | **②**（target の有無を env で切り替え、開発の Build では先に入れる） | B・C と Watch アプリは入れた時点で利用者に見える（Watch アプリはインストールされ、ギャラリーに出る）。未公開の機能を見せない（索引 H-R2 の読み替え） | 本番の Build |
| **H-AW13** | H-PP06：Watch の UX と文字盤・Smart Stack の表示の種類の承認 | §5-1・§5-4 の案（AW-00 の試作）を承認／修正 | 案のとおり | 正本が Human の承認を求めている | AW-08・AW-09 の画面の確定 |
| **H-AW14** | プライバシーの記載 | ウィジェット・Watch へ端末の中で旅行のデータの一部を渡すこと（外部への送信なし）を、プライバシーポリシーに書くか | world-data §9-2 **HX-4** に含めて更新 | 外部へは送らないが、Watch へ渡る範囲を説明できるように | 公開 |
| **H-AW15** | 残り時間の出し方（§3-6 は `Text(timerInterval:)` と固定の文 `apple.inMinutes`・`apple.inHoursMinutes` の両方を書く）。画面の承認（H-X38）と一緒に決める | ①`Text(timerInterval:)`・`style: .relative`（entry を増やさない・言い方は OS 任せ） ②固定の文（分ごとの entry が要る） ③24 時間より先は残り時間ではなく日付にする（①②と組み合わせる） | **①**（固定の文は、分単位で変えなくてよい面だけ） | 24 個の `timelineHints` では分ごとに更新できない | AW-07〜AW-09 |
| **H-AW16** | 終日の予定を「次の予定」に出すか・残り時間をどう見せるか（開始が 0:00 なので、前の日は「あと n 時間」になる）。H-X38 と一緒に | ①出して残り時間は出さない（日付と「終日」） ②出して残り時間も出す ③次の予定から除く | **①** | 0:00 までの時間に意味が無い | AW-07〜AW-09 |
| **H-AW17** | 辞書に無い文：ウィジェット 3 種類の説明・名前「クイック起動」「マイリスト」（本書に日本語だけ）・設定の「両方」と項目名・文字盤の種類の名前と説明・App Intent の名前・「iPhone 側の変更を使いました」（§3-7 に日本語だけ）・outbox が一杯の時の案内・Watch で「iPhone のアプリを更新してください」と言う文（今の `apple.newerVersion` は端末を言わない。辞書は変えていない）。H-X38 と一緒に | ①画面の承認の時に日本語を決めて 13 言語へ訳す ②説明などを省く | **①** | 訳を作り直さない | AW-07〜AW-09 |
| **H-AW18** | Watch の「今日」の時刻帯（context に時刻帯の欄が無い。JS は旅行先・Swift は端末で、出発前は食い違い得る。**出発の前は、ウィジェット（旅行先の今日）と Watch（端末の今日）が食い違う**）。H-X38 と一緒に | ①端末の時刻帯（今の §3-4 の案） ②context に時刻帯の欄を足して旅行先（欄を 1 つ足すだけで、版は 1 のまま） | **①**（Watch は身に着けている場所の日付） | 欄を足すのは JS の変更が要る | AW-08 |

**Human ではないと判断したもの**（本書の推奨で進め、報告で確認）：ウィジェットの kind の名前・大きさの割り当て（§4-1）・timeline の方針・射影の上限の数（32KB・128KB・各件数）・外の道の名前（§4-5）・Watch の保存の形。

---

## 9. 既存の設計・コードとの矛盾、未確認の事項

### 9-1. 矛盾・食い違い（見つけたもの）

| # | どこ | 内容 | 本書の扱い |
|---|---|---|---|
| 1 | world-data 第1版 §5-5（`watch-context` は「上の射影と同じ形」） | ウィジェットの射影（予定 3件・各 5件）と同じ形では PP-14-A（日付の切り替え・予定の詳細・場所・メモ・関連するリマインダー）と PP-14-C・D（一覧）を満たせなかった | **解消（world-data 第2版 `eae61a1`）**：本書の `WatchContextV1`（§3-2）を正とした（world-data §5-5 の表の 1・D-27・§9-3 #23） |
| 2 | world-data 第1版 §5-5（予定 3件・リマインダー 5件・各 5件） | systemLarge（10行）と PP-12-B の「表示する対象を利用者が選ぶ」に足りなかった | **解消（world-data 第2版 `eae61a1`）**：本書の各最大10件（未チェックを先に・全件数と未チェックの件数）を正とした（world-data §5-5 の表の 2・D-27・§9-3 #24）。対象の選択はウィジェットの設定（§4-1） |
| 3 | world-data 第1版 §5-5（後勝ちを対象の行の更新時刻で比べる） | iPhone で題名だけを直した後に、それより前に Watch で押したチェックが届くと、チェックが負けて捨てられた | **解消（world-data 第2版 `eae61a1`）**：world-data の規則に従う。欄ごとの時刻（`ListItem.checkChangedAt`・`Reminder.doneChangedAt`。無い時は `createdAt`）と比べ、同じか古い時は `stale`、同じ回の操作は `(at, deviceId, opId)` の順（world-data §5-2・§5-5・D-17・§9-3 #25）。本書 §3-5・§3-7・§5-5 を合わせた |
| 4 | world-data 第1版 §5-5（操作の種類は3つ） | リマインダーの完了を戻す操作が無く、Watch で押し間違えた時に戻せなかった | **解消（world-data 第2版 `eae61a1`）**：world-data の規則に従う。`uncomplete_reminder` を足した4種類（world-data §5-5・§6-2・D-17・§9-3 #26）。本書 §3-3・§3-5・§5-2・H-AW08 を合わせた |
| 5 | world-data 第1版 §5-3 PX-06「App Group の射影を消す」 | `ops/` の中・Watch の控えの扱いが書かれていなかった | **解消（world-data 第2版 `eae61a1`）**：world-data §5-3 の PX-06 の手順 6（`ops/` を消す・Watch へ中身の無い context を送る・`locked` の射影を書く）に取り込まれた（§9-3 #27）。本書 §3-4 はその実装の細部 |
| 6 | world-data §5-5「書いた後に WidgetKit の再読み込みを頼むのはネイティブの部分」 | 一致（`modules/apple-companion`）。射影のファイル名 `widget-snapshot-v1.json` も同じ | 変更なし |
| 7 | ux01 §6-4・§8-2 Q7（失効後のウィジェット・Watch は「未決」） | world-data §6-2・INV-19 は「中身を出さない」と決めている | world-data に従う。H-AW10 で確認 |
| 8 | ux01 §6-5（例 `tabirate://trip/schedule?date=today`） | 実際の scheme は `travelratecameraapp`（`app.json:8`）・DEV は `travelratecameraappdev`（`app.config.js:26`）。`tabirate://` は無い | 実際の scheme と `/x/` の外の道（§4-5）。射影の `links` に variant ごとの URL を JS が入れる |
| 9 | ux01 §7-1 の「行き先の表」は `PRO_PLUS_FEATURE_ROUTES`（`src/components/proplus/plan-compare.tsx:19`）を広げる案 | 外の道の表は deep link の入口で、画面の入口の登録表とは役割が違う | `deep-link-core.ts` を別に置き、登録表の道を参照する（二重に道を書かない） |
| 10 | 発注文の名前（PP-13＝データ共有、PP-15＝表示の種類） | 正本は PP-13＝ウィジェットの権限制御、PP-15＝文字盤・Smart Stack | 正本の名前を使う（§1-1 の注記） |
| 11 | world-data の改訂の記録は「§6-3（新）」を挙げるが、作業ツリーの途中の版に `### 6-3` の見出しが無かった | 改訂の途中だった | **解消（world-data 第2版 `eae61a1`）**：§6-3「保存の入口での権限の検査と、`blocked` の時のアクセス」がある。AW-04 の `drainOps` は `canDrainWatchOps`（`full` × `ok`）が真の時だけ、`applyWatchOps`（`access !== 'full'` で全部 `rejected_locked`）で反映した状態を store の `apply` で保存し〈保存の直前に `assertSerializableV2`〉、§6-3 の入口の検査（INV-24）も通す |
| 12 | ギャラリーの文（iOS の言語）と射影の文（アプリの言語） | アプリの中で言語を変えられる Build では2つが違って見え得る | 本番では iOS の言語＝アプリの言語（`canSwitchLanguageInApp` の条件）。開発の Build の見え方として記録 |
| 13 | 公式の道具を優先する考え（`expo-widgets` は SDK 56 で stable） | 本書は外部の `@bacons/apple-targets` を推す | 理由は §2-3（Watch・PP-13）。代わりの案を残した |
| 14 | アプリの iOS の下限（ExpoModulesCore 16.4） | ウィジェットのチェック（App Intent）と設定（`AppIntentConfiguration`）は iOS 17 以上 | iOS 16.4〜16.x は「押すとアプリを開く」と「両方を表示」に落とす（§4-1）。H-AW06 |
| 15 | `useProPlanDetails` の注記「pro Entitlement の有効期限」（`use-purchases.ts:344`） | Pro+ の時は Pro+ の権利を読む実装（`:362-365`） | `validUntil` はこの値を使う。注記の文は実装より古い（直すのは別の作業） |
| 16 | PP 正本 PP-14「Watch 対応＝通知の転送だけと解釈しない」と world-data §5-4「Watch への通知は iPhone の通知の転送に任せる」 | 矛盾ではない（通知は転送・Watch アプリは別に作る） | 変更なし |
| 17 | world-data §5-5 の表の 2（件数の定数は「pp12-16 AW-01 の `src/config/apple-companion.ts`」）と §8-1 W-12（`buildWidgetSnapshot` を作る・触るファイルは `config/proplus-limits.ts`） | W-12 が AW-01 より先に件数を使うので、件数の定数をどちらの単位で作るかが2つの文書で決まっていない（置き場は両方とも `src/config/apple-companion.ts`） | 本書は AW-01 に「W-12 が先に作った時はそこへ足す」と書いた（§7-1）。W-12 の担当と、world-data §8-1 の W-12 の「触るファイル」に `config/apple-companion.ts` を足すかを確かめる（第2版で残った点） |

### 9-2. 未確認の事項

- `@bacons/apple-targets` 5.0.0（依存 `@expo/prebuild-config ~55.0.6`）が SDK 56 の prebuild で動くか・Watch の target と文字盤の署名が EAS で通るか（作者は「theoretically」「I haven't tested all of these」）
- `expo-widgets` の行ごとの `Link`（`@expo/ui` に `widgetURL` はある）・EAS の署名・アプリが動いていない時の操作の反映
- iOS が Watch からの `transferUserInfo` で iPhone のアプリを背景で起こすか・その時に Expo の AppDelegate の subscriber と JS が動くか
- applicationContext の大きさの上限（Apple の文書で見つけられなかった）
- systemSmall で行ごとのタップ先を持てないこと・ロック中の `.privacySensitive()` の伏せ字・App Group のファイルの既定の保護の種類（Apple の文書の該当の文を確かめていない）
- watchOS の Smart Stack の関連度の API の版ごとの差
- ad hoc の配布で Watch の端末の登録が要るか
- `npx expo prebuild --platform ios --no-install` が Windows で動くか（文書に記載なし・実行していない）
- Swift の Windows 版に Foundation と XCTest が入っているか（文書で確かめられなかった）
- `.xcstrings` を apple-targets が target の resource として取り込むか
- Watch と iPhone の時刻のずれ（後勝ちは送り手の時刻を使う）
- 返金・取り消しの後、`validUntil` までの最長7日は前の内容が出る（設計上の限界）
- 猶予期間・請求の再試行の間の RevenueCat の `expirationDate` の実際の値（文書は「期限が延びる」と「店の報告までは前の期限」の両方を書く。§3-4 の式は過去の期限でも locked にしない形にした）
- `ios.appleTeamId` が apple-targets の target の署名に必須か

---

## 10. 出典

### 10-1. 読んだファイル（2026-12-03）

| ファイル | 読んだ所 |
|---|---|
| Vault `…/tabirate-camera/旅レートカメラ_ProPlus総合旅行アプリ化_機能正本・実装追跡表_2026-11-26.md` | 24〜143 行（決定・状態の語・§4 冒頭）・143〜351 行（§4 全機能）・400〜464 行（§6・§7・§8） |
| Vault `…/tabirate-camera/旅レートカメラ_全正式仕様完成_Human決定の反映・全要求追跡索引_2026-12-03.md` | 27〜126 行（§0〜§3 冒頭）・132〜143 行・221・225 行・239〜262 行（§4）・317 行 |
| `AGENTS.md`・`AI_CONTEXT.md` | 全文（触ってはいけない領域・検収のコマンド・Human-only） |
| `app.json`・`app.config.js`・`package.json`・`eas.json` | 全文 |
| `design/world-data-architecture-2026-12.md`（作業ツリーの第2版） | 1〜118 行（用語・不変条件）・607〜772 行（§5・§6）・866〜995 行（§8・§9） |
| `design/ux01-information-architecture-2026-12.md` | 見出し一覧・107・171・288〜291・324〜325・440〜519 行 |
| `src/lib/proplus/proplus-access-core.ts`・`src/lib/plan-tier-core.ts`・`src/lib/proplus/proplus-nav-core.ts` | 全文（それぞれ 41・93・39 行） |
| `src/lib/proplus/trip-events-core.ts`・`proplus-store-core.ts` | `TripEvent`（32〜48 行）・`formatEventTime`（238 行）・export の一覧 |
| `src/hooks/use-purchases.ts` | 335〜380 行（`useProPlanDetails`） |
| `src/i18n/i18n-core.ts` | export の一覧（29・177・216 行） |
| `src/components/proplus/plan-compare.tsx` | 19 行 |
| `src/config/feature-flags.ts` | 23・27 行 |
| `modules/storekit-proof/`（`expo-module.config.json`・podspec・Swift・TS） | 全文（手本） |
| `.github/workflows/store-assets-ios.yml` | 1〜45 行・78・86・94〜96 行 |
| `TEST_CHECKLIST.md` | 見出しの一覧（最後は #132） |
| `node_modules/expo-modules-core/ExpoModulesCore.podspec` | 54 行 |
| `@bacons/apple-targets` 5.0.0 の npm の tarball（scratchpad に展開・`build/with-eas-credentials.js`・`build/target.js`・`build/with-widget.js`）と `packages/apple-targets/README.md` | appExtensions の書き込み・watch の種類・bundle ID の相対指定 |

### 10-2. 公式ページ（確認日はすべて 2026-12-03）

| 記号 | ページ | 使った所 |
|---|---|---|
| S1 | https://docs.expo.dev/versions/v56.0.0/sdk/widgets/ （Context7 `/websites/expo_dev` でも確認） | expo-widgets の設定・`groupIdentifier`・families・Button の `onPress`・`addUserInteractionListener` の制限・開発 Build が要る |
| S2 | https://docs.expo.dev/versions/latest/sdk/ui/swift-ui/modifiers/ （Context7） | `@expo/ui` の `widgetURL` |
| S3 | https://expo.dev/blog/ios-widgets-and-live-activities-in-expo （2026-06-18） | 「SDK 56 promotes expo-widgets to stable.」・watchOS の記載なし |
| S4 | https://expo.dev/blog/home-screen-widgets-and-live-activities-in-expo （2026-03-04） | SDK 55 の時点の alpha・制限 |
| S5 | https://docs.expo.dev/versions/latest/sdk/sqlite/ ・ https://docs.expo.dev/versions/latest/sdk/filesystem/ （Context7） | `Paths.appleSharedContainers` と App Group の entitlement |
| S6 | https://github.com/EvanBacon/expo-apple-targets （README：`packages/apple-targets/README.md`） | 種類の一覧・「I haven't tested all of these」・Code Signing の文・App Group の写し・要件（Xcode 16・SDK 53+） |
| S7 | https://docs.expo.dev/build-reference/app-extensions/ | `extra.eas.build.experimental.ios.appExtensions`・「(experimental support)」・bare は自動で検出 |
| S8 | https://docs.expo.dev/workflow/continuous-native-generation/ | `--no-install`・「Expo Build will not run Prebuild」 |
| S9 | https://docs.expo.dev/build-reference/ios-capabilities/ | App Groups の自動の登録と「Apple cookies authentication (running locally)」・`EXPO_NO_CAPABILITY_SYNC` |
| S10 | https://registry.npmjs.org/@bacons/apple-targets | 版の履歴（5.0.0：2026-07-17）・依存 |
| S11 | https://www.swift.org/install/windows/ | Swift 6.4.3 の Windows 版・winget・Visual Studio 2022 |
| S12 | https://developer.apple.com/documentation/swiftui/view/widgeturl(_:) （Context7 `/websites/developer_apple_de` で読んだ版） | `widgetURL` |
| S13 | https://developer.apple.com/documentation/widgetkit/adding-interactivity-to-widgets-and-live-activities （同上） | `Button(intent:)`・iOS 17・`perform()` |
| S14 | https://developer.apple.com/documentation/widgetkit/keeping-a-widget-up-to-date （同上。読んだのはドイツ語の版 `/de/`） | 1日 40〜70 回・5分・予算に数えない場合（前面・App Intent ほか） |
| S15 | https://developer.apple.com/documentation/watchconnectivity/transferring-data-with-watch-connectivity （同上） | Watch で受けたデータを共有の場所に置き、文字盤の timeline を再読み込みする見本 |
| S16 | https://developer.apple.com/documentation/watchconnectivity/wcsession （同上）と sendMessage のページ | `updateApplicationContext`・`transferUserInfo`・`sendMessage`・`isReachable` |
| S17 | https://docs.expo.dev/router/advanced/native-intent/ （Context7） | `+native-intent.tsx` の `redirectSystemPath` |
| S18 | https://docs.expo.dev/modules/appdelegate-subscribers/ ・ https://docs.expo.dev/modules/module-config/ （Context7） | `ExpoAppDelegateSubscriber`・`appDelegateSubscribers` |
| S19 | https://docs.expo.dev/config-plugins/development-and-debugging/ （Context7） | introspection の対象の一覧（メモリの上・書き出さない） |
| S20 | https://developer.apple.com/documentation/bundleresources/information-property-list/cfbundleidentifier ・ …/wkcompanionappbundleidentifier （Context7） | Watch アプリの bundle ID の形・`WKCompanionAppBundleIdentifier` |
| S21 | https://www.revenuecat.com/docs/dashboard-and-metrics/customer-profile ・ https://www.revenuecat.com/docs/subscription-guidance/how-grace-periods-work （Context7 `/websites/revenuecat`） | 猶予期間で期限が延びる・店の報告までは前の期限のまま |
