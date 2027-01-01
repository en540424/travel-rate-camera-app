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

/** 旅行ホームの見本（画像を人に見せる）の短い旅行名 */
export const HOME_TRIP_NAME = 'バンコク 2027';
/** 旅行ホームの見本で、予定を渡してリマインダーを追加する行の予定（リマインダーがまだ無い物） */
export const HOME_EVENT_ID = 'ev-home-dinner';

/** 配色の見本（`--group colors`）の使用中の旅行と、写真の無い記録の名前 */
export const COLOR_TRIP_NAME = 'バンコク 2027';
export const COLOR_RECORD_NAME = 'タイシルクのストール';

/** 画面の台本が開く行の id */
export const IDS = { place: 'pl-long', event: 'ev-long', note: 'nt-long', list: 'li-pack-long', reminder: 'rm-long', attachment: 'at-long' };

const pad = (n) => String(n).padStart(2, '0');

/**
 * 見本の種類：`full`（既定。データがある）・`owners`（予定・メモ・項目に添付を足した `full`。PP-07）・
 * `empty`（旅行はあるが、記録と Pro+ のデータが無い）・`noTrip`（旅行が 1 つも無い）。
 * `colors` は配色（H-X98）用：全部のカテゴリー・候補と購入済み・期間のある旅行 4 つ（2 つは色が無い＝読む時に補う）・同じ日に予定と買い物。
 * `cover…` は旅行の表紙（H-X99）用：`cover`（`colors` に表紙を足した物。使用中は横長・終了の 1 つは縦長・ほかは表紙なし）・
 * `coverHome`（`homeDuring` に横長の写真）・`coverWhite`（`homeLong` に真っ白の写真）・`coverBlack`（`homeBefore` に真っ黒の縦長の写真）・`coverBroken`（`homeDuring` に読めない写真）
 * `home…` は Pro+ の旅行ホーム用：`homeDuring`（3日目）・`homeEvening`（中身は同じ。画面の表の時計だけ夜＝次は明日）・`homeLater`（夜で、次は明後日）・
 * `homeOver`（夜で、この後の予定が無い）・`homeBefore`（出発の3日前）・`homeLong`（`homeDuring` の形で、名前が長く・額が大きく・件数が多い）
 */
export const SEED_VARIANTS = ['full', 'owners', 'empty', 'noTrip', 'homeDuring', 'homeEvening', 'homeLater', 'homeOver', 'homeBefore', 'homeLong', 'colors', 'cover', 'coverHome', 'coverWhite', 'coverBlack', 'coverBroken'];

/** 表紙の見本の絵（利用者の写真の代わり。外から取らず、その場で作る）。縦横は本物の写真と同じ形 */
const picture = (width, height, shapes) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${shapes}</svg>`)}`;
const fill = (colors) =>
  `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">${colors.map((c, i) => `<stop offset="${i / (colors.length - 1)}" stop-color="${c}"/>`).join('')}</linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/>`;
export const COVER_PICTURES = {
  sea: picture(1600, 1200, `${fill(['#5FB6E5', '#BFE6F5', '#FFE9C7'])}<circle cx="1180" cy="330" r="90" fill="#FFF6D8"/><path d="M0 640 L300 430 L520 600 L760 380 L1100 640 Z" fill="#4E8C78"/><rect y="630" width="1600" height="330" fill="#1E8CA8"/><path d="M0 760 Q400 700 800 770 T1600 740 V960 H0 Z" fill="#3FB0C4"/><path d="M0 930 Q500 860 1000 940 T1600 900 V1200 H0 Z" fill="#F0D9A6"/><path d="M360 1010 L470 700 L580 1010 Z" fill="#E4573D"/><path d="M1180 1040 L1290 740 L1400 1040 Z" fill="#F4A63A"/>`),
  tower: picture(1200, 1600, `${fill(['#F7B267', '#F4845F', '#7B4B94'])}<path d="M470 1400 L560 560 L600 260 L640 560 L730 1400 Z" fill="#3A2A4D"/><rect y="1380" width="1200" height="220" fill="#2A1E38"/><circle cx="240" cy="380" r="70" fill="#FFE3B3"/>`),
  white: picture(1600, 1200, '<rect width="100%" height="100%" fill="#FFFFFF"/>'),
  black: picture(1200, 1600, '<rect width="100%" height="100%" fill="#000000"/>'),
  broken: 'data:image/png;base64,AAAA',
};
const cover = (name, x = 0.5, y = 0.5, scale = 1) => ({ cover_photo: COVER_PICTURES[name], cover_x: x, cover_y: y, cover_scale: scale });
/** 表紙を足した見本 → 元の見本と、使用中の旅行の表紙 */
const COVER_SEEDS = {
  coverHome: ['homeDuring', cover('sea', 0.5, 0.55)], coverWhite: ['homeLong', cover('white')],
  coverBlack: ['homeBefore', cover('black')], coverBroken: ['homeDuring', cover('broken')],
};

/** 画面の表の `clock`（`HH:MM`）→ 見本の「今日」のその時刻。`today` は `run.mjs` の時刻帯（Asia/Tokyo）の壁時計を持つ Date */
export const fixedTime = (today, clock) => new Date(`${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}T${clock}:00+09:00`);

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
  if (variant in COVER_SEEDS) return homeSeed({ variant: COVER_SEEDS[variant][0], day, stamp, base, trip, record, live: COVER_SEEDS[variant][1] });
  if (variant.startsWith('home')) return homeSeed({ variant, day, stamp, base, trip, record });
  if (variant === 'colors') return colorsSeed({ day, base, trip, record });
  if (variant === 'cover') return colorsSeed({ day, base, trip, record, live: cover('sea', 0.5, 0.55), last: cover('tower', 0.5, 0.35) });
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
  return pack(state, variant === 'noTrip' ? [] : trips, blank ? [] : history, { USD: 150 });
}

function pack(state, tripRows, historyRows, rates) {
  const check = V2.assertSerializableV2(state);
  if (!check.ok) throw new Error(`見本の Pro+ のデータが形の検査を通らない: ${check.reason}`);
  return {
    proplus: state,
    trips: tripRows,
    history: historyRows,
    storage: {
      'travelrate:trips': JSON.stringify(tripRows),
      'travelrate:history': JSON.stringify(historyRows),
      'travelrate:rates': JSON.stringify(rates),
      'travelrate:home_currency_v1': 'JPY',
      'travelrate:proplus_v2': JSON.stringify(state),
    },
  };
}

// 配色の見本。旅行の色は「作った順」（created_at）で決まるので、作った日をずらす。2 つは色を持たない（Web の読み取りが補う）
/** `live`・`last`：使用中の旅行と、いちばん後に終わった旅行に足す欄（表紙） */
function colorsSeed({ day, base, trip, record, live = {}, last = {} }) {
  const rate = 4.3;
  const made = (n) => ({ created_at: `${day(n)} 00:00:00`, updated_at: `${day(n)} 00:00:00` });
  const past = (id, name, from, to, o = {}) => trip(id, { name, started_at: day(from), ended_at: day(to), archived_at: `${day(to + 1)} 00:00:00`, ...made(from - 20), ...o });
  const trips = [
    past(ENDED_TRIP_ID, 'ホノルルの休日', -75, -70),
    past(ENDED_TRIP_ID + 1, 'ソウル 週末', -40, -38, { base_currency: 'KRW', manual_rate: 0.11 }),
    past(ENDED_TRIP_ID + 2, '台北 食べ歩き', -12, -9, { base_currency: 'TWD', manual_rate: 4.7, color: 'forest', ...last }),
    trip(LIVE_TRIP_ID, { name: COLOR_TRIP_NAME, base_currency: 'THB', manual_rate: rate, budget_jpy: 60000, is_active: 1, started_at: day(-2), ended_at: day(3), color: 'sunset', ...made(-5), ...live }),
  ];
  const buy = (id, date, title, category, amount, purchased, tripId = LIVE_TRIP_ID, currency = 'THB', r = rate) => record(id, tripId, title, {
    currency, foreign_amount: amount, jpy_amount: Math.round(amount * r), rate_used: r, category,
    is_purchased: purchased ? 1 : 0, purchased_at: purchased ? `${day(date)} 03:00:00` : null, created_at: `${day(date)} 03:${pad(id)}:00`,
  });
  // 分析は「今年」の購入済みを出す。年の初めの日でも全部のカテゴリーが出るように、購入済みの 6 種と未分類は今日に置く
  const history = [
    buy(1, 0, '屋台のガパオライス', 'food', 320, true),
    buy(2, 0, COLOR_RECORD_NAME, 'souvenir', 1500, false),
    buy(3, 0, 'トゥクトゥク', 'transport', 280, true),
    buy(4, 0, 'ムエタイの観戦', 'entertainment', 1200, true),
    buy(5, 0, 'リネンのシャツ', 'clothing', 890, true),
    buy(6, 0, '日焼け止め', 'other', 260, true),
    buy(7, 0, 'ドライマンゴー', 'souvenir', 450, true),
    buy(8, 0, '空港の両替の手数料', null, 150, true),
    buy(9, -2, '川沿いの夕食', 'food', 780, true),
    buy(10, -10, '夜市の小籠包', 'food', 600, true, ENDED_TRIP_ID + 2, 'TWD', 4.7),
    buy(11, -11, '九份へのバス', 'transport', 420, true, ENDED_TRIP_ID + 2, 'TWD', 4.7),
    buy(12, -39, '韓国のり', 'souvenir', 24000, true, ENDED_TRIP_ID + 1, 'KRW', 0.11),
    buy(13, -72, 'アロハシャツ', 'clothing', 68, true, ENDED_TRIP_ID, 'USD', 150),
  ];
  const event = (id, kind, title, date, time) => ({
    ...base(id), tripId: LIVE_TRIP_ID, kind, title, startsLocal: `${day(date)}T${time}`, endsLocal: null, tz: 'Asia/Tokyo', allDay: false, placeId: null, memo: '',
  });
  const state = {
    ...V2.EMPTY_PROPLUS_STATE_V2,
    events: [
      event('ev-color-1', 'sightseeing', '王宮と寺院めぐり', 0, '10:00'), event('ev-color-2', 'meal', '夕食の予約', 0, '19:00'),
      event('ev-color-3', 'shopping', '週末の市場', 1, '11:00'), event('ev-color-4', 'transport', '空港へ', 3, '15:00'),
    ],
  };
  return pack(state, trips, history, { THB: rate, TWD: 4.7, KRW: 0.11, USD: 150 });
}

// 旅行ホームの見本。予定の時刻帯は、台本の端末と同じ Asia/Tokyo（違うと、固定した時計とずれて時刻帯の注記も出る）
/** `live`：使用中の旅行に足す欄（表紙） */
function homeSeed({ variant, day, stamp, base, trip, record, live = {} }) {
  const before = variant === 'homeBefore';
  const long = variant === 'homeLong';
  const tripId = LIVE_TRIP_ID;
  const rate = 4.3;
  /** `homeLong` は長い見本の文に番号を付ける（`USER_TEXTS` を含むので、省略は利用者の文の扱い） */
  const name = (short, kind, n) => (long ? `${NAMES[kind].long}（${n}）` : short);
  const many = (count, make) => Array.from({ length: count }, (_, i) => make(i + 1));

  const event = (id, kind, title, date, start, end = null, o = {}) => ({
    ...base(id), tripId, kind, title, startsLocal: `${day(date)}T${start}`, endsLocal: end === null ? null : `${day(date)}T${end}`,
    tz: 'Asia/Tokyo', allDay: false, placeId: null, memo: '', ...o,
  });
  const place = (id, title, o = {}) => ({ ...base(id), tripId, name: title, lat: 13.7563, lng: 100.5018, coordSource: 'manual', applePlaceId: null, memo: '', ...o });
  const item = (id, listKind, title, sortKey, o = {}) => ({
    ...base(id), listKind, tripId, title, quantity: 1, category: null, phase: listKind === 'packing' ? 'before_departure' : null,
    checked: false, checkedAt: null, placeId: null, memo: '', sortKey, sourceItemId: null, ...o,
  });
  const packed = { checked: true, checkedAt: `${day(-10)}T00:00:00.000Z` };
  const note = (id, title, sortKey) => ({ ...base(id), tripId, eventId: null, title, body: title, pinned: false, sortKey });
  const reminder = (id, title, target, trigger) => ({ ...base(id), tripId, target, title, trigger, enabled: true, doneAt: null });
  const onEvent = (id, title, eventId, offsetMinutes) => reminder(id, title, { type: 'event', eventId }, { kind: 'relative', offsetMinutes });
  const at = (id, title, date, time) => reminder(id, title, { type: 'none' }, { kind: 'absolute', atLocal: `${day(date)}T${time}`, tz: 'Asia/Tokyo' });
  const attachment = (id, kind, title) => ({
    ...base(id), tripId, owner: { type: 'trip' }, kind, title,
    ...(kind === 'url'
      ? { relPath: null, url: `https://example.com/${id}`, mime: null, byteSize: null }
      : { relPath: `attachments/${id}.${kind === 'pdf' ? 'pdf' : 'jpg'}`, url: null, mime: kind === 'pdf' ? 'application/pdf' : 'image/jpeg', byteSize: 120000 }),
  });
  const spend = (id, title, amount, purchased) => record(id, tripId, title, {
    currency: 'THB', foreign_amount: amount, jpy_amount: Math.round(amount * rate), rate_used: rate,
    is_purchased: purchased ? 1 : 0, purchased_at: purchased ? stamp : null, created_at: `${day(-1)} 01:${pad(id)}:00`,
  });

  const places = [
    place('pl-home-massage', name('駅前マッサージ', 'place', 1), { memo: name('駅前のモールの3階', 'place', 2), mapUrl: 'https://maps.app.goo.gl/webcheckSample' }),
    ...['ワット・ポー', '週末の市場', '川沿いの食堂', '駅前のモール'].map((title, i) => place(`pl-home-${i}`, name(title, 'place', i + 3))),
  ];
  const events = before
    ? [
      event('ev-home-meet', 'other', '羽田空港に集合', 3, '20:30'),
      event('ev-home-flight', 'transport', '羽田 → バンコク', 3, '23:00'),
      // 連泊（4日目〜6日目）。最後の日（7日目）は予定の無い日
      event('ev-home-hotel', 'reservation', 'ホテルに連泊', 4, '14:00', null, { endsLocal: `${day(6)}T11:00` }),
      ...[
        ['sightseeing', '王宮と寺院めぐり', 4, '10:00'], ['meal', '昼ごはん', 4, '12:30'], ['shopping', '夜市', 4, '18:00'],
        ['shopping', 'ショッピングモール', 5, '11:00'], ['reservation', 'マッサージ', 5, '14:00'], ['meal', '夕食の予約', 5, '19:00'],
        ['shopping', '週末の市場', 6, '12:00'], ['shopping', 'お土産選び', 6, '15:00'], ['meal', '川沿いの夕食', 6, '18:30'],
      ].map(([kind, title, date, start], i) => event(`ev-home-${i}`, kind, title, date, start)),
    ]
    : [
      event('ev-home-lunch', 'meal', name('昼ごはん', 'event', 1), 0, '11:30', '12:30'),
      event('ev-home-massage', 'reservation', name('マッサージ', 'event', 2), 0, '15:30', '16:30', { placeId: 'pl-home-massage' }),
      event(HOME_EVENT_ID, 'meal', name('夕食の予約', 'event', 3), 0, '19:00', '20:30'),
      ...(variant === 'homeOver' ? [] : [event('ev-home-market', 'shopping', name('週末の市場', 'event', 4), variant === 'homeLater' ? 2 : 1, '10:00')]),
      ...(long ? many(12, (n) => event(`ev-home-more-${n}`, 'sightseeing', name('', 'event', n + 4), n % 3, `${pad(16 + (n % 4))}:45`)) : []),
    ];
  const listItems = before
    ? [
      ...['パスポート', '変換プラグ', '常備薬', '航空券の控え', '海外旅行保険', 'モバイルバッテリー', '着替え', '洗面用具', '日焼け止め', '虫よけ', 'サンダル']
        .map((title, i) => item(`li-home-pack-${i}`, 'packing', title, i + 1, i < 8 ? packed : {})),
      ...['タイシルク', 'ドライマンゴー', 'ハーブの軟こう', 'お香', 'ナンプラー', 'コーヒー豆'].map((title, i) => item(`li-home-shop-${i}`, 'shopping', title, i + 1)),
    ]
    : [
      ...['パスポート', '変換プラグ', '常備薬'].map((title, i) => item(`li-home-pack-${i}`, 'packing', name(title, 'packing', i + 1), i + 1, packed)),
      ...['お土産を詰める', '充電器をしまう', 'パスポートの確認']
        .map((title, i) => item(`li-home-return-${i}`, 'packing', name(title, 'packing', i + 4), i + 4, { phase: 'before_return' })),
      ...['ドライマンゴー', 'タイシルク', 'ハーブの軟こう'].map((title, i) => item(`li-home-shop-${i}`, 'shopping', name(title, 'shopping', i + 1), i + 1)),
      ...['歯みがき粉', '洗剤'].map((title, i) => item(`li-home-daily-${i}`, 'shopping', name(title, 'shopping', i + 4), i + 4, { tripId: null })),
      ...(long ? many(20, (n) => item(`li-home-more-${n}`, n % 2 ? 'shopping' : 'packing', name('', n % 2 ? 'shopping' : 'packing', n + 6), n + 6)) : []),
    ];
  const state = {
    ...V2.EMPTY_PROPLUS_STATE_V2,
    places: [...places, ...(long ? many(20, (n) => place(`pl-home-more-${n}`, name('', 'place', n + 6))) : [])],
    events,
    listItems,
    notes: [
      ...(before ? ['持っていく薬', '両替の目安'] : ['ホテルの Wi-Fi', 'タクシーの頼み方', '両替の目安', '帰りの集合時刻'])
        .map((title, i) => note(`nt-home-${i}`, name(title, 'note', i + 1), i + 1)),
      ...(long ? many(12, (n) => note(`nt-home-more-${n}`, name('', 'note', n + 4), n + 4)) : []),
    ],
    reminders: before
      ? [
        onEvent('rm-home-flight', '空港へ向かう', 'ev-home-flight', 180),
        at('rm-home-passport', 'パスポートの確認', 1, '20:00'),
        at('rm-home-checkin', 'オンラインチェックイン', 2, '23:00'),
      ]
      : [
        onEvent('rm-home-massage', name('マッサージへ向かう', 'reminder', 1), 'ev-home-massage', 30),
        at('rm-home-exchange', name('両替', 'reminder', 2), 0, '17:00'),
        ...(long ? many(10, (n) => at(`rm-home-more-${n}`, name('', 'reminder', n + 2), 1, `${pad(8 + n)}:00`)) : []),
      ],
    attachments: [
      ...(before
        ? [['pdf', '航空券'], ['image', 'ホテルの予約'], ['url', '空港の案内'], ['url', '寺院の服装の決まり']]
        : [['pdf', '航空券'], ['image', 'ホテルの予約'], ['image', '地図の写し'], ['image', '食堂のメニュー'], ['url', '空港の案内'], ['url', 'マッサージの予約']])
        .map(([kind, title], i) => attachment(`at-home-${i}`, kind, name(title, 'attachment', i + 1))),
      ...(long ? many(12, (n) => attachment(`at-home-more-${n}`, 'url', name('', 'attachment', n + 6))) : []),
    ],
  };
  const history = before
    ? [spend(1, 'タイシルクのストール', 890, false), spend(2, 'ハーブの軟こう', 250, false)]
    : [
      ...[['昼ごはん', 450], ['タクシー', 320], ['寺院の入場料', 600], ['ドライマンゴー', 890]]
        .map(([title, amount], i) => spend(i + 1, name(title, 'record', i + 1), long ? amount * 2000 : amount, true)),
      ...[['タイシルクのストール', 1500], ['お香', 280], ['コーヒー豆', 520]]
        .map(([title, amount], i) => spend(i + 5, name(title, 'record', i + 5), long ? amount * 2000 : amount, false)),
      ...(long ? many(20, (n) => spend(n + 7, name('', 'record', n + 7), 12345, n % 2 === 0)) : []),
    ];
  const trips = [trip(tripId, {
    name: long ? NAMES.liveTrip.long : HOME_TRIP_NAME, base_currency: 'THB', manual_rate: rate, budget_jpy: long ? 12345678 : 60000, is_active: 1,
    started_at: day(before ? 3 : -2), ended_at: day(before ? 7 : 2), ...live,
  })];
  return pack(state, trips, history, { THB: rate });
}
