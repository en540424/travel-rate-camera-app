/**
 * 「記録として保存」で渡す名前の置き場（メモリだけ。kv・DB・ファイルへ書かない。アプリを閉じれば消える）。判断は `utils/record-name-handoff-core.ts`。
 *
 * - `putRecordName`：**Pro+ のリストの画面だけ**が呼ぶ（静的な試験で、これを import するファイルを固定している）。Pro+ の公開フラグが偽の間は、その画面に入れない
 * - `takeRecordName`：カメラのタブが前面に来た時に1回呼ぶ（時刻は省くと今。試験では渡す）。**取り出すと置き場は空になる**（読み捨て）。置いていない・古い時は null
 * - `recordNameDropper`：今置いて在る名前だけを取り消す関数を返す（後で置き直した名前は消さない）。移る前の確認で使う（`use-discard-guard`）
 * zustand の store にしない（購読して描き直す相手がいない。取り出す時に1回読むだけ）
 */
import { freshRecordName, makePendingRecordName, type PendingRecordName } from '@/utils/record-name-handoff-core';

let pending: PendingRecordName | null = null;

/** 名前を置く（前に置いた物は必ず置き換える）。整えた結果が空になる値（見える文字が無い・文字列でない）を置くと、置き場は空になる（前の名前が残らない） */
export function putRecordName(raw: unknown, now: number = Date.now()): void {
  const next = makePendingRecordName(raw, now);
  pending = next;
}

/** 移らなかった時の取り消し。聞く時に取り、「続ける」で呼ぶ */
export function recordNameDropper(): () => void {
  const held = pending;
  return () => {
    if (pending === held) pending = null;
  };
}

/** 取り出して、置き場を空にする。入れてよい名前（置いていない・古い時は null） */
export function takeRecordName(now: number = Date.now()): string | null {
  const taken = pending;
  pending = null;
  return freshRecordName(taken, now);
}
