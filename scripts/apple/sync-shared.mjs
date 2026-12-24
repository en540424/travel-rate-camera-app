/**
 * Swift の共通の論理（`apple-shared/Logic/*.swift`）を、各 target のフォルダーへ写す（AW-10）。
 *   node scripts/apple/sync-shared.mjs
 * 写すのは、`targets/<名前>/expo-target.config.js` が在る target だけ（今はウィジェット・Watch の target が無いので、何も書かない）。
 *
 * 置き場が `targets/` の外の `apple-shared/` なのは、apple-targets の `targets/_shared/` が本体と全部の target に自動でつながり、
 * 見本や試験が本体へ入り得るため（2026-12-24 の決定。公式の README と main の source で確認・npm の 5.0.0 では未確認）。
 * 各 target へ入る道はこの写しだけで、写すのは `Logic/` だけ（`Tests/`・`fixtures/` は写さない）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const SHARED_LOGIC_DIR = 'apple-shared/Logic';
export const SHARED_TARGETS = ['widgets', 'watch', 'watch-widgets'];
/** 写し先（apple-targets が特別に扱う `_shared` という名前は使わない） */
export const COPY_DIR_NAME = 'Shared';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

/** 写す物の一覧（`to` は `root` からの相対パス） */
export function planShared(targets, root = ROOT) {
  const dir = path.join(root, SHARED_LOGIC_DIR);
  const names = fs.readdirSync(dir).filter((n) => n.endsWith('.swift')).sort();
  return targets.flatMap((target) => names.map((name) => ({ from: path.join(dir, name), to: `targets/${target}/${COPY_DIR_NAME}/${name}` })));
}

/** target の設定ファイルが在るフォルダー */
export function existingTargets(root = ROOT) {
  return SHARED_TARGETS.filter((t) => ['js', 'json'].some((ext) => fs.existsSync(path.join(root, 'targets', t, `expo-target.config.${ext}`))));
}

/** 写しが元と違う物（足りない・余分・中身違い）の相対パス。空なら一致 */
export function diffShared(root = ROOT, targets = existingTargets(root)) {
  const plan = planShared(targets, root);
  const wrong = plan.filter(({ from, to }) => !fs.existsSync(path.join(root, to)) || !fs.readFileSync(from).equals(fs.readFileSync(path.join(root, to)))).map((x) => x.to);
  const wanted = new Set(plan.map((x) => x.to));
  const extra = targets.flatMap((target) => {
    const dir = `targets/${target}/${COPY_DIR_NAME}`;
    return fs.existsSync(path.join(root, dir)) ? fs.readdirSync(path.join(root, dir)).map((n) => `${dir}/${n}`) : [];
  }).filter((p) => !wanted.has(p));
  return [...wrong, ...extra];
}

/** 写し先のフォルダーは、毎回作り直す（元から消えたファイルを残さない） */
export function syncShared(root = ROOT, targets = existingTargets(root)) {
  const plan = planShared(targets, root); // 写す一覧が作れてから消す（元が読めない時に、前の写しを失わない）
  for (const t of targets) fs.rmSync(path.join(root, 'targets', t, COPY_DIR_NAME), { recursive: true, force: true });
  for (const { from, to } of plan) {
    fs.mkdirSync(path.dirname(path.join(root, to)), { recursive: true });
    fs.copyFileSync(from, path.join(root, to));
  }
  return plan;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const plan = syncShared();
  process.stdout.write(plan.length ? `${plan.length} files\n` : 'no target has expo-target.config.js: nothing copied\n');
}
