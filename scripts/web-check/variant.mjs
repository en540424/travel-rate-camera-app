// 公開する形の写しを作る：HEAD の中身を repo の外へ出し、`variants.mjs` の書き替えを当てる。`node_modules` は写さず junction。使い方は README.md
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { VARIANTS, applyPatch } from './variants.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
/** 書き出しの中身を決める道（`stamp.mjs` と同じ） */
const SOURCE_PATHS = ['src', 'modules', 'assets', 'app.json', 'app.config.js', 'package.json', 'package-lock.json', 'metro.config.js', 'locales'];

function stop(message) {
  console.error(message);
  process.exit(2);
}

const [kind, to] = process.argv.slice(2);
if (!VARIANTS[kind] || !to) stop(`使い方: node scripts/web-check/variant.mjs <${Object.keys(VARIANTS).join('|')}> <写しを置く場所（まだ無い・repo の外）>`);
const dest = path.resolve(to);
const fromRepo = path.relative(REPO, dest);
if (!fromRepo.startsWith('..') && !path.isAbsolute(fromRepo)) stop('写しは repo の外に置く');
if (fs.existsSync(dest)) stop(`もう在る: ${dest}`);
// 公開の形にならない環境変数（検証用の入口など）が、書き出しに混ざらないようにする
const leaked = Object.keys(process.env).filter((k) => k.startsWith('EXPO_PUBLIC_'));
if (leaked.length > 0) stop(`EXPO_PUBLIC_ の環境変数がある（外してから流す）: ${leaked.join(',')}`);

const git = (...args) => execFileSync('git', ['--no-optional-locks', ...args], { cwd: REPO, encoding: 'utf8' }).trim();
const commit = git('log', '-1', '--format=%h', '--', ...SOURCE_PATHS);
const dirty = git('status', '--porcelain', '--', ...SOURCE_PATHS);
if (dirty) console.error(`注意: commit していない変更は写しに入らない:\n${dirty}`);

fs.mkdirSync(dest, { recursive: true });
const tar = `${dest}.tar`;
execFileSync('git', ['archive', '--format=tar', '-o', tar, 'HEAD', '--', '.', ':(exclude)design', ':(exclude)design-handoff'], { cwd: REPO });
execFileSync('tar', ['-xf', `../${path.basename(tar)}`], { cwd: dest });
fs.rmSync(tar);
fs.symlinkSync(fs.realpathSync(path.join(REPO, 'node_modules')), path.join(dest, 'node_modules'), 'junction');
for (const patch of VARIANTS[kind].patches) {
  const file = path.join(dest, patch.file);
  fs.writeFileSync(file, applyPatch(fs.readFileSync(file, 'utf8'), patch));
}
fs.writeFileSync(path.join(dest, 'web-check-variant.json'), `${JSON.stringify({ kind, commit, shapes: VARIANTS[kind].shapes }, null, 2)}\n`);
console.log(`写し ${kind}（${VARIANTS[kind].shapes.join('・')}・${commit}）: ${dest}`);
console.log('書き出し（写しの場所で）: npx expo export --platform web --max-workers 2 --output-dir <書き出す場所>　※ --dev を付けない');
