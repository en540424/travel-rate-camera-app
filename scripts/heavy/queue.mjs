// 待ちの列：条件（空き 3GB 以上・ほかの画面なしブラウザ 0 個）がそろった時だけ、上から 1 本ずつ流す。
// 75（始めない・止めた）と 74（ロック）は 30 秒待って同じ物をやり直す。PAUSE ファイルが在る間は始めない。変異で跡が残った時は止まる
//   node queue.mjs <jobs.json> [--wait-min 90]   job: { name, cwd, log, cmd } か { name, mut: '<道具>:<範囲>', cwd }
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
const jobs = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const w = process.argv.indexOf('--wait-min');
const end = Date.now() + (w > 0 ? Number(process.argv[w + 1]) : 90) * 60000;
const DIR = new URL('.', import.meta.url).pathname.slice(1);
const at = () => new Date().toTimeString().slice(0, 5);
const node = (...a) => spawnSync(process.execPath, a, { encoding: 'utf8', windowsHide: true, maxBuffer: 64e6 });
let waiting = false;
for (const [i, j] of jobs.entries()) {
  for (;;) {
    if (Date.now() > end) { console.log(`${at()} 時間切れ。残りの先頭：${j.name}（${jobs.length - i} 本）`); process.exit(75); }
    let r = { status: 75, stdout: 'PAUSE' };
    if (!fs.existsSync(`${DIR}PAUSE`)) {
      const probe = node(`${DIR}gated.mjs`, '--log', `${DIR}probe.log`, '--', 'node -v');
      r = probe.status !== 0 ? probe : j.mut ? node(`${DIR}mutation-queue.mjs`, j.cwd, j.mut) : node(`${DIR}gated.mjs`, '--cwd', j.cwd, '--log', j.log, '--', j.cmd);
    }
    if (r.status !== 75 && r.status !== 74) {
      waiting = false;
      const line = r.stdout.trim().split('\n').at(j.mut ? 0 : -1);
      console.log(`${at()} ${j.name}: ${line}`);
      if (j.mut && r.status === 3) process.exit(3);
      break;
    }
    const line = r.stdout.trim().split('\n').at(-1);
    if (!waiting || /止めた/.test(line)) console.log(`${at()} ${j.name} 待ち: ${line}`);
    waiting = true;
    await new Promise((ok) => setTimeout(ok, 30000));
  }
}
console.log(`${at()} 列は終わり`);
