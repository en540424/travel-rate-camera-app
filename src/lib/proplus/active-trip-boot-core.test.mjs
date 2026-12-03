/**
 * Pro+ の画面を直接開いた時の、使用中の旅行の読み込み（`active-trip-boot-core.ts`。独立検品の指摘 A・単位 G）を**実行して**確かめる。
 * 世界（store・DB の行・選択中の通貨）を模した入れ物を作り、起動の前後で「DB の行が変わらない」「旅行を入れる時は、その旅行の通貨も組で入る」
 * 「入れない時（既にある・使用中が無い・失敗・読む間に埋まった）は、選択中の通貨に一切触れない」「既に store にあれば触らない」
 * 「使用中の旅行が無ければ null のまま（先頭の旅行を勝手に選ばない）」「読み取りの失敗は握る」を見る。
 * さらに、タブ側の `useTrips` の初回の effect（`use-trips.native.ts` のソースから切り出して実行する）と、どちらの順で動いても、store の旅行と選択中の通貨が同じになる。
 */
import fs from 'node:fs';
import ts from 'typescript';
import assert from 'node:assert/strict';
import { test } from 'node:test';

import './proplus-v2-fixtures.mjs'; // `.ts` を読む登録

const B = await import('./active-trip-boot-core.ts');
const START_CURRENCY = 'KRW'; // あらかじめ入っている選択中の通貨（入れない時に変わらないことを見る）

const row = (id, over = {}) => ({ id, name: `旅${id}`, base_currency: 'USD', target_currency: 'JPY', manual_rate: 150, budget_jpy: 0, started_at: null, ended_at: null, is_active: 0, created_at: `2026-0${id}-01`, updated_at: '', archived_at: null, ...over });

/** 世界：store の `activeTrip`・DB の行（深く凍結＝書けば投げる）・選択中の通貨。道具は読む・store へ入れるだけ（通貨は旅行と同時にだけ入る。DB の書き込みの道具は渡せない） */
function world({ stored = null, rows = [], fail = null, hook = null } = {}) {
  const frozen = structuredClone(rows).map((r) => Object.freeze(r));
  const w = { stored, rows: Object.freeze(frozen), currency: START_CURRENCY, currencyWrites: 0, reads: 0, sets: 0, storedReads: 0 };
  w.tools = {
    getStored: () => { w.storedReads++; return w.stored; },
    readTrips: async () => {
      w.reads++;
      if (hook) hook(w);
      if (fail) throw fail;
      return w.rows;
    },
    setStored: (t, c) => { w.sets++; w.stored = t; w.currency = c; w.currencyWrites++; },
  };
  w.snapshot = () => JSON.stringify({ rows: w.rows });
  return w;
}

test('store が空・DB に使用中の旅行あり → store へ旅行と通貨が組で入る（読むだけ。DB の行は変わらない）。JPY・EUR・THB・USD の旅行で', async () => {
  for (const cur of ['JPY', 'EUR', 'THB', 'USD']) {
    const w = world({ rows: [row(1, { base_currency: 'KRW' }), row(2, { is_active: 1, base_currency: cur }), row(3, { is_active: 0, base_currency: 'GBP' })] });
    const before = w.snapshot();
    assert.equal(await B.bootActiveTrip(w.tools), 'set');
    assert.equal(w.stored.id, 2);
    assert.equal(w.currency, cur, `選択中の通貨は入れた旅行の通貨（${cur}）`);
    assert.deepEqual([w.reads, w.sets, w.currencyWrites], [1, 1, 1], '旅行と通貨は1回ずつ・組で');
    assert.equal(w.snapshot(), before, 'DB の行は boot の前後で同じ');
  }
  // 純粋な判断：入れるのは「見つけた旅行」とその旅行の通貨だけ
  const rows = [row(1, { base_currency: 'EUR' }), row(2, { is_active: 1, base_currency: 'THB' })];
  assert.deepEqual(B.planBoot(null, rows), { kind: 'set', trip: rows[1], currency: 'THB' });
  assert.deepEqual(B.planBoot(row(9), rows), { kind: 'skipped' });
  assert.deepEqual(B.planBoot(null, [row(1)]), { kind: 'none' });
  assert.deepEqual(B.planBoot(null, []), { kind: 'none' });
});

test('store に既にある → 読まず・触らない（タブが先に決めた後・利用者が切り替えた後）', async () => {
  const mine = row(9, { is_active: 0 });
  const w = world({ stored: mine, rows: [row(2, { is_active: 1 })] });
  assert.equal(await B.bootActiveTrip(w.tools), 'skipped');
  assert.equal(w.stored, mine, '上書きしない');
  assert.deepEqual([w.reads, w.sets], [0, 0], 'DB も読まない');
  assert.deepEqual([w.currency, w.currencyWrites], [START_CURRENCY, 0], '選択中の通貨に触れない');
});

test('読んでいる間に store が決まった → 上書きしない（タブの useTrips・利用者の切り替えが先に決めた）', async () => {
  const other = row(7);
  const w = world({ rows: [row(2, { is_active: 1 })], hook: (x) => { x.stored = other; } });
  assert.equal(await B.bootActiveTrip(w.tools), 'skipped');
  assert.equal(w.stored, other);
  assert.equal(w.sets, 0);
  assert.deepEqual([w.currency, w.currencyWrites], [START_CURRENCY, 0], '読む間に決まった時も、通貨に触れない（タブが決めた通貨を上書きしない）');
});

test('DB に使用中の旅行が無い → null のまま（勝手に選ばない。先頭の旅行・新しい旅行も選ばない）', async () => {
  const w = world({ rows: [row(1), row(2), row(3)] });
  const before = w.snapshot();
  assert.equal(await B.bootActiveTrip(w.tools), 'none');
  assert.equal(w.stored, null);
  assert.equal(w.sets, 0);
  assert.equal(w.snapshot(), before);
  assert.deepEqual([w.currency, w.currencyWrites], [START_CURRENCY, 0], '使用中の旅行が無い時に、USD などを入れない');
  assert.equal(B.bootStatusOf('none'), 'ready', '画面は「旅行がありません」を出す（読み込み中のままにしない）');
});

test('旅行が1件も無い → null のまま', async () => {
  const w = world({ rows: [] });
  assert.equal(await B.bootActiveTrip(w.tools), 'none');
  assert.equal(w.stored, null);
  assert.deepEqual([w.currency, w.currencyWrites], [START_CURRENCY, 0]);
});

test('アーカイブ済みの使用中の旅行は選ばない（is_active でも archived_at がある行）', async () => {
  const w = world({ rows: [row(3, { is_active: 1, archived_at: '2026-05-01' }), row(1)] });
  assert.equal(await B.bootActiveTrip(w.tools), 'none');
  assert.equal(w.stored, null);
  assert.equal(w.currencyWrites, 0);
  assert.equal(B.pickActiveTrip([row(4, { is_active: 1 }), row(5, { is_active: 1 })]).id, 4, '複数あれば一覧の順の最初');
});

test('読み取りの失敗は握る（投げない）→ failed。store は変わらない・読み込み中のままにしない', async () => {
  const w = world({ rows: [row(2, { is_active: 1 })], fail: new Error('db') });
  assert.equal(await B.bootActiveTrip(w.tools), 'failed');
  assert.equal(w.stored, null);
  assert.deepEqual([w.currency, w.currencyWrites], [START_CURRENCY, 0], '読めなかった時は通貨に触れない');
  assert.equal(B.bootStatusOf('failed'), 'failed');
  // 同期で投げる読み取り・store への書き込みの失敗も握る
  const sync = world({ rows: [row(2, { is_active: 1 })] });
  sync.tools.readTrips = () => { throw new Error('sync'); };
  assert.equal(await B.bootActiveTrip(sync.tools), 'failed');
  const setFail = world({ rows: [row(2, { is_active: 1 })] });
  setFail.tools.setStored = () => { throw new Error('store'); };
  assert.equal(await B.bootActiveTrip(setFail.tools), 'failed');
  assert.equal(setFail.currencyWrites, 0);
  const getFail = world({});
  getFail.tools.getStored = () => { throw new Error('get'); };
  assert.equal(await B.bootActiveTrip(getFail.tools), 'failed');
});

test('失敗の後にやり直すと、読めれば入る', async () => {
  const w = world({ rows: [row(2, { is_active: 1 })], fail: new Error('db') });
  assert.equal(await B.bootActiveTrip(w.tools), 'failed');
  const ok = world({ rows: w.rows });
  assert.equal(await B.bootActiveTrip(ok.tools), 'set');
});

test('状態：store に既にあれば最初から ready（タブから来た時に「読み込み中」を出さない）／無ければ loading', () => {
  assert.equal(B.initialBootStatus(row(1)), 'ready');
  assert.equal(B.initialBootStatus(null), 'loading');
  assert.deepEqual(['set', 'skipped', 'none', 'failed'].map(B.bootStatusOf), ['ready', 'ready', 'ready', 'failed']);
});

test('layout が描くもの：loading → 読み込み中／failed → 読めなかった／ready → 画面。「旅行がありません」とは別', () => {
  assert.deepEqual(['loading', 'failed', 'ready'].map(B.tripGateView), ['loading', 'failed', 'content']);
});

test('Web の旅行の読み取り：壊れた JSON・配列でない・オブジェクトでない行は捨てる。読むだけ', () => {
  const norm = (r) => row(Number(r.id), { is_active: r.is_active === 1 ? 1 : 0 });
  assert.deepEqual(B.parseWebTripRows(null, norm), []);
  assert.deepEqual(B.parseWebTripRows('', norm), []);
  assert.deepEqual(B.parseWebTripRows('{', norm), []);
  assert.deepEqual(B.parseWebTripRows('{"a":1}', norm), []);
  assert.deepEqual(B.parseWebTripRows('[1,"x",null,{"id":3,"is_active":1}]', norm).map((r) => [r.id, r.is_active]), [[3, 1]]);
});

test('道具が通貨の設定・DB の書き込みを持てない（型の形：読む・store へ入れるの3つだけ。通貨は旅行と同時に setStored の第2引数としてだけ渡る）', () => {
  const w = world({ rows: [row(2, { is_active: 1 })] });
  assert.deepEqual(Object.keys(w.tools).sort(), ['getStored', 'readTrips', 'setStored']);
  const src = B.bootActiveTrip.toString();
  assert.equal(/setSelectedCurrency|runAsync|execAsync/.test(src), false);
});

// ─── タブ側の useTrips の初回の effect との順（単位 G）──────────────────────────────────────

/** `use-trips.native.ts` の初回の effect（`loadTrips()` を呼ぶ最初の useEffect）の中身を、ソースから切り出して関数にする（式を写さない） */
function tabInitialEffect() {
  const text = fs.readFileSync(new URL('../../hooks/use-trips.native.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const sf = ts.createSourceFile('use-trips.native.ts', text, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
  let cb = null;
  const visit = (n) => {
    if (cb === null && ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'useEffect' && n.arguments[0].getText(sf).includes('loadTrips()')) cb = n.arguments[0].getText(sf);
    ts.forEachChild(n, visit);
  };
  visit(sf);
  assert.ok(cb !== null, '初回の effect が見つかる');
  const js = ts.transpileModule(`export const f = ${cb};`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText.replace('export const f =', 'const f =');
  return new Function('activeTrip', 'loadTrips', 'setActiveTrip', 'useSettingsStore', 'console', `${js}\nreturn f;`);
}

/** タブの初回の effect を、今の store の値（`activeTrip`）で走らせる（描画の時点の値を閉じ込める）。旅行の一覧は DB の行 */
async function runTabEffect(w, tabRows) {
  const make = tabInitialEffect();
  const effect = make(
    w.stored,
    async () => tabRows,
    (t) => { w.stored = t; },
    { getState: () => ({ setSelectedCurrency: (c) => { w.currency = c; w.currencyWrites++; } }) },
    { error: (e) => { throw e; } },
  );
  effect();
  await new Promise((resolve) => setImmediate(resolve));
}

test('順序：boot → タブ と タブ → boot のどちらでも、store の旅行と選択中の通貨は同じ（JPY・EUR・THB の旅行）', async () => {
  for (const cur of ['JPY', 'EUR', 'THB']) {
    const rows = [row(1, { base_currency: 'USD' }), row(2, { is_active: 1, base_currency: cur })];
    const a = world({ rows }); // boot → タブ
    assert.equal(await B.bootActiveTrip(a.tools), 'set');
    const stored = a.stored;
    await runTabEffect(a, rows);
    assert.equal(a.stored, stored, 'タブは boot が決めた旅行を変えない');
    const b = world({ rows }); // タブ → boot
    await runTabEffect(b, rows);
    assert.equal(await B.bootActiveTrip(b.tools), 'skipped', '先にタブが決めていれば boot は何もしない');
    assert.deepEqual([a.stored.id, a.currency], [2, cur]);
    assert.deepEqual([b.stored.id, b.currency], [2, cur]);
    assert.deepEqual([a.stored.id, a.currency], [b.stored.id, b.currency], 'どちらの順でも同じ');
    assert.equal(a.currency, a.stored.base_currency, '不変条件：使用中の旅行がある時、選択中の通貨はその旅行の通貨');
  }
});

test('順序：使用中の旅行が無い時、boot は何もせず（旅行も通貨も）、後からタブが先頭の旅行と通貨を組で決める（不変条件は保たれる）', async () => {
  const rows = [row(1, { base_currency: 'EUR' }), row(2, { base_currency: 'THB' })];
  const w = world({ rows });
  assert.equal(await B.bootActiveTrip(w.tools), 'none');
  assert.deepEqual([w.stored, w.currency, w.currencyWrites], [null, START_CURRENCY, 0]);
  await runTabEffect(w, rows);
  assert.deepEqual([w.stored.id, w.currency], [1, 'EUR']);
  assert.equal(w.currency, w.stored.base_currency);
});

test('タブの初回の effect の切り出しが本物：旅行と通貨を組で入れる式で、activeTrip があれば何もしない', async () => {
  const rows = [row(5, { is_active: 1, base_currency: 'JPY' })];
  const w = world({ stored: row(9, { base_currency: 'GBP' }), rows });
  await runTabEffect(w, rows);
  assert.deepEqual([w.stored.id, w.currency, w.currencyWrites], [9, START_CURRENCY, 0], 'activeTrip があれば何もしない');
  const empty = world({ rows });
  await runTabEffect(empty, rows);
  assert.deepEqual([empty.stored.id, empty.currency, empty.currencyWrites], [5, 'JPY', 1]);
});
