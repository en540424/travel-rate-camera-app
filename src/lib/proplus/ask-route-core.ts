/**
 * PP-10 の振り分け（設計書 pp01-pp09-pp10 §3-2・§3-3・§3-5・§3-7・§3-8 の U4）。純粋な部品：画面・store・通信・保存を読まない。
 *
 * - 検索の欄（`routeSearch`）：端末の検索と、時刻・チェックの答えだけ。**返り値の型に AI の道が無い**
 * - 相談の欄（`routeConsult` → `settleRoute`）：端末の答えは必ず `escalate` を持つ。AI は「提案」まで（ここには送る関数が無い）
 * - 検索と規則は同じ問いに両方流して、1 つの答えにする
 * - ハブの値は `trip-hub-core` の結果（`use-trip-hub` が返す `base`・`plus`・`dayDigest`）をそのまま読む。日付・「今」「次」はここで計算しない
 * - 値が無い＝`not_registered`、読み込み中・読めない＝`unreadable`。混ぜない（保存の結果が分からない間は「無い」と言わない）
 * - 答えは旅行の id を持つ（画面が旅行名と「この旅行の全体」を出す）
 *
 * 語の表は設計書 §3-5 の表から作った（試験が設計書と突き合わせる）。母語話者の確認の前。
 */

import { CURRENCY_CODES, type CurrencyCode } from '../../constants/currencies';
import type { CategoryTotal } from '../../db/queries/trip-category-totals';
import type { HubCategories } from '../../hooks/use-trip-hub-shared';
import type { MessageKey } from '../../i18n';
import { DICTIONARIES } from '../../i18n/dict/index';
import { isAppLanguage, type AppLanguage } from '../../i18n/i18n-core';

import { ASSIST_LIMITS, ASSIST_USES, assistCharCount, assistHasVisible, type AssistUse, type PlaceMatch } from './assist-contract-core';
import { findMapLinks, hasHttpMapLink } from './map-link-core';
import type { ProPlusAccess } from './proplus-access-core';
import { proPlusCapability } from './proplus-permissions-core';
import { searchProPlus, type SearchResult } from './proplus-search-core';
import { isLive, type ProPlusLoadStatus, type ProPlusStateV2 } from './proplus-v2-core';
import { SEARCH_QUERY_MAX_LENGTH, type HistorySearchState } from './search-screen-core';
import { normalizeForSearch, searchNeedle } from './search-normalize-core';
import { parseSearchTerms, stripAccents, type ParsedSearch } from './search-terms-core';
import { groupEventsByDay, type TripEvent } from './trip-events-core';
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

/** `tripId`＝その答えがどの旅行の物か。null＝日常の買い物・旅行が無い */
type OfTrip = { tripId: number | null };
type HitBody = { kind: 'event'; id: string } | { kind: 'item'; id: string; checked: boolean };
type UnreadableBody = { kind: 'unreadable'; state: 'loading' | 'failed' };
export type HitFact = HitBody & OfTrip;
export type UnreadableFact = UnreadableBody & OfTrip;
/** 分類別の合計。`not_read`＝読んでいない（聞かれていない・旅行が無い） */
export type CategoryPart =
  | { state: 'ready'; rows: readonly CategoryTotal[] }
  | { state: 'locked' | 'loading' | 'failed' | 'not_read' };
/** 時刻つきの予定の間の空き。`full`＝2 件以上あって空きが無い・`too_few`＝空きを測れる予定が 2 件に満たない */
export type GapStatus = 'some' | 'full' | 'too_few';
type FactBody =
  | HitBody
  | UnreadableBody
  | { kind: 'reminder'; id: string; fireAt: string }
  /** 契約切れ・終了した旅行は鳴らない */
  | { kind: 'rings_off' }
  | { kind: 'budget'; remaining: number; budget: number; purchased: number; currency: string }
  | { kind: 'count'; of: 'shopping_trip' | 'shopping_daily' | 'packing'; value: number }
  | ({ kind: 'rate' } & Pick<HubRate, 'usable' | 'storedRate' | 'date' | 'fetchedAt' | 'local' | 'home' | 'mode'>)
  /** 自動のレートをまだ一度も取っていない */
  | { kind: 'rate_not_fetched' }
  /** 国内の旅行は換算のレートが要らない */
  | { kind: 'domestic' }
  /** 明日の要約・重なり・空き時間。`overlaps` は、宿泊と日中の予定のような片方だけ長い組を除いた後 */
  | { kind: 'day'; digest: DayDigest; gaps: GapStatus }
  /** 日の語が無い「重なり」：旅行の全部 */
  | { kind: 'overlaps'; pairs: readonly HubOverlap[] }
  | { kind: 'totals'; purchased: number; candidate: number; byCategory: CategoryPart; currency: string }
  /** 予定の登録はあるが、この後の予定が無い */
  | { kind: 'none_upcoming' }
  /** リマインダーの登録はあるが、これから鳴る物が無い */
  | { kind: 'no_reminder_soon' }
  /** これから鳴る物はあるが、この旅行の分は通知の予約に入っていない（件数の上限） */
  | { kind: 'reminder_unscheduled'; count: number }
  | { kind: 'not_registered' };
export type AskFact = FactBody & OfTrip;

/** 検索の結果の束。記録のメモは非同期なので、読み取りの状態ごと受ける */
export type SearchHits = { data: SearchResult; history: HistorySearchState };
/** `tripId`＝開いている旅行（規則の答えはこの旅行の物）。無ければ null */
export type LocalAnswer = { rule: RuleId | null; facts: readonly AskFact[]; hits: SearchHits | null; tripId: number | null };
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
export type AskHub = { base: TripHubBase; plus: TripHubPlus; categories: HubCategories; dayDigest: (date: string) => DayDigestResult };

export type SearchInput = {
  text: string;
  language: AppLanguage;
  state: ProPlusStateV2;
  nowMs: number;
  history: HistorySearchState;
};
export type ConsultInput = SearchInput & {
  hub: AskHub;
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
/** `history`＝記録のメモが読み込み中・読めないまま 0 件（「無い」ではない） */
export type UndecidedRoute = { kind: 'undecided'; text: string; handoff: Handoff; ai: AiGate; history: 'loading' | 'failed' | null };

/** 第 3 層の口。**通信しない物だけ**を入れる（入れると、文が押さないうちに外へ出る） */
export type SmallJudge = (q: { text: string; uses: readonly AssistUse[] }) => Promise<AssistUse | null>;

// 型の上の約束：検索の欄の答えに AI の道は無い（足すと tsc が落ちる）
type Nothing<T extends never> = T;
type KeysOfUnion<T> = T extends unknown ? keyof T : never;
type AiKeys = 'offer' | 'escalate' | 'blocked' | 'use';
export type SearchRouteHasNoAi = [
  Nothing<Extract<KeysOfUnion<SearchRoute>, AiKeys>>,
  Nothing<Extract<SearchRoute['kind'], 'offer' | 'undecided'>>,
  Nothing<Extract<KeysOfUnion<SearchAnswer> | KeysOfUnion<SearchAnswer['facts'][number]> | keyof SearchHits, AiKeys>>,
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
    xOther: /次の旅行|日目|日間|去年|昨年|来年/.source,
    xThing: /フライト|飛行機|便|ホテル/.source,
    xCat: /食費|食事|飲食|お土産|土産|衣類|服|交通|娯楽|宿泊費|ホテル代/.source,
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
    xOther: /next trip|first day|second day|third day|last year|next year/.source,
    xThing: /flight|hotel|restaurant/.source,
    xCat: /food|meal|meals|dining|souvenir|souvenirs|gift|gifts|clothing|clothes|transport|transportation|entertainment/.source,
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
    xOther: /다음 여행|째 날|일간|작년|내년/.source,
    xThing: /비행기|항공|호텔/.source,
    xCat: /식사|식비|기념품|선물|의류|옷|교통|오락/.source,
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
    xOther: /下一个旅行|下次旅行|第一天|第二天|第三天|去年|明年/.source,
    xThing: /航班|飞机|酒店/.source,
    xCat: /餐饮|餐费|伙食|吃饭|纪念品|特产|服装|衣服|交通|娱乐/.source,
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
    xOther: /下一個旅行|下次旅行|第一天|第二天|第三天|去年|明年/.source,
    xThing: /航班|飛機|飯店|酒店/.source,
    xCat: /餐飲|餐費|伙食|吃飯|伴手禮|紀念品|服飾|衣服|交通|娛樂/.source,
  },
  th: {
    xDay: /มะรืน|เมื่อวาน|สัปดาห์|อาทิตย์|เดือน|ครั้งก่อน|วันจันทร์|วันอังคาร|วันพุธ|วันพฤหัส|วันศุกร์|วันเสาร์/.source,
    xWhere: /ที่ไหน|ตรงไหน/.source,
    xTime: /เวลา|ชั่วโมง|นาที|กี่วัน|เน็ต/.source,
    xPlan: /แผนที่|รถไฟ|รถเมล์|รถบัส|เรือ|พิพิธภัณฑ์/.source,
    xRate: /เรทติ้ง|ห้อง|โรงแรม|ค่าธรรมเนียม/.source,
    xBudget: /สงบ/.source,
    xSpent: /ควร/.source,
    xShop: /เงิน|เท่าไหร่|เท่าไร/.source,
    xPack: /โหลด|น้ำหนัก|ฝาก/.source,
    xOther: /ทริปถัดไป|ทริปหน้า|วันที่|ปีที่แล้ว|ปีหน้า/.source,
    xThing: /เที่ยวบิน|โรงแรม/.source,
    xCat: /อาหาร|ของฝาก|เสื้อผ้า|การเดินทาง|ค่าเดินทาง|ความบันเทิง/.source,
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
    xOther: /proximo viaje|primer dia|segundo dia|tercer dia|ano pasado/.source,
    xThing: /vuelo|hotel|restaurante/.source,
    xCat: /comida|comidas|recuerdos|regalos|ropa|transporte|ocio/.source,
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
    xOther: /prochain voyage|premier jour|deuxieme jour|troisieme jour|annee derniere/.source,
    xThing: /vol|hotel|restaurant/.source,
    xCat: /repas|nourriture|souvenir|souvenirs|cadeau|cadeaux|vetements|transport|transports|loisirs/.source,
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
    xOther: /nachste reise|nachsten reise|ersten tag|zweiten tag|dritten tag|letztes jahr/.source,
    xThing: /flug|hotel|restaurant/.source,
    xCat: /essen|souvenir|souvenirs|geschenke|kleidung|transport|unterhaltung/.source,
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
    xOther: /proxima viagem|primeiro dia|segundo dia|terceiro dia|ano passado/.source,
    xThing: /voo|hotel|restaurante/.source,
    xCat: /refeicao|refeicoes|comida|alimentacao|lembrancas|presentes|roupa|roupas|transporte|lazer/.source,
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
    xOther: /perjalanan berikutnya|hari pertama|hari kedua|hari ketiga|tahun lalu/.source,
    xThing: /penerbangan|hotel|restoran/.source,
    xCat: /makanan|makan|oleh-oleh|pakaian|baju|transportasi|hiburan/.source,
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
    xOther: /chuyến đi tiếp theo|ngày thứ|năm ngoái|năm sau/.source,
    xThing: /chuyến bay|khách sạn/.source,
    xCat: /ăn uống|đồ ăn|quà|quần áo|di chuyển|đi lại|giải trí/.source,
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
    xOther: /prossimo viaggio|primo giorno|secondo giorno|terzo giorno|anno scorso/.source,
    xThing: /volo|hotel|ristorante/.source,
    xCat: /pasto|pasti|cibo|souvenir|regali|abiti|vestiti|trasporto|trasporti|intrattenimento/.source,
  },
};

type Rule = { id: HubRuleId; target: readonly string[]; ask: readonly string[]; not: readonly string[] };
const DAY_WORDS = ['today', 'tomorrow'] as const;
const RULES: readonly Rule[] = [
  { id: 'overlaps', target: ['S'], ask: ['overlap'], not: ['xDay', 'xPlan'] },
  { id: 'gaps', target: ['S', ...DAY_WORDS], ask: ['free'], not: ['xDay', 'xPlan'] },
  { id: 'budget_left', target: ['B'], ask: ['left'], not: [...DAY_WORDS, 'xDay', 'xWhere', 'xTime', 'xBudget', 'xCat'] },
  { id: 'next_reminder', target: ['R'], ask: ['next', 'when'], not: [...DAY_WORDS, 'xDay', 'xRemind'] },
  { id: 'next_event', target: ['S'], ask: ['next'], not: ['xDay', 'xPlan', 'xThing'] },
  { id: 'day_events', target: ['S'], ask: DAY_WORDS, not: ['xDay', 'xPlan'] },
  { id: 'rate_now', target: ['X'], ask: ['now', 'much'], not: ['tomorrow', 'xDay', 'xWhere', 'xRate'] },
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
      if (has(l, rule.target) && has(l, rule.ask) && !languages.some((x) => has(x, ['xOther', ...rule.not]))) {
        return { rule: rule.id, today: languages.some((x) => has(x, ['today'])), tomorrow: languages.some((x) => has(x, ['tomorrow'])) };
      }
    }
  }
  return null;
}

// ─── 文の中の通貨 ────────────────────────────────────────────────────────────────

const codesNamed = (word: string): readonly CurrencyCode[] => CURRENCY_CODES.filter((c) => (
  ruleText(DICTIONARIES.en[`currency.name.${c}`] as string).includes(word)
));

type CurrencyGroup =
  | 'dollar' | 'euro' | 'pound' | 'krw' | 'jpy' | 'cny' | 'twd' | 'hkd' | 'aud' | 'thb' | 'chf' | 'peso' | 'rupee' | 'idr' | 'lira'
  | 'brl' | 'myr' | 'aed' | 'krone' | 'pln' | 'huf' | 'zar' | 'ils' | 'sar' | 'vnd';

const GROUP_CODES: Readonly<Record<CurrencyGroup, readonly CurrencyCode[]>> = {
  dollar: codesNamed('dollar'), euro: ['EUR'], pound: ['GBP', 'EGP'], krw: ['KRW'], jpy: ['JPY'], cny: ['CNY'], twd: ['TWD'], hkd: ['HKD'], aud: ['AUD'],
  thb: ['THB'], chf: ['CHF'], peso: ['MXN', 'PHP'], rupee: ['INR', 'IDR'], idr: ['IDR'], lira: ['TRY'], brl: ['BRL'], myr: ['MYR'], aed: ['AED'],
  krone: ['DKK', 'NOK', 'SEK', 'CZK'], pln: ['PLN'], huf: ['HUF'], zar: ['ZAR'], ils: ['ILS'], sar: ['SAR'], vnd: ['VND'],
};

/**
 * 通貨の呼び方（通貨の辞書の名前の外）。画面の言語と英語の表だけを見る。**紛れない言い方だけ**：見落としは害が小さい（画面は通貨の組を必ず出す）が、
 * 普通の語に当たると正しい問いの答えが消える（フランス・프랑스・元のレート・won・livre・Rand・Bảng tỷ giá）
 */
const CURRENCY_WORDS: Readonly<Record<AppLanguage, Partial<Record<CurrencyGroup, RegExp>>>> = {
  ja: {
    dollar: /ドル/, euro: /ユーロ/, pound: /ポンド/, krw: /ウォン/, cny: /中国元/, twd: /台湾元|台湾ドル/, thb: /バーツ/, peso: /ペソ/, rupee: /ルピー/,
    idr: /ルピア/, brl: /レアル/, myr: /リンギット/, aed: /ディルハム/, krone: /クローネ|クローナ|コルナ/, pln: /ズウォティ/, huf: /フォリント/, ils: /シェケル/, sar: /リヤル/,
  },
  en: {
    dollar: /dollar|dollars/, euro: /euro|euros/, pound: /pound|pounds/, krw: /korean won/, jpy: /yen/, cny: /yuan|renminbi/, thb: /baht/, chf: /swiss franc/,
    peso: /peso|pesos/, rupee: /rupee|rupees/, idr: /rupiah/, lira: /lira/, brl: /reais/, myr: /ringgit/, aed: /dirham|dirhams/,
    krone: /krone|kroner|krona|kronor|koruna/, pln: /zloty/, huf: /forint/, zar: /south african rand/, ils: /shekel|shekels/, sar: /riyal|riyals/,
  },
  ko: {
    dollar: /달러/, euro: /유로/, pound: /파운드/, krw: /원화/, jpy: /엔화|일본 엔/, cny: /위안화/, thb: /바트/, peso: /페소/, rupee: /루피/, idr: /루피아/,
    lira: /리라/, brl: /헤알/, myr: /링깃/, aed: /디르함/, krone: /크로네|크로나|코루나/, pln: /즈워티/, huf: /포린트/, ils: /셰켈/, sar: /리얄/,
  },
  'zh-Hans': {
    dollar: /美元|美金/, euro: /欧元/, pound: /英镑/, krw: /韩元|韩币/, jpy: /日元|日币/, cny: /人民币/, twd: /台币/, hkd: /港币/, aud: /澳币/, thb: /泰铢|泰币/,
    chf: /瑞士法郎/, peso: /比索/, rupee: /卢比/, lira: /里拉/, brl: /雷亚尔/, myr: /林吉特|令吉/, aed: /迪拉姆/, krone: /克朗/, pln: /兹罗提/, huf: /福林/,
    zar: /兰特/, ils: /谢克尔/, sar: /里亚尔/,
  },
  'zh-Hant': {
    dollar: /美元|美金/, euro: /歐元/, pound: /英鎊/, krw: /韓元|韓幣/, jpy: /日圓|日幣/, cny: /人民幣/, twd: /臺幣|台幣/, hkd: /港幣/, aud: /澳幣/, thb: /泰銖|泰幣/,
    chf: /瑞士法郎/, peso: /披索/, rupee: /盧比/, lira: /里拉/, brl: /雷亞爾/, myr: /林吉特|令吉/, aed: /迪拉姆/, krone: /克朗/, pln: /茲羅提/, huf: /福林/,
    zar: /蘭特/, ils: /謝克爾/, sar: /里亞爾/,
  },
  th: {
    dollar: /ดอลลาร์/, euro: /ยูโร/, pound: /ปอนด์/, jpy: /เยน/, cny: /หยวน/, thb: /บาท/, peso: /เปโซ/, rupee: /รูปี/, idr: /รูเปียห์/, lira: /ลีรา/, brl: /เรอัล/,
    myr: /ริงกิต/, aed: /เดอร์แฮม/, krone: /โครน|โครูนา/, pln: /ซลอตี/, huf: /โฟรินต์/, zar: /แรนด์/, ils: /เชเกล/, sar: /ริยาล/,
  },
  es: {
    dollar: /dolar|dolares/, euro: /euro|euros/, pound: /libra|libras/, jpy: /yen|yenes/, cny: /yuan/, peso: /peso|pesos/, rupee: /rupia|rupias/, lira: /lira/,
    krone: /corona|coronas/,
  },
  fr: {
    dollar: /dollar|dollars/, euro: /euro|euros/, pound: /livre sterling|livres sterling/, jpy: /yen|yens/, cny: /yuan/, chf: /francs suisses/, peso: /peso|pesos/,
    rupee: /roupie|roupies/, krone: /couronne|couronnes/,
  },
  de: {
    dollar: /dollar/, euro: /euro/, pound: /pfund/, jpy: /yen/, cny: /yuan/, peso: /peso/, rupee: /rupie/, lira: /lira/, krone: /krone|kronen/, pln: /zloty/, huf: /forint/,
  },
  pt: {
    dollar: /dolar|dolares/, euro: /euro|euros/, pound: /libra|libras/, jpy: /iene|ienes/, cny: /yuan/, peso: /peso|pesos/, rupee: /rupia|rupias/, lira: /lira/,
    brl: /reais/, krone: /coroa|coroas/,
  },
  id: {
    dollar: /dolar/, euro: /euro/, pound: /pound/, jpy: /yen/, cny: /yuan/, thb: /baht/, peso: /peso/, rupee: /rupee/, idr: /rupiah/, lira: /lira/, myr: /ringgit/,
    aed: /dirham/, sar: /riyal/,
  },
  vi: { dollar: /đô la/, euro: /euro/, pound: /bảng anh/, jpy: /yên nhật/, cny: /nhân dân tệ/, thb: /baht/, rupee: /rupee/, idr: /rupiah/ },
  it: {
    dollar: /dollaro|dollari/, euro: /euro/, pound: /sterlina|sterline/, jpy: /yen/, cny: /yuan/, chf: /franchi svizzeri/, peso: /peso|pesos/, rupee: /rupia/, lira: /lira/,
    krone: /corona|corone/,
  },
};
/** 通貨の記号（どの言語でも） */
const CURRENCY_SIGNS: readonly (readonly [string, readonly CurrencyCode[]])[] = [
  ['$', GROUP_CODES.dollar], ['€', ['EUR']], ['£', ['GBP', 'EGP']], ['₩', ['KRW']], ['¥', ['JPY', 'CNY']], ['฿', ['THB']],
];
/** 通貨の辞書の名前のうち、それだけでは普通の語の中に出る物（오늘엔・yên tâm）。呼び方の表の形で数える */
const AMBIGUOUS_NAMES = /^(?:엔|yên)$/;
/** 小文字で打っても通貨コードとみなさない（英語の try・フランス語の ils） */
const CODE_WORDS: ReadonlySet<string> = new Set(['try', 'ils']);

type Mention = { from: number; to: number; codes: readonly CurrencyCode[] };

/** カタカナだけの呼び方は、後ろがカタカナなら別の語（ドルトムント・ユーロスター）。「ドルレート」は数える */
const KATAKANA_ONLY = /^[ァ-ヿ]+$/;
const RATE_AFTER = /^レート/;
/** 末尾が「ドル」の普通の語。辞書に無い国のドル（ジャマイカドルなど）は通貨のまま数えるので、前がカタカナかでは決めない */
const NOT_DOLLAR = /(?:キャン|アイ|ハン|バン|スピン|ニー|ハー|プー|ヌー|シー|ガー|レー|サ|ミ|パ|リ)ドル$/;
/** ベトナム語の画面で印の無い文では数えない（yen tâm の yen・đó là の do la と分けられない） */
const UNMARKED_VI = /^(?:yen|do la)$/;

/** `subject` の中の `word`。英字の語は前後の境目を見る（複数形の s は許す） */
function spansOf(subject: string, word: string, codes: readonly CurrencyCode[]): Mention[] {
  const edge = LATIN_WORD.test(stripAccents(word));
  const out: Mention[] = [];
  for (let at = subject.indexOf(word); at !== -1; at = subject.indexOf(word, at + 1)) {
    const end = at + word.length;
    const after = subject.charAt(end) === 's' ? subject.charAt(end + 1) : subject.charAt(end);
    if (edge && (LATIN_LETTER.test(stripAccents(subject.charAt(at - 1))) || LATIN_LETTER.test(stripAccents(after)))) continue;
    if (KATAKANA_ONLY.test(word) && KATAKANA.test(subject.charAt(end)) && !RATE_AFTER.test(subject.slice(end))) continue;
    if (NOT_DOLLAR.test(subject.slice(0, end))) continue;
    out.push({ from: at, to: end, codes });
  }
  return out;
}

/** 文が名指しした通貨（1 つの呼び方ごとに、あり得るコードの並び）。コード・記号と、画面の言語と英語の通貨名・呼び方 */
export function mentionedCurrencies(text: string, language: AppLanguage): readonly (readonly CurrencyCode[])[] {
  const typed = ruleText(text);
  const plain = stripAccents(typed);
  // ベトナム語の画面は、文に印があれば印ごと比べる（đó là と đô la・yên tâm と yen を分ける。英語の表の語も同じ）
  const marked = plain !== typed;
  const found: Mention[] = [];
  const screen = isAppLanguage(language) ? language : 'en';
  const languages = [...new Set<AppLanguage>([screen, 'en'])];
  const look = (word: string, codes: readonly CurrencyCode[]) => {
    const keep = screen === 'vi' && marked;
    const compared = keep ? ruleText(word) : stripAccents(ruleText(word));
    if (screen === 'vi' && !marked && UNMARKED_VI.test(compared)) return;
    found.push(...spansOf(keep ? typed : plain, compared, codes));
  };
  for (const code of CURRENCY_CODES) {
    const lower = code.toLowerCase();
    if (!CODE_WORDS.has(lower) || new RegExp(`(^|[^A-Za-z])${code}($|[^A-Za-z])`).test(text)) found.push(...spansOf(plain, lower, [code]));
    for (const l of languages) {
      const name = DICTIONARIES[l][`currency.name.${code}`] as string;
      if (!AMBIGUOUS_NAMES.test(ruleText(name))) look(name, [code]);
    }
  }
  for (const l of languages) {
    for (const [group, pattern] of Object.entries(CURRENCY_WORDS[l]) as [CurrencyGroup, RegExp][]) {
      for (const word of pattern.source.split('|')) look(word, GROUP_CODES[group]);
    }
  }
  for (const [sign, codes] of CURRENCY_SIGNS) found.push(...spansOf(plain, sign, codes));
  // 通貨の名前を先に見つけた順に採る（「豪ドル」の中の「ドル」は数えない）。同じ所は、あり得るコードを足す
  const taken: Mention[] = [];
  for (const m of found) {
    const same = taken.find((x) => x.from === m.from && x.to === m.to);
    if (same) same.codes = [...same.codes, ...m.codes];
    else if (!taken.some((x) => m.from < x.to && x.from < m.to)) taken.push({ ...m });
  }
  return taken.map((m) => m.codes);
}

/** 文の通貨が、旅行の通貨（local・home）でない物を含む。旅行の通貨が分からない時は偽（値は答えない状態なので） */
function asksOtherCurrency(input: ConsultInput): boolean {
  const base = input.hub.base;
  if (base.kind !== 'trip') return false;
  const own = base.rate.state === 'ready' ? [base.rate.value.local, base.rate.value.home]
    : base.rate.reason === 'domestic' && base.records.state === 'ready' ? [base.records.value.currency] : null;
  return own !== null && mentionedCurrencies(input.text, input.language).some((codes) => !codes.some((c) => own.includes(c)));
}

// ─── ハブの値の答え ──────────────────────────────────────────────────────────────

const NOT_REGISTERED: readonly FactBody[] = [{ kind: 'not_registered' }];
const NONE_UPCOMING: readonly FactBody[] = [{ kind: 'none_upcoming' }];
const unreadable = (state: 'loading' | 'failed'): UnreadableBody[] => [{ kind: 'unreadable', state }];
const ofTrip = <T extends FactBody>(facts: readonly T[], tripId: number | null): (T & OfTrip)[] => facts.map((f) => ({ ...f, tripId }));
const hubTripId = (input: ConsultInput): number | null => (input.hub.base.kind === 'trip' ? input.hub.base.trip.id : null);

/** `ready` でないハブの状態 → 答え。null＝この規則では答えない（権利が無い） */
function closedFacts(kind: Exclude<TripHubPlus['kind'], 'ready'>): readonly FactBody[] | null {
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

function baseFacts(rule: 'budget_left' | 'rate_now' | 'record_totals', input: ConsultInput): readonly FactBody[] {
  const base = input.hub.base;
  if (base.kind === 'loading') return unreadable('loading');
  if (base.kind === 'failed') return unreadable('failed');
  if (base.kind !== 'trip') return NOT_REGISTERED;
  if (rule === 'rate_now') {
    if (base.rate.state === 'none') {
      if (base.rate.reason === 'domestic') return [{ kind: 'domestic' }];
      return base.rate.reason === 'notFetched' ? [{ kind: 'rate_not_fetched' }] : NOT_REGISTERED;
    }
    const { usable, storedRate, date, fetchedAt, local, home, mode } = base.rate.value;
    return [{ kind: 'rate', usable, storedRate, date, fetchedAt, local, home, mode }];
  }
  if (rule === 'budget_left') {
    const part = base.budget;
    if (part.state === 'none') return NOT_REGISTERED;
    if (part.state !== 'ready') return unreadable(part.state);
    const { remaining, budget, purchased, currency } = part.value;
    return [{ kind: 'budget', remaining, budget, purchased, currency }];
  }
  const part = base.records;
  if (part.state === 'none') return NOT_REGISTERED;
  if (part.state !== 'ready') return unreadable(part.state);
  const r = part.value;
  if (r.purchasedCount + r.candidateCount === 0) return NOT_REGISTERED;
  return [{ kind: 'totals', purchased: r.purchasedTotal, candidate: r.candidateTotal, byCategory: categoryPart(input.hub.categories, base.trip.id), currency: r.currency }];
}

/** 分類別の合計。ほかの旅行の値は「読み込み中」（前の旅行の値を出さない） */
function categoryPart(categories: HubCategories, tripId: number): CategoryPart {
  switch (categories.state) {
    case 'ready': return categories.value.tripId === tripId ? { state: 'ready', rows: categories.value.rows } : { state: 'loading' };
    case 'idle':
    case 'none': return { state: 'not_read' };
    default: return { state: categories.state };
  }
}

/** 空きの意味。空きは、長い滞在でない時刻つきの予定の間で測る（`buildDayDigest`） */
function gapStatus(digest: DayDigest, allDayIds: ReadonlySet<string>): GapStatus {
  if (digest.gaps.length > 0) return 'some';
  const timed = [...digest.continuing, ...digest.events].filter((id) => !allDayIds.has(id) && !digest.spanning.includes(id));
  return timed.length >= 2 ? 'full' : 'too_few';
}

const allDayIdsOf = (input: ConsultInput): ReadonlySet<string> => new Set(input.state.events.filter((e) => e.allDay).map((e) => e.id));

/** 「今日」「明日」の要約。終了した旅行には今日も明日も無い。2 日を聞かれた時は、空の日も「0 件の日」として並べる（どちらの日かが分かる） */
function dayFacts(input: ConsultInput, plus: Extract<TripHubPlus, { kind: 'ready' }>, match: RuleMatch): readonly FactBody[] {
  if (plus.today === null) return plus.sections.events === 0 ? NOT_REGISTERED : NONE_UPCOMING;
  const dates = [
    ...(match.today || !match.tomorrow ? [plus.today.date] : []),
    ...(match.tomorrow ? [nextLocalDate(plus.today.date)] : []),
  ];
  const allDay = allDayIdsOf(input);
  const facts: FactBody[] = [];
  let any = false;
  for (const date of dates) {
    if (date === null) return unreadable('failed');
    const result = input.hub.dayDigest(date);
    if (result.kind === 'invalid_date') return unreadable('failed');
    if (result.kind !== 'ready') return closedFacts(result.kind) ?? NOT_REGISTERED;
    const digest = { ...result.digest, overlaps: notable(result.digest.overlaps) };
    any ||= digest.events.length + digest.continuing.length > 0;
    facts.push({ kind: 'day', digest, gaps: gapStatus(digest, allDay) });
  }
  return any ? facts : NOT_REGISTERED;
}

/**
 * 次の予定：ハブの時刻つきの予定と、今日から後で最初に終日の予定がある日の終日の予定（ハブの `nextEvent` は終日を含まない）。
 * 終日は、時刻つきの予定の日かそれより前の物だけ。並びは日付の順（同じ日は終日が先）。どちらも無い時だけ「無い」
 */
function nextEventFacts(input: ConsultInput, plus: Extract<TripHubPlus, { kind: 'ready' }>, tripId: number | null): readonly FactBody[] {
  const s = plus.sections;
  const today = plus.today?.date;
  const days = tripId === null ? [] : groupEventsByDay(input.state.events.filter((e) => isLive(e)), tripId);
  const timedId = s.nextEvent?.id;
  const timedDate = days.find((d) => d.events.some((e) => e.id === timedId))?.date;
  const day = today === undefined ? undefined : days.find((d) => d.date >= today && d.events.some((e) => e.allDay));
  const allDay = day !== undefined && (timedDate === undefined || day.date <= timedDate) ? day.events.filter((e) => e.allDay).map((e) => e.id) : [];
  const ids = [...allDay, ...(timedId === undefined ? [] : [timedId])];
  if (ids.length > 0) return ids.map((id) => ({ kind: 'event', id }));
  return s.events === 0 ? NOT_REGISTERED : NONE_UPCOMING;
}

/** 「無い」「0 件」と言っている答え（保存の結果が分からない間は言わない） */
function saysNone(fact: FactBody, rule: HubRuleId): boolean {
  switch (fact.kind) {
    case 'not_registered':
    case 'none_upcoming':
    case 'no_reminder_soon': return true;
    case 'count': return fact.value === 0;
    case 'overlaps': return fact.pairs.length === 0;
    case 'day':
      return fact.digest.events.length + fact.digest.continuing.length === 0
        || (rule === 'overlaps' && fact.digest.overlaps.length === 0) || (rule === 'gaps' && fact.gaps !== 'some');
    default: return false;
  }
}

function hubFacts(match: RuleMatch, input: ConsultInput): readonly AskFact[] | null {
  const rule = match.rule;
  const tripId = hubTripId(input);
  if (rule === 'budget_left' || rule === 'rate_now' || rule === 'record_totals') {
    // ほかの通貨のレートを聞かれた時は、この旅行のレートを答えない
    if (rule === 'rate_now' && asksOtherCurrency(input)) return null;
    return ofTrip(baseFacts(rule, input), tripId);
  }
  const plus = input.hub.plus;
  if (plus.kind !== 'ready') {
    // 保存の結果が分からない間は「未登録」「0 件」と言わない
    const unsaved = plus.kind === 'no_trip' && plus.notice === 'saveUnknown';
    if (unsaved && !(rule === 'shopping_left' && plus.dailyShoppingUnchecked > 0)) return ofTrip(unreadable('failed'), tripId);
    if (plus.kind === 'no_trip' && rule === 'shopping_left' && plus.dailyShoppingTotal > 0) {
      return ofTrip([{ kind: 'count', of: 'shopping_daily', value: plus.dailyShoppingUnchecked }], null);
    }
    const closed = closedFacts(plus.kind);
    return closed === null ? null : ofTrip(closed, tripId);
  }
  const facts = plusFacts(match, input, plus, tripId);
  if (facts === null) return null;
  if (plus.notice === 'saveUnknown' && facts.some((f) => saysNone(f, rule))) return ofTrip(unreadable('failed'), tripId);
  // 日常の買い物は、どの旅行の物でもない
  return facts.map((f) => ({ ...f, tripId: f.kind === 'count' && f.of === 'shopping_daily' ? null : tripId }));
}

function plusFacts(
  match: RuleMatch, input: ConsultInput, plus: Extract<TripHubPlus, { kind: 'ready' }>, tripId: number | null,
): readonly FactBody[] | null {
  const s = plus.sections;
  switch (match.rule) {
    case 'overlaps':
      if (match.today || match.tomorrow) return dayFacts(input, plus, match);
      return s.events === 0 ? NOT_REGISTERED : [{ kind: 'overlaps', pairs: notable(s.overlaps) }];
    case 'gaps':
    case 'day_events':
      return dayFacts(input, plus, match);
    case 'next_event':
      return nextEventFacts(input, plus, tripId);
    case 'next_reminder': {
      const next = s.nextReminder;
      switch (next.state) {
        case 'ready': {
          const fact: FactBody = { kind: 'reminder', id: next.value.id, fireAt: next.value.fireAt };
          return next.unscheduled === undefined ? [fact] : [fact, { kind: 'reminder_unscheduled', count: next.unscheduled }];
        }
        case 'loading':
        case 'failed': return unreadable(next.state);
        case 'ringsOff':
        case 'ended': return s.reminders === 0 ? NOT_REGISTERED : [{ kind: 'rings_off' }];
        case 'none':
          if (next.unscheduled !== undefined) return [{ kind: 'reminder_unscheduled', count: next.unscheduled }];
          return s.reminders === 0 ? NOT_REGISTERED : [{ kind: 'no_reminder_soon' }];
      }
      break;
    }
    case 'shopping_left': {
      const facts: FactBody[] = [];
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
    return { rule: 'event_time', facts: events.items.map((e) => ({ kind: 'event', id: e.id, tripId: e.tripId })) };
  }
  if (asked('checked', 'unchecked') && listItems.total > 0) {
    return { rule: 'item_checked', facts: listItems.items.map((x) => ({ kind: 'item', id: x.id, checked: x.checked, tripId: x.tripId })) };
  }
  return null;
}

/** 開いている旅行の予定とリスト（日常の分も）だけで答える。無ければ null */
function ownAnswer(input: ConsultInput, parsed: ParsedSearch, tripId: number | null): ReturnType<typeof hitAnswer> {
  if (tripId === null) return null;
  const state = {
    ...input.state,
    events: input.state.events.filter((e) => e.tripId === tripId),
    listItems: input.state.listItems.filter((x) => x.tripId === tripId || x.tripId === null),
  };
  return hitAnswer(parsed, searchHits({ ...input, state, history: { status: 'idle' } }));
}

const waitingOf = (history: HistorySearchState): 'loading' | 'failed' | null => (
  history.status === 'loading' || history.status === 'failed' ? history.status : null
);
/** 記録のメモがまだ読めていない・読めない */
const historyFacts = (history: HistorySearchState, tripId: number | null): UnreadableFact[] => {
  const state = waitingOf(history);
  return state === null ? [] : ofTrip(unreadable(state), tripId);
};

/** 検索の欄。`none` は、記録のメモも読み終えて 0 件の時だけ。権利と読み込みの状態の門は画面（`resolveSearchScreen`） */
export function routeSearch(input: SearchInput): SearchRoute {
  if (searchNeedle(input.text) === '' || !assistHasVisible(input.text)) return { kind: 'prompt' };
  if (input.text.trim().length > SEARCH_QUERY_MAX_LENGTH) return { kind: 'too_long', max: SEARCH_QUERY_MAX_LENGTH };
  const hits = searchHits(input);
  const answer = hitAnswer(parseSearchTerms(input.text, input.language), hits);
  if (answer) return { kind: 'local', layer: 2, answer: { ...answer, hits } };
  const waiting = historyFacts(input.history, null);
  if (hits === null && waiting.length === 0) return { kind: 'none' };
  return { kind: 'local', layer: 1, answer: { rule: null, facts: waiting, hits } };
}

// ─── 相談の欄 ────────────────────────────────────────────────────────────────────

/** 日付か時刻らしい並び（`normalizeForSearch` の後で見る） */
const DATE_OR_TIME = new RegExp([
  /\d{1,2}:\d{2}/, /\d{1,2} ?(?:時|点|點|시|am\b|pm\b)/, /\b\d{1,2}h\d{2}/, /\d{1,2} ?(?:月|월) ?\d{1,2} ?(?:日|号|號|일)/,
  /\d{4}-\d{1,2}-\d{1,2}/, /\b\d{1,2}\.\d{1,2}\.(?!\d)/, /\b(?:day|tag|jour|d[ií]a) ?\d/, /\d ?日目/, /第 ?[0-9一二三四五六七八九十]+ ?天/, /\d ?일 ?차/,
  /\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.? ?\d{1,2}(?!\d)/,
  // 年つきの斜線は前後どちらでも。行の頭の n/m は日付、行の途中は分数の形（1/2・1/3・1/4・2/3・3/4）を除く
  /\d{4}\/\d{1,2}\/\d{1,2}/, /\d{1,2}\/\d{1,2}\/\d{4}/,
  /^[\s・\-*•(\[【]{0,3}\d{1,2}\/\d{1,2}(?!\d)/,
  /(?:^|[^\d\/])(?!(?:1\/[234]|2\/3|3\/4)(?!\d))\d{1,2}\/\d{1,2}(?![\d\/])/,
].map((r) => r.source).join('|'));

/** 地図のリンク・旅程らしい文（3 行以上で、日付か時刻のある行が 2 行以上）→「取り込みで開く」の案内。止めない */
export function handoffOf(text: string): Handoff {
  const lines = text.split(/\r\n|\r|\n/).filter((l) => l.trim() !== '');
  if (lines.length >= 3 && lines.filter((l) => DATE_OR_TIME.test(normalizeForSearch(l))).length >= 2) return 'itinerary';
  return findMapLinks(text).length > 0 || hasHttpMapLink(text) ? 'map_link' : null;
}

/** 使えない理由。順：権限 → 停止中 → 地域 → 圏外 → 枠 → 同意（送れないと分かる物の同意は取らない） */
export function aiBlockOf(gate: AiGate, use: AssistUse, units: number | null = ASSIST_LIMITS[use].units): AiBlock | null {
  if (gate.access !== 'full') return 'entitlement';
  // 1 回分の数が未定の間は、中継が開かないので停止中と同じ
  if (!gate.available || units === null) return 'unavailable';
  if (!gate.regionAllowed) return 'region';
  if (!gate.online) return 'offline';
  // 残りが分からない（null・undefined）時は止めない。数でない値（NaN）は足りない側
  if (typeof gate.remaining === 'number' && !(gate.remaining >= units)) return 'quota';
  return gate.consented ? null : 'consent';
}

const offerOf = (gate: AiGate, use: AssistUse): AiOffer => ({ use, blocked: aiBlockOf(gate, use) });

/** 相談の欄の振り分け。端末で答えられない時は `undecided`（`settleRoute` へ） */
export function routeConsult(input: ConsultInput): ConsultRoute | UndecidedRoute {
  if (searchNeedle(input.text) === '' || !assistHasVisible(input.text)) return { kind: 'prompt' };
  const text = input.text.trim();
  const handoff = handoffOf(text);
  const max = ASSIST_LIMITS.trip_question.question_max_chars;
  if (assistCharCount(text) > max) return { kind: 'too_long', max, handoff };

  const hits = searchHits(input);
  const match = matchRule(text, input.language);
  const facts = match === null ? null : hubFacts(match, input);
  const tripId = hubTripId(input);
  let hit: ReturnType<typeof hitAnswer> = null;
  if (facts === null) {
    const parsed = parseSearchTerms(text, input.language);
    hit = ownAnswer(input, parsed, tripId) ?? hitAnswer(parsed, hits);
  }
  const local = (layer: 1 | 2, answer: Omit<LocalAnswer, 'tripId'>): ConsultRoute => (
    { kind: 'local', layer, answer: { ...answer, tripId }, escalate: offerOf(input.ai, 'trip_question'), handoff }
  );
  if (match !== null && facts !== null) return local(2, { rule: match.rule, facts, hits });
  if (hit !== null) return local(2, { ...hit, hits });
  if (hits !== null) return local(1, { rule: null, facts: historyFacts(input.history, tripId), hits });
  return { kind: 'undecided', text, handoff, ai: input.ai, history: waitingOf(input.history) };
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
export function askEntrances(access: ProPlusAccess, loadStatus: ProPlusLoadStatus, deleteIncomplete: boolean): AskEntrances {
  // 削除の途中は読めないのと同じ（`resolveSearchScreen`）
  const readable = !deleteIncomplete && (loadStatus.status === 'ok' || loadStatus.status === 'empty');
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
    case 'no_reminder_soon': return 'proplus.reminders.next.none';
    case 'rate_not_fetched': return 'fx.settings.status.none';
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

/** その旅行の場所の無い予定の題に、スポット（その旅行と旅行なしの物）の名前（整えた後 2 字以上）が入っている組。2 つ以上なら全部返し、選ばない */
export function matchPlaces(
  events: readonly TripEvent[], places: readonly { id: string; tripId: number | null; name: string; deletedAt: string | null }[],
  tripId: number,
): readonly PlaceMatch[] {
  const names = places.filter((p) => isLive(p) && (p.tripId === tripId || p.tripId === null))
    .map((p) => ({ id: p.id, name: normalizeForSearch(p.name).trim() }))
    .filter((p) => Array.from(p.name).length >= 2);
  return events.filter((e) => e.tripId === tripId && isLive(e) && !e.placeId).flatMap((e) => {
    const title = normalizeForSearch(typeof e.title === 'string' ? e.title : '');
    const placeIds = names.filter((p) => title.includes(p.name)).map((p) => p.id);
    return placeIds.length > 0 ? [{ eventId: e.id, placeIds }] : [];
  });
}

/** 場所を結ぶ用途で AI へ送る分の状態：名前が一致した予定は端末で足りるので外す */
export function withoutMatchedEvents<S extends { events: readonly TripEvent[]; places: Parameters<typeof matchPlaces>[1] }>(state: S, tripId: number) {
  const matched = new Set(matchPlaces(state.events, state.places, tripId).map((m) => m.eventId));
  return { ...state, events: state.events.filter((e) => !matched.has(e.id)) };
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
  if (rest.length !== 0 || !(ASK_ENTRIES as readonly string[]).includes(entry) || !ASK_LAYERS.some((l) => String(l) === layer)
    || !COUNT_IDS.includes(id) || !(ASK_RESULTS as readonly string[]).includes(result)) return false;
  return isPossible(entry, Number(layer), id, result);
};

const HIT_RULE_IDS: readonly string[] = ['event_time', 'item_checked'] satisfies HitRuleId[];
const isUse = (id: string) => (ASSIST_USES as readonly string[]).includes(id);
/**
 * あり得る組：第 3・4 層＝用途の提案と送信。第 1 層＝id なしで答えた・0 件。第 2 層＝規則（ボタンは端末で終わる用途も）。
 * 検索の欄は第 2 層まで（規則は 2 つ）。ボタンは第 1・3 層を通らない
 */
function isPossible(entry: string, layer: number, id: string, result: string): boolean {
  if (entry === 'search' && layer > 2) return false;
  if (entry === 'button' && (layer === 1 || layer === 3)) return false;
  if (layer >= 3) return isUse(id) && (result === 'offered' || result === 'sent');
  if (result !== 'answered' && result !== 'empty') return false;
  if (layer === 1) return id === 'none';
  if (entry === 'search') return HIT_RULE_IDS.includes(id);
  return (RULE_IDS as readonly string[]).includes(id) || (entry === 'button' && isUse(id));
}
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
