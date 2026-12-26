/**
 * GX-18 G5（週の始まり）の変異テスト。実行：`node scripts/gx18-g5-mutation-check.mjs`（終了コード 0＝全部の変異が落ちた）。
 * 共通の走らせ方は `scripts/lib/gx18-mutation-runner.mjs`。
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { runMutations } from './lib/gx18-mutation-runner.mjs';
import { guardCli } from './lib/mutation-cli-guard.mjs';

guardCli(import.meta.url);

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LDC = 'src/utils/locale-date-core.ts';
const CAL = 'src/app/(tabs)/(records)/calendar/index.tsx';
const RFC = 'src/utils/region-format-core.ts';
const REGION = 'src/i18n/region-format.ts';

const TESTS = [
  'src/utils/locale-date-core.test.mjs',
  'src/utils/region-format-core.test.mjs',
  'src/i18n/region-format.test.mjs',
  'src/constants/currencies-w03.test.mjs',
  'src/utils/format-g3b.test.mjs',
];

const MUTANTS = [
  { id: 'G5-01 weekdayColumns が週の始まりを見ない（常に日曜始まり）', file: LDC, find: 'Array.from({ length: 7 }, (_, i) => ((fw + i) % 7) as Weekday0)', replace: 'Array.from({ length: 7 }, (_, i) => (i % 7) as Weekday0)' },
  { id: 'G5-02 weekdayColumns が逆順に並べる', file: LDC, find: 'Array.from({ length: 7 }, (_, i) => ((fw + i) % 7) as Weekday0)', replace: 'Array.from({ length: 7 }, (_, i) => ((fw + 7 - i) % 7) as Weekday0)' },
  { id: 'G5-03 weekdayColumns の7で割った余りを外す', file: LDC, find: 'Array.from({ length: 7 }, (_, i) => ((fw + i) % 7) as Weekday0)', replace: 'Array.from({ length: 7 }, (_, i) => (fw + i) as Weekday0)' },
  { id: 'G5-04 buildMonthGrid の先頭の空きが週の始まりを見ない（日曜固定）', file: LDC, find: 'const lead = (firstDow - fw + 7) % 7;', replace: 'const lead = firstDow % 7;' },
  { id: 'G5-05 buildMonthGrid の先頭の空きの +7 を落とす（負になる）', file: LDC, find: 'const lead = (firstDow - fw + 7) % 7;', replace: 'const lead = (firstDow - fw) % 7;' },
  { id: 'G5-06 各マスの weekday が1日ずれる', file: LDC, find: 'weekday: d.getDay() as Weekday0,', replace: 'weekday: ((d.getDay() + 1) % 7) as Weekday0,' },
  { id: 'G5-07 最後の行の埋めが、ちょうど7の倍数の時も1週足す', file: LDC, find: 'const trailing = cells.length % 7 === 0 ? 0 : 7 - (cells.length % 7);', replace: 'const trailing = 7 - (cells.length % 7);' },
  { id: 'G5-08 前の月の日数を取り違える（2か月前の末日）', file: LDC, find: 'const daysInPrev = new Date(year, month0, 0, 12).getDate();', replace: 'const daysInPrev = new Date(year, month0 - 1, 0, 12).getDate();' },
  { id: 'G5-09 前の月の埋めのマスを「その月の日」とする', file: LDC, find: 'cells.push(cellOf(year, month0 - 1, daysInPrev - i, false));', replace: 'cells.push(cellOf(year, month0 - 1, daysInPrev - i, true));' },
  { id: 'G5-10 safeFirstWeekday が -1 を通す（範囲の下限が1つ小さい。7 を通す変異は 7 で割った余りで 0 と同じ＝同値なので使わない）', file: LDC, find: 'v >= 0 && v <= 6 ? (v as Weekday0) : 0', replace: 'v >= -1 && v <= 6 ? (v as Weekday0) : 0' },
  { id: 'G5-21 safeFirstWeekday が 8 を通す（範囲の上限が2つ多い）', file: LDC, find: 'v >= 0 && v <= 6 ? (v as Weekday0) : 0', replace: 'v >= 0 && v <= 8 ? (v as Weekday0) : 0' },
  { id: 'G5-11 1日の曜日を取り違える（翌月の1日）', file: LDC, find: 'const firstDow = new Date(year, month0, 1, 12).getDay();', replace: 'const firstDow = new Date(year, month0 + 1, 1, 12).getDay();' },
  { id: 'G5-12 カレンダー：見出しの土曜の色を列の番号で付ける', file: CAL, find: '                    weekday === 6 && styles.saturday,\n', replace: '                    weekdayColumns(REGION_FORMAT.firstWeekday).indexOf(weekday) === 6 && styles.saturday,\n' },
  { id: 'G5-13 カレンダー：見出しが週の始まりを見ない（日曜固定の並び）', file: CAL, find: 'weekdayColumns(REGION_FORMAT.firstWeekday).map((weekday) =>', replace: 'weekdayColumns(0).map((weekday) =>' },
  { id: 'G5-14 カレンダー：格子が週の始まりを見ない（日曜固定）', file: CAL, find: 'buildMonthGrid(displayYear, displayMonth + 1, REGION_FORMAT.firstWeekday)', replace: 'buildMonthGrid(displayYear, displayMonth + 1, 0)' },
  { id: 'G5-15 カレンダー：日付のマスの日曜に土曜の色を付ける', file: CAL, find: 'cell.weekday === 0 && styles.sunday', replace: 'cell.weekday === 0 && styles.saturday' },
  { id: 'G5-16 カレンダー：日付のマスの土曜の色を日曜の曜日で付ける', file: CAL, find: 'cell.weekday === 6 && styles.saturday', replace: 'cell.weekday === 0 && styles.saturday' },
  { id: 'G5-17 カレンダー：格子の月を1つずらす（表示月の翌月）', file: CAL, find: 'buildMonthGrid(displayYear, displayMonth + 1, REGION_FORMAT.firstWeekday)', replace: 'buildMonthGrid(displayYear, displayMonth + 2, REGION_FORMAT.firstWeekday)' },
  { id: 'G5-18 既定の地域書式の週の始まりが月曜（フラグが偽でも日曜始まりでなくなる）', file: RFC, find: '  firstWeekday: 0,\n};', replace: '  firstWeekday: 1,\n};' },
  { id: 'G5-19 端末の週の始まりを読まない（常に日曜）', file: RFC, find: 'firstWeekday: normalizeFirstWeekday(prefs.firstWeekday),', replace: 'firstWeekday: 0,' },
  { id: 'G5-20 フラグが偽でも端末の値を読む（読み取りの条件を外す）', file: REGION, find: 'freezeRegionFormat(\n  REGIONAL_FORMATS\n    ?', replace: 'freezeRegionFormat(\n  true\n    ?' },
];

runMutations({ root: ROOT, tests: TESTS, mutants: MUTANTS });
