// 用語表（it）。形と規則は src/i18n/glossary/README.md。確認資料：design/i18n-review/it.md の「用語の対応表」。
// allow は語幹（活用・性数に当たる）。
export default {
  terms: [
    { ja: '履歴', allow: ['cronologia'] },
    { ja: '記録(?!中)', allow: ['registr'] },
    { ja: '記録中', allow: ['in corso', 'registrando'] },
    { ja: 'メモ', allow: ['nota', 'note'] },
    { ja: '候補', allow: ['da valutare', 'rilevat'] },
    { ja: '購入済み', allow: ['acquistat'] },
    { ja: '保存', allow: ['salv'] },
    { ja: '端末', allow: ['dispositivo'] },
    { ja: '値札', allow: ['cartellin'] },
    { ja: 'カテゴリ', allow: ['categori'] },
    { ja: '未分類', allow: ['senza categoria'] },
    { ja: '分析', allow: ['analisi', 'analizz'] },
    { ja: '商品', allow: ['prodott'] },
    { ja: '旅行', allow: ['viagg'] },
    { ja: 'アクティブ', allow: ['attiv'] },
    // 「旅レートカメラ」（アプリ名）の「レート」は別の語ではない
    { ja: '(?<!旅)レート', allow: ['tass', 'cambio'] },
    { ja: '為替', allow: ['cambio'] },
    { ja: '通貨', allow: ['valut'] },
    { ja: '予算', allow: ['budget'] },
    // 「換算額」（換算した金額）は importo で言う。それ以外の「換算」は conversione／convertire
    { ja: '換算(?!額)', allow: ['convers', 'convert'] },
    { ja: '換算額', allow: ['importo', 'importi'] },
    { ja: '国内', allow: ['nazional'] },
    { ja: '開始日', allow: ['data di inizio'] },
    { ja: '終了日', allow: ['data di fine'] },
    { ja: '合計', allow: ['total'] },
    // 「終了日」は上で別に見る
    { ja: '終了(?!日)', allow: ['termin', 'alla fine'] },
    { ja: '復元', allow: ['ripristin'] },
    { ja: 'アーカイブ', allow: ['archivi'] },
    { ja: '削除', allow: ['elimin'] },
    { ja: '編集', allow: ['modific'] },
    { ja: '追加', allow: ['aggiung', 'aggiunt'] },
    { ja: '選択', allow: ['selezion', 'scegli', 'scelt'] },
    { ja: '手入力', allow: ['a mano', 'manual'] },
    { ja: '上限', allow: ['limite'] },
    { ja: '無制限', allow: ['illimitat', 'senza limit'] },
    { ja: '書き出し', allow: ['esport'] },
    { ja: '翻訳(?![元先])', allow: ['traduz', 'tradott', 'tradur', 'traduc'] },
    { ja: '翻訳元', allow: ['origine'] },
    { ja: '翻訳先', allow: ['destinazione'] },
    { ja: '読み取', allow: ['scansion', 'scansiona', 'legg', 'lett'] },
    { ja: '相手の言語', allow: ['interlocutore'] },
    // 「明るい場所」「電波の良い場所」は where の意味（posto・dove）なので除く
    { ja: '(?<!明るい|良い)場所', allow: ['luogo', 'luoghi'] },
    { ja: '(?<!旅行の)予定|予定(?=はもう)', allow: ['evento', 'event'] },
    { ja: '旅行の予定(?!はもう)', allow: ['programma'] },
    { ja: '写真', allow: ['foto'] },
    { ja: 'カレンダー', allow: ['calendar'] },
    { ja: '契約', allow: ['abbon'] },
    { ja: 'プラン', allow: ['piano', 'piani'] },
    { ja: '無料版', allow: ['gratuit', 'gratis'] },
    { ja: '無料', allow: ['gratis', 'gratuit'] },
    { ja: '買い物マップ', allow: ['mappa acquisti'] },
    // イタリア語は「利用枠」を limite（mensile／di utilizzo）で言う（quota は使っていない）
    { ja: '利用枠', allow: ['limite'] },
    { ja: 'AI ?翻訳', allow: ['traduzione ia', 'con l’ia'] },
  ],
  // 例外：その用語だけ、そのキーは見ない（意味が違う・言い換えが正しい所）
  except: {
    'メモ': {
      'home.memo.candidatesLabel': '「メモ候補」＝入力の提案（Suggerimenti）。メモの言い換え',
    },
    '記録(?!中)': {
      'tripRecords.badge.readOnly': '「新規記録不可」＝Sola lettura（バッジの短い表記。記録を重ねない）',
      'proplus.map.card.viewRecord': '「記録を見る」＝Dettagli（地図のカードのボタン。短い表記を保つ）',
    },
    '候補': {
      'home.toast.memoTooLong.candidate': 'メモ候補の「候補」＝入力の提案（suggerimento）。状態の「候補」ではない',
      'home.memo.candidatesLabel': '同上（Suggerimenti）',
      'home.candidates.view': '「候補を見る」＝Vedi i prezzi（価格候補の見出し Prezzi rilevati の短い言い換え。ボタンの短い表記）',
    },
    '保存': {
      'home.photo.newCandidate.keep': '「今の保存写真を使う」＝Tieni la foto attuale（写真を残す動作。salvare を重ねない）',
    },
    '端末': {
      'proplus.event.calendar.addDevice': '「端末のカレンダーに追加」＝Aggiungi al calendario（ボタンの短い表記。Google カレンダーで追加するボタンと対）',
    },
    '未分類': {
      'calendar.noTrip': 'ja は同じ語を借りているが「旅行の無い日／記録」の意味（Nessun viaggio）',
    },
    '旅行': {
      'converter.domesticSubtitle': '「国内旅行の買い物」＝acquisti nazionali（viaggio を重ねない）',
      'converter.domesticSubtitle.jpy': '同上',
      'nav.tripRecords': '「旅行の記録」＝タブの短い表記 Registrazioni',
    },
    '換算(?!額)': {
      'converter.result.foreign': '「外貨換算」＝In valuta locale（見出し。conversione を名詞で重ねない）',
      'smartCamera.toggle.on': '「翻訳・円換算 ON」＝Traduci e yen ON（ボタンの短い表記）',
      'smartCamera.toggle.off': '「翻訳・円換算 OFF」＝Traduci e yen OFF（同上）',
    },
    '終了(?!日)': {
      'proplus.event.end.name': '読むだけの欄の名前（予定の終わりの時刻・時刻帯の「終了」）。旅行などを閉じる「終了」とは別の語',
      'proplus.event.endTz.name': '読むだけの欄の名前（予定の終わりの時刻・時刻帯の「終了」）。旅行などを閉じる「終了」とは別の語',
      'proplus.event.calendarEndNote': '予定の終わりの時刻・時刻帯の「終了」（H-X56）。旅行などを閉じる「終了」とは別の語',
      'proplus.event.endTz.label': '予定の終わりの時刻・時刻帯の「終了」（H-X56）。旅行などを閉じる「終了」とは別の語',
      'proplus.event.error.endTimeRequired': '予定の終わりの時刻・時刻帯の「終了」（H-X56）。旅行などを閉じる「終了」とは別の語',
      'proplus.event.error.endTimeRequiredSwitch': '予定の終わりの時刻・時刻帯の「終了」（H-X56）。旅行などを閉じる「終了」とは別の語',
      'proplus.event.error.startTimeRequired': '予定の終わりの時刻・時刻帯の「終了」（H-X56）。旅行などを閉じる「終了」とは別の語',
      'proplus.event.error.endTzInvalid': '予定の終わりの時刻・時刻帯の「終了」（H-X56）。旅行などを閉じる「終了」とは別の語',
      'proplus.event.timeZonesNote': '予定の終わりの時刻・時刻帯の「終了」（H-X56）。旅行などを閉じる「終了」とは別の語',
      'proplus.event.error.endFormat': '予定の「終了」（終わりの時刻）＝Fine（名詞。開始 inizio と対）',
      'proplus.event.error.endBeforeStart': '同上',
      'proplus.event.end.label': '同上',
    },
    '選択': {
      'voiceSelect.empty': '「選択できる音声がありません」＝Nessuna voce disponibile（形容詞で言い換え）',
    },
    '翻訳元': {
      'translation.lang.source': '短い見出し「Da」（翻訳先の「A」と対）',
    },
    '翻訳先': {
      'translation.lang.target': '短い見出し「A」（翻訳元の「Da」と対）',
    },
    '読み取': {
      'home.ocrPreview.current': '「読み取り結果」の「結果」だけで言う（Risultato attuale）',
      'home.ocrPreview.new': '同上（Nuovo risultato）',
      'home.ocrPreview.keepPrevious': '「前の読み取りを残す」＝Tieni la precedente（代名詞）',
      'home.ocrPreview.useNew': '「新しい読み取りを使う」＝Usa la nuova（代名詞）',
    },
    '(?<!旅行の)予定|予定(?=はもう)': {
      'proplus.event.delete.body': '「追加済みの予定は」＝Se l’hai già aggiunto（代名詞）',
    },
    'プラン': {
      'pro.pricing.title': '「料金プラン」の見出し＝Prezzi（piano を重ねない）',
    },
  },
};
