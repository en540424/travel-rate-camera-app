/**
 * GX-18 の変異テストの共通の走らせ方。変異（`find` を `replace` へ1か所だけ置き換えた版）を1つずつ実ファイルに当てて TESTS を流し、**落ちる**ことを確かめる
 * （落ちなければ、そのテストは守りを止めていない）。変異を入れたファイルは、成功・失敗・中断のどれでも元の中身へ戻し、戻した後に中身が同じかも確かめる。
 * `find` がファイルにちょうど1回ある変異だけを当てる（当たらない・複数当たる変異は失敗＝終了コード 3）。git は使わない。
 *   （引数なし）   全部    ／ 3 12   番号（1 から）を指定    ／ --check   `find` が各ちょうど1回あるかだけ確かめる（試験は走らせない・ファイルは書かない）
 * 結果は1件ごとに出す（途中で止まっても、済んだ分が記録に残る。続きは番号で流す）。
 * 終了コード：0＝全部の変異が落ちた／1＝生き残りあり／2＝変異を入れる前のテストが通らない／3＝変異が当たらない／64＝指定が読めない（流さない）。
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { pickTargets } from './mutation-cli-guard.mjs';

export function runMutations({ root, tests, mutants }) {
  const args = process.argv.slice(2);
  if (args.includes('--check')) {
    let bad = 0;
    mutants.forEach((m, i) => {
      const text = fs.readFileSync(path.join(root, m.file), 'utf8').replace(/\r\n/g, '\n');
      const count = text.split(m.find).length - 1;
      if (count === 1 && m.find !== m.replace) return;
      bad++;
      console.log(`BROKEN ${i + 1} ${m.id}：${count === 1 ? '置き換えが同じ' : `find が ${count} か所`}`);
    });
    console.log(`変異 ${mutants.length} 件の find を確認：壊れている ${bad} 件`);
    process.exit(bad === 0 ? 0 : 3);
  }
  const targets = pickTargets(mutants);
  const runTests = () => {
    const r = spawnSync(process.execPath, ['--test', ...tests], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 });
    // 起動できない・途中で消えた（メモリ不足など）・構文エラーは、試験が変異を見張った証拠にならない：「止まった」にしない
    if (r.status === null) throw new Error(`試験が終わらなかった（${r.error?.code ?? r.signal}）`);
    const invalid = r.status !== 0 && /SyntaxError/.test(r.stdout + r.stderr);
    const failedFiles = [...(r.stdout + r.stderr).matchAll(/^(?:test at |✖ )(src[\\/][^\s:]+\.test\.mjs)/gm)].map((m) => m[1].replace(/\\/g, '/'));
    return { ok: r.status === 0, invalid, failedFiles: [...new Set(failedFiles)] };
  };
  let survivors = 0;
  const base = runTests();
  if (!base.ok) {
    console.error('変異を入れる前のテストが通らない：', base.failedFiles.join(', '));
    process.exit(2);
  }
  for (const [n, m] of targets) {
    const file = path.join(root, m.file);
    const original = fs.readFileSync(file, 'utf8');
    const crlf = original.includes('\r\n');
    const find = crlf ? m.find.replace(/\n/g, '\r\n') : m.find;
    const replace = crlf ? m.replace.replace(/\n/g, '\r\n') : m.replace;
    const count = original.split(find).length - 1;
    if (count !== 1) {
      console.error(`変異「${m.id}」の find が ${count} か所（1か所でなければ当てられない）`);
      process.exit(3);
    }
    try {
      fs.writeFileSync(file, original.replace(find, () => replace));
      const r = runTests();
      if (r.ok || r.invalid) survivors++;
      console.log(`${r.invalid ? 'INVALID ' : r.ok ? '抜けた  ' : '止まった'}  ${n} ${m.id}${r.invalid ? '（変異を入れると構文エラー）' : r.ok ? '' : `  ← ${r.failedFiles.map((f) => path.basename(f)).join('・')}`}`);
    } finally {
      fs.writeFileSync(file, original);
      if (fs.readFileSync(file, 'utf8') !== original) throw new Error(`${m.file} を元へ戻せなかった`);
    }
  }
  console.log(`\n変異 ${targets.length} 件・生き残り ${survivors} 件`);
  process.exit(survivors === 0 ? 0 : 1);
}
