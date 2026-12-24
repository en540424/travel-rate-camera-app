/**
 * PX-08：アプリの全データの削除の流れ（HD-06。設計書 `design/px07-08-hard-delete-design-2026-12.md` §3-6〜3-9）。
 * 純粋な流れ：DB・kv・ファイル・Pro+・為替・時計は全部引数の口。利用者に見える文は持たず、画面の状態（`AllDeleteView`）だけを返す。
 *
 * 入口は 2 つ：**画面**（`precheck`・`confirm`＝手順 0〜2。HD-10）と**起動の門**（`start`・`choose`・`onForeground`＝2-1〜11。HD-07）。
 * `confirm` の間と読み直しを呼んだ後は、画面の状態が `handoff`（門が中を覆う。JS が生きている間 1 つの流れが持つので、作り直しの後の門も同じ）。
 *
 * 決まり：
 * - 削除は、正しい印が在る時だけ。印を `started` に書けて読み直せるまで、何も消さない
 * - `stage: 'requested'` なら何も消えていない。「やめる」はその時だけで、印が無い事を確かめてから開く
 * - 確認より後の旅行・記録が在れば聞く。上限を読めない時は「後の物は無い」と扱わない
 * - **印の消しと書きは 1 本の列**。時間切れは待つ側だけで、列からは外さない。次の読み取り・書き込みは前の物が返るのを待ち、返らなければ何も書かない
 * - この起動の間に「やめる」を押した確認は、どの道からも自動では流さない（必ず聞き直す）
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
    /** `keepNewShared`：削除を始めた後に共有された物を残す */
    reset(keepNewShared: boolean): Promise<ResetAllResult>;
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
    /** 手順 9 で残った名前がフォルダーか（消さない） */
    isFolder(name: string): Promise<boolean>;
  };
  /** 手順 7：写しの掃除（消せなくても続ける） */
  caches: ((stopped: () => boolean) => Promise<void>)[];
  /** 手順 8：門が消す kv */
  kvItems: AllDeleteItem[];
  /** PX-06 の手順が消す kv（門は消さない。`derived_left` でなければ、手順 9 で無い事を確かめる） */
  px06Items: Pick<AllDeleteItem, 'name' | 'exists'>[];
  /** 手順 2 の読み直し。何も起きずに返る事がある（F33） */
  reload(): Promise<void>;
};

/** `stop_again`：「やめる」を保存できない画面の「試す」。`retry`（削除のやり直し）とは別 */
export type AllDeleteAction = 'delete_all' | 'stop' | 'stop_again' | 'keep_new' | 'retry' | 'open_once';

export type AllDeleteView =
  /** 印を読んでいる（まだ何も出さない） */
  | { kind: 'checking' }
  /** 中の画面を描いてよい */
  | { kind: 'open' }
  /**
   * 消している。`slow`：30 秒を超えた（出口は無い。開き直しを案内する）。
   * `preparing`：この挑戦ではまだ消し始めていない（上限と後の物の確かめ・門の検査・段階の書き換え）。SQLite の削除に入る直前に外す
   */
  | { kind: 'running'; slow: boolean; preparing?: true }
  /**
   * 確認の後（HD-10）：印を書いている間と、読み直しを呼んだ後。門が中を覆って操作させない。**読み直しを呼んだ後は、この JS の間ずっと戻らない**
   * （印が残ったまま中を使うと、足した記録が次の起動で聞かずに消える）。`slow`：印の書き込みが 30 秒返らない
   */
  | { kind: 'handoff'; slow: boolean }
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
  /** `reopen`：前の印の消し・書きが返らないので、何も書いていない。開き直しを案内する */
  | { kind: 'busy' | 'newer_version' | 'unreadable' | 'not_started' | 'not_started_after' | 'reopen' };

/** 中止の合図（1 回の挑戦ごと） */
type Token = { aborted: boolean };
/** `auto`・`all` は 3 表が空、`kept` は上限の後の物を残して終える */
type Plan = { mode: 'auto' | 'all' | 'kept'; marker: AllDataDeleteMarker; ceiling: IdCeiling; pressed?: boolean };

class TimedOut extends Error {}
class Aborted extends Error {}

const PREPARING: AllDeleteView = { kind: 'running', slow: false, preparing: true };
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
  /** この起動の間に「やめる」を押した確認（`startedAt`）。「すべて削除」を選び直すまで、自動では流さない */
  let stoppedAt: string | null = null;
  /** 印の消し・書きの列。時間切れで待つのをやめても、列からは外さない */
  let markerTail: Promise<unknown> = Promise.resolve();

  function markerOp<T>(job: () => Promise<T>): Promise<T> {
    const done = markerTail.then(job);
    markerTail = done.catch(() => undefined);
    return done;
  }
  const clearMarker = () => markerOp(() => clearAllDataDeleteMarker(kv));
  const writeMarker = (marker: AllDataDeleteMarker) => markerOp(() => writeAllDataDeleteMarker(kv, marker));

  /** 前の消し・書きが返るのを待つ。返らなければ false（呼び手は新しい印を書かない） */
  async function markerDrained(): Promise<boolean> {
    try {
      await limited(() => markerTail, ALL_DELETE_STEP_MS);
      return true;
    } catch {
      return false;
    }
  }

  /** Pro+ の読み込み直し（印が無くなった後。`blocked` のまま残さない） */
  async function reloadProPlus(): Promise<void> {
    try {
      await limited(() => proPlus.load(), ALL_DELETE_STEP_MS);
    } catch {
      // 次の起動で読み込まれる
    }
  }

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
    const cancel = ports.schedule(() => show({ ...(view.kind === 'running' ? view : { kind: 'running' as const }), slow: true }), ALL_DELETE_STEP_MS);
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

  /** 写しの掃除。時間切れの後に返った処理は、`stopped` を見て次を消さない（開いた後の新しい CSV を消さない） */
  async function bestEffort(t: Token, run: (stopped: () => boolean) => Promise<void>): Promise<void> {
    let expired = false;
    try {
      await limited(() => run(() => expired || t.aborted), ALL_DELETE_TEMP_FILES_MS);
    } catch (e) {
      if (e instanceof TimedOut) expired = true;
      // 残っても削除は済みとする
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

  /** 手順 6。残った記録が使っていない写真を消す。30 秒は 1 つごとに計る（進んでいる限り失敗にしない）。返り値は、触らなかった数 */
  async function removePhotos(t: Token): Promise<number> {
    const { photos } = ports;
    if (!photos) return 0;
    if (!photos.docsDir) throw new Error('documentDirectory unavailable');
    const names = await step(t, () => photos.list());
    const used = photoNamesInUse(await step(t, () => db.imageUris()));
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
        if ((await step(t, () => photos.remove(name))) === 'skipped') skipped += 1;
      } catch (e) {
        if (e instanceof TimedOut || e instanceof Aborted) throw e;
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

  /** 手順 9 の写真：一覧を読み直し、残ってよい物（使用中・形の違う名前・フォルダー）だけかを確かめる */
  async function verifyPhotos(t: Token): Promise<void> {
    const { photos } = ports;
    if (!photos) return;
    const names = await step(t, () => photos.list());
    const used = photoNamesInUse(await step(t, () => db.imageUris()));
    for (const name of names) {
      check(t);
      if (used.has(photoNameKey(name)) || !isPhotoFileName(name)) continue;
      if (!(await step(t, () => photos.isFolder(name)))) throw new Error('photos left');
    }
  }

  /** 2-2〜11。段階と画面はここで決める */
  async function attempt(t: Token, plan: Plan): Promise<void> {
    show(PREPARING);
    stage = plan.marker.stage;

    // 2-2：門の検査
    const scan = await step(t, async () => {
      const first = await proPlus.scan();
      // `started` は「読めない」だけでは止めない。その時だけ、読めるファイルに新しい版が無いかを見る
      if (stage === 'requested' || first !== 'unreadable') return first;
      return (await proPlus.anyNewer()) ? ('newer' as const) : ('clear' as const);
    });
    if (scan !== 'clear') return fail({ newerVersion: scan === 'newer' });

    // 2-3：段階と上限を 1 回で書く
    const next: AllDataDeleteMarker = { ...plan.marker, ...plan.ceiling, stage: 'started' };
    if (next.stage !== plan.marker.stage || next.maxTripId !== plan.marker.maxTripId || next.maxHistoryId !== plan.marker.maxHistoryId) {
      const previous = stage;
      // 今の画面からは届かない念のための守り（ここへ来る時、返っていない消し・書きは無い）
      const drained = await markerDrained();
      check(t);
      if (!drained) return fail({ reopen: true });
      const written = await noExit(() => writeMarker(next));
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
    // 後から共有した物を残すのは、「残して終える」と、始まっていた削除の自動の続きだけ（「すべて削除」と「もう一度」は全部）
    const keepNewShared = plan.mode === 'kept' || (plan.mode === 'auto' && !plan.pressed && plan.marker.stage === 'started');
    const reset = await step(t, () => proPlus.reset(keepNewShared));
    if (reset.status === 'failed') return fail({ newerVersion: reset.reason === 'newer_version' });
    const derived = reset.status === 'derived_left';

    // 5〜8
    await step(t, () => removeEach(t, ports.files));
    const skippedPhotos = await removePhotos(t);
    for (const clear of ports.caches) {
      check(t);
      await bestEffort(t, clear);
    }
    check(t);
    await step(t, () => removeEach(t, ports.kvItems));
    // 9・10
    await step(t, () => verify(t, plan, derived));
    await verifyPhotos(t);
    const cleared = await step(t, () => clearMarker());
    if (cleared === 'failed') return fail();
    show({ kind: 'done', kept: plan.mode === 'kept', derived, notAttached: reset.notAttached, skippedPhotos });
  }

  async function readCeiling(t: Token): Promise<IdCeiling> {
    const read = await step(t, () => db.ceiling(ALL_DELETE_DB_WAIT_MS));
    if (read.kind !== 'ok') throw new Error('the ceiling is unreadable');
    return read.ceiling;
  }

  /** 2-1：聞き直すか、そのまま流す */
  async function begin(t: Token, marker: AllDataDeleteMarker, pressed = false): Promise<void> {
    show(PREPARING);
    stage = marker.stage;
    const current = await readCeiling(t);
    const newer = current.maxTripId > marker.maxTripId || current.maxHistoryId > marker.maxHistoryId;
    const age = ports.now().getTime() - Date.parse(marker.startedAt);
    const fresh = age >= 0 && age <= ALL_DELETE_FRESH_MS;
    // 「やめる」を保存できなかった確認は、期限の内でも自動では流さない
    // 今の画面からは届かない念のための守り（`cannotStop` の「試す」は `stop_again`）
    const stopped = marker.startedAt === stoppedAt;
    if (!stopped && !newer && (marker.stage === 'started' || fresh)) {
      return attempt(t, { mode: 'auto', marker, ceiling: ceilingOf(marker), pressed });
    }
    asked = marker;
    const actions: AllDeleteAction[] = marker.stage === 'requested' ? ['delete_all', 'stop']
      : newer ? ['delete_all', 'keep_new'] : stopped ? ['delete_all', 'open_once'] : ['delete_all'];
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

  /** 印の取り消しを 1 回やり直す。印が、やめると言った確認の `requested` のままの時だけ消す。読みと消しは印の列の 1 つ */
  function retryCancel(): Promise<void> {
    if (cancelRetry.inFlight) return cancelRetry.inFlight;
    if (!cancelRetry.active) return Promise.resolve();
    /** 読み込み直すか（印が無くなった） */
    const once = markerOp(async (): Promise<boolean> => {
      const read = await readAllDataDeleteMarker(kv);
      if (read.kind === 'unreadable') return false;
      if (read.kind === 'ok' && read.marker.stage === 'requested' && read.marker.startedAt === cancelRetry.startedAt) {
        if ((await clearAllDataDeleteMarker(kv)) === 'failed') return false;
        cancelRetry.active = false;
        return true;
      }
      // 印がもう無い・形が違う・別の印になった
      cancelRetry.active = false;
      return read.kind === 'none' || read.kind === 'invalid';
    }).catch(() => false).finally(() => {
      cancelRetry.inFlight = null;
    });
    // 読み込みは列にも `inFlight` にも入れない（返らない読み込みで、次の確認を止めない）
    const done = once.then((reload) => (reload ? reloadProPlus() : undefined));
    cancelRetry.inFlight = once.then(() => undefined);
    return done;
  }

  /** 「やめる」（`requested` の時だけ）。保存できない画面の「試す」もここ（`stop_again`） */
  async function stop(): Promise<void> {
    const startedAt = asked?.startedAt ?? null;
    token.aborted = true;
    show(PREPARING);
    cancelling = startedAt;
    stoppedAt = startedAt;
    let cleared: 'removed' | 'overwritten' | 'failed';
    try {
      cleared = await limited(() => clearMarker(), ALL_DELETE_STEP_MS);
    } catch {
      cleared = 'failed';
    }
    if (cleared !== 'failed') return show({ kind: 'open' });
    // 返らない時も `reopen` は付けない：2 分以内に開き直すと、聞かずに全部消える
    show({ kind: 'failed', stage: 'requested', actions: ['stop_again', 'open_once'], newerVersion: false, cannotStop: true, reopen: false });
  }

  /** 失敗の画面の「もう一度試す」：いつも 2-1 から */
  async function retry(): Promise<void> {
    cancelling = null;
    show(PREPARING);
    if (!(await markerDrained())) return fail({ reopen: true });
    const read = await readMarkerLimited();
    if (read.kind === 'unreadable') return fail();
    if (read.kind !== 'ok') return show({ kind: 'open' });
    asked = read.marker;
    await run((t) => begin(t, read.marker, true));
  }

  async function chosen(action: AllDeleteAction): Promise<void> {
    if (action === 'stop' || action === 'stop_again') return stop();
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
    // 上の守りを解く所（今の画面からは届かない念のための守り）
    if (action === 'delete_all') stoppedAt = null;
    await run(async (t) => {
      show(PREPARING);
      stage = marker.stage;
      if (action === 'keep_new') return attempt(t, { mode: 'kept', marker, ceiling: ceilingOf(marker) });
      // すべて削除：今の値を新しい上限にする
      return attempt(t, { mode: 'all', marker, ceiling: await readCeiling(t) });
    });
  }

  /** 手順 0（画面）。何も書かない */
  async function precheck(): Promise<AllDeletePrecheck> {
    try {
      const scan = await limited(() => proPlus.scan(), ALL_DELETE_STEP_MS);
      if (scan !== 'clear') return scan === 'newer' ? 'newer_version' : 'unreadable';
    } catch {
      return 'unreadable';
    }
    return (await readMarkerLimited()).kind === 'newer' ? 'newer_version' : 'ok';
  }

  /** 印の消し・書きを待つ。30 秒を超えたら `onSlow` を呼んで、そのまま待つ（捨てない。返った結果に従う） */
  async function slowly<T>(onSlow: (() => void) | undefined, job: () => Promise<T>): Promise<T> {
    const cancel = ports.schedule(() => onSlow?.(), ALL_DELETE_STEP_MS);
    try {
      return await job();
    } finally {
      cancel();
    }
  }

  /** 手順 0〜2（画面） */
  async function confirm(onSlow?: () => void): Promise<AllDeleteConfirm> {
    if (confirming) return { kind: 'busy' };
    // 読み直しを呼んだ後（効かなかった）：何も書き直さず、同じ案内のまま
    if (view.kind === 'handoff') return { kind: 'reloading' };
    confirming = true;
    /** 始めなかった時に戻す画面。印を書く前に中を覆う（設計書 §12「印を書く前に操作を止める」） */
    const before = view;
    show({ kind: 'handoff', slow: false });
    const slowNotice = () => {
      show({ kind: 'handoff', slow: true });
      onSlow?.();
    };
    const resumable = cancelRetry.active;
    /** 始めなかった時は、止めた取り消しのやり直しを戻す */
    const refuse = (kind: 'newer_version' | 'unreadable' | 'not_started' | 'not_started_after' | 'reopen'): AllDeleteConfirm => {
      show(before);
      if (resumable) {
        cancelRetry.active = true;
        void retryCancel();
      }
      return { kind };
    };
    try {
      // 前の「やめる」のやり直しを止め、前の印の消し・書きが返るのを待ってから書く（新しい印を消させない）
      cancelRetry.active = false;
      if (!(await markerDrained())) return refuse('reopen');
      const scanned = await precheck();
      if (scanned !== 'ok') return refuse(scanned);
      const previous = await readMarkerLimited();
      const nextStage = stageForAllDataConfirmation(previous);
      if (nextStage === null) return refuse('newer_version');

      let failed = true;
      try {
        const read = await limited(() => db.ceiling(ALL_DELETE_CEILING_WAIT_MS), ALL_DELETE_STEP_MS);
        if (read.kind === 'ok') {
          const marker: AllDataDeleteMarker = { v: 1, startedAt: ports.now().toISOString(), stage: nextStage, ...read.ceiling };
          failed = (await slowly(slowNotice, () => writeMarker(marker))) !== 'written';
        }
      } catch {
        // 下の失敗の扱い
      }
      if (failed) {
        if (!mayClearAfterFailedConfirmation(previous)) return refuse('not_started_after');
        // 消せたか分からなければ、読み直しへ進む（始められなかったと言った後に、聞かずに消さない）
        if ((await slowly(slowNotice, () => clearMarker())) !== 'failed') {
          show(before);
          void reloadProPlus();
          return { kind: 'not_started' };
        }
      }
      // ここから先は戻さない（想定外の例外でも覆ったままにする：`show(before)` は始めなかった道だけ）
      show({ kind: 'handoff', slow: false });
      try {
        await ports.reload();
      } catch {
        // 案内が出たままなので、開き直せば続く
      }
      return { kind: 'reloading' };
    } finally {
      confirming = false;
    }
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
          await limited(() => clearMarker(), ALL_DELETE_STEP_MS).catch(() => undefined);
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
    precheck,

    /**
     * 手順 0〜2（画面）。**確認（語の入力）の後の、利用者の操作からだけ呼ぶ**。呼ぶ前に、閉じられない案内に替えておく。
     * `reloading` 以外は、始めていない。`onSlow`：印の書き込みが 30 秒返らない（「開き直して、データが残っていればもう一度」を案内する）
     */
    confirm,
  };
}
