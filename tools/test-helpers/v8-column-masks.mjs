/**
 * v8 の 18 列のうち「既にある列」の組の一覧（移行の試験が回す。ビット i ＝ `V8_COLUMNS[i]`）。
 * 18 列の全部の組は 262,144 通りで、1 回の試験で回すには多すぎる。次の 2 つを合わせる：
 *   ① #1〜#14 の全部の組（16,384 通り）。表紙の 4 列（#15〜#18）は、組ごとに「全部無い」と「全部ある」を入れ替える
 *   ② 表紙の 4 列の全部の組（16 通り）× #1〜#14 が「無い・全部ある・1 つおき（2 通り）」
 */
const OLD = 14;
const COVER = 4;
export const V8_MASK_COLUMNS = OLD + COVER;

const bits = (n) => n.toString(2).replaceAll('0', '').length;

export function v8ColumnMasks() {
  const masks = new Set();
  const allCover = ((1 << COVER) - 1) << OLD;
  for (let old = 0; old < 1 << OLD; old++) masks.add(bits(old) % 2 === 0 ? old : old | allCover);
  for (let cover = 0; cover < 1 << COVER; cover++) {
    for (const old of [0, (1 << OLD) - 1, 0b01010101010101, 0b10101010101010]) masks.add(old | (cover << OLD));
  }
  return [...masks];
}
