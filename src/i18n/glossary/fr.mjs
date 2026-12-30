/**
 * fr（フランス語）の用語表（GX-17）。確認資料：design/i18n-review/fr.md の「用語の対応表」。
 * allow は語幹（活用・複数形・大文字小文字に当たるように）。ja は別の語を巻き込まないよう lookbehind・lookahead で切り分けている。
 */
export default {
  terms: [
    // ── 記録まわり ──
    { ja: '履歴', allow: ['historique'] },
    // 「記録」。名詞＝enregistrement、動詞（記録する）＝enregistrer。「記録中」は別の語として次の行で見る
    { ja: '記録(?!中)', allow: ['enregistr'] },
    { ja: '記録中', allow: ['actif', 'active'] },
    // 「メモ」。「メモ候補」（入力の提案）は suggestion なので別の語として見る
    { ja: 'メモ(?!候補)', allow: ['note'] },
    // 状態の「候補」＝envisagé。「価格候補」（prix possibles）・「メモ候補」（suggestions）は別の語
    { ja: '(?<!価格|メモ)候補', allow: ['envisag'] },
    { ja: '価格候補', allow: ['prix possible'] },
    { ja: 'メモ候補', allow: ['suggestion'] },
    { ja: '購入済み', allow: ['achet', 'achat'] },
    { ja: '保存', allow: ['enregistr'] },
    { ja: '値札', allow: ['étiquette'] },
    { ja: 'カテゴリ', allow: ['catégor'] },
    { ja: '未分類', allow: ['non classé'] },
    { ja: '分析', allow: ['analys'] },
    { ja: '商品', allow: ['produit'] },
    // ── 旅行・通貨・レート ──
    { ja: '旅行', allow: ['voyage'] },
    { ja: 'アクティブ', allow: ['actif', 'active'] },
    // 「旅レートカメラ」はアプリ名（固有名）なので除く
    { ja: '(?<!旅)レート', allow: ['taux'] },
    { ja: '為替', allow: ['taux de change'] },
    { ja: '通貨', allow: ['devise'] },
    { ja: '予算', allow: ['budget'] },
    { ja: '換算', allow: ['conversion', 'convert'] },
    { ja: '国内', allow: ['national', 'nationaux'] },
    { ja: '開始日', allow: ['date de début'] },
    { ja: '終了日', allow: ['date de fin'] },
    { ja: '合計', allow: ['total', 'totaux'] },
    // ── 状態・操作 ──
    // 旅行・通訳・接続を閉じる「終了」＝terminer。予定の終了時刻・期間の終わり（fin）・「終了後は」（ensuite）は別の語として下で見る
    { ja: '終了(?!日|の形式|は開始|（任意）|時|後は)', allow: ['termin', 'archiv'] },
    { ja: '終了(の形式|は開始|（任意）|時)', allow: ['la fin', 'de fin', 'une fin', 'fin ('] },
    { ja: '終了後は', allow: ['ensuite'] },
    { ja: '復元', allow: ['restaur'] },
    { ja: 'アーカイブ', allow: ['archiv'] },
    { ja: '削除', allow: ['supprim', 'suppress'] },
    { ja: '編集', allow: ['modifi'] },
    { ja: '追加', allow: ['ajout'] },
    { ja: '選択', allow: ['sélect', 'choisi'] },
    { ja: '手入力', allow: ['manuel', 'saisi', 'à la main'] },
    { ja: '上限', allow: ['limite'] },
    { ja: '無制限', allow: ['illimité'] },
    { ja: '書き出し', allow: ['export'] },
    { ja: '再開', allow: ['reprend', 'repris'] },
    // ── 翻訳・読み取り ──
    { ja: '翻訳(?![元先])', allow: ['traduc', 'tradui'] },
    { ja: '翻訳元', allow: ['source'] },
    { ja: '翻訳先', allow: ['cible'] },
    { ja: 'AI翻訳', allow: ['par ia'] },
    { ja: '通訳', allow: ['interprét'] },
    // 価格・値札・メニューをカメラで読み取る＝scan。写真の「文章」を文字にする場面は lire（言い分ける）
    { ja: '(?<!写真から|写真の文字を|文字を|段落ごとに)読み取(?!った原文)', allow: ['scan'] },
    { ja: '(写真から|写真の文字を|文字を|段落ごとに)読み取|読み取った原文', allow: ['lire', 'lecture', 'lisez', ' lu ', ' lus ', ' lue '] },
    { ja: '相手の言語', allow: ['interlocuteur'] },
    { ja: '利用枠', allow: ['quota'] },
    // ── 場所・予定・写真・カレンダー ──
    // 「明るい場所」「電波の良い場所」は endroit（lieu ではない）
    { ja: '(?<!明るい|良い)場所', allow: ['lieu'] },
    { ja: '現在地', allow: ['position actuelle', 'ma position'] },
    { ja: '買い物マップ', allow: ['carte des achats'] },
    // 「予定」＝événement。機能名「旅行の予定」は programme。予定1件を指す文（「旅行の予定（{kind}）」「旅行の予定を登録」）は événement なので除く
    { ja: '(?<!旅行の)予定|予定(?=はもう)', allow: ['événement'] },
    { ja: '旅行の予定(?!（\\{kind\\}）|を登録|はもう)', allow: ['programme'] },
    { ja: '写真', allow: ['photo'] },
    // 「Googleカレンダー」は固有名（Google Calendar のまま）
    { ja: '(?<!Google)カレンダー', allow: ['calendrier'] },
    // ── 端末・設定・通信 ──
    { ja: '端末', allow: ['appareil'] },
    { ja: '設定(?=アプリ|タブ|画面|から|で(?!き))|^設定$', allow: ['réglage'] },
    { ja: 'サーバー', allow: ['serveur'] },
    { ja: 'エラー', allow: ['erreur'] },
    { ja: '金額', allow: ['montant'] },
    // ── 契約・プラン ──
    { ja: '契約', allow: ['abonn'] },
    // 「プラン」＝formule。「Free／無料プラン」は version gratuite、「料金プラン」は tarif、「プランの比較」は comparaison
    { ja: '(?<!Free|無料|料金)プラン(?!の比較)', allow: ['formule'] },
    { ja: '(Free|無料)プラン', allow: ['version gratuite'] },
    { ja: '料金プラン', allow: ['tarif'] },
    { ja: 'プランの比較', allow: ['comparaison'] },
    { ja: '無料版', allow: ['version gratuite'] },
    { ja: '無料', allow: ['gratuit'] },
  ],
  except: {
    '記録(?!中)': {
      'tabs.records': '下タブの「記録」＝Registre（Enregistrements は幅が足りず切れる。H-GX07 で母語話者が確認）',
      'history.noMatch.title': '「該当する記録がありません」＝Aucune correspondance（空の状態の短い題）',
      'converter.empty.body': '「手入力の記録」＝saisie manuelle（手入力＝saisie manuelle の名詞句に畳んでいる）',
      'converter.title.record': '「手入力で記録」＝Saisie manuelle（見出し。同上）',
      'home.summary.manualEntry': '同上（✎ 手入力で記録）',
      'proplus.map.card.viewRecord': '「記録を見る」＝Voir détail（地図カードの短いボタン。1件の詳細）',
    },
    '(?<!価格|メモ)候補': {
      'home.toast.memoTooLong.candidate': '「メモ候補」の候補＝入力の提案（suggestion）。状態の「候補」ではない',
      'home.candidates.view': '「候補を見る」は価格候補の一覧（home.prices.label の「Prix possibles」と同じ語）',
    },
    '保存': {
      'home.photo.newCandidate.keep': '「今の保存写真を使う」＝Garder la photo actuelle（写真を残す動作）',
      'help.faq.data.q': '「どこに保存されますか」＝où mes données sont-elles stockées（置き場所の話は stocker）',
      'aiTranslate.consent.body': '「サーバーに保存しません」＝ne conserve ni…（置き場所・保持の話は conserver。同意の文なので意味・約束の強さを変えない）',
    },
    '未分類': {
      'calendar.noTrip': 'ja は同じ語を借りているが「旅行の無い日／記録」の意味（Aucun voyage）',
    },
    '商品': {
      'home.ocrFail.savePhoto': '「商品写真を保存」＝Enregistrer la photo（ボタンの短い表記。商品は文脈で分かる）',
    },
    '旅行': {
      'converter.domesticSubtitle': '「国内旅行の買い物」＝achats nationaux（voyage を重ねない）',
      'converter.domesticSubtitle.jpy': '同上',
      'tripRecords.button.editResume': '「旅行の編集・再開」＝Modifier / reprendre（ボタンの短い表記。旅行は画面の文脈で分かる）',
    },
    '(?<!写真から|写真の文字を|文字を|段落ごとに)読み取(?!った原文)': {
      'home.ocrPreview.useNew': '「新しい読み取りを使う」＝Utiliser le nouveau（ボタンの短い表記。対の「Garder le scan précédent」で scan と分かる）',
    },
    '編集': {
      'itemEdit.alert.discard.keep': '「編集を続ける」＝Continuer（アラートのボタンの短い表記。対の「Abandonner et quitter」で編集の続行と分かる）',
    },
    '(?<!旅)レート': {
      'rateSetup.button.save': '「レートを保存」＝Enregistrer（ボタンの短い表記。レート設定の画面内）',
    },
    '換算': {
      'converter.result.foreign': '「外貨換算」＝En devise locale（見出し。conversion を名詞で重ねない）',
      'smartCamera.toggle.on': '「翻訳・円換算 ON」＝Traduction et yens ON（ボタンの短い表記）',
      'smartCamera.toggle.off': '同上（OFF）',
    },
    '合計': {
      'totals.otherHome.title': '「上の合計に含みません」＝non inclus ci-dessus（動詞で言い換え）',
    },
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
      'aiTranslate.voice.phase.draining': '「終了中…」＝Fin en cours…（状態の表示。terminer の進行形は不自然）',
    },
    '追加': {
      'calendar.proPlus.add': '「予定を追加」＝Nouvel événement（＋ボタンの短い表記）',
      'proplus.schedule.add': '同上',
      'proplus.map.add': '「場所を追加」＝Nouveau lieu（同上）',
    },
    '選択': {
      'converter.saveState.label': '「保存する状態を選択」＝Mode d’enregistrement（ラベルの短い表記）',
      'voiceSelect.empty': '「選択できる音声がありません」＝Aucune voix disponible（形容詞で言い換え）',
    },
    '(?<!旅行の)予定|予定(?=はもう)': {
      'proplus.event.delete.body': '「追加済みの予定は」＝Si vous l’avez déjà ajouté（代名詞）',
    },
    '通訳': {
      'aiTranslation.closed.sessionLimit': '「1回の通訳の長さの上限」＝limite de durée par session（session で言い換え。en と同じ）',
    },
    '金額': {
      'home.hero.editAmount': '「金額を修正」＝Corriger（ボタンの短い表記）',
    },
    '無料版': {
      'proFeatures.lead': '「無料版とProの違い」＝Gratuit ou Pro（プラン名の列見出し）',
      'proplusPlans.head.free': '表の列見出し（Gratuit。version を重ねない）',
    },
  },
};
