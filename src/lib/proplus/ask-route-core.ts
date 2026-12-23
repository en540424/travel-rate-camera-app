/**
 * PP-10 の振り分け（設計書 pp01-pp09-pp10 §3-2・§3-3・§3-5・§3-7・§3-8 の U4）。純粋な部品：画面・store・通信・保存を読まない。
 *
 * - 検索の欄（`routeSearch`）：端末の検索と、時刻・チェックの答えだけ。**返り値の型に AI の道が無い**
 * - 相談の欄（`routeConsult` → `settleRoute`）：端末の答えは必ず `escalate` を持つ。AI は「提案」まで（ここには送る関数が無い）
 * - 検索と規則は同じ問いに両方流して、1 つの答えにする
 * - ハブの値は `trip-hub-core` の結果（`use-trip-hub` が返す `base`・`plus`・`dayDigest`）をそのまま読む。日付・「今」「次」はここで計算しない
 * - 値が無い＝`not_registered`、読み込み中・読めない＝`unreadable`。混ぜない
 *
 * 語の表は設計書 §3-5 の表から作った（試験が設計書と突き合わせる）。母語話者の確認の前。
 */
import type { CategoryTotal } from '../../db/queries/trip-category-totals';
import type { MessageKey } from '../../i18n';
import { isAppLanguage, type AppLanguage } from '../../i18n/i18n-core';

import { ASSIST_LIMITS, ASSIST_USES, assistCharCount, type AssistUse, type PlaceMatch } from './assist-contract-core';
import { findMapLinks, hasHttpMapLink } from './map-link-core';
import type { ProPlusAccess } from './proplus-access-core';
import { proPlusCapability } from './proplus-permissions-core';
import { searchProPlus, type SearchResult } from './proplus-search-core';
import { isLive, type ProPlusLoadStatus, type ProPlusStateV2 } from './proplus-v2-core';
import { SEARCH_QUERY_MAX_LENGTH, type HistorySearchState } from './search-screen-core';
import { normalizeForSearch, searchNeedle } from './search-normalize-core';
import { parseSearchTerms, stripAccents, type ParsedSearch } from './search-terms-core';
import type { TripEvent } from './trip-events-core';
import {
  nextLocalDate, type DayDigest, type DayDigestResult, type HubOverlap, type HubRate, type TripHubBase, type TripHubPlus,
} from './trip-hub-core';

// ─── 型 ──────────────────────────────────────────────────────────────────────────

export const RULE_IDS = [
  'overlaps', 'gaps', 'budget_left', 'next_reminder', 'next_event', 'day_events', 'rate_now', 'record_totals',
  'shopping_left', 'packing_left', 'event_time', 'item_checked',
] as const;
export type RuleId = (typeof RULE_IDS)[number];
/** 予定・リストの一致がある時だけの規則（検索の欄で使うのはこの 2 つだけ） */
export type HitRuleId = 'event_time' | 'item_checked';
/** ハブの値で答える規則（相談の欄だけ）。並びは当てる順 */
export type HubRuleId = Exclude<RuleId, HitRuleId>;

export type HitFact = { kind: 'event'; id: string } | { kind: 'item'; id: string; checked: boolean };
export type UnreadableFact = { kind: 'unreadable'; state: 'loading' | 'failed' };
export type AskFact =
  | HitFact
  | UnreadableFact
  | { kind: 'reminder'; id: string; fireAt: string }
  /** 契約切れ・終了した旅行は鳴らない */
  | { kind: 'rings_off' }
  | { kind: 'budget'; remaining: number; currency: string }
  | { kind: 'count'; of: 'shopping_trip' | 'shopping_daily' | 'packing'; value: number }
  | ({ kind: 'rate' } & Pick<HubRate, 'usable' | 'storedRate' | 'date' | 'fetchedAt' | 'local' | 'home' | 'mode'>)
  /** 国内の旅行は換算のレートが要らない */
  | { kind: 'domestic' }
  /** 明日の要約・重なり・空き時間。`overlaps` は、宿泊と日中の予定のような片方だけ長い組を除いた後 */
  | { kind: 'day'; digest: DayDigest }
  /** 日の語が無い「重なり」：旅行の全部 */
  | { kind: 'overlaps'; pairs: readonly HubOverlap[] }
  | { kind: 'totals'; purchased: number; candidate: number; byCategory: readonly CategoryTotal[] | null; currency: string }
  /** 登録はあるが、この後に当てはまる物が無い（次の予定は終日を除く・次のリマインダーは通知の予約の範囲だけ） */
  | { kind: 'none_upcoming' }
  | { kind: 'not_registered' };

/** 検索の結果の束。記録のメモは非同期なので、読み取りの状態ごと受ける */
export type SearchHits = { data: SearchResult; history: HistorySearchState };
export type LocalAnswer = { rule: RuleId | null; facts: readonly AskFact[]; hits: SearchHits | null };
export type SearchAnswer = { rule: HitRuleId | null; facts: readonly (HitFact | UnreadableFact)[]; hits: SearchHits | null };

export type AiBlock = 'entitlement' | 'unavailable' | 'region' | 'offline' | 'quota' | 'consent';
export type AiOffer = { use: AssistUse; blocked: AiBlock | null };
export type Handoff = 'map_link' | 'itinerary' | null;

/** AI を使えるかの材料（呼ぶ側が集める） */
export type AiGate = {
  access: ProPlusAccess;
  /** 公開・停止スイッチ。偽＝停止中 */
  available: boolean;
  regionAllowed: boolean;
  online: boolean;
  /** 残りの回数。分からない時は null（止めない。中継が断る） */
  remaining: number | null | undefined;
  consented: boolean;
};

/** `use-trip-hub` の結果はそのまま渡せる */
export type AskHub = { base: TripHubBase; plus: TripHubPlus; dayDigest: (date: string) => DayDigestResult };

export type SearchInput = {
  text: string;
  language: AppLanguage;
  state: ProPlusStateV2;
  nowMs: number;
  history: HistorySearchState;
};
export type ConsultInput = SearchInput & {
  hub: AskHub;
  /** 分類別の合計。読んでいなければ null。旅行が違う値は使わない */
  categoryTotals: { tripId: number; rows: readonly CategoryTotal[] } | null;
  ai: AiGate;
};

export type SearchRoute =
  | { kind: 'prompt' }
  | { kind: 'too_long'; max: number }
  | { kind: 'none' }
  | { kind: 'local'; layer: 1 | 2; answer: SearchAnswer };
export type ConsultRoute =
  | { kind: 'prompt' }
  /** 長い旅程の貼り付けもここに来るので、取り込みの案内は付ける */
  | { kind: 'too_long'; max: number; handoff: Handoff }
  | { kind: 'local'; layer: 1 | 2; answer: LocalAnswer; escalate: AiOffer; handoff: Handoff }
  | { kind: 'offer'; layer: 3 | 4; offer: AiOffer; handoff: Handoff };
export type UndecidedRoute = { kind: 'undecided'; text: string; handoff: Handoff; ai: AiGate };

/** 第 3 層の口。**通信しない物だけ**を入れる（入れると、文が押さないうちに外へ出る） */
export type SmallJudge = (q: { text: string; uses: readonly AssistUse[] }) => Promise<AssistUse | null>;

// 型の上の約束：検索の欄の答えに AI の道は無い（足すと tsc が落ちる）
type Nothing<T extends never> = T;
type KeysOfUnion<T> = T extends unknown ? keyof T : never;
export type SearchRouteHasNoAi = [
  Nothing<Extract<KeysOfUnion<SearchRoute>, 'offer' | 'escalate'>>,
  Nothing<Extract<SearchRoute['kind'], 'offer' | 'undecided'>>,
];

// ─── 語の表（§3-5） ──────────────────────────────────────────────────────────────

const WORDS: Record<AppLanguage, Record<string, string>> = {
  ja: {
    S: /予定|スケジュール|日程/.source,
    B: /予算/.source,
    H: /買い物|買う物|買うもの|買ってない|未購入/.source,
    P: /持ち物|荷物/.source,
    R: /リマインダー|次の通知/.source,
    X: /レート|ドルレート|ユーロレート|為替/.source,
    C: /使った|支出|買い物の合計/.source,
    today: /今日/.source,
    tomorrow: /明日/.source,
    next: /次の|次は/.source,
    overlap: /重な|かぶって|被って/.source,
    free: /空き時間|空いてる時間|空いている時間|予定が空いて/.source,
    now: /今の|現在/.source,
    left: /残り|あといくら|あと何/.source,
    much: /いくら/.source,
    when: /いつ|何時/.source,
    undone: /買ってない|未購入|入れてない|まだの/.source,
  },
  en: {
    S: /schedule|itinerary|plans|my events/.source,
    B: /budget/.source,
    H: /shopping|to buy|not bought|unbought/.source,
    P: /packing|to pack|packed|luggage/.source,
    R: /reminder|reminders/.source,
    X: /exchange rate|exchange rates|conversion rate/.source,
    C: /have i spent|i have spent|did i spend|i spent|we spent|did we spend|my spending|total spending/.source,
    today: /today/.source,
    tomorrow: /tomorrow/.source,
    next: /next/.source,
    overlap: /overlap|overlapping|conflict|clash/.source,
    free: /free time|gap in|gaps in|gaps between/.source,
    now: /now|current/.source,
    left: /is left|are left|have left|left to|budget left|remaining/.source,
    much: /how much|what is|what's/.source,
    when: /when|what time/.source,
    undone: /not bought|unbought|not packed/.source,
  },
  ko: {
    S: /일정|스케줄/.source,
    B: /예산/.source,
    H: /쇼핑|살 것|살것|안 산|안산/.source,
    P: /짐|준비물/.source,
    R: /알림|리마인더/.source,
    X: /환율/.source,
    C: /썼어|지출|쓴 돈/.source,
    today: /오늘/.source,
    tomorrow: /내일/.source,
    next: /다음/.source,
    overlap: /겹치|겹쳐/.source,
    free: /빈 시간|비는 시간|여유 시간/.source,
    now: /지금|현재/.source,
    left: /남은|남았/.source,
    much: /얼마/.source,
    when: /언제|몇 시|몇시/.source,
    undone: /안 산|안산|안 챙긴/.source,
  },
  'zh-Hans': {
    S: /日程|行程|安排/.source,
    B: /预算/.source,
    H: /购物|要买|没买|未购买/.source,
    P: /行李|携带物品/.source,
    R: /提醒/.source,
    X: /汇率/.source,
    C: /花了|支出/.source,
    today: /今天/.source,
    tomorrow: /明天/.source,
    next: /下一个|接下来/.source,
    overlap: /重叠|冲突/.source,
    free: /空闲时间|有空闲吗|空档/.source,
    now: /现在|当前/.source,
    left: /还剩|剩余|剩下|剩多少/.source,
    much: /多少/.source,
    when: /几点|什么时候/.source,
    undone: /没买|未购买|没带/.source,
  },
  'zh-Hant': {
    S: /日程|行程|安排/.source,
    B: /預算/.source,
    H: /購物|要買|沒買|未購買/.source,
    P: /行李|攜帶物品/.source,
    R: /提醒/.source,
    X: /匯率/.source,
    C: /花了|支出/.source,
    today: /今天/.source,
    tomorrow: /明天/.source,
    next: /下一個|接下來/.source,
    overlap: /重疊|衝突/.source,
    free: /空閒時間|有空閒嗎|空檔/.source,
    now: /現在|目前/.source,
    left: /還剩|剩餘|剩下|剩多少/.source,
    much: /多少/.source,
    when: /幾點|什麼時候|何時/.source,
    undone: /沒買|未購買|沒帶/.source,
  },
  th: {
    S: /กำหนดการ|แผนการ|แผนเที่ยว|ตาราง/.source,
    B: /งบ/.source,
    H: /ช้อปปิ้ง|ของที่ต้องซื้อ|ยังไม่ได้ซื้อ|ยังไม่ซื้อ/.source,
    P: /สัมภาระ|ของที่ต้องเอาไป/.source,
    R: /เตือน/.source,
    X: /เรท|อัตราแลกเปลี่ยน/.source,
    C: /ใช้ไป|ใช้จ่าย/.source,
    today: /วันนี้/.source,
    tomorrow: /พรุ่งนี้/.source,
    next: /ถัดไป|ต่อไป/.source,
    overlap: /ทับซ้อน|ชนกัน/.source,
    free: /เวลาว่าง/.source,
    now: /ตอนนี้|ปัจจุบัน/.source,
    left: /เหลือ/.source,
    much: /เท่าไหร่|เท่าไร/.source,
    when: /กี่โมง|เมื่อไหร่|เมื่อไร/.source,
    undone: /ยังไม่ได้ซื้อ|ยังไม่ซื้อ|ยังไม่ได้ใส่/.source,
  },
  es: {
    S: /agenda|itinerario|mis planes|planes de|planes para|mis eventos/.source,
    B: /presupuesto/.source,
    H: /compras|comprar|sin comprar/.source,
    P: /equipaje|maleta/.source,
    R: /recordatorio|recordatorios/.source,
    X: /tipo de cambio|tasa de cambio/.source,
    C: /he gastado|hemos gastado|gaste|mis gastos|gasto total/.source,
    today: /hoy/.source,
    tomorrow: /manana/.source,
    next: /siguiente|proximo|proxima/.source,
    overlap: /solapan|solapa|coinciden/.source,
    free: /tiempo libre|hueco en mi agenda|huecos en mi agenda/.source,
    now: /actual|ahora/.source,
    left: /queda|quedan|restante|falta|faltan/.source,
    much: /cuanto|cuanta|cual es/.source,
    when: /cuando|a que hora|que hora/.source,
    undone: /sin comprar|no comprado/.source,
  },
  fr: {
    S: /programme|itineraire|planning|mes evenements/.source,
    B: /budget/.source,
    H: /achats|courses|acheter|pas achete/.source,
    P: /valise|bagages|affaires/.source,
    R: /rappel|rappels/.source,
    X: /taux de change/.source,
    C: /j'ai depense|depense au total|mes depenses|depenses|avons depense/.source,
    today: /aujourd'hui|aujourd’hui/.source,
    tomorrow: /demain/.source,
    next: /prochain|prochaine/.source,
    overlap: /chevauchent|chevauche|conflit/.source,
    free: /temps libre|creneau libre/.source,
    now: /actuel|maintenant/.source,
    left: /reste|restant|restent/.source,
    much: /combien|quel est/.source,
    when: /quand|a quelle heure|quelle heure/.source,
    undone: /pas achete|non achete/.source,
  },
  de: {
    S: /termin|termine|zeitplan|reiseplan|programm/.source,
    B: /budget/.source,
    H: /einkaufen|einkaufsliste|kaufen|nicht gekauft/.source,
    P: /gepack|packliste|packen/.source,
    R: /erinnerung|erinnerungen/.source,
    X: /wechselkurs|umrechnungskurs/.source,
    C: /ausgegeben|ausgaben/.source,
    today: /heute/.source,
    tomorrow: /morgen/.source,
    next: /nachste|nachster|nachstes|nachsten/.source,
    overlap: /uberschneiden|uberschneidung|uberschneidungen/.source,
    free: /freie zeit|zeitlucke|zeitlucken/.source,
    now: /aktuell|aktuelle|jetzt/.source,
    left: /ubrig|verbleibend|fehlt/.source,
    much: /wie viel|wieviel|wie ist/.source,
    when: /wann|um wie viel uhr/.source,
    undone: /muss ich noch|noch zu kaufen|nicht gekauft/.source,
  },
  pt: {
    S: /programacao|roteiro|agenda|meus eventos/.source,
    B: /orcamento/.source,
    H: /compras|comprar|nao comprei/.source,
    P: /bagagem|mala/.source,
    R: /lembrete|lembretes/.source,
    X: /cotacao|taxa de cambio|cambio atual/.source,
    C: /gastei|gastamos|meus gastos|gasto total/.source,
    today: /hoje/.source,
    tomorrow: /amanha/.source,
    next: /proximo|proxima/.source,
    overlap: /sobrepoem|sobreposicao|conflito/.source,
    free: /tempo livre|horario livre/.source,
    now: /atual|agora/.source,
    left: /resta|restam|restante|falta|faltam|sobrou/.source,
    much: /quanto|quanta|qual e/.source,
    when: /quando|que horas|a que horas/.source,
    undone: /nao comprado|nao comprei/.source,
  },
  id: {
    S: /jadwal|acara saya|rencana perjalanan/.source,
    B: /anggaran/.source,
    H: /belanja|dibeli|beli/.source,
    P: /barang bawaan|bawaan|koper/.source,
    R: /pengingat/.source,
    X: /kurs|nilai tukar/.source,
    C: /pengeluaran|dihabiskan/.source,
    today: /hari ini/.source,
    tomorrow: /besok/.source,
    next: /berikutnya|selanjutnya/.source,
    overlap: /bentrok|tumpang tindih/.source,
    free: /waktu luang|waktu kosong/.source,
    now: /sekarang|saat ini/.source,
    left: /sisa|tersisa/.source,
    much: /berapa/.source,
    when: /kapan|jam berapa|pukul berapa/.source,
    undone: /belum dibeli|belum dikemas/.source,
  },
  vi: {
    S: /lịch trình|kế hoạch/.source,
    B: /ngân sách/.source,
    H: /mua sắm|cần mua|chưa mua/.source,
    P: /hành lý|đồ mang theo/.source,
    R: /nhắc nhở|lời nhắc/.source,
    X: /tỷ giá|tỉ giá/.source,
    C: /đã tiêu|chi tiêu/.source,
    today: /hôm nay/.source,
    tomorrow: /ngày mai/.source,
    next: /tiếp theo/.source,
    overlap: /trùng nhau|trùng giờ/.source,
    free: /thời gian trống|giờ trống/.source,
    now: /hiện tại|bây giờ/.source,
    left: /còn lại|còn bao nhiêu/.source,
    much: /bao nhiêu/.source,
    when: /mấy giờ|khi nào|bao giờ/.source,
    undone: /chưa mua/.source,
  },
  it: {
    S: /programma|itinerario|appuntamento|appuntamenti|miei eventi|eventi che si sovrappongono/.source,
    B: /budget/.source,
    H: /acquisti|comprare|non comprato/.source,
    P: /valigia|bagaglio|bagagli/.source,
    R: /promemoria/.source,
    X: /tasso di cambio/.source,
    C: /ho speso|abbiamo speso|mie spese|spesa totale/.source,
    today: /oggi/.source,
    tomorrow: /domani/.source,
    next: /prossimo|prossima/.source,
    overlap: /sovrappongono|sovrapposizione|conflitto/.source,
    free: /tempo libero/.source,
    now: /attuale|adesso/.source,
    left: /rimane|rimasto|rimangono|manca|mancano|resta/.source,
    much: /quanto|quanta|qual e/.source,
    when: /quando|a che ora|che ora/.source,
    undone: /non comprato|da comprare/.source,
  },
};

const EXCLUDES: Record<AppLanguage, Record<string, string>> = {
  ja: {
    xDay: /明後日|あさって|明々後日|しあさって|昨日|一昨日|おととい|週|曜|先月|今月|来月|前回|前の旅行/.source,
    xWhere: /どこ/.source,
    xTime: /時間|何日|ギガ|データ/.source,
    xPlan: /電車|列車|バス|フェリー|スケジュール帳/.source,
    xRate: /ホテル|部屋|手数料/.source,
    xSpent: /使ったら/.source,
    xShop: /お金|いくら/.source,
    xPack: /預|重さ|重量|キロ|届/.source,
  },
  en: {
    xDay: /day after|yesterday|week|weeks|weekend|month|last|previous|monday|tuesday|wednesday|thursday|friday|saturday|sunday/.source,
    xWhere: /where/.source,
    xTime: /time|hours|minutes|days|data/.source,
    xPlan: /train|bus|ferry|metro|subway|shuttle|museum|theater|theatre/.source,
    xRate: /hotel|room|fee/.source,
    xSpent: /should/.source,
    xShop: /money|cash|how much|turn left|left of|on the left|mall/.source,
    xPack: /left luggage|turn left|left of|on the left|weight|allowance|check in|how much/.source,
  },
  ko: {
    xDay: /모레|어제|그제|그저께|주말|다음 주|다음주|이번 주|이번주|지난|요일|다음 달|이번 달/.source,
    xWhere: /어디|곳/.source,
    xTime: /시간|며칠|데이터/.source,
    xPlan: /기차|버스|지하철|열차|박물관/.source,
    xRate: /호텔|수수료|우대/.source,
    xSpent: /쓰면/.source,
    xShop: /돈|얼마/.source,
    xPack: /맡기|맡길|보관|부치|부칠|무게|짐작/.source,
  },
  'zh-Hans': {
    xDay: /后天|昨天|前天|周|星期|礼拜|上次|上个|下个月|这个月/.source,
    xWhere: /哪里|哪儿|在哪/.source,
    xTime: /时间|小时|分钟|几天|多少天|流量/.source,
    xPlan: /火车|公交|地铁|巴士|博物馆|怎么|如何/.source,
    xRate: /酒店|房|手续费/.source,
    xSpent: /应该/.source,
    xShop: /钱|多少|购物袋/.source,
    xPack: /寄存|托运|重量|公斤|额度|位置/.source,
  },
  'zh-Hant': {
    xDay: /後天|昨天|前天|週|周|星期|禮拜|上次|上個|下個月|這個月/.source,
    xWhere: /哪裡|哪裏|哪兒|在哪/.source,
    xTime: /時間|小時|分鐘|幾天|多少天|流量/.source,
    xPlan: /火車|公車|捷運|地鐵|巴士|博物館|怎麼|如何/.source,
    xRate: /飯店|酒店|房|手續費/.source,
    xSpent: /應該/.source,
    xShop: /錢|多少|購物袋/.source,
    xPack: /寄存|託運|托運|重量|公斤|額度|位置/.source,
  },
  th: {
    xDay: /มะรืน|เมื่อวาน|สัปดาห์|อาทิตย์|เดือน|ครั้งก่อน|วันจันทร์|วันอังคาร|วันพุธ|วันพฤหัส|วันศุกร์|วันเสาร์/.source,
    xWhere: /ที่ไหน|ตรงไหน/.source,
    xTime: /เวลา|ชั่วโมง|นาที|กี่วัน|เน็ต/.source,
    xPlan: /แผนที่|แผนก|รถไฟ|รถเมล์|รถบัส|เรือ|พิพิธภัณฑ์/.source,
    xRate: /เรทติ้ง|ห้อง|โรงแรม|ค่าธรรมเนียม/.source,
    xBudget: /สงบ/.source,
    xSpent: /ควร/.source,
    xShop: /เงิน|เท่าไหร่|เท่าไร/.source,
    xPack: /โหลด|น้ำหนัก|ฝาก/.source,
  },
  es: {
    xDay: /pasado manana|la manana|esta manana|cada manana|ayer|anteayer|semana|mes|lunes|martes|miercoles|jueves|viernes|sabado|domingo|ultimo viaje|viaje anterior/.source,
    xWhere: /donde/.source,
    xTime: /tiempo|horas|minutos|dias|datos/.source,
    xPlan: /tren|autobus|metro|ferry|museo|teatro|cultural/.source,
    xRate: /hotel|habitacion|comision/.source,
    xSpent: /deberia/.source,
    xShop: /dinero|cuanto/.source,
    xPack: /falta mi|falta una|falta la|peso|facturar/.source,
  },
  fr: {
    xDay: /apres-demain|apres demain|hier|avant-hier|semaine|week-end|weekend|mois|dernier|precedent|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche/.source,
    xWhere: /ou est|ou sont|ou puis-je|ou acheter|ou se trouve/.source,
    xTime: /temps|heures|minutes|jours|donnees/.source,
    xPlan: /train|bus|metro|ferry|musee|theatre|cinema|tele|tv/.source,
    xRate: /hotel|chambre|tva|commission/.source,
    xSpent: /devrais/.source,
    xShop: /argent|combien/.source,
    xPack: /poids|enregistrer|consigne|combien/.source,
    xRemind: /vaccin/.source,
  },
  de: {
    xDay: /ubermorgen|am morgen|heute morgen|jeden morgen|gestern|vorgestern|morgen fruh|woche|wochenende|monat|letzte|letzten|montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag/.source,
    xWhere: /wo/.source,
    xTime: /zeit|stunden|minuten|tage|daten/.source,
    xPlan: /zug|bus|fahre|u-bahn|museum|theater|kino|konzert/.source,
    xRate: /hotel|zimmer|gebuhr/.source,
    xSpent: /sollte/.source,
    xShop: /geld|wie viel|wieviel/.source,
    xPack: /gepack fehlt|koffer fehlt|gewicht|aufgeben|wie viel/.source,
  },
  pt: {
    xDay: /depois de amanha|ontem|anteontem|semana|mes|passada|passado|anterior|segunda|terca|quarta|quinta|sexta|sabado|domingo/.source,
    xWhere: /onde/.source,
    xTime: /tempo|horas|minutos|dias|dados/.source,
    xPlan: /trem|onibus|metro|ferry|museu|teatro|cultural/.source,
    xRate: /hotel|quarto|taxa de servico/.source,
    xSpent: /deveria/.source,
    xShop: /dinheiro|quanto/.source,
    xPack: /falta minha|falta a mala|falta uma|peso|despachar/.source,
  },
  id: {
    xDay: /lusa|kemarin|minggu|akhir pekan|bulan|lalu|sebelumnya|senin|selasa|rabu|kamis|jumat|sabtu/.source,
    xWhere: /di mana|dimana|mana/.source,
    xTime: /waktu|jam|menit|lama|kuota|data/.source,
    xPlan: /kereta|bus|feri|museum|bioskop/.source,
    xRate: /hotel|kamar|biaya/.source,
    xSpent: /sebaiknya/.source,
    xShop: /uang|berapa/.source,
    xPack: /berat|bagasi|titip|berapa/.source,
  },
  vi: {
    xDay: /ngày kia|ngày mốt|hôm qua|hôm kia|tuần|tháng|lần trước|chuyến trước|thứ hai|thứ ba|thứ tư|thứ năm|thứ sáu|thứ bảy|chủ nhật/.source,
    xWhere: /đâu/.source,
    xTime: /thời gian|tiếng|phút|mấy ngày|dữ liệu/.source,
    xPlan: /tàu|xe buýt|phà|bảo tàng/.source,
    xRate: /khách sạn|phòng|phí/.source,
    xSpent: /nên/.source,
    xShop: /tiền|bao nhiêu|trời/.source,
    xPack: /ký gửi|cân nặng|gửi|bao nhiêu/.source,
  },
  it: {
    xDay: /dopodomani|dopo domani|ieri|altro ieri|settimana|fine settimana|mese|scorso|scorsa|precedente|lunedi|martedi|mercoledi|giovedi|venerdi|sabato|domenica/.source,
    xWhere: /dove/.source,
    xTime: /tempo|ore|minuti|giorni|dati/.source,
    xPlan: /treno|autobus|metro|traghetto|museo|teatro|cinema/.source,
    xRate: /hotel|camera|commissione/.source,
    xSpent: /dovrei/.source,
    xShop: /soldi|quanto/.source,
    xPack: /manca la|manca una|manca il|peso|imbarcare/.source,
  },
};

type Rule = { id: HubRuleId; target: readonly string[]; ask: readonly string[]; not: readonly string[] };
const DAY_WORDS = ['today', 'tomorrow'] as const;
const RULES: readonly Rule[] = [
  { id: 'overlaps', target: ['S'], ask: ['overlap'], not: ['xDay', 'xPlan'] },
  { id: 'gaps', target: ['S', ...DAY_WORDS], ask: ['free'], not: ['xDay', 'xPlan'] },
  { id: 'budget_left', target: ['B'], ask: ['left'], not: ['xDay', 'xWhere', 'xTime', 'xBudget'] },
  { id: 'next_reminder', target: ['R'], ask: ['next', 'when'], not: ['xDay', 'xRemind'] },
  { id: 'next_event', target: ['S'], ask: ['next'], not: ['xDay', 'xPlan'] },
  { id: 'day_events', target: ['S'], ask: DAY_WORDS, not: ['xDay', 'xPlan'] },
  { id: 'rate_now', target: ['X'], ask: ['now', 'much'], not: ['xDay', 'xWhere', 'xRate'] },
  { id: 'record_totals', target: ['C'], ask: ['much'], not: [...DAY_WORDS, 'xDay', 'xWhere', 'xTime', 'xSpent'] },
  { id: 'shopping_left', target: ['H'], ask: ['left', 'undone'], not: ['xDay', 'xWhere', 'xTime', 'xShop'] },
  { id: 'packing_left', target: ['P'], ask: ['left', 'undone'], not: ['xDay', 'xWhere', 'xTime', 'xPack'] },
];

/** `edge`＝英字の語（前後が英字・数字でない所だけ）。`kataStart`・`kataEnd`＝その側がカタカナなら、隣もカタカナの所には当てない */
type Word = { raw: string; plain: string; edge: boolean; kataStart: boolean; kataEnd: boolean };

const LATIN_LETTER = /[0-9a-z\u00c0-\u00d6\u00d8-\u00f6\u00f8-\u024f\u0300-\u036f\u1e00-\u1eff]/;
const LATIN_WORD = /^[a-z\u00c0-\u024f\u1e00-\u1eff '-]+$/;
const KATAKANA = /[\u30a1-\u30fa\u30fc-\u30ff]/;

const unquote = (s: string) => s.replace(/\u2019/g, "'");
const ruleText = (s: string) => unquote(normalizeForSearch(s)).replace(/\s+/g, ' ').trim();

const compiled = new Map<string, readonly Word[]>();

function wordsOf(language: AppLanguage, key: string): readonly Word[] {
  const cacheKey = `${language} ${key}`;
  let words = compiled.get(cacheKey);
  if (!words) {
    const source = WORDS[language][key] ?? EXCLUDES[language][key];
    words = source === undefined ? [] : source.split('|').map((entry): Word => {
      const raw = ruleText(entry);
      return {
        raw, plain: stripAccents(raw), edge: LATIN_WORD.test(raw),
        kataStart: KATAKANA.test(raw[0]), kataEnd: KATAKANA.test(raw[raw.length - 1]),
      };
    });
    compiled.set(cacheKey, words);
  }
  return words;
}

function occurs(subject: string, text: string, w: Word): boolean {
  for (let at = subject.indexOf(text); at !== -1; at = subject.indexOf(text, at + 1)) {
    const before = subject.charAt(at - 1);
    const after = subject.charAt(at + text.length);
    if (w.edge && (LATIN_LETTER.test(before) || LATIN_LETTER.test(after))) continue;
    if ((w.kataStart && KATAKANA.test(before)) || (w.kataEnd && KATAKANA.test(after))) continue;
    return true;
  }
  return false;
}

export type RuleMatch = { rule: HubRuleId; today: boolean; tomorrow: boolean };

/**
 * ハブの規則を当てる。対象と聞き方の語がそろい（同じ言語の表で）、除く語が画面の言語と英語のどちらにも無い時だけ。
 * 画面の言語の表で全部の規則を見てから、英語の表を見る。数字を含む文はどれにも当てない
 */
export function matchRule(text: string, language: AppLanguage): RuleMatch | null {
  const typed = ruleText(typeof text === 'string' ? text : '');
  // タイの数字も数字
  if (typed === '' || /[0-9\u0e50-\u0e59]/.test(typed)) return null;
  const plain = stripAccents(typed);
  // ベトナム語は、文に印があれば印ごと比べる（mua と mưa を分ける）
  const marked = plain !== typed;
  const has = (l: AppLanguage, keys: readonly string[]) => keys.some((key) => wordsOf(l, key).some((w) => (
    l === 'vi' && marked ? occurs(typed, w.raw, w) : occurs(plain, w.plain, w)
  )));
  const languages: AppLanguage[] = [...new Set<AppLanguage>([isAppLanguage(language) ? language : 'en', 'en'])];
  for (const l of languages) {
    for (const rule of RULES) {
      if (has(l, rule.target) && has(l, rule.ask) && !languages.some((x) => has(x, rule.not))) {
        return { rule: rule.id, today: languages.some((x) => has(x, ['today'])), tomorrow: languages.some((x) => has(x, ['tomorrow'])) };
      }
    }
  }
  return null;
}

// ─── ハブの値の答え ──────────────────────────────────────────────────────────────

const NOT_REGISTERED: readonly AskFact[] = [{ kind: 'not_registered' }];
const NONE_UPCOMING: readonly AskFact[] = [{ kind: 'none_upcoming' }];
const unreadable = (state: 'loading' | 'failed'): UnreadableFact[] => [{ kind: 'unreadable', state }];

/** `ready` でないハブの状態 → 答え。null＝この規則では答えない（権利が無い） */
function closedFacts(kind: Exclude<TripHubPlus['kind'], 'ready'>): readonly AskFact[] | null {
  switch (kind) {
    case 'loading': return unreadable('loading');
    case 'failed':
    case 'blocked': return unreadable('failed');
    case 'missing':
    case 'no_trip': return NOT_REGISTERED;
    case 'hidden':
    case 'upsell': return null;
  }
}

/** 宿泊と日中の予定のような、片方だけ長い組は「重なり」と答えない（`isNotableOverlap` と同じ決め） */
const notable = (pairs: readonly HubOverlap[]) => pairs.filter((p) => p.spanning !== 'one');

function baseFacts(rule: 'budget_left' | 'rate_now' | 'record_totals', input: ConsultInput): readonly AskFact[] {
  const base = input.hub.base;
  if (base.kind === 'loading') return unreadable('loading');
  if (base.kind === 'failed') return unreadable('failed');
  if (base.kind !== 'trip') return NOT_REGISTERED;
  if (rule === 'rate_now') {
    if (base.rate.state === 'none') return base.rate.reason === 'domestic' ? [{ kind: 'domestic' }] : NOT_REGISTERED;
    const { usable, storedRate, date, fetchedAt, local, home, mode } = base.rate.value;
    return [{ kind: 'rate', usable, storedRate, date, fetchedAt, local, home, mode }];
  }
  if (rule === 'budget_left') {
    const part = base.budget;
    if (part.state === 'none') return NOT_REGISTERED;
    if (part.state !== 'ready') return unreadable(part.state);
    return [{ kind: 'budget', remaining: part.value.remaining, currency: part.value.currency }];
  }
  const part = base.records;
  if (part.state === 'none') return NOT_REGISTERED;
  if (part.state !== 'ready') return unreadable(part.state);
  const r = part.value;
  if (r.purchasedCount + r.candidateCount === 0) return NOT_REGISTERED;
  const byCategory = input.categoryTotals?.tripId === base.trip.id ? input.categoryTotals.rows : null;
  return [{ kind: 'totals', purchased: r.purchasedTotal, candidate: r.candidateTotal, byCategory, currency: r.currency }];
}

/** 指定した日の要約。その日に何も無ければ null */
function dayFact(digest: DayDigest): AskFact | null {
  if (digest.events.length + digest.continuing.length === 0) return null;
  return { kind: 'day', digest: { ...digest, overlaps: notable(digest.overlaps) } };
}

/** 「今日」「明日」の要約。終了した旅行には今日も明日も無い */
function dayFacts(input: ConsultInput, plus: Extract<TripHubPlus, { kind: 'ready' }>, match: RuleMatch): readonly AskFact[] {
  if (plus.today === null) return plus.sections.events === 0 ? NOT_REGISTERED : NONE_UPCOMING;
  const dates = [
    ...(match.today || !match.tomorrow ? [plus.today.date] : []),
    ...(match.tomorrow ? [nextLocalDate(plus.today.date)] : []),
  ];
  const facts: AskFact[] = [];
  let any = false;
  for (const date of dates) {
    if (date === null) return unreadable('failed');
    const result = input.hub.dayDigest(date);
    if (result.kind === 'invalid_date') return unreadable('failed');
    if (result.kind !== 'ready') return closedFacts(result.kind) ?? NOT_REGISTERED;
    const fact = dayFact(result.digest);
    any ||= fact !== null;
    // 2 日を聞かれた時は、空の日も「0 件の日」として並べる（どちらの日かが分かる）
    facts.push({ kind: 'day', digest: fact?.kind === 'day' ? fact.digest : result.digest });
  }
  return any ? facts : NOT_REGISTERED;
}

function hubFacts(match: RuleMatch, input: ConsultInput): readonly AskFact[] | null {
  const rule = match.rule;
  if (rule === 'budget_left' || rule === 'rate_now' || rule === 'record_totals') return baseFacts(rule, input);
  const plus = input.hub.plus;
  if (plus.kind !== 'ready') {
    if (plus.kind === 'no_trip' && rule === 'shopping_left' && plus.dailyShoppingUnchecked > 0) {
      return [{ kind: 'count', of: 'shopping_daily', value: plus.dailyShoppingUnchecked }];
    }
    return closedFacts(plus.kind);
  }
  const s = plus.sections;
  switch (rule) {
    case 'overlaps':
      if (match.today || match.tomorrow) return dayFacts(input, plus, match);
      return s.events === 0 ? NOT_REGISTERED : [{ kind: 'overlaps', pairs: notable(s.overlaps) }];
    case 'gaps':
    case 'day_events':
      return dayFacts(input, plus, match);
    case 'next_event':
      if (s.nextEvent !== null) return [{ kind: 'event', id: s.nextEvent.id }];
      return s.events === 0 ? NOT_REGISTERED : NONE_UPCOMING;
    case 'next_reminder': {
      const next = s.nextReminder;
      switch (next.state) {
        case 'ready': return [{ kind: 'reminder', id: next.value.id, fireAt: next.value.fireAt }];
        case 'loading':
        case 'failed': return unreadable(next.state);
        case 'ringsOff':
        case 'ended': return s.reminders === 0 ? NOT_REGISTERED : [{ kind: 'rings_off' }];
        case 'none': return s.reminders === 0 ? NOT_REGISTERED : NONE_UPCOMING;
      }
      break;
    }
    case 'shopping_left': {
      const facts: AskFact[] = [];
      const { trip, daily } = s.shopping;
      if (trip.total > 0) facts.push({ kind: 'count', of: 'shopping_trip', value: trip.unchecked });
      if (daily.total > 0) facts.push({ kind: 'count', of: 'shopping_daily', value: daily.unchecked });
      return facts.length === 0 ? NOT_REGISTERED : facts;
    }
    case 'packing_left':
      return s.packing.total === 0 ? NOT_REGISTERED : [{ kind: 'count', of: 'packing', value: s.packing.total - s.packing.checked }];
  }
  return null;
}

// ─── 検索の答え ──────────────────────────────────────────────────────────────────

function searchHits(input: SearchInput): SearchHits | null {
  const data = searchProPlus(input.state, input.text, { language: input.language, nowMs: input.nowMs });
  const found = Object.values(data).some((g) => g.total > 0) || (input.history.status === 'ready' && input.history.rows.length > 0);
  return found ? { data, history: input.history } : null;
}

/** 予定の時刻・チェックの状態の答え。当たった物を全部返し、1 つを選ばない */
function hitAnswer(parsed: ParsedSearch, hits: SearchHits | null): { rule: HitRuleId; facts: HitFact[] } | null {
  if (hits === null) return null;
  const asked = (...kinds: string[]) => parsed.questions.some((q) => kinds.includes(q.kind));
  const { events, listItems } = hits.data;
  if (asked('time', 'date') && events.total > 0) {
    return { rule: 'event_time', facts: events.items.map((e) => ({ kind: 'event', id: e.id })) };
  }
  if (asked('checked', 'unchecked') && listItems.total > 0) {
    return { rule: 'item_checked', facts: listItems.items.map((x) => ({ kind: 'item', id: x.id, checked: x.checked })) };
  }
  return null;
}

/** 記録のメモがまだ読めていない・読めない */
const historyFacts = (history: HistorySearchState): UnreadableFact[] => (
  history.status === 'loading' || history.status === 'failed' ? unreadable(history.status) : []
);

/** 検索の欄。`none` は、記録のメモも読み終えて 0 件の時だけ。権利と読み込みの状態の門は画面（`resolveSearchScreen`） */
export function routeSearch(input: SearchInput): SearchRoute {
  if (searchNeedle(input.text) === '') return { kind: 'prompt' };
  if (input.text.trim().length > SEARCH_QUERY_MAX_LENGTH) return { kind: 'too_long', max: SEARCH_QUERY_MAX_LENGTH };
  const hits = searchHits(input);
  const answer = hitAnswer(parseSearchTerms(input.text, input.language), hits);
  if (answer) return { kind: 'local', layer: 2, answer: { ...answer, hits } };
  const waiting = historyFacts(input.history);
  if (hits === null && waiting.length === 0) return { kind: 'none' };
  return { kind: 'local', layer: 1, answer: { rule: null, facts: waiting, hits } };
}

// ─── 相談の欄 ────────────────────────────────────────────────────────────────────

/** 日付か時刻らしい並び */
const DATE_OR_TIME = new RegExp([
  /\d{1,2}:\d{2}/, /\d{1,2} ?(?:時|点|點|시|am\b|pm\b)/, /\d{1,2} ?(?:月|월) ?\d{1,2} ?(?:日|号|號|일)/, /\d{4}-\d{1,2}-\d{1,2}/,
  /(?:^|[^\d])\d{1,2}\/\d{1,2}(?!\d)/, /\bday ?\d/, /\d ?日目/,
].map((r) => r.source).join('|'));

/** 地図のリンク・旅程らしい文（3 行以上で、日付か時刻のある行が 2 行以上）→「取り込みで開く」の案内。止めない */
export function handoffOf(text: string): Handoff {
  const lines = text.split(/\r\n|\r|\n/).filter((l) => l.trim() !== '');
  if (lines.length >= 3 && lines.filter((l) => DATE_OR_TIME.test(normalizeForSearch(l))).length >= 2) return 'itinerary';
  return findMapLinks(text).length > 0 || hasHttpMapLink(text) ? 'map_link' : null;
}

/** 使えない理由。順：権限 → 停止中 → 地域 → 圏外 → 枠 → 同意（送れないと分かる物の同意は取らない） */
export function aiBlockOf(gate: AiGate, use: AssistUse): AiBlock | null {
  if (gate.access !== 'full') return 'entitlement';
  if (!gate.available) return 'unavailable';
  if (!gate.regionAllowed) return 'region';
  if (!gate.online) return 'offline';
  // 1 回分の数は未定（null）の間は 1
  if (typeof gate.remaining === 'number' && gate.remaining < (ASSIST_LIMITS[use].units ?? 1)) return 'quota';
  return gate.consented ? null : 'consent';
}

const offerOf = (gate: AiGate, use: AssistUse): AiOffer => ({ use, blocked: aiBlockOf(gate, use) });

/** 相談の欄の振り分け。端末で答えられない時は `undecided`（`settleRoute` へ） */
export function routeConsult(input: ConsultInput): ConsultRoute | UndecidedRoute {
  if (searchNeedle(input.text) === '') return { kind: 'prompt' };
  const text = input.text.trim();
  const handoff = handoffOf(text);
  const max = ASSIST_LIMITS.trip_question.question_max_chars;
  if (assistCharCount(text) > max) return { kind: 'too_long', max, handoff };

  const hits = searchHits(input);
  const match = matchRule(text, input.language);
  const facts = match === null ? null : hubFacts(match, input);
  const hit = facts === null ? hitAnswer(parseSearchTerms(text, input.language), hits) : null;
  const local = (layer: 1 | 2, answer: LocalAnswer): ConsultRoute => (
    { kind: 'local', layer, answer, escalate: offerOf(input.ai, 'trip_question'), handoff }
  );
  if (match !== null && facts !== null) return local(2, { rule: match.rule, facts, hits });
  if (hit !== null) return local(2, { ...hit, hits });
  if (hits !== null) return local(1, { rule: null, facts: historyFacts(input.history), hits });
  return { kind: 'undecided', text, handoff, ai: input.ai };
}

/** 第 3 層を呼んで決める。答えが null・失敗・時間切れ・表に無い値なら、どれも同じ「簡易相談」の提案（第 4 層） */
export async function settleRoute(
  route: ConsultRoute | UndecidedRoute, judge: SmallJudge | null, timeoutMs: number,
): Promise<ConsultRoute> {
  if (route.kind !== 'undecided') return route;
  let use: AssistUse | null = null;
  if (judge !== null) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), timeoutMs); });
    const asked = new Promise<AssistUse | null>((resolve) => { resolve(judge({ text: route.text, uses: ASSIST_USES })); })
      .catch(() => null);
    const answered = await Promise.race([asked, timeout]);
    clearTimeout(timer);
    use = ASSIST_USES.find((u) => u === answered) ?? null;
  }
  return { kind: 'offer', layer: use === null ? 4 : 3, offer: offerOf(route.ai, use ?? 'trip_question'), handoff: route.handoff };
}

// ─── プランごとの入口（§3-7） ────────────────────────────────────────────────────

export type AskEntrances = { search: boolean; consult: boolean; buttons: boolean };

/** 出してよい入口。圏外・停止中・地域の外は入口を閉じない（`AiOffer.blocked` で理由を出す） */
export function askEntrances(access: ProPlusAccess, loadStatus: ProPlusLoadStatus): AskEntrances {
  const readable = loadStatus.status === 'ok' || loadStatus.status === 'empty';
  const search = readable && proPlusCapability(access, 'search').view;
  const ai = readable && access === 'full';
  return { search, consult: ai, buttons: ai };
}

// ─── 画面の文のキー ──────────────────────────────────────────────────────────────

/** 値でなく状態を言う答えの文。値のある答えは画面が作る（null） */
export function askFactKey(fact: AskFact): MessageKey | null {
  switch (fact.kind) {
    case 'not_registered': return 'proplus.ask.notRegistered';
    case 'none_upcoming': return 'proplus.ask.noneUpcoming';
    case 'rings_off': return 'proplus.ask.ringsOff';
    case 'domestic': return 'proplus.ask.domestic';
    case 'unreadable': return fact.state === 'loading' ? 'proplus.ui.loading' : 'proplus.ask.unreadable';
    default: return null;
  }
}

export const AI_BLOCK_KEYS: Record<AiBlock, MessageKey> = {
  entitlement: 'proplus.ui.access.upsell',
  unavailable: 'proplus.ask.blocked.unavailable',
  region: 'proplus.ask.blocked.region',
  offline: 'proplus.ask.blocked.offline',
  quota: 'proplus.ask.blocked.quota',
  consent: 'proplus.ask.blocked.consent',
};
export const HANDOFF_KEYS: Record<NonNullable<Handoff>, MessageKey> = {
  map_link: 'proplus.ask.handoff.mapLink',
  itinerary: 'proplus.ask.handoff.itinerary',
};
export const ASK_PROMPT_KEY: MessageKey = 'proplus.ask.prompt';
/** `{max}` を渡す */
export const ASK_TOO_LONG_KEY: MessageKey = 'proplus.ask.tooLong';

// ─── 名前の一致（ボタンからだけ使う） ────────────────────────────────────────────

/** 場所の無い予定の題に、スポットの名前（整えた後 2 字以上）が入っている組。2 つ以上なら全部返し、選ばない */
export function matchPlaces(
  events: readonly TripEvent[], places: readonly { id: string; name: string; deletedAt: string | null }[],
): readonly PlaceMatch[] {
  const names = places.filter((p) => isLive(p))
    .map((p) => ({ id: p.id, name: normalizeForSearch(p.name).trim() }))
    .filter((p) => Array.from(p.name).length >= 2);
  return events.filter((e) => isLive(e) && !e.placeId).flatMap((e) => {
    const title = normalizeForSearch(e.title);
    const placeIds = names.filter((p) => title.includes(p.name)).map((p) => p.id);
    return placeIds.length > 0 ? [{ eventId: e.id, placeIds }] : [];
  });
}

// ─── 件数の記録（§3-8。中身を持たない） ──────────────────────────────────────────

export const ASK_ENTRIES = ['search', 'consult', 'button'] as const;
export const ASK_RESULTS = ['answered', 'empty', 'offered', 'sent'] as const;
const ASK_LAYERS = [1, 2, 3, 4] as const;

export type AskCountEvent = {
  /** `YYYY-MM` */
  month: string;
  entry: (typeof ASK_ENTRIES)[number];
  layer: (typeof ASK_LAYERS)[number];
  /** 規則か用途。第 1 層は null */
  id: RuleId | AssistUse | null;
  result: (typeof ASK_RESULTS)[number];
};
/** 月 → `入口|層|id|結果` → 件数。今月と前の月だけ */
export type AskCounts = Readonly<Record<string, Readonly<Record<string, number>>>>;

const MONTH = /^\d{4}-(?:0[1-9]|1[0-2])$/;
const COUNT_IDS: readonly string[] = [...RULE_IDS, ...ASSIST_USES, 'none'];
const isCountKey = (key: string) => {
  const [entry, layer, id, result, ...rest] = key.split('|');
  return rest.length === 0 && (ASK_ENTRIES as readonly string[]).includes(entry) && ASK_LAYERS.some((l) => String(l) === layer)
    && COUNT_IDS.includes(id) && (ASK_RESULTS as readonly string[]).includes(result);
};
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function previousMonth(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

/**
 * 1 件数える。`counts` は保存から読んだままでよい（壊れた所は 0 から）。決まった語でできた鍵だけを残すので、打った文は入らない。
 * 形の違う出来事は数えない
 */
export function countAsk(counts: unknown, event: AskCountEvent): AskCounts {
  const key = `${event.entry}|${event.layer}|${event.id ?? 'none'}|${event.result}`;
  const valid = MONTH.test(event.month) && isCountKey(key);
  const out: Record<string, Record<string, number>> = {};
  if (isObject(counts)) {
    for (const [month, rows] of Object.entries(counts)) {
      if (!MONTH.test(month) || !isObject(rows)) continue;
      if (valid && month !== event.month && month !== previousMonth(event.month)) continue;
      out[month] = {};
      for (const [k, n] of Object.entries(rows)) {
        if (isCountKey(k) && typeof n === 'number' && Number.isSafeInteger(n) && n > 0) out[month][k] = n;
      }
    }
  }
  if (valid) {
    out[event.month] ??= {};
    out[event.month][key] = (out[event.month][key] ?? 0) + 1;
  }
  return out;
}
