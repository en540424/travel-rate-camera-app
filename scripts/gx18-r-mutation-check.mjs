/**
 * GX-18 単位 R（独立検品の小さい直し）の変異テスト。実行：`node scripts/gx18-r-mutation-check.mjs`（終了コード 0＝全部の変異が落ちた）。
 * 検品者が挙げた変異（G5-01・G5-02・G5-09・G6-19）と、R2・R3・R4 で足した試験を確かめる。共通の走らせ方は `scripts/lib/gx18-mutation-runner.mjs`。
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { runMutations } from './lib/gx18-mutation-runner.mjs';
import { guardCli } from './lib/mutation-cli-guard.mjs';

guardCli(import.meta.url);

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LDC = 'src/utils/locale-date-core.ts';
const INDEX = 'src/i18n/index.ts';
const REGION = 'src/i18n/region-format.ts';
const ANA = 'src/app/(tabs)/(records)/analytics.tsx';
const HIST = 'src/app/(tabs)/(records)/history/index.tsx';
const DETAIL = 'src/app/(tabs)/(records)/history/item-detail.tsx';
const SCHED = 'src/app/proplus/schedule.tsx';

const TESTS = [
  'src/utils/locale-date-core.test.mjs',
  'src/utils/locale-date-g6.test.mjs',
  'src/i18n/date-order-wiring.test.mjs',
  'src/i18n/region-format.test.mjs',
];

const MUTANTS = [
  { id: 'R-01（検品 G5-01）格子の日付を真夜中の Date から作る', file: LDC, find: 'const d = new Date(year, month0, day, 12);', replace: 'const d = new Date(year, month0, day);' },
  // 注：1日の曜日・月の長さを真夜中の Date から作る変異は、2000〜2040 年の全418ゾーンで正しい暦と同じ結果（差が出るのは Pacific/Kiritimati・Enderbury の 1994-12・1995-1 だけ＝範囲の外）なので、検出できない同値の変異として入れない
  { id: 'R-02（検品 G5-02 の近縁）1日の曜日を UTC で読む', file: LDC, find: 'const firstDow = new Date(year, month0, 1, 12).getDay();', replace: 'const firstDow = new Date(year, month0, 1, 12).getUTCDay();' },
  { id: 'R-03（検品 G5-09）マスの曜日を UTC で読む', file: LDC, find: 'weekday: d.getDay() as Weekday0,', replace: 'weekday: d.getUTCDay() as Weekday0,' },
  { id: 'R-05 マスの日付キーを UTC の年月日で作る', file: LDC, find: 'dateKey: `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`,', replace: 'dateKey: `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`,' },
  { id: 'R-06（R2・G6-21 相当）translatorFor が並びを固定の地域（GB）で決める', file: INDEX, find: 'dateOrderOf(language, REGION_FORMAT.regionCode)', replace: "dateOrderOf(language, 'GB')" },
  { id: 'R-07（R2）translatorFor がキャッシュを引かず毎回作る', file: INDEX, find: '  let t = translators.get(language);', replace: '  let t: TypedTranslator | undefined = undefined;' },
  { id: 'R-08（R2）キャッシュのキーが言語でなく英語に固定', file: INDEX, find: '  let t = translators.get(language);', replace: "  let t = translators.get('en');" },
  { id: 'R-09（R2）並びの判定をキャッシュを引く前（呼ばれるたび）に移す', file: INDEX, find: '  let t = translators.get(language);\n  if (!t) {\n    const order = dateOrderOf(language, REGION_FORMAT.regionCode);', replace: '  const order = dateOrderOf(language, REGION_FORMAT.regionCode);\n  let t = translators.get(language);\n  if (!t) {' },
  { id: 'R-10（R3）getRegionFormat の中でも setRegionalFormatsEnabled を呼ぶ', file: REGION, find: '  return REGION_FORMAT;\n}', replace: '  setRegionalFormatsEnabled(true);\n  return REGION_FORMAT;\n}' },
  { id: 'R-11（R4・検品 G6-19）分析：formatClockTime の言語を固定の文字列にする', file: ANA, find: 'formatClockTime(p.hours, p.minutes, REGION_FORMAT.clock, language, t)', replace: "formatClockTime(p.hours, p.minutes, REGION_FORMAT.clock, 'ja', t)" },
  { id: 'R-12（R4）履歴：formatClockTime の言語を固定の文字列にする', file: HIST, find: 'formatClockTime(hours, minutes, REGION_FORMAT.clock, language, t)', replace: "formatClockTime(hours, minutes, REGION_FORMAT.clock, 'en', t)" },
  { id: 'R-13（R4）記録の詳細：formatClockTime の言語を固定の文字列にする', file: DETAIL, find: 'formatClockTime(hours, minutes, REGION_FORMAT.clock, language, t)', replace: "formatClockTime(hours, minutes, REGION_FORMAT.clock, 'ja', t)" },
  { id: 'R-14（R4）Pro+ の予定：formatEventTimeLocal の言語を固定の文字列にする', file: SCHED, find: 'formatEventTimeLocal(e, t, REGION_FORMAT.clock, language)', replace: "formatEventTimeLocal(e, t, REGION_FORMAT.clock, 'ja')" },
];

runMutations({ root: ROOT, tests: TESTS, mutants: MUTANTS });
