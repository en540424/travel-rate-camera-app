# スペイン語（es）辞書：訳の確認資料（2026-12-03・AI の訳・母語話者の確認は未）

## 作ったファイルとキー数
- `C:\Users\envie\trc-tier-foundation\src\i18n\dict\es.ts`（新規。export 名は `es`）
- キーは 1,164 で、ja.ts と同じ順番です。`diff` で順序の一致を確認しました。
- ja.ts にあるコメントは見当たらなかったため、区切りコメントは入れていません。
- このファイル以外は変更していません。git 操作と npm・tsc の実行もしていません。

## 検収
```
node scripts/i18n/check-dict.mjs es --plural-one --no-kana --no-han
[es] キー 1164／ja 1164
[es] 英語と同じ値（警告）: 32
[es] 英語の 1.6 倍より長い値（警告・文字切れの候補）: 2
  > currency.name.USD（en 9字 → 20字）
  > proplus.map.filter.allTrips（en 9字 → 16字）
[es] 合格（キー・形・補間名・空の訳・one/other・仮名なし・漢字なし）
```
失敗は 0 件、終了コードは 0 です。

### 英語と同じ値（警告 32 件）
どれも意図して同じにしたもので、訳し忘れではありません。
- 補間名と記号だけの値（19 件）：`{source} → {target}`、`{currency} · {rate}`、`saveLimit.quota.value`、`proplus.event.timeRange` など。
- アプリ名（5 件）：`app.name`、`nav.pro`、`appInfo.copyright`、`currentPlan.a11y.titleBody`、`currentPlan.a11y.titleOnly`。
- yen（3 件）：`converter.yen`、`itemEdit.amountSuffix.jpy`、`trip.form.rate.suffix.jpy`。
- 英語と綴りが同じスペイン語（5 件）：`language.name.hi`（Hindi）、`currency.name.EUR`（Euro）、`history.cardHome.jpy`（Yen）、`aiTranslate.voice.phase.error`（Error）、`pro.contract.plan`（Plan: …）。
- 固有名のつづり（2 件）：`aiTranslate.result.original`（Original: …）、`devPlan.bundle`（Bundle ID）。

### 1.6 倍超で残した値（警告 2 件）
タブ名・ボタン・見出し・ラベルに当たるものは、44 件を短くして解消しました。残りの 2 件は次のとおりです。
- `currency.name.USD`：通貨名なので「Dólar estadounidense」のままにしました（iOS の呼び名）。
- `proplus.map.filter.allTrips`：絞り込みの選択肢です。「Todos」だけにすると隣の「Este viaje」との対比が弱くなるので、「Todos los viajes」を残しました。

## 用語の対応表（ja → es）
| ja | es |
|---|---|
| 履歴 | Historial |
| 記録 | registro |
| メモ | nota |
| 候補 | candidato（価格候補は「Precios candidatos」） |
| 購入済み | comprado |
| 保存 | guardar / guardado |
| 値札 | etiqueta de precio |
| カテゴリ | categoría |
| 未分類 | Sin categoría |
| 分析 | Análisis |
| 商品 | producto |
| 旅行 | viaje |
| レート | tipo de cambio（短い表示では「cambio」） |
| 為替 | cambio / tipo de cambio |
| 通貨 | moneda |
| 予算 | presupuesto |
| 換算 | conversión / convertir |
| 国内 | nacional |
| 開始日 | fecha de inicio |
| 終了日 | fecha de fin |
| 合計 | total |
| 終了 | finalizar / finalizado |
| 復元 | restaurar |
| アーカイブ | archivar |
| 削除 | eliminar |
| 編集 | editar |
| 追加 | agregar |
| 選択 | seleccionar / elegir |
| 手入力 | manual / a mano |
| 上限 | límite |
| 無制限 | ilimitado |
| 書き出し | exportar |
| 翻訳 | traducción / traducir |
| 翻訳元 | idioma de origen（見出しは「Origen」） |
| 翻訳先 | idioma de destino（見出しは「Destino」） |
| 読み取り | escanear（写真の文章は「leer」） |
| 相手の言語 | idioma de la otra persona |
| 場所 | lugar |
| 予定 | evento |
| 旅行の予定 | Agenda del viaje |
| 写真 | foto |
| カレンダー | calendario |
| 契約（購読） | suscripción |
| プラン | plan |
| 無料版 | plan gratuito（表の列見出しは「Gratis」） |
| 無料 | gratis / gratuito |
| 円 | yen（日本円は「yen japonés」） |

### 追加の方針
- 「Agregar」で統一し、「Añadir」は 0 件です。
- 呼びかけは tú です。
- 長押しは「Mantén pulsado」、タップは「Toca」です。

## 法務・課金・プライバシーの確認が要るキー
- 同意と外部送信：`aiTranslate.consent.title`、`aiTranslate.consent.body`、`aiTranslate.consent.agree`、`aiTranslate.intro`、`aiTranslate.dev.mock`、`aiTranslation.error.consentRequired`
- 位置情報と許可：`proplus.map.notice`、`proplus.map.locationDenied.body`、`proplus.ui.location.denied.title`、`proplus.event.calendar.denied.title`、`proplus.event.calendar.denied.body`、`translation.speechError.permissionDenied`、`translation.speechError.promptDenied`、`aiTranslation.voiceIssue.micDenied`
- データの保存場所：`dataManagement.note.local.title`、`dataManagement.note.local.body`、`dataManagement.note.backup.title`、`dataManagement.note.backup.body`、`dataManagement.alert.clear.body`、`help.faq.data.q`、`help.faq.data.a`、`help.faq.network.q`、`help.faq.network.a`、`photoTranslation.intro.body`
- 購読・価格・自動更新・解約・復元：`purchaseConfirm.autoRenew.note`、`purchaseConfirm.legal.terms`、`purchaseConfirm.legal.privacy`、`purchaseConfirm.perMonth`、`purchaseConfirm.buy.annual`、`purchaseConfirm.buy.monthly`、`purchaseConfirm.alert.entitlementMissing.body`、`purchaseConfirm.alert.failed.body`、`purchaseRestore.*`、`proplus.action.note.downgrade`、`proplus.action.note.unknown`、`proplus.action.note.upgrade`、`proplus.action.note.crossgrade`、`proplus.action.label.*`、`proplus.result.*`、`proplus.restore.*`、`proplus.intro.free`、`proplus.intro.paid`、`proplus.intro.paidPerPeriod`、`proplus.intro.note`、`proplus.intro.span.*`、`proplus.avail.*`、`pro.contract.*`、`pro.manage.button`、`pro.alert.manageOpenFailed.body`、`pro.price.*`、`proplusPlans.qa.build`、`proplusPlans.qa.dev`、`proplusPlans.changeToPro`、`proplusPlans.features.note`、`proplus.home.qaNotice`、`proplus.home.devNotice`
- 無料版の制限：`saveLimit.*`、`tripLimit.*`、`itemDetail.readOnlyNote`、`tripEdit.readOnly.*`、`tripEdit.alert.archive.body.free`、`help.faq.plans.a`、`currentPlan.*`、`aiTranslation.error.notEntitled`、`aiTranslation.error.quotaExceeded`、`aiTranslation.quota.*`、`aiTranslation.closed.limit`、`aiTranslation.closed.quotaExceeded`、`aiTranslation.voiceIssue.proofUnavailable`

## 訳に自信の無いキー・推測したキー
- `app.name`：ko と zh-Hant は現地語に訳しています。スペイン語は、en と同じ「Travel Rate Camera」にしました。これに合わせて、アプリ名を含む `nav.pro`、`appInfo.copyright`、`currentPlan.a11y.*` も英語名のままです。`appInfo.iconMark` は、アイコン用の 1 文字なので「T」のままです。現地名にするかは Human 判断です。
- `language.name.*`：一覧用に先頭を大文字にしました（Japonés など）。`{language}` を文中に入れる `translation.mic.unsupported`、`liveTranslation.notice.*`、`translation.result.detected` では、スペイン語の規則なら小文字（japonés）が正しく、小さな不自然さが残ります。
- 「候補」（candidato）：スペイン語では状態名として少し硬く、「Precios candidatos」も不自然です。意味は ja に忠実にしています。
- `smartCamera.toggle.on` と `smartCamera.toggle.off`：ON/OFF を「Traducir y yen: activado / desactivado」にしました。ボタンとして長めです。
- `proplus.intro.free`、`proplus.intro.paid`、`proplus.intro.paidPerPeriod`：`{span}` と `{period}` の文法（性数）を呼び出し側が調整できないため、「{span} gratis」「cada {period}」の形で逃げています。
- `tripList.month`：en に倣って「Inicio: mes {month}」にしました。`{month}` が数字か語かは未確認です。
- `home.summary.saveLabel`：en に合わせて「Guardados gratis」にしました（ja は「保存」だけ）。
- `proplus.event.rowTitle`：ja の全角スペースを半角スペースにしました（en と同じ）。
- 日付の語順は「{day}/{month}」としました。中南米にも通じる形ですが、地域によって順が違います。
- `analytics.axis.unit.small` と `analytics.axis.unit.medium`：「k」「M」にしました（en は K・M）。
- `home.web.summary.remainingBudget` と `history.summary.remainingBudget`：長さの制約で「Presupuesto libre」にしました。「Presupuesto restante」のほうが正確です。
- 短縮した表記：レートの表示を短くするため、「cambio」だけの表記が一部にあります（`converter.editLink.rate`、`tripCreated.button.setRate`、`rateSetup.button.save` など）。「tipo de cambio」と混在します。

## 母語話者の確認
していません。AI の訳であり未検証です。

## 懸念
- 上のとおり、`app.name` を英語名のままにした点が最大の判断事項です。
- `i18n-glossary.test.mjs` は en・ko・zh-Hant だけが対象で、es は検査されません。用語の統一は手作業で行いました。
- 言語の登録（`dict/index.ts` など）は立入禁止のため触っていません。
