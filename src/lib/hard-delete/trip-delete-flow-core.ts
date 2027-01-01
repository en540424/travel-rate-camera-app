/**
 * PX-07：旅行 1 件の完全削除の流れ（HD-05。設計書 `design/px07-08-hard-delete-design-2026-12.md` §3-1〜3-3・§3-5・§3-9・§3-11）。
 * 純粋な流れ：DB・kv・ファイル・Pro+・時計は全部引数の口。利用者に見える文は持たず、結果の語だけを返す。
 *
 * 決まり：
 * - 開始・起動の続き・再試行は **1 本の列**（`TripDeleteQueue`。アプリで 1 つ）。前の仕事が返るまで次を始めない（DELETE が返らない間も）
 * - コミット点は旅行の行の 1 文。その前に断る・失敗する時は、何も変えない。後は、落ちても印から続ける
 * - 消す前に毎回「X が無い」を読み直す。在れば残りを全部やめて印を消す。分からなければ、その手順は消さずに飛ばして印を残す
 * - 呼んでよいのは、確認の後の 1 か所（`deleteTrip`）と起動の続き（`resume*`）だけ（I-13）
 */
import type { CurrencyCode } from '../../constants/currencies';
import type { DeleteTripRowResult, SurvivingRecordsResult, SweepResult, TripPresence } from '../../db/queries/hard-delete';
import type { PurgeTripResult, ReadSurvivingHistory } from '../proplus/proplus-engine-core';
import type { ProPlusLoadStatus } from '../proplus/proplus-v2-core';
import { activateNextTrip, applyActiveTrip, type ActiveStoreDeps } from './active-after-removal-core';
import {
  allDataMarkerHoldsProPlus, clearTripDeleteMarker, isPhotoFileName, readAllDataDeleteMarker, readTripDeleteMarker,
  tripMarkerAction, writeTripDeleteMarker, type MarkerKv, type TripDeleteMarker,
} from './marker-core';
import { photoFileNameInPhotos, photoNameKey, photoNamesInUse } from './photo-names-core';

/** 取引の外になるのを待つ上限（§3-9） */
export const TRIP_DELETE_WAIT_BEFORE_MS = 1_000;
export const TRIP_DELETE_WAIT_AFTER_MS = 5_000;
/** `onSlow` を呼ぶまで（§3-9。呼んでも列は空けず、印も消さない） */
export const TRIP_DELETE_SLOW_MS = 30_000;
/** 画像のキャッシュ・CSV の一時ファイル（消せなくても失敗にしない物）を待つ上限 */
export const TRIP_DELETE_TEMP_FILES_MS = 10_000;
/** Pro+ の読み込みが走っている時に待つ上限と、その間の確かめの間隔 */
export const TRIP_DELETE_LOAD_WAIT_MS = 10_000;
const LOAD_POLL_MS = 100;
/** 手順 8 の確かめ・使用中の直しの回数 */
const VERIFY_ROUNDS = 3;
/** 使用中を書いた後、読み直すまで待つ長さ（重なった利用者の切り替えの 2 文目と store を待つ） */
export const TRIP_DELETE_ACTIVE_SETTLE_MS = 50;

export type TripDeleteTrip = { id: number; is_active: number; base_currency: CurrencyCode; updated_at?: string };

export type ProPlusTripView = {
  /** `loading`：読み込みが実際に走っている（`idle` も `loadStatus` は loading なので、待つかはこちらで決める） */
  status: string;
  loadStatus: ProPlusLoadStatus;
  /** `ProPlusBlockedReason`（store は文字列で持つ） */
  blockedReason: string | null;
  deleteIncomplete: boolean;
  saveUnknown: boolean;
};

export type TripDeletePorts<T extends TripDeleteTrip> = {
  /** 印の置き場。`get` は無いキーで null */
  kv: MarkerKv;
  now: () => Date;
  /** `ms` の後に `callback`。返す関数で取り消す */
  schedule: (callback: () => void, ms: number) => () => void;
  db: {
    presence(tripId: number, waitMs: number): Promise<TripPresence>;
    deleteRow(tripId: number, waits: { waitBeforeMs: number; waitAfterMs: number }): Promise<DeleteTripRowResult>;
    sweep(tripId: number, options: { waitMs: number; keepImageUris: (uris: string[]) => Promise<boolean> }): Promise<SweepResult>;
    surviving(tripId: number, waitMs: number): Promise<SurvivingRecordsResult>;
    /** 使っている写真の全部：全部の記録の `image_uri` と、全部の旅行の表紙（取引の外で読んだ物） */
    imageUris(): Promise<string[]>;
    /** この旅行の表紙の写真の名前（無ければ null。取引の外で読んだ物。読めなければ投げる） */
    coverPhoto(tripId: number): Promise<string | null>;
    /** 終了していない旅行（**取引の外で読んだ物**。読めなければ投げる）。並びは `removeTrip` が選ぶ順 */
    liveTrips(): Promise<T[]>;
    /** 終了していない使用中の旅行が 1 件も無い時だけ使用中にして（1 文）、読み直した行を返す */
    activateIfNone(trip: T): Promise<T | null>;
    /** `fromIds` のどれかがまだ使用中の時だけ、使用中を `toId` へ移す（1 文。ほかの旅行の使用中には触れない） */
    moveActive(toId: number, fromIds: number[]): Promise<void>;
  };
  activeStore: ActiveStoreDeps<T> & { activeTripId(): number | null };
  proPlus: {
    load(): Promise<void>;
    view(): ProPlusTripView;
    /** Pro+ の 6 ファイルに新しい版が無いか */
    scan(): Promise<'clear' | 'newer' | 'unreadable'>;
    purge(tripId: number, readSurvivingHistory: ReadSurvivingHistory): Promise<PurgeTripResult>;
  };
  /** 写真のファイルを持たない所（Web）は null */
  files: null | {
    /** `documentDirectory`（分からなければ空。その時は記録を消さない） */
    docsDir: string;
    /** `photos/<name>` を消す（無ければ成功） */
    removePhoto(name: string): Promise<void>;
    clearImageCache(): Promise<void>;
    removeCsvTempFiles(): Promise<void>;
  };
  /** 現地の言語の 1 行を消す。消えた事を確かめられたら true */
  localLanguage: { remove(tripId: number): Promise<boolean> };
  /** 行く国・地域の 1 行を消す。消えた事を確かめられたら true（手順は現地の言語と同じ `language`＝旅行の kv の行） */
  tripRegions: { remove(tripId: number): Promise<boolean> };
};

export type TripDeleteStep = 'history' | 'active' | 'proplus' | 'photos' | 'language' | 'unexpected';
/** もう一度流しても探せない Pro+ の残り（失敗にしない。上へ知らせるだけ） */
export type TripDeleteLeft = 'notifications' | 'attachments';

/** `droppedPhotos`：`photos/` の直下でない・名前に使えない字がある等で、ファイルに触らなかった写真の数（記録は消す） */
type Counts = { droppedPhotos: number; left: TripDeleteLeft[] };

/**
 * 今回の削除の前に続きを流した、前の旅行。`tripId` の旅行は消えている。**残りの片付けが終わったとは限らない**：
 * 写真を消し切れず名前を引き継いだ時（`not_started` で前の印へ戻した時を含む）も、前の旅行の行が無いと確かめた `previous_pending` の時も付く
 */
export type TripSettled = Counts & {
  tripId: number;
  /** ファイルを消そうとして残った時だけ付く：写真の削除が失敗した・Pro+ の purge が控えを消せずに残した（画面の「入れ直し」の案内の条件） */
  filesLeft?: true;
};

export type TripDeleteResult = (
  /** ここまではこの旅行を何も変えていない（`previous_pending` は前の旅行の続きが進む事がある） */
  | { kind: 'busy' | 'trip_missing' | 'not_ready' | 'newer_version' | 'proplus_invalid' | 'previous_pending' | 'not_started' }
  /**
   * 消えたか分からない（印を残したので、次の起動で決まる）。コミットの後に旅行の行が戻っていた時もこれ
   * （印は消してある。記録の一部が消えている事があるので「始められなかった」とは言わない）
   */
  | { kind: 'unsettled' }
  | ({ kind: 'done' } & Counts)
  /** 旅行は消えた。`remaining` は次の続きで消す */
  | ({ kind: 'partial'; remaining: TripDeleteStep[] } & Counts)
) & { settled?: TripSettled };

/**
 * `tripId`：印が指す旅行。**`cleared`・`waiting` の id は「消えた旅行」ではない**。`front_done`・`done`・`swept`・`partial` の id は消えた旅行
 * （印を読めずに落ちた `unexpected` だけ null）
 */
export type TripResumeResult =
  /** `nothing`：印が無い（この起動で済んだ印を含む） */
  | { kind: 'nothing' }
  /** `cleared`：何も消さず印だけ消した。`waiting`：何もせず印も残した */
  | { kind: 'cleared' | 'waiting'; tripId: number | null }
  /** 前半（DB だけ）が済んだ。後半が残っている */
  | ({ kind: 'front_done'; tripId: number } & Counts)
  /** `done`：残りが全部済んで、印を済みにした。`swept`：済みの印の掃きが済んで、印を消した */
  | ({ kind: 'done' | 'swept'; tripId: number } & Counts)
  | ({ kind: 'partial'; tripId: number | null; remaining: TripDeleteStep[] } & Counts);

export type TripDeleteQueue = {
  run<R>(job: () => Promise<R>): Promise<R>;
  /** 利用者の削除が列に在る */
  deleting: boolean;
  /** この起動で済みにした印。起動の続き・再試行は触らない（掃きは次の起動で 1 回） */
  doneThisLaunch: Set<string>;
};

export function createTripDeleteQueue(): TripDeleteQueue {
  let tail: Promise<unknown> = Promise.resolve();
  return {
    deleting: false,
    doneThisLaunch: new Set(),
    run<R>(job: () => Promise<R>): Promise<R> {
      const result = tail.then(job);
      tail = result.catch(() => undefined);
      return result;
    },
  };
}

/** §5 の表：Pro+ の状態で始めてよいか（`ready` 以外は断る語） */
export function proPlusTripState(v: ProPlusTripView): 'ready' | 'not_ready' | 'proplus_invalid' | 'newer_version' {
  if (v.blockedReason === 'newer_version') return 'newer_version';
  if (v.blockedReason === 'invalid') return 'proplus_invalid';
  const loaded = v.loadStatus.status === 'ok' || v.loadStatus.status === 'empty';
  return loaded && v.blockedReason === null && !v.deleteIncomplete && !v.saveUnknown ? 'ready' : 'not_ready';
}

/**
 * `onSlow` で知らせる状態。`waiting`：前の仕事・始める前の確かめを待っている（まだ何も変えていない。返れば削除は始まる）・
 * `unsettled`：消えたかまだ分からない・`partial`：旅行は消えて残りの途中
 */
export type TripDeleteSlow = 'waiting' | 'unsettled' | 'partial';

/** 旅行の行が在った：残りを全部やめる */
class TripStillThere extends Error {}

const markerKey = (m: TripDeleteMarker): string => `${m.tripId}:${m.startedAt}`;

export function createTripDelete<T extends TripDeleteTrip>(ports: TripDeletePorts<T>, queue: TripDeleteQueue) {
  const { kv, db, activeStore, proPlus, files } = ports;

  /** X が無ければ true・分からなければ false・在れば投げる */
  async function gone(tripId: number): Promise<boolean> {
    const p = await db.presence(tripId, TRIP_DELETE_WAIT_AFTER_MS);
    if (p.kind === 'present') throw new TripStillThere();
    return p.kind === 'absent';
  }

  /**
   * 使用中の付け替え（§3-11・§7）。使用中かは DB の `is_active`（消す前の値）と store の今の値の両方で見る。
   * 書くのは 2 つだけ：使用中が 0 件の時に付ける 1 文と、こちらが付けた旅行からの付け替え・重なりの解消の 1 文。
   * 書いた後は少し待って読み直し、書かなかった回でだけ終わる（直らなければ投げる＝`active` が残る）。
   * 利用者の切り替えと重なったら、利用者の選択（store の旅行。無ければ自分が付けていない方の新しい物）を勝たせる。
   * `mine`：この削除（続き）の間に、こちらが使用中にしようとした id。流れの最後の比べ直しでも同じ物を使う
   */
  async function reassign(tripId: number, wasActive: boolean, mine: Set<number>): Promise<void> {
    if (!wasActive && activeStore.activeTripId() !== tripId) return;
    /** この呼び出しで使用中を書いた */
    let wrote = false;
    for (let round = 0; ; round++) {
      const all = await db.liveTrips();
      if (all.some((t) => t.id === tripId)) throw new Error('the trip is still listed');
      const shownId = activeStore.activeTripId();
      if (all.length === 0) {
        // store が既に null・ほかの旅行なら何もしない（選んだ通貨を戻さない）
        if (shownId === tripId) applyActiveTrip(null, null, activeStore);
        return;
      }
      const actives = all.filter((t) => t.is_active === 1);
      const shown = all.find((t) => t.id === shownId);
      const users = actives.filter((t) => !mine.has(t.id))
        .sort((x, y) => (y.updated_at ?? '').localeCompare(x.updated_at ?? '') || y.id - x.id);
      if (actives.length === 1) {
        const [only] = actives;
        if (!shown || shown.id === only.id) {
          // store が消した旅行のまま・こちらが付け替えたのに空のまま の時は、使用中の旅行を出す
          if (shownId === tripId || (wrote && shownId === null)) applyActiveTrip(only, only, activeStore);
          return;
        }
        // store が別の生きた旅行。こちらが付けた使用中でなければ触らない（切り替えは DB → store の順）。
        // ただし store がこちらの付けた旅行のままなら、利用者の切り替えの結果（DB）に合わせる
        if (!mine.has(only.id)) {
          if (mine.has(shown.id)) applyActiveTrip(only, only, activeStore);
          return;
        }
      }
      if (round >= VERIFY_ROUNDS) throw new Error('the active trip could not be settled');
      const chosen = shown && !mine.has(shown.id) ? shown : users[0] ?? shown ?? actives[0] ?? all[0];
      if (actives.length === 0) {
        mine.add(chosen.id);
        // 待つ間に store が変わっていた・付けられなかった（利用者の切り替え）時は、store は触らない
        let keep = false;
        await activateNextTrip([chosen], async (next) => {
          const row = await db.activateIfNone(next);
          keep = row === null || row.is_active !== 1 || activeStore.activeTripId() !== shownId || (shown !== undefined && !mine.has(shown.id));
          return row;
        }, {
          setActiveTrip: (t) => { if (!keep) activeStore.setActiveTrip(t); },
          setSelectedCurrency: (c) => { if (!keep) activeStore.setSelectedCurrency(c); },
        });
      } else {
        // 1 件：こちらの付けた使用中を、利用者の旅行へ。2 件以上：残す 1 件（使用中の物）のほかを外す
        const winner = actives.length === 1 || actives.some((t) => t.id === chosen.id) ? chosen : users[0] ?? actives[0];
        const from = actives.filter((t) => t.id !== winner.id).map((t) => t.id);
        await db.moveActive(winner.id, from);
        if (activeStore.activeTripId() === tripId) applyActiveTrip(winner, winner, activeStore);
      }
      wrote = true;
      await pause(TRIP_DELETE_ACTIVE_SETTLE_MS);
    }
  }

  const pause = (ms: number): Promise<void> => new Promise((resolve) => ports.schedule(resolve, ms));

  /** 済みの印の掃き：使用中だった旅行の削除の後で、使用中が 1 件でない時だけ直す */
  async function repairActive(tripId: number, mine: Set<number>): Promise<void> {
    const all = await db.liveTrips();
    if (all.length === 0 || all.filter((t) => t.is_active === 1).length === 1) return;
    await reassign(tripId, true, mine);
  }

  /** 消せなかった名前を返す。旅行の行が無い事を確かめられない時は null（何も消していない） */
  async function removePhotos(marker: TripDeleteMarker): Promise<string[] | null> {
    if (!files) return [];
    if (!(await gone(marker.tripId))) return null;
    // 取引の中では読めない（実体が投げる → この手順は残る）
    const used = photoNamesInUse(await db.imageUris());
    const rest: string[] = [];
    for (const name of marker.photos) {
      if (used.has(photoNameKey(name))) continue;
      try {
        await files.removePhoto(name);
      } catch {
        rest.push(name);
      }
    }
    return rest;
  }

  /** 消せなくても失敗にしない物。返らなければ先へ進む */
  async function bestEffort(run: () => Promise<void>): Promise<void> {
    let cancel = () => {};
    const limit = new Promise<void>((resolve) => {
      cancel = ports.schedule(resolve, TRIP_DELETE_TEMP_FILES_MS);
    });
    try {
      await Promise.race([(async () => run())(), limit]);
    } catch {
      // 写しの掃除。残っても削除は済みとする
    } finally {
      cancel();
    }
  }

  /** Pro+ を読み込む。読み込みが走っている間は、上限まで待つ（`load` は走っている時はすぐ返る） */
  async function loadProPlus(): Promise<void> {
    let expired = false;
    let cancel = () => {};
    let cancelPoll = () => {};
    const limit = new Promise<void>((resolve) => {
      cancel = ports.schedule(() => {
        expired = true;
        resolve();
      }, TRIP_DELETE_LOAD_WAIT_MS);
    });
    const wait = (async () => {
      await proPlus.load();
      while (!expired && proPlus.view().status === 'loading') {
        await new Promise<void>((resolve) => {
          cancelPoll = ports.schedule(resolve, LOAD_POLL_MS);
        });
      }
    })();
    try {
      await Promise.race([wait, limit]);
    } finally {
      cancel();
      cancelPoll();
    }
  }

  async function purgeProPlus(tripId: number, left: Set<TripDeleteLeft>, stuck: Set<'photos' | 'copies'>): Promise<boolean> {
    // 全データの削除の印が在る・読めない間は、Pro+ に書かない（I-10）
    if (allDataMarkerHoldsProPlus(await readAllDataDeleteMarker(kv))) return false;
    const read: ReadSurvivingHistory = (id) => db.surviving(id, TRIP_DELETE_WAIT_AFTER_MS);
    await loadProPlus();
    let result = await proPlus.purge(tripId, read);
    if (result.status === 'stopped' && result.reason === 'stale_memory') {
      await loadProPlus();
      result = await proPlus.purge(tripId, read);
    }
    if (result.status === 'done') return true;
    if (result.status === 'stopped') return false;
    for (const l of result.left) if (l !== 'copies') left.add(l);
    if (result.left.includes('copies')) stuck.add('copies');
    return !result.left.includes('copies');
  }

  type Ran = {
    result: Exclude<TripResumeResult, { kind: 'nothing' }>;
    /** 今の印の中身（引き継ぎに失敗した時に書き戻す） */
    marker: TripDeleteMarker;
    /** まだ消せていない写真の名前 */
    pendingPhotos: string[];
    /** ファイルを消そうとして残った（まだ試していない・在否が分からないは入れない） */
    filesLeft: boolean;
  };

  /**
   * コミットの後の手順（3〜9）。`frontOnly`：DB だけ（記録の掃きと使用中の付け替え）。
   * `initial.done` の印は掃き（記録・写真・Pro+。使用中だった時は使用中の直しも）だけで、済めば印を消す
   */
  async function runRemaining(initial: TripDeleteMarker, frontOnly: boolean): Promise<Ran> {
    let marker = initial;
    const { tripId } = initial;
    const sweeping = initial.done;
    const failed = new Set<TripDeleteStep>();
    const left = new Set<TripDeleteLeft>();
    const dropped = new Set<string>();
    const counts = (): Counts => ({ droppedPhotos: dropped.size, left: [...left] });
    let pendingPhotos: string[] = [...initial.photos];
    const stuck = new Set<'photos' | 'copies'>();
    const ran = (result: Ran['result']): Ran => ({ result, marker, pendingPhotos, filesLeft: stuck.size > 0 });

    /** 消す記録の写真の名前を印に足して書く。書けた時だけ true（I-7） */
    const keepImageUris = async (uris: string[]): Promise<boolean> => {
      if (!files) return true;
      if (!files.docsDir) return false;
      const added = uris.map((uri) => {
        const name = photoFileNameInPhotos(uri, files.docsDir);
        if (name !== null) return name;
        dropped.add(uri);
        return `/${uri}`; // 区切りを持つので、印には入らない
      });
      const next = { ...marker, photos: [...new Set([...marker.photos, ...added])] };
      if ((await writeTripDeleteMarker(kv, next)).result !== 'written') return false;
      marker = { ...next, photos: next.photos.filter(isPhotoFileName) };
      return true;
    };

    const sweep = async (): Promise<boolean> => {
      const r = await db.sweep(tripId, { waitMs: TRIP_DELETE_WAIT_AFTER_MS, keepImageUris });
      if (r.kind === 'trip_present') throw new TripStillThere();
      return r.kind === 'done';
    };

    /** 1 つの手順。false・例外は、その手順を残す（旅行の行が在った時だけは、全部やめる） */
    const step = async (name: TripDeleteStep, run: () => Promise<boolean>): Promise<void> => {
      try {
        if (await run()) failed.delete(name);
        else failed.add(name);
      } catch (e) {
        if (e instanceof TripStillThere) throw e;
        failed.add(name);
      }
    };

    const photos = () => step('photos', async () => {
      let rest: string[] | null;
      try {
        rest = await removePhotos(marker);
      } catch (e) {
        if (e instanceof TripStillThere) throw e;
        rest = null;
      }
      pendingPhotos = rest ?? [...marker.photos];
      // 消そうとした回の結果だけで決める（`rest` が null の回は、何も試していない）
      if (rest !== null && rest.length > 0) stuck.add('photos');
      else if (rest !== null) stuck.delete('photos');
      // 画像のキャッシュと CSV の写しは、写真の成否に関係なく消す
      if (files) {
        await bestEffort(() => files.clearImageCache());
        await bestEffort(() => files.removeCsvTempFiles());
      }
      return rest !== null && rest.length === 0;
    });
    const mine = new Set<number>();
    const active = () => step('active', async () => {
      await reassign(tripId, initial.wasActive, mine);
      return true;
    });
    /** 流れの最後の比べ直し（こちらが使用中を書いた時だけ）。重なった利用者の切り替えで残った食い違いを直す */
    const settleActive = async () => {
      if (mine.size === 0) return;
      await pause(TRIP_DELETE_ACTIVE_SETTLE_MS);
      await step('active', async () => {
        await reassign(tripId, true, mine);
        return true;
      });
    };

    try {
      await step('history', sweep);
      if (!sweeping) await active();
      else if (initial.wasActive) {
        await step('active', async () => {
          await repairActive(tripId, mine);
          return true;
        });
      }
      if (frontOnly) {
        await settleActive();
        return ran(failed.size === 0 ? { kind: 'front_done', tripId, ...counts() } : { kind: 'partial', tripId, remaining: [...failed], ...counts() });
      }
      await step('proplus', async () => (await gone(tripId)) && purgeProPlus(tripId, left, stuck));
      await photos();
      if (!sweeping) {
        await step('language', async () => {
          if (!(await gone(tripId))) return false;
          // 片方が消せなくても、もう片方は消す
          const language = await ports.localLanguage.remove(tripId);
          const regions = await ports.tripRegions.remove(tripId);
          return language && regions;
        });
      }
      // 手順 8：もう一度掃く。後から増えた写真が控えられたら、写真の手順をもう一度
      for (let round = 0; ; round++) {
        const before = marker.photos.length;
        const historyFailed = failed.has('history');
        await step('history', sweep);
        if (failed.has('history') || (marker.photos.length === before && !historyFailed)) break;
        if (round + 1 >= VERIFY_ROUNDS) {
          failed.add('history');
          break;
        }
        await photos();
      }
      if (!sweeping && activeStore.activeTripId() === tripId) await active();
      await settleActive();
    } catch (e) {
      if (!(e instanceof TripStillThere)) throw e;
      await clearTripDeleteMarker(kv);
      return ran({ kind: 'cleared', tripId });
    }

    if (failed.size > 0) return ran({ kind: 'partial', tripId, remaining: [...failed], ...counts() });
    if (sweeping) {
      await clearTripDeleteMarker(kv);
      return ran({ kind: 'swept', tripId, ...counts() });
    }
    // 手順 9：書けなくても残る物は無い（次の起動で空振りするだけ）
    queue.doneThisLaunch.add(markerKey(marker));
    await writeTripDeleteMarker(kv, { ...marker, done: true });
    return ran({ kind: 'done', tripId, ...counts() });
  }

  async function resumeJob(frontOnly: boolean): Promise<TripResumeResult> {
    let tripId: number | null = null;
    /** 旅行の行が無いと確かめた id。確かめる前に落ちた時は、消えた旅行として返さない */
    let gone: number | null = null;
    try {
      const read = await readTripDeleteMarker(kv);
      if (read.kind === 'ok') tripId = read.marker.tripId;
      if (read.kind === 'ok' && read.marker.done && queue.doneThisLaunch.has(markerKey(read.marker))) return { kind: 'nothing' };
      let exists: boolean | null = null;
      if (read.kind === 'ok') {
        const p = await db.presence(read.marker.tripId, TRIP_DELETE_WAIT_AFTER_MS);
        exists = p.kind === 'present' ? true : p.kind === 'absent' ? false : null;
        if (exists === false) gone = read.marker.tripId;
      }
      const action = tripMarkerAction(read, exists);
      if (action === 'nothing') return { kind: 'nothing' };
      if (action === 'wait' || read.kind === 'newer' || read.kind === 'unreadable') return { kind: 'waiting', tripId };
      if (action === 'clear' || read.kind !== 'ok') {
        return (await clearTripDeleteMarker(kv)) === 'failed' ? { kind: 'waiting', tripId } : { kind: 'cleared', tripId };
      }
      return (await runRemaining(read.marker, frontOnly)).result;
    } catch {
      return { kind: 'partial', tripId: gone, remaining: ['unexpected'], droppedPhotos: 0, left: [] };
    }
  }

  type Previous = {
    /** 始められない時の語。始めてよければ null */
    stop: 'previous_pending' | 'not_started' | null;
    settled?: TripSettled;
    /** 写真だけが残った前の印。新しい削除を始められなかった時に書き戻す */
    carried?: TripDeleteMarker;
    /** 新しい印へ引き継ぐ写真の名前 */
    photos: string[];
  };

  /** 前の印の片付け（§3-2 の表）。残りが写真だけなら、名前を引き継いで始めてよい */
  async function settlePrevious(): Promise<Previous> {
    const read = await readTripDeleteMarker(kv);
    if (read.kind === 'none') return { stop: null, photos: [] };
    if (read.kind === 'newer' || read.kind === 'unreadable') return { stop: 'previous_pending', photos: [] };
    let exists: boolean | null = null;
    if (read.kind === 'ok') {
      const p = await db.presence(read.marker.tripId, TRIP_DELETE_WAIT_BEFORE_MS);
      exists = p.kind === 'present' ? true : p.kind === 'absent' ? false : null;
    }
    const action = tripMarkerAction(read, exists);
    if (action === 'wait') return { stop: 'previous_pending', photos: [] };
    if (action === 'clear' || read.kind !== 'ok') {
      return { stop: (await clearTripDeleteMarker(kv)) === 'failed' ? 'not_started' : null, photos: [] };
    }
    const { result, marker, pendingPhotos, filesLeft } = await runRemaining(read.marker, false);
    if (!('left' in result) || result.kind === 'front_done') return { stop: 'previous_pending', photos: [] };
    const settled: TripSettled = { tripId: marker.tripId, droppedPhotos: result.droppedPhotos, left: result.left, ...(filesLeft ? { filesLeft } : {}) };
    if (result.kind === 'done' || result.kind === 'swept') return { stop: null, settled, photos: [] };
    if (result.kind === 'partial' && result.remaining.every((step) => step === 'photos')) return { stop: null, settled, carried: marker, photos: pendingPhotos };
    // ここまで来たのは、前の旅行の行が無いと確かめた時だけ
    return { stop: 'previous_pending', photos: [], settled };
  }

  /** 旅行の行が消えた後の残りを流して、削除の結果にする */
  async function finishDelete(marker: TripDeleteMarker): Promise<TripDeleteResult> {
    try {
      const r = (await runRemaining(marker, false)).result;
      if (r.kind === 'done' || r.kind === 'swept') return { kind: 'done', droppedPhotos: r.droppedPhotos, left: r.left };
      if (r.kind === 'partial') return { kind: 'partial', remaining: r.remaining, droppedPhotos: r.droppedPhotos, left: r.left };
      // 消した後に旅行の行が在った（印は消した）。記録が消えている事があるので「始められなかった」と言わない
      return { kind: 'unsettled' };
    } catch {
      return { kind: 'partial', remaining: ['unexpected'], droppedPhotos: 0, left: [] };
    }
  }

  async function deleteJob(tripId: number, slow: (state: TripDeleteSlow) => void): Promise<TripDeleteResult> {
    let marker: TripDeleteMarker;
    let previous: Previous = { stop: null, photos: [] };
    const told = () => (previous.settled ? { settled: previous.settled } : {});
    /** この削除を始めなかった時の後始末：引き継いだ前の印があれば書き戻し、無ければ消す */
    const giveUp = async () => {
      if (previous.carried) await writeTripDeleteMarker(kv, previous.carried);
      else await clearTripDeleteMarker(kv);
    };
    // 手順 0・1：ここで断る・失敗する時は、この旅行を何も変えていない
    try {
      if (allDataMarkerHoldsProPlus(await readAllDataDeleteMarker(kv))) return { kind: 'not_ready' };
      // 写真の場所が分からないと記録を消せないので、始めない
      if (files && !files.docsDir) return { kind: 'not_started' };
      await loadProPlus();
      const state = proPlusTripState(proPlus.view());
      if (state !== 'ready') return { kind: state };
      const scan = await proPlus.scan();
      if (scan !== 'clear') return { kind: scan === 'newer' ? 'newer_version' : 'not_ready' };
      const reachable = await db.presence(tripId, TRIP_DELETE_WAIT_BEFORE_MS);
      if (reachable.kind === 'unknown') return { kind: 'not_started' };
      if (reachable.kind !== 'present') {
        const own = await readTripDeleteMarker(kv);
        if (reachable.kind !== 'absent' || own.kind !== 'ok' || own.marker.tripId !== tripId) return { kind: 'trip_missing' };
        // この旅行の削除の続き
        slow('partial');
        return await finishDelete(own.marker);
      }
      previous = await settlePrevious();
      if (previous.stop) return { kind: previous.stop, ...told() };
      const target = await db.presence(tripId, TRIP_DELETE_WAIT_BEFORE_MS);
      if (target.kind === 'absent' || target.kind === 'invalid') return { kind: 'trip_missing', ...told() };
      if (target.kind !== 'present') return { kind: 'not_started', ...told() };
      // 表紙の名前は旅行の行にだけ在るので、行を消す前に印へ入れる。消す時は、ほかで使っていない事をもう一度見る
      const cover = files ? await db.coverPhoto(tripId) : null;
      const photos = isPhotoFileName(cover) ? [...previous.photos, cover] : previous.photos;
      marker = { v: 1, tripId, startedAt: ports.now().toISOString(), wasActive: target.isActive, photos, done: false };
      if ((await writeTripDeleteMarker(kv, marker)).result !== 'written') {
        await giveUp();
        return { kind: 'not_started', ...told() };
      }
    } catch {
      // 引き継ぎの印を書いている途中で投げた時も、前の印を戻す
      if (previous.carried) await giveUp().catch(() => undefined);
      return { kind: 'not_started', ...told() };
    }

    slow('unsettled');
    // 手順 2：コミット
    let deleted: DeleteTripRowResult;
    try {
      deleted = await db.deleteRow(tripId, { waitBeforeMs: TRIP_DELETE_WAIT_BEFORE_MS, waitAfterMs: TRIP_DELETE_WAIT_AFTER_MS });
    } catch (error) {
      deleted = { kind: 'unknown', error };
    }
    if (deleted.kind === 'unknown') return { kind: 'unsettled', ...told() };
    if (deleted.kind !== 'deleted') {
      await giveUp();
      return { kind: 'not_started', ...told() };
    }
    slow('partial');
    return { ...(await finishDelete(marker)), ...told() };
  }

  return {
    /**
     * 確認の画面の後の、利用者の操作からだけ呼ぶ（自動で呼ばない）。二重押しは `busy`。
     * `onSlow`：30 秒を超えた時の知らせ（`TripDeleteSlow`。返り値は後から返る。`waiting` の後でも、返れば削除は始まる）
     */
    deleteTrip(tripId: number, options: { onSlow?: (state: TripDeleteSlow) => void } = {}): Promise<TripDeleteResult> {
      if (!Number.isSafeInteger(tripId) || tripId < 1) return Promise.resolve({ kind: 'trip_missing' });
      if (queue.deleting) return Promise.resolve({ kind: 'busy' });
      queue.deleting = true;
      const { onSlow } = options;
      let cancel = () => {};
      /** 時計を今の状態で掛け直す（受けた時＝列で待つ前から） */
      const slow = (state: TripDeleteSlow) => {
        cancel();
        cancel = onSlow ? ports.schedule(() => onSlow(state), TRIP_DELETE_SLOW_MS) : () => {};
      };
      slow('waiting');
      return queue.run(() => deleteJob(tripId, slow)).finally(() => {
        cancel();
        queue.deleting = false;
      });
    },
    /** 起動の続きの前半（§3-11 の 3）。10 秒で待つのをやめるのは呼び手（仕事は列に残る） */
    resumeFront: (): Promise<TripResumeResult> => queue.run(() => resumeJob(true)),
    /** 起動の続きの後半と、前面へ戻った時の再試行。前半を含む（何度流してもよい） */
    resume: (): Promise<TripResumeResult> => queue.run(() => resumeJob(false)),
  };
}
