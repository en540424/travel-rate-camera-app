/**
 * 画面の文とボタンに絵文字を使わない（2027-01-02 Human 決定・配色の決まり）。アイコンは `components/ui/LineIcon.tsx`（線のアイコン）で出す。
 * 見る所：13 言語の辞書の値と、`src/app`・`components`・`lib`・`hooks`・`utils` の文字列・テンプレート・JSX の文（TypeScript の構文木で読むので、
 * コメントと正規表現は見ない。`\u{1F4F7}` のような書き方も見つかる）。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { register } from 'node:module';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { DICTIONARIES } = await import('./dict/index.ts');

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIRS = ['app', 'components', 'lib', 'hooks', 'utils'];

// 絵文字（Extended_Pictographic）に加えて、アイコンの代わりに使っていた記号（絵文字の区分に入らない物もある）
const BANNED = /[\p{Extended_Pictographic}📷💾🖼🗑🗄🔍🔓🗂🧳⚠↩↗☑☐✕✎★▾▸↺]/gu;

/** 残すと決めた記号（理由つき）。上の BANNED に当たらないことも下で確かめる */
const KEPT = [
  ['✓', '選んだ印・「購入済み」の印'],
  ['→', '「USD → JPY」「設定 → 一般」と文の末尾の矢印'],
  ['○', '料金の表の「使える」'],
  ['—', '料金の表の「使えない」'],
  ['▲', '増減・開発用の開閉'],
  ['▼', '増減・開発用の開閉'],
  ['🇯', '通貨の一覧の旗の字（画面には出さない）'],
];

// © は Unicode では絵文字の区分だが、著作権の表示の文字なので除く
const found = (text) => text.replaceAll('©', '').match(BANNED) ?? [];

function files(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) files(p, out);
    else if (/\.[cm]?[jt]sx?$/.test(e.name) && !/\.test\.mjs$|\.d\.ts$/.test(e.name)) out.push(p);
  }
  return out;
}

function literals(file) {
  const kind = file.endsWith('.tsx') ? ts.ScriptKind.TSX : /\.[cm]?jsx?$/.test(file) ? ts.ScriptKind.JSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, kind);
  const out = [];
  (function visit(node) {
    if (ts.isStringLiteralLike(node) || ts.isJsxText(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
      out.push({ text: node.text, line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1 });
    }
    ts.forEachChild(node, visit);
  })(sf);
  return out;
}

test('残すと決めた記号は、禁止の記号に入っていない', () => {
  assert.deepEqual(KEPT.filter(([c]) => found(c).length > 0), []);
});

test('辞書（13 言語）の値に絵文字・アイコン代わりの記号が無い', () => {
  assert.equal(Object.keys(DICTIONARIES).length, 13);
  const bad = Object.entries(DICTIONARIES).flatMap(([lang, dict]) => Object.entries(dict).flatMap(([key, value]) => found(JSON.stringify(value)).map((c) => `${lang} ${key} ${c}`)));
  assert.deepEqual(bad, []);
});

test('画面と部品のコードの文に絵文字・アイコン代わりの記号が無い', () => {
  const all = DIRS.flatMap((d) => files(path.join(SRC, d)));
  assert.ok(all.length > 200, `読んだファイルが少ない: ${all.length}`);
  // 通貨の一覧の旗は `src/constants`（見る所の外）にある
  const bad = all.flatMap((f) => literals(f).flatMap(({ text, line }) => found(text).map((c) => `${path.relative(SRC, f).replaceAll('\\', '/')}:${line} ${c}`)));
  assert.deepEqual(bad, []);
});
