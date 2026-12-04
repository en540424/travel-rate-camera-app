// 試験用の道具：画面の .tsx を構文木（TypeScript の公式の構文解析）で読む。文字列の一致でなく、構造で固定するため
// （同じ名前の定義し直し・別の式への差し替えで抜けないよう、宣言の数まで数える）。日本語の文字列は持たない
import { readFileSync } from 'node:fs';

import ts from 'typescript';

export function parseSource(url) {
  const text = readFileSync(url, 'utf8').replace(/\r\n/g, '\n');
  const kind = String(url).endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  return ts.createSourceFile(String(url), text, ts.ScriptTarget.Latest, true, kind);
}

export function walk(node, visit) {
  visit(node);
  ts.forEachChild(node, (child) => walk(child, visit));
}

export function findAll(root, predicate) {
  const found = [];
  walk(root, (node) => {
    if (predicate(node)) found.push(node);
  });
  return found;
}

/** 空白の違いだけを無視した、構文木から取り出した式の文 */
export function norm(node) {
  return node.getText().replace(/\s+/g, ' ').replace(/,\s*([)\]}])/g, '$1').trim();
}

/** その名前の宣言（変数・分割代入・引数・関数）の数。同じ名前の定義し直しを見つける */
export function declarationCount(root, name) {
  return findAll(root, (node) => {
    if (ts.isVariableDeclaration(node) || ts.isParameter(node) || ts.isBindingElement(node)) {
      return ts.isIdentifier(node.name) && node.name.text === name;
    }
    if (ts.isFunctionDeclaration(node)) return node.name?.text === name;
    return false;
  }).length;
}

/** 名前の変数の宣言の初期値の式（1つだけの前提。無ければ null） */
export function variableInitializer(root, name) {
  const decls = findAll(root, (node) => ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === name);
  return decls.length === 1 ? decls[0].initializer ?? null : null;
}

/** 分割代入で名前を受け取る宣言（`const { a: name } = init` の init と、分割の中のその名前の元の名前） */
export function destructuredFrom(root, name) {
  const elements = findAll(root, (node) => ts.isBindingElement(node) && ts.isIdentifier(node.name) && node.name.text === name);
  if (elements.length !== 1) return null;
  const element = elements[0];
  const pattern = element.parent;
  const declaration = pattern.parent;
  return {
    property: element.propertyName ? element.propertyName.getText() : name,
    init: declaration.initializer ?? null,
  };
}

/** 呼び出し（関数名が identifier の物）を全部 */
export function callsOf(root, name) {
  return findAll(root, (node) => ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === name);
}

/** JSX の要素（開始タグの名前で）。属性は 名前 → 式の文 の Map */
export function jsxElements(root, tagName) {
  return findAll(root, (node) => (ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) && node.tagName.getText() === tagName).map((node) => {
    const attrs = new Map();
    const spreads = [];
    for (const attr of node.attributes.properties) {
      if (ts.isJsxSpreadAttribute(attr)) {
        spreads.push(norm(attr.expression));
        continue;
      }
      const value = attr.initializer;
      attrs.set(attr.name.getText(), value == null ? 'true' : ts.isJsxExpression(value) ? (value.expression ? norm(value.expression) : '') : value.getText());
    }
    return { attrs, spreads };
  });
}

/** オブジェクトの式の、プロパティ名 → 初期値の式の文 */
export function objectProps(objectLiteral) {
  const props = new Map();
  for (const prop of objectLiteral.properties) {
    if (ts.isPropertyAssignment(prop)) props.set(prop.name.getText(), norm(prop.initializer));
    else if (ts.isShorthandPropertyAssignment(prop)) props.set(prop.name.text, prop.name.text);
    else props.set('?spread-or-method', prop.getText());
  }
  return props;
}

/** 型リテラルのメンバー名 */
export function typeMembers(typeNode) {
  return typeNode.members.map((member) => member.name?.getText()).filter(Boolean);
}
