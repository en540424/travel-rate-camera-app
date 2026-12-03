# インドネシア語（id）辞書：訳の確認資料（2026-12-03・AI の訳・母語話者の確認は未）

## 作ったファイルとキーの数
- `C:\Users\envie\trc-tier-foundation\src\i18n\dict\id.ts`（新規。export 名 `id`）
- キーは 1,164 で、ja.ts と同じ順番です。ja.ts に区切りのコメントは無く、仮の印 `// __CONTINUE__` は消してあります。
- 複数形の値は `{ other }` のみです。
- 他のファイル、git、npm、tsc には触っていません。

## 検収
実行: `node scripts/i18n/check-dict.mjs id --no-kana --no-han`（repo 直下）。終了コードは 0 でした。出力の末尾は次のとおりです。
```
[id] キー 1164／ja 1164
[id] 英語と同じ値（警告）: 31
[id] 英語の 1.6 倍より長い値（警告・文字切れの候補）: 9
[id] 合格（キー・形・補間名・空の訳・仮名なし・漢字なし）
```
- 失敗は 0 件です。
- 英語と同じ値 31 件は、1 件ずつ見て意図したものだけを残しました。
  - 補間や記号だけの書式 21 件。例は `{source} → {target}`、`{count} / {limit}`、`{currency} · {rate}`、`≈ {amount}`、`({jpy})` です。
  - 固有名・コード・言語名 4 件。`Bundle ID: {id}`（devPlan.bundle）、`currency.name.EUR` の Euro、`language.name.th` の Thai、`language.name.hi` の Hindi です。
  - インドネシア語でも同じ綴りの語 6 件。`common.edit` と `itemDetail.edit` の Edit、`csv.header.status`、`itemEdit.status.label`、`aiTranslate.voice.status` の Status、`settings.section.data` の Data です。
  - `converter.yen`、`itemEdit.amountSuffix.jpy`、`trip.form.rate.suffix.jpy` の「yen」と、`history.cardHome.jpy` の「Yen」は、規則8のとおり en.ts に合わせた「円」の語です。
- 英語の 1.6 倍超は 41 件から 9 件に減らしました。残りは次のとおりです。
  - 短くすると不自然になる名前系: `csv.header.tripName`、`trip.form.name.label`（Nama perjalanan）、`trip.action.edit`（Edit perjalanan）、`nav.tripCreate`、`proplus.map.filter.allTrips`、`settings.section.appInfo`（Info aplikasi）
  - 文章の値: `itemDetail.alert.delete.body`、`itemEdit.alert.delete.body`（どちらも「Tindakan ini tidak dapat dibatalkan.」）、`tripEdit.notFound`
  - 上の 6 件は label・button・title 系ですが、超過は 1〜2 字ほどなので残しました。

## 用語の対応表（ja → 決めた訳語）
| ja | id |
|---|---|
| 履歴 | Riwayat |
| 記録 | Catatan |
| メモ | Memo |
| 候補 | Kandidat（入力の提案としての候補は「Saran」） |
| 購入済み | Sudah dibeli（短い表記は「Dibeli」） |
| 保存 | Simpan／tersimpan（置き場所の話は「disimpan」） |
| 値札 | Label harga |
| カテゴリ | Kategori |
| 未分類 | Tanpa kategori |
| 分析 | Analisis |
| 商品 | Produk |
| 旅行 | Perjalanan |
| レート | Kurs |
| 為替 | 「Kurs」に含める（為替レートも Kurs） |
| 通貨 | Mata uang |
| 予算 | Anggaran |
| 換算 | Konversi／dikonversi |
| 国内 | Dalam negeri |
| 開始日 | Tanggal mulai |
| 終了日 | Tanggal selesai |
| 合計 | Total |
| 終了 | Akhiri（旅行を終える）／Selesai（状態）。「Berakhir」は使っていません |
| 復元 | Pulihkan |
| アーカイブ | Arsip／arsipkan |
| 削除 | Hapus |
| 編集 | Edit（iOS の標準） |
| 追加 | Tambah |
| 選択 | Pilih |
| 手入力 | Manual／secara manual |
| 上限 | Batas |
| 無制限 | Tanpa batas |
| 書き出し | Ekspor |
| 翻訳 | Terjemahan／Terjemahkan |
| 翻訳元 | Bahasa asal（見出しは「Dari」） |
| 翻訳先 | Bahasa tujuan（見出しは「Ke」） |
| 読み取り | Pindai（価格・値札）／Baca（写真の文章。en.ts の scan と read の使い分けに合わせた） |
| 相手の言語 | Bahasa lawan bicara |
| 場所 | Tempat（「Lokasi」は位置情報の意味だけ） |
| 予定 | Acara |
| 旅行の予定 | Jadwal perjalanan |
| 写真 | Foto |
| カレンダー | Kalender |
| 契約（＝購読） | Langganan |
| プラン | Paket |
| 無料版 | Versi gratis（プラン名の Free は「Free」のまま） |
| 無料 | Gratis |

## その他の決めごと
- アプリ名は en.ts と同様に訳して「Kamera Kurs Perjalanan」にしました。
- 「Anda」はほぼ使わず、主語を省いています。
- Google カレンダーと Apple マップは、en.ts に合わせて Google Calendar、Apple Maps、Google Maps とそのまま書きました。
- 「Pulihkan pembelian」は、iOS の用語に合わせた私の推測です。
- 言語名は自分以外「Jepang」「Inggris」のように「Bahasa」を付けず、自称だけ `language.name.id` = 「Bahasa Indonesia」です。
- 日付は日/月/年の順にしました。
- 万・億の単位は「rb」「jt」にしました。

## 法務・課金・プライバシーの確認が要るキー
- 購読・課金・復元
  - purchaseConfirm.autoRenew.note、purchaseConfirm.perMonth、purchaseConfirm.buy.annual、purchaseConfirm.buy.monthly、purchaseConfirm.legal.terms、purchaseConfirm.legal.privacy
  - purchaseConfirm.alert.entitlementMissing.title、purchaseConfirm.alert.entitlementMissing.body、purchaseConfirm.alert.failed.title、purchaseConfirm.alert.failed.body、purchaseConfirm.offerings.unavailable、purchaseConfirm.openFailed.body
  - pro.alert.manageOpenFailed.body、pro.feature.saves.sub、pro.feature.multiTrip.sub、pro.contract.title、pro.contract.plan、pro.contract.nextRenewal、pro.contract.expiry、pro.contract.expiryAutoRenewOff、pro.manage.button
  - purchaseRestore.* 全部、plan.restore、plan.scopeNote
  - proplus.action.note.downgrade、proplus.action.note.unknown、proplus.action.note.upgrade、proplus.action.note.crossgrade、proplus.action.label.*
  - proplus.result.*、proplus.restore.*、proplus.intro.note、proplus.intro.free、proplus.intro.paid、proplus.intro.paidPerPeriod、proplus.avail.*
  - proplusPlans.qa.build、proplusPlans.qa.dev、proplusPlans.changeToPro、proplusPlans.openFailed.body
  - currentPlan.*、tripLimit.*、saveLimit.body、itemDetail.readOnlyNote、tripEdit.readOnly.*、tripEdit.alert.archive.body.free、tripEdit.alert.archive.body.pro
  - help.faq.plans.a
- AI 翻訳・外部送信・同意
  - aiTranslate.consent.title、aiTranslate.consent.body、aiTranslate.consent.agree、aiTranslate.result.aiNote、aiTranslate.intro、aiTranslate.dev.mock
  - aiTranslation.error.notEntitled、aiTranslation.error.consentRequired、aiTranslation.error.pendingLink、aiTranslation.voiceIssue.proofUnavailable
  - aiTranslation.quota.*、aiTranslation.closed.limit、aiTranslation.closed.quotaExceeded、proplus.feature.aiText.sub、proplus.feature.aiVoice.sub
- データの保存場所・外部通信・位置情報・権限
  - help.faq.data.q、help.faq.data.a、help.faq.network.q、help.faq.network.a
  - dataManagement.note.local.*、dataManagement.note.backup.*、dataManagement.alert.clear.*
  - proplus.map.notice、proplus.map.locationDenied.body、proplus.place.coordFromDevice、proplus.ui.location.denied.title
  - photoTranslation.intro.body、translation.speechError.permissionDenied、translation.speechError.promptDenied、home.alert.cameraDenied.body、translation.alert.cameraDenied.body

## 訳に自信の無いキー・文脈が分からず推測したキー
- `home.summary.saveLabel`: ja は「保存」ですが、en の「Free saves」に合わせて「Simpan gratis」にしました。画面で何を指すかは未確認です。
- `tripRecords.badge.recording`: 「記録中」を「Mencatat」にしました。
- `tripRecords.badge.readOnly`: 「新規記録不可」を「Tanpa catatan baru」にしました。
- `translation.clear`: 「クリア」を「Bersihkan」にしました。iOS の標準は「Hapus」ですが、削除と区別するため変えました。
- `proplus.place.coord.none`: ja は「現在地を入れる」とボタン名を引用していますが、en に合わせて引用符なしの「lokasi saat ini」にしました。ボタン `proplus.place.fillHere` は「Gunakan lokasi saat ini」です。
- `appInfo.iconMark`: 「旅」を、アプリ名の頭文字「K」にしました。
- 一部のキーは、短さを優先して意味を少し変えました（`home.candidates.showLess` は「Ringkas」など。元の「Tampilkan lebih sedikit」より簡潔）。
- 用語の使い分けを揃えたもの
  - `tripList.month` は「Bulan {month}」にしました。
  - 「記録中の旅行」は表の見出しでは「Perjalanan aktif」、文中では「perjalanan yang sedang dicatat」で揃えました。
  - 「通訳」を「terjemahan suara」と「menerjemahkan」で訳しました。
- 「Pulihkan pembelian」「Langganan」など iOS 標準の用語は、記憶に基づく推測です。
- 「Mandarin (Tradisional/Sederhana)」は、iOS の言語表記に合わせた推測です。
- 「Ketentuan Layanan」（利用規約）は、短くするために選びました。「Ketentuan Penggunaan」の方が ja の直訳に近いです。

## 母語話者の確認はしていません
AI による訳で、母語話者の確認も実機の画面での文字切れ確認もしていません。次の確認が必要です。
- 母語話者による確認（H-GX07 の対象）
- tsc の型検査（発注書で実行禁止のため未実施）
- 辞書の登録（別の担当）

## 懸念
- 法務・課金・プライバシーのキーは、ja の内容に忠実に訳したつもりです。公開前に母語話者か専門家の確認が要ります。
- `proplus.action.note.upgrade` の日割り返金（「prorata harian」）と、`aiTranslate.consent.body` の Anthropic 側の保存・学習の説明は、特に正確さが重要です。
- 他言語の辞書（th.ts、es.ts など）が執筆中のため、その言語の検査は私の範囲外です。
