/**
 * id（インドネシア語）の用語表（GX-17）。確認資料：design/i18n-review/id.md の「用語の対応表」。
 * allow は語根（接頭辞 me-・di-・ber-、接尾辞 -kan・-an で語形が変わるので、語根に当たるように書く。大文字小文字は区別しない）。
 * 3文字以下の語根は使わない。ja は別の語を巻き込まないよう lookbehind・lookahead で切り分けている。
 */
export default {
  terms: [
    // ── 記録まわり ──
    { ja: '履歴', allow: ['riwayat'] },
    // 「記録」。名詞＝catatan、動詞（記録する）＝mencatat／dicatat
    { ja: '記録(?!中)', allow: ['catat'] },
    { ja: '記録中', allow: ['aktif', 'dicatat', 'mencatat'] },
    { ja: 'メモ(?!候補)', allow: ['memo'] },
    // 状態の「候補」＝kandidat。「メモ候補」（入力の提案）は saran なので別の語として見る
    { ja: '(?<!メモ)候補', allow: ['kandidat'] },
    { ja: 'メモ候補', allow: ['saran'] },
    { ja: '購入済み', allow: ['beli'] },
    { ja: '保存', allow: ['simpan', 'nyimpan'] },
    { ja: '値札', allow: ['label harga'] },
    { ja: 'カテゴリ', allow: ['kategori'] },
    { ja: '未分類', allow: ['tanpa kategori'] },
    { ja: '分析', allow: ['analisis'] },
    { ja: '商品', allow: ['produk'] },
    // ── 旅行・通貨・レート ──
    { ja: '旅行', allow: ['perjalanan'] },
    { ja: 'アクティブ', allow: ['aktif'] },
    // 「旅レートカメラ」はアプリ名（固有名）なので除く
    { ja: '(?<!旅)レート', allow: ['kurs'] },
    { ja: '為替', allow: ['kurs'] },
    { ja: '通貨', allow: ['mata uang'] },
    { ja: '予算', allow: ['anggaran'] },
    { ja: '換算', allow: ['konversi', 'mengonversi'] },
    { ja: '国内', allow: ['dalam negeri'] },
    { ja: '開始日', allow: ['tanggal mulai'] },
    { ja: '終了日', allow: ['tanggal selesai'] },
    { ja: '合計', allow: ['total'] },
    // ── 状態・操作 ──
    // 旅行・通訳・接続を閉じる「終了」＝akhiri／selesai。「終了後は」（setelah itu）は別の語として見る
    { ja: '終了(?!後は)', allow: ['akhir', 'selesai'] },
    { ja: '終了後は', allow: ['setelah itu'] },
    { ja: '復元', allow: ['pulih', 'mulih'] },
    { ja: 'アーカイブ', allow: ['arsip'] },
    { ja: '削除', allow: ['hapus'] },
    { ja: '編集', allow: ['edit'] },
    { ja: '追加', allow: ['tambah', 'nambah'] },
    { ja: '選択', allow: ['pilih'] },
    { ja: '手入力', allow: ['manual'] },
    { ja: '上限', allow: ['batas'] },
    { ja: '無制限', allow: ['tanpa batas'] },
    { ja: '書き出し', allow: ['ekspor'] },
    { ja: '再開', allow: ['lanjut'] },
    // ── 翻訳・読み取り ──
    { ja: '翻訳(?![元先])', allow: ['terjemah', 'nerjemah'] },
    { ja: '翻訳元', allow: ['bahasa asal'] },
    { ja: '翻訳先', allow: ['bahasa tujuan'] },
    { ja: 'AI翻訳', allow: ['terjemahan ai'] },
    { ja: '通訳', allow: ['terjemahan suara', 'menerjemahkan'] },
    // 価格・値札をカメラで読み取る＝pindai。写真の「文章」を文字にする場面は baca
    { ja: '(?<!写真から|写真の文字を|文字を|段落ごとに)読み取(?!った原文)', allow: ['pindai', 'mindai'] },
    { ja: '(写真から|写真の文字を|文字を|段落ごとに)読み取|読み取った原文', allow: ['baca'] },
    { ja: '相手の言語', allow: ['lawan bicara'] },
    { ja: '利用枠', allow: ['kuota'] },
    // ── 場所・予定・写真・カレンダー ──
    { ja: '場所', allow: ['tempat'] },
    { ja: '現在地', allow: ['lokasi saat ini', 'lokasi perangkat saat ini', 'lokasi saya'] },
    { ja: '買い物マップ', allow: ['peta belanja'] },
    { ja: '(?<!旅行の)予定|予定(?=はもう)', allow: ['acara'] },
    // 機能名「旅行の予定」は jadwal perjalanan。予定1件を指す文（「旅行の予定（{kind}）」「旅行の予定を登録」）は acara なので除く
    { ja: '旅行の予定(?!（\{kind\}）|を登録|はもう)', allow: ['jadwal perjalanan'] },
    { ja: '写真', allow: ['foto'] },
    // 「Googleカレンダー」は固有名（Google Calendar のまま）
    { ja: '(?<!Google)カレンダー', allow: ['kalender'] },
    // ── 端末・設定・通信 ──
    { ja: '端末', allow: ['perangkat'] },
    { ja: '設定(?=アプリ|タブ|画面|から|で(?!き))|^設定$', allow: ['pengaturan'] },
    { ja: 'サーバー', allow: ['server'] },
    { ja: 'エラー', allow: ['kesalahan'] },
    { ja: '金額', allow: ['jumlah'] },
    // ── 契約・プラン ──
    { ja: '契約', allow: ['langganan'] },
    // 「プラン」＝paket。「無料プラン」は versi gratis、「料金プラン」は harga
    { ja: '(?<!無料|料金)プラン', allow: ['paket'] },
    { ja: '無料プラン', allow: ['versi gratis'] },
    { ja: '料金プラン', allow: ['harga', 'paket'] },
    { ja: '無料版', allow: ['versi gratis'] },
    { ja: '無料', allow: ['gratis'] },
  ],
  except: {
    '(?<!メモ)候補': {
      'home.toast.memoTooLong.candidate': '「メモ候補」の候補＝入力の提案（saran）。状態の「候補」ではない',
    },
    '保存': {
      'converter.result.asIs': '「そのまま保存」＝Apa adanya（ボタンの短い表記。保存先の選択肢の中の1つ）',
      'home.photo.newCandidate.keep': '「今の保存写真を使う」＝Pertahankan foto saat ini（写真を残す動作）',
      'currentPlan.free.body': '「保存{saves}件」＝{saves} catatan（件数。gx17-agreement が守る文なので直さない）',
    },
    '未分類': {
      'calendar.noTrip': 'ja は同じ語を借りているが「旅行の無い日／記録」の意味（Tanpa perjalanan）',
    },
    '旅行': {
      'converter.domesticSubtitle': '「国内旅行の買い物」＝belanja dalam negeri（perjalanan を重ねない）',
      'converter.domesticSubtitle.jpy': '同上',
    },
    '換算': {
      'liveTranslation.list.prices': '「見えている価格（円換算）」＝Harga yang terlihat (dalam yen)（見出し。dikonversi を足さない）',
      'converter.result.foreign': '「外貨換算」＝Dalam mata uang lokal（見出し。konversi を名詞で重ねない）',
      'smartCamera.toggle.on': '「翻訳・円換算 ON」＝Terjemah & yen ON（ボタンの短い表記）',
      'smartCamera.toggle.off': '同上（OFF）',
    },
    '選択': {
      'voiceSelect.empty': '「選択できる音声がありません」＝Tidak ada suara yang tersedia（形容詞で言い換え）',
    },
    '翻訳元': {
      'translation.lang.source': '短い見出し「Dari」（翻訳先の「Ke」と対）',
    },
    '翻訳先': {
      'translation.lang.target': '短い見出し「Ke」（翻訳元の「Dari」と対）',
    },
    '通訳': {
      'aiTranslation.closed.sessionLimit': '「1回の通訳の長さの上限」＝batas durasi per sesi（sesi で言い換え。en と同じ）',
    },
    '(?<!旅行の)予定|予定(?=はもう)': {
      'proplus.event.delete.body': '「追加済みの予定は」＝Jika sudah ditambahkan（主語の省略）',
    },
    '写真': {
      'home.alert.cameraDenied.body': '「写真を撮るには」＝Untuk memotret（写真を撮る動作は potret。foto を重ねない）',
      'home.product.purpose': '同上（商品写真を撮ったあと＝Setelah memotret produk）',
      'home.photo.take': '「商品写真を撮る」＝Potret produk（ボタンの短い表記）',
      'translation.alert.cameraDenied.body': '「写真を撮って翻訳する」＝memotret dan menerjemahkan（同上）',
    },
    '無料版': {
      'proFeatures.lead': '「無料版とProの違い」＝Gratis vs. Pro（プラン名の見出し）',
      'proplusPlans.head.free': '表の列見出し（Gratis。versi を重ねない）',
    },
  },
};
