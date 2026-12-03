/**
 * 保存の「落ちない故障」の総当たり（W-13 の検品の指摘 M-1・M-2・S-6・S-9。設計書 §5-3「保存が失敗を返す前にファイルの状態を確かめる」）。
 * 性質：**返り値・メモリ・ファイルが必ず一致する**。保存が失敗を返した時、次の起動で失敗と言われた操作が現れない／成功を返した時、次の起動で必ず読める。
 * 確かめられない時は、失敗として扱い、store を「保存の結果が分からない」にして書き込みを止める（データ・添付のファイルは消さない）。
 * 始めの状態10通り × 保存の中の全部の入出力呼び出し（読み取りを含む）× 故障7種（落ちる3・落ちない4）を、`proplus-fault-io.mjs` の偽の層で流す。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { V2 } from './proplus-v2-fixtures.mjs';
import { CRASH_MODES, THROW_MODES, makeFaultEnv } from './proplus-fault-io.mjs';

const E = await import('./proplus-engine-core.ts');
const C = await import('./proplus-storage-core.ts');
const AF = await import('./attachment-files.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator } = await import('../../i18n/i18n-core.ts');

const tJa = createTranslator(DICTIONARIES, 'ja');
const DOC = 'file:///var/mobile/Containers/Data/Application/0000-AAAA/Documents/';
const L = C.makeNativeLayout(DOC);
const ISO = '2026-12-01T00:00:00.000Z';
const note = (id) => ({ id, createdAt: ISO, updatedAt: ISO, deletedAt: null, tripId: 1, eventId: null, title: `N-${id}`, body: 'b', pinned: false, sortKey: 1 });
const att = (id, extra = {}) => ({ id, createdAt: ISO, updatedAt: ISO, deletedAt: null, tripId: 1, owner: { type: 'trip' }, kind: 'image', title: `A-${id}`, relPath: `attachments/${id}.jpg`, url: null, mime: 'image/jpeg', byteSize: 5, ...extra });
const J = (s) => JSON.stringify(s);
const canon = (s) => JSON.stringify(JSON.parse(JSON.stringify(s)));
const eq = (a, b) => canon(a) === canon(b);
const stateOlder = { ...V2.EMPTY_PROPLUS_STATE_V2 };
const stateB = { ...V2.EMPTY_PROPLUS_STATE_V2, notes: [note('n1')] };
const stateStale = { ...stateB, notes: [note('n1'), note('STALE')] };
const BROKEN = '{"version":2,"places":[';
const OUTSIDE = {
  [`${DOC}SQLite/travelrate.db`]: 'DB-BYTES',
  [`${DOC}photos/1.jpg`]: 'PHOTO-1',
  [`${DOC}proplus-evil/x.jpg`]: 'EVIL',
  [`${DOC}proplus/other.json`]: 'OTHER',
};

/** 始めの状態（ファイルの置き方）。`prev` は読み込みで見えるはずの状態 */
const STARTS = {
  'v2 本体だけ': { files: { [L.v2.main]: J(stateB) }, prev: stateB },
  'v2 本体＋控え': { files: { [L.v2.main]: J(stateB), [L.v2.bak]: J(stateOlder) }, prev: stateB },
  '一時だけ（初回の保存の④の前で落ちた後）': { files: { [L.v2.tmp]: J(stateB) }, prev: stateB },
  '一時＋控え（③の後で落ちた後）': { files: { [L.v2.tmp]: J(stateB), [L.v2.bak]: J(stateOlder) }, prev: stateB },
  '控えだけ': { files: { [L.v2.bak]: J(stateB) }, prev: stateB },
  '壊れた一時＋控え': { files: { [L.v2.tmp]: BROKEN, [L.v2.bak]: J(stateB) }, prev: stateB },
  '本体＋古い読める一時': { files: { [L.v2.main]: J(stateB), [L.v2.tmp]: J(stateStale) }, prev: stateB },
  '本体＋壊れた一時': { files: { [L.v2.main]: J(stateB), [L.v2.tmp]: BROKEN }, prev: stateB },
  '本体＋控え＋v1': { files: { [L.v2.main]: J(stateB), [L.v2.bak]: J(stateOlder), [L.v1.main]: J({ version: 1, places: [], links: [], events: [] }) }, prev: stateB },
  '何も無い（初めての保存）': { files: {}, prev: V2.EMPTY_PROPLUS_STATE_V2 },
};

function setup(start) {
  const e = makeFaultEnv();
  for (const [p, t] of Object.entries(OUTSIDE)) e.put(p, t);
  for (const [p, t] of Object.entries(start.files)) e.put(p, t);
  return e;
}

function mkEngine(e, opts = {}) {
  let n = 0;
  const engine = E.createProPlusEngine({
    io: e.io, kv: e.kv, layout: L, attachmentsEnabled: true,
    now: () => new Date(e.st.nowMs), newId: () => `${opts.idPrefix ?? 'id'}-${++n}`, getT: () => tJa,
    hooks: {},
  });
  engine.setAccess('full');
  return engine;
}
async function boot(e, opts) {
  const engine = mkEngine(e, opts);
  await engine.load();
  return engine;
}
const addNote = (id) => (s) => ({ ok: true, state: { ...s, notes: [...s.notes, note(id)] }, value: null });

/** ディスクを今の起動として読み直した結果（別の複製で読む＝読み込みの移行の保存が元を変えない） */
async function diskState(e) {
  const eng = await boot(e.clone());
  const s = eng.getState();
  return { status: s.loadStatus.status, data: s.data };
}

test('M-1：保存の総当たり（10始点 × 全呼び出し × 7故障）。返り値・メモリ・ファイルが一致する。失敗と言った操作が次の起動で現れない', async (t) => {
  const viol = [];
  const tally = { runs: 0, crash: 0, throwRuns: 0, savedAsOk: 0, failedAsPrev: 0, unknown: 0 };
  for (const [name, start] of Object.entries(STARTS)) {
    const e0 = setup(start);
    const h0 = await boot(e0);
    assert.ok(eq(h0.getState().data, start.prev), name);
    e0.resetCount();
    const r0 = await h0.apply(addNote('NEW'));
    assert.equal(r0.ok, true, name);
    const N = e0.st.n;
    const next = r0.state;
    for (let k = 1; k <= N; k++) {
      for (const mode of [...CRASH_MODES, ...THROW_MODES]) {
        const e = setup(start);
        const engine = await boot(e);
        e.resetCount();
        e.st.fault = { at: k, mode };
        const before = e.snap();
        const res = await engine.apply(addNote('NEW'));
        tally.runs++;
        const hit = e.st.faultHit;
        const tag = `${name} / #${k} ${hit ? hit.op : '?'} / ${mode}`;
        // 外のファイル・v1 は常に同じ
        const mid = e.snap();
        for (const p of [...Object.keys(OUTSIDE), L.v1.main, L.v1.tmp, L.v1.bak]) if (before.files[p] !== mid.files[p]) viol.push(`${tag}: 外・v1 が変わった ${p}`);
        if (e.st.dead) {
          tally.crash++;
          e.revive();
          const d = await diskState(e);
          const readable = d.status === 'ok' || (d.status === 'empty' && name.startsWith('何も無い'));
          // 初めての保存の一時が途中で切れて残る時だけは、`blocked(invalid)`（INV-23：壊れた一時だけが残る時は「無い」と見ない。設計書 §5-3 の 7）
          const tornFirst = name.startsWith('何も無い') && d.status === 'blocked';
          if (!tornFirst && (!readable || !(eq(d.data, start.prev) || eq(d.data, next)))) viol.push(`${tag}: 落ちた後の読み込みが前でも新でもない（${d.status}）`);
          continue;
        }
        tally.throwRuns++;
        const mem = engine.getState().data;
        const unknown = engine.getState().saveUnknown;
        const d = await diskState(e);
        const dPrev = eq(d.data, start.prev);
        const dNext = eq(d.data, next);
        if (!(d.status === 'ok' || (d.status === 'empty' && dPrev)) || !(dPrev || dNext)) { viol.push(`${tag}: 失敗の後、ファイルが前でも新でもない（${d.status}）`); continue; }
        if (res.ok) {
          tally.savedAsOk++;
          if (!eq(mem, next)) viol.push(`${tag}: 成功と返したのにメモリが新しい状態でない`);
          if (!dNext) viol.push(`${tag}: 成功と返したのにファイルは前の状態`);
          if (unknown) viol.push(`${tag}: 成功なのに saveUnknown`);
        } else {
          if (!eq(mem, start.prev)) viol.push(`${tag}: 失敗と返したのにメモリが前の状態でない`);
          if (dNext && !unknown) viol.push(`${tag}: 失敗と返したがファイルは新しい状態で、書き込みも止めていない（次の起動で操作が現れる）`);
          if (unknown) tally.unknown++; else tally.failedAsPrev++;
        }
        // 続き：止めていなければ続けて保存でき、読み直すとメモリと同じ。止めていれば、書き込まず（ファイルが変わらない）、読み直すと元に戻る
        if (!unknown) {
          const r3 = await engine.apply(addNote('AFTER'));
          if (!r3.ok) { viol.push(`${tag}: 失敗の後の次の保存が失敗`); continue; }
          const d3 = await diskState(e);
          if (!eq(d3.data, engine.getState().data)) viol.push(`${tag}: 続けた保存の後、ファイルとメモリが違う`);
          if (!res.ok && !eq(r3.state, { ...start.prev, notes: [...start.prev.notes, note('AFTER')] })) viol.push(`${tag}: 続けた保存が前の状態の上に乗っていない`);
        } else {
          const snap = e.snap();
          e.resetCount();
          const r3 = await engine.apply(addNote('AFTER'));
          if (r3.ok || e.st.muts.length !== 0 || J(e.snap()) !== J(snap)) viol.push(`${tag}: 結果が分からない間に書き込みを止めていない`);
          await engine.load();
          if (engine.getState().saveUnknown || !eq(engine.getState().data, d.data)) viol.push(`${tag}: load の呼び直しで読み直せていない`);
        }
      }
    }
  }
  t.diagnostic(`${JSON.stringify(tally)} 違反=${viol.length}`);
  assert.deepEqual(viol.slice(0, 10), []);
  assert.ok(tally.runs >= 500 && tally.savedAsOk > 0 && tally.failedAsPrev > 0);
});

test('M-1：確かめられない（保存の失敗の後の読み取りも失敗する）→ 失敗として扱い、書き込みを止める。データ・ファイルは消さない。load が成功すれば再開する', async (t) => {
  const viol = [];
  let runs = 0;
  let unknownRuns = 0;
  for (const [name, start] of Object.entries(STARTS)) {
    const e0 = setup(start);
    const h0 = await boot(e0);
    e0.resetCount();
    const r0 = await h0.apply(addNote('NEW'));
    const N = e0.st.n;
    const next = r0.state;
    for (let k = 1; k <= N; k++) {
      for (const mode of ['throw-before', 'throw-after', 'throw-torn']) {
        for (let j = 1; j <= 10; j++) { // 保存の失敗の後の、確かめの読み取りの j 番目も失敗する
          const e = setup(start);
          const engine = await boot(e);
          e.resetCount();
          e.st.faults = [{ at: k, mode }, { at: k + j, mode: 'throw-before' }];
          const res = await engine.apply(addNote('NEW'));
          runs++;
          const tag = `${name} / #${k} ${mode} / probe+${j}`;
          if (e.st.dead) continue;
          const mem = engine.getState().data;
          const unknown = engine.getState().saveUnknown;
          e.st.faults = [];
          const d = await diskState(e);
          const dPrev = eq(d.data, start.prev);
          const dNext = eq(d.data, next);
          if (res.ok) {
            if (!eq(mem, next) || !dNext) viol.push(`${tag}: 成功なのにメモリ・ファイルが新しい状態でない`);
            continue;
          }
          if (!eq(mem, start.prev)) viol.push(`${tag}: 失敗なのにメモリが前の状態でない`);
          if (dNext && !unknown) viol.push(`${tag}: 失敗と返したがファイルは新しい状態で、止めていない`);
          // 例外（設計書 §5-3 の 7・INV-23）：初めての保存で一時が途中で切れ、それを消す呼び出しも失敗した時は、壊れた一時だけが残り `blocked(invalid)`
          // （「無い」と見て上書きしない。出口は全データの削除）。二重の故障でだけ起きる
          const tornFirst = name.startsWith('何も無い') && d.status === 'blocked' && d.data.notes.length === 0;
          if (tornFirst) continue;
          if (!(dPrev || dNext) || !(d.status === 'ok' || d.status === 'empty')) viol.push(`${tag}: ファイルが読めない状態になった`);
          if (unknown) {
            unknownRuns++;
            const r3 = await engine.apply(addNote('AFTER'));
            if (r3.ok) viol.push(`${tag}: 止めていない`);
            await engine.load();
            if (engine.getState().saveUnknown || !eq(engine.getState().data, d.data)) viol.push(`${tag}: load で再開できない`);
            const r4 = await engine.apply(addNote('AFTER'));
            if (!r4.ok) viol.push(`${tag}: load の後に保存できない`);
          }
        }
      }
    }
  }
  t.diagnostic(JSON.stringify({ runs, unknownRuns }));
  assert.deepEqual(viol.slice(0, 10), []);
  assert.ok(unknownRuns > 50, String(unknownRuns));
});

test('M-1：本体＋控えがある状態で④の移動が（効果なしで）失敗 → 次の起動が新しい状態を読むので、成功として扱う。③が失敗して本体が残るなら、前の状態と確かめた後に一時を消す', async () => {
  const start = STARTS['v2 本体＋控え'];
  // ④：保存の最後の move（一時 → 本体）。throw-before ＝ 本体は無く、一時＝新しい状態
  const e = setup(start);
  const engine = await boot(e);
  e.resetCount();
  const dry = setup(start);
  const hd = await boot(dry);
  dry.resetCount();
  await hd.apply(addNote('NEW'));
  const N = dry.st.n;
  e.st.fault = { at: N, mode: 'throw-before' };
  const r = await engine.apply(addNote('NEW'));
  assert.equal(r.ok, true);
  assert.equal(engine.getState().data.notes.length, 2);
  assert.equal(e.files.has(L.v2.main), false);
  assert.equal(e.files.has(L.v2.tmp), true); // 唯一の写しを消さない
  assert.equal((await diskState(e)).data.notes.length, 2);
  // ③：本体 → 控え の move が失敗 → 本体は残り、一時＝新しい状態。前の状態と確かめた後に一時を消す
  const e3 = setup(start);
  const eng3 = await boot(e3);
  e3.resetCount();
  e3.st.fault = { at: N - 1, mode: 'throw-before' };
  const r3 = await eng3.apply(addNote('NEW'));
  assert.equal(r3.ok, false);
  assert.equal(eng3.getState().data.notes.length, 1);
  assert.equal(e3.files.has(L.v2.main), true);
  assert.equal(e3.files.has(L.v2.tmp), false);
  assert.equal(eng3.getState().saveUnknown, false);
});

test('M-1：一時を消すのは「本体が読めて前の状態と同じ」と確かめた後だけ（本体が無い・壊れている・読めない時は消さない）', async () => {
  const prev = stateB;
  const next = { ...stateB, notes: [note('n1'), note('NEW')] };
  const mk = (files) => { const e = makeFaultEnv(); for (const [p, t] of Object.entries(files)) e.put(p, t); return e; };
  // 本体＝前・一時＝新しい状態（③の失敗の後）→ prev・一時を消す
  let e = mk({ [L.v2.main]: J(prev), [L.v2.tmp]: J(next) });
  assert.equal(await C.settleProPlusSave(e.io, L, prev, next), 'prev');
  assert.equal(e.files.has(L.v2.tmp), false);
  // 本体が無く、一時＝新しい状態 → new・一時を消さない
  e = mk({ [L.v2.tmp]: J(next), [L.v2.bak]: J(prev) });
  assert.equal(await C.settleProPlusSave(e.io, L, prev, next), 'new');
  assert.equal(e.files.has(L.v2.tmp), true);
  // 本体が壊れている → unknown・何も消さない
  e = mk({ [L.v2.main]: BROKEN, [L.v2.tmp]: J(next) });
  assert.equal(await C.settleProPlusSave(e.io, L, prev, next), 'unknown');
  assert.equal(e.files.has(L.v2.tmp), true);
  // 本体が前でも新でもない状態 → unknown
  e = mk({ [L.v2.main]: J(stateStale), [L.v2.tmp]: J(next) });
  assert.equal(await C.settleProPlusSave(e.io, L, prev, next), 'unknown');
  assert.equal(e.files.has(L.v2.tmp), true);
  // 読み取りが失敗 → unknown・書き込みの呼び出しは0
  e = mk({ [L.v2.main]: J(prev), [L.v2.tmp]: J(next) });
  e.st.sticky = [{ op: 'readText' }];
  assert.equal(await C.settleProPlusSave(e.io, L, prev, next), 'unknown');
  assert.equal(e.st.muts.length, 0);
  // 確かめは読み取りだけ（`new`・`unknown` の時は書き込みの呼び出しが1回も無い）
  e = mk({ [L.v2.main]: J(next) });
  assert.equal(await C.settleProPlusSave(e.io, L, prev, next), 'new');
  assert.equal(e.st.muts.length, 0);
});

test('M-1：`settleProPlusSave` を呼ぶのは engine だけ（呼び手が増えると、返り値・メモリ・ファイルの一致が崩れる）', async () => {
  const { listSources } = await import('./proplus-static-sources.mjs');
  const hits = listSources().filter((f) => /\bsettleProPlusSave\b/.test(f.code) && !/proplus-storage-core\.ts$/.test(f.path)).map((f) => f.path);
  assert.deepEqual(hits, ['src/lib/proplus/proplus-engine-core.ts']);
});

// ─── 添付 ──────────────────────────────────────────────────────────────────────────

const imageReq = { kind: 'image', tripId: 1, owner: { type: 'trip' }, title: 'Ticket', sourceUri: 'file:///picked/x.png', ext: 'png', mime: 'image/png' };
const ATT = L.attachmentsDir;
const attFiles = (e) => [...e.files.keys()].filter((k) => k.startsWith(ATT));

/** ディスクを読み直した状態の、生きた添付の行のうち、ファイルが無いもの（あってはならない） */
async function liveRowsWithoutFile(e) {
  const eng = await boot(e.clone());
  const rows = eng.getState().data.attachments.filter((a) => a.deletedAt === null && a.relPath !== null);
  return rows.filter((a) => !e.files.has(`${ATT}${a.relPath.slice('attachments/'.length)}`)).map((a) => a.id);
}

test('M-1：添付の追加の途中の故障（全呼び出し × 7故障）。ファイルの無い生きた行が0。成功＝行もファイルもある／失敗＝行が無い', async (t) => {
  const mkStart = () => { const e = makeFaultEnv(); e.put(L.v2.main, J(stateB)); e.put('file:///picked/x.png', 'PNGDATA'); return e; };
  const dry = mkStart();
  const hd = await boot(dry);
  dry.resetCount();
  const rd = await hd.addAttachmentFile(imageReq);
  assert.equal(rd.ok, true);
  const N = dry.st.n;
  const viol = [];
  let runs = 0;
  let ok = 0;
  for (let k = 1; k <= N; k++) {
    for (const mode of [...CRASH_MODES, ...THROW_MODES]) {
      const e = mkStart();
      const engine = await boot(e);
      e.resetCount();
      e.st.fault = { at: k, mode };
      const res = await engine.addAttachmentFile(imageReq);
      runs++;
      const tag = `#${k} ${e.st.faultHit?.op} ${mode}`;
      if (e.st.dead) { e.revive(); continue; } // 落ちた後の孤児は、次の起動の掃除が拾う（ここでは扱わない）
      const missing = await liveRowsWithoutFile(e);
      if (missing.length) viol.push(`${tag}: ファイルの無い生きた行 ${missing}`);
      const rows = engine.getState().data.attachments.filter((a) => a.deletedAt === null);
      if (res.ok) {
        ok++;
        if (rows.length !== 1 || attFiles(e).length !== 1) viol.push(`${tag}: 成功なのに行・ファイルが揃わない`);
        if ((await diskState(e)).data.attachments.length !== 1) viol.push(`${tag}: 成功なのにファイルに行が無い`);
      } else {
        if (rows.length !== 0) viol.push(`${tag}: 失敗なのにメモリに行がある`);
        const d = await diskState(e);
        if (d.data.attachments.length !== 0 && !engine.getState().saveUnknown) viol.push(`${tag}: 失敗と返したがファイルに行がある（止めていない）`);
        if (!engine.getState().saveUnknown && attFiles(e).length !== 0) viol.push(`${tag}: 失敗なのにファイルが残った ${attFiles(e)}`);
      }
    }
  }
  t.diagnostic(JSON.stringify({ runs, ok }));
  assert.deepEqual(viol.slice(0, 10), []);
  assert.ok(ok > 0);
});

test('M-1：添付の追加で結果が分からない時（確かめの読み取りも失敗）は、置いたファイルを消さない（孤児になっても後の掃除が拾う）。load で読み直せる', async () => {
  const mkStart = () => { const e = makeFaultEnv(); e.put(L.v2.main, J(stateB)); e.put('file:///picked/x.png', 'PNGDATA'); return e; };
  const dry = mkStart();
  const hd = await boot(dry);
  dry.resetCount();
  await hd.addAttachmentFile(imageReq);
  const N = dry.st.n;
  let unknownRuns = 0;
  for (let k = 1; k <= N; k++) {
    for (let j = 1; j <= 8; j++) {
      const e = mkStart();
      const engine = await boot(e);
      e.resetCount();
      e.st.faults = [{ at: k, mode: 'throw-before' }, { at: k + j, mode: 'throw-before' }];
      const res = await engine.addAttachmentFile(imageReq);
      if (!engine.getState().saveUnknown) continue;
      unknownRuns++;
      assert.equal(res.ok, false);
      assert.equal(engine.getState().data.attachments.length, 0);
      assert.equal(attFiles(e).length, 1, `#${k}+${j}: 結果が分からない時はファイルを消さない`);
      e.st.faults = [];
      await engine.load();
      assert.equal(engine.getState().saveUnknown, false);
      const live = engine.getState().data.attachments.filter((a) => a.deletedAt === null);
      assert.equal((await liveRowsWithoutFile(e)).length, 0);
      assert.ok(live.length <= 1);
    }
  }
  assert.ok(unknownRuns > 0);
});

test('M-1：添付の削除の途中の故障（全呼び出し × 7故障）。ファイルの無い生きた行が0。成功＝行が論理削除・失敗＝行が生きたままファイルもある', async () => {
  const mkStart = () => {
    const e = makeFaultEnv();
    e.put(L.v2.main, J({ ...stateB, attachments: [att('a1')] }));
    e.put(`${ATT}a1.jpg`, 'JPG');
    return e;
  };
  const dry = mkStart();
  const hd = await boot(dry);
  dry.resetCount();
  const rd = await hd.deleteAttachmentFile('a1');
  assert.equal(rd.ok, true);
  const N = dry.st.n;
  const viol = [];
  for (let k = 1; k <= N; k++) {
    for (const mode of [...CRASH_MODES, ...THROW_MODES]) {
      const e = mkStart();
      const engine = await boot(e);
      e.resetCount();
      e.st.fault = { at: k, mode };
      const res = await engine.deleteAttachmentFile('a1');
      const tag = `#${k} ${e.st.faultHit?.op} ${mode}`;
      if (e.st.dead) {
        e.revive();
        if ((await liveRowsWithoutFile(e)).length) viol.push(`${tag}: 落ちた後にファイルの無い生きた行`);
        continue;
      }
      const missing = await liveRowsWithoutFile(e);
      if (missing.length) viol.push(`${tag}: ファイルの無い生きた行 ${missing}`);
      const memRow = engine.getState().data.attachments.find((a) => a.id === 'a1');
      if (res.ok && memRow.deletedAt === null) viol.push(`${tag}: 成功なのにメモリの行が生きている`);
      if (!res.ok && memRow.deletedAt !== null) viol.push(`${tag}: 失敗なのにメモリの行が消えている`);
      const d = await diskState(e);
      const diskRow = d.data.attachments.find((a) => a.id === 'a1');
      if (res.ok && diskRow.deletedAt === null) viol.push(`${tag}: 成功なのにファイルの行が生きている`);
      if (!res.ok && diskRow.deletedAt !== null && !engine.getState().saveUnknown) viol.push(`${tag}: 失敗と返したがファイルの行は論理削除（止めていない）`);
    }
  }
  assert.deepEqual(viol.slice(0, 10), []);
});

test('S-9：添付を置く時、一時の名前から本体の名前への移動が「成功したのに例外」なら、本体のファイルがあれば成功として続ける。無ければ失敗（一時を消す）', async () => {
  const mk = () => { const e = makeFaultEnv(); e.put('file:///picked/x.png', 'PNGDATA'); return e; };
  const abs = `${ATT}x1.png`;
  // 手順の数：mkdir exists copy stat move
  let e = mk();
  e.st.fault = { at: 5, mode: 'throw-after' };
  const r = await AF.placeAttachmentFile(e.io, L, 'file:///picked/x.png', 'attachments/x1.png');
  assert.equal(e.st.faultHit.op, 'move');
  assert.deepEqual(r, { byteSize: 7 });
  assert.equal(e.files.has(abs), true);
  assert.equal(e.files.has(`${abs}.part`), false);
  // 効果なしの失敗 → 本体が無いので失敗・.part を消す
  e = mk();
  e.st.fault = { at: 5, mode: 'throw-before' };
  await assert.rejects(() => AF.placeAttachmentFile(e.io, L, 'file:///picked/x.png', 'attachments/x1.png'));
  assert.deepEqual(attFiles(e), []);
  // 移動先を消した所で例外（本体が無い）→ 失敗・.part を消す
  e = mk();
  e.st.fault = { at: 5, mode: 'throw-torn' };
  await assert.rejects(() => AF.placeAttachmentFile(e.io, L, 'file:///picked/x.png', 'attachments/x1.png'));
  assert.deepEqual(attFiles(e), []);
  // 本体の大きさが違う（途中までのファイル）なら成功と見ない
  e = mk();
  e.st.faults = [{ at: 5, mode: 'throw-before' }];
  e.put(abs, 'x'); // 既にあれば置く前に断る（既存の規則）
  await assert.rejects(() => AF.placeAttachmentFile(e.io, L, 'file:///picked/x.png', 'attachments/x1.png'));
});

// ─── M-2：掃除は出所が版 2 の本体の起動だけ ───────────────────────────────────────

test('M-2：掃除がファイルを消すのは、読み込みの出所が版 2 の本体（source=v2）の時だけ。移行（v1）・一時・控えからの起動では、消す関数を1回も呼ばない', async () => {
  const OLD = Date.parse('2026-11-01T00:00:00.000Z');
  const v1Text = J({ version: 1, places: [], links: [], events: [] });
  const cases = {
    v2: { files: { [L.v2.main]: J(stateB) }, source: 'v2', runs: true },
    v2_tmp: { files: { [L.v2.tmp]: J(stateB) }, source: 'v2_tmp', runs: false },
    v2_bak: { files: { [L.v2.bak]: J(stateB) }, source: 'v2_bak', runs: false },
    v1: { files: { [L.v1.main]: v1Text }, source: 'v1', runs: false },
  };
  for (const [name, c] of Object.entries(cases)) {
    for (const force of [false, true]) {
      const e = makeFaultEnv();
      for (const [p, t] of Object.entries(c.files)) e.put(p, t);
      e.put(`${ATT}orphan.jpg`, 'ORPHAN', OLD);
      const engine = await boot(e);
      assert.equal(engine.getState().source, c.source, name);
      assert.equal(engine.getState().loadStatus.status, 'ok', name);
      // その起動の中で保存に成功しても、出所は変わらない・掃除は動かない
      await engine.apply(addNote('NEW'));
      assert.equal(engine.getState().source, c.source, name);
      e.resetCount();
      const r = await engine.runCleanup({ force });
      const removes = e.st.log.filter((l) => l.op === 'remove');
      assert.equal(r.ran, c.runs, `${name} force=${force}`);
      assert.equal(removes.length > 0, c.runs, `${name} force=${force}: remove の呼び出し ${removes.length}`);
      assert.equal(e.files.has(`${ATT}orphan.jpg`), !c.runs, name);
      if (!c.runs) assert.equal(e.st.log.filter((l) => l.op === 'listDir').length, 0, `${name}: 一覧すら読まない`);
    }
  }
  // 次の起動で本体から読めた時は動く（移行した起動の次）
  const e = makeFaultEnv();
  e.put(L.v1.main, v1Text);
  e.put(`${ATT}orphan.jpg`, 'ORPHAN', OLD);
  const first = await boot(e);
  assert.equal(first.getState().source, 'v1');
  assert.equal((await first.runCleanup()).ran, false);
  const second = await boot(e);
  assert.equal(second.getState().source, 'v2');
  assert.equal((await second.runCleanup()).ran, true);
  assert.equal(e.files.has(`${ATT}orphan.jpg`), false);
});

test('M-2：結果が分からない間（saveUnknown）も掃除しない', async () => {
  const OLD = Date.parse('2026-11-01T00:00:00.000Z');
  const e = makeFaultEnv();
  e.put(L.v2.main, J(stateB));
  e.put(`${ATT}orphan.jpg`, 'ORPHAN', OLD);
  const engine = await boot(e);
  e.resetCount();
  e.st.faults = [{ at: 3, mode: 'throw-before' }, { at: 4, mode: 'throw-before' }, { at: 5, mode: 'throw-before' }, { at: 6, mode: 'throw-before' }, { at: 7, mode: 'throw-before' }, { at: 8, mode: 'throw-before' }, { at: 9, mode: 'throw-before' }, { at: 10, mode: 'throw-before' }];
  await engine.apply(addNote('NEW'));
  assert.equal(engine.getState().saveUnknown, true);
  e.st.faults = [];
  e.resetCount();
  assert.equal((await engine.runCleanup({ force: true })).ran, false);
  assert.equal(e.st.muts.length, 0);
});

// ─── S-6 ────────────────────────────────────────────────────────────────────────────

test('S-6：更新日時が 0 以下・数でない・有限でない時は「分からない」（null）。掃除の対象にしない', async () => {
  for (const bad of [0, -5, NaN, Infinity, undefined, null, '1700000000']) assert.equal(C.modificationTimeToMs(bad), null, String(bad));
  assert.equal(C.modificationTimeToMs(1700000000), 1700000000000);
  assert.equal(C.modificationTimeToMs(0.5), 500);
  // 更新日時が null のファイルは、24時間より前でも消さない
  const e = makeFaultEnv();
  e.put(L.v2.main, J(stateB));
  e.put(`${ATT}unknown-age.jpg`, 'X', null);
  const stat = e.io.stat;
  e.io.stat = async (p) => { const r = await stat(p); return r && p.endsWith('unknown-age.jpg') ? { ...r, modifiedAtMs: null } : r; };
  const engine = await boot(e);
  assert.equal((await engine.runCleanup({ force: true })).ran, true);
  assert.equal(e.files.has(`${ATT}unknown-age.jpg`), true);
});
