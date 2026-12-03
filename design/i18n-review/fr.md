# フランス語（fr）辞書：訳の確認資料（2026-12-03・AI の訳・母語話者の確認は未）

対象ファイル：`src/i18n/dict/fr.ts`（export 名 `fr`・ja.ts の全 1,164 キー）

## 検収（`node scripts/i18n/check-dict.mjs fr --plural-one --no-kana --no-han`）

```
[fr] キー 1164／ja 1164
[fr] 英語と同じ値（警告）: 36
[fr] 英語の 1.6 倍より長い値（警告・文字切れの候補）: 33
[fr] 合格（キー・形・補間名・空の訳・one/other・仮名なし・漢字なし）
```

- 失敗は 0 件です。
- 他のファイルは触っていません。git の操作・npm・tsc も実行していません。

### 英語と同じ値の警告（36件）はすべて意図したものです

- 補間名・記号だけの値（16件）：`aiTranslate.result.pair`・`converter.tripSub`・`converter.result.foreignWithRate`・`home.hero.foreignWithRate`・`history.cardSub.foreign`・`date.year`・`calendar.amountApprox`・`tripSwitch.rowSub`・`tripRecords.placePeriod`・`photoTranslation.price.jpyWrap`・`proFeatures.free.saves`・`saveLimit.quota.value`・`saveLimit.banner.count`・`proplus.place.record.label`・`proplus.event.timeRange`・`proplus.event.rowTitle`
- `aiTranslation.quota.both` も、補間名と区切りだけの値なので同じです。
- 英語とフランス語が同じ語（19件）：Hindi・Note（4件）・Zoom・Souvenirs・Budget（3件）・Photo・Auto・Euro・Version・Export・Latitude・Longitude・Transport・Mozzarella / T-shirt / Souvenir
- 訳し忘れはありません。

### 1.6 倍より長い値の警告（33件）が残っています

- 発注書のパターン（`tabs.`・`.cta`・`.button`・`.title`・`.label`・`.action`）に当たるものは、短くしました。
- 残りは本文・説明文、または公式名・参照先の名前です。
- 短くできなかった画面の文言：
  - `trip.action.edit`「Modifier le voyage」は、ほかの画面の文言が名前を引用しているため。
  - `purchaseConfirm.legal.terms`・`purchaseConfirm.legal.privacy` は公式の名称です。
  - `tripEdit.readOnly.viewRecords`「Voir les enregistrements」は、本文が名前を引用しているため。
- 少し長いままのもの：`csv.header.savedAt`・`itemDetail.info.savedAt` の「Enregistré le」、`calendar.proPlus.add` と `proplus.schedule.add` の「Nouvel événement」、`history.proPlusMap.open`「Voir la carte」（1.6 倍をわずかに超える程度）

## 文体

- 呼びかけは vous、ボタンは不定詞です。
- `: ; ? !` の前と « » の内側は U+00A0 にしました（90行）。
- 文字列は単一引用符で書き、アポストロフィは typographic な ’ にしています（en.ts と同じ）。TypeScript として壊れることはありません。
- 複数形は one/other の両方を書きました（ja が `{other}` の 18 キー）。

## 用語の対応表（ja → fr）

| ja | fr |
|---|---|
| 履歴 | Historique |
| 記録 | enregistrement |
| メモ | note |
| 候補 | envisagé（状態）。価格候補は「Prix possibles」、メモ候補は「Suggestions」 |
| 購入済み | acheté |
| 保存 | enregistrer（名詞は enregistrement） |
| 値札 | étiquette de prix |
| カテゴリ | catégorie |
| 未分類 | Non classé |
| 分析 | analyse（タブ名は Analyses） |
| 商品 | produit |
| 旅行 | voyage |
| レート | taux |
| 為替 | change（taux de change） |
| 通貨 | devise |
| 予算 | budget |
| 換算 | conversion（動詞は convertir） |
| 国内 | national |
| 開始日／終了日 | date de début／date de fin |
| 合計 | total |
| 終了 | terminer／terminé（旅行を閉じる意味）。アーカイブは archiver |
| 復元 | restaurer／restauration（Restaurer les achats） |
| アーカイブ | archive／archiver |
| 削除 | supprimer |
| 編集 | modifier |
| 追加 | ajouter |
| 選択 | sélectionner／choisir |
| 手入力 | saisie manuelle（「à la main」も併用） |
| 上限 | limite |
| 無制限 | illimité |
| 書き出し | export／exporter |
| 翻訳 | traduction（動詞は traduire） |
| 翻訳元／翻訳先 | langue source／langue cible（短い見出しは Source／Cible） |
| 読み取り | scan／scanner（写真の文章は lire） |
| 相手の言語 | langue de l’interlocuteur |
| 場所 | lieu |
| 予定 | événement |
| 旅行の予定 | Programme du voyage |
| 写真 | photo |
| カレンダー | calendrier |
| 契約（購読） | abonnement |
| プラン | formule |
| 無料版 | version gratuite（列見出しは Gratuit） |
| 無料 | gratuit |

## その他の決め事

- 日本円は「yens」、OCR は「OCR」、設定画面は「Réglages」です。
- 固有名（Pro・Pro+・Apple・App Store・RevenueCat・Apple ID・Apple Maps・Google Maps・Google Calendar）は en.ts のとおり訳していません。
- アプリ名は en/ko/zh-Hant が訳しているので、「Caméra Taux de Voyage」としました。

## 法務・課金・プライバシーの確認が要るキー

### 課金・購読（自動更新・解約・価格・復元）

- `purchaseConfirm.autoRenew.note`
- `purchaseConfirm.alert.entitlementMissing.body`
- `purchaseConfirm.alert.failed.body`
- `purchaseConfirm.buy.annual`
- `purchaseConfirm.buy.monthly`
- `purchaseConfirm.perMonth`
- `pro.alert.manageOpenFailed.body`
- `purchaseRestore.alert.*`
- `purchaseRestore.body`
- `purchaseRestore.note.body`
- `plan.restore`
- `proplus.action.note.*`
- `proplus.action.label.*`
- `proplus.result.*`
- `proplus.restore.*`
- `proplus.intro.note`
- `proplus.intro.free`
- `proplus.intro.paid`
- `proplus.intro.paidPerPeriod`
- `proplus.intro.span.*`
- `proplusPlans.changeToPro`
- `proplusPlans.features.note`
- `proplusPlans.qa.build`
- `proplusPlans.qa.dev`
- `proplus.home.qaNotice`
- `proplus.home.devNotice`
- `proplusCallout.*`
- `proplus.avail.*`
- `pro.contract.*`
- `pro.price.*`
- `currentPlan.*`
- `tripLimit.*`
- `saveLimit.*`
- `tripEdit.alert.archive.body.*`
- `itemDetail.readOnlyNote`
- `help.faq.plans.a`
- `devPlan.caption`

### データの保存場所・削除

- `dataManagement.note.local.body`
- `dataManagement.note.backup.body`
- `dataManagement.alert.clear.*`
- `help.faq.data.a`
- `photoTranslation.intro.body`

### 外部送信・AI（同意）

- `aiTranslate.consent.body`（特に重要）
- `aiTranslate.consent.agree`
- `aiTranslate.intro`
- `aiTranslate.dev.mock`
- `aiTranslate.result.aiNote`
- `aiTranslate.result.mockNote`
- `aiTranslate.voice.playing`
- `aiTranslation.error.*`
- `aiTranslation.closed.*`
- `aiTranslation.voiceIssue.*`
- `aiTranslation.quota.*`
- `help.faq.network.a`
- `proplus.map.notice`

### 位置情報・マイク

- `proplus.ui.location.*`
- `proplus.place.coordFromDevice`
- `proplus.map.locationDenied.body`
- `translation.speechError.permissionDenied`
- `translation.speechError.promptDenied`
- `aiTranslation.voiceIssue.micDenied`

## 訳に自信の無いキー・推測したキー

- `home.summary.saveLabel`：ja は「保存」だけです。en は「Free saves」ですが、fr は「Enregistrements」にしました。
- `app.name`：「Caméra Taux de Voyage」は私の造語で、ブランド名として決めていません。
- `appInfo.iconMark`：ja は「旅」、en は「T」です。fr は「V」（Voyage）にしました。
- `analytics.axis.unit.small`・`analytics.axis.unit.medium`：「k」「M」にしました。ja の万・億とは桁が違う可能性があります。
- `tripList.month`：「Début : mois {month}」。{month} が数字か月名か不明です。
- `analytics.categoryTitle.month`・`analytics.tripTitle.month`：「(mois {month})」。en に合わせたもので、{month} の中身が不明です。
- `trip.badge.inUse`・`tripListItem.active`・`tripRecords.badge.recording`：「Utilisé」「En cours」「Actif」と言い分けましたが、画面の文脈が分かりません。
- `home.toast.caption.photoFailed`：「(le reste est enregistré)」と言い換えました。
- `rateSetup.domesticNote`：「devise locale et de référence」と書きました。
- `proplus.action.note.upgrade`：「日割り」を「au prorata des jours restants」と訳しました。
- `help.faq.data.a`：「独自のサーバー」を「nos propres serveurs」と訳しました（en と同じ解釈）。
- `aiTranslate.consent.body`：ja は保存主体が省略されています。「Anthropic peut le conserver」の「le」は、送信コードか文章かあいまいなままにしてあります（en と同じ）。法務の確認をお願いします。
- `trip.form.*`・`tripCreate.*` などの日付：「AAAA-MM-JJ」と書きました。入力の検証は YYYY-MM-DD のままで、見た目だけの表記です。
- 日付の語順：`date.yearMonth`・`history.date.monthDay` などは、フランス語の語順「日/月/年」に直しました。

## 母語話者の確認

- AI の訳であり、母語話者の確認はしていません。未検証です。

## 懸念

- 「Google Calendar」は、発注書の規則 4（en.ts に合わせる）に従って訳していません。フランス語の正式名は「Google Agenda」なので、確認してください。
- 発注書の規則 7 を守るため、`tripEdit.rateWarn` は ja の語順をそのまま訳しました。「タップして変更するとレートが変わるのに、保存済みは維持される」という、少し分かりにくい文のままです（en も同様）。
- 用語の揺れを見る `i18n-glossary.test.mjs` は、en・ko・zh-Hant 専用です。fr は対象外なので、用語の統一は上の対応表と私の目視で確認しただけです。
