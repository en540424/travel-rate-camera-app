/**
 * 静的テスト用：`src/` の実コード（`.ts`・`.tsx`。テストでないもの）を、コメントを除いて読む（テストではない）。呼び出し元・import 元を数えるために使う。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'); // .../src
const ROOT = path.dirname(SRC);

export function stripComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

/** @returns {{ path: string, code: string, raw: string }[]}  path は repo 相対（`src/...`） */
export function listSources() {
  const out = [];
  const walk = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(p);
      else if (/\.(ts|tsx)$/.test(ent.name) && !/\.d\.ts$/.test(ent.name)) {
        const raw = fs.readFileSync(p, 'utf8');
        out.push({ path: path.relative(ROOT, p).split(path.sep).join('/'), code: stripComments(raw), raw });
      }
    }
  };
  walk(SRC);
  return out;
}

export function readSource(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}
