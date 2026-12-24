// 書き出した直後に 1 回：元の commit を書き出しの場所へ残す（結果に入り、違う版が混ざったら知らせる）。使い方は README.md
import fs from 'node:fs';
import path from 'node:path';

import { STAMP_FILE, commitOf } from './load.mjs';

const dist = process.argv[2];
if (!dist || !fs.existsSync(path.join(dist, 'index.html'))) {
  console.error('使い方: node scripts/web-check/stamp.mjs <書き出した場所>');
  process.exit(2);
}
const commit = commitOf(['src', 'modules', 'assets', 'app.json', 'app.config.js', 'package.json', 'package-lock.json', 'metro.config.js', 'locales']);
fs.writeFileSync(path.join(dist, STAMP_FILE), `${commit}\n`);
console.log(commit);
