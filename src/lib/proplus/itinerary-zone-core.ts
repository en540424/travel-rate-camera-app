/**
 * PP-09-A：旅程の行の「時刻帯の根拠」の判定（純粋関数）。設計書 pp09 §5-4。
 * 地名の全部は分からないので、知っている地名・略号・数字の時差は、その日の実際の時差と照らし、時刻・種類の語だけの物は根拠にしない。
 */
import { fold } from './itinerary-line-core';
import { localToDate } from './trip-events-core';
import { CHIP_PLACES } from './zone-chip-places-core';

/** 根拠の語の長さの上限 */
export const ZONE_TEXT_MAX = 60;

/** 地名（13 言語のよく使う書き方）→ その土地の時刻帯 */
const PLACES: readonly [RegExp, string][] = [
  [/東京|羽田|成田|大阪|関西|京都|日本|일본|도쿄|ญี่ปุ่น|โตเกียว|tokyo|osaka|kyoto|haneda|narita|japan|japon|japón|japão|giappone|jepang|nhật bản/, 'Asia/Tokyo'],
  [/バンコク|タイ|曼谷|泰国|泰國|방콕|태국|กรุงเทพ|ไทย|bangkok|thai|tailandia|thaïlande|thailand/, 'Asia/Bangkok'],
  [/ソウル|仁川|韓国|韩国|韓國|首尔|首爾|서울|인천|한국|seoul|incheon|korea|corée|corea|coreia|hàn quốc/, 'Asia/Seoul'],
  [/台北|台湾|臺灣|臺北|타이베이|대만|ไต้หวัน|taipei|taiwan/, 'Asia/Taipei'],
  [/上海|北京|中国|中國|베이징|상하이|shanghai|beijing|china|chine|cina/, 'Asia/Shanghai'],
  [/香港|홍콩|ฮ่องกง|hong ?kong/, 'Asia/Hong_Kong'],
  [/シンガポール|新加坡|싱가포르|สิงคโปร์|singapore|singapur|singapour/, 'Asia/Singapore'],
  [/ハノイ|ホーチミン|ベトナム|越南|베트남|hanoi|hà nội|saigon|ho chi minh|vietnam|việt nam/, 'Asia/Ho_Chi_Minh'],
  [/パリ|フランス|巴黎|파리|프랑스|paris|france|francia/, 'Europe/Paris'],
  [/ロンドン|イギリス|伦敦|倫敦|런던|london|londres|londra/, 'Europe/London'],
  [/ローマ|イタリア|罗马|羅馬|로마|(?:^|[^a-z])(?:rome|roma|rom|italy|italia)(?![a-z])/, 'Europe/Rome'],
  [/ベルリン|ドイツ|베를린|berlin|germany|deutschland/, 'Europe/Berlin'],
  [/マドリード|スペイン|马德里|마드리드|madrid|españa|spain/, 'Europe/Madrid'],
  [/ニューヨーク|纽约|紐約|뉴욕|new york|nueva york|nova york/, 'America/New_York'],
  [/ロサンゼルス|洛杉矶|洛杉磯|로스앤젤레스|los angeles/, 'America/Los_Angeles'],
  [/ハワイ|ホノルル|夏威夷|하와이|hawaii|honolulu/, 'Pacific/Honolulu'],
];

/** よく使う略号の UTC との差（分）。意味が複数ある IST・CST・BST などは載せない */
const ABBREVIATIONS: Readonly<Record<string, number>> = {
  utc: 0, gmt: 0, jst: 540, kst: 540, ict: 420, hkt: 480, sgt: 480, cet: 60, cest: 120, eet: 120, eest: 180,
  est: -300, edt: -240, pst: -480, pdt: -420, hst: -600, aest: 600, aedt: 660,
};

/** 「現地」を指す語（13 言語）。地名が無ければ根拠にしない */
const LOCAL_WORD = /現地|local|locaux|locali|locais|locales|lokal|ortszeit|setempat|当地|當地|현지|ท้องถิ่น|địa phương|destination|目的地/;
/** 時刻・予定の種類の語。これを除いて何も残らなければ根拠にしない */
const GENERIC = /lunch|dinner|breakfast|brunch|hotel|flight|museum|palace|morning|afternoon|evening|night|noon|time|zone|昼食|夕食|朝食|ランチ|ディナー|ホテル|午前|午後|朝|昼|夜|時間|時刻|点심|점심|저녁|아침|호텔|오전|오후|시간|午餐|晚餐|早餐|酒店|饭店|上午|下午|时间|時間|โรงแรม|เช้า|บ่าย|เย็น|เวลา|(?:^|[^a-z])(?:am|pm)(?![a-z])/g;
const SYMBOLS = /[\s\d!-/:-@[-`{-~\u2010-\u2027\u3000-\u303f・]+/g;

/**
 * 予定の時刻帯の欄に打った地名の候補（上の表と、札だけの表 `CHIP_PLACES` を使う。H-X87）。欄の今の値と同じ時刻帯は出さない。
 * **打った字の全部が表の語と一致した時だけ**出る（打ちかけの「Par」、語を含むだけの「タイペイ」「中国地方」は出ない。取り込みの照合は今までどおり含むかで見る）。候補は札で出すだけで、押すまで欄は変えない
 */
export function zoneCandidates(input: string): string[] {
  const value = input.trim();
  if (value === '' || value.length > ZONE_TEXT_MAX) return [];
  const s = fold(value);
  return [...new Set([...PLACES, ...CHIP_PLACES].filter(([re]) => new RegExp(`^(?:${re.source})$`, re.flags).test(s)).map(([, z]) => z))].filter((z) => z !== value);
}

/** その日の正午の、UTC との差（分） */
function offsetOf(zone: string, date: string): number | null {
  const d = localToDate(`${date}T12:00`, zone);
  return d ? (Date.parse(`${date}T12:00:00Z`) - d.getTime()) / 60_000 : null;
}

/**
 * 根拠の語 `zoneText` が、時刻帯 `zone`（IANA の名前として確かめ済み）の根拠になるか。`date` は時差を照らす日。
 * 知っている地名・略号・時差と食い違えば false、合えば true。どれでもない語は、地名かもしれないので 'unsure'（時刻・種類・「現地」の語だけは false）
 */
export function zoneTextSupports(zoneText: string, zone: string, date: string): boolean | 'unsure' {
  if (zoneText.length > ZONE_TEXT_MAX) return false;
  const s = fold(zoneText).trim();
  const offset = offsetOf(zone, date);
  if (offset === null) return false;

  const numeric = /(?:utc|gmt)?\s*([+-])\s?(\d{1,2})(?::?([0-5]\d))?(?!\d)/.exec(s);
  if (numeric) return offset === (numeric[1] === '-' ? -1 : 1) * (Number(numeric[2]) * 60 + Number(numeric[3] ?? 0));

  const places = PLACES.filter(([re]) => re.test(s));
  if (places.length > 0) return places.some(([, z]) => offsetOf(z, date) === offset);
  const city = zone.split('/').pop()!.replace(/_/g, ' ').toLowerCase();
  if (zone.includes('/') && !/^gmt/.test(city) && s.includes(city)) return true;

  const words = s.split(/[^a-z]+/).filter(Boolean);
  const abbreviation = words.find((w) => w in ABBREVIATIONS);
  if (abbreviation !== undefined) return offset === ABBREVIATIONS[abbreviation];

  if (LOCAL_WORD.test(s)) return false;
  const rest = s.replace(GENERIC, ' ').replace(SYMBOLS, '');
  // 1 字だけ・短い英字（略号らしい物）は、地名と認めない
  return [...rest].length >= 2 && !/^[a-z]{1,3}$/.test(rest) && !/^(?:ist|cst|bst)$/.test(rest) ? 'unsure' : false;
}
