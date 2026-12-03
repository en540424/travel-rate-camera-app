/**
 * 旅行ごとの「現地の言語」の選択（GX-09 U8・設計書 §2-3・§4-5・§6 の U8 の行）。純粋な部分と、保存の入れ物（読み書きの関数は引数）。
 *
 * - 保存するのは **旅行の id → 言語のコード** だけ（翻訳の内容・原文は保存しない）。置き場は `expo-sqlite/kv-store` の
 *   `translation_local_language_v1`（`travelrate.db`・schema・migration には触れない。実際の読み書きは `trip-local-language-preferences.ts`）
 * - **表示 ja × 今の7通貨（legacy）では、選択も案内も出さない・kv を読まない・書かない**。`SHOW_MULTILINGUAL_UI || DEV_MULTILINGUAL_PREVIEW`
 *   が偽の間も何もしない（`active` を引数で受け取る。フラグの値はここでは持たない）
 * - 読み込みは壊れた入れ物（壊れた JSON・配列・null・型の違う値・非常に大きい入れ物）で例外を出さず、空に戻る。
 *   選んだ言語は、その旅行の現地の言語の表（`CURRENCY_LOCAL_LANGUAGES[L]`）にある時だけ使う（表に無い言語コードは未選択に戻る）
 * - 保存の失敗・削除の失敗は例外にしない（選択は今の起動の間だけ効く／削除の失敗で今の処理を失敗にしない）
 */
import type { CurrencyCode } from '@/constants/currencies';
import type { AppLanguage } from '@/i18n/i18n-core';
import {
  CURRENCY_LOCAL_LANGUAGES,
  offersLocalLanguageChoice,
  resolveTranslationPlan,
  type TranslationLanguage,
  type TranslationPlan,
} from '@/lib/translation-plan-core';

export const LOCAL_LANGUAGE_STORAGE_KEY = 'translation_local_language_v1';
/** 入れ物の文字数の上限（これを超える入れ物は読まずに空へ戻す） */
export const MAX_STORED_LENGTH = 100_000;
/** 覚える旅行の数の上限（超えたら古い選択から捨てる） */
export const MAX_STORED_TRIPS = 500;

export type LocalLanguageMap = ReadonlyMap<string, string>;
const EMPTY_MAP: LocalLanguageMap = new Map();

const TRIP_KEY = /^[0-9]{1,15}$/;
const LANGUAGE_CODE = /^[A-Za-z]{2,3}(?:-[A-Za-z]{2,4})?$/;

/** 旅行の id を入れ物のキーにする。整数でない・負の値・null は null（保存も読みもしない） */
export function tripKey(tripId: number | null | undefined): string | null {
  if (typeof tripId !== 'number' || !Number.isSafeInteger(tripId) || tripId < 0) return null;
  return String(tripId);
}

/** 保存された文字列を読む。壊れた物は何があっても空（例外を出さない）。キーは数字だけ・値は言語コードの形だけ採る */
export function parseLocalLanguageMap(raw: unknown): LocalLanguageMap {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > MAX_STORED_LENGTH) return EMPTY_MAP;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return EMPTY_MAP;
  }
  if (parsed == null || typeof parsed !== 'object' || Array.isArray(parsed)) return EMPTY_MAP;
  const map = new Map<string, string>();
  for (const key of Object.keys(parsed)) {
    if (map.size >= MAX_STORED_TRIPS) break;
    if (!TRIP_KEY.test(key)) continue;
    const value = (parsed as Record<string, unknown>)[key];
    if (typeof value !== 'string' || !LANGUAGE_CODE.test(value)) continue;
    map.set(key, value);
  }
  return map;
}

/** 入れ物へ書く文字列（言語のコードだけ。翻訳の内容は入らない） */
export function serializeLocalLanguageMap(map: LocalLanguageMap): string {
  const object: Record<string, string> = {};
  for (const [key, value] of map) object[key] = value;
  return JSON.stringify(object);
}

/** その旅行で選んだ現地の言語。表に無い言語コード・旅行の id が無い・表の言語が1つだけの通貨は null（未選択） */
export function chosenLocalLanguage(map: LocalLanguageMap, tripId: number | null | undefined, local: CurrencyCode): TranslationLanguage | null {
  const key = tripKey(tripId);
  if (key == null) return null;
  const languages = CURRENCY_LOCAL_LANGUAGES[local];
  if (languages == null || languages.length < 2) return null;
  const code = map.get(key);
  if (code == null) return null;
  return languages.includes(code as TranslationLanguage) ? (code as TranslationLanguage) : null;
}

/** 選択を足した新しい入れ物。旅行の id・言語コードの形が不正なら今のまま。上限を超えたら古い物から捨てる。元は変えない */
export function withTripLanguage(map: LocalLanguageMap, tripId: number | null | undefined, code: string): LocalLanguageMap {
  const key = tripKey(tripId);
  if (key == null || typeof code !== 'string' || !LANGUAGE_CODE.test(code)) return map;
  if (map.get(key) === code) return map;
  const next = new Map(map);
  next.delete(key);
  next.set(key, code);
  while (next.size > MAX_STORED_TRIPS) {
    const oldest = next.keys().next().value;
    if (oldest === undefined) break;
    next.delete(oldest);
  }
  return next;
}

/** その旅行の行を除いた新しい入れ物（無ければ今のまま） */
export function withoutTrip(map: LocalLanguageMap, tripId: number | null | undefined): LocalLanguageMap {
  const key = tripKey(tripId);
  if (key == null || !map.has(key)) return map;
  const next = new Map(map);
  next.delete(key);
  return next;
}

// MARK: - 出すか・読むか

/** 現地の言語の選択を使えるか（`SHOW_MULTILINGUAL_UI || DEV_MULTILINGUAL_PREVIEW`）。偽の間は読まない・書かない・出さない */
export function localLanguageFeatureActive(flags: { showMultilingualUi: boolean; devPreview: boolean }): boolean {
  return flags.showMultilingualUi || flags.devPreview;
}

/** 入れ物を読む必要があるか。general の計画で、現地の言語が2つ以上、旅行がある時だけ（legacy・旅行なし・フラグが偽は読まない） */
export function localLanguageWanted(plan: TranslationPlan | null, tripId: number | null | undefined, active: boolean): boolean {
  if (!active || plan == null || plan.kind !== 'general') return false;
  return plan.languages.length >= 2 && tripKey(tripId) != null;
}

/** hook が使う：入れ物を読む必要があるか（訳先が決まった画面の、旅行の現地通貨と訳先から決めた計画で `localLanguageWanted`） */
export function localLanguageNeeded(input: {
  local: CurrencyCode | null;
  language: string | null;
  decided: boolean;
  tripId: number | null | undefined;
  active: boolean;
}): boolean {
  if (!input.decided || input.local == null || input.language == null) return false;
  return localLanguageWanted(resolveTranslationPlan(input.local, input.language as TranslationLanguage), input.tripId, input.active);
}

/** hook が使う：画面の翻訳の状態へ渡す選択（読む必要がない＝未選択・読み込み中は pending） */
export function localLanguageState(input: {
  wanted: boolean;
  loaded: boolean;
  map: LocalLanguageMap;
  tripId: number | null | undefined;
  local: CurrencyCode | null;
}): { chosen: string | null; pending: boolean } {
  if (!input.wanted) return { chosen: null, pending: false };
  if (!input.loaded) return { chosen: null, pending: true };
  return { chosen: input.local == null ? null : chosenLocalLanguage(input.map, input.tripId, input.local), pending: false };
}

export type LocalLanguageChoice = {
  /** 選べる言語（その旅行の現地の言語の表。並びは表のまま） */
  choices: readonly TranslationLanguage[];
  /** 今選んでいる言語（未選択は null） */
  chosen: TranslationLanguage | null;
  /** 「現地の言語を選ぶ」の案内（`offersLocalLanguageChoice`）か。偽でも未選択なら選べる */
  guidance: boolean;
};

/** 画面に出す選択の行。出さない時は null（legacy・旅行なし・現地の言語が1つ・フラグが偽） */
export function localLanguageChoice(plan: TranslationPlan | null, tripId: number | null | undefined, active: boolean): LocalLanguageChoice | null {
  if (!localLanguageWanted(plan, tripId, active) || plan == null || plan.kind !== 'general') return null;
  return { choices: plan.languages, chosen: plan.chosen, guidance: offersLocalLanguageChoice(plan) };
}

/**
 * 旅行の削除・データの全削除の時に、入れ物の行を消してよいか。`active` が偽・legacy（表示 ja × 今の7通貨）なら何もしない
 * （今の利用者は入れ物に一切触れない）。L が分からない時（全削除）は `active` だけで決める
 */
export function localLanguageForgetAllowed(input: { active: boolean; display: AppLanguage; local: CurrencyCode | null }): boolean {
  if (!input.active) return false;
  if (input.local == null) return true;
  return resolveTranslationPlan(input.local, input.display as TranslationLanguage).kind !== 'legacy';
}

// MARK: - 入れ物（読み書きの関数は引数）

/** 1つのキーの読み書き（`expo-sqlite/kv-store` の `Storage` を包む。node の試験では偽物を渡す） */
export type LocalLanguageKv = {
  get(): Promise<string | null | undefined>;
  set(value: string): Promise<void>;
  remove(): Promise<void>;
};

export type LocalLanguageSnapshot = { loaded: boolean; map: LocalLanguageMap };

export type TripLocalLanguageStore = {
  getSnapshot(): LocalLanguageSnapshot;
  subscribe(listener: () => void): () => void;
  /** 最初の読みは1回だけ。失敗しても例外を出さず、空で loaded になる */
  load(): Promise<LocalLanguageSnapshot>;
  /** 選択を覚える（今の起動の間はすぐ効く）。保存に失敗しても例外を出さない */
  choose(tripId: number | null | undefined, code: string): Promise<void>;
  /** その旅行の行を消す。失敗しても例外を出さない（今の処理を失敗にしない） */
  forget(tripId: number | null | undefined): Promise<void>;
  /** 全部の行を消す（入れ物のキーごと）。読まない。失敗しても例外を出さない */
  forgetAll(): Promise<void>;
};

/** kv が null（Web など置き場を作らない所）は、読まず書かず、空の loaded を返す */
export function createTripLocalLanguageStore(kv: LocalLanguageKv | null): TripLocalLanguageStore {
  let snapshot: LocalLanguageSnapshot = { loaded: false, map: EMPTY_MAP };
  let loading: Promise<LocalLanguageSnapshot> | null = null;
  let writes: Promise<void> = Promise.resolve();
  /** 全削除のたびに進める。読んでいる最中に全削除された時、後から返った古い読みで消した行を戻さない */
  let epoch = 0;
  const listeners = new Set<() => void>();
  const publish = (next: LocalLanguageSnapshot) => {
    snapshot = next;
    for (const listener of [...listeners]) listener();
  };
  /** 書きは順に1つずつ。そのとき一番新しい入れ物を書く（古い選択で上書きしない）。空なら行ごと消す */
  const persist = (): Promise<void> => {
    if (kv == null) return Promise.resolve();
    writes = writes
      .then(async () => {
        if (snapshot.map.size === 0) await kv.remove();
        else await kv.set(serializeLocalLanguageMap(snapshot.map));
      })
      .catch(() => undefined);
    return writes;
  };
  const load = (): Promise<LocalLanguageSnapshot> => {
    if (loading == null) {
      loading = (async () => {
        let map: LocalLanguageMap = EMPTY_MAP;
        const startedEpoch = epoch;
        if (kv != null) {
          try {
            map = parseLocalLanguageMap(await kv.get());
          } catch {
            map = EMPTY_MAP;
          }
        }
        // 読んでいる間に全削除された時は、読んだ物を捨てる（消した行を戻さない）
        publish({ loaded: true, map: startedEpoch === epoch ? map : snapshot.map });
        return snapshot;
      })();
    }
    return loading;
  };
  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    load,
    async choose(tripId, code) {
      try {
        await load();
        const next = withTripLanguage(snapshot.map, tripId, code);
        if (next === snapshot.map) return;
        publish({ loaded: true, map: next });
        await persist();
      } catch {
        // 保存できなくても、選んだ言語は今の起動の間は効く
      }
    },
    async forget(tripId) {
      try {
        await load();
        const next = withoutTrip(snapshot.map, tripId);
        if (next === snapshot.map) return;
        publish({ loaded: true, map: next });
        await persist();
      } catch {
        // 消せなくても、今の削除の処理は失敗にしない
      }
    },
    async forgetAll() {
      try {
        epoch += 1;
        loading = loading ?? Promise.resolve(snapshot);
        publish({ loaded: true, map: EMPTY_MAP });
        if (kv == null) return;
        writes = writes
          .then(() => kv.remove())
          .then(() => undefined)
          .catch(() => undefined);
        await writes;
      } catch {
        // 消せなくても、今の削除の処理は失敗にしない
      }
    },
  };
}
