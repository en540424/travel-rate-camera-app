// 書き出した直後に 1 回：元の commit を書き出しの場所へ残す（結果に入り、違う版が混ざったら知らせる）。使い方は README.md
import fs from 'node:fs';
import path from 'node:path';

import { SHAPES_FILE, STAMP_FILE, commitOf } from './load.mjs';

const [dist, option, variantDir] = process.argv.slice(2);
if (!dist || !fs.existsSync(path.join(dist, 'index.html')) || (option !== undefined && (option !== '--variant' || !variantDir))) {
  console.error('使い方: node scripts/web-check/stamp.mjs <書き出した場所> [--variant <写しの場所>]');
  process.exit(2);
}
// 写しから書き出した物は、写しを作った時の commit と、流せる形を残す
const variant = variantDir ? JSON.parse(fs.readFileSync(path.join(variantDir, 'web-check-variant.json'), 'utf8')) : null;
if (variant) fs.writeFileSync(path.join(dist, SHAPES_FILE), `${variant.shapes.join(',')}\n`);
const commit = variant ? variant.commit : commitOf(['src', 'modules', 'assets', 'app.json', 'app.config.js', 'package.json', 'package-lock.json', 'metro.config.js', 'locales']);
fs.writeFileSync(path.join(dist, STAMP_FILE), `${commit}\n`);
console.log(commit);
