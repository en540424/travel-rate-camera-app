/**
 * 検索の語の分け方（PP-10 の U2）の検証。
 * 実行：node --test src/lib/proplus/search-terms-core.test.mjs（npm test に含まれる）
 *
 * 13 言語の入力と行は、語の表から作らず、手で書いた物。
 */
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

register('./ts-resolve-hook.mjs', import.meta.url);
const {
  fieldHasTerm, MATCH_TIERS, matchSearchFields, parseSearchTerms, SEARCH_SPLIT_MAX_LENGTH, SEARCH_TERMS_MAX,
} = await import('./search-terms-core.ts');
const { normalizeForSearch, searchNeedle } = await import('./proplus-search-core.ts');
const { EVENT_KINDS } = await import('./trip-events-core.ts');
const { APP_LANGUAGES } = await import('../../i18n/i18n-core.ts');

const match = (query, lang, ...fields) => matchSearchFields(fields, parseSearchTerms(query, lang));
const texts = (query, lang) => parseSearchTerms(query, lang).terms.map((t) => t.text);
const domain = (query, lang) => parseSearchTerms(query, lang).terms.filter((t) => t.domain).map((t) => t.text);
const kinds = (query, lang) => parseSearchTerms(query, lang).questions.map((q) => q.kind);
const eventKinds = (query, lang) => [...parseSearchTerms(query, lang).eventKinds].sort();

/**
 * 正本の 4 例。言語ごとに
 * flight：[入力, 当たる予定の題, 当たらない行]
 * hotel：[入力, 予定の題, メモ, 添付の題, 当たらない行]
 * charger・cafe：[入力, 当たる行, 当たらない行]
 */
const CASES = {
  ja: {
    flight: ['フライト何時', 'フライト JL031', 'ホテル'],
    hotel: ['ホテル予約', 'ホテルの予約', 'ホテル 予約番号', 'ホテル予約.pdf', 'ホテルの朝食'],
    charger: ['充電器入れた？', '充電器', '歯ブラシ'],
    cafe: ['カフェどこ', '駅前のカフェ', '美術館'],
  },
  en: {
    flight: ['What time is my flight?', 'Flight JL031', 'Hotel check-in'],
    hotel: ['hotel reservation', 'Reservation at the hotel', 'Hotel: reservation no. 12', 'hotel-reservation.pdf', 'Hotel breakfast'],
    charger: ['did I pack the charger', 'Phone charger', 'Toothbrush'],
    cafe: ['where is the cafe', 'Cafe de Flore', 'Museum'],
  },
  ko: {
    flight: ['비행기 몇 시예요?', '비행기 KE701', '호텔 체크인'],
    hotel: ['호텔예약', '호텔의 예약', '호텔 예약번호', '호텔_예약.pdf', '호텔 조식'],
    charger: ['충전기 챙겼어?', '휴대폰 충전기', '칫솔'],
    cafe: ['카페 어디야', '역 앞 카페', '미술관'],
  },
  'zh-Hans': {
    flight: ['航班几点', '航班 CA181', '酒店入住'],
    hotel: ['酒店预订', '酒店的预订', '酒店 预订号', '酒店预订.pdf', '酒店早餐'],
    charger: ['充电器带了吗', '手机充电器', '牙刷'],
    cafe: ['咖啡店在哪里', '车站前的咖啡店', '美术馆'],
  },
  'zh-Hant': {
    flight: ['班機幾點', '班機 CI100', '飯店入住'],
    hotel: ['飯店預訂', '飯店的預訂', '飯店 預訂編號', '飯店預訂.pdf', '飯店早餐'],
    charger: ['充電器帶了嗎', '手機充電器', '牙刷'],
    cafe: ['咖啡廳在哪裡', '車站前的咖啡廳', '美術館'],
  },
  th: {
    flight: ['เที่ยวบินกี่โมง', 'เที่ยวบิน TG660', 'โรงแรม'],
    hotel: ['จองโรงแรม', 'โรงแรมที่จองไว้', 'โรงแรม เลขที่จอง', 'จองโรงแรม.pdf', 'อาหารเช้าโรงแรม'],
    charger: ['ที่ชาร์จใส่แล้วไหม', 'ที่ชาร์จมือถือ', 'แปรงสีฟัน'],
    cafe: ['คาเฟ่อยู่ที่ไหน', 'คาเฟ่หน้าสถานี', 'พิพิธภัณฑ์'],
  },
  es: {
    flight: ['¿A qué hora es mi vuelo?', 'Vuelo IB6800', 'Hotel'],
    hotel: ['reserva hotel', 'Reserva del hotel', 'Hotel, número de reserva', 'reserva_hotel.pdf', 'Desayuno del hotel'],
    charger: ['¿dónde está mi cargador?', 'Cargador del móvil', 'Cepillo'],
    cafe: ['dónde está el café', 'Café Central', 'Museo'],
  },
  fr: {
    flight: ['à quelle heure est mon vol', 'Vol AF276', 'Volcan'],
    hotel: ['réservation hôtel', 'Réservation de l’hôtel', 'Hôtel : numéro de réservation', 'réservation-hôtel.pdf', 'Petit-déjeuner à l’hôtel'],
    charger: ['où est mon chargeur', 'Chargeur du téléphone', 'Brosse à dents'],
    cafe: ['où est le café', 'Café de la gare', 'Musée'],
  },
  de: {
    flight: ['Um wie viel Uhr geht mein Flug?', 'Flug LH716', 'Ausflug'],
    hotel: ['Hotelreservierung', 'Reservierung im Hotel', 'Hotel Reservierung Nr. 5', 'Hotelreservierung.pdf', 'Hotel Frühstück'],
    charger: ['wo ist mein Ladegerät', 'Ladegerät Handy', 'Zahnbürste'],
    cafe: ['wo ist das Café', 'Café am Bahnhof', 'Museum'],
  },
  pt: {
    flight: ['a que horas é o meu voo', 'Voo TP123', 'Hotel'],
    hotel: ['reserva hotel', 'Reserva do hotel', 'Hotel: número da reserva', 'reserva-hotel.pdf', 'Café da manhã do hotel'],
    charger: ['onde está o meu carregador', 'Carregador do celular', 'Escova'],
    cafe: ['onde é o café', 'Café Brasileiro', 'Museu'],
  },
  id: {
    flight: ['jam berapa penerbangan saya', 'Penerbangan GA880', 'Hotel'],
    hotel: ['reservasi hotel', 'Reservasi di hotel', 'Hotel, nomor reservasi', 'reservasi_hotel.pdf', 'Sarapan hotel'],
    charger: ['di mana charger saya', 'Charger HP', 'Sikat gigi'],
    cafe: ['di mana kafe', 'Kafe depan stasiun', 'Museum'],
  },
  vi: {
    flight: ['chuyến bay lúc mấy giờ', 'Chuyến bay VN310', 'Khách sạn'],
    hotel: ['đặt phòng khách sạn', 'Khách sạn đã đặt phòng', 'Khách sạn: mã đặt phòng', 'đặt phòng khách sạn.pdf', 'Bữa sáng khách sạn'],
    charger: ['bộ sạc ở đâu', 'Bộ sạc điện thoại', 'Bàn chải'],
    cafe: ['quán cà phê ở đâu', 'Quán cà phê Giảng', 'Bảo tàng'],
  },
  it: {
    flight: ['a che ora è il mio volo', 'Volo AZ784', 'Hotel'],
    hotel: ['prenotazione hotel', 'Prenotazione dell’hotel', 'Hotel: numero prenotazione', 'prenotazione-hotel.pdf', 'Colazione in hotel'],
    charger: ['dov’è il mio caricabatterie', 'Caricabatterie telefono', 'Spazzolino'],
    cafe: ['dove è il caffè', 'Caffè Florian', 'Museo'],
  },
};

/** 普通の質問文：[入力, 当たる題]。分野の語が残り、予定の種類に頼らず当たる */
const SENTENCES = {
  ja: [['フライトは何時ですか', 'フライト JL031'], ['フライトの時間を教えて', 'フライト JL031'], ['帰りのフライト何時', 'フライト JL032 羽田行き'], ['ホテルを予約した？', 'ホテルの予約'], ['充電器は持った？', '充電器'], ['飛行機いつ', 'フライト JL031']],
  en: [['What time is my flight?', 'Flight JL031'], ['When is the flight leaving?', 'Flight JL031'], ['Can you tell me where the hotel is?', 'Hotel Adler'], ['Did I pack the charger?', 'Charger'], ['flight what time', 'Flight JL031']],
  ko: [['항공편 몇 시예요?', '항공편 KE703'], ['항공편이 몇 시', '항공편 KE703'], ['비행기 출발 시간 알려줘', '비행기 KE701'], ['호텔 예약했어?', '호텔 예약'], ['충전기 어디에 있어요?', '충전기']],
  'zh-Hans': [['我的航班几点起飞？', '航班 CA925'], ['请问酒店在哪里', '酒店 Adler'], ['充电器带了吗？', '充电器'], ['航班是什么时候', '航班 CA925']],
  'zh-Hant': [['我的班機幾點起飛？', '班機 CI100'], ['請問飯店在哪裡', '飯店 Adler'], ['充電器帶了嗎？', '充電器'], ['班機是什麼時候', '班機 CI100']],
  th: [['เที่ยวบินของฉันกี่โมง', 'เที่ยวบิน TG640'], ['เที่ยวบินออกกี่โมงครับ', 'เที่ยวบิน TG640'], ['โรงแรมอยู่ที่ไหนคะ', 'โรงแรม Adler'], ['ที่ชาร์จใส่แล้วหรือยัง', 'ที่ชาร์จ']],
  es: [['¿A qué hora es mi vuelo?', 'Vuelo IB3166'], ['vuelo a qué hora', 'Vuelo IB3166'], ['¿Cuándo sale el vuelo?', 'Vuelo IB3166'], ['¿Dónde está el hotel?', 'Hotel Adler']],
  fr: [['À quelle heure est mon vol ?', 'Vol AF275'], ['heure du vol', 'Vol AF275'], ['Quand part mon vol ?', 'Vol AF275'], ['Où est l’hôtel ?', 'Hotel Adler'], ['réservation hotel', 'Réservation hôtel Adler']],
  de: [['Wann ist mein Flug?', 'Flug LH716'], ['Flug wann', 'Flug LH716'], ['Wann geht es zum Flughafen?', 'Flughafen Express'], ['Wo ist mein Ladegerät?', 'Ladegerät'], ['Hotelbuchung', 'Buchung Hotel Adler']],
  pt: [['Que horas é o meu voo?', 'Voo TP123'], ['Quando sai o voo?', 'Voo TP123'], ['Onde fica o hotel?', 'Hotel Adler'], ['Qual o horário do voo?', 'Voo TP123']],
  id: [['Jam berapa penerbangan saya?', 'Penerbangan GA880'], ['Kapan penerbangan ke Bali?', 'Penerbangan GA880'], ['Di mana hotel saya?', 'Hotel Adler'], ['Apakah charger sudah dibawa?', 'Charger']],
  vi: [['Chuyến bay của tôi mấy giờ?', 'Chuyến bay VN310'], ['Khi nào chuyến bay cất cánh?', 'Chuyến bay VN310'], ['Khách sạn ở đâu?', 'Khách sạn Adler'], ['chuyen bay may gio', 'Chuyến bay VN310']],
  it: [['A che ora è il volo?', 'Volo AZ793'], ['Quando parte il mio volo?', 'Volo AZ793'], ['Dove si trova l’albergo?', 'Albergo Adler'], ['Ho messo il caricabatterie in valigia?', 'Caricabatterie']],
};

test('13 言語の見本がそろっている', () => {
  assert.deepEqual(Object.keys(CASES).sort(), [...APP_LANGUAGES].sort());
  assert.deepEqual(Object.keys(SENTENCES).sort(), [...APP_LANGUAGES].sort());
  for (const rows of Object.values(SENTENCES)) assert.ok(rows.length >= 3);
});

for (const [lang, c] of Object.entries(CASES)) {
  test(`${lang}：フライト何時`, () => {
    const [query, hit, miss] = c.flight;
    assert.ok(match(query, lang, hit), JSON.stringify(parseSearchTerms(query, lang)));
    assert.equal(match(query, lang, miss), null);
    assert.ok(kinds(query, lang).includes('time'), 'time の質問');
  });
  test(`${lang}：ホテル予約は予定・メモ・添付の 3 行`, () => {
    const [query, event, note, attachment, miss] = c.hotel;
    for (const row of [event, note, attachment]) assert.ok(match(query, lang, row), `${row} ${JSON.stringify(texts(query, lang))}`);
    assert.equal(match(query, lang, miss), null);
  });
  for (const key of ['charger', 'cafe']) {
    test(`${lang}：${key}`, () => {
      const [query, hit, miss] = c[key];
      assert.ok(match(query, lang, hit), JSON.stringify(parseSearchTerms(query, lang)));
      assert.equal(match(query, lang, miss), null);
    });
  }
  test(`${lang}：普通の質問文で分野の語が残って当たる`, () => {
    for (const [query, title] of SENTENCES[lang]) {
      const detail = `${query} → ${JSON.stringify(texts(query, lang))} 分野 ${JSON.stringify(domain(query, lang))}`;
      assert.ok(domain(query, lang).length > 0, detail);
      assert.ok(match(query, lang, title), detail);
    }
  });
}

test('段の順と、それぞれの段', () => {
  assert.deepEqual([...MATCH_TIERS], ['phrase', 'terms', 'domain', 'synonym', 'kind']);
  const parsed = parseSearchTerms('帰りのフライト', 'ja');
  assert.equal(matchSearchFields(['帰りのフライト'], parsed), 'phrase');
  assert.equal(matchSearchFields(['フライト（帰り）'], parsed), 'terms');
  assert.equal(matchSearchFields(['フライト JL032'], parsed), 'domain');
  assert.equal(matchSearchFields(['飛行機 JL032'], parsed), 'synonym');
  assert.equal(matchSearchFields(['JL032 羽田行き'], parsed, 'transport'), 'kind');
  assert.equal(matchSearchFields(['JL032 羽田行き'], parsed, 'meal'), null);
  assert.equal(matchSearchFields(['JL032 羽田行き'], parsed), null);
});

test('分野の語 → 予定の種類', () => {
  assert.deepEqual(eventKinds('フライト何時', 'ja'), ['transport']);
  assert.deepEqual(eventKinds('ホテルはどこ', 'ja'), ['reservation']);
  assert.deepEqual(eventKinds('where is the restaurant', 'en'), ['meal']);
  assert.deepEqual(eventKinds('買い物', 'ja'), ['shopping']);
  assert.deepEqual(eventKinds('관광', 'ko'), ['sightseeing']);
  assert.deepEqual(eventKinds('フライトの予約', 'ja'), ['transport']);
  assert.deepEqual(eventKinds('充電器', 'ja'), []);
  assert.deepEqual(eventKinds('美術館', 'ja'), []);
  for (const lang of APP_LANGUAGES) for (const [q] of SENTENCES[lang]) for (const k of eventKinds(q, lang)) assert.ok(EVENT_KINDS.includes(k), k);
});

test('語が題とメモに分かれていても全部一致。分野の語の片方だけの行は当たらない', () => {
  assert.equal(match('ホテル予約', 'ja', 'ホテル', '予約番号 A1'), 'terms');
  assert.equal(match('ホテル予約', 'ja', 'ホテル', ''), null);
  assert.equal(match('ホテル予約', 'ja', null, undefined, '予約'), null);
});

test('質問の語が題の一部でも、今までの一致を失わない', () => {
  for (const [query, lang, title] of [
    ['何時でも入れる美術館', 'ja', '何時でも入れる美術館'], ['いつものカフェ', 'ja', 'いつものカフェ'], ['どこでもドア', 'ja', 'どこでもドア展'],
    ['いくら丼', 'ja', '海鮮いくら丼'], ['フライト何時', 'ja', 'フライト何時か確認'], ['Where the Wild Things Are', 'en', 'Where the Wild Things Are'],
    ['time museum', 'en', 'The Time Museum'], ['언제나 카페', 'ko', '언제나 카페'], ['営業時間', 'ja', '営業時間 9-18'],
  ]) assert.equal(match(query, lang, title), 'phrase', query);
  assert.deepEqual(kinds('何時でも入れる美術館', 'ja'), []);
  assert.deepEqual(kinds('いつものカフェ', 'ja'), []);
  assert.deepEqual(kinds('どこでもドア', 'ja'), []);
  assert.deepEqual(kinds('언제나 카페', 'ko'), []);
});

test('今の部分一致で当たる行は、必ず phrase（総当たり）', () => {
  const titles = [
    'フライト JL031', '何時でも入れる美術館', 'sometimes', 'Flight time table', '호텔의 예약', '酒店预订', 'Café de Flore', 'ＡＢＣ　ホテル', 'ｶﾌｪ 1',
    'İSTANBUL', 'ΟΔΟΣ', 'เที่ยวบิน TG660', 'water bottle 💧', 'a/b (c)', 'l’hôtel', 'đặt phòng', '100%_off', 'どこ?いつ!',
  ];
  let checked = 0;
  for (const title of titles) {
    for (let i = 0; i < title.length; i++) {
      for (let j = i + 1; j <= title.length; j++) {
        const query = title.slice(i, j);
        const needle = searchNeedle(query);
        if (needle === '' || !normalizeForSearch(title).includes(needle)) continue;
        for (const lang of APP_LANGUAGES) assert.equal(match(query, lang, title), 'phrase', `${lang} ${query}`);
        checked++;
      }
    }
  }
  assert.ok(checked > 800, String(checked));
  // 制御文字が、空白を含む語の置き換えの印と紛れない
  assert.deepEqual(texts('\u00010', 'ja'), ['0']);
});

test('phrase は searchNeedle の結果のまま', () => {
  for (const q of ['  Flight　ＪＬ031  ', 'What time?', 'フライト何時', 'ΟΔΟΣ', 'İ', '', 42, null]) {
    assert.equal(parseSearchTerms(q, 'ja').phrase, searchNeedle(q));
  }
});

test('外した質問の語と種類', () => {
  assert.deepEqual(parseSearchTerms('フライトは何時ですか？', 'ja').questions, [{ kind: 'time', word: '何時' }]);
  assert.deepEqual(texts('フライトは何時ですか？', 'ja'), ['フライト']);
  assert.deepEqual(kinds('フライトの時間', 'ja'), ['time']);
  assert.deepEqual(kinds('何時間かかる', 'ja'), ['time']);
  assert.deepEqual(texts('heure du vol', 'fr'), ['vol']);
  assert.deepEqual(kinds('チェックアウトはいつまで', 'ja'), ['date']);
  assert.deepEqual(kinds('残り予算', 'ja'), ['remaining']);
  assert.deepEqual(kinds('あといくら', 'ja'), ['remaining']);
  assert.deepEqual(kinds('未購入の物', 'ja'), ['unchecked']);
  assert.deepEqual(kinds('お土産いくつ', 'ja'), ['count']);
  assert.deepEqual(kinds('入場料いくら', 'ja'), ['amount']);
  assert.deepEqual(kinds('how much is the ticket', 'en'), ['amount']);
  assert.deepEqual(kinds('when where', 'en'), ['date', 'place']);
});

test('質問の語と捨てる語だけなら、語のままの一致だけ', () => {
  for (const [q, lang] of [['何時', 'ja'], ['いつですか', 'ja'], ['what time is it', 'en'], ['몇 시', 'ko'], ['几点', 'zh-Hans'], ['กี่โมง', 'th']]) {
    assert.deepEqual(texts(q, lang), [], q);
    assert.ok(kinds(q, lang).length > 0, q);
  }
});

test('漢字＋送り仮名の語を割らない（逆向きの当たり過ぎ）', () => {
  assert.deepEqual(texts('買い物リスト', 'ja'), ['買い物', 'リスト']);
  assert.deepEqual(texts('乗り換え', 'ja'), ['乗り換え']);
  assert.deepEqual(texts('持ち物', 'ja'), ['持ち物']);
  assert.deepEqual(texts('お土産のお店', 'ja'), ['土産', '店']);
  assert.deepEqual(texts('駅の地図', 'ja'), ['駅', '地図']);
  assert.deepEqual(texts('航空券予約', 'ja'), ['航空券', '予約']);
  assert.deepEqual(texts('JL031便の3日目', 'ja'), ['jl031', '便', '3日目']);
  assert.deepEqual(texts('コーヒー', 'ja'), ['コーヒー']);
  assert.equal(match('買い物', 'ja', '買う物をまとめる・い草の物'), null);
  assert.equal(match('乗り換え', 'ja', '乗車と換気'), null);
});

test('つなぎの語を削り過ぎない', () => {
  assert.deepEqual(texts('目的地', 'zh-Hans'), ['目的地']);
  assert.deepEqual(texts('了解', 'zh-Hans'), ['了解']);
  assert.deepEqual(texts('회의', 'ko'), ['회의']);
  assert.deepEqual(texts('와이파이', 'ko'), ['와이파이']);
});

test('複合語・つなげ書きは、分野の語だけを中から取る', () => {
  assert.deepEqual(texts('Hotelbuchung', 'de'), ['hotel', 'buchung']);
  assert.deepEqual(texts('호텔예약', 'ko'), ['호텔', '예약']);
  assert.deepEqual(domain('Hotelfrühstück', 'de'), ['hotel']);
  assert.deepEqual(domain('호텔조식', 'ko'), ['호텔']);
  assert.deepEqual(domain('フライトスケジュール', 'ja'), ['フライト']);
  assert.equal(match('Hotelfrühstück', 'de', 'Hotel Adler'), 'domain');
  // 頭の 3 字・末尾の 4 字は切らない
  assert.deepEqual(domain('Ausflug', 'de'), []);
  assert.deepEqual(domain('Zugspitze', 'de'), []);
  // ドイツ語の画面でなければ切らない
  assert.deepEqual(domain('Hotelfrühstück', 'en'), []);
});

test('語は 4 個まで。分野の語を先に残す', () => {
  assert.equal(SEARCH_TERMS_MAX, 4);
  assert.deepEqual(texts('one two three four five', 'en'), ['one', 'two', 'three', 'four']);
  assert.deepEqual(texts('alpha beta gamma delta flight hotel', 'en'), ['alpha', 'beta', 'flight', 'hotel']);
  assert.deepEqual(texts('hotel hotel hotel hotel hotel', 'en'), ['hotel']);
});

test('英字は語の境目で比べる', () => {
  const term = (text) => ({ text, match: 'word' });
  assert.equal(fieldHasTerm('sometimes', term('time')), false);
  assert.equal(fieldHasTerm('timer', term('time')), false);
  assert.equal(fieldHasTerm('overtime 2', term('time')), false);
  assert.equal(fieldHasTerm('time2', term('time')), false);
  assert.equal(fieldHasTerm('éclair', term('clair')), false);
  assert.equal(fieldHasTerm('free time!', term('time')), true);
  assert.equal(fieldHasTerm('times square', term('time')), true);
  assert.equal(fieldHasTerm('timesheet', term('time')), false);
  assert.equal(fieldHasTerm('nos', term('no')), false);
  assert.equal(fieldHasTerm('wifiあり', term('wifi')), true);
  assert.equal(fieldHasTerm('cabin, cab', term('cab')), true);
  assert.equal(match('flight lounge', 'en', 'preflight access'), null);
  assert.deepEqual(kinds('sometimes', 'en'), []);
  assert.deepEqual(kinds('nowhere', 'en'), []);
  assert.deepEqual(kinds('two', 'de'), []);
});

test('使わない言語の短い語は当てない', () => {
  // wo（独）・où（仏）・dove（伊）・onde（葡）・reste（仏）は、その言語の画面の時だけ
  for (const word of ['wo', 'où', 'dove', 'onde', 'reste', 'hora', 'quando']) assert.deepEqual(kinds(`${word} hotel`, 'en'), [], word);
  for (const word of ['wo', 'où', 'dove', 'onde']) assert.deepEqual(kinds(`${word} hotel`, 'ja'), [], word);
  assert.deepEqual(kinds('dove hotel', 'it'), ['place']);
  assert.deepEqual(kinds('dove hotel', 'es'), []);
  // no はポルトガル語の捨てる語。その言語の画面の時だけ外れる
  for (const lang of APP_LANGUAGES) assert.equal(texts('no smoking', lang).includes('no'), lang !== 'pt', lang);
});

test('字の種類で分かる言語の表は、画面の言語が違っても当てる', () => {
  for (const lang of ['en', 'fr', 'th']) {
    assert.deepEqual(texts('フライトは何時', lang), ['フライト'], lang);
    assert.deepEqual(texts('호텔예약', lang), ['호텔', '예약'], lang);
  }
  assert.deepEqual(texts('酒店预订', 'en'), ['酒店', '预订']);
  assert.deepEqual(texts('จองโรงแรม', 'en'), ['จอง', 'โรงแรม']);
});

test('同じ物の語', () => {
  assert.equal(match('フライト', 'ja', 'フライト'), 'phrase');
  assert.equal(match('フライト', 'ja', '飛行機'), 'synonym');
  assert.equal(match('フライト', 'ja', 'Flight JL031'), 'synonym');
  assert.equal(match('飛行機 予約', 'ja', 'フライトの予約'), 'synonym');
  assert.equal(match('hotels', 'en', 'Accommodation'), 'synonym');
  assert.equal(match('reservacion', 'es', 'Booking'), 'synonym');
  assert.equal(match('フライト', 'ja', 'ホテル'), null);
});

test('記号の有無は同じ。違う記号・2 字の語は別のまま', () => {
  assert.equal(match('hotel', 'fr', 'Hôtel'), 'phrase');
  assert.equal(match('hôtel', 'fr', 'Hotel'), 'phrase');
  assert.equal(match('cafe', 'en', 'Café de Flore'), 'phrase');
  // ベトナム語の記号と đ も畳むので、語のままの一致になる
  assert.equal(match('dat phong', 'vi', 'Đặt phòng'), 'phrase');
  // 打った語そのままも、記号の有無は同じ（H-X82 ④）
  assert.equal(match('museo', 'es', 'muséo'), 'phrase');
  assert.equal(match('Ladegerat', 'de', 'Ladegeraet'), null);
  // 2 字の語は外さない（vé と về、où と ou）
  assert.equal(match('vé', 'vi', 'về nhà'), null);
  assert.deepEqual(kinds('musee ou', 'fr'), []);
  assert.deepEqual(kinds('a que hora', 'es'), ['time']);
  assert.deepEqual(kinds('a quelle heure', 'fr'), ['time']);
});

test('アクセントなしで打った質問の語', () => {
  assert.deepEqual(kinds('khi nao bay', 'vi'), ['date']);
  assert.deepEqual(kinds('khach san o dau', 'vi'), ['place']);
  assert.deepEqual(kinds('was ist ubrig', 'de'), ['remaining']);
});

test('省略形の l・d は語にしない。長音は前のひらがなに付ける', () => {
  assert.deepEqual(texts('billet d’avion', 'fr'), ['billet', 'avion']);
  assert.deepEqual(texts('l\'hôtel', 'fr'), ['hôtel']);
  assert.deepEqual(texts('らーめん', 'ja'), ['らーめん']);
});

test('長い言い方の質問の語を、短い語が割らない', () => {
  assert.deepEqual(kinds('chuyến bay bao giờ', 'vi'), ['date']);
  assert.deepEqual(texts('chuyến bay bao giờ', 'vi'), ['chuyến bay']);
  assert.deepEqual(kinds('비행기 몇 시간', 'ko'), ['time']);
  assert.deepEqual(texts('비행기 몇 시간', 'ko'), ['비행기']);
  assert.deepEqual(kinds('um wie viel uhr', 'de'), ['time']);
  assert.deepEqual(kinds('jam berapa', 'id'), ['time']);
});

test('アクセントのある別の語を、質問の語にしない', () => {
  for (const q of ['giỏ quà', 'gió biển']) {
    assert.deepEqual(kinds(q, 'vi'), [], q);
    assert.deepEqual(texts(q, 'vi'), q.split(' '), q);
  }
  assert.deepEqual(kinds('may gio', 'vi'), ['time']);
});

test('中国語の捨てる語で、漢字の語の頭を削らない', () => {
  for (const [q, lang] of [['和菓子', 'ja'], ['有馬温泉', 'ja'], ['和歌山', 'ja'], ['在来線', 'ja'], ['和菓子', 'en'], ['有馬温泉', 'zh-Hans']]) {
    assert.deepEqual(texts(q, lang), [q], `${lang} ${q}`);
  }
  assert.equal(match('和菓子', 'ja', '菓子パン'), null);
  // 表の語（空港・予約）がある時も、日本語の画面では頭を削らない
  assert.deepEqual(texts('有馬温泉予約', 'ja'), ['有馬温泉', '予約']);
  assert.deepEqual(domain('我的航班', 'ja'), ['航班']);
});

test('全角半角・大文字小文字', () => {
  assert.deepEqual(texts('ＷＨＥＲＥ　ＩＳ　ＴＨＥ　ＣＡＦＥ', 'en'), ['cafe']);
  assert.deepEqual(texts('ﾎﾃﾙ予約', 'ja'), ['ホテル', '予約']);
  assert.equal(match('ﾌﾗｲﾄ何時', 'ja', 'フライト JL031'), 'terms');
  assert.equal(match('HOTEL Reservation', 'en', 'reservation / hotel'), 'terms');
});

test('空・記号だけ・絵文字', () => {
  for (const q of ['', '   ', '　', undefined, null, 1]) {
    assert.deepEqual(parseSearchTerms(q, 'ja'), { phrase: '', questions: [], terms: [], eventKinds: [], wideKinds: [] });
    assert.equal(matchSearchFields(['anything'], parseSearchTerms(q, 'ja'), 'transport'), null);
  }
  for (const q of ['???', '…！？', '・・', '(.*+', '[', '\\', '😀', '✈️', '👨‍👩‍👧', '\u0001']) {
    assert.deepEqual(texts(q, 'ja'), [], q);
  }
  assert.equal(match('(.*+', 'en', 'a (.*+ b'), 'phrase');
  assert.equal(match('(.*+', 'en', 'abc'), null);
  assert.deepEqual(texts('フライト✈️何時', 'ja'), ['フライト']);
  assert.deepEqual(texts('hotel😀reservation', 'en'), ['hotel', 'reservation']);
});

test('とても長い入力でも固まらない', () => {
  const started = performance.now();
  for (const unit of ['a', 'ホテル', 'の', 'の ', 'いつ', '酒店的', 'ที่', '호텔', '은', 'hotel ', '😀', 'l’', 'what time ', 'どこでも', 'khách sạn ']) {
    for (const n of [50, 200, 100000]) {
      const q = unit.repeat(Math.ceil(n / unit.length)).slice(0, n);
      const parsed = parseSearchTerms(q, 'de');
      assert.ok(parsed.terms.length <= SEARCH_TERMS_MAX);
      if (parsed.phrase.length > SEARCH_SPLIT_MAX_LENGTH) assert.deepEqual([parsed.terms, parsed.questions, parsed.eventKinds], [[], [], []]);
    }
  }
  assert.ok(performance.now() - started < 5000);
});

test('画面の言語が表に無い値でも落ちない', () => {
  assert.deepEqual(texts('where is the cafe', 'xx'), ['cafe']);
});
