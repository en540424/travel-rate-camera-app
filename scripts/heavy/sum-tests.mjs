import { readdirSync, readFileSync } from 'node:fs';
const d = process.argv[2] + '/'; const sum = {}; let files = 0; const bad = [];
for (const f of readdirSync(d).filter((x) => /^\d+\.log$/.test(x))) { const s = readFileSync(d + f, 'utf8'); const m = [...s.matchAll(/^(?:#|ℹ) (tests|pass|fail|cancelled|skipped|todo) (\d+)/gm)]; if (m.length !== 6) bad.push(f + ' 集計の行 ' + m.length); files++; for (const x of m) sum[x[1]] = (sum[x[1]] ?? 0) + +x[2]; for (const l of s.split('\n')) if (/^\s*(not ok|✖)/.test(l)) bad.push(f + ': ' + l.trim().slice(0, 160)); }
console.log(files, JSON.stringify(sum), bad);
