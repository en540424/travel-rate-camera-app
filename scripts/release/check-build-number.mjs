// 使い方：node scripts/release/check-build-number.mjs <一覧.json> --build <Build 番号> --version <版>
// 一覧は Human が Git Bash か cmd で `eas build:list -p ios --json > <一覧.json>` と書き出す（50 件まで。続きは --offset）。
// この命令は読むだけ。push 済みは手元の origin の記録で判断する（先に git fetch）。commit の一致は、未 commit の変更が Build に入っていない証拠ではない。
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

import { checkBuildNumber, decodeText, gitRunner, ROOT } from './release-lib.mjs';
import { run } from './report.mjs';

await run((args) => {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { build: { type: 'string', multiple: true }, version: { type: 'string', multiple: true } } });
  if (positionals.length !== 1 || values.build?.length !== 1 || values.version?.length !== 1) throw new Error('使い方：<一覧.json> --build <番号> --version <版>');
  const list = JSON.parse(decodeText(readFileSync(positionals[0])));
  return checkBuildNumber({ list, build: values.build[0], version: values.version[0], git: gitRunner(ROOT) });
}, '合格：この Build は production の条件に合います。審査に出すかを最後に決めるのは Human です', console.log);
