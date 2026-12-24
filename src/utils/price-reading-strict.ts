/**
 * GX-19 単位 2 の通貨だけに掛ける「確かにしてよい条件」（設計 §13-2〜§13-5）。
 * 単位 1 の判定（`price-reading-spec.ts` の `mayBeConfident`）を通った額に、もう 1 枚掛ける。
 * この表に無い通貨には何もしない。後読みの正規表現は使わない（Hermes）。
 * import するのは `price-reading-spec.ts`（額の判定）と `price-unit-note.ts`（画面の証拠）だけ
 */

export type Strict = {
  /** その通貨だけを指す印（小文字で照合する） */
  explicit: RegExp;
  /** ほかの通貨と分け合う印。よその通貨の証拠が無い時だけ確か */
  shared?: RegExp;
  /** いつも確かでない前の印（書いてあったままの大文字小文字で照合する） */
  weak: RegExp;
  /** 弱い印の 1 桁の数は候補にも出さない */
  weakNeedsTwoDigits: boolean;
  /** 記号として扱う印（向きの判定に使わない・§2-D のコードに数えない） */
  symbol: RegExp;
  /** 確かにしてよい数の形 */
  token: RegExp;
  /** 倍の語。前の数は候補にも出さない */
  scale: RegExp;
  /** 小さい単位。これが続く数と、同じ行の後ろに「数＋小さい単位」が在る数は、候補にも出さない */
  minor: RegExp;
  /** 単位の見出し */
  note: RegExp;
  /** 数の後ろ（直後・直後の括弧の中）の倍の語。候補は残し、確かにしないだけに使う */
  scaleNear: RegExp;
  /** 倍の語で始まる行。画面の見出しと同じに扱う */
  scaleLine: RegExp;
  /** 右から左の値札：額の左に在れば確かにしないだけの倍の語 */
  scaleLeft?: RegExp;
  /** 倍の語で始まる行の頭（後ろの形は `brokenScaleLine` が見る） */
  scaleHead: RegExp;

  /** 画面のどこかに在れば、分け合う印の額を確かにしない */
  rival: readonly RegExp[];
  /** 同じ行に在れば、分け合う印の額を確かにしない */
  rivalLine?: RegExp;
  /** この印の整数は、直前が番号の見出しの語なら 3 桁まで、同じ行に部屋の語が在れば 2 桁まで確かにしない */
  numbered?: { mark: RegExp; before: RegExp; line: RegExp };
  /** コードだけが頼りの 1 桁の整数と小数 1 桁を確かにしない */
  codeNeedsTwoDecimals: boolean;
  /** 大きさの 1 文字（`M RM10`）：後ろに自分の印と数が続く */
  sizeNext: RegExp;
  /** 分け合う印の額を確かにしない：額の直前（前の印より前）の文・数と後ろの印の次の文 */
  rivalBefore?: RegExp;
  rivalAfter?: RegExp;
  /** 区切りの無い整数部の桁数（候補に出す上限。無ければ単位 1 と同じ） */
  plainDigits?: number;
  /** 2 桁ずつの区切り（`1,25,000`）。コンマを外して 1 つの数として読む */
  lakhGroups?: RegExp;
  /** この形のまとまりは候補にも出さない */
  noValue?: RegExp;
  /** 数の後ろの飾り。読み飛ばしてから右側を見る */
  trailer?: RegExp;
  /** 数に接した横線（飾りの `/` が数字になった形かもしれない） */
  dashTouching?: RegExp;
  /** 「書いてあったままの前の印＋空白＋数」が規格の名 */
  standard?: RegExp;
  /** 印と数の並びで向きを決める（右から左の値札）。組 1＝語か記号・組 2＝数。`mark` は組 1 のうち印 */
  oneWay?: { token: RegExp; mark: RegExp };
  /** 右から左の値札：額の左に在る倍の語（`scale` と同じ語の表から作る） */
  scaleBefore?: RegExp;
  /** 後ろの印に接していれば、足し算の形（`12块8`・`3元半`）：前の数は候補にも出さない */
  minorTouching?: RegExp;
  /** 数の後ろに来てよい物（共通の形のほか） */
  follows: readonly RegExp[];
  /** 印の付いた数の後ろの飾り（値札だけの行・品名の掃除で消す。$1 は残す） */
  decoration: RegExp;
};

const HS = String.raw`[^\S\r\n]`;
/**
 * 倍の語の 2 つの形。`near` は数の直後だけで足す語（`Bil` は番号の列の見出しでもあるので、行や括弧の中では見ない）。
 * 同じ行は、飾り（`*` `+` `~`）と始め括弧を飛ばして見る。行だけの形は、倍の語で始まり、後ろが飾り・決まった語・自分の印・小さい単位だけで終わる行（`per …`・`/…` はその後ろを問わない）
 */
const scales = ({ words, near, marks, minor }: { words: string; near?: string; marks: string; minor: string }): Pick<Strict, 'scaleNear' | 'scaleLine' | 'scaleHead'> => {
  const open = /[*+~(\[\uff08\u3010.|\uff5c]/.source;
  const filler = /[\s*+~.\u00b7()\[\]\uff08\uff09\u3010\u3011]|\/-|\u8d77/.source;
  const tail = `(?:${filler}|(?:\\d{1,2}\\s*)?(?:${minor})(?![A-Za-z])|(?:\\/|per(?![A-Za-z]))[^]*|(?:onwards|only|up|${marks})(?![A-Za-z]))*`;
  return {
    scaleNear: new RegExp(`^${HS}*(?:(?:${open}${HS}*)*(?:${words})${near ? `|${near}` : ''})(?![A-Za-z])`, 'i'),
    scaleLine: new RegExp(`^(?:${open}|\\s)*(?:${words})(?![A-Za-z])${tail}$`, 'i'),
    scaleHead: new RegExp(`^(?:${open}|\\s)*(?:${words}|k(?=[\\s*+~.)]*$))(?![A-Za-z])`, 'i'),
  };
};
/**
 * 数の行の次の行が、倍の語の後ろに短い語の続く形か（`juta sahaja`・`Million (nett)`・`K`）。語は並べず形で見る：
 * 数字が無く 20 字まで・続く語は 1 つで小文字（倍の語が全部大文字なら大文字も）・括弧書き。`Thousand Island` は品名
 */
const AFTER_LOWER = /^(?:[\s*+~.\u00b7!:,\/-]|[(\uff08\[][^\d()\uff08\uff09\[\]]{0,12}[)\uff09\]])*(?:[a-z]+(?![A-Za-z]))?(?:[\s*+~.\u00b7!:,\/-]|[(\uff08\[][^\d()\uff08\uff09\[\]]{0,12}[)\uff09\]])*$/;
const AFTER_UPPER = new RegExp(AFTER_LOWER.source.replace('[a-z]+', '(?:[a-z]+|[A-Z]+)'));
export function brokenScaleLine(s: Strict, previous: string, line: string): boolean {
  if (!/\d[^\S\r\n]*$/.test(previous)) return false;
  const head = s.scaleHead.exec(line);
  if (head === null) return false;
  const rest = line.slice(head[0].length);
  return rest.length <= 20 && !/\d/.test(rest) && (head[0] === head[0].toUpperCase() ? AFTER_UPPER : AFTER_LOWER).test(rest);
}

/**
 * 行が分かれた小数の「下の行」：区切り＋数字で始まる行（`.50`・`,75 each`）・2 桁だけの括弧（`(90)`）・
 * 2 桁の数の後ろが、値段の後ろに付く語・`/`＋1〜6 字の単位（数字が付く時は決まった単位だけ。`24/7` は数えない）・`*` などだけの行（`90/pkt`・`95 only`・`95¢`。`90 kg` は量なので数えない）
 */
// 繰り返しの中の分け方は 1 つにする（`ל` で始まる単位は語の終わりまで）。行末まで何でもよい所は `[^]*`（`.` は U+2028 で止まり、外の繰り返しと組むと時間が倍々になる）
const CENTS_LINE = /^\s*(?:[.,\u00b7]\s*\d|\(\s*\d{2}\s*\)\s*$|\d{2}\s*(?:(?:\/\s*(?:(?:bungkus|[A-Za-z\u0590-\u05ff\u4e00-\u9fff]{1,6})(?![A-Za-z\u0590-\u05ff\u4e00-\u9fff])|\d{1,4}\s*(?:kg|g|kilo|pax|head|pcs?|pack|unit|bungkus|biji|keping|\u65a4)(?![A-Za-z])|-)|\u00a2|\*|\+\+|\u05d0\u05d2['\u05f3]?|\u05dc[\u05d0-\u05ea]{0,2}["\u05f4']?[\u05d0-\u05ea](?![\u05d0-\u05ea])|(?:per(?:\s+(?:kg|g|kilo|pax|head|pcs?|pack|unit))?|up|onwards|each|ea|only|nett?|sen|sahaja|shj|seorang|se(?:unit|kilo|keping|biji|bungkus)|lang|lamang|kada)(?![A-Za-z]))\s*)*$)/i;
/** 千の位にコンマを書き、小数も普通に書く通貨：区切りの無い 4 桁以上の整数は、小数点が落ちた読みと区別できない */
const SHORT_OR_GROUPED = /^(?:[1-9]\d{0,2}|(?:0|[1-9]\d{0,4})\.\d{1,2}|[1-9]\d{0,2}(?:,\d{3})+(?:\.\d{2})?)$/;
/** 共通：行の終わり・括弧・句読点・`/`＋単位・空白か行の終わりが続く横線 */
const END = /^[^\S\r\n]*(?:$|[()\[\]{}\uff08\uff09\u3010\u3011\u300d\u300f!\uff01?\uff1f,\uff0c\u3001\u3002;\uff1b:\uff1a|\u00b7\u2022*\uff0a+\uff0b=.~]|\/[^\S\r\n]*(?:$|[-\u2013\u2014=]|\d{0,4}[^\S\r\n]*[A-Za-z\u4e00-\u9fff])|[-\u2013\u2014](?=[^\S\r\n]|$))/;
const COMMON_WORDS = /^[^\S\r\n]*(?:each|ea|only|nett?|per|up|off|plus|kg|g|pc|pcs|lb)(?![A-Za-z])/i;

/** `extra`＝飾りを消す時だけ見る前の印（弱い印）。`tail`＝その通貨だけの飾り */
type Own = { before: string; behind: string; words: string; extra?: string; tail?: string };

/** 自分の印と通貨の語から、通貨ごとの正規表現を 1 回だけ作る */
const own = ({ before, behind, words, extra, tail }: Own): Pick<Strict, 'sizeNext' | 'follows' | 'decoration'> => ({
  sizeNext: new RegExp(`^${HS}+[a-z]${HS}*[:\\uff1a\\-\\u2013\\u2014]?${HS}*(?:${before})${HS}?\\d`, 'i'),
  follows: [
    new RegExp(`^${HS}*(?:${words})(?![A-Za-z])`, 'i'),
    // 語（数字を含まない 24 字まで）＋自分の印の付いた次の額。範囲の後ろの側（`₱85 - ₱120`）もここ
    new RegExp(`^${HS}*(?:[/|\\u30fb\\u00b7,\\uff0c\\u3001]${HS}*)?(?:[^\\d\\r\\n]{0,24}[^A-Za-z\\d\\r\\n])?(?:${before})${HS}?\\d`, 'i'),
    new RegExp(`^${HS}*(?:[/|\\u30fb\\u00b7,\\uff0c\\u3001]${HS}*)?[^\\d\\r\\n]{0,24}\\d[\\d.,]*${HS}?(?:${behind})(?![A-Za-z])`, 'i'),
  ],
  decoration: new RegExp(
    `((?:(?:^|[^A-Za-z])(?:${extra ? `${before}|${extra}` : before})${HS}?\\d[\\d.,]*|\\d[\\d.,]*${HS}?(?:${behind})))${HS}?(?:only(?![A-Za-z])|\\+\\+|\\/[-=](?!\\d)|\\/${HS}?\\d{0,4}${HS}?(?:kg|g|kilo|pax|head|pcs?|pack|unit)(?![A-Za-z])${tail ? `|${tail}` : ''})`, 'gi',
  ),
});

/** ILS の通貨の語：`ש"ח`（`״`・引用符が落ちた形も） */
const SHEKEL = String.raw`\u05e9["\u05f4]?\u05d7`;
const ILS_OWN = own({ before: `\\u20aa|ILS|NIS|${SHEKEL}`, behind: `\\u20aa|ILS|NIS|${SHEKEL}`, words: '(?!)' });

// 漢字は番号で書く。`起`・`整`・`每`・`套餐`・`钱`・`人民币`・`一`＋数える語・3 字までの語＋`价`
const CNY_WORDS = /\u8d77|\u6574|\u6bcf|\u5957\u9910|\u94b1|\u4eba\u6c11\u5e01|\u4e00[\u4efd\u4f4d\u4e2a\u53ea\u676f\u7897\u65a4\u76d2\u4ef6\u5f20\u74f6\u4e32\u5957\u4eba\u6b21\u5929\u665a\u95f4]|[\u4e00-\u9fff]{0,3}[\u4ef7\u50f9]/.source;
/** 人民元でないほかの通貨のコード（大文字だけ。`TRY` は英語の語なので数に接する時だけ） */
const NOT_CNY_CODES = /(?:^|[^A-Za-z])(?:(?:AED|ARS|AUD|BND|BRL|CAD|CHF|CLP|COP|CUP|CZK|DKK|DOP|EGP|EUR|FJD|GBP|HKD|HUF|IDR|ILS|INR|JPY|KHR|KRW|LAK|LKR|MOP|MUR|MVR|MXN|MYR|NOK|NPR|NTD|NZD|PHP|PKR|PLN|RUB|SAR|SCR|SEK|SGD|THB|TWD|USD|UYU|VND|ZAR)(?![A-Za-z])|TRY(?=[^\S\r\n]?\d))|\d[^\S\r\n]?TRY(?![A-Za-z])/;

/** 「漢字＋币」と、数の隣の「漢字 1〜4 字＋元・圆」＝通貨の名前（数える語・数の字・料理の名の字が混ざる物は除く） */
const CNY_OTHER_COIN = /(?![\u6c11\u786c\u91d1\u7eb8\u7d19\u620f\u6232])[\u4e00-\u9fff][\u5e01\u5e63]/;
const NOT_NAME = /[\u4e00\u4e8c\u4e09\u56db\u4e94\u516d\u4e03\u516b\u4e5d\u5341\u767e\u5343\u4e07\u842c\u4ebf\u5104\u4e24\u5169\u96f6\u591a\u4f59\u9918\u51e0\u5e7e\u6bcf\u4e2a\u500b\u53ea\u4efd\u7897\u676f\u76d2\u4ef6\u5f20\u5f35\u74f6\u4e32\u5957\u4eba\u6c11\u6b21\u5929\u5757\u584a\u5355\u55ae\u516c\u72b6\u6c64\u6e6f\u6842\u56e2\u5718\u4e38]/.source;
const NAME = `(?:(?!${NOT_NAME})[\\u4e00-\\u9fff]){1,4}[\\u5143\\u5706\\u5713]`;
const CNY_OTHER_YUAN = new RegExp(`\\d[^\\S\\r\\n]*${NAME}|${NAME}[^\\S\\r\\n]*[:\\uff1a]?[^\\S\\r\\n]*\\d`);

/** 英語とフィリピン語・マレー語の「千・百万」の語（どの通貨の値札にも英語で添えてある事が在る） */
const ENGLISH_SCALE = /thousands?|millions?|billions?|trillions?|bilions?|trilion|mil|milyon(?:g|es)?|bilyon(?:g|es)?/.source;
/**
 * ILS の倍の語は語幹で見る（確かにしないだけに使う）：`אלפ`／`אלף`・`מילי`・`מליו`・`מלש"ח`・`אש"ח`。`ב`・`ל`・`כ` が前に付いてもよい
 */
const SHEKEL_STEM = /[\u05d1\u05dc\u05db]?(?:\u05d0\u05dc[\u05e3\u05e4][\u05d0-\u05ea]{0,2}|(?:\u05de\u05d9\u05dc\u05d9|\u05de\u05dc\u05d9\u05d5)[\u05d0-\u05ea]{0,5}|(?:\u05de\u05dc\u05e9|\u05d0\u05e9)["'\u05f4\u201d]{0,2}\u05d7)(?![\u05d0-\u05ea])/.source;
// 倍の語：`אלף`・`אלפים`・`אלפי`・`מיליון`・`מיליארד`
const SHEKEL_SCALE = /\u05d0\u05dc\u05e3|\u05d0\u05dc\u05e4\u05d9\u05dd|\u05d0\u05dc\u05e4\u05d9|\u05de\u05d9\u05dc\u05d9\u05d5\u05df|\u05de\u05d9\u05dc\u05d9\u05d0\u05e8\u05d3/.source;

export const STRICT: Readonly<Record<string, Strict>> = {
  CNY: {
    explicit: /^(?:cn\u00a5|rmb|cny|\u4eba\u6c11\u5e01|\u5757\u94b1)$/,
    // `¥`・`￥`・`元` は円・香港ドルほかと分け合う。`块` はどちらでもないので確かにならない
    shared: /^(?:\u00a5|\uffe5|\u5143)$/,
    weak: /(?!)/,
    weakNeedsTwoDigits: false,
    symbol: /^(?:cn\u00a5|\u00a5|\uffe5|\u5143|\u5757\u94b1?|\u4eba\u6c11\u5e01)$/,
    token: /^(?:(?:0|[1-9]\d{0,4})(?:\.\d{1,2})?|[1-9]\d{0,2}(?:,\d{3})+(?:\.\d{2})?)$/,
    // `十` `百` `千` `万` `亿` と `多`＋これら・`w`（万の略）
    scale: /^[^\S\r\n]*(?:[wW](?![A-Za-z])|\u591a?[\u5341\u767e\u5343\u4e07\u842c\u4ebf\u5104])/,
    // `角` `毛` `分`（`分钟` は時間）
    minor: /(?:^|\d)[^\S\r\n]*(?:[\u89d2\u6bdb]|\u5206(?![\u949f\u9418]))/,
    minorTouching: /^[\d\u534a]/,
    ...scales({
      words: `${/\u591a?[\u5341\u767e\u5343\u4e07\u842c\u4ebf\u5104]\u5143?/.source}|${ENGLISH_SCALE}`,
      marks: /[\u00a5\uffe5\u5143]|RMB|CNY|\u4eba\u6c11\u5e01|\u5757\u94b1?/.source,
      minor: /[\u89d2\u6bdb\u5206]/.source,
    }),
    // `单位：万元`・`（千元）`
    note: /(?:\u5355|\u55ae)\u4f4d[^\S\r\n]*[:\uff1a]?[^\S\r\n]*[\u767e\u5343\u4e07\u842c\u4ebf\u5104]|[\uff08(][^\S\r\n]*[\u767e\u5343\u4e07\u842c\u4ebf\u5104]\u5143[^\S\r\n]*[)\uff09]|(?:^|[^\d\s\uff08(])[^\S\r\n]*(?:[\uff08(][^\S\r\n]*(?:\u4eba\u6c11\u5e01)?[\u767e\u5343\u4e07\u842c\u4ebf\u5104]\u5143?[^\S\r\n]*[)\uff09]|[\/\uff0f][^\S\r\n]*[\u4e07\u842c\u4ebf\u5104]\u5143)/,
    rival: [
      NOT_CNY_CODES,
      // 「漢字＋币」は、人民币と硬貨などのほかは通貨の名前
      CNY_OTHER_COIN,
      // 数の隣の「漢字 1〜4 字＋元・圆」（数える語・数の字・料理の名の字は除く）
      CNY_OTHER_YUAN,
      // 英字の付いた `¥`（`JP¥`・`HK¥`）
      /(?:^|[^A-Za-z])(?!CN)[A-Z]{2}[\u00a5\uffe5]/,
      // ほかの通貨の記号と `円`
      /[$\uff04\u20ac\u00a3\u20a9\uffe6\u0e3f\u20ab\u20b1\u20b9\u20ba\u20aa\u5186\uc6d0]|\u0e1a\u0e32\u0e17/,
      // `X币`・`X元`・`X镑` の名前（`人民币` は入らない）と、ほかの呼び名
      /[\u6e2f\u53f0\u81fa\u8461\u97e9\u97d3\u7f8e\u65e5\u6b27\u6b50\u6fb3\u52a0\u65b0\u6cf0\u82f1][\u5e01\u5e63\u5143\u5706\u5713\u9551\u938a\u94e2\u9296\u91d1]|\u6fb3[\u95e8\u9580][\u5143\u5e01\u5e63]|\u65b0\u52a0\u5761\u5143|[\u9a6c\u99ac][\u5e01\u5e63]|\u6e2f[\u7eb8\u7d19]|\u4ee4\u5409|[\u5362\u76e7][\u5e03\u6bd4]|\u8d8a\u5357\u76fe|\u5370\u5c3c\u76fe|\u6cd5\u90ce|\u91cc\u62c9|\u514b\u6717|\u6bd4\u7d22/,
      // 日本の値札：`税込`・`税抜`・`価`・かな（`の` を除く）
      /\u7a0e[\u8fbc\u629c\u5225]|[+\uff0b][^\S\r\n]*\u7a0e|\u6d88\u8cbb\u7a0e|\u672c\u4f53|\u4fa1|[\u3041-\u306d\u306f-\u3093\u30a1-\u30fa]/,
    ],
    // 別の数に付いた `RMB`・`CNY`・`人民币`（`¥1,600 (RMB 80)` の `¥` は円）
    rivalLine: /(?:RMB|CNY|\u4eba\u6c11\u5e01)[^\S\r\n]?\d|\d[^\S\r\n]?(?:RMB|CNY)(?![A-Za-z])/,
    // 額の直前の `香港`・`台湾`・`澳门`・`日本`（`价`・コロンを挟んでよい）。`香港奶茶` は品名
    rivalBefore: /(?:\u9999\u6e2f|\u53f0[\u6e7e\u7063]|\u81fa\u7063|\u6fb3[\u95e8\u9580]|\u65e5\u672c)(?:[\u96f6\u552e\u5b9a]{0,2}[\u4ef7\u50f9])?[\s:\uff1a=]*$/,
    // 直後の `（X币）`
    rivalAfter: /^[^\S\r\n]*[\uff08(][^\S\r\n]*(?!\u4eba\u6c11)[\u4e00-\u9fff]{1,3}[\u5e01\u5e63]/,
    codeNeedsTwoDecimals: false,
    ...own({
      before: 'CN\\u00a5|\\u00a5|\\uffe5|RMB|CNY|\\u4eba\\u6c11\\u5e01',
      behind: '\\u5143|\\u5757\\u94b1|\\u5757|RMB|CNY',
      words: CNY_WORDS,
      // 飾り：`起`（`起步` は別の語）と `/斤`
      tail: `\\u8d77(?!\\u6b65)|\\/\\u65a4`,
    }),
  },
  MYR: {
    explicit: /^(?:rm|myr|ringgit)$/,
    // `Rm` は部屋の略
    weak: /^Rm$/,
    weakNeedsTwoDigits: false,
    symbol: /^(?:rm|ringgit)$/,
    token: SHORT_OR_GROUPED,
    scale: /^[^\S\r\n]*(?:juta|jt|ribu|rb|ratus|puluh|bilion|trilion|mil|m(?=[^\S\r\n]*(?:$|[^\sA-Za-z])))(?![A-Za-z])/i,
    minor: /(?:^|\d)[^\S\r\n]*sen(?![A-Za-z])/i,
    ...scales({ words: `juta(?:an)?|jt|ribu(?:an)?|rb|ratus|puluh|mn|${ENGLISH_SCALE}`, near: 'bil', marks: 'RM|MYR|ringgit', minor: 'sen' }),
    note: /RM[^\S\r\n]*\(?[^\S\r\n]*['\u2019\u2018][^\S\r\n]?000|RM[^\S\r\n]*(?:juta|ribu|million|billion|mil)(?![A-Za-z])|(?:^|[^A-Za-z])(?:in|dalam)[^\S\r\n]+(?:RM[^\S\r\n]*)?(?:thousands?|millions?|ribu(?:an)?|juta)(?![A-Za-z])/i,
    rival: [],
    // `RM 101`（部屋）・`RM750`（品番）は値段と形が同じ（設計 §13-3 の案 C）
    numbered: {
      mark: /^rm$/,
      before: /(?:^|[^A-Za-z])(?:room|bilik|meeting|exam|aras|level|tingkat|model|no|siri|kod|code)[^\S\r\n]*[.:#\-\uff1a]?[^\S\r\n]*$/i,
      line: /(?:^|[^A-Za-z])(?:bilik|room|mesyuarat|meeting)(?![A-Za-z])/i,
    },
    codeNeedsTwoDecimals: false,
    ...own({ before: 'RM|MYR', behind: 'MYR|ringgit', words: 'sahaja|shj|seorang|se(?:unit|kilo|keping|biji|bungkus)' }),
  },
  PHP: {
    explicit: /^(?:\u20b1|php)$/,
    shared: /^(?:pesos?|piso)$/,
    // 階・駐車場・品番の `P` と見分けられない
    weak: /^p$/i,
    weakNeedsTwoDigits: true,
    symbol: /^(?:\u20b1|p)$/,
    token: SHORT_OR_GROUPED,
    scale: /^[^\S\r\n]*(?:libo(?:ng)?|daan(?:g)?|milyon|bilyon|mn|mil|thou)(?![A-Za-z])/i,
    minor: /(?:^|\d)[^\S\r\n]*(?:centavos?|sentimos?)(?![A-Za-z])/i,
    ...scales({ words: `libo(?:ng)?|daan(?:g)?|mn|thou|${ENGLISH_SCALE}`, near: 'bil', marks: /\u20b1|PHP|pesos?|piso/.source, minor: 'centavos?|sentimos?' }),
    note: /(?:[\u20b1P]|PHP)[^\S\r\n]*\(?[^\S\r\n]*['\u2019\u2018][^\S\r\n]?000|(?:\u20b1|PHP|pesos?)[^\S\r\n]*(?:in[^\S\r\n]+)?(?:thousands?|millions?|mn)(?![A-Za-z])|(?:^|[^A-Za-z])in[^\S\r\n]+(?:php[^\S\r\n]+|\u20b1[^\S\r\n]*|pesos?[^\S\r\n]+)?(?:thousands?|millions?)(?![A-Za-z])/i,
    // コードは大文字だけ。地名は画面全体の証拠にしない（国の形容詞は使う）
    rival: [
      /(?:^|[^A-Za-z])(?:MXN|COP|ARS|CLP|CUP|DOP|UYU)(?![A-Za-z])/,
      /(?:^|[^A-Za-z])(?:mexican[oa]?s?|mexicaine?s?|colombian[oa]?s?|argentin(?:e|ian|[oa])s?|chilean[oa]?s?|cuban[oa]?s?|dominican[oa]?s?|uruguay(?:an|[oa])s?)(?![A-Za-z])/i,
    ],
    // 同じ行の国名と、別の数に付いた `PHP`
    rivalLine: /(?:^|[^A-Za-z])(?:m[e\u00e9]xico|colombia|argentina|chile|cuba|uruguay|rep[u\u00fa]blica dominicana)(?![A-Za-z])|(?:^|[^A-Za-z])PHP[^\S\r\n]?\d|\d[^\S\r\n]?PHP(?![A-Za-z])/i,
    codeNeedsTwoDecimals: true,
    ...own({ before: '\u20b1|PHP', behind: 'PHP|pesos?|piso', words: 'lang|lamang|kada', extra: 'P' }),
  },
  INR: {
    explicit: /^(?:\u20b9|inr)$/,
    shared: /^(?:rs\.?|\u20a8|rupees?)$/,
    weak: /(?!)/,
    weakNeedsTwoDigits: false,
    symbol: /^(?:\u20b9|\u20a8|rs\.?|rupees?)$/,
    token: /^(?:(?:0|[1-9]\d{0,5})(?:\.\d{1,2})?|[1-9]\d{0,2}(?:,\d{3})+(?:\.\d{2})?|[1-9]\d?(?:,\d{2})+,\d{3}(?:\.\d{2})?)$/,
    plainDigits: 6,
    lakhGroups: /^[1-9]\d?(?:,\d{2})+,\d{3}(?:\.\d{1,2})?$/,
    // `1,25`・`12,50 000` は `1,25,000` の一部
    noValue: /,\d{2}$/,
    scale: /^[^\S\r\n]*(?:lakhs?|lacs?|lkh|crores?|crs?\.?|hazar|arab|mn|thousand|l(?=[^\S\r\n]*(?:$|[*+]|onwards)))(?![A-Za-z])/i,
    minor: /(?:^|\d)[^\S\r\n]*pais[ea]?(?![A-Za-z])/i,
    ...scales({ words: `lakhs?|lacs?|lkh|crores?|crs?|hazar|arab|mn|${ENGLISH_SCALE}`, marks: /[\u20b9\u20a8]|Rs|INR|rupees?/.source, minor: 'pais[ea]?' }),
    note: /(?:^|[^A-Za-z])(?:in|\u20b9|rs\.?|inr)[^\S\r\n]*\(?[^\S\r\n]*(?:lakhs?|lacs?|crores?|cr\.?|thousands?|['\u2019\u2018][^\S\r\n]?000)(?![A-Za-z])/i,
    // ルピーを使うほかの国。地名だけは画面全体の証拠にしない
    rival: [
      /(?:^|[^A-Za-z])(?:PKR|LKR|NPR|MUR|SCR|MVR|NRs|SLRs|SL ?Rs|Pak ?Rs)(?![A-Za-z])/,
      /(?:^|[^A-Za-z])(?:nepal(?:i|ese)?|pak(?:istani?)?|(?:sri ?)?lankan?|mauriti(?:us|an)|seychell(?:es|ois)|maldiv(?:es|ian))[^\S\r\n]+(?:rs\.?|rupees?|prices?|currency)(?![A-Za-z])/i,
      // ネパール・スリランカの略号は、大文字小文字を問わない
      /(?:^|[^A-Za-z])(?:nrs|npr|slr|lkr)(?![A-Za-z])/i,
      // ネパールの `NC`（額の隣・見出し）
      /(?:^|[^A-Za-z])N\.?C\.?[^\S\r\n]*(?:Rs\.?[^\S\r\n]*)?\d|\d[^\S\r\n]*N\.?C\.?(?![A-Za-z])|(?:^|\()[^\S\r\n]*N\.?C\.?(?:[^\S\r\n]+(?:Rs\.?|[Rr]upees?|[Cc]urrency))?[^\S\r\n]*(?:\)|$)/,
    ],
    // 同じ行の国名と、別の数に付いた `INR`
    rivalLine: /(?:^|[^A-Za-z])(?:nepal(?:i|ese)?|pak(?:istani?)?|(?:sri )?lankan?|mauriti(?:us|an)|seychell(?:es|ois)|maldiv(?:es|ian))(?![A-Za-z])|(?:^|[^A-Za-z])INR[^\S\r\n]?\d|\d[^\S\r\n]?INR(?![A-Za-z])/i,
    trailer: /^[^\S\r\n]?\/[^\S\r\n]?[-\u2013\u2014=](?!\d)/,
    dashTouching: /^[-\u2013\u2014](?![^\S\r\n]*(?:\u20b9|\u20a8|Rs|INR))/i,
    standard: /^RS (?:232|422|485)$/,
    codeNeedsTwoDecimals: false,
    ...own({ before: '\u20b9|\u20a8|Rs\\.?|INR', behind: 'INR|rupees?', words: 'onwards|mrp|incl|gst', tail: `\\/[^\\S\\r\\n][-=](?!\\d)` }),
  },
  ILS: {
    explicit: /^(?:\u20aa|ils|nis|\u05e9["\u05f4]?\u05d7)$/,
    weak: /(?!)/,
    weakNeedsTwoDigits: false,
    symbol: /^(?:\u20aa|\u05e9["\u05f4]?\u05d7)$/,
    token: SHORT_OR_GROUPED,
    scale: new RegExp(`^[^\\S\\r\\n]*(?:${SHEKEL_SCALE})`),
    // 別の語の一部・間に数字や別の額が在る時は当てない
    scaleBefore: new RegExp(`(?:^|[^\\u05d0-\\u05ea])(?:${SHEKEL_SCALE})[^\\S\\r\\n]*$`),
    // `agorot`・`אגורות`
    minor: /(?:^|\d)[^\S\r\n]*(?:agorot(?![A-Za-z])|\u05d0\u05d2\u05d5\u05e8\u05d5\u05ea)/i,
    ...scales({ words: `${SHEKEL_STEM}|${ENGLISH_SCALE}`, marks: /\u20aa|ILS|NIS|\u05e9["\u05f4']?\u05d7/.source, minor: /agorot|\u05d0\u05d2\u05d5\u05e8\u05d5\u05ea|\u05d0\u05d2['\u05f3]?/.source }),
    scaleLeft: new RegExp(`(?:^|[^\\u05d0-\\u05ea])(?:${SHEKEL_STEM})[\\s*+~)\\]\\uff09\\u3011]*$`, 'i'),
    note: /\u05d0\u05dc\u05e4\u05d9[^\S\r\n]*(?:\u20aa|\u05e9["\u05f4]?\u05d7)|(?:^|[^\u05d0-\u05ea])[\u05d1\u05dc\u05db](?:(?:\u05d0\u05dc[\u05e3\u05e4]|\u05de\u05d9\u05dc\u05d9|\u05de\u05dc\u05d9\u05d5)[\u05d0-\u05ea]{0,5}[^\S\r\n]*(?:\u20aa|\u05e9["\u05f4']?\u05d7|NIS|ILS)|(?:\u05de\u05dc\u05e9|\u05d0\u05e9)["'\u05f4\u201d]{0,2}\u05d7)|(?:NIS|ILS|\u20aa)[^\S\r\n]*(?:in[^\S\r\n]+)?(?:thousands?|millions?)(?![A-Za-z])|(?:^|[^A-Za-z])in[^\S\r\n]+(?:NIS[^\S\r\n]+|ILS[^\S\r\n]+|\u20aa[^\S\r\n]*)?(?:thousands?|millions?)(?![A-Za-z])/i,
    rival: [],
    codeNeedsTwoDecimals: false,
    oneWay: {
      token: /([A-Za-z\u05d0-\u05ea"'\u05f4]+|\u20aa)|(\d+(?:[.,]\d+)*)/g,
      mark: /^(?:\u20aa|ILS|NIS|\u05e9["\u05f4]?\u05d7)$/i,
    },
    sizeNext: ILS_OWN.sizeNext,
    // 右から左の値札は額の右が品名：行の終わりまで数字を含まなければ来てよい
    follows: [...ILS_OWN.follows, /^[^\S\r\n]+[^\d\s][^\d]*$/],
    decoration: ILS_OWN.decoration,
  },
};

/** 画面の全部の行から決める証拠 */
export type StrictScreen = {
  /** よその通貨が画面に在る */
  rival: boolean;
  /** 分かれた小数の下の行（前の印の整数の小数かもしれない） */
  splitCents: boolean;
  /** 4 桁までの数（コンマで終わってもよい）だけの行か、小数の印で終わる行（後ろの印の整数の頭かもしれない） */
  splitWhole: boolean;
};

export function strictScreen(currency: string, lines: readonly string[]): StrictScreen {
  const s = STRICT[currency];
  if (s === undefined) return { rival: false, splitCents: false, splitWhole: false };
  return {
    rival: lines.some((line) => s.rival.some((re) => re.test(line))),
    splitCents: lines.some((line) => CENTS_LINE.test(line)),
    // 小数の印で終わる行（`¥12.`）の次の行も、小数の下の半分かもしれない
    splitWhole: lines.some((line) => /^\s*\d{1,4},?\s*$|\d[.,\u00b7]\s*$/.test(line)),
  };
}

export type StrictAmount = {
  line: string;
  /** 自分の前の印と後ろの印（小文字。無ければ空） */
  prefix: string;
  suffix: string;
  /** 前の印の、書いてあったままの形 */
  rawPrefix: string;
  /** 前の印（無ければ数）より前の文 */
  before: string;
  /** 数・後ろの印の次からの文 */
  rest: string;
  digits: string;
};

/**
 * 空白だけでつながった「印と数」の並びが、全部「印・数」のくり返しか、全部「数・印」のくり返し。
 * 数だけ・印だけの並びは数えない
 */
function sameWay({ token, mark }: NonNullable<Strict['oneWay']>, line: string): boolean {
  const runs: string[] = [''];
  let end = 0;
  let found: RegExpExecArray | null;
  token.lastIndex = 0;
  while ((found = token.exec(line)) !== null) {
    const word = found[1] !== undefined && !mark.test(found[1]);
    if (word || line.slice(end, found.index).trim() !== '') runs.push('');
    if (!word) runs[runs.length - 1] += found[1] !== undefined ? 'M' : 'N';
    else runs.push('');
    end = found.index + found[0].length;
  }
  const both = runs.filter((run) => run.includes('M') && run.includes('N'));
  return both.every((run) => /^(?:MN)+$/.test(run)) || both.every((run) => /^(?:NM)+$/.test(run));
}

/** 単位 2 の条件を全部満たす。表に無い通貨はいつも真 */
export function strictOk(currency: string, a: StrictAmount, screen: StrictScreen): boolean {
  const s = STRICT[currency];
  if (s === undefined) return true;
  const marks = [s.weak.test(a.rawPrefix) ? '' : a.prefix, a.suffix].filter((mark) => mark !== '');
  const explicit = marks.some((mark) => s.explicit.test(mark));
  // 印が無い・弱い印だけ
  if (!explicit && !marks.some((mark) => s.shared?.test(mark) === true)) return false;
  if (!explicit && (screen.rival || s.rivalLine?.test(a.line) === true
    || s.rivalBefore?.test(a.before) === true || s.rivalAfter?.test(a.rest) === true)) return false;
  if (s.standard?.test(`${a.rawPrefix} ${a.digits}`) === true || s.dashTouching?.test(a.rest) === true) return false;
  // 小数が別の行に分かれた画面の整数
  if (/^\d+$|,\d{3}$/.test(a.digits) && (a.prefix !== '' ? screen.splitCents : screen.splitWhole)) return false;
  if (s.numbered && /^\d{1,3}$/.test(a.digits) && s.numbered.mark.test(a.prefix) && (s.numbered.before.test(a.before) || (a.digits.length < 3 && s.numbered.line.test(a.line)))) return false;
  // `₱ 1. Adobo` の 1 は、品の番号かもしれない
  if (/^\d{1,2}$/.test(a.digits) && /^\.\s+[A-Za-z]/.test(a.rest)) return false;
  if (s.scaleNear.test(a.rest) || s.scaleLeft?.test(a.before) === true) return false;
  if (!s.token.test(a.digits)) return false;
  if (s.codeNeedsTwoDecimals && marks.every((mark) => /^[a-z]{3}$/.test(mark)) && /^\d$|\.\d$/.test(a.digits)) return false;
  if (s.oneWay && !sameWay(s.oneWay, a.line)) return false;
  // `/`＋数字だけは、飾りの読み崩れかもしれない
  if (/^\/\s*\d+\s*$/.test(a.rest)) return false;
  return END.test(a.rest) || COMMON_WORDS.test(a.rest) || s.follows.some((re) => re.test(a.rest));
}
