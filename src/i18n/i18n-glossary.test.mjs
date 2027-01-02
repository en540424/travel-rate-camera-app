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
 *
 * GX-17（2026-12-03）：新しい9言語（zh-Hans・th・es・fr・de・pt・id・vi・it）の用語表は、言語ごとの担当が `src/i18n/glossary/<言語>.mjs` に置く。
 * 判定は `scripts/i18n/glossary-core.mjs`（純粋な関数）。en・ko・zh-Hant のこのファイルの検査もその関数に載せている（結果と厳しさは変えていない）。
 * このファイルの後半は、その仕組み（判定の関数・置き場の用語表の全部の検査・用語表がまだ無い言語の一覧）の検査。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { register } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { checkGlossary, failureCount, normalizeTerms, textOf, validateGlossary } from '../../scripts/i18n/glossary-core.mjs';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { DICTIONARIES } = await import('./dict/index.ts');

const LANGS = ['en', 'ko', 'zh-Hant'];
const ja = DICTIONARIES.ja;
const keys = Object.keys(ja);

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
      'dataManagement.note.local.body': '「この端末の中に保存」＝stored on this device（置き場所の話は store）',
      'help.faq.data.q': '同上（どこに保存されますか＝Where is my data stored?）',
      'help.faq.data.a': '同上（stored on this device）',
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
  { ja: '(?<!旅行の)予定|予定(?=はもう)', en: ['event'], ko: ['일정'], 'zh-Hant': ['行程'],
    except: { en: { 'proplus.event.delete.body': '「追加済みの予定は」＝If you already added it（代名詞）' }, 'zh-Hant': { 'proplus.event.delete.body': '「追加済みの予定は」＝若已新增到裝置的日曆（行程を繰り返さない）' } } },
  // 機能名「旅行の予定」は trip schedule。予定1件を指す文は event（「この旅行の予定はもうありません」も event の側で見る。用語表の各言語も同じ）
  { ja: '旅行の予定(?!はもう)', en: ['schedule'], ko: ['일정'], 'zh-Hant': ['行程'],
    except: { en: { 'proplus.event.calendarNotes': '予定1件のメモ（Trip event）' } } },
  // H-X28 3-A：'proplus.schedule.pickTrip'（「その旅行の予定を登録」）の例外は、そのキーを共通の 'proplus.ui.noTrip.*' へ替えて辞書から消したので外した（en・es・it・pt）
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

/** 1つの用語・1言語の違反のキー。判定は glossary-core の checkGlossary（en は大小文字を区別しない・ko・zh-Hant は区別する＝今までと同じ） */
const failures = (entry, lang) => {
  const result = checkGlossary({
    ja,
    dict: DICTIONARIES[lang],
    glossary: { terms: [{ ja: entry.ja, allow: entry[lang] }], except: { [entry.ja]: entry.except?.[lang] ?? {} } },
    ignoreCase: lang === 'en',
  });
  deepEqual(result.problems, [], `${lang} 「${entry.ja}」: 用語表の形`);
  return result.violations.map((v) => v.key);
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
  '日': 'weekday.short.sun は曜日（日曜）、proplus.reminders.unit.day は期間の単位（days）。別の語',
  '食事': 'category.food はカテゴリー（Meals）、proplus.event.kind.meal は予定の種類（Meal）で単数・複数が違う',
  '未分類': 'calendar.noTrip は ja が同じ語を借りているが「旅行が無い」の意味。訳は意味に合わせて No trip／여행 없음／無旅行',
  '終了': 'trip.badge.ended は状態の表示（Ended／已結束）、aiTranslate.voice.stop は動作のボタン（End／結束）',
  '取得中…': 'proplus.map.locating は現在地の取得（Locating…）、proplusPlans.refresh.loading は価格の取得（Loading…）',
  '記録を見る': 'tripEdit.readOnly.viewRecords は旅行の記録の一覧（View records）、proplus.map.card.viewRecord は1件の記録の詳細（View record）で単数・複数が違う',
  '予定「{title}」の添付': 'proplus.attachments.subtitle.event は持ち主で絞った一覧の題の下（Attachments for…）、ownerOf.event は行・詳細の1件の補足（Attached to…）。ja だけが同じ文（PP-07 設計 §7）',
  'メモ「{title}」の添付': 'proplus.attachments.subtitle.note は持ち主で絞った一覧の題の下（Attachments for…）、ownerOf.note は行・詳細の1件の補足（Attached to…）。ja だけが同じ文（PP-07 設計 §7）',
  '項目「{title}」の添付': 'proplus.attachments.subtitle.listItem は持ち主で絞った一覧の題の下（Attachments for…）、ownerOf.listItem は行・詳細の1件の補足（Attached to…）。ja だけが同じ文（PP-07 設計 §7）',
};

/**
 * ja の値が同じ組のうち、**特定のキーだけ**を比べる組から外す例外（C4：ja の値「円」の4キー全部ではなく、通貨の名前の1キーだけ）。
 * 残りのキー同士は各言語で同じ値でなければならない（converter.yen・itemEdit.amountSuffix.jpy・trip.form.rate.suffix.jpy は単位の語）。
 * キー＝ja の値。外すキーと理由つき
 */
const SAME_JA_EXCLUDED_KEYS = {
  // 2027-01-02：頭の 📷 を外して history.empty.action と ja が同じになった。各言語の文は変えていない
  'カメラを開く': { keys: ['tripCreated.button.camera'], why: 'tripCreated.button.camera は作成の直後のボタンの短い表記（Open camera／Appareil photo）、history.empty.action は記録が無い時の案内の文（Open the camera）' },
  // PP-09：相談の「やめる」は送るのを止める（Cancel）。map.draft.cancel の「やめる」は下書きを追加しない（Don’t add）
  // H-X99：位置を決める画面の「やめる」も、写真を替えずに戻る（Cancel）
  'やめる': { keys: ['proplus.assist.stop', 'trip.cover.position.cancel'], why: 'proplus.assist.stop は送信を止めるボタン、trip.cover.position.cancel は変えずに戻るボタン。ほかの「やめる」は「追加しない」の意味で、訳が違う' },
  '位置': { keys: ['trip.cover.adjust'], why: 'trip.cover.adjust は写真の見える位置を直すボタン（Position）、proplus.place.coord.name は地図の上の場所（Location）' },
  '円': {
    keys: ['currency.name.JPY'],
    why: 'currency.name.JPY は通貨の名前（Yen／엔・文頭が大文字。W-03 で「国内」を currency.label.domestic へ分けた素の名前）。他の3キー（converter.yen など）は金額の後ろに付く単位の語（yen・小文字）',
  },
  // PX-08（HD-10）：入力の語は設計書 §6-3 の表（en は大文字の DELETE）。ボタンの文と分けるために別のキー
  '削除': { keys: ['hardDelete.all.word'], why: 'hardDelete.all.word は確認で打つ語（設計書 §6-3 の表。en は DELETE）で、ボタンの common.delete とは別' },
  '場所': { keys: ['proplus.search.group.places'], why: 'proplus.search.group.places は横断検索の結果の種類の見出し（Places：複数の場所）で、項目名（Place）とは単数・複数が違う' },
  'メモ': { keys: ['proplus.search.group.notes'], why: 'proplus.search.group.notes は横断検索の結果の種類の見出し（Notes：複数のメモ）で、項目名（Note）とは単数・複数が違う' },
  // G6：英語の日付の並び（日/月）用の date.dmy.* は、元のキーと ja の値が同じ。英語だけ並びが違う（他の12言語は元のキーと同じ文字列）
  '{month}/{day}': { keys: ['date.dmy.monthDayShort'], why: 'date.dmy.* は英語の「日/月」の並び（{day}/{month}）。ja の値は元のキーと同じで、en だけが違う' },
  '{month}月{day}日（{weekday}）': { keys: ['date.dmy.monthDayWeekday'], why: 'date.dmy.* は英語の「日/月」の並び。en だけが元のキーと違う' },
  '{year}年{month}月{day}日（{weekday}）': { keys: ['date.dmy.yearMonthDayWeekday'], why: 'date.dmy.* は英語の「日/月」の並び。en だけが元のキーと違う' },
  '{year}年{month}月': { keys: ['date.dmy.yearMonth'], why: 'date.dmy.* は英語の「日/月」の並び。en だけが元のキーと違う' },
  '{month}月{day}日': { keys: ['date.dmy.historyMonthDay'], why: 'date.dmy.* は英語の「日/月」の並び。en だけが元のキーと違う' },
  '{month}月{day}日 {time}': { keys: ['date.dmy.savedAtMonthDay'], why: 'date.dmy.* は英語の「日/月」の並び。en だけが元のキーと違う' },
  '今月の残り：{parts}（{month}月{day}日に更新）': { keys: ['date.dmy.quotaMonthRenews'], why: 'date.dmy.* は英語の「日/月」の並び。en だけが元のキーと違う' },
  '予定': { keys: ['proplus.search.group.events'], why: 'proplus.search.group.events は横断検索の結果の種類の見出し（Events：複数の予定）で、nav.proplus.event の項目名（Event）とは単数・複数が違う' },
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
  const usedKeyExceptions = new Set();
  for (const [id, allKeys] of groups) {
    // キー単位の例外：外したキー以外で比べる。外したキーが実際に残りと違う時だけ「使った」とする
    let ks = allKeys;
    const keyException = SAME_JA_EXCLUDED_KEYS[id];
    if (keyException != null) {
      ks = allKeys.filter((k) => !keyException.keys.includes(k));
      for (const lang of LANGS) {
        const rest = new Set(ks.map((k) => JSON.stringify(DICTIONARIES[lang][k])));
        if (keyException.keys.some((k) => allKeys.includes(k) && !rest.has(JSON.stringify(DICTIONARIES[lang][k])))) usedKeyExceptions.add(id);
      }
    }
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
  for (const [id, e] of Object.entries(SAME_JA_EXCLUDED_KEYS)) {
    ok(usedKeyExceptions.has(id), `キー単位の例外が不要になった: ${id}`);
    for (const k of e.keys) ok(groups.get(id)?.includes(k), `例外のキーが ja の値「${id}」の組に無い: ${k}`);
  }
});

test('例外の理由は空でない', () => {
  for (const [id, why] of Object.entries(SAME_JA_DIFFERENT_TRANSLATION)) equal(typeof why === 'string' && why.length > 10, true, id);
  for (const [id, e] of Object.entries(SAME_JA_EXCLUDED_KEYS)) equal(typeof e.why === 'string' && e.why.length > 10, true, id);
});

test('C4：「円」の例外は currency.name.JPY のキーだけ。残りの3キーは各言語で同じ値（例外が広がると、この3キーの食い違いを見逃す）', () => {
  deepEqual(SAME_JA_EXCLUDED_KEYS['円'].keys, ['currency.name.JPY']);
  const yenKeys = keys.filter((k) => ja[k] === '円');
  deepEqual([...yenKeys].sort(), ['converter.yen', 'currency.name.JPY', 'itemEdit.amountSuffix.jpy', 'trip.form.rate.suffix.jpy']);
  for (const lang of LANGS) {
    const rest = new Set(yenKeys.filter((k) => k !== 'currency.name.JPY').map((k) => JSON.stringify(DICTIONARIES[lang][k])));
    equal(rest.size, 1, `${lang}: 円の単位の語の3キーが食い違っている`);
  }
});

// ── GX-17：新しい9言語のための仕組み（判定の関数・用語表の置き場・用語表がまだ無い言語の一覧）─────────────

const GLOSSARY_DIR = fileURLToPath(new URL('./glossary/', import.meta.url));
const CHECK_CLI = fileURLToPath(new URL('../../scripts/i18n/check-glossary.mjs', import.meta.url));
/** 用語表を言語ごとの担当が作る9言語（en・ko・zh-Hant はこのファイルの GLOSSARY が持つ） */
const GLOSSARY_LANGS = ['zh-Hans', 'th', 'es', 'fr', 'de', 'pt', 'id', 'vi', 'it'];
/**
 * 用語表がまだ無い言語の一覧。**用語表（src/i18n/glossary/<言語>.mjs）を足したら、ここからその言語を外す**。
 * 実際に無い言語と一致しなければテストが失敗する（足したのに残っている・無いのに外してある、のどちらも止まる）。
 */
// 2026-12-03：9言語すべての用語表を置いたので空（言語を足して用語表が間に合わない時だけ、ここへ入れる）
const GLOSSARY_PENDING = [];

const existingGlossaries = () => fs.readdirSync(GLOSSARY_DIR).filter((f) => f.endsWith('.mjs')).map((f) => f.slice(0, -4)).sort();

test('用語表がまだ無い言語の一覧（GLOSSARY_PENDING）は、実際に置き場に無い言語と一致する', () => {
  const existing = existingGlossaries();
  // 置き場にあるのは9言語の用語表だけ（en・ko・zh-Hant・ja の表はここに置かない）
  for (const l of existing) ok(GLOSSARY_LANGS.includes(l), `src/i18n/glossary/${l}.mjs: 用語表の言語コードが9言語のどれでもない`);
  const actuallyMissing = GLOSSARY_LANGS.filter((l) => !existing.includes(l)).sort();
  deepEqual([...GLOSSARY_PENDING].sort(), actuallyMissing, '用語表を足したら GLOSSARY_PENDING から外す（外し忘れ・足し忘れ）');
  equal(new Set(GLOSSARY_PENDING).size, GLOSSARY_PENDING.length, 'GLOSSARY_PENDING に重複がある');
  for (const l of GLOSSARY_PENDING) ok(GLOSSARY_LANGS.includes(l), `GLOSSARY_PENDING の ${l} は9言語のどれでもない`);
});

test('置き場（src/i18n/glossary/）にある用語表は全部、辞書と合っている（違反 0 件・古い例外 0 件・形の問題 0 件）', async () => {
  for (const lang of existingGlossaries()) {
    const glossary = (await import(pathToFileURL(path.join(GLOSSARY_DIR, `${lang}.mjs`)).href)).default;
    const result = checkGlossary({ ja, dict: DICTIONARIES[lang], glossary });
    deepEqual(result, { violations: [], staleExceptions: [], problems: [] }, `${lang} の用語表`);
    ok(normalizeTerms(glossary.terms).length > 0, `${lang} の用語表が空`);
  }
});

test('glossary-core：違反を返す（ja の語を含むキーで、訳が許す訳語を1つも含まない）・許す訳語はどれか1つでよい・大小文字は既定で区別しない', () => {
  const jaD = { a: '履歴を見る', b: '履歴', c: '無関係', d: { other: '{count}件の履歴' } };
  const dict = { a: 'See HISTORIAL', b: 'Registro', c: 'x', d: { one: '{count} elemento', other: '{count} historial' } };
  const glossary = { terms: [{ ja: '履歴', allow: ['historial', 'histórico'] }] };
  const r = checkGlossary({ ja: jaD, dict, glossary });
  deepEqual(r.violations.map((v) => v.key), ['b']); // a は大小文字を問わず含む・d は other に含む・c は ja が語を含まない
  deepEqual(r.staleExceptions, []);
  deepEqual(r.problems, []);
  equal(failureCount(r), 1);
  // 大小文字を区別する指定（ko・zh-Hant 相当）：a は大文字なので違反になる
  deepEqual(checkGlossary({ ja: jaD, dict, glossary, ignoreCase: false }).violations.map((v) => v.key), ['a', 'b']);
  // 辞書にキーが無ければ違反
  deepEqual(checkGlossary({ ja: { z: '履歴' }, dict: {}, glossary }).violations.map((v) => v.key), ['z']);
});

test('glossary-core：正規表現の語（先読み・後読み）・オブジェクトの形の terms', () => {
  const jaD = { a: '記録を見る', b: '記録中の旅行' };
  const dict = { a: 'registro', b: 'viaje activo' };
  const g = { terms: [{ ja: '記録(?!中)', allow: ['registro'] }, { ja: '記録中', allow: ['activo'] }] };
  deepEqual(checkGlossary({ ja: jaD, dict, glossary: g }).violations, []);
  // 「記録中」のキーは「記録(?!中)」の対象外（registro を含まなくてよい）
  deepEqual(checkGlossary({ ja: jaD, dict: { a: 'registro', b: 'viaje' }, glossary: g }).violations.map((v) => v.key), ['b']);
  // オブジェクトの形 { ja の語: [訳語] }
  deepEqual(checkGlossary({ ja: jaD, dict, glossary: { terms: { '記録(?!中)': ['registro'], 記録中: ['activo'] } } }).violations, []);
  deepEqual(normalizeTerms({ 履歴: ['h'] }), [{ ja: '履歴', allow: ['h'] }]);
  deepEqual(normalizeTerms(undefined), []);
});

test('glossary-core：例外（理由つき）は見ない・今は要らない例外は「古い例外」として返す', () => {
  const jaD = { a: '履歴', b: '履歴', c: '履歴' };
  const dict = { a: 'Registro', b: 'Registro', c: 'Historial' };
  const glossary = { terms: [{ ja: '履歴', allow: ['historial'] }], except: { 履歴: { a: '理由A', c: '理由C（訳が語を含むようになった）' } } };
  const r = checkGlossary({ ja: jaD, dict, glossary });
  deepEqual(r.violations.map((v) => v.key), ['b']); // a は例外
  deepEqual(r.staleExceptions.map((s) => s.key), ['c']); // c は訳が訳語を含むので例外は要らない
  equal(failureCount(r), 2);
});

test('glossary-core：用語表の形の問題を返す（読めない正規表現・空の訳語・重複・例外の理由が空・例外のキーが辞書に無い・terms に無い用語）', () => {
  const jaD = { a: '履歴' };
  const bad = (glossary) => validateGlossary(glossary, jaD);
  deepEqual(bad({ terms: [{ ja: '履歴', allow: ['h'] }] }), []);
  equal(bad(null).length, 1);
  equal(bad({}).length, 1);
  equal(bad({ terms: 'x' }).length, 1);
  equal(bad({ terms: [{ ja: '(', allow: ['h'] }] }).length, 1);
  equal(bad({ terms: [{ ja: '履歴', allow: [] }] }).length, 1);
  equal(bad({ terms: [{ ja: '履歴', allow: [''] }] }).length, 1);
  equal(bad({ terms: [{ allow: ['h'] }] }).length, 1);
  equal(bad({ terms: [{ ja: '履歴', allow: ['h'] }, { ja: '履歴', allow: ['i'] }] }).length, 1);
  equal(bad({ terms: [{ ja: '履歴', allow: ['h'] }], except: { 履歴: { a: ' ' } } }).length, 1);
  equal(bad({ terms: [{ ja: '履歴', allow: ['h'] }], except: { 履歴: { nope: '理由' } } }).length, 1);
  equal(bad({ terms: [{ ja: '履歴', allow: ['h'] }], except: { 別の語: { a: '理由' } } }).length, 1);
  // 形の問題があれば検査はせず、問題だけを返す
  const r = checkGlossary({ ja: jaD, dict: { a: 'x' }, glossary: { terms: [{ ja: '履歴', allow: [] }] } });
  equal(r.problems.length, 1);
  deepEqual(r.violations, []);
});

test('glossary-core：複数形の値は one・other などを1つにして見る・文字列以外の値は空として扱う', () => {
  equal(textOf({ one: 'a', other: 'b' }), 'a\nb');
  equal(textOf({ other: 'b' }), 'b');
  equal(textOf('s'), 's');
  equal(textOf(undefined), '');
  equal(textOf(null), '');
});

test('check-glossary.mjs：用語表が無ければ終了コード 2・引数が無くても 2・違反があれば 1・合格なら 0', () => {
  const run = (...args) => spawnSync(process.execPath, [CHECK_CLI, ...args], { encoding: 'utf8' });
  const usage = run();
  equal(usage.status, 2);
  ok(usage.stderr.includes('使い方'), usage.stderr);
  // 置き場に無い言語（pending のもの）は、使い方の誤りではなく「用語表が無い」で 2（--glossary-dir を付けない呼び方）
  for (const l of GLOSSARY_PENDING) {
    const r = run(l);
    equal(r.status, 2, l);
    ok(r.stderr.includes('用語表が無い'), `${l}: ${r.stderr}`);
    ok(!r.stderr.includes('使い方'), `${l}: 使い方の誤りになっている ${r.stderr}`);
  }
  // 値を取るオプションの値は言語コードにならない：--glossary-dir の値だけ・値の無い --glossary-dir は使い方の誤り
  equal(run('--glossary-dir', os.tmpdir()).status, 2);
  ok(run('--glossary-dir', os.tmpdir()).stderr.includes('使い方'));
  equal(run('th', '--glossary-dir').status, 2);
  // 辞書が無い言語コードは 2（用語表だけがあっても）
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glossary-cli-'));
  try {
    fs.writeFileSync(path.join(dir, 'xx.mjs'), 'export default { terms: [{ ja: "履歴", allow: ["h"] }] };\n');
    equal(run('xx', '--glossary-dir', dir).status, 2);
    // 実在する言語（th）の辞書で：合格する表・違反する表・形が悪い表
    const th = DICTIONARIES.th;
    const okTerm = th['tabs.history'];
    fs.writeFileSync(path.join(dir, 'th.mjs'), `export default { terms: [{ ja: "履歴", allow: [${JSON.stringify(okTerm)}] }] };\n`);
    const passed = run('th', '--glossary-dir', dir);
    equal(passed.status, 0, passed.stdout + passed.stderr);
    fs.writeFileSync(path.join(dir, 'th.mjs'), 'export default { terms: [{ ja: "履歴", allow: ["ZZZ_NOT_IN_DICT"] }] };\n');
    const failed = run('th', '--glossary-dir', dir);
    equal(failed.status, 1);
    ok(failed.stdout.includes('違反'), failed.stdout);
    fs.writeFileSync(path.join(dir, 'th.mjs'), 'export default { terms: [{ ja: "履歴", allow: [] }] };\n');
    equal(run('th', '--glossary-dir', dir).status, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('check-glossary.mjs：--glossary-dir を付けずに、置き場（src/i18n/glossary/）の用語表で合格（0）・違反（1）になる（置き場を汚さないよう、一時フォルダーに最小の写しを作って実行）', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'glossary-cli-root-'));
  try {
    const repo = fileURLToPath(new URL('../../', import.meta.url));
    const copy = (rel) => {
      fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
      fs.copyFileSync(path.join(repo, rel), path.join(root, rel));
    };
    for (const rel of ['scripts/i18n/check-glossary.mjs', 'scripts/i18n/glossary-core.mjs', 'src/lib/proplus/ts-resolve-hook.mjs', 'src/i18n/dict/ja.ts', 'src/i18n/dict/th.ts']) copy(rel);
    const cli = path.join(root, 'scripts/i18n/check-glossary.mjs');
    const run = (...args) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
    // 用語表が無い（置き場が空）→ 2・「用語表が無い」
    fs.mkdirSync(path.join(root, 'src/i18n/glossary'), { recursive: true });
    const none = run('th');
    equal(none.status, 2);
    ok(none.stderr.includes('用語表が無い'), none.stderr);
    // 正しい用語表 → 合格（0）
    const glossaryFile = path.join(root, 'src/i18n/glossary/th.mjs');
    fs.writeFileSync(glossaryFile, `export default { terms: [{ ja: "履歴", allow: [${JSON.stringify(DICTIONARIES.th['tabs.history'])}] }] };\n`);
    const passed = run('th');
    equal(passed.status, 0, passed.stdout + passed.stderr);
    ok(passed.stdout.includes('合格'), passed.stdout);
    // 違反する用語表 → 1
    fs.writeFileSync(glossaryFile, 'export default { terms: [{ ja: "履歴", allow: ["ZZZ_NOT_IN_DICT"] }] };\n');
    equal(run('th').status, 1);
    // 置き場に無い言語は、置き場に別の言語の表があっても 2
    equal(run('es').status, 2);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
  // 本物の置き場には何も書いていない（この検査が増やしたファイルが無い）
  ok(existingGlossaries().every((l) => GLOSSARY_LANGS.includes(l)));
});

test('check-dict.mjs：値を取るオプション（--long 2）の値を言語コードと取り違えない・--no-han の範囲は拡張A・互換漢字も含む', () => {
  const CLI = fileURLToPath(new URL('../../scripts/i18n/check-dict.mjs', import.meta.url));
  const run = (...args) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8' });
  const a = run('--long', '2', 'th');
  equal(a.status, 0, a.stdout + a.stderr);
  ok(a.stdout.includes('[th]'), a.stdout);
  const b = run('th', '--long', '2');
  equal(b.status, 0, b.stdout + b.stderr);
  equal(run('--long', '2').status, 2); // 言語コードが無い
  equal(run('th', '--long').status, 2); // 値が無い
  equal(run('th', '--long', 'x').status, 2); // 数でない
  const src = fs.readFileSync(CLI, 'utf8');
  const han = src.match(/const HAN = \/(\[[^\]]+\])\//)[1];
  const re = new RegExp(han);
  // 統合漢字・拡張A の端・互換漢字の端
  for (const ch of ['漢', '㐀', '䶿', '一', '鿿', '豈', '﫿']) ok(re.test(ch), `漢字として数える: U+${ch.codePointAt(0).toString(16)}`);
  for (const ch of ['a', 'ก', '📷', '💾', 'あ', 'ー', '㏿', 'ﬀ']) ok(!re.test(ch), `漢字ではない: U+${ch.codePointAt(0).toString(16)}`);
  // 検査の側（i18n-dict.test.mjs の HAN）と同じ範囲
  const dictTest = fs.readFileSync(fileURLToPath(new URL('./i18n-dict.test.mjs', import.meta.url)), 'utf8');
  equal(dictTest.match(/const HAN = \/(\[[^\]]+\])\//)[1], han);
});
