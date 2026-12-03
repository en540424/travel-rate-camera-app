# イタリア語（it）辞書：訳の確認資料（2026-12-03・AI の訳・母語話者の確認は未）

## 納品物と検収

- ファイル：`src/i18n/dict/it.ts`（export 名 `it`）。1,164 キー（ja.ts と同数）。キーの順番も ja.ts と完全に一致（順序を別スクリプトで確認）。ja.ts にはコメントの区切りが無いため、区切りコメントは無し。`__CONTINUE__` の仮印は残っていない。
- 検収コマンド：`node scripts/i18n/check-dict.mjs it --plural-one --no-kana --no-han`（終了コード 0）

```
[it] キー 1164／ja 1164
[it] 英語と同じ値（警告）: 36
[it] 英語の 1.6 倍より長い値（警告・文字切れの候補）: 14
[it] 合格（キー・形・補間名・空の訳・one/other・仮名なし・漢字なし）
```

失敗は 0 件。

### 英語と同じ値の警告 36 件

訳し忘れはなく、すべて意図したもの。理由は次の 4 種類。

- 補間名と記号だけの書式（`{currency} · {rate}`、`{count} / {limit}`、`≈ {amount}`、`({jpy})`、`{year}` など）。
- 単位・通貨・借用語（`yen`、`Yen`、`In yen`、`In {currency}`、`Budget`、`Euro`、`Hindi`）。
- 固有名：`Bundle ID: {id}`、`Travel Rate Camera`（app.name、nav.pro、currentPlan.a11y.*、appInfo.copyright）。
- 英語と同形の結果になった `Budget {amount}`（tripList.budget）と `{rate} · Budget {budget}`（tripListItem.meta）。

### 1.6 倍超の警告：残した 14 件

当初の 73 件から、タブ名・ボタン・見出し・ラベルに当たるものを短くして 14 件に減らした。残りは次のとおり。

- 文章：`proplus.place.coord.fromMap`、`proplus.place.coord.none`、`proplus.place.coord.noneReadOnly`、`aiTranslate.speech.speaking`、`dataManagement.alert.clear.body`、`proplus.map.noCoord`、`proplus.map.card.noRecords`、`tripList.archivedHint`、`chart.a11y.none`（読み上げ用）
- 見出し・ラベルだが、短くすると意味が曖昧になるため残した：`nav.tripCreate`（Nuovo viaggio）、`trip.action.edit`（Modifica viaggio。設定画面の説明文がこの語を参照）、`analytics.next.year`（Anno successivo。prev/next の対を保つ）、`csv.header.entryDate`（CSV 見出し）
- 名称：`currency.name.THB`（Baht tailandese）

## 言い回しの方針

- 呼びかけは tu。ボタンは不定詞（Salva、Annulla、Elimina）。
- アポストロフィは en.ts に合わせて ’、引用符は “ ”。
- 日付は `{day}/{month}`、`{month}/{year}` の並び。
- 日付の形式「YYYY-MM-DD」はコード表記なので、そのまま残した。

## 用語の対応表（ja → イタリア語）

| ja | 訳語 |
|---|---|
| 履歴 | Cronologia |
| 記録 | registrazione / registrazioni |
| メモ | nota |
| 候補（状態） | Da valutare |
| 価格候補 | Prezzi rilevati |
| メモ候補 | Suggerimenti |
| 購入済み | Acquistato / acquistati |
| 保存 | Salva / salvataggio |
| 値札 | cartellino |
| カテゴリ | Categoria |
| 未分類 | Senza categoria |
| 分析 | Analisi |
| 商品 | prodotto |
| 旅行 | viaggio |
| レート | tasso |
| 為替 | cambio（tasso di cambio） |
| 通貨 | valuta |
| 予算 | Budget |
| 換算 | conversione / Converti |
| 国内 | Nazionale |
| 開始日 | Data di inizio |
| 終了日 | Data di fine |
| 合計 | Totale |
| 終了 | Termina / Terminato（動詞は Termina） |
| 復元 | Ripristina（購入の復元は「Ripristina acquisti」） |
| アーカイブ | Archivia / archivio |
| 削除 | Elimina |
| 編集 | Modifica |
| 追加 | Aggiungi |
| 選択 | Seleziona / Scegli |
| 手入力 | a mano / inserimento a mano |
| 上限 | limite |
| 無制限 | illimitato |
| 書き出し | Esporta |
| 翻訳 | Traduzione（タブ名・ボタンは動詞形 Traduci） |
| 翻訳元 | Lingua di origine（短い見出しは「Da」） |
| 翻訳先 | Lingua di destinazione（短い見出しは「A」） |
| 読み取り | scansione / Scansiona（写真の文章は「leggere」） |
| 相手の言語 | Lingua dell’interlocutore |
| 場所 | Luogo |
| 予定 | evento |
| 旅行の予定 | Programma di viaggio |
| 写真 | Foto |
| カレンダー | Calendario |
| 契約（購読） | abbonamento |
| プラン | piano |
| 無料版 | versione gratuita（プラン名の Free は「piano Free」、表の見出しは「Gratis」「Gratuita」） |
| 無料 | gratis / gratuito |

## 法務・課金・プライバシーの確認が要るキー

### 購読・課金

`purchaseConfirm.autoRenew.note`、`purchaseConfirm.buy.annual`、`purchaseConfirm.buy.monthly`、`purchaseConfirm.alert.entitlementMissing.title`、`purchaseConfirm.alert.entitlementMissing.body`、`purchaseConfirm.alert.failed.body`、`purchaseConfirm.legal.terms`、`purchaseConfirm.legal.privacy`、`purchaseConfirm.perMonth`、`pro.contract.*`（title、plan、nextRenewal、expiryAutoRenewOff、expiry）、`pro.manage.button`、`pro.alert.manageOpenFailed.body`、`proplus.action.note.downgrade`、`proplus.action.note.unknown`、`proplus.action.note.upgrade`（日割り返金）、`proplus.action.note.crossgrade`、`proplus.action.label.*`、`proplus.action.same`、`proplus.result.*`（crossgrade、success、missing、failed）、`proplus.intro.note`、`proplus.intro.free`、`proplus.intro.paid`、`proplus.intro.paidPerPeriod`、`proplus.intro.span.*`、`proplus.restore.*`、`purchaseRestore.*`、`plan.restore`、`proplusPlans.changeToPro`、`proplusPlans.features.note`、`proplusCallout.devNote`、`currentPlan.*`、`tripLimit.*`、`saveLimit.*`、`tripEdit.alert.archive.body.free`、`tripEdit.readOnly.*`、`itemDetail.readOnlyNote`、`help.faq.plans.a`、`proplus.avail.*`

### データの保存場所・外部送信・プライバシー

`dataManagement.note.local.body`、`dataManagement.note.backup.body`、`help.faq.data.a`、`help.faq.network.a`、`aiTranslate.consent.body`（外部送信の同意）、`aiTranslate.consent.agree`、`aiTranslate.intro`、`aiTranslate.result.aiNote`、`aiTranslate.result.mockNote`、`aiTranslate.dev.mock`、`aiTranslation.error.consentRequired`、`aiTranslation.error.notEntitled`、`aiTranslation.error.pendingLink`、`aiTranslation.voiceIssue.*`、`photoTranslation.intro.body`（写真は保存されない）、`proplus.map.notice`（地図の検索結果を保存しない・座標の扱い）、`aiTranslate.voice.playing`（再生中はマイク音声を送らない）

### 位置情報・権限

`proplus.ui.location.denied.title`、`proplus.ui.location.failed.title`、`proplus.map.locationDenied.body`、`proplus.map.locationFailed.body`、`proplus.place.coordFromDevice`、`proplus.place.locationFailed.body`、`proplus.event.calendar.denied.*`、`translation.speechError.permissionDenied`、`translation.speechError.promptDenied`、`camera.permission.*`

### データ削除

`dataManagement.alert.clear.*`、`dataManagement.clear.row.*`、`home.alert.removePhoto.*`、`itemDetail.alert.delete.*`、`itemEdit.alert.delete.*`、`calendar.alert.delete.*`

## 訳に自信の無いキー・推測したキー

- `app.name`、`nav.pro`、`currentPlan.a11y.*`、`appInfo.copyright`：アプリ名を en.ts と同じ「Travel Rate Camera」にした。de・fr・ko などは各言語に訳しているため、他言語との揃え方は Human 判断が要る。
- `csv.status.candidate` ほか「候補」系：「Da valutare」に統一した。候補は「検討中」の意味で、イタリア語の自然さを優先した判断。
- `tripRecords.badge.readOnly`：ja は「新規記録不可」、en は「No new records」だが、バッジの短さを優先して「Sola lettura」にした。意味が少し広がる。
- `tripRecords.badge.recording` と `tripListItem.active`：どちらも「In corso」になり、「記録中」と「進行中」の区別が消える。
- `proplus.intro.paidPerPeriod`：`{period}` が何の語になるか不明なまま、「per {period}」とした。
- `proplus.intro.free`、`proplus.intro.paid`：冠詞の問題を避けて「Per i nuovi abbonati: {span} gratis」の形にした。
- `translation.speak.label`：読み上げボタンを短く「Ascolta」にした。
- `proplus.event.kind.sightseeing`（Turismo）、`category.clothing`（Abiti、短縮）、`settings.row.proPlusQa`（Build di test）、`proFeatures.lead`、`proplusPlans.head.free`（Gratuita）、`proFeatures.head.free`（Gratis）。
- `aiTranslation.quota.text`：ja の「テキスト {count}回」を「Testo: {count}」にした。回数の単複を避けるため、単位を落としている。
- `tripEdit.rateWarn`：ja の「影響します／保存済みは維持します」という矛盾した 2 文を、そのまま訳した。
- `home.web.memoPlaceholder`：「Mozzarella / Maglietta / Souvenir」。例示の語なので、イタリア語向けに変えた。

## 母語話者の確認

していない。これは AI の訳であり、未検証。

## 懸念

- `src/i18n/i18n-glossary.test.mjs` の対応表は en・ko・zh-Hant 用のため、it の訳語は縛っていない。用語は上の表で人手の揃えが必要。
- check-dict の実行時に、`package.json` に `"type": "module"` が無いという Node の警告が出る（既存の状態で、検収には影響しない）。
- 言語の登録（`dict/index.ts`、APP_LANGUAGES）は別担当の作業のため、未実施。
