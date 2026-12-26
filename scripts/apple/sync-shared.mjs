/**
 * Swift の共通の物（`apple-shared/Logic/`＝論理・`Kit/`＝ファイルの読み書きと固定の文・`Look/`＝仮の見た目。`Look/` は橋渡しの部品には要らない）を、各 target と橋渡しの部品へ写す（AW-10・AW-05）。
 *   node scripts/apple/sync-shared.mjs
 * 写すのは、設定のファイルが在る所だけ（target は `expo-target.config.js`、部品は `expo-module.config.json`）。
 *
 * 置き場が `targets/` の外の `apple-shared/` なのは、apple-targets の `targets/_shared/` が本体と全部の target に自動でつながり、
 * 見本や試験が本体へ入り得るため（2026-12-24 の決定。公式の README と main の source で確認・npm の 5.0.0 では未確認）。
 * 各 target へ入る道はこの写しだけで、写すのは `Logic/`・`Kit/`・`Look/` だけ（`Tests/`・`fixtures/` は写さない）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const CORE = ['apple-shared/Logic', 'apple-shared/Kit'];
const TARGET = { marks: ['expo-target.config.js', 'expo-target.config.json'], dirs: [...CORE, 'apple-shared/Look'] };
/** 写し先の親（リポジトリから） → 在れば写す目印のファイルと、写すフォルダー */
export const SHARED_PLACES = {
  'targets/widgets': TARGET,
  'targets/watch': TARGET,
  'targets/watch-widgets': TARGET,
  'modules/apple-companion/tabirate-apple-companion/ios': { marks: ['../expo-module.config.json'], dirs: CORE },
};
/** 写し先（apple-targets が特別に扱う `_shared` という名前は使わない） */
export const COPY_DIR_NAME = 'Shared';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

/** 写す物の一覧（`to` は `root` からの相対パス） */
export function planShared(places, root = ROOT) {
  return places.flatMap((place) => SHARED_PLACES[place].dirs.flatMap((dir) => fs.readdirSync(path.join(root, dir)).filter((n) => n.endsWith('.swift')).sort()
    .map((name) => ({ from: path.join(root, dir, name), to: `${place}/${COPY_DIR_NAME}/${name}` }))));
}

/** 写し先（設定のファイルが在る所） */
export function existingPlaces(root = ROOT) {
  return Object.entries(SHARED_PLACES).filter(([place, { marks }]) => marks.some((mark) => fs.existsSync(path.join(root, place, mark)))).map(([place]) => place);
}

/** 写しが元と違う物（足りない・余分・中身違い）の相対パス。空なら一致 */
export function diffShared(root = ROOT, places = existingPlaces(root)) {
  const plan = planShared(places, root);
  const wrong = plan.filter(({ from, to }) => !fs.existsSync(path.join(root, to)) || !fs.readFileSync(from).equals(fs.readFileSync(path.join(root, to)))).map((x) => x.to);
  const wanted = new Set(plan.map((x) => x.to));
  const extra = places.flatMap((place) => {
    const dir = `${place}/${COPY_DIR_NAME}`;
    return fs.existsSync(path.join(root, dir)) ? fs.readdirSync(path.join(root, dir)).map((n) => `${dir}/${n}`) : [];
  }).filter((p) => !wanted.has(p));
  return [...wrong, ...extra];
}

/** 写し先のフォルダーは、毎回作り直す（元から消えたファイルを残さない） */
export function syncShared(root = ROOT, places = existingPlaces(root)) {
  const plan = planShared(places, root); // 写す一覧が作れてから消す（元が読めない時に、前の写しを失わない）
  for (const place of places) fs.rmSync(path.join(root, place, COPY_DIR_NAME), { recursive: true, force: true });
  for (const { from, to } of plan) {
    fs.mkdirSync(path.dirname(path.join(root, to)), { recursive: true });
    fs.copyFileSync(from, path.join(root, to));
  }
  return plan;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const plan = syncShared();
  process.stderr.write(plan.length ? `${plan.length} files\n` : 'no target or module: nothing copied\n');
}
