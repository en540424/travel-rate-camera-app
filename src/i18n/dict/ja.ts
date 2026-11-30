/**
 * 日本語の辞書（正本）。キーを足す時はここに足し、en・ko・zh-Hant にも同じキーを足す
 * （足し忘れは `tsc`〈`Record<MessageKey, …>`〉と `i18n-dict.test.mjs`〈補間名〉が止める）。
 * キーは「画面または領域.要素」の平らな文字列。既存の日本語の表示は変えずにここへ移す（GX-07）。
 */
import type { Dictionary } from '../i18n-core';

export const ja = {
  'common.ok': 'OK',
  'common.cancel': 'キャンセル',
  'common.close': '閉じる',
  'common.save': '保存',
  'common.delete': '削除',
  'common.edit': '編集',
  'common.back': '戻る',
  'language.name.ja': '日本語',
  'language.name.en': '英語',
  'language.name.ko': '韓国語',
  'language.name.zh-Hant': '中国語（繁体字）',
  'settings.language.title': '表示言語',
  'settings.language.followsSystem': 'iPhoneの「設定」でこのアプリの言語を変えられます',
  'settings.language.openSystemSettings': '「設定」を開く',
  'count.records': { other: '{count}件' },
  'csv.header.convertedAmount': '換算金額',
  'csv.header.convertedCurrency': '換算通貨',
  'home.convertedLabel': '{currency}換算',
  'totals.otherHome.title': '別の通貨の記録（上の合計に含みません）',
  'totals.otherHome.row': '{currency}：購入済み {purchased}（{purchasedCount}）・候補 {candidate}（{candidateCount}）',
  'totals.noPurchasedInHome': 'この期間の購入済み記録は、別の通貨のものだけです',
  'totals.chartPrimaryHomeOnly': 'グラフには主な通貨の記録だけが入ります。別の通貨の合計は「別の通貨の記録」の欄で確認できます',
  'home.domesticChip': '{currency} 国内',
  'home.domesticModeChip': '{currency} 国内モード',
  'home.inHomeCurrency': '{currency}で',
  'home.inputFromHome': '{currency}から入力する',
  'converter.domesticSubtitle': '国内旅行の買い物を{currency}で記録します',
  'converter.reverseSubtitle': '{currency}から現地の価格を逆算する',
  'converter.domesticTripSub': '{currency}・換算なし',
  'converter.reverseInputLabel': '{currency}の金額を入力',
  'trip.homeOnly': '{currency}のみ',
  'rateSetup.homeOnlyNoConversion': '{currency}のみ（換算なし）',
  'rateSetup.domesticNote': 'この旅行は現地通貨と基準通貨が同じ（{currency}）ため、為替レートの設定は不要です。',
  'rateSetup.savedRecordsNote': 'ⓘ 新しいレートは、これから保存する記録に使われます。すでに保存した記録の{currency}換算額は、保存した時点のレートのまま変わりません（仕様です）。',
  'rateSetup.reflectNote': 'ⓘ 保存するとメイン画面・履歴の{currency}換算に反映されます',
  'tripCreated.body': 'この旅行がアクティブになりました。カメラで読み取った価格は{currency}換算で記録されます。',
  'tripCreated.rateHintWarn': 'この旅行で使うレートを設定してください。設定するまで{currency}換算は表示されません。',
  'numberInput.error.ambiguous': '桁区切りか小数点か判断できません。桁区切りを入れずに入力してください（小数なら {example} のように入力できます）',
  'numberInput.error.ambiguousInteger': '桁区切りを入れずに入力してください',
  'form.checkInput': '入力内容を確認してください',
  'numberInput.error.invalid': '半角の数字と小数点（1つ）だけで入力してください',
  'numberInput.error.negative': 'マイナスの値は入力できません',
  'numberInput.error.tooPrecise': '桁数が多すぎます',
} as const satisfies Dictionary;

export type MessageKey = keyof typeof ja;
