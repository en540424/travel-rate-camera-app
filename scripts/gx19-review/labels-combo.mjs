// 総当たりを全部の組で流す。使い方：node labels-combo.mjs（別の版は GX19_SRC を付ける）
import { rows } from './labels-combo-rows.mjs';
import { main } from './lib.mjs';

const stats = {};
const samples = [];
for (const [currency, text, mine, direction] of rows()) {
  const value = mine === null ? null : Number(mine.length > 5 ? mine.replace('.', '') : mine);
  const sure = main(text, currency).filter((r) => !r.uncertain).map((r) => Number(r.value));
  const s = (stats[direction] ??= { 行: 0, 間違いの確か: 0, 自分の額が確か: 0 });
  s.行 += 1;
  if (sure.some((v) => v !== value)) {
    s.間違いの確か += 1;
    samples.push(`${currency} ${JSON.stringify(text)} → ${sure.join(' ')}`);
  }
  if (value !== null && sure.includes(value)) s.自分の額が確か += 1;
}
console.table(stats);
const step = Math.max(1, Math.floor(samples.length / 30));
for (let i = 0; i < samples.length; i += step) console.log(samples[i]);
