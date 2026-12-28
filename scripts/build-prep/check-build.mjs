/**
 * 組み立て（EAS Build）の前の検査（T32・決定 21）。読むだけで、何も書かず、外部へ接続せず、組み立てを始めない。
 *
 *   node scripts/build-prep/check-build.mjs --profile development-isolated --env-names names.txt
 *
 * 見る物：保存していない変更・profile と印の組み合わせ・expo.dev に置いてある変数の名前（一覧は build-scope.json）・部品の版。
 * 値は出さない。expo.dev の値と、手元の環境変数の値は読まない（名前だけ）。`names.txt` は Human が名前だけを 1 行に 1 つ書いた物。
 * 1 つも無い時は「なし」と 1 行だけ書く（空のファイルは止める）。
 * 間違えて値が貼ってあっても画面に出さないように、一覧に無い行は番号だけを出す。
 * 「分からない」・「未記入」は合格にしない。公開用は、この検査のほかに `npm run check:release` も要る。作るかを決めるのは Human。
 */
import { existsSync, readFileSync } from 'node:fs';

import { ROOT, decodeText, gitRunner, readJson } from '../release/release-lib.mjs';
import { PLUGIN, checkBuild } from './build-lib.mjs';

function option(args, name) {
  const at = args.indexOf(name);
  return at < 0 ? undefined : args[at + 1];
}

/** 読めない時の誤りの文には、渡された文字がそのまま入る（値を貼り間違えた時に出てしまう）ので、出さずに null にする */
function readNames(file) {
  try {
    return decodeText(readFileSync(file));
  } catch {
    return null;
  }
}

function main(args) {
  const file = option(args, '--env-names');
  const plugin = `node_modules/${PLUGIN}/package.json`;
  return checkBuild({
    profile: option(args, '--profile'),
    eas: readJson(ROOT, 'eas.json'),
    scope: readJson(ROOT, 'scripts/build-prep/build-scope.json'),
    git: gitRunner(ROOT),
    shellNames: Object.keys(process.env),
    envNames: file === undefined ? null : readNames(file),
    lock: readJson(ROOT, 'package-lock.json'),
    installed: existsSync(`${ROOT}${plugin}`) ? readJson(ROOT, plugin).version : null,
  });
}

process.exitCode = 1;
try {
  const { problems, notes } = main(process.argv.slice(2));
  for (const note of notes) console.log(note);
  if (problems.length > 0) console.log(['組み立てない（不合格）：', ...problems.map((p) => `- ${p}`)].join('\n'));
  else {
    console.log('合格：組み立ての前の検査に通りました（作るかを決めるのは Human）');
    process.exitCode = 0;
  }
} catch (e) {
  console.log(`組み立てない（不合格）：検査できませんでした：${e.message}`);
}
