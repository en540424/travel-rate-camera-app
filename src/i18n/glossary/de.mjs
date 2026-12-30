/**
 * de（ドイツ語）の用語表（GX-17）。確認資料：design/i18n-review/de.md の「用語の対応表」。
 * allow は語幹（活用・複数形・複合語の中の語幹にも当たる。大文字小文字は区別しない）。
 * 3文字以下の語幹は使わない（短い語は空白・ハイフン付きの形で書く）。ja は別の語を巻き込まないよう lookbehind・lookahead で切り分けている。
 */
export default {
  terms: [
    // ── 記録まわり ──
    { ja: '履歴', allow: ['verlauf'] },
    // 「記録」。名詞＝Eintrag、動詞（記録する）＝erfassen。「記録中」は別の語として次の行で見る
    { ja: '記録(?!中)', allow: ['eintrag', 'einträg', 'erfass'] },
    { ja: '記録中', allow: ['aktiv', 'laufend'] },
    // 「メモ」。「メモ候補」（入力の提案）は Notizvorschlag なので別の語として見る
    { ja: 'メモ(?!候補)', allow: ['notiz'] },
    // 状態の「候補」＝Kandidat。「価格候補」（Preiskandidat）・「メモ候補」（Notizvorschlag）は別の語
    { ja: '(?<!価格|メモ)候補', allow: ['kandidat'] },
    { ja: '価格候補', allow: ['preiskandidat'] },
    { ja: 'メモ候補', allow: ['notizvorschl'] },
    { ja: '購入済み', allow: ['gekauft'] },
    { ja: '保存', allow: ['speicher', 'sichern', 'gesichert'] },
    { ja: '値札', allow: ['preisschild'] },
    { ja: 'カテゴリ', allow: ['kategorie'] },
    { ja: '未分類', allow: ['ohne kategorie'] },
    { ja: '分析', allow: ['analys'] },
    { ja: '商品', allow: ['produkt'] },
    // ── 旅行・通貨・レート ──
    { ja: '旅行', allow: ['reise'] },
    { ja: 'アクティブ', allow: ['aktiv'] },
    // 「旅レートカメラ」はアプリ名（固有名）なので除く。「為替レート」は次の行で Wechselkurs を見る
    { ja: '(?<!旅)レート', allow: ['kurs'] },
    { ja: '為替', allow: ['wechselkurs'] },
    { ja: '通貨', allow: ['währung'] },
    { ja: '予算', allow: ['budget'] },
    { ja: '換算', allow: ['umrechn', 'umgerechn'] },
    { ja: '国内', allow: ['inland'] },
    { ja: '開始日', allow: ['startdatum'] },
    { ja: '終了日', allow: ['enddatum'] },
    { ja: '合計', allow: ['summe'] },
    // ── 状態・操作 ──
    // 旅行・通訳・接続を閉じる「終了」＝beenden。予定の終了時刻・期間の終わり（Ende）・「終了後は」（danach）は別の語として下で見る
    { ja: '終了(?!日|の形式|は開始|（任意）|時|後は)', allow: ['beend', 'archiv'] },
    { ja: '終了(の形式|は開始|（任意）|時)', allow: [' ende', 'ende ('] },
    { ja: '終了後は', allow: ['danach'] },
    { ja: '復元', allow: ['wiederherstell', 'wiederhergestellt'] },
    { ja: 'アーカイブ', allow: ['archiv'] },
    { ja: '削除', allow: ['lösch'] },
    { ja: '編集', allow: ['bearbeit'] },
    { ja: '追加', allow: ['hinzu'] },
    { ja: '選択', allow: ['wähl', 'auswahl'] },
    { ja: '手入力', allow: ['manuell'] },
    { ja: '上限', allow: ['limit'] },
    { ja: '無制限', allow: ['unbegrenzt'] },
    { ja: '書き出し', allow: ['export'] },
    { ja: '再開', allow: ['fortsetz', 'fortgesetzt'] },
    // ── 翻訳・読み取り ──
    { ja: '翻訳(?![元先])', allow: ['übersetz'] },
    { ja: '翻訳元', allow: ['ausgangssprache', 'ausgangs-'] },
    { ja: '翻訳先', allow: ['zielsprache'] },
    { ja: 'AI翻訳', allow: ['ki-übersetz'] },
    { ja: '通訳', allow: ['dolmetsch'] },
    // 価格・値札・メニューをカメラで読み取る＝scannen。写真の「文章」を文字にする場面は lesen（言い分ける）
    { ja: '(?<!写真から|写真の文字を|文字を|段落ごとに)読み取(?!った原文)', allow: ['scan'] },
    { ja: '(写真から|写真の文字を|文字を|段落ごとに)読み取|読み取った原文', allow: ['lesen', 'gelesen', 'liest', 'lese '] },
    { ja: '相手の言語', allow: ['gegenüber'] },
    { ja: '利用枠', allow: ['kontingent'] },
    // ── 場所・予定・写真・カレンダー ──
    // 「場所」＝Ort（「明るい場所」「電波の良い場所」も Ort）。3文字の語幹は使わないので、単独の見出し「場所」（Ort）は別に見る
    { ja: '場所(?!$)', allow: [' ort', '„ort', 'ort für', 'ort hinzu', 'ort bearb', 'ort (', 'ort nicht'] },
    { ja: '^場所$', allow: ['ort'] },
    { ja: '現在地', allow: ['standort'] },
    { ja: '買い物マップ', allow: ['einkaufskarte'] },
    // 「予定」＝Termin。機能名「旅行の予定」は Reiseplan。予定1件を指す文（「旅行の予定（{kind}）」「旅行の予定を登録」）は Termin なので除く
    { ja: '(?<!旅行の)予定|予定(?=はもう)', allow: ['termin'] },
    { ja: '旅行の予定(?!（\\{kind\\}）|を登録|はもう)', allow: ['reiseplan'] },
    { ja: '写真', allow: ['foto'] },
    // 「Googleカレンダー」は固有名（Google Kalender）
    { ja: 'カレンダー', allow: ['kalender'] },
    // ── 端末・設定・通信 ──
    { ja: '端末', allow: ['gerät'] },
    { ja: '設定(?=アプリ|タブ|画面|から|で(?!き))|^設定$', allow: ['einstellung'] },
    { ja: 'サーバー', allow: ['server'] },
    { ja: 'エラー', allow: ['fehler'] },
    { ja: '金額', allow: ['betrag', 'beträg'] },
    // ── 契約・プラン ──
    { ja: '契約', allow: [' abo', '-abo', 'abo-', 'abo ', 'abonn'] },
    // 「プラン」＝Tarif。「無料プラン」は Gratisversion、「料金プラン」は Preise
    { ja: '(?<!無料|料金)プラン', allow: ['tarif'] },
    { ja: '無料プラン', allow: ['gratisversion'] },
    { ja: '料金プラン', allow: ['preise', 'tarif'] },
    { ja: '無料版', allow: ['gratisversion'] },
    { ja: '無料', allow: ['gratis', 'kostenlos'] },
  ],
  except: {
    '終了(?!日|の形式|は開始|（任意）|時|後は)': {
      'proplus.event.end.name': '読むだけの欄の名前（予定の終わりの時刻・時刻帯の「終了」）。旅行などを閉じる「終了」とは別の語',
      'proplus.event.endTz.name': '読むだけの欄の名前（予定の終わりの時刻・時刻帯の「終了」）。旅行などを閉じる「終了」とは別の語',
      'proplus.event.endTz.label': '予定の終わりの時刻・時刻帯の「終了」（H-X56）。旅行などを閉じる「終了」とは別の語',
      'proplus.event.error.endTimeRequired': '予定の終わりの時刻・時刻帯の「終了」（H-X56）。旅行などを閉じる「終了」とは別の語',
      'proplus.event.error.endTimeRequiredSwitch': '予定の終わりの時刻・時刻帯の「終了」（H-X56）。旅行などを閉じる「終了」とは別の語',
      'proplus.event.error.startTimeRequired': '予定の終わりの時刻・時刻帯の「終了」（H-X56）。旅行などを閉じる「終了」とは別の語',
      'proplus.event.error.endBeforeStartHint': '予定の終わりの時刻・時刻帯の「終了」（H-X56）。旅行などを閉じる「終了」とは別の語',
      'proplus.event.error.endTzInvalid': '予定の終わりの時刻・時刻帯の「終了」（H-X56）。旅行などを閉じる「終了」とは別の語',
      'proplus.event.timeZonesNote': '予定の終わりの時刻・時刻帯の「終了」（H-X56）。旅行などを閉じる「終了」とは別の語',
      'proplus.event.calendarEndNote': '予定の終わりの時刻・時刻帯の「終了」（H-X56）。旅行などを閉じる「終了」とは別の語',
    },
    '記録(?!中)': {
      'pro.hero.title': '「旅の記録を、もっと自由に。」＝Halte deine Reisen noch freier fest.（キャッチコピー。festhalten で言い換え）',
    },
    '(?<!価格|メモ)候補': {
      'home.toast.memoTooLong.candidate': '「メモ候補」の候補＝入力の提案（Vorschlag）。状態の「候補」ではない',
    },
    '保存': {
      'analytics.summary.totalCount': '「保存件数」＝Einträge gesamt（集計の短い見出し。件数なので記録の数）',
      'home.photo.newCandidate.keep': '「今の保存写真を使う」＝Aktuelles Foto behalten（写真を残す動作）',
      'home.summary.saveLabel': '無料枠の保存数の見出し「Free saves」＝Freie Plätze（短い見出し。要・母語話者の確認）',
      'itemEdit.photo.title': '「保存写真」＝Foto（写真の編集画面の短い題。写真は保存済みが前提）',
      'currentPlan.free.body': '「保存{saves}件」＝{saves} Einträge（件数。gx17-agreement が守る文なので直さない）',
    },
    '未分類': {
      'calendar.noTrip': 'ja は同じ語を借りているが「旅行の無い日／記録」の意味（Keine Reise）',
    },
    '旅行': {
      'trip.action.edit': '「旅行を編集」＝Bearbeiten（旅行カードのボタンの短い表記。旅行は文脈で分かる）',
      'converter.domesticSubtitle': '「国内旅行の買い物」＝Inlandskäufe（Reise を重ねない）',
      'converter.domesticSubtitle.jpy': '同上',
      'tripRecords.button.editResume': '「旅行の編集・再開」＝Bearbeiten / fortsetzen（ボタンの短い表記。旅行は画面の文脈で分かる）',
    },
    '換算': {
      'liveTranslation.list.prices': '「見えている価格（円換算）」＝Sichtbare Preise (in Yen)（見出し。umgerechnet を足さない）',
      'converter.result.foreign': '「外貨換算」＝In Landeswährung（見出し。Umrechnung を名詞で重ねない）',
      'smartCamera.toggle.on': '「翻訳・円換算 ON」＝Übersetzen & Yen EIN（ボタンの短い表記）',
      'smartCamera.toggle.off': '同上（OFF）',
    },
    '追加': {
      'home.memo.addedLabel': '「追加済みメモ」＝Gewählte Notizen（選んで追加した提案の見出し。短い表記）',
      'itemEdit.photo.add': '「写真を追加」＝Foto ergänzen（ボタンの短い表記）',
      'calendar.proPlus.add': '「予定を追加」＝Neuer Termin（＋ボタンの短い表記）',
      'proplus.schedule.add': '同上',
    },
    '選択': {
      'voiceSelect.empty': '「選択できる音声がありません」＝Keine Stimmen … verfügbar（形容詞で言い換え）',
    },
    '翻訳元': {
      'translation.lang.source': '短い見出し「Von」（翻訳先の「Nach」と対）',
    },
    '翻訳先': {
      'translation.lang.target': '短い見出し「Nach」（翻訳元の「Von」と対）',
    },
    '通訳': {
      'aiTranslation.closed.sessionLimit': '「1回の通訳の長さの上限」＝Limit für die Dauer pro Sitzung（Sitzung で言い換え。en と同じ）',
    },
    '(?<!旅行の)予定|予定(?=はもう)': {
      'proplus.event.delete.body': '「追加済みの予定は」＝Wenn du ihn schon … hinzugefügt hast（代名詞）',
    },
    '無料版': {
      'proFeatures.lead': '「無料版とProの違い」＝Gratis vs. Pro（プラン名の見出し）',
      'proplusPlans.head.free': '表の列見出し（Gratis。version を重ねない）',
    },
  },
};
