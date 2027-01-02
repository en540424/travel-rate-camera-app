/**
 * 線のアイコン（`components/ui/LineIcon.tsx`）が、決めた文の隣に在るか（2027-01-02：絵文字から替えた所）。
 * 描画の試験は `LineIcon` を何も描かない代役にするので、消しても名前を取り違えても落ちない。ここは画面の構文木で、文とアイコンの組を見る。
 */
import { deepEqual } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import ts from 'typescript';

/** [ファイル, 文のキー, iOS のアイコンの名前（条件で替わる時は「条件 ? 真 : 偽」）] */
const PLACES = [
  ['app/(tabs)/converter.tsx', 'converter.image.add', 'photo'],
  ['app/(tabs)/converter.tsx', 'converter.image.remove', 'xmark'],
  ['app/(tabs)/index.tsx', 'home.product.pickFromLibrary', 'photo'],
  ['app/(tabs)/index.tsx', 'home.hero.editAmount', '!manualOpen && pencil'],
  ['app/(tabs)/index.tsx', 'home.ocrFail.manual', 'pencil'],
  ['app/(tabs)/index.tsx', 'home.ocrRaw.expanded', 'ocrRawExpanded ? chevron.down : chevron.right'],
  ['app/(tabs)/index.tsx', 'home.summary.manualEntry', 'pencil'],
  ['app/(tabs)/(records)/history/item-edit.tsx', 'itemEdit.deleteLink', 'trash'],
  ['app/trip-edit.tsx', 'tripEdit.rateWarn', 'exclamationmark.triangle'],
  ['app/trip-edit.tsx', 'tripEdit.button.archive', 'archivebox'],
  ['app/trip-edit.tsx', 'tripEdit.button.restore', 'arrow.uturn.backward'],
  ['app/trip-created.tsx', 'tripCreated.button.camera', 'camera'],
  ['app/currency-select.tsx', 'currencySelect.search.placeholder', 'magnifyingglass'],
  ['app/translation-language-select.tsx', 'translationLanguageSelect.search', 'magnifyingglass'],
  ['components/domain/TripRegionsField.tsx', 'tripRegions.search', 'magnifyingglass'],
  ['components/domain/TripRegionsField.tsx', 'tripRegions.remove', 'xmark'],
  ['components/proplus/trip-hub-sections.tsx', 'common.close', 'xmark'],
  ['components/photo-modal.tsx', 'common.close', 'xmark'],
];

const trees = new Map();
function tree(file) {
  if (!trees.has(file)) trees.set(file, ts.createSourceFile(file, readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX));
  return trees.get(file);
}
function walk(node, visit) { visit(node); ts.forEachChild(node, (child) => walk(child, visit)); }
const isIcon = (node) => ts.isJsxSelfClosingElement(node) && node.tagName.getText() === 'LineIcon';

/** 部品の中のアイコンの名前。条件の中に在れば、条件も一緒に書く */
function iconsIn(element) {
  const nameOf = (node) => /ios: '([^']+)'/.exec(node.getText())[1];
  const found = [];
  (function visit(node) {
    if (isIcon(node)) { found.push(nameOf(node)); return; }
    if (ts.isConditionalExpression(node) && isIcon(node.whenTrue) && isIcon(node.whenFalse)) {
      found.push(`${node.condition.getText()} ? ${nameOf(node.whenTrue)} : ${nameOf(node.whenFalse)}`);
      return;
    }
    if (ts.isBinaryExpression(node) && isIcon(node.right)) { found.push(`${node.left.getText()} && ${nameOf(node.right)}`); return; }
    ts.forEachChild(node, visit);
  })(element);
  return found;
}

/** 文を出している所から上へたどり、アイコンを含む最初の部品のアイコン */
function iconsBeside(file, key) {
  let call = null;
  walk(tree(file), (node) => {
    if (call === null && ts.isCallExpression(node) && node.expression.getText() === 't' && node.arguments[0]?.getText() === `'${key}'`) call = node;
  });
  for (let node = call; node; node = node.parent) {
    if ((ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) && iconsIn(node).length > 0) return iconsIn(node);
  }
  return [];
}

test('絵文字から替えた線のアイコンは、決めた文の隣に 1 つだけ在る', () => {
  const now = PLACES.map(([file, key]) => `${file} ${key}：${iconsBeside(file, key).join('・')}`);
  deepEqual(now, PLACES.map(([file, key, icon]) => `${file} ${key}：${icon}`));
});
