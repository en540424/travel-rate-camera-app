// 用語表（es）。形と規則は src/i18n/glossary/README.md。確認資料：design/i18n-review/es.md の「用語の対応表」。
// allow は語幹（活用・性数に当たる）。アクセントつきの語幹は、アクセントが付く形（guárdalo など）のために別に並べる。
export default {
  terms: [
    { ja: '履歴', allow: ['historial'] },
    { ja: '記録(?!中)', allow: ['registr'] },
    { ja: '記録中', allow: ['en curso', 'registrando'] },
    { ja: 'メモ', allow: ['nota'] },
    { ja: '候補', allow: ['candidat'] },
    { ja: '購入済み', allow: ['comprad'] },
    { ja: '保存', allow: ['guard', 'guárd'] },
    { ja: '値札', allow: ['etiqueta'] },
    { ja: 'カテゴリ', allow: ['categor'] },
    { ja: '未分類', allow: ['sin categor'] },
    { ja: '分析', allow: ['anális', 'analiz'] },
    { ja: '商品', allow: ['producto'] },
    { ja: '旅行', allow: ['viaj'] },
    { ja: 'アクティブ', allow: ['activ'] },
    // 「旅レートカメラ」（アプリ名）の「レート」は別の語ではない（アプリ名は訳さず Travel Rate Camera）
    { ja: '(?<!旅)レート', allow: ['cambio'] },
    { ja: '為替', allow: ['cambio'] },
    { ja: '通貨', allow: ['moneda'] },
    { ja: '予算', allow: ['presupuesto'] },
    // 「換算額」（換算した金額）は importe で言う。それ以外の「換算」は conversión／convertir
    { ja: '換算(?!額)', allow: ['convers', 'convert', 'conviert'] },
    { ja: '換算額', allow: ['importe'] },
    { ja: '国内', allow: ['nacional'] },
    { ja: '開始日', allow: ['fecha de inicio'] },
    { ja: '終了日', allow: ['fecha de fin'] },
    { ja: '合計', allow: ['total'] },
    // 「終了日」は上で別に見る
    { ja: '終了(?!日)', allow: ['finaliz', 'finalic', 'al final'] },
    { ja: '復元', allow: ['restaur'] },
    { ja: 'アーカイブ', allow: ['archiv'] },
    { ja: '削除', allow: ['elimin', 'elimín'] },
    { ja: '編集', allow: ['edit'] },
    { ja: '追加', allow: ['agreg', 'agrég'] },
    { ja: '選択', allow: ['selecc', 'eleg', 'elij', 'elig'] },
    { ja: '手入力', allow: ['manual', 'a mano'] },
    { ja: '上限', allow: ['límite'] },
    { ja: '無制限', allow: ['ilimitad', 'sin límite'] },
    { ja: '書き出し', allow: ['export'] },
    { ja: '翻訳(?![元先])', allow: ['traduc', 'tradúc'] },
    { ja: '翻訳元', allow: ['origen'] },
    { ja: '翻訳先', allow: ['destino'] },
    { ja: '読み取', allow: ['escane', 'lee', 'leer', 'lect', 'leíd', 'leyend'] },
    { ja: '相手の言語', allow: ['otra persona'] },
    { ja: '場所', allow: ['lugar'] },
    // 「旅行の予定」（機能名）は次の行で別に見る
    { ja: '(?<!旅行の)予定', allow: ['evento'] },
    { ja: '旅行の予定', allow: ['agenda'] },
    { ja: '写真', allow: ['foto'] },
    { ja: 'カレンダー', allow: ['calendar'] },
    { ja: '契約', allow: ['suscri'] },
    { ja: 'プラン', allow: ['plan'] },
    { ja: '無料版', allow: ['plan gratuito', 'gratis'] },
    { ja: '無料', allow: ['gratis', 'gratuit'] },
    { ja: '買い物マップ', allow: ['mapa de compras'] },
    { ja: '利用枠', allow: ['cupo'] },
    { ja: 'AI ?翻訳', allow: ['traducción con ia'] },
  ],
  // 例外：その用語だけ、そのキーは見ない（意味が違う・言い換えが正しい所）
  except: {
    '候補': {
      'home.toast.memoTooLong.candidate': 'メモ候補の「候補」＝入力の提案（sugerencia）。状態の「候補」（candidato）ではない',
      'home.memo.candidatesLabel': '同上（Sugerencias de nota）',
    },
    '購入済み': {
      'purchaseConfirm.alert.failed.body': '「購入済みの場合は」＝購入していた場合（Si ya hiciste la compra）。状態の「購入済み」ではない',
      'proplus.result.failed.body': '同上',
    },
    '保存': {
      'home.photo.newCandidate.keep': '「今の保存写真を使う」＝Conservar la foto actual（写真を残す動作。guardar を重ねない）',
      'currentPlan.free.body': '「保存{saves}件」＝hasta {saves} registros（保存した件数を registros で言う。gx17-agreement が守る文なので書き換えない）',
    },
    '未分類': {
      'calendar.noTrip': 'ja は同じ語を借りているが「旅行の無い日／記録」の意味（Sin viaje）',
    },
    '旅行': {
      'converter.domesticSubtitle': '「国内旅行の買い物」＝compras nacionales（viaje を重ねない）',
      'converter.domesticSubtitle.jpy': '同上',
      'trip.form.name.label': '「旅行名」＝フォームの短い項目名 Nombre',
    },
    '換算(?!額)': {
      'converter.result.foreign': '「外貨換算」＝En moneda local（見出し。conversión を名詞で重ねない）',
      'smartCamera.toggle.on': '「翻訳・円換算 ON」＝Traducir y yen: activado（ボタンの短い表記）',
      'smartCamera.toggle.off': '「翻訳・円換算 OFF」＝Traducir y yen: desactivado（同上）',
    },
    '合計': {
      'totals.otherHome.title': '「上の合計に含みません」＝no incluidos arriba（動詞で言い換え）',
    },
    '終了(?!日)': {
      'proplus.intro.free': '「終了後は」＝Después（期間の終わりを指す言い換え。gx17-agreement が守る文）',
      'proplus.intro.paid': '同上',
      'proplus.intro.paidPerPeriod': '同上',
      'proplus.event.error.endFormat': '予定の「終了」（終わりの時刻）＝Fin（名詞。開始 Inicio と対）',
      'proplus.event.error.endBeforeStart': '同上',
      'proplus.event.end.label': '同上',
    },
    '選択': {
      'voiceSelect.empty': '「選択できる音声がありません」＝No hay voces disponibles（形容詞で言い換え）',
    },
    '読み取': {
      'home.ocrPreview.current': '「読み取り結果」の「結果」だけで言う（Resultado actual）。読み取りの動詞は前後の画面名で明らか',
      'home.ocrPreview.new': '同上（Nuevo resultado）',
      'home.ocrPreview.keepPrevious': '「前の読み取りを残す」＝Conservar el anterior（代名詞）',
      'home.ocrPreview.useNew': '「新しい読み取りを使う」＝Usar el nuevo（代名詞）',
    },
    '(?<!旅行の)予定': {
      'proplus.event.delete.body': '「追加済みの予定は」＝Si ya lo agregaste（代名詞）',
    },
    '旅行の予定': {
      'proplus.schedule.pickTrip': '「その旅行の予定を登録」＝agregarle eventos',
    },
    'プラン': {
      'pro.pricing.title': '「料金プラン」の見出し＝Precios（plan を重ねない）',
    },
  },
};
