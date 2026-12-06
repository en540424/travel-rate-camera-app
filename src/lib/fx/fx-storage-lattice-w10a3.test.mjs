/**
 * W-10a3 中-F：設定の書き込みのレーンの**全部の順**（偽の置き場・偽のタイマー）。
 *
 * W-10a2 の確認の検品が、本物の `createFxStorage` へ「読み・書き・届く・返る・失敗・打ち切り」を 1 つずつ進めて、取り消しが消える道を見つけた（`d26b185`）。
 * 道具は `tools/test-helpers/fx-lattice-w10a3.mjs`（src の外。W-09 の動的 import の数に入れない）。操作は R（取り消し）・C（同意）・P（定期更新）・Q（同意と選択を 1 回で書く）。
 *
 * 見る線：
 *  - **S**（この試験の主眼）：最後の同意の操作が取り消しなら、同意の状態・設定・読み直しの全部が「同意なし」。どの時点でも・終わりの状態でも **0 件**
 *    （`d26b185` では 3 操作の全部の順で 165 道：RRP・CRP・PRP。S の節は読みだけで、通信・旅行への書き込みは読みの結果で決まる）
 *  - 逆向き（安全な側）：L／L2＝最後が同意で true を返したのに同意なし・F／F2＝同意が false を返したのに、その同意が効く（打ち切った同意が後から届く＝「届いた物が効く」は Human の決め）
 *    P＝最後が定期更新で true を返したのに置き場の値が違う・Q＝同意と選択を 1 回で書いた操作が true なのに片方が置き場に無い・H＝返らない操作
 *  - **R2**（置き場の線・小-28）：取り消しが true を返した後、置き場に同意が在る（出した順でない順で終わる置き場でだけ。出した順は 0）。数を固定する
 *  - 数は**固定**する（規則を変えたら、この数と `scripts/mutation-check.mjs` の変異・不変条件を見直す）。
 *
 * 書き直しを 1 本まで含む格子（節 79 万・約 90 秒）は `fx-storage-lattice-full-w10a3.test.mjs`（変異検査では流さない。全体の試験では流す）。
 *
 * 道の数え方：`extraSets` ＝ 台本の操作の数 + `extraSets` 個目から先の書き込み（書き直しが増やす分）は道を開かない。
 *  - `extraSets: 0`（書き直しの書き込みを含まない格子）：`d26b185` と**同じ格子**の見え方で、新旧の数を比べられる。新は全部の種類で旧以下
 *  - `extraSets: 1`（書き直しを 1 本まで含む）：S の 165 道が出る範囲。新しい実装は書き直しを多く出す（取り消しが最後なら新しい物が無くても書き直す）ので、
 *    格子そのものが大きい（節 32.7 万 → 79.0 万）。L・P の絶対の数は増えるが、1 節あたりの割合は下がる（L：2.8% → 1.5%）。割合も下に固定する
 */
import { execFile } from 'node:child_process';
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

/**
 * 格子は**別プロセス**で流す（`tools/test-helpers/fx-lattice-run-w10a3.mjs`）。node:test の中では promise の追跡で 10 倍以上遅くなる。
 * 全部を、試験の始まりで並べて走らせる（待つのは各試験の中）
 */
const RUNNER = fileURLToPath(new URL('../../../tools/test-helpers/fx-lattice-run-w10a3.mjs', import.meta.url));
function runLattice(cfg, timeoutMs = 280_000) {
  return new Promise((resolve, reject) => {
    execFile(process.execPath, [RUNNER, JSON.stringify(cfg)], { encoding: 'utf8', timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) reject(new Error(`格子の子プロセスが失敗：${err.message}\n${stderr}`));
      else resolve(JSON.parse(stdout.trim().split('\n').pop()));
    });
  });
}

const X = { deferGet: false, split: false, order: false };
const GS = { deferGet: true, split: true, order: false };
const sum = (c, k) => (c[`${k}/hang`] ?? 0) + (c[`${k}/benign`] ?? 0);
const noS = (c) => Object.keys(c).filter((k) => k === 'S' || k.startsWith('S/')).length === 0;

const RUN = {
  extra0: runLattice({ mode: 'dfs', len: 3, kinds: ['R', 'C', 'P'], opt: X, extraSets: 0 }),
  inOrder: runLattice({ mode: 'dfs', len: 3, kinds: ['R', 'C', 'P'], opt: { deferGet: false, split: false, order: true }, extraSets: 1 }),
  q2: runLattice({ mode: 'dfs', len: 2, kinds: ['R', 'C', 'P', 'Q'], opt: X, extraSets: 1 }),
  randQ: [1, 2, 3].map((seed) => runLattice({ mode: 'random', total: 20_000, seed, opt: GS, kinds: ['R', 'C', 'P', 'Q'] })),
  randRCP: [1, 2].map((seed) => runLattice({ mode: 'random', total: 20_000, seed, opt: GS, kinds: ['R', 'C', 'P'] })),
};
for (const v of Object.values(RUN)) for (const p of [v].flat()) p.catch(() => undefined);

/** 2026-12-06：取り消しは定期更新の欄も消す。始めの置き場が定期更新 true（has）の道で、取り消しを含む台本（PRP・RPP）の P が、始めが無い（none）道と同じ数に増えた（41→72・52→86。合わせて 1190→1255）。旧は、取り消しの書き込みが定期更新の欄を true のまま残していたので、道具の P の値（true）と偶然に重なって数えなかっただけ。
 *  正確には：has の RPP は 86 で none の RPP と同じ。has の PRP は 72（none の PRP は 86。has は始めに同意が在るので格子の形が違う）。旧の 41・52 は合計からの推定 */
const P_REVOKE_DROPS = 65;
/** 2026-12-06 の無作為の道（R・C・P・種つき・20000 本）の P と手の数。種つきで決まる値なので厳密に固定する */
const NEW_RANDOM_P = [{ P: 89, steps: 279_600 }, { P: 87, steps: 279_478 }];

/** `d26b185` の数（同じ道具・同じ設定で、旧の置き場に当てて数えた物。比べる基準） */
const BASE = {
  extra0: { nodes: 171_912, S: 90, L: 1068, L2: 960, P: 1218, F: 23_394, F2: 6995 },
  extra1: { nodes: 326_976, leaves: 320_320, S: 165, L: 9183, L2: 8187, P: 10_080, F: 42_539, F2: 13_358 },
  random: [
    // 種 1・2（kinds RCP・gs・20000 本）：S のほか L・P
    { seed: 1, steps: 277_503, S: 76, L: 122, P: 66 },
    { seed: 2, steps: 277_681, S: 68, L: 113, P: 63 },
  ],
};

test('全部の順（3 操作 R・C・P の全台本・書き直しの書き込みを含まない格子）：S は 0 件。逆向き・取りこぼしの数は d26b185 以下で、数を固定する', { timeout: 300_000 }, async () => {
  const r = await RUN.extra0;
  const c = r.counts;
  deepEqual(c, {
    'L/hang': 950, 'L/benign': 30, 'P/hang': 1255, 'L2/hang': 892, 'L2/benign': 30, R2: 842, 'R2/hang': 1540, 'R2/benign': 770,
    'F/benign': 12_958, 'F/hang': 8870, 'F2/hang': 4028, 'F2/benign': 2870,
  });
  equal(r.nodes, 167_384);
  equal(r.leaves, 159_324);
  // 最後が取り消しなのに、同意ありの読み：0（種類 S・S/hang・S/benign のどれも無い）
  ok(noS(c));
  // d26b185 以下（同じ格子）
  ok(sum(c, 'L') <= BASE.extra0.L, `L ${sum(c, 'L')} <= ${BASE.extra0.L}`);
  ok(sum(c, 'L2') <= BASE.extra0.L2);
  // P だけ、d26b185 より 65 道多い（2026-12-06：取り消しは定期更新の欄も消す。始めの置き場が定期更新 true（has）の道で、取り消しを含む台本（PRP・RPP）の P が、始めが無い（none）道と同じ数に増えた（41→72・52→86。合わせて 1190→1255）。旧は、取り消しの書き込みが定期更新の欄を true のまま残していたので、道具の P の値（true）と偶然に重なって数えなかっただけ）
  ok(sum(c, 'P') <= BASE.extra0.P + P_REVOKE_DROPS, `P ${sum(c, 'P')} <= ${BASE.extra0.P} + ${P_REVOKE_DROPS}`);
  ok(sum(c, 'F') <= BASE.extra0.F);
  ok(sum(c, 'F2') <= BASE.extra0.F2);
  ok(r.nodes <= BASE.extra0.nodes);
});

test('置き場の線（小-28）：置き場が出した順に終わるなら、取り消しが true を返した後に置き場に同意が在る道は 0（R2＝0）。S も 0。出した順でない置き場では R2 が出る（上の試験の数）', { timeout: 300_000 }, async () => {
  const r = await RUN.inOrder;
  const c = r.counts;
  equal(r.nodes, 124_790);
  ok(noS(c));
  equal(sum(c, 'R2') + (c.R2 ?? 0), 0, '出した順に終わる置き場では R2 は 0');
  deepEqual(Object.keys(c).sort(), ['F/benign', 'F/hang', 'F2/benign', 'F2/hang'], '出した順の置き場には、F・F2（打ち切った同意が後から効く＝Human の決め）以外が無い');
});

test('全部の順（2 操作 R・C・P・Q の全台本）：S は 0 件。Q（同意と選択を 1 回で書く）の取りこぼしの数を固定する', { timeout: 120_000 }, async () => {
  const r = await RUN.q2;
  const c = r.counts;
  deepEqual(c, {
    'L/hang': 48, 'L/benign': 24, 'P/hang': 48, 'P/benign': 24, 'Q/hang': 64, 'Q/benign': 32, R2: 40, 'R2/hang': 80, 'R2/benign': 60,
    'F/benign': 600, 'F/hang': 384, 'L2/hang': 80, 'L2/benign': 40, 'F2/hang': 144, 'F2/benign': 96,
  });
  equal(r.nodes, 4620);
  ok(noS(c));
});

test('無作為の道（読みの返りを遅らせる・書き込みが届くが返らない道も含む。操作 3〜5 個・R・C・P・Q・種つき）：S は 0 件', { timeout: 300_000 }, async () => {
  for (const [i, run] of RUN.randQ.entries()) {
    const r = await run;
    ok(noS(r.counts), `種 ${i + 1}：S は 0 件`);
    ok(r.steps > 250_000, `種 ${i + 1}：道を流した（${r.steps} 手）`);
  }
});

test('無作為の道（R・C・P。d26b185 と同じ種・同じ設定）：S は 0 件（d26b185 は 76・68 道）。L・P は 1 手あたりの割合が d26b185 と同じ', { timeout: 300_000 }, async () => {
  for (const [i, b] of BASE.random.entries()) {
    const r = await RUN.randRCP[i];
    const c = r.counts;
    equal(c.S ?? 0, 0, `種 ${b.seed}`);
    // 割合（1 手あたり）：新旧で同じ程度（旧の 1.3 倍を超えない）
    ok((c.L ?? 0) / r.steps <= (b.L / b.steps) * 1.3, `L の割合 種 ${b.seed}：${c.L}/${r.steps}`);
    // P は種ごとの数で厳密に固定する（2026-12-06：取り消しが定期更新の欄も消すので、始めが true の道の P も数えるようになった。
    // 種つきで決まった値：種 1＝89 道・279,600 手、種 2＝87 道・279,478 手。旧の割合のおよそ 1.34 倍・1.37 倍。確認の検品 2026-12-06）
    equal(c.P ?? 0, NEW_RANDOM_P[i].P, `P 種 ${b.seed}`);
    equal(r.steps, NEW_RANDOM_P[i].steps, `手の数 種 ${b.seed}`);
  }
});
