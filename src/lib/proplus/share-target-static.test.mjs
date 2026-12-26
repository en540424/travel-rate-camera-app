/**
 * PP-09-C の C2：共有拡張の下書き（`targets/share/`・印 TABIRATE_SHARE_EXTENSION が在る Build だけに入る。今はどの profile にも印が無い）の静的な試験。
 * 見るのは：Swift と受け箱の側の値の一致・使ってはいけない道具が無い・Swift が書く形を本物の受け箱の core が読める・設定の値・13 言語の文字・
 * 今の Build に入っていない事。**Swift のコンパイルと実機の動きは見ない**（JSON の見本は JS で作った模型で、Swift の出力ではない）。
 */
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire, register } from 'node:module';
import { test } from 'node:test';

register('./ts-resolve-hook.mjs', import.meta.url);
const Core = await import('./share-inbox-core.ts');
const { APPLE_COMPANION_NATIVE } = await import('../../config/apple-companion.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { APP_LANGUAGES } = await import('../../i18n/i18n-core.ts');
const { buildShareStrings, LOCALIZABLE_KEYS } = await import('../../../scripts/apple/gen-share-strings.mjs');

const ROOT = new URL('../../../', import.meta.url);
const read = (path) => readFileSync(new URL(path, ROOT), 'utf8').replace(/\r\n/g, '\n');
const swift = read('targets/share/ShareViewController.swift');
/** 注釈を除いた Swift（注釈にある語で合否が変わらないように） */
const code = swift.split('\n').map((l) => l.replace(/(^|\s)\/\/.*$/, '')).join('\n');
const constant = (name) => code.match(new RegExp(`static let ${name} = (.+)`))?.[1].trim();
const config = createRequire(import.meta.url)('../../../targets/share/expo-target.config.js');
const GROUPS = 'com.apple.security.application-groups';

test('受け箱の側と Swift の値が同じ：置き場の名前・4,096・形の版・20 件', () => {
  assert.equal(constant('inboxDirectory'), JSON.stringify(Core.SHARE_INBOX_DIR));
  assert.equal(Number(constant('maxBytes')), Core.SHARE_INBOX_MAX_BYTES);
  assert.equal(constant('formatVersion'), '1');
  assert.equal(constant('maxItems'), '20'); // 設計 §6-3 の値（core に定数は無い）
});

test('書き方：欄は v・url・text・at／名前は UUID の .json／大きさと件数を確かめてから atomic で書く／古い物を消さない', () => {
  const item = code.match(/let item: \[String: Any\] = \[\n([\s\S]*?)\n {8}\]/)[1];
  assert.deepEqual([...item.matchAll(/^\s*"(\w+)":/gm)].map((m) => m[1]), ['v', 'url', 'text', 'at']);
  assert.match(code, /"\\\(UUID\(\)\.uuidString\)\.json"\), options: \.atomic\)/);
  assert.match(code, /Int64\(Date\(\)\.timeIntervalSince1970 \* 1000\)/);
  assert.match(code, /options: \[\.withoutEscapingSlashes\]/);
  const size = code.indexOf('guard data.count <= Self.maxBytes');
  const count = code.indexOf('.count < Self.maxItems else { return .full }');
  const write = code.indexOf('data.write(to:');
  assert.ok(size > 0 && count > size && write > count, '大きさ → 件数 → 書き込みの順');
  assert.match(code, /hasSuffix\("\.json"\)/);
  assert.doesNotMatch(code, /removeItem|trashItem|\.prefix\(|truncat/i);
});

test('URL が先で、url と text は片方だけ書く。UUID の名前は受け箱の側が受け取る', () => {
  assert.deepEqual([...code.matchAll(/save\(url: (\w+), text: (\w+)\)\s*[}\n]/g)].map((m) => [m[1], m[2]]), [['url', 'nil'], ['nil', 'text']]);
  assert.ok(code.indexOf('NSURL.self') < code.indexOf('NSString.self'));
  assert.match(code, /scheme == "http" \|\| scheme == "https"/);
});

test('閉じ方：completeRequest は 1 か所で 1 回だけ・時間切れと取り消しでも閉じる・決まった後は書かない', () => {
  assert.equal(code.split('completeRequest').length, 2);
  assert.match(code, /func finish\(\) \{\n\s*guard !closed else \{ return \}\n\s*closed = true\n\s*decided = true/);
  assert.match(code, /func save\([^)]*\) \{\n\s*guard !decided else \{ return \}/);
  assert.match(code, /Self\.timeout\) \{ \[weak self\] in self\?\.decide\(\.failed\) \}/);
  assert.match(code, /func viewDidDisappear[\s\S]{0,120}finish\(\)/);
  assert.match(code, /UIAccessibility\.post\(/);
});

test('Swift に通信・アプリを開く道具・共有の既製の画面・記録の出力・アプリのデータの読み取りが無い', () => {
  const banned = [
    /URLSession|URLRequest|NSURLConnection|import Network|NWConnection|WKWebView|LinkPresentation|LPMetadataProvider|contentsOf:/,
    /openURL|\.open\(|UIApplication|sharedApplication|NSSelectorFromString|perform\(/,
    /SLCompose|import Social/,
    /\bprint\(|debugPrint|\bdump\(|NSLog|os_log|Logger\(|import OSLog|import os\b/,
    /proplus|UserDefaults|sqlite/i,
  ];
  for (const re of banned) assert.doesNotMatch(code, re);
  assert.deepEqual([...code.matchAll(/^import (\w+)/gm)].map((m) => m[1]), ['UIKit', 'UniformTypeIdentifiers']);
});

// ─── 関数の単位で形を固定する ─────────────────────────────────────────────────────
// Swift は流せないので、状態を決める所は注釈と字下げを除いた形を丸ごと固定する。Swift を直した時は、差を読んでから下も直す

const shape = (s) => s.split('\n').map((l) => l.trim()).filter(Boolean).join('\n');
const PINNED = {
  head: String.raw`
import UIKit
import UniformTypeIdentifiers
class ShareViewController: UIViewController {
private static let inboxDirectory = "share-inbox"
private static let formatVersion = 1
private static let maxBytes = 4096
private static let maxItems = 20
private static let timeout: TimeInterval = 10
private enum Outcome: String {
case saved = "shareExt.saved"
case failed = "shareExt.failed"
case full = "shareExt.full"
}
private let label = UILabel()
private let receivedAt = Int64(Date().timeIntervalSince1970 * 1000)
private var started = false
private var decided = false
private var closed = false
`,
  viewDidLoad: String.raw`
override func viewDidLoad() {
super.viewDidLoad()
layoutMessage()
DispatchQueue.main.asyncAfter(deadline: .now() + Self.timeout) { [weak self] in self?.decide(.failed) }
}
`,
  viewDidAppear: String.raw`
override func viewDidAppear(_ animated: Bool) {
super.viewDidAppear(animated)
guard !started else { return }
started = true
let items = extensionContext?.inputItems as? [NSExtensionItem] ?? []
let providers = items.flatMap { $0.attachments ?? [] }
let texts = providers.filter { !$0.hasItemConformingToTypeIdentifier(UTType.url.identifier) }
let content = providers.isEmpty ? items.compactMap { Self.usable($0.attributedContentText?.string as NSString?) }.first : nil
loadFirst(providers[...], NSURL.self) { [weak self] url in
if let url {
self?.save(url: url, text: nil)
return
}
self?.loadFirst(texts[...], NSString.self) { loaded in
if let text = loaded ?? content { self?.save(url: nil, text: text) } else { self?.decide(.failed) }
}
}
}
`,
  viewDidDisappear: String.raw`
override func viewDidDisappear(_ animated: Bool) {
super.viewDidDisappear(animated)
finish()
}
`,
  accessibilityPerformEscape: String.raw`
override func accessibilityPerformEscape() -> Bool {
finish()
return true
}
`,
  loadFirst: String.raw`
private func loadFirst(_ providers: ArraySlice<NSItemProvider>, _ type: NSItemProviderReading.Type, _ done: @escaping (String?) -> Void) {
guard let provider = providers.first else { return done(nil) }
let next = { [weak self] () -> Void in self?.loadFirst(providers.dropFirst(), type, done) }
guard provider.canLoadObject(ofClass: type) else { return next() }
_ = provider.loadObject(ofClass: type) { object, _ in
DispatchQueue.main.async {
if let value = Self.usable(object) { done(value) } else { next() }
}
}
}
`,
  usable: String.raw`
private static func usable(_ object: NSItemProviderReading?) -> String? {
if let url = object as? NSURL {
guard let scheme = url.scheme?.lowercased(), scheme == "http" || scheme == "https" else { return nil }
return url.absoluteString
}
guard let text = object as? String, !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return nil }
return text
}
`,
  save: String.raw`
private func save(url: String?, text: String?) {
guard !decided else { return }
decide(write(url: url, text: text))
}
`,
  write: String.raw`
private func write(url: String?, text: String?) -> Outcome {
guard let value = Bundle.main.object(forInfoDictionaryKey: "TabirateAppGroup") as? String, value.hasSuffix(".share"),
let root = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: String(value.dropLast(".share".count)))
else { return .failed }
let directory = root.appendingPathComponent(Self.inboxDirectory, isDirectory: true)
let item: [String: Any] = [
"v": Self.formatVersion,
"url": url.map { $0 as Any } ?? NSNull(),
"text": text.map { $0 as Any } ?? NSNull(),
"at": receivedAt,
]
do {
let data = try JSONSerialization.data(withJSONObject: item, options: [.withoutEscapingSlashes])
guard data.count <= Self.maxBytes else { return .failed }
try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
let names = try FileManager.default.contentsOfDirectory(atPath: directory.path)
guard names.filter({ $0.lowercased().hasSuffix(".json") }).count < Self.maxItems else { return .full }
try data.write(to: directory.appendingPathComponent("\(UUID().uuidString).json"), options: .atomic)
return .saved
} catch {
return .failed
}
}
`,
  decide: String.raw`
private func decide(_ outcome: Outcome) {
guard !decided, !closed else { return }
decided = true
label.text = NSLocalizedString(outcome.rawValue, comment: "")
UIAccessibility.post(notification: .screenChanged, argument: label)
let delay: TimeInterval = UIAccessibility.isVoiceOverRunning ? 8 : (outcome == .saved ? 2.5 : 4)
DispatchQueue.main.asyncAfter(deadline: .now() + delay) { [weak self] in self?.finish() }
}
`,
  finish: String.raw`
private func finish() {
guard !closed else { return }
closed = true
decided = true
extensionContext?.completeRequest(returningItems: nil, completionHandler: nil)
}
`,
  layoutMessage: String.raw`
private func layoutMessage() {
view.backgroundColor = .systemBackground
label.textColor = .label
label.font = .preferredFont(forTextStyle: .body)
label.adjustsFontForContentSizeCategory = true
label.textAlignment = .center
label.numberOfLines = 0
let scroll = UIScrollView()
scroll.translatesAutoresizingMaskIntoConstraints = false
label.translatesAutoresizingMaskIntoConstraints = false
view.addSubview(scroll)
scroll.addSubview(label)
NSLayoutConstraint.activate([
scroll.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
scroll.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor),
scroll.leadingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.leadingAnchor),
scroll.trailingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.trailingAnchor),
label.topAnchor.constraint(equalTo: scroll.contentLayoutGuide.topAnchor, constant: 32),
label.bottomAnchor.constraint(equalTo: scroll.contentLayoutGuide.bottomAnchor, constant: -32),
label.leadingAnchor.constraint(equalTo: scroll.frameLayoutGuide.leadingAnchor, constant: 24),
label.trailingAnchor.constraint(equalTo: scroll.frameLayoutGuide.trailingAnchor, constant: -24),
scroll.contentLayoutGuide.widthAnchor.constraint(equalTo: scroll.frameLayoutGuide.widthAnchor),
])
}
}
`,
};

/** 関数の宣言の行で区切る（head は最初の関数より前） */
function swiftParts() {
  const out = [['head', []]];
  for (const line of shape(code).split('\n')) {
    const name = line.match(/^(?:override |private |private static )?func (\w+)/)?.[1];
    if (name) out.push([name, []]);
    out.at(-1)[1].push(line);
  }
  return out.map(([name, lines]) => [name, lines.join('\n')]);
}

test('形の固定：関数の顔ぶれと並びが同じ', () => {
  assert.deepEqual(swiftParts().map(([name]) => name), Object.keys(PINNED));
});

for (const [name, actual] of swiftParts()) {
  test(`形の固定：${name}`, () => assert.equal(actual, shape(PINNED[name] ?? '')));
}

// ─── Swift が書く形の見本（模型）を本物の core に読ませる ─────────────────────────

const NAME = '1B4E28BA-2FA1-11D2-883F-0016D3CCA427.json'; // uuidString は大文字
const AT = Date.UTC(2026, 11, 24, 3, 0, 0);
const sample = (url, text) => JSON.stringify({ v: 1, url, text, at: AT });
const items = (raw, n = NAME) => Core.inboxItems([{ name: n, mtime: AT, body: { kind: 'read', raw } }], AT + 1000);

test('見本：url だけ・文だけ・改行と引用符と絵文字の文・斜線を逃がした形を受け取れる', () => {
  const url = 'https://maps.app.goo.gl/AbC123';
  const text = '寿司 "大" の店\n2 行目\t\\ 🍣👨‍👩‍👧';
  for (const [u, t] of [[url, null], [null, text]]) {
    const got = items(sample(u, t));
    assert.equal(got.length, 1);
    assert.deepEqual([got[0].url, got[0].text, got[0].order], [u, t, AT]);
  }
  assert.equal(items(sample(url, null).replaceAll('/', '\\/'))[0].url, url);
});

test('見本：4,096 バイトちょうどは受け取り、1 バイト超えは受け取らない', () => {
  const pad = Core.SHARE_INBOX_MAX_BYTES - Buffer.byteLength(sample(null, ''));
  const text = 'あ'.repeat(Math.floor(pad / 3)) + 'a'.repeat(pad % 3);
  assert.equal(Buffer.byteLength(sample(null, text)), Core.SHARE_INBOX_MAX_BYTES);
  assert.equal(items(sample(null, text)).length, 1);
  assert.equal(items(sample(null, `${text}a`)).length, 0);
});

// ─── 設定 ──────────────────────────────────────────────────────────────────────

const VARIANTS = { prod: 'com.estep.travelratecamera', 'dev-isolated': 'com.estep.travelratecamera.dev' };

test('expo-target.config.js：share・.share・下限 16.4・variant ごとの App Group。本体に App Group が無ければ止める', () => {
  for (const [variant, bundleIdentifier] of Object.entries(VARIANTS)) {
    const group = APPLE_COMPANION_NATIVE.appGroups[variant];
    const out = config({ ios: { bundleIdentifier, entitlements: { [GROUPS]: [group] } } });
    assert.deepEqual(out, {
      type: 'share', name: 'TabirateShare', displayName: DICTIONARIES.ja['app.name'], bundleIdentifier: '.share', deploymentTarget: '16.4',
      entitlements: { [GROUPS]: [group] },
    });
  }
  assert.throws(() => config({ ios: { bundleIdentifier: VARIANTS.prod } }));
  assert.throws(() => config({ ios: { bundleIdentifier: VARIANTS['dev-isolated'], entitlements: { [GROUPS]: [APPLE_COMPANION_NATIVE.appGroups.prod] } } }));
});

test('Info.plist：受ける種類は web の URL 1 つと文だけ・TRUEPREDICATE なし・クラス名・App Group の値', () => {
  const plist = read('targets/share/Info.plist').replace(/<!--[\s\S]*?-->/g, '').replace(/>\s+</g, '><');
  assert.ok(plist.includes('<key>NSExtensionActivationRule</key><dict><key>NSExtensionActivationDictionaryVersion</key><integer>2</integer><key>NSExtensionActivationSupportsText</key><true/><key>NSExtensionActivationSupportsWebURLWithMaxCount</key><integer>1</integer></dict>'));
  assert.doesNotMatch(plist, /TRUEPREDICATE|SupportsImage|SupportsFile|SupportsMovie|SupportsAttachments|WebPage|MainStoryboard/);
  assert.ok(plist.includes('<key>NSExtensionPointIdentifier</key><string>com.apple.share-services</string>'));
  assert.ok(plist.includes('<key>NSExtensionPrincipalClass</key><string>$(PRODUCT_MODULE_NAME).ShareViewController</string>'));
  assert.match(swift, /^class ShareViewController: UIViewController \{$/m);
  assert.ok(plist.includes('<key>TabirateAppGroup</key><string>group.$(PRODUCT_BUNDLE_IDENTIFIER)</string>'));
  assert.match(code, /forInfoDictionaryKey: "TabirateAppGroup"/);
  assert.doesNotMatch(code, /com\.estep|group\./);
  // Swift の決まり（末尾の .share を外す）で、受け箱を読む側の App Group になる
  assert.match(code, /value\.hasSuffix\("\.share"\)[\s\S]*value\.dropLast\("\.share"\.count\)/);
  for (const [variant, id] of Object.entries(VARIANTS)) {
    assert.equal(`group.${id}.share`.slice(0, -'.share'.length), APPLE_COMPANION_NATIVE.appGroups[variant]);
  }
});

// ─── 13 言語の文字 ─────────────────────────────────────────────────────────────

test('文字：生成し直しても差が無い・13 言語がそろい、余りのフォルダーが無い', () => {
  const built = buildShareStrings();
  assert.equal(Object.keys(built).length, APP_LANGUAGES.length * 2);
  for (const [file, text] of Object.entries(built)) {
    assert.ok(existsSync(new URL(file, ROOT)), file);
    assert.equal(read(file), text, `${file}：node scripts/apple/gen-share-strings.mjs で作り直す`);
  }
  const dirs = readdirSync(new URL('targets/share/', ROOT)).filter((n) => n.endsWith('.lproj'));
  assert.deepEqual(dirs.sort(), APP_LANGUAGES.map((l) => `${l}.lproj`).sort());
});

test('文字：Swift が引く鍵と生成する鍵が同じ・日本語は設計の文・どの言語も 14 日（期限と同じ）と Pro+', () => {
  assert.deepEqual([...code.matchAll(/= "(shareExt\.\w+)"/g)].map((m) => m[1]).sort(), Object.keys(LOCALIZABLE_KEYS).sort());
  const ja = (k) => DICTIONARIES.ja[LOCALIZABLE_KEYS[k]];
  assert.equal(ja('shareExt.saved'), '保存しました。アプリを開くと登録できます（Pro+ の機能です）');
  assert.equal(ja('shareExt.failed'), '保存できませんでした');
  assert.equal(ja('shareExt.full'), 'これ以上は保存できません。アプリを開いて追加するか、14 日後にアプリを開くと空きます');
  const days = String(Core.SHARE_INBOX_TTL_MS / 86_400_000);
  for (const lang of APP_LANGUAGES) {
    assert.ok(DICTIONARIES[lang]['shareInbox.ext.saved'].includes('Pro+'), lang);
    assert.ok(DICTIONARIES[lang]['shareInbox.ext.full'].includes(days), lang);
  }
});

test('拡張のフォルダーには、Build に入る物だけを置く（説明の文書を置くと拡張の中に入る）', () => {
  const names = readdirSync(new URL('targets/share/', ROOT)).filter((n) => !n.endsWith('.lproj'));
  assert.deepEqual(names.sort(), ['Info.plist', 'ShareViewController.swift', 'expo-target.config.js']);
});

// 有効にする日（13 言語の公開と同時：Human 決定 28）にこの試験は落ちる。その時は design/build-prep-2026-12.md の手順に合わせて書き直す。
// 印が在る時の設定は src/config/apple-targets-config.test.mjs が見る
test('今の Build に入っていない：印を持つ profile が無く、app.json にも書いていない', () => {
  assert.doesNotMatch(read('eas.json'), /TABIRATE_SHARE_EXTENSION/);
  assert.doesNotMatch(read('app.json'), /apple-targets|appExtensions|application-groups|TABIRATE_SHARE_EXTENSION/);
});
