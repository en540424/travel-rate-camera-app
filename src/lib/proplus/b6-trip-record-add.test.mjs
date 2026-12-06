/**
 * H-X25 5-B・B6：「記録の追加」の画面（`app/trip-record-add.tsx`・`.web.tsx`）・hook（`hooks/use-trip-record-add.ts`）・旅行の記録の画面の「記録を追加」の結線を、構文木と文字で固定する（静的な試験）。
 * 実行して確かめる試験は `utils/trip-record-add-core.test.mjs`（核の表）と `hooks/use-trip-record-add-hx25.test.mjs`（hook の本物のソースを実行・本物の DB）。画面の描画は `node --test` で描けない。
 * 題の先頭の `B6-S*` は、変異検査（`scripts/hx25-5b-mutation-check.mjs`）が「止めるはずの試験」を引く目印。
 *   B6-S1 画面：経路の引数 `tripId` を生のまま hook へ渡し（`parseInt` などで読まない）、門の4つの場合（読み込み中・見つからない・追加できない・入力の欄）を分け、保存は hook の `save` に核が作った値だけを渡す
 *   B6-S2 旅行・使用中の旅行・為替・設定を書かない・使わない：画面・Web 版・hook・核・印のどれも `useTrips`・`use-fx*`・`fx-actions-core`・`setTripAutoRate`・`confirmTripAutoRate`・`editTrip`・`setActiveTrip`・`restoreTrip`・`UPDATE trips`・`manual_rate` を持たない。import は許可の一覧だけ
 *   B6-S3 `saveHistoryEntryToTrip` を呼ぶのは hook の1か所だけ（呼び出しも参照も）
 *   B6-S4 保存の直列化の印：モジュールに1つ（`history-save-mark.ts`）・hook が流れへ渡す印はそれ。書き込み後の再読み込みは握る（`reloadQuietly`）
 *   B6-S5 範囲の限界（親の判断待ち）：`addEntry` の印（`use-history.ts` の `savingRef`）とは別の物。共有には保護領域（W-07 ①）の変更が要る
 *   B6-S6 経路・Web 版・辞書：Stack に登録・Web 版は案内だけ（本体と同じ名前の非 Web 版がある）・画面の文はすべて辞書のキー（日本語の直書きなし）・13言語
 *   B6-S7 旅行の記録の画面：「記録を追加」は核の `entry.canAddRecord` が真の時だけ・行き先は核の定数と旅行の id（`tripId`）・フッターの外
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
  assert.match(HOOK, /const route = parseRouteTripId\(rawTripId\);/);
  assert.match(HOOK, /const id = routeTripToRead\(route\);/);
  assert.equal(count(HOOK, /\bparseRouteTripId\(/g), 1);
  // 門：読み込み中は何も出さず、見つからない・追加できないは文と戻るボタン、入力の欄は門を通った旅行だけ
  assert.match(SCREEN, /if \(add\.gate\.kind === 'loading'\) return <View style=\{styles\.screen\} \/>;/);
  assert.match(SCREEN, /add\.gate\.kind === 'notFound' \|\| add\.gate\.kind === 'notAllowed'/);
  assert.match(SCREEN, /add\.gate\.kind === 'notFound' \? t\('tripEdit\.notFound'\) : t\('tripRecordAdd\.notAllowed'\)/);
  assert.match(SCREEN, /<AddForm key=\{add\.gate\.trip\.id\} add=\{add\} trip=\{add\.gate\.trip\} plan=\{add\.plan\} \/>/);
  assert.ok(SCREEN.indexOf("add.gate.kind === 'loading'") < SCREEN.indexOf('<AddForm'), '門の分岐は入力の欄より前');
  assert.ok(SCREEN.indexOf("add.gate.kind === 'notAllowed'") < SCREEN.indexOf('<AddForm'));
  // 保存：核が検査して作った値（`evaluation.input`）だけ。画面で4つの値・出所・日付を組み立てない
  assert.equal(count(SCREEN, /\badd\.save\(/g), 1);
  assert.match(SCREEN, /const input = photoUri !== null \? \{ \.\.\.evaluation\.input, imageUri: photoUri \} : evaluation\.input;/);
  assert.match(SCREEN, /const outcome = await add\.save\(input\);/);
  assert.match(SCREEN, /if \(evaluation === null \|\| evaluation\.input === null \|\| add\.saving\) return;/);
  assert.match(SCREEN, /const evaluation = add\.evaluate\(\{ amountText, rateText, memo, category, isPurchased, date, decimalSeparator \}\);/);
  for (const bad of ['jpyAmount', 'foreignAmount', 'rateUsed', 'provenance', 'expectedHome', 'entryDate', 'converterSaveValues', 'resolveTripRate', 'toDateKey']) {
    assert.equal(SCREEN.includes(bad), false, `画面は ${bad} を組み立てない（核が作る）`);
  }
  // 閉じるのは保存できた時だけ。断られた・失敗した時は文を出して画面に残る（理由の文は核が選ぶ）
  assert.match(SCREEN, /if \(outcome\.kind === 'saved'\) \{[\s\S]*?savedRef\.current = true;[\s\S]*?router\.back\(\)[\s\S]*?return;\s*\}/);
  assert.match(SCREEN, /if \(outcome\.kind === 'busy'\) return;/);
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
    '@/config/limits', '@/db/queries/history-save-flow', '@/db/queries/trips', '@/hooks/history-save-mark', '@/hooks/use-purchases', '@/hooks/use-resolved-trip-rate',
    '@/lib/proplus/opened-trip-core', '@/utils/history-date-core', '@/utils/trip-record-add-core', 'expo-sqlite', 'expo-sqlite', 'react',
  ].sort());
  // 旅行の queries から取るのは `getTripById` だけ
  assert.match(HOOK, /import \{ getTripById \} from '@\/db\/queries\/trips';/);
  assert.deepEqual(importPaths(SCREEN, 's.tsx'), [
    '@/components/domain', '@/components/domain/PhotoChangeSheet', '@/components/fit-photo', '@/components/number-input-error', '@/components/photo-modal', '@/components/themed-text', '@/components/ui',
    '@/config/categories', '@/constants/currencies', '@/hooks/use-amount-input-guard', '@/hooks/use-rate-labels', '@/hooks/use-trip-record-add', '@/i18n', '@/i18n/device-number-format',
    '@/i18n/weekday-keys', '@/theme/tokens', '@/utils/decimal-input', '@/utils/format', '@/utils/home-currency-core', '@/utils/trip-period-core', '@/utils/trip-record-add-core',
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

test('B6-S5 範囲の限界：`addEntry` の印（`use-history.ts` の `savingRef`）とは別の物。共有には保護領域（W-07 ①）の変更が要る', () => {
  const hist = stripComments(readRepo('src/hooks/use-history.ts'));
  // 今のまま：hook ごとの `useRef(false)` が1つ・新しい印を使わない・新しい入口を呼ばない
  assert.equal(count(hist, /\bconst savingRef = useRef\(false\);/g), 1);
  assert.equal(hist.includes('history-save-mark'), false);
  assert.equal(hist.includes('saveHistoryEntryToTrip'), false);
  // 新しい入口は `addEntry` の保存の流れ（`saveHistoryEntry`）を呼ばない
  assert.equal(HOOK.includes('saveHistoryEntry('), false);
  // 印の持ち主を1つにするなら、この試験と `use-history-hook-w07.test.mjs` の ① を一緒に変える（親の判断）。ここは今の分け方を固定する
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
    'tripRecordAdd.notAllowed', 'tripRecordAdd.blocked.readOnly', 'tripRecordAdd.blocked.unreadable', 'tripRecordAdd.blocked.missing', 'tripRecordAdd.intro', 'tripRecordAdd.date.label',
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
  assert.ok(trec.indexOf('entry.canAddRecord') < trec.indexOf('<View style={styles.footer}>'));
  // 「終了を解く」道・使用中の旅行を選ぶ道を足していない（B4-S2 の確かめと同じ名前）
  for (const bad of ['activeTrip', 'setActiveTrip', 'switchTrip', 'restoreTrip', 'editTrip']) assert.equal(trec.includes(bad), false, bad);
});
