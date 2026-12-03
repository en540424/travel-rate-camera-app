/**
 * 端末の翻訳の対応言語を1回だけ読んで覚える入れ物（GX-09 U3・設計書 §4-2）。
 * 判断（一覧の読み替え・訳先の決定）は `translation-plan-core.ts` にある。ここは「1回だけ読む・覚える・知らせる」だけ。
 * 読み取りの関数は引数で受け取る（画面・native を import しないので node:test で実行できる）。
 */
import { supportedFromEnvironment, type SupportedLanguagesSnapshot, type TranslationEnvironmentLike } from '@/lib/translation-plan-core';

export type SupportedLanguagesStore = {
  /** 今の状態。変わるまで同じ参照を返す（useSyncExternalStore の条件） */
  getSnapshot(): SupportedLanguagesSnapshot;
  subscribe(listener: () => void): () => void;
  /** 読み込みを始める。何度呼んでも読みは1回だけ（同じ Promise を返す）。失敗しても例外を投げず、null の一覧で ready になる（再試行しない） */
  load(): Promise<SupportedLanguagesSnapshot>;
};

const LOADING_SNAPSHOT: SupportedLanguagesSnapshot = { ready: false, supported: null, environment: null };

export function createSupportedLanguagesStore(read: () => Promise<TranslationEnvironmentLike | null | undefined>): SupportedLanguagesStore {
  let snapshot: SupportedLanguagesSnapshot = LOADING_SNAPSHOT;
  let pending: Promise<SupportedLanguagesSnapshot> | null = null;
  const listeners = new Set<() => void>();
  // environment：読んだままの値（翻訳タブが OS 非対応・一覧が空を別々に描くため）。読み取りの失敗は null
  const settle = (environment: TranslationEnvironmentLike | null): SupportedLanguagesSnapshot => {
    snapshot = { ready: true, supported: supportedFromEnvironment(environment), environment };
    for (const listener of [...listeners]) listener();
    return snapshot;
  };
  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    load() {
      if (pending == null) {
        pending = (async () => {
          try {
            return settle((await read()) ?? null);
          } catch {
            return settle(null);
          }
        })();
      }
      return pending;
    },
  };
}
