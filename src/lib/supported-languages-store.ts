/**
 * 端末の翻訳の対応言語を覚える入れ物（GX-09 U3・設計書 §4-2）。最初の読みは1回だけ。
 * 判断（一覧の読み替え・訳先の決定・**読み直すか**）は `translation-plan-core.ts` にある。ここは「読む・覚える・知らせる」だけ。
 * 読み取りの関数は引数で受け取る（画面・native を import しないので node:test で実行できる）。
 * 時刻も引数で受け取る（返らない読みの試験のため。既定は単調に進む時計 `monotonicNow`）。
 */
import { hasStalled, monotonicNow } from '@/lib/monotonic-clock';
import { supportedFromEnvironment, type SupportedLanguagesSnapshot, type TranslationEnvironmentLike } from '@/lib/translation-plan-core';

/**
 * 進行中の読みがこの時間を超えて返っていない時、その読みは「返らない」とみなす（1か所の定数）。
 * 次に画面を開いた時の `reloadIfNeeded` が、その読みを待たずに新しい読みを始められるようにする（端末の読みが返らないままだと、
 * そのセッションの間ずっと読み込み中になる＝変更前の「開くたびに読み直す」より後戻りになるため）。
 */
export const SUPPORTED_LANGUAGES_READ_STALL_MS = 10_000;

export type SupportedLanguagesStore = {
  /** 今の状態。変わるまで同じ参照を返す（useSyncExternalStore の条件） */
  getSnapshot(): SupportedLanguagesSnapshot;
  subscribe(listener: () => void): () => void;
  /** 読み込みを始める。何度呼んでも最初の読みは1回だけ（同じ Promise を返す）。失敗しても例外を投げず、null の一覧で ready になる */
  load(): Promise<SupportedLanguagesSnapshot>;
  /**
   * 覚えた結果が `should` を満たす時だけ、もう1回読む（翻訳タブを開いた時。失敗・一覧が空の時の読み直し）。
   * 読みの最中（最初の読み・読み直し）は重ねず、その読みの結果を待つ。読み直しの間も今の状態（ready のまま）を変えない
   * ＝表示 ja の翻訳を止めない。読み直しの結果が今と同じなら、状態の参照も通知も変えない。まだ読んでいなければ `load()` と同じ。
   * 読みが `SUPPORTED_LANGUAGES_READ_STALL_MS` を超えて返っていない時は、その読みを捨てて新しい読み（新しい世代）を始める
   * （読めた一覧がある時は、`should` が真の時だけ）。古い読みが後から返っても、新しい読みの結果を上書きしない
   */
  reloadIfNeeded(should: (snapshot: SupportedLanguagesSnapshot) => boolean): Promise<SupportedLanguagesSnapshot>;
};

const LOADING_SNAPSHOT: SupportedLanguagesSnapshot = { ready: false, supported: null, environment: null };

function sameEnvironment(a: TranslationEnvironmentLike | null, b: TranslationEnvironmentLike | null): boolean {
  if (a == null || b == null) return a === b;
  return (
    a.osSupported === b.osSupported &&
    a.supportedLanguages.length === b.supportedLanguages.length &&
    a.supportedLanguages.every((id, index) => id === b.supportedLanguages[index])
  );
}

/** 読めた一覧（OS 対応で一覧が空でない）か。後から返った失敗（読み取りの例外）でこれを捨てない */
function hasUsableList(snapshot: SupportedLanguagesSnapshot): boolean {
  return snapshot.ready && snapshot.environment != null && snapshot.environment.osSupported && snapshot.environment.supportedLanguages.length > 0;
}

export function createSupportedLanguagesStore(
  read: () => Promise<TranslationEnvironmentLike | null | undefined>,
  now: () => number = monotonicNow,
): SupportedLanguagesStore {
  let snapshot: SupportedLanguagesSnapshot = LOADING_SNAPSHOT;
  let pending: Promise<SupportedLanguagesSnapshot> | null = null;
  let reading = false;
  /** 読みの世代。新しい読みを始めるたびに進める。古い世代の読みの結果は捨てる */
  let generation = 0;
  let readStartedAt = 0;
  const listeners = new Set<() => void>();
  // environment：読んだままの値（翻訳タブが OS 非対応・一覧が空を別々に描くため）。読み取りの失敗は null
  const settle = (environment: TranslationEnvironmentLike | null): SupportedLanguagesSnapshot => {
    if (snapshot.ready && sameEnvironment(snapshot.environment, environment)) return snapshot;
    snapshot = { ready: true, supported: supportedFromEnvironment(environment), environment };
    for (const listener of [...listeners]) listener();
    return snapshot;
  };
  const run = (): Promise<SupportedLanguagesSnapshot> => {
    generation += 1;
    const mine = generation;
    reading = true;
    readStartedAt = now();
    return (async () => {
      let environment: TranslationEnvironmentLike | null = null;
      let failed = false;
      try {
        environment = (await read()) ?? null;
      } catch {
        environment = null;
        failed = true;
      }
      // 古い世代（返らないとみなして読み直した後に返った読み）は、新しい読みの結果を上書きしない
      if (mine !== generation) return snapshot;
      reading = false;
      // 読めた一覧は、後から返った読み取りの失敗で捨てない
      if (failed && hasUsableList(snapshot)) return snapshot;
      return settle(environment);
    })();
  };
  const load = (): Promise<SupportedLanguagesSnapshot> => {
    if (pending == null) pending = run();
    return pending;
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
    reloadIfNeeded(should) {
      if (pending == null) return load();
      if (reading) {
        if (!hasStalled(readStartedAt, now(), SUPPORTED_LANGUAGES_READ_STALL_MS)) return pending;
        // 返らない読み：読めた一覧がある時は、読み直しが要る時だけ新しい読みを始める（読めた一覧をそのまま見せる）
        if (snapshot.ready && !should(snapshot)) return Promise.resolve(snapshot);
        pending = run();
        return pending;
      }
      if (!should(snapshot)) return pending;
      pending = run();
      return pending;
    },
  };
}
