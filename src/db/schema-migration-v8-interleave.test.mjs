/**
 * W-04（N-2）：同じ接続の上で3者以上の移行が重なっても、「版 8 なのに v8 の列が欠けた DB」が**残らない**こと（残っても次の起動で必ず直ること）。
 * （H-X18 で列が 11 → 13、旅行の色で 14・旅行の表紙で 18 になった。部分集合は 2048 → 8192 → 16384 通りで、表紙からは `v8ColumnMasks`）
 *
 * `withTransactionAsync` は排他ではない（BEGIN → 処理 → COMMIT。同じ接続の別の処理の BEGIN の失敗の後始末の ROLLBACK が、
 * 別の処理の transaction を消し得る）。移行を1つずつにまとめても（同じ db の物は1本にする・版を書く前後に列を確かめる）、
 * 別の db の物が3つ以上重なる・他の処理の BEGIN→ROLLBACK が挟まる・版を書いた後に落ちる、の組み合わせで「版 8 なのに列が欠けた」DB が
 * 1/6,000 の割合で残った（独立検品）。そこで、**版 8 を「列が揃っている証拠」と信じず**、守りが開いている時は版 8 でも全部の列を確かめ、
 * 欠けていれば足し直す（`schema.ts` の `migrateToV8`。守りを外した後も残す）。このファイルはそれを、文ごとに順番を決める仕組み（scheduler）で攻める。
 *
 * 各文の直前が「門」。門を開ける順を (1) 乱数（種つき）(2) 指定の点への生の文（ROLLBACK／BEGIN／COMMIT）の注入 (3) 途中で落ちる（それ以降は進めない）
 * で全部決める。毎回の最後に「アプリが閉じた＝開いたままの transaction は捨てられる」状態にしてから、次の起動（新しい接続の物）を走らせ、
 * 版 8・全部の列が揃うこと・既存の値が変わらないことを確かめる。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

globalThis.__DEV__ = false;
register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { openExpoSqliteCompat } = await import('../../tools/store-assets/engine/fixtures/expo-sqlite-node.mjs');
const S = await import('./schema.ts');
const { assignMissingTripColors } = await import('./queries/trip-color.ts');
const { V8_MASK_COLUMNS, v8ColumnMasks } = await import('../../tools/test-helpers/v8-column-masks.mjs');
const { V8_COLUMNS } = S;

const V8_PAIRS = V8_COLUMNS.map((sql) => {
  const m = /^ALTER TABLE (\w+) ADD COLUMN (\w+) /.exec(sql);
  return [m[1], m[2]];
});
/**
 * 終わらない promise を待たない（N-9）。このファイルの「落ちる」回は、移行 A を最初の文の手前で止めたまま捨てる（A の promise は永遠に終わらない）。
 * 使い回しの鍵が db ごとでなく全部の db で共通だと、「次の起動」の移行が、捨てられた A の promise を受け取って永遠に待つ。
 * `node:test` は終わらない promise を待つテストがあるとプロセスを終わらせず、別のファイルの失敗も出力されないので、待ちには必ず上限を付ける。
 * タイマーは必ず消す（消さないと、成功した時に残ったタイマーがプロセスを止める）。
 */
const NEXT_START_LIMIT_MS = 5_000; // 変異なしでは1回が数 ms 未満（重い PC でも十分に余裕のある長さ）
async function within(promise, ms, message) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
const STUCK = '次の起動の移行が終わらない：落ちた移行の promise を待っている（使い回しの鍵が db ごとでない）';
/** 各テストの上限（変異なしの実測は最長 約 36 秒・ほかの処理で混んでいる時 約 135 秒〈旅行の色で部分集合が 8192 → 16384 通りになった〉） */
const TEST_TIMEOUT_MS = 480_000;

const flat = (p) => (p.length === 1 && Array.isArray(p[0]) ? p[0] : p);
const tick = () => new Promise((r) => setImmediate(r));
const versionOf = (raw) => raw.prepare('PRAGMA user_version').get().user_version;
const colsOf = (raw, t) => raw.prepare(`PRAGMA table_info(${t})`).all().map((r) => r.name);
const missingOf = (raw) => V8_PAIRS.filter(([t, c]) => !colsOf(raw, t).includes(c)).map(([, c]) => c);
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s;
  };
}

/** 本物の expo-sqlite と同じ形の包み（BEGIN も try の中・失敗で ROLLBACK）。各文の直前に `gate(name, sql)` を待つ */
function gated(raw, name, gate) {
  const db = {
    async execAsync(sql) {
      await gate(name, String(sql).trim());
      raw.exec(sql);
    },
    async runAsync(sql, ...p) {
      await gate(name, String(sql).trim());
      const r = raw.prepare(sql).run(...flat(p));
      return { lastInsertRowId: Number(r.lastInsertRowid), changes: Number(r.changes) };
    },
    async getFirstAsync(sql, ...p) {
      await gate(name, String(sql).trim());
      return raw.prepare(sql).get(...flat(p)) ?? null;
    },
    async getAllAsync(sql, ...p) {
      await gate(name, String(sql).trim());
      return raw.prepare(sql).all(...flat(p));
    },
    async isInTransactionAsync() {
      await gate(name, '(isInTransaction)');
      return raw.isTransaction;
    },
    async withTransactionAsync(task) {
      try {
        await db.execAsync('BEGIN');
        await task();
        await db.execAsync('COMMIT');
      } catch (e) {
        await db.execAsync('ROLLBACK');
        throw e;
      }
    },
  };
  return db;
}
const free = async () => {};

/** v7 の DB（本物の移行を、守りを閉じたまま流して作る）と、値の入った行 */
async function buildV7() {
  const compat = openExpoSqliteCompat(':memory:');
  await within(S.migrateDatabase(compat), NEXT_START_LIMIT_MS, STUCK);
  const raw = compat._raw;
  equal(versionOf(raw), 7);
  raw.exec("INSERT INTO trips (id, name, base_currency, target_currency, manual_rate, budget_jpy) VALUES (1, 'a', 'USD', 'JPY', 150.123456789, 1000.5), (2, 'b', 'EUR', 'USD', 0.1, 0)");
  raw.exec("INSERT INTO conversion_history (id, currency, foreign_amount, jpy_amount, rate_used, trip_id, memo) VALUES (1, 'USD', 1.5, 225.18, 150.12, 1, 'm'), (2, 'EUR', 3, 0.3, 0.1, 2, NULL)");
  raw.exec("INSERT INTO exchange_rates (currency, rate, updated_at) VALUES ('USD', 150.5, 'x')");
  return raw;
}
const TABLES = ['trips', 'conversion_history', 'exchange_rates'];
const dump = (raw) => Object.fromEntries(TABLES.map((t) => [t, raw.prepare(`SELECT * FROM ${t} ORDER BY id`).all().map((r) => ({ ...r }))]));
/** 既存の列の値が変わった数（v8 の列は比べない＝後で全部 NULL かを見る） */
function changedValues(before, after) {
  let diff = 0;
  for (const t of TABLES) {
    if (after[t].length !== before[t].length) {
      diff++;
      continue;
    }
    before[t].forEach((row, i) => {
      for (const [k, v] of Object.entries(row)) if (!Object.is(after[t][i][k], v)) diff++;
    });
  }
  return diff;
}
function v8ValuesAllNull(raw, pairs = V8_PAIRS) {
  return pairs.every(([t, c]) => raw.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE ${c} IS NOT NULL`).get().n === 0);
}

const stats = {};
const bump = (scn, key) => {
  stats[scn] ??= { 回数: 0, 最後に版8で列が欠けた: 0, 最後に版が下がった: 0, 次の起動で直らなかった: 0, 既存の値が変わった: 0, 途中で今落ちたら版8で欠ける瞬間: 0 };
  stats[scn][key]++;
};
const failures = [];

/**
 * 1回分。parties＝[{ name, start(db, gate, raw) }]。choose(waitingNames, step)＝次に門を開ける相手（undefined＝誰も進めない＝落ちる）。
 * inject(name, i, sql)＝その相手の i 番目の文の直前に流す生の文。
 */
async function runOnce(scn, { raw, parties, choose, inject, nullPairs }) {
  const before = dump(raw);
  const waiting = new Map();
  const count = {};
  const trace = [];
  const gate = (name, sql) => new Promise((res) => waiting.set(name, { res, sql }));
  const done = new Set();
  for (const p of parties) {
    Promise.resolve()
      .then(() => p.start(p.raw ? null : gated(raw, p.name, gate), gate, raw))
      .then(
        () => {},
        () => {},
      )
      .finally(() => done.add(p.name));
  }
  let transient = false;
  let step = 0;
  let idle = 0;
  while (done.size < parties.length) {
    await tick();
    const names = [...waiting.keys()];
    if (names.length === 0) {
      // 誰も門で待っていないのに終わっていない＝終わらない promise を待っている（門を通らない待ち）。無限に回らない
      if (++idle > 5000) throw new Error(`進められる相手がいない（${[...done].join(',')} だけが終わった）：使い回しの鍵が db ごとでない可能性`);
      continue;
    }
    idle = 0;
    const pick = choose(names, step++);
    if (pick === undefined) break; // 落ちた：残りは二度と進まない
    const w = waiting.get(pick);
    waiting.delete(pick);
    count[pick] = (count[pick] ?? 0) + 1;
    for (const sql of inject?.(pick, count[pick] - 1) ?? []) {
      try {
        raw.exec(sql);
        trace.push(`!${sql}`);
      } catch {
        trace.push(`!${sql}(失敗)`);
      }
    }
    trace.push(`${pick}:${w.sql.slice(0, 40)}`);
    w.res();
    await tick();
    if (!raw.isTransaction && versionOf(raw) === 8 && missingOf(raw).length > 0) transient = true;
  }
  if (raw.isTransaction) raw.exec('ROLLBACK'); // アプリが閉じた＝開いたままの transaction は捨てられる
  bump(scn, '回数');
  if (transient) bump(scn, '途中で今落ちたら版8で欠ける瞬間');
  const v = versionOf(raw);
  const miss = missingOf(raw);
  const brokenAtEnd = v === 8 && miss.length > 0;
  if (brokenAtEnd) bump(scn, '最後に版8で列が欠けた');
  if (v < 7) bump(scn, '最後に版が下がった');
  if (changedValues(before, dump(raw)) > 0) {
    bump(scn, '既存の値が変わった');
    failures.push(`${scn}: 既存の値が変わった ${trace.join(' → ')}`);
  }
  // 次の起動（新しい接続の物。守りは開いている）
  let again = 'ok';
  await within(S.migrateDatabase(gated(raw, 'next', free), { allowV8: true }), NEXT_START_LIMIT_MS, STUCK).catch((e) => {
    if (e.message === STUCK) throw e; // 1回目で止める（全部の回で上限まで待つと、全体が何分もかかる）
    again = `ERR ${e.message}`;
  });
  if (!(again === 'ok' && versionOf(raw) === 8 && missingOf(raw).length === 0)) {
    bump(scn, '次の起動で直らなかった');
    failures.push(`${scn}: 次の起動で直らない（${again}・版 ${versionOf(raw)}・欠け ${missingOf(raw).join(',')}）${trace.join(' → ')}`);
  }
  if (changedValues(before, dump(raw)) > 0 || !v8ValuesAllNull(raw, nullPairs)) failures.push(`${scn}: 次の起動の後、既存の値が変わった／v8 の列に値が入った ${trace.join(' → ')}`);
  return { brokenAtEnd, trace, version: v, missing: miss };
}

const mig = () => ({ start: (db) => S.migrateDatabase(db, { allowV8: true }) });
/** 別の処理（同じ接続の上で、移行と関係なく BEGIN などを流す） */
const adversary = (stmts) => ({
  raw: true,
  start: async (_db, gate, raw) => {
    for (const s of stmts) {
      await gate('C', `(生) ${s}`);
      try {
        raw.exec(s);
      } catch {
        /* 失敗は無視（本物の処理も失敗するだけ） */
      }
    }
  },
});

const RUNS = Number(process.env.V8_INTERLEAVE_RUNS ?? 1000);

test('N-2：3者以上の移行（別の db の物が同じ接続を共有）・他の処理の BEGIN→ROLLBACK／COMMIT を、乱数の順（種つき）で重ねる：最後に版 8 で列が欠けても、次の起動で必ず直る（直らない0件・既存の値の変化0件）', { timeout: TEST_TIMEOUT_MS }, async (t) => {
  const scenarios = [
    ['A+B+B2', () => [{ name: 'A', ...mig() }, { name: 'B', ...mig() }, { name: 'B2', ...mig() }]],
    ['A+C（C＝別の処理の BEGIN→ROLLBACK を2回）', () => [{ name: 'A', ...mig() }, { name: 'C', ...adversary(['BEGIN', 'ROLLBACK', 'BEGIN', 'ROLLBACK']) }]],
    ['A+B+C（C＝BEGIN→COMMIT）', () => [{ name: 'A', ...mig() }, { name: 'B', ...mig() }, { name: 'C', ...adversary(['BEGIN', 'COMMIT']) }]],
  ];
  for (const [scn, make] of scenarios) {
    for (let seed = 1; seed <= RUNS; seed++) {
      const r = rng(seed * 7919 + scn.length);
      const stick = (r() % 100) / 100; // 同じ相手を続けて選ぶ確率（長い連続と細かい交互の両方を出す）
      let last = null;
      await runOnce(scn, {
        raw: await buildV7(),
        parties: make(),
        choose: (names) => {
          if (last && names.includes(last) && (r() % 1000) / 1000 < stick) return last;
          last = names[r() % names.length];
          return last;
        },
      });
    }
  }
  t.diagnostic(`N-2 乱数の順：${JSON.stringify(stats)}`);
  deepEqual(failures, []);
  for (const s of Object.values(stats)) {
    equal(s.次の起動で直らなかった, 0);
    equal(s.既存の値が変わった, 0);
    equal(s.最後に版が下がった, 0);
  }
});

test('N-2：1本の移行の、どの文の直前にも、生の ROLLBACK／BEGIN／COMMIT を1つ・2つ（全部の組）流し、その後に落ちる点も全部試す：最後に版 8 で列が欠けた DB（「版 8 を書いた直後の落ち」を含む）は、次の起動で必ず直る', { timeout: TEST_TIMEOUT_MS }, async (t) => {
  const scn = '注入＋落ちる（A 1本）';
  // A の文の数
  let total = 0;
  {
    const r = await runOnce('（数える）', { raw: await buildV7(), parties: [{ name: 'A', ...mig() }], choose: (n) => n[0] });
    total = r.trace.length;
  }
  delete stats['（数える）'];
  ok(total >= 18, `A の文の数 ${total}`);
  const STM = ['ROLLBACK', 'BEGIN', 'COMMIT'];
  for (let k1 = 0; k1 <= total; k1++) {
    for (const s1 of STM) {
      for (let k2 = k1; k2 <= total; k2++) {
        for (const s2 of STM) {
          // 注入2つ（k1・k2）。落ちない
          await runOnce(scn, { raw: await buildV7(), parties: [{ name: 'A', ...mig() }], choose: (n) => n[0], inject: (_n, i) => [...(i === k1 ? [s1] : []), ...(i === k2 ? [s2] : [])] });
        }
      }
      // 注入1つ（k1）。k1 より後の各点（j）で落ちる
      for (let crash = k1; crash <= total; crash++) {
        let given = 0;
        await runOnce(scn, {
          raw: await buildV7(),
          parties: [{ name: 'A', ...mig() }],
          choose: (n) => (given++ < crash ? n[0] : undefined),
          inject: (_n, i) => (i === k1 ? [s1] : []),
        });
      }
    }
  }
  t.diagnostic(`N-2 注入と落ちる：${JSON.stringify(stats[scn])}（A の文の数 ${total}）`);
  deepEqual(failures, []);
  equal(stats[scn].次の起動で直らなかった, 0);
  equal(stats[scn].既存の値が変わった, 0);
  // 探索が効いている証拠：「版 8 なのに列が欠けた」DB が実際に作れている（作れないなら、このテストは直す処理を何も確かめていない）
  ok(stats[scn].最後に版8で列が欠けた > 0, '「版 8 なのに列が欠けた」状態が1つも作れていない');
});

/* ───────────── 移行の途中に旅行の色の割り当てが重なる ───────────── */

/** 割り当ては移行の後に呼ぶ物だが、同じ接続で重なっても移行を壊さないこと（transaction を開かない 1 文） */
const assign = () => ({ start: (db) => assignMissingTripColors(db) });
/** 色の列は割り当てが値を入れてよい */
const NOT_COLOR = V8_PAIRS.filter(([, c]) => c !== 'color');

test('N-2：移行の途中のどの点に旅行の色の割り当てが重なっても（続けて流す・乱数で交互に流す）、移行は巻き戻らない。列の無い間は何も書かない', { timeout: TEST_TIMEOUT_MS }, async (t) => {
  const scn = '移行＋色の割り当て';
  let total = 0;
  {
    const r = await runOnce('（数える）', { raw: await buildV7(), parties: [{ name: 'A', ...mig() }], choose: (n) => n[0] });
    total = r.trace.length;
  }
  delete stats['（数える）'];
  let wrote = 0;
  let skipped = 0;
  const check = (r, raw, label) => {
    equal(r.version, 8, `${label}: 移行が終わった時の版 ${r.trace.join(' → ')}`);
    deepEqual(r.missing, [], `${label}: 列が欠けた ${r.trace.join(' → ')}`);
    const updateAt = r.trace.findIndex((s) => s.startsWith('D:UPDATE'));
    if (updateAt < 0) {
      skipped++;
      return;
    }
    wrote++;
    const addedAt = r.trace.findIndex((s) => s.startsWith('A:ALTER TABLE trips ADD COLUMN color'));
    ok(addedAt >= 0 && addedAt < updateAt, `${label}: 列が出来る前に書いた ${r.trace.join(' → ')}`);
  };
  // A が k 文進んだ所で、割り当てを最後まで流す
  for (let k = 0; k <= total; k++) {
    const raw = await buildV7();
    let done = 0;
    const r = await runOnce(scn, {
      raw,
      parties: [{ name: 'A', ...mig() }, { name: 'D', ...assign() }],
      choose: (names) => {
        const pick = done >= k && names.includes('D') ? 'D' : names.includes('A') ? 'A' : names[0];
        if (pick === 'A') done++;
        return pick;
      },
      nullPairs: NOT_COLOR,
    });
    check(r, raw, `k=${k}`);
  }
  // 割り当て 2 本を、乱数で決めた点（移行の後ろの方に寄せる）から、移行と交互に流す
  for (let seed = 1; seed <= 200; seed++) {
    const random = rng(seed * 104729);
    const next = (n) => (random() >>> 16) % n;
    const from = total - 1 - next(8);
    let done = 0;
    const raw = await buildV7();
    const r = await runOnce(scn, {
      raw,
      parties: [{ name: 'A', ...mig() }, { name: 'D', ...assign() }, { name: 'D2', ...assign() }],
      choose: (names) => {
        const open = done >= from || !names.includes('A') ? names : ['A'];
        const pick = open[next(open.length)];
        if (pick === 'A') done++;
        return pick;
      },
      nullPairs: NOT_COLOR,
    });
    check(r, raw, `seed=${seed}`);
  }
  deepEqual(failures, []);
  ok(wrote > 0, '列が出来た後に割り当てが書く回が 1 つも無い');
  ok(skipped > 0, '列の無い間に割り当てが流れる回が 1 つも無い');
  t.diagnostic(`色の割り当て：書いた回 ${wrote}・書かなかった回 ${skipped}`);
});

test('N-2：版 8 で18列の部分集合（#1〜#14 の全部の 16384 通りと、表紙の4列の全部の組）が欠けた DB → 次の起動で18列が揃う・版 8・既存の値と、既にあった v8 の列の値が同じ', { timeout: TEST_TIMEOUT_MS }, async () => {
  equal(V8_COLUMNS.length, V8_MASK_COLUMNS);
  for (const mask of v8ColumnMasks()) {
    const raw = await buildV7();
    const present = V8_PAIRS.filter((_, i) => (mask >> i) & 1);
    for (const [t, c] of present) raw.exec(V8_COLUMNS.find((sql) => sql.startsWith(`ALTER TABLE ${t} ADD COLUMN ${c} `)));
    // 既にある列には値を入れる（足し直しが値を触らないことを見る）
    if (present.some(([, c]) => c === 'rate_mode')) raw.exec("UPDATE trips SET rate_mode = 'auto' WHERE id = 1");
    if (present.some(([, c]) => c === 'rate_provider')) raw.exec("UPDATE conversion_history SET rate_provider = 'p' WHERE id = 1");
    raw.exec('PRAGMA user_version = 8');
    const before = dump(raw);
    const beforeCols = Object.fromEntries(['trips', 'conversion_history'].map((t) => [t, colsOf(raw, t)]));
    await within(S.migrateDatabase(gated(raw, 'next', free), { allowV8: true }), NEXT_START_LIMIT_MS, STUCK);
    equal(versionOf(raw), 8, `mask=${mask}`);
    deepEqual(missingOf(raw), [], `mask=${mask}`);
    // 既にあった列の値は同じ（比べるのは以前からある列だけ）
    const after = dump(raw);
    for (const t of ['trips', 'conversion_history']) {
      before[t].forEach((row, i) => {
        for (const k of beforeCols[t]) ok(Object.is(after[t][i][k], row[k]), `mask=${mask}: ${t}.${k} が変わった`);
      });
    }
    equal(changedValues({ ...before, trips: [], conversion_history: [] }, { ...after, trips: [], conversion_history: [] }), 0);
  }
});

test('N-2：版 8 で18列が揃っている DB に守りが開いた状態で走らせても、書く文は0（版と table_info の読み取りだけ）・守りが閉じていれば版を読むだけで、欠けた版 8 にも触れない', { timeout: TEST_TIMEOUT_MS }, async () => {
  const raw = await buildV7();
  for (const sql of V8_COLUMNS) raw.exec(sql);
  raw.exec('PRAGMA user_version = 8');
  const log = [];
  const rec = gated(raw, 'x', async (_n, sql) => log.push(sql));
  await within(S.migrateDatabase(rec, { allowV8: true }), NEXT_START_LIMIT_MS, STUCK);
  deepEqual(log, ['PRAGMA user_version', 'PRAGMA table_info(trips)', 'PRAGMA table_info(conversion_history)']);
  // 守りが閉じている時：版 8 でも版を読むだけ（欠けた版 8 にも触れない）
  const broken = await buildV7();
  broken.exec(V8_COLUMNS[0]);
  broken.exec('PRAGMA user_version = 8');
  const log2 = [];
  const before = dump(broken);
  await within(S.migrateDatabase(gated(broken, 'x', async (_n, sql) => log2.push(sql)), { allowV8: false }), NEXT_START_LIMIT_MS, STUCK);
  deepEqual(log2, ['PRAGMA user_version']);
  equal(missingOf(broken).length, V8_COLUMNS.length - 1);
  deepEqual(dump(broken), before);
});
