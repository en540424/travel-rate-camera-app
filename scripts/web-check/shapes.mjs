// 公開する形ごとの、画面の表の上書き（`run.mjs --shape`・`merge.mjs --shape`）。`screens.mjs` の行は足さない・変えない。
// 行の上書き：expect（出るはず）・forbid（出てはいけない文）・forbidControls（押せる形で在ってはいけないボタン）・
// expectPath（転送されるのが正しい道）・seed・titleKey。どれも根拠は画面のコード（出た物に合わせて直さない）
import { NAMES } from './seed.mjs';

const k = (key, params) => ({ key, params });

/** `seed`：見本の種類を揃える（省くと行のまま）。`lang`：画面の言語が固定の形（ブラウザの言語は `--lang` のまま） */
export const SHAPES = {
  P0: { label: '今のままの公開の形・無料', lang: 'ja' },
  P1: { label: 'Pro+ を開けた形・Pro+ の契約中' },
  P2: { label: 'Pro+ を開けた形・契約切れ（データがある）' },
  P3: { label: 'Pro+ を開けた形・無料・データなし' },
  PR: { label: 'Pro+ を開けた形・Pro の契約中・データなし' },
};

/** 開発用・検証用の表示（どの形でも出てはいけない） */
export const DEV_FORBID = [
  k('proplus.home.devNotice'), k('proplus.home.qaNotice'), k('proplusPlans.qa.build'), k('proplusPlans.qa.dev'), k('proplusCallout.devNote'),
  k('proplusPlans.badge.devMock'), k('proplusPlans.badge.preparing'), k('aiTranslate.dev.mock'),
  '開発用', '翻訳PoC', 'DEV版',
];

/** 閉じている AI の機能の名前（どの形でも出てはいけない） */
export const AI_FORBID = [
  k('proplus.assist.title'), k('proplus.assist.entry.button'), k('proplus.feature.aiText.title'), k('proplus.feature.aiVoice.title'),
  k('proplus.compare.aiTranslate'),
];

/** 語の境目つき・大文字小文字の区別あり（Detail や E-Mail に当てない）。ドイツ語の AI は KI */
export const AI_WORDS = { ja: ['AI', '相談'], en: ['AI'], de: ['KI', 'AI'] };

/** Pro+ の中の追加・保存・編集のボタン（契約切れ・無料で押せてはいけない） */
export const WRITE_CONTROLS = [
  'common.save', 'common.delete', 'common.edit', 'proplus.ui.add', 'proplus.schedule.add', 'proplus.import.entry', 'proplus.map.add',
  'proplus.notes.add', 'proplus.lists.add', 'proplus.lists.copy.action', 'proplus.reminders.add', 'proplus.attachments.add.image',
  'proplus.attachments.add.url', 'proplus.place.delete.button', 'proplus.event.delete.button', 'proplus.notes.delete.button',
  'proplus.lists.delete.button', 'proplus.reminders.delete.button', 'proplus.assist.entry.button', 'calendar.proPlus.add',
];

/** 旅のしおりの「旅行を編集」は旅行（無料の機能）の編集で、ドイツ語は `common.edit` と同じ字になるので、その 1 つを外す */
const TRIP_HUB_CONTROLS = WRITE_CONTROLS.filter((key) => key !== 'common.edit');

const PUBLIC_WEB_SKIP = { 'fx-settings': 'Web の本番（__DEV__ でない）では為替の自動取得の入口を隠し、画面は空（実機は別）' };

const HOME_SKIP = '新しい旅行ホーム・今日の流れ・案内は Pro+ の契約中だけ（P1 で見る。ほかの形の旅行タブは core の trip の行）';

const COLORS_SKIP = '配色と表紙の組は、契約中（P1）と Pro+ のデータが無い形（P3・PR）で見る';

/** Pro+ の旅行ホームの形の行（`home` の全部と、表紙の組の中の `cover-home-…`） */
const isHomeRow = (s) => s.group === 'home' || s.name.startsWith('cover-home-');

const isProPlusScreen = (s) => !s.root;
const readOnly = k('proplus.ui.access.readOnly');
const upsell = k('proplus.ui.access.upsell');
/** 下タブの Pro+ のカードの、権利もデータも無い人の文 */
const shortcutUpsell = k('itemDetail.place.upsell');
/** `/proplus` は旅行タブへの転送（UX-02 U9b）。使えない Pro+ の画面から戻された時も、旅行タブで終わる */
const tripAway = { titleKey: null, expect: [k('settings.section.tripRate')], expectPath: '/trip' };
/** 中継が無い公開の形では AI翻訳の行が出ないので、直の道で開いても旅行タブへ移る */
const aiTranslateAway = tripAway;
const without = (expect, names) => expect.filter((e) => !names.includes(e));

/** P0：Pro+ の画面は最初の画面へ戻るのが正しい。どの画面にも Pro+ と表示言語の節が出ない */
function p0(s) {
  if (s.group === 'states' && (isProPlusScreen(s) || s.seed === 'owners')) return { skip: 'Pro+ の画面の状態（戻る事は proplus の組で見る）' };
  const hide = ['Pro+', k('settings.language.title')];
  if (isProPlusScreen(s)) return { titleKey: null, expect: [k('app.name'), NAMES.liveTrip.long], expectPath: '/', forbid: hide };
  return { forbid: hide };
}

/** P1：契約中。閉じている相談は入口へ戻る */
function p1(s) {
  if (s.file === 'assist' && isProPlusScreen(s)) return tripAway;
  const add = {
    settings: [k('proplus.dataDelete.row')],
    history: [k('history.proPlusMap.title')],
    calendar: [k('calendar.proPlus.body'), k('calendar.proPlus.add')],
    trip: [k('proplus.feature.schedule.title')],
  }[s.name] ?? [];
  if (s.name === 'ai-translate') return aiTranslateAway;
  // Pro+ の契約がある人に、Pro+ を勧める「Free・Pro・Pro+ の違い」は出さない
  return { titleKey: s.titleKey, expect: [...s.expect, ...add], ...(s.name === 'pro-features' ? { forbid: [k('proplusCallout.title')] } : {}) };
}

/** 契約切れで出てはいけない文（地図の場所のカードは一続きの文なので部分一致）と、押せてはいけない編集の札 */
const READ_ONLY_FORBID = [k('proplus.map.card.edit'), k('proplus.place.coord.set'), k('proplus.place.records.help')];
const EDIT_CHIPS = ['proplus.event.place.none', 'proplus.event.endTz.same', 'proplus.notes.event.none'];

/** P2：契約切れ。見られるが、追加・保存・編集は出ない */
function p2(s) {
  if (s.group === 'states') {
    if (s.seed !== 'owners') return { skip: '契約切れはデータがある時だけ（空・旅行なしは P3）' };
    return { expect: [...without(s.expect, s.expect.filter((e) => e.key === 'proplus.attachments.add.url' || e.key === 'proplus.attachments.field.url.placeholder')), readOnly], forbidControls: WRITE_CONTROLS };
  }
  if (!isProPlusScreen(s)) {
    const add = {
      settings: [k('proplus.dataDelete.row')],
      history: [k('history.proPlusMap.title'), readOnly],
      calendar: [k('calendar.proPlus.readOnly'), k('calendar.proPlus.view')],
      trip: [k('proplus.feature.schedule.title'), readOnly],
      'pro-features': [k('proplusCallout.title')],
    }[s.name] ?? [];
    return { expect: [...s.expect, ...add], forbid: s.name === 'calendar' ? [k('calendar.proPlus.add')] : [], forbidControls: ['calendar.proPlus.add'] };
  }
  const base = { forbidControls: [...WRITE_CONTROLS, ...EDIT_CHIPS], forbid: READ_ONLY_FORBID };
  switch (s.file) {
    case 'index': return { ...base, forbidControls: TRIP_HUB_CONTROLS, expect: [...s.expect, readOnly] };
    case 'assist': return { ...base, ...tripAway, forbidControls: TRIP_HUB_CONTROLS };
    case 'attachments-add': case 'import': case 'lists-copy': return { ...base, expect: [readOnly] };
    case 'trip-hub': return { expect: [...s.expect, readOnly], forbidControls: TRIP_HUB_CONTROLS };
    case 'plans': return { ...base };
    case 'ai-translate': return { ...base, ...aiTranslateAway, forbidControls: TRIP_HUB_CONTROLS };
    default: return { ...base, expect: [...s.expect, readOnly] };
  }
}

/** P3・PR：無料か Pro で、Pro+ のデータが無い。案内だけ。`freshProPlus`＝Pro+ を使った事が無い（保存のキー自体を作らない。空の状態を書くと「ファイルがある」扱いでデータ削除の行が出る） */
function upsellOnly(s) {
  if (s.seed === 'owners') return { skip: '添付の持ち主はデータがある時だけ' };
  if (s.group === 'colors' || s.group === 'cover') {
    // 旅行と記録は在る。予定は Pro+ だけなので「予定 ◯件」の行は出ない
    const plans = s.expect.filter((e) => e.key === 'calendar.dayPlans');
    return { freshProPlus: true, expect: without(s.expect, plans), forbid: plans, forbidControls: ['calendar.proPlus.add'] };
  }
  if (!isProPlusScreen(s)) {
    if (s.name === 'history' || s.name === 'analytics') return { skip: 'データなしの同じ画面は states の -empty で見る' };
    const add = {
      'history-empty': [k('history.proPlusMap.title'), shortcutUpsell],
      calendar: [k('calendar.proPlus.upsell'), k('calendar.proPlus.view')],
      trip: [k('proplus.hub.upsell')],
      'pro-features': [k('proplusCallout.title')],
    }[s.name] ?? [];
    return {
      seed: s.seed ?? 'empty',
      freshProPlus: true,
      expect: [...without(s.expect, [NAMES.record.long]), ...add],
      forbid: s.name.startsWith('settings') ? [k('proplus.dataDelete.row')] : s.name === 'calendar' ? [k('calendar.proPlus.add')] : [],
      forbidControls: ['calendar.proPlus.add'],
    };
  }
  const base = { seed: s.seed ?? 'empty', freshProPlus: true, forbidControls: WRITE_CONTROLS, forbid: [readOnly, k('proplus.schedule.empty.readOnly'), k('proplus.map.empty.readOnly')] };
  const noTrip = base.seed === 'noTrip';
  if (s.file === 'schedule') base.forbid = [...base.forbid, k('proplus.ui.noTrip.create')];
  switch (s.file) {
    // 旅行タブには紹介の 1 行（旅行が無い時は、カードの「旅行なし」の形だけ）
    case 'index': return { ...base, forbidControls: TRIP_HUB_CONTROLS, expect: noTrip ? [k('settings.hero.empty.title')] : [k('proplus.hub.upsell'), NAMES.liveTrip.long] };
    case 'trip-hub': return { ...base, forbidControls: TRIP_HUB_CONTROLS, expect: [noTrip ? k('proplus.ui.noTrip.create') : k('proplus.hub.upsell')] };
    case 'assist': return { ...base, ...tripAway, forbidControls: TRIP_HUB_CONTROLS };
    case 'plans': return { ...base, expect: s.expect };
    case 'ai-translate': return { ...base, ...aiTranslateAway, forbidControls: TRIP_HUB_CONTROLS };
    default: return { ...base, expect: [upsell] };
  }
}

const RULES = { P0: p0, P1: p1, P2: p2, P3: upsellOnly, PR: upsellOnly };

/** Pro+ の公開の門が閉の形（`P0`）だけの文：`/pro` は Pro だけの画面（`app/pro.tsx`）・購入の復元の案内は Pro だけを言う（`app/purchase-restore.tsx`） */
const CLOSED_GATE = {
  pro: { titleKey: 'nav.pro', expect: [k('plan.restore')] },
  'purchase-restore': { expect: [k('purchaseRestore.button'), k('purchaseRestore.body')] },
};

/**
 * その形で見る行と、見ない行（理由つき）。`screens` は `screens.mjs` の `SCREENS`。
 * どの行にも、開発用と AI の「出てはいけない」が付く
 */
export function shapeRows(shape, screens) {
  const rule = RULES[shape];
  if (!rule) throw new Error(`知らない形: ${shape}（使える物: ${Object.keys(RULES).join(',')}）`);
  const rows = [];
  const skipped = [];
  for (const s of screens) {
    const skip = PUBLIC_WEB_SKIP[s.name] ?? (isHomeRow(s) && shape !== 'P1' ? HOME_SKIP : ['colors', 'cover'].includes(s.group) && ['P0', 'P2'].includes(shape) ? COLORS_SKIP : undefined);
    const o = skip ? { skip } : rule(s);
    if (o.skip) {
      skipped.push({ name: s.name, reason: o.skip });
      continue;
    }
    const closed = shape === 'P0' ? CLOSED_GATE[s.name] : undefined;
    rows.push({ ...s, ...o, ...closed, shape, forbid: [...DEV_FORBID, ...AI_FORBID, ...(o.forbid ?? [])], forbidControls: o.forbidControls ?? [] });
  }
  return { rows, skipped };
}
