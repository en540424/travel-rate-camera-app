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
        // 改行を LF に揃える（core.autocrlf で CRLF に取り出された作業フォルダーでも、文字列の検査が同じ結果になるように）
        const raw = fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
        out.push({ path: path.relative(ROOT, p).split(path.sep).join('/'), code: stripComments(raw), raw });
      }
    }
  };
  walk(SRC);
  return out;
}

export function readSource(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8').replace(/\r\n/g, '\n');
}

// ─── Pro+ の画面（`src/app/proplus/*.tsx`）の静的な決まり（W-14 の独立検品 中②。後の画面〈リスト・リマインダー・添付・検索〉も同じ関数で検べる） ──────────

/**
 * 画面の中の `access` の使い方で、**許すもの以外**を返す（空なら守れている）。`access`（Pro+ の権利）は画面が比べたり分岐に使ったりせず、
 * 許すのは次の3つだけ：
 * 1. `const access = useProPlusAccess();`（取る）
 * 2. `access={access}`（案内の部品 `AccessNotice` へ渡す）
 * 3. `resolveXxx({ access, … })`・`buildXxxView({ access, … })`（状態・見え方を決める純粋関数へ、省略形のまま渡す。`access: …` の形や計算は許さない）
 * 比べる（`access ===`・`!==`）・`.includes(access)`・`canEditProPlusData(access)`・`switch (access)`・`access && …`・`access ? …` などは、すべて残って返る。
 * 権限の出し分けは `lib/proplus/*-core.ts` の関数（`actions`・`editable`）が決め、画面はその結果を描く
 * @param {string} code コメントを除いた画面のソース
 * @returns {string[]} 許さない `access` の出てくる所（前後の文字つき）
 */
export function accessMisuse(code) {
  let c = code;
  c = c.replace(/const\s+access\s*=\s*useProPlusAccess\(\)\s*;?/g, '');
  c = c.replace(/\baccess=\{access\}/g, '');
  c = c.replace(/\b(?:resolve[A-Z]\w*|build[A-Z]\w*View)\(\s*\{([^{}]*)\}\s*\)/g, (m, inner) => {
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

// ─── Pro+ の画面の一般の規則（W-14 の再確認の指摘 B1〜B13：「あるべき文字列がある」でなく「余計な書き方が無い」を見る） ──────────────

/**
 * 操作の流れ（`useApplyFlow`）を使う Pro+ の画面。新しい画面（リマインダー・添付・検索など）が同じ流れを使う時は、**ここへ足す**
 * （足し忘れても、`use-apply-flow` を import している `src/app/proplus/*.tsx` は `flowScreenPaths()` が自動で拾う）。
 * 同じ関数（`proplusScreenViolations`）を全部へ当てる。
 */
export const FLOW_SCREEN_PREFIXES = ['notes', 'lists', 'reminders'];

/** @returns {string[]} 規則を当てる画面の repo 相対のパス（`src/app/proplus/<prefix>*.tsx` と、`use-apply-flow` を import している画面） */
export function flowScreenPaths() {
  const dir = path.join(SRC, 'app', 'proplus');
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!ent.isFile() || !/\.tsx$/.test(ent.name)) continue;
    const rel = `src/app/proplus/${ent.name}`;
    const byPrefix = FLOW_SCREEN_PREFIXES.some((p) => ent.name.startsWith(p));
    const byImport = /@\/hooks\/use-apply-flow/.test(fs.readFileSync(path.join(dir, ent.name), 'utf8'));
    if (byPrefix || byImport) out.push(rel);
  }
  return out.sort();
}

/** `(` の位置から、対応する `)` の1つ前までの中身（無ければ null）。コメントを除いたコードに使う */
function balancedInner(code, openIdx) {
  let depth = 0;
  for (let i = openIdx; i < code.length; i++) {
    const ch = code[i];
    if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth === 0) return code.slice(openIdx + 1, i);
    }
  }
  return null;
}

/** 先頭の引数（トップレベルの `,` まで）と、その残り */
function splitFirstArg(inner) {
  let depth = 0;
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if ('([{'.includes(ch)) depth++;
    else if (')]}'.includes(ch)) depth--;
    else if (ch === ',' && depth === 0) return [inner.slice(0, i), inner.slice(i + 1)];
  }
  return [inner, ''];
}

const ALLOWED_DATA_FIELDS = new Set(['data', 'loadStatus', 'deleteIncomplete', 'saveUnknown']);
const ALLOWED_RUN_OPTIONS = new Set(['leaveOnSuccess', 'intent', 'requireTripId']);

/**
 * Pro+ の画面（コメントを除いたソース）の、**誤った書き方**を返す（空なら守れている）。一般の規則で、画面ごとの文字列の固定ではない：
 * - `access`：`const access = useProPlusAccess();` の形だけ（別名・複数の取り方・`access` の比較・分岐は不可。`accessMisuse` を含む）
 * - `store`：`useProPlusStore`・`@/stores/proplus-store` を使わない（store の `apply`・`access` を直接読まない）
 * - `apply`：`apply` を持たない（保存は `flow.run(buildXxxOp(...))` だけ。`useProPlusData()` から `apply` を取り出さない）
 * - `dataHook`：`useProPlusData()` の取り出しは `data`・`loadStatus`・`deleteIncomplete`・`saveUnknown` だけ（名前を変えない）
 * - `data`：`data` は `data.<欄>`（さらに続けない）か `state: data` の形だけ。作り直す・別の名前へ移す・加工しない（他の旅行の項目を混ぜない）
 * - `result`：`.ok` を読まない・`.then(`・`await`・`async` を使わない（`flow.run` は何も返さない）
 * - `handlers`：`onLeave`・`onStay`・`onStart`・`onBusy`・`onErrors`・`isFocused`・`precheck` を画面で渡さない（離れる動き・後始末は flow が持つ）
 * - `spread`：`...`（展開）を使わない（操作の入力・データを画面で作り直さない）
 * - `runArg`：`flow.run(` の第1引数は `buildXxxOp(...)` の呼び出しで、その引数は名前と `.` だけ（`{ a, b: c.d }` の形は可。`null`・数・文字列・計算・呼び出しは不可）。
 *   第2引数の欄は `leaveOnSuccess`・`intent`・`requireTripId` だけ。`buildXxxOp(` は `flow.run(` の直後でだけ呼ぶ
 * - `draft`：`setDraft(` は `setDraft((d) => applyXxxPatch(d, ...))` の形だけ（下書きの変更は core の関数を通す。見るだけの人の下書きを変えない）
 * - `saveGuard`：保存の操作を流す関数は、先頭で `if (!controls.saveEnabled) return;`（入口の確かめ）を行う
 * @param {string} code コメントを除いた画面のソース
 * @returns {{ rule: string, text: string }[]}
 */
export function proplusScreenViolations(code) {
  const out = [];
  const add = (rule, text) => out.push({ rule, text: String(text).replace(/\s+/g, ' ').slice(0, 90) });
  // import 文は規則の対象外（`useProPlusAccess` などの名前を読み込む行）
  const body = code.replace(/^\s*import\b[\s\S]*?;\s*$/gm, '');

  for (const t of accessMisuse(body)) add('access', t);
  const noAllowedAccess = body.replace(/const\s+access\s*=\s*useProPlusAccess\(\)\s*;?/g, '');
  for (const m of noAllowedAccess.matchAll(/useProPlusAccess|useProPlusEntryVisible/g)) add('access', noAllowedAccess.slice(Math.max(0, m.index - 20), m.index + 40));

  for (const m of body.matchAll(/useProPlusStore|stores\/proplus-store/g)) add('store', body.slice(Math.max(0, m.index - 20), m.index + 40));
  for (const m of code.matchAll(/stores\/proplus-store/g)) add('store', code.slice(Math.max(0, m.index - 20), m.index + 40));
  for (const m of body.matchAll(/\bapply\b/g)) add('apply', body.slice(Math.max(0, m.index - 20), m.index + 40));

  // useProPlusData() の取り出し
  let afterHook = body;
  for (const m of body.matchAll(/const\s*\{([^}]*)\}\s*=\s*useProPlusData\(\)\s*;?/g)) {
    for (const entry of m[1].split(',').map((x) => x.trim()).filter(Boolean)) if (!ALLOWED_DATA_FIELDS.has(entry)) add('dataHook', entry);
    afterHook = afterHook.replace(m[0], '');
  }
  for (const m of afterHook.matchAll(/useProPlusData\b/g)) add('dataHook', afterHook.slice(Math.max(0, m.index - 20), m.index + 40));

  // data の使い方
  const dataScan = afterHook.replace(/state:\s*data\b/g, '');
  for (const m of dataScan.matchAll(/(?<![.\w$])data\b/g)) {
    const rest = dataScan.slice(m.index);
    // `data.<欄>` の後に、メソッドの呼び出し・さらに続く欄・添字・代入が続かない形だけ許す
    if (!/^data\.\w+(?!\w)(?!\s*(?:[.(\[]|=(?!=)))/.test(rest)) add('data', dataScan.slice(Math.max(0, m.index - 20), m.index + 40));
  }

  for (const m of body.matchAll(/\.ok\b|[{,]\s*ok\s*[,}:=]/g)) add('result', body.slice(Math.max(0, m.index - 20), m.index + 25));
  for (const m of body.matchAll(/\.then\s*\(|\bawait\b|\basync\b/g)) add('result', body.slice(Math.max(0, m.index - 20), m.index + 25));
  for (const m of body.matchAll(/\b(?:onLeave|onStay|onStart|onBusy|onErrors|isFocused|precheck)\b/g)) add('handlers', body.slice(Math.max(0, m.index - 20), m.index + 30));
  for (const m of body.matchAll(/\.\.\./g)) add('spread', body.slice(Math.max(0, m.index - 20), m.index + 30));

  // flow.run の引数
  const runAt = [...body.matchAll(/\bflow\.run\s*\(/g)];
  for (const m of runAt) {
    const open = m.index + m[0].length - 1;
    const inner = balancedInner(body, open);
    if (inner === null) { add('runArg', 'unbalanced'); continue; }
    const [first, rest] = splitFirstArg(inner);
    const mm = /^\s*(build\w+Op)\s*\(/.exec(first);
    if (!mm) { add('runArg', first); continue; }
    const argInner = balancedInner(first, first.indexOf('('));
    if (argInner === null || !/^[\w\s.,:{}]*$/.test(argInner) || /\b(?:null|undefined|true|false)\b/.test(argInner) || /\b\d/.test(argInner)) add('runArg', first);
    for (const k of rest.matchAll(/(?:^|[{,])\s*(\w+)\s*:/g)) if (!ALLOWED_RUN_OPTIONS.has(k[1])) add('runArg', `option ${k[1]}`);
  }
  for (const m of body.matchAll(/\bbuild\w+Op\s*\(/g)) {
    const before = body.slice(Math.max(0, m.index - 12), m.index);
    if (!/\bflow\.run\s*\(\s*$/.test(before)) add('runArg', body.slice(Math.max(0, m.index - 20), m.index + 30));
  }

  // 下書き
  const setDrafts = [...body.matchAll(/\bsetDraft\s*\(/g)];
  const okDrafts = [...body.matchAll(/\bsetDraft\s*\(\s*\(\s*\w+\s*\)\s*=>\s*apply\w*Patch\s*\(/g)];
  if (setDrafts.length !== okDrafts.length) add('draft', `setDraft ${setDrafts.length} / via apply*Patch ${okDrafts.length}`);

  // 保存の入口の確かめ
  for (const m of body.matchAll(/\bflow\.run\s*\(\s*buildSave\w*Op\s*\(/g)) {
    const head = body.slice(0, m.index);
    const fns = [...head.matchAll(/\bfunction\s+\w+\s*\([^)]*\)\s*\{/g)];
    const last = fns[fns.length - 1];
    const between = last ? head.slice(last.index + last[0].length) : head;
    if (!/^\s*if\s*\(\s*!controls\.saveEnabled\s*\)\s*return\s*;\s*$/.test(between)) add('saveGuard', between.slice(-80));
  }
  return out;
}

/** `flow.run(` を呼ぶ所の数（画面ごとに数えて固定する：入口を足すとテストが落ちる） */
export function flowRunCount(code) {
  return [...code.matchAll(/\bflow\.run\s*\(/g)].length;
}
