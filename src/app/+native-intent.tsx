/**
 * 外からの入口（ウィジェット・Watch・文字盤の `travelratecameraapp://x/...`）を、アプリの今のルートへつなぐ（単位 AW-02・pp12-16 §4-5）。
 *
 * Expo Router の `+native-intent`：`redirectSystemPath({ path, initial })`（expo-router 56：`node_modules/expo-router/build/types.d.ts` の `NativeIntent`）。
 * 戻り値は文字列・`null`（今の画面のまま）・それらの Promise。ここは**中身を持たず**、`src/lib/deep-link-core.ts` の `resolveExternalPath` を呼ぶだけ。
 * 外の道（`/x/` で始まる固定の一覧と、このアプリの scheme の `x` の URL）でなければ、入力と同じ物がそのまま返る（今の利用者の道は変わらない）。
 *
 * - 例外を投げない（投げるとアプリが落ちる：Expo の文書）。core が万一投げても、入力をそのまま返す
 * - Pro+ の行き先は、Pro+ の画面を出してよい時だけ。出してよいかは `proplus/_layout`・`use-proplus` と同じ3つのフラグの OR
 *   （公開フラグ `SHOW_PRO_PLUS`・開発の Build `DEV_PRO_PLUS_PREVIEW`・検証用の Build `PRO_PLUS_QA`）。公開の Build（3つとも偽）では Pro+ の外の道は全部ホームへ行く
 * - import は core・フラグの定義・未保存の確認だけ（DB・保存・課金・hook を読まない。静的な試験 `deep-link-core.test.mjs` が固定する）
 * - 行き先は `initial`（起動の時か開いている時か）に依らない（`externalPath`。フラグが全部偽なら Pro+ の外の道はホーム）。試験が構文木で固定する
 * - 開いている時に届いて未保存の入力が在る時だけ、確認の答えを後で返す（`lib/discard-confirm.ts`）。無ければ同期で返す
 * - 検査はこの入口を通る外の道 `/x/...` にだけ効く。直接の道 `scheme://proplus/schedule?date=…&event=…` には効かない。
 *   予定の画面が `date`・`event` を読むようにする時は、画面の側でも同じ検査（`deep-link-core.ts` の `validDate`・`eventIdPattern`）を通すこと
 */
import { DEV_PRO_PLUS_PREVIEW, PRO_PLUS_QA, SHOW_PRO_PLUS } from '@/config/feature-flags';
import { resolveExternalPath } from '@/lib/deep-link-core';
import { holdLinkIfUnsaved } from '@/lib/discard-confirm';

/** 行き先だけを同期で決める（確認しない。通知から開く道は、画面を重ねるだけで下書きが残るので、こちらを使う） */
export function externalPath(path: string): string | null {
  try {
    return resolveExternalPath(path, { proPlusEnabled: SHOW_PRO_PLUS || DEV_PRO_PLUS_PREVIEW || PRO_PLUS_QA });
  } catch {
    return path;
  }
}

export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }): ReturnType<typeof holdLinkIfUnsaved> {
  const to = externalPath(path);
  return initial || to === null ? to : holdLinkIfUnsaved(to);
}
