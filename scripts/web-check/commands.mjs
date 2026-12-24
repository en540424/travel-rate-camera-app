// 流す命令の一覧を出すだけ（何も流さない）：言語×組で 1 行（幅はまとめる）。待ちの列へ 1 行ずつ入れる（1 本 1 分前後）。使い方は README.md
import { commandLines, parseArgs } from './core.mjs';
import { APP_LANGUAGES } from './load.mjs';
import { SCREENS } from './screens.mjs';

let args;
try {
  const argv = process.argv.slice(2);
  // 一覧は全部の組が既定（`run.mjs` の既定は proplus）
  args = parseArgs(argv.includes('--group') ? argv : [...argv, '--group', 'all'], { languages: APP_LANGUAGES, screens: SCREENS });
  if (!args.dist || !args.out) throw new Error('使い方: node scripts/web-check/commands.mjs --dist <書き出した場所> --out <結果の場所> [--lang …] [--width …] [--group …]');
} catch (e) {
  console.error(e.message);
  process.exit(2);
}
console.log(commandLines(args).join('\n'));
