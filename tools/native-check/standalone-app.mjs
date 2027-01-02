/**
 * PC の配信が要らない DEV旅レート（eas.json の standalone-isolated）として組んだ .app の中身を見る。1 つでも違えば終了コード 1。
 * 使い方：node tools/native-check/standalone-app.mjs <アプリ.app のフォルダー>
 *   Mac の検査（.github/workflows/apple-companion-compile.yml の standalone）で使う。EAS から落とした ipa を開いた物（Payload の中の .app）にも使える。
 * - main.jsbundle が在る＝PC の配信が無くても画面が出る
 * - 埋め込みの設定に、DB の版 8 の守りの鍵が 2 つとも在る（src/db/v8-guard-core.ts）。無いと、新しく入れた時に表紙や色の欄が作られない（欄がもう在る DB では、そのまま動く）
 * - 本体・ウィジェット・Watch・Watch の文字盤の 4 つが、DEV旅レートの Bundle ID で、同じ Build 番号（上から入れると更新になる先を決めるのは、この値）
 * - 開発の部品（dev-menu・dev-launcher）が入っていない＝歯車のボタンが出ない・PC を探す画面にならない
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { parsePlist } from '../../scripts/release/ipa-lib.mjs';

const BUNDLE_ID = 'com.estep.travelratecamera.dev';
const VARIANT = 'dev-isolated';
/** 中に在るはずの束の Bundle ID（本体の後ろに付く名前） */
const PARTS = ['', '.widgets', '.watchkitapp', '.watchkitapp.widgets'];

/** 中の全部の名前（フォルダーも） */
function names(dir, at = '') {
  return readdirSync(join(dir, at), { withFileTypes: true }).flatMap((e) => {
    const path = at ? `${at}/${e.name}` : e.name;
    return e.isDirectory() ? [path, ...names(dir, path)] : [path];
  });
}

/** 違いの一覧（空なら合格） */
export function checkStandaloneApp(app) {
  if (!existsSync(app) || !statSync(app).isDirectory()) return [`アプリのフォルダーが無い：${app}`];
  const problems = [];
  const all = names(app);
  const js = join(app, 'main.jsbundle');
  if (!existsSync(js) || statSync(js).size < 1_000_000) problems.push('main.jsbundle が無いか、小さすぎる（画面の中身が入っていない）');
  let config = null;
  try {
    config = JSON.parse(readFileSync(join(app, 'EXConstants.bundle', 'app.config'), 'utf8'));
  } catch {
    problems.push('埋め込みの設定 EXConstants.bundle/app.config が読めない');
  }
  if (config !== null) {
    if (config?.ios?.bundleIdentifier !== BUNDLE_ID) problems.push(`埋め込みの Bundle ID が ${BUNDLE_ID} でない`);
    if (config?.extra?.appVariant !== VARIANT) problems.push(`埋め込みの extra.appVariant が ${VARIANT} でない`);
  }
  const ids = {};
  for (const path of ['Info.plist', ...all.filter((n) => /\.(app|appex)\/Info\.plist$/.test(n))]) {
    try {
      const plist = parsePlist(readFileSync(join(app, path)));
      ids[plist.CFBundleIdentifier] = plist.CFBundleVersion;
      if (path === 'Info.plist' && plist.TabirateAppGroup !== `group.${BUNDLE_ID}`) problems.push('本体の TabirateAppGroup が、DEV旅レートの App Group でない');
    } catch {
      problems.push(`読めない：${path}`);
    }
  }
  const wanted = PARTS.map((part) => BUNDLE_ID + part);
  if (Object.keys(ids).sort().join() !== wanted.sort().join()) problems.push(`中の束の Bundle ID が違う：${Object.keys(ids).sort().join('・') || 'なし'}`);
  if (new Set(Object.values(ids)).size > 1) problems.push(`Build 番号がそろっていない：${JSON.stringify(ids)}`);
  for (const path of all) if (/(^|\/)(EXDevMenu|EXDevLauncher|expo-dev-)[^/]*\.(bundle|framework)$/i.test(path)) problems.push(`開発の部品が入っている：${path}`);
  return problems;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const problems = process.argv[2] ? checkStandaloneApp(process.argv[2]) : ['使い方：standalone-app.mjs <アプリ.app>'];
  // 標準エラー出力へ書く（この .mjs は試験のプロセスでも読まれるため。src/lib/test-raw-stdout-ast.test.mjs）
  for (const p of problems) console.error(`違う：${p}`);
  if (problems.length === 0) console.error('通った：画面の中身・版 8 の鍵 2 つ・4 つの Bundle ID がそろっている。開発の部品は無い');
  process.exitCode = problems.length === 0 ? 0 : 1;
}
