# 世界対応のデータ設計：基準通貨・対応通貨・為替の自動取得・Pro+ の旅行データ（2026-12-03・第2.4版）

正本の関係：Human 決定は Vault `AI-Workflow-System/07_project-kits/tabirate-camera/旅レートカメラ_全正式仕様完成_Human決定の反映・全要求追跡索引_2026-12-03.md` §1（D3・D5・D6・D7・D10）。機能の採用範囲は PP 正本 §4・GX 正本 §4。為替の出所の調査は `旅レートカメラ_GX14_為替レート自動取得_出所の比較・推奨_2026-12-03.md`（以下「調査」）。基準通貨の既存の設計は `design/gx05-home-currency-design.md`（以下「gx05」。**§11〜§14 は本書より優先**。本書は gx05 を覆さず、足す所だけを書く）。

**この文書は設計だけで、コード・設定・テスト・他の文書は変えていない。** 審査：§7 と DB を書く経路（§3-2・§3-3・§4-2・§4-3・§4-13。単位では W-04・W-05・W-07〜W-10）は db-guardian、金額・為替の計算と Pro+ のデータ保護（§2・§4・§5・§6）は独立検品（§8-1 の「審査」の列）。

| 項目 | 値 |
|---|---|
| 読んだ版 | 第2版：アプリ `C:\Users\envie\trc-tier-foundation`・`feat/i18n-multicurrency`・HEAD `489c7c6`（発注元の連絡による。git は使っていない）の作業ツリー。辞書（`src/i18n/dict/`）と用語表（`src/i18n/glossary/`）には別の担当の未 commit の変更があるので、**辞書は行番号ではなくキーの名前で引く**。それ以外のファイルは「作業ツリー＝HEAD」の前提で行を開き直した。中継 `C:\Users\envie\tabirate-ai-gateway-claude`（`src/api/gateway.mjs` だけ） |
| 行番号 | 本書の `ファイル:行` は上の版で実際に開いたもの。gx05 §3 の行の一覧（2026-11-28 時点）は写していない。**ファイル名だけの `index.tsx` は `src/app/(tabs)/index.tsx`（ホーム）、`index.web.tsx` は `src/app/(tabs)/index.web.tsx`、`item-detail.tsx` は `src/app/(tabs)/history/item-detail.tsx`**（同じ名前のファイルが他にもあるので） |
| 範囲 | GX-06（C4・C2・SF4 の残り）・GX-14・GX-15・GX-16・GX-19 との境界・PP-01〜PP-08・PP-12〜PP-16 のデータ・PP-20・PX-05・PX-06 |
| 範囲外 | 画面の情報設計（UX-01・`design/ux01-information-architecture-2026-12.md`）・AI 機能（PP-09〜PP-11・PX-03・PX-04）・13言語の訳文そのもの（GX-17）・地域別の数値と日付の書式（GX-18）・OCR の通貨ごとの解析（GX-19 の本体） |

## 改訂の記録

| 版 | 日付 | 内容 |
|---|---|---|
| 第1版 | 2026-12-03 | 初版（commit `48a3afc`） |
| 第2版 | 2026-12-03 | 2026-12-03 第2版：独立検品の指摘 20 件の反映（DB の番人の観点の指摘と、HX-1 の区分の見立て・発注元の進め方の判断を含む）。**§番号は変えていない**（足した小節は章の末尾の新しい番号：§6-3・§7-7・§8-3） |
| 第2.1版 | 2026-12-03 | 第2.1版（2026-12-03）：W-06 の独立検品の反映（為替の純粋な部品〈commit `8828eef`〉の「条件つき合格」の指摘）。**§番号は変えていない**。直した節は下の表 |
| 第2.2版 | 2026-12-03 | 第2.2版（2026-12-03）：W-12 の独立検品の反映（Pro+ 版 2 の純粋な core〈commit `a5d8367`〉の「条件つき合格」・中4件と小7件）。**§番号は変えていない**。直した節：INV-23・§5-2（知らない欄・コードポイントの数え方・id の重複・名前の対応）・§5-3（`full` × `empty` の射影・`empty` の意味・W-13 が守ること）・§5-4（対象が消えた・チェック済みのリマインダー）・§5-5（射影の書き出し・Watch の取り込みの条件・`at` の形と `min(op.at, now)`）・§8-1（W-13）・§9-1（D-28〜D-31） |
| 第2.3版 | 2026-12-03 | 第2.3版（2026-12-03）：W-13 の独立検品〈commit `83cb492`〉の「条件つき合格」（重大0・中5）の反映と、W-11（為替の中継）の独立検品で出た設計書の点（コードは変えない）。**§番号は変えていない**（足した小節は章の末尾：§9-5）。直した節：§4-6（中継の応答 → `FxSnapshot` の対応づけ・`rates` の欠け・503・CDN の保存は未確認）・§4-7（初めての取得は急変の検査が効かない）・§5-3（読み込みの表の 7 と `empty` の意味・保存の3段の実装と「返り値・メモリ・ファイルの一致」・掃除は出所が版 2 の本体の起動だけ・全データの削除の印まわりと削除の行の条件）・§6-3（データの無い無料の人の `read_only`）・§7-3（削除の印だけは「読めない時は無いとして扱う」を当てはめない）・§9-4・§9-5（新：後の単位へ） |
| 第2.4版 | 2026-12-03 | 第2.4版（2026-12-03）：W-13 の再検品〈commit `9fbd68f`：合格・重大0〉の指摘 N-1〜N-5 と、全部が論理削除の `upsell` の削除の反映。**§番号は変えていない**。直した節：§5-3（①「保存が確かめられない間」に Watch の取り込み・通知と射影の計画を含める＝N-1 ②「返り値・メモリ・ファイルが必ず一致」を「確かめられた時に一致。確かめられない間（`saveUnknown`）はメモリ＝前・ファイル＝新があり得るので、書き込みを止めて読み直す」へ ③`load` を呼ぶ所と、読み直しは起動の手順と同じ（印の続き・v1 の移行の保存を含み、読めないままの間だけ何も書かない）＝N-2 ④確認つきの削除も6つのファイルの新しい版を調べる＝N-3 ⑤削除の行と全データの削除を、ファイルが残る `upsell` に広げる）・§6-3 の 5・§9-4（`upsell` の項を解消）・§9-5（末尾に W-16b・W-19・W-17 の注） |

| 第2.5版 | 2026-12-04 | 第2.5版（2026-12-04）：W-09（為替の取得）の独立検品〈commit `014bb67`：条件つき合格・重大0〉の反映。**§番号は変えていない**。直した節：§4-3（為替の自動取得用の書き込み `setActiveTripAutoRate` ＝使用中・アーカイブなしの条件を足した。既にある `setTripAutoRate` は変えない）・§4-7-3・§4-7-6（実装した妥当性の確認の規則・境目・目安が無い時）・§4-7-7（新：古い取得日時は上書きしない。境目）・§4-10（同意の読み方を厳密に：版は一致・`acceptedAt` は未来を通さない）。応答の `status`・`next_update_after` を読まない理由は §4-6 |
| 第2.6版 | 2026-12-04 | 第2.6版（2026-12-04）：W-09 の確認の検品〈commit `b243dc5`：新中 2・新小 8〉の反映。**§番号は変えていない**。足した節：§4-7-7（保存済みのスナップショットは古さを見ずに旅行へ書く・保存済みに無い通貨は `no_pair`＝**今の動きを書いた**。決めていない）・§4-9（通信の最中の同意の読み直しで、置き場が読めなかった時の扱い：取り消しと区別し、試みを残す）・§4-10（設定の書き方：同意の欄と定期更新の欄を別々に書く。生の値を壊さない）・§4-3（旅行へ書く直前に相手が変わった時は失敗にしない `trip_changed`） |
| 第2.7版 | 2026-12-04 | 第2.7版（2026-12-04）：W-10a（画面の状態の純粋関数・通信しない反映・画面の操作）の追記。**§番号は変えていない**。足した節：§4-14（画面の状態の関数 `fx-screen-core`・契機 `stored` の通信しない反映・画面の操作 `useFxActions`・辞書のキーと日本語の案・本単位で決めたこと・決めていない点）。W-09 の確認の検品〈`d523764`：①②③は成り立つ・W-10 へ進んでよい〉の新指摘（新中-C・新小-9〜14・試験の不足）への対応と W-10 の画面の線を §4-14 の (8)〜(10) に足した（設定の書き込みの直列化・取り消しが書けない時の扱い・保存済みを当てる入口が拾う場面・Human が決める事）。既存の文は消していない |
| 第2.8版 | 2026-12-04 | 第2.8版（2026-12-04）：W-10a の独立検品〈`d7bed2a`：重大0・中2・小12〉の反映（W-10a2）。**§番号は変えていない**。足した節：§4-14 の (11)（開示と実際・直したこと・Human が決める事）。直した節：§4-14 の (3)（確認の「使う」は書く直前に旅行を読み直す）・(4)（辞書のキーの案 `fx.staleNotice.futureFetched`）・(6)・(10)（「取得に失敗した後は埋めない」は実際には違った：開示して Human の判断へ）。既存の文は消していない |
| 第2.9版 | 2026-12-04 | 第2.9版（2026-12-04）：W-10a2 の確認の検品〈`78f1c2b`：重大0・中1・小11〉の反映（W-10a3）。**§番号は変えていない**。足した節：§4-14 の (12)（直したこと・直した後に残る範囲の数と条件・直さない事・Human が決める事）。書き直した行：(11) の「新中-D」の行と「開示と実際」の 9（中-F の道では成り立たなかったため。実際の数と条件に合わせた）。既存のほかの文は消していない |
| 第2.10版 | 2026-12-04 | 第2.10版（2026-12-04）：W-10b（旅行の画面 `trip-edit`・`rate-setup` の為替の入口）の追記。**§番号は変えていない**。足した節：§4-14 の (13)（入口の可否・hook・「自動にする」・自動の旅行の編集・確認・辞書 54 キー・設計と違う点・自分で決めた事・Human が決める事・範囲と数）。既存の文は消していない |
| 第2.11版 | 2026-12-05 | 第2.11版（2026-12-05）：W-10b の独立検品〈`d3d439f`：重大0・中7・小23〉の反映（W-10b2）。**§番号は変えていない**。§4-14 の (13) に書き足した所：1（同値試験が見ていない形＝小-19）・2・3・4・6（61 キー）・7 の 7〜16（開示と実際：R3 の「手動のまま使う」・再取得のボタン・丸め・8〜13日前の取り直し〈**AI の決め**〉・同意の読み直しの契機・`lastFailure` の取り下げ ほか）・8（Human が決める事）・9（試験と変異の数）・**10（直さなかった事と範囲）**。**書き直した行**：(13) の 2〜4（手動の取得の条件・「自動にする」の流れ・自動の旅行の項に W-10b2 の行を足した）・9（試験と変異の数）。**書き足した行**：1（小-19）・6（辞書は 54 キーの後に 7 キー足して 61）・7 の 7〜16・8・10。既存のほかの文は消していない |
| 第2.12版 | 2026-12-06 | 第2.12版（2026-12-06）：Human の決定（2026-12-05 §3＝H-X42 の同意の管理）への対応と、その独立検品〈`b8b9d4b`〉の中-1 の反映。**§番号は変えていない**。直した所：§4-10 の「同意」の行（Pro+ の同意は**常に未選択から始まる「使う／使わない」の明示の選び**・既定 on は無い・**取り消しと、定期更新の選びの無い同意〈Pro の同意〉は `periodicUpdate` の欄を消す**）・§4-14 の (9)-5・(10)・(11) の小-7 の行・(12) の置き場の読みの文と格子の数（P）。直した行は、§4-10 の「同意」と「設定の書き方」・§4-14 の (9)-5・(10)・(11) の 6・`readView`／`saveConsent` の行・小-7／小-14／小-16 の行・(12) の置き場の読みの文と格子の数。**それ以外（§4-9 など・(13) 以降）は、この版では見直していない**（古い記述が残っていれば、実装〈`src/lib/fx/`〉と試験が正） |
| 第2.13版 | 2026-12-24 | AW-10 の独立検品の直し：進んだ時計の操作が同じ回に同じ欄を変える時は、元の `at` が後の方を勝たせる。**§番号は変えていない**。直した節：§5-5・D-31 |

第2.1版（W-06 の独立検品の反映）→ 直した節：

| 点 | 要点 | 直した節 |
|---|---|---|
| 未来の取得日時（条件） | 端末の時計を戻す・壊れた取得日時で、古さの期限が効かない（未来の値が何年でも `fresh`） | §4-7-1（取得日時・受け取り日時の範囲）・§4-8（未来の値の扱い）・§4-2-3（`resolveTripRate` も同じ結果） |
| 保存済みの値の読み込み | USD の規則が取得の検査と違う／表に無い通貨の扱い／値の範囲 | §4-2-1（読み込みの規則）・§4-7-1 |
| 値の大きさ | `1e308`・`5e-324` のような桁違いの値 | §4-7-1・§4-2-2（`auto_rate` の読み方） |
| 模擬の出所 | 本番の Build に模擬の値が入り込まない | §4-6・§4-7-1 |
| 基準通貨 H の比べ方 | 組の比較は正規化した H（読む側）／書く側は生の値の一致 | §4-2-2・§4-3（読む側と書く側の違い）・§4-13（T-FX-9） |
| 急変の判定 | 読み方を1つに決める・境目の式 | §4-7-2・§4-7-3 |
| 型・import | core は通貨コードを文字列として扱う・import の表の抜け | §4-2-1・§4-2-3・§4-11 |
| 契機の間隔・識別子 | `create` にも60秒の間隔・Pro+ の識別子 `'pro_plus'` | §4-9・§4-5 |
| 保存の可否の条件 | `rate <= 0` では NaN・文字列を止められない | §1-3（INV-12）・§4-2-4・§4-13（T-FX-6）・§8-1（W-07） |
| 国旗の表 | `Partial` にしても既存7通貨の行は固定する | §2-4 |

第2版の指摘 → 直した節：

| 指摘 | 要点 | 直した節 |
|---|---|---|
| 1（重大） | `auto_*` がどの組（L・H）の値かを持たず、別の組のレートが使われ得る | §1-1・§1-3（INV-08・INV-21・INV-22）・§3-3・§4-2-2・§4-2-3（R1〜R5）・§4-3・§4-7・§4-13・**§7-1（最終の列の一覧）**・§7-5・§7-6（M-7・M-8）・**§7-7（旧 Build が書き得る状態の表）**・§8-1（W-05 と W-08 の分け方） |
| 2（重大） | 読み込みが `blocked` の時に掃除が全添付を消し得る | §1-3（INV-23）・§5-3・§5-4・§5-5・§7-4・§7-6（J-6） |
| 3 | 自動の旅行の編集画面（保存できない・入れた値が使われない） | §4-2-3・§8-1（W-10） |
| 4 | DB を書いた後に `activeTrip` を更新する規則が無い | §4-3・§4-9・§4-11・§8-1（W-09） |
| 5 | `resolveTripRate` の `now` が描画時と保存時で違い得る | §1-3（INV-12）・§3-4・§4-2-3・§4-2-4・§4-13（T-FX-6） |
| 6 | Web のホームの予備レートへの落ち方 | §4-2-4・§9-3 |
| 7 | Web の読み込みが v8 の欄を落として書き戻す | §3-6・§4-2-2・§4-2-4・§4-13（T-FX-7）・§8-1（W-07・W-08） |
| 8 | 円の旅行で丸めない自動の値が表示される | §4-2-3（表示の規則）・§4-2-4（CSV の扱い） |
| 9 | v2 の最初の保存の途中で落ちると v1 が見えない | §5-3・§7-6（J-1・J-4） |
| 10 | PX-06 の削除の順 | §5-3・§7-3（途中で落ちた時の続き）・§7-4・§7-6（J-7） |
| 11 | 権限の検査が保存の入口に無い・`blocked` の時に削除へ届かない | §1-3（INV-24）・§6-1・§6-3（新）・§8-1（W-12・W-13） |
| 12 | OCR の門の置き場が事実と違う | §2-7・§8-1（W-02） |
| 13 | v1→v2 で検査を厳しくすると `blocked` で固定される | §5-2・§7-6（J-5） |
| 14 | 画面から `fx-source*` を import できる | §1-3（INV-10）・§4-11 |
| 15 | W-03 で落ちる既存テスト・`CURRENCY_CODES` の並び | §1-3（INV-06・INV-07）・§2-3・§2-8 |
| 16 | 記号の配置の規則の適用範囲 | §2-5（数とつなぐ所に当てる。**入力欄の横に記号だけを出す5か所は直さない**：理由は §2-5） |
| 17 | 行番号・参照の誤り | 全体を HEAD `489c7c6` で開き直した（`settings.tsx:191-192,245`・`trip-created.tsx:27,67-68`・`deletePlace` は `:78-91`・§3-3 の誤参照）。辞書は行番号を引かない形へ |
| 18 | 円の前提の表の漏れ | §3-5（指摘の `trip-create.tsx:187` は色の指定で該当しないので、`:186`・`:190`・`:197` を引いた） |
| 19 | 旧 Build へ戻した時の見え方 | §7-5・§7-7 |
| 20 | W-09・W-10 の審査 | §8-1（db-guardian を足した） |
| HX-1 | 区分・戻せなくなる点・H-P5 との関係・branch の分け方 | §8-1（branch の列）・§8-3（新）・§9-2（HX-1） |

第2版で足した点（PP-12〜PP-16 の設計書 `design/pp12-16-widgets-watch-design-2026-12.md` §9-1 に挙がった食い違い。番号は同書 §9-1 の番号。要求の正本は PP 正本）：

| 点 | 要点 | 正とした設計書 | 直した節 |
|---|---|---|---|
| PP12-16 #1 | Watch に送る形（「射影と同じ形」では PP-14-A を満たせない） | pp12-16（`WatchContextV1`） | §5-5（表の 1）・D-27・§9-3 #23 |
| PP12-16 #2 | ウィジェットの件数が systemLarge に足りない | pp12-16（各10件） | §5-5（表の 2）・D-27・§9-3 #24 |
| PP12-16 #3 | 後勝ちが行の `updatedAt` と比べるので、題名の変更の後の Watch のチェックが負ける | 本書（欄ごとの時刻に変えた） | §5-2（`checkChangedAt`・`doneChangedAt`）・§5-5（競合の規則）・D-17・W-12・§9-3 #25 |
| PP12-16 #4 | 完了を戻す操作が無い | 本書（`uncomplete_reminder` を足した） | §5-5・§6-2・D-17・W-12・§9-3 #26 |
| PP12-16 #5・#8 | PX-06 の `ops/`・Watch の控え／URL の scheme | pp12-16 の具体化を取り込んだ／実際の値（`travelratecameraapp`・`travelratecameraappdev`） | §5-3（PX-06 の手順 6）・§5-5・§9-3 #27 |

## 0. 用語

| 語 | 意味 |
|---|---|
| L（現地通貨） | 旅行の `trips.base_currency`。値札の通貨 |
| H（基準通貨） | 旅行の `trips.target_currency`。換算先。記録の基準通貨は gx05 §11 C1 の副問い合わせ（`history.ts:54`）で行に載る `home_currency` |
| レート r | 「1 L あたりの H」。既存の `manual_rate`・`rate_used` と同じ向き（gx05 §1） |
| 国内 | L＝H。換算しない（`home-currency-core.ts:82-86` の `isDomesticTrip`） |
| スナップショット | 為替の1回の取得の結果（USD を基準にした通貨ごとのレートと日付・出所・取得日時）。§4-2 |
| 自動の値 | スナップショットから作った旅行のレート。v8 で足す `trips.auto_rate` に、**どの組（L・H）の値か**（`auto_rate_local`・`auto_rate_home`）と出所・日付と一緒に入れる（§4-2-2）。**`manual_rate` には入れない** |
| 方式 | 旅行のレートの持ち方。手動（`rate_mode` が NULL か 'manual'）／自動（'auto'） |
| 組（自動の値の） | 自動の値をどの (L・H) で作ったか。`auto_rate_local`・`auto_rate_home`（§4-2-2） |
| 旧 Build | v8 の列を知らない Build（v7 以前のコード）。v8 の DB を開いても動くが、v8 の列を読み書きしない（§7-7） |
| 今の branch・v8 の branch | `feat/i18n-multicurrency` と、そこから切る v8 の列のための branch（§8-3・§9-2 HX-1） |
| アクセス | Pro+ の権利の状態。`proplus-access-core.ts:12-18` の `hidden`・`upsell`・`read_only`・`full` |

## 1. 前提と不変条件

### 1-1. 既存の保存値の意味（変えない）

| 保存先 | 値 | 意味（gx05 §1 の拡張後） | 既存の行 |
|---|---|---|---|
| `trips.base_currency` | TEXT NOT NULL DEFAULT 'USD'（`schema.ts:37`） | 旅行の現地通貨 L | 変わらない |
| `trips.target_currency` | TEXT NOT NULL DEFAULT 'JPY'（`schema.ts:38`） | 旅行の基準通貨 H | すべて 'JPY'（書く経路がまだ無い。`trips.ts:46-58` の `insertTrip` は列を指定しない） |
| `trips.manual_rate` | REAL NOT NULL DEFAULT 0（`schema.ts:39`） | **利用者が入れた**レート（1 L あたりの H）。**自動の処理は書かない**（INV-08）。v8 の後、自動の旅行（`rate_mode='auto'`）では常に 0＝「手入力の値なし」（INV-21） | 変わらない（v8 より前の行はすべて手動） |
| `trips.budget_jpy` | REAL | 予算（H） | 変わらない |
| `conversion_history.currency`・`foreign_amount` | | 記録の現地通貨とその額 | 変わらない |
| `conversion_history.jpy_amount` | REAL | 記録の基準通貨の額（H は記録の旅行の `target_currency`。旅行なしは 'JPY'） | H='JPY' なので円の額のまま |
| `conversion_history.rate_used` | REAL | 保存時の 1 L あたりの H。**保存の後は誰も書かない** | 変わらない |
| `exchange_rates.rate` | REAL | 1単位あたりの円（円を軸にした手入力の予備の表）。書くのは H='JPY' かつ L≠'JPY' の時だけ（gx05 §12-1 S1） | 変わらない。**為替の自動取得は書かない**（INV-08） |
| v8 で足す列（`trips` に7つ・`conversion_history` に4つ） | すべて NULL を許す・既定値なし | **§7-1 の表が正本**（列名・型・意味・書く関数・読む関数） | 全行 NULL |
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
| INV-01 | **保存済みの記録の `currency`・`foreign_amount`・`jpy_amount`・`rate_used` を、為替の取得・更新・方式の切り替え・プランの変更・通貨の追加・既定の基準通貨の変更・Pro+ の操作のどれも書き換えない**（書き換えてよいのは既存の記録の編集 `updateAmount`〈`history.ts:280-294`・利用者の操作〉だけ） | ①SQL の実行：記録を入れた v7 の DB を v8 へ移行し、§4-13 の全経路の関数を実行して、前後で `SELECT * FROM conversion_history ORDER BY id` が `deepEqual`（v8 で足した4列は移行の後の値で比べる）②静的：`src/` の SQL の文字列のうち `UPDATE conversion_history` を含むものに `rate_used`・`rate_source`・`rate_date`・`rate_provider`・`rate_fetched_at` が出ない |
| INV-02 | 過去の記録を今のレートで再計算しない。記録の表示・集計・CSV は保存値だけから作る | ①静的：記録の表示・集計の関数（`utils/format.ts`・`utils/home-currency-core.ts`・`utils/budget-core.ts`・`lib/csv-export-core.ts`・`utils/analytics-core.ts`）が `lib/fx/` を import しない ②スナップショットと旅行の自動の値を変えた前後で、同じ記録の表示の文字列が同じ |
| INV-03 | 既存のすべての行は H='JPY' のまま（移行が `target_currency` を書かない） | v2・v3・v7 の DB を v8 へ移行し、`target_currency` が全行で移行の前と同じ |
| INV-04 | **移行は足すだけ**。v8 は §7-1 の18列の `ALTER TABLE … ADD COLUMN`（NULL を許す・既定値なし）と `PRAGMA user_version` だけ。`UPDATE`・`DELETE`・`DROP`・表の作り直しをしない。JSON は新しいファイルを作り、v1 のファイルを書き換えない | ①静的：v8 の関数の SQL の文字列に `UPDATE`・`DELETE`・`DROP`・`RENAME`・`NOT NULL`・`DEFAULT` が無い ②SQL の実行：移行の前の全列の値が全行で同じ・新しい列は全行 NULL ③JSON：v1 のファイルのバイト列が移行の前後で同じ |
| INV-05 | `FREE_LIMITS` の数値と scope を変えない。定義は `limits.ts` の1か所 | 既存のテスト＋静的：`FREE_LIMITS = {` の定義が `src/` に1か所 |
| INV-06 | **既存7通貨の定義（コード・記号・小数の桁）と並び（`CURRENCY_CODES` の先頭7つ）を変えない。通貨の表から通貨を消さない（足すだけ）** | ①7通貨の行と並びが固定値と同じ ②一度公開した通貨コードの一覧（テストの中に固定）が表に全部ある |
| INV-07 | 基準通貨が円の旅行・円だけの利用者の**保存の4つの値（`currency`・`foreign_amount`・`jpy_amount`・`rate_used`）・集計・CSV・金額とレートの書式**は1文字も変わらない（gx05 §14-2-6）。**意図した追加は除く**：v8 の後の新しい記録の出所の4列（§4-2-4）・記録の詳細の出所の行（「（手動）」など）・自動の値で保存した記録の CSV のレートの桁（§4-2-4） | 既存の回帰テスト（`save-values-core.test.mjs`・`csv-export-home.test.mjs` ほか）がそのまま通る＋通貨の表示の格子比較（§2-8）。**ただし7通貨の一覧そのものを固定しているテスト（§2-8-5 の一覧）は W-03 で直す**（直す前と同じ7通貨の値を固定する形に保つ） |
| INV-08 | **自動の処理（為替の取得・更新）は `trips.manual_rate` と `exchange_rates` を書かない**。自動の値（§4-2-2 の6列）を書くのは §4-3 の関数だけで、**どの組（L・H）の値かを値と同じ1文で書く**。更新は旅行の L・H が取得した時の組と同じ時だけ（条件つきの1文）。手動→自動の切り替え（利用者の操作）は同じ1文で `manual_rate` を 0 にする（INV-21。前に入れた値は消えるので、確認の画面でそう伝える） | ①SQL の実行：自動の更新の後で `manual_rate`・`exchange_rates` の全行が同じ ②旅行の L を変えた後に古い組で更新を流すと `changes = 0` |
| INV-09 | 無料版と「自動取得を使わない」設定（未選択を含む）では外部通信が0回 | `FxSource.fetchLatest` を spy にして、無料版・設定 off・未選択で全契機（§4-9）を流し、呼び出しが0回 |
| INV-10 | OCR・換算・保存・表示のたびに外部 API を呼ばない。通信は §4-9 の契機だけ | 静的：①`lib/fx/fx-source*` を import してよいのは `lib/fx/fx-service.ts` とテストだけ ②`lib/fx/fx-service` を import してよいのは `hooks/use-fx*.ts` だけ ③`src/app/(tabs)/*`・`src/components/camera/*`・`src/components/live-text/*`・`src/utils/*` は `lib/fx/fx-*` の通信の側（`fx-source*`・`fx-service`・`fx-storage`）を import しない（純粋な core は可）。契機の判定は純粋関数で、§4-9 の表の全組をテスト |
| INV-11 | クロスレートは1つのスナップショットの値だけで作る。出所・取得の違う値を混ぜない | ①型：`crossRate(snapshot, L, H)`・`pairFromSnapshot` はスナップショットを1つだけ受け取る ②SQL の実行：取得（模擬の出所）→ 旅行へ反映の後、旅行の自動の値の6列が、kv に保存した**同じ1つの**スナップショットから `pairFromSnapshot` で作った値・組・`provider`・`fetchedAt` と一致する（前回のスナップショットと値を変えて流し、混ざれば不一致になる） |
| INV-12 | 記録の `rate_used` と出所は、**画面が描画で作った1つの `resolved`**（`resolveTripRate` の結果）から作る。保存の関数の中で `resolveTripRate` を呼び直さない。国内でなく、`typeof rate === 'number' && Number.isFinite(rate) && rate > 0` でなければ（`NaN`・文字列・0 以下）保存しない | ①純粋関数が `rate` と `provenance` を1つの戻り値で返し、保存の4つの値の関数がそれだけを受け取る（§4-2-4）。3経路それぞれのテスト ②T-FX-6（§4-13） |
| INV-13 | 記録が1件でもある旅行の `target_currency` は変わらない（決定C・C2）。保存の直前に基準通貨を読み直す（決定D・SF4） | gx05 §14-3 の回帰テストの一覧（本書は条件を変えない。§3-3 で SET の列だけ増える） |
| INV-14 | Pro+ の失効でデータを消さない・書き換えない。失効の後は閲覧のみ。**どの種類の Pro+ のデータが残っていても閲覧のみになる**。読み込みが `blocked` の時もデータありとみなす（§6-3） | `hasAnyProPlusData` が v2 の全種類（場所・予定・メモ・持ち物・買い物リスト・リマインダー・添付）の生きている行で true になる（今は場所と予定だけ：`proplus-store-core.ts:55-57`）＋`blocked` の時のアクセスのテスト |
| INV-15 | 読めない・新しい版の Pro+ のファイルを上書きしない。読める v2 がある時・v2 の `.bak` がある時に v1 へ戻らない（v1 から移行してよい条件は §5-3 の1つだけ） | §7-6 の J-1〜J-5 |
| INV-16 | 記録（`conversion_history`）と Pro+ のデータを混ぜない。買い物リストは記録ではない（PP-06）・予定は記録に入れない | 買い物リスト・持ち物・メモの操作の前後で、記録の件数・旅行ごとの合計・分析の値が同じ |
| INV-17 | 添付のファイルは `documentDirectory/proplus/attachments/` の下に**相対パス**で持つ。データ（JSON）の削除を保存した後でファイルを消す。記録の写真（`documentDirectory/photos/`・`image_uri`）・OCR の画像と混ぜない | パスの検査（相対・`..` を含まない・`attachments/` で始まる）＋削除の順のテスト（保存に失敗するとファイルが残る） |
| INV-18 | 通知はアクセスが `full` の時だけ予約する。`full` でなくなったら次の起動・前面復帰で全部取り消す | 予約の差分を作る純粋関数のテスト（アクセスの4状態 × リマインダーの状態） |
| INV-19 | ウィジェット・Watch へ出すデータはアクセスに従う。`full` 以外の時は中身（項目名・予定）を出さない。アプリが開かれない間は射影の `validUntil` を過ぎたら受け手が `locked` として扱う（pp12-16 §3-4） | 射影の関数のテスト（`full` 以外は項目の配列が空・題名が無い・`validUntil` が入る） |
| INV-20 | 新しい画面の文言は辞書のキーで書く（GX-13） | 既存の `ja-literals.test.mjs`（基準値を増やさない） |
| INV-21 | **新 Build の書き手は、①`rate_mode='auto'` の行の `manual_rate` を常に 0 に保つ**（自動にする関数は同じ1文で 0 を書き、`updateTrip` は自動の行への `manual_rate`・`base_currency` を拒む）。②自動の値の6列は同じ1文で全部書く（全部に値か全部 NULL）③`rate_mode` が 'auto' でない行の6列は NULL。したがって自動の行で `manual_rate > 0` なのは v8 を知らない書き手（旧 Build）が入れた値で、§4-2-3 の R3 で「手動」と読む | SQL の実行：新 Build の全部の書き手（`insertTrip`・`switchTripToAuto`・`switchTripToManual`・`setTripAutoRate`・`changeAutoTripLocalCurrency`・C2 の関数・`updateTrip`。Web の同じ経路も）を、新 Build が作った行だけから始めて任意の順で流した後、`SELECT COUNT(*) FROM trips WHERE rate_mode = 'auto' AND manual_rate <> 0` が 0、②③を破る行が 0（旧 Build の状態から始める場合は §4-13 T-FX-8） |
| INV-22 | **自動の値は、その組（`auto_rate_local`・`auto_rate_home`）が旅行の今の `base_currency`・`target_currency` と同じ時だけ使う**。別の組の値は、どの経路で行が変わっても換算・保存に使われない | `resolveTripRate` の性質テスト：§7-7 の全行（旧 Build が書き得る L・H・`manual_rate` の全組）で、組が違う時に `rate === auto_rate` かつ `provenance.source === 'auto'` にならない。M-7（SQL の実行） |
| INV-23 | Pro+ の添付の掃除・通知の予約（足す側・差分の取り消し）・射影の**中身**の書き出し・Watch の操作の取り込み（`ops/` のファイルを消すこと）は、**読み込みが `ok` の時だけ**動かす（`blocked`・読み込み中は動かさない。`empty` は動かさないが、**アクセスが `full` の `empty` では、中身が空で `locked: false` の射影を書くこと（§5-5）と、OS に残った自分の番号の通知の予約を全部取り消すこと（§5-4・W-16b・2026-12-24）だけは行う**）。全部の取り消しと `locked` の射影は読み込みに依らない。**`empty` は「v1・v2 の本体と `.tmp`・`.bak` が全部無い時」か「PX-06 の直後」だけ**で、読み込みの失敗は必ず `blocked`（`empty` に丸めない） | J-6：`blocked` の各理由で、掃除の後に `attachments/` のファイルが1つも減らない・予約が増えない・射影を書かない・`ops/` を消さない。`empty` で掃除・予約・`ops/` の削除をしない（`canDrainWatchOps` は `full` × `ok` だけ真）。`full` × `empty` の射影は配列が空で `locked: false` |
| INV-24 | Pro+ のデータの書き込みは、store の入口（`apply`）でアクセスを検査する（`full` だけ）。例外は PX-06 の全削除（§6-3） | store のテスト：`read_only`・`upsell`・`hidden` で全操作が拒まれ、データとファイルが変わらない |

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
- **並び（決定）**：表のキーの順＝`CURRENCY_CODES` の順。**既存の7通貨を今の順（USD・KRW・TWD・THB・EUR・GBP・JPY：`currencies.ts:15-23`）のまま先頭に置き、追加の26通貨はコードのアルファベット順で後ろに足す**。`CURRENCY_CODES`（`:56`）・`FOREIGN_CURRENCY_CODES`（`:59`）の先頭の並びが変わらないので、既存の画面の並び（一覧で選ぶ画面・通貨チップの順）と、並びを固定しているテストの先頭7つは変わらない（INV-06）。§2-1 の表の並びは説明の順で、コードの順ではない
- 表の欄（足すもの）：`isoMinorUnits`（照合用）・`placement: 'prefix' | 'suffix'`・`rateExampleJpy`（今の `RATE_INPUT_EXAMPLE`〈`currencies.ts:78-86`〉を表へ移す。桁感だけの例で実勢ではない）・`region`（ISO 3166 の国コード。ECB の有無や国旗の代わりの表示に使う。EUR は 'EU'）
- 実行時の判定 `isCurrencyCode(x: unknown): x is CurrencyCode`（`Object.prototype.hasOwnProperty.call(CURRENCIES, x)`。`normalizeHomeCurrency`〈`home-currency-core.ts:24-28`〉と同じ書き方）を `currencies.ts` に置く
- 表に無い L への備え：`base_currency` には読み取りの正規化が無く、表に無い値を読むと `CURRENCIES[code].decimals`（`money-core.ts:22-24`）で落ちる。INV-06（消さない）で表に無い値は起きないが、版を戻した端末などのために、表示の入口 `currencyOf(code)` を置き、表に無いコードはコードの文字だけを記号にした仮の定義（桁 2）で表示し、その旅行では保存させない（`isCurrencyCode` で判定）

### 2-4. `Record<CurrencyCode, …>` の網羅が要るファイル（HEAD `489c7c6` の grep）

| ファイル:行 | 今 | GX-16 での扱い |
|---|---|---|
| `src/constants/currencies.ts:15` `CURRENCIES` | 7行 | 表から導く（§2-3） |
| `src/constants/currencies.ts:26` `CURRENCY_NAME_KEYS` | 7行 | `currency.name.${code}` の型（テンプレートの型）で全コードを作る。辞書に全コードのキーが要る（§2-6） |
| `src/constants/currencies.ts:78` `RATE_INPUT_EXAMPLE` | 7行 | 表の `rateExampleJpy` へ |
| `src/constants/flags.ts:8` `FLAG_IMAGES` | `Record`・PNG 7枚（`assets/flags/` は7枚だけ） | `Partial<Record<…>>` にする（**既存7通貨の行は、テストで固定する**：7通貨それぞれの `FLAG_IMAGES` の行が今の PNG を指し続けること。テストは別の担当が実装中）。`flags.ts:3-6` に「PNG を編集・追加しない」とあるので、**画像の無い通貨は `CurrencyFlagImage`（`CurrencyFlagImage.tsx:20-29`）でコードの文字の小さな札を出す**（絵文字の `flag` は端末で見た目が揃わないので使わない）。PNG を足すかは画面の設計（UX-01）の判断として分ける |
| `src/app/(tabs)/calendar/index.tsx:44` `FLAG_IMAGES`（写し）・`:58` `FLAG_IMAGE_COMPACT_CURRENCIES` | `Partial` | 写しを消して `flags.ts` を使う。画像の無い通貨は同じ札 |
| `src/config/ocr-languages.ts:9` `CURRENCY_OCR_LANGUAGES` | `Record`・7行・「推測で追加しない」 | `Partial` にし、無い通貨は `['en-US']`。**値を決めるのは GX-19**（§2-7） |
| `src/config/translation-languages.ts:17` `CURRENCY_TRANSLATION_SOURCE` | `Record`・7行 | `Partial` にし、無い通貨は `null`（翻訳しない）。言語を決めるのは GX-09・GX-19 |
| `src/db/queries/rates.ts:16-21` `getAllRates` | `CURRENCY_CODES` から作る | 変えない（自動で33通貨になる。予備の表は円を軸のまま） |
| `src/stores/rate-store.ts:8-10` `DEFAULT_RATES` | `FOREIGN_CURRENCY_CODES` から作る | 変えない |
| 辞書 `src/i18n/dict/*.ts` の `currency.name.*` | 7キー × 13言語。辞書の束（`dict/index.ts`）には13言語とも登録済み | 33キー × 13言語（§2-6） |

一覧で選ばせている所：`trip-create.tsx:158`・`trip-edit.tsx:263` は `CURRENCY_CODES.map` で全通貨のボタンを並べる。33通貨では並べきれないので、「よく使う通貨（使用中の旅行・既定の基準通貨・端末の地域の通貨・最近使った通貨）」＋「すべての通貨」→ 既存の検索つきの画面 `currency-select.tsx`（`:21` で `matchesCurrencyQuery`）にする。ホームの通貨チップ（`index.tsx:844`・`index.web.tsx:115` の `currencyChipAction(…, FOREIGN_CURRENCY_CODES)`）は旅行の外では順に回すので、32通貨では回さず `currency-select` を開く。画面の形は UX-01 の判断で、データは変えない。

### 2-5. 記号の重複と表示の規則

- **規則1：記号は表の中で重ならない**（テストで全行の `symbol` が異なることを固定）。`$` は USD だけ、`¥` は JPY だけ。他の `$` の通貨は `HK$`・`S$`・`A$`・`CA$`・`NZ$`・`MX$`・`R$`・`NT$`（既存）。人民元は `CN¥`。`kr` の3通貨はコード（`SEK`・`NOK`・`DKK`）
- **規則2：記号が文字で終わる時（`CHF`・`Rp`・`RM`・`AED`・`SAR`・`R`・`SEK`…）は記号と数の間に改行しない空白（U+00A0）を入れる**。`placement: 'suffix'`（PLN・CZK・HUF）は数の後に空白と記号。既存7通貨の記号はどれも文字で終わらず `prefix` なので、`formatMoney`（`money-core.ts:144-152`）・`formatForeign`（`format.ts:30-37`）・`formatJpy`（`format.ts:21-24`）の出力は1文字も変わらない（INV-07）
- **規則2を当てる所（記号と数を直接つなぐ所。W-03 で上の書式の関数へ寄せる）**：`calendar/index.tsx:568`（`{c.symbol}{item.foreign_amount.toLocaleString()}`）・`index.tsx:1358`（`{c.symbol}{selectedPrice}`）・`index.tsx:1404`（価格の候補）・`rate-setup.tsx:150`（換算の例）・`trip-create.tsx:197`（作成の確認の文）・`format.ts:173` の `formatAxisLabelsForHome`（グラフの軸）。静的テスト：`.symbol}{` と `` symbol}${ `` の形（記号の直後に数の式が続く書き方）が `utils/format.ts`・`utils/money-core.ts` の外に無い
- **直さない所（理由つき）**：入力欄の横に記号（とコード）だけを札として出す所＝`index.tsx:1740`・`index.web.tsx:239`・`trip-edit.tsx:296`・`converter.tsx:326`・`history/item-edit.tsx:606`。数とつながらないので、空白・後置の規則が効かない（後置の通貨でも欄の前の札として読める）。`index.tsx:1285` の `` `${homeSymbol(homeCurrency)}—` ``（額が無い時の印）と、記号だけを返す `homeSymbol`（`format.ts:88`）も変えない
- 3桁の区切りは今のまま `en-US` の `,`（`money-core.ts:136`）。地域ごとの区切り・記号の位置の言語別の変更は GX-18（本書では変えない）
- 退けた案：「その組（L・H）で重なる時だけ `US$` などに変える」。理由：分析・カレンダーのように基準通貨の違う額を並べる画面では組が1つに決まらず、同じ記号が別の通貨を指す。表で一意にすれば文脈に依らない
- レートの文は今どおりコードで書く（`describeRate` の `1 USD = 1,370 KRW`・`money-core.ts:183-198`）。基準通貨が円の旅行の `formatRate`（`format.ts:43-52`）は変えない

### 2-6. 通貨名の辞書キー

- キー：`currency.name.<CODE>`（33個）。値は「その言語での通貨の正式な名前」。13言語の辞書に全部要る（GX-03 の検査）
- **既存の矛盾（直す）：`currency.name.JPY` の値が13言語とも「国内」を含む**（ja「円（国内）」・en「Yen (domestic)」・zh-Hant「日圓（國內）」ほか。辞書には別の担当の未 commit の変更があるので行番号は引かない）。これは「円＝基準通貨＝国内」を前提にした文で、基準通貨が円でない利用者（訪日客）には誤り
  - 直し方：`currency.name.JPY` を素の名前（ja「円」・en「Yen」…）にし、新しいキー `currency.label.domestic`（ja「{name}（国内）」・en「{name} (domestic)」…）を足す。選ぶ画面は `getCurrencyLabel(code, home, t)` ＝ `code === home` なら `t('currency.label.domestic', { name })`、それ以外は名前
  - 守ること：**H='JPY' の時の JPY の表示は13言語とも今と同じ文字列**（テスト：W-03 の直前の辞書の `currency.name.JPY` の値をテストに写して固定し、新しい関数の H='JPY' の出力と言語ごとに比べる）。各言語の「国内」の括弧の形は今の値から写す
  - 他の通貨も H と同じなら「（国内）」が付く（米国の利用者が米国を旅行する時の USD）
- 検索（`matchesCurrencyQuery`・`currencies.ts:45-53`）は素の名前で引く（「国内」では引けなくなる。影響は小さい）

### 2-7. OCR の記号の解釈との境界（GX-19 へ渡す所）

事実：`extract-prices.ts:238` の `extractPriceReadings` は JPY・KRW・THB・TWD・GBP・EUR だけ専用の分岐（`:242-293`）を持ち、それ以外は USD 型の小数の解析（その後の既定の分岐）に流す。追加の通貨には「.」を3桁の区切りに使う通貨（IDR `Rp25.000`・VND `25.000₫`・TRY・BRL・DKK など）があり、USD 型で読むと `25.000` が 25 と読まれ、そのまま候補になる。ライブの換算の `detectCurrencyMarkers`（`live-text-core.ts:1527-1540`）は `元` を TWD（`:1530`）、`¥` を JPY と決めている（CNY と重なる）。

価格の解析を呼ぶ所（HEAD で開き直した）は6ファイル・7か所で、**すべて `extract-prices.ts:343`（`extractPriceCandidates`）か `:351`（`extractConfidentPriceCandidates`）を通り、その中で `extractPriceReadings`（`:238`）を呼ぶ**：`index.tsx:634`（メインカメラ）・`LiveTranslationCamera.tsx:220`・`PhotoTranslationPanel.tsx:99`・`SmartCameraLayer.tsx:80`・`use-photo-translation.ts:159`・`ocr-benchmark.ts:131,143`。

**決定（GX-16 と GX-19 の境界）**：

1. **門は `extractPriceReadings` の入口の1か所に置く**：`ocrPriceReadingEnabled(currency)`（今の7通貨だけ true。`extract-prices.ts` から export）が偽なら空の配列を返す。理由：上の全部の呼び手が必ずここを通るので、呼び手を1つ忘れて翻訳ページ・スマートカメラで USD 型の誤読を出す危険が無い。呼び手ごとに置く案は、新しい呼び手が増えるたびに漏れ得るので退けた
2. メインカメラ（`index.tsx`）は同じ `ocrPriceReadingEnabled` を見て、偽の時に「この通貨の値札の自動読み取りは準備中です。金額を入力してください」（辞書キー `camera.ocrUnsupported.*`）を出す。翻訳ページ・スマートカメラは価格の換算を出さないだけ（案内は出さない）
3. これは GX-19 の最初の一手（W-02）で、**追加の通貨を利用者に出す前に入れる**
4. 通貨ごとの解析（区切り・記号・単位の語）は GX-19 の本体（W-20）。1通貨ずつ、実際の値札の文字列の見本でテストを置いてから `ocrPriceReadingEnabled` を true にする
5. `ocr-languages.ts`・`translation-languages.ts` は §2-4 のとおり既定値で網羅だけを満たす。認識の言語・翻訳の元の言語の値は GX-19・GX-09 が決める
6. `detectCurrencyMarkers`（ライブの換算）は GX-19 で「旅行の L が CNY なら `元`・`¥` は CNY」にする。それまで追加の通貨の旅行ではライブの換算を出さない（gx05 §12-2 S9 の「訪日客の換算は GX-09 で扱い、それまで出さない」と同じ扱い）

回帰テストの形：既存7通貨では `extract-prices` の全既存テストがそのまま通る／`ocrPriceReadingEnabled` が7通貨だけ true／追加の通貨（例：IDR に `Rp25.000`）で `extractPriceCandidates`・`extractConfidentPriceCandidates` が空の配列を返す。

### 2-8. 既存7通貨の保存値と表示が変わらないことの確かめ方

1. 表のテスト：7通貨の `code`・`symbol`・`decimals`・`placement` と並びが固定値と同じ（INV-06）
2. 書式の格子比較：`formatMoney`・`formatHomeAmount`・`formatForeign`・`formatJpy`・`formatTripRate`・`formatShortRate`・`formatManualRate`・`formatAxisLabelsForHome` を、7通貨 × 額の格子（0・小数・0.5 の境目・大きい額・負）で、変更の前の commit の関数の出力と文字列で比べる（gx05 の段階 d と同じ「切り出す前の式と `Object.is`」の方式）
3. 保存の4つの値：`save-values-core.test.mjs`（commit `1bf69ce` の式との比較）がそのまま通る
4. 基準通貨の正規化：今は有効でない値（`'XYZ'`・`'jpy'`・空文字など）が引き続き 'JPY' になる。**`history-home-currency.test.mjs:202` は `'CNY'` を「無効な値」の例に使っているので、CNY を足すと前提が崩れる**。ISO の「通貨なし」の `'XXX'` と試験用の `'XTS'`（どちらも表に足さない）に置き換える（W-01 の作業）
5. **W-03（26通貨を足す）で直すテスト**（`*.test.mjs` を `CURRENCY_CODES`・`FOREIGN_CURRENCY_CODES`・`.length, 7`・7通貨を並べた配列で grep した結果）：

| テスト | 何を固定しているか | W-03 での直し方 |
|---|---|---|
| `src/utils/money-core.test.mjs:28-29` | 通貨の数 7・方向つきの組 42 | 数は表から（33・1056）。既存7通貨の組の値は別に固定 |
| `src/utils/money-core.test.mjs:239-242` | 全通貨の桁の対応表（7通貨の固定の値） | 既存7通貨の桁は固定のまま、追加の26通貨は §2-1 の表の値で別に固定 |
| `src/i18n/gx08b-names.test.mjs:173` | `CURRENCY_CODES` の完全一致（7通貨） | 先頭7つが今の順であること（INV-06）＋全体が33 |
| `src/i18n/gx08b-names.test.mjs:174` | ja の名前が前の `nameJa` と同じ | 既存7通貨に絞る（JPY は §2-6 で素の名前に変わるので、`getCurrencyLabel(JPY, 'JPY')` が前の値と同じことを見る形に） |
| `src/i18n/gx08b-names.test.mjs:181-192` | 7通貨の英語名・記号・桁・旗の固定の配列 | 既存7通貨に絞る |
| `src/utils/currency-chip-core.test.mjs:19-29`・`:47` | 旅行の外で `FOREIGN_CURRENCY_CODES` を順に回す挙動・ホームの画面の源の文字列 | チップを `currency-select` を開く形に変える時に直す（§2-4） |

  33通貨で回しても期待値が通貨に依らないかを W-03 の最初に流して確かめるもの：`edit-amount-home.test.mjs:68,92-93`・`home-chart-ui.test.mjs:21,164,179`・`home-currency-core.test.mjs:19,35,44-45`・`money-core.test.mjs:39,73`（7通貨の固定の期待値と比べている所があれば、既存7通貨に絞るか表から期待値を作る）。固定の7通貨だけを見るので落ちないが追加の通貨を見ないもの：`amount-decimals.test.mjs:22` → 33通貨へ広げる
6. tsc が `Record<CurrencyCode, …>` の網羅を検査する（§2-4 の Partial にした所を除く）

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
- 端末の地域の通貨を読むため、`device-locale-core.ts:10-13` の `DeviceLocale` に `currencyCode?: string | null` を足す（パッケージは既に依存にある：`package.json:21`）。Web では null（`device-locale-core.ts:5`）なので候補なし

### 3-2. 旅行の作成時に書く経路（C4）

- `insertTrip`（`trips.ts:46-58`）の引数に `target_currency` を足し、INSERT の列に入れる。**新規作成だけ**（gx05 §11 C4）。'JPY' の時は既定値と同じ行になる
- 作成の4経路で同じ値を渡す：ネイティブ `createTrip`（`use-trips.native.ts:43-65`）・`endCurrentAndCreateTrip`（`use-trips.native.ts:127-151`）、Web `createTrip`（`use-trips.ts:70-99`。今は `target_currency: 'JPY'` の直書き `:85`）・`endCurrentAndCreateTrip`（`use-trips.ts:166-198`・`:184`）
- **W-05 は今の branch（v7 の DB）で入れるので、INSERT に v8 の列を書かない**。自動のレートで作る時（Pro）に同じ INSERT で `rate_mode='auto'`・`manual_rate=0`・自動の値の6列を書くのは W-08（v8 の branch・§4-3）
- 作成画面：現地通貨 L・基準通貨 H（§3-1 の既定）・レート（手動の入力、または Pro の自動）。L＝H なら国内でレートを聞かない（今の国内の扱い）

### 3-3. 変更の規則（決定C・C2）

- 条件と形は gx05 §11 C2・§12-2 S6・§13 SF2・§14 のまま（記録が1件でもあれば変えない・判定と更新は1文・旅行の id の bind は1か所・拒否なら何も書かない・成功の後 `getTripById` → `setActiveTrip`）
- **W-05（今の branch・v7 の DB）の C2 の1文は gx05 §11 C2 の SQL のまま**（SET は `target_currency`・`manual_rate`・`budget_jpy`・`updated_at`）。v7 の DB に無い列（`rate_mode`・`auto_*`）を SQL に書かない（v7 では「no such column」で失敗する）
- **W-08（v8 の branch）で、同じ1文の SET に為替の列を足す**（条件は変えない）：

```sql
UPDATE trips
   SET target_currency = ?, manual_rate = ?, budget_jpy = ?,
       rate_mode = ?, auto_rate = ?, auto_rate_local = ?, auto_rate_home = ?,
       auto_rate_date = ?, auto_rate_provider = ?, auto_rate_fetched_at = ?,
       updated_at = datetime('now')
 WHERE id = ?
   AND NOT EXISTS (SELECT 1 FROM conversion_history WHERE conversion_history.trip_id = trips.id)
   AND (? IS NULL OR base_currency = ?)   -- 自動で続ける時だけ ? は値の L（SET の auto_rate_local と同じ1つの値を bind する）。手動・国内は NULL で、この行は常に真
```

  **W-08 の検品の反映**：自動で続ける時は、WHERE の最後の行（旅行の今の L が値の組の L と同じ）が要る（組と行の食い違いを書かない）。実装は名前つきの引数（`$local`・`$autoHome` など）で、SET の `auto_rate_local = $local` と WHERE の `base_currency = $local` に**同じ1つの値**を bind する。0件だった時の理由（`not_found`・`has_records`・自動の値の L が旅行の今の L と違う＝`invalid_auto_rate`）は、**0件の後で**行・記録の有無・L を読んで決める（理由を分けるためだけの読み取り。書く条件は SQL の中のまま：`diagnoseHomeChangeFailure`）。Web も同じ理由を返す。

  自動で続ける時は `rate_mode='auto'`・`manual_rate=0`（INV-21）・自動の値の6列に新しい組（`auto_rate_local`＝L・`auto_rate_home`＝新しい H。画面が持つスナップショットから作る）。手動にする・新しい組の値が作れない時は `rate_mode='manual'`・`manual_rate`＝利用者の入力・6列は NULL。国内になる時は `rate_mode` と6列を NULL。旧い基準通貨の単位の自動の値を残さない（`manual_rate`・`budget_jpy` を同じ文で SET する S6 と同じ理由）
- 「購入記録」の数え方は H-GX13 の推奨②（候補を含む全記録）のまま（§9-2 の「報告で確認する項目」）
- 現地通貨 L の変更（`trip-edit`）：手動の旅行は既存の確定仕様のまま（記録があっても確認の後に変えられる・H-GX11 の注記）。**自動の旅行では `updateTrip` で L を変えない**（W-08 の後は拒まれる：下）。L の変更は専用の `changeAutoTripLocalCurrency`（§4-3）で、`base_currency` と自動の値の組を同じ1文で書く
- `updateTrip`（`trips.ts:61-75`。今は渡された列をそのまま SET する）：
  - **W-05**：実行時の列名の許可リストを持つ。通すのは `name`・`budget_jpy`・`base_currency`・`manual_rate`・`started_at`・`ended_at`・`is_active`（今の型の列）だけで、許可リストに無い列が来たら投げる。`target_currency`（C2 の専用の関数）・`rate_mode`・`auto_*`（§4-3 の専用の関数）は**入れない**
  - **W-08**：`base_currency` か `manual_rate` を含む時は WHERE に `AND (rate_mode IS NULL OR rate_mode <> 'auto')` を足し、変更の件数を返す。0件なら呼び手（`editTrip`）は「自動の旅行では、通貨とレートは専用の操作で変えます」を出す（INV-21 を守る）。v7 の DB では `rate_mode` が無いので、この条件は W-08 にだけ置く
  - Web の `editTrip`（`use-trips.ts:101-117`。今は `{ ...t, ...fields }`）にも同じ許可リスト（W-05）と自動の行の拒否（W-08）

画面の決め（GX-06 の C2・`trip-edit`・2026-12-27）：

- 行を出すのは、旅行を作る画面が基準通貨の行を出す利用者だけ（`shouldShowHomeChooser`。既存の利用者で何も選んでいなければ今の画面のまま）。記録（候補を含む）が 0 件の時だけ「変更」。1 件以上・件数が読めない間は理由の 1 行
- 別の基準通貨を選んだら、レートと予算の欄を空にする。前の予算は前の通貨の額と分かる 1 行で出し、予算があった旅行は入れ直すまで保存できない（予算なしは 0 を入れる）。国内になる時はレートを聞かない
- 現地通貨と基準通貨は同時に変えない（どちらか 1 つずつ。記録 0 件の旅行なので、2 回の保存で済む。組の食い違う途中の状態を作らない）
- 自動の旅行：新しい組の値が保存済みの値から作れて、目安の中・7 日以内なら自動のまま（通信しない）。それ以外は手入力を求める
- 保存の順：C2 の 1 文が先。断られたら何も書かない。その後の名前・期間・使用中の切り替えで失敗したら、基準通貨・レート・予算は保存済みと伝える。C2 が投げた時は「保存できたか確かめられない」と伝える。設定の既定（`home_currency_v1`）は変えない

### 3-4. 保存の直前の読み直し（SF4）

- gx05 §13 SF4・§14-2-4 のまま：`addEntry`（ネイティブ `use-history.ts:86-121`・Web `use-history.web.ts:103-143`）は INSERT の直前に旅行の `target_currency` を読み直し、画面が使った基準通貨と違えば保存しない（拒否を足すだけ・4つの値は変えない）
- **本書は SF4 の条件を広げない**。レート（自動の値）が画面の表示の後に更新されても拒否しない。理由：記録には「画面が換算に使ったレート」を入れるのが正しい（INV-12）。自動の更新と保存がぶつかるたびに保存が失敗すると、Pro+ の定期の更新で保存が不安定になる
- 足すのは、`addEntry` が出所（§4-2-4 の `provenance`）を受け取って INSERT に入れることと、SF4 に渡す「画面が使った基準通貨」を描画で作った `resolved.basis.home` にすること（W-07。§4-2-3）

### 3-5. 「JPY の旅行＝国内」の一般化

一般化は GX-06 の段階 b〜d で入っている（`isDomesticTrip`・`isDomesticRecord`・`home-currency-core.ts:82-94`。保存の4つの値も L＝H で判定：`save-values-core.ts:89-92`。旅行の編集の国内の判定も `currency === homeCurrency`：`trip-edit.tsx:98`）。本書で残りを決める：

| 残っている円の前提 | 場所 | 扱い |
|---|---|---|
| 通貨名の「（国内）」 | 13言語の `currency.name.JPY` | §2-6 で直す（W-03） |
| 作成画面の国内の判定が円の直書き | `trip-create.tsx:45`（`isJpy = currency === 'JPY'`）・`:98-99`（L が 'JPY' ならレート0・それ以外はレート必須） | W-05：`currency === H`（`trip-edit.tsx:98` と同じ形） |
| 作成画面のレートの入力例・単位・確認の文が円 | `trip-create.tsx:186`（`getRateInputExample`＝1単位あたりの円の例）・`:190`（`trip.form.rate.suffix.jpy`）・`:197`（`formatJpy` の確認の文） | W-05：選んだ H で `getRateInputExampleForHome`（`currencies.ts:99`）・H の単位・`formatHomeAmount` |
| 記録の詳細の通貨名 | `history/item-detail.tsx:221`（`item.currency === 'JPY'` なら「円」の固定の名前） | W-03：`getCurrencyLabel(item.currency, item.home_currency)`（§2-6） |
| `FOREIGN_CURRENCY_CODES`（JPY を除いた一覧） | `currencies.ts:59` | 意味を「円を軸にした予備の表（`exchange_rates`）の対象」と注記して残す。旅行の外の通貨チップは §2-4 のとおり `currency-select` へ |
| 予備のレートの表が円を軸 | `exchange_rates`・`rate-setup.tsx` | 変えない（gx05 §6・S1）。H≠'JPY' では使わない |
| 入力例が1単位あたりの円 | `currencies.ts:78-109` | 表の `rateExampleJpy` から `getRateInputExampleForHome` で作る（今の関数のまま） |
| 翻訳の元の言語で JPY は翻訳しない | `translation-languages.ts:17-27` | GX-09（「現地の言語＝表示言語なら翻訳しない」へ） |
| 換算の向きの型名 `'TO_JPY' \| 'FROM_JPY'` | `currencies.ts:62` | 名前だけ（意味は「基準通貨へ／から」）。変えない（呼び出しが多く、名前の変更は値を変えない） |
| `formatRate` の `code === 'JPY'` → 「変換なし」 | `format.ts:44` | H='JPY' の時だけ呼ばれる（`formatTripRate`・`format.ts:97-102`）ので正しい。変えない |

### 3-6. Web 版

- 旅行と記録は localStorage（`use-trips.ts:14`・`use-history.web.ts:20`）。C4 は §3-2 の Web の2経路。C2 は gx05 §12-2 S6 のとおり同じ条件（記録0件）と許可リストを Web の `editTrip`（`use-trips.ts:101-117`。今は `{ ...t, ...fields }` で許可リストなし）にも入れる（§3-3）
- 既定の基準通貨は localStorage の `travelrate:home_currency_v1`
- 為替の自動取得：Web は配布していない検証用の画面なので、**開発の時（`__DEV__`）だけ模擬の出所（`FxSource` の模擬）で画面を確かめ、それ以外の Web では自動取得の画面を出さない（手入力だけ）**
- **Web の読み込みは欄を名前で写す形**（旅行：`use-trips.ts:17-38` の `loadAll`・`use-all-history.web.ts:44-64` の `loadAllTrips`。記録：`use-history.web.ts:26-50`・`use-all-history.web.ts:19-42`）なので、v8 の欄を写す行を足さないと次の書き戻しで消える。旅行の7欄は W-08、記録の4欄は W-07 で足し、往復テストを置く（§4-2-4・T-FX-7）
- Pro+ の JSON の Web の保存先は §5-3

### 3-7. gx05 との矛盾・補足（列挙）

| # | gx05 の記述 | 本書 | 扱い |
|---|---|---|---|
| 1 | §2「端末の地域の通貨が7通貨にあればそれ、無ければ 'JPY'」 | 表に無ければ**候補なし**（選ぶまで作成できない） | 本文（§1〜§9）の変更。§11〜§14 とは矛盾しない。世界の利用者に円を既定で出すと、訪日客が L＝H＝JPY の「国内」の旅行を作ってしまうため |
| 2 | §0「DB v8 下書きの『既存の表へ列を足さない』原則と矛盾しない」・`proplus-db-v8-draft.md` の同じ原則 | v8 で `trips` に7列・`conversion_history` に4列を足す（§7-1） | **矛盾**。Human の確認（§9-2 HX-1）。足すだけで既存の行は書き換えない |
| 3 | §11 C3「7通貨に無い `target_currency` は 'JPY'」 | 「通貨の表に無い」へ読み替え（33通貨） | 振る舞いは同じ形のまま広がる |
| 4 | §11 C2 の SQL | W-05 は gx05 のまま、W-08 で SET の列が増える（§3-3） | 条件は変えない。db-guardian の再確認の対象 |
| 5 | §1 の表 `manual_rate`＝「1 L あたりの H」 | 「**利用者が入れた**1 L あたりの H」。自動の値は `auto_rate`（組つき）。自動の旅行では `manual_rate=0`（INV-21） | 意味を狭めて明確にした（既存の行の値は全部手入力なので同じ） |
| 6 | §9「前の版へ戻しても DB は読める」 | 通貨を足した後に前の版へ戻すと、表に無い L の旅行を古い版が読んで落ちる。自動の旅行は古い版で「レート未設定」に見える | 「Build は前へ進めるだけ」（gx05 §9）を守る。§7-5・§7-7 |
| 7 | `currencies.ts:64-76` の注記「本アプリは為替APIを持たず、レートはユーザーの手入力が正本」 | 自動取得を足す | 注記を W-03（`currencies.ts` を触る単位）で直す（入力例の扱いは変わらない） |

## 4. 為替の自動取得と更新（GX-14・GX-15）

### 4-1. 方針（要約）

- **取得した値は「旅行の自動の値」（`trips` の6列：値・組 L・組 H・日付・出所・取得日時）と端末のスナップショット（kv）にだけ入れる。** `manual_rate`・`exchange_rates`・保存済みの記録には入れない（INV-01・INV-08）
- **自動の値は「どの組（L・H）の値か」を一緒に持ち、旅行の今の L・H と組が違えば読む側で「値なし」とする**（INV-22。書く側の条件だけに頼らない：v8 を知らない旧 Build も行を書き換え得るため。§7-7）
- 記録の保存は今と同じ INSERT の1回で、`rate_used` には**画面が描画で作った1つの `resolved`** のレートを入れる。出所・レート日付・取得日時を新しい列に一緒に入れる（INV-12）
- 通信は Pro 以上・同意済み・決まった契機（§4-9）だけ。無料版・未同意・換算・OCR・表示では通信しない（INV-09・INV-10）
- 出所は `FxSource` で抽象化し、自社の中継と Frankfurter への直接取得を Build の設定で切り替える。**実行中に黙って出所を切り替えない**（調査 §7-1）
- v8 の列は、v8 を含む Build を公開した後は足せない（実装は版 8 でも起動のたびに `V8_COLUMNS` が揃っているかを確かめ、欠けていれば足すので、公開前なら `V8_COLUMNS` に足した列は既に v8 の端末にも次の起動で足される。公開の後は `V8_COLUMNS` を変えない：§8-3）。**列の一覧は §7-1 の表で確定し、W-04 の実装の前に Human が確かめる**（§9-2 HX-1）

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
  rates: Record<string, { rate: number; date: string /* YYYY-MM-DD */ } | undefined>; // 通貨コード → 値（USD を含む）
  suspect: string[];           // 前回のスナップショットとの比較で急変した通貨（§4-7）
};
```

**型の持ち方（第2.1版）**：core（`fx-snapshot-core`・`trip-rate-core`）は通貨コードを**文字列**として扱う（`rates` のキー・`suspect`・`basis.local`・`AutoRateValue` の `local`・`home`）。通貨の表（`constants/currencies`）は core が import しない（テストの `() => true` と、表の拡張〈GX-16〉に依らず動かすため）。**表との照合は呼び手が `isCurrencyCode` を渡して行う**：`validateSnapshot` の `isKnownCurrency`（必須）・`parseStoredSnapshot` の `isKnownCurrency`（省略可。渡された時だけ表に無い通貨を落とす）。W-07 が `resolved.basis.local`（文字列）を保存の関数（`CurrencyCode` を受ける）へ渡す時は、**呼び手が `isCurrencyCode(basis.local)` で判定し**、偽なら保存しない（`basis.home` は `normalizeHomeCurrency` の結果なので `CurrencyCode`）。

- 日時はすべて UTC の ISO 文字列。表示だけ端末の時刻帯にする
- 読み込みで `schema !== 1`・形が違う時は「スナップショットなし」として扱い、上書きは次の成功した取得の時だけ（壊れた値で計算しない）
- **読み込み（`parseStoredSnapshot`）の規則は取得の検査（§4-7-1）と同じ USD の規則**：USD の行が無ければ 1 を補う（日付は残った通貨の最も新しい日付）・USD の値が 1 でなければ「スナップショットなし」・USD 以外が1つも無ければ「スナップショットなし」・値が §4-7-1 の範囲の外なら「スナップショットなし」。**取得日時・受け取り日時が未来でも、日付が古くても捨てない**（時計を戻しただけで保存済みの値を失わない。古さ・未来の扱いは `fxStaleness`〈§4-8〉が決める）。表に無い通貨は、呼び手が `isKnownCurrency` を渡した時だけ落とす（省略時は残す＝表の変更で丸ごと失わない）

#### 4-2-2. 旅行の列（v8 で `trips` に足す7列。NULL を許す・既定値なし・CHECK なし）

列の正本は §7-1 の表（型・書く関数・読む関数）。ここでは読み方を決める。

| 列 | 意味 | 既存の行 | 読む時の正規化 |
|---|---|---|---|
| `rate_mode` | 'auto'＝自動。NULL・'manual'・それ以外＝手動 | NULL（＝手動。今と同じ） | `rateModeOf(v) = v === 'auto' ? 'auto' : 'manual'` |
| `auto_rate` | 自動の値。1 L あたりの H。**丸めない**（調査 §4「丸めは表示時だけ」） | NULL | 有限で >0 かつクロスレートとして現実の範囲（`FX_RATE_RANGE.crossMin`〜`crossMax`＝1e-9〜1e9。外は値なし）の時だけ有効 |
| `auto_rate_local` | `auto_rate` を作った時の L（通貨コード） | NULL | **旅行の今の `base_currency` と同じ時だけ有効** |
| `auto_rate_home` | `auto_rate` を作った時の H（通貨コード） | NULL | **旅行の今の H と同じ時だけ有効**。H は生の `target_currency` ではなく **`normalizeHomeCurrency(target_currency)`**（NULL・表に無い値は `'JPY'`。画面・記録の読み出しと同じ関数）と比べる |
| `auto_rate_date` | その組のレート日付（L と H の日付の**古い方**・調査 §3） | NULL | `YYYY-MM-DD` の時だけ有効 |
| `auto_rate_provider` | `FxProvider` | NULL | 知らない値でも無効にはしない（表示は「出典なし」） |
| `auto_rate_fetched_at` | 元のスナップショットの `fetchedAt`（ISO 8601・UTC） | NULL | ISO として読める時だけ有効 |

- **「自動の値の組」＝`auto_rate`〜`auto_rate_fetched_at` の6列。書く時は必ず6列を同じ1文で書く（全部に値か、全部 NULL）**。読む時は `readAutoRate(trip)` が「`auto_rate`・`auto_rate_local`・`auto_rate_home`・`auto_rate_date`・`auto_rate_fetched_at` がすべて有効」の時だけ値を返し、1つでも欠ければ「値なし」（部分的に書かれた行を作る書き手は無いが、読む側は決め打ちしない）
- 組を2列（`auto_rate_local`・`auto_rate_home`）にした理由：1列（`'USD/JPY'` の文字列）だと読む側で分解と検査が要り、比較の誤りの入る所が増える。2列なら `= base_currency`・H との比較を SQL の WHERE にも純粋関数にも同じ形で書ける（H の比べ方が読む側と書く側で違う点は §4-3）
- CHECK を付けない理由：SQLite の `ADD COLUMN` に CHECK を付けると、既存の行の検査の扱いを審査で確かめる必要が出る。値の範囲は読む時の正規化と書く関数（§4-3）の型で守る
- 国内の旅行（L＝H）では `rate_mode` と6列を NULL にする（§4-3 の関数がそう書く）。読んでも使わない（§4-2-3 の R1）
- `TripRow`（`trips.ts:5-18`）に7つを `?: … | null` で足す。**Web の旅行（localStorage）にも同じ名前で持ち、読み込みの2か所（`use-trips.ts:17-38` の `loadAll`・`use-all-history.web.ts:44-64` の `loadAllTrips`。どちらも欄を名前で写す形なので、足さないと落ちる）で `?? null` を補う**（W-08。往復テストは §4-13 T-FX-7）

#### 4-2-3. 使うレートを決める純粋関数 `resolveTripRate`

```ts
// src/lib/fx/trip-rate-core.ts
export type RateProvenance = {
  source: 'manual' | 'auto' | 'none';
  date: string | null;          // 自動の時のレート日付
  provider: FxProvider | null;  // 自動の時の出所
  fetchedAt: string | null;     // 自動の時の取得日時
};
export type FxStaleness = 'fresh' | 'stale' | 'needs_confirmation' | 'unavailable';
export type ResolvedTripRate = {
  rate: number;                 // 画面の換算と保存に使う値。使えない時は 0（＝今の「レート未設定」と同じ扱い）
  provenance: RateProvenance;
  mode: 'domestic' | 'manual' | 'auto';
  staleness: FxStaleness | null; // 自動の時だけ
  manualEnteredWhileAuto: boolean; // R3（自動の行に、v8 を知らない書き手が手入力の値を入れた）
  basis: { tripId: number; local: string; home: CurrencyCode }; // この結果を作った時の旅行の組（保存の直前の照合に使う）。local は入力の `base_currency` のまま（string）・home は `normalizeHomeCurrency` の結果。W-07 は `basis.local` を保存の関数へ渡す時に `isCurrencyCode(basis.local)` で判定する（§4-2-1）
};
// W-06 は今の branch（v7）で作るので、`TripRow` を広げずに自前の入力の型を持つ。v8 の7欄は省略可（無い＝NULL＝手動）。
// W-04 で `TripRow` に7欄を足すと、`TripRow` はそのままこの型に渡せる
export type TripRateInput = {
  id: number; base_currency: string; target_currency?: string | null; manual_rate: number | null;
  rate_mode?: string | null; auto_rate?: number | null; auto_rate_local?: string | null; auto_rate_home?: string | null;
  auto_rate_date?: string | null; auto_rate_provider?: string | null; auto_rate_fetched_at?: string | null;
};
export function resolveTripRate(
  trip: TripRateInput,
  now: Date,
  staleConfirmed: boolean,      // 7日超の値を使うと利用者が確かめたか（メモリだけ・旅行ごと）
): ResolvedTripRate;
```

**規則（上から順に、最初に当たったものを使う）**：

| # | 旅行の状態 | `mode` | `rate` | `provenance.source` |
|---|---|---|---|---|
| R1 | 国内（`isDomesticTrip`：L＝H。`rate_mode` に依らない） | `domestic` | `manual_rate ?? 0`（今の画面の値と同じ。国内の1は今どおり保存の4つの値の関数が決める：`save-values-core.ts:89-92`） | `none` |
| R2 | `rateModeOf(rate_mode)` が `manual` | `manual` | `manual_rate ?? 0`（**今の画面の `activeTrip?.manual_rate ?? 0`〈`index.tsx:285`〉と同じ値**） | `manual` |
| R3 | 自動で、`manual_rate` が有限で >0 | `manual`（`manualEnteredWhileAuto: true`） | `manual_rate` | `manual` |
| R4 | 自動で、`readAutoRate` が値なし、または**組（`auto_rate_local`・`auto_rate_home`）が今の（L・H）と違う**（H は `normalizeHomeCurrency(target_currency)`） | `auto`（`staleness: 'unavailable'`） | 0 | `auto`（日付・出所・取得日時は null。保存はできない） |
| R5 | 自動で、組が一致し値が有効 | `auto` | `fresh`・`stale` → `auto_rate`。`needs_confirmation` → `staleConfirmed` なら `auto_rate`、でなければ 0。`unavailable`（14日超）→ 0 | `auto`（`auto_rate_date`・`auto_rate_provider`・`auto_rate_fetched_at`） |

- **R3 の意味**：新 Build の書き手は自動の行の `manual_rate` を常に 0 に保つ（INV-21）ので、自動の行で `manual_rate > 0` なのは v8 を知らない書き手（旧 Build の旅行の編集・レートの設定）が利用者の入れた値を書いた時だけ（§7-7）。**利用者が最後にはっきり入れた値を使う**（R4 で 0 にすると、旧 Build で入れた値が新 Build で黙って消えて見える）。画面は旅行のレートの近くに「このレートは手動で入力されています」と「自動に戻す」（`switchTripToAuto`）・「手動のまま使う」（`switchTripToManual`。`rate_mode='manual'` にして6列を消す）を出す。どちらかを押すまで R3 のまま（保存はできる。記録の出所は `manual`）
- **R4 の意味**：組が違う値は、単位の違う数（例：1 USD あたりの円を 1 KRW あたりの円として使うと約1,400倍）なので、どの経路で行が変わっても使わない（INV-22）。画面は「レートを確認してください」と「再取得」「手動に切り替え」を出す
- 自動で使えない時に `manual_rate` へ黙って戻らない（出所を黙って切り替えない・調査 §7-1）。R3 は「戻る」のではなく、利用者が入れた値を出所 `manual` として明示して使う
- 古さ（`staleness`）は §4-8 の `fxStaleness(auto_rate_fetched_at, auto_rate_date, now)`。**未来の取得日時・未来のレート日付は §4-8 の規則のとおり `needs_confirmation`**（R5 は `fresh`・`stale` にしない。`staleConfirmed === true` の時だけ値を使う。`resolveTripRate` も `fxStaleness` を通るので、純粋関数どうしで同じ結果）。`staleConfirmed` は **`true` だけ**が確かめた（`1`・`'true'`・`'false'` では確かめたとみなさない）
- **`now` と保存の関係（INV-12）**：画面は描画ごとに `resolveTripRate` を1回呼んで `resolved` を作り（`now` は1分ごとに進む状態。`staleConfirmed` は fx-store の値）、換算の表示・`canSave`・保存の全部にその同じ `resolved` を使う。保存の関数（§4-2-4）は `resolved` を受け取るだけで、中で `resolveTripRate` を呼び直さない。保存の直前の読み直し（SF4）は gx05 のまま H だけを比べ、「画面が使った基準通貨」には `resolved.basis.home` を渡す（違えば保存しない。§3-4）。L は比べない（記録の `currency` と `rate_used` は同じ描画の L から作るので、記録の中では食い違わない）
- 今のレートの読み手（HEAD `489c7c6` の grep：`.manual_rate` を読む所は `converter.tsx:81`・`index.tsx:285`・`index.tsx:913`・`index.web.tsx:68`・`history/index.tsx:175`・`translation.tsx:318,321,324`・`settings.tsx:191-192,245`・`trip-created.tsx:27,67-68`・`trip-list.tsx:119,189`・`ActiveTripSwitchSheet.tsx:53`・`trip-edit.tsx:58,157`・`rate-setup.tsx:33,52,101-102`・`use-all-history.web.ts:53`（Web の読み込み）、関数は `live-text-core.ts:1512-1519` の `resolveTripPriceConversion`。`index.tsx:623` は開発用の表示）を2つに分ける：
  - **「今のレート」を使う所**（換算・保存・表示・翻訳の換算・旅行の一覧）→ `resolveTripRate(...).rate`（と `mode`）に置き換える
  - **「利用者が入れた値」を編集する所**（`trip-edit.tsx`・`rate-setup.tsx` の手動の旅行の入力欄の初期値）→ `manual_rate` のまま
  - 静的テスト：`.manual_rate` を読んでよいファイルの許可リスト（`db/queries/trips.ts`・`db/queries/trip-auto-rate.ts`・`hooks/use-trips*.ts`・`hooks/use-all-history.web.ts`・`lib/fx/trip-rate-core.ts`・`trip-edit.tsx`・`rate-setup.tsx`・型の定義）を持ち、それ以外の `src/app`・`src/components`・`src/lib`・`src/utils` の `.manual_rate` は失敗にする（読み残すと自動の旅行が「未設定」に見える）。判定はコメント（`//`・`/* */`）を除いた本文の、プロパティの読み出しの形（`.manual_rate`・`?.manual_rate`・分割代入の `manual_rate`）だけを見る（`currencies.ts:69`・`format.ts:105,115-116` のコメントを拾わない）

**自動の旅行の編集の画面（指摘3）**：

| 画面 | 手動の旅行（今のまま） | 自動の旅行（`rateModeOf(rate_mode) === 'auto'`。R3 を含む） |
|---|---|---|
| `trip-edit.tsx` | レートの欄（初期値 `manual_rate`：`:58`）・`canSave` にレートの条件（`:106`）・保存で `editTrip({ …, base_currency, manual_rate })`（`:153-160`）と、H='JPY' なら `saveRate`（`:162`） | **レートの欄を出さない**（代わりに自動の値・日付・状態の1行と「レートの設定へ」）。**`canSave` からレートの条件を外す**（名前・予算・期間だけで保存できる）。保存で送るのは `name`・`budget_jpy`・`started_at`・`ended_at` だけで、**`manual_rate`・`base_currency` を送らない・`saveRate` を呼ばない**。通貨（L）を変える操作は確認（「自動のレートを取り直します」）の後、その場で `changeAutoTripLocalCurrency`（§4-3）を呼ぶ（保存のボタンと別の1文） |
| `rate-setup.tsx` | 入力（初期値 `:33`）→ H='JPY' なら `saveRate`（`:51`）→ `editTrip({ manual_rate })`（`:52`） | 自動の値・レート日付・取得日時・出典・状態を出し、「再取得」と「手動に切り替える」。「手動に切り替える」→ 入力欄（初期値は今の自動の値を**提案**として表示用に丸めた値）→ 確定で `switchTripToManual(value)`（H='JPY' なら手動の時と同じく `saveRate` も。利用者の入力なので INV-08 に当たらない）。`editTrip({ manual_rate })` は呼ばない |
| 手動→自動 | 「自動にする」→ 確認（「前に入力したレート（◯◯）は使わなくなります」）→ `switchTripToAuto` | — |

入口が出せない時（無料版・出所なし）は、自動の旅行でも `trip-edit.tsx`・`rate-setup.tsx` にレートの欄を出す（608 行の「手入力は無料の機能」のため・2026-12-24）。

**自動の値の表示（指摘8）**：基準通貨が円の時、`formatShortRate`（`format.ts:108`）と `formatManualRate`（`format.ts:118`）は数を丸めずに出す（`` `¥${rate}` ``・`` `1 ${local} = ¥${rate}` ``）。手入力の値は短いのでこれで良いが、自動の値（クロスレート）は `¥152.37894736842105` になる。決め：

- 2つの関数に省略できる引数 `source: 'manual' | 'auto'`（既定 `'manual'`）を足し、`'auto'` かつ H='JPY' の時だけ数を `formatRateNumber`（`money-core.ts:163-174`：100以上は小数2桁・1未満は有効数字4桁）に通す（例：`1 USD = ¥152.38`・`¥0.1095`）。**既定値の時の出力は今と1文字も変わらない**（INV-07。§2-8 の格子比較に `source` 省略を入れる）
- H≠'JPY' は今も `describeRate`（`money-core.ts:183`）が `formatRateNumber` で丸めて出すので変えない
- 呼ぶ側（`trip-list.tsx:119,189`・`ActiveTripSwitchSheet.tsx:53`・`settings.tsx:191-192,245`・`trip-created.tsx:67-68`・`rate-setup.tsx:101-102` ほか）は `resolved.provenance.source === 'auto'` の時に `'auto'` を渡す
- 記録の詳細（`item-detail.tsx:209` の `formatTripRate(item.rate_used, …)`）は H='JPY' で `formatRate`（`format.ts:43-52`：小数2桁）を通るので変えない。CSV は §4-2-4

#### 4-2-4. 記録の列（v8 で `conversion_history` に足す4列。NULL を許す・既定値なし）

| 列 | 値 | 既存の行 |
|---|---|---|
| `rate_source` | 'manual' \| 'auto' \| 'none'（国内） | NULL（＝v8 より前。出所は不明として表示しない） |
| `rate_date` | 自動の時のレート日付（`YYYY-MM-DD`）。手動・国内は NULL | NULL |
| `rate_provider` | 自動の時の `FxProvider`。手動・国内は NULL | NULL |
| `rate_fetched_at` | 自動の時の取得日時（ISO 8601・UTC。旅行の `auto_rate_fetched_at` の写し）。手動・国内は NULL | NULL |

- **知らない値の読み方**（`rate_mode`・`auto_rate_provider` と同じ考え方：知らない値は「不明」として表示し、計算には使わない）：`rate_source` が `'manual'`・`'auto'`・`'none'` 以外（旧い Build・将来の Build が書いた値を含む）は NULL と同じ＝出所は不明として出所の行を出さない。`rate_provider` が `FxProvider` に無い値は「出典なし」と表示する。どちらも記録の `rate_used`（保存値）の表示・集計・CSV には影響しない（INV-02）
- **時刻の形が2つある**（W-07・W-08 が文字列のまま比べない）：`created_at`・`updated_at`・`purchased_at`・`archived_at` は `'YYYY-MM-DD HH:MM:SS'`（UTC・`Z` なし。SQLite の `datetime('now')` と `insertHistory` の `toISOString().replace('T', ' ')`）、`rate_fetched_at`・`auto_rate_fetched_at` は ISO 8601（`Z` つき）、`rate_date`・`auto_rate_date` は `YYYY-MM-DD`。記録の保存時の古さ（`created_at` − `rate_fetched_at`）は、両方を `Date` に直してから引く（`'2026-12-03 06:10:00'` を `Date` に渡すと端末の時刻帯で読まれ得るので、`'Z'` を補う）
- `rate_fetched_at` を持つ理由：記録の詳細に「取得 12/03 15:10」を出せ、保存した時点の古さ（記録の `created_at` − `rate_fetched_at`）を後から確かめられる。列は後から足せない（§4-1）ので、自動の値の出所の4つ（値は `rate_used`・日付・出所・取得日時）を全部持つ。記録の組（L・H）は記録の `currency` と旅行の `target_currency`（記録がある旅行の H は変わらない：決定C）で決まるので、記録には組の列を足さない
- **書くのは `insertHistory`（`history.ts:238-261`）の INSERT だけ**。引数に `provenance?: RateProvenance` を足し、無い時は4列とも NULL（呼び出しを1つずつ移せる）。UPDATE する関数は作らない
- 保存の4つの値の関数（`nativeHomeSaveValues`〈`save-values-core.ts:80-94`〉・`converterSaveValues`〈`:127`〉・`webHomeSaveValues`〈`:171`〉）に `resolved: ResolvedTripRate` を渡し、戻り値に `provenance` を足す。`rate` は今の式のまま（`rateToSave`〈`:91`〉の `manualRate` に `resolved.rate` を入れる）。`provenance` は、国内（関数が `rate = 1` を使う時）は `{ source: 'none', … null }`、それ以外は `resolved.provenance`。**H='JPY'・手動の旅行では4つの値が今と同じ**（回帰テスト）
- **ネイティブのホームの保存**（`index.tsx:906-929`）は今 `nativeHomeSaveValues` に `manualRate: activeTrip.manual_rate`（`:913`）を読み直して渡している。これを**描画で作った `resolved`**（`index.tsx:283-288` の `tripRate` を置き換えたもの）に替える。`canSave`（`index.tsx:309-311`：国内でなければ `rate > 0`）と同じ `resolved.rate` を見るので、表示・保存可否・保存の値が1つの値から出る。保存の4つの値の関数の側でも「国内でなく、`typeof resolved.rate === 'number' && Number.isFinite(resolved.rate) && resolved.rate > 0` でない」なら保存の値を作らない（`null` を返し、呼び手は保存しない。二重の守り。`rate <= 0` の比べ方では `NaN`・文字列が通ってしまうので、この形で書く）
- **予備のレート（`exchange_rates`）に落ちる所は2つ**：換算タブ（`converterAmounts`・`save-values-core.ts:113-117`）と Web のホーム（`webEntryRate`・`save-values-core.ts:142-152`。呼ぶのは `index.web.tsx:72`）。どちらも「旅行のレートが0で H='JPY' なら `exchange_rates` の値」（`fallbackRateFor`・`:45-47`）。**決め：予備に落ちるのは `resolved.mode` が `manual` の時だけ**（R2・R3）。自動の旅行（R4・R5 で 0）では予備に落ちない（自動と手入力の表の値を黙って混ぜない）。形：画面は `fallbackRateForResolved(resolved, rates[L])`（`mode !== 'manual'` なら `undefined`）を `fallbackRate` に渡す。core の式（`:113-117`・`:142-152`）は変えないので H='JPY'・手動の旅行の値は今と同じ。予備を使った保存の `provenance` は `{ source: 'manual' }`（`exchange_rates` は手入力の表）
- `addEntry`（ネイティブ `use-history.ts:86-121`・Web `use-history.web.ts:103-143`）は `provenance` を受け取って `insertHistory` に渡すだけ
- **実装での決め（W-07・検品の後）**：①保存の4つの値の関数は、**旧4つ（`resolved` を受けない）を残して `…Resolved` を足した**（既存の `save-values-core.test.mjs` が `NaN`・`Infinity`・旧い入力の形を直接渡すため。画面は `…Resolved` だけを呼ぶ）。②`resolved` の中が矛盾する時は**null**を返す（`mode` と `provenance.source` の食い違い・L＝H と `mode` の食い違い・日付か取得日時が不正・`basis.local` が `isCurrencyCode` でない・保存する通貨が `basis.local` と違う）。画面は null の時、保存せず**既存の `saveFailed` の文**を出す（W-10 で文言と入口を分ける）。③記録の4列を書く列があるか（`hasHistoryV8Columns`：`PRAGMA table_info`）は、`addEntry` が**件数・基準通貨（SF4）の確認の前**に呼び、結果を `insertHistory` に渡す（SF4 の読み直しと INSERT の間の await を、出所なしの保存〈`4f64935`〉と同じに保つ）。確認が失敗した時は「列なし」として今までの10列の INSERT へ落とし（出所は書かれない）、失敗は覚えない。④`provenanceColumns` は各項目を1回だけ読み、検査した値の写しを書く
- **実装での決め（W-07・2回目の検品の後）**：①`addEntry` の組み立て（列の確認 → 件数・基準通貨（SF4）の確認 → INSERT → 再読み込み。引数から保存する行を作る所を含む）は、W-08 の `trip-write-flow.ts` と同じ形の**依存を引数で受け取る関数** `saveHistoryEntry`（`src/db/queries/history-save-flow.ts`）に出した。hook（`use-history.ts`）は DB・上限の判定・直列化の印・store・再読み込みを渡して結ぶだけ。これにより、版 7・版 8 の node:sqlite の本物の DB で本物の保存の流れを試験できる（`history-save-flow-w07.test.mjs`）。`insertHistory(` の呼び手はこの関数の1か所だけで、`v8Columns` を渡してよいのもここだけ（静的に固定）。版 7 の保存は変更前（`4f64935`）と、INSERT の文・引数の並び・SQL の発行の順・基準通貨の確認と INSERT の間の await の数（マイクロタスク 2 段・タスクの切れ目 0）が同じ。②列の確認（`PRAGMA`）の失敗は、モジュール内の数（`getHistoryV8CheckFailureCount()`）で数える。保存・送信・内容のログはしない（`__DEV__` の時だけ最初の1回に `console.warn` を1つ）。数は書き換え・リセットの関数を持たず、試験は前後の差を見る。失敗しても保存は止めない。③**版 8 でも、出所が NULL の新しい記録があり得る**（列の確認が失敗した時。出所を渡さない呼び方でも NULL）。**表示・集計は「NULL ＝ 版 8 より前の記録」と決めつけない**（W-10 以降の表示・集計は、NULL を「出所不明」として扱い、保存した日付などで版 8 前後を推測しない）
- **実装での決め（W-07・3回目の確認の後）**：①hook の `addEntry` は **async にしない**（`return saveHistoryEntry(...)` を async 関数の中で返すと、結果が呼び手に届くまでの段数が旅行なし・busy で 1 → 3、保存の後で 4 → 5 に増えるため。Promise をそのまま返せば `4f64935` と同じ 1・1・4）。②hook の結線は、本物の `use-history.ts` の全文を偽の React・本物の DB で実行する試験（`use-history-hook-w07.test.mjs`、道具は `tools/test-helpers/hook-slice-w07.mjs`）で固定した（無料の上限・描画をまたぐ直列化・保存後の再読み込み・金額と出所の受け渡し・「印を戻す → 再読み込み」の順・結果の届く段数）。構文木では `savingRef` の宣言が `useRef(false)` の1つ・`addEntry` の中に宣言・代入が無い事を固定。③列の確認の失敗の警告は `__DEV__` が真の時だけ最初の1回・文は固定の1つの文字列（引数 1 つ）。④`insertHistory`・`hasHistoryV8Columns` の呼び手の固定は、名前空間の import・別名の import・再 export・動的 import・プロパティ参照・文字列の参照も数える
- **Web の記録の読み込みは欄を名前で写す形**（`use-history.web.ts:26-50` の `loadAll`・`use-all-history.web.ts:19-42` の `loadAllHistory`）なので、4欄を写す行を足さないと、次の書き戻し（`use-history.web.ts:62-66` の `persistAll`・`use-all-history.web.ts:68-72` の `persistHistory`。どちらも全行を書く）で**全記録の出所が消える**。W-07 で2か所とも足す（`?? null`）。往復テストは §4-13 T-FX-7
- 記録の詳細の画面に「レート：1 USD = 150.20 円（自動・2026-12-02・Frankfurter・取得 12/03 15:10）」「（手動）」を出す。NULL は今の表示のまま
- **CSV**（`src/lib/csv-export-core.ts`）：出所の列は**今回は足さない**（足すなら列の追加を別に決める）。レートの欄は今 `formatNumberCell(row.rateUsed)`（`:295`）＝`String(value)`（`:80-83`）で、保存値をそのまま書く。自動の値で保存した記録は `152.37894736842105` のような桁になる。**決め：変えない**（CSV は保存値の書き出しで、丸めると情報が減る。手動の記録の出力は今と同じ）。INV-07 の「意図した追加」に入れた

#### 4-2-5. `exchange_rates`・`trips.manual_rate` との関係

| 保存先 | 誰が書くか | 自動の値との関係 |
|---|---|---|
| `exchange_rates` | 利用者（`rate-setup` → `upsertRate`・H='JPY' かつ L≠'JPY' の時だけ。自動→手動の切り替えで利用者が値を確定した時も同じ） | **自動の処理は読まない・書かない**。画面に「自動の値で埋める」ボタンも作らない（`trip-rate-input-core.ts:5-13` に記録された「KRW の旅行に USD の 162 が入った」と同じ形の取り違えを、表どうしの写しで作らないため）。予備のレートとして読むのは手動の旅行だけ（§4-2-4） |
| `trips.manual_rate` | 利用者（旅行の作成・編集・レートの設定・自動→手動の切り替え） | 自動の処理は書かない。**例外は手動→自動の切り替え（利用者の操作）で 0 にすること**（INV-21）。自動→手動の切り替えの時、入力欄の初期値に今の自動の値を**提案として**出してよい（保存は利用者の確定の操作） |
| `trips` の自動の値の6列・`rate_mode` | §4-3 の関数だけ（6列は同じ1文で全部） | — |
| `conversion_history.rate_used` | `insertHistory` の INSERT だけ | 自動の旅行では、その時の `resolved.rate`（＝`auto_rate`）の写し。その後で `auto_rate` が変わっても記録は変わらない |

### 4-3. 旅行の自動の値を書く関数（`src/db/queries/trip-auto-rate.ts` に集める）

自動の値 `v: AutoRateValue = { rate, local, home, date, provider, fetchedAt }` は `pairFromSnapshot(snapshot, local, home)`（§4-7）だけが作る。SQL は名前つきの引数（`$local`・`$home`）で、組の値と WHERE の照合に**同じ1つの値**を bind する。

| 関数 | SQL（1文） | 呼ぶ所 |
|---|---|---|
| `insertTrip`（拡張） | W-05：今の INSERT（`trips.ts:46-58`）に `target_currency`（C4）を足す。W-08：自動で作る時だけ `rate_mode='auto'`・`manual_rate=0`・6列を足す（手動・国内は v8 の列を書かない＝NULL） | 作成の4経路（§3-2） |
| `setTripAutoRate(db, id, v)` | `UPDATE trips SET auto_rate=$rate, auto_rate_local=$local, auto_rate_home=$home, auto_rate_date=$date, auto_rate_provider=$provider, auto_rate_fetched_at=$fetchedAt WHERE id=$id AND rate_mode='auto' AND manual_rate=0 AND base_currency=$local AND target_currency=$home` | 再取得・定期の更新・急変の確認。**`updated_at` を変えない**（利用者の編集ではない。旅行の並びは `is_active`・`created_at` で `updated_at` を使わない：`trips.ts:24-35`）。`changes` が 0 なら「旅行の組・方式が変わった」として何もしない。`manual_rate=0` の条件で R3 の行（旧 Build の手入力）を黙って上書きしない |
| `setActiveTripAutoRate(db, id, v)`（第2.5版で追加） | `setTripAutoRate` と同じ SET・同じ WHERE に **`AND is_active = 1 AND archived_at IS NULL`** を足した1文。`updated_at` を変えない | **為替の自動取得（起動・前面復帰・手動の再取得＝`fx-trip-access.ts`）だけ**が呼ぶ。取得（ネットワーク）の間・旅行の一覧の読みと書きの間に、利用者が別の旅行へ切り替える・アーカイブすると、その旅行へは書かない（0 件）。**読みと書きの隙は SQL の条件でしか閉じない**ので、為替の側の読み直しではなく SQL に入れた。既にある `setTripAutoRate`（利用者の確認の操作など。W-10 が `use-trips` 経由で呼ぶ）の WHERE は**変えない**＝使用中でない旅行・アーカイブした旅行にも書ける今までの意味のまま（試験 `fx-review-w09.test.mjs` が両方の関数を同じ旅行に当てて固定）。Web は `setActiveTripAutoRateInRows`（同じ条件を JS で）。影響を数えた結果：`setTripAutoRate` の呼び手は `trip-write-flow.ts`（W-10 が使う）だけで、変えていない。**第2.6版**：0 件で書けなかった時、`fx-service` は旅行を読み直して理由を分ける。同じ組をまだ書く計画が立つ（条件が合っているのに 0 件）なら本当の失敗＝`failed`／`not_applied`（状態の `tripUpdateFailure` に残す）。書く相手が変わっていた（別の旅行へ切り替え・アーカイブ・手動へ切り替え・削除・L や H の変更）なら **`skipped`／`trip_changed`**（失敗ではない：`tripUpdateFailure`・失敗の回数・失敗の間隔を動かさない。画面は失敗として出さない）。旅行の読み直しが投げた時は判断できないので `failed`／`not_applied` のまま。値を渡す前に `parseValue` が値を通さない時は SQL を流さず投げる（Web 版 `setActiveTripAutoRateInRows` も同じ） |
| `switchTripToAuto(db, id, v)` | `UPDATE trips SET rate_mode='auto', manual_rate=0, auto_rate=$rate, auto_rate_local=$local, auto_rate_home=$home, auto_rate_date=$date, auto_rate_provider=$provider, auto_rate_fetched_at=$fetchedAt, updated_at=datetime('now') WHERE id=$id AND base_currency=$local AND target_currency=$home AND base_currency <> target_currency` | 手動→自動・R3 の「自動に戻す」（利用者の操作。確認の画面で手入力の値が消えることを伝える） |
| `switchTripToManual(db, id, manualRate)` | `UPDATE trips SET rate_mode='manual', manual_rate=?, auto_rate=NULL, auto_rate_local=NULL, auto_rate_home=NULL, auto_rate_date=NULL, auto_rate_provider=NULL, auto_rate_fetched_at=NULL, updated_at=datetime('now') WHERE id=?`（`manualRate` が有限で >0 でなければ SQL を流さず投げる） | 自動→手動（利用者がレートを確定した時）・R3 の「手動のまま使う」（`manualRate` は今の `manual_rate`） |
| `changeAutoTripLocalCurrency(db, id, newLocal, v \| null)` | 新しい L ≠ H で `v` あり：`UPDATE trips SET base_currency=$local, manual_rate=0, auto_rate=$rate, auto_rate_local=$local, auto_rate_home=$home, …(6列), updated_at=datetime('now') WHERE id=$id AND rate_mode='auto' AND target_currency=$home`。`v` なし（スナップショットに無い）：同じ文で6列を NULL（R4＝取得不可）。新しい L ＝ H：`SET base_currency=?, rate_mode=NULL, manual_rate=0, 6列=NULL …`（国内になる） | 自動の旅行で L を変えた時（`trip-edit.tsx` の通貨の操作） |
| C2 の関数（§3-3） | W-05 は gx05 のまま。W-08 で基準通貨の変更の1文に `rate_mode` と6列を足す | 基準通貨の変更 |
| `updateTrip`（`trips.ts:61-75`） | W-05：列名の許可リスト（§3-3）。W-08：`base_currency`・`manual_rate` を含む時は `AND (rate_mode IS NULL OR rate_mode <> 'auto')` を足して `changes` を返す | 旅行の編集（`editTrip`）・レートの設定（手動の旅行） |

- **書いた後の store の更新（指摘4）**：上の関数を呼ぶのは hooks（ネイティブ `use-trips.native.ts`・Web `use-trips.ts`・`use-fx*.ts`）だけで、**同じ処理の中で `getTripById` で読み直し、使用中の旅行なら `setActiveTrip`、旅行の一覧も読み直す**（今の `editTrip`〈`use-trips.native.ts:67-79`〉と同じ形）。画面（`index.tsx:285,913` ほか）は store の行から `resolved` を作るので、読み直さないと手動へ切り替えた直後の保存が古い自動の値と `rate_source='auto'` で入る。`fx-service` は DB を書いた旅行の id の一覧（`updatedTripIds`）を返すだけで store を import しない。読み直しと store への反映は `use-fx-auto-refresh.ts`・`use-fx.ts` がする
- **書いた後の store の更新の細部（W-08 の検品の反映。流れは `src/db/queries/trip-write-flow.ts`・hooks はそれを返すだけ）**：
  - **store へ入れる直前に、store の今の使用中の旅行を読む**（`useTripStore.getState().activeTrip?.id`）。呼んだ時の描画の値（closure）では比べない：書き込みの await の間に利用者が別の旅行へ切り替えると、古い値で書いた旅行を store へ戻し、画面と DB の使用中の旅行が食い違う（保存の記録が別の旅行に付く）
  - **選択中の通貨（`setSelectedCurrency`）を揃えるのは L を変える操作だけ**：`changeAutoTripLocalCurrency`（書けた時）と、`base_currency` を書いて成功した `editTrip`。`setTripAutoRate`・`switchTripToAuto`・`switchTripToManual`・C2 は L を変えないので呼ばない
  - **拒否・0件でも store は読み直した行へ揃える**（古い store を残さない）。拒否の時に store へ入れるのは**読み直した行**で、書こうとした値ではない。選択中の通貨も変えない
  - `editTrip` の結果は `not_found`（列が空でも。DB と Web で同じ）・`auto_trip_rate_locked`・`not_applied`（行はあるが書かれていない＝件数 0 で自動の行の拒否でもない。成功にしない）。画面（W-10）は `not_applied` を「保存できなかった。もう一度」に割り当てる
  - 自動の値の検査（`assertAutoRateValue`）は各項目を1回だけ読んで写しを作る。取得日時は `YYYY-MM-DDTHH:MM:SS(.sss)?Z` だけ（`Date.parse` を使わず自分で数える。読む側の `isoInstantToMs`〈時刻帯・秒なし・小数の桁を通す〉の**部分集合**＝書いた値は必ず `readAutoRate` が読める。中継の `fetched_at`〈`toISOString()`〉はこの形）。レート日付は実在の `YYYY-MM-DD`・通貨は通貨の表にあるもの。読む側が通す `+09:00` などは書く側が通さない（書き込みは SQL の前に投げて行を変えない。**W-09 の呼び手は例外を受ける**。揃えるなら `validateSnapshot` の取得日時の検査を同じ形にする：W-06）
- **新 Build の書き手が守ること**（INV-21）：①自動の行の `manual_rate` は 0 ②6列は全部値か全部 NULL ③`rate_mode` が 'auto' でない行の6列は NULL（`switchTripToManual`・C2 の手動・国内への変更が同じ文で消す）。①〜③の SQL の実行のテストは §4-13 T-FX-8
- どの関数も `conversion_history` を書かない。`exchange_rates` を書かない。`manual_rate` を書くのは利用者の確定（`switchTripToManual`・既存の編集）と、手動→自動・L の変更の時の 0 だけ
- `updateTrip` の許可リストに `target_currency`・`rate_mode`・6列を入れない（自動の値と方式はこの表の関数だけが書く）
- Web（`use-trips.ts`）にも同じ名前の関数を置き、同じ条件（組の照合・方式の照合）を JS の比較で書く（配列の中の1件を書き換えて `persistAll`）。同じ条件の表を両方のテストに通す。**Web の JS の比較も、書く側は生の値の一致**（下の段落）
- **H の比べ方：読む側は正規化した H・書く側は生の値の一致（第2.1版で明記）**。読む側（`resolveTripRate` の R4・R5、§4-2-2・§4-13 T-FX-9）は、旅行の H を `normalizeHomeCurrency(target_currency)`（NULL・表に無い値は `'JPY'`。画面・記録の読み出しと同じ関数）にしてから `auto_rate_home` と比べる。書く側（上の表の SQL の `target_currency = $home`・Web の JS の `trip.target_currency === v.home`）は、**正規化せず、生の `target_currency` が `$home`（＝`pairFromSnapshot` の戻り値の `home`）と一致する時だけ書く**。違いで誤った値が入らない理由：①`$home` は呼び手が `resolved.basis.home`（`normalizeHomeCurrency` の結果＝表のコード）から渡すので、書く側は「生の `target_currency` が表のコードそのもので、かつ新しい値の H と同じ」時だけ書く。書く側は読む側より厳しいので、書かれた行は必ず読む側の条件も満たす ②`target_currency` が NULL・表に無い値・小文字などの不正な行は、書く側の条件に当たらず `changes = 0`（自動の値を書けない＝手動のまま。安全側。利用者が基準通貨を選び直して表のコードが書かれた後なら書ける）。正規化を書く側にも入れると、NULL の行（読む側では `'JPY'`）に `'JPY'` の組の値を書けてしまい、不正な `target_currency` のままの行に自動の値が入る経路が増えるので入れない ③読む側が正規化するのは、画面が換算に使う H（`normalizeHomeCurrency` の結果）と同じ通貨の組だけを「一致」にするため。生の比較だと、`target_currency = 'XYZ'`（表に無い値。画面は H=`'JPY'` で換算する）の行に `auto_rate_home = 'XYZ'`（`readAutoRate` は形〈英大文字3字〉しか見ない）が書かれていた時に「一致」と読み、H=`'JPY'` の換算に別の組の値を使ってしまう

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

**作成画面の決め（GX-14・2026-12-27。画面は `app/trip-create.tsx`・判断は `lib/fx/fx-create-screen-core.ts`・hook は `hooks/use-fx-create-screen.ts`）**

- 出すのは `canShowFxUi()` が真・基準通貨が決まっている・国内でない時だけ。それ以外は画面を変えない（無料版の案内も足さない）
- ボタン「参考レートを取得」。通信は押した時の `refresh('create')` だけ（間隔の内側は保存済みの値を使う）。取り直しに成功した目安の中の新しい値が出ている間は、ボタンを出さない。取得の途中は「作成」も押せない。同意が無い間は押せず、同意の画面への入口を出す（戻っても自動では取得しない）
- 「このレートを使う」を初めから選ぶのは、取り直しに失敗していない・目安の中・7日以内の値だけ。それ以外は利用者が押すまで使わない。14日超・組の無い値・許していない模擬の値は使わない
- **押した分が取れたと言えるのは、`fetched`（保存に失敗した物を除く）か、失敗が残っていなく保存してある値を 1 時間以内に受け取っている `not_due` だけ**。ほかは取り直せていない扱い（失敗の 1 行・値は選ばない）。取得日時が DB へ書けない形（`Z` でない）の値は「使えない」
- 値は（L・H）の組つきで持つ。組が変われば消し、途中の取得も捨てる（画面を離れた時も）。作る直前に組と古さをもう一度見て、使えなくなっていれば作らない（手入力へ黙って落とさない）
- 自動で作る時は `rate` に 0 を渡し、手入力の値は渡さない（INV-21）。桁違いの確認は手入力の時だけ。選んだ後に Pro が切れても、画面に出ている値では作れる
- 7日超を押して作った旅行は、作成の後も「古いことを承知で使う」を押すまでレートが使えない（「自動にする」と同じ。§4-8）。**承知で選んでいる間は、その事と押す場所を作る画面に 1 行で出す**。開いたままで 7 日を超えて作成を止めた時は、理由の文を出して読み上げる
- 読み上げは、取得の結果（値の文か失敗の文）と、作成を止めた理由。自動の値を選んでいる間の欄の見出しは「レート」

### 4-5. プランが下がった時

- **DB と kv を書かない**（下がった時の書き込みの処理を作らない）。自動の旅行は `rate_mode='auto'` のまま、最後の `auto_rate` を §4-8 の古さの規則で使い続ける（利用者が既に得た値で、消すと旅行のレートが突然無くなる）
- Pro+ → Pro：定期の更新が止まる（`isTierAtLeast(tier, 'pro_plus')` が偽になり、契機の判定が通信しない）。`periodicUpdate` の設定値は残す（戻った時に同じ動き）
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
- 開発（`__DEV__`）の既定は `mock`（固定の値・日付を返す。通信しない）。選び方は純粋関数 `fxSourceFor(isDev)`（`true` → `mock`・`false`・未定義・それ以外 → `relay`。`FX_SOURCE` は `fxSourceFor(__DEV__)`）。**模擬の値（`provider: 'mock'`・`via: 'mock'`）は `validateSnapshot` の `allowMock`（省略時は偽）が真の時だけ通る**ので、本番の Build（`FX_SOURCE !== 'mock'`）の呼び手は渡さず、模擬の値が入り込まない（§4-7-1）。本番の値は §9-2 HX-2

**自社の中継の応答の契約 `GET /v1/fx/latest`**（中継の repo には今 `/v1/fx/*` が無い：`gateway.mjs:341-342` の経路の一覧。作るのは W-11）

| 項目 | 決め |
|---|---|
| 要求 | `GET /v1/fx/latest`。引数なし（全端末が同じ URL。**CDN の保存が効くかは未確認**：Cloudflare は Worker の応答を既定では保存しない可能性がある。保存が効かなくても、端末の取得の間隔〈`FX_SCHEDULE`〉と置き場〈kv〉で中継の負荷は抑えられる）。本人の認証なし（利用者を識別する値を送らない）。`User-Agent` はアプリの名前と版だけ |
| 応答 200 | `{ "schema": 1, "base": "USD", "provider": "frankfurter" \| "ecb", "fetched_at": "<ISO UTC>", "next_update_after": "<ISO UTC>", "status": "ok" \| "stale", "rates": { "<CODE>": { "rate": <number>, "date": "YYYY-MM-DD" }, … } }`。`rates` はアプリの通貨の表の通貨だけ（中継側にも同じ一覧を持つ）。`status: "stale"` は「出所から取れず最後の成功を配っている」 |
| 応答 503 | `{ "error": "unavailable" }`（**一度も取れていない時だけ**。端末では取得の失敗〈`http`〉として扱う）。他の失敗は最後の成功を 200 の `stale` で返す |
| キャッシュ | `Cache-Control: public, max-age=3600` |
| 中継の取得 | 要求を受けた時に、持っている値が `next_update_after` を過ぎていれば出所から取り直す（Cron を使わない。Workers の Cron の要否は H-P12 と一緒に Human）。出所：Frankfurter v2 `GET https://api.frankfurter.dev/v2/rates?base=USD&quotes=<表の通貨を並べた固定の文字列>`（応答は `[{ date, base, quote, rate }]`：調査 §2-6）。失敗したら 1時間後・3時間後に再試行し、それも失敗なら最後の成功を配る（調査 §7-2）。予備は ECB（調査 §3 案1）。**ブレンド値だけを配り、`providers` の中身は配らない**（調査 §5） |
| 中継の記録 | 利用者の IP・要求の中身をログに残さない（AI 翻訳の中継と同じ扱い） |
| 地域の制御 | 中継の「要求元の国・地域による 451」（commit `bd34873`）は AI の事業者の対応地域のためのもの。FX は AI の事業者を呼ばないので掛けない（中継の設計として W-11 で明記） |

**中継の応答 → アプリの `FxSnapshot` の対応づけ**（W-11 の検品の反映。コードは変えない）：

| 応答の項目 | `FxSnapshot` |
|---|---|
| `fetched_at` | `fetchedAt` |
| （取得の経路） | `via: 'relay'` |
| （端末が応答を受け取った時刻） | `receivedAt`（**端末の今**。応答の中身ではない） |
| `provider` | `provider`（そのまま） |
| `rates` | `rates`（そのまま。§4-7 の検査を通った通貨だけが残る） |
| `status`・`next_update_after` | **`FxSnapshot` に入れない**。端末の取得の間隔は端末の `FX_SCHEDULE`（§4-9）で決める（中継の `next_update_after` は中継の取り直しの目安で、端末の間隔を決めない） |

- **古さの判定は `fetchedAt`**（`receivedAt` ではない）：端末の保存（URLCache）から返った応答でも、`receivedAt` は「今」になる。`receivedAt` で測ると、古い値が新しく見える。
- **手動の再取得は端末の保存を使わない**（`reloadIgnoringLocalCacheData` に当たる指定。React Native の `fetch` での指定の仕方は W-10 の実機で確かめる）。
- **`rates` が33通貨より少ない応答がある**：`status` が `ok` でも `stale` でも、出所が返さない通貨・30日より古い通貨は中継が載せない。無い通貨は「取得不可」（§4-7 の「その通貨だけ落とす」と同じ扱い）。
- **中継は、起動したての処理（isolate）でも、置き場の最後の成功を `stale` で返す**。置き場は最善の努力で、**全世界で1つの値ではない**（地域・処理ごとに別の値を持ち得る）。

**直接取得 `frankfurter_direct`**：端末から上の Frankfurter v2 の URL（中継と同じ固定の URL）を `User-Agent` つきで取り、`[{date, base, quote, rate}]` を `FxSnapshot` へ直す（`provider: 'frankfurter'`・`via: 'direct'`・`fetchedAt` は受け取った時刻）。予備の出所は持たない（失敗はキャッシュで受ける）。React Native の `fetch` で `User-Agent` の見出しが送られるかは未確認（W-10 の実機の確認項目）。

**取得の共通**：`AbortController` で 10秒で打ち切る（`timeout`）。HTTP の 200 以外は `http`。JSON として読めない・形が違う・§4-7 の検査で全通貨が落ちる時は `invalid`。

### 4-7. 検査

1. **形の検査**（`validateSnapshot`・純粋関数）：`schema === 1`・`base === 'USD'`・通貨ごとに `rate` が有限で >0 かつ**値の大きさが現実の範囲の中**（USD 基準の値は `FX_RATE_RANGE.perUsdMin`〜`perUsdMax`＝1e-7〜1e7。両端を含む。`1e308`・`5e-324`・`1e-320` などは落とす）・`date` が `YYYY-MM-DD` で、端末の UTC の日付の翌日より後でなく 30日より前でない。合わない通貨は**その通貨だけ落とす**（取得不可になる）。USD は 1 を補う。表に無い通貨は捨てる。残りが USD だけなら `invalid`。全体を `invalid` にするもの（その取得を捨てる。最後の成功を上書きしない）に次を足す：
   - **取得日時（`fetchedAt`）・受け取り日時（`receivedAt`）が端末の今より `FX_VALIDATION.futureToleranceMs`（6時間。ちょうどは通す）を超えて先**。理由：出所と端末の時計のずれ・時刻帯の誤設定を許す幅の外は、時計が戻っているか壊れた値で、そのまま保存すると古さの期限が効かない（§4-8）。端末の今が読めない（不正な `Date`）時も `invalid`
   - **模擬の出所**（`provider: 'mock'` または `via: 'mock'`）は、引数 `allowMock`（省略時は偽）が真の時だけ通す。本番の Build の呼び手は渡さない（§4-6）
   - 保存済みの値の読み込み（`parseStoredSnapshot`）は取得日時の未来を理由に捨てない（§4-2-1）
2. **急変の検査（スナップショット）**：前回のスナップショットがあれば、通貨ごとに `|新 / 旧 − 1| > 0.30` の通貨を `suspect` に入れる（値は捨てない。1つのスナップショットの中で計算するため）。**境目の式と固定の仕方**：実装の式は `|新 − 旧| > しきい値 × 旧`（割り算の丸めを避けた同じ式。旧が有限で >0 の時）で、**ちょうど30%は急変でない**。境目のテストは **10進で正確な値**（100→130・1000→1300・200→260・100→70 など）で固定する。2進の浮動小数で正確に表せない値（0.9→1.17 など）では、丸めで境目の判定が1ulずれ得るので、境目の固定には使わない
3. **急変の検査（旅行）**：自動の旅行へ新しい値を入れる前に、**旅行の今の自動の値が同じ組（`auto_rate_local`・`auto_rate_home` が新しい値の組と同じ）で有効なら**、それと比べて `|新 / 旧 − 1| > 0.30` なら**入れない**（`setTripAutoRate` を呼ばない）。画面に「新しいレートが大きく変わっています（要確認）」と新旧の値を出し、利用者が「新しい値を使う」を押した時だけ入れる。**旅行に同じ組の有効な値が無い時**（作成・切り替え・別の組の値しかない）は、**新しい値の組の通貨（`local`・`home`）のどちらかが `suspect` の時だけ確認を求め、それ以外は反映する**（別の組の値とは比べない：単位が違う。実装 `decideTripAutoUpdate` のとおり）。同じ組の有効な値があるなら `suspect` より旅行の値との比較が先（急変でなければ `suspect` でも反映する）
4. **クロスレート**（INV-11）：`pairFromSnapshot(snapshot, local, home)` が `AutoRateValue = { rate: rates[home].rate / rates[local].rate（1 L あたりの H）, local, home, date: 2つの date の古い方, provider: snapshot.provider, fetchedAt: snapshot.fetchedAt }` を返す。どちらかが無ければ `null`（取得不可）。**組（`local`・`home`）は値と同じ戻り値に入り、§4-3 の関数はそれをそのまま6列に書く**（呼び手が組を別に渡さない）
5. 閾値（0.30・30日）は `src/config/fx.ts` に置く
6. **初めての取得（同じ通貨の組の前の値が無い時）は、急変の検査（上の 2・3）が効かない**（比べる前の値が無い）。範囲の中の桁違いの値（例：1 USD = 1500 JPY）が、確認なしで旅行へ入り得る。**対策の決め**（W-09・W-10 で実装）：
   - 初めての取得の値は、旅行の作成・編集の画面で**必ず利用者に見せてから使う**（黙って保存しない）
   - 加えて、アプリが持つ通貨ごとの目安のレート（`CURRENCY_TABLE` の `rateExampleJpy`）から**大きく外れる**時（例：10倍を超える・1/10 を下回る）は「確認が必要」にする。目安との比べ方は、2つの通貨の `rateExampleJpy` の比（1 L あたりの H）と新しい値の比
   - 数値（10倍・1/10）は `src/config/fx.ts` の**候補の値**（確定ではない。Human の確認の前に確定した値として書かない）
   - **実装した規則（第2.5版・W-09 の検品の反映）**：起動・前面復帰の契機は画面を通らないので、`fx-apply-core` の `planTripAutoApply` が止める。①旅行に**同じ組の前の値が無い時**（値なし・別の組の値）だけ検査する（同じ組の前の値がある時は 4-7-3 の急変の規則が効く）②目安＝`rateExampleJpy[L] / rateExampleJpy[H]`。新しい値が `目安 × guideFactor` を**超える**か `目安 / guideFactor` に**満たない**時は書かず確認（**ちょうど 10 倍・1/10 は通す**）③**目安が読めない時（表に無い通貨・0 以下）は、書かずに確認へ回す**。理由：書いて桁違いの値が入る害（旅行の換算が全部ずれる）は、確認を1回挟む手間より大きく、確認は利用者が「新しい値を使う」で進められる（安全側）④結果は `confirm`（`reason: 'implausible'`・`guideRate`・`previousRate: null`）。急変の確認と同じ `confirm` の種類で、`reason` で区別する（W-10 は `pendingSurge` と同じ入れ物で受ける）⑤急変（`reason: 'surge'`）が先。`guideFactor` は `FX_PLAUSIBILITY.guideFactor`＝**10（候補・Human 未確定）**

7. **古い取得日時の応答は新しい値を上書きしない**（第2.5版・W-09 の検品の反映）。中継は出所から取れない間、最後の成功の `fetched_at` のまま `status: "stale"` で配り続ける。端末が持つ値より古い `fetched_at` の応答で上書きすると、fresh な値が古い値に戻り、古さの判定（§4-8）が悪くなる（20 時間前に取った値に 8 日前の応答が来て、確認待ちへ落ちる）。規則：
   - **旅行**：同じ組の今の値の `auto_rate_fetched_at` より**新しい**取得日時の時だけ書く（**同じ・古いは書かない**＝結果 `skipped`／`not_newer`）。別の組の値とは比べない。旅行の値の取得日時が端末の今より `futureToleranceMs` を**超えて**先（時計が戻った跡）なら、比べずに書く（先の日付の値を根拠にして、旅行が更新されなくならない）
   - **スナップショット**：保存済みより**古い**取得日時の応答は保存しない（`snapshotOutdated`）。**同じ取得日時は保存する**（受け取り日時が新しくなり、1 時間のキャッシュの判定が意味を持つ）。保存済みの取得日時が端末の今より `futureToleranceMs` を超えて先なら比べずに保存する。保存しない時、旅行へ反映するのは**保存済みのスナップショット**（INV-11：旅行の値は端末が持つ1つのスナップショットから作る）
   - 古い応答でも**取得は成功**として記録する（中継へ届いた＝失敗の間隔を進めない）。応答の `status`・`next_update_after` は**読まない**：①古さは `fetched_at` だけで決まる（`stale` の時の `fetched_at` は最後の成功のまま）②`next_update_after` は中継の取得の間隔（候補値 6 時間）で、端末の間隔（成功の後 12 時間・失敗の後 1/3/6/24 時間・キャッシュ 1 時間）とは独立。読むと端末が中継の候補値に結びつき、保存する状態が1項目増える（§4-6 は `FxSnapshot` に入れないと決めた）③読まなくても `not_newer` が上書きを防ぐ。**読む価値があるとすれば**「中継が次に更新する時刻の前は取りに行かない」ことで通信を減らす最適化だが、効果は小さく、W-10 以降・Human の判断
   - **決めていない・今の動き（第2.6版で書き足した。挙動は変えていない。試験で固定してある）**
     - **保存済みのスナップショットを旅行へ書く時は、保存済みの古さを見ない**：応答が保存済みより古くて保存しない時（`snapshotOutdated`）、旅行へ反映するのは保存済みのスナップショット（INV-11）。このスナップショットの古さ（`fxStaleness`）は検査せずに旅行へ書く。保存済みが 14 日を超えて古い（`unavailable`）時も書く。**書いた後の旅行の値は `resolveTripRate` が `unavailable` と判定し、使うレートは 0 になる**（値が無いのと同じ。画面は §4-8 の古さの規則で扱う）。旅行の今の値の方が新しい場合があっても、**書かない側へ変えるかは決めていない**（W-10 以降・Human の判断。変える時は §4-8 と合わせて決める）
     - **保存済みのスナップショットに旅行の通貨が無い時は `no_pair` で、何も書かない**：新しい通貨を旅行の L・H に選んだ後、古い応答の取得で保存済みのスナップショット（通貨が少ない Build が保存した物）を使うと、組が作れず `skipped`／`no_pair`。**旅行の今の値は消さない**（`not_newer` と同じ側）。応答（新しいスナップショット）がその通貨を持っていても、保存しない時は使わない。**決めていない**：応答の側の通貨で組を作る・保存済みを新しい応答で上書きする、のどちらにするかは W-10 以降

### 4-8. 古さの4状態（調査 §7）

`fxStaleness(fetchedAt, rateDate, now)`（純粋関数。`age = now − fetchedAt`、`dateAge = 端末の UTC の今日 − rateDate`）：

| 状態 | 条件（上から順に判定） | 表示・動き |
|---|---|---|
| `unavailable`（取得不可） | 値が無い・`age > 14日` | 使わない（`rate = 0`）。「手動で入力」「再取得」 |
| `needs_confirmation`（古い・要確認） | `age > 7日` | 既定は使わない。「◯日前のレートです。使いますか」→ 確かめたら使う（旅行ごと・アプリを閉じるまで。メモリだけ）。保存した記録は `rate_source='auto'` とその日付が残る |
| `stale`（古い・使用可） | `age > 36時間`、または `dateAge > 5日` | 使う。「◯日前のレートです」 |
| `fresh`（最新） | それ以外 | 通常の表示 |

境目の値（36時間ちょうど・7日ちょうど・14日ちょうど・`dateAge` 5日ちょうど）はテストで固定する（ちょうどは軽い方の状態）。数値は `src/config/fx.ts`。端末の時計が狂っていると判定がずれる（限界として表示の画面に取得日時を出す）。

**未来の値（第2.1版）**：`age` は `max(0, now − fetchedAt)` のまま、次の2つは**未来の値として `fresh`・`stale` にしない**：
- `fetchedAt` が `now` より `FX_VALIDATION.futureToleranceMs`（6時間。時計のずれ・時刻帯の誤設定の許容）を**超えて**先
- レート日付が UTC の今日より `FX_VALIDATION.rateDateMaxFutureDays`（1日）を**超えて**先

どちらも `needs_confirmation`（既定は使わない・利用者が確かめれば使える）。判定の順は「`unavailable`（値なし・`age > 14日`）→ 未来の値（`needs_confirmation`）→ `age > 7日`（`needs_confirmation`）→ `stale` → `fresh`」で、14日を超えて古い値は未来のレート日付があっても `unavailable` が先。幅ちょうど（`fetchedAt = now + 6時間`・レート日付が今日の翌日）は今までどおり古さ 0（`fresh`）で、1ミリ秒（1日）超えると `needs_confirmation`。**時計を戻した時**（1日・30日・365日）：正常に取った値の `fetchedAt` が幅より先になるので `needs_confirmation` になり、`fresh` のまま居座らない（時計が戻っている間は確認の後に使える。時計が直れば自然に戻る）。新しい取得の `fetchedAt` が幅より先の時は取得そのものを捨てる（§4-7-1）ので、壊れた未来の日時は新しく保存されない。`resolveTripRate` の R5 も `fxStaleness` を通るので同じ結果（§4-2-3）。

### 4-9. 取得の契機と間隔（iOS の背景の処理を使わない）

背景の取得（Background Fetch・BGTaskScheduler）は使わない。理由：iOS は実行の時刻を保証せず、依存（`expo-background-task` など）と実機の確認（H-X04）が増える。**更新はアプリを開いている時だけ**起き、開かなければ値は古くなる（古さは §4-8 で必ず見える）。

判定は純粋関数 `shouldFetch(trigger, ctx)`（`fx-schedule-core.ts`。**例外を投げない**：`ctx` が無い・`now` が `Date` でない・不正な `Date` の時は偽）。`stateAfterFailure`・`stateAfterSuccess` も `now` が不正な `Date` の時は例外を投げず、入力の状態をそのまま返す。`INITIAL_FX_STATE` は凍結した値。`ctx = { tier, settings, state, snapshot, activeTripAuto, now }`。`activeTripAuto` は呼び手が使用中の旅行の `resolveTripRate(...).mode === 'auto'` で作る（`shouldFetch` は旅行の行を読まない。R1〜R5 の判定を1か所に保つ）。

| 契機 `trigger` | 通信する条件（全部を満たす） |
|---|---|
| `create`（旅行の作成で「参考レートを取得」） | Pro 以上・同意あり・**キャッシュの `receivedAt` から1時間以上**（1時間未満はキャッシュを使い通信しない）・**最後の試みから60秒以上**（失敗が続く間はキャッシュが古いままなので、この間隔が無いと失敗のたびに連続で通信する。`manual` と同じ間隔 `FX_SCHEDULE.manualMinGapMs`） |
| `manual`（再取得のボタン） | Pro 以上・同意あり・キャッシュから1時間以上・最後の試みから60秒以上（連打の防止） |
| `launch` / `foreground`（起動・前面復帰。`AppState` が 'active' になった時） | Pro+・同意あり・`periodicUpdate`・**使用中の旅行の `resolveTripRate` が `mode: 'auto'`（R4・R5。国内の R1・手動の R2・旧 Build の手入力の R3 は除く）**・最後の成功から12時間以上・`nextAutoAttemptAt` を過ぎた |
| 換算・保存・OCR・表示・カメラ | **常に通信しない**（この契機は無い） |

- 失敗の時：`consecutiveFailures` を足し、`nextAutoAttemptAt = now + [1, 3, 6, 24][min(n−1, 3)] 時間`（自動の契機だけに効く。手動・`create` は60秒の間隔だけ）。成功で0に戻す
- 成功の後：使用中の旅行（`getActiveTrips` の `is_active = 1`・`trips.ts:24-28`）の `resolveTripRate` が `mode: 'auto'`（R4・R5。R3 は除く。契機の条件と同じ判定）なら、`pairFromSnapshot(snapshot, L, H)` → §4-7-3 の検査を通して `setTripAutoRate`。**アーカイブした旅行・使用中でない旅行は更新しない**（作った時・最後に使った時の値のまま）。`fx-service` は書いた旅行の id を返し、`use-fx-auto-refresh.ts` が `getTripById` → `setActiveTrip` で画面の行を新しくする（§4-3）
- 1回に通信するのは1本。実行中に別の契機が来たら同じ Promise を待つ（重ねない）
- 数値（1時間・60秒・12時間・失敗の間隔・10秒）は `src/config/fx.ts` の1か所

### 4-10. 表示・同意・失敗の時

| 項目 | 決め |
|---|---|
| 同意 | 初めて「参考レートを取得」を押した時に説明を出す：通信先（中継、または Frankfurter）・送るもの（利用者を識別する値は送らない。直接取得では端末の IP が Frankfurter に届く）・参考値であること・設定でいつでも止められること。「使う」で `fx_settings_v1.consent = { version: 1, acceptedAt }`。Pro+ はこの画面で「旅行中は自動で更新する」（`periodicUpdate`）を、**常に未選択から始まる「使う／使わない」の明示の選び**として選ぶ（**既定 on のスイッチは無い**。選ぶまで「同意する」は押せない。初めての同意・再同意・取り消しの後の再同意・同意済みで未設定の Pro+ の「定期更新を設定する」の全部で同じ。2026-12-06：Human の決定 2026-12-05 §3）。**取り消し（`consent = null`）と、定期更新の選びの無い同意（Pro の同意）は、`periodicUpdate` の欄を消す**（前の値を残すと、Pro で同意し直して Pro+ に上がった時に、選ばないまま起動の契機の定期取得が再開するため。Pro+ → Pro → Pro+ で同意の保存も取り消しも挟まない時は、値は残る＝今のまま）。**断った時は何も保存せず、通信しない**（次に利用者が押した時にまた出す） |
| 同意の取り消し | 設定の「為替レートの自動取得」を off → `consent = null`。以後通信しない。自動の旅行は最後の値を古さの規則で使い、手動へ切り替えられる。説明の版（`version`）を上げたら次の取得の前にまた同意を取る |
| 注意の文 | レートの近くに常に「為替レートは参考値です。…」（調査 §6-1）、同意の画面と設定に「税務・会計・投資の判断には使用しないでください。」（§6-2）。辞書キー `fx.notice.reference`・`fx.notice.usage`。**文言の確定は Human**（§9-2 HX-3） |
| 出所の行 | 自動：「レート日付 2026-12-02 ／ 取得 12/03 15:10 ／ 出典 Frankfurter ／ 状態：最新」（調査 §6-3）。手動：「手動」。キー `fx.provenance.*`・`fx.provider.frankfurter`・`fx.provider.ecb`・`fx.state.fresh|stale|needsConfirmation|unavailable`。出典の名前は中継の文字列ではなく辞書から出す（13言語） |
| 出典の表示（帰属） | 設定の「為替レートについて」に調査 §3 案1 の出典の文（予備が ECB の時の「加工した旨」「無料で入手できる旨」を含む）。キー `fx.attribution.frankfurter`・`fx.attribution.ecb` |
| 失敗・オフライン | 自動の契機の失敗は黙って記録（`fx_state_v1`）し、出所の行に「前回 12/03 15:10 の値」を出すだけ（何度も知らせない）。手動の再取得の失敗は1回知らせる（「取得できませんでした。前回の値を使っています」）。**使える状態の値があれば保存を止めない** |
| 同意の読み方（第2.5版） | `fx_settings_v1` の `consent` は**厳密に**読む：`version` が今の説明の版（`FX_CONSENT_VERSION`）と**一致**する時だけ有効（整数でない値・文字列・今より新しい版・古い版は同意なし。**版を上げると、古い版の同意は全部無効になり、次の取得の前にまた同意を取る**＝Human が版を上げる時に決める。アプリを古い版へ戻した時も、新しい版の同意は無効）。`acceptedAt` は ISO の日時で、**端末の今より `futureToleranceMs`（6 時間・§4-7-1 と同じ許容）を超えて先でない**こと（ちょうど許容は通す。時計が大きく進んだ端末で取った同意・壊れた値を同意と読まない）。実行中の取得も、保存・旅行への書き込みの直前に同意を読み直し、取り消されていれば何も書かない |
| 通信の最中の同意の読み直し（第2.6版） | 取得の応答を受けた後と、旅行へ書く直前に、同意を読み直す。**読めて同意が無い**（取り消し・版が古い・時計の戻り）→ 結果を捨てる（旅行にも置き場にも書かない）。結果は `skipped`／`consent`。通信はもうしない（同意が無い）。**置き場が読めなかった**（`io.get` が投げた）→ 結果は捨てる（書かない側）が、取り消しではないので、**試みをメモリのメモへ残す**（`lastAttemptAt`・失敗の回数 +1・次の自動の試み＝失敗の間隔〈1 時間〉）。以後の前面復帰は間隔の内側では通信しない（毎回取りに行かない）。結果は `skipped`／`storage`（画面は失敗として出さなくてよい）。取得の前の門（読めない＝同意なし）は変えない（読めなければ通信しない）。置き場へ書けないので、メモは再起動で消える（次の起動の最初の契機は通信できる） |
| 設定の書き方（第2.6版） | 設定を書く関数は、**同意の欄**（`writeConsent`）と**定期更新の欄**（`writePeriodicUpdate`）を別々に書く。定期更新だけ書く時は、置き場にある**同意の欄の生の値をそのまま残す**（読みの検査で無効と判定された値——時計が戻っていて `acceptedAt` が未来・版が違う・形が崩れている——で上書きしない。上書きすると、検査が直った後も同意が消えたままになる）。知らない欄も残す。**同意の欄を書く時の定期更新の欄（2026-12-06）**：同意と選びを渡せば1回の書き込みで両方書く。**取り消し（`writeConsent(null)`）と、選びの無い同意（Pro の同意＝`writeConsent(同意, null)`）は定期更新の欄を消す**。`undefined`（渡さない）なら置き場の生の値のまま（`fx-actions-core` の `saveConsent` は、Pro+ の選び以外の同意では必ず `null` を渡す）。置き場が読めない時は何も書かない（読めないまま上書きして欄を壊さない）。置き場が空・壊れている時は空から書く。**今、これを呼ぶ所は `src` に無い**（W-10 の設定の画面が使う）ので、今の利用者には影響しない |
| 急変 | §4-7-3 の確認（目安から大きく外れる値の確認は §4-7-6） |
| 手動→自動の確認 | 「自動にする」の確認の画面に「前に入力したレート（1 USD = ◯◯）は使わなくなります」を出す（`switchTripToAuto` が `manual_rate` を 0 にする：INV-21）。キー `fx.switch.toAutoConfirm` |
| R3（自動の旅行に手入力の値） | 旅行のレートの近くに「このレートは手動で入力されています（前の版のアプリで入力された可能性があります）」と「自動に戻す」「手動のまま使う」（§4-2-3）。キー `fx.mixed.*`。押すまで毎回出す（保存は止めない） |

### 4-11. ファイルの構成

| ファイル（新規） | 中身 | import してよいもの |
|---|---|---|
| `src/config/fx.ts` | `FX_SOURCE`・中継の URL（値は §9-2 HX-2 の後）・Frankfurter の URL・閾値の全部 | なし |
| `src/lib/fx/fx-snapshot-core.ts` | 型・`validateSnapshot`・`parseStoredSnapshot`・`crossRate`・`pairFromSnapshot`・急変の判定 | `config/fx`・`lib/fx/fx-staleness-core`（日時・日付の読み取りの道具。`constants/currencies` は import しない：通貨コードは文字列。§4-2-1） |
| `src/lib/fx/fx-staleness-core.ts` | `fxStaleness` | `config/fx` |
| `src/lib/fx/fx-schedule-core.ts` | `shouldFetch`・失敗の間隔 | 上の core・`lib/plan-tier-core` |
| `src/lib/fx/trip-rate-core.ts` | `resolveTripRate`・`rateModeOf`・`readAutoRate`・`fallbackRateForResolved` | `lib/fx/fx-staleness-core`・`lib/fx/fx-snapshot-core`・**`utils/home-currency-core`**（`normalizeHomeCurrency`。H の読み方を画面・記録と同じ関数にする）・`constants/currencies`（型 `CurrencyCode` だけ） |
| `src/lib/fx/fx-source.ts`・`fx-source-mock.ts` | `FxSource` と実装 | `fetch`・上の core |
| `src/lib/fx/fx-storage.ts` | kv（Web は localStorage）の読み書き | `expo-sqlite/kv-store` |
| `src/lib/fx/fx-service.ts` | 契機 → 判定 → 取得 → 検査 → 保存 → 旅行へ反映（書いた旅行の id を返す） | 上の全部・`db/queries/trip-auto-rate`・`db/queries/trips`。**`db/queries/history`・`stores/*` は import しない** |
| `src/db/queries/trip-auto-rate.ts` | §4-3 の関数 | `expo-sqlite` の型 |
| `src/stores/fx-store.ts` | 画面用の状態（スナップショットの要約・古さの確認 `staleConfirmed`・取得中か） | 上の core の型だけ |
| `src/hooks/use-fx.ts`・`use-fx-auto-refresh.ts` | 画面からの取得・切り替えの操作、`AppState` の監視（ルートの layout で1回）。DB を書いた後の `getTripById` → `setActiveTrip`（§4-3） | `fx-service`・`fx-store`・`trip-store`・`db/queries/trips` |

静的テスト（INV-10。指摘14で狭めた）：

1. `lib/fx/fx-source*` を import してよいのは **`lib/fx/fx-service.ts` だけ**（とテスト）。画面・hooks・store が `fetchLatest` を直接呼べない（無料版・未同意・契機の判定 `shouldFetch` を1つの import ですり抜けられない）
2. `lib/fx/fx-service` を import してよいのは `hooks/use-fx*.ts` だけ。画面（`app/_layout.tsx`・`trip-create.tsx`・旅行のレートの画面・設定の画面）は hooks を使う
3. カメラ・OCR・換算・保存・記録の表示のファイル（`src/app/(tabs)/*`・`src/components/camera/*`・`src/components/live-text/*`・`src/utils/*`）は `lib/fx/` の通信の側（`fx-source*`・`fx-service`・`fx-storage`）を import しない。純粋な core（`trip-rate-core` など）は可

### 4-12. Web

§3-6 のとおり。`fx-storage` の Web 版は localStorage。`FX_SOURCE` は Web では開発の時だけ `mock`、それ以外の Web では自動取得の画面を出さない（`Platform.OS === 'web' && !__DEV__` で取得の入口を隠す）。

### 4-13. 「保存済みの記録の保存時レートを書き換えない」の示し方（全経路）

| # | 経路 | 書く先 | `conversion_history` |
|---|---|---|---|
| F1 | 取得（全契機・成功） | kv `fx_snapshot_v1`・`fx_state_v1` | 書かない |
| F2 | 取得（失敗・タイムアウト・検査で不合格） | kv `fx_state_v1` | 書かない |
| F3 | 旅行の作成（自動） | `trips` の新しい行の INSERT | 書かない（新しい旅行の記録は0件） |
| F4 | 自動の値の更新（手動の再取得・定期） | `trips` の6列（`setTripAutoRate`・組と方式の条件つき1文） | 書かない |
| F5 | 急変の確認で「新しい値を使う」 | F4 と同じ | 書かない |
| F6 | 手動→自動・R3 の「自動に戻す」 | `trips.rate_mode`・`manual_rate`（0）・6列（`switchTripToAuto`） | 書かない |
| F7 | 自動→手動・R3 の「手動のまま使う」 | `trips.rate_mode`・`manual_rate`（利用者の値）・6列（NULL）（`switchTripToManual`） | 書かない |
| F8 | 自動の旅行の L の変更 | `trips.base_currency`・`manual_rate`（0）・`rate_mode`（国内になる時 NULL）・6列（`changeAutoTripLocalCurrency`） | 書かない |
| F9 | 基準通貨の変更（C2） | `trips` の1文（記録0件の時だけ） | 書かない（そもそも記録が無い） |
| F10 | プランの低下・同意の取り消し・定期更新の off | kv `fx_settings_v1`（取り消し・off の時だけ）。DB は書かない | 書かない |
| F11 | 出所の切り替え（Build の `FX_SOURCE`・中継の予備への切り替え） | 次の取得の F1 だけ | 書かない |
| F12 | 7日超の値の確認 | メモリだけ（fx-store） | 書かない |
| F13 | 新しい記録の保存 | `conversion_history` の **INSERT**（新しい行。`rate_used` と出所は画面が描画で作った `resolved` の値） | 既存の行は変わらない |
| F14 | 既存の記録の金額の編集（今の機能） | `updateAmount`（`history.ts:280-294`）。新しい額は記録自身の `rate_used` で計算する（`edit-amount-core.ts:79,107`）。旅行の今のレートも自動の値も使わない | `rate_used`・出所の列は変わらない |
| F15 | 旅行の編集（`updateTrip`。自動の行では `base_currency`・`manual_rate` を拒む） | `trips` の許可リストの列 | 書かない |

なぜ他に経路が無いと言えるか：
1. `src/` 全体（テストを除く `.ts`・`.tsx`）を `UPDATE conversion_history` で grep すると、`history.ts` の6か所だけ：`:271`（`markPurchased`）・`:288`（`updateAmount`：`foreign_amount`・`jpy_amount`）・`:304`（`updateMemo`）・`:319`（`updateCategory`）・`:344`（`updateImageUri`）・`:359`（`updateEntryDate`）。どれも `rate_used` を SET しない（HEAD `489c7c6` の作業ツリー）。v8 でも出所の4列を SET する関数を作らない
2. FX のモジュールは `db/queries/history` を import しない（§4-11 の静的テスト）ので、上の関数も呼べない
3. 移行（v8）は `ADD COLUMN` だけ（INV-04）
4. Web の記録の読み込み2か所は v8 の4欄を写す（W-07。T-FX-7）ので、書き戻しで消えない

テスト（機械で判定）：
- **T-FX-1（静的）**：`src/` の全 `.ts`・`.tsx` の文字列の中で `UPDATE conversion_history` を含む SQL に `rate_used`・`rate_source`・`rate_date`・`rate_provider`・`rate_fetched_at` が現れない
- **T-FX-2（静的）**：`src/lib/fx/**` と `src/db/queries/trip-auto-rate.ts` が `db/queries/history` を import しない・SQL の文字列に `conversion_history` を書く文（`UPDATE`・`INSERT`・`DELETE`）を含まない（C2 の `NOT EXISTS (SELECT …)` の読み取りは許す）
- **T-FX-3（SQL の実行）**：v7 の DB に手動・国内・円・円以外の旅行と記録を入れて v8 へ移行 → `SELECT * FROM conversion_history ORDER BY id` を取る → F1〜F12・F14・F15 の関数を、組が一致する場合と一致しない場合の両方で実行（取得は `mock` の `FxSource`）→ もう一度取り、`deepEqual`。F14 は額の2列だけが変わり `rate_used` と出所の列が同じ
- **T-FX-4（SQL の実行）**：F4 を、旅行の L・H・`rate_mode` を変えた後・`manual_rate > 0` にした後の古い組で呼ぶと `changes = 0` で、`trips` の行が同じ
- **T-FX-5（SQL の実行）**：自動の旅行で保存 → `setTripAutoRate` で別の値へ更新 → 保存済みの記録の `rate_used` が保存した時の値のまま・新しい記録は新しい値
- **T-FX-6（保存と描画の値が同じ・指摘5）**：①純粋関数：`resolved` を1つ作り、`now` を古さの境目（36時間・7日・14日）の前後へ進めても、その `resolved` を渡した保存の4つの値の関数の `rate`・`provenance` が `resolved` と同じ（関数が `now` を受け取らない＝型で固定）②`resolved.rate` が `typeof rate === 'number' && Number.isFinite(rate) && rate > 0` でない（`0`・負・`NaN`・`Infinity`・文字列。国内でない）時に保存の値の関数が `null` を返す ③静的：`save-values-core.ts` と保存の hooks が `resolveTripRate` を import しない・`index.tsx` の保存の経路に `.manual_rate` が無い（§4-2-3 の許可リストの検査）④予備：`mode: 'auto'` の `resolved` では `fallbackRateForResolved` が `undefined`（換算タブ・Web のホームとも予備に落ちない）、`mode: 'manual'` では今と同じ値
- **T-FX-7（Web の往復・指摘7）**：localStorage に v8 の欄（記録の4欄・旅行の7欄）を持つ行を置き、`use-history.web.ts` の `loadAll` → `persistAll`、`use-all-history.web.ts` の `loadAllHistory` → `persistHistory`、`use-trips.ts` の `loadAll` → `persistAll` を流した後、全欄が同じ（`deepEqual`）。`loadAllTrips`（読み取りだけ）も7欄を返す
- **T-FX-8（新 Build の書き手の不変条件・INV-21）**：SQL の実行：旅行（手動・自動・国内・R3 の状態）を作り、§4-3 の全関数と `updateTrip`・C2 の関数を、引数（組の一致・不一致・国内への変更・`v` なし）を変えて任意の順で流す（乱数の種を固定した列を複数）。各段の後で ①`rate_mode='auto' AND manual_rate <> 0` の行が、流す前から R3 だった行（旧 Build の状態）以外に無い ②6列が「全部 NULL」か「全部 NOT NULL」 ③`rate_mode` が 'auto' でない行の6列が NULL ④`updateTrip({ base_currency })`・`updateTrip({ manual_rate })` を自動の行に流すと `changes = 0` で行が同じ。Web の同じ名前の関数にも同じ列を流す
- **T-FX-9（組が違う値を使わない・INV-22）**：§7-7 の全行（旧 Build が書き得る L・H・`manual_rate` の組）を `resolveTripRate` に渡し、表の「新 Build の読み方」と一致する。加えて性質テスト：L・H・6列・`manual_rate`・`rate_mode` を乱数で作った全部の行で、`auto_rate_local ≠ base_currency` または `auto_rate_home ≠ normalizeHomeCurrency(target_currency)`（生の `target_currency` ではなく正規化した H）の時に `provenance.source === 'auto' && rate > 0` にならない

### 4-14. 画面の状態の関数・通信しない反映・画面の操作（第2.7版・W-10a）

画面（W-10b：`trip-edit.tsx`・`rate-setup.tsx`／W-10c：為替の画面・辞書）が使う**土台**。画面・辞書は本単位では触らない。値（日付・出所・レート・日数）は**生のまま**返し、文は辞書のキー（`fx.*`）で返す。

**(1) 画面の状態の関数 `src/lib/fx/fx-screen-core.ts`（純粋。import は `lib/fx` の core・`lib/plan-tier-core`・`utils/home-currency-core`・`constants/currencies` の型だけ）**

| 小単位 | 関数 | 決めたこと |
|---|---|---|
| a 出所の行 | `describeProvenance`・`describeTripProvenance` | 手動・自国（L=H）・自動（出所と取得日）・自動で値なし・「前の値」。**14日超の値は「使える」にしない**（`usable=false`）。7日超は確認済みの時だけ使える。手動へ切り替える道・手入力の道は常に出す |
| b 同意 | `describeConsentPrompt`・`consentRecordFor` | 版が古い同意は「更新」の文で取り直す。定期更新の選択肢は Pro+ だけ。同意の記録は版＝`FX_CONSENT_VERSION`・`acceptedAt`＝今（ISO） |
| c 設定 | `describeSettings` | 無料版・Web の本番では節を出さない（無料版は案内だけ）。定期更新は Pro+ かつ同意ありの時だけ操作できる。プランが下がった時・定期更新が止まった時の文 |
| d 再取得と結果 | `describeRefetch`・`readRefreshResult`・`isNotifyingTrigger` | ボタンは `shouldFetch('manual', …)` と同じ判断で、**無料版・同意なしには出さない**。押せる最短の時刻は max(最後の成功＋1時間, 最後の試み＋60秒)。**知らせるのは画面が要求した契機が `manual`・`create` の時だけ**（`launch`・`foreground`・`stored` は失敗も更新も出さない）。`not_newer`・`trip_changed` は失敗の文にしない。手動の押下が、動いていた自動の取得に合流して `skipped/not_due` を受けた時は `fx.result.notRunRetry`（もう一度押す案内） |
| e 確認 | `describeConfirm`・`describeConfirmOutcome`・`describeTripUpdateFailure` | 確認の間は**「新しい値を使っている」と見せない**（`newValueInUse=false`）。「使う」は取得できる環境・14日以内の時だけ押せる。「今のまま」「手動で入れる」は常に押せる。反映の失敗の記録は、**使用中の自動の旅行の id と一致する時だけ**出す |
| f R3 | `describeMixedBanner` | 自動の旅行に手入力の値がある（`manualEnteredWhileAuto`）時、「自動に戻す」「手動のまま使う」を出す。「自動に戻す」は取得できない環境では押せない |
| g 自動の旅行の編集（土台） | `isAutoTrip`・`describeTripEditRate`・`canSaveTripEdit`・`buildTripEditFields`・`describeLocalChange`・`describeEditOutcome`・`suggestedManualRate` | 「自動の旅行」＝`rateModeOf(rate_mode)==='auto'`（R3 を含む）。自動の旅行の保存は手動の列（`manual_rate`・`base_currency`）を送らず、レートの条件を canSave に入れない。**L を変える時は値を必ず消し**（`changeAutoTripLocalCurrency(id, 新L, null)`）、そのあと契機 `stored` で保存済みのスナップショットから入れ直す（INV-11）。保存の関数が null を返したら `fx.edit.brokenValue` |
| h 作成の流れ | `pairValueForCreate`・`describeCreateFlow` | 自動の旅行の作成の値は、保存済みのスナップショットから `pairFromSnapshot`＋古さ＋目安との差で作る（14日超は使わない・目安から外れる値は確認を先に）。取得に失敗しても**手動で入力する道は常に残る** |

- `FX_KEYS`（定数のキー表。型は文字列）・`FX_KEY_LIST`・`FX_FAILURE_KEYS`（失敗として見せてよい文のキー）。全組み合わせの試験（設定・作成＝27×(48+20)＝1,836 通りほか）で、例外 0・返したキーが表にあること・上の規則を確かめる。
- 手動→自動の確認（`describeSwitchToAuto`）は**旅行の `manual_rate` を読まない**（`.manual_rate` を読んでよいファイルは W-07 の許可リストで固定）。「前に入力したレート」は、許可された画面が `manualRate` として渡す。

**(2) 通信しない反映（契機 `stored`・`runFxStored`）**

- 目的：端末に保存してあるスナップショットを、**通信せずに**、`planTripAutoApply` と同じ判断で使用中の自動の旅行へ入れる（L を変えた後・値のない自動の旅行・作成の直後・再起動の後）。
- 入口は2つ：①`runFxRefresh` の**間隔の内側で `not_due` になる所**（設定・プランが契機に合い、同意もある時）→ 結果は `{status:'skipped', reason:'not_due', stored?}`。`stored`（`{snapshot, tripUpdate, updatedTripIds}`）は**何かを判断した時だけ**付く（付かない時は従来と同じ結果）。②`runFxStored(deps, {tier})`（契機 `stored`。`FxRefreshTrigger = FxTrigger | 'stored'`。`FxTrigger` と 19,008 通りの表は変えない）。`use-fx` の `useFx()` は今までどおり `tier` と `refresh` だけを返し、`refresh('stored')` が②を呼ぶ。
- **門は取得と同じ**：Web の本番（`available`）・プランが Pro 以上・設定が読める・同意が現行の版で有効。**無料版・同意なし・Web の本番では 0 回書く**。書く直前に同意をもう一度読み、取り消されていたら書かない。
- **動かさないもの**：通信・kv の最後の試み・失敗の回数・次に試す時刻（`fx_state_v1`）・`fx_snapshot_v1`・`onFetchStart`・`conversion_history`・`exchange_rates`。`stored` の失敗は kv にも store の `tripUpdateFailure` にも残さない。
- 古さ（`planStoredApply`）：**14日超（`unavailable`）は書かない**（`skipped/snapshot_unusable`）。7日超〜14日は書く（旅行のレートの解決が確認を求める）。取得経路（`planTripAutoApply`）は変えていない。
- 同時実行：`stored` の実行は取得とは別の単一飛行。互いに、呼ばれた時点で動いているほうの完了を待ってから動く（待ち合いの輪を作らない）。
- **最初の `not_due`（Pro の起動・前面復帰・定期更新 off など）では反映しない**（§4-4：Pro の自動の旅行の値が変わるのは、作成・手動の再取得・（Pro+ の）定期更新の時だけ）。

**(3) 画面の操作 `src/lib/fx/fx-actions-core.ts`・`src/hooks/use-fx-actions.ts`（`useFxActions()`。`.native`・`.web` の別ファイルは作らない）**

| 操作 | 内容 |
|---|---|
| `readView()` | 保存してある設定・状態・スナップショットの要約を返す（同意の状態は `present`／`outdated`／`none`／`unreadable`）。**`periodicUpdate` は設定が無い・読めない・取り消しと選びの無い同意の後〈欄が消えている〉時 `null`**（`false` と分ける。2026-12-06：同意の画面は保存してある値を初めの選びにしない。`null` で同意がある Pro+ は「定期更新を設定する」の明示の選びに入る：W-10a2・小-7） |
| `saveConsent({periodicUpdate?})` | 版＝`FX_CONSENT_VERSION`・`acceptedAt`＝今（ISO）で書く。Web の本番・無料版では書かない。`periodicUpdate` は Pro+ の時だけ書く（2026-12-06：**Pro の同意・選びを渡さない呼び方は、定期更新の欄を消す**）。定期更新だけ書く操作は同意の欄を壊さない。`revokeConsent()` も定期更新の欄を消す |
| `revokeConsent()` | 同意を消す（どのプラン・端末でも可）。旅行・記録・スナップショットは消さない |
| `setPeriodicUpdate(on)` | Pro+ かつ取得できる環境の時だけ |
| `decideConfirm('use'｜'keep'｜'manual')` | 「使う」は **W-08 `setTripAutoRate`**（非使用中の旅行にも書ける）で書く。取得の経路の `setActiveTripAutoRate` は使わない。取得できる環境・同意あり・値の形・14日以内を書く前に確かめ、0件（false）は `changed`。**確認待ちは、受け取った直後（書く前）に消す**（二重に押した 2 回目は `no_pending`＝書かない）。**書く直前に旅行を読み直す**（W-10a2・新中-E）：アーカイブ済み・削除済み・手動へ切り替え済み・L か H が変わった・確認待ちの値より新しい取得日時の値が既にある旅行へは**書かず `changed`**（使用中でない・アーカイブしていない旅行へは今までどおり書ける）。結果 `write_error`・`changed` は画面が保存済みのスナップショットで組み直す（`refreshStored`） |

画面は `fx-storage-core`・`fx-service`・`use-fx-deps*`・`fx-actions-core` を import しない（静的試験で固定：`use-fx-actions` から取り込める名前は `useFxActions` だけ）。

**(4) 辞書のキー（W-10c が 13 言語へ入れる。下の日本語は案。`{…}` は値の差し込み）**

| キー | 日本語の案 |
|---|---|
| `fx.notice.reference` | 為替レートは参考値です。実際の両替・支払いのレートとは異なります。 |
| `fx.notice.usage` | 自動で取得したレートは、旅行の支出の換算にだけ使います。 |
| `fx.notice.noAdvice` | 税務・会計・投資の判断には使用しないでください。（用途の注意。初回の自動取得の説明＝同意の画面と設定の画面に出す。出所：GX-14 調査 §6-2「アプリが出すべき注意の案」案2・設計 §4-10〈上の「注意の文」〉。(4) のキー表から漏れていた物を W-10c で補った。文言の確定は Human＝HX-3） |
| `fx.attribution.frankfurter` | 為替データ：Frankfurter（欧州中央銀行などの公表値） |
| `fx.attribution.ecb` | 為替レート：欧州中央銀行（ECB）の参照レートをもとに、本アプリが計算した参考レートです。ECB の参照レートは ECB のウェブサイトで無料で入手できます。（GX-14 調査 §3 の案1の「予備が ECB の時」の文を**そのまま**。W-10c 検品・中-5 b で、前の短い形「為替データ：欧州中央銀行（ECB）の参照レート」から差し替えた。13言語。**文言の確定は Human 待ち（HX-3・H-X08）**）|
| `fx.provenance.manual` | 手動で入力したレート |
| `fx.provenance.domestic` | 自国の通貨なのでレートは不要です |
| `fx.provenance.auto` | 自動取得（{provider}・{date}） |
| `fx.provenance.autoMissing` | 自動取得のレートがまだありません |
| `fx.provenance.previousValue` | 前に入力したレート（1 {local} = {rate} {home}） |
| `fx.provider.frankfurter` | Frankfurter |
| `fx.provider.ecb` | 欧州中央銀行 |
| `fx.provider.mock` | 開発用のダミー |
| `fx.provider.unknown` | 出所不明 |
| `fx.state.fresh` | 最新です |
| `fx.state.stale` | 少し古いレートです |
| `fx.state.needsConfirmation` | 古いレートです。確認が必要です |
| `fx.state.unavailable` | 古すぎるため使えません |
| `fx.staleNotice.stale` | このレートは {days} 日前のものです。 |
| `fx.staleNotice.needsConfirmation` | このレートは {days} 日前のものです。使う前に確認してください。 |
| `fx.staleNotice.unavailable` | このレートは {days} 日以上前のもので、使えません。再取得するか、手動で入力してください。 |
| `fx.staleNotice.use` | 古いことを承知で使う |
| `fx.staleNotice.futureFetched` | このレートの取得日時が、端末の日時より先になっています。端末の日時をご確認ください。（W-10a2・小-8：取得日時が端末の今より先の自動の値を「0日前」と見せない。**辞書へは13言語とも入っている**（W-10b で入れ、W-10c で全言語・複数形の形を確かめた。以前ここにあった「まだ入れていない」は古い記述）。画面の表示の語は `fx-screen-core` の `FX_KEYS.noticeFutureFetched`） |
| `fx.consent.title` | 為替レートの自動取得 |
| `fx.consent.body` | 為替レートを取得するため、このアプリは、取得元（中継のサーバー、または Frankfurter）の決まった同じアドレスへ接続します。送る要求は全ての利用者に共通で、アプリの名前と版が含まれますが、あなたを識別する値・撮影した画像・支出の内容・使う通貨の組は含みません。ただし、通信の性質上、あなたの IP アドレスは接続先に届きます。いつでも取り消せます。（W-10c 検品・中-5 c で書き直した。**設計 §4-10 の「全端末が同じ固定の URL」「識別する物を送らない」「IP アドレスは要求に付いて届く」を、そのまま言う**。前の版の「通貨の組み合わせなどの情報を…送ります」は、実際の要求（固定の URL・通貨の組を含まない）と食い違っていた。13言語。**文言の確定は Human 待ち（HX-3・H-X08）**）|
| `fx.consent.updated` | 説明の内容が更新されました。もう一度ご確認のうえ、同意してください。 |
| `fx.consent.accept` | 同意する |
| `fx.consent.decline` | 同意しない |
| `fx.consent.periodic` | 自動で定期的に更新する（Pro+） |
| `fx.consent.periodicTitle` | 定期的な自動更新の設定（同意済みで定期更新が未設定の Pro+ の画面の題。W-10c 検品・小-D。13言語・AI の下書き） |
| `fx.consent.periodicBody` | 為替レートの自動取得には、すでに同意いただいています。ここでは、定期的な自動更新を使うかどうかを選びます。取得先や送る情報は、これまでと変わりません。（同上。H-2・AI の案） |
| `fx.consent.saveFailed` | 同意を保存できませんでした。もう一度お試しください |
| `fx.consent.revokeFailed` | 取り消しを保存できませんでした。このアプリを開いている間は取得しません。もう一度お試しください |
| `fx.consent.periodicSaveFailed` | 定期的な更新の設定を保存できませんでした |
| `fx.settings.title` | 為替レートの自動取得 |
| `fx.settings.freeGuide` | 為替レートの自動取得は Pro 以上で使えます。 |
| `fx.settings.autoFetch` | 為替レートを自動で取得する |
| `fx.settings.periodic` | 定期的に自動更新する |
| `fx.settings.periodicProPlusOnly` | 定期的な自動更新は Pro+ で使えます。 |
| `fx.settings.periodicUnset` | 定期的な自動更新は設定されていません。（Pro+ で同意があり、保存してある定期更新の値が無い・読めない時。**前の版は「…設定を読み込めませんでした。」**。W-10c 検品・中-6：**「無い」と「読めない」を区別できない**ので、行動につながる「設定されていません」へ。H-2・AI の案）|
| `fx.settings.periodicSetup` | 定期更新を設定する（上の文の下のボタン。押すと同意の画面へ進む。**W-10c 検品・中-6 で新設**。13言語。H-2・AI の案）|
| `fx.settings.lastFetch` | 最後の取得：{time} |
| `fx.settings.nextAuto` | 次の自動更新：{time}以降（**目安**：最後の成功から12時間後。過ぎた時刻・定期更新が off の時・**使用中の旅行が自動でない時**は出さない〈定期更新は自動の旅行でだけ通信する。確認の検品・小-B〉。W-10c 検品・小-6。`{time}` が文の途中に入る9言語（en・es・fr・de・pt・it・id・vi・th）は、「…：{time} 以降」と文の終わりに寄せた言い回しに直した〈小-5・H-X08〉）|
| `fx.settings.provider` | 取得元：{provider} |
| `fx.settings.status.ok` | 取得できています |
| `fx.settings.status.failed` | 前回の取得に失敗しました |
| `fx.settings.status.none` | まだ取得していません |
| `fx.settings.planDropped` | プランが変わったため、自動取得は使えません。保存済みのレートはそのまま残ります。 |
| `fx.settings.periodicStopped` | プランが変わったため、定期的な自動更新を止めました。 |
| `fx.settings.revoke` | 同意を取り消す |
| `fx.refetch.button` | 最新のレートを取得 |
| `fx.refetch.fetching` | 取得中… |
| `fx.refetch.wait` | {time}以降に再取得できます |
| `fx.refetch.askConsent` | 取得するには、同意が必要です |
| `fx.refetch.freeGuide` | 自動取得は Pro 以上で使えます |
| `fx.result.updated` | レートを更新しました |
| `fx.result.storedApplied` | 保存してあるレートを使いました |
| `fx.result.noUpdate` | 新しいレートはありませんでした |
| `fx.result.interrupted` | 旅行が切り替わったため、更新を見送りました |
| `fx.result.notApplied` | レートを旅行に反映しませんでした |
| `fx.result.needsConfirm` | 前回と大きく違うレートです。確認してください |
| `fx.result.applyFailed` | レートを旅行に反映できませんでした |
| `fx.result.fetchFailed` | レートを取得できませんでした。しばらくしてからお試しください |
| `fx.result.notRunRetry` | 別の更新が動いていました。もう一度押してください |
| `fx.result.withinInterval` | 少し前に更新したばかりです。{time}以降にお試しください |
| `fx.result.needsConsent` | 取得するには、同意が必要です |
| `fx.result.needsPlan` | 自動取得は Pro 以上で使えます |
| `fx.confirm.surge` | 新しいレートは前回から大きく変わっています（1 {local} = {rate} {home}）。 |
| `fx.confirm.implausible` | 新しいレートは、目安から大きく外れています（1 {local} = {rate} {home}）。 |
| `fx.confirm.useNew` | 新しいレートを使う |
| `fx.confirm.keep` | 今のまま使う |
| `fx.confirm.dismiss` | 閉じる |
| `fx.confirm.manual` | 手動で入力する |
| `fx.confirm.done` | 新しいレートを使います |
| `fx.confirm.changed` | 旅行の状態が変わったため、反映しませんでした |
| `fx.confirm.notAllowed` | 今は使えません（プランまたは同意をご確認ください） |
| `fx.confirm.invalid` | このレートは使えません |
| `fx.confirm.unusable` | 古すぎるレートのため使えません |
| `fx.confirm.writeError` | 保存できませんでした。もう一度お試しください |
| `fx.failure.tripUpdate` | 前回、レートを旅行へ反映できませんでした |
| `fx.switch.toAutoConfirm` | 自動に切り替えます。前に入力したレート（1 {local} = {rate} {home}）は使わなくなります。 |
| `fx.switch.toManual` | 手動で入力する |
| `fx.mixed.title` | このレートは手動で入力されています（前の版のアプリで入力された可能性があります） |
| `fx.mixed.backToAuto` | 自動に戻す |
| `fx.mixed.keepManual` | 手動のまま使う |
| `fx.edit.autoSummary` | レートは自動で取得します（{local} → {home}） |
| `fx.edit.toRateSetup` | レートの設定へ |
| `fx.edit.localChangeConfirm` | 現地通貨を変えると、今のレートは消えます。よろしいですか？ |
| `fx.edit.localChangeRefetch` | 現地通貨を変えました。保存してあるレートから入れ直します |
| `fx.edit.toDomestic` | 自国の通貨のため、レートは不要です |
| `fx.edit.notFound` | 旅行が見つかりませんでした |
| `fx.edit.rateLocked` | この旅行のレートは、ここでは変えられません |
| `fx.edit.notApplied` | 保存できませんでした |
| `fx.edit.invalidAutoRate` | 自動の旅行のレートの値が正しくありません |
| `fx.edit.brokenValue` | 保存してあるレートの値が壊れています。再取得するか、手動で入力してください |
| `fx.create.freeGuide` | 自動取得は Pro 以上で使えます。レートを手動で入力してください |
| `fx.create.fetch` | 参考レートを取得 |
| `fx.create.fetching` | 取得中… |
| `fx.create.useValue` | このレートを使う（1 {local} = {rate} {home}・{date}） |
| `fx.create.confirmFirst` | 目安から外れているため、先に確認してください |
| `fx.create.failed` | レートを取得できませんでした |
| `fx.create.noPair` | この通貨の組み合わせは、保存してあるレートにありません |
| `fx.create.unusable` | 保存してあるレートが古すぎて使えません |
| `fx.create.enterManually` | レートを手動で入力する |

**(5) 本単位で決めたこと（設計が黙っていた点）**

1. 通信しない反映の古さ：**14日超だけ書かない**（7日超〜14日は書く）。設計の §4-7-7（保存済みは古さを見ずに書く）は取得経路の話で、変えていない。
2. 通信しない反映は**間隔の内側の `not_due` と契機 `stored` だけ**。Pro の起動・前面復帰・定期更新 off の最初の `not_due` では書かない（§4-4）。
3. L を変えた後の入れ直しは、**値を必ず消してから**保存済みから作る（古い L の値を新しい L に残さない：INV-11）。
4. 確認の「使う」の書き込みは `setTripAutoRate`（W-08）。取得経路の `setActiveTripAutoRate`（使用中の旅行だけ）は使わない。確認待ちは失敗・例外でも必ず消す。
5. `FxStorage.readConsentStatus()` を足した（同意の状態を `present`／`outdated`／`none`／`unreadable` に分ける。版の違う同意＝「更新」の文のため）。
6. 画面が知らせるかは**画面が要求した契機**で決める（`manual`・`create` だけ）。結果の `trigger` ではない。

**(6) 設計が決めていなかった・本単位でも決めていない点（Human または後の単位）**

- **取得に失敗した後に、保存済みのスナップショットで値のない自動の旅行を埋めるか**。~~今は埋めない（失敗の後は `stored` を呼ばない）~~ ← **誤り（W-10a2・小-1 で訂正）**。実際は**埋まる**：値のない自動の旅行・2日前の保存済みスナップショット・取得に失敗、の後、**次の前面復帰（約5分後）の最初の `not_due`（失敗の間隔の内側）が `stored: applied` で旅行へ入れる**（Pro の手動の再取得も、約10秒後に間隔の内側で同じ）。失敗の直後の同じ契機の中では入らないが、その後の契機で入る。これを「よい」とするかは Human が決める事（(11)）。
- 7日超〜14日の保存済みの値を、確認なしに旅行へ書いてよいか（今は書き、レートの解決が確認を求める）。
- `stored` の失敗（書けなかった）をユーザーに知らせるか（今は kv にも store にも残さない＝知らせない）。
- 辞書の文言（上の日本語は案。法務・表示の確認は W-10c）。
- 「手動→自動」の切り替えで、旅行へ値を入れる契機（`switchTripToAuto` に値を渡す作り方は `pairValueForCreate` と同じ）。

**(7) 今の利用者への影響**：なし。`src` の画面・辞書・DB の定義・マイグレーションは変えていない。新しい関数・hook を呼ぶ画面はまだ無い。`runFxRefresh` の `not_due`（間隔の内側）で、Pro 以上・同意あり・使用中が自動の旅行の時に限り、**保存済みのスナップショットが旅行へ入ることがある**（通信は増えない。同意を取る画面がまだ無いので、今の利用者の端末では同意が無く、実際には起きない）。`conversion_history`・`exchange_rates` は書かない。

**(8) W-09 の確認の検品（`d523764`）の指摘への対応（W-10a の中で）**

| 指摘 | 対応 |
|---|---|
| 新中-C 設定の書き込みの競合 | **直した（置き場の側）**。`fx-storage-core` の `writeConsent`・`writePeriodicUpdate` を、置き場（`io`）ごとの**1本の列**に並べた（前の書き込みが終わってから読む。列に載る処理は内側で例外を握りつぶして boolean を返すので、前の書き込みが失敗しても列は止まらない。同じ `io` を使う別の `createFxStorage` も同じ列）。待たずに続けて呼んでも、順に待った時と同じ置き場になる。`useFxActions` の入口は、画面が1つずつ `await` して呼ぶ形を前提にする（置き場の側でも守る） |
| 新小-9 取り消しが false（置き場が読めない） | **画面 core が false を「書けていない」として扱う**：`describeWriteOutcome(kind, outcome)`＝同意を書けなかったら「同意済み」と、取り消しを書けなかったら「同意なし」と見せない（`consentAfter: 'unchanged'`＝`readView` で読み直す）。同意と定期更新の選びは 1 回の書き込み（W-10a3・小-14。下の小-14）なので、「同意は書けたが選びだけ書けない」結果は無い（`periodic_write_failed` の扱いは外した。W-10c でも画面に枝を持たない：知らない理由は同意の失敗として扱う）。**読めない時の取り消しは、このアプリが動いている間だけ「同意なし」にする**（`fx-storage-core` のメモリの印。通信を止める側＝安全な側。置き場には書かない＝再起動すると元の同意が戻り得る。次に同意の欄の書き込みが成功したら消える）。**Human が決める事**（下） |
| 新小-10 最後の読みだけ失敗 | **拾う**。旅行へ書く直前の読み直しだけ落ちると、スナップショットは保存されて残り旅行は古いままになるが、通信しない反映（契機 `stored`、および手動の再取得が間隔の内側で `not_due` になった時）が次に旅行へ入れる。試験で固定（`fx-classify-memo-w10a.test.mjs`）。`fx-run-types.ts` の注釈「結果を捨てた」を実際の動き（旅行・状態へ書かずに終えた。直前の読み直しで落ちた時はスナップショットは残る）に合わせた |
| 新小-12 `trip_changed` で別の自動の旅行へ切り替えた | **拾う**。取得の結果は `trip_changed`（失敗にしない）で、切り替え先の旅行へは契機 `stored` が保存済みのスナップショットから入れる（試験で固定）。**画面（W-10b・W-10c）が、旅行を切り替えた時・画面を開いた時に `useFx().refresh('stored')` を呼ぶこと**が前提（呼ばなければ、次の取得まで入らない） |
| 新小-11 読めなかった試みを失敗の回数に数える | **動きは変えない**（通信を減らす側）。今の動きを試験で固定：次の本物の失敗 1 回で回数 2・次の自動の試みは 3 時間後・メモは取り消し→同意し直しの後も残る・旅行への反映の失敗の記録は引き継ぐ。**Human が決める事**（下） |
| 試験の不足（検品者の生き残り Q06・Q07・Q09・Q11・Q14・Q16・Q17・Q32・Q35・Q36・Q39） | **落ちる試験を足し、同じ変異を W-10 の変異検査に入れた**（`scripts/fx-w10-mutation-check.mjs`。すべて「止まった」）。**等しい変異と判断した物**：Q10（メモの `lastError` は `stateAfterFailure` が上書きするか `stateAfterSuccess` が `null` に戻すだけで外へ見えない）・Q08（`attemptMs(undefined)` は -Infinity で `-Infinity > x` はいつも偽＝元と同じ）。新中-C の「前の書き込みが失敗しても列が止まらない」は、列に載る処理が拒否されない作りなので外から壊せない（試験は片方の失敗・読みの失敗で確かめてある） |
| 新小-13・14 静的な試験の誤検出と抜け | **今回は直さない**（今の `src` と merge 後の木では誤検出 0）。**W-10 の画面を書く人への注意**：静的な試験（`fx-static-kit.test.mjs`）は、別名 `const g = globalThis` と同じ名前の変数の添字・引数名 `window`／`self`／`global` の添字・`.fetch()` という名前の関数・`require.context` を書くと落ちる。抜ける形のうち「画面が kv-store で `fx_settings_v1` を直接書く」だけは、静的な試験に足した（`fx_settings`・`fx_snapshot`・`fx_state` の文字列が `src/lib/fx` の外のコードに出ない：`fx-static-w09.test.mjs`） |

**(9) W-10 の画面の線（`fx-screen-core` の規則と、W-10b・W-10c への約束）**

1. `skipped/storage` は失敗として見せない（`readRefreshResult` は無音。store も変わらない：`reduceRunResult` は `stored` の無い `skipped` を写さない）。
2. `skipped/trip_changed`（`tripUpdate.reason`）は失敗として見せない（`fx.result.interrupted`）。
3. 設定の書き込み（同意・取り消し・定期更新）は **1つずつ `await` する**。置き場の側でも1本の列に並ぶ。
4. 書き込みの `ok: false` は「書けていない」：`describeWriteOutcome` を通して表示する。
5. **（2026-12-06 に変えた。W-10a の時は「取り消しても `periodicUpdate` は残る・同意の画面は保存してある今の値を見せる」）取り消し（`consent = null`）と、定期更新の選びの無い同意（Pro の同意）は、`periodicUpdate` の欄を消す**＝取り消し・Pro の同意の後の `readView().periodicUpdate` は `null`。Pro+ の同意の画面は、保存してある値を初めの選びにせず、常に未選択から始める（`describeConsentPrompt(plan, consent, device)` は `periodicChoice: { shown }` だけ）。Human の決定 2026-12-05 §3。取り消しの保存が失敗した時は、置き場の同意・定期更新の欄は元のまま（書かれていない）で、メモリの印が効く間の読みは `null`。
6. 画面は `fx-storage-core`・`fx-service`・`fx-storage`・`use-fx-deps*`・`fx-trip-access`・`fx-actions-core` を**型でも**取り込めない（静的試験 `SCREEN_FORBIDDEN`）。設定の読み書きは `useFxActions()` の入口から。

**(10) Human が決める事（W-10a で追加）**

- ~~取り消しで `periodicUpdate` を off に戻すか~~ → **決まった（2026-12-06）：取り消しと、選びの無い同意（Pro の同意）は `periodicUpdate` の欄を消す**（(9)-5）。**未決**：Pro+ → Pro → Pro+ で、取り消しも同意の保存も挟まない時に、前の `periodicUpdate` を残してよいか（今は残る。Human の判断待ち）。
- 読めなかった試みを、失敗の回数に数えてよいか・メモを同意し直しで消すか（今は数える・消えない：(8) 新小-11）。
- 読めない時の取り消しを、メモリの印で「アプリが動いている間だけ同意なし」にする形（今は入れてある）でよいか。再起動で元の同意に戻り得る（置き場へ書けないため）。
- 取得に失敗した後に保存済みで値の無い自動の旅行を埋めるか。~~（(6) の最初の項目。画面が `refresh('stored')` を呼ぶかで決まる）~~ ← **訂正（W-10a2・小-1）**：実際は、画面が `refresh('stored')` を呼ばなくても、**失敗の後の次の契機（間隔の内側の `not_due`）が埋める**。現状でよいか・失敗の後は埋めないようにするかを決める（(11)）。

**(11) W-10a2：W-10a の独立検品（`d7bed2a`：重大0・中2・小12）への対応（第2.8版）**

*直したこと（試験は、直す前の `d7bed2a` で落ち、直した後で通る事を確かめた）*

| 指摘 | 対応 |
|---|---|
| 新中-D 返らない書き込みが、後の取り消しを永久に止める（列の退行：`d523764` では取り消しが返った） | **直した（W-10a2）が、W-10a2 の説明は中-F の道では成り立たなかった（W-10a3 で書き直し。下の (12)）**。①**取り消しは、列に並ぶ前に**「同意なし」のメモリの印を立てる。②**列の 1 件に打ち切り**（`FX_STORAGE.settingsWriteTimeoutMs`・候補 5 秒・Human 未確定）。過ぎたら「書けていない」（false）を返して列を進める＝`revokeConsent()`・`saveConsent()`・`setPeriodicUpdate()` は**必ず返る**。③**順の逆転**：打ち切った古い書き込みが後から置き場へ届く道。W-10a2 は「それより新しく書けた内容があれば、その内容を書き直す」としたが、**新しく書けた内容が無い時・古い読みから同意を拾って書く時**に取り消しが消える道が残っていた（中-F：検品の L①・L②・全部の順の格子で、3 操作の全台本 165 道）。W-10a3 は、これを「**利用者の最後の同意の操作**」（`intent`）で直した（(12) の 1）。④「打ち切られた同意は置き場に無い限り効かない」は、W-10a2 の説明としては不正確だった：打ち切った同意の書き込みは、**後から届けば置き場に入り、効く**（開示 9）。この行の「保証」は、(12) の 3 の数と条件の範囲に限る |
| 新中-E `decideConfirm('use')` がアーカイブ済みの旅行へ書く | **直した**。書く直前に旅行を読み直し（`FxActionsDeps.readTrip`＝`deps.trips.getTrip`）、アーカイブ済み・削除済み・手動へ切り替え済み・L か H が変わった・確認待ちの値より新しい取得日時の値が既にある旅行へは書かず `changed`（確認待ちは消える）。使用中でない（アーカイブしていない）旅行へは今までどおり書ける。二重に押した 2 回目は、確認待ちを**書く前に**消すので書かない（`no_pending`）。`describeConfirm` は使用中の旅行の id（`activeTripId`）を受け取り、確認待ちの旅行と違う時は `shown=false`。`write_error`・`changed` は `refreshStored: true`（画面が保存済みで組み直す）。**読み直しと書き込みの間（1 つの `await`）の隙は残る**：`setTripAutoRate`（W-08）の SQL は使用中・アーカイブを見ない（`setActiveTripAutoRate` の条件を足すと、使用中でない旅行へ書ける今の意味が変わるので触らない）。隙の間にアーカイブされると書ける（試験できない範囲：実機・DB の並行） |
| 小-4 模擬の保存済みの値が通信しない反映で旅行へ入る | **直した**。取得の経路の `allowMock`（出所が `mock` の Build だけ）と同じ線 `isAllowedSnapshot` を、通信しない反映（`applyStoredToTrips`）と `pairValueForCreate` に入れた（模擬を許さない Build は、`provider`・`via` のどちらかが `mock` の値を使わない）。全組の試験（レビューの `s1.mjs` と同じ軸 46,200 組。`fx-stored-full-w10a2.test.mjs`） |
| 小-5 `pairValueForCreate` が急変の印を見ない | **直した**。`decideTripAutoUpdate(null, value, suspect)` で、値なしの旅行の判断（`planTripAutoApply`）と同じく、`suspect` に L か H がある組は `confirm`（`surge` と同じ扱い） |
| 小-6 国内の旅行に「自動にする」が出る | **直した**。`describeSwitchToAuto` は L・H を受け取り、L = H は `shown=false` |
| 小-7 同意の画面の定期更新の既定が「保存した値が無い」と「off」を区別しない | **直した**。`FxStorage.readPeriodicUpdate()`（保存してある値。無い・読めない・形が違う時は `null`）・`readView().periodicUpdate` は `boolean｜null`。**（2026-12-06 に変えた）保存してある値は初めの選びにしない**：Pro+ の同意の画面は常に未選択（使う・使わない）から始め、`null`（欄が無い＝取り消し・Pro の同意の後を含む）で同意がある Pro+ は「定期更新を設定する」の明示の選びに入る。前の版は「`null`＝§4-10 の既定（on）、保存してある `false`＝off」 |
| 小-8 取得日時が端末の今より先でも「0日前」 | **直した**。別の枝：`daysAgo=null`・`fetchedInFuture=true`・文のキー `FX_KEYS.noticeFutureFetched`（辞書へは未追加：(4) の提案）。古さの注意（`unavailable` など）があればそれを先に出す |
| 小-9 読めなかった試みのメモが `FxStorage` ごと | **直した**。メモの鍵を保存先（`KvIo`）にした（`FxStorage.identity`）。列・取り消しの印と同じ単位。別の `useFx()` からの手動の再取得も、同じ間隔の内側では通信しない |
| 小-10 置き場のキーの静的検査の誤検出 3 件・抜け | **直した**。構文木で文字列の**値**を求めて、キーの形（`fx_(settings\|snapshot\|state)_v<数字>`）を探す。誤検出（`'fx_settings_opened'`・変数名 `fx_state`・`'see fx_snapshot docs'`）は出ない。連結・`join`・`concat`・テンプレートの差し込み・同じファイルの `const`・`toLowerCase`・`String.fromCharCode`・エスケープ・`.js`/`.mjs`/`.cjs`・`lib/fx` の新しいファイル（`fx-storage-core.ts` だけが持ち主）を見つける。**守れない範囲**（関数の引数・props・環境変数・別のファイルの `const` を import して連結・`replace`/`slice`/`split` などで組む文字列・`atob`・`eval`）は検査を通る：試験ファイルの頭に書いた。置き場の入口は `createFxStorage` の 1 か所 |
| 小-11 確認待ちの値より新しい値が入った旅行へ書く | **直した**（新中-E に含む：取得日時の比べ。同じ取得日時は書ける） |
| 小-12 生き残りの変異 | C15・E03・A13・R13・T05・P02・F01/F02/F04・Q12・Q14・Q15・Q35 に**落ちる試験を足し**、同じ変異を `scripts/fx-w10a2-mutation-check.mjs` に入れた。F01/F02/F04・E03 は `use-fx-actions.ts`・`use-fx.ts` の**本物のソース**を構文木から CommonJS にして、偽の react・偽の依存で動かす試験（`use-fx-actions-w10a2.test.mjs`）。**等しい変異**：Q08・Q10・Q39（W-10a の一覧の理由のとおり）。W-10a2 で新たに等しいと判断した物は、スクリプトの頭に理由を書いた |

*開示と実際（動きは変えていない。Human が決める）*

1. **（小-1）取得に失敗した後の埋め直し**：(6) の最初の項目の訂正のとおり、失敗の後に**保存済みのスナップショットが旅行へ入る**（値のない自動の旅行・2 日前の保存済み・取得失敗の後、次の前面復帰〈約 5 分後〉の `not_due` で `stored: applied`。Pro の手動の再取得は約 10 秒後）。**これでよいか**。
2. **（小-2）「今の値のまま」は覚えない**：確認（急変）で「今のまま使う」を押しても、その選択は保存されない。急変の値は保存済みのスナップショットに残るので、**前面復帰のたびに同じ確認がまた立つ**（`stored`・`not_due`）。押した選択を覚えるか（旅行ごと・値ごと・期間）は Human が決める。
3. **（小-3）Pro の `stored` は値を黙って変える**：Pro は、設計 §4-4 では「値が変わるのは作成・手動の再取得・（Pro+ の）定期更新の時だけ」だが、`stored` は、間隔の内側の `not_due`（Pro でも前面復帰の最初の `not_due`では動かないが、手動の再取得の間隔の内側などでは動く）や契機 `stored` で、保存済みのスナップショットから**旅行の値を変える**。§4-4 と食い違う場面がある。Human が決めるまで現状のまま。
4. 取り消しの後に同意し直すと、**取り消しの前に取得した値が入る**（保存済みのスナップショットは取り消しで消さない）。取り消しでスナップショットを消すか。
5. 取り消しの印（メモリ）は**再起動で消える**（置き場へ取り消しを書けなかった時だけ。(10) の 3 つ目と同じ）。
6. ~~取り消しで定期更新を off に戻すか（(9)-5）。~~ → 決まった（2026-12-06）：取り消し・Pro の同意で欄を消す。**未決**：取り消しも同意の保存も挟まない Pro+ → Pro → Pro+ の値の扱い（(10)）。
7. 読めなかった試みを失敗に数えるか（(8) 新小-11）。
8. `stored` の書けなかった失敗を、利用者へ知らせるか（今は知らせない）。
9. **（W-10a2 の新しい点・W-10a3 で書き直し）打ち切った同意の書き込みが後から届く**：書き込みが打ち切りを過ぎてから置き場へ届くと、画面に「書けなかった」と出した後でも、**利用者の最後の同意の操作が同意なら**届いた内容が効く（同意が効く・定期更新が変わる）。**ただし、同じ起動の間に先に取り消しがあれば（取り消しの印が立っている間）、届いた同意は再起動まで効かない**（読みは同意なしのまま。同意が書けたと確かめた時だけ印が下りる）。最後の操作が**取り消し**なら、届いた同意は置き場へ書き直しで打ち消す（取り消しが勝つ。書き直しが書けるまでの間も、読みは同意なし）。W-10a2 の「新しい書き込みが無ければ、届いた内容が効く」は、**最後が取り消しの時は成り立たなかった**（中-F）。**届いた同意が効く側（最後が同意）は直していない**：同意が false（「保存できませんでした」）を返したのに、その同意が後から効く道が、全部の順の格子に残る（(12) の 3 の F・F2。数は固定してある）。「届いた古い同意を打ち消す（書く前の内容へ戻す）」形にするかは Human が決める。今の動きを試験で固定した（`fx-stored-w10a2.test.mjs`・`fx-storage-lattice-w10a3.test.mjs`）。
10. 取り消しが、返らない書き込み N 件の後ろに並ぶと、**書けるまで約 N × 打ち切り**（5 秒の候補なら 1 件で約 5 秒）かかる。印は並んだ時点で効くので、通信と旅行への書き込みは**すぐ**止まる。`saveConsent` は同意と定期更新の 2 回書くので、最悪で約 2 倍。

*Human が決める事（W-10a2 で追加）*

- **設定の書き込みの打ち切りの値**（候補 5 秒：`config/fx.ts` の `FX_STORAGE.settingsWriteTimeoutMs`）。
- 上の「開示と実際」の 1〜8。
- 新しい辞書のキー（`fx.staleNotice.futureFetched`）の文言と 13 言語（W-10c）。→ **13言語とも辞書に入っている**（W-10c で確認）。文言の母語の確認は H-X08。

**(12) W-10a3：W-10a2 の確認の検品（`78f1c2b`：重大0・中1・小11）への対応（第2.9版）**

**1. 中-F（取り消しが、遅れた書き込みで消える）：設計**

- 検品の再現：L①（取り消し ×2 が両方 `write_failed` → 定期更新を off → 遅れた書き込みが 2 番目・1 番目・定期更新の順に届く → 同意ありに戻り、手動の再取得が 1 回通信する）・
  L②（同意が `write_failed` → 取り消しが ok → 遅れた同意が届く → 定期更新の切り替え → 同意ありに戻る）。
  3 操作（取り消し R・同意 C・定期更新 P）の全台本・全部の順の格子では、「最後が取り消しなのに同意あり」が **165 道**（台本 RRP・CRP・PRP。`d26b185`）。
- 直し方（`fx-storage-core.ts`・列 `SettingsLane`）：レーンが「**利用者の最後の同意の操作**」（`intent`：取り消し／同意／まだ無い）を持つ。`writeConsent` を**呼んだ時点**で決まる。
  1. **最後が取り消しの間**：読み（`readSettings`・`readSettingsChecked`・`readConsentStatus`・`readView`）は同意なし。列の書き込み（定期更新の切り替え・書き直し）は、読んだ中身に同意が在っても**必ず `consent: null` で書く**
     （古い読み・後から届いた中身から同意を拾って書くと、それが「確かめた中身」になって、取り消しが消える）。
  2. **取り消しの印**（`revoked`）を下ろすのは、**後の同意の操作が書けたと確かめた時だけ**。取り消し自体が書けても下ろさない（再起動までメモリに残る）。
     取り消しが書けた後の読みは、置き場の設定から**同意だけ外して**返す（null ではない）。**2026-12-06：取り消しの書き込みは定期更新の欄も消す**（`writeConsent(null)`）。同意を書く書き込みは、定期更新の欄を必ず書く（Pro+ の選んだ値）か消す（Pro・選びの無い同意＝`writeConsent(同意, null)`）＝同意が在って定期更新の欄だけ前の値のまま残る状態を作らない。取り消しの保存が失敗した時の置き場は元のまま。
  3. **最後が同意**の時は、W-10a2 と同じ動き（印は下ろす）。
  4. 打ち切った書き込みが後から届いた時、最後が取り消しなら、新しく書けた内容が無くても、**届いた中身に同意が在る時だけ**書き直す（置き場の同意を `null` に戻す）。書き直している間も、読みは同意なし。
     届いた中身に同意が無ければ書き直さない（小-27：書き込みが打ち切りより遅い置き場で、同じ中身の書き直しが止まらなかった。再現：打ち切り 40 ms・書き込み 60 ms で、書き込みの数が 0.3 秒ごとに 6 → 10 → 15 → 19。`d26b185` は 1 のまま。直した後は 1）。
  5. 書き直しが書けなかった時の印（`revokeUnconfirmed`）は、**最後の操作が同意で、その同意が書けたと確かめてあれば立てない**（小-25：取り消しが打ち切り → 定期更新 → 同意が true → 遅れた取り消しが届く → 書き直しが打ち切り、で同意なしになっていた。`d26b185` は同意あり。この形は 1,450 → 24 道）。
- **安全な側**：逆向き（最後が同意なのに最後まで同意なし）は、通信を止める側。数は下の 3 の表のとおり：L は旧（9,183）より少ない。**P は旧（10,080）より多い（10,458）**が、1 節あたりの割合は下がる（3.08% → 2.21%）。W-10a3 の最初の版は「数は増やしていない」と書いたが、L 9,183 → 11,601・P 10,080 → 11,344 と**増えていた**（小-26）。小-25・小-27 の直しで下がった。

**2. 指摘ごとの直し**

| 指摘 | 対応 |
|---|---|
| 中-F | 上の 1。試験：`fx-actions-w10a3.test.mjs`（L①・L②・L③＝本物の `createFxActions`・サービス・DB・偽の fetch・打ち切り 40 ms）・`fx-storage-lattice-w10a3.test.mjs`（全部の順の格子） |
| 小-13（古い読みから同意を拾って書く） | 上の 1-1 で直した（列の書き込みは、最後が取り消しなら同意を入れない）。**残る範囲**：取り消しを**呼ぶ前に組み終わっていた**書き込み（中身が呼ぶ前に決まっている物）が後から届く道。`execute` の時点（読んだ後・書く前）の `intent` で `consent: null` に直すので、組み終わっただけの物は直る。**置き場へ既に発行された書き込み**（`set` が呼ばれた後）が、取り消しの書き込みより後に届く道は、届いた後の書き直し（1-4）で直るが、書き直しが書けるまでは置き場に同意が在る（読みは同意なし） |
| 小-14（同意と定期更新の選択が 2 回の書き込み） | **1 回の書き込み**にした（`writeConsent(consent, periodicUpdate?)`）。2 回に分ける理由は無い（Pro は選択を渡さず、同意だけ書く。2026-12-06：その時、定期更新の欄は消す＝`writeConsent(同意, null)`）。`periodic_write_failed` は `saveConsent` から返らなくなった（小-31：型と `describeWriteOutcome` から外した。知らない理由は「書けていない」＝失敗・前の表示のまま） |
| 小-16（`describeWriteOutcome('revoke', 失敗)`・`readView().periodicUpdate`） | 取り消しの失敗は `consentAfter: 'none_until_restart'`（型に追加。実際の読みは同意なし＝メモリの印が通信を止めている。再起動で置き場の同意が戻り得る）。印が効いている間の `readPeriodicUpdate()` は **null**（同意なしの間は選択を見せない）。取り消しが書けた後も **null**（2026-12-06：取り消しは定期更新の欄も消す。前の版は「置き場の値」）。取り消しの保存が失敗した間の置き場は、同意も定期更新の欄も元のまま |
| 小-17（確認 ↔ `changed` の往復） | 新しさの比べを、取得の反映（`planTripAutoApply`）と確認の「使う」（`isWritableTarget`）で**同じ関数** `isNewerForTrip`（`fx-apply-core.ts`）にした。取得日時が端末の今より許容（6 時間：`FX_VALIDATION.futureToleranceMs`）を超えて先の旅行・急変の値の旅行で、確認 → `changed` → 組み直し → また確認、の往復が起きない。同じ・古い取得日時は書かない（W-10a2 は「同じは書ける」だった。取得の反映と同じ規則に揃えた） |
| 小-18（読み直しと書くの間に旅行が変わる） | 確認の「使う」だけに、条件を SQL の `WHERE` に持つ書き込み `confirmTripAutoRate`（`src/db/queries/trip-auto-rate.ts`）を足した。自動の行・`manual_rate = 0`・L と H が同じ・アーカイブでない・取得日時が新しい、を 1 文で見る。0 件なら `changed`。Web（`localStorage` の旅行）にも同じ条件（`confirmTripAutoRateInRows`）。既存の `setTripAutoRate`・`setActiveTripAutoRate` の SQL は変えていない。**SQL の新しさは JS の `isNewerForTrip` の近似**（時刻を `strftime` の同じ形に直して比べる。取得日時が読めない形の行は、JS は「比べない」・SQL は「比べない」で揃えた）。ずれは試験（`fx-actions-w10a3.test.mjs` の「小-18」）が見る |
| 小-22（先の取得日時の文） | `FX_DISPLAY.futureNoticeToleranceMs`（候補 5 分・**Human 未確定**。`config/fx.ts`）。端末の今より許容を超えて先の時だけ「先」の文。許容の内側は、今までどおり古さ（0 日前）を数える |
| 小-23（46,200 組の数） | 数を固定（書く 147・確認 42・何もしない 46,011）。`expected()` は旅行 × スナップショットの表（`OUTCOME`）から決める |
| 小-21（hook の依存配列の変異 H02〜H05） | 依存の変わり方を記録する偽の react（`useMemo(fn, deps)` は依存が 1 つでも変わった時だけ作り直す）で、`use-fx-actions-w10a3.test.mjs` に試験を足した（H02 プランを依存から外す・H03 依存を空にする・H04 `now` を 1970 年にする・H05 値の検査を外す、を止める） |
| 小-20（置き場のキーの静的検査） | キーの形を**完全一致**（`^(名前:)?fx_(settings\|snapshot\|state)_v<数字>$`）にして、誤検出 4 件（`'fx_state_v2_notice'`・`fx_settings_v1` を含む説明の文・`'fx_settings_v2_opened'`・型のリテラル）を消した。安い抜け道（数との連結・テンプレートの中の数・数の const・`let`・`var`・代入・`+=`・オブジェクトの値と鍵・三項・`\|\|`・`??`・`.mts`・`.cts`）を追う。**守れない範囲**は試験の頭に書いた（ソースの上から順の更新・ループの中で組む文字列・分割代入・スプレッド・`Object.entries` で取り出した値の連結 ほか） |
| 検品の生き残りの変異（L21・L14・L22/L23・L20・L18・L25・L40） | 新しい作りに合わせた同じ意味の変異を `scripts/fx-w10a3-mutation-check.mjs` に入れ、止まる事を確かめた |

**3. 直した後に残る範囲（数と条件）**

道具：`tools/test-helpers/fx-lattice-w10a3.mjs`。偽のタイマーと、読み・書き・届く・返る・失敗・打ち切りを 1 つずつ進める置き場で、本物の `createFxStorage` を流す（検品の `l1.mjs` の考え方）。
試験：`src/lib/fx/fx-storage-lattice-w10a3.test.mjs`。**範囲は、操作が R・C・P（と Q）の少数回で、置き場の動きが「読み・書きの届く・返る・失敗・打ち切り」の組み合わせである範囲**。
実機の置き場（`expo-sqlite/kv-store`）が書き込みの順を逆転させるか、書き込みが「届いたが返らない」があり得るかは**未確認**（下の 4）。

| 格子（台本 3 操作 R・C・P 全部 × 初期の設定 2 種。節＝調べた状態の数） | `d26b185` | W-10a3 |
|---|---|---|
| 書き直しの書き込みを含まない格子（`extraSets: 0`）の節 | 171,912 | 167,384 |
| 最後が取り消しなのに同意あり（S） | 90 | **0** |
| 最後が同意で true なのに同意なし（L） | 1,068 | 980 |
| 同上で、置き場の中身が違う（L2） | 960 | 922 |
| 最後が定期更新で true なのに置き場の値が違う（P） | 1,218 | 1,255（2026-12-06：取り消しが定期更新の欄も消すので、始めが true の道で取り消しを含む台本〈PRP・RPP〉の P が、始めが無い道と同じ数に増えた。以前は 1,190。旧が欄を残していたため、道具の P の値〈true〉と偶然に重なって数えなかっただけ） |
| 同意が false なのに、その同意が効く（F／F2） | 23,394／6,995 | 21,828／6,898 |
| 書き直しを 1 本まで含む格子（`extraSets: 1`）の節 | 326,976 | 473,082（小-25・小-27 の直しの前は 789,506） |
| S | **165**（RRP・CRP・PRP） | **0** |
| L／P | 9,183／10,080 | 8,865／11,184（直しの前は 11,601／11,344。P は 2026-12-06 の取り消しが欄を消す変更で 10,458 から増えた） |
| L／P の 1 節あたりの割合 | 2.81%／3.08% | 1.87%／2.36% |
| 同上、書き直しを 2 本まで含む格子の S | 165 | **0**（節 868,318。小-25・小-27 の直しの前は 4,163,628。旧は節 441,896） |
| 無作為（種 1・2・各 20,000 本・R・C・P）の S | 76・68 | 0・0 |

- **置き場の側（小-26・小-28：R2）**：取り消しが true を返した**後でも**、置き場が出した順でない順で書き込みを終える時に限り、**置き場に同意が残り得る**。読みは同意なし（メモリの印）なので、**このアプリが動いている間は通信しない**。ただし、その間にアプリを再起動すると、置き場の同意が戻り得る（再起動で印が消える）。書き直しが失敗すれば残る。**出した順に終わる置き場では 0**（格子の `order: true`：節 124,790 で R2＝0・S＝0）。もう一度取り消せば（書き直しが書ければ）必ず直る。数（R・C・P の全台本）：書き直しを含まない格子で窓の節 842・終わりの状態（書き直しが書けない `hang` 1,540・残りの書き込みを順に返す `benign` 770）。書き直しを 1 本まで含む格子で窓の節 5,121・`hang` 10,098・`benign` 6,904。**実機の置き場が書き込みの順を入れ替えるかは未確認**（入れ替えないなら 0）。画面の見せ方（取り消しが書けた後に再起動で戻る）は Human が決める。
- S（最後が取り消しなのに同意あり）は、調べた全部の節・無作為の道で 0。**調べていない範囲**：操作 4 個以上の全部の順・R・C・P・Q 以外の操作・時計が動く道（打ち切り以外のタイマー）・複数の `createFxStorage` を同じ置き場で重ねる道（無作為は 3〜5 操作）。
- L（安全な側）：書き直しを含まない格子では旧以下。書き直しを含む格子では、**格子が 2.4 倍に大きくなる**ため絶対の数は増えるが、割合は下がる。残る L は、**書き直しの書き込み自身が返らない・失敗する道**（`hang`：書き込みが返らないまま。`benign`：書き直しが失敗）。置き場が書き直しを書けない間は、通信を止める側に倒れる。
- P（定期更新の選択の取りこぼし）も同じ理由で残る。Q（同意と選択を 1 回で書く）：2 操作の全台本で 100 道（書き直しが書けない道。数は試験に固定）。
- F・F2（同意が false を返したのに効く）は、打ち切った同意が後から届く道。**直していない**（Human の決め。開示 9）。

**4. 直さない事**

- 小-15（逆向きの条件：最後が同意なのに最後まで同意なし）：安全な側。数を増やさず（上の表）、直さない。
- 小-19（読み直しの形）：問題は小-17 だけだった（直した）。形は変えない。
- **小-29（native と Web の差）**：確認の「使う」の書き込みは、native（SQL の `WHERE`）と Web（JS の `isNewerForTrip`）で、**アプリが書かない形の行**だけ結果が違う。検品者が列挙した 56 組（Web は書く・SQL は書かない）。アプリが書く行（`assertAutoRateValue` を通った値の 6 列）では同じ。直さない。この repo の試験は 56 組を固定していない（検品者の列挙による。設計に 1 行で記録）。
- **実機の置き場が書き込みの順を逆転させるかは未確認**。道具の「届く・返る」の入れ替えは、置き場が順を逆転し得るという最悪の仮定で流している。実機が順を保つなら、実際に起きる道は格子の部分集合（`order: true` の設定）。
- **打ち切った同意が後から届いた時は、届いた内容が効く**（Human が決める：開示 9）。ただし**同じ起動の間に取り消しが先にあれば、届いた同意は再起動まで効かない**（取り消しの印が残る。「最後の同意の操作が同意なら届いた内容が効く」は、取り消しが先に無い時の規則。小-26）。
- **打ち切った同意が後から届いた時の「効く」は、同じ起動の間に先の取り消しが無い場合に限る**（上と同じ）。

**5. Human が決める事（W-10a3 で追加）**

- 先の取得日時の許容（候補 5 分：`FX_DISPLAY.futureNoticeToleranceMs`）。
- 打ち切った同意が後から届いた時に、届いた同意を打ち消すか（開示 9）。
- 取り消しの失敗の文言（`fx.consent.revokeFailed`）に「このアプリを閉じるまでは通信を止めている」を足すか（`consentAfter: 'none_until_restart'` の画面の見せ方。W-10c）。→ **W-10c は提案どおり足した**（ja：「取り消しを保存できませんでした。このアプリを開いている間は取得しません。もう一度お試しください」）。「アプリを閉じるまで」でなく「開いている間」の言い方にした。**文言は Human の確認待ち**（下の W-10c の開示 H-4）。

**(13) W-10b：旅行の画面（`trip-edit`・`rate-setup`）の為替の入口（第2.10版）**

**1. 今の利用者に見える物を変えない（最優先の線）**

- 入口を出してよいのは `FxActions.canShowFxUi()` が真の時だけ：**取得を使える環境（Web の本番でない）・出所が設定されている（`FxSource.configured()`）・Pro 以上**の3つが全部そろった時。
  本番の Build は中継の URL（`FX_RELAY_URL`）が空（HX-2 の確定まで）なので**偽**＝無料版・Pro・Pro+ のどれでも、2つの画面の文字・押せる物・保存する値・DB の書き込みは `ed9b431`（W-10a3）と同じ。
  偽の間、hook は置き場を読まず・書かず・取得もしない（`refresh` を呼ばない）。
- `FxSource.configured?()` を足した（中継＝URL が https で設定されている・模擬＝常に真・直接取得＝URL と通貨がある）。省略（偽の出所）は真。`FxActions.allowMock()` は出所が `mock` の Build だけ真（呼び手が真を直に書かない）。
- 試験で固定：`ed9b431` の2画面と今の2画面を、同じ偽の部品・偽の依存で動かして比べる（`trip-screens-equivalence-w10b.test.mjs`）。画面 2 × プラン 3 × 出所 2 × Web 2 × 同意 3 × 旅行の状態 8 × 確認待ち 2 × 保存済みの値 2 × 操作の列（5〜6）＝12,672 組・42,336 段階。
  **入口を出せない 10,560 組は全部同じ**（見える物・Alert・editTrip・saveRate・router・Haptics）で、置き場の読み書き 0・取得の契機 0・旅行を書き換える入口 0・確認待ちを消す呼び出し 0。入口を出せる 2,112 組のうち 960 組は同じ・1,152 組が違う。
  違う組は**自動の旅行（`trip-edit`・`rate-setup`）と、`rate-setup` の外国の手動の旅行（「自動にする」の枠が増える）だけ**。`trip-edit` の手動の旅行は、入口を出せる時も見える物が同じ（旅行を切り替えた後の `refresh('stored')` だけ増える）。
- **同値試験の範囲（W-10b2・検品の小-19）**：この比べは、偽の部品・偽の依存で動かす。**見ていない形**：本物の `use-fx-actions`・`use-fx`・`use-trips`・store（偽に差し替えている。配線は `use-fx-wiring-w10b.test.mjs` が本物のソースで別に見る）／旅行が見つからない・`activeTrip` が null／基準通貨が円以外の旅行／`trip-edit` で編集中の旅行が使用中の場合（偽の環境では常に別の id が使用中）／同意の状態 `unreadable`（偽の置き場は `'absent'` を返す）／押している間（`pressed:true`）の style。style・disabled・入力欄の値は比べている。これらの形は、「入口を出せない間は全部同じ」を保証した範囲に**入れない**（未確認）。

**2. 入口の構成**

- `use-fx-trip-screen`（hook）が、画面の使う為替の操作を1つに束ねる。画面は `fx-storage-core`・`fx-service`・`fx-storage`・`use-fx-deps*`・`fx-trip-access`・`fx-actions-core` を型でも取り込まない（静的試験 `SCREEN_FORBIDDEN`。hook も同じ）。置き場は `useFxActions()`・`useFx()` の中（`useFxDeps()`）だけで、画面・hook は `io`・`createFxStorage` を作らない。
- 取得の契機は `useFx().refresh` だけ。**`stored`（通信しない反映）**：画面を開いた時・使用中の旅行が変わった時・L を変えた後（国内になる変更では呼ばない）・旅行を切り替えた後（`trip-edit`）・確認の決めが `changed`／`write_error` の時。**手動の取得（`manual`）**：「自動にする」で保存済みの値が**無い・使えない（14日超）・8〜13日前（`needs_confirmation`）の時の1回**（W-10b2・中-3。1〜7日前〈`stale`〉は取らない）と、自動の旅行の「再取得」を押した時の1回（W-10b2・中-5）だけ。OCR・換算では呼ばない。**`stored` は hook の中で直列にする**（W-10b2・小-13：サービスの `runFxStored` は動いている間の2回目を同じ実行へ合流させるので、L の変更の後の反映が動いている間に旅行を切り替えると、新しい使用中の旅行への反映が取りこぼされ得た）。
- 7日超を確かめて使う（`staleConfirmed`）は入口が出せる時だけ `useResolvedTripRate` の第2引数へ渡す（偽の間は偽＝今までと同じ）。

**3. 「自動にする」（`rate-setup` だけ）**

- 手動の旅行（国内でない・アーカイブでない）に出す。**R3（自動の行に旧 Build の手入力の値）**は「自動に戻す」「手動のまま使う」のバナー。`describeSwitchToAuto` へは L・H を渡して決める（L＝H の旅行には出さない）。端末の状態を読み終えるまでは出さない。
- **同意が無い間（W-10c の同意の画面が無い間）**：ボタンは**出すが押せない**（`disabled`）。理由の1行（`fx.switch.needsConsent`）を添える。**W-10b は同意を保存しない**（`saveConsent` を呼ぶのは W-10c の「同意する」だけ。静的試験が画面・hook の呼び出しの無いことを見る）。→ **W-10c で同意の画面ができ、この行から「同意の画面を開く」へ進める**（(14) の1）。`saveConsent` の呼び出しは同意の画面の1か所だけ。
- 押した後：`readView()` → `pairValueForCreate(保存済みのスナップショット〈急変の印つき〉, L, H, 今, { allowMock: Build の設定 })` → 値が使えれば**通信しない**（最新・1〜7日前）・無い／古すぎる（14日超）／8〜13日前の時だけ `refresh('manual')` を1回（8〜13日前の値で取得が失敗したら、保存済みの値で今までどおり確認を出す）→ `describeCreateFlow` の `phase`（`need_consent` は止めて「同意が要る」の文を出す。同意の可否を画面が別に決めない）→ `planSwitchPrepared` → 確認の Alert（前に入力したレートは使わなくなる・取得したレート〈**表示用に丸める**：W-10b2・小-1〉・目安から外れる値は「確認が先」）→ 「自動にする」で `switchTripToAuto`（**旅行へ渡す値は丸めない**）。
  失敗（取得の失敗）は「保存できませんでした」の題つき。**`skipped/storage`・`skipped/trip_changed` ほか、失敗でない結果は失敗として出さない**。保存済みの値そのものを画面が換算に使わない（作った組の値だけが旅行へ渡る）。

**4. 自動の旅行**

- `rate-setup`：出所の行（出所・日付・古さ・参考値の注意・使い道・帰属）・R3 のバナー・確認。手入力の欄は、**「手動に切り替える」を押した後・R3・確認の「手動で入力」の後だけ**。保存は `switchTripToManual`（`editTrip` の `manual_rate` は自動の行で拒まれる）。手入力の欄が無い間、下のボタンは「戻る」。
- `trip-edit`：レートの入力欄を出さず、自動の値の1行と「レートの設定へ」（**使用中の旅行だけ**）。保存は `buildTripEditFields({ auto: true })`＝名前・予算・日付だけ（`manual_rate`・`base_currency` を送らない・`saveRate` を呼ばない）。L の変更は `changeAutoTripLocalCurrency(id, 新しい L, null)`（古い L の値を新しい L に使わない）の後に `refresh('stored')`。
- 保存の結果 `auto_trip_rate_locked`・`invalid_auto_rate`・壊れた値は文を出して閉じない。
- **W-10b2 で足した・直した所**：①R3 の「手動のまま使う」は押した時に `switchTripToManual(今の manual_rate)` を1回呼ぶ（書けなければ「保存できませんでした」の題で文を出す。値は画面が読んで渡す〈INV-12〉）。②自動へ切り替えた後・国内の「戻る」は何も書かない（保存の関数と保存のボタンの両方が `backOnly` を見る）。③自動の旅行の出所の行の下に**「再取得」**（`describeRefetch`＝サービスの `shouldFetch('manual')` と同じ判断。押すと手動の取得が1回・間隔の内側・同意なし・取得中は押せない〈理由の1行つき〉・結果の文）。④`trip-edit` の自動の1行は「為替レート（手入力）」でないラベル（既存の `tripCreated.summary.rate`）で、選び直した通貨・国内になる通貨・R3 を区別する。使用中でない旅行の L の変更は「使用中にした後に入れ直します」。L の変更だけが書けなかった時は「現地通貨は変えられませんでした」（名前・予算・日付は保存済み）。⑤取得を伴う操作の再入は同期の `ref` で止める（同じ tick の2度押し）。閉じた画面に Alert・state を出さない。

**5. 確認（急変・目安から外れる値）**

- 出す条件：入口が出せる・読み終えた・確認待ちの旅行が**今の使用中の旅行**（`describeConfirm().shown`）・**その旅行が自動**。使用中の旅行が変わったら閉じ、戻れば出る。
- 「新しい値を使う」は `useFxActions().decideConfirm('use')`（＝`confirmTripAutoRate`）だけ。画面に `setTripAutoRate`・`confirmTripAutoRate` を渡さない。結果が `changed`・`write_error` なら `refresh('stored')`。書けた時は `confirmTripAutoRate` が store を読み直すので足さない。
- 同意が無い時は確認を出しても「使う」は押せない（`describeConfirm` の access）。

**6. 辞書**

- 画面が出す `fx.*` の **54 キー**を13言語に入れた（`FX_TRIP_SCREEN_KEYS`。既存の値は変えていない：`git diff` に削除行が無い）。画面の核を全部の組で動かして返ったキーが、この54に収まることを試験が見る（`fx-static-w10b.test.mjs` の 5c）。
  **W-10b2 で 7 キー足して 61 キー**（`fx.refetch.button`・`fx.refetch.fetching`・`fx.refetch.wait`・`fx.result.updated`・`fx.result.noUpdate`・`fx.edit.localChangeLater`・`fx.edit.localNotApplied`。13言語。既存の値は de の「gesicherten」3か所〈`fx.edit.localChangeRefetch`・`fx.create.noPair`・`fx.create.unusable`〉を「gespeicherten」に直した以外は変えていない）。5c は、再取得の入口・結果の文・編集の1行・L の変更の注・確認の文も全部の組で動かして、返ったキーが61に収まることを見る。
  為替の設定・同意の画面の文（`fx.consent.*`・`fx.settings.*` ほか）は W-10c。13言語の機械検査（`check-dict`）13本・用語表（`check-glossary`）9本が通る。
- `fx.staleNotice.*` の日数は `{days}` でなく `{count}`（複数形の辞書の仕組みが `{count}` を使うため。§4-14 (4) の案から変えた）。

**7. 設計と違う点・自分で決めた事（報告で開示）**

1. 「自動にする」は `rate-setup` だけ（`trip-edit` には置かない）。`trip-edit` の手動の旅行は、入口を出せる時も見える物が同じ。
2. 同意が無い間は「押せない＋理由」（同意を取る道は W-10c）。→ W-10c で、同意の画面へのリンクを足した。
3. 確認は**自動の旅行のもの**だけ出す（手動へ切り替えた後に残った古い待ちで、変更なしで閉じるだけの確認を出さない）。
4. 辞書のキーに `fx.edit.invalidAutoRate`・`fx.edit.brokenValue` を足した（保存の結果から出うる文。最初の列挙から漏れていたのを、返ったキーの全数試験で見つけた）。
5. `FxSource.configured`・`FxActions.canShowFxUi`・`allowMock` を足した（§4-6・§4-14 (3) には無い）。
6. 旧い固定の試験を、画面の追加に合わせて最小限に直した（`SCREEN_FORBIDDEN` の対象に hook を加える・`manual_rate` を読む文の許可・画面の import の許可・`setRate` の呼び出し数・`useResolvedTripRate` の第2引数・自動の旅行の保存の条件）。

**W-10b2（検品への対応）で開示する事**（7 の 7〜16。検品が「開示漏れ」とした R3・再取得・提案値を含む）

7. **R3 の「手動のまま使う」は押した時に書く**（設計 §4-2-3 どおり）。W-10b は書かず、バナーが閉じない行き止まりだった。今は `switchTripToManual(今の manual_rate)` を1回呼ぶ。欄に入れかけの値は使わない（保存のボタンが別にある）。
8. **自動の旅行に「再取得」のボタンを `rate-setup` に置いた**（W-10b は置かず、文〈`fx.staleNotice.unavailable` ほか〉が再取得を促すのに入口が無かった）。押せるかは `describeRefetch`（サービスの `shouldFetch('manual')` と同じ）で決め、押すと手動の取得が1回（サービスの単一実行・キャッシュ1時間・最後の試みから60秒の守りを通る）。同意が無い間は「押せない＋理由」（同意を取る道は W-10c）。**Human が変えられる**：W-10c の為替の画面だけに置く案もある。→ W-10c：ボタンの文は設計 (4) の案「最新のレートを取得」へ変えた（(14) の 3 の小-2）。`fx.staleNotice.unavailable` の「再取得するか」は動詞としてそのまま読める（既存の値は変えない線のため、文は変えていない）。
9. **提案値・確認の文のレートは表示用に丸める**（`formatRateNumber` と同じ規則：100以上は小数2桁・1以上100未満は小数4桁・1未満は有効数字4桁。設計 §4-2-3「自動の値の表示」）。丸めるのは見せる数・「手動に切り替える」の欄の初期値だけ。**旅行へ書く値・利用者が入れた値は丸めない**。丸めた結果が使えない数（極端なレート）の時は元の数のまま。
10. **AI の決め（Human が変えられる）：保存済みの値が 8〜13日前（`needs_confirmation`）の時、「自動にする」は1回取り直す**。1〜7日前（`stale`）は取り直さない。理由：そのまま切り替えると、切り替えた後の行は「古いことを承知で使う」を押すまで使えるレートが無く、手動の値も使われなくなる（切り替え直後の空白）。取得に失敗した時は、取得の前の保存済みの値で今までどおり確認を出す（取得の失敗で切り替えを止めない）。代案：取り直さない（通信は減るが、切り替え直後に使えるレートが無くなる）／確かめて使う確認を足す。
11. **同意が途中で無くなった時は「同意が要る」の文を出す**（`planSwitchPrepared` の `need_consent`。W-10b は何も出さず、押せる見た目のまま何も起きなかった）。押した時は `readView()` で読み直した同意で決める。**同意の状態を読み直す契機は、開いた時と旅行が変わった時だけ。同意の画面（W-10c）から戻った時の読み直しの契機は W-10c が足す**（W-10b2 は足さない）。→ **W-10c が足した**（`rate-setup` が戻った時に `reloadStored()`）。
12. **`lastFailure`（自動の契機の最後の失敗）の配線を hook から外した**。「前回の値」の注（`fx.provenance.previousValue`）は、13言語の文と為替の設定の画面（W-10c）が要るので、W-10b では使われていない配線だった（検品 N16）。核の `describeProvenance` の `lastFailure` 引数は W-10c のために残す。
13. **日数の注**：取得日時とレート日付の**古い方**の日数を出す（取得は1時間前でもレート日付が6日前なら「6日前」。「0日前」と出さない）。
14. **閉じた画面**：準備・再取得の途中で画面が閉じたら、Alert を出さず state も書かない。取得そのもの（通信・DB の書き込み）は止めない（サービスの仕事）。
15. **同じ tick の2度押し**：取得を伴う操作（「自動にする」の準備・再取得）は、`ref` で再入を止める。`busy`（state）は表示のため。
16. **文の整合**：`fx.staleNotice.unavailable` ほか、再取得を促す文は、画面に「再取得」のボタンがある時の実態（出所の行の下にボタン・押せない時は理由の1行）に合っている。

**8. Human が決める事（W-10b で追加）**

- 同意が無い間の見せ方（「押せない＋理由」でよいか）と、「自動にする」を `rate-setup` だけに置くか。
- 13言語の訳文の確認（特に「急変」「目安から外れる」「古い」の言い方・複数形の日数の文）。
- 中継の URL（HX-2）を確定して Build に入れる時期（入れるまで、本番の画面は変わらない）。**W-10c の後にするか**。
- （W-10b2）8〜13日前（と 1〜7日前の `stale`）の保存済みの値で「自動にする」時に、通信して取り直すか（上の 10。通信の回数と、切り替え直後に使えるレートが無くなる事の兼ね合い）。
- （W-10b2）「再取得」のボタンを `rate-setup` に置くか、W-10c の為替の画面だけにするか（上の 8）。
- （W-10b2）R3 の「手動のまま使う」を押した時に書く（設計どおり）でよいか（上の 7）。
- （W-10b2）新しい文 7 キー（`fx.refetch.*`・`fx.result.*`・`fx.edit.localChangeLater`・`fx.edit.localNotApplied`）の13言語の訳の母語の確認（TEST_CHECKLIST #154・H-X08）。de の「Nicht gesichert」（`fx.edit.notApplied`・`fx.edit.invalidAutoRate`）は、このまま残した（「保存されていません」の意味なら gespeichert が普通：母語の確認で決める）。
- （W-10b2）提案値と確認の文の丸めの桁（上の 9）。

**9. 範囲と数**

- 検品の線 1〜8 の試験：`use-fx-trip-screen-w10b.test.mjs`（34）・`use-fx-wiring-w10b.test.mjs`（7）・`fx-static-w10b.test.mjs`（11）・`trip-screens-equivalence-w10b.test.mjs`（1：上の 12,672 組）。**W-10b2 の検品の指摘の試験：`use-fx-trip-screen-w10b2.test.mjs`（55）**。変異検査 `scripts/fx-w10b-mutation-check.mjs`（185 件＝W-10b の 95 件＋W-10b2 の 90 件。検品が足すべきとした 40 件のすり抜けと U1〜U4・再取得・丸め・再入・閉じた画面・直列の変異。TESTS に `i18n-dict`・`trips-w05`・`trip-write-flow-w10a3` を足した）。変異の道具は、全部（5本）で「時間切れ」「試験が走らなかった」を「止まった」と分けて数える（U5）。
- **確かめていない範囲**：実機（iOS・Android）の表示・日本語以外の言語の見え方（文字切れ）・実際の中継との通信（URL が空）・端末の置き場（`expo-sqlite/kv-store`）の実機の挙動。偽の React・偽の部品での動作であり、実機の描画の確認ではない（`TEST_CHECKLIST.md` #150〜）。

**10. 直さなかった事と範囲（W-10b2・検品の小）**

- **小-11**（失敗の題が全部「保存できませんでした」。取得の失敗にも使う）：承知の上のまま（TEST_CHECKLIST #151③）。
- **小-14**（旅行一覧 `trip-list`・設定 `(tabs)/settings` で旅行を切り替えた後に `stored` の契機が無い）：為替の hook を置くのは2つの画面だけ（INV-10・静的規則 U1）。反映は、`rate-setup`・`trip-edit` を開いた時と、Pro+ の起動・前面復帰（定期更新）で行う。Pro（Pro+ でない）は定期更新が無いので、一覧から切り替えた後は2画面を開くまで古い値のまま（設計 §4-9 どおり）。一覧への契機を足すかは W-10c 以降で Human が決める。
- **小-16**（Web の dev で `Alert.alert` が出ない見込み）：本番の Web は入口が出ない（`canShowFxUi` が偽）。dev の Web は未確認（react-native-web の一般の知識で、この repo では確かめていない）。旧い2画面も Alert を使っているので新しい型ではない。
- **小-17**（アンマウント後も `refresh('stored')` を呼ぶ）：通信しない反映で冪等。害は見当たらないので直さない。
- **小-18**（`useFxActions()` が中で `useTrips()` を呼ぶので、2画面の `useTrips()` が2個になる）：`activeTrip === null` の時だけ mount の読みが1回増える（冪等）。入口を出せない間の描画・保存・DB・kv・通信は同じ。合成を変えると W-10a3 の配線に触るので直さない（未確認の差として開示）。
- **小-19**：同値試験が見ていない形の範囲を 1 に書いた（試験は足していない）。
- **小-20**（旧い固定試験の許容：`manual-rate-readers-w07` の `fxManualRate` の2文・`trips-w05` の列のリテラルの検査が `buildTripEditFields` の戻り値のキーになった）：検品も許容と見ている。直さない。
- **小-21**（変異の道具）：「時間切れ」「試験が走らなかった」の別計上（U5）と TESTS への3本の追加は直した。残り：変異の道具は1件ずつ試験を流すので遅い（W-10b2 の追加分 90 件を並行する別の検査のある環境で回して約32分＝1件約21秒。185 件の全件の所要は未計測）。
- **小-23**（`fx.switch.needsConsent` は W-10c まで行き止まり）：同意の画面が無い間の仕様（2・8）。本番は入口が出ない。→ **W-10c で行き止まりをなくした**（rate-setup に「同意の画面を開く」のリンクと、「同意が要る」の文のボタンを足した）。
- **小-4 の「読み直しの契機」**：W-10c が足す（11）。→ **足した**（下の W-10c：同意の画面から戻った時に rate-setup が `reloadStored()`・為替の設定の画面が `reload()` で読み直す）。

### 4-14 (14) W-10c（為替の同意の画面・為替の設定の画面・13言語の辞書・W-10b2 の小の直し）

**1. 実装した事**

- **同意の画面** `app/fx-consent.tsx`（modal）＋ hook `use-fx-consent-screen.ts`＋核 `fx-settings-screen-core.ts` の `describeConsentScreen`。説明（`fx.consent.body`）・参考値（`fx.notice.reference`）・使い道（`fx.notice.usage`）・用途の注意＝使い方の限り（`fx.notice.noAdvice`）・出所の帰属（Frankfurter／ECB）・定期更新のスイッチ（Pro+ だけ・既定はオン）・「同意する」「同意しない」。**`saveConsent` を呼ぶのはこの hook の `accept()` の1か所だけ**（静的な試験 `fx-static-w10c.test.mjs` で固定）。同意済みなら「同意済みです。」と閉じるだけを出す。書けなかった時は画面を閉じず、失敗の文を出して読み直す（同意の画面をもう一度出せる）。
- **為替の設定の画面** `app/fx-settings.tsx`＋ hook `use-fx-settings-screen.ts`＋核の `describeSettingsScreen`。「自動で取得する」（on にすると**同意の画面へ進むだけで書かない**・off にすると `revokeConsent`）・定期更新（Pro+ で `periodicUpdate` が読めている時だけスイッチ）・「同意を取り消す」・最後の取得の日時・次の自動更新・取得元・出典・参考値・使い道・使い方の限り。
- **設定のタブ** `(tabs)/settings.tsx` に為替の行（`fx.settings.title`）を足した。出すのは `useFxEntryVisible()`（`use-fx-actions.ts`。`canShowFxEntry()` ＝入口の門を、**`useTrips()` を呼ばずに**求める）が真の時だけ。偽の時は見える物・置き場の読み書き・取得が今と同じ（同値の試験 `settings-tab-equivalence-w10c.test.mjs`：216 組＝入口なし 180・入口あり 36。入口ありは `SettingRow` が1つ増えるだけ・押すと `/fx-settings`。**3本**：同値・感度・`useTrips()` の数〈小-1：最初の版は `useFxActions()` を呼んで、入口の出ない無料版・本番の Build の設定タブにも `useTrips()` が1つ増えていた。旧い形に戻すと数が増える事を試験が見つける〉）。
- **同意への道**（`rate-setup.tsx`）：「同意が要る」の行（`fx.switch.needsConsent`）と、同意が要る時の Alert に「同意の画面を開く」（`fx.consent.open`）を足した（行き止まりの解消）。同意の画面から戻った時に `reloadStored()` で同意と保存済みの値を読み直す（開いた最初のフォーカスでは読まない＝読みが重ならない）。為替の設定の画面も、戻った時に `reload()` で読み直す。
- `_layout.tsx` に `fx-settings`・`fx-consent`（modal）を登録。
- `utils/instant-text-core.ts`（`formatInstantText`：今日・昨日・それ以前の月日＋端末の書き方の時刻）と `i18n/use-fx-line.ts`（`{time}` を端末の書き方で差し込む）。`i18n/fx-text.ts` の `fxTextToString` に省略可の `formatInstant` を足した。
- **辞書**：新しいキー 36 × 13 言語（検品の対応で `fx.settings.periodicSetup`、確認の検品の対応で `fx.consent.periodicTitle`・`fx.consent.periodicBody` を足した）（`fx.consent.*`・`fx.settings.*`・`fx.notice.noAdvice`・`fx.result.needsPlan`・`fx.result.applyFailed`・`fx.refetch.waitGeneric`・`fx.switch.toAutoStale` ほか）。既存の値を変えたのは小-2 の3キー（`fx.refetch.button`・`fx.refetch.wait`・`fx.result.noUpdate`）だけ（設計 (4) の案へ合わせた。13言語）。`FX_SETTINGS_SCREEN_KEYS` は32キー（画面が出しうるキーの全数を試験で確かめて固定）。

**2. 線ごとの対応（前回の検品・設計の約束）**

| 線 | W-10c での扱い | 試験 |
|---|---|---|
| 確認は `describeConfirm().shown` の時だけ・`refreshStored` なら `refresh('stored')` | W-10b から変わらない。**新しい2画面は確認を出さない**（確認の入口は `rate-setup` の1か所のまま） | `use-fx-trip-screen-w10b.test.mjs`（既存）・`fx-static-w10c.test.mjs` |
| 設定を書いた後は結果に関係なく `readView()` を読み直す | 同意・取り消し・定期更新のどれも、成功・失敗・例外の後に必ず読み直す | `use-fx-w10c.test.mjs` C・S |
| 同意は失敗の文の後でも後で効く事がある | `consentMayApplyLater`（同意の保存の失敗だけ）の一言を足す。読み直した結果が同意済みなら**失敗の文を消して「同意済みです。」**にする（文と状態の食い違いを無くす） | C6・C7 |
| `saveConsent` は「同意する」からだけ | 呼び出し元は `accept()` の1か所。設定の画面の「on」は同意の画面へ進むだけ。読んだ設定を書き戻さない | 静的な試験・S |
| スナップショットの値で換算しない | 2画面とも `.rates`・`pairFromSnapshot` を使わない（静的な試験）。換算は既存どおり `useResolvedTripRate` | `fx-static-w10c.test.mjs` |
| `fx.staleNotice.futureFetched` × 13 | 13言語に入っている。設計の古い行（867 行目の「W-10c が入れる」）を直した | check-dict |
| `periodicUpdate === null` | 設定の画面：値を隠しスイッチを出さず、「設定されていません」（`fx.settings.periodicUnset`）と「定期更新を設定する」（`fx.settings.periodicSetup`）を出す（Pro+ で同意があり、入口が出ている時）。ボタンは**同意の画面へ進むだけ**で書かない。同意の画面は、同意済みで「定期更新が未設定の Pro+」には、**同意の画面をそのまま見せず**「定期更新の設定」の形（題 `fx.consent.periodicTitle`・説明 `fx.consent.periodicBody`・選び〈既定オン〉・「定期更新を設定する」と「キャンセル」）にし、押すと同意と定期更新を1回で書く（`saveConsent` を呼ぶのは `accept()` の1か所のまま。小-D）。**H-2・AI の案** | S・C・`use-fx-w10c-review.test.mjs` |
| `consentAfter: 'none_until_restart'` | `fx.consent.revokeFailed`：「このアプリを開いている間は取得しません」（取り消しの保存が失敗しても、このアプリを閉じるまでは通信しない実態に合わせた文）。**文言は Human 待ち（H-4）** | `fx-settings-screen-core.test.mjs`・S |
| 同意の「保存できませんでした」の後にもう一度出せる | 失敗しても画面は閉じない・ボタンは押し直せる（書き込み中だけ `disabled`） | C |
| `periodic_write_failed` の扱いを外す | 外した（設計 970 行目の古い文は 1054 行目に合わせて直した）。静的な試験で、どの画面・hook にも出ない事を固定 | 静的な試験 |
| 同意の読み直しの契機・`needsConsent` の行き止まり | 上の「同意への道」 | R1〜R3 |
| 取り消しの文・`fx.consent.revokeFailed` | 設計の案のまま実装。Human 待ちの行を報告（H-4） | 同上 |
| 参考値・帰属・使い道 | 設計どおり（`fx.notice.reference`・`fx.attribution.*`・`fx.notice.usage`） | `fx-settings-screen-core.test.mjs` |

**3. W-10b2 の小の直し（`w10b2-review.md` §3）**

| 小 | 扱い |
|---|---|
| 1 | `prepareSwitchToAuto` の取得の後に `setStored(storedFrom(view))` と `consent = consentStateOf(view.consent)`。取得の最中に同意が取り消された時は「同意が要る」の文を出す（確認へ進まない）。試験あり |
| 2 | `fx.refetch.button`・`fx.refetch.wait`・`fx.result.noUpdate` を設計 (4) の案へ。`{time}` は核の `nextPressableAt`（最後の試み＋間隔）から。時刻が分からない時は `fx.refetch.waitGeneric`（以前の「少し時間をおいてから…」）。13言語 |
| 3 | 8〜13日前の値で取得が失敗した時、確認に古さの1行（`fx.switch.toAutoStale`・`{count}` の複数形）を足した。13言語 |
| 4 | `runStored` の `canShowFxUi()` を try の中へ。投げても鎖が壊れない。試験あり |
| 5 | R3「手動のまま使う」の同じ tick の2度押しを `ref`（`keepManualBusy`）で止めた。試験あり |
| 6 | **直さない**（範囲）：反映の直列化は **hook のインスタンス1個の中だけ**。別の所（起動・前面復帰の契機）から始まった反映が動いている時の合流は、起き得る（稀・読みだけで、試験は足していない）。害は見つかっていない（読み） |
| 7 | 再取得の `apply_failed` は、題「保存できませんでした」と本文 `fx.result.applyFailed`（「レートを旅行に反映できませんでした」）に分けた |
| 8 | 確認の「手動で入力」・「手動に切り替える」の後は、`!manualMode` で「再取得」の行を隠す。試験あり |

**4. 設計と違う点・自分で決めた事（開示）**

1. **無料版で同意だけが残っている人**（Pro だった時に同意した）は、為替の設定の画面の入口が無いので**同意を取り消せない**。入口の門を `canShowFxUi()`（無料版は偽）に揃えたため（無料版で今までと見える物を変えない線が先）。通信は起きない（無料版は取得しない）。
2. **為替の設定の画面に「再取得」を置かない**（再取得は `rate-setup` の自動の旅行だけ）。核が返す `fx.settings.freeGuide`・`fx.settings.planDropped` の文は、入口の門が偽の時は画面ごと出ないので**今の画面からは届かない**。辞書には入れた（13言語・将来の入口用）。
3. **Pro で同意した後に Pro+ になった人**（`periodicUpdate` が null）：最初の版は、設定の画面で定期更新を切り替えられず「設定を読み込めませんでした」と出し、同意を取り消して同意し直すしか道が無かった。→ **検品・中-6 で、「設定されていません」の文と「定期更新を設定する」のボタン（同意の画面へ進む）に直した**（上の表）。**AI の案で実装・Human の確認待ち（H-2）**。**「保存してある値が無い」と「保存してあるが読めない」は区別できない**（`readView().periodicUpdate` は両方とも null。区別するには `readView` の戻り値を変える設計の変更が要るので、しなかった）。読めない時も「設定されていません」と出て、「設定する」を押して同意すれば値が書き直される（害は小さい）。**同意の画面は、同意済みの人にそのまま見せない**（「同意しない」を押しても同意は残るので紛らわしい）：「定期更新の設定」の題・説明・「キャンセル」「定期更新を設定する」の形にした（確認の検品・小-D。下の 7-5）。
4. **用途の注意（使い方の限り）`fx.notice.noAdvice`（「税務・会計・投資の判断には使用しないでください。」）は、仕様にある文を案のまま実装した**（出所：GX-14 調査 §6-2「アプリが出すべき注意の案」案2・設計 §4-10〈726 行目〉）。(4) のキー表から漏れていたので、表に補った（設計側の抜け）。**文言・置き場所の確定は Human（HX-3）・法務の確認が要る**。同意の画面と設定の画面に、参考値・使い道の次に出す。
5. 前回の値の注（`lastFailure`・`fx.provenance.previousValue`）は W-10c でも配線していない（為替の設定の画面は出所の行を持たない）。
6. 静的な規則を足した：`use-fx-consent-screen`・`use-fx-settings-screen` を取り込めるのはそれぞれ `app/fx-consent`・`app/fx-settings` だけ（`fx-static-kit.test.mjs` の `GUARDS`・`SCREEN_HOOKS`）。設定のタブは `useFxActions().canShowFxUi()` だけを使う。`locale-date-g6.test.mjs` の `locale-date-core` を取り込める所に `utils/instant-text-core.ts` を足した（日時の書き方を端末の書き方にそろえるため）。
7. 共通の試験部品を直した：偽の `useFocusEffect` が、本物と同じく**コールバックが変わるたびに再実行**する（安定しないコールバックが `kvReads` の増加で見える）。`SettingRow`・`Switch` を画面の見え方に含めた。W-10b の同値試験（12,672 組・`onDiffer` 1152・`manualOnAdditiveOnly` 1320）は、足した要素 `fx.consent.open` を許したうえで通っている。
8. 既存の変異の道具（`fx-w10b-mutation-check.mjs` の9件・`fx-w10-mutation-check.mjs` の1件）の `from` が、W-10b2 以後のソースに合わず壊れていた（変異の意味は変えず、今のソースの文字に直した。`--check`：185／104 件・壊れ 0）。

**5. Human が決める事（W-10c）**

- **H-1** 無料版で同意だけが残っている人に、取り消しの入口を出すか（上の 4 の 1）。
- **H-2** Pro で同意した後に Pro+ になった人が、同意し直さずに定期更新を選べるようにするか（上の 4 の 3）。→ **AI の案で実装・Human の確認待ち**：「設定されていません」＋「定期更新を設定する」（同意の画面で既定オンを見せ、「同意する」で書く）。スイッチを直に出す案・同意の画面を介さず設定の画面で書く案は採らなかった（`saveConsent` は同意の画面の1か所だけ、の線を守るため）。**同意済みの人の同意の画面の形**（確認の検品・小-D）も AI の案：「同意しない」の代わりに「キャンセル」（書かない・同意は残る）・「同意する」の代わりに「定期更新を設定する」（同意の日時も書き直す）・題と説明は「定期更新の設定」。Human が決める点：(a)「キャンセル」で同意が残る事の見せ方、(b) 同意の日時を書き直してよいか、(c) 保存に失敗した時の文が同意の画面と同じ（「同意を保存できませんでした」）でよいか。
- **H-3** 用途の注意（使い方の限り）`fx.notice.noAdvice` の文言と置き場所の確定（HX-3・法務・表示。仕様の文を案のまま実装済み）。参考値・帰属・使い道の文言そのものの法務の確認（設計 960 行目の「W-10c」の約束）。
- **H-4** `fx.consent.revokeFailed` の文言（「このアプリを開いている間は取得しません」を入れた案）。設計 1104 行目の Human 待ちのまま、案を実装した。**検品の観察 7-3**：「このアプリを開いている間」は、利用者が閉じた時だけでなく **OS がアプリを終了させた時にも終わる**（その後の起動で、保存できていない取り消しは同意が戻っている）。「閉じるまで」と同じく起動で終わる事の言い方であり、実態と食い違わないが、Human が文言を決める時の材料として記す。**取り消しの保存に失敗した後の画面**（確認の検品・小-E）：文は「…もう一度お試しください」と言うので、文を出している間は「同意を取り消す」を出し直す（押すと取り消しをもう一度書く。書けたら文もボタンも消える）。**文言は変えていない**（H-4 は Human 待ちのまま）。
- **H-X08** 新しい36キー＋3キーの13言語の訳の母語の確認（確認の検品の対応で足した `fx.consent.periodicTitle`・`fx.consent.periodicBody` を含む）（特に th・vi・id・pt・de・fr の複数形と言い回し）。検品の対応で書き直した物：`fx.consent.body`（中-5 c）・`fx.attribution.ecb`（中-5 b）・`fx.settings.periodicUnset`・`fx.settings.periodicSetup`（中-6）・`{time}` を文の終わりに寄せた `fx.settings.nextAuto`・`fx.refetch.wait`（小-5。9言語）。**AI の下書き**で、母語の確認と法務の確認が要る。
- 同意の画面を modal にした（`rate-setup`（これも modal）の上から push）。iOS の見え方（modal の上の modal）の確認。
- 中継の URL（HX-2）を確定して Build に入れる時期（入れるまで本番の画面は変わらない。W-10c も、入口が出ない時の見える物・保存・通信は今と同じ）。

**6. 範囲と数**

- 試験：`use-fx-w10c.test.mjs`（38：同意の画面・設定の画面・`rate-setup` の同意への道・小の直し）・`use-fx-w10c-review.test.mjs`（29：検品への対応）・`fx-settings-screen-core.test.mjs`（28）・`fx-static-w10c.test.mjs`（8）・`settings-tab-equivalence-w10c.test.mjs`（3：同値〈216 組〉・感度・`useTrips()` の数）。変異検査 `scripts/fx-w10c-mutation-check.mjs`（提出時 95 件→検品の対応後 148 件→確認の検品の対応後 169 件。`--check`：壊れ 0。等しい変異と見て入れなかった物はファイルの冒頭に理由つきで書いた）。**W-10c 提出時（d3dee1b）の最終の検査**：全体の試験 3,932（pass 3,931・fail 0・todo 1＝`gx08b-names.test.mjs` の言語名（U5）の元からの todo）・`npx tsc --noEmit` エラー 0・`npx expo lint` 19 problems（基準と同じ）・`check-dict` 13言語 exit 0・`check-glossary`（用語表のある9言語）exit 0。W-10c の変異検査は 95 件の `from` が全て1回ずつ（`--check`）。**番号を指定して23件を流し、全て止まった**（後から足した「使い道を落とす」2件〈K21・K22＝94・95番〉も番号指定で流し、止まった）（最初の1件はすり抜けたが、`enabled` の守りが `reload` の門と重なる等しい変異だったので、両方を外す版に変えて止まる事を確かめた）。残りは親が全件を流す。直した既存の道具は `fx-w10b-mutation-check.mjs` の9件（H05・H28・X01・W06・W07・W24・T41・P24・P25）と `fx-w10-mutation-check.mjs` の1件（74）を番号指定で流し、止まる事を確かめた。
- **確かめていない範囲**：実機（iOS・Android）の表示・modal の上の modal・日本語以外の言語の見え方（文字切れ）・実際の中継との通信（URL が空）・端末の置き場（`expo-sqlite/kv-store`）の実機の挙動・VoiceOver／TalkBack。偽の React・偽の部品での動作であり、実機の描画の確認ではない。

### 4-14 (14) 続き　独立検品（d3dee1b・重大0・中6・小8・観察5）への対応

**7-1. 直した事**

| 項目 | 直し方 | 試験 |
|---|---|---|
| 中-1 同意の画面を保存の最中に閉じると `router.back()` が2回走る | `accept()` は、画面が閉じた後は `done: true` を返さない（`aliveRef`）。保存の間は「同意しない」を `disabled`（定期更新の選びも）にする | `use-fx-w10c-review.test.mjs`（中-1・1b） |
| 中-2 設定の画面の「取り消しを保存できませんでした」の文が、読み直した状態と食い違ったまま残る | 書き込みの結果の文に「そのとき読んだ状態」（`base`）を持たせ、読み直した状態と食い違ったら消す（`isSettingsNoticeStale`）。取り消しの失敗：同意が戻ったら消す。定期更新の失敗：値が変わったら消す。同意が無くなった時も消す。「Pro+ だけ」の文は、Pro+ に戻ってスイッチが出たら消す。同意の画面から戻った時の読み直しにも同じ守りが効く。**文言は変えない（H-4）** | 中-2・小-3・核の試験 |
| 中-3 試験が改行に依存する（CRLF の checkout で落ち、変異の道具の基点も止まる） | ソースを読む試験・部品（`readSrc`・`use-fx-w10c`・`fx-static-w10b/w10c/kit`）で `\r\n` → `\n` にそろえて読む。**CRLF にした複製（src・tools・scripts・design・TEST_CHECKLIST ほか）で、道具の試験の全件（322）・hooks・lib/fx・i18n の全 1,000（pass 999・fail 0・todo 1＝元からの言語名 U5）・道具の基点＋1件が通る事を確かめた** | CRLF の複製 |
| 中-4 変異の道具のすり抜けと試験の感度 | 20 S07・38 V07・56 K15 を止める試験を足した（S07＝書き込みの最中に前の失敗の文が出ない／V07＝出典の2行を別々に確かめる／K15＝核の試験でスイッチが無い時の `periodic.on` が偽）。検品が挙げた各行（設定の画面の最後の取得・次の自動更新・取得元・状態・プランの注・取り消しの説明・出典の ECB の行・自動の旅行の「再取得」の同意への道・R3 のバナーの理由とリンク・手動に切り替えた後のヒント・本物の `use-fx-line`）の試験と、それぞれの変異を足した。A1・A2・A3・B1・B2 も試験と変異を足した。受け入れた等しい・検知できない変異（A5 は A04 で、C2 は U11 で止めた。C1・H2・C3 は等しい・検知できない）は道具の冒頭に書いた | `use-fx-w10c-review.test.mjs`・核の試験 |
| 中-5 a 同意の画面に出典が出ない | 同意の画面の核が出典の2行（`fx.attribution.frankfurter`・`fx.attribution.ecb`）を返し、画面が描く（#157 ① と食い違わなくなった） | 同上 |
| 中-5 b ECB の出典の文が GX-14 §3 案1 を満たさない | `fx.attribution.ecb` を GX-14 §3 案1の文**そのまま**（13言語）に差し替えた。**Frankfurter の文は変えていない**（案1の一次の文＝Frankfurter 側は、設計の文のまま） | 辞書の試験・D09 |
| 中-5 c `fx.consent.body` が設計 §4-10 と実装に合わない | 全端末が同じ固定の URL・識別する値を送らない・IP アドレスは要求に付いて届く、を言う文に書き直した（13言語）。**文言の確定は Human（HX-3）・母語の確認は H-X08**（下） | 辞書の試験・D10 |
| 中-6 H-2 | 上の表（`periodicUpdate === null`）・4 の 3。**AI の案で実装・Human の確認待ち（H-2）。「無い」と「読めない」は区別できない**（`readView().periodicUpdate` は両方 null。区別には `readView` の戻り値の設計変更が要る） | 中-6 の3本・K37〜K40・V14・S14 |
| 小-1 設定タブが2つ目の `useTrips()` を持ち込む | `useFxEntryVisible()`（`useFxDeps`＋`useHasTier` だけ）に差し替えた。`canShowFxUi()` の中身は `canShowFxEntry()` に切り出して同じ式を共有する。同値の試験の環境は本物の `use-fx-actions` を使い、`useTrips()` の呼び出し数を数える | `settings-tab-equivalence-w10c.test.mjs`（3本）・G07・G08 |
| 小-2 読みの順が逆転すると古い読みが新しい読みを上書きする | 設定・同意の hook に読みの世代（`genRef`）。古い読みの結果は捨てる | 小-2 の2本・S12・C15 |
| 小-3 定期更新の失敗の文が値の変更後も残る | 中-2 と同じ仕組みで消す | 小-3 |
| 小-4 同意なしの `toggleAutoFetch(false)` が取り消しを書く | 「自動で取得する」がオンでない時は `blocked`（何も書かない） | 小-4・S13 |
| 小-5 `{time}` に「今日 15:10」の形を文の途中へ入れる | **文の途中に `{time}` が来る9言語**（en・es・fr・de・pt・it・id・vi・th。ja・ko・zh は文頭か「：」の後で自然）の `fx.refetch.wait`・`fx.settings.nextAuto` を「…：{time} 以降」の形（「：」の後）に書き直した。**AI の下書き。母語の確認は H-X08** | 辞書の試験・D11・D12 |
| 小-6 「次の自動更新」が失敗の後にしか出ない・過ぎた時刻も出る | 核 `nextPeriodicAttemptAtMs`（`fx-schedule-core.ts`）：最後の成功＋12時間・失敗の後は次の試みの時刻（時計が戻った跡の間隔は使わない）。**今より後の時刻だけ**を、定期更新が on で**使用中の旅行が自動の時**に出す（確認の検品・小-B）。**目安**（設計 §4-3 の行）で、アプリを開いている間の約束ではない。時計が戻った跡がある時は「早くてもこの時刻」で、実際はもっと後になる事がある（観察-3） | 核の試験・K33〜K35・K39 |
| 小-7 書類のずれ | #157 ①（出典・説明の文）・#162 の数・この節の数（同値の試験は3本）を直した | docs を読む試験 |
| 小-8 定期更新の `not_allowed` に「自動取得は Pro 以上」が出る | 「定期的な自動更新は Pro+ で使えます」（`fx.settings.periodicProPlusOnly`）を出す | 小-8・K36 |

**7-2. 観察の扱い**

- 観察 7-3（「このアプリを開いている間」は OS がアプリを終了させた時にも終わる）：H-4 に書いた（上）。
- 観察 7-1（入口が出せない時に外からのリンクで開くと題だけの空の画面）・7-2（「自動で取得する」を off にすると確かめずに取り消す・取り消しの入口が2つ）・7-4（`fx.settings.freeGuide`・`planDropped`・`fx.result.needsPlan` は今の画面から届かない）は**設計どおり**（設計 §4-10・上の 4 の 2）。直さない。
- 観察 7-5（道具の `--check` は `\r\n` を直してから数える）：道具の性質で、試験の側の CRLF は中-3 で直した（CRLF の複製で確認）。直す物は無い。

**7-3. 直さなかった物・理由**

- 中-5 b で、**Frankfurter の出典の文**は GX-14 §3 案1の一次の文に差し替えていない（検品の指摘は「予備が ECB の時の文」だけ。一次の文は設計 §4-10 の文のまま）。
- 「保存してある値が無い」と「読めない」の区別（中-6）：区別できない（上）。
- C1・H2（閉じた後の state の書き込み）：偽の React が検知できない。`done` の二重の `router.back()` は C14 で止める。C3：`accept.enabled` が `show` と同じ時にだけ真なので変異として等しい。

**7-4. 数**

- 試験：`use-fx-w10c.test.mjs`（38）・`use-fx-w10c-review.test.mjs`（25・新設）・`fx-settings-screen-core.test.mjs`（27）・`fx-static-w10c.test.mjs`（8）・`settings-tab-equivalence-w10c.test.mjs`（3）・`fx-static-w10b.test.mjs`（11）。hooks・lib/fx・i18n の全 1,000 本（pass 999・fail 0・todo 1＝元からの言語名 U5）。
- 変異検査 `scripts/fx-w10c-mutation-check.mjs`：**148 件**（`--check`：壊れ 0）。この対応で、壊れた10件の `from` を直し、53件を足した（96〜148）。**番号を指定して流した66件は全て止まった**（直した10件＋20・38・56＝13件、足した 96〜148 の53件）。流して「すり抜け」になった1件（旧 C16＝hook の `accept` が `v.show` を見ない）は等しい変異（上）なので外した。それ以外の旧い82件は今回流していない（親が全件を流す）。

**7-5. 確認の検品（b40ec7f・基点 d3dee1b。重大0・中1・小6・観察7）への対応**

| 項目 | 直し方 | 試験・変異 |
|---|---|---|
| 中-A 旧い道具3本の `from` が6件壊れた | `fx-w10b` の A01〜A03 は `canShowFxEntry()` の式（`deps.available() && isTierAtLeast(deps.tier, 'pro') && …`）へ、`fx-w10a2` の H01・H02 は `useFxActions` の側だけに当たる `from`（`const tier …` の次の `const { confirmTripAutoRate } = useTrips();` まで含める）へ、`fx-w10` の #75 は今の `USE_FX_ACTIONS_NAMES`（`['useFxActions', 'useFxEntryVisible']`）へ当て直した。**4つの道具の `--check` は壊れ 0**（w10・104／w10a2・85／w10b・185／w10c・169。ほかの w09・150／w10a3・94 も壊れ 0）。この6件を番号指定で1つずつ流し、**全て止まった** | w10b #58〜#60・w10a2 #72・#73・w10 #75 |
| 小-A 置き場が読めない時、定期更新の失敗の文が消える | 読んだ「同意」が `unreadable` だった事を別に控え（`consentUnreadable`）、`isSettingsNoticeStale` は読めない時はどの文も消さない（d3dee1b の振る舞いへ戻した）。読めて「同意なし」と分かれば、従来どおり消える | 核の試験・画面の試験（小-A）・K49・S17 |
| 小-B 「次の自動更新」が自動の旅行の無い人にも出る | 核 `describeSettingsScreen` が使用中の旅行（`activeTrip`）を受け、`resolveTripRate(…).mode === 'auto'` の時だけ出す（`shouldFetch` の `activeTripAuto` と同じ判定）。設定の画面の hook が `useTrips()` の `activeTrip` を渡す（設定**タブ**は `useTrips()` を増やさない：小-1 は別の話） | 核の試験・画面の試験（小-B）・K47・K48・S16 |
| 小-C 試験の穴2件 | (1) ja 以外の ECB の出典の文：13言語それぞれで、略称（ECB・BCE・EZB）が3回出る事（出典の名前・「ECB の参照レートをもとに計算した」旨・「ECB のウェブサイトで無料で入手できる」旨）を確かめる。前の短い形は全言語で1回だけ（d3dee1b で確認）なので、戻すと落ちる。(2) 「定期更新を設定する」の門：書き込み（取り消し）の最中は `blocked` になる事を、hook を直に呼ぶ試験で確かめる | 核の試験・画面の試験（小-C）・D17〜D19・S15 |
| 小-D H-2 の同意の画面が、同意済みの人に同意の画面をそのまま見せる | **同意済みで定期更新だけが未設定の Pro+ には、同意の画面をそのまま見せない**：題 `fx.consent.periodicTitle`（「定期的な自動更新の設定」）・説明 `fx.consent.periodicBody`（「…すでに同意いただいています。ここでは、定期的な自動更新を使うかどうかを選びます。取得先や送る情報は、これまでと変わりません。」）・選び（既定のオン）・ボタンは「定期更新を設定する」（`fx.settings.periodicSetup`）と「キャンセル」（共通の `common.cancel`）。「同意しない」「同意する」・取得先と送る情報の説明（`fx.consent.body`）・出典は出さない。書くのは `accept()` の1か所のまま（`saveConsent`）。**AI の案・Human の確認待ち（H-2）。次の3点を Human が決める材料として記す**：(a)「キャンセル」は何も書かない（同意は残る）。同意を取り消す入口は設定の画面の「同意を取り消す」だけ。(b)「定期更新を設定する」は `saveConsent` を呼ぶので、**同意の日時（`acceptedAt`）も書き直す**（定期更新の値だけを書く別の道は作らなかった＝書く道を増やさないため）。(c) 保存に失敗した時の文は、同意の画面と同じ「同意を保存できませんでした。もう一度お試しください」（同意は既にあるので、言い方が合わない場合がある）。新しいキー2つ（13言語・AI の下書き） | 核の試験・画面の試験（中-6 H-2）・K41〜K46・D15・D16 |
| 小-E 取り消しの失敗の後の文は「もう一度お試しください」なのに押せる物が0個 | 取り消しの保存に失敗した文（`fx.consent.revokeFailed`）を出している間（読み直した状態と食い違わない間）は、「同意を取り消す」を出し直す（`revokeRetry`）。押すと取り消しをもう一度書き、書けたら文もボタンも消える。書けない間は文もボタンも残る。**文言は変えない（H-4）**。同意が無い時の off が何も書かない規則（小-4）は変えていない（出し直している間だけの例外） | 画面の試験（小-E）・K50・S18〜S20 |
| 小-F 書類のずれ | 道具の冒頭の「96〜149」→「96〜148」。TEST_CHECKLIST #155・#162 の変異の道具の記述を、今の実態（4つの道具の `--check` が壊れ 0・この対応で6件を直した）へ。`nextPeriodicAttemptAtMs` の説明と試験の題に範囲を添えた（観察-3） | docs を読む試験 |

**観察7件の扱い**

- 観察-1（新しい読みが投げた時、古い正しい読みも捨てる）：**直さない**。本物の `readView()` は4つの読みに `catch` があり投げない（`fx-actions-core.ts`）ので、今の部品では届かない。
- 観察-2（一度消えた定期更新の失敗の文が、値が元へ戻るとまた出る）：**直さない**。値が、この画面の書き込み以外で2回変わる道は今は無い（届かない）。
- 観察-3（`nextPeriodicAttemptAtMs` は時計が戻った跡がある時は `shouldFetch` と合わない）：**範囲を書いた**（説明・試験の題に「時計が戻った跡が無い範囲」「目安は早くてもこの時刻」）。文は「…以降」なので嘘にならない。
- 観察-4（`fx.consent.body` を大きく書き直したが説明の版 `FX_CONSENT_VERSION` は上げていない）：**上げない・Human の決め（新しい Human 判断）**。本番は入口が出ない（同意した人がいない）ので再同意は要らない。検証用の端末で前の文に同意した人には出し直されない。版を上げるか（上げると全員が再同意）は Human が決める。
- 観察-5（ECB の出典の文は予備の時の文。取得元が Frankfurter の時も Frankfurter の行と並べて常に出す）：**直さない・Human の決め（HX-3）**。GX-14 §3 案1は主の時・予備の時で文を分ける案。出し分けるか（取得元に応じて ECB の行を出すか）は Human が決める。
- 観察-6（定期更新の `not_allowed` で、行の一言と結果の文が同じ「Pro+ で使えます」で2回並ぶ）：**直さない**。切り替えの最中にプランが Pro+ でなくなった一瞬だけの組で、二重に並ぶだけで害は無い。試験の環境は描画の途中でプランを変えられず、試験にできない（変えるには環境の作り直しが要る）。
- 観察-7（設定タブの hook の数は W-10b 以前と同じではない）：**直さない**（`useFxDeps()`・`useHasTier()` ×2 が増えるだけ。読み書き・通信は無い。小-1 の試験で `useTrips()` の数は固定している）。

**数（確認の対応後）**：試験 `use-fx-w10c.test.mjs`（38）・`use-fx-w10c-review.test.mjs`（29）・`fx-settings-screen-core.test.mjs`（28）・`fx-static-w10c.test.mjs`（8）・`settings-tab-equivalence-w10c.test.mjs`（3）・`fx-static-w10b.test.mjs`（11）。hooks・lib/fx・i18n の全 1,005 本（pass 1,004・fail 0・todo 1＝元からの言語名 U5）。変異検査 `fx-w10c-mutation-check.mjs` は **169 件**（149〜169 の21件を足した）。番号を指定して流したのは w10c の42件（直した6件・既存の15件・足した21件）で**全て止まった**。旧い道具の6件（w10b #58〜#60・w10a2 #72・#73・w10 #75）も全て止まった。それ以外の旧い項目は今回流していない（親が全件を流す）。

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
// src/lib/proplus/proplus-v2-core.ts（版 2。実装の名前。版 1 の `proplus-store-core.ts` の関数は W-13 まで今のまま残す）
export const PROPLUS_STATE_VERSION_V2 = 2;
export type ProPlusStateV2 = {
  version: 2;
  places: Place[];              // v1 のまま（places-core.ts）
  links: RecordPlaceLink[];     // v1 のまま
  events: TripEvent[];          // v1 のまま（trip-events-core.ts:32-49）。PP-02 の「説明」は既存の memo を使う
  notes: TripNote[];            // PP-04
  listItems: ListItem[];        // PP-05・PP-06
  reminders: Reminder[];        // PP-03
  attachments: Attachment[];    // PP-07
};
```

| 種類 | 欄（共通の欄を除く） | 規則 |
|---|---|---|
| `TripNote`（PP-04） | `tripId: number`・`eventId: string \| null`（予定のメモにする時）・`title: string`（≤80）・`body: string`（≤5000）・`pinned: boolean`・`sortKey: number` | 予定の `memo`（短い説明）とは別。予定を論理削除してもメモは残し `eventId` だけ外す（`deletePlace` が予定の場所を外すのと同じ形：`proplus-store-core.ts:78-91`） |
| `ListItem`（PP-05・PP-06） | `listKind: 'packing' \| 'shopping'`・`tripId: number \| null`（**買い物だけ** null＝旅行に属さない日常のリスト）・`title`（≤80）・`quantity: number \| null`・`category: string \| null`（持ち物：`'clothes' \| 'documents' \| 'electronics' \| 'toiletries' \| 'medicine' \| 'other'` の固定のキー。買い物：自由な文字 ≤30）・`phase: 'before_departure' \| 'before_return' \| null`（持ち物だけ）・`checked: boolean`・`checkedAt: string \| null`・`checkChangedAt: string \| null`（`checked` を最後に変えた時刻。向きに依らない。競合の規則で比べる：§5-5）・`placeId: string \| null`（買い物：買う場所）・`memo`（≤500）・`sortKey: number`・`sourceItemId: string \| null`（再利用の元） | 持ち物の `tripId` は必須。**買い物リストは記録（`conversion_history`）ではない**（INV-16）。「買った」にしても記録を作らない。H-PP05（確認の区分）：買った時に「記録として保存」のボタンを出し、押すと保存の画面を名前（メモ）だけ入れた状態で開く（金額・レート・保存は今の画面の規則どおり利用者が行う。自動で記録を作らない） |
| `Reminder`（PP-03） | `tripId: number`・`target: { type: 'event'; eventId: string } \| { type: 'listItem'; listItemId: string } \| { type: 'none' }`・`title`（≤80）・`trigger: { kind: 'relative'; offsetMinutes: number /* 予定の開始の何分前。0〜10080 */ } \| { kind: 'absolute'; atLocal: string /* YYYY-MM-DDTHH:mm */; tz: string /* IANA */ }`・`enabled: boolean`・`doneAt: string \| null`・`doneChangedAt: string \| null`（`doneAt` の有無を最後に変えた時刻。競合の規則で比べる：§5-5） | 相対は `target.type === 'event'` の時だけ。鳴る時刻は `localToDate`（`trip-events-core.ts:105-115`：夏時間の無い時刻は直後へ・重なる時刻は早い方）で絶対時刻にする。**OS の通知の ID はここに持たない**（端末ごとに違う。§5-4） |
| `Attachment`（PP-07） | `tripId: number`・`owner: { type: 'trip' } \| { type: 'event' \| 'note' \| 'listItem'; id: string }`・`kind: 'image' \| 'pdf' \| 'file' \| 'url'`・`title`（≤80）・`relPath: string \| null`（`attachments/<id>.<ext>`。`proplus/` からの相対。`url` 以外で必須）・`url: string \| null`（`kind === 'url'` の時だけ。`https:` だけ）・`mime: string \| null`・`byteSize: number \| null` | 絶対パスを保存しない（iOS ではアプリのコンテナの絶対パスが変わり得る。記録の写真はこのために表示の時に組み直している：`resolve-image-uri-core.ts:1-11`。添付は最初から相対で持つ）。§5-3 の手順 |

- **並び**：`sortKey`（小数）。間に入れる時は前後の平均。差が `1e-9` 未満になったら、そのリスト（同じ `tripId`・`listKind`）だけ 1, 2, 3… に振り直す（利用者の並べ替えの操作の中で行う。Pro+ のデータで、記録ではない）。予定は今どおり時刻の順（`groupEventsByDay`・`trip-events-core.ts:221`）
- **再利用（PP-05）**：「前の旅行の持ち物を写す」＝選んだ旅行の生きている持ち物を、新しい `id`・`checked: false`・`sourceItemId` に元の id で、今の旅行へ写す。元は変えない。型紙（テンプレート）の種類は今回は作らない（足すなら版 3 で追加だけ）
- **時刻と時刻帯**：予定・リマインダーは「現地の壁時計＋IANA の時刻帯」（今の予定の規則と同じ。端末の時刻帯に依らない）。`createdAt` などは UTC
- **`hasAnyProPlusData`**（`proplus-store-core.ts:55-57`）を版 2 の全種類（`places`・`events`・`notes`・`listItems`・`reminders`・`attachments`）の生きている行に広げる（INV-14。`links` は場所が要るので数えない）。広げないと、持ち物だけを持つ人が失効すると 'upsell' になりデータが見えなくなる
- 読み込みの検査（`parseProPlusState`・`proplus-store-core.ts:42-53`）：版 2 の各配列が無い時は空の配列で補う（版 2 の中での追加に備える）。`version > 2` は `newer_version`（上書きしない）
  - **v1 から来た3配列（`places`・`links`・`events`）の検査は v1 と同じ強さのまま**（今は場所が `id`・`name`、紐付けが `historyId`・`placeId`、予定が `id`・`tripId`・`startsLocal` を見るだけ：`:42-53`）。v2 で厳しくすると、v1 の検査を通って移行したデータが v2 の読み込みで `invalid` になり、`blocked` で固定される（v1 へは戻らない：INV-15）。厳しくしたい欄は、読む時に補う（既定値）か、書く時の関数で守る
  - 新しい4配列（`notes`・`listItems`・`reminders`・`attachments`）は必須の欄（`id`・`tripId`〈買い物は除く〉・種類ごとの必須）が欠けた行を**捨てずに**読み込みを `invalid` にする（黙って消さない）。`checkChangedAt`・`doneChangedAt`（§5-5 の競合の規則の欄）は必須にしない（無い時は `createdAt` で比べる）
  - 往復テスト（§7-6 J-5）：v1 の検査を通る状態は、`migrateV1toV2` → 保存の文字列 → v2 の検査で必ず `ok` になり、3配列が `deepEqual`

**第2.2版で決めたこと（W-12 の独立検品の反映。実装は `proplus-v2-core.ts` ほか）**：

- **知らない欄は残す**：新しい4種類の行・`target`・`trigger`・`owner`・状態の最上位は、読む時に**知らない欄をそのまま持ち回り**、操作の後も書き戻す（新しい Build が足した欄を、古い Build が保存し直しても消さない。INV-15 と同じ向き）。`__proto__`・`constructor`・`prototype` のキーは持ち回らない。持ち回った欄は**射影・検索・通知に出さない**（INV-19 は許可リストのまま：知っている欄だけを写す）。操作の入力（`target`・`trigger`・`owner`）は知っている欄だけから作り直す
- **文字数はコードポイントで数える**（新しい4種類の題名・本文・メモ・分類・URL の上限。`Array.from(s).length`。絵文字1つ＝1文字。結合した絵文字は構成要素ごとに数える）。**版 1 の数え方（予定・場所の上限）は変えない**（UTF-16 の長さ）。字形（グラフェム）単位では数えない（Hermes の対応が未確認）。巨大な文字列は数える前に長さで拒む
- **`add*` は同じ `id` の行（生きている・削除済みの両方）があれば拒む**（`note.idDuplicate`・`list.idDuplicate`・`reminder.idDuplicate`・`attachment.idDuplicate`。前の行を上書きしない）。**更新・チェック・並べ替え・削除は生きている行だけ**が対象で、同じ `id` の削除済みの行を生き返らせず、書き換えない。`deletePlaceV2`・`deleteEventV2` も削除済みの行を書き換えない（版 1 の `deletePlace` は今のまま）
- **リマインダーの有効判定は1つの関数 `isReminderActive(state, reminder)`**（通知の予約と射影が同じものを使う：§5-4）
- **保存の前の検査 `assertSerializableV2(state)`**：JSON にして `parseProPlusStateV2` に通し、`ok` で、読んだ値が元と同じ（`-0` は `0` と同じ）であること。`NaN`・`Infinity` は JSON で `null` になり、次の読み込みを `invalid`（＝`blocked`）にするので、**保存の直前に必ず通す**（W-13）。公開している操作の成功した状態は、乱数の入力（`NaN`・`Infinity`・`-0`・`2^60`・巨大な文字列・型違い）でこの検査を通ることを性質テストで確かめる。旅行の id は `copyPackingFromTrip` で「正の有限の整数」でなければ `list.tripInvalid`
- **削除の操作が返す添付のファイルの相対パスは `isValidAttachmentRelPath`（`attachments/<名前>` の1段だけ）を通ったものだけ**。読み込みは、パスが外れた行を `invalid` にしない（全データが止まるため）。外れた行は論理削除はするが、そのパスは「消すファイル」に入れない（`../../SQLite/travelrate.db` のような値で、アプリの外のファイルを消さない）。`planAttachmentCleanup` も同じ
- **名前の対応（実装）**：`proplus-v2-core.ts` の `parseProPlusStateV2`（読み込み）・`EMPTY_PROPLUS_STATE_V2`・`migrateV1toV2`・`liftV1Op`（版 1 の追加・更新の操作を版 2 の状態へ持ち上げる。**版 1 の削除は渡さない**）・`deletePlaceV2`・`deleteEventV2`・`reconcileWithRecordsV2`・`assertSerializableV2`・`removedPaths`。版 1 の `parseProPlusState`・`deletePlace`・`reconcileWithRecords` は W-13 まで今のまま残る。`reconcileWithRecordsV2` は、記録が消えて誰からも使われない場所を論理削除する時に、**生きている持ち物・買い物の `placeId` が指す場所も「使われている」とみなす**（版 1 の `reconcileWithRecords` と、生きている項目が無い状態では同じ結果）

（単位 5・PP-06）**「記録として保存」で渡す名前の受け口**：買い物リストの項目の「記録として保存」は、カメラのタブ（保存の画面）を**名前（品名）を入れた状態**で開く。渡すのは名前だけ（リストの項目に価格の欄は無い）。受け口は**メモリだけ**（`stores/record-name-handoff.ts`。kv・DB・ファイルへ書かない）で、**1回で読み捨てる**（カメラのタブが前面に来た時に1回取り出して空にする。離れて戻っても古い名前は入らない）・**30秒を過ぎた値は入れない**・**利用者が入力済みならメモを上書きしない**。名前の形はメモの欄（1行・UTF-16 で100）に合わせて整える（改行・制御文字は空白・方向の制御文字は除く・対の文字の途中で切らない。`=` 始まりはそのまま：CSV の式の無害化は書き出しの側）。判断は `utils/record-name-handoff-core.ts`（純粋関数）・カメラのタブの変更は前面に来た時の既存の処理の末尾に2文だけ。**値を置けるのは Pro+ のリストの画面だけ**（静的な試験が import を固定）なので、Pro+ の公開フラグが偽の間は何も起きない。

### 5-3. 版の移行・保存・削除の手順

**ファイル**：`documentDirectory/proplus/proplus-v2.json`（＋`.tmp`・`.bak`。置き換えの手順は今の `saveProPlusState` と同じ3段：`proplus-storage.ts:61-70`＝①`.tmp` に書く ②本体を `.bak` へ移す ③`.tmp` を本体へ移す。`.bak` は残る）。添付は `documentDirectory/proplus/attachments/`。Web は localStorage の `travelrate:proplus_v2`（添付は `url` だけ。ファイルの添付は Web では出さない）。

**読み込みの順**（`loadProPlusStateV2`。上から順に、最初に決まったものを使う）：

| # | v2 の状態 | 結果 |
|---|---|---|
| 1 | 本体が読める | `ok`（本体） |
| 2 | 本体が壊れている・版が新しい・読み取りの失敗 | `blocked`（v1 へ戻らない・INV-15） |
| 3 | 本体が無く、`.tmp` が読める | `ok`（`recoveredFrom: 'tmp'`） |
| 4 | 本体が無く、`.tmp` の版が新しい | `blocked` |
| 5 | 本体が無く（`.tmp` は無いか壊れている）、`.bak` が読める | `ok`（`recoveredFrom: 'bak'`） |
| 6 | 本体が無く（`.tmp` は無いか壊れている）、**`.bak` がある**が読めない・版が新しい | `blocked`（`.bak` があるのは v2 を一度でも保存した印なので、v1 から作り直すと v2 の変更が消える） |
| 7 | 本体も `.bak` も無く、`.tmp` は無いか**壊れている**（＝v2 の最初の保存が①の途中で落ちた・まだ保存していない） | **v1 を読む**（今の `loadProPlusState`：本体 → `.tmp` → `.bak`） |

7 の v1 の結果：
- `ok` → `migrateV1toV2`（純粋関数：v1 の3配列をそのまま写し、新しい4配列を空で足す。値は変えない）→ v2 として保存（3段の手順）→ 使う。**v1 のファイルは読むだけで、書き換え・改名・削除をしない**
- v2 の保存に失敗 → 移行した状態をメモリで使い、次の保存の時に v2 へ書く。次の起動では、**検査済みの `.tmp` が残っていれば表の 3 に当たり**（その `.tmp` は移行した状態そのもの）、残っていなければ 7 に当たって v1 からもう一度移行する（どちらも同じ v1 から同じ v2 の内容ができる）
- `empty` → 空の v2（`empty`。最初の保存まで書かない）。**`empty` になるのは「6つのファイル（v1・v2 の本体・`.tmp`・`.bak`）が無いと確かめた時」と「PX-06 の直後」だけ**。ファイルが読めない（`read_error`）・壊れている・版が新しい時は、どの組み合わせでも `blocked`（`empty` に丸めると、読めないデータを「無い」と見て消してしまう：INV-23）。**壊れた v2 の `.tmp` だけ・壊れた v1 の `.tmp`／`.bak` だけが残る時も `blocked(invalid)`**（第2.3版：今のコードのとおり。以前の本文は「壊れた `.tmp` だけを『v2 はまだ無い』と読み `empty`」と読めた。v2 の `.tmp` が壊れていても v1 が読める時は v1 から移行する）
- `blocked` → `blocked`（v2 を作らない。v1 を上書きしない）

第1版の条件は「v2 のファイルが1つも無い時だけ v1」で、v2 の最初の保存が①の途中で落ちる（`.tmp` だけが壊れて残る）と、どの行にも当たらず `empty` になり、次の保存で空の v2 本体ができて v1 のデータが見えなくなった（指摘9）。7 で「壊れた `.tmp` だけ」を「v2 はまだ保存されていない」と読み、v1 を探す。v1 も無い時に壊れた `.tmp` だけが残っていれば `blocked(invalid)`（上の `empty` の項。出口は PX-06 だけ。控えから戻す・壊れたファイルを改名して退避する案は §9-5）。

**`blocked` と `empty` の間に止めるもの（INV-23・指摘2）**：今の `loadProPlusState` は `blocked` でも `state: EMPTY_PROPLUS_STATE` を返し（`proplus-storage.ts:47,52,56`）、store はそれを `data` に入れる（`proplus-store.ts:52`）。空の `data` を「データが無い」と読む処理は、読めないデータを消してしまう。決め：

| 処理 | 読み込みが `ok` | `empty` | `blocked`・読み込み中 |
|---|---|---|---|
| データの書き込み（`apply`） | アクセスが `full` の時（§6-3） | 同左 | **止める**（今の動き） |
| 添付の掃除（下） | 動かす | **動かさない** | **動かさない** |
| 通知の予約（足す側）・差分の取り消し（§5-4） | 動かす | 予約は足さない。**アクセスが `full` なら、OS に在る自分の番号を全部取り消し、対応表を空にする**（§5-4・2026-12-24） | 動かさない（予約をそのままにする） |
| 通知の全部の取り消し（アクセスが `full` でない時：INV-18） | 動かす | 動かす | 動かす |
| Watch・ウィジェットの操作の取り込み（`applyWatchOps` と `ops/` のファイルの削除。§5-5） | 動かす（アクセスが `full` の時。**ただし削除の途中・保存の結果が分からない間は動かさない**：前の状態へ操作を当てて本体を書き直すと、ファイルにある新しい状態が消える。操作のファイルも消さず、次の読み込みが成功した後に取り込む：N-1） | **動かさない**（空の状態へ当てて「対象が無い」と捨て、ファイルを消すと、操作が失われる） | 動かさない |
| 射影の中身の書き出し（§5-5。アクセスが `full` の時） | 動かす（中身つき・`locked: false`） | **空の射影を書く**（配列が全部空・`locked: false`・`validUntil` は `ok` の時と同じ決め方。利用者がデータを消した後・まだ作っていない時に、前の射影の古い中身を残さない） | 動かさない（前の射影を残す） |
| `locked` の射影の書き出し（アクセスが `full` でない時：INV-19） | 動かす | 動かす | 動かす |
| PX-06（下） | できる | できる | `invalid`・`read_error` の時はできる。**`newer_version` の時はできない**（「アプリを最新にしてください」を出す。新しい版のデータを古い版で消さない） |

**削除の途中（`deleteIncomplete`）・保存の結果が分からない間（`saveUnknown`）は、データを信用できない状態として `blocked` と同じに扱う**（第2.4版・N-1）：engine は通知・射影の計画へ `blocked(read_error)` を渡す。`full` では通知は `keep`（前の状態で予約を同期し直して、ファイルにある新しいリマインダーの通知を取り消さない）・射影は書かない（`{ write: false, reason: 'load_not_ok' }`）。`full` でなければ、データに依らない全部の取り消し・`locked` の射影のまま（INV-18・19）。

これらの処理は `loadStatus` を引数に取り、`ok` でなければ（射影は `empty` の空の射影を除いて）何もしない純粋関数の形にする（テスト J-6）。実装の名前：`projectionWriteMode(access, loadStatus)`（`'locked'`・`'content'`・`'empty'`・`'skip'`）・`canDrainWatchOps(access, loadStatus)`（`full` × `ok` だけ真）・`canApplyProPlusOp`（`full` × `ok`・`empty`。**変えない**）。

**v1 のファイルの扱い**：移行の後も残す（読み取り専用の控え）。消すのは PX-06（利用者がデータを消す時）だけ。古い Build（v1 しか読まない）に戻すと移行の時点の v1 が見え、そこでの変更は新しい Build に反映されない（Build は前へ進めるだけ・§7-5）。

**保存の3段の実装（第2.3版・W-13 の検品の反映）**：
- ⓪ `assertSerializableV2` が `ok` でなければ何も書かずに失敗 ① `.tmp` に書く ② **読み直しの検査**（書いた文字列と同じ・`parseProPlusStateV2` が `ok`。違えば `.tmp` を消して失敗）③ 本体があれば `.bak` へ移す ④ `.tmp` を本体へ移す。
- **本体が無く `.tmp` が読める時**（`.tmp` から復旧した後）は、①の前に**先に `.tmp` を本体へ移してから**保存する（①が `.tmp` を書き潰すと唯一の写しが壊れるため）。`.tmp` の版が新しい時は保存しない。
- ③④は失敗しても**一時ファイルを残す**（④の途中で落ちた時に、表の 3 が `.tmp` から読めるように）。①②の失敗では書いた `.tmp` を消す。
- **保存が失敗を返す前に、ファイルの今の状態を確かめる（M-1）**。③④が「落ちずに失敗」すると、返り値は失敗でもファイルは新しい状態になり得る（例：④の移動が例外 → 本体なし・`.tmp`＝新しい状態 → 次の起動で、失敗と言われた操作が現れる）。そこで、保存が投げたら**読み取りだけ**で、読み込みの順（表の 1〜7）と同じ規則で「次の起動が何を読むか」を確かめ、**確かめられた時は返り値・メモリ・ファイルを一致させる**：

| 次の起動が読むもの | 返り値 | メモリ | 添付のファイル |
|---|---|---|---|
| 新しい状態 | **成功** | 新しい状態 | 消さない |
| 前の状態 | 失敗 | 前の状態へ戻す（本体が読めて前の状態と同じと確かめた後だけ、残った `.tmp` を消してよい） | 追加で置いたものは消す |
| 確かめられない（読み取りも失敗・前でも新でもない・`blocked`） | 失敗 | 前の状態へ戻す＋**「保存の結果が分からない」（`saveUnknown`）**にして、以後の書き込み・添付・掃除・**Watch の取り込み**を止める（通知・射影の計画も `keep`・書かない）。次の `load` が成功するまで。データ・操作のファイルは消さない（**この間は「メモリ＝前・ファイル＝新」があり得る**） | **消さない**（孤児になっても後の掃除が拾う） |

  性質は「**確かめられた時**に、返り値・メモリ・ファイルが一致する」。確かめられない時（`saveUnknown`）は、メモリ＝前・ファイル＝新があり得るので、**書き込み・削除・外への書き出し（Watch の操作のファイルの削除・通知の取り消し・射影の書き換え）を全部止め、読み直す**（読み直して成功すればメモリ＝ファイルになり、`saveUnknown` が解ける）。engine の公開の操作 × 状態（`saveUnknown`・`deleteIncomplete`・`blocked` の3種・読み込み中）の全組で、本体・添付・kv の書き込みと外への書き出しが 0 であることをテストで固定した（`proplus-state-gate.test.mjs`）。検査の担当の「落ちない故障」（始めの状態10 × 保存中の全入出力呼び出し〈読み取りを含む〉× 故障7種：落ちる3〈前・後・途中まで〉・落ちない4〈前・効果ありで例外・途中まで・読み取りの嘘〉）560通りで、直す前は49通りで返り値とファイルがずれ、直した後は0。添付の追加・削除の途中の故障でも「ファイルの無い生きた行」は0（`proplus-save-settle.test.mjs`）。**一つだけ例外**：初めての保存（v1 も v2 も無い）で `.tmp` が途中で切れて残った時（その途中で落ちた時、または途中で切れた後に消す呼び出しも失敗した時）は、壊れた `.tmp` だけが残り `blocked(invalid)`（上の `empty` の項）。
- **添付を置く時**（`<名前>.part` → 本体の名前への移動）が「成功したのに例外」なら、本体の名前のファイルが写した大きさと同じであれば成功として続ける。確かめられなければ失敗（`.part` を消す）。

**`load` を呼ぶ所と読み直し**（第2.4版・N-2）：呼ぶのは、ルートの `ProPlusBoot`（起動。公開フラグが on の時だけ）と、Pro+ の画面を開いた時（`useProPlusData`。`idle`・`blocked(read_error)`・`saveUnknown` の時の**1回だけ**。公開フラグが off の Build では読まない）。`blocked(invalid)`・`blocked(newer_version)` は読み直しても変わらないので呼び直さない。**読み直しは「読み取りだけ」ではなく起動の手順と同じ**：正しい印があれば削除の続きを流し、v1 だけなら移行の保存を書く。**読めないままの間だけ、何も書かない・消さない**（失敗を続ける間の書き込みの呼び出しは 0）。成功すれば `saveUnknown` が解け、メモリがファイルと同じになる。

**添付の追加**：
1. 上限（§5-7）を確かめる（旅行の合計は生きている添付の `byteSize` の和）
2. 選んだファイルを `attachments/<id>.<ext>.part` に写す → `attachments/<id>.<ext>` へ移す
3. JSON に `Attachment` を足して保存（3段）
4. 3 が失敗したら 2 のファイルを消す（データが無いのにファイルだけ残さない）

（W-17 の反映・2026-12-27 に改めた）**画像は、保存の前に小さくする**（`expo-image-manipulator`）：選ぶ時は `quality: 1`・編集なし・1枚（`expo-image-picker`）。撮る時は、小さくできる時が `quality: 1`、できない時が 0.8。長辺 2048px・JPEG（圧縮 0.9）に 1 回だけ作り直す。形ごとの扱いは `pp07-owner-attachments-design-2026-12.md` の「写真を小さくして保存する」。部品の無いアプリ（前の開発用アプリ・Web）と、作り直しに失敗した時は、元のまま保存する（上限を超えれば `fileTooLarge` で断る）。上限（`imageMaxBytes`）・旅行の合計・個数の判定は、engine が置いたファイルを測って行う（小さくした時は、選んだ側の申告の大きさを使わない。小さくしなかった時は今までどおり、申告でも写す前に断る）。PDF・ファイルの追加は下の段落のとおり。

（PP-07・2026-12-27）**PDF・ファイルの追加と開き方**：ファイルを選ぶ部品（`expo-document-picker`）が入ったアプリでは、添付の一覧に「ファイルを追加」を出す（部品の無い開発用アプリ・Web では出さない）。
- **選ぶ**：1回に1つ。部品が `cache` の `DocumentPicker/` に写した物を、上の 2 の元にする。人の元のファイルは読むだけで、消さない。10MB の超え・0 バイト・フォルダーの形・読めない物は、選んだ時に断る。
- **種類の決め方**：中身の頭の5バイトが `%PDF-` なら `pdf`、ほかは全部 `file`（名前と申告の種類には依らない）。`file` の中身はアプリの中で描かない。
- **写しの置き場と消す時機**：小さくした写真の写し（`cache` の `ImageManipulator/`）は、追加が終わった直後（保存できてもできなくても）に消し、残った物は起動の片付け・「Pro+ のデータを削除」の後・全データの削除で消す。`DocumentPicker/` の写しは、追加が終わった時・選び直した時・画面を離れた時・次に選ぶ前（残り物）・全データの削除で消す。追加で使っている間は消さない。
- **開く（共有の窓）**：`cache` の `AttachmentShare/<添付の id>/<名前>.<拡張子>` へ写してから渡す。開く時に消すのは、その添付の前の写し（`AttachmentShare/<添付の id>`）だけ。ほかの添付の写しは、全データの削除と下の片付けで消す（窓が閉じた直後は、受け取る側がまだ読んでいる事があるので消さない）。写せない時は、書きかけを消して、保存してあるファイルをそのまま渡す。
- **共有の名前**：題名から作る。`/ \ : * ? " < > |`・制御文字・向きの制御文字と、前後の `.`・空白・見えない字（幅の無い空白と結合子など。中の絵文字の結合は残す）を除く。空なら種類の名前。拡張子は保存してある物で、同じ拡張子は重ねない。全体で UTF-8 の 240 バイトまで（NFD にした時の長さで数え、渡す名前は NFC。字の途中で切らない）。
- **PX-06（下）の後にも `cache` の写し（上の3つのフォルダー）を消す**：手順 1〜7 には入れない。削除の操作が返った後（結果がどれでも）に、待たずに消す。消せなくても削除の結果と未完了の扱いは変えない。
- **起動の時の片付け**：公開フラグが有効な起動の 1 回だけ、上の3つのフォルダーを消す（1件だけ消した添付の写しと、落ちた後の残り）。Web では何もしない。

（W-17 の検品の反映・単位 1）**URL の添付の規則を厳しくした**：`https://` で始まり（大文字小文字は問わない）、空白・制御文字・幅の無い文字・方向の制御文字・`` を含まず、権限部は ASCII の英数字と `-` の名前を `.` でつないだホスト名（と数字のポート）だけ（userinfo `@`・IPv6・`%`・ASCII でない文字は断る。国際化ドメインは punycode で入れる）。**保存する値＝開く値＝`new URL(u).href`**。長さの上限（2048・コードポイント）は直した後の値で見る。一覧・詳細のホスト名は、その `href` のホスト名（出すホスト名＝開く先のホスト名）。規則は core の1か所（`normalizeHttpsUrl`・`proplus-attachments-core.ts`）で、保存・下書きの検査・一覧・詳細・開く直前が同じ関数を通す。保存してある古い値で規則に通らない行は、一覧・詳細に出るが「開く」は理由つきで断る（削除はできる）。

（単位 4・検品の小-4 の記録）**持ち主の削除の確認の文に「付いた添付も消える」を足す単位が、後で要る**：予定・メモ・リストの項目を消すと、付いた添付（URL・画像）も論理削除され、画像のファイルは保存の後で消える（`deleteEventV2` など。`detachDeadRefs`）。今の画面には、予定・メモ・リストの項目を持ち主にする添付の**追加の入口が無い**（添付の追加は旅行を持ち主にする画面だけ）ので、利用者が「付いた添付がある予定」を作れず、今の削除の確認の文（予定・メモ・場所）は変えていない。**予定・メモ・リストの項目を持ち主にする添付の追加の入口を作る単位で、持ち主の削除の確認の文に「付いた添付も消える」を足す**（13 言語・用語表・辞書の検査も通す）。

**添付の削除**（論理削除）：`deletedAt` を入れて JSON を保存 → **保存できた後で**ファイルを消す（`use-history.ts:128-132` の「データを先に、ファイルを後に」と同じ順）。ファイルの削除に失敗しても JSON は戻さない（次の掃除で消える）。

**掃除**（起動の時・1日1回まで。**読み込みが `ok` で、出所が版 2 の本体の起動だけ**）：`attachments/` の中で、生きている添付の `relPath` に無く、更新日時が24時間より前のファイルを消す（追加の途中のファイルを消さないため24時間を待つ）。`ok` でない時に動かすと、空の状態を正として全部のファイルを消してしまう。

- **動かすのは、この起動の読み込みの出所が版 2 の本体（`source === 'v2'`）の時だけ**（第2.3版・M-2）。版 1 からの移行・`.tmp` から復旧・`.bak` から復旧した起動は、読めた状態が古いかもしれない（`.bak` は1つ前の保存）ので、それを正として添付のファイルを消さない。その起動の中で保存に成功しても、その起動では動かさない（次の起動で本体から読めた時に動く）。「保存の結果が分からない」の間も動かさない。
- **更新日時が分からないファイル（0 以下・数でない・読めない）は消さない**（S-6：実体の層が `null` として渡し、`planAttachmentCleanup` が対象にしない）。
- **未確認**：iOS のコピーが元のファイルの更新日時を保つ場合、24時間の待ち（追加の途中のファイルを消さない）が効かない（実機で未確認）。添付の画面（W-17）の前に実機で確かめる（§9-4）。 **（W-17 の反映）更新日時に頼らない形にした。実機の確認は要るが、画面の前提ではなくなった。**理由と形：engine の掃除（`runCleanup`）は、添付の追加（`addAttachmentFile`）・削除（`deleteAttachmentFile`）・`apply` と同じ1本の直列の列（`enqueue`）に載っている。追加の途中（`.part` を置いてから本体の名前へ移し、行を保存するまで）の間は、掃除は始まらず、追加が終わった後に動く（その時、置いたファイルは行から参照されているので消さない）。逆に、掃除の途中に追加が来た時は、掃除が終わってから追加が動く。どちらの順も、実行する試験（`attachments-engine-flow.test.mjs`：コピーが元の古い更新日時を保つ偽のファイルの層で、追加の途中に掃除を呼んでも、追加が壊れず、ファイルも消えない）と変異テスト2件で固定した。別のプロセスが同じファイルを触る経路は無い（添付のファイルを置く・消すのは engine だけ。静的テストで固定済み）。落ちた後の次の起動には「追加の途中」が存在しないので、残った `.part`・孤児は、次の起動（出所が版 2 の本体）の掃除で消える（一時・控えから復旧した起動は消さず、その後の保存を経た次の起動で消える）。24時間の待ちは、二重の守りとして残してある（核の契約は変えていない）。実機で確かめるのは「iOS のコピーが元の更新日時を保つか」という事実だけで、画面の動きの前提ではなくなった。

**PX-06（Pro+ のデータを全部消す）**：設定の「Pro+ のデータを削除」→ 確認 → 次の順で消す（**どこで落ちても、消したデータが次の起動で戻らない順**。指摘10）：

1. kv に `proplus_delete_pending_v1 = { startedAt }` を書く（§7-3）
2. v1：`proplus-v1.json.tmp` → `.bak` → `proplus-v1.json`（v1 を先に消す。v2 を先に消して落ちると、次の起動で読み込みの 7 に当たり v1 から移行し直して、移行の時点のデータが戻るため）
3. v2：`proplus-v2.json.tmp` → `.bak` → `proplus-v2.json`（本体を最後に消す。本体を先に消して落ちると、読み込みの 3・5 で `.tmp`・`.bak` から戻るため）
4. `attachments/` を消す
5. 予約済みの通知を全部取り消す（§5-4）・kv の `proplus_notifications_v1` を消す
6. App Group の射影を消して、`projectionWriteMode`（§5-5）に従う射影を書く（PX-06 の後はデータが無いので、アクセスが `full`〈Pro+ の権利が有効〉なら**空で `locked: false`**、それ以外は `locked: true`。「いつも `locked`」ではない）・App Group の `ops/` の中を消す・Watch へ中身の無い context を送り Watch の控えを消させる（pp12-16 §3-4 の具体化）・kv の `proplus_watch_ops_v1` を消す
7. kv の `proplus_delete_pending_v1` を消す

- 起動の時に `proplus_delete_pending_v1` があれば、**読み込みの前に** 2〜7 をもう一度流す（各手順は「無ければ何もしない」ので繰り返してよい）。途中で落ちても、v2 の本体（最後のデータ）が残っている間は 1 の印で削除を続け、データを使わない
- **起動の時の印の続きと `newer_version`**（S-4）：印は「利用者が前に確認した削除の続き」。**新しい版（`newer_version`）のファイルが（6つのどれかに）ある時は続きを走らせない**（この Build が知らない版のデータを消さない）。`blocked(newer_version)` のまま・印は残す（新しい Build で開けば続きを流す）。新しい版でないと言い切れない（ファイルが読めない）時は流さず `blocked(read_error)`。
- **印の読み取りの例外と、壊れた値の区別**（M-3 の b・S-11）：kv の読み取りが**例外**のときは「分からない」として扱い、データを使わせない（`blocked(read_error)`。何も書かない・消さない。さもないと、その起動の変更が、次の起動で削除の続きに巻き込まれて消える）。**値が壊れている・知らない形**（JSON でない・`startedAt` が無い・空文字・日付でない文字列）は「印ではない」＝印なしとして普通に読み込む（削除を走らせない）。
- **印の書き込みの失敗**（M-3 の a）：印の書き込みが失敗しても、**書けているかもしれない**（書けたのに例外）。そこで印を消し直し、読み直して確かめる。**印が無いと確かめられた時だけ**、「削除できませんでした（データはそのままです）」として通常に戻す（`marker_failed`）。印が**残っている・読めない**時は「削除の途中」（`deleteIncomplete`）として書き込みを止める（「開き直すと続きから削除します」）。前の（止まった）削除の印があった時は、書き直しに失敗しても消さない。
- **確認つきの削除も、印を書く前に6つのファイルの新しい版を調べる**（第2.4版・N-3）：起動の時の続きは6つのファイルを調べて、新しい版があれば続きを流さない。確認つきの削除が「読み込みの結果」だけを見ると、本体は読めて `.tmp`・`.bak`・v1 のどれかが新しい版の時に印を書いてしまい、その直後に落ちると、次の起動が続きを拒み、印だけが残る出口の無い状態になる。そこで `deleteAll` は印を書く前に `scanForNewerVersionFile`（起動と同じ調べ方）を呼び、新しい版があれば `newer_version` で断る（何も書かない・消さない）。読めないファイルがあるだけの時は断らない（読み取りの失敗を新しい版と決めつけない。削除は確認つきで、印の続きが出口を残す）。
- **確認なしで削除が走る経路は無い**：印が無い・壊れている・読めない のどれでも、起動の読み込みは Pro+ のファイルを1つも消さない。削除は、利用者が確認した操作（`deleteAll({ confirmed: true })`）と、その操作が書いた正しい印の続きだけ。`deleteAllProPlusFiles`・`runProPlusDeleteSteps`・`saveProPlusStateV2` は engine のファイル以外が import しない（静的テスト）。
- **設定の削除の行を出す条件**（S-1）：アクセスが `full`・`read_only` で、削除できる組（`canDeleteAllProPlusData`）か `newer_version`（押すと案内だけ）で、**かつ** 生きた行がある・読み込めない（`blocked`）・削除の途中・**Pro+ のファイル（6つのどれか）か添付のフォルダーの中身が残っている** のどれか（全部が論理削除の人・読めない人・削除の途中の人も消せる）。**第2.4版：`upsell`（Pro+ でなく生きたデータが無い）でも、Pro+ のファイルか添付が残っていれば行を出す**（個別に消した行は同期と復元のために論理削除で残り、本文もファイルに残る。失効した人がそれを消す手段を持つため。**アクセスの判定（`upsell`）は変えない**）。`hidden`（公開フラグ off）・読み込み中は出さない。`upsell` の行は新しい版（`newer_version`）では出さない（案内だけの行は `full`・`read_only` のみ）。削除の後はファイルが無いので行が消える。行の表示は `canDeleteProPlusDataNow(access, loadStatus, residual)`（`proPlusDataDeleteRow` の4アクセス × 6状態 × 8組＝192通りの表で固定）・engine の `deleteAll` も同じ関数で通す（`upsell` × ファイルが残っている時だけ。確認は必須）
- **削除の失敗の文**（S-2）は3つに分ける：途中まで進んだ（印が残る。「開き直すと続きから削除します」）／始められなかった（印が無いと確かめた。データはそのまま）／今は削除できない（読み込み中・新しい版）。
- **旅行・記録・写真（`documentDirectory/photos/`）は消さない**。アクセスが `full`・`read_only` のどちらでもできる。**`upsell` でも、Pro+ のファイルか添付が残っていればできる**（第2.4版。ファイルが無い `upsell`・`hidden` は断る）（失効の後も自分のデータを消せる。`blocked` の時は上の表）。消した後は `hasAnyProPlusData` が偽になり、アクセスは 'upsell'。全データ削除（`use-history.ts:133-143` の `clearAll`）は今どおり Pro+ のデータに触れない

**W-13 が守ること（第2.2版・W-12 の独立検品の反映）**：
- **保存の直前に `assertSerializableV2(state)` を通す**。`ok: false` なら保存しない（`.tmp` も書かない）。版 1 の操作を `liftV1Op` で持ち上げた状態は、`NaN` の旅行の id などの型違いを通し得るので（版 1 は変えない）、store の入口の型付きの入力と、この検査の両方で守る
- **返ってきたファイルのパスを消す前に、絶対パスにして `proplus/attachments/` の下に収まるかを確かめる**（`isValidAttachmentRelPath` を通ったパスだけが返るが、組み立てた絶対パスの正規化の後でも確かめる。シンボリックリンク・`..`・別の場所を指すものを消さない）
- **版 1 の削除（`deletePlace` など）を `liftV1Op` に渡さない**。store は版 2 の削除（`deletePlaceV2`・`deleteEventV2`・各 `delete*`）だけを使う（版 1 の削除は、持ち物・メモの `placeId`・`eventId` を外さず、添付を論理削除しない）
- **掃除に渡すファイルの一覧は `attachments/` の下だけ**（`proplus/` の他のファイル〈`proplus-v2.json`・`.tmp`・`.bak`・v1 の控え〉を一覧に入れない。`planAttachmentCleanup` も `attachments/<名前>` の1段以外を返さない）
- Watch の操作の取り込みは `canDrainWatchOps(access, loadStatus)` が真の時だけ（§5-5）

### 5-4. リマインダーの通知（PP-03）

- 依存：`expo-notifications`（2026-12-27 に `package.json` へ入れた。動くのは次の Build から・Human。§9-2 HX-5）。予約は `scheduleNotificationAsync`（日付の trigger）・取り消しは `cancelScheduledNotificationAsync`・一覧は `getAllScheduledNotificationsAsync`（Expo の文書で確認。2026-12-03）
- **予約の範囲**（H-X87 で変更。前は「14日以内」）：これから鳴る、`enabled` で `doneAt` が無いリマインダーのうち、早い順に50件まで（日数では切らない）。理由：iOS のアプリごとの予約の上限（64件と広く言われる。Apple の文書では未確認）に余裕を残す。14日で切ると、アプリを14日開かないと出発の日の通知が予約されない
- **予約し直す時**：起動・前面復帰・リマインダーと予定の変更の保存の後・アクセスの変化。純粋関数 `planNotifications(state, access, now)` が「あるべき予約の集合」（キー＝`reminderId` と鳴る時刻）を返し、kv `proplus_notifications_v1`（`{ [reminderId]: { osId, fireAt } }`）との差だけを取り消し・予約する
- **対象が消えた・チェック済みのリマインダーは予約しない（射影にも出さない）**：`isReminderActive(state, reminder)`（1つの関数。通知の予約と射影が同じものを使う）が偽なら対象外。偽になるのは、無効（`enabled: false`）・完了（`doneAt`）・論理削除のほか、**対象（`target`）の予定・持ち物が論理削除されている時**と**対象の持ち物がチェック済みの時**（相対の時刻でも絶対の時刻でも）。**行は消さず**、対象が生き返る・チェックを外すと、また予約・表示される。`target.type === 'none'` は今までどおり。予定を消した時にリマインダーの行を残すのは、予定を戻した時（同期の墓標）に戻すため（D-28）
- **アクセスが `full` でない時は、あるべき集合は空**（INV-18）＝全部取り消す。データは消さない。全部の取り消しは読み込みの状態に依らない
- **読み込みが `ok` でない時（`blocked`・`empty`・読み込み中）は差分を取らない**（予約をそのままにし、kv の `proplus_notifications_v1` も書かない。INV-23）。空の状態との差分で、利用者が作ったリマインダーの予約を全部取り消してしまうため。`ok` に戻った時に差分を取り直す。**例外（親の決定・2026-12-24）：`full` で読み込みが `empty`（ファイルが無いと確かめた時）の同期は、OS に在る自分の番号（`proplus-reminder:`）を全部取り消し、対応表を空にする**（全削除の後に遅れて効いた予約が、題名ごと残らないように）。`empty` は「無いと確かめた時」だけで、読み込みの失敗は `blocked` なので、読めないデータの予約は消えない。削除が未完了・保存の結果が分からない間は、これもしない。画面の「次に鳴る」の決め（`notificationPlanKind`）は変えない
- 限界：失効の後にアプリを一度も開かないと、既に予約した分（50件まで。日数の上限は無い）は鳴る。50件を超える分は、アプリを開いた時に順に予約する（画面に件数を出す）。端末の通知の許可が無い時は予約しない（画面に案内）。Watch への通知は iPhone の通知の転送に任せる
- 通知の文：リマインダーの `title` と予定の名前。翻訳の内容は入れない

#### 5-4 の追記：W-16b の JS の側（2026-12-24。ネイティブの部品は 2026-12-27 に入れた：次の組み立てから動く・公開の門は閉）

- 置き場：`lib/proplus/notification-scheduler.ts`（実行と OS の口の型 `NotificationPort`）・`notification-bridge.ts`（部品の有無）・`notification-adapter.ts`（口の実体。2026-12-27 に部品をつないだ。Web は null）・`notification-signal.ts`・`hooks/use-notification-sync.ts`（契機）・`components/proplus/notification-permission-notice.tsx`（許可の案内）
- 番号は `proplus-reminder:<reminderId>`。同期は1本の列。**OS の中身が正**：予約の `content.data` に `fireAt` と `sig`（題名・予定の名前の短いハッシュ。文そのものは入れない）を入れ、一覧で読み返して計画する。`data` が無い・形が違う予約は予約し直す。対応表は、一覧が読めない時の控えと PX-07 の相手
- 済まなかった同期（`sync` が false）は、5 秒おきに 3 回まで（`NOTIFICATION_RETRY_MS`・`NOTIFICATION_RETRY_MAX`）と、背景へ移る時にやり直す。回数は、保存などの契機と前面への復帰で数え直す
- 旅行の完全削除は、旅行の行を消した直後に合図を出す（後の手順が止まっても、消した旅行の予約を取り消す）
- **消した物の、もう出ている通知も消す**（題名が残るため）：同期のたびに、出ている通知のうち自分の番号で、リマインダーの行が無い・論理削除済み・対象の予定や項目が消えた（行は「対象が無い」で残る）・旅行の行が無い物だけを消す。読み込みが `ok` でない・削除の途中・保存の結果が分からない間は消さない。完了・無効・過ぎた物・終了（アーカイブ）した旅行の物は残す
- 削除：1件ずつの取り消しの失敗は、全部の取り消しの口が在れば握って続ける。全部の取り消しが失敗・時間切れなら削除は未完了。全部の取り消しの後は、消す前のデータから予約し直さない
- 未確認：閉じた状態から押して開く時の遷移（expo-router の `router.push` は待ち行列に入り、navigator の用意の前に流れると黙って捨てられる作り。実機で確かめる）
- 限界：全部の取り消しが返らないままなら、アプリを開き直すまで新しい予約をしない
- **通知の題はリマインダーの題・本文は予定の名前で、ロック画面にも出る**（隠すかは Human の判断待ち）

**部品を入れた（H-X04・2026-12-27。`expo-notifications` 56.0.15）**：口の実体は `src/lib/proplus/notification-adapter.ts`、Web は `notification-adapter.web.ts`（null。本体を書き出しに入れない）。前の下書きのコードは、実体と二重になるので外した。API の名前・引数・戻りと native の module の名前 `ExpoNotificationScheduler` は、部品の型と iOS のソースで確かめた。下書きから変えた所は 2 つ：

- **許可は `ios.status` で決める**：仮（PROVISIONAL）と一時（EPHEMERAL）は、全体の状態では「未確認」で返る（`ExpoNotificationsPermissionsRequester.swift`）ので、許可として扱う。拒否は `denied`、未確認は `undetermined`。`ios` の無い答え（Android）は `granted`・`canAskAgain`
- **押した時は、同じ 1 回を 2 度開かない**：iOS は最後の 1 件を覚えてから知らせを送る（`EmitterModule.swift`）ので、購読がその間に入ると両方で来る。番号と出た時刻で見分ける

音は指定しない（iOS は指定が無ければ既定の音：`NotificationRecords.swift`）。過ぎた時刻の予約は失敗で返る（`DateTriggerRecord`）。

**プッシュ通知の印（`aps-environment`）は付けない**：部品の config plugin は自動で当たり、この印を必ず足すので、`modules/local-notifications/with-local-notifications-only.js`（`app.config.js` が全部の設定で足す）が外す。端末の中の予約・表示・許可は `UNUserNotificationCenter` だけを使い、Apple への登録（`registerForRemoteNotifications`）は push の token を求める API の中だけ（`PushTokenModule.swift`）。アプリはその API を呼ばない（`notification-adapter.test.mjs`）。部品を読んだ時に動く自動の登録（`DevicePushTokenAutoRegistration.fx`）は、`getExpoPushTokenAsync` が残した記録が在る時だけ働く。

**読み込みと handler の時機**：`proplus-store.ts` を読んだ時（起動）に橋が調べ、native の module が在る時だけ本体を読んで `setNotificationHandler` を置く。公開の門が閉でも同じ（許可は求めず、予約もしない。前に残った自分の予約だけを取り消す）。部品の無い前の開発用アプリでは、本体を読まない。

- Android で時刻ちょうどに鳴らすには権限 `SCHEDULE_EXACT_ALARM` が要る（v56 の文書）。無いと遅れ得る。入れるかは H-X04 で決める（`app.json` と公開の申告に関わる）

### 5-5. ウィジェット・Watch とのデータの共有（PP-12〜PP-16）

ネイティブの target・App Group・Watch のアプリは H-X04（Mac・Xcode・EAS・実機）の後。**ここではアプリ側のデータの規則だけを決め、純粋関数とテストまでを先に作る。**

**2つの設計書の分担（第2版で決めた）**：要求の正本は PP 正本（PP-12〜PP-16）。本書は「何を出してよいか（権限・入れないもの）・いつ書くか・止める条件（INV-19・INV-23）・操作の種類と競合の規則」の正本。**射影の型の細部（欄・件数の上限・大きさの上限・有効期限 `validUntil`・`labels`・`links`・`timelineHints`・`ack`）は `design/pp12-16-widgets-watch-design-2026-12.md`（以下 pp12-16）の §3-2〜§3-5 を正本とする**（本書の第1版は中身の形を細かく決めておらず、pp12-16 が PP 正本に合わせて決めた）。

PP-12〜PP-16 の設計書との食い違い4点の決め（理由に引いた PP 正本の文は、Vault の `旅レートカメラ_ProPlus総合旅行アプリ化_機能正本・実装追跡表_2026-11-26.md` の 265・267・288〜291・308 行で確かめた）：

| # | 項目 | 正とする設計書 | 決めた規則 | 理由 |
|---|---|---|---|---|
| 1 | Watch に送る形 | **pp12-16**（`WatchContextV1`：pp12-16 §3-2） | 外枠はウィジェットと同じ（`ProjectionEnvelope`）、中身は上位の集合：旅行の期間の生きている予定（場所の名前・メモの先頭300文字・関連するリマインダーの id つき）・日付の一覧・リマインダー（最大100）・持ち物と買い物の全部（各最大300）・`ack`。第1版の「上の射影と同じ形」をやめる | 予定3件・各5件の形では PP-14-A（日付の切り替え・予定の詳細・場所・メモ・関連するリマインダー）と PP-14-C・D（一覧）を満たせない。PP 正本を縮めない |
| 2 | ウィジェットの件数 | **pp12-16**（pp12-16 §3-2・§4-1） | 予定 最大10・今日の未完了のリマインダー 最大10・持ち物と買い物 各最大10（未チェックを先に）＋全件数と未チェックの件数。数値は定数の1か所（pp12-16 AW-01 の `src/config/apple-companion.ts`） | 第1版の「予定3件・リマインダー5件・各5件」は systemLarge（未チェック10件＋「ほか n 件」）と PP-12「サイズごとに表示を調整」・PP-12-B「表示する対象を利用者が選ぶ」に足りない |
| 3 | 後勝ちの比べ方 | **本書**（第2版で規則を変えた。pp12-16 §3-7 の「行の `updatedAt` と比べる」は本書の第1版の写しなので、pp12-16 の側を直す） | **操作の対象の欄ごとの時刻と比べる**（`ListItem.checkChangedAt`・`Reminder.doneChangedAt`。下の「競合の規則」） | 行の `updatedAt` と比べると、iPhone で題名だけを直した後に届いた（それより前に押した）Watch のチェックが負けて失われる。PP-16「競合した時に安全に整合する」。`ListItem`・`Reminder` は版 2 の新しい型でまだ実装が無いので、欄を足しても移行が要らない |
| 4 | 戻す操作 | **本書**（操作の種類を4つにした） | `uncomplete_reminder` を足す（持ち物・買い物の戻しは既にある `uncheck_list_item`） | 完了を戻す操作が無いと、Watch で押し間違えたリマインダーを Watch で戻せない（戻しが iPhone だけになる）。PP-14-B「完了の状況・必要なチェックの操作」・PP-16「安全に整合」 |

**射影（ウィジェット：App Group の `widget-snapshot-v1.json`）**：App Group の共有の場所（`expo-file-system` の `Paths.appleSharedContainers`。App Group の entitlement が前提）に書く。作るのは純粋関数（`buildWidgetSnapshot`。pp12-16 の `apple-projection-core.ts` が型を広げる）：
- 全プラン：外枠（版・`generatedAt`・`validUntil`・`access`・`locked`・`lockedReason`・`lang`・`variant`・`links`・`labels`）と `quickLaunch: true`（PP-12-A クイック起動は全プランで使える。画面の行き先だけ）
- `access === 'full'` で読み込みが `ok` の時：上の表の 2 の件数で中身（使用中の旅行の名前・予定・リマインダー・持ち物・買い物）。`locked: false`
- `access !== 'full'`：中身の配列を空にし、`locked: true`（INV-19）。`locked` の射影は読み込みの状態に依らず書く
- **`access === 'full'` で読み込みが `empty` の時は、中身の配列が全部空で `locked: false` の射影を書く**（`validUntil`・旅行の名前・今日の日付は `ok` の時と同じ決め方。第2.2版：利用者がデータを全部消した後・まだ作っていない時に、前の射影の古い中身〈消したはずの持ち物〉をウィジェットに残さない。`empty` の状態は「v1・v2 の本体と `.tmp`・`.bak` が全部無い」か「PX-06 の直後」だけで、**読めない時は必ず `blocked`**：§5-3）
- **`access === 'full'` で読み込みが `blocked`・読み込み中の時は書き出さない**（前の射影を残す。読めないデータを空で上書きしない：INV-23）。実装：`projectionWriteMode(access, loadStatus)` が `'locked'`・`'content'`・`'empty'`・`'skip'` を返す
- **リマインダーは `isReminderActive`（§5-4）が真のものだけ**を射影に入れる（対象が消えた・チェック済みのものは出さない）
- **有効期限 `validUntil`**（pp12-16 §3-4）：受け手はこの時刻を過ぎたら `locked` として扱う。アプリが開かれない間にも INV-19 を効かせるため（PP-13「古いキャッシュから情報が漏れない」）
- **入れないもの**：金額・レート・記録（`conversion_history`）・写真・添付・位置の座標・旅行メモ（PP-04）・AI の内容・利用者 ID（pp12-16 §3-2 と同じ）
- 行き先の URL は射影の `links` に JS が入れる（Swift で組み立てない）。scheme は**実際の値**：正式 `travelratecameraapp`（`app.json:8`）・DEV `travelratecameraappdev`（`app.config.js:26`）。例：`travelratecameraapp://x/trip/packing`・`travelratecameraappdev://x/trip/packing`（道の一覧は pp12-16 §4-5）

**Watch（WatchConnectivity の applicationContext）**：上の表の 1 の `WatchContextV1`。`locked` の時は中身を空にし、Watch は控えの中身を消す（pp12-16 §5-6）。

**書く契機**（pp12-16 §3-4）：Pro+ のデータの保存の後・アクセスの変化・起動と前面復帰・アプリの言語と使用中の旅行の切り替え・操作の反映の後。中身が前と同じなら書かない。書いた後に WidgetKit の再読み込みを頼むのはネイティブの部分（H-X04 の後）。

**操作の記録（Watch・ウィジェット → iPhone）**：Watch とウィジェットからの変更は操作の記録だけ。

```ts
type WatchOp = {
  opId: string;
  kind: 'check_list_item' | 'uncheck_list_item' | 'complete_reminder' | 'uncomplete_reminder';
  targetId: string;
  at: string;       // UTC ISO 8601。送り手の端末の時刻（押した時刻）
  deviceId: string; // 'watch-<UUID>'・'widget-<UUID>'
};
```

- 置き場：App Group の `ops/`（1操作1ファイル。pp12-16 §3-5）。**反映して保存できた後で**ファイルを消す。`opId` の重複は kv `proplus_watch_ops_v1`（直近500件）で捨てる
- **`opId` の形（pp12-16 §3-5・AW-01c）**：Watch が作る `opId` は `^[A-Za-z0-9_.:-]{1,64}$` の形にする（UUID・`urn:uuid:`・`watch-<UUID>`・ULID・base64url は内。`{UUID}`・65 文字以上・標準の base64 の `+`／`/`／`=` は外）。**形の外の `opId` は射影の `ack` に出ず、Watch の outbox に残り続ける**（iPhone の反映は形に依らない）
- iPhone は `applyWatchOps(state, ops, access, now)`（純粋関数・W-12）で反映する。`access !== 'full'` の時は全部捨てる（`rejected_locked`。閲覧のみ）
- **取り込み（反映と `ops/` のファイルの削除）は、`canDrainWatchOps(access, loadStatus)`＝アクセスが `full` で読み込みが `ok` の時だけ**（第2.2版）。`empty`・`blocked`・読み込み中は動かさず、ファイルも消さない（空の状態へ当てると全部 `missing` になり、操作が失われる）。**Watch が未送信の操作の一覧を捨てる条件は、context の `ack` に載った操作だけ**で、中身が空の context（`empty`・`locked`）を送っても、Watch は未送信の一覧を捨てない（pp12-16 §3-5）
- **`at` の形は「`Z` か `±hh:mm` 付きの ISO 8601」だけ**（`2026-12-03T10:00:00Z`・`2026-12-03T19:00:00.000+09:00`。秒・小数は省いてよい）。それ以外（時刻帯の無い文字列・日付だけ・暦に無い日付・文字列でない値）は `stale`（iPhone の値を残す側へ倒す）。端末の時刻帯・実行環境の `Date.parse` の読み方に依らないよう、自分で計算して UTC のミリ秒にする
- **未来の `at` は `now` で頭を押さえる**：比べる時刻も、欄に書く時刻（`checkChangedAt`・`checkedAt`・`doneChangedAt`・`doneAt`）も **`min(op.at, now)`**（`now` は反映した時刻・UTC の ISO 文字列で書く）。Watch の時計が進んでいても、欄の時刻が未来にならず、その後の正しい時計の操作が負け続けない。**同じ回に同じ欄を変える操作が `now` に切られて同時刻になる時は、元の `at` が後の方を勝たせ、どちらも `applied`**（第2.13版。対象はその回の操作が書いた欄だけで、iPhone の値には `min(op.at, now)` が欄の時刻より新しい時だけ勝つ。元の `at` が同じ2件は2件目が `stale`）。限界：後に押した操作が先の回に届き、前に押した操作が次の回に届いて、その `at` がまだ未来なら、前の操作が勝つ
- Watch とウィジェットで項目を作る・消す・文を変える操作は作らない（PP-14 の採用範囲は「閲覧・確認・チェック・完了」）

**競合の規則（第2版で変えた・上の表の 3・4）**：

| 操作 | 比べる欄の時刻（無い時は `createdAt`） | `min(op.at, now)` がその時刻より新しい時に書くもの |
|---|---|---|
| `check_list_item` | `ListItem.checkChangedAt` | `checked = true`・`checkedAt = min(op.at, now)`・`checkChangedAt = min(op.at, now)`・`updatedAt = 反映した時刻` |
| `uncheck_list_item` | `ListItem.checkChangedAt` | `checked = false`・`checkedAt = null`・`checkChangedAt = min(op.at, now)`・`updatedAt` |
| `complete_reminder` | `Reminder.doneChangedAt` | `doneAt = min(op.at, now)`・`doneChangedAt = min(op.at, now)`・`updatedAt` |
| `uncomplete_reminder` | `Reminder.doneChangedAt` | `doneAt = null`・`doneChangedAt = min(op.at, now)`・`updatedAt`（通知は次の予約し直し〈§5-4〉で戻る） |

- `min(op.at, now)` が欄の時刻と**同じか古い**時は `stale`（捨てる。iPhone の値が残る＝iPhone が正本。上の「同じ回の後の操作」は除く）。対象が無い・論理削除されている時は `missing`（捨てる）
- 同じ回に届いた複数の操作は `(at, deviceId, opId)` の順に並べてから1件ずつ当てる（届いた順に結果が依らない）。**この3つが同じで中身が違う操作は、種類 → 対象の id の順で並べる**（全順列で結果が1つに決まる。`at` は UTC のミリ秒に直して比べ、読めない `at` は先頭へ寄せる）
- **iPhone の画面での変更**：チェック・完了の切り替えは欄の時刻（`checkChangedAt`・`doneChangedAt`）も今の時刻にする。**題名・メモ・並び・分類など他の欄の変更は欄の時刻を変えない**（`updatedAt` だけ）。したがって iPhone で題名を直した後に届いた Watch のチェックは負けない
- 結果（`applied`・`stale`・`missing`・`rejected_locked`）は Watch の context の `ack` に返す（pp12-16 §3-5）。Watch は `ack` で未送信の一覧から外し、`stale` などの時は表示を context の値に戻す
- 限界：`at` は送り手の端末の時刻で、iPhone と Watch の時計のずれは検査できない（pp12-16 §9-2 と同じ）
- データが消えない：操作は2つの欄（チェック・完了）を変えるだけ。負けた操作を捨てても元のデータは残る
- テスト（W-12。機械で判定）：①iPhone で題名を直した（`updatedAt` が新しく `checkChangedAt` は古い）後に、その間の時刻の `check_list_item` が `applied` ②同じ欄の時刻と同じ `at` は `stale` ③操作の列の並べ替えの全部で結果が同じ ④`complete_reminder` → `uncomplete_reminder` で `doneAt` が null・通知の計画（`planNotifications`）に戻る ⑤`full` 以外で全部 `rejected_locked`・状態が同じ ⑥欄の時刻が無い行（`createdAt` で比べる） ⑦`at` の形（`Z`・`±hh:mm` 以外は `stale`）・未来の `at` は `min(op.at, now)`・同じ `(at, deviceId, opId)` で中身が違う操作を含めて全順列で結果が同じ ⑧`canDrainWatchOps` は `full` × `ok` だけ真（4 × 6 の全組）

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

これらは Pro+ の機能の上限で、`FREE_LIMITS`（無料版の上限）とは別のもの（`limits.ts` は変えない）。PDF・ファイルの 10MB は、選んだ時（部品の申告と写しの実際の大きさ）と保存の時（engine）の両方で当てる（PP-07。§5-3）。画像を縮める `expo-image-manipulator` は 2026-12-27 に足した（56.0.15。次の Build から効く。それより前のアプリでは、縮めずに 10MB の上限だけを当てる）。

## 6. 権限の表

### 6-1. 判定の土台

- プラン：`resolvePlanTier`（`plan-tier-core.ts:54`）・`isTierAtLeast`（`:80`）・`hasProAccess`（`:91`）
- Pro+ の機能：`getProPlusAccess({ flagEnabled, hasProPlus, hasExistingData })`（`proplus-access-core.ts:14-18`）が `hidden`（公開フラグ off）・`upsell`（Pro+ でなくデータなし）・`read_only`（Pro+ でなくデータあり＝失効・解約・ダウングレード）・`full`（Pro+）を返す。編集は `canEditProPlusData`（`:35`＝`full` だけ）、閲覧は `canViewProPlusData`（`:39`＝`full` か `read_only`）
- **`hasExistingData` は §5-2 で広げた `hasAnyProPlusData`**（版 2 の全種類）。**読み込みが `blocked` の時は `true`**（中身が読めないだけでデータはある。§6-3）
- 画面の条件（今は `event-edit.tsx:51`・`map.tsx:58`・`place-edit.tsx:54`・`schedule.tsx:34`・`ai-translate.tsx:58` が `canEditProPlusData(access) && !blockedReason` を見る）は表示を決めるだけで、**書き込みを止めるのは store の入口**（§6-3・INV-24）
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
| Pro+ のデータの削除（PX-06） | —（データなし） | — | ○ | ○（自分のデータを消せる）。読み込みが `blocked` の時は §5-3 の表（`newer_version` ではできない） |
| ウィジェット A（クイック起動） | ○（行き先は今のプランの権限に従う） | ○ | ○ | ○ |
| ウィジェット B（マイリスト）・C（今日の確認） | 案内だけ | 案内だけ | 中身を出す | **中身を出さない**（`locked`・INV-19） |
| Watch のアプリ・文字盤 | 案内だけ | 案内だけ | 見る・チェックとその取り消し・完了とその取り消し（§5-5） | **中身を出さない**・Watch からの操作は捨てる |

- 失効の後の変化は**書き込みを伴わない**（データ・設定を書き換えない）。予約した通知の取り消しと射影の書き直しだけ（どちらもデータの元ではない）
- 再契約（`read_only` → `full`）で元に戻る（データはそのまま）。通知は次の予約し直しで戻る
- PX-05（失効後の権限・待ち:H-R4）は Sandbox の確認が Human。表とテストはここで決める

### 6-3. 保存の入口での権限の検査と、`blocked` の時のアクセス（第2版で追加）

今：store の `apply`（`proplus-store.ts:55-72`）は `status !== 'ready'`（`:58`）しか見ず、権限は画面の条件だけで守っている。新しい画面・経路が条件を1つ忘れると、閲覧のみ（失効後）の利用者が書ける。また `blocked` の時は `data` が空（`proplus-store.ts:52`）なので `hasAnyProPlusData` が偽になり、失効した利用者は `upsell` になって PX-06 の削除に届かない（`use-proplus.ts:30-39`）。

決め（W-12・W-13）：

1. **store が `access` を持つ**：ルートの layout の1つの hook（`useProPlusAccessSync`）が `useProPlusAccess()` の値を store の `access` に入れる。既定は `hidden`（入れるまで書けない＝閉じる側に倒す）
2. **`apply` の入口で拒む**：`access` が `full` でなければ、`op` を実行せず `{ ok: false, errors: [t('proplus.error.readOnly')] }`。`reconcileAllRecords`（`proplus-store.ts:73` 以降。記録の削除に合わせて紐付けを整える書き込み）も同じ（`read_only` では書かず、表示の側で記録の無い紐付けを飛ばす）
   - 退けた案：`apply(op, access)` で呼び手が権限を渡す。呼び手が誤った値を渡せるので、画面の条件と同じ穴が残る
3. **読み込みの状態を分ける**：store の `status: 'ready'` を `loadStatus: 'ok' | 'empty'` に分けて持つ（§5-3 の表が `ok` と `empty` を分けるため）。`apply` は `ok`・`empty` の時だけ動く（今と同じ）
4. **`blocked` の時のアクセス**：`hasExistingData` を `true` として `getProPlusAccess` を呼ぶ（Pro+ なら `full`、そうでなければ `read_only`。公開フラグ off なら `hidden`）。書き込みは 3 で止まり、閲覧の画面は「データを読み込めません」と理由・PX-06 の入口（§5-3 の表の条件）を出す。読み込み中（`loading`）は画面が読み込みの表示を出し、アクセスで入口を決めない。**データの無い無料の人が、一時的な読み取りの失敗（`read_error`）で `read_only` になる**（第2.3版）：`blocked` は「データあり」とみなすため `upsell` ではなくなる。書き込みは止まり、入口は「読み込めません」と削除の行だけで、害は無い。読み直し（画面を開き直す・`load` の呼び直し）で読めれば `upsell` に戻る
5. **PX-06 は `apply` を通らない別の操作**（`deleteAllProPlusData`）：アクセスが `full`・`read_only` の時にできる（**第2.4版：`upsell` でも Pro+ のファイルか添付が残っていればできる**。`hidden` は常にできない。確認は必須）。`blocked` の時は理由が `invalid`・`read_error` ならできる・`newer_version` ならできない（§5-3）。消した後は store を `empty` にする

テスト（機械で判定）：store のテストで、アクセス4状態 × 読み込みの状態（`ok`・`empty`・`blocked` の3理由・`loading`）の全組で、①`apply` が通るのは `full` × (`ok`・`empty`) だけで、それ以外は `op` が呼ばれず保存のファイルが変わらない ②PX-06 が通る組が上の 5 と同じ ③`blocked` の時の `useProPlusAccess` の値が 4 と同じ（INV-24・INV-14）

## 7. 移行と版

### 7-1. SQLite v8（`src/db/schema.ts` の `migrateDatabase`・`:120` 以降に足す）

**足すのは列だけ（`trips` に12列・`conversion_history` に6列＝18列：為替の7列・出所の4列＋H-X18 の保存時の時差・時刻帯の名前の2列〈2026-12-05 に Human が決めた〉＋旅行の色の1列〈H-X98・2026-12-31 に Human が決めた。`app-colors-design-2026-12.md` §3〉＋旅行の表紙の4列〈H-X99・2027-01-01 に Human が決めた。`trip-cover-design-2027-01.md` §1〉）。表・索引・既存の行の書き換えは無い。** すべて NULL を許し、既定値なし（v7 の `category` と同じ形：`schema.ts:187-192`）。**下の表が v8 の列の正本**で、§4 の本文・SQL・テスト（M-1・M-8）・§8 の合格の線はこの表に合わせる。

**v8 の列の最終の一覧**（**公開の後は v8 の列を足さない**：実装は版 8 の DB でも起動のたびに18列を確かめ、欠けていれば足す〈§7-4〉ので、公開前に `V8_COLUMNS` へ足した列は既に v8 の端末にも足される。公開の後は `V8_COLUMNS` を変えず、足すなら v9 の別の移行と別の Human の確認になる。公開の前でも、列の名前や型を変えると DEV の DB に古い列が残る〈消せない〉ので、DEV のアプリを入れ直す）：

| # | 表 | 列 | 型 | NULL | 意味 | 書く関数（これ以外は書かない） | 読む関数 |
|---|---|---|---|---|---|---|---|
| 1 | `trips` | `rate_mode` | TEXT | 可・既定値なし | 'auto'＝自動。NULL・'manual'・それ以外＝手動 | `insertTrip`（自動で作る時 'auto'）・`switchTripToAuto`（'auto'）・`switchTripToManual`（'manual'）・`changeAutoTripLocalCurrency`（国内になる時 NULL）・C2 の関数（W-08） | `rateModeOf` → `resolveTripRate`（R2）・`updateTrip` の WHERE（W-08）・`setTripAutoRate`／`changeAutoTripLocalCurrency` の WHERE・`shouldFetch`（`resolveTripRate` の `mode` を経由）・`trip-edit.tsx`／`rate-setup.tsx` の分岐 |
| 2 | `trips` | `auto_rate` | REAL | 可・既定値なし | 自動の値。1 L あたりの H。丸めない | **自動の値の組の書き手**＝`insertTrip`（自動）・`setTripAutoRate`・`switchTripToAuto`・`switchTripToManual`（NULL）・`changeAutoTripLocalCurrency`・C2 の関数。**#2〜#7 は必ず同じ1文で全部書く**（全部に値か全部 NULL） | `readAutoRate` → `resolveTripRate`（R4・R5）・急変の検査（§4-7-3）・レートの表示（`source: 'auto'`） |
| 3 | `trips` | `auto_rate_local` | TEXT | 可・既定値なし | #2 を作った時の L | 同上 | `readAutoRate`（`= base_currency` の照合。違えば値なし：R4）・急変の検査（同じ組か） |
| 4 | `trips` | `auto_rate_home` | TEXT | 可・既定値なし | #2 を作った時の H | 同上 | `readAutoRate`（`= target_currency` の照合。違えば値なし：R4）・急変の検査 |
| 5 | `trips` | `auto_rate_date` | TEXT | 可・既定値なし | 組のレート日付（`YYYY-MM-DD`。L と H の日付の古い方） | 同上 | `readAutoRate`・`fxStaleness`（`dateAge`）・出所の表示・保存で記録の #9 へ写す |
| 6 | `trips` | `auto_rate_provider` | TEXT | 可・既定値なし | `FxProvider`（'frankfurter'・'ecb'・'mock'） | 同上 | 出所の表示・保存で記録の #10 へ写す |
| 7 | `trips` | `auto_rate_fetched_at` | TEXT | 可・既定値なし | 元のスナップショットの取得日時（ISO 8601・UTC） | 同上 | `readAutoRate`・`fxStaleness`（`age`）・出所の表示・保存で記録の #11 へ写す |
| 8 | `conversion_history` | `rate_source` | TEXT | 可・既定値なし | 'manual'・'auto'・'none'（国内）。NULL＝v8 より前 | `insertHistory` の INSERT だけ（`provenance` から） | 記録の詳細の出所の行・Web の読み込み（写すだけ） |
| 9 | `conversion_history` | `rate_date` | TEXT | 可・既定値なし | 自動の時のレート日付。手動・国内は NULL | 同上 | 記録の詳細 |
| 10 | `conversion_history` | `rate_provider` | TEXT | 可・既定値なし | 自動の時の出所。手動・国内は NULL | 同上 | 記録の詳細 |
| 11 | `conversion_history` | `rate_fetched_at` | TEXT | 可・既定値なし | 自動の時の取得日時。手動・国内は NULL | 同上 | 記録の詳細（取得日時・保存時の古さ） |
| 12 | `conversion_history` | `created_utc_offset_min` | INTEGER | 可・既定値なし | **H-X18**：保存した瞬間の端末の時刻帯の UTC との時差（分。東京 +540・ホノルル −600）。整数で −720〜+840（書く時・読む時で同じ検査）。NULL＝分からない（v8 より前・列の確認の失敗・読めなかった。**推定して補わない**） | `insertHistory` の v8 の INSERT だけ（`created_at`・#13 と**同じ1つの `Date`** から作る：`captureSaveTime`。Web は `use-history-web-rows-core.ts` の `buildWebHistoryRow`〈`use-history.web.ts` の `addEntry` が呼ぶ。行の読み込みの写し `storedHistoryRowFromJson` は `use-history.web.ts`・`use-all-history.web.ts` が共有〉） | `history-date-core.ts` の `recordOffsetAt` → `recordDateKey`・`recordClock`・`rowToDateKey`／CSV（`data-management.tsx`）／記録の詳細の取得日時（`rate-source-core.ts`） |
| 13 | `conversion_history` | `created_time_zone` | TEXT | 可・既定値なし | **H-X18**：保存した時の端末の IANA の名前（札。**計算に使わない**・CSV に出さない・読めない時に `UTC` を補わない） | 同上 | 初回は表示に使わない。Web の読み込みの写し（`use-history-web-rows-core.ts` の `storedHistoryRowFromJson`）だけ |
| 14 | `trips` | `color` | TEXT | 可・既定値なし | 旅行の色の id（`sea`・`sunset`・`forest`・`sakura`・`night`・`sand`）。NULL・知らない値は、読む時に仮の色（`tripColorOf`） | `trip-color.ts` の関数だけ（`setTripColor`・`writeNewTripColor`・移行の後の起動の `assignMissingTripColors`。Web は `use-trips.ts` と `setTripColorInRows`）。`insertTrip`・`updateTrip` は書かない | `tripColorOf`（画面） |
| 15 | `trips` | `cover_photo` | TEXT | 可・既定値なし | 旅行の表紙の写真。`photos/` の中のファイル名だけ（Web は画像の URI）。NULL＝表紙なし（旅行の色） | `trip-cover.ts` の `setTripCover` だけ（Web は `setTripCoverInRows`）。**#15〜#18 は必ず同じ1文で全部書く**。`insertTrip`・`updateTrip` は扱わない | `tripCoverOf`（`config/trip-cover.ts`）・使っている写真を数える `getPhotosInUse`・旅行の削除の `getTripCoverPhoto` |
| 16 | `trips` | `cover_x` | REAL | 可・既定値なし | 枠の中心に来る所（写真の横の割合 0〜1）。欠け・範囲の外は読む時に直す | 同上 | `tripCoverOf` |
| 17 | `trips` | `cover_y` | REAL | 可・既定値なし | 同（縦の割合） | 同上 | 同上 |
| 18 | `trips` | `cover_scale` | REAL | 可・既定値なし | 枠をちょうど埋める大きさの何倍か（1〜3） | 同上 | 同上 |

- Web（localStorage）の旅行・記録も同じ名前の欄を持つ。書くのは上と同じ名前の Web の関数（`use-trips.ts`・`use-history.web.ts`）、写すのは読み込みの4か所（§4-2-2・§4-2-4）
- **版 8 の端末で2列（#12・#13）が無い間は、出所の4列（#8〜#11）も書かれない**：`hasHistoryV8Columns`（`history.ts` の 291 行目付近）は6列（#8〜#13）が**全部あるか・全部無いか**で決め、4列だけある DB（版 8・11列の端末で、守りが閉じたまま起動した・移行が途中で失敗した）は「列なし」と読んで今までの10列の INSERT に落ちる（`no such column` で保存が落ちない）。記録は保存でき、出所の4列と時差・名前の2列は NULL のまま（今の規則で表示）。次の起動の移行が列をそろえると、その後の記録から6列とも書かれる。該当は開発の端末だけ（版 8 の11列は公開前の開発用）
- **書き手の不変条件**（新 Build）：自動の行の `manual_rate` は 0・#2〜#7 は全部か無し・自動でない行の #2〜#7 は NULL（INV-21。T-FX-8）。**読み手の不変条件**：#3・#4 が旅行の今の L・H と違う #2 は使わない（INV-22。T-FX-9・M-7）

**見直して足さなかった列**（v8 の列は公開の後は足さない決めなので〈§8-3〉、GX-14・GX-15・GX-16・GX-06・Pro+・PX-05・PX-06 の全部を見直した。足さない理由）：

| 候補 | 足さない理由 |
|---|---|
| `trips.auto_rate_via`（中継か直接か） | 値の意味は出所（#6）で決まる。経路は Build の設定（`FX_SOURCE`）で、旅行のデータではない |
| 旅行ごとの定期更新の on/off | 定期更新は使用中の旅行だけで、設定は端末に1つ（kv `fx_settings_v1.periodicUpdate`）。旅行の値を固定したい時は手動へ切り替える |
| 古さの確認の済み（7日超の値を使うと確かめた印） | 設計としてメモリだけ（§4-8）。保存した記録には #8〜#11 が残り、保存時の古さは `created_at` − #11 で分かる |
| 旅行に自動の値を書いた日時 | 古さは取得日時（#7）で決める。`setTripAutoRate` は `updated_at` も変えない（§4-3） |
| 記録の組（`rate_local`・`rate_home`） | 記録の L は `currency`、H は旅行の `target_currency`（記録がある旅行の H は変わらない：決定C）で決まる |
| 記録の保存時の古さの状態 | #9・#11 と `created_at` から作れる |
| Pro+ の表（places・record_places・trip_events・メモ・持ち物・リマインダー・添付） | Pro+ は JSON の版 2 のまま（§5-1）。将来 SQLite へ移すなら `travelrate.db` ではなく別の DB ファイル（`proplus.db`）なので、v8 で備える必要が無い |
| 失効後の権限（PX-05）の状態 | プランとデータの有無から毎回計算する（`getProPlusAccess`）。保存しない |
| Pro+ の削除の途中の印（PX-06） | kv の `proplus_delete_pending_v1`（§7-3）。DB に置かない |
| 33通貨（GX-16）・基準通貨（GX-06 の C4・C2・SF4）・既定の基準通貨 | 既存の TEXT の列（`base_currency`・`target_currency`）と kv で足りる。型の変更は無い |
| `conversion_history.purchased_at` の時差（H-X18） | 画面・CSV・集計のどこにも表示されない。帰国後に「購入済み」にした時刻で、旅行中の日時とも限らない。**公開の後は v9 でしか足せない**（H-X18 の設計の §8 H-4 で報告） |
| `conversion_history.updated_at` の時差（H-X18） | 表示されない・並べ替えにも使っていない |
| `trips` の時刻帯（H-X18） | `started_at`・`ended_at` は利用者が打つ `YYYY-MM-DD`（もともと現地の日付）。旅行先の時刻帯を通貨などから推定するのは「根拠なく推定しない」に当たる |
| `entry_date` の変更（H-X18） | 利用者が決める日（時刻なし）で、今のまま日付で最優先。時差のある記録でも `entry_date` が日付を決め、時刻は `created_at`＋時差 |

```ts
// v8：為替の自動取得（GX-14・GX-15）。既存の行を一切書き換えないため、NULL を許す・既定値なしの列の追加だけ。
// 列は §7-1 の表の18列。19文（列18＋版）を1つのトランザクションにし、全部が成功した時だけ版を 8 にする（v3 と同じ：`schema.ts:59-110`）。
const V8_COLUMNS = [
  'ALTER TABLE trips ADD COLUMN rate_mode TEXT',
  'ALTER TABLE trips ADD COLUMN auto_rate REAL',
  'ALTER TABLE trips ADD COLUMN auto_rate_local TEXT',
  'ALTER TABLE trips ADD COLUMN auto_rate_home TEXT',
  'ALTER TABLE trips ADD COLUMN auto_rate_date TEXT',
  'ALTER TABLE trips ADD COLUMN auto_rate_provider TEXT',
  'ALTER TABLE trips ADD COLUMN auto_rate_fetched_at TEXT',
  'ALTER TABLE conversion_history ADD COLUMN rate_source TEXT',
  'ALTER TABLE conversion_history ADD COLUMN rate_date TEXT',
  'ALTER TABLE conversion_history ADD COLUMN rate_provider TEXT',
  'ALTER TABLE conversion_history ADD COLUMN rate_fetched_at TEXT',
  // H-X18（2026-12-05）：保存した瞬間の時差（分）と時刻帯の名前。旧い行は NULL のまま（推定しない・補わない）
  'ALTER TABLE conversion_history ADD COLUMN created_utc_offset_min INTEGER',
  'ALTER TABLE conversion_history ADD COLUMN created_time_zone TEXT',
  // H-X98（2026-12-31）：旅行の色。移行は足すだけで、割り当ては移行の後（INV-04）
  'ALTER TABLE trips ADD COLUMN color TEXT',
  // H-X99（2027-01-01）：旅行の表紙
  'ALTER TABLE trips ADD COLUMN cover_photo TEXT',
  'ALTER TABLE trips ADD COLUMN cover_x REAL',
  'ALTER TABLE trips ADD COLUMN cover_y REAL',
  'ALTER TABLE trips ADD COLUMN cover_scale REAL',
] as const;
async function migrateToV8(db: SQLiteDatabase): Promise<void> {
  await db.withTransactionAsync(async () => {
    for (const sql of V8_COLUMNS) {
      await addColumnIfMissing(db, sql); // schema.ts:10-17：重複列だけを無視し、他は投げる
    }
    await db.runAsync('PRAGMA user_version = 8');
  });
}
// migrateDatabase の末尾（v7 の `if (currentVersion < 7)`〈schema.ts:189-192〉の後）
if (currentVersion < 8) {
  await migrateToV8(db);
}
```

- トランザクションにする理由：v4〜v7 は列1つずつで版を進めた（`schema.ts:172-192`）が、v8 は18列あり、途中で落ちると「一部の列だけある v7」ができる。`addColumnIfMissing` が重複列を無視するので再実行でも直るが、1つにまとめれば中間の状態が残らない
- `withTransactionAsync` の中は他のクエリと混ざり得る（expo-sqlite の注意）が、移行は `SQLiteProvider` の `onInit` で他の処理の前に走るので問題にならない（今の v3 と同じ前提）
- `NOT NULL`・`DEFAULT`・`CHECK`・`REFERENCES` を付けない（db-guardian の STOP の条件に当たらない形）。値の範囲は §4-2 の読む時の正規化と書く関数で守る
- `TRIPS_V3_CREATE_SQL`（`schema.ts:33-48`）は変えない（v3 の再作成の定義で、v8 の列は v8 で足す）
- `V8_COLUMNS` を export し、M-8 が「表の18列」「`PRAGMA table_info` の結果」「この配列」の3つが一致することを確かめる

### 7-2. Pro+ の JSON の版

| ファイル | 版 | 扱い |
|---|---|---|
| `proplus/proplus-v1.json`（＋`.tmp`・`.bak`） | 1 | 移行の後も読み取り専用で残す。書き換え・改名・削除をしない（PX-06 の時だけ消す） |
| `proplus/proplus-v2.json`（＋`.tmp`・`.bak`） | 2 | 新しい正本。§5-3 の順で読む・作る |
| `proplus/attachments/` | — | 添付の本体（§5-3） |
| App Group の `widget-snapshot-v1.json` | 1 | 派生（いつでも作り直せる。消えても元のデータは失われない） |
| App Group の `ops/`（1操作1ファイル） | `WatchOp`（§5-5） | ウィジェット・Watch からの操作の待ち行列。反映して保存できた後で消す。PX-06 で中を消す（§5-3） |
| Web：`travelrate:proplus_v2` | 2 | localStorage。Web には v1 が無い（今は Web で Pro+ を保存できない）ので移行なし |

### 7-3. kv のキー（新しく足す。既存のキーは触れない）

| キー（Web は前に `travelrate:`） | 中身 | 章 |
|---|---|---|
| `home_currency_v1` | 既定の基準通貨のコード | §3-1 |
| `currency_recent_v1` | 最近使った通貨（最大8件の配列） | §2-4 |
| `fx_snapshot_v1`・`fx_state_v1`・`fx_settings_v1` | 為替 | §4-2-1 |
| `proplus_notifications_v1` | リマインダーの ID → OS の通知の ID と鳴る時刻（端末ごと） | §5-4 |
| `proplus_watch_ops_v1` | Watch の操作の重複除け（直近500件の `opId`） | §5-5 |
| `proplus_delete_pending_v1` | PX-06 の途中の印（`{ startedAt }`）。あれば起動の時、読み込みの前に削除を最後まで流す | §5-3 |

kv の値が読めない（JSON でない・形が違う）時は「無い」として扱い、次に正しく書く時に上書きする（kv は設定と派生の値だけで、利用者の作ったデータの正本を置かない）。**ただし削除の印（`proplus_delete_pending_v1`）には当てはめない**（第2.3版）：印の値が壊れている・知らない形なら「印ではない」（削除を走らせない）が、**kv の読み取りが例外**の時は「無い」ではなく「分からない」で、データを使わせない（§5-3）。

### 7-4. 適用の順と失敗の時

| 順 | 何を | 失敗した時 |
|---|---|---|
| 1 | SQLite の移行（`onInit` → `migrateDatabase`。v7 → v8） | トランザクションが戻り、版は 7 のまま・列は増えない。例外は今の `onInit` の扱いのまま（アプリは DB を使えない）。次の起動でもう一度試す。**既存の行は読み書きしていないので失われない** |
| 1.5 | 旅行の色の割り当て（移行の後・`assignTripColorsOnStartup`。`color` が NULL の行だけを 1 文の UPDATE で。列が無ければ何もしない） | 起動は止めない（`console.warn`）。色は仮の色で出て、次の起動でもう一度 |
| 2 | kv の読み込み（既定の基準通貨・為替の設定とスナップショット） | 「無い」として扱う（§7-3）。通信は同意が無いので起きない |
| 3 | Pro+：`proplus_delete_pending_v1` があれば PX-06 の残り（§5-3）→ 読み込みと v1 → v2（§5-3） | `blocked` なら Pro+ の書き込みと、掃除・通知の予約・射影の中身の書き出しを止め（§5-3 の表・INV-23）、画面に「データを読み込めませんでした」。v1・v2 のファイルは触らない |
| 4 | 添付の掃除・予約の差分（§5-4）・射影の書き出し（§5-5）は **3 が `ok` の時だけ**。為替の自動の契機（§4-9） | どれも派生の処理。失敗しても次の契機でやり直す。データの正本を書かない |

**版 8 でも18列を確かめる（W-04 の独立検品 N-2）**：`withTransactionAsync` は排他ではなく（BEGIN → 処理 → COMMIT。同じ接続の別の処理の BEGIN の失敗の後始末の ROLLBACK が、自分の transaction を途中で消し得る）、移行を1つにまとめ（同じ `db` の呼び出しは1本）・版を書く前後に列を確かめても、別の `db` の移行が3つ以上重なる・他の処理の BEGIN→ROLLBACK が挟まる・版を書いた直後にプロセスが落ちる、の組み合わせで「**版 8 なのに18列が欠けた** DB」が残り得る（独立検品の探索：移行3本で 1/6,000、他の処理の BEGIN→ROLLBACK を2回挟んで 3/6,000。版が 8 になった DB は次の起動で `currentVersion < 8` が偽になり、列を二度と足せない）。そこで**版 8 を「列が揃っている証拠」と信じない**：守りが開いている時は `currentVersion <= 8` で入り、版 8 の時は `PRAGMA table_info` で18列を確かめ、**揃っていれば何も書かず**（読み取りだけ）、欠けていれば `addColumnIfMissing` と同じ手順で足し直す（版は 8 のまま）。版 9 以上は今までどおり何もしない（新しい Build が作った DB に触れない）。**起動のたびに読み取りが2つ増える**（`PRAGMA table_info(trips)`・`PRAGMA table_info(conversion_history)`。書く文は0）。守りが閉じている時は今までどおり版を読むだけ。テスト：`schema-migration-v8-interleave.test.mjs`（乱数の順・生の文の注入と落ちる点の全部・欠けた列の全部分集合16384通り）。

1 と 3 は独立（別の保存先）。1 が失敗しても 3 は動く（Pro+ は記録の DB に依らない。ただし場所の紐付けの整え〈`reconcileWithRecords`〉は 1 の成功の後だけ）。

### 7-5. 戻せないもの（明記）

1. **v8 の列は消さない**（SQLite の `DROP COLUMN` を使わない。戻す移行を作らない）。前の Build へ戻すと、版 8 の DB を v7 の Build が開く：`currentVersion < N` がどれも偽で移行は走らず、`SELECT *` の余分な列は使われない。旧 Build の INSERT・UPDATE は v8 の列を名前で書かないので、`rate_mode` と自動の値の組は旧 Build では変わらない
   - **旧 Build での見え方（指摘19）**：自動の旅行は `manual_rate`（自動の行では 0：INV-21）を読むので「レート未設定」に見え、記録を保存できない（`index.tsx:309-311`）。旅行の編集も、レートを入れないと保存できない（`trip-edit.tsx:106`）。そこで利用者がレートを入れると `manual_rate` に入る
   - **新 Build に戻した時**：その値は R3 で「手動」として使われ、バナーで「自動に戻す」「手動のまま使う」を選べる（§4-2-3）。旧 Build で L・H を変えていても、組の違う自動の値は R4 で使われない（INV-22）。全部の組み合わせは §7-7。旧 Build で保存した記録は出所の4列が NULL（今の表示のまま）
2. **33通貨のどれかで作った旅行・記録は、前の Build で開くと落ち得る**（`base_currency` は読む時に正規化されず、表に無い通貨で `CURRENCIES[code].decimals` を読む：`money-core.ts:22-24`。基準通貨は 'JPY' と読まれ、記録の額を円として表示する：gx05 §9 と同じ危険）。**Build は前へ進めるだけ**（gx05 §9）。TestFlight で古い Build を配らない
3. **JSON v2 は v1 へ戻せない**（v1 は移行の時点のまま残るが、その後の変更は v2 にだけある）
4. 公開した通貨の桁・記号を変えられない（INV-06）

### 7-6. 移行のテスト（`openExpoSqliteCompat` で古い版の DB を開く）

| テスト | 作り方 | 判定 |
|---|---|---|
| M-1 v7 → v8 | `migrateDatabase` で v7 まで作る → 手動・国内・円以外の基準通貨の旅行（生の UPDATE）・記録（`category`・`memo`・`image_uri` あり）を入れる → 全表の `SELECT *` を取る → v8 の関数だけを走らせる | 版が 8・**§7-1 の18列**がある・既存の列の値が全行で同じ（`deepEqual`）・新しい18列は全行 NULL |
| M-2 v2・v3 → v8 | 版 2・版 3 の表の定義（今の `schema.ts` の v1〜v3 の文）で DB を作り行を入れる → `migrateDatabase` | M-1 と同じ判定に加え、v3 の旅行の作り直しの後の値が今のテスト（`schema-migration-core.test.mjs`）の期待と同じ |
| M-3 二度目 | v8 の DB で `migrateDatabase` をもう一度 | 何も変わらない・例外なし |
| M-4 途中の失敗 | 6番目の `ALTER` で投げる DB の包み（`runAsync` を差し替える）で v7 → v8。互換層の `withTransactionAsync` は `BEGIN`・`COMMIT`・失敗で `ROLLBACK` を出す（`tools/store-assets/engine/fixtures/expo-sqlite-node.mjs:22-24`）ので、互換層を変えずに試せる | 例外が出る・版は 7・新しい列は1つも無い（トランザクションが戻る）・既存の値が同じ。包みを外してもう一度 → 成功 |
| M-5 一部の列が既にある v7 | v7 に `rate_mode` だけ手で足す → `migrateDatabase` | 成功・版 8・`rate_mode` の既存の値が同じ |
| M-6 静的 | `migrateToV8`・`V8_COLUMNS` の文字列 | `UPDATE`・`DELETE`・`DROP`・`RENAME`・`NOT NULL`・`DEFAULT`・`CHECK`・`REFERENCES` を含まない |
| M-7 旧 Build の書き込みの後（指摘1・19） | v8 の DB に、新 Build の関数で自動の旅行（S0：§7-7）を作る → §7-7 の各行の旧 Build の操作を、**HEAD `489c7c6` の `updateTrip`（`trips.ts:61-75`：渡された列をそのまま SET）と同じ SQL**・旧 C2（gx05 §11 の SQL）・旧 `insertTrip`（`trips.ts:46-58`）で流す → 新 Build の `getTripById` → `resolveTripRate` → 新しい記録の保存（`insertHistory`） | 各行が §7-7 の「新 Build の読み方」「使うレート」と一致。**組の違う自動の値で `rate_source='auto'` の記録が1件もできない**。`rate_mode` と自動の値の組の6列が旧 Build の操作の前後で同じ |
| M-9 H-X18 の非破壊の確認 | 版 7 の実ファイルの DB（WAL・閉じて開き直す）と、版 8 の11列の DB（開発用の端末）へ `migrateDatabase(db, { allowV8: true })`（`schema-migration-v8-hx18.test.mjs`） | 既存の全列が全行で値・`typeof`・`quote` まで同じ（為替のスナップショットの列・金額・`created_at` を含む）・新しい列は全行 NULL・流れた文に行を書く文が無い（ALTER と版だけ）・2回目は何も書かない・表の差がちょうど足した列・予算の合計・端末の時刻帯ごとの日付と時刻・CSV が移行の前後で同じ |
| M-8 列の一覧の固定 | v8 の DB で `PRAGMA table_info(trips)`・`PRAGMA table_info(conversion_history)` | v7 より増えた列が §7-1 の表の18列と名前・型が同じで、`notnull = 0`・`dflt_value IS NULL`。`V8_COLUMNS` の18文と1対1 |
| J-1 v1 → v2 | v1 の本体だけ・`.tmp` だけ・`.bak` だけ・壊れた v1・版 3 の v1 | 期待の `LoadResult`。v1 のファイルのバイト列が前後で同じ |
| J-2 v2 の優先 | v1 と v2 の両方（中身が違う）・壊れた v2 と正しい v1・**v2 の本体が無く `.bak` が壊れている＋正しい v1** | v2 を使う／`blocked`（v1 へ戻らない。§5-3 の表の 2・6） |
| J-3 保存の失敗 | v2 の保存で投げる → 次の読み込み | v1 から同じ状態が移行される |
| J-4 v2 の最初の保存の途中（指摘9） | v2 の本体なし・壊れた v2 の `.tmp`・`.bak` なし・正しい v1／同じで `.tmp` の版が新しい | v1 から移行される（§5-3 の表の 7）／`blocked`（表の 4） |
| J-5 v1 の検査との往復（指摘13） | v1 の検査（`parseProPlusState`）を通る状態（今のテストの見本＋欄の余分・任意の欄の欠け・空の配列を乱数で作ったもの） | `migrateV1toV2` → `JSON.stringify` → v2 の検査が必ず `ok`・3配列が `deepEqual` |
| J-6 `blocked`・`empty` の時に止まる（指摘2） | `attachments/` にファイル（24時間より前）を置き、読み込みを `blocked`（3つの理由）・`empty`・読み込み中にして、掃除・通知の予約・射影の書き出しを流す | ファイルが1つも減らない・予約が増えも減りもしない（アクセスが `full` でない時の全部の取り消しだけは起きる）・射影が書かれない（`locked` を除く）。`ok` の時だけ、生きている添付に無い古いファイルが消える |
| J-7 PX-06 の途中で落ちる（指摘10） | v1・v2（本体・`.tmp`・`.bak`）・添付・kv を置き、§5-3 の手順 1〜7 のそれぞれの後で落とす（以後の手順を実行しない）→ 次の起動（削除の残り → 読み込み） | どの点で落ちても、次の起動の読み込みが `empty` で、全ファイル・kv のキーが無い。v1 からの移行し直し・`.tmp`／`.bak` からの復旧でデータが戻らない |

JSON のテストは `proplus-storage` のファイルの操作を差し替えられる形（`FileSystem` の関数を引数で受ける純粋な層）にして `node --test` で行う（今の `proplus-store-core.test.mjs` の方式に合わせる）。

### 7-7. 旧 Build が書き得る状態と、新 Build の読み方（第2版で追加・指摘1・19）

前提（事実）：
- 旧 Build（v8 の列を知らない Build）の INSERT・UPDATE は v8 の列を名前で書かない（`insertTrip`〈`trips.ts:46-58`〉は列を指定し、`updateTrip`〈`:61-75`〉は渡された列だけを SET）。**したがって旧 Build は `rate_mode` と自動の値の組（6列）を変えない。変え得るのは L（`base_currency`）・H（`target_currency`。C2 のある旧 Build だけ）・`manual_rate` と、レートに関わらない列**
- 旧 Build の旅行の編集は、国内でなければレート >0 が要る（`trip-edit.tsx:106`）。国内なら `manual_rate` に 0 を送る（`:144`）。自動の行では `manual_rate` が 0 なので欄が空になり、**名前・予算だけの変更もレートを入れないと保存できない**
- 旧 Build のホームは、国内でなければレート >0 が要る（`index.tsx:309-311`）。自動の行（`manual_rate=0`）では記録を保存できない
- 旧 Build の種類：**旧a**＝GX-06 の前（国内の判定が `currency === 'JPY'`。`target_currency` を使わない）／**旧b**＝HEAD `489c7c6` 相当（国内の判定が `currency === homeCurrency`：`trip-edit.tsx:98`）／**旧c**＝W-05 まで入った v7 の Build（旧b ＋ C2 で H を変えられる。記録0件の時）

出発点 S0（新 Build が書いた自動の旅行）：L＝L0・H＝H0（L0≠H0）・`rate_mode='auto'`・`manual_rate=0`・組＝(A, L0, H0, 日付, 出所, 取得日時)。

| # | 旧 Build の操作 | 旧の種類 | 結果の行（L・H・`manual_rate`・`rate_mode`・組の L/H） | 新 Build の読み方 | 使うレート |
|---|---|---|---|---|---|
| O-1 | 何もしない・アーカイブ・戻す・使用中にする・終える | 全部 | L0・H0・0・auto・(L0,H0) | R5 | A（組が同じなので単位が正しい） |
| O-2 | 旅行の編集：L はそのまま、レート X（>0）で保存 | 全部 | L0・H0・X・auto・(L0,H0) | R3 | X（手動。バナーで選ぶ） |
| O-3 | 旅行の編集：L を L1（≠H0）に変え、レート X で保存 | 全部 | L1・H0・X・auto・(L0,H0) | R3 | X（組の違う A は使わない） |
| O-4 | 旅行の編集：L を H0 に変える（国内） | 旧b・旧c（0 を送る） | H0・H0・0・auto・(L0,H0) | R1 | 国内（保存の関数が 1） |
| O-5 | 同上（H0≠'JPY' の旅行） | 旧a（L＝H0 を国内と見ないので X>0 が要る） | H0・H0・X・auto・(L0,H0) | R1 | 国内 |
| O-6 | L を 'JPY' に変える（H0≠'JPY' の旅行） | 旧a（'JPY' を国内と見て 0 を送る） | JPY・H0・0・auto・(L0,H0) | R4（組 ≠ (JPY,H0)） | 0（再取得か手動） |
| O-7 | レートの設定（`rate-setup`）で X を保存 | 全部 | L0・H0・X・auto・(L0,H0) | R3 | X |
| O-8 | C2 で H を H1（≠L0）に変え、レート m>0 | 旧c | L0・H1・m・auto・(L0,H0) | R3 | m |
| O-9 | C2 で H を H1（≠L0）に変え、`manual_rate` が 0 のまま | 旧c（C2 の画面が 0 を許す場合） | L0・H1・0・auto・(L0,H0) | **R4（組 ≠ (L0,H1)）** | 0（A は H0 の単位なので使わない） |
| O-10 | C2 で H を L0 に変える（国内） | 旧c | L0・L0・0・auto・(L0,H0) | R1 | 国内 |
| O-11 | O-9 の後に C2 で H を H0 に戻す（`manual_rate` は 0） | 旧c | L0・H0・0・auto・(L0,H0) | R5 | A（組が再び同じ＝単位が正しい） |
| O-12 | O-3 の後に L を L0 に戻し、レート Y で保存 | 全部 | L0・H0・Y・auto・(L0,H0) | R3 | Y |
| O-13 | 新しい旅行を作る | 全部 | L・H・X（国内は 0）・NULL・NULL | R2／R1 | X／国内 |
| O-14 | 記録を保存する（S0 のまま） | 全部 | **ホームは保存できない**（`index.tsx:309-311`）。**旧 Build の換算タブは、S0 でも予備のレート（`exchange_rates`）があれば保存できる**（`rate_used` はその予備の値）。「保存できない」はホームだけ。新 Build は自動の旅行（R4・R5 で 0）では予備に落とさず、換算タブも保存できない（§4-2-4） | — | — |
| O-15 | 記録を保存する（O-2・O-3・O-7・O-8 の後） | 全部 | 記録：`rate_used`＝X（または m）・出所の4列 NULL | 記録の詳細は今の表示（出所なし） | 記録の保存値（新 Build は書き換えない：INV-01） |
| O-16 | 新 Build で手動にした旅行（`rate_mode='manual'`・組 NULL）を旧 Build で編集 | 全部 | L・H・X・manual・NULL | R1／R2 | 国内／X |
| O-17 | 新 Build で L を変えて組が NULL の自動の旅行（`changeAutoTripLocalCurrency` で値なし）を旧 Build で編集 | 全部 | L・H・X・auto・NULL | R3（X>0）／R1（国内） | X／国内 |
| O-18 | 旅行・記録を消す・全データ削除 | 全部 | 行が無い | — | — |

まとめ：旧 Build の後の行は、(L・H・`manual_rate`) だけが変わり、`rate_mode` と組は S0 のまま。新 Build の読み方は R1（L＝H）→ R2（手動）→ R3（`manual_rate` > 0）→ R4（組 ≠ (L・H)）→ R5 の順で決まり、**どの行でも A が (L0・H0) 以外の組の単位で使われない**（INV-22）。テストは T-FX-9（純粋関数・表の全行と乱数の行）と M-7（SQL の実行・旧 Build と同じ SQL）。

限界：旧 Build が v8 の列を書かないことは「旧 Build の SQL が列を名前で書く」ことに依る。HEAD の `insertTrip`・`updateTrip`・C2 の SQL はそうなっている（上の行）。`src/` を `INSERT OR REPLACE`・`REPLACE INTO`・`INTO trips` で grep すると、`trips.ts:51`（列を指定した INSERT）と `schema.ts:87`（v3 の移行の中の `INSERT OR IGNORE`。版 8 の DB では走らない）だけ。HEAD より古い Build のコードは見ていない（gx05 の時点のコードも同じ形と見ているが、本書では開き直していない）。

## 8. 実装の分け方

画面の置き場は `design/ux01-information-architecture-2026-12.md`（N09：為替の設定と状態・N10：基準通貨の選択・E25：新しい旅行の通貨・P8）に従う。本書はデータと規則だけを決める。

### 8-1. 単位（branch・触るファイル・辞書のキーの名前空間・合格の線・審査）

辞書の名前空間は単位ごとに分け、他の単位の名前空間に足さない。辞書のファイル（`src/i18n/dict/` の13言語＝`de en es fr id it ja ko pt th vi zh-Hans zh-Hant`）は全単位が触るので、**W-01 が13ファイルに名前空間ごとの区切りのコメント（`// --- fx ---` など）を先に置き、各単位は自分の区切りの下にだけ足す**（差分の塊が離れて衝突しない）。`src/i18n/ja-literals-baseline.json` は増やさない（INV-20）。減らす変更は最後に入る単位が取り込み直す。

**branch の列**：「今」＝`feat/i18n-multicurrency`。「v8」＝今の branch から切る別の branch（名前の案 `feat/fx-db-v8`。§8-3・§9-2 HX-1）。v8 の列（§7-1）を使う単位は v8 の branch だけで作る。

| 単位 | branch | 中身 | 主に触るファイル | 辞書の名前空間 | 合格の線（自動テストで判定） | 審査 |
|---|---|---|---|---|---|---|
| **W-01**（共通・最初） | 今 | 通貨の表の土台（§2-3）：`CURRENCY_TABLE` から導く `CurrencyCode`・`isCurrencyCode`・`currencyOf`・`placement`・`isoMinorUnits`・`rateExampleJpy`。**通貨は7つのまま**。`FLAG_IMAGES` などの Partial 化と代わりの表示（§2-4）・カレンダーの写しの削除・`history-home-currency.test.mjs:202` の 'CNY' の置き換え（§2-8-4）・`money-core` の d=3 の性質テスト・辞書の区切りのコメント | `constants/currencies.ts`・`constants/flags.ts`・`components/domain/CurrencyFlagImage.tsx`・`app/(tabs)/calendar/index.tsx`・`config/ocr-languages.ts`・`config/translation-languages.ts`・`utils/money-core.test.mjs`・`db/queries/history-home-currency.test.mjs`・辞書13ファイル（コメントだけ） | なし | tsc・`npm test` が通る／§2-8 の 1・2・4 が通る（既存7通貨の書式の出力が前と同じ）／記号の一意のテスト | 独立検品 |
| **W-02**（W-01 の後） | 今 | OCR の門（§2-7）：`ocrPriceReadingEnabled` を `extract-prices.ts` に置き、`extractPriceReadings`（`:238`）の入口で判定。メインカメラの案内の文 | `utils/extract-prices.ts`・`utils/extract-prices*.test.mjs`・`app/(tabs)/index.tsx`（案内だけ） | `camera.ocrUnsupported.*` | 7通貨だけ true／偽の通貨で `extractPriceCandidates`（`:343`）・`extractConfidentPriceCandidates`（`:351`）が空の配列／`extract-prices` の既存テストが全部通る／静的：§2-7 の6ファイル・7か所が価格の解析を `extract-prices` の2つの関数の経由でだけ呼ぶ | 独立検品 |
| **W-03**（W-01・W-02 の後） | 今 | 26通貨を表に足す（§2-1・並びは §2-3）・通貨名の辞書（26×13）・`currency.name.JPY` を素の名前に・`currency.label.domestic`・`getCurrencyLabel`（`item-detail.tsx:221` も）・通貨の選択（よく使う通貨＋検索。`currency_recent_v1`）・記号と数をつなぐ所を書式の関数へ（§2-5 の6か所）・`currencies.ts:64-76` の注記・§2-8-5 のテストの直し | `constants/currencies.ts`・`app/trip-create.tsx`・`app/trip-edit.tsx`・`app/currency-select.tsx`・`app/(tabs)/history/item-detail.tsx`・`app/(tabs)/calendar/index.tsx`・`app/rate-setup.tsx`・`app/(tabs)/index.tsx`・`index.web.tsx`・`utils/format.ts`・§2-8-5 のテスト・辞書13ファイル | `currency.*` | 33通貨の全辞書キー（GX-03 の検査）／**H='JPY' の JPY の表示が13言語で前と同じ文字列**（§2-6）／§2-8 の 2 を33通貨へ広げて丸めと書式の性質テスト／`CURRENCY_CODES` の先頭7つが前の順（INV-06）／§2-5 の静的テスト | 独立検品 |
| **W-04**（v8 の branch の最初） | **v8** | SQLite v8（§7-1 の18列・`V8_COLUMNS`）と移行のテスト M-1〜M-6・M-8 | `db/schema.ts`・`db/schema-migration-*.test.mjs`・`db/queries/trips.ts`（`TripRow` の型だけ） | なし | M-1〜M-6・M-8 が通る | **db-guardian**・独立検品 |
| **W-05**（W-01・W-03 の後） | 今 | GX-06 の残り：C4（作成の4経路で `target_currency`）・C2（記録0件の時だけの1文。**v8 の列は SET しない**）・SF4（保存の直前の読み直し）・`updateTrip`・Web の `editTrip` の**列名の許可リスト**（`rate_mode`・`target_currency`・6列を入れない：§3-3）・既定の基準通貨（§3-1：`home_currency_v1`・`resolveDefaultHome`・`DeviceLocale.currencyCode`）・N10 の画面・`trip-create.tsx` の円の前提（§3-5） | `db/queries/trips.ts`・`hooks/use-trips.native.ts`・`hooks/use-trips.ts`・`hooks/use-history.ts`・`hooks/use-history.web.ts`・`i18n/device-locale-core.ts`・`lib/home-currency-default*.ts`（新規）・`app/trip-create.tsx`・設定の画面 | `homeCurrency.*` | gx05 §14-3 のテストの一覧／`resolveDefaultHome` の全組（保存あり・既存の利用者・端末の通貨が表にある／無い・Web の null）／許可リストに無い列（`rate_mode`・`target_currency`・`auto_rate` など）を渡すと投げ、SET 句に入らない | **db-guardian**・独立検品 |
| **W-06**（いつでも・並行可） | 今 | 為替の純粋な core（§4-2-1・§4-2-3・§4-7・§4-8・§4-9）と `config/fx.ts`。`resolveTripRate` は自前の入力の型（`TripRateInput`）で書き、`TripRow` を広げない | `lib/fx/fx-snapshot-core.ts`・`fx-staleness-core.ts`・`fx-schedule-core.ts`・`trip-rate-core.ts`・`config/fx.ts`（全部新規） | なし | 境目の値（36時間・5日・7日・14日・30%）／`pairFromSnapshot` の性質（同じスナップショットだけ・組が戻り値に入る・`crossRate(L,H) × crossRate(H,L) ≈ 1`）／`shouldFetch` の全契機 × プラン × 同意 × 設定で、無料版・未同意は常に偽（INV-09）／未来の取得日時・レート日付が `fresh` にならない（幅の前後・時計を戻した 1日・30日・365日）／USD の規則・値の範囲・模擬の出所（`allowMock`）／`resolveTripRate` の R1〜R5 の全行と T-FX-9（§7-7 の表・乱数の行）／`rate_mode≠'auto'` または国内なら `rate` は必ず `manual_rate ?? 0` | 独立検品 |
| **W-07**（W-04 の後。v8 の branch に W-05・W-06 を取り込んでから） | **v8** | 保存の出所（§4-2-4）：`insertHistory` の `provenance`（4列）・保存の4つの値の関数（`resolved` を受け取る・`typeof rate === 'number' && Number.isFinite(rate) && rate > 0` でなければ〈`NaN`・文字列を含む〉`null`）・`fallbackRateForResolved`・`addEntry`・3つの画面の `resolved` への置き換え（`index.tsx:913` の読み直しを含む）・`.manual_rate` の読み手の置き換え（§4-2-3）と許可リストの静的テスト・自動の値の表示（`source: 'auto'`）・記録の詳細の表示・**Web の記録の読み込み2か所**（`use-history.web.ts:26-50`・`use-all-history.web.ts:19-42`） | `db/queries/history.ts`（`insertHistory` だけ）・`utils/save-values-core.ts`・`utils/format.ts`（`source` の引数）・`hooks/use-history.ts`・`hooks/use-history.web.ts`・**`hooks/use-all-history.web.ts`**・`app/(tabs)/index.tsx`・`converter.tsx`・`index.web.tsx`・§4-2-3 の一覧の画面 | `record.rateSource.*` | 既存の `save-values-core.test.mjs` がそのまま通る（手動・H='JPY' で4つの値が同じ）／T-FX-1・T-FX-6・T-FX-7（記録の4欄）／保存の4つの値の関数は、国内でなく `typeof rate === 'number' && Number.isFinite(rate) && rate > 0` でなければ（`NaN`・文字列・`Infinity`・0 以下）`null`（INV-12）／`resolved.basis.local` を保存の関数へ渡す所は `isCurrencyCode` で判定する（§4-2-1）／新しい記録に出所が入り、v8 より前の行は NULL のまま／`.manual_rate` の許可リストのテスト／`source` 省略の書式の出力が前と同じ | **db-guardian**・独立検品 |
| **W-08**（W-04 の後。W-07 と並行可） | **v8** | 旅行の自動の値を書く関数（§4-3）・`updateTrip`・Web の `editTrip` の**自動の行の拒否**（§3-3）・C2 の SET の拡張・`insertTrip` の自動・**Web の旅行の読み込み2か所**（`use-trips.ts:17-38`・`use-all-history.web.ts:44-64`）・hooks の書いた後の読み直し（§4-3） | `db/queries/trip-auto-rate.ts`（新規）・`db/queries/trips.ts`・`hooks/use-trips.native.ts`・`hooks/use-trips.ts`・`hooks/use-all-history.web.ts`（旅行の読み込みだけ） | なし | T-FX-2〜T-FX-5・T-FX-7（旅行の7欄）・T-FX-8・M-7／C2 の1文で6列が新しい組の値になり、記録が1件でもあれば何も変わらない | **db-guardian**・独立検品 |
| **W-09**（W-06・W-08 の後） | **v8** | `FxSource`（中継・直接・模擬）・`fx-storage`・`fx-service`（書いた旅行の id を返す）・`fx-store`・`use-fx*`（`AppState`・書いた後の `getTripById` → `setActiveTrip`） | `lib/fx/fx-source*.ts`・`fx-storage.ts`・`fx-service.ts`・`stores/fx-store.ts`・`hooks/use-fx*.ts`・`app/_layout.tsx`（1行） | なし | 模擬の `fetch` で：200・503・タイムアウト・壊れた JSON・形の違い・急変／失敗の後の間隔／同時の契機が1本になる／INV-09・INV-10 の静的テスト（§4-11 の1〜3）／T-FX-3 を `fx-service` の経由で／定期の更新の後に store の使用中の旅行が新しい値になる。**【W-07 検品の注意】**①`staleConfirmed` は `useResolvedTripRate` の `useMemo` の中で読まず、**第2引数で渡す**（今は未接続で false）②**アプリが前面に戻った時に `now` を進める**（今の `useResolvedTripRate`・`useRateNow` は1分ごとの interval だけなので、背景から戻った直後は最大60秒、古い `now` の `resolved` で保存できる＝7日を越えた値を確認なしで保存し得る。**W-09 で必ず入れる**。試験は `use-resolved-trip-rate-w07.test.mjs` の偽の実行系に前面復帰を足す）③`fallbackRateForResolved` を外さない（換算タブ・Web のホームの予備は手動の旅行だけ） | **db-guardian**（`setTripAutoRate` を呼ぶ配線）・独立検品 |
| **W-10**（W-07・W-09 の後） | **v8** | 為替の画面（N09・作成時の取得・再取得・出所の行・同意・設定・7日超の確認・急変の確認・手動↔自動の切り替え・R3 のバナー）と、**自動の旅行の編集の画面**（§4-2-3：`trip-edit.tsx` のレートの欄・`canSave`・送る列・L の変更、`rate-setup.tsx` の自動の表示と手動への切り替え） | `app/trip-create.tsx`・**`app/trip-edit.tsx`**・**`app/rate-setup.tsx`**・設定の画面・`components/fx/*`（新規） | `fx.*` | 画面の状態の純粋関数（状態 → 表示する文と押せるボタン）の全組／自動の旅行で名前だけの変更が保存でき、送る列に `manual_rate`・`base_currency` が無い／`ja-literals` が増えない。**【W-07 検品の注意】**①保存の関数が null を返す時（壊れた値で保存できない）の文言と入口を分ける（今は既存の `saveFailed` の文）②**自動の旅行の表示を画面単位で確かめる試験を足す**（旅行の一覧・切り替えシート・設定・旅行作成・レート設定・記録の詳細。W-07 の許可リストの検出器は間接の読み取りや「方式を消した行」を渡す書き換えを見つけられない：`manual-rate-readers-w07.test.mjs` の冒頭）③`fallbackRateForResolved` を外さない | **db-guardian**（切り替えの関数を呼ぶ配線）・独立検品。実機（UA の見出し・前面復帰）は Human |
| **W-11**（中継の repo。W-06 の契約が決まれば並行可） | 中継の repo | `GET /v1/fx/latest`（§4-6）。本番の deploy は H-P12（Human） | 中継 `src/api/gateway.mjs` の経路・`src/fx/*`（新規）・テスト | なし | 模擬の出所で：正常・出所の失敗で最後の成功を `stale` で返す・一度も取れていない時の 503・`next_update_after` の前は出所を呼ばない・`providers` を返さない・地域の 451 を掛けない | 独立検品 |
| **W-12**（いつでも・並行可） | 今 | Pro+ 版 2 の core（§5-2）：型・版 2 の検査（v1 の3配列は v1 と同じ強さ）・`migrateV1toV2`・`hasAnyProPlusData` の拡張・メモ・リスト・リマインダー・添付の操作（論理削除）・`sortKey`・`planNotifications`（`loadStatus` を受け取る）・`buildWidgetSnapshot`・`applyWatchOps`（操作4種類・欄ごとの時刻の規則：§5-5）・`searchProPlus`・`proplus-permissions-core`（§6）。**v1 の読み書きの関数は W-13 まで今のまま残す**（途中の状態で今の保存を壊さない） | `lib/proplus/proplus-store-core.ts`・`lib/proplus/*-core.ts`（新規）・`config/proplus-limits.ts`（新規） | `proplus.notes.*`・`proplus.lists.*`・`proplus.reminders.*`・`proplus.attachments.*`（検証の文だけ） | INV-14・INV-16・INV-18・INV-19・INV-23（純粋関数の側）のテスト／§6-2 の全セル／§5-5 の競合の規則のテスト①〜⑥／移行で v1 の値が変わらない／J-5 | 独立検品 |
| **W-13**（W-12 の後） | 今 | Pro+ 版 2 の保存（§5-3）：読み込みの順（表の1〜7）・v2 の3段の保存・Web の localStorage・添付のファイルの手順・掃除（`ok` の時だけ）・PX-06（順と途中の印）・store の `access`・`loadStatus`・入口の検査（§6-3） | `lib/proplus/proplus-storage.ts`（＋`.web.ts` 新規）・`stores/proplus-store.ts`・`hooks/use-proplus.ts`・`app/_layout.tsx`（1行）・`lib/proplus/attachment-files.ts`（新規）・設定の「Pro+ のデータを削除」 | `proplus.dataDelete.*`・`proplus.error.readOnly` | J-1〜J-4・J-6・J-7／§6-3 の store のテスト（INV-24）／添付の追加の途中の失敗でファイルが残らない・削除で JSON の保存が失敗したらファイルが残る（INV-17）／PX-06 で旅行・記録・写真が残る／**保存の直前に `assertSerializableV2` を通す・返されたパスを消す前に `proplus/attachments/` の下に収まるか確かめる・版 1 の削除を `liftV1Op` に渡さない（版 2 の削除だけ）・掃除の一覧は `attachments/` の下だけ**（§5-3「W-13 が守ること」）／`canDrainWatchOps` が真の時だけ Watch の操作を取り込む | 独立検品（データ保護・PP-20） |
| **W-14**（W-13 の後） | 今 | PP-04 メモの画面 | `app/proplus/notes*.tsx`（新規） | `proplus.notes.*` | 画面の状態の純粋関数のテスト／`read_only` で編集の操作が出ない | 独立検品 |
| **W-15**（W-13 の後・W-14 と並行可） | 今 | PP-05・PP-06 のリストの画面・前の旅行から写す・「記録として保存」の導線 | `app/proplus/lists*.tsx`（新規） | `proplus.lists.*` | INV-16／導線が保存の画面を開くだけで記録を作らない | 独立検品 |
| **W-16a**（W-13 の後） | 今 | PP-03 リマインダーのデータと画面（通知なし） | `app/proplus/reminders*.tsx`（新規） | `proplus.reminders.*` | 相対・絶対の鳴る時刻（夏時間の境目を含む） | 独立検品 |
| **W-16b**（W-16a と Build の後） | 今 | 通知の予約（`expo-notifications`） | `lib/proplus/notification-scheduler.ts`（新規） | なし | 模擬の Notifications で差分だけを予約・取り消し／アクセスが `full` でない時に全部取り消す／`ok` でない時は差分を取らない（J-6） | 独立検品。実機は Human |
| **W-17**（W-13 の後。PDF・ファイルは Build の後） | 今 | PP-07 添付の画面（画像は `expo-image-picker`・URL。PDF・ファイルは `expo-document-picker` が入ってから） | `app/proplus/attachments*.tsx`（新規）・`components/proplus/*` | `proplus.attachments.*` | 上限（§5-7）の判定の全境目／INV-17 | 独立検品 |
| **W-18**（W-12・W-13 の後） | 今 | PP-08 横断検索の画面・`searchHistoryMemo`（既存の `memo` の列を読むだけ。v8 の列を使わない） | `app/proplus/search.tsx`（新規）・`db/queries/history-search.ts`（新規・読み取りだけ） | `proplus.search.*` | NFKC・`%`・`_` の逃がし／`read_only` で検索できる・`upsell` で出ない | 独立検品（読み取りだけなので db-guardian は不要） |
| **W-19**（W-12 の後。ネイティブは H-X04 の後） | 今（JS の側） | ウィジェットの射影の書き出し・Watch の操作の受け取り（JS の側）。ネイティブの target は H-X04 の後。**射影の型の広げ（AW-01）と橋渡しの細部（AW-04：App Group の `ops/`・`drainOps`・契機）は pp12-16 §7 の単位が W-12・W-19 の上に足す** | `lib/proplus/widget-bridge.ts`（新規） | `proplus.widget.*`・`proplus.watch.*` | INV-19・INV-23（`ok` でない時に中身を書かない）／射影の形のテスト | 独立検品。実機は Human |
| **W-20**（W-02・W-03 の後・通貨ごと） | 今 | GX-19：通貨ごとの値札の解析（1通貨ずつ。見本の文字列のテストを置いてから `ocrPriceReadingEnabled` を true） | `utils/extract-prices.ts`・`lib/live-text-core.ts` | `camera.*`（必要な時だけ） | 通貨ごとの見本（`Rp25.000`→25000・`25.000₫`→25000・`CN¥` と `元` の CNY など）／既存7通貨のテストが全部通る | 独立検品 |

v8 の列を使わない単位（今の branch）：W-01・W-02・W-03・W-05・W-06・W-12・W-13・W-14・W-15・W-16a・W-16b・W-17・W-18・W-19・W-20。v8 の列を使う単位（v8 の branch）：W-04・W-07・W-08・W-09・W-10。W-11 は中継の repo で v8 に依らない。

### 8-2. 順と並行

| 単位 | branch | 前提（先に入っていること） |
|---|---|---|
| W-01・W-06・W-12 | 今 | なし（いつでも） |
| W-02 | 今 | W-01 |
| W-03 | 今 | W-01・W-02 |
| W-05 | 今 | W-01・W-03（`app/trip-create.tsx` を W-03 → W-05 の順で触る） |
| W-13 | 今 | W-12 |
| W-14・W-15・W-16a・W-17 | 今 | W-13 |
| W-18 | 今 | W-12・W-13 |
| W-16b | 今 | W-16a・Build（HX-5） |
| W-19 | 今 | W-12（ネイティブの部分は H-X04） |
| W-20 | 今 | W-02・W-03（通貨ごとに1つずつ） |
| W-04 | v8 | v8 の branch を切った後（今の branch の W-01 が入っていること） |
| W-07・W-08 | v8 | W-04、と今の branch の W-05・W-06 を v8 の branch に取り込んだ後 |
| W-09 | v8 | W-06・W-08 |
| W-10 | v8 | W-03・W-05・W-07・W-09 |
| W-11（中継） | 中継の repo | W-06（契約の型が決まっていること） |
| v8 の branch を今の branch へ merge | — | **Human の HX-1 の確認**（§9-2）と、v8 の branch の上で W-04・W-07〜W-10 の自動テスト・db-guardian・独立検品が済んでいること |

**今の branch で進める順（途中のどの状態でも、型が通り・無料版と既存の利用者の動きが変わらない順）**：

| 段 | 入れる単位 | 途中の状態で変わらないことの根拠 |
|---|---|---|
| 1 | W-01 | 通貨は7つのまま。表から型を導くだけで、書式の出力は格子比較で前と同じ（§2-8 の 2） |
| 2 | W-06・W-12（並行） | 新しいファイルだけ（W-12 は `proplus-store-core.ts` に版 2 の関数を**足す**だけで、v1 の読み書きの関数を残す）。画面から呼ばれない |
| 3 | W-02 | 門は今の7通貨で全部 true（価格の解析の結果は同じ）。偽になる通貨はまだ表に無い |
| 4 | W-03 | 既存7通貨の定義・並び・H='JPY' の表示・保存の値・集計・書式は同じ（INV-06・INV-07・§2-6）。足した26通貨は門（段 3）で値札の解析が止まっている。**見た目の変化は意図したもの**：通貨の選び方（7つのボタン → よく使う通貨＋検索）とホームの通貨チップ（順に回す → `currency-select` を開く）は全プラン・全利用者で変わる（D 決定の「33通貨を全プランで」の実現。§2-4）。公開の時期を分けたいなら、この2つの画面の変更だけを機能の旗で隠して入れる（旗の要否は UX-01 と一緒に決める） |
| 5 | W-05 | 既存の利用者の既定の基準通貨は 'JPY'（§3-1）、既存の旅行の H は 'JPY' のまま（INV-03）。C2 は記録0件の旅行だけ。許可リストは今の呼び手が渡す列を全部通す（§3-3）。**見た目の変化は意図したもの**：作成画面の基準通貨の選択・設定の「基準通貨」（N10）が全プランで出る（D1：基準通貨の選択は全プラン）。既存の利用者は既定が 'JPY' のままなので、選び直さなければ作る旅行も保存の値も今と同じ |
| 6 | W-13 → W-14・W-15・W-16a・W-17・W-18（並行）→ W-19（JS の側） | Pro+ は本番で出ない（`SHOW_PRO_PLUS = false`：`feature-flags.ts:27`）。v1 の利用者（検証用の Build）は §5-3 の表の 7 で v1 から移行し、v1 のファイルは残る |
| 7 | W-20（通貨ごと）・W-16b（Build の後） | 1通貨ずつ、見本のテストを置いてから門を開ける |

各段の合格の線：`npx tsc --noEmit`・`npm test` が通る／§2-8 の格子比較（H='JPY'・7通貨）が前と同じ／無料版の `FREE_LIMITS` のテストが通る。「変わらない」の範囲は**保存の値・集計・CSV・金額とレートの書式・上限・既存の旅行の H と L**（INV-01〜INV-07）で、画面の見た目の変化（段 4・5 の「意図したもの」）は含まない。

- 同時に走らせてよい組：{W-06・W-11・W-12} はいつでも。{W-14・W-15・W-16a・W-17・W-18} は W-13 の後に並行。v8 の branch の W-07・W-08 は並行（触るファイルが別。`trips.ts` は W-08 だけ）
- **直列にする組**：`db/queries/trips.ts` を触る W-05（今：`insertTrip`・`updateTrip`）と W-04（v8：`TripRow` の型だけ）は別の所なので前後を問わないが、W-08（v8）は W-05 を v8 の branch に取り込んだ後。`db/queries/history.ts` を触るのは W-07 だけ（W-18 は新しいファイル `history-search.ts` に置き、`history.ts` を触らない）。`hooks/use-history.ts`・`use-history.web.ts` を触る W-05（SF4）と W-07（出所）は W-05 → W-07 の順。`constants/currencies.ts` を触る W-01・W-03。`app/trip-create.tsx` を触る W-03・W-05・W-10 は W-03 → W-05 → W-10 の順
- 追加の通貨（W-03）を利用者に出す前に W-02 が入っていること（追加の通貨で値札の誤読を出さない）
- 為替の画面（W-10）を本番で出す前に HX-1・HX-2・HX-3・HX-4（§9-2）が済んでいること。それまでは `FX_SOURCE = 'mock'` の開発の Build（`development-isolated`）だけで出す

### 8-3. v8 の branch の進め方（第2版で追加）

- 切る時点：W-01 が入った後ならいつでも（W-04 は `schema.ts` と `TripRow` の型だけを触る）。名前の案 `feat/fx-db-v8`
- 今の branch が進んだら、**今 → v8 の向きにだけ**取り込む（W-05・W-06 は W-07・W-08 の前に必ず取り込む）。v8 → 今 の向きは HX-1 の後の1回だけ
- 取り込みで衝突しやすいファイル（両方の branch が触る）：`db/queries/trips.ts`（W-05 の許可リスト・W-08 の拒否）・`hooks/use-trips*.ts`・`hooks/use-history*.ts`（W-05 の SF4・W-07 の出所）・`utils/save-values-core.ts`（W-07）・`utils/format.ts`（W-03 の記号の規則・W-07 の `source` の引数）・`app/trip-create.tsx`（W-03・W-05・W-10）・`app/trip-edit.tsx`・`app/rate-setup.tsx`（W-03 の通貨の選択と記号・W-10 の自動の旅行の編集）・`app/(tabs)/index.tsx`（W-02 の案内・W-03 の記号とチップ・W-07 の `resolved`）。W-05 の許可リストと W-08 の拒否は別の関数の形（§3-3）にして、行の衝突を小さくする
- **v8 の branch のコードを動かすのは `development-isolated` の Build だけ**（Bundle ID `com.estep.travelratecamera.dev`：`app.config.js:20`。正式のアプリの DB・写真・設定に触れない：`app.config.js:8-10`）。`TABIRATE_APP_VARIANT` が無い Build は正式の Bundle ID になる（`app.config.js:89-90`・`:50`）。`eas.json` で変数を入れているのは `development-isolated` だけで、**`development`・preview・production・`testflight-proplus-qa` はどれも正式の Bundle ID**（`eas.json` を読んで確かめた）。したがって HX-1 の前は：①この4つの profile で v8 の branch を Build しない ②**変数なしの `npx expo run:ios`（正式の Bundle ID）で v8 の branch を動かさない** ③**正式の Bundle ID の開発用クライアント（`development` の profile の Build。`expo-dev-client` は `package.json:12`）に、v8 の branch の Metro から JS を読ませない**（ネイティブの Build が古くても、読んだ JS の `migrateDatabase` が版 8 にする）。`expo-updates` は依存に無い（OTA で配る経路は無い）。①〜③は HX-1 の前に正式の Bundle ID の実データの上で v8 の移行が走るのを防ぐ（§9-2 HX-1 の戻せなくなる点）
- ④ **正式の Bundle ID の開発用クライアント（`development` の profile の Build など）を、この branch の開発サーバー（`npm run start:dev-isolated` を含む）につながない**（W-04 の守りの鍵①は開発サーバーの値で決まる。鍵②〈埋め込みの Bundle ID〉が守るが、運用でもつながない）
- 推奨（任意・Human の判断なしで入れてよい守り）：上の①〜③は運用の約束なので、v8 の branch の間だけ、`migrateDatabase` の v8 の段の前に**2つの鍵が両方合う時だけ v8 へ進める**守りを置く（版 7 のまま）。鍵①＝開発サーバーが返す `Constants.expoConfig?.extra?.appVariant === 'dev-isolated'`（`extra.appVariant` は開発用のアプリの設定にだけ入る：`app.config.js:56`）。鍵②＝**Build に埋め込まれた** `ios.bundleIdentifier === 'com.estep.travelratecamera.dev'`（`ExponentConstants.manifest`。守りたい物は「どのアプリのデータ置き場か」＝ Bundle ID なので、`extra.appVariant` が入る前に作った開発専用の Build〈EAS `35223105`・commit `7b3e80b`〉でも開く）。正式の Bundle ID で誤って動いても版 8 にならず、v8 の列を使う SQL が失敗するだけ（データは変わらない）。**HX-1 の後の merge の時に外す**（外し忘れると本番で v8 にならないので、merge の検品の項目に入れる）
- ⑤ **Mac でローカルに Build する時（`expo run:ios`・`expo prebuild` など）**：危ないのは、**`ios/` を作り直さずに、`TABIRATE_APP_VARIANT=dev-isolated` を付けてネイティブを Build し直すこと（`expo run:ios`）**。`ios/` は変数なしで作られた時、Xcode のプロジェクトの Bundle ID が正式のまま残る。その上で変数を付けて Build し直すと、Build の phase が埋め込みの設定（`EXConstants.bundle/app.config`）だけを dev の値で作り直し、鍵②が開く。鍵①も `start:dev-isolated` で合うので、**正式の Bundle ID のアプリの DB が v8 になる**。（開発サーバーを動かすだけでは埋め込みの値は変わらない。変わるのは Build し直した時）。変数を変える時は、先に `ios/` を消して作り直す（`git status` で `ios/` が追跡されていないことを確かめてから）。EAS の Build は profile の env が Build 全体に入るので、この食い違いは起きない
- **W-04 で入れた（`feat/fx-db-v8` の commit：メッセージに `HX-1-GUARD` を含むもの。`git log --grep HX-1-GUARD`）**：`migrateDatabase(db, { allowV8 })` を呼び出し元が渡し、渡されない・true 以外の時は版 7 のまま何も書かない（`schema.ts` は expo の物を import しない。判定は `src/db/v8-guard-core.ts`、呼び出しは `db-provider.native.tsx`）。印は `HX-1-GUARD`。
  - **鍵は2つで、両方が合う時だけ開く**（①＝`'dev-isolated'`・②＝上の Bundle ID。完全一致だけ：大文字違い・前後の空白・正式の Bundle ID・未設定は全部閉じる）：①`Constants.expoConfig?.extra?.appVariant`（開発用クライアントでは**開発サーバーが返す manifest の値**。`expo-constants` の `Constants.ts`：expo-updates → 開発用ランチャー → 埋め込みの設定 の順）②**Build に埋め込まれた値**＝ネイティブの module `ExponentConstants` の `manifest`（Build の時に Xcode の phase〈`get-app-config-ios.sh` → `getAppConfig.js`〉が `app.config.js` から作った `EXConstants.bundle/app.config`。iOS はオブジェクト・Android は JSON の文字列。開発サーバーの値で上書きされない）の **`ios.bundleIdentifier`**（`com.estep.travelratecamera.dev`。`extra.appVariant` を埋め込む前〈`4632b6d` より前〉に作った開発専用の Build でも読める。読み方は `dev-plan-override-core.ts` の `embeddedIosBundleId` と同じ形）。①だけだと、正式の Bundle ID の開発用クライアントを `npm run start:dev-isolated` の開発サーバーにつなぐだけで①が `dev-isolated` になり、正式のアプリの DB が v8 になる。
  - 読めない・形が違う・例外・JSON が解析できない時は**全部閉じる**（版 7 のまま）。2つの値が食い違う時は、閉じるだけでなく、開発の時（`__DEV__`）だけ `console.warn` を1回出す。
  - **未確認（Node では確かめられない）**：開発専用のアプリ（`development-isolated` の Build）で守りが開くこと（②の `ExponentConstants.manifest` に `ios.bundleIdentifier` が入っていること。EAS の env が Xcode の phase の `app.config.js` の評価に渡ること）・正式の Bundle ID の開発用クライアントを `start:dev-isolated` につないでも閉じること。**v8 の列を使う単位（W-07 以降）を実機で動かす前に、Human の立ち会いで確かめる（HX-1 の一部）。確かめるまで、読めない時は閉じるので安全側**（開くべき時に閉じて、v8 の列を使う SQL が失敗するだけ。データは変わらない）。確かめる手順（開発の時だけ、版と守りの開閉を Metro のログに1行出す：`[HX-1 guard] DB の版 = …・守り = 開／閉`。画面は変えない・本番の Build には出ない）：
    1. **端末なしで**：`development-isolated` の Build の IPA を zip として開き、`Payload/<app>.app/EXConstants.bundle/app.config` の `ios.bundleIdentifier` が `.dev` で終わることを見る
    2. 開発専用の Build を `npm run start:dev-isolated` につなぐ：警告が出ず、ログに「版 = 8・守り = 開」
    3. 開発専用の Build を、変数なしの `expo start` につなぐ：警告が出て（食い違い）、版は変わらない（守り = 閉）
    4. **正式の Bundle ID の開発用クライアントは、実データのある端末につながない**。確かめるなら、実データの無い端末か simulator で `start:dev-isolated` につなぐ：警告が出て、ログに「版 = 7・守り = 閉」
  - **HX-1 の後、`feat/i18n-multicurrency` へ入れる時の検品の項目：`src` を `HX-1-GUARD` で grep して 0 件にする**（`schema.ts` の条件と `options`・`v8-guard-core.ts`・`db-provider.native.tsx` の呼び出し・`schema-migration-v8-guard.test.mjs` を外す。`schema-migration-v8.test.mjs` の `allowV8: true` の包みも外す。守りが半分だけ残ると `schema-migration-v8.test.mjs` の「守りは全部あるか全部無いか」が落ちる）。**ただし、版 8 でも18列を確かめる処理（`migrateToV8` の `fromVersion >= 8` の確認・`currentVersion <= 8` の条件・`schema-migration-v8-interleave.test.mjs`）は外さない**（§7-4：守りとは別の理由〈同じ接続の同時の移行で欠けた版 8 を直す〉で要る。外す時は `&& options?.allowV8 === true` と `options` だけ）。
  - **守りを外す時に決めること（N-7）**：①**公開する時点で `V8_COLUMNS` を変えないと決める**（公開の前なら、列を足すと既に v8 の端末にも次の起動で足されるが、公開の後は使わない。足すなら v9 の別の移行と別の Human の確認。公開の前でも列の名前や型を変えると DEV の DB に古い列が残る〈消せない〉ので DEV のアプリを入れ直す）。H-X18 の列（#12・#13）は §7-1 の表・M-8・M-9 に入れた（2026-12-05：H-X10 の「現地日時の保持に要る技術的な調整は可」の枠で Human が決めた。列を足した後の一覧が正本） ②守りを外した後は、**全部の利用者で起動のたびに `table_info` の読み取りが2つ増える**（§7-4：今は守りが開いている開発専用アプリだけ。書く文は0） ③`db-provider.native.tsx` の開発の版のログ（`[HX-1 guard] DB の版 = …`）は `ALLOW_V8` を使っているので、守りと一緒に外すか、`ALLOW_V8` を使わない形に書き直す
  - **W-07 の `hasHistoryV8Columns`（`history.ts`）は、守りを外しても消さずに残す**（移行が途中で止まった端末〈4列のどれかが欠けた DB〉でも、記録の保存が `no such column` で止まらない。確認が失敗した時も「列なし」で今までの INSERT に落ちる。HX-1-GUARD の印は付けない）。守りを外した後は、**新しい記録にだけ**記録の詳細に「レートの出所：手動」（国内の記録は行を出さない）の行が出る（**意図した表示の変化**。既存の記録は出所が NULL のままで行を出さない）。**Web は、旧い Build へ戻すと記録の4欄が読み込みで落ち、次の書き戻しで消える**（`rate_used` などの保存値は変わらない。旧い Build が書き戻した行は出所が NULL になる）
  - **W-08 の版の見分け（`HX-1-GUARD` の印つき。守りが開いたら要らない）も同時に外す**：`src/db/queries/trip-auto-rate.ts` の `hasTripV8Columns`・`assertTripV8Columns`、`src/db/queries/trips.ts` の ①`updateTrip` の `touchesTripRate(fields) && (await hasTripV8Columns(db)) ? NOT_AUTO_ROW_CLAUSE : ''`（版 7 の分岐を消して、**`base_currency`・`manual_rate` を含む時に条件を常に足す**）②`changeTripHomeCurrency` の `if (!(await hasTripV8Columns(db)))` の中（版 7 の SQL と `autoRate` の拒否を消して、`CHANGE_HOME_V8_SQL` だけにする）、`src/hooks/use-trips.native.ts` の `await assertTripV8Columns(db)` の2か所（作成の経路）。残すと、`grep HX-1-GUARD` が 0 件にならないか、守りが開いた後も版 7 の分岐が生きる。**試験の書き換え**：①`trips-w05.test.mjs` など `migrateDatabase(db)` で DB を作る試験（`newDb()`）は、守りが無くなると**版 8** の DB になる。版 7 の SQL の文字列を比べる試験（W-05 の「流れた SQL に v8 の列が無い」・`trip-auto-rate-w08.test.mjs` の「版 7 の DB：updateTrip・C2 が流す SQL は W-08 より前と文字まで同じ」）は、版 8 の条件つきの SQL に書き換えるか、版 7 の DB を `migrateDatabase` の途中の版から作る形に直す ②`allowV8: true` の包みと `trip-auto-rate-w08*.test.mjs` の `newV7()`（版 7 の DB を作る関数）を直す ③`trip-auto-rate-w08-fix.test.mjs` の「HX-1-GUARD の印」の試験は、印が 0 件になった後は「印が無いこと」に反転する。
  - **旅行の色の版の見分けも外す**：`src/db/queries/trip-color.ts` の `hasTripColorColumn`（`COLOR_READY` と、`assignMissingTripColors`・`setTripColor`・`writeNewTripColor` の列の確認）と、版 7 の色の試験（`trip-color.test.mjs` の版 7・版 8 の 13 列の試験。`v7Db()` で DB を作る起動の試験は版 8 の形に直す）。
  - 守りを閉じたまま配ると、旅行の色の欄は出るのに保存されない（編集は「保存できませんでした」、作成は選んだ色が残らない）。旅行の色を配る時は守りを外してから。
  - **旅行の表紙の版の見分けも外す**：`src/db/queries/trip-cover.ts` の `hasTripCoverColumns`・`hasCoverPhotoColumn`（`COVER_READY`）と、`tripCoverSupported` を見て「表紙」の欄を出さない分岐、版 7 の表紙の試験。守りを閉じたまま配ると、表紙の欄は出ない（保存もできない）。
  - **実機の確認項目（Human の立ち会い・HX-1 の一部）に1つ足す**：名前つきの引数（`{ $local: 'USD', ... }` のオブジェクトを `runAsync`・`getFirstAsync` に渡す書き方。`trip-auto-rate.ts`・C2 の1文）が**実機の expo-sqlite で動くこと**を確かめる。コードの中で初めて使う形で、node:sqlite の互換層でしか実行していない。確かめた根拠（`node_modules/expo-sqlite` 56.0.4 の読み）：JS 側は `normalizeParams` で配列でなければオブジェクトのキーをそのまま渡し、iOS（`SQLiteModule.swift` の `getBindParamIndex`）・Android（`SQLiteModule.kt`）とも `sqlite3_bind_parameter_index(キー)` に**キーをそのまま**渡す（SQLite は名前を `$` を含めて照合するので、SQL の `$local` にはキー `$local`）。**食い違いは黙って無視される**：SQL に無いキーは index 0 で飛ばし、SQL にあるのに渡さなかった名前は NULL のまま実行する（node:sqlite は余分なキーで投げるので、互換層の試験だけでは足りない。`trip-auto-rate-w08-fix.test.mjs` が「SQL の `$名前` の集合と渡すキーの集合が一致」を見ている）。実機では、自動の値を1件書いて6列が全部入ること・C2 の自動で続ける旅行で `auto_rate_local` と WHERE の L が同じ値になることを見る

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
| D-08 | 自動の値は `trips` の新しい列（`rate_mode`＋組つきの6列：§7-1）。`manual_rate` に入れない。**組（L・H）を値と一緒に持ち、読む側で旅行の今の L・H と照合する** | 利用者の入力と自動の値を混ぜない。C2・L の変更を1文で守れる。読む時に結合が要らない。組を持たないと、v8 を知らない旧 Build が L・H を変えた行で別の組の値が使われる（第2版・指摘1） | 別の表 `trip_fx`（1文の原子性が崩れ、結合が要る）／`manual_rate` へ書く（利用者の値が黙って変わる・取り違えの危険）／組を持たず書く側の条件だけで守る（旧 Build の書き込みを防げない）／組を1列の文字列にする（分解と検査が要る） |
| D-09 | 記録に出所（`rate_source`・`rate_date`・`rate_provider`・`rate_fetched_at`）を INSERT の時だけ入れる | 調査 §4・§7-5（レート・日付・出所を残す）。保存時レート固定の説明ができる。取得日時で保存時の古さも後から分かる。v8 の列は後から足せない | 残さない（自動と手動の区別が後から分からない）／3列だけ（取得日時が後から足せない） |
| D-10 | スナップショットは kv（DB の表を作らない） | 最後の成功1件で足りる。記録の DB を増やさない | DB の表（移行が増える） |
| D-11 | `FxSource` を Build の設定で選ぶ。実行中に切り替えない。中継を推奨 | 調査 §5・§7-1 | 失敗の時に直接取得へ自動で落ちる（黙って出所が変わり、IP の扱いも変わる） |
| D-12 | 背景の取得を使わず、起動・前面復帰で Pro+ だけ自動更新 | iOS は実行の時刻を保証しない。依存と実機の確認が増える | Background Fetch（効果が不確か・Build が要る） |
| D-13 | 無料版は通信なし。プランが下がっても値を消さず、書き込まない | INV-09。利用者が得た値を突然消さない | 下がった時に自動の旅行を手動へ戻す（DB の書き込みが要り、`manual_rate` の意味が変わる） |
| D-14 | 急変（±30%）は採らず確認を求める | 調査 §4・§7-4 | 黙って採る／黙って捨てる |
| D-15 | Pro+ は JSON の版 2（新しいファイル）。SQLite に入れない | §5-1 | SQLite v8（記録の DB に触れる・Web が別方式） |
| D-16 | 通知は近い順に50件を予約し直す（H-X87 で14日の窓を無くした） | 予約の上限。開かない期間が長くても出発の通知が鳴る | 全部を予約（上限を超える）／14日の窓（前の形） |
| D-17 | ウィジェット・Watch は App Group の射影と操作の記録。競合は**操作の対象の欄ごとの時刻**で後勝ち（同じ時刻・古い時は iPhone の値）。操作は4種類（チェック・その取り消し・完了・その取り消し） | 正本を1つ（iPhone）に保つ。`travelrate.db` を動かさない。iPhone の別の欄の変更で Watch の操作が負けない（第2版・pp12-16 との食い違い 3）。押し間違いを Watch で戻せる（同 4） | DB を App Group へ移す（記録の移動の危険）／行の `updatedAt` と比べる（題名の変更の後のチェックが負ける：第1版）／同じ時刻は `deviceId` の大きい方（欄に最後の端末を持つ必要があり、iPhone が正本の考えと合わない） |
| D-18 | 買い物リストを「買った」にしても記録を作らない。保存の画面への導線だけ | INV-16・H-PP05 の推奨（確認の区分） | 自動で記録を作る（`FREE_LIMITS` と保存時レートの規則を迂回する） |
| D-19 | 横断検索は端末の中・AI なし・Pro+ の機能 | PP-08・PP-10 の最初の層 | 索引の表を作る（今の量では要らない） |
| D-20 | 国旗の画像が無い通貨はコードの札。PNG は足さない | `flags.ts:3-6` の注記を守る | 絵文字の国旗（端末で見た目が揃わない）／PNG を足す（画面の設計 UX-01 で判断） |
| D-21 | 自動の行に `manual_rate > 0` があれば「手動」として使い、バナーで選ばせる（R3） | 新 Build は自動の行の `manual_rate` を 0 に保つ（INV-21）ので、>0 は旧 Build で利用者が入れた値。最後にはっきり入れた値を黙って捨てない | 自動の値を優先（旧 Build で入れた値が無視される）／値なしにする（旧 Build で入れた値が消えて見える） |
| D-22 | `updateTrip` の守りを2段に分ける：W-05（今の branch）は列名の許可リスト、W-08（v8）は自動の行への `base_currency`・`manual_rate` の拒否 | v7 の DB には `rate_mode` が無く、W-05 の SQL に v8 の列を書けない。許可リストは v7 でも効く | 両方を W-08 でまとめる（今の branch の `updateTrip` が無防備のまま）／W-05 で `rate_mode` を見る（v7 で失敗する） |
| D-23 | OCR の門は `extractPriceReadings` の入口の1か所 | 価格の解析の全呼び手（6ファイル・7か所）が必ず通る | 呼び手ごとに置く（新しい呼び手で漏れる） |
| D-24 | Pro+ の書き込みの権限は store が持つ `access` で入口で拒む。`blocked` の時はデータありとみなす | 画面の条件の漏れで閲覧のみの利用者が書けない。`blocked` の時も PX-06 と閲覧の案内に届く | `apply(op, access)` で呼び手が渡す（誤った値を渡せる） |
| D-25 | `CURRENCY_CODES` は既存7通貨を今の順で先頭、追加の26通貨をコードの順で後ろ | 既存の画面の並びとテストの先頭が変わらない | §2-1 の表の順（JPY が先頭になり、既存の画面の並びが変わる） |
| D-27 | 射影の型の細部（欄・件数・大きさ・`validUntil`・`ack`）は pp12-16 §3 を正本にし、本書は権限・入れないもの・止める条件・操作と競合の規則の正本にする。Watch の形は `WatchContextV1`（上位の集合）、ウィジェットの件数は各10件 | PP 正本（PP-12・PP-14-A・C・D）を満たす形を pp12-16 が決めた。2つの文書が同じ型を別々に決めない | 本書の第1版の「射影と同じ形・予定3件・各5件」（PP-14-A・systemLarge を満たせない） |
| D-26 | v8 の列を使う単位は別の branch で作り、HX-1 の後で merge する | 戻せなくなる点（正式の Bundle ID の実データの上で v8 が動く）の前に Human が列の一覧を確かめられる。他の単位は止めない | 今の branch で作る（merge の後の Build が正式の Bundle ID で v8 を走らせ得る）／HX-1 まで v8 の単位を作らない（列の一覧を実装とテストで確かめられない） |
| D-28 | 予定を消すと、その予定の**メモは残して `eventId` を外し**、その予定の**添付は論理削除**し、**リマインダーの行は残す**（対象が消えたリマインダーは鳴らさず・出さない：§5-4）。**画面は、削除の確認に「添付 n 件も削除されます」と件数を出す** | メモは利用者の文章で、予定が無くても読める（`deletePlace` が予定の場所を外すのと同じ形）。添付の持ち主が消えるので墓標にする。リマインダーの行を残すと、予定を戻した時に戻せる（同期の墓標） | メモも消す（文章が消える）／添付を残す（持ち主が無い添付が残る）／リマインダーも消す（戻せない） |
| D-29 | 場所を消すと、生きている持ち物・買い物・予定の `placeId` を外す。記録を消した時の整理（`reconcileWithRecordsV2`）では、**生きている持ち物・買い物・予定が使う場所は残す** | 買い物の「買う場所」が、記録を消しただけで消えるのを防ぐ。手で登録しただけで誰にも使われない場所は、今までどおり整理の対象外（紐付けが元から無い） | 記録の紐付けだけで判断（買い物が使う場所が論理削除され、項目の `placeId` が宙に浮く）／場所を消した時に項目も消す（利用者の項目が消える） |
| D-30 | リマインダーが有効かの判定は `isReminderActive` の1つ。対象（予定・持ち物）が消えた・対象の持ち物がチェック済みなら、絶対の時刻でも予約せず・射影に出さない | 通知と射影で判定が割れると、画面に出ないものが鳴る・鳴らないものが出る。持ち物を揃えた後に「持ち物を確認」が鳴るのは邪魔 | 相対の時刻だけ対象を見る（絶対の時刻で消えた予定の通知が鳴る）／行を消す（戻せない） |
| D-31 | Watch の操作の `at` は `Z`・`±hh:mm` 付きの ISO 8601 だけ（他は `stale`）。比べる時刻・書く時刻は `min(op.at, now)`（同じ回に同じ欄を変えた操作は、元の `at` が後の方が勝つ）。取り込みは `canDrainWatchOps`（`full` × `ok`）だけ。`full` × `empty` の射影は空で `locked: false` | 時刻帯の無い文字列は端末の時刻帯で読まれ、実行環境で結果が変わる。進んだ時計の操作が欄の時刻を未来にすると、以後の正しい操作が負け続ける。空の状態へ当てると操作が失われる。消したデータの古い中身を射影に残さない | `Date.parse` に任せる（環境で変わる）／未来の `at` を捨てる（押した操作が失われる）／`empty` でも取り込む（`missing` で捨てる） |

### 9-2. Human の項目（費用・戻せない・法務だけ）

| # | 何を決めるか | 選択肢 | 推奨 | 影響 |
|---|---|---|---|---|
| **HX-1** | **DB v8 の列の確定と、「既存の表へ列を足さない」原則の変更**（保護領域・戻せない）。Human が見るもの：①§7-1 の「v8 の列の最終の一覧」の表（18列：`trips` に `rate_mode`・`auto_rate`・`auto_rate_local`・`auto_rate_home`・`auto_rate_date`・`auto_rate_provider`・`auto_rate_fetched_at`・`color`〈H-X98・2026-12-31〉、`conversion_history` に `rate_source`・`rate_date`・`rate_provider`・`rate_fetched_at`・`created_utc_offset_min`・`created_time_zone`〈H-X18・2026-12-05 に Human が決めた〉）と「見直して足さなかった列」②原則を変える理由（下の「原則を変える理由」）。**一度 v8 になった DB には後から v8 の列を足せない**ので、列を足すことの可否だけでなく一覧そのものを確かめる | A：§7-1 の11列のとおり（Human が 2026-12-05 に承認した時の数。その後 H-X18 の現地日時の2列〈conversion_history の created_utc_offset_min・created_time_zone〉を足して13列にした＝H-X10 の「現地日時の保持に要る技術的な調整は可」の範囲・2026-12-06。さらに旅行の色の `trips.color` を足して18列にした＝H-X98・2026-12-31。merge の前に最終の一覧を Human が確かめる）／B：`trips` の7列だけ（記録の出所を残さない）／C：別の表（`trip_fx`・`history_rate_meta`）を作り既存の表に列を足さない | **A** | 下の「HX-1 の進め方」 |
| **HX-2** | 為替の本番の出所（H-X02 は「推奨案で進め報告で確認」の区分。中継の本番は H-P12） | A：自社の中継（Workers の本番・deploy は Human。Cron の要否・Workers Paid の要否も）／B：Frankfurter への直接取得（サーバー不要。利用者の IP が Frankfurter と Cloudflare に届く）／C：A を本番、B を中継が間に合わない時の Build の設定として残す | **C**（本番は A。公開までに中継が本番にならない時だけ B の Build を出し、HX-4 の文を B に合わせる）。出所は調査の案1（Frankfurter v2・予備 ECB） | A は Workers の費用（Paid の要否は未確認）と運用。B はプライバシーの説明が増え、出所の差し替えにアプリの更新が要る |
| **HX-3** | 注意と出典の文言（法務） | A：調査 §6 と §3 案1 の文案のまま／B：専門家の確認の後で確定 | **A で実装し、公開の前に B**（ECB の「販売される文書」の条件の解釈は専門家の確認が望ましい：調査 §8-3） | 文言は辞書のキーなので、確定で直すのは辞書だけ |
| **HX-4** | プライバシーポリシー・App Store のプライバシーの申告の更新（法務の確定・D10） | 為替の通信（中継か直接か）・添付は端末の中だけ・Watch とウィジェットへの共有 | HX-2 の決定に合わせて更新 | 公開の前に必須。為替の画面（W-10）を本番に出す条件 |
| **HX-5** | ネイティブの依存と Build・実機（H-X04） | `expo-notifications`（PP-03）・`expo-document-picker`（PP-07 の PDF・ファイル）・`expo-image-manipulator`（画像を縮める。2026-12-27 に依存と JS を入れた。Build と実機は未）・App Group の entitlement・ウィジェットと Watch の target | 依存はまとめて1回の Build で入れる | W-16b・W-17 の一部・W-19 のネイティブが止まる（JS の側と純粋関数は先に作れる） |

**HX-1 の詳細**（第2版で書き直した）

- **原則を変える理由**（gx05 §0 と `design/proplus-db-v8-draft.md` の「既存の表へ列を足さない」に対して）：①自動の値と組・方式を旅行の行に持てば、基準通貨の変更（C2）・L の変更・自動↔手動の切り替えを**1文の UPDATE**で守れる（別の表では2つの表をまたぐ書き込みになり、途中で落ちた時に組と値が食い違う）②読むたびに結合が要らない（`getActiveTrips` などの全読み手が変わらない）③v4〜v7 と同じ「NULL を許す・既定値なしの列の追加」で、既存の行を書き換えない（INV-04・M-1）④記録の出所は記録の行と同じ INSERT の1回で書けば、保存と出所が食い違わない。原則が守ろうとしたもの（既存の行を変えない・戻せない変更を小さくする）は、①〜④の形でも守られる。Pro+ の表は原則どおり `travelrate.db` に作らない（D-15）
- **HX-1 の進め方**：
  - v8 の列を使う単位（W-04・W-07・W-08・W-09・W-10。§8-1 の branch の列が「v8」の行）は、`feat/i18n-multicurrency` から切る別の branch（名前の案 `feat/fx-db-v8`）で作り、**その branch の上で実装・自動テスト（M-1〜M-8・T-FX-1〜T-FX-9）・db-guardian・独立検品まで済ませる**
  - その branch は、**Human が HX-1（§7-1 の列の一覧と原則の変更）を確かめるまで `feat/i18n-multicurrency` へ merge しない**。HX-1 で一覧が変われば、v8 の branch の中だけを直す
  - v8 の列を使わない単位（W-01・W-02・W-03・W-05・W-06・W-12〜W-20。§8-1 の branch の列が「今」の行）は今の branch で進める（順は §8-2）
- **戻せなくなる点**：**正式の Bundle ID（`com.estep.travelratecamera`）の実データの上で v8 のコードが1回動く前**。動けばその端末の DB は版 8 になり、列は消せない（§7-5）。開発用のアプリは別の Bundle ID（`com.estep.travelratecamera.dev`：`app.config.js:20`）で、iOS がアプリごとに保存領域を分けるので DB も別（`app.config.js:8-10`）。開発用のアプリで v8 を動かすのは戻せる（アプリを消せば DB も消える）。したがって v8 の branch のコードは `development-isolated` の Build だけで動かす。**`development` の profile（変数が無く正式の Bundle ID：`eas.json`）・preview・production・`testflight-proplus-qa`・変数なしのローカルの `expo run:ios`・正式の Bundle ID の開発用クライアントに v8 の branch の Metro を読ませること、のどれも HX-1 の前はしない**（§8-3）。merge の前に確かめるのは、merge の後は今の branch のどの Build・どのローカルの実行もこの点を越え得るため
- **HX-1 が置き換えるもの**：
  - 第1版の HX-1（「DB v8 の承認：`trips` に5列・`conversion_history` に3列」）。列の一覧が11列に変わり、確かめ方（別の branch・merge の前）が加わった
  - **H-P5 の「DB v8」の意味**：Pro+ の技術設計（Vault `旅レートカメラ_ProPlus中核3機能_技術設計・原価制御_2026-11-04.md` の H-P5「DB v8の設計の承認（全履歴削除への追加を含む）」）と残工程（`…_残工程_2026-11-25.md` の「DB v8（または JSON 継続の判断）」）では、v8 は Pro+ の表（places・record_places・trip_events）を `travelrate.db` に作る案だった。本書は Pro+ を JSON の版 2 で続ける（D-15）ので、**H-P5 の問いには「JSON 継続」で答え、v8 は為替の列に使う**。v8 の承認は HX-1 に移る
  - **同じ「H-P5」の名前の別の項目**：`旅レートカメラ_ProPlus_AIテキスト翻訳_DEV中継配置・検証用Build接続_2026-12-02.md` の「H-P5（質問）」は購読グループの質問で、DB とは関係ない。HX-1 はこれを置き換えない。報告では「HX-1（DB v8 の列の確定）」と呼び、H-P5 の名前を使わない（取り違えを避ける）
- 影響：確かめるまで v8 の branch は merge しない（今の branch の単位は止まらない）。B・C を選んだ時は v8 の branch の W-04・W-07・W-08 だけが変わる。前の Build へ戻した時の見え方は §7-5・§7-7

報告で確認する項目（「推奨案で進め報告で確認」の区分。本書は推奨案で書いた）：H-PP04（§5-7 の上限）・H-PP05（§5-2：導線だけ・自動で記録を作らない）・H-GX13（候補を含む全記録で数える：§3-3）。

Human ではないと判断したもの：3桁の通貨の追加（出所の実測と表の追加・テストで AI ができる）・国旗の PNG（画面の設計 UX-01）・通知の窓の数値・為替の閾値（`config/fx.ts` の値。調査の推奨値を使い、実測で直す）。

### 9-3. 既存の設計・コードとの矛盾（見つけたもの）

| # | どこ | 内容 | 本書の扱い |
|---|---|---|---|
| 1 | 13言語の辞書の `currency.name.JPY`（辞書には別の担当の未 commit の変更があるので、行番号ではなくキーで引く） | 円の名前に「国内」が入っている。基準通貨が円でない利用者に誤り | §2-6 で直す（H='JPY' の表示は同じ） |
| 2 | `design/proplus-db-v8-draft.md`・gx05 §0 | 「既存の表へ列を足さない」原則／Pro+ を `travelrate.db` に入れる案 | v8 で為替の列を足す（HX-1）。Pro+ は JSON（D-15）。他の文書は変えていない |
| 3 | `constants/flags.ts:3-6` | PNG を追加しない注記と、`Record<CurrencyCode>` の網羅 | Partial と代わりの表示（D-20） |
| 4 | `constants/currencies.ts:59` `FOREIGN_CURRENCY_CODES` | JPY を除く＝円が基準の前提 | 意味を「予備の表の対象」と注記して残す（§3-5） |
| 5 | `config/translation-languages.ts:17-27` | 「JPY は国内なので翻訳しない」 | GX-09 で扱う（§3-5） |
| 6 | `utils/extract-prices.ts:238`（専用の分岐は `:242-293`。その後が USD 型の既定） | 専用の分岐の無い通貨を USD 型で読む | OCR の門（D-06・D-23・W-02） |
| 7 | `lib/live-text-core.ts:1530` | `元` を TWD と決める（CNY と重なる） | GX-19（§2-7 の 6） |
| 8 | `constants/currencies.ts:64-76` の注記 | 「本アプリは為替 API を持たない」 | W-03 で注記を直す（§3-7 #7 と同じ） |
| 9 | `db/queries/trips.ts:61-75` `updateTrip` | 実行時の許可リストが無い（gx05 §11 C2 の要求が未実装） | W-05 |
| 10 | `hooks/use-trips.ts:85,184` | Web の作成が `target_currency: 'JPY'` の直書き | W-05（C4） |
| 11 | `stores/settings-store.ts` の `selectedCurrency` | 保存されない（メモリだけ）。既定 'USD' | 本書では変えない（「新しい旅行の通貨」E25 は UX-01 の範囲）。既定の基準通貨は別のキー `home_currency_v1` |
| 12 | gx05 §2 | 表に無い端末の通貨 → 'JPY' | 候補なし（D-07・§3-7-1） |
| 13 | gx05 §9 | 前の版へ戻しても読める | 追加の通貨の旅行は前の版で落ち得る（§7-5-2） |
| 14 | `proplus-store-core.ts:55-57` `hasAnyProPlusData` | 場所と予定だけを見る | 版 2 の全種類へ（INV-14） |
| 15 | `history-home-currency.test.mjs:202` | 'CNY' を無効な値の例に使う | W-01 で 'XXX'・'XTS' に置き換え |
| 16 | `converter.tsx:98-106`・`save-values-core.ts:113-117`（換算タブ）・`save-values-core.ts:142-152`・`index.web.tsx:72`（Web のホーム） | 旅行のレートが0なら予備の表の値を使う | 手動の旅行の時だけ（§4-2-4）。第1版は Web のホームを書いていなかった（指摘6） |
| 17 | 第1版の §3-3 | `updateTrip` の許可リストに `rate_mode` を入れ、自動の行の `base_currency` を拒まなかった | 第2版で直した（§3-3・D-22） |
| 18 | `proplus-storage.ts:47,52,56`・`proplus-store.ts:52` | `blocked` でも空の状態を返し、store がそれを `data` にする | 空の `data` で掃除・通知・射影を動かさない（INV-23・§5-3）。`blocked` の時のアクセス（§6-3） |
| 19 | `proplus-store.ts:55-72`（`apply`）・`:73` 以降（`reconcileAllRecords`） | 権限を見ず、読み込みの状態だけを見る | 入口で `access` を見る（§6-3・INV-24） |
| 20 | `format.ts:108`（`formatShortRate`）・`:118`（`formatManualRate`） | 基準通貨が円の時に数を丸めずに出す | 自動の値だけ `formatRateNumber` を通す（§4-2-3）。手動の表示は変えない |
| 21 | `index.tsx:913` | 保存の時に `activeTrip.manual_rate` を読み直す（描画の値と別に読む） | 描画で作った `resolved` を使う（§4-2-4・INV-12） |
| 22 | `use-history.web.ts:26-50`・`use-all-history.web.ts:19-42,44-64`・`use-trips.ts:17-38` | 欄を名前で写す読み込みで、知らない欄を落として書き戻す | v8 の欄を写す行を足す（W-07・W-08・T-FX-7） |
| 23 | pp12-16 §9-1 #1（本書の第1版 §5-5「watch-context は射影と同じ形」） | PP-14-A・C・D を満たせない | pp12-16 の `WatchContextV1` を正とした（§5-5 の表の 1・D-27） |
| 24 | pp12-16 §9-1 #2（本書の第1版の件数：予定3・リマインダー5・各5） | systemLarge と PP-12-B に足りない | pp12-16 の各10件を正とした（§5-5 の表の 2） |
| 25 | pp12-16 §9-1 #3・§3-7（後勝ちを行の `updatedAt` と比べる） | 題名の変更の後に届いた Watch のチェックが負ける | 本書の規則を欄ごとの時刻へ変えた（§5-2・§5-5・D-17）。pp12-16 §3-7 の側を直す |
| 26 | pp12-16 §9-1 #4・§5-2（完了を戻す操作が無い） | Watch で押し間違いを戻せない | `uncomplete_reminder` を足した（§5-5・§6-2）。pp12-16 §5-2・§1-2 の PP-14-B の行の側を直す |
| 27 | pp12-16 §9-1 #5（PX-06 の `ops/`・Watch の控え） | 本書の第1版に書いていなかった | pp12-16 §3-4 の具体化を §5-3 の PX-06 の手順 6 に取り込んだ |

### 9-4. 未確認の点と懸念

- ISO 4217 の桁の値は外部の表と照合していない（W-01 で照合）
- Frankfurter v2 に3桁の通貨のレートがあるか（未実測）
- iOS のローカル通知の予約の上限（64件は通説。Apple の文書で未確認）
- React Native の `fetch` で `User-Agent` の見出しを変えられるか（W-10 の実機）
- Hermes の `Intl.DateTimeFormat` の `timeZone`（`localToDate` が使う）が全 IANA の時刻帯で動くか（既存の予定の機能と同じ前提。実機は一部だけ確認：PP-02 の実機 #126）
- Workers の Cron・Workers Paid の要否（調査 §5 で未確認）。本書の中継は Cron を使わない形にした
- Web で Pro+ のデータを保存できるか（今は `documentDirectory` が無く保存しない。PP-19）
- `proplus-v2.json` の量と保存の速さ（実機で未計測。§5-1 の見直しの条件）
- **§7-7 の旧 Build の表は、HEAD `489c7c6` のコード（`trips.ts`・`trip-edit.tsx`・`index.tsx`）を開いて作った**。HEAD より古い Build（旧a）のコードは開いていない。旧a も「列を名前で書く SQL」である前提（gx05 の時点の `trips.ts` と同じ形と見ている）。M-7 は HEAD の SQL で試す
- **（W-13 の検品）iOS のコピーが元のファイルの更新日時を保つ場合、添付の掃除の24時間の待ちが効かない**（実機で未確認）。添付の画面（W-17）の前に実機で確かめる **（W-17 の反映）更新日時に頼らない形にした。実機の確認は要るが、画面の前提ではなくなった。**掃除は追加・削除と同じ直列の列に載る（§5-3）ので、24時間の待ちが効かなくても、追加の途中のファイルは消えない。実機で見るのは事実の確認だけ（公開前の確認へ移す）。
- **（W-11 の検品）中継の CDN の保存が効くか**（Cloudflare は Worker の応答を既定では保存しない可能性。未確認）。中継の置き場が全世界で1つでないこと
- **（W-13 の検品・第2.4版で解消）全部が論理削除の、失効した（Pro+ でない）人は `upsell` になる**（生きたデータが無いため。ファイルは残っている）。アクセスの判定は変えず、**設定の削除の行と全データの削除を、ファイルが残る `upsell` に開いた**（§5-3・§6-3 の 5）。残る点：その人が行を見つけられるのは設定の中だけで、Pro+ の入口の画面（`upsell`＝購入の案内）には削除の導線が無い。ファイルの有無の測定（`filesPresent`）は起動の読み込みの時と、保存・削除の後だけで、画面を開く間に別の経路で変わった分は次の読み込みまで反映されない
- 旧 Build の C2 の画面がレート 0 のまま保存を許すか（§7-7 の O-9）は W-05 の画面の作り次第。許さなければ O-9 は起きないが、R4 はどちらでも組の違う値を使わない
- `PRAGMA user_version` をトランザクションの中で変えて戻すこと（M-4）は、node:sqlite の互換層で試す。端末の expo-sqlite でも SQLite の同じ動き（版はデータベースの見出しにあり、トランザクションで戻る）と見ているが、端末では試していない
- R3 のバナー・自動の旅行の編集の画面の形は本書で規則だけを決めた。画面の配置は UX-01
- v8 の branch と今の branch の取り込みの衝突（§8-3 のファイル）。今 → v8 の向きに早めに取り込むほど小さくなる
- git は使っていない（読み取りも）。HEAD `489c7c6` は発注元の連絡による。行番号は作業ツリーで開き直した値で、辞書（`src/i18n/dict/`）と用語表（`src/i18n/glossary/`）には別の担当の未 commit の変更があるので辞書は行番号で引いていない。辞書の束（`dict/index.ts`）は作業ツリーで13言語とも登録済み（§2-4）

### 9-5. 後の単位へ渡すこと（第2.3版・W-13 の検品の反映。第2.4版で W-13 の再検品の項を末尾に足した）

- **起動の直後はプランが未確定**（`free`）：通知の取り消し・ウィジェットのロックの書き込み（W-16b・W-19）は、**権利が確定してから**動かす（確定前に `free` を見て全部取り消す・`locked` を書くと、Pro+ の人の予約・射影が一旦消える）。
- **`reconcileAllRecords` へ空の集合を渡すと、記録に紐付いた場所が一斉に消える**：DB の読み取りに失敗した時は呼ばない（読めなかったことを「記録が無い」として渡さない）。
- **書き込みは必ず engine を通す**（画面・hook・store から保存・削除の関数を直接呼ばない。静的テストで固定済み）。
- **Web は写しを3つ持つ**（本体・`.tmp`・`.bak`）ので、localStorage の容量は約3分の1と見る。
- **検証用の端末を前の Build へ戻して編集しない**：前の Build の変更は版 1 にだけ入り、版 2 の Build では見えない（§5-3「v1 のファイルの扱い」・§7-5）。
- **`blocked(invalid)` の出口が全データの削除だけである点の改善**（控えから戻す・壊れたファイルを改名して退避する）は、**公開の前に検討する**（初めての保存の二重の故障や、壊れた `.tmp` だけが残る時に、利用者がデータを残したまま進めない）。
- **（第2.4版）** 以下の3項は W-13 の再検品の反映。
  - **W-16b（通知の予約）・W-19（ウィジェットの射影）**：engine の `planNotifications`・`planProjection` は、削除の途中・保存の結果が分からない間は `full` で `keep`・`{ write: false, reason: 'load_not_ok' }` を返す。**この結果を「予約を何もしない・射影を書かない」として扱い、`keep` を「全部取り消す」へ読み替えない**。`saveUnknown` が解ける（`load` が成功する）と通常の計画に戻るので、解けた時に計画をもう一度作り直す（`subscribe` で状態の変化を見る）。権利が確定する前の `free` の問題（§9-5 の最初の項）とは別に、この間も取り消さない。
  - **W-17（添付の画面）の S5 の注**：控え（`.bak`）から復旧して保存した後の、次の起動の出所は版 2 の本体（`source === 'v2'`）になり、**掃除が動く**。復旧で失われた行（控えより後に作った行）が持っていた添付のファイルは、どの行も参照しないので、24時間の待ちの後に掃除で消える（許容する：行が無いので使い道が無い）。復旧の直後に利用者へ「控えから戻した」ことを見せる画面を作る時は、この点（控えより新しい添付が消える）を文言に入れるかを決める。
  - **画面を開いた時の読み直し（N-2）**を使う画面は `useProPlusData` を通す（直接 `load` を呼ばない。フラグ off の Build で読まないことを `shouldLoadOnScreenOpen` に集めている）。
