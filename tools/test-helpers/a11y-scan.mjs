/**
 * UX-03：画面の `.tsx` を構文木で読み、読み上げの付け忘れを数える（試験 `src/components/a11y-static.test.mjs` が使う）。
 * 規則：role＝押せる物に役が無い／name＝絵や記号だけの押せる物に名前が無い／input＝入力欄・スイッチに名前が無い／nested＝押せる物の中に押せる物／
 * textslop＝文（Text）に hitSlop（React Native の型に無く、効く保証も無い。広げる時は Pressable で囲む）。
 * 限界：`{...rest}` で渡る物と、自前の部品が中で描く文は見ない（数え過ぎる側は基準値に入る）。
 */
import { createRequire } from 'node:module';

const ts = createRequire(import.meta.url)('typescript');

const PRESSABLE = new Set(['Pressable', 'TouchableOpacity', 'TouchableHighlight', 'TouchableWithoutFeedback']);
/** 中に置くと入れ子になる、押せる共通の部品 */
const BUTTONS = new Set(['PrimaryButton', 'SecondaryButton', 'GhostButton', 'Chip', 'StepButton', 'SettingRow']);
const INPUTS = new Set(['TextInput', 'FormInput', 'Switch']);
const TEXTS = new Set(['Text', 'ThemedText']);

const parse = (name, source) => ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const tagOf = (node) => (ts.isJsxElement(node) ? node.openingElement : node).tagName.getText();
const attrsOf = (node) => (ts.isJsxElement(node) ? node.openingElement : node).attributes.properties;
const has = (node, ...names) => attrsOf(node).some((a) => ts.isJsxAttribute(a) && names.includes(a.name.getText()));
const isElement = (node) => ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node);
const isPressable = (node) => PRESSABLE.has(tagOf(node)) || (TEXTS.has(tagOf(node)) && has(node, 'onPress'));

/** 読める文字（字）が中に在るか。式は、記号だけの文字列のほかは文とみなす */
function hasWords(node) {
  if (node.kind === ts.SyntaxKind.NullKeyword || node.kind === ts.SyntaxKind.FalseKeyword || (ts.isIdentifier(node) && node.text === 'undefined')) return false;
  if (ts.isJsxText(node)) return /\p{L}/u.test(node.text);
  if (ts.isStringLiteralLike(node)) return /\p{L}/u.test(node.text);
  if (ts.isJsxExpression(node)) return node.expression != null && hasWords(node.expression);
  if (ts.isJsxElement(node) || ts.isJsxFragment(node)) return node.children.some(hasWords);
  if (ts.isJsxSelfClosingElement(node)) return has(node, 'title', 'label', 'accessibilityLabel');
  if (ts.isConditionalExpression(node)) return hasWords(node.whenTrue) || hasWords(node.whenFalse);
  if (ts.isBinaryExpression(node)) return hasWords(node.right);
  if (ts.isParenthesizedExpression(node)) return hasWords(node.expression);
  return true;
}

/** 違反の一覧（`{ rule, line, tag }`） */
export function scan(name, source) {
  const file = parse(name, source);
  const found = [];
  const visit = (node, inside) => {
    let next = inside;
    if (isElement(node)) {
      const tag = tagOf(node);
      const add = (rule) => found.push({ rule, tag, line: file.getLineAndCharacterOfPosition(node.getStart()).line + 1 });
      if (inside && (isPressable(node) || BUTTONS.has(tag))) add('nested');
      if (TEXTS.has(tag) && has(node, 'hitSlop')) add('textslop');
      if (isPressable(node)) {
        if (!has(node, 'accessibilityRole', 'role')) add('role');
        if (!has(node, 'accessibilityLabel', 'aria-label') && !(ts.isJsxElement(node) && node.children.some(hasWords))) add('name');
        // 押せる文（Text）の中の押せる文は、別の要素として読まれるので入れ子にしない
        if (PRESSABLE.has(tag)) next = true;
      }
      // 押すと拡大する写真は、名前を渡さないと名前の無い画像になる
      if (tag === 'FitPhoto' && has(node, 'onPress') && !has(node, 'accessibilityLabel')) add('name');
      if (INPUTS.has(tag) && !has(node, 'accessibilityLabel', 'aria-label') && !(tag === 'FormInput' && has(node, 'label'))) add('input');
    }
    ts.forEachChild(node, (child) => visit(child, next));
  };
  visit(file, false);
  return found;
}
