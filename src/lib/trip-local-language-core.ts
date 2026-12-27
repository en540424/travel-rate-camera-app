/**
 * 旅行ごとの「現地の言語」の選択（GX-09 U8・設計書 §2-3・§4-5・§6 の U8 の行）。純粋な部分と、保存の入れ物（読み書きの関数は引数）。
 *
 * - 保存するのは **旅行の id → 言語のコード** だけ（翻訳の内容・原文は保存しない）。置き場は `expo-sqlite/kv-store` の
 *   `translation_local_language_v1`（`travelrate.db`・schema・migration には触れない。実際の読み書きは `trip-local-language-preferences.ts`）
 * - **表示 ja × 今の7通貨（legacy）では、選択も案内も出さない・kv を読まない・書かない**。`SHOW_MULTILINGUAL_UI || DEV_MULTILINGUAL_PREVIEW`
 *   が偽の間も何もしない（`active` を引数で受け取る。フラグを見る所は `trip-local-language-flag.ts` の1か所）
 * - 読み込みは壊れた入れ物（壊れた JSON・配列・null・非常に大きい入れ物）で例外を出さず、画面は未選択に戻る。選んだ時だけ作り直す
 *   （メモリに良い写しが在ればそれを元にする）。**読み取りそのものが失敗した**（例外）時は上書きしない
 * - 型の違う値の行は使わないが、ほかの旅行の選択・削除では生のまま残す。完全削除した旅行の値は、書き戻さない
 *   選んだ言語は、その旅行の現地の言語の表（`CURRENCY_LOCAL_LANGUAGES[L]`）にある時だけ使う（表に無い言語コードは未選択に戻る）
 * - 保存の失敗は例外にしない（選択は今の起動の間だけ効く）
 * - 旅行のアーカイブ・記録の全削除では選択を消さない（旅行は残る・アーカイブは元に戻せる。2026-12-04・検品の反映）。旅行の完全削除は `remove` で 1 行だけ消す
 * - 読みが返らない時（`LOCAL_LANGUAGE_READ_STALL_MS`）は、選択なし（選ぶ前と同じ）として進め、後から返った読みを採る
 */
import type { CurrencyCode } from '@/constants/currencies';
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
/** 覚える旅行の数の上限（超えたら旅行の id が小さい物＝古い旅行から捨てる。読む時も書く時も同じ決め） */
export const MAX_STORED_TRIPS = 500;
/**
 * 入れ物の読みがこの時間を超えて返らない時は、「選択なし」として進める（1か所の定数。単位 E の `SUPPORTED_LANGUAGES_READ_STALL_MS` とは別）。
 * 読みが返らないままだと、多言語の旅行がそのセッションの間ずっと読み込み中（翻訳しない）になるため。
 */
export const LOCAL_LANGUAGE_READ_STALL_MS = 10_000;

export type LocalLanguageMap = ReadonlyMap<string, string>;
const EMPTY_MAP: LocalLanguageMap = new Map();

const TRIP_KEY = /^[0-9]{1,15}$/;
const LANGUAGE_CODE = /^[A-Za-z]{2,3}(?:-[A-Za-z]{2,4})?$/;

/** 旅行の id を入れ物のキーにする。整数でない・負の値・null は null（保存も読みもしない） */
export function tripKey(tripId: number | null | undefined): string | null {
  if (typeof tripId !== 'number' || !Number.isSafeInteger(tripId) || tripId < 0) return null;
  return String(tripId);
}

/** 入れ物として読めるか（無い・空は読める。長すぎる・JSON でない・オブジェクトでない物は読めない＝中の旅行の行が分からない） */
export function isReadableLocalLanguage(raw: unknown): boolean {
  if (raw === null || raw === undefined || raw === '') return true;
  if (typeof raw !== 'string' || raw.length > MAX_STORED_LENGTH) return false;
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed);
  } catch {
    return false;
  }
}

/** 旅行の行のうち、使えない形の物（書く時に生のまま残す）。旅行の行かどうかは JSON のままのキーで決める */
type OtherRows = ReadonlyMap<string, unknown>;

/** 旅行の行を JSON のままで取り出す。読めない入れ物は null */
function tripRows(raw: unknown): Map<string, unknown> | null {
  if (!isReadableLocalLanguage(raw)) return null;
  const parsed = typeof raw === 'string' && raw !== '' ? (JSON.parse(raw) as object) : {};
  return new Map(Object.entries(parsed).filter(([key]) => TRIP_KEY.test(key)));
}

function otherRows(rows: ReadonlyMap<string, unknown>): Map<string, unknown> {
  return new Map([...rows].filter(([, value]) => typeof value !== 'string' || !LANGUAGE_CODE.test(value)));
}

/** 使える行と残す行を合わせて書く。長さの上限を超える時は、残す行を捨てる（超えたまま書くと入れ物ごと読めなくなる） */
function serializeRows(map: LocalLanguageMap, others: OtherRows): string {
  const text = JSON.stringify(Object.fromEntries([...others, ...map]));
  return text.length <= MAX_STORED_LENGTH ? text : serializeLocalLanguageMap(map);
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
    if (!TRIP_KEY.test(key)) continue;
    const value = (parsed as Record<string, unknown>)[key];
    if (typeof value !== 'string' || !LANGUAGE_CODE.test(value)) continue;
    map.set(key, value);
  }
  return trimToLimit(map);
}

/**
 * 上限（`MAX_STORED_TRIPS`）を超えた分を、旅行の id が小さい物（古い旅行）から捨てる。
 * 入れ物は JSON の数字のキーで書かれ、読み戻すと id の昇順に並ぶので、「書く時」と「読み戻す時」で同じ決めになるよう、順番ではなく id で決める。
 * `keep`（今選んだ旅行のキー）は捨てない（ほかの旅行を id の小さい物から捨てる）。書く側で上限に収めるので、書いた500行を読み戻すと同じ500行になる
 */
function trimToLimit(map: Map<string, string>, keep: string | null = null): Map<string, string> {
  const excess = map.size - MAX_STORED_TRIPS;
  if (excess <= 0) return map;
  const oldest = [...map.keys()].filter((key) => key !== keep).sort((a, b) => Number(a) - Number(b));
  for (const key of oldest.slice(0, excess)) map.delete(key);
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

/** 選択を足した新しい入れ物。旅行の id・言語コードの形が不正なら今のまま。上限を超えたら、今選んだ旅行以外を id の小さい物から捨てる（読み戻す時と同じ決め）。元は変えない */
export function withTripLanguage(map: LocalLanguageMap, tripId: number | null | undefined, code: string): LocalLanguageMap {
  const key = tripKey(tripId);
  if (key == null || typeof code !== 'string' || !LANGUAGE_CODE.test(code)) return map;
  if (map.get(key) === code) return map;
  const next = new Map(map);
  next.set(key, code);
  return trimToLimit(next, key);
}

// MARK: - 出すか・読むか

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

/** hook が使う：画面の翻訳の状態へ渡す選択（読む必要がない＝未選択・読み込み中は pending・読みが返らない間は、選んだ物だけ（無ければ未選択）で進める） */
export function localLanguageState(input: {
  wanted: boolean;
  loaded: boolean;
  /** 読みが `LOCAL_LANGUAGE_READ_STALL_MS` を超えて返っていない（選択なしとして進める） */
  stalled: boolean;
  map: LocalLanguageMap;
  tripId: number | null | undefined;
  local: CurrencyCode | null;
}): { chosen: string | null; pending: boolean } {
  if (!input.wanted) return { chosen: null, pending: false };
  if (!input.loaded && !input.stalled) return { chosen: null, pending: true };
  return { chosen: input.local == null ? null : chosenLocalLanguage(input.map, input.tripId, input.local), pending: false };
}

export type LocalLanguageChoice = {
  /** 選べる言語（その旅行の現地の言語の表。並びは表のまま） */
  choices: readonly TranslationLanguage[];
  /** 今選んでいる言語（未選択は null） */
  chosen: TranslationLanguage | null;
  /** 「現地の言語を選ぶ」の案内（`offersLocalLanguageChoice`）か。偽でも未選択なら選べる */
  guidance: boolean;
  /** 行く国・地域からの候補を出している（利用者の選択ではない・保存していない）。`trip-region-language-core.ts` が付ける */
  fromRegions?: true;
};

/** 画面に出す選択の行。出さない時は null（legacy・旅行なし・現地の言語が1つ・フラグが偽） */
export function localLanguageChoice(plan: TranslationPlan | null, tripId: number | null | undefined, active: boolean): LocalLanguageChoice | null {
  if (!localLanguageWanted(plan, tripId, active) || plan == null || plan.kind !== 'general') return null;
  return { choices: plan.languages, chosen: plan.chosen, guidance: offersLocalLanguageChoice(plan) };
}

// MARK: - 入れ物（読み書きの関数は引数）

/** 1つのキーの読み書き（`expo-sqlite/kv-store` の `Storage` を包む。node の試験では偽物を渡す）。1 行の削除は書き直し */
export type LocalLanguageKv = {
  get(): Promise<string | null | undefined>;
  set(value: string): Promise<void>;
  /** キーごと消す（壊れた入れ物の時の、旅行の完全な削除だけが使う） */
  remove(): Promise<void>;
};

export type LocalLanguageSnapshot = {
  /** 最初の読みが終わった（失敗・Web も含む） */
  loaded: boolean;
  /** 読みが `LOCAL_LANGUAGE_READ_STALL_MS` を超えて返っていない。読みが終わるまで true のまま（終わると false） */
  stalled: boolean;
  map: LocalLanguageMap;
  /** `read`＝最後の読み取りそのものが失敗した（上書きしない）。`broken`＝読めたが中身が壊れている（選ぶと作り直す） */
  problem: 'read' | 'broken' | null;
  /** 行は在るが形が違う旅行（「まだ入れていない」と分ける。選べば置き換わる） */
  brokenTrips: ReadonlySet<string>;
};

export type TripLocalLanguageStore = {
  getSnapshot(): LocalLanguageSnapshot;
  subscribe(listener: () => void): () => void;
  /** 最初の読みは1回だけ。失敗しても例外を出さず、空で loaded になる。読みが返らない間は、一定の時間の後に stalled になる */
  load(): Promise<LocalLanguageSnapshot>;
  /**
   * 選択を覚える（今の起動の間はすぐ効く。読みの終わりを待たない）。読みが終わっていない間の選択は、読めた物に重ねる
   * （読みが返ってきても選択は消えない・古い読みで上書きされない）。保存は読みの終わりの後、順に1つずつ。失敗しても例外を出さない。
   * 保存できなかった時だけ false（書けていない間は、同じ言語の選び直しでもう一度書く）
   */
  choose(tripId: number | null | undefined, code: string): Promise<boolean>;
  /**
   * その旅行の 1 行を消す（旅行の完全削除。H-X32）。今の起動の写しと kv の両方から外し、**kv を読み直して無い事を確かめられたら true**。
   * kv を読めない（例外）時は何も書かず false（ほかの旅行の行を消さない）。**中身が壊れている**時は、メモリに良い写しが在れば
   * その行を除いて書き戻し、無ければキーを丸ごと消す（消せなければ false）。例外は出さない
   */
  remove(tripId: number): Promise<boolean>;
};

/** 一定の時間の後に `callback` を呼ぶ約束（返す関数で取り消す）。時刻の注入のため引数にする（既定は setTimeout） */
export type StallScheduler = (callback: () => void, ms: number) => () => void;
const timeoutScheduler: StallScheduler = (callback, ms) => {
  const id = setTimeout(callback, ms);
  return () => clearTimeout(id);
};

/** kv が null（Web など置き場を作らない所）は、読まず書かず、空の loaded を返す */
export function createTripLocalLanguageStore(kv: LocalLanguageKv | null, schedule: StallScheduler = timeoutScheduler): TripLocalLanguageStore {
  let snapshot: LocalLanguageSnapshot = { loaded: false, stalled: false, map: EMPTY_MAP, problem: null, brokenTrips: new Set() };
  let loading: Promise<LocalLanguageSnapshot> | null = null;
  let writes: Promise<void> = Promise.resolve();
  /** この起動で選んだ物（旅行の id → 言語）。読めた物に重ねる（選択を失わない）。最後の選択が残る */
  const session = new Map<number, string>();
  /** この起動で完全削除した旅行（どの書き込みでも戻さない） */
  const deleted = new Set<string>();
  /** 最後に読めた入れ物の、使えない形の行（書く時に生のまま残す） */
  let others = new Map<string, unknown>();
  /** 入れ物の中身をまだ写しに取り込めていない（kv に他の旅行の選択が残っているかもしれない）。書く前にもう一度読む */
  let readFailed = false;
  /** 最後の書き込みが届いていない */
  let unsaved = false;
  const listeners = new Set<() => void>();
  const publish = (next: Omit<LocalLanguageSnapshot, 'brokenTrips'>) => {
    snapshot = { ...next, brokenTrips: new Set([...others.keys()].filter((key) => !next.map.has(key))) };
    for (const listener of [...listeners]) listener();
  };
  /** 読めた行を写しに取り込み、この起動の選択を重ねる */
  const adopt = (raw: unknown, rows: ReadonlyMap<string, unknown>): LocalLanguageMap => {
    others = otherRows(rows);
    for (const key of deleted) others.delete(key);
    let map = parseLocalLanguageMap(raw);
    for (const [tripId, code] of session) map = withTripLanguage(map, tripId, code);
    if ([...deleted].some((key) => map.has(key))) map = new Map([...map].filter(([key]) => !deleted.has(key)));
    return map;
  };
  /**
   * 書きは読みの終わりの後、順に1つずつ。そのとき一番新しい入れ物を書く（古い選択で上書きしない・読めた他の旅行の行を消さない）。
   * 中身を取り込めていない時は、書く前にもう一度読む：読めたら読めた物にこの起動の選択を重ねて書く／中身が壊れていたら写しから作り直す／
   * 読み取りが失敗する時は書かない（kv に残っている他の旅行の選択を消さない。選択は今の起動の間だけ効く）
   */
  const persist = (): Promise<boolean> => {
    if (kv == null) return Promise.resolve(true);
    const result = writes
      .then(async () => {
        await loading;
        if (readFailed) {
          let again: string | null | undefined;
          try {
            again = await kv.get();
          } catch {
            publish({ ...snapshot, problem: 'read' });
            return false;
          }
          const rows = tripRows(again);
          readFailed = false;
          publish({ ...snapshot, map: rows == null ? snapshot.map : adopt(again, rows), problem: rows == null ? 'broken' : null });
        }
        const text = serializeRows(snapshot.map, others);
        try {
          await kv.set(text);
        } catch (error) {
          // 効いたのに投げる事がある。書けていれば、保存できた扱いにする
          if ((await kv.get()) !== text) throw error;
        }
        if (snapshot.problem != null) publish({ ...snapshot, problem: null });
        return true;
      })
      .catch(() => false);
    writes = result.then((saved) => {
      unsaved = !saved;
    });
    return result;
  };
  const load = (): Promise<LocalLanguageSnapshot> => {
    if (loading == null) {
      loading = (async () => {
        let map: LocalLanguageMap = EMPTY_MAP;
        let problem: LocalLanguageSnapshot['problem'] = null;
        let rows: Map<string, unknown> | null = null;
        let raw: string | null | undefined;
        if (kv != null) {
          const cancel = schedule(() => {
            if (!snapshot.loaded && !snapshot.stalled) publish({ ...snapshot, stalled: true });
          }, LOCAL_LANGUAGE_READ_STALL_MS);
          try {
            raw = await kv.get();
            rows = tripRows(raw);
            if (rows == null) problem = 'broken';
          } catch {
            problem = 'read';
          }
          readFailed = problem != null;
          cancel();
        }
        // 読みが返らない間に選んだ物は、読めた物に重ねる
        if (rows != null) map = adopt(raw, rows);
        else for (const [tripId, code] of session) map = withTripLanguage(map, tripId, code);
        publish({ loaded: true, stalled: false, map, problem });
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
    choose(tripId, code) {
      try {
        void load();
        const key = tripKey(tripId);
        if (key == null || deleted.has(key)) return Promise.resolve(true);
        const next = withTripLanguage(snapshot.map, tripId, code);
        // 同じ言語の選び直しは、前の書き込みが届いていない時だけ書き直す
        // 書き込みや完全削除の最中の選び直しは、それが済んだ後に、届いているかを返す
        if (next === snapshot.map && !(unsaved && snapshot.map.get(key) === code)) return writes.then(() => !unsaved);
        if (tripId != null) session.set(tripId, code);
        publish({ ...snapshot, map: next });
        return persist();
      } catch {
        // 保存できなくても、選んだ言語は今の起動の間は効く
        return Promise.resolve(false);
      }
    },
    remove(tripId) {
      const key = tripKey(tripId);
      if (key == null) return Promise.resolve(false);
      deleted.add(key);
      void load();
      const forget = () => {
        // `session` に残ると、次の保存や読み直しで書き戻る
        session.delete(tripId);
        others.delete(key);
        if (!snapshot.map.has(key) && !snapshot.brokenTrips.has(key)) return;
        const next = new Map(snapshot.map);
        next.delete(key);
        publish({ ...snapshot, map: next });
      };
      forget();
      const result = writes.then(async () => {
        await loading;
        forget(); // 読みの終わりで重ねた分も外す
        if (kv == null) return true;
        const raw = await kv.get();
        const rows = tripRows(raw);
        if (rows != null && !rows.has(key)) return true;
        if (rows != null && readFailed) publish({ ...snapshot, map: adopt(raw, rows), problem: null });
        // 中身が壊れていて、ほかの旅行の良い写しも無い時だけ、キーごと消す（もう誰も読めない中身を端末に残さない）
        const dropKey = rows == null && snapshot.map.size + others.size === 0;
        try {
          if (dropKey) await kv.remove();
          else await kv.set(serializeRows(snapshot.map, others));
        } catch {
          // 効いたのに投げる事がある。下の読み直しで決める
        }
        const left = tripRows(await kv.get());
        if (left == null || left.has(key)) return false;
        readFailed = false;
        if (snapshot.problem != null) publish({ ...snapshot, problem: null });
        return true;
      }).catch(() => false);
      writes = result.then((removed) => {
        // 消せなかった時は、写しが kv に届いていない。次の同じ言語の選び直しで書き直す
        if (!removed) unsaved = true;
      });
      return result;
    },
  };
}
