/**
 * UX-02 U8b：旅行タブの Pro+ の紹介を×で閉じた旅行（設計 §6-3「×で閉じると、その旅行では再び出さない」）。純粋な部分と保存の入れ物（読み書きの関数は引数）。
 * 保存するのは旅行の id の並び（閉じた順。`MAX_CLOSED_TRIPS` を超えたら古い物から捨てる）だけ。置き場は `trip-intro-closed.ts`。
 *
 * - 読めない・壊れた・書けない時は「閉じていない」とみる。画面では、閉じたら閉じたまま（今の起動の間）
 * - 壊れた中身は、読むだけでは書き換えず、閉じた時に作り直す。**読み取りそのものが失敗する**間は書かない（ほかの旅行の印を消さない）
 * - 書くのは毎回、読み直した中身に「まだ書けていない旅行」を足した物。書けた旅行は持ち続けない。書けなかった旅行は次に閉じた時に一緒に書くので、
 *   その間に全データの削除が在ると書き戻る（全データの削除はアプリを読み直すので、ほぼ届かない。残るのは旅行の id だけ）
 */
export const INTRO_CLOSED_STORAGE_KEY = 'proplus_intro_closed_v1';
export const MAX_CLOSED_TRIPS = 500;
/** これを超える入れ物は壊れた物とみる */
const MAX_STORED_LENGTH = 100_000;

export type IntroClosedKv = {
  get(): Promise<string | null | undefined>;
  set(value: string): Promise<void>;
};

export type IntroClosedSnapshot = {
  /** 最初の読みが終わった（失敗・Web も含む） */
  loaded: boolean;
  closed: ReadonlySet<number>;
};

export type IntroClosedStore = {
  getSnapshot(): IntroClosedSnapshot;
  subscribe(listener: () => void): () => void;
  /** 最初の読みは 1 回だけ。例外を出さない */
  load(): Promise<void>;
  /** この旅行の紹介を閉じる（画面ではすぐ閉じる）。例外を出さない */
  close(tripId: number | null | undefined): Promise<void>;
};

const isTripId = (id: unknown): id is number => typeof id === 'number' && Number.isSafeInteger(id) && id > 0;

/** 保存された文字列を読む。無い・空は空の並び。壊れた入れ物は null */
function parseClosed(raw: unknown): number[] | null {
  if (raw === null || raw === undefined || raw === '') return [];
  if (typeof raw !== 'string' || raw.length > MAX_STORED_LENGTH) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isTripId) : null;
  } catch {
    return null;
  }
}

/** kv が null（Web）は、読まず書かない */
export function createIntroClosedStore(kv: IntroClosedKv | null): IntroClosedStore {
  let snapshot: IntroClosedSnapshot = { loaded: false, closed: new Set() };
  let loading: Promise<void> | null = null;
  let writes: Promise<void> = Promise.resolve();
  /** 閉じたが、まだ書けていない旅行（閉じた順） */
  const pending = new Set<number>();
  const listeners = new Set<() => void>();
  const publish = (loaded: boolean, add: Iterable<number>) => {
    snapshot = { loaded, closed: new Set([...snapshot.closed, ...add]) };
    for (const listener of [...listeners]) listener();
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
      loading ??= (async () => {
        let stored: number[] | null = null;
        try {
          stored = kv === null ? [] : parseClosed(await kv.get());
        } catch {
          // 読めない時は「閉じていない」
        }
        publish(true, stored ?? []);
      })();
      return loading;
    },
    close(tripId) {
      if (!isTripId(tripId)) return Promise.resolve();
      publish(snapshot.loaded, [tripId]);
      if (kv === null) return Promise.resolve();
      pending.add(tripId);
      writes = writes
        .then(async () => {
          const stored = parseClosed(await kv.get()) ?? [];
          const added = [...pending];
          const next = [...stored.filter((id) => !pending.has(id)), ...added].slice(-MAX_CLOSED_TRIPS);
          await kv.set(JSON.stringify(next));
          for (const id of added) pending.delete(id);
          publish(snapshot.loaded, next);
        })
        .catch(() => undefined);
      return writes;
    },
  };
}
