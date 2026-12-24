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
  /** 画面のどこかに在れば、分け合う印の額を確かにしない */
  rival: readonly RegExp[];
  /** 同じ行に在れば、分け合う印の額を確かにしない */
  rivalLine?: RegExp;
  /** この印の 3 桁までの整数は、直前が番号の見出しの語なら確かにしない */
  numbered?: { mark: RegExp; before: RegExp };
  /** コードだけが頼りの 1 桁の整数と小数 1 桁を確かにしない */
  codeNeedsTwoDecimals: boolean;
  /** 大きさの 1 文字（`M RM10`）：後ろに自分の印と数が続く */
  sizeNext: RegExp;
  /** 数の後ろに来てよい物（共通の形のほか） */
  follows: readonly RegExp[];
  /** 印の付いた数の後ろの飾り（値札だけの行・品名の掃除で消す。$1 は残す） */
  decoration: RegExp;
};

const HS = String.raw`[^\S\r\n]`;
/** 千の位にコンマを書き、小数も普通に書く通貨：区切りの無い 4 桁以上の整数は、小数点が落ちた読みと区別できない */
const SHORT_OR_GROUPED = /^(?:[1-9]\d{0,2}|(?:0|[1-9]\d{0,4})\.\d{1,2}|[1-9]\d{0,2}(?:,\d{3})+(?:\.\d{2})?)$/;
/** 共通：行の終わり・括弧・句読点・`/`＋単位・空白か行の終わりが続く横線 */
const END = /^[^\S\r\n]*(?:$|[()\[\]{}\uff08\uff09\u3010\u3011\u300d\u300f!\uff01?\uff1f,\uff0c\u3001\u3002;\uff1b:\uff1a|\u00b7\u2022*\uff0a+\uff0b=.~]|\/[^\S\r\n]*(?:$|[-\u2013\u2014=]|\d{0,4}[^\S\r\n]*[A-Za-z\u4e00-\u9fff])|[-\u2013\u2014](?=[^\S\r\n]|$))/;
const COMMON_WORDS = /^[^\S\r\n]*(?:each|ea|only|nett?|per|up|off|plus|kg|g|pc|pcs|lb)(?![A-Za-z])/i;

/** `extra`＝飾りを消す時だけ見る前の印（弱い印） */
type Own = { before: string; behind: string; words: string; extra?: string };

/** 自分の印と通貨の語から、通貨ごとの正規表現を 1 回だけ作る */
const own = ({ before, behind, words, extra }: Own): Pick<Strict, 'sizeNext' | 'follows' | 'decoration'> => ({
  sizeNext: new RegExp(`^${HS}+[a-z]${HS}*[:\\uff1a\\-\\u2013\\u2014]?${HS}*(?:${before})${HS}?\\d`, 'i'),
  follows: [
    new RegExp(`^${HS}*(?:${words})(?![A-Za-z])`, 'i'),
    // 語（数字を含まない 24 字まで）＋自分の印の付いた次の額。範囲の後ろの側（`₱85 - ₱120`）もここ
    new RegExp(`^${HS}*(?:[/|\\u30fb\\u00b7,\\uff0c\\u3001]${HS}*)?(?:[^\\d\\r\\n]{0,24}[^A-Za-z\\d\\r\\n])?(?:${before})${HS}?\\d`, 'i'),
    new RegExp(`^${HS}*(?:[/|\\u30fb\\u00b7,\\uff0c\\u3001]${HS}*)?[^\\d\\r\\n]{0,24}\\d[\\d.,]*${HS}?(?:${behind})(?![A-Za-z])`, 'i'),
  ],
  decoration: new RegExp(
    `((?:(?:^|[^A-Za-z])(?:${extra ? `${before}|${extra}` : before})${HS}?\\d[\\d.,]*|\\d[\\d.,]*${HS}?(?:${behind})))${HS}?(?:only(?![A-Za-z])|\\+\\+|\\/[-=](?!\\d)|\\/${HS}?\\d{0,4}${HS}?(?:kg|g|kilo|pax|head|pcs?|pack|unit)(?![A-Za-z]))`, 'gi',
  ),
});

export const STRICT: Readonly<Record<string, Strict>> = {
  MYR: {
    explicit: /^(?:rm|myr|ringgit)$/,
    // `Rm` は部屋の略
    weak: /^Rm$/,
    weakNeedsTwoDigits: false,
    symbol: /^(?:rm|ringgit)$/,
    token: SHORT_OR_GROUPED,
    scale: /^[^\S\r\n]*(?:juta|jt|ribu|rb|ratus|puluh|bilion|trilion|mil|m(?=[^\S\r\n]*(?:$|[^\sA-Za-z])))(?![A-Za-z])/i,
    minor: /(?:^|\d)[^\S\r\n]*sen(?![A-Za-z])/i,
    note: /RM[^\S\r\n]*['\u2019\u2018][^\S\r\n]?000|RM[^\S\r\n]*(?:juta|ribu|million|billion|mil)(?![A-Za-z])|(?:^|[^A-Za-z])(?:in|dalam)[^\S\r\n]+(?:RM[^\S\r\n]*)?(?:thousands?|millions?|ribu(?:an)?|juta)(?![A-Za-z])/i,
    rival: [],
    // `RM 101`（部屋）・`RM750`（品番）は値段と形が同じ（設計 §13-3 の案 C）
    numbered: { mark: /^rm$/, before: /(?:^|[^A-Za-z])(?:room|bilik|meeting|exam|aras|level|tingkat|model|no|siri|kod|code)[^\S\r\n]*[.:#\-\uff1a]?[^\S\r\n]*$/i },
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
    note: /[\u20b1P][^\S\r\n]*['\u2019\u2018][^\S\r\n]?000|(?:\u20b1|PHP|pesos?)[^\S\r\n]*(?:in[^\S\r\n]+)?(?:thousands?|millions?|mn)(?![A-Za-z])|(?:^|[^A-Za-z])in[^\S\r\n]+(?:php[^\S\r\n]+|\u20b1[^\S\r\n]*|pesos?[^\S\r\n]+)?(?:thousands?|millions?)(?![A-Za-z])/i,
    // コードは大文字だけ。地名は画面全体の証拠にしない（国の形容詞は使う）
    rival: [
      /(?:^|[^A-Za-z])(?:MXN|COP|ARS|CLP|CUP|DOP|UYU)(?![A-Za-z])/,
      /(?:^|[^A-Za-z])(?:mexican[oa]?s?|mexicaine?s?|colombian[oa]?s?|argentin(?:e|ian|[oa])s?|chilean[oa]?s?|cuban[oa]?s?|dominican[oa]?s?|uruguay(?:an|[oa])s?)(?![A-Za-z])/i,
    ],
    // 同じ行の国名と、別の数に付いた `PHP`
    rivalLine: /(?:^|[^A-Za-z])(?:m[e\u00e9]xico|colombia|argentina|cuba|uruguay|rep[u\u00fa]blica dominicana)(?![A-Za-z])|(?:^|[^A-Za-z])PHP[^\S\r\n]?\d|\d[^\S\r\n]?PHP(?![A-Za-z])/i,
    codeNeedsTwoDecimals: true,
    ...own({ before: '\u20b1|PHP', behind: 'PHP|pesos?|piso', words: 'lang|lamang|kada', extra: 'P' }),
  },
};

/** 画面の全部の行から決める証拠 */
export type StrictScreen = {
  /** よその通貨が画面に在る */
  rival: boolean;
  /** 2 桁だけの行（前の印の整数の小数かもしれない） */
  splitCents: boolean;
  /** 4 桁までの数だけの行（後ろの印の整数の頭かもしれない） */
  splitWhole: boolean;
};

export function strictScreen(currency: string, lines: readonly string[]): StrictScreen {
  const s = STRICT[currency];
  if (s === undefined) return { rival: false, splitCents: false, splitWhole: false };
  return {
    rival: lines.some((line) => s.rival.some((re) => re.test(line))),
    splitCents: lines.some((line) => /^\s*\d{2}\s*$/.test(line)),
    splitWhole: lines.some((line) => /^\s*\d{1,4}\s*$/.test(line)),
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

/** 単位 2 の条件を全部満たす。表に無い通貨はいつも真 */
export function strictOk(currency: string, a: StrictAmount, screen: StrictScreen): boolean {
  const s = STRICT[currency];
  if (s === undefined) return true;
  const marks = [s.weak.test(a.rawPrefix) ? '' : a.prefix, a.suffix].filter((mark) => mark !== '');
  const explicit = marks.some((mark) => s.explicit.test(mark));
  // 印が無い・弱い印だけ
  if (!explicit && !marks.some((mark) => s.shared?.test(mark) === true)) return false;
  if (!explicit && (screen.rival || s.rivalLine?.test(a.line) === true)) return false;
  // 小数が別の行に分かれた画面の整数
  if (/^\d+$|,\d{3}$/.test(a.digits) && (a.prefix !== '' ? screen.splitCents : screen.splitWhole)) return false;
  if (s.numbered && /^\d{1,3}$/.test(a.digits) && s.numbered.mark.test(a.prefix) && s.numbered.before.test(a.before)) return false;
  if (!s.token.test(a.digits)) return false;
  if (s.codeNeedsTwoDecimals && marks.every((mark) => /^[a-z]{3}$/.test(mark)) && /^\d$|\.\d$/.test(a.digits)) return false;
  // `/`＋数字だけは、飾りの読み崩れかもしれない
  if (/^\/\s*\d+\s*$/.test(a.rest)) return false;
  return END.test(a.rest) || COMMON_WORDS.test(a.rest) || s.follows.some((re) => re.test(a.rest));
}
