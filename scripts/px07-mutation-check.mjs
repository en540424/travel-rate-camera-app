/**
 * HD-12・HD-13（H-X52・H-X55。設計書 `design/px07-08-hard-delete-design-2026-12.md` §15）の変異テスト。
 * 実行：`node scripts/px07-mutation-check.mjs`（番号の指定・`--check` も可。終了コード 0＝全部の変異が落ちた）。共通の走らせ方は `scripts/lib/gx18-mutation-runner.mjs`。
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { runMutations } from './lib/gx18-mutation-runner.mjs';
import { guardCli } from './lib/mutation-cli-guard.mjs';

guardCli(import.meta.url);

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RECORDS = 'src/app/trip-records.tsx';
const PART = 'src/components/trip-delete.tsx';
const TRIP_CORE = 'src/lib/hard-delete/trip-delete-screen-core.ts';
const ALL_CORE = 'src/lib/hard-delete/all-delete-screen-core.ts';
const SHEET = 'src/components/domain/AllDataDeleteSheet.tsx';
const CSV_CORE = 'src/lib/trip-csv-export-screen-core.ts';
const CSV_SCREEN = 'src/app/trip-csv-export.tsx';
const HISTORY = 'src/db/queries/history.ts';
const TRIP_CSV = 'src/lib/trip-csv-export.ts';
const FLOW = 'src/lib/hard-delete/trip-delete-flow-core.ts';

const TESTS = [
  'src/components/trip-delete-records-render.test.mjs',
  'src/components/trip-csv-export-render.test.mjs',
  'src/components/all-delete-render.test.mjs',
  'src/lib/hard-delete/trip-delete-screen-core.test.mjs',
  'src/lib/hard-delete/all-delete-screen-core.test.mjs',
  'src/lib/hard-delete/trip-delete-px08-marker.test.mjs',
];

const MUTANTS = [
  { id: 'HD12-01 閲覧のみでない旅行にも赤い行を出す', file: RECORDS, find: '<>{readOnly && deleteTotals.has', replace: '<>{deleteTotals.has' },
  { id: 'HD12-02 合計が読めなくても赤い行を出す', file: RECORDS, find: 'readOnly && deleteTotals.has(trip.id) && ', replace: 'readOnly && ' },
  { id: 'HD12-03 読み直しの失敗で前の合計を残す', file: RECORDS, find: '      setDeleteTotals(NO_TOTALS);\n      throw e;', replace: '      throw e;' },
  { id: 'HD12-04 記録の操作中でも削除を始める', file: PART, find: '    if (!busy?.()) return false;', replace: '    return false;' },
  { id: 'HD12-05 記録の画面が操作中を知らせない', file: RECORDS, find: 'busy: () => busyRef.current', replace: 'busy: () => false' },
  { id: 'HD12-06 見ている旅行でなく別の id を消す', file: PART, find: '        id: trip.id,\n', replace: '        id: 1,\n' },
  { id: 'HD12-07 消えた旅行の記録一覧を隠さない', file: RECORDS, find: '(isDeleted && !tripDelete.leaving)', replace: 'false' },
  { id: 'HD12-08 消している間も「見つかりません」に切り替える', file: RECORDS, find: '(isDeleted && !tripDelete.leaving)', replace: 'isDeleted' },
  { id: 'HD12-09 覆いを置かない', file: RECORDS, find: '      {tripDelete.overlay}\n    </View>\n  );\n}', replace: '    </View>\n  );\n}' },
  { id: 'HD12-10 覆いの下の一覧を触れる', file: RECORDS, find: '        {...tripDelete.behind}\n        data={rows}', replace: '        data={rows}' },
  { id: 'HD12-11 終了していない閲覧のみの旅行でアーカイブを案内する（1 回目）', file: TRIP_CORE, find: "target.readOnly ? 'hardDelete.trip.first.readOnly' : ", replace: '' },
  { id: 'HD12-12 終了していない閲覧のみの旅行でアーカイブを案内する（2 回目）', file: TRIP_CORE, find: 'target.archived || target.readOnly ?', replace: 'target.archived ?' },
  { id: 'HD13-01 CSV のボタンを誰にでも出す', file: ALL_CORE, find: '        ...(target.csv\n          ? [{', replace: '        ...(true\n          ? [{' },
  { id: 'HD13-02 一覧を開く前に段を idle に戻さない', file: ALL_CORE, find: '                set(IDLE);\n                ports.openCsv();', replace: '                ports.openCsv();' },
  { id: 'HD13-03 一覧へ移らない', file: SHEET, find: "openCsv: () => router.push('/trip-csv-export'),", replace: 'openCsv: () => {},' },
  { id: 'HD13-04 使用中の旅行を先にしない', file: CSV_CORE, find: '.sort((a, b) => b.is_active - a.is_active)', replace: '' },
  { id: 'HD13-05 旅行に入っていない記録の行を出さない', file: CSV_CORE, find: 'if (withoutTrip > 0)', replace: 'if (withoutTrip < 0)' },
  { id: 'HD13-06 0 件の行も押せる', file: CSV_CORE, find: ' && row.count > 0', replace: '' },
  { id: 'HD13-07 書き出しの間にほかの行を押せる', file: CSV_CORE, find: "state.exporting === null && ", replace: '' },
  { id: 'HD13-08 DATA_WORK_MARK を立てない', file: CSV_CORE, find: '      ports.mark.current += 1;\n', replace: '' },
  { id: 'HD13-09 失敗の時に DATA_WORK_MARK を戻さない', file: CSV_CORE, find: '      } finally {\n        ports.mark.current -= 1;\n', replace: '        ports.mark.current -= 1;\n      } finally {\n' },
  { id: 'HD13-10 読めない時に空の一覧を見せる', file: CSV_CORE, find: "set({ status: 'error', rows: [] })", replace: "set({ status: 'ready', rows: [] })" },
  { id: 'HD13-11 旅行に入っていない記録から trip_id が NULL の物を落とす', file: HISTORY, find: "'trip_id IS NULL OR NOT EXISTS", replace: "'trip_id IS NOT NULL AND NOT EXISTS" },
  { id: 'HD13-12 旅行の行が無い記録を落とす', file: HISTORY, find: "'trip_id IS NULL OR NOT EXISTS (SELECT 1 FROM trips WHERE trips.id = conversion_history.trip_id)'", replace: "'trip_id IS NULL'" },
  { id: 'HD13-13 旅行の書き出しに 500 件の上限を掛ける', file: TRIP_CSV, find: 'getHistoryForTrip(db, trip.id, ALL_ROWS)', replace: 'getHistoryForTrip(db, trip.id, 500)' },
  { id: 'HD13-14 旅行に入っていない記録に 500 件の上限を掛ける', file: HISTORY, find: "WHERE ${WITHOUT_TRIP_WHERE_SQL} ORDER BY created_at DESC`", replace: "WHERE ${WITHOUT_TRIP_WHERE_SQL} ORDER BY created_at DESC LIMIT 500`" },
  { id: 'HD13-15 Pro でない人にも一覧を出す', file: CSV_SCREEN, find: " || !isPro) return", replace: ') return' },
  { id: 'HD13-16 Web でも一覧を出す', file: CSV_SCREEN, find: " || Platform.OS === 'web'", replace: '' },
  { id: 'HD11-01 全データの削除の印が在っても旅行の削除を始める', file: FLOW, find: "if (allDataMarkerHoldsProPlus(await readAllDataDeleteMarker(kv))) return { kind: 'not_ready' };", replace: '' },
  { id: 'HD11-02 全データの削除の印が在っても Pro+ に書く', file: FLOW, find: 'if (allDataMarkerHoldsProPlus(await readAllDataDeleteMarker(kv))) return false;', replace: '' },
];

runMutations({ root: ROOT, tests: TESTS, mutants: MUTANTS });
