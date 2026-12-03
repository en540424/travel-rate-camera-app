/**
 * 新しく作る旅行の既定の基準通貨（W-05・設計書 `design/world-data-architecture-2026-12.md` §3-1）。
 * react-native・expo・辞書の値を import しない（node のテストから直接読む）。保存先の読み書きは `home-currency-default.ts`。
 *
 * 決め方（`resolveDefaultHome`）：
 *   1. 保存された値（kv `home_currency_v1`）が通貨の表にあれば、それ（`source: 'stored'`）
 *   2. 無く、既存の利用者（旅行〈アーカイブ済みを含む〉か記録が1件でもある）なら 'JPY'（`source: 'legacy'`。今の利用者の挙動を変えない）
 *   3. 無く、新しい利用者で、端末の地域の通貨が表にあれば、それを**候補**にする（`source: 'device'`）
 *   4. それ以外は**候補なし**（`home: null`・`source: 'none'`。自動で 'JPY' にしない。選ぶまで旅行を作れない）
 *
 * 保存先が**読めなかった**時（`loadDefaultHomeWith`。「保存なし」と区別する）：保存した既定があったのに読めなかったかもしれないので、
 * 黙って 'JPY' で旅行を作らせない。既存の利用者は 'JPY' を選んだ状態のまま**選ぶ行を出す**（`source: 'unreadable'`）、
 * 新しい利用者・既存かどうかも分からない時は候補なし（`'none'`）。
 *
 * **利用者が選んだ時だけ保存する**（`shouldPersistHome`）。'legacy' の 'JPY' は選んだ値ではないので保存しない。
 * 既存の旅行の `target_currency` は一切書き換えない（この値は次に作る旅行の既定になるだけ）。
 */
import { isCurrencyCode, type CurrencyCode } from '@/constants/currencies';

/** kv のキー（設計書 §3-1。値は通貨コードの文字列） */
export const HOME_CURRENCY_KEY = 'home_currency_v1';

/** Web の localStorage のキー（設計書 §3-1） */
export const HOME_CURRENCY_WEB_KEY = 'travelrate:home_currency_v1';

/**
 * 'undetermined'：読み込みが期限までに返らなかった・失敗した（既存の利用者かどうかが分からない）。
 * 'none'（新しい利用者で候補なし）と違い、**利用者が選んでも既定として保存しない**（既存の円の利用者の画面を変えない）。
 */
export type DefaultHomeSource = 'stored' | 'legacy' | 'device' | 'none' | 'unreadable' | 'undetermined';

export interface DefaultHome {
  /** 既定の基準通貨（候補を含む）。候補なしは null */
  home: CurrencyCode | null;
  source: DefaultHomeSource;
}

export interface DefaultHomeInput {
  /** 保存された値（kv から読んだ文字列。読めなかった時は null） */
  stored: unknown;
  /** 既存の利用者か（`hasAnyTripData`：旅行〈アーカイブ済みを含む〉か記録が1件でもある） */
  hasExistingData: boolean;
  /** 端末の地域の通貨（`DeviceLocale.currencyCode`。Web・読めない時は null） */
  deviceCurrency: unknown;
}

/** 保存された値 → 通貨コード。表に無い値（壊れた値・版を戻した後の値）は null（次の段へ進む） */
export function parseStoredHomeCurrency(raw: unknown): CurrencyCode | null {
  return isCurrencyCode(raw) ? raw : null;
}

/** 端末の地域の通貨の文字列 → 通貨コード。前後の空白を除いて大文字にそろえ、表に無ければ null */
export function deviceCurrencyToHome(raw: unknown): CurrencyCode | null {
  if (typeof raw !== 'string') return null;
  const code = raw.trim().toUpperCase();
  return isCurrencyCode(code) ? code : null;
}

export function resolveDefaultHome(input: DefaultHomeInput): DefaultHome {
  const stored = parseStoredHomeCurrency(input.stored);
  if (stored != null) return { home: stored, source: 'stored' };
  if (input.hasExistingData) return { home: 'JPY', source: 'legacy' };
  const device = deviceCurrencyToHome(input.deviceCurrency);
  if (device != null) return { home: device, source: 'device' };
  return { home: null, source: 'none' };
}

/**
 * 旅行の作成画面で基準通貨を選ぶ行を出すか。**既存の利用者で何も選んでいない（'legacy'）時は出さない**
 * （今の作成画面と同じ形のまま・基準通貨は 'JPY'）。保存した値がある・新しい利用者（候補あり・なし）・保存先が読めなかった・
 * 読み込みが期限までに返らなかった（'undetermined'）時は出す。
 */
export function shouldShowHomeChooser(source: DefaultHomeSource): boolean {
  return source !== 'legacy';
}

/**
 * 旅行を作った後に、選んだ基準通貨を既定として保存するか（**利用者が選んだ時だけ書く**）。
 * - 'stored'：保存した値と違う通貨を選んだ時だけ（同じなら書かない）
 * - 'device'・'none'：新しい利用者が最初の旅行で選んだ（候補のまま作った場合も選んだものとみなす）ので保存する
 * - 'legacy'：選んでいない 'JPY' は保存しない。'JPY' 以外を選べた（設定で選んだ後は 'stored' になるので通常は起きない）時だけ保存する
 * - 'unreadable'：'legacy' と同じ（選んでいない 'JPY' は保存しない。違う通貨を選んだ時だけ保存する）
 * - 'undetermined'：**保存しない**（期限が来た・読み込みが失敗した。既存の利用者かどうかが分からないまま、既存の円の利用者が
 *   「選んでください」の状態で円を選んでも既定として残さない。選んだ通貨はその旅行の基準通貨として使うだけ）
 * 通貨の表に無い値は保存しない。
 */
export function shouldPersistHome(input: { source: DefaultHomeSource; resolved: CurrencyCode | null; chosen: unknown }): boolean {
  if (!isCurrencyCode(input.chosen)) return false;
  switch (input.source) {
    case 'stored':
    case 'legacy':
    case 'unreadable':
      return input.chosen !== input.resolved;
    case 'device':
    case 'none':
      return true;
    case 'undetermined':
      return false;
  }
}

/** 設定の画面で基準通貨を選んで保存した後に出す既定。**保存できた時だけ**選んだ通貨に替え、失敗した時は今の表示のまま（成功に見せない） */
export function defaultHomeAfterSave(saved: boolean, code: CurrencyCode, current: DefaultHome | null): DefaultHome | null {
  return saved ? { home: code, source: 'stored' } : current;
}

export interface DefaultHomeSources {
  /** 保存した既定の基準通貨（読めない時は null を返す） */
  getStored: () => Promise<unknown>;
  /** 既存の利用者か。読み込みに失敗したら投げてよい（保存した値も無ければ候補なしにする） */
  hasAnyTripData: () => Promise<boolean>;
  /** 端末の地域の通貨（`DeviceLocale.currencyCode`。Web・読めない時は null） */
  deviceCurrency: () => unknown;
}

/**
 * 保存先から読んで `resolveDefaultHome` へ渡す（画面から呼ぶ入口）。
 * 保存した値も既存の利用者かの判定も取れなかった時は、新しい利用者とも既存の利用者とも決められないので**候補なし**にする
 * （'JPY' を黙って選ばない。保存した値があればそれを使う）。
 */
export async function loadDefaultHomeWith(sources: DefaultHomeSources): Promise<DefaultHome> {
  let stored: unknown = null;
  let storedUnreadable = false;
  try {
    stored = await sources.getStored();
  } catch {
    stored = null;
    storedUnreadable = true; // 「保存なし」ではなく「読めなかった」
  }
  let hasExistingData: boolean | null;
  try {
    hasExistingData = await sources.hasAnyTripData();
  } catch {
    hasExistingData = null;
  }
  let deviceCurrency: unknown = null;
  try {
    deviceCurrency = sources.deviceCurrency();
  } catch {
    deviceCurrency = null;
  }
  if (parseStoredHomeCurrency(stored) == null && hasExistingData == null) return { home: null, source: 'none' };
  if (storedUnreadable && parseStoredHomeCurrency(stored) == null) {
    // 保存した既定があったのに読めなかったかもしれない：既存の利用者は 'JPY' のまま選ぶ行を出す・それ以外は候補なし
    // （端末の地域の通貨を黙って候補にしない）
    return hasExistingData === true ? { home: 'JPY', source: 'unreadable' } : { home: null, source: 'none' };
  }
  return resolveDefaultHome({ stored, hasExistingData: hasExistingData === true, deviceCurrency });
}

/** 旅行の作成画面が既定の基準通貨の読み込みを待つ上限（ミリ秒）。越えたら「選んでください」の状態にする */
export const DEFAULT_HOME_LOAD_DEADLINE_MS = 4000;

/** 旅行の作成画面の基準通貨の状態（読み込み・期限・利用者の選択を1つにまとめる。`reduceHomeLoad` が変える） */
export interface HomeLoadState {
  home: CurrencyCode | null;
  source: DefaultHomeSource;
  /** 読み込みが終わった（結果が届いた・期限が来た・失敗した）か。それまでは今と同じ形（'JPY'・'legacy'）で出し、作成は押せない */
  loaded: boolean;
  /** この画面で利用者が選んだ基準通貨（undefined＝選んでいない） */
  chosen: CurrencyCode | undefined;
}

export const INITIAL_HOME_LOAD_STATE: HomeLoadState = { home: 'JPY', source: 'legacy', loaded: false, chosen: undefined };

export type HomeLoadEvent =
  | { type: 'loaded'; value: DefaultHome }
  | { type: 'failed' }
  | { type: 'deadline' }
  | { type: 'chose'; code: CurrencyCode };

/**
 * 読み込み・期限・利用者の選択で基準通貨の状態を変える（純粋関数。変わらない時は同じ state を返す）。
 * - 'loaded'：期限の前でも**後でも**使う。ただし利用者が**もう選んでいたら使わない**（選んだ後に届いた結果で選択を覆さない）
 * - 'deadline'：まだ何も届いていなければ「選んでください」（候補なし・source 'undetermined'＝選んでも既定として保存しない）
 * - 'failed'：まだ何も届いていなければ同じ 'undetermined'。期限の後の失敗は何も変えない（既に 'undetermined' で、選択も残る）
 * - 'chose'：利用者が選んだ
 * 期限が来た後に届いた結果を使うのは、既存の円の利用者が数秒の遅れで「選んでください」のままにならないようにするため。
 */
export function reduceHomeLoad(state: HomeLoadState, event: HomeLoadEvent): HomeLoadState {
  switch (event.type) {
    case 'loaded':
      if (state.chosen !== undefined) return state;
      return { ...state, home: event.value.home, source: event.value.source, loaded: true };
    case 'failed':
    case 'deadline':
      if (state.loaded) return state;
      return { ...state, home: null, source: 'undetermined', loaded: true };
    case 'chose':
      return state.chosen === event.code ? state : { ...state, chosen: event.code };
  }
}

/**
 * 読み込みを始め、結果を `onEvent` へ渡す。期限（`deadlineMs`）までに終わらなければ先に 'deadline' を渡し、
 * 結果は**遅れて届いても** 'loaded'（失敗は 'failed'）として渡す（使うかは `reduceHomeLoad` が決める）。
 * 戻り値の関数を呼ぶと、以後は何も渡さない（画面を閉じた時）。
 */
export function watchDefaultHomeLoad(
  load: () => Promise<DefaultHome>,
  onEvent: (event: HomeLoadEvent) => void,
  deadlineMs: number = DEFAULT_HOME_LOAD_DEADLINE_MS,
): () => void {
  let stopped = false;
  const emit = (event: HomeLoadEvent) => {
    if (!stopped) onEvent(event);
  };
  const timer = setTimeout(() => emit({ type: 'deadline' }), deadlineMs);
  Promise.resolve()
    .then(load)
    .then(
      (value) => {
        clearTimeout(timer);
        emit({ type: 'loaded', value });
      },
      () => {
        clearTimeout(timer);
        emit({ type: 'failed' });
      },
    );
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
