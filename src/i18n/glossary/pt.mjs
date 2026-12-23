// 用語表（pt・ブラジルの語彙）。形と規則は src/i18n/glossary/README.md。確認資料：design/i18n-review/pt.md の「用語の対応表」。
// allow は語幹（活用・性数に当たる）。
export default {
  terms: [
    { ja: '履歴', allow: ['histórico'] },
    { ja: '記録(?!中)', allow: ['registr'] },
    { ja: '記録中', allow: ['em andamento', 'registrando'] },
    { ja: 'メモ', allow: ['nota'] },
    { ja: '候補', allow: ['candidat'] },
    { ja: '購入済み', allow: ['comprad'] },
    { ja: '保存', allow: ['salv'] },
    { ja: '端末', allow: ['aparelho'] },
    { ja: '値札', allow: ['etiqueta'] },
    { ja: 'カテゴリ', allow: ['categori'] },
    { ja: '未分類', allow: ['sem categoria'] },
    { ja: '分析', allow: ['anális', 'analis'] },
    { ja: '商品', allow: ['produto'] },
    { ja: '旅行', allow: ['viag'] },
    { ja: 'アクティブ', allow: ['ativ'] },
    // 「旅レートカメラ」（アプリ名）の「レート」は別の語ではない
    { ja: '(?<!旅)レート', allow: ['taxa', 'câmbio'] },
    { ja: '為替', allow: ['câmbio'] },
    { ja: '通貨', allow: ['moeda'] },
    { ja: '予算', allow: ['orçamento'] },
    // 「換算額」（換算した金額）は valor で言う。それ以外の「換算」は conversão／converter
    { ja: '換算(?!額)', allow: ['convers', 'convert'] },
    { ja: '換算額', allow: ['valor', 'valores'] },
    { ja: '国内', allow: ['nacion'] },
    { ja: '開始日', allow: ['data de início'] },
    { ja: '終了日', allow: ['data de término'] },
    { ja: '合計', allow: ['total', 'totais'] },
    // 「終了日」は上で別に見る
    { ja: '終了(?!日)', allow: ['encerr', 'ao fim'] },
    { ja: '復元', allow: ['restaur'] },
    { ja: 'アーカイブ', allow: ['arquiv'] },
    { ja: '削除', allow: ['apag'] },
    { ja: '編集', allow: ['edit', 'ediç'] },
    { ja: '追加', allow: ['adicion'] },
    { ja: '選択', allow: ['selecion', 'escolh'] },
    { ja: '手入力', allow: ['manual'] },
    { ja: '上限', allow: ['limite'] },
    { ja: '無制限', allow: ['ilimitad', 'sem limite'] },
    { ja: '書き出し', allow: ['export'] },
    { ja: '翻訳(?![元先])', allow: ['traduç', 'traduz'] },
    { ja: '翻訳元', allow: ['origem'] },
    { ja: '翻訳先', allow: ['destino'] },
    // 「読み取り」は ler／leitura。短い語幹（ler・lid）は Alertas・lidar などにも当たるので、語の形で並べる
    { ja: '読み取', allow: ['leitura', 'lido', 'lida', 'lend', 'ler ', ' ler', 'leia', 'lê '] },
    { ja: '相手の言語', allow: ['interlocutor'] },
    // 「明るい場所」「電波の良い場所」は where の意味（lugar・onde）なので除く
    { ja: '(?<!明るい|良い)場所', allow: ['local', 'locai'] },
    // 「旅行の予定」（機能名）は次の行で別に見る
    { ja: '(?<!旅行の)予定', allow: ['evento'] },
    { ja: '旅行の予定', allow: ['agenda'] },
    { ja: '写真', allow: ['foto'] },
    // Google カレンダーの pt-BR の公式名は Google Agenda
    { ja: 'カレンダー', allow: ['calendário', 'google agenda'] },
    { ja: '契約', allow: ['assin'] },
    { ja: 'プラン', allow: ['plano'] },
    { ja: '無料版', allow: ['gratuito', 'grátis'] },
    { ja: '無料', allow: ['grátis', 'gratuit'] },
    { ja: '買い物マップ', allow: ['mapa de compras'] },
    { ja: '利用枠', allow: ['cota'] },
    { ja: 'AI ?翻訳', allow: ['tradução por ia'] },
  ],
  // 例外：その用語だけ、そのキーは見ない（意味が違う・言い換えが正しい所）
  except: {
    '候補': {
      'home.toast.memoTooLong.candidate': 'メモ候補の「候補」＝入力の提案（sugestão）。状態の「候補」（candidato）ではない',
      'home.memo.candidatesLabel': '同上（Sugestões de nota）',
    },
    '購入済み': {
      'purchaseConfirm.alert.failed.body': '「購入済みの場合は」＝購入していた場合（Se você já comprou）。状態の「購入済み」ではない',
      'proplus.result.failed.body': '同上',
      'proplus.place.records.help': '「買い物候補・購入済みの記録」＝registros de candidatos de compra e de compras（購入済みを compras で言う。candidato と対）',
    },
    '保存': {
      'home.photo.newCandidate.keep': '「今の保存写真を使う」＝Manter a foto atual（写真を残す動作。salvar を重ねない）',
      'pro.feature.saves.title': '「保存件数の上限」＝limite de registros（保存した件数を registros で言う）',
      'currentPlan.pro.body': '「保存無制限」＝registros ilimitados（保存した件数を registros で言う）',
      'currentPlan.pro.bodyMonthly': '同上',
      'currentPlan.pro.bodyAnnual': '同上',
      'currentPlan.free.body': '「保存{saves}件」＝até {saves} registros（同上。gx17-agreement が守る文なので書き換えない）',
      'saveLimit.title': '「保存上限」＝limite de registros（同上）',
      'proplus.result.success.body': '「保存件数の無制限」＝registros ilimitados（同上）',
      'dataManagement.note.local.body': '「端末内にのみ保存」＝ficam armazenados somente neste aparelho（置き場所の話は armazenar）',
      'help.faq.data.q': '同上（どこに保存されますか＝Onde meus dados são armazenados?）',
      'help.faq.data.a': '同上（ficam armazenados somente neste aparelho）',
      'aiTranslate.consent.body': '「サーバーに保存しません」＝não guarda（置き場所の話は guardar。同意の文なので書き換えない）',
    },
    '未分類': {
      'calendar.noTrip': 'ja は同じ語を借りているが「旅行の無い日／記録」の意味（Sem viagem）',
    },
    '旅行': {
      'converter.domesticSubtitle': '「国内旅行の買い物」＝compras nacionais（viagem を重ねない）',
      'converter.domesticSubtitle.jpy': '同上',
    },
    '換算(?!額)': {
      'converter.result.foreign': '「外貨換算」＝Em moeda local（見出し。conversão を名詞で重ねない）',
      'smartCamera.toggle.on': '「翻訳・円換算 ON」＝Traduzir e ienes: ativado（ボタンの短い表記）',
      'smartCamera.toggle.off': '「翻訳・円換算 OFF」＝Traduzir e ienes: desativado（同上）',
    },
    '終了(?!日)': {
      'proplus.event.endTz.label': '予定の終わりの時刻・時刻帯の「終了」（H-X56）。旅行などを閉じる「終了」とは別の語',
      'proplus.event.error.endTimeRequired': '予定の終わりの時刻・時刻帯の「終了」（H-X56）。旅行などを閉じる「終了」とは別の語',
      'proplus.event.error.endTimeRequiredSwitch': '予定の終わりの時刻・時刻帯の「終了」（H-X56）。旅行などを閉じる「終了」とは別の語',
      'proplus.event.error.startTimeRequired': '予定の終わりの時刻・時刻帯の「終了」（H-X56）。旅行などを閉じる「終了」とは別の語',
      'proplus.event.error.endBeforeStartHint': '予定の終わりの時刻・時刻帯の「終了」（H-X56）。旅行などを閉じる「終了」とは別の語',
      'proplus.event.error.endTzInvalid': '予定の終わりの時刻・時刻帯の「終了」（H-X56）。旅行などを閉じる「終了」とは別の語',
      'proplus.event.timeZonesNote': '予定の終わりの時刻・時刻帯の「終了」（H-X56）。旅行などを閉じる「終了」とは別の語',
      'proplus.event.calendarEndNote': '予定の終わりの時刻・時刻帯の「終了」（H-X56）。旅行などを閉じる「終了」とは別の語',
      'proplus.intro.free': '「終了後は」＝Depois（期間の終わりを指す言い換え。gx17-agreement が守る文）',
      'proplus.intro.paid': '同上',
      'proplus.intro.paidPerPeriod': '同上',
      'proplus.event.error.endFormat': '予定の「終了」（終わりの時刻）＝Término（名詞。開始 início と対。終了日の data de término と同じ語根）',
      'proplus.event.error.endBeforeStart': '同上',
      'proplus.event.end.label': '同上',
    },
    '選択': {
      'voiceSelect.empty': '「選択できる音声がありません」＝Nenhuma voz disponível（形容詞で言い換え）',
    },
    '翻訳元': {
      'translation.lang.source': '短い見出し「De」（翻訳先の「Para」と対）',
    },
    '翻訳先': {
      'translation.lang.target': '短い見出し「Para」（翻訳元の「De」と対）',
    },
    '読み取': {
      'camera.scan': 'ボタンの短い表記「Ler」（動詞の原形1語）',
    },
    '(?<!旅行の)予定': {
      'proplus.event.delete.body': '「追加済みの予定は」＝Se você já o adicionou（代名詞）',
    },
    'プラン': {
      'pro.pricing.title': '「料金プラン」の見出し＝Preços（plano を重ねない）',
    },
  },
};
