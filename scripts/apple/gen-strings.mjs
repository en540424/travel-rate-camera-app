/**
 * ウィジェット・Watch・文字盤の target の固定の文（13 言語）を `Localizable.xcstrings` に作る（AW-03 の残り。pp12-16 §3-6）。
 *   node scripts/apple/gen-strings.mjs
 * 射影を受け取る前・読めない時に要る文だけ（射影が在る時の見出し・件数の文は、JS が射影の `labels` に入れる）。
 *
 * - 鍵は辞書のキーをそのまま使う（Swift の `TabirateStringKey` が同じ名前を引く）
 * - 差し込み `{count}`・`{h}`・`{m}`・`{time}`・`{tz}` は書き換えない（Swift の `TabirateText.fill` が置き換える）
 * - **確かめていない**：`.xcstrings` の JSON の形を Xcode が読む事・apple-targets が target の resource に取り込む事（設計 §9-2）
 */
import { APP_LANGUAGES, dictText, isMain, writeOutputs } from './strings-lib.mjs';

const { LABEL_DICT_KEYS, NATIVE_DICT_KEYS } = await import('../../src/lib/proplus/apple-labels-core.ts');

/** 開発の言語（どの言語にも当たらない時に使う。`i18n-core.ts` の `DEFAULT_LANGUAGE` と同じ） */
export const SOURCE_LANGUAGE = 'en';

const native = (...names) => names.map((n) => {
  const key = `apple.${n}`;
  if (!NATIVE_DICT_KEYS.includes(key)) throw new Error(`NATIVE_DICT_KEYS に無い: ${key}`);
  return key;
});
const labels = (...names) => names.map((n) => LABEL_DICT_KEYS[n]);

const QUICK = labels('quick.camera', 'quick.translate', 'quick.history', 'quick.calendar');
const STATES = native('noSnapshot', 'expired', 'newerVersion');
const REMAINING = native('inMinutes', 'inHoursMinutes');

/** target → 辞書のキー。ギャラリーの名前などで辞書に文が無い物は入れない（Human が画面と一緒に決める） */
export const TARGET_KEYS = {
  widgets: [
    ...STATES, ...REMAINING, ...native('tripPrep'),
    ...QUICK, // A の行き先の名前（射影が無い時のボタン・設定の選択肢）
    ...labels('today.title', 'list.packing', 'list.shopping'), // C の名前・B の設定の選択肢
    'proplus.lists.scope.trip', 'proplus.lists.scope.daily',
    'proplus.companion.uncheckedCount', // `ops/` を重ねて件数が変わった時（射影の labels は古い件数）
    'proplus.ui.add', 'home.candidates.showMore', // 空の時の「追加」・「ほか n 件」
    // 一覧（ギャラリー）の名前と設定の項目：専用の文がまだ無いので、今ある文で代える（H-AW17。画面の承認の時に決める）
    'app.name', 'proplus.lists.title', 'proplus.notes.filter.all', 'proplus.reminders.field.target',
  ],
  watch: [
    ...STATES, ...REMAINING, ...native('lastSync', 'editInApp'),
    'proplus.companion.uncheckedCount', // 未反映の操作で件数が変わった時
    // Watch のページの切り替えと詳細（射影の labels に無い文。試作が使う物）
    'proplus.lists.scope.trip', 'proplus.lists.scope.daily', 'proplus.lists.phase.before_departure', 'proplus.lists.phase.before_return',
    'proplus.notes.filter.all', 'proplus.lists.field.place', 'proplus.lists.field.memo', 'proplus.event.timeZoneNote', 'proplus.schedule.empty.title',
  ],
  'watch-widgets': [
    ...STATES, ...REMAINING,
    // 文字盤の種類の名前と設定の選択肢（H-AW17：専用の文がまだ無いので、今ある文で代える）
    'app.name', 'proplus.companion.nextEvent', 'proplus.reminders.title', 'proplus.lists.packing.title', 'proplus.lists.shopping.title', 'proplus.reminders.field.target',
  ],
};

function catalog(keys) {
  const strings = {};
  for (const key of [...keys].sort()) {
    const localizations = {};
    for (const lang of APP_LANGUAGES) localizations[lang] = { stringUnit: { state: 'translated', value: dictText(lang, key) } };
    strings[key] = { extractionState: 'manual', localizations };
  }
  return `${JSON.stringify({ sourceLanguage: SOURCE_LANGUAGE, strings, version: '1.0' }, null, 2)}\n`;
}

/** リポジトリからの相対パス → 中身 */
export function buildAppleStrings() {
  return Object.fromEntries(Object.entries(TARGET_KEYS).map(([target, keys]) => [`targets/${target}/Localizable.xcstrings`, catalog(keys)]));
}

if (isMain(import.meta.url)) writeOutputs(buildAppleStrings());
