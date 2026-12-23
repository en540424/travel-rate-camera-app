/**
 * Pro+ のデータ 版 2 の保存の手順（W-13・設計書 §5-3・§7-6 の J-1〜J-4・J-7・INV-15・INV-23）。偽のファイル・kv（`proplus-fake-io.mjs`）で、
 * 読み込みの表の全行・保存の途中で落とす場所の総当たり・移行の途中で落とす総当たり・PX-06 の途中で落とす総当たりを試す。
 * 期待は表の文言から独立に書く（実装の定数を import して比べない）。
 */
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

register('./ts-resolve-hook.mjs', import.meta.url);
const C = await import('./proplus-storage-core.ts');
const V2 = await import('./proplus-v2-core.ts');
const { createFakeEnv, CRASH_MODES } = await import('./proplus-fake-io.mjs');
const { seeded } = await import('./proplus-v2-fixtures.mjs');

const L = C.makeNativeLayout('file:///doc/');
const P = {
  v1: { main: 'file:///doc/proplus/proplus-v1.json', tmp: 'file:///doc/proplus/proplus-v1.json.tmp', bak: 'file:///doc/proplus/proplus-v1.json.bak' },
  v2: { main: 'file:///doc/proplus/proplus-v2.json', tmp: 'file:///doc/proplus/proplus-v2.json.tmp', bak: 'file:///doc/proplus/proplus-v2.json.bak' },
};
const SIX = [P.v1.main, P.v1.tmp, P.v1.bak, P.v2.main, P.v2.tmp, P.v2.bak];

// ─── 見本 ───
const V1 = seeded().s; // 場所1・予定1（版 2 の形）
const v1State = { version: 1, places: V1.places, links: [{ historyId: 7, placeId: 'pl1' }], events: V1.events };
const v1Text = JSON.stringify(v1State);
const stateA = { ...V2.EMPTY_PROPLUS_STATE_V2, places: V1.places, links: [{ historyId: 7, placeId: 'pl1' }], events: V1.events }; // v1 から移行した形と同じ
const stateB = { ...stateA, notes: [{ id: 'n1', createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', deletedAt: null, tripId: 1, eventId: null, title: 'memo', body: 'b', pinned: false, sortKey: 1 }] };
const stateC = { ...stateB, notes: [{ ...stateB.notes[0], title: 'memo2' }] };
const t2 = (s) => JSON.stringify(s);
const same = (a, b) => assert.deepEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)));

function env(files = {}) {
  const e = createFakeEnv();
  for (const [p, text] of Object.entries(files)) e.put(p, text);
  return e;
}
const load = (e) => C.loadProPlusStateV2(e.io, L);

// ─── 読み込みの表（§5-3）の全行 ──────────────────────────────────────────────────

test('表の1：v2 の本体が読める → ok（v1 があっても v2 を使う・何も書かない：J-2）', async () => {
  const e = env({ [P.v2.main]: t2(stateB), [P.v1.main]: v1Text });
  const r = await load(e);
  assert.equal(r.status, 'ok');
  assert.equal(r.source, 'v2');
  same(r.state, stateB);
  assert.equal(e.ctl.mut, 0);
});

test('表の2：本体が壊れている・版が新しい・形が違う → blocked（v1 の正しい本体があっても v1 へ戻らない。何も書かない）', async () => {
  const cases = [
    ['{not json', 'invalid'],
    ['', 'invalid'],
    [JSON.stringify({ version: 2, places: 'x', links: [], events: [] }), 'invalid'],
    [JSON.stringify({ version: 1, places: [], links: [], events: [] }), 'invalid'], // v2 のファイルに v1 の中身
    [JSON.stringify({ ...stateB, version: 3 }), 'newer_version'],
    [JSON.stringify({ ...stateB, notes: [{ id: 'x' }] }), 'invalid'], // 新しい4配列の行の必須の欄が欠ける（捨てない）
  ];
  for (const [text, reason] of cases) {
    const e = env({ [P.v2.main]: text, [P.v1.main]: v1Text, [P.v2.bak]: t2(stateA) });
    const before = e.snapshot();
    const r = await load(e);
    assert.equal(r.status, 'blocked', text.slice(0, 30));
    assert.equal(r.reason, reason, text.slice(0, 30));
    assert.deepEqual(e.snapshot(), before);
    assert.equal(e.ctl.mut, 0);
  }
});

test('表の3：本体が無く .tmp が読める → ok（tmp から復旧）／表の4：.tmp の版が新しい → blocked', async () => {
  const e = env({ [P.v2.tmp]: t2(stateB), [P.v2.bak]: t2(stateA), [P.v1.main]: v1Text });
  const r = await load(e);
  assert.equal(r.status, 'ok');
  assert.equal(r.source, 'v2_tmp');
  same(r.state, stateB);
  assert.equal(e.ctl.mut, 0);

  const e2 = env({ [P.v2.tmp]: JSON.stringify({ ...stateB, version: 9 }), [P.v2.bak]: t2(stateA), [P.v1.main]: v1Text });
  const r2 = await load(e2);
  assert.deepEqual([r2.status, r2.reason], ['blocked', 'newer_version']);
  assert.equal(e2.ctl.mut, 0);
});

test('表の5：本体が無く、.tmp は無い／壊れている、.bak が読める → ok（bak から復旧）', async () => {
  for (const tmp of [undefined, '{broken']) {
    const files = { [P.v2.bak]: t2(stateA), [P.v1.main]: v1Text };
    if (tmp !== undefined) files[P.v2.tmp] = tmp;
    const e = env(files);
    const r = await load(e);
    assert.equal(r.status, 'ok');
    assert.equal(r.source, 'v2_bak');
    same(r.state, stateA);
    assert.equal(e.ctl.mut, 0);
  }
});

test('表の6：本体が無く .bak があるが読めない・版が新しい → blocked（正しい v1 があっても v1 から作り直さない：J-2 の3つ目）', async () => {
  for (const [bak, reason] of [['{broken', 'invalid'], [JSON.stringify({ ...stateA, version: 5 }), 'newer_version']]) {
    const e = env({ [P.v2.bak]: bak, [P.v1.main]: v1Text });
    const before = e.snapshot();
    const r = await load(e);
    assert.deepEqual([r.status, r.reason], ['blocked', reason]);
    assert.deepEqual(e.snapshot(), before);
    assert.equal(e.ctl.mut, 0);
  }
});

test('表の7：v2 が全部無い・.tmp だけ壊れている → v1 から移行し v2 を保存する。v1 のファイルは1バイトも変わらない（J-1・J-4）', async () => {
  for (const extra of [{}, { [P.v2.tmp]: '{broken first save' }]) {
    const e = env({ [P.v1.main]: v1Text, ...extra });
    const r = await load(e);
    assert.equal(r.status, 'ok');
    assert.equal(r.source, 'v1');
    assert.equal(r.migrationSaved, true);
    same(r.state, stateA);
    // v2 が保存された（次の読み込みは v2 から）
    same(JSON.parse(e.files.get(P.v2.main).text), stateA);
    assert.equal(e.files.get(P.v1.main).text, v1Text);
    const r2 = await load(e);
    assert.equal(r2.source, 'v2');
    same(r2.state, stateA);
  }
});

test('J-1：v1 の本体だけ・.tmp だけ・.bak だけ → 移行される（v1 のファイルは変わらない）', async () => {
  for (const key of ['main', 'tmp', 'bak']) {
    const e = env({ [P.v1[key]]: v1Text });
    const r = await load(e);
    assert.equal(r.status, 'ok', key);
    same(r.state, stateA);
    assert.equal(e.files.get(P.v1[key]).text, v1Text);
    for (const other of ['main', 'tmp', 'bak']) if (other !== key) assert.equal(e.files.has(P.v1[other]), false);
  }
});

test('J-1：壊れた v1・版 3 の v1 → blocked（何も書かない）。今の読み込みが empty に丸めていた「壊れた .tmp・.bak だけ」も blocked(invalid)', async () => {
  const cases = [
    [{ [P.v1.main]: '{broken' }, 'invalid'],
    [{ [P.v1.main]: JSON.stringify({ ...v1State, version: 3 }) }, 'newer_version'],
    [{ [P.v1.tmp]: '{broken' }, 'invalid'], // 本体が無く、壊れた .tmp だけ（今は empty を返していた）
    [{ [P.v1.bak]: '{broken' }, 'invalid'],
    [{ [P.v1.tmp]: '{broken', [P.v1.bak]: '{broken' }, 'invalid'],
    [{ [P.v1.tmp]: JSON.stringify({ ...v1State, version: 3 }), [P.v1.bak]: v1Text }, 'newer_version'], // 新しい版の .tmp は、正しい .bak があっても blocked（今と同じ）
    [{ [P.v1.main]: '{broken', [P.v1.bak]: v1Text }, 'invalid'], // 本体が壊れていれば .bak に頼らない（今と同じ）
  ];
  for (const [files, reason] of cases) {
    const e = env(files);
    const before = e.snapshot();
    const r = await load(e);
    assert.deepEqual([r.status, r.reason], ['blocked', reason], JSON.stringify(Object.keys(files)));
    assert.deepEqual(e.snapshot(), before);
    assert.equal(e.ctl.mut, 0);
  }
});

test('v1 の本体が無く .tmp が壊れていても .bak が読めれば移行される（今の読み込みの順を保つ）', async () => {
  const e = env({ [P.v1.tmp]: '{broken', [P.v1.bak]: v1Text });
  const r = await load(e);
  assert.equal(r.status, 'ok');
  same(r.state, stateA);
  assert.equal(e.files.get(P.v1.tmp).text, '{broken'); // v1 は触らない
});

test('empty は「v1・v2 の本体・.tmp・.bak が全部無い時」だけ（何も書かない）。壊れた v2 の .tmp だけが残る時は blocked(invalid)（INV-23）', async () => {
  const e = env();
  const r = await load(e);
  assert.equal(r.status, 'empty');
  same(r.state, V2.EMPTY_PROPLUS_STATE_V2);
  assert.equal(e.ctl.mut, 0);
  // 設計書の表の 7 の文言（壊れた .tmp ＝まだ保存していない）と INV-23（壊れたものがあれば empty に丸めない）が食い違う所。INV-23 を取る
  const e2 = env({ [P.v2.tmp]: '{torn' });
  const r2 = await load(e2);
  assert.deepEqual([r2.status, r2.reason], ['blocked', 'invalid']);
  assert.equal(e2.ctl.mut, 0);
});

test('読み取りの失敗は6つのどのファイルでも blocked(read_error)（empty にしない・v1 へ戻らない・何も書かない）', async () => {
  for (const failing of SIX) {
    for (const files of [{}, { [P.v1.main]: v1Text }, { [P.v2.main]: t2(stateA) }, { [P.v2.bak]: t2(stateA), [P.v1.main]: v1Text }]) {
      const e = env(files);
      e.ctl.failRead.add(failing);
      const before = e.snapshot();
      const r = await load(e);
      // 失敗したファイルを読む前に結果が決まる組（先の行で ok になる）は、その結果。読んだなら read_error。empty にはならない
      assert.notEqual(r.status, 'empty', `${failing}`);
      if (r.status === 'blocked') assert.equal(r.reason, 'read_error');
      if (r.status === 'ok') assert.equal(r.source === 'v1' ? e.files.has(P.v2.main) : true, true);
      if (r.status === 'blocked') {
        assert.deepEqual(e.snapshot(), before);
        assert.equal(e.ctl.mut, 0);
      }
    }
  }
});

test('v1 の本体が読み取りの失敗なら、v2 が無い時は blocked(read_error)（empty にして v2 を作らない）', async () => {
  const e = env({ [P.v1.main]: v1Text });
  e.ctl.failRead.add(P.v1.main);
  const r = await load(e);
  assert.deepEqual([r.status, r.reason], ['blocked', 'read_error']);
  assert.equal(e.files.has(P.v2.main), false);
  assert.equal(e.ctl.mut, 0);
});

test('J-3：v2 の保存に失敗しても、移行した状態を使う（migrationSaved: false）。v1 は残り、次の起動で同じ v1 から同じ状態ができる', async () => {
  const e = env({ [P.v1.main]: v1Text });
  e.ctl.crashAt = { n: 2, mode: 'throw' }; // 1: mkdir・2: .tmp の書き込み
  const r = await load(e);
  assert.equal(r.status, 'ok');
  assert.equal(r.migrationSaved, false);
  same(r.state, stateA);
  assert.equal(e.files.get(P.v1.main).text, v1Text);
  assert.equal(e.files.has(P.v2.main), false);
  const r2 = await load(e);
  assert.equal(r2.status, 'ok');
  same(r2.state, stateA);
});

// ─── 保存（3段） ─────────────────────────────────────────────────────────────────

test('保存：assertSerializableV2 が ok でない状態は、.tmp も書かずに投げる（何も書かない）', async () => {
  const bad = { ...stateA, places: [{ ...stateA.places[0], lat: Number.NaN }] };
  for (const s of [bad, { ...stateA, places: [{ ...stateA.places[0], lat: Number.POSITIVE_INFINITY }] }, { ...stateA, version: 1 }]) {
    const e = env({ [P.v2.main]: t2(stateA) });
    const before = e.snapshot();
    await assert.rejects(() => C.saveProPlusStateV2(e.io, L, s), (err) => err instanceof C.ProPlusSaveError && err.kind === 'not_serializable');
    assert.equal(e.ctl.mut, 0);
    assert.deepEqual(e.snapshot(), before);
  }
});

test('保存の手順：①.tmp ②読み直し ③本体→.bak ④.tmp→本体。初回は .bak を作らない。.bak には直前の本体が残る', async () => {
  const e = env();
  await C.saveProPlusStateV2(e.io, L, stateA);
  assert.deepEqual(e.ctl.log, [`mkdir ${L.dir}`, `write ${P.v2.tmp}`, `move ${P.v2.tmp} -> ${P.v2.main}`]);
  assert.equal(e.files.has(P.v2.bak), false);
  e.resetCount();
  await C.saveProPlusStateV2(e.io, L, stateB);
  assert.deepEqual(e.ctl.log, [`mkdir ${L.dir}`, `write ${P.v2.tmp}`, `move ${P.v2.main} -> ${P.v2.bak}`, `move ${P.v2.tmp} -> ${P.v2.main}`]);
  same(JSON.parse(e.files.get(P.v2.main).text), stateB);
  same(JSON.parse(e.files.get(P.v2.bak).text), stateA);
  assert.equal(e.files.has(P.v2.tmp), false);
});

test('保存：読み直しが違えば（書いたものが読めない）投げ、書いた .tmp を消す。本体・.bak は無傷', async () => {
  const e = env({ [P.v2.main]: t2(stateA), [P.v2.bak]: t2(stateA) });
  const realWrite = e.io.writeText;
  e.io.writeText = async (p, text) => realWrite(p, text.slice(0, text.length - 3)); // 書いたものが欠ける
  await assert.rejects(() => C.saveProPlusStateV2(e.io, L, stateB), (err) => err instanceof C.ProPlusSaveError && err.kind === 'verify_failed');
  assert.equal(e.files.has(P.v2.tmp), false);
  same(JSON.parse(e.files.get(P.v2.main).text), stateA);
  assert.equal(e.files.has(P.v2.bak), true);
});

test('保存：書き込みが（落ちずに）投げた時は書きかけの .tmp を消す。次の起動で blocked にならない', async () => {
  const e = env();
  e.ctl.crashAt = { n: 2, mode: 'throw' };
  await assert.rejects(() => C.saveProPlusStateV2(e.io, L, stateA));
  assert.equal(e.files.has(P.v2.tmp), false);
  const r = await load(e);
  assert.equal(r.status, 'empty');
});

test('保存：.tmp から復旧した後（本体が無い）の保存は、唯一の写しの .tmp を書き潰す前に本体へ移す', async () => {
  const e = env({ [P.v2.tmp]: t2(stateB) });
  await C.saveProPlusStateV2(e.io, L, stateC);
  assert.equal(e.ctl.log[1], `move ${P.v2.tmp} -> ${P.v2.main}`);
  same(JSON.parse(e.files.get(P.v2.main).text), stateC);
  same(JSON.parse(e.files.get(P.v2.bak).text), stateB);
});

// ─── 保存の途中で落とす総当たり（J-1〜J-4） ─────────────────────────────────────────────

function jsonEq(a, b) {
  return JSON.stringify(JSON.parse(JSON.stringify(a))) === JSON.stringify(JSON.parse(JSON.stringify(b)));
}

const SAVE_SCENARIOS = [
  { name: '初めての保存（何も無い）', files: {}, prev: null, next: stateA },
  { name: '2回目の保存（本体のみ）', files: { [P.v2.main]: t2(stateA) }, prev: stateA, next: stateB },
  { name: '3回目の保存（本体と .bak）', files: { [P.v2.main]: t2(stateB), [P.v2.bak]: t2(stateA) }, prev: stateB, next: stateC },
  { name: '.tmp から復旧した後の保存', files: { [P.v2.tmp]: t2(stateB), [P.v2.bak]: t2(stateA) }, prev: stateB, next: stateC },
  { name: '.bak から復旧した後の保存', files: { [P.v2.bak]: t2(stateB) }, prev: stateB, next: stateC },
  { name: '壊れた .tmp が残る本体ありの保存', files: { [P.v2.main]: t2(stateB), [P.v2.tmp]: '{torn' }, prev: stateB, next: stateC },
];

async function countMutations(setup, action) {
  const e = env(setup);
  await action(e);
  return e.ctl.mut;
}

let saveCases = 0;
let saveBlockedFirstSaveTorn = 0;

test('J-1・J-3・J-4（保存）：保存のどの書き込みで・どの落ち方で落としても、次の読み込みは前の状態か新しい状態の ok（失われたデータなし）。さらに続けて保存できる', async (t) => {
  for (const sc of SAVE_SCENARIOS) {
    const total = await countMutations(sc.files, (e) => C.saveProPlusStateV2(e.io, L, sc.next));
    assert.ok(total >= 3, `${sc.name}: ${total}`);
    for (let n = 1; n <= total; n++) {
      for (const mode of CRASH_MODES) {
        const e = env(sc.files);
        e.ctl.crashAt = { n, mode };
        let threw = false;
        try {
          await C.saveProPlusStateV2(e.io, L, sc.next);
        } catch {
          threw = true;
        }
        e.revive();
        saveCases++;
        const r = await load(e);
        const label = `${sc.name} n=${n} ${mode} threw=${threw} → ${r.status}${r.reason ?? ''}/${r.source ?? ''}`;
        if (sc.prev === null) {
          // 初めての保存：何も無い（empty）か、新しい状態。書きかけの .tmp だけが残る時は blocked(invalid)（INV-23。PX-06 で消せる）
          if (r.status === 'blocked') {
            assert.equal(r.reason, 'invalid', label);
            assert.equal(mode, 'torn', label);
            saveBlockedFirstSaveTorn++;
          } else if (r.status === 'ok') assert.ok(jsonEq(r.state, sc.next), label);
          else assert.equal(r.status, 'empty', label);
        } else {
          assert.equal(r.status, 'ok', label);
          assert.ok(jsonEq(r.state, sc.prev) || jsonEq(r.state, sc.next), label);
          // 続けて普通に保存できる（唯一の写しを壊していない）
          await C.saveProPlusStateV2(e.io, L, stateC);
          const r2 = await load(e);
          assert.equal(r2.status, 'ok', label);
          assert.ok(jsonEq(r2.state, stateC), label);
        }
      }
    }
  }
  assert.ok(saveCases >= 100, `総当たりの件数 ${saveCases}`);
  t.diagnostic(`[W-13 J-1/J-3/J-4 保存の総当たり] 場面 ${SAVE_SCENARIOS.length} × 書き込み位置 × 落とし方 ${CRASH_MODES.length} = ${saveCases} 件。うち blocked(invalid)（初回の .tmp が半端に残る）${saveBlockedFirstSaveTorn} 件`);
});

test('J-1・J-3・J-4（移行）：v1 → v2 の移行の保存のどこで落としても、次の読み込みは v1 と同じ内容の ok。v1 のファイルは1バイトも変わらない', async (t) => {
  const setups = [
    { [P.v1.main]: v1Text },
    { [P.v1.tmp]: v1Text },
    { [P.v1.bak]: v1Text },
    { [P.v1.main]: v1Text, [P.v1.bak]: v1Text },
    { [P.v1.main]: v1Text, [P.v2.tmp]: '{broken first save' },
  ];
  let cases = 0;
  for (const files of setups) {
    const total = await countMutations(files, (e) => load(e));
    assert.ok(total >= 3);
    for (let n = 1; n <= total; n++) {
      for (const mode of CRASH_MODES) {
        const e = env(files);
        const v1Before = Object.fromEntries(Object.entries(files).filter(([k]) => k.includes('proplus-v1')));
        e.ctl.crashAt = { n, mode };
        let first;
        try {
          first = await load(e);
        } catch {
          first = null;
        }
        e.revive();
        cases++;
        const label = `${Object.keys(files).join('+')} n=${n} ${mode}`;
        if (first && first.status === 'ok') assert.ok(jsonEq(first.state, stateA), label); // 保存に失敗しても移行した状態を使う
        const r = await load(e);
        assert.equal(r.status, 'ok', label);
        assert.ok(jsonEq(r.state, stateA), label);
        for (const [k, v] of Object.entries(v1Before)) assert.equal(e.files.get(k)?.text, v, `${label} v1 ${k}`);
        // v1 のファイルが増えも減りもしない
        assert.deepEqual([...e.files.keys()].filter((k) => k.includes('proplus-v1')).sort(), Object.keys(v1Before).sort(), label);
      }
    }
  }
  assert.ok(cases >= 60, `移行の総当たりの件数 ${cases}`);
  t.diagnostic(`[W-13 J-1/J-3/J-4 移行の総当たり] 場面 ${setups.length} × 書き込み位置 × 落とし方 ${CRASH_MODES.length} = ${cases} 件（全件 ok・内容一致・v1 不変）`);
});

// ─── PX-06（J-7） ─────────────────────────────────────────────────────────────────

function deleteSetup() {
  const e = env({
    [P.v1.main]: v1Text, [P.v1.tmp]: v1Text, [P.v1.bak]: v1Text,
    [P.v2.main]: t2(stateB), [P.v2.tmp]: t2(stateB), [P.v2.bak]: t2(stateA),
    'file:///doc/proplus/attachments/a1.png': 'img', 'file:///doc/proplus/attachments/b1.pdf.part': 'part',
    'file:///doc/photos/p1.jpg': 'PHOTO', 'file:///doc/SQLite/travelrate.db': 'DB', 'file:///doc/proplus/other.txt': 'KEEP',
  });
  e.kvStore.set(C.PROPLUS_KV_KEYS.notifications, JSON.stringify({ r1: { osId: 'os1', fireAt: '2026-12-10T00:00:00.000Z' }, r2: { osId: 'os2', fireAt: '2026-12-11T00:00:00.000Z' } }));
  e.kvStore.set(C.PROPLUS_KV_KEYS.watchOps, JSON.stringify(['op1', 'op2']));
  e.kvStore.set('home_currency_v1', 'JPY'); // 関係の無い kv は消さない
  return e;
}

function deleteDeps(e, calls, access = 'full') {
  return {
    io: e.io, kv: e.kv, layout: L, access, now: () => new Date('2026-12-03T00:00:00.000Z'),
    hooks: {
      cancelNotifications: async (c) => { calls.cancel.push(c.map((x) => x.reminderId).join(',')); },
      replaceProjection: async (s) => { calls.projection.push(s); },
      clearWatchData: async () => { calls.watch++; },
    },
  };
}
const newCalls = () => ({ cancel: [], projection: [], watch: 0 });

function assertAllGone(e, label) {
  for (const p of SIX) assert.equal(e.files.has(p), false, `${label} ${p}`);
  assert.deepEqual([...e.files.keys()].filter((k) => k.includes('/attachments/')), [], label);
  assert.equal(e.kvStore.has(C.PROPLUS_KV_KEYS.notifications), false, label);
  assert.equal(e.kvStore.has(C.PROPLUS_KV_KEYS.watchOps), false, label);
  assert.equal(e.kvStore.has(C.PROPLUS_KV_KEYS.deletePending), false, label);
}
function assertKept(e, label) {
  assert.equal(e.files.get('file:///doc/photos/p1.jpg')?.text, 'PHOTO', label);
  assert.equal(e.files.get('file:///doc/SQLite/travelrate.db')?.text, 'DB', label);
  assert.equal(e.files.get('file:///doc/proplus/other.txt')?.text, 'KEEP', label);
  assert.equal(e.kvStore.get('home_currency_v1'), 'JPY', label);
}

test('PX-06：手順 1〜7 の順で消し、旅行・記録・写真（photos/・travelrate.db）と関係の無い kv は残る。通知の取り消しの計画・射影・Watch の差し込み口が呼ばれる', async () => {
  const e = deleteSetup();
  const calls = newCalls();
  await C.deleteAllProPlusFiles(deleteDeps(e, calls));
  assertAllGone(e, 'done');
  assertKept(e, 'done');
  assert.deepEqual(e.ctl.log.filter((l) => l.startsWith('remove') || l.startsWith('kv.')), [
    'kv.set proplus_delete_pending_v1',
    `remove ${P.v1.tmp}`, `remove ${P.v1.bak}`, `remove ${P.v1.main}`,
    `remove ${P.v2.tmp}`, `remove ${P.v2.bak}`, `remove ${P.v2.main}`,
    `remove ${L.attachmentsDir}`,
    'kv.remove proplus_notifications_v1', 'kv.remove proplus_watch_ops_v1', 'kv.remove proplus_delete_pending_v1',
  ]);
  assert.deepEqual(calls.cancel, ['r1,r2']);
  assert.equal(calls.watch, 1);
  assert.equal(calls.projection.length, 1);
  // PX-06 の後は、アクセスが full なら空で locked: false
  assert.equal(calls.projection[0].locked, false);
  assert.deepEqual([calls.projection[0].events, calls.projection[0].reminders, calls.projection[0].packing.items, calls.projection[0].shopping.items], [[], [], [], []]);
  const after = await load(e);
  assert.equal(after.status, 'empty');
});

test('PX-06：アクセスが read_only なら、PX-06 の後の射影は locked: true（いつも locked ではなく projectionWriteMode に従う）', async () => {
  const e = deleteSetup();
  const calls = newCalls();
  await C.deleteAllProPlusFiles(deleteDeps(e, calls, 'read_only'));
  assert.equal(calls.projection[0].locked, true);
  assert.equal(calls.projection[0].lockedReason, 'expired_view_only');
});

test('PX-06：印を書けなければ何も消さない', async () => {
  const e = deleteSetup();
  const before = e.snapshot();
  e.ctl.crashAt = { n: 1, mode: 'throw' };
  await assert.rejects(() => C.deleteAllProPlusFiles(deleteDeps(e, newCalls())));
  assert.deepEqual(e.snapshot(), before);
});

test('J-7：PX-06 のどの書き込み・削除でどう落としても、次の起動（印の続き → 読み込み）で empty。全ファイル・kv が無く、移行し直し・.tmp・.bak からデータが戻らない', async (t) => {
  const dry = deleteSetup();
  await C.deleteAllProPlusFiles(deleteDeps(dry, newCalls()));
  const total = dry.ctl.mut;
  assert.equal(total, 11);
  let cases = 0;
  let notStarted = 0;
  for (let n = 1; n <= total; n++) {
    for (const mode of ['before', 'after', 'throw', 'torn', 'move_dest_deleted']) {
      const e = deleteSetup();
      const original = e.snapshot();
      e.ctl.crashAt = { n, mode };
      try {
        await C.deleteAllProPlusFiles(deleteDeps(e, newCalls()));
      } catch {
        // 落ちた・失敗した
      }
      e.revive();
      cases++;
      const label = `n=${n} ${mode}`;
      // 並びの不変条件：v2 の本体が無い時は、v1 は全部消えている（v2 を先に消して落ちると v1 から戻るため）
      if (!e.files.has(P.v2.main)) for (const p of [P.v1.main, P.v1.tmp, P.v1.bak]) assert.equal(e.files.has(p), false, `${label} order ${p}`);
      // v2 の本体が残っている間は、.tmp・.bak も（本体を最後に消す）… の逆：本体が無い時に tmp・bak だけが残ることは無い
      if (!e.files.has(P.v2.main)) for (const p of [P.v2.tmp, P.v2.bak]) assert.equal(e.files.has(p), false, `${label} order ${p}`);

      const hasMarker = e.kvStore.has(C.PROPLUS_KV_KEYS.deletePending);
      const calls = newCalls();
      const resumed = await C.resumeProPlusDelete(deleteDeps(e, calls));
      if (!hasMarker && JSON.stringify(e.snapshot()) === JSON.stringify(original)) {
        // 印を書く前に落ちた：何も消えていない。次の起動は何もせず、データはそのまま読める（利用者はもう一度削除を頼める）
        assert.equal(resumed, 'none', label);
        const r = await load(e);
        assert.equal(r.status, 'ok', label);
        assert.ok(jsonEq(r.state, stateB), label);
        notStarted++;
        continue;
      }
      assert.ok(resumed === 'resumed' || (!hasMarker && resumed === 'none'), `${label} ${resumed}`);
      const r = await load(e);
      assert.equal(r.status, 'empty', label);
      assertAllGone(e, label);
      assertKept(e, label);
    }
  }
  assert.ok(cases >= 50, `PX-06 の総当たりの件数 ${cases}`);
  t.diagnostic(`[W-13 J-7 PX-06 の総当たり] 書き込み・削除 ${total} か所 × 落とし方 5 = ${cases} 件（全件：印の続きの後 empty・全ファイルと kv が無い・写真と DB が残る。印の前に落ちて何も消えなかったもの ${notStarted} 件はデータが無傷）`);
});

test('PX-06 の続き：印が読めない値（JSON でない・形が違う）なら何も消さず・書かない', async () => {
  for (const raw of ['not json', '{}', '[]', JSON.stringify({ startedAt: 5 }), 'null']) {
    const e = deleteSetup();
    e.kvStore.set(C.PROPLUS_KV_KEYS.deletePending, raw);
    const before = e.snapshot();
    assert.equal(await C.resumeProPlusDelete(deleteDeps(e, newCalls())), 'none');
    assert.deepEqual(e.snapshot(), before);
    assert.equal(e.ctl.mut, 0);
  }
  // 第2.3版（M-3 の b）：kv の読み取りの**例外**は「印なし」ではなく「分からない」（`unreadable`。呼び手はデータを使わせない）。何も書かない・消さない
  const e = deleteSetup();
  e.ctl.failKvGet = true;
  assert.equal(await C.resumeProPlusDelete(deleteDeps(e, newCalls())), 'unreadable');
  assert.equal(e.ctl.mut, 0);
});

test('PX-06 の続き：印が無ければ何も書かない（起動の時の読み込みの前）', async () => {
  const e = deleteSetup();
  assert.equal(await C.resumeProPlusDelete(deleteDeps(e, newCalls())), 'none');
  assert.equal(e.ctl.mut, 0);
});

test('attachments/ を消してよい場所の判定：…/proplus/attachments/ だけ（proplus/ 自体・Web の空文字は消さない）', () => {
  assert.equal(C.isSafeAttachmentsDir(L), true);
  assert.equal(C.isSafeAttachmentsDir({ ...L, attachmentsDir: '' }), false);
  assert.equal(C.isSafeAttachmentsDir({ ...L, attachmentsDir: 'file:///doc/' }), false);
  assert.equal(C.isSafeAttachmentsDir({ ...L, attachmentsDir: 'file:///doc/proplus/' }), false);
  assert.equal(C.isSafeAttachmentsDir({ ...L, attachmentsDir: 'file:///doc/proplus/attachments/../' }), false);
});

test('kv の通知の控えの読み方：形の合う項目だけ（読めない値は空）', () => {
  assert.deepEqual(C.parseScheduledMap(null), {});
  assert.deepEqual(C.parseScheduledMap('x'), {});
  assert.deepEqual(C.parseScheduledMap('[]'), {});
  assert.deepEqual(C.parseScheduledMap(JSON.stringify({ a: { osId: 'o', fireAt: 'f' }, b: { osId: 1 }, c: null })), { a: { osId: 'o', fireAt: 'f' } });
});

// ─── 移行の保存の前の見直し（HD-04a の再検品の小・probe4） ─────────────────────────────

const { makeFaultEnv } = await import('./proplus-fault-io.mjs');

/** 本体に新しい状態・版 1 も残っている端末 */
function migrationEnv() {
  const e = makeFaultEnv();
  e.put(P.v2.main, t2(stateC));
  e.put(P.v1.main, v1Text);
  return e;
}

test('probe4：本体の exists が 1 回だけ「無い」と答えても、版 1 で書き潰さない（blocked read_error・何も書かない）。読み直せば本体が読める', async () => {
  const e = migrationEnv();
  e.st.faults = [{ op: 'exists', nth: 1, mode: 'lie' }];
  const before = e.snap();
  const r = await C.loadProPlusStateV2(e.io, L);
  assert.deepEqual([r.status, r.reason], ['blocked', 'read_error']);
  assert.equal(e.st.muts.length, 0);
  assert.deepEqual(e.snap(), before);
  e.revive();
  const again = await C.loadProPlusStateV2(e.io, L);
  assert.equal(again.source, 'v2');
  same(again.state, stateC);
});

test('見直し：本体・.bak が在る・確かめる exists が投げる、のどれでも何も書かない。版 1 だけの端末は今まで通り移行する', async () => {
  // 読み込みの順は v2 の本体 → .tmp → .bak → v1。3 回目の exists が .bak、その後の v1 の本体が 4 回目、見直しは 5・6 回目
  const cases = [
    ['.bak が最初だけ見えない', { [P.v2.bak]: t2(stateC) }, { op: 'exists', nth: 3, mode: 'lie' }],
    ['見直しの本体が投げる', {}, { op: 'exists', nth: 5, mode: 'throw-before' }],
    ['見直しの .bak が投げる', {}, { op: 'exists', nth: 6, mode: 'throw-before' }],
  ];
  for (const [name, files, fault] of cases) {
    const e = makeFaultEnv();
    for (const [p, text] of Object.entries({ [P.v1.main]: v1Text, ...files })) e.put(p, text);
    e.st.faults = [fault];
    const r = await C.loadProPlusStateV2(e.io, L);
    assert.ok(e.st.faultHit, name);
    assert.deepEqual([r.status, r.reason], ['blocked', 'read_error'], name);
    assert.equal(e.st.muts.length, 0, name);
  }
  const e = makeFaultEnv();
  e.put(P.v1.main, v1Text);
  const r = await C.loadProPlusStateV2(e.io, L);
  assert.deepEqual([r.status, r.source, r.migrationSaved], ['ok', 'v1', true]);
  assert.equal(e.files.has(P.v2.main), true);
});

test('見直し：.tmp が正しい版・新しい版なら何も書かない（exists が 1 回だけ「無い」と答えた）。読み直せば本当の状態になる。壊れた .tmp では止めない', async () => {
  // 3 回目までは v2 の本体 → .tmp → .bak。2 回目が .tmp
  for (const [name, text, next] of [['正しい版', t2(stateC), ['ok', 'v2_tmp']], ['新しい版', t2({ ...stateC, version: 9 }), ['blocked', 'newer_version']]]) {
    const e = makeFaultEnv();
    e.put(P.v1.main, v1Text);
    e.put(P.v2.tmp, text);
    e.st.faults = [{ op: 'exists', nth: 2, mode: 'lie' }];
    const before = e.snap();
    const r = await C.loadProPlusStateV2(e.io, L);
    assert.deepEqual([r.status, r.reason], ['blocked', 'read_error'], name);
    assert.equal(e.st.muts.length, 0, name);
    assert.deepEqual(e.snap(), before, name);
    e.revive();
    const again = await C.loadProPlusStateV2(e.io, L);
    assert.deepEqual([again.status, again.source ?? again.reason], next, name);
  }
  for (const text of ['{x', JSON.stringify({ version: 2, places: 'x', links: [], events: [] })]) {
    const e = makeFaultEnv();
    e.put(P.v1.main, v1Text);
    e.put(P.v2.tmp, text);
    const r = await C.loadProPlusStateV2(e.io, L);
    assert.deepEqual([r.status, r.source, r.migrationSaved], ['ok', 'v1', true], text);
  }
  // 見直しの .tmp の確かめが投げる（7 回目の exists）
  const e = makeFaultEnv();
  e.put(P.v1.main, v1Text);
  e.st.faults = [{ op: 'exists', nth: 7, mode: 'throw-before' }];
  const r = await C.loadProPlusStateV2(e.io, L);
  assert.ok(e.st.faultHit?.args[0] === P.v2.tmp);
  assert.deepEqual([r.status, r.reason, e.st.muts.length], ['blocked', 'read_error', 0]);
});
