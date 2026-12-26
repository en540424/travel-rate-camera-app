/**
 * 通知の予約の実行（W-16b・設計書 world-data §5-4・px07-08 の W-16b の行）。何を予約するかは `planNotifications`、ここは OS の口へ流すだけ。
 * React・expo に依らない（偽の口で `node --test` できる）。
 *
 * ■ 守ること
 * - OS の番号はリマインダーから決まる（`proplus-reminder:<id>`）。同じ番号の予約は置き換わる
 * - OS の口を触る仕事は1本の列。同期は1つにまとめ、始まる時に最後の材料を使う
 * - **削除（取り消し）を待たせない**：同期は呼び出しの合間に削除の有無を見て降りる。1回の呼び出しは engine の上限（10秒）より短く切る
 * - 全部の取り消しの後、同じ（消す前の）データからは予約し直さない。全部の取り消しが終わるまで新しい予約を始めない
 * - **OS の中身が正**。予約の `data` に時刻と文の指紋を入れ、一覧で読み返して計画する（対応表は、一覧が読めない時の控えと PX-07 の相手）
 * - 時間切れにした予約が、削除の後で効いたら、その番号を取り消す
 * - 題名・予定の名前はログに出さない
 */
import { requestNotificationSync } from './notification-signal';
import { ProPlusHookTimeoutError, withTimeLimit } from './proplus-engine-core';
import type { DesiredNotification, NotificationCancel, NotificationPlan, ScheduledEntry, ScheduledMap } from './proplus-notifications-core';
import { PROPLUS_KV_KEYS, type ProPlusKvPort } from './proplus-storage-core';
import type { ProPlusStateV2 } from './proplus-v2-core';

export type NotificationPermission = 'granted' | 'denied' | 'undetermined';

/** OS の口。実体は `notification-adapter.ts` */
export type NotificationPort = {
  /** 同じ `id` の予約は置き換える。`data` は一覧でそのまま読み返せること */
  schedule: (n: { id: string; title: string; body: string; date: Date; data: { fireAt: string; sig: string } }) => Promise<void>;
  cancel: (id: string) => Promise<void>;
  /** 予約を全部取り消し、表示済みの通知も消す */
  cancelAll: () => Promise<void>;
  /** 予約中の物。`fireAt`・`sig` は予約の時の `data`（無い・形が違うことがある） */
  listScheduled: () => Promise<{ id: string; fireAt?: unknown; sig?: unknown }[]>;
  /** もう出ている（通知の一覧に残っている）通知 */
  listPresented: () => Promise<{ id: string }[]>;
  /** 出ている通知を1件消す（予約には触らない） */
  dismiss: (id: string) => Promise<void>;
  getPermission: () => Promise<NotificationPermission>;
  requestPermission: () => Promise<NotificationPermission>;
  /** 通知が押された時（閉じた状態から開いた時の分は、登録の時に1回だけ） */
  addTapListener: (cb: (id: string) => void) => () => void;
};

/** 同期の材料。`data` は計画の元の状態（全部の取り消しで消したデータかを、参照で見分ける） */
export type NotificationFacts = {
  data: ProPlusStateV2;
  plan: (scheduled: ScheduledMap) => NotificationPlan;
  /** そのリマインダー（か旅行）が消されたと言い切れる時だけ true。出ている通知を消す相手はこれで決める */
  gone?: (reminderId: string) => boolean;
};

/** iOS が 1 つのアプリに持てる予約の数。計画は `notificationMaxScheduled` 件までで、差は取り消せない予約が残った時の余り */
const OS_PENDING_LIMIT = 64;

export const NOTIFICATION_ID_PREFIX = 'proplus-reminder:';
export const notificationId = (reminderId: string): string => `${NOTIFICATION_ID_PREFIX}${reminderId}`;

/** OS・kv・DB の1回の上限と、削除の口の上限（どちらも engine の 10 秒の中に収める） */
export const NOTIFICATION_CALL_TIMEOUT_MS = 3_000;
export const NOTIFICATION_CANCEL_TIMEOUT_MS = 5_000;

/** OS の一覧を、計画の「予約済み」の形にする。自分の番号だけ。中身が分からない物は時刻を空にする（＝計画が予約し直すか取り消す） */
function scheduledInOs(listed: Awaited<ReturnType<NotificationPort['listScheduled']>>): Record<string, ScheduledEntry> {
  const out: Record<string, ScheduledEntry> = {};
  for (const { id, fireAt, sig } of listed) {
    if (!id.startsWith(NOTIFICATION_ID_PREFIX)) continue;
    const known = typeof fireAt === 'string' && typeof sig === 'string';
    out[id.slice(NOTIFICATION_ID_PREFIX.length)] = { osId: id, fireAt: known ? fireAt : '', sig: known ? sig : '' };
  }
  return out;
}

export type NotificationScheduler = ReturnType<typeof createNotificationScheduler>;

/** 形の合う項目だけ。読めない値は空（対応表は派生の値） */
function parseMap(raw: string | null): Record<string, ScheduledEntry> {
  const out: Record<string, ScheduledEntry> = {};
  try {
    const v: unknown = JSON.parse(raw ?? '{}');
    if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
    for (const [id, e] of Object.entries(v as Record<string, Partial<ScheduledEntry> | null>)) {
      if (typeof e?.osId === 'string' && typeof e.fireAt === 'string') out[id] = { osId: e.osId, fireAt: e.fireAt, ...(typeof e.sig === 'string' ? { sig: e.sig } : {}) };
    }
  } catch {
    // 壊れた対応表は空として扱い、OS の一覧と照らして作り直す
  }
  return out;
}

export function createNotificationScheduler(port: NotificationPort) {
  let tail: Promise<unknown> = Promise.resolve();
  let queued: Promise<boolean> | null = null;
  let latest: { kv: ProPlusKvPort; facts: () => Promise<NotificationFacts | null> } | null = null;
  /** 削除の口が呼ばれるたびに進む */
  let epoch = 0;
  /** 列で待っている・走っている削除の数 */
  let deleting = 0;
  /** 終わったと分かっていない全部の取り消しの数 */
  let cancellingAll = 0;
  let purged: ProPlusStateV2 | null = null;
  /** 消す呼び出しが返らなかった通知の番号。次からは最後に回す（先頭の 1 件のせいで、ほかが消えないままにならない） */
  const slowDismiss = new Set<string>();
  /** 同期の中の取り消しが返らなかった番号。扱いは `slowDismiss` と同じ。予約の一覧から消えたら外す */
  const slowCancel = new Set<string>();

  function enqueue<T>(job: () => Promise<T>): Promise<T> {
    const run = tail.then(job, job);
    tail = run.catch(() => undefined);
    return run;
  }
  const limit = <T>(run: () => Promise<T>, ms = NOTIFICATION_CALL_TIMEOUT_MS): Promise<T> => withTimeLimit(run, ms);
  const attempt = (run: () => Promise<unknown>): Promise<boolean> => run().then(() => true, () => false);

  /** 1件の取り消し。時間切れの後で効いたら合図を出す（戻った予約を消していれば、次の同期が OS の一覧と照らして予約し直す） */
  async function cancelOne(id: string, ms = NOTIFICATION_CALL_TIMEOUT_MS): Promise<void> {
    let call: Promise<void> | null = null;
    try {
      await limit(() => (call = port.cancel(id)), ms);
    } catch (e) {
      if (e instanceof ProPlusHookTimeoutError && call) (call as Promise<void>).then(requestNotificationSync, () => undefined);
      throw e;
    }
  }

  /** 同期の中の 1 件の取り消し。返らなかった番号に印を付け、取れたら外す */
  async function cancelMarked(osId: string): Promise<void> {
    try {
      await cancelOne(osId);
      slowCancel.delete(osId);
    } catch (e) {
      if (e instanceof ProPlusHookTimeoutError) slowCancel.add(osId);
      throw e;
    }
  }

  async function reserve(d: DesiredNotification): Promise<boolean> {
    const id = notificationId(d.reminderId);
    const at = epoch;
    let call: Promise<void> | null = null;
    try {
      await limit(() => (call = port.schedule({ id, title: d.title, body: d.eventTitle ?? '', date: new Date(d.fireAt), data: { fireAt: d.fireAt, sig: d.sig } })));
      return true;
    } catch (e) {
      if (e instanceof ProPlusHookTimeoutError && call) {
        (call as Promise<void>).then(() => {
          // 待つ間に削除があった：消したはずの題名で鳴らさない（削除が未完了の間は同期が動かないので、ここで取り消す）。
          // 古い時刻・文が後から効いた分は、次の同期が OS の中身を見て直す
          if (epoch !== at) void enqueue(() => attempt(() => cancelOne(id))).then(requestNotificationSync);
          else requestNotificationSync();
        }, () => undefined);
      }
      return false;
    }
  }

  /** 1回分。全部済んだら true。何もしなくてよい時も true */
  async function pass(kv: ProPlusKvPort, facts: () => Promise<NotificationFacts | null>): Promise<boolean> {
    const startedAt = epoch;
    const yielded = () => deleting > 0 || epoch !== startedAt;
    if (yielded()) return false;
    const f = await limit(facts);
    if (!f) return true;
    if (yielded()) return false;
    const raw = await limit(() => kv.get(PROPLUS_KV_KEYS.notifications)).catch(() => null);
    const listed = await limit(() => port.listScheduled()).catch(() => null);
    if (yielded()) return false;
    const scheduled = listed === null ? parseMap(raw) : scheduledInOs(listed);
    const plan = f.plan(scheduled);
    if (plan.kind === 'keep') return true;
    if (plan.kind === 'sync' && purged !== null) {
      if (f.data === purged) return true;
      purged = null;
    }
    const next: Record<string, ScheduledEntry> = { ...scheduled };
    const drop = (osId: string) => {
      for (const [id, e] of Object.entries(next)) if (e.osId === osId) delete next[id];
    };
    const held = () => Object.keys(next).length;
    let complete = listed !== null;

    let toSchedule: DesiredNotification[] = [];
    /** 取り消せなければ、新しい時刻・文へ置き換える物 */
    let moved: DesiredNotification[] = [];
    let targets = plan.cancel.map((c) => c.osId);
    if (plan.kind === 'sync') {
      const permission = await limit(() => port.getPermission()).catch(() => null);
      if (permission === null) complete = false;
      if (permission === 'granted') {
        if (cancellingAll === 0) {
          toSchedule = plan.schedule;
          // 一覧が読めない時は、OS に在るか分からないので足さない
          if (listed !== null) moved = plan.moved ?? [];
        } else if (plan.schedule.length > 0) complete = false;
      }
      // 同じ番号で予約し直す物は取り消さない（置き換わる。遅れた取り消しが新しい予約を消さない）
      const replaced = new Set(toSchedule.map((d) => notificationId(d.reminderId)));
      targets = targets.filter((id) => !replaced.has(id));
    }
    /** 取り消せなかった番号 */
    const stuck = new Set<string>();
    const tryCancel = async (osId: string): Promise<'ok' | 'failed' | 'timeout'> => {
      try {
        await cancelMarked(osId);
        drop(osId);
        return 'ok';
      } catch (e) {
        stuck.add(osId);
        complete = false;
        return e instanceof ProPlusHookTimeoutError ? 'timeout' : 'failed';
      }
    };
    if (listed !== null) {
      const pending = new Set(listed.map((l) => l.id));
      for (const osId of slowCancel) if (!pending.has(osId)) slowCancel.delete(osId);
    }
    // 一覧が読めない時（対応表からの計画）は、順を変えない
    const queue = listed === null ? targets : [...targets].sort((a, b) => Number(slowCancel.has(a)) - Number(slowCancel.has(b)));
    /** 返らない取り消しが出たので、新しい予約の後に回した番号 */
    let deferred: string[] = [];
    for (let i = 0; i < queue.length; i++) {
      if (yielded()) return false;
      // 予約する物が在る時は、残りを 1 件ずつ待たずに予約へ進む。無い時は急がないので、続けて全部試す
      if ((await tryCancel(queue[i])) === 'timeout' && listed !== null && toSchedule.length > 0) {
        deferred = queue.slice(i + 1);
        complete = false;
        break;
      }
    }
    // 後へ回した分は、同じ回で全部試す（次の同期へ回すと、消した物が今より多く鳴り残る）。削除が割り込んだら降りる
    const cancelDeferred = async () => {
      while (deferred.length > 0 && !yielded()) await tryCancel(deferred.shift()!);
    };
    // 出ている通知（題名が残る）は、予約の一覧にも対応表にも無い。出ている一覧から、消した物の分だけを消す
    if (f.gone) {
      const shown = await limit(() => port.listPresented()).catch(() => null);
      if (shown === null) complete = false;
      const slowLast = [...(shown ?? [])].sort((a, b) => Number(slowDismiss.has(a.id)) - Number(slowDismiss.has(b.id)));
      for (const { id } of slowLast) {
        if (yielded()) return false;
        if (!id.startsWith(NOTIFICATION_ID_PREFIX) || !f.gone(id.slice(NOTIFICATION_ID_PREFIX.length))) continue;
        try {
          await limit(() => port.dismiss(id));
          slowDismiss.delete(id);
        } catch (e) {
          complete = false;
          // 返らない時は、残りは次の同期へ回す（1 件ずつ時間切れを待つと、新しい予約が遅れる）
          if (e instanceof ProPlusHookTimeoutError) {
            slowDismiss.add(id);
            break;
          }
        }
      }
    }
    // 枠：鳴るべき早い物（計画の 50 件）を全部入れるのが先。50 件を超えるのは、取り消せない予約が残っている時だけ。
    // OS の上限に達した時は、今入れる物より後に鳴る予約を、取り消せる物から遠い順に 1 つ外してから入れる
    let cancelHangs = false;
    const firesLater = (e: ScheduledEntry, than: string) => Date.parse(e.fireAt ?? '') > Date.parse(than);
    const makeRoom = async (than: string): Promise<void> => {
      const far = Object.entries(next)
        .filter(([, e]) => !stuck.has(e.osId) && firesLater(e, than))
        .sort(([, a], [, b]) => Date.parse(b.fireAt ?? '') - Date.parse(a.fireAt ?? ''));
      for (const [id, e] of far) {
        if (cancelHangs || yielded()) return;
        try {
          await cancelMarked(e.osId);
          delete next[id];
          complete = false;
          return;
        } catch (err) {
          stuck.add(e.osId);
          // 返らない時は、ほかの相手を 1 件ずつ待たない
          if (err instanceof ProPlusHookTimeoutError) cancelHangs = true;
        }
      }
    };
    for (const d of toSchedule) {
      if (yielded()) return false;
      const osId = notificationId(d.reminderId);
      const added = !next[d.reminderId];
      // 枠が足りない時は、後へ回した取り消しを先に済ませる
      if (added && held() >= OS_PENDING_LIMIT) await cancelDeferred();
      if (yielded()) return false;
      if (added && held() >= OS_PENDING_LIMIT) {
        await makeRoom(d.fireAt);
        if (yielded()) return false;
        if (held() >= OS_PENDING_LIMIT) {
          complete = false;
          continue;
        }
      }
      if (await reserve(d)) {
        next[d.reminderId] = { osId, fireAt: d.fireAt, sig: d.sig };
      } else {
        complete = false;
        // 時刻・文が変わった物を置き換えられない：古い予約は鳴らさない
        if (next[d.reminderId] && !yielded() && (await attempt(() => cancelOne(osId)))) {
          delete next[d.reminderId];
        }
      }
    }
    await cancelDeferred();
    // 取り消せなかった物がまだ鳴るリマインダーなら、古い時刻・文で鳴らさない：同じ番号なので置き換わる（数は増えない）
    for (const d of moved) {
      const osId = notificationId(d.reminderId);
      if (!stuck.has(osId)) continue; // 取り消せた物は入れ直さない。`stuck` の物は `makeRoom` も外さないので、枠の数は変わらない
      if (yielded()) return false;
      // 取り消しを待つ間に、消した・契約が切れた・旅行が終わった・中身が変わった事がある（どれも `yielded` には出ない）。材料を読み直して、今の中身だけを入れる
      const again = await limit(facts).then((x) => x?.plan(next)).catch(() => undefined);
      if (yielded()) return false;
      const now = again?.kind === 'sync' ? [...again.schedule, ...(again.moved ?? [])].find((x) => x.reminderId === d.reminderId) : undefined;
      if (now && (await reserve(now))) next[d.reminderId] = { osId, fireAt: now.fireAt, sig: now.sig };
    }
    if (yielded()) return false;
    const json = JSON.stringify(next);
    if (json !== (raw ?? '{}') && !(await attempt(() => limit(() => kv.set(PROPLUS_KV_KEYS.notifications, json))))) complete = false;
    return complete;
  }

  return {
    /** 予約を今の状態へ合わせる。待っている同期があれば、それへまとめる。全部済んだら true。投げない */
    sync(kv: ProPlusKvPort, facts: () => Promise<NotificationFacts | null>): Promise<boolean> {
      latest = { kv, facts };
      queued ??= enqueue(async () => {
        queued = null;
        const run = latest!;
        return pass(run.kv, run.facts).catch(() => false);
      });
      return queued;
    },

    /** 削除の口（PX-06・PX-07）：1件ずつ取り消す。1つでも取り消せなければ投げる（呼び手が残りとして扱う） */
    cancel(list: readonly NotificationCancel[]): Promise<void> {
      epoch++;
      deleting++;
      return enqueue(async () => {
        const deadline = Date.now() + NOTIFICATION_CANCEL_TIMEOUT_MS;
        let failure: unknown;
        try {
          for (const { osId } of list) {
            const rest = deadline - Date.now();
            if (rest <= 0) throw new ProPlusHookTimeoutError();
            try {
              await cancelOne(osId, Math.min(rest, NOTIFICATION_CALL_TIMEOUT_MS));
            } catch (e) {
              failure ??= e;
            }
          }
          if (failure !== undefined) throw failure;
        } finally {
          deleting--;
        }
      });
    },

    /** 削除の口（PX-06・PX-08）：全部取り消す。`before` は消す時点の store のデータ。失敗・時間切れは投げる（削除が「未完了」に残る） */
    cancelAll(before: ProPlusStateV2): Promise<void> {
      epoch++;
      deleting++;
      cancellingAll++;
      purged = before;
      return enqueue(async () => {
        const call = (async () => port.cancelAll())();
        const settled = () => {
          cancellingAll--;
          requestNotificationSync(); // 降りた同期・時間切れの後に効いた分を、合わせ直す
        };
        call.then(settled, settled);
        try {
          await limit(() => call, NOTIFICATION_CANCEL_TIMEOUT_MS);
        } finally {
          deleting--;
        }
      });
    },

    /** 今の許可（読めなければ null） */
    permission(): Promise<NotificationPermission | null> {
      return limit(() => port.getPermission()).catch(() => null);
    },

    /** 許可を求める。**利用者がボタンを押した時だけ呼ぶ**。OS の窓を待つので、列にも時間の上限にも入れない */
    async requestPermission(): Promise<NotificationPermission | null> {
      try {
        const result = await port.requestPermission();
        requestNotificationSync();
        return result;
      } catch {
        return null;
      }
    },

    /** 自分の予約の通知が押された時に呼ぶ */
    onTap(cb: () => void): () => void {
      try {
        return port.addTapListener((id) => {
          if (id.startsWith(NOTIFICATION_ID_PREFIX)) cb();
        });
      } catch {
        return () => undefined;
      }
    },
  };
}
