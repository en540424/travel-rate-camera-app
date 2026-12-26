/**
 * Swift を文字として調べる道具（試験だけが使う）。**コンパイルの代わりにはならない**（この PC に Swift の道具が無い）。
 * 見られるのは：括弧の対・自分たちの型と enum の case の名前・版の分岐・使ってはいけない道具。型の合い方・引数の順は見られない。
 */
import fs from 'node:fs';

const ROOT = new URL('../../../', import.meta.url);
export const readRepo = (p) => fs.readFileSync(new URL(p, ROOT), 'utf8').replace(/\r\n/g, '\n');
export const swiftFiles = (dir) => fs.readdirSync(new URL(`${dir}/`, ROOT), { recursive: true }).map((n) => String(n).replace(/\\/g, '/')).filter((n) => n.endsWith('.swift')).sort().map((n) => `${dir}/${n}`);

/** 注釈を消し、文字列の中身を空にする（`\( … )` の差し込みの中は、コードとして残す）。行の数は変えない */
export function codeOf(text) {
  let out = '';
  let i = 0;
  const stack = []; // 差し込みの中の丸括弧の深さ
  let inString = false;
  while (i < text.length) {
    const c = text[i];
    const two = text.slice(i, i + 2);
    if (inString) {
      if (two === '\\(') { stack.push(0); inString = false; out += '\\('; i += 2; continue; }
      if (c === '\\') { i += 2; continue; }
      if (c === '"') { inString = false; out += '"'; i += 1; continue; }
      if (c === '\n') throw new Error('unterminated string');
      i += 1; continue;
    }
    if (two === '//') { while (i < text.length && text[i] !== '\n') i += 1; continue; }
    if (two === '/*') { const end = text.indexOf('*/', i + 2); if (end < 0) throw new Error('unterminated comment'); out += text.slice(i, end).replace(/[^\n]/g, ''); i = end + 2; continue; }
    if (text.slice(i, i + 3) === '"""') throw new Error('multi-line string is not supported');
    if (c === '"') { inString = true; out += '"'; i += 1; continue; }
    if (stack.length > 0) {
      if (c === '(') stack[stack.length - 1] += 1;
      if (c === ')') {
        if (stack[stack.length - 1] === 0) { stack.pop(); inString = true; out += ')'; i += 1; continue; }
        stack[stack.length - 1] -= 1;
      }
    }
    out += c; i += 1;
  }
  if (inString || stack.length > 0) throw new Error('unterminated string at end of file');
  return out;
}

/** 括弧の対が合わない所。空なら合っている */
export function unbalanced(code) {
  const close = { ')': '(', ']': '[', '}': '{' };
  const open = [];
  let line = 1;
  for (const c of code) {
    if (c === '\n') line += 1;
    if ('([{'.includes(c)) open.push([c, line]);
    if (close[c]) { const top = open.pop(); if (!top || top[0] !== close[c]) return [`line ${line}: unexpected ${c}`]; }
  }
  return open.map(([c, n]) => `line ${n}: unclosed ${c}`);
}

/** 宣言した型（struct・class・enum・protocol・actor・typealias）の名前 */
export const declaredTypes = (code) => new Set([...code.matchAll(/\b(?:struct|class|enum|protocol|actor|typealias)\s+([A-Z]\w*)/g)].map((m) => m[1]));

/** 使っている型・書き方 → 要る import（どれか 1 つが、そのファイルに在る事）。SwiftUI・UIKit・ExpoModulesCore は Foundation も持つ */
const NEEDS = [
  [/\b(?:some (?:View|Scene|Widget)|App|View|Widget|WidgetBundle|WidgetConfiguration)\b(?= *[{,>])|@(?:Environment|State|StateObject|ObservedObject|Binding|ViewBuilder)\b|\b(?:Text|Image|Label|LocalizedStringKey)\(|\bColor\b/, ['SwiftUI']],
  [/\b(?:TimelineEntry\w*|(?:AppIntent)?TimelineProvider|WidgetCenter|WidgetFamily|widgetFamily|(?:Static|AppIntent)Configuration|AppIntentRecommendation|AccessoryWidgetBackground|widgetURL|widgetLabel|widgetAccentable)\b|\bTimeline</, ['WidgetKit']],
  [/\b(?:AppIntent|AppEnum|WidgetConfigurationIntent|AppIntentConfiguration|IntentResult|\w*DisplayRepresentation)\b|@Parameter\b|Button\(intent:/, ['AppIntents']],
  [/\bWCSession/, ['WatchConnectivity']],
  [/\bWKInterface/, ['WatchKit']],
  [/\bObservableObject\b|@Published\b/, ['Combine']],
  [/\bUI(?:Application|View|ViewController|Label|Accessibility)\b/, ['UIKit']],
  [/\bUTType\b/, ['UniformTypeIdentifiers']],
  [/\bExpoAppDelegateSubscriber\b|: Module\b/, ['ExpoModulesCore']],
  [/\b(?:Date|UUID|URL|Data|TimeZone|Calendar|Locale|LocalizedStringResource|FileManager|Bundle|JSON(?:En|De)coder|TimeInterval|DispatchQueue|NSObject)\b/, ['Foundation', 'SwiftUI', 'UIKit', 'ExpoModulesCore']],
];

/** そのファイルに足りない import（ほかのファイルの import に頼っている物）。空なら足りている */
export function missingImports(code) {
  const has = new Set([...code.matchAll(/^import (\w+)/gm)].map((m) => m[1]));
  const body = code.replace(/^import .*$/gm, '');
  return NEEDS.filter(([use, modules]) => use.test(body) && !modules.some((m) => has.has(m))).map(([, modules]) => modules[0]);
}

/** `Text(…)` の中身と、その後に続く修飾（`.name(…)`）の名前 */
export function textChains(code) {
  const found = [];
  const closing = (from) => {
    let depth = 0;
    for (let i = from; i < code.length; i += 1) {
      if ('([{'.includes(code[i])) depth += 1;
      if (')]}'.includes(code[i])) { depth -= 1; if (depth === 0) return i; }
    }
    return code.length;
  };
  for (const m of code.matchAll(/(?<![\w.])Text\(/g)) {
    const end = closing(m.index + 4);
    const names = [];
    for (let at = end + 1; ;) {
      const next = /^\s*\.(\w+)/.exec(code.slice(at));
      if (!next) break;
      names.push(next[1]);
      at += next[0].length;
      if (code[at] === '(') at = closing(at) + 1;
    }
    found.push({ arg: code.slice(m.index + 5, end), names, line: code.slice(0, m.index).split('\n').length });
  }
  return found;
}

/** `enum X` の case の名前 */
export function enumCases(code, name) {
  const start = code.search(new RegExp(`\\benum ${name}\\b`));
  if (start < 0) return null;
  let depth = 0;
  let body = '';
  for (let i = code.indexOf('{', start); i < code.length; i += 1) {
    if (code[i] === '{') depth += 1;
    if (code[i] === '}') { depth -= 1; if (depth === 0) break; }
    if (depth === 1) body += code[i];
  }
  return new Set([...body.matchAll(/^\s*case (.+)$/gm)].flatMap((m) => m[1].split(',').map((x) => x.trim().match(/^`?(\w+)/)?.[1])).filter(Boolean));
}

/** その場所を囲む `@available(...)` の宣言（型・関数）か `if/guard #available(...)` の中か。版の条件の文を返す（無ければ空） */
export function availabilityAt(code, index) {
  const found = [];
  for (const m of code.matchAll(/(?:@available|#available|#unavailable)\(([^)]*)\)/g)) {
    if (m.index > index) break;
    // 条件の後の最初の `{` の塊に入っているか
    const from = code.indexOf('{', m.index);
    if (from < 0 || from > index) {
      // `@available(...)` の宣言の頭の部分（`: Protocol` など）も、その版の中と見る
      if (m[0].startsWith('@') && from >= index) found.push(m[1]);
      continue;
    }
    let depth = 0;
    for (let i = from; i < code.length; i += 1) {
      if (code[i] === '{') depth += 1;
      if (code[i] === '}') { depth -= 1; if (depth === 0) { if (i > index && !m[0].startsWith('#unavailable')) found.push(m[1]); break; } }
    }
  }
  return found;
}

/** 使ってはいけない道具（通信・ログ・強制の解除・UserDefaults。中身が外へ出る・残る・落ちる物） */
export const FORBIDDEN = /URLSession|URLRequest|NSURLConnection|UserDefaults|AppStorage|print\(|debugPrint|NSLog|os_log|Logger\(|fatalError|preconditionFailure|try!|as!|UIPasteboard|[\w)\]]!(?![=\w])/;
