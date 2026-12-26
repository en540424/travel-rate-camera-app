/**
 * AW-05：橋渡しの部品（`modules/apple-companion/`）と JS の側（AW-04）の約束が合う事の静的な試験。**Swift のコンパイルと動きは見ない**。
 * 名前が 1 文字でも違うと、JS は「部品が無い」と見て黙って何もしないので、ここで固定する。
 */
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

import { FORBIDDEN, codeOf, declaredTypes, readRepo, swiftFiles, unbalanced } from './apple-swift-lint.mjs';

register('./ts-resolve-hook.mjs', import.meta.url);
const { APPLE_COMPANION_NATIVE } = await import('../../config/apple-companion.ts');

const DIR = 'modules/apple-companion/tabirate-apple-companion';
const own = Object.fromEntries(swiftFiles(`${DIR}/ios`).filter((f) => !f.includes('/Shared/')).map((f) => [f.split('/').pop(), readRepo(f)]));
const module = own['AppleCompanionModule.swift'];
const session = own['AppleCompanionSession.swift'];
const bridge = readRepo('src/lib/proplus/widget-bridge-runtime.ts');
const store = readRepo('apple-shared/Kit/TabirateStore.swift');

test('名前：module・イベント・関数・class が、JS と設定ファイルと同じ', () => {
  assert.equal(module.match(/Name\("(\w+)"\)/)[1], APPLE_COMPANION_NATIVE.moduleName);
  assert.equal(module.match(/Events\("(\w+)"\)/)[1], APPLE_COMPANION_NATIVE.opsEvent);
  assert.equal(module.match(/sendEvent\("(\w+)"/)[1], APPLE_COMPANION_NATIVE.opsEvent);
  const names = [...module.matchAll(/^ {4}(?:Async)?Function\("(\w+)"\)/gm)].map((m) => m[1]).sort();
  assert.deepEqual(names, ['reloadWidgets', 'updateWatchContext']);
  const type = bridge.match(/export type AppleCompanionNative = \{([\s\S]*?)\n\};/)[1];
  for (const name of names) assert.match(type, new RegExp(`\\b${name}\\?`), name);
  assert.match(module, /AsyncFunction\("updateWatchContext"\) \{ \(json: String\) -> String in/);
  assert.match(module, /Function\("reloadWidgets"\) \{ \(kinds: \[String\]\?\) in/);
  const config = JSON.parse(readRepo(`${DIR}/expo-module.config.json`));
  const types = new Set(Object.values(own).flatMap((t) => [...declaredTypes(codeOf(t))]));
  for (const name of [...config.apple.modules, ...config.apple.appDelegateSubscribers]) assert.ok(types.has(name), name);
  const podspec = readRepo(`${DIR}/ios/TabirateAppleCompanion.podspec`);
  assert.match(podspec, /s\.name\s+= 'TabirateAppleCompanion'/);
  assert.match(podspec, /:ios => '16\.4'/);
});

test('Watch への送り：投げない・直列の queue・`sent` は本当に渡せた時だけ・印の無い Build では何も始めない', () => {
  assert.match(module, /\.runOnQueue\(AppleCompanionSession\.queue\)/);
  assert.doesNotMatch(session.match(/static let queue = .*/)[0], /concurrent/);
  assert.doesNotMatch(codeOf(session + module), /\bthrows\b|\bthrow\b/);
  const deliver = session.slice(session.indexOf('private func deliver()'), session.indexOf('private func deliverIfNeeded'));
  const order = ['guard let session, let latest', '== .activated', 'isPaired', 'isWatchAppInstalled', 'try session.updateApplicationContext', 'return "sent"', 'return "failed"'].map((s) => deliver.indexOf(s));
  assert.ok(order.every((n, i) => n > (order[i - 1] ?? -1)), String(order));
  assert.equal(session.split('return "sent"').length, 2);
  assert.match(session, /guard session == nil, WCSession\.isSupported\(\), let found = TabirateStore\(suffix: ""\) else \{ return \}/);
  // JS は `sent` のほかを、全部「送れていない」と扱う
  assert.match(bridge, /status !== 'sent'\) forget\(\)/);
  // 控えは最後の 1 件だけを持つ（消した後に、古い中身を送り直さない）
  assert.match(session, /func send\(_ json: String\) -> String \{\n {4}latest = json\n {4}delivered = false/);
});

test('Watch からの操作：書けた時だけ JS へ知らせる・5 つの欄の形と名前の字を確かめてから書く・書きかけを見せない', () => {
  assert.match(session, /guard let store, \(try\? store\.writeOp\(op\)\) != nil else \{ return \}\n\s*onOps\?\(\)/);
  const write = store.slice(store.indexOf('func writeOp'), store.indexOf('static func isWritable'));
  const order = ['guard Self.isWritable(op)', 'opMaxBytes', 'fileExists(atPath: final.path)', 'data.write(to: temporary', 'moveItem(at: temporary, to: final)'].map((s) => write.indexOf(s));
  assert.ok(order.every((n, i) => n > (order[i - 1] ?? -1)), String(order));
  const pattern = new RegExp(store.match(/op\.at\.range\(of: "([^"]+)"/)[1]);
  assert.ok(pattern.test(new Date().toISOString()));
  for (const bad of ['../x', '2026/12/20', '', 'a'.repeat(60)]) assert.ok(!pattern.test(bad), bad);
});

test('Watch の側と同じ鍵：控えは context・操作は op', () => {
  assert.match(session, /contextKey = "context"/);
  assert.match(session, /opKey = "op"/);
});

test('括弧の対・通信とログと強制の解除が無い', () => {
  for (const [name, text] of [...Object.entries(own), ['TabirateStore.swift', store]]) {
    const code = codeOf(text);
    assert.deepEqual(unbalanced(code), [], name);
    assert.doesNotMatch(code, FORBIDDEN, name);
  }
});

test('調べる道具そのもの：壊れた物を見つける', () => {
  assert.deepEqual(unbalanced(codeOf('let a = "(" // (\nf("\\(g(1))")')), []);
  assert.equal(unbalanced('f((1)').length, 1);
  assert.equal(unbalanced('f(1]').length, 1);
  assert.throws(() => codeOf('let a = "x'));
  for (const bad of ['print("x")', 'a!', 'a!.b', 'try! x', 'URLSession.shared']) assert.match(codeOf(bad), FORBIDDEN, bad);
  for (const good of ['a != b', '!a', 'if !a.b { }']) assert.doesNotMatch(codeOf(good), FORBIDDEN, good);
});
