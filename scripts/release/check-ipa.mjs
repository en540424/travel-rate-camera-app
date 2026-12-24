// 使い方：node scripts/release/check-ipa.mjs <ipa のファイル>（読むだけ。取り出して書かない）
// 注意：検証用（testflight-proplus-qa）の Build は bundle ID・名前・設定が正式版と同じなので、この検査では見分けられない。
// JS の束に検証用の接続先があれば不合格。「見つからない」は参考（検証用でない証拠にはならない）。内部配布（ad hoc）の ipa は不合格。
import { readFileSync, statSync } from 'node:fs';

import { checkIpa, LIMITS } from './ipa-lib.mjs';
import { ROOT } from './release-lib.mjs';
import { run } from './report.mjs';

await run((args) => {
  if (args.length !== 1) throw new Error('使い方：<ipa のファイル>');
  if (statSync(args[0]).size > LIMITS.file) throw new Error('ファイルが大きすぎます');
  const result = checkIpa({ buf: readFileSync(args[0]), root: ROOT });
  console.log(JSON.stringify(result.info, null, 2));
  return result;
}, '合格：ipa の設定に問題は見つかりません。ただし検証用の Build ではない証拠ではありません（check-build-number も流す）。審査に出すかを最後に決めるのは Human です', console.log);
