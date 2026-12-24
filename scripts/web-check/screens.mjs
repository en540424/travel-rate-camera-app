// 開いて見る画面の表。`src/app/proplus/` のファイルと食い違ったら台本が落ちる（`core.mjs` の `screenMismatch`）
// - file：`src/app/proplus/<file>.tsx`。1 つのファイルを別の引数で何度も開く時は name を分ける
// - titleKey：`_layout.tsx` の題（その言語で出るまで待つ）
// - expect：出ているはずの物。文字列＝見本の文、{ key, params }＝その言語の辞書の文
import { ENDED_TRIP_ID, IDS, LIVE_TRIP_ID, NAMES } from './seed.mjs';

const live = { tripId: String(LIVE_TRIP_ID) };
const ended = { tripId: String(ENDED_TRIP_ID) };

export const SCREENS = [
  { name: 'index', file: 'index', query: {}, titleKey: null, expect: [{ key: 'proplusHome.section.features' }, NAMES.liveTrip.long] },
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
  { name: 'plans', file: 'plans', query: {}, titleKey: 'nav.proplus.plans', expect: [{ key: 'proplusPlans.section.compare' }] },
];

/** Web では開かない画面（合格に数えない。結果には別に出す） */
export const UNSUPPORTED = [
  { file: 'item-detail', reason: '履歴タブの画面の再 export。端末の DB を直に読むので Web では開けない' },
  { file: 'item-edit', reason: '履歴タブの画面の再 export。端末の DB を直に読むので Web では開けない' },
];
