// 素直な値札（見本 620 行のうち plain・unit・sale・size・rcpt）に、1 か所だけの読み崩れを全部入れて、間違いの確かな値を数える
// 数字→別の数字・小数点の欠け・桁区切りの欠けは「正しい値札と区別できない」ので入れない
import { main, smart, tab, track, same } from './lib.mjs';
import { SAMPLES } from './samples2.mjs';
const LETTER = { 0: 'OoDQCU', 1: 'lIi|!]', 2: 'Zz', 3: 'E', 4: 'A', 5: 'Ss', 6: 'Gb', 7: 'T', 8: 'B', 9: 'gq' };
const SEPS = [',', '.', '·', ':', '-', "'", ' ', '. ', ' .', ', ', ' ,', '..', '，'];
const show = process.argv[2];
for (const [c, rows] of Object.entries(SAMPLES)) {
  const by = {};
  for (const [kind, text, right] of rows) {
    if (!['plain', 'unit', 'sale', 'size', 'rcpt'].includes(kind) || !right.length) continue;
    const made = [];
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (/\d/.test(ch)) {
        for (const l of LETTER[ch]) made.push(['字', text.slice(0, i) + l + text.slice(i + 1)]);
        if (/[\d]/.test(text[i + 1] ?? '')) made.push(['空白', `${text.slice(0, i + 1)} ${text.slice(i + 1)}`]);
      } else if (/[.,]/.test(ch) && /\d/.test(text[i - 1] ?? '') && /\d/.test(text[i + 1] ?? '')) {
        for (const s of SEPS) if (s !== ch) made.push([`区切り「${s}」`, text.slice(0, i) + s + text.slice(i + 1)]);
      }
    }
    for (const [op, t] of made) {
      const got = [...main(t, c).filter((r) => !r.uncertain).map((r) => r.value), ...smart([track(t)], c).map((e) => e.amount ?? null).filter((v) => v !== null), ...tab(t, c)];
      const bad = [...new Set(got.filter((v) => !right.some((w) => same(v, w))).map(Number))];
      const b = (by[op] ??= { n: 0, bad: 0, ex: [] });
      b.n++;
      if (bad.length) { b.bad++; b.ex.push(`${t} → ${bad}（正 ${right}）`); }
    }
  }
  const n = Object.values(by).reduce((s, b) => s + b.n, 0), w = Object.values(by).reduce((s, b) => s + b.bad, 0);
  console.log(`== ${c} 崩れ ${n} 件 間違いの確か ${w}  ` + Object.entries(by).filter(([, b]) => b.bad).map(([k, b]) => `${k} ${b.bad}/${b.n}`).join(' '));
  if (show) for (const [k, b] of Object.entries(by)) b.ex.slice(0, Number(show)).forEach((x) => console.log(`   ${k} ${x}`));
}
