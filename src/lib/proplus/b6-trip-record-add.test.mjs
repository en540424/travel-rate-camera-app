/**
 * H-X25 5-B・B6：「記録の追加」の画面（`app/trip-record-add.tsx`・`.web.tsx`）・hook（`hooks/use-trip-record-add.ts`）・旅行の記録の画面の「記録を追加」の結線を、構文木と文字で固定する（静的な試験）。
 * 実行して確かめる試験は `utils/trip-record-add-core.test.mjs`（核の表）と `hooks/use-trip-record-add-hx25.test.mjs`（hook の本物のソースを実行・本物の DB）。画面の描画は `node --test` で描けない。
 * 題の先頭の `B6-S*` は、変異検査（`scripts/hx25-5b-mutation-check.mjs`）が「止めるはずの試験」を引く目印。
 *   B6-S1 画面：経路の引数 `tripId` を生のまま hook へ渡し（`parseInt` などで読まない）、門の4つの場合（読み込み中・見つからない・追加できない・入力の欄）を分け、保存は hook の `save` に核が作った値だけを渡す
 *   B6-S2 旅行・使用中の旅行・為替・設定を書かない・使わない：画面・Web 版・hook・核・印のどれも `useTrips`・`use-fx*`・`fx-actions-core`・`setTripAutoRate`・`confirmTripAutoRate`・`editTrip`・`setActiveTrip`・`restoreTrip`・`UPDATE trips`・`manual_rate` を持たない。import は許可の一覧だけ
 *   B6-S3 `saveHistoryEntryToTrip` を呼ぶのは hook の1か所だけ（呼び出しも参照も）
 *   B6-S4 保存の直列化の印：モジュールに1つ（`history-save-mark.ts`）・hook が流れへ渡す印はそれ。書き込み後の再読み込みは握る（`reloadQuietly`）
 *   B6-S5 範囲の限界（親の決定）：`addEntry` の印（`use-history.ts` の `savingRef`）とは共有しない。別の物のまま（Pro は件数の上限が無い・新しい入口は終了した旅行だけ・無料版は使えない）。D1 が「無料版も可」になったら共有を必須にする
 *   B6-S6 経路・Web 版・辞書：Stack に登録・Web 版は案内だけ（本体と同じ名前の非 Web 版がある）・画面の文はすべて辞書のキー（日本語の直書きなし）・13言語
 *   B6-S8 保存の途中で画面を閉じても、保存される記録の写真を消さない（保存を待つ前に台帳から外し、保存されなかった時だけ戻す）
 *   B6-S9 入力したまま戻る時の確認（item-edit に倣う。保存できた後・何も入力していない時は出さず、保存の途中は確認なしで素通し＝戻るを止めない）
 *   B6-S10 保存の途中に画面から離れた後：保存が終わっても戻らない（離れた印 `leftRef`。離れるのを許した時にも立てる）・保存されなかった下書きの写真はその場で消す・断られた時の知らせは出す
 *   B6-S7 旅行の記録の画面：「記録を追加」は核の `entry.canAddRecord` が真の時だけ・行き先は核の定数と旅行の id（`tripId`）・フッターの外
 *   B6-S11 保存ボタンの二重押し（通しの独立監査 小-A）：入口の `handleSave` が、この画面の保存が実行中の同期の印 `saveRunningRef` を先頭で見て返り・保存を待つ前に立て・終われば `finally` で戻す（保存の中身は `saveRecord`）
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { register } from 'node:module';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { stripComments } from './proplus-static-sources.mjs';

globalThis.__DEV__ = false;
register('./ts-resolve-hook.mjs', import.meta.url);
const ts = (await import('typescript')).default;
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const readRepo = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
const SCREEN_PATH = 'src/app/trip-record-add.tsx';
const WEB_PATH = 'src/app/trip-record-add.web.tsx';
const HOOK_PATH = 'src/hooks/use-trip-record-add.ts';
const CORE_PATH = 'src/utils/trip-record-add-core.ts';
const MARK_PATH = 'src/hooks/history-save-mark.ts';
const FLOW_PATH = 'src/db/queries/history-save-flow.ts';
const TREC_PATH = 'src/app/trip-records.tsx';
const NEW_FILES = [SCREEN_PATH, WEB_PATH, HOOK_PATH, CORE_PATH, MARK_PATH];
const SRC = Object.fromEntries(NEW_FILES.map((p) => [p, stripComments(readRepo(p))]));
const SCREEN = SRC[SCREEN_PATH];
const WEB = SRC[WEB_PATH];
const HOOK = SRC[HOOK_PATH];
const ja = DICTIONARIES.ja;

const sf = (code, name) => ts.createSourceFile(name, code, ts.ScriptTarget.ES2022, true, name.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
const importPaths = (code, name) => {
  const out = [];
  for (const s of sf(code, name).statements) if (ts.isImportDeclaration(s)) out.push(s.moduleSpecifier.text);
  return out.sort();
};
const count = (code, re) => [...code.matchAll(re)].length;

// ─── 画面 ──────────────────────────────────────────────────────────────────────

test('B6-S1 画面：経路の引数 tripId を生のまま hook へ渡す・門の4つの場合を分ける・保存は核が作った値だけを hook の save へ渡す', () => {
  // 経路の引数は生のまま（`parseInt` などで読まない。読むのは hook の中の `parseRouteTripId` の1か所）
  assert.match(SCREEN, /const params = useLocalSearchParams<\{ tripId\?: string \| string\[\] \}>\(\);/);
  assert.equal(count(SCREEN, /\buseTripRecordAdd\(/g), 1);
  assert.match(SCREEN, /const add = useTripRecordAdd\(params\.tripId\);/);
  assert.equal(count(SCREEN, /\bparams\.tripId\b/g), 1, '経路の引数を読むのは hook へ渡す1か所だけ');
  assert.equal(/parseInt|Number\(|parseRouteTripId|routeTripToRead/.test(SCREEN), false, '引数の読み方は hook・核の1か所');
  assert.match(HOOK, /const route = useMemo\(\(\) => parseRouteTripId\(rawTripId\), \[rawTripId\]\);/);
  assert.match(HOOK, /const id = routeTripToRead\(route\);/);
  assert.equal(count(HOOK, /\bparseRouteTripId\(/g), 1);
  // 門：読み込み中は何も出さず、見つからない・追加できないは文と戻るボタン、入力の欄は門を通った旅行だけ
  assert.match(SCREEN, /if \(add\.gate\.kind === 'loading'\) return <View style=\{styles\.screen\} \/>;/);
  assert.match(SCREEN, /add\.gate\.kind === 'notFound' \|\| add\.gate\.kind === 'notAllowed'/);
  assert.match(SCREEN, /add\.gate\.kind === 'notFound' \? t\('tripEdit\.notFound'\) : t\('tripRecordAdd\.notAllowed'\)/);
  assert.match(SCREEN, /<AddForm key=\{`\$\{add\.gate\.trip\.id\}:\$\{round\}`\} add=\{add\} trip=\{add\.gate\.trip\} plan=\{add\.plan\} onDiscard=\{\(\) => setRound\(\(n\) => n \+ 1\)\} \/>/);
  assert.ok(SCREEN.indexOf("add.gate.kind === 'loading'") < SCREEN.indexOf('<AddForm'), '門の分岐は入力の欄より前');
  assert.ok(SCREEN.indexOf("add.gate.kind === 'notAllowed'") < SCREEN.indexOf('<AddForm'));
  // 保存：核が検査して作った値（`evaluation.input`）だけ。画面で4つの値・出所・日付を組み立てない
  assert.equal(count(SCREEN, /\badd\.save\(/g), 1);
  assert.match(SCREEN, /const photo = createdFilesRef\.current\[0\] \?\? null;\s*const input = photo !== null \? \{ \.\.\.evaluation\.input, imageUri: photo \} : evaluation\.input;/);
  assert.match(SCREEN, /const outcome = await add\.save\(input\);/);
  assert.match(SCREEN, /if \(evaluation === null \|\| evaluation\.input === null \|\| add\.saving\) return;/);
  assert.match(SCREEN, /const evaluation = add\.evaluate\(\{ amountText, rateText, memo, category, isPurchased, date, decimalSeparator \}\);/);
  for (const bad of ['jpyAmount', 'foreignAmount', 'rateUsed', 'provenance', 'expectedHome', 'entryDate', 'converterSaveValues', 'resolveTripRate', 'toDateKey']) {
    assert.equal(SCREEN.includes(bad), false, `画面は ${bad} を組み立てない（核が作る）`);
  }
  // 閉じるのは保存できた時だけ。断られた・失敗した時は文を出して画面に残る（理由の文は核が選ぶ）
  assert.match(SCREEN, /if \(outcome\.kind === 'saved'\) \{[\s\S]*?savedRef\.current = true;[\s\S]*?router\.back\(\)[\s\S]*?return;\s*\}/);
  // 実行中（busy）：別の保存が終わっていないなら知らせる（通しの独立監査 小-1：旧い期待は黙って return）。この画面が保存を終えた後の2回目（閉じるまでの連打）だけ、記録が入っているので知らせない
  assert.match(SCREEN, /if \(outcome\.kind === 'busy' && savedRef\.current\) return;/);
  assert.equal(/if \(outcome\.kind === 'busy'\) return;/.test(SCREEN), false, '実行中を黙って返さない');
  assert.match(SCREEN, /const key = addOutcomeMessageKey\(outcome\);/);
  assert.match(SCREEN, /Alert\.alert\(t\(ADD_FAILED_TITLE_KEY\), key !== null \? t\(key\) : t\('converter\.alert\.saveFailed\.body'\), \[\{ text: t\('common\.ok'\) \}\]\);/);
  assert.equal(count(SCREEN, /\brouter\.back\(\)/g), 2, '戻るボタン（見つからない）と保存できた時だけ');
  // 保存ボタンは核の検査が通った時だけ押せる
  assert.match(SCREEN, /const canSave = evaluation !== null && evaluation\.input !== null && !add\.saving;/);
  assert.match(SCREEN, /disabled=\{!canSave\}/);
  // 記録日は範囲の中だけ動かす（核の `stepRecordDate` と hook が渡す範囲）
  assert.match(SCREEN, /stepRecordDate\(date, -1, add\.range\)/);
  assert.match(SCREEN, /stepRecordDate\(date, 1, add\.range\)/);
  // この記録だけのレートの欄は、核が決めた場合（perRecord）だけ
  assert.match(SCREEN, /\{plan\.kind === 'perRecord' && \(/);
  // 保存した写真だけ残し、保存できなかった下書きは閉じる時に消す
  assert.match(SCREEN, /if \(!savedRef\.current\) void removeCreatedFiles\(\);/);
});

// ─── 書かない・使わない ──────────────────────────────────────────────────────────

/** 新しい5つのファイルが持ってはならない名前（旅行を選ぶ・旅行の行を書く・為替を取る・設定を変える道） */
const FORBIDDEN = [
  'useTrips', 'use-trips', 'useTripStore', 'trip-store', 'use-fx', 'fx-actions-core', 'fx-actions', 'fx-store', 'setTripAutoRate', 'confirmTripAutoRate', 'trip-auto-rate',
  'editTrip', 'setActiveTrip', 'restoreTrip', 'switchTrip', 'endCurrent', 'archiveTrip', 'insertTrip', 'updateTrip', 'deleteTrip', 'activeTrip', 'getActiveTrips',
  'UPDATE trips', 'INSERT INTO trips', 'DELETE FROM trips', 'manual_rate', 'saveHistoryEntry(', 'useHistory', 'addEntry', 'use-history',
];

test('B6-S2 旅行・使用中の旅行・為替・設定を書かない・使わない：新しい5つのファイルが禁止の名前を持たない。import は許可の一覧だけ', () => {
  for (const [file, code] of Object.entries(SRC)) {
    for (const bad of FORBIDDEN) assert.equal(code.includes(bad), false, `${file}: ${bad}`);
    assert.equal(/\bdb\.(?:runAsync|execAsync|withTransactionAsync|prepareAsync)\b/.test(code), false, `${file}: 画面・核・印は DB へ書かない`);
  }
  // hook の import：保存の流れ・旅行を1行読む関数・読むだけの hook だけ
  assert.deepEqual(importPaths(HOOK, 'h.ts'), [
    '@/config/limits', '@/db/queries/history-save-flow', '@/db/queries/trips', '@/hooks/history-save-mark', '@/hooks/use-purchases', '@/hooks/use-active-trip-rate',
    '@/lib/proplus/opened-trip-core', '@/utils/history-date-core', '@/utils/trip-record-add-core', 'expo-sqlite', 'expo-sqlite', 'react',
  ].sort());
  // 旅行の queries から取るのは `getTripById` だけ
  assert.match(HOOK, /import \{ getTripById \} from '@\/db\/queries\/trips';/);
  assert.deepEqual(importPaths(SCREEN, 's.tsx'), [
    '@/components/domain', '@/components/domain/PhotoChangeSheet', '@/components/fit-photo', '@/components/number-input-error', '@/components/photo-modal', '@/components/themed-text', '@/components/ui',
    '@/config/categories', '@/constants/currencies', '@/hooks/use-amount-input-guard', '@/hooks/use-discard-unsaved-photo', '@/hooks/use-rate-labels', '@/hooks/use-trip-record-add', '@/hooks/use-unsaved-screen', '@/i18n', '@/i18n/device-number-format',
    '@/i18n/weekday-keys', '@/lib/camera-denied-alert', '@/lib/discard-confirm', '@/theme/tokens', '@/utils/decimal-input', '@/utils/format', '@/utils/home-currency-core', '@/utils/trip-period-core', '@/utils/trip-record-add-core',
    'expo-file-system/legacy', 'expo-image-picker', 'expo-router', 'react', 'react-native',
  ].sort());
  // 画面は DB・旅行の queries・保存の流れを import しない（hook を通す）
  for (const bad of ['expo-sqlite', '@/db/', 'history-save-flow', '@/stores/']) assert.equal(SCREEN.includes(bad), false, `画面: ${bad}`);
  // Web 版：DB・hook・旅行を import しない
  assert.deepEqual(importPaths(WEB, 'w.tsx'), ['@/components/themed-text', '@/i18n', '@/theme/tokens', 'expo-router', 'react-native'].sort());
});

// ─── 保存の流れの呼び手 ──────────────────────────────────────────────────────────

function* sourceFiles(dir) {
  for (const name of fs.readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.')) continue;
    const full = path.join(dir, name);
    if (fs.statSync(full).isDirectory()) yield* sourceFiles(full);
    else if (/\.(ts|tsx)$/.test(name) && !/\.d\.ts$/.test(name)) yield full;
  }
}

test('B6-S3 `saveHistoryEntryToTrip` を呼ぶのは hook の1か所だけ（呼び出しも、別名・参照も）', () => {
  const callers = [];
  const refs = [];
  for (const file of sourceFiles(path.join(ROOT, 'src'))) {
    const rel = path.relative(ROOT, file).split(path.sep).join('/');
    const code = stripComments(fs.readFileSync(file, 'utf8'));
    if (!code.includes('saveHistoryEntryToTrip')) continue;
    refs.push(rel);
    const tree = sf(code, rel);
    const visit = (n) => {
      if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'saveHistoryEntryToTrip') callers.push(rel);
      ts.forEachChild(n, visit);
    };
    visit(tree);
  }
  assert.deepEqual(refs.sort(), [FLOW_PATH, HOOK_PATH].sort(), '名前が現れるのは、定義の流れとこの hook だけ');
  assert.deepEqual(callers, [HOOK_PATH], '呼び出しは hook に1回だけ');
  // hook の中でも1回（別名・分割・配列に入れて呼ぶ道を作らない）
  assert.equal(count(HOOK, /\bsaveHistoryEntryToTrip\b/g), 2, 'import と呼び出しの2か所だけ');
  assert.match(HOOK, /import \{ saveHistoryEntryToTrip, type HistorySaveToTripInput, type HistorySaveTrip \} from '@\/db\/queries\/history-save-flow';/);
  assert.equal(count(HOOK, /\bawait saveHistoryEntryToTrip\(/g), 1);
  assert.equal(count(HOOK, /\bsubmitAddRecord\(/g), 2, '定義と、hook の save からの呼び出しだけ');
});

// ─── 保存の直列化の印・再読み込み ─────────────────────────────────────────────────

test('B6-S4 保存の直列化の印はモジュールに1つ・hook が流れへ渡す印はそれ。書き込み後の再読み込みは握る', () => {
  const mark = SRC[MARK_PATH];
  assert.equal(count(mark, /\bexport const HISTORY_SAVE_MARK: \{ current: boolean \} = \{ current: false \};/g), 1);
  assert.equal(count(mark, /\bexport\b/g), 1, '印の1つだけを出す');
  assert.equal(/\buse[A-Z]|\bimport\b/.test(mark), false, '印は hook でも import でもない（描画ごとに作り直されない）');
  // hook：流れの `saving` は依存の `mark`、依存の `mark` は印そのもの（描画ごとの `useRef` ではない）
  assert.match(HOOK, /import \{ HISTORY_SAVE_MARK \} from '@\/hooks\/history-save-mark';/);
  assert.equal(count(HOOK, /\bsaving: deps\.mark,/g), 1);
  assert.equal(count(HOOK, /\bmark: HISTORY_SAVE_MARK,/g), 1);
  assert.equal(count(HOOK, /\bHISTORY_SAVE_MARK\b/g), 2, 'import と渡す1か所だけ（書き換えない）');
  assert.equal(/\bmark\.current\s*=/.test(HOOK), false);
  // 再読み込み：失敗は握る（投げると「記録は入っているのに保存失敗」になり、もう一度保存して二重に入る）
  assert.match(HOOK, /reloadAfterWrite: \(\) => reloadQuietly\(deps\.reload, deps\.warn\),/);
  assert.equal(count(HOOK, /\breloadAfterWrite\b/g), 1);
  assert.equal(count(HOOK, /\breloadQuietly\(/g), 1);
  // 保存できた後の2回目を受け付けない
  assert.match(HOOK, /if \(trip === null \|\| doneRef\.current\) return \{ kind: 'busy' \};/);
  assert.match(HOOK, /if \(outcome\.kind === 'saved'\) doneRef\.current = true;/);
  // 件数の上限は既存の判定（`canSaveEntry`）のまま。Free の数字をここに持たない
  assert.match(HOOK, /canSave: \(count\) => canSaveEntry\(deps\.isPro, count\),/);
  assert.equal(/FREE_LIMITS|\b10\b/.test(HOOK), false);
  // 使う旅行の id は DB の行（`trip.id`）。経路の引数の生の値を保存へ渡さない
  assert.match(HOOK, /\{ id: trip\.id, target_currency: trip\.target_currency \}/);
});

test('B6-S5 範囲の限界（親の決定）：`addEntry` の印（`use-history.ts` の `savingRef`）とは共有しない。別の物のまま。D1 が「無料版も可」になったら共有を必須にする（保護領域 W-07 ① の変更が要る）', () => {
  const hist = stripComments(readRepo('src/hooks/use-history.ts'));
  // 今のまま：hook ごとの `useRef(false)` が1つ・新しい印を使わない・新しい入口を呼ばない
  assert.equal(count(hist, /\bconst savingRef = useRef\(false\);/g), 1);
  assert.equal(hist.includes('history-save-mark'), false);
  assert.equal(hist.includes('saveHistoryEntryToTrip'), false);
  // 新しい入口は `addEntry` の保存の流れ（`saveHistoryEntry`）を呼ばない
  assert.equal(HOOK.includes('saveHistoryEntry('), false);
  // 決定（親）：共有しない。Pro は件数の上限が無く交互に入っても結果は同じ・新しい入口は終了した旅行だけで使用中の旅行の `addEntry` と同じ旅行で重ならない・無料版は D1 で使えない。
  // D1 が「無料版も可」になったら、印の持ち主を1つにする（この試験と `use-history-hook-w07.test.mjs` の ① を一緒に変える）。ここは今の分け方を固定する
  const mark = stripComments(readRepo(MARK_PATH));
  assert.equal(count(mark, /export const HISTORY_SAVE_MARK: \{ current: boolean \} = \{ current: false \};/g), 1, '印はモジュールに1つ');
  const markRaw = readRepo(MARK_PATH);
  assert.equal(markRaw.includes('親の判断待ち'), false, '「親の判断待ち」は決定に直した');
  assert.match(markRaw, /共有しない/);
  assert.match(markRaw, /D1 が「無料版も可」に変わったら、共有を必須にする/);
});

// ─── 経路・Web 版・辞書 ──────────────────────────────────────────────────────────

test('B6-S6 経路（Stack）・Web 版（案内だけ）・辞書（画面の文はすべてキー・13言語）', () => {
  const layout = stripComments(readRepo('src/app/_layout.tsx'));
  assert.match(layout, /<Stack\.Screen name="trip-record-add" options=\{\{ headerShown: true, title: t\('nav\.tripRecordAdd'\), headerBackTitle: t\('nav\.tripRecords'\) \}\} \/>/);
  assert.equal(count(layout, /name="trip-record-add"/g), 1);
  assert.equal(ja['nav.tripRecordAdd'], '記録を追加');
  assert.equal(ja['tripRecordAdd.button'], '記録を追加');
  // Web 版：本体と同じ名前の非 Web 版がある（Expo Router は、非 Web 版が無い `.web.tsx` の経路を許さない）。案内だけで DB・旅行へ触れない
  assert.ok(fs.existsSync(path.join(ROOT, SCREEN_PATH)));
  assert.match(WEB, /t\('tripRecordAdd\.web\.unsupported'\)/);
  assert.equal(/useTripRecordAdd|expo-sqlite|useSQLiteContext|@\/db\//.test(WEB), false);
  // 画面の `t('…')` のキーはすべて ja にある。日本語の直書きは無い
  for (const [file, code] of [[SCREEN_PATH, SCREEN], [WEB_PATH, WEB]]) {
    const keys = [...code.matchAll(/\bt\(\s*'([^']+)'/g)].map((m) => m[1]);
    assert.ok(keys.length > 0, file);
    for (const key of keys) assert.equal(typeof ja[key], 'string', `${file}: ${key}`);
    assert.equal(/[぀-ヿ㐀-鿿]/.test(code), false, `${file}: 日本語の直書きが無い`);
  }
  // 核・hook が返す文のキーも辞書にある（13言語すべて）
  for (const key of [
    'tripRecordAdd.notAllowed', 'tripRecordAdd.blocked.readOnly', 'tripRecordAdd.blocked.unreadable', 'tripRecordAdd.blocked.missing', 'tripRecordAdd.blocked.busy', 'tripRecordAdd.intro', 'tripRecordAdd.date.label',
    'tripRecordAdd.date.note', 'tripRecordAdd.date.prev', 'tripRecordAdd.date.next', 'tripRecordAdd.rate.label', 'tripRecordAdd.rate.hint.last', 'tripRecordAdd.rate.hint.none', 'tripRecordAdd.web.unsupported',
  ]) {
    for (const [lang, dict] of Object.entries(DICTIONARIES)) assert.equal(typeof dict[key] === 'string' && dict[key].length > 0, true, `${lang}: ${key}`);
  }
  // 補間の名前（この画面が渡す）：最後の自動のレートの文は {rate}・{date}
  assert.match(SCREEN, /t\('tripRecordAdd\.rate\.hint\.last', \{\s*rate: formatManualRate\(plan\.initial\.rate, trip\.base_currency, home, rateLabels, 'auto'\),\s*date: plan\.initial\.date,\s*\}\)/);
  assert.deepEqual([...ja['tripRecordAdd.rate.hint.last'].matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort(), ['date', 'rate']);
});

// ─── 旅行の記録の画面 ────────────────────────────────────────────────────────────

test('B6-S7 旅行の記録の画面：「記録を追加」は核の entry.canAddRecord が真の時だけ・行き先は核の定数と旅行の id・フッターの外', () => {
  const trec = stripComments(readRepo(TREC_PATH));
  assert.equal(count(trec, /\bentry\.canAddRecord\b/g), 1);
  assert.equal(count(trec, /\bTRIP_RECORD_ADD_PATHNAME\b/g), 2, 'import と使う1か所だけ');
  assert.match(trec, /import \{ TRIP_RECORD_ADD_PATHNAME, tripRecordsEntry \} from '@\/lib\/trip-records-entry-core';/);
  assert.match(
    trec,
    /\{entry\.canAddRecord && \(\s*<SecondaryButton\s+title=\{t\('tripRecordAdd\.button'\)\}\s+onPress=\{\(\) => router\.push\(\{ pathname: TRIP_RECORD_ADD_PATHNAME, params: \{ tripId: String\(trip\.id\) \} \}\)\}\s*\/>\s*\)\}/,
  );
  assert.equal(trec.includes("'/trip-record-add'"), false, '行き先を直書きしない');
  // 画面で Pro・終了を自分で比べない（判断は核の1つ）：`entry` を作る呼び出しは1回のまま
  assert.equal(count(trec, /\btripRecordsEntry\(/g), 1);
  // 置き場所：Pro+ の行の後・閲覧のみの案内の前（ヘッダーの中）。フッターの外
  assert.ok(trec.indexOf('entry.canAddRecord') > trec.indexOf('entry.proPlusRows.length > 0'));
  assert.ok(trec.indexOf('entry.canAddRecord') < trec.indexOf('{readOnly && ('));
  assert.ok(trec.indexOf('entry.canAddRecord') < trec.indexOf('<View {...tripDelete.behind} style={styles.footer}>'));
  // 「終了を解く」道・使用中の旅行を選ぶ道を足していない（B4-S2 の確かめと同じ名前）
  for (const bad of ['activeTrip', 'setActiveTrip', 'switchTrip', 'restoreTrip', 'editTrip']) assert.equal(trec.includes(bad), false, bad);
});

// ─── 保存の途中で閉じた時の写真・入力したまま戻る時の確認（B6 の独立検品の直し） ──────────────────────────

const norm = (s) => s.replace(/\s+/g, ' ').trim();

/** 画面の関数宣言（`AddForm` の中。`handleSave`＝入口・`saveRecord`＝保存の中身）の構文木 */
function screenFnNode(name) {
  const tree = sf(SCREEN, 'trip-record-add.tsx');
  const found = [];
  const visit = (n) => { if (ts.isFunctionDeclaration(n) && n.name?.text === name) found.push(n); ts.forEachChild(n, visit); };
  visit(tree);
  assert.equal(found.length, 1, `${name} は1つ`);
  return { tree, node: found[0] };
}
/** 保存の中身（`saveRecord`。入口の `handleSave` は実行中の印だけを持つ → B6-S11） */
const handleSaveNode = () => screenFnNode('saveRecord');

test('B6-S8 保存の途中で画面を閉じても、保存される記録の写真を消さない：保存を待つ前に台帳から外し、保存されなかった時だけ台帳へ戻す', () => {
  const { node } = handleSaveNode();
  // `saveRecord` の直下の文の並び（関数の本文だけを読み直した木から読む）
  const tree = ts.createSourceFile('h.tsx', node.getText(), ts.ScriptTarget.ES2022, true, ts.ScriptKind.TSX);
  const fn = tree.statements[0];
  const body = fn.body.statements;
  const t = (s) => norm(s.getText(tree));
  const idxOf = (pred) => body.findIndex((s) => pred(t(s)));
  const awaitIdx = idxOf((x) => x === 'const outcome = await add.save(input);');
  const savedIdx = idxOf((x) => x.startsWith("if (outcome.kind === 'saved') {"));
  const busyIdx = idxOf((x) => x === "if (outcome.kind === 'busy' && savedRef.current) return;");
  const dropIdx = idxOf((x) => x === 'createdFilesRef.current = [];');
  const backIdx = idxOf((x) => x === 'createdFilesRef.current = photo !== null ? [photo] : [];');
  for (const [name, i] of Object.entries({ awaitIdx, savedIdx, busyIdx, dropIdx, backIdx })) assert.ok(i >= 0, `${name} が見つかる`);
  // 保存を待つ前に台帳から外す（待つ間に画面を閉じても、後片付けが保存される写真を消さない）
  assert.ok(dropIdx < awaitIdx, '台帳から外すのは保存を待つ前');
  assert.equal(dropIdx, awaitIdx - 1, '待つ直前（間に別の await を挟まない）');
  // 保存された時は戻さない（保存できた分岐は台帳へ触れず、写真を記録が使う）。保存されなかった時（実行中・断り・失敗）は、早い return の前に台帳へ戻す
  assert.ok(awaitIdx < savedIdx && savedIdx < backIdx && backIdx < busyIdx, "台帳へ戻すのは、保存できた分岐の後・実行中の return の前");
  const savedBlock = t(body[savedIdx]);
  assert.equal(savedBlock.includes('createdFilesRef'), false, '保存できた分岐は台帳へ触れない');
  assert.match(savedBlock, /savedRef\.current = true;/);
  assert.match(savedBlock, /return; \}$/, '保存できた分岐は return で終わる（台帳へ戻す文へ落ちない）');
  // 台帳へ触れる代入は saveRecord の中にこの2つだけ
  const assigns = [];
  const visit = (n) => { if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.EqualsToken && norm(n.left.getText(tree)) === 'createdFilesRef.current') assigns.push(norm(n.getText(tree))); ts.forEachChild(n, visit); };
  visit(tree);
  assert.deepEqual(assigns, ['createdFilesRef.current = []', 'createdFilesRef.current = photo !== null ? [photo] : []']);
  // 後片付け：台帳の写真だけを消す（保存できた時は消さない）。画面を閉じる時の後片付けは「保存できていない時だけ」
  assert.match(SCREEN, /const removeCreatedFiles = useCallback\(async \(\) => \{\s*const files = createdFilesRef\.current;\s*createdFilesRef\.current = \[\];/);
  assert.match(SCREEN, /return \(\) => \{\s*if \(!savedRef\.current\) void removeCreatedFiles\(\);\s*\};/);
  // 写真の下書きを作る・捨てるのは、保存の途中でない時だけ（待つ間に台帳と写真の表示が食い違わない）
  assert.equal(count(SCREEN, /if \(add\.saving \|\| saveRunningRef\.current\) return;/g), 3, 'pickPhoto・takePhoto・deletePhoto は保存の途中（描き直す前の古い関数も同期の印で）は何もしない');
});

test('B6-S9 入力したまま戻る時の確認：item-edit に倣う。保存できた後・何も入力していない時は出さず、保存の途中は確認なしで素通し（戻るを止めない）。文は既存の itemEdit.alert.discard.*', () => {
  assert.match(SCREEN, /import \{ router, useLocalSearchParams, useNavigation \} from 'expo-router';/);
  assert.equal(count(SCREEN, /const navigation = useNavigation\(\);/g), 1);
  assert.equal(count(SCREEN, /const allowLeaveRef = useRef\(false\);/g), 1);
  assert.equal(count(SCREEN, /navigation\.addListener\('beforeRemove'/g), 1);
  // 入力の有無は核の判断（画面で欄の比べ方を書かない）。比べる基準は開いた時の値（useState の初期値）
  assert.equal(count(SCREEN, /\bhasAddDraft\(/g), 1);
  assert.match(SCREEN, /const hasDraft = hasAddDraft\(\{ fields: \{ amountText, rateText, memo, category, isPurchased, date \}, photoUri, initial: \{ rateText: initialRateText, date: initialDate \} \}\);/);
  assert.match(SCREEN, /const \[initialDate\] = useState\(add\.defaultDate \?\? ''\);/);
  assert.match(SCREEN, /const \[initialRateText\] = useState\(\(\) =>/);
  assert.match(SCREEN, /const \[rateText, setRateText\] = useState\(initialRateText\);/);
  assert.match(SCREEN, /const \[date, setDate\] = useState\(initialDate\);/);
  // 聞き手の本体：順番が大事（保存できた後 → 保存の途中〈素通し〉→ 入力なし → 確認）
  const tree = sf(SCREEN, "trip-record-add.tsx");
  const calls = [];
  const visit = (n) => { if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && n.expression.getText(tree) === 'navigation.addListener') calls.push(n); ts.forEachChild(n, visit); };
  visit(tree);
  assert.equal(calls.length, 1);
  const handler = calls[0].arguments[1];
  assert.ok(ts.isArrowFunction(handler));
  const stmts = handler.body.statements.map((s) => norm(s.getText(tree)));
  assert.deepEqual(stmts.slice(0, 5), [
    'if (allowLeaveRef.current) return;',
    'if (add.saving) { leftRef.current = true; return; }',
    'if (!hasDraft) return;',
    'e.preventDefault();',
    stmts[4],
  ]);
  assert.equal(stmts.length, 5);
  // 確認は下タブ・リンクと同じ 1 つ（`lib/discard-confirm.ts`。文は既定の itemEdit.alert.discard.*）
  assert.equal(
    stmts[4],
    "confirmDiscard( t, () => { allowLeaveRef.current = true; leftRef.current = true; navigation.dispatch(e.data.action); }, { discard: () => {} }, );",
  );
  const confirm = stripComments(readRepo('src/lib/discard-confirm.ts'));
  assert.match(confirm, /const DISCARD_KEYS: Keys = \{ title: 'itemEdit\.alert\.discard\.title', body: 'itemEdit\.alert\.discard\.body' \};/);
  for (const key of ['itemEdit.alert.discard.keep', 'itemEdit.alert.discard.confirm']) assert.ok(confirm.includes(`?? '${key}'`), key);
  // 止めるのは確認を出す1か所だけ（保存の途中は止めない：保存の呼び出しが返らなくても画面から出られる）
  assert.equal(count(SCREEN, /\be\.preventDefault\(\)/g), 1);
  assert.match(SCREEN, /\}, \[navigation, hasDraft, add\.saving, t\]\);/);
  // 保存できた時は、離れる前に確認を止める（確認が出ないまま戻る）。離れていた時は戻らない（B6-S10）
  assert.match(SCREEN, /savedRef\.current = true;\s*allowLeaveRef\.current = true;\s*if \(leftRef\.current\) return;\s*if \(router\.canGoBack\(\)\) router\.back\(\);/);
  assert.equal(count(SCREEN, /allowLeaveRef\.current = true;/g), 2, '保存できた時と「破棄して移動」の時だけ');
  // スワイプバック：入力がある間・保存の途中は無効（item-edit と同じ）
  assert.match(SCREEN, /navigation\.setOptions\(\{ gestureEnabled: !\(hasDraft \|\| add\.saving\) \}\);/);
  // 下タブの確認の store は直接読まない（この画面はルートの Stack の上。下タブは見えない）。外からのリンク向けの登録は `use-unsaved-screen` の 1 か所だけ
  assert.equal(count(SCREEN, /const settleUnsaved = useUnsavedScreen\(hasDraft, \{ holding: \(\) => saveRunningRef\.current, discard: onDiscard \}\);/g), 1);
  assert.equal(SCREEN.includes('unsaved-changes-store'), false);
  // 確認の文は既存の辞書のキー（13言語）。新しい文を足さない
  for (const key of ['itemEdit.alert.discard.title', 'itemEdit.alert.discard.body', 'itemEdit.alert.discard.keep', 'itemEdit.alert.discard.confirm']) {
    for (const [lang, dict] of Object.entries(DICTIONARIES)) assert.equal(typeof dict[key] === 'string' && dict[key].length > 0, true, `${lang}: ${key}`);
  }
});

test('B6-S10 保存の途中に画面から離れた後：保存が終わっても戻らない（router.back・replace）・保存されなかった下書きの写真はその場で消す・断られた時の知らせは出す・保存の後に画面の state を触らない', () => {
  // 離れた印：1つ。画面が出た時に戻し、閉じる時に立てる（開発の効果の再実行で立ったままにしない）。立てる所はこの3か所だけ（聞き手の素通し・「破棄して移動」・閉じる時）
  assert.equal(count(SCREEN, /const leftRef = useRef\(false\);/g), 1);
  assert.match(SCREEN, /useEffect\(\(\) => \{\s*leftRef\.current = false;\s*return \(\) => \{\s*leftRef\.current = true;\s*\};\s*\}, \[\]\);/);
  assert.equal(count(SCREEN, /\bleftRef\.current = true;/g), 3);
  assert.equal(count(SCREEN, /\bleftRef\.current = false;/g), 1);
  // 画面の戻り（router.back・replace）と、断られた後の写真の後片付けは saveRecord の中だけで、離れた印を見る
  const { node } = handleSaveNode();
  const text = node.getText();
  const tree = ts.createSourceFile('h.tsx', text, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TSX);
  const body = tree.statements[0].body.statements;
  const t = (s) => norm(s.getText(tree));
  assert.equal(count(text, /\bleftRef\b/g), 2, '離れた印を見るのは2か所だけ（保存できた分岐の戻る前・保存されなかった時の後片付け）');
  // 保存できた分岐：印を立てた後・離れた印を見て止まる・その後で初めて戻る
  const saved = body.find((s) => t(s).startsWith("if (outcome.kind === 'saved') {"));
  assert.ok(saved, '保存できた分岐が見つかる');
  assert.deepEqual(
    saved.thenStatement.statements.map((s) => norm(s.getText(tree))),
    [
      // 未保存の印を下ろす（store の登録だけ。画面の state は触らない）
      'settleUnsaved();',
      'savedRef.current = true;',
      'allowLeaveRef.current = true;',
      'if (leftRef.current) return;',
      "if (router.canGoBack()) router.back(); else router.replace({ pathname: '/trip-records', params: { id: String(trip.id) } });",
      'return;',
    ],
  );
  // 戻る・置き換えの呼び出しは、離れた印の確かめより後ろにしか無い（二重に戻らない）
  const guardPos = text.indexOf('if (leftRef.current) return;');
  assert.ok(guardPos >= 0);
  const routerCalls = [...text.matchAll(/\brouter\.(\w+)\(/g)];
  assert.deepEqual(routerCalls.map((m) => m[1]), ['canGoBack', 'back', 'replace'], 'saveRecord の router の使い方はこの3つだけ');
  for (const m of routerCalls) assert.ok(m.index > guardPos, `router.${m[1]} は離れた印の確かめより後ろ`);
  // 保存されなかった時：台帳へ戻す → 離れていたら（前に保存できていなければ）その場で消す → 実行中なら知らせない → 断り・失敗は離れていても知らせる
  const backIdx = body.findIndex((s) => t(s) === 'createdFilesRef.current = photo !== null ? [photo] : [];');
  assert.ok(backIdx >= 0);
  assert.equal(t(body[backIdx + 1]), 'if (leftRef.current && !savedRef.current) void removeCreatedFiles();');
  assert.equal(t(body[backIdx + 2]), "if (outcome.kind === 'busy' && savedRef.current) return;");
  const alertStmt = body.find((s) => t(s).startsWith('Alert.alert('));
  assert.ok(alertStmt, '断られた・失敗した時の知らせは saveRecord の直下（離れた印で囲まない）');
  assert.ok(body.indexOf(alertStmt) > backIdx + 2);
  // 保存を待った後に、この画面の state を触らない（hook の setSaving・再読み込みの setResult は、閉じた画面の後でも React 19 では何も起きない）
  assert.equal(count(text, /\bawait\b/g), 1, 'saveRecord の await は保存の1つだけ');
  assert.equal(/\bset[A-Z]\w*\(/.test(text), false, 'saveRecord は画面の state を直接変えない');
  // 聞き手の素通しの枝は、離れた印を立てて何もしない（確認も出さない・止めない）
  assert.match(SCREEN, /if \(add\.saving\) \{\s*leftRef\.current = true;\s*return;\s*\}/);
});

test('B6-S11 保存ボタンの二重押し（通しの独立監査 小-A）：入口の handleSave が、この画面の保存が実行中の同期の印（saveRunningRef）を先頭で見て返り・保存を待つ前に立て・終われば成功・失敗・実行中・例外のどれでも finally で戻す。保存の中身（saveRecord）は印に触れない', () => {
  // 印：宣言は1つ（`add.saving` は state で、再描画の前の2回押しでは古い値のまま通る。ref は同期）。`addEntry` の印〈use-history.ts の savingRef〉とは別の物（B6-S5）
  assert.equal(count(SCREEN, /const saveRunningRef = useRef\(false\);/g), 1);
  const tree = sf(SCREEN, 'trip-record-add.tsx');
  const idents = (name) => { const r = []; const visit = (n) => { if (ts.isIdentifier(n) && n.text === name) r.push(n); ts.forEachChild(n, visit); }; visit(tree); return r; };
  assert.equal(idents('saveRunningRef').length, 9, '印の名前は宣言・先頭で見る・立てる・戻すと、写真を採る前と写真の3つの入口・外からのリンクを捨てる判断で読む物だけ（保存の中身は触らない）');
  assert.match(SCREEN, /if \(saveRunningRef\.current \|\| savedRef\.current \|\| leftRef\.current\) \{\s*await discardUnsavedPhoto\(destUri\);\s*return;/, '増えた1つは、写しを待った後の読み取り（H-X67）');
  // 入口：先頭で見て返る → 保存を待つ前に立てる → try／finally（catch なし＝例外は呼び出し元へ通し、印は必ず戻す）
  const { node } = screenFnNode('handleSave');
  const hs = ts.createSourceFile('h.tsx', node.getText(), ts.ScriptTarget.ES2022, true, ts.ScriptKind.TSX);
  const body = hs.statements[0].body.statements;
  const t = (s) => norm(s.getText(hs));
  assert.equal(body.length, 3, '入口は3つの文だけ（見る・立てる・try）');
  assert.equal(t(body[0]), 'if (saveRunningRef.current) return;', '先頭で見て、実行中なら何もせず返る');
  assert.equal(t(body[1]), 'saveRunningRef.current = true;', '立てるのは保存を待つ前（同期）');
  const tr = body[2];
  assert.ok(ts.isTryStatement(tr), '待つのは try の中');
  assert.equal(tr.catchClause, undefined, 'catch で例外を握りつぶさない');
  assert.deepEqual(tr.tryBlock.statements.map(t), ['await saveRecord();'], 'try の中は保存の中身を待つだけ');
  assert.ok(tr.finallyBlock, '戻すのは finally');
  assert.deepEqual(tr.finallyBlock.statements.map(t), ['saveRunningRef.current = false;'], 'finally は印を戻すだけ（成功・失敗・実行中・例外のどれでも）');
  // 保存の中身は入口からだけ呼ぶ・保存ボタンは入口を呼ぶ（保存の中身を直接呼ぶと印を通らない）
  assert.equal(idents('saveRecord').length, 2, '保存の中身は宣言と入口の呼び出しの2つだけ');
  assert.equal(idents('handleSave').length, 2, '入口は宣言と保存ボタンの呼び出しの2つだけ');
  assert.match(SCREEN, /onPress=\{\(\) => \{ void handleSave\(\); \}\}/);
  // 保存の中身の先頭の判定は今まで通り（実行中の hook の state・入力の評価）
  assert.match(SCREEN, /async function saveRecord\(\) \{\s*if \(evaluation === null \|\| evaluation\.input === null \|\| add\.saving\) return;/);
});
