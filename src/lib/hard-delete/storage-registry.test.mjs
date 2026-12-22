/**
 * 登録簿（`storage-registry-core.ts`）と今のコードの食い違いを落とす静的な試験（設計書 §3-10・I-14）。
 * コードは構文木で読む（コメントは数えない）。
 *
 * この試験が見つけられない形（レビューで見る）：`_v<数字>`・`-v<数字>.json`・`travelrate:` の形でない名前の保存物／
 * 文字列を組み立てて作るキー（末尾の版だけを足す等）／import の時の読み取りのうち、オブジェクトのメソッドや
 * class を介して呼ぶ形／ネイティブ（Swift）が書く物。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { register } from 'node:module';
import { dirname, join, relative, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';

import { findAll, parseSource } from '../ts-source-helpers.mjs';
import { ALL_DATA_DELETE_MARKER_KEY, TRIP_DELETE_MARKER_KEY } from './marker-core.ts';

// 登録簿は拡張子なしで値を import するので、解決の hook を入れてから読む
register('../proplus/ts-resolve-hook.mjs', import.meta.url);
const { STORAGE_CODE_FILES, STORAGE_REGISTRY, gateKvKeys, gateWebKeys, kvKeyOf } = await import('./storage-registry-core.ts');
const { FX_KV_KEYS } = await import('../fx/fx-storage-core.ts');

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const REGISTRY = 'src/lib/hard-delete/storage-registry-core.ts';
const HOW = `足し方：保存物は ${REGISTRY} の STORAGE_REGISTRY に「置き場・名前・誰が消すか・理由」を足し、`
  + '保存先に触れるファイルは同じファイルの STORAGE_CODE_FILES に足す。門が消す物は設計書 §2-1・§3-7 の手順にも足す。';

/** アプリのコード。試験・型宣言・試験の道具（`.mjs`・`*.fixture.*`）は除く */
function sourceFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return e.name === 'node_modules' ? [] : sourceFiles(path);
    return /\.(tsx?|jsx?|cjs|mts|cts)$/.test(e.name) && !/\.(test|fixture)\.|\.d\.ts$/.test(e.name) ? [path] : [];
  });
}

const rel = (path) => relative(ROOT, path).replace(/\\/g, '/');
const FILES = new Map(
  [...sourceFiles(join(ROOT, 'src')), ...sourceFiles(join(ROOT, 'modules'))]
    // 登録簿そのものは走査しない（走査すると「登録簿にだけ残った行」が見つからなくなる）
    .filter((p) => !/^src\/i18n\/dict\//.test(rel(p)) && rel(p) !== REGISTRY)
    .map((p) => [rel(p), parseSource(new URL(`file:///${p.replace(/\\/g, '/')}`))]),
);

/** 静的 import・再 export・動的 import・require の読み込み先（型だけの import は除く） */
function specifiersOf(sf) {
  return findAll(sf, () => true).flatMap((node) => {
    if (ts.isImportDeclaration(node)) return node.importClause?.isTypeOnly ? [] : [node.moduleSpecifier.text];
    if (ts.isExportDeclaration(node) && node.moduleSpecifier && !node.isTypeOnly) return [node.moduleSpecifier.text];
    if (ts.isCallExpression(node) && node.arguments.length === 1 && ts.isStringLiteralLike(node.arguments[0])
      && (node.expression.kind === ts.SyntaxKind.ImportKeyword || node.expression.getText() === 'require')) {
      return [node.arguments[0].text];
    }
    return [];
  });
}

const filesWhere = (predicate) => [...FILES].filter(([, sf]) => predicate(sf)).map(([name]) => name).sort();
const sameList = (actual, expected, what) => deepEqual(actual, [...expected].sort(), `${what}の一覧が登録簿と違う。${HOW}`);

test('走査の対象が在る（空の一覧で合格しない）', () => {
  ok(FILES.size > 200, String(FILES.size));
  for (const list of Object.values(STORAGE_CODE_FILES)) {
    for (const name of list) ok(existsSync(join(ROOT, name)) && statSync(join(ROOT, name)).isFile() && FILES.has(name), `${name} が無い。${HOW}`);
  }
});

test('expo-sqlite/kv-store を import するファイル', () => {
  sameList(filesWhere((sf) => specifiersOf(sf).some((s) => s.startsWith('expo-sqlite/kv-store'))), STORAGE_CODE_FILES.kvStore, 'kv-store を使うファイル');
});

test('expo-file-system（documentDirectory・キャッシュ）を読み込むファイル', () => {
  sameList(filesWhere((sf) => specifiersOf(sf).some((s) => s.startsWith('expo-file-system'))), STORAGE_CODE_FILES.fileSystem, 'ファイルの保存先を使うファイル');
  const usesDirectory = filesWhere((sf) => findAll(sf, (n) => ts.isPropertyAccessExpression(n)
    && (['documentDirectory', 'cacheDirectory'].includes(n.name.text) || /(^|\.)Paths$/.test(n.expression.getText()))).length > 0);
  for (const name of usesDirectory) ok(STORAGE_CODE_FILES.fileSystem.includes(name), `${name} が保存先の場所を使う。${HOW}`);
});

test('localStorage に触れるファイル', () => {
  sameList(filesWhere((sf) => findAll(sf, (n) => ts.isIdentifier(n) && n.text === 'localStorage').length > 0), STORAGE_CODE_FILES.localStorage, 'localStorage を使うファイル');
});

test('ほかの保存の仕組みのライブラリを足していない', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  const found = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })
    .filter((name) => /async-storage|secure-store|mmkv|keychain|realm|watermelon/.test(name));
  deepEqual(found, [], `新しい保存の仕組みは登録簿に入れる形を先に決める。${HOW}`);
});

/** コードの中の保存物の名前らしい文字列（`travelrate:` を外した形） → 書いてあるファイル */
function storageNamesInCode() {
  const found = new Map();
  for (const [file, sf] of FILES) {
    const literals = findAll(sf, (n) => ts.isStringLiteralLike(n) || ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n));
    for (const { text } of literals) {
      const looksStored = /_v\d+(\.tmp|\.bak)?$/.test(text) || /-v\d+\.json(\.tmp|\.bak)?$/.test(text)
        || /^travelrate:./.test(text) || /\.db$/.test(text);
      if (looksStored) found.set(text, file);
    }
  }
  return found;
}

test('コードの中の kv のキー・Web のキー・ファイル名と、登録簿が両方向で合う', () => {
  const withoutPrefix = (s) => s.replace(/^travelrate:/, '');
  const known = new Set(STORAGE_REGISTRY.flatMap((e) => [kvKeyOf(e, FX_KV_KEYS), ...(e.webKeys ?? [])]).map(withoutPrefix));
  // `proplus/x.json` はファイル名だけでも書かれる
  for (const e of STORAGE_REGISTRY) if (e.store === 'document') known.add(e.name.split('/').pop());
  const inCode = storageNamesInCode();
  for (const [text, file] of inCode) {
    ok(known.has(withoutPrefix(text)), `${file} の保存物「${text}」が登録簿に無い。${HOW}`);
  }

  // 登録簿にだけ残った古い行
  const names = new Set([...inCode.keys()].map(withoutPrefix));
  for (const e of STORAGE_REGISTRY) {
    if (e.store === 'kv') ok(names.has(kvKeyOf(e, FX_KV_KEYS)), `登録簿の kv「${e.name}」がコードに無い。${HOW}`);
    if (e.store === 'web') ok(names.has(withoutPrefix(e.name)), `登録簿の Web のキー「${e.name}」がコードに無い。${HOW}`);
    if (e.store === 'document' && !e.name.endsWith('/')) {
      const file = e.name.split('/').pop();
      ok([...names].some((n) => n === file || n === e.name), `登録簿のファイル「${e.name}」がコードに無い。${HOW}`);
    }
  }
});

test('DB の表は全部登録簿に在る', () => {
  const sql = findAll(FILES.get('src/db/schema.ts'), (n) => ts.isStringLiteralLike(n) || ts.isTemplateExpression(n)).map((n) => n.getText()).join('\n');
  const created = [...new Set([...sql.matchAll(/CREATE TABLE (?:IF NOT EXISTS )?(\w+)/g)].map((m) => m[1]))];
  const registered = STORAGE_REGISTRY.filter((e) => e.store === 'db').map((e) => e.name);
  ok(created.length >= 3);
  for (const table of created) ok(registered.includes(table), `表「${table}」が登録簿に無い。${HOW}`);
});

// ─── kv・DB・localStorage を import の時に読むファイル ─────────────────────────────

function resolveImport(from, spec) {
  if (!spec.startsWith('.') && !spec.startsWith('@/')) return [];
  const base = spec.startsWith('@/') ? `src/${spec.slice(2)}` : rel(resolve(ROOT, dirname(from), spec));
  return ['', '.ts', '.tsx', '.js', '.mjs', '.native.ts', '.web.ts', '.native.tsx', '.web.tsx', '/index.ts', '/index.tsx']
    .map((ext) => base + ext)
    .filter((name) => FILES.has(name));
}

const isStoreModule = (spec) => spec.startsWith('expo-sqlite');

/** 読み込まれた時に実行される所だけをたどる（関数の中は除く。その場で呼ぶ関数と zustand の `create(...)` の中は含む） */
function runAtImport(node, visit) {
  if (ts.isFunctionLike(node) || ts.isClassLike(node) || ts.isTypeNode(node)) return;
  if (ts.isCallExpression(node)) {
    visit(node);
    let callee = node.expression;
    while (ts.isParenthesizedExpression(callee)) callee = callee.expression;
    if (ts.isFunctionLike(callee)) ts.forEachChild(callee.body, (c) => runAtImport(c, visit));
    if (/^create(<.*>)?$/s.test(callee.getText()) || (ts.isCallExpression(callee) && callee.expression.getText() === 'create')) {
      for (const arg of node.arguments) if (ts.isFunctionLike(arg)) {
        runAtImport(arg.body, visit);
        ts.forEachChild(arg.body, (c) => runAtImport(c, visit));
      }
    }
  }
  ts.forEachChild(node, (c) => runAtImport(c, visit));
}

function rootName(expression) {
  let e = expression;
  while (ts.isPropertyAccessExpression(e) || ts.isElementAccessExpression(e) || ts.isCallExpression(e) || ts.isNonNullExpression(e) || ts.isParenthesizedExpression(e)) {
    if (ts.isPropertyAccessExpression(e) && e.name.text === 'localStorage') return 'localStorage';
    e = e.expression;
  }
  return ts.isIdentifier(e) ? e.text : null;
}

/** ファイルの中で「呼ぶと保存先を読み書きする」名前 */
function storageNames(name, sf, exported) {
  const tainted = new Set(['localStorage']);
  for (const node of sf.statements) {
    if (!ts.isImportDeclaration(node) || node.importClause?.isTypeOnly) continue;
    const spec = node.moduleSpecifier.text;
    const bindings = node.importClause?.namedBindings;
    const locals = !bindings ? [] : ts.isNamespaceImport(bindings)
      ? [[bindings.name.text, null]]
      : bindings.elements.filter((e) => !e.isTypeOnly).map((e) => [e.name.text, (e.propertyName ?? e.name).text]);
    const targets = resolveImport(name, spec);
    for (const [local, original] of locals) {
      if (isStoreModule(spec) || targets.some((t) => original === null ? exported.get(t)?.size : exported.get(t)?.has(original))) tainted.add(local);
    }
  }
  const declared = sf.statements.flatMap((s) => {
    if (ts.isFunctionDeclaration(s) && s.name) return [[s.name.text, s.body]];
    if (ts.isVariableStatement(s)) {
      return s.declarationList.declarations
        .filter((d) => ts.isIdentifier(d.name) && d.initializer && ts.isFunctionLike(d.initializer))
        .map((d) => [d.name.text, d.initializer.body]);
    }
    return [];
  });
  for (let grew = true; grew;) {
    grew = false;
    for (const [fn, body] of declared) {
      if (tainted.has(fn) || !body) continue;
      if (findAll(body, (n) => ts.isCallExpression(n) && tainted.has(rootName(n.expression))).length) {
        tainted.add(fn);
        grew = true;
      }
    }
  }
  return tainted;
}

function importTimeReaders() {
  const exported = new Map();
  for (let pass = 0; pass < 3; pass += 1) {
    for (const [name, sf] of FILES) {
      const tainted = storageNames(name, sf, exported);
      exported.set(name, new Set([...tainted].filter((t) => t !== 'localStorage')));
    }
  }
  return filesWhere((sf) => {
    const name = [...FILES].find(([, v]) => v === sf)[0];
    const tainted = storageNames(name, sf, exported);
    let reads = false;
    for (const statement of sf.statements) {
      runAtImport(statement, (call) => { if (tainted.has(rootName(call.expression))) reads = true; });
    }
    return reads;
  });
}

test('kv・DB・localStorage を import の時に読むのは、開発の Build の切り替えだけ', () => {
  deepEqual(importTimeReaders(), [...STORAGE_CODE_FILES.importTimeReaders],
    'import の時に保存先を読むファイルが増えた。PX-08 の門より前に古い値を持つので、門の後で読む形に直す（登録簿の一覧を増やして済ませない）。');
});

// ─── 登録簿の中身 ───────────────────────────────────────────────────────────────

test('為替の kv のキー（FX_KV_KEYS）は全部登録簿に在る', () => {
  deepEqual(STORAGE_REGISTRY.flatMap((e) => (e.fxKey ? [e.fxKey] : [])).sort(), Object.keys(FX_KV_KEYS).sort(), HOW);
});

test('名前が重ならない・全部の行に理由が在る', () => {
  const ids = STORAGE_REGISTRY.map((e) => `${e.store}:${e.name}`);
  equal(new Set(ids).size, ids.length);
  for (const e of STORAGE_REGISTRY) ok(e.reason.length > 0 && e.name.length > 0);
});

test('§3-10 の表：誰がどの kv のキーを消すか', () => {
  const by = (who) => STORAGE_REGISTRY.filter((e) => e.store === 'kv' && e.deletedBy === who).map((e) => kvKeyOf(e, FX_KV_KEYS)).sort();
  deepEqual(gateKvKeys(FX_KV_KEYS).sort(), [
    'csv_format_v1', 'currency_recent_v1', 'fx_settings_v1', 'fx_snapshot_v1', 'fx_state_v1', 'home_currency_v1',
    'smart_camera_enabled_v1', 'translation_local_language_v1', 'trip_delete_pending_v1', 'tts_voice_preferences_v1',
  ]);
  deepEqual(by('px06'), ['proplus_delete_pending_v1', 'proplus_notifications_v1', 'proplus_watch_ops_v1']);
  deepEqual(by('gate_last'), [ALL_DATA_DELETE_MARKER_KEY]);
  deepEqual(by('never'), ['dev_plan_override_v1']);
  ok(gateKvKeys(FX_KV_KEYS).includes(TRIP_DELETE_MARKER_KEY));
});

test('消さない物と、門が Web で消すキー', () => {
  deepEqual(STORAGE_REGISTRY.filter((e) => e.deletedBy === 'never').map((e) => e.name).sort(), ['dev_plan_override_v1', 'sqlite_sequence', 'travelrate.db']);
  deepEqual(gateWebKeys(FX_KV_KEYS).sort(), [
    'travelrate:fx_settings_v1', 'travelrate:fx_snapshot_v1', 'travelrate:fx_state_v1', 'travelrate:history',
    'travelrate:home_currency_v1', 'travelrate:rates', 'travelrate:trips',
  ]);
});
