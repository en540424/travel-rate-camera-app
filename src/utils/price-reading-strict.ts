/**
 * GX-19 単位 2 の通貨だけに掛ける「確かにしてよい条件」（設計 §13-2〜§13-5）。
 * 単位 1 の判定（`price-reading-spec.ts` の `mayBeConfident`）を通った額に、もう 1 枚掛ける。
 * この表に無い通貨には何もしない。後読みの正規表現は使わない（Hermes）。
 * import するのは `price-reading-spec.ts`（額の判定）と `price-unit-note.ts`（画面の証拠）だけ
 */

/** 国の札と見る物の組。`others`＝在れば確かにしない。`away`＝横線の額が 2 つ以上の画面で、どこに在っても確かにしないほかの国の札 */
type CountrySet = { others: readonly RegExp[]; away: RegExp };
/** 通貨名の無い横線の札を確かにする時の条件。`counted`＝普通の語と同じ字の札も国の札と数える組（`tagged` が画面に在る時）、`loose`＝数えない組 */
type BareDash = { next: NextLine; forms: readonly RegExp[]; amount: RegExp; tagged: RegExp; counted: CountrySet; loose: CountrySet };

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
  numbered?: {
    mark: RegExp; before: RegExp; line: RegExp;
    /** この式に当たる行の、印の付いた 1〜3 桁は値段に数えない（冷媒の番号。同じ行の 4 桁の額は下げない） */
    anyLine?: RegExp;
  };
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
  /** 行が分かれた形（単位 2・3 共通。設計 単位 3 §5-5・§13）：小さい単位などで始まる下の行。在れば整数を確かにしない */
  cents?: RegExp;
  /** 桁や品名の終わりの数で分かれた 2 行。当たった額だけを確かにしない */
  nextLine?: NextLine;
  /** 単位 3：小数の記号がコンマ。単位 3 だけの読み方は、この欄の有無で分ける */
  decimalMark?: ',';
  /** 単位 3：印の付いた整数の後ろに空白だけで数が続いても、その数にも自分の後ろの印が在れば可 */
  nextAmount?: RegExp;
  /** `19:90 kr` のコロンは小数（SEK） */
  colonDecimal?: boolean;
  /** `29:` で行が終わる画面は、下の行の後ろの印の整数の頭がそこにあるかもしれない */
  colonSplit?: boolean;
  /** 年にも読める数は確かにしない */
  yearLike?: RegExp;
  // ── ここから単位 4（設計 単位 4 §4-3） ──
  /** 値段の側の証拠：まぎらわしい額（印が全部 `mark`・数字が `doubt`）は、`line` か `row` の証拠が画面に在る時だけ確か */
  proof?: { mark: RegExp; doubt: RegExp; line: readonly RegExp[]; row: RegExp };
  /** 行を読む前の書き直し（順に掛ける）。メモと品名の元の文は変えない */
  rewrite?: readonly Rewrite[];
  /** 点の小数の通貨でも、空白の桁を単位 3 の決めで読む */
  spacedGroups?: boolean;
  /** 印の両側が空白で決められない時、次の数も候補に残す */
  keepBoth?: boolean;
  /** 書き直す前の行がこれに当たれば、その行の桁の区切りの在る額は確かにしない */
  quoteGroup?: RegExp;
  /** 小数 2 桁の額は、画面と行の証拠の代わりに、すぐ前の文だけをこれで見る */
  rivalDecimal?: RegExp;
  /** 道路の番号の形（1〜3 桁の整数を確かにしない）：額の左の文と右の文 */
  road?: { before: RegExp; after: RegExp };
  /** 数の後ろの量・個数の語。コードが頼りの整数の「前のほかの数」に数えず、空白の桁の後ろに在れば確かにしない */
  quantity?: RegExp;
  /** 品名から消す、数の後ろの横線（`28.–`） */
  endDash?: RegExp;
  /**
   * 通貨名の無い横線の札（`699:-`・`12.–`）を確かにしてよい通貨（H-X73）。
   * `others`＝画面のどこかに在れば確かにしない、ほかの通貨の印と他国の札。`next`＝横線の札が行で分かれた形
   */
  bareDash?: BareDash;
};

type Rewrite = readonly [RegExp, string | ((found: string, ...groups: string[]) => string)];

/** `pairCents`＝前の印の整数で終わる行。次の行が 2 桁で始まれば、その額だけを確かにしない */
type NextLine = { lineStart: RegExp; ownEnd: RegExp; headEnd: RegExp; nextOwn: RegExp; nextHead: RegExp; pairCents?: RegExp; colonHead?: RegExp; colonCents?: RegExp };

const HS = String.raw`[^\S\r\n]`;
/**
 * 倍の語の 2 つの形。`near` は数の直後だけで足す語（`Bil` は番号の列の見出しでもあるので、行や括弧の中では見ない）。
 * 同じ行は、飾り（`*` `+` `~`）と始め括弧を飛ばして見る。行だけの形は、倍の語で始まり、後ろが飾り・決まった語・自分の印・小さい単位だけで終わる行（`per …`・`/…` はその後ろを問わない）
 */
const scales = ({ words, near, marks, minor, letters = 'A-Za-z' }: { words: string; near?: string; marks: string; minor: string; letters?: string }): Pick<Strict, 'scaleNear' | 'scaleLine' | 'scaleHead'> => {
  const open = /[*+~(\[\uff08\u3010.|\uff5c]/.source;
  const filler = /[\s*+~.\u00b7()\[\]\uff08\uff09\u3010\u3011]|\/-|\u8d77/.source;
  const end = `(?![${letters}])`;
  const tail = `(?:${filler}|(?:\\d{1,2}\\s*)?(?:${minor})${end}|(?:\\/|per${end})[^]*|(?:onwards|only|up|${marks})${end})*`;
  return {
    scaleNear: new RegExp(`^${HS}*(?:(?:${open}${HS}*)*(?:${words})${near ? `|${near}` : ''})${end}`, 'i'),
    scaleLine: new RegExp(`^(?:${open}|\\s)*(?:${words})${end}${tail}$`, 'i'),
    scaleHead: new RegExp(`^(?:${open}|\\s)*(?:${words}|k(?=[\\s*+~.)]*$))${end}`, 'i'),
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

// ── 行が分かれた形（単位 2・3 共通。設計 単位 3 §5-5・§13） ──
/** 語の境目で字と数える範囲（č ł ö ø å ő ş ı を含む） */
const LETTER = String.raw`A-Za-z\u00c0-\u024f\u0300-\u036f\u1e00-\u1eff`;
/** 単位 3 の語の表（設計 単位 3 §4-2 の A・B・C。これで全部） */
const PRICE_WORDS = String.raw`cada|por|pr\.?|per|each`;
const UNDER_WORDS = `${PRICE_WORDS}|${String.raw`za|kdv|[àa]\s+vista|o\s+(?:kg|quilo|litro)`}`;
const COUNT_WORDS = String.raw`(?:unidade|unid|und|un|styck|stykk|styk|stk|st|sztuka|szt|kus|ks|adet|tane|db|pcs|pc|ea)\.?`;
/** 単位 2 の下の行に来てよい語（`CENTS_LINE` に在る語だけ） */
const UNIT2_WORDS = 'per|up|onwards|each|ea|only|nett?|sahaja|shj|seorang|lang|lamang|kada';

/** `before`・`behind`＝自分の前の印と後ろの印。`decimal`・`group`＝小数と桁の区切りの記号（正規表現） */
const nextLine = (before: string, behind: string, decimal: string, group: string, words: string, names = '', spellings = ''): NextLine => {
  const dash = String.raw`(?:${HS}?[.,:;][-\u2013\u2014])?`;
  const mark = `${dash}${HS}?(?:${behind})(?![${LETTER}])`;
  const start = `(?:^|[^${LETTER}])(?:${before})${HS}?`;
  return {
    lineStart: new RegExp(`^\\s*(\\d{2,3}(?:${decimal}\\d{2})?|\\d{3}(?:${group}\\d{3})+(?:${decimal}\\d{2})?)${mark}`, 'i'),
    ownEnd: new RegExp(`${start}\\d{1,3}(?:[.\\s]\\d{3})*\\s*$`, 'i'),
    headEnd: new RegExp(`${start}(\\d{1,3})\\s*$`, 'i'),
    nextOwn: new RegExp(`^\\s*[.,]?\\s*(\\d{3}(?:${decimal}\\d{2})?)${mark}`, 'i'),
    nextHead: new RegExp(`^\\s*\\d{3}(?:${decimal}\\d{2})?(?!\\d)(?:${HS}*(?:${words}|${behind}${spellings && `|${spellings}`})(?![${LETTER}])|(?!${HS}*[${LETTER}${names}%])(?!,${HS}*[${LETTER}${names}]))`, 'i'),
  };
};

/** 前の行が、すぐ左が字・数字・% でない 1〜3 桁（桁の組も）で終わる。時刻・範囲・小数・分数・足し算の後ろの数は除く */
const LOOSE_NUMBER = /^\d{1,3}(?:[.\s]\d{3})*\s*$/;
const NOT_LOOSE_LEFT = new RegExp(`[${LETTER}\\d%]$`);
const AFTER_NUMBER_MARK = /\d\s*[.,:/+\u2013\u2014-]\s*$/;
function endsWithLooseNumber(line: string): boolean {
  for (let i = 0; i < line.length; i++) {
    if (!(line[i] >= '0' && line[i] <= '9') || !LOOSE_NUMBER.test(line.slice(i))) continue;
    if (NOT_LOOSE_LEFT.test(line[i - 1] ?? '')) continue;
    if (!AFTER_NUMBER_MARK.test(line.slice(0, i))) return true;
  }
  return false;
}

/** すぐ次の行（空の行は飛ばす）との組で、確かにしない額の数字 */
function brokenDigits(n: NextLine, lines: readonly string[]): Set<string> {
  const broken = new Set<string>();
  const filled = lines.filter((line) => line.trim() !== '');
  for (let i = 0; i + 1 < filled.length; i++) {
    const line = filled[i];
    const next = filled[i + 1];
    // ① 品名の終わりが数で、次の行が自分の後ろの印の額
    const start = n.lineStart.exec(next);
    if (start && !n.ownEnd.test(line) && endsWithLooseNumber(line)) broken.add(start[1]);
    // 上付きのセントが次の行の語とつながった（`R12`⏎`99 White Bread`）。`50%`・`10:00`・`99.99` は数えない
    const paired = n.pairCents?.exec(line);
    if (paired && /^\s*\d{2}(?![\d%]|\s?%|[.,:\/-]\d)/.test(next)) broken.add(paired[1].replace(/\s/g, ','));
    // ② 桁の組で分かれた
    const head = n.headEnd.exec(line);
    if (head && (/^\s*[.,]\s*\d{3}(?!\d)/.test(next) || (head[1].length < 3 && n.nextHead.test(next)))) {
      broken.add(head[1]);
      const own = n.nextOwn.exec(next);
      if (own) broken.add(own[1]);
    }
  }
  // `4:`⏎`50 MYR`（4.50 のコロン読み）：上の行が数と印とコロンだけで、すぐ下の行が 2 桁と印・単位だけなら、その 2 桁を確かにしない（間の行は飛ばさない）
  for (let i = 1; i < lines.length; i++) {
    const tail = n.colonCents?.exec(lines[i]);
    if (tail && n.colonHead?.test(lines[i - 1])) broken.add(tail[1]);
  }
  return broken;
}

/**
 * 単位 2 の 5 通貨の欄（設計 単位 3 §13）：`2 桁＋小さい単位` で始まる行と、次の行との組。
 * `names`＝次の行の品名の字（`LETTER` に無い漢字・ヘブライ文字）。続けば「表に無い語」として組にしない。
 * `spellings`＝その字で書く自分の通貨の語（これが続けば組にする）
 */
const splitFields = (before: string, behind: string, minor: string, names = '', spellings = ''): Pick<Strict, 'cents' | 'nextLine'> => {
  // 前と後ろの両方に在る印は 1 回だけ並べる（同じ選択肢を繰り返しの中に 2 つ置くと、合わない行で時間が倍々になる）。印の式に括弧は無い
  const either = [...new Set([...before.split('|'), ...behind.split('|')])].join('|');
  return {
    cents: new RegExp(`^\\s*\\d{2}\\s*(?:${minor})(?![${LETTER}])`, 'i'),
    nextLine: {
      ...nextLine(before, behind, String.raw`\.`, ',', UNIT2_WORDS, names, spellings),
      // 上の行の全部が 1〜4 桁の数とコロン（前に自分の印は可）
      colonHead: new RegExp(`^\\s*(?:(?:${before})\\s*)?\\d{1,4}\\s*[:\\uff1a]\\s*$`, 'i'),
      // 下の行の全部が、2 桁の数と自分の印・量の単位だけ
      colonCents: new RegExp(`^\\s*(\\d{2})(?:\\s|(?:${spellings && `${spellings}|`}${either})(?![${LETTER}])|\\/\\s*\\d{0,4}\\s*(?:kg|g|kilo|pax|head|pcs?|pack|unit|\\u65a4)(?![${LETTER}]))*$`, 'i'),
    },
  };
};

// ── 通貨名の無い横線の札（H-X73。SEK・NOK・DKK・CZK・PLN・CHF） ──
/** どの通貨の札でも、ほかの通貨の印と見る記号（通貨の記号のブロックと、円・元・원・บาท） */
const OTHER_SIGN = /[$\uff04\ufe69\u00a2-\u00a5\uffe0\uffe1\uffe5\uffe6\u058f\u060b\u09f3\u0e3f\u17db\u20a0-\u20c0\ufdfc\u5143\u5186\uc6d0]|\u0e1a\u0e32\u0e17|\u0440\u0443\u0431|\u0433\u0440\u043d|\u043b\u0432/;
/** 大文字のコード（行のどこに在っても）。`TRY` は英語の語なので数に接する時だけ */
const OTHER_CODES = 'AED ARS AUD BAM BGN BND BRL CAD CFA CFP CHF CLP CNY COP CUP CZK DKK DOP EGP EUR FCFA FJD GBP GEL HKD HUF IDR ILS INR ISK JPY KHR KRW LAK LKR MKD MOP MUR MVR MXN MYR NOK NPR NTD NZD PHP PKR PLN RMB RON RSD RUB SAR SCR SEK SGD THB TWD UAH USD UYU VND XAF XOF XPF ZAR'.split(' ');
/** 通貨の語と、英字の印（大文字小文字を問わない。語の切れ目で） */
const OTHER_WORDS = ['euros?', 'euroa', 'eurot', 'dollars?', 'd[o\\u00f3]lar(?:es|y|\\u016fw)?', 'pounds?', 'francs?', 'franken', 'franchi', 'krona', 'kronor', 'kronur', 'kr\\u00f3nur', 'kr\\u00f3na', 'krone', 'kroner', 'kronen',
  'koruna', 'koruny', 'korun', 'z\\u0142oty', 'z\\u0142ote', 'z\\u0142otych', 'zloty', 'zlotych', 'forint', 'liras?', 'lire', 'pesos?', 'rupees?', 'yen', 'yuan', 'baht', 'dirhams?', 'riyals?', 'ringgit', 'rupiah', 'reais', 'lei',
  'kr', 'k\\u010d', 'kc', 'z\\u0142', 'zl', 'ft', 'tl', 'rm', 'rs', 'rp', 'nt',
  // 国を付けた書き方（`sFr. 12.–`・`179,- dkr`・`n.kr.`）。自分の通貨の物は `mine` で除く
  'sfr', 'dkr', 'nkr', 'skr', 'd\\.kr', 'n\\.kr', 's\\.kr'];
/** 短くてまぎらわしい印は、数に接する時だけ（大文字小文字も書いたとおり） */
const TOUCHING_MARKS = 'R|TRY|LE|L\\.E\\.|SR|S\\.R\\.|Dhs\\.?|Dh\\.?|DH|Fr\\.?|kn|Kn|KN|KM|[Dd]in\\.?';
/** 普通の語でもある小文字のコード（`try our coffee`・`a cup`）。数に接する時だけ印と見る */
const PLAIN_WORD_CODES = ['TRY', 'CUP', 'COP', 'MOP', 'BAM', 'MUR', 'ALL'];

/**
 * 国ごとの 1〜3 文字の札（大文字だけ）と国名（大文字小文字を問わない。その国の言葉・英語・周りで並ぶ言葉）。
 * 自分の国の行のほかは、画面のどこに在っても「ほかの国の札」（横線の札は全部候補）
 */
const COUNTRIES: Readonly<Record<string, { short: string; names: string }>> = {
  SE: { short: 'SE S SWE', names: 'sverige|sweden|schweden|su[e\u00e8]de|svezia|ruotsi|szwecja|[\u0161s]v[e\u00e9]dsko' },
  NO: { short: 'NO N NOR', names: 'norge|noreg|norway|norwegen|norv[e\u00e8]ge|norvegia|norja|norwegia|norsko' },
  DK: { short: 'DK DNK DEN', names: 'danmark|denmark|d[a\u00e4]nemark|danemark|danimarca|tanska|dania|d[a\u00e1]nsko' },
  FI: { short: 'FI FIN', names: 'suomi|finland|finnland|finlande|finlandia|finsko' },
  IS: { short: 'IS ISL', names: '\u00edsland|island|iceland|islande|islanda|islanti' },
  DE: { short: 'DE D DEU GER', names: 'deutschland|germany|allemagne|germania|saksa|tyskland|niemcy|n[e\u011b]mecko' },
  AT: { short: 'AT A AUT', names: '\u00f6sterreich|oesterreich|austria|autriche|it\u00e4valta|[\u00f6\u00f8]sterrike|\u00f8strig|rakousko' },
  CH: { short: 'CH CHE SUI', names: 'schweiz|suisse|svizzera|switzerland|sveitsi|svizra|szwajcaria|[\u0161s]v[\u00fdy]carsko' },
  LI: { short: 'LI FL LIE', names: 'liechtenstein' },
  PL: { short: 'PL POL', names: 'polska|poland|polen|pologne|polonia|puola|polsko' },
  CZ: { short: 'CZ CZE', names: '[c\u010d]esko|[c\u010d]esk[a\u00e1] republika|[c\u010d]echy|czechia|czech republic|czechy|tschechien|tjeckien|tjekkiet|tsjekkia|tch[e\u00e9]quie|cechia|t[s\u0161]ekki' },
  SK: { short: 'SK SVK', names: 'slovensko|slovakia|slowakei|slovaquie|slovacchia|s\u0142owacja' },
  HU: { short: 'HU H HUN', names: 'magyarorsz\u00e1g|hungary|ungarn|hongrie|ungheria|unkari|ungern|ma[\u010fd]arsko|w\u0119gry' },
  FR: { short: 'FR F FRA', names: 'france|frankreich|francia|ranska|frankrike|frankrig|francja' },
  IT: { short: 'IT I ITA', names: 'italia|italy|italien|italie|w\u0142ochy|it\u00e1lie' },
  NL: { short: 'NL NLD', names: 'nederland|netherlands|niederlande|pays-bas|alankomaat|holland|holandia' },
  BE: { short: 'BE B BEL', names: 'belgi[e\u00eb]|belgique|belgien|belgium|belgio|belgia' },
  LU: { short: 'LU L LUX', names: 'lux[e]?mbourg|luxemburg' },
  ES: { short: 'ES E ESP', names: 'espa[n\u00f1]a|spain|spanien|espagne|spagna' },
  SI: { short: 'SI SLO SVN', names: 'slovenija|slovenia|slowenien' },
  HR: { short: 'HR HRV', names: 'hrvatska|croatia|kroatien|croazia' },
  EE: { short: 'EE EST', names: 'eesti|estonia|estland|viro' },
  LV: { short: 'LV LVA', names: 'latvija|latvia|lettland' },
  LT: { short: 'LT LTU', names: 'lietuva|lithuania|litauen' },
  UA: { short: 'UA UKR', names: 'ukraine|ukraina' },
  GB: { short: 'GB UK GBR', names: 'united kingdom|great britain' },
  RO: { short: 'RO ROU', names: 'rom[a\u00e2]nia|rum\u00e4nien' },
  BG: { short: 'BG BGR', names: 'bulgaria|bulgarien' },
  PT: { short: 'PT PRT', names: 'portugal' },
  IE: { short: 'IE IRL', names: 'ireland|irland' },
  US: { short: 'US USA', names: 'united states' },
  EU: { short: 'EU', names: 'european union' },
};

/** 国の札の間の区切り */
const R_BETWEEN = String.raw`[\s/|\u00b7\u2022,.:;+&()\[\]\-\u2013\u2014]`;

/**
 * 自分の国の行を除いた、ほかの国の札と国名の式。
 * `plain`＝その通貨の言葉で普通の語になる札（`FRA 199,-` は「199 から」）。額のすぐ前・札だけの行・行の頭では国の札と見ない
 */
function otherCountries(own: string, plain: readonly string[]): RegExp[] {
  const rest = Object.entries(COUNTRIES).filter(([key]) => key !== own).map(([, country]) => country);
  const short = rest.flatMap((country) => country.short.split(' ')).join('|');
  const tags = short.split('|').filter((tag) => !plain.includes(tag));
  const lead = tags.join('|');
  const every = Object.values(COUNTRIES).flatMap((country) => country.short.split(' ')).join('|');
  const between = R_BETWEEN;
  // 普通の語と同じ札が 1 つだけの行は、見出しと見ない
  const alone = plain.length === 0 ? '' : `(?!${between}*(?:${plain.join('|')})${between}*$)`;
  return [
    // 国の札が並ぶ見出しの行（`SE NO DK`・`D | A | CH`）と札だけの行：行の全部が札と区切りで、ほかの国の札が 1 つは在る
    new RegExp(`^${alone}(?=(?:.*[^${LETTER}])?(?:${short})(?![${LETTER}]))(?:${between}*(?:${every})(?![${LETTER}]))+${between}*$`),
    new RegExp(`(?:^|[^${LETTER}])(?:${rest.map((country) => country.names).join('|')})(?![${LETTER}])`, 'i'),
    // 額のすぐ前（`S 199:-`・`(D) 6,–`）・括弧の札（`18.– [CH]`）・横線のすぐ後ろ
    new RegExp(`(?:^|[^${LETTER}])(?:${lead})(?![${LETTER}])[)\\]]?${HS}*(?:[:=|/.\\-\\u2013\\u2014]${HS}*)?(?:(?:[Kk][Rr]|CHF|Fr)\\.?${HS}*)?\\d`),
    new RegExp(`[(\\[]${HS}*(?:${short})${HS}*[)\\]]|\\d[.,:;]?[-\\u2013\\u2014]${HS}*(?:${short})(?![${LETTER}])`),
    // 行の頭の、ほかの国の 2〜3 字の札と品名（`DE Kaffee 229,-`）。1 字の札は普通の語とぶつかるので入れない
    new RegExp(`^\\s*(?:${tags.filter((tag) => tag.length > 1).join('|')})(?![${LETTER}])(?=.*[${LETTER}])`),
    // スイスの札は横線の形が同じ物が多い：`CH`・`CHE`・`SUI` は画面のどこに在っても（CHF では自分の国なので除く）
    ...(own === 'CH' ? [] : [new RegExp(`(?:^|[^${LETTER}])(?:${COUNTRIES.CH.short.replace(/ /g, '|')})(?![${LETTER}])`)]),
  ];
}

/** `mine`＝自分の通貨の語と印（`OTHER_WORDS`・`TOUCHING_MARKS` の中の書き方）、`codes`＝自分のコード、`country`＝自分の国の札 */
function bareDash(before: string, mine: readonly string[], code: string, country: string, dash: ':' | ',' | '.' | ',.', plain: readonly string[] = []): BareDash {
  const words = OTHER_WORDS.filter((word) => !mine.includes(word)).join('|');
  const touching = TOUCHING_MARKS.split('|').filter((mark) => !mine.includes(mark)).join('|');
  const codes = OTHER_CODES.filter((other) => other !== code && !mine.includes(other)).join('|');
  // 横線の札の形：数に接した（空白 1 つまで）`chars` の 1 字と横線
  const form = (chars: string) => new RegExp(`\\d[^\\S\\r\\n]?[${chars}][-\\u2013\\u2014](?![\\d\\-\\u2013\\u2014=])`);
  // 独立した大文字の語：字にも、ハイフンでつながる語（`IT-TILLBEHÖR`）にも接しない
  const alone = (tags: string[]) => new RegExp(`(?:^|[^${LETTER}\\-]|(?:^|[^${LETTER}])-)(?:${tags.join('|')})(?![${LETTER}]|-[${LETTER}])`);
  const shorts = Object.entries(COUNTRIES).flatMap(([key, other]) => other.short.split(' ').map((tag) => ({ tag, own: key === country })));
  const shared = [
      OTHER_SIGN,
      new RegExp(`(?:^|[^A-Za-z])(?:${codes})(?![A-Za-z])`),
      // 小文字のコードも。普通の語でもある物は、数に接する時だけ
      new RegExp(`(?:^|[^A-Za-z])(?:${codes.split('|').filter((c) => !PLAIN_WORD_CODES.includes(c)).join('|')})(?![A-Za-z])`, 'i'),
      new RegExp(`(?:^|[^A-Za-z])(?:${PLAIN_WORD_CODES.join('|')})${HS}?\\d|\\d${HS}?(?:${PLAIN_WORD_CODES.join('|')})(?![A-Za-z])`, 'i'),
      // `Europreis`・フィンランドの `9,50 e`
      /(?:^|[^A-Za-z])euro|\d[.,]\d{2}[^\S\r\n]?e(?![A-Za-z])/i,
      // 自分のコードの付いた額（`NOK 459,-`）が在る画面の裸の額は、どの通貨の値段か分からない
      new RegExp(`(?:^|[^A-Za-z])${code}(?![A-Za-z])${HS}?\\d|\\d(?:[.,:]?[-\\u2013\\u2014])?${HS}?${code}(?![A-Za-z])`, 'i'),
      // 違う形の横線の札が混ざる画面（この通貨の形でない `,-`・`.-`・`:-`・`;-`）
      form([...',.:;'].filter((c) => !dash.includes(c)).join('')),
      new RegExp(`(?:^|[^${LETTER}])(?:${words})(?![${LETTER}])`, 'i'),
      new RegExp(`(?:^|[^${LETTER}])(?:${touching})${HS}?\\d|\\d(?:[.,:]?[-\\u2013\\u2014])?${HS}?(?:${touching})(?![${LETTER}])`),
  ];
  const set = (skip: readonly string[]): CountrySet => ({
    others: [...shared, ...otherCountries(country, skip)],
    away: alone(shorts.filter(({ tag, own }) => !own && tag.length > 1 && !skip.includes(tag)).map(({ tag }) => tag)),
  });
  return {
    // この通貨の形（DKK だけ 2 つ）。1 つの画面に 2 つが混ざれば確かにしない
    forms: [...dash].map(form),
    // 横線の額を数える（形は問わない）
    amount: new RegExp(form(',.:;').source, 'g'),
    // 自分の国の札か、普通の語と同じ字でないほかの国の札
    tagged: alone(shorts.filter(({ tag }) => !plain.includes(tag)).map(({ tag }) => tag)),
    counted: set([]),
    loose: set(plain),
    next: nextLine(before, String.raw`[.,:][-\u2013\u2014](?!\d)`, '[.,]', String.raw`[.,]`, `${UNDER_WORDS}|${COUNT_WORDS}`),
  };
}

/** 横線の札の数の後ろが、行をまたいで日付の始まりに見える（`24,-`⏎`28. Dezember`） */
const DASH_AT_END = /(?:^|[^\d])(\d{1,2})[.,:][-\u2013\u2014]{1,2}\s*$/;
const DAY_AHEAD = /^\s*(?:[^\s\d]{1,4}\s+|[-\u2013\u2014~]\s*)?(?:0?[1-9]|[12]\d|3[01])(?:\.(?!\d)|\.\s?(?:0?[1-9]|1[0-2])\.|\/(?:0?[1-9]|1[0-2])(?!\d))/;
/** 値段でない番号の語（部屋・番号・路線・乗り場・席・卓。この国々の言葉） */
const NUMBER_WORDS = 'zimmer|zi|rum|room|v\u00e6relse|varelse|rom|pok\u00f3j|pokoj|pok|izba|[c\u010d][i\u00ed]slo|nr|no(?=[.:#])|nummer|numer|number|linie|linje|line|linka|linia|ligne|linea|bus|buss|autobus|tram|trikk|sp\u00e5rvagn|metro|gleis|spor|sp\u00e5r|track|platform|peron|n\u00e1stupi\u0161t[\u011be]|sitz|sits|sete|s\u00e6de|si\u00e8ge|posto|miejsce|sedadlo|seat|tisch|bord|table|tavolo|stolik|st[u\u016f]l|reihe|row|rad|r\u00e6kke|rz\u0105d|[r\u0159]ada|haus|hus|dom|gate|hall|halle|sal|saal|salle|sala';
const BARE_DASH_NUMBERED = new RegExp(`(?:^|[^${LETTER}])(?:${NUMBER_WORDS})(?![${LETTER}])[.:#]?${HS}*(?:(?:nr|no)(?![${LETTER}])[.:]?${HS}*)?[.:#]?${HS}*$`, 'i');
/** 番号の語だけの行（次の行の横線の数は番号） */
const NUMBER_HEAD_LINE = new RegExp(`^\\s*(?:${NUMBER_WORDS})[.:#]?\\s*(?:nr[.:]?)?\\s*$`, 'i');
/** 日付の形（`26.12,-`） */
const DATE_DIGITS = /^(?:0?[1-9]|[12]\d|3[01])\.(?:0?[1-9]|1[0-2])\.?$/;

function bareDashBroken(s: NonNullable<Strict['bareDash']>, lines: readonly string[]): Set<string> {
  const broken = brokenDigits(s.next, lines);
  const filled = lines.filter((line) => line.trim() !== '');
  for (let i = 0; i + 1 < filled.length; i++) {
    if (NUMBER_HEAD_LINE.test(filled[i])) {
      const numbered = /^\s*(\d{1,5})[.,:]/.exec(filled[i + 1]);
      if (numbered) broken.add(numbered[1]);
    }
    const day = DASH_AT_END.exec(filled[i]);
    if (day && Number(day[1]) <= 31 && DAY_AHEAD.test(filled[i + 1])) broken.add(day[1]);
  }
  return broken;
}

/** 横線の札の左：番号の印（`kr`・`Rp`）・数に続く横線（範囲）や `/`（`10.–/20.–`）・数に接した引く記号 */
const BARE_DASH_LEFT = /(?:^|[^A-Za-z])(?:kr|rp)\.?[^\S\r\n]*(?::[^\S\r\n]*)?$|\d[.,:;]?[-\u2013\u2014]?[^\S\r\n]*\/[^\S\r\n]*$|\d[.,:;]?[^\S\r\n]*[-\u2013\u2014~][^\S\r\n]*$|[-\u2013\u2014\u2212]$/i;
/** 右：範囲や日付が続く（`24.-–28.12.`・`24.- bis 28.`） */
const BARE_DASH_RIGHT = /^[^\S\r\n]*(?:[-\u2013\u2014~=]+|bis|til|till|do|a\u017e|al)[^\S\r\n]*\d/i;

// ── 単位 3（小数の記号がコンマの 8 通貨。設計 単位 3 §4-2） ──
const COMMA_TOKEN = /^(?:[1-9]\d{0,2}|(?:0|[1-9]\d{0,4})[.,]\d{2}|[1-9]\d{0,2}(?:\.\d{3})+(?:,\d{2})?|[1-9]\d{0,2}(?:,\d{3})+\.\d{2})$/;
const HUF_TOKEN = /^(?:[1-9]\d{0,4}|[1-9]\d{0,2}(?:\.\d{3})+)(?:,00)?$/;
/** 3 字のコードで小文字の混じった物（`30 sek`・`Try 50`）は印と見ない。HUF は小文字の `ft`（フィート）も */
const COMMA_WEAK = /^(?:[a-z]{3}|[A-Z][a-z]{2})$/;
const HUF_WEAK = new RegExp(`^ft$|${COMMA_WEAK.source}`);

type Comma = {
  explicit: RegExp; shared?: RegExp; symbol: RegExp;
  /** 前の印・後ろの印・倍の語・小さい単位（正規表現の中身） */
  before: string; behind: string; scale: string; minor?: string;
  /** 別の行の倍の語・見出しの断り書きを見る */
  heads: boolean;
  codeNeedsTwoDecimals?: boolean; rival?: readonly RegExp[]; huf?: boolean;
  /** コロンも小数の区切り（`29:`⏎`90 kr`） */
  colonSplit?: boolean;
  /** 通貨名の無い横線の札を確かにしてよい：自分の通貨の語・コード・国の札 */
  plainTag?: { mine: readonly string[]; code: string; country: string; dash: ':' | ',' | ',.'; plain?: readonly string[] };
};

function comma({ explicit, shared, symbol, before, behind, scale, minor, heads, codeNeedsTwoDecimals = false, rival = [], huf = false, colonSplit = false, plainTag }: Comma): Strict {
  const end = `(?![${LETTER}])`;
  const never = /(?!)/;
  const words = scales({ words: scale, marks: behind, minor: minor ?? '(?!)', letters: LETTER });
  const patterns = own({ before, behind, words: PRICE_WORDS, tail: String.raw`\/[^\S\r\n]?[` + LETTER + String.raw`]{1,6}\.?(?![` + LETTER + String.raw`])|!+` });
  const ownAfter = `(?:(?:${before})${HS}*\\d|\\d${HS}*(?:${behind})${end})`;
  return {
    decimalMark: ',',
    colonSplit,
    // HUF：区切りの無い 2020〜2039 は年かもしれない
    yearLike: huf ? /^20[23]\d(?:[.,]\d{2})?$/ : undefined,
    explicit, shared, symbol, rival, codeNeedsTwoDecimals,
    weak: huf ? HUF_WEAK : COMMA_WEAK,
    weakNeedsTwoDigits: false,
    token: huf ? HUF_TOKEN : COMMA_TOKEN,
    scale: new RegExp(`^${HS}*(?:${scale})\\.?${end}`, 'i'),
    minor: minor ? new RegExp(`^${HS}*(?:${minor})${end}`, 'i') : never,
    scaleNear: words.scaleNear,
    scaleLine: heads ? words.scaleLine : never,
    scaleHead: heads ? words.scaleHead : never,
    // 前に数の無い、倍の語＋自分の印（逆も）
    note: heads ? new RegExp(`(?:^|[^\\d\\s.,])${HS}*\\(?${HS}*(?:${scale})\\.?${HS}*(?:${behind})${end}|(?:^|[^${LETTER}])(?:${behind}|${before})${HS}*\\(?${HS}*(?:${scale})${end}`, 'i') : never,
    // 区切り＋2 桁／`(90)`／2 桁だけ／2 桁＋`/`・語。数える語は、同じ行の後ろに自分の印の付いた額が在れば当てない
    cents: huf ? undefined : new RegExp(`^\\s*(?:[.,:\\u00b7]\\s*\\d{2}(?!\\d)|\\(\\s*\\d{2}\\s*\\)\\s*$|\\d{2}\\s*(?:$|\\/|(?:${UNDER_WORDS}${minor ? `|${minor}` : ''})${end}|(?:${COUNT_WORDS})${end}(?![^]*${ownAfter})))`, 'i'),
    nextLine: nextLine(before, behind, '[.,]', String.raw`\.`, `${UNDER_WORDS}|${COUNT_WORDS}`),
    ...patterns,
    nextAmount: patterns.follows[2],
    bareDash: plainTag && bareDash(before, plainTag.mine, plainTag.code, plainTag.country, plainTag.dash, plainTag.plain),
  };
}

/**
 * `kr` の国違い（設計 単位 3 §6）：よその国のコード・国の字の付いた `kr`・国の形容詞＋通貨の語・
 * 同じ行で `kr` の付いた額のすぐ前の、2 字の国の札（`NO 229 kr`・`NO: 229 kr`・`NO kr 229`。大文字だけ）
 */
const krRival = (codes: string, short: string, adjectives: string, tags: string): RegExp[] => [
  new RegExp(`(?:^|[^${LETTER}])(?:${tags})(?![${LETTER}])${HS}*:?${HS}*(?:[Kk][Rr]\\.?${HS}*\\d|\\d(?:[\\d.,:]|${HS}(?=\\d{3}))*${HS}?[Kk][Rr](?![${LETTER}]))`),
  new RegExp(`(?:^|[^A-Za-z])(?:${codes})(?![A-Za-z])`),
  new RegExp(`\\d${HS}?(?:${short})kr(?![${LETTER}])|(?:^|[^${LETTER}])(?:${short})kr\\.?${HS}?\\d`, 'i'),
  new RegExp(`(?:^|[^${LETTER}])(?:${adjectives})${HS}+(?:kronor|kronur|kroner|krona|krone|krónur|króna|kr)(?![${LETTER}])`, 'i'),
];
/** NOK・DKK の旅行では、`19:90 kr`（コロンの小数はスウェーデンの書き方）も証拠 */
/** `19:90 kr` の形は `COLON_DECIMAL` と同じ（4〜5 桁・`kronor`。桁の空白は、後ろの 3 桁で当たる） */
const COLON_KR = new RegExp(`(?:^|[^\\d:])(?:\\d{1,3}|\\d{4,5}):\\d{2}${HS}?(?:kr|kronor)(?![${LETTER}])(?!\\.?${HS}*\\d)`, 'i');
const SWEDISH = 'svenska|svensk|svenske|svenskt|swedish';
const NORWEGIAN = 'norska|norsk|norske|norskt|norwegian';
const DANISH = 'danska|dansk|danske|danskt|danish';
const ICELANDIC = 'isländska|isländsk|isländskt|islandske|islandsk|íslenskar|íslensk|icelandic';

// ── 単位 4（小数の記号が点の 5 通貨。設計 単位 4 §4-2・付録 A） ──
const DOT_TOKEN = /^(?:[1-9]\d{0,2}|(?:0|[1-9]\d{0,4})[.,]\d{2}|[1-9]\d{0,2}(?:,\d{3})+(?:\.\d{2})?|[1-9]\d{0,2}(?:\.\d{3})+,\d{2})$/;
/** 右の半分だけの行（区切り＋2 桁・`(90)`・`9 9`・上付きの数字だけ・2 桁＋`/`・語・小さい単位） */
const cents4 = (minor: string): RegExp => new RegExp(`^\\s*(?:[.,:\\u00b7\\uff1a\\ufe55]\\s*\\d{2}(?!\\d)|\\(\\s*\\d{2}\\s*\\)\\s*$|\\d\\s\\d\\s*$|[\\u2070\\u00b9\\u00b2\\u00b3\\u2074-\\u2079]{2}(?![\\d\\u2070-\\u2079])|[\\u2070\\u00b9\\u00b2\\u00b3\\u2074-\\u2079]\\s*$|\\d{2}\\s*(?:\\/|(?:${UNIT2_WORDS}|${minor})(?![${LETTER}])))`, 'i');

/** 止めるためだけに見るアラビア文字（読む印ではない）：千・百万・十億の語（前後がアラビア文字でない時だけ。`الفطور` は朝食）と、小さい単位 */
const ARABIC_SCALE = String.raw`(?:^|[^\u0621-\u064a])[\u0628\u0644\u0648]?(?:[\u0627\u0623]\u0644\u0641|[\u0627\u0622]\u0644\u0627\u0641|\u0645\u0644\u064a\u0648\u0646|\u0645\u0644\u0627\u064a\u064a\u0646|\u0645\u0644\u064a\u0627\u0631)(?![\u0621-\u064a])`;
const FILS = '\\u0641\\u0644\\u0633', HALALA = '\\u0647\\u0644\\u0644(?:\\u0629|\\u0627\\u062a)?', QIRSH = '\\u0642\\u0631\\u0648?\\u0634';

/**
 * 値段でない数を、数字の無い置き字に替える（AED・SAR・EGP）。どれも行の頭から 1 回だけ走る（まとまりを取ってから中を見る）。
 * ① アラビア・インド数字か、数字の間の `٫ ٬ ،` を含む並び（後ろの「空白 1 つ＋ちょうど 3 桁」も）→ `'`（左右とも閉じていない＝隣の数は確かにならない）
 * ②〜⑤ `%15`・カロリー（語＋区切り＋数 → 数＋語）・`15 %` → `)`（閉じている。消した所をまたいで印と数がつながらない）
 */
const DIGIT_RUN = /[\d\u0660-\u0669\u06f0-\u06f9.,'\u2019\u066b\u066c\u060c:\/-]+(?:[^\S\r\n]\d{3}(?![\d\u0660-\u0669\u06f0-\u06f9\u066b\u066c\u060c])(?:[.,]\d{1,2})?)*/g;
const FOREIGN_DIGITS = /[\u0660-\u0669\u06f0-\u06f9]|\d[\u066b\u066c\u060c]\d/;
const NOT_MONEY: readonly Rewrite[] = [
  [DIGIT_RUN, (run) => (FOREIGN_DIGITS.test(run) ? " ' " : run)],
  [/%\d[\d.,]*/g, ' ) '],
  [/(^|[^A-Za-z])(?:k?cal(?:ories|s)?|energy)[^\S\r\n]*[:=(.][^\S\r\n]*\d[\d.,]*(?:[^\S\r\n]*(?:k?cal|kj)(?![A-Za-z]))?\)?/gi, '$1 ) '],
  [/\d[\d.,]*([^\S\r\n]*(?:k?cal(?:ories|s)?|kj)(?![A-Za-z])(?![^\S\r\n]*\d))?/gi, (run, unit) => (unit === undefined ? run : ' ) ')],
  [/\d[\d.,]*([^\S\r\n]?%)?/g, (run, sign) => (sign === undefined ? run : ' ) ')],
];

/** 数の後ろに付いて、その数が量・個数だと分かる語（印の前に在っても「ほかの数」に数えない） */
const QUANTITY_4 = new RegExp(`^${HS}*(?:(?:ml|cl|dl|l|g|gr|kg|oz|pcs?|pieces?|stk|st[u\\u00fc]ck|pi[e\\u00e8]ces?|pezz[oi])(?![${LETTER}])|[x\\u00d7]${HS}*\\d)`, 'i');

type Dot = {
  explicit: RegExp; shared: RegExp; weak: RegExp; symbol: RegExp; before: string; behind: string; words: string; under?: string; scale: string; minor: string; note?: string;
  rival: readonly RegExp[]; rivalLine?: RegExp; rivalBefore?: RegExp; rivalAfter?: RegExp; rivalDecimal?: RegExp; numbered?: Strict['numbered']; road?: Strict['road'];
  rewrite?: readonly Rewrite[]; quoteGroup?: RegExp; spaced?: boolean; pairCents?: boolean; proof?: Strict['proof']; dashTouching?: RegExp;
};
/** 品名から消す横線（`28.–`・`28.-`・`28.—`）。`24.–28.` のように数が続く形は残す */
const END_DASH = /(\d)\.[-\u2013\u2014]{1,2}(?![\d\-\u2013\u2014])/g;
const dot = (d: Dot): Strict => ({
  explicit: d.explicit, shared: d.shared, weak: d.weak, weakNeedsTwoDigits: false, symbol: d.symbol, token: DOT_TOKEN,
  scale: new RegExp(`^${HS}*(?:[-\\u2010-\\u2015\\u2212]${HS}*)?(?:${d.scale})\\.?(?![${LETTER}])`, 'i'),
  minor: new RegExp(`^${HS}*(?:${d.minor})(?![${LETTER}])`, 'i'),
  ...scales({ words: `${d.scale}|${ENGLISH_SCALE}`, near: 'bil', marks: d.behind, minor: d.minor, letters: LETTER }),
  // 印（`in` も）＋倍の語・`'000`・`1'000`／`(R000)`／倍の語・`1'000` ＋後ろの印
  note: new RegExp([
    `(?:^|[^${LETTER}])(?:${d.before})${HS}*\\(?${HS}*(?:in${HS}+)?(?:${d.scale}|${ENGLISH_SCALE}|['\\u2019]000)(?![${LETTER}])`,
    `(?:^|[^${LETTER}])in${HS}+(?:${d.before})?${HS}*(?:(?:${d.scale}|${ENGLISH_SCALE})(?![${LETTER}])|1?['\\u2019.,\\s]?000(?![\\d.,]))`,
    `(?:^|[^${LETTER}])(?:${d.before})${HS}+in${HS}+1?['\\u2019.,\\s]?000(?![\\d.,])`,
    `(?:^|[^${LETTER}])(?:${d.before})${HS}?000(?![\\d.,])`,
    // 百万・十億の語で始まる行（`R1`⏎`Million Jackpot`）。千の語は品の名にもなるので入れない
    `^\\s*(?:millions?|millionen|milliards?|milliarden|milion[ei]|miliard[oi]|miljoen|miljard|billions?)(?![${LETTER}])`,
    ...(d.note ? [d.note] : []),
  ].join('|'), 'i'),
  rival: d.rival, rivalLine: d.rivalLine, rivalBefore: d.rivalBefore, rivalAfter: d.rivalAfter, rivalDecimal: d.rivalDecimal, numbered: d.numbered, road: d.road,
  codeNeedsTwoDecimals: false,
  ...own({ before: d.before, behind: d.behind, words: d.words }),
  cents: cents4(d.minor), colonSplit: true,
  nextLine: { ...nextLine(d.before, d.behind, '[.,]', ',', d.under ? `${UNIT2_WORDS}|${d.under}` : UNIT2_WORDS), pairCents: d.pairCents ? new RegExp(`(?:^|[^${LETTER}])(?:${d.before})${HS}?(\\d{1,3}(?:[,\\s]\\d{3})*)\\s*$`, 'i') : undefined },
  rewrite: d.rewrite, quoteGroup: d.quoteGroup, spacedGroups: d.spaced, keepBoth: true, quantity: QUANTITY_4, proof: d.proof, endDash: END_DASH, dashTouching: d.dashTouching,
});

/** 番号の見出しの語。語を足す・外すのは、この 2 つの表だけ。所ごとに除く語は、使う所に書く */
const PLACE_HEADS = ['room', 'kamer', 'unit', 'gate', 'stand', 'bay', 'erf', 'platform', 'zone', 'block', 'row', 'seat', 'locker', 'table', 'bus', 'level', 'floor', 'aisle', 'ward', 'parkade', 'till', 'counter', 'section', 'building', 'bldg', 'queue', 'ticket', 'token', 'age', 'under'];
const NUMBER_HEADS = ['route', 'model', 'type', 'size', 'sz', 'serial', 'ref', 'part', 'sku', 'code', 'no', 'nr', 'notice', 'gn', 'reg', 'regulations?'];
const heads = (words: readonly string[], except: readonly string[] = []): string => words.filter((word) => !except.includes(word)).join('|');
const HEAD_END = String.raw`[^\S\r\n]*[.:#\-]?[^\S\r\n]*$`;
/** 見出しの語のすぐ後ろの `R12`・`SR 12`・`LE 12`（3 桁まで）。SAR・EGP は、値段の見出しにもなる語を除く（`Ticket SR 50`・`Table SR 100`） */
const ARAB_EXCEPT = ['unit', 'stand', 'seat', 'table', 'bus', 'ticket', 'token', 'age', 'under', 'size', 'sz'];
const headed = (mark: RegExp): Strict['numbered'] => ({ mark, before: new RegExp(`(?:^|[^A-Za-z])(?:${heads([...PLACE_HEADS, ...NUMBER_HEADS], ARAB_EXCEPT)})${HEAD_END}`, 'i'), line: /(?!)/ });

/** ZAR だけの番号の見出し語（`Office R12`・`Flight R123`・`Page 3 of R18`）。車名やメーカー名は、品名と字では分けられないので入れない */
const ZAR_HEADS = String.raw`(?:(?:^|[^A-Za-z])(?:rm|office|lab|classroom|boardroom|venue|(?:level|block)(?:\s+(?:\d{1,3}|[A-Z]))?|flight|order(?:\s+(?:number|no\.?))?|boarding|departures?|arrivals?|version(?:\s+[\d.]+)?|firmware|chapter|page(?:\s+\d{1,4}\s+of)?|figure|step|question|answer|number|po\s+box|(?:valid\s+)?until|expires|since|phone|hotline|date|time|hours|class\s+of|lane|berth|desk|sec|postal|plate(?:\s+ca)?)|#)`;

/** タイヤの大きさ（`195/65`・`195 / 65`・`31x10.5`） */
const TYRE = String.raw`\d{3}\s?\/\s?\d{2}|\d{2}x\d{1,2}(?:\.\d{1,2})?`;
/** 区切りが落ちた・崩れたタイヤの大きさ（`195 65`・`19565`・`195/65-`・`195-65-`・`195|65`）。幅は末尾 5。印のすぐ前だけに使う（行だけの証拠には使わない） */
const TYRE_BEFORE = String.raw`(?:^|[^\d])[1-3]\d5[^\S\r\n]?[\/\-|]?[^\S\r\n]?[2-9][05][^\S\r\n]?-?`;
/** 番号の見出しだけの行（`Room`・`Ticket No.`・`Reg.`・`195/65`）。次の行の番号が値段でないと分かる。値段の表の見出しにもなる語を除く */
const LINE_EXCEPT = ['unit', 'stand', 'table', 'bus', 'size', 'sz', 'type', 'no', 'nr', 'under'];
const LABEL_LINE = new RegExp(`^\\s*(?:(?:${heads([...PLACE_HEADS, ...NUMBER_HEADS], LINE_EXCEPT)}|(?:no\\s+)?under|tyres?|tires?|rims?|alloys?|mags?)${HS}*(?:no|nr|number)?${HS}*[.:#]*|${TYRE})\\s*$`, 'i');

/**
 * 値段の側の証拠。まぎらわしい額（CHF＝時刻か日付に読める `Fr.` の小数・ZAR＝`R`＋1〜3 桁の整数）は、これが画面に在る時だけ確か。
 * 語を足す・外すのは、この 1 か所だけ。`line`＝どれか 1 つに当たる行が在れば足りる。`row`＝行の終わりの額（前に品名の在る、ちがう行が 2 つ以上で足りる）
 */
const PER_UNIT = String.raw`\/[^\S\r\n]*(?:100|kg|l|st|stk|p|pers|person|std|h|hr|hour|day|night|tag|nacht|jour|nuit)(?![A-Za-z\d])`;
/** 額のすぐ前・すぐ後ろの語と、量の単位 */
const priceWords = (mark: string, before: readonly string[], after: readonly string[], units: string): RegExp[] => [
  new RegExp(`(?:^|[^${LETTER}])(?:${before.join('|')})${HS}*:?${HS}*(?:${mark})${HS}?\\d`, 'i'),
  new RegExp(`(?:^|[^${LETTER}])(?:${mark})${HS}?\\d[\\d.,'\\u2019\\-\\u2013]*${HS}*(?:(?:${after.join('|')})(?![${LETTER}])|${PER_UNIT})`, 'i'),
  // 大文字と小文字を分ける：`5G`・`3 G` は回線や階の名
  new RegExp(`\\d${HS}?(?:${units})(?![${LETTER}])`),
];
/** 時刻（0〜24 時・0〜59 分）でも日付（1〜31 日・1〜12 月）でもない小数 2 桁の数 */
const NOT_CLOCK = String.raw`(?:\d{1,2}[.,][6-9]\d|(?:3[2-9]|[4-9]\d|\d{3,}|\d['\u2019]\d{3})[.,]\d{2}|(?:2[5-9]|3[01])[.,](?:00|1[3-9]|[2-5]\d))(?!\d)`;
const CHF_PROOF: Strict['proof'] = {
  mark: /^fr\.?$/,
  doubt: /^(?:(?:[01]?\d|2[0-4])[.,][0-5]\d|(?:[12]?\d|3[01])[.,](?:0[1-9]|1[0-2]))$/,
  line: [
    // まぎらわしくない `Fr.` の額（`Fr. 12.–`・`Fr. –.50`・`Fr. 4.80`・`Fr. 42.50`）
    new RegExp(`(?:^|[^${LETTER}])Fr\\.?${HS}?(?:[-\\u2010-\\u2015\\u2212]${HS}?[.,]\\d{2}(?!\\d)|\\d[\\d'\\u2019]*\\.?[-\\u2010-\\u2015\\u2212](?!${HS}*\\d)|${NOT_CLOCK})|(?:^|[^\\d.,])(?:\\d[\\d'\\u2019]*\\.[-\\u2010-\\u2015\\u2212]|${NOT_CLOCK})${HS}?Fr\\.?(?![${LETTER}])`),
    ...priceWords('Fr\\.?', ['statt', 'au lieu de', 'eintritt', 'entr[eé]e', 'ingresso', 'erwachsene', 'adultes?', 'portion'], ['pro', 'par', 'inkl'], 'g|[dD][lL]'),
  ],
  row: new RegExp(`(?:^|[^${LETTER}])Fr\\.?${HS}?\\d[\\d.,]*\\s*$`),
};
const ZAR_PROOF: Strict['proof'] = {
  mark: /^r$/,
  doubt: /^\d{1,3}$/,
  line: [
    // まぎらわしくない `R` の額（`R129.99`・`R1 299`）
    new RegExp(`(?:^|[^${LETTER}])R${HS}?(?:\\d[\\d ,]*[.,]\\d{2}(?![\\d.,])|\\d{1,3}(?:[ ,]\\d{3})+(?!\\d))`),
    ...priceWords('R', ['from', 'was', `\\d${HS}+for`], ['each', 'per', 'pp', 'p\\.p\\.?', 'incl'], 'g|[mM][lL]'),
  ],
  row: new RegExp(`(?:^|[^${LETTER}])R${HS}?\\d{1,3}\\s*$`),
};
const DAY = String.raw`(?:mo|di|mi|do|fr|sa|so|lu|ma|me|je|ve|gio|ven|sab|dom|lun|mar|mer|jeu|sam|dim|montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)`;
/** `Fr` のほかの曜日（ドイツ語。`Fr` が金曜になるのはドイツ語だけ）。略した物だけと、略さない物も（`Freitag` を含む） */
const SHORT_DAY = '(?:mo|di|mi|do|sa|so)';
const OTHER_DAY = '(?:mo|di|mi|do|sa|so|montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag)';
/** 単位 4 の 5 通貨（小数の記号は点）。語の一覧と式の正は設計 単位 4 の付録 A */
/** 端の横線（`Fr. 12.–`）を `.00` にする書き直し */
const END_CENTS: Rewrite = [/((?:^|[^\d.,])[\d,]*\d)[.,](?:[-\u2013\u2014=]{1,2})(?!\s*\d{1,2}\.(?![\d\-\u2013\u2014=])|\d)/g, '$1.00'];

/**
 * 端の横線 1 本を `.00` にした所の、書き直した後の終わりの位置（通貨名の無い横線の札を見分ける。`12.00` と書いて在った物は入らない）。
 * `=` と 2 本の横線は読み崩れかもしれないので数えない
 */
export function bareDashEnds(s: Strict | undefined, raw: string): ReadonlySet<number> {
  const ends = new Set<number>();
  if (s?.bareDash === undefined) return ends;
  let text = raw;
  for (const [re, to] of s.rewrite ?? []) {
    if (re === END_CENTS[0]) {
      let grown = 0;
      text.replace(re, (found: string, left: string, at: number) => {
        if (/^[.,][-\u2013\u2014]$/.test(found.slice(left.length))) ends.add(at + grown + left.length + 3);
        grown += left.length + 3 - found.length;
        return found;
      });
      break;
    }
    text = text.replace(re, to as string);
  }
  return ends;
}

const R_BEFORE_CHF = String.raw`CHF|SFr\.?|Fr\.?`;
const UNIT4: Readonly<Record<string, Strict>> = {
  CHF: { ...dot({
    explicit: /^(?:chf|sfr\.?)$/, shared: /^(?:fr\.?|franken|francs|franchi)$/, weak: /^(?:FR|fr|FR\.)$/, symbol: /^(?:s?fr\.?|franken|francs|franchi)$/,
    before: String.raw`CHF|SFr\.?|Fr\.?`, behind: String.raw`CHF|SFr\.?|Fr\.?|Franken|francs|franchi`, words: String.raw`pro|per|p\.|par|la|le|die|das|der|pi[eè]ce|st[uü]ck|stk|al|all|il|statt|jetzt|nur|inkl`,
    scale: String.raw`mio|mrd|mia|tsd|tausend|millionen|million|milliarden|milliarde|mille(?![-\s]?feuille)|milliers|millions|milliard|milliards|milioni|milione|miliardi|mila`,
    minor: String.raw`rp\.?|rappen|cts?\.?|centimes?|centesimi`, spaced: true, pairCents: true, proof: CHF_PROOF,
    // `24.–28.`・`4.–50`：横線の後ろに数字が続く額は、日付の範囲や別の額かもしれない（自分の印でも確かにしない）
    dashTouching: /^\.[-\u2013\u2014]{1,2}\d/,
    // 桁の間の `'` `’` の代わりに読まれうる引用符。桁としてつなぐが、その行の桁の区切りの在る額は確かにしない
    quoteGroup: /\d[\u2018\u201b\u201c\u201d\u201e"\u00b4`\u02bc\u02c8\u02d9\u2032\u2033\uff07\u00b0^]\d{3}(?!\d)/,
    rewrite: [
      [/\u2212/g, '\u2013'],
      [/(\d)['\u2019\u2018\u201b\u201c\u201d\u201e"\u00b4`\u02bc\u02c8\u02d9\u2032\u2033\uff07\u00b0^](?=\d{3}(?!\d))/g, '$1,'],
      [/(^|[^\d.,])[-\u2013\u2014][^\S\r\n]?[.,](\d{2})(?!\d)/g, (_found, left, cents) => `${left}0.${cents}`],
      END_CENTS,
    ],
    rival: [
      // 曜日が 2 つ並ぶ（`Mo–Fr`・`Lu–Ve`）
      new RegExp(`(?:^|[^${LETTER}])${DAY}\\.?${HS}*(?:[-\\u2013\\u2014\\/,+&]|bis|und|et|au|e|a)${HS}*${DAY}(?![${LETTER}])`, 'i'),
      // `Fr` のほかの曜日＋時刻（`Sa. 20.00`・`Montag 8.30`・`Mi 14–17`・`So 24 h`）
      new RegExp(`(?:^|[^${LETTER}])${OTHER_DAY}[.,:]*${HS}*\\d{1,2}(?:[.:]\\d{2}(?!\\d)|${HS}*(?:[-\\u2013\\u2014]|bis)${HS}*\\d{1,2}|${HS}*h(?![${LETTER}]))`, 'i'),
      // 略した曜日＋日付（`So. 26.`）・略した曜日だけの行（`Do`）。略さない物は週替わりの献立の見出しなので数えない（`Montag 21. Dezember`）
      new RegExp(`(?:^|[^${LETTER}])${SHORT_DAY}[.,:]*${HS}*\\d{1,2}\\.(?!\\d)|^\\s*${SHORT_DAY}[.,:]?\\s*$`, 'i'),
      // 略した曜日が空白で並ぶ（`Mo Mi Fr 18.15`）
      new RegExp(`(?:^|[^${LETTER}])${SHORT_DAY}[.,]?${HS}+(?:${SHORT_DAY}|fr)(?![${LETTER}])`, 'i'),
      // `Fr` 自身の範囲は、両端とも 0・15・30・45 分の時だけ時刻と見る（`8.50 – 12.50` は値段の幅）
      new RegExp(`(?:^|[^${LETTER}])fr\\.?${HS}*\\d{1,2}[.:](?:00|15|30|45)${HS}*[-\\u2013\\u2014]${HS}*\\d{1,2}[.:](?:00|15|30|45)(?!\\d)`, 'i'),
      // 月の名だけの行（`Fr. 12`⏎`Juni 2026`・`Dez. 2026`）。`Mai Tai`・`bis 31. Dezember` は数えない
      new RegExp(`^\\s*(?:\\d{1,2}\\.?${HS}*)?(?:januar|februar|m\\u00e4rz|april|mai|juni|juli|august|september|oktober|november|dezember|(?:jan|feb|mrz|apr|jun|jul|aug|sept?|okt|nov|dez)\\.?)(?:${HS}+\\d{2,4})?\\s*$`, 'i'),
      // 時刻（`14.30 Uhr`・`14h30`・`11–14 h`・`10h - 18h`。`1 h`・`24 h` は時間の長さなので数えない）
      new RegExp(`(?:^|\\d)${HS}*uhr(?![${LETTER}])|\\d{1,2}h\\d{2}(?!\\d)|\\d{1,2}[.:]\\d{2}${HS}*h(?![${LETTER}])|\\d{1,2}${HS}*h?${HS}*[-\\u2013\\u2014]${HS}*\\d{1,2}${HS}*h(?![${LETTER}])`, 'i'),
      /\u00f6ffnungszeiten|ge\u00f6ffnet|t\u00fcr\u00f6ffnung|einlass|horaires?|orari|opening hours/i,
      /(?:^|[^A-Za-z])(?:F?\.?CFA|CFP|XOF|XAF|XPF|GNF|RWF|FRw|FBu|CDF|DJF|KMF)(?![A-Za-z])/,
    ],
    // 横線と `/` は、曜日のすぐ後ろだけ（`Mo–Fr.`）。`Rösti – Fr. 19.50` は値段
    rivalBefore: new RegExp(`(?:(?:^|[^A-Za-z])(?:jeden|am)|(?:^|[^${LETTER}])(?:geschlossen|betriebsferien|ferien|ferm\\u00e9|chiuso)(?![${LETTER}])[^\\d\\r\\n]{0,16}|bis|(?:^|[^${LETTER}])${DAY}\\.?\\s*[-\\u2013\\u2014\\/])\\s*$`, 'i'),
    rivalAfter: /^(?:\.(?:\s|$)|[^\S\r\n]*(?:uhr|h)(?![A-Za-z])|[^\S\r\n]*[-\u2013\u2014][^\S\r\n]*\d{1,2}(?:[.:]\d{2})?(?!\d))/i,
  }), bareDash: bareDash(R_BEFORE_CHF, ['franc', 'francs', 'franken', 'franchi', 'Fr\\.?', 'sfr', 'rp', 'CHF'], 'CHF', 'CH', '.') },
  ZAR: dot({
    // `Just off the R27`・`Corner R44 & R304`。`R62` だけの行は本物の値札と見分けられない
    road: { before: /(?:^|[^A-Za-z])(?:the|corner|off)(?:\s+(?:the|of))?\s*$|R\d{1,3}\s*(?:&|and)\s*$/i, after: /^\s*(?:&|and)\s*R\d{1,3}(?![\d.])/i },
    explicit: /^(?:zar|rand)$/, shared: /^r$/, weak: /^r$/, symbol: /^(?:r|rand)$/,
    before: 'R|ZAR', behind: 'ZAR|rand', words: 'was|now|save|incl|excl|vat|pp|p\\.p\\.?|pps|sharing|p\\/p', under: 'pm|p\\/m|pp|p\\/p',
    scale: 'million|mil|mill|mn|bn|billion|thousand|miljoen|miljard|duisend', minor: 'c|cents?', spaced: true, pairCents: true, proof: ZAR_PROOF,
    note: `(?:^|[^${LETTER}])rand${HS}+(?:${ENGLISH_SCALE})(?![${LETTER}])|^\\s*\\(?\\s*Rm\\s*\\)?\\s*$|(?:^|[^${LETTER}])in${HS}+Rm(?![${LETTER}])`,
    // 小数 2 桁の額（`R129.99`）には、画面と行の証拠を掛けず、すぐ前の語だけを見る（`Route R62.10`・`Off-ramp 12 R310.50`・`Model R12.50`）
    rivalDecimal: new RegExp(`(?:^|[^A-Za-z\\d])[NM]\\d{1,2}${HS}*$|(?:^|[^A-Za-z])(?:route|highway|freeway|motorway|off-?ramp|exit)(?:${HS}+\\d{1,3})?${HS}*$|(?:^|[^A-Za-z])(?:${heads(NUMBER_HEADS, ['code', 'no', 'nr'])})${HEAD_END}`, 'i'),
    rival: [
      // 国の道路 `N1`・市の道路 `M5`
      /(?:^|[^A-Za-z\d])[NM]\d{1,2}(?![A-Za-z\d])/, /(?:^|[^A-Za-z])(?:route|highway|freeway|motorway|off-?ramp|exit)(?![A-Za-z])|(?:^|[^A-Za-z])via[^\S\r\n]+[RNM]\d/i,
      // 標識の語と距離・矢印（`R62`⏎`Montagu 12 km`）
      /(?:^|[^A-Za-z])(?:turn|junction|jct|km|\d+\s?km|provincial|scenic)(?![A-Za-z])|[\u2190-\u2193\u2196-\u2199]/i,
      LABEL_LINE,
      // 年齢の断り（`No persons under 18`）。`Children under 12 R70` は値段
      /(?:^|[^A-Za-z])not?(?![A-Za-z])[^\d]{0,40}under[^\S\r\n]+(?:the[^\S\r\n]+age[^\S\r\n]+of[^\S\r\n]+)?\d{1,2}(?!\d)/i,
      // 番号の見出しだけの行のうち、`LABEL_LINE` が値段の表の見出しとして外している語
      /^\s*(?:flight|table|winter\s+tyres?)\s*:?\s*$/i,
      // 道の名だけの行（`West Coast Road`。番地の数字の在る行は数えない）
      /^[^\d]*[A-Za-z][^\S\r\n]+(?:road|rd)\.?\s*$/i,
      /(?:^|[^A-Za-z])(?:age[^\S\r\n]+restrict(?:ion|ed)|gov(?:ernmen)?t\.?[^\S\r\n]+notice|regulations?|now[^\S\r\n]+serving|queue|your[^\S\r\n]+(?:(?:queue|ticket)[^\S\r\n]+)?number|acceptability)(?![A-Za-z])/i,
    ],
    rivalLine: /(?:^|[^A-Za-z])(?:road|rd|street|size|sz|serial|ref|part|model|sku|gauge|grade)(?![A-Za-z])|^(?=[^]*?(?:^|[^A-Za-z])from(?![A-Za-z]))[^]*?(?:^|[^A-Za-z])(?:entrance|entry|access|mins?|km)(?![A-Za-z])|(?:^|[^A-Za-z])(?:on|along)[^\S\r\n]+the[^\S\r\n]+R[^\S\r\n]?\d{1,3}(?!\d)/i,
    numbered: {
      mark: /^r$/,
      // タイヤの大きさ（`195/65 R15`）と、番号の見出しの語
      before: new RegExp(`(?:${TYRE}|${TYRE_BEFORE})${HS}*$|(?:^|[^A-Za-z])(?:${heads([...PLACE_HEADS, ...NUMBER_HEADS])})${HEAD_END}|${ZAR_HEADS}${HEAD_END}`, 'i'),
      line: /(?:^|[^A-Za-z])(?:(?:room|unit|gate|stand|kamer|locker|bay|tyres?|tires?|rims?|alloys?|mags?)(?![A-Za-z])|(?:bed|shelf|bin|court|suite|flat|house|class|lot)[^\S\r\n]+R[^\S\r\n]?\d{1,2}(?!\d))/i,
      anyLine: /(?:^|[^A-Za-z])(?:inverter|refrigerant|air[\s-]?con(?:d(?:itioners?|itioning)?)?|btu)(?![A-Za-z])/i,
    },
  }),
  AED: dot({
    explicit: /^aed$/, shared: /^(?:dhs?\.?|dirhams?)$/, weak: /^(?:dhs?\.?)$/, symbol: /^(?:dhs?\.?|dirhams?)$/,
    before: String.raw`AED|Dhs?\.?`, behind: String.raw`AED|Dhs?\.?|dirhams?`, words: 'only|onwards|per|night|incl|inclusive|vat',
    scale: 'mn|bn|thousand', minor: `fils|${FILS}`, note: ARABIC_SCALE,
    rival: [/(?:^|[^A-Za-z])(?:MAD|DHS? ?MAD)(?![A-Za-z])/, /(?:^|[^A-Za-z])(?:maroc(?:aine?s?)?|morocc(?:o|an)|marrakech|casablanca)(?![A-Za-z])/i],
    rewrite: NOT_MONEY,
  }),
  SAR: dot({
    explicit: /^sar$/, shared: /^(?:s\.?r\.?|riyals?)$/, weak: /^(?:s\.?r\.?|S\.?r\.?)$/, symbol: /^(?:s\.?r\.?|riyals?)$/,
    before: String.raw`SAR|S\.?R\.?`, behind: String.raw`SAR|S\.?R\.?|riyals?`, words: 'only|onwards|per|night|incl|inclusive|vat',
    scale: 'mn|bn|thousand', minor: `halalas?|hh|${HALALA}`, note: ARABIC_SCALE,
    rival: [/(?:^|[^A-Za-z])(?:QAR|OMR|YER|IRR|SCR|QR)(?![A-Za-z])/, /(?:^|[^A-Za-z])(?:qatari?|omani?|yemeni?|irani?(?:an)?|seychell(?:es|ois))(?![A-Za-z])/i, LABEL_LINE],
    numbered: headed(/^s\.?r\.?$/),
    rewrite: NOT_MONEY,
  }),
  EGP: dot({
    explicit: /^(?:egp|e\u00a3|\u00a3e|l\.e\.?)$/, shared: /^le$/, weak: /^(?:le|Le)$/, symbol: /^(?:e\u00a3|\u00a3e|l\.?e\.?|\u00a3)$/,
    before: String.raw`EGP|E\u00a3|\u00a3E|L\.?E\.?|\u00a3`, behind: String.raw`EGP|E\u00a3|\u00a3E|L\.?E\.?|\u00a3`, words: 'only|onwards|per|adult|student|foreigners?|egyptians?|incl|inclusive|vat',
    scale: 'mn|bn|thousand', minor: `pt|p\\.?t\\.?|piast(?:er|re)s?|${QIRSH}`, note: ARABIC_SCALE,
    numbered: headed(/^le$/),
    // 仏語の日付（`5 MAI`・`1er mai`）と、月の名だけの行。`Mars 25 LE`・`Mai Tai` は数えない
    rival: [LABEL_LINE, /(?:^|[^A-Za-z])(?:GBP|UK)(?![A-Za-z])|sterling/i, new RegExp(`\\d(?:er)?${HS}+(?:mars|janvier|f[e\\u00e9]vrier|avril|mai|juin|juillet|ao[u\\u00fb]t|septembre|octobre|novembre|d[e\\u00e9]cembre)(?![${LETTER}])|^\\s*(?:janvier|f[e\\u00e9]vrier|avril|mai|juin|juillet|ao[u\\u00fb]t|septembre|octobre|novembre|d[e\\u00e9]cembre)(?:${HS}+\\d{2,4})?\\s*$`, 'i')],
    rewrite: NOT_MONEY,
  }),
};

export const STRICT: Readonly<Record<string, Strict>> = {
  CNY: {
    ...splitFields(/\u00a5|\uffe5|RMB|CNY/.source, /\u5143|\u5757|RMB|CNY/.source, /\u89d2|\u5206/.source,
      /\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff/.source, /\u4eba\u6c11\u5e01|\u4eba\u6c11\u5e63|\u5706|\u5713/.source),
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
    ...splitFields('RM|MYR', 'MYR|ringgit', 'sen'),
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
    ...splitFields(/\u20b1|PHP/.source, 'PHP|pesos?|piso', 'centavos?|sentimos?'),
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
    ...splitFields(/\u20b9|\u20a8|Rs\.?|INR/.source, 'INR|rupees?', 'paise|paisa'),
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
    ...splitFields(/\u20aa|ILS|NIS/.source, /\u20aa|ILS|NIS/.source, 'agorot|agora', /\u05d0-\u05ea/.source, /\u05e9["\u05f4]?\u05d7|\u05e9\u05e7\u05dc(?:\u05d9\u05dd)?/.source),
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
  TRY: comma({
    explicit: /^(?:\u20ba|tl|try|lira)$/, symbol: /^(?:\u20ba|tl|lira)$/, before: /\u20ba|TRY/.source, behind: /\u20ba|TL|TRY|lira/.source,
    scale: 'b[iİ]n|m[iİ]lyon|m[iİ]lyar|mn', minor: String.raw`kr\.?|kuruş|kurus`, heads: true, codeNeedsTwoDecimals: true,
  }),
  BRL: comma({
    explicit: /^(?:r\$|brl|reais)$/, symbol: /^(?:r\$|reais)$/, before: String.raw`R\$|BRL`, behind: 'BRL|reais',
    scale: 'mi|bi|mil|milhão|milhões|milhao|milhoes|bilhão|bilhões', minor: 'centavos?', heads: true,
  }),
  SEK: {
    ...comma({
      explicit: /^sek$/, shared: /^(?:kr\.?|kronor)$/, symbol: /^(?:kr\.?|kronor)$/, before: 'SEK', behind: String.raw`kr\.?|SEK|kronor`,
      scale: 'tusen|miljon|miljoner|miljard|miljarder|tkr|mnkr|mdkr|mkr|kkr|gkr', minor: 'öre', heads: false,
      plainTag: { mine: ['kr', 'krona', 'kronor', 'skr', 's\\.kr'], code: 'SEK', country: 'SE', dash: ':', plain: ['IS', 'DEN'] },
      rival: krRival('NOK|DKK|ISK', '[ndi]', `${NORWEGIAN}|${DANISH}|${ICELANDIC}`, 'NO|DK|IS'),
    }),
    colonDecimal: true,
    colonSplit: true,
  },
  NOK: comma({
    explicit: /^nok$/, shared: /^(?:kr\.?|kroner)$/, symbol: /^(?:kr\.?|kroner)$/, before: String.raw`kr\.?|NOK`, behind: String.raw`kr\.?|NOK|kroner`,
    scale: 'tusen|mill|million|millioner|milliard|milliarder|mrd', minor: 'øre', heads: true, colonSplit: true,
    plainTag: { mine: ['kr', 'krone', 'kroner', 'nkr', 'n\\.kr'], code: 'NOK', country: 'NO', dash: ',', plain: ['FRA', 'IS', 'DEN'] },
    rival: [...krRival('SEK|DKK|ISK', '[sdi]', `${SWEDISH}|${DANISH}|${ICELANDIC}`, 'SE|DK|IS'), COLON_KR],
  }),
  DKK: comma({
    explicit: /^dkk$/, shared: /^(?:kr\.?|kroner)$/, symbol: /^(?:kr\.?|kroner)$/, before: String.raw`kr\.?|DKK`, behind: String.raw`kr\.?|DKK|kroner`,
    scale: String.raw`tusind|mio|mia|million|millioner|milliard|milliarder|t\.? ?kr`, minor: 'øre', heads: true, colonSplit: true,
    plainTag: { mine: ['kr', 'krone', 'kroner', 'dkr', 'd\\.kr'], code: 'DKK', country: 'DK', dash: ',.', plain: ['FRA', 'IS'] },
    rival: [...krRival('SEK|NOK|ISK', '[sni]', `${SWEDISH}|${NORWEGIAN}|${ICELANDIC}`, 'SE|NO|IS'), COLON_KR],
  }),
  CZK: comma({
    explicit: /^(?:kč|kc|czk|korun)$/, symbol: /^(?:kč|kc|korun)$/, before: 'Kč|CZK', behind: 'Kč|Kc|CZK|korun',
    scale: 'tis|tisíc|tisíce|mil|milion|miliony|milionů|mld|miliarda|miliardy|miliard', minor: 'haléř|haléře|haléřů|hal', heads: true, colonSplit: true,
    plainTag: { mine: ['k\\u010d', 'kc', 'koruna', 'koruny', 'korun'], code: 'CZK', country: 'CZ', dash: ',' },
  }),
  PLN: comma({
    explicit: /^(?:zł|zl|pln|złoty|złote|złotych)$/, symbol: /^(?:zł|zl|złoty|złote|złotych)$/, before: 'PLN', behind: 'zł|zl|PLN|złoty|złote|złotych',
    scale: 'tys|tysiąc|tysiące|tysięcy|mln|milion|miliony|milionów|mld|miliard|miliardy|miliardów', minor: 'gr|grosz|grosze|groszy', heads: false,
    plainTag: { mine: ['z\\u0142', 'zl', 'z\\u0142oty', 'z\\u0142ote', 'z\\u0142otych', 'zloty', 'zlotych'], code: 'PLN', country: 'PL', dash: ',' },
  }),
  HUF: comma({
    explicit: /^(?:ft|huf|forint)$/, symbol: /^(?:ft|forint)$/, before: 'HUF', behind: 'Ft|HUF|forint', scale: 'ezer|millió|milliárd', heads: false, huf: true,
  }),
  ...UNIT4,
};
/** 1 リットルあたりの印（`R$ 5.899/L` は小数 3 桁の燃料の値段かもしれない。設計 単位 3 §5-6） */
const COMMA_PER_LITRE = new RegExp(`^${HS}*(?:/${HS}*|(?:o|por|pr\\.?|per|za|cada)${HS}+)(?:l|lt|ltr|litros?|litre|liter|litr)\\.?(?![${LETTER}\\d])`, 'i');
/** 単位 3 の頭の組の行：1〜6 桁か桁の区切りの在る数だけの行、数字＋区切りで終わる行 */
const COMMA_SPLIT_WHOLE = /^\s*(?:\d{1,6}|\d{1,3}(?:[.\s]\d{3})+)[.,\u00b7]?\s*$|\d[.,\u00b7]\s*$/;

/** 画面の全部の行から決める証拠 */
export type StrictScreen = {
  /** よその通貨が画面に在る */
  rival: boolean;
  /** 分かれた小数の下の行（前の印の整数の小数かもしれない） */
  splitCents: boolean;
  /** 4 桁までの数（コンマで終わってもよい）だけの行か、小数の印で終わる行（後ろの印の整数の頭かもしれない） */
  splitWhole: boolean;
  /** 数＋コロンで終わる行が在る（後ろの印の 2 桁の整数は、その数の小数かもしれない） */
  splitColon: boolean;
  /** 値段の側の証拠が在る（欄 `proof` の無い通貨はいつも真） */
  proof: boolean;
  /** 欄 `cents` に当たる行が在る（前・後ろのどちらの印の整数も確かにしない） */
  cents: boolean;
  /** 次の行との組で分かれた額の数字（その額だけ確かにしない） */
  broken: ReadonlySet<string>;
  /** ほかの通貨の印か他国の札が画面に在る（通貨名の無い横線の札を確かにしない） */
  otherMark: boolean;
  /** 通貨名の無い横線の札のうち、行で分かれた額の数字 */
  brokenDash: ReadonlySet<string>;
};

/** 数＋コロン（全角・小さい形も）で終わる行。下の行の 2 桁は、この数の小数かもしれない */
const COLON_END = /\d\s*[:\uff1a\ufe55]\s*$/;
/** 数＋コロンだけの行（`1:`）。桁の区切りがコロンに読まれた頭の組かもしれない */
const COLON_ONLY = /^\s*\d[\d.\s]*[:\uff1a\ufe55]\s*$/;

const KRONA = String.raw`(?:kr\.?|kronor|SEK)(?![A-Za-z\u00c0-\u024f])`;
/**
 * 単位 3：`19:90 kr` のコロンは小数（後ろに自分の印 `kr`・`kronor`・`SEK` が接し、前が `kl` でない時だけ）。
 * 後ろに数が続けば読まない（`kr. 140`・`kr/pers 140` の前は時刻）。続くのが自分の印の付いた同じ形の値段（`39:90 kr`）の時は読む
 */
const COLON_DECIMAL = new RegExp(`(^|[^:\\d])(\\d{1,3}(?:[ \\u00a0\\u2009\\u202f\\u3000]\\d{3})?|\\d{4,5}):(\\d{2})(?=${HS}?${KRONA}(?!\\.?${HS}*\\/${HS}*pers(?:on)?\\.?${HS}*\\d)(?:(?!\\.?${HS}*\\d)|(?=${HS}*\\d{1,5}:\\d{2}${HS}?${KRONA})))`, 'g');
export const colonAsDecimal = (line: string): string => line.replace(COLON_DECIMAL, (all, before: string, whole: string, cents: string, at: number) =>
  (/(?:^|[^a-z])kl\.?\s*$/i.test(line.slice(0, at + before.length)) ? all : `${before}${whole},${cents}`));

/** 行を読む前の書き直し（SEK のコロンの小数と、欄 `rewrite`）。読み取り・値札だけの行・画面の証拠が同じ物を使う */
export function rewriteLine(s: Strict | undefined, line: string): string {
  if (s === undefined) return line;
  const made = s.colonDecimal === true ? colonAsDecimal(line) : line;
  return (s.rewrite ?? []).reduce((text, [re, to]) => text.replace(re, to as string), made);
}

/** 品名と見る、続いた字 */
const ITEM_NAME = new RegExp(`[${LETTER}]{3}`);
/**
 * 値段の側の証拠。値段でない側の証拠の在る行は数えない。書き直す前の行で見る（`Fr. 12.–` が `12.00` になる前）。
 * メインは外貨の行を消した後の文で読むので、外貨の行にだけ在る値段でない側の証拠は届かず、メインだけ確かになる事が在る（メインは候補しか使わないので、そのまま）
 */
function hasProof(s: Strict, lines: readonly string[]): boolean {
  if (s.proof === undefined) return true;
  const { line: signs, row } = s.proof;
  const usable = lines.filter((line) => s.rivalLine?.test(line) !== true);
  if (usable.some((line) => signs.some((re) => re.test(line)))) return true;
  // 「品名＋額」で終わる、ちがう行が 2 つ以上
  const rows = usable.filter((line) => {
    const before = line.slice(0, Math.max(0, line.search(row)));
    return ITEM_NAME.test(before) && s.rivalBefore?.test(before) !== true
      && s.numbered?.before.test(before) !== true && s.numbered?.line.test(line) !== true && s.numbered?.anyLine?.test(line) !== true;
  });
  return new Set(rows.map((line) => line.trim())).size >= 2;
}

/** 横線の札を確かにしない画面：ほかの通貨・国の印が在る */
function foreignOnScreen(s: BareDash, lines: readonly string[]): boolean {
  const on = (re: RegExp) => lines.some((line) => re.test(line));
  const { others, away } = on(s.tagged) ? s.counted : s.loose;
  return others.some(on)
    // 横線の額が 2 つ以上ある画面は、ほかの国の札が行のどこに在っても
    || (lines.reduce((n, line) => n + (line.match(s.amount)?.length ?? 0), 0) > 1 && on(away))
    // 自分の形が 2 つ混ざる画面（別の行でも）
    || s.forms.filter(on).length > 1;
}

export function strictScreen(currency: string, lines: readonly string[]): StrictScreen {
  const s = STRICT[currency];
  if (s === undefined) return { rival: false, splitCents: false, splitWhole: false, splitColon: false, proof: true, cents: false, broken: new Set(), otherMark: false, brokenDash: new Set() };
  const comma = s.decimalMark !== undefined;
  const proof = hasProof(s, lines);
  // 横線の札の証拠は、書き直す前の行で見る（CHF の `12.–` が `12.00` になる前）
  const otherMark = s.bareDash !== undefined && foreignOnScreen(s.bareDash, lines);
  const brokenDash = s.bareDash === undefined ? new Set<string>() : bareDashBroken(s.bareDash, lines);
  // 書き直し（コロンの小数ほか）は、行の証拠を見る前にも掛ける（`Fotel 1`⏎`299:50 kr`）
  lines = lines.map((line) => rewriteLine(s, line));
  // 小数の印で終わる行（`¥12.`）の次の行も、小数の下の半分かもしれない
  const whole = comma ? COMMA_SPLIT_WHOLE : /^\s*\d{1,4},?\s*$|\d[.,\u00b7]\s*$/;
  return {
    rival: lines.some((line) => s.rival.some((re) => re.test(line))),
    splitCents: !comma && lines.some((line) => CENTS_LINE.test(line)),
    splitWhole: lines.some((line) => whole.test(line) || (s.colonSplit === true && COLON_ONLY.test(line))),
    splitColon: s.colonSplit === true && lines.some((line) => COLON_END.test(line)),
    proof,
    cents: s.cents !== undefined && lines.some((line) => s.cents!.test(line)),
    broken: s.nextLine === undefined ? new Set() : brokenDigits(s.nextLine, lines),
    otherMark,
    brokenDash,
  };
}

export type StrictAmount = {
  line: string;
  /** 自分の前の印と後ろの印（小文字。無ければ空） */
  prefix: string;
  suffix: string;
  /** 前の印の、書いてあったままの形 */
  rawPrefix: string;
  /** 後ろの印の、書いてあったままの形 */
  rawSuffix: string;
  /** 前の印（無ければ数）より前の文 */
  before: string;
  /** 数・後ろの印の次からの文 */
  rest: string;
  digits: string;
  /** 通貨名の無い横線の札（数に接した横線 1 本が、ただ 1 つの印） */
  bare?: boolean;
};

/** 通貨名の無い横線の札だけの条件。行の分かれ・国違いの `kr`・数の形など、残りの「候補だけ」の理由は `strictOk` が分け合う印と同じに掛ける */
function bareDashOk(a: StrictAmount, screen: StrictScreen): boolean {
  return !screen.otherMark && !screen.brokenDash.has(a.digits) && !BARE_DASH_LEFT.test(a.before) && !BARE_DASH_RIGHT.test(a.rest)
    && !BARE_DASH_NUMBERED.test(a.before) && !DATE_DIGITS.test(a.digits);
}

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
  const comma = s.decimalMark !== undefined;
  // 単位 3 は後ろの印も、書いてあったままの形で弱い印かを見る
  const marks = [s.weak.test(a.rawPrefix.trim()) ? '' : a.prefix, comma && s.weak.test(a.rawSuffix) ? '' : a.suffix].filter((mark) => mark !== '');
  const explicit = marks.some((mark) => s.explicit.test(mark));
  // 印が無い・弱い印だけ。通貨名の無い横線の札は、画面の証拠がそろえば分け合う印と同じに扱う（下の条件は全部掛ける）
  if (a.bare === true && !bareDashOk(a, screen)) return false;
  // 道路の番号（`the R27`・`off R101`・`Corner R44 & R304`）。1〜3 桁の整数だけ
  if (s.road && /^\d{1,3}$/.test(a.digits) && (s.road.before.test(a.before) || s.road.after.test(a.rest))) return false;
  if (!explicit && a.bare !== true && !marks.some((mark) => s.shared?.test(mark) === true)) return false;
  // まぎらわしい額は、値段の側の証拠が画面に在る時だけ
  if (!explicit && s.proof !== undefined && !screen.proof && s.proof.doubt.test(a.digits) && marks.every((mark) => s.proof!.mark.test(mark))) return false;
  if (!explicit) {
    // 小数 2 桁の額に `rivalDecimal` を掛ける通貨は、画面と行の証拠の代わりに、すぐ前の語だけを見る
    if (s.rivalDecimal !== undefined && /[.,]\d{2}$/.test(a.digits)) {
      if (s.rivalDecimal.test(a.before)) return false;
    } else if (screen.rival || s.rivalLine?.test(a.line) === true
      || s.rivalBefore?.test(a.before) === true || s.rivalAfter?.test(a.rest) === true) return false;
  }
  if (s.standard?.test(`${a.rawPrefix} ${a.digits}`) === true || s.dashTouching?.test(a.rest) === true) return false;
  // 行が分かれた画面。整数かどうかは、桁の区切りの記号で見る
  const whole = (comma ? /^\d+$|\.\d{3}$/ : /^\d+$|,\d{3}$/).test(a.digits);
  if (screen.broken.has(a.digits) || (whole && screen.cents)) return false;
  // 後ろの印だけの 2 桁の整数は、`29:` で終わる行の小数かもしれない
  if (a.prefix === '' && screen.splitColon && /^\d{2}$/.test(a.digits)) return false;
  if (comma) {
    // 後ろの印だけの額は、頭の組が別の行かもしれない（2 桁の整数と、頭の組が 3 桁の額）
    if (a.prefix === '' && screen.splitWhole && /^(?:\d{2}|\d{3}(?:\.\d{3})*(?:[.,]\d{2})?)$/.test(a.digits)) return false;
    if (s.token !== HUF_TOKEN && /\.\d{3}$/.test(a.digits) && COMMA_PER_LITRE.test(a.rest)) return false;
  } else if (whole && (a.prefix !== '' ? screen.splitCents : screen.splitWhole)) return false;
  // 点の小数でも `colonSplit` の通貨は、単位 3 と同じく、頭の組が 3 桁の後ろの印の額も（`1:`⏎`250.50 CHF`）
  else if (s.colonSplit === true && a.prefix === '' && screen.splitWhole && /^\d{3}(?:,\d{3})*(?:\.\d{2})?$/.test(a.digits)) return false;
  if (s.numbered && /^\d{1,3}$/.test(a.digits) && s.numbered.mark.test(a.prefix) && (s.numbered.before.test(a.before) || (a.digits.length < 3 && s.numbered.line.test(a.line)) || s.numbered.anyLine?.test(a.line) === true)) return false;
  // `₱ 1. Adobo` の 1 は、品の番号かもしれない
  if (/^\d{1,2}$/.test(a.digits) && /^\.\s+[A-Za-z]/.test(a.rest)) return false;
  if (s.scaleNear.test(a.rest) || s.scaleLeft?.test(a.before) === true) return false;
  if (!s.token.test(a.digits) || s.yearLike?.test(a.digits) === true) return false;
  if (s.codeNeedsTwoDecimals && marks.every((mark) => /^[a-z]{3}$/.test(mark)) && /^\d$|\.\d$/.test(a.digits)) return false;
  if (s.oneWay && !sameWay(s.oneWay, a.line)) return false;
  // `/`＋数字だけは、飾りの読み崩れかもしれない
  if (/^\/\s*\d+\s*$/.test(a.rest)) return false;
  if (comma) {
    // 単位 3：小数まで読めていれば右は閉じている。後ろの印の整数は、空白だけで数が続かなければよい
    if (!whole) return true;
    if (a.suffix !== '') return !/^[^\S\r\n]*\d/.test(a.rest) || s.nextAmount!.test(a.rest);
  }
  return END.test(a.rest) || COMMON_WORDS.test(a.rest) || s.follows.some((re) => re.test(a.rest));
}
