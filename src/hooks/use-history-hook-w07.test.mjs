/**
 * W-07 2回目の検品の後の確認（新中-A・新小-A・新小-C）：hook（`use-history.ts`）の `addEntry` の結線を、**本物のソースの全文を実行して**確かめる。
 * 道具は `tools/test-helpers/hook-slice-w07.mjs`（TypeScript で JS にして、偽の React〈描画をまたいで値を引き継ぐ〉と偽の expo-sqlite・購入・store で動かす）。
 * 式を試験の中に写さない。DB は版 7・版 8 の node:sqlite の本物。
 *
 * 確かめるもの
 *   ① 構文木：`savingRef` の宣言が `useRef(false)` で1つ・`addEntry` が async でなく、中に宣言・代入が無い（同じ名前の隠し・引数の取り替えが無い）
 *   ② 実行：無料の上限が hook を通して効く（Pro は止まらない）・描画をまたぐ直列化（同じ `savingRef`）・保存の後の再読み込み・金額と出所がそのまま届く
 *   ③ 「印を戻す → 再読み込み」の順（再読み込みの間は次の保存を受け付ける）
 *   ④ 結果が呼び手へ届くまでの段数が `4f64935`・`1d50ebd` と同じ（旅行なし 1 段・busy 1 段・保存の後 4 段）
 *
 * 確かめない範囲：React として描画しない（`useEffect` は動かさない・`useCallback` は同じ関数を返す）。実機の expo-sqlite は使わない。
 */
import { deepEqual, equal, notEqual, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

globalThis.__DEV__ = false;
register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { openExpoSqliteCompat } = await import('../../tools/store-assets/engine/fixtures/expo-sqlite-node.mjs');
const { migrateDatabase } = await import('../db/schema.ts');
const T = await import('../db/queries/trips.ts');
const { FREE_LIMITS } = await import('../config/limits.ts');
const { loadUseHistory } = await import('../../tools/test-helpers/hook-slice-w07.mjs');
const ts = (await import('typescript')).default;

const HOOK_SRC = readFileSync(new URL('./use-history.ts', import.meta.url), 'utf8');
const AUTO = { source: 'auto', date: '2026-12-02', provider: 'frankfurter', fetchedAt: '2026-12-03T06:10:00.000Z' };
const MANUAL = { source: 'manual', date: null, provider: null, fetchedAt: null };
// addEntry の引数：currency, foreignAmount, jpyAmount, rateUsed, memo, imageUri, isPurchased, category, expectedHome, provenance
const ARGS = (over = {}) => ['USD', 12.5, 1875.25, 150.02, 'メモ', 'file:///a.jpg', true, 'food', 'JPY', over.provenance ?? MANUAL];

async function setup({ v8 = false, isPro = false, rows = 0, noTrip = false, source = null } = {}) {
  const db = openExpoSqliteCompat(':memory:');
  await migrateDatabase(db, v8 ? { allowV8: true } : undefined);
  const id = await T.insertTrip(db, { name: 't', budget_jpy: 0, base_currency: 'USD', target_currency: 'JPY', manual_rate: 150 });
  for (let i = 0; i < rows; i++) await db.runAsync("INSERT INTO conversion_history (currency, foreign_amount, jpy_amount, rate_used, trip_id) VALUES ('USD', 1, 150, 150, ?)", id);
  const activeTrip = noTrip ? null : await T.getTripById(db, id);
  const h = await loadUseHistory({ db, isPro, activeTrip, source });
  return { db, h, tripId: id };
}
const saved = async (db) => (await db.getAllAsync('SELECT * FROM conversion_history ORDER BY id')).map((r) => ({ ...r }));

/* ───────────── ① 構文木 ───────────── */

const sf = ts.createSourceFile('use-history.ts', HOOK_SRC, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
const printer = ts.createPrinter({ removeComments: true });
const norm = (s) => s.replace(/\s+/g, ' ').trim();
const find = (pred, root = sf) => {
  const out = [];
  const visit = (n) => { if (pred(n)) out.push(n); ts.forEachChild(n, visit); };
  visit(root);
  return out;
};
const addEntryFn = find((n) => ts.isFunctionDeclaration(n) && n.name?.text === 'addEntry')[0];
const ASSIGN = new Set([
  ts.SyntaxKind.EqualsToken, ts.SyntaxKind.PlusEqualsToken, ts.SyntaxKind.MinusEqualsToken, ts.SyntaxKind.AsteriskEqualsToken,
  ts.SyntaxKind.SlashEqualsToken, ts.SyntaxKind.BarBarEqualsToken, ts.SyntaxKind.AmpersandAmpersandEqualsToken, ts.SyntaxKind.QuestionQuestionEqualsToken,
]);
function boundNames(name, out) {
  if (ts.isIdentifier(name)) out.push(name.text);
  else for (const e of name.elements) if (!ts.isOmittedExpression(e)) boundNames(e.name, out);
}

test('① 構文木：savingRef の宣言は useRef(false) の1つだけで、参照は addEntry の「saving: savingRef」の1か所。印を毎回作り直す書き方・同じ名前の別の宣言が無い', () => {
  const decls = find((n) => ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.name.text === 'savingRef');
  equal(decls.length, 1);
  equal(norm(decls[0].initializer.getText(sf)), 'useRef(false)');
  // 宣言は useHistory の本文の直下（描画ごとに hook の並びで引き継がれる場所）
  ok(ts.isVariableStatement(decls[0].parent.parent) && ts.isBlock(decls[0].parent.parent.parent) && ts.isFunctionDeclaration(decls[0].parent.parent.parent.parent));
  equal(decls[0].parent.parent.parent.parent.name.text, 'useHistory');
  const uses = find((n) => ts.isIdentifier(n) && n.text === 'savingRef');
  equal(uses.length, 2, '宣言と saving: savingRef の2つだけ');
  // useRef の呼び出しは1つ（印の宣言だけ）
  equal(find((n) => ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'useRef').length, 1);
});

test('① 構文木：addEntry は async でなく（結果の届く段数を増やさない）、本文は saveHistoryEntry を return する1文だけ。中に宣言・代入・隠しが無い', () => {
  ok(addEntryFn);
  equal(!!addEntryFn.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword), false, 'async でない');
  deepEqual(addEntryFn.parameters.map((p) => p.name.text), ['currency', 'foreignAmount', 'jpyAmount', 'rateUsed', 'memo', 'imageUri', 'isPurchased', 'category', 'expectedHome', 'provenance']);
  equal(addEntryFn.body.statements.length, 1);
  const [stmt] = addEntryFn.body.statements;
  ok(ts.isReturnStatement(stmt) && ts.isCallExpression(stmt.expression) && stmt.expression.expression.getText(sf) === 'saveHistoryEntry');
  // 宣言：引数以外に本文の中で束縛される名前は、入れ子の関数の引数 count・trip だけ（canSaveEntry・reloadAfterWrite・savingRef・isPro・db・引数を隠さない）
  const bound = [];
  find((n) => ts.isVariableDeclaration(n) || ts.isParameter(n) || ts.isFunctionDeclaration(n) || ts.isCatchClause(n), addEntryFn.body).forEach((n) => {
    if (ts.isVariableDeclaration(n) || ts.isParameter(n)) boundNames(n.name, bound);
    else if (ts.isFunctionDeclaration(n) && n.name) bound.push(n.name.text);
    else if (ts.isCatchClause(n) && n.variableDeclaration) boundNames(n.variableDeclaration.name, bound);
  });
  deepEqual(bound.sort(), ['count', 'trip']);
  // 代入・増減：本文の中に1つも無い（引数の取り替え・provenance = undefined を止める）
  const assigns = find(
    (n) => (ts.isBinaryExpression(n) && ASSIGN.has(n.operatorToken.kind))
      || ((ts.isPrefixUnaryExpression(n) || ts.isPostfixUnaryExpression(n)) && (n.operator === ts.SyntaxKind.PlusPlusToken || n.operator === ts.SyntaxKind.MinusMinusToken))
      || ts.isDeleteExpression(n),
    addEntryFn.body,
  );
  deepEqual(assigns.map((n) => n.getText(sf)), []);
  // 渡す依存と値（引数の名前をそのまま。取り違え・欠けを止める）
  const [deps, trip, input] = stmt.expression.arguments;
  equal(trip.getText(sf), 'activeTrip');
  equal(norm(printer.printNode(ts.EmitHint.Unspecified, input, sf)), '{ currency, foreignAmount, jpyAmount, rateUsed, memo, imageUri, isPurchased, category, expectedHome, provenance }');
  deepEqual(deps.properties.map((p) => p.getText(sf).replace(/\s+/g, ' ')), [
    'db',
    'canSave: (count) => canSaveEntry(isPro, count)',
    'saving: savingRef',
    'setActiveTrip: (trip) => useTripStore.getState().setActiveTrip(trip)',
    'reloadAfterWrite',
  ]);
});

/* ───────────── ② 実行：本物の addEntry の文を動かす ───────────── */

test('② 無料の上限が hook を通して効く：上限の件数では blocked・記録は増えず・再読み込みも store の更新もしない。上限の1つ手前までは保存できる。Pro は止まらない', async () => {
  const limit = FREE_LIMITS.saves;
  const a = await setup({ rows: limit - 1 });
  deepEqual(await a.h.render().addEntry(...ARGS()), { blocked: false });
  equal((await saved(a.db)).length, limit);
  const calls0 = a.h.ctx.setterCalls;
  deepEqual(await a.h.render().addEntry(...ARGS()), { blocked: true });
  equal((await saved(a.db)).length, limit, '11 件目は増えない');
  equal(a.h.ctx.setterCalls, calls0, '止めた時は再読み込みをしない');
  equal(a.h.refs[0].current, false, '印は戻る');
  const pro = await setup({ rows: limit, isPro: true });
  deepEqual(await pro.h.render().addEntry(...ARGS()), { blocked: false });
  equal((await saved(pro.db)).length, limit + 1);
});

test('② 保存された行：金額・レート・通貨・メモ・画像・購入・分類がそのまま入る（取り違えない）。版 8 は出所の4列まで届く。保存の後の再読み込みで hook の history・件数に反映される', async () => {
  for (const [prov, want] of [
    [AUTO, ['auto', '2026-12-02', 'frankfurter', AUTO.fetchedAt]],
    [MANUAL, ['manual', null, null, null]],
  ]) {
    const { db, h, tripId } = await setup({ v8: true, isPro: true });
    deepEqual(await h.render().addEntry(...ARGS({ provenance: prov })), { blocked: false });
    const [row] = await saved(db);
    deepEqual(
      [row.currency, row.foreign_amount, row.jpy_amount, row.rate_used, row.trip_id, row.memo, row.image_uri, row.is_purchased, row.category],
      ['USD', 12.5, 1875.25, 150.02, tripId, 'メモ', 'file:///a.jpg', 1, 'food'],
    );
    deepEqual([row.rate_source, row.rate_date, row.rate_provider, row.rate_fetched_at], want);
    // 再読み込み：再描画した hook が新しい記録・件数を返す
    const view = h.render();
    equal(view.history.length, 1);
    equal(view.history[0].id, row.id);
    equal(view.totalCount, 1);
  }
  const v7 = await setup({ isPro: true });
  await v7.h.render().addEntry(...ARGS());
  const [row7] = await saved(v7.db);
  deepEqual([row7.foreign_amount, row7.jpy_amount, row7.rate_used], [12.5, 1875.25, 150.02]);
  equal('rate_source' in row7, false);
});

test('② 描画をまたぐ直列化：再描画しても同じ savingRef が使われる（1回目の実行中に再描画した hook からの2回目は busy）。同じ描画の2回目も busy。終われば保存できる', async () => {
  const { db, h } = await setup({ v8: true, isPro: true });
  const first = h.render();
  const p1 = first.addEntry(...ARGS());
  const second = h.render(); // 再描画（実行中）
  const r2 = await second.addEntry(...ARGS());
  deepEqual(r2, { blocked: false, busy: true });
  const r3 = await first.addEntry(...ARGS());
  deepEqual(r3, { blocked: false, busy: true }, '同じ描画の2回目も busy');
  deepEqual(await p1, { blocked: false });
  equal((await saved(db)).length, 1, '1件だけ');
  equal(h.refs.length, 1);
  equal(h.refs[0].current, false);
  deepEqual(await h.render().addEntry(...ARGS()), { blocked: false });
  equal((await saved(db)).length, 2);
});

test('② 旅行が無ければ何も書かず DB にも触れない。実行中（印が立っている）なら busy で DB に触れない', async () => {
  const none = await setup({ noTrip: true, isPro: true });
  const log = [];
  for (const name of ['runAsync', 'getFirstAsync', 'getAllAsync']) { const o = none.db[name].bind(none.db); none.db[name] = (...a) => { log.push(name); return o(...a); }; }
  deepEqual(await none.h.render().addEntry(...ARGS()), { blocked: false });
  deepEqual(log, []);
  const busy = await setup({ isPro: true });
  const view = busy.h.render();
  busy.h.refs[0].current = true;
  const log2 = [];
  const o = busy.db.getFirstAsync.bind(busy.db);
  busy.db.getFirstAsync = (...a) => { log2.push(a[0]); return o(...a); };
  deepEqual(await view.addEntry(...ARGS()), { blocked: false, busy: true });
  deepEqual(log2, []);
  equal(busy.h.refs[0].current, true, '他の保存の印を戻さない');
});

test('② 基準通貨が変わっていた時：画面の値が違えば保存せず、store を読み直した行へ更新し、例外を投げる（hook を通して）', async () => {
  const { db, h } = await setup({ isPro: true });
  const view = h.render();
  await db.runAsync("UPDATE trips SET target_currency = 'EUR'");
  await view.addEntry(...ARGS()).then(() => { throw new Error('should reject'); }, (e) => equal(e.name, 'TripHomeCurrencyChangedError'));
  equal((await saved(db)).length, 0);
  deepEqual(h.ctx.storeSets.map((t) => t.target_currency), ['EUR']);
  equal(h.refs[0].current, false);
});

test('② 画面が換算に使った基準通貨（expectedHome）が hook を通って届く：使用中の旅行・DB と違えば止まり、同じなら通る。渡さなければ使用中の旅行と比べる', async () => {
  const { db, h } = await setup({ isPro: true });
  const view = h.render();
  const rejectsChanged = (p) => p.then(() => { throw new Error('should reject'); }, (e) => equal(e.reason, 'changed'));
  // 画面の値（KRW）が DB（JPY）と違う：使用中の旅行は JPY でも止まる（expectedHome を落とすと保存されてしまう）
  await rejectsChanged(view.addEntry(...ARGS().map((v, i) => (i === 8 ? 'KRW' : v))));
  equal((await saved(db)).length, 0);
  // 渡さない（undefined）：使用中の旅行（JPY）と DB（JPY）が同じなので保存できる
  deepEqual(await view.addEntry(...ARGS().map((v, i) => (i === 8 ? undefined : v))), { blocked: false });
  equal((await saved(db)).length, 1);
  // 画面の値が DB と同じ（EUR）でも、DB が EUR になっていて使用中の旅行が JPY のままなら、expectedHome=EUR で通る（画面が新しい基準通貨で計算した値）
  await db.runAsync("UPDATE trips SET target_currency = 'EUR'");
  deepEqual(await view.addEntry(...ARGS().map((v, i) => (i === 8 ? 'EUR' : v))), { blocked: false });
  equal((await saved(db)).length, 2);
  await rejectsChanged(view.addEntry(...ARGS().map((v, i) => (i === 8 ? undefined : v))));
});

/* ───────────── ③ 印を戻す → 再読み込み ───────────── */

test('③ 印を戻してから再読み込みする：再読み込みの SELECT が走る時点で savingRef は偽（再読み込みが終わるまで印を持つ変更を止める）。保存の例外・上限停止の後も印は偽', async () => {
  const { db, h } = await setup({ isPro: true });
  const view = h.render();
  const seen = [];
  let afterInsert = false;
  for (const name of ['runAsync', 'getFirstAsync', 'getAllAsync']) {
    const orig = db[name].bind(db);
    db[name] = (sql, ...rest) => {
      const s = String(sql);
      if (s.startsWith('INSERT INTO conversion_history')) afterInsert = true;
      else if (afterInsert && /^\s*SELECT/i.test(s)) seen.push(h.refs[0].current);
      return orig(sql, ...rest);
    };
  }
  deepEqual(await view.addEntry(...ARGS()), { blocked: false });
  ok(seen.length >= 3, `再読み込みの SELECT が走った（${seen.length} 回）`);
  deepEqual([...new Set(seen)], [false]);
  // 再読み込みの間に来た次の保存を受け付ける（busy にならない）
  const second = await setup({ isPro: true });
  const v2 = second.h.render();
  let nested = null;
  const o2 = second.db.getAllAsync.bind(second.db);
  let armed = false;
  second.db.runAsync = ((orig) => (sql, ...rest) => { if (String(sql).startsWith('INSERT INTO conversion_history')) armed = true; return orig(sql, ...rest); })(second.db.runAsync.bind(second.db));
  second.db.getAllAsync = (...a) => {
    if (armed && nested === null) { armed = false; nested = v2.addEntry(...ARGS()); }
    return o2(...a);
  };
  deepEqual(await v2.addEntry(...ARGS()), { blocked: false });
  deepEqual(await nested, { blocked: false }, '再読み込みの間の呼び出しは busy にならない');
  equal((await saved(second.db)).length, 2);
});

/* ───────────── ④ 結果が呼び手へ届くまでの段数 ───────────── */

async function ticksUntil(promise) {
  let n = 0;
  let done = false;
  promise.then(() => { done = true; }, () => { done = true; });
  while (!done && n < 1000) { await null; n += 1; }
  return n;
}

/** 旅行なし・busy・保存の後（再読み込みの最後の setState → 結果）の段数 */
async function measure(source, provenanceArg = true) {
  const args = provenanceArg ? ARGS() : ARGS().slice(0, 9);
  const none = await setup({ isPro: true, noTrip: true, source });
  const nTicks = await ticksUntil(none.h.render().addEntry(...args));
  const busy = await setup({ isPro: true, source });
  const view = busy.h.render();
  busy.h.refs[0].current = true;
  const bTicks = await ticksUntil(view.addEntry(...args));
  const after = await setup({ isPro: true, source });
  const api = after.h.render();
  const base = after.h.ctx.setterCalls;
  let n = 0;
  let third = -1;
  let finished = false;
  after.h.ctx.onSetter = (c) => { if (c === base + 3) third = n; };
  const p = api.addEntry(...args);
  p.then(() => { finished = true; });
  while (!finished && n < 5000) { await null; n += 1; }
  return { none: nTicks, busy: bTicks, after: n - third };
}

test('④ 結果の届く段数は 4f64935・1d50ebd と同じ（旅行なし 1・busy 1・保存の後 4）。addEntry が async だと増える（この測り方で検出できる）', async () => {
  deepEqual(await measure(null), { none: 1, busy: 1, after: 4 });
  // 測り方の確認：async にした版は段数が増える（旅行なし・busy は 3、保存の後は 5 になることを確かめてある）
  const slower = await measure(HOOK_SRC.replace('function addEntry(', 'async function addEntry('));
  ok(slower.none > 1 && slower.busy > 1 && slower.after > 4, JSON.stringify(slower));
  notEqual(JSON.stringify(slower), JSON.stringify({ none: 1, busy: 1, after: 4 }));
});
