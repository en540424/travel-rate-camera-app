/**
 * ベトナム語（vi）の用語表（GX-17）。形と規則は README.md。
 * 手本は zh-Hant（i18n-glossary.test.mjs）。訳語の出所は design/i18n-review/vi.md の「用語の対応表」。
 * allow は声調記号つきの綴りで書く（ASCII に落とさない）。大文字・小文字は検査が吸収する。辞書は NFC。
 * 限界：訳語を含むことしか見ない（語順・文法・意味は見ない）。ベトナム語は単音節の語が多く、
 * 「lịch」「ảnh」「sửa」「xóa」「gói」は別の語の一部にも当たる（lịch trình・ảnh hưởng など）。
 * 「記録（動詞）」と「保存」は別の語（ghi／lưu）。
 */
export default {
  terms: [
    // ── 記録まわり ──
    { ja: '履歴', allow: ['lịch sử'] },
    // 名詞の「記録」＝bản ghi。「記録中」（進行中の旅行）・「記録日」・動詞の「記録する」は別の行で見る
    { ja: '(?<![でを])記録(?!中|日|し|でき|さ)', allow: ['bản ghi'] },
    // 動詞の「記録する」＝ghi
    { ja: '記録(?=し|でき|さ)|[でを]記録', allow: ['ghi'] },
    { ja: '記録日', allow: ['ngày ghi'] },
    { ja: '記録中', allow: ['đang ghi'] },
    { ja: 'メモ', allow: ['ghi chú'] },
    // 候補（状態）＝Đang cân nhắc。入力・価格の提案としての「候補」は gợi ý
    { ja: '候補', allow: ['cân nhắc', 'gợi ý'] },
    { ja: '購入済み', allow: ['đã mua'] },
    { ja: '保存', allow: ['lưu'] },
    { ja: '値札', allow: ['nhãn giá'] },
    { ja: 'カテゴリ', allow: ['danh mục'] },
    { ja: '未分類', allow: ['chưa phân loại'] },
    { ja: '分析', allow: ['phân tích'] },
    { ja: '商品', allow: ['sản phẩm'] },
    // ── 旅行・通貨・レート ──
    { ja: '旅行', allow: ['chuyến đi'] },
    // アプリ名「旅レートカメラ」（app.name・Camera Tỷ giá Du lịch）は別のものなので除く
    { ja: '(?<!旅)レート', allow: ['tỷ giá'] },
    { ja: '為替', allow: ['tỷ giá'] },
    { ja: '通貨', allow: ['tiền tệ'] },
    { ja: '予算', allow: ['ngân sách'] },
    { ja: '換算', allow: ['quy đổi'] },
    { ja: '国内', allow: ['trong nước'] },
    { ja: '開始日', allow: ['ngày bắt đầu'] },
    { ja: '終了日', allow: ['ngày kết thúc'] },
    { ja: '合計', allow: ['tổng'] },
    { ja: '日本円', allow: ['yên'] },
    // ── 状態・操作 ──
    { ja: '終了', allow: ['kết thúc', 'lưu trữ'] },
    { ja: '復元', allow: ['khôi phục'] },
    { ja: 'アーカイブ', allow: ['lưu trữ'] },
    { ja: '削除', allow: ['xóa'] },
    { ja: '編集', allow: ['sửa'] },
    { ja: '追加', allow: ['thêm'] },
    { ja: '選択', allow: ['chọn'] },
    { ja: '手入力', allow: ['thủ công'] },
    { ja: '上限', allow: ['giới hạn'] },
    { ja: '無制限', allow: ['không giới hạn'] },
    { ja: '書き出し', allow: ['xuất'] },
    // ── 翻訳・読み取り ──
    // 「翻訳」。「翻訳元」「翻訳先」（言語の向き）は別の語として下で見る（短い見出しは「Từ」「Sang」）
    { ja: '翻訳(?![元先])', allow: ['dịch'] },
    { ja: '翻訳元', allow: ['ngôn ngữ nguồn'] },
    { ja: '翻訳先', allow: ['ngôn ngữ đích'] },
    // 価格・値札はカメラで quét、写真の「文章」を文字にする場面（翻訳タブの写真翻訳）は đọc で言い分ける
    { ja: '読み取', allow: ['quét', 'đọc'] },
    { ja: '相手の言語', allow: ['đối phương'] },
    { ja: 'AI翻訳', allow: ['dịch bằng AI'] },
    { ja: '利用枠', allow: ['hạn mức'] },
    { ja: '音声', allow: ['giọng nói', 'âm thanh', 'giọng đọc'] },
    { ja: '端末', allow: ['thiết bị'] },
    // アプリ名「旅レートカメラ」と「カメラロール」（写真ライブラリ）は除く
    { ja: '(?<!旅レート)カメラ(?!ロール)', allow: ['camera', 'máy ảnh'] },
    { ja: 'サーバー', allow: ['máy chủ'] },
    // ── 場所・予定・写真・カレンダー ──
    // 「場所」。「明るい場所」「電波の良い場所」は where の意味なので除く
    { ja: '(?<!明るい|良い)場所', allow: ['địa điểm'] },
    // 「予定」。機能名の「旅行の予定」は次の行で別に見る。予定1件＝Sự kiện、機能名＝Lịch trình
    // 「その旅行の予定」「{app}の旅行の予定」は予定1件を指す（en の add events for it／Trip event と同じ）ので「予定」の側で見る
    { ja: '(?<!(?<!その|[}]の)旅行の)予定|予定(?=はもう)', allow: ['sự kiện'] },
    { ja: '(?<!その|[}]の)旅行の予定(?!はもう)', allow: ['lịch trình'] },
    { ja: '買い物マップ', allow: ['bản đồ mua sắm'] },
    { ja: '写真', allow: ['ảnh'] },
    // Google カレンダー＝固有名の Google Calendar
    { ja: 'カレンダー', allow: ['lịch', 'Google Calendar'] },
    // ── 契約・プラン ──
    { ja: '契約', allow: ['đăng ký'] },
    { ja: 'プラン', allow: ['gói'] },
    { ja: '無料版', allow: ['bản miễn phí'] },
    { ja: '無料', allow: ['miễn phí'] },
  ],
  // 例外：{ 用語（terms の ja の文字列そのもの）: { キー: 理由 } }
  except: {
    '(?<![でを])記録(?!中|日|し|でき|さ)': {
      'converter.empty.body': '「手入力の記録ができます」＝ghi thủ công tại đây（名詞を動詞で言い換え）',
      'pro.hero.title': '「旅の記録を、もっと自由に」＝Ghi lại chuyến đi…（キャッチコピー。名詞を動詞で言い換え）',
    },
    '保存': {
      'pro.active.body': '「保存件数の制限」＝Giới hạn số bản ghi（保存された記録の数。課金・プランの文なので直さず、母語話者の確認へ）',
      'pro.hero.body': '同上（保存件数の上限）',
      'purchaseComplete.body': '同上（購入完了の文）',
      'currentPlan.free.body': '「保存{saves}件」＝{saves} bản ghi（無料版の上限の文）',
    },
    '購入済み': {
      'analytics.today.empty': '「今日の購入済みはまだありません」＝Hôm nay chưa mua gì（動詞で言い換え）',
    },
    '未分類': {
      'calendar.noTrip': 'ja は同じ語を借りているが「旅行が無い日」の意味（Không có chuyến đi）',
    },
    '旅行': {
      'converter.domesticSubtitle': '「国内旅行の買い物」＝các khoản mua trong nước（chuyến đi を重ねない）',
      'converter.domesticSubtitle.jpy': '同上',
    },
    '換算': {
      'converter.result.foreign': '「外貨換算」の見出し＝Theo tiền địa phương（現地通貨。quy đổi を名詞で重ねない）',
    },
    '終了': {
      'proplus.intro.free': '「終了後は」＝Sau đó（期間の終わりを指す言い換え。課金の文なので意味・約束の強さは変えない）',
      'proplus.intro.paid': '同上',
      'proplus.intro.paidPerPeriod': '同上',
    },
    '翻訳元': {
      'translation.lang.source': '短い見出し「Từ」（翻訳先の「Sang」と対。Ngôn ngữ nguồn を伸ばさない）',
    },
    '翻訳先': {
      'translation.lang.target': '短い見出し「Sang」（翻訳元の「Từ」と対）',
    },
    '選択': {
      'voiceSelect.empty': '「選択できる音声がありません」＝Không có giọng đọc…（形容詞で言い換え）',
    },
    '(?<!明るい|良い)場所': {
      'proplus.feature.map.sub': '「買った場所」＝nơi bạn đã mua（where の意味。名詞の場所ではない）',
    },
    'プラン': {
      'pro.pricing.title': '「料金プラン」の見出し＝Bảng giá（gói を重ねない）',
    },
    '無料版': {
      'proplusPlans.head.free': '表の列見出し（プラン名の Free）＝Miễn phí',
    },
  },
};
