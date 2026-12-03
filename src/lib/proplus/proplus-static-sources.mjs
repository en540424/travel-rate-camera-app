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

// ─── Pro+ の画面（`src/app/proplus/*.tsx`）の静的な決まり（W-14 の独立検品 中②。後の画面〈リスト・リマインダー・添付・検索〉も同じ関数で検べる） ──────────

/**
 * 画面の中の `access` の使い方で、**許すもの以外**を返す（空なら守れている）。`access`（Pro+ の権利）は画面が比べたり分岐に使ったりせず、
 * 許すのは次の3つだけ：
 * 1. `const access = useProPlusAccess();`（取る）
 * 2. `access={access}`（案内の部品 `AccessNotice` へ渡す）
 * 3. `resolveXxx({ access, … })`（状態を決める純粋関数へ、省略形のまま渡す。`access: …` の形や計算は許さない）
 * 比べる（`access ===`・`!==`）・`.includes(access)`・`canEditProPlusData(access)`・`switch (access)`・`access && …`・`access ? …` などは、すべて残って返る。
 * 権限の出し分けは `lib/proplus/*-core.ts` の関数（`actions`・`editable`）が決め、画面はその結果を描く
 * @param {string} code コメントを除いた画面のソース
 * @returns {string[]} 許さない `access` の出てくる所（前後の文字つき）
 */
export function accessMisuse(code) {
  let c = code;
  c = c.replace(/const\s+access\s*=\s*useProPlusAccess\(\)\s*;?/g, '');
  c = c.replace(/\baccess=\{access\}/g, '');
  c = c.replace(/\bresolve[A-Z]\w*\(\s*\{([^{}]*)\}\s*\)/g, (m, inner) => {
    const kept = inner.split(',').filter((entry) => entry.trim() !== 'access').join(',');
    return m.replace(inner, kept);
  });
  const out = [];
  for (const m of c.matchAll(/\baccess\b/g)) out.push(c.slice(Math.max(0, m.index - 20), m.index + 30).replace(/\s+/g, ' '));
  return out;
}

/**
 * 画面が `apply` の結果の `ok` を読んでいる所（`r.ok`・`{ ok }` の取り出し）。**画面は結果を読まず**、`runApplyFlow`（`screen-flow-core.ts`）が
 * 「戻る・残って理由を出す・何もしない」を決める。返りが空なら守れている
 * @param {string} code コメントを除いた画面のソース
 * @returns {string[]}
 */
export function readsResultOk(code) {
  const out = [];
  for (const m of code.matchAll(/\.ok\b|[{,]\s*ok\s*[,}:=]/g)) out.push(code.slice(Math.max(0, m.index - 20), m.index + 25).replace(/\s+/g, ' '));
  return out;
}
