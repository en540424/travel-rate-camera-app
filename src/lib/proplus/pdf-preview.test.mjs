/**
 * PP-07：PDF をアプリの中で見る（Quick Look）。判断（`previewAttachmentPdf`）・部品の有無（`pdf-preview-bridge.ts`）・自作の部品（`modules/pdf-preview`）の作り。
 * **見ないもの：Swift のコンパイル・実機の動き**（この PC に道具が無い）。画面を通した動きは `components/attachments-file-render.test.mjs`。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

import { load } from '../../../tools/test-helpers/mini-render.mjs';

register('./ts-resolve-hook.mjs', import.meta.url);
const F = await import('./attachments-file-core.ts');

const ORIGINAL = 'file:///doc/proplus/attachments/a1.pdf';
const TARGET = { id: 'a1', relPath: 'attachments/a1.pdf', title: '搭乗券', fallbackName: 'PDF' };
const COPY = `file:///cache/AttachmentShare/a1/${encodeURIComponent('搭乗券.pdf')}`;

function deps(over = {}) {
  const calls = [];
  const d = {
    exists: async (uri) => (calls.push(['exists', uri]), true),
    cacheRoot: async () => 'file:///cache/',
    remove: async (uri) => { calls.push(['remove', uri]); },
    makeDirectory: async (uri) => { calls.push(['mkdir', uri]); },
    copy: async (from, to) => { calls.push(['copy', from, to]); },
    preview: async (uri, title) => { calls.push(['preview', uri, title]); },
    ...over,
  };
  return { d, calls };
}

test('見る：在るかを確かめる → その添付の写しを作り直す → 題名と一緒に写しを出す', async () => {
  const { d, calls } = deps();
  equal(await F.previewAttachmentPdf(d, ORIGINAL, TARGET), 'previewed');
  deepEqual(calls, [
    ['exists', ORIGINAL],
    ['remove', 'file:///cache/AttachmentShare/a1'],
    ['mkdir', 'file:///cache/AttachmentShare/a1'],
    ['copy', ORIGINAL, COPY],
    ['preview', COPY, '搭乗券'],
  ]);
});

test('見る：ファイルが無ければ missing で、写しも窓も作らない', async () => {
  const { d, calls } = deps({ exists: async () => false });
  equal(await F.previewAttachmentPdf(d, ORIGINAL, TARGET), 'missing');
  deepEqual(calls, []);
});

test('見る：確かめる・出すの失敗は failed（投げない）', async () => {
  for (const key of ['exists', 'preview']) {
    const { d } = deps({ [key]: async () => { throw new Error('x'); } });
    equal(await F.previewAttachmentPdf(d, ORIGINAL, TARGET), 'failed', key);
  }
});

test('見る：写しを作れない時は、元の場所で出す（共有と同じ）。書きかけは残さない', async () => {
  const { d, calls } = deps({ copy: async () => { throw new Error('full'); } });
  equal(await F.previewAttachmentPdf(d, ORIGINAL, TARGET), 'previewed');
  deepEqual(calls.slice(-2), [['remove', 'file:///cache/AttachmentShare/a1'], ['preview', ORIGINAL, '搭乗券']]);
});

async function bridgeOf(os, native) {
  return (await load('lib/proplus/pdf-preview-bridge.ts', {
    'react-native': { Platform: { OS: os } },
    '../../../modules/pdf-preview': { __esModule: true, default: native },
  })).pdfPreviewBridge();
}

test('部品の有無：iOS で部品が在る時だけ返す。渡すのは URI と題名', async () => {
  const calls = [];
  const native = { preview: async (...a) => { calls.push(a); } };
  equal(await bridgeOf('ios', null), null);
  equal(await bridgeOf('android', native), null);
  equal(await bridgeOf('web', native), null);
  const preview = await bridgeOf('ios', native);
  await preview('file:///a.pdf', '題');
  deepEqual(calls, [['file:///a.pdf', '題']]);
});

const HOME = new URL('../../../modules/pdf-preview/', import.meta.url);
const read = (p) => readFileSync(new URL(p, HOME), 'utf8').replace(/\r\n/g, '\n');
const swift = () => read('ios/TabiratePdfPreviewModule.swift').replace(/\/\/.*$/gm, '');

test('部品の置き方：Apple だけ・下限 iOS 16.4・QuickLook と UIKit・部品の無い Build では null', () => {
  deepEqual(JSON.parse(read('expo-module.config.json')), { platforms: ['apple'], apple: { modules: ['TabiratePdfPreviewModule'] } });
  const pod = read('ios/TabiratePdfPreview.podspec');
  ok(pod.includes("s.name           = 'TabiratePdfPreview'"));
  ok(/:ios => '16\.4'/.test(pod) && !pod.includes(':tvos'), 'tvOS に QuickLook は無い');
  ok(pod.includes("s.frameworks = 'QuickLook', 'UIKit'"));
  ok(read('src/TabiratePdfPreviewModule.ts').includes("requireOptionalNativeModule<TabiratePdfPreviewNativeModule>('TabiratePdfPreview')"));
  ok(existsSync(new URL('README.md', HOME)));
});

test('Swift の class 名は、config の modules の名前と同じ', () => {
  const [name] = JSON.parse(read('expo-module.config.json')).apple.modules;
  ok(new RegExp(`public class ${name}: Module \\{`).test(swift()), name);
});

test('Swift：読めるファイルだけ・見せられる物だけ・全画面・出し終わってから返す・編集しない・ログを出さない', () => {
  const s = swift();
  for (const part of [
    'Name("TabiratePdfPreview")',
    'AsyncFunction("preview")',
    '.runOnQueue(.main)',
    'url.isFileURL, FileSystemUtilities.isReadableFile(',
    'guard QLPreviewController.canPreview(item) else',
    'currentViewController()',
    'controller.modalPresentationStyle = .fullScreen',
    'host.present(controller, animated: true) {\n',
    'controller.dataSource = controller',
    'controller.delegate = controller',
    'controller.item = item',
    // PDF の中のリンクは https だけ開く（書かないと既定は全部開く）
    'shouldOpen url: URL, for item: QLPreviewItem) -> Bool {\n    return url.scheme?.lowercased() == "https"\n  }',
    '-> QLPreviewItemEditingMode {\n    return .disabled\n  }',
  ]) ok(s.includes(part), part);
  // 出せない所（すでに出ている・出し入れの途中・画面に無い）は断る：completion が呼ばれず、約束が返らない道を作らない
  for (const guard of ['!(host is TabiratePdfPreviewController)', 'host.presentedViewController == nil', '!host.isBeingPresented', '!host.isBeingDismissed', 'host.viewIfLoaded?.window != nil']) {
    ok(s.includes(guard), guard);
  }
  // 断る所（guard の else）は全部 throw で始まる。return にすると約束が返らない
  deepEqual([...s.matchAll(/\belse\s*\{\s*(\w+)/g)].map((m) => m[1]), ['throw', 'throw', 'throw', 'throw']);
  // 返すのは 1 か所（present の completion の中）だけ
  equal(s.match(/promise\.resolve/g).length, 1);
  ok(/host\.present\(controller, animated: true\) \{\s*promise\.resolve\(nil\)\s*\}/.test(s));
  ok(!/\b(print|NSLog|os_log|debugPrint)\s*\(|\bLogger\b|\blog\./.test(s), 'ログを出さない');
  ok(!/WKWebView|PDFView|UIActivityViewController|URLSession/.test(s));
});
