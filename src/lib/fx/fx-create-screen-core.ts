/**
 * 旅行の作成画面（`trip-create.tsx`）の「参考レートを取得」の判断（GX-14・設計書 §4-4）。React を使わない純粋な関数だけ。
 *
 * - 取得した値（`FxPicked`）は **L・H の組を値の中に持つ**（`value.local`・`value.home`）。使う直前にも組と古さを見直す（`takeForCreate`）
 * - 「自動の値で作る」を**初めから選んだ状態にするのは、取り直しに失敗していない・目安の中・7日以内の値だけ**。
 *   それ以外（目安から外れる・急変・7日超・取り直せなかった保存済みの値）は、利用者が「このレートを使う」を押すまで使わない
 * - 出所の行は、値から自動の旅行の形を作り、ほかの画面と同じ `describeTripProvenance` → `describeProvenanceLines` に通す
 */
import type { AutoRateValue } from './fx-snapshot-core';
import type { FxRunResult } from './fx-run-types';
import { fxStaleness, isoInstantToMs, type FxStaleness } from './fx-staleness-core';
import { FX_SCHEDULE } from '../../config/fx';
import { describeTripProvenance, FX_KEYS, type FxCreateValue } from './fx-screen-core';
import { describeProvenanceLines, fxText, roundRateForDisplay, staleDaysOfValue, type FxText } from './fx-trip-screen-core';

export type FxPicked = {
  value: AutoRateValue;
  /** 目安から大きく外れる・急変（`pairValueForCreate` の `confirm`） */
  outOfGuide: boolean;
  /** 取り直しに失敗して、保存してあった値を出している */
  failedRefetch: boolean;
  /** 「自動の値で作る」を選んでいる */
  useAuto: boolean;
  /** 7日超の値を、古いと分かった上で選んだ */
  acceptedOld: boolean;
};

/**
 * 取得日時が、DB へ書ける形か（`db/queries/trip-auto-rate.ts` の `isStrictFetchedAt` と同じか、それより厳しい形。読む側の緩い読みは `+00:00` 等も通すが、
 * その値で作ると書き込みが必ず失敗する）。この核は DB の層を import しないので形を持つ（一致は試験が比べる）
 */
function isWritableFetchedAt(at: string): boolean {
  const ms = isoInstantToMs(at);
  // 実在の日時で、読み直して同じ秒になる（`24:00:00`・`02-30` を通さない）。UTC の `Z`・小数は無しか 3 桁だけ
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/.test(at) && ms !== null && new Date(ms).toISOString().slice(0, 19) === at.slice(0, 19);
}

/**
 * 「参考レートを取得」を押した分の値が取れたと言えるか。**許す物だけを並べる**（ほかは全部、取り直せていない扱い）：
 * - `fetched`。ただし、保存に失敗した物（`snapshotSaved === false` で、古い応答を捨てた〈`snapshotOutdated`〉のでもない）は除く＝読めるのは前の値
 * - 間隔の内側の `not_due` で、失敗が残っていなく、保存してある値を受け取ってから通信の最小の間隔の内側（＝今の値）
 * `not_due` の古い値・置き場が読めない等は、別の契機の実行と重なって、押した分の取得が行われていない。`pressedAtMs` は押した時刻
 */
export function createRunObtained(
  run: FxRunResult,
  stored: { consecutiveFailures: number; receivedAt: string | null },
  pressedAtMs: number,
): boolean {
  if (run.status === 'fetched') return !(run.snapshotSaved === false && !run.snapshotOutdated);
  if (run.status !== 'skipped' || run.reason !== 'not_due' || stored.consecutiveFailures > 0) return false;
  const received = isoInstantToMs(stored.receivedAt);
  return received !== null && pressedAtMs - received < FX_SCHEDULE.cacheMinAgeMs;
}

/** `pairValueForCreate` の結果から、画面に出す値を作る。使えない結果（組が無い・古すぎる・DB へ書けない形の取得日時）は null */
export function pickedFromValue(value: FxCreateValue | null, failedRefetch: boolean): FxPicked | null {
  if (value === null || (value.status !== 'ok' && value.status !== 'confirm')) return null;
  if (!isWritableFetchedAt(value.value.fetchedAt)) return null;
  const preselect = value.status === 'ok' && !failedRefetch && (value.staleness === 'fresh' || value.staleness === 'stale');
  return { value: value.value, outOfGuide: value.status === 'confirm', failedRefetch, useAuto: preselect, acceptedOld: false };
}

/** 値の組が、画面の今の（現地通貨・基準通貨）と同じか */
export function isSamePair(picked: FxPicked, local: string, home: string | null): boolean {
  return picked.value.local === local && picked.value.home === home;
}

function stalenessOf(picked: FxPicked, now: Date): FxStaleness {
  return fxStaleness(picked.value.fetchedAt, picked.value.date, now);
}

/** 取り直しに成功した・目安の中の・新しい値（取り直しても同じ値） */
export function isUpToDate(picked: FxPicked, now: Date): boolean {
  return !picked.failedRefetch && !picked.outOfGuide && stalenessOf(picked, now) === 'fresh';
}

/** 「このレートを使う」を押した。古すぎる（14日超）値は選べない（null＝値を捨てる） */
export function acceptPicked(picked: FxPicked, now: Date): FxPicked | null {
  const staleness = stalenessOf(picked, now);
  if (staleness === 'unavailable') return null;
  return { ...picked, useAuto: true, acceptedOld: staleness === 'needs_confirmation' };
}

export type FxCreateTake =
  /** 手入力で作る */
  | { kind: 'manual' }
  /** この値で自動の旅行を作る */
  | { kind: 'auto'; value: AutoRateValue }
  /** 作らない（選んだ値が使えなくなった。手入力へ黙って落とさない）。`next`＝画面に残す値 */
  | { kind: 'stop'; next: FxPicked | null; notice: FxText | null };

/** 作る直前の判断。組と古さをもう一度見る */
export function takeForCreate(picked: FxPicked | null, local: string, home: string, now: Date): FxCreateTake {
  if (picked === null || !picked.useAuto) return { kind: 'manual' };
  if (!isSamePair(picked, local, home)) return { kind: 'stop', next: null, notice: null };
  const staleness = stalenessOf(picked, now);
  if (staleness === 'unavailable') return { kind: 'stop', next: null, notice: fxText(FX_KEYS.createUnusable) };
  // 選んだ時は新しかった値が、画面を開いたままで7日を超えた：確かめ直す
  if (staleness === 'needs_confirmation' && !picked.acceptedOld) return { kind: 'stop', next: { ...picked, useAuto: false }, notice: fxText(FX_KEYS.createBecameOld, undefined, { button: FX_KEYS.createUseValue }) };
  return { kind: 'auto', value: picked.value };
}

/** 値の下に出す文：取得した値・出所・古さ・参考値の注意。レートは表示用に丸める（旅行へ渡す値は丸めない） */
export function describePicked(picked: FxPicked, now: Date): FxText[] {
  const v = picked.value;
  const { resolved } = describeTripProvenance(
    {
      id: 0, base_currency: v.local, target_currency: v.home, manual_rate: 0, rate_mode: 'auto',
      auto_rate: v.rate, auto_rate_local: v.local, auto_rate_home: v.home, auto_rate_date: v.date, auto_rate_provider: v.provider, auto_rate_fetched_at: v.fetchedAt,
    },
    { now, staleConfirmed: false },
  );
  const provenance = describeProvenanceLines(resolved, { now, staleConfirmed: picked.useAuto && picked.acceptedOld, canFetch: true });
  const lines = [fxText(FX_KEYS.switchToAutoValue, { local: v.local, rate: roundRateForDisplay(v.rate), home: v.home, date: v.date }), ...provenance.lines];
  if (picked.outOfGuide) lines.push(fxText(FX_KEYS.createConfirmFirst));
  const days = picked.failedRefetch ? staleDaysOfValue({ status: 'ok', value: v, staleness: stalenessOf(picked, now) }, now) : null;
  if (days !== null && days > 0) lines.push(fxText(FX_KEYS.switchToAutoStale, { count: days }));
  // 7日超の値を承知で作っても、作った旅行ではレート設定で確かめるまで使われない（設計書 §4-4）。作る前に言う
  if (picked.useAuto && picked.acceptedOld) lines.push(fxText(FX_KEYS.createOldUnused, undefined, { screen: 'settings.row.rateSetup', button: FX_KEYS.staleUse }));
  return lines;
}
