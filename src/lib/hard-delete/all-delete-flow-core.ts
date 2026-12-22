/**
 * PX-08：アプリの全データの削除の流れ（HD-06。設計書 `design/px07-08-hard-delete-design-2026-12.md` §3-6〜3-9）。
 * 純粋な流れ：DB・kv・ファイル・Pro+・為替・時計は全部引数の口。利用者に見える文は持たず、画面の状態（`AllDeleteView`）だけを返す。
 *
 * 入口は 2 つ：**画面**（`precheck`・`confirm`＝手順 0〜2。HD-10）と**起動の門**（`start`・`choose`・`onForeground`＝2-1〜11。HD-07）。
 *
 * 決まり：
 * - 削除は、正しい印が在る時だけ。印を `started` に書けて読み直せるまで、何も消さない
 * - `stage: 'requested'` なら何も消えていない。「やめる」はその時だけで、印が無い事を確かめてから開く
 * - 確認より後の旅行・記録が在れば聞く。上限を読めない時は「後の物は無い」と扱わない
 * - 1 回の挑戦ごとに中止の合図を持つ。手順が 30 秒を超えたら合図を立てて失敗の画面にし、遅れて返った処理は先へ進まない。
 *   段階の書き換え（2-3）と SQLite（3）は例外で、出口を出さずに `slow` だけを知らせて返りを待つ
 * - 画面の `confirmed: true` を自分で作るのは、ここ（門）だけ（I-13）
 */
import type { ClearedCheckResult, DeleteAllDbDataResult, IdCeiling, IdCeilingResult } from '../../db/queries/hard-delete';
import type { ProPlusDeletePortName, ResetAllResult } from '../proplus/proplus-engine-core';
import {
  allDataGateAction, clearAllDataDeleteMarker, isPhotoFileName, mayClearAfterFailedConfirmation, readAllDataDeleteMarker,
  stageAfterFailedStageWrite, stageForAllDataConfirmation, writeAllDataDeleteMarker,
  type AllDataDeleteMarker, type AllDataDeleteStage, type MarkerKv, type MarkerRead,
} from './marker-core';
import { photoNameKey, photoNamesInUse } from './photo-names-core';

/** 印の読み取り（3 秒 × 3 回）（§3-9） */
export const ALL_DELETE_MARKER_READ_MS = 3_000;
export const ALL_DELETE_MARKER_READ_TRIES = 3;
/** 門の手順 1 つ（§3-9）。超えたら失敗の画面（2-3 と SQLite は `slow` を知らせるだけ） */
export const ALL_DELETE_STEP_MS = 30_000;
/** 画像のキャッシュ・写しのフォルダー・CSV の掃除（それぞれ） */
export const ALL_DELETE_TEMP_FILES_MS = 10_000;
/** 取引の外になるのを待つ上限：確認の画面（手順 1）と、門 */
export const ALL_DELETE_CEILING_WAIT_MS = 1_000;
export const ALL_DELETE_DB_WAIT_MS = 5_000;
/** `requested` の印を聞かずに流す期限 */
export const ALL_DELETE_FRESH_MS = 120_000;

/** 1 件ずつ消して、1 件ずつ在るかを確かめる物（kv のキー・同意のファイル） */
export type AllDeleteItem = { name: string; remove(): Promise<void>; exists(): Promise<boolean> };

export type AllDeletePorts = {
  /** PX-08 の印の置き場 */
  kv: MarkerKv;
  now: () => Date;
  /** `ms` の後に `callback`。返す関数で取り消す */
  schedule: (callback: () => void, ms: number) => () => void;
  db: {
    ceiling(waitMs: number): Promise<IdCeilingResult>;
    deleteAll(ceiling: IdCeiling, waitMs: number): Promise<DeleteAllDbDataResult>;
    allEmpty(waitMs: number): Promise<ClearedCheckResult>;
    keptNewer(ceiling: IdCeiling, waitMs: number): Promise<ClearedCheckResult>;
    /** 残った記録の `image_uri`（取引の外で読んだ物。読めなければ投げる） */
    imageUris(): Promise<string[]>;
  };
  proPlus: {
    /** 6 ファイルに新しい版・読めない物が無いか */
    scan(): Promise<'clear' | 'newer' | 'unreadable'>;
    /** 新しい版が在るか（読めないファイルは飛ばして全部見る） */
    anyNewer(): Promise<boolean>;
    reset(): Promise<ResetAllResult>;
    /** 6 ファイルのどれかが在るか（確かめられなければ true） */
    anyFile(): Promise<boolean>;
    /** 「やめる」を保存できた後の読み込み直し */
    load(): Promise<void>;
  };
  /** 手順 5：同意のファイル・受け箱 */
  files: AllDeleteItem[];
  /** 手順 6。写真のファイルを持たない所（Web）は null */
  photos: null | {
    /** `documentDirectory`（分からなければ空。その時は失敗にする） */
    docsDir: string;
    /** `photos/` の直下の名前（フォルダーが無ければ空） */
    list(): Promise<string[]>;
    /** ファイルだけを消す。フォルダーは触らずに `skipped` */
    remove(name: string): Promise<'removed' | 'skipped'>;
  };
  /** 手順 7：写しの掃除（消せなくても続ける） */
  caches: (() => Promise<void>)[];
  /** 手順 8：門が消す kv */
  kvItems: AllDeleteItem[];
  /** PX-06 の手順が消す kv（門は消さない。`derived_left` でなければ、手順 9 で無い事を確かめる） */
  px06Items: Pick<AllDeleteItem, 'name' | 'exists'>[];
  /** 手順 2 の読み直し。何も起きずに返る事がある（F33） */
  reload(): Promise<void>;
};

export type AllDeleteAction = 'delete_all' | 'stop' | 'keep_new' | 'retry' | 'open_once';

export type AllDeleteView =
  /** 印を読んでいる（まだ何も出さない） */
  | { kind: 'checking' }
  /** 中の画面を描いてよい */
  | { kind: 'open' }
  /** 消している。`slow`：30 秒を超えた（出口は無い。開き直しを案内する） */
  | { kind: 'running'; slow: boolean }
  /** 聞き直し */
  | { kind: 'ask'; stage: AllDataDeleteStage; actions: AllDeleteAction[] }
  | {
    kind: 'failed';
    stage: AllDataDeleteStage;
    actions: AllDeleteAction[];
    newerVersion: boolean;
    /** 「やめる」を保存できない */
    cannotStop: boolean;
    /** 開き直しを案内する（取引が開いたまま・手順が返らない） */
    reopen: boolean;
  }
  /** 終わり。「アプリを開く」で中を描く。`notAttached`：付いていない Pro+ の口（その相手には何もしていない） */
  | { kind: 'done'; kept: boolean; derived: boolean; notAttached: ProPlusDeletePortName[]; skippedPhotos: number };

export type AllDeletePrecheck = 'ok' | 'newer_version' | 'unreadable';

export type AllDeleteConfirm =
  /**
   * 読み直しを呼んだ。案内を出したままにする（呼んでも何も起きない事があるが、開き直せば続く）
   */
  | { kind: 'reloading' }
  | { kind: 'busy' | 'newer_version' | 'unreadable' | 'not_started' | 'not_started_after' };

/** 中止の合図（1 回の挑戦ごと） */
type Token = { aborted: boolean };
/** `auto`・`all` は 3 表が空、`kept` は上限の後の物を残して終える */
type Plan = { mode: 'auto' | 'all' | 'kept'; marker: AllDataDeleteMarker; ceiling: IdCeiling };

class TimedOut extends Error {}
class Aborted extends Error {}

const ceilingOf = (m: AllDataDeleteMarker): IdCeiling => ({ maxTripId: m.maxTripId, maxHistoryId: m.maxHistoryId });

export function createAllDelete(ports: AllDeletePorts) {
  const { kv, db, proPlus } = ports;
  let view: AllDeleteView = { kind: 'checking' };
  const listeners = new Set<() => void>();
  const show = (next: AllDeleteView): void => {
    view = next;
    listeners.forEach((l) => l());
  };

  let started = false;
  let busy = false;
  let confirming = false;
  let token: Token = { aborted: false };
  /** 一度開いたままになった取引は、この起動の間は閉じない物として扱う */
  let transactionOpen = false;
  /** 直近に画面へ伝えた段階 */
  let stage: AllDataDeleteStage = 'requested';
  /** 聞き直しの答えに使う印 */
  let asked: AllDataDeleteMarker | null = null;
  /** 「やめる」を保存できずに開いた後の、取り消しのやり直し */
  const cancelRetry = { startedAt: null as string | null, active: false, inFlight: null as Promise<void> | null };
  /** 「やめる」を押した印の確認の時刻 */
  let cancelling: string | null = null;

  /** `run` を `ms` まで待つ。超えたら投げる（`run` は後から返ってもよい） */
  async function limited<T>(run: () => Promise<T>, ms: number): Promise<T> {
    let cancel = () => {};
    const limit = new Promise<never>((_, reject) => {
      cancel = ports.schedule(() => reject(new TimedOut('timed out')), ms);
    });
    try {
      return await Promise.race([(async () => run())(), limit]);
    } finally {
      cancel();
    }
  }

  async function readMarkerLimited(): Promise<MarkerRead<AllDataDeleteMarker>> {
    for (let i = 0; i < ALL_DELETE_MARKER_READ_TRIES; i++) {
      try {
        const read = await limited(() => readAllDataDeleteMarker(kv), ALL_DELETE_MARKER_READ_MS);
        if (read.kind !== 'unreadable') return read;
      } catch {
        // 時間切れ
      }
    }
    return { kind: 'unreadable' };
  }

  /** 段階の書き換えに失敗した後などに、出口を段階で決める（§3-7「失敗の画面」） */
  function fail(options: { newerVersion?: boolean; reopen?: boolean } = {}): void {
    const actions: AllDeleteAction[] = transactionOpen ? ['retry'] : stage === 'requested' ? ['retry', 'stop'] : ['retry', 'open_once'];
    show({
      kind: 'failed', stage, actions, newerVersion: options.newerVersion === true, cannotStop: false,
      reopen: transactionOpen || options.reopen === true,
    });
  }

  /** 出口を出さない手順（2-3・SQLite）：30 秒を超えたら `slow` を知らせて、返るまで待つ */
  async function noExit<T>(run: () => Promise<T>): Promise<T> {
    const cancel = ports.schedule(() => show({ kind: 'running', slow: true }), ALL_DELETE_STEP_MS);
    try {
      return await run();
    } finally {
      cancel();
    }
  }

  /** 手順 1 つ。30 秒を超えたら合図を立てる（後から返っても先へ進まない） */
  async function step<T>(t: Token, run: () => Promise<T>): Promise<T> {
    try {
      const value = await limited(run, ALL_DELETE_STEP_MS);
      if (t.aborted) throw new Aborted();
      return value;
    } catch (e) {
      if (e instanceof TimedOut) t.aborted = true;
      throw e;
    }
  }

  const check = (t: Token): void => {
    if (t.aborted) throw new Aborted();
  };

  async function bestEffort(run: () => Promise<void>): Promise<void> {
    try {
      await limited(run, ALL_DELETE_TEMP_FILES_MS);
    } catch {
      // 写しの掃除。残っても削除は済みとする
    }
  }

  /** 1 件ずつ消す。失敗した物が在っても残りは試し、最後に投げる */
  async function removeEach(t: Token, items: readonly AllDeleteItem[]): Promise<void> {
    let failure: unknown;
    for (const item of items) {
      check(t);
      try {
        await item.remove();
      } catch (e) {
        failure ??= e;
      }
    }
    check(t);
    if (failure) throw failure;
  }

  /** 手順 6。残った記録が使っていない写真を消す。返り値は、触らなかった数 */
  async function removePhotos(t: Token): Promise<number> {
    const { photos } = ports;
    if (!photos) return 0;
    if (!photos.docsDir) throw new Error('documentDirectory unavailable');
    const names = await photos.list();
    const used = photoNamesInUse(await db.imageUris());
    let skipped = 0;
    let failure: unknown;
    for (const name of names) {
      // 一覧と記録を読み終えた直後にも見る（開いた後の新しい写真を消さない）
      check(t);
      if (used.has(photoNameKey(name))) continue;
      if (!isPhotoFileName(name)) {
        skipped += 1;
        continue;
      }
      try {
        if ((await photos.remove(name)) === 'skipped') skipped += 1;
      } catch (e) {
        failure ??= e;
      }
    }
    check(t);
    if (failure) throw failure;
    return skipped;
  }

  /** 手順 9。違えば投げる */
  async function verify(t: Token, plan: Plan, derived: boolean): Promise<void> {
    const tables = plan.mode === 'kept'
      ? await db.keptNewer(plan.ceiling, ALL_DELETE_DB_WAIT_MS)
      : await db.allEmpty(ALL_DELETE_DB_WAIT_MS);
    check(t);
    if (tables.kind !== 'cleared') throw new Error('tables are not cleared');
    if (await proPlus.anyFile()) throw new Error('proplus files left');
    check(t);
    for (const item of [...ports.files, ...ports.kvItems, ...(derived ? [] : ports.px06Items)]) {
      if (await item.exists()) throw new Error(`left: ${item.name}`);
      check(t);
    }
  }

  /** 2-2〜11。段階と画面はここで決める */
  async function attempt(t: Token, plan: Plan): Promise<void> {
    show({ kind: 'running', slow: false });
    stage = plan.marker.stage;

    // 2-2：門の検査
    const scan = await step(t, async () => {
      if (stage === 'requested') return proPlus.scan();
      return (await proPlus.anyNewer()) ? ('newer' as const) : ('clear' as const);
    });
    if (scan !== 'clear') return fail({ newerVersion: scan === 'newer' });

    // 2-3：段階と上限を 1 回で書く
    const next: AllDataDeleteMarker = { ...plan.marker, ...plan.ceiling, stage: 'started' };
    if (next.stage !== plan.marker.stage || next.maxTripId !== plan.marker.maxTripId || next.maxHistoryId !== plan.marker.maxHistoryId) {
      const previous = stage;
      const written = await noExit(() => writeAllDataDeleteMarker(kv, next));
      check(t);
      if (written !== 'written') {
        stage = stageAfterFailedStageWrite(previous, await readMarkerLimited());
        return fail();
      }
    }
    stage = 'started';
    show({ kind: 'running', slow: false });

    // 3：SQLite
    const deleted = await noExit(() => db.deleteAll(plan.ceiling, ALL_DELETE_DB_WAIT_MS));
    check(t);
    if (deleted.kind !== 'cleared') {
      if (deleted.kind === 'unknown' && deleted.transactionOpen) transactionOpen = true;
      return fail();
    }
    show({ kind: 'running', slow: false });

    // 4：Pro+
    const reset = await step(t, () => proPlus.reset());
    if (reset.status === 'failed') return fail({ newerVersion: reset.reason === 'newer_version' });
    const derived = reset.status === 'derived_left';

    // 5〜8
    await step(t, () => removeEach(t, ports.files));
    const skippedPhotos = await step(t, () => removePhotos(t));
    for (const clear of ports.caches) {
      check(t);
      await bestEffort(clear);
    }
    check(t);
    await step(t, () => removeEach(t, ports.kvItems));
    // 9・10
    await step(t, () => verify(t, plan, derived));
    const cleared = await step(t, () => clearAllDataDeleteMarker(kv));
    if (cleared === 'failed') return fail();
    show({ kind: 'done', kept: plan.mode === 'kept', derived, notAttached: reset.notAttached, skippedPhotos });
  }

  async function readCeiling(t: Token): Promise<IdCeiling> {
    const read = await step(t, () => db.ceiling(ALL_DELETE_DB_WAIT_MS));
    if (read.kind !== 'ok') throw new Error('the ceiling is unreadable');
    return read.ceiling;
  }

  /** 2-1：聞き直すか、そのまま流す */
  async function begin(t: Token, marker: AllDataDeleteMarker): Promise<void> {
    show({ kind: 'running', slow: false });
    stage = marker.stage;
    const current = await readCeiling(t);
    const newer = current.maxTripId > marker.maxTripId || current.maxHistoryId > marker.maxHistoryId;
    const age = ports.now().getTime() - Date.parse(marker.startedAt);
    const fresh = age >= 0 && age <= ALL_DELETE_FRESH_MS;
    if (!newer && (marker.stage === 'started' || fresh)) {
      return attempt(t, { mode: 'auto', marker, ceiling: ceilingOf(marker) });
    }
    asked = marker;
    const actions: AllDeleteAction[] = marker.stage === 'requested' ? ['delete_all', 'stop'] : newer ? ['delete_all', 'keep_new'] : ['delete_all'];
    show({ kind: 'ask', stage: marker.stage, actions });
  }

  /** 1 回の挑戦。投げた物・時間切れは失敗の画面にする */
  async function run(job: (t: Token) => Promise<void>): Promise<void> {
    token.aborted = true;
    const t: Token = { aborted: false };
    token = t;
    try {
      await job(t);
    } catch (e) {
      fail({ reopen: e instanceof TimedOut });
    }
  }

  /** 印の取り消しを 1 回やり直す。印が、やめると言った確認の `requested` のままの時だけ消す */
  function retryCancel(): Promise<void> {
    if (cancelRetry.inFlight) return cancelRetry.inFlight;
    if (!cancelRetry.active) return Promise.resolve();
    const once = (async () => {
      try {
        const read = await readAllDataDeleteMarker(kv);
        if (read.kind === 'unreadable') return;
        if (read.kind === 'ok' && read.marker.stage === 'requested' && read.marker.startedAt === cancelRetry.startedAt) {
          if ((await clearAllDataDeleteMarker(kv)) === 'failed') return;
          cancelRetry.active = false;
          await proPlus.load();
          return;
        }
        // 印がもう無い・別の印になった
        cancelRetry.active = false;
      } catch {
        // 次の機会にやり直す
      }
    })().finally(() => {
      cancelRetry.inFlight = null;
    });
    cancelRetry.inFlight = once;
    return once;
  }

  /** 「やめる」（`requested` の時だけ） */
  async function stop(): Promise<void> {
    const startedAt = asked?.startedAt ?? null;
    token.aborted = true;
    show({ kind: 'running', slow: false });
    cancelling = startedAt;
    let cleared: 'removed' | 'overwritten' | 'failed';
    try {
      cleared = await limited(() => clearAllDataDeleteMarker(kv), ALL_DELETE_STEP_MS);
    } catch {
      cleared = 'failed';
    }
    if (cleared !== 'failed') return show({ kind: 'open' });
    show({ kind: 'failed', stage: 'requested', actions: ['retry', 'open_once'], newerVersion: false, cannotStop: true, reopen: false });
  }

  /** 失敗の画面の「もう一度試す」：いつも 2-1 から */
  async function retry(): Promise<void> {
    cancelling = null;
    show({ kind: 'running', slow: false });
    const read = await readMarkerLimited();
    if (read.kind === 'unreadable') return fail();
    if (read.kind !== 'ok') return show({ kind: 'open' });
    asked = read.marker;
    await run((t) => begin(t, read.marker));
  }

  async function chosen(action: AllDeleteAction): Promise<void> {
    if (action === 'stop') return stop();
    if (action === 'retry') return retry();
    if (action === 'open_once') {
      // 開く前に合図を立てる（返っていない処理は先へ進まない）
      token.aborted = true;
      const stopping = view.kind === 'failed' && view.cannotStop && cancelling !== null;
      show({ kind: 'open' });
      if (stopping) {
        cancelRetry.startedAt = cancelling;
        cancelRetry.active = true;
        void retryCancel();
      }
      return;
    }
    const marker = asked;
    if (!marker) return;
    await run(async (t) => {
      show({ kind: 'running', slow: false });
      stage = marker.stage;
      if (action === 'keep_new') return attempt(t, { mode: 'kept', marker, ceiling: ceilingOf(marker) });
      // すべて削除：今の値を新しい上限にする
      return attempt(t, { mode: 'all', marker, ceiling: await readCeiling(t) });
    });
  }

  return {
    view: (): AllDeleteView => view,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    /** 起動の門：印を読んで、要れば流す。次に利用者の操作を待つ画面（か `open`）になった時に返る。2 回目は何もしない */
    async start(): Promise<void> {
      if (started) return;
      started = true;
      busy = true;
      try {
        const read = await readMarkerLimited();
        const action = allDataGateAction(read);
        if (action === 'run' && read.kind === 'ok') {
          asked = read.marker;
          await run((t) => begin(t, read.marker));
          return;
        }
        if (action === 'clear_then_open') {
          await limited(() => clearAllDataDeleteMarker(kv), ALL_DELETE_STEP_MS).catch(() => undefined);
        }
        show({ kind: 'open' });
      } finally {
        busy = false;
      }
    },

    /** 画面のボタン。今の画面に出ている物だけを受ける（処理中・出ていない物は何もしない） */
    async choose(action: AllDeleteAction): Promise<void> {
      if (busy || (view.kind !== 'ask' && view.kind !== 'failed') || !view.actions.includes(action)) return;
      busy = true;
      try {
        await chosen(action);
      } finally {
        busy = false;
      }
    },

    /** 前面へ戻った時：取り消しのやり直しが残っていれば、もう一度 */
    onForeground: (): Promise<void> => retryCancel(),

    /** 手順 0（画面）。何も書かない */
    async precheck(): Promise<AllDeletePrecheck> {
      try {
        const scan = await limited(() => proPlus.scan(), ALL_DELETE_STEP_MS);
        if (scan !== 'clear') return scan === 'newer' ? 'newer_version' : 'unreadable';
      } catch {
        return 'unreadable';
      }
      return (await readMarkerLimited()).kind === 'newer' ? 'newer_version' : 'ok';
    },

    /**
     * 手順 0〜2（画面）。**確認（語の入力）の後の、利用者の操作からだけ呼ぶ**。呼ぶ前に、閉じられない案内に替えておく。
     * `reloading` 以外は、始めていない
     */
    async confirm(): Promise<AllDeleteConfirm> {
      if (confirming) return { kind: 'busy' };
      confirming = true;
      const resumable = cancelRetry.active;
      /** 始めなかった時は、止めた取り消しのやり直しを戻す */
      const refuse = (kind: 'newer_version' | 'unreadable' | 'not_started' | 'not_started_after'): AllDeleteConfirm => {
        if (resumable) {
          cancelRetry.active = true;
          void retryCancel();
        }
        return { kind };
      };
      try {
        // 前の「やめる」のやり直しを止め、動いている 1 回が返るのを待ってから書く（新しい印を消させない）
        cancelRetry.active = false;
        const running = cancelRetry.inFlight;
        if (running) {
          try {
            await limited(() => running, ALL_DELETE_STEP_MS);
          } catch {
            return refuse('not_started');
          }
          cancelRetry.active = false;
        }
        const scanned = await this.precheck();
        if (scanned !== 'ok') return refuse(scanned);
        const previous = await readMarkerLimited();
        const nextStage = stageForAllDataConfirmation(previous);
        if (nextStage === null) return refuse('newer_version');

        let failed = true;
        try {
          const read = await limited(() => db.ceiling(ALL_DELETE_CEILING_WAIT_MS), ALL_DELETE_STEP_MS);
          if (read.kind === 'ok') {
            const marker: AllDataDeleteMarker = { v: 1, startedAt: ports.now().toISOString(), stage: nextStage, ...read.ceiling };
            failed = (await writeAllDataDeleteMarker(kv, marker)) !== 'written';
          }
        } catch {
          // 下の失敗の扱い
        }
        if (failed) {
          if (!mayClearAfterFailedConfirmation(previous)) return refuse('not_started_after');
          // 消せたか分からなければ、読み直しへ進む（始められなかったと言った後に、聞かずに消さない）
          if ((await clearAllDataDeleteMarker(kv)) !== 'failed') return { kind: 'not_started' };
        }
        try {
          await ports.reload();
        } catch {
          // 案内が出たままなので、開き直せば続く
        }
        return { kind: 'reloading' };
      } finally {
        confirming = false;
      }
    },
  };
}
