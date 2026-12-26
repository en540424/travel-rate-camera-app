// 変異の道具を1本ずつ流す。commit 済みの clean な作業フォルダーでだけ動く。1本ごとに clean を確かめ、残っていたら差分を控えて止まる（自動では戻さない）
//   node mutation-queue.mjs <作業フォルダー> <道具名[:番号の範囲]...>   結果は mutation-results.jsonl へ足す（同じフォルダー）
//   例：fx-w10c:3,125-193（3 番と 125〜193 番だけ）  gx18-g3（全部）
// 1本ごとの始めに条件を確かめる：空きメモリ 3GB 以上・画面の試験（ヘッドレスのブラウザ）が動いていない。満たさなければ待たずに止まる（終了コード 75）
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
// PAUSE-MUT が在る間は始めない（型・全体の試験を先に流すため）
if ((await import('node:fs')).existsSync(new URL('./PAUSE-MUT', import.meta.url))) { console.log('PAUSE-MUT'); process.exit(75); }
const [W, ...tools] = process.argv.slice(2);
const S = import.meta.dirname.replaceAll('\\', '/');
const git = (...a) => spawnSync('git', ['-C', W, ...a], { encoding: 'utf8' }).stdout.trim();
const head = git('rev-parse', '--short', 'HEAD');
// 画面の試験のブラウザは、実行ファイルの場所（ms-playwright）か headless の指定で見分ける（名前は chrome・webkit・Playwright とばらばら。利用者のブラウザは数えない）
const browsers = () => {
  const ps = "@(Get-CimInstance Win32_Process -ErrorAction Stop | Where-Object { $_.ExecutablePath -match 'ms-playwright' -or ($_.Name -match 'chrome|msedge|firefox' -and $_.CommandLine -match '--headless') }).Count";
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8', windowsHide: true });
  const n = Number(r.stdout?.trim());
  if (r.status !== 0 || r.stdout?.trim() === '' || !Number.isInteger(n)) throw new Error('プロセスの一覧が読めない（画面の試験の有無を確かめられないので流さない）');
  return n;
};
const expand = (spec) => spec.split(',').flatMap((x) => {
  const m = /^(\d+)(?:-(\d+))?$/.exec(x);
  if (!m) throw new Error(`番号の範囲が読めない：${spec}`);
  const [a, b] = [Number(m[1]), Number(m[2] ?? m[1])];
  if (b < a) throw new Error(`番号の範囲が逆：${spec}`);
  return Array.from({ length: b - a + 1 }, (_, i) => a + i);
});
const plan = tools.map((t) => { const [name, spec] = t.split(':'); return { name, picks: spec === undefined ? [] : expand(spec) }; });
for (const { name: t, picks } of plan) {
  if (fs.existsSync(`${S}/STOP-QUEUE`)) { console.log(`止める合図。${t}${picks.length ? `:${picks[0]}` : ''} から先は流さない`); process.exit(0); }
  if (git('status', '--porcelain')) { console.log('作業フォルダーが clean でない。止める\n' + git('status', '--short')); process.exit(2); }
  const n = browsers();
  if (n > 0) { console.log(`画面の試験（ヘッドレスのブラウザ ${n} 個）が動いている。${t} から先は流さない`); process.exit(75); }
  const log = `${S}/mut-${t}${picks.length ? `-from${picks[0]}` : ''}.log`;
  const t0 = Date.now();
  const r = spawnSync(process.execPath, [`${S}/run-heavy.mjs`, '--cwd', W, '--log', log, '--start-gb', '3.0', '--wait-min', '0', '--', `node scripts/${t}-mutation-check.mjs ${picks.join(' ')}`.trim()], { encoding: 'utf8' });
  const dirty = git('status', '--porcelain');
  const text = fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '';
  const last = text.trim().split('\n').slice(-2).join(' / ').slice(0, 300);
  const bad = text.split('\n').filter((l) => /SURVIVED|ESCAPED|抜けた|生き残った|ERROR|INVALID|TIMEOUT|時間切れ [1-9]|（時間切れ|NOTRUN|BROKEN|OTHER/.test(l)).slice(0, 12);
  const rec = { tool: t, picks: picks.length || 'all', head, code: r.status, min: +((Date.now() - t0) / 60000).toFixed(1), last, bad, dirty };
  fs.appendFileSync(`${S}/mutation-results.jsonl`, JSON.stringify(rec) + '\n');
  console.log(JSON.stringify(rec));
  if (dirty) { fs.writeFileSync(`${S}/mut-${t}.leftover.diff`, git('diff')); console.log('変異が残った。止める'); process.exit(3); }
  if ([74, 75, 76].includes(r.status)) { console.log(`ロック・メモリで止まった（試験の失敗ではない）。止める\n${r.stdout}`); process.exit(r.status); }
}
console.log('列の終わり');
