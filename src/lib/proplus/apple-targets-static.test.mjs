/**
 * AW-07〜AW-09：ウィジェット・Watch・文字盤の Swift（`targets/`）の静的な試験。**コンパイル・画面・配達は見ない**（この PC に Swift の道具が無い）。
 * 見るのは：括弧・自分たちの型と case の名前・下限の版・使ってはいけない道具・文の鍵・中身の入口・ロック画面と文字盤に題名を出さない事・仮の見た目の置き場。
 */
import assert from 'node:assert/strict';
import { createRequire, register } from 'node:module';
import { test } from 'node:test';

import { FORBIDDEN, availabilityAt, codeOf, declaredTypes, missingImports, readRepo, swiftFiles, textChains, unbalanced } from './apple-swift-lint.mjs';

register('./ts-resolve-hook.mjs', import.meta.url);
const { APPLE_COMPANION_NATIVE } = await import('../../config/apple-companion.ts');
const { LABEL_KEYS } = await import('./apple-projection-core.ts');
const { TARGET_KEYS } = await import('../../../scripts/apple/gen-strings.mjs');
const { SHARED_PLACES } = await import('../../../scripts/apple/sync-shared.mjs');
const require = createRequire(import.meta.url);

const TARGETS = Object.fromEntries(['widgets', 'watch', 'watch-widgets'].map((name) => {
  const own = swiftFiles(`targets/${name}`).filter((f) => !f.includes('/Shared/'));
  const shared = SHARED_PLACES[`targets/${name}`].dirs.flatMap(swiftFiles);
  const raw = Object.fromEntries(own.map((f) => [f.split('/').pop(), readRepo(f)]));
  const code = Object.fromEntries(Object.entries(raw).map(([f, t]) => [f, codeOf(t)]));
  const sharedRaw = shared.map(readRepo).join('\n');
  return [name, { name, raw, code, sharedRaw, sharedCode: shared.map((f) => codeOf(readRepo(f))).join('\n'), all: Object.values(code).join('\n'), allRaw: Object.values(raw).join('\n') }];
}).filter(([, t]) => Object.keys(t.raw).length > 0));
const each = (fn) => { for (const t of Object.values(TARGETS)) fn(t); };
/** 行の頭からの注釈を除いた文字（文字列は残す） */
const noComments = (text) => text.split('\n').map((l) => l.replace(/(^|\s)\/\/.*$/, '')).join('\n');

test('括弧の対・入口は 1 つ・使ってはいけない道具が無い・import は決めた物だけ', () => {
  const IMPORTS = {
    widgets: ['AppIntents', 'Foundation', 'SwiftUI', 'WidgetKit'],
    watch: ['Combine', 'Foundation', 'SwiftUI', 'WatchConnectivity', 'WatchKit', 'WidgetKit'],
    'watch-widgets': ['AppIntents', 'Foundation', 'SwiftUI', 'WidgetKit'],
  };
  each((t) => {
    for (const [file, code] of Object.entries(t.code)) {
      assert.deepEqual(unbalanced(code), [], `${t.name}/${file}`);
      assert.doesNotMatch(code, FORBIDDEN, `${t.name}/${file}`);
      for (const [, name] of code.matchAll(/^import (\w+)/gm)) assert.ok(IMPORTS[t.name].includes(name), `${file} ${name}`);
    }
    assert.equal(t.all.match(/^@main$/gm)?.length, 1, t.name);
  });
  for (const text of swiftFiles('apple-shared').map(readRepo)) assert.deepEqual(unbalanced(codeOf(text)), []);
});

test('import：使っている型・書き方に要る物が、そのファイル自身に在る（別のファイルの import に頼らない）', () => {
  const files = ['targets', 'apple-shared', 'modules/apple-companion'].flatMap(swiftFiles);
  assert.ok(files.length > 40, String(files.length));
  for (const file of files) assert.deepEqual(missingImports(codeOf(readRepo(file))), [], file);
  // 見つける事の確かめ
  assert.deepEqual(missingImports('import SwiftUI\nButton(intent: X()) { }'), ['AppIntents']);
  assert.deepEqual(missingImports('import Foundation\nfinal class A: ObservableObject { @Published var a = 1 }'), ['Combine']);
  assert.deepEqual(missingImports('import ExpoModulesCore\nlet a: UIApplication'), ['UIKit']);
  assert.deepEqual(missingImports('import AppIntents\nlet a = UUID()'), ['Foundation']);
});

test('名前：使っている自分たちの型・静的な関数・文の鍵・色・大きさが、全部宣言されている', () => {
  each((t) => {
    const types = new Set([...declaredTypes(t.sharedCode), ...declaredTypes(t.all)]);
    for (const [, name] of t.all.matchAll(/\b(Tabirate\w+)\b/g)) assert.ok(types.has(name), `${t.name} ${name}`);
    const both = `${t.sharedCode}\n${t.all}`;
    for (const [, type, member] of t.all.matchAll(/\b(Tabirate\w+)\.(\w+)/g)) {
      if (['self', 'init', 'allCases'].includes(member)) continue;
      assert.match(both, new RegExp(`\\b(?:static (?:let|var|func)|case|indirect case|class func)[^\\n]*\\b${member}\\b`), `${t.name} ${type}.${member}`);
    }
    const styles = new Set([...t.sharedCode.matchAll(/static let (\w+) = TabirateTextStyle\(/g)].map((m) => m[1]));
    for (const [, style] of t.all.matchAll(/tabirateFont\(\.(\w+)\)/g)) assert.ok(styles.has(style), `${t.name} ${style}`);
    const colors = new Set([...t.sharedCode.match(/struct TabiratePalette \{([\s\S]*?)static func of/)[1].matchAll(/let (\w+): Color/g)].map((m) => m[1]));
    for (const [, color] of t.all.matchAll(/\bpalette\.(\w+)/g)) assert.ok(colors.has(color), `${t.name} palette.${color}`);
  });
});

test('文：Swift が引く鍵は、その target の Localizable.xcstrings に在る。射影の labels の鍵は JS が作る物だけ。文を直に書かない', () => {
  each((t) => {
    const raw = enumStrings(t.sharedRaw);
    const keys = TARGET_KEYS[t.name];
    const used = [...t.all.matchAll(/(?:strings\.(?:text|count)\(|TabirateStringKey\.)\.?(\w+)/g)].map((m) => m[1]).filter((n) => n !== 'rawValue');
    for (const name of used) if (raw[name]) assert.ok(keys.includes(raw[name]), `${t.name} ${name} ${raw[name]}`);
    // 共通の案内が引く 3 つは、どの target にも要る
    for (const key of ['apple.noSnapshot', 'apple.newerVersion', 'apple.expired']) assert.ok(keys.includes(key), `${t.name} ${key}`);
    // `-> TabirateStringKey`・`: TabirateStringKey` の switch が返す名前
    for (const [, body] of t.all.matchAll(/: TabirateStringKey \{\n([\s\S]*?)\n {4}\}/g)) {
      for (const [, name] of body.matchAll(/return \.(\w+)/g)) assert.ok(keys.includes(raw[name]), `${t.name} ${name}`);
    }
    const text = noComments(t.allRaw);
    for (const [, key] of text.matchAll(/labels\["([^"]+)"\]/g)) assert.ok(LABEL_KEYS.includes(key), key);
    for (const [, key] of text.matchAll(/"((?:apple|proplus|tabs|home|app|empty|today|list|watch|trimmed|locked|quick)\.[\w.]+)"/g)) {
      assert.ok(keys.includes(key) || LABEL_KEYS.includes(key), `${t.name} ${key}`);
    }
    // 日本語・英語の文を、そのまま画面に書かない（`Text("…")`・`Label("…"` は `–` だけ）
    for (const [, literal] of text.matchAll(/\b(?:Text|Label)\("([^"\\]*)"/g)) assert.equal(literal, '–', literal);
    for (const [, literal] of text.matchAll(/"([^"\n]*)"/g)) assert.doesNotMatch(literal, /[ぁ-んァ-ヶ一-龠]/, literal);
  });
});
/** `TabirateStringKey` の case → 辞書の鍵 */
function enumStrings(text) {
  const body = text.match(/enum TabirateStringKey[^\n]*\{\n([\s\S]*?)\n\}/)[1];
  return Object.fromEntries([...body.matchAll(/case (\w+) = "([^"]+)"/g)].map((m) => [m[1], m[2]]));
}

test('App Group：Info.plist の値から外す末尾が、その target の bundle ID と同じ', () => {
  const app = { name: 'x', ios: { bundleIdentifier: 'a.b', entitlements: { 'com.apple.security.application-groups': ['group.a.b'] } } };
  each((t) => {
    const suffixes = [...noComments(t.allRaw).matchAll(/TabirateStore\(suffix: "([^"]*)"/g)].map((m) => m[1]);
    assert.deepEqual(suffixes, [require(`../../../targets/${t.name}/expo-target.config.js`)(app).bundleIdentifier], t.name);
  });
});

test('中身の入口：射影の配列は `TabirateVisible` の `value` からだけ読む。読み取りの結果を画面が自分で開かない', () => {
  each((t) => {
    assert.doesNotMatch(t.all, /case \.ok\(/, t.name);
    // 射影の型を、`TabirateVisible`・`TabirateRead`・読み取りの型の指定のほかで受けない
    for (const m of t.all.matchAll(/(?<!TabirateVisible<|TabirateRead<|as: )\b(Tabirate(?:WidgetSnapshot|WatchContext))\b(?!\.self)/g)) assert.fail(`${t.name} ${m[1]} ${t.all.slice(m.index - 60, m.index + 40)}`);
  });
});

test('見た目：色・余白・文字の大きさの数は TabirateLook.swift だけ（仮。後で 1 つのファイルを差し替える）', () => {
  each((t) => {
    assert.doesNotMatch(t.all, /Color\((?:red|\.sRGB|hue|white|")|#colorLiteral|\.font\(|Font\.|\.padding\((?:\.\w+, )?\d|spacing: [1-9]|cornerRadius: \d|(?:width|height|size|minLength): [1-9]|opacity\([\d.]|\.(?:red|green|blue|orange|yellow|gray|teal|mint)\b/, t.name);
  });
  const look = readRepo('apple-shared/Look/TabirateLook.swift');
  assert.match(look, /仮の見た目/);
  // 色は見本と同じ値だけ
  const mock = readRepo('design/pp12-16-preview/index.html').toUpperCase();
  for (const [, hex] of look.matchAll(/rgb\(0x([0-9A-F]{6})\)/g)) assert.ok(mock.includes(`#${hex}`) || ['000000', 'FFFFFF'].includes(hex), hex);
});

// ─── ウィジェット ─────────────────────────────────────────────────────────────

const widgets = TARGETS.widgets;

test('ウィジェット：種類の名前が JS と同じ・大きさが設計 §4-1 のとおり', () => {
  const kinds = Object.fromEntries([...widgets.raw['WidgetsBundle.swift'].matchAll(/static let (\w+) = "(Tabirate\w+)"/g)].map((m) => [m[1], m[2]]));
  assert.deepEqual(kinds, { quickLaunch: 'TabirateQuickLaunch', myList: APPLE_COMPANION_NATIVE.contentWidgetKinds[0], today: APPLE_COMPANION_NATIVE.contentWidgetKinds[1] });
  const families = (file) => widgets.code[file].match(/static let families: \[WidgetFamily\] = \[([^\]]*)\]/)[1].split(',').map((x) => x.trim());
  assert.deepEqual(families('QuickLaunchWidget.swift'), ['.systemSmall', '.systemMedium', '.accessoryCircular']);
  assert.deepEqual(families('MyListWidget.swift'), ['.systemSmall', '.systemMedium', '.systemLarge', '.accessoryCircular']);
  assert.deepEqual(families('TodayWidget.swift'), ['.systemSmall', '.systemMedium', '.systemLarge', '.accessoryRectangular', '.accessoryInline']);
  const limits = (file) => Object.fromEntries([...widgets.code[file].matchAll(/private static let (\w+) = (\d+)/g)].map((m) => [m[1], Number(m[2])]));
  assert.deepEqual(limits('MyListWidget.swift'), { smallRows: 3, mediumRows: 5, largeRows: 10 });
  assert.deepEqual(limits('TodayWidget.swift'), { mediumReminders: 3, largeReminders: 4, largeEvents: 6 });
});

test('ウィジェット：iOS 17 からの道具は、版を確かめた所だけで使う（下限は 16.4）', () => {
  const NEW = /\b(?:AppIntentConfiguration|AppIntentTimelineProvider|WidgetConfigurationIntent|isDiscoverable|ToggleListItemIntent\(|QuickLaunchIntent\b|MyListIntent\b|ConfigurableProvider\b|ConfigurableWidgets\.main|QuickLaunchConfigurable\(|MyListConfigurable\()|\.containerBackground\(|Button\(intent:/g;
  let seen = 0;
  for (const [file, code] of Object.entries(widgets.code)) {
    for (const m of code.matchAll(NEW)) {
      // 宣言そのもの（`struct X: …`）は、直前の @available を見る
      const before = code.slice(0, m.index);
      const declared = /@available\(iOS 17\.0, \*\)\n(?:struct|enum) [^\n{]*$/.test(before);
      assert.ok(declared || availabilityAt(code, m.index).includes('iOS 17.0, *'), `${file} ${m[0]} ${before.split('\n').length} 行目`);
      seen += 1;
    }
  }
  assert.ok(seen > 12, String(seen));
});

/** `func name(` か `var name:` の塊の中身 */
function block(code, name) {
  const start = code.search(new RegExp(`(?:func ${name}(?:<[^>]*>)?\\(|var ${name}\\b)`));
  assert.ok(start >= 0, name);
  let depth = 0;
  for (let i = code.indexOf('{', start); i < code.length; i += 1) {
    if (code[i] === '{') depth += 1;
    if (code[i] === '}') { depth -= 1; if (depth === 0) return code.slice(start, i + 1); }
  }
  return assert.fail(name);
}

test('ロック画面：件数と時刻だけ（題名を渡す道が無い）。ホーム画面の題名は、端末がロック中に伏せる印を付ける', () => {
  const today = widgets.code['TodayWidget.swift'];
  for (const name of ['inline', 'rectangular', 'time', 'emptyText']) assert.doesNotMatch(block(today, name), /\.title\b|\.memo\b|placeName|privacySensitive|trip/i, name);
  assert.doesNotMatch(codeOf(readRepo('apple-shared/Logic/TabirateDisplay.swift')).match(/struct TabirateNextTime: Equatable \{[\s\S]*?\n\}/)[0], /title/);
  assert.doesNotMatch(block(widgets.code['MyListWidget.swift'], 'circular'), /item|title\)|rows|trip/i);
});

test('題名を伏せる印：予定・リマインダー・リスト・場所・メモの文は、どの画面でも必ず `privacySensitive`（ロック中・腕を下ろした時に端末が伏せる）', () => {
  const PERSONAL = /\b(?:event|reminder|item)\.(?:title|placeName|memo)\b|^(?:place|value)$/;
  const seen = {};
  each((t) => {
    for (const [file, code] of Object.entries(t.code)) {
      for (const text of textChains(code)) {
        // 題名を `title` の名前で受ける部品は、行（WatchCheckRow）と文字盤の大きい枠だけ。ほかの `Text(title)` は見出し
        const row = text.arg === 'title' && (file === 'FaceWidgets.swift' || (file === 'WatchParts.swift' && code.slice(0, code.indexOf('struct WatchCheckRow')).split('\n').length < text.line));
        if (!row && !PERSONAL.test(text.arg)) continue;
        // 押す所の読み上げの名前は、画面に出ない
        if (file === 'MyListWidget.swift' && code.split('\n')[text.line - 1].includes('.accessibilityLabel(')) continue;
        assert.ok(text.names.includes('privacySensitive'), `${t.name}/${file}:${text.line} ${text.arg}`);
        seen[file] = (seen[file] ?? 0) + 1;
      }
    }
  });
  assert.deepEqual(seen, { 'MyListWidget.swift': 1, 'TodayWidget.swift': 3, 'WatchEventsPage.swift': 4, 'WatchParts.swift': 1, 'WatchTodayPage.swift': 2, 'FaceWidgets.swift': 1 });
  // 行の題名は、この部品を通してだけ出す
  assert.equal(TARGETS.watch.code['WatchListPages.swift'].match(/WatchCheckRow\(title: (?:item|reminder)\.title/g).length, 2);
  assert.doesNotMatch(TARGETS.watch.code['WatchListPages.swift'], /Text\([^\n]*\.title/);
});

test('残り時間：端末の標準の表示・終日の予定には出さない（Human 決定 23）', () => {
  each((t) => {
    assert.doesNotMatch(t.all, /TabirateRemaining|inMinutes|inHoursMinutes/, t.name);
    // `style: .relative`・`timerInterval` の前に、必ず終日でない事を見ている
    for (const m of t.all.matchAll(/style: \.relative|timerInterval:/g)) assert.match(t.all.slice(Math.max(0, m.index - 420), m.index), /showsRemaining/, `${t.name} ${t.all.slice(m.index - 40, m.index + 20)}`);
  });
  assert.match(block(codeOf(readRepo('apple-shared/Logic/TabirateDisplay.swift')), 'nextTime'), /showsRemaining: isToday && !event\.allDay/);
});

test('次の予定：今日でない予定は日付だけ（質問票 73-8 A）。古い版のデータに時刻の文が残っていても、画面は読まない', () => {
  const rule = block(codeOf(readRepo('apple-shared/Logic/TabirateDisplay.swift')), 'nextTime');
  assert.match(rule, /timeText: isToday \? event\.timeText : nil/);
  assert.match(rule, /let isToday = today != nil && /);
  const strings = codeOf(readRepo('apple-shared/Kit/TabirateStrings.swift'));
  assert.match(strings, /func time\(of next: TabirateNextTime\) -> String\? \{\s*guard let text = next\.timeText else \{ return nil \}/);
  // 予定の `timeText` をじかに読んでよいのは、日ごとに並べる Watch の予定のページと詳細だけ
  each((t) => {
    for (const [file, code] of Object.entries(t.code)) {
      if (file !== 'WatchEventsPage.swift') assert.doesNotMatch(code, /\b(?:event|next|\$0|first)\??\.timeText/, `${t.name}/${file}`);
      // 「次の予定」を引くファイルは、時刻を必ず `nextTime` から取る
      if (code.includes('TabirateDisplay.nextEvent(')) assert.match(code, /TabirateDisplay\.nextTime\(/, `${t.name}/${file}`);
      for (const m of code.matchAll(/style: \.relative|timerInterval:/g)) assert.match(code.slice(Math.max(0, m.index - 420), m.index), /\bif (?:let \w+ = entry\.nextTime, )?\w+\.showsRemaining \{/, `${t.name}/${file}`);
    }
  });
});

test('チェック：押した時に射影を読み直し、中身を出せて対象が在る時だけ、記録を 1 つ書く。元のデータには触らない', () => {
  const record = block(widgets.code['WidgetIntents.swift'], 'record');
  const order = ['WidgetStore.open()', 'TabirateReader.read(', 'TabirateDisplay.visible(read, now: now)', 'TabirateOps.canAccept(', 'TabirateOps.make(', 'store.writeOp(op)'].map((s) => record.indexOf(s));
  assert.ok(order.every((n, i) => n > (order[i - 1] ?? -1)), String(order));
  assert.match(widgets.code['WidgetIntents.swift'], /isDiscoverable = false/);
  assert.doesNotMatch(widgets.all, /store\.write\(/);
});

test('timeline：entry ごとに出してよいかを決める・中身を出せない時は作り直しを頼まない・本体が一瞬無い時は待って読み直す', () => {
  const data = widgets.code['WidgetData.swift'];
  assert.match(data, /TabirateDisplay\.visible\(read, now: date\)/);
  assert.match(data, /dates\.map \{ configure\(entry\(at: \$0\)\) \}/);
  assert.match(data, /for _ in 0\.\.<retries where data == nil/);
});

// ─── Watch ───────────────────────────────────────────────────────────────────

const watch = TARGETS.watch;

test('Watch：5 ページの順・操作は 4 種類だけ・詳細は見るだけ', () => {
  const root = watch.code['WatchRootView.swift'];
  assert.deepEqual([...root.matchAll(/\.tag\(TabirateWatchPage\.(\w+)\)/g)].map((m) => m[1]), ['today', 'events', 'reminders', 'packing', 'shopping']);
  assert.match(root, /\.tabViewStyle\(\.verticalPage\)/);
  assert.deepEqual([...new Set([...watch.all.matchAll(/\.((?:un)?(?:check|complete)(?:ListItem|Reminder))\b/g)].map((m) => m[1]))].sort(), ['checkListItem', 'completeReminder', 'uncheckListItem', 'uncompleteReminder']);
  assert.equal(watch.all.match(/TabirateOps\.make\(/g).length, 1);
  assert.doesNotMatch(watch.all, /TextField|\.onDelete|swipeActions|\.sheet\(/);
  assert.doesNotMatch(watch.code['WatchEventsPage.swift'], /toggle/);
});

test('Watch：受けた控えの順番（版 → 保存 → ack → 文字盤 → 送り直し）。出せない控えは外枠だけを保存する', () => {
  const receive = block(watch.code['WatchModel.swift'], 'receive');
  const order = ['TabirateReader.read(', 'TabirateDisplay.visible(incoming, now: now) != nil', 'store(data)', 'TabirateNotice.emptyContext(incoming)', 'outbox.receive(incoming)', 'saveOutbox()', 'publishComplication(', 'resend()'].map((s) => receive.indexOf(s));
  assert.ok(order.every((n, i) => n > (order[i - 1] ?? -1)), String(order));
  assert.match(receive, /case \.missing, \.tooLarge, \.broken:\s*return/);
  assert.match(receive, /case \.newerVersion:\s*files\?\.remove\(TabirateFiles\.watchContext\)/);
  // 書けない時は、前の控えを残さない
  assert.match(block(watch.code['WatchModel.swift'], 'store'), /!= true \{ files\?\.remove\(TabirateFiles\.watchContext\) \}/);
});

test('Watch：操作は、保存してから送る。送れない物は、次に送り直す', () => {
  const record = block(watch.code['WatchModel.swift'], 'record');
  const order = ['content(at: now)', 'TabirateOps.canAccept(', 'outbox.add(', 'saveOutbox()', 'send(outbox.takeUnsent())'].map((s) => record.indexOf(s));
  assert.ok(order.every((n, i) => n > (order[i - 1] ?? -1)), String(order));
  assert.match(block(watch.code['WatchModel.swift'], 'send'), /for opId in link\.send\(ops\) \{ outbox\.markFailed\(opId\) \}/);
  assert.match(block(watch.code['WatchModel.swift'], 'resend'), /takeResend\(outstanding: link\.outstanding\)/);
  assert.match(watch.code['WatchModel.swift'], /case \.sendFailed\(let opId\):\s*outbox\.markFailed\(opId\)\s*saveOutbox\(\)/);
});

test('Watch：期限が切れた控えの中身を、起動・前面で消す。操作は残す', () => {
  const model = watch.code['WatchModel.swift'];
  const drop = block(model, 'dropExpired');
  assert.match(drop, /TabirateNotice\.expiredContext\(read, now: now\)/);
  assert.doesNotMatch(drop, /outbox/);
  assert.match(block(model, 'resume'), /dropExpired\(/);
  assert.match(model.match(/\n {4}init\(\) \{[\s\S]*?\n {4}\}/)[0], /dropExpired\(/);
});

test('Watch と iPhone：受け渡しの鍵が同じ（控え `context`・操作 `op`）', () => {
  const link = readRepo('targets/watch/WatchLink.swift');
  const phone = readRepo('modules/apple-companion/tabirate-apple-companion/ios/AppleCompanionSession.swift');
  for (const key of ['context', 'op']) {
    assert.match(link, new RegExp(`static let \\w+Key = "${key}"`), key);
    assert.match(phone, new RegExp(`"${key}"`), key);
  }
});

test('Watch：接続は、アプリが起動した時に始まる（受け手を入れてから activate）。控えのファイルは、最初のロック解除まで読めない', () => {
  const start = block(watch.code['WatchLink.swift'], 'start');
  const order = ['WCSession.isSupported()', 'self.handler = handler', 'WCSession.default.delegate = self', 'WCSession.default.activate()'].map((s) => start.indexOf(s));
  assert.ok(order.every((n, i) => n > (order[i - 1] ?? -1)), String(order));
  assert.match(watch.code['WatchModel.swift'].match(/\n {4}init\(\) \{[\s\S]*?\n {4}\}/)[0], /^ {8}link\.start \{ \[weak self\] event in self\?\.handle\(event\) \}$/m);
  assert.match(watch.code['WatchApp.swift'], /@StateObject private var model = WatchModel\(\)/);
  assert.match(block(watch.code['WatchFiles.swift'], 'write'), /options: \[\.atomic, \.completeFileProtectionUntilFirstUserAuthentication\]/);
  assert.match(watch.code['WatchFiles.swift'], /isExcludedFromBackup = true/);
});

test('Watch：今日は、着けている場所（端末）の日付（Human 決定 23）', () => {
  assert.match(watch.code['WatchTodayPage.swift'], /TabirateDisplay\.todayReminders\(content, zone: \.current\)/);
  assert.match(watch.code['WatchEventsPage.swift'], /TabirateTime\.localDate\(content\.now, in: \.current\)/);
});

test('文字盤の要約：メモ・場所・持ち物と買い物の一覧・リマインダーの題名を渡さない', () => {
  const body = block(codeOf(readRepo('apple-shared/Logic/TabirateProjection.swift')), 'complication');
  for (const part of ['copy.packing = []', 'copy.shopping = []', 'copy.days = []', 'copy.trip = nil', 'copy.ack = []', 'placeName: nil', 'reminderIds: []']) assert.ok(body.includes(part), part);
  const raw = readRepo('apple-shared/Logic/TabirateProjection.swift');
  assert.match(raw, /memo: "", reminderIds/);
  assert.match(raw, /TabirateReminder\(id: \$0\.id, title: "",/);
  assert.match(block(watch.code['WatchModel.swift'], 'publishComplication'), /\.complication\(\) \?\? TabirateNotice\.emptyContext\(read\)/);
});

test('作り直し：ファイルが読めない時（端末の再起動の直後など）だけ、時間を置いて読み直す。期限切れ・未契約・新しい版は頼まない', () => {
  const display = codeOf(readRepo('apple-shared/Logic/TabirateDisplay.swift'));
  assert.match(display, /static let missingRetry: TimeInterval = 1800/);
  for (const [t, file, guard] of [
    ['widgets', 'WidgetData.swift', /guard entries\.first\?\.content != nil, let last = dates\.last else \{/],
    ['watch-widgets', 'FaceData.swift', /guard let reload else \{/],
  ]) {
    const code = TARGETS[t].code[file];
    const at = code.search(guard);
    assert.ok(at > 0, file);
    const rest = code.slice(at, code.indexOf('}', at));
    assert.match(rest, /let unread = TabirateDisplay\.state\(read, now: now\) == \.noSnapshot\s+return Timeline\(entries: entries, policy: unread \? \.after\(now\.addingTimeInterval\(TabirateDisplay\.missingRetry\)\) : \.never\)/, file);
  }
});

// ─── 文字盤 ──────────────────────────────────────────────────────────────────

const faces = TARGETS['watch-widgets'];

test('文字盤：4 つの形と行き先・要約だけを読む・題名は大きい枠の次の予定 1 件だけ（Human 決定 26）', () => {
  const code = faces.code['FaceWidgets.swift'];
  assert.deepEqual([...code.matchAll(/supportedFamilies\(\[([^\]]*)\]\)/g)].flatMap((m) => m[1].split(',').map((x) => x.trim())), ['.accessoryCircular', '.accessoryRectangular', '.accessoryInline', '.accessoryCorner']);
  assert.match(faces.all, /TabirateFiles\.complication/);
  assert.doesNotMatch(faces.all, /TabirateFiles\.(?:watchContext|watchOutbox|widgetSnapshot)|writeOp|\.write\(/);
  assert.equal(faces.all.match(/nextTitle/g).length, 2); // 作る所と、大きい枠
  assert.match(code, /if let title = entry\.nextTitle \{\s*Text\(title\)[^\n]*\.privacySensitive\(\)/);
  for (const name of ['line', 'reminder', 'count', 'value']) assert.doesNotMatch(block(code, name), /title|Title/, name);
  for (const name of ['nextTime', 'openReminders', 'nextReminder']) assert.doesNotMatch(block(faces.code['FaceData.swift'], name), /\.title/, name);
});

test('文字盤：設定の選択肢は全部 `recommendations` に出る（Watch に設定の画面が無い）・出せない時は作り直しを頼まない', () => {
  assert.equal(faces.code['FaceWidgets.swift'].match(/Choice\.allCases\.map/g).length, 2);
  assert.match(faces.code['FaceIntents.swift'], /func recommendations\(\) -> \[AppIntentRecommendation<Configuration>\] \{\s*options\.map/);
  assert.match(faces.code['FaceData.swift'], /TabirateDisplay\.visible\(read, now: date\)/);
});
