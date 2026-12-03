/**
 * 画面の「使うレート」を作る時の判断（W-07 検品の中-1・設計書 §4-2-3「`now` と保存の関係」・INV-12）。
 * `hooks/use-resolved-trip-rate.ts` は React の状態・副作用・メモ化をこれらの関数と結ぶだけにして、判断は純粋関数に置く
 * （実行で確かめる試験は `use-resolved-trip-rate-w07.test.mjs`）。react-native・expo・react を import しない。
 *
 * - `needsRateClock`：その旅行の画面は時計（古さの境目 36時間・7日・14日）で描画し直す必要があるか。**`rate_mode` が `'auto'` の時だけ**
 *   （手動・国内・NULL・`'AUTO'` など知らない値は今までどおり時計で描画し直さない。`resolveTripRate` の `rateModeOf` と同じ読み方）
 * - `resolveForRender`：描画で `resolved` を作る入力。旅行が無ければ null。**保存の関数はこの結果を受け取るだけ**（INV-12）
 */
import { resolveTripRate, type ResolvedTripRate, type TripRateInput } from '@/lib/fx/trip-rate-core';

/** 自動の旅行の古さの境目（36時間・7日・14日）を、画面を開いたままでも越えられるようにする間隔（ミリ秒） */
export const RATE_CLOCK_MS = 60_000;

/** この旅行の画面は、時計で描画し直す必要があるか（自動の旅行だけ） */
export function needsRateClock(trip: { rate_mode?: unknown } | null | undefined): boolean {
  return trip != null && trip.rate_mode === 'auto';
}

/** 描画で `resolved` を作る。旅行が無ければ null */
export function resolveForRender(
  trip: TripRateInput | null | undefined,
  now: Date,
  staleConfirmed: boolean,
): ResolvedTripRate | null {
  return trip == null ? null : resolveTripRate(trip, now, staleConfirmed);
}

/**
 * アプリが前面に戻った時に `now` を進める判断（W-09 の条件②・W-07 検品の注意）。
 *
 * 1分ごとの interval（`RATE_CLOCK_MS`）だけだと、背景から戻った直後は最大60秒、古い `now` の `resolved` で保存できる
 * （7日を越えた値を、確認なしで保存し得る）。`AppState` が `'active'` になった時に、時計の目盛りを進めて今の `now` で作り直す。
 * 購読するのは**自動の旅行の画面だけ**（`needsRateClock`）：手動・国内の旅行の画面は今までどおり、時計でも前面復帰でも描画し直さない。
 */
export const FOREGROUND_APP_STATE = 'active';

/** `AppState` の状態が「前面」か */
export function isForegroundState(state: unknown): boolean {
  return state === FOREGROUND_APP_STATE;
}

/** `AppState` のうち使う部分（react-native の `AppState` はこれを満たす。無い環境・形が違う環境でも落とさない） */
export type AppStateLike = {
  addEventListener?: (type: 'change', listener: (state: string) => void) => { remove?: () => void } | null | undefined;
};

/**
 * 前面に戻った時（`'active'` になった時）に `onForeground` を呼ぶ購読。**投げない**：`appState` が無い・`addEventListener` が無い・購読が投げる時は
 * 何もしない関数を返し、`onForeground` が投げても握る（起動を止めない）。戻り値は購読を外す関数。
 */
export function subscribeForeground(appState: AppStateLike | null | undefined, onForeground: () => void): () => void {
  try {
    if (appState == null || typeof appState.addEventListener !== 'function') return () => undefined;
    const subscription = appState.addEventListener('change', (state) => {
      if (!isForegroundState(state)) return;
      try {
        onForeground();
      } catch {
        // 画面の再描画の要求が失敗しても、アプリは止めない
      }
    });
    return () => {
      try {
        subscription?.remove?.();
      } catch {
        // 外せなくても何もしない
      }
    };
  } catch {
    return () => undefined;
  }
}
