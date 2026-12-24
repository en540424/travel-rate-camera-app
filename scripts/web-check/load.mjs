// アプリの TypeScript（辞書・言語の決め・Pro+ の検査）を Node から読むための入口。拡張子なしの import と `@/` は、試験と同じ解決フックで解く
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

register('../../src/lib/proplus/ts-resolve-hook.mjs', import.meta.url);

export const { APP_LANGUAGES, resolveAppLanguage, translate } = await import('../../src/i18n/i18n-core.ts');
export const { DICTIONARIES } = await import('../../src/i18n/dict/index.ts');
export const V2 = await import('../../src/lib/proplus/proplus-v2-core.ts');
export const { PROPLUS_LIMITS } = await import('../../src/config/proplus-limits.ts');

/** 書き出しの場所に置く、元の commit の印（`stamp.mjs` が書く） */
export const STAMP_FILE = 'web-check-commit.txt';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/** 変わったファイルの道と中身の指紋（頭 7 字）。消えたファイルは道だけ */
export function fingerprint(files, read) {
  const hash = createHash('sha1');
  for (const file of [...files].sort()) {
    let body = null;
    try {
      body = read(file);
    } catch {}
    hash.update(`${file}\0${body === null ? '消えた' : createHash('sha1').update(body).digest('hex')}\0`);
  }
  return hash.digest('hex').slice(0, 7);
}

/** `paths` を最後に変えた commit（ほかの場所の commit では変わらない。`paths` に commit していない変更があれば「+未commit:<指紋>」）。git が読めなければ「不明」。読むだけ */
export function commitOf(paths) {
  const git = (...args) => execFileSync('git', ['--no-optional-locks', ...args], { cwd: REPO, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  try {
    const head = git('log', '-1', '--format=%h', '--', ...paths).trim();
    const changed = git('status', '--porcelain', '-z', '--no-renames', '--untracked-files=all', '--', ...paths).split('\0').filter(Boolean).map((e) => e.slice(3));
    return changed.length === 0 ? head : `${head}+未commit:${fingerprint(changed, (file) => readFileSync(path.join(REPO, file)))}`;
  } catch {
    return '不明';
  }
}

export const toolCommit = () => commitOf(['scripts/web-check']);

/** 書き出しの場所で流せる形の印（`stamp.mjs --variant` が書く） */
export const SHAPES_FILE = 'web-check-shapes.txt';

export function exportShapes(dist) {
  try {
    return readFileSync(path.join(dist, SHAPES_FILE), 'utf8').trim().split(',').filter(Boolean);
  } catch {
    return [];
  }
}

export function exportCommit(dist) {
  try {
    return readFileSync(path.join(dist, STAMP_FILE), 'utf8').trim() || '不明';
  } catch {
    return '不明';
  }
}
