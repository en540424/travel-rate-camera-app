/**
 * Pro+ の画面（操作の流れ `useApplyFlow` を使う画面の全部）への、静的な一般の規則（W-14 の再確認の指摘 B1〜B13・W-15）。
 * `proplusScreenViolations`（`proplus-static-sources.mjs`）を **対象の全部へ同じに当てる**。画面ごとの文字列の固定ではなく、
 * 「余計な書き方が無い」を見る。規則が空振りしていないことを、誤った書き方を実際のソースへ**メモリ上で**入れて確かめる（B1〜B13）。
 *
 * 限界（過信しない）：文字の形を見る検査で、意味は見ない。ここで止めるのは「結果を読む・離れる動きを渡す・門を通らない・権限を比べる・データを作り直す・
 * 下書きを直接変える・操作の入力を作り直す・保存の入口を足す」という**書き方**。型で止まるもの（`run` が `void`・`ApplyFlowOptions` の欄）は `tsc` が止める。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { flowRunCount, flowScreenPaths, proplusScreenViolations, readSource, stripComments } from './proplus-static-sources.mjs';

const EXPECTED_RUNS = {
  'src/app/proplus/notes.tsx': 2,
  'src/app/proplus/notes-edit.tsx': 2,
  'src/app/proplus/lists.tsx': 2,
  'src/app/proplus/lists-edit.tsx': 2,
  'src/app/proplus/lists-copy.tsx': 1,
  'src/app/proplus/reminders.tsx': 1,
  'src/app/proplus/reminders-edit.tsx': 2,
};

const codeOf = (p) => stripComments(readSource(p));
const rulesOf = (code) => [...new Set(proplusScreenViolations(code).map((v) => v.rule))].sort();

test('対象の画面：notes*・lists*・use-apply-flow を使う画面の全部。1つも漏れない', () => {
  const paths = flowScreenPaths();
  assert.deepEqual(paths, Object.keys(EXPECTED_RUNS).sort(), '画面を足したら、EXPECTED_RUNS（`flow.run(` の数）にも足す');
  // use-apply-flow・notes-/lists- の core を import する画面は、必ず対象に入っている
  const dir = 'src/app/proplus';
  for (const name of fs.readdirSync(dir)) {
    if (!name.endsWith('.tsx')) continue;
    const raw = readSource(`${dir}/${name}`);
    if (/@\/hooks\/use-apply-flow/.test(raw)) assert.ok(paths.includes(`${dir}/${name}`), `${name} が対象に入っていない`);
  }
});

test('全画面：誤った書き方が1つも無い（access・store・apply・data・結果・離れる動き・展開・操作の入力・下書き・保存の入口）', () => {
  for (const p of flowScreenPaths()) assert.deepEqual(proplusScreenViolations(codeOf(p)), [], p);
});

test('`flow.run(` を呼ぶ所の数を画面ごとに固定する（入口を足すとここが落ちる＝B10）', () => {
  for (const [p, n] of Object.entries(EXPECTED_RUNS)) assert.equal(flowRunCount(codeOf(p)), n, p);
});

test('画面は flow を `useApplyFlow` からだけ得る。`apply` の結果を読む道具（旅行の読み込み・遷移）は hook の中', () => {
  for (const p of flowScreenPaths()) {
    const code = codeOf(p);
    assert.ok(/useApplyFlow\(/.test(code) || /flow: ApplyFlow/.test(code), `${p}: flow の出どころ`);
    assert.ok(!/useNavigation|router\.back|router\.replace/.test(code), `${p}: 離れる動きは flow が持つ（画面は戻る動きを書かない）`);
    assert.ok(!/\buseTrips\b|use-all-history/.test(code), `${p}: 旅行の読み込みは hook（use-trip-names・use-all-trip-names）の中`);
  }
});

test('hook：`run` は何も返さない（void）・オプションはデータだけ・戻る動きは hook が持つ', () => {
  const src = stripComments(readSource('src/hooks/use-apply-flow.ts'));
  assert.match(src, /\(op: ProPlusOp, opts: ApplyFlowOptions = \{\}\): void =>/, 'run の返りは void');
  const opts = /export type ApplyFlowOptions = \{([\s\S]*?)\n\};/.exec(src);
  assert.ok(opts, 'ApplyFlowOptions がある');
  assert.deepEqual([...opts[1].matchAll(/^\s*(\w+)\??:/gm)].map((m) => m[1]).sort(), ['intent', 'leaveOnSuccess', 'requireTripId'], '渡せるのはデータだけ（関数を渡す欄が無い）');
  assert.ok(!/=>\s*void|\(\)\s*=>/.test(opts[1]), 'オプションに関数の型が無い');
  assert.match(src, /apply = useProPlusStore\(\(s\) => s\.apply\)/, 'store の apply は hook の中だけ');
  assert.match(src, /useFocusEffect/, '前面に来た時の後始末は hook が useFocusEffect で呼ぶ');
  assert.match(src, /deferral\.current\.resume\(\{/, '前面でない間に成功した操作は、前面に来た時に戻る');
  assert.match(src, /precheck: tripId === null \? undefined : async \(\) => \(await loadTrips\(\)\)\.some\(\(trip\) => trip\.id === tripId\)/, '保存の前に、書く旅行がまだあるかを今ある読み方（loadTrips）で確かめる');
  assert.match(src, /gate: gate\.current,\s*deferral: deferral\.current,/);
  assert.match(src, /isFocused: \(\) => navigation\.isFocused\(\)/);
  assert.match(src, /unavailableError/);
  assert.equal(/\.runAsync|execAsync|INSERT|UPDATE |DELETE /.test(src), false, '旅行の確かめは読むだけ（DB へ書かない）');
});

// ─── 規則が空振りしていない：誤った書き方を実際の画面へ入れて、止まることを確かめる（B1〜B13） ─────────────

const NOTES = 'src/app/proplus/notes.tsx';
const NOTES_EDIT = 'src/app/proplus/notes-edit.tsx';
const LISTS = 'src/app/proplus/lists.tsx';
const LISTS_EDIT = 'src/app/proplus/lists-edit.tsx';
const LISTS_COPY = 'src/app/proplus/lists-copy.tsx';
const REMINDERS = 'src/app/proplus/reminders.tsx';
const REMINDERS_EDIT = 'src/app/proplus/reminders-edit.tsx';
const KIND = { [NOTES]: 'メモ', [NOTES_EDIT]: 'メモ', [LISTS]: 'リスト', [LISTS_EDIT]: 'リスト', [REMINDERS]: 'リマインダー', [REMINDERS_EDIT]: 'リマインダー' };

function mutate(p, from, to) {
  const code = codeOf(p);
  assert.ok(code.includes(from), `${p}: 入れ替え元がある: ${from.slice(0, 50)}`);
  return code.replace(from, () => to);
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
  [NOTES_EDIT]: 'const set = (patch: Partial<NoteDraft>) => setDraft((d) => applyDraftPatch(d, patch, controls.fieldsEditable));',
  [LISTS_EDIT]: 'const set = (patch: Partial<ListDraft>) => setDraft((d) => applyListDraftPatch(d, patch, controls.fieldsEditable));',
  [REMINDERS_EDIT]: 'const set = (patch: Partial<ReminderDraft>) => setDraft((d) => applyReminderDraftPatch(d, patch, controls.fieldsEditable));',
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
  return rows;
}

test('誤った書き方を実際の画面（メモ・リスト・リマインダー）へ入れる：規則が必ず止める（B1〜B13）', () => {
  let n = 0;
  for (const [name, p, from, to, want] of table()) {
    const got = rulesOf(mutate(p, from, to));
    n++;
    for (const w of want) assert.ok(got.includes(w), `${name}: 規則 ${w} が止めるはず（実際：${got.join(',') || 'なし'}）`);
  }
  assert.ok(n >= 54, `入れた書き換えの数：${n}`);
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
});
