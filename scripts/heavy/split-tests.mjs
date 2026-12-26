// 全体の試験を細かく分ける（1 本 1 分くらい）。先頭に型と lint を足し、台本と同じ場所へ jobs-<名前>.json と q-<名前>/ を作る。使い方：node split-tests.mjs <cwd> <名前> <本数>
import fs from 'node:fs';
import path from 'node:path';
const [cwd, name, count] = [process.argv[2], process.argv[3], Number(process.argv[4])];
const S = new URL('.', import.meta.url).pathname.slice(1, -1);
fs.mkdirSync(`${S}/q-${name}`, { recursive: true });
const files = [];
const walk = (d) => { for (const e of fs.readdirSync(path.join(cwd, d), { withFileTypes: true })) { const p = `${d}/${e.name}`; if (e.isDirectory()) walk(p); else if (e.name.endsWith('.test.mjs')) files.push([p, fs.statSync(path.join(cwd, p)).size]); } };
walk('src');
files.sort((a, b) => b[1] - a[1]);
const bins = Array.from({ length: count }, () => ({ size: 0, list: [] }));
for (const [p, s] of files) { const b = bins.reduce((m, x) => (x.size < m.size ? x : m)); b.list.push(p); b.size += s + 20000; }
const jobs = bins.map((b, i) => ({ name: `${name}-${String(i + 1).padStart(2, '0')}`, cwd, log: `${S}/q-${name}/${String(i + 1).padStart(2, '0')}.log`, cmd: `node --max-old-space-size=2000 --test --test-concurrency=2 --test-timeout=180000 ${b.list.map((p) => (/[ ()\[\]]/.test(p) ? `"${p}"` : p)).join(' ')}` }));
const lint = { name: `lint-${name}`, cwd, log: `${S}/q-${name}/lint.log`, cmd: 'npm run lint' };
const tsc = { name: `tsc-${name}`, cwd, log: `${S}/q-${name}/tsc.log`, cmd: 'node --max-old-space-size=2500 node_modules/typescript/bin/tsc --noEmit' };
fs.writeFileSync(`${S}/jobs-${name}.json`, JSON.stringify([tsc, lint, ...jobs]));
console.log(files.length, 'ファイル', jobs.length, '本', '最も長い命令', Math.max(...jobs.map((j) => j.cmd.length)), '字');
