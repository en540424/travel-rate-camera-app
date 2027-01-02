/**
 * 画面の文とボタンに絵文字を使わない（2027-01-02 Human 決定・配色の決まり）。アイコンは `components/ui/LineIcon.tsx`（線のアイコン）で出す。
 * 見る所：13 言語の辞書の値と、`src` と、`modules` の各部品の `src` の全部のコードの文字列・テンプレート・JSX の文（TypeScript の構文木で読むので、
 * コメントと正規表現は見ない。`\u{1F4F7}` と `&#x1F4F7;` の書き方も見つかる）。文字の番号から作る形（`String.fromCodePoint(0x1F4F7)`）は使わせない。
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
const MODULES = path.resolve(SRC, '../modules');

// 絵文字（Extended_Pictographic）に加えて、アイコンの代わりに使っていた記号（絵文字の区分に入らない物もある）
const BANNED = /[\p{Extended_Pictographic}📷💾🖼🗑🗄🔍🔓🗂🧳⚠↩↗☑☐☒✕✗✘✎★▾▸↺↻⟳\p{Regional_Indicator}\u20E3]/gu;

/** 残すと決めた記号（理由つき）。上の BANNED に当たらないことも下で確かめる */
const KEPT = [
  ['✓', '選んだ印・「購入済み」の印'],
  ['→', '「USD → JPY」「設定 → 一般」と文の末尾の矢印'],
  ['○', '料金の表の「使える」'],
  ['—', '料金の表の「使えない」'],
  ['▲', '増減・開発用の開閉'],
  ['▼', '増減・開発用の開閉'],
  ['×', 'かけ算・倍率（閉じる・外すの印には使わない。線のアイコンにする）'],
  ['ⓘ', '説明の頭の、丸の中の i（絵文字ではない）'],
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

/** `&#x1F4F7;`・`&#128247;` を文字に戻す（JSX の文は、元の書き方のまま木に入る） */
const decode = (text) => text.replace(/&#(x[0-9a-f]+|\d+);/gi, (_, n) => String.fromCodePoint(/^x/i.test(n) ? parseInt(n.slice(1), 16) : Number(n)));

function literals(file) {
  const kind = file.endsWith('.tsx') ? ts.ScriptKind.TSX : /\.[cm]?jsx?$/.test(file) ? ts.ScriptKind.JSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, kind);
  const out = [];
  (function visit(node) {
    if (ts.isStringLiteralLike(node) || ts.isJsxText(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
      out.push({ text: decode(node.text), line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1 });
    }
    // 通貨の一覧の旗の字（`flag: '🇯🇵'`）は画面に出さない（旗は `CurrencyFlagImage` の画像）
    if (ts.isPropertyAssignment(node) && node.name.getText(sf) === 'flag' && file.endsWith('currencies.ts')) return;
    // 文字の番号から作る形：番号が数の直書きで、絵文字なら見つける
    if (ts.isCallExpression(node) && /^String\.from(CodePoint|CharCode)$/.test(node.expression.getText(sf))) {
      const codes = node.arguments.filter(ts.isNumericLiteral).map((n) => Number(n.text));
      out.push({ text: String.fromCodePoint(...codes), line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1 });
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
  const all = [...files(SRC), ...fs.readdirSync(MODULES).map((m) => path.join(MODULES, m, 'src')).filter((d) => fs.existsSync(d)).flatMap((d) => files(d))];
  assert.ok(all.length > 400, `読んだファイルが少ない: ${all.length}`);
  const bad = all.flatMap((f) => literals(f).flatMap(({ text, line }) => found(text).map((c) => `${path.relative(SRC, f).replaceAll('\\', '/')}:${line} ${c}`)));
  assert.deepEqual(bad, []);
});
