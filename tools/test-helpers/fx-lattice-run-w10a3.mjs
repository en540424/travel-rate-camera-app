/**
 * 全部の順の格子を、**試験の外の別プロセス**で流す入口（W-10a3）。node:test の中では promise の追跡が入って 10 倍以上遅くなる（16 秒が 3 分以上）ため、
 * 試験（`fx-storage-lattice-*-w10a3.test.mjs`）はこの入口を子プロセスで動かし、標準出力の JSON の 1 行だけを読む。
 *
 *   node tools/test-helpers/fx-lattice-run-w10a3.mjs '{"mode":"dfs","len":3,"kinds":["R","C","P"],"opt":{"deferGet":false,"split":false,"order":false},"extraSets":0}'
 *   node tools/test-helpers/fx-lattice-run-w10a3.mjs '{"mode":"random","total":20000,"seed":1,"opt":{...},"kinds":["R","C","P","Q"]}'
 *
 * 出力：{ nodes, leaves, steps, counts }（counts は種類ごとの道の数。`S` が最後が取り消しなのに同意ありの道）
 */
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..', '..');
const { ST, NOW } = await import(pathToFileURL(resolve(root, 'src/lib/fx/fx-w09-kit.test.mjs')).href);
const { createLattice, countsOf } = await import('./fx-lattice-w10a3.mjs');

const cfg = JSON.parse(process.argv[2]);
const L = createLattice(ST, { now: NOW, flushTicks: cfg.flushTicks ?? 12 });
let out;
try {
  if (cfg.mode === 'dfs') {
    const r = await L.dfs({ len: cfg.len, kinds: cfg.kinds, opt: cfg.opt, extraSets: cfg.extraSets ?? 1, inits: cfg.inits, only: cfg.only ? new RegExp(cfg.only) : null });
    out = { nodes: r.nodes, leaves: r.leaves, counts: countsOf(r.found) };
  } else {
    const r = await L.random({ total: cfg.total, seed: cfg.seed, opt: cfg.opt, kinds: cfg.kinds });
    out = { steps: r.steps, counts: countsOf(r.found) };
  }
} finally {
  L.restore();
}
process.stdout.write(`${JSON.stringify(out)}\n`);
