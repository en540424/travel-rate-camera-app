// アプリの TypeScript（辞書・言語の決め・Pro+ の検査）を Node から読むための入口。拡張子なしの import と `@/` は、試験と同じ解決フックで解く
import { execFileSync } from 'node:child_process';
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

/** `paths` を最後に変えた commit（ほかの場所の commit では変わらない。`paths` に commit していない変更があれば「+未commit」）。git が読めなければ「不明」。読むだけ */
export function commitOf(paths) {
  const git = (...args) => execFileSync('git', ['--no-optional-locks', ...args], { cwd: REPO, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  try {
    const head = git('log', '-1', '--format=%h', '--', ...paths);
    return git('status', '--porcelain', '--', ...paths) === '' ? head : `${head}+未commit`;
  } catch {
    return '不明';
  }
}

export const toolCommit = () => commitOf(['scripts/web-check']);

export function exportCommit(dist) {
  try {
    return readFileSync(path.join(dist, STAMP_FILE), 'utf8').trim() || '不明';
  } catch {
    return '不明';
  }
}
