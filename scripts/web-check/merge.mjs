// `run.mjs` を分けて流した結果をまとめる。流していない 言語×幅×画面 は「未実施」（合格にしない）。使い方は README.md
import fs from 'node:fs';
import path from 'node:path';

import { exitCodeOf, parseArgs, reportLines, summarize } from './core.mjs';
import { APP_LANGUAGES } from './load.mjs';
import { SCREENS, UNSUPPORTED } from './screens.mjs';
import { shapeRows } from './shapes.mjs';

let args;
try {
  args = parseArgs(process.argv.slice(2), { languages: APP_LANGUAGES, screens: SCREENS, shapeRows });
  if (!args.out) throw new Error('使い方: node scripts/web-check/merge.mjs --out <結果を置いた場所> [--lang …] [--width …] [--group …] [--screens …] [--shape …]');
} catch (e) {
  console.error(e.message);
  process.exit(2);
}
const out = path.resolve(args.out);
const rows = fs.readdirSync(out)
  .filter((n) => /^result-.*\.json$/.test(n))
  .flatMap((n) => JSON.parse(fs.readFileSync(path.join(out, n), 'utf8')).rows);
const summary = summarize(rows, args);
if (args.shape) for (const s of shapeRows(args.shape, SCREENS).skipped) console.log(`この形では見ない ${s.name}: ${s.reason}`);
fs.writeFileSync(path.join(out, 'summary.json'), JSON.stringify({ ...summary, unsupported: UNSUPPORTED }, null, 2));
console.log(reportLines(summary).join('\n'));
if (summary.ignored.length > 0) console.log(`数えていない行 ${summary.ignored.length}・うち失敗 ${summary.ignoredFailed.length}（指定の外の組・言語・幅か、表に無い画面。例: ${summary.ignored.slice(0, 5).join(' ')}）`);
console.log(`Web では開かない画面（合格に数えない）: ${UNSUPPORTED.map((u) => u.file).join(', ')}`);
console.log(`まとめ: ${path.join(out, 'summary.json')}`);
process.exit(exitCodeOf(summary));
