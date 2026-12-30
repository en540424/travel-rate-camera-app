/**
 * Pro+ になった時の案内（`/proplus/welcome`。design/pp01-plus-home-design-2026-12.md §7）：出すかの判断・1 回だけの印の入れ物・画面の中身。
 * 置き場は `plus-welcome.ts`。読めない・書けない時は**出さない**（`trip-intro-closed-core.ts` の印と逆。何度も覆う方が困る）。
 */
import type { TypedTranslator } from '@/i18n';

import type { ProPlusAccess } from './proplus-access-core';
import type { ProPlusLoadStatus } from './proplus-v2-core';

export const PLUS_WELCOME_STORAGE_KEY = 'proplus_welcome_seen_v1';

/** 旅行タブが `usePlusWelcome` へ渡す `ready`。1 つでも欠けたら出さない */
export function plusWelcomeReady(i: {
  access: ProPlusAccess; rightsSettled: boolean; hasTrip: boolean; loadStatus: ProPlusLoadStatus; deleteIncomplete: boolean;
}): boolean {
  // 'empty' は、読めたが Pro+ のデータがまだ無い（なったばかりの人）
  const loaded = i.loadStatus.status === 'ok' || i.loadStatus.status === 'empty';
  return i.access === 'full' && i.rightsSettled && i.hasTrip && loaded && !i.deleteIncomplete;
}

export type PlusWelcomeKv = {
  get(): Promise<string | null | undefined>;
  set(value: string): Promise<void>;
};

export type PlusWelcomeStore = {
  /** 未見なら印を付ける。重ねて呼んでも読み書きは 1 組。例外を出さない */
  claim(): Promise<void>;
  /** 印を付けた回の「開いてよい」を 1 回だけ受け取る。受け取るまで残る（印を付ける間に画面を離れた時のため） */
  takeOpen(): boolean;
};

/** kv が null（Web）は、自動では出さない */
export function createPlusWelcomeStore(kv: PlusWelcomeKv | null): PlusWelcomeStore {
  let claiming: Promise<void> | null = null;
  let open = false;
  return {
    claim() {
      if (kv === null) return Promise.resolve();
      claiming ??= (async () => {
        try {
          if ((await kv.get()) != null) return;
          // 開く前に付ける。書けなければ開かない
          await kv.set('1');
          open = true;
        } catch {
          // 次に前面へ来た時にやり直す
        }
      })().finally(() => {
        claiming = null;
      });
      return claiming;
    },
    takeOpen() {
      const was = open;
      open = false;
      return was;
    },
  };
}

export type PlusWelcomeHref =
  | { pathname: '/proplus/import' | '/proplus/schedule'; params: { tripId: string } }
  | { pathname: '/proplus/lists'; params: { kind: 'packing' | 'shopping'; scope: 'trip'; tripId: string } };

export type PlusWelcomeRow = {
  key: 'schedule' | 'packing' | 'shopping';
  title: string;
  sub: string;
  a11y: string;
  href: PlusWelcomeHref;
};

export type PlusWelcomeView =
  /** 権利が `full` でない（直に開いた時）。今の Pro+ の画面と同じ案内 */
  | { kind: 'denied' }
  | { kind: 'noTrip' }
  | {
    kind: 'ready';
    tag: string; title: string; body: string;
    rows: PlusWelcomeRow[];
    more: { title: string; text: string };
    open: string; later: string;
  };

export function buildPlusWelcome(i: {
  access: ProPlusAccess;
  trip: { id: number; name: string } | null;
  /** 旅程の読み取りの入口が在る Build か（`config/itinerary-gate.ts`） */
  itineraryOpen: boolean;
  t: TypedTranslator;
}): PlusWelcomeView {
  const { access, trip, itineraryOpen, t } = i;
  if (access !== 'full') return { kind: 'denied' };
  if (trip === null) return { kind: 'noTrip' };
  const tripId = String(trip.id);
  const join = (a: string, b: string) => t('proplus.ui.listJoin', { a, b });
  const row = (key: PlusWelcomeRow['key'], title: string, sub: string, href: PlusWelcomeHref): PlusWelcomeRow => ({ key, title, sub, a11y: join(title, sub), href });
  return {
    kind: 'ready',
    tag: t('proplus.welcome.tag'),
    title: t('proplus.welcome.title'),
    body: t('proplus.welcome.body', { name: trip.name }),
    rows: [
      row('schedule', t('proplus.welcome.schedule.title'), t(itineraryOpen ? 'proplus.welcome.schedule.paste' : 'proplus.welcome.schedule.manual'),
        { pathname: itineraryOpen ? '/proplus/import' : '/proplus/schedule', params: { tripId } }),
      row('packing', t('proplus.welcome.packing.title'), t('proplus.welcome.packing.sub'),
        { pathname: '/proplus/lists', params: { kind: 'packing', scope: 'trip', tripId } }),
      row('shopping', t('proplus.welcome.shopping.title'), t('proplus.welcome.shopping.sub'),
        { pathname: '/proplus/lists', params: { kind: 'shopping', scope: 'trip', tripId } }),
    ],
    more: {
      title: t('proplus.welcome.more'),
      text: [t('proplus.feature.map.title'), t('proplus.reminders.title'), t('proplus.notes.title'), t('proplus.attachments.title')].reduce(join),
    },
    open: t('proplus.welcome.open'),
    later: t('proplus.welcome.later'),
  };
}
