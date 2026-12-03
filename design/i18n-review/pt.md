# ポルトガル語・ブラジル（pt）辞書：訳の確認資料（2026-12-03・AI の訳・母語話者の確認は未）

## 作ったファイルとキー数
- `src/i18n/dict/pt.ts`（新規、export 名 `pt`）
- キー数 1,164／ja 1,164。`__CONTINUE__` の印は残っていない。キーの重複なし。
- 触ったのは pt.ts だけ。git 操作、`npm test`、`tsc` は実行していない。

## 検収
```
node scripts/i18n/check-dict.mjs pt --plural-one --no-kana --no-han   → 終了コード 0
[pt] キー 1164／ja 1164
[pt] 英語と同じ値（警告）: 26
[pt] 英語の 1.6 倍より長い値（警告・文字切れの候補）: 9
[pt] 合格（キー・形・補間名・空の訳・one/other・仮名なし・漢字なし）
```
- 失敗は 0 件。

### 英語と同じ値（26件、意図して残した）
- 記号と補間名だけの値：`aiTranslate.result.pair`、`converter.tripSub`、`converter.result.foreignWithRate`、`home.hero.foreignWithRate`、`history.cardSub.foreign`、`date.year`、`calendar.amountApprox`、`tripSwitch.rowSub`、`tripRecords.placePeriod`、`photoTranslation.price.jpyWrap`、`proFeatures.free.saves`、`saveLimit.quota.value`、`saveLimit.banner.count`、`proplus.place.record.label`、`proplus.event.timeRange`、`proplus.event.rowTitle`、`aiTranslation.quota.both`、`devPlan.bundle`（Bundle ID は固有名）、`aiTranslate.voice.status`（Status）
- ポルトガル語でも綴りが同じ語：`aiTranslate.result.original`（Original）、`language.name.hi`（Hindi）、`csv.header.status` と `itemEdit.status.label`（Status）、`currency.name.EUR`（Euro）、`proplus.place.lat.label`（Latitude）、`proplus.place.lng.label`（Longitude）

### 1.6 倍超の値（9件、残した）
- `calendar.proPlus.add`、`proplus.schedule.add`（Adicionar evento）
- `proplus.map.add`（Adicionar local）
- `home.web.summary.remainingBudget`、`history.summary.remainingBudget`（Orçamento restante）
- `proFeatures.row.activeTrips`、`proplus.compare.recordingTrips`（Viagens em andamento）
- `proplus.map.filter.allTrips`（Todas as viagens）
- `purchaseConfirm.legal.privacy`（Política de Privacidade）
- 見出し・ボタン・ラベル（キーに `.title` `.label` `.action` `.button` を含むもの）は全部短くした。
- 残した理由：用語の統一と文法を長さより優先した。短縮案（Novo evento、Saldo restante、Viagens ativas、Todas viagens）は、用語がずれる・文法が崩れるので戻した。
- 残った 9 件のキーは brief の短縮対象の型（`tabs.`・`.cta`・`.button`・`.title`・`.label`・`.action`）に入らない。

## 用語の対応表（ja → pt）
| ja | pt |
|---|---|
| 履歴 | histórico |
| 記録 | registro（動詞は registrar） |
| 記録中（trip の状態） | em andamento |
| アクティブ | ativa／ativo |
| メモ | nota |
| 候補 | candidato（メモ候補は sugestão） |
| 購入済み | comprado |
| 保存 | salvar／salvo |
| 値札 | etiqueta de preço |
| カテゴリ | categoria |
| 未分類 | sem categoria |
| 分析 | análise |
| 商品 | produto |
| 旅行 | viagem |
| レート | taxa |
| 為替 | câmbio |
| 通貨 | moeda |
| 予算 | orçamento |
| 換算 | conversão／converter |
| 国内 | nacional |
| 開始日 | data de início |
| 終了日 | data de término |
| 合計 | total |
| 終了（動作・状態） | encerrar／encerrada |
| 復元 | restaurar |
| アーカイブ | arquivar／arquivo |
| 削除 | apagar |
| 編集 | editar |
| 追加 | adicionar |
| 選択 | selecionar／escolher |
| 手入力 | manual（digitar manualmente） |
| 上限 | limite |
| 無制限 | ilimitado／sem limite |
| 書き出し | exportar |
| 翻訳 | tradução／traduzir |
| 翻訳元 | idioma de origem（短い見出しは De） |
| 翻訳先 | idioma de destino（短い見出しは Para） |
| 読み取り | ler／leitura |
| 相手の言語 | idioma do interlocutor |
| 場所 | local |
| 予定 | evento |
| 旅行の予定 | Agenda da viagem |
| 写真 | foto |
| カレンダー | calendário |
| 契約（購読） | assinatura |
| プラン | plano |
| 無料版 | plano gratuito（プラン名の Free は plano Gratuito） |
| 無料 | grátis／gratuito |

### 名前の方針
- Google Agenda（pt-BR の公式名）、Apple Maps、Google Maps、App Store、RevenueCat、Apple ID、Pro、Pro+ は訳していない。
- アプリ名は en と同じく訳し、`Câmera de Câmbio de Viagem` とした。
- 削除は `Apagar`。iOS の pt-BR の標準アプリが「Apagar」を使うという記憶に基づく。
- 完了（`common.done`、`voiceSelect.done`）は `OK`。iOS の pt-BR で Done が OK になるという記憶に基づく。
- 上の 2 つは未検証。母語話者に確認が要る。

### 用語表の機械確認
- `i18n-glossary.test.mjs` の GLOSSARY（48 語）に pt の語を当てて、ja にその語があるのに pt に訳語が無いキーを洗った。
- 該当は動詞形・言い換え・代名詞（en の except と同じ種類）と、アクセント違いの偽陽性だった。実害のあるものはなかった。
- 注意が要る言い換え：「Em moeda local」「De／Para」「Sem viagem」「Sugestão」など。

## 法務・課金・プライバシーの確認が要るキー
- 購読・自動更新・解約・価格・復元：`purchaseConfirm.autoRenew.note`、`purchaseConfirm.alert.entitlementMissing.body`、`purchaseConfirm.alert.failed.body`、`purchaseConfirm.perMonth`、`purchaseConfirm.buy.annual`、`purchaseConfirm.buy.monthly`、`purchaseConfirm.legal.*`、`pro.contract.*`、`pro.manage.button`、`pro.alert.manageOpenFailed.body`、`pro.feature.saves.sub`、`proplus.action.note.downgrade`、`proplus.action.note.upgrade`、`proplus.action.note.crossgrade`、`proplus.action.note.unknown`、`proplus.action.label.*`、`proplus.result.*`、`proplus.restore.*`、`proplus.intro.free`、`proplus.intro.paid`、`proplus.intro.paidPerPeriod`、`proplus.intro.note`、`proplus.intro.span.*`、`proplusPlans.changeToPro`、`proplusPlans.features.note`、`purchaseRestore.*`、`purchaseComplete.body`
- 無料枠・上限の説明：`saveLimit.*`、`tripLimit.*`、`itemDetail.readOnlyNote`、`help.faq.plans.a`、`proFeatures.*`
- データの保存場所・外部送信・同意：`dataManagement.note.*`、`dataManagement.alert.clear.*`、`help.faq.data.a`、`help.faq.network.a`、`aiTranslate.consent.body`、`aiTranslate.consent.title`、`aiTranslate.consent.agree`、`aiTranslate.result.aiNote`、`aiTranslate.intro`、`aiTranslate.dev.mock`、`aiTranslate.voice.provisional`、`translationLanguageSelect.*`、`photoTranslation.intro.body`（写真は保存されない旨）、`proplus.map.notice`（検索結果を保存しない旨）、`translation.speechError.*`
- 位置情報：`proplus.ui.location.*`、`proplus.map.locationDenied.body`、`proplus.map.locationFailed.body`、`proplus.place.coordFromDevice`、`proplus.place.locationFailed.body`、`proplus.place.coord.*`
- 年齢・同意：`aiTranslate.consent.body` の「18歳未満は保護者と読む」の一文

## 訳に自信の無い・推測したキー
- `appInfo.iconMark`：ja の「旅」、en の「T」に倣い、Viagem の頭文字 `V`。
- `analytics.axis.unit.small` と `analytics.axis.unit.medium`：万→`mil`、億→`mi`。en は K／M のまま。pt-BR の短縮記法に合わせたが、桁の対応は推測。
- `app.name`：旅レートカメラ→`Câmera de Câmbio de Viagem`。
- `home.saveSettings.title`：`Ao salvar`。
- `home.summary.saveLabel`：`Salvos grátis`。文脈は「無料の保存枠」と推測した。
- `common.done` と `voiceSelect.done`：`OK`。上述のとおり記憶に基づく。
- `calendar.proPlusSchedule` と `proplus.feature.schedule.title`：`Agenda da viagem`。長さ制限に合わせて Programação から変えた。Google Agenda と紛らわしくないか、母語話者に確認が必要。
- `proplus.feature.map.sub`：近い順に見られる、を「do mais próximo ao mais distante」とした。
- `aiTranslate.consent.body`：ja は「保存されることがあります」の主語が曖昧。pt では「os dados podem ser retidos」と書いたので、主語を少し明示した形になっている。
- `proplus.schedule.overlapNotice`：one 形を `{count} par de eventos tem…` にした。CLDR の pt は 0 と 1 の両方が one になるため。
- `tripList.month`：`Início: mês {month}`。en の「Started in month」に倣ったが、ja の値は `{month}月` だけ。
- `chart.readout.peakMonth` と `chart.readout.peakDay`：en の Highest month／Highest day に倣った。金額が最大なのか件数が最大なのか、ja も曖昧。
- `converter.yen`：`iene`。単数のままなので、数との並びで不自然になる可能性がある。
- `proplus.map.card.more`：one と other を同じ文にした。

## 母語話者の確認
- AI による訳で、母語話者の確認はしていない（未検証）。

## 懸念
- 「Apagar」「OK」「Agenda da viagem」は、iOS の pt-BR 標準語と製品名の観点で、母語話者による確認が必要。
- 1.6 倍超の残り 9 件（長さの警告）は、UI の幅で実機の確認が要る。
