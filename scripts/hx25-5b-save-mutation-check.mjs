/**
 * H-X25 5-B・B5（旅行を明示して保存する流れ `saveHistoryEntryToTrip` と、`insertHistory` の `entryDate`〈買った日〉）の変異検査：B5 で足した規則を1か所ずつ壊し、B5 の試験が落ちる（＝その規則を見張っている）ことを確かめる。
 * 形は `scripts/hx25-5b-mutation-check.mjs`（B0〜B3b）と同じ（`applyEdits`・`--check`・`--self-test`・番号の指定。**共通の走らせ方は写した物で、他の道具は呼ばない**）。B4 の変異は別の道具（`hx25-5b-mutation-check.mjs`）に置く。
 *   node scripts/hx25-5b-save-mutation-check.mjs            全部
 *   node scripts/hx25-5b-save-mutation-check.mjs 3 12       番号を指定
 *   node scripts/hx25-5b-save-mutation-check.mjs --check    from が各ちょうど1回あるか・`by` が指す試験の id が試験にあるか・**変異を入れた後も構文として通るか**を確かめる（試験は走らせない・ファイルを書き換えない）
 *   node scripts/hx25-5b-save-mutation-check.mjs --self-test  構文の確かめ自体の確認（良い例は通り・壊れた例は止まる）だけ行う（試験は走らせない・ファイルを書き換えない）
 *
 * - 元のバイト列（改行も）を保存し、1か所ずつ書き換えて、対象の試験だけを走らせ、必ず元に戻す（異常終了でも戻す）。CRLF のファイルは LF にして入れ替え、書き戻す時に CRLF へ戻す。
 * - `from` は、その文字列がファイルに**ちょうど1回**ある時だけ使う（0回・2回以上なら検査の失敗）。**`history-save-flow.ts` には `saveHistoryEntry` と `saveHistoryEntryToTrip` の2つの関数があり、本文が似ている**ので、
 *   新しい関数の変異の `from` は第3要素の目印（`SCOPE`＝`export async function saveHistoryEntryToTrip(`）より**後ろ**でちょうど1回あればよい（目印より前＝既存の関数は触れない）。
 * - 各変異の第4要素 `by` は、**止めるはずの試験の題の先頭**（`B5-3`・`B5-S2` など。B5 の試験は題の先頭に id を付けた。既存の試験は題の先頭の文字列）。
 *   `stopped`＝`by` の試験が落ちた／`OTHER`＝別の試験で止まった（`by` の試験は1つも落ちていない）／`ESCAPED`＝どの試験も落ちなかった（試験の穴）。
 * - **構文の確かめ**：変異を入れた `.ts`・`.mjs` を repo の `typescript`（`transpileModule`）で読み、構文が壊れていたら**「止まった」でなく `ERROR`（不合格）**に数える。`ERROR` の変異は試験を走らせない。
 * - 範囲：tsc・lint は流さない（**型は確かめない**。変異は「その行・規則だけを壊す」書き方で、型が合わない物がある）。hook・画面（B6）は無いので見ない。
 * - **等価で入れなかった物**：
 *   ①`getActiveTrips` の並びを `resolveRecordingTripId` の前に自前で並べ替える：`getActiveTrips` の SQL の並びと `sortLiveTrips` の並びが同じで、結果が同じ。
 *   ②`entryDate` の形の検査を `insertHistory` から外して流れの先頭へ移す：結果の形は変わるが書かれない（形の悪い日 × Free の終了した旅行は今は blocked〈readOnly〉、先頭へ動かすと throw）。どちらも1行も書かれないので、書き込みの有無を見る試験では区別できない（検査の位置は B5-S4 が静的に固定する）。
 *   ③`deps.isPro` が真の時の `recordingTripId` を `null` 以外にする：Pro は `isTripReadOnly` が常に偽で、第3引数を見ない。
 *   ④旅行の読み直しの結果の `trip.target_currency` を読み直した行の値で置く変異は #10 に入れた（置くと確認が常に通る）。読み直した行を別の目的で使う書き方はこの関数に無い。
 * - 規則を変えたら、この一覧と試験の不変条件を見直す（CLAUDE.md の「規則を変えたら」と同じ考え方）。
 * - メモリ：試験は1本ずつ（`--test-concurrency=1`）。動かす間は、ほかの試験・編集をしない（ファイルを書き換えるため）。
 */
import './lib/mutation-cli-guard.mjs';
import { spawnSync } from 'node:child_process';
import { Buffer } from 'node:buffer';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
/** 全部の変異で流す試験（B5 の新しい試験〈本番相当の `__DEV__=false` と、別のプロセスで `__DEV__=true` にして読む開発の Build の試験〉・保存の流れの既存の試験・書く側の既存の試験・hook の配線の既存の試験・insertHistory の既存の試験） */
const TESTS = [
  'src/db/queries/history-save-flow-hx25.test.mjs',
  'src/db/queries/history-save-flow-hx25-dev.test.mjs',
  'src/db/queries/history-save-flow-w07.test.mjs',
  'src/db/queries/history-local-time-hx18.test.mjs',
  'src/db/queries/history-w07.test.mjs',
  'src/hooks/use-history-core.test.mjs',
];
const TIMEOUT_MS = 300_000;

const FLOW = 'src/db/queries/history-save-flow.ts';
const HIST = 'src/db/queries/history.ts';
const EDC = 'src/db/queries/history-entry-date-core.ts';
/** `history-save-flow.ts` の新しい関数の始まり。第3要素にこの目印を付けた編集は、これより後ろだけを見る */
const SCOPE = 'export async function saveHistoryEntryToTrip(';
const J = (...lines) => lines.join('\n');

const JUDGE = "    if (isTripReadOnly(deps.isPro, tripId, recordingTripId)) return { blocked: true, reason: 'readOnly' };\n";
const PREREAD = "    if ((await getTripById(db, tripId)) == null) throw new TripHomeCurrencyChangedError('missing');\n";
const LIVE_READ = '        recordingTripId = resolveRecordingTripId(await getActiveTrips(db));';
const COLS = '    const v8Columns = input.provenance === undefined ? undefined : await hasHistoryV8Columns(db);\n';
const COLS_COMMENT = '    // ③列の確認（出所を渡された時だけ。④〜⑥の前に済ませる）\n';
const INSERT_OPEN = '        insert: () =>\n          insertHistory(';
const INSERT_CLOSE = '            input.entryDate,\n          ),\n      },';
const V8_ARGS_END = '      saved.timeZone,\n      ...entryDateParams(dated),\n';
const V7_ARGS_END = '    category ?? null,\n    ...entryDateParams(dated),\n';
const V8_VALUES = 'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, dated),';
const V7_VALUES = 'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, dated),';
const SHAPE = 'const ENTRY_DATE_SHAPE = /^(\\d{4})-(\\d{2})-(\\d{2})$/;';
const LEAP = '(year % 4 === 0 && year % 100 !== 0) || year % 400 === 0';
const CATCH = "      } catch {\n        // 許す向きに倒さない。値・旅行の情報は出さない（原因の例外も出さない）\n        console.warn('[saveHistoryEntryToTrip: live trips read failed]');\n        return { blocked: true, reason: 'unreadable' };\n      }";
const WARN_LINE = "        console.warn('[saveHistoryEntryToTrip: live trips read failed]');\n";
const LIMIT = "    if (result.blocked) return { blocked: true, reason: 'limit' };\n";
const RELOAD_TAIL = LIMIT + '  } finally {\n    deps.saving.current = false;\n  }\n  await deps.reloadAfterWrite();\n  return { blocked: false };\n}';
const GUARD = "    if (!(Number.isSafeInteger(tripId) && tripId > 0)) throw new TripHomeCurrencyChangedError('missing');\n";
const HOME_READ = '        readTripHome: isTripReadOnly(deps.isPro, tripId, null) ? () => getLiveTripHomeCurrency(db, tripId) : () => getTripHomeCurrency(db, tripId),';
const TRIPS = 'src/db/queries/trips.ts';
const LIVE_SQL = "'SELECT target_currency FROM trips WHERE id = ? AND archived_at IS NULL',";
const SHAPE_RE = String.raw`const INSERT_SHAPE = /^(INSERT INTO \w+ \([^()]*)(\)\s*VALUES \()([^()]*)\)$/;`;

/**
 * [番号の見出し, ファイル, [[from, to, 目印?], …], { by: [止めるはずの試験の題の先頭…] }]
 */
const M = [
  // ── Free の「読むだけ」の判定（②） ──
  ['B5-01 Free の読むだけの判定を外す（終了した旅行へ Free が足せる）', FLOW, [[JUDGE, '', SCOPE]], { by: ['B5-3', 'B5-S2'] }],
  ['B5-02 isPro を反転して判定へ渡す（Pro が止まり Free が通る）', FLOW, [['isTripReadOnly(deps.isPro, tripId, recordingTripId)) return', 'isTripReadOnly(!deps.isPro, tripId, recordingTripId)) return', SCOPE]], { by: ['B5-1', 'B5-3'] }],
  ['B5-03 生きている旅行を読む条件を反転する（Free が記録対象を知らずに判定され、Pro が余計な読み取りをする）', FLOW, [['    if (!deps.isPro) {', '    if (deps.isPro) {', SCOPE]], { by: ['B5-3', 'B5-4'] }],
  ['B5-04 生きている旅行を読めなかった時に、その旅行を記録対象として許す（許す向きに倒す）', FLOW, [[CATCH, '      } catch {\n        recordingTripId = tripId;\n      }', SCOPE]], { by: ['B5-3', 'B5-S2'] }],
  ['B5-05 生きている旅行を読めなかった時に blocked でなく投げる', FLOW, [[CATCH, '      } catch (e) {\n        throw e;\n      }', SCOPE]], { by: ['B5-3', 'B5-S2'] }],
  ['B5-06 記録対象を引数の旅行そのものにする（どの旅行も記録対象に見える）', FLOW, [[LIVE_READ, '        recordingTripId = tripId;', SCOPE]], { by: ['B5-3'] }],
  ['B5-07 記録対象を「生きている旅行のどれか」にする（記録対象でない生きている旅行へも足せる）', FLOW, [[LIVE_READ, '        recordingTripId = (await getActiveTrips(db)).some((t) => t.id === tripId) ? tripId : null;', SCOPE]], { by: ['B5-3'] }],
  ['B5-08 記録対象が無い時（生きている旅行が0件）の Free を許す（判定を「記録対象があり、かつ違う旅行」だけにする）', FLOW, [[JUDGE, "    if (recordingTripId !== null && tripId !== recordingTripId) return { blocked: true, reason: 'readOnly' };\n", SCOPE]], { by: ['B5-3'] }],

  // ── 使用中の旅行を選ばない・基準通貨（⑤） ──
  ['B5-09 基準通貨が食い違った時に、store の setter を呼ぶ処理を渡す（旅行を勝手に選ぶ）', FLOW, [['        canSave: deps.canSave,\n', '        canSave: deps.canSave,\n        onHomeChanged: async () => { const fresh = await getTripById(db, tripId); if (fresh) (deps as unknown as { setActiveTrip: (t: unknown) => void }).setActiveTrip(fresh); },\n', SCOPE]], { by: ['B5-5', 'B5-S1', 'B5-S2'] }],
  ['B5-10 基準通貨の既定を、読み直した行の値にする（確認が常に通る）', FLOW, [['activeTripHome: trip.target_currency', 'activeTripHome: (await getTripHomeCurrency(db, tripId)) ?? trip.target_currency', SCOPE]], { by: ['B5-5', 'B5-S2'] }],
  ['B5-11 画面が換算に使った基準通貨（expectedHome）を無視する', FLOW, [['{ expectedHome: input.expectedHome, activeTripHome: trip.target_currency,', '{ expectedHome: undefined, activeTripHome: trip.target_currency,', SCOPE]], { by: ['B5-5', 'B5-S2'] }],
  ['B5-12 旅行の行が読めない時を許す（whenTripMissing を allow にする）', FLOW, [["whenTripMissing: 'reject' }", "whenTripMissing: 'allow' }", SCOPE]], { by: ['B5-6', 'B5-S2'] }],
  ['B5-13 基準通貨の読み直しを別の旅行の行で行う（Pro・上限の無視の読み直し）', FLOW, [[HOME_READ, '        readTripHome: isTripReadOnly(deps.isPro, tripId, null) ? () => getLiveTripHomeCurrency(db, tripId) : () => getTripHomeCurrency(db, tripId + 1),', SCOPE]], { by: ['B5-1', 'B5-S2'] }],

  // ── 旅行の読み直し（①）と順 ──
  ['B5-14 旅行の読み直しを外す（消えた旅行の Free は blocked になり、reject にならない）', FLOW, [[PREREAD, '', SCOPE]], { by: ['B5-6', 'B5-S2'] }],
  ['B5-15 旅行の読み直しを Free の判定の後ろへ動かす（順の入れ替え）', FLOW, [[PREREAD, '', SCOPE], [JUDGE, JUDGE + PREREAD, SCOPE]], { by: ['B5-6', 'B5-S2'] }],
  ['B5-16 旅行の読み直しを、基準通貨の確認と INSERT の間（insert の中）へ動かす（await が増える）', FLOW, [
    [INSERT_OPEN, '        insert: async () => {\n          await getTripById(db, tripId);\n          return insertHistory(', SCOPE],
    [INSERT_CLOSE, '            input.entryDate,\n          );\n        },\n      },', SCOPE],
  ], { by: ['B5-10', 'B5-S2'] }],
  ['B5-17 列の確認を insert の中（insertHistory の内側）へ任せる（基準通貨の確認と INSERT の間に await が入る）', FLOW, [[COLS, '    const v8Columns = undefined;\n', SCOPE]], { by: ['B5-10', 'B5-S2'] }],
  ['B5-18 列の確認を旅行の読み直しより前へ動かす（順の入れ替え。判定で止まる時も PRAGMA が流れる）', FLOW, [[COLS_COMMENT + COLS, '', SCOPE], [PREREAD, COLS + PREREAD, SCOPE]], { by: ['B5-9', 'B5-S2'] }],

  // ── 件数・書き込み先・買った日の受け渡し・後始末 ──
  ['B5-19 件数の上限を外す（canSave が常に真）', FLOW, [['        canSave: deps.canSave,\n', '        canSave: () => true,\n', SCOPE]], { by: ['B5-4', 'B5-S2'] }],
  ['B5-20 件数を数えない（常に 0 件）', FLOW, [['        countForTrip: () => getHistoryCountForTrip(db, tripId),\n', '        countForTrip: () => 0,\n', SCOPE]], { by: ['B5-4', 'B5-S2'] }],
  ['B5-21 記録を旅行に紐づけずに書く（trip_id が NULL）', FLOW, [['              trip_id: tripId,\n', '              trip_id: null as unknown as number,\n', SCOPE]], { by: ['B5-1', 'B5-S3'] }],
  ['B5-22 買った日を insertHistory へ渡さない', FLOW, [['            v8Columns,\n            input.entryDate,\n', '            v8Columns,\n', SCOPE]], { by: ['B5-7', 'B5-S3'] }],
  ['B5-23 上限で止めた時に blocked を返さない', FLOW, [[LIMIT, '    if (result.blocked) return { blocked: false };\n', SCOPE]], { by: ['B5-4'] }],
  ['B5-24 保存の後の再読み込みをしない', FLOW, [['  await deps.reloadAfterWrite();\n  return { blocked: false };\n}', '  return { blocked: false };\n}', SCOPE]], { by: ['B5-1', 'B5-S2'] }],
  ['B5-25 直列化の印を戻さない', FLOW, [['  } finally {\n    deps.saving.current = false;\n  }', '  } finally {\n  }', SCOPE]], { by: ['B5-11', 'B5-S2'] }],
  ['B5-26 実行中の呼び出しを busy にしない（印を見ない）', FLOW, [['  if (deps.saving.current) return { blocked: false, busy: true };\n', '', SCOPE]], { by: ['B5-11', 'B5-S2'] }],

  // ── 旅行の行を書く（使用中にする・終了を解く・更新日時・レート） ──
  ['B5-27 旅行を使用中にする（is_active を書く）', FLOW, [[COLS_COMMENT, "    await db.runAsync('UPDATE trips SET is_active = 1 WHERE id = ?', tripId);\n" + COLS_COMMENT, SCOPE]], { by: ['B5-2', 'B5-S1', 'B5-S2'] }],
  ['B5-28 終了を解く（archived_at を NULL にする）', FLOW, [[COLS_COMMENT, "    await db.runAsync('UPDATE trips SET archived_at = NULL WHERE id = ?', tripId);\n" + COLS_COMMENT, SCOPE]], { by: ['B5-2', 'B5-1', 'B5-S1'] }],
  ['B5-29 手動のレートを書き換える（manual_rate）', FLOW, [[COLS_COMMENT, "    await db.runAsync('UPDATE trips SET manual_rate = 1 WHERE id = ?', tripId);\n" + COLS_COMMENT, SCOPE]], { by: ['B5-2', 'B5-S1'] }],
  ['B5-30 旅行の更新日時だけ書き換える', FLOW, [[COLS_COMMENT, "    await db.runAsync(\"UPDATE trips SET updated_at = '2001-01-01 00:00:00' WHERE id = ?\", tripId);\n" + COLS_COMMENT, SCOPE]], { by: ['B5-2', 'B5-S1'] }],

  // ── insertHistory の entryDate（版 7・版 8 の同じ1つの INSERT） ──
  ['B5-31 版 8 の INSERT へ買った日の値を渡さない（列は足されるが値が NULL）', HIST, [[V8_ARGS_END, '      saved.timeZone,\n']], { by: ['B5-7', 'B5-9', 'B5-S4'] }],
  ['B5-32 版 7 の INSERT へ買った日の値を渡さない', HIST, [[V7_ARGS_END, '    category ?? null,\n']], { by: ['B5-7', 'B5-9', 'B5-S4'] }],
  ['B5-33 版 8 の文へ買った日の列を足さない（値だけ渡る）', HIST, [[V8_VALUES, 'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, undefined),']], { by: ['B5-7', 'B5-9', 'B5-S4'] }],
  ['B5-34 版 7 の文へ買った日の列を足さない（値だけ渡る）', HIST, [[V7_VALUES, 'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, undefined),']], { by: ['B5-7', 'B5-9', 'B5-S4'] }],
  ['B5-35 買った日の形の検査を外す（暦に無い日・形の違う値がそのまま書かれる）', HIST, [['const dated = entryDate === undefined ? undefined : assertEntryDate(entryDate);', 'const dated = entryDate;']], { by: ['B5-7', 'B5-S4'] }],
  ['B5-36 版 8 の created_at に買った日を書く（保存した瞬間の値でなくなる）', HIST, [['      saved.createdAt,\n      saved.utcOffsetMin,', '      dated ?? saved.createdAt,\n      saved.utcOffsetMin,']], { by: ['B5-8'] }],
  ['B5-37 版 8 の購入日時に買った日を書く', HIST, [['isPurchased ? saved.createdAt : null,', 'isPurchased ? (dated ?? saved.createdAt) : null,']], { by: ['B5-8'] }],
  ['B5-38 版 7 の購入日時に買った日を書く', HIST, [['    isPurchased ? now : null,\n    category ?? null,', '    isPurchased ? (dated ?? now) : null,\n    category ?? null,']], { by: ['B5-8'] }],
  ['B5-39 版 8 の時差に買った日の時差を使う（買った日の 0 時の時差で書く）', HIST, [['      saved.utcOffsetMin,\n      saved.timeZone,', '      dated === undefined ? saved.utcOffsetMin : null,\n      saved.timeZone,']], { by: ['B5-8'] }],

  // ── 買った日の純粋な部分（history-entry-date-core.ts） ──
  ['B5-40 うるう年の「400年で割り切れる」の規則を外す（2000-02-29 が通らない）', EDC, [[LEAP, '(year % 4 === 0 && year % 100 !== 0)']], { by: ['B5-7'] }],
  ['B5-41 うるう年の「100年で割り切れない」の規則を外す（1900・2100-02-29 が通る）', EDC, [[LEAP, 'year % 4 === 0']], { by: ['B5-7'] }],
  ['B5-42 日の上限を31日にする（2026-02-30・04-31 が通る）', EDC, [['if (day < 1 || day > last) return null;', 'if (day < 1 || day > 31) return null;']], { by: ['B5-7'] }],
  ['B5-43 月の上限を13にする（2026-13-01 が通る）', EDC, [['if (year < 1 || month < 1 || month > 12) return null;', 'if (year < 1 || month < 1 || month > 13) return null;']], { by: ['B5-7'] }],
  ['B5-44 年 0 を通す（0000-01-01）', EDC, [['if (year < 1 || month < 1 || month > 12) return null;', 'if (year < 0 || month < 1 || month > 12) return null;']], { by: ['B5-7'] }],
  ['B5-45 形の終わり（$）を外す（時刻つき・後ろに文字がある値が通る）', EDC, [[SHAPE, 'const ENTRY_DATE_SHAPE = /^(\\d{4})-(\\d{2})-(\\d{2})/;']], { by: ['B5-7'] }],
  ['B5-46 形の初め（^）を外す（前に空白・文字がある値が通る）', EDC, [[SHAPE, 'const ENTRY_DATE_SHAPE = /(\\d{4})-(\\d{2})-(\\d{2})$/;']], { by: ['B5-7'] }],
  ['B5-47 文字かの確かめを外す（配列 [\'2026-03-01\'] が文字に変換されて通る）', EDC, [["  if (typeof value !== 'string') return null;\n", '']], { by: ['B5-7'] }],
  ['B5-48 assertEntryDate が形が違っても投げずに値を返す', EDC, [["  if (text === null) throw new Error('entry_date must be a real calendar date as YYYY-MM-DD');", '  if (text === null) return String(value);']], { by: ['B5-7'] }],
  ['B5-49 買った日を渡さなくても文へ列を足す（文字まで同じでなくなる）', EDC, [['  if (entryDate === undefined) return sql;\n', '']], { by: ['B5-7', 'B5-9'] }],
  ['B5-50 足す列の名前を1字落とす', EDC, [['return `${m[1]}, entry_date${m[2]}', 'return `${m[1]}, entry_dat${m[2]}']], { by: ['B5-7', 'B5-9'] }],
  ['B5-51 値の並びへ ? を足さない', EDC, [['${m[3]}, ?)`;', '${m[3]})`;']], { by: ['B5-7', 'B5-9'] }],
  ['B5-52 形の違う文でも黙って返す（列を足さない）', EDC, [["  if (m === null) throw new Error('entry_date: unexpected INSERT statement shape');", '  if (m === null) return sql;']], { by: ['B5-7'] }],
  ['B5-53 買った日の引数を常に空にする', EDC, [['  return entryDate === undefined ? [] : [entryDate];', '  return [];']], { by: ['B5-7', 'B5-9'] }],

  // ── 止めた理由（reason）と警告（小1） ──
  ['B5-54 readOnly の理由を limit にする', FLOW, [[JUDGE, JUDGE.replace("'readOnly'", "'limit'"), SCOPE]], { by: ['B5-3'] }],
  ['B5-55 unreadable の理由を readOnly にする', FLOW, [[CATCH, CATCH.replace("'unreadable'", "'readOnly'"), SCOPE]], { by: ['B5-3'] }],
  ['B5-56 limit の理由を readOnly にする', FLOW, [[LIMIT, LIMIT.replace("'limit'", "'readOnly'"), SCOPE]], { by: ['B5-3', 'B5-4'] }],
  ['B5-57 上限で止めた時に理由を付けない', FLOW, [[LIMIT, '    if (result.blocked) return { blocked: true };\n', SCOPE]], { by: ['B5-3', 'B5-4'] }],
  ['B5-58 生きている旅行を読めない時の警告を出さない', FLOW, [[CATCH, CATCH.replace(WARN_LINE, ''), SCOPE]], { by: ['B5-3'] }],
  ['B5-59 警告に旅行の id を出す', FLOW, [[CATCH, CATCH.replace("failed]');", "failed]', tripId);"), SCOPE]], { by: ['B5-3'] }],
  ['B5-60 警告に原因の例外を出す', FLOW, [[CATCH, CATCH.replace('} catch {', '} catch (e) {').replace("failed]');", "failed]', e);"), SCOPE]], { by: ['B5-3'] }],
  ['B5-61 読むだけで止める時にも警告を出す', FLOW, [[JUDGE, "    if (isTripReadOnly(deps.isPro, tripId, recordingTripId)) {\n" + WARN_LINE + "      return { blocked: true, reason: 'readOnly' };\n    }\n", SCOPE]], { by: ['B5-3'] }],

  // ── Free の基準通貨の読み直しは終了していない行だけ（小3） ──
  ['B5-62 Free の基準通貨の読み直しを、終了した行も読む形に戻す（判定の後に終了した旅行へ入る）', FLOW, [[HOME_READ, '        readTripHome: () => getTripHomeCurrency(db, tripId),', SCOPE]], { by: ['B5-13', 'B5-S2'] }],
  ['B5-63 Pro の基準通貨の読み直しも終了していない行だけにする（Pro が終了した旅行へ足せない）', FLOW, [[HOME_READ, '        readTripHome: () => getLiveTripHomeCurrency(db, tripId),', SCOPE]], { by: ['B5-1', 'B5-S2'] }],
  ['B5-64 読み直しの関数の選びを反転する（Free が全行・Pro が終了していない行だけを読む）', FLOW, [['        readTripHome: isTripReadOnly(', '        readTripHome: !isTripReadOnly(', SCOPE]], { by: ['B5-1', 'B5-13'] }],
  ['B5-65 Free の基準通貨の読み直しを別の旅行の行で行う', FLOW, [['? () => getLiveTripHomeCurrency(db, tripId) :', '? () => getLiveTripHomeCurrency(db, tripId + 1) :', SCOPE]], { by: ['B5-13', 'B5-S2'] }],
  ['B5-66 getLiveTripHomeCurrency から終了の条件を外す（trips.ts）', TRIPS, [[LIVE_SQL, "'SELECT target_currency FROM trips WHERE id = ?',"]], { by: ['B5-13'] }],
  ['B5-67 getLiveTripHomeCurrency の条件を反転する（終了した行だけを読む。trips.ts）', TRIPS, [[LIVE_SQL, "'SELECT target_currency FROM trips WHERE id = ? AND archived_at IS NOT NULL',"]], { by: ['B5-3', 'B5-4', 'B5-13'] }],

  // ── 再読み込みの位置（小4） ──
  ['B5-68 再読み込みを try の中（印を戻す前）へ動かす', FLOW, [[RELOAD_TAIL, LIMIT + '    await deps.reloadAfterWrite();\n  } finally {\n    deps.saving.current = false;\n  }\n  return { blocked: false };\n}', SCOPE]], { by: ['B5-S2', 'B5-11'] }],

  // ── 一覧に無かった変異（小5） ──
  ['B5-69 直列化の印を立てない', FLOW, [['  deps.saving.current = true;\n  try {', '  try {', SCOPE]], { by: ['B5-11', 'B5-S2'] }],
  ['B5-70 旅行の読み直しを別の旅行の id で行う', FLOW, [['(await getTripById(db, tripId)) == null', '(await getTripById(db, tripId + 1)) == null', SCOPE]], { by: ['B5-6', 'B5-S2'] }],
  ['B5-71 件数を別の旅行で数える', FLOW, [['        countForTrip: () => getHistoryCountForTrip(db, tripId),\n', '        countForTrip: () => getHistoryCountForTrip(db, tripId + 1),\n', SCOPE]], { by: ['B5-4', 'B5-S2'] }],
  ['B5-72 INSERT の形の検査から文の終わり（$）を外す（後ろに続きのある文が通る）', EDC, [[SHAPE_RE, SHAPE_RE.replace(String.raw`\)$/;`, String.raw`\)/;`)]], { by: ['B5-7'] }],
  ['B5-73 INSERT の形の検査で、列の並びにかっこを許す', EDC, [[SHAPE_RE, SHAPE_RE.replace(String.raw`\w+ \([^()]*)`, String.raw`\w+ \(.*?)`)]], { by: ['B5-7'] }],
  ['B5-74 INSERT の形の検査で、値の並びにかっこを許す', EDC, [[SHAPE_RE, SHAPE_RE.replace(String.raw`VALUES \()([^()]*)`, String.raw`VALUES \()(.*)`)]], { by: ['B5-7'] }],
  ['B5-75 年の下限の検査を外す（0000 年が通る）', EDC, [['if (year < 1 || month < 1 || month > 12) return null;', 'if (month < 1 || month > 12) return null;']], { by: ['B5-7'] }],
  ['B5-76 月の下限の検査を外す（00 月が通る）', EDC, [['if (year < 1 || month < 1 || month > 12) return null;', 'if (year < 1 || month > 12) return null;']], { by: ['B5-7'] }],
  ['B5-77 日の下限の検査を外す（00 日が通る）', EDC, [['if (day < 1 || day > last) return null;', 'if (day > last) return null;']], { by: ['B5-7'] }],

  // ── 旅行の id の確認（小6） ──
  ['B5-78 旅行の id の確認を外す', FLOW, [[GUARD, '', SCOPE]], { by: ['B5-12', 'B5-S2'] }],
  ['B5-79 旅行の id の確認で 0 を通す（tripId >= 0）', FLOW, [['Number.isSafeInteger(tripId) && tripId > 0', 'Number.isSafeInteger(tripId) && tripId >= 0', SCOPE]], { by: ['B5-12', 'B5-S2'] }],
  ['B5-80 旅行の id の確認で安全でない巨大な整数を通す（isSafeInteger → isInteger）', FLOW, [['Number.isSafeInteger(tripId) && tripId > 0', 'Number.isInteger(tripId) && tripId > 0', SCOPE]], { by: ['B5-12', 'B5-S2'] }],
  ['B5-81 旅行の id の確認で負の整数を通す（正の確認を外す）', FLOW, [['if (!(Number.isSafeInteger(tripId) && tripId > 0)) throw', 'if (!Number.isSafeInteger(tripId)) throw', SCOPE]], { by: ['B5-12', 'B5-S2'] }],
  ['B5-82 旅行の id の確認を旅行の読み直しの後ろへ動かす（確認の前に DB へ触れる）', FLOW, [[GUARD, '', SCOPE], [PREREAD, PREREAD + GUARD, SCOPE]], { by: ['B5-12', 'B5-S2'] }],
  ['B5-83 旅行の id の確認が changed を投げる', FLOW, [[GUARD, GUARD.replace("'missing'", "'changed'"), SCOPE]], { by: ['B5-12'] }],
  ['B5-84 旅行の id の確認を Free だけにする', FLOW, [[GUARD, GUARD.replace('if (!(', 'if (!deps.isPro && !('), SCOPE]], { by: ['B5-12', 'B5-S2'] }],

  // ── 読み直しの関数の選びは②と同じ判定（小8） ──
  ['B5-85 読み直しの関数の選びを deps.isPro を直接見る形に戻す（開発の Build で Free が終了した旅行へ足せず missing で落ちる）', FLOW, [[HOME_READ, '        readTripHome: deps.isPro ? () => getTripHomeCurrency(db, tripId) : () => getLiveTripHomeCurrency(db, tripId),', SCOPE]], { by: ['B5-14', 'B5-S2'] }],
  ['B5-86 読み直しの関数の選びに②の記録対象を渡す（Free の記録対象の旅行で全行から読む）', FLOW, [['isTripReadOnly(deps.isPro, tripId, null) ?', 'isTripReadOnly(deps.isPro, tripId, recordingTripId) ?', SCOPE]], { by: ['B5-13', 'B5-S2'] }],
  ['B5-87 読み直しの関数の選びで、isPro が未確定（undefined）の時を Free の側へ倒さない', FLOW, [[HOME_READ, '        readTripHome: deps.isPro === false ? () => getLiveTripHomeCurrency(db, tripId) : () => getTripHomeCurrency(db, tripId),', SCOPE]], { by: ['B5-13', 'B5-S2'] }],
];

/** `by` の id（B5 の試験は題の先頭に `B5-3`・`B5-S2` のような id を付けた）か、既存の試験の題の先頭の文字列か。B5 の id は、後ろが空白・「：」・「（」の時だけ一致（`B5-1` が `B5-10` に当たらない） */
const isBId = (id) => /^B5-S?\d+$/.test(id);
const ID_NEXT = [' ', '　', '：', '（', '('];

/** `by` が、いずれかの試験ファイルの `test('…` の先頭にあるか（`--check`） */
function testTitleExists(id) {
  const esc = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`test\\(['"\`]${esc}${isBId(id) ? '[ 　：（(]' : ''}`);
  return TESTS.some((t) => existsSync(join(ROOT, t)) && re.test(readFileSync(join(ROOT, t), 'utf8')));
}

/** 落ちた試験の題が `by` で始まるか */
function titleHasId(title, id) {
  if (!title.startsWith(id)) return false;
  if (!isBId(id)) return true;
  return ID_NEXT.includes(title.slice(id.length, id.length + 1));
}

const SYNTAX_EXTS = ['.ts', '.tsx', '.mts', '.cts', '.mjs', '.js', '.cjs', '.jsx'];

/**
 * 構文の問題（行・列つきの文）の一覧。空なら構文として通る。`transpileModule` が返すのは構文の診断（と設定の診断）だけで、型は見ない。対象外の拡張子は見ない
 * @param {string} file repo 相対のパス（拡張子で TS・TSX・JS を決める）
 * @param {string} text ファイルの中身
 */
function syntaxProblems(file, text) {
  if (!SYNTAX_EXTS.some((e) => file.endsWith(e))) return [];
  const out = ts.transpileModule(text, {
    fileName: file,
    reportDiagnostics: true,
    compilerOptions: { jsx: ts.JsxEmit.Preserve, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, allowJs: true },
  });
  return (out.diagnostics ?? []).map((d) => {
    const pos = d.file && d.start !== undefined ? d.file.getLineAndCharacterOfPosition(d.start) : null;
    return `${pos ? `${pos.line + 1}:${pos.character + 1} ` : ''}${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`;
  });
}

/**
 * 編集を順に当てる。各 `from` は（第3要素の目印があればその**後ろ**で）ちょうど1回でなければ投げる。目印より前は触れない
 * @param {string} text
 * @param {Array<[string, string, string?]>} edits
 * @param {string} label
 */
function applyEdits(text, edits, label) {
  let out = text;
  for (const [from, to, scope] of edits) {
    let head = '';
    let tail = out;
    if (scope !== undefined) {
      const at = out.indexOf(scope);
      if (at < 0 || out.indexOf(scope, at + 1) >= 0) throw new Error(`「${label}」：目印が1回でない：${scope.slice(0, 70)}`);
      head = out.slice(0, at);
      tail = out.slice(at);
    }
    const n = tail.split(from).length - 1;
    if (n !== 1) throw new Error(`「${label}」：from が ${n} 回ある（1回でなければならない${scope === undefined ? '' : '。目印より後ろで数えた'}）：${from.slice(0, 70)}`);
    out = head + tail.replace(from, () => to);
  }
  return out;
}

function runTests() {
  const r = spawnSync(process.execPath, ['--test', `--test-concurrency=${process.env.HX25_MUT_CONCURRENCY ?? '1'}`, ...TESTS], { cwd: ROOT, encoding: 'utf8', timeout: TIMEOUT_MS, maxBuffer: 64 * 1024 * 1024 });
  if (r.error && r.error.code === 'ETIMEDOUT') return { stopped: false, unknown: 'timeout', why: '時間切れ', failed: [] };
  const out = `${r.stdout}\n${r.stderr}`;
  const failed = [...out.matchAll(/^✖ (.+?) \(\d/gm)].map((m) => m[1]).filter((v, i, a) => a.indexOf(v) === i);
  const fail = Number((/^ℹ fail (\d+)/m.exec(out) ?? [])[1] ?? NaN);
  if (Number.isNaN(fail)) return { stopped: false, unknown: 'not_run', why: '試験が走らなかった', failed };
  return { stopped: fail > 0 || r.status !== 0, why: fail > 0 ? `${fail}件が落ちた` : '', failed };
}

if (process.argv.includes('--self-test')) {
  // 構文の確かめ自体の確認：良い例は通り、壊れた例は止まる（試験は走らせない・ファイルを書き換えない）。目印つきの編集の確認も行う
  const cases = [
    ['a.ts', 'export const x: number = 1;\n', false],
    ['a.ts', 'export const x: number = ;\n', true],
    ['a.ts', 'function f( {\n', true],
    ['a.mjs', 'export const re = /^[1-9]d{0,9}$/;\n', false],
    ['a.mjs', 'export const a = [1, 2;\n', true],
    ['a.mjs', "const s = 'abc;\n", true],
    ['a.md', 'この拡張子は見ない {{{', false],
  ];
  let failed = 0;
  for (const [file, text, shouldBreak] of cases) {
    const problems = syntaxProblems(file, text);
    const ok = (problems.length > 0) === shouldBreak;
    if (!ok) failed += 1;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${file} ${shouldBreak ? '壊れている例' : '良い例'}${problems[0] ? `（${problems[0]}）` : ''}`);
  }
  // 目印つきの編集：目印より前（既存の関数）は触れず、後ろ（新しい関数）だけを変える。後ろにも前にもある文字列は、目印を付ければ1回として数える。目印が無ければ2回で止まる
  const sample = 'function a() { x; }\nSCOPE function b() { x; }\n';
  const checks = [
    ['目印なしで2回ある文字列は止まる', () => { try { applyEdits(sample, [['x;', 'y;']], 't'); return false; } catch { return true; } }],
    ['目印つきなら後ろの1回だけが変わる', () => applyEdits(sample, [['x;', 'y;', 'SCOPE']], 't') === 'function a() { x; }\nSCOPE function b() { y; }\n'],
    ['目印が無ければ止まる', () => { try { applyEdits(sample, [['x;', 'y;', 'NOPE']], 't'); return false; } catch { return true; } }],
    ['目印の後ろに無ければ止まる', () => { try { applyEdits(sample, [['a()', 'c()', 'SCOPE']], 't'); return false; } catch { return true; } }],
  ];
  for (const [name, fn] of checks) {
    const ok = fn();
    if (!ok) failed += 1;
    console.log(`${ok ? 'ok  ' : 'FAIL'} applyEdits：${name}`);
  }
  console.log(`構文の確かめ・目印つきの編集の自己確認：${cases.length + checks.length} 件・失敗 ${failed} 件`);
  process.exit(failed === 0 ? 0 : 1);
}

if (process.argv.includes('--check')) {
  let bad = 0;
  const ids = new Set();
  M.forEach(([label, file, edits, opts], i) => {
    const id = label.split(' ')[0];
    if (ids.has(id)) {
      bad += 1;
      console.log(`BROKEN ${i + 1} 「${label}」：番号 ${id} が重なっている`);
    }
    ids.add(id);
    if (!/^B5-\d{2}$/.test(id)) {
      bad += 1;
      console.log(`BROKEN ${i + 1} 「${label}」：番号が B5-NN（2桁）でない`);
    }
    if (!existsSync(join(ROOT, file))) {
      bad += 1;
      console.log(`BROKEN ${i + 1} 「${label}」：ファイルが無い ${file}`);
      return;
    }
    try {
      const original = readFileSync(join(ROOT, file), 'utf8').replace(/\r\n/g, '\n');
      const mutated = applyEdits(original, edits, label);
      const problems = syntaxProblems(file, mutated);
      if (problems.length > 0) {
        bad += 1;
        console.log(`BROKEN ${i + 1} 「${label}」：変異の後が構文として通らない（${problems[0]}）`);
      }
    } catch (e) {
      bad += 1;
      console.log(`BROKEN ${i + 1} ${e.message}`);
    }
    for (const t of opts?.by ?? []) {
      if (!testTitleExists(t)) {
        bad += 1;
        console.log(`BROKEN ${i + 1} 「${label}」：by の試験の題「${t}」が試験に無い`);
      }
    }
    if (!opts?.by || opts.by.length === 0) {
      bad += 1;
      console.log(`BROKEN ${i + 1} 「${label}」：by（止めるはずの試験）が無い`);
    }
  });
  for (const t of TESTS) {
    if (!existsSync(join(ROOT, t))) {
      bad += 1;
      console.log(`BROKEN 試験が無い：${t}`);
    }
  }
  const files = [...new Set(M.map((m) => m[1]))];
  for (const f of files) {
    if (!existsSync(join(ROOT, f))) continue;
    const problems = syntaxProblems(f, readFileSync(join(ROOT, f), 'utf8').replace(/\r\n/g, '\n'));
    if (problems.length > 0) {
      bad += 1;
      console.log(`BROKEN 元のファイルが構文として通らない：${f}（${problems[0]}）`);
    }
  }
  console.log(`変異 ${M.length} 件の from と変異後の構文（${files.length} ファイル）を確認：壊れている ${bad} 件`);
  process.exit(bad === 0 ? 0 : 1);
}

const picks = process.argv.slice(2).map(Number).filter((n) => Number.isInteger(n));
const targets = M.map((m, i) => [i + 1, m]).filter(([n]) => picks.length === 0 || picks.includes(n));

// 元の試験が通ることを先に確かめる（通らない状態で変異を回すと全部「止まった」に見える）
const base = runTests();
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
    // 構文が壊れた変異は、試験を走らせず ERROR（不合格）に数える（構文の壊れで試験が落ちても、見張られた証拠にならない）
    const problems = syntaxProblems(file, mutated);
    if (problems.length > 0) {
      row = { n, label, file, stopped: false, hit: false, why: `変異の後が構文として通らない（${problems[0]}）`, by: [], syntax: true, expected: opts?.by ?? [] };
    } else {
      writeFileSync(path, Buffer.from(crlf ? mutated.replace(/\n/g, '\r\n') : mutated, 'utf8'));
      const r = runTests();
      const expected = opts?.by ?? [];
      const hit = r.stopped && r.failed.some((title) => expected.some((id) => titleHasId(title, id)));
      row = { n, label, file, stopped: r.stopped, hit, unknown: r.unknown ?? null, why: r.why, by: r.failed, expected };
    }
  } catch (e) {
    row = { n, label, file, stopped: false, hit: false, why: `検査の失敗：${e.message}`, by: [], broken: true, expected: opts?.by ?? [] };
  } finally {
    writeFileSync(path, buf);
    originals.delete(file);
  }
  rows.push(row);
  const kind = row.syntax ? 'ERROR  ' : row.broken ? 'BROKEN ' : row.stopped ? (row.hit ? 'stopped' : 'OTHER  ') : row.unknown === 'timeout' ? 'TIMEOUT' : row.unknown === 'not_run' ? 'NOTRUN ' : 'ESCAPED';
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
const syntaxErrors = rows.filter((r) => r.syntax);
const broken = rows.filter((r) => r.broken);
const escaped = rows.filter((r) => !r.stopped && !r.unknown && !r.broken && !r.syntax);
const other = rows.filter((r) => r.stopped && !r.hit && !r.broken && !r.syntax);
console.log(`\n変異 ${rows.length} 件：止まった（狙った試験で）${rows.filter((r) => r.hit).length}・別の試験で止まった ${other.length}・生き残り ${escaped.length}・時間切れ ${timedOut.length}・試験が走らなかった ${notRun.length}・構文の ERROR ${syntaxErrors.length}・検査の失敗 ${broken.length}`);
if (syntaxErrors.length > 0) console.log('構文が壊れた変異（ERROR・不合格。変異の書き方を直す）：' + syntaxErrors.map((r) => r.label.split(' ')[0]).join('・'));
if (timedOut.length + notRun.length > 0) console.log('時間切れ・試験が走らなかった変異は「止まった」に数えていない（個別に確認する）');
if (other.length > 0) console.log('「別の試験で止まった」変異は、`by` の試験が見張っていない（`by` か試験を見直す）：' + other.map((r) => r.label.split(' ')[0]).join('・'));
if (escaped.length > 0) console.log('生き残った変異（試験の穴）：' + escaped.map((r) => r.label.split(' ')[0]).join('・'));
process.exit(escaped.length + broken.length + syntaxErrors.length > 0 ? 1 : timedOut.length + notRun.length > 0 ? 3 : other.length > 0 ? 4 : 0);
