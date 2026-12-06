/**
 * 権限の API を使うコードの走査の入力を集める（GX-17p 中②・中④・2026-12-05）。
 * `src/` と `modules/`（自作のネイティブ）の `.ts`・`.tsx`・`.swift`・`.kt`・`.m`・`.mm`・`.java` を読み、`{ 'src/…': 中身 }` を返す。
 * 検査の中身は `permission-uses-core.mjs`（純粋な関数）。ここはファイルを読むだけ（書かない・通信しない）。
 * `.mjs`（試験・道具・凍結した本文の写し `hook-frozen-bodies.mjs`）は読まない：アプリが実際に動かすコードだけを見る。
 */
import fs from 'node:fs';
import path from 'node:path';

export const SOURCE_DIRS = ['src', 'modules'];
const SOURCE_EXT = /\.(ts|tsx|swift|kt|m|mm|java)$/;
const SKIP_DIR = new Set(['node_modules', 'Pods', 'build', '.git']);

/** @returns {Record<string, string>} 相対パス（`/` 区切り）→ 中身 */
export function collectSources(root, dirs = SOURCE_DIRS) {
  const out = {};
  const walk = (abs, rel) => {
    for (const e of fs.readdirSync(abs, { withFileTypes: true })) {
      if (e.isDirectory()) {
        if (!SKIP_DIR.has(e.name)) walk(path.join(abs, e.name), `${rel}/${e.name}`);
      } else if (SOURCE_EXT.test(e.name)) {
        out[`${rel}/${e.name}`] = fs.readFileSync(path.join(abs, e.name), 'utf8');
      }
    }
  };
  for (const d of dirs) if (fs.existsSync(path.join(root, d))) walk(path.join(root, d), d);
  return out;
}
