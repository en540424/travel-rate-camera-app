/**
 * PP-10 の検索の語の分け方（設計書 pp01-pp09-pp10 §3-4・§3-5 の U2）。純粋関数だけ。通信なし・AI なし。
 *
 * 入力を次の物にする：整えた文（`phrase`＝今の `searchNeedle` のまま。何も外さない）・外した質問の語（`questions`）・
 * 分けた語（`terms`。`SEARCH_TERMS_MAX` 個まで。分野の語を先に残す）・語ごとの同じ物の語（`terms[].synonyms`）・
 * 分野の語に対応する予定の種類（`eventKinds`）。
 * 一致の順は `MATCH_TIERS`：語のまま → 分けた語が全部ある → 分野の語が全部ある → 同じ物の語も使って分野の語が全部ある → 予定の種類。
 * 1 段目は今の検索と同じなので、分け方を間違えても今の結果は減らない。
 * アクセントを外して比べるのは、この語の表の側（質問の語・分野の語・同じ物の語。3 字以上）だけ。`phrase` は変えない。
 *
 * 語の表は正規表現リテラルの `.source` で持つ（画面に出ない言葉。直書きの検査の対象外）。母語話者の確認の前。
 * 表は使う時に 1 回だけ整える。
 *
 * 直せていない限り（語の表と分け方。語のままの一致はいつも出る）：
 * - 「残り予算」のような予算の残りは、横断検索では答えない（PP-01 とアシスタントの budget_left が受ける。つなぐまでは 0 件）
 * - 韓国語の地名などが聞き方の語と同じ形（`안 산` と空白を入れた地名）は、質問の語として外れる
 * - ひらがなだけの名詞がつなぎの語の並びになる物は、表（`KEEP_HIRA`）にある物だけ残る
 * - ひらがなで打った外来語（ふらいと・かふぇ）・「帰国便」のように漢字に続く「便」は、分野の語にならない
 * - `left` は後ろが文の終わり・to・over・in の時だけ「残り」。`da`・`ของ` のようなつなぎの語は、表の語の外では外れる
 * 貼り付けた URL（`://`・`www.`・`ドメイン名/…`）は分けない（`https`・`maps`・`com` などに分けると、ほかの保存済みのリンクが全部当たる）。
 * Hermes での互換を優先し、`Intl.Segmenter`・`\p{…}`・後読みは使わない。
 */
import { isAppLanguage, type AppLanguage } from '../../i18n/i18n-core';

import { foldChangesNothing, foldTries, normalizeForSearch, searchNeedle, type SearchFold } from './search-normalize-core';
import type { EventKind } from './trip-events-core';

export const SEARCH_TERMS_MAX = 4;
/** 整えた後の長さがこれを超える入力は分けない（語のままの一致だけ） */
export const SEARCH_SPLIT_MAX_LENGTH = 200;

export type QuestionKind = 'time' | 'date' | 'place' | 'amount' | 'count' | 'remaining' | 'unchecked' | 'checked';
export type AskedQuestion = { kind: QuestionKind; word: string };
/**
 * `word`＝前後が英字・数字でない所だけに当たる。`part`＝部分一致。`affix`＝語の頭か末尾に当たる（ドイツ語の複合語）。
 * `solo`＝前後が漢字でない所だけ（1 字の「便」「宿」を、郵便・便利・新宿に当てない）。`loose`＝アクセントを外して比べる
 */
export type TermMatcher = { text: string; match: 'word' | 'part' | 'affix' | 'solo'; loose?: boolean };
/** `domain`＝分野の語（表にある語） */
export type SearchTerm = TermMatcher & { domain: boolean; synonyms: readonly TermMatcher[] };
export type ParsedSearch = {
  phrase: string;
  questions: readonly AskedQuestion[];
  terms: readonly SearchTerm[];
  /** 分野の語に対応する予定の種類。題に語が無い予定の、一番弱い一致に使う */
  eventKinds: readonly EventKind[];
  /** `eventKinds` のうち、広い分野の語の物。まだ終わっていない予定は、語で当たる予定が別にあっても足す */
  wideKinds: readonly EventKind[];
};
/** 並べる順 */
export const MATCH_TIERS = ['phrase', 'terms', 'domain', 'synonym', 'kind'] as const;
export type MatchTier = (typeof MATCH_TIERS)[number];

// ─── 語の表 ──────────────────────────────────────────────────────────────────────

type LanguageTable = {
  /** 質問の語 */
  q: Partial<Record<QuestionKind, string>>;
  /** 捨てる語（機能語・語尾・「した」「です」など） */
  f: string;
  /** 分野の語（1 行が同じ物の語の組）。順は `CONCEPT_KINDS` の順 */
  c: readonly string[];
};

const TABLES: Record<AppLanguage, LanguageTable> = {
  ja: {
    q: {
      remaining: /あといくら|残り/.source,
      count: /何個|何件|何枚|いくつ(?!か|も|でも)/.source,
      time: /何時間|何時(?!でも|も)|時間|時刻/.source,
      date: /何日(?!も|でも|間)|いつ(?!も|でも|か(?!ら))/.source,
      place: /どこ(?!も|でも|か(?!ら))/.source,
      amount: /いくら(?!丼|でも)/.source,
      unchecked: /未購入|まだ買ってない|買ってない/.source,
      checked: /入れました|入れた|持ちました|持った|入ってる|チェックした/.source,
    },
    f: /の|は|が|を|に|で|と|も|や|へ|か|ね|よ|お|ご|から|まで|です|ます|って|っけ|だっけ|かな|ある|した|して|してる|している|します|しますか|しました|する|てる|ください/.source,
    c: [
      /フライト|飛行機|航空便|便|搭乗|出発/.source,
      /ホテル|宿泊|旅館|民宿|温泉宿|宿|チェックイン/.source,
      /予約/.source,
      /チケット|航空券|搭乗券|切符|乗車券/.source,
      /充電器|チャージャー|モバイルバッテリー/.source,
      /カフェ|喫茶店|喫茶/.source,
      /レストラン|食事処|飲食店/.source,
      /空港/.source,
      /駅/.source,
      /電車|列車|新幹線/.source,
      /タクシー/.source,
      /パスポート|旅券/.source,
      /買い物|ショッピング|土産/.source,
      /観光|見学/.source,
      /食事|ごはん/.source,
      /移動|交通/.source,
    ],
  },
  en: {
    q: {
      remaining: /remaining|left(?=\s*(?:$|[?.!]|to\b|over\b|in\b))/.source,
      count: /how many/.source,
      time: /what time|time/.source,
      date: /what date|what day|when/.source,
      place: /where/.source,
      amount: /how much/.source,
      unchecked: /not bought|unbought|not yet bought/.source,
      checked: /packed|checked off/.source,
    },
    f: /is|are|was|the|a|an|my|our|of|for|to|at|on|in|do|does|did|i|it|s|will|be|have|has|please|can|you|we|me|this|that|there|tell|show|about/.source,
    c: [
      /flight|plane|airplane|departure|boarding/.source,
      /hotel|accommodation/.source,
      /reservation|booking/.source,
      /ticket|boarding pass/.source,
      /charger|power bank/.source,
      /cafe|café|coffee shop/.source,
      /restaurant|diner/.source,
      /airport/.source,
      /station/.source,
      /train|railway/.source,
      /taxi|cab/.source,
      /passport/.source,
      /shopping/.source,
      /sightseeing/.source,
      /meal/.source,
      /transport|transfer/.source,
    ],
  },
  ko: {
    q: {
      remaining: /남은|남았어|남았나/.source,
      count: /몇 ?개/.source,
      time: /몇 ?시간|몇 ?시|시간/.source,
      date: /언제(?!나|든)|며칠/.source,
      place: /어디(?!나|든|서나)/.source,
      amount: /얼마(?!나|든)/.source,
      unchecked: /안 산|미구매/.source,
      checked: /챙겼어|챙겼나|넣었어|넣었나/.source,
    },
    f: /은|는|이|가|을|를|의|에|에서|요|야|예요|이에요|인가요|인가|입니까|나요|에요|내|제|했어|했나|했어요|했나요|알려줘|좀/.source,
    c: [
      /항공편|비행기|항공/.source,
      /호텔|숙소/.source,
      /예약/.source,
      /티켓|항공권|승차권/.source,
      /충전기|보조배터리/.source,
      /카페|커피숍/.source,
      /식당|레스토랑|음식점/.source,
      /공항/.source,
      /기차역|전철역|지하철역/.source,
      /기차|열차|전철/.source,
      /택시/.source,
      /여권/.source,
      /쇼핑/.source,
      /관광/.source,
      /식사/.source,
      /이동|교통/.source,
    ],
  },
  'zh-Hans': {
    q: {
      remaining: /还剩|剩余|剩下/.source,
      count: /几个|多少个|几张/.source,
      time: /几点|时间/.source,
      date: /什么时候|哪天|几号/.source,
      place: /哪里|哪儿/.source,
      amount: /多少钱|多少/.source,
      unchecked: /没买|未购买/.source,
      checked: /带了|装了/.source,
    },
    f: /的|了|吗|呢|吧|啊|我|我的|请问|是|在|有|和|一下|帮我|告诉我/.source,
    c: [
      /航班|飞机|班机/.source,
      /酒店|饭店|宾馆|住宿/.source,
      /预订|预定|预约/.source,
      /机票|车票|门票/.source,
      /充电器|充电宝/.source,
      /咖啡馆|咖啡店|咖啡厅/.source,
      /餐厅|餐馆/.source,
      /机场/.source,
      /车站|地铁站/.source,
      /火车|列车|高铁/.source,
      /出租车|的士/.source,
      /护照/.source,
      /购物/.source,
      /观光|游览/.source,
      /用餐|吃饭/.source,
      /交通/.source,
    ],
  },
  'zh-Hant': {
    q: {
      remaining: /還剩|剩餘|剩下/.source,
      count: /幾個|多少個|幾張/.source,
      time: /幾點|時間/.source,
      date: /什麼時候|何時|哪天|幾號/.source,
      place: /哪裡|哪裏|哪兒/.source,
      amount: /多少錢|多少/.source,
      unchecked: /沒買|未購買/.source,
      checked: /帶了|裝了/.source,
    },
    f: /的|了|嗎|呢|吧|啊|我|我的|請問|是|在|有|和|一下|幫我|告訴我/.source,
    c: [
      /航班|飛機|班機/.source,
      /飯店|酒店|旅館|住宿/.source,
      /預訂|預約|訂房/.source,
      /機票|車票|門票/.source,
      /充電器|行動電源/.source,
      /咖啡廳|咖啡館|咖啡店/.source,
      /餐廳|餐館/.source,
      /機場/.source,
      /車站|捷運站/.source,
      /火車|列車|高鐵/.source,
      /計程車|的士/.source,
      /護照/.source,
      /購物/.source,
      /觀光|遊覽/.source,
      /用餐|吃飯/.source,
      /交通/.source,
    ],
  },
  th: {
    q: {
      remaining: /เหลือ/.source,
      count: /กี่อัน|กี่ชิ้น|กี่ใบ/.source,
      time: /กี่โมง|เวลา/.source,
      date: /เมื่อไหร่|เมื่อไร|วันไหน/.source,
      place: /ที่ไหน|ตรงไหน/.source,
      amount: /เท่าไหร่|เท่าไร/.source,
      unchecked: /ยังไม่ได้ซื้อ|ยังไม่ซื้อ/.source,
      checked: /ใส่แล้ว|เอาไปแล้ว/.source,
    },
    f: /ของ|ที่|ฉัน|ครับ|ค่ะ|คะ|ไหม|มั้ย|แล้ว|หรือยัง|อยู่|คือ|ช่วย|บอก|หน่อย/.source,
    c: [
      /เที่ยวบิน|เครื่องบิน|ไฟลต์|ไฟลท์/.source,
      /โรงแรม|ที่พัก/.source,
      /การจอง|จอง/.source,
      /ตั๋ว|บัตรโดยสาร/.source,
      /ที่ชาร์จ|แบตสำรอง|พาวเวอร์แบงค์/.source,
      /คาเฟ่|ร้านกาแฟ/.source,
      /ร้านอาหาร/.source,
      /สนามบิน|ท่าอากาศยาน/.source,
      /สถานี/.source,
      /รถไฟ/.source,
      /แท็กซี่/.source,
      /พาสปอร์ต|หนังสือเดินทาง/.source,
      /ช้อปปิ้ง|ซื้อของ|ของฝาก/.source,
      /ท่องเที่ยว|เที่ยวชม/.source,
      /มื้ออาหาร|ทานข้าว/.source,
      /เดินทาง/.source,
    ],
  },
  es: {
    q: {
      remaining: /queda|quedan|restante/.source,
      count: /cu[aá]ntos|cu[aá]ntas/.source,
      time: /a qu[eé] hora|qu[eé] hora|horario|hora/.source,
      date: /cu[aá]ndo|qu[eé] d[ií]a/.source,
      place: /d[oó]nde/.source,
      amount: /cu[aá]nto|cu[aá]nta/.source,
      unchecked: /sin comprar|no comprado/.source,
      checked: /empacado|guardado/.source,
    },
    f: /el|la|los|las|un|una|mi|mis|es|está|esta|de|del|a|al|en|se|sale|por|favor|hay|que|para/.source,
    c: [
      /vuelo|avión|aviones/.source,
      /hotel|alojamiento/.source,
      /reserva|reservación|reservaciones/.source,
      /billete|boleto|pasaje/.source,
      /cargador|batería externa/.source,
      /café|cafetería/.source,
      /restaurante/.source,
      /aeropuerto/.source,
      /estación|estaciones/.source,
      /tren/.source,
      /taxi/.source,
      /pasaporte/.source,
      /compras/.source,
      /turismo/.source,
      /comida/.source,
      /transporte|traslado/.source,
    ],
  },
  fr: {
    q: {
      remaining: /reste|restant/.source,
      count: /combien de/.source,
      time: /[aà] quelle heure|quelle heure|horaire|heure/.source,
      date: /quand|quel jour/.source,
      place: /où/.source,
      amount: /combien/.source,
      unchecked: /pas achet[eé]|non achet[eé]/.source,
      checked: /emball[eé]|dans la valise/.source,
    },
    f: /le|la|les|un|une|mon|ma|mes|est|de|du|des|à|au|en|il|part|t|y|a|ai|je|pour|ce|cette|se|quel|quelle/.source,
    c: [
      /vol|avion/.source,
      /hôtel|hébergement/.source,
      /réservation/.source,
      /billet/.source,
      /chargeur|batterie externe/.source,
      /café|salon de thé/.source,
      /restaurant/.source,
      /aéroport/.source,
      /gare|station/.source,
      /train/.source,
      /taxi/.source,
      /passeport/.source,
      /achats|courses|shopping/.source,
      /visite|tourisme/.source,
      /repas/.source,
      /transport|transfert/.source,
    ],
  },
  de: {
    q: {
      remaining: /übrig|verbleibend/.source,
      count: /wie viele/.source,
      time: /um wie viel uhr|wie viel uhr|wieviel uhr|uhrzeit|zeit/.source,
      date: /wann|welcher tag/.source,
      place: /wo/.source,
      amount: /wie viel|wieviel/.source,
      unchecked: /nicht gekauft/.source,
      checked: /eingepackt|gepackt/.source,
    },
    f: /der|die|das|den|dem|ein|eine|mein|meine|ist|um|in|am|zum|geht|ich|habe|hat|es|für|vom|von|mit/.source,
    c: [
      /flug|flugzeug|flüge|rückflug|hinflug|abflug|flugticket/.source,
      /hotel|unterkunft|unterkünfte/.source,
      /reservierung|buchung|reservierungen|buchungen/.source,
      /ticket|fahrkarte|fahrkarten|flugticket/.source,
      /ladegerät|powerbank/.source,
      /café|cafe/.source,
      /restaurant/.source,
      /flughafen|flughäfen/.source,
      /bahnhof|station|bahnhöfe/.source,
      /zug|bahn|züge/.source,
      /taxi/.source,
      /reisepass|pass/.source,
      /einkaufen|shopping/.source,
      /besichtigung|sightseeing/.source,
      /essen|mahlzeit|mahlzeiten/.source,
      /transport|transfer/.source,
    ],
  },
  pt: {
    q: {
      remaining: /resta|restam|restante|sobrou/.source,
      count: /quantos|quantas/.source,
      time: /a que horas|que horas|hor[aá]rio|horas|hora/.source,
      date: /quando|que dia/.source,
      place: /onde|cad[eê]/.source,
      amount: /quanto|quanta/.source,
      unchecked: /n[aã]o comprado|por comprar/.source,
      checked: /na mala|guardado/.source,
    },
    f: /o|a|os|as|um|uma|meu|minha|é|está|de|do|da|em|no|na|sai|por|para|com|há|que/.source,
    c: [
      /voo|vôo|avião|aviões/.source,
      /hotel|hospedagem|alojamento/.source,
      /reserva/.source,
      /bilhete|passagem|passagens|ingresso/.source,
      /carregador|bateria externa/.source,
      /café|cafeteria/.source,
      /restaurante/.source,
      /aeroporto/.source,
      /estação|estações/.source,
      /trem|trens|comboio/.source,
      /táxi|taxi/.source,
      /passaporte/.source,
      /compras/.source,
      /turismo|passeio/.source,
      /refeição|refeições|café da manhã/.source,
      /transporte|traslado/.source,
    ],
  },
  id: {
    q: {
      remaining: /sisa|tersisa/.source,
      count: /berapa banyak|berapa buah/.source,
      time: /jam berapa|pukul berapa|jam|waktu/.source,
      date: /kapan|tanggal berapa/.source,
      place: /di mana|dimana/.source,
      amount: /berapa harga|berapa/.source,
      unchecked: /belum dibeli/.source,
      checked: /sudah dikemas|sudah dibawa/.source,
    },
    f: /adalah|itu|ini|yang|di|ke|saya|nya|apakah|sudah|untuk|dari|ada/.source,
    c: [
      /penerbangan|pesawat/.source,
      /hotel|penginapan/.source,
      /reservasi|pemesanan|booking/.source,
      /tiket/.source,
      /pengisi daya|charger|power bank/.source,
      /kafe|kedai kopi/.source,
      /restoran|rumah makan/.source,
      /bandara/.source,
      /stasiun/.source,
      /kereta api|kereta/.source,
      /taksi/.source,
      /paspor/.source,
      /belanja/.source,
      /wisata/.source,
      /makan/.source,
      /transportasi/.source,
    ],
  },
  vi: {
    q: {
      remaining: /còn lại/.source,
      count: /bao nhiêu cái|mấy cái/.source,
      time: /mấy giờ|may gio|giờ/.source,
      date: /khi nào|bao giờ|ngày nào/.source,
      place: /ở đâu/.source,
      amount: /bao nhiêu tiền|bao nhiêu/.source,
      unchecked: /chưa mua/.source,
      checked: /đã mang|đã bỏ vào/.source,
    },
    f: /là|của|tôi|ở|có|lúc|chưa|cho|xin|mình|đã|chưa|với/.source,
    c: [
      /chuyến bay|máy bay/.source,
      /khách sạn|chỗ ở/.source,
      /đặt phòng|đặt chỗ/.source,
      /vé/.source,
      /sạc dự phòng|bộ sạc|cục sạc/.source,
      /quán cà phê|cà phê/.source,
      /nhà hàng|quán ăn/.source,
      /sân bay/.source,
      /nhà ga|ga tàu/.source,
      /tàu hỏa|xe lửa/.source,
      /taxi|tắc xi/.source,
      /hộ chiếu/.source,
      /mua sắm/.source,
      /tham quan/.source,
      /bữa ăn|ăn uống/.source,
      /di chuyển/.source,
    ],
  },
  it: {
    q: {
      remaining: /rimane|rimasto|rimanente|restante/.source,
      count: /quanti|quante/.source,
      time: /a che ora|che ora|orario|ora/.source,
      date: /quando|che giorno/.source,
      place: /dove|dov/.source,
      amount: /quanto|quanta/.source,
      unchecked: /non comprato|da comprare/.source,
      checked: /in valigia|messo in valigia/.source,
    },
    f: /il|lo|la|i|gli|le|un|una|mio|mia|è|di|del|della|a|al|in|parte|per|che|ho|con|da/.source,
    c: [
      /volo|aereo|voli|aerei/.source,
      /hotel|albergo|alloggio|alberghi/.source,
      /prenotazione|prenotazioni/.source,
      /biglietto|biglietti/.source,
      /caricabatterie|caricatore|caricatori|power bank/.source,
      /caffè|caffetteria/.source,
      /ristorante|trattoria|ristoranti/.source,
      /aeroporto|aeroporti/.source,
      /stazione|stazioni/.source,
      /treno|treni/.source,
      /taxi|tassì/.source,
      /passaporto|passaporti/.source,
      /shopping|spesa/.source,
      /visita|turismo|visite/.source,
      /pasto|pasti/.source,
      /trasporto|trasferimento/.source,
    ],
  },
};

/** 分野の語の組 → 予定の種類。順：flight, hotel, reservation, ticket, charger, cafe, restaurant, airport, station, train, taxi, passport, shopping, sightseeing, meal, transport */
const CONCEPT_KINDS: readonly (readonly EventKind[])[] = [
  ['transport'], ['reservation'], ['reservation'], ['transport', 'reservation'], [], ['meal'], ['meal'], ['transport'],
  ['transport'], ['transport'], ['transport'], [], ['shopping'], ['sightseeing'], ['meal'], ['transport'],
];

/** 広い分野の組（flight, hotel, reservation, restaurant, shopping, sightseeing, meal, transport）。残り（チケット・カフェ・空港・駅・電車・タクシー）は狭い */
const WIDE_CONCEPTS: ReadonlySet<number> = new Set([0, 1, 2, 6, 12, 13, 14, 15]);
/** 予約・チケットの組。チケットは、ほかの分野の語があれば予定の種類に使わない。予約は、ほかの分野の語が移動の物だけの時に使わない（「フライト予約」でホテルの予約まで出さない） */
const WEAK_CONCEPTS: ReadonlySet<number> = new Set([2, 3]);
/** 聞き方の語（出発・搭乗・チェックイン）。打った側だけで使い、行を探す「同じ物の語」には入れない（「ホテル出発」は便ではない） */
const ASK_ONLY = /^(?:出発|搭乗|チェックイン|departure|boarding)$/;
/** 「〜の前」は、便や宿を聞いていない。まとめて 1 つの普通の語にする */
const BEFORE_PHRASES = /(?:出発|搭乗|チェックイン)前|before (?:departure|boarding)/g;
/**
 * 時・向き・順番の語（次・今日・帰り・next・tomorrow など。13 言語）。行を探す条件には使うが、名指し（地名・便名）には数えない。
 * 比べるのは `stripAccents` を通した後の語
 */
const NOT_A_NAME = new RegExp(`^(?:${[
  /次|次回|今度|今回|今日|明日|昨日|帰り|行き/,
  /next|leaves?|leaving|return|today|tomorrow|yesterday|outbound/,
  /다음|이번|오늘|내일|어제|돌아오|돌아가|귀국|가는|오는/,
  /下次|下一个|下一個|下一班|下一趟|今天|明天|昨天|回程|返程|去程/,
  /ถัดไป|หน้า|วันนี้|พรุ่งนี้|เมื่อวาน|ขากลับ|ขาไป/,
  /proxim[oa]s?|hoy|manana|ayer|vuelta|regreso|ida/,
  /prochaine?s?|aujourd|hui|demain|hier|retour|aller/,
  /nachste[rnsm]?|heute|morgen|gestern|zuruck|startet/,
  /hoje|amanha|ontem|volta/,
  /berikutnya|selanjutnya|hari|besok|kemarin|pulang|pergi|berangkat/,
  /tiep|theo|sau|hom|nay|ngay|mai|qua|ve|di/,
  /prossim[oaie]|oggi|domani|ieri|ritorno|andata/,
].map((r) => r.source).join('|')})$`);
/** 1 字の分野の語 */
const SOLO_WORD = /^[便宿]$/;
/** 「の便」「の宿」は、「の」で切る（「帰りの便」を 1 語にしない） */
const JA_SOLO_AFTER_NO = /の(?=[便宿](?![\u3400-\u9fff\u3005りせ]))/g;
/** ひらがなだけで、つなぎの語の並びにも読める名詞 */
const KEEP_HIRA = /^(?:かに|もも|はも|はと)$/;
/**
 * ドイツ語の表の分野の語は、この長さ以上なら複合語の頭・末尾でも当てる。末尾では当てない語（vergessen）と、
 * 語全体だけで当てる語（flüge は「Ausflüge」「Flügel」に当たる。flug を広げないのと同じ）
 */
const AFFIX_MIN = 5;
const AFFIX_PREFIX_ONLY: ReadonlySet<string> = new Set(['essen']);
const AFFIX_NEVER: ReadonlySet<string> = new Set(['flüge']);

/** 質問の語を探す順（長い言い方を含む種類を先にする） */
const QUESTION_ORDER: readonly QuestionKind[] = ['remaining', 'count', 'time', 'date', 'place', 'amount', 'unchecked', 'checked'];
/** 語の間に空白を置かないか、付く語があるので、質問の語を部分一致で探す言語 */
const UNSPACED: ReadonlySet<AppLanguage> = new Set<AppLanguage>(['ja', 'ko', 'zh-Hans', 'zh-Hant', 'th']);

// ─── 字の種類 ────────────────────────────────────────────────────────────────────

type Script = 'latin' | 'digit' | 'hira' | 'kata' | 'han' | 'thai' | 'hangul' | 'other';

const inRange = (c: number, from: number, to: number) => c >= from && c <= to;
const isMark = (c: number) => inRange(c, 0x0300, 0x036f);

function scriptOf(c: number): Script {
  if (inRange(c, 0x30, 0x39)) return 'digit';
  if (inRange(c, 0x61, 0x7a) || (inRange(c, 0xc0, 0x24f) && c !== 0xd7 && c !== 0xf7) || inRange(c, 0x1e00, 0x1eff) || isMark(c)) return 'latin';
  if (inRange(c, 0x3041, 0x309f)) return 'hira';
  if (inRange(c, 0x30a1, 0x30ff)) return 'kata';
  if (inRange(c, 0x3400, 0x4dbf) || inRange(c, 0x4e00, 0x9fff) || inRange(c, 0xf900, 0xfaff) || c === 0x3005) return 'han';
  if (inRange(c, 0x0e00, 0x0e7f)) return 'thai';
  if (inRange(c, 0xac00, 0xd7a3) || inRange(c, 0x1100, 0x11ff) || inRange(c, 0x3130, 0x318f)) return 'hangul';
  return 'other';
}

/** `word` の一致で、語の続きとみなす字 */
function isWordChar(s: string, i: number): boolean {
  if (i < 0 || i >= s.length) return false;
  const kind = scriptOf(s.charCodeAt(i));
  return kind === 'latin' || kind === 'digit';
}

const isHan = (s: string, i: number) => i >= 0 && i < s.length && scriptOf(s.charCodeAt(i)) === 'han';

const isLatinText = (s: string) => Array.from(s).every((ch) => {
  const k = scriptOf(ch.charCodeAt(0));
  return k === 'latin' || k === 'digit' || ch === ' ';
});

/** ラテン文字のアクセントだけを外す（かなの濁点・ハングル・タイ文字は変えない） */
export function stripAccents(s: string): string {
  // アクセントになり得る字が無ければ、そのまま（記録のメモは件数が多い）
  if (!/[\u00c0-\u036f\u1e00-\u1eff]/.test(s)) return s;
  return s.normalize('NFD').replace(/([a-z])[\u0300-\u036f]+/g, '$1').replace(/\u0111/g, 'd').normalize('NFC');
}

/** アクセントを外して比べてよい長さ。短い語は、外すと別の語になる（où と ou、vé と về） */
const LOOSE_MIN = 3;

// ─── 表の整え（使う時に 1 回） ───────────────────────────────────────────────────

type Compiled = {
  questions: { kind: QuestionKind; re: RegExp }[];
  fillers: ReadonlySet<string>;
  concepts: readonly (readonly string[])[];
};

const compiled = new Map<AppLanguage, Compiled>();

function tableOf(language: AppLanguage): Compiled {
  const cached = compiled.get(language);
  if (cached) return cached;
  const t = TABLES[language];
  const L = /[0-9a-z\u00c0-\u00d6\u00d8-\u00f6\u00f8-\u024f\u0300-\u036f\u1e00-\u1eff]/.source;
  const questions: Compiled['questions'] = [];
  for (const kind of QUESTION_ORDER) {
    const source = t.q[kind];
    if (source === undefined) continue;
    const body = normalizeForSearch(source);
    questions.push({ kind, re: new RegExp(UNSPACED.has(language) ? `()(${body})` : `(^|(?!${L})[\\s\\S])(${body})(?!${L})`, 'g') });
  }
  const result: Compiled = {
    questions,
    fillers: new Set(normalizeForSearch(t.f).split('|')),
    concepts: t.c.map((source) => normalizeForSearch(source).split('|')),
  };
  compiled.set(language, result);
  return result;
}

/** 使う表：画面の言語・英語・字の種類で分かる言語。順は画面の言語が先 */
function activeLanguages(phrase: string, language: AppLanguage): AppLanguage[] {
  const found = new Set<Script>();
  for (let i = 0; i < phrase.length; i++) found.add(scriptOf(phrase.charCodeAt(i)));
  const list: AppLanguage[] = [language, 'en'];
  const kana = found.has('hira') || found.has('kata');
  if (kana) list.push('ja');
  if (found.has('hangul')) list.push('ko');
  if (found.has('thai')) list.push('th');
  if (found.has('han') && !kana) list.push('ja', 'zh-Hans', 'zh-Hant');
  return [...new Set(list)];
}

// ─── 分ける ──────────────────────────────────────────────────────────────────────

/** 記号・空白・絵文字。々（U+3005）は字なので含めない */
const SEPARATORS = /[\u0000-\u001f\s!-/:-@[-`{-~\u00a1-\u00bf\u00d7\u00f7\u2000-\u2bff\u3000-\u3004\u3007-\u303f\u30a0\u30fb\ufe00-\ufe6f\uff00-\uff65]+|[\ud83c-\ud83e][\udc00-\udfff]/g;

/** `text` が `words` の並びだけでできていれば、その並び。できていなければ null（長さに比例する回数で終わる） */
function segment(text: string, words: ReadonlySet<string>): string[] | null {
  const longest = Math.max(0, ...Array.from(words, (w) => w.length));
  const from: (number | undefined)[] = [0];
  for (let end = 1; end <= text.length; end++) {
    for (let start = Math.max(0, end - longest); start < end; start++) {
      if (from[start] !== undefined && words.has(text.slice(start, end))) {
        from[end] = start;
        break;
      }
    }
  }
  if (from[text.length] === undefined) return null;
  const parts: string[] = [];
  for (let end = text.length; end > 0; end = from[end] as number) parts.unshift(text.slice(from[end] as number, end));
  return parts;
}

/** 記号を含まない 1 かたまりを、字の種類の境目で分ける。ひらがなは、つなぎの語の時だけ区切り（送り仮名は漢字に付ける） */
function splitByScript(piece: string, jaFillers: ReadonlySet<string> | null): { text: string; script: Script }[] {
  const runs: { text: string; script: Script }[] = [];
  for (const ch of piece) {
    const c = ch.charCodeAt(0);
    const last = runs[runs.length - 1];
    // ー と結合の印は前の字に付ける
    const script = last && (c === 0x30fc || isMark(c)) ? last.script : scriptOf(c);
    if (last && last.script === script) last.text += ch;
    else runs.push({ text: ch, script });
  }
  const chunks: { text: string; script: Script }[] = [];
  // 直前につないだ字の種類。区切りの直後は null
  let previous: Script | null = null;
  const alnum = (s: Script) => s === 'latin' || s === 'digit';
  for (const run of runs) {
    if (run.script === 'hira' && jaFillers && !KEEP_HIRA.test(run.text) && segment(run.text, jaFillers)) {
      previous = null;
      continue;
    }
    const last = chunks[chunks.length - 1];
    const join = previous !== null && (
      (previous === 'han' && run.script === 'hira')
      || (previous === 'hira' && run.script === 'han')
      || (alnum(previous) && alnum(run.script))
      // 数字だけに漢字を付ける（3日目）。JL031便 は分ける
      || (last.script === 'digit' && run.script === 'han')
    );
    if (join) {
      last.text += run.text;
      // かたまりの種類：漢字を含めば漢字、数字に英字が続けば英字
      if (run.script === 'han' || run.script === 'latin') last.script = run.script;
    } else chunks.push({ ...run });
    previous = run.script;
  }
  return chunks;
}

/** 両端のつなぎの語を外す。残りが 1 字になる時は外さない */
function trimFillers(text: string, fillers: ReadonlySet<string>, leading: boolean): string {
  let rest = text;
  for (;;) {
    if (fillers.has(rest)) return '';
    const cut = Array.from(fillers).find((f) => rest.length - f.length >= 2 && (rest.endsWith(f) || (leading && rest.startsWith(f))));
    if (cut === undefined) return rest;
    rest = rest.endsWith(cut) ? rest.slice(0, -cut.length) : rest.slice(cut.length);
  }
}

/**
 * 漢字・タイ文字：表の語を長い順に抜き出し、残りは捨てる語を外して語にする。
 * 頭の捨てる語は、質問の語か表の語がある時だけ外す（和菓子・有馬温泉の頭を削らない）
 */
function extractWords(text: string, words: readonly string[], fillers: ReadonlySet<string>, asked: boolean): string[] {
  const leading = asked || words.some((w) => text.includes(w));
  const out: string[] = [];
  let rest = '';
  const flush = () => {
    const trimmed = trimFillers(rest, fillers, leading);
    if (trimmed !== '') out.push(trimmed);
    rest = '';
  };
  for (let i = 0; i < text.length;) {
    const hit = words.find((w) => text.startsWith(w, i));
    if (hit === undefined) {
      rest += text[i];
      i++;
    } else {
      flush();
      out.push(hit);
      i += hit.length;
    }
  }
  flush();
  return out;
}

type Piece = { text: string; match: 'word' | 'part' };

/** 表の語で切れない複合語の中の分野の語。元の語も残す */
function withInner(whole: Piece, inner: readonly string[]): Piece[] {
  return [whole, ...inner.filter((w) => w !== whole.text).map((text): Piece => ({ text, match: 'part' }))];
}

function splitChunk(chunk: { text: string; script: Script }, languages: readonly AppLanguage[], asked: boolean): Piece[] {
  const tables = languages.map((l) => ({ language: l, ...tableOf(l) }));
  const words = [...new Set(tables.flatMap((t) => t.concepts.flat()))]
    .filter((w) => w.length >= 2)
    .sort((a, b) => b.length - a.length);
  const fillersOf = (...names: AppLanguage[]) => new Set(tables.filter((t) => names.includes(t.language)).flatMap((t) => [...t.fillers]));
  const part = (text: string): Piece => ({ text, match: 'part' });
  const contained = (text: string, min: number) => words.filter((w) => w.length >= min && text.includes(w));
  switch (chunk.script) {
    case 'han': {
      // 日本語の画面では、中国語の捨てる語（和・有・在 など）を使わない
      const fillers = languages[0] === 'ja' ? fillersOf('ja') : fillersOf('ja', 'zh-Hans', 'zh-Hant');
      return extractWords(chunk.text, words, fillers, asked).map(part);
    }
    case 'thai':
      return extractWords(chunk.text, words, fillersOf('th'), true).map(part);
    case 'kata':
      return segment(chunk.text, new Set(words))?.map(part) ?? withInner(part(chunk.text), contained(chunk.text, 3));
    case 'hangul': {
      const fillers = fillersOf('ko');
      if (fillers.has(chunk.text)) return [];
      // 表の語そのものは、末尾がつなぎの字でも削らない
      const whole = segment(chunk.text, new Set(words)) ?? segment(trimFillers(chunk.text, fillers, false), new Set(words));
      if (whole) return whole.map(part);
      // 이・가 は語の終わりにも多いので、表の語にならない時は末尾から外さない
      const stem = trimFillers(chunk.text, new Set([...fillers].filter((f) => !/^[이가내제]$/.test(f))), false);
      return stem === '' ? [] : withInner(part(stem), contained(stem, 2));
    }
    case 'hira':
      return [part(chunk.text)];
    default: {
      // インドネシア語の所有の語尾（hotelnya・tiketku）は、表の語に付く時だけ外す
      const stem = languages.includes('id') ? chunk.text.replace(/(nya|ku)$/, '') : chunk.text;
      if (stem !== chunk.text && words.includes(stem)) return [{ text: stem, match: 'word' }];
      const word: Piece = { text: chunk.text, match: 'word' };
      // ドイツ語の複合語だけは、表の語で中を切ってよい
      if (!languages.includes('de') || words.includes(chunk.text)) return [word];
      const whole = segment(chunk.text, new Set(words.filter((w) => w.length >= 3)));
      if (whole) return whole.map(part);
      // 頭は 4 字以上、末尾は 5 字以上（Ausflug を flug にしない）
      return withInner(word, words.filter((w) => (w.length >= 4 && chunk.text.startsWith(w)) || (w.length >= 5 && chunk.text.endsWith(w))));
    }
  }
}

/** その語が入る分野の組。複数形の s と、アクセントの有無は同じとみなす */
function conceptsOf(text: string, languages: readonly AppLanguage[]): { groups: number[]; words: string[] } {
  const forms = text.length >= 4 && text.endsWith('s') ? [text, text.slice(0, -1)] : [text];
  const same = (w: string) => forms.some((f) => f === w || (w.length >= LOOSE_MIN && stripAccents(f) === stripAccents(w)));
  const groups: number[] = [];
  const words = new Set<string>();
  const concepts = languages.map((l) => tableOf(l).concepts);
  for (let i = 0; i < CONCEPT_KINDS.length; i++) {
    const group = concepts.flatMap((c) => c[i] ?? []);
    if (!group.some(same)) continue;
    groups.push(i);
    for (const w of group) words.add(w);
  }
  return { groups, words: [...words] };
}

/** 分野の語の当て方：1 字の語は `solo`、ドイツ語の表の長い語は `affix`（`german` は、ドイツ語の表を使う時だけその語の一覧） */
function matchOf(text: string, match: TermMatcher['match'], german: ReadonlySet<string>): TermMatcher['match'] {
  if (SOLO_WORD.test(text)) return 'solo';
  return match === 'word' && text.length >= AFFIX_MIN && german.has(text) && !AFFIX_NEVER.has(text) ? 'affix' : match;
}

const matcher = (text: string, match: TermMatcher['match']): TermMatcher => ({ text, match, loose: text.length >= LOOSE_MIN });

/**
 * 1 つの言語の質問の語を外して空白にする。長い言い方を先に採る（`bao giờ` を `giờ` で割らない）。
 * アクセントなしで打っても当たる。打った所にアクセントがある時は、打ったとおりの語だけ（`giỏ` を `giờ` にしない）
 */
function cutQuestions(text: string, questions: Compiled['questions'], found: AskedQuestion[]): string {
  const plain = stripAccents(text);
  // 長さが変わると位置がずれるので、その時は打ったままの文だけで探す
  const usable = plain.length === text.length;
  const hits: { start: number; end: number; kind: QuestionKind }[] = [];
  const scan = (subject: string, re: RegExp, kind: QuestionKind, min: number) => {
    for (const m of subject.matchAll(re)) {
      const start = m.index + m[1].length;
      const end = start + m[2].length;
      // アクセントを外した側は 3 字以上で、打った所にアクセントが無い時だけ
      if (min > 0 && (end - start < min || text.slice(start, end) !== plain.slice(start, end))) continue;
      hits.push({ start, end, kind });
    }
  };
  for (const { kind, re } of questions) {
    scan(text, re, kind, 0);
    if (usable) scan(plain, new RegExp(stripAccents(re.source), 'g'), kind, LOOSE_MIN);
  }
  const taken: typeof hits = [];
  for (const hit of hits.sort((a, b) => (b.end - b.start) - (a.end - a.start))) {
    if (!taken.some((t) => hit.start < t.end && t.start < hit.end)) taken.push(hit);
  }
  let out = text;
  for (const { start, end, kind } of taken.sort((a, b) => b.start - a.start)) {
    found.unshift({ kind, word: text.slice(start, end) });
    out = `${out.slice(0, start)} ${out.slice(end)}`;
  }
  return out;
}

/** 貼り付けた URL らしい入力（`searchNeedle` の後）。語に分けない。パスの無いドメイン名は、入力の全部がそれだけの時（`hotel st.moritz` は分ける） */
const URL_LIKE = /:\/\/|(^|\s)www\.|(^|\s)[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}\/|^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}([?#:]\S*)?$/;

/** 入力を分ける。`language` は画面の言語 */
export function parseSearchTerms(query: unknown, language: AppLanguage): ParsedSearch {
  const phrase = searchNeedle(query);
  if (phrase === '' || phrase.length > SEARCH_SPLIT_MAX_LENGTH || URL_LIKE.test(phrase)) return { phrase, questions: [], terms: [], eventKinds: [], wideKinds: [] };
  const languages = activeLanguages(phrase, isAppLanguage(language) ? language : 'en');

  // 質問の語を外す。外した所は区切りになる
  const questions: AskedQuestion[] = [];
  // フランス語・イタリア語の省略形（l'・d'・j'）は語にしない
  let text = phrase.replace(/(^|\s)[ldj]['\u2019]/g, '$1');
  if (languages.includes('ja')) text = text.replace(JA_SOLO_AFTER_NO, ' ');
  for (const l of languages) {
    const found: AskedQuestion[] = [];
    text = cutQuestions(text, tableOf(l).questions, found);
    questions.push(...found);
  }

  // 分かち書きの言語の捨てる語
  const spacedFillers = new Set(languages.filter((l) => !UNSPACED.has(l)).flatMap((l) => [...tableOf(l).fillers]));
  // 空白を含む表の語（khách sạn・boarding pass）は 1 つの語のまま扱う
  const multiWords = [...new Set(languages.flatMap((l) => tableOf(l).concepts.flat()))]
    .filter((w) => w.includes(' '))
    .sort((a, b) => b.length - a.length);

  const pieces: Piece[] = [];
  let spaced = ` ${text.replace(SEPARATORS, ' ').trim()} `;
  const kept: string[] = [];
  for (const w of multiWords) {
    // 表の語なので、アクセントなしで打っても当たる
    for (;;) {
      const plain = stripAccents(spaced);
      const exact = spaced.indexOf(` ${w} `);
      const at = exact !== -1 || plain.length !== spaced.length ? exact : plain.indexOf(` ${stripAccents(w)} `);
      if (at === -1) break;
      const typed = spaced.slice(at + 1, at + 1 + w.length);
      spaced = `${spaced.slice(0, at)} \u0001${kept.length} ${spaced.slice(at + 2 + w.length)}`;
      kept.push(typed);
    }
  }
  spaced = spaced.replace(BEFORE_PHRASES, (w) => ` \u0001${kept.push(w) - 1} `);
  const jaFillers = languages.includes('ja') ? tableOf('ja').fillers : null;
  for (const token of spaced.split(' ')) {
    if (token === '') continue;
    if (token.startsWith('\u0001')) {
      pieces.push({ text: kept[Number(token.slice(1))], match: 'word' });
      continue;
    }
    if (spacedFillers.has(token)) continue;
    for (const chunk of splitByScript(token, jaFillers)) pieces.push(...splitChunk(chunk, languages, questions.length > 0));
  }

  const unique = [...new Map(pieces.map((p) => [p.text, p])).values()].map((p) => ({ ...p, ...conceptsOf(p.text, languages) }));
  // 上限を超える時は分野の語を先に残す。並びは打った順
  const kept4 = new Set([...unique.filter((p) => p.groups.length > 0), ...unique.filter((p) => p.groups.length === 0)].slice(0, SEARCH_TERMS_MAX));
  const chosen = unique.filter((p) => kept4.has(p));
  const german = new Set(languages.includes('de') ? tableOf('de').concepts.flat() : []);
  const terms = chosen.map((p): SearchTerm => {
    const domain = p.groups.length > 0;
    return {
      text: p.text,
      match: domain ? matchOf(p.text, p.match, german) : p.match,
      loose: domain && p.text.length >= LOOSE_MIN,
      domain,
      synonyms: p.words.filter((w) => w !== p.text && !ASK_ONLY.test(w)).map((w) => matcher(w, matchOf(w, isLatinText(w) ? 'word' : 'part', german))),
    };
  });
  const groups = chosen.flatMap((p) => p.groups);
  const strong = groups.filter((i) => !WEAK_CONCEPTS.has(i));
  const onlyMove = strong.length > 0 && strong.every((i) => CONCEPT_KINDS[i].length > 0 && CONCEPT_KINDS[i].every((k) => k === 'transport'));
  // チケットは、ほかの分野の語があればいつも外す（相手が予約だけの時は残す）
  const used = onlyMove ? strong : strong.length > 0 ? groups.filter((i) => i !== 3) : groups;
  const kindsOf = (list: readonly number[]) => [...new Set(list.flatMap((i) => CONCEPT_KINDS[i]))];
  return { phrase, questions, terms, eventKinds: kindsOf(used), wideKinds: kindsOf(used.filter((i) => WIDE_CONCEPTS.has(i))) };
}

/** 名指し（地名・便名）に数える語：分野の語でも、時・向き・順番の語でもない物 */
export const isNameTerm = (term: SearchTerm): boolean => !term.domain && !NOT_A_NAME.test(stripAccents(term.text));

// ─── 行との照らし合わせ ──────────────────────────────────────────────────────────

/** `subject` の中の `text` の位置（無ければ -1）。`word` は語の境目を見る（3 字以上の語は末尾の s を許す） */
function indexIn(subject: string, text: string, match: TermMatcher['match']): number {
  if (match === 'part') return subject.indexOf(text);
  for (let at = subject.indexOf(text); at !== -1; at = subject.indexOf(text, at + 1)) {
    const end = at + text.length;
    if (match === 'solo') {
      // 「お便り」「便せん」は別の語
      if (!isHan(subject, at - 1) && !isHan(subject, end) && !(/^便$/.test(text) && /^[りせ]/.test(subject.slice(end)))) return at;
      continue;
    }
    const starts = !isWordChar(subject, at - 1);
    const ends = !isWordChar(subject, end) || (text.length >= 3 && subject[end] === 's' && !isWordChar(subject, end + 1));
    if (starts && ends) return at;
    if (match === 'affix' && (starts || (ends && !AFFIX_PREFIX_ONLY.has(text)))) return at;
  }
  return -1;
}

const contains = (subject: string, text: string, match: TermMatcher['match']) => indexIn(subject, text, match) !== -1;

/**
 * `field`（`normalizeForSearch` を通した後の文字）の中で、分けた語が最初に当たる位置（抜粋用）。分けた語がどれも無い時だけ、同じ物の語で探す。
 * 比べ方は `matchSearchFields` と同じ（語の境目・アクセント）。無ければ null
 */
export function findTermSpan(field: string, parsed: ParsedSearch): { at: number; length: number; fold?: SearchFold } | null {
  let plain: string | undefined;
  for (const matchers of [parsed.terms, parsed.terms.flatMap((t) => t.synonyms)]) {
    let best: { at: number; length: number } | null = null;
    for (const m of matchers) {
      const text = m.loose ? stripAccents(m.text) : m.text;
      const at = indexIn(m.loose ? (plain ??= stripAccents(field)) : field, text, m.match);
      if (at !== -1 && (best === null || at < best.at)) best = { at, length: text.length };
    }
    if (best !== null) return best;
  }
  // 元の比べ方で当たらない時だけ、畳んで探す（位置は `fold(field)` の中の位置）
  for (const matchers of [parsed.terms, parsed.terms.flatMap((t) => t.synonyms)]) {
    let best: { at: number; length: number; fold: SearchFold } | null = null;
    for (const m of matchers) {
      if (m.text.length < LOOSE_MIN) continue;
      for (const [fold, text] of foldTries(m.text)) {
        const at = indexIn(fold(field), text, m.match);
        if (at !== -1 && (best === null || at < best.at)) best = { at, length: text.length, fold };
      }
    }
    if (best !== null) return best;
  }
  return null;
}

/** `field` は `normalizeForSearch` を通した後の文字 */
export function fieldHasTerm(field: string, term: TermMatcher, fold = true): boolean {
  if (term.loose ? contains(stripAccents(field), stripAccents(term.text), term.match) : contains(field, term.text, term.match)) return true;
  return fold && hasFolded(field, term);
}

/** 畳めば欄に語があるか。短い語は畳まない（`LOOSE_MIN` と同じ理由：別の語になる） */
function hasFolded(field: string, term: TermMatcher): boolean {
  return term.text.length >= LOOSE_MIN && !foldChangesNothing(term.text, field) && foldTries(term.text).some(([fold, text]) => contains(fold(field), text, term.match));
}

/**
 * 1 行の欄（生の文字）が当たる段。当たらなければ null。段の順は `MATCH_TIERS`。
 * `eventKind` は予定の行の時だけ渡す（`kind` の段に使う）
 */
export function matchSearchFields(
  fields: readonly (string | null | undefined)[], parsed: ParsedSearch, eventKind?: EventKind,
  /** false：アクセント・`ß` を畳む比べ方（H-X82 ④）を使わない。呼び手は「畳んで当たるだけの行」を後ろへ回すのに使う */
  fold = true,
): MatchTier | null {
  if (parsed.phrase === '') return null;
  const texts = fields.filter((f): f is string => typeof f === 'string').map(normalizeForSearch);
  if (texts.some((t) => t.includes(parsed.phrase))) return 'phrase';
  if (fold && foldTries(parsed.phrase).some(([f, phrase]) => texts.some((t) => !foldChangesNothing(parsed.phrase, t) && f(t).includes(phrase)))) return 'phrase';
  // アクセントを外した欄は、要る時に 1 回だけ作る（記録のメモは件数が多い）
  let plain: string[] | undefined;
  const has = (m: TermMatcher) => {
    if (fold && texts.some((t) => hasFolded(t, m))) return true;
    if (!m.loose) return texts.some((t) => contains(t, m.text, m.match));
    plain ??= texts.map(stripAccents);
    const text = stripAccents(m.text);
    return plain.some((t) => contains(t, text, m.match));
  };
  if (parsed.terms.length > 0 && parsed.terms.every(has)) return 'terms';
  const domain = parsed.terms.filter((t) => t.domain);
  if (domain.length > 0) {
    if (domain.every(has)) return 'domain';
    if (domain.every((term) => has(term) || term.synonyms.some(has))) return 'synonym';
  }
  return eventKind !== undefined && parsed.eventKinds.includes(eventKind) ? 'kind' : null;
}
