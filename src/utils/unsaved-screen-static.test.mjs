/**
 * 離れる時に「破棄しますか」を聞く画面は、必ず `useUnsavedScreen` にも登録する（静的な決まり）。
 * 登録が無いと、下タブをいちばん下にする片付け（`(tabs)/_layout.tsx` の `useTabsAtBottom`）と外からのリンクが、書きかけの在る画面だと分からない。
 * 片付けの途中で確認が出て、後で「破棄」を押すと、その間に開いた画面が消える（節目の監査 5 の確認の小 A）。
 */
import { deepEqual, ok } from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const files = fs.readdirSync('src', { recursive: true, encoding: 'utf8' })
  .filter((f) => /\.tsx?$/.test(f) && !f.endsWith('.d.ts'))
  .map((f) => path.join('src', f).replaceAll('\\', '/'));
const code = (f) => fs.readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

test('画面が外れるのを止める所は、書きかけの登録と一緒に在る', () => {
  const stops = files.filter((f) => /\busePreventRemove\(|addListener\('beforeRemove'/.test(code(f)));
  ok(stops.includes('src/hooks/use-discard-guard.ts') && stops.includes('src/app/trip-record-add.tsx'), `見つけ方が壊れている：${stops}`);
  // 旅行の削除は、削除の途中に戻れなくするだけで何も聞かない
  deepEqual(stops.filter((f) => !/\buseUnsavedScreen\(/.test(code(f))), ['src/components/trip-delete.tsx']);
  ok(!code('src/components/trip-delete.tsx').includes('confirmDiscard'));
});
