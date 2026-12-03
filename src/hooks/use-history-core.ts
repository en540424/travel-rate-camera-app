/**
 * 記録の保存（`addEntry`）の流れの純粋な部分（W-05 独立検品の指摘 B2・設計書 gx05 §3-4 の SF4）。
 *
 * 「件数の確認 → 旅行の基準通貨の読み直し → INSERT」の順序と、基準通貨が食い違う時・旅行の行が読めない時に
 * **INSERT を呼ばずに `TripHomeCurrencyChangedError` を投げる**規則を、依存を注入した1つの関数に集める。
 * Native（`use-history.ts`）・Web（`use-history.web.ts`）のフックはこの関数を呼ぶだけ（状態・ストア・再読み込みはフック側）。
 * DB・localStorage・React・ストアを import しない（`node:sqlite` の本物の DB の上でテストするため、依存はテストが渡す）。
 *
 * 保存する4つの値・INSERT の SQL・件数を数える対象（現在の旅行）はここでは決めない（注入された関数が今までと同じものを呼ぶ）。
 */
import { checkHomeUnchanged, TripHomeCurrencyChangedError } from '@/db/queries/trips-core';

export interface SaveEntryFlowDeps {
  /** 現在の旅行の保存件数（INSERT 直前に DB・保存先から読み直した値。React の state は使わない） */
  countForTrip: () => Promise<number> | number;
  /** 件数で保存してよいか（無料版の上限。Pro は無制限） */
  canSave: (count: number) => boolean;
  /**
   * 旅行の今の基準通貨（`target_currency`）。旅行の行が読めない時は null・undefined。
   * 表に無い値は比べる側（`checkHomeUnchanged`）が JPY と読む
   */
  readTripHome: () => Promise<unknown> | unknown;
  /** 記録を1件書く（ここが呼ばれたら記録が1件増える） */
  insert: () => Promise<void> | void;
  /**
   * 基準通貨が食い違っていた時（'changed'）に、投げる前に呼ぶ（使用中の旅行のストアを DB の行へ読み直す）。
   * 失敗しても保存の拒否は変わらない（ここで投げた例外は握りつぶす）
   */
  onHomeChanged?: () => Promise<void> | void;
}

export interface SaveEntryFlowInput {
  /** 画面が換算に使った基準通貨。渡さない呼び方（今の3つの保存の画面）では使用中の旅行の基準通貨 */
  expectedHome?: string;
  /** 使用中の旅行〈ストア〉の基準通貨（`expectedHome` を渡さない時の期待値） */
  activeTripHome: string;
  /**
   * 旅行の行が読めない時の扱い。'reject'（Native：保存しない）／'allow'（Web：localStorage に旅行の行が無い環境は
   * 比べられないので止めない。今までの Web の挙動）
   */
  whenTripMissing: 'reject' | 'allow';
}

/**
 * 保存の流れ。戻り値は `{ blocked: true }`（件数の上限）か `{ blocked: false }`（1件書いた）。
 * 基準通貨が違う・旅行の行が読めない（`reject` の時）は `TripHomeCurrencyChangedError` を投げ、`insert` は呼ばない。
 */
export async function runSaveEntryFlow(
  deps: SaveEntryFlowDeps,
  input: SaveEntryFlowInput,
): Promise<{ blocked: boolean }> {
  const currentCount = await deps.countForTrip();
  if (!deps.canSave(currentCount)) return { blocked: true };
  // SF4：INSERT の直前に旅行の基準通貨を読み直す（レートの更新では拒否しない。基準通貨だけを見る）
  const verdict = checkHomeUnchanged(input.expectedHome ?? input.activeTripHome, await deps.readTripHome());
  if (verdict === 'missing' && input.whenTripMissing === 'allow') {
    await deps.insert();
    return { blocked: false };
  }
  if (verdict !== 'ok') {
    if (verdict === 'changed' && deps.onHomeChanged != null) {
      try {
        await deps.onHomeChanged();
      } catch (e) {
        console.warn('[addEntry home recheck: store refresh failed]', e);
      }
    }
    throw new TripHomeCurrencyChangedError(verdict);
  }
  await deps.insert();
  return { blocked: false };
}
