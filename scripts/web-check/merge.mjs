// `run.mjs` を分けて流した結果をまとめる。流していない 言語×幅×画面 は「未実施」（合格にしない）。使い方は README.md
import fs from 'node:fs';
import path from 'node:path';

import { exitCodeOf, parseArgs, summarize } from './core.mjs';
import { APP_LANGUAGES } from './load.mjs';
import { SCREENS, UNSUPPORTED } from './screens.mjs';

let args;
try {
  args = parseArgs(process.argv.slice(2), { languages: APP_LANGUAGES, screens: SCREENS.map((s) => s.name) });
  if (!args.out) throw new Error('使い方: node scripts/web-check/merge.mjs --out <結果を置いた場所> [--lang …] [--width …] [--screens …]');
} catch (e) {
  console.error(e.message);
  process.exit(2);
}
const out = path.resolve(args.out);
const rows = fs.readdirSync(out)
  .filter((n) => /^result-.*\.json$/.test(n))
  .flatMap((n) => JSON.parse(fs.readFileSync(path.join(out, n), 'utf8')).rows);
const summary = summarize(rows, args);
fs.writeFileSync(path.join(out, 'summary.json'), JSON.stringify({ ...summary, unsupported: UNSUPPORTED }, null, 2));
console.log(`合格 ${summary.passed}／失敗 ${summary.failed.length}／未実施 ${summary.notRun.length}（全 ${summary.total}）`);
for (const f of summary.failed) console.log(`NG ${f.lang} ${f.width} ${f.screen} ${f.problems.join(',')}`);
if (summary.mixedBuilds) console.log('注意: 違う書き出しの結果が混ざっている（結果の場所を空にして流し直す）');
console.log(`Web では開かない画面（合格に数えない）: ${UNSUPPORTED.map((u) => u.file).join(', ')}`);
console.log(`まとめ: ${path.join(out, 'summary.json')}`);
process.exit(exitCodeOf(summary));
