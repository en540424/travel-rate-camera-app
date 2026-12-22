/**
 * H-X18（旅行中に保存した日時を現地のまま保つ）の変異検査：H-X18 で足した規則を1か所ずつ壊し、H-X18 の試験が落ちる（＝その規則を見張っている）ことを確かめる。
 * 設計書 `hx18-design` §6-5。形は `fx-w10c-mutation-check.mjs` と同じ（`applyEdits`・`--check`・番号の指定）。**gx18 系の共通の道具（`scripts/lib/gx18-mutation-runner.mjs`）は使わない**（`--check` を受けないため）。
 *   node scripts/hx18-mutation-check.mjs            全部
 *   node scripts/hx18-mutation-check.mjs 3 12       番号を指定
 *   node scripts/hx18-mutation-check.mjs --check    from が各ちょうど1回あるか（と、`by` が指す試験の id が試験にあるか）だけ確かめる（試験は走らせない・ファイルは書かない）
 *
 * - 元のバイト列（改行も）を保存し、1か所ずつ書き換えて、対象の試験だけを走らせ、必ず元に戻す（異常終了でも戻す）。CRLF のファイルは LF に直して当て、元が CRLF なら戻す。
 * - `from` は、その文字列がファイルに**ちょうど1回**ある時だけ使う（0回・2回以上なら検査の失敗）。
 * - 「止まった」＝試験が落ちた。「時間切れ」「試験が走らなかった」は止まった数に入れず別に数える。
 * - 各変異の第4要素 `by` は、**止めるはずの試験の id**（試験の題の先頭。`S-4`＝`history-local-time-hx18.test.mjs` の「S-4 …」）。**落ちた試験の題を `by` と照らし合わせて分ける**：
 *   `stopped`＝`by` の試験が落ちた（狙った試験が見張っている）／`OTHER`＝**別の試験で止まった**（落ちたが `by` の試験は1つも落ちていない：狙った試験が見張っていないので、`by` か試験を見直す。終了コード 4）。
 *   流した結果の「←」の後ろに落ちた試験の題が出る（`--check` は `by` の id が試験の題にあるかを確かめる）。`schema: true` の変異は、重い移行の試験（`SCHEMA_TESTS`）も流す。
 * - 振る舞いで止める変異（H27〜H31・H50・H51・H57〜H65・H70）は、`src/hooks/use-history-web-rows-core.ts`・`src/utils/history-date-core.ts`・`history.ts` などの**関数そのもの**を壊し、
 *   それを実行する試験（S-3〜S-5・S-8・W-1〜W-4・C-2・D-4・D-7 など）が止める。配線の変異（H66〜H69：画面・フックが共有の関数を呼ぶ形）は、呼び方の文字列の一致で止まる静的な試験（C-5 の静的・W-5・S-7）が止める。
 * - H27〜H31・H50・H51・H57〜H70 の `by` は、書いた時点では**流して確かめていない**（`--check` で `from` と試験の id の存在だけ確かめた）。初めて流して「別の試験で止まった」（OTHER）が出たら、`by` を実際に落ちた試験へ直す。
 * - 範囲：版 8 の端末の同時の移行の試験（`schema-migration-v8-interleave.test.mjs`・約 40 秒）は流さない（列の数が変わる変異は M-4・M-5 〈`schema-migration-v8.test.mjs`〉が止める）。
 * - メモリ：試験は1本ずつ（`--test-concurrency=1`）。環境変数 `HX18_MUT_CONCURRENCY` で変えられる。動かす間は、ほかの試験・編集をしない（ファイルを書き換えるため）。
 * - 規則を変えたら、この一覧と試験の不変条件を見直す（CLAUDE.md の「規則を変えたら」と同じ考え方）。
 */
import './lib/mutation-cli-guard.mjs';
import { spawnSync } from 'node:child_process';
import { Buffer } from 'node:buffer';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
/** 全部の変異で流す試験（H-X18 の新しい試験5本と、書く・読む・CSV・辞書・出所の表示に関わる既存の試験） */
const TESTS = [
  'src/hooks/use-history-web-rows-hx18.test.mjs',
  'src/db/queries/history-local-time-hx18.test.mjs',
  'src/utils/history-date-hx18.test.mjs',
  'src/lib/csv-export-hx18.test.mjs',
  'src/db/schema-migration-v8-hx18.test.mjs',
  'src/db/queries/history-w07.test.mjs',
  'src/db/queries/history-save-flow-w07.test.mjs',
  'src/db/queries/history-w07-review.test.mjs',
  'src/utils/history-date-gx18.test.mjs',
  'src/utils/rate-source-w07.test.mjs',
  'src/utils/screen-wiring-w07.test.mjs',
  'src/lib/csv-export-ja-bytes.test.mjs',
  'src/lib/csv-export-i18n.test.mjs',
  'src/i18n/gx07g-screens.test.mjs',
  'src/i18n/i18n-dict.test.mjs',
];
/** 列・移行に触れる変異（`schema: true`）が追加で流す、重めの試験（版 7・版 8 の全部の移行・守り） */
const SCHEMA_TESTS = ['src/db/schema-migration-v8.test.mjs', 'src/db/schema-migration-v8-guard.test.mjs'];
const TIMEOUT_MS = 300_000;

const SCHEMA = 'src/db/schema.ts';
const HIST = 'src/db/queries/history.ts';
const LT = 'src/db/queries/history-local-time-core.ts';
const ZONE = 'src/lib/device-time-zone.ts';
const DC = 'src/utils/history-date-core.ts';
const RS = 'src/utils/rate-source-core.ts';
const CSVC = 'src/lib/csv-export-core.ts';
const DM = 'src/app/data-management.tsx';
const WEB = 'src/hooks/use-history.web.ts';
const WEBALL = 'src/hooks/use-all-history.web.ts';
/** Web の行の読み込み・組み立て・書き換え（2つのフックが呼ぶ共有の純粋な関数。H-X18 の独立検品〈中-2〉） */
const WROWS = 'src/hooks/use-history-web-rows-core.ts';
const dict = (lang) => `src/i18n/dict/${lang}.ts`;
const J = (...lines) => lines.join('\n');

/**
 * [番号の見出し, ファイル, [[from, to], …], { by: [止めるはずの試験の id…], schema?: true }]
 * 等しい変異と判断して入れなかった物（`-0` を 0 に直さない変異は等しくない：H14 として入れ、S-1 の `Object.is` が止める）：
 *  - 端末の時刻帯の名前（`created_time_zone`）を書かない変異：札は復元に使わない。書かない場合の試験（名前が NULL でも時差は残る・S-3・S-5）は固定するが、「名前を必ず書く」ことは試験で固定しない（読めない端末で NULL になるのが正しいため）
 */
const M = [
  // ── 列（schema.ts の V8_COLUMNS・移行） ──
  ['H01 V8_COLUMNS から時差の列（created_utc_offset_min）を外す', SCHEMA, [["  'ALTER TABLE conversion_history ADD COLUMN created_utc_offset_min INTEGER',\n", '']], { by: ['M-8', 'T-1', 'T-2', 'S-3'], schema: true }],
  ['H02 V8_COLUMNS から名前の列（created_time_zone）を外す', SCHEMA, [["  'ALTER TABLE conversion_history ADD COLUMN created_time_zone TEXT',\n", '']], { by: ['M-8', 'T-1', 'T-2', 'S-3'], schema: true }],
  ['H03 時差の列の型を INTEGER から TEXT にする（`typeof` が text になる）', SCHEMA, [["ADD COLUMN created_utc_offset_min INTEGER'", "ADD COLUMN created_utc_offset_min TEXT'"]], { by: ['M-8', 'T-1', 'S-3'], schema: true }],
  ['H04 名前の列の型を TEXT から INTEGER にする', SCHEMA, [["ADD COLUMN created_time_zone TEXT'", "ADD COLUMN created_time_zone INTEGER'"]], { by: ['M-8', 'T-1'], schema: true }],
  ['H05 時差の列に既定値 0 を付ける（旧い行が 0 と読める）', SCHEMA, [["ADD COLUMN created_utc_offset_min INTEGER'", "ADD COLUMN created_utc_offset_min INTEGER DEFAULT 0'"]], { by: ['M-6', 'M-8', 'T-1', 'T-2'], schema: true }],
  ['H06 移行が旧い行へ時差を補う UPDATE を流す（推定して書き換える）', SCHEMA, [["    await db.runAsync('PRAGMA user_version = 8');", J("    await db.runAsync('UPDATE conversion_history SET created_utc_offset_min = 540 WHERE created_utc_offset_min IS NULL');", "    await db.runAsync('PRAGMA user_version = 8');")]], { by: ['M-6', 'T-1', 'T-2'], schema: true }],
  ['H07 版 8 の端末で列を確かめ直さない（11列の端末に2列が足されない）', SCHEMA, [['  if (fromVersion >= 8 && (await missingV8Columns(db)).length === 0) return;', '  if (fromVersion >= 8) return;']], { by: ['T-2'], schema: true }],
  ['H08 名前の列（created_time_zone）を NOT NULL・既定値 0 つきにする（旧い行が 0 になり、NULL でなくなる）', SCHEMA, [["ADD COLUMN created_time_zone TEXT'", "ADD COLUMN created_time_zone TEXT NOT NULL DEFAULT 0'"]], { by: ['M-6', 'M-8', 'T-1', 'T-2'], schema: true }],

  // ── 保存（時差・名前を書く側） ──
  ['H09 時差の符号を逆にする（東京が −540）', LT, [['  const offset = -at.getTimezoneOffset();', '  const offset = at.getTimezoneOffset();']], { by: ['S-1', 'S-3'] }],
  ['H10 書く側の範囲の検査を外す（範囲外・小数・NaN をそのまま書く）', LT, [['isValidUtcOffsetMin(offset) ? (offset === 0 ? 0 : offset) : null', 'offset']], { by: ['S-1', 'S-6'] }],
  ['H11 範囲の上限を +900 に広げる（書く側と読む側の1つの検査）', DC, [['export const UTC_OFFSET_MIN_UPPER = 840;', 'export const UTC_OFFSET_MIN_UPPER = 900;']], { by: ['S-1', 'S-6', 'D-4'] }],
  ['H12 範囲の下限を −780 に広げる', DC, [['export const UTC_OFFSET_MIN_LOWER = -720;', 'export const UTC_OFFSET_MIN_LOWER = -780;']], { by: ['S-1', 'S-6', 'D-4'] }],
  ['H13 範囲の上限を +780 に狭める（+14:00 が使えない）', DC, [['export const UTC_OFFSET_MIN_UPPER = 840;', 'export const UTC_OFFSET_MIN_UPPER = 780;']], { by: ['S-1', 'S-6', 'D-1'] }],
  ['H14 UTC の `-0` を 0 に直さない（DB に実数の -0 が入る）', LT, [['isValidUtcOffsetMin(offset) ? (offset === 0 ? 0 : offset) : null', 'isValidUtcOffsetMin(offset) ? offset : null']], { by: ['S-1', 'S-3'] }],
  ['H15 範囲の検査が整数を要求しない（小数の時差を通す）', DC, [["typeof value === 'number' && Number.isInteger(value) && value >= UTC_OFFSET_MIN_LOWER", "typeof value === 'number' && value >= UTC_OFFSET_MIN_LOWER"]], { by: ['S-1', 'S-6', 'D-4'] }],
  ['H16 v8 の INSERT が `created_at` を明示しない（時差の瞬間と別に DB の既定値が入る）', HIST, [
    ['rate_fetched_at, created_at, created_utc_offset_min, created_time_zone)', 'rate_fetched_at, created_utc_offset_min, created_time_zone)'],
    ['     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,', '     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,'],
    ['      saved.createdAt,\n      saved.utcOffsetMin,', '      saved.utcOffsetMin,'],
  ], { by: ['S-7', 'S-4'] }],
  ['H17 `created_at` を別の Date（関数の先頭の now）から書く（時差と別の瞬間）', HIST, [['      saved.createdAt,\n      saved.utcOffsetMin,', '      now,\n      saved.utcOffsetMin,']], { by: ['S-4', 'S-7'] }],
  ['H18 `purchased_at` を別の Date（now）から書く', HIST, [['isPurchased ? saved.createdAt : null,', 'isPurchased ? now : null,']], { by: ['S-3', 'S-4', 'S-7'] }],
  ['H19 時差を購入した記録にだけ書く（候補は NULL）', HIST, [['      saved.utcOffsetMin,\n      saved.timeZone,', '      isPurchased ? saved.utcOffsetMin : null,\n      saved.timeZone,']], { by: ['S-3'] }],
  ['H20 名前を読めない時に `UTC` を補う（見ていない時刻帯を書く）', ZONE, [["return typeof zone === 'string' && zone !== '' ? zone : null;", "return typeof zone === 'string' && zone !== '' ? zone : 'UTC';"]], { by: ['S-2', 'S-7'] }],
  ['H21 名前を読んで例外の時に `UTC` を補う', ZONE, [['  } catch {\n    return null;\n  }', "  } catch {\n    return 'UTC';\n  }"]], { by: ['S-2', 'S-7'] }],
  ['H22 名前の形の検査を外す（何でも書く）', LT, [['  return TIME_ZONE_NAME.test(value) ? value : null;', '  return value;']], { by: ['S-2'] }],
  ['H23 名前の長さの上限を外す', LT, [['  if (value.length < 1 || value.length > TIME_ZONE_NAME_MAX) return null;', '  if (value.length < 1) return null;']], { by: ['S-2'] }],
  ['H24 名前の読み取りの例外を握らない（読めない端末で保存が落ちる）', LT, [['  try {\n    timeZone = normalizeTimeZoneName(readZone());\n  } catch {\n    timeZone = null;\n  }', '  timeZone = normalizeTimeZoneName(readZone());']], { by: ['S-2'] }],
  ['H25 `captureSaveTime` が引数の Date でなく新しい Date から時差を作る', LT, [['  const offset = -at.getTimezoneOffset();', '  const offset = -new Date().getTimezoneOffset();']], { by: ['S-1', 'S-4'] }],
  ['H26 v8 の列の確認が2列を見ない（4列だけの DB で v8 の INSERT を使い、no such column で落ちる）', HIST, [['ready = HISTORY_V8_COLUMNS.every((c) => names.has(c)) && HISTORY_LOCAL_TIME_COLUMNS.every((c) => names.has(c));', 'ready = HISTORY_V8_COLUMNS.every((c) => names.has(c));']], { by: ['S-5'] }],
  ['H27 `captureSaveTime` を列の確認の前（関数の先頭）に移す（確認の await の分だけ古い瞬間）', HIST, [
    ["    const saved = captureSaveTime(new Date(), readDeviceTimeZoneName);\n", ''],
    ["  const now = new Date().toISOString().replace('T', ' ').slice(0, 19);\n  // 先に検査する", "  const now = new Date().toISOString().replace('T', ' ').slice(0, 19);\n  const saved = captureSaveTime(new Date(), readDeviceTimeZoneName);\n  // 先に検査する"],
  ], { by: ['S-4', 'S-7'] }], // 振る舞い：列の確認の await の間に時計が進む試験（S-4）が、確認の前に取った古い瞬間を止める。S-7 は静的な位置の確認
  // ── Web の保存・読み込み（共有の純粋な関数 `use-history-web-rows-core.ts` を壊す。実行する試験 W-1〜W-4 が止める） ──
  ['H28 Web の保存が時差を書かない（`buildWebHistoryRow`）', WROWS, [['    created_utc_offset_min: cols === null ? null : saved.utcOffsetMin,', '    created_utc_offset_min: null,']], { by: ['W-2', 'W-3'] }],
  ['H29 Web の保存の `created_at` を引数の Date でなく現在の時計から作る（`buildWebHistoryRow`）', WROWS, [['  const now = saved.createdAt;', "  const now = new Date().toISOString().replace('T', ' ').slice(0, 19);"]], { by: ['W-3'] }],
  ['H30 Web の読み込みが時差を落とす（`storedHistoryRowFromJson`。2つのフックとも・読むたびに NULL になる）', WROWS, [['    created_utc_offset_min: r.created_utc_offset_min ?? null,\n', '']], { by: ['W-1', 'W-2'] }],
  ['H31 全旅行の Web の読み込みが共有の関数の結果の時差を NULL に戻す（`use-all-history.web.ts`・カレンダー・分析で日付が戻る）', WEBALL, [['.map((r) => storedHistoryRowFromJson(r))', '.map((r) => ({ ...storedHistoryRowFromJson(r), created_utc_offset_min: null }))']], { by: ['W-2'] }],

  // ── 表示（日付・時刻の読み方） ──
  ['H32 日付キーが保存時の時差を使わない（端末の時刻帯のまま）', DC, [['  return localPartsOf(parseStoredUtc(row.created_at), recordOffsetAt(row, offsetAt)).dateKey;', '  return localPartsOf(parseStoredUtc(row.created_at), offsetAt).dateKey;']], { by: ['D-1', 'D-5'] }],
  ['H33 時刻が保存時の時差を使わない', DC, [['  const { hours, minutes } = localPartsOf(parseStoredUtc(row.created_at), recordOffsetAt(row, offsetAt));', '  const { hours, minutes } = localPartsOf(parseStoredUtc(row.created_at), offsetAt);']], { by: ['D-1', 'D-3'] }],
  ['H34 読む側の範囲の検査を外す（範囲外・文字・NaN の時差を使う）', DC, [['  return isValidUtcOffsetMin(value) ? value : null;', "  return typeof value === 'number' ? value : null;"]], { by: ['D-4', 'S-6'] }],
  ['H35 `entry_date` より保存時の時差を優先する（日付の指定が効かなくなる）', DC, [['  if (row.entry_date) return row.entry_date;\n  return localPartsOf(parseStoredUtc(row.created_at), recordOffsetAt(row, offsetAt)).dateKey;', '  if (row.entry_date && savedUtcOffsetMin(row) === null) return row.entry_date;\n  return localPartsOf(parseStoredUtc(row.created_at), recordOffsetAt(row, offsetAt)).dateKey;']], { by: ['D-3'] }],
  ['H36 時差が NULL の行を名前（札）から復元する（名前を計算に使う）', DC, [['  return saved === null ? fallback : () => saved;', "  return saved === null ? ((row as { created_time_zone?: unknown }).created_time_zone === 'Asia/Tokyo' ? () => 540 : fallback) : () => saved;"]], { by: ['D-2'] }],
  ['H37 保存時の時差を無視して常に端末の時差を返す（`recordOffsetAt` が fallback のまま）', DC, [['  return saved === null ? fallback : () => saved;', '  return fallback;']], { by: ['D-1', 'D-2'] }],
  ['H38 SQL の広めの窓の上端を1日狭める（時差の大きい行が窓から落ちる）', DC, [['toExclusive: shiftDateKey(range.to, 2) };', 'toExclusive: shiftDateKey(range.to, 1) };']], { by: ['D-5'] }],
  ['H39 SQL の広めの窓の下端を1日狭める', DC, [['return { from: shiftDateKey(range.from, -1), toExclusive', 'return { from: shiftDateKey(range.from, 0), toExclusive']], { by: ['D-5'] }],
  ['H40 `history-date-core.ts` が別の層を import する（自己完結を破る）', DC, [["const pad2 = (n: number) => String(n).padStart(2, '0');", "import { isRateSource } from '@/db/queries/history-provenance-core';\nconst pad2 = (n: number) => String(n).padStart(2, '0');"]], { by: ['D-7'] }],
  ['H41 記録の詳細の取得日時が保存時の時差を使わない', RS, [['fetched: formatFetchedAt(row.rate_fetched_at, recordOffsetAt(row, deviceOffsetMinutesAt)),', 'fetched: formatFetchedAt(row.rate_fetched_at),']], { by: ['D-7'] }],

  // ── CSV ──
  ['H42 CSV の「現地の日時」が時差を足さない', DC, [['  const d = new Date(ms + offset * 60_000);\n  if (Number.isNaN(d.getTime())) return null;', '  const d = new Date(ms);\n  if (Number.isNaN(d.getTime())) return null;']], { by: ['D-4', 'C-2'] }],
  ['H43 「UTCとの時差」の符号を逆にする', DC, [["`UTC${minutes < 0 ? '-' : '+'}", "`UTC${minutes < 0 ? '+' : '-'}"]], { by: ['D-4', 'C-2', 'C-3'] }],
  ['H44 「UTCとの時差」の `UTC` を落とす（数式の守りの `\'` が付く）', DC, [["`UTC${minutes < 0 ? '-' : '+'}", "`${minutes < 0 ? '-' : '+'}"]], { by: ['D-4', 'C-2', 'C-3'] }],
  ['H45 CSV が常に2列を足す（全部 NULL の記録でも今と違うバイト）', CSVC, [['  const localTime = hasSavedLocalTime(rows);', '  const localTime = true;']], { by: ['C-1'] }],
  ['H46 CSV が2列を足さない（時差のある記録でも）', CSVC, [['  const localTime = hasSavedLocalTime(rows);', '  const localTime = false;']], { by: ['C-2'] }],
  ['H47 2列を足す時も先頭の「保存日時」を UTC と明示しない（案C を外す）', CSVC, [['    headers[SAVED_AT_COLUMN] = localTimeHeaders.savedAtUtc;\n', '']], { by: ['C-2'] }],
  ['H48 時差の無い行の2セルを補う（旧い記録に時差を作る）', CSVC, [['escapeCsvField(row.savedAtLocal ?? null, delimiter), escapeCsvField(row.utcOffset ?? null, delimiter)', "escapeCsvField(row.savedAtLocal ?? row.createdAt, delimiter), escapeCsvField(row.utcOffset ?? 'UTC+09:00', delimiter)"]], { by: ['C-2'] }],
  ['H49 「あるか」の判定が null のセルも「ある」とする（全部 NULL でも列が増える）', CSVC, [['cellPresent(row.utcOffset) || cellPresent(row.savedAtLocal)', 'row.utcOffset !== undefined || cellPresent(row.savedAtLocal)']], { by: ['C-1'] }],
  ['H50 行 → CSV の2つのセルが「UTCとの時差」を作らない（`savedLocalCsvCells`。画面が呼ぶ関数）', DC, [['utcOffset: utcOffsetText(savedUtcOffsetMin(row)) };', 'utcOffset: null };']], { by: ['C-2', 'C-5'] }],
  ['H51 行 → CSV の2つのセルに名前（#13）を足す（`savedLocalCsvCells`）', DC, [['return { savedAtLocal: savedLocalDateTimeText(row), utcOffset: utcOffsetText(savedUtcOffsetMin(row)) };', "return { savedAtLocal: savedLocalDateTimeText(row), utcOffset: utcOffsetText(savedUtcOffsetMin(row)), timeZone: (row as { created_time_zone?: unknown }).created_time_zone };"]], { by: ['C-5'] }],
  ['H52 `csvLabelsFromTranslator` の「保存日時(UTC)」が既存の「保存日時」の辞書キー', CSVC, [["      savedAtUtc: t('csv.header.savedAtUtc'),", "      savedAtUtc: t('csv.header.savedAt'),"]], { by: ['C-4'] }],
  ['H53 「保存日時」の位置の定数を 1 にする', CSVC, [['export const SAVED_AT_COLUMN = 0;', 'export const SAVED_AT_COLUMN = 1;']], { by: ['C-2', 'C-4'] }],
  ['H54 ja の「保存日時(UTC)」から UTC を落とす', dict('ja'), [["  'csv.header.savedAtUtc': '保存日時(UTC)',", "  'csv.header.savedAtUtc': '保存日時',"]], { by: ['C-4'] }],
  ['H55 de の「現地の保存日時」のキーが欠ける', dict('de'), [["  'csv.header.savedAtLocal':", "  'csv.header.savedAtLocalX':"]], { by: ['C-4'] }],
  ['H56 en の「UTCとの時差」を「現地の保存日時」と同じ文言にする', dict('en'), [["  'csv.header.utcOffset': 'UTC offset',", "  'csv.header.utcOffset': 'Saved at (local)',"]], { by: ['C-4'] }],

  // ── 独立検品の追加（H57〜）：入れ替え・出所なしの保存・書き換え・補完・既定値・列の確認・配線 ──
  ['H57 v8 の INSERT が時差と名前を入れ替えて書く（時差の列に名前・名前の列に時差）', HIST, [['      saved.utcOffsetMin,\n      saved.timeZone,', '      saved.timeZone,\n      saved.utcOffsetMin,']], { by: ['S-3', 'S-7'] }],
  ['H58 出所なしの保存でも v8 の INSERT を使う（出所なしの記録に時差と名前を書く）', HIST, [
    ['  if (cols !== null && (v8Columns ?? (await hasHistoryV8Columns(db)))) {', '  if (v8Columns ?? (await hasHistoryV8Columns(db))) {'],
    ['      cols.rate_source,\n      cols.rate_date,\n      cols.rate_provider,\n      cols.rate_fetched_at,\n', '      cols?.rate_source ?? null,\n      cols?.rate_date ?? null,\n      cols?.rate_provider ?? null,\n      cols?.rate_fetched_at ?? null,\n'],
  ], { by: ['S-5'] }],
  ['H59 購入の切り替え（Web・共有の `togglePurchasedRows`）が時差と名前を NULL に書き戻す', WROWS, [['          purchased_at: isPurchased ? now : null,\n          updated_at: now,\n        }', '          purchased_at: isPurchased ? now : null,\n          updated_at: now,\n          created_utc_offset_min: null,\n          created_time_zone: null,\n        }']], { by: ['W-2', 'W-4'] }],
  ['H60 記録日の変更（Web・共有の `entryDateRows`）が時差を書き換える', WROWS, [['{ ...r, entry_date: entryDate, updated_at: now }', '{ ...r, entry_date: entryDate, updated_at: now, created_utc_offset_min: 0 }']], { by: ['W-4'] }],
  ['H61 購入の切り替え（native の `markPurchased`）が時差の列を書き換える', HIST, [['`UPDATE conversion_history SET is_purchased = ?, purchased_at = ?, updated_at = ? WHERE id = ?`,', '`UPDATE conversion_history SET is_purchased = ?, purchased_at = ?, created_utc_offset_min = NULL, updated_at = ? WHERE id = ?`,']], { by: ['S-8', 'S-7'] }],
  ['H62 記録日の変更（native の `updateEntryDate`）が時差の列を書き換える', HIST, [['`UPDATE conversion_history SET entry_date = ?, updated_at = ? WHERE id = ?`,', '`UPDATE conversion_history SET entry_date = ?, created_utc_offset_min = 0, updated_at = ? WHERE id = ?`,']], { by: ['S-8', 'S-7'] }],
  ['H63 CSV の現地の保存日時が、時差の無い行を端末の時差で補う（`savedLocalDateTimeText`）', DC, [['  const offset = savedUtcOffsetMin(row);\n  if (offset === null) return null;\n  const ms = parseStoredUtc(row.created_at);', '  const offset = savedUtcOffsetMin(row) ?? -new Date(parseStoredUtc(row.created_at)).getTimezoneOffset();\n  const ms = parseStoredUtc(row.created_at);']], { by: ['D-4', 'C-5'] }],
  ['H64 記録の詳細の取得日時の既定（時差を渡さない呼び方）が、端末の時刻帯でなく UTC になる（`formatFetchedAt`）', RS, [['export function formatFetchedAt(iso: unknown, offsetAt: OffsetMinutesAt = deviceOffsetMinutesAt): string | null {', 'export function formatFetchedAt(iso: unknown, offsetAt: OffsetMinutesAt = () => 0): string | null {']], { by: ['D-7'] }],
  ['H65 v8 の列の確認が「4列かつ2列」でなく「4列または2列」（4列だけの DB でも v8 の INSERT を使い、no such column で落ちる）', HIST, [['ready = HISTORY_V8_COLUMNS.every((c) => names.has(c)) && HISTORY_LOCAL_TIME_COLUMNS.every((c) => names.has(c));', 'ready = HISTORY_V8_COLUMNS.every((c) => names.has(c)) || HISTORY_LOCAL_TIME_COLUMNS.every((c) => names.has(c));']], { by: ['S-5', 'T-2'] }],
  // 配線（フックと画面が共有の関数を正しく呼ぶこと）：関数の振る舞いでなく、呼び方の文字列の一致で止まる
  ['H66 画面が2つのセル（現地の保存日時・UTCとの時差）を CSV の行へ渡さない（配線・静的）', DM, [['              ...savedLocalCsvCells(row),\n', '']], { by: ['C-5'] }],
  ['H67 画面が名前（#13）を CSV の行へ渡す（配線・静的）', DM, [['              ...savedLocalCsvCells(row),\n', '              ...savedLocalCsvCells(row),\n              timeZone: row.created_time_zone,\n']], { by: ['C-5'] }],
  ['H68 Web の保存が端末の名前の読み取りを渡さない（配線・静的）', WEB, [['              new Date(),\n              readDeviceTimeZoneName,\n', '              new Date(),\n              () => null,\n']], { by: ['W-5', 'S-7'] }],
  ['H69 Web の保存が現在でない Date を渡す（配線・静的）', WEB, [['              new Date(),\n              readDeviceTimeZoneName,\n', '              new Date(0),\n              readDeviceTimeZoneName,\n']], { by: ['W-5', 'S-7'] }],
  ['H70 Web（`use-history.web.ts`）の読み込みが共有の関数の結果の時差を NULL に戻す（フックの関数を実行して止まる）', WEB, [['.map((r) => storedHistoryRowFromJson(r))', '.map((r) => ({ ...storedHistoryRowFromJson(r), created_utc_offset_min: null }))']], { by: ['W-2'] }],
];

/** `by` の id（`S-4`・`M-8` など）が試験の題の先頭にあるか（`--check`） */
function testTitleExists(id) {
  const re = new RegExp(`test\\(['\`]${id.replace(/[-]/g, '\\-')}[ 　：]`);
  return [...TESTS, ...SCHEMA_TESTS].some((t) => existsSync(join(ROOT, t)) && re.test(readFileSync(join(ROOT, t), 'utf8')));
}

/** 落ちた試験の題が `by` の id で始まるか（`S-4 …`・`W-2 …`。題は `id` の後に空白か「：」が続く） */
function titleHasId(title, id) {
  return new RegExp(`^${id.replace(/[-]/g, '\\-')}[ 　：]`).test(title);
}

function applyEdits(text, edits, label) {
  let out = text;
  for (const [from, to] of edits) {
    const n = out.split(from).length - 1;
    if (n !== 1) throw new Error(`「${label}」：from が ${n} 回ある（1回でなければならない）：${from.slice(0, 70)}`);
    out = out.replace(from, () => to);
  }
  return out;
}

function runTests(extra = []) {
  const r = spawnSync(process.execPath, ['--test', `--test-concurrency=${process.env.HX18_MUT_CONCURRENCY ?? '1'}`, ...TESTS, ...extra], { cwd: ROOT, encoding: 'utf8', timeout: TIMEOUT_MS, maxBuffer: 64 * 1024 * 1024 });
  if (r.error && r.error.code === 'ETIMEDOUT') return { stopped: false, unknown: 'timeout', why: '時間切れ', failed: [] };
  const out = `${r.stdout}\n${r.stderr}`;
  const failed = [...out.matchAll(/^✖ (.+?) \(\d/gm)].map((m) => m[1]).filter((v, i, a) => a.indexOf(v) === i);
  const fail = Number((/^ℹ fail (\d+)/m.exec(out) ?? [])[1] ?? NaN);
  if (Number.isNaN(fail)) return { stopped: false, unknown: 'not_run', why: '試験が走らなかった', failed };
  return { stopped: fail > 0 || r.status !== 0, why: fail > 0 ? `${fail}件が落ちた` : '', failed };
}

if (process.argv.includes('--check')) {
  let bad = 0;
  M.forEach(([label, file, edits, opts], i) => {
    try {
      applyEdits(readFileSync(join(ROOT, file), 'utf8').replace(/\r\n/g, '\n'), edits, label);
    } catch (e) {
      bad += 1;
      console.log(`BROKEN ${i + 1} ${e.message}`);
    }
    for (const id of opts?.by ?? []) {
      if (!testTitleExists(id)) {
        bad += 1;
        console.log(`BROKEN ${i + 1} 「${label}」：by の試験 id「${id}」が試験の題に無い`);
      }
    }
    if (!opts?.by || opts.by.length === 0) {
      bad += 1;
      console.log(`BROKEN ${i + 1} 「${label}」：by（止めるはずの試験）が無い`);
    }
  });
  for (const t of [...TESTS, ...SCHEMA_TESTS]) {
    if (!existsSync(join(ROOT, t))) {
      bad += 1;
      console.log(`BROKEN 試験が無い：${t}`);
    }
  }
  console.log(`変異 ${M.length} 件の from を確認：壊れている ${bad} 件`);
  process.exit(bad === 0 ? 0 : 1);
}

const picks = process.argv.slice(2).map(Number).filter((n) => Number.isInteger(n));
const targets = M.map((m, i) => [i + 1, m]).filter(([n]) => picks.length === 0 || picks.includes(n));

// 元の試験が通ることを先に確かめる（通らない状態で変異を回すと全部「止まった」に見える）
const base = runTests(SCHEMA_TESTS);
if (base.stopped || base.unknown) {
  console.error(`元の状態で試験が通らない：${base.why}\n${base.failed.join('\n')}`);
  process.exit(2);
}

const originals = new Map();
const restoreAll = () => {
  for (const [file, buf] of originals) writeFileSync(join(ROOT, file), buf);
};
process.on('exit', restoreAll);
process.on('SIGINT', () => process.exit(130));
process.on('SIGTERM', () => process.exit(143));

const rows = [];
for (const [n, [label, file, edits, opts]] of targets) {
  const path = join(ROOT, file);
  const buf = readFileSync(path);
  originals.set(file, buf);
  let row;
  try {
    const crlf = buf.includes(Buffer.from('\r\n'));
    const text = buf.toString('utf8').replace(/\r\n/g, '\n');
    const mutated = applyEdits(text, edits, label);
    writeFileSync(path, Buffer.from(crlf ? mutated.replace(/\n/g, '\r\n') : mutated, 'utf8'));
    const r = runTests(opts?.schema ? SCHEMA_TESTS : []);
    const expected = opts?.by ?? [];
    // 落ちた試験の題を `by` と照らし合わせる：`by` の試験が落ちていれば狙い通り（hit）・落ちたが `by` の試験は1つも落ちていなければ「別の試験で止まった」
    const hit = r.stopped && r.failed.some((title) => expected.some((id) => titleHasId(title, id)));
    row = { n, label, file, stopped: r.stopped, hit, unknown: r.unknown ?? null, why: r.why, by: r.failed, expected };
  } catch (e) {
    row = { n, label, file, stopped: false, hit: false, why: `検査の失敗：${e.message}`, by: [], broken: true, expected: opts?.by ?? [] };
  } finally {
    writeFileSync(path, buf);
    originals.delete(file);
  }
  rows.push(row);
  const kind = row.broken ? 'BROKEN ' : row.stopped ? (row.hit ? 'stopped' : 'OTHER  ') : row.unknown === 'timeout' ? 'TIMEOUT' : row.unknown === 'not_run' ? 'NOTRUN ' : 'ESCAPED';
  const detail = row.stopped
    ? row.hit
      ? `  ← ${row.by.find((t) => row.expected.some((id) => titleHasId(t, id))) ?? row.by[0]}  [期待: ${row.expected.join('・')}]`
      : `  ← 別の試験で止まった：${row.by.slice(0, 2).join(' ／ ') || row.why}  [期待: ${row.expected.join('・')}（どれも落ちていない）]`
    : `  (${row.why})`;
  console.log(`${kind} ${String(n).padStart(2)} ${label}${detail}`);
}

// 「時間切れ」「試験が走らなかった」は、試験が変異を見張った証拠にならない：「止まった」に入れず別に数える
const timedOut = rows.filter((r) => r.unknown === 'timeout');
const notRun = rows.filter((r) => r.unknown === 'not_run');
const escaped = rows.filter((r) => !r.stopped && !r.unknown);
const other = rows.filter((r) => r.stopped && !r.hit);
console.log(`\n変異 ${rows.length} 件：止まった（狙った試験で）${rows.filter((r) => r.hit).length}・別の試験で止まった ${other.length}・時間切れ ${timedOut.length}・試験が走らなかった ${notRun.length}・すり抜け ${escaped.length}`);
if (timedOut.length + notRun.length > 0) console.log('時間切れ・試験が走らなかった変異は「止まった」に数えていない（個別に確認する）');
if (other.length > 0) console.log('「別の試験で止まった」変異は、`by` の試験が見張っていない（`by` か試験を見直す）：' + other.map((r) => `H${String(r.n).padStart(2, '0')}`).join('・'));
process.exit(escaped.length > 0 ? 1 : timedOut.length + notRun.length > 0 ? 3 : other.length > 0 ? 4 : 0);
