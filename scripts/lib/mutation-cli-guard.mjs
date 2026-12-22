/**
 * 変異の台本（`scripts/*-mutation-check.mjs`）の共通の守り。台本は、動かすと作業フォルダーの本物のファイルを書き換える。
 * 2026-12-22、錨の照合のつもりで台本を読み込んだ時に本物の変異が流れた。それを止める：
 *  - `guardCli(import.meta.url)`：台本を直に `node scripts/○○-mutation-check.mjs` で動かした時だけ通す（どこからの import でも投げる＝変異は流れない）。
 *    知らないオプション（`--chek` など）は終了コード 64 で止める。**import の直後・変異より前に呼ぶ**
 *  - `pickTargets(list)`：番号の指定を読む。番号でない語（`check`・`C03`）・範囲の外は、「指定なし＝全部」や「0 件で合格」にせず、終了コード 64 で止める
 */
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

export function guardCli(selfUrl, { options = ['--check'] } = {}) {
  const started = process.argv[1] === undefined ? '' : pathToFileURL(fs.realpathSync(process.argv[1])).href;
  if (started.toLowerCase() !== selfUrl.toLowerCase()) throw new Error('変異の台本は import しない（読み込むだけで本物のファイルを書き換える）。直に node で動かす');
  const unknown = process.argv.slice(2).filter((a) => a.startsWith('-') && !options.includes(a));
  if (unknown.length > 0) refuse(`知らないオプション：${unknown.join(' ')}（使えるのは ${options.join('・')}）`);
}

/** 変異を流さずに止める */
export function refuse(message) {
  console.error(`${message}。変異は流していない`);
  process.exit(64);
}

/** [番号（1 から）, 変異] の並び。引数が無ければ全部 */
export function pickTargets(list) {
  const words = process.argv.slice(2);
  const bad = words.filter((w) => !/^\d+$/.test(w) || Number(w) < 1 || Number(w) > list.length);
  if (bad.length > 0) refuse(`当たる変異が無い指定：${bad.join(' ')}（番号は 1〜${list.length}）`);
  const picks = words.map(Number);
  return list.map((m, i) => [i + 1, m]).filter(([n]) => picks.length === 0 || picks.includes(n));
}
