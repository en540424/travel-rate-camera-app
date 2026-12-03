# 簡体字中国語（zh-Hans）辞書：訳の確認資料（2026-12-03・AI の訳・母語話者の確認は未）

## 作ったファイル・検収

- `src/i18n/dict/zh-Hans.ts`（export名 `zhHans`、1,164キー、ja.ts と同じ順序。複数形は other だけ）
- 検収コマンド：`node scripts/i18n/check-dict.mjs zh-Hans --no-kana`

```
[zh-Hans] キー 1164／ja 1164
[zh-Hans] 英語と同じ値（警告）: 8
[zh-Hans] 英語の 1.6 倍より長い値（警告・文字切れの候補）: 0
[zh-Hans] 合格（キー・形・補間名・空の訳・仮名なし）
```

- 失敗は0件。
- 「英語と同じ値」の8件は、補間名と記号だけの値で、意図して同じにしている。
  - `aiTranslate.result.pair`
  - `converter.tripSub`
  - `converter.result.foreignWithRate`
  - `home.hero.foreignWithRate`
  - `history.cardSub.foreign`
  - `tripSwitch.rowSub`
  - `tripRecords.placePeriod`
  - `proplus.place.record.label`
- 長い値の警告は0件。
- 台湾語彙の混入は、grep で繁体字の主要な字形を探して0件だった。

## 用語の対応表（ja → 簡体字）

| ja | 訳語 |
|---|---|
| 履歴 | 历史记录（タブ名 `tabs.history` も同じ） |
| 記録 | 记录 |
| 記録中 | 记录中 |
| メモ | 备注 |
| 候補 | 候选 |
| 購入済み | 已购买 |
| 保存 | 保存 |
| 値札 | 价签 |
| カテゴリ | 类别 |
| 未分類 | 未分类 |
| 分析 | 分析 |
| 商品 | 商品 |
| 旅行 | 旅行 |
| アクティブ | 启用 |
| レート | 汇率 |
| 為替 | 汇（汇率） |
| 通貨 | 货币 |
| 予算 | 预算 |
| 換算 | 换算 |
| 国内 | 国内 |
| 開始日 | 开始日期 |
| 終了日 | 结束日期 |
| 合計 | 合计 |
| 終了 | 结束 |
| 復元 | 恢复（購入の復元は「恢复购买」） |
| アーカイブ | 归档 |
| 削除 | 删除 |
| 編集 | 编辑 |
| 追加 | 添加 |
| 選択 | 选择 |
| 手入力 | 手动输入 |
| 上限 | 上限 |
| 無制限 | 无限／无限制 |
| 書き出し | 导出 |
| 翻訳 | 翻译 |
| 翻訳元 | 源语言 |
| 翻訳先 | 目标语言 |
| 読み取り | 识别 |
| 相手の言語 | 对方的语言 |
| 場所 | 地点 |
| 予定 | 日程 |
| 旅行の予定 | 旅行行程 |
| 写真 | 照片 |
| カレンダー | 日历 |
| 契約（購読） | 订阅 |
| プラン | 方案 |
| 無料版 | 免费版 |
| 無料 | 免费 |

- 「Freeプラン」は「免费方案」にした。
- 写真ライブラリは「相册」、コピーは「拷贝」、設定アプリは「“设置”App」にした。
- 二人称は「你」にし、できるだけ省いた。

## 法務・課金・プライバシーの確認が要るキー

### 購読・課金まわり

- `purchaseConfirm.autoRenew.note`
- `purchaseConfirm.alert.entitlementMissing.body`
- `purchaseConfirm.alert.failed.body`
- `purchaseConfirm.buy.annual`
- `purchaseConfirm.buy.monthly`
- `purchaseConfirm.perMonth`
- `purchaseConfirm.legal.terms`
- `purchaseConfirm.legal.privacy`
- `pro.contract.nextRenewal`
- `pro.contract.expiryAutoRenewOff`
- `pro.contract.expiry`
- `pro.manage.button`
- `pro.alert.manageOpenFailed.body`
- `purchaseRestore.alert.notFound.body`
- `purchaseRestore.body`
- `purchaseRestore.note.body`
- `plan.restore`
- `proplus.action.note.downgrade`
- `proplus.action.note.unknown`
- `proplus.action.note.upgrade`（日割り返金の記述）
- `proplus.action.note.crossgrade`
- `proplus.action.label.upgrade.annual`
- `proplus.action.label.upgrade.monthly`
- `proplus.action.label.change.annual`
- `proplus.action.label.change.monthly`
- `proplus.result.crossgrade.body`
- `proplus.result.missing.body`
- `proplus.result.failed.body`
- `proplus.restore.checkFailed.body`
- `proplus.restore.pro.body`
- `proplus.intro.note`
- `proplus.intro.free`
- `proplus.intro.paid`
- `proplus.intro.paidPerPeriod`
- `proplusPlans.features.note`
- `proplusPlans.qa.build`
- `proplusPlans.qa.dev`
- `devPlan.caption`
- `tripLimit.confirm.body`
- `tripEdit.alert.archive.body.free`
- `saveLimit.body`
- `help.faq.plans.a`

### データ保存場所・外部送信・同意

- `dataManagement.note.local.body`
- `dataManagement.note.backup.body`
- `dataManagement.alert.clear.body`
- `help.faq.data.a`
- `help.faq.network.a`
- `photoTranslation.intro.body`
- `aiTranslate.consent.title`
- `aiTranslate.consent.body`（最重要）
- `aiTranslate.consent.agree`
- `aiTranslate.result.aiNote`
- `aiTranslate.result.mockNote`
- `aiTranslate.dev.mock`
- `aiTranslation.error.consentRequired`
- `aiTranslation.voiceIssue.micDenied`
- `aiTranslate.voice.playing`
- `proplus.map.notice`
- `proplus.place.coordFromDevice`

### 位置情報・権限

- `proplus.ui.location.denied.title`
- `proplus.map.locationDenied.body`
- `proplus.event.calendar.denied.body`
- `translation.speechError.permissionDenied`
- `translation.speechError.promptDenied`
- `home.alert.cameraDenied.body`
- `translation.alert.cameraDenied.body`

## 訳に自信の無いキー・推測したキー

- `proplus.intro.paidPerPeriod`：`{period}` に何の語が入るか不明。「每 {period} {price}」と置いたため、語順が崩れる可能性がある。
- `proplus.intro.span.*`、`proplus.compare.tripsCount`、`settings.row.tripCount`：個数の助数詞（天・周・个月・年・个）は推測。
- `tripEdit.readOnly.title`：「再開できません」を「无法重新启用」にした。恢復＝恢复と区別するための選択。
- `tripEdit.active.title`：アクティブを「启用」にした。「设为启用的旅行」は、「当前旅行」にする方が自然かもしれない。
- `analytics.axis.unit.small` と `analytics.axis.unit.medium`：単位の「万」「亿」を中国語の桁区切りで使っている。ja の単位をそのまま写した。
- `proplus.map.canvas.unavailable`：「ピン」を「标记」にした。
- `common.ok`：「好」にした。中国本土の iOS の標準表記に合わせている。
- `weekday.short.*`：「周日」などの2字にした。ja は1字。
- `appInfo.tagline`、`proplus.feature.*`、`pro.hero.title` などのコピー文は、意訳が入っている。
- `converter.result.foreign`：en は「In local currency」だが、ja と用語表に合わせて「外币换算」にした。
- `proplusCallout.title`、`proplusHome.compare`：ja の「Free」を「免费版」にした。

## 母語話者の確認

- 母語話者の確認はしていない。AI の訳であり、未検証。

## 懸念

- 用語表の検査（`i18n-glossary.test.mjs`）に zh-Hans を足す時は、上の対応表に合わせること。台湾版（zh-Hant）の訳語は使えない。
  - 該当する語は 記錄・儲存・幣別・匯率・新增・還原・封存・手動・對方・地點・行程・照片・日曆・訂閱・方案 である。
- 「履歴」の訳は「历史记录」にしている。「记录」を含むので、zh-Hant 流の用語検査は通る見込み。
- 「予定」は「日程」、「旅行の予定」は「行程」と、用語表の2語を別の訳語にした。zh-Hant は両方とも「行程」。
