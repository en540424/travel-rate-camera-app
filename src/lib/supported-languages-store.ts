/**
 * 端末の翻訳の対応言語を覚える入れ物（GX-09 U3・設計書 §4-2）。最初の読みは1回だけ。
 * 判断（一覧の読み替え・訳先の決定・**読み直すか**）は `translation-plan-core.ts` にある。ここは「読む・覚える・知らせる」だけ。
 * 読み取りの関数は引数で受け取る（画面・native を import しないので node:test で実行できる）。
 */
import { supportedFromEnvironment, type SupportedLanguagesSnapshot, type TranslationEnvironmentLike } from '@/lib/translation-plan-core';

export type SupportedLanguagesStore = {
  /** 今の状態。変わるまで同じ参照を返す（useSyncExternalStore の条件） */
  getSnapshot(): SupportedLanguagesSnapshot;
  subscribe(listener: () => void): () => void;
  /** 読み込みを始める。何度呼んでも最初の読みは1回だけ（同じ Promise を返す）。失敗しても例外を投げず、null の一覧で ready になる */
  load(): Promise<SupportedLanguagesSnapshot>;
  /**
   * 覚えた結果が `should` を満たす時だけ、もう1回読む（翻訳タブを開いた時。失敗・一覧が空の時の読み直し）。
   * 読みの最中（最初の読み・読み直し）は重ねず、その読みの結果を待つ。読み直しの間も今の状態（ready のまま）を変えない
   * ＝表示 ja の翻訳を止めない。読み直しの結果が今と同じなら、状態の参照も通知も変えない。まだ読んでいなければ `load()` と同じ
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

export function createSupportedLanguagesStore(read: () => Promise<TranslationEnvironmentLike | null | undefined>): SupportedLanguagesStore {
  let snapshot: SupportedLanguagesSnapshot = LOADING_SNAPSHOT;
  let pending: Promise<SupportedLanguagesSnapshot> | null = null;
  let reading = false;
  const listeners = new Set<() => void>();
  // environment：読んだままの値（翻訳タブが OS 非対応・一覧が空を別々に描くため）。読み取りの失敗は null
  const settle = (environment: TranslationEnvironmentLike | null): SupportedLanguagesSnapshot => {
    if (snapshot.ready && sameEnvironment(snapshot.environment, environment)) return snapshot;
    snapshot = { ready: true, supported: supportedFromEnvironment(environment), environment };
    for (const listener of [...listeners]) listener();
    return snapshot;
  };
  const run = (): Promise<SupportedLanguagesSnapshot> => {
    reading = true;
    return (async () => {
      let environment: TranslationEnvironmentLike | null = null;
      try {
        environment = (await read()) ?? null;
      } catch {
        environment = null;
      }
      reading = false;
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
      if (reading || !should(snapshot)) return pending;
      pending = run();
      return pending;
    },
  };
}
