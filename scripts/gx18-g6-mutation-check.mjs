/**
 * GX-18 G6（日付の並び・12・24時間）の変異テスト。実行：`node scripts/gx18-g6-mutation-check.mjs`（終了コード 0＝全部の変異が落ちた）。
 * 共通の走らせ方は `scripts/lib/gx18-mutation-runner.mjs`。
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { runMutations } from './lib/gx18-mutation-runner.mjs';
import { guardCli } from './lib/mutation-cli-guard.mjs';

guardCli(import.meta.url);

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LDC = 'src/utils/locale-date-core.ts';
const CORE = 'src/i18n/i18n-core.ts';
const INDEX = 'src/i18n/index.ts';
const EN = 'src/i18n/dict/en.ts';
const JA = 'src/i18n/dict/ja.ts';
const HIST = 'src/app/(tabs)/(records)/history/index.tsx';
const DETAIL = 'src/app/(tabs)/(records)/history/item-detail.tsx';
const ANA = 'src/app/(tabs)/(records)/analytics.tsx';
const SCHED = 'src/app/proplus/schedule.tsx';

const TESTS = [
  'src/utils/locale-date-g6.test.mjs',
  'src/utils/locale-date-core.test.mjs',
  'src/i18n/date-order-wiring.test.mjs',
  'src/i18n/i18n-core.test.mjs',
  'src/i18n/i18n-dict.test.mjs',
  'src/i18n/region-format.test.mjs',
];

const MUTANTS = [
  { id: 'G6-01 dateOrderOf が言語を見ない（英語以外も地域で切り替える）', file: LDC, find: "if (language !== 'en') return 'default';", replace: '' },
  { id: 'G6-02 dateOrderOf：地域が読めない時（null）に dmy を返す', file: LDC, find: "if (typeof regionCode !== 'string' || regionCode.trim() === '') return 'default';", replace: "if (typeof regionCode !== 'string' || regionCode.trim() === '') return 'dmy';" },
  { id: 'G6-03 月/日の地域から JP を落とす', file: LDC, find: "'PH', 'CA', 'JP', 'KR', 'CN', 'TW',", replace: "'PH', 'CA', 'KR', 'CN', 'TW'," },
  { id: 'G6-04 月/日の地域に GB を足す', file: LDC, find: "'PH', 'CA', 'JP', 'KR', 'CN', 'TW',", replace: "'PH', 'CA', 'GB', 'JP', 'KR', 'CN', 'TW'," },
  { id: 'G6-05 dateOrderOf が地域の大文字・小文字を区別する', file: LDC, find: 'MONTH_FIRST_REGIONS.has(regionCode.trim().toUpperCase())', replace: 'MONTH_FIRST_REGIONS.has(regionCode.trim())' },
  { id: 'G6-06 置き換えの表：monthDayShort の行き先を取り違える', file: LDC, find: "'date.monthDayShort': 'date.dmy.monthDayShort',", replace: "'date.monthDayShort': 'date.dmy.monthDayWeekday'," },
  { id: 'G6-07 置き換えの表：月の更新日の1行を落とす', file: LDC, find: "  'aiTranslation.quota.monthRenews': 'date.dmy.quotaMonthRenews',\n", replace: '' },
  { id: 'G6-08 resolveDateKey が default でも置き換える', file: LDC, find: "if (order !== 'dmy') return key;", replace: '' },
  { id: 'G6-09 formatClockTime：読めない clock を12時間にする', file: LDC, find: "if (clock !== '12h') return `${pad2(hours)}:${minute}`;", replace: "if (clock === '24h') return `${pad2(hours)}:${minute}`;" },
  { id: 'G6-10 formatClockTime：ja の 0〜11 を ko にする', file: LDC, find: "const hour = language === 'ja' ? rest", replace: "const hour = language === 'ko' ? rest" },
  { id: 'G6-11 formatClockTime：0時を 12 にしない', file: LDC, find: 'rest === 0 ? 12 : rest', replace: 'rest === 0 ? 0 : rest' },
  { id: 'G6-12 formatClockTime：12時を午前にする（境目が1つずれる）', file: LDC, find: "hours < 12 ? 'time.period.am'", replace: "hours <= 12 ? 'time.period.am'" },
  { id: 'G6-13 formatClockTime：時を 12 で割った余りにしない', file: LDC, find: 'const rest = hours % 12;', replace: 'const rest = hours % 24;' },
  { id: 'G6-14 formatClockTime：分を0で埋めない', file: LDC, find: 'const minute = pad2(minutes);', replace: 'const minute = String(minutes);' },
  { id: 'G6-15 formatClockTime：24時（範囲外）を通す', file: LDC, find: 'hours > 23', replace: 'hours > 24' },
  { id: 'G6-16 formatClockTime：24時間の時を0で埋めない', file: LDC, find: "`${pad2(hours)}:${minute}`;\n  const rest", replace: "`${hours}:${minute}`;\n  const rest" },
  { id: 'G6-17 formatEventTimeLocal：終了の時刻を12時間にしない', file: LDC, find: '? clockOfLocal(e.endsLocal, t, clock, language)', replace: '? e.endsLocal.slice(11, 16)' },
  { id: 'G6-18 formatEventTimeLocal：同じ日かの判定を逆にする', file: LDC, find: 'e.endsLocal.slice(0, 10) === e.startsLocal.slice(0, 10)', replace: 'e.endsLocal.slice(0, 10) !== e.startsLocal.slice(0, 10)' },
  { id: 'G6-19 createTranslator：置き換えの表のキーを置き換えない', file: CORE, find: 'Object.hasOwn(keyAlias, key) ? keyAlias[key] : key', replace: 'key' },
  { id: 'G6-20 createTranslator：表が無い時も表を引く（既定の関数が変わる）', file: CORE, find: 'if (!keyAlias) return (key, params) => translate(dicts, language, key, params);', replace: 'if (!keyAlias) return (key, params) => translate(dicts, language, key, { ...params });' },
  { id: 'G6-21 translatorFor：並びを固定の地域（GB）で決める', file: INDEX, find: 'dateOrderOf(language, REGION_FORMAT.regionCode)', replace: "dateOrderOf(language, 'GB')" },
  { id: 'G6-22 translatorFor：キャッシュを引かず毎回作る（キャッシュのキーは言語だけ。単位 R の R2 で並びをキーから外した）', file: INDEX, find: '  let t = translators.get(language);', replace: '  let t: TypedTranslator | undefined = undefined;' },
  { id: 'G6-23 translatorFor：default の時も置き換えの表を渡す', file: INDEX, find: "order === 'dmy' ? DATE_ORDER_KEY_ALIASES : undefined", replace: 'DATE_ORDER_KEY_ALIASES' },
  { id: 'G6-24 辞書 en：date.dmy.monthDayShort が月/日のまま', file: EN, find: "'date.dmy.monthDayShort': '{day}/{month}',", replace: "'date.dmy.monthDayShort': '{month}/{day}'," },
  { id: 'G6-25 辞書 ja：午前と午後を取り違える', file: JA, find: "'time.period.am': '午前',", replace: "'time.period.am': '午後'," },
  { id: 'G6-26 辞書 en：time.h12 の語順を変える', file: EN, find: "'time.h12': '{hour}:{minute} {period}',", replace: "'time.h12': '{period} {hour}:{minute}'," },
  { id: 'G6-27 履歴：時刻の clock を24時間に固定する', file: HIST, find: 'formatClockTime(hours, minutes, REGION_FORMAT.clock, language, t)', replace: "formatClockTime(hours, minutes, '24h', language, t)" },
  { id: 'G6-28 記録の詳細：時刻を手で組む（formatClockTime を通さない）', file: DETAIL, find: 'const time = formatClockTime(hours, minutes, REGION_FORMAT.clock, language, t);', replace: "const time = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;" },
  { id: 'G6-29 分析：今日の時刻の clock を24時間に固定する', file: ANA, find: 'formatClockTime(p.hours, p.minutes, REGION_FORMAT.clock, language, t)', replace: "formatClockTime(p.hours, p.minutes, '24h', language, t)" },
  { id: 'G6-30 Pro+ の予定：clock を24時間に固定する', file: SCHED, find: 'formatEventTimeLocal(e, t, REGION_FORMAT.clock, language)', replace: "formatEventTimeLocal(e, t, '24h', language)" },
];

runMutations({ root: ROOT, tests: TESTS, mutants: MUTANTS });
