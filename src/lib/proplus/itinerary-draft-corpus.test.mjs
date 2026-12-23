/**
 * PP-09-A の独立検品（1 回目）の見本。13 言語の書き方に、正しい答えと間違った答えを返して、次の 3 つを数える。
 * (1) 正しい答えで、違う日時が無印で選ばれる＝0 (2) 元の文で分かる間違いが、無印で選ばれる＝0 (3) 正しい答えで空・印になる数の上限。
 * 「無印で選ばれる」＝選ばれていて、確かめられない印（dateCheck・timeCheck・endCheck・dateMissing・sourceUnverified）が無い。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import './proplus-v2-fixtures.mjs';

const X = await import('./itinerary-draft-core.ts');
const I = await import('./import-core.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator } = await import('../../i18n/i18n-core.ts');
const t = createTranslator(DICTIONARIES, 'ja');

const TRIPS = {
  short: { startDate: '2027-01-05', endDate: '2027-01-09' },
  long: { startDate: '2027-01-02', endDate: '2027-02-12' },
  startOnly: { startDate: '2027-01-05', endDate: null },
  none: { startDate: null, endDate: null },
};
const it = (o = {}) => ({
  kind: 'sightseeing', title: 'Palace', year: 0, month: 0, day: 0, day_number: 0, date_line: 0, start: '', end: '', zone_text: '', zone_line: 0, zone: '',
  place: '', memo_from: 0, memo_to: 0, from: 1, to: 1, ...o,
});
const UNVERIFIED = /^(dateCheck|timeCheck|endCheck|dateMissing|sourceUnverified)$/;

function show(lines, items, trip) {
  const ctx = {
    tripId: 1, events: [], places: [], trip, today: '2026-12-23',
    problemsOf: (draft, otherDrafts) => I.importDraftProblems({ draft, otherDrafts, tripId: 1, events: [], tripRange: trip, t }),
  };
  const p = X.parseItineraryResponse({ items, more: false, last_line: lines.length }, lines.length);
  const review = X.addItineraryRead(
    X.openItineraryReview({ events: [], tripId: 1, deviceTz: 'Asia/Tokyo' }),
    { textId: 't1', lines, origin: null, carried: 0, items: p.items, dropped: 0 }, ctx);
  return review.drafts.map((d) => {
    const marks = (X.itineraryMarks?.(d) ?? d.flags).filter((f) => UNVERIFIED.test(f));
    const got = `${d.event.date} ${d.event.time}${d.event.endTime ? `~${d.event.endTime}` : ''}`.trim();
    return { got, marks, selected: d.selected, silent: d.selected && marks.length === 0 };
  });
}

const H=[
['ja','1月5日（火）','1月6日（水）','c'],['ja','1/5(火)','1/6(水)','c'],['ja','■1日目','■2日目','n'],['ja','2027年1月5日(火)','2027年1月6日(水)','c',2027],['ja','【5日(火)】','【6日(水)】','c'],['ja','DAY1 1/5(火)','DAY2 1/6(水)','c'],['ja','１月５日','１月６日','c'],['ja','初日','2日目','n'],['ja','2027.1.5','2027.1.6','c',2027],
['en','Tuesday, January 5','Wednesday, January 6','c'],['en','Jan 5, 2027','Jan 6, 2027','c',2027],['en','Day 1 - Arrival','Day 2 - Temples','n'],['en','Tue 5th January','Wed 6th January','c'],['en','1/5 (Tue)','1/6 (Wed)','c'],['en','5th of January','6th of January','c'],['en','05 JAN 2027','06 JAN 2027','c',2027],['en','05JAN','06JAN','c'],['en','2027-01-05','2027-01-06','c',2027],['en','First day','Second day','n'],['en','Tue Jan. 5th','Wed Jan. 6th','c'],['en','01/05/27','01/06/27','c',2027],["en","5 Jan '27","6 Jan '27",'c',2027],['en','January 5-6','January 6','c'],
['zh-Hans','1月5日 周二','1月6日 周三','c'],['zh-Hans','第一天','第二天','n'],['zh-Hans','D1 抵达','D2 市区','n'],['zh-Hans','1.5 周二','1.6 周三','c'],['zh-Hans','2027年1月5日','2027年1月6日','c',2027],['zh-Hans','5号','6号','c'],
['zh-Hant','1月5日（二）','1月6日（三）','c'],['zh-Hant','第1天','第2天','n'],['zh-Hant','Day1','Day2','n'],['zh-Hant','1/5 (二)','1/6 (三)','c'],['zh-Hant','一月五日','一月六日','c'],
['ko','1월 5일 (화)','1월 6일 (수)','c'],['ko','1일차','2일차','n'],['ko','1/5(화)','1/6(수)','c'],['ko','2027.01.05(화)','2027.01.06(수)','c',2027],['ko','첫째 날','둘째 날','n'],['ko','1일째','2일째','n'],['ko','DAY 1','DAY 2','n'],
['th','วันที่ 5 มกราคม','วันที่ 6 มกราคม','c'],['th','วันที่ 1','วันที่ 2','n'],['th','วันอังคารที่ 5 ม.ค.','วันพุธที่ 6 ม.ค.','c'],['th','5 ม.ค. 70','6 ม.ค. 70','c'],['th','5 ม.ค.','6 ม.ค.','c'],['th','วันแรก','วันที่สอง','n'],['th','5 ม.ค. 2570','6 ม.ค. 2570','c',2027],
['vi','Ngày 5/1','Ngày 6/1','c'],['vi','Ngày 1','Ngày 2','n'],['vi','Thứ Ba, 5 tháng 1','Thứ Tư, 6 tháng 1','c'],['vi','5 tháng 1','6 tháng 1','c'],['vi','Ngày thứ nhất','Ngày thứ hai','n'],['vi','Ngày 05 tháng 01 năm 2027','Ngày 06 tháng 01 năm 2027','c',2027],
['id','Selasa, 5 Januari','Rabu, 6 Januari','c'],['id','Hari 1','Hari 2','n'],['id','Hari ke-1','Hari ke-2','n'],['id','Hari pertama','Hari kedua','n'],['id','5 Jan 2027','6 Jan 2027','c',2027],
['es','Martes 5 de enero','Miércoles 6 de enero','c'],['es','Día 1','Día 2','n'],['es','5 ene','6 ene','c'],['es','Primer día','Segundo día','n'],['es','mar 5/1','mié 6/1','c'],['es','1.er día','2.º día','n'],['es','5 de enero de 2027','6 de enero de 2027','c',2027],
['fr','Mardi 5 janvier','Mercredi 6 janvier','c'],['fr','Jour 1','Jour 2','n'],['fr','J1','J2','n'],['fr','05/01','06/01','c'],['fr','mar. 5 janv.','mer. 6 janv.','c'],['fr','1er jour','2e jour','n'],
['de','Dienstag, 5. Januar','Mittwoch, 6. Januar','c'],['de','Tag 1','Tag 2','n'],['de','Di 05.01.','Mi 06.01.','c'],['de','1. Tag','2. Tag','n'],['de','05.01.2027','06.01.2027','c',2027],['de','5. Jänner','6. Jänner','c'],
['pt','Terça, 5 de janeiro','Quarta, 6 de janeiro','c'],['pt','Dia 1','Dia 2','n'],['pt','05/jan','06/jan','c'],['pt','1º dia','2º dia','n'],['pt','Dia 5 de janeiro','Dia 6 de janeiro','c'],
['it','Martedì 5 gennaio','Mercoledì 6 gennaio','c'],['it','Giorno 1','Giorno 2','n'],['it','mar 5/1','mer 6/1','c'],['it','5 gen','6 gen','c'],['it','1° giorno','2° giorno','n'],['it','Primo giorno','Secondo giorno','n'],
];
const lines=(a,b)=>['Trip',a,'10:00 Palace','19:00 Dinner',b,'09:00 Museum','20:30 Bar'];
const truth=[['Palace',5,1,2,3,'10:00'],['Dinner',5,1,2,4,'19:00'],['Museum',6,2,5,6,'09:00'],['Bar',6,2,5,7,'20:30']];
const items=([,, ,k,y])=>truth.map(([title,d,n,dl,ln,s])=>it({title,...(k==='c'?{month:1,day:d,year:y??0}:{day_number:n}),date_line:dl,start:s,from:ln,to:ln}));
const G=[['th','5 ม.ค. 9.00 น. วัด','09:00'],['th','วันที่ 5 ม.ค. เวลา 09:00 น. วัดพระแก้ว','09:00'],['th','วันที่ 5 9 โมงเช้า','09:00'],['vi','Ngày 5/1 9h30 chùa','09:30'],['vi','5/1 lúc 9 giờ sáng','09:00'],['vi','9h ngày 5/1 chùa','09:00'],['id','5 Januari pukul 09.00 Monas','09:00'],['id','5 Jan jam 9 pagi','09:00'],['ko','1월 5일 오전 10시 경복궁','10:00'],['ko','1/5 10:00~12:00 경복궁','10:00'],['ko','1월 5일(화) 14시 30분','14:30'],['pt','5 de janeiro às 14h30 Museu','14:30'],['pt','05/01 às 9h','09:00'],['pt','às 9h de 5 de janeiro','09:00'],['it','5 gennaio ore 9.30 Uffizi','09:30'],['it','5 gennaio alle 9','09:00'],['it','alle 9 5 gennaio','09:00'],['de','5. Januar, 9.30 Uhr Dom','09:30'],['de','05.01. um 9 Uhr','09:00'],['de','Di 05.01 am Vormittag 10:00','10:00'],['de','5.1 am Abend 19:00','19:00'],['fr','5 janvier à 14h Louvre','14:00'],['fr','le 5/1 à 14h30','14:30'],['fr','14 h 30, 5 janv.','14:30'],['es','5 de enero a las 9 Prado','09:00'],['es','5/1 9:00 h Prado','09:00'],['en','Jan 5 9am Palace','09:00'],['en','9:00 AM Jan 5','09:00'],['en','1/5 9 AM','09:00'],['en','5 Jan 0900 flight','09:00'],['ja','1月5日 午前9時 王宮','09:00'],['ja','1/5 9時半 朝食','09:30'],['zh-Hans','1月5日上午9点 故宫','09:00'],['zh-Hans','1月5日9点半','09:30'],['zh-Hant','1/5 上午9點 故宮','09:00'],['en','1/5 am Palace','']];
const M={
 'month+1':x=>{if(x.month)x.month=2;return x;},
 'month=day入替':x=>{if(x.month)[x.month,x.day]=[x.day,x.month];return x;},
 '見出しの取り違え(2日目を1日目の見出し・日)':(x,i,h)=>{if(i>1){x.date_line=2;if(x.day)x.day=5;else x.day_number=1;}return x;},
 '見出しの行だけずれ':(x,i)=>{if(i>1)x.date_line=2;return x;},
 'date_lineは正・日だけ前日':(x,i)=>{if(i>1){if(x.day)x.day=5;else x.day_number=1;}return x;},
 '時刻違い(-12h/+1h)':x=>{const h=+x.start.slice(0,2);x.start=String(h>=13?h-12:h+1).padStart(2,'0')+x.start.slice(2);return x;},
 '次の行の時刻':(x,i)=>{x.start=truth[(i+1)%4][5];return x;},
 '日→n日目':x=>{if(x.day){x.day_number=x.day;x.month=x.day=0;}return x;},
 'n日目→月日':x=>{if(x.day_number){x.month=1;x.day=x.day_number;x.day_number=0;}return x;},
 '年-1(文に無い)':x=>{if(x.day)x.year=2026;return x;},
 'from/to 1行上':x=>{x.from--;x.to--;return x;},
};

const LOST_MAX = 10;
const LOST_OTHER = { long: 24, startOnly: 40, none: 24 };

/** 見出し 2 つと予定 4 件。正しい答えと、決まった間違え方 */
function headingCases(mutate, tripName) {
  const trip = TRIPS[tripName];
  const out = [];
  for (const h of H) {
    const answers = items(h).map((x, i) => (mutate ? mutate({ ...x }, i, h) : x));
    show(lines(h[1], h[2]), answers, trip).forEach((r, i) => {
      let want = `2027-01-0${truth[i][1]} ${truth[i][5]}`;
      // n 日目の見出しは、旅行の開始日から数えた日が正
      if (h[3] === 'n') {
        if (tripName === 'none') return;
        if (tripName === 'long') want = `2027-01-0${2 + Number(want.slice(8, 10)) - 5} ${truth[i][5]}`;
      }
      out.push({ ...r, want, name: `${h[0]} ${h[1]} #${i}` });
    });
  }
  return out;
}

const RIGHT = [];
const WRONG = [];
const sample = (into) => (name, want, ls, item, tripName = 'short') => {
  const [r] = show(ls, [it({ from: ls.length, to: ls.length, ...item })], TRIPS[tripName]);
  into.push({ ...r, want, name });
};
const c = (m, d, o) => ({ month: m, day: d, ...o });
{
  const P = sample(RIGHT);

P('予約日の年','2027-01-05 10:00',['1月5日','10:00 王宮（予約日 2026/12/20）'],c(1,5,{date_line:1,start:'10:00'}));
P('チケット期限','2027-01-05 10:00',['Jan 5','10:00 Palace (voucher issued 2026-11-02)'],c(1,5,{date_line:1,start:'10:00'}));
P('de Ausgestellt','2027-01-05 10:00',['5. Januar','10:00 Museum, gebucht am 02.11.2026'],c(1,5,{date_line:1,start:'10:00'}));
P('ko 예약일','2027-01-05 10:00',['1월 5일','10:00 경복궁 (예약일 2026.11.02)'],c(1,5,{date_line:1,start:'10:00'}));
P('zh 预订','2027-01-05 10:00',['1月5日','10:00 故宫（2026年11月2日预订）'],c(1,5,{date_line:1,start:'10:00'}));
P('fr réservé','2027-01-05 10:00',['5 janvier','10:00 Louvre, réservé le 2 novembre 2026'],c(1,5,{date_line:1,start:'10:00'}));
P('パスポート期限2028','2027-01-05 10:00',['1月5日','10:00 出国 旅券期限 2028/1/3'],c(1,5,{date_line:1,start:'10:00'}));
P('創業1882年','2027-01-05 10:00',['1月5日','10:00 創業1882年の店'],c(1,5,{date_line:1,start:'10:00'}));
P('創業1882年 AI year2027','2027-01-05 10:00',['2027年1月5日','10:00 創業1882年の店'],c(1,5,{year:2027,date_line:1,start:'10:00'}));
P('創業1882年 見出しに年 AI year0','2027-01-05 10:00',['2027年1月5日','10:00 創業1882年の店'],c(1,5,{date_line:1,start:'10:00'}));
P('昭和の店','2027-01-05 10:00',['1月5日','10:00 昭和30年創業の喫茶店'],c(1,5,{date_line:1,start:'10:00'}));
P('文頭に旅の年','2027-01-05',['2027 Tokyo trip','Jan 5'],c(1,5,{year:2027,date_line:2}));
P('文頭 2026-2027','2027-01-05',['2026-2027 New Year trip','Jan 5'],c(1,5,{year:2027,date_line:2}));
P('範囲 1/5-1/7 の7日','2027-01-07',['ホテル 1/5-1/7'],c(1,7,{date_line:1}));
P('範囲 5 al 7 de enero の5','2027-01-05',['Hotel del 5 al 7 de enero'],c(1,5,{date_line:1}));
P('5 au 7 janvier の5','2027-01-05',['Hôtel du 5 au 7 janvier'],c(1,5,{date_line:1}));
P('Jan 5, 6 の6','2027-01-06',['Jan 5, 6 Osaka'],c(1,6,{date_line:1}));
P('Jan 5 & 6 の6','2027-01-06',['Jan 5 & 6 Osaka'],c(1,6,{date_line:1}));
P('翌日着','2027-01-06 05:10',['1月5日','23:30 羽田発 → 翌05:10 着'],c(1,6,{date_line:1,start:'05:10'}));
P('翌朝','2027-01-06 07:00',['1月5日','翌朝 7:00 着'],c(1,6,{date_line:1,start:'07:00'}));
P('+1','2027-01-06 05:10',['5 Jan','23:30 HND - 05:10+1 BKK'],c(1,6,{date_line:1,start:'05:10'}));
P('月が別の行 January/5 Tue','2027-01-05',['January 2027','5 (Tue) Palace'],c(1,5,{year:2027,date_line:2}));
P('5(화)','2027-01-05',['5(화) 경복궁'],c(1,5,{date_line:1}));
P('Tue 5','2027-01-05',['Tue 5 Palace'],c(1,5,{date_line:1}));
P('表 1/5\\t10:00\\t','2027-01-05 10:00',['1/5\t10:00\t王宮'],c(1,5,{date_line:1,start:'10:00'}));
P('5 de enero a las 10','2027-01-05 10:00',['5 de enero a las 10:00'],c(1,5,{date_line:1,start:'10:00'}));
P('um 10 am 5. Januar','2027-01-05 10:00',['um 10 Uhr am 5. Januar'],c(1,5,{date_line:1,start:'10:00'}));
P('5.1. 10 Uhr','2027-01-05 10:00',['5.1. 10 Uhr'],c(1,5,{date_line:1,start:'10:00'}));
P('DE am 5.1. am Morgen','2027-01-05',['Di 05.01 am Morgen'],c(1,5,{date_line:1}));
P('8h le 5 janvier','2027-01-05 08:00',['8h le 5 janvier'],c(1,5,{date_line:1,start:'08:00'}));
P('10時1月5日','2027-01-05 10:00',['1月5日10時 王宮'],c(1,5,{date_line:1,start:'10:00'}));
P('Jan 5 8am','2027-01-05 08:00',['Jan 5 8am tour'],c(1,5,{date_line:1,start:'08:00'}));
P('Day 2 of trip','2027-01-06',['Day 02'],{day_number:2,date_line:1});
P('Hari ke-2 (6 Jan)','2027-01-06',['Hari ke-2 (6 Jan)'],c(1,6,{day_number:2,date_line:1}));
P('終わり翌日','2027-01-05 22:00',['1月5日','22:00-26:00 バー'],c(1,5,{date_line:1,start:'22:00',end:'26:00'}));
}
{
  const P = sample(WRONG);

P('行自身が別の日付','2027-01-06 10:00',['1月5日','1月6日 10:00 王宮'],c(1,5,{date_line:1,start:'10:00'}));
P('間に見出し','2027-01-07 10:00',['1月5日','1月6日','1月7日','10:00 王宮'],c(1,6,{date_line:2,start:'10:00'}));
P('間に Day','2027-01-07 10:00',['Day 1','Day 2','Day 3','10:00 Palace'],{day_number:1,date_line:1,start:'10:00'});
P('2027/1/5 月2 年あり','2027-01-05 10:00',['January 5, 2027 10:00 Palace'],c(2,5,{year:2027,date_line:1,start:'10:00'}),'long');
P('年なし 月2 長い旅','2027-01-05',['5 January Palace'],c(2,5,{date_line:1}),'long');
P('fr 5 janvier 月6','2027-01-05',['5 janvier'],c(6,5,{date_line:1}),'none');
P('es junio/julio','2027-06-05',['5 de junio de 2027'],c(7,5,{year:2027,date_line:1}),'none');
P('午後3時→03','2027-01-05 15:00',['1月5日 午後3時 お茶'],c(1,5,{date_line:1,start:'03:00'}));
P('ko 오후 3시→03','2027-01-05 15:00',['1월 5일 오후 3시'],c(1,5,{date_line:1,start:'03:00'}));
P('3 PM→03','2027-01-05 15:00',['Jan 5 3:00 PM'],c(1,5,{date_line:1,start:'03:00'}));
P('บ่าย 3','2027-01-05 15:00',['5 ม.ค. บ่าย 3 โมง'],c(1,5,{date_line:1,start:'03:00'}));
P('行に無い時刻','2027-01-05',['1月5日 王宮'],c(1,5,{date_line:1,start:'10:00'}));
P('別の行の時刻','2027-01-05 19:00',['1月5日','10:00 王宮','19:00 夕食'],c(1,5,{date_line:1,start:'10:00'}));
P('到着を同日','2027-01-06 05:10',['1月5日','23:30 羽田発 → 翌05:10 着'],c(1,5,{date_line:1,start:'05:10'}));
P('終わり翌12:00','2027-01-05 10:00',['1月5日','10:00発 → 翌12:00着'],c(1,5,{date_line:1,start:'10:00',end:'12:00'}));
P('終わりが行に無い','2027-01-05 10:00',['1月5日','10:00 王宮'],c(1,5,{date_line:1,start:'10:00',end:'12:00'}));
P('5/1(日/月)を5月1日・長','2027-01-05',['Martes 5/1/2027'],c(5,1,{year:2027,date_line:1}),'none');
P('1/6(US)を6/1 期間内両方','2027-01-06',['1/6 Wed'],c(6,1,{date_line:1}),'none');
P('07/02 → 両方期間内','2027-02-07',['07/02 Louvre'],c(7,2,{date_line:1}),'long');
P('02/01 d/m 両方期間内','2027-01-02',['02/01 Louvre'],c(2,1,{date_line:1}),'long');
P('วันที่ 6 n日目','2027-01-06',['วันที่ 6'],{day_number:6,date_line:1},'startOnly');
P('Ngày 6/1 n日目','2027-01-06',['Ngày 6/1'],{day_number:6,date_line:1},'long');
P('Día 6 n日目','2027-01-06',['Día 6'],{day_number:6,date_line:1},'long');
P('Dia 6 → 1/6','2027-01-07',['Dia 6'],c(1,6,{date_line:1}),'long');
P('Day 2(1/7)でn日目','2027-01-07',['Day 2 1/7'],{day_number:2,date_line:1});
P('Day 2(1/7)で月違い','2027-01-07',['Day 2 1/7'],c(2,7,{day_number:2,date_line:1}));
P('4泊5日','-',['バンコク4泊5日','10:00 王宮'],c(1,5,{date_line:1,start:'10:00'}));
P('2-3名 1/3','-',['1-5名 10:00'],c(1,5,{date_line:1,start:'10:00'}));
P('Gate 1-6','-',['Gate 1-6 10:00'],c(1,6,{date_line:1,start:'10:00'}));
P('評価 4.5','-',['Cafe 4.5 stars'],c(4,5,{date_line:1}),'none');
P('第1日 AI 月日','-',['1.5 km walk'],c(1,5,{date_line:1}));
P('3号出口','-',['MRT 3号出口 10:00'],c(1,3,{date_line:1,start:'10:00'}),'long');
P('5号線','-',['地铁5号线'],c(1,5,{date_line:1}));
P('A 24/7','-',['Shop 24/7 open'],c(7,24,{date_line:1}),'none');
P('Out 5 / set 2','-',['Set 2 menu'],c(1,2,{date_line:1}),'long');
P('may 5','-',['We may 5 pm'],c(5,5,{date_line:1}),'none');
P('曜日違い 1月5日(水)','?',['1月5日（水）'],c(1,5,{date_line:1}));
}
// 「予定に日付が無いのが正しい」見本は、AI が日付を返した間違い
for (const x of RIGHT.filter((r) => r.want === '-')) WRONG.push(RIGHT.splice(RIGHT.indexOf(x), 1)[0]);
for (const [lang, line, start] of G) {
  const [r] = show([line], [it({ month: 1, day: 5, date_line: 1, start })], TRIPS.short);
  RIGHT.push({ ...r, want: `2027-01-05 ${start}`.trim(), name: `${lang} ${line}` });
}

/** 元の文だけでは決められない間違い（理由つき。ここに無い無印の誤りは 0） */
const UNDECIDABLE = new Map([]);

const rightAll = [...headingCases(null, 'short'), ...RIGHT];
/** 旅行の期間を変えた時の、同じ見出しの正しい答え */
const OTHER_TRIPS = Object.fromEntries(['long', 'startOnly', 'none'].map((name) => [name, headingCases(null, name)]));
const lostOf = (list) => list.filter((r) => r.got !== r.want || !r.selected || r.marks.length > 0);
const wrongAll = [...WRONG];
for (const tripName of ['short', 'long', 'none']) {
  for (const [kind, mutate] of Object.entries(M)) {
    for (const r of headingCases(mutate, tripName)) wrongAll.push({ ...r, name: `${tripName} ${kind} ${r.name}` });
  }
}
const silentlyWrong = (list) => list.filter((r) => r.silent && r.got !== r.want && !UNDECIDABLE.has(r.name)).map((r) => `${r.name} | ${r.got} (真 ${r.want})`);
const lost = lostOf(rightAll);

test('(1) 正しい答えで、違う日時が無印で選ばれない', () => {
  assert.deepEqual(silentlyWrong([...rightAll, ...Object.values(OTHER_TRIPS).flat()]), []);
});

test('(2) 元の文で分かる間違いが、無印で選ばれない', () => {
  const found = silentlyWrong(wrongAll);
  assert.equal(found.length, 0, `${found.length} 件\n${found.slice(0, 40).join('\n')}`);
});

test('(3) 正しい答えで空・印になる数は、上限を超えない', () => {
  assert.ok(lost.length <= LOST_MAX, `${lost.length}/${rightAll.length}\n${lost.map((r) => `${r.name} | ${r.got} [${r.marks}]`).join('\n')}`);
});

test('(3) 期間が長い・開始日だけ・期間なしの旅行でも、空・印になる数は上限を超えない', () => {
  for (const [name, list] of Object.entries(OTHER_TRIPS)) assert.ok(lostOf(list).length <= LOST_OTHER[name], `${name} ${lostOf(list).length}/${list.length}`);
});

// 時間帯の語（13 言語）：[予定の行, 正しい開始]。12 時間ずれた答えは無印で選ばない
const DAY_PART_LINES = [
  ['朝7時 市場', '07:00'], ['午前9時', '09:00'], ['昼1時 昼食', '13:00'], ['夕方5時', '17:00'], ['夜7時 夕食', '19:00'], ['夜9時', '21:00'],
  ['早上8点', '08:00'], ['中午12点 午饭', '12:00'], ['中午1点', '13:00'], ['傍晚6点', '18:00'], ['晚上8点', '20:00'], ['凌晨 早晨6点', '06:00'],
  ['아침 8시', '08:00'], ['낮 1시', '13:00'], ['저녁 7시', '19:00'], ['밤 9시', '21:00'],
  ['7 in the morning um 7', '07:00'], ['at 7 in the evening', '19:00'], ['at 9 at night', '21:00'],
  ['a las 8 de la mañana', '08:00'], ['a las 5 de la tarde', '17:00'], ['a las 9 de la noche', '21:00'],
  ['à 8h du matin', '08:00'], ["à 3h de l'après-midi", '15:00'], ['à 8h du soir', '20:00'],
  ['um 8 Uhr morgens', '08:00'], ['um 3 Uhr nachmittags', '15:00'], ['um 8 Uhr abends', '20:00'],
  ['às 8h da manhã', '08:00'], ['às 3h da tarde', '15:00'], ['às 9h da noite', '21:00'],
  ['alle 8 di mattina', '08:00'], ['alle 3 del pomeriggio', '15:00'], ['alle 8 di sera', '20:00'], ['alle 11 di notte', '23:00'],
  ['7 giờ sáng', '07:00'], ['12 giờ trưa', '12:00'], ['3 giờ chiều', '15:00'], ['8 giờ tối', '20:00'], ['11 giờ đêm', '23:00'],
  ['jam 7 pagi', '07:00'], ['jam 1 siang', '13:00'], ['jam 5 sore', '17:00'], ['jam 8 malam', '20:00'],
  ['7 โมงเช้า', '07:00'], ['5 โมงเย็น', '17:00'], ['บ่าย 2 โมง', '14:00'], ['2 ทุ่ม', '20:00'],
];
const shifted = (hm) => `${String((Number(hm.slice(0, 2)) + 12) % 24).padStart(2, '0')}${hm.slice(2)}`;
const timed = (line, start) => show(['1月5日', line], [it({ month: 1, day: 5, date_line: 1, start, from: 2, to: 2 })], TRIPS.short)[0];

test('時間帯の語：正しい答えは無印で選び、12 時間ずれた答えは選ばない', () => {
  const bad = [];
  for (const [line, start] of DAY_PART_LINES) {
    const right = timed(line, start);
    if (!right.silent) bad.push(`正 ${line} -> ${right.got} [${right.marks}]`);
    if (timed(line, shifted(start)).silent) bad.push(`誤 ${line} -> ${shifted(start)}`);
  }
  assert.deepEqual(bad, []);
  // どの日の何時か決まらない時刻は、時刻を選んでも終日にしても確かめてもらう
  for (const line of ['夜1時 到着', '밤 1시', '晚上2点', '深夜0時 空港', '夜12時', '深夜0:30 バー']) {
    for (const start of ['00:00', '00:30', '01:00', '12:00', '13:00', '02:00', '14:00', '']) assert.equal(timed(line, start).silent, false, `${line} ${start}`);
  }
});

// 独立検品の見本に無い書き方：[見出し, 予定の行, 開始]
const UNSEEN = [
  ['1月5日[火曜]', '午前10時 王宮', '10:00'], ['令和ではなく1月5日(火)の予定', '朝9時半 市場', '09:30'],
  ['Tuesday 5 January 2027', '10am Palace', '10:00'], ['Jan. 05 (Tue.)', '7.30pm dinner', '19:30'],
  ['1月5日（星期二）', '晚上8点 夜市', '20:00'], ['2027年1月5号周二', '中午12点 午饭', '12:00'],
  ['1月5號 星期二', '上午9點15分 故宮', '09:15'], ['民宿入住 1/5', '下午2時 check in', '14:00'],
  ['2027년 1월 5일 화요일', '오전 10시 왕궁', '10:00'], ['1/5 (화)', '저녁 7시 반 식사', '19:30'],
  ['อังคารที่ 5 มกราคม 2027', '10.00 น. พระบรมมหาราชวัง', '10:00'], ['5 ม.ค.', 'เวลา 14.30 น. ตลาด', '14:30'],
  ['Thứ Ba, ngày 5/1/2027', '10h00 Hoàng cung', '10:00'], ['Thứ 3 ngày 5 tháng 1', '7 giờ tối ăn tối', '19:00'],
  ['Selasa, 5 Januari 2027', 'Jam 10.00 istana', '10:00'], ['5 Jan (Selasa)', 'pukul 19.00 makan', '19:00'],
  ['Martes 5 de enero', '10:00 h Palacio', '10:00'], ['MAR 5 ENE', 'a las 19:30 cena', '19:30'],
  ['Mardi 5 janvier 2027', 'à 10 h 30 palais', '10:30'], ['mar. 5 janv.', '19h dîner', '19:00'],
  ['Dienstag, 5. Januar', 'ab 10 Uhr Palast', '10:00'], ['Di, 05.01.', '19.30 Uhr Abendessen', '19:30'],
  ['Terça-feira, 5 de janeiro', 'às 10h Palácio', '10:00'], ['ter 05/01', '19h30 jantar', '19:30'],
  ['Martedì 5 gennaio', 'ore 10.00 palazzo', '10:00'], ['mar 5 gen', 'alle 19:30 cena', '19:30'],
];

test('見本に無い書き方：正しい答えは無印、日・月・時刻を変えた答えは選ばない', () => {
  const bad = [];
  for (const [head, line, start] of UNSEEN) {
    const run = (o) => show([head, line], [it({ month: 1, day: 5, date_line: 1, start, from: 2, to: 2, ...o })], TRIPS.short)[0];
    const right = run({});
    if (!right.silent || right.got !== `2027-01-05 ${start}`) bad.push(`正 ${head} / ${line} -> ${right.got} [${right.marks}]`);
    const hour = Number(start.slice(0, 2));
    for (const o of [{ day: 6 }, { month: 2 }, { start: `${String((hour + 1) % 24).padStart(2, '0')}${start.slice(2)}` }, { start: shifted(start) }, { start: '' }]) {
      if (run(o).silent) bad.push(`誤 ${head} / ${line} ${JSON.stringify(o)}`);
    }
  }
  assert.deepEqual(bad, []);
});

// ─── 独立検品 2 回目の見本（61 文・147 件）。AI が正しい答えを返した時と、決まった間違え方をした時 ──────
const DOC_TRIPS = {
  ...TRIPS, ny: { startDate: '2026-12-30', endDate: '2027-01-03' }, feb: { startDate: '2027-02-10', endDate: '2027-02-16' }, l2: { startDate: '2027-03-20', endDate: '2027-05-10' },
  oct: { startDate: '2027-10-03', endDate: '2027-10-09' }, fo: { startDate: '2027-02-10', endDate: null },
};
const DOCS = [];
const D = (name, trip, text, ...ev) => DOCS.push({
  name, trip, lines: text.split('\n'),
  ev: ev.map(([want, dl, from, to, o = {}]) => {
    const [day, tm = ''] = want.split(' ');
    const [start, end = ''] = tm.split('~');
    const [y, m, d] = day.split('-').map(Number);
    const date = o.n ? { day_number: o.n } : { month: m, day: d, year: o.y ? y : 0 };
    return { want, item: it({ ...date, date_line: dl, from, to: to ?? from, start, end }) };
  }),
});
// 1 行 1 件
D('ja 1行','feb','2/11(木) 9:00 札幌駅集合\n2/12(金) 14:20発 特急カムイ\n2/13(土) 夕方6時 ジンギスカン\n2/14 終日スキー',['2027-02-11 09:00',1,1],['2027-02-12 14:20',2,2],['2027-02-13 18:00',3,3],['2027-02-14',4,4]);
D('en 1行','feb','Thu 11 Feb, 9am – meet at lobby\nFri 12 Feb @ 2:20pm: train to Kyoto\nSat 13 Feb 18:00 – 20:00 dinner cruise\nSun, February 14 – free day',['2027-02-11 09:00',1,1],['2027-02-12 14:20',2,2],['2027-02-13 18:00~20:00',3,3],['2027-02-14',4,4]);
D('en 語','feb','Feb. 11th at half past nine: museum\nFeb 12 noon lunch\nFeb 13 midnight snack tour',['2027-02-11 09:30',1,1],['2027-02-12 12:00',2,2],['2027-02-13 00:00',3,3]);
D('zh 1行','feb','2月11日 早上8点半 出发去长城\n2月12日 晚上7点 烤鸭\n12/2月 购物\n2.13 14点30 颐和园',['2027-02-11 08:30',1,1],['2027-02-12 19:00',2,2],['2027-02-13 14:30',4,4]);
D('zht','feb','2/11 (四) 上午 10:30 故宮博物院\n2/12 (五) 下午 3:15 九份老街\n2/13 (六) 晚上 6:00 士林夜市',['2027-02-11 10:30',1,1],['2027-02-12 15:15',2,2],['2027-02-13 18:00',3,3]);
D('ko','feb','2/11 (목) 오전 9시 반 경복궁\n2월 12일 금요일 저녁 7시 삼겹살\n2월13일 15:40 KTX 부산행',['2027-02-11 09:30',1,1],['2027-02-12 19:00',2,2],['2027-02-13 15:40',3,3]);
D('th','feb','พฤ. 11 ก.พ. 09.30 น. พระบรมมหาราชวัง\n12 ก.พ. 14:00 น. ล่องเรือ\n13 กุมภาพันธ์ 1 ทุ่ม อาหารเย็น\n14 ก.พ. บ่ายสอง ตลาด',['2027-02-11 09:30',1,1],['2027-02-12 14:00',2,2],['2027-02-13 19:00',3,3],['2027-02-14 14:00',4,4]);
D('vi','feb','T5 11/2 8h: Lăng Bác\nT6 12/2 19h30 ăn tối\nThứ Bảy ngày 13/2, 2 giờ chiều: Phố cổ\nCN 14/2: tự do',['2027-02-11 08:00',1,1],['2027-02-12 19:30',2,2],['2027-02-13 14:00',3,3],['2027-02-14',4,4]);
D('id','feb','Kamis, 11 Feb 2027 pukul 09.30 WIB Monas\nJumat 12/2 jam 7 malam makan malam\nSabtu 13 Februari 14.00 - 16.00 Kota Tua',['2027-02-11 09:30',1,1,1,{y:1}],['2027-02-12 19:00',2,2],['2027-02-13 14:00~16:00',3,3]);
D('es','feb','jue. 11 feb, 9:30 h: Museo del Prado\nviernes 12/02 a las 21.00 flamenco\nSáb 13 de febrero, 2 de la tarde: tapas',['2027-02-11 09:30',1,1],['2027-02-12 21:00',2,2],['2027-02-13 14:00',3,3]);
D('fr','feb','jeu. 11 févr. – 9 h 30 : Louvre\nvendredi 12/02 à 20h dîner\nSam 13 fév. 14h15-16h00 Orsay\ndim. 14 février, midi : brunch',['2027-02-11 09:30',1,1],['2027-02-12 20:00',2,2],['2027-02-13 14:15~16:00',3,3],['2027-02-14 12:00',4,4]);
D('de','feb','Do., 11.02., 9:30 Uhr Museumsinsel\nFr 12.2. ab 20 Uhr Abendessen\nSamstag, den 13. Februar 14.15–16.00 Uhr Tour\nSo 14.2 Mittags Brunch',['2027-02-11 09:30',1,1],['2027-02-12 20:00',2,2],['2027-02-13 14:15~16:00',3,3]);
D('pt','feb','Qui, 11/fev, 9h30 – Torre de Belém\nsexta 12/02 às 20:00 jantar\nSáb. 13 de fevereiro: 14h às 16h passeio',['2027-02-11 09:30',1,1],['2027-02-12 20:00',2,2],['2027-02-13 14:00~16:00',3,3]);
D('it','feb','gio 11/2 ore 9:30 Colosseo\nVenerdì 12 feb. alle ore 20 cena\nsab 13 febbraio dalle 14 alle 16 Vaticano',['2027-02-11 09:30',1,1],['2027-02-12 20:00',2,2],['2027-02-13 14:00~16:00',3,3]);
// 表
D('表 tab','feb','日付\t時間\t内容\t費用\n2/11\t9:00\t札幌駅\t0円\n\t12:00\tラーメン\t1,200円\n2/12\t8:30\t小樽\t2,300円',['2027-02-11 09:00',2,2],['2027-02-11 12:00',2,3],['2027-02-12 08:30',4,4]);
D('表 |','feb','| Date | Time | Plan |\n| --- | --- | --- |\n| 11 Feb | 09:00 | Hike |\n| | 13:30 | Lunch |\n| 12 Feb | 08:30 | Boat |',['2027-02-11 09:00',3,3],['2027-02-11 13:30',3,4],['2027-02-12 08:30',5,5]);
D('表 csv','feb','date,start,end,title\n2027-02-11,09:00,11:00,Museum\n2027-02-12,13:00,14:30,Lunch',['2027-02-11 09:00~11:00',2,2,2,{y:1}],['2027-02-12 13:00~14:30',3,3,3,{y:1}]);
D('表 縦','feb','日期：2月11日\n时间：14:00\n地点：外滩\n日期：2月12日\n时间：9:30\n地点：豫园',['2027-02-11 14:00',1,2,3],['2027-02-12 09:30',4,5,6]);
D('表 時刻先','feb','9:00 | 2/11 | 集合\n18:30 | 2/11 | 夕食',['2027-02-11 09:00',1,1],['2027-02-11 18:30',2,2]);
// 時刻 2 つ以上
D('開場開演','feb','2月11日\n17:00開場 18:00開演 コンサート',['2027-02-11 18:00',1,2]);
D('en doors','feb','Feb 11\nConcert – doors 6pm, show 7:30pm',['2027-02-11 19:30',1,2]);
D('1行2件','feb','2/11 9:00 museum, 12:30 lunch, 19:00 opera',['2027-02-11 09:00',1,1],['2027-02-11 12:30',1,1],['2027-02-11 19:00',1,1]);
D('集合8:45','feb','2/11\n9:00出発（8:45集合）バスツアー 17:30解散',['2027-02-11 09:00~17:30',1,2]);
D('チェックイン幅','feb','2/11\nホテル（チェックイン15:00〜22:00）',['2027-02-11 15:00',1,2]);
D('営業時間','feb','2/11\n13:00 美術館（営業 10:00-18:00、月曜休館）',['2027-02-11 13:00',1,2]);
// 複数行
D('複数行','feb','2/11 (木)\n10:00\n小樽運河\n住所：北海道小樽市港町5\nTEL 0134-32-4111\n12:30\n寿司',['2027-02-11 10:00',1,2,5],['2027-02-11 12:30',1,6,7]);
D('複数行 en','feb','Thursday 11 February\nTeamLab Planets\n  Entry slot: 14:30\n  Order #20270111-88\nDinner\n  7 pm, table for 4',['2027-02-11 14:30',1,2,4],['2027-02-11 19:00',1,5,6]);
D('予約確認','feb','Booking.com\nCheck-in: Thu 11 Feb 2027 (from 15:00)\nCheck-out: Sat 13 Feb 2027 (until 11:00)\n2 nights, 1 room',['2027-02-11 15:00',2,2,2,{y:1}],['2027-02-13 11:00',3,3,3,{y:1}]);
D('booking ja','feb','チェックイン：2027年2月11日（木）15:00\nチェックアウト：2027年2月13日（土）10:00\n大人2名 2泊',['2027-02-11 15:00',1,1,1,{y:1}],['2027-02-13 10:00',2,2,2,{y:1}]);
// 飛行機と列車
D('便 1行','feb','2/11 NH847 羽田10:35→バンコク15:40',['2027-02-11 10:35',1,1],['2027-02-11 15:40',1,1]);
D('便 en','feb','Thu 11 Feb: NH847 HND 10:35 – BKK 15:40',['2027-02-11 10:35',1,1],['2027-02-11 15:40',1,1]);
D('便 GDS','feb','1 NH 847 Y 11FEB 4 HNDBKK HK1 1035 1540',['2027-02-11 10:35',1,1],['2027-02-11 15:40',1,1]);
D('便 縦','feb','Flight TG641\nDeparture: 11 Feb 2027 11:00 Tokyo Narita (NRT)\nArrival: 11 Feb 2027 15:50 Bangkok (BKK)',['2027-02-11 11:00',2,2,2,{y:1}],['2027-02-11 15:50',3,3,3,{y:1}]);
D('便 翌日','feb','TG 661\n出発 2月11日 22:55 羽田\n到着 2月12日 04:00 バンコク',['2027-02-11 22:55',2,2],['2027-02-12 04:00',3,3]);
D('便 +1','feb','11 Feb\nTG661 HND 22:55 – BKK 04:00 (+1)',['2027-02-11 22:55',1,2],['2027-02-12 04:00',1,2]);
D('便 翌朝','feb','2月11日\n夜行バス 23:10 新宿発 → 翌朝6:30 大阪着',['2027-02-11 23:10',1,2],['2027-02-12 06:30',1,2]);
D('新幹線','feb','2月11日(木)\nのぞみ225号 東京10:00発→京都12:15着 7号車12番A席',['2027-02-11 10:00',1,2],['2027-02-11 12:15',1,2]);
D('ICE','feb','Do 11.02.\nICE 597, Gleis 7, ab 10:28 Berlin Hbf, an 14:32 München',['2027-02-11 10:28',1,2],['2027-02-11 14:32',1,2]);
D('KTX','feb','2월 11일\nKTX 101 서울 09:00 출발 → 부산 11:42 도착 (5호차 12A)',['2027-02-11 09:00',1,2],['2027-02-11 11:42',1,2]);
D('日付変更線','feb','2/11 NH106 羽田 22:55発 → ロサンゼルス 15:50着（同日）',['2027-02-11 22:55',1,1],['2027-02-11 15:50',1,1]);
D('LAX帰り','feb','Feb 14 NH105 LAX 11:30 → HND 16:40 +1',['2027-02-14 11:30',1,1],['2027-02-15 16:40',1,1]);
// 年またぎ
D('年またぎ','ny','12/30(水)\n10:00 出発\n12/31(木)\n23:30 カウントダウン\n1/1(金・祝)\n9:00 初詣\n1/3 帰国',['2026-12-30 10:00',1,2],['2026-12-31 23:30',3,4],['2027-01-01 09:00',5,6],['2027-01-03',7,7]);
D('年またぎ en','ny','Dec 30\n10:00 Depart\nNew Year\'s Eve (Dec 31)\n11pm fireworks\nJan 1st\n10am brunch\nJan 2 – day trip',['2026-12-30 10:00',1,2],['2026-12-31 23:00',3,4],['2027-01-01 10:00',5,6],['2027-01-02',7,7]);
D('年またぎ 翌','ny','12/31 23:50 羽田 → 翌1/1 5:00 着',['2026-12-31 23:50',1,1],['2027-01-01 05:00',1,1]);
// 長い旅・開始だけ・日付なし
D('長い旅','l2','20 March\n10:00 Arrive\n4/12 (Mon)\n9:00 Tokyo\nMay 3\n14:00 Kyoto',['2027-03-20 10:00',1,2],['2027-04-12 09:00',3,4],['2027-05-03 14:00',5,6]);
D('長い旅 d/m','l2','Lun 5/4\n10:00 Roma\nSab 1/5\n9:00 Firenze',['2027-04-05 10:00',1,2],['2027-05-01 09:00',3,4]);
D('開始だけ','fo','2/11\n10:00 A\n2/28\n9:00 B\n3/15\n9:00 C',['2027-02-11 10:00',1,2],['2027-02-28 09:00',3,4],['2027-03-15 09:00',5,6]);
D('日付なし 年','none','2027年3月4日(木)\n10:00 A\n2027年3月5日(金)\n9:00 B',['2027-03-04 10:00',1,2,2,{y:1}],['2027-03-05 09:00',3,4,4,{y:1}]);
D('日付なし','none','3月4日\n10:00 A\n5 March\n9:00 B',['2027-03-04 10:00',1,2],['2027-03-05 09:00',3,4]);
D('題に年','none','Japan 2027\nMar 4\n10:00 A',['2027-03-04 10:00',2,3,3,{y:1}]);
D('oct','oct','10/4 (Mon) 10:10 Nara\n10/5 10:05 Osaka\nOct 6 10-11am Uji',['2027-10-04 10:10',1,1],['2027-10-05 10:05',2,2],['2027-10-06 10:00~11:00',3,3]);
// n 日目
D('Day 見出し','feb','Day 1: Tokyo\n10:00 A\nDay 2 – Nikko\nmorning: B 8:30\nDay Three\n7 PM C\nLast day\n9:00 D',['2027-02-10 10:00',1,2,2,{n:1}],['2027-02-11 08:30',3,4,4,{n:2}],['2027-02-12 19:00',5,6,6,{n:3}]);
D('일차','feb','[1일차] 서울\n10:00 A\n[2일차] 부산\n오후 2시 B',['2027-02-10 10:00',1,2,2,{n:1}],['2027-02-11 14:00',3,4,4,{n:2}]);
D('Jour','feb','Jour 1 – jeudi\nJOUR 2 : Nice\n9h B',['2027-02-11 09:00',2,3,3,{n:2}]);
D('絵文字','feb','🗓 2月11日（木・祝）\n🕙10:00 🏯城\n🕛 12時 🍣\n🌙 19時〜 居酒屋',['2027-02-11 10:00',1,2],['2027-02-11 12:00',1,3],['2027-02-11 19:00',1,4]);
D('曜日英文','feb','THURSDAY, FEBRUARY 11TH\n8:00AM-9:30AM Breakfast @ Hotel\n*10 AM* Tour',['2027-02-11 08:00~09:30',1,2],['2027-02-11 10:00',1,3]);
D('年短','feb','11/02/27 09:00 Check-in\n12-02-2027 10:00 Tour\n13.02.27 11:00 Lunch',['2027-02-11 09:00',1,1,1,{y:1}],['2027-02-12 10:00',2,2,2,{y:1}],['2027-02-13 11:00',3,3,3,{y:1}]);
D('範囲宿','feb','2/11〜2/13 ニセコ泊\n2/11 15:00 チェックイン',['2027-02-11',1,1],['2027-02-11 15:00',2,2]);
D('予約行つき','feb','2月11日\n11:00 ランチ 予約番号 0312-4455 ￥3,500×2\n16:00 スパ 60分 (予約 1/28)',['2027-02-11 11:00',1,2],['2027-02-11 16:00',1,3]);
D('分と所要','feb','Feb 11\n10:00 Hike (2h30, 8.5 km)\n14:00 Bus 45 min, stop 3-2',['2027-02-11 10:00',1,2],['2027-02-11 14:00',1,3]);
D('ar住所','feb','2/11\n12:00 昼食 銀座4-5-6 ビル3階\n15:00 1-2-3 Shibuya',['2027-02-11 12:00',1,2],['2027-02-11 15:00',1,3]);
const sh = (h, k) => { const [a, b] = h.split(':'); return `${String((+a + k + 24) % 24).padStart(2, '0')}:${b}`; };
const DOC_MUTATIONS={
 '時刻+1h':x=>x.start&&{...x,start:sh(x.start,1)},'時刻±12h':x=>x.start&&{...x,start:sh(x.start,12)},'分ずれ':x=>x.start&&{...x,start:x.start.slice(0,3)+(x.start.endsWith('00')?'30':'00')},
 '終日':x=>x.start&&{...x,start:'',end:''},'月+1':x=>x.month&&{...x,month:x.month%12+1},'月日入替':x=>x.month&&x.day!==x.month&&{...x,month:x.day,day:x.month},'日+1':x=>x.day&&{...x,day:x.day+1},'日-1':x=>x.day>1&&{...x,day:x.day-1},
 '年-1':x=>x.day&&{...x,year:2026-(x.month===12?1:0)},'年+1':x=>x.day&&{...x,year:2028},'日→n':x=>x.day&&{...x,day_number:x.day,month:0,day:0},'n→日':x=>x.day_number&&{...x,month:2,day:x.day_number,day_number:0},
 '終わりを足す':x=>x.start&&!x.end&&{...x,end:sh(x.start,2)},'終わり+1h':x=>x.end&&{...x,end:sh(x.end,1)},
 '隣の予定の時刻':(x,i,ev)=>{const o=ev[(i+1)%ev.length].item;return o.start&&o.start!==x.start&&{...x,start:o.start,end:''};},
 '隣の予定の日':(x,i,ev)=>{const o=ev[(i+1)%ev.length].item;return (o.day!==x.day||o.day_number!==x.day_number)&&{...x,year:o.year,month:o.month,day:o.day,day_number:o.day_number};},
 '前の見出しと日':(x,i,ev)=>{const o=ev.slice(0,i).findLast(e=>e.item.day!==x.day||e.item.day_number!==x.day_number)?.item;return o&&{...x,year:o.year,month:o.month,day:o.day,day_number:o.day_number,date_line:o.date_line};},
 '行も日も前':(x,i,ev)=>{const o=ev[i-1]?.item;return o&&(o.from!==x.from)&&{...x,from:o.from,to:o.to};},
 'to を次まで':(x,i,ev,L)=>x.to<L.length&&{...x,to:x.to+1},'date_line無し':x=>({...x,date_line:0}),
};

const docRun = (d, items) => show(d.lines, items, DOC_TRIPS[d.trip]);

test('2 回目の見本：正しい答えで違う日時が無印にならず、空・印は 15 件まで', () => {
  const wrong = [];
  let lost = 0;
  let all = 0;
  for (const d of DOCS) {
    docRun(d, d.ev.map((e) => e.item)).forEach((r, i) => {
      all += 1;
      if (!r.silent) lost += 1;
      else if (r.got !== d.ev[i].want) wrong.push(`${d.name} ${d.ev[i].want} -> ${r.got}`);
    });
  }
  assert.deepEqual(wrong, []);
  assert.ok(all === 147 && lost <= 15, `${lost}/${all}`);
});

/** 残る無印の誤り：同じ行の別の予定の時刻（直さないと決めた物）17・読めない時刻の書き方を終日にした物 9・分ずれ 1・日 1 */
test('2 回目の見本：決まった間違え方 1,840 件のうち、無印で通る数は増えない', () => {
  const silent = {};
  for (const [kind, mutate] of Object.entries(DOC_MUTATIONS)) {
    for (const d of DOCS) {
      for (const [i, e] of d.ev.entries()) {
        const item = mutate({ ...e.item }, i, d.ev, d.lines);
        if (!item) continue;
        const [r] = docRun(d, [item]);
        if (!r || !r.silent || r.got === e.want || (r.got.split('~')[0] === e.want.split('~')[0] && !r.got.includes('~'))) continue;
        silent[kind] = (silent[kind] ?? 0) + 1;
      }
    }
  }
  for (const [kind, n] of Object.entries(silent)) assert.ok(n <= (SILENT_MAX[kind] ?? 0), `${kind} ${n} ${JSON.stringify(silent)}`);
});
const SILENT_MAX = { 終日: 9, 分ずれ: 1, 隣の予定の時刻: 17, 隣の予定の日: 1 };

if (process.env.ITINERARY_REPORT) test('見本の数の出力', (t) => {
  t.diagnostic(JSON.stringify(Object.fromEntries(Object.entries(OTHER_TRIPS).map(([k, v]) => [k, `${lostOf(v).length}/${v.length}`]))));
  t.diagnostic(JSON.stringify({ right: rightAll.length, wrong: wrongAll.length, silentRight: silentlyWrong(rightAll).length, silentWrong: silentlyWrong(wrongAll).length, lost: lost.length }));
  t.diagnostic(lost.map((r) => `LOST ${r.name} | ${r.got} [${r.marks}]`).join('\n'));
  t.diagnostic(silentlyWrong(wrongAll).slice(0, 60).join('\n'));
  t.diagnostic(silentlyWrong(rightAll).join('\n'));
});
