// 使い方：npm run check:release（版を作る前に流す。読むだけ・引数なし）
// 決めは scripts/release/release-scope.json。値を変える時は表も直し、承認は取り直す（指紋が変わる）。
import { checkReleaseConfig, gitRunner, ROOT } from './release-lib.mjs';
import { run } from './report.mjs';

await run((args) => {
  if (args.length > 0) throw new Error('引数はありません');
  return checkReleaseConfig({ root: ROOT, git: gitRunner(ROOT) });
}, '合格：公開の範囲の決めと合っていて、Human の承認があります', console.log);
