/**
 * 通知の予約の実行（W-16b・設計書 world-data §5-4・px07-08 の W-16b の行）。何を予約するかは `planNotifications`、ここは OS の口へ流すだけ。
 * React・expo に依らない（偽の口で `node --test` できる）。
 *
 * ■ 守ること
 * - OS の番号はリマインダーから決まる（`proplus-reminder:<id>`）。同じ番号の予約は置き換わる
 * - OS の口を触る仕事は1本の列。同期は1つにまとめ、始まる時に最後の材料を使う
 * - **削除（取り消し）を待たせない**：同期は呼び出しの合間に削除の有無を見て降りる。1回の呼び出しは engine の上限（10秒）より短く切る
 * - 全部の取り消しの後、同じ（消す前の）データからは予約し直さない。全部の取り消しが終わるまで新しい予約を始めない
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
  /** 同じ `id` の予約は置き換える */
  schedule: (n: { id: string; title: string; body: string; date: Date }) => Promise<void>;
  cancel: (id: string) => Promise<void>;
  /** 予約を全部取り消し、表示済みの通知も消す */
  cancelAll: () => Promise<void>;
  /** 予約中の番号 */
  listIds: () => Promise<string[]>;
  getPermission: () => Promise<NotificationPermission>;
  requestPermission: () => Promise<NotificationPermission>;
  /** 通知が押された時（閉じた状態から開いた時の分は、登録の時に1回だけ） */
  addTapListener: (cb: (id: string) => void) => () => void;
};

/** 同期の材料。`data` は計画の元の状態（全部の取り消しで消したデータかを、参照で見分ける） */
export type NotificationFacts = { data: ProPlusStateV2; plan: (scheduled: ScheduledMap) => NotificationPlan };

export const NOTIFICATION_ID_PREFIX = 'proplus-reminder:';
export const notificationId = (reminderId: string): string => `${NOTIFICATION_ID_PREFIX}${reminderId}`;

/** OS・kv・DB の1回の上限と、削除の口の上限（どちらも engine の 10 秒の中に収める） */
export const NOTIFICATION_CALL_TIMEOUT_MS = 3_000;
export const NOTIFICATION_CANCEL_TIMEOUT_MS = 5_000;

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
  let queued: Promise<void> | null = null;
  let latest: { kv: ProPlusKvPort; facts: () => Promise<NotificationFacts | null> } | null = null;
  /** 削除の口が呼ばれるたびに進む */
  let epoch = 0;
  /** 列で待っている・走っている削除の数 */
  let deleting = 0;
  /** 終わったと分かっていない全部の取り消しの数 */
  let cancellingAll = 0;
  let purged: ProPlusStateV2 | null = null;
  /** 番号ごとの、最後に始めた予約の呼び出し */
  const newest = new Map<string, symbol>();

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

  async function reserve(d: DesiredNotification): Promise<boolean> {
    const id = notificationId(d.reminderId);
    const at = epoch;
    const mine = Symbol();
    newest.set(id, mine);
    let call: Promise<void> | null = null;
    try {
      await limit(() => (call = port.schedule({ id, title: d.title, body: d.eventTitle ?? '', date: new Date(d.fireAt) })));
      return true;
    } catch (e) {
      if (e instanceof ProPlusHookTimeoutError && call) {
        (call as Promise<void>).then(() => {
          // 待つ間に削除があった・同じ番号を予約し直した：古い題名・時刻が残るので、取り消してから合わせ直す（番号しか読めず、後からは見分けられない）
          if (epoch !== at || newest.get(id) !== mine) void enqueue(() => attempt(() => cancelOne(id))).then(requestNotificationSync);
          else requestNotificationSync();
        }, () => undefined);
      }
      return false;
    }
  }

  async function pass(kv: ProPlusKvPort, facts: () => Promise<NotificationFacts | null>): Promise<void> {
    const startedAt = epoch;
    const yielded = () => deleting > 0 || epoch !== startedAt;
    if (yielded()) return;
    const f = await limit(facts);
    if (!f || yielded()) return;
    const raw = await limit(() => kv.get(PROPLUS_KV_KEYS.notifications)).catch(() => null);
    const map = parseMap(raw);
    const listed = await limit(() => port.listIds()).catch(() => null);
    if (yielded()) return;
    const inOs = listed === null ? null : new Set(listed);
    // 対応表に在って OS に無い物は外してから計画する（＝予約し直す）
    const scheduled = inOs === null ? map : Object.fromEntries(Object.entries(map).filter(([, e]) => inOs.has(e.osId)));
    const plan = f.plan(scheduled);
    if (plan.kind === 'keep') return;
    if (plan.kind === 'sync' && purged !== null) {
      if (f.data === purged) return;
      purged = null;
    }
    const mine = (listed ?? []).filter((id) => id.startsWith(NOTIFICATION_ID_PREFIX));
    const next: Record<string, ScheduledEntry> = { ...(plan.kind === 'sync' ? scheduled : map) };
    const drop = (osId: string) => {
      for (const [id, e] of Object.entries(next)) if (e.osId === osId) delete next[id];
    };

    let toSchedule: DesiredNotification[] = [];
    let targets: string[];
    if (plan.kind === 'cancel_all') {
      targets = [...plan.cancel.map((c) => c.osId), ...mine];
    } else {
      const granted = (await limit(() => port.getPermission()).catch(() => null)) === 'granted';
      if (granted && cancellingAll === 0) toSchedule = plan.schedule;
      // 同じ番号で予約し直す物は取り消さない（置き換わる。遅れた取り消しが新しい予約を消さない）
      const replaced = new Set(toSchedule.map((d) => notificationId(d.reminderId)));
      const mapped = new Set(Object.values(scheduled).map((e) => e.osId));
      const wanted = new Set(plan.desired.map((d) => notificationId(d.reminderId)));
      // 自分の番号で対応表に無い物：あるべき集合に在れば残し（上の予約で置き換わる）、無ければ取り消す
      targets = [...plan.cancel.map((c) => c.osId).filter((id) => !replaced.has(id)), ...mine.filter((id) => !mapped.has(id) && !wanted.has(id))];
    }
    for (const osId of new Set(targets)) {
      if (yielded()) return;
      if (await attempt(() => cancelOne(osId))) drop(osId);
    }
    for (const d of toSchedule) {
      if (yielded()) return;
      const osId = notificationId(d.reminderId);
      if (await reserve(d)) {
        next[d.reminderId] = { osId, fireAt: d.fireAt, sig: d.sig };
      } else if (next[d.reminderId] && !yielded()) {
        // 時刻・文が変わった物を置き換えられない：古い予約は鳴らさない
        if (await attempt(() => cancelOne(osId))) delete next[d.reminderId];
      }
    }
    if (yielded()) return;
    const json = JSON.stringify(next);
    if (json !== (raw ?? '{}')) await attempt(() => limit(() => kv.set(PROPLUS_KV_KEYS.notifications, json)));
  }

  return {
    /** 予約を今の状態へ合わせる。待っている同期があれば、それへまとめる。投げない */
    sync(kv: ProPlusKvPort, facts: () => Promise<NotificationFacts | null>): Promise<void> {
      latest = { kv, facts };
      queued ??= enqueue(async () => {
        queued = null;
        const run = latest!;
        await pass(run.kv, run.facts).catch(() => undefined);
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
