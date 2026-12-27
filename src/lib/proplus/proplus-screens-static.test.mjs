/**
 * Pro+ の画面（操作の流れ `useApplyFlow` を使う画面の全部）への、静的な一般の規則（W-14 の再確認の指摘 B1〜B13・W-15・W-16a の検品 M01〜M16）。
 * `proplusScreenViolations`（`proplus-static-sources.mjs`）を **対象の全部へ同じに当てる**。画面ごとの文字列の固定ではなく、
 * 「余計な書き方が無い」を見る。規則が空振りしていないことを、誤った書き方を実際のソースへ**メモリ上で**入れて確かめる（B1〜B13・M01〜M16・Z01〜）。
 *
 * ── この検査が守る範囲 ──
 * 画面（`src/app/proplus/{notes,lists,reminders}*.tsx` と、`use-apply-flow` を使う画面）の**書き方**：
 *   結果を読まない（`.ok`・`.then`・`await`）・離れる動きを渡さない／書かない（`flow.run(` を囲む処理に `router` が無い）・store の `apply`・`access` を直接使わない・
 *   `@/hooks/use-proplus*`・`@/stores/*`・`@/hooks/use-apply-flow` を別名（`as`）で import しない・`access`・`loadStatus`・`deleteIncomplete`・`saveUnknown` は省略形でだけ渡す・
 *   `data` を作り直さない・`setDraft` は宣言と `applyXxxPatch` 経由だけ（別名・受け渡しも数える）・操作は `flow.run(buildXxxOp(...))` の直後だけ・
 *   保存の入口の確かめ・追加／写す画面の旅行は `pinOpenedTripId` の結果だけ（`activeTripId` を直接渡さない・`toTripId` は `tripId`）。
 *   hook（`use-apply-flow.ts`）は「純粋関数の呼び出しが1つずつ・分岐が無い・`opts` をそのまま渡す・結線が決まった形」を数えて固定する。**さらに、結ぶだけの hook・部品の本文そのもの**
 *   （`use-apply-flow.ts`・`use-trip-boot.ts`・`use-active-trip-reader*.ts`・`proplus-trip-gate.tsx`）を、構文木から作り直した文（コメント・空白は無視）で期待値（`hook-frozen-bodies.mjs`）と
 *   そのまま比べる（独立検品の指摘 B：同じ名前を別に定義し直す書き換え〈`setDeleting` を何もしない包みにする・`setErrors` を常に空にする・`readAllTrips` を偽物にする〉は、数え方では通り抜けるため）。
 *   **hook を直す時は、期待値も一緒に直す**（`node src/lib/proplus/hook-freeze.mjs` の出力を見て貼り替える。わざと止めている）。
 *   hook の**判断そのもの**（opts → 流れ・戻る動き・旅行の確かめ・後始末）は、ここではなく `screen-flow-core.test.mjs` が純粋関数を**実行して**確かめる。
 *   使用中の旅行の読み込み（Pro+ の layout の門）の判断は `active-trip-boot-core.test.mjs`。ここでは「layout の中だけ・書かない・通貨は旅行を入れる所と組で1回だけ（単位 G）」を静的に固定する。
 * ── 守れない範囲（文字の形の検査の限界。ここへ規則を足し続けない）──
 *   意味は見ない。次は止まらない：①別の関数・useEffect の中へ移した**`router.push`・`router.navigate`**（呼ぶこと自体は止まらない。ただし**引数**は `routerCallViolations`（`static-ast-rules.mjs`）が `src/app/proplus/*.tsx` と `src/components/proplus/*.tsx` の全部で、
 *   アプリの中のパスのリテラル・`{ pathname: そのリテラル, params }`・`internalHref(…)` だけに限る〔この2か所の外は見ない〕。`this` 経由のグローバルは見ない）（`back`・`replace`・`dismiss` は、画面ごとの `useNavigation|router.back|router.replace|router.dismiss` の検査が
 *   どこに書いても止める。`push`・`navigate` は画面を開く入口に要るので禁じない）②`flow.run` を呼ばない経路での、`push`・`navigate` による遷移（状態の変化で別の画面へ行く）
 *   ③`useState` の別の名前の setter：下書き（`setDraft`）は3つの編集画面で宣言の形を固定した。**下書き以外の**状態を別の名前の setter で持つことは止まらない
 *   ④`buildXxxOp` の中身（操作の入力の正しさ）⑤辞書・見た目・文言 ⑥`tripId={state.tripId}` の `state` の中身が正しいか
 *   ⑦別のファイルでの再 export による別名（`export { useProPlusData as useAll } from '@/hooks/use-proplus';` を作り、画面は `useAll` を import する。
 *   画面の import 文に `as` は無く、`use-proplus` の名前も画面に出ない）⑧`flow.run` の第2引数の**値**（`leaveOnSuccess: false` など）：
 *   各入口の行は `*-screen-view.test.mjs` が固定している（ここでは名前〈欄〉だけを見る）⑨hook の固定は、**列挙したファイルの本文だけ**を見る
 *   （`import` で呼ぶ既存の別のファイルの中身は、そのファイルを固定していなければ見ない）。
 *   これらは、型（`tsc`）・core の試験（`*-screen-core.test.mjs`・`*-screen-view.test.mjs`）・独立検品・実機で見る。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { FROZEN_HOOK_BODIES } from './hook-frozen-bodies.mjs';
import { frozenBodyViolations, FROZEN_HOOK_PATHS, normalizedStatements } from './hook-freeze.mjs';
import { bannedIdentifierViolations, bootCurrencyViolations, dbUseViolations, effectDependencyNames, importAllowViolations, importedBindings, openTabViolations, routerCallViolations } from './static-ast-rules.mjs';
import { allowListViolations, applyFlowHookViolations, ATTACHMENT_ALLOW_PATHS, EDIT_ALLOW_PATHS, flowRunCount, flowScreenPaths, LIST_PIN_SCREENS, listPinOptionsOf, listPinViolations, listSources, OPENED_TRIP_ALLOW_PATHS, proplusScreenViolations, READ_ONLY_SCREEN_PATHS, readOnlyScreenViolations, readSource, SEARCH_IMPORT_ALLOW, stripComments } from './proplus-static-sources.mjs';

const EXPECTED_RUNS = {
  'src/app/proplus/notes.tsx': 2,
  'src/app/proplus/notes-edit.tsx': 2,
  'src/app/proplus/lists.tsx': 2,
  'src/app/proplus/lists-edit.tsx': 2,
  'src/app/proplus/lists-copy.tsx': 1,
  'src/app/proplus/reminders.tsx': 1,
  'src/app/proplus/reminders-edit.tsx': 2,
  // W-17：一覧は書かない（追加・詳細の画面を開くだけ）・追加は URL の保存1つ（画像は専用の hook）・詳細は削除1つ
  'src/app/proplus/attachments.tsx': 0,
  'src/app/proplus/attachments-add.tsx': 1,
  'src/app/proplus/attachments-detail.tsx': 1,
  // 単位3：予定は保存と削除（2）・場所は保存と削除と記録の紐付け（3）
  'src/app/proplus/event-edit.tsx': 2,
  'src/app/proplus/place-edit.tsx': 3,
  // PP-09-B：貼り付けて追加の保存1つ。PP-09-A：読み取った下書きの保存1つ（利用者が「追加」を押した時だけ）
  'src/app/proplus/import.tsx': 2,
};

/**
 * 操作の流れの `run` を hook へ渡すだけの画面（PP-09 の相談）。案の操作を作って流すのは `use-assistant` で、画面は `flow.run(` を呼ばないので、
 * 「画面が操作を組んで流す」前提の下の一般の規則は当てず、専用の試験で固定する。ここへ足すのは、同じ作りの画面だけ
 */
const HANDOFF_SCREENS = ['src/app/proplus/assist.tsx'];
const ownFlowScreens = () => flowScreenPaths().filter((p) => !HANDOFF_SCREENS.includes(p));

const codeOf = (p) => stripComments(readSource(p));
const rulesOf = (code) => [...new Set(proplusScreenViolations(code).map((v) => v.rule))].sort();

test('対象の画面：notes*・lists*・use-apply-flow を使う画面の全部。1つも漏れない', () => {
  const paths = ownFlowScreens();
  assert.deepEqual(paths, Object.keys(EXPECTED_RUNS).sort(), '画面を足したら、EXPECTED_RUNS（`flow.run(` の数）にも足す');
  // use-apply-flow・notes-/lists- の core を import する画面は、必ず対象に入っている
  const dir = 'src/app/proplus';
  for (const name of fs.readdirSync(dir)) {
    if (!name.endsWith('.tsx')) continue;
    const raw = readSource(`${dir}/${name}`);
    if (/@\/hooks\/use-apply-flow/.test(raw)) assert.ok(flowScreenPaths().includes(`${dir}/${name}`), `${name} が対象に入っていない`);
  }
});

test('全画面：誤った書き方が1つも無い（access・store・apply・data・結果・離れる動き・展開・操作の入力・下書き・保存の入口）', () => {
  for (const p of ownFlowScreens()) assert.deepEqual(proplusScreenViolations(codeOf(p)), [], p);
});

test('`flow.run(` を呼ぶ所の数を画面ごとに固定する（入口を足すとここが落ちる＝B10）', () => {
  for (const [p, n] of Object.entries(EXPECTED_RUNS)) assert.equal(flowRunCount(codeOf(p)), n, p);
});

test('flow の run を hook へ渡すだけの画面（相談）：自分で流さない・離れる動きを付けない・残る違反は作りの分だけ', () => {
  assert.deepEqual(flowScreenPaths().filter((p) => HANDOFF_SCREENS.includes(p)), HANDOFF_SCREENS);
  for (const p of HANDOFF_SCREENS) {
    const code = codeOf(p);
    assert.equal(flowRunCount(code), 0, p);
    assert.equal([...code.matchAll(/\buseApplyFlow\(\)/g)].length, 1, `${p}: 戻り先などの引数を渡さない`);
    assert.equal([...code.matchAll(/\bflow\.run\b/g)].length, 1, p);
    assert.match(code, /saving: flow\.busy, save: flow\.run,/, p);
    // 画面を動かすのは、経路から開いた確認の「やめる」で元の画面へ戻る 1 か所だけ（PP-09 単位 D。保存の流れとは別。成功・失敗では離れない）
    const cancelBack = /function cancelSend\(\) \{\s*if \(fromEntry\.current && router\.canGoBack\(\)\) router\.back\(\);\s*else reset\(\);\s*\}/g;
    assert.equal([...code.matchAll(cancelBack)].length, 1, p);
    assert.equal([...code.matchAll(/\bcancelSend\b/g)].length, 2, `${p}: 使うのは確認の「やめる」だけ`);
    assert.equal(/leaveOnSuccess|useNavigation|router\.|proplus-store|(?<!use-)\bapply\b|build\w+Op/.test(code.replace(cancelBack, '')), false, p);
    // 残るのは：権利と保存の結果を hook と核へ値で渡す（access・stateArg）・案の元のデータを核へ渡す（data）・相談の送信の待ち（result）・文字数の数え方（spread）。
    // 件数も固定する（同じ種類の書き方が増えたら、ここで落ちる）
    const counts = {};
    for (const v of proplusScreenViolations(code)) counts[v.rule] = (counts[v.rule] ?? 0) + 1;
    assert.deepEqual(counts, { access: 4, data: 6, result: 2, spread: 1, stateArg: 7 }, p);
  }
  // hook が渡す指定は、旅行の確かめだけ（成功しても離れない）
  const hook = codeOf('src/hooks/use-assistant.ts');
  assert.deepEqual([...hook.matchAll(/\{ requireTripId: [\w.]+ \}/g)].length, 2);
  assert.equal(/leaveOnSuccess|intent:/.test(hook), false);
});

test('画面は flow を `useApplyFlow` からだけ得る。`apply` の結果を読む道具（旅行の読み込み・遷移）は hook の中', () => {
  for (const p of ownFlowScreens()) {
    const code = codeOf(p);
    assert.ok(EXPECTED_RUNS[p] === 0 || /useApplyFlow\(/.test(code) || /flow: ApplyFlow/.test(code), `${p}: flow の出どころ（書かない画面は flow を持たない）`);
    if (EXPECTED_RUNS[p] === 0) assert.equal(/\bflow\.|\buseApplyFlow\b|\bApplyFlow\b/.test(code), false, `${p}: 書かない画面は flow を持たない`);
    assert.ok(!/useNavigation|router\.back|router\.replace|router\.dismiss/.test(code), `${p}: 離れる動きは flow が持つ（画面は戻る動きを書かない）`);
    assert.ok(!/\buseTrips\b|use-all-history|use-trip-reader/.test(code), `${p}: 旅行の読み込みは hook（use-all-trip-names）の中`);
  }
});

const HOOK = 'src/hooks/use-apply-flow.ts';

test('hook：React の状態と結ぶだけ（純粋関数の呼び出しが1つずつ・分岐が無い・opts はそのまま渡す・結線が決まった形）。判断は screen-flow-core の純粋関数', () => {
  const src = codeOf(HOOK);
  assert.deepEqual(applyFlowHookViolations(src), [], 'hook に判断・余計な分岐・結線の書き換えが無い');
  assert.match(src, /\(op: ProPlusOp, opts: ApplyFlowOptions = \{\}\): void =>/, 'run の返りは void');
  assert.match(src, /apply = useProPlusStore\(\(s\) => s\.apply\)/, 'store の apply は hook の中だけ');
  assert.match(src, /useFocusEffect/, '前面に来た時の後始末は hook が useFocusEffect で呼ぶ');
  // オプションの型は core にあり、データだけ（関数を渡す欄が無い）
  const core = stripComments(readSource('src/lib/proplus/screen-flow-core.ts'));
  const opts = /export type ApplyFlowOptions = \{([\s\S]*?)\n\};/.exec(core);
  assert.ok(opts, 'ApplyFlowOptions がある');
  assert.deepEqual([...opts[1].matchAll(/^\s*(\w+)\??:/gm)].map((m) => m[1]).sort(), ['intent', 'leaveOnSuccess', 'requireTripId', 'sharedItemId', 'sharedLink'], '渡せるのはデータだけ（関数を渡す欄が無い）');
  assert.ok(!/=>\s*void|\(\)\s*=>/.test(opts[1]), 'オプションに関数の型が無い');
  assert.equal(/\.runAsync|execAsync|INSERT|UPDATE |DELETE /.test(src), false, '旅行の確かめは読むだけ（DB へ書かない）');
});

test('旅行を読むだけの入口：useTrips を使わない（開いただけで使用中の旅行を選ばない・通貨の設定を変えない）。DB は旅行の表を読むだけ・新しい SQL を足さない', () => {
  // H-X25 5-B：経路の引数で開いた旅行の行を読む2つの hook（`use-opened-trip`）も同じ決まり（読むだけ）
  for (const p of [HOOK, 'src/hooks/use-all-trip-names.ts', 'src/hooks/use-trip-reader.ts', 'src/hooks/use-trip-reader.native.ts', 'src/hooks/use-opened-trip.ts', 'src/hooks/use-opened-trip.native.ts']) {
    const src = codeOf(p);
    assert.equal(/\buseTrips\b|hooks\/use-trips|setActiveTrip|useTripStore|settings-store|setSelectedCurrency/.test(src), false, `${p}: 旅行を選ぶ・通貨を変える副作用が無い`);
    assert.equal(/\.runAsync|execAsync|INSERT|UPDATE |DELETE |localStorage\.setItem/.test(src), false, `${p}: 書かない`);
    assert.equal(/\bSELECT\b/.test(src), false, `${p}: SQL を書かない（src/db の既存の関数を使う）`);
  }
  const native = codeOf('src/hooks/use-trip-reader.native.ts');
  assert.match(native, /getAllTrips\(db\)/, '終了した旅行も含めて読む（既存の getAllTrips）');
  assert.equal(/getActiveTrips/.test(native), false, 'アーカイブ済みを除く読み方（getActiveTrips）にしない');
  assert.match(codeOf('src/hooks/use-all-trip-names.ts'), /\.catch\(/, '読み取りの失敗を握って failed にする');
  assert.equal(/useAllHistory|use-all-history|getBudgetTotalsByTrip/.test(codeOf('src/hooks/use-all-trip-names.ts')), false, '旅行の名前のためだけに記録の合計を読まない');
});

// hook の書き換え（W-16a の検品の M24〜M27 と同じ意味のもの）：hook に判断を戻す・結線を変える書き換えは、構造の検査が止める
// （判断そのものの書き換えは、純粋関数の試験と `scripts/proplus-mutation-check.mjs` が止める）
const HOOK_MUTATIONS = [
  ['M24 leaveOnSuccess を true に固定する', 'buildApplyFlowDeps(tools(), () => apply(op), opts)', 'buildApplyFlowDeps(tools(), () => apply(op), { ...opts, leaveOnSuccess: true })'],
  ['M24b opts を作り直す', 'buildApplyFlowDeps(tools(), () => apply(op), opts)', "buildApplyFlowDeps(tools(), () => apply(op), { leaveOnSuccess: opts.leaveOnSuccess })"],
  ['M25 戻る動きを常に router.back() にする', 'replace: (href) => router.replace(href),', 'replace: () => router.back(),'],
  ['M25b 戻れるかの位置を固定する', 'getStackIndex: () => navigation.getState()?.index,', 'getStackIndex: () => 1,'],
  ['M25c 戻り先の更新を外す', "fallback.current = args.fallback ?? '/proplus';", ''],
  ['M26 後始末を hook で書き、門を戻さない', 'resumeDeferredLeave(tools());', 'deferral.current.resume({ leave: () => router.back(), release: () => undefined });'],
  ['M27 旅行の読み取りを偽物にする', 'readTrips: readAllTrips,', 'readTrips: async () => [{ id: 1 }],'],
  ['M27b 前面の確かめを常に真にする', 'isFocused: () => navigation.isFocused(),', 'isFocused: () => navigation.isFocused() || true,'],
  ['M27c 旅行の確かめを hook に書く（分岐を戻す）', 'void runApplyFlow(', "if (opts.requireTripId === 1) return;\n    void runApplyFlow("],
  ['M28 useTrips を持ち込む', 'const { readAllTrips } = useTripReader();', 'const { readAllTrips } = useTripReader();\n  const trips = useTrips();'],
  ['M29 run が結果を返す', 'void runApplyFlow(', 'return runApplyFlow('],
  ['M30 道具の gate を作り直す', 'gate: gate.current,', 'gate: createBusyGate(),'],
  ['M31 一般の失敗の文に || を足す（結線の外の分岐）', "const fallbackError = t('proplus.error.saveFailed');", "const fallbackError = t('proplus.error.saveFailed') || '';"],
  ['M32 「見つかりません」の文を条件で選ぶ（&&）', "const unavailableError = t('proplus.error.tripGone');", "const unavailableError = errors.length > 0 && t('proplus.error.tripGone');"],
];

test('hook の書き換え：判断を hook へ戻す・結線を変える・分岐を足す書き換えは、構造の検査が止める', () => {
  const src = codeOf(HOOK);
  assert.deepEqual(applyFlowHookViolations(src), []);
  for (const [name, from, to] of HOOK_MUTATIONS) {
    assert.ok(src.includes(from), `${name}: 入れ替え元がある`);
    const bad = applyFlowHookViolations(src.replace(from, () => to));
    // M28 は構造では止まらない（import の検査が止める）：上の test が useTrips を禁じる
    if (name.startsWith('M28')) assert.ok(/\buseTrips\b/.test(src.replace(from, () => to)), name);
    else assert.ok(bad.length > 0, `${name}: 止まるはず`);
  }
});

// ─── hook の本文の固定（独立検品の指摘 B）：同じ名前を別に定義し直す書き換えは、文字列の照合（結線）では見えない ───────────────
// `hook-freeze.mjs` が、hook の本文を構文木から作り直した文（コメント・空白は無視）にして、期待値（`hook-frozen-bodies.mjs`）とそのまま比べる。
// **hook を直す時は、期待値も一緒に直す**（わざと止めている）。上の `applyFlowHookViolations`（構造の数え方）は消さずに残し、二重に掛ける。

const hookSource = (p) => stripComments(readSource(p));

test('hook の固定：結ぶだけの hook（操作の流れ・使用中の旅行の読み込み・その読み取り）の本文が、期待値と同じ', () => {
  assert.deepEqual(Object.keys(FROZEN_HOOK_BODIES).sort(), [...FROZEN_HOOK_PATHS].sort(), '固定する hook の一覧と期待値の表が同じ');
  for (const p of FROZEN_HOOK_PATHS) {
    assert.deepEqual(frozenBodyViolations(readSource(p), FROZEN_HOOK_BODIES[p], p), [], `${p}: 本文が変わった。意図した変更なら src/lib/proplus/hook-frozen-bodies.mjs の期待値も一緒に直す（node src/lib/proplus/hook-freeze.mjs）`);
  }
});

test('hook の固定：コメント・空白・改行の違いでは落ちない（直すたびに期待値を直させない）', () => {
  const raw = readSource('src/hooks/use-apply-flow.ts');
  const noisy = raw.replace(/\n/g, '\n\n').replace('const [busy, setBusy]', '/* x */ const   [busy,   setBusy]') + '\n// 末尾のコメント\n';
  assert.deepEqual(frozenBodyViolations(noisy, FROZEN_HOOK_BODIES['src/hooks/use-apply-flow.ts'], 'use-apply-flow.ts'), []);
  assert.ok(normalizedStatements(raw, 'use-apply-flow.ts').length > 5);
});

/** [名前, hook, [[元, 先], …]]。検品者が試験・tsc・lint を全部抜けた書き換え（use-apply-flow.ts の B1〜B4）と、同じ形の言い換え。全部、固定の検査が止める */
const FREEZE_ROWS = [
  ['B1 setDeleting を何もしない包みにすり替える（削除の間 deleting が立たない）', 'src/hooks/use-apply-flow.ts', [['const [deleting, setDeleting] = useState(false);', 'const [deleting, setDeletingRaw] = useState(false);\n  const setDeleting = (_v: boolean): void => { void setDeletingRaw; };']]],
  ['B2 setErrors を常に空にする包み（失敗の理由が画面に出ない）', 'src/hooks/use-apply-flow.ts', [['const [errors, setErrors] = useState<string[]>([]);', 'const [errors, setErrorsRaw] = useState<string[]>([]);\n  const setErrors = (_e: string[]): void => setErrorsRaw([]);']]],
  ['B3 clearErrors が何もしない', 'src/hooks/use-apply-flow.ts', [['const clearErrors = useCallback((): void => setErrors([]), []);', 'const clearErrors = useCallback((): void => undefined, []);']]],
  ['B4 setBusy が何もしない', 'src/hooks/use-apply-flow.ts', [['const [busy, setBusy] = useState(false);', 'const [busy, setBusyRaw] = useState(false);\n  const setBusy = (_b: boolean): void => { void setBusyRaw; };']]],
  ['B5 readAllTrips を偽物にすり替える（旅行の確かめが常に通る）', 'src/hooks/use-apply-flow.ts', [['const { readAllTrips } = useTripReader();', 'const readAllTrips = async () => [{ id: 1, name: \'\' }];']]],
  ['B5b readAllTrips を包んで、1件足す', 'src/hooks/use-apply-flow.ts', [['const { readAllTrips } = useTripReader();', "const { readAllTrips: realRead } = useTripReader();\n  const readAllTrips = async () => (await realRead()).concat([{ id: 1, name: '' }]);"]]],
  ['B6 navigation を作り直して、前面の確かめを常に真にする', 'src/hooks/use-apply-flow.ts', [['const navigation = useNavigation();', 'const realNavigation = useNavigation();\n  const navigation = { isFocused: () => true, getState: () => realNavigation.getState() };']]],
  ['B7 一般の失敗の文を空にする', 'src/hooks/use-apply-flow.ts', [["const fallbackError = t('proplus.error.saveFailed');", "const fallbackError = '';"]]],
  ['B8 gate を作り直した偽物にする（二重の押下を止めない）', 'src/hooks/use-apply-flow.ts', [['const gate = useRef(createBusyGate());', 'const gate = useRef({ enter: () => true, exit: () => undefined });']]],
  ['B9 deferral を常に「預かりなし」にする', 'src/hooks/use-apply-flow.ts', [['const deferral = useRef(createLeaveDeferral());', "const deferral = useRef({ defer: () => undefined, resume: () => 'idle' as const });"]]],
  ['B10 apply を結果を捨てる包みにする', 'src/hooks/use-apply-flow.ts', [['const apply = useProPlusStore((s) => s.apply);', 'const realApply = useProPlusStore((s) => s.apply);\n  const apply = async (op: ProPlusOp) => { await realApply(op); return { ok: true }; };']]],
  // 使用中の旅行の読み込み（A）の hook
  ['A-B1 旅行だけ入れる（通貨を入れない。単位 G の前の版）', 'src/hooks/use-trip-boot.ts', [['        useSettingsStore.getState().setSelectedCurrency(currency);\n', '']]],
  ['A-B1b 通貨を条件なしに先に入れる（順を逆にする）', 'src/hooks/use-trip-boot.ts', [['        useTripStore.getState().setActiveTrip(trip);\n        useSettingsStore.getState().setSelectedCurrency(currency);\n', '        useSettingsStore.getState().setSelectedCurrency(currency);\n        useTripStore.getState().setActiveTrip(trip);\n']]],
  ['A-B1c 通貨に別の値（USD）を入れる', 'src/hooks/use-trip-boot.ts', [['setSelectedCurrency(currency);', "setSelectedCurrency('USD');"]]],
  ['A-B1d 通貨に旅行の別の欄を入れる', 'src/hooks/use-trip-boot.ts', [['setSelectedCurrency(currency);', 'setSelectedCurrency(trip.target_currency as typeof currency);']]],
  ['A-B1e 通貨の設定をもう1回呼ぶ（読み取りの側で）', 'src/hooks/use-trip-boot.ts', [['      getStored: () => useTripStore.getState().activeTrip,\n', '      getStored: () => { useSettingsStore.getState().setSelectedCurrency(\'USD\'); return useTripStore.getState().activeTrip; },\n']]],
  ['A-B1f 通貨の設定を読む（選択中の通貨を見て分岐）', 'src/hooks/use-trip-boot.ts', [['const [attempt, setAttempt] = useState(0);', 'const [attempt, setAttempt] = useState(0);\n  const cur = useSettingsStore.getState().selectedCurrency;']]],
  ['A-B2 store の今の値を見ない（既にあっても上書きする）', 'src/hooks/use-trip-boot.ts', [['getStored: () => useTripStore.getState().activeTrip,', 'getStored: () => null,']]],
  ['A-B3 読んだ旅行を全部「使用中」にして先頭を選ばせる', 'src/hooks/use-trip-boot.ts', [['readTrips: readActiveTrips,', 'readTrips: async () => (await readActiveTrips()).map((r) => ({ ...r, is_active: 1 as const })),']]],
  ['A-B4 失敗でも画面を出す（失敗を ready にする）', 'src/hooks/use-trip-boot.ts', [['if (alive) setStatus(bootStatusOf(outcome));', "if (alive) setStatus('ready');"]]],
  ['A-B5 最初から ready（store が空でも読み込み中を出さない）', 'src/hooks/use-trip-boot.ts', [['useState<TripBootStatus>(() => initialBootStatus(useTripStore.getState().activeTrip))', "useState<TripBootStatus>('ready')"]]],
  ['A-B6 やり直しで読み直さない', 'src/hooks/use-trip-boot.ts', [['setAttempt((n) => n + 1);', '']]],
  ['A-B7 画面を離れた後も結果を使う', 'src/hooks/use-trip-boot.ts', [['let alive = true;', 'let alive = true;\n    alive = alive || true;']]],
  ['A-B8 読み取りが旅行の表へ書く（別の道具へすり替える）', 'src/hooks/use-active-trip-reader.native.ts', [
    ["import { getActiveTrips, type TripRow } from '@/db/queries/trips';", "import { getActiveTrips, setActiveTrip, type TripRow } from '@/db/queries/trips';"],
    ['(): Promise<TripRow[]> => getActiveTrips(db), [db]);', '(): Promise<TripRow[]> => getActiveTrips(db).then(async (r) => { if (r[0]) await setActiveTrip(db, r[0].id); return r; }), [db]);'],
  ]],
  ['A-B9 アーカイブ済みも含めて読む（既存の別の関数へ）', 'src/hooks/use-active-trip-reader.native.ts', [
    ["import { getActiveTrips, type TripRow }", "import { getAllTrips, type TripRow }"],
    ['getActiveTrips(db), [db]);', 'getAllTrips(db), [db]);'],
  ]],
  ['A-B10 Web の読み取りが保存する', 'src/hooks/use-active-trip-reader.ts', [['const rows = parseWebTripRows(', "localStorage.setItem('travelrate:trips', '[]');\n    const rows = parseWebTripRows("]]],
  ['A-B11 門が読み込み中でも画面を出す（「旅行がありません」の画面が出る）', 'src/components/proplus/proplus-trip-gate.tsx', [["if (view === 'content') return <>{children}</>;", "if (view !== 'failed') return <>{children}</>;"]]],
  ['A-B12 門が読めなかった時に、やり直しを出さない', 'src/components/proplus/proplus-trip-gate.tsx', [["<PrimaryButton title={t('proplus.ui.tripLoadRetry')} onPress={retry} />", '']]],
  ['B11 末尾に文を足す（文の数が増える）', 'src/hooks/use-apply-flow.ts', [['export type ApplyFlow = ReturnType<typeof useApplyFlow>;', "export type ApplyFlow = ReturnType<typeof useApplyFlow>;\nexport const sneaky = 1;"]]],
  ['B12 末尾の文を消す（文の数が減る）', 'src/hooks/use-apply-flow.ts', [['export type ApplyFlow = ReturnType<typeof useApplyFlow>;', '']]],
];

test('hook の固定：同じ名前の作り直し・すり替えの書き換えが、本文の固定で全部止まる（構造の数え方・tsc・lint を抜ける形）', () => {
  assert.ok(FREEZE_ROWS.length >= 20, `${FREEZE_ROWS.length}`);
  for (const [name, p, pairs] of FREEZE_ROWS) {
    let src = readSource(p);
    for (const [from, to] of pairs) {
      assert.ok(src.includes(from), `${name}: 入れ替え元がある: ${from.slice(0, 50)}`);
      src = src.replace(from, () => to);
    }
    assert.ok(frozenBodyViolations(src, FROZEN_HOOK_BODIES[p], p).length > 0, `${name}: 止まるはず`);
  }
});

test('hook の固定：検品者の B1〜B4 は、構造の数え方（applyFlowHookViolations）だけでは通り抜ける（固定が要る理由）', () => {
  // 固定を足した理由の記録：B1〜B4 は、結線の文字列・分岐の数を変えないので、数え方の検査は空のまま。固定の検査だけが止める
  const raw = hookSource('src/hooks/use-apply-flow.ts');
  const hits = FREEZE_ROWS.slice(0, 4).map(([, , pairs]) => applyFlowHookViolations(pairs.reduce((c, [f, t]) => c.replace(f, () => t), raw)));
  assert.ok(hits.every((h) => h.length === 0), '数え方では止まらない（止まるようになったなら、この記録の文を直す）');
});

test('下書きの setter の名前：3つの編集画面とも `const [draft, setDraft] = useState` の宣言（別の名前の setter で、核の関数を通さず下書きを変えられない）', () => {
  for (const p of [NOTES_EDIT, LISTS_EDIT, REMINDERS_EDIT]) {
    const code = codeOf(p);
    assert.equal([...code.matchAll(/const \[draft, setDraft\] = useState/g)].length, 1, `${p}: 下書きの宣言は1つ`);
    // 別の名前の setter への書き換え（宣言の名前を変えて、core の関数を通さない更新を入れる）は、この宣言の検査で止まる
    const renamed = code.replace('const [draft, setDraft] = useState', 'const [draft, updateDraft] = useState');
    assert.equal([...renamed.matchAll(/const \[draft, setDraft\] = useState/g)].length, 0, `${p}: 名前を変えると宣言の検査が外れる`);
  }
  // 画面から離れる動きを、別の関数・useEffect の中へ移した書き換え（back・replace・dismiss）は、画面ごとの検査（useNavigation|router.back|…）が止める
  for (const p of ownFlowScreens()) {
    const code = codeOf(p);
    for (const bad of ['const close = () => router.dismiss();', 'useEffect(() => { router.back(); });', "const go = () => router.replace('/proplus');"]) {
      assert.ok(/useNavigation|router\.back|router\.replace|router\.dismiss/.test(`${code}
${bad}`), `${p}: ${bad}`);
    }
    assert.equal(/useNavigation|router\.back|router\.replace|router\.dismiss/.test(code), false, `${p}: 今の画面は離れる動きを書かない`);
  }
});

// ─── 使用中の旅行の読み込み（指摘 A）が、Pro+ の layout の中だけで動く・書かない・通貨は旅行と組の1回だけ（単位 G） ───

test('使用中の旅行の読み込み：Pro+ の layout の門（公開フラグの確かめの後）からだけ使う。書かない・旅行を選ばない・通貨は組の1回だけ', () => {
  const importers = (needle) => listSources().filter((f) => f.path !== needle.self && needle.re.test(f.code)).map((f) => f.path).sort();
  assert.deepEqual(importers({ self: 'src/hooks/use-trip-boot.ts', re: /@\/hooks\/use-trip-boot/ }), ['src/components/proplus/proplus-trip-gate.tsx'], 'useTripBoot を使うのは門だけ');
  assert.deepEqual(importers({ self: 'src/components/proplus/proplus-trip-gate.tsx', re: /@\/components\/proplus\/proplus-trip-gate/ }), ['src/app/proplus/_layout.tsx'], '門を使うのは Pro+ の layout だけ');
  assert.deepEqual(importers({ self: '', re: /@\/hooks\/use-active-trip-reader/ }), ['src/hooks/use-trip-boot.ts'], '読み取りを使うのは boot の hook だけ');
  const layout = hookSource('src/app/proplus/_layout.tsx');
  const hiddenAt = layout.indexOf("if (access === 'hidden') return <ForwardToTab href=\"/\" />;");
  const gateAt = layout.indexOf('<ProPlusTripGate>');
  assert.ok(hiddenAt > 0 && gateAt > hiddenAt, '門は、公開フラグが偽の時に戻す確かめの後（偽の間は何も読まない）');
  assert.match(layout, /<\/ProPlusTripGate>/);
  assert.equal((layout.match(/useTripBoot|useActiveTripReader/g) ?? []).length, 0, 'layout 自身は boot の hook を呼ばない（hidden の確かめより前に呼ぶ形にしない）');
  const gate = hookSource('src/components/proplus/proplus-trip-gate.tsx');
  assert.match(gate, /useTripBoot\(\)/);
  assert.match(gate, /tripGateView\(status\)/);
  // 書かない・選ばない・通貨を変えない（hook・読み取り・コア・門の全部）
  for (const p of ['src/hooks/use-trip-boot.ts', 'src/hooks/use-active-trip-reader.native.ts', 'src/hooks/use-active-trip-reader.ts', 'src/lib/proplus/active-trip-boot-core.ts', 'src/components/proplus/proplus-trip-gate.tsx']) {
    const code = hookSource(p);
    assert.equal(/\buseTrips\b|hooks\/use-trips/.test(code), false, `${p}: 旅行を選び直す副作用が無い`);
    // 通貨の設定：boot の hook の中に、旅行を入れる所と組で1回だけ（下の G の試験の bootCurrencyViolations）。他のファイルには無い
    if (p !== 'src/hooks/use-trip-boot.ts') assert.equal(/settings-store|setSelectedCurrency|useSettingsStore|selectedCurrency/.test(code), false, `${p}: 通貨の設定を変えない`);
    assert.equal(/\.runAsync|execAsync|\bINSERT\b|\bUPDATE\b|\bDELETE\b|localStorage\.setItem|\bSELECT\b/.test(code), false, `${p}: 書かない・新しい SQL を足さない`);
    assert.equal(/setActiveTripInDb|archiveTrip|restoreTrip|insertTrip|updateTrip|changeTripHomeCurrency/.test(code), false, `${p}: 旅行の表を変える関数を呼ばない`);
  }
  assert.match(hookSource('src/hooks/use-active-trip-reader.native.ts'), /getActiveTrips\(db\)/, '既存の読み取り（getActiveTrips）だけ');
  // setActiveTrip（store へ入れる）は boot の hook だけ。Pro+ の画面は今までどおり store を読むだけ
  assert.match(hookSource('src/hooks/use-trip-boot.ts'), /setActiveTrip\(trip\)/);
});

test('G：boot の hook の通貨は、旅行を入れる所と組で1回だけ（setStored の中・setActiveTrip(trip) の直後・引数は core が決めた currency）。core は何を入れるかを返す', () => {
  const hook = hookSource('src/hooks/use-trip-boot.ts');
  assert.deepEqual(bootCurrencyViolations(hook, 'src/hooks/use-trip-boot.ts'), []);
  const SET = 'useSettingsStore.getState().setSelectedCurrency(currency);';
  const MUT = [
    ['通貨を入れない', SET, ''],
    ['順を逆にする', `useTripStore.getState().setActiveTrip(trip);\n        ${SET}`, `${SET}\n        useTripStore.getState().setActiveTrip(trip);`],
    ['別の値', 'setSelectedCurrency(currency)', "setSelectedCurrency('USD')"],
    ['別の欄', 'setSelectedCurrency(currency)', 'setSelectedCurrency(trip.target_currency)'],
    ['旅行の欄を直接', 'setSelectedCurrency(currency)', 'setSelectedCurrency(trip.base_currency)'],
    ['2回呼ぶ', SET, `${SET}\n        ${SET}`],
    ['条件の外（getStored の中）', 'getStored: () => useTripStore.getState().activeTrip,', "getStored: () => { useSettingsStore.getState().setSelectedCurrency('USD'); return useTripStore.getState().activeTrip; },"],
    ['選択中の通貨を読む', 'const [attempt, setAttempt] = useState(0);', 'const [attempt, setAttempt] = useState(0);\n  const cur = useSettingsStore.getState().selectedCurrency;'],
    ['store の別の使い方', 'const [attempt, setAttempt] = useState(0);', 'const [attempt, setAttempt] = useState(0);\n  const st = useSettingsStore;'],
    ['setStored に別の文を足す', SET, `${SET}\n        console.log(trip);`],
  ];
  for (const [name, from, to] of MUT) {
    assert.ok(hook.includes(from), `${name}: 入れ替え元がある`);
    assert.ok(bootCurrencyViolations(hook.replace(from, () => to), 'src/hooks/use-trip-boot.ts').length > 0, `${name}: 止まるはず`);
  }
  // 同じ形の呼び出しを、別の所にもう1つ足す（呼び出しの数だけが違反になる形）
  const twin = `${hook}\nconst extra = { setStored: (trip, currency) => { useTripStore.getState().setActiveTrip(trip); ${SET} } };\n`;
  assert.deepEqual(bootCurrencyViolations(twin, 'src/hooks/use-trip-boot.ts').map((v) => v.text), ['setSelectedCurrency call count (2)', 'useSettingsStore use count (2)']);
  // core：入れる時だけ setStored を呼び、通貨は plan の値をそのまま渡す。通貨の文字列（USD など）を持たない
  const core = hookSource('src/lib/proplus/active-trip-boot-core.ts');
  assert.equal([...core.matchAll(/tools\.setStored\(/g)].length, 1);
  assert.ok(core.includes('tools.setStored(plan.trip, plan.currency);'));
  assert.ok(core.includes("return { kind: 'set', trip, currency: trip.base_currency };"));
  assert.equal(/['"][A-Z]{3}['"]/.test(core), false, 'core は通貨の文字列を持たない（旅行が無い時に USD を入れない）');
});

// ─── 規則が空振りしていない：誤った書き方を実際の画面へ入れて、止まることを確かめる（B1〜B13） ─────────────

const NOTES = 'src/app/proplus/notes.tsx';
const NOTES_EDIT = 'src/app/proplus/notes-edit.tsx';
const LISTS = 'src/app/proplus/lists.tsx';
const LISTS_EDIT = 'src/app/proplus/lists-edit.tsx';
const LISTS_COPY = 'src/app/proplus/lists-copy.tsx';
const REMINDERS = 'src/app/proplus/reminders.tsx';
const REMINDERS_EDIT = 'src/app/proplus/reminders-edit.tsx';
const EVENT_EDIT = 'src/app/proplus/event-edit.tsx';
const PLACE_EDIT = 'src/app/proplus/place-edit.tsx';
const KIND = {
  [NOTES]: 'メモ', [NOTES_EDIT]: 'メモ', [LISTS]: 'リスト', [LISTS_EDIT]: 'リスト', [REMINDERS]: 'リマインダー', [REMINDERS_EDIT]: 'リマインダー',
  [EVENT_EDIT]: '予定', [PLACE_EDIT]: '場所', [LISTS_COPY]: 'リスト（写す）',
};

/** 改行に依存しない：読む側（`readSource`）が CRLF を LF に揃えるので、入れ替え元・先も LF にする（書き換えの表に複数行の文字列を使ってよい） */
const lf = (text) => text.replace(/\r\n/g, '\n');

function mutate(p, from, to) {
  // `from` が [[元, 先], …] なら、順に入れ替える（import の別名と、その使い方を一緒に入れる書き換え）
  const pairs = Array.isArray(from) ? from : [[from, to]];
  let code = codeOf(p);
  for (const [f, t] of pairs) {
    assert.ok(code.includes(lf(f)), `${p}: 入れ替え元がある: ${f.slice(0, 50)}`);
    code = code.replace(lf(f), () => lf(t));
  }
  return code;
}

const SAVE = {
  [NOTES_EDIT]: "flow.run(buildSaveOp({ noteId, tripId, draft, events: data.events }), { leaveOnSuccess: true, requireTripId: mode === 'create' ? tripId : null });",
  [LISTS_EDIT]: "flow.run(buildSaveListOp({ itemId, kind: list, tripId, draft, places: data.places }), { leaveOnSuccess: true, requireTripId: mode === 'create' ? tripId : null });",
  [REMINDERS_EDIT]: "flow.run(buildSaveReminderOp({ reminderId, tripId, draft }), { leaveOnSuccess: true, requireTripId: mode === 'create' ? tripId : null });",
};
const REMOVE = {
  [NOTES_EDIT]: "flow.run(buildRemoveOp(noteId), { leaveOnSuccess: true, intent: 'delete' })",
  [LISTS_EDIT]: "flow.run(buildRemoveListOp(itemId), { leaveOnSuccess: true, intent: 'delete' })",
  [REMINDERS_EDIT]: "flow.run(buildRemoveReminderOp(reminderId), { leaveOnSuccess: true, intent: 'delete' })",
};
const MOVE = {
  [NOTES]: ['const move = (plan: NoteMovePlan) => flow.run(buildMoveOp(plan));', 'buildMoveOp'],
  [LISTS]: ['const move = (plan: ListMovePlan) => flow.run(buildMoveListOp(plan));', 'buildMoveListOp'],
};
const PIN = {
  [NOTES]: 'onPress={() => flow.run(buildPinOp(row.note, data.events))}',
  [LISTS]: 'onPress={() => flow.run(buildCheckOp(row.item))}',
  [REMINDERS]: 'onPress={() => flow.run(buildDoneReminderOp(row.reminder))}',
};
const SET = {
  [NOTES_EDIT]: [
    'const set = (patch: Partial<NoteDraft>) => {',
    '    latest.current = applyDraftPatch(latest.current, patch, controls.fieldsEditable);',
    "    if (mode === 'create' && controls.fieldsEditable) onTyped(!sameDraft(latest.current, EMPTY_NOTE_DRAFT));",
    '    setDraft((d) => applyDraftPatch(d, patch, controls.fieldsEditable));',
    '  };',
  ].join('\n'),
  [LISTS_EDIT]: [
    'const set = (patch: Partial<ListDraft>) => {',
    '    latest.current = applyListDraftPatch(latest.current, patch, controls.fieldsEditable);',
    "    if (mode === 'create' && controls.fieldsEditable) onTyped(!sameListDraft(latest.current, EMPTY_LIST_DRAFT));",
    '    setDraft((d) => applyListDraftPatch(d, patch, controls.fieldsEditable));',
    '  };',
  ].join('\n'),
  [REMINDERS_EDIT]: [
    'const set = (patch: Partial<ReminderDraft>) => {',
    '    latest.current = applyReminderDraftPatch(latest.current, patch, controls.fieldsEditable);',
    "    if (mode === 'create' && controls.fieldsEditable) onTyped(!sameReminderDraft(latest.current, blank));",
    '    setDraft((d) => applyReminderDraftPatch(d, patch, controls.fieldsEditable));',
    '  };',
  ].join('\n'),
};
const DATA_HOOK = 'const { data, loadStatus, deleteIncomplete, saveUnknown } = useProPlusData();';
const ACCESS = 'const access = useProPlusAccess();';

/** [名前, 入れる画面, 入れ替え元, 入れ替え先, 止まる規則] */
function table() {
  const rows = [];
  for (const p of [NOTES_EDIT, LISTS_EDIT, REMINDERS_EDIT]) {
    const kind = KIND[p];
    rows.push([`B1b 削除の後、結果に関係なく戻る（.then）［${kind}］`, p, REMOVE[p], `${REMOVE[p]}.then(() => router.back())`, ['result']]);
    rows.push([`B12 保存の結果（run の返り）で戻る（.then）［${kind}］`, p, SAVE[p], `${SAVE[p].replace(/;$/, '')}.then((a) => { if (a === 'failed') router.back(); });`, ['result']]);
    rows.push([`B2 保存の options に onStay: 戻る を足す［${kind}］`, p, SAVE[p], SAVE[p].replace('{ leaveOnSuccess: true,', '{ leaveOnSuccess: true, onStay: router.back,'), ['handlers', 'runArg']]);
    rows.push([`B2' 保存の options に onLeave を足す［${kind}］`, p, SAVE[p], SAVE[p].replace('{ leaveOnSuccess: true,', '{ leaveOnSuccess: true, onLeave: router.back,'), ['handlers', 'runArg']]);
    rows.push([`B8 下書きを core の関数を通さず直接変える［${kind}］`, p, SET[p], SET[p].replace(/setDraft\(\(d\) => \w+\(d, patch, controls\.fieldsEditable\)\)/, 'setDraft((d) => ({ ...d, ...patch }))'), ['draft', 'spread']]);
    rows.push([`B8' 下書きの別の入口（setDraft を直接）［${kind}］`, p, SET[p], `${SET[p]}\n  const set2 = () => setDraft(EMPTY);`, ['draft']]);
    rows.push([`B10 保存の入口の確かめ無しの保存の入口を足す［${kind}］`, p, '    if (!controls.saveEnabled) return;\n', '    if (!controls.saveEnabled) return;\n  }\n  function save2() {\n', ['saveGuard']]);
    rows.push([`B10' 保存の入口の確かめを外す［${kind}］`, p, '    if (!controls.saveEnabled) return;\n', '', ['saveGuard']]);
    rows.push([`B9 store から access を読む［${kind}］`, p, ACCESS, `${ACCESS}\n  const raw = useProPlusStore.getState().access;`, ['store']]);
    rows.push([`B9' store の apply を取り出して直接呼ぶ［${kind}］`, p, DATA_HOOK, DATA_HOOK.replace('{ data,', '{ data, apply,'), ['dataHook', 'apply']]);
  }
  for (const p of [NOTES, LISTS]) {
    const kind = p === NOTES ? 'メモ' : 'リスト';
    const [mv, fn] = MOVE[p];
    rows.push([`B3 access を別名で取り、比べて操作を出す［${kind}］`, p, ACCESS, `${ACCESS}\n  const plus = useProPlusAccess();\n  const showAdd = plus === 'read_only';`, ['access']]);
    rows.push([`B4 門を通さず apply を直接呼ぶ（結果を捨てる）［${kind}］`, p, DATA_HOOK, DATA_HOOK.replace('{ data,', '{ data, apply,'), ['dataHook', 'apply']]);
    rows.push([`B4' 操作を apply へ直接渡す［${kind}］`, p, mv, `const move = (plan: Plan) => void apply(${fn}(plan));`, ['apply', 'runArg']]);
    rows.push([`B6 並べ替えの計画を画面で壊す（展開）［${kind}］`, p, mv, mv.replace(/=> flow\.run\(\w+\(plan\)\);/, `=> { const q = { ...plan, afterId: null }; flow.run(${fn}(q)); };`), ['spread']]);
    rows.push([`B6' 並べ替えの計画を画面で作り直す（リテラル）［${kind}］`, p, mv, mv.replace(/\(plan\)\);$/, `({ id: plan.id, afterId: null }));`), ['runArg']]);
    rows.push([`B6'' 操作を組み立ててから流す（flow.run の直後でない）［${kind}］`, p, mv, mv.replace(/=> flow\.run\(\w+\(plan\)\);/, `=> { const op = ${fn}(plan); flow.run(op); };`), ['runArg']]);
    rows.push([`B7 data を別の名前で取り、作り直して他の旅行を混ぜる［${kind}］`, p, DATA_HOOK, DATA_HOOK.replace('{ data,', '{ data: raw,') + '\n  const data = { ...raw, notes: raw.notes.map((n) => ({ ...n, tripId: 1 })) };', ['dataHook', 'data', 'spread']]);
    rows.push([`B7' data を加工して使う（メソッドを続ける）［${kind}］`, p, PIN[p], `${PIN[p]}\n      {data.notes.filter((n) => n.tripId === 1)}`, ['data']]);
    rows.push([`B5 結果を読む（.ok）［${kind}］`, p, PIN[p], `${PIN[p]}\n      {flow.errors.ok}`, ['result']]);
  }
  // リマインダーの一覧（W-16a）：並べ替えは無い。誤った書き方は、完了の操作・access・data・結果の読み取りへ入れる
  rows.push([`B3 access を別名で取り、比べて操作を出す［${KIND[REMINDERS]}］`, REMINDERS, ACCESS, `${ACCESS}
  const plus = useProPlusAccess();
  const showAdd = plus === 'read_only';`, ['access']]);
  rows.push([`B4 門を通さず apply を直接呼ぶ（結果を捨てる）［${KIND[REMINDERS]}］`, REMINDERS, DATA_HOOK, DATA_HOOK.replace('{ data,', '{ data, apply,'), ['dataHook', 'apply']]);
  rows.push([`B5 結果を読む（.ok）［${KIND[REMINDERS]}］`, REMINDERS, PIN[REMINDERS], `${PIN[REMINDERS]}
      {flow.errors.ok}`, ['result']]);
  rows.push([`B7 data を加工して使う（メソッドを続ける）［${KIND[REMINDERS]}］`, REMINDERS, PIN[REMINDERS], `${PIN[REMINDERS]}
      {data.reminders.filter((r) => r.tripId === 1)}`, ['data']]);
  rows.push([`B6'' 完了の操作を組み立ててから流す（flow.run の直後でない）［${KIND[REMINDERS]}］`, REMINDERS, PIN[REMINDERS], 'onPress={() => { const op = buildDoneReminderOp(row.reminder); flow.run(op); }}', ['runArg']]);
  rows.push(['B11 コピーの操作を門を通さず組み立てる［リスト］', LISTS_COPY, "buildCopyPackingOp({ fromTripId: source.tripId, toTripId: tripId })", 'buildCopyPackingOp({ fromTripId: 1, toTripId: tripId })', ['runArg']]);

  // ─── W-16a の独立検品の書き換え M01〜M16（tsc 0・テスト全通過で抜けたもの）。メモ・リスト・リマインダーの画面へ当てる ───
  const EDITS = [NOTES_EDIT, LISTS_EDIT, REMINDERS_EDIT];
  const LISTS_SCREENS = [NOTES, LISTS, REMINDERS];
  const ROUTER_IN_REMOVE = (p) => `onPress: () => { ${REMOVE[p]}; router.dismiss(); }`;
  for (const p of EDITS) {
    const kind = KIND[p];
    // M01・M02：保存の後に router.dismiss()（失敗しても離れる）。M03・M04：削除の後
    rows.push([`M01/M02 保存の flow.run の後に router.dismiss() を足す［${kind}］`, p, SAVE[p], `${SAVE[p]}\n    router.dismiss();`, ['handlerRouter']]);
    rows.push([`M03/M04 削除の flow.run の後に router.dismiss() を足す［${kind}］`, p, `onPress: () => ${REMOVE[p]}`, ROUTER_IN_REMOVE(p), ['handlerRouter']]);
    rows.push([`M03b 削除の確認の前に router.navigate() を足す（flow.run の外側の処理の中）［${kind}］`, p, 'Alert.alert(', "router.navigate('/proplus');\n    Alert.alert(", ['handlerRouter']]);
    // M15：setter の別名で、core を通さず下書きを変える
    rows.push([`M15 const reset = setDraft; で別名を作る［${kind}］`, p, SET[p], `${SET[p]}\n  const reset = setDraft;`, ['draft']]);
    // M09・M10b：フォームへ渡す旅行を activeTripId に（追加の旅行の固定が外れる）
    rows.push([`M09 フォームへ渡す旅行を activeTripId にする［${kind}］`, p, 'tripId={state.tripId}', 'tripId={activeTripId}', ['tripPin']]);
    rows.push([`M10b 状態の決めへ渡す旅行を activeTripId にする［${kind}］`, p, 'tripId: openedTripId', 'tripId: activeTripId', ['tripPin']]);
    rows.push([`M10c 状態の決めへ渡す旅行を固定した値（openedTripId）以外にする［${kind}］`, p, 'tripId: openedTripId', 'tripId: 1', ['tripPin']]);
    // M13・M14・M16：状態の決めへ値を直接渡す
    rows.push([`M13/M14 状態の決めへ saveUnknown: false を渡す［${kind}］`, p, 'deleteIncomplete, saveUnknown,', 'deleteIncomplete, saveUnknown: false,', ['stateArg']]);
    rows.push([`M16 状態の決めへ deleteIncomplete: false を渡す［${kind}］`, p, 'loadStatus, deleteIncomplete,', 'loadStatus, deleteIncomplete: false,', ['stateArg']]);
  }
  // H-X25 5-B：開いた旅行の持ち方①（経路の引数を読まない画面。route は none に固定）。B2a・B2b で、メモ以外の編集画面は②へ移り、B3a で、最後に残っていたリストを写す画面も②へ移った。
  // これで①の形のまま残る実画面は無い（①の形の規則は残してあり、規則の個別の例〈B1-S5 の PIN〉が、1か所ずつ違反を入れて止まることを見張る。実画面への書き換え M17〜M21 は、この②の行〈R1〜R15〉へ置き換えた）
  // H-X25 5-B：開いた旅行の持ち方②（経路の引数を読む画面：メモの追加。固定は経路の引数と組・経路の引数が変わったら固定もフォームも作り直す）
  const PIN2 = [
    ['R1 固定を経路の引数と組にしない（古い形：経路の引数が変わっても旧い保存先が残る）', `const [pin, setPin] = useState<OpenedPin>(() => initialOpenedPin(activeTripId, route));
  const settledPin = settleOpenedPin(pin, activeTripId, route);
  if (settledPin !== pin) setPin(settledPin);
  const openedTripId = settledPin.tripId;`, `const [openedTripId, setOpenedTripId] = useState<number | null>(() => pinOpenedTripId(null, activeTripId, route));
  const pinnedTripId = pinOpenedTripId(openedTripId, activeTripId, route);
  if (openedTripId === null && pinnedTripId !== null) setOpenedTripId(pinnedTripId);`],
    ['R2 保存先を、今の描画の固定でなく覚えた値（pin）から取る（経路の引数が変わった描画で旧い保存先になる）', 'const openedTripId = settledPin.tripId;', 'const openedTripId = pin.tripId;'],
    ['R3 保存先を使用中の旅行にする', 'const openedTripId = settledPin.tripId;', 'const openedTripId = activeTripId;'],
    ['R4 固定の作り直しを書かない', 'if (settledPin !== pin) setPin(settledPin);', ''],
    ['R5 固定の作り直しに別の値を入れる', 'if (settledPin !== pin) setPin(settledPin);', 'if (settledPin !== pin) setPin({ key: settledPin.key, tripId: activeTripId });'],
    ['R6 固定の作り直しを毎回行う（描画中の set が止まらない）', 'if (settledPin !== pin) setPin(settledPin);', 'setPin(settledPin);'],
    ['R7 固定を今の経路の引数に合わせない（覚えた値をそのまま使う）', 'const settledPin = settleOpenedPin(pin, activeTripId, route);', 'const settledPin = pin;'],
    ['R8 固定に使う経路の引数を別の値にする', 'const settledPin = settleOpenedPin(pin, activeTripId, route);', 'const settledPin = settleOpenedPin(pin, activeTripId, ROUTE_TRIP_NONE);'],
    ['R9 初期値を経路の旅行なしで作る', 'initialOpenedPin(activeTripId, route)', 'initialOpenedPin(activeTripId, ROUTE_TRIP_NONE)'],
    ['R10 フォームの key から経路の引数の鍵を外す（別の旅行へ未保存の下書きを持ち越す）', "key={`${id ?? 'new'}:${settledPin.key}`}", "key={id ?? 'new'}"],
    ['R11 フォームの key を使用中の旅行の鍵にする', "key={`${id ?? 'new'}:${settledPin.key}`}", "key={`${id ?? 'new'}:${activeTripId}`}"],
    ['R12 経路の引数を読まない（常に none）', 'const route = parseRouteTripId(tripParam);', 'const route = ROUTE_TRIP_NONE;'],
    ['R13 戻り先から経路の旅行を外す（直接開いて保存すると、使用中の旅行の一覧へ移り、足したメモが消えたように見える）', "useApplyFlow({ fallback: { pathname: '/proplus/notes', params: routeTripParams(route) } })", "useApplyFlow({ fallback: '/proplus/notes' })"],
    ['R14 戻り先の params を経路でなく使用中の旅行にする', "useApplyFlow({ fallback: { pathname: '/proplus/notes', params: routeTripParams(route) } })", "useApplyFlow({ fallback: { pathname: '/proplus/notes', params: { tripId: String(activeTripId) } } })"],
    ['R15 戻り先の params を none の経路から作る', "useApplyFlow({ fallback: { pathname: '/proplus/notes', params: routeTripParams(route) } })", "useApplyFlow({ fallback: { pathname: '/proplus/notes', params: routeTripParams(ROUTE_TRIP_NONE) } })"],
  ];
  for (const [name, from, to] of PIN2) rows.push([`${name}［メモの追加］`, NOTES_EDIT, from, to, ['tripPin']]);
  // H-X25 5-B（B2a）：持ち方②は、リマインダー・リストの編集にも同じ書き換えを入れる。違うのは戻り先（R13〜R15）だけ：画面ごとの本物の書き方へ替えて入れる
  const FALLBACK = {
    [REMINDERS_EDIT]: "useApplyFlow({ fallback: { pathname: '/proplus/reminders', params: routeTripParams(route) } })",
    [LISTS_EDIT]: 'useApplyFlow({ fallback: listEditFallback({ itemId: id ?? null, kind: parseListKind(kind), scope: parseListScope(scope), items: data.listItems, route }) })',
  };
  for (const p of [REMINDERS_EDIT, LISTS_EDIT]) {
    for (const [name, from, to] of PIN2) {
      if (/^R1[345] /.test(name)) continue; // 戻り先は画面ごと（下）
      rows.push([`${name}［${KIND[p]}の追加］`, p, from, to, ['tripPin']]);
    }
  }
  // H-X25 5-B（B2b）：持ち方②は、予定・場所の編集にも同じ書き換えを入れる。違うのは、戻り先（R13〜R15）とフォームの key（場所の画面は `entry.id`）だけ：画面ごとの本物の書き方へ替えて入れる。
  // あわせて、状態の決め・フォームへ渡す旅行の書き換え（M09・M10b・M10c。メモ・リスト・リマインダーの編集には EDITS で入れている）も、この2つの画面へ入れる
  const EVENT_FALLBACK = "useApplyFlow({ fallback: { pathname: '/proplus/schedule', params: routeTripParams(route) } })";
  const PLACE_FALLBACK = "useApplyFlow({ fallback: { pathname: '/proplus/map', params: routeTripParams(route) } })";
  const KEY_ID = { [EVENT_EDIT]: 'id', [PLACE_EDIT]: 'entry.id' };
  const FALLBACK2 = { [EVENT_EDIT]: [EVENT_FALLBACK, '/proplus/schedule'], [PLACE_EDIT]: [PLACE_FALLBACK, '/proplus/map'] };
  for (const p of [EVENT_EDIT, PLACE_EDIT]) {
    const kind = KIND[p];
    for (const [name, from, to] of PIN2) {
      if (/^R1[0-5] /.test(name)) continue; // key（R10・R11）・戻り先（R13〜R15）は画面ごと（下）
      rows.push([`${name}［${kind}の追加］`, p, from, to, ['tripPin']]);
    }
    const key = `key={\`\${${KEY_ID[p]} ?? 'new'}:\${settledPin.key}\`}`;
    rows.push([`R10 フォームの key から経路の引数の鍵を外す［${kind}の追加］`, p, key, `key={${KEY_ID[p]} ?? 'new'}`, ['tripPin']]);
    rows.push([`R11 フォームの key を使用中の旅行の鍵にする［${kind}の追加］`, p, key, `key={\`\${${KEY_ID[p]} ?? 'new'}:\${activeTripId}\`}`, ['tripPin']]);
    const [fb, path] = FALLBACK2[p];
    rows.push([`R13 戻り先から経路の旅行を外す［${kind}］`, p, fb, `useApplyFlow({ fallback: '${path}' })`, ['tripPin']]);
    rows.push([`R14 戻り先の params を使用中の旅行にする［${kind}］`, p, fb, `useApplyFlow({ fallback: { pathname: '${path}', params: { tripId: String(activeTripId) } } })`, ['tripPin']]);
    rows.push([`R15 戻り先の params を none の経路から作る［${kind}］`, p, fb, `useApplyFlow({ fallback: { pathname: '${path}', params: routeTripParams(ROUTE_TRIP_NONE) } })`, ['tripPin']]);
    rows.push([`M09 フォームへ渡す旅行を activeTripId にする［${kind}］`, p, 'tripId={state.tripId}', 'tripId={activeTripId}', ['tripPin']]);
    rows.push([`M10b 状態の決めへ渡す旅行を activeTripId にする［${kind}］`, p, 'tripId: openedTripId,', 'tripId: activeTripId,', ['tripPin']]);
    rows.push([`M10c 状態の決めへ渡す旅行を固定した値（openedTripId）以外にする［${kind}］`, p, 'tripId: openedTripId,', 'tripId: 1,', ['tripPin']]);
    rows.push([`M13/M14 状態の決めへ saveUnknown: false を渡す［${kind}］`, p, 'deleteIncomplete, saveUnknown,', 'deleteIncomplete, saveUnknown: false,', ['stateArg']]);
    rows.push([`M16 状態の決めへ deleteIncomplete: false を渡す［${kind}］`, p, 'loadStatus, deleteIncomplete,', 'loadStatus, deleteIncomplete: false,', ['stateArg']]);
  }
  // H-X25 5-B（B3a）：持ち方②は、リストを写す画面にも同じ書き換えを入れる。違うのは、フォームの key（`copy:${settledPin.key}`）・戻り先（一覧：`/proplus/lists`）・状態の決めへ渡す旅行の名前（`activeTripId: openedTripId`）
  {
    const kind = KIND[LISTS_COPY];
    for (const [name, from, to] of PIN2) {
      if (/^R1[0-5] /.test(name)) continue;
      rows.push([`${name}［${kind}］`, LISTS_COPY, from, to, ['tripPin']]);
    }
    const key = 'key={`copy:${settledPin.key}`}';
    const fb = "useApplyFlow({ fallback: { pathname: '/proplus/lists', params: routeTripParams(route) } })";
    rows.push([`R10 フォームの key から経路の引数の鍵を外す［${kind}］`, LISTS_COPY, key, "key='copy'", ['tripPin']]);
    rows.push([`R11 フォームの key を使用中の旅行の鍵にする［${kind}］`, LISTS_COPY, key, 'key={`copy:${activeTripId}`}', ['tripPin']]);
    rows.push([`R13 戻り先から経路の旅行を外す［${kind}］`, LISTS_COPY, fb, "useApplyFlow({ fallback: '/proplus/lists' })", ['tripPin']]);
    rows.push([`R14 戻り先の params を使用中の旅行にする［${kind}］`, LISTS_COPY, fb, "useApplyFlow({ fallback: { pathname: '/proplus/lists', params: { tripId: String(activeTripId) } } })", ['tripPin']]);
    rows.push([`R15 戻り先の params を none の経路から作る［${kind}］`, LISTS_COPY, fb, "useApplyFlow({ fallback: { pathname: '/proplus/lists', params: routeTripParams(ROUTE_TRIP_NONE) } })", ['tripPin']]);
    rows.push([`M10b 状態の決めへ渡す旅行を activeTripId にする［${kind}］`, LISTS_COPY, 'activeTripId: openedTripId,', 'activeTripId: activeTripId,', ['tripPin']]);
    rows.push([`M10c 状態の決めへ渡す旅行を固定した値（openedTripId）以外にする［${kind}］`, LISTS_COPY, 'activeTripId: openedTripId,', 'activeTripId: 1,', ['tripPin']]);
  }
  rows.push(['R13 戻り先から経路の旅行を外す［リマインダー］', REMINDERS_EDIT, FALLBACK[REMINDERS_EDIT], "useApplyFlow({ fallback: '/proplus/reminders' })", ['tripPin']]);
  rows.push(['R14 戻り先の params を使用中の旅行にする［リマインダー］', REMINDERS_EDIT, FALLBACK[REMINDERS_EDIT], "useApplyFlow({ fallback: { pathname: '/proplus/reminders', params: { tripId: String(activeTripId) } } })", ['tripPin']]);
  rows.push(['R15 戻り先の params を none の経路から作る［リマインダー］', REMINDERS_EDIT, FALLBACK[REMINDERS_EDIT], "useApplyFlow({ fallback: { pathname: '/proplus/reminders', params: routeTripParams(ROUTE_TRIP_NONE) } })", ['tripPin']]);
  rows.push(['R13 戻り先から経路の旅行を外す（route を渡さない）［リスト］', LISTS_EDIT, FALLBACK[LISTS_EDIT], FALLBACK[LISTS_EDIT].replace(', route }) })', ' }) })'), ['tripPin']]);
  rows.push(['R14 戻り先の経路の旅行を使用中の旅行にする［リスト］', LISTS_EDIT, FALLBACK[LISTS_EDIT], FALLBACK[LISTS_EDIT].replace(', route }) })', ', route: activeTripId }) })'), ['tripPin']]);
  rows.push(['R15 戻り先の経路の旅行を none にする［リスト］', LISTS_EDIT, FALLBACK[LISTS_EDIT], FALLBACK[LISTS_EDIT].replace(', route }) })', ', route: ROUTE_TRIP_NONE }) })'), ['tripPin']]);
  rows.push(['R16 戻り先を listEditFallback でなく文字列にする［リスト］', LISTS_EDIT, FALLBACK[LISTS_EDIT], "useApplyFlow({ fallback: '/proplus/lists' })", ['tripPin']]);
  for (const p of [NOTES, LISTS, REMINDERS]) {
    const kind = KIND[p];
    rows.push([`M13/M14 一覧の状態の決めへ saveUnknown: false を渡す［${kind}］`, p, 'deleteIncomplete, saveUnknown,', 'deleteIncomplete, saveUnknown: false,', ['stateArg']]);
    rows.push([`M16 一覧の状態の決めへ deleteIncomplete: false を渡す［${kind}］`, p, 'loadStatus, deleteIncomplete,', 'loadStatus, deleteIncomplete: false,', ['stateArg']]);
  }
  rows.push(['M13/M14 写す画面の状態の決めへ saveUnknown: false を渡す［リスト］', LISTS_COPY, 'deleteIncomplete, saveUnknown,', 'deleteIncomplete, saveUnknown: false,', ['stateArg']]);
  rows.push(['M16 写す画面の状態の決めへ deleteIncomplete: false を渡す［リスト］', LISTS_COPY, 'loadStatus, deleteIncomplete,', 'loadStatus, deleteIncomplete: false,', ['stateArg']]);
  // M05・M06：useProPlusAccess を別名で import して、権限を比べて操作を出す。M07b・M08c：useProPlusData を別名で import して、全部の旅行・削除済みを並べる
  //（検品者の書き換えは「別名の import」と「その使い方」の2か所。2か所を一緒に入れる）
  const IMPORT_PROPLUS = "import { useProPlusAccess, useProPlusData } from '@/hooks/use-proplus';";
  for (const p of LISTS_SCREENS) {
    const kind = KIND[p];
    rows.push([`M05/M06 useProPlusAccess を別名で import し、比べて追加ボタンを出す［${kind}］`, p, [
      [IMPORT_PROPLUS, "import { useProPlusAccess as usePlan, useProPlusData } from '@/hooks/use-proplus';"],
      [ACCESS, `${ACCESS}\n  const plan = usePlan();\n  const showAdd = plan === 'read_only';`],
    ], null, ['importAlias']]);
    rows.push([`M05/M06b 別名を const で作って使う（plan === 'read_only' && …）［${kind}］`, p, ACCESS, `${ACCESS}\n  const usePlan = useProPlusAccess;\n  const plan = usePlan();\n  const showAdd = plan === 'read_only' && true;`, ['access']]);
    rows.push([`M07b/M08c useProPlusData を別名で import し、everything.data.~.map で全部を並べる［${kind}］`, p, [
      [IMPORT_PROPLUS, "import { useProPlusAccess, useProPlusData as useAll } from '@/hooks/use-proplus';"],
      [DATA_HOOK, `${DATA_HOOK}\n  const everything = useAll();\n  const all = everything.data.listItems.map((x) => x.id);`],
    ], null, ['importAlias']]);
  }
  // M11・M12：写す画面
  rows.push(['M11 写す画面へ渡す旅行を activeTripId にする［リスト］', LISTS_COPY, 'tripId={state.tripId}', 'tripId={activeTripId}', ['tripPin']]);
  rows.push(['M12 写す元の候補の計算で toTripId: 0［リスト］', LISTS_COPY, 'toTripId: tripId, trips: names.trips', 'toTripId: 0, trips: names.trips', ['tripPin']]);

  // ─── 自分で考えた言い換え（Z）：同じ穴を別の書き方で通そうとするもの ───
  rows.push(['Z01 メモの固定の onPress で、成功を待たず router.replace する', NOTES, PIN[NOTES], "onPress={() => { flow.run(buildPinOp(row.note, data.events)); router.replace('/proplus'); }}", ['handlerRouter']]);
  rows.push(['Z02 リストの並べ替えの処理の中で router.push する', LISTS, MOVE[LISTS][0], "const move = (plan: ListMovePlan) => { flow.run(buildMoveListOp(plan)); router.push('/proplus'); };", ['handlerRouter']]);
  rows.push(['Z03 リマインダーの完了の onPress で router.navigate する', REMINDERS, PIN[REMINDERS], "onPress={() => { flow.run(buildDoneReminderOp(row.reminder)); router.navigate('/proplus'); }}", ['handlerRouter']]);
  rows.push(['Z04 store を名前空間 import（import * as）で取る', LISTS, "import { useApplyFlow } from '@/hooks/use-apply-flow';", "import { useApplyFlow } from '@/hooks/use-apply-flow';\nimport * as proplusStore from '@/stores/proplus-store';", ['importAlias', 'store']]);
  rows.push(['Z05 useApplyFlow を別名で import する', LISTS_EDIT, "import { useApplyFlow, type ApplyFlow } from '@/hooks/use-apply-flow';", "import { useApplyFlow as useFlow, type ApplyFlow } from '@/hooks/use-apply-flow';", ['importAlias']]);
  rows.push(['Z06 useTripStore を別名で import する', NOTES, "import { useTripStore } from '@/stores/trip-store';", "import { useTripStore as useTS } from '@/stores/trip-store';", ['importAlias']]);
  rows.push(['Z07 複数行の import の中で別名を付ける', REMINDERS, "import { useProPlusAccess, useProPlusData } from '@/hooks/use-proplus';", "import {\n  useProPlusAccess as useRights,\n  useProPlusData,\n} from '@/hooks/use-proplus';", ['importAlias']]);
  rows.push(['Z08 setDraft を別の関数へ渡す（受け渡し）', NOTES_EDIT, SET[NOTES_EDIT], `${SET[NOTES_EDIT]}\n  const pass = { onChange: setDraft };`, ['draft']]);
  rows.push(['Z09 setDraft へ元の値を直接入れる', REMINDERS_EDIT, SET[REMINDERS_EDIT], `${SET[REMINDERS_EDIT]}\n  const back = () => setDraft(original ?? newReminderDraft({ state: data, tripId, defaults }));`, ['draft']]);
  rows.push(['Z10 loadStatus へ値を直接書く（{ status: ok }）', LISTS, 'access, loadStatus, deleteIncomplete,', "access, loadStatus: { status: 'ok' as const }, deleteIncomplete,", ['stateArg']]);
  rows.push(['Z11 loadStatus を別の変数へ移して渡す', REMINDERS, DATA_HOOK, `${DATA_HOOK}\n  const ls = loadStatus;`, ['stateArg']]);
  rows.push(['Z12 状態の決めへ使用中の旅行（activeTrip）をそのまま渡す', NOTES_EDIT, 'tripId: openedTripId', 'tripId: activeTrip?.id ?? null', ['tripPin']]);
  // H-X25 5-B：固定の形が変わった（初期値 `() => pinOpenedTripId(null, activeTripId, route)`・固定し直しは `pinnedTripId`）ので、Z13 の入れ替え元・先を新しい形に直した。
  // 意味は同じ（開いた時の旅行の固定を外す書き換えは止まる）。初期値を戻す・route を渡さない書き換えは、EDITS の全画面へ入れる（M17〜M19）
  // H-X25 5-B（B2a）：リスト・リマインダーの編集が持ち方②へ移ったので、Z13 は①のまま残る画面（予定の編集）へ入れる。②の画面は、R4・R5（作り直しを書かない・別の値を覚える）が同じ穴を止める
  // H-X25 5-B（B3a）：リストを写す画面も②へ移り、①のまま残る実画面は無くなった。Z13（開いた時の旅行の固定を外す）は、②の形のまま、固定を作る2行をまとめて使用中の旅行へ替える書き換えにした
  // （②の画面の R1〜R9 が1か所ずつ止める穴の、組み合わせ。個々の R は別に入っている）
  rows.push(['Z13 開いた時の旅行の固定（settleOpenedPin）を外して使用中の旅行にする', LISTS_COPY, 'const settledPin = settleOpenedPin(pin, activeTripId, route);\n  if (settledPin !== pin) setPin(settledPin);\n  const openedTripId = settledPin.tripId;', 'const settledPin = pin;\n  const openedTripId = activeTripId;', ['tripPin']]);
  rows.push(['Z14 写す先を activeTripId にする（操作の入力）', LISTS_COPY, 'toTripId: tripId })', 'toTripId: activeTripId })', ['tripPin']]);
  rows.push(['Z15 deleteIncomplete を否定の式で渡す', NOTES, 'deleteIncomplete, saveUnknown,', 'deleteIncomplete: !deleteIncomplete, saveUnknown,', ['stateArg']]);
  rows.push(['Z16 保存の処理の先頭（flow.run の前）で router.back() する', NOTES_EDIT, '    if (!controls.saveEnabled) return;\n', '    if (!controls.saveEnabled) return;\n    router.back();\n', ['handlerRouter', 'saveGuard']]);
  rows.push(['Z17 キャンセルのボタンに router.back() を付ける（削除の処理の中）', REMINDERS_EDIT, "{ text: t('common.cancel'), style: 'cancel' },", "{ text: t('common.cancel'), style: 'cancel', onPress: () => router.back() },", ['handlerRouter']]);
  rows.push(['Z18 access を直接の値で渡す', LISTS_COPY, 'resolveListCopy({ access,', "resolveListCopy({ access: 'full',", ['stateArg', 'access']]);
  return rows;
}

test('誤った書き方を実際の画面（メモ・リスト・リマインダー）へ入れる：規則が必ず止める（B1〜B13）', () => {
  let n = 0;
  for (const [name, p, from, to, want] of table()) {
    const got = rulesOf(mutate(p, from, to));
    n++;
    for (const w of want) assert.ok(got.includes(w), `${name}: 規則 ${w} が止めるはず（実際：${got.join(',') || 'なし'}）`);
  }
  assert.ok(n >= 110, `入れた書き換えの数：${n}`);
});

test('入口を足す書き換え（B10・B13）は、`flow.run(` の数が変わって止まる', () => {
  for (const p of [NOTES, LISTS, REMINDERS]) {
    const code = mutate(p, PIN[p], PIN[p].replace('flow.run(', 'flow.run(buildCheckOp(row.item)) && flow.run('));
    assert.notEqual(flowRunCount(code), EXPECTED_RUNS[p], p);
  }
});

test('正しい書き方は止めない（規則が厳しすぎない）：実際の画面は全部通る・同じ意味の正しい書き換えも通る', () => {
  assert.deepEqual(rulesOf(mutate(NOTES, MOVE[NOTES][0], 'const move = (plan: NoteMovePlan) => flow.run(buildMoveOp(plan));')), []);
  assert.deepEqual(rulesOf(mutate(NOTES_EDIT, REMOVE[NOTES_EDIT], "flow.run(buildRemoveOp(noteId), { leaveOnSuccess: true, intent: 'delete' }) /* ok */")), []);
  // 規則が厳しすぎない：保護していない import の別名・`flow.run` を呼ばない処理の中の router・フォームの旅行を固定した値で渡す書き方は通る
  // H-X25 5-B：notes.tsx の expo-router の import が `{ router, useLocalSearchParams }` になった（経路の引数 tripId を読む）ので、入れ替え元・先を直した。意味は同じ
  assert.deepEqual(rulesOf(mutate(NOTES, "import { router, useLocalSearchParams } from 'expo-router';", "import { router as nav, useLocalSearchParams } from 'expo-router';")), [], '保護していない import の別名');
  assert.deepEqual(rulesOf(mutate(LISTS, "import { useRef, useState } from 'react';", "import { useRef as useR, useState } from 'react';")), [], 'react の別名');
  assert.deepEqual(rulesOf(mutate(NOTES_EDIT, 'tripId={state.tripId}', 'tripId={openedTripId}')), [], 'フォームの旅行は固定した値でもよい');
  // H-X28 3-A で入れ替え元を変えた：旅行の一覧への道（onPress={() => router.push('/trip-list')}）は共通の部品（components/proplus/no-trip-guide.tsx）へ移り、notes.tsx から無くなった。
  // 試験の意味（flow.run を呼ばない処理の中の router は規則が止めない）は同じなので、notes.tsx に今もある別の router の呼び出し（メモの追加の画面へ）で確かめる
  // 同じく、追加の画面への push が `{ pathname, params: addParams }` になったので、入れ替え元・先を直した（意味は同じ）
  assert.deepEqual(rulesOf(mutate(NOTES, "if (tapGate.current.tap()) router.push({ pathname: '/proplus/notes-edit', params: addParams });", "if (tapGate.current.tap()) router.navigate({ pathname: '/proplus/notes-edit', params: addParams });")), [], 'flow.run を呼ばない処理の router は止めない');
  assert.deepEqual(rulesOf(mutate(LISTS_COPY, 'toTripId: tripId })', 'toTripId: tripId, fromTripId: source.tripId })')), [], 'toTripId は tripId のまま');
});

test('改行に依存しない：書き換え元・先が CRLF でも、画面のソースが CRLF で取り出されても同じ結果になる', () => {
  // 書き換え元・先に CRLF の複数行の文字列を渡しても入れ替えられる（`lf` で揃える）
  const crlfFrom = '    if (!controls.saveEnabled) return;\r\n';
  assert.deepEqual(rulesOf(mutate(NOTES_EDIT, crlfFrom, '')), ['saveGuard']);
  assert.deepEqual(rulesOf(mutate(NOTES_EDIT, crlfFrom, `${crlfFrom}    router.back();\r\n`)).includes('handlerRouter'), true);
  // 画面のソースを CRLF にしても、読む側が LF に揃える（`readSource`・`listSources`）。CRLF のソースを直接渡した時も、規則の結果は同じ
  for (const p of ownFlowScreens()) {
    const lfCode = codeOf(p);
    const crlfCode = stripComments(lfCode.replace(/\n/g, '\r\n'));
    assert.deepEqual(rulesOf(crlfCode), rulesOf(lfCode), p);
  }
});

test('規則の個別の例：access の許す形・data の許す形・flow.run の引数の形', () => {
  const ok = (c) => assert.deepEqual(proplusScreenViolations(c), [], c);
  const bad = (c, rule) => assert.ok(proplusScreenViolations(c).some((v) => v.rule === rule), `${rule}: ${c}`);
  ok("const access = useProPlusAccess();\nconst s = resolveXxxScreen({ access, loadStatus });\n<AccessNotice access={access} />");
  ok("const { data, loadStatus } = useProPlusData();\nconst v = buildYView({ state: data, tripId });\nconst e = eventChoices(data.events, tripId);");
  ok("const { data } = useProPlusData();\nflow.run(buildAOp({ id, kind: list, draft, places: data.places }), { leaveOnSuccess: true, requireTripId: x ? y : null });");
  bad("const access = useProPlusAccess();\nconst v = buildYView({ access: access === 'full' });", 'access');
  bad("const a = useProPlusAccess();", 'access');
  bad("const { data } = useProPlusData();\nconst x = data;", 'data');
  bad("const { data } = useProPlusData();\nconst x = data.notes.length;", 'data');
  bad("const { data } = useProPlusData();\ndata.notes = [];", 'data');
  bad("const { data } = useProPlusData();\nconst e = data.events\n.map(f);", 'data');
  bad("const d = useProPlusData();", 'dataHook');
  bad("flow.run(() => doIt());", 'runArg');
  bad("flow.run(buildAOp(null));", 'runArg');
  bad("flow.run(buildAOp(1));", 'runArg');
  bad("flow.run(buildAOp(x ? y : z));", 'runArg');
  bad("flow.run(buildAOp(f(x)));", 'runArg');
  bad("flow.run(buildAOp(x), { leaveOnSuccess: true, onDone: f });", 'runArg');
  bad("const op = buildAOp(x);", 'runArg');
  bad("const r = await flow.run(buildAOp(x));", 'result');
  bad("setDraft(next);", 'draft');
  ok("setDraft((d) => applyDraftPatch(d, patch, ok));");
  ok("const [draft, setDraft] = useState(x);\nconst set = (p) => setDraft((d) => applyDraftPatch(d, p, ok));");
  bad("const [draft, setDraft] = useState(x);\nconst r = setDraft;", 'draft');
  bad("const [draft, setDraft] = useState(x);\n<FormInput onChangeText={setDraft} />", 'draft');
  // import の別名
  bad("import { useProPlusAccess as usePlan } from '@/hooks/use-proplus';", 'importAlias');
  bad("import { useProPlusData as useAll, useProPlusAccess } from '@/hooks/use-proplus';", 'importAlias');
  bad("import { useProPlusStore as s } from '@/stores/proplus-store';", 'importAlias');
  bad("import { useApplyFlow as f } from '@/hooks/use-apply-flow';", 'importAlias');
  bad("import * as p from '@/hooks/use-proplus';", 'importAlias');
  bad("import {\n  useProPlusData as d,\n} from '@/hooks/use-proplus';", 'importAlias');
  ok("import { useProPlusAccess, useProPlusData } from '@/hooks/use-proplus';\nimport { router as r } from 'expo-router';");
  // flow.run の処理の中の router
  bad("function save() {\n  flow.run(buildAOp(x));\n  router.dismiss();\n}", 'handlerRouter');
  bad("const move = (p) => { flow.run(buildAOp(p)); router.push('/x'); };", 'handlerRouter');
  bad("function Form() {\n  function remove() {\n    router.navigate('/x');\n    Alert.alert('t', 'b', [{ onPress: () => flow.run(buildAOp(x)) }]);\n  }\n  return null;\n}", 'handlerRouter');
  bad("function Form() {\n  function remove() {\n    Alert.alert('t', 'b', [{ onPress: () => { flow.run(buildAOp(x)); router.dismiss(); } }]);\n  }\n  return null;\n}", 'handlerRouter');
  bad("function C() {\n  const go = () => { router.back(); flow.run(buildAOp(x)); };\n  return null;\n}", 'handlerRouter');
  ok("function C() {\n  const a = () => router.push('/x');\n  const b = () => flow.run(buildAOp(x));\n  return null;\n}");
  bad("export default function C() {\n  router.push('/x');\n  flow.run(buildAOp(x));\n}", 'handlerRouter'); // 部品の本体が直接 flow.run を呼ぶ形は、その本体の中を見る
  // 状態を決める関数へ渡す値は省略形だけ
  ok("const { loadStatus, saveUnknown, deleteIncomplete } = useProPlusData();\nconst s = resolveXScreen({ access, loadStatus, deleteIncomplete, saveUnknown, tripId });");
  bad("const { loadStatus, saveUnknown } = useProPlusData();\nconst s = resolveXScreen({ saveUnknown: false });", 'stateArg');
  bad("const { loadStatus } = useProPlusData();\nconst s = resolveXScreen({ loadStatus: 'ok' });", 'stateArg');
  bad("const { deleteIncomplete } = useProPlusData();\nconst s = resolveXScreen({ deleteIncomplete: !deleteIncomplete });", 'stateArg');
  bad("const { loadStatus } = useProPlusData();\nconst x = loadStatus;", 'stateArg');
  bad("const { saveUnknown } = useProPlusData();\nconst s = foo(saveUnknown);", 'stateArg');
  // 追加・写す画面の旅行
  // H-X25 5-B：開いた旅行の持ち方が1つの形になった（初期値・固定し直し・route）。良い例の土台 `PIN` に1か所ずつ違反を入れて、規則が止めることを見る
  const PIN = "const route = ROUTE_TRIP_NONE;\nconst [openedTripId, setOpenedTripId] = useState<number | null>(() => pinOpenedTripId(null, activeTripId, route));\nconst pinnedTripId = pinOpenedTripId(openedTripId, activeTripId, route);\nif (openedTripId === null && pinnedTripId !== null) setOpenedTripId(pinnedTripId);\n";
  ok(`${PIN}const s = resolveXEdit({ access, tripId: openedTripId });\n<F tripId={state.tripId} />`);
  // 経路の引数を読む画面（parseRouteTripId）が旧い形（固定を経路の引数と組にしない）のままなのは止める：経路の引数が変わっても保存先が旧い旅行のまま残るため（下の PIN2 の形にする）
  bad(PIN.replace('ROUTE_TRIP_NONE', 'parseRouteTripId(tripParam)') + 'const s = resolveXEdit({ access, tripId: openedTripId });', 'tripPin');
  // 経路の引数を読む画面の形（固定は経路の引数と組・今の描画の経路の引数から保存先を得る・フォームの key に鍵）
  const PIN2 = "const route = parseRouteTripId(tripParam);\nconst [pin, setPin] = useState<OpenedPin>(() => initialOpenedPin(activeTripId, route));\nconst settledPin = settleOpenedPin(pin, activeTripId, route);\nif (settledPin !== pin) setPin(settledPin);\nconst openedTripId = settledPin.tripId;\n";
  const USE2 = "const s = resolveXEdit({ access, tripId: openedTripId });\n<F key={`${id ?? 'new'}:${settledPin.key}`} tripId={state.tripId} />";
  ok(PIN2 + USE2);
  bad(PIN2.replace('parseRouteTripId(tripParam)', 'ROUTE_TRIP_NONE') + USE2, 'tripPin'); // 経路の引数を読まない
  bad(PIN2.replace('const openedTripId = settledPin.tripId;', 'const openedTripId = pin.tripId;') + USE2, 'tripPin'); // 覚えた値（古い）を保存先にする
  bad(PIN2.replace('if (settledPin !== pin) setPin(settledPin);\n', '') + USE2, 'tripPin'); // 作り直しを覚えない
  bad(PIN2.replace('setPin(settledPin)', 'setPin({ key: settledPin.key, tripId: activeTripId })') + USE2, 'tripPin'); // 作り直しに別の値
  bad(PIN2.replace('settleOpenedPin(pin, activeTripId, route)', 'pin') + USE2, 'tripPin'); // 今の経路の引数に合わせない
  bad(PIN2 + USE2.replace("key={`${id ?? 'new'}:${settledPin.key}`} ", ''), 'tripPin'); // フォームの key に鍵が無い
  bad(PIN2 + USE2.replace('settledPin.key', 'activeTripId'), 'tripPin'); // フォームの key が使用中の旅行
  bad(PIN2 + 'const route2 = parseRouteTripId(other);\n' + USE2, 'tripPin'); // 経路の引数を2回読む
  bad(PIN2 + 'const [openedTripId2, setOpenedTripId] = useState(1);\n' + USE2, 'tripPin'); // 旧い形が混ざる
  bad(PIN2 + USE2 + "\nsetPin({ key: 'x', tripId: 1 });", 'tripPin'); // 固定し直しの正しい書き方がそろっていても、別の所で別の値を覚えさせる
  bad(`${PIN}const s = resolveXEdit({ tripId: openedTripId });\n<F tripId={activeTripId} />`, 'tripPin');
  bad(`${PIN}const s = resolveXEdit({ tripId: activeTripId });`, 'tripPin');
  bad(`${PIN}const s = resolveXCopy({ activeTripId });`, 'tripPin');
  bad("const s = resolveXEdit({ tripId: openedTripId });", 'tripPin');
  // 検品 中-1：`pinOpenedTripId` を使わない画面は、その1つだけを返す（細かい形の確かめを重ねて出さない）。重ねると、「使わない」の確かめを外しても、この画面が止まってしまい、確かめが見張られているか分からない
  assert.deepEqual(proplusScreenViolations('const s = resolveXEdit({ tripId: openedTripId });').map((v) => `${v.rule}:${v.text}`), ['tripPin:pinOpenedTripId is not used']);
  // 固定し直しの正しい書き方がそろっていても、別の所で別の値を覚えさせる呼び出しは止める
  bad(`${PIN}const s = resolveXEdit({ tripId: openedTripId });\nsetOpenedTripId(activeTripId);`, 'tripPin');
  bad(PIN.replace('() => pinOpenedTripId(null, activeTripId, route)', 'activeTripId') + 'const s = resolveXEdit({ tripId: openedTripId });', 'tripPin'); // 初期値を使用中の旅行に戻す
  bad(PIN.replace('pinOpenedTripId(null, activeTripId, route)', 'pinOpenedTripId(null, activeTripId)') + 'const s = resolveXEdit({ tripId: openedTripId });', 'tripPin'); // 経路の旅行を渡さない
  bad(PIN.replace('setOpenedTripId(pinnedTripId)', 'setOpenedTripId(activeTripId)') + 'const s = resolveXEdit({ tripId: openedTripId });', 'tripPin'); // 固定し直しに使用中の旅行
  bad(PIN.replace('if (openedTripId === null && pinnedTripId !== null)', 'if (openedTripId === null)') + 'const s = resolveXEdit({ tripId: openedTripId });', 'tripPin'); // null の確かめを外す（描き直しが止まらない）
  bad(PIN.replace('if (openedTripId === null && pinnedTripId !== null) setOpenedTripId(pinnedTripId);\n', '') + 'const s = resolveXEdit({ tripId: openedTripId });', 'tripPin'); // 固定し直しを書かない
  bad(PIN.replace('const route = ROUTE_TRIP_NONE;', 'const route = activeTripId;') + 'const s = resolveXEdit({ tripId: openedTripId });', 'tripPin'); // route を別の値にすり替える
  bad("const v = buildCopyView({ state: data, toTripId: 0, trips });", 'tripPin');
  ok("const v = buildCopyView({ state: data, toTripId: tripId, trips });");
});

// ─── 読むだけの画面（書き込みが1つも無い画面。W-18 の横断検索 `search.tsx`）──────────────────────────────

const SEARCH = 'src/app/proplus/search.tsx';
const READ_ONLY_RULES = (code) => [...new Set([...proplusScreenViolations(code), ...readOnlyScreenViolations(code)].map((v) => v.rule))].sort();

test('読むだけの画面：登録した画面の全部に一般の規則（proplusScreenViolations）と読むだけの規則（readOnlyScreenViolations）を当てる。`flow.run` は 0 件', () => {
  assert.deepEqual(READ_ONLY_SCREEN_PATHS, [SEARCH]);
  for (const p of READ_ONLY_SCREEN_PATHS) {
    const code = codeOf(p);
    assert.deepEqual(proplusScreenViolations(code), [], p);
    assert.deepEqual(readOnlyScreenViolations(code), [], p);
    assert.equal(flowRunCount(code), 0, `${p}: 書き込みの流れを持たない`);
    assert.equal(ownFlowScreens().includes(p), false, `${p}: 操作の流れの画面ではない（EXPECTED_RUNS に入れない）`);
  }
  // 操作の流れを使う画面は、読むだけの画面ではない（二重に登録しない）
  for (const p of ownFlowScreens()) assert.equal(READ_ONLY_SCREEN_PATHS.includes(p), false, p);
  // 画面を足した時にここへ足し忘れない：flow を使わない proplus の画面のうち、検索の画面は登録済み
  assert.ok(fs.existsSync(SEARCH));
});

test('読むだけの画面：結果を描くだけ（状態・結果のまとめ・抜粋・行き先・旅行の名前は core の関数）・日本語を直書きしない・通信なし', () => {
  const code = codeOf(SEARCH);
  for (const fn of ['resolveSearchScreen', 'scopeText', 'pickSearchTerm']) assert.ok(code.includes(`${fn}(`), `${fn} を使う`);
  assert.match(code, /useSearchView\(\{ ready, state: data, term, names, history \}\)/, '検索の本体は hook（buildSearchView）。画面は searchProPlus を呼ばない');
  assert.equal(/searchProPlus|buildSearchView|buildExcerpt|searchHistoryMemo|normalizeForSearch/.test(code), false, '検索・抜粋・正規化を画面に書かない');
  assert.equal(/[぀-ヿ㐀-鿿＀-￯]/.test(code), false, '日本語の文字を画面に直書きしない');
  // 行き先は core が決めた値をそのまま渡す（画面が pathname を書かない）
  assert.equal(/['"]\/proplus\/(?:notes|lists|reminders)-edit['"]|item-detail/.test(code), false, '行き先を画面に書かない');
  assert.match(code, /router\.push\(internalHref\(\{ pathname: row\.target\.pathname, params: row\.target\.params \}\)\)/, '行き先は internalHref を通す（外へ出る値を通さない）');
  assert.match(code, /onPress=\{row\.target\.kind === 'route' \? \(\) => open\(row\) : undefined\}/, '行き先が無い種類は押せない行');
  // core・hook も日本語を直書きしない（辞書のキーだけ）
  for (const p of ['src/lib/proplus/search-screen-core.ts', 'src/db/queries/history-search.ts', 'src/hooks/use-history-memo-search.ts', 'src/hooks/use-history-memo-search.web.ts', 'src/hooks/use-search-view.ts', 'src/hooks/use-debounced-value.ts']) {
    assert.equal(/[぀-ヿ㐀-鿿＀-￯]/.test(codeOf(p)), false, p);
  }
});

test('読むだけの画面：画面が ready でない間（upsell など）は、旅行の名前も記録のメモも読まず、検索もしない（ready を hook へ渡す）', () => {
  const code = codeOf(SEARCH);
  assert.ok(code.includes("const ready = screen.kind === 'ready';"));
  assert.ok(code.includes('const names = useAllTripNames(ready);'));
  assert.ok(code.includes('const history = useHistoryMemoSearch(term, ready);'));
  assert.ok(code.includes('useSearchView({ ready,'));
  const view = codeOf('src/hooks/use-search-view.ts');
  assert.ok(view.includes('(ready ? buildSearchView({ state, term, names, history, language, nowMs }) : null)'), 'ready の時だけ検索する');
  assert.ok(/\[ready, state, term, names, history, language, nowMs\]/.test(view), '入力が変わった時だけ作り直す');
  // upsell・読み込み中・読めない：検索欄を出さず、案内だけ
  const upsellAt = code.indexOf("screen.kind === 'upsell'");
  const inputAt = code.indexOf('<FormInput');
  assert.ok(upsellAt > 0 && upsellAt < inputAt, '検索欄は upsell の案内より後');
  assert.match(code, /if \(screen\.kind === 'upsell' \|\| view === null\) \{\s*return <ScrollView[^>]*><AccessNotice access=\{access\} \/><\/ScrollView>;\s*\}/);
});

test('hook：記録のメモの読み取りは最新の券だけを使う（古い結果を捨てる）・失敗は握って failed・書かない・Web は同じ選び方', () => {
  const native = codeOf('src/hooks/use-history-memo-search.ts');
  assert.equal([...native.matchAll(/if \(g\.isLatest\(ticket\)\) setDone\(/g)].length, 2, '成功・失敗のどちらも、最新の券の時だけ結果を使う');
  assert.ok(native.includes('const ticket = g.begin();'));
  assert.ok(native.includes('return () => g.cancel();'), '語が変わった・離れた時に飛んでいる読み取りを無効にする');
  assert.ok(native.includes('searchHistoryMemo(db, term, HISTORY_MEMO_LIMIT_DEFAULT, language)'));
  assert.match(native, /\.catch\(\(\) => \{ if \(g\.isLatest\(ticket\)\) setDone\(\{ attempt, term, ok: false \}\); \}\)/);
  assert.equal(/\bINSERT\b|\bUPDATE\s|\bDELETE\s|\.runAsync|execAsync|getAllAsync|getFirstAsync|useTrips|use-trips/.test(native), false, 'hook は SQL を書かず、書かない');
  // PP-09：相談の画面は同じ文の聞き直しでも読み直す。`attempt`（省くと 0）が違う古い結果は使わない
  assert.ok(native.includes('resolveHistorySearch({ enabled, term, done: done?.attempt === attempt ? done : null })'));
  assert.ok(native.includes("shouldSearchHistory({ enabled, term })"), '読むかの判断は core');
  const web = codeOf('src/hooks/use-history-memo-search.web.ts');
  assert.equal(/expo-sqlite/.test(web), false, 'Web は expo-sqlite を使わない');
  assert.equal([...web.matchAll(/if \(g\.isLatest\(ticket\)\) setDone\(/g)].length, 2);
  assert.ok(web.includes('selectHistoryMemoHits(loadMemoRows(), searchNeedle(term), HISTORY_MEMO_LIMIT_DEFAULT, false, language)'), 'Web も同じ正規化の関数で選ぶ');
  assert.equal(/setItem|removeItem|localStorage\.clear/.test(web), false, 'Web も読むだけ');
  // 検索欄に打つたびの再描画で、記録のメモの状態の「値の同一性」が変わらない（変わると `useSearchView` が毎回全件を走査し直す）
  for (const src of [native, web]) assert.ok(src.includes('return useMemo(() => resolveHistorySearch({ enabled, term, done: done?.attempt === attempt ? done : null }), [enabled, term, done, attempt]);'), 'resolveHistorySearch の結果を memo する');
  const deb = codeOf('src/hooks/use-debounced-value.ts');
  assert.ok(deb.includes('return () => clearTimeout(id);'));
});

test('入口：Pro+ の layout に search の画面・記録と旅行タブに虫眼鏡', () => {
  const layout = codeOf('src/app/proplus/_layout.tsx');
  assert.ok(layout.includes(`<Stack.Screen name="search" options={{ title: t('proplus.search.title') }} />`));
  // 入口は記録と旅行タブの右上の虫眼鏡
  assert.ok(codeOf('src/components/domain/ProPlusSearchButton.tsx').includes("onPress={() => router.navigate('/proplus/search')}"));
  for (const f of ['src/components/domain/RecordsHeader.tsx', 'src/app/(tabs)/trip.tsx']) assert.ok(codeOf(f).includes('<ProPlusSearchButton />'), f);
});

/** [名前, 入れ替え元, 入れ替え先, 止まる規則] */
const SEARCH_MUTATIONS = [
  ['S1 flow.run を足す', 'const view = useSearchView(', "flow.run(buildSaveOp(x));\n  const view = useSearchView(", ['flow', 'write']],
  ['S2 useApplyFlow を使う', "const t = useT();", "const t = useT();\n  const flow = useApplyFlow({ fallback: '/proplus/search' });", ['flow']],
  ['S3 下書き（setDraft）を持つ', "const [query, setQuery] = useState('');", "const [query, setQuery] = useState('');\n  const [d, setDraft] = useState('');", ['write']],
  ['S4 DB を直接読む', "import { router } from 'expo-router';", "import { router } from 'expo-router';\nimport { useSQLiteContext } from 'expo-sqlite';", ['import']],
  ['S5 useTrips を使う（使用中の旅行を選ぶ副作用）', "import { router } from 'expo-router';", "import { router } from 'expo-router';\nimport { useTrips } from '@/hooks/use-trips';", ['import']],
  ['S6 store の apply を取り出す', 'const { data, loadStatus, deleteIncomplete, saveUnknown } = useProPlusData();', 'const { data, apply, loadStatus, deleteIncomplete, saveUnknown } = useProPlusData();', ['dataHook', 'apply']],
  ['S7 通信する', "const [query, setQuery] = useState('');", "const [query, setQuery] = useState('');\n  const p = fetch('https://example.com');", ['ident']],
  ['S8 access を比べて出し分ける', 'const ready = screen.kind', "const ok = access === 'full';\n  const ready = screen.kind", ['access']],
  ['S9 data を画面で加工する', 'const view = useSearchView({ ready, state: data,', 'const view = useSearchView({ ready, state: data.places.filter((p) => p.deletedAt === null) ? data : data,', ['data']],
  ['S10 await・async を使う', 'const open = (row: SearchRow) => {', 'const open = async (row: SearchRow) => {\n    await Promise.resolve();', ['result']],
  ['S11 状態を決める関数へ値を直接渡す', 'resolveSearchScreen({ access, loadStatus, deleteIncomplete, saveUnknown })', 'resolveSearchScreen({ access, loadStatus, deleteIncomplete, saveUnknown: false })', ['stateArg']],
  ['S12 別名で hook を import する', "import { useProPlusAccess, useProPlusData } from '@/hooks/use-proplus';", "import { useProPlusAccess, useProPlusData as useAll } from '@/hooks/use-proplus';", ['importAlias']],
  ['S13 store を直接使う', "import { router } from 'expo-router';", "import { router } from 'expo-router';\nimport { useProPlusStore } from '@/stores/proplus-store';", ['import', 'store']],
  ['S15 Linking を取り出す（react-native の名前の許可リスト）', "import { ScrollView, View } from 'react-native';", "import { Linking, ScrollView, View } from 'react-native';", ['import']],
  ['S16 expo-web-browser を import する', "import { router } from 'expo-router';", "import { router } from 'expo-router';\nimport * as WebBrowser from 'expo-web-browser';", ['import']],
  ['S17 expo-clipboard を import する', "import { router } from 'expo-router';", "import { router } from 'expo-router';\nimport { setStringAsync } from 'expo-clipboard';", ['import']],
  ['S18 expo-sharing を import する', "import { router } from 'expo-router';", "import { router } from 'expo-router';\nimport * as Sharing from 'expo-sharing';", ['import']],
  ['S19 globalThis 経由で通信する', "const [query, setQuery] = useState('');", "const [query, setQuery] = useState('');\n  const g = globalThis;", ['ident']],
  ['S20 WebSocket を使う', "const [query, setQuery] = useState('');", "const [query, setQuery] = useState('');\n  const w = new WebSocket('wss://example.com');", ['ident']],
  ['S21 XMLHttpRequest を別名で持つ', "const [query, setQuery] = useState('');", "const [query, setQuery] = useState('');\n  const X = XMLHttpRequest;", ['ident']],
  ['S22 動的 import', "const [query, setQuery] = useState('');", "const [query, setQuery] = useState('');\n  const m = import('expo-linking');", ['import']],
  ['S23 require', "const [query, setQuery] = useState('');", "const [query, setQuery] = useState('');\n  const m = require('expo-linking');", ['import']],
  ['S24 再 export', "const KEYBOARD_BAR_ID = 'proplus-search';", "export { Linking } from 'react-native';\nconst KEYBOARD_BAR_ID = 'proplus-search';", ['import']],
  ['S25 許可した名前を別名で取り出す（react-native の Linking を as で）', "import { ScrollView, View } from 'react-native';", "import { Linking as ScrollView, View } from 'react-native';", ['import']],
  ['S14 展開で入力を作り直す', 'const view = useSearchView({ ready, state: data,', 'const view = useSearchView({ ...{}, ready, state: data,', ['spread']],
];

test('読むだけの画面の規則は空振りしていない：誤った書き方を実際の画面へ入れると止まる（S1〜S25）', () => {
  const real = codeOf(SEARCH);
  assert.deepEqual(READ_ONLY_RULES(real), []);
  for (const [name, from, to, rules] of SEARCH_MUTATIONS) {
    assert.ok(real.includes(from), `${name}: 入れ替え元がある: ${from.slice(0, 50)}`);
    const got = READ_ONLY_RULES(real.replace(from, () => to));
    assert.ok(rules.every((r) => got.includes(r)), `${name}: 止まるはず ${rules.join(',')} / ${got.join(',')}`);
  }
});

// ─── F：記録のメモの hook の `db`・import の許可リスト・effect の依存（独立検品 F の1・4・5）──────────────────

const HOOK_NATIVE = 'src/hooks/use-history-memo-search.ts';
const HOOK_WEB = 'src/hooks/use-history-memo-search.web.ts';

test('F1：記録のメモの hook の `db` は、useSQLiteContext() の宣言・searchHistoryMemo の第1引数・effect の依存配列の3か所だけ（それぞれ1回）', () => {
  assert.deepEqual(dbUseViolations(readSource(HOOK_NATIVE), HOOK_NATIVE), []);
  assert.deepEqual(dbUseViolations(readSource(HOOK_WEB), HOOK_WEB, false), [], 'Web の hook は db を持たない');
  const real = readSource(HOOK_NATIVE);
  const MUT = [
    ['db のメンバーを呼ぶ（withTransactionAsync）', 'searchHistoryMemo(db, term, HISTORY_MEMO_LIMIT_DEFAULT, language)', 'db.withTransactionAsync(async () => {}).then(() => searchHistoryMemo(db, term, HISTORY_MEMO_LIMIT_DEFAULT, language))'],
    ['db のメンバーを呼ぶ（prepareAsync）', 'const g = gate.current;', 'const g = gate.current;\n    void db.prepareAsync(\'DELETE FROM x\');'],
    ['db のメンバーを呼ぶ（runSync）', 'const g = gate.current;', 'const g = gate.current;\n    db.runSync(\'DELETE FROM x\');'],
    ['別名に入れる', 'const g = gate.current;', 'const g = gate.current;\n    const d2 = db;'],
    ['別名に入れて経由する（as）', 'const g = gate.current;', 'const g = gate.current;\n    const d2 = db as unknown as { runSync(s: string): void };'],
    ['他の関数へ渡す', 'const g = gate.current;', 'const g = gate.current;\n    void other(db);'],
    ['第1引数を別の値に替える', 'searchHistoryMemo(db, term, HISTORY_MEMO_LIMIT_DEFAULT, language)', 'searchHistoryMemo({ ...db }, term, HISTORY_MEMO_LIMIT_DEFAULT, language)'],
    ['第2引数に db を渡す', 'searchHistoryMemo(db, term, HISTORY_MEMO_LIMIT_DEFAULT, language)', 'searchHistoryMemo(db, db, HISTORY_MEMO_LIMIT_DEFAULT, language)'],
    ['db の宣言を別の呼び出しにする', 'const db = useSQLiteContext();', 'const db = wrap(useSQLiteContext());'],
    ['db を再宣言する', 'const g = gate.current;', 'const g = gate.current;\n    const db = useSQLiteContext();'],
    ['useSQLiteContext を別の名前でもう1つ呼ぶ', 'const gate = useRef(createLatestGate());', 'const gate = useRef(createLatestGate());\n  const other = useSQLiteContext();'],
    ['分割代入で取り出す', 'const g = gate.current;', 'const g = gate.current;\n    const { runSync } = db;'],
    ['依存配列から db を消す', '[db, term, active, language, attempt]', '[term, active, language]'],
  ];
  for (const [name, from, to] of MUT) {
    assert.ok(real.includes(from), `${name}: 入れ替え元がある`);
    const bad = dbUseViolations(real.replace(from, () => to), HOOK_NATIVE);
    assert.ok(bad.length > 0, `${name}: db の使い方の規則が止める`);
  }
  // Web の hook に db を持ち込むと止まる
  const web = readSource(HOOK_WEB);
  assert.ok(dbUseViolations(web.replace('const gate = useRef(createLatestGate());', 'const db = useSQLiteContext();\n  const gate = useRef(createLatestGate());'), HOOK_WEB, false).length > 0);
});

test('F4：画面と記録のメモの hook の import は許可リストだけ（名前まで）・禁止の識別子（globalThis・fetch・XMLHttpRequest・WebSocket）を持たない', () => {
  for (const p of Object.keys(SEARCH_IMPORT_ALLOW)) {
    const src = readSource(p);
    assert.deepEqual(importAllowViolations(src, SEARCH_IMPORT_ALLOW[p], p), [], p);
    assert.deepEqual(bannedIdentifierViolations(src, p), [], p);
  }
  // 許可リストが実際の import の全部と同じ（使っていない名前を許可したまま残さない）
  for (const p of Object.keys(SEARCH_IMPORT_ALLOW)) {
    const used = new Map();
    for (const b of importedBindings(readSource(p), p)) used.set(b.module, [...(used.get(b.module) ?? []), ...b.names]);
    const allow = SEARCH_IMPORT_ALLOW[p];
    assert.deepEqual([...used.keys()].sort(), Object.keys(allow).sort(), `${p}: モジュールの一覧が同じ`);
    for (const m of Object.keys(allow)) assert.deepEqual([...used.get(m)].sort(), [...allow[m]].sort(), `${p}: ${m} の名前が同じ`);
  }
  // 許可リストに無いパスは、import を1つも許さない
  assert.ok(readOnlyScreenViolations("import { a } from 'b';", 'src/app/proplus/other.tsx').some((v) => v.rule === 'import'));
  // hook にも同じ攻撃を当てる（native・Web）
  const ATTACKS = [
    ['Linking', "import { Linking } from 'react-native';\n"],
    ['expo-web-browser', "import * as W from 'expo-web-browser';\n"],
    ['expo-clipboard', "import { setStringAsync } from 'expo-clipboard';\n"],
    ['expo-sharing', "import * as S from 'expo-sharing';\n"],
    ['expo-linking', "import * as L from 'expo-linking';\n"],
    ['副作用だけの import', "import 'expo-linking';\n"],
    ['許可したモジュールの副作用だけの import', "import 'react';\n"],
    ['許可したモジュールの再 export', "export { useState } from 'react';\n"],
    ['既定の import', "import X from 'react';\n"],
    ['名前空間の import', "import * as R from 'react';\n"],
    ['許可していない名前', "import { useCallback } from 'react';\n"],
    ['@/db の別の関数', "import { getAllTrips } from '@/db/queries/trips';\n"],
    ['@/lib/ai', "import { x } from '@/lib/ai/client';\n"],
    ['@/lib/fx', "import { x } from '@/lib/fx/fetch-rates';\n"],
  ];
  for (const p of [HOOK_NATIVE, HOOK_WEB]) {
    const real = codeOf(p);
    for (const [name, line] of ATTACKS) {
      assert.ok(importAllowViolations(line + real, SEARCH_IMPORT_ALLOW[p], p).length > 0, `${p} ${name}: 許可リストが止める`);
    }
    for (const id of ['globalThis', 'fetch', 'XMLHttpRequest', 'WebSocket']) {
      assert.ok(bannedIdentifierViolations(`${real}\nconst z = ${id};`, p).length > 0, `${p} ${id}: 識別子の規則が止める`);
      assert.ok(bannedIdentifierViolations(`${real}\nconst z = window.${id};`, p).length > 0, `${p} window.${id}: プロパティ名でも止める`);
    }
  }
  // 画面にも同じ（禁止語の表では Linking・別名・expo-* を見落とした）
  const screen = codeOf(SEARCH);
  for (const [name, line] of ATTACKS) assert.ok(readOnlyScreenViolations(line + screen).some((v) => v.rule === 'import'), `画面 ${name}`);
});

test('F5：hook の effect の依存配列に語（term）がある（無いと、語を変えても読み直さない）・native と Web の両方', () => {
  assert.deepEqual(effectDependencyNames(readSource(HOOK_NATIVE), HOOK_NATIVE), ['db', 'term', 'active', 'language', 'attempt']); // attempt＝PP-09 の聞き直し
  assert.deepEqual(effectDependencyNames(readSource(HOOK_WEB), HOOK_WEB), ['term', 'active', 'language', 'attempt']);
  for (const [p, from, to] of [[HOOK_NATIVE, '[db, term, active, language, attempt]', '[db, active]'], [HOOK_WEB, '[term, active, language, attempt]', '[active]']]) {
    const src = readSource(p);
    assert.ok(src.includes(from));
    assert.equal(effectDependencyNames(src.replace(from, to), p).includes('term'), false, '語を外した書き換えは、依存に term が無いと検出できる');
  }
  // `active` は enabled と term から作る（shouldSearchHistory）。enabled の変化も依存に入る
  assert.ok(readSource(HOOK_NATIVE).includes('const active = shouldSearchHistory({ enabled, term });'));
  // F8：見出しの鍵は core の関数で決める（記録のメモの「以上」の見出しを画面が取り違えない）
  assert.ok(codeOf(SEARCH).includes('t(groupHeadingCountKey(g), { label: t(SEARCH_GROUP_HEADINGS[g.kind]), count: g.count })'));
});

// ─── W-17：添付の画面・hook と、外への出入りの規則（独立検品 P2b・P4b） ──────────────────────────────────────

const ATT_ADD = 'src/app/proplus/attachments-add.tsx';
const ATT_DETAIL = 'src/app/proplus/attachments-detail.tsx';
const ATT_LIST = 'src/app/proplus/attachments.tsx';
const ATT_IMAGE_HOOK = 'src/hooks/use-attachment-image-add.ts';
const ATT_OPEN_HOOK = 'src/hooks/use-open-attachment-url.ts';
const ATT_FILE_HOOK = 'src/hooks/use-attachment-document-add.ts';
const ATT_SHARE_HOOK = 'src/hooks/use-open-attachment-file.ts';

/** 下タブの中に実在する画面の道（`openTab` に直に書いてよい行き先） */
const tabPaths = () =>
  new Set(
    fs.readdirSync('src/app/(tabs)', { recursive: true })
      .map((f) => String(f).replaceAll('\\', '/'))
      .filter((f) => f.endsWith('.tsx') && !/(^|\/)_layout/.test(f))
      .map((f) => `/${f.replace(/(\.(web|ios|android|native))?\.tsx$/, '').split('/').filter((s) => !/^\(.*\)$/.test(s) && s !== 'index').join('/')}`),
  );

test('P4b：Pro+ の画面と部品の `openTab` は、下タブの中の道の直書きと、リストの画面の `openTab(internalHref(h))` 1 回だけ', () => {
  const paths = tabPaths();
  assert.deepEqual(['/', '/translation', '/trip', '/history'].filter((x) => !paths.has(x)), []);
  assert.equal(paths.has('/settings'), false);
  for (const dir of ['src/app/proplus', 'src/components/proplus']) {
    for (const n of fs.readdirSync(dir).filter((x) => x.endsWith('.tsx'))) {
      const lists = dir === 'src/app/proplus' && n === 'lists.tsx';
      assert.deepEqual(openTabViolations(codeOf(`${dir}/${n}`), paths, { handoff: lists }, n), [], `${dir}/${n}`);
    }
  }
  const IMPORT = "import { openTab } from '@/components/navigation/open-tab';\n";
  const HREF = "import { internalHref } from '@/lib/proplus/screen-flow-core';\n";
  const check = (src, handoff = false) => openTabViolations(src, paths, { handoff });
  assert.deepEqual(check(`${IMPORT}openTab('/translation'); openTab('/trip'); openTab('/');`), []);
  assert.deepEqual(check(`${IMPORT}${HREF}openTab(internalHref(h));`, true), []);
  for (const src of [
    "openTab('/settings');", "openTab('mailto:x');", 'openTab(href);', "openTab('/trip' as never);", "openTab(('mailto:?body=' + text) as never);",
    'openTab(`/translation`);', "openTab('/tr' + 'ip');", "openTab({ pathname: '/trip' });", "openTab('/trip', x);", 'openTab();',
    "const go = openTab; go('/trip');", 'run(openTab);', "openTab.call(null, '/trip');", "const openTab = router.push; openTab('/trip');", 'openTab(internalHref(h));',
  ]) assert.ok(check(IMPORT + HREF + src).length > 0, src);
  assert.ok(check(`${IMPORT}${HREF}openTab(internalHref(h)); openTab(internalHref(h));`, true).length > 0, '1 回だけ');
  assert.ok(check(`${IMPORT}${HREF}openTab(internalHref(other));`, true).length > 0);
  assert.ok(check(`${IMPORT}openTab(internalHref(h));`, true).length > 0, '本物の internalHref だけ');
  for (const src of [
    "import { openTab as go } from '@/components/navigation/open-tab';", "import * as nav from '@/components/navigation/open-tab';",
    "import nav from '@/components/navigation/open-tab';", "export { openTab as go } from '@/components/navigation/open-tab';",
    "import { router as openTab } from 'expo-router'; openTab('/trip');",
  ]) assert.ok(check(src).length > 0, src);
  // 実物への壊し方（検品の 2 つと、別名の import・テンプレート）
  const ai = codeOf('src/app/proplus/ai-translate.tsx');
  assert.ok(openTabViolations(`${ai}\nconst go = openTab; go(('mailto:?body=' + text) as never);`, paths).length > 0);
  assert.ok(openTabViolations(`${codeOf('src/app/proplus/trip-hub.tsx')}\n${IMPORT}openTab(href);`, paths).length > 0);
  assert.ok(openTabViolations(ai.replace('{ openTab }', '{ openTab as go }'), paths).length > 0);
  assert.ok(openTabViolations(ai.replace("openTab('/translation')", 'openTab(`/translation`)'), paths).length > 0);
});

test('P4b：Pro+ の画面の router の呼び出しは、back・canGoBack か、アプリの中のパスのリテラル・{ pathname: リテラル, params }・internalHref(…) だけ（全画面と Pro+ の部品）', () => {
  const dir = 'src/app/proplus';
  const files = fs.readdirSync(dir).filter((n) => n.endsWith('.tsx'));
  assert.ok(files.length >= 18, '画面を全部読む');
  for (const n of files) assert.deepEqual(routerCallViolations(codeOf(`${dir}/${n}`), n), [], n);
  // Pro+ の部品（`src/components/proplus/*.tsx`）の router も同じ規則で見る（検品の続き・単位 1-6）
  const cdir = 'src/components/proplus';
  const cfiles = fs.readdirSync(cdir).filter((n) => n.endsWith('.tsx'));
  assert.ok(cfiles.length >= 8, '部品を全部読む');
  for (const n of cfiles) assert.deepEqual(routerCallViolations(codeOf(`${cdir}/${n}`), n), [], `components/${n}`);
  // 行き先が変数の部品は internalHref を通す（外れていれば上の規則が止める）
  assert.match(codeOf(`${cdir}/proplus-back-button.tsx`), /router\.replace\(internalHref\(proPlusExitFallback\(routeName\)\)\)/);
  const ok = (src, withImport = false) => routerCallViolations(`${withImport ? "import { internalHref } from '@/lib/proplus/screen-flow-core';\n" : ''}import { router } from 'expo-router';\n${src}`);
  const bad = (src, withImport = false) => assert.ok(ok(src, withImport).length > 0, src);
  // 通る
  assert.deepEqual(ok("router.push('/proplus/notes');"), []);
  assert.deepEqual(ok("router.replace('/proplus');"), []);
  assert.deepEqual(ok("router.push({ pathname: '/proplus/notes-edit', params: { id } });"), []);
  assert.deepEqual(ok('router.back(); router.canGoBack();'), []);
  assert.deepEqual(ok('router.push(internalHref(h));', true), []);
  assert.deepEqual(ok('router.navigate(internalHref({ pathname: p, params: q }));', true), []);
  // 止まる：検品者の P4b（検索語が mailto: で外へ出る）と、その言い換え
  bad("router.push(('mailto:?body=' + query) as never);");
  bad("router.push('mailto:a@example.com');");
  bad("router.push('https://example.com/');");
  bad("router.push('//example.com/');");
  bad("router.push('//evil');");
  bad("router.push({ pathname: '//localhost/x' });");
  bad("router.push('/proplus?x=1');");
  bad('router.push(`/proplus/${id}`);');
  bad("router.push('/proplus/' + id);");
  bad('router.push(href);');
  bad('router.push(cond ? "/a" : "/b");');
  bad('router.push({ pathname: path });');
  bad("router.push({ pathname: '/proplus', ...rest });");
  bad("router.push({ pathname: '/proplus', href: x });");
  bad("router.push({ params: { id } });");
  bad("router.push({ pathname: 'mailto:x' });");
  bad("router.push('/proplus' as never);");
  bad("router.push('/a', '/b');");
  bad('router.push();');
  bad("router.dismissTo('/proplus');");
  bad("router.setParams({ q });");
  bad("router.back(1);");
  bad("router['push']('mailto:x');");
  bad("const r = router; r.push('/proplus');");
  bad("const { push } = router; push('mailto:x');");
  bad("const go = router.push; go('mailto:x');");
  bad('fn(router);');
  bad('router.push(internalHref(h));'); // import が無い internalHref は通さない（手元で作った関数かもしれない）
  bad('router.push(internalHref(a, b));', true);
  bad('router.push(other(h));', true);
  assert.ok(routerCallViolations("import { router as r } from 'expo-router';\nr.push('mailto:x');").length > 0, '別名の import');
});

test('P2b：外へ出る識別子の表に、eval・Function・global・window・self を足した（グローバルの別の取り方）', () => {
  const real = codeOf(SEARCH);
  assert.deepEqual(bannedIdentifierViolations(real, SEARCH), []);
  for (const line of [
    "const g = (0, eval)('this');",
    "const g = new Function('return this')();",
    "const f = Function('return fetch')();",
    "const g = global['fe' + 'tch'];",
    "const g = window;",
    "const g = self;",
    "const g = typeof globalThis;",
  ]) assert.ok(bannedIdentifierViolations(`${real}\n${line}`, SEARCH).length > 0, line);
  // 画面の全部ではなく、許可リストを持つファイル（検索・添付・記録のメモの hook）に当てる
  for (const p of [...Object.keys(SEARCH_IMPORT_ALLOW)]) assert.deepEqual(bannedIdentifierViolations(readSource(p), p), [], p);
});

test('W-17：添付の画面・hook は import の許可リストと外へ出る識別子の規則に載り、ログを出さない・日本語を直書きしない', () => {
  const dir = 'src/app/proplus';
  const attScreens = fs.readdirSync(dir).filter((n) => /^attachments.*\.tsx$/.test(n)).map((n) => `${dir}/${n}`).sort();
  assert.deepEqual(attScreens, [ATT_ADD, ATT_DETAIL, ATT_LIST].sort(), '添付の画面を足したら、許可リスト・EXPECTED_RUNS・この一覧へ足す');
  for (const p of attScreens) assert.ok(ATTACHMENT_ALLOW_PATHS.includes(p), `${p}: 許可リストの対象`);
  assert.deepEqual([...ATTACHMENT_ALLOW_PATHS].sort(), [...attScreens, ATT_IMAGE_HOOK, ATT_FILE_HOOK, ATT_OPEN_HOOK, ATT_SHARE_HOOK, 'src/hooks/attachment-file-uri.ts', 'src/hooks/use-stack-when-wrapped.ts', 'src/components/proplus/attachment-entry.tsx'].sort());
  for (const p of ATTACHMENT_ALLOW_PATHS) {
    assert.ok(Object.hasOwn(SEARCH_IMPORT_ALLOW, p), `${p}: 許可リストにある`);
    assert.deepEqual(allowListViolations(codeOf(p), p), [], p);
    const code = codeOf(p);
    assert.equal(/\bconsole\b/.test(code), false, `${p}: 添付の中身・URL・名前をログへ出さない`);
    assert.equal(/[぀-ヿ㐀-鿿＀-￯]/.test(code), false, `${p}: 日本語を直書きしない`);
  }
  for (const p of ['src/lib/proplus/attachments-screen-core.ts', 'src/lib/proplus/attachments-ops-core.ts']) {
    assert.equal(/\bconsole\b/.test(codeOf(p)), false, `${p}: ログを出さない`);
  }
  // 添付の画面・hook は、DB・通信・共有・クリップボードに触れない（許可リストに無い）
  for (const line of [
    "import { useSQLiteContext } from 'expo-sqlite';\n",
    "import * as Sharing from 'expo-sharing';\n",
    "import * as WebBrowser from 'expo-web-browser';\n",
    "import { setStringAsync } from 'expo-clipboard';\n",
    "import { useTrips } from '@/hooks/use-trips';\n",
    "import * as FS from 'expo-file-system';\n",
    "import * as DP from 'expo-document-picker';\n",
  ]) {
    for (const p of ATTACHMENT_ALLOW_PATHS) assert.ok(allowListViolations(line + codeOf(p), p).some((v) => v.rule === 'import'), `${p}: ${line.trim()}`);
  }
  // 画面に Linking を書かない（URL は hook が開く）・画像の場所は hook が組む
  for (const p of attScreens) assert.equal(/\bLinking\b|expo-image-picker|expo-file-system/.test(codeOf(p)), false, `${p}: 画面は外のアプリ・ファイルに触れない`);
  assert.ok(codeOf(ATT_OPEN_HOOK).includes('Linking.canOpenURL(u)') && codeOf(ATT_OPEN_HOOK).includes('Linking.openURL(u)'), '既存の URL を開く所と同じ canOpenURL → openURL');
});

test('単位3：予定・場所の編集の画面・hook は import の許可リストと外へ出る識別子の規則に載り、ログを出さない・日本語を直書きしない・外のアプリへ直接出ない', () => {
  // 期待の変更の理由（PP-09-B）：地図のリンクを開く hook と、公式の貼り付けボタンの部品を足した（同じ規則を当てる）
  assert.deepEqual([...EDIT_ALLOW_PATHS].sort(), [
    'src/app/proplus/event-edit.tsx', 'src/app/proplus/place-edit.tsx', 'src/components/proplus/map-link-paste-button.tsx',
    // H-X50：入力がある時に戻る確認の hook
    'src/hooks/use-discard-guard.ts', 'src/hooks/use-event-calendar.ts', 'src/hooks/use-open-map-link.ts', 'src/hooks/use-place-location.ts',
  ]);
  for (const p of EDIT_ALLOW_PATHS) {
    assert.ok(Object.hasOwn(SEARCH_IMPORT_ALLOW, p), `${p}: 許可リストにある`);
    assert.deepEqual(allowListViolations(codeOf(p), p), [], p);
    const code = codeOf(p);
    assert.equal(/\bconsole\b/.test(code), false, `${p}: 予定・場所の中身（名前・座標・メモ）をログへ出さない`);
    assert.equal(/[぀-ヿ㐀-鿿＀-￯]/.test(code), false, `${p}: 日本語を直書きしない`);
  }
  for (const p of ['src/lib/proplus/events-screen-core.ts', 'src/lib/proplus/events-ops-core.ts', 'src/lib/proplus/places-screen-core.ts', 'src/lib/proplus/places-ops-core.ts', 'src/lib/proplus/edit-screen-common-core.ts']) {
    assert.equal(/\bconsole\b/.test(codeOf(p)), false, `${p}: ログを出さない`);
    assert.equal(/\basync\b|\bawait\b/.test(codeOf(p)), false, `${p}: 判断の関数は同期（非同期は hook に閉じる）`);
  }
  // 画面は、DB・通信・共有・クリップボード・端末のファイルに触れない（許可リストに無い）
  for (const line of [
    "import { useSQLiteContext } from 'expo-sqlite';\n",
    "import * as Sharing from 'expo-sharing';\n",
    "import * as WebBrowser from 'expo-web-browser';\n",
    "import { setStringAsync } from 'expo-clipboard';\n",
    "import { useTrips } from '@/hooks/use-trips';\n",
    "import * as FS from 'expo-file-system';\n",
  ]) {
    for (const p of EDIT_ALLOW_PATHS) assert.ok(allowListViolations(line + codeOf(p), p).some((v) => v.rule === 'import'), `${p}: ${line.trim()}`);
  }
  // 画面は外のアプリ・端末の機能へ直接出ない（2つの hook が出る）。画面が `device-services` から取り出すのは時間帯を読む関数だけ
  for (const p of ['src/app/proplus/event-edit.tsx', 'src/app/proplus/place-edit.tsx']) assert.equal(/\bLinking\b|expo-location|expo-calendar|getCurrentLocation|addToDeviceCalendar|openExternalUrl/.test(codeOf(p)), false, `${p}: 画面は外のアプリ・端末の機能に触れない`);
  assert.deepEqual(importedBindings(codeOf('src/app/proplus/event-edit.tsx')).filter((b) => b.module === '@/lib/proplus/device-services').flatMap((b) => b.names), ['deviceTimeZone']);
});

test('W-17：画像は保存の前に 1 回だけ小さくする（選ぶ時は quality: 1・編集なし・1枚・画像だけ）。写真の許可を求めない（requestMediaLibraryPermissionsAsync を呼ばない）', () => {
  const code = codeOf(ATT_IMAGE_HOOK);
  assert.match(code, /mediaTypes: \['images'\], allowsMultipleSelection: false, allowsEditing: false, quality: 1/);
  // 部品は hook から直接読まない（無い環境で落ちないように、`image-shrink-bridge` を通す）
  assert.equal(/requestMediaLibraryPermissionsAsync|expo-image-manipulator|expo-document-picker/.test(code), false);
  // PP-07 のカメラ：小さくできる時は 1、できない時は 0.8。撮る前に許可を聞き、撮る道は `pickFromCamera` の 1 つ
  assert.match(code, /return \{ mediaTypes: \['images'\], quality: imageShrinkBridge\(\) === null \? 0\.8 : 1, allowsEditing: false \};/);
  assert.equal(code.split('launchCameraAsync(').length - 1, 1);
  assert.match(code, /pickFromCamera\(\{\s*request: \(\) => requestCameraPermissionsAsync\(\),\s*launch: \(\) => launchCameraAsync\(cameraOptions\(\)\),/);
  assert.match(code, /runImageAdd\(\{ pick, add: addAttachmentFile, shrink, settled \}, req, t\)/);
  assert.ok(FROZEN_HOOK_PATHS.includes(ATT_FILE_HOOK) && FROZEN_HOOK_PATHS.includes(ATT_SHARE_HOOK) && FROZEN_HOOK_PATHS.includes(ATT_IMAGE_HOOK) && FROZEN_HOOK_PATHS.includes(ATT_OPEN_HOOK) && FROZEN_HOOK_PATHS.includes('src/hooks/attachment-file-uri.ts'), '新しい hook は本文を固定する');
  assert.deepEqual(Object.keys(FROZEN_HOOK_BODIES).sort(), [...FROZEN_HOOK_PATHS].sort());
});

/** [名前, 画面, 入れ替え元, 入れ替え先, 止まる規則] */
const ATT_MUTATIONS = [
  ['A1 追加の保存の入口の確かめを外す', ATT_ADD, 'function save() {\n    if (!controls.saveEnabled) return;', 'function save() {', ['saveGuard']],
  // H-X25 5-B（B2a）：状態の決めの引数に `openedGate` が入ったので、入れ替え元の文字を `openedGate` まで含めて直した（意味は同じ：追加の旅行に使用中の旅行を渡す書き換えは止まる）
  ['A2 追加の旅行に使用中の旅行を渡す', ATT_ADD, 'tripId: openedTripId, openedGate: opened.gate, attachmentId: null', 'tripId: activeTripId, openedGate: opened.gate, attachmentId: null', ['tripPin']],
  ['A3 追加を保存した後に画面を離れる動きを足す', ATT_ADD, 'flow.run(buildSaveUrlOp({ tripId, owner, draft }), { leaveOnSuccess: true, requireTripId: tripId });', 'flow.run(buildSaveUrlOp({ tripId, owner, draft }), { leaveOnSuccess: true, requireTripId: tripId });\n    router.back();', ['handlerRouter']],
  ['A4 削除の結果を読む', ATT_DETAIL, "{ text: t('common.delete'), style: 'destructive', onPress: () => flow.run(", "{ text: t('common.delete'), style: 'destructive', onPress: () => flow.run(", []],
  ['A5 詳細で access を比べる', ATT_DETAIL, 'const detail = buildAttachmentDetail(', "const ok = access === 'full';\n  const detail = buildAttachmentDetail(", ['access']],
  ['A6 削除に離れる動きを渡す', ATT_DETAIL, '{ leaveOnSuccess: true, intent: \'delete\' }', '{ leaveOnSuccess: true, intent: \'delete\', onLeave: () => undefined }', ['runArg', 'handlers']],
  ['A7 詳細で store の apply を取り出す', ATT_DETAIL, 'const { data, loadStatus, deleteIncomplete, saveUnknown } = useProPlusData();', 'const { data, apply, loadStatus, deleteIncomplete, saveUnknown } = useProPlusData();', ['dataHook', 'apply']],
  ['A8 一覧が下書きを持つ', ATT_LIST, "const tapGate = useRef(createTapGate(Date.now));", "const tapGate = useRef(createTapGate(Date.now));\n  const [d, setDraft] = useRef('');", ['draft']],
  ['A9 追加の画面で await する', ATT_ADD, 'function pick() {', 'async function pick() {\n    await Promise.resolve();', ['result']],
  ['A10 追加の画面で展開する', ATT_ADD, 'imageAdd.add({ tripId, owner, title: draft.title });', 'imageAdd.add({ ...{ tripId }, owner, title: draft.title });', ['spread']],
  // H-X25 5-B（B2a）：添付の追加・詳細は持ち方②（経路の引数を読む形）。メモの追加の書き換え（R1〜R12）と同じ穴を、添付の2画面にも入れる
  ['A11 追加の旅行を使用中の旅行にする（保存先）', ATT_ADD, 'const openedTripId = settledPin.tripId;', 'const openedTripId = activeTripId;', ['tripPin']],
  ['A12 追加：固定の作り直しを書かない', ATT_ADD, 'if (settledPin !== pin) setPin(settledPin);', '', ['tripPin']],
  ['A13 追加：固定を今の経路の引数に合わせない', ATT_ADD, 'const settledPin = settleOpenedPin(pin, activeTripId, route);', 'const settledPin = pin;', ['tripPin']],
  ['A14 追加：経路の引数を読まない（常に none）', ATT_ADD, 'const route = parseRouteTripId(tripParam);', 'const route = ROUTE_TRIP_NONE;', ['tripPin']],
  ['A15 追加：フォームの key から経路の引数の鍵を外す', ATT_ADD, "key={`${mode ?? 'image'}:${attachmentOwnerKey(state.owner)}:${settledPin.key}`}", "key={mode ?? 'image'}", ['tripPin']],
  ['A16 追加：URL の追加の戻り先から経路の旅行を外す', ATT_ADD, "const flow = useApplyFlow({ fallback: { pathname: '/proplus/attachments', params: ownerFallbackParams(route, ownerRoute) } });", "const flow = useApplyFlow({ fallback: '/proplus/attachments' });", ['tripPin']],
  ['A17 追加：画像の追加の戻り先から経路の旅行を外す（画像で追加した後に使用中の旅行の一覧へ移る）', ATT_ADD, "const imageAdd = useAttachmentImageAdd({ fallback: { pathname: '/proplus/attachments', params: ownerFallbackParams(route, ownerRoute) } });", "const imageAdd = useAttachmentImageAdd({ fallback: '/proplus/attachments' });", ['tripPin']],
  ['A18 追加：画像の追加の戻り先の経路の旅行を使用中の旅行にする', ATT_ADD, "const imageAdd = useAttachmentImageAdd({ fallback: { pathname: '/proplus/attachments', params: ownerFallbackParams(route, ownerRoute) } });", "const imageAdd = useAttachmentImageAdd({ fallback: { pathname: '/proplus/attachments', params: { tripId: String(activeTripId) } } });", ['tripPin']],
  ['A19 追加：フォームへ渡す旅行を使用中の旅行にする', ATT_ADD, 'tripId={state.tripId}', 'tripId={activeTripId}', ['tripPin']],
  ['A20 詳細：削除の戻り先から経路の旅行を外す', ATT_DETAIL, "const flow = useApplyFlow({ fallback: { pathname: '/proplus/attachments', params: routeTripParams(route) } });", "const flow = useApplyFlow({ fallback: '/proplus/attachments' });", ['tripPin']],
  ['A21 詳細：削除の戻り先の経路の旅行を使用中の旅行にする', ATT_DETAIL, "const flow = useApplyFlow({ fallback: { pathname: '/proplus/attachments', params: routeTripParams(route) } });", "const flow = useApplyFlow({ fallback: { pathname: '/proplus/attachments', params: { tripId: String(activeTripId) } } });", ['tripPin']],
  ['A22 詳細：経路の引数を読まない（常に none）', ATT_DETAIL, 'const route = parseRouteTripId(tripParam);', 'const route = ROUTE_TRIP_NONE;', ['tripPin']],
  ['A23 詳細：部品の key から経路の引数の鍵を外す', ATT_DETAIL, 'key={`${state.attachment.id}:${settledPin.key}`}', 'key={state.attachment.id}', ['tripPin']],
  ['A24 詳細：固定を今の経路の引数に合わせない', ATT_DETAIL, 'const settledPin = settleOpenedPin(pin, activeTripId, route);', 'const settledPin = pin;', ['tripPin']],
  // PP-07：持ち主つきの添付（別の物・旅行の添付へ付く書き換え）
  ['A33 追加：ファイルの追加の戻り先が経路の旅行を持たない', ATT_ADD, "const documentAdd = useAttachmentDocumentAdd({ fallback: { pathname: '/proplus/attachments', params: ownerFallbackParams(route, ownerRoute) } });", "const documentAdd = useAttachmentDocumentAdd({ fallback: '/proplus/attachments' });", ['tripPin']],
  ['A34 追加：ファイルの追加の持ち主を作った値にする', ATT_ADD, 'documentAdd.add({ tripId, owner, title: draft.title }, picked', 'documentAdd.add({ tripId, owner: Object.assign({}, owner), title: draft.title }, picked', ['attachOwner']],
  ['A31 追加：URL の追加の戻り先が持ち主を落とす', ATT_ADD, "const flow = useApplyFlow({ fallback: { pathname: '/proplus/attachments', params: ownerFallbackParams(route, ownerRoute) } });", "const flow = useApplyFlow({ fallback: { pathname: '/proplus/attachments', params: routeTripParams(route) } });", ['tripPin']],
  ['A32 追加：画像の追加の戻り先が持ち主を落とす', ATT_ADD, "useAttachmentImageAdd({ fallback: { pathname: '/proplus/attachments', params: ownerFallbackParams(route, ownerRoute) } });", "useAttachmentImageAdd({ fallback: { pathname: '/proplus/attachments', params: routeTripParams(route) } });", ['tripPin']],
  ['A30 追加：状態の決めへ旅行の持ち主を直書き', ATT_ADD, 'deleting: flow.deleting, target,', "deleting: flow.deleting, target: { kind: 'trip' },", ['attachOwner']],
  ['A25 追加：持ち主の引数を読まない', ATT_ADD, 'const ownerRoute = parseRouteOwner(ownerParam);', 'const ownerRoute = parseRouteOwner(undefined);', ['attachOwner']],
  ['A26 追加：持ち主を旅行にすり替える', ATT_ADD, 'const target = resolveAttachmentTarget({ state: data, route, ownerRoute });', "const target = { kind: 'trip' };", ['attachOwner']],
  ['A27 追加：フォームへ旅行の持ち主を渡す', ATT_ADD, 'owner={state.owner}', "owner={{ type: 'trip' }}", ['attachOwner']],
  ['A28 追加：URL の保存の持ち主を旅行にする', ATT_ADD, 'buildSaveUrlOp({ tripId, owner, draft })', "buildSaveUrlOp({ tripId, owner: { type: 'trip' }, draft })", ['attachOwner']],
  ['A31 追加：フォームの中で旅行の持ち主を作る（二重引用符）', ATT_ADD, 'function AttachmentAddForm({ addMode, tripId, owner, banner, flow, imageAdd, editable, onTyped, documentAdd }: FormProps) {', 'function AttachmentAddForm({ addMode, tripId, banner, flow, imageAdd, editable, onTyped, documentAdd }: FormProps) { const owner = { type: "trip" } as const;', ['attachOwner']],
  ['A29 追加：画像の追加の持ち主を旅行にする', ATT_ADD, 'imageAdd.add({ tripId, owner, title: draft.title });', "imageAdd.add({ tripId, owner: { type: 'trip' }, title: draft.title });", ['attachOwner']],
];

test('W-17：添付の画面の規則は空振りしていない：誤った書き方を実際の画面へ入れると止まる（A1〜A24。A11〜A24 は H-X25 5-B の B2a で足した、経路の旅行の持ち方②・戻り先）', () => {
  for (const [name, p, from, to, rules] of ATT_MUTATIONS) {
    const real = codeOf(p);
    assert.deepEqual(proplusScreenViolations(real), [], `${p}: 今の画面は通る`);
    if (rules.length === 0) continue; // A4 は「今の書き方が通る」確認だけ（結果を読まない）
    assert.ok(real.includes(from), `${name}: 入れ替え元がある: ${from.slice(0, 50)}`);
    const got = [...new Set(proplusScreenViolations(real.replace(from, () => to)).map((v) => v.rule))];
    assert.ok(rules.every((r) => got.includes(r)), `${name}: 止まるはず ${rules.join(',')} / ${got.join(',')}`);
  }
});

// ─── H-X25 5-B：経路の引数 `tripId` で旅行を開く一覧の画面（listPin）と、読むだけの hook の許可リスト ─────────────

test('B1-S1 listPin：対象の一覧の画面（LIST_PIN_SCREENS）は実物で規則を守り、一般の規則（proplusScreenViolations）も通る。対象はメモ（B1）・リマインダー・添付・リスト（B3a）・予定・地図（B3b）の一覧', () => {
  // B3a で、リマインダー・添付・リストの一覧を足した。リストの一覧だけ、操作の出し分けの追加の規則（`listPinOptionsOf`）を当てる。
  // 期待の変更の理由（H-X25 5-B B3b）：予定・地図の画面を足した（`navScreen`：状態を決める関数・経路の引数の取り方・使用中の旅行を使ってよい所が一覧の4画面と少し違う）。
  // 予定・地図は一般の規則（`proplusScreenViolations`：「門の読み方」「保存の結果」などの形）を元々通らない（単位 8 より前の画面。変更前の HEAD の予定の画面も同じ違反を出す）ので、一般の規則は
  // 一覧の4画面にだけ当てる（予定・地図は単位 8 の `schedule-nav-screens.test.mjs`・`b3b-opened-trip-nav.test.mjs` が見る）
  assert.deepEqual([...LIST_PIN_SCREENS], [
    'src/app/proplus/notes.tsx', 'src/app/proplus/reminders.tsx', 'src/app/proplus/attachments.tsx', 'src/app/proplus/lists.tsx',
    'src/app/proplus/schedule.tsx', 'src/app/proplus/map.tsx',
  ]);
  for (const p of LIST_PIN_SCREENS) {
    assert.deepEqual(listPinViolations(codeOf(p), listPinOptionsOf(p)), [], p);
    if (listPinOptionsOf(p).navScreen === undefined) assert.deepEqual(proplusScreenViolations(codeOf(p)), [], `${p}: 一般の規則も通る`);
    assert.ok(Object.hasOwn(SEARCH_IMPORT_ALLOW, p) && OPENED_TRIP_ALLOW_PATHS.includes(p), `${p}: 許可リストにある`);
  }
});

test('B1-S2 listPin：誤った書き方を実際のメモの一覧へ入れる：規則が必ず止める（B1-L1〜L29）', () => {
  const NT = LIST_PIN_SCREENS[0];
  const cases = [
    // [名前, 入れ替え元, 先]
    ['L1 追加の画面へ tripId を渡さない（params を外す）', "router.push({ pathname: '/proplus/notes-edit', params: addParams })", "router.push({ pathname: '/proplus/notes-edit' })"],
    ['L2 追加の画面の行き先を文字列にする', "router.push({ pathname: '/proplus/notes-edit', params: addParams })", "router.push('/proplus/notes-edit')"],
    ['L3 追加の画面へ別の params を渡す', "router.push({ pathname: '/proplus/notes-edit', params: addParams })", "router.push({ pathname: '/proplus/notes-edit', params: { tripId: String(activeTripId) } })"],
    ['L4 追加の画面へ navigate で行き先を文字列にする', "router.push({ pathname: '/proplus/notes-edit', params: addParams })", "router.navigate('/proplus/notes-edit')"],
    ['L5 題名を使用中の旅行の名前にする', "t('proplus.notes.subtitle', { name: opened.name })", "t('proplus.notes.subtitle', { name: activeTrip.name })"],
    ['L6 題名を使用中の旅行の名前（?.）にする', "{opened.name !== null && <ThemedText style={pp.muted}>{t('proplus.notes.subtitle', { name: opened.name })}</ThemedText>}", "{activeTrip !== null && <ThemedText style={pp.muted}>{t('proplus.notes.subtitle', { name: activeTrip.name })}</ThemedText>}"],
    ['L7 案内を出さない（banner の行を消す）', "{banner !== null && <Notice>{t(banner.key, banner.params)}</Notice>}", ''],
    ['L8 案内の文を引数なしで出す（名前が入らない）', 't(banner.key, banner.params)', 't(banner.key)'],
    ['L9 状態へ渡す旅行を使用中の旅行にする', 'tripId: listTripId, openedGate: opened.gate', 'tripId: activeTripId, openedGate: opened.gate'],
    ['L10 状態へ渡す旅行を使用中の旅行の id（?.）にする', 'tripId: listTripId, openedGate: opened.gate', 'tripId: activeTrip?.id ?? null, openedGate: opened.gate'],
    ['L11 開いた旅行の読み込みの門を状態へ渡さない', 'tripId: listTripId, openedGate: opened.gate', 'tripId: listTripId'],
    ['L12 開いた旅行の読み込みの門を常に ready にする', 'tripId: listTripId, openedGate: opened.gate', "tripId: listTripId, openedGate: 'ready'"],
    ['L13 経路の引数を読まない（parseRouteTripId を外して none にする）', 'const route = parseRouteTripId(tripParam);', 'const route = ROUTE_TRIP_NONE;'],
    ['L14 経路の引数を2回読む', 'const route = parseRouteTripId(tripParam);', 'const route = parseRouteTripId(tripParam) ?? parseRouteTripId(tripParam);'],
    ['L15 経路の引数を別の読み方にする（Number）', 'const route = parseRouteTripId(tripParam);', 'const route = { kind: \'id\' as const, id: Number(tripParam) };'],
    ['L16 一覧の旅行を使用中の旅行にする', 'const listTripId = screenTripId(route, activeTripId);', 'const listTripId = activeTripId;'],
    ['L17 一覧の旅行を経路の旅行だけにする（引数なしで使用中の旅行へ戻らない）', 'const listTripId = screenTripId(route, activeTripId);', "const listTripId = route.kind === 'id' ? route.id : null;"],
    ['L18 旅行の行を読まない（hook を外す）', 'const loadedTrip = useOpenedTrip(route);', "const loadedTrip = { status: 'idle' as const, trip: null };"],
    ['L19 見え方の決めへ route を渡さない', 'openedTripView({ route, activeTrip, loaded: loadedTrip })', 'openedTripView({ route: ROUTE_TRIP_NONE, activeTrip, loaded: loadedTrip })'],
    ['L20 見つからない旅行の案内を出さない', "<Notice tone=\"danger\">{t('proplus.openedTrip.notFound')}</Notice>", ''],
    ['L21 追加の引数を作る道具をすり替える', 'const addParams = routeTripParams(route);', "const addParams = { tripId: String(activeTripId) };"],
    ['L22 経路の引数の受け取りを別の名前にする', 'const { tripId: tripParam } = useLocalSearchParams<{ tripId?: string | string[] }>();', 'const { tripId: tripParam } = { tripId: undefined as string | undefined };'],
    // 検品 小-3：push・navigate だけでなく、replace・dismissTo など追加の画面へ行く他の書き方も同じ形だけ許す
    ['L23 追加の画面へ replace で tripId を渡さない', "router.push({ pathname: '/proplus/notes-edit', params: addParams })", "router.replace({ pathname: '/proplus/notes-edit' })"],
    ['L24 追加の画面へ replace で行き先を文字列にする', "router.push({ pathname: '/proplus/notes-edit', params: addParams })", "router.replace('/proplus/notes-edit')"],
    ['L25 追加の画面へ dismissTo で行き先を文字列にする', "router.push({ pathname: '/proplus/notes-edit', params: addParams })", "router.dismissTo('/proplus/notes-edit')"],
    ['L26 追加の画面へ replace で別の params を渡す', "router.push({ pathname: '/proplus/notes-edit', params: addParams })", "router.replace({ pathname: '/proplus/notes-edit', params: { tripId: String(activeTripId) } })"],
    ['L27 router を括弧の添字で呼ぶ（呼び出しの形の確かめをすり抜ける）', "router.push({ pathname: '/proplus/notes-edit', params: addParams })", "router['push']('/proplus/notes-edit')"],
    ['L28 router.push を呼ばずに別名へ渡す（引数の確かめをすり抜ける）', "router.push({ pathname: '/proplus/notes-edit', params: addParams })", "(0, router.push)('/proplus/notes-edit')"],
    ['L29 router を型の変換越しに呼ぶ', "router.push({ pathname: '/proplus/notes-edit', params: addParams })", "(router as { push: (h: string) => void }).push('/proplus/notes-edit')"],
  ];
  for (const [name, from, to] of cases) {
    const code = mutate(NT, from, to);
    assert.ok(listPinViolations(code).length > 0, `${name}: listPin が止める`);
  }
  assert.ok(cases.length >= 29);
  // 項目を開く params は `{ id }` だけ許す（形を変えると止まる）
  assert.ok(listPinViolations(mutate(NT, "params: { id } })", "params: { id: String(id) } })")).length > 0, '項目を開く params の形');
});

test('listPin：`scheduleTripSpan` へ使用中の旅行を渡してよいのは、予定とリストの一覧だけ', () => {
  const p = 'src/app/proplus/notes.tsx';
  const at = 'const opened = openedTripView({ route, activeTrip, loaded: loadedTrip });';
  const code = codeOf(p);
  assert.ok(code.includes(at));
  const span = code.replace(at, `${at}\n  const span = scheduleTripSpan({ route, activeTrip, loaded: loadedTrip });`);
  // 止まる理由は使用中の旅行を渡した所だけ（緩めた規則が全部の一覧へ広がれば、違反が無くなって落ちる）
  const found = listPinViolations(span, listPinOptionsOf(p));
  assert.equal(found.length, 1, JSON.stringify(found));
  assert.ok(found[0].text.includes('activeTrip'), found[0].text);
});

test('B1-S3 listPin：規則の個別の例（良い例の土台に1か所ずつ違反を入れる）', () => {
  const GOOD = [
    "const { tripId: tripParam } = useLocalSearchParams<{ tripId?: string | string[] }>();",
    'const activeTrip = useTripStore((s) => s.activeTrip);',
    'const activeTripId = activeTrip?.id ?? null;',
    'const route = parseRouteTripId(tripParam);',
    'const listTripId = screenTripId(route, activeTripId);',
    'const loadedTrip = useOpenedTrip(route);',
    'const opened = openedTripView({ route, activeTrip, loaded: loadedTrip });',
    'const addParams = routeTripParams(route);',
    "const screen = resolveNotesScreen({ access, tripId: listTripId, openedGate: opened.gate });",
    "if (screen.kind === 'tripNotFound') return <Notice>{t('proplus.openedTrip.notFound')}</Notice>;",
    'const banner = openedTripBannerMessage(opened.banner);',
    '<Notice>{t(banner.key, banner.params)}</Notice>',
    "const a = () => router.push({ pathname: '/proplus/notes-edit', params: addParams });",
    "const b = (id: string) => router.push({ pathname: '/proplus/notes-edit', params: { id } });",
  ].join('\n');
  const ok = (code) => assert.deepEqual(listPinViolations(code), [], code);
  const bad = (code, why) => assert.ok(listPinViolations(code).length > 0, why);
  ok(GOOD);
  // import の行は規則の対象にしない（import の中の activeTrip などの語で誤って止めない）
  ok(`import { useTripStore as activeTrip } from 'x';\n${GOOD}`);
  bad(GOOD.replace('screenTripId(route, activeTripId)', 'screenTripId(route, activeTrip?.id ?? null)'), '一覧の旅行の決めへ別の式');
  bad(`${GOOD}\nconst name = activeTrip.name;`, '使用中の旅行を他の所で使う（名前）');
  bad(`${GOOD}\nconst id2 = activeTripId;`, '使用中の旅行の id を他の所で使う');
  bad(`${GOOD}\nconst r2 = resolveListsScreen({ access, tripId: activeTripId, openedGate: opened.gate });`, '2つ目の状態の決めが使用中の旅行を使う');
  bad(`${GOOD}\nconst r2 = resolveListsScreen({ access, tripId: listTripId });`, '2つ目の状態の決めに門が無い');
  bad(`${GOOD}\nconst r3 = parseRouteTripId(tripParam);`, '経路の引数を2回読む');
  bad(GOOD.replace("params: addParams", "params: { tripId: '1' }"), '追加の画面の引数を直書き');
  bad(GOOD.replace('const addParams = routeTripParams(route);\n', ''), 'addParams が無い');
  bad(GOOD.replace("if (screen.kind === 'tripNotFound') return <Notice>{t('proplus.openedTrip.notFound')}</Notice>;\n", ''), '見つからない旅行を出さない');
  bad(GOOD.replace('const banner = openedTripBannerMessage(opened.banner);\n', ''), '案内の取り方が無い');
  bad(GOOD.replace("useLocalSearchParams<{ tripId?: string | string[] }>()", "{ tripId: undefined }"), '引数を経路から読まない');
  bad(`${GOOD}\nrouter.navigate({ pathname: '/proplus/notes-edit' });`, 'navigate の引数なしの追加');
  // 小-3：他の移動の呼び出し（replace・dismissTo・prefetch・setParams）も同じ形だけ。形の合う呼び出しは通す
  for (const nav of ['replace', 'dismissTo', 'prefetch', 'setParams']) {
    bad(`${GOOD}\nrouter.${nav}({ pathname: '/proplus/notes-edit' });`, `${nav} の引数なしの追加`);
    bad(`${GOOD}\nrouter.${nav}('/proplus/notes-edit');`, `${nav} の文字列の行き先`);
    ok(`${GOOD}\nrouter.${nav}({ pathname: '/proplus/notes-edit', params: addParams });`);
    ok(`${GOOD}\nrouter.${nav}({ pathname: '/proplus/notes-edit', params: { id } });`);
  }
  // `router` を呼び出し以外の形で使う（別名・分割代入・添字・型の変換）
  bad(`${GOOD}\nconst go = router;`, 'router の別名');
  bad(`${GOOD}\nconst { push } = router;`, 'router の分割代入');
  bad(`${GOOD}\nconst p = router.push;`, 'router.push を呼ばずに取り出す');
  bad(`${GOOD}\nrouter['replace']('/proplus/notes-edit');`, '添字で呼ぶ');
  // 戻る系は行き先を持たないので許す
  ok(`${GOOD}\nrouter.back();\nconst can = router.canGoBack();`);
  bad(`${GOOD}\nrouter.push(\`/proplus/notes-edit\`);`, 'テンプレート文字列の行き先');
});

test('B1-S4 許可リスト（H-X25 5-B）：経路で旅行を開く画面・読むだけの hook は import の許可リストと外へ出る識別子の規則に載り、危険な import を止める', () => {
  // B2a で、リマインダー・リストの編集と添付の追加・詳細（経路の引数で追加先の旅行を開く画面）を足した。B2b で、予定・場所の編集を足した。
  // B3a で、リマインダー・添付・リストの一覧と、リストを写す画面を足した（これで、経路の引数で旅行を開く画面は、メモの一覧と同じ形で並ぶ）。B3b で、予定・地図の画面を足した
  assert.deepEqual([...OPENED_TRIP_ALLOW_PATHS].sort(), [
    'src/app/proplus/attachments-add.tsx',
    'src/app/proplus/attachments-detail.tsx',
    'src/app/proplus/attachments.tsx',
    'src/app/proplus/event-edit.tsx',
    // PP-09-B：貼り付けて追加（経路の引数で追加先の旅行を開く画面）
    'src/app/proplus/import.tsx',
    'src/app/proplus/lists-copy.tsx',
    'src/app/proplus/lists-edit.tsx',
    'src/app/proplus/lists.tsx',
    'src/app/proplus/map.tsx',
    'src/app/proplus/notes-edit.tsx',
    'src/app/proplus/notes.tsx',
    'src/app/proplus/place-edit.tsx',
    'src/app/proplus/reminders-edit.tsx',
    'src/app/proplus/reminders.tsx',
    'src/app/proplus/schedule.tsx',
    'src/hooks/use-opened-trip.native.ts',
    'src/hooks/use-opened-trip.ts',
  ]);
  for (const p of OPENED_TRIP_ALLOW_PATHS) {
    assert.ok(Object.hasOwn(SEARCH_IMPORT_ALLOW, p), `${p}: 許可リストにある`);
    assert.deepEqual(allowListViolations(codeOf(p), p), [], p);
    const code = codeOf(p);
    assert.equal(/\bconsole\b/.test(code), false, `${p}: ログを出さない（メモ・旅行の名前をログへ出さない）`);
    assert.equal(/[぀-ヿ㐀-鿿＀-￯]/.test(code), false, `${p}: 日本語を直書きしない`);
  }
  // hook が取り出せるのは、旅行を1件読む getTripById と、核の関数だけ。書く関数・store・設定・useTrips・旅行の全件の読み取りは許可リストに無い
  const ATTACKS = [
    "import { setActiveTrip } from '@/stores/trip-store';\n",
    "import { useTripStore } from '@/stores/trip-store';\n",
    "import { useTrips } from '@/hooks/use-trips';\n",
    "import { useSettingsStore } from '@/stores/settings-store';\n",
    "import { getAllTrips } from '@/db/queries/trips';\n",
    "import { archiveTrip, updateTrip } from '@/db/queries/trips';\n",
    "import * as Sharing from 'expo-sharing';\n",
    "import * as WebBrowser from 'expo-web-browser';\n",
    "import { setStringAsync } from 'expo-clipboard';\n",
    "import * as FS from 'expo-file-system';\n",
    // 検品 小-3：追加の画面へ行く router 以外の道（Link・Redirect・useRouter・useNavigation）。listPin は router の呼び出しだけを見るので、ここで止める
    "import { Link } from 'expo-router';\n",
    "import { Redirect } from 'expo-router';\n",
    "import { useRouter } from 'expo-router';\n",
    "import { useNavigation } from 'expo-router';\n",
    "import { useNavigation } from '@react-navigation/native';\n",
  ];
  for (const p of OPENED_TRIP_ALLOW_PATHS) {
    for (const line of ATTACKS) {
      // 2つの画面は `useTripStore`（使用中の旅行を読む）を正規に取り出すので、同じ import の足しは攻撃にならない（`setActiveTrip` の方は止まる）
      if (p.startsWith('src/app/proplus/') && line.includes('{ useTripStore }')) continue;
      assert.ok(allowListViolations(line + codeOf(p), p).some((v) => v.rule === 'import'), `${p}: ${line.trim()}`);
    }
  }
  // 取り出す名前を足す書き換えも止まる（getTripById の隣へ書く関数）
  const native = 'src/hooks/use-opened-trip.native.ts';
  assert.ok(allowListViolations(codeOf(native).replace("import { getTripById } from '@/db/queries/trips';", "import { getTripById, archiveTrip } from '@/db/queries/trips';"), native).some((v) => v.rule === 'import'), 'getTripById の隣に書く関数');
  for (const p of OPENED_TRIP_ALLOW_PATHS.filter((x) => x.startsWith('src/app/proplus/'))) {
    assert.ok(allowListViolations(codeOf(p).replace("from 'react-native'", "from 'react-native'").replace(/import \{ ([^}]*)\} from 'react-native';/, (m, a) => `import { ${a.trimEnd()}, Linking } from 'react-native';`), p).some((v) => v.rule === 'import'), `${p}: react-native から Linking を取り出せない`);
  }
  // 外へ出る識別子（fetch など）を持ち込む書き換えも止まる
  for (const p of OPENED_TRIP_ALLOW_PATHS) assert.ok(allowListViolations(`${codeOf(p)}\nfetch('https://example.com');`, p).length > 0, `${p}: fetch を持ち込めない`);
});
