/**
 * W-18：記録のメモの検索 `searchHistoryMemo`（`history-search.ts`）。本物の `migrateDatabase`（版 7 の DB）と node:sqlite の上で実行する。
 *   - `%`・`_`・`\` が LIKE のワイルドカード・逃がし文字として働かない（`%` だけ・`50%`・`a_b`・`\`・`%_\`）
 *   - NFKC（全角英数・合成済みと分解の濁点・`㌔` のような互換文字・半角カナ・分解したアクセント）と大文字小文字。ひらがなとカタカナは同一視しない
 *   - SELECT だけ（文字列の固定・実行の前後で全部の表の全行が同じ・版 7 のままで版 8 の列を使わない）
 *   - 件数の上限（`limit`・`hasMore`）と、読む件数の上限（`scanCapped`）
 *   - 正しさの性質：ランダムなメモと語で、結果が「正規化した部分一致」の総当たりと同じ（上限の内側と、上限の近く）
 *   - 独立検品 F：上限に達した時の並び（②で読んだ一番古い行より古い①の行を捨てる）・ちょうど上限は注意なし（上限 + 1 件まで読んで判定）・
 *     同じ秒の記録は id の大きい方が先・語末のシグマと `İ`（正規化の癖）・①②の分け方が狭くならない（上限の近くで、種類ごとの文字が見つかる）
 */
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

globalThis.__DEV__ = false;
register('../../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { openExpoSqliteCompat } = await import('../../../tools/store-assets/engine/fixtures/expo-sqlite-node.mjs');
const { migrateDatabase } = await import('../schema.ts');
const S = await import('./history-search.ts');
const { normalizeForSearch, searchNeedle } = await import('../../lib/proplus/proplus-search-core.ts');

async function newDb() {
  const db = openExpoSqliteCompat(':memory:');
  await migrateDatabase(db);
  return db;
}

let tick = 0;
/** 記録を1件足す。created_at は呼ぶ順に新しくなる（同じ秒を作らない） */
function addRecord(db, memo, tripId = null) {
  const n = ++tick;
  const day = 1 + Math.floor(n / 86400);
  const sec = n % 86400;
  const created = `2026-01-${String(day).padStart(2, '0')} ${String(Math.floor(sec / 3600)).padStart(2, '0')}:${String(Math.floor((sec % 3600) / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
  const r = db._raw.prepare('INSERT INTO conversion_history (currency, foreign_amount, jpy_amount, rate_used, trip_id, created_at, memo) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run('USD', 1, 150, 150, tripId, created, memo);
  return Number(r.lastInsertRowid);
}

const DAKU = 'がたい';
const memos = async (db, q, limit) => (await S.searchHistoryMemo(db, q, limit)).rows.map((r) => r.memo);
const sorted = (a) => [...a].sort();

/** 版 7 の DB に、検索の試験用の記録を入れる */
async function seededDb() {
  const db = await newDb();
  for (const m of [
    '50% off', '500 yen', 'a_b', 'axb', 'back\\slash', '%_\\', 'ABC shop', 'plain text', '100%',
    'ＡＢＣ店', '㌔の重さ', 'か\u3099たい', 'ｶﾞｲﾄﾞ', 'ひらがな', 'ヒラガナ', 'カタカナ', 'Café au lait', 'CAFE\u0301 noir', 'cafe plain',
    'line1\nNeedle line2', 'ＦＵＬＬ　ＷＩＤＴＨ　ｓｐａｃｅ', '🍷 wine',
  ]) addRecord(db, m);
  addRecord(db, null);
  addRecord(db, '');
  return db;
}

test('版 7 の DB で動く：user_version は 7・使う列は版 7 にある列だけ（版 8 の列を使わない）', async () => {
  const db = await seededDb();
  assert.equal((await db.getFirstAsync('PRAGMA user_version')).user_version, 7);
  const cols = (await db.getAllAsync('PRAGMA table_info(conversion_history)')).map((c) => c.name);
  for (const sql of [S.HISTORY_MEMO_LIKE_SQL, S.HISTORY_MEMO_SCAN_SQL]) {
    const m = /^SELECT (.+?) FROM conversion_history /.exec(sql);
    assert.ok(m, sql);
    for (const c of m[1].split(',').map((x) => x.trim())) assert.ok(cols.includes(c), `列 ${c} は版 7 にある`);
    assert.equal(/\*/.test(m[1]), false, 'SELECT * にしない');
  }
  assert.deepEqual(sorted(cols), sorted(['id', 'currency', 'foreign_amount', 'jpy_amount', 'rate_used', 'trip_id', 'created_at', 'memo', 'is_purchased', 'purchased_at', 'updated_at', 'image_uri', 'entry_date', 'category']), '版 7 の列の全部');
  const r = await S.searchHistoryMemo(db, 'plain');
  assert.deepEqual(r.rows.map((x) => x.memo), ['cafe plain', 'plain text']);
  assert.deepEqual(Object.keys(r.rows[0]).sort(), ['created_at', 'entry_date', 'id', 'memo', 'trip_id']);
});

test('%・_・\\ はワイルドカード・逃がし文字として働かない（%だけ・50%・a_b・\\・%_\\ の組み合わせ）', async () => {
  const db = await seededDb();
  assert.deepEqual(sorted(await memos(db, '%')), sorted(['50% off', '%_\\', '100%']), '`%` だけ：全件に当たらず、`%` を含むメモだけ');
  assert.deepEqual(sorted(await memos(db, '50%')), ['50% off']);
  assert.deepEqual(sorted(await memos(db, '5%0')), [], '`%` は「0文字以上」ではない');
  assert.deepEqual(sorted(await memos(db, '_')), sorted(['a_b', '%_\\']), '`_` だけ：1文字に当たらず、`_` を含むメモだけ');
  assert.deepEqual(sorted(await memos(db, 'a_b')), ['a_b'], '`axb` に当たらない');
  assert.deepEqual(sorted(await memos(db, '\\')), sorted(['back\\slash', '%_\\']), '`\\` だけ');
  assert.deepEqual(sorted(await memos(db, '\\s')), ['back\\slash'], '`\\s` は逃がしの列ではなく2文字');
  assert.deepEqual(sorted(await memos(db, '%_\\')), ['%_\\'], '組み合わせ');
  assert.deepEqual(sorted(await memos(db, '_\\')), ['%_\\']);
  assert.deepEqual(sorted(await memos(db, '%\\')), [], '`%\\` の並びは無い');
  // 逃がしの関数と、SQL に渡す語
  assert.equal(S.escapeLike('%_\\'), '\\%\\_\\\\');
  assert.equal(S.escapeLike('plain'), 'plain');
});

test('SQL に渡す語は逃がし済み（ESCAPE 句つき）。逃がしを外すと、新しい `500…` が 50 件を埋めて古い `50%` が落ちる', async () => {
  const db = await newDb();
  addRecord(db, '50% old');
  for (let i = 0; i < 60; i++) addRecord(db, `500 yen ${i}`);
  const calls = [];
  const spy = { getAllAsync: async (sql, ...params) => { calls.push({ sql, params }); return db.getAllAsync(sql, ...params); } };
  const r = await S.searchHistoryMemo(spy, '50%', 50);
  assert.deepEqual(r.rows.map((x) => x.memo), ['50% old'], '逃がしが無いと `%50%%` が `500…` の行 51 件で埋まり、本物が落ちる');
  const like = calls.find((c) => c.sql === S.HISTORY_MEMO_LIKE_SQL);
  assert.ok(like, 'LIKE のクエリを使う');
  assert.match(S.HISTORY_MEMO_LIKE_SQL, /memo LIKE \? ESCAPE '\\'/);
  assert.deepEqual(like.params, ['%50\\%%', 51], '語は `%` を逃がし、件数は limit + 1');
  const spy2 = [];
  await S.searchHistoryMemo({ getAllAsync: async (sql, ...p) => { spy2.push(p); return []; } }, '%_\\', 10);
  assert.deepEqual(spy2[0], ['%\\%\\_\\\\%', 11]);
});

test('NFKC と大文字小文字：全角英数・合成済みと分解の濁点・互換文字・半角カナ・分解したアクセント。ひらがなとカタカナは同じにしない', async () => {
  const db = await seededDb();
  assert.deepEqual(sorted(await memos(db, 'abc')), sorted(['ABC shop', 'ＡＢＣ店']), '半角の語で全角のメモ・大文字のメモに当たる');
  assert.deepEqual(sorted(await memos(db, 'ＡＢＣ')), sorted(['ABC shop', 'ＡＢＣ店']), '全角の語');
  assert.deepEqual(sorted(await memos(db, 'AbC')), sorted(['ABC shop', 'ＡＢＣ店']), '大文字小文字');
  assert.deepEqual(sorted(await memos(db, 'キロ')), ['㌔の重さ'], '`㌔` は `キロ` に正規化される');
  assert.deepEqual(sorted(await memos(db, '㌔')), ['㌔の重さ']);
  assert.deepEqual(sorted(await memos(db, 'が')), sorted([DAKU, 'ひらがな']), '分解した濁点のメモに、合成済みの語で当たる（`ひらがな` の `が` にも当たる）');
  assert.deepEqual(sorted(await memos(db, 'がた')), [DAKU], '分解した濁点の語（正規化されて `がた`）');
  assert.deepEqual(sorted(await memos(db, 'がた')), [DAKU]);
  assert.deepEqual(sorted(await memos(db, 'ガイド')), ['ｶﾞｲﾄﾞ'], '半角カナのメモ');
  assert.deepEqual(sorted(await memos(db, 'ｶﾞｲﾄﾞ')), ['ｶﾞｲﾄﾞ']);
  const cafes = sorted(['Café au lait', 'CAFE\u0301 noir', 'cafe plain']);
  assert.deepEqual(sorted(await memos(db, 'café')), cafes, '合成済み・分解したアクセントと、記号なし');
  assert.deepEqual(sorted(await memos(db, 'cafe\u0301')), cafes, '分解した語');
  assert.deepEqual(sorted(await memos(db, 'cafe ')), cafes, '`cafe` は `café` にも当たる（H-X82 ④）');
  assert.deepEqual(sorted(await memos(db, 'ひらがな')), ['ひらがな'], 'ひらがなはカタカナに当たらない');
  assert.deepEqual(sorted(await memos(db, 'ヒラガナ')), ['ヒラガナ']);
  assert.deepEqual(sorted(await memos(db, 'full width space')), ['ＦＵＬＬ　ＷＩＤＴＨ　ｓｐａｃｅ'], '全角の空白');
  assert.deepEqual(sorted(await memos(db, 'needle')), ['line1\nNeedle line2'], '改行を含む ASCII のメモ');
  assert.deepEqual(sorted(await memos(db, '🍷')), ['🍷 wine']);
});

test('語が空・空白だけ（全角の空白を含む）：DB を1回も読まない・結果なし', async () => {
  let calls = 0;
  const spy = { getAllAsync: async () => { calls++; return []; } };
  for (const q of ['', ' ', '   ', '\u3000', ' \u3000 \t\n']) {
    assert.deepEqual(await S.searchHistoryMemo(spy, q), { rows: [], hasMore: false, scanCapped: false }, JSON.stringify(q));
  }
  assert.equal(calls, 0);
  assert.deepEqual(await S.searchHistoryMemo(spy, undefined), { rows: [], hasMore: false, scanCapped: false });
});

test('SELECT だけ：クエリは SELECT の2本・書き込みの語を持たない。実行の前後で、全部の表の全行・sqlite_master・user_version が同じ', async () => {
  for (const sql of [S.HISTORY_MEMO_LIKE_SQL, S.HISTORY_MEMO_SCAN_SQL]) {
    assert.match(sql, /^SELECT /);
    assert.equal(/\b(INSERT|UPDATE|DELETE|REPLACE|PRAGMA|CREATE|DROP|ALTER|ATTACH|VACUUM|BEGIN|COMMIT)\b/i.test(sql), false, sql);
  }
  const db = await seededDb();
  await db._raw.exec("INSERT INTO trips (name, base_currency, manual_rate, budget_jpy) VALUES ('t', 'USD', 150, 0)");
  const snapshot = async () => {
    const out = {};
    for (const t of (await db.getAllAsync("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name"))) {
      out[t.name] = await db.getAllAsync(`SELECT * FROM "${t.name}"`);
    }
    out.master = await db.getAllAsync('SELECT type, name, sql FROM sqlite_master ORDER BY name');
    out.version = await db.getFirstAsync('PRAGMA user_version');
    return JSON.stringify(out);
  };
  const before = await snapshot();
  const seen = [];
  const spy = { getAllAsync: async (sql, ...p) => { seen.push(sql); return db.getAllAsync(sql, ...p); } };
  for (const q of ['abc', '%', 'a_b', '\\', 'キロ', 'zzz-no-match', '', 'が']) await S.searchHistoryMemo(spy, q, 50);
  assert.ok(seen.length > 0);
  for (const sql of seen) assert.ok(sql === S.HISTORY_MEMO_LIKE_SQL || sql === S.HISTORY_MEMO_SCAN_SQL, `想定外の SQL: ${sql}`);
  assert.equal(await snapshot(), before, '検索の前後で DB の中身が同じ');
  // 渡す db は getAllAsync だけ（書き込みの関数を持たない形でも動く）
  assert.deepEqual(Object.keys(spy), ['getAllAsync']);
});

test('件数：limit 件まで・新しい順・limit + 1 件目があれば hasMore（件数は数えない）', async () => {
  const db = await newDb();
  for (let i = 0; i < 60; i++) addRecord(db, `item ${i}`);
  for (let i = 0; i < 50; i++) addRecord(db, `exactly ${i}`);
  const r = await S.searchHistoryMemo(db, 'ITEM');
  assert.equal(r.rows.length, 50);
  assert.equal(r.hasMore, true);
  assert.equal(r.rows[0].memo, 'item 59', '新しい順');
  assert.equal(r.rows[49].memo, 'item 10');
  const e = await S.searchHistoryMemo(db, 'exactly', 50);
  assert.equal(e.rows.length, 50);
  assert.equal(e.hasMore, false, 'ちょうど 50 件は「ほか」なし');
  const e49 = await S.searchHistoryMemo(db, 'exactly', 49);
  assert.deepEqual([e49.rows.length, e49.hasMore], [49, true]);
  assert.equal((await S.searchHistoryMemo(db, 'item', 5)).rows.length, 5);
  // 不正な limit は既定の 50・巨大な limit は上限
  for (const bad of [0, -3, 1.5, NaN, '9', undefined, null]) assert.equal((await S.searchHistoryMemo(db, 'item', bad)).rows.length, 50, String(bad));
  assert.equal(S.clampHistoryMemoLimit(10_000), S.HISTORY_MEMO_LIMIT_CEILING);
  assert.equal(S.HISTORY_MEMO_LIMIT_DEFAULT, 50);
  // ASCII のメモと ASCII の外のメモが混ざっても、新しい順で limit 件
  const db2 = await newDb();
  for (let i = 0; i < 4; i++) { addRecord(db2, `memo ${i} ascii`); addRecord(db2, `メモ ${i} memo`); }
  const m = await S.searchHistoryMemo(db2, 'memo', 5);
  assert.deepEqual(m.rows.map((x) => x.memo), ['メモ 3 memo', 'memo 3 ascii', 'メモ 2 memo', 'memo 2 ascii', 'メモ 1 memo']);
  assert.equal(m.hasMore, true);
});

test('読む件数の上限：ASCII の外の文字を含むメモは新しい順に HISTORY_MEMO_SCAN_MAX 件まで。上限に達したら scanCapped（落ちたことを黙らない）', async () => {
  assert.equal(S.HISTORY_MEMO_SCAN_MAX, 5000);
  const db = await newDb();
  const insert = db._raw.prepare('INSERT INTO conversion_history (currency, foreign_amount, jpy_amount, rate_used, created_at, memo) VALUES (?, ?, ?, ?, ?, ?)');
  db._raw.exec('BEGIN');
  insert.run('USD', 1, 1, 1, '2025-01-01 00:00:00', '古い目印メモ');
  for (let i = 0; i < S.HISTORY_MEMO_SCAN_MAX + 5; i++) insert.run('USD', 1, 1, 1, `2026-01-01 00:00:${String(i % 60).padStart(2, '0')}`, `日本語${i}`);
  db._raw.exec('COMMIT');
  const capped = await S.searchHistoryMemo(db, '目印');
  assert.deepEqual(capped.rows, [], '上限より古いメモは読まない');
  assert.equal(capped.scanCapped, true);
  const hit = await S.searchHistoryMemo(db, '日本語4999');
  assert.equal(hit.rows.length, 1);
  assert.equal(hit.scanCapped, true, '上限に達していれば、見つかっても scanCapped');
  // 上限より少なければ scanCapped は偽・古いメモも見つかる
  const small = await seededDb();
  const r = await S.searchHistoryMemo(small, 'キロ');
  assert.deepEqual([r.rows.length, r.scanCapped], [1, false]);
  // 上限に達した時：②で読んだ一番古い行より古い ASCII のメモは出さない（見ていない②の行の抜けを、古い ASCII の行で隠さない。独立検品 P2）
  const insertAscii = db._raw.prepare('INSERT INTO conversion_history (currency, foreign_amount, jpy_amount, rate_used, created_at, memo) VALUES (?, ?, ?, ?, ?, ?)');
  insertAscii.run('USD', 1, 1, 1, '2024-01-01 00:00:00', 'ancient ascii marker');
  insertAscii.run('USD', 1, 1, 1, '2026-06-01 00:00:00', 'recent ascii marker');
  assert.deepEqual((await S.searchHistoryMemo(db, 'ancient ascii')).rows.map((x) => x.memo), [], '読んだ範囲より古い ASCII は出さない');
  const recent = await S.searchHistoryMemo(db, 'recent ascii');
  assert.deepEqual(recent.rows.map((x) => x.memo), ['recent ascii marker'], '読んだ範囲の中（新しい）の ASCII は出す');
  assert.equal(recent.scanCapped, true);
  // 上限に達していなければ、古い ASCII も出る
  const notCapped = await newDb();
  addRecord(notCapped, 'ancient ascii marker');
  for (let i = 0; i < 10; i++) addRecord(notCapped, `日本語${i}`);
  assert.deepEqual((await S.searchHistoryMemo(notCapped, 'ancient ascii')).rows.map((x) => x.memo), ['ancient ascii marker']);
});

/** 記録をまとめて入れる（created_at は与えた値。memo の並びが新しい順の逆＝古い方から入れる） */
function bulkInsert(db, rows) {
  const insert = db._raw.prepare('INSERT INTO conversion_history (currency, foreign_amount, jpy_amount, rate_used, created_at, memo) VALUES (?, ?, ?, ?, ?, ?)');
  db._raw.exec('BEGIN');
  for (const [at, memo] of rows) insert.run('USD', 1, 1, 1, at, memo);
  db._raw.exec('COMMIT');
}
const stamp = (n) => { // n 番目（0 始まり）を、増えていく時刻にする（同じ秒を作らない）
  const d = new Date(Date.UTC(2026, 0, 1, 0, 0, 0) + n * 1000);
  return d.toISOString().slice(0, 19).replace('T', ' ');
};

test('F-P2：上限に達した時の並び：ASCII abc old ×30 → 全角 ＡＢＣ旧 ×100 → 一致しない日本語 5000 件 → abc new ×10。古い ASCII を、読んでいない全角の行を飛ばして出さない', async () => {
  const db = await newDb();
  const rows = [];
  let n = 0;
  for (let i = 0; i < 30; i++) rows.push([stamp(n++), `abc old ${i}`]);
  for (let i = 0; i < 100; i++) rows.push([stamp(n++), `ＡＢＣ旧${i}`]);
  for (let i = 0; i < 5000; i++) rows.push([stamp(n++), `日本語のメモ${i}`]);
  for (let i = 0; i < 10; i++) rows.push([stamp(n++), `abc new ${i}`]);
  bulkInsert(db, rows);
  const r = await S.searchHistoryMemo(db, 'abc', 200);
  assert.equal(r.scanCapped, true);
  assert.deepEqual(r.rows.map((x) => x.memo), Array.from({ length: 10 }, (_, i) => `abc new ${9 - i}`), '見た範囲の本当の新しい順の先頭だけ（古い ASCII も、読んでいない全角も出さない）');
  assert.equal(r.hasMore, false);
  // 抜けのある並びの否定：出した行より新しい、一致する行が DB に無い（見た範囲で）
  const all = db._raw.prepare('SELECT id, memo, created_at FROM conversion_history ORDER BY created_at DESC, id DESC').all();
  const oldestShown = r.rows[r.rows.length - 1];
  for (const x of all) {
    if (x.created_at > oldestShown.created_at && normalizeForSearch(x.memo).includes('abc')) assert.ok(r.rows.some((y) => y.id === x.id), `新しい一致の行が抜けていない: ${x.memo}`);
  }
});

test('F-P3：ちょうど上限（5000 件）は注意なし・5001 件は注意あり（②は上限 + 1 件まで読んで、上限より多く読めた時だけ上限に達したとする）', async () => {
  for (const [count, expected] of [[S.HISTORY_MEMO_SCAN_MAX - 1, false], [S.HISTORY_MEMO_SCAN_MAX, false], [S.HISTORY_MEMO_SCAN_MAX + 1, true]]) {
    const db = await newDb();
    const rows = [[stamp(0), 'ancient abc']];
    for (let i = 0; i < count; i++) rows.push([stamp(1 + i), `日本語${i}`]);
    bulkInsert(db, rows);
    const seen = [];
    const spy = { getAllAsync: async (sql, ...p) => { seen.push([sql, p]); return db.getAllAsync(sql, ...p); } };
    const r = await S.searchHistoryMemo(spy, 'abc');
    assert.equal(r.scanCapped, expected, `${count} 件`);
    assert.deepEqual(seen.find(([sql]) => sql === S.HISTORY_MEMO_SCAN_SQL)[1], [S.HISTORY_MEMO_SCAN_MAX + 1], '上限 + 1 件まで読む');
  }
  // 上限ちょうどなら、一番古い ASCII も出る（落ちていない）
  const db = await newDb();
  const rows = [[stamp(0), 'ancient abc']];
  for (let i = 0; i < S.HISTORY_MEMO_SCAN_MAX; i++) rows.push([stamp(1 + i), `日本語${i}`]);
  bulkInsert(db, rows);
  assert.deepEqual((await S.searchHistoryMemo(db, 'ancient')).rows.map((x) => x.memo), ['ancient abc']);
});

test('F-G：同じ秒の記録は id の大きい方が先（ASCII 同士・ASCII の外の文字を含む同士・混在）', async () => {
  const db = await newDb();
  const same = '2026-03-03 03:03:03';
  bulkInsert(db, [[same, 'tie a'], [same, 'tie ＢＢ'], [same, 'tie c'], [same, 'tie ｄｄ'], ['2026-03-03 03:03:04', 'tie newer'], ['2026-03-03 03:03:02', 'tie older']]);
  const r = await S.searchHistoryMemo(db, 'tie');
  assert.deepEqual(r.rows.map((x) => x.memo), ['tie newer', 'tie ｄｄ', 'tie c', 'tie ＢＢ', 'tie a', 'tie older']);
  const ids = r.rows.slice(1, 5).map((x) => x.id);
  assert.deepEqual(ids, [...ids].sort((a, b) => b - a), '同じ秒の中では id の降順');
  // 純粋関数でも同じ（SQL の並びに頼らない）
  const mk = (id, memo) => ({ id, memo, trip_id: null, created_at: same, entry_date: null });
  assert.deepEqual(S.selectHistoryMemoHits([mk(1, 'x'), mk(3, 'x'), mk(2, 'x')], 'x', 10, false).rows.map((x) => x.id), [3, 2, 1]);
  assert.equal(S.isOlderHistoryRow({ id: 1, created_at: same }, { id: 2, created_at: same }), true);
  assert.equal(S.isOlderHistoryRow({ id: 2, created_at: same }, { id: 1, created_at: same }), false);
  assert.equal(S.isOlderHistoryRow({ id: 9, created_at: '2026-01-01 00:00:00' }, { id: 1, created_at: same }), true);
  assert.equal(S.isOlderHistoryRow({ id: 1, created_at: same }, { id: 1, created_at: same }), false);
});

test('F-P4：正規化の癖：語末のシグマ（ΟΣ が ΟΣΑ に当たる）・İ（İSTANBUL が istanbul に当たる）。ß と SS・アクセントは同じ物（H-X82 ④）', async () => {
  const db = await newDb();
  for (const m of ['ΟΣΑ', 'ΟΣ', 'ος', 'İSTANBUL', 'istanbul trip', 'STRASSE', 'straße', 'Café', 'cafe']) addRecord(db, m);
  assert.deepEqual(sorted(await memos(db, 'ΟΣ')), sorted(['ΟΣΑ', 'ΟΣ', 'ος']), 'ΟΣ（語末のシグマで ος になる）が ΟΣΑ（語中の σ）に当たる');
  assert.deepEqual(sorted(await memos(db, 'ος')), sorted(['ΟΣΑ', 'ΟΣ', 'ος']), '語末の小文字の ς を打っても同じ');
  assert.deepEqual(sorted(await memos(db, 'οσα')), ['ΟΣΑ']);
  assert.deepEqual(sorted(await memos(db, 'istanbul')), sorted(['İSTANBUL', 'istanbul trip']), 'İ は i（結合ドットを外す）に当たる');
  assert.deepEqual(sorted(await memos(db, 'İSTANBUL')), sorted(['İSTANBUL', 'istanbul trip']), '語が İ でも同じ');
  // ß と SS・記号の有無は同じ物（H-X82 ④）
  assert.deepEqual(sorted(await memos(db, 'strasse')), sorted(['STRASSE', 'straße']));
  assert.deepEqual(sorted(await memos(db, 'straße')), sorted(['STRASSE', 'straße']));
  assert.deepEqual(sorted(await memos(db, 'cafe')), sorted(['cafe', 'Café']));
  assert.deepEqual(sorted(await memos(db, 'café')), sorted(['cafe', 'Café']));
  // 正規化の関数そのもの
  assert.equal(normalizeForSearch('ΟΣ'), normalizeForSearch('ΟΣΑ').slice(0, 2));
  assert.equal(normalizeForSearch('İ'), 'i');
  assert.equal(normalizeForSearch('Σ'), 'σ');
});

/** 種類ごとの「ASCII の外の文字を含むメモ」と、それに当たる語（正規化で当たる） */
const NON_ASCII_CATEGORIES = [
  ['全角の英数', 'ＡＢＣ店', 'abc'], ['アクセント（合成済み）', 'CAFÉ noir', 'café'], ['アクセント（分解）', 'CAFE\u0301 noir', 'café'], ['半角カナ', 'ｶﾞｲﾄﾞ', 'ガイド'],
  ['互換文字', '㌔の重さ', 'キロ'], ['絵文字', '🍷 wine', 'wine'], ['改行', 'line1\nneedle', 'needle'], ['タブ', 'tab\there', 'tab'], ['全角の空白', 'ａ\u3000ｂ', 'a b'],
  ['İ', 'İSTANBUL', 'istanbul'], ['シグマ', 'ΟΣΑ', 'ος'], ['ラテン拡張', 'Łódź', 'łódź'], ['制御文字', 'ctrl\u0001char', 'ctrl\u0001char'],
];

test('F-5：①②の分け方が狭くならない：上限ちょうどの近くで、ASCII の外の文字の種類ごとのメモが全部見つかる（上限 + 1 件では一番古い1件だけ落ちる）', async () => {
  const db = await newDb();
  const rows = [];
  let n = 0;
  for (const [, memo] of NON_ASCII_CATEGORIES) rows.push([stamp(n++), memo]); // 一番古い所に置く
  const fillers = S.HISTORY_MEMO_SCAN_MAX - NON_ASCII_CATEGORIES.length;
  for (let i = 0; i < fillers; i++) rows.push([stamp(n++), `日本語のメモ${i}`]);
  bulkInsert(db, rows);
  for (const [name, memo, needle] of NON_ASCII_CATEGORIES) {
    const r = await S.searchHistoryMemo(db, needle);
    assert.equal(r.scanCapped, false, `${name}: ちょうど上限は注意なし`);
    assert.ok(r.rows.some((x) => x.memo === memo), `${name}: 上限の一番古い所でも見つかる`);
  }
  // 1件足すと上限を超え、一番古い1件（先頭の種類）だけが読めなくなる
  const db2 = await newDb();
  bulkInsert(db2, [[stamp(0), 'ＡＢＣ最古'], ...rows.map(([, m], i) => [stamp(1 + i), m])]);
  const capped = await S.searchHistoryMemo(db2, 'abc');
  assert.equal(capped.scanCapped, true);
  assert.equal(capped.rows.some((x) => x.memo === 'ＡＢＣ最古'), false, '上限より古い1件は読まない');
  assert.equal(capped.rows.some((x) => x.memo === 'ＡＢＣ店'), true);
  // 分け方の SQL の形：①は印字できる ASCII だけ、②はそれ以外
  assert.match(S.HISTORY_MEMO_LIKE_SQL, /AND memo NOT GLOB '\*\[\^ -~\]\*'/);
  assert.match(S.HISTORY_MEMO_SCAN_SQL, /WHERE memo GLOB '\*\[\^ -~\]\*' /);
});

/** 総当たりの側の比べ方（本体とは別の書き方）：ß は ss。記号は片方に無い時だけ同じ */
const sz = (s) => s.replace(/ß/g, 'ss');
const bare = (s) => sz(s).normalize('NFD').replace(/(?<=[a-z])[\u0300-\u036f]+/g, '').normalize('NFC');
const foldedHit = (memo, n) => {
  const m = normalizeForSearch(memo);
  return sz(m).includes(sz(n)) || sz(m).includes(bare(n)) || (bare(n) === sz(n) && bare(m).includes(sz(n)));
};
/** 打ったとおりの行（新しい順）→ 畳んで当たる行（新しい順） */
const expectedRows = (rows, n, newest) => {
  const exact = rows.filter((r) => normalizeForSearch(r.memo).includes(n)).sort(newest);
  return [...exact, ...rows.filter((r) => !exact.includes(r) && foldedHit(r.memo, n)).sort(newest)];
};

test('F-総当たり：上限の近く（②が上限を超える量）でも、結果は「読んだ範囲の、正規化した部分一致」の総当たりと同じ。読んだ範囲＝②の新しい 5000 件＋それより新しい ASCII', async () => {
  let seed = 7;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
  const PIECES = ['abc', 'ABC', 'ＡＢＣ', 'cafe', 'Café', 'ΟΣ', 'ΟΣΑ', 'İ', 'istanbul', 'メモ', 'note', ' ', '%', '_', '1', '🍷', '\n', 'ｶﾞ', 'ガ', 'x'];
  const db = await newDb();
  const rows = [];
  for (let i = 0; i < 9000; i++) {
    let memo = '';
    for (let k = 1 + rnd(3); k > 0; k--) memo += PIECES[rnd(PIECES.length)];
    // 古い方に ASCII だけの行を混ぜる（上限の外にも ASCII がある）
    rows.push([stamp(i), i < 800 && rnd(3) === 0 ? `old ${memo}`.replace(/[^ -~]/g, 'z') : memo]);
  }
  bulkInsert(db, rows);
  const all = db._raw.prepare('SELECT id, memo, trip_id, created_at, entry_date FROM conversion_history ORDER BY created_at DESC, id DESC').all()
    .map((r) => ({ ...r, id: Number(r.id) }));
  const isAscii = (m) => /^[ -~]*$/.test(m);
  const nonAscii = all.filter((r) => !isAscii(r.memo));
  const scanned = nonAscii.slice(0, S.HISTORY_MEMO_SCAN_MAX);
  assert.ok(nonAscii.length > S.HISTORY_MEMO_SCAN_MAX, '②が上限を超える量');
  const oldest = scanned[scanned.length - 1];
  const visible = [...scanned, ...all.filter((r) => isAscii(r.memo) && (r.created_at > oldest.created_at || (r.created_at === oldest.created_at && r.id > oldest.id)))];
  let compared = 0;
  for (const w of ['abc', 'ＡＢＣ', 'cafe', 'café', 'ΟΣ', 'οσα', 'istanbul', 'İ', 'メモ', 'note', 'ガ', '%', '_', 'old', 'x', 'abcnote', '🍷', 'zzz', 'old note', 'ab']) {
    const n = searchNeedle(w);
    const expected = expectedRows(visible, n, (a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : b.id - a.id));
    const got = await S.searchHistoryMemo(db, w, 50);
    assert.deepEqual(got.rows.map((r) => r.id), expected.slice(0, 50).map((r) => r.id), `語 ${JSON.stringify(w)}`);
    assert.equal(got.hasMore, expected.length > 50, `hasMore ${JSON.stringify(w)}`);
    assert.equal(got.scanCapped, true);
    if (expected.length > 0) compared++;
  }
  assert.ok(compared >= 10, `一致のある語が十分ある（${compared}）`);
});

test('戻す行：id・memo・trip_id・created_at・entry_date。旅行の id は記録のまま', async () => {
  const db = await newDb();
  await db._raw.exec("INSERT INTO trips (name, base_currency, manual_rate, budget_jpy) VALUES ('Paris', 'EUR', 160, 0), ('Rome', 'EUR', 160, 0)");
  const a = addRecord(db, 'croissant', 2);
  addRecord(db, 'baguette', null);
  db._raw.prepare('UPDATE conversion_history SET entry_date = ? WHERE id = ?').run('2026-02-03', a);
  const r = await S.searchHistoryMemo(db, 'croissant');
  assert.deepEqual(r.rows.map(({ id, memo, trip_id, entry_date }) => ({ id, memo, trip_id, entry_date })), [{ id: a, memo: 'croissant', trip_id: 2, entry_date: '2026-02-03' }]);
  assert.equal((await S.searchHistoryMemo(db, 'baguette')).rows[0].trip_id, null);
});

test('正しさの性質：ランダムなメモと語で、結果は「正規化した部分一致」の総当たりと同じ（上限の内側）', async () => {
  let seed = 20261203;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
  const ALPHABET = ['a', 'b', 'A', 'B', 'c', '%', '_', '\\', ' ', 'é', 'e\u0301', 'E', 'ＡＢ', 'ａ', 'か', 'か\u3099', 'が', 'ｶﾞ', 'ガ', 'カ', '㌔', 'キロ', '\n', '1', '🍷', '\u3000', 'İ', 'ſ', 'K'];
  const db = await newDb();
  const rows = [];
  for (let i = 0; i < 120; i++) {
    let memo = '';
    for (let k = 1 + rnd(7); k > 0; k--) memo += ALPHABET[rnd(ALPHABET.length)];
    rows.push({ id: addRecord(db, memo), memo });
  }
  const needles = [];
  for (let i = 0; i < 150; i++) {
    let w = '';
    for (let k = 1 + rnd(3); k > 0; k--) w += ALPHABET[rnd(ALPHABET.length)];
    needles.push(w);
  }
  needles.push(...rows.slice(0, 40).map((r) => Array.from(r.memo).slice(0, 2).join('')));
  let compared = 0;
  for (const w of needles) {
    const n = searchNeedle(w);
    const expected = rows.filter((r) => n !== '' && foldedHit(r.memo, n)).map((r) => r.id).sort((a, b) => a - b);
    const got = (await S.searchHistoryMemo(db, w, 200)).rows.map((r) => r.id).sort((a, b) => a - b);
    assert.deepEqual(got, expected, `語 ${JSON.stringify(w)}`);
    if (expected.length > 0) compared++;
  }
  assert.ok(compared > 50, `一致のある語が十分ある（${compared}）`);
});

test('selectHistoryMemoHits（SQL の結果も Web の localStorage の行も同じ関数で比べる）：正規化して比べる・同じ id は1件・新しい順', () => {
  const rows = [
    { id: 1, memo: 'ＡＢＣ', trip_id: null, created_at: '2026-01-01 00:00:00', entry_date: null },
    { id: 2, memo: 'abc', trip_id: null, created_at: '2026-01-02 00:00:00', entry_date: null },
    { id: 2, memo: 'abc', trip_id: null, created_at: '2026-01-02 00:00:00', entry_date: null },
    { id: 3, memo: 'xyz', trip_id: null, created_at: '2026-01-03 00:00:00', entry_date: null },
    { id: 4, memo: null, trip_id: null, created_at: '2026-01-04 00:00:00', entry_date: null },
  ];
  const r = S.selectHistoryMemoHits(rows, 'abc', 10, false);
  assert.deepEqual(r.rows.map((x) => x.id), [2, 1]);
  assert.deepEqual(S.selectHistoryMemoHits(rows, 'abc', 1, true), { rows: [rows[1]], hasMore: true, scanCapped: true });
  assert.deepEqual(S.selectHistoryMemoHits(rows, '', 10, true), { rows: [], hasMore: false, scanCapped: false });
});

test('capHistoryMemoRows：上限以下なら全部・超えたら ② を上限に切って、一番古い行より古い ① を捨てる（同じ時刻は id で比べる）', () => {
  const mk = (id, at) => ({ id, memo: 'm', trip_id: null, created_at: at, entry_date: null });
  const ascii = [mk(10, '2026-01-05 00:00:00'), mk(9, '2026-01-03 00:00:00'), mk(8, '2026-01-01 00:00:00')];
  const other = [mk(7, '2026-01-06 00:00:00'), mk(6, '2026-01-04 00:00:00'), mk(5, '2026-01-02 00:00:00')];
  const under = S.capHistoryMemoRows(ascii, other, 3);
  assert.deepEqual([under.scanCapped, under.rows.length], [false, 6], '3 件ちょうどは上限に達していない');
  const over = S.capHistoryMemoRows(ascii, [...other, mk(4, '2025-12-01 00:00:00')], 3);
  assert.equal(over.scanCapped, true);
  assert.deepEqual(over.rows.map((r) => r.id).sort((a, b) => a - b), [5, 6, 7, 9, 10], '一番古い ② の行（01-02）より古い ① の行（id 8）を捨て、切った 4 件目は読まない');
  // 同じ時刻：id の小さい ① は古い扱い
  const tie = S.capHistoryMemoRows([mk(1, '2026-01-02 00:00:00'), mk(6, '2026-01-02 00:00:00'), mk(9, '2026-01-02 00:00:00')], [mk(8, '2026-01-04 00:00:00'), mk(5, '2026-01-02 00:00:00'), mk(2, '2025-01-01 00:00:00')], 2);
  assert.deepEqual(tie.rows.map((r) => r.id).sort((a, b) => a - b), [5, 6, 8, 9]);
  // ② が空なら、① はそのまま
  assert.deepEqual(S.capHistoryMemoRows(ascii, [], 3), { rows: ascii, scanCapped: false });
});

test('分けた語の SQL の下読みも畳んだ語で読む：アクセントを付けた 2 語で、英数字だけのメモが出る（辞書の語・辞書に無い語）', async () => {
  const db = await newDb();
  addRecord(db, 'cafe de paris');
  addRecord(db, 'zurich muller');
  addRecord(db, 'paris metro');
  const memos = async (q) => (await S.searchHistoryMemo(db, q, 50, 'fr')).rows.map((x) => x.memo);
  assert.deepEqual(await memos('café paris'), ['cafe de paris']);
  assert.deepEqual(await memos('müller zürich'), ['zurich muller']);
});
