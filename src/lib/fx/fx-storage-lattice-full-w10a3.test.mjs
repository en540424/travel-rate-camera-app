/**
 * W-10a3 中-F：設定の書き込みのレーンの全部の順のうち、**書き直しを 1 本まで含む格子**（3 操作 R・C・P の全台本 × 初期の設定 2 種。節 79 万・約 90 秒）。
 * 短い格子・無作為の道・説明は `fx-storage-lattice-w10a3.test.mjs`。ここは変異検査（`scripts/fx-w10a3-mutation-check.mjs`）では流さない（遅いため）。
 * `d26b185` は、この格子で S（最後が取り消しなのに同意あり）が 165 道（RRP・CRP・PRP）。
 */
import { execFile } from 'node:child_process';
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

/** 格子は別プロセスで流す（`fx-storage-lattice-w10a3.test.mjs` の説明のとおり） */
const RUNNER = fileURLToPath(new URL('../../../tools/test-helpers/fx-lattice-run-w10a3.mjs', import.meta.url));
function runLattice(cfg, timeoutMs = 580_000) {
  return new Promise((resolve, reject) => {
    execFile(process.execPath, [RUNNER, JSON.stringify(cfg)], { encoding: 'utf8', timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) reject(new Error(`格子の子プロセスが失敗：${err.message}\n${stderr}`));
      else resolve(JSON.parse(stdout.trim().split('\n').pop()));
    });
  });
}

const X = { deferGet: false, split: false, order: false };
const sum = (c, k) => (c[`${k}/hang`] ?? 0) + (c[`${k}/benign`] ?? 0);
/** `d26b185` の数（同じ道具・同じ設定。比べる基準） */
const BASE = { nodes: 326_976, S: 165, L: 9183, L2: 8187, P: 10_080, F: 42_539, F2: 13_358 };

test('全部の順（3 操作の全台本・書き直しを 1 本まで含む格子）：S は 0 件（d26b185 は 165 道）。逆向き・取りこぼしの数を固定し、1 節あたりの割合は d26b185 より低い', { timeout: 600_000 }, async () => {
  const r = await runLattice({ mode: 'dfs', len: 3, kinds: ['R', 'C', 'P'], opt: X, extraSets: 1 });
  const c = r.counts;
  deepEqual(c, {
    'L/hang': 6287, 'L/benign': 2578, 'P/hang': 8224, 'P/benign': 2960, R2: 5121, 'R2/hang': 10_098, 'R2/benign': 6904,
    'L2/hang': 5479, 'L2/benign': 2438, 'F/benign': 23_287, 'F/hang': 17_616, 'F2/hang': 7292, 'F2/benign': 5919,
  });
  equal(r.nodes, 473_082);
  equal(r.leaves, 464_662);
  equal(Object.keys(c).filter((k) => k === 'S' || k.startsWith('S/')).length, 0, '最後が取り消しなのに同意あり：0');
  // 割合（1 節あたり）：旧より低い（L・L2・P・F）
  const rate = (n, nodes) => n / nodes;
  ok(rate(sum(c, 'L'), r.nodes) < rate(BASE.L, BASE.nodes), 'L の割合');
  ok(rate(sum(c, 'L2'), r.nodes) < rate(BASE.L2, BASE.nodes), 'L2 の割合');
  ok(rate(sum(c, 'P'), r.nodes) < rate(BASE.P, BASE.nodes), 'P の割合');
  ok(rate(sum(c, 'F'), r.nodes) < rate(BASE.F, BASE.nodes), 'F の割合');
  // L・L2 は絶対の数も旧（9183・8187）より少ない。P は旧（10,080）より多いが、割合は低い（W-10a3 の小-25・小-27 の直しの後の数。2026-12-06：取り消しが定期更新の欄も消す＝P は 10,458 → 11,184 道）
  ok(sum(c, 'L') <= BASE.L && sum(c, 'L2') <= BASE.L2);
  // R2（置き場の線）：取り消しが true を返した後、置き場に同意が在る。出した順でない順で終わる置き場でだけ起きる（出した順の置き場は 0＝短い格子の試験）。
  // 数は固定（終わりの状態：書き直しが書けない道 hang＝10,098・残りの書き込みを順に返す道 benign＝6,904。途中の窓＝5,121 節）
  ok(c.R2 > 0 && c['R2/hang'] > 0 && c['R2/benign'] > 0, 'R2 は出した順でない置き場で起き得る（0 ではない）。設計書 (12) に範囲を書いてある');
  // F・F2 は絶対の数も旧より少ない（届いた物が効く側。Human の決めの範囲）
  ok(sum(c, 'F') <= BASE.F);
});


test('全部の順（3 操作の全台本・書き直しを 2 本まで含む格子）：S は 0 件。節の数を固定する（小-25・小-27 の直しの前は 4,163,628 節）', { timeout: 600_000 }, async () => {
  const r = await runLattice({ mode: 'dfs', len: 3, kinds: ['R', 'C', 'P'], opt: X, extraSets: 2 });
  const c = r.counts;
  equal(r.nodes, 868_318);
  equal(r.leaves, 859_898);
  equal(Object.keys(c).filter((k) => k === 'S' || k.startsWith('S/')).length, 0, '最後が取り消しなのに同意あり：0');
  equal(sum(c, 'L'), 18_187);
  equal(sum(c, 'P'), 25_350); // 2026-12-06：取り消しが定期更新の欄も消す（22,998 → 25,350。始めが true の道の P が、始めが無い道と同じに数えられる）
  equal(c['R2/benign'], 14_463);
});
