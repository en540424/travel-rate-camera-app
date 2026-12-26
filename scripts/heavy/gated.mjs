// 門つきの実行：空き 3GB 以上・ほかの画面なしブラウザ 0 個の時だけ始める。流している間は 10 秒ごとに測り、
// 始まった（自分の子でない画面なしブラウザが居る）・空きが stop-gb を切ったら、自分の子の木だけを止める（終了コード 75＝待ちへ戻す）
//   node gated.mjs --cwd <dir> --log <file> [--stop-gb 1.2] -- <コマンド>
import fs from 'node:fs';
import os from 'node:os';
import { execFile, spawn, spawnSync } from 'node:child_process';
const argv = process.argv.slice(2);
const sep = argv.indexOf('--');
const opt = (k, d) => { const i = argv.slice(0, sep).indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const cmd = argv.slice(sep + 1).join(' ');
const stopGb = Number(opt('--stop-gb', '1.2'));
const free = () => os.freemem() / 1024 ** 3;
const disk = () => { const s = fs.statfsSync('C:/'); return (s.bavail * s.bsize) / 1024 ** 3; }; // ページファイルが広がると減る
const say = (s) => console.log(`[gated ${new Date().toTimeString().slice(0, 8)}] ${s}`);
const PS = new URL('./procs.ps1', import.meta.url).pathname.slice(1);
const procs = () => new Promise((ok, ng) => execFile('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', PS], { windowsHide: true }, (e, out) => (e ? ng(new Error('一覧を読めない')) : ok(out.trim().split(/\r?\n/).map((l) => l.split(' ').map(Number)).map(([ProcessId, ParentProcessId, h]) => ({ ProcessId, ParentProcessId, headless: h === 1 }))))));
async function others(root) {
  const list = await procs();
  const mine = new Set(root ? [root] : []);
  for (let grew = true; grew;) { grew = false; for (const p of list) if (!mine.has(p.ProcessId) && mine.has(p.ParentProcessId)) { mine.add(p.ProcessId); grew = true; } }
  return list.filter((p) => p.headless && !mine.has(p.ProcessId)).length;
}
const n0 = await others(0);
if (n0 > 0 || free() < 3 || disk() < 5) { say(`始めない：画面の試験 ${n0} 個・空き ${free().toFixed(2)}GB・ディスク ${disk().toFixed(1)}GB`); process.exit(75); }
const LOCK = 'C:/Users/envie/trc-heavy.lock';
try { fs.mkdirSync(LOCK); } catch { say('ロックがある'); process.exit(74); }
fs.writeFileSync(`${LOCK}/owner.json`, JSON.stringify({ pid: process.pid, cmd, at: new Date().toISOString() }));
const out = fs.openSync(opt('--log'), 'w');
let min = free();
say(`開始 空き ${min.toFixed(2)}GB: ${cmd}`);
const child = spawn(cmd, { cwd: opt('--cwd', process.cwd()), shell: true, stdio: ['ignore', out, out], windowsHide: true });
let why = '';
let busy = false;
const stop = (w) => { if (!why) { why = w; spawnSync('taskkill', ['/T', '/F', '/PID', String(child.pid)], { windowsHide: true }); } };
const mem = setInterval(() => { min = Math.min(min, free()); if (free() < stopGb) stop(`空き ${free().toFixed(2)}GB`); else if (disk() < 2) stop(`ディスク ${disk().toFixed(1)}GB`); }, 2000);
const head = setInterval(async () => { if (busy || why) return; busy = true; try { const n = await others(child.pid); if (n > 0) stop(`ほかの画面の試験 ${n} 個が始まった`); } catch { /* 次に測る */ } busy = false; }, 10000);
child.on('close', (code) => {
  clearInterval(mem); clearInterval(head); fs.closeSync(out);
  try { fs.unlinkSync(`${LOCK}/owner.json`); fs.rmdirSync(LOCK); } catch { /* 無ければ何もしない */ }
  say(why ? `止めた：${why}・最小の空き ${min.toFixed(2)}GB` : `終了コード ${code}・最小の空き ${min.toFixed(2)}GB`);
  process.exit(why ? 75 : code ?? 1);
});
