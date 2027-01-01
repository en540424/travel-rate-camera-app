/**
 * H-X25 5-B の変異検査（単位 B0〜B4 と B6。B0 開いている旅行の核・B1 メモの一覧と追加の画面・B2a リマインダー・リスト・添付・B2b 予定・場所の編集・B3a リマインダー・添付・リストの一覧とリストを写す画面・B3b 予定・地図・B4 旅行の記録の画面の入口・B6 記録の追加の画面）：5-B で足した規則を1か所ずつ壊し、5-B の試験が落ちる（＝その規則を見張っている）ことを確かめる。
 * **B5（旅行を明示して保存する流れ `saveHistoryEntryToTrip` と `insertHistory` の `entryDate`）の変異は別の道具 `scripts/hx25-5b-save-mutation-check.mjs`**（試験も別：`history-save-flow-hx25*.test.mjs`）が受け持つ。この道具に `B5-` の番号は無い。
 * 形は `scripts/hx18-mutation-check.mjs` と同じ（`applyEdits`・`--check`・番号の指定。**共通の走らせ方は写した物で、他の道具は呼ばない**）。
 *   node scripts/hx25-5b-mutation-check.mjs            全部
 *   node scripts/hx25-5b-mutation-check.mjs 3 12       番号を指定（**番号＝この表 `M` の並びの位置〈1 から〉**。見出しの `B6-113` ではない。置き換えた物は位置が変わらず、新しい物は末尾〈B6 の最後〉に足す）
 *   node scripts/hx25-5b-mutation-check.mjs --check    from が各ちょうど1回あるか・`by` が指す試験の id が試験にあるか・**変異を入れた後も構文として通るか**（下）を確かめる（試験は走らせない・ファイルを書き換えない）
 *   node scripts/hx25-5b-mutation-check.mjs --self-test  構文の確かめ自体の確認（良い例は通り・壊れた例は止まる）だけ行う（試験は走らせない・ファイルを書き換えない）
 *
 * - **件数と番号の規則**（合計 617 件）：B0 62・B1 63・B2a 66・B2b 81・B3a 78・B3b 84・B4 68・B6 115。見出しの先頭は `B0-`・`B1-`・`B2a-`・`B2b-`・`B3a-`・`B3b-`・`B4-`・`B6-` のどれかと数字（`--check` が、この形と番号の重なりを見張る）。
 *   B6 の番号の組：01〜65 核・hook・印、70〜83 画面・Web 版・入口・辞書、**90〜96 は B4 の検品で足した静的な規則 `identifierWrites`（`new Foo(h)`・タグ付きテンプレートの枝）の変異で、止める試験は B4 の `B4-S4`**（番号の頭だけ B6）、
 *   **H-X25 5-B の通しの独立監査の直し**（`B4-80`〜`B4-83`・`B2b-70`〜`B2b-84`・`B6-140`〜`B6-144`・残りの小の直し `B6-150`〜`B6-158`。番号は各単位の続き）：中-1 旅行の記録の画面の Pro+ の行に「場所」〈買い物マップ〉を足した〈`B4-80`〜`83`。止める試験は `B4-1`・`B4-3`・`B4-8`・`B4-9`〉・
 *   中-2 終了した旅行の既存の予定・場所を id だけで開いた時の予定 ↔ 地図の片道〈予定の編集の地図の導線・期間は予定自身の旅行から `B2b-70`〜`76`・「この場所の予定」は場所自身の旅行で数え、使用中と違えば行き先に `tripId` `B2b-77`〜`84`。止める試験は `B2b-15`・`B2b-16`・`B2b-19`〜`B2b-23`〉・
 *   小-1 実行中〈busy〉の保存の知らせ〈`B6-140`〜`143`。止める試験は `B6-9`・`B6-H3`・`B6-S1`・`B6-S8`・`B6-S10`・`B6-S2`〉・小 印のコメントを親の決定へ〈`B6-144`。`B6-S5`〉。既存の `B2b-10`・`11`・`29`・`30`・`40`・`42`・`43`・`B6-72`・`B6-104` は、直した書き方に合わせて `from` を直した。
 *   小-A 保存ボタンの二重押し〈再描画の前の2回押しで、2回目が実行中〈busy〉になり「保存しませんでした」と誤って出る〉：入口 `handleSave` が同期の印 `saveRunningRef` を先頭で見て返り・保存を待つ前に立て・`finally` で戻す〈`B6-150`〜`158`：見ない・立てない・戻さない・成功の時だけ戻す・待った後に立てる・ボタンが保存の中身を直接呼ぶ・戻す値が真・例外を握りつぶす・見る前に立てる。止める試験は `B6-S11`〉。保存の中身は `saveRecord` へ移したので、`B6-S8`・`B6-S10` は `saveRecord` の本文を読む〈既存の `B6-72`・`100`〜`104`・`127`〜`136`・`141`・`142` の `from` は変わらず、止める試験も同じ〉。小-B `event-edit.tsx` の期間の警告のコメントを実装に合わせた〈コメントだけ。変異なし〉。
 *   100〜104 保存の途中で閉じた時の写真（`B6-S8`）、110〜119 入力したまま戻る時の確認（`B6-S9`。113 は、保存の途中の素通しを「戻るを止める」へ戻す向き）、120〜126 `hasAddDraft` の核（`B6-12`）、127〜136 保存の途中に離れた後（`B6-S9`・`B6-S10`）。
 * - 元のバイト列（改行も）を保存し、1か所ずつ書き換えて、対象の試験だけを走らせ、必ず元に戻す（異常終了でも戻す）。CRLF のファイルは LF にして入れ替え、書き戻す時に CRLF へ戻す。
 * - `from` は、その文字列がファイルに**ちょうど1回**ある時だけ使う（0回・2回以上なら検査の失敗）。
 * - 各変異の第4要素 `by` は、**止めるはずの試験の題の先頭**（`B0-1`・`B1-3`・`B1-S2`・`B6-H2`・`B6-S10` など、5-B の試験は題の先頭に id を付けた〈`S`＝静的な規則・`H`＝hook・`E`＝通しの試験。数字だけは核の表〉。既存の試験は題の先頭の文字列）。
 *   `stopped`＝`by` の試験が落ちた／`OTHER`＝別の試験で止まった（`by` の試験は1つも落ちていない）／`ESCAPED`＝どの試験も落ちなかった（試験の穴）。
 * - **構文の確かめ**：変異を入れた `.ts`・`.tsx`・`.mjs` を repo の `typescript`（`transpileModule`）で読み、構文が壊れていたら**「止まった」でなく `ERROR`（不合格）**に数える（構文の壊れで試験が落ちても、
 *   その変異が見張られた証拠にならない）。`ERROR` の変異は試験を走らせない。元のファイルが構文として通らない時も不合格。`--check` でも全変異の変異後の構文を確かめる。
 * - 範囲：tsc・lint は流さない（**型は確かめない**。変異は「その行・規則だけを壊す」書き方で、型が合わない物がある。試験は文字列と実行で見る）。画面を描く試験は
 *   この repo に無い（react-native を `node --test` で描けない）ので、画面の中の描画の分岐（例：`tripNotFound` の枝を `noTrip` の後ろへ回す）は静的な形の検査でしか止められず、変異に入れていない。
 *   **B6 の画面（`trip-record-add.tsx`）の変異は、文の並び（構文木・正規表現）を見る静的な試験 `B6-S1`〜`B6-S11` が止める**。二重押しの印（`B6-S11`）も文の並びを見るだけで、実際の2回押しは動かして確かめていない。保存の途中に離れた後の実際の動き（実機の Router の閉じるアニメーション・写真の file が消える事・離れた後の知らせ）は動かして確かめていない（実機で人が見る：`TEST_CHECKLIST.md` #163〜#168）。
 * - **等価で入れなかった物**（B0〜B4。**B6 は、等価として外した物は無い**。B6 の commit に等価の記述は無く、B6 の見直しでも見つからなかった）：①許す形の桁数を `\d{0,16}` 以上や `\d*` へ広げる：17 桁以上は `Number.isSafeInteger(id)` が必ず断るので、結果が同じ（`isSafeInteger` を外す方は等価でない：B0-06）。
 *   ②`const trip = loaded.status === 'ready' ? loaded.trip : null;` の `loaded.trip` への置き換え：`failed` の `trip` は常に null で結果が同じ。
 *   ③（B3b）地図の `const shownTripId = screen.kind === 'ready' ? screen.tripId : null;` を `listTripId` にする：旅行が出ていない間（loading・tripNotFound）は早い return で描かず、場所の一覧（`places`）は `screen.kind === 'ready'` で別に空にしているので、見える結果が同じ（防御の二重化。`places` 側を外す変異は B3b-39 で見る）。
 *   ④（B3b）〈取り消し：B4 の検品で等価でないと分かった。変異 B3b-72 に戻し、`const zz = routeAddParams(ROUTE_X, {…}); console.log(zz);` の悪い例を B3b-S3 に足した〉
 *   ⑤（B3b）予定の `autoKey` へ今日の日付を入れる変異（B3b-25）：終了した旅行は自動の選びが常に「すべて」で、組の印が変わっても見える結果は同じ。この変異は旅行の時刻帯・終了の印を見ない影響（端末の時刻帯の今日になる）として、単位 8 の既存の試験が止める（終了した旅行だけの影響は見えない）。
 *   ⑥（B4）核 `tripRecordsEntry` の `params !== undefined` の確かめ：`route.kind !== 'id'` の早い return の後は `routeTripParams` が必ず値を返すので、外しても結果が同じ（型の絞り込みのための防御）。
 *   ⑦（B4）核の `if (route.kind !== 'id')` を `=== 'invalid'` にする：`parseRouteTripId(String(数))` は文字を渡すので `none` にならず、結果が同じ。
 *   ⑧（B4）`identifierWrites` の `for` の変数が宣言でない時だけ見る確かめ（`!ts.isVariableDeclarationList(n.initializer)`）を外す：宣言の `for (const h of …)` の初期化は宣言のリストで、`hits` が false を返すので結果が同じ（反転する変異は B4-61）。
 *   ⑨（B4）`identifierWrites` が見ない物（範囲外）：`const g = h; g.pathname = …`（別名）・`fn(...[h])`。試験の「未確認」。変異には入れていない。
 *   ⑩（B4）`identifierWrites` の `hits` が既定値つきの分割（`[h = 1] = …`）の中の代入を見る枝：中の `h = 1` はそれ自身が代入として `visit` に拾われるので、この枝は不要（変異で生き残ったので枝ごと外した。例 `[h = 1] = []` は B4-S4 に残してある）。
 * - **変異に入れていない物**（等価ではない。画面を動かせないので試験が見張れない。B6 の画面）：⑪⑫（`removeCreatedFiles`・`adoptDraftPhoto` の消し方・順・離れた後の後始末）は H-X67 で実行して確かめる試験 `components/photo-in-use-render.test.mjs` と `scripts/hx67-mutation-check.mjs` へ移った・
 *   ⑬hook の `setSaving(false)`・再読み込みの `setResult` が、離れた後の画面に呼ばれる事（React 19 では何も起きない。止める物が無い）。
 * - **入れたが、実行では違いが見えない物**：`leftRef.current = false;`（画面が出た時に戻す）を外す変異 B6-134 は、`StrictMode` の再実行が無い Build では結果が同じ。文の形を見る `B6-S10` が止める（実行では見えない）。
 * - 規則を変えたら、この一覧と試験の不変条件を見直す（CLAUDE.md の「規則を変えたら」と同じ考え方）。
 * - メモリ：試験は1本ずつ（`--test-concurrency=1`）。動かす間は、ほかの試験・編集をしない（ファイルを書き換えるため）。**全件の実行は親が行い、その結果はここに書かない**（commit・開発ログにある）。足した・直した変異だけは番号で流せる。
 */
import { spawnSync } from 'node:child_process';
import { Buffer } from 'node:buffer';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { guardCli, pickTargets } from './lib/mutation-cli-guard.mjs';

guardCli(import.meta.url, { options: ['--check', '--self-test'] });

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
/**
 * 全部の変異で流す試験：B0〜B4・B6 の新しい試験（核の表・hook・静的な規則。題の先頭に id）と、画面・核の既存の試験。**B5 の試験（`history-save-flow-hx25*.test.mjs`）は `hx25-5b-save-mutation-check.mjs` の TESTS**。
 * 5-B で直した試験のうち、ここに入れていない物：`no-trip-guide-core.test.mjs`・`proplus-entry.test.mjs`（B3a・B3b で文字の確かめだけ追従）・`gx07g-screens.test.mjs`・`permission-strings.test.mjs`（B6 の権限の用途の表の追従）。
 * この道具の変異はどれも `by` の試験（＝この TESTS か `DICT_TESTS` の中）が止めるので、これらだけが止める変異は入れていない（これらは全件の `npm test` が見張る）。
 */
const TESTS = [
  'src/lib/proplus/opened-trip-core.test.mjs',
  'src/lib/proplus/notes-opened-trip.test.mjs',
  // B2a：リマインダー・リストの追加・編集と添付の追加・詳細（新しい試験・終了した旅行のリマインダーの通し・画面の結線を見る既存の試験）
  'src/lib/proplus/b2a-opened-trip-edit.test.mjs',
  'src/lib/proplus/proplus-ended-trip-reminders.test.mjs',
  'src/lib/proplus/reminders-screen-view.test.mjs',
  'src/lib/proplus/lists-screen-view.test.mjs',
  // B2b：予定・場所の編集（新しい試験・核の既存の試験・予定 ↔ 地図の導線の既存の試験）
  'src/lib/proplus/b2b-opened-trip-edit.test.mjs',
  // B3a：リマインダー・添付・リストの一覧とリストを写す画面（新しい試験・リストの核の既存の試験）
  'src/lib/proplus/b3a-opened-trip-lists.test.mjs',
  // B3b：予定・地図（新しい試験・画面を偽の部品で実行する単位 8 の試験）
  'src/lib/proplus/b3b-opened-trip-nav.test.mjs',
  // B4：旅行の記録の画面の入口（新しい試験：核の表・画面の結線・listPin の `h` の書き換え）
  'src/lib/proplus/b4-trip-records-entry.test.mjs',
  // B6：記録の追加の画面（核の表・hook を本物のソースで実行〈本物の DB〉・画面と入口の静的な試験）
  'src/utils/trip-record-add-core.test.mjs',
  'src/hooks/use-trip-record-add-hx25.test.mjs',
  'src/lib/proplus/b6-trip-record-add.test.mjs',
  'src/lib/proplus/schedule-screen-run.test.mjs',
  'src/lib/proplus/lists-screen-core.test.mjs',
  'src/lib/proplus/events-screen-core.test.mjs',
  'src/lib/proplus/places-screen-core.test.mjs',
  'src/lib/proplus/schedule-nav-core.test.mjs',
  'src/lib/proplus/schedule-nav-screens.test.mjs',
  'src/lib/proplus/proplus-screens-static.test.mjs',
  'src/lib/proplus/notes-screen-core.test.mjs',
  'src/lib/proplus/notes-screen-view.test.mjs',
];
/** 辞書の変異（`dict: true`）が追加で流す試験 */
const DICT_TESTS = ['src/i18n/i18n-dict.test.mjs', 'src/i18n/i18n-glossary.test.mjs'];
const TIMEOUT_MS = 300_000;

const T = 'src/lib/proplus';
const CORE = `${T}/opened-trip-core.ts`;
const NCORE = `${T}/notes-screen-core.ts`;
const STATIC = `${T}/proplus-static-sources.mjs`;
const HNAT = 'src/hooks/use-opened-trip.native.ts';
const HWEB = 'src/hooks/use-opened-trip.ts';
const NLIST = 'src/app/proplus/notes.tsx';
const NEDIT = 'src/app/proplus/notes-edit.tsx';
const RCORE = `${T}/reminders-screen-core.ts`;
const LCORE = `${T}/lists-screen-core.ts`;
const ACORE = `${T}/attachments-screen-core.ts`;
const REDIT = 'src/app/proplus/reminders-edit.tsx';
const LEDIT = 'src/app/proplus/lists-edit.tsx';
const AADD = 'src/app/proplus/attachments-add.tsx';
const ADET = 'src/app/proplus/attachments-detail.tsx';
const IMGHOOK = 'src/hooks/use-attachment-image-add.ts';
const ECORE = `${T}/events-screen-core.ts`;
const PCORE = `${T}/places-screen-core.ts`;
const NAVCORE = `${T}/schedule-nav-core.ts`;
const EEDIT = 'src/app/proplus/event-edit.tsx';
const PEDIT = 'src/app/proplus/place-edit.tsx';
const RLIST = 'src/app/proplus/reminders.tsx';
const ALIST = 'src/app/proplus/attachments.tsx';
const LLIST = 'src/app/proplus/lists.tsx';
const LCOPY = 'src/app/proplus/lists-copy.tsx';
const SCHED = 'src/app/proplus/schedule.tsx';
const MAPS = 'src/app/proplus/map.tsx';
const ENTRY = 'src/lib/trip-records-entry-core.ts';
const TREC = 'src/app/trip-records.tsx';
const C6 = 'src/utils/trip-record-add-core.ts';
const H6 = 'src/hooks/use-trip-record-add.ts';
const M6 = 'src/hooks/history-save-mark.ts';
const S6 = 'src/app/trip-record-add.tsx';
const W6 = 'src/app/trip-record-add.web.tsx';
const LAYOUT = 'src/app/_layout.tsx';
const JA = 'src/i18n/dict/ja.ts';
const EN = 'src/i18n/dict/en.ts';
const J = (...lines) => lines.join('\n');

/** 経路の引数の読み方・固定・一覧の旅行の核（ここを壊す変異は、核の試験 `B0-1`〜`B0-15` が止める） */
const PARSE = "  if (typeof raw !== 'string' || !ROUTE_TRIP_ID_PATTERN.test(raw)) return ROUTE_TRIP_INVALID;";
const PIN_BODY = J("  if (route.kind === 'id') return route.id;", "  if (route.kind === 'invalid') return null;", '  return pinned ?? activeTripId;');
const SCREEN_BODY = J("  if (route.kind === 'id') return route.id;", "  if (route.kind === 'invalid') return null;", '  return activeTripId;');
const VIEW_INVALID = "  if (route.kind === 'invalid') return { gate: 'missing', name: null, banner: openedTripBanner({ missing: true, sameAsActive: false, ended: false, name: '' }) };";
const SAME_ACTIVE = "  if (activeTrip !== null && activeTrip.id === route.id) return { gate: 'ready', name: activeTrip.name, banner: OPENED_TRIP_NO_BANNER };";

/**
 * [番号の見出し, ファイル, [[from, to], …], { by: [止めるはずの試験の題の先頭…], dict?: true }]
 */
const M = [
  // ── 経路の引数の読み方（parseRouteTripId） ──
  ['B0-01 形が違う引数を invalid でなく none と読む（使用中の旅行へ落ちる）', CORE, [[PARSE, PARSE.replace('ROUTE_TRIP_INVALID', 'ROUTE_TRIP_NONE')]], { by: ['B0-1', 'B0-2', 'B1-4'] }],
  ['B0-02 許す形を `^[0-9]` にゆるめる（0・先頭 0）', CORE, [['const ROUTE_TRIP_ID_PATTERN = /^[1-9]\\d{0,15}$/;', 'const ROUTE_TRIP_ID_PATTERN = /^[0-9]\\d{0,15}$/;']], { by: ['B0-1'] }],
  ['B0-03 許す形の終わり（$）を外す（`1a`・`1.5`・`1e3`）', CORE, [['const ROUTE_TRIP_ID_PATTERN = /^[1-9]\\d{0,15}$/;', 'const ROUTE_TRIP_ID_PATTERN = /^[1-9]\\d{0,15}/;']], { by: ['B0-1'] }],
  ['B0-04 許す形の初め（^）を外す（` 1`・`-1`・`+1`）', CORE, [['const ROUTE_TRIP_ID_PATTERN = /^[1-9]\\d{0,15}$/;', 'const ROUTE_TRIP_ID_PATTERN = /[1-9]\\d{0,15}$/;']], { by: ['B0-1'] }],
  ['B0-05 桁数を12桁までにする（Web の 13 桁の旅行の id を断る）', CORE, [['const ROUTE_TRIP_ID_PATTERN = /^[1-9]\\d{0,15}$/;', 'const ROUTE_TRIP_ID_PATTERN = /^[1-9]\\d{0,11}$/;']], { by: ['B0-1'] }],
  ['B0-06 安全な整数の確かめを外す（16 桁の安全でない値が丸めた id になる）', CORE, [["  return Number.isSafeInteger(id) ? { kind: 'id', id } : ROUTE_TRIP_INVALID;", "  return { kind: 'id', id };"]], { by: ['B0-1'] }],
  ['B0-07 数字を ASCII に限らず（\\p{Nd}）、安全な整数の確かめも外す（全角・アラビア数字が NaN の id になる）', CORE, [
    ['const ROUTE_TRIP_ID_PATTERN = /^[1-9]\\d{0,15}$/;', 'const ROUTE_TRIP_ID_PATTERN = /^[1-9\\p{Nd}][\\p{Nd}]{0,15}$/u;'],
    ["  return Number.isSafeInteger(id) ? { kind: 'id', id } : ROUTE_TRIP_INVALID;", "  return { kind: 'id', id };"],
  ], { by: ['B0-1'] }],
  ['B0-08 null も「引数が無い」とする', CORE, [['  if (raw === undefined) return ROUTE_TRIP_NONE;', '  if (raw === undefined || raw === null) return ROUTE_TRIP_NONE;']], { by: ['B0-1', 'B0-2'] }],
  ['B0-09 文字かの確かめを外す（配列 [\'1\'] が文字に変換されて id になる）', CORE, [[PARSE, '  if (!ROUTE_TRIP_ID_PATTERN.test(raw as string)) return ROUTE_TRIP_INVALID;']], { by: ['B0-1'] }],
  ['B0-10 引数が無い（undefined）も invalid にする（使用中の旅行の一覧が開けない）', CORE, [['  if (raw === undefined) return ROUTE_TRIP_NONE;', "  if (raw === undefined) return ROUTE_TRIP_INVALID;"]], { by: ['B0-1', 'B0-2', 'B0-3', 'B1-4', 'B1-5'] }],
  ['B0-11 正しい引数を読んだ結果の id を 1 ずらす', CORE, [["  return Number.isSafeInteger(id) ? { kind: 'id', id } : ROUTE_TRIP_INVALID;", "  return Number.isSafeInteger(id) ? { kind: 'id', id: id + 1 } : ROUTE_TRIP_INVALID;"]], { by: ['B0-1', 'B1-4'] }],

  // ── 追加・写す画面の旅行（pinOpenedTripId） ──
  ['B0-12 固定した旅行を経路の旅行より先にする（優先の入れ替え）', CORE, [[PIN_BODY, J('  if (pinned !== null) return pinned;', "  if (route.kind === 'id') return route.id;", "  if (route.kind === 'invalid') return null;", '  return activeTripId;')]], { by: ['B0-4', 'B1-5'] }],
  ['B0-13 形が違う引数を none と同じに扱う（使用中の旅行へ追加する）', CORE, [[PIN_BODY, J("  if (route.kind === 'id') return route.id;", '  return pinned ?? activeTripId;')]], { by: ['B0-4', 'B1-5'] }],
  ['B0-14 経路の旅行を使わない（使用中の旅行が勝つ）', CORE, [[PIN_BODY, J("  if (route.kind === 'invalid') return null;", '  return pinned ?? activeTripId;')]], { by: ['B0-4', 'B1-5'] }],
  ['B0-15 形が違う引数で使用中の旅行を返す', CORE, [[J("  if (route.kind === 'invalid') return null;", '  return pinned ?? activeTripId;'), J("  if (route.kind === 'invalid') return activeTripId;", '  return pinned ?? activeTripId;')]], { by: ['B0-4', 'B1-5'] }],
  ['B0-16 引数が無い時に、固定した旅行でなく使用中の旅行を先にする', CORE, [['  return pinned ?? activeTripId;', '  return activeTripId ?? pinned;']], { by: ['B0-4'] }],
  ['B0-17 既定の経路の引数を none でなく invalid にする（省いた呼び出しが旅行なしになる）', CORE, [['export function pinOpenedTripId(pinned: number | null, activeTripId: number | null, route: RouteTripId = ROUTE_TRIP_NONE)', 'export function pinOpenedTripId(pinned: number | null, activeTripId: number | null, route: RouteTripId = ROUTE_TRIP_INVALID)']], { by: ['B0-4'] }],

  // ── 一覧の旅行・追加の画面へ渡す引数 ──
  ['B0-18 一覧の旅行：形が違う引数で使用中の旅行を出す', CORE, [[SCREEN_BODY, J("  if (route.kind === 'id') return route.id;", '  return activeTripId;')]], { by: ['B0-6', 'B1-4'] }],
  ['B0-19 一覧の旅行：経路の旅行を使わない', CORE, [[SCREEN_BODY, J("  if (route.kind === 'invalid') return null;", '  return activeTripId;')]], { by: ['B0-6', 'B1-4'] }],
  ['B0-20 追加の画面へ渡す引数：経路で開いても渡さない', CORE, [["  return route.kind === 'id' ? { tripId: String(route.id) } : undefined;", '  return undefined;']], { by: ['B0-7', 'B1-4'] }],
  ['B0-21 追加の画面へ渡す引数：旅行の id を 1 ずらす', CORE, [["{ tripId: String(route.id) }", '{ tripId: String(route.id + 1) }']], { by: ['B0-7', 'B1-4'] }],
  ['B0-22 追加の画面へ渡す引数：形が違う引数にも付ける', CORE, [["  return route.kind === 'id' ? { tripId: String(route.id) } : undefined;", "  return route.kind !== 'none' ? { tripId: route.kind === 'id' ? String(route.id) : '' } : undefined;"]], { by: ['B0-7', 'B1-4'] }],

  // ── 旅行の行の読み込みの状態（resolveOpenedTripLoad・routeTripToRead・openedTripOfStoredRows） ──
  ['B0-23 読む旅行が無い時に idle にしない（loading になる）', CORE, [['  if (args.id === null) return OPENED_TRIP_IDLE;\n', '']], { by: ['B0-8'] }],
  ['B0-24 別の旅行の結果も使う（id の確かめを外す）', CORE, [['  if (args.result === null || args.result.id !== args.id) return OPENED_TRIP_LOADING;', '  if (args.result === null) return OPENED_TRIP_LOADING;']], { by: ['B0-8'] }],
  ['B0-25 経路の旅行を読まない（routeTripToRead が常に null）', CORE, [["  return route.kind === 'id' ? route.id : null;", '  return null;']], { by: ['B0-9'] }],
  ['B0-26 Web の行の id を緩く比べる（文字の id の行が一致する）', CORE, [['    if (row.id !== id) continue;', '    if (row.id != id) continue;']], { by: ['B0-10'] }],
  ['B0-27 Web の行の終了の印を常に false にする', CORE, [['ended: isEndedTrip(row.archived_at)', 'ended: false']], { by: ['B0-10'] }],
  ['B0-28 Web の行の終了の印を「null でない」だけにする（欠けた行が終了になる）', CORE, [['ended: isEndedTrip(row.archived_at)', 'ended: row.archived_at !== null']], { by: ['B0-10'] }],
  ['B0-29 Web の壊れた JSON を「旅行が無い」にする（failed にしない）', CORE, [[J('  } catch {', "    return { id, status: 'failed', trip: null };", '  }'), J('  } catch {', "    return { id, status: 'ready', trip: null };", '  }')]], { by: ['B0-10'] }],
  ['B0-30 Web の行が配列でない時の確かめを外す', CORE, [["  if (!Array.isArray(rows)) return { id, status: 'failed', trip: null };\n", '']], { by: ['B0-10'] }],

  // ── 案内・見え方（openedTripBanner・openedTripBannerMessage・openedTripView） ──
  ['B0-31 案内：終了した旅行と終了していない旅行を入れ替える', CORE, [["  return args.ended ? { kind: 'ended', name: args.name } : { kind: 'other', name: args.name };", "  return args.ended ? { kind: 'other', name: args.name } : { kind: 'ended', name: args.name };"]], { by: ['B0-11', 'B0-12', 'B1-4'] }],
  ['B0-32 案内：使用中と同じ旅行でも案内を出す', CORE, [['  if (args.sameAsActive) return OPENED_TRIP_NO_BANNER;\n', '']], { by: ['B0-11'] }],
  ['B0-33 案内：見つからないを案内にしない', CORE, [["  if (args.missing) return { kind: 'notFound' };\n", '']], { by: ['B0-11'] }],
  ['B0-34 案内：使用中と同じかを見つからないより先にする', CORE, [[J("  if (args.missing) return { kind: 'notFound' };", '  if (args.sameAsActive) return OPENED_TRIP_NO_BANNER;'), J('  if (args.sameAsActive) return OPENED_TRIP_NO_BANNER;', "  if (args.missing) return { kind: 'notFound' };")]], { by: ['B0-11'] }],
  ['B0-35 案内の文：終了の文を終了していない旅行の文のキーにする', CORE, [["    case 'ended':\n      return { key: 'proplus.openedTrip.ended',", "    case 'ended':\n      return { key: 'proplus.openedTrip.other',"]], { by: ['B0-13'] }],
  ['B0-36 案内の文：見つからないの文を別のキーにする', CORE, [["      return { key: 'proplus.openedTrip.notFound' };", "      return { key: 'proplus.openedTrip.other' };"]], { by: ['B0-13'] }],
  ['B0-37 見え方：引数が無い時に使用中の旅行の名前を出さない', CORE, [["  if (route.kind === 'none') return { gate: 'ready', name: activeTrip?.name ?? null, banner: OPENED_TRIP_NO_BANNER };", "  if (route.kind === 'none') return { gate: 'ready', name: null, banner: OPENED_TRIP_NO_BANNER };"]], { by: ['B0-12', 'B1-4'] }],
  ['B0-38 見え方：形が違う引数を使用中の旅行として開く（見つからないにしない）', CORE, [[VIEW_INVALID, "  if (route.kind === 'invalid') return { gate: 'ready', name: activeTrip?.name ?? null, banner: OPENED_TRIP_NO_BANNER };"]], { by: ['B0-12', 'B1-4', 'B1-5'] }],
  ['B0-39 見え方：使用中と同じ旅行の近道を外す（行を待つ）', CORE, [[SAME_ACTIVE + '\n', '']], { by: ['B0-12', 'B1-4'] }],
  ['B0-40 見え方：使用中と同じ旅行に案内を出す', CORE, [[SAME_ACTIVE, "  if (activeTrip !== null && activeTrip.id === route.id) return { gate: 'ready', name: activeTrip.name, banner: { kind: 'other', name: activeTrip.name } };"]], { by: ['B0-12'] }],
  ['B0-41 見え方：読み込みの前（idle）を待たずに見つからないにする', CORE, [["  if (loaded.status === 'idle' || loaded.status === 'loading') return", "  if (loaded.status === 'loading') return"]], { by: ['B0-12', 'B1-4'] }],
  ['B0-42 見え方：読んでいる間も開く（loading を ready にする）', CORE, [["return { gate: 'loading', name: null, banner: OPENED_TRIP_NO_BANNER };", "return { gate: 'ready', name: null, banner: OPENED_TRIP_NO_BANNER };"]], { by: ['B0-12', 'B1-4'] }],
  ['B0-43 見え方：別の id の行も開く（id の確かめを外す）', CORE, [['  if (trip === null || trip.id !== route.id) return', '  if (trip === null) return']], { by: ['B0-12'] }],
  ['B0-44 見え方：終了の印を案内へ渡さない', CORE, [['ended: trip.ended, name: trip.name }) };', 'ended: false, name: trip.name }) };']], { by: ['B0-12', 'B1-4'] }],
  ['B0-45 見え方：題の名前に使用中の旅行の名前を使う（読んだ旅行の名前でなく）', CORE, [["  return { gate: 'ready', name: trip.name, banner:", "  return { gate: 'ready', name: activeTrip?.name ?? trip.name, banner:"]], { by: ['B0-12', 'B1-4'] }],

  // ── 旅行の行を読むだけの hook ──
  ['B0-46 native hook が使用中の旅行を選ぶ（旅行を開いただけで store を書き換える）', HNAT, [
    ["import { getTripById } from '@/db/queries/trips';", "import { getTripById } from '@/db/queries/trips';\nimport { useTripStore } from '@/stores/trip-store';"],
    ['    getTripById(db, id)\n', '    getTripById(db, id)\n      .then((row) => { if (row) useTripStore.getState().setActiveTrip(row as never); return row; })\n'],
  ], { by: ['B0-15', 'B1-S4', '旅行を読むだけの入口'] }],
  ['B0-47 native hook が旅行を全件読む（getAllTrips）', HNAT, [
    ["import { getTripById } from '@/db/queries/trips';", "import { getAllTrips } from '@/db/queries/trips';"],
    ['getTripById(db, id)', 'getAllTrips(db)'],
  ], { by: ['B0-15', 'B1-S4'] }],
  ['B0-48 native hook が読み取りの失敗を握らない', HNAT, [["\n      .catch(() => alive && setResult({ id, status: 'failed', trip: null }));", ';']], { by: ['B0-15'] }],
  ['B0-49 native hook が古い結果を捨てない（alive を戻さない）', HNAT, [['    return () => { alive = false; };', '    return undefined;']], { by: ['B0-15'] }],
  ['B0-50 native hook が旅行の id の変更で読み直さない', HNAT, [['  }, [db, id]);', '  }, [db]);']], { by: ['B0-15'] }],
  ['B0-51 native hook が経路の旅行が無い時も読む（id の確かめを外す）', HNAT, [['    if (id === null) return;\n', '']], { by: ['B0-15'] }],
  ['B0-52 Web hook が旅行の表へ書く（localStorage.setItem）', HWEB, [['localStorage.getItem(TRIPS_KEY)', "(localStorage.setItem(TRIPS_KEY, '[]'), localStorage.getItem(TRIPS_KEY))"]], { by: ['B0-15', '旅行を読むだけの入口'] }],
  ['B0-53 Web hook が旅行の id の変更で読み直さない（本文の固定）', HWEB, [['), [id]);', '), []);']], { by: ['B0-15', 'hook の固定：結ぶだけの hook'] }],

  // ── 開いたままで経路の引数が変わる時の固定（routeTripKey・initialOpenedPin・settleOpenedPin） ──
  ['B0-54 鍵：旅行の id を鍵に入れない（旅行Aから旅行Bへ変わっても鍵が同じ）', CORE, [["  return route.kind === 'id' ? `id:${route.id}` : route.kind;", '  return route.kind;']], { by: ['B0-16', 'B0-17', 'B0-18'] }],
  ['B0-55 鍵：形が違う引数と引数なしを同じ鍵にする', CORE, [["  return route.kind === 'id' ? `id:${route.id}` : route.kind;", "  return route.kind === 'id' ? `id:${route.id}` : 'none';"]], { by: ['B0-16', 'B0-17', 'B0-18'] }],
  ['B0-56 固定：経路の引数が変わっても前の固定を残す（旅行Aの保存先のまま旅行Bの案内になる）', CORE, [['pinOpenedTripId(pin.key === key ? pin.tripId : null, activeTripId, route)', 'pinOpenedTripId(pin.tripId, activeTripId, route)']], { by: ['B0-17', 'B0-18'] }],
  ['B0-57 固定：変わらない時も新しい物を返す（描画中の set が止まらない）', CORE, [['  return pin.key === key && pin.tripId === tripId ? pin : { key, tripId };', '  return { key, tripId };']], { by: ['B0-17'] }],
  ['B0-58 固定：作り直した組に新しい鍵を入れない', CORE, [['  return pin.key === key && pin.tripId === tripId ? pin : { key, tripId };', '  return pin.key === key && pin.tripId === tripId ? pin : { key: pin.key, tripId };']], { by: ['B0-17'] }],
  ['B0-59 固定：保存先が変わっても、鍵が同じなら覚えた組をそのまま返す（未決定のまま・古い保存先のまま）', CORE, [['  return pin.key === key && pin.tripId === tripId ? pin : { key, tripId };', '  return pin.key === key ? pin : { key, tripId };']], { by: ['B0-17', 'B0-18'] }],
  ['B0-60 初期の固定：鍵を経路の引数から作らない', CORE, [['  return { key: routeTripKey(route), tripId: pinOpenedTripId(null, activeTripId, route) };', "  return { key: 'none', tripId: pinOpenedTripId(null, activeTripId, route) };"]], { by: ['B0-17'] }],
  ['B0-61 初期の固定：経路の旅行を渡さない', CORE, [['  return { key: routeTripKey(route), tripId: pinOpenedTripId(null, activeTripId, route) };', '  return { key: routeTripKey(route), tripId: pinOpenedTripId(null, activeTripId) };']], { by: ['B0-17'] }],
  ['B0-62 固定：作り直す時に経路の旅行を渡さない', CORE, [['pinOpenedTripId(pin.key === key ? pin.tripId : null, activeTripId, route)', 'pinOpenedTripId(pin.key === key ? pin.tripId : null, activeTripId)']], { by: ['B0-17', 'B0-18'] }],

  // ── メモの一覧の画面 ──
  ['B1-01 一覧：追加の画面へ tripId を渡さない（params を外す）', NLIST, [["router.push({ pathname: '/proplus/notes-edit', params: addParams });", "router.push({ pathname: '/proplus/notes-edit' });"]], { by: ['B1-S2', 'B1-6'] }],
  ['B1-02 一覧：追加の画面への行き先を文字列にする', NLIST, [["router.push({ pathname: '/proplus/notes-edit', params: addParams });", "router.push('/proplus/notes-edit');"]], { by: ['B1-S2', 'B1-6'] }],
  ['B1-03 一覧：追加の画面へ使用中の旅行を渡す', NLIST, [["const addParams = routeTripParams(route);", "const addParams = { tripId: String(activeTripId) };"]], { by: ['B1-S2', 'B1-6'] }],
  ['B1-04 一覧：題を使用中の旅行の名前にする', NLIST, [["{opened.name !== null && <ThemedText style={pp.muted}>{t('proplus.notes.subtitle', { name: opened.name })}</ThemedText>}", "{activeTrip !== null && <ThemedText style={pp.muted}>{t('proplus.notes.subtitle', { name: activeTrip.name })}</ThemedText>}"]], { by: ['B1-S2', 'B1-6'] }],
  ['B1-05 一覧：案内を出さない', NLIST, [['      {banner !== null && <Notice>{t(banner.key, banner.params)}</Notice>}\n', '']], { by: ['B1-S2', 'B1-6'] }],
  ['B1-06 一覧：案内の文へ旅行の名前を渡さない', NLIST, [['t(banner.key, banner.params)', 't(banner.key)']], { by: ['B1-S2', 'B1-6'] }],
  ['B1-07 一覧：状態へ使用中の旅行を渡す（経路の旅行が効かない）', NLIST, [['tripId: listTripId, openedGate: opened.gate }', 'tripId: activeTripId, openedGate: opened.gate }']], { by: ['B1-S2', 'B1-6'] }],
  ['B1-08 一覧：状態へ旅行の行の読み込みを渡さない', NLIST, [['tripId: listTripId, openedGate: opened.gate }', 'tripId: listTripId }']], { by: ['B1-S2', 'B1-6'] }],
  ['B1-09 一覧：旅行の行の読み込みを常に済みにする', NLIST, [['tripId: listTripId, openedGate: opened.gate }', "tripId: listTripId, openedGate: 'ready' }"]], { by: ['B1-S2', 'B1-6'] }],
  ['B1-10 一覧：経路の引数を読まない（常に引数なし）', NLIST, [['const route = parseRouteTripId(tripParam);', "const route = { kind: 'none' } as const;"]], { by: ['B1-S2', 'B1-6'] }],
  ['B1-11 一覧：経路の引数を自前で読む（Number）', NLIST, [['const route = parseRouteTripId(tripParam);', "const route = { kind: 'id' as const, id: Number(tripParam) };"]], { by: ['B1-S2', 'B1-6'] }],
  ['B1-12 一覧：一覧の旅行を使用中の旅行にする', NLIST, [['const listTripId = screenTripId(route, activeTripId);', 'const listTripId = activeTripId;']], { by: ['B1-S2', 'B1-6'] }],
  ['B1-13 一覧：旅行の行を読まない', NLIST, [['const loadedTrip = useOpenedTrip(route);', "const loadedTrip = { status: 'idle' as const, trip: null };"]], { by: ['B1-S2', 'B1-6'] }],
  ['B1-14 一覧：見え方の決めへ経路の旅行を渡さない', NLIST, [['openedTripView({ route, activeTrip, loaded: loadedTrip })', "openedTripView({ route: { kind: 'none' }, activeTrip, loaded: loadedTrip })"]], { by: ['B1-S2', 'B1-6'] }],
  ['B1-15 一覧：旅行が見つからない時の案内を出さない', NLIST, [["        <Notice tone=\"danger\">{t('proplus.openedTrip.notFound')}</Notice>\n", '']], { by: ['B1-S2', 'B1-6'] }],
  ['B1-16 一覧：経路の引数を route から取らない', NLIST, [['const { tripId: tripParam } = useLocalSearchParams<{ tripId?: string | string[] }>();', "const { tripId: tripParam } = { tripId: undefined as string | undefined };"]], { by: ['B1-S2', 'B1-6'] }],

  // ── メモの状態の核（notes-screen-core.ts） ──
  ['B1-20 一覧の状態：見つからない旅行を状態にしない', NCORE, [["  if (i.openedGate === 'missing') return { kind: 'tripNotFound' };\n  if (i.tripId === null) return { kind: 'noTrip', editable: canEditNotes(", "  if (i.tripId === null) return { kind: 'noTrip', editable: canEditNotes("]], { by: ['B1-1', 'B1-4'] }],
  ['B1-21 一覧の状態：旅行の行を読んでいる間を待たない', NCORE, [["  if (i.openedGate === 'loading') return { kind: 'loading' };\n  if (i.openedGate === 'missing') return { kind: 'tripNotFound' };", "  if (i.openedGate === 'missing') return { kind: 'tripNotFound' };"]], { by: ['B1-1', 'B1-4'] }],
  ['B1-22 一覧の状態：旅行の行の確かめを権限（upsell）より先にする', NCORE, [[J("  if (i.access === 'upsell') return { kind: 'upsell' };", "  if (i.openedGate === 'loading') return { kind: 'loading' };", "  if (i.openedGate === 'missing') return { kind: 'tripNotFound' };"), J("  if (i.openedGate === 'loading') return { kind: 'loading' };", "  if (i.openedGate === 'missing') return { kind: 'tripNotFound' };", "  if (i.access === 'upsell') return { kind: 'upsell' };")]], { by: ['B1-1', 'B1-4'] }],
  ['B1-23 一覧の状態：旅行の確かめ（noTrip）を見つからないより先にする', NCORE, [[J("  if (i.openedGate === 'missing') return { kind: 'tripNotFound' };", "  if (i.tripId === null) return { kind: 'noTrip', editable: canEditNotes(i.access, i.loadStatus, i.deleteIncomplete, false) };"), J("  if (i.tripId === null) return { kind: 'noTrip', editable: canEditNotes(i.access, i.loadStatus, i.deleteIncomplete, false) };", "  if (i.openedGate === 'missing') return { kind: 'tripNotFound' };")]], { by: ['B1-1', 'B1-4'] }],
  ['B1-24 追加の状態：見つからない旅行を状態にしない', NCORE, [["    if (openedGate === 'missing') return { kind: 'tripNotFound' };\n", '']], { by: ['B1-3', 'B1-5'] }],
  ['B1-25 追加の状態：旅行の行を読んでいる間を待たない', NCORE, [["    if (openedGate === 'loading') return { kind: 'loading' };\n", '']], { by: ['B1-3', 'B1-5'] }],
  ['B1-26 追加の状態：保存の結果が分からない間の案内（writeBlocked）より旅行の確かめを先にする', NCORE, [[J("    if (notice !== null) return { kind: 'writeBlocked', notice };", "    if (openedGate === 'loading') return { kind: 'loading' };", "    if (openedGate === 'missing') return { kind: 'tripNotFound' };"), J("    if (openedGate === 'loading') return { kind: 'loading' };", "    if (openedGate === 'missing') return { kind: 'tripNotFound' };", "    if (notice !== null) return { kind: 'writeBlocked', notice };")]], { by: ['B1-3'] }],
  ['B1-27 追加の状態：旅行の確かめを編集にも効かせる（base へ渡す）', NCORE, [[J('  const { openedGate, ...rest } = i;', '  const base = resolveNotesScreen(rest);'), J('  const { openedGate } = i;', '  const base = resolveNotesScreen(i);')]], { by: ['B1-3'] }],

  // ── メモの追加の画面 ──
  ['B1-30 追加：開いた旅行の初期の固定を使用中の旅行にする（経路の旅行が効かない）', NEDIT, [['useState<OpenedPin>(() => initialOpenedPin(activeTripId, route))', "useState<OpenedPin>(() => ({ key: 'none', tripId: activeTripId }))"]], { by: ['B1-S1', 'B1-7', '誤った書き方を実際の画面（メモ'] }],
  ['B1-31 追加：保存先を使用中の旅行にする', NEDIT, [['const openedTripId = settledPin.tripId;', 'const openedTripId = activeTripId;']], { by: ['B1-7', '誤った書き方を実際の画面（メモ'] }],
  ['B1-32 追加：固定の作り直しを毎回行う（描画中の set が止まらない）', NEDIT, [['if (settledPin !== pin) setPin(settledPin);', 'setPin(settledPin);']], { by: ['B1-7', '誤った書き方を実際の画面（メモ'] }],
  ['B1-33 追加：旅行の行の読み込みを状態へ渡さない', NEDIT, [['tripId: openedTripId, openedGate: opened.gate, noteId: id ?? null', 'tripId: openedTripId, noteId: id ?? null']], { by: ['B1-7', '誤った書き方を実際の画面（メモ'] }],
  ['B1-34 追加：見つからない旅行の案内を出さない', NEDIT, [["          <Notice tone=\"danger\">{t('proplus.openedTrip.notFound')}</Notice>\n", '']], { by: ['B1-7'] }],
  ['B1-35 追加：案内を編集の画面にも出す', NEDIT, [["const openedBanner = mode === 'create' ? openedTripBannerMessage(banner) : null;", 'const openedBanner = openedTripBannerMessage(banner);']], { by: ['B1-7'] }],
  ['B1-36 追加：他の旅行の案内を経路の案内と二重に出す', NEDIT, [['{otherTrip !== null && openedBanner === null && (', '{otherTrip !== null && (']], { by: ['B1-7'] }],
  ['B1-37 追加：案内の元の値を渡さない', NEDIT, [['banner={opened.banner}', "banner={{ kind: 'none' }}"]], { by: ['B1-7'] }],
  ['B1-38 追加：経路の引数を読まない（引数なしと同じ）', NEDIT, [['const route = parseRouteTripId(tripParam);', 'const route = parseRouteTripId(undefined);']], { by: ['B1-7'] }],
  ['B1-39 追加：旅行の行を読まない', NEDIT, [['const loadedTrip = useOpenedTrip(route);', "const loadedTrip = useOpenedTrip({ kind: 'none' });"]], { by: ['B1-7'] }],
  ['B1-40 追加：他の旅行の名前を引く条件を外す（常に引く）', NEDIT, [['useAllTripNames(tripId !== activeTripId)', 'useAllTripNames(true)']], { by: ['B1-7'] }],

  ['B1-41 追加：フォームの key から経路の引数の鍵を外す（未保存の下書きを別の旅行へ持ち越す）', NEDIT, [["key={`${id ?? 'new'}:${settledPin.key}`}", "key={id ?? 'new'}"]], { by: ['B1-7', '誤った書き方を実際の画面（メモ'] }],
  ['B1-42 追加：保存先を、今の描画の固定でなく覚えた値（pin）から取る（経路の引数が変わった描画で旧い保存先になる）', NEDIT, [['const openedTripId = settledPin.tripId;', 'const openedTripId = pin.tripId;']], { by: ['B1-7', '誤った書き方を実際の画面（メモ'] }],
  ['B1-43 追加：固定の作り直しを覚えない', NEDIT, [['  if (settledPin !== pin) setPin(settledPin);\n', '']], { by: ['B1-7', '誤った書き方を実際の画面（メモ'] }],
  ['B1-44 追加：固定を今の経路の引数に合わせない', NEDIT, [['const settledPin = settleOpenedPin(pin, activeTripId, route);', 'const settledPin = pin;']], { by: ['B1-7', '誤った書き方を実際の画面（メモ'] }],
  ['B1-45 追加：初期の固定を経路の旅行なしで作る', NEDIT, [['initialOpenedPin(activeTripId, route)', "initialOpenedPin(activeTripId, { kind: 'none' })"]], { by: ['B1-7', '誤った書き方を実際の画面（メモ'] }],
  ['B1-46 追加：旧い形（固定を経路の引数と組にしない）へ戻す', NEDIT, [[J('  const [pin, setPin] = useState<OpenedPin>(() => initialOpenedPin(activeTripId, route));', '  const settledPin = settleOpenedPin(pin, activeTripId, route);', '  if (settledPin !== pin) setPin(settledPin);', '  const openedTripId = settledPin.tripId;'), J('  const [openedTripId, setOpenedTripId] = useState<number | null>(() => pinOpenedTripId(null, activeTripId, route));', '  const pinnedTripId = pinOpenedTripId(openedTripId, activeTripId, route);', '  if (openedTripId === null && pinnedTripId !== null) setOpenedTripId(pinnedTripId);')], ["key={`${id ?? 'new'}:${settledPin.key}`}", "key={id ?? 'new'}"]], { by: ['B1-7', '誤った書き方を実際の画面（メモ'] }],

  // ── 静的な規則そのもの（空振りしていないか） ──
  ['B1-50 listPin：対象の画面の表を空にする（規則が1つの画面にも当たらない）', STATIC, [["export const LIST_PIN_SCREENS = [\n  'src/app/proplus/notes.tsx',\n  'src/app/proplus/reminders.tsx',\n  'src/app/proplus/attachments.tsx',\n  'src/app/proplus/lists.tsx',\n  'src/app/proplus/schedule.tsx',\n  'src/app/proplus/map.tsx',\n];", 'export const LIST_PIN_SCREENS = [];']], { by: ['B1-S1'] }],
  // B3b：予定・地図の入口（`navScreen`）の規則が増え、同じ文が2か所になったので、一覧の4画面の入口（`tripParam`）の方を指す
  ['B1-51 listPin：経路の引数を1回だけ読む規則を外す', STATIC, [["if (!once(/\\bparseRouteTripId\\s*\\(/g) || !/\\bconst\\s+route\\s*=\\s*parseRouteTripId\\(\\s*tripParam", "if (!/\\bconst\\s+route\\s*=\\s*parseRouteTripId\\(\\s*tripParam"]], { by: ['B1-S2', 'B1-S3'] }],
  ['B1-52 listPin：追加の画面への引数の規則を外す', STATIC, [["    if (!ok) add(m[0] + inner);", '    if (false) add(m[0] + inner);']], { by: ['B1-S2', 'B1-S3'] }],
  ['B1-53 listPin：案内を出す規則を外す', STATIC, [["if (!/\\bt\\(\\s*banner\\.key\\s*,\\s*banner\\.params\\s*\\)/.test(body)) add('banner message is not shown');", '']], { by: ['B1-S2', 'B1-S3'] }],
  ['B1-54 listPin：使用中の旅行を決まった所だけに限る規則を外す', STATIC, [["for (const m of rest.matchAll(/\\bactiveTrip(?:Id)?\\b/g)) add(", "for (const m of []) add("]], { by: ['B1-S2', 'B1-S3'] }],
  ['B1-55 tripPin：旧い形の固定し直しの規則を外す', STATIC, [["    if (!/\\bif\\s*\\(\\s*openedTripId\\s*===\\s*null\\s*&&\\s*pinnedTripId\\s*!==\\s*null\\s*\\)\\s*setOpenedTripId\\(\\s*pinnedTripId\\s*\\)\\s*;/.test(body)) add('tripPin', 'fix-up of openedTripId');\n", '']], { by: ['誤った書き方を実際の画面（メモ', '規則の個別の例'] }],
  ['B1-58 tripPin：経路の引数を読む画面の固定し直しの規則を外す', STATIC, [["    if (!/\\bif\\s*\\(\\s*settledPin\\s*!==\\s*pin\\s*\\)\\s*setPin\\(\\s*settledPin\\s*\\)\\s*;/.test(body)) add('tripPin', 'fix-up of pin');\n", '']], { by: ['誤った書き方を実際の画面（メモ', '規則の個別の例'] }],
  ['B1-59 tripPin：フォームの key に経路の引数の鍵を入れる規則を外す', STATIC, [["    if (!/\\bkey=\\{`[^`]*\\$\\{settledPin\\.key\\}[^`]*`\\}/.test(body)) add('tripPin', 'form key does not include settledPin.key');\n", '']], { by: ['誤った書き方を実際の画面（メモ', '規則の個別の例'] }],
  ['B1-56 許可リスト：読むだけの hook の表から1つ外す', STATIC, [["  'src/hooks/use-opened-trip.native.ts',\n  'src/hooks/use-opened-trip.ts',\n];", "  'src/hooks/use-opened-trip.ts',\n];"]], { by: ['B1-S4'] }],
  ['B1-57 許可リスト：native hook が使用中の旅行の store を取り出せる', STATIC, [["  'src/hooks/use-opened-trip.native.ts': {\n", "  'src/hooks/use-opened-trip.native.ts': {\n    '@/stores/trip-store': ['setActiveTrip', 'useTripStore'],\n"]], { by: ['B1-S4'] }],

  // ── 辞書 ──
  ['B1-60 ja：終了した旅行の案内から「（終了）」を外す', JA, [["'proplus.openedTrip.ended': '旅行「{name}」（終了）を開いています。',", "'proplus.openedTrip.ended': '旅行「{name}」を開いています。',"]], { by: ['B0-13'] }],
  ['B1-61 en：終了した旅行の案内から {name} を外す', EN, [["'proplus.openedTrip.ended': 'Viewing trip “{name}” (ended)',", "'proplus.openedTrip.ended': 'Viewing trip (ended)',"]], { by: ['B0-13'], dict: true }],
  ['B1-62 ja：見つからない案内に {name} を入れる', JA, [["'proplus.openedTrip.notFound': '旅行が見つかりません。',", "'proplus.openedTrip.notFound': '旅行「{name}」が見つかりません。',"]], { by: ['B0-13', 'B1-8'], dict: true }],
  // ── 検品の直し（中-1・小-1〜小-3）：S-pin の重複・追加の画面の戻り先・案内の文・移動の呼び出し ──
  ['B1-63 追加：戻り先から経路の旅行を外す（直接開いて保存すると使用中の旅行の一覧へ移る）', NEDIT, [["useApplyFlow({ fallback: { pathname: '/proplus/notes', params: routeTripParams(route) } })", "useApplyFlow({ fallback: '/proplus/notes' })"]], { by: ['正しい書き方は止めない'] }],
  // B2a で、戻り先の確かめは `useApplyFlow` に限らず、`fallback` を取る流れの hook の呼び出し全部へ当たる形になった（下の B2a-60〜63）。この行は、その新しい文を外す
  ['B1-64 tripPin：戻り先が経路の旅行を持つ規則を外す', STATIC, [["if (inner === null || !fallbackArg.test(inner)) add('tripPin', `${hook} fallback does not carry the route trip: ${inner}`);", 'void 0;']], { by: ['誤った書き方を実際の画面（メモ'] }],
  ['B1-65 tripPin：旧い形の「pinOpenedTripId を使う」規則を外す（他の確かめと重ならない）', STATIC, [['if (!usesPin) add(', 'if (false) add(']], { by: ['誤った書き方を実際の画面（メモ', '規則の個別の例'] }],
  ['B1-66 tripPin：旧い形の細かい確かめを pinOpenedTripId を使わない画面にも重ねて出す', STATIC, [['if (usesPin) {', 'if (true) {']], { by: ['規則の個別の例'] }],
  ['B1-67 listPin：移動の呼び出しの表から replace を外す', STATIC, [["const NAV = 'push|navigate|replace|dismissTo|prefetch|setParams';", "const NAV = 'push|navigate|dismissTo|prefetch|setParams';"]], { by: ['B1-S2', 'B1-S3'] }],
  ['B1-68 listPin：移動の呼び出しの表から dismissTo を外す', STATIC, [["const NAV = 'push|navigate|replace|dismissTo|prefetch|setParams';", "const NAV = 'push|navigate|replace|prefetch|setParams';"]], { by: ['B1-S2', 'B1-S3'] }],
  ['B1-69 listPin：router を呼び出し以外の形で使う書き方の確かめを外す', STATIC, [["add(`router: ${body.slice(m.index, m.index + 30)}`);", 'void 0;']], { by: ['B1-S2', 'B1-S3'] }],
  ['B1-70 en：案内を「Open trip」（命令にも読める）へ戻す', EN, [["'proplus.openedTrip.other': 'Viewing trip “{name}”',", "'proplus.openedTrip.other': 'Open trip: “{name}”',"]], { by: ['B0-13'], dict: true }],
  ['B1-71 ko：終了した旅行の案内から終了の印を外す（終了の有無が伝わらない）', 'src/i18n/dict/ko.ts', [["'proplus.openedTrip.ended': '보는 중인 여행: “{name}”(종료됨)',", "'proplus.openedTrip.ended': '보는 중인 여행: “{name}”',"]], { by: ['B0-13'], dict: true }],
  // ══ B2a：リマインダー・リストの追加・編集と添付の追加・詳細に、経路の旅行を通す ══
  // 画面を描く試験はこの repo に無い。画面の中の式は、静的な形の検査（B2a-12〜15・既存の画面の結線の試験・proplus-screens-static の規則）が止める。核は、実行して確かめる試験（B2a-1〜11・E1・E2）が止める

  // ── 状態の核：リマインダー ──
  ['B2a-01 リマインダーの追加：旅行の行を読んでいる間（loading）を待たない', RCORE, [["    if (i.openedGate === 'loading') return { kind: 'loading' };\n    if (i.openedGate === 'missing') return { kind: 'tripNotFound' };\n    if (i.tripId === null) return { kind: 'noTrip' };", "    if (i.openedGate === 'missing') return { kind: 'tripNotFound' };\n    if (i.tripId === null) return { kind: 'noTrip' };"]], { by: ['B2a-1', 'B2a-E2'] }],
  ['B2a-02 リマインダーの追加：見つからない旅行（missing）を状態にしない（使用中の旅行・旅行なしへ落ちる）', RCORE, [["    if (i.openedGate === 'missing') return { kind: 'tripNotFound' };\n    if (i.tripId === null) return { kind: 'noTrip' };", "    if (i.tripId === null) return { kind: 'noTrip' };"]], { by: ['B2a-1', 'B2a-E2'] }],
  ['B2a-03 リマインダーの追加：旅行の確かめ（noTrip）を見つからないより先にする', RCORE, [["    if (i.openedGate === 'loading') return { kind: 'loading' };\n    if (i.openedGate === 'missing') return { kind: 'tripNotFound' };\n    if (i.tripId === null) return { kind: 'noTrip' };", "    if (i.tripId === null) return { kind: 'noTrip' };\n    if (i.openedGate === 'loading') return { kind: 'loading' };\n    if (i.openedGate === 'missing') return { kind: 'tripNotFound' };"]], { by: ['B2a-1', 'B2a-E2'] }],
  ['B2a-04 リマインダーの追加：旅行の確かめを、保存の結果が分からない間の案内（writeBlocked）より先にする', RCORE, [["    if (notice !== null) return { kind: 'writeBlocked', notice };\n    // 経路で開いた旅行の行を読んでいる間・見つからない旅行は、使用中の旅行が無い案内（noTrip）より先（形が違う引数は旅行なし〈null〉で来る）\n    if (i.openedGate === 'loading') return { kind: 'loading' };\n    if (i.openedGate === 'missing') return { kind: 'tripNotFound' };", "    if (i.openedGate === 'loading') return { kind: 'loading' };\n    if (i.openedGate === 'missing') return { kind: 'tripNotFound' };\n    if (notice !== null) return { kind: 'writeBlocked', notice };"]], { by: ['B2a-1'] }],
  ['B2a-05 リマインダーの編集：旅行の行の確かめを編集にも効かせる（見つからない旅行の項目が開けない）', RCORE, [["  const cur = i.reminders.find((r) => r.id === i.reminderId && (isLive(r) || i.deleting));\n  if (!cur) return { kind: 'notFound' };\n  const editable = canEditReminders(", "  if (i.openedGate === 'missing') return { kind: 'tripNotFound' };\n  const cur = i.reminders.find((r) => r.id === i.reminderId && (isLive(r) || i.deleting));\n  if (!cur) return { kind: 'notFound' };\n  const editable = canEditReminders("]], { by: ['B2a-4'] }],
  ['B2a-06 リマインダーの追加：読み込み中と見つからないを取り違える', RCORE, [["    if (i.openedGate === 'loading') return { kind: 'loading' };\n    if (i.openedGate === 'missing') return { kind: 'tripNotFound' };\n    if (i.tripId === null) return { kind: 'noTrip' };", "    if (i.openedGate === 'loading') return { kind: 'tripNotFound' };\n    if (i.openedGate === 'missing') return { kind: 'loading' };\n    if (i.tripId === null) return { kind: 'noTrip' };"]], { by: ['B2a-1', 'B2a-E2'] }],
  ['B2a-07 終了の案内：終了していない旅行に出す（判定を逆にする）', RCORE, [['  return ended !== null && ended.has(args.formTripId);', '  return ended !== null && !ended.has(args.formTripId);']], { by: ['B2a-9', 'B2a-E1'] }],
  ['B2a-08 終了の案内：旅行の一覧が読めていない間にも出す（null を終了とみなす）', RCORE, [['  return ended !== null && ended.has(args.formTripId);', '  return ended === null || ended.has(args.formTripId);']], { by: ['B2a-9', 'B2a-E1'] }],
  ['B2a-09 終了の案内：5-A の集合（endedTripIdsOf）を使わず、一覧の先頭の旅行だけを見る', RCORE, [['  const ended = endedTripIdsOf(args.names);\n  return ended !== null && ended.has(args.formTripId);', '  return args.names.status === \'ready\' && args.names.trips[0]?.ended === true;']], { by: ['B2a-9'] }],

  // ── 状態の核：リスト ──
  ['B2a-10 リストの追加：日常の買い物にも旅行の行の確かめを効かせる（旅行に属さないのに止まる）', LCORE, [["  if (effectiveScope(i.list, i.scope) !== 'daily') {\n    if (i.openedGate === 'loading')", "  if (true) {\n    if (i.openedGate === 'loading')"]], { by: ['B2a-2', 'B2a-7'] }],
  ['B2a-11 リストの追加：見つからない旅行を状態にしない', LCORE, [["    if (i.openedGate === 'missing') return { kind: 'tripNotFound' };\n  }\n  const target = resolveListTrip(i.list, i.scope", "  }\n  const target = resolveListTrip(i.list, i.scope"]], { by: ['B2a-2', 'B2a-7'] }],
  ['B2a-12 リストの追加：旅行の行を読んでいる間を待たない', LCORE, [["    if (i.openedGate === 'loading') return { kind: 'loading' };\n    if (i.openedGate === 'missing') return { kind: 'tripNotFound' };\n  }\n  const target = resolveListTrip(i.list, i.scope", "    if (i.openedGate === 'missing') return { kind: 'tripNotFound' };\n  }\n  const target = resolveListTrip(i.list, i.scope"]], { by: ['B2a-2', 'B2a-7'] }],
  ['B2a-13 リストの戻り先：経路の旅行を足さない（直接開いて保存すると使用中の旅行の一覧へ移る）', LCORE, [['  const trip = routeTripParams(args.route ?? ROUTE_TRIP_NONE);', '  const trip = routeTripParams(ROUTE_TRIP_NONE);']], { by: ['B2a-8'] }],
  ['B2a-14 リストの戻り先：項目が見つかった時だけ経路の旅行を足さない', LCORE, [["scope: cur.tripId === null ? 'daily' : 'trip', ...trip } };", "scope: cur.tripId === null ? 'daily' : 'trip' } };"]], { by: ['B2a-8'] }],
  ['B2a-15 リストの戻り先：経路が無い時にも tripId の欄を足す（今までの戻り先と変わる）', LCORE, [['  const trip = routeTripParams(args.route ?? ROUTE_TRIP_NONE);', "  const trip = routeTripParams(args.route ?? ROUTE_TRIP_NONE) ?? { tripId: '' };"]], { by: ['B2a-5', 'B2a-8'] }],
  ['B2a-16 リストの編集：旅行の行の確かめを編集（id で開く）にも効かせる（見つからない旅行の項目が開けない）', LCORE, [["    const cur = i.items.find((it) => it.id === i.itemId && (isLive(it) || i.deleting));\n    if (!cur) return { kind: 'notFound' };", "    if (i.openedGate === 'missing') return { kind: 'tripNotFound' };\n    const cur = i.items.find((it) => it.id === i.itemId && (isLive(it) || i.deleting));\n    if (!cur) return { kind: 'notFound' };"]], { by: ['B2a-4'] }],

  // ── 状態の核：添付 ──
  ['B2a-17 添付の追加：旅行の行を読んでいる間を待たない', ACORE, [["    if (openedGate === 'loading') return { kind: 'loading' };\n", '']], { by: ['B2a-3', 'B2a-6'] }],
  ['B2a-18 添付の追加：見つからない旅行を状態にしない', ACORE, [["    if (openedGate === 'missing') return { kind: 'tripNotFound' };\n", '']], { by: ['B2a-3', 'B2a-6'] }],
  ['B2a-19 添付の追加：旅行の確かめ（noTrip）を見つからないより先にする', ACORE, [["    if (openedGate === 'loading') return { kind: 'loading' };\n    if (openedGate === 'missing') return { kind: 'tripNotFound' };\n    if (i.tripId === null) return { kind: 'noTrip' };", "    if (i.tripId === null) return { kind: 'noTrip' };\n    if (openedGate === 'loading') return { kind: 'loading' };\n    if (openedGate === 'missing') return { kind: 'tripNotFound' };"]], { by: ['B2a-3', 'B2a-6'] }],
  ['B2a-20 添付の詳細：旅行の行の確かめを詳細にも効かせる（見つからない旅行の添付が開けない）', ACORE, [["  const editable = canEditAttachments(i.access, i.loadStatus, i.deleteIncomplete, i.saveUnknown);\n  const cur = i.attachments.find", "  if (openedGate === 'missing') return { kind: 'tripNotFound' };\n  const editable = canEditAttachments(i.access, i.loadStatus, i.deleteIncomplete, i.saveUnknown);\n  const cur = i.attachments.find"]], { by: ['B2a-4', 'B2a-15'] }],

  // ── リマインダーの追加・編集の画面 ──
  ['B2a-21 リマインダー：経路の引数を読まない（引数なしと同じ）', REDIT, [['const route = parseRouteTripId(tripParam);', 'const route = parseRouteTripId(undefined);']], { by: ['B2a-12', '静的：編集の結線'] }],
  ['B2a-22 リマインダー：保存先を使用中の旅行にする', REDIT, [['const openedTripId = settledPin.tripId;', 'const openedTripId = activeTripId;']], { by: ['B2a-12', '誤った書き方を実際の画面（メモ', '静的：編集の結線'] }],
  ['B2a-23 リマインダー：保存先を、最初に覚えた値（pin）に固定する（経路の引数が変わっても旧い保存先のまま）', REDIT, [['const openedTripId = settledPin.tripId;', 'const openedTripId = pin.tripId;']], { by: ['B2a-12', '誤った書き方を実際の画面（メモ'] }],
  ['B2a-24 リマインダー：固定を今の経路の引数に合わせない', REDIT, [['const settledPin = settleOpenedPin(pin, activeTripId, route);', 'const settledPin = pin;']], { by: ['B2a-12', '誤った書き方を実際の画面（メモ'] }],
  ['B2a-25 リマインダー：戻り先から経路の旅行を外す', REDIT, [["useApplyFlow({ fallback: { pathname: '/proplus/reminders', params: routeTripParams(route) } })", "useApplyFlow({ fallback: '/proplus/reminders' })"]], { by: ['B2a-12', '静的：編集の結線', '正しい書き方は止めない'] }],
  ['B2a-26 リマインダー：戻り先の旅行を使用中の旅行にする', REDIT, [["params: routeTripParams(route) } })", "params: { tripId: String(activeTripId) } } })"]], { by: ['B2a-12', '静的：編集の結線', '正しい書き方は止めない'] }],
  ['B2a-27 リマインダー：旅行の行の読み込みを状態の決めへ渡さない', REDIT, [['tripId: openedTripId, openedGate: opened.gate, reminderId: id ?? null', 'tripId: openedTripId, reminderId: id ?? null']], { by: ['B2a-12'] }],
  ['B2a-28 リマインダー：見つからない旅行の案内を別の文にする', REDIT, [["<Notice tone=\"danger\">{t('proplus.openedTrip.notFound')}</Notice>", "<Notice tone=\"danger\">{t('proplus.openedTrip.other')}</Notice>"]], { by: ['B2a-12'] }],
  ['B2a-29 リマインダー：フォームの key から経路の引数の鍵を外す（未保存の下書きを別の旅行へ持ち越す）', REDIT, [["key={`${id ?? 'new'}:${settledPin.key}`}", "key={id ?? 'new'}"]], { by: ['B2a-12', '誤った書き方を実際の画面（メモ'] }],
  ['B2a-30 リマインダー：終了の案内を逆にする（終了していない旅行に出す）', REDIT, [["{tripEnded && <Notice>{t('proplus.reminders.edit.tripEnded')}</Notice>}", "{!tripEnded && <Notice>{t('proplus.reminders.edit.tripEnded')}</Notice>}"]], { by: ['B2a-12'] }],
  ['B2a-31 リマインダー：終了の案内を使用中の旅行で決める（開いている旅行でなく）', REDIT, [['reminderTripEnded({ formTripId: tripId, names })', 'reminderTripEnded({ formTripId: activeTrip?.id ?? 0, names })']], { by: ['B2a-12'] }],
  ['B2a-32 リマインダー：終了の案内を画面で作る（core の関数を通さない）', REDIT, [['reminderTripEnded({ formTripId: tripId, names })', 'names.trips.some((x) => x.id === tripId && x.ended)']], { by: ['B2a-12'] }],
  ['B2a-33 リマインダー：保存の時の旅行の確かめを使用中の旅行にする', REDIT, [["requireTripId: mode === 'create' ? tripId : null", "requireTripId: mode === 'create' ? (activeTrip?.id ?? null) : null"]], { by: ['B2a-12', '静的：編集の結線'] }],
  ['B2a-34 リマインダー：経路の案内を編集の画面にも出す', REDIT, [["const openedBanner = mode === 'create' ? openedTripBannerMessage(banner) : null;", 'const openedBanner = openedTripBannerMessage(banner);']], { by: ['B2a-12'] }],

  // ── リストの追加・編集の画面 ──
  ['B2a-35 リスト：保存先を使用中の旅行にする', LEDIT, [['const openedTripId = settledPin.tripId;', 'const openedTripId = activeTripId;']], { by: ['B2a-13', '誤った書き方を実際の画面（メモ', '静的：リストの画面は状態'] }],
  ['B2a-36 リスト：戻り先へ経路の旅行（route）を渡さない', LEDIT, [['items: data.listItems, route })', 'items: data.listItems })']], { by: ['B2a-13', '正しい書き方は止めない', '誤った書き方を実際の画面（メモ'] }],
  ['B2a-37 リスト：戻り先へ使用中の旅行を渡す', LEDIT, [['items: data.listItems, route })', 'items: data.listItems, route: { kind: \'id\', id: activeTripId ?? 0 } })']], { by: ['B2a-13', '正しい書き方は止めない'] }],
  ['B2a-38 リスト：日常の買い物にも経路の案内を出す', LEDIT, [["mode === 'create' && tripId !== null ? openedTripBannerMessage(banner) : null", "mode === 'create' ? openedTripBannerMessage(banner) : null"]], { by: ['B2a-13'] }],
  ['B2a-39 リスト：旅行の行の読み込みを状態の決めへ渡さない', LEDIT, [['tripId: openedTripId, openedGate: opened.gate,', 'tripId: openedTripId,']], { by: ['B2a-13'] }],
  ['B2a-40 リスト：経路の引数を読まない（引数なしと同じ）', LEDIT, [['const route = parseRouteTripId(tripParam);', 'const route = parseRouteTripId(undefined);']], { by: ['B2a-13', '静的：リストの画面は状態'] }],
  ['B2a-41 リスト：フォームの key から経路の引数の鍵を外す', LEDIT, [["key={`${id ?? 'new'}:${settledPin.key}`}", "key={id ?? 'new'}"]], { by: ['B2a-13', '誤った書き方を実際の画面（メモ'] }],
  ['B2a-42 リスト：見つからない旅行の案内を別の文にする', LEDIT, [["<Notice tone=\"danger\">{t('proplus.openedTrip.notFound')}</Notice>", "<Notice tone=\"danger\">{t('proplus.openedTrip.other')}</Notice>"]], { by: ['B2a-13'] }],

  // ── 添付の追加・詳細の画面 ──
  ['B2a-43 添付の追加：URL の保存の時の旅行の確かめを使用中の旅行にする', AADD, [['{ leaveOnSuccess: true, requireTripId: tripId });', '{ leaveOnSuccess: true, requireTripId: useTripStore.getState().activeTrip?.id ?? null });']], { by: ['B2a-14'] }],
  ['B2a-44 添付の追加：画像の追加へ使用中の旅行を渡す', AADD, [['imageAdd.add({ tripId, owner, title: draft.title })', 'imageAdd.add({ tripId: useTripStore.getState().activeTrip?.id ?? tripId, owner, title: draft.title })']], { by: ['B2a-14'] }],
  ['B2a-45 添付の追加：画像の追加の戻り先から経路の旅行を外す', AADD, [["useAttachmentImageAdd({ fallback: { pathname: '/proplus/attachments', params: ownerFallbackParams(route, ownerRoute) } })", "useAttachmentImageAdd({ fallback: '/proplus/attachments' })"]], { by: ['B2a-14', '正しい書き方は止めない', 'W-17：添付の画面の規則は空振りしていない'] }],
  ['B2a-46 添付の追加：URL の追加の戻り先から経路の旅行を外す', AADD, [["const flow = useApplyFlow({ fallback: { pathname: '/proplus/attachments', params: ownerFallbackParams(route, ownerRoute) } });", "const flow = useApplyFlow({ fallback: '/proplus/attachments' });"]], { by: ['B2a-14', '正しい書き方は止めない', 'W-17：添付の画面の規則は空振りしていない'] }],
  ['B2a-47 添付の追加：経路の引数を読まない（引数なしと同じ）', AADD, [['const route = parseRouteTripId(tripParam);', 'const route = parseRouteTripId(undefined);']], { by: ['B2a-14'] }],
  ['B2a-48 添付の追加：旅行の行の読み込みを状態の決めへ渡さない', AADD, [['tripId: openedTripId, openedGate: opened.gate, attachmentId: null', 'tripId: openedTripId, attachmentId: null']], { by: ['B2a-14', 'W-17：添付の画面の規則は空振りしていない'] }],
  ['B2a-49 添付の追加：フォームへ状態の決めが返した旅行でなく使用中の旅行を渡す', AADD, [['tripId={state.tripId} owner={state.owner}', 'tripId={activeTripId} owner={state.owner}']], { by: ['B2a-14', 'W-17：添付の画面の規則は空振りしていない'] }],
  ['B2a-50 添付の追加：フォームの key から経路の引数の鍵を外す', AADD, [["key={`${mode ?? 'image'}:${attachmentOwnerKey(state.owner)}:${settledPin.key}`}", "key={`${mode ?? 'image'}:${attachmentOwnerKey(state.owner)}`}"]], { by: ['B2a-14', 'W-17：添付の画面の規則は空振りしていない'] }],
  ['B2a-51 添付の追加：経路の案内を出さない', AADD, [['        {openedBanner !== null && <Notice>{t(openedBanner.key, openedBanner.params)}</Notice>}\n', '']], { by: ['B2a-14'] }],
  ['B2a-52 添付の詳細：削除の後の戻り先から経路の旅行を外す', ADET, [["useApplyFlow({ fallback: { pathname: '/proplus/attachments', params: routeTripParams(route) } })", "useApplyFlow({ fallback: '/proplus/attachments' })"]], { by: ['B2a-15', '正しい書き方は止めない', 'W-17：添付の画面の規則は空振りしていない'] }],
  ['B2a-53 添付の詳細：削除の後の戻り先を使用中の旅行にする', ADET, [["params: routeTripParams(route) } })", "params: { tripId: String(activeTripId) } } })"]], { by: ['B2a-15', '正しい書き方は止めない', 'W-17：添付の画面の規則は空振りしていない'] }],
  ['B2a-54 添付の詳細：経路の引数を読まない（引数なしと同じ）', ADET, [['const route = parseRouteTripId(tripParam);', 'const route = parseRouteTripId(undefined);']], { by: ['B2a-15'] }],
  ['B2a-55 添付の詳細：部品の key から経路の引数の鍵を外す', ADET, [['key={`${state.attachment.id}:${settledPin.key}`}', 'key={state.attachment.id}']], { by: ['B2a-15', 'W-17：添付の画面の規則は空振りしていない'] }],
  ['B2a-56 添付の詳細：旅行の行を読んで見つからない旅行で止める（詳細は添付自身の旅行で開く）', ADET, [["import { initialOpenedPin, parseRouteTripId, routeTripParams, settleOpenedPin, type OpenedPin } from '@/lib/proplus/opened-trip-core';", "import { initialOpenedPin, parseRouteTripId, routeTripParams, settleOpenedPin, type OpenedPin } from '@/lib/proplus/opened-trip-core';\nimport { useOpenedTrip } from '@/hooks/use-opened-trip';"], ['  const route = parseRouteTripId(tripParam);\n', '  const route = parseRouteTripId(tripParam);\n  const loadedTrip = useOpenedTrip(route);\n']], { by: ['B2a-15'] }],
  ['B2a-57 画像の追加の hook：保存の時の旅行の確かめを外す（開いている旅行が保存の時にあるか見ない）', IMGHOOK, [['{ leaveOnSuccess: true, requireTripId: req.tripId },', '{ leaveOnSuccess: true, requireTripId: null },']], { by: ['hook の固定：結ぶだけの hook', 'B2a-14'] }],

  // ── 静的な規則そのもの（空振りしていないか） ──
  ['B2a-60 tripPin：戻り先の確かめを `useApplyFlow` だけに限る（画像の追加の戻り先が見張られない）', STATIC, [["for (const hook of ['useApplyFlow', 'useAttachmentImageAdd', 'useAttachmentDocumentAdd']) {", "for (const hook of ['useApplyFlow']) {"]], { by: ['W-17：添付の画面の規則は空振りしていない'] }],
  ['B2a-61 tripPin：戻り先の確かめを、`listEditFallback({ …, route })` の形だけにする（`{ pathname, params }` の形を認めない）', STATIC, [["(?:\\{\\s*pathname\\s*:\\s*'[^']+'\\s*,\\s*params\\s*:\\s*routeTripParams\\(\\s*route\\s*\\)\\s*,?\\s*\\}|listEditFallback\\(", "(?:listEditFallback\\("]], { by: ['正しい書き方は止めない'] }],
  ['B2a-62 tripPin：戻り先の確かめを、`route` を渡す条件なしにする（`listEditFallback({ … })` の route が無くても通る）', STATIC, [["listEditFallback\\(\\s*\\{(?:[^{}]*,)?\\s*route\\s*(?:,[^{}]*)?\\}\\s*\\)", "listEditFallback\\(\\s*\\{[^{}]*\\}\\s*\\)"]], { by: ['誤った書き方を実際の画面（メモ'] }],
  ['B2a-63 リマインダー：終了の案内を追加の時だけにする（D7：編集にも出す。経路の無い利用で、終了した旅行のリマインダーを id で開いた時の案内が消える）', REDIT, [["{tripEnded && <Notice>{t('proplus.reminders.edit.tripEnded')}</Notice>}", "{tripEnded && mode === 'create' && <Notice>{t('proplus.reminders.edit.tripEnded')}</Notice>}"]], { by: ['B2a-16'] }],
  ['B2a-64 許可リスト：リマインダーの編集を、経路で旅行を開く画面の表から外す', STATIC, [["  'src/app/proplus/reminders-edit.tsx',\n  'src/app/proplus/lists-edit.tsx',\n  'src/app/proplus/attachments-add.tsx',", "  'src/app/proplus/lists-edit.tsx',\n  'src/app/proplus/attachments-add.tsx',"]], { by: ['B1-S4'] }],
  ['B2a-65 許可リスト：リストの編集が使用中の旅行の store の書き込み（setActiveTrip）を取り出せる', STATIC, [["    '@/lib/proplus/opened-trip-core': ['initialOpenedPin', 'openedTripBannerMessage', 'openedTripView', 'parseRouteTripId', 'settleOpenedPin', 'OpenedPin', 'OpenedTripBanner'],\n    '@/lib/proplus/proplus-v2-core': ['ListKind', 'PackingPhase'],\n    '@/stores/trip-store': ['useTripStore'],", "    '@/lib/proplus/opened-trip-core': ['initialOpenedPin', 'openedTripBannerMessage', 'openedTripView', 'parseRouteTripId', 'settleOpenedPin', 'OpenedPin', 'OpenedTripBanner'],\n    '@/lib/proplus/proplus-v2-core': ['ListKind', 'PackingPhase'],\n    '@/stores/trip-store': ['useTripStore', 'setActiveTrip'],"]], { by: ['B1-S4'] }],

  // ── 辞書（終了した旅行のリマインダーの案内） ──
  ['B2a-70 ja：終了の案内から「鳴りません」を外す（終了しているとだけ言う）', JA, [["'proplus.reminders.edit.tripEnded': 'この旅行は終了しているので、リマインダーは鳴りません。',", "'proplus.reminders.edit.tripEnded': 'この旅行は終了しています。',"]], { by: ['B2a-11'], dict: true }],
  ['B2a-71 en：終了の案内へ差し込みの欄（{name}）を足す（画面は何も渡さないので、生の欄が出る）', EN, [["'proplus.reminders.edit.tripEnded': 'This trip has ended, so its reminders do not sound.',", "'proplus.reminders.edit.tripEnded': 'The trip {name} has ended, so its reminders do not sound.',"]], { by: ['B2a-11'], dict: true }],
  ['B2a-72 zh-Hans：終了の案内の項目を消す（13 言語がそろわない）', 'src/i18n/dict/zh-Hans.ts', [["  'proplus.reminders.edit.tripEnded': '", "  'proplus.reminders.edit.tripEndedX': '"]], { by: ['B2a-11'], dict: true }],

  // ══ B2b：予定の編集（event-edit）・場所の編集（place-edit）に、経路の旅行を通す ══
  // 画面を描く試験はこの repo に無い。画面の中の式は、静的な形の検査（B2b-15〜17・既存の画面の結線の試験・proplus-screens-static の規則）が止める。核は、実行して確かめる試験（B2b-1〜14・18）が止める
  // 等価で入れなかった物：`eventFormTrip` の `args.loaded.status === 'ready' ? args.loaded.trip : null` の `args.loaded.trip` への置き換え（`failed`・`idle`・`loading` の `trip` は常に null で結果が同じ）
  ["B2b-01 予定の追加：旅行の行を読んでいる間（loading）を待たない", ECORE, [["    if (i.openedGate === 'loading') return { kind: 'loading' };\n    if (i.openedGate === 'missing') return { kind: 'tripNotFound' };\n    if (i.tripId === null) return { kind: 'noTrip' };", "    if (i.openedGate === 'missing') return { kind: 'tripNotFound' };\n    if (i.tripId === null) return { kind: 'noTrip' };"]], { by: ["B2b-1"] }],
  ["B2b-02 予定の追加：見つからない旅行（missing）を状態にしない（使用中の旅行・旅行なしへ落ちる）", ECORE, [["    if (i.openedGate === 'loading') return { kind: 'loading' };\n    if (i.openedGate === 'missing') return { kind: 'tripNotFound' };\n    if (i.tripId === null) return { kind: 'noTrip' };", "    if (i.openedGate === 'loading') return { kind: 'loading' };\n    if (i.tripId === null) return { kind: 'noTrip' };"]], { by: ["B2b-1"] }],
  ["B2b-03 予定の追加：旅行の確かめ（noTrip）を見つからないより先にする", ECORE, [["    if (i.openedGate === 'loading') return { kind: 'loading' };\n    if (i.openedGate === 'missing') return { kind: 'tripNotFound' };\n    if (i.tripId === null) return { kind: 'noTrip' };", "    if (i.tripId === null) return { kind: 'noTrip' };\n    if (i.openedGate === 'loading') return { kind: 'loading' };\n    if (i.openedGate === 'missing') return { kind: 'tripNotFound' };"]], { by: ["B2b-1"] }],
  ["B2b-04 予定の追加：旅行の確かめを、見るだけの利用者の案内（denied）より先にする", ECORE, [["    if (!gate.canWrite) return { kind: 'denied' };\n    if (gate.notice !== null) return { kind: 'writeBlocked', notice: gate.notice };\n", "    if (i.openedGate === 'missing') return { kind: 'tripNotFound' };\n    if (!gate.canWrite) return { kind: 'denied' };\n    if (gate.notice !== null) return { kind: 'writeBlocked', notice: gate.notice };\n"]], { by: ["B2b-1"] }],
  ["B2b-05 予定の追加：旅行の確かめを、保存の結果が分からない間の案内（writeBlocked）より先にする", ECORE, [["    if (!gate.canWrite) return { kind: 'denied' };\n    if (gate.notice !== null) return { kind: 'writeBlocked', notice: gate.notice };\n", "    if (!gate.canWrite) return { kind: 'denied' };\n    if (i.openedGate === 'missing') return { kind: 'tripNotFound' };\n    if (gate.notice !== null) return { kind: 'writeBlocked', notice: gate.notice };\n"]], { by: ["B2b-1"] }],
  ["B2b-06 予定の追加：読み込み中と見つからないを取り違える", ECORE, [["    if (i.openedGate === 'loading') return { kind: 'loading' };\n    if (i.openedGate === 'missing') return { kind: 'tripNotFound' };\n    if (i.tripId === null) return { kind: 'noTrip' };", "    if (i.openedGate === 'loading') return { kind: 'tripNotFound' };\n    if (i.openedGate === 'missing') return { kind: 'loading' };\n    if (i.tripId === null) return { kind: 'noTrip' };"]], { by: ["B2b-1"] }],
  ["B2b-07 予定の編集：旅行の行の確かめを編集（id で開く）にも効かせる（見つからない旅行の予定が開けない）", ECORE, [["  const cur = i.events.find((e) => e.id === i.eventId && (isLive(e) || i.deleting));\n  if (!cur) return { kind: 'notFound' };", "  if (i.openedGate === 'missing') return { kind: 'tripNotFound' };\n  const cur = i.events.find((e) => e.id === i.eventId && (isLive(e) || i.deleting));\n  if (!cur) return { kind: 'notFound' };"]], { by: ["B2b-2"] }],
  ["B2b-08 フォームの旅行の行：使用中の旅行の行の近道を外す（経路が使用中を指す時に行を待つ・行が無い）", ECORE, [["  if (args.activeTrip !== null && args.activeTrip.id === args.formTripId) return args.activeTrip;\n", ""]], { by: ["B2b-5", "B2b-8"] }],
  ["B2b-09 フォームの旅行の行：使用中の旅行の行を、旅行が違っても返す（別の旅行の期間で警告を出す）", ECORE, [["if (args.activeTrip !== null && args.activeTrip.id === args.formTripId) return args.activeTrip;", "if (args.activeTrip !== null) return args.activeTrip;"]], { by: ["B2b-5"] }],
  ["B2b-10 フォームの旅行の行：読んだ経路の旅行の行を使わない（終了した旅行の期間・既定の日が出ない）", ECORE, [["for (const load of [args.loaded, args.also ?? OPENED_TRIP_IDLE]) {", "for (const load of [OPENED_TRIP_IDLE, args.also ?? OPENED_TRIP_IDLE]) {"]], { by: ["B2b-5", "B2b-6"] }],
  ["B2b-11 フォームの旅行の行：読んだ行の id の確かめを外す（別の旅行の行を使う）", ECORE, [["if (row !== null && row.id === args.formTripId) return", "if (row !== null) return"]], { by: ["B2b-5", "B2b-19"] }],
  ["B2b-12 フォームの旅行の行：開始日と終了日を取り違える", ECORE, [["{ id: row.id, started_at: row.started_at, ended_at: row.ended_at }", "{ id: row.id, started_at: row.ended_at, ended_at: row.started_at }"]], { by: ["B2b-5", "B2b-6"] }],
  ["B2b-13 新しい予定の既定の日：フォームの旅行の開始日を使わない（今日になる）", ECORE, [["initialDate ?? args.formTrip?.started_at?.slice(0, 10) ?? args.today", "initialDate ?? args.today"]], { by: ["B2b-6", "B2b-8", "フォームの初期値：昔の式と"] }],
  ["B2b-14 新しい予定の既定の日：フォームの旅行の終了日を使う", ECORE, [["args.formTrip?.started_at?.slice(0, 10) ?? args.today", "args.formTrip?.ended_at?.slice(0, 10) ?? args.today"]], { by: ["B2b-6", "B2b-8", "フォームの初期値：昔の式と"] }],
  ["B2b-15 新しい予定のタイムゾーン：その旅行の最後の予定を使わず、常に端末にする（D9）", ECORE, [["tz: cur?.tz ?? args.lastTz ?? args.deviceTz", "tz: cur?.tz ?? args.deviceTz"]], { by: ["B2b-6", "フォームの初期値：昔の式と"] }],
  ["B2b-16 最後の予定のタイムゾーン：旅行で絞らない（別の旅行の最後の予定になる）", ECORE, [["events.filter((e) => e.tripId === tripId && isLive(e)).at(-1)?.tz", "events.filter((e) => isLive(e)).at(-1)?.tz"]], { by: ["B2b-6"] }],
  ["B2b-17 最後の予定のタイムゾーン：消した予定も数える", ECORE, [["events.filter((e) => e.tripId === tripId && isLive(e))", "events.filter((e) => e.tripId === tripId)"]], { by: ["B2b-6"] }],
  ["B2b-18 旅行の期間：行の旅行が予定の旅行と同じかの確かめを外す（別の旅行の期間を返す）", ECORE, [["  return trip && trip.id === args.formTripId\n    ? {", "  return trip\n    ? {"]], { by: ["B2b-7", "B2b-8"] }],
  ["B2b-19 場所の追加：旅行の行を読んでいる間（loading）を待たない", PCORE, [["    if (i.openedGate === 'loading') return { kind: 'loading' };\n    if (i.openedGate === 'missing') return { kind: 'tripNotFound' };\n    return { kind: 'form', mode: 'create', tripId: i.tripId, editable: true, notice: null };", "    if (i.openedGate === 'missing') return { kind: 'tripNotFound' };\n    return { kind: 'form', mode: 'create', tripId: i.tripId, editable: true, notice: null };"]], { by: ["B2b-3"] }],
  ["B2b-20 場所の追加：見つからない旅行（missing）を状態にしない（旅行なしの場所が黙って作られる）", PCORE, [["    if (i.openedGate === 'loading') return { kind: 'loading' };\n    if (i.openedGate === 'missing') return { kind: 'tripNotFound' };\n    return { kind: 'form', mode: 'create', tripId: i.tripId, editable: true, notice: null };", "    if (i.openedGate === 'loading') return { kind: 'loading' };\n    return { kind: 'form', mode: 'create', tripId: i.tripId, editable: true, notice: null };"]], { by: ["B2b-3", "B2b-11", "B2b-13"] }],
  ["B2b-21 場所の追加：旅行の確かめを、保存の結果が分からない間の案内（writeBlocked）より先にする", PCORE, [["    if (!gate.canWrite) return { kind: 'denied' };\n    if (gate.notice !== null) return { kind: 'writeBlocked', notice: gate.notice };\n", "    if (!gate.canWrite) return { kind: 'denied' };\n    if (i.openedGate === 'missing') return { kind: 'tripNotFound' };\n    if (gate.notice !== null) return { kind: 'writeBlocked', notice: gate.notice };\n"]], { by: ["B2b-3"] }],
  ["B2b-22 場所の追加：追加の旅行を、固定した旅行でなく旅行なし（null）にする", PCORE, [["return { kind: 'form', mode: 'create', tripId: i.tripId, editable: true, notice: null };", "return { kind: 'form', mode: 'create', tripId: null, editable: true, notice: null };"]], { by: ["B2b-3", "B2b-11"] }],
  ["B2b-23 場所の編集：旅行の行の確かめを編集（id で開く）にも効かせる（見つからない旅行の場所が開けない）", PCORE, [["  const cur = i.places.find((p) => p.id === i.placeId && (isLive(p) || i.deleting));\n  if (!cur) return { kind: 'notFound' };", "  if (i.openedGate === 'missing') return { kind: 'tripNotFound' };\n  const cur = i.places.find((p) => p.id === i.placeId && (isLive(p) || i.deleting));\n  if (!cur) return { kind: 'notFound' };"]], { by: ["B2b-4"] }],
  ["B2b-24 場所の入口：既存の場所の入口でも旅行の引数を読む", PCORE, [["tripParam: isNew ? params.tripId ?? undefined : undefined,", "tripParam: params.tripId ?? undefined,"]], { by: ["B2b-10", "B2b-12", "入口の引数：新しい場所だけ座標"] }],
  ["B2b-25 場所の入口：旅行の引数を読まない（記録の詳細から来ても、その記録の旅行へ追加しない）", PCORE, [["tripParam: isNew ? params.tripId ?? undefined : undefined,", "tripParam: undefined,"]], { by: ["B2b-10", "B2b-11", "入口の引数：新しい場所だけ座標"] }],
  ["B2b-26 地図の導線：使用中の旅行の場所を選ぶ（開いている旅行でなく）", NAVCORE, [["const p = parsePlaceParam(placeId, places, tripId);", "const p = parsePlaceParam(placeId, places, activeTripId);"]], { by: ["B2b-9"] }],
  ["B2b-27 地図の導線：開いている旅行が違っても tripId を足さない（地図が使用中の旅行の場所を探す）", NAVCORE, [["tripId !== activeTripId && tripId !== null", "false"]], { by: ["B2b-9"] }],
  ["B2b-28 地図の導線：使用中の旅行と同じでも tripId を足す（今までの行き先が変わる）", NAVCORE, [["tripId !== activeTripId && tripId !== null", "tripId !== null"]], { by: ["B2b-9"] }],
  ["B2b-29 地図の導線：tripId を文字にしない", NAVCORE, [["? { pathname: MAP_PATHNAME, params: { place: p.id, tripId: String(tripId) } }", "? { pathname: MAP_PATHNAME, params: { place: p.id, tripId: tripId as unknown as string } }"]], { by: ["B2b-9"] }],
  ["B2b-30 地図の導線：使用中の旅行を省いた呼び方の既定を null にする（今までの呼び出しに tripId が付く）", NAVCORE, [["tripId: number | null, activeTripId: number | null = tripId): MapHref | null {", "tripId: number | null, activeTripId: number | null = null): MapHref | null {"]], { by: ["B2b-9"] }],
  ["B2b-31 開く旅行の行（native）：開始日を落とす", CORE, [["return { ...tripNameRowOfDb(r), started_at: tripDateOrNull(r.started_at), ended_at: tripDateOrNull(r.ended_at), ...tripColorField(r.color) };", "return { ...tripNameRowOfDb(r), started_at: null, ended_at: tripDateOrNull(r.ended_at), ...tripColorField(r.color) };"]], { by: ["B2b-18"] }],
  ["B2b-32 開く旅行の行（native）：開始日と終了日を取り違える", CORE, [["started_at: tripDateOrNull(r.started_at), ended_at: tripDateOrNull(r.ended_at), ...tripColorField(r.color) };", "started_at: tripDateOrNull(r.ended_at), ended_at: tripDateOrNull(r.started_at), ...tripColorField(r.color) };"]], { by: ["B2b-18"] }],
  ["B2b-33 開く旅行の行：文字でない日付も通す", CORE, [["  return typeof v === 'string' ? v : null;", "  return (v ?? null) as string | null;"]], { by: ["B0-10", "B2b-18"] }],
  ["B2b-34 開く旅行の行（Web）：開始日と終了日を取り違える", CORE, [["started_at: tripDateOrNull(row.started_at), ended_at: tripDateOrNull(row.ended_at), ...tripColorField(row.color) },", "started_at: tripDateOrNull(row.ended_at), ended_at: tripDateOrNull(row.started_at), ...tripColorField(row.color) },"]], { by: ["B0-10", "B2b-18"] }],
  ["B2b-35 hook：行を核の関数でなく hook の中で組む（日付を落とす）", HNAT, [["trip: row ? openedTripRowOfDb(row) : null", "trip: row ? { id: row.id, name: row.name, ended: false, started_at: null, ended_at: null } : null"]], { by: ["B2b-18", "hook の固定：結ぶだけの hook"] }],
  ["B2b-36 予定の画面：経路の引数を読まない（引数なしと同じ）", EEDIT, [["const route = parseRouteTripId(tripParam);", "const route = parseRouteTripId(undefined);"]], { by: ["B2b-15"] }],
  ["B2b-37 予定の画面：保存先を使用中の旅行にする", EEDIT, [["const openedTripId = settledPin.tripId;", "const openedTripId = activeTripId;"]], { by: ["B2b-15", "B2b-17", "誤った書き方を実際の画面（メモ"] }],
  ["B2b-38 予定の画面：旅行の行の読み込みを状態の決めへ渡さない", EEDIT, [["tripId: openedTripId, openedGate: opened.gate, eventId: id ?? null", "tripId: openedTripId, eventId: id ?? null"]], { by: ["B2b-15"] }],
  ["B2b-39 予定の画面：既定の日・タイムゾーンの元の行を、フォームの旅行でなく使用中の旅行の行にする", EEDIT, [["dateParam, formTrip, lastTz:", "dateParam, formTrip: activeTrip, lastTz:"]], { by: ["B2b-15"] }],
  ["B2b-40 予定の画面：フォームの旅行の行を読んだ行から作らない", EEDIT, [["const formTrip = eventFormTrip({ formTripId: tripId, activeTrip, loaded: openedLoad, also: formTripLoad });", "const formTrip = eventFormTrip({ formTripId: tripId, activeTrip, loaded: { status: 'idle', trip: null }, also: formTripLoad });"]], { by: ["B2b-15"] }],
  ["B2b-41 予定の画面：期間の外の警告の元の行を、フォームの旅行でなく使用中の旅行の行にする", EEDIT, [["eventTripRange({ formTripId: tripId, activeTrip: formTrip })", "eventTripRange({ formTripId: tripId, activeTrip })"]], { by: ["B2b-15"] }],
  ["B2b-42 予定の画面：地図の導線を使用中の旅行の場所にする", EEDIT, [["placeMapHref(draft.placeId, data.places, tripId, activeTripId)", "placeMapHref(draft.placeId, data.places, activeTripId)"]], { by: ["B2b-15", "router.push：引数は固定の文字"] }],
  ["B2b-43 予定の画面：地図の導線に使用中の旅行を渡さない（フォームの旅行が違っても tripId が付かない）", EEDIT, [["placeMapHref(draft.placeId, data.places, tripId, activeTripId)", "placeMapHref(draft.placeId, data.places, tripId, tripId)"]], { by: ["B2b-15", "router.push：引数は固定の文字"] }],
  ["B2b-44 予定の画面：経路の案内を編集にも出す", EEDIT, [["const openedBanner = mode === 'create' ? openedTripBannerMessage(banner) : null;", "const openedBanner = openedTripBannerMessage(banner);"]], { by: ["B2b-15"] }],
  ["B2b-45 予定の画面：他の旅行の案内を経路の案内と二重に出す", EEDIT, [["{otherTrip !== null && openedBanner === null && (", "{otherTrip !== null && ("]], { by: ["B2b-15"] }],
  ["B2b-46 予定の画面：見つからない旅行の案内を別の文にする", EEDIT, [["<Notice tone=\"danger\">{t('proplus.openedTrip.notFound')}</Notice>", "<Notice tone=\"danger\">{t('proplus.openedTrip.other')}</Notice>"]], { by: ["B2b-15"] }],
  ["B2b-47 予定の画面：戻り先から経路の旅行を外す", EEDIT, [["useApplyFlow({ fallback: { pathname: '/proplus/schedule', params: routeTripParams(route) } })", "useApplyFlow({ fallback: '/proplus/schedule' })"]], { by: ["B2b-15", "静的：予定の画面は流れの型に乗る", "戻り先（検品 E17）"] }],
  ["B2b-48 予定の画面：戻り先の旅行を使用中の旅行にする", EEDIT, [["params: routeTripParams(route) } })", "params: { tripId: String(activeTripId) } } })"]], { by: ["B2b-15", "静的：予定の画面は流れの型に乗る", "戻り先（検品 E17）"] }],
  ["B2b-49 予定の画面：フォームの key から経路の引数の鍵を外す", EEDIT, [["key={`${id ?? 'new'}:${settledPin.key}`}", "key={id ?? 'new'}"]], { by: ["B2b-15", "B2b-17", "誤った書き方を実際の画面（メモ"] }],
  ["B2b-50 予定の画面：保存の時の旅行の確かめを使用中の旅行にする", EEDIT, [["flow.run(buildSaveEventOp({ eventId, tripId, draft, tripRange }), { leaveOnSuccess: true, requireTripId: mode === 'create' ? tripId : null });", "flow.run(buildSaveEventOp({ eventId, tripId, draft, tripRange }), { leaveOnSuccess: true, requireTripId: mode === 'create' ? (useTripStore.getState().activeTrip?.id ?? null) : null });"]], { by: ["B2b-15"] }],
  ["B2b-51 予定の画面：フォームへ使用中の旅行を渡す", EEDIT, [["tripId={state.tripId}", "tripId={activeTripId}"]], { by: ["B2b-15", "B2b-17", "誤った書き方を実際の画面（メモ"] }],
  ["B2b-52 場所の画面：入口の旅行の引数を読まない（記録の詳細から来ても、その記録の旅行へ追加しない）", PEDIT, [["const tripParam = entry.tripParam;", "const tripParam = undefined;"]], { by: ["B2b-16"] }],
  ["B2b-53 場所の画面：保存先を使用中の旅行にする", PEDIT, [["const openedTripId = settledPin.tripId;", "const openedTripId = activeTripId;"]], { by: ["B2b-16", "B2b-17", "誤った書き方を実際の画面（メモ"] }],
  ["B2b-54 場所の画面：旅行の行の読み込みを状態の決めへ渡さない（見つからない旅行で旅行なしの場所が作れる）", PEDIT, [["tripId: openedTripId, openedGate: opened.gate, placeId: entry.id", "tripId: openedTripId, placeId: entry.id"]], { by: ["B2b-16"] }],
  ["B2b-55 場所の画面：戻り先から経路の旅行を外す", PEDIT, [["useApplyFlow({ fallback: { pathname: '/proplus/map', params: routeTripParams(route) } })", "useApplyFlow({ fallback: '/proplus/map' })"]], { by: ["B2b-16", "B2b-17", "静的：場所の画面は流れの型に乗る", "戻り先（検品 P9）"] }],
  ["B2b-56 場所の画面：フォームの key から経路の引数の鍵を外す", PEDIT, [["key={`${entry.id ?? 'new'}:${settledPin.key}`}", "key={entry.id ?? 'new'}"]], { by: ["B2b-16", "B2b-17", "誤った書き方を実際の画面（メモ"] }],
  ["B2b-57 場所の画面：経路の案内を編集にも出す", PEDIT, [["const openedBanner = mode === 'create' ? openedTripBannerMessage(banner) : null;", "const openedBanner = openedTripBannerMessage(banner);"]], { by: ["B2b-16"] }],
  ["B2b-58 場所の画面：見つからない旅行の案内を別の文にする", PEDIT, [["<Notice tone=\"danger\">{t('proplus.openedTrip.notFound')}</Notice>", "<Notice tone=\"danger\">{t('proplus.openedTrip.other')}</Notice>"]], { by: ["B2b-16"] }],
  ["B2b-59 場所の画面：保存の時の旅行の確かめを使用中の旅行にする", PEDIT, [["flow.run(buildSavePlaceOp({ placeId, tripId, draft, linkHistoryId }), { leaveOnSuccess: true, requireTripId: mode === 'create' ? tripId : null });", "flow.run(buildSavePlaceOp({ placeId, tripId, draft, linkHistoryId }), { leaveOnSuccess: true, requireTripId: mode === 'create' ? (useTripStore.getState().activeTrip?.id ?? null) : null });"]], { by: ["B2b-16"] }],
  ["B2b-60 場所の画面：旧い記録の旅行（linkTripId）の別の引数を持つ", PEDIT, [["const tripParam = entry.tripParam;", "const tripParam = entry.tripParam ?? String(entry.linkTripId);"]], { by: ["B2b-16"] }],
  // （B3b で、表に予定・地図の画面が place-edit の次に並んだので、find の終わりをその行にした）
  ["B2b-61 許可リスト：予定の編集を、経路で旅行を開く画面の表から外す", STATIC, [["  'src/app/proplus/attachments-detail.tsx',\n  'src/app/proplus/event-edit.tsx',\n  'src/app/proplus/place-edit.tsx',\n  'src/app/proplus/import.tsx',", "  'src/app/proplus/attachments-detail.tsx',\n  'src/app/proplus/place-edit.tsx',\n  'src/app/proplus/import.tsx',"]], { by: ["B1-S4"] }],
  ["B2b-62 許可リスト：場所の編集を、経路で旅行を開く画面の表から外す", STATIC, [["  'src/app/proplus/event-edit.tsx',\n  'src/app/proplus/place-edit.tsx',\n  'src/app/proplus/import.tsx',", "  'src/app/proplus/event-edit.tsx',\n  'src/app/proplus/import.tsx',"]], { by: ["B1-S4"] }],
  ["B2b-63 許可リスト：予定の編集が使用中の旅行の store の書き込み（setActiveTrip）を取り出せる", STATIC, [["    '@/lib/proplus/screen-flow-core': ['createTapGate', 'internalHref'],\n    '@/lib/proplus/trip-events-core': ['EVENT_KIND_KEYS', 'EVENT_KINDS'],\n    '@/stores/trip-store': ['useTripStore'],", "    '@/lib/proplus/screen-flow-core': ['createTapGate', 'internalHref'],\n    '@/lib/proplus/trip-events-core': ['EVENT_KIND_KEYS', 'EVENT_KINDS'],\n    '@/stores/trip-store': ['useTripStore', 'setActiveTrip'],"]], { by: ["B1-S4", "B2b-17"] }],
  ["B2b-64 許可リスト：場所の編集が使用中の旅行の store の書き込み（setActiveTrip）を取り出せる", STATIC, [["    '@/lib/proplus/screen-flow-core': ['createTapGate', 'internalHref'],\n    '@/stores/trip-store': ['useTripStore'],\n    '@/utils/format': ['formatHomeAmount'],", "    '@/lib/proplus/screen-flow-core': ['createTapGate', 'internalHref'],\n    '@/stores/trip-store': ['useTripStore', 'setActiveTrip'],\n    '@/utils/format': ['formatHomeAmount'],"]], { by: ["B1-S4", "B2b-17"] }],
  ["B2b-65 場所の入口：旅行の引数を数字だけ通し、形が違う値は「引数なし」と読む（旧い /^\\d+$/ の読み方へ戻る：形が違えば使用中の旅行・旅行なしへ落ちる。D11）", PCORE, [["tripParam: isNew ? params.tripId ?? undefined : undefined,", "tripParam: isNew && typeof params.tripId === 'string' && /^\\d+$/.test(params.tripId) ? params.tripId : undefined,"]], { by: ["B2b-13", "B2b-10", "入口の引数：新しい場所だけ座標"] }],
  ["B2b-66 予定の画面：経路の文字をテンプレート文字列で組む（`key` 以外のテンプレート文字列は許さない）", EEDIT, [["  const deviceTz = deviceTimeZone();\n", "  const deviceTz = deviceTimeZone();\n  const rawMapPath = `/proplus/map?place=${draft.placeId}`;\n"]], { by: ["router.push：引数は固定の文字"] }],

  // ══ B3a：リマインダー・添付・リストの一覧（reminders・attachments・lists）とリストを写す画面（lists-copy）に、経路の旅行を通す ══
  // 核（状態の決め・操作の出し分け・案内・追加の引数）：実行して確かめる B3a-1〜13 が止める。画面の結線：静的な B3a-14〜17・B3a-S1・S2 と既存の画面の結線の試験が止める

  // ── リマインダーの一覧の状態 ──
  ['B3a-01 リマインダーの一覧：見つからない旅行を状態にしない（noTrip や ready になる）', RCORE, [["  if (i.openedGate === 'missing') return { kind: 'tripNotFound' };\n  if (i.tripId === null) return { kind: 'noTrip', editable: canEditReminders(", "  if (i.tripId === null) return { kind: 'noTrip', editable: canEditReminders("]], { by: ['B3a-1', 'B3a-8'] }],
  ['B3a-02 リマインダーの一覧：旅行の行を読んでいる間を待たない', RCORE, [["  if (i.openedGate === 'loading') return { kind: 'loading' };\n  if (i.openedGate === 'missing') return { kind: 'tripNotFound' };\n  if (i.tripId === null) return { kind: 'noTrip', editable: canEditReminders(", "  if (i.openedGate === 'missing') return { kind: 'tripNotFound' };\n  if (i.tripId === null) return { kind: 'noTrip', editable: canEditReminders("]], { by: ['B3a-1', 'B3a-8'] }],
  ['B3a-03 リマインダーの一覧：旅行が無い案内（noTrip）を、見つからない旅行より先に決める（形が違う引数が noTrip になる）', RCORE, [["  if (i.openedGate === 'loading') return { kind: 'loading' };\n  if (i.openedGate === 'missing') return { kind: 'tripNotFound' };\n  if (i.tripId === null) return { kind: 'noTrip', editable: canEditReminders(i.access, i.loadStatus, i.deleteIncomplete, false) };", "  if (i.tripId === null) return { kind: 'noTrip', editable: canEditReminders(i.access, i.loadStatus, i.deleteIncomplete, false) };\n  if (i.openedGate === 'loading') return { kind: 'loading' };\n  if (i.openedGate === 'missing') return { kind: 'tripNotFound' };"]], { by: ['B3a-1', 'B3a-8'] }],
  // ── 添付の一覧の状態 ──
  ['B3a-04 添付の一覧：見つからない旅行を状態にしない', ACORE, [["  if (i.openedGate === 'missing') return { kind: 'tripNotFound' };\n  if (i.tripId === null) return { kind: 'noTrip', editable: canEditAttachments(", "  if (i.tripId === null) return { kind: 'noTrip', editable: canEditAttachments("]], { by: ['B3a-2', 'B3a-8'] }],
  ['B3a-05 添付の一覧：旅行の行を読んでいる間を待たない', ACORE, [["  if (i.openedGate === 'loading') return { kind: 'loading' };\n  if (i.openedGate === 'missing') return { kind: 'tripNotFound' };\n  if (i.tripId === null) return { kind: 'noTrip', editable: canEditAttachments(", "  if (i.openedGate === 'missing') return { kind: 'tripNotFound' };\n  if (i.tripId === null) return { kind: 'noTrip', editable: canEditAttachments("]], { by: ['B3a-2', 'B3a-8'] }],
  ['B3a-06 添付の一覧：権限・読み込みの状態（upsell など）より先に、見つからない旅行を返す', ACORE, [["  if (i.access === 'hidden') return { kind: 'hidden' };\n  if (i.loadStatus.status === 'loading') return { kind: 'loading' };", "  if (i.openedGate === 'missing') return { kind: 'tripNotFound' };\n  if (i.access === 'hidden') return { kind: 'hidden' };\n  if (i.loadStatus.status === 'loading') return { kind: 'loading' };"]], { by: ['B3a-2'] }],
  // ── リストの一覧の状態 ──
  ['B3a-07 リストの一覧：日常の買い物にも旅行の行の門を効かせる（日常の買い物が、旅行が見つからない時に開けなくなる）', LCORE, [["  if (scope !== 'daily') {\n    if (i.openedGate === 'loading') return { kind: 'loading' };", "  if (true) {\n    if (i.openedGate === 'loading') return { kind: 'loading' };"]], { by: ['B3a-3', 'B3a-9'] }],
  ['B3a-08 リストの一覧：見つからない旅行を状態にしない', LCORE, [["    if (i.openedGate === 'missing') return { kind: 'tripNotFound' };\n  }\n  const target = resolveListTrip(i.list, scope, i.tripId);", "  }\n  const target = resolveListTrip(i.list, scope, i.tripId);"]], { by: ['B3a-3', 'B3a-8'] }],
  ['B3a-09 リストの一覧：旅行の行を読んでいる間を待たない', LCORE, [["    if (i.openedGate === 'loading') return { kind: 'loading' };\n    if (i.openedGate === 'missing') return { kind: 'tripNotFound' };\n  }\n  const target = resolveListTrip(i.list, scope, i.tripId);", "    if (i.openedGate === 'missing') return { kind: 'tripNotFound' };\n  }\n  const target = resolveListTrip(i.list, scope, i.tripId);"]], { by: ['B3a-3', 'B3a-8'] }],
  ['B3a-10 リストの一覧：日常の買い物が経路の旅行を使う（scope=daily の旅行が tripId になる）', LCORE, [["  const target = resolveListTrip(i.list, scope, i.tripId);\n  if (target === null) return { kind: 'noTrip', editable: canEditLists(i.access, i.loadStatus, i.deleteIncomplete, false, i.list), list: i.list };", "  const target = { tripId: i.tripId };\n  if (target.tripId === null && scope !== 'daily') return { kind: 'noTrip', editable: canEditLists(i.access, i.loadStatus, i.deleteIncomplete, false, i.list), list: i.list };"]], { by: ['B3a-3', 'B3a-9'] }],
  ['B3a-11 リストの一覧：操作の出し分け（openedListActions）を通さない（終了した旅行でも写す・別の旅行でも記録として保存が出る）', LCORE, [["const actions = openedListActions(listActionsFor(i.list, editable), scope, i.openedBanner ?? OPENED_TRIP_NO_BANNER);", "const actions = listActionsFor(i.list, editable);"]], { by: ['B3a-3', 'B3a-9'] }],
  ['B3a-12 リストの一覧：案内の種類を無視する（経路で渡された案内を使わない）', LCORE, [["scope, i.openedBanner ?? OPENED_TRIP_NO_BANNER);", "scope, OPENED_TRIP_NO_BANNER);"]], { by: ['B3a-3', 'B3a-9'] }],
  // ── 操作の出し分け（openedListActions）・案内（listsOpenedBanner） ──
  ['B3a-13 操作の出し分け：日常の買い物にも効かせる（日常の買い物の記録として保存が、終了した旅行を開いた時に消える）', LCORE, [["  if (scope === 'daily') return actions;\n  return {\n    ...actions,", "  return {\n    ...actions,"]], { by: ['B3a-3', 'B3a-4', 'B3a-9'] }],
  ['B3a-14 操作の出し分け：終了した旅行でも「前の旅行から写す」を出す', LCORE, [["    copy: actions.copy && banner.kind !== 'ended',", "    copy: actions.copy,"]], { by: ['B3a-3', 'B3a-4'] }],
  ['B3a-15 操作の出し分け：使用中と違う（終了していない）旅行でも「前の旅行から写す」を消す（案内が none の時だけ出す）', LCORE, [["    copy: actions.copy && banner.kind !== 'ended',", "    copy: actions.copy && banner.kind === 'none',"]], { by: ['B3a-3', 'B3a-4'] }],
  ['B3a-16 操作の出し分け：終了した旅行でも「記録として保存」を出す（使用中の旅行へ記録が入る道）', LCORE, [["    handoff: actions.handoff && banner.kind !== 'ended' && banner.kind !== 'other',", "    handoff: actions.handoff && banner.kind !== 'other',"]], { by: ['B3a-3', 'B3a-4'] }],
  ['B3a-17 操作の出し分け：使用中と違う（終了していない）旅行でも「記録として保存」を出す', LCORE, [["    handoff: actions.handoff && banner.kind !== 'ended' && banner.kind !== 'other',", "    handoff: actions.handoff && banner.kind !== 'ended',"]], { by: ['B3a-3', 'B3a-4'] }],
  ['B3a-18 操作の出し分け：旅行ごとの買い物の「記録として保存」を常に消す', LCORE, [["    handoff: actions.handoff && banner.kind !== 'ended' && banner.kind !== 'other',", "    handoff: false,"]], { by: ['B3a-3', 'B3a-4', 'B3a-10'] }],
  ['B3a-19 案内：日常の買い物にも案内を出す', LCORE, [["  return scope === 'daily' ? OPENED_TRIP_NO_BANNER : banner;", "  return banner;"]], { by: ['B3a-5', 'B3a-9'] }],
  ['B3a-20 案内：旅行ごとのリストの案内も消す', LCORE, [["  return scope === 'daily' ? OPENED_TRIP_NO_BANNER : banner;", "  return OPENED_TRIP_NO_BANNER;"]], { by: ['B3a-5'] }],
  // ── 写す画面の状態（D6） ──
  ['B3a-21 写す画面：終了した旅行の確かめを外す（終了した旅行へ写すフォームが出る）', LCORE, [["  if (i.openedBanner?.kind === 'ended') return { kind: 'ended' };\n", ""]], { by: ['B3a-11', 'B3a-12'] }],
  ['B3a-22 写す画面：終了していない別の旅行にも「写せません」を出す', LCORE, [["if (i.openedBanner?.kind === 'ended') return { kind: 'ended' };", "if (i.openedBanner?.kind === 'ended' || i.openedBanner?.kind === 'other') return { kind: 'ended' };"]], { by: ['B3a-11', 'B3a-12'] }],
  ['B3a-23 写す画面：終了した旅行の確かめを、見るだけ（denied）・保存の結果が分からない間より先に置く', LCORE, [["  if (!canEditLists(i.access, i.loadStatus, i.deleteIncomplete, false, 'packing')) return { kind: 'denied' };\n  if (i.saveUnknown) return { kind: 'writeBlocked', notice: 'saveUnknown' };", "  if (i.openedBanner?.kind === 'ended') return { kind: 'ended' };\n  if (!canEditLists(i.access, i.loadStatus, i.deleteIncomplete, false, 'packing')) return { kind: 'denied' };\n  if (i.saveUnknown) return { kind: 'writeBlocked', notice: 'saveUnknown' };"]], { by: ['B3a-11', 'B3a-12'] }],
  ['B3a-24 写す画面：見つからない旅行を状態にしない（形が違う引数が noTrip になる）', LCORE, [["  if (i.openedGate === 'missing') return { kind: 'tripNotFound' };\n  if (i.openedBanner?.kind === 'ended')", "  if (i.openedBanner?.kind === 'ended')"]], { by: ['B3a-11', 'B3a-12'] }],
  ['B3a-25 写す画面：旅行の行を読んでいる間を待たない', LCORE, [["  if (i.openedGate === 'loading') return { kind: 'loading' };\n  if (i.openedGate === 'missing') return { kind: 'tripNotFound' };\n  if (i.openedBanner?.kind === 'ended')", "  if (i.openedGate === 'missing') return { kind: 'tripNotFound' };\n  if (i.openedBanner?.kind === 'ended')"]], { by: ['B3a-11', 'B3a-12'] }],
  ['B3a-26 写す画面：旅行が無い案内（noTrip）を、旅行の読み込み・終了より先に決める', LCORE, [["  if (i.openedGate === 'loading') return { kind: 'loading' };\n  if (i.openedGate === 'missing') return { kind: 'tripNotFound' };\n  if (i.openedBanner?.kind === 'ended') return { kind: 'ended' };\n  if (i.activeTripId === null) return { kind: 'noTrip' };", "  if (i.activeTripId === null) return { kind: 'noTrip' };\n  if (i.openedGate === 'loading') return { kind: 'loading' };\n  if (i.openedGate === 'missing') return { kind: 'tripNotFound' };\n  if (i.openedBanner?.kind === 'ended') return { kind: 'ended' };"]], { by: ['B3a-11', 'B3a-12'] }],
  // ── 終了した旅行の「次に鳴る」 ──
  ['B3a-27 次に鳴る：終了した旅行を「鳴る予定が無い」（none）にする（終了している理由を言わない）', RCORE, [["if (i.endedTripIds.has(i.tripId)) return { kind: 'ended' };", "if (i.endedTripIds.has(i.tripId)) return { kind: 'none' };"]], { by: ['B3a-7'] }],
  ['B3a-28 次に鳴る：終了した旅行の確かめを外す（終了していることを言わない）', RCORE, [["  if (i.endedTripIds.has(i.tripId)) return { kind: 'ended' };\n", ""]], { by: ['B3a-7'] }],
  ['B3a-29 次に鳴る：終了した旅行の確かめを、鳴らない案内（ringsOff）の確かめより先に置く', RCORE, [["  if (i.endedTripIds === null) {\n    return { kind: 'hidden', ringsOff: notificationPlanKind(i.access, screenLoadStatus(i)) === 'cancel_all' };\n  }", "  if (i.endedTripIds !== null && i.endedTripIds.has(i.tripId)) return { kind: 'ended' };\n  if (i.endedTripIds === null) {\n    return { kind: 'hidden', ringsOff: notificationPlanKind(i.access, screenLoadStatus(i)) === 'cancel_all' };\n  }"]], { by: ['B3a-7'] }],
  // ── 追加の画面へ渡す引数（routeAddParams） ──
  ['B3a-30 追加の引数：経路で開いても tripId を足さない（追加が使用中の旅行へ入る）', CORE, [["  return route.kind === 'id' ? { ...base, tripId: String(route.id) } : { ...base };", "  return { ...base };"]], { by: ['B3a-6'] }],
  ['B3a-31 追加の引数：形が違う引数でも tripId を足す（"undefined" の旅行を渡す）', CORE, [["  return route.kind === 'id' ? { ...base, tripId: String(route.id) } : { ...base };", "  return route.kind !== 'none' ? { ...base, tripId: String((route as { id?: number }).id) } : { ...base };"]], { by: ['B3a-6'] }],
  ['B3a-32 追加の引数：基の引数（mode・kind・scope）を捨てる', CORE, [["{ ...base, tripId: String(route.id) }", "{ tripId: String(route.id) }"]], { by: ['B3a-6'] }],

  // ── リマインダーの一覧の画面 ──
  ['B3a-40 リマインダーの一覧：追加の画面へ tripId を渡さない（追加が使用中の旅行へ入る）', RLIST, [["router.push({ pathname: '/proplus/reminders-edit', params: addParams })", "router.push({ pathname: '/proplus/reminders-edit' })"]], { by: ['B3a-14', 'B3a-S2'] }],
  ['B3a-41 リマインダーの一覧：一覧の旅行を使用中の旅行にする（経路の旅行が効かない）', RLIST, [["tripId: listTripId, openedGate: opened.gate })", "tripId: activeTripId, openedGate: opened.gate })"]], { by: ['B3a-14', 'B3a-S2'] }],
  ['B3a-42 リマインダーの一覧：旅行の行の読み込みの門を状態へ渡さない', RLIST, [["tripId: listTripId, openedGate: opened.gate })", "tripId: listTripId })"]], { by: ['B3a-14', 'B3a-S2'] }],
  ['B3a-43 リマインダーの一覧：題を使用中の旅行の名前にする', RLIST, [["t('proplus.reminders.subtitle', { name: opened.name })", "t('proplus.reminders.subtitle', { name: activeTrip?.name ?? '' })"]], { by: ['B3a-14', 'B3a-S2'] }],
  ['B3a-44 リマインダーの一覧：終了した旅行の「鳴りません」の案内を出さない', RLIST, [["      {rings.kind === 'ended' && <Notice>{t('proplus.reminders.edit.tripEnded')}</Notice>}\n", ""]], { by: ['B3a-14'] }],
  ['B3a-45 リマインダーの一覧：見つからない旅行の案内を別の文にする', RLIST, [["<Notice tone=\"danger\">{t('proplus.openedTrip.notFound')}</Notice>", "<Notice tone=\"danger\">{t('proplus.openedTrip.other')}</Notice>"]], { by: ['B3a-14', 'B3a-S2'] }],
  ['B3a-46 リマインダーの一覧：経路の引数を読まない（常に none）', RLIST, [["const route = parseRouteTripId(tripParam);", "const route = parseRouteTripId(undefined);"]], { by: ['B3a-14', 'B3a-S2'] }],
  // ── 添付の一覧の画面 ──
  ['B3a-47 添付の一覧：画像の追加の引数から tripId を落とす（直書き）', ALIST, [["params: imageAddParams })", "params: { mode: 'image' } })"]], { by: ['B3a-15', 'B3a-S2'] }],
  ['B3a-48 添付の一覧：URL の追加の引数から tripId を落とす（直書き）', ALIST, [["params: urlAddParams })", "params: { mode: 'url' } })"]], { by: ['B3a-15', 'B3a-S2'] }],
  ['B3a-49 添付の一覧：URL の追加の引数を、種類（mode）なしの経路の引数だけにする', ALIST, [["const urlAddParams = ownerAddParams(route, ownerRoute, { mode: 'url' });", "const urlAddParams = routeTripParams(route);"]], { by: ['B3a-15', 'B3a-S2'] }],
  ['B3a-50 添付の一覧：一覧の旅行を使用中の旅行にする', ALIST, [["tripId: listTripId, openedGate: opened.gate, target })", "tripId: activeTripId, openedGate: opened.gate, target })"]], { by: ['B3a-15', 'B3a-S2'] }],
  ['B3a-51 添付の一覧：題を使用中の旅行の名前にする', ALIST, [["t('proplus.attachments.subtitle', { name: opened.name })", "t('proplus.attachments.subtitle', { name: activeTrip?.name ?? '' })"]], { by: ['B3a-15', 'B3a-S2'] }],
  ['B3a-52 添付の一覧：詳細へ、使用中の旅行の tripId を足す（添付自身の旅行を使うのに）', ALIST, [["router.push({ pathname: '/proplus/attachments-detail', params: { id } })", "router.push({ pathname: '/proplus/attachments-detail', params: { id, tripId: String(activeTripId) } })"]], { by: ['B3a-15', 'B3a-S2'] }],
  // ── リストの一覧の画面 ──
  ['B3a-53 リストの一覧：追加の画面へ tripId を渡さない（kind・scope だけ）', LLIST, [["params: newItemParams })", "params: { kind: screen.list, scope: screen.scope } })"]], { by: ['B3a-16', 'B3a-S2'] }],
  ['B3a-54 リストの一覧：写す画面へ tripId を渡さない（行き先を文字列にする）', LLIST, [["router.push({ pathname: '/proplus/lists-copy', params: addParams })", "router.push('/proplus/lists-copy')"]], { by: ['B3a-16', 'B3a-S2'] }],
  ['B3a-55 リストの一覧：案内の種類（openedBanner）を状態へ渡さない（終了した旅行でも写す入口が出る）', LLIST, [[", openedBanner: opened.banner })", " })"]], { by: ['B3a-16', 'B3a-S2'] }],
  ['B3a-56 リストの一覧：日常の買い物にも案内を出す', LLIST, [["openedTripBannerMessage(listsOpenedBanner(screen.scope, opened.banner))", "openedTripBannerMessage(opened.banner)"]], { by: ['B3a-16', 'B3a-S2'] }],
  ['B3a-57 リストの一覧：一覧の旅行を使用中の旅行にする', LLIST, [["tripId: listTripId, openedGate", "tripId: activeTripId, openedGate"]], { by: ['B3a-16', 'B3a-S2'] }],
  ['B3a-58 リストの一覧：題を使用中の旅行の名前にする', LLIST, [["{ name: opened.name ?? '' }", "{ name: activeTrip?.name ?? '' }"]], { by: ['B3a-16', 'B3a-S2'] }],
  ['B3a-59 リストの一覧：記録として保存の導線を push にする（保存の画面を重ねる）', LLIST, [["openTab(internalHref(h));", "router.push(internalHref(h));"]], { by: ['B3a-16', 'B3a-S2', '静的：リストの画面は状態・出し分け'] }],
  ['B3a-60 リストの一覧：追加の引数の種類・範囲（kind・scope）を落とす（経路の旅行だけ）', LLIST, [["const newItemParams = routeAddParams(route, { kind: screen.list, scope: screen.scope });", "const newItemParams = routeTripParams(route);"]], { by: ['B3a-16', 'B3a-S2'] }],
  // ── リストを写す画面 ──
  ['B3a-61 写す画面：終了した旅行の案内を出さない（空の画面になる）', LCOPY, [["          <Notice>{t('proplus.lists.copy.endedTrip')}</Notice>\n", ""]], { by: ['B3a-17'] }],
  ['B3a-62 写す画面：案内の種類（openedBanner）を状態へ渡さない（終了した旅行へ写すフォームが出る）', LCOPY, [[", openedGate: opened.gate, openedBanner: opened.banner })", ", openedGate: opened.gate })"]], { by: ['B3a-17'] }],
  ['B3a-63 写す画面：旅行の行の読み込みの門を状態へ渡さない', LCOPY, [[", openedGate: opened.gate, openedBanner: opened.banner })", ", openedBanner: opened.banner })"]], { by: ['B3a-17'] }],
  ['B3a-64 写す画面：戻り先から経路の旅行を外す', LCOPY, [["useApplyFlow({ fallback: { pathname: '/proplus/lists', params: routeTripParams(route) } })", "useApplyFlow({ fallback: '/proplus/lists' })"]], { by: ['B3a-17', '誤った書き方を実際の画面（メモ'] }],
  ['B3a-65 写す画面：写す先を使用中の旅行にする', LCOPY, [["const openedTripId = settledPin.tripId;", "const openedTripId = activeTripId;"]], { by: ['B3a-17', '誤った書き方を実際の画面（メモ'] }],
  ['B3a-66 写す画面：フォームの key から経路の鍵を外す（別の旅行へ持ち越す）', LCOPY, [["key={`copy:${settledPin.key}`}", "key=\"copy\""]], { by: ['B3a-17', '誤った書き方を実際の画面（メモ'] }],
  ['B3a-67 写す画面：見つからない旅行の案内を別の文にする', LCOPY, [["t('proplus.openedTrip.notFound')", "t('proplus.openedTrip.other')"]], { by: ['B3a-17'] }],
  ['B3a-68 写す画面：経路の引数を読まない（常に none）', LCOPY, [["const route = parseRouteTripId(tripParam);", "const route = parseRouteTripId(undefined);"]], { by: ['B3a-17', '誤った書き方を実際の画面（メモ'] }],
  ['B3a-69 写す画面：どの旅行へ写すかの案内（フォームの上）を渡さない', LCOPY, [["banner={opened.banner} route={route}", "banner={{ kind: 'none' }} route={route}"]], { by: ['B3a-17'] }],
  // ── 静的な規則（listPin の追加）・許可リスト ──
  // （B3b の検品の直しで、例外の式を `openSave` の中の1回だけに絞ったので、B3a-70・71・74 の from を新しい式へ合わせた。意味は同じ：例外を広げる／対象を広げる／変数の確かめを外す）
  ['B3a-70 listPin：保存の画面を開く openTab の例外を、どの画面にも許す', STATIC, [["const handoff = call !== null && saveOk && /^\\s*internalHref\\(\\s*h\\s*\\)\\s*$/.test(inner) && m.index >= saveSpan.start && m.index < saveSpan.end && saveUses === 0;", "const handoff = call !== null && /^\\s*internalHref\\(\\s*h\\s*\\)\\s*$/.test(inner);"]], { by: ['B3a-S1', 'B3a-S2'] }],
  ['B3a-71 listPin：例外と追加の規則の対象を、全部の一覧の画面にする', STATIC, [["const base = { listsActions: path === 'src/app/proplus/lists.tsx' };", "const base = { listsActions: true };"]], { by: ['B3a-S1', 'B3a-S2'] }],
  ['B3a-72 listPin：リストの一覧が案内の種類（openedBanner）を渡す規則を外す', STATIC, [["    if (opts.listsActions && !bannerKind) add('openedBanner: (none)');\n", ""]], { by: ['B3a-S1', 'B3a-S2'] }],
  ['B3a-73 listPin：案内の種類の値（opened.banner 以外）を止める規則を外す', STATIC, [["if (bannerKind && bannerKind[1].trim() !== 'opened.banner') add(", "if (false) add("]], { by: ['B3a-S1'] }],
  ['B3a-74 listPin：追加の引数の変数が `routeTripParams`・`routeAddParams` で作った物かの確かめを外す', STATIC, [["const ok = mapLink || (form !== null && (form[1] === undefined || paramVars.has(form[1])));", "const ok = mapLink || form !== null;"]], { by: ['B3a-S1', 'B3a-S2'] }],
  ['B3a-75 listPin：`routeAddParams` で作った変数を、追加の引数として数えない', STATIC, [["|routeAddParams\\\\(\\\\s*route\\\\s*,\\\\s*\\\\{[^{}]*\\\\}\\\\s*\\\\)", ""]], { by: ['B3a-S2'] }],
  ['B3a-76 listPin：リストの一覧の案内が `listsOpenedBanner` を通す規則を外す', STATIC, [["    if (!/\\bopenedTripBannerMessage\\(\\s*listsOpenedBanner\\(\\s*screen\\.scope\\s*,\\s*opened\\.banner\\s*\\)\\s*\\)/.test(body)) add('banner is not openedTripBannerMessage(listsOpenedBanner(screen.scope, opened.banner))');\n", ""]], { by: ['B3a-S1', 'B3a-S2'] }],
  ['B3a-77 listPin：対象の画面の表からリマインダーの一覧を外す', STATIC, [["export const LIST_PIN_SCREENS = [\n  'src/app/proplus/notes.tsx',\n  'src/app/proplus/reminders.tsx',\n", "export const LIST_PIN_SCREENS = [\n  'src/app/proplus/notes.tsx',\n"]], { by: ['B1-S1', 'B3a-S2'] }],
  ['B3a-78 listPin：対象の画面の表から添付の一覧を外す', STATIC, [["  'src/app/proplus/reminders.tsx',\n  'src/app/proplus/attachments.tsx',\n  'src/app/proplus/lists.tsx',\n  'src/app/proplus/schedule.tsx',\n", "  'src/app/proplus/reminders.tsx',\n  'src/app/proplus/lists.tsx',\n  'src/app/proplus/schedule.tsx',\n"]], { by: ['B1-S1', 'B3a-S2'] }],
  ['B3a-79 許可リスト：リストを写す画面を、経路で旅行を開く画面の表から外す', STATIC, [["  'src/app/proplus/lists.tsx',\n  'src/app/proplus/lists-copy.tsx',\n", "  'src/app/proplus/lists.tsx',\n"]], { by: ['B1-S4', 'B3a-S2'] }],
  ['B3a-80 許可リスト：リストを写す画面が使用中の旅行の store の書き込み（setActiveTrip）を取り出せる', STATIC, [["    '@/stores/trip-store': ['useTripStore'],\n  },\n  'src/app/proplus/notes-edit.tsx': {", "    '@/stores/trip-store': ['setActiveTrip', 'useTripStore'],\n  },\n  'src/app/proplus/notes-edit.tsx': {"]], { by: ['B1-S4'] }],
  ['B3a-81 許可リスト：リマインダーの一覧を、経路で旅行を開く画面の表から外す', STATIC, [["export const OPENED_TRIP_ALLOW_PATHS = [\n  'src/app/proplus/notes.tsx',\n  'src/app/proplus/reminders.tsx',\n", "export const OPENED_TRIP_ALLOW_PATHS = [\n  'src/app/proplus/notes.tsx',\n"]], { by: ['B1-S4', 'B3a-S2'] }],
  // ── 辞書（終了した旅行へ写せない案内） ──
  ['B3a-85 ja：写せない案内から「写せません」を外す（終了しているとだけ言う）', JA, [["'proplus.lists.copy.endedTrip': '終了した旅行へは、前の旅行の持ち物を写せません。',", "'proplus.lists.copy.endedTrip': '終了した旅行です。',"]], { by: ['B3a-13'], dict: true }],
  ['B3a-86 en：写せない案内へ差し込みの欄（{name}）を足す（画面は何も渡さないので、生の欄が出る）', EN, [["'proplus.lists.copy.endedTrip': 'You can’t copy packing items into a trip that has ended.',", "'proplus.lists.copy.endedTrip': 'You can’t copy packing items into {name}, which has ended.',"]], { by: ['B3a-13'], dict: true }],
  ['B3a-87 zh-Hans：写せない案内の項目を消す（13 言語がそろわない）', 'src/i18n/dict/zh-Hans.ts', [["  'proplus.lists.copy.endedTrip': '", "  'proplus.lists.copy.endedTripX': '"]], { by: ['B3a-13'], dict: true }],
  ['B3a-88 de：写せない案内が英語のまま（訳し忘れ）', 'src/i18n/dict/de.ts', [["'proplus.lists.copy.endedTrip': 'In eine beendete Reise können keine Packlisten-Einträge kopiert werden.',", "'proplus.lists.copy.endedTrip': 'You can’t copy packing items into a trip that has ended.',"]], { by: ['B3a-13'], dict: true }],
  // ── H-X25 5-B B3b：予定・地図（経路の引数 tripId で開いた旅行）・B3a の検品の小の直し ──
  // 核：状態を決める関数（読み込み中・見つからない旅行は旅行なしより先）・開いている旅行の終了の印と日程・組の印・地図への導線
  ['B3b-01 予定の状態：旅行なしを、読み込み中・見つからない旅行より先に決める', NAVCORE, [["  if (i.openedGate === 'loading') return { kind: 'loading' };\n  if (i.openedGate === 'missing') return { kind: 'tripNotFound' };\n  if (i.tripId === null) return { kind: 'noTrip' };", "  if (i.tripId === null) return { kind: 'noTrip' };\n  if (i.openedGate === 'loading') return { kind: 'loading' };\n  if (i.openedGate === 'missing') return { kind: 'tripNotFound' };"]], { by: ['B3b-1', 'B3b-4'] }],
  ['B3b-02 予定の状態：読み込み中を見ない（旅行の行を読む間に予定を出す）', NAVCORE, [["  if (i.openedGate === 'loading') return { kind: 'loading' };\n  if (i.openedGate === 'missing') return { kind: 'tripNotFound' };\n  if (i.tripId === null) return { kind: 'noTrip' };", "  if (i.openedGate === 'missing') return { kind: 'tripNotFound' };\n  if (i.tripId === null) return { kind: 'noTrip' };"]], { by: ['B3b-1', 'B3b-4'] }],
  ['B3b-03 予定の状態：見つからない旅行を、旅行なしとして扱う', NAVCORE, [["  if (i.openedGate === 'missing') return { kind: 'tripNotFound' };\n  if (i.tripId === null) return { kind: 'noTrip' };", "  if (i.tripId === null) return { kind: 'noTrip' };"]], { by: ['B3b-1', 'B3b-4'] }],
  ['B3b-04 地図の状態：見つからない旅行でも地図を出す', NAVCORE, [["  if (i.openedGate === 'missing') return { kind: 'tripNotFound' };\n  return { kind: 'ready', tripId: i.tripId };", "  return { kind: 'ready', tripId: i.tripId };"]], { by: ['B3b-1', 'B3b-9'] }],
  ['B3b-05 地図の状態：読み込み中でも地図を出す（旅行の行を読む間に使用中の旅行の場所が出る）', NAVCORE, [["  if (i.openedGate === 'loading') return { kind: 'loading' };\n  if (i.openedGate === 'missing') return { kind: 'tripNotFound' };\n  return { kind: 'ready', tripId: i.tripId };", "  if (i.openedGate === 'missing') return { kind: 'tripNotFound' };\n  return { kind: 'ready', tripId: i.tripId };"]], { by: ['B3b-1', 'B3b-9'] }],
  ['B3b-06 地図の状態：旅行が無い（形が違う引数）時を見つからない旅行にする（旅行が無くても地図は開く、が崩れる）', NAVCORE, [["  return { kind: 'ready', tripId: i.tripId };\n}\n\n/**\n * 予定の画面が開いている旅行の", "  return i.tripId === null ? { kind: 'tripNotFound' } : { kind: 'ready', tripId: i.tripId };\n}\n\n/**\n * 予定の画面が開いている旅行の"]], { by: ['B3b-1', 'B3b-9'] }],
  ['B3b-07 日程：開いている旅行でなく使用中の旅行から旅行を決める', NAVCORE, [["  const tripId = screenTripId(args.route, args.activeTrip?.id ?? null);\n  if (tripId === null) return { ended: false, range: null };", "  const tripId = args.activeTrip?.id ?? null;\n  if (tripId === null) return { ended: false, range: null };"]], { by: ['B3b-2', 'B3b-4'] }],
  ['B3b-08 日程：旅行の行（読んだ行）を見ず、常に使用中の旅行の行から出す', NAVCORE, [["  const row = eventFormTrip({ formTripId: tripId, activeTrip: args.activeTrip, loaded: args.loaded });", "  const row = args.activeTrip;"]], { by: ['B3b-2', 'B3b-4'] }],
  ['B3b-09 終了の印：常に偽（終了した旅行でも今日を決める）', NAVCORE, [["  return { ended: !sameAsActive && loadedRow !== null && loadedRow.id === tripId && loadedRow.ended, range };", "  return { ended: false, range };"]], { by: ['B3b-2', 'B3b-5'] }],
  ['B3b-10 終了の印：読んだ行が終了していれば使用中の旅行と同じ id でも終了とする', NAVCORE, [["  return { ended: !sameAsActive && loadedRow !== null && loadedRow.id === tripId && loadedRow.ended, range };", "  return { ended: loadedRow !== null && loadedRow.id === tripId && loadedRow.ended, range };"]], { by: ['B3b-2'] }],
  ['B3b-11 終了の印：読んだ行の id が開いている旅行と違っても、その行の終了を使う', NAVCORE, [["  return { ended: !sameAsActive && loadedRow !== null && loadedRow.id === tripId && loadedRow.ended, range };", "  return { ended: !sameAsActive && loadedRow !== null && loadedRow.ended, range };"]], { by: ['B3b-2'] }],
  ['B3b-12 終了の印：読み込み中・読めない時も終了とする（行が無い時に true）', NAVCORE, [["  return { ended: !sameAsActive && loadedRow !== null && loadedRow.id === tripId && loadedRow.ended, range };", "  return { ended: !sameAsActive && (loadedRow === null || (loadedRow.id === tripId && loadedRow.ended)), range };"]], { by: ['B3b-2'] }],
  ['B3b-13 地図への導線：経路の旅行を `tripId` で渡さない（使用中の旅行の地図が開く）', NAVCORE, [["params: routeAddParams(route, { place: base.params.place })", "params: { place: base.params.place }"]], { by: ['B3b-3', 'B3b-8', 'B3b-11'] }],
  ['B3b-14 組の印：旅行を入れない（別の旅行を同じ画面で開いても、前の旅行で選んだ日を使う）', NAVCORE, [["  return tripId === undefined ? base : `${base}|t:${tripId === null ? '-' : tripId}`;", "  return base;"]], { by: ['B3b-3', 'B3b-6'] }],
  ['B3b-15 組の印：旅行なしと旅行 0 を同じ印にする', NAVCORE, [["`${base}|t:${tripId === null ? '-' : tripId}`", "`${base}|t:${tripId === null ? '0' : tripId}`"]], { by: ['B3b-3'] }],
  // 予定の画面
  ['B3b-16 予定：経路の引数を読まない（常に経路なし）', SCHED, [["const route = parseRouteTripId(params.tripId);", "const route = parseRouteTripId(undefined);"]], { by: ['B3b-4', 'B3b-S1'] }],
  ['B3b-17 予定：旅行の行を経路なしとして読む（読み込みの状態が来ない）', SCHED, [["const loadedTrip = useOpenedTrip(route);", "const loadedTrip = useOpenedTrip({ kind: 'none' });"]], { by: ['B3b-4', 'B3b-S1'] }],
  ['B3b-18 予定：日程と終了の印を、経路なしとして求める（使用中の旅行の日程・今日を決める）', SCHED, [["const span = scheduleTripSpan({ route, activeTrip, loaded: loadedTrip });", "const span = scheduleTripSpan({ route: { kind: 'none' }, activeTrip, loaded: loadedTrip });"]], { by: ['B3b-4', 'B3b-5', 'B3b-S1'] }],
  ['B3b-19 予定：状態を決める時に、旅行の行を読む門（openedGate）を渡さない', SCHED, [["resolveScheduleScreen({ tripId: listTripId, openedGate: opened.gate })", "resolveScheduleScreen({ tripId: listTripId })"]], { by: ['B3b-4', 'B3b-S1'] }],
  ['B3b-20 予定：出す旅行を、状態に関わらず経路の旅行にする（見つからない旅行・読み込み中でも予定を出す）', SCHED, [["const shownTripId = screen.kind === 'ready' ? screen.tripId : null;", "const shownTripId = listTripId;"]], { by: ['B3b-4'] }],
  ['B3b-21 予定：書けるかに、旅行が出ていることを入れない（旅行が無い・見つからない時も追加が出る）', SCHED, [["canEditProPlusData(access) && !blockedReason && shownTripId !== null", "canEditProPlusData(access) && !blockedReason"]], { by: ['B3b-4'] }],
  ['B3b-22 予定：日の並びを使用中の旅行の予定から作る', SCHED, [["(shownTripId !== null ? groupEventsByDay(data.events, shownTripId) : [])", "(activeTripId !== null ? groupEventsByDay(data.events, activeTripId) : [])"]], { by: ['B3b-4', 'B3b-S1'] }],
  ['B3b-23 予定：選んだ日の組の印に旅行を入れない', SCHED, [["const key = paramKey(params.date, params.event, shownTripId);", "const key = paramKey(params.date, params.event);"]], { by: ['B3b-6'] }],
  ['B3b-24 予定：終了した旅行でも今日を決める（自動で今日を選ぶ）', SCHED, [["const zone = shownTripId !== null && !span.ended ? tripTimeZone(", "const zone = shownTripId !== null ? tripTimeZone("]], { by: ['B3b-5'] }],
  ['B3b-25 予定：自動の組の印に、旅行の時刻帯でなく端末の時刻帯の今日の日付を入れる（終了の印を見ない）', SCHED, [["const autoKey = scheduleAutoKey(shownTripId, today);", "const autoKey = scheduleAutoKey(shownTripId, todayInTimeZone(nowMs, tz));"]], { by: ['予定の画面（検品の小1）', 'B3b-5'] }],
  ['B3b-26 予定：日程（期間）を渡さない', SCHED, [["    range: span.range,", "    range: null,"]], { by: ['B3b-4'] }],
  ['B3b-27 予定：追加の画面へ経路の旅行を渡さない', SCHED, [["router.push({ pathname: '/proplus/event-edit', params: addParams })", "router.push({ pathname: '/proplus/event-edit', params: {} })"]], { by: ['B3b-4', 'B3b-S1'] }],
  ['B3b-28 予定：地図への導線で経路の旅行を渡さない（経路なしの組み立てにする）', SCHED, [["routeMapHref(e.placeId, data.places, route, shownTripId)", "routeMapHref(e.placeId, data.places, { kind: 'none' }, shownTripId)"]], { by: ['B3b-8', 'B3b-S1'] }],
  ['B3b-29 予定：地図への導線を、門が閉じていても出す', SCHED, [["const mapHref = gate.open && shownTripId !== null ? routeMapHref(", "const mapHref = shownTripId !== null ? routeMapHref("]], { by: ['B3b-8', 'B3b-S1'] }],
  ['B3b-30 予定：題の副題を使用中の旅行の名前にする', SCHED, [["t('proplus.schedule.subtitle', { name: opened.name })", "t('proplus.schedule.subtitle', { name: activeTrip?.name ?? '' })"]], { by: ['B3b-4', 'B3b-7', 'B3b-S1'] }],
  ['B3b-31 予定：別の旅行・終了した旅行を開いた案内を出さない', SCHED, [["{banner !== null && <Notice>{t(banner.key, banner.params)}</Notice>}", "{null}"]], { by: ['B3b-4'] }],
  ['B3b-32 予定：見つからない旅行の案内を出さない', SCHED, [["<Notice tone=\"danger\">{t('proplus.openedTrip.notFound')}</Notice>", "null"]], { by: ['B3b-4'] }],
  ['B3b-33 予定：読み込み中の枝を、旅行なしの枝へ回す', SCHED, [[") : screen.kind === 'loading' ? (", ") : false ? ("]], { by: ['B3b-4'] }],
  // 地図の画面
  ['B3b-34 地図：経路の引数を読まない（常に経路なし）', MAPS, [["const route = parseRouteTripId(params.tripId);", "const route = parseRouteTripId(undefined);"]], { by: ['B3b-9', 'B3b-10', 'B3b-S1'] }],
  ['B3b-35 地図：状態を決める時に、旅行の行を読む門（openedGate）を渡さない', MAPS, [["resolveMapScreen({ tripId: listTripId, openedGate: opened.gate })", "resolveMapScreen({ tripId: listTripId })"]], { by: ['B3b-9', 'B3b-S1'] }],
  ['B3b-37 地図：外から来た場所（place）の検査を使用中の旅行で行う（別の旅行の地図が、その旅行の場所を選べない）', MAPS, [["parsePlaceParam(params.place, data.places, shownTripId)", "parsePlaceParam(params.place, data.places, activeTripId)"]], { by: ['B3b-10', 'B3b-11'] }],
  ['B3b-38 地図：「この旅行」の絞り込みを使用中の旅行で行う', MAPS, [["const tripFilter = onlyThisTrip && shownTripId !== null ? shownTripId : null;", "const tripFilter = onlyThisTrip && activeTripId !== null ? activeTripId : null;"]], { by: ['B3b-10'] }],
  ['B3b-39 地図：場所の一覧を、旅行が出ていない時も作る（見つからない旅行・読み込み中でも場所を読みに行く）', MAPS, [["screen.kind === 'ready' ? sortPlaces(data.places, here, tripFilter) : []", "sortPlaces(data.places, here, tripFilter)"]], { by: ['B3b-9'] }],
  ['B3b-40 地図：長押しの地点を追加の画面へ渡す時に、経路の旅行を渡さない', MAPS, [["const draftParams = routeAddParams(route, { lat: coordText(d.lat), lng: coordText(d.lng) });", "const draftParams = { lat: coordText(d.lat), lng: coordText(d.lng) };"]], { by: ['B3b-12', 'B3b-S1'] }],
  ['B3b-41 地図：「場所を追加」で経路の旅行を渡さない', MAPS, [["title={t('proplus.map.add')} onPress={() => router.push({ pathname: '/proplus/place-edit', params: addParams })}", "title={t('proplus.map.add')} onPress={() => router.push({ pathname: '/proplus/place-edit', params: {} })}"]], { by: ['B3b-12', 'B3b-S1'] }],
  ['B3b-42 地図：空の案内の「場所を追加」で経路の旅行を渡さない', MAPS, [["{ title: t('proplus.map.add'), onPress: () => router.push({ pathname: '/proplus/place-edit', params: addParams }) }", "{ title: t('proplus.map.add'), onPress: () => router.push({ pathname: '/proplus/place-edit', params: {} }) }"]], { by: ['B3b-12', 'B3b-S1'] }],
  ['B3b-43 地図：「この旅行」の札を使用中の旅行の名前にする', MAPS, [["t('proplus.map.filter.thisTripNamed', { name: opened.name })", "t('proplus.map.filter.thisTripNamed', { name: activeTrip?.name ?? '' })"]], { by: ['B3b-9', 'B3b-S1'] }],
  ['B3b-44 地図：見つからない旅行の枝を外す（使用中の旅行の地図へ落ちる）', MAPS, [["  if (screen.kind === 'tripNotFound') {", "  if (false) {"]], { by: ['B3b-9', 'B3b-13'] }],
  ['B3b-45 地図：読み込み中の枝を外す', MAPS, [["  if (screen.kind === 'loading') {", "  if (false) {"]], { by: ['B3b-9', 'B3b-13'] }],
  ['B3b-46 地図：別の旅行・終了した旅行を開いた案内を出さない', MAPS, [["{banner !== null && <Notice>{t(banner.key, banner.params)}</Notice>}", "{null}"]], { by: ['B3b-9'] }],
  // B3a の検品の小の直し 3 つ：写す画面の文（核・結線・辞書）
  ['B3b-47 写す先の名前：常に無し（今の旅行の文のまま）', LCORE, [["  return banner.name.length > 0 ? banner.name : null;", "  return null;"]], { by: ['B3b-14', 'B3b-16'] }],
  ['B3b-48 写す先の名前：終了した旅行へは入れない', LCORE, [["  if (banner.kind !== 'other' && banner.kind !== 'ended') return null;", "  if (banner.kind !== 'other') return null;"]], { by: ['B3b-14'] }],
  ['B3b-49 写す先の名前：空の名前も入れる（括弧だけの文になる）', LCORE, [["  return banner.name.length > 0 ? banner.name : null;", "  return banner.name;"]], { by: ['B3b-14'] }],
  ['B3b-50 写す先の名前：案内なし（使用中の旅行）の時にも入れる', LCORE, [["  if (banner.kind !== 'other' && banner.kind !== 'ended') return null;", "  if (banner.kind === 'notFound') return null;"]], { by: ['B3b-14'] }],
  ['B3b-51 説明の文：写す先の名前を無視する', LCORE, [["  if (destName === null) return { key: 'proplus.lists.copy.intro' };\n", "  if (true) return { key: 'proplus.lists.copy.intro' };\n"]], { by: ['B3b-14'] }],
  ['B3b-52 説明の文：名前を差し込まない（生の欄が出る）', LCORE, [["return { key: 'proplus.lists.copy.introTo', params: { to: destName } };", "return { key: 'proplus.lists.copy.introTo' };"]], { by: ['B3b-14'] }],
  ['B3b-53 確認の文：写す先の名前を無視する', LCORE, [["  if (destName === null) {\n    if (source.alreadyCopied > 0) return { key: 'proplus.lists.copy.confirm.bodyAlready'", "  if (true) {\n    if (source.alreadyCopied > 0) return { key: 'proplus.lists.copy.confirm.bodyAlready'"]], { by: ['B3b-14'] }],
  ['B3b-54 確認の文：名前を差し込まない', LCORE, [["params: { ...base, to: destName } };", "params: base };"]], { by: ['B3b-14'] }],
  ['B3b-55 確認の文：写し済みがあっても、写し済みの文（To）を使わない', LCORE, [["return { key: 'proplus.lists.copy.confirm.bodyAlreadyTo', params:", "return { key: 'proplus.lists.copy.confirm.bodyTo', params:"]], { by: ['B3b-14'] }],
  ['B3b-56 確認の文：使用中の旅行へ写す時の今まで通りの文のキーを変える', LCORE, [["return { key: 'proplus.lists.copy.confirm.body', params: base };", "return { key: 'proplus.lists.copy.confirm.bodyTo', params: base };"]], { by: ['B3b-14'] }],
  ['B3b-57 写す画面：写す先の名前を求めない', LCOPY, [["const destName = copyDestName(banner);", "const destName = null;"]], { by: ['B3b-16'] }],
  ['B3b-58 写す画面：説明の文へ写す先の名前を渡さない', LCOPY, [["const intro = copyIntroMessage(destName);", "const intro = copyIntroMessage(null);"]], { by: ['B3b-16'] }],
  ['B3b-59 写す画面：確認の文へ写す先の名前を渡さない', LCOPY, [["copyConfirmMessage(source, destName)", "copyConfirmMessage(source)"]], { by: ['B3b-16'] }],
  ['B3b-60 写す画面：説明の文を直書きの文（今の旅行）へ戻す', LCOPY, [["t(intro.key, intro.params)", "t('proplus.lists.copy.intro')"]], { by: ['B3b-16'] }],
  ['B3b-61 辞書（ja）：写す先の文から差し込みの欄（{to}）を落とす', JA, [["'proplus.lists.copy.confirm.bodyTo': { other: '「{name}」の持ち物{count}件を、旅行「{to}」へ追加します。' },", "'proplus.lists.copy.confirm.bodyTo': { other: '「{name}」の持ち物{count}件を、旅行へ追加します。' },"]], { by: ['B3b-15'], dict: true }],
  ['B3b-62 辞書（en）：説明の文（写す先つき）の項目を消す', EN, [["  'proplus.lists.copy.introTo': ", "  'proplus.lists.copy.introToX': "]], { by: ['B3b-15'], dict: true }],
  ['B3b-63 辞書（zh-Hans）：写し済みの文（写す先つき）の項目を消す', 'src/i18n/dict/zh-Hans.ts', [["  'proplus.lists.copy.confirm.bodyAlreadyTo': ", "  'proplus.lists.copy.confirm.bodyAlreadyToX': "]], { by: ['B3b-15'], dict: true }],
  ['B3b-64 辞書（de）：写す先の文の差し込みの欄を {name} に取り違える', 'src/i18n/dict/de.ts', [["'proplus.lists.copy.introTo': 'Die Packliste der gewählten Reise wird als neue Einträge zur Reise „{to}“ hinzugefügt.", "'proplus.lists.copy.introTo': 'Die Packliste der gewählten Reise wird als neue Einträge zur Reise „{name}“ hinzugefügt."]], { by: ['B3b-15'], dict: true }],
  // 静的な規則：B3a の検品の指摘（保存の画面を開く例外・引数の変数）と、予定・地図の入口
  ['B3b-65 listPin：保存の画面を開く例外の確かめから、`openSave`・`h` の宣言が1つだけの確かめを外す', STATIC, [["const saveOk = saveSpan !== null && bindings.get('openSave') === 1 && bindings.get('h') === 1 && hWrites.length === 0;", "const saveOk = saveSpan !== null && hWrites.length === 0;"]], { by: ['B3b-S2'] }],
  ['B3b-66 listPin：保存の画面を開く例外が `openSave` の中かの確かめを外す', STATIC, [[" && m.index >= saveSpan.start && m.index < saveSpan.end && saveUses === 0;", " && saveUses === 0;"]], { by: ['B3b-S2'] }],
  ['B3b-67 listPin：保存の画面を開く例外を1回に限る確かめを外す', STATIC, [[" && saveUses === 0;", ";"]], { by: ['B3b-S2'] }],
  ['B3b-68 listPin：`openSave` の引数が `h` 1つだけかの確かめを外す', STATIC, [["f.parameters.length === 1 && ts.isIdentifier(p.name)", "ts.isIdentifier(p.name)"]], { by: ['B3b-S2'] }],
  ['B3b-69 listPin：`openSave` の引数の型が `RecordSaveHandoff` かの確かめを外す', STATIC, [["p.type && p.type.getText(sf) === 'RecordSaveHandoff'", "true"]], { by: ['B3b-S2'] }],
  ['B3b-70 listPin：`routeAddParams` の基に `tripId` を入れる書き方を止める規則を外す', STATIC, [["if (/\\btripId\\b/.test(baseArg)) add(", "if (false) add("]], { by: ['B3b-S3'] }],
  ['B3b-71 listPin：`routeAddParams` の基に展開・計算した欄の名前を入れる書き方を止める規則を外す', STATIC, [["if (/\\.\\.\\./.test(baseArg) || /\\[/.test(baseArg)) add(", "if (false) add("]], { by: ['B3b-S3'] }],
  // B4 の検品の小の直し：第1引数の確かめを外した変異。`const zz = routeAddParams(ROUTE_X, {…}); console.log(zz);`（router に渡さない・引数の変数に数えられない形）が、この確かめだけで止まる
  ['B3b-72 listPin：`routeAddParams` の第1引数が `route` かの確かめを外す', STATIC, [["if (!/^\\s*route\\s*$/.test(first)) add(", "if (false) add("]], { by: ['B3b-S3'] }],
  ['B3b-73 listPin：作った引数の変数の使い方（`params: 変数` 以外）を止める規則を外す', STATIC, [["for (const m of used.matchAll(new RegExp(", "for (const m of ''.matchAll(new RegExp("]], { by: ['B3b-S3'] }],
  ['B3b-74 listPin：作った引数の変数の宣言が1つだけかの確かめを外す', STATIC, [["if ((bindings.get(v) ?? 0) !== 1) add(", "if (false) add("]], { by: ['B3b-S3'] }],
  ['B3b-75 listPin：状態を決める関数が予定・地図それぞれ専用の1つかの確かめ（名前）を外す', STATIC, [["if (resolver !== null && !m[0].startsWith(resolver)) add(", "if (false) add("]], { by: ['B3b-S1'] }],
  ['B3b-76 listPin：状態を決める関数の呼び出しが1回かの確かめを外す', STATIC, [["if (resolver !== null && resolves.length !== 1) add(", "if (false) add("]], { by: ['B3b-S1'] }],
  ['B3b-77 listPin：予定の日程・終了の印（scheduleTripSpan）の形の確かめを外す', STATIC, [["if (nav === 'schedule' && !SPAN.test(body)) add(", "if (false) add("]], { by: ['B3b-S1'] }],
  ['B3b-78 listPin：予定の「地図で開く」の形（mapHref）の確かめを外す', STATIC, [["if (nav === 'schedule' && !mapLinkOk) add(", "if (false) add("]], { by: ['B3b-S1'] }],
  ['B3b-79 listPin：予定・地図の入口で経路の引数の読み方（params.tripId）の確かめを外す', STATIC, [["|| !/\\bconst\\s+route\\s*=\\s*parseRouteTripId\\(\\s*params\\.tripId\\s*\\)\\s*;/.test(body)) add(", ") add("]], { by: ['B3b-S1'] }],
  ['B3b-80 listPin：予定・地図の入口で `useLocalSearchParams` の型に tripId を持つかの確かめを外す', STATIC, [["    if (!/\\bconst\\s+params\\s*=\\s*useLocalSearchParams", "    if (false && !/\\bconst\\s+params\\s*=\\s*useLocalSearchParams"]], { by: ['B3b-S1'] }],
  ['B3b-81 listPin：項目を開く `{ id }` の値の形（ドットの無い名前）を許す', STATIC, [["const ID_VALUE = '[A-Za-z_]\\\\w*(?:\\\\.[A-Za-z_]\\\\w*)+';", "const ID_VALUE = '[A-Za-z_]\\\\w*(?:\\\\.[A-Za-z_]\\\\w*)*';"]], { by: ['B1-S2', 'B3b-S1'] }],
  ['B3b-82 listPin：地図の画面を、対象の画面の表から外す', STATIC, [["  'src/app/proplus/schedule.tsx',\n  'src/app/proplus/map.tsx',\n];", "  'src/app/proplus/schedule.tsx',\n];"]], { by: ['B3b-S1'] }],
  ['B3b-83 listPin：予定の画面を、対象の画面の表から外す', STATIC, [["  'src/app/proplus/lists.tsx',\n  'src/app/proplus/schedule.tsx',\n  'src/app/proplus/map.tsx',\n];", "  'src/app/proplus/lists.tsx',\n  'src/app/proplus/map.tsx',\n];"]], { by: ['B3b-S1'] }],
  ['B3b-84 listPin：地図の画面へ、予定・地図の入口の規則（navScreen）を当てない', STATIC, [["  if (path === 'src/app/proplus/map.tsx') return { ...base, navScreen: 'map' };\n", ""]], { by: ['B3b-S1'] }],
  ['B3b-85 許可リスト：地図の画面を、経路で旅行を開く画面の表から外す', STATIC, [["  'src/app/proplus/schedule.tsx',\n  'src/app/proplus/map.tsx',\n  'src/hooks/use-opened-trip.native.ts',", "  'src/app/proplus/schedule.tsx',\n  'src/hooks/use-opened-trip.native.ts',"]], { by: ['B1-S4', 'B3b-S1'] }],

  // ── B4：旅行の記録の画面の入口（核 `trip-records-entry-core.ts`・画面 `trip-records.tsx`） ──
  ['B4-01 核：公開フラグが偽（hidden）でも Pro+ の行を出す', ENTRY, [["  if (args.access !== 'hidden') {", '  if (true) {']], { by: ['B4-1', 'B4-4'] }],
  ['B4-02 核：hidden の時だけ Pro+ の行を出す（比べる向きを反転）', ENTRY, [["  if (args.access !== 'hidden') {", "  if (args.access === 'hidden') {"]], { by: ['B4-1', 'B4-4'] }],
  ['B4-03 核：upsell（Pro+ に入っていない人）には行を出さない', ENTRY, [["  if (args.access !== 'hidden') {", "  if (args.access !== 'hidden' && args.access !== 'upsell') {"]], { by: ['B4-1'] }],
  ['B4-04 核：無料版でも「記録を追加」を出す（Pro 以上の確かめを外す）', ENTRY, [['canAddRecord: args.isPro && args.ended && !args.readOnly', 'canAddRecord: args.ended && !args.readOnly']], { by: ['B4-1', 'B4-2', 'B4-6'] }],
  ['B4-05 核：終了の判定を反転する（生きている旅行にだけ「記録を追加」）', ENTRY, [['canAddRecord: args.isPro && args.ended && !args.readOnly', 'canAddRecord: args.isPro && !args.ended && !args.readOnly']], { by: ['B4-1', 'B4-2'] }],
  ['B4-06 核：終了を見ない（生きている旅行にも「記録を追加」）', ENTRY, [['canAddRecord: args.isPro && args.ended && !args.readOnly', 'canAddRecord: args.isPro && !args.readOnly']], { by: ['B4-1', 'B4-2'] }],
  ['B4-07 核：無料版の閲覧のみを見ない（食い違った組でも出す）', ENTRY, [['canAddRecord: args.isPro && args.ended && !args.readOnly', 'canAddRecord: args.isPro && args.ended']], { by: ['B4-2'] }],
  ['B4-08 核：閲覧のみの判定を反転する', ENTRY, [['canAddRecord: args.isPro && args.ended && !args.readOnly', 'canAddRecord: args.isPro && args.ended && args.readOnly']], { by: ['B4-2'] }],
  ['B4-09 核：Pro 以上の確かめと終了の確かめを「または」にする', ENTRY, [['canAddRecord: args.isPro && args.ended && !args.readOnly', 'canAddRecord: (args.isPro || args.ended) && !args.readOnly']], { by: ['B4-1', 'B4-2', 'B4-6'] }],
  ['B4-10 核：行き先から tripId を落とす（引数を空にする＝一覧が使用中の旅行を開く）', ENTRY, [['href: { pathname: r.pathname, params }', 'href: { pathname: r.pathname, params: {} as { tripId: string } }']], { by: ['B4-1', 'B4-3'] }],
  ['B4-11 核：行き先の tripId を固定の値にする', ENTRY, [['const params = routeTripParams(route);', "const params = { tripId: '1' };"]], { by: ['B4-1', 'B4-3'] }],
  ['B4-12 核：行き先の tripId を数のまま渡す（文字にしない）', ENTRY, [['const params = routeTripParams(route);', 'const params = { tripId: args.tripId } as unknown as { tripId: string };']], { by: ['B4-3'] }],
  ['B4-13 核：行の並びを入れ替える（メモと予定）', ENTRY, [[
    J("  { key: 'notes', labelKey: 'proplus.notes.title', pathname: '/proplus/notes' },", "  { key: 'schedule', labelKey: 'proplus.feature.schedule.title', pathname: '/proplus/schedule' },"),
    J("  { key: 'schedule', labelKey: 'proplus.feature.schedule.title', pathname: '/proplus/schedule' },", "  { key: 'notes', labelKey: 'proplus.notes.title', pathname: '/proplus/notes' },"),
  ]], { by: ['B4-1', 'B4-3'] }],
  ['B4-14 核：リストの行の行き先を編集の画面にする', ENTRY, [["labelKey: 'proplus.lists.title', pathname: '/proplus/lists' }", "labelKey: 'proplus.lists.title', pathname: '/proplus/lists-edit' as TripRecordsProPlusPathname }"]], { by: ['B4-1', 'B4-3'] }],
  ['B4-15 核：メモの行の題をリストの題にする', ENTRY, [["labelKey: 'proplus.notes.title', pathname: '/proplus/notes' }", "labelKey: 'proplus.lists.title', pathname: '/proplus/notes' }"]], { by: ['B4-1', 'B4-3', 'B4-8'] }],
  ['B4-16 核：添付の行を落とす', ENTRY, [["  { key: 'attachments', labelKey: 'proplus.attachments.title', pathname: '/proplus/attachments' },\n", '']], { by: ['B4-1', 'B4-3', 'B4-8'] }],
  ['B4-17 核：予定の行をこの画面の行から外す', ENTRY, [["  { key: 'schedule', labelKey: 'proplus.feature.schedule.title', pathname: '/proplus/schedule' },\n", '']], { by: ['B4-1', 'B4-3', 'B4-8'] }],
  ['B4-18 核：旅行の id の形の確かめを外す（0・負・小数でも「記録を追加」が出る）', ENTRY, [["  if (route.kind !== 'id') return { proPlusRows: [], canAddRecord: false };\n", '']], { by: ['B4-5'] }],
  ['B4-19 核：旅行の id の読み方を、小数を切り捨てた後にする（1.5 が 1 になる）', ENTRY, [['parseRouteTripId(String(args.tripId))', 'parseRouteTripId(String(Math.trunc(args.tripId)))']], { by: ['B4-5'] }],
  ['B4-20 核：旅行の id が正しくなければ空の行だけ返し、「記録を追加」は通す', ENTRY, [["if (route.kind !== 'id') return { proPlusRows: [], canAddRecord: false };", "if (route.kind !== 'id') return { proPlusRows: [], canAddRecord: args.isPro && args.ended && !args.readOnly };"]], { by: ['B4-5'] }],
  ['B4-21 核：「記録を追加」の行き先の定数を変える', ENTRY, [["export const TRIP_RECORD_ADD_PATHNAME = '/trip-record-add';", "export const TRIP_RECORD_ADD_PATHNAME = '/trip-records-add';"]], { by: ['B4-7'] }],
  ['B4-22 核：Pro+ の行の行き先に「記録を追加」の画面を混ぜる', ENTRY, [["  { key: 'notes', labelKey: 'proplus.notes.title', pathname: '/proplus/notes' },", "  { key: 'notes', labelKey: 'proplus.notes.title', pathname: '/trip-record-add' as TripRecordsProPlusPathname },"]], { by: ['B4-1', 'B4-3', 'B4-7'] }],
  ['B4-23 核：行の引数を1つの物で使い回す（1つを書き換えると他へ移る）', ENTRY, [
    ['  const proPlusRows: TripRecordsProPlusRow[] = [];\n', '  const proPlusRows: TripRecordsProPlusRow[] = [];\n  const shared = routeTripParams(route);\n'],
    ['      const params = routeTripParams(route);\n', '      const params = shared;\n'],
  ], { by: ['B4-3'] }],

  // ── B4：画面（trip-records.tsx）の結線 ──
  ['B4-30 画面：Pro+ の行を出さない', TREC, [['{entry.proPlusRows.length > 0 && (', '{false && (']], { by: ['B4-S1'] }],
  ['B4-31 画面：Pro+ の見え方を固定の full で渡す（本番でも行が出る）', TREC, [['access: proPlusAccess,', "access: 'full',"]], { by: ['B4-S1'] }],
  ['B4-32 画面：Pro 以上かを固定の true で渡す', TREC, [['ended: archived, readOnly, isPro });', 'ended: archived, readOnly, isPro: true });']], { by: ['B4-S1'] }],
  ['B4-33 画面：旅行の id を経路の引数（parseInt）にする', TREC, [['tripId: trip.id,', 'tripId: id,']], { by: ['B4-S1'] }],
  ['B4-34 画面：終了かを固定の false で渡す', TREC, [['ended: archived, readOnly, isPro });', 'ended: false, readOnly, isPro });']], { by: ['B4-S1'] }],
  ['B4-35 画面：閲覧のみかを固定の false で渡す', TREC, [['ended: archived, readOnly, isPro });', 'ended: archived, readOnly: false, isPro });']], { by: ['B4-S1'] }],
  ['B4-36 画面：行を直書きの行き先（引数なし）で開く', TREC, [['onPress={() => router.push(row.href)}', "onPress={() => router.push('/proplus/notes')}"]], { by: ['B4-S1'] }],
  ['B4-37 画面：行を開く時に引数（tripId）を落とす', TREC, [['onPress={() => router.push(row.href)}', 'onPress={() => router.push({ pathname: row.href.pathname })}']], { by: ['B4-S1'] }],
  ['B4-38 画面：行を出す前に、画面でも hidden を比べる（判断が核と画面の2か所になる）', TREC, [['{entry.proPlusRows.length > 0 && (', "{proPlusAccess !== 'hidden' && entry.proPlusRows.length > 0 && ("]], { by: ['B4-S1'] }],
  ['B4-39 画面：行の題を直書きにする（辞書を通さない）', TREC, [['label={t(row.labelKey)}', 'label="memo"']], { by: ['B4-S1'] }],
  ['B4-40 画面：Pro+ のデータを読む（件数を出す下ごしらえ）', TREC, [['  const isPro = useIsPro();\n', '  const isPro = useIsPro();\n  const proPlusData = useProPlusData();\n']], { by: ['B4-S1'] }],
  ['B4-41 画面：Pro+ の見え方を取る hook を早い return の後ろへ回す（読み込み中に hook の数が変わる）', TREC, [
    ['  const proPlusAccess = useProPlusAccess();\n', ''],
    ['  const readOnly = isReadOnlyTrip(trip.id);\n', '  const readOnly = isReadOnlyTrip(trip.id);\n  const proPlusAccess = useProPlusAccess();\n'],
  ], { by: ['B4-S1'] }],
  ['B4-42 画面：手入力の「記録を追加」を、行き先を直書きして置く（核の定数 `TRIP_RECORD_ADD_PATHNAME` を通さない）', TREC, [
    ['      {readOnly && (\n        <ThemedText style={styles.note}>\n          {t(\'itemDetail.readOnlyNote\')}', "      {entry.canAddRecord && <SecondaryButton title=\"+\" onPress={() => router.push('/trip-record-add' as never)} />}\n      {readOnly && (\n        <ThemedText style={styles.note}>\n          {t('itemDetail.readOnlyNote')}"],
  ], { by: ['B4-S3'] }],
  ['B4-43 画面：useTrips を2回呼ぶ', TREC, [['  const { isReadOnlyTrip } = useTrips();\n', '  const { isReadOnlyTrip } = useTrips();\n  const { activeTrip } = useTrips();\n']], { by: ['B4-S2'] }],
  ['B4-44 画面：終了を解く道（restoreTrip）を取り出す', TREC, [['  const { isReadOnlyTrip } = useTrips();\n', '  const { isReadOnlyTrip, restoreTrip } = useTrips();\n']], { by: ['B4-S2'] }],
  ['B4-45 画面：終了した旅行の「旅行の編集・再開」のボタンの題を、終了の有無で変えない', TREC, [["title={archived ? t('tripRecords.button.editResume') : t('trip.action.edit')}", "title={t('trip.action.edit')}"]], { by: ['B4-S2'] }],
  ['B4-46 画面：無料版の案内（Pro の案内）の行き先を変える', TREC, [["onPress={() => router.push('/pro')}", "onPress={() => router.push('/pro-features')}"]], { by: ['B4-S2'] }],

  // ── B4：listPin の `h` の書き換え（前の単位の検品の小。`identifierWrites`） ──
  ['B4-50 listPin：保存の画面を開く例外から、`h` の書き換えの確かめを外す', STATIC, [["bindings.get('h') === 1 && hWrites.length === 0;", "bindings.get('h') === 1;"]], { by: ['B4-S4'] }],
  ['B4-51 listPin：代入を `=` だけにする（複合・論理の代入を見ない）', STATIC, [["n.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && n.operatorToken.kind <= ts.SyntaxKind.LastAssignment", 'n.operatorToken.kind === ts.SyntaxKind.EqualsToken']], { by: ['B4-S4'] }],
  ['B4-52 listPin：代入の範囲の初め（`=`）を外す', STATIC, [['n.operatorToken.kind >= ts.SyntaxKind.FirstAssignment', 'n.operatorToken.kind > ts.SyntaxKind.FirstAssignment']], { by: ['B4-S4'] }],
  ['B4-53 listPin：代入の範囲の終わり（`^=`）を外す', STATIC, [['n.operatorToken.kind <= ts.SyntaxKind.LastAssignment', 'n.operatorToken.kind < ts.SyntaxKind.LastAssignment']], { by: ['B4-S4'] }],
  ['B4-54 listPin：前置の `++`・`--` を見ない', STATIC, [['} else if (ts.isPrefixUnaryExpression(n) && step(n.operator)) {', '} else if (false) {']], { by: ['B4-S4'] }],
  ['B4-55 listPin：後置の `++`・`--` を見ない', STATIC, [['} else if (ts.isPostfixUnaryExpression(n) && step(n.operator)) {', '} else if (false) {']], { by: ['B4-S4'] }],
  ['B4-56 listPin：`--` を増減に数えない', STATIC, [['op === ts.SyntaxKind.PlusPlusToken || op === ts.SyntaxKind.MinusMinusToken', 'op === ts.SyntaxKind.PlusPlusToken']], { by: ['B4-S4'] }],
  ['B4-57 listPin：`++` を増減に数えない', STATIC, [['op === ts.SyntaxKind.PlusPlusToken || op === ts.SyntaxKind.MinusMinusToken', 'op === ts.SyntaxKind.MinusMinusToken']], { by: ['B4-S4'] }],
  ['B4-58 listPin：`delete h.x` を見ない', STATIC, [['} else if (ts.isDeleteExpression(n)) {', '} else if (false) {']], { by: ['B4-S4'] }],
  ['B4-59 listPin：`for (h in …)` を見ない', STATIC, [['(ts.isForInStatement(n) || ts.isForOfStatement(n)) && !ts.isVariableDeclarationList(n.initializer)', 'ts.isForOfStatement(n) && !ts.isVariableDeclarationList(n.initializer)']], { by: ['B4-S4'] }],
  ['B4-60 listPin：`for (h of …)` を見ない', STATIC, [['(ts.isForInStatement(n) || ts.isForOfStatement(n)) && !ts.isVariableDeclarationList(n.initializer)', 'ts.isForInStatement(n) && !ts.isVariableDeclarationList(n.initializer)']], { by: ['B4-S4'] }],
  ['B4-61 listPin：`for` の変数が宣言でない時だけ見る確かめを反転する', STATIC, [['&& !ts.isVariableDeclarationList(n.initializer)) {', '&& ts.isVariableDeclarationList(n.initializer)) {']], { by: ['B4-S4'] }],
  ['B4-62 listPin：`h` を丸ごと関数へ渡す呼び出し（Object.assign など）を見ない', STATIC, [["} else if (ts.isCallExpression(n) && !(ts.isIdentifier(n.expression) && n.expression.text === 'internalHref')) {", '} else if (false) {']], { by: ['B4-S4'] }],
  ['B4-63 listPin：`internalHref(h)` も書き換えとみなす（読むだけの変換を許さない）', STATIC, [["} else if (ts.isCallExpression(n) && !(ts.isIdentifier(n.expression) && n.expression.text === 'internalHref')) {", '} else if (ts.isCallExpression(n)) {']], { by: ['B4-S4'] }],
  ['B4-64 listPin：対象を包む括弧・`as`・`!` を外して読まない', STATIC, [['while (ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isNonNullExpression(e) || ts.isTypeAssertionExpression(e) || ts.isSatisfiesExpression(e)) e = e.expression;', 'while (false) e = e.expression;']], { by: ['B4-S4'] }],
  ['B4-65 listPin：`h.x = …` のプロパティを根まで見ない', STATIC, [['if (ts.isPropertyAccessExpression(e) || ts.isElementAccessExpression(e)) return hits(e.expression);', 'if (ts.isElementAccessExpression(e)) return hits(e.expression);']], { by: ['B4-S4'] }],
  ['B4-66 listPin：`h[\'x\'] = …` の添字を根まで見ない', STATIC, [['if (ts.isPropertyAccessExpression(e) || ts.isElementAccessExpression(e)) return hits(e.expression);', 'if (ts.isPropertyAccessExpression(e)) return hits(e.expression);']], { by: ['B4-S4'] }],
  ['B4-67 listPin：分割代入 `[h] = …` を見ない', STATIC, [['if (ts.isArrayLiteralExpression(e)) return e.elements.some((x) => hits(x));', 'if (false) return e.elements.some((x) => hits(x));']], { by: ['B4-S4'] }],
  ['B4-68 listPin：分割代入 `({ h } = …)`（省略形）を見ない', STATIC, [['ts.isShorthandPropertyAssignment(p) ? p.name.text === name :', 'ts.isShorthandPropertyAssignment(p) ? false :']], { by: ['B4-S4'] }],
  ['B4-69 listPin：分割代入 `({ a: h } = …)` を見ない', STATIC, [['ts.isPropertyAssignment(p) ? hits(p.initializer) :', 'ts.isPropertyAssignment(p) ? false :']], { by: ['B4-S4'] }],
  ['B4-70 listPin：分割代入 `({ ...h } = …)` を見ない', STATIC, [['ts.isSpreadAssignment(p) ? hits(p.expression) : false', 'ts.isSpreadAssignment(p) ? false : false']], { by: ['B4-S4'] }],
  ['B4-71 listPin：分割代入 `[...h] = …` を見ない', STATIC, [['if (ts.isSpreadElement(e)) return hits(e.expression);', 'if (false) return hits(e.expression);']], { by: ['B4-S4'] }],
  ['B4-73 listPin：対象が `h` そのものの時を見ない', STATIC, [['if (ts.isIdentifier(e)) return e.text === name;', 'if (ts.isIdentifier(e)) return false;']], { by: ['B4-S4'] }],
  ['B4-74 listPin：対象の名前を比べない（どの名前への代入も `h` への代入とみなす）', STATIC, [['if (ts.isIdentifier(e)) return e.text === name;', 'if (ts.isIdentifier(e)) return true;']], { by: ['B4-S4'] }],

  // ── B6：記録の追加の画面（核・hook・印・画面・Web 版・入口・辞書・`identifierWrites` の新しい枝） ──
  // 核：入口（門）
  ['B6-01 核：無料版も出す（Pro 以上の確かめと閲覧のみの確かめを両方外す）', C6, [
    ['  const readOnly = isTripReadOnly(args.isPro, trip.id, null);\n', '  const readOnly = false;\n'],
    ['ended: isEndedTrip(trip.archived_at), readOnly, isPro: args.isPro });', 'ended: isEndedTrip(trip.archived_at), readOnly, isPro: true });'],
  ], { by: ['B6-5', 'B6-H2'] }],
  ['B6-02 核：終了していない旅行も出す（終了の確かめを外す）', C6, [['ended: isEndedTrip(trip.archived_at), readOnly, isPro: args.isPro });', 'ended: true, readOnly, isPro: args.isPro });']], { by: ['B6-5', 'B6-H2'] }],
  ['B6-03 核：経路の引数が正しくなくても旅行を探す（形の確かめを外す）', C6, [["  if (args.route.kind !== 'id') return { kind: 'notFound' };\n", '']], { by: ['B6-5', 'B6-H2'] }],
  ['B6-04 核：行が無い（旅行が null）時の確かめを外す', C6, [["if (args.load.status === 'failed' || args.load.trip === null) return { kind: 'notFound' };", "if (args.load.status === 'failed') return { kind: 'notFound' };"]], { by: ['B6-5'] }],
  ['B6-05 核：別の旅行の古い結果（id が違う行）を使う', C6, [["  if (trip.id !== args.route.id) return { kind: 'loading' };\n", '']], { by: ['B6-5'] }],
  ['B6-06 核：読み込みの結果の旅行 id を比べない（古い結果を今の旅行の結果と見る）', C6, [['args.result === null || args.result.id !== args.id', 'args.result === null']], { by: ['B6-5'] }],
  // 核：記録日
  ['B6-10 核：期間より後の日も許す', C6, [["  if (range.max !== null && date > range.max) return { ok: false, reason: 'afterMax' };\n", '']], { by: ['B6-3', 'B6-8', 'B6-H7'] }],
  ['B6-11 核：期間より前の日も許す', C6, [["  if (range.min !== null && date < range.min) return { ok: false, reason: 'beforeMin' };\n", '']], { by: ['B6-3', 'B6-8', 'B6-H7'] }],
  ['B6-12 核：期間の終わりの日（含む）を許さない', C6, [["if (range.max !== null && date > range.max) return", "if (range.max !== null && date >= range.max) return"]], { by: ['B6-3'] }],
  ['B6-13 核：期間の初めの日（含む）を許さない', C6, [["if (range.min !== null && date < range.min) return", "if (range.min !== null && date <= range.min) return"]], { by: ['B6-3'] }],
  ['B6-14 核：既定の日を終了日でなく開始日にする', C6, [['  return range.max ?? range.min;\n', '  return range.min ?? range.max;\n']], { by: ['B6-2'] }],
  ['B6-15 核：終了日がある旅行の範囲の終わりを今日にする（期間の外の今日が選べる）', C6, [['  if (end !== null) return { min: start, max: end };\n', '  if (end !== null) return { min: start, max: normalizeEntryDate(todayKey) ?? end };\n']], { by: ['B6-1', 'B6-2'] }],
  ['B6-16 核：壊れた期間（開始日が終了日より後）を使う', C6, [['  if (start !== null && end !== null && start > end) {\n', '  if (false) {\n']], { by: ['B6-1'] }],
  ['B6-17 核：日付を動かす時に範囲を見ない（期間の外へ出る）', C6, [['return next !== null && checkRecordDate(next, range).ok ? next : date;', 'return next !== null ? next : date;']], { by: ['B6-4'] }],
  ['B6-18 核：日付を動かす向きが逆', C6, [['Number(base.slice(8, 10)) + delta', 'Number(base.slice(8, 10)) - delta']], { by: ['B6-4'] }],
  ['B6-19 核：曜日が1日ずれる', C6, [['weekday: probe.getUTCDay()', 'weekday: (probe.getUTCDay() + 1) % 7']], { by: ['B6-4'] }],
  // 核：レート
  ['B6-20 核：旅行のレートが使えるかの判定を反転する（使えない時に旅行のレートを使う）', C6, [["  if (isSavableRate(resolved.rate)) return { kind: 'trip', resolved };\n", "  if (!isSavableRate(resolved.rate)) return { kind: 'trip', resolved };\n"]], { by: ['B6-6', 'B6-7'] }],
  ['B6-21 核：最後の自動の値の通貨の組を比べない（別の組の値を初期値にする：INV-22）', C6, [['stored !== null && stored.local === resolved.basis.local && stored.home === resolved.basis.home ?', 'stored !== null ?']], { by: ['B6-6'] }],
  ['B6-22 核：手動の旅行にも最後の自動の値を初期値として出す', C6, [["const stored = resolved.mode === 'auto' ? readAutoRate(trip) : null;", 'const stored = readAutoRate(trip);']], { by: ['B6-6'] }],
  ['B6-23 核：この記録だけのレートの出所を自動にする（手入力なのに自動の出所が付く）', C6, [["    provenance: { source: 'manual', date: null, provider: null, fetchedAt: null },\n    mode: 'manual',", "    provenance: { source: 'auto', date: null, provider: null, fetchedAt: null },\n    mode: 'manual',"]], { by: ['B6-6', 'B6-7', 'B6-H6'] }],
  ['B6-24 核：レートが要らない旅行でもレートの欄を読む', C6, [["  if (plan.kind === 'perRecord') {\n    rateParse", "  if (plan.kind !== 'domestic') {\n    rateParse"]], { by: ['B6-7'] }],
  // 核：欄の検査と保存する値
  ['B6-30 核：金額の小数の桁を通貨の桁で止めない', C6, [['maxFractionDigits: addAmountDecimals(trip, plan),', 'maxFractionDigits: 10,']], { by: ['B6-8'] }],
  ['B6-31 核：メモの前後の空白を取らない', C6, [['const memo = fields.memo.trim();', 'const memo = fields.memo;']], { by: ['B6-7'] }],
  ['B6-32 核：保存の直前の基準通貨の確認に、画面が換算に使った通貨でなく旅行の入れる通貨を渡す', C6, [['expectedHome: resolved.basis.home,', 'expectedHome: trip.base_currency,']], { by: ['B6-7', 'B6-H1'] }],
  ['B6-33 核：記録日が正しくなくても保存する値を作る', C6, [['  if (amountOk && dateCheck.ok) {\n', '  if (amountOk) {\n']], { by: ['B6-8', 'B6-H7'] }],
  ['B6-34 核：レートが無くても保存してよい（hasRate を常に真にする）', C6, [['const hasRate = domestic || effectiveRate > 0;', 'const hasRate = true;']], { by: ['B6-8'] }],
  // 核：保存の結果と文
  ['B6-40 核：実行中（busy）を保存した扱いにする', C6, [["return result.busy === true ? { kind: 'busy' } : { kind: 'saved' };", "return { kind: 'saved' };"]], { by: ['B6-9', 'B6-H3'] }],
  ['B6-41 核：基準通貨の食い違いを「その他」にする', C6, [["if (e.code === 'trip_home_changed' && e.reason === 'changed') return { kind: 'failed', reason: 'changed' };", "if (e.code === 'trip_home_changed' && e.reason === 'changed') return { kind: 'failed', reason: 'other' };"]], { by: ['B6-9', 'B6-H5'] }],
  ['B6-42 核：旅行の状態を確かめられなかった時（unreadable）の文を、終了した旅行の文（readOnly）にする', C6, [["if (outcome.reason === 'unreadable') return 'tripRecordAdd.blocked.unreadable';", "if (outcome.reason === 'unreadable') return 'tripRecordAdd.blocked.readOnly';"]], { by: ['B6-9', 'B6-H5'] }],
  ['B6-43 核：件数の上限の文を、終了した旅行の文にする', C6, [["    return 'saveLimit.title';\n", "    return 'tripRecordAdd.blocked.readOnly';\n"]], { by: ['B6-9', 'B6-H5'] }],
  ['B6-44 核：書き込み後の再読み込みの失敗を握らず投げる（記録は入ったのに保存失敗の扱いになり、二重に保存される）', C6, [["  } catch {\n    warn('[trip-record-add: reload after write failed]');\n  }", "  } catch (e) {\n    warn('[trip-record-add: reload after write failed]');\n    throw e;\n  }"]], { by: ['B6-10', 'B6-H4'] }],
  ['B6-45 核：再読み込みの失敗を記録に残さない（警告を出さない）', C6, [["    warn('[trip-record-add: reload after write failed]');\n", '']], { by: ['B6-10', 'B6-H4'] }],
  // hook
  ['B6-50 hook：保存の直列化の印を、保存ごとの新しい印にする（印を共有しない）', H6, [['        saving: deps.mark,\n', '        saving: { current: false },\n']], { by: ['B6-H3', 'B6-S4'] }],
  ['B6-51 hook：hook が流れへ渡す印を、描画ごとの新しい印にする', H6, [['mark: HISTORY_SAVE_MARK,', 'mark: { current: false },']], { by: ['B6-H3', 'B6-S4'] }],
  ['B6-52 hook：印の持ち主（モジュールの印）が、いつも「実行中」になっている', M6, [['export const HISTORY_SAVE_MARK: { current: boolean } = { current: false };', 'export const HISTORY_SAVE_MARK: { current: boolean } = { current: true };']], { by: ['B6-H1', 'B6-S4'] }],
  ['B6-53 hook：再読み込みの失敗を握らない（`reloadQuietly` を通さない）', H6, [['reloadAfterWrite: () => reloadQuietly(deps.reload, deps.warn),', 'reloadAfterWrite: () => deps.reload(),']], { by: ['B6-H4', 'B6-S4'] }],
  ['B6-54 hook：保存できた後の2回目を受け付ける', H6, [["if (trip === null || doneRef.current) return { kind: 'busy' };", "if (trip === null) return { kind: 'busy' };"]], { by: ['B6-H3', 'B6-S4'] }],
  ['B6-55 hook：保存できたことを覚えない', H6, [["        if (outcome.kind === 'saved') doneRef.current = true;\n", '']], { by: ['B6-H3', 'B6-S4'] }],
  ['B6-56 hook：経路の引数が正しくない時に、別の旅行（先頭の行）を読む', H6, [['  const id = routeTripToRead(route);\n', '  const id = routeTripToRead(route) ?? 1;\n']], { by: ['B6-H2', 'B6-S1'] }],
  ['B6-57 hook：Free でも通る（流れへ渡す isPro を真にする）', H6, [['        isPro: deps.isPro,\n', '        isPro: true,\n']], { by: ['B6-H5'] }],
  ['B6-58 hook：件数の上限を見ない', H6, [['canSave: (count) => canSaveEntry(deps.isPro, count),', 'canSave: () => true,']], { by: ['B6-H5'] }],
  ['B6-59 hook：読み込みの結果を、画面を閉じた後も状態へ入れる（then の alive の確かめを外す）', H6, [["      .then((row) => alive && setResult({ id, status: 'ready', trip: row }))", "      .then((row) => setResult({ id, status: 'ready', trip: row }))"]], { by: ['B6-H8'] }],
  ['B6-60 hook：効果の後始末で alive を戻さない', H6, [['    return () => {\n      alive = false;\n    };', '    return () => {};']], { by: ['B6-H8'] }],
  ['B6-61 hook：使用中の旅行の一覧（useTrips）を使う', H6, [["import { useIsPro } from '@/hooks/use-purchases';\n", "import { useIsPro } from '@/hooks/use-purchases';\nimport { useTrips } from '@/hooks/use-trips';\n"]], { by: ['B6-S2'] }],
  ['B6-62 hook：使用中の旅行を選ぶ道（setActiveTrip）を取り込む', H6, [["import { getTripById } from '@/db/queries/trips';", "import { getTripById, setActiveTrip } from '@/db/queries/trips';"]], { by: ['B6-S2'] }],
  ['B6-63 hook：再読み込みの時に旅行の行へ書く（UPDATE trips）', H6, [['    if (id === null) return;\n    const row = await getTripById(db, id);\n', "    if (id === null) return;\n    await db.runAsync('UPDATE trips SET is_active = 1 WHERE id = ?', id);\n    const row = await getTripById(db, id);\n"]], { by: ['B6-S2', 'B6-H1'] }],
  ['B6-64 hook：保存の流れを別名で持つ（呼び手が増える道）', H6, [['function warnLine(message: string): void {', 'export const saveAgain = saveHistoryEntryToTrip;\n\nfunction warnLine(message: string): void {']], { by: ['B6-S3'] }],
  ['B6-65 旅行の記録の画面：保存の流れを別の場所から呼ぶ（呼び手が2か所になる）', TREC, [['  const isPro = useIsPro();\n', '  const isPro = useIsPro();\n  void saveHistoryEntryToTrip({} as never, {} as never, {} as never);\n']], { by: ['B6-S3'] }],
  // 画面・Web 版・入口・辞書
  ['B6-70 画面：保存ボタンを核の検査に関係なく押せる', S6, [['          disabled={!canSave}\n', '          disabled={false}\n']], { by: ['B6-S1'] }],
  ['B6-71 画面：この記録だけのレートの欄を常に出す', S6, [["{plan.kind === 'perRecord' && (", '{true && (']], { by: ['B6-S1'] }],
  ['B6-72 画面：保存を終えた後の2回目（実行中）にも失敗の文を出す（記録は入っているのに「保存できませんでした」と出る）', S6, [["    if (outcome.kind === 'busy' && savedRef.current) return;\n", '']], { by: ['B6-S1'] }],
  ['B6-73 画面：日付を動かす時に範囲を渡さない（期間の外へ出る）', S6, [['stepRecordDate(date, 1, add.range)', 'stepRecordDate(date, 1, { min: null, max: null })']], { by: ['B6-S1'] }],
  ['B6-74 画面：経路の引数を数に変えて hook へ渡す（形の違う引数が数になる）', S6, [['useTripRecordAdd(params.tripId)', 'useTripRecordAdd(Number(params.tripId))']], { by: ['B6-S1'] }],
  ['B6-75 画面：「追加できません」の文を日本語の直書きにする', S6, [["t('tripRecordAdd.notAllowed')", "'この旅行には追加できません'"]], { by: ['B6-S1', 'B6-S6'] }],
  ['B6-76 画面：保存できた時も写真を消す', S6, [['      if (!savedRef.current) void removeCreatedFiles();\n', '      void removeCreatedFiles();\n']], { by: ['B6-S1'] }],
  ['B6-77 画面：保存の値に核の検査の結果でなく別の値を渡す', S6, [['    const input = photo !== null ? { ...evaluation.input, imageUri: photo } : evaluation.input;\n', '    const input = { ...evaluation.input, entryDate: undefined, imageUri: photo ?? undefined };\n']], { by: ['B6-S1'] }],
  ['B6-78 Web 版：本体の hook（DB を使う）を取り込む', W6, [["import { ThemedText } from '@/components/themed-text';\n", "import { ThemedText } from '@/components/themed-text';\nimport { useTripRecordAdd } from '@/hooks/use-trip-record-add';\n"]], { by: ['B6-S2', 'B6-S6'] }],
  ['B6-79 経路：Stack に登録しない', LAYOUT, [[`          <Stack.Screen name="trip-record-add" options={{ headerShown: true, title: t('nav.tripRecordAdd'), headerBackTitle: t('nav.tripRecords') }} />\n`, '']], { by: ['B6-S6'] }],
  ['B6-80 旅行の記録の画面：「記録を追加」を無料版にも出す', TREC, [['{entry.canAddRecord && (', '{(entry.canAddRecord || !isPro) && (']], { by: ['B6-S7'] }],
  ['B6-81 旅行の記録の画面：「記録を追加」へ旅行の id を渡さない', TREC, [['pathname: TRIP_RECORD_ADD_PATHNAME, params: { tripId: String(trip.id) } })', 'pathname: TRIP_RECORD_ADD_PATHNAME, params: {} })']], { by: ['B6-S7'] }],
  ['B6-82 旅行の記録の画面：「記録を追加」へ経路の引数の id（params.id）を渡す', TREC, [['params: { tripId: String(trip.id) } })}\n        />', 'params: { tripId: String(id) } })}\n        />']], { by: ['B6-S7'] }],
  ['B6-83 辞書：ドイツ語から「終了した旅行へは足せない」の文のキーを外す', 'src/i18n/dict/de.ts', [["  'tripRecordAdd.blocked.readOnly':", "  'tripRecordAdd.blocked.readOnlyX':"]], { by: ['B6-9', 'B6-S6'], dict: true }],
  // `identifierWrites`（H-X25 5-B B6 の検品の小：`new` の引数・タグ付きテンプレートの埋め込み）
  ['B6-90 listPin：`new Foo(h)` を見ない', STATIC, [['    } else if (ts.isNewExpression(n)) {\n', '    } else if (false) {\n']], { by: ['B4-S4'] }],
  ['B6-91 listPin：`new Foo(...h)` の展開を外して読まない', STATIC, [['      for (const a of n.arguments ?? []) {\n        const x = unwrap(ts.isSpreadElement(a) ? a.expression : a);', '      for (const a of n.arguments ?? []) {\n        const x = unwrap(a);']], { by: ['B4-S4'] }],
  ['B6-92 listPin：`new Foo((h as any))` の括弧・`as` を外して読まない', STATIC, [['      for (const a of n.arguments ?? []) {\n        const x = unwrap(ts.isSpreadElement(a) ? a.expression : a);', '      for (const a of n.arguments ?? []) {\n        const x = ts.isSpreadElement(a) ? a.expression : a;']], { by: ['B4-S4'] }],
  ['B6-93 listPin：引数の無い `new Foo` で落ちる（`arguments ?? []` を外す）', STATIC, [['for (const a of n.arguments ?? []) {', 'for (const a of n.arguments) {']], { by: ['B4-S4'] }],
  ['B6-94 listPin：タグ付きテンプレート `tag`${h}`` を見ない', STATIC, [['    } else if (ts.isTaggedTemplateExpression(n) && ts.isTemplateExpression(n.template)) {\n', '    } else if (false) {\n']], { by: ['B4-S4'] }],
  ['B6-95 listPin：タグ付きテンプレートの埋め込みの括弧・`as` を外して読まない', STATIC, [['        const x = unwrap(span.expression);\n', '        const x = span.expression;\n']], { by: ['B4-S4'] }],
  ['B6-96 listPin：タグ付きテンプレートの2つ目以降の埋め込みを見ない', STATIC, [['for (const span of n.template.templateSpans) {', 'for (const span of n.template.templateSpans.slice(0, 1)) {']], { by: ['B4-S4'] }],
  // ── B6 の独立検品の直し：保存の途中で閉じた時の写真（中-1）・入力したまま戻る時の確認（小-1） ──
  ['B6-100 画面：写真を台帳から外す処理を、保存を待った後へ動かす（待つ間に閉じると、保存される記録の写真が消える）', S6, [['    createdFilesRef.current = [];\n    const outcome = await add.save(input);\n', '    const outcome = await add.save(input);\n    createdFilesRef.current = [];\n']], { by: ['B6-S8'] }],
  ['B6-101 画面：写真を台帳から外す処理を消す（保存の途中で閉じると写真が消える）', S6, [['    createdFilesRef.current = [];\n    const outcome = await add.save(input);\n', '    const outcome = await add.save(input);\n']], { by: ['B6-S8'] }],
  ['B6-102 画面：保存されなかった時に台帳へ戻す処理を消す（断られた後、閉じても下書きの写真が残る）', S6, [['    createdFilesRef.current = photo !== null ? [photo] : [];\n', '']], { by: ['B6-S8'] }],
  ['B6-103 画面：保存されなかった時に台帳へ戻すのを空にする（戻したつもりで写真を戻さない）', S6, [['createdFilesRef.current = photo !== null ? [photo] : [];', 'createdFilesRef.current = [];']], { by: ['B6-S8'] }],
  ['B6-104 画面：台帳へ戻す処理を、実行中の早い return の後ろへ動かす（実行中の時は戻らない）', S6, [
    ['    createdFilesRef.current = photo !== null ? [photo] : [];\n', ''],
    ["    if (outcome.kind === 'busy' && savedRef.current) return;\n", "    if (outcome.kind === 'busy' && savedRef.current) return;\n    createdFilesRef.current = photo !== null ? [photo] : [];\n"],
  ], { by: ['B6-S8'] }],
  ['B6-110 画面：戻る時の確認を出さない（常に素通し）', S6, [['      if (allowLeaveRef.current) return;\n', '      return;\n']], { by: ['B6-S9'] }],
  ['B6-111 画面：何も入力していなくても確認を出す', S6, [['      if (!hasDraft) return;\n', '']], { by: ['B6-S9'] }],
  ['B6-112 画面：保存できた後も確認を出す（離れる前に確認を止めない）', S6, [['      savedRef.current = true;\n      allowLeaveRef.current = true;\n', '      savedRef.current = true;\n']], { by: ['B6-S9'] }],
  ['B6-113 画面：保存の途中の戻るを止める（保存の呼び出しが返らない時に、画面から出られなくなる）', S6, [['      if (add.saving) {\n        leftRef.current = true;\n        return;\n      }\n', '      if (add.saving) {\n        e.preventDefault();\n        return;\n      }\n']], { by: ['B6-S9', 'B6-S10'] }],
  ['B6-114 画面：「破棄して移動」で確認を止めない（離れる操作がまた確認に捕まる）', S6, [['        () => {\n          allowLeaveRef.current = true;\n', '        () => {\n']], { by: ['B6-S9'] }],
  ['B6-115 画面：「破棄して移動」で離れる操作を実行しない', S6, [['          navigation.dispatch(e.data.action);\n', '']], { by: ['B6-S9'] }],
  ['B6-116 画面：入力がある間もスワイプバックを有効にする', S6, [['gestureEnabled: !(hasDraft || add.saving)', 'gestureEnabled: true']], { by: ['B6-S9'] }],
  ["B6-117 画面：確認の本文を日本語の直書きにする（辞書を通さない）", 'src/lib/discard-confirm.ts', [["body: 'itemEdit.alert.discard.body'", "body: '保存していない変更があります。'"]], { by: ['B6-S9', 'B6-S6'] }],
  ['B6-118 画面：確認の基準を、開いた時の値でなく今の値にする（何を変えても確認が出ない）', S6, [['initial: { rateText: initialRateText, date: initialDate } });', 'initial: { rateText, date } });']], { by: ['B6-S9'] }],
  ['B6-119 画面：確認の判断を画面で書く（核の hasAddDraft を使わない）', S6, [['const hasDraft = hasAddDraft({ fields: { amountText, rateText, memo, category, isPurchased, date }, photoUri, initial: { rateText: initialRateText, date: initialDate } });', "const hasDraft = amountText !== '';"]], { by: ['B6-S9'] }],
  ['B6-120 核：写真を入力と数えない', C6, [['fields.isPurchased || photoUri !== null || fields.date !== initial.date', 'fields.isPurchased || fields.date !== initial.date']], { by: ['B6-12'] }],
  ['B6-121 核：記録日の違いを入力と数えない', C6, [[' || fields.date !== initial.date || fields.rateText', ' || fields.rateText']], { by: ['B6-12'] }],
  ['B6-122 核：この記録だけのレートの違いを入力と数えない', C6, [[' || fields.rateText !== initial.rateText;', ';']], { by: ['B6-12'] }],
  ['B6-123 核：金額を入力と数えない', C6, [["return fields.amountText !== '' || fields.memo !== ''", "return fields.memo !== ''"]], { by: ['B6-12'] }],
  ['B6-124 核：空白だけのメモを入力と数えない', C6, [["|| fields.memo !== '' ||", "|| fields.memo.trim() !== '' ||"]], { by: ['B6-12'] }],
  ['B6-125 核：購入済みを入力と数えない', C6, [['|| fields.category !== null || fields.isPurchased || photoUri', '|| fields.category !== null || photoUri']], { by: ['B6-12'] }],
  ['B6-126 核：いつも入力ありとする', C6, [["  return fields.amountText !== '' ||", "  return true || fields.amountText !== '' ||"]], { by: ['B6-12'] }],
  // 保存の途中に画面から離れた後（B6-S9・B6-S10）：素通しの枝・「破棄して移動」で離れた印を立てる・保存が終わっても戻らない・写真はその場で消す・知らせは出す
  ['B6-127 画面：保存の途中の素通しで離れた印を立てない（離れた後に保存が終わると、戻る・置き換えを重ねる）', S6, [['      if (add.saving) {\n        leftRef.current = true;\n        return;\n      }\n', '      if (add.saving) {\n        return;\n      }\n']], { by: ['B6-S9', 'B6-S10'] }],
  ['B6-128 画面：「破棄して移動」で離れた印を立てない（保存が始まった直後の確認から離れると、保存が終わった後に戻るを重ねる）', S6, [['          allowLeaveRef.current = true;\n          leftRef.current = true;\n', '          allowLeaveRef.current = true;\n']], { by: ['B6-S9', 'B6-S10'] }],
  ['B6-129 画面：保存できた分岐で、離れた印を見ずに戻る（離れた後に保存が終わると二重に戻る）', S6, [['      if (leftRef.current) return;\n', '']], { by: ['B6-S9', 'B6-S10'] }],
  ['B6-130 画面：保存できた分岐の離れた印の確かめを、戻る・置き換えの後ろへ動かす（戻った後に確かめても遅い）', S6, [[
    "      if (leftRef.current) return;\n      if (router.canGoBack()) router.back();\n      else router.replace({ pathname: '/trip-records', params: { id: String(trip.id) } });\n",
    "      if (router.canGoBack()) router.back();\n      else router.replace({ pathname: '/trip-records', params: { id: String(trip.id) } });\n      if (leftRef.current) return;\n",
  ]], { by: ['B6-S9', 'B6-S10'] }],
  ['B6-131 画面：離れた後に保存されなかった時、下書きの写真をその場で消さない（画面を閉じる時の後片付けは済んでいて、写真が残る）', S6, [['    if (leftRef.current && !savedRef.current) void removeCreatedFiles();\n', '']], { by: ['B6-S10'] }],
  ['B6-132 画面：離れた後の写真の後片付けで、前に保存できていたか（savedRef）を見ない（保存した記録の写真を消す）', S6, [['if (leftRef.current && !savedRef.current) void removeCreatedFiles();', 'if (leftRef.current) void removeCreatedFiles();']], { by: ['B6-S10'] }],
  ['B6-133 画面：画面が閉じる時に離れた印を立てない（beforeRemove を通らない閉じ方では、保存が終わると戻る）', S6, [['    return () => {\n      leftRef.current = true;\n    };\n', '    return () => {};\n']], { by: ['B6-S10'] }],
  ['B6-134 画面：画面が出た時に離れた印を戻さない（開発の効果の再実行で立ったままになる。本番では結果が同じ＝文の形だけを見張る）', S6, [['    leftRef.current = false;\n    return () => {\n', '    return () => {\n']], { by: ['B6-S10'] }],
  ['B6-135 画面：離れた後は、断られた・失敗した時の知らせを出さない（黙って記録が入らないままになる）', S6, [['    const key = addOutcomeMessageKey(outcome);\n', '    if (leftRef.current) return;\n    const key = addOutcomeMessageKey(outcome);\n']], { by: ['B6-S10'] }],
  ['B6-136 画面：保存を待った後に、画面の state を触る（離れた後の画面の state）', S6, [['    const outcome = await add.save(input);\n', '    const outcome = await add.save(input);\n    setPhotoOpen(false);\n']], { by: ['B6-S10'] }],
  // ── H-X25 5-B の通しの独立監査の直し：中-1（終了した旅行の「場所〈買い物マップ〉」への入口）・中-2（予定 ↔ 地図の片道）・小-1（実行中の保存の知らせ）・小（印のコメントの決定） ──
  // 中-1：旅行の記録の画面の Pro+ の行に「場所」（買い物マップ）を足した（核の表）
  ['B4-80 核：場所（買い物マップ）の行を落とす（終了した旅行の場所へ入る道が無くなる）', ENTRY, [["  { key: 'map', labelKey: 'proplus.feature.map.title', pathname: '/proplus/map' },\n", '']], { by: ['B4-1', 'B4-3', 'B4-8', 'B4-9'] }],
  ['B4-81 核：場所の行の行き先を予定の画面にする', ENTRY, [["labelKey: 'proplus.feature.map.title', pathname: '/proplus/map' }", "labelKey: 'proplus.feature.map.title', pathname: '/proplus/schedule' }"]], { by: ['B4-1', 'B4-3', 'B4-9'] }],
  ['B4-82 核：場所の行の題を予定の題にする', ENTRY, [["key: 'map', labelKey: 'proplus.feature.map.title'", "key: 'map', labelKey: 'proplus.feature.schedule.title'"]], { by: ['B4-1', 'B4-3', 'B4-8'] }],
  ['B4-83 核：場所の行を予定の前へ入れ替える', ENTRY, [[
    "  { key: 'schedule', labelKey: 'proplus.feature.schedule.title', pathname: '/proplus/schedule' },\n  { key: 'map', labelKey: 'proplus.feature.map.title', pathname: '/proplus/map' },\n",
    "  { key: 'map', labelKey: 'proplus.feature.map.title', pathname: '/proplus/map' },\n  { key: 'schedule', labelKey: 'proplus.feature.schedule.title', pathname: '/proplus/schedule' },\n",
  ]], { by: ['B4-1', 'B4-3'] }],
  // 中-2(a)：予定の編集。既存の予定を { id } だけで開いた時、地図の導線・期間の外の警告は予定自身の旅行（フォームの旅行）から
  ['B2b-70 予定の画面：地図の導線の旅行を固定した旅行（経路の旅行・無ければ使用中の旅行）へ戻す（終了した旅行の既存の予定で「地図で開く」が出ない）', EEDIT, [["placeMapHref(draft.placeId, data.places, tripId, activeTripId)", "placeMapHref(draft.placeId, data.places, openedTripId, activeTripId)"]], { by: ['B2b-15', 'router.push：引数は固定の文字'] }],
  ['B2b-71 予定の画面：フォームの旅行の行を読み直さない（終了した旅行の既存の予定で、期間の外の警告が出ない）', EEDIT, [["useOpenedTrip(eventFormTripRoute({ formTripId: tripId, activeTrip, loaded: openedLoad }))", "useOpenedTrip({ kind: 'none' })"]], { by: ['B2b-15'] }],
  ['B2b-72 予定の画面：読み直した旅行の行を、フォームの旅行の行へ入れない', EEDIT, [["loaded: openedLoad, also: formTripLoad });", "loaded: openedLoad });"]], { by: ['B2b-15'] }],
  ['B2b-73 フォームの旅行の行：予定自身の旅行を読んだ行（also）を見ない', ECORE, [["for (const load of [args.loaded, args.also ?? OPENED_TRIP_IDLE]) {", "for (const load of [args.loaded]) {"]], { by: ['B2b-19', 'B2b-20'] }],
  ['B2b-74 フォームの旅行の行を読む経路：いつも読まない（none）', ECORE, [["  return eventFormTrip(args) !== null ? ROUTE_TRIP_NONE : { kind: 'id', id: args.formTripId };", '  return ROUTE_TRIP_NONE;']], { by: ['B2b-19', 'B2b-20'] }],
  ['B2b-75 フォームの旅行の行を読む経路：いつも読む（行が揃っていても読み直す）', ECORE, [["  return eventFormTrip(args) !== null ? ROUTE_TRIP_NONE : { kind: 'id', id: args.formTripId };", "  return { kind: 'id', id: args.formTripId };"]], { by: ['B2b-19', 'B2b-21'] }],
  ['B2b-76 フォームの旅行の行を読む経路：使用中の旅行の行を見ない（使用中の旅行の予定でも読み直す）', ECORE, [["  return eventFormTrip(args) !== null ? ROUTE_TRIP_NONE", "  return eventFormTrip({ formTripId: args.formTripId, activeTrip: null, loaded: args.loaded }) !== null ? ROUTE_TRIP_NONE"]], { by: ['B2b-19', 'B2b-21'] }],
  // 中-2(b)：場所の編集の「この場所の予定」。場所自身の旅行で数え、使用中と違う時は行き先へ tripId を足す
  ['B2b-77 この場所の予定：場所の旅行を使わず使用中の旅行で数える', NAVCORE, [["  const tripId = args.placeTripId ?? args.activeTripId;", "  const tripId = args.activeTripId;"]], { by: ['B2b-22'] }],
  ['B2b-78 この場所の予定：旅行を持たない場所（null）を空にする（今まで通り使用中の旅行で数えない）', NAVCORE, [["  const tripId = args.placeTripId ?? args.activeTripId;", "  const tripId = args.placeTripId === undefined ? args.activeTripId : args.placeTripId;"]], { by: ['B2b-22'] }],
  ['B2b-79 予定の画面への行き先：使用中と同じ旅行でも tripId を足す（経路の無い利用の値が変わる）', NAVCORE, [["  if (tripId !== null && tripId !== activeTripId) return { pathname: SCHEDULE_PATHNAME,", "  if (tripId !== null) return { pathname: SCHEDULE_PATHNAME,"]], { by: ['B2b-22', 'B2b-23'] }],
  ['B2b-80 予定の画面への行き先：使用中と違う旅行でも tripId を足さない（終了した旅行の予定が片道になる）', NAVCORE, [["  if (tripId !== null && tripId !== activeTripId) return { pathname: SCHEDULE_PATHNAME,", "  if (tripId === undefined) return { pathname: SCHEDULE_PATHNAME,"]], { by: ['B2b-22', 'B2b-23'] }],
  ['B2b-81 予定の画面への行き先：tripId を文字にしない', NAVCORE, [["event: e.id, tripId: String(tripId) } };", "event: e.id, tripId: tripId as unknown as string } };"]], { by: ['B2b-22', 'B2b-23'] }],
  ['B2b-82 この場所の予定：行き先へ使用中の旅行を渡さない（場所の旅行の行き先にも tripId が付かない）', NAVCORE, [["href: scheduleHref(e, tripId, args.activeTripId),", "href: scheduleHref(e, tripId),"]], { by: ['B2b-22'] }],
  ['B2b-83 場所の画面：「この場所の予定」へ場所の旅行を渡さない', PEDIT, [[" placeTripId: tripId,", ""]], { by: ['B2b-16', '場所の画面：「この場所の予定」'] }],
  ['B2b-84 場所の画面：「この場所の予定」の旅行を使用中の旅行にする', PEDIT, [["placeTripId: tripId,", "placeTripId: activeTripId,"]], { by: ['B2b-16', '場所の画面：「この場所の予定」'] }],
  // 小-1：実行中（busy）の知らせ。小（コメント）：印の決定
  ['B6-140 核：実行中（busy）の知らせを消す（次の保存が無言で効かない）', C6, [["  if (outcome.kind === 'busy') return 'tripRecordAdd.blocked.busy';\n", '']], { by: ['B6-9', 'B6-H3'] }],
  ['B6-141 画面：実行中を黙って返す（保存が返らないまま離れた後、次の保存が無言で効かない）', S6, [["if (outcome.kind === 'busy' && savedRef.current) return;", "if (outcome.kind === 'busy') return;"]], { by: ['B6-S1', 'B6-S8', 'B6-S10'] }],
  ['B6-142 画面：実行中でも知らせない判定を、保存を終えたかでなく離れたかにする', S6, [["if (outcome.kind === 'busy' && savedRef.current) return;", "if (outcome.kind === 'busy' && leftRef.current) return;"]], { by: ['B6-S1', 'B6-S8', 'B6-S10'] }],
  ['B6-143 辞書：ドイツ語から実行中の文のキーを外す', 'src/i18n/dict/de.ts', [["  'tripRecordAdd.blocked.busy':", "  'tripRecordAdd.blocked.busyX':"]], { by: ['B6-9', 'B6-S2'], dict: true }],
  ['B6-144 印のコメント：決定の文を「親の判断待ち」へ戻す', M6, [[" * 決定（親の判断。H-X25 5-B の通しの独立監査で確定）：", " * 親の判断待ち："]], { by: ['B6-S5'] }],
  // 小-A：保存ボタンの二重押し（入口 handleSave の同期の印）
  ['B6-150 画面：二重押しの印を入口で見ない（再描画の前の2回目が実行中になり、誤って「保存しませんでした」と出る）', S6, [['    if (saveRunningRef.current) return;\n', '']], { by: ['B6-S11'] }],
  ['B6-151 画面：二重押しの印を立てない（見ても常に偽）', S6, [['    saveRunningRef.current = true;\n', '']], { by: ['B6-S11'] }],
  ['B6-152 画面：二重押しの印を戻さない（1回保存した後、2回目から保存ボタンが無言で効かない）', S6, [['      saveRunningRef.current = false;\n', '']], { by: ['B6-S11'] }],
  ['B6-153 画面：二重押しの印を finally でなく待った後に戻す（保存が例外で終わると印が立ったまま）', S6, [['    try {\n      await saveRecord();\n    } finally {\n      saveRunningRef.current = false;\n    }\n', '    await saveRecord();\n    saveRunningRef.current = false;\n']], { by: ['B6-S11'] }],
  ['B6-154 画面：二重押しの印を、保存を待った後に立てる（待つ間は立っていない＝2回目が通る）', S6, [['    saveRunningRef.current = true;\n    try {\n      await saveRecord();\n', '    try {\n      await saveRecord();\n      saveRunningRef.current = true;\n']], { by: ['B6-S11'] }],
  ['B6-155 画面：保存ボタンが入口を通らず保存の中身を直接呼ぶ（印を見ない・立てない）', S6, [['onPress={() => { void handleSave(); }}', 'onPress={() => { void saveRecord(); }}']], { by: ['B6-S11'] }],
  ['B6-156 画面：二重押しの印を戻す時に真を入れる（戻したつもりで立ったまま）', S6, [['      saveRunningRef.current = false;\n', '      saveRunningRef.current = true;\n']], { by: ['B6-S11'] }],
  ['B6-157 画面：二重押しの入口で保存の例外を握りつぶす（失敗が呼び出し元へ届かない）', S6, [['    } finally {\n      saveRunningRef.current = false;\n', '    } catch {\n      // 握りつぶす\n    } finally {\n      saveRunningRef.current = false;\n']], { by: ['B6-S11'] }],
  ['B6-158 画面：二重押しの印を、見る前に立てる（常に実行中に見えて、保存が一度も始まらない）', S6, [['    if (saveRunningRef.current) return;\n    saveRunningRef.current = true;\n', '    saveRunningRef.current = true;\n    if (saveRunningRef.current) return;\n']], { by: ['B6-S11'] }],
];

/** `by` の id（5-B の試験は題の先頭に `B0-4`・`B1-S2` のような id を付けた）か、既存の試験の題の先頭の文字列か。5-B の id は、後ろが空白か「：」の時だけ一致（`B0-1` が `B0-15` に当たらない） */
const isBId = (id) => /^B(?:[01]|2[ab]|3[ab]|4|6)-[SEH]?\d+$/.test(id);

/** `by` が、いずれかの試験ファイルの `test('…` の先頭にあるか（`--check`） */
function testTitleExists(id) {
  const esc = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`test\\(['"\`]${esc}${isBId(id) ? '[ 　：]' : ''}`);
  return [...TESTS, ...DICT_TESTS].some((t) => existsSync(join(ROOT, t)) && re.test(readFileSync(join(ROOT, t), 'utf8')));
}

/** 落ちた試験の題が `by` で始まるか */
function titleHasId(title, id) {
  if (!title.startsWith(id)) return false;
  if (!isBId(id)) return true;
  const next = title.slice(id.length, id.length + 1);
  return next === ' ' || next === '　' || next === '：';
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
  const r = spawnSync(process.execPath, ['--test', `--test-concurrency=${process.env.HX25_MUT_CONCURRENCY ?? '1'}`, ...TESTS, ...extra], { cwd: ROOT, encoding: 'utf8', timeout: TIMEOUT_MS, maxBuffer: 64 * 1024 * 1024 });
  if (r.error && r.error.code === 'ETIMEDOUT') return { stopped: false, unknown: 'timeout', why: '時間切れ', failed: [] };
  const out = `${r.stdout}\n${r.stderr}`;
  const failed = [...out.matchAll(/^✖ (.+?) \(\d/gm)].map((m) => m[1]).filter((v, i, a) => a.indexOf(v) === i);
  const fail = Number((/^ℹ fail (\d+)/m.exec(out) ?? [])[1] ?? NaN);
  if (Number.isNaN(fail)) return { stopped: false, unknown: 'not_run', why: '試験が走らなかった', failed };
  return { stopped: fail > 0 || r.status !== 0, why: fail > 0 ? `${fail}件が落ちた` : '', failed };
}

if (process.argv.includes('--self-test')) {
  // 構文の確かめ自体の確認：良い例は通り、壊れた例は止まる（試験は走らせない・ファイルを書き換えない）
  const cases = [
    ['a.ts', 'export const x: number = 1;\n', false],
    ['a.ts', 'export const x: number = ;\n', true],
    ['a.ts', 'function f( {\n', true],
    ['a.tsx', 'export default function A() { return <div>{1}</div>; }\n', false],
    ['a.tsx', 'export default function A() { return <div>{1}</span>; }\n', true],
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
  console.log(`構文の確かめの自己確認：${cases.length} 件・失敗 ${failed} 件`);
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
    if (!/^B(?:[01]|2[ab]|3[ab]|4|6)-\d+$/.test(id)) {
      bad += 1;
      console.log(`BROKEN ${i + 1} 「${label}」：番号が B0-/B1-/B2a-/B2b-/B3a-/B3b-/B4-/B6- で始まらない`);
    }
    if (!existsSync(join(ROOT, file))) {
      bad += 1;
      console.log(`BROKEN ${i + 1} 「${label}」：ファイルが無い ${file}`);
      return;
    }
    try {
      const original = readFileSync(join(ROOT, file), 'utf8').replace(/\r\n/g, '\n');
      const mutated = applyEdits(original, edits, label);
      // 構文：変異を入れた後も構文として通ること（壊れていれば ERROR の変異。「止まった」に数えない）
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
  for (const t of [...TESTS, ...DICT_TESTS]) {
    if (!existsSync(join(ROOT, t))) {
      bad += 1;
      console.log(`BROKEN 試験が無い：${t}`);
    }
  }
  // 元のファイルが構文として通ること（通らないと、変異の後の構文の確かめが意味を持たない）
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

const targets = pickTargets(M);

// 元の試験が通ることを先に確かめる（通らない状態で変異を回すと全部「止まった」に見える）
const base = runTests(DICT_TESTS);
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
      const r = runTests(opts?.dict ? DICT_TESTS : []);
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
