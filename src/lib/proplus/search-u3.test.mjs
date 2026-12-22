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

test('予定の種類だけの一致は、上の段の予定が 0 件の時だけ。削除済み・ほかの旅行は上の段に数えない', () => {
  const kindOnly = event('kind', 'JL031', { kind: 'transport' });
  const titled = event('titled', 'フライト', { kind: 'transport' });
  assert.deepEqual(ids(search(stateOf({ events: [kindOnly, titled] }), 'フライト何時', 'ja').events), ['titled']);
  assert.equal(search(stateOf({ events: [kindOnly, titled] }), 'フライト何時', 'ja').events.total, 1);
  assert.deepEqual(ids(search(stateOf({ events: [kindOnly, { ...titled, deletedAt: T0 }] }), 'フライト何時', 'ja').events), ['kind']);
  assert.deepEqual(ids(search(stateOf({ events: [kindOnly, { ...titled, tripId: 2 }] }), 'フライト何時', 'ja', { tripId: 1 }).events), ['kind']);
  // ほかの種類の一致は、予定の種類の一致を止めない
  assert.deepEqual(ids(search(stateOf({ events: [kindOnly], notes: [note('n', 'フライト')] }), 'フライト何時', 'ja').events), ['kind']);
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
  assert.ok(screen.includes('sub={joinSubParts([factText(row.fact, t, { deviceTz, timeOf }), row.excerpt, scopeText(row.scope, t)], t)}'));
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

test('総当たり（メモリ）：直す前の結果が、新しい結果の先頭に同じ順で在る。total は減らない', () => {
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
  console.log(`総当たり（メモリ）compared=${compared} ${JSON.stringify(buckets)}`);
  assert.ok(compared > 7000 && buckets.zero > 500 && buckets.some > 500 && buckets.over > 100 && buckets.added > 500, `${compared} ${JSON.stringify(buckets)}`);
});

/** 全部の行に `matchSearchFields` を当てた、記録のメモの正しい並び */
function bruteHistory(rows, q, lang, limit) {
  const needle = Q.searchNeedle(q);
  const parsed = T.parseSearchTerms(q, lang);
  const sorted = [...rows].sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : b.id - a.id));
  const exact = sorted.filter((r) => Q.normalizeForSearch(r.memo).includes(needle));
  const rest = sorted.filter((r) => !exact.includes(r) && T.matchSearchFields([r.memo], parsed) !== null);
  const all = [...exact, ...rest];
  return { ids: all.slice(0, limit).map((r) => r.id), hasMore: all.length > limit };
}

test('総当たり（記録のメモ）：直す前の結果が先頭のまま。SQL の結果は、全部の行に段の判定を当てた物と同じ', async () => {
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
  console.log(`総当たり（記録のメモ）compared=${compared} added=${added}`);
  assert.ok(compared > 600 && added > 100, `${compared} ${added}`);
});

test('記録のメモ：語の境目で落ちる LIKE の当たりが多くても、古い本物を落とさない。余った語のある質問文・アクセント・同じ物の語', async () => {
  const db = newDb(['vol AF276', 'avion 12', 'Hotel Adler', ...Array.from({ length: 60 }, (_, i) => `volcan ${i}`)]);
  assert.deepEqual((await H.searchHistoryMemo(db, 'heure du vol demain', 50, 'fr')).rows.map((r) => r.memo), ['avion 12', 'vol AF276']);
  assert.deepEqual((await H.searchHistoryMemo(db, 'where is the hôtel please now', 50, 'en')).rows.map((r) => r.memo), ['Hotel Adler']);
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
