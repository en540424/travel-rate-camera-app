/**
 * 訳語の統一の検査（GX-08 の最初・2026-12-01）。
 * en・ko・zh-Hant の訳は画面群ごとに別の担当が付けたため、同じ ja の語に別の訳が付きやすい。
 * ここでは「ja の主な用語 → 各言語の訳語」の対応表を持ち、次の2つを固定する。
 *   1. ja の値にその語を含むキーは、各言語の値にその訳語を含む（例外は理由つきで列挙）
 *   2. ja の値が同じキーの組は、各言語の値も同じ（意味が違うと判断した組は理由つきで列挙）
 * 訳は未レビュー（ネイティブ確認は H-GX07）。ここは「揺れを増やさない」ための番人であり、訳の良し悪しの判定ではない。
 * **ネイティブ確認（H-GX07）で訳を直す時は、この対応表・禁止語も一緒に直す**（ここは確認済みの訳を縛るためのものではない）。
 * 正しい訳が複数ある語は候補を並べて許す（Opus 5.5 のレビュー should-fix 1）。
 * 限界：訳語は部分一致（英語は大小文字を区別しない）なので、短い語（end・add など）は別の語の一部にも当たる。
 * 「訳語を含む」ことしか見ない（語順や文法は見ない）。多数派が割れていた語は、今の辞書の多数派に合わせた
 * （zh-Hant の通貨＝幣別 9件対 貨幣 8件、en の相手の言語＝Partner’s language 2件対 1件）。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { DICTIONARIES } = await import('./dict/index.ts');

const LANGS = ['en', 'ko', 'zh-Hant'];
const ja = DICTIONARIES.ja;
const keys = Object.keys(ja);
/** 値（文字列または複数形の形）を、検査用に1つの文字列へ */
const textOf = (v) => (typeof v === 'string' ? v : [v.zero, v.one, v.two, v.few, v.many, v.other].filter((x) => x !== undefined).join('\n'));

/**
 * 用語の対応表。
 *   ja:     ja の値に含まれるか見る正規表現（ソース）
 *   en/ko/zh-Hant: 訳語（いずれか1つを含めばよい。en は大小文字を区別しない）
 *   except: { 言語: { キー: 理由 } }  その言語だけ、そのキーは対応表から外す
 */
const GLOSSARY = [
  // ── 記録まわり ──
  // 履歴＝タブ名 tabs.history と同じ訳。ko は「履歴」「記録」の両方を「기록」、zh-Hant は「記錄」（「紀錄」は使わない）
  { ja: '履歴', en: ['history'], ko: ['기록'], 'zh-Hant': ['記錄'] },
  // 「記録」。「記録中」（無料版の「記録中の旅行」＝進行中の旅行）は別の語として下で見る
  { ja: '記録(?!中)', en: ['record'], ko: ['기록'], 'zh-Hant': ['記錄'] },
  { ja: '記録中', en: ['active', 'recording'], ko: ['기록 중'], 'zh-Hant': ['記錄'] },
  { ja: 'メモ', en: ['note'], ko: ['메모'], 'zh-Hant': ['備註'] },
  { ja: '候補', en: ['candidate'], ko: ['후보'], 'zh-Hant': ['候選'],
    except: { en: { 'home.toast.memoTooLong.candidate': 'メモ候補の「候補」＝入力の提案（suggestion）。状態の「候補」ではない', 'home.memo.candidatesLabel': 'メモ候補の「候補」＝入力の提案（suggestions）。状態の「候補」ではない' } } },
  { ja: '購入済み', en: ['purchased'], ko: ['구매 완료'], 'zh-Hant': ['已購買'],
    except: { ko: { 'purchaseConfirm.alert.failed.body': '「購入済みの場合は」＝購入していた場合（구매하셨다면）。状態の「購入済み」ではない', 'proplus.result.failed.body': '同上' } } },
  { ja: '保存', en: ['sav'], ko: ['저장'], 'zh-Hant': ['儲存'],
    except: { en: {
      'home.photo.newCandidate.keep': '「今の保存写真を使う」＝Keep the current photo（写真を残す動作）',
      'dataManagement.note.local.body': '「端末内にのみ保存」＝stored only on this device（置き場所の話は store）',
      'help.faq.data.q': '同上（どこに保存されますか＝Where is my data stored?）',
      'help.faq.data.a': '同上（stored only on this device）',
      'aiTranslate.consent.body': '「サーバーに保存しません」＝is not stored on the server（置き場所の話は store）',
    } } },
  { ja: '値札', en: ['price tag'], ko: ['가격표'], 'zh-Hant': ['價格標籤'] },
  { ja: 'カテゴリ', en: ['categor'], ko: ['카테고리'], 'zh-Hant': ['類別'] },
  { ja: '未分類', en: ['uncategor'], ko: ['미분류'], 'zh-Hant': ['未分類'],
    except: { en: { 'calendar.noTrip': 'ja は同じ語だが「旅行の無い日／記録」の意味（No trip）' }, ko: { 'calendar.noTrip': '同上（여행 없음）' }, 'zh-Hant': { 'calendar.noTrip': '同上（無旅行）' } } },
  { ja: '分析', en: ['analy'], ko: ['분석'], 'zh-Hant': ['分析'] },
  { ja: '商品', en: ['product', 'item'], ko: ['상품'], 'zh-Hant': ['商品'] },
  // ── 旅行・通貨・レート ──
  { ja: '旅行', en: ['trip'], ko: ['여행'], 'zh-Hant': ['旅行'],
    except: {
      en: { 'converter.domesticSubtitle': '「国内旅行の買い物」＝domestic purchases（trip を重ねない）', 'converter.domesticSubtitle.jpy': '同上' },
    } },
  { ja: 'アクティブ', en: ['active'], ko: ['활성'], 'zh-Hant': ['啟用'] },
  { ja: 'レート', en: ['rate'], ko: ['환율'], 'zh-Hant': ['匯率'] },
  { ja: '為替', en: ['exchange'], ko: ['환'], 'zh-Hant': ['匯'] },
  { ja: '通貨', en: ['currenc'], ko: ['통화'], 'zh-Hant': ['幣別'] },
  { ja: '予算', en: ['budget'], ko: ['예산'], 'zh-Hant': ['預算'] },
  { ja: '換算', en: ['convert', 'conversion'], ko: ['환산'], 'zh-Hant': ['換算'],
    except: { en: {
      'converter.result.foreign': '「外貨換算」＝In local currency（見出し。conversion を名詞で重ねない）',
      'rateSetup.savedRecordsNote': '「円／{currency}換算額」＝the amount in {currency}（名詞を in で言い換え）',
      'rateSetup.savedRecordsNote.jpy': '「円換算額」＝the amount in yen',
      'tripCreated.rateHintWarn': '「{currency}換算は表示されません」＝Amounts in {currency} are not shown',
      'tripCreated.rateHintWarn.jpy': '「円換算は表示されません」＝Amounts in yen are not shown',
      'liveTranslation.list.prices': '「（円換算）」＝(in yen)',
      'smartCamera.toggle.on': '「翻訳・円換算 ON」＝Translate & yen ON（ボタンの短い表記）',
      'smartCamera.toggle.off': '「翻訳・円換算 OFF」＝Translate & yen OFF（同上）',
    } } },
  { ja: '国内', en: ['domestic'], ko: ['국내'], 'zh-Hant': ['國內'] },
  { ja: '開始日', en: ['start date'], ko: ['시작일'], 'zh-Hant': ['開始日'] },
  { ja: '終了日', en: ['end date'], ko: ['종료일'], 'zh-Hant': ['結束日'] },
  { ja: '合計', en: ['total'], ko: ['합계'], 'zh-Hant': ['合計'],
    except: { en: { 'totals.otherHome.title': '「上の合計に含みません」＝not included above（動詞で言い換え）' } } },
  // ── 状態・操作 ──
  { ja: '終了', en: ['end', 'archiv', 'close'], ko: ['종료', '끝'], 'zh-Hant': ['結束', '封存'],
    except: { en: { 'proplus.intro.free': '「終了後は」＝After that（期間の終わりを指す言い換え）', 'proplus.intro.paid': '同上', 'proplus.intro.paidPerPeriod': '同上' } } },
  { ja: '復元', en: ['restor'], ko: ['복원'], 'zh-Hant': ['還原'] },
  { ja: 'アーカイブ', en: ['archiv'], ko: ['보관'], 'zh-Hant': ['封存'] },
  { ja: '削除', en: ['delet', 'remov'], ko: ['삭제'], 'zh-Hant': ['刪除'] },
  { ja: '編集', en: ['edit'], ko: ['편집'], 'zh-Hant': ['編輯'] },
  { ja: '追加', en: ['add'], ko: ['추가'], 'zh-Hant': ['新增'] },
  { ja: '選択', en: ['select', 'choose'], ko: ['선택'], 'zh-Hant': ['選擇'],
    except: { en: { 'voiceSelect.empty': '「選択できる音声がありません」＝No voices available（形容詞で言い換え）' } } },
  { ja: '手入力', en: ['by hand', 'manual'], ko: ['직접'], 'zh-Hant': ['手動'] },
  { ja: '上限', en: ['limit'], ko: ['한도'], 'zh-Hant': ['上限'] },
  { ja: '無制限', en: ['unlimited'], ko: ['무제한'], 'zh-Hant': ['無限'] },
  { ja: '書き出し', en: ['export'], ko: ['내보내'], 'zh-Hant': ['匯出'] },
  // ── 翻訳・読み取り ──
  // 「翻訳」。「翻訳元」「翻訳先」（言語の向き）は別の語として下で見る（先に除くのは、source／target を訳す語が translat を含まないため）
  { ja: '翻訳(?![元先])', en: ['translat'], ko: ['번역'], 'zh-Hant': ['翻譯'] },
  { ja: '翻訳元', en: ['source'], ko: ['원본'], 'zh-Hant': ['來源'],
    except: { en: { 'translation.lang.source': '短い見出し「From」（翻訳先の「To」と対）' } } },
  { ja: '翻訳先', en: ['target'], ko: ['번역 언어'], 'zh-Hant': ['目標'],
    except: { en: { 'translation.lang.target': '短い見出し「To」（翻訳元の「From」と対）' } } },
  { ja: '読み取', en: ['scan'], ko: ['인식', '읽'], 'zh-Hant': ['讀取'],
    // 価格・値札はカメラで scan、写真の「文章」を文字にする場面（翻訳タブの写真翻訳）は read（ko は 읽）で言い分ける
    except: { en: Object.fromEntries(['translation.subtitle.photo', 'photoTranslation.error.unsupportedOs', 'photoTranslation.error.ocrUnavailable', 'photoTranslation.error.ocrFailed', 'photoTranslation.intro.body', 'photoTranslation.recognizing', 'photoTranslation.useAsInput.a11y'].map((k) => [k, '写真の文章を文字にする場面は read（価格・値札の scan と言い分ける）'])) } },
  { ja: '相手の言語', en: ['partner'], ko: ['상대방'], 'zh-Hant': ['對方'] },
  // ── 場所・予定・写真・カレンダー ──
  // 「場所」。「明るい場所」「電波の良い場所」は where の意味（ko 곳／zh-Hant 地方・處）なので除く
  { ja: '(?<!明るい|良い)場所', en: ['place'], ko: ['장소'], 'zh-Hant': ['地點'] },
  // 「予定」。「旅行の予定」（機能名）は次の行で別に見るので、ここでは除く
  { ja: '(?<!旅行の)予定', en: ['event'], ko: ['일정'], 'zh-Hant': ['行程'],
    except: { en: { 'proplus.event.delete.body': '「追加済みの予定は」＝If you already added it（代名詞）' }, 'zh-Hant': { 'proplus.event.delete.body': '「追加済みの予定は」＝若已新增到裝置的日曆（行程を繰り返さない）' } } },
  // 機能名「旅行の予定」は trip schedule。予定1件を指す文は event
  { ja: '旅行の予定', en: ['schedule'], ko: ['일정'], 'zh-Hant': ['行程'],
    except: { en: { 'proplus.event.calendarNotes': '予定1件のメモ（Trip event）', 'proplus.schedule.pickTrip': '「その旅行の予定を登録」＝add events for it' } } },
  { ja: '写真', en: ['photo'], ko: ['사진'], 'zh-Hant': ['照片'],
    except: { 'zh-Hant': { 'home.product.pickFromLibrary': '「写真ライブラリ」＝相簿（iOS の呼び名）', 'photoChangeSheet.pickLibrary': '同上', 'translation.alert.cameraDenied.body': '「写真を撮る」＝拍照（照片を繰り返さない）', 'photoTranslation.takePhoto': '同上' } } },
  { ja: 'カレンダー', en: ['calendar'], ko: ['캘린더'], 'zh-Hant': ['日曆'] },
  // ── 契約・プラン ──
  { ja: '契約', en: ['subscri'], ko: ['구독'], 'zh-Hant': ['訂閱'] },
  { ja: 'プラン', en: ['plan'], ko: ['플랜'], 'zh-Hant': ['方案'],
    except: { en: { 'pro.pricing.title': '「料金プラン」の見出し＝Pricing（plan を重ねない）' } } },
  { ja: '無料版', en: ['free plan'], ko: ['무료'], 'zh-Hant': ['免費'],
    except: { en: { 'proFeatures.lead': 'Free vs. Pro（プラン名の Free。「無料版」を plan で重ねない）', 'proplusPlans.head.free': '表の列見出し（Free）', 'help.faq.plans.q': 'between Free and Pro（プラン名の Free）' } } },
  { ja: '無料', en: ['free'], ko: ['무료'], 'zh-Hant': ['免費'] },
];

const failures = (entry, lang) => {
  const out = [];
  const re = new RegExp(entry.ja);
  const exc = entry.except?.[lang] ?? {};
  for (const key of keys) {
    if (!re.test(textOf(ja[key]))) continue;
    if (key in exc) continue;
    const hay = lang === 'en' ? textOf(DICTIONARIES[lang][key]).toLowerCase() : textOf(DICTIONARIES[lang][key]);
    if (!entry[lang].some((w) => hay.includes(lang === 'en' ? w.toLowerCase() : w))) out.push(key);
  }
  return out;
};

test('対応表：用語の数と、各言語の訳語の宣言', () => {
  ok(GLOSSARY.length >= 30, `用語は30語以上（今は ${GLOSSARY.length}）`);
  for (const e of GLOSSARY) {
    for (const l of LANGS) ok(Array.isArray(e[l]) && e[l].length > 0, `${e.ja} の ${l} の訳語が無い`);
    for (const l of Object.keys(e.except ?? {})) {
      for (const [k, reason] of Object.entries(e.except[l])) {
        ok(k in ja, `例外のキーが辞書に無い: ${k}`);
        ok(reason.length > 0, `例外に理由が無い: ${k}`);
      }
    }
  }
});

for (const entry of GLOSSARY) {
  for (const lang of LANGS) {
    test(`用語「${entry.ja}」：${lang} は ${entry[lang].join(' / ')}`, () => {
      deepEqual(failures(entry, lang), [], `${lang}: ja に「${entry.ja}」を含むのに訳語が無いキー`);
    });
  }
}

test('例外は今も例外になっている（直った例外を残さない）', () => {
  for (const entry of GLOSSARY) {
    for (const lang of Object.keys(entry.except ?? {})) {
      for (const key of Object.keys(entry.except[lang])) {
        const hay = lang === 'en' ? textOf(DICTIONARIES[lang][key]).toLowerCase() : textOf(DICTIONARIES[lang][key]);
        const has = entry[lang].some((w) => hay.includes(lang === 'en' ? w.toLowerCase() : w));
        ok(!has, `${lang} ${entry.ja} ${key}: 訳語を含んでいるので例外から外す`);
      }
    }
  }
});

// ── 使わない言い方（揺れの元になった少数派）──────────────────────────────

test('使わない言い方：zh-Hant の「紀錄」・ko の「계약」・en の memo／other person（zh-Hant の「貨幣」「行事曆」は正しい訳なので禁じない＝H-GX07 で判断・Opus 5.5 のレビュー should-fix 2）', () => {
  const FORBIDDEN = [
    ['zh-Hant', '紀錄', '「記錄」に統一'],
    ['ko', '계약', '「구독」に統一（ja の契約）'],
    ['en', 'memo', 'メモは note に統一'],
    ['en', 'other person', '相手の言語は partner’s language に統一（多数派）'],
  ];
  for (const [lang, word, why] of FORBIDDEN) {
    for (const key of keys) {
      const t = textOf(DICTIONARIES[lang][key]);
      // en は単語の境界で大小文字を区別せずに照合する（Memo も memo も止め、Memory は止めない）
      // 補間名（{memo} など）は訳語ではないので照合から除く
      const text = t.replace(/\{[^}]*\}/g, '');
      const hit = lang === 'en' ? new RegExp(`\\b${word.replace(/ /g, '\\s+')}\\b`, 'i').test(text) : text.includes(word);
      ok(!hit, `${lang} ${key}: 「${word}」が残っている（${why}）`);
    }
  }
});

// ── ja の値が同じキーの組は、各言語の値も同じ ────────────────────────────

/** 意味・文脈が違うので別の訳のままにする組。キー＝ja の値（複数形は JSON）。理由つき */
const SAME_JA_DIFFERENT_TRANSLATION = {
  '保存': 'home.summary.saveLabel は「Free saves（無料枠の保存数）」の見出しで、common.save（ボタンの Save）とは別の文脈',
  [JSON.stringify({ other: '{count}件' })]: '「件」は数える物で訳し分ける（record／item／trip／event。ko は 건／개、zh-Hant は 筆／項／趟／個行程）',
  '日本円': 'history.cardHome.jpy は狭い欄の短い表記（Yen／엔）、itemDetail.currencyName.jpy は通貨名の全称（Japanese yen／일본 엔）',
  '旅行': 'itemDetail.info.trip は項目名（Trip）、tripList.title は一覧の題（Trips）で単数・複数が違う',
  '月': 'weekday.short.mon は曜日（月曜）、analytics.tab.month は「月」の期間。別の語',
  '食事': 'category.food はカテゴリー（Meals）、proplus.event.kind.meal は予定の種類（Meal）で単数・複数が違う',
  '未分類': 'calendar.noTrip は ja が同じ語を借りているが「旅行が無い」の意味。訳は意味に合わせて No trip／여행 없음／無旅行',
  '終了': 'trip.badge.ended は状態の表示（Ended／已結束）、aiTranslate.voice.stop は動作のボタン（End／結束）',
  '取得中…': 'proplus.map.locating は現在地の取得（Locating…）、proplusPlans.refresh.loading は価格の取得（Loading…）',
  '記録を見る': 'tripEdit.readOnly.viewRecords は旅行の記録の一覧（View records）、proplus.map.card.viewRecord は1件の記録の詳細（View record）で単数・複数が違う',
};

test('ja の値が同じキーの組は、各言語の値も同じ（意味が違う組は理由つきで例外）', () => {
  const groups = new Map();
  for (const key of keys) {
    const id = typeof ja[key] === 'string' ? ja[key] : JSON.stringify(ja[key]);
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(key);
  }
  const bad = [];
  const usedExceptions = new Set();
  for (const [id, ks] of groups) {
    if (ks.length < 2) continue;
    for (const lang of LANGS) {
      const vals = new Set(ks.map((k) => JSON.stringify(DICTIONARIES[lang][k])));
      if (vals.size > 1) {
        if (id in SAME_JA_DIFFERENT_TRANSLATION) usedExceptions.add(id);
        else bad.push(`${lang}: 「${id}」 ${ks.join(' / ')}`);
      }
    }
  }
  deepEqual(bad, [], 'ja が同じなのに訳が違うキーの組');
  for (const id of Object.keys(SAME_JA_DIFFERENT_TRANSLATION)) ok(usedExceptions.has(id), `例外が不要になった: ${id}`);
});

test('例外の理由は空でない', () => {
  for (const [id, why] of Object.entries(SAME_JA_DIFFERENT_TRANSLATION)) equal(typeof why === 'string' && why.length > 10, true, id);
});
