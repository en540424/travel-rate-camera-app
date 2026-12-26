/**
 * UX-02：旅行タブに出す、旅のしおりの部分（純粋関数）。`buildTripHubScreen` の出来た物を受け取り、旅行タブに出す物だけにする（値と文は作らない）。
 * 旅行タブの上には現在の旅行のカードが在るので、名前・期間・編集・切り替え・残り予算とレート・「旅行の記録」の行は出さない。
 */
import type { ProPlusAccess } from './proplus-access-core';
import type { HubHero, HubScreen, HubSection } from './trip-hub-screen-core';

export type TripTabSection = Extract<HubSection, { kind: 'today' | 'packing' | 'intro' | 'rows' }>;

export type TripTabHub =
  | { kind: 'none' }
  | Extract<HubScreen, { kind: 'loading' | 'failed' | 'noTrip' }>
  | (Omit<Extract<HubScreen, { kind: 'trip' }>, 'sections'> & {
    /** 大きい 1 枚（次の予定・予定なし・読み込み中）。お金の形は出さない */
    hero: HubHero | null;
    sections: TripTabSection[];
  });

export function buildTripTabHub(screen: HubScreen, access: ProPlusAccess): TripTabHub {
  switch (screen.kind) {
    // 使用中の旅行を消した直後だけ起きる。カードが次の旅行に変わる
    case 'notFound':
      return { kind: 'none' };
    // 使えない物の読み込み・失敗は、無料・Pro の人に見せない
    case 'loading':
    case 'failed':
      return access === 'full' || access === 'read_only' ? screen : { kind: 'none' };
    case 'noTrip':
      return screen;
    case 'trip': {
      let hero: HubHero | null = null;
      const sections: TripTabSection[] = [];
      for (const s of screen.sections) {
        // 使えない人には、大きい 1 枚を出さない（お金の形のほかに、Pro+ の保存の読み込み中の形が来る）
        if (s.kind === 'head') hero = s.hero.kind === 'money' || (access !== 'full' && access !== 'read_only') ? null : s.hero;
        else if (s.kind === 'rows') {
          const rows = s.rows.filter((row) => row.key !== 'records');
          if (rows.length > 0) sections.push({ ...s, rows });
        } else if (s.kind === 'today' || s.kind === 'packing' || s.kind === 'intro') sections.push(s);
      }
      return { kind: 'trip', tripId: screen.tripId, accessNotice: screen.accessNotice, blocked: screen.blocked, saveUnknown: screen.saveUnknown, hero, sections };
    }
  }
}

/**
 * 権利が決まっていない（確認中・確かめられない）間に、節の中の帯も紹介も出ない形（旅行が無い・旅行の行を読めない）では、帯（`AccessNotice`）を 1 つ出す。
 * 旅行が在る時と同じ条件：書ける人には出さず、Pro+ の保存を読み込み中の間も出さない。`screen` は旅行タブ用に選ぶ前の、しおりの出来た物
 */
export function needsRightsNotice(screen: HubScreen, access: ProPlusAccess, settled: boolean, plusLoading: boolean): boolean {
  if (settled || plusLoading || (access !== 'upsell' && access !== 'read_only')) return false;
  if (screen.kind === 'failed') return true;
  return screen.kind === 'noTrip' && !screen.accessNotice;
}
