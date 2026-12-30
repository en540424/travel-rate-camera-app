/**
 * 登録簿（`storage-registry-core.ts`）と今のコードの食い違いを落とす静的な試験（設計書 §3-10・I-14）。
 * コードは構文木で読む（コメントは数えない）。
 *
 * この試験が見つけられない形（レビューで見る）：
 * - `_v<数字>`・`-v<数字>.json`・`travelrate:`・フォルダー（`名前/`）の形でない名前の保存物。末尾に `/` の無いフォルダー名
 *   （`${dir}share-inbox`）・`/` で始まる書き方（`${dir}/share-inbox/`。画面の経路と区別できない形）
 * - 文字列を組み立てて作るキー・表の名前（末尾の版だけを足す・`CREATE TABLE ${name}`）
 * - 保存の口を引数で受け取る部品の中の使い方／`globalThis['index' + 'edDB']` のような名前の組み立て
 * - import の時の読み取りのうち、オブジェクトのメソッドや class を介して呼ぶ形
 * - ネイティブ（Swift）とライブラリの中が書く物
 * - `import * as RN from 'react-native'` の `RN.Settings`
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

/** `/` で終わる相対のフォルダー名の形の文字列のうち、保存先ではない物 */
const NOT_STORAGE_FOLDERS = new Set([
  'x/', // deep link の道（deep-link-core）
]);

const literalsOf = (sf) => findAll(sf, (n) => ts.isStringLiteralLike(n) || ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n));

test('登録していないフォルダー名の文字列が無い', () => {
  const known = new Set();
  for (const e of STORAGE_REGISTRY) {
    if (e.store !== 'document') continue;
    const parts = e.name.split('/').slice(0, -1);
    for (let from = 0; from < parts.length; from += 1) {
      for (let to = from + 1; to <= parts.length; to += 1) known.add(`${parts.slice(from, to).join('/')}/`);
    }
  }
  for (const [file, sf] of FILES) {
    for (const node of literalsOf(sf)) {
      // `/` で始まる文字列は画面の経路と同じ形なので見ない（相対の形だけを見る）
      if (!/^([\w-]+\/)+$/.test(node.text) || known.has(node.text) || NOT_STORAGE_FOLDERS.has(node.text)) continue;
      ok(false, `${file} のフォルダー「${node.text}」が登録簿に無い。${HOW}`);
    }
  }
});

test('expo-sqlite で DB を開くのは決まったファイルだけ（別の名前の import を含む）', () => {
  const opens = (name) => /^(openDatabase|SQLiteProvider|importDatabaseFromAsset|deserializeDatabase|backupDatabase)/.test(name);
  const found = filesWhere((sf) => {
    const imports = sf.statements.filter((s) => ts.isImportDeclaration(s) && s.moduleSpecifier.text === 'expo-sqlite' && !s.importClause?.isTypeOnly);
    const named = imports.some((s) => {
      const bindings = s.importClause?.namedBindings;
      if (!bindings) return false;
      if (ts.isNamespaceImport(bindings)) return true;
      return bindings.elements.some((e) => !e.isTypeOnly && opens((e.propertyName ?? e.name).text));
    });
    const dynamic = findAll(sf, (n) => ts.isCallExpression(n) && n.arguments.length === 1 && ts.isStringLiteralLike(n.arguments[0])
      && n.arguments[0].text === 'expo-sqlite'
      && (n.expression.kind === ts.SyntaxKind.ImportKeyword || n.expression.getText() === 'require')).length > 0;
    const reexport = sf.statements.some((s) => ts.isExportDeclaration(s) && s.moduleSpecifier?.text === 'expo-sqlite' && !s.isTypeOnly);
    return named || dynamic || reexport;
  });
  sameList(found, STORAGE_CODE_FILES.sqliteOpen, 'DB を開くファイル');
});

test('使っていない保存の仕組み（sessionStorage・indexedDB・Settings・localStorage の差し込み）が無い', () => {
  const banned = filesWhere((sf) => findAll(sf, (n) => ts.isIdentifier(n) && (n.text === 'sessionStorage' || n.text === 'indexedDB')).length > 0
    || specifiersOf(sf).some((s) => s.startsWith('expo-sqlite/localStorage'))
    || findAll(sf, (n) => (ts.isImportSpecifier(n) && (n.propertyName ?? n.name).text === 'Settings'
      && n.parent.parent.parent.moduleSpecifier.text === 'react-native')
      || (ts.isPropertyAccessExpression(n) && n.name.text === 'Settings' && /require\(['"]react-native['"]\)$/.test(n.expression.getText()))).length > 0);
  deepEqual(banned, [], `新しい保存の仕組みは登録簿に入れる形を先に決める。${HOW}`);
});

test('DB の表は全部登録簿に在る（src・modules の全部の CREATE TABLE）', () => {
  const registered = STORAGE_REGISTRY.filter((e) => e.store === 'db').map((e) => e.name);
  const created = new Set();
  for (const [file, sf] of FILES) {
    for (const { text } of literalsOf(sf)) {
      for (const m of text.matchAll(/CREATE\s+(?:VIRTUAL\s+)?TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?["'`[]?(\w*)/gi)) {
        ok(registered.includes(m[1]), `${file} の表「${m[1] || '（名前を組み立てている）'}」が登録簿に無い。${HOW}`);
        created.add(m[1]);
      }
    }
  }
  ok(created.size >= 3);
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

/**
 * 設計書 §2-1・§3-10 の表。[置き場, 名前, 誰が消すか, Web のキー]。
 * 1 行の変更・削除・追加で落ちる。変える時は、先に設計書の表を見る。
 */
const DESIGN_TABLE = [
  ['db', 'trips', 'gate'],
  ['db', 'conversion_history', 'gate'],
  ['db', 'exchange_rates', 'gate'],
  ['db', 'sqlite_sequence', 'never'],
  ['db', 'travelrate.db', 'never'],
  ['web', 'travelrate:trips', 'gate'],
  ['web', 'travelrate:history', 'gate'],
  ['web', 'travelrate:rates', 'gate'],
  ['document', 'photos/', 'gate'],
  ['document', 'proplus/proplus-v2.json', 'px06', 'travelrate:proplus_v2'],
  ['document', 'proplus/proplus-v2.json.tmp', 'px06', 'travelrate:proplus_v2.tmp'],
  ['document', 'proplus/proplus-v2.json.bak', 'px06', 'travelrate:proplus_v2.bak'],
  ['document', 'proplus/proplus-v1.json', 'px06', 'travelrate:proplus_v1'],
  ['document', 'proplus/proplus-v1.json.tmp', 'px06', 'travelrate:proplus_v1.tmp'],
  ['document', 'proplus/proplus-v1.json.bak', 'px06', 'travelrate:proplus_v1.bak'],
  ['document', 'proplus/attachments/', 'px06'],
  ['document', 'proplus/ai-consent-v1.json', 'gate'],
  ['document', 'proplus/ai-itinerary-consent-v1.json', 'gate'],
  ['document', 'proplus/ai-assistant-consent-v1.json', 'gate'],
  ['cache', '*.csv', 'gate'],
  ['cache', 'expo-image', 'gate'],
  ['cache', 'Camera', 'gate'],
  ['cache', 'ImagePicker', 'gate'],
  ['cache', 'DocumentPicker', 'gate'],
  ['cache', 'AttachmentShare', 'gate'],
  ['cache', 'ImageManipulator', 'gate'],
  ['os', 'scheduled notifications', 'px06'],
  ['os', 'app group and watch copies', 'px06'],
  ['os', 'widget-snapshot-v1.json', 'px06'],
  ['os', 'share-inbox', 'px06'],
  ['kv', 'fx_snapshot_v1', 'gate'],
  ['kv', 'fx_state_v1', 'gate'],
  ['kv', 'fx_settings_v1', 'gate'],
  ['kv', 'currency_recent_v1', 'gate'],
  ['kv', 'home_currency_v1', 'gate', 'travelrate:home_currency_v1'],
  ['kv', 'csv_format_v1', 'gate'],
  ['kv', 'smart_camera_enabled_v1', 'gate'],
  ['kv', 'tts_voice_preferences_v1', 'gate'],
  ['kv', 'ask_route_counts_v1', 'gate'],
  ['kv', 'proplus_intro_closed_v1', 'gate'],
  ['kv', 'proplus_welcome_seen_v1', 'gate'],
  ['kv', 'translation_local_language_v1', 'gate'],
  ['kv', 'trip_regions_v1', 'gate', 'travelrate:trip_regions_v1'],
  ['kv', 'trip_delete_pending_v1', 'gate', 'travelrate:trip_delete_pending_v1'],
  ['kv', 'all_data_delete_pending_v1', 'gate_last'],
  ['kv', 'proplus_delete_pending_v1', 'px06', 'travelrate:proplus_delete_pending_v1'],
  ['kv', 'proplus_notifications_v1', 'px06', 'travelrate:proplus_notifications_v1'],
  ['kv', 'proplus_watch_ops_v1', 'px06', 'travelrate:proplus_watch_ops_v1'],
  ['kv', 'dev_plan_override_v1', 'never'],
];

test('登録簿の全部の行（置き場・名前・誰が消すか・Web のキー）が設計の表と一致する', () => {
  // 為替の行は実際のキーで比べる（Web のキーは `travelrate:` を付けた物で、`gateWebKeys` の試験が見る）
  const rows = STORAGE_REGISTRY.map((e) => [e.store, kvKeyOf(e, FX_KV_KEYS), e.deletedBy, ...(e.webKeys ?? [])]);
  const sorted = (list) => list.map((row) => JSON.stringify(row)).sort();
  deepEqual(sorted(rows), sorted(DESIGN_TABLE), HOW);
});

test('§3-10 の表：誰がどの kv のキーを消すか', () => {
  const by = (who) => STORAGE_REGISTRY.filter((e) => e.store === 'kv' && e.deletedBy === who).map((e) => kvKeyOf(e, FX_KV_KEYS)).sort();
  deepEqual(gateKvKeys(FX_KV_KEYS).sort(), [
    'ask_route_counts_v1', 'csv_format_v1', 'currency_recent_v1', 'fx_settings_v1', 'fx_snapshot_v1', 'fx_state_v1', 'home_currency_v1', 'proplus_intro_closed_v1',
    'proplus_welcome_seen_v1',
    'smart_camera_enabled_v1', 'translation_local_language_v1', 'trip_delete_pending_v1', 'trip_regions_v1', 'tts_voice_preferences_v1',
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
    'travelrate:home_currency_v1', 'travelrate:rates', 'travelrate:trip_delete_pending_v1', 'travelrate:trip_regions_v1', 'travelrate:trips',
  ]);
});

/** 保存物のまとめ（読むための写し）の §1 に、名前が無い登録の行 */
function missingFromRecord(text) {
  const section = text.slice(text.indexOf('## 1.'), text.indexOf('## 2.'));
  return STORAGE_REGISTRY.map((e) => e.name).filter((name) => !section.includes(`\`${name}\``));
}

test('design/pp20-data-record-2026-12.md の §1 に、登録簿の全部の名前が在る（写しが古くなったら落ちる）', () => {
  const text = readFileSync(join(ROOT, 'design/pp20-data-record-2026-12.md'), 'utf8');
  deepEqual(missingFromRecord(text), [], 'design/pp20-data-record-2026-12.md の §1 の表へ足す');
  // 1 つ抜くと見つかる。§1 の外の言及は数えない
  deepEqual(missingFromRecord(`${text.split('`share-inbox`').join('')}\n\`share-inbox\``), ['share-inbox']);
});
