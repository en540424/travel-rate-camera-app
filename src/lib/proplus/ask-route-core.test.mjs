/**
 * PP-10 の振り分け（U4。設計書 pp01-pp09-pp10 §3-2・§3-3・§3-5・§3-7・§3-8）の検証。
 * 実行：node --test src/lib/proplus/ask-route-core.test.mjs（npm test に含まれる）
 *
 * 13 言語の文は、語の表から作らず、手で書いた物（AI の作文。母語話者の確認の前）。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

register('./ts-resolve-hook.mjs', import.meta.url);
globalThis.__DEV__ = false;
const A = await import('./ask-route-core.ts');
const H = await import('./trip-hub-core.ts');
const Contract = await import('./assist-contract-core.ts');
const { APP_LANGUAGES } = await import('../../i18n/i18n-core.ts');
const { importedBindings } = await import('./static-ast-rules.mjs');
const { V2, deepFreeze } = await import('./proplus-v2-fixtures.mjs');

// ─── 見本 ─────────────────────────────────────────────────────────────────────────

const NOW = new Date('2026-12-20T12:00:00.000Z'); // Paris 13:00
const TODAY = { date: '2026-12-20', tz: 'Europe/Paris' };
const STAMP = '2026-11-01T00:00:00.000Z';
const base = (id, tripId = 1) => ({ id, tripId, createdAt: STAMP, updatedAt: STAMP, deletedAt: null });
const ev = (id, title, startsLocal, endsLocal = null, o = {}) => ({
  ...base(id), kind: 'other', title, startsLocal, endsLocal, tz: 'Europe/Paris', endsTz: null, allDay: false, placeId: null, memo: '', ...o,
});
const item = (id, listKind, title, o = {}) => ({
  ...base(id), listKind, title, quantity: null, category: null, phase: null, checked: false, checkedAt: null,
  placeId: null, memo: '', sortKey: 1, sourceItemId: null, ...o,
});
const rem = (id, atLocal, o = {}) => ({
  ...base(id), target: { type: 'none' }, title: id, trigger: { kind: 'absolute', atLocal, tz: 'Europe/Paris' }, enabled: true, doneAt: null, ...o,
});
const state = (o = {}) => ({ ...V2.EMPTY_PROPLUS_STATE_V2, ...o });
const FULL = state({
  events: [
    ev('e1', 'フライト JL031', '2026-12-20T18:00', '2026-12-20T20:00', { kind: 'transport' }),
    ev('e2', 'ルーブル', '2026-12-20T15:00', '2026-12-20T19:00', { kind: 'sightseeing' }),
    ev('e3', '朝市', '2026-12-21T09:00', '2026-12-21T10:00'),
    ev('e4', '昼食', '2026-12-21T12:00', '2026-12-21T13:00', { kind: 'meal' }),
  ],
  listItems: [
    item('i1', 'packing', '充電器', { checked: true }), item('i2', 'packing', 'パスポート'),
    item('i3', 'shopping', 'お土産'), item('i4', 'shopping', '洗剤', { tripId: null, checked: true }),
  ],
  reminders: [rem('r1', '2026-12-20T17:00')],
});
const row = (o = {}) => ({
  id: 1, name: 'trip-1', base_currency: 'EUR', target_currency: 'JPY', manual_rate: 160, budget_jpy: 50000,
  started_at: '2026-12-18', ended_at: '2026-12-25', archived_at: null, ...o,
});
const TOTALS = { candidateCount: 2, candidateTotalJpy: 18000, purchasedCount: 3, purchasedTotalJpy: 33000 };

function hubOf({ s = FULL, r = row(), totals = TOTALS, access = 'full', loadStatus = { status: 'ok' }, endedTrips, tripId = 1, trip } = {}) {
  const load = trip ?? (tripId === null ? { status: 'idle' } : { status: 'ready', tripId: 1, row: r });
  const baseIn = {
    tripId, trip: load, totals: { status: 'ready', tripId: 1, totals }, activeTripId: 1, recordable: true,
    today: TODAY.date, now: NOW, staleConfirmed: false,
  };
  const plusIn = {
    access, loadStatus, deleteIncomplete: false, saveUnknown: false, state: s, tripId, trip: load, today: TODAY, now: NOW,
    endedTrips: endedTrips ?? { status: 'ready', ids: new Set() },
  };
  return {
    base: H.buildTripHubBase(baseIn), plus: H.buildTripHubPlus(plusIn),
    dayDigest: (date) => H.buildDayDigest({ ...plusIn, date }),
  };
}
const GATE = { access: 'full', available: true, regionAllowed: true, online: true, remaining: 10, consented: true };
const IDLE = { status: 'idle' };
const searchIn = (text, o = {}) => ({ text, language: 'ja', state: FULL, nowMs: NOW.getTime(), history: IDLE, ...o });
const consultIn = (text, o = {}) => ({
  ...searchIn(text, o), hub: o.hub ?? hubOf(o.hubOptions ?? { s: o.state ?? FULL }), categoryTotals: o.categoryTotals ?? null,
  ai: { ...GATE, ...o.ai },
});
const consult = (text, o) => A.routeConsult(deepFreeze(consultIn(text, o)));
const local = (text, o) => {
  const r = consult(text, o);
  assert.equal(r.kind, 'local', `${text} → ${r.kind}`);
  assert.equal(r.escalate.use, 'trip_question');
  return r;
};
const facts = (text, o) => local(text, o).answer.facts;
const hasNoAi = (value, path = 'route') => {
  if (value === null || typeof value !== 'object') return;
  for (const [k, v] of Object.entries(value)) {
    assert.ok(!['escalate', 'offer', 'blocked', 'use'].includes(k), `${path}.${k}`);
    hasNoAi(v, `${path}.${k}`);
  }
};

// ─── 語の表 ───────────────────────────────────────────────────────────────────────

test('語の表は設計書 §3-5 の 2 つの表と一字も違わない（13 言語）', () => {
  const md = fs.readFileSync(new URL('../../../design/pp01-pp09-pp10-data-and-logic-design-2026-12.md', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const section = md.slice(md.indexOf('### 3-5.'), md.indexOf('### 3-6.'));
  const code = fs.readFileSync(new URL('./ask-route-core.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const tableIn = (name) => {
    const body = code.slice(code.indexOf(`const ${name}:`), code.indexOf('\n};', code.indexOf(`const ${name}:`)));
    const out = {};
    let lang = null;
    for (const line of body.split('\n')) {
      const open = /^ {2}'?([A-Za-z-]+)'?: \{$/.exec(line);
      if (open) { lang = open[1]; out[lang] = {}; }
      const entry = /^ {4}(\w+): \/(.*)\/\.source,$/.exec(line);
      if (entry) out[lang][entry[1]] = entry[2].split('|');
    }
    return out;
  };
  const blocks = [...section.matchAll(/```text\n([\s\S]*?)```/g)].map((m) => {
    const out = {};
    for (const line of m[1].trim().split('\n')) {
      const [, lang, rest] = /^\[([^\]]+)\] (.*)$/.exec(line);
      const parts = rest.split(/(?:^| {2})(x?[A-Za-z]+): /);
      out[lang] = {};
      for (let i = 1; i < parts.length; i += 2) out[lang][parts[i]] = parts[i + 1].trim().split('/');
    }
    return out;
  });
  assert.equal(blocks.length, 2);
  assert.deepEqual(Object.keys(blocks[0]).sort(), [...APP_LANGUAGES].sort());
  assert.deepEqual(tableIn('WORDS'), blocks[0]);
  assert.deepEqual(tableIn('EXCLUDES'), blocks[1]);
});

const ORDER = ['overlaps', 'gaps', 'budget_left', 'next_reminder', 'next_event', 'day_events', 'rate_now', 'record_totals', 'shopping_left', 'packing_left'];
/** 言語ごとに、`ORDER` の順の問い */
const ASKS = {
  ja: ['予定が重なってる？', '今日の空き時間は？', '予算はあといくら？', '次のリマインダーはいつ？', '次の予定は？', '明日の予定を教えて', '今のレートは？', 'いくら使った？', '買い物で買ってない物は？', '持ち物の残りは？'],
  en: ['Do any plans overlap?', 'Is there free time today?', 'How much budget is left?', 'When is my next reminder?', 'What is next on my schedule?', 'Show tomorrow’s plans', 'What’s the exchange rate now?', 'How much have I spent?', 'What shopping is left?', 'What packing is left?'],
  ko: ['일정이 겹치는 게 있어?', '오늘 빈 시간 있어?', '남은 예산 알려줘', '다음 알림 언제야?', '다음 일정 뭐야?', '내일 일정 보여줘', '지금 환율 얼마야?', '지금까지 얼마 썼어?', '쇼핑 안 산 거 있어?', '짐 남은 거 있어?'],
  'zh-Hans': ['日程有冲突吗？', '今天有空闲时间吗？', '预算还剩多少？', '下一个提醒是什么时候？', '下一个行程是什么？', '明天的日程', '现在的汇率是多少？', '一共花了多少？', '购物还有什么没买？', '行李还剩什么？'],
  'zh-Hant': ['行程有衝突嗎？', '今天有空檔嗎？', '預算還剩多少？', '下一個提醒是什麼時候？', '下一個行程是什麼？', '明天的行程', '現在的匯率是多少？', '總共花了多少？', '購物還有什麼沒買？', '行李還剩什麼？'],
  th: ['กำหนดการมีทับซ้อนไหม', 'วันนี้มีเวลาว่างไหม', 'งบเหลือเท่าไหร่', 'การเตือนถัดไปเมื่อไหร่', 'กำหนดการถัดไปคืออะไร', 'กำหนดการพรุ่งนี้', 'เรทตอนนี้เท่าไหร่', 'ใช้ไปเท่าไหร่แล้ว', 'ช้อปปิ้งเหลืออะไรบ้าง', 'สัมภาระเหลืออะไรบ้าง'],
  es: ['¿Se solapan mis planes de viaje?', '¿Tengo tiempo libre hoy?', '¿Cuánto presupuesto queda?', '¿Cuándo es el próximo recordatorio?', '¿Qué es lo siguiente en mi agenda?', 'Agenda de mañana', '¿Cuál es el tipo de cambio actual?', '¿Cuánto he gastado?', '¿Qué compras faltan?', '¿Qué equipaje falta?'],
  fr: ['Des éléments de mon programme se chevauchent ?', 'Ai-je du temps libre aujourd’hui ?', 'Combien reste-t-il de budget ?', 'Quand est le prochain rappel ?', 'Quel est le prochain élément du programme ?', 'Programme de demain', 'Quel est le taux de change actuel ?', 'Combien j’ai dépensé ?', 'Quels achats restent ?', 'Que reste-t-il dans la valise ?'],
  de: ['Gibt es Überschneidungen im Zeitplan? Termine überschneiden sich?', 'Habe ich heute freie Zeit?', 'Wie viel Budget ist übrig?', 'Wann ist die nächste Erinnerung?', 'Was ist der nächste Termin?', 'Termine für morgen', 'Wie ist der aktuelle Wechselkurs?', 'Wie viel habe ich ausgegeben?', 'Was muss ich noch einkaufen?', 'Was muss ich noch packen?'],
  pt: ['Há conflito no meu roteiro?', 'Tenho tempo livre hoje na programação?', 'Quanto resta do orçamento?', 'Quando é o próximo lembrete?', 'Qual é o próximo item do roteiro?', 'Programação de amanhã', 'Qual é a cotação atual?', 'Quanto gastei?', 'Quais compras faltam?', 'O que falta na mala?'],
  id: ['Apakah ada jadwal yang bentrok?', 'Ada waktu luang hari ini?', 'Sisa anggaran berapa?', 'Kapan pengingat berikutnya?', 'Jadwal berikutnya apa?', 'Jadwal besok', 'Kurs sekarang berapa?', 'Berapa total pengeluaran?', 'Belanja apa yang belum dibeli?', 'Barang bawaan apa yang belum dikemas?'],
  vi: ['Lịch trình có trùng giờ không?', 'Hôm nay có thời gian trống không?', 'Ngân sách còn lại bao nhiêu?', 'Lời nhắc tiếp theo là khi nào?', 'Lịch trình tiếp theo là gì?', 'Lịch trình ngày mai', 'Tỷ giá hiện tại là bao nhiêu?', 'Tôi đã tiêu bao nhiêu?', 'Mua sắm còn gì chưa mua?', 'Hành lý còn lại gì?'],
  it: ['Ci sono eventi che si sovrappongono?', 'Ho tempo libero oggi?', 'Quanto budget rimane?', 'Quando è il prossimo promemoria?', 'Qual è il prossimo appuntamento?', 'Programma di domani', 'Qual è il tasso di cambio attuale?', 'Quanto ho speso?', 'Quali acquisti mancano?', 'Cosa manca in valigia?'],
};

test('13 言語 × 10 の規則：問いが期待の規則に当たる', () => {
  const wrong = [];
  for (const lang of APP_LANGUAGES) {
    assert.equal(ASKS[lang].length, ORDER.length, lang);
    ASKS[lang].forEach((text, i) => {
      const got = A.matchRule(text, lang)?.rule ?? null;
      if (got !== ORDER[i]) wrong.push([lang, text, ORDER[i], got]);
    });
  }
  assert.deepEqual(wrong, []);
});

/** 紛らわしい文・普通の質問文：どの規則にも当てない */
const QUIET = {
  ja: ['お土産はいつ買うのが得？', '予算の相談', 'チョコレートはいくら？', 'スケジュールアプリはいつ？', '明後日の予定は？', 'ホテルのレートは今いくら？', '買い物はどこでする？', '予定の電車の次は？', '持ち物の重さの残りは？', 'おすすめの観光地は？', '雨の日はどうする？', 'パスポートの更新方法'],
  en: ['Where can I exchange money?', 'What should I wear in Paris?', 'When is the next train on my schedule?', 'What did I plan for the day after tomorrow?', 'What is the hotel room rate now?', 'Is there left luggage at the station?', 'Recommend a good restaurant', 'Do I need a visa?', 'Turn left after the shopping mall', 'How much time is left in my budget meeting?'],
  ko: ['기차 다음 일정', '모레 일정 알려줘', '호텔 환율 지금 얼마야?', '짐 맡길 곳 남은 데 있어?', '파리에서 뭐 입지?', '맛집 추천해 줘', '비자가 필요해?'],
  'zh-Hans': ['后天的日程', '去哪里购物还剩时间', '酒店房间现在多少钱汇率', '行李寄存还剩位置吗', '巴黎穿什么衣服？', '推荐一家餐厅', '需要签证吗？'],
  'zh-Hant': ['後天的行程', '下一個行程的火車怎麼搭', '飯店現在匯率多少', '行李寄存還剩位置嗎', '巴黎要穿什麼？', '推薦一家餐廳', '需要簽證嗎？'],
  th: ['ควรแต่งตัวอย่างไร', 'แนะนำร้านอาหารหน่อย', 'ต้องขอวีซ่าไหม', 'งบสงบเหลือไหม', 'กำหนดการรถไฟถัดไป', 'กำหนดการมะรืนและพรุ่งนี้'],
  es: ['¿Qué planes hay por la mañana?', '¿Cuánto dinero me queda para compras?', '¿Qué me pongo en París?', 'Recomiéndame un restaurante', '¿Necesito visado?', 'Agenda de pasado mañana'],
  fr: ['Où acheter des souvenirs ?', 'Que porter à Paris ?', 'Recommande-moi un restaurant', 'Ai-je besoin d’un visa ?', 'Le programme d’après-demain', 'Combien de temps reste-t-il ?'],
  de: ['Was soll ich in Paris anziehen?', 'Empfiehl mir ein Restaurant', 'Brauche ich ein Visum?', 'Termine übermorgen', 'Wo kann ich einkaufen, ist noch was übrig?', 'Was ist am Morgen im Programm?'],
  pt: ['O que vestir em Paris?', 'Recomende um restaurante', 'Preciso de visto?', 'Programação depois de amanhã', 'Onde posso fazer compras que faltam?'],
  id: ['Sebaiknya pakai baju apa di Paris?', 'Rekomendasikan restoran', 'Apakah perlu visa?', 'Jadwal lusa dan besok', 'Di mana beli oleh-oleh yang tersisa?'],
  vi: ['Trời mưa có còn lại gì để làm?', 'Nên mặc gì ở Paris?', 'Gợi ý nhà hàng', 'Có cần visa không?', 'Lịch trình ngày mốt'],
  it: ['Cosa mettere a Parigi?', 'Consigliami un ristorante', 'Serve il visto?', 'Programma di dopodomani', 'Dove comprare i regali che mancano?'],
};

test('普通の文・紛らわしい文は、どの規則にも当たらない（13 言語）', () => {
  const hit = [];
  for (const lang of APP_LANGUAGES) {
    assert.ok(QUIET[lang].length >= 3, lang);
    for (const text of QUIET[lang]) {
      const got = A.matchRule(text, lang)?.rule;
      if (got) hit.push([lang, text, got]);
    }
  }
  assert.deepEqual(hit, []);
});

test('語の比べ方：数字・カタカナの境目・英字の境目・アクセントと印・英語の表', () => {
  for (const text of ['3日目の予定は重なってる？', '１００ユーロの予算の残り', 'Is 100 EUR of budget left?', 'งบเหลือ ๑๐๐ ไหม']) {
    assert.equal(A.matchRule(text, 'ja'), null, text);
    assert.equal(A.matchRule(text, 'th'), null, text);
  }
  assert.equal(A.matchRule('チョコレートは今いくら？', 'ja'), null);
  assert.equal(A.matchRule('ドルレートは今いくら？', 'ja').rule, 'rate_now');
  assert.equal(A.matchRule('Is the budgetary report remaining?', 'en'), null);
  assert.equal(A.matchRule('Is the budget remaining?', 'en').rule, 'budget_left');
  // 除く語は、画面の言語と英語の両方を見る（対象と聞き方が日本語・除く語だけ英語、とその逆）
  assert.equal(A.matchRule('次の予定は train？', 'ja'), null);
  assert.equal(A.matchRule('What is next on my schedule 電車', 'ja'), null);
  assert.equal(A.matchRule('Cuanto presupuesto queda', 'es').rule, 'budget_left');
  // ベトナム語：印のある文は印ごと（mưa は mua でない）、印の無い文は外して比べる
  assert.equal(A.matchRule('còn gì chưa mưa sắm', 'vi'), null);
  assert.equal(A.matchRule('mua sam con gi chua mua', 'vi').rule, 'shopping_left');
  assert.equal(A.matchRule('How much budget is left?', 'ja').rule, 'budget_left');
  assert.deepEqual(A.matchRule('今日と明日の予定', 'ja'), { rule: 'day_events', today: true, tomorrow: true });
});

// ─── 検索の欄 ─────────────────────────────────────────────────────────────────────

test('検索の欄：AI の道が返らない（全部の文）・時刻とチェックの答えだけが第 2 層', () => {
  const texts = [...Object.values(ASKS).flat(), ...Object.values(QUIET).flat(), 'フライト何時', '充電器入れた？', 'zzz', '', 'x'.repeat(101)];
  for (const lang of ['ja', 'en']) {
    for (const text of texts) {
      const r = A.routeSearch(deepFreeze(searchIn(text, { language: lang })));
      assert.ok(['prompt', 'too_long', 'none', 'local'].includes(r.kind));
      hasNoAi(r);
      if (r.kind === 'local') assert.ok([null, 'event_time', 'item_checked'].includes(r.answer.rule), `${text} ${r.answer.rule}`);
    }
  }
  const flight = A.routeSearch(searchIn('フライト何時'));
  assert.equal(flight.layer, 2);
  assert.equal(flight.answer.rule, 'event_time');
  assert.deepEqual(flight.answer.facts, [{ kind: 'event', id: 'e1' }]);
  // 題に語が無い移動の予定も、予定の種類で時刻の答えになる（§3-4 の段 5）
  const untitled = state({ events: [ev('t1', 'JL031 羽田→パリ', '2026-12-21T10:00', null, { kind: 'transport' })] });
  assert.deepEqual(A.routeSearch(searchIn('フライト何時', { state: untitled })).answer.facts, [{ kind: 'event', id: 't1' }]);
  const charger = A.routeSearch(searchIn('充電器入れた？'));
  assert.equal(charger.answer.rule, 'item_checked');
  assert.deepEqual(charger.answer.facts, [{ kind: 'item', id: 'i1', checked: true }]);
  assert.deepEqual(A.routeSearch(searchIn('  ')), { kind: 'prompt' });
  assert.deepEqual(A.routeSearch(searchIn('x'.repeat(101))), { kind: 'too_long', max: 100 });
  assert.notEqual(A.routeSearch(searchIn('x'.repeat(100))).kind, 'too_long');
  assert.deepEqual(A.routeSearch(searchIn('zzz')), { kind: 'none' });
});

test('検索の欄：記録のメモが読み込み中・失敗の間は none にしない。メモだけの一致も出す', () => {
  for (const status of ['loading', 'failed']) {
    const r = A.routeSearch(searchIn('zzz', { history: { status } }));
    assert.equal(r.kind, 'local');
    assert.deepEqual(r.answer.facts, [{ kind: 'unreadable', state: status }]);
  }
  const history = { status: 'ready', rows: [{ id: 9, memo: 'zzz', trip_id: 1, created_at: STAMP, entry_date: null }], hasMore: false, scanCapped: false };
  const r = A.routeSearch(searchIn('zzz', { history }));
  assert.equal(r.layer, 1);
  assert.equal(r.answer.hits.history.rows[0].id, 9);
});

// ─── 相談の欄 ─────────────────────────────────────────────────────────────────────

test('相談の欄：規則の答え（値・旅行の行・予定・リスト）。端末の答えは必ず escalate', () => {
  assert.deepEqual(facts('予算はあといくら？'), [{ kind: 'budget', remaining: 17000, currency: 'JPY' }]);
  assert.equal(facts('今のレートは？')[0].storedRate, 160);
  assert.deepEqual(facts('いくら使った？'), [{ kind: 'totals', purchased: 33000, candidate: 18000, byCategory: null, currency: 'JPY' }]);
  const rows = [{ id: 'food', total: 1, count: 1, share: 1 }];
  assert.equal(facts('いくら使った？', { categoryTotals: { tripId: 1, rows } })[0].byCategory, rows);
  assert.equal(facts('いくら使った？', { categoryTotals: { tripId: 2, rows } })[0].byCategory, null);
  assert.deepEqual(facts('次の予定は？'), [{ kind: 'event', id: 'e2' }]);
  assert.equal(facts('次のリマインダーはいつ？')[0].id, 'r1');
  assert.deepEqual(facts('買い物で買ってない物は？'), [{ kind: 'count', of: 'shopping_trip', value: 1 }, { kind: 'count', of: 'shopping_daily', value: 0 }]);
  assert.deepEqual(facts('持ち物の残りは？'), [{ kind: 'count', of: 'packing', value: 1 }]);
  const today = facts('今日の予定は？');
  assert.equal(today[0].digest.date, '2026-12-20');
  assert.deepEqual(today[0].digest.events, ['e2', 'e1']);
  assert.equal(facts('明日の予定は？')[0].digest.date, '2026-12-21');
  assert.deepEqual(facts('今日と明日の予定').map((f) => f.digest.date), ['2026-12-20', '2026-12-21']);
  assert.equal(facts('明日の空き時間')[0].digest.gaps[0].minutes, 120);
  assert.equal(facts('今日の予定は重なってる？')[0].digest.overlaps.length, 1);
  assert.deepEqual(facts('予定は重なってる？'), [{ kind: 'overlaps', pairs: [{ ids: ['e2', 'e1'], spanning: 'none' }] }]);
  assert.equal(local('予算はあといくら？').layer, 2);
});

test('相談の欄：宿泊と日中の予定の組は、重なりに数えない', () => {
  const s = state({ events: [
    ev('h', 'ホテル', '2026-12-20T15:00', '2026-12-21T11:00', { kind: 'reservation' }), ev('d', '夕食', '2026-12-20T19:00', '2026-12-20T21:00'),
  ] });
  assert.deepEqual(facts('予定は重なってる？', { state: s }), [{ kind: 'overlaps', pairs: [] }]);
  assert.deepEqual(facts('今日の予定は重なってる？', { state: s })[0].digest.overlaps, []);
});

test('同じ問いに検索と規則の両方を流す（メモの一致で止まらない）', () => {
  const note = { ...base('n1'), eventId: null, title: '予算の残りを相談', body: '', pinned: false, sortKey: 1 };
  const r = local('予算の残り', { state: { ...FULL, notes: [note] } });
  assert.equal(r.answer.rule, 'budget_left');
  assert.equal(r.answer.hits.data.notes.total, 1);
});

test('値が無い時は not_registered と escalate の両方（全部の規則）', () => {
  const empty = { hubOptions: { s: state(), r: row({ budget_jpy: 0, manual_rate: 0 }), totals: { candidateCount: 0, candidateTotalJpy: 0, purchasedCount: 0, purchasedTotalJpy: 0 } }, state: state() };
  for (const text of ASKS.ja) {
    const r = local(text, empty);
    assert.deepEqual(r.answer.facts, [{ kind: 'not_registered' }], text);
    assert.equal(r.layer, 2);
    assert.equal(r.escalate.blocked, null);
  }
  for (const o of [{ tripId: null }, { trip: { status: 'ready', tripId: 1, row: null } }]) {
    for (const text of ASKS.ja) assert.deepEqual(facts(text, { hubOptions: { ...o, s: state() }, state: state() }), [{ kind: 'not_registered' }], text);
  }
});

test('0 と未登録を分ける・当てはまる物が無い・国内', () => {
  const s = state({
    events: [ev('p', '散歩', '2026-12-19T09:00', '2026-12-19T10:00')],
    listItems: [item('i', 'packing', 'x', { checked: true }), item('j', 'shopping', 'y', { checked: true })],
    reminders: [rem('old', '2026-12-01T09:00')],
  });
  const o = { state: s };
  assert.deepEqual(facts('持ち物の残りは？', o), [{ kind: 'count', of: 'packing', value: 0 }]);
  assert.deepEqual(facts('買い物で買ってない物は？', o), [{ kind: 'count', of: 'shopping_trip', value: 0 }]);
  assert.deepEqual(facts('次の予定は？', o), [{ kind: 'none_upcoming' }]);
  assert.deepEqual(facts('次のリマインダーはいつ？', o), [{ kind: 'none_upcoming' }]);
  assert.deepEqual(facts('予定は重なってる？', o), [{ kind: 'overlaps', pairs: [] }]);
  assert.deepEqual(facts('今日の予定は？', o), [{ kind: 'not_registered' }]);
  assert.deepEqual(facts('今のレートは？', { hubOptions: { r: row({ base_currency: 'JPY' }) } }), [{ kind: 'domestic' }]);
});

test('読み込み中・読めないは not_registered にしない', () => {
  const cases = [
    [{ loadStatus: { status: 'loading' } }, 'loading'],
    [{ loadStatus: { status: 'blocked', reason: 'read_error' } }, 'failed'],
  ];
  for (const [o, expected] of cases) {
    for (const text of ['次の予定は？', '持ち物の残りは？', '今日の予定は？', '予定は重なってる？', '次のリマインダーはいつ？']) {
      assert.deepEqual(facts(text, { hubOptions: o }), [{ kind: 'unreadable', state: expected }], text);
    }
  }
  for (const status of ['loading', 'failed']) {
    const trip = { status, tripId: 1 };
    for (const text of ['予算はあといくら？', '今のレートは？', 'いくら使った？', '持ち物の残りは？']) {
      assert.deepEqual(facts(text, { hubOptions: { trip } }), [{ kind: 'unreadable', state: status }], text);
    }
  }
  assert.deepEqual(facts('次のリマインダーはいつ？', { hubOptions: { endedTrips: { status: 'loading' } } }), [{ kind: 'unreadable', state: 'loading' }]);
});

test('終了した旅行：今日・明日・次は答えず、通知は鳴らない。契約切れも鳴らない', () => {
  const ended = { hubOptions: { r: row({ archived_at: STAMP }) } };
  for (const text of ['今日の予定は？', '明日の予定は？', '今日の空き時間', '今日の予定は重なってる？', '次の予定は？']) {
    assert.deepEqual(facts(text, ended), [{ kind: 'none_upcoming' }], text);
  }
  assert.deepEqual(facts('次のリマインダーはいつ？', ended), [{ kind: 'rings_off' }]);
  const readOnly = local('次のリマインダーはいつ？', { hubOptions: { access: 'read_only' }, ai: { access: 'read_only' } });
  assert.deepEqual(readOnly.answer.facts, [{ kind: 'rings_off' }]);
  assert.equal(readOnly.escalate.blocked, 'entitlement');
});

test('予定の時刻とチェックの答えは、ハブの規則に当たらない時だけ', () => {
  assert.equal(local('フライト何時').answer.rule, 'event_time');
  assert.equal(local('充電器入れた？').answer.rule, 'item_checked');
  const r = local('朝市');
  assert.equal(r.answer.rule, null);
  assert.equal(r.layer, 1);
});

test('長さ・空：相談は 500 字（コードポイント）。長い旅程でも取り込みの案内は付ける', () => {
  assert.deepEqual(consult(' \n '), { kind: 'prompt' });
  assert.equal(consult('😀'.repeat(500)).kind, 'undecided');
  assert.deepEqual(consult('😀'.repeat(501)), { kind: 'too_long', max: 500, handoff: null });
  const long = Array.from({ length: 40 }, (_, i) => `12/${i % 28 + 1} 10:00 美術館を見学して昼を食べる`).join('\n');
  assert.equal(consult(long).handoff, 'itinerary');
});

test('取り込みの案内：地図のリンク・旅程らしい文。止めない', () => {
  assert.equal(A.handoffOf('https://maps.app.goo.gl/AbCdEf123'), 'map_link');
  assert.equal(A.handoffOf('1日目\n10:00 空港\n12:00 ホテル'), 'itinerary');
  assert.equal(A.handoffOf('Day 1 Paris\nDay 2 Lyon\nDay 3 Nice'), 'itinerary');
  assert.equal(A.handoffOf('12月20日 出発\n12月21日 観光\nよろしく'), 'itinerary');
  assert.equal(A.handoffOf('10:00 空港\n12:00 ホテル'), null);
  assert.equal(A.handoffOf('相談です\nホテルは 15:00 から\nどうすればいい？'), null);
  const r = consult('予算はあといくら？ https://maps.app.goo.gl/AbCdEf');
  assert.equal(r.kind, 'local');
  assert.equal(r.handoff, 'map_link');
});

// ─── 第 3 層・第 4 層 ──────────────────────────────────────────────────────────────

const QUESTION = 'パリで雨の日は何をすればいい？';

test('第 3 層：答え・null・失敗・時間切れ・表に無い値。どれも送らずに提案で止まる', async () => {
  const route = consult(QUESTION);
  assert.equal(route.kind, 'undecided');
  const answered = await A.settleRoute(route, async (q) => {
    assert.equal(q.text, QUESTION);
    assert.deepEqual(q.uses, Contract.ASSIST_USES);
    return 'packing_destination';
  }, 1000);
  assert.deepEqual(answered, { kind: 'offer', layer: 3, offer: { use: 'packing_destination', blocked: null }, handoff: null });
  const fallback = { kind: 'offer', layer: 4, offer: { use: 'trip_question', blocked: null }, handoff: null };
  const judges = [
    null,
    async () => null,
    async () => { throw new Error('x'); },
    () => { throw new Error('sync'); },
    () => new Promise(() => {}),
    () => new Promise((_, reject) => setTimeout(() => reject(new Error('late')), 30)),
    async () => 'delete_everything',
  ];
  // 時間切れが効かなくなっても、試験が止まったままにならないように見張る
  const within = async (promise) => {
    let timer;
    const guard = new Promise((resolve) => { timer = setTimeout(() => resolve('戻らない'), 2000); });
    try { return await Promise.race([promise, guard]); } finally { clearTimeout(timer); }
  };
  for (const judge of judges) assert.deepEqual(await within(A.settleRoute(route, judge, 10)), fallback);
  await new Promise((r) => setTimeout(r, 50));
  // 端末で決まった物は、口を呼ばない
  const done = consult('予算はあといくら？');
  assert.equal(await A.settleRoute(done, () => assert.fail('呼んだ'), 10), done);
});

test('使えない理由の順：権限 → 停止中 → 地域 → 圏外 → 枠 → 同意', async () => {
  const all = { access: 'read_only', available: false, regionAllowed: false, online: false, remaining: 0, consented: false };
  const steps = [['access', 'full', 'entitlement'], ['available', true, 'unavailable'], ['regionAllowed', true, 'region'], ['online', true, 'offline'], ['remaining', 1, 'quota'], ['consented', true, 'consent']];
  const gate = { ...all };
  for (const [key, ok, reason] of steps) {
    assert.equal(A.aiBlockOf(gate, 'trip_question'), reason);
    gate[key] = ok;
  }
  assert.equal(A.aiBlockOf(gate, 'trip_question'), null);
  for (const remaining of [null, undefined]) assert.equal(A.aiBlockOf({ ...GATE, remaining }, 'trip_question'), null);
  const offered = await A.settleRoute(consult(QUESTION, { ai: { online: false } }), null, 10);
  assert.equal(offered.offer.blocked, 'offline');
});

test('プランごとの入口（§3-7）', () => {
  const ok = { status: 'ok' };
  assert.deepEqual(A.askEntrances('full', ok), { search: true, consult: true, buttons: true });
  assert.deepEqual(A.askEntrances('read_only', ok), { search: true, consult: false, buttons: false });
  for (const [access, status] of [['upsell', ok], ['hidden', ok], ['full', { status: 'loading' }], ['full', { status: 'blocked', reason: 'read_error' }]]) {
    assert.deepEqual(A.askEntrances(access, status), { search: false, consult: false, buttons: false });
  }
});

test('画面の文のキーは 13 言語の辞書にある', async () => {
  const keys = [
    ...['not_registered', 'none_upcoming', 'rings_off', 'domestic'].map((kind) => A.askFactKey({ kind })),
    A.askFactKey({ kind: 'unreadable', state: 'loading' }), A.askFactKey({ kind: 'unreadable', state: 'failed' }),
    ...Object.values(A.AI_BLOCK_KEYS), ...Object.values(A.HANDOFF_KEYS), A.ASK_PROMPT_KEY, A.ASK_TOO_LONG_KEY,
  ];
  assert.equal(A.askFactKey({ kind: 'event', id: 'e' }), null);
  for (const lang of APP_LANGUAGES) {
    const source = fs.readFileSync(new URL(`../../i18n/dict/${lang}.ts`, import.meta.url), 'utf8');
    for (const key of keys) assert.ok(source.includes(`'${key}':`), `${lang} ${key}`);
    assert.match(source, /'proplus\.ask\.tooLong': '[^\n]*\{max\}/, lang);
  }
});

// ─── 名前の一致・件数 ─────────────────────────────────────────────────────────────

test('matchPlaces：場所の無い予定の題に入る名前を全部返す（1 字・削除済みは使わない）', () => {
  const place = (id, name, o = {}) => ({ ...base(id), name, ...o });
  const places = [place('p1', 'ルーブル'), place('p2', '美術館'), place('p3', '駅'), place('p4', 'ルーブル', { deletedAt: STAMP }), place('p5', 'ＬＯＵＶＲＥ')];
  const events = [
    ev('a', 'ルーブル美術館（Louvre）', '2026-12-20T10:00'), ev('b', '駅', '2026-12-20T11:00'),
    ev('c', 'ルーブル', '2026-12-20T12:00', null, { placeId: 'p9' }), ev('d', 'ルーブル', '2026-12-20T12:00', null, { deletedAt: STAMP }),
  ];
  assert.deepEqual(A.matchPlaces(events, places), [{ eventId: 'a', placeIds: ['p1', 'p2', 'p5'] }]);
});

test('件数の記録：件数だけ・今月と前の月・壊れていれば 0 から', () => {
  const event = { month: '2027-01', entry: 'consult', layer: 2, id: 'budget_left', result: 'answered' };
  const key = 'consult|2|budget_left|answered';
  let c = A.countAsk(null, event);
  c = A.countAsk(deepFreeze(c), event);
  assert.deepEqual(c, { '2027-01': { [key]: 2 } });
  const stored = { '2026-12': { [key]: 5, '私の質問': 3, [`${key}|x`]: 1, 'consult|9|none|sent': 1, 'consult|4|trip_question|sent': -1 }, '2026-11': { [key]: 7 }, junk: 1 };
  assert.deepEqual(A.countAsk(stored, event), { '2026-12': { [key]: 5 }, '2027-01': { [key]: 1 } });
  for (const broken of ['x', [1], 3, { '2027-01': 'x' }]) assert.deepEqual(A.countAsk(broken, event), { '2027-01': { [key]: 1 } });
  const offered = A.countAsk({}, { month: '2027-01', entry: 'consult', layer: 4, id: 'trip_question', result: 'offered' });
  assert.deepEqual(offered, { '2027-01': { 'consult|4|trip_question|offered': 1 } });
  assert.deepEqual(A.countAsk({}, { ...event, id: null, layer: 1 }), { '2027-01': { 'consult|1|none|answered': 1 } });
  for (const bad of [{ id: '打った文' }, { month: '文' }, { result: 'x' }, { entry: 'x' }, { layer: 9 }]) {
    assert.deepEqual(A.countAsk(c, { ...event, ...bad }), c);
  }
});

// ─── 静的 ─────────────────────────────────────────────────────────────────────────

test('画面・store・通信・保存を import しない（許した取り込みだけ）', () => {
  const source = fs.readFileSync(new URL('./ask-route-core.ts', import.meta.url), 'utf8');
  const modules = importedBindings(source, 'ask-route-core.ts').map((b) => `${b.kind} ${b.module}`).sort();
  assert.deepEqual([...new Set(modules)], [
    '../../db/queries/trip-category-totals', '../../i18n', '../../i18n/i18n-core', './assist-contract-core', './map-link-core',
    './proplus-access-core', './proplus-permissions-core', './proplus-search-core', './proplus-v2-core', './search-normalize-core',
    './search-screen-core', './search-terms-core', './trip-events-core', './trip-hub-core',
  ].map((m) => `import ${m}`).sort());
  // 保存の側と辞書の側は型だけ
  assert.match(source, /^import type \{ CategoryTotal \} from '\.\.\/\.\.\/db\/queries\/trip-category-totals';$/m);
  assert.match(source, /^import type \{ MessageKey \} from '\.\.\/\.\.\/i18n';$/m);
  assert.doesNotMatch(source, /\b(fetch|XMLHttpRequest|WebSocket|globalThis|require)\b|import\(/);
});
