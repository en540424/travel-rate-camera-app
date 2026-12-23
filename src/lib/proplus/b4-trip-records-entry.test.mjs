/**
 * H-X25 5-B（B4）：旅行の記録の画面（`app/trip-records.tsx`）から、その旅行の Pro+ のデータ・手入力の記録の追加へ入る道。
 * 核 `lib/trip-records-entry-core.ts` の表（Pro+ の見え方 4 種 × 終了/生きている × 無料/Pro/Pro+）・行き先の形（経路の引数 `tripId`・一覧が読み戻せる）・
 * 公開フラグが偽の本番で行が出ない事・無料版は「記録を追加」が出ない事（D1）・画面の結線（静的）と、前の単位の検品の小2つ
 * （listPin：`openSave` の `h` を書き換える書き方を止める・第1引数の確かめ）。
 * 題の先頭の `B4-N` は、変異検査（`scripts/hx25-5b-mutation-check.mjs`）が「止めるはずの試験」を引く目印。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

import { listPinOptionsOf, listPinViolations, stripComments } from './proplus-static-sources.mjs';

// 本番相当（開発用の上限の迂回が効かない状態）で `config/limits.ts` を読む
globalThis.__DEV__ = false;
register('./ts-resolve-hook.mjs', import.meta.url);

const E = await import('../trip-records-entry-core.ts');
const Core = await import('./opened-trip-core.ts');
const Limits = await import('../../config/limits.ts');
const Perm = await import('./proplus-permissions-core.ts');
const Plan = await import('../plan-tier-core.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator, APP_LANGUAGES } = await import('../../i18n/i18n-core.ts');

const ROOT = new URL('../../../', import.meta.url);
const readRepo = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8').replace(/\r\n/g, '\n');
const SCREEN_PATH = 'src/app/trip-records.tsx';
const SCREEN = stripComments(readRepo(SCREEN_PATH));
const CORE_SRC = stripComments(readRepo('src/lib/trip-records-entry-core.ts'));
const T = createTranslator(DICTIONARIES, 'ja');

const ACCESS = ['hidden', 'upsell', 'read_only', 'full'];
/** 期待する Pro+ の行（核とは別に書いた表。並びも固定）：[key, 題のキー, 日本語の題, 行き先の画面] */
const WANT_ROWS = [
  ['hub', 'proplus.hub.title', '旅のしおり', '/proplus/trip-hub'], // PP-01 の旅行ハブ（一番上）
  ['notes', 'proplus.notes.title', '旅行メモ', '/proplus/notes'],
  ['schedule', 'proplus.feature.schedule.title', '旅行の予定', '/proplus/schedule'],
  ['map', 'proplus.feature.map.title', '買い物マップ', '/proplus/map'], // 終了した旅行の場所・予定の「地図で開く」へ入る道（H-X25 5-B の通しの独立監査 中-1）
  ['lists', 'proplus.lists.title', 'リスト', '/proplus/lists'],
  ['reminders', 'proplus.reminders.title', 'リマインダー', '/proplus/reminders'],
  ['attachments', 'proplus.attachments.title', '添付', '/proplus/attachments'],
];
const wantRows = (tripId) => WANT_ROWS.map(([key, labelKey, , pathname]) => ({ key, labelKey, href: { pathname, params: { tripId: String(tripId) } } }));

/** プランごとの状態（本物の判定 `config/limits.ts`・`plan-tier-core.ts` から作る）：旅行 7 が終了している／生きている（無料版は記録対象＝7） */
function planState(plan, ended) {
  const isPro = Plan.hasProAccess(plan === 'free' ? 'free' : plan === 'pro' ? 'pro' : 'pro_plus');
  const recordingTripId = ended ? null : 7; // 終了した旅行は記録対象にならない（`resolveRecordingTripId` は生きている旅行だけから選ぶ）
  return { isPro, readOnly: Limits.isTripReadOnly(isPro, 7, recordingTripId) };
}

// ─── 核の表 ───────────────────────────────────────────────────────────────────────

test('B4-1 表：Pro+ の見え方 4 種 × 終了/生きている × 無料/Pro/Pro+ の全組。行は hidden 以外で7行（旅のしおり・メモ・予定・場所・リスト・リマインダー・添付）・「記録を追加」は Pro・Pro+ で終了した旅行だけ（独立に書いた表と同じ）', () => {
  let n = 0;
  for (const access of ACCESS) for (const ended of [false, true]) for (const plan of ['free', 'pro', 'pro_plus']) {
    n++;
    const { isPro, readOnly } = planState(plan, ended);
    const got = E.tripRecordsEntry({ access, tripId: 7, ended, readOnly, isPro });
    const label = `${access}/${ended ? '終了' : '生きている'}/${plan}`;
    // 期待（独立に書く）：行＝hidden でなければ7行・追加＝Pro 以上かつ終了した旅行
    const wantCanAdd = (plan === 'pro' || plan === 'pro_plus') && ended;
    assert.deepEqual(got, { proPlusRows: access === 'hidden' ? [] : wantRows(7), canAddRecord: wantCanAdd }, label);
  }
  assert.equal(n, 4 * 2 * 3);
  // 無料版の状態は本物の判定から来ている（終了した旅行＝閲覧のみ・記録対象の旅行＝閲覧のみでない・Pro は常に閲覧のみでない）
  assert.deepEqual(planState('free', true), { isPro: false, readOnly: true });
  assert.deepEqual(planState('free', false), { isPro: false, readOnly: false });
  assert.deepEqual(planState('pro', true), { isPro: true, readOnly: false });
  assert.deepEqual(planState('pro_plus', true), { isPro: true, readOnly: false });
});

test('B4-2 「記録を追加」：isPro × 終了 × 閲覧のみ の8通り（食い違う組も）。Pro 以上で、終了していて、閲覧のみでない時だけ', () => {
  const WANT = [
    // [isPro, ended, readOnly, 期待]
    [false, false, false, false],
    [false, false, true, false],
    [false, true, false, false], // 開発用の迂回で、無料版が閲覧のみでなくなっていても出さない（D1：無料版は終了した旅行へ足さない）
    [false, true, true, false],
    [true, false, false, false], // 生きている旅行は、いつもの記録の道（カメラ・換算）で足す
    [true, false, true, false],
    [true, true, false, true],
    [true, true, true, false], // 食い違った組は出さない側へ倒す
  ];
  for (const [isPro, ended, readOnly, want] of WANT) {
    for (const access of ACCESS) assert.equal(E.tripRecordsEntry({ access, tripId: 7, ended, readOnly, isPro }).canAddRecord, want, `${isPro}/${ended}/${readOnly}/${access}`);
  }
});

test('B4-3 行き先の形：7行の並び・題のキー・日本語の題・画面が決めた通り。引数は tripId だけ（文字）で、一覧が読み戻すと同じ旅行（routeTripParams と同じ形）', () => {
  for (const id of [1, 7, 42, 2147483647, 9999999999, 1766480000000, 9007199254740991]) {
    const rows = E.tripRecordsEntry({ access: 'full', tripId: id, ended: true, readOnly: false, isPro: true }).proPlusRows;
    assert.deepEqual(rows, wantRows(id), `id=${id}`);
    assert.deepEqual(rows.map((r) => r.key), WANT_ROWS.map((r) => r[0]), '並び');
    for (const r of rows) {
      assert.deepEqual(Object.keys(r.href).sort(), ['params', 'pathname'], 'href は pathname と params だけ');
      assert.deepEqual(Object.keys(r.href.params), ['tripId'], '引数は tripId だけ（kind・scope・id などを足さない）');
      assert.equal(typeof r.href.params.tripId, 'string');
      // 一覧の画面は `parseRouteTripId(params.tripId)` で読む：同じ旅行に戻る・使用中の旅行へ落ちない
      assert.deepEqual(Core.parseRouteTripId(r.href.params.tripId), { kind: 'id', id }, `${r.key}: 読み戻し`);
      // 他の画面と同じ形（routeTripParams）
      assert.deepEqual(r.href.params, Core.routeTripParams({ kind: 'id', id }), `${r.key}: routeTripParams と同じ形`);
    }
    // 行の引数は互いに別の物（1つを書き換えても他へ移らない）
    assert.notEqual(rows[0].href.params, rows[1].href.params);
  }
  // 日本語の題は、既存の Pro+ の語（新しいキーを作らない）
  assert.deepEqual(WANT_ROWS.map(([, k]) => T(k)), WANT_ROWS.map(([, , ja]) => ja));
});

test('B4-4 公開フラグが偽の本番：どのプラン・どの状態でも Pro+ の行が出ない（hidden）。フラグが真なら hidden 以外で出る。入口の判定（!== hidden）と同じ', () => {
  // 権利の判定（本物）：フラグが偽なら、契約・データ・読み込みの状態に依らず 'hidden'
  const LOADS = [{ status: 'loading' }, { status: 'ok' }, { status: 'empty' }, { status: 'blocked', reason: 'read_error' }];
  let hiddenCount = 0;
  for (const hasProPlus of [false, true]) for (const hasData of [false, true]) for (const loadStatus of LOADS) {
    const off = Perm.resolveProPlusAccess({ flagEnabled: false, hasProPlus, hasData, loadStatus });
    assert.equal(off, 'hidden', `flag 偽: ${hasProPlus}/${hasData}/${loadStatus.status}`);
    hiddenCount++;
    for (const ended of [false, true]) for (const plan of ['free', 'pro', 'pro_plus']) {
      const { isPro, readOnly } = planState(plan, ended);
      assert.deepEqual(E.tripRecordsEntry({ access: off, tripId: 7, ended, readOnly, isPro }).proPlusRows, [], `本番: ${plan}/${ended}`);
    }
    const on = Perm.resolveProPlusAccess({ flagEnabled: true, hasProPlus, hasData, loadStatus });
    assert.notEqual(on, 'hidden', 'フラグが真なら hidden にならない');
    assert.equal(E.tripRecordsEntry({ access: on, tripId: 7, ended: true, readOnly: false, isPro: true }).proPlusRows.length, WANT_ROWS.length);
  }
  assert.equal(hiddenCount, 2 * 2 * 4);
  // 行が出る条件は、入口の判定 `useProPlusEntryVisible`（`useProPlusAccess() !== 'hidden'`）と同じ
  for (const access of ACCESS) assert.equal(E.tripRecordsEntry({ access, tripId: 7, ended: true, readOnly: false, isPro: true }).proPlusRows.length > 0, access !== 'hidden', access);
  assert.match(readRepo('src/hooks/use-proplus.ts'), /export function useProPlusEntryVisible\(\): boolean \{\s*return useProPlusAccess\(\) !== 'hidden';/);
});

test('B4-5 旅行の id が正しい形でない時（0・負・小数・NaN・無限・桁あふれ・安全でない整数）：行も「記録を追加」も出さない（形の違う引数を作らない）', () => {
  for (const tripId of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53, 1e16, 1e21]) {
    for (const access of ACCESS) {
      assert.deepEqual(E.tripRecordsEntry({ access, tripId, ended: true, readOnly: false, isPro: true }), { proPlusRows: [], canAddRecord: false }, `${tripId}/${access}`);
    }
  }
});

test('B4-6 無料版（D1）：どの見え方・終了の有無・閲覧のみの有無でも「記録を追加」を出さない。Pro・Pro+ の終了した旅行の組だけが出す', () => {
  for (const access of ACCESS) for (const ended of [false, true]) for (const readOnly of [false, true]) {
    assert.equal(E.tripRecordsEntry({ access, tripId: 7, ended, readOnly, isPro: false }).canAddRecord, false, `free/${access}/${ended}/${readOnly}`);
  }
  // 無料版の本物の状態（終了した旅行＝閲覧のみ）
  const free = planState('free', true);
  assert.equal(free.isPro, false);
  assert.equal(E.tripRecordsEntry({ access: 'full', tripId: 7, ended: true, readOnly: free.readOnly, isPro: free.isPro }).canAddRecord, false);
  // 出す組はこの1つだけ（全組の中で）
  let shown = 0;
  for (const access of ACCESS) for (const ended of [false, true]) for (const readOnly of [false, true]) for (const isPro of [false, true]) {
    if (E.tripRecordsEntry({ access, tripId: 7, ended, readOnly, isPro }).canAddRecord) {
      shown++;
      assert.deepEqual({ ended, readOnly, isPro }, { ended: true, readOnly: false, isPro: true });
    }
  }
  assert.equal(shown, ACCESS.length, '見え方 4 種ぶん（見え方には依らない）');
});

test('B4-7 行き先の定数（B6 の「記録を追加」の画面）：核に置くだけ。まだ画面に結ばない。Pro+ の行の行き先とは別', () => {
  assert.equal(E.TRIP_RECORD_ADD_PATHNAME, '/trip-record-add');
  const rows = E.tripRecordsEntry({ access: 'full', tripId: 7, ended: true, readOnly: false, isPro: true }).proPlusRows;
  for (const r of rows) assert.ok(r.href.pathname.startsWith('/proplus/'), r.key);
  assert.equal(rows.some((r) => r.href.pathname === E.TRIP_RECORD_ADD_PATHNAME), false);
});

test('B4-8 辞書：行の題は核に書いたキーで、13言語すべてにある（PP-01 の `proplus.hub.title` のほかは既存のキー）', () => {
  assert.equal(APP_LANGUAGES.length, 13);
  for (const lang of APP_LANGUAGES) {
    const dict = DICTIONARIES[lang];
    for (const [, key] of WANT_ROWS) {
      const v = dict[key];
      assert.ok(v !== undefined && v !== '', `${lang}: ${key}`);
    }
  }
  // 核が使うキーは表の通り（`tripRecords.*` の新しいキーは無い）
  const used = [...CORE_SRC.matchAll(/labelKey: '([^']+)'/g)].map((m) => m[1]);
  assert.deepEqual(used, WANT_ROWS.map((r) => r[1]));
});

test('B4-9 行き先の画面：7行すべての行き先は実在する Pro+ の画面で、経路の引数 tripId を読む（読まない画面へ行くと、使用中の旅行の一覧になる）。場所（買い物マップ）の行は /proplus/map', () => {
  const rows = E.tripRecordsEntry({ access: 'full', tripId: 7, ended: true, readOnly: false, isPro: true }).proPlusRows;
  assert.deepEqual(rows.map((r) => r.href.pathname), WANT_ROWS.map((r) => r[3]));
  assert.ok(rows.some((r) => r.key === 'map' && r.href.pathname === '/proplus/map'), '終了した旅行の場所（買い物マップ）への入口');
  for (const r of rows) {
    const rel = `src/app${r.href.pathname}.tsx`;
    assert.ok(fs.existsSync(new URL(rel, ROOT)), `${r.key}: 画面がある ${rel}`);
    const src = stripComments(readRepo(rel));
    // 経路の引数 tripId を取って（useLocalSearchParams）、厳密に読む（parseRouteTripId）
    assert.match(src, /useLocalSearchParams<\{[^}]*\btripId\?: string \| string\[\][^}]*\}>\(\)/, `${r.key}: useLocalSearchParams で tripId を取る`);
    assert.match(src, /parseRouteTripId\((?:params\.tripId|tripParam)\)/, `${r.key}: parseRouteTripId で読む`);
  }
});

// ─── 画面の結線（静的） ───────────────────────────────────────────────────────────

test('B4-S1 画面：核を trip.id・archived・readOnly・isPro・Pro+ の見え方で1回呼び、行は row.href で開く。判断は核が持つ（画面は hidden の比較をしない・行き先を直書きしない）', () => {
  const count = (re) => [...SCREEN.matchAll(re)].length;
  assert.equal(count(/\buseProPlusAccess\(\)/g), 1);
  assert.match(SCREEN, /const proPlusAccess = useProPlusAccess\(\);/);
  assert.equal(count(/\buseIsPro\(\)/g), 1);
  assert.match(SCREEN, /const isPro = useIsPro\(\);/);
  assert.equal(count(/\btripRecordsEntry\(/g), 1);
  assert.match(SCREEN, /const entry = tripRecordsEntry\(\{ access: proPlusAccess, tripId: trip\.id, ended: archived, readOnly, isPro \}\);/);
  assert.match(SCREEN, /const archived = trip\.archived_at != null;/);
  assert.match(SCREEN, /const readOnly = isReadOnlyTrip\(trip\.id\);/);
  // 行：核が返した行だけを、核が決めた題・行き先で出す
  assert.match(SCREEN, /\{entry\.proPlusRows\.length > 0 && \(\s*<SettingSection title="Pro\+">\s*\{entry\.proPlusRows\.map\(\(row\) => \(\s*<SettingRow key=\{row\.key\} label=\{t\(row\.labelKey\)\} onPress=\{\(\) => router\.push\(row\.href\)\} \/>\s*\)\)\}\s*<\/SettingSection>\s*\)\}/);
  // `entry.canAddRecord` の使い方は B4-S3 が見る（B6 の画面ができるまで置かない）。ここは Pro+ の行の使い方だけ
  assert.deepEqual([...SCREEN.matchAll(/\bentry\.(\w+)/g)].map((m) => m[1]).filter((x) => x !== 'canAddRecord'), ['proPlusRows', 'proPlusRows'], 'entry の Pro+ の行の使い方は2か所（件数の確かめと並べる所）だけ');
  assert.equal(/\/proplus\//.test(SCREEN), false, '行き先を画面に書かない');
  assert.equal(/[!=]==?\s*'hidden'|'hidden'\s*[!=]==?/.test(SCREEN), false, '画面は Pro+ の見え方を hidden と比べない（判断は核。`overflow: \'hidden\'` の見た目の値は別）');
  assert.equal(count(/\bproPlusAccess\b/g), 2, 'proPlusAccess は取って（宣言）核へ渡す（1回）だけ');
  assert.equal(/useProPlusEntryVisible/.test(SCREEN), false);
  // フックは早い return の前（読み込み中に変わると、フックの数が変わる）
  const firstReturn = SCREEN.indexOf('if (trip === undefined)');
  assert.ok(firstReturn > 0);
  for (const hook of ['useProPlusAccess()', 'useIsPro()', 'useTrips()']) assert.ok(SCREEN.indexOf(hook) > 0 && SCREEN.indexOf(hook) < firstReturn, hook);
  assert.ok(SCREEN.indexOf('tripRecordsEntry(') > firstReturn, '核は trip が読めた後で呼ぶ（trip.id を使う）');
  // 行は Pro+ のデータだけ：画面の中で Pro+ の store・データ・書き込みを使わない（件数も出さない）
  for (const bad of ['useProPlusData', 'useProPlusStore', 'proplus-store', 'useApplyFlow', 'apply(']) assert.equal(SCREEN.includes(bad), false, bad);
});

test('B4-S2 画面：今までの動きを変えない（useTrips の呼び出し・旅行の編集・再開のボタン・無料版の案内・記録の編集・使用中の旅行・終了を解く道）', () => {
  // 既存の論点（H-X25 §1-6）：useTrips() はそのまま1回・分割代入は isReadOnlyTrip だけ
  assert.equal([...SCREEN.matchAll(/\buseTrips\(\)/g)].length, 1);
  assert.match(SCREEN, /const \{ isReadOnlyTrip \} = useTrips\(\);/);
  // 旅行の編集・再開のボタンと、無料版の案内（Pro の案内）
  assert.match(SCREEN, /title=\{archived \? t\('tripRecords\.button\.editResume'\) : t\('trip\.action\.edit'\)\}/);
  assert.match(SCREEN, /router\.push\(\{ pathname: '\/trip-edit', params: \{ id: String\(trip\.id\) \} \}\)/);
  assert.match(SCREEN, /\{readOnly \? \(\s*<SecondaryButton title=\{t\('tripRecords\.proCta'\)\} onPress=\{\(\) => router\.push\('\/pro'\)\} \/>/);
  assert.match(SCREEN, /router\.push\(\{ pathname: '\/trip-record-edit', params: \{ id: String\(item\.id\) \} \}\)/);
  // 旅行を勝手に選ばない・終了を解かない・使用中を変えない：画面はこれらを使わない（useTrips の戻りも readOnly の判定だけ）
  for (const bad of ['activeTrip', 'setActiveTrip', 'switchTrip', 'restoreTrip', 'editTrip', 'endCurrent', 'useTripStore', 'archived_at =', 'use-fx', 'setTripAutoRate']) assert.equal(SCREEN.includes(bad), false, bad);
  // 辞書：この画面が使う既存のキーを消していない
  for (const key of ['tripRecords.button.editResume', 'tripRecords.proCta', 'tripRecords.badge.readOnly', 'tripRecords.badge.recording', 'tripRecords.empty', 'tripEdit.notFound']) assert.ok(SCREEN.includes(`'${key}'`), key);
});

test('B4-S3 手入力の「記録を追加」：B6 の画面ができるまで、画面に置かない（押しても何も書かない・存在しない行き先へ行かない）。画面ができたら、核の判定と定数で結ぶ', () => {
  const routeExists = fs.existsSync(new URL('src/app/trip-record-add.tsx', ROOT));
  if (!routeExists) {
    assert.equal(/trip-record-add|TRIP_RECORD_ADD_PATHNAME|canAddRecord/.test(SCREEN), false, 'B6 の画面が無い間は、画面に置かない');
  } else {
    // B6 ができた後：出すのは核の `entry.canAddRecord` が真の時だけ・行き先は核の定数
    assert.match(SCREEN, /entry\.canAddRecord/);
    assert.match(SCREEN, /TRIP_RECORD_ADD_PATHNAME/);
    assert.equal(/'\/trip-record-add'/.test(SCREEN), false, '行き先を直書きしない');
  }
  // 核は、使用中の旅行・store・DB・為替・Pro+ の store を知らない（旅行を勝手に選ばない）
  const imports = [...CORE_SRC.matchAll(/^import[^;]*from '([^']+)';/gm)].map((m) => m[1]).sort();
  assert.deepEqual(imports, ['@/i18n', '@/lib/proplus/opened-trip-core', '@/lib/proplus/proplus-access-core']);
  for (const bad of ['async ', 'await ', 'activeTrip', 'setActiveTrip', 'useTrips', 'useTripStore', 'restoreTrip', 'db.', 'fx']) assert.equal(CORE_SRC.includes(bad), false, `core: ${bad}`);
});

// ─── 前の単位（B3a・B3b）の検品の小 ─────────────────────────────────────────────────

/** 実物（リストの一覧）の、保存の画面を開く1行。この行の前へ、悪い書き方を1文足す */
const LISTS_PATH = 'src/app/proplus/lists.tsx';
const LISTS_CODE = stripComments(readRepo(LISTS_PATH));
const NAVIGATE_LINE = '    router.navigate(internalHref(h));';
const withBefore = (stmt) => LISTS_CODE.replace(NAVIGATE_LINE, `    ${stmt}\n${NAVIGATE_LINE}`);
const LISTS_OPTS = listPinOptionsOf(LISTS_PATH);

test('B4-S4 listPin（B3b の検品の小）：保存の画面を開く例外の `h` を書き換える書き方（代入・複合代入・++/--・プロパティへの代入・delete・分割代入・for-of/in・関数へ丸ごと渡す）は、宣言が1つでも止まる', () => {
  // 実物は通る（読むだけの使い方・別のオブジェクトの `h` という名前の欄への代入は止めない）
  assert.ok(LISTS_CODE.includes(NAVIGATE_LINE) && LISTS_CODE.split(NAVIGATE_LINE).length === 2, '入れ替えの目印が実物にちょうど1回ある');
  assert.deepEqual(listPinViolations(LISTS_CODE, LISTS_OPTS), []);
  for (const ok of ["const memo = h.params.memo;", 'const copy = { ...h };', 'tapGate.h = 1;', 'other.h.x = 1;', "const o = { h: 1 };", "const p = h.pathname;", 'const u = new URL(internalHref(h));', 'const m = new Map();', 'const e = new Error;', 'const s = tag`${h.pathname}`;', 'const t = tag`plain`;']) {
    assert.deepEqual(listPinViolations(withBefore(ok), LISTS_OPTS), [], `読むだけ・別の欄は通る: ${ok}`);
  }
  const FORMS = {
    // ①代入（`=`・複合・論理・最後の `^=`）：構文の「代入」の範囲全部
    plain: "h = { pathname: '/proplus/reminders-edit' } as any;",
    plusEq: "h += 'x';",
    nullishEq: 'h ??= other;',
    orEq: 'h ||= other;',
    andEq: 'h &&= other;',
    caretEq: 'h ^= 1;',
    // ②前置・後置の ++ / --
    preInc: '++h;',
    preDec: '--h;',
    postInc: 'h++;',
    postDec: 'h--;',
    // 対象を包む書き方
    paren: '(h as any) = other;',
    nonNull: "h!.pathname = '/proplus/reminders-edit';",
    // プロパティ・添字（`internalHref` は h.pathname を読むので、これも別の行き先になる）
    prop: "h.pathname = '/proplus/reminders-edit';",
    elem: "h['pathname'] = '/proplus/reminders-edit';",
    propCompound: "h.params.memo += 'x';",
    propInc: 'h.n++;',
    propDec: '--h.n;',
    // ③delete
    del: 'delete h.pathname;',
    // ⑤分割代入の対象
    arrayTarget: '[h] = [other];',
    objShorthand: '({ h } = other);',
    objProperty: '({ a: h } = other);',
    objSpread: '({ ...h } = other);',
    arraySpread: '[...h] = other;',
    arrayDefault: '[h = 1] = [];',
    arrayChain: "[h.pathname] = ['/proplus/reminders-edit'];",
    objChain: '({ a: h.pathname } = other);',
    // ④for-in / for-of（宣言でない変数）
    forOf: 'for (h of list) {}',
    forIn: 'for (h in list) {}',
    forOfChain: 'for (h.pathname of list) {}',
    // ⑥丸ごと関数へ渡す
    assign: "Object.assign(h, { pathname: '/proplus/reminders-edit' });",
    reflect: "Reflect.set(h, 'pathname', '/proplus/reminders-edit');",
    // ⑦`new` の引数・タグ付きテンプレートの埋め込み（H-X25 5-B B6 の検品の小）。別名・`...[h]` は範囲外（「未確認」）
    newArg: 'new Foo(h);',
    newArgSecond: 'new Foo(1, h);',
    newSpread: 'new Foo(...h);',
    newParen: 'new Foo((h as any));',
    taggedTemplate: 'tag`${h}`;',
    taggedTemplateSecond: 'tag`a${1}b${h}`;',
    taggedTemplateParen: 'tag`${(h as any)}`;',
  };
  for (const [name, stmt] of Object.entries(FORMS)) {
    const v = listPinViolations(withBefore(stmt), LISTS_OPTS);
    assert.ok(v.length > 0, `止まる: ${name}（${stmt}）`);
    // 止める理由は「例外を認めない」（`h` の宣言は引数の1つだけのまま＝宣言の数の確かめではない）
    assert.ok(v.some((x) => x.text.startsWith('internalHref(h) outside the single openSave')), `${name}: 例外を認めない理由で止まる`);
  }
  // `h` の宣言の数の確かめだけでは通っていた（今回の穴）：宣言は引数の1つだけ
  assert.equal([...withBefore(FORMS.plain).matchAll(/\(h: RecordSaveHandoff\)/g)].length, 1);
  assert.equal([...withBefore(FORMS.plain).matchAll(/\b(?:const|let|var)\s+h\b/g)].length, 0);
  // 例外はリストの一覧だけ：ほかの画面（listsActions なし）では、そもそも `internalHref(h)` を止める
  assert.ok(listPinViolations(LISTS_CODE, {}).length > 0);
});
