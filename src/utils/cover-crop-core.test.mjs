/** 旅行の表紙の切り方（`cover-crop-core.ts`）：枠に空きが出ない・中心と大きさだけで、どの枠にも同じ所が出る */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const C = await import('./cover-crop-core.ts');

const near = (a, b, tag) => ok(Math.abs(a - b) < 1e-6, `${tag}: ${a} ≠ ${b}`);
const HOME = { width: 390, height: 292 };
const FRAMES = { ホーム: HOME, 見本: { width: 361, height: 172 }, 一覧: { width: 64, height: 64 }, 狭い: { width: 320, height: 276 } };
const PHOTOS = { 横長: { width: 4032, height: 3024 }, 縦長: { width: 3024, height: 4032 }, とても横長: { width: 8000, height: 900 }, とても縦長: { width: 700, height: 9000 }, 小さい: { width: 20, height: 30 } };
const CENTER = { x: 0.5, y: 0.5, scale: 1 };

const covers = (frame, rect, tag) => {
  ok(rect.left <= 0 && rect.top <= 0, `${tag}: 左か上に空き ${JSON.stringify(rect)}`);
  ok(rect.left + rect.width >= frame.width - 1e-6 && rect.top + rect.height >= frame.height - 1e-6, `${tag}: 右か下に空き ${JSON.stringify(rect)}`);
};

test('どの形の写真・枠・位置・大きさでも、枠に空きが出ず、写真の形は変わらない', () => {
  for (const [fname, frame] of Object.entries(FRAMES)) for (const [pname, photo] of Object.entries(PHOTOS)) {
    for (const x of [0, 0.2, 0.5, 1]) for (const y of [0, 0.7, 1]) for (const scale of [1, 1.7, 3]) {
      const tag = `${fname}・${pname}・${x}/${y}/${scale}`;
      const rect = C.coverRect(frame, photo, { x, y, scale });
      covers(frame, rect, tag);
      near(rect.width / rect.height, photo.width / photo.height, `${tag} 形`);
      near(Math.min(rect.width / frame.width, rect.height / frame.height), scale, `${tag} 大きさ`);
    }
  }
});

test('真ん中・等倍：余りが左右（上下）に同じだけ', () => {
  const rect = C.coverRect({ width: 100, height: 100 }, { width: 400, height: 200 }, CENTER);
  deepEqual(rect, { width: 200, height: 100, left: -50, top: 0 });
  deepEqual(C.coverRect({ width: 100, height: 100 }, { width: 200, height: 400 }, { x: 0.5, y: 0, scale: 1 }), { width: 100, height: 200, left: 0, top: 0 });
  deepEqual(C.coverRect({ width: 100, height: 100 }, { width: 200, height: 400 }, { x: 0.5, y: 1, scale: 1 }), { width: 100, height: 200, left: 0, top: -100 });
});

test('枠か写真の大きさが分からない時は null（置かない）・壊れた値は真ん中と端へ', () => {
  for (const bad of [{ width: 0, height: 10 }, { width: 10, height: 0 }, { width: NaN, height: 10 }, { width: Infinity, height: 10 }]) {
    equal(C.coverRect(bad, PHOTOS.横長, CENTER), null);
    equal(C.coverRect(HOME, bad, CENTER), null);
    deepEqual(C.moveCover(HOME, bad, { x: 0.3, y: 0.4, scale: 2 }, 50, 50), { x: 0.3, y: 0.4, scale: 2 });
  }
  deepEqual(C.coverRect(HOME, PHOTOS.横長, { x: NaN, y: undefined, scale: 'a' }), C.coverRect(HOME, PHOTOS.横長, CENTER));
  deepEqual(C.coverRect(HOME, PHOTOS.横長, { x: 9, y: -9, scale: 99 }), C.coverRect(HOME, PHOTOS.横長, { x: 1, y: 0, scale: 3 }));
});

test('動かす：指の動いた分だけ写真が動き、端で止まる。止まった後に戻すと、すぐ動く', () => {
  const from = { x: 0.5, y: 0.5, scale: 2 };
  const before = C.coverRect(HOME, PHOTOS.横長, from);
  const moved = C.moveCover(HOME, PHOTOS.横長, from, 30, -20);
  const after = C.coverRect(HOME, PHOTOS.横長, moved);
  near(after.left - before.left, 30, '右へ');
  near(after.top - before.top, -20, '上へ');
  const edge = C.moveCover(HOME, PHOTOS.横長, from, 99999, 99999);
  const atEdge = C.coverRect(HOME, PHOTOS.横長, edge);
  near(atEdge.left, 0, '左の端');
  near(atEdge.top, 0, '上の端');
  near(C.coverRect(HOME, PHOTOS.横長, C.moveCover(HOME, PHOTOS.横長, edge, -5, 0)).left, -5, '戻し');
});

test('大きさ：1〜3 倍で止まり、枠の中心に来ていた所は動かない（端に当たる時だけ戻る）', () => {
  const from = { x: 0.45, y: 0.55, scale: 2 };
  deepEqual([0.1, 1, 2.5, 3, 50].map((s) => C.zoomCover(HOME, PHOTOS.横長, from, s).scale), [1, 1, 2.5, 3, 3]);
  const bigger = C.zoomCover(HOME, PHOTOS.横長, from, 3);
  near(bigger.x, 0.45, 'x');
  near(bigger.y, 0.55, 'y');
  // 端を見ている時に小さくすると、空きが出ない所まで戻る
  const corner = C.settleCover(HOME, PHOTOS.横長, { x: 0, y: 0, scale: 3 });
  covers(HOME, C.coverRect(HOME, PHOTOS.横長, C.zoomCover(HOME, PHOTOS.横長, corner, 1)), '小さく');
});

test('そろえた値は、もう一度そろえても変わらない（保存した値のままの所が出る）', () => {
  for (const photo of Object.values(PHOTOS)) for (const placement of [{ x: 0, y: 0, scale: 1 }, { x: 1, y: 0.2, scale: 2.2 }, CENTER]) {
    const once = C.settleCover(HOME, photo, placement);
    const twice = C.settleCover(HOME, photo, once);
    near(once.x, twice.x, 'x');
    near(once.y, twice.y, 'y');
    equal(once.scale, twice.scale);
  }
});
