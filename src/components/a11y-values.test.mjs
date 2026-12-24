/** UX-03 単位 1・2 の独立検品の穴：読み上げの保留・黙る条件と文、選択中の状態を、値まで固定する */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import ts from 'typescript';

const SRC = new URL('../', import.meta.url);
const norm = (s) => s.replace(/\s+/g, ' ');
/** ファイルの中の `<タグ 属性>` を書いてある順に集める */
function values(file, tags, names) {
  const sf = ts.createSourceFile(file, readFileSync(new URL(file, SRC), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const out = [];
  const visit = (n) => {
    if ((ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) && (tags === null || tags.includes(n.tagName.getText()))) {
      const attrs = n.attributes.properties.filter((a) => ts.isJsxAttribute(a) && names.includes(a.name.getText())).map((a) => norm(a.getText()));
      if (attrs.length > 0) out.push(`${n.tagName.getText()} ${attrs.join(' ')}`);
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

const SPOKEN = ['Announce', 'ErrorMessage', 'Toast'];
const WHEN = ['message', 'hold', 'quiet', 'once', 'onceEach', 'forget'];
const EXPECTED = JSON.parse(readFileSync(new URL('./a11y-values.expected.json', import.meta.url), 'utf8'));

for (const [file, expected] of Object.entries(EXPECTED.spoken)) {
  test(`知らせの文・保留・黙る条件：${file}`, () => assert.deepEqual(values(file, SPOKEN, WHEN), expected));
}
for (const [file, expected] of Object.entries(EXPECTED.state)) {
  test(`読み上げの状態の値：${file}`, () => assert.deepEqual(values(file, null, ['accessibilityState', 'selected']), expected));
}
