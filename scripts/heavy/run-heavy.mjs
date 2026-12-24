// 重い検査を1本ずつ流す見張り（作業ログ 13 番目の区間の仕様の作り直し・2026-12-22）
//   node run-heavy.mjs --cwd <作業フォルダー> --log <出力> [--start-gb 3.0] [--stop-gb 1.0] [--wait-min 30] -- <コマンド...>
// ・ロック C:/Users/envie/trc-heavy.lock（mkdir）を取れなければ流さない（人が確かめる）
// ・空きの物理メモリが start-gb 以上になるまで待つ。wait-min で諦める（終了コード 75）
// ・流している間に stop-gb を切ったら、自分の子の木だけを止める（終了コード 76）。他の処理は止めない
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';

const argv = process.argv.slice(2);
const sep = argv.indexOf('--');
const opts = argv.slice(0, sep);
const cmd = argv.slice(sep + 1).join(' ');
const opt = (k, d) => { const i = opts.indexOf(k); return i >= 0 ? opts[i + 1] : d; };
const cwd = opt('--cwd', process.cwd());
const logFile = opt('--log');
const startGb = Number(opt('--start-gb', '3.0'));
const stopGb = Number(opt('--stop-gb', '1.0'));
const waitMin = Number(opt('--wait-min', '30'));
const LOCK = 'C:/Users/envie/trc-heavy.lock';
const freeGb = () => os.freemem() / 1024 ** 3;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (s) => console.log(`[run-heavy ${new Date().toISOString()}] ${s}`);

const deadline = Date.now() + waitMin * 60_000;
while (freeGb() < startGb) {
  if (Date.now() > deadline) { say(`空き ${freeGb().toFixed(2)}GB < ${startGb}GB のまま ${waitMin} 分。流さない`); process.exit(75); }
  await sleep(10_000);
}
try { fs.mkdirSync(LOCK); } catch { say(`ロックがある: ${fs.existsSync(path.join(LOCK, 'owner.json')) ? fs.readFileSync(path.join(LOCK, 'owner.json'), 'utf8') : '(中身なし)'}`); process.exit(74); }
fs.writeFileSync(path.join(LOCK, 'owner.json'), JSON.stringify({ pid: process.pid, cwd, cmd, at: new Date().toISOString() }));
const unlock = () => { try { fs.unlinkSync(path.join(LOCK, 'owner.json')); fs.rmdirSync(LOCK); } catch { /* 無ければ何もしない */ } };

const out = fs.openSync(logFile, 'w');
const t0 = Date.now();
let minFree = freeGb();
let low = 0;
let stopped = false;
say(`開始 空き ${minFree.toFixed(2)}GB: ${cmd}`);
const child = spawn(cmd, { cwd, shell: true, stdio: ['ignore', out, out], windowsHide: true });
const timer = setInterval(() => {
  const f = freeGb();
  minFree = Math.min(minFree, f);
  low = f < stopGb ? low + 1 : 0;
  if (low >= 2 && !stopped) {
    stopped = true;
    say(`空き ${f.toFixed(2)}GB < ${stopGb}GB。自分の子の木（pid ${child.pid}）だけを止める`);
    spawnSync('taskkill', ['/T', '/F', '/PID', String(child.pid)], { windowsHide: true });
  }
}, 2_000);
child.on('close', (code) => {
  clearInterval(timer);
  fs.closeSync(out);
  unlock();
  say(`${stopped ? 'メモリ不足で中断' : `終了コード ${code}`} ${((Date.now() - t0) / 60_000).toFixed(1)} 分・最小の空き ${minFree.toFixed(2)}GB・出力 ${logFile}`);
  process.exit(stopped ? 76 : code ?? 1);
});
