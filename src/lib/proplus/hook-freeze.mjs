/**
 * Pro+ の「結ぶだけの hook」の本文を固定する（独立検品の指摘 B）。
 *
 * 文字列の照合（`applyFlowHookViolations` の結線の検査）は、**同じ名前を別に定義し直す書き換え**を見られない
 * （`const setDeleting = () => {}` に作り直す・`setErrors` を常に空の包みにする・`clearErrors` を何もしない関数にする・`readAllTrips` を偽物にする、など。
 * 書き換え後も `setBusy, setErrors, setDeleting,` という文字は残り、型も通る）。そこで、hook の本文を**構文木から作り直した文**（コメント・空白・改行の違いは消える）の
 * トップレベルの文ごとに、期待値と**そのまま**比べる。本文（コメント・空白・改行を除く）が変われば止まる。
 *
 * **hook を直す時は、期待値（`hook-frozen-bodies.mjs`）も一緒に直す**（わざと止めている）。期待値の作り方：
 *   `node src/lib/proplus/hook-freeze.mjs`（全部の hook の期待値を `hook-frozen-bodies.mjs` の形で標準出力へ）。出力を見て、意図した変更だけであることを確かめてから貼り替える。
 *
 * 守れない範囲：固定するのは**列挙した hook のファイルの本文**だけ。①別のファイルへ処理を移して import で呼ぶ（import の文も本文なので、import を足せば止まる。
 * ただし**既にある import の先のファイルの中身**は、そのファイルを固定していなければ見ない）②型（`tsc`）・意味は見ない（期待値を直した人が意味を確かめる）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

/** ソースを、コメント・空白・改行を除いた「文ごとの1行の文字列」の並びにする（構文木を印字し直す。`removeComments`） */
export function normalizedStatements(source, fileName = 'hook.ts') {
  const text = source.replace(/\r\n/g, '\n');
  const sf = ts.createSourceFile(fileName, text, ts.ScriptTarget.ES2022, true, fileName.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const printer = ts.createPrinter({ removeComments: true, newLine: ts.NewLineKind.LineFeed });
  return sf.statements.map((s) => printer.printNode(ts.EmitHint.Unspecified, s, sf).replace(/\s+/g, ' ').trim());
}

/** 期待値と本文を比べる。違う文（番号と、期待・実際）の一覧を返す（空なら同じ） */
export function frozenBodyViolations(source, expected, fileName) {
  const actual = normalizedStatements(source, fileName);
  const out = [];
  const n = Math.max(actual.length, expected.length);
  for (let i = 0; i < n; i++) {
    if (actual[i] !== expected[i]) out.push({ index: i, expected: expected[i] ?? '(none)', actual: actual[i] ?? '(none)' });
  }
  return out;
}

/** 固定する hook・結ぶだけの部品のファイル（repo 相対）。足す時は `hook-frozen-bodies.mjs` にも期待値を足す */
export const FROZEN_HOOK_PATHS = [
  'src/hooks/use-apply-flow.ts',
  'src/hooks/use-trip-boot.ts',
  'src/hooks/use-active-trip-reader.native.ts',
  'src/hooks/use-active-trip-reader.ts',
  'src/components/proplus/proplus-trip-gate.tsx',
  // 添付（W-17）：画像の追加の流れ・URL を外のアプリで開く・画像の場所の組み直し
  'src/hooks/use-attachment-image-add.ts',
  'src/hooks/use-open-attachment-url.ts',
  'src/hooks/attachment-file-uri.ts',
  // 添付の PDF・ファイル（PP-07）：選んで追加する流れ・共有の窓で開く
  'src/hooks/use-attachment-document-add.ts',
  'src/hooks/use-open-attachment-file.ts',
  // 予定・場所の編集（単位3）：端末のカレンダー・Google への追加・現在地を取る流れ（判断は events-screen-core・places-screen-core の純粋関数）
  'src/hooks/use-event-calendar.ts',
  'src/hooks/use-place-location.ts',
  // H-X25 5-B：経路の引数 tripId で開いた旅行の行を読むだけの hook（native・Web。状態の決めは opened-trip-core.ts の純粋関数）
  'src/hooks/use-opened-trip.native.ts',
  'src/hooks/use-opened-trip.ts',
  // PP-09-B：地図のリンクを開く hook（判断は map-link-core・attachments-screen-core の純粋関数）
  'src/hooks/use-open-map-link.ts',
  // H-X50：入力がある時に戻る確認の hook（止める条件は import-screen-core の純粋関数）
  'src/hooks/use-discard-guard.ts',
];

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const lines = [];
  for (const p of FROZEN_HOOK_PATHS) {
    lines.push(`  ${JSON.stringify(p)}: [`);
    for (const s of normalizedStatements(fs.readFileSync(path.join(ROOT, p), 'utf8'), p)) lines.push(`    ${JSON.stringify(s)},`);
    lines.push('  ],');
  }
  console.log(`export const FROZEN_HOOK_BODIES = {\n${lines.join('\n')}\n};`);
}
