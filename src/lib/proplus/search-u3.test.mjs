/**
 * PP-08 の U3：分けた語を、メモリの検索・結果の行・記録のメモの検索へつないだ所の検証。
 * 実行：node --test src/lib/proplus/search-u3.test.mjs（npm test に含まれる）
 *
 * - 正本の 4 例（「フライト何時」「ホテル予約」「充電器」「カフェ」）× 13 言語を、種類の混ざった見本で
 * - 直す前の関数の写し（下の `old…`）と、無作為のデータ・入力で総当たり：前の結果が、新しい結果の先頭に同じ順で在る
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

register('./ts-resolve-hook.mjs', import.meta.url);
const Q = await import('./proplus-search-core.ts');
const S = await import('./search-screen-core.ts');
const T = await import('./search-terms-core.ts');
const H = await import('../../db/queries/history-search.ts');
const { APP_LANGUAGES, createTranslator } = await import('../../i18n/i18n-core.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { formatEventTimeLocal } = await import('../../utils/locale-date-core.ts');
const { openableMapUrl } = await import('./map-link-core.ts');

// ─── 見本の作り方 ────────────────────────────────────────────────────────────────

const T0 = '2026-12-01T00:00:00.000Z';
const NOW = Date.UTC(2026, 11, 23, 12, 0);
const base = (id, over = {}) => ({ id, createdAt: T0, updatedAt: T0, deletedAt: null, ...over });
const event = (id, title, over = {}) => base(id, { tripId: 1, kind: 'other', title, startsLocal: '2027-01-10T09:30', endsLocal: null, tz: 'Europe/Paris', allDay: false, placeId: null, memo: '', ...over });
const place = (id, name, over = {}) => base(id, { name, lat: null, lng: null, coordSource: null, applePlaceId: null, memo: '', tripId: 1, ...over });
const note = (id, title, over = {}) => base(id, { tripId: 1, eventId: null, title, body: '', pinned: false, sortKey: 0, ...over });
const item = (id, title, over = {}) => base(id, { listKind: 'packing', tripId: 1, title, quantity: null, category: null, phase: null, checked: false, checkedAt: null, placeId: null, memo: '', sortKey: 0, sourceItemId: null, ...over });
const attach = (id, title, url = null, over = {}) => base(id, { tripId: 1, owner: { type: 'trip' }, kind: url === null ? 'file' : 'url', title, relPath: url === null ? `attachments/${id}.pdf` : null, url, mime: null, byteSize: null, ...over });
const stateOf = (parts = {}) => ({ places: [], events: [], notes: [], listItems: [], reminders: [], attachments: [], ...parts });
const NAMES = { status: 'ready', trips: [{ id: 1, name: 'Paris' }] };
const view = (state, term, language, over = {}) => S.buildSearchView({ state, term, names: NAMES, history: S.HISTORY_IDLE, language, nowMs: NOW, ...over });
const rowsOf = (v, kind) => v.groups.find((g) => g.kind === kind)?.rows ?? [];
const idsOf = (v, kind) => rowsOf(v, kind).map((r) => r.key.slice(r.key.indexOf(':') + 1));
const search = (state, q, language, over = {}) => Q.searchProPlus(state, q, { language, nowMs: NOW, ...over });
const ids = (g) => g.items.map((x) => x.id);

// ─── DB（記録のメモ）────────────────────────────────────────────────────────────

function newDb(memos) {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE conversion_history (id INTEGER PRIMARY KEY, memo TEXT, trip_id INTEGER, created_at TEXT, entry_date TEXT)');
  const insert = db.prepare('INSERT INTO conversion_history (memo, trip_id, created_at) VALUES (?, 1, ?)');
  db.exec('BEGIN');
  memos.forEach((m, i) => insert.run(m, new Date(Date.UTC(2026, 0, 1) + i * 1000).toISOString().slice(0, 19).replace('T', ' ')));
  db.exec('COMMIT');
  const sqls = [];
  return {
    sqls,
    getAllAsync: async (sql, ...p) => { sqls.push(sql); return db.prepare(sql).all(...p).map((r) => ({ ...r })); },
    all: () => db.prepare('SELECT id, memo, trip_id, created_at, entry_date FROM conversion_history').all().map((r) => ({ ...r })),
  };
}

// ─── 正本の 4 例 × 13 言語 ────────────────────────────────────────────────────────

/** flight＝[入力, 予定の題]／hotel＝[入力, 予定の題, メモ, 添付]／charger＝[入力, 持ち物]／cafe＝[入力, メモ, 保存スポット] */
const EXAMPLES = {
  ja: { flight: ['フライト何時', 'フライト JL031'], hotel: ['ホテル予約', 'ホテルの予約', 'ホテル 予約番号', 'ホテル予約.pdf'], charger: ['充電器', '充電器'], cafe: ['カフェ', 'カフェのメモ', '駅前のカフェ'] },
  en: { flight: ['What time is my flight?', 'Flight JL031'], hotel: ['hotel reservation', 'Reservation at the hotel', 'Hotel: reservation no. 12', 'hotel-reservation.pdf'], charger: ['charger', 'Phone charger'], cafe: ['cafe', 'Cafe memo', 'Cafe de Flore'] },
  ko: { flight: ['비행기 몇 시예요?', '비행기 KE701'], hotel: ['호텔예약', '호텔의 예약', '호텔 예약번호', '호텔_예약.pdf'], charger: ['충전기', '휴대폰 충전기'], cafe: ['카페', '카페 메모', '역 앞 카페'] },
  'zh-Hans': { flight: ['航班几点', '航班 CA181'], hotel: ['酒店预订', '酒店的预订', '酒店 预订号', '酒店预订.pdf'], charger: ['充电器', '手机充电器'], cafe: ['咖啡店', '咖啡店笔记', '车站前的咖啡店'] },
  'zh-Hant': { flight: ['班機幾點', '班機 CI100'], hotel: ['飯店預訂', '飯店的預訂', '飯店 預訂編號', '飯店預訂.pdf'], charger: ['充電器', '手機充電器'], cafe: ['咖啡廳', '咖啡廳筆記', '車站前的咖啡廳'] },
  th: { flight: ['เที่ยวบินกี่โมง', 'เที่ยวบิน TG660'], hotel: ['จองโรงแรม', 'โรงแรมที่จองไว้', 'โรงแรม เลขที่จอง', 'จองโรงแรม.pdf'], charger: ['ที่ชาร์จ', 'ที่ชาร์จมือถือ'], cafe: ['คาเฟ่', 'บันทึกคาเฟ่', 'คาเฟ่หน้าสถานี'] },
  es: { flight: ['¿A qué hora es mi vuelo?', 'Vuelo IB6800'], hotel: ['reserva hotel', 'Reserva del hotel', 'Hotel, número de reserva', 'reserva_hotel.pdf'], charger: ['cargador', 'Cargador del móvil'], cafe: ['café', 'Nota del café', 'Café Central'] },
  fr: { flight: ['à quelle heure est mon vol', 'Vol AF276'], hotel: ['réservation hôtel', 'Réservation de l’hôtel', 'Hôtel : numéro de réservation', 'réservation-hôtel.pdf'], charger: ['chargeur', 'Chargeur du téléphone'], cafe: ['café', 'Note sur le café', 'Café de la gare'] },
  de: { flight: ['Um wie viel Uhr geht mein Flug?', 'Flug LH716'], hotel: ['Hotelreservierung', 'Reservierung im Hotel', 'Hotel Reservierung Nr. 5', 'Hotelreservierung.pdf'], charger: ['Ladegerät', 'Ladegerät Handy'], cafe: ['Café', 'Café Notiz', 'Café am Bahnhof'] },
  pt: { flight: ['a que horas é o meu voo', 'Voo TP123'], hotel: ['reserva hotel', 'Reserva do hotel', 'Hotel: número da reserva', 'reserva-hotel.pdf'], charger: ['carregador', 'Carregador do celular'], cafe: ['café', 'Nota do café', 'Café Brasileiro'] },
  id: { flight: ['jam berapa penerbangan saya', 'Penerbangan GA880'], hotel: ['reservasi hotel', 'Reservasi di hotel', 'Hotel, nomor reservasi', 'reservasi_hotel.pdf'], charger: ['charger', 'Charger HP'], cafe: ['kafe', 'Catatan kafe', 'Kafe depan stasiun'] },
  vi: { flight: ['chuyến bay lúc mấy giờ', 'Chuyến bay VN310'], hotel: ['đặt phòng khách sạn', 'Khách sạn đã đặt phòng', 'Khách sạn: mã đặt phòng', 'đặt phòng khách sạn.pdf'], charger: ['bộ sạc', 'Bộ sạc điện thoại'], cafe: ['quán cà phê', 'Ghi chú quán cà phê', 'Quán cà phê Giảng'] },
  it: { flight: ['a che ora è il mio volo', 'Volo AZ784'], hotel: ['prenotazione hotel', 'Prenotazione dell’hotel', 'Hotel: numero prenotazione', 'prenotazione-hotel.pdf'], charger: ['caricabatterie', 'Caricabatterie telefono'], cafe: ['caffè', 'Nota sul caffè', 'Caffè Florian'] },
};

function mixedState(c) {
  return stateOf({
    events: [event('flight', c.flight[1], { kind: 'transport' }), event('hotel', c.hotel[1], { kind: 'reservation' }), event('museum', 'xyz museum', { kind: 'sightseeing' })],
    places: [place('cafeP', c.cafe[2]), place('otherP', 'qqq')],
    notes: [note('hotelN', c.hotel[2]), note('cafeN', c.cafe[1]), note('otherN', 'qqq')],
    listItems: [
      item('chargerI', c.charger[1], { checked: true }), item('brushI', 'qqq brush'),
      // 日常の買い物（旅行なし・未チェック）
      item('chargerS', c.charger[1], { listKind: 'shopping', tripId: null }), item('breadS', 'qqq bread', { listKind: 'shopping' }),
    ],
    attachments: [attach('hotelA', c.hotel[3]), attach('otherA', 'qqq.pdf')],
  });
}

test('4 例の見本は 13 言語', () => assert.deepEqual(Object.keys(EXAMPLES).sort(), [...APP_LANGUAGES].sort()));

for (const [lang, c] of Object.entries(EXAMPLES)) {
  test(`${lang}：正本の 4 例（種類の混ざった見本）`, async () => {
    const s = mixedState(c);
    // 記録のメモも同じ画面の結果に入れる
    const db = newDb([c.hotel[2], 'qqq', c.cafe[1], c.charger[1], c.flight[1]]);
    const full = async (q) => {
      const h = await H.searchHistoryMemo(db, q, 50, lang);
      return view(s, q, lang, { history: { status: 'ready', rows: h.rows, hasMore: h.hasMore, scanCapped: h.scanCapped } });
    };
    const t = createTranslator(DICTIONARIES, lang);
    const opts = { deviceTz: 'Asia/Tokyo', timeOf: (e) => e.startsLocal.slice(11, 16) };

    const flight = await full(c.flight[0]);
    assert.equal(rowsOf(flight, 'history').length, 1, `記録のメモ ${c.flight[0]}`);
    assert.deepEqual(idsOf(flight, 'events'), ['flight'], c.flight[0]);
    const flightText = S.factText(rowsOf(flight, 'events')[0].fact, t, opts);
    for (const part of ['2027', '09:30', 'Europe/Paris']) assert.ok(flightText.includes(part), `${flightText} に ${part}`);

    const hotel = await full(c.hotel[0]);
    assert.equal(rowsOf(hotel, 'history').length, 1, `記録のメモ ${c.hotel[0]}`);
    assert.deepEqual(idsOf(hotel, 'events'), ['hotel'], c.hotel[0]);
    assert.ok(idsOf(hotel, 'notes').includes('hotelN'), 'メモ');
    assert.deepEqual(idsOf(hotel, 'attachments'), ['hotelA'], 'PDF');

    const charger = await full(c.charger[0]);
    assert.equal(rowsOf(charger, 'history').length, 1, `記録のメモ ${c.charger[0]}`);
    assert.deepEqual(idsOf(charger, 'listItems'), ['chargerI', 'chargerS'], c.charger[0]);
    assert.deepEqual(rowsOf(charger, 'listItems').map((r) => S.factText(r.fact, t, opts)), [t('proplus.lists.row.checked'), t('proplus.lists.row.unchecked')]);

    const cafe = await full(c.cafe[0]);
    assert.equal(rowsOf(cafe, 'history').length, 1, `記録のメモ ${c.cafe[0]}`);
    assert.deepEqual(idsOf(cafe, 'notes'), ['cafeN'], c.cafe[0]);
    assert.deepEqual(idsOf(cafe, 'places'), ['cafeP'], c.cafe[0]);
  });

  test(`${lang}：題に「フライト」の無い便・題に「ホテル」の無い予約も出る`, () => {
    const s = stateOf({
      events: [
        event('jl', 'JL031 HND-CDG', { kind: 'transport' }), event('adler', 'Adler Wien', { kind: 'reservation' }),
        event('louvre', 'Louvre', { kind: 'sightseeing' }),
      ],
    });
    assert.deepEqual(ids(search(s, c.flight[0], lang).events), ['jl'], c.flight[0]);
    assert.deepEqual(ids(search(s, c.hotel[0], lang).events), ['adler'], c.hotel[0]);
    assert.equal(rowsOf(view(s, c.flight[0], lang), 'events')[0].fact.startsLocal, '2027-01-10T09:30');
  });
}

/** 普通の質問文（各言語 3 つ以上）。題は 4 例の見本の予定・持ち物 */
const SENTENCES = {
  ja: [['フライトは何時ですか', 'events', 'flight'], ['フライトの時間を教えて', 'events', 'flight'], ['ホテルを予約した？', 'events', 'hotel'], ['充電器は持った？', 'listItems', 'chargerI']],
  en: [['When is the flight leaving?', 'events', 'flight'], ['Can you tell me where the hotel is?', 'events', 'hotel'], ['Did I pack the charger?', 'listItems', 'chargerI']],
  ko: [['비행기 출발 시간 알려줘', 'events', 'flight'], ['호텔 예약했어?', 'events', 'hotel'], ['충전기 어디에 있어요?', 'listItems', 'chargerI']],
  'zh-Hans': [['我的航班几点起飞？', 'events', 'flight'], ['请问酒店在哪里', 'events', 'hotel'], ['充电器带了吗？', 'listItems', 'chargerI']],
  'zh-Hant': [['我的班機幾點起飛？', 'events', 'flight'], ['請問飯店在哪裡', 'events', 'hotel'], ['充電器帶了嗎？', 'listItems', 'chargerI']],
  th: [['เที่ยวบินของฉันกี่โมง', 'events', 'flight'], ['โรงแรมอยู่ที่ไหนคะ', 'events', 'hotel'], ['ที่ชาร์จใส่แล้วหรือยัง', 'listItems', 'chargerI']],
  es: [['¿Cuándo sale el vuelo?', 'events', 'flight'], ['¿Dónde está el hotel?', 'events', 'hotel'], ['¿dónde está mi cargador?', 'listItems', 'chargerI']],
  fr: [['Quand part mon vol ?', 'events', 'flight'], ['Où est l’hôtel ?', 'events', 'hotel'], ['où est mon chargeur', 'listItems', 'chargerI']],
  de: [['Wann ist mein Flug?', 'events', 'flight'], ['Wo ist das Hotel?', 'events', 'hotel'], ['Wo ist mein Ladegerät?', 'listItems', 'chargerI']],
  pt: [['Quando sai o voo?', 'events', 'flight'], ['Onde fica o hotel?', 'events', 'hotel'], ['onde está o meu carregador', 'listItems', 'chargerI']],
  id: [['Kapan penerbangan ke Bali?', 'events', 'flight'], ['Di mana hotel saya?', 'events', 'hotel'], ['Apakah charger sudah dibawa?', 'listItems', 'chargerI']],
  vi: [['Khi nào chuyến bay cất cánh?', 'events', 'flight'], ['Khách sạn ở đâu?', 'events', 'hotel'], ['bộ sạc ở đâu', 'listItems', 'chargerI']],
  it: [['Quando parte il mio volo?', 'events', 'flight'], ['Dove si trova l’hotel?', 'events', 'hotel'], ['dov’è il mio caricabatterie', 'listItems', 'chargerI']],
};

test('13 言語の普通の質問文', () => {
  assert.deepEqual(Object.keys(SENTENCES).sort(), [...APP_LANGUAGES].sort());
  for (const [lang, rows] of Object.entries(SENTENCES)) {
    assert.ok(rows.length >= 3, lang);
    const s = mixedState(EXAMPLES[lang]);
    for (const [q, kind, id] of rows) assert.deepEqual(ids(search(s, q, lang)[kind]), kind === 'listItems' ? [id, 'chargerS'] : [id], `${lang}: ${q}`);
  }
});

test('記録のメモも 4 例に答える（SQL と Web の選び方が同じ）', async () => {
  for (const [lang, c] of Object.entries(EXAMPLES)) {
    const memos = [c.hotel[2], 'qqq', c.cafe[1], c.charger[1], c.flight[1]];
    const db = newDb(memos);
    for (const [q, want] of [[c.hotel[0], c.hotel[2]], [c.cafe[0], c.cafe[1]], [c.charger[0], c.charger[1]], [c.flight[0], c.flight[1]]]) {
      const got = await H.searchHistoryMemo(db, q, 50, lang);
      assert.deepEqual(got.rows.map((r) => r.memo), [want], `${lang}: ${q}`);
      assert.deepEqual(H.selectHistoryMemoHits(db.all(), Q.searchNeedle(q), 50, false, lang), got, `${lang} Web: ${q}`);
    }
    for (const sql of db.sqls) assert.match(sql, /^SELECT [^;]* FROM conversion_history /, 'SELECT だけ');
  }
});

// ─── 段と並び ────────────────────────────────────────────────────────────────────

test('広い分野の語：まだ終わっていない予定は、語で当たる予定があっても足す。終わった物は足さない。削除済み・ほかの旅行は上の段に数えない', () => {
  const past = { kind: 'transport', startsLocal: '2026-12-01T10:00' };
  const kindOnly = event('kind', 'JL031', { kind: 'transport' });
  const titled = event('titled', 'フライト', past);
  const gone = event('gone', 'JL000', past);
  const g = search(stateOf({ events: [gone, titled, kindOnly] }), 'フライト何時', 'ja').events;
  assert.deepEqual([ids(g), g.total], [['kind', 'titled'], 2]);
  // 上の段が 0 件なら、終わった物も出る
  assert.deepEqual(ids(search(stateOf({ events: [gone, kindOnly] }), 'フライト何時', 'ja').events), ['kind', 'gone']);
  assert.deepEqual(ids(search(stateOf({ events: [gone, kindOnly, { ...titled, deletedAt: T0 }] }), 'フライト何時', 'ja').events), ['kind', 'gone']);
  assert.deepEqual(ids(search(stateOf({ events: [gone, kindOnly, { ...titled, tripId: 2 }] }), 'フライト何時', 'ja', { tripId: 1 }).events), ['kind', 'gone']);
  // 語のままの一致は、終わった物でも先頭
  assert.deepEqual(ids(search(stateOf({ events: [kindOnly, event('exact', 'フライト何時', past)] }), 'フライト何時', 'ja').events), ['exact', 'kind']);
});

test('狭い分野の語（カフェ・駅・空港・電車・タクシー・チケット）は、上の段が 0 件の時だけ種類で出す', () => {
  for (const [q, kind] of [['カフェ', 'meal'], ['駅', 'transport'], ['空港', 'transport'], ['電車', 'transport'], ['タクシー', 'transport'], ['チケット', 'reservation']]) {
    const other = event('other', 'zzz', { kind });
    assert.deepEqual(ids(search(stateOf({ events: [other] }), q, 'ja').events), ['other'], q);
    assert.deepEqual(ids(search(stateOf({ events: [other, event('t', `${q}の予定`)] }), q, 'ja').events), ['t'], q);
  }
});

test('予約・チケットは、ほかの分野の語がある時は種類に使わない。ホテル予約は、ホテル名だけの予約を出す', () => {
  const s = stateOf({ events: [event('h', 'Mercure', { kind: 'reservation' }), event('f', 'JL045', { kind: 'transport' }), event('t', 'ホテル予約 A', { kind: 'reservation' })] });
  assert.deepEqual(ids(search(s, 'フライト予約', 'ja').events), ['f']);
  assert.deepEqual(ids(search(s, 'ホテル予約', 'ja').events), ['t', 'h']);
  for (const [lang, q, titled] of [['en', 'hotel reservation', 'Hotel reservation A'], ['de', 'Hotel Reservierung', 'Hotel Reservierung A']]) {
    const x = stateOf({ events: [event('t', titled, { kind: 'reservation' }), event('h', 'Mercure', { kind: 'reservation' })] });
    assert.deepEqual(ids(search(x, q, lang).events), ['t', 'h'], lang);
  }
});

test('13 言語：行き＝題に語あり（終わった）・帰り＝便名だけ。これからの帰りの便が先に出る', () => {
  for (const [lang, c] of Object.entries(EXAMPLES)) {
    const s = stateOf({ events: [
      event('go', c.flight[1], { kind: 'transport', startsLocal: '2026-12-20T10:00' }),
      event('back', 'JL032 CDG-HND', { kind: 'transport', startsLocal: '2026-12-27T10:00' }),
    ] });
    const g = search(s, c.flight[0], lang).events;
    assert.deepEqual([ids(g), g.total], [['back', 'go'], 2], `${lang}: ${c.flight[0]}`);
  }
});

test('進行中の便と滞在は「終わっていない」：終わりの時刻で決め、長い滞在は開始が遠くても足す', () => {
  const s = stateOf({ events: [
    event('old', 'ホテル の 予約', { kind: 'reservation', startsLocal: '2026-10-01T10:00' }),
    event('stay', 'メルキュール', { kind: 'reservation', allDay: true, startsLocal: '2026-12-10', endsLocal: '2026-12-30' }),
    event('air', 'JL033', { kind: 'transport', startsLocal: '2026-12-10T12:00', endsLocal: '2026-12-30T23:00' }),
  ] });
  assert.deepEqual(ids(search(s, 'ホテル予約', 'ja').events), ['stay', 'old']);
  assert.deepEqual(ids(search(stateOf({ events: [...s.events, event('t', 'フライト', { startsLocal: '2026-10-01T10:00' })] }), 'フライト何時', 'ja').events), ['air', 't']);
});

test('終わっていない物の中は段の順 → 近い順。足した分も total に数え、50 件は終わっていない物から', () => {
  const s = stateOf({ events: [
    ...Array.from({ length: 60 }, (_, i) => event(`old${i}`, 'フライト', { startsLocal: '2025-01-01T10:00' })),
    event('far', 'JL2', { kind: 'transport', startsLocal: '2027-03-01T10:00' }),
    event('soon', 'JL1', { kind: 'transport', startsLocal: '2026-12-24T10:00' }),
    event('word', '飛行機', { startsLocal: '2027-05-01T10:00' }),
  ] });
  const g = search(s, 'フライト何時', 'ja').events;
  assert.deepEqual([ids(g).slice(0, 3), g.total, g.items.length], [['word', 'soon', 'far'], 63, 50]);
});

test('ドイツ語：行の側の複合語を、5 字以上の分野の語の頭と末尾で当てる。flug は広げず、表の語で当てる', () => {
  const s = stateOf({
    attachments: [attach('hb', 'Hotelbuchung.pdf'), attach('rf', 'Rückflug.pdf'), attach('ft', 'Flugticket LH716.pdf'), attach('au', 'Ausflugsplan.pdf')],
    listItems: [item('hl', 'Handyladegerät'), item('v', 'Vergessene Sachen')],
    notes: [note('p', 'Flugzeiten'), note('v', 'nicht vergessen')],
  });
  assert.deepEqual(ids(search(s, 'Hotel Buchung', 'de').attachments), ['hb']);
  assert.deepEqual(ids(search(s, 'Wo ist mein Ladegerät?', 'de').listItems), ['hl']);
  assert.deepEqual(ids(search(s, 'Wann ist mein Flug?', 'de').attachments).sort(), ['ft', 'rf']);
  assert.equal(search(s, 'Wann ist mein Flug?', 'de').notes.total, 0, 'Flugzeiten は flug の頭では当てない');
  assert.equal(search(s, 'Wo ist die Mahlzeit', 'de').notes.total, 0, 'vergessen は essen の末尾で当てない');
  // 末尾・頭で当てるのは、ドイツ語の表の 5 字以上の語だけ
  const no = (q, title) => assert.equal(search(stateOf({ notes: [note('n', title)] }), q, 'de').notes.total, 0, `${q} / ${title}`);
  for (const title of ['Ausflüge planen', 'Flügel', 'Reise planen', 'Planetarium']) no('Wann ist mein Flug?', title);
  no('Wann fährt der Zug?', 'Training');
  // ドイツ語の画面でなければ、末尾では当てない
  assert.equal(search(s, 'where is my Ladegerät', 'en').listItems.total, 0);
});

test('足した語：聞き方の語で、予定に当たる', () => {
  const hit = (q, lang, title) => search(stateOf({ events: [event('e', title)] }), q, lang).events.total;
  for (const [q, lang, title] of [
    ['帰りの便は何時', 'ja', 'JL031便'], ['次の便', 'ja', 'JL031 便'], ['搭乗時間', 'ja', 'フライト'], ['出発何時', 'ja', 'フライト'], ['宿はどこ', 'ja', 'ホテル'], ['宿の予約', 'ja', 'ホテル 予約'],
    ['チェックイン時間', 'ja', 'ホテル'], ['departure time', 'en', 'Flight JL1'], ['boarding time', 'en', 'Flight JL1'], ['住宿', 'zh-Hans', '酒店'], ['住宿', 'zh-Hant', '飯店'],
    ['ไฟลท์กี่โมง', 'th', 'เที่ยวบิน'], ['hotelnya di mana', 'id', 'Hotel Mercure'], ['paspornya', 'id', 'Paspor'], ['tiketku', 'id', 'Tiket'],
    ['voli', 'it', 'Volo AZ1'], ['alberghi', 'it', 'Albergo'], ['prenotazioni', 'it', 'Prenotazione'], ['Flüge', 'de', 'Flug LH1'], ['aviones', 'es', 'Vuelo'], ['passagens', 'pt', 'Passagem'],
  ]) assert.equal(hit(q, lang, title), 1, `${lang} ${q}`);
  // 1 字の「便」「宿」は、続きのある漢字の語に当てない
  for (const title of ['郵便局', '便利な地図', '不便', 'お便り', '便せん']) assert.equal(hit('フライト', 'ja', title), 0, title);
  for (const title of ['新宿駅', '宿題', '原宿']) assert.equal(hit('ホテル', 'ja', title), 0, title);
  assert.equal(hit('bukunya', 'id', 'Buku'), 0, '表に無い語の語尾は外さない');
});

test('地名や中身の語は消さない', () => {
  const texts = (q, lang) => T.parseSearchTerms(q, lang).terms.map((x) => x.text);
  assert.ok(texts('안산 호텔', 'ko').includes('안산'));
  assert.deepEqual(texts('left luggage', 'en'), ['left', 'luggage']);
  assert.deepEqual(T.parseSearchTerms('how much is left', 'en').questions.map((x) => x.kind), ['amount', 'remaining']);
  assert.deepEqual(texts('かに 予約', 'ja'), ['かに', '予約']);
  assert.deepEqual(texts('ของฝาก', 'th'), ['ของฝาก']);
  assert.deepEqual(texts('café da manhã', 'pt'), ['café da manhã']);
});

test('壊れた予定：予定の時刻の文は例外を投げず、読めない所を出さない', () => {
  const t = createTranslator(DICTIONARIES, 'ja');
  const timeOf = (e) => formatEventTimeLocal(e, t, '12h', 'ja');
  const fact = { kind: 'event_time', startsLocal: '2027-01-10T09:30', endsLocal: null, allDay: false, tz: 'Europe/Paris' };
  const text = (over) => S.factText({ ...fact, ...over }, t, { deviceTz: 'Asia/Tokyo', timeOf });
  const full = text({});
  for (const endsLocal of [5, {}, true, 'abc', undefined]) assert.equal(text({ endsLocal }), full);
  for (const tz of [undefined, 'Mars/X', 5]) assert.ok(!text({ tz }).includes('現地時間') && text({ tz }).includes('9:30'), String(tz));
  assert.equal(text({ startsLocal: '2027-01-10T99:99' }), '2027年1月10日（日）・現地時間（Europe/Paris）');
  assert.equal(text({ startsLocal: '2027-13-45T10:00' }), null);
  assert.doesNotThrow(() => formatEventTimeLocal({ startsLocal: '2027-01-10T09:30', endsLocal: 5, allDay: false }, t, '24h', 'ja'));
  // 時刻のある予定の日付は、開始の日だけ
  assert.ok(!text({ endsLocal: '2027-01-13T10:00' }).includes('2027年1月13日'));
});

test('記録のメモ：読む間に書き換わっても同じ記録は 1 回。② が上限を超えたら、見ていない範囲より古い ① を足さない', async () => {
  const db = newDb(['hotel reservation mercure']);
  const row = (id, memo) => ({ id, memo, trip_id: 1, created_at: '2026-01-01 00:00:00', entry_date: null });
  // 分けた語の読み込みだけに現れる行：書き換わった記録 1、新しい記録 8（2 回）、語のままの新しい記録 9（次の検索で、正しい位置に出る）
  const wrapped = { getAllAsync: async (sql, ...p) => {
    const rows = await db.getAllAsync(sql, ...p);
    if (!H.HISTORY_MEMO_TERM_SQL.includes(sql)) return rows;
    return [row(1, 'reservation at the hotel'), row(8, 'reservation at the hotel'), row(8, 'reservation at the hotel'), row(9, 'hotel reservation new')];
  } };
  assert.deepEqual((await H.searchHistoryMemo(wrapped, 'hotel reservation', 50, 'en')).rows.map((r) => r.id), [1, 8]);
  const capped = newDb(['vol AF', ...Array.from({ length: H.HISTORY_MEMO_SCAN_MAX + 1 }, () => '火山')]);
  const r = await H.searchHistoryMemo(capped, 'heure du vol', 50, 'fr');
  assert.deepEqual([r.rows.length, r.scanCapped], [0, true]);
});

test('画面に戻ったら今の時刻を取り直し、ready でない間は検索しない', () => {
  const hook = readFileSync(new URL('../../hooks/use-search-view.ts', import.meta.url), 'utf8');
  assert.ok(hook.includes('useFocusEffect(useCallback(() => { setNowMs(Date.now()); }, []));'));
  assert.ok(hook.includes('(ready ? buildSearchView({ state, term, names, history, language, nowMs }) : null)'));
});

test('言語を渡さなければ、語のままの一致だけ（直す前と同じ）', () => {
  const s = mixedState(EXAMPLES.ja);
  assert.equal(Q.searchProPlus(s, 'フライト何時').events.total, 0);
  assert.equal(Q.searchProPlus(s, 'ホテル予約').events.total, 0);
});

test('分けた語の段の予定は、これから（近い順）→ 過ぎた物（新しい順）。語のままの一致は更新の新しい順のまま', () => {
  const at = (id, startsLocal, over = {}) => event(id, `フライト ${id}`, { startsLocal, ...over });
  const s = stateOf({
    events: [
      at('old', '2025-01-01T10:00'), at('far', '2027-03-01T10:00'), at('recent', '2026-12-01T10:00'), at('soon', '2026-12-24T10:00'),
      event('exactOld', 'フライト何時', { startsLocal: '2020-01-01T10:00', updatedAt: '2026-01-01T00:00:00.000Z' }),
      event('exactNew', 'フライト何時', { startsLocal: '2030-01-01T10:00' }),
    ],
  });
  assert.deepEqual(ids(search(s, 'フライト何時', 'ja').events), ['exactNew', 'exactOld', 'soon', 'far', 'recent', 'old']);
});

test('今の前後の予定は、予定の時刻帯で「終わったか」を決める', () => {
  // 今＝2026-12-23 12:00 UTC。東京の 19:00 は 10:00 UTC（終わった）・ホノルルの 05:00 は 15:00 UTC（これから）
  const s = stateOf({
    events: [
      event('tokyo', 'フライト a', { startsLocal: '2026-12-23T19:00', tz: 'Asia/Tokyo' }),
      event('honolulu', 'フライト b', { startsLocal: '2026-12-23T05:00', tz: 'Pacific/Honolulu' }),
    ],
  });
  assert.deepEqual(ids(search(s, 'フライト何時', 'ja').events), ['honolulu', 'tokyo']);
});

test('50 件に切る前に段を付ける：古い語のままの一致は残り、total は合わせた数', () => {
  const notes = [
    ...Array.from({ length: 60 }, (_, i) => note(`t${i}`, `ホテル の 予約 ${i}`, { updatedAt: '2026-12-10T00:00:00.000Z' })),
    ...Array.from({ length: 3 }, (_, i) => note(`p${i}`, `ホテル予約 ${i}`, { updatedAt: '2025-01-01T00:00:00.000Z' })),
  ];
  const g = search(stateOf({ notes }), 'ホテル予約', 'ja').notes;
  assert.deepEqual(ids(g).slice(0, 3), ['p0', 'p1', 'p2']);
  assert.deepEqual([g.items.length, g.total], [50, 63]);
});

test('貼り付けたリンクは分けない：保存済みのリンクはその 1 件・未保存は 0 件', async () => {
  const mapPlace = (id, url) => place(id, `spot ${id}`, { mapUrl: url });
  const s = stateOf({
    places: [mapPlace('a', 'https://maps.app.goo.gl/AAAA'), mapPlace('b', 'https://maps.app.goo.gl/BBBB')],
    attachments: [attach('h', 'x', 'https://www.booking.com/hotel/one.html'), attach('i', 'y', 'https://www.booking.com/hotel/two.html')],
  });
  for (const q of ['https://maps.app.goo.gl/ZZZZ', 'maps.app.goo.gl/ZZZZ', 'https://www.booking.com/hotel/three.html', 'www.booking.com/x', 'spot https://maps.app.goo.gl/AAAA', 'booking.net']) {
    for (const lang of APP_LANGUAGES) {
      const r = search(s, q, lang);
      assert.deepEqual([r.places.total, r.attachments.total], [0, 0], `${lang} ${q}`);
      assert.deepEqual(T.parseSearchTerms(q, lang).terms, [], q);
    }
  }
  for (const lang of APP_LANGUAGES) {
    assert.deepEqual(ids(search(s, 'https://maps.app.goo.gl/AAAA', lang).places), ['a'], lang);
    assert.deepEqual(ids(search(s, 'https://www.booking.com/hotel/one.html', lang).attachments), ['h'], lang);
  }
  const db = newDb(['see https://maps.app.goo.gl/AAAA', 'maps app goo']);
  assert.deepEqual((await H.searchHistoryMemo(db, 'https://maps.app.goo.gl/AAAA', 50, 'en')).rows.map((r) => r.id), [1]);
});

// ─── 結果の行 ────────────────────────────────────────────────────────────────────

test('分けた語で当たった行の抜粋は、当たった語の位置から', () => {
  const long = `${'あ'.repeat(40)}ホテルの鍵${'い'.repeat(40)}`;
  const s = stateOf({ notes: [note('n', '予約', { body: long })] });
  const row = rowsOf(view(s, 'ホテル予約', 'ja'), 'notes')[0];
  assert.ok(row.excerpt.startsWith('…') && row.excerpt.includes('ホテル'), row.excerpt);
  // 同じ物の語・アクセント・語の境目
  const fr = stateOf({ notes: [note('n', 'x', { body: `volcan ${'z '.repeat(30)}Hotel avion AF` })] });
  assert.ok(rowsOf(view(fr, 'heure du vol', 'fr'), 'notes')[0].excerpt.includes('avion'));
  const acc = stateOf({ notes: [note('n', 'x', { body: `${'z '.repeat(30)}Grand Hôtel Adler` })] });
  assert.ok(rowsOf(view(acc, 'where is the hotel', 'en'), 'notes')[0].excerpt.includes('Hôtel'));
  // 2 語のうち、アクセントの有無が打ち方と違う語が先に在れば、抜粋はそちらから（後ろの語の所にしない）
  for (const [q, body] of [['cafe hotel', `Grand Café ${'z '.repeat(60)}hotel`], ['café hotel', `Grand Cafe ${'z '.repeat(60)}hotel`]]) {
    const two = stateOf({ notes: [note('n', 'x', { body })] });
    const { excerpt } = rowsOf(view(two, q, 'en'), 'notes')[0];
    assert.ok(excerpt.startsWith('Grand Caf') && !excerpt.includes('hotel'), `${q}: ${excerpt}`);
  }
  // 記録のメモの行も同じ
  const history = { status: 'ready', rows: [{ id: 1, memo: long, trip_id: 1, created_at: '', entry_date: null }], hasMore: false, scanCapped: false };
  const { title } = rowsOf(view(stateOf(), 'ホテル予約', 'ja', { history }), 'history')[0];
  assert.ok(title.startsWith('…') && title.includes('ホテル'), title);
  // 語のままの一致が題だけの行は、今までどおり抜粋なし
  const titleOnly = stateOf({ notes: [note('n', 'ホテル予約', { body: 'ホテル' })] });
  assert.equal(rowsOf(view(titleOnly, 'ホテル予約', 'ja'), 'notes')[0].excerpt, null);
});

test('予定の文：日付・時刻・現地時間の注記。終日で何日かにわたる物は期間。チェックは済みと未', () => {
  const t = createTranslator(DICTIONARIES, 'ja');
  const timeOf = (e) => (e.allDay ? '終日' : e.startsLocal.slice(11, 16));
  const fact = { kind: 'event_time', startsLocal: '2027-01-10T09:30', endsLocal: null, allDay: false, tz: 'Europe/Paris' };
  const here = S.factText(fact, t, { deviceTz: 'Europe/Paris', timeOf });
  assert.ok(here.includes('2027年1月10日（日）') && here.includes('09:30') && !here.includes('Europe/Paris'), here);
  assert.ok(S.factText(fact, t, { deviceTz: 'Asia/Tokyo', timeOf }).includes('現地時間（Europe/Paris）'));
  const stay = S.factText({ ...fact, allDay: true, startsLocal: '2027-01-10', endsLocal: '2027-01-13' }, t, { deviceTz: 'Europe/Paris', timeOf });
  assert.ok(stay.includes('10日') && stay.includes('13日') && stay.includes('終日'), stay);
  assert.equal(S.factText({ kind: 'checked', value: false }, t, { deviceTz: 'x', timeOf }), '未チェック');
  assert.equal(S.factText({ kind: 'checked', value: true }, t, { deviceTz: 'x', timeOf }), 'チェック済み');
  assert.equal(S.factText(null, t, { deviceTz: 'x', timeOf }), null);
  const v = view(stateOf({ listItems: [item('i', 'needle')], notes: [note('n', 'needle')] }), 'needle', 'en');
  assert.deepEqual(rowsOf(v, 'listItems')[0].fact, { kind: 'checked', value: false });
  assert.equal(rowsOf(v, 'notes')[0].fact, null);
});

test('画面は、行の日付と時刻・チェックの状態を補足の先頭に出す', () => {
  const screen = readFileSync(new URL('../../app/proplus/search.tsx', import.meta.url), 'utf8');
  assert.ok(screen.includes('sub={joinSubParts([factText(row.fact, t, { deviceTz, timeOf, numberText: formatDisplayNumberText }), scopeText(row.scope, t), row.excerpt], t)}'));
  assert.ok(screen.includes('formatEventTimeLocal(e, t, REGION_FORMAT.clock, language)'));
});

test('終了した旅行・一覧に無い旅行の予定も、分けた語と種類の一致で出て、行の所属はその行の旅行', () => {
  const names = { status: 'ready', trips: [{ id: 1, name: 'Paris' }, { id: 2, name: 'Rome（終了）' }] };
  for (const [titles, extra] of [[['フライト a', 'フライト b', 'フライト c'], {}], [['JL1', 'JL2', 'JL3'], { kind: 'transport' }]]) {
    const s = stateOf({ events: titles.map((title, i) => event(`e${i}`, title, { tripId: [1, 2, 9][i], ...extra })) });
    const rows = rowsOf(view(s, 'フライト何時', 'ja', { names }), 'events');
    assert.deepEqual(rows.map((r) => r.scope), [{ kind: 'trip', name: 'Paris' }, { kind: 'trip', name: 'Rome（終了）' }, { kind: 'unknownTrip' }]);
  }
});

test('日時が読めない予定でも落ちない（読み込みの検査は開始が文字列である事だけを見る）', () => {
  const t = createTranslator(DICTIONARIES, 'ja');
  const opts = { deviceTz: 'Asia/Tokyo', timeOf: () => 'T' };
  const fact = { kind: 'event_time', startsLocal: '2027-01-10', endsLocal: null, allDay: true, tz: 'Asia/Tokyo' };
  for (const startsLocal of ['', 'abc', 'xxxx-yy-zz']) assert.equal(S.factText({ ...fact, startsLocal }, t, opts), null, startsLocal);
  for (const endsLocal of [undefined, '', 'abc', 5]) assert.ok(S.factText({ ...fact, endsLocal }, t, opts).includes('10日'), String(endsLocal));
  const s = stateOf({ events: [event('a', 'フライト a', { startsLocal: 'abc', endsLocal: undefined, tz: undefined }), event('b', 'フライト b')] });
  assert.deepEqual(ids(search(s, 'フライト何時', 'ja').events), ['b', 'a']);
  assert.equal(rowsOf(view(s, 'フライト何時', 'ja'), 'events').length, 2);
});

test('ドメイン名を含むだけの言葉は分ける', () => {
  assert.deepEqual(T.parseSearchTerms('hotel st.moritz', 'en').terms.map((x) => x.text).includes('hotel'), true);
  assert.deepEqual(T.parseSearchTerms('hotel reservation.pdf', 'en').terms.map((x) => x.text).includes('hotel'), true);
});

// ─── 直す前の関数との総当たり ────────────────────────────────────────────────────

/** 直す前の `pick` の写し（04a071f の時点の proplus-search-core） */
function oldPick(rows, needle, fields, tripId) {
  const hits = rows
    .filter((r) => r.deletedAt === null)
    .filter((r) => tripId === undefined || r.tripId === tripId)
    .filter((r) => fields(r).some((f) => typeof f === 'string' && Q.normalizeForSearch(f).includes(needle)))
    .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : a.id.localeCompare(b.id)));
  return { items: hits.slice(0, 50), total: hits.length };
}
const OLD_FIELDS = {
  places: (p) => [p.name, p.memo, openableMapUrl(p) ?? ''],
  events: (e) => [e.title, e.memo],
  notes: (n) => [n.title, n.body],
  listItems: (i) => [i.title, i.memo],
  reminders: (r) => [r.title],
  attachments: (a) => [a.title, a.url],
};
/** 直す前の記録のメモの結果（新しい順・語のまま） */
function oldHistory(rows, needle, limit) {
  const hits = rows.filter((r) => Q.normalizeForSearch(r.memo).includes(needle))
    .sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : b.id - a.id));
  return { ids: hits.slice(0, limit).map((r) => r.id), total: hits.length };
}

function random(seed) {
  let s = seed;
  return (n) => { s = (s * 1103515245 + 12345) & 0x7fffffff; return Math.floor(s / 65536) % n; };
}

const PIECES = [
  ...Object.values(EXAMPLES).flatMap((c) => [c.flight[0], c.flight[1], c.hotel[0], c.hotel[2], c.charger[1], c.cafe[0]]),
  'hotel', 'Hôtel', 'ＨＯＴＥＬ', 'vol', 'volcan', 'time', 'sometimes', 'a', 'no', '%', '_', '\\', '1', ' ', 'の', '予約', 'İ', 'ΟΣ', '㌔', 'ｶﾌｪ', '\n', '🍷', 'https://maps.app.goo.gl/AAAA',
];
const word = (rnd, max = 3) => Array.from({ length: 1 + rnd(max) }, () => PIECES[rnd(PIECES.length)]).join(rnd(2) === 0 ? ' ' : '');
/** 入力：無作為の語と、行の一部（当たる物が多くなるように） */
function queriesOf(rnd, texts, count) {
  return Array.from({ length: count }, (_, i) => {
    if (i % 2 === 0) return word(rnd, 2);
    const t = Array.from(texts[rnd(texts.length)]);
    const from = rnd(t.length);
    return t.slice(from, from + 1 + rnd(8)).join('');
  });
}

test('総当たり（メモリ）：直す前の結果が、新しい結果の先頭に同じ順で在る。total は減らない', (t) => {
  const rnd = random(20261223);
  const stamp = () => `2026-0${1 + rnd(9)}-1${rnd(10)}T00:00:00.000Z`;
  const over = () => ({ updatedAt: stamp(), deletedAt: rnd(12) === 0 ? T0 : null, tripId: 1 + rnd(2) });
  const many = (n, make) => Array.from({ length: n }, (_, i) => make(`r${i}`));
  const buckets = { zero: 0, some: 0, full: 0, over: 0, added: 0 };
  let compared = 0;
  for (let round = 0; round < 24; round++) {
    const size = [5, 40, 90, 300][round % 4];
    const s = stateOf({
      places: many(size, (id) => place(id, word(rnd), { memo: word(rnd), ...(rnd(9) === 0 ? { mapUrl: 'https://maps.app.goo.gl/AAAA' } : {}), ...over() })),
      events: many(size, (id) => event(id, word(rnd), { memo: word(rnd), kind: ['transport', 'meal', 'reservation', 'other'][rnd(4)], startsLocal: `202${5 + rnd(3)}-0${1 + rnd(9)}-10T09:00`, ...over() })),
      notes: many(size, (id) => note(id, word(rnd), { body: word(rnd), ...over() })),
      listItems: many(size, (id) => item(id, word(rnd), { memo: word(rnd), ...over() })),
      reminders: many(size, (id) => base(id, { title: word(rnd), target: { type: 'none' }, trigger: { kind: 'absolute', atLocal: '2026-12-20T09:00', tz: 'UTC' }, enabled: true, doneAt: null, ...over() })),
      attachments: many(size, (id) => attach(id, word(rnd), rnd(2) === 0 ? `https://example.com/${rnd(9)}` : null, over())),
    });
    for (const q of queriesOf(rnd, [...s.notes, ...s.listItems].map((r) => r.title), 60)) {
      const needle = Q.searchNeedle(q);
      if (needle === '') continue;
      const lang = APP_LANGUAGES[rnd(APP_LANGUAGES.length)];
      const tripId = rnd(3) === 0 ? 1 : undefined;
      const got = search(s, q, lang, { tripId });
      for (const [kind, fields] of Object.entries(OLD_FIELDS)) {
        const old = oldPick(s[kind], needle, fields, tripId);
        const now = got[kind];
        assert.deepEqual(now.items.slice(0, old.items.length).map((x) => x.id), old.items.map((x) => x.id), `${lang} ${kind} ${JSON.stringify(q)}`);
        assert.ok(now.total >= old.total);
        buckets[old.total === 0 ? 'zero' : old.total < 50 ? 'some' : old.total === 50 ? 'full' : 'over']++;
        if (now.total > old.total) buckets.added++;
        compared++;
      }
    }
  }
  // ちょうど 50 件
  const fifty = stateOf({ notes: [...many(50, (id) => note(id, 'ホテル予約')), note('z', 'ホテル の 予約')] });
  assert.deepEqual(ids(search(fifty, 'ホテル予約', 'ja').notes), oldPick(fifty.notes, 'ホテル予約', OLD_FIELDS.notes).items.map((x) => x.id));
  t.diagnostic(`総当たり（メモリ）compared=${compared} ${JSON.stringify(buckets)}`);
  assert.ok(compared > 7000 && buckets.zero > 500 && buckets.some > 500 && buckets.over > 100 && buckets.added > 500, `${compared} ${JSON.stringify(buckets)}`);
});

/** 全部の行に `matchSearchFields` を当てた、記録のメモの正しい並び */
function bruteHistory(rows, q, lang, limit) {
  const needle = Q.searchNeedle(q);
  const parsed = T.parseSearchTerms(q, lang);
  const sorted = [...rows].sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : b.id - a.id));
  const exact = sorted.filter((r) => Q.normalizeForSearch(r.memo).includes(needle));
  // 分けた語の行は、畳まない比べ方で当たる物。畳んではじめて当たる行は、いちばん後ろ
  const rest = sorted.filter((r) => !exact.includes(r) && T.matchSearchFields([r.memo], parsed, undefined, false) !== null);
  const folded = sorted.filter((r) => !exact.includes(r) && !rest.includes(r) && T.matchSearchFields([r.memo], parsed) !== null);
  const all = [...exact, ...rest, ...folded];
  return { ids: all.slice(0, limit).map((r) => r.id), hasMore: all.length > limit };
}

test('総当たり（記録のメモ）：直す前の結果が先頭のまま。SQL の結果は、全部の行に段の判定を当てた物と同じ', async (t) => {
  const rnd = random(8);
  let compared = 0;
  let added = 0;
  for (let round = 0; round < 8; round++) {
    const memos = Array.from({ length: [10, 80, 250, 600][round % 4] }, () => word(rnd, 4));
    const db = newDb(memos);
    const rows = db.all();
    for (const q of queriesOf(rnd, memos, 90)) {
      const needle = Q.searchNeedle(q);
      if (needle === '') continue;
      const lang = APP_LANGUAGES[rnd(APP_LANGUAGES.length)];
      const got = await H.searchHistoryMemo(db, q, 50, lang);
      const gotIds = got.rows.map((r) => r.id);
      const old = oldHistory(rows, needle, 50);
      assert.deepEqual(gotIds.slice(0, old.ids.length), old.ids, `前の結果 ${lang} ${JSON.stringify(q)}`);
      assert.deepEqual({ ids: gotIds, hasMore: got.hasMore }, bruteHistory(rows, q, lang, 50), `総当たり ${lang} ${JSON.stringify(q)}`);
      compared++;
      if (gotIds.length > old.ids.length) added++;
    }
  }
  t.diagnostic(`総当たり（記録のメモ）compared=${compared} added=${added}`);
  assert.ok(compared > 600 && added > 100, `${compared} ${added}`);
});

test('記録のメモ：語の境目で落ちる LIKE の当たりが多くても、古い本物を落とさない。余った語のある質問文・アクセント・同じ物の語', async () => {
  const db = newDb(['vol AF276', 'avion 12', 'Hotel Adler', ...Array.from({ length: 60 }, (_, i) => `volcan ${i}`)]);
  assert.deepEqual((await H.searchHistoryMemo(db, 'heure du vol demain', 50, 'fr')).rows.map((r) => r.memo), ['avion 12', 'vol AF276']);
  assert.deepEqual((await H.searchHistoryMemo(db, 'where is the hôtel please now', 50, 'en')).rows.map((r) => r.memo), ['Hotel Adler']);
  // 畳めない記号（拼音の ǒ）で打っても、SQL の絞りは記号を外して読む（boarding は同じ物の語に入らないので、打った語からしか絞れない）
  assert.deepEqual((await H.searchHistoryMemo(newDb(['Boarding 10:00', 'Hotel Adler']), 'bǒarding', 50, 'en')).rows.map((r) => r.memo), ['Boarding 10:00']);
});

test('記録のメモ：分けた語の ① が上限を超えたら scanCapped。読んだ範囲より古い ② の行を混ぜない', async () => {
  const max = H.HISTORY_MEMO_SCAN_MAX;
  const db = newDb(['ｖｏｌ 古い', 'vol AF', ...Array.from({ length: max + 1 }, () => 'volcan')]);
  const r = await H.searchHistoryMemo(db, 'heure du vol', 50, 'fr');
  assert.deepEqual([r.rows.length, r.scanCapped, r.hasMore], [0, true, false]);
  const under = newDb(['vol AF', ...Array.from({ length: max - 1 }, () => 'volcan')]);
  const u = await H.searchHistoryMemo(under, 'heure du vol', 50, 'fr');
  assert.deepEqual([u.rows.map((x) => x.memo), u.scanCapped], [['vol AF'], false]);
});

test('記録のメモ：語のままの一致が上限を超える時・1 語で言い換えの無い時は、読む文は今の 2 本だけ', async () => {
  const many = newDb(Array.from({ length: 60 }, () => 'hotel'));
  await H.searchHistoryMemo(many, 'hotel', 50, 'en');
  assert.equal(many.sqls.length, 2);
  const single = newDb(['qqqq']);
  await H.searchHistoryMemo(single, 'qqqq', 50, 'en');
  assert.equal(single.sqls.length, 2);
  const split = newDb(['qqqq']);
  await H.searchHistoryMemo(split, 'qqqq zzzz', 50, 'en');
  assert.deepEqual(split.sqls.slice(2), [H.HISTORY_MEMO_TERM_SQL[1]]);
});

test('分けた語の SQL の枠：13 言語 × 16 分野のどの組も、枠に収まる（%% に逃げない）', () => {
  const concepts = ['flight', 'hotel', 'reservation', 'ticket', 'charger', 'cafe', 'restaurant', 'airport', 'station', 'train', 'taxi', 'passport', 'shopping', 'sightseeing', 'meal', 'transport'];
  assert.equal(H.HISTORY_MEMO_TERM_SQL.length, T.SEARCH_TERMS_MAX);
  for (const lang of APP_LANGUAGES) {
    for (const word of concepts) {
      const parsed = T.parseSearchTerms(`${word} zzz`, lang);
      assert.equal(parsed.terms.filter((t) => t.domain).length, 1, `${lang} ${word}`);
      const params = H.historyTermParams(parsed);
      assert.equal(params.length, H.HISTORY_MEMO_TERM_SLOTS);
      assert.equal(params.includes('%%'), false, `${lang} ${word}`);
      // 絞りの値は、言い換えの全部の ASCII の形を拾う
      const [term] = parsed.terms.filter((t) => t.domain);
      for (const m of [term, ...term.synonyms]) {
        const text = m.loose ? T.stripAccents(m.text) : m.text;
        if (/^[ -~]+$/.test(text)) assert.ok(params.some((p) => text.includes(p.slice(1, -1))), `${lang} ${word} ${text}`);
      }
    }
  }
});

test('分けた語の SQL の並びは、同じ時刻の記録を id の新しい順にする（上限で切る時に、残る行が決まる）', () => {
  for (const sql of H.HISTORY_MEMO_TERM_SQL) assert.ok(sql.includes('ORDER BY created_at DESC, id DESC'), sql);
});

test('30 分前に始まり 1 時間後に終わる便は「終わっていない」（開始でなく終わりで決める）', () => {
  const now = { kind: 'transport', tz: 'UTC', startsLocal: '2026-12-23T11:30', endsLocal: '2026-12-23T13:00' };
  const s = stateOf({ events: [event('t', 'フライト', { startsLocal: '2026-10-01T10:00' }), event('air', 'JL033', now)] });
  assert.deepEqual(ids(search(s, 'フライト何時', 'ja').events), ['air', 't']);
});

test('旅行をまたぎ、終わった旅行の便とメモだけの一致があっても、これからの便が出る', () => {
  const s = stateOf({ events: [
    event('old', 'フライト JL001', { tripId: 2, kind: 'transport', startsLocal: '2026-10-03T11:00' }),
    event('snack', '機内食の前に軽食', { kind: 'meal', memo: 'フライトの前に食べる', startsLocal: '2027-01-10T20:00' }),
    event('next', 'JL045 羽田→CDG', { kind: 'transport', startsLocal: '2027-01-10T22:55' }),
  ] });
  assert.deepEqual(ids(search(s, 'フライト何時', 'ja').events), ['snack', 'next', 'old']);
});

test('聞き方の語（出発・搭乗・departure・boarding）は、行を探す同じ物の語に入れない（13 言語）。打てば、その語で当たる', () => {
  const rows = ['ホテル出発', '集合・出発', '搭乗口の集合', 'チェックイン', 'Departure from hotel', 'Boarding house tour'];
  for (const [lang, c] of Object.entries(EXAMPLES)) {
    const s = stateOf({ events: [...rows.map((title, i) => event(`w${i}`, title)), event('f', 'JL032', { kind: 'transport' })] });
    const got = ids(search(s, c.flight[0], lang).events);
    assert.ok(got.includes('f'), lang);
    assert.deepEqual(got.filter((id) => id === 'w0' || id === 'w1' || id === 'w4' || id === 'w5'), [], `${lang}: ${c.flight[0]}`);
  }
  assert.ok(ids(search(stateOf({ events: [event('w', 'ホテル出発')] }), '出発何時', 'ja').events).includes('w'));
});

test('地名・便名が全部ある行は、終わった予定でも、これからの予定より上。分野でない語が無い問いは今と同じ（13 言語）', () => {
  for (const [lang, c] of Object.entries(EXAMPLES)) {
    const s = stateOf({ events: [
      event('old', `${c.flight[1]} JL001`, { kind: 'transport', startsLocal: '2026-10-03T11:00' }),
      event('next', 'JL045', { kind: 'transport', startsLocal: '2027-01-10T22:55' }),
    ] });
    assert.deepEqual(ids(search(s, `JL001 ${c.flight[0]}`, lang).events), ['old', 'next'], `${lang}: 便名あり`);
    assert.deepEqual(ids(search(s, c.flight[0], lang).events), ['next', 'old'], `${lang}: 便名なし`);
  }
  // 題に分野の語が無い終わった便も、便名があれば出る
  const s = stateOf({ events: [event('t', 'フライトの予定'), event('old', 'JL001', { kind: 'transport', startsLocal: '2026-10-03T11:00' })] });
  assert.deepEqual(ids(search(s, 'JL001便', 'ja').events), ['old', 't']);
});

test('予約を種類から外すのは、ほかの分野の語が移動だけの時（13 言語のレストラン予約は、店名だけの予約も出る）', () => {
  const Q = {
    ja: 'レストラン予約', en: 'restaurant reservation', ko: '레스토랑 예약', 'zh-Hans': '餐厅 预订', 'zh-Hant': '餐廳 預訂', th: 'ร้านอาหาร จอง', es: 'restaurante reserva',
    fr: 'restaurant réservation', de: 'Restaurant Reservierung', pt: 'restaurante reserva', id: 'restoran reservasi', vi: 'nhà hàng đặt chỗ', it: 'ristorante prenotazione',
  };
  for (const [lang, q] of Object.entries(Q)) {
    assert.deepEqual(T.parseSearchTerms(q, lang).eventKinds.toSorted(), ['meal', 'reservation'], lang);
    const s = stateOf({ events: [event('r', 'Le Cinq', { kind: 'reservation' })] });
    assert.deepEqual(ids(search(s, q, lang).events), ['r'], lang);
  }
  assert.deepEqual(T.parseSearchTerms('フライト予約', 'ja').eventKinds, ['transport']);
  assert.deepEqual(T.parseSearchTerms('ホテル予約', 'ja').eventKinds, ['reservation']);
  assert.deepEqual(T.parseSearchTerms('充電器の予約', 'ja').eventKinds, ['reservation'], '種類の無い分野は移動ではない');
});

test('民宿・温泉宿はホテルの語。搭乗券はチケット。「出発前」「チェックイン前」は分野の語にしない', () => {
  const s = stateOf({ events: [event('m', '民宿 山田'), event('o', '温泉宿 花'), event('b', '搭乗券の印刷'), event('f', 'JL032', { kind: 'transport' })] });
  assert.deepEqual(ids(search(s, '宿はどこ', 'ja').events).filter((id) => id !== 'f').sort(), ['m', 'o']);
  assert.deepEqual(T.parseSearchTerms('搭乗券', 'ja').terms.map((t) => [t.text, t.domain]), [['搭乗券', true]]);
  assert.ok(ids(search(s, '搭乗券', 'ja').events).includes('b'));
  for (const [q, lang, text] of [['出発前の持ち物', 'ja', '出発前'], ['チェックイン前', 'ja', 'チェックイン前'], ['packing before departure', 'en', 'before departure'], ['before boarding', 'en', 'before boarding']]) {
    const p = T.parseSearchTerms(q, lang);
    assert.deepEqual([p.terms.find((t) => t.text === text)?.domain, p.eventKinds], [false, []], q);
  }
});

test('分野でない語が 2 つある問いは、全部ある行だけを先にする', () => {
  const past = { kind: 'transport', startsLocal: '2026-10-03T11:00' };
  const s = stateOf({ events: [
    event('part', 'フライト ローマ', past), event('all', 'フライト ローマ JL001', past),
    event('next', 'JL045', { kind: 'transport', startsLocal: '2027-01-10T22:55' }),
  ] });
  assert.deepEqual(ids(search(s, 'ローマ JL001 フライト', 'ja').events).slice(0, 2), ['all', 'next']);
});

const PAST = { kind: 'transport', startsLocal: '2026-10-03T11:00' };

test('帰りのフライト何時：時・向きの語は名指しに数えない。終わった「帰りの便」は、これからの便の下（検索の条件からは外さない）', () => {
  const s = stateOf({ events: [
    event('old', '帰りの便 JL001', PAST),
    event('go', 'フライト JL045 行き', { kind: 'transport', startsLocal: '2026-12-25T10:00' }),
    event('back', 'JL046 CDG→羽田', { kind: 'transport', startsLocal: '2026-12-27T10:00' }),
  ] });
  assert.deepEqual(ids(search(s, '帰りのフライト何時', 'ja').events), ['go', 'back', 'old']);
  // 名指しに数えないだけで、隠さない（分野の語が題に無い終わった便も残る）
  const en = stateOf({ events: [event('old', 'return JL001', PAST), event('w', 'Flight x', PAST), event('next', 'JL045', { kind: 'transport' })] });
  assert.deepEqual(ids(search(en, 'what time is my return flight', 'en').events), ['next', 'w', 'old']);
});

test('次のフライトは何時（ja・en・de・fr・es）：順番の語だけが当たる終わった便を、これからの便の上に上げない', () => {
  for (const [lang, q, memo, flight] of [
    ['ja', '次のフライトは何時', '次の便まで待機', 'フライト x'], ['en', 'what is my next flight', 'next to gate', 'Flight x'], ['en', 'when does my flight leave', 'leave early', 'Flight x'],
    ['de', 'Wann geht mein nächster Flug', 'nächster Halt', 'Flug x'], ['fr', 'quand part le prochain vol', 'prochain arrêt', 'Vol x'], ['es', 'cuándo es el próximo vuelo', 'próximo paso', 'Vuelo x'],
  ]) {
    const s = stateOf({ events: [event('old', 'AB1', { ...PAST, memo }), event('w', flight, PAST), event('next', 'JL045', { kind: 'transport' })] });
    assert.equal(ids(search(s, q, lang).events)[0], 'next', `${lang}: ${q}`);
  }
});

test('時・向き・順番の語は 13 言語で名指しに数えない。地名・便名は数える', () => {
  const Q = {
    ja: ['次', '今度', '今日', '明日', '昨日', '帰り', '行き'], en: ['next', 'leave', 'return', 'today', 'tomorrow'], ko: ['다음', '오늘', '내일', '어제', '돌아오는', '가는'],
    'zh-Hans': ['下次', '今天', '明天', '昨天', '回程', '去程'], 'zh-Hant': ['下次', '今天', '明天', '昨天', '回程', '去程'], th: ['ถัดไป', 'วันนี้', 'พรุ่งนี้', 'เมื่อวาน', 'ขากลับ', 'ขาไป'],
    es: ['próximo', 'hoy', 'mañana', 'ayer', 'vuelta', 'ida'], fr: ['prochain', 'demain', 'hier', 'retour', 'aller'], de: ['nächster', 'heute', 'morgen', 'gestern', 'zurück'],
    pt: ['próximo', 'hoje', 'amanhã', 'ontem', 'volta', 'ida'], id: ['berikutnya', 'besok', 'kemarin', 'pulang', 'pergi'], vi: ['tiếp', 'theo', 'hôm', 'mai', 'qua', 'về'], it: ['prossimo', 'oggi', 'domani', 'ieri', 'ritorno', 'andata'],
  };
  for (const [lang, words] of Object.entries(Q)) {
    for (const w of words) assert.deepEqual(T.parseSearchTerms(`JL001 ${w}`, lang).terms.filter(T.isNameTerm).map((t) => t.text), ['jl001'], `${lang}: ${w}`);
  }
});

test('パリのホテル（ja・en・de・fr・es）：これからの予定に名指しの行があれば、終わった名指しの行は上げない。無ければ上げる', () => {
  for (const [lang, q, title] of [['ja', 'パリのホテル', 'ホテル パリ'], ['en', 'hotel in Paris', 'Paris hotel'], ['de', 'Hotel in Paris', 'Paris Hotel'], ['fr', 'hôtel à Paris', 'Paris hôtel'], ['es', 'hotel en París', 'París hotel']]) {
    const old = event('old', title, { kind: 'reservation', startsLocal: '2026-10-03T15:00' });
    const mercure = event('mercure', 'Mercure', { kind: 'reservation', startsLocal: '2027-01-11T15:00' });
    const lupin = event('lupin', `${title} Lupin`, { kind: 'reservation', startsLocal: '2027-02-01T10:00' });
    const got = ids(search(stateOf({ events: [old, mercure, lupin] }), q, lang).events);
    assert.ok(got.indexOf('lupin') < got.indexOf('old') && got.indexOf('mercure') < got.indexOf('old'), `${lang}: ${got}`);
    assert.equal(ids(search(stateOf({ events: [old, mercure] }), q, lang).events)[0], 'old', lang);
  }
});

test('名指しの行を上に：場所・メモ・持ち物でも同じ', () => {
  const s = stateOf({
    places: [place('other', 'ホテル', { updatedAt: '2026-12-02T00:00:00.000Z' }), place('rome', 'ローマ 旅館')],
    notes: [note('other', 'ホテル', { updatedAt: '2026-12-02T00:00:00.000Z' }), note('rome', 'ローマ 旅館')],
    listItems: [item('other', 'ホテル', { updatedAt: '2026-12-02T00:00:00.000Z' }), item('rome', 'ローマ 旅館')],
  });
  const r = search(s, 'ローマのホテル', 'ja');
  for (const g of [r.places, r.notes, r.listItems]) assert.deepEqual(ids(g), ['rome', 'other']);
});

test('「ホテル」で「フライトのチェックイン」は出ない（聞き方の語は行の側に入れない）', () => {
  const s = stateOf({ reminders: [base('c', { tripId: 1, title: 'フライトのチェックイン', target: { type: 'none' }, trigger: { kind: 'absolute', atLocal: '2026-12-24T09:00', tz: 'UTC' }, enabled: true, doneAt: null })] });
  assert.equal(search(s, 'ホテル', 'ja').reminders.total, 0);
});

test('チケットは、ほかの分野の語があれば種類に使わない。相手が予約だけの時は残す。「搭乗前」は分野の語にしない', () => {
  for (const [q, kinds] of [['観光のチケット', ['sightseeing']], ['レストラン チケット', ['meal']], ['フライトのチケット', ['transport']], ['チケット予約', ['reservation', 'transport']], ['チケット', ['reservation', 'transport']]]) {
    assert.deepEqual(T.parseSearchTerms(q, 'ja').eventKinds.toSorted(), kinds, q);
  }
  const p = T.parseSearchTerms('搭乗前にやること', 'ja');
  assert.deepEqual([p.terms.find((t) => t.text === '搭乗前')?.domain, p.eventKinds], [false, []]);
});

test('電車何時・リヨン行きの電車：時を聞いている時と、名指しの予定がある時は、予定を後ろへ回さない', () => {
  const events = [event('tgv', 'TGV リヨン行き', { kind: 'transport' })];
  const kinds = (q) => view(stateOf({ events, listItems: [item('i', '電車 リヨン行き 何時')] }), q, 'ja').groups.map((g) => g.kind);
  for (const q of ['電車何時', '電車は何日', 'リヨン行きの電車']) assert.deepEqual(kinds(q), ['events', 'listItems'], q);
  assert.deepEqual(kinds('電車'), ['listItems', 'events'], '語だけの時は後ろのまま');
  // 名指しの予定と、種類だけの予定が混ざる時も、後ろへ回さない
  events.push(event('other', 'JL045', { kind: 'transport' }));
  assert.deepEqual(kinds('リヨン行きの電車'), ['events', 'listItems']);
});

test('狭い語の種類だけの予定は、ほかの種類の後ろに置く（隠さない）。語で当たる予定があれば、順は変えない', () => {
  const kinds = (events, q) => view(stateOf({ events, listItems: [item('i', `${q}の控え`)] }), q, 'ja').groups.map((g) => g.kind);
  const other = event('o', 'Mercure', { kind: 'reservation' });
  assert.deepEqual(kinds([other], 'チケット'), ['listItems', 'events']);
  assert.deepEqual(kinds([other, event('t', 'チケット受け取り')], 'チケット'), ['events', 'listItems']);
  assert.deepEqual(kinds([other], 'ホテル'), ['events', 'listItems'], '広い語は変えない');
  assert.deepEqual(rowsOf(view(stateOf({ events: [other] }), 'チケット', 'ja'), 'events').length, 1);
  // 語で当たる予定と、地名で残る種類だけの予定が混ざる時は、順を変えない
  assert.deepEqual(kinds([event('w', '駅に集合'), event('k', 'パリへ', { kind: 'transport' })], 'パリの駅'), ['events', 'listItems']);
});
