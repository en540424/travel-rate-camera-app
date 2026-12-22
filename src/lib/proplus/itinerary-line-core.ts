/**
 * PP-09-A：旅程の 1 行から、日付の候補（年・月・日・n 日目・曜日）と時刻の候補を 1 回で読み取る（純粋関数。import なし）。
 * 判定はしない（AI の答えとの照らし合わせは `itinerary-draft-core`）。
 *
 * 読んだ所は塞いで次の形に渡す（同じ数字を 2 回使わない）。順：URL・電話・単位つきの数 → 曜日 → 年つきの日付と「N月N日」→ 時刻 →
 * 月の名前の日付 → `/`・`.` の日付 → n 日目・日だけ。
 * 語の表は正規表現リテラルの `.source` で持つ（画面に出ない言葉。直書きの検査の対象外）。
 */

export type MonthDay = { m: number; d: number };

export type DateCandidate = {
  /** 読み方。`/`・`.` の 2 つの数は両方の並び。月が書いていない日だけの形は m=0 */
  readings: MonthDay[];
  /** 0＝年なし */
  year: number;
  /** 行の頭にある（見出しらしい） */
  atStart: boolean;
  /** 「Dia 6」「วันที่ 6」のように、6 日とも 6 日目とも読める */
  alsoNth: boolean;
};

export type TimeCandidate = {
  /** `HH:MM`（24 時間） */
  value: string;
  /** 時刻の印（`:`・時・am・Uhr など）がある。4 桁の数だけの物は false */
  strong: boolean;
  /** 前の時刻からの範囲の終わり（`10:00-12:00` の 12:00） */
  rangeEnd: boolean;
  /** 「翌」「+1」などが付く */
  nextDay: boolean;
  /** 午前か午後かを行の形から決められない（`3:00-5:00pm` の 3:00・行の頭の `PM:`） */
  doubt: boolean;
  /** 同じ行の前に、これより遅い時刻がある（日をまたいだかもしれない） */
  wraps: boolean;
};

export type LineRead = {
  dates: DateCandidate[];
  nth: { n: number; atStart: boolean }[];
  /** 0＝日曜。書いていなければ null */
  weekday: number | null;
  /** 日付らしいが読めない語（序数の語・「翌日」だけの行など）。前の日付を確かめた事にしない */
  unknown: boolean;
  era: boolean;
  /** 「January 2027」「2027年1月」のような月だけの見出し */
  monthHeading: { year: number; month: number; atStart: boolean } | null;
  /** 日付か n 日目だけの行（読める字がほかに残らない） */
  bare: boolean;
  times: TimeCandidate[];
  /** 翌日を指す語がある */
  nextDayWord: boolean;
  /** 矢印・着・arr と地名らしい語がある（時差をまたぐ移動かもしれない） */
  travel: boolean;
};

/** 読む長さの上限（NFKC で伸びた後）。超える行は読めない行にする */
export const LINE_READ_MAX = 2500;

const THAI_ZERO = 0x0e50;

/** 全角・タイの数字・大小・空白をそろえる。`º`・`ª` は NFKC の前に点にする（NFKC は o・a に変える） */
export function fold(line: string): string {
  return line.replace(/[º°ª]/g, '.').normalize('NFKC').toLowerCase()
    // NFKC はタイ語の SARA AM を 2 文字に分けるので戻す
    .replace(/\u0e4d\u0e32/g, '\u0e33')
    .replace(/[\u0e50-\u0e59]/g, (c) => String(c.charCodeAt(0) - THAI_ZERO))
    .replace(/[\s\u00a7]+/g, ' ');
}

// ─── 語の表 ──────────────────────────────────────────────────────────────────────

const MONTHS: readonly string[] = [
  /january|jan|enero|ene|janvier|janv|januar|jänner|janeiro|januari|gennaio|ม\.?ค\.?|มกราคม/.source,
  /february|feb|febr|pebruari|febrero|février|févr|fév|februar|fevereiro|fev|februari|febbraio|ก\.?พ\.?|กุมภาพันธ์/.source,
  /march|mar|marzo|mars|märz|mär|mrz|março|maret|มี\.?ค\.?|มีนาคม/.source,
  /april|apr|abril|abr|avril|avr|aprile|เม\.?ย\.?|เมษายน/.source,
  /may|mayo|mai|maio|mei|maggio|พ\.?ค\.?|พฤษภาคม/.source,
  /june|jun|junio|juin|juni|junho|giugno|มิ\.?ย\.?|มิถุนายน/.source,
  /july|jul|julio|juillet|juill|juil|juli|julho|luglio|ก\.?ค\.?|กรกฎาคม/.source,
  /august|aug|agosto|ago|août|aout|agustus|agt|agu|ส\.?ค\.?|สิงหาคม/.source,
  /september|sept|sep|septiembre|setiembre|septembre|setembro|settembre|ก\.?ย\.?|กันยายน/.source,
  /october|oct|octubre|octobre|oktober|okt|outubro|ottobre|ต\.?ค\.?|ตุลาคม/.source,
  /november|nov|nop|noviembre|novembre|novembro|พ\.?ย\.?|พฤศจิกายน/.source,
  /december|dec|diciembre|dic|décembre|déc|dezember|dez|dezembro|desember|dicembre|ธ\.?ค\.?|ธันวาคม/.source,
];
/** 数の後ろだけで月と読む短い語（`set 2 menu`・`out 5` を月にしない） */
const DAY_FIRST_ONLY: readonly [string, number][] = [['mag', 5], ['giu', 6], ['lug', 7], ['set', 9], ['out', 10], ['ott', 10], ['des', 12], ['gen', 1]];

const byLength = (words: string[]) => words.sort((a, b) => b.length - a.length).join('|');
const ALL_MONTHS = MONTHS.flatMap((s) => s.split('|'));
const MONTH_FIRST = byLength([...ALL_MONTHS]);
const MONTH_AFTER = byLength([...ALL_MONTHS, ...DAY_FIRST_ONLY.map(([w]) => w)]);
const MONTH_TABLE = MONTHS.map((s) => new RegExp(`^(?:${s})$`));

function monthNumber(word: string): number {
  const i = MONTH_TABLE.findIndex((re) => re.test(word));
  return i >= 0 ? i + 1 : DAY_FIRST_ONLY.find(([w]) => w === word)?.[1] ?? 0;
}

const LETTER = /a-z\u00df-\u00f6\u00f8-\u024f\u1e00-\u1eff/.source;

/** n 日目を語で書く形（曜日より先に読む：`Ngày thứ hai` は 2 日目で、月曜ではない） */
const NTH_WORDS: readonly [RegExp, number][] = [1, 2, 3, 4, 5].map((n) => [new RegExp([
  /初日|首日|첫째\s?날|첫\s?날|วันแรก|first day|primer día|primo giorno|premier jour|1er jour|erster tag|hari pertama|ngày thứ nhất|primeiro dia/.source,
  /둘째\s?날|วันที่สอง|second day|segundo día|secondo giorno|deuxième jour|zweiter tag|hari kedua|ngày thứ hai|segundo dia/.source,
  /셋째\s?날|วันที่สาม|third day|tercer día|terzo giorno|troisième jour|dritter tag|hari ketiga|ngày thứ ba|terceiro dia/.source,
  /넷째\s?날|วันที่สี่|fourth day|cuarto día|quarto giorno|quatrième jour|vierter tag|hari keempat|ngày thứ tư|quarto dia/.source,
  /다섯째\s?날|วันที่ห้า|fifth day|quinto día|quinto giorno|cinquième jour|fünfter tag|hari kelima|ngày thứ năm|quinto dia/.source,
][n - 1], 'g'), n]);

const EN_NUMBERS = /one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty/.source.split('|');
const EN_NUMBER = byLength([...EN_NUMBERS]);
const numberOf = (s: string): number => (EN_NUMBERS.includes(s) ? EN_NUMBERS.indexOf(s) + 1 : Number(s));

/** 曜日。括弧の中の 1 字と、周・星期・曜・요일 の形（0＝日曜） */
const BRACKET_DAYS: readonly string[] = [/日月火水木金土/.source, /일월화수목금토/.source, /日一二三四五六/.source];
const WEEKDAY_NAMES: readonly string[] = [
  /sunday|domingo|dimanche|sonntag|domenica|วันอาทิตย์|chủ nhật/.source,
  /monday|lunes|lundi|montag|lunedì|segunda-feira|senin|วันจันทร์|thứ hai/.source,
  /tuesday|martes|mardi|dienstag|martedì|terça-feira|terça|selasa|วันอังคาร|thứ ba/.source,
  /wednesday|miércoles|mercredi|mittwoch|mercoledì|quarta-feira|quarta|rabu|วันพุธ|thứ tư/.source,
  /thursday|jueves|jeudi|donnerstag|giovedì|quinta-feira|kamis|วันพฤหัสบดี|วันพฤหัส|thứ năm/.source,
  /friday|viernes|vendredi|freitag|venerdì|sexta-feira|jumat|วันศุกร์|thứ sáu/.source,
  /saturday|sábado|samedi|samstag|sonnabend|sabato|sabtu|วันเสาร์|thứ bảy/.source,
];
/** 短い曜日は、後ろに日付がある時だけ */
const WEEKDAY_SHORT: readonly string[] = [
  /sun|dom|dim|so/.source, /mon|lun|seg|mo/.source, /tue|mar|ter|di/.source, /wed|mié|mer|qua|mi/.source,
  /thu|jue|jeu|gio|qui|do/.source, /fri|vie|ven|sex|fr/.source, /sat|sáb|sam|sab|sa/.source,
];

const UNIT = /(?:名様?|人|泊|박|円|元|원|บาท|号線|号线|號線|号出口|號出口|番出口|出口|番線|号館|号室|号车|号車|番|口|階|층|km|kg|m(?![a-z\u00df-\u024f])|cm|yen|thb|usd|eur|%|stars?|★|日間|日券|일간|days?(?![a-z])|nights?|pax|people|persons?|hours?|hrs?|時間|시간|小时)/.source;

// ─── 読み取り ────────────────────────────────────────────────────────────────────

const validMonthDay = (m: number, d: number) => m >= 0 && m <= 12 && d >= 1 && d <= 31;
const clock = (h: number, mi: number): string | null => (h <= 23 && mi <= 59 ? `${String(h).padStart(2, '0')}:${String(mi).padStart(2, '0')}` : null);
/** 前に読める字が無い（記号と、塞いだ所だけ） */
const HEAD_ONLY = /^[^0-9a-z\u00df-\u024f\u0e00-\u0e7f\u1e00-\u1eff\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7a3]*$/;

/**
 * 時間帯の語（13 言語）。12 時間の書き方を 24 時間に直す向きは 4 つ。
 * am＝朝／noon＝昼（1〜5 時は午後）／pm＝午後・夕方／night＝夜・深夜（6〜11 時は午後、0〜5 時と 12 時はどの日か決まらない）。
 */
type DayPart = 'am' | 'noon' | 'pm' | 'night';
const DAY_PARTS: readonly { part: DayPart; before?: RegExp; after?: RegExp }[] = [
  {
    part: 'am',
    before: /(?:朝|午前|上午|早上|早晨|清晨|오전|아침)\s*(?:の\s*|的\s*)?$/,
    after: /^\s*(?:a\.?m\.?(?![a-z])(?!\s*(?:vormittag|morgen|abend|nachmittag|mittag|nächsten|folgenden))|in the morning|de la mañana|du matin|morgens|vormittags|da manhã|di mattina|del mattino|sáng|pagi|(?:ตอน)?เช้า)/,
  },
  {
    part: 'noon',
    before: /(?:昼|中午|점심|낮)\s*(?:の\s*|的\s*)?$/,
    after: /^\s*(?:siang|trưa|mittags)/,
  },
  {
    part: 'pm',
    before: /(?:午後|午后|下午|오후|夕方|夕|傍晚|저녁|บ่าย)\s*(?:の\s*|的\s*)?$/,
    after: /^\s*(?:p\.?m\.?(?![a-z])|in the (?:afternoon|evening)|de la tarde|de l'après-midi|du soir|nachmittags|abends|da tarde|del pomeriggio|di sera|chiều|tối|sore|(?:ตอน)?เย็น)/,
  },
  {
    part: 'night',
    before: /(?:深夜|夜中|夜|晚上|晚|밤)\s*(?:の\s*|的\s*)?$/,
    after: /^\s*(?:at night|de la noche|de la nuit|nachts|da noite|di notte|đêm|malam|กลางคืน)/,
  },
];
/** 24 時間に直す。どの日の何時か決まらない時は null */
function hourIn(part: DayPart, h: number): number | null {
  if (h > 12) return h;
  if (part === 'am') return h === 12 ? 0 : h;
  if (part === 'noon') return h >= 1 && h <= 5 ? h + 12 : h;
  if (part === 'pm') return h < 12 ? h + 12 : h;
  if (h <= 5 || h === 12) return null;
  return h + 12;
}
const NEXT_BEFORE = /(?:翌(?:日|朝)?の?(?:朝|早朝)?\s*|다음\s?날\s*|익일\s*|次日\s*|隔天\s*|next day\s*)$/;
const NEXT_AFTER = /^\s*,?\s*(?:\(\s*\+\s?1\s*(?:day|日)?\s*\)|\+\s?1(?!\d)|\(?(?:the )?next (?:day|morning)|(?:le )?lendemain|am nächsten tag|hôm sau|keesokan harinya|วันรุ่งขึ้น)/;
const NEXT_DAY_WORD = /翌|다음\s?날|익일|次日|隔天|next day|next morning|hôm sau|keesokan harinya|วันรุ่งขึ้น|\+\s?1(?!\d)|ngày hôm sau|วันถัดไป|besok|día siguiente|lendemain|folgetag|nächsten tag|dia seguinte|giorno dopo/;
const RANGE_BETWEEN = /^\s*(?:[-–—~〜～]|to|until|まで|から|至|bis|au|al|ถึง|đến|sampai|a|à)\s*(?:翌朝?日?の?\s*|다음\s?날\s*|次日\s*|next day\s*)?$/;
const ARROW_OR_ARRIVAL = /→|->|⇒|➡|▶|着|到着|도착|抵达|抵達|(?:^|[^a-z])arr(?:ives?|ival)?(?![a-z])|ankunft|arrivée|llegada|chegada|arrivo|(?:^|[^a-z])tiba(?![a-z])/;

/** 日付の書いていない見出し（最終日・元日など）。読めた日付の無い行にあれば、読めない日付とみなす */
const UNREADABLE_DAY = /最終日|最后一天|最後一天|마지막\s?날|last day|final day|dernier jour|letzter tag|último d[ií]a|ultimo giorno|วันสุดท้าย|ngày cuối|hari terakhir|元旦|大晦日|new year'?s (?:day|eve)|christmas/;
/** 日だけの序数（`The 6th`）と、短い曜日だけの行 */
const BARE_ORDINAL = /^[^0-9a-z]*(?:(?:on )?(?:sat|sun|mon|tue|wed|thu|fri)?[a-z]*\s*the )?\d{1,2}(?:st|nd|rd|th)[^0-9a-z]*(?:\([a-z]+\))?[^0-9a-z]*$/;
const BARE_WEEKDAY = /^[^0-9a-z\u00df-\u024f]*(?:sun|mon|tue|wed|thu|fri|sat|mi|mer|mié)\.?[^0-9a-z\u00df-\u024f]*$/;
const READABLE_LETTER = /[a-z\u00df-\u024f\u0e00-\u0e7f\u1e00-\u1eff\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7a3]/;

const KANJI_DIGITS = /一二三四五六七八九/.source;
function kanjiValue(run: string): string {
  const parts = run.split(/十/);
  const digit = (s: string) => (s === '' ? 0 : KANJI_DIGITS.indexOf(s) + 1);
  if (parts.length === 1) return run.length === 1 ? String(digit(run)) : run;
  if (parts.length !== 2 || parts[0].length > 1 || parts[1].length > 1) return run;
  return String((digit(parts[0]) || 1) * 10 + digit(parts[1]));
}

export function readLine(line: string): LineRead {
  const out: LineRead = {
    dates: [], nth: [], weekday: null, unknown: false, era: false, monthHeading: null, bare: false, times: [], nextDayWord: false, travel: false,
  };
  const folded = fold(line);
  if (folded.length > LINE_READ_MAX) return { ...out, unknown: true };
  // 月・日・号・天の前と、第の後ろの漢数字
  const text = folded.replace(/[一二三四五六七八九十]{1,3}(?=\s*[月日号號天])/g, kanjiValue)
    .replace(/(第\s*)([一二三四五六七八九十]{1,3})/g, (_, lead, run) => `${lead}${kanjiValue(run)}`);
  let s = text;
  /** 当たった所を塞ぐ。`use` が false を返したら塞がない。`keep` は当たりの頭の区切りの字数 */
  const eat = (re: RegExp, use?: (m: string[], at: number, end: number) => boolean | void) => {
    s = s.replace(re, (...args) => {
      const groups = args.slice(0, -2).map((g) => g ?? '') as string[];
      const offset = args[args.length - 2] as number;
      const [all, lead = ''] = groups;
      if (use && use(groups.slice(2), offset + lead.length, offset + all.length) === false) return all;
      return lead + '\u00a7'.repeat(all.length - lead.length);
    });
  };
  /** 第 1 の括弧が区切り（塞がない）、第 2 以降が中身の正規表現を作る */
  const re = (body: string, lead = '') => new RegExp(`(${lead})(?:${body})`, 'g');
  const head = (at: number) => HEAD_ONLY.test(s.slice(0, at));
  const addDate = (readings: MonthDay[], year: number, at: number, alsoNth = false) => {
    const ok = readings.filter((r) => validMonthDay(r.m, r.d));
    if (ok.length > 0) out.dates.push({ readings: ok, year, atStart: head(at), alsoNth });
    else out.unknown = true;
  };

  out.era = /(?:令和|平成|昭和|民國|民国)\s*[\d元一二三四五六七八九十]|檀紀|佛曆|佛历|พ\.\s*ศ|(?:^|[^a-z0-9])r\d{1,2}[./]\d{1,2}[./]\d{1,2}/.test(text);
  out.nextDayWord = NEXT_DAY_WORD.test(text);
  out.travel = ARROW_OR_ARRIVAL.test(text) && /[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7a3\u0e00-\u0e7f]|[a-z]{3}/.test(text);

  // 1. URL・電話・単位つきの数
  eat(re(/(?:https?:\/\/|www\.|(?:maps\.)?google\.[a-z.]+\/)\S*/.source));
  eat(re(/(?:tel|phone|電話|전화|โทร)[.:]?\s*\+?[\d\-() ]{6,}/.source));
  eat(re(/0\d{1,3}-\d{1,4}-\d{3,4}(?!\d)/.source, /^|\D/.source));
  eat(re(/\d{1,3}\s*(?:泊\s*\d{1,3}\s*日|박\s*\d{1,3}\s*일)/.source));
  eat(re(`(?:\\d{1,6}(?:[.,]\\d{1,3})?\\s*[-–~/]\\s*)?\\d{1,6}(?:[.,]\\d{1,3})?\\s*${UNIT}`, /^|[^\d.]/.source));
  eat(re(/(?:gate|room|seat|exit|platform|line|terminal|mrt|bts|floor|no\.|#|¥|\$|€|₩|฿|ประตู|ห้อง)\s*[a-z]?\d{1,6}(?:\s*[-–~]\s*\d{1,6})?/.source, /^|[^a-z]/.source));
  eat(re(/24\/7/.source, /^|\D/.source));

  // 2. n 日目の語・曜日
  for (const [words, n] of NTH_WORDS) eat(re(words.source), (_, at) => { out.nth.push({ n, atStart: head(at) }); });
  const weekday = (index: number) => { out.weekday = index; };
  BRACKET_DAYS.forEach((table, i) => {
    const open = i === 0 ? /\(\s*([日月火水木金土])\s*(?:曜日?)?\s*\)/ : i === 1 ? /\(\s*([일월화수목금토])(?:요일)?\s*\)/ : /\(\s*([日一二三四五六])\s*\)/;
    eat(re(open.source), ([c]) => weekday(table.indexOf(c)));
  });
  eat(re(/(?:周|週|星期|礼拜|禮拜)\s*([一二三四五六日天])/.source), ([c]) => weekday(c === /天/.source ? 0 : BRACKET_DAYS[2].indexOf(c)));
  eat(re(/([일월화수목금토])요일/.source), ([c]) => weekday(BRACKET_DAYS[1].indexOf(c)));
  eat(re(/([日月火水木金土])曜日?/.source), ([c]) => weekday(BRACKET_DAYS[0].indexOf(c)));
  eat(re(/\(\s*(sun|mon|tue|wed|thu|fri|sat)[a-z]{0,6}\.?\s*\)/.source), ([name]) => weekday(/sun|mon|tue|wed|thu|fri|sat/.source.split('|').indexOf(name)));
  const dateAhead = `(?=[.,]?\\s*(?:\\d{1,2}\\s*[/.]\\s*\\d|\\d{1,2}(?:st|nd|rd|th|er|\\.)?\\s*(?:de\\s+|di\\s+)?(?:${MONTH_AFTER})|(?:${MONTH_FIRST})\\.?\\s*\\d))`;
  WEEKDAY_NAMES.forEach((names, i) => eat(re(`(?:${names})(?![${LETTER}])[.,]?`, `^|[^${LETTER}]`), () => weekday(i)));
  WEEKDAY_SHORT.forEach((names, i) => eat(re(`(?:${names})${dateAhead}[.,]?`, `^|[^${LETTER}]`), () => weekday(i)));
  eat(re(`(?:sun|mon|tue|wed|thu|fri|sat)\\.?(?=\\s*\\d{1,2}(?!\\d|:\\d))`, `^|[^${LETTER}]`), (_, at) => weekday(/sun|mon|tue|wed|thu|fri|sat/.source.split('|').indexOf(text.slice(at, at + 3))));

  // 3. 年つきの日付と「N月N日」
  eat(re(/(\d{4})\s*[-./年년]\s*(\d{1,2})\s*[-./月월]\s*(\d{1,2})(?!\d)\s*[日일号號]?/.source, /^|[^\d]/.source), ([y, m, d], at) => addDate([{ m: +m, d: +d }], +y, at));
  eat(re(/(\d{1,2})\s*([./-])\s*(\d{1,2})\s*[./-]\s*(\d{4})(?!\d)/.source, /^|[^\d]/.source), ([a, , b, y], at) => addDate([{ m: +a, d: +b }, { m: +b, d: +a }], +y, at));
  eat(re(/(\d{1,2})([./])(\d{1,2})\2(\d{2})(?![\d:])/.source, /^|[^\d]/.source), ([a, , b, y], at) => addDate([{ m: +a, d: +b }, { m: +b, d: +a }], 2000 + Number(y), at));
  eat(re(/(?:(\d{4})\s*[年년]\s*)?(\d{1,2})\s*[月월]\s*(\d{1,2})\s*[日일号號]?/.source), ([y, m, d], at) => addDate([{ m: +m, d: +d }], Number(y), at));
  eat(re(/(\d{1,2})\s*tháng\s*(\d{1,2})(?:\s*năm\s*(\d{4}))?/.source), ([d, m, y], at) => addDate([{ m: +m, d: +d }], Number(y), at));
  eat(re(/(\d{4})\s*[年년]\s*(\d{1,2})\s*[月월]/.source), ([y, m], at) => { out.monthHeading = { year: +y, month: +m, atStart: head(at) }; });

  // 4. 時刻
  /** `h` が null は、時刻は書いてあるが決められない（`夜1時`） */
  const found: { at: number; end: number; h: number | null; mi: number; raw: number; part: DayPart | undefined }[] = [];
  const time = (h: number, mi: number, at: number, end: number, fixed = false) => {
    let hour: number | null = h;
    let part: DayPart | undefined;
    const before = text.slice(Math.max(0, at - 8), at);
    const after = text.slice(end, end + 24);
    const own = text.slice(at, end);
    if (!fixed) {
      // 後ろの語を先に見る（`晚上8点` のように前にある言語と、`8 de la noche` のように後ろにある言語）
      const word = DAY_PARTS.find((p) => p.before?.test(before)) ?? DAY_PARTS.find((p) => p.after?.test(after));
      part = /p\.?m\.?$/.test(own) ? 'pm' : /a\.?m\.?$/.test(own) ? 'am' : word?.part;
      if (part !== undefined) hour = hourIn(part, h);
    }
    found.push({ at, end, h: hour, mi, raw: h, part });
  };
  eat(re(/บ่าย\s*(\d{1,2})(?:\s*โมง)?/.source), ([h], at, end) => time(+h < 12 ? +h + 12 : +h, 0, at, end, true));
  eat(re(/(\d)\s*ทุ่ม/.source), ([h], at, end) => time(18 + Number(h), 0, at, end, true));
  eat(re(/(\d{1,2})\s*โมง(?:\s*เย็น)?/.source), ([h], at, end) => time(/เย็น/.test(text.slice(at, end)) && +h < 12 ? +h + 12 : +h, 0, at, end));
  eat(re(/เที่ยง(?!คืน)/.source), (_, at, end) => time(12, 0, at, end, true));
  eat(re(/(?<![a-z])noon(?![a-z])|正午|정오|mediod[ií]a(?![a-z])/.source), (_, at, end) => time(12, 0, at, end, true));
  eat(re(/(\d{1,2})\s*[:h]\s*([0-5]\d)(?!\d)(?:\s*[ap]\.?m\.?(?![a-z])(?!\s*(?:nächsten|folgenden)))?/.source, /^|[^\d]/.source), ([h, m], at, end) => time(+h, +m, at, end));
  eat(re(/(\d{1,2})\s*[时時点點](?![間间])\s*(?:([0-5]?\d)\s*分|(半))?/.source), ([h, m, half], at, end) => time(+h, half ? 30 : Number(m), at, end));
  eat(re(/(\d{1,2})\s*시(?!간)\s*(?:([0-5]?\d)\s*분|(반))?/.source), ([h, m, half], at, end) => time(+h, half ? 30 : Number(m), at, end));
  eat(re(/(\d{1,2})(?:[.]([0-5]\d))?\s*(?:uhr|น\.|นาฬิกา)/.source, /^|[^\d]/.source), ([h, m], at, end) => time(+h, Number(m), at, end));
  eat(re(/(\d{1,2})\s*giờ\s*(?:([0-5]?\d)(?!\d))?/.source, /^|[^\d]/.source), ([h, m], at, end) => time(+h, Number(m), at, end));
  eat(re(/(\d{1,2})(?:\.([0-5]\d))?\s*[ap]\.?m\.?(?![a-z])(?!\s*(?:vormittag|morgen|abend|nachmittag|mittag|nächsten|folgenden))/.source, /^|[^\d/.\-]/.source), ([h, m], at, end) => time(+h, Number(m), at, end));
  eat(re(/(\d{1,2})\s*h(?![a-z\d])/.source, /^|[^\d/.]/.source), ([h], at, end) => time(+h, 0, at, end));
  eat(re(/(?:pukul|jam|alle|a las|às|ore|um|at|kl\.?)\s+(\d{1,2})(?:[.]([0-5]\d))?(?![\d/]|\.\d)/.source, /^|[^a-z]/.source), ([h, m], at, end) => time(+h, Number(m), at, end));
  found.sort((a, b) => a.at - b.at);
  const pmHead = /^[^a-z0-9]*(?:p\.?m\.?|午後|下午|오후)\s*:/.test(text);
  found.forEach((f, i) => {
    let h = f.h;
    const over = h !== null && h >= 24 && h <= 47;
    if (h !== null && over) h -= 24;
    // 決められない時刻は '' の候補にする（どの AI の時刻にも合わず、終日にすれば印が付く）
    const value = h === null ? '' : clock(h, f.mi);
    if (value === null) return;
    const before = text.slice(Math.max(0, f.at - 12), f.at);
    const next = found[i + 1];
    // 範囲の後ろだけが午後：前の時刻の午前・午後は決められない（`3:00-5:00pm`。`11:00-1:00 PM` は午前）
    const endOnlyPm = f.part === undefined && next !== undefined && (next.part === 'pm' || next.part === 'night')
      && f.raw <= next.raw && RANGE_BETWEEN.test(text.slice(f.end, next.at));
    out.times.push({
      value,
      strong: true,
      rangeEnd: i > 0 && RANGE_BETWEEN.test(text.slice(found[i - 1].end, f.at)),
      nextDay: over || NEXT_BEFORE.test(before) || NEXT_AFTER.test(text.slice(f.end, f.end + 24)),
      doubt: endOnlyPm || (pmHead && f.part === undefined),
      wraps: value !== '' && out.times.some((t) => t.value > value),
    });
  });

  // 5. 月の名前の日付
  const days = (first: string, list: string) => [first, ...(list.match(/\d{1,2}/g) ?? [])].map(Number);
  const yearOf = (four: string, two: string) => (four ? Number(four) : two ? 2000 + Number(two) : 0);
  // 年が先（`2027 Jan 5`）
  eat(re(`((?:19|2\\d)\\d\\d)\\s+(${MONTH_FIRST})(?![${LETTER}])\\.?\\s*(\\d{1,2})(?!\\d|:\\d)`, /^|[^\d:]/.source),
    ([y, month, d], at) => addDate([{ m: monthNumber(month), d: +d }], +y, at));
  eat(re(`(\\d{1,2})(?:st|nd|rd|th|er|\\.)?((?:\\s*(?:[-–~,&]|and|al|au|bis|y|et|und)\\s*\\d{1,2}(?:st|nd|rd|th|er|\\.)?)*)\\s*(?:[-/]\\s*|of\\s+|de\\s+|di\\s+)?(${MONTH_AFTER})(?![${LETTER}])\\.?(?:,?\\s*(?:de\\s+|del\\s+|di\\s+)?(?:((?:19|2\\d)\\d\\d)(?!\\d)|'(\\d{2})(?!\\d)))?`, /^|[^\d:/.]/.source),
    ([d, list, month, y4, y2], at) => {
      for (const day of days(d, list)) addDate([{ m: monthNumber(month), d: day }], yearOf(y4, y2), at);
    });
  eat(re(`(${MONTH_FIRST})(?![${LETTER}])\\.?\\s*((?:19|2\\d)\\d\\d)(?!\\d)`, `^|[^${LETTER}]`), ([month, y], at) => { out.monthHeading = { year: +y, month: monthNumber(month), atStart: head(at) }; });
  eat(re(`(${MONTH_FIRST})(?![${LETTER}])\\.?\\s*(\\d{1,2})(?:st|nd|rd|th)?(?!\\d|:\\d)((?:\\s*(?:[-–~,&]|and|to)\\s*\\d{1,2}(?:st|nd|rd|th)?(?![\\d:./h]))*)(?:,?\\s*(?:((?:19|2\\d)\\d\\d)(?!\\d)|'(\\d{2})(?!\\d)))?`, `^|[^${LETTER}]`),
    ([month, d, list, y4, y2], at) => {
      for (const day of days(d, list)) addDate([{ m: monthNumber(month), d: day }], yearOf(y4, y2), at);
    });

  // 6. `/`・`.` の日付
  eat(re(/(\d{1,2})\s*\/\s*(\d{1,2})(?:\s*[-~–]\s*(\d{1,2})(?![\d/.:]))?(?![\d])/.source, /^|[^\d./]/.source), ([a, b, last], at) => {
    addDate([{ m: +a, d: +b }, { m: +b, d: +a }], 0, at);
    if (last) addDate([{ m: +a, d: +last }, { m: +b, d: +last }], 0, at);
  });
  eat(re(/(\d{1,2})\.(\d{1,2})(?![\d])/.source, /^|[^\d./]/.source), ([a, b], at) => addDate([{ m: +a, d: +b }, { m: +b, d: +a }], 0, at));

  // 4 桁だけの時刻（`0900`）は、年を読んだ後で拾う。裏付けには使うが、時刻が書いてある事にはしない
  eat(re(/([01]\d|2[0-3])([0-5]\d)(?![\d:./\-年년])/.source, /^|[^\d:./\-]/.source), ([h, m]) => {
    out.times.push({ value: `${h}:${m}`, strong: false, rangeEnd: false, nextDay: false, doubt: false, wraps: false });
  });

  // 7. n 日目・日だけ
  const nth = (value: string, at: number) => { out.nth.push({ n: numberOf(value), atStart: head(at) }); };
  eat(re(`(?:day|jour|tag|giorno|hari(?:\\s*ke)?)\\s*[-#.]?\\s*(\\d{1,2}|(?:${EN_NUMBER})(?![a-z]))(?!\\d|:\\d)`, `^|[^${LETTER}]`), ([v], at) => nth(v, at));
  eat(re(/(\d{1,2})\s*(?:日目|일\s*[차째])/.source), ([v], at) => nth(v, at));
  eat(re(/第\s*(\d{1,2})\s*[天日]/.source), ([v], at) => nth(v, at));
  eat(re(/(\d{1,2})\s*(?:(?:st|nd|rd|th)\s+day|(?:\.{1,2}(?:er|e)?|er|e)\s*(?:tag|d[ií]a|jour|giorno)(?![a-z]))/.source), ([v], at) => nth(v, at));
  eat(re(/[dj]\s?(\d{1,2})(?![a-z0-9./]|:\d)/.source, /^[^0-9a-z]*/.source), ([v], at) => nth(v, at));
  eat(re(/(?:d[ií]a|ngày|วันที่|วัน)\s*(\d{1,2})(?!\d|:\d|\/)/.source, `^|[^a-z]`), ([v], at) => addDate([{ m: 0, d: +v }], 0, at, true));
  eat(re(/(\d{1,2})\s*[日号號일](?![目間间차째券간])/.source, /^|[^\d/.]/.source), ([v], at) => addDate([{ m: 0, d: +v }], 0, at));
  if (out.weekday !== null && out.dates.length === 0) {
    eat(re(/(\d{1,2})(?!\d|:\d)/.source, /^[^0-9a-z]*/.source), ([v], at) => addDate([{ m: 0, d: +v }], 0, at));
  }

  // 読めなかった日付らしい語
  const ordinal = new RegExp(`(?:^|[^${LETTER}])(?:${MONTH_FIRST})\\s+(?:the\\s+)?(?:first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth|[a-z]+teenth|twent[a-z-]+|thirt[a-z-]+)(?![a-z])`);
  if (ordinal.test(s)) out.unknown = true;
  if (out.times.length === 0 && out.dates.length === 0 && /翌日|次の日|明日|次日|다음\s?날|next day|the following day/.test(s)) out.unknown = true;
  if (out.dates.length === 0 && out.nth.length === 0 && out.weekday !== null && HEAD_ONLY.test(s)) out.unknown = true;
  if (out.dates.length === 0 && (UNREADABLE_DAY.test(folded) || BARE_ORDINAL.test(s) || BARE_WEEKDAY.test(s))) out.unknown = true;
  out.bare = (out.dates.length > 0 || out.nth.length > 0) && out.times.length === 0 && !READABLE_LETTER.test(s.replace(/祝|休/g, ''));
  return out;
}
