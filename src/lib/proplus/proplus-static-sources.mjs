/**
 * 静的テスト用：`src/` の実コード（`.ts`・`.tsx`。テストでないもの）を、コメントを除いて読む（テストではない）。呼び出し元・import 元を数えるために使う。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';

import { bannedIdentifierViolations, importAllowViolations } from './static-ast-rules.mjs';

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
export const FLOW_SCREEN_PREFIXES = ['notes', 'lists', 'reminders', 'attachments', 'event-edit', 'place-edit'];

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

/** 別名（`as`）を許さない import 元：Pro+ の権利・データ・store・操作の流れ（どれも名前で静的な規則が掛かる） */
const GUARDED_IMPORT = /(?:^|\/)(?:hooks\/use-proplus[\w-]*|stores\/[\w-]+|hooks\/use-apply-flow)$/;

const ALLOWED_DATA_FIELDS = new Set(['data', 'loadStatus', 'deleteIncomplete', 'saveUnknown', 'source']);
const ALLOWED_RUN_OPTIONS = new Set(['leaveOnSuccess', 'intent', 'requireTripId', 'sharedItemId', 'sharedLink']);

/**
 * PP-07：持ち主つきの追加の画面（`parseRouteOwner` を使う）の戻り先は、この形**だけ**（`routeTripParams` は持ち主が落ちて旅行の添付の一覧になる）
 */
const OWNER_FALLBACK_ARG = /^\s*\{\s*fallback\s*:\s*\{\s*pathname\s*:\s*'[^']+'\s*,\s*params\s*:\s*ownerFallbackParams\(\s*route\s*,\s*ownerRoute\s*\)\s*,?\s*\}\s*,?\s*\}\s*$/;

/**
 * 経路の旅行を持つ戻り先（H-X25 5-B）：流れの hook の引数は `{ fallback: … }` だけで、`…` は
 * `{ pathname: '…', params: routeTripParams(route) }`（`route` は `parseRouteTripId` の結果）か、`listEditFallback({ …, route })`（`route` は省略形の1つの欄）
 */
const FALLBACK_ARG = /^\s*\{\s*fallback\s*:\s*(?:\{\s*pathname\s*:\s*'[^']+'\s*,\s*params\s*:\s*routeTripParams\(\s*route\s*\)\s*,?\s*\}|listEditFallback\(\s*\{(?:[^{}]*,)?\s*route\s*(?:,[^{}]*)?\}\s*\))\s*,?\s*\}\s*$/;

/**
 * Pro+ の画面（コメントを除いたソース）の、**誤った書き方**を返す（空なら守れている）。一般の規則で、画面ごとの文字列の固定ではない：
 * - `access`：`const access = useProPlusAccess();` の形だけ（別名・複数の取り方・`access` の比較・分岐は不可。`accessMisuse` を含む）
 * - `store`：`useProPlusStore`・`@/stores/proplus-store` を使わない（store の `apply`・`access` を直接読まない）
 * - `apply`：`apply` を持たない（保存は `flow.run(buildXxxOp(...))` だけ。`useProPlusData()` から `apply` を取り出さない）
 * - `dataHook`：`useProPlusData()` の取り出しは `data`・`loadStatus`・`deleteIncomplete`・`saveUnknown`・`source`（読み込みの出所。読むだけ）だけ（名前を変えない）
 * - `data`：`data` は `data.<欄>`（さらに続けない）か `state: data` の形だけ。作り直す・別の名前へ移す・加工しない（他の旅行の項目を混ぜない）
 * - `result`：`.ok` を読まない・`.then(`・`await`・`async` を使わない（`flow.run` は何も返さない）
 * - `handlers`：`onLeave`・`onStay`・`onStart`・`onBusy`・`onErrors`・`isFocused`・`precheck` を画面で渡さない（離れる動き・後始末は flow が持つ）
 * - `spread`：`...`（展開）を使わない（操作の入力・データを画面で作り直さない）
 * - `runArg`：`flow.run(` の第1引数は `buildXxxOp(...)` の呼び出しで、その引数は名前と `.` だけ（`{ a, b: c.d }` の形は可。`null`・数・文字列・計算・呼び出しは不可）。
 *   第2引数の欄は `leaveOnSuccess`・`intent`・`requireTripId` だけ。`buildXxxOp(` は `flow.run(` の直後でだけ呼ぶ
 * - `draft`：`setDraft` は**どんな書き方でも出現を数え**、`const [draft, setDraft] = useState…`（宣言）と `setDraft((d) => applyXxxPatch(d, ...))` だけ許す
 *   （`const reset = setDraft;`・`onChange={setDraft}` のような別名・受け渡しで、core の関数を通さず下書きを変えるのを止める）
 * - `saveGuard`：保存の操作を流す関数は、先頭で `if (!controls.saveEnabled) return;`（入口の確かめ）を行う
 * - `importAlias`：`@/hooks/use-proplus*`・`@/stores/*`・`@/hooks/use-apply-flow` からの import に `as`（別名）を付けない（別名にすると、上の名前の規則が掛からない）
 * - `handlerRouter`：`flow.run(` を呼ぶ処理（その `flow.run` を囲む関数のうち、部品〈トップレベルの関数〉の1つ内側まで）の中に `router` を1つも置かない
 *   （`back`・`replace` だけでなく `dismiss`・`navigate`・`push` も。成功・失敗に関わらず離れる動きを足さない。離れる動きは flow が持つ）
 * - `stateArg`：`access`・`saveUnknown`・`deleteIncomplete`・`loadStatus` は、**省略形（名前だけ）でしか渡さない**（`saveUnknown: false` のような値・式を書かない）。
 *   `useProPlusData()` の取り出し以外では、これらの名前を `{ a, b }` の中の省略形としてしか使わない
 * - `tripPin`：追加・写す画面（`resolveXxxEdit`・`resolveXxxCopy` を呼ぶ画面）は `pinOpenedTripId` を使い、旅行を渡す所（`tripId`・`toTripId`・`fromTripId`）に
 *   `activeTrip…` を渡さない。フォームへ渡す `tripId={…}` は `state.tripId`・`openedTripId` だけ。状態を決める関数の `tripId`・`activeTripId` は `openedTripId` だけ。
 *   `toTripId:` の値は `tripId`（フォームの旅行）だけ。H-X25 5-B：開いた旅行の持ち方は2つの形のどちらか。
 *   ① 経路の引数を読まない画面：`const route = ROUTE_TRIP_NONE;`・初期値は `useState(() => pinOpenedTripId(null, activeTripId, route))`・固定し直す値は
 *   `const pinnedTripId = pinOpenedTripId(openedTripId, activeTripId, route)` だけ（初期値を `activeTripId` に戻す・`route` を渡さない・`setOpenedTripId` へ別の値を渡す書き方は止まる）。
 *   ② 経路の引数を読む画面（`settleOpenedPin` を使う）：`const route = parseRouteTripId(x);`・`const [pin, setPin] = useState<OpenedPin>(() => initialOpenedPin(activeTripId, route));`・
 *   `const settledPin = settleOpenedPin(pin, activeTripId, route);`・`if (settledPin !== pin) setPin(settledPin);`・`const openedTripId = settledPin.tripId;`・
 *   フォームの `key` に `settledPin.key`（経路の引数が変わったら、固定した旅行も未保存の下書きも捨てる。案内の旅行と保存先が食い違う描画を作らない）
 * @param {string} code コメントを除いた画面のソース
 * @returns {{ rule: string, text: string }[]}
 */
export function proplusScreenViolations(code) {
  const out = [];
  const add = (rule, text) => out.push({ rule, text: String(text).replace(/\s+/g, ' ').slice(0, 90) });
  // import 文は、名前の規則の対象外（`useProPlusAccess` などの名前を読み込む行）。ただし別名（`as`）だけは import 文を見る
  for (const m of code.matchAll(/\bimport\s+(?:type\s+)?([^;'"]*?)\s*from\s*'([^']+)'/g)) {
    if (GUARDED_IMPORT.test(m[2]) && /\bas\b/.test(m[1])) add('importAlias', `${m[1]} from ${m[2]}`);
  }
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

  // 下書き：`setDraft` の出現を全部数える（呼び出しだけでなく、別名・受け渡しも）。許すのは宣言と `setDraft((d) => applyXxxPatch(d, ...))` だけ
  const setDraftAll = [...body.matchAll(/\bsetDraft\b/g)].length;
  const setDraftDecl = [...body.matchAll(/\[\s*\w+\s*,\s*setDraft\s*\]\s*=\s*useState\b/g)].length;
  const setDraftViaCore = [...body.matchAll(/\bsetDraft\s*\(\s*\(\s*\w+\s*\)\s*=>\s*apply\w*Patch\s*\(/g)].length;
  if (setDraftAll !== setDraftDecl + setDraftViaCore) add('draft', `setDraft ${setDraftAll} / declaration ${setDraftDecl} + via apply*Patch ${setDraftViaCore}`);

  // 状態を決める関数へ渡す値：省略形だけ（`saveUnknown: false` のような値・式を書かない）
  for (const m of body.matchAll(/\b(access|saveUnknown|deleteIncomplete|loadStatus)\s*:/g)) add('stateArg', body.slice(Math.max(0, m.index - 20), m.index + 30));
  for (const m of afterHook.matchAll(/\b(saveUnknown|deleteIncomplete|loadStatus)\b/g)) {
    const before = afterHook.slice(0, m.index).trimEnd().slice(-1);
    const after = afterHook.slice(m.index + m[0].length).trimStart().charAt(0);
    if (!('{,'.includes(before) && ',}'.includes(after))) add('stateArg', afterHook.slice(Math.max(0, m.index - 20), m.index + 30));
  }

  // 追加・写す画面の旅行：開いた時に固定した値（pinOpenedTripId の結果）だけを渡す
  if (/\bresolve\w*(?:Edit|Copy)\s*\(/.test(body)) {
    // H-X25 5-B：開いた旅行の持ち方は2つの形のどちらか。経路の引数を読む画面（`settleOpenedPin` を使う）は、経路の引数が変わっても保存先と案内が食い違わない形
    const routeAware = /\bsettleOpenedPin\s*\(/.test(body);
    if (routeAware) {
      if (!/\bconst\s+route\s*=\s*parseRouteTripId\(\s*\w+\s*\)\s*;/.test(body)) add('tripPin', 'route is not parseRouteTripId(x)');
      if (!/\[\s*pin\s*,\s*setPin\s*\]\s*=\s*useState<OpenedPin>\(\s*\(\)\s*=>\s*initialOpenedPin\(\s*activeTripId\s*,\s*route\s*\)\s*\)\s*;/.test(body)) add('tripPin', 'pin initial value');
      if (!/\bconst\s+settledPin\s*=\s*settleOpenedPin\(\s*pin\s*,\s*activeTripId\s*,\s*route\s*\)\s*;/.test(body)) add('tripPin', 'settledPin');
      if (!/\bif\s*\(\s*settledPin\s*!==\s*pin\s*\)\s*setPin\(\s*settledPin\s*\)\s*;/.test(body)) add('tripPin', 'fix-up of pin');
      if (!/\bconst\s+openedTripId\s*=\s*settledPin\.tripId\s*;/.test(body)) add('tripPin', 'openedTripId is not settledPin.tripId');
      for (const m of body.matchAll(/\bsetPin\s*\(\s*([^)]*)\)/g)) if (m[1].trim() !== 'settledPin') add('tripPin', m[0]);
      for (const name of ['settleOpenedPin', 'initialOpenedPin', 'parseRouteTripId']) if ([...body.matchAll(new RegExp(`\\b${name}\\s*\\(`, 'g'))].length !== 1) add('tripPin', `${name} count`);
      // フォームは経路の引数の鍵でも作り直す（未保存の下書きを、別の旅行へ持ち越さない）
      if (!/\bkey=\{`[^`]*\$\{settledPin\.key\}[^`]*`\}/.test(body)) add('tripPin', 'form key does not include settledPin.key');
      if (/\bsetOpenedTripId\b|\bpinnedTripId\b/.test(body)) add('tripPin', 'old pin shape in a route-aware screen');
      // 戻り先も経路の旅行を持つ（一覧を経ずに開かれて保存した時、使用中の旅行の一覧へ移らない）。`fallback` を取る流れの hook の呼び出しは**全部**：
      // 保存・削除の流れ（`useApplyFlow`）も、画像の追加の流れ（`useAttachmentImageAdd`）も。形は `{ fallback: { pathname: '…', params: routeTripParams(route) } }`、
      // または `{ fallback: listEditFallback({ …, route }) }`（リストの編集は種類・範囲の引数も持つので、経路の旅行は `listEditFallback` の `route` が足す）
      const fallbackArg = /\bparseRouteOwner\s*\(/.test(body) ? OWNER_FALLBACK_ARG : FALLBACK_ARG;
      for (const hook of ['useApplyFlow', 'useAttachmentImageAdd', 'useAttachmentDocumentAdd']) {
        for (const m of body.matchAll(new RegExp(`\\b${hook}\\s*\\(`, 'g'))) {
          const inner = balancedInner(body, m.index + m[0].length - 1);
          if (inner === null || !fallbackArg.test(inner)) add('tripPin', `${hook} fallback does not carry the route trip: ${inner}`);
        }
      }
    } else {
      // 経路の引数を読まない画面（旅行は使用中の旅行・今まで通り）：`route` は none に固定（引数を読むなら上の形にする）
      const usesPin = /\bpinOpenedTripId\s*\(/.test(body);
      if (!usesPin) add('tripPin', 'pinOpenedTripId is not used');
      // 細かい形の確かめは `pinOpenedTripId` を使う画面だけに当てる（使わない画面は上の1つだけを返す）。使わない画面へ下も重ねて出すと、上の確かめを外しても下が同じ画面を止めてしまい、
      // 上の確かめが見張られているか分からなくなる（検品 中-1：S-pin が生き残った）。下の確かめは、それぞれ別の書き換えだけを止める
      if (usesPin) {
        if (!/\bconst\s+route\s*=\s*ROUTE_TRIP_NONE\s*;/.test(body)) add('tripPin', 'route is not ROUTE_TRIP_NONE');
        if (!/\[\s*openedTripId\s*,\s*setOpenedTripId\s*\]\s*=\s*useState(?:<[^>]*>)?\(\s*\(\)\s*=>\s*pinOpenedTripId\(\s*null\s*,\s*activeTripId\s*,\s*route\s*\)\s*\)/.test(body)) add('tripPin', 'openedTripId initial value');
        if (!/\bconst\s+pinnedTripId\s*=\s*pinOpenedTripId\(\s*openedTripId\s*,\s*activeTripId\s*,\s*route\s*\)\s*;/.test(body)) add('tripPin', 'pinnedTripId');
        if (!/\bif\s*\(\s*openedTripId\s*===\s*null\s*&&\s*pinnedTripId\s*!==\s*null\s*\)\s*setOpenedTripId\(\s*pinnedTripId\s*\)\s*;/.test(body)) add('tripPin', 'fix-up of openedTripId');
        for (const m of body.matchAll(/\bsetOpenedTripId\s*\(\s*([^)]*)\)/g)) if (m[1].trim() !== 'pinnedTripId') add('tripPin', m[0]);
      }
    }
    for (const m of body.matchAll(/\b(?:tripId|toTripId|fromTripId|formTripId)\s*:\s*([^,}\n]*)/g)) if (/activeTrip/.test(m[1])) add('tripPin', m[0]);
    for (const m of body.matchAll(/\btripId=\{([^}]*)\}/g)) if (!/^\s*(?:state\.tripId|openedTripId)\s*$/.test(m[1])) add('tripPin', m[0]);
    for (const m of body.matchAll(/\bresolve\w*(?:Edit|Copy)\s*\(/g)) {
      const inner = balancedInner(body, m.index + m[0].length - 1) ?? '';
      for (const x of inner.matchAll(/\b(?:tripId|activeTripId)\s*:\s*([^,}\n]*)/g)) if (x[1].trim() !== 'openedTripId') add('tripPin', x[0]);
      if (/[{,]\s*activeTripId\s*(?=[,}])/.test(inner)) add('tripPin', 'activeTripId (shorthand)');
    }
  }
  for (const m of body.matchAll(/\btoTripId\s*:\s*([^,}\n]*)/g)) if (m[1].trim() !== 'tripId') add('tripPin', m[0]);

  // PP-07：持ち主つきの添付。持ち主は経路の引数から決めて状態の決めへ渡し、保存に使うのは状態の決めが返した `owner` だけ（旅行の直書きで落とさない）
  for (const m of body.matchAll(/\btype\s*:\s*(['"`])trip\1/g)) add('attachOwner', body.slice(Math.max(0, m.index - 30), m.index + 20));
  for (const m of body.matchAll(/\bowner=\{([^}]*)\}/g)) if (m[1].trim() !== 'state.owner') add('attachOwner', m[0]);
  for (const m of body.matchAll(/\b(?:buildSaveUrlOp|imageAdd\.add|imageAdd\.capture|imageAdd\.retry|documentAdd\.add)\s*\(/g)) {
    const inner = balancedInner(body, m.index + m[0].length - 1) ?? '';
    if (!/[{,]\s*owner\s*[,}]/.test(inner)) add('attachOwner', m[0] + inner);
  }
  if (/\bresolveAttachmentEdit\s*\(/.test(body) && /\battachmentId\s*:\s*null\b/.test(body)) {
    if (!/\bconst\s+ownerRoute\s*=\s*parseRouteOwner\(\s*ownerParam\s*\)\s*;/.test(body)) add('attachOwner', 'ownerRoute is not parseRouteOwner(ownerParam)');
    if (!/\bconst\s+target\s*=\s*resolveAttachmentTarget\(\s*\{\s*state:\s*data\s*,\s*route\s*,\s*ownerRoute\s*\}\s*\)\s*;/.test(body)) add('attachOwner', 'target is not resolveAttachmentTarget({ state: data, route, ownerRoute })');
    if (!/\bowner=\{state\.owner\}/.test(body)) add('attachOwner', 'the form does not get owner={state.owner}');
    // 状態の決めへ渡す持ち主は、上の `target` の省略形だけ（`target: { … }` の直書きで旅行にしない）。同じ名前の別の宣言も置かない
    for (const m of body.matchAll(/\bresolveAttachmentEdit\s*\(/g)) {
      if (!/[{,]\s*target\s*(?=[,}])/.test(balancedInner(body, m.index + m[0].length - 1) ?? '')) add('attachOwner', 'target is not passed to resolveAttachmentEdit');
    }
    const declared = bindingCounts(ts.createSourceFile('screen.tsx', body, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TSX));
    for (const name of ['ownerRoute', 'target']) if (declared.get(name) !== 1) add('attachOwner', `${name} is declared ${declared.get(name) ?? 0} times`);
  }

  // 保存・削除の処理の中に router を置かない（失敗しても離れる書き方を止める）
  for (const text of handlerRouterUses(code)) add('handlerRouter', text);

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

// ─── H-X25 5-B：経路の引数 `tripId` で旅行を開く一覧の画面（listPin） ──────────────────────────────

/**
 * 経路の引数 `tripId` で旅行を開く一覧の画面（repo 相対のパス）。`listPinViolations` を全部へ当てる（B1：メモ。B3a：リマインダー・添付・リスト。B3b：予定・地図）。
 * 画面を足したら、ここへ足す（`parseRouteTripId` を外した画面が規則の外へ抜けないように、画面の側の呼び出しではなく**この表**で対象を決める）
 */
export const LIST_PIN_SCREENS = [
  'src/app/proplus/notes.tsx',
  'src/app/proplus/reminders.tsx',
  'src/app/proplus/attachments.tsx',
  'src/app/proplus/lists.tsx',
  'src/app/proplus/schedule.tsx',
  'src/app/proplus/map.tsx',
];

/**
 * 一覧の画面ごとの、`listPinViolations` の追加の規則（B3a）。**リストの一覧だけ**：操作の出し分け（終了した旅行では「前の旅行から写す」を出さない・使用中と違う旅行では「記録として保存」を出さない・
 * 日常の買い物には案内を出さない）が核（`openedListActions`・`listsOpenedBanner`）にあり、画面はその入力（`openedBanner: opened.banner`）と案内（`listsOpenedBanner(screen.scope, opened.banner)`）を結ぶ。
 * 「記録として保存」で保存の画面を開く `openTab(internalHref(h))`（追加の画面ではなく、カメラのタブ。UX-02 U9a）だけを、この画面に限って許す
 * （B3b の検品の直し：許すのは `const openSave = (h: RecordSaveHandoff) =>` の**中の1回だけ**・`h` の宣言がその引数の1つだけの時）。
 * **予定・地図の画面**（B3b。`navScreen`）：状態を決める関数・経路の引数の取り方・使用中の旅行を使ってよい所が、一覧の4画面と少し違う（`listPinViolations` の説明）。
 * @param {string} path repo 相対のパス
 * @returns {{ listsActions: boolean, navScreen?: 'schedule' | 'map' }}
 */
export function listPinOptionsOf(path) {
  const base = { listsActions: path === 'src/app/proplus/lists.tsx' };
  if (path === 'src/app/proplus/schedule.tsx') return { ...base, navScreen: 'schedule' };
  if (path === 'src/app/proplus/map.tsx') return { ...base, navScreen: 'map' };
  // PP-07：添付の一覧だけ、追加の画面へ行く引数を `ownerAddParams`（持ち主を必ず引き継ぐ）にする
  if (path === 'src/app/proplus/attachments.tsx') return { ...base, ownerParams: true };
  return base;
}

/**
 * 経路で旅行を開く一覧の画面（コメントを除いたソース）の、**誤った書き方**を返す（空なら守れている）。`proplusScreenViolations` と一緒に使う：
 * - 経路の引数は `const { tripId: tripParam } = useLocalSearchParams<…>();` で取り、`const route = parseRouteTripId(tripParam);` で**1回だけ**厳密に読む
 * - 一覧に出す旅行は `const listTripId = screenTripId(route, activeTripId);`。状態を決める `resolveXxxScreen({ … })` の `tripId` は `listTripId`・`openedGate` は `opened.gate`
 *   （使用中の旅行〈`activeTrip`〉を直接渡すと、経路の旅行が効かず別の旅行の一覧になる）
 * - 旅行の行は `const loadedTrip = useOpenedTrip(route);` で読むだけ・`const opened = openedTripView({ route, activeTrip, loaded: loadedTrip });` で見え方を決める
 * - **使用中の旅行（`activeTrip`・`activeTripId`）は、上の取り方・`screenTripId(route, activeTripId)`・`openedTripView({ … activeTrip … })` の中だけ**
 *   （題名・案内は `opened.name`・`opened.banner` から。使用中の旅行の名前を題名に使うと、終了した旅行を開いても使用中の旅行の名前が出る）
 * - 案内は `openedTripBannerMessage(opened.banner)` の結果を `t(banner.key, banner.params)` で出す（案内を消す書き換えを止める）
 * - 追加の画面へ行く `router` の移動（`push`・`navigate`・`replace`・`dismissTo`・`prefetch`・`setParams` のどれも同じ）は、`{ pathname: '…', params: xxxParams }`
 *   （`xxxParams` は `const xxxParams = routeTripParams(route);` か `const xxxParams = routeAddParams(route, { … });` で作った変数だけ。経路で開いた時に `tripId` を渡す。
 *   追加の画面が `mode`・`kind`・`scope` など他の引数も要る時は `routeAddParams`）か、
 *   既にある項目を開く `{ pathname: '…', params: { id } }`（`{ id: e.id }`・`{ id: String(record.id) }` の形も可）だけ。引数の無い・文字列の行き先は、追加の画面が使用中の旅行へ書くので止める。
 *   `router` を別名・分割代入・括弧の添字・呼び出さない参照で使う書き方も止める（上の確かめをすり抜けて追加の画面へ行く道になる）。`Link`・`Redirect`・`useRouter` は import の許可リストが止める
 * - **引数の変数の規則**（B3b の検品の直し）：`routeAddParams(route, { … })` の基の `{ … }` に `tripId`（別の旅行の id の直書き）・`...`・`[` を入れない（`tripId` は関数が足す唯一の欄）。
 *   作った変数（`xxxParams`）は、宣言がファイルに1つだけで、使うのは `params: xxxParams` だけ（`p.tripId = '7'`・`p['tripId'] = …`・`Object.assign(p, …)`・別の関数へ渡す、は止まる）
 * - 経路の引数の取り出しは `{ tripId: tripParam }` を含む分割代入（リストの一覧は `kind`・`scope` も読む。`{ kind: kindParam, scope: scopeParam, tripId: tripParam }`）
 * - `opts.listsActions`（リストの一覧だけ。`listPinOptionsOf`）：状態の決めへ `openedBanner: opened.banner` を渡す（終了した旅行では写す・使用中と違う旅行では記録として保存を出さない）・
 *   案内は `openedTripBannerMessage(listsOpenedBanner(screen.scope, opened.banner))`（日常の買い物には出さない）・`openTab(internalHref(h))` だけを例外として許す（`openTab` のほかの呼び出し・別名はどの画面でも止める）
 *   （保存の画面〈カメラのタブ〉を開く導線。追加の画面ではない。他の画面では止める）。**例外は `const openSave = (h: RecordSaveHandoff) =>` の中の1回だけ**で、
 *   `openSave` と `h` の宣言（引数・変数・分割代入・catch）がファイルにそれぞれ1つだけで、`h` を書き換える書き方（`identifierWrites`：`h = …`・`h += …`・`++h`・`h.pathname = …`・`delete h.x`・分割代入・
 *   `Object.assign(h, …)`）が無い時（`const h = { pathname: '…' }; openTab(internalHref(h));` のような、`h` を別の物にした呼び出しは止まる。B4 の直し：代入で別の行き先にする書き方も止まる）
 * - `opts.navScreen`（予定 `'schedule'`・地図 `'map'`。B3b）：一覧の4画面と違い、`useLocalSearchParams` の結果は1つの変数 `params`（単位 8 の「外から来る値は検査を通ってからしか使わない」の規則と同じ）で受け、
 *   経路の引数は `const route = parseRouteTripId(params.tripId);`（型に `tripId?: string | string[]`）。状態を決める関数は `resolveScheduleScreen`（予定）・`resolveMapScreen`（地図）だけ（`tripId: listTripId`・`openedGate: opened.gate`）。
 *   予定は、開いている旅行の終了の印・日程を `const span = scheduleTripSpan({ route, activeTrip, loaded: loadedTrip });`（使用中の旅行を使ってよい4つ目の所）で求める。
 *   予定の「地図で開く」`router.push(internalHref(mapHref))` だけを例外として許す：`mapHref` の宣言がファイルに1つだけで、
 *   `const mapHref = gate.open && shownTripId !== null ? routeMapHref(e.placeId, data.places, route, shownTripId) : null;`（経路の旅行を `tripId` で渡す核の関数）の形、使うのは1回だけ
 * @param {string} code コメントを除いた画面のソース
 * - `opts.ownerParams`（添付の一覧だけ。PP-07）：持ち主は `const ownerRoute = parseRouteOwner(ownerParam);`・`const target = resolveAttachmentTarget({ state: data, route, ownerRoute });` で決めて状態の決めへ `target` を渡し、
 *   追加の画面への引数は `ownerAddParams(route, ownerRoute, { … })` で作った物**だけ**（`routeAddParams`・`routeTripParams` は持ち主が落ちて旅行の添付になるので断る）。他の画面では `ownerAddParams` を断る
 * @param {{ listsActions?: boolean, navScreen?: 'schedule' | 'map', ownerParams?: boolean }} [opts]
 * @returns {{ rule: string, text: string }[]}
 */
export function listPinViolations(code, opts = {}) {
  const out = [];
  const add = (text) => out.push({ rule: 'listPin', text: String(text).replace(/\s+/g, ' ').slice(0, 90) });
  const body = code.replace(/^\s*import\b[\s\S]*?;\s*$/gm, '');
  const once = (re) => [...body.matchAll(re)].length === 1;
  const nav = opts.navScreen ?? null;
  const sf = ts.createSourceFile('screen.tsx', body, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TSX);
  const bindings = bindingCounts(sf);

  if (nav === null) {
    if (!/\bconst\s*\{\s*(?:\w+\s*:\s*\w+\s*,\s*)*tripId:\s*tripParam\s*(?:,\s*\w+\s*:\s*\w+\s*)*\}\s*=\s*useLocalSearchParams<[^>]*>\(\)\s*;/.test(body)) add('tripId param is not read from useLocalSearchParams');
    if (!once(/\bparseRouteTripId\s*\(/g) || !/\bconst\s+route\s*=\s*parseRouteTripId\(\s*tripParam\s*\)\s*;/.test(body)) add('route is not parseRouteTripId(tripParam) once');
  } else {
    // 予定・地図：結果は1つの変数 `params` で受ける（`params.date`・`params.event`・`params.place` は検査の関数にしか渡さない規則は、単位 8 の試験が見る）。型に `tripId` を持つ
    if (!/\bconst\s+params\s*=\s*useLocalSearchParams<\{[^{}]*\btripId\?\s*:\s*string\s*\|\s*string\[\][^{}]*\}>\(\)\s*;/.test(body)) add('params is not useLocalSearchParams<{ …; tripId?: string | string[] }>()');
    if (!once(/\bparseRouteTripId\s*\(/g) || !/\bconst\s+route\s*=\s*parseRouteTripId\(\s*params\.tripId\s*\)\s*;/.test(body)) add('route is not parseRouteTripId(params.tripId) once');
  }
  if (!/\bconst\s+listTripId\s*=\s*screenTripId\(\s*route\s*,\s*activeTripId\s*\)\s*;/.test(body)) add('listTripId is not screenTripId(route, activeTripId)');
  if (!/\bconst\s+loadedTrip\s*=\s*useOpenedTrip\(\s*route\s*\)\s*;/.test(body)) add('loadedTrip is not useOpenedTrip(route)');
  if (!/\bconst\s+opened\s*=\s*openedTripView\(\s*\{\s*route\s*,\s*activeTrip\s*,\s*loaded:\s*loadedTrip\s*\}\s*\)\s*;/.test(body)) add('opened is not openedTripView({ route, activeTrip, loaded: loadedTrip })');
  const SPAN = /\bconst\s+span\s*=\s*scheduleTripSpan\(\s*\{\s*route\s*,\s*activeTrip\s*,\s*loaded:\s*loadedTrip\s*\}\s*\)\s*;/;
  if (nav === 'schedule' && !SPAN.test(body)) add('span is not scheduleTripSpan({ route, activeTrip, loaded: loadedTrip })');

  const resolves = [...body.matchAll(/\bresolve\w*Screen\s*\(/g)];
  if (resolves.length === 0) add('no resolveXxxScreen call');
  // 予定・地図の状態を決める関数は、それぞれ1つだけ（別の決め方・別の関数へすり替えない）
  const resolver = nav === 'schedule' ? 'resolveScheduleScreen' : nav === 'map' ? 'resolveMapScreen' : null;
  for (const m of resolves) {
    if (resolver !== null && !m[0].startsWith(resolver)) add(`resolver: ${m[0]}`);
    const inner = balancedInner(body, m.index + m[0].length - 1) ?? '';
    const trip = /\btripId\s*:\s*([^,}\n]*)/.exec(inner);
    if (!trip || trip[1].trim() !== 'listTripId') add(`tripId: ${trip ? trip[1].trim() : '(none)'}`);
    const gate = /\bopenedGate\s*:\s*([^,}\n]*)/.exec(inner);
    if (!gate || gate[1].trim() !== 'opened.gate') add(`openedGate: ${gate ? gate[1].trim() : '(none)'}`);
    // 案内の種類（操作の出し分け用）は `opened.banner` だけ。リストの一覧は必ず渡す（渡さないと、終了した旅行でも「前の旅行から写す」・別の旅行でも「記録として保存」が出る）
    const bannerKind = /\bopenedBanner\s*:\s*([^,}\n]*)/.exec(inner);
    if (bannerKind && bannerKind[1].trim() !== 'opened.banner') add(`openedBanner: ${bannerKind[1].trim()}`);
    if (opts.listsActions && !bannerKind) add('openedBanner: (none)');
  }
  if (resolver !== null && resolves.length !== 1) add(`${resolver} must be called once (${resolves.length})`);

  // 使用中の旅行は、決まった所だけ
  let rest = body
    .replace(/\bconst\s+activeTrip\s*=\s*useTripStore\(\s*\(s\)\s*=>\s*s\.activeTrip\s*\)\s*;/, '')
    .replace(/\bconst\s+activeTripId\s*=\s*activeTrip\?\.id\s*\?\?\s*null\s*;/, '')
    .replace(/\bscreenTripId\(\s*route\s*,\s*activeTripId\s*\)/, '')
    .replace(/\bopenedTripView\(\s*\{\s*route\s*,\s*activeTrip\s*,\s*loaded:\s*loadedTrip\s*\}\s*\)/, '');
  // 予定と、リストの一覧の「AI で提案」の旅行の日付：経路の旅行を見る `scheduleTripSpan` へ渡す所だけ
  if (nav === 'schedule' || opts.listsActions) rest = rest.replace(SPAN, '');
  // 予定：帯の点と選んだ日の札の色。名前を出している旅行の色だけを返す `openedTripTint` へ渡す、この 1 行だけ
  if (nav === 'schedule') rest = rest.replace(/\bconst\s+tint\s*=\s*openedTripTint\(\s*\{\s*route\s*,\s*activeTrip\s*,\s*loaded:\s*loadedTrip\s*\}\s*\)\s*;/, '');
  // 帯の旅行の色の点（画面に名前を出している旅行と同じ旅行の色だけを返す `openedTripTint`）。帯の `trip` へ渡す形だけ
  rest = rest.replace(/\btrip=\{(?:screen\.scope === 'daily' \? null : )?openedTripTint\(\s*\{\s*route\s*,\s*activeTrip\s*,\s*loaded:\s*loadedTrip\s*\}\s*\)\}/g, '');
  for (const m of rest.matchAll(/\bactiveTrip(?:Id)?\b/g)) add(rest.slice(Math.max(0, m.index - 20), m.index + 30));

  // 案内
  if (opts.listsActions) {
    // リストの一覧：日常の買い物には案内を出さない（案内の元は核の `listsOpenedBanner`）
    if (!/\bopenedTripBannerMessage\(\s*listsOpenedBanner\(\s*screen\.scope\s*,\s*opened\.banner\s*\)\s*\)/.test(body)) add('banner is not openedTripBannerMessage(listsOpenedBanner(screen.scope, opened.banner))');
  } else if (!/\bopenedTripBannerMessage\(\s*opened\.banner\s*\)/.test(body)) add('banner is not openedTripBannerMessage(opened.banner)');
  if (!/\bt\(\s*banner\.key\s*,\s*banner\.params\s*\)/.test(body)) add('banner message is not shown');
  if (!/\bscreen\.kind\s*===\s*'tripNotFound'/.test(body) || !/t\(\s*'proplus\.openedTrip\.notFound'\s*\)/.test(body)) add('tripNotFound state is not shown');

  // 追加の画面への道：経路で開いた時は tripId を渡す。引数の変数は `routeTripParams(route)`・`routeAddParams(route, { … })` で作ったものだけ（`route` は上の経路の引数の読み結果）
  const BUILDER = opts.ownerParams
    ? 'ownerAddParams\\(\\s*route\\s*,\\s*ownerRoute\\s*,\\s*\\{[^{}]*\\}\\s*\\)'
    : '(?:routeTripParams\\(\\s*route\\s*\\)|routeAddParams\\(\\s*route\\s*,\\s*\\{[^{}]*\\}\\s*\\))';
  const PARAM_DECL = (name) => new RegExp(`\\bconst\\s+${name}\\s*=\\s*${BUILDER}\\s*;`, 'g');
  const paramVars = new Set([...body.matchAll(new RegExp(`\\bconst\\s+(\\w+)\\s*=\\s*${BUILDER}\\s*;`, 'g'))].map((x) => x[1]));
  if (paramVars.size === 0) add('addParams is not routeTripParams(route) / routeAddParams(route, { … })');
  if (opts.ownerParams) {
    // PP-07：持ち主は経路の引数から決めた物だけ。`routeAddParams`・`routeTripParams` は持ち主が落ちるので使わない
    if (!once(/\bparseRouteOwner\s*\(/g) || !/\bconst\s+ownerRoute\s*=\s*parseRouteOwner\(\s*ownerParam\s*\)\s*;/.test(body)) add('ownerRoute is not parseRouteOwner(ownerParam) once');
    if (!/\bowner:\s*ownerParam\b[^{}]*\}\s*=\s*useLocalSearchParams</.test(body)) add('owner param is not read from useLocalSearchParams');
    if (!once(/\bresolveAttachmentTarget\s*\(/g) || !/\bconst\s+target\s*=\s*resolveAttachmentTarget\(\s*\{\s*state:\s*data\s*,\s*route\s*,\s*ownerRoute\s*\}\s*\)\s*;/.test(body)) add('target is not resolveAttachmentTarget({ state: data, route, ownerRoute }) once');
    for (const name of ['ownerRoute', 'target']) if (bindings.get(name) !== 1) add(`${name} is declared ${bindings.get(name) ?? 0} times`);
    for (const m of resolves) if (!/[{,]\s*target\s*(?:[,}]|$)/.test(balancedInner(body, m.index + m[0].length - 1) ?? '')) add('target is not passed to the resolver');
    for (const m of body.matchAll(/\b(?:routeAddParams|routeTripParams)\b/g)) add(`${m[0]} drops the owner`);
    for (const m of body.matchAll(/\bownerAddParams\s*\(/g)) {
      const [first, rest] = splitFirstArg(balancedInner(body, m.index + m[0].length - 1) ?? '');
      const [second, baseArg] = splitFirstArg(rest.replace(/^\s*,/, ''));
      if (!/^\s*route\s*$/.test(first) || !/^\s*ownerRoute\s*$/.test(second)) add(`ownerAddParams(${first.trim()}, ${second.trim()}, …)`);
      if (/\b(?:tripId|owner)\b|\.\.\.|\[/.test(baseArg)) add(`ownerAddParams base has tripId/owner/spread/computed key: ${baseArg.trim()}`);
    }
  } else if (/\bownerAddParams\b/.test(body)) add('ownerAddParams outside the attachments list');
  // 基の引数に `tripId`（別の旅行の id の直書き）・展開・計算した欄の名前を入れない：`tripId` は `routeAddParams` が足す唯一の欄（経路で開いた旅行だけ）
  for (const m of body.matchAll(/\brouteAddParams\s*\(/g)) {
    const inner = balancedInner(body, m.index + m[0].length - 1) ?? '';
    const [first, baseArg] = splitFirstArg(inner);
    if (!/^\s*route\s*$/.test(first)) add(`routeAddParams(${first.trim()}, …)`);
    if (/\btripId\b/.test(baseArg)) add(`routeAddParams base has tripId: ${baseArg.trim()}`);
    if (/\.\.\./.test(baseArg) || /\[/.test(baseArg)) add(`routeAddParams base has spread/computed key: ${baseArg.trim()}`);
  }
  // 作った変数：宣言はファイルに1つだけ（別の場所の同じ名前の変数で、確かめをすり抜けない）・使うのは `params: xxxParams` だけ（作った後に `tripId` を書き換えない・別の関数へ渡さない）
  for (const v of paramVars) {
    if ((bindings.get(v) ?? 0) !== 1) add(`${v} is declared ${bindings.get(v) ?? 0} times`);
    const used = body.replace(PARAM_DECL(v), '').replace(new RegExp(`\\bparams:\\s*${v}\\b(?![\\w$.\\[(])`, 'g'), '');
    for (const m of used.matchAll(new RegExp(`\\b${v}\\b`, 'g'))) add(`${v} is used other than as "params: ${v}": ${used.slice(Math.max(0, m.index - 15), m.index + 25)}`);
  }
  // 例外：リストの一覧の「記録として保存」（保存の画面を開く `openTab`）。`const openSave = (h: RecordSaveHandoff) => …` の中の1回だけ・`openSave`・`h` の宣言がそれぞれ1つだけ
  const saveSpan = opts.listsActions === true ? openSaveSpan(sf) : null;
  // `h` を書き換える書き方（`h = …`・`h += …`・`++h`・`h.pathname = …`・`delete h.x`・分割代入・`Object.assign(h, …)`）があれば例外を認めない（H-X25 B4 の直し：宣言が1つでも、代入で別の行き先にできた）
  const hWrites = opts.listsActions === true ? identifierWrites(sf, 'h') : [];
  const saveOk = saveSpan !== null && bindings.get('openSave') === 1 && bindings.get('h') === 1 && hWrites.length === 0;
  if (opts.listsActions === true && !saveOk && /\binternalHref\(\s*h\s*\)/.test(body)) add('internalHref(h) outside the single openSave(h: RecordSaveHandoff)');
  // 例外：予定の「地図で開く」。`mapHref` の宣言が1つだけで、形が決まった式・使うのは `router.push(internalHref(mapHref))` の1回だけ
  const MAP_HREF = /\bconst\s+mapHref\s*=\s*gate\.open\s*&&\s*shownTripId\s*!==\s*null\s*\?\s*routeMapHref\(\s*e\.placeId\s*,\s*data\.places\s*,\s*route\s*,\s*shownTripId\s*\)\s*:\s*null\s*;/g;
  const mapLinkOk = nav === 'schedule' && bindings.get('mapHref') === 1 && [...body.matchAll(MAP_HREF)].length === 1;
  if (nav === 'schedule' && !mapLinkOk) add('mapHref is not declared once as gate.open && shownTripId !== null ? routeMapHref(…) : null');
  let saveUses = 0;
  let mapUses = 0;
  // 移動の呼び出しは push だけでなく replace・dismissTo など全部（`replace` で追加の画面へ行く抜け道を作らない）
  const NAV = 'push|navigate|replace|dismissTo|prefetch|setParams';
  // 項目を開く `{ id }`・`{ id: row.id }`・`{ id: String(row.id) }`（表示している行の id。ドットの無い `String(id)`・計算した値は止める）
  const ID_VALUE = '[A-Za-z_]\\w*(?:\\.[A-Za-z_]\\w*)+';
  const FORM = new RegExp(`^\\s*\\{\\s*pathname:\\s*'[^']*',\\s*params:\\s*(?:(\\w+)|\\{\\s*id(?:\\s*:\\s*(?:${ID_VALUE}|String\\(\\s*${ID_VALUE}\\s*\\)))?\\s*\\})\\s*\\}\\s*$`);
  for (const m of body.matchAll(new RegExp(`\\brouter\\.(${NAV})\\s*\\(`, 'g'))) {
    const inner = balancedInner(body, m.index + m[0].length - 1) ?? '';
    const form = FORM.exec(inner);
    const mapLink = mapLinkOk && m[1] === 'push' && /^\s*internalHref\(\s*mapHref\s*\)\s*$/.test(inner) && mapUses === 0;
    if (mapLink) mapUses += 1;
    const ok = mapLink || (form !== null && (form[1] === undefined || paramVars.has(form[1])));
    if (!ok) add(m[0] + inner);
  }
  // 下タブへ移る `openTab`（`router.dismissTo`）。許すのはリストの一覧の「記録として保存」だけ：`openTab(internalHref(h))` の形（`h` は core が作った `RecordSaveHandoff`）で、`openSave` の中の1回だけ。
  // 直書きの行き先・2 回目・別名（呼び出さない参照）は止める
  for (const m of body.matchAll(/\bopenTab\b/g)) {
    const call = /^openTab\s*\(/.exec(body.slice(m.index));
    const inner = call ? balancedInner(body, m.index + call[0].length - 1) ?? '' : '';
    const handoff = call !== null && saveOk && /^\s*internalHref\(\s*h\s*\)\s*$/.test(inner) && m.index >= saveSpan.start && m.index < saveSpan.end && saveUses === 0;
    if (handoff) saveUses += 1;
    else add(`openTab: ${body.slice(m.index, m.index + 40)}`);
  }
  // `router` を移動の呼び出し以外の形で使わない（別名・分割代入・添字・呼び出さない参照は、上の確かめを通らずに追加の画面へ行ける）。行き先を持たない戻る系だけは許す
  for (const m of body.matchAll(new RegExp(`\\brouter\\b(?!\\.(?:${NAV})\\s*\\(|\\.(?:back|dismiss|dismissAll|canGoBack|canDismiss)\\b)`, 'g'))) add(`router: ${body.slice(m.index, m.index + 30)}`);
  return out;
}

/** 構文木の中の宣言（変数・引数・分割代入・関数・catch）の名前ごとの数。同じ名前を別の物へ付け替える・入れ子の中で隠す書き方を数える */
function bindingCounts(sf) {
  const counts = new Map();
  const add = (name) => counts.set(name, (counts.get(name) ?? 0) + 1);
  const addName = (n) => {
    if (ts.isIdentifier(n)) add(n.text);
    else if (ts.isObjectBindingPattern(n) || ts.isArrayBindingPattern(n)) for (const e of n.elements) if (ts.isBindingElement(e)) addName(e.name);
  };
  const visit = (n) => {
    if (ts.isVariableDeclaration(n) || ts.isParameter(n)) addName(n.name);
    else if ((ts.isFunctionDeclaration(n) || ts.isClassDeclaration(n)) && n.name) add(n.name.text);
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return counts;
}

/**
 * 識別子 `name` を**書き換える**書き方の一覧（構文木で見る。空なら書き換えが無い）。`bindingCounts` は宣言しか数えないので、宣言が1つでも `h = …` で別の物にできる穴を塞ぐ。
 * 書き換えとみなす物（対象は、括弧・`as`・`!`・型の断定を外し、`h.x`・`h['x']` の連鎖は根の `h` まで見る。`internalHref` は `h.pathname` を読むので `h.pathname = …` も同じ穴）：
 * ①代入（`=`・`+=`・`??=`・`||=`・`&&=` など、構文の「代入」の範囲全部）の左辺 ②前置・後置の `++`・`--` ③`delete` ④`for (h of …)`・`for (h in …)`（宣言でない変数）
 * ⑤分割代入の対象（`[h] = …`・`({ h } = …)`・`({ a: h } = …)`・`[...h] = …`・`[h = 1] = …`）
 * ⑥`h` を丸ごと関数へ渡す呼び出し（`Object.assign(h, …)` など中で書き換えられる）。`internalHref(h)` だけは許す（読むだけの変換）
 * ⑦`new Foo(h)`（`new` の引数に丸ごと渡す。コンストラクタの中で書き換えられる）・``tag`${h}` ``（タグ付きテンプレートの埋め込み。タグの関数が受け取って書き換えられる。H-X25 5-B B6 の検品の小）
 * 範囲外（未確認）：`h` を別の名前の変数へ入れて、その名前を書き換える書き方（`const g = h; g.pathname = …`）。
 * @param {import('typescript').SourceFile} sf
 * @param {string} name
 * @returns {string[]} 書き換えの式の文字
 */
function identifierWrites(sf, name) {
  const out = [];
  const unwrap = (e) => {
    while (ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isNonNullExpression(e) || ts.isTypeAssertionExpression(e) || ts.isSatisfiesExpression(e)) e = e.expression;
    return e;
  };
  // 書き込みの対象（左辺・分割の要素）が `name` を根に持つか
  const hits = (target) => {
    const e = unwrap(target);
    if (ts.isIdentifier(e)) return e.text === name;
    if (ts.isPropertyAccessExpression(e) || ts.isElementAccessExpression(e)) return hits(e.expression);
    if (ts.isArrayLiteralExpression(e)) return e.elements.some((x) => hits(x));
    if (ts.isObjectLiteralExpression(e)) return e.properties.some((p) => (ts.isShorthandPropertyAssignment(p) ? p.name.text === name : ts.isPropertyAssignment(p) ? hits(p.initializer) : ts.isSpreadAssignment(p) ? hits(p.expression) : false));
    if (ts.isSpreadElement(e)) return hits(e.expression);
    // 既定値つきの分割（`[h = 1] = …`・`({ a: h = 1 } = …)`）は、中の `h = 1` が**それ自身で代入**として `visit` に拾われるので、ここでは見ない
    return false;
  };
  const step = (op) => op === ts.SyntaxKind.PlusPlusToken || op === ts.SyntaxKind.MinusMinusToken;
  const visit = (n) => {
    if (ts.isBinaryExpression(n) && n.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && n.operatorToken.kind <= ts.SyntaxKind.LastAssignment) {
      if (hits(n.left)) out.push(n.getText(sf));
    } else if (ts.isPrefixUnaryExpression(n) && step(n.operator)) {
      if (hits(n.operand)) out.push(n.getText(sf));
    } else if (ts.isPostfixUnaryExpression(n) && step(n.operator)) {
      if (hits(n.operand)) out.push(n.getText(sf));
    } else if (ts.isDeleteExpression(n)) {
      if (hits(n.expression)) out.push(n.getText(sf));
    } else if ((ts.isForInStatement(n) || ts.isForOfStatement(n)) && !ts.isVariableDeclarationList(n.initializer)) {
      if (hits(n.initializer)) out.push(n.getText(sf).slice(0, 40));
    } else if (ts.isCallExpression(n) && !(ts.isIdentifier(n.expression) && n.expression.text === 'internalHref')) {
      for (const a of n.arguments) {
        const x = unwrap(ts.isSpreadElement(a) ? a.expression : a);
        if (ts.isIdentifier(x) && x.text === name) out.push(n.getText(sf).slice(0, 40));
      }
    } else if (ts.isNewExpression(n)) {
      // `new Foo(h)`・`new Foo(...h)`（引数の無い `new Foo` は `arguments` が無い）
      for (const a of n.arguments ?? []) {
        const x = unwrap(ts.isSpreadElement(a) ? a.expression : a);
        if (ts.isIdentifier(x) && x.text === name) out.push(n.getText(sf).slice(0, 40));
      }
    } else if (ts.isTaggedTemplateExpression(n) && ts.isTemplateExpression(n.template)) {
      // ``tag`${h}` ``：埋め込みの式が `h` そのもの（`${h.pathname}` は読むだけなので止めない）
      for (const span of n.template.templateSpans) {
        const x = unwrap(span.expression);
        if (ts.isIdentifier(x) && x.text === name) out.push(n.getText(sf).slice(0, 40));
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

/** `const openSave = (h: RecordSaveHandoff) => …` の矢印関数の範囲（引数が `h: RecordSaveHandoff` の1つだけの時。そうでなければ null） */
function openSaveSpan(sf) {
  let found = null;
  const visit = (n) => {
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.name.text === 'openSave' && n.initializer && ts.isArrowFunction(n.initializer)) {
      const f = n.initializer;
      const p = f.parameters[0];
      if (f.parameters.length === 1 && ts.isIdentifier(p.name) && p.name.text === 'h' && !p.questionToken && !p.dotDotDotToken && !p.initializer && p.type && p.type.getText(sf) === 'RecordSaveHandoff') {
        found = { start: f.getStart(sf), end: f.getEnd() };
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return found;
}

/**
 * `flow.run(` を呼ぶ処理の中で `router` を使っている所。**構文木で見る**（文字の切り出しでは、`move = (plan) => flow.run(...)` のような矢印関数の範囲が取れない）。
 * `flow.run(` を囲む関数を内側から外へたどり、**トップレベルの関数（部品・画面の本体）の1つ内側まで**を処理とみなす
 * （`remove()` の中の `Alert.alert(…, [{ onPress: () => flow.run(…) }])` なら、`onPress` の矢印関数と `remove()` の両方）。その範囲に識別子 `router` があれば返す
 * @param {string} code コメントを除いた画面のソース
 * @returns {string[]}
 */
export function handlerRouterUses(code) {
  const sf = ts.createSourceFile('screen.tsx', code, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TSX);
  const isFn = (n) => ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n) || ts.isArrowFunction(n) || ts.isMethodDeclaration(n);
  const isFlowRun = (n) => ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === 'run'
    && ts.isIdentifier(n.expression.expression) && n.expression.expression.text === 'flow';
  const scanned = new Set();
  const out = [];
  const scan = (root) => {
    const walk = (n) => {
      if (ts.isIdentifier(n) && n.text === 'router') out.push(code.slice(Math.max(0, n.getStart(sf) - 20), n.getEnd() + 30).replace(/\s+/g, ' '));
      ts.forEachChild(n, walk);
    };
    walk(root);
  };
  const visit = (n) => {
    if (isFlowRun(n)) {
      const chain = [];
      for (let p = n.parent; p; p = p.parent) if (isFn(p)) chain.push(p);
      // 一番外側（トップレベルの関数＝部品）を除く。トップレベルの関数しか無ければ、その関数の中
      const handlers = chain.length > 1 ? chain.slice(0, -1) : chain;
      const outer = handlers[handlers.length - 1];
      if (outer && !scanned.has(outer)) {
        scanned.add(outer);
        scan(outer);
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

/**
 * 操作の流れの hook（`hooks/use-apply-flow.ts`）が「React の状態と結ぶだけ」であることを、**数えて**確かめる（W-16a の検品の書き換え M24〜M27：判断は
 * `screen-flow-core.ts` の純粋関数にあり、そこは実行する試験で止める）。hook に残るのは、道具を渡すことと、純粋関数を1回ずつ呼ぶことだけ：
 * - 純粋関数の呼び出しが `buildApplyFlowDeps`・`resumeDeferredLeave`・`runApplyFlow`・`createBusyGate`・`createLeaveDeferral` で**1つずつ**
 * - 分岐が無い：`if`・`switch`・三項・ループ・`&&`・`||`・比較（`===` など）・`!`・`true`（`useState(false)` の `false` は2つだけ）。`?.` は1つ・`??` は1つ
 * - `opts` は `buildApplyFlowDeps(tools(), …, opts)` へ**そのまま**渡すだけ（`opts.…`・展開・作り直しは無い）
 * - `router` は `back`・`replace` の2か所だけ
 * - 道具（`FlowTools`）の結線は決まった形だけ（`isFocused: () => navigation.isFocused()` など）。結線の書き換え（常に真・常に back・旅行を作る）は止まる
 * @param {string} code コメントを除いた hook のソース
 * @returns {{ rule: string, text: string }[]}
 */
export function applyFlowHookViolations(code) {
  const out = [];
  const add = (rule, text) => out.push({ rule, text: String(text).replace(/\s+/g, ' ').slice(0, 100) });
  const sf = ts.createSourceFile('hook.ts', code, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
  const callCounts = new Map();
  const count = (name) => callCounts.set(name, (callCounts.get(name) ?? 0) + 1);
  let falseLiterals = 0;
  let optionalChains = 0;
  let nullish = 0;
  let routerUses = 0;
  const optsRefs = [];
  const walk = (n) => {
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression)) count(n.expression.text);
    if (ts.isIfStatement(n) || ts.isSwitchStatement(n) || ts.isConditionalExpression(n) || ts.isForStatement(n) || ts.isWhileStatement(n)
      || ts.isForOfStatement(n) || ts.isForInStatement(n) || ts.isDoStatement(n)) add('branch', n.getText(sf));
    if (ts.isBinaryExpression(n)) {
      const k = n.operatorToken.kind;
      if (k === ts.SyntaxKind.QuestionQuestionToken) nullish++;
      else if (k !== ts.SyntaxKind.EqualsToken) add('branch', n.getText(sf)); // `=` は代入（`fallback.current = …`）だけ許す
    }
    if (ts.isPrefixUnaryExpression(n) && n.operator === ts.SyntaxKind.ExclamationToken) add('branch', n.getText(sf));
    if (n.kind === ts.SyntaxKind.TrueKeyword) add('branch', 'true');
    if (n.kind === ts.SyntaxKind.FalseKeyword) falseLiterals++;
    if (ts.isPropertyAccessExpression(n) && n.questionDotToken) optionalChains++;
    if (ts.isSpreadElement(n) || ts.isSpreadAssignment(n)) add('spread', n.getText(sf));
    if (ts.isIdentifier(n) && n.text === 'router' && !ts.isImportSpecifier(n.parent)) routerUses++;
    if (ts.isIdentifier(n) && n.text === 'opts') optsRefs.push(n);
    ts.forEachChild(n, walk);
  };
  walk(sf);
  for (const name of ['buildApplyFlowDeps', 'resumeDeferredLeave', 'runApplyFlow', 'createBusyGate', 'createLeaveDeferral']) {
    if ((callCounts.get(name) ?? 0) !== 1) add('calls', `${name} is called ${callCounts.get(name) ?? 0} times (exactly once)`);
  }
  if (falseLiterals !== 2) add('branch', `${falseLiterals} false literals (only the two in useState(false))`);
  if (optionalChains !== 1) add('branch', `${optionalChains} optional chains (only navigation.getState()?.index)`);
  if (nullish !== 1) add('branch', `${nullish} nullish coalescing (only the fallback default)`);
  if (routerUses !== 2) add('router', `router used ${routerUses} times (only back and replace)`);
  // opts：引数の宣言と、buildApplyFlowDeps へのそのままの受け渡しだけ
  const optsOk = optsRefs.length === 2
    && optsRefs.every((r) => ts.isParameter(r.parent) || (ts.isCallExpression(r.parent) && ts.isIdentifier(r.parent.expression) && r.parent.expression.text === 'buildApplyFlowDeps' && r.parent.arguments[2] === r));
  if (!optsOk) add('opts', `opts usage (${optsRefs.map((r) => r.parent.getText(sf).slice(0, 40)).join(' | ')})`);
  // 結線
  const text = code.replace(/\s+/g, ' ').trim();
  const WIRING = [
    ['tool gate', 'gate: gate.current,'], ['tool deferral', 'deferral: deferral.current,'], ['tool readTrips', 'readTrips: readAllTrips,'],
    ['tool isFocused', 'isFocused: () => navigation.isFocused(),'], ['tool getStackIndex', 'getStackIndex: () => navigation.getState()?.index,'],
    ['tool getFallback', 'getFallback: () => fallback.current,'], ['tool back', 'back: () => router.back(),'],
    ['tool replace', 'replace: (href) => router.replace(href),'], ['tool messages and setters', 'fallbackError, unavailableError, setBusy, setErrors, setDeleting,'],
    ['resume on focus', 'resumeDeferredLeave(tools());'], ['run body', 'void runApplyFlow(buildApplyFlowDeps(tools(), () => apply(op), opts));'],
    ['fallback update', "fallback.current = args.fallback ?? '/proplus';"], ['fallback initial value', "useRef<Href>('/proplus')"],
    ['return value', 'return { busy, errors, deleting, run, clearErrors, isRunning };'],
    ['running flag', 'const isRunning = useCallback((): boolean => gate.current.running(), []);'],
  ];
  for (const [name, expected] of WIRING) if (!text.includes(expected)) add('wiring', `${name}: ${expected}`);
  return out;
}

/** `flow.run(` を呼ぶ所の数（画面ごとに数えて固定する：入口を足すとテストが落ちる） */
export function flowRunCount(code) {
  return [...code.matchAll(/\bflow\.run\s*\(/g)].length;
}

// ─── 読むだけの Pro+ の画面（書き込みが1つも無い画面。W-18 の横断検索） ──────────────────────────────

/**
 * 読むだけの Pro+ の画面（repo 相対のパス）。操作の流れ（`useApplyFlow`・`flow.run`）を使わない画面は `FLOW_SCREEN_PREFIXES` ではなく、ここへ足す。
 * 同じ一般の規則（`proplusScreenViolations`）に加えて、`readOnlyScreenViolations`（書き込み・通信・DB の直接の読み取りが無い）を全部へ当てる
 */
export const READ_ONLY_SCREEN_PATHS = ['src/app/proplus/search.tsx'];

/**
 * 読むだけの画面（コメントを除いたソース）の、**書き込み・外への出入りに当たる書き方**を返す（空なら守れている）。`proplusScreenViolations` と一緒に使う：
 * - `flow`：操作の流れ（`useApplyFlow`・`@/hooks/use-apply-flow`・`flow.run(`）を使わない（書き込みの道具を持たない）
 * - `write`：下書き（`setDraft`）・操作の組み立て（`buildXxxOp`）・保存の呼び出し（`save`・`remove`・`delete` で始まる store の関数）・SQL の書き込みの文字を持たない
 * - `import`：**許可リスト**（`SEARCH_IMPORT_ALLOW`）に無い import（モジュールも取り出す名前も）・名前空間／既定／副作用だけの import・再 export・`require(`・動的 `import(`
 *   （禁止語の表は、`Linking`・`expo-web-browser`・`expo-clipboard`・`expo-sharing`・別名の取り込みを見落とすので、許可リストに替えた。独立検品 F）。
 *   DB・旅行の hook・store・通信の道具は、許可リストに無いので止まる（記録のメモは `useHistoryMemoSearch`、旅行の名前は `useAllTripNames` が読む。
 *   旅行を選ぶ・通貨を変える副作用を画面が持たない。端末の中だけ・AI なし：D-19）
 * - `ident`：`globalThis`・`fetch`・`XMLHttpRequest`・`WebSocket` の識別子を、どの位置にも持たない
 * @param {string} code コメントを除いた画面のソース
 * @param {string} [path] 許可リストを引くための repo 相対パス（既定は検索の画面）。許可リストに無いパスは、import を1つも許さない
 * @returns {{ rule: string, text: string }[]}
 */
export function readOnlyScreenViolations(code, path = 'src/app/proplus/search.tsx') {
  const out = [];
  const add = (rule, m) => out.push({ rule, text: code.slice(Math.max(0, m.index - 20), m.index + 40).replace(/\s+/g, ' ') });
  for (const m of code.matchAll(/\buseApplyFlow\b|use-apply-flow|\bflow\.run\b|\bflow\b\s*=/g)) add('flow', m);
  for (const m of code.matchAll(/\bsetDraft\b|\bbuild\w*Op\b|\.runAsync\b|\bexecAsync\b|\bINSERT\b|\bUPDATE\s|\bDELETE\s|\bDROP\b|\bCREATE\s+TABLE\b|localStorage\.setItem/g)) add('write', m);
  out.push(...allowListViolations(code, path));
  return out;
}

/**
 * import の許可リスト（`SEARCH_IMPORT_ALLOW`）と、外へ出る入口の識別子（`BANNED_IDENTIFIERS`）の検査。**許可リストに無いパスは import を1つも許さない**。
 * 読むだけの画面（`readOnlyScreenViolations`）・添付の画面と hook（`ATTACHMENT_ALLOW_PATHS`）に当てる
 * @returns {{ rule: string, text: string }[]}
 */
export function allowListViolations(code, path) {
  return [...importAllowViolations(code, SEARCH_IMPORT_ALLOW[path] ?? {}, path), ...bannedIdentifierViolations(code, path)];
}

/** 添付（W-17）の画面・hook・部品のうち、許可リストと識別子の規則を当てるファイル（`SEARCH_IMPORT_ALLOW` に1つずつ載せる） */
export const ATTACHMENT_ALLOW_PATHS = [
  'src/app/proplus/attachments.tsx',
  'src/app/proplus/attachments-add.tsx',
  'src/app/proplus/attachments-detail.tsx',
  'src/hooks/use-attachment-image-add.ts',
  'src/hooks/use-attachment-document-add.ts',
  'src/hooks/use-open-attachment-url.ts',
  'src/hooks/use-open-attachment-file.ts',
  'src/hooks/attachment-file-uri.ts',
  // H-X72：添付の画面（と地図）が使う、横並びのボタンを積む hook
  'src/hooks/use-stack-when-wrapped.ts',
  // PP-07：持ち主の編集画面の入口（添付の一覧を開くだけ）
  'src/components/proplus/attachment-entry.tsx',
];

/**
 * 予定・場所の編集（単位3）の画面・hook のうち、許可リストと識別子の規則を当てるファイル（`SEARCH_IMPORT_ALLOW` に1つずつ載せる）。
 * この2画面は端末のカレンダー・Google・現在地を使うが、外のアプリ・端末の機能へ出る入口は2つの hook（`use-event-calendar.ts`・`use-place-location.ts`）だけ
 * （画面は `device-services` から `deviceTimeZone`〈端末の時間帯を読むだけ〉しか取り出せない。`Linking`・`expo-location`・`expo-calendar` は誰も取り出さない）
 */
export const EDIT_ALLOW_PATHS = [
  'src/app/proplus/event-edit.tsx',
  'src/app/proplus/place-edit.tsx',
  'src/hooks/use-event-calendar.ts',
  'src/hooks/use-place-location.ts',
  // PP-09-B：地図のリンクを開く hook と、公式の貼り付けボタンの部品
  'src/hooks/use-open-map-link.ts',
  'src/components/proplus/map-link-paste-button.tsx',
  // H-X50：入力がある時に戻る確認の hook
  'src/hooks/use-discard-guard.ts',
];

/**
 * H-X25 5-B：経路の引数 `tripId` で旅行を開く画面・旅行の行を読むだけの hook のうち、許可リストと識別子の規則を当てるファイル（`SEARCH_IMPORT_ALLOW` に1つずつ載せる）。
 * 画面を足したら（B3 の一覧・B2 の編集）ここと `SEARCH_IMPORT_ALLOW` の両方へ足す（B3b：予定・地図）
 */
export const OPENED_TRIP_ALLOW_PATHS = [
  'src/app/proplus/notes.tsx',
  'src/app/proplus/reminders.tsx',
  'src/app/proplus/attachments.tsx',
  'src/app/proplus/lists.tsx',
  'src/app/proplus/lists-copy.tsx',
  'src/app/proplus/notes-edit.tsx',
  'src/app/proplus/reminders-edit.tsx',
  'src/app/proplus/lists-edit.tsx',
  'src/app/proplus/attachments-add.tsx',
  'src/app/proplus/attachments-detail.tsx',
  'src/app/proplus/event-edit.tsx',
  'src/app/proplus/place-edit.tsx',
  'src/app/proplus/import.tsx',
  'src/app/proplus/schedule.tsx',
  'src/app/proplus/map.tsx',
  'src/hooks/use-opened-trip.native.ts',
  'src/hooks/use-opened-trip.ts',
];

/**
 * 横断検索の画面と、記録のメモの hook の **import の許可リスト**（repo 相対のパス → モジュール → 取り出してよい名前）。
 * 足す時は、足す理由（外へ出ない・書かない）を確かめてからここへ足す（足さないと静的テストが落ちる）。`react-native` からは `ScrollView`・`View` だけ
 * （`Linking` は取り出せない）、`expo-router` からは `router` だけ。`expo-web-browser`・`expo-sharing` などはモジュールごと許可していない（`expo-clipboard` は公式の貼り付けボタンの部品だけが、ボタンと使えるかの値を取り出せる）
 *
 * 添付（W-17）の画面・hook（`ATTACHMENT_ALLOW_PATHS`）も同じ表に載せる。`Linking` を取り出せるのは `use-open-attachment-url.ts` と地図のリンクの `use-open-map-link.ts`（PP-09-B）だけ、`expo-image-picker` を取り出せるのは
 * `use-attachment-image-add.ts` だけ（画面は取り出せない）。`expo-file-system` は誰も取り出さない（画像の場所は `attachment-file-uri.ts` が `proPlusPlatform` から組む）。
 * 検索の画面の `screen-flow-core` からは `createTapGate`・`internalHref` だけ
 * （`internalHref` は、検索語を外のアプリへ渡す経路を作らないための検査の関数。検索の許可リストへ足したのはこれだけ）
 */
export const SEARCH_IMPORT_ALLOW = {
  'src/components/proplus/attachment-entry.tsx': {
    '@/theme/tokens': ['featureColor'],
    '@/components/domain/feature-icons': ['FEATURE_ICONS'],
    'expo-router': ['router'],
    react: ['useRef'],
    '@/components/proplus/proplus-ui': ['pp'],
    '@/components/themed-text': ['ThemedText'],
    '@/components/ui/SectionCard': ['SectionCard'],
    '@/components/ui/SettingRow': ['SettingRow'],
    '@/hooks/use-proplus': ['useProPlusAccess'],
    '@/i18n': ['useT'],
    '@/lib/proplus/attachment-owner-core': ['ItemOwner'],
    '@/lib/proplus/attachments-screen-core': ['attachmentEntryView'],
    '@/lib/proplus/screen-flow-core': ['createTapGate'],
    '@/stores/proplus-store': ['useProPlusStore'],
  },
  // PP-04：メモと予定の相互の移動（相手の画面を開くだけ）
  'src/components/proplus/trip-links.tsx': {
    '@/theme/tokens': ['featureColor'],
    '@/components/domain/FeatureHead': ['FeatureTile'],
    'expo-router': ['router', 'useLocalSearchParams'],
    react: ['useRef'],
    '@/components/proplus/proplus-ui': ['pp', 'Row'],
    '@/components/themed-text': ['ThemedText'],
    '@/components/ui/GhostButton': ['GhostButton'],
    '@/components/ui/SectionCard': ['SectionCard'],
    '@/hooks/use-proplus': ['useProPlusAccess'],
    '@/i18n': ['useT'],
    '@/lib/proplus/opened-trip-core': ['RouteTripId'],
    '@/lib/proplus/screen-flow-core': ['createTapGate'],
    '@/lib/proplus/trip-links-core': ['arrivedByLink', 'eventNoteRows', 'noteEventLink', 'noteOpenParams'],
    '@/stores/proplus-store': ['useProPlusStore'],
  },
  'src/app/proplus/search.tsx': {
    '@/components/domain/FeatureHead': ['FeatureCard', 'FeatureCardProps'],
    '@/components/domain/feature-icons': ['RECORDS_ICON'],
    'expo-router': ['router'],
    react: ['useRef', 'useState'],
    'react-native': ['ScrollView', 'View'],
    '@/components/proplus/proplus-ui': ['AccessNotice', 'joinSubParts', 'Notice', 'pp', 'Row'],
    '@/components/themed-text': ['ThemedText'],
    '@/components/ui/EmptyState': ['EmptyState'],
    '@/components/ui/FormInput': ['FormInput'],
    '@/components/ui/KeyboardDoneBar': ['KeyboardDoneBar'],
    '@/components/ui/SectionCard': ['SectionCard'],
    '@/hooks/use-all-trip-names': ['useAllTripNames'],
    // 層ごとの件数だけを端末に数える（PP-10 §3-8。打った文・結果は残さない・外へ出ない）
    '@/hooks/use-ask-search-count': ['useAskSearchCount'],
    '@/hooks/use-debounced-value': ['useDebouncedValue'],
    '@/hooks/use-history-memo-search': ['useHistoryMemoSearch'],
    '@/hooks/use-proplus': ['useProPlusAccess', 'useProPlusData'],
    '@/hooks/use-search-view': ['useSearchView'],
    '@/i18n': ['useAppLanguage', 'useT'],
    // 予定の日付と時刻の文（表示の書式と、端末の時間帯を読むだけ。予定の画面と同じ部品）
    '@/i18n/region-format': ['REGION_FORMAT'],
    '@/lib/proplus/device-services': ['deviceTimeZone'],
    '@/utils/format': ['formatDisplayNumberText'],
    '@/utils/locale-date-core': ['formatEventTimeLocal'],
    '@/lib/proplus/screen-flow-core': ['createTapGate', 'internalHref'],
    '@/lib/proplus/search-screen-core': [
      'factText', 'groupHeadingCountKey', 'pickSearchTerm', 'resolveSearchScreen', 'scopeText', 'SEARCH_DEBOUNCE_MS', 'SEARCH_GROUP_HEADINGS',
      'SEARCH_NOTICE_KEYS', 'SEARCH_QUERY_MAX_LENGTH', 'SearchRow',
    ],
  },
  'src/hooks/use-attachment-document-add.ts': {
    'expo-router': ['router', 'useFocusEffect', 'useNavigation', 'Href'],
    react: ['useCallback', 'useEffect', 'useRef', 'useState'],
    '@/hooks/use-trip-reader': ['useTripReader'],
    '@/i18n': ['useT'],
    '@/lib/proplus/attachments-file-core': ['runFileAdd', 'runFilePick', 'PickedDocument'],
    '@/lib/proplus/document-picker-bridge': ['documentPickerBridge'],
    '@/lib/proplus/proplus-v2-core': ['AttachmentOwner'],
    '@/lib/proplus/screen-flow-core': ['buildApplyFlowDeps', 'createBusyGate', 'createLeaveDeferral', 'resumeDeferredLeave', 'runApplyFlow', 'FlowTools'],
    '@/stores/proplus-store': ['useProPlusStore'],
  },
  'src/hooks/use-open-attachment-file.ts': {
    react: ['useCallback', 'useRef', 'useState'],
    '@/i18n': ['useT'],
    '@/lib/proplus/attachment-share': ['attachmentShareDeps'],
    '@/lib/proplus/attachments-file-core': ['previewAttachmentPdf', 'SHARE_FILE_ERROR_KEYS', 'shareAttachmentFile', 'PreviewPdfOutcome', 'ShareFileOutcome'],
    '@/lib/proplus/pdf-preview-bridge': ['pdfPreviewBridge'],
    '@/lib/proplus/attachments-screen-core': ['ATTACHMENT_KIND_KEYS'],
    '@/lib/proplus/proplus-v2-core': ['Attachment'],
    '@/lib/proplus/screen-flow-core': ['createBusyGate'],
  },
  'src/app/proplus/attachments.tsx': {
    '@/lib/proplus/proplus-v2-core': ['AttachmentKind'],
    '@/components/domain/FeatureHead': ['FeatureBand', 'FeatureTile'],
    'expo-router': ['router', 'useLocalSearchParams'],
    react: ['useRef'],
    '@/hooks/use-attachment-document-add': ['documentAddAvailable'],
    'react-native': ['ScrollView', 'View'],
    '@/components/proplus/no-trip-guide': ['NoTripGuide'],
    '@/components/proplus/proplus-ui': ['AccessNotice', 'joinSubParts', 'Notice', 'pp', 'Row'],
    '@/components/themed-text': ['ThemedText'],
    '@/components/ui/EmptyState': ['EmptyState'],
    '@/components/ui/PrimaryButton': ['PrimaryButton'],
    '@/components/ui/SectionCard': ['SectionCard'],
    '@/hooks/use-opened-trip': ['useOpenedTrip'],
    '@/hooks/use-proplus': ['useProPlusAccess', 'useProPlusData'],
    '@/hooks/use-stack-when-wrapped': ['useStackWhenWrapped'],
    '@/i18n': ['useT'],
    '@/lib/proplus/attachment-owner-core': ['ownerAddParams', 'parseRouteOwner', 'resolveAttachmentTarget'],
    '@/lib/proplus/attachments-screen-core': [
      'ATTACHMENT_WRITE_NOTICE_KEYS', 'attachmentBlockParams', 'attachmentsNoTripMessageKey', 'buildAttachmentsListView', 'resolveAttachmentsScreen',
    ],
    '@/lib/proplus/opened-trip-core': ['openedTripTint', 'openedTripBannerMessage', 'openedTripView', 'parseRouteTripId', 'screenTripId'],
    '@/lib/proplus/screen-flow-core': ['createTapGate'],
    '@/stores/trip-store': ['useTripStore'],
    '@/utils/format': ['formatDisplayNumberText'],
  },
  'src/app/proplus/attachments-add.tsx': {
    '@/components/domain/FeatureHead': ['FeatureCard'],
    'expo-router': ['useLocalSearchParams'],
    react: ['useEffect', 'useRef', 'useState'],
    '@/components/ui/GhostButton': ['GhostButton'],
    '@/hooks/use-attachment-document-add': ['documentAddAvailable', 'useAttachmentDocumentAdd'],
    '@/lib/proplus/attachments-file-core': ['PickedDocument'],
    '@/utils/format': ['formatDisplayNumberText'],
    'react-native': ['ScrollView', 'View'],
    '@/lib/proplus/draft-notice-core': ['notAddedShown'],
    '@/components/proplus/no-trip-guide': ['NoTripGuide'],
    '@/components/proplus/proplus-ui': ['AccessNotice', 'Notice', 'pp', 'ProPlusError'],
    '@/components/themed-text': ['ThemedText'],
    '@/components/ui/FormInput': ['FormInput'],
    '@/components/ui/KeyboardDoneBar': ['KeyboardDoneBar'],
    '@/components/ui/PrimaryButton': ['PrimaryButton'],
    '@/hooks/use-apply-flow': ['useApplyFlow', 'ApplyFlow'],
    '@/hooks/use-attachment-image-add': ['cameraAddAvailable', 'useAttachmentImageAdd'],
    '@/hooks/use-opened-trip': ['useOpenedTrip'],
    '@/hooks/use-proplus': ['useNoContract', 'useProPlusAccess', 'useProPlusData'],
    '@/i18n': ['useT'],
    '@/lib/proplus/attachment-owner-core': ['attachmentOwnerKey', 'ownerFallbackParams', 'parseRouteOwner', 'resolveAttachmentTarget'],
    '@/lib/proplus/proplus-v2-core': ['AttachmentOwner'],
    '@/lib/proplus/attachments-ops-core': ['buildSaveUrlOp'],
    '@/lib/proplus/attachments-screen-core': [
      'ATTACHMENT_KIND_KEYS', 'attachmentFileMaxMb', 'formatMegabytes',
      'applyAttachmentPatch', 'ATTACHMENT_WRITE_NOTICE_KEYS', 'attachmentAddControls', 'attachmentBlockParams', 'attachmentLimitView',
      'checkAttachmentDraft', 'EMPTY_ATTACHMENT_DRAFT', 'parseAddMode', 'resolveAttachmentEdit', 'AttachmentAddMode', 'AttachmentDraft',
      'sameAttachmentDraft', 'cameraSpaceMessage', 'holdsShot', 'keptShotKey',
    ],
    '@/lib/proplus/opened-trip-core': ['initialOpenedPin', 'openedTripBannerMessage', 'openedTripView', 'parseRouteTripId', 'settleOpenedPin', 'OpenedPin', 'OpenedTripBanner'],
    '@/stores/trip-store': ['useTripStore'],
  },
  'src/app/proplus/attachments-detail.tsx': {
    '@/theme/tokens': ['featureColor'],
    'expo-image': ['Image'],
    'expo-router': ['useLocalSearchParams'],
    react: ['useState'],
    'react-native': ['Alert', 'ScrollView', 'View'],
    '@/components/proplus/no-trip-guide': ['NoTripGuide'],
    '@/components/proplus/proplus-ui': ['AccessNotice', 'Notice', 'pp', 'ProPlusError'],
    '@/components/themed-text': ['ThemedText'],
    '@/components/ui/GhostButton': ['GhostButton'],
    '@/components/ui/PrimaryButton': ['PrimaryButton'],
    '@/hooks/attachment-file-uri': ['attachmentFileUri'],
    '@/hooks/use-all-trip-names': ['useAllTripNames'],
    '@/hooks/use-apply-flow': ['useApplyFlow', 'ApplyFlow'],
    '@/hooks/use-open-attachment-url': ['useOpenAttachmentUrl'],
    '@/hooks/use-open-attachment-file': ['useOpenAttachmentFile'],
    '@/hooks/use-proplus': ['useProPlusAccess', 'useProPlusData'],
    '@/i18n': ['useT'],
    '@/lib/proplus/attachments-ops-core': ['buildRemoveAttachmentOp'],
    '@/lib/proplus/attachments-screen-core': [
      'ATTACHMENT_DELETE_KEYS', 'ATTACHMENT_WRITE_NOTICE_KEYS', 'attachmentOtherTripNotice', 'buildAttachmentDetail', 'resolveAttachmentEdit',
      'AttachmentActions', 'AttachmentsWriteNotice',
    ],
    '@/lib/proplus/opened-trip-core': ['initialOpenedPin', 'parseRouteTripId', 'routeTripParams', 'settleOpenedPin', 'OpenedPin'],
    '@/lib/proplus/proplus-v2-core': ['Attachment'],
    '@/stores/trip-store': ['useTripStore'],
    '@/utils/format': ['formatDisplayNumberText'],
  },
  'src/hooks/use-attachment-image-add.ts': {
    // PP-07 のカメラ：撮る・許可を聞く（撮った写真は `cache` に置くだけで、外へは出ない）。`Platform` は Web で撮る入口を隠すため
    'expo-image-picker': ['launchCameraAsync', 'launchImageLibraryAsync', 'requestCameraPermissionsAsync', 'ImagePickerOptions'],
    'react-native': ['Platform'],
    '@/lib/camera-denied-alert': ['showCameraDeniedAlert'],
    // 写真を保存の前に小さくする（端末の中だけ。部品は bridge が条件の揃った時にだけ読む）
    '@/lib/proplus/attachments-shrink-core': ['shrinkImage'],
    '@/lib/proplus/image-shrink-bridge': ['imageShrinkBridge'],
    'expo-router': ['router', 'useFocusEffect', 'useNavigation', 'Href'],
    react: ['useCallback', 'useEffect', 'useRef', 'useState'],
    '@/hooks/use-trip-reader': ['useTripReader'],
    '@/i18n': ['useT'],
    // 足せた後に、その 1 つの写しを消す（端末の中だけ）
    '@/lib/proplus/attachment-share': ['removePickedImageCopy'],
    '@/lib/proplus/attachments-screen-core': ['keptShotKey', 'pickFromCamera', 'runImageAdd', 'KeptShot', 'PickImageResult'],
    '@/lib/proplus/proplus-v2-core': ['AttachmentOwner'],
    '@/lib/proplus/screen-flow-core': ['buildApplyFlowDeps', 'createBusyGate', 'createLeaveDeferral', 'resumeDeferredLeave', 'runApplyFlow', 'FlowTools'],
    '@/stores/proplus-store': ['useProPlusStore'],
  },
  'src/hooks/use-open-attachment-url.ts': {
    react: ['useCallback', 'useState'],
    'react-native': ['Linking'],
    '@/i18n': ['useT'],
    '@/lib/proplus/attachments-screen-core': ['openHttpsUrl', 'openOutcomeMessage'],
  },
  'src/hooks/use-stack-when-wrapped.ts': {
    react: ['useState'],
    'react-native': ['useWindowDimensions', 'LayoutChangeEvent', 'StyleProp', 'ViewStyle'],
    '@/theme/tokens': ['typography'],
  },
  'src/hooks/attachment-file-uri.ts': {
    '@/lib/proplus/attachment-files': ['resolveAttachmentAbsPath'],
    '@/lib/proplus/proplus-storage': ['proPlusPlatform'],
  },
  'src/hooks/use-history-memo-search.ts': {
    'expo-sqlite': ['useSQLiteContext'],
    react: ['useEffect', 'useMemo', 'useRef', 'useState'],
    '@/db/queries/history-search': ['HISTORY_MEMO_LIMIT_DEFAULT', 'searchHistoryMemo'],
    '@/i18n': ['useAppLanguage'],
    '@/lib/proplus/search-screen-core': ['createLatestGate', 'resolveHistorySearch', 'shouldSearchHistory', 'HistoryDone', 'HistorySearchState'],
  },
  'src/hooks/use-history-memo-search.web.ts': {
    react: ['useEffect', 'useMemo', 'useRef', 'useState'],
    '@/db/queries/history-search': ['HISTORY_MEMO_LIMIT_DEFAULT', 'selectHistoryMemoHits', 'HistoryMemoHit'],
    '@/i18n': ['useAppLanguage'],
    '@/lib/proplus/proplus-search-core': ['searchNeedle'],
    '@/lib/proplus/search-screen-core': ['createLatestGate', 'resolveHistorySearch', 'shouldSearchHistory', 'HistoryDone', 'HistorySearchState'],
  },
  // 予定・場所の編集（単位3）：画面と、端末の機能へ出る2つの hook（`EDIT_ALLOW_PATHS`）
  'src/app/proplus/event-edit.tsx': {
    // 配色（機能の頭のカードと見出しの色。描くだけ）
    '@/components/domain/FeatureHead': ['FeatureCard'],
    '@/theme/tokens': ['featureColor'],
    // PP-04：メモと予定の相互の移動
    '@/components/proplus/trip-links': ['EventNotes'],
    '@/lib/proplus/draft-notice-core': ['notAddedShown'],
    '@/lib/proplus/attachment-owner-core': ['eventDeleteMessage'],
    '@/components/proplus/attachment-entry': ['AttachmentEntry'],
    '@/components/proplus/no-trip-guide': ['NoTripGuide'],
    '@/components/proplus/proplus-ui': ['AccessNotice', 'Chip', 'joinSubParts', 'Notice', 'pp', 'ProPlusError'],
    '@/components/themed-text': ['ThemedText'],
    '@/components/ui/FormInput': ['FormInput'],
    '@/components/ui/GhostButton': ['GhostButton'],
    '@/components/ui/KeyboardDoneBar': ['KeyboardDoneBar'],
    '@/components/ui/PrimaryButton': ['PrimaryButton'],
    '@/components/ui/SecondaryButton': ['SecondaryButton'],
    '@/hooks/use-all-trip-names': ['useAllTripNames'],
    '@/hooks/use-apply-flow': ['useApplyFlow', 'ApplyFlow'],
    '@/hooks/use-event-calendar': ['useEventCalendar'],
    '@/hooks/use-open-map-link': ['useOpenMapLink'],
    '@/hooks/use-opened-trip': ['useOpenedTrip'],
    '@/hooks/use-proplus': ['useContractLapsed', 'useNoContract', 'useProPlusAccess', 'useProPlusData'],
    '@/i18n': ['useT'],
    '@/lib/proplus/device-services': ['deviceTimeZone'],
    '@/lib/proplus/edit-screen-common-core': ['editOtherTripNotice', 'EDIT_WRITE_NOTICE_KEYS', 'EditWriteNotice', 'applyReloadPatch', 'reloadedDraft'],
    '@/lib/proplus/events-ops-core': ['buildRemoveEventOp', 'buildSaveEventOp'],
    '@/lib/proplus/events-screen-core': ['applyEventDraftPatch', 'calendarAlertFor', 'duplicateParams', 'eventCalendarRequest', 'eventDuplicate', 'eventFormControls', 'eventFormTrip', 'eventFormTripRoute', 'eventLastTz', 'eventLengthLine', 'eventNeedsZoneCheck', 'eventPlaceChoices', 'eventPreviousZones', 'eventSaveWarnings', 'eventTripRange', 'eventZoneCheckAlert', 'GOOGLE_CALENDAR_FAILED_KEY', 'liveEventById', 'openEventDraft', 'resolveEventEdit', 'showEndZone', 'todayLocalDate', 'zoneCandidates', 'EventDraft', 'sameEventDraft'],
    '@/lib/proplus/opened-trip-core': ['initialOpenedPin', 'openedTripBannerMessage', 'openedTripView', 'parseRouteTripId', 'routeTripParams', 'settleOpenedPin', 'OpenedPin', 'OpenedTripBanner', 'OpenedTripLoad', 'RouteTripId'],
    '@/lib/proplus/schedule-nav-core': ['openableLinkPlace', 'placeMapHref'],
    '@/lib/proplus/screen-flow-core': ['createTapGate', 'internalHref'],
    '@/lib/proplus/trip-events-core': ['EVENT_KIND_KEYS', 'EVENT_KINDS'],
    '@/stores/trip-store': ['useTripStore'],
    'expo-router': ['router', 'useLocalSearchParams'],
    react: ['useRef', 'useState'],
    'react-native': ['Alert', 'ScrollView', 'Switch', 'View'],
  },
  'src/hooks/use-discard-guard.ts': {
    'expo-router': ['useNavigation'],
    'expo-router/react-navigation': ['usePreventRemove'],
    react: ['useEffect', 'useRef'],
    '@/stores/record-name-handoff': ['recordNameDropper'],
    '@/i18n': ['useT', 'MessageKey'],
    '@/hooks/use-unsaved-screen': ['useUnsavedScreen'],
    '@/lib/discard-confirm': ['confirmDiscard'],
  },
  'src/app/proplus/import.tsx': {
    '@/components/domain/FeatureHead': ['FeatureCard'],
    '@/theme/tokens': ['featureColor'],
    '@/components/proplus/itinerary-read-panel': ['ItineraryReadPanel'],
    '@/components/proplus/itinerary-review': ['ItineraryReview'],
    '@/components/proplus/map-link-paste-button': ['MapLinkPasteButton'],
    '@/components/proplus/no-trip-guide': ['NoTripGuide'],
    '@/components/proplus/proplus-ui': ['AccessNotice', 'Chip', 'joinSubParts', 'Notice', 'pp', 'ProPlusError'],
    '@/components/themed-text': ['ThemedText'],
    '@/components/ui/FormInput': ['FormInput'],
    '@/components/ui/KeyboardDoneBar': ['KeyboardDoneBar'],
    '@/components/ui/PrimaryButton': ['PrimaryButton'],
    '@/components/ui/SecondaryButton': ['SecondaryButton'],
    // PP-09-C：受け箱の 1 件目を読む・利用者の「捨てる」で 1 件を消す
    '@/lib/proplus/share-inbox-core': ['inboxInputText', 'inboxItemLinks', 'inboxLinkCompletes', 'isShareEntry', 'InboxItem'],
    '@/stores/share-inbox-store': ['consumeSharedItem', 'useShareInboxStore'],
    '@/hooks/use-apply-flow': ['useApplyFlow', 'ApplyFlow'],
    '@/hooks/use-discard-guard': ['useDiscardGuard'],
    '@/hooks/use-itinerary-import': ['useItineraryImport'],
    '@/hooks/use-opened-trip': ['useOpenedTrip'],
    '@/hooks/use-proplus': ['useProPlusAccess', 'useProPlusData'],
    '@/i18n': ['useT'],
    '@/lib/proplus/device-services': ['deviceTimeZone'],
    '@/lib/proplus/edit-screen-common-core': ['EDIT_WRITE_NOTICE_KEYS'],
    '@/lib/proplus/events-screen-core': ['eventFormTrip', 'eventLastTz', 'eventLengthLine', 'eventNeedsZoneCheck', 'eventPreviousZones', 'eventTripRange', 'eventZoneCheckAlert', 'openEventDraft', 'showEndZone', 'todayLocalDate', 'zoneCandidates'],
    '@/lib/proplus/import-core': ['buildImportOp', 'importDraftProblems', 'linkFormAllDay', 'linkFormHasMemo', 'linkFormTimes', 'linkFormTitle', 'ImportEntry'],
    '@/lib/proplus/import-screen-core': [
      'applyImportPatch', 'EMPTY_IMPORT_DRAFT', 'importActiveForm', 'importControls', 'importHasInput', 'importLeaveNeedsConfirm', 'importNameCandidate', 'importPlaceView', 'importScreenView',
      'importSubmit', 'importTextIssues', 'linkChoices', 'parseImportEntry', 'resolveImportEdit', 'ImportEditState', 'ImportPatch', 'ImportScreenDraft',
    ],
    '@/lib/proplus/itinerary-screen-core': ['itineraryHasWork', 'itineraryLeaveGuard', 'itineraryTookAll', 'ItineraryForward'],
    '@/lib/proplus/opened-trip-core': ['initialOpenedPin', 'openedTripBannerMessage', 'openedTripView', 'parseRouteTripId', 'routeTripParams', 'settleOpenedPin', 'OpenedPin', 'OpenedTripBanner', 'OpenedTripLoad'],
    '@/lib/proplus/screen-flow-core': ['createTapGate'],
    '@/lib/proplus/trip-events-core': ['EVENT_KIND_KEYS', 'EVENT_KINDS'],
    '@/stores/trip-store': ['useTripStore'],
    'expo-router': ['useLocalSearchParams'],
    react: ['useEffect', 'useRef', 'useState'],
    'react-native': ['Alert', 'ScrollView', 'Switch', 'View'],
  },
  'src/app/proplus/place-edit.tsx': {
    '@/lib/proplus/draft-notice-core': ['notAddedShown'],
    // 配色（機能の頭のカードと見出しの色。描くだけ）
    '@/components/domain/FeatureHead': ['FeatureCard'],
    '@/theme/tokens': ['featureColor'],
    '@/components/proplus/map-canvas': ['MapCanvas'],
    '@/components/proplus/map-link-paste-button': ['MapLinkPasteButton'],
    '@/components/proplus/proplus-ui': ['AccessNotice', 'Chip', 'Notice', 'pp', 'ProPlusError', 'Row'],
    '@/components/themed-text': ['ThemedText'],
    '@/components/ui/FormInput': ['FormInput'],
    '@/components/ui/GhostButton': ['GhostButton'],
    '@/components/ui/KeyboardDoneBar': ['KeyboardDoneBar'],
    '@/components/ui/PrimaryButton': ['PrimaryButton'],
    '@/components/ui/SecondaryButton': ['SecondaryButton'],
    '@/hooks/use-all-trip-names': ['useAllTripNames'],
    '@/hooks/use-apply-flow': ['useApplyFlow', 'ApplyFlow'],
    '@/hooks/use-open-map-link': ['useOpenMapLink'],
    '@/hooks/use-opened-trip': ['useOpenedTrip'],
    '@/hooks/use-place-location': ['usePlaceLocation'],
    '@/hooks/use-proplus': ['useContractLapsed', 'useNoContract', 'useProPlusAccess', 'useProPlusData'],
    '@/hooks/use-trip-records': ['useTripRecords'],
    '@/i18n': ['useAppLanguage', 'useT'],
    '@/i18n/region-format': ['REGION_FORMAT'],
    '@/lib/proplus/edit-screen-common-core': ['editOtherTripNotice', 'EDIT_WRITE_NOTICE_KEYS', 'EditWriteNotice', 'reloadedDraft'],
    '@/lib/proplus/opened-trip-core': ['initialOpenedPin', 'openedTripBannerMessage', 'openedTripView', 'parseRouteTripId', 'routeTripParams', 'settleOpenedPin', 'OpenedPin', 'OpenedTripBanner'],
    '@/lib/proplus/places-ops-core': ['buildRemovePlaceOp', 'buildSavePlaceOp', 'buildToggleLinkOp'],
    '@/lib/proplus/places-core': ['placeForRecord'],
    '@/lib/proplus/places-screen-core': ['applyPlaceDraftPatch', 'blurredLinkPatch', 'chosenCoord', 'clearedLinkPatch', 'coordNoteKey', 'linkRecordOf', 'livePlaceById', 'manualCoordPatch', 'openPlaceDraft', 'parsePlaceEntryParams', 'pastedLinkPatch', 'pickedCoordPatch', 'placeDraftPin', 'placeFormControls', 'placeLinkedHistoryIds', 'placeLinkView', 'placeOtherPins', 'resolvePlaceEdit', 'buildPlaceRecordsView', 'PlaceDraft', 'samePlaceDraft', 'samePlaceSaved', 'applyPlaceReloadPatch'],
    '@/lib/proplus/schedule-nav-core': ['placeEventsSection'],
    '@/lib/proplus/screen-flow-core': ['createTapGate', 'internalHref'],
    '@/stores/trip-store': ['useTripStore'],
    '@/utils/format': ['formatHomeAmount'],
    '@/utils/locale-date-core': ['formatEventTimeLocal'],
    'expo-router': ['router', 'useLocalSearchParams'],
    react: ['useEffect', 'useRef', 'useState'],
    'react-native': ['Alert', 'ScrollView', 'View'],
  },
  // H-X25 5-B：経路の引数 tripId で旅行を開く画面（メモの一覧・追加）と、旅行の行を読むだけの hook（`OPENED_TRIP_ALLOW_PATHS`）。
  // hook が取り出せるのは、旅行を1件読む `getTripById`（書く関数・store・設定・`useTrips` は取り出せない）
  'src/app/proplus/notes.tsx': {
    '@/components/domain/FeatureHead': ['FeatureBand', 'FeatureTile'],
    '@/lib/proplus/attachment-owner-core': ['attachmentRowPart'],
    'expo-router': ['router', 'useLocalSearchParams'],
    'react-native': ['ScrollView', 'View'],
    react: ['useRef', 'useState'],
    '@/components/proplus/no-trip-guide': ['NoTripGuide'],
    '@/components/proplus/proplus-ui': ['AccessNotice', 'Chip', 'joinSubParts', 'Notice', 'pp', 'ProPlusError', 'Row'],
    '@/components/themed-text': ['ThemedText'],
    '@/components/ui/EmptyState': ['EmptyState'],
    '@/components/ui/PrimaryButton': ['PrimaryButton'],
    '@/components/ui/SectionCard': ['SectionCard'],
    '@/hooks/use-apply-flow': ['useApplyFlow'],
    '@/hooks/use-opened-trip': ['useOpenedTrip'],
    '@/hooks/use-proplus': ['useProPlusAccess', 'useProPlusData'],
    '@/i18n': ['useT'],
    '@/lib/proplus/notes-ops-core': ['buildMoveOp', 'buildPinOp'],
    '@/lib/proplus/notes-screen-core': ['buildNotesListView', 'NOTE_ACTION_HIT_SLOP', 'noTripMessageKey', 'resolveNotesScreen', 'WRITE_NOTICE_KEYS', 'NoteFilter', 'NoteListItem', 'NoteMovePlan'],
    '@/lib/proplus/opened-trip-core': ['openedTripTint', 'openedTripBannerMessage', 'openedTripView', 'parseRouteTripId', 'routeTripParams', 'screenTripId'],
    '@/lib/proplus/screen-flow-core': ['createTapGate'],
    '@/stores/trip-store': ['useTripStore'],
    '@/theme/tokens': ['spacing'],
  },
  // B3a：リマインダー・リストの一覧と、リストを写す画面（`attachments.tsx` は添付の表〈上〉）
  'src/app/proplus/reminders.tsx': {
    '@/components/domain/FeatureHead': ['FeatureBand', 'FeatureTile'],
    'expo-router': ['router', 'useLocalSearchParams'],
    react: ['useRef', 'useState'],
    'react-native': ['ScrollView', 'View'],
    '@/config/proplus-limits': ['PROPLUS_LIMITS'],
    '@/components/proplus/no-trip-guide': ['NoTripGuide'],
    // 通知の許可の案内（W-16b。部品が無い Build では何も描かない）
    '@/components/proplus/notification-permission-notice': ['NotificationPermissionNotice'],
    '@/components/proplus/proplus-ui': ['AccessNotice', 'Chip', 'joinSubParts', 'Notice', 'pp', 'ProPlusError', 'Row'],
    '@/components/themed-text': ['ThemedText'],
    '@/components/ui/EmptyState': ['EmptyState'],
    '@/components/ui/PrimaryButton': ['PrimaryButton'],
    '@/components/ui/SectionCard': ['SectionCard'],
    '@/hooks/use-all-trip-names': ['useAllTripNames'],
    '@/hooks/use-apply-flow': ['useApplyFlow', 'ApplyFlow'],
    '@/hooks/use-now': ['useNow'],
    '@/hooks/use-opened-trip': ['useOpenedTrip'],
    '@/hooks/use-proplus': ['useProPlusAccess', 'useProPlusData'],
    '@/i18n': ['useT'],
    '@/lib/proplus/opened-trip-core': ['openedTripTint', 'openedTripBannerMessage', 'openedTripView', 'parseRouteTripId', 'routeTripParams', 'screenTripId'],
    '@/lib/proplus/reminders-ops-core': ['buildDoneReminderOp'],
    // 読めた許可の型だけ（上限の文と行の印の出し分け）
    '@/lib/proplus/notification-scheduler': ['NotificationPermission'],
    '@/lib/proplus/reminders-screen-core': [
      'buildNextRingsView', 'buildRemindersView', 'endedTripIdsOf', 'noTripMessageKey', 'REMINDER_ACTION_HIT_SLOP', 'reminderPartTexts', 'REMINDERS_WRITE_NOTICE_KEYS',
      'resolveRemindersScreen', 'ReminderItemView',
    ],
    '@/lib/proplus/screen-flow-core': ['createTapGate'],
    '@/stores/trip-store': ['useTripStore'],
  },
  'src/app/proplus/lists.tsx': {
    '@/components/domain/FeatureHead': ['FeatureBand', 'FeatureCard'],
    'expo-router': ['router', 'useLocalSearchParams'],
    react: ['useRef', 'useState'],
    // 検索の画面の許可リストの変異（scripts/proplus-mutation-check.mjs の F-4a）は、`react` と `react-native` の2行の並びを1か所だけ探す。この画面でも同じ並びにすると2か所になるので、間にこの行を置く
    'react-native': ['ScrollView', 'View'],
    '@/components/proplus/assist-entry': ['AssistEntry'],
    '@/components/proplus/no-trip-guide': ['NoTripGuide'],
    '@/components/proplus/proplus-ui': ['AccessNotice', 'Chip', 'joinSubParts', 'Notice', 'pp', 'ProPlusError', 'Row'],
    '@/components/themed-text': ['ThemedText'],
    '@/components/ui/EmptyState': ['EmptyState'],
    '@/components/ui/PrimaryButton': ['PrimaryButton'],
    '@/components/ui/SecondaryButton': ['SecondaryButton'],
    '@/hooks/use-apply-flow': ['useApplyFlow'],
    '@/hooks/use-opened-trip': ['useOpenedTrip'],
    '@/hooks/use-proplus': ['useProPlusAccess', 'useProPlusData'],
    '@/i18n': ['useT'],
    '@/lib/proplus/lists-ops-core': ['buildCheckOp', 'buildMoveListOp'],
    '@/lib/proplus/lists-screen-core': [
      'buildListsView', 'LIST_ACTION_HIT_SLOP', 'LIST_KIND_LABELS', 'LIST_KINDS', 'LIST_SCOPE_LABELS', 'LIST_SCOPES', 'LISTS_WRITE_NOTICE_KEYS', 'listsEmptyBodyKey', 'listsOpenedBanner',
      'listsSubtitleKey', 'noTripMessageKey', 'parseListKind', 'parseListScope', 'resolveListsScreen', 'rowPartTexts', 'ListItemView', 'ListMovePlan', 'ListScope', 'RecordSaveHandoff',
    ],
    '@/lib/proplus/opened-trip-core': ['openedTripTint', 'openedTripBannerMessage', 'openedTripView', 'parseRouteTripId', 'routeAddParams', 'routeTripParams', 'screenTripId'],
    '@/lib/proplus/proplus-v2-core': ['ListKind'],
    '@/lib/proplus/schedule-nav-core': ['scheduleTripSpan'],
    '@/lib/proplus/screen-flow-core': ['createTapGate', 'internalHref'],
    '@/stores/record-name-handoff': ['putRecordName'],
    '@/components/navigation/open-tab': ['openTab'],
    '@/stores/trip-store': ['useTripStore'],
    '@/theme/tokens': ['featureColor', 'spacing'],
  },
  'src/app/proplus/lists-copy.tsx': {
    '@/components/domain/FeatureHead': ['FeatureBand'],
    '@/lib/proplus/attachment-owner-core': ['copySourcesHaveAttachments'],
    'expo-router': ['useLocalSearchParams'],
    react: ['useState'],
    'react-native': ['Alert', 'ScrollView', 'View'],
    '@/components/proplus/no-trip-guide': ['NoTripGuide'],
    '@/components/proplus/proplus-ui': ['AccessNotice', 'Notice', 'pp', 'ProPlusError', 'Row'],
    '@/components/themed-text': ['ThemedText'],
    '@/components/ui/SectionCard': ['SectionCard'],
    '@/hooks/use-all-trip-names': ['useAllTripNames'],
    '@/hooks/use-apply-flow': ['useApplyFlow'],
    '@/hooks/use-opened-trip': ['useOpenedTrip'],
    '@/hooks/use-proplus': ['useProPlusAccess', 'useProPlusData'],
    '@/i18n': ['useT'],
    '@/lib/proplus/lists-ops-core': ['buildCopyPackingOp'],
    '@/lib/proplus/lists-screen-core': ['buildCopyView', 'canPickCopySource', 'copyConfirmMessage', 'copyDestName', 'copyIntroMessage', 'LISTS_WRITE_NOTICE_KEYS', 'noTripMessageKey', 'resolveListCopy', 'CopySource', 'ListsWriteNotice'],
    '@/lib/proplus/opened-trip-core': ['openedTripTint',
      'initialOpenedPin', 'openedTripBannerMessage', 'openedTripView', 'parseRouteTripId', 'routeTripParams', 'settleOpenedPin', 'OpenedPin', 'OpenedTripBanner', 'RouteTripId',
    ],
    '@/stores/trip-store': ['useTripStore'],
  },
  'src/app/proplus/notes-edit.tsx': {
    '@/components/domain/FeatureHead': ['FeatureCard'],
    // PP-04：メモと予定の相互の移動
    '@/components/proplus/trip-links': ['NoteEventLink'],
    '@/lib/proplus/draft-notice-core': ['notAddedShown'],
    '@/components/proplus/attachment-entry': ['AttachmentEntry'],
    'expo-router': ['useLocalSearchParams'],
    react: ['useMemo', 'useRef', 'useState'],
    'react-native': ['Alert', 'ScrollView', 'Switch', 'View'],
    '@/components/proplus/assist-entry': ['AssistEntry'],
    '@/components/proplus/no-trip-guide': ['NoTripGuide'],
    '@/components/proplus/proplus-ui': ['AccessNotice', 'Chip', 'joinSubParts', 'Notice', 'pp', 'ProPlusError'],
    '@/components/themed-text': ['ThemedText'],
    '@/components/ui/FormInput': ['FormInput'],
    '@/components/ui/GhostButton': ['GhostButton'],
    '@/components/ui/KeyboardDoneBar': ['KeyboardDoneBar'],
    '@/components/ui/PrimaryButton': ['PrimaryButton'],
    '@/hooks/use-all-trip-names': ['useAllTripNames'],
    '@/hooks/use-apply-flow': ['useApplyFlow', 'ApplyFlow'],
    '@/hooks/use-opened-trip': ['useOpenedTrip'],
    '@/hooks/use-proplus': ['useNoContract', 'useProPlusAccess', 'useProPlusData'],
    '@/i18n': ['useT'],
    '@/i18n/weekday-keys': ['WEEKDAY_SHORT_KEYS'],
    '@/lib/proplus/notes-ops-core': ['buildRemoveOp', 'buildSaveOp'],
    '@/lib/proplus/notes-screen-core': ['applyReloadPatch', 'reloadedDraft', 'sameDraft',
      'applyDraftPatch', 'checkDraft', 'EMPTY_NOTE_DRAFT', 'eventChoices', 'liveAttachmentCount', 'noteFormControls', 'openNoteDraft', 'otherTripNotice',
      'resolveNoteEdit', 'selectedEventChoice', 'WRITE_NOTICE_KEYS', 'NoteActions', 'NoteDraft', 'NotesWriteNotice',
    ],
    '@/lib/proplus/opened-trip-core': ['initialOpenedPin', 'openedTripBannerMessage', 'openedTripView', 'parseRouteTripId', 'routeTripParams', 'settleOpenedPin', 'OpenedPin', 'OpenedTripBanner', 'RouteTripId'],
    '@/stores/trip-store': ['useTripStore'],
    '@/theme/tokens': ['color', 'featureColor', 'spacing'],
  },
  // H-X25 5-B（B2a）：リマインダー・リストの追加・編集（経路の引数 tripId で追加先の旅行を開く）。添付の追加・詳細の表は上（`ATTACHMENT_ALLOW_PATHS` の画面）
  'src/app/proplus/reminders-edit.tsx': {
    '@/components/domain/FeatureHead': ['FeatureCard'],
    'expo-router': ['useLocalSearchParams'],
    react: ['useRef', 'useState'],
    'react-native': ['Alert', 'ScrollView', 'Switch', 'View'],
    '@/lib/proplus/draft-notice-core': ['notAddedShown'],
    '@/lib/proplus/edit-screen-common-core': ['applyReloadPatch', 'reloadedDraft'],
    '@/components/proplus/no-trip-guide': ['NoTripGuide'],
    '@/components/proplus/proplus-ui': ['AccessNotice', 'Chip', 'joinSubParts', 'Notice', 'pp', 'ProPlusError'],
    '@/components/themed-text': ['ThemedText'],
    '@/components/ui/FormInput': ['FormInput'],
    '@/components/ui/GhostButton': ['GhostButton'],
    '@/components/ui/KeyboardDoneBar': ['KeyboardDoneBar'],
    '@/components/ui/PrimaryButton': ['PrimaryButton'],
    '@/config/proplus-limits': ['PROPLUS_LIMITS'],
    '@/hooks/use-all-trip-names': ['useAllTripNames'],
    '@/hooks/use-apply-flow': ['useApplyFlow', 'ApplyFlow'],
    '@/hooks/use-now': ['useNow'],
    '@/hooks/use-opened-trip': ['useOpenedTrip'],
    '@/hooks/use-proplus': ['useNoContract', 'useProPlusAccess', 'useProPlusData'],
    '@/i18n': ['useT'],
    '@/i18n/weekday-keys': ['WEEKDAY_SHORT_KEYS'],
    '@/lib/proplus/device-services': ['deviceTimeZone'],
    '@/lib/proplus/opened-trip-core': ['initialOpenedPin', 'openedTripBannerMessage', 'openedTripView', 'parseRouteTripId', 'routeTripParams', 'settleOpenedPin', 'OpenedPin', 'OpenedTripBanner'],
    '@/lib/proplus/reminders-ops-core': ['buildRemoveReminderOp', 'buildSaveReminderOp'],
    '@/lib/proplus/reminders-screen-core': [
      'allDayRelativeMessageKey', 'applyReminderDraftPatch', 'checkReminderDraft', 'localYmd', 'noTripMessageKey', 'OFFSET_UNIT_KEYS', 'OFFSET_UNITS',
      'openReminderDraft', 'openReminderRow', 'reminderPreviousZones', 'previewReminderFire', 'REMINDER_ITEM_KIND_KEYS', 'REMINDER_STATUS_KEYS', 'reminderEventChoices', 'reminderFormControls', 'reminderItemChoices',
      'reminderOtherTripNotice', 'reminderPartTexts', 'reminderTripEnded', 'REMINDERS_WRITE_NOTICE_KEYS', 'resolveReminderEdit', 'selectedTargetChoice', 'newReminderDraft',
      'offsetUnitMax', 'ReminderActions', 'ReminderDefaults', 'ReminderDraft', 'RemindersWriteNotice',
      'sameReminderDraft',
    ],
    '@/stores/trip-store': ['useTripStore'],
    '@/theme/tokens': ['color', 'featureColor'],
  },
  'src/app/proplus/lists-edit.tsx': {
    '@/components/domain/FeatureHead': ['FeatureCard'],
    '@/lib/proplus/draft-notice-core': ['notAddedShown'],
    '@/lib/proplus/edit-screen-common-core': ['applyReloadPatch', 'reloadedDraft'],
    '@/components/proplus/attachment-entry': ['AttachmentEntry'],
    'expo-router': ['useLocalSearchParams'],
    react: ['useMemo', 'useRef', 'useState'],
    'react-native': ['Alert', 'ScrollView', 'View'],
    '@/components/proplus/no-trip-guide': ['NoTripGuide'],
    '@/components/proplus/proplus-ui': ['AccessNotice', 'Chip', 'joinSubParts', 'Notice', 'pp', 'ProPlusError'],
    '@/components/themed-text': ['ThemedText'],
    '@/components/ui/FormInput': ['FormInput'],
    '@/components/ui/GhostButton': ['GhostButton'],
    '@/components/ui/KeyboardDoneBar': ['KeyboardDoneBar'],
    '@/components/ui/PrimaryButton': ['PrimaryButton'],
    '@/config/proplus-limits': ['PACKING_CATEGORIES', 'PROPLUS_LIMITS'],
    '@/hooks/use-all-trip-names': ['useAllTripNames'],
    '@/hooks/use-apply-flow': ['useApplyFlow', 'ApplyFlow'],
    '@/hooks/use-opened-trip': ['useOpenedTrip'],
    '@/hooks/use-proplus': ['useNoContract', 'useProPlusAccess', 'useProPlusData'],
    '@/i18n': ['useT'],
    '@/lib/proplus/lists-ops-core': ['buildRemoveListOp', 'buildSaveListOp'],
    '@/lib/proplus/lists-screen-core': [
      'applyListDraftPatch', 'checkListDraft', 'EMPTY_LIST_DRAFT', 'listEditFallback', 'listFormControls', 'listOtherTripNotice', 'liveListAttachmentCount',
      'LISTS_WRITE_NOTICE_KEYS', 'noTripMessageKey', 'openListDraft', 'openListRow', 'PACKING_CATEGORY_KEYS', 'PACKING_PHASE_KEYS', 'parseListKind', 'parseListScope',
      'placeChoices', 'resolveListEdit', 'rowPartTexts', 'selectedPlaceChoice', 'ListActions', 'ListDraft', 'ListsWriteNotice',
      'sameListDraft',
    ],
    '@/lib/proplus/opened-trip-core': ['initialOpenedPin', 'openedTripBannerMessage', 'openedTripView', 'parseRouteTripId', 'settleOpenedPin', 'OpenedPin', 'OpenedTripBanner'],
    '@/lib/proplus/proplus-v2-core': ['ListKind', 'PackingPhase'],
    '@/stores/trip-store': ['useTripStore'],
    '@/theme/tokens': ['color', 'featureColor', 'spacing'],
  },
  'src/hooks/use-opened-trip.native.ts': {
    'expo-sqlite': ['useSQLiteContext'],
    react: ['useEffect', 'useState'],
    '@/db/queries/trips': ['getTripById'],
    '@/lib/proplus/opened-trip-core': ['openedTripRowOfDb', 'resolveOpenedTripLoad', 'routeTripToRead', 'OpenedTripLoad', 'OpenedTripResult', 'RouteTripId'],
  },
  'src/hooks/use-opened-trip.ts': {
    react: ['useMemo'],
    '@/lib/proplus/opened-trip-core': ['openedTripOfStoredRows', 'resolveOpenedTripLoad', 'routeTripToRead', 'OpenedTripLoad', 'RouteTripId'],
  },
  'src/hooks/use-event-calendar.ts': {
    '@/lib/proplus/device-services': ['addToDeviceCalendar', 'openExternalUrl'],
    '@/lib/proplus/events-screen-core': ['CalendarOutcomeStatus'],
    '@/lib/proplus/trip-events-core': ['CalendarPayload'],
    react: ['useCallback'],
  },
  'src/hooks/use-place-location.ts': {
    '@/lib/proplus/device-services': ['getCurrentLocation'],
    '@/lib/proplus/places-screen-core': ['locationOutcome', 'LocationOutcome'],
    react: ['useCallback'],
  },
  // PP-09-B：地図のリンクを開く hook（`openableMapUrl` を通った値だけを `Linking` へ）と、公式の貼り付けボタン（`expo-clipboard` から取り出せるのはボタンだけ。クリップボードを読む関数は無い）
  'src/hooks/use-open-map-link.ts': {
    react: ['useCallback'],
    'react-native': ['Alert', 'Linking'],
    '@/i18n': ['useT'],
    '@/lib/proplus/attachments-screen-core': ['openHttpsUrl'],
    '@/lib/proplus/map-link-core': ['openableMapUrl'],
  },
  'src/components/proplus/map-link-paste-button.tsx': {
    'expo-clipboard': ['ClipboardPasteButton', 'isPasteButtonAvailable'],
    'react-native': ['StyleSheet'],
    '@/theme/tokens': ['button', 'color'],
  },
  // H-X25 5-B B3b：予定の画面（日の並び・時計・予定 ↔ 地図の導線。端末の時刻帯を読むだけ）
  'src/app/proplus/schedule.tsx': {
    '@/lib/proplus/trip-links-core': ['eventNoteRowPart'],
    '@/lib/proplus/attachment-owner-core': ['attachmentRowPart'],
    'expo-router': ['router', 'useFocusEffect', 'useLocalSearchParams'],
    react: ['useCallback', 'useEffect', 'useMemo', 'useRef', 'useState'],
    'react-native': ['AppState', 'ScrollView', 'View'],
    '@/components/proplus/assist-entry': ['AssistEntry'],
    '@/components/proplus/no-trip-guide': ['NoTripGuide'],
    '@/components/proplus/proplus-ui': ['AccessNotice', 'Chip', 'joinSubParts', 'LinkRow', 'Notice', 'pp', 'StepButton'],
    '@/components/proplus/share-inbox-notice': ['ShareInboxNotice'],
    '@/components/themed-text': ['ThemedText'],
    '@/components/ui/EmptyState': ['EmptyState'],
    '@/components/ui/PrimaryButton': ['PrimaryButton'],
    '@/components/ui/SecondaryButton': ['SecondaryButton'],
    // 配色（案内の帯・日ごとのカード・選んだ日の旅行の色）
    '@/components/domain/FeatureHead': ['FeatureBand', 'FeatureCard'],
    '@/config/trip-colors': ['tripColorOf'],
    '@/hooks/use-open-map-link': ['useOpenMapLink'],
    '@/hooks/use-opened-trip': ['useOpenedTrip'],
    '@/hooks/use-proplus': ['useProPlusAccess', 'useProPlusData'],
    // PP-02 の日ごとの流れ（読むだけ：Pro+ の store と終了した旅行の一覧。記録の合計は読まない）
    '@/hooks/use-trip-hub-shared': ['useHubPlusInput'],
    '@/i18n': ['useAppLanguage', 'useT'],
    '@/i18n/region-format': ['REGION_FORMAT'],
    '@/lib/proplus/schedule-day-flow-core': ['buildScheduleDayFlow', 'dayFlowNow', 'dayFlowTrip', 'DayFlowItem'],
    '@/lib/proplus/device-services': ['deviceTimeZone'],
    '@/lib/proplus/opened-trip-core': ['openedTripBannerMessage', 'openedTripTint', 'openedTripView', 'parseRouteTripId', 'routeTripParams', 'screenTripId'],
    '@/lib/proplus/proplus-access-core': ['canEditProPlusData'],
    '@/lib/proplus/schedule-nav-core': [
      'buildScheduleView', 'formatDayLabel', 'navGate', 'navUpsellOnly', 'paramKey', 'resolveScheduleScreen', 'routeMapHref', 'scheduleAutoKey', 'scheduleOverlaps', 'scheduleRevealKey', 'scheduleRowExtras', 'scheduleTripSpan',
      'todayInTimeZone', 'tripTimeZone', 'DaySelection',
    ],
    '@/lib/proplus/screen-flow-core': ['internalHref'],
    '@/lib/proplus/trip-events-core': ['eventKindLabel', 'eventZoneNote', 'groupEventsByDay', 'timeZoneNote', 'TripEvent'],
    '@/stores/trip-store': ['useTripStore'],
    '@/theme/tokens': ['onTripBase', 'spacing', 'tripPalette'],
    '@/utils/locale-date-core': ['continuingUntil', 'formatEventTimeLocal'],
  },
  // H-X25 5-B B3b：買い物マップ。外のアプリ（経路案内）と現在地へ出る入口は、`device-services` の `openExternalUrl`・`getCurrentLocation` だけ（今まで通り。利用者が押した時だけ）
  'src/app/proplus/map.tsx': {
    'expo-router': ['router', 'useLocalSearchParams'],
    react: ['useMemo', 'useRef', 'useState'],
    'react-native': ['Alert', 'Pressable', 'ScrollView', 'StyleSheet', 'View'],
    '@/components/proplus/assist-entry': ['AssistEntry'],
    '@/components/proplus/map-canvas': ['MapCanvas'],
    '@/components/proplus/map-canvas.types': ['MapPin'],
    '@/components/proplus/proplus-ui': ['AccessNotice', 'Chip', 'joinSubParts', 'Notice', 'pp'],
    '@/components/themed-text': ['ThemedText'],
    '@/components/ui/EmptyState': ['EmptyState'],
    '@/components/ui/GhostButton': ['GhostButton'],
    '@/components/ui/PrimaryButton': ['PrimaryButton'],
    '@/components/ui/SecondaryButton': ['SecondaryButton'],
    '@/components/ui/SectionCard': ['SectionCard'],
    '@/config/categories': ['categoryLabelKey', 'normalizeCategoryId'],
    '@/db/queries/history': ['HistoryRow'],
    '@/hooks/use-open-map-link': ['useOpenMapLink'],
    '@/hooks/use-opened-trip': ['useOpenedTrip'],
    '@/hooks/use-proplus': ['useProPlusAccess', 'useProPlusData'],
    '@/hooks/use-stack-when-wrapped': ['useStackWhenWrapped'],
    '@/hooks/use-trip-records': ['useTripRecords'],
    '@/i18n': ['useT'],
    '@/lib/proplus/device-services': ['getCurrentLocation', 'openExternalUrl'],
    '@/lib/proplus/map-link-core': ['openableMapUrl'],
    '@/lib/proplus/opened-trip-core': ['openedTripBannerMessage', 'openedTripView', 'parseRouteTripId', 'routeAddParams', 'routeTripParams', 'screenTripId'],
    '@/lib/proplus/places-core': [
      'externalNavigationUrl', 'formatDistance', 'hasCoordinate', 'pinKindForSummary', 'recordNameSource', 'sortPlaces', 'summarizePlaceRecords',
      'Place', 'PlaceRecordSummary', 'PlaceWithDistance',
    ],
    '@/lib/proplus/proplus-access-core': ['canEditProPlusData', 'canViewProPlusData'],
    '@/lib/proplus/proplus-nav-core': ['coordText'],
    '@/lib/proplus/schedule-nav-core': ['navGate', 'navUpsellOnly', 'parsePlaceParam', 'resolveMapScreen'],
    '@/stores/trip-store': ['useTripStore'],
    '@/theme/tokens': ['color', 'featureColor', 'radius', 'spacing'],
    '@/utils/format': ['formatDisplayNumberText', 'formatHomeAmount'],
  },
};
