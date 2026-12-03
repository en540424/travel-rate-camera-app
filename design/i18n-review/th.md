# タイ語（th）辞書：訳の確認資料（2026-12-03・AI の訳・母語話者の確認は未）

## 作ったファイル
- `src/i18n/dict/th.ts`（export 名 `th`、1,164 キー。ja.ts と同じ順番）
- 複数形は `{ other: … }` だけ（`--plural-one` なし）。ja が文字列の所は文字列、オブジェクトの所はオブジェクトのまま、補間名は変えていない。
- 性別の語尾（ครับ・ค่ะ・คะ）は 0 件（grep で確認）。

## 検収
`node scripts/i18n/check-dict.mjs th --no-kana --no-han` の末尾：
```
[th] キー 1164／ja 1164
[th] 英語と同じ値（警告）: 13
[th] 英語の 1.6 倍より長い値（警告・文字切れの候補）: 2
[th] 合格（キー・形・補間名・空の訳・仮名なし・漢字なし）
```
- 失敗は 0 件。
- 英語と同じ値 13 件は、補間と記号だけの値で、意図して同じにした：`aiTranslate.result.pair`、`devPlan.bundle`（Bundle ID）、`converter.tripSub`、`converter.result.foreignWithRate`、`home.hero.foreignWithRate`、`history.cardSub.foreign`、`date.year`、`tripSwitch.rowSub`、`tripRecords.placePeriod`、`photoTranslation.price.jpyWrap`、`proplus.place.record.label`、`proplus.event.timeRange`、`proplus.event.rowTitle`
- 長い値の警告は最初 14 件。タブ名・ボタン・見出し・ラベルに当たる 12 件を短くし、2 件が残った。
  - `appInfo.section.legal`（「ข้อกำหนดและความเป็นส่วนตัว」。en 15字 → 26字）：規約とプライバシーの 2 語を両方残すため。
  - `aiTranslation.quota.text`（「ข้อความ {count} ครั้ง」。en 12字 → 21字）：文の一部で、ラベルではない。
  - タイ語は声調記号と母音記号が文字数に入るため、見た目の幅は警告の字数より狭い。

## 用語の対応表（ja → th）
| ja | th |
|---|---|
| 履歴 | ประวัติ |
| 記録（名詞） | รายการ（動詞の「記録する」は บันทึก） |
| 記録中 | กำลังบันทึก |
| メモ | โน้ต |
| 候補 | ตัวเลือก（価格候補は ตัวเลือกราคา、メモ候補は คำแนะนำโน้ต） |
| 購入済み | ซื้อแล้ว |
| 保存 | บันทึก |
| 値札 | ป้ายราคา |
| カテゴリ | หมวดหมู่ |
| 未分類 | ไม่ได้จัดหมวดหมู่ |
| 分析 | วิเคราะห์（タブ名）／การวิเคราะห์ |
| 商品 | สินค้า |
| 旅行 | ทริป |
| レート | อัตรา（為替レートは อัตราแลกเปลี่ยน） |
| 為替 | แลกเปลี่ยน |
| 通貨 | สกุลเงิน |
| 予算 | งบประมาณ |
| 換算 | แปลงค่า（「円に換算」は แปลงเป็นเยน） |
| 国内 | ในประเทศ |
| 開始日 | วันที่เริ่ม |
| 終了日 | วันที่สิ้นสุด |
| 合計 | ยอดรวม／รวม |
| 終了 | สิ้นสุด |
| 復元 | กู้คืน |
| アーカイブ | เก็บถาวร |
| 削除 | ลบ |
| 編集 | แก้ไข |
| 追加 | เพิ่ม |
| 選択 | เลือก |
| 手入力 | ป้อนเอง |
| 上限 | ขีดจำกัด |
| 無制限 | ไม่จำกัด |
| 書き出し | ส่งออก |
| 翻訳 | แปล |
| 翻訳元 | ภาษาต้นทาง |
| 翻訳先 | ภาษาปลายทาง |
| 読み取り | สแกน |
| 相手の言語 | ภาษาของอีกฝ่าย |
| 場所 | สถานที่ |
| 予定 | กำหนดการ |
| 旅行の予定 | กำหนดการทริป |
| 写真 | รูปภาพ |
| カレンダー | ปฏิทิน |
| 契約（＝購読） | การสมัครสมาชิก |
| プラン | แพ็กเกจ |
| 無料版 | เวอร์ชันฟรี（「Free プラン」は แพ็กเกจฟรี） |
| 無料 | ฟรี |
| 円・日本円 | เยน |
| タイバーツ | บาทไทย |

## 法務・課金・プライバシーの確認が要るキー
- 購入・自動更新・価格・解約・復元
  - `purchaseConfirm.autoRenew.note`、`purchaseConfirm.alert.entitlementMissing.title`、`purchaseConfirm.alert.entitlementMissing.body`、`purchaseConfirm.alert.failed.title`、`purchaseConfirm.alert.failed.body`
  - `purchaseConfirm.perMonth`、`purchaseConfirm.buy.annual`、`purchaseConfirm.buy.monthly`、`purchaseConfirm.legal.terms`、`purchaseConfirm.legal.privacy`
  - `purchaseRestore.*`、`pro.contract.*`、`pro.manage.button`、`pro.alert.manageOpenFailed.body`
- Pro+ の購入手続き
  - `proplus.action.note.*`（downgrade・unknown・upgrade・crossgrade）、`proplus.action.same`、`proplus.action.label.*`
  - `proplus.result.*`、`proplus.restore.*`
  - `proplus.intro.free`、`proplus.intro.paid`、`proplus.intro.paidPerPeriod`、`proplus.intro.note`、`proplus.intro.span.*`
  - `proplusPlans.changeToPro`、`proplusPlans.qa.build`、`proplusPlans.qa.dev`、`proplus.home.qaNotice`
  - `devPlan.caption`、`devPlan.purchaseNote`
- 無料版の上限と契約の案内
  - `saveLimit.body`、`tripLimit.*`、`currentPlan.*`、`help.faq.plans.a`
- データの保存場所・外部送信・位置情報
  - `dataManagement.note.local.body`、`dataManagement.note.backup.body`、`dataManagement.alert.clear.*`
  - `help.faq.data.a`、`help.faq.network.a`
  - `proplus.map.notice`、`proplus.map.locationDenied.body`、`proplus.ui.location.denied.title`、`proplus.place.coordFromDevice`、`proplus.place.records.help`
- AI 翻訳の同意・外部送信
  - `aiTranslate.consent.body`（Anthropic への送信・保存しない・学習に使われない・18歳未満・音声は準備中の記述）、`aiTranslate.consent.title`、`aiTranslate.consent.agree`、`aiTranslate.result.aiNote`、`aiTranslate.intro`、`aiTranslate.dev.mock`
  - `aiTranslation.error.consentRequired`、`aiTranslation.error.notEntitled`、`aiTranslation.voiceIssue.*`、`aiTranslation.quota.*`、`aiTranslation.closed.*`
- 端末の許可・外部アプリ
  - `translation.speechError.*`（マイク・音声認識）、`help.faq.network.a` の Apple 音声認識の記述、`proplus.event.calendar.*`

## 訳に自信の無いキー・推測したキー
- `app.name`、`appInfo.copyright`、`nav.pro`、`currentPlan.a11y.*`、`aiTranslate.consent.body`（アプリ名の出る所）：en.ts がアプリ名を訳しているので「กล้องเรตท่องเที่ยว」と訳したが、仮の名前。ブランドとして決めてほしい。
- `appInfo.iconMark`：ja の「旅」に当たる 1 文字として「ท」を当てた。
- `analytics.axis.unit.small` と `analytics.axis.unit.medium`：en と同じ K・M にした。表示の単位の系統は登録側（`axisUnitSystemOf`）で決まるので、タイ語の登録時に確認が要る。
- `date.year`・`date.yearMonth`・`date.yearMonthDayWeekday` とその周辺：年は西暦のまま「{月}/{年}」の形にした。タイでは仏暦の表示が一般的なので、必要なら登録側で決める。
- `home.summary.saveLabel`：en は "Free saves" だが、ja に合わせて「บันทึก」だけにした。
- `home.summary.slotsLeft`：字数の警告を避けるため、単位を省いて「เหลือ {count}」にした。
- `proplusPlans.badge.preparing`：「準備中」を「เร็ว ๆ นี้」（もうすぐ）にした。「準備中」の語は他の文でも同じ引用で使っている。
- `aiTranslate.voice.phase.idle` と `aiTranslate.voice.phase.active`：「รอดำเนินการ」と「กำลังแปลเสียง」にした。
- `tripList.month`：「เดือน {month}」にした。補間の中身が月の数字か月名か分からず推測。
- `proplus.event.timeRange`：「〜」を en と同じ「 – 」にした。
- `tripEdit.alert.archive.title` と `tripLimit.confirm.title.named`：字数の警告を避けるため「ไหม」を落として「สิ้นสุด “{name}”?」にした。
- `aiTranslation.quota.monthRenews`：「更新」を「ต่ออายุ」と訳したが、実際はリセットの意味かもしれない。

## 母語話者の確認
していない。AI の訳であり未検証。母語話者のレビューが必要。

## 懸念
- 登録の担当へ：タイ語を言語の登録表に足す時、上の axis 単位の系統（K/M か、พัน/ล้าน のような別の系統か）と、年の表示（西暦か仏暦か）を決める必要がある。
- 用語の統一の検査（`i18n-glossary.test.mjs`）にタイ語の欄はなく、実行もしていない。
- `check-dict.mjs` は意味を見ない。「記録」を「รายการ」、「保存」を「บันทึก」に分けたため、「記録する」の動詞は「บันทึก」になり、保存と同じ語になる。
