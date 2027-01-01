// 開いて見る画面の表。`src/app/` の全部の画面が「見る」（`SCREENS`）か「開けない」（`UNSUPPORTED`）の片方に無いと台本が落ちる（`core.mjs` の `screenMismatch`）
// - file：`src/app/proplus/<file>.tsx`（`root: true` の行は `src/app/<file>.tsx`）。1 つのファイルを別の引数で何度も開く時は name を分ける
// - group：`--group` の組。seed：見本の種類（省くと `full`。`seed.mjs`）
// - clock：端末の時刻帯の今日の `HH:MM` で時計（今の時刻）を固定する。省くと本物の時計
// - press：開いた後に押す物（読み上げの名前に入る辞書の文）。省くと何も押さない
// - titleKey：`_layout.tsx` の題（その言語で出るまで待つ）。下タブの画面は題が無いので null
// - expect：出ているはずの物。文字列＝見本の文、{ key, params }＝その言語の辞書の文
import { COLOR_RECORD_NAME, COLOR_TRIP_NAME, ENDED_TRIP_ID, HOME_EVENT_ID, HOME_TRIP_NAME, IDS, LIVE_TRIP_ID, NAMES } from './seed.mjs';

const live = { tripId: String(LIVE_TRIP_ID) };
const ended = { tripId: String(ENDED_TRIP_ID) };

const PROPLUS = [
  // `/proplus` は旅行タブへの転送だけ（UX-02 U9b）
  { name: 'index', file: 'index', query: {}, titleKey: null, expect: [{ key: 'settings.section.tripRate' }, NAMES.liveTrip.long], expectPath: '/trip' },
  { name: 'trip-hub', file: 'trip-hub', query: live, titleKey: 'proplus.hub.title', expect: [NAMES.liveTrip.long] },
  { name: 'trip-hub-ended', file: 'trip-hub', query: ended, titleKey: 'proplus.hub.title', expect: [NAMES.endedTrip.long] },
  // 記録の件数と記録の名前まで見る（`use-trip-records.web.ts` が読めている事の確認）
  { name: 'map', file: 'map', query: live, titleKey: 'proplus.feature.map.title', expect: [NAMES.place.long, { key: 'proplus.map.pin.records', params: { count: 2 } }, NAMES.record.long] },
  { name: 'map-ended', file: 'map', query: ended, titleKey: 'proplus.feature.map.title', expect: [NAMES.place.ended, NAMES.record.ended] },
  { name: 'place-edit', file: 'place-edit', query: { id: IDS.place }, titleKey: 'nav.proplus.place', expect: [NAMES.place.long, NAMES.record.long] },
  { name: 'schedule', file: 'schedule', query: live, titleKey: 'proplus.feature.schedule.title', expect: [NAMES.event.long] },
  { name: 'schedule-ended', file: 'schedule', query: ended, titleKey: 'proplus.feature.schedule.title', expect: [NAMES.event.ended] },
  { name: 'event-edit', file: 'event-edit', query: { id: IDS.event }, titleKey: 'nav.proplus.event', expect: [NAMES.event.long] },
  { name: 'import', file: 'import', query: live, titleKey: 'proplus.import.entry', expect: [{ key: 'proplus.import.input.placeholder' }] },
  { name: 'notes', file: 'notes', query: live, titleKey: 'proplus.notes.title', expect: [NAMES.note.long] },
  { name: 'notes-edit', file: 'notes-edit', query: { id: IDS.note }, titleKey: 'proplus.notes.edit.title', expect: [NAMES.note.long] },
  { name: 'lists', file: 'lists', query: { ...live, kind: 'packing' }, titleKey: 'proplus.lists.title', expect: [NAMES.packing.long] },
  { name: 'lists-shopping', file: 'lists', query: { ...live, kind: 'shopping' }, titleKey: 'proplus.lists.title', expect: [NAMES.shopping.long] },
  { name: 'lists-edit', file: 'lists-edit', query: { id: IDS.list }, titleKey: 'proplus.lists.edit.title', expect: [NAMES.packing.long] },
  { name: 'lists-copy', file: 'lists-copy', query: live, titleKey: 'proplus.lists.copy.title', expect: [NAMES.endedTrip.long] },
  { name: 'reminders', file: 'reminders', query: live, titleKey: 'proplus.reminders.title', expect: [NAMES.reminder.long] },
  { name: 'reminders-edit', file: 'reminders-edit', query: { id: IDS.reminder }, titleKey: 'proplus.reminders.edit.title', expect: [NAMES.reminder.long] },
  { name: 'attachments', file: 'attachments', query: live, titleKey: 'proplus.attachments.title', expect: [NAMES.attachment.long] },
  { name: 'attachments-add', file: 'attachments-add', query: { ...live, mode: 'url' }, titleKey: 'proplus.attachments.add.title', expect: [{ key: 'proplus.attachments.field.url.placeholder' }] },
  { name: 'attachments-detail', file: 'attachments-detail', query: { id: IDS.attachment }, titleKey: 'proplus.attachments.detail.title', expect: [NAMES.attachment.long] },
  { name: 'assist', file: 'assist', query: live, titleKey: 'proplus.assist.title', expect: [{ key: 'proplus.assist.intro.heading' }] },
  { name: 'search', file: 'search', query: {}, titleKey: 'proplus.search.title', expect: [{ key: 'proplus.search.prompt.title' }] },
  { name: 'ai-translate', file: 'ai-translate', query: {}, titleKey: 'proplus.compare.aiTranslate', expect: [{ key: 'aiTranslate.text.heading' }] },
  { name: 'plans', file: 'plans', query: {}, titleKey: 'nav.plans', expect: [{ key: 'proplusPlans.section.compare' }] },
];

const k = (key, params) => ({ key, params });
const tab = (name, file, expect, o = {}) => ({ name, file: `(tabs)/${file}`, root: true, query: {}, titleKey: null, expect, ...o });
const top = (name, titleKey, expect, o = {}) => ({ name, file: name, root: true, query: {}, titleKey, expect, ...o });

// Pro+ の外の画面。Web は購入の SDK が無いので常に無料の扱い。どの行も、本文に出る辞書の文を 1 つ以上待つ（切り替え前の日本語を測らない）
const CORE = [
  // カメラは Web だけの別の実装（`index.web.tsx`）。実機の画面の確かめにはならない
  tab('camera-web', 'index', [k('app.name'), NAMES.liveTrip.long]),
  tab('converter', 'converter', [k('converter.title.convert')]),
  tab('history', '(records)/history/index', [k('tabs.records'), k('history.summary.remainingBudget'), NAMES.record.long]),
  tab('calendar', '(records)/calendar/index', [k('tabs.records'), k('calendar.title')]),
  tab('analytics', '(records)/analytics', [k('tabs.records'), k('analytics.summary.purchasedTotal'), k('analytics.chartTitle.year')]),
  // 設定は下タブの外の画面（UX-02 U7a）。題は上の帯が出す
  top('settings', 'settings.title', [k('settings.row.dataManagement')]),
  tab('trip', 'trip', [k('settings.section.tripRate'), NAMES.liveTrip.long]),
  top('rate-setup', 'settings.row.rateSetup', [k('rateSetup.hero.label')]),
  top('data-management', 'settings.row.dataManagement', [k('dataManagement.note.local.title')]),
  top('help', 'settings.row.help', [k('help.lead')]),
  top('app-info', 'settings.row.about', [k('appInfo.tagline')]),
  // `/pro` と購入の復元は、Pro+ の公開の門が開（`--dev` も）の文。閉（`P0`）の文は `shapes.mjs`
  top('pro', 'nav.plans', [k('plan.restore'), k('proplusPlans.section.compare')]),
  top('pro-features', 'proFeatures.lead', [k('proFeatures.head.feature')]),
  top('purchase-confirm', 'nav.purchaseConfirm', [k('purchaseConfirm.recommended')]),
  top('purchase-restore', 'plan.restore', [k('purchaseRestore.button'), k('purchaseRestore.bodyProPlus')]),
  top('purchase-complete', null, [k('purchaseComplete.toMain')]),
  top('trip-create', 'nav.tripCreate', [k('trip.form.name.label')]),
  top('trip-created', null, [NAMES.liveTrip.long, k('tripCreated.summary.budget')]),
  top('trip-list', 'tripList.title', [k('tripList.new'), NAMES.liveTrip.long]),
  top('trip-edit', 'trip.action.edit', [k('tripEdit.button.save'), NAMES.liveTrip.long], { query: { id: String(LIVE_TRIP_ID) } }),
  top('currency-select', 'nav.currencySelect', [k('currencySelect.section.popular')], { query: { mode: 'pick', current: 'USD' } }),
  // Web は端末の対応言語が無い。翻訳の 2 画面は開いた直後に何度か読み直すので、落ち着くまで待つ（`settle`）
  tab('translation', 'translation', [k('translation.unavailable.title')], { settle: true }),
  top('translation-language-select', 'nav.languageSelect', [k('translationLanguageSelect.search'), k('translationLanguageSelect.loadFailed')], { query: { field: 'source' }, settle: true }),
  // 無料の扱いでは、案内だけ
  top('fx-settings', 'fx.settings.title', [k('fx.settings.freeGuide')]),
];

const owned = (type, id) => ({ ...live, owner: `${type}:${id}` });
const state = (name, file, seed, query, titleKey, expect) => ({ name, file, seed, query, titleKey, expect });
const attached = k('proplus.attachments.home.count', { count: 1 });
const noTrip = k('proplus.ui.noTrip.create');

// 足りない状態（同じ見本の行は並べる：context を作り直す回数が減る）
const STATES = [
  // 予定・メモ・項目に付いた添付（PP-07）：一覧・追加・編集の画面の入口
  state('attachments-event', 'attachments', 'owners', owned('event', IDS.event), 'proplus.attachments.title', [k('proplus.attachments.add.url'), k('proplus.attachments.subtitle.event', { title: NAMES.event.long }), NAMES.attachmentEvent.long]),
  state('attachments-note', 'attachments', 'owners', owned('note', IDS.note), 'proplus.attachments.title', [k('proplus.attachments.add.url'), k('proplus.attachments.subtitle.note', { title: NAMES.note.long }), NAMES.attachmentNote.long]),
  state('attachments-item', 'attachments', 'owners', owned('listItem', IDS.list), 'proplus.attachments.title', [k('proplus.attachments.add.url'), k('proplus.attachments.subtitle.listItem', { title: NAMES.packing.long }), NAMES.attachmentItem.long]),
  state('attachments-add-event', 'attachments-add', 'owners', { ...owned('event', IDS.event), mode: 'url' }, 'proplus.attachments.add.title', [k('proplus.attachments.field.url.placeholder')]),
  state('event-edit-attached', 'event-edit', 'owners', { id: IDS.event }, 'nav.proplus.event', [NAMES.event.long, attached]),
  state('notes-edit-attached', 'notes-edit', 'owners', { id: IDS.note }, 'proplus.notes.edit.title', [NAMES.note.long, attached]),
  state('lists-edit-attached', 'lists-edit', 'owners', { id: IDS.list }, 'proplus.lists.edit.title', [NAMES.packing.long, attached]),
  // 空（旅行はあるが中身が無い）
  { ...state('index-empty', 'index', 'empty', {}, null, [k('settings.section.tripRate'), NAMES.liveTrip.long]), expectPath: '/trip' },
  state('trip-hub-empty', 'trip-hub', 'empty', live, 'proplus.hub.title', [k('proplus.schedule.empty.title')]),
  state('map-empty', 'map', 'empty', live, 'proplus.feature.map.title', [k('proplus.map.empty.title')]),
  state('schedule-empty', 'schedule', 'empty', live, 'proplus.feature.schedule.title', [k('proplus.schedule.empty.title')]),
  state('notes-empty', 'notes', 'empty', live, 'proplus.notes.title', [k('proplus.notes.empty.title')]),
  state('lists-empty', 'lists', 'empty', { ...live, kind: 'packing' }, 'proplus.lists.title', [k('proplus.lists.empty.body.packing')]),
  state('lists-shopping-empty', 'lists', 'empty', { ...live, kind: 'shopping' }, 'proplus.lists.title', [k('proplus.lists.empty.body.shopping')]),
  state('lists-copy-empty', 'lists-copy', 'empty', live, 'proplus.lists.copy.title', [k('proplus.lists.copy.none')]),
  state('reminders-empty', 'reminders', 'empty', live, 'proplus.reminders.title', [k('proplus.reminders.empty.title')]),
  state('attachments-empty', 'attachments', 'empty', live, 'proplus.attachments.title', [k('proplus.attachments.empty.title')]),
  { ...tab('history-empty', '(records)/history/index', [k('history.summary.remainingBudget')]), seed: 'empty' },
  { ...tab('analytics-empty', '(records)/analytics', [k('analytics.chartEmpty.year')]), seed: 'empty' },
  // 旅行が 1 つも無い
  { ...state('index-notrip', 'index', 'noTrip', {}, null, [k('settings.hero.empty.title')]), expectPath: '/trip' },
  state('trip-hub-notrip', 'trip-hub', 'noTrip', {}, 'proplus.hub.title', [noTrip]),
  state('schedule-notrip', 'schedule', 'noTrip', {}, 'proplus.feature.schedule.title', [noTrip]),
  state('attachments-notrip', 'attachments', 'noTrip', {}, 'proplus.attachments.title', [noTrip]),
  { ...tab('converter-notrip', 'converter', [k('converter.empty.title')]), seed: 'noTrip' },
  { ...top('settings', 'settings.title', [k('settings.row.dataManagement')]), name: 'settings-notrip', seed: 'noTrip' },
  { ...tab('trip-notrip', 'trip', [k('settings.hero.empty.title')]), seed: 'noTrip' },
  { ...top('trip-list', 'tripList.title', [k('tripList.new')]), name: 'trip-list-notrip', seed: 'noTrip' },
];

// Pro+ の旅行ホーム（design/pp01-plus-home-design-2026-12.md）。時計を固定して、時期と時刻ごとの形を見る
const at = (clock, seed, row) => ({ ...row, seed, clock });
const homeTab = (name, seed, clock, expect) => at(clock, seed, tab(name, 'trip', [...expect, k('settings.section.tripRate')]));
const during = [k('proplus.tripHome.next.label'), k('proplus.tripHome.heading.during')];
const hub = (name, seed, clock, tripName) => at(clock, seed, state(name, 'trip-hub', seed, live, 'proplus.hub.title', [tripName, k('proplus.todayFlow.byDay')]));

const HOME = [
  homeTab('home-during', 'homeDuring', '13:20', [HOME_TRIP_NAME, 'マッサージ', ...during]),
  hub('hub-during', 'homeDuring', '13:20', HOME_TRIP_NAME),
  // 題は固定の 'Pro+'（辞書のキーでない）。Web では自動で開かないので、直に開く
  at('13:20', 'homeDuring', state('welcome', 'welcome', 'homeDuring', {}, null, [k('proplus.welcome.title')])),
  // 「18:30」は、渡した予定（19:00）の 30 分前の見込み。予定が選ばれていないと出ない
  at('13:20', 'homeDuring', state('reminders-edit-event', 'reminders-edit', 'homeDuring', { ...live, eventId: HOME_EVENT_ID }, 'proplus.reminders.edit.title', ['夕食の予約', '18:30', k('proplus.reminders.field.event')])),
  homeTab('home-evening', 'homeEvening', '21:30', [HOME_TRIP_NAME, '週末の市場', k('proplus.todayFlow.next'), k('proplus.tripHome.heading.during')]),
  homeTab('home-later', 'homeLater', '21:30', [HOME_TRIP_NAME, '週末の市場', k('proplus.todayFlow.next'), k('proplus.tripHome.heading.during')]),
  homeTab('home-over', 'homeOver', '21:30', [HOME_TRIP_NAME, k('proplus.tripHome.none.trip'), k('proplus.tripHome.addEvent'), k('proplus.tripHome.heading.during')]),
  hub('hub-evening', 'homeEvening', '21:30', HOME_TRIP_NAME),
  homeTab('home-before', 'homeBefore', '10:00', [HOME_TRIP_NAME, k('proplus.tripHome.before.label'), k('proplus.tripHome.heading.before'), k('proplus.tripHome.before.note')]),
  homeTab('home-long', 'homeLong', '13:20', [NAMES.liveTrip.long, NAMES.event.long, ...during]),
  hub('hub-long', 'homeLong', '13:20', NAMES.liveTrip.long),
];

// 配色（design/app-colors-design-2026-12.md・H-X98）。全部のカテゴリーの札・旅行の色・期間の塗り・予定と買い物の点が出る見本
const colored = (row) => ({ ...row, name: `colors-${row.name}`, seed: 'colors' });
const COLORS = [
  tab('trip', 'trip', [COLOR_TRIP_NAME, k('settings.section.tripRate')]),
  tab('converter', 'converter', [COLOR_TRIP_NAME, k('converter.title.convert')]),
  tab('history', '(records)/history/index', [COLOR_TRIP_NAME, COLOR_RECORD_NAME, k('category.food'), k('category.uncategorized'), k('history.summary.remainingBudget')]),
  tab('calendar', '(records)/calendar/index', [COLOR_TRIP_NAME, COLOR_RECORD_NAME, k('calendar.legend.trip'), k('calendar.legend.purchase'), k('calendar.dayPlans', { count: 2 })], { press: k('date.today') }),
  tab('analytics', '(records)/analytics', [k('analytics.chartTitle.year'), k('category.souvenir')]),
  top('trip-create', 'nav.tripCreate', [k('trip.color.label'), k('trip.color.sakura')]),
  top('trip-edit', 'trip.action.edit', [k('trip.color.label'), k('trip.color.sunset')], { query: { id: String(LIVE_TRIP_ID) } }),
  top('trip-list', 'tripList.title', [COLOR_TRIP_NAME, k('tripList.new')]),
].map(colored);

// 旅行の表紙（design/trip-cover-design-2027-01.md・H-X99）。写真の帯・カード・欄・位置を決める画面。写真は見本の絵（`seed.mjs`）
const covered = (seed, row) => ({ ...row, name: `cover-${row.name}`, seed });
const coverEdit = (name, expect, o = {}) => covered('cover', top(name, 'trip.action.edit', expect, { file: 'trip-edit', query: { id: String(LIVE_TRIP_ID) }, ...o }));
const COVER = [
  ...[
    homeTab('home-during', 'coverHome', '13:20', [HOME_TRIP_NAME, 'マッサージ', ...during]),
    homeTab('home-white-long', 'coverWhite', '13:20', [NAMES.liveTrip.long, NAMES.event.long, ...during]),
    homeTab('home-black-before', 'coverBlack', '10:00', [HOME_TRIP_NAME, k('proplus.tripHome.before.label'), k('proplus.tripHome.heading.before')]),
    homeTab('home-broken', 'coverBroken', '13:20', [HOME_TRIP_NAME, 'マッサージ', ...during]),
  ].map((row) => covered(row.seed, row)),
  covered('cover', tab('trip', 'trip', [COLOR_TRIP_NAME, k('settings.section.tripRate')])),
  covered('cover', top('trip-list', 'tripList.title', [COLOR_TRIP_NAME, '台北 食べ歩き', k('tripList.new')])),
  covered('cover', top('trip-create', 'nav.tripCreate', [k('trip.cover.label'), k('trip.cover.pick'), k('trip.cover.hintNone')])),
  coverEdit('trip-edit', [k('trip.cover.label'), k('trip.cover.replace'), k('trip.cover.adjust'), k('trip.cover.remove'), k('trip.cover.hintPhoto')]),
  coverEdit('trip-edit-removed', [k('trip.cover.removed'), k('trip.cover.undo'), k('trip.cover.pick')], { press: k('trip.cover.removeA11y') }),
  // 受け渡しが要るので直には開けない。編集の画面の「位置」から開く
  coverEdit('position', [COLOR_TRIP_NAME, k('trip.cover.position.title'), k('trip.cover.position.another'), k('trip.cover.position.use')], { press: k('trip.cover.adjustA11y'), titleKey: null, expectPath: '/trip-cover-position' }),
];

const inGroup = (group, rows) => rows.map((s) => ({ ...s, group }));

/** 全部の組。`proplus` の 24 行は名前と順を変えない（`--part` の分けと、前の結果との比べがずれる） */
export const SCREENS = [...inGroup('proplus', PROPLUS), ...inGroup('core', CORE), ...inGroup('states', STATES), ...inGroup('home', HOME), ...inGroup('colors', COLORS), ...inGroup('cover', COVER)];

/** Web では開かない画面（合格に数えない。結果には別に出す）。`root` の無い行は `proplus/` の下 */
export const UNSUPPORTED = [
  { file: 'trip-cover-position', root: true, reason: '作る・編集の画面から写真を受け取って開く画面。直に開くと前の画面へ戻るので見られない' },
  { file: 'ai-consents', root: true, reason: '同意の記録は端末のファイル。Web では読めないので、取り消しの確かめにならない（実機で見る）' },
  { file: 'item-detail', reason: '履歴タブの画面の再 export。端末の DB を直に読むので Web では開けない' },
  { file: 'item-edit', reason: '履歴タブの画面の再 export。端末の DB を直に読むので Web では開けない' },
  { file: '(tabs)/(records)/history/item-detail', root: true, reason: '端末の DB（useSQLiteContext）を直に読むので Web では開けない' },
  { file: '(tabs)/(records)/history/item-edit', root: true, reason: '端末の DB（useSQLiteContext）を直に読むので Web では開けない' },
  { file: '(tabs)/(records)/calendar/item-detail', root: true, reason: '履歴の詳細の再 export（端末の DB を直に読む）' },
  { file: '(tabs)/(records)/calendar/item-edit', root: true, reason: '履歴の編集の再 export（端末の DB を直に読む）' },
  { file: 'trip-record-edit', root: true, reason: '履歴の編集の再 export（端末の DB を直に読む）' },
  { file: 'trip-records', root: true, reason: '端末の DB（useSQLiteContext）を直に読むので Web では開けない' },
  { file: 'trip-record-add', root: true, reason: 'Web は「アプリ専用」の案内だけの別のファイル（.web.tsx）。本体の画面は見られない' },
  { file: 'trip-csv-export', root: true, reason: 'Web では必ずデータ管理の画面へ転送する' },
  { file: 'fx-consent', root: true, reason: 'Web は常に無料の扱いで、中身が空になる（Pro 以上だけに出る）' },
  { file: 'translation-poc', root: true, reason: '開発用の確かめの画面（配布版は案内だけ・翻訳キーを使わない・端末の翻訳が要る）' },
];
