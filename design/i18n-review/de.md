# ドイツ語（de）辞書：訳の確認資料（2026-12-03・AI の訳・母語話者の確認は未）

## 納品物
- `src/i18n/dict/de.ts`（新規。export 名 `de`）
- キーは 1,164（ja と同数）で、順序は ja と同じ。
- 文体：iOS 標準アプリのドイツ語に合わせ、利用者への呼びかけは du。

## 検収
`node scripts/i18n/check-dict.mjs de --plural-one --no-kana --no-han` の出力の末尾：

```
[de] キー 1164／ja 1164
[de] 英語と同じ値（警告）: 39
[de] 英語の 1.6 倍より長い値（警告・文字切れの候補）: 10
[de] 合格（キー・形・補間名・空の訳・one/other・仮名なし・漢字なし）
```

- 失敗は 0 件。
- 英語と同じ値 39 件は、1件ずつ見て意図して同じにしたもの。内訳：
  - 補間だけ・記号だけの値（`{foreign} · {rate}` など）
  - `{count} / {limit}` 型の値
  - 英語と同形のドイツ語の語（Status・Budget・Support・Export・Transport・Souvenirs・Sightseeing・Optional・Zoom・Version・Euro・Text・Yen・Hindi）
  - 英語の表記を残した値（`Original: {text}`・`Bundle ID: {id}`）
- 1.6 倍超の値は、タブ名・ボタン・見出し・ラベルに当たるものを短くして 61 件から 10 件に減らした。

## 用語の対応表（規則5）
| ja | 決めた訳語 |
|---|---|
| 履歴 | Verlauf |
| 記録 | Eintrag / Einträge |
| 記録中（旅行） | aktiv（`tripRecords.badge.recording`）。`tripListItem.active` の「進行中」は Laufend |
| メモ | Notiz（メモ候補は Notizvorschläge） |
| 候補 | Kandidat / Kandidaten（価格候補は Preiskandidaten、入力の提案は Vorschlag） |
| 購入済み | gekauft / Gekauft |
| 保存 | speichern / gespeichert。短いボタン `common.save` などは Sichern |
| 値札 | Preisschild |
| カテゴリ | Kategorie |
| 未分類 | Ohne Kategorie |
| 分析 | Analyse |
| 商品 | Produkt |
| 旅行 | Reise |
| レート | Kurs（為替レートは Wechselkurs） |
| 為替 | Wechselkurs |
| 通貨 | Währung |
| 予算 | Budget（残り予算は Restbudget） |
| 換算 | Umrechnung / umrechnen |
| 国内 | Inland |
| 開始日 | Startdatum |
| 終了日 | Enddatum |
| 合計 | Summe（月合計は Monatssumme） |
| 終了 | Ende / beenden |
| 復元 | Wiederherstellen（購入の復元は Käufe wiederherstellen） |
| アーカイブ | Archiv / archivieren |
| 削除 | Löschen |
| 編集 | Bearbeiten |
| 追加 | Hinzufügen |
| 選択 | wählen / auswählen |
| 手入力 | manuell |
| 上限 | Limit（保存上限は Speicherlimit） |
| 無制限 | unbegrenzt |
| 書き出し | Export / exportieren |
| 翻訳 | Übersetzung / übersetzen |
| 翻訳元 | Ausgangssprache（短い見出し `translation.lang.source` は「Von」） |
| 翻訳先 | Zielsprache（短い見出し `translation.lang.target` は「Nach」） |
| 読み取り | scannen / Scan（写真の文字は lesen） |
| 相手の言語 | Sprache des Gegenübers |
| 場所 | Ort |
| 予定 | Termin / Termine |
| 旅行の予定 | Reiseplan |
| 写真 | Foto |
| カレンダー | Kalender |
| 契約（購読） | Abo |
| プラン | Tarif（Free プランは Free-Tarif、Pro プランは Pro-Tarif） |
| 無料版 | Gratisversion |
| 無料 | gratis / kostenlos |

## その他の決め事
- 利用者への呼びかけは du。
- 引用符は „…“。
- 日付は `{day}.{month}.`、曜日は So・Mo・Di・Mi・Do・Fr・Sa。
- グラフの桁の単位は Tsd.・Mio.。
- 固有名・商標は en.ts と同じ扱い（Pro・Pro+・App Store・RevenueCat・Apple Maps・Google Maps・iPhone）。Google カレンダーは正式名の「Google Kalender」、Apple ID は「Apple-ID」。
- アプリ名は en.ts に合わせて訳し、「Reise-Kurs-Kamera」。
- 円は「Yen」と書く。

## 法務・課金・プライバシーの確認が要るキー
### 購読・価格・復元・解約
- `purchaseConfirm.autoRenew.note`
- `purchaseConfirm.perMonth`
- `purchaseConfirm.buy.annual` / `purchaseConfirm.buy.monthly`
- `purchaseConfirm.alert.entitlementMissing.title` / `purchaseConfirm.alert.entitlementMissing.body`
- `purchaseConfirm.alert.failed.body`
- `purchaseConfirm.legal.terms` / `purchaseConfirm.legal.privacy`
- `purchaseRestore.*`
- `plan.restore`
- `pro.contract.*`
- `pro.manage.button`
- `pro.alert.manageOpenFailed.body`
- `proplus.action.*`
- `proplus.result.*`
- `proplus.restore.*`
- `proplus.intro.*`（`proplus.intro.free` / `proplus.intro.paid` / `proplus.intro.paidPerPeriod` の無料期間・価格・自動更新を含む）
- `proplus.avail.*`
- `proplusPlans.changeToPro`
- `proplusPlans.qa.*`
- `proplusPlans.features.note`
- `proplusCallout.*`
- `currentPlan.*`
- `saveLimit.*`
- `tripLimit.*`
- `help.faq.plans.a`
- `pro.pricing.title`
- `devPlan.caption`
- `devPlan.purchaseNote`

### データの保存場所・外部送信・位置情報・マイク
- `dataManagement.note.local.*`
- `dataManagement.note.backup.*`
- `dataManagement.alert.clear.*`
- `help.faq.data.a`
- `help.faq.network.a`
- `aiTranslate.consent.title` / `aiTranslate.consent.body` / `aiTranslate.consent.agree`
- `aiTranslate.intro`
- `aiTranslate.dev.mock`
- `aiTranslate.result.aiNote`
- `aiTranslation.error.consentRequired`
- `aiTranslation.voiceIssue.micDenied`
- `translation.speechError.permissionDenied` / `translation.speechError.promptDenied`
- `photoTranslation.intro.body`
- `proplus.map.notice`
- `proplus.map.locationDenied.body`
- `proplus.ui.location.*`
- `proplus.place.coordFromDevice`
- `proplus.event.calendar.denied.*`
- `proplus.event.calendar.copyNote`
- `home.alert.cameraDenied.body`
- `translation.alert.cameraDenied.body`

## 訳に自信の無いキー・推測したキー
- `app.name`・`nav.pro`・`currentPlan.a11y.*`・`appInfo.copyright`・`appInfo.iconMark`：アプリ名の独語訳「Reise-Kurs-Kamera」は en.ts に合わせた推測。アイコンの 1 文字は「R」にした。
- `translation.lang.source` / `translation.lang.target`：en と同じ短い見出し「Von」「Nach」にした。用語表の「Ausgangssprache」「Zielsprache」とは別。
- `photoTranslation.progress.needsDownload`：Apple の案内に出るボタン名を「Laden」と推測した。
- `home.summary.saveLabel`（「Freie Plätze」）：ja は「保存」の 1 語で、en の「Free saves」を手がかりに推測した。
- `tripList.month`（「Gestartet im Monat {month}」）：en に倣った。独語として自然かは未確認。
- `tripRecords.badge.recording`（「Aktiv」）：「記録中」の訳で、状態語として推測した。
- `analytics.axis.unit.small` / `analytics.axis.unit.medium`（「Tsd.」「Mio.」）：ja は 万・億、en は K・M。独語で慣用的な表記に置いた。
- `tripEdit.rateWarn`：ja 自体が「レートを変えると保存済みに影響する」と「保存済みは維持する」で矛盾気味。en と同様に忠実に訳した。
- `proplus.intro.paidPerPeriod`（`{period}` の中身）：呼び出し側で何が入るか確認しておらず、文法が合うかは未確認。
- 短縮した値のうち意味が少し落ちたもの：`itemEdit.photo.title`（「Foto」）、`trip.budgetUnset`（「Kein Budget」）、`converter.rateUnset` ほかの「Kurs fehlt」、`history.noMatch.action`（「Alle zeigen」）。

## 1.6 倍超で残した値（10 件）
- 文章の値 6 件：`history.proPlusMap.body`・`proplus.place.coord.fromMap`・`itemDetail.alert.delete.body`・`itemEdit.alert.delete.body`・`translation.speechError.failed`・`dataManagement.alert.clear.body`
- 短くできない 4 件：
  - `settings.title`・`tabs.settings`：iOS 標準の「Einstellungen」。
  - `csv.header.savedAt`：CSV の列見出し。
  - `proplus.restore.proPlus.title`：警告の見出し。意味を変えないため残した。

## 母語話者の確認
していない。AI の訳であり、未検証。

## 懸念
- 独語の長さのため、`settings.title`・`tabs.settings`（Einstellungen）が英語の 1.6 倍を超える。iOS 標準の語なので変えていない。タブバーで文字切れしないか、実機で見てほしい。
- 日付などの曜日・日の並びは `{day}.{month}.` 形式にした。呼び出し側が数値を渡す前提。
- `src/i18n/i18n-glossary.test.mjs` の用語表は en・ko・zh-Hant 固定で、独語は対象外。独語を登録する時は表に追記が要る。
- `check-dict.mjs` 実行時に出る package.json の `type` に関する Node の警告は、既存の設定によるもので、辞書とは無関係。
