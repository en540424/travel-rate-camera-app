# 用語表（9言語）を作った時に残した点：母語話者の確認で見てほしい所（2026-12-03）

用語表（`src/i18n/glossary/<言語>.mjs`）は「同じ ja の語に別の訳が付く揺れ」を機械で止める番人で、訳の正しさは見ない。
ここは、用語表を作った時に **AI が直さずに残した所・判断に迷った所**の一覧。訳は AI の訳で、母語話者の確認は未（H-X08）。

## 用語表の規模

| 言語 | 用語 | 例外のキー | 辞書を直した所 |
|---|---|---|---|
| zh-Hans | 57 | 5 | 3 |
| th | 57 | 10 | 7 |
| vi | 57 | 20 | 1 |
| es | 52 | 28 | 20 |
| pt | 53 | 36 | 7 |
| it | 53 | 27 | 16 |
| fr | 67 | 33 | 14 |
| de | 67 | 27 | 12 |
| id | 64 | 22 | 6 |

## 全言語に共通

- **`calendar.noTrip`**：ja の値は「未分類」で `category.uncategorized` と同じ文字列。en・ko・zh-Hant は「旅行なし」の意味で訳している。新しい9言語がどちらの意味で訳したかを確認する（zh-Hans は「未分类」＝誤訳の疑い）
- **直しで長くなった見出し・アラートの題**（ボタンとタブ名は長くしていない）：`dataManagement.alert.partial.title`（es・it・fr・de）・`trip.form.preview.title`（es）・`csv.header.entryDate`（fr）。文字切れは実機確認（TEST_CHECKLIST #132）で見る
- **同意の文・無料版の上限の文・お試し価格の文は、用語の統一のためには書き換えていない**（`gx17-agreement.test.mjs` が守る。用語表では例外にしてある）

## 言語ごと

### zh-Hans
- 「新增」（`tripRecords.badge.readOnly`・`proplusPlans.hero.body`）：大陸でも通じるが、台湾寄りの語彙の疑い
- `aiTranslate.voice.playing` の「麦克风的声音」：外部送信の約束の文なので「语音」へ狭めていない
- 「音声」の訳語：確認資料の対応表に無いので、辞書の多数派の「语音」を用語表にした

### th
- 「記録」：名詞は รายการ、動詞は บันทึก（「保存」と同じ語になる）
- `โควตา`（利用枠）の綴り：辞書は `โควตา` で統一（`โควต้า` は 0 件）

### vi
- 「保存件数」を「số bản ghi」と言っている4キー（`pro.active.body`・`pro.hero.body`・`purchaseComplete.body`・`currentPlan.free.body`）：課金・プランの文なので直していない
- 用語表の訳語に単音節の短い語（`lịch`・`ảnh`・`sửa`・`xóa`・`gói`・`ghi`）があり、別の語の一部にも当たる（検査が弱い）
- `proplus.intro.*`：「終了後は」を「Sau đó」と言い換えている

### es
- 通訳の終了の文（`aiTranslation.closed.*` の11キー）を「Terminó／ha terminado」から「Finalizó／ha finalizado」へ寄せた。語の選び方の確認
- `trip.form.name.label`：「旅行名」を「Nombre」と短く言っている

### pt（ブラジルの語彙）
- ポルトガル（pt-PT）の語彙の混入は見つからなかった（ecrã・telemóvel・utilizador・ficheiro など 0 件）
- 「保存した件数」を「registros」と言う7キー・置き場所の意味の「armazenados」3キーは意味の違いとして例外

### it
- 「利用枠」は辞書が「limite mensile」と言っているので、用語表も `limite`（確認資料の `quota` は辞書に 0 件）
- `aiTranslate.voice.phase.draining` を「Chiusura…」から「Terminando…」へ。語の選び方の確認
- `proplus.map.card.viewRecord`（「Dettagli」）・`nav.tripRecords`（「Registrazioni」）は短さを優先

### fr
- `Google Calendar`：フランス語の正式名は「Google Agenda」（確認資料の指摘）。未修正
- 「手入力で記録」を `Saisie manuelle` にまとめた3キー

### de
- `home.summary.saveLabel` の「Freie Plätze」：ja の「保存」1語からの推測訳
- `purchaseRestore.note.title`：「Klappt es nicht?」から「Wiederherstellung nicht möglich?」へ（復元の語を入れた。課金まわり。意味は変えていない）
- 用語表の「旅行」の `reise` は `Preise` にも当たる（それだけで通っているキーは無いことは確認済み）

### id
- `purchaseConfirm.autoRenew.note` の「periode berakhir」：確認資料は Berakhir を使わない方針だが、課金の文で自然な言い方なので未修正
- `translation.clear` の「Bersihkan」：iOS の標準は「Hapus」。ただし「削除」ではなく「クリア」
