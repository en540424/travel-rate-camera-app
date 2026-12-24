// 使い方：GX19_SRC=file:///C:/Users/envie/trc-hx56/src/ node measure.mjs <出力名> [false|lost <前の出力名>]
import { SAMPLES } from './samples.mjs';
import { main, smart, tab, track, ROOT } from './lib.mjs';
import fs from 'node:fs';
const eq = (a, b) => Math.abs(a - b) < 0.005;
const rows = [];
for (const [c, list] of Object.entries(SAMPLES)) for (const [cat, text, ok, want = ok] of list) {
  const lines = text.split('\n');
  const m = main(text, c).map((r) => [Number(r.value), r.uncertain]);
  const s = smart(lines.map((t, i) => track(t, i)), c).filter((e) => e.kind === 'price').map((e) => e.amount);
  const t = lines.flatMap((l) => tab(l, c, lines));
  const bad = (v) => !ok.some((o) => eq(o, v));
  rows.push({ c, cat, text, ok, want,
    main: m.map(([v, u]) => v + (u ? '?' : '')), smart: s, tab: t,
    wrong: [...new Set([...m.filter(([, u]) => !u).map(([v]) => v), ...s, ...t].filter(bad))],
    noCandidate: want.filter((o) => !m.some(([v]) => eq(v, o))),
    noSmart: want.length > 0 && !want.some((o) => s.some((v) => eq(v, o))),
    noTab: want.length > 0 && !want.every((o) => t.some((v) => eq(v, o))) });
}
const [name, mode, before] = process.argv.slice(2);
fs.writeFileSync(`${name}.measure.json`, JSON.stringify(rows));
const table = {};
for (const r of rows) {
  const k = (table[r.c] ??= { 行: 0, 誤りの確かな値: 0, 候補に無い: 0, スマートに無い: 0, 翻訳に無い: 0 });
  k.行++; k.誤りの確かな値 += r.wrong.length > 0; k.候補に無い += r.noCandidate.length > 0; k.スマートに無い += r.noSmart; k.翻訳に無い += r.noTab;
}
console.log(ROOT); console.table(table);
const show = (r) => console.log(`${r.c}|${r.cat}|${JSON.stringify(r.text)}|正 ${r.ok.join(',') || '−'}|候補 ${r.main.join(' ') || '−'}|スマート ${r.smart.join(',') || '−'}|翻訳 ${r.tab.join(',') || '−'}`);
if (mode === 'false') rows.filter((r) => r.wrong.length).forEach(show);
if (mode === 'lost') {
  const old = JSON.parse(fs.readFileSync(`${before}.measure.json`, 'utf8'));
  rows.forEach((r, i) => { const o = old[i]; const lost = [r.noCandidate.length > o.noCandidate.length && '候補', r.noSmart && !o.noSmart && 'スマート', r.noTab && !o.noTab && '翻訳'].filter(Boolean); if (lost.length) { process.stdout.write(`失った[${lost}] `); show(r); } });
}
