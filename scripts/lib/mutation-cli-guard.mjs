/**
 * 変異の台本（`scripts/*-mutation-check.mjs`）の共通の守り。**台本の先頭で import する**（台本の本文より先に動く）。
 * 台本は、動かすと作業フォルダーの本物のファイルを書き換える。2026-12-22、錨の照合のつもりで台本を読み込んだ時に本物の変異が流れた。それを止める：
 *  - 台本を直に `node scripts/○○-mutation-check.mjs` で動かした時だけ通す（ほかの台本からの import では投げる＝変異は流れない）
 *  - 知らないオプション（`--chek` など）は、全部の変異を流さずに終了コード 64 で止める
 */
import path from 'node:path';

const self = path.basename(process.argv[1] ?? '');
if (!self.endsWith('-mutation-check.mjs')) throw new Error('変異の台本は import しない（読み込むだけで本物のファイルを書き換える）。直に node で動かす');
const known = self.startsWith('hx25-5b') ? ['--check', '--self-test'] : ['--check'];
const unknown = process.argv.slice(2).filter((a) => a.startsWith('-') && !known.includes(a));
if (unknown.length > 0) {
  console.error(`知らないオプション：${unknown.join(' ')}（使えるのは ${known.join('・')}）。変異は流していない`);
  process.exit(64);
}
