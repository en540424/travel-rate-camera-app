# ベトナム語（vi）辞書：訳の確認資料（2026-12-03・AI の訳・母語話者の確認は未）

## 納品物
- `src/i18n/dict/vi.ts`（新規。export 名 `vi`。1,164 キー＝ ja と同数。ja と同じ順番。複数形は `{ other }` だけ）
- 声調記号は付けてあり、NFC 正規化済み。

## 検収
`cd C:\Users\envie\trc-tier-foundation` で `node scripts/i18n/check-dict.mjs vi --no-kana --no-han` を実行。終了コードは 0。出力の末尾は次のとおり。

```
[vi] キー 1164／ja 1164
[vi] 英語と同じ値（警告）: 21
[vi] 英語の 1.6 倍より長い値（警告・文字切れの候補）: 2
  > tripEdit.notFound（en 14字 → 24字）
  > nav.tripCreate（en 8字 → 13字）
[vi] 合格（キー・形・補間名・空の訳・仮名なし・漢字なし）
```

- 失敗は 0 件。
- 英語と同じ値の警告 21 件は、すべて意図して同じにしている。
  - 補間だけ、または記号だけの値（17 件）：`aiTranslate.result.pair`、`converter.tripSub`、`converter.result.foreignWithRate`、`home.hero.foreignWithRate`、`history.cardSub.foreign`、`date.year`、`calendar.amountApprox`、`tripSwitch.rowSub`、`tripRecords.placePeriod`、`photoTranslation.price.jpyWrap`、`proFeatures.free.saves`、`saveLimit.quota.value`、`saveLimit.banner.count`、`proplus.place.record.label`、`proplus.event.timeRange`、`proplus.event.rowTitle`、`aiTranslation.quota.both`
  - 固有名・コード（4 件）：`devPlan.bundle`（Bundle ID）、`tabs.camera` と `tabs.web.camera`（iOS のベトナム語でも「Camera」）、`currency.name.EUR`（Euro）
- 1.6 倍より長い値の警告は 23 件から 2 件に減らした。タブ名・ボタン・見出し・ラベルに当たる 21 件は短くした。
  - 残した 2 件は短いメッセージ文と画面タイトルで、無理に削っていない。
    - `tripEdit.notFound`（「Không tìm thấy chuyến đi」。en 14 字 → 24 字）
    - `nav.tripCreate`（「Chuyến đi mới」。en 8 字 → 13 字。目安 12.8 字）

## 用語の対応表（ja → vi）
| ja | vi |
|---|---|
| 履歴 | Lịch sử |
| 記録（名詞） | bản ghi |
| 記録中（進行中の旅行） | đang ghi |
| メモ | Ghi chú |
| 候補（状態） | Đang cân nhắc |
| 候補（入力・価格の提案） | gợi ý |
| 購入済み | Đã mua |
| 保存 | Lưu |
| 値札 | nhãn giá |
| カテゴリ | Danh mục |
| 未分類 | Chưa phân loại |
| 分析 | Phân tích |
| 商品 | sản phẩm |
| 旅行 | chuyến đi |
| レート | Tỷ giá |
| 為替 | 「tỷ giá」に統合（為替レート＝tỷ giá） |
| 通貨 | Tiền tệ |
| 予算 | Ngân sách |
| 換算 | Quy đổi |
| 国内 | Trong nước |
| 開始日 | Ngày bắt đầu |
| 終了日 | Ngày kết thúc |
| 合計 | Tổng |
| 終了 | Kết thúc |
| 復元 | Khôi phục |
| アーカイブ | Lưu trữ |
| 削除 | Xóa |
| 編集 | Sửa |
| 追加 | Thêm |
| 選択 | Chọn |
| 手入力 | thủ công |
| 上限 | giới hạn |
| 無制限 | Không giới hạn |
| 書き出し | Xuất |
| 翻訳 | Dịch |
| 翻訳元 | Ngôn ngữ nguồn（短い見出しは「Từ」） |
| 翻訳先 | Ngôn ngữ đích（短い見出しは「Sang」） |
| 読み取り | Quét（価格・値札）／写真の文章は「đọc」 |
| 相手の言語 | Ngôn ngữ của đối phương |
| 場所 | Địa điểm |
| 予定 | Sự kiện |
| 旅行の予定 | Lịch trình chuyến đi |
| 写真 | Ảnh |
| カレンダー | Lịch |
| 契約（購読） | gói đăng ký |
| プラン | Gói |
| 無料版 | Bản miễn phí（プラン名の Free は「gói Free」） |
| 無料 | Miễn phí |

そのほか：基準通貨は「tiền tệ cơ sở」、主な通貨は「tiền tệ chính」、任意は「tùy chọn」、円は「yên」。

## 法務・課金・プライバシーの確認が要るキー
- 購読・購入・復元・解約
  - `purchaseConfirm.autoRenew.note`、`purchaseConfirm.alert.entitlementMissing.*`、`purchaseConfirm.alert.failed.*`、`purchaseConfirm.legal.*`
  - `purchaseConfirm.buy.*`、`purchaseConfirm.perMonth`
  - `purchaseRestore.*`、`plan.restore`
  - `pro.alert.manageOpenFailed.body`、`pro.contract.*`、`pro.manage.button`
  - `proplusPlans.qa.*`、`proplusPlans.manage.screenLabel`
  - `proplus.action.*`（特に `note.downgrade`・`note.upgrade`・`note.crossgrade`・`note.unknown`）
  - `proplus.result.*`、`proplus.restore.*`
  - `proplus.intro.*`（無料期間・初回価格・自動更新）
  - `proplusPlans.changeToPro`、`currentPlan.*`
- 無料版の上限
  - `tripLimit.*`、`saveLimit.*`、`pro.feature.*`、`pro.price.*`、`help.faq.plans.*`
- データの保存場所・外部送信・同意・未成年・位置情報
  - `dataManagement.note.local.*`、`dataManagement.note.backup.*`
  - `dataManagement.alert.clear.*`（削除は取り消せない）
  - `help.faq.data.*`、`help.faq.network.*`
  - `aiTranslate.consent.body`、`aiTranslate.consent.title`、`aiTranslate.consent.agree`、`aiTranslate.intro`、`aiTranslate.dev.mock`
  - `aiTranslation.error.consentRequired`、`aiTranslation.error.notEntitled`、`aiTranslation.error.pendingLink`、`aiTranslation.voiceIssue.*`
  - `aiTranslate.voice.provisional`、`aiTranslation.quota.*`
  - `photoTranslation.intro.body`（写真は保存しない）
  - `proplus.map.notice`、`proplus.map.locationDenied.body`、`proplus.ui.location.*`、`proplus.place.coordFromDevice`
  - `proplus.event.calendar.*`（カレンダーへのアクセスと、コピーとして追加される点）
  - `proplus.ui.access.*`、`devPlan.caption`、`devPlan.purchaseNote`

## 訳に自信の無いキー・推測したキー
- `analytics.axis.unit.small` と `analytics.axis.unit.medium`：ja は 万・億（10⁴・10⁸）だが、en の K・M に合わせた。ベトナム語では「N」（nghìn）や「tr」（triệu）の慣習もある。
- `home.summary.saveLabel`：en は「Free saves」と意味を足しているが、ja どおり「Lưu」にした。
- `date.year`：ja は「{year}年」、en は「{year}」で、vi は「{year}」にした。画面で「Năm 2026」と出したいかは未確認。
- `date.yearMonth`：「Tháng {month}/{year}」にした。日付は日/月の順（`{day}/{month}`）で書いている。
- `aiTranslate.direction.fromJa` と `aiTranslate.direction.toJa`：ja の固定表記を en と同様に「Tiếng Nhật ↔ Ngôn ngữ của đối phương」にした。ベトナム語の利用者にとって「日本語」が自分の言語か不明。
- `appInfo.iconMark`：「旅」の代わりに「D」（Du lịch）にした。en は「T」。
- `proplusPlans.badge.preparing`：「準備中」を「Đang chuẩn bị」にした（en は Coming soon）。
- `app.name`：「Camera Tỷ giá Du lịch」にした。en が訳しているので訳した。
- `proplus.map.navApple`、`proplus.map.navGoogle`、`proplus.event.calendar.addGoogle`：「Apple Maps」「Google Maps」「Google Calendar」と en の表記に合わせた。iOS のベトナム語では「Bản đồ」「Lịch」。
- `home.mode.ocr`：「OCR giá」にした。
- `trip.badge.inUse`：「Đang dùng」にした。
- `tripListItem.active`：「Đang diễn ra」にした。
- `tripEdit.active.title`：「đang hoạt động」にした。
- `tripEdit.rateWarn`：「レートを変えると保存済みの記録に影響します。保存済みは保存時のレートを維持します」は ja が矛盾して読める。ja のとおり直訳した。
- `proplusPlans.hero.title`：「Mua sắm và di chuyển…gói gọn trong một ứng dụng」にした。
- `proplus.compare.savesPerTrip`：表のセル用に「{limit}/chuyến đi」と短くした。
- 「Free」と「Pro」の表記：プラン名の Free・Pro はそのまま使い、「無料版」だけ「Bản miễn phí」にした。

## 1.6 倍超で残した値
2 件（上の「検収」を参照）：`tripEdit.notFound`（24 字）、`nav.tripCreate`（13 字）。いずれもタブ名・ボタン・見出し・ラベルではなく、短いメッセージ文と画面タイトル。

## 母語話者の確認
していない。AI の訳であり未検証。声調記号は付けてあり、NFC 正規化も確認したが、自然さ・用語・法務文の精度は母語話者の確認が必要。

## 懸念
なし（上記のキーは判断が割れたものとして挙げたもの）。なお `check-dict.mjs` 実行時に出る `MODULE_TYPELESS_PACKAGE_JSON` の警告は repo 側の既存設定によるもので、検査結果には影響しない。
