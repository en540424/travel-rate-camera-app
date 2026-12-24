// 見本のデータ（localStorage に入れる形）。日付は流した日からの相対。Pro+ の状態は `assertSerializableV2` を通らなければ投げる
import { V2 } from './load.mjs';

/** Web の旅行の id と同じ 13 桁 */
export const LIVE_TRIP_ID = 1766500000456;
export const ENDED_TRIP_ID = 1766500000123;

/** 文。`long` は折り返し・はみ出しを見るための 40 字くらいの名前（どの言語で流しても同じ＝利用者が入れた文） */
export const NAMES = {
  liveTrip: { long: '春の関西ぐるっと食べ歩きと寺社めぐりの八日間の家族旅行（両親も一緒の回）' },
  endedTrip: { long: 'Grand Tour of Southern Europe 2026 with all the family members' },
  place: { long: '駅前商店街のいちばん奥にある昔ながらの手づくり和菓子の老舗本店別館', short: '角のパン屋', ended: '港の市場' },
  event: { long: '京都駅の八条口で全員集合してから貸切バスで嵐山の料亭へ移動して昼の会席', short: '朝の散歩', ended: '終わった旅の夕食' },
  note: { long: '宿のチェックインの手順と深夜に着いた場合の鍵の受け取り方の覚え書き（大事）', short: 'Wi-Fi の番号' },
  packing: { long: '変換プラグと延長コードと予備のモバイルバッテリーと充電ケーブル一式', short: 'パスポート', ended: '前の旅の雨具' },
  shopping: { long: '職場の人に配るための個包装になっている日持ちする焼き菓子の詰め合わせ', daily: '歯みがき粉' },
  reminder: { long: '帰りの飛行機のオンラインチェックインと座席の指定を家族の分もまとめて行う', short: '両替' },
  attachment: { long: '予約確認のページ（宿と貸切バスとレストランの三件をまとめた一覧）', short: '地図' },
  // 持ち主ごとに違う題（どの持ち主の一覧かが、行の題だけで分かる）
  attachmentEvent: { long: '昼の会席の予約の控えと集合場所の地図（予定に付けた添付のページ）' },
  attachmentNote: { long: '鍵の受け取りの暗証番号が書かれた宿の案内（メモに付けた添付のページ）' },
  attachmentItem: { long: '持っていくプラグの形を調べた解説のページ（持ち物の項目に付けた添付）' },
  record: { long: '抹茶と黒糖の生八つ橋の詰め合わせ（十二個入りを三箱まとめ買い）', short: 'コーヒー', ended: '市場の果物' },
};

/** 利用者が入れる文として省略を数えない物：長い見本だけ（`short`・`ended`・`daily` は短いので、省略されたら要確認に出す） */
export const USER_TEXTS = Object.values(NAMES).map((n) => n.long);

/** 画面の台本が開く行の id */
export const IDS = { place: 'pl-long', event: 'ev-long', note: 'nt-long', list: 'li-pack-long', reminder: 'rm-long', attachment: 'at-long' };

const pad = (n) => String(n).padStart(2, '0');

/**
 * 見本の種類：`full`（既定。データがある）・`owners`（予定・メモ・項目に添付を足した `full`。PP-07）・
 * `empty`（旅行はあるが、記録と Pro+ のデータが無い）・`noTrip`（旅行が 1 つも無い）
 */
export const SEED_VARIANTS = ['full', 'owners', 'empty', 'noTrip'];

export function buildSeed(now = new Date(), variant = 'full') {
  if (!SEED_VARIANTS.includes(variant)) throw new Error(`知らない見本の種類: ${variant}`);
  const day = (n) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + n);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };
  const iso = `${day(-10)}T00:00:00.000Z`;
  const stamp = `${day(-10)} 00:00:00`;
  const base = (id) => ({ id, createdAt: iso, updatedAt: iso, deletedAt: null });

  const trip = (id, o) => ({
    id, name: '', base_currency: 'USD', target_currency: 'JPY', manual_rate: 150, budget_jpy: 300000, started_at: null, ended_at: null,
    is_active: 0, created_at: stamp, updated_at: stamp, archived_at: null, ...o,
  });
  const record = (id, tripId, memo, o = {}) => ({
    id, currency: 'USD', foreign_amount: 12, jpy_amount: 1800, rate_used: 150, trip_id: tripId, memo, image_uri: null,
    is_purchased: 0, purchased_at: null, category: null, entry_date: null, created_at: `${day(-1)} 01:0${id}:00`, updated_at: stamp, ...o,
  });
  const trips = [
    trip(LIVE_TRIP_ID, { name: NAMES.liveTrip.long, is_active: 1, started_at: day(-1), ended_at: day(6) }),
    trip(ENDED_TRIP_ID, { name: NAMES.endedTrip.long, started_at: day(-60), ended_at: day(-55), archived_at: `${day(-50)} 00:00:00` }),
  ];
  const history = [
    record(1, LIVE_TRIP_ID, NAMES.record.long, { is_purchased: 1, purchased_at: stamp }),
    record(2, LIVE_TRIP_ID, NAMES.record.short),
    record(3, ENDED_TRIP_ID, NAMES.record.ended),
  ];

  const place = (id, tripId, name, lat, lng) => ({ ...base(id), name, lat, lng, coordSource: 'manual', applePlaceId: null, memo: '', tripId });
  const event = (id, tripId, title, startsLocal, o = {}) => ({
    ...base(id), tripId, kind: 'meal', title, startsLocal, endsLocal: null, tz: 'Asia/Tokyo', allDay: false, placeId: null, memo: '', ...o,
  });
  const note = (id, title, sortKey) => ({ ...base(id), tripId: LIVE_TRIP_ID, eventId: null, title, body: title, pinned: false, sortKey });
  const item = (id, listKind, tripId, title, sortKey) => ({
    ...base(id), listKind, tripId, title, quantity: 2, category: listKind === 'packing' ? 'electronics' : null,
    phase: listKind === 'packing' ? 'before_departure' : null, checked: false, checkedAt: null, placeId: null, memo: '', sortKey, sourceItemId: null,
  });
  const reminder = (id, title) => ({
    ...base(id), tripId: LIVE_TRIP_ID, target: { type: 'none' }, title, trigger: { kind: 'absolute', atLocal: `${day(2)}T09:00`, tz: 'Asia/Tokyo' },
    enabled: true, doneAt: null,
  });
  const attachment = (id, title) => ({
    ...base(id), tripId: LIVE_TRIP_ID, owner: { type: 'trip' }, kind: 'url', title, relPath: null,
    url: 'https://example.com/reservations/very-long-path/for-wrapping-check?id=0123456789abcdef', mime: null, byteSize: null,
  });

  const proplus = {
    ...V2.EMPTY_PROPLUS_STATE_V2,
    places: [
      place(IDS.place, LIVE_TRIP_ID, NAMES.place.long, 34.9858, 135.7588),
      place('pl-short', LIVE_TRIP_ID, NAMES.place.short, 35.0036, 135.7786),
      place('pl-ended', ENDED_TRIP_ID, NAMES.place.ended, 41.3851, 2.1734),
    ],
    links: [{ historyId: 1, placeId: IDS.place }, { historyId: 2, placeId: IDS.place }, { historyId: 3, placeId: 'pl-ended' }],
    events: [
      event(IDS.event, LIVE_TRIP_ID, NAMES.event.long, `${day(0)}T12:00`, { endsLocal: `${day(0)}T13:30`, placeId: IDS.place }),
      event('ev-short', LIVE_TRIP_ID, NAMES.event.short, `${day(1)}T08:00`),
      event('ev-ended', ENDED_TRIP_ID, NAMES.event.ended, `${day(-58)}T19:00`, { placeId: 'pl-ended' }),
    ],
    notes: [note(IDS.note, NAMES.note.long, 1), note('nt-short', NAMES.note.short, 2)],
    listItems: [
      item(IDS.list, 'packing', LIVE_TRIP_ID, NAMES.packing.long, 1),
      item('li-pack-short', 'packing', LIVE_TRIP_ID, NAMES.packing.short, 2),
      item('li-pack-ended', 'packing', ENDED_TRIP_ID, NAMES.packing.ended, 1),
      item('li-shop-long', 'shopping', LIVE_TRIP_ID, NAMES.shopping.long, 1),
      item('li-shop-daily', 'shopping', null, NAMES.shopping.daily, 2),
    ],
    reminders: [reminder(IDS.reminder, NAMES.reminder.long), reminder('rm-short', NAMES.reminder.short)],
    attachments: [attachment(IDS.attachment, NAMES.attachment.long), attachment('at-short', NAMES.attachment.short)],
  };
  const blank = variant === 'empty' || variant === 'noTrip';
  const state = blank ? V2.EMPTY_PROPLUS_STATE_V2 : variant === 'owners' ? {
    ...proplus,
    attachments: [
      ...proplus.attachments,
      ...[['at-event', 'event', IDS.event, NAMES.attachmentEvent], ['at-note', 'note', IDS.note, NAMES.attachmentNote], ['at-item', 'listItem', IDS.list, NAMES.attachmentItem]]
        .map(([id, type, ownerId, title]) => ({ ...attachment(id, title.long), owner: { type, id: ownerId } })),
    ],
  } : proplus;
  const check = V2.assertSerializableV2(state);
  if (!check.ok) throw new Error(`見本の Pro+ のデータが形の検査を通らない: ${check.reason}`);
  const tripRows = variant === 'noTrip' ? [] : trips;
  const historyRows = blank ? [] : history;

  return {
    proplus: state,
    trips: tripRows,
    history: historyRows,
    storage: {
      'travelrate:trips': JSON.stringify(tripRows),
      'travelrate:history': JSON.stringify(historyRows),
      'travelrate:rates': JSON.stringify({ USD: 150 }),
      'travelrate:home_currency_v1': 'JPY',
      'travelrate:proplus_v2': JSON.stringify(state),
    },
  };
}
