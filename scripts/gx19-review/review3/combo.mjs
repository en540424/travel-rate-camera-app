// 2 つの通貨の並びの総当たり（自分の通貨の額だけが正しい）
const { main, same } = await import(new URL('../lib.mjs', import.meta.url).href);
const own = { AUD: 'A$', CAD: 'C$', NZD: 'NZ$', SGD: 'S$', HKD: 'HK$', MXN: 'MX$', IDR: 'Rp', VND: '₫' };
const sign = { USD: 'US$', AUD: 'A$', CAD: 'C$', NZD: 'NZ$', SGD: 'S$', HKD: 'HK$', MXN: 'MX$', EUR: '€', GBP: '£', JPY: '¥', CNY: '¥', KRW: '₩', TWD: 'NT$', THB: '฿', MYR: 'RM', MOP: 'MOP$', PHP: '₱' };
const forms = (c, s) => ({
  'C n': (n) => c + ' ' + n, 'Cn': (n) => c + n, 'n C': (n) => n + ' ' + c, 'nC': (n) => n + c,
  'C $n': (n) => c + ' $' + n, '$n C': (n) => '$' + n + ' ' + c, 'sn': (n) => s + n, 's n': (n) => s + ' ' + n,
  'C: n': (n) => c + ': ' + n, 'C: $n': (n) => c + ': $' + n, 'C - $n': (n) => c + ' - $' + n, 'C price $n': (n) => c + ' price $' + n,
});
const FULL = process.env.FULL === '1'; // 既定は絞った組（約 1 分）。FULL=1 で 5,856,768 行
const seps = FULL ? [' ', '  ', ' / ', '/', ' = ', ', ', ' | ', ' - ', ' or ', '; ', ' → ', ' ('] : [' ', ' / ', ' - ', ' ('];
const groups = {};
let total = 0, bad = 0, kept = 0;
for (const C in own) {
  const int = C === 'IDR' || C === 'VND';
  const mine = (int ? ['25.000', '120,000'] : ['25.00', '38', '1,250.00', '4.5']).slice(0, FULL ? 4 : 2);
  const other = ['18.00', '20', '1,000', '7.5'].slice(0, FULL ? 4 : 1);
  const of = forms(C, own[C]);
  for (const F in sign) {
    if (F === C) continue;
    const ff = forms(F, sign[F]);
    for (const a in of) for (const b in ff) {
      if (int && a.includes('$')) continue;
      for (const x of mine) for (const y of other) for (const sep of seps) for (const order of [0, 1]) {
        const A = of[a](x), O = ff[b](y);
        const t = (order ? O + sep + A : A + sep + O) + (sep === ' (' ? ')' : '');
        total++;
        const val = Number(int ? x.replace(/[.,]/g, '') : x.replace(/,/g, ''));
        const sure = main(t, C).filter((r) => !r.uncertain).map((r) => +r.value);
        if (sure.some((v) => same(v, val))) kept++;
        const w = sure.filter((v) => !same(v, val));
        if (w.length) {
          bad++;
          const k = (order ? '外→自' : '自→外') + ' 自[' + a + '] 外[' + b + '] 間[' + sep + ']';
          (groups[k] ??= []).push(C + ' ' + JSON.stringify(t) + ' ' + w.join(' '));
        }
      }
    }
  }
}
console.log(total, bad, '自分の額が確か', kept);
const ks = Object.keys(groups).sort((a, b) => groups[b].length - groups[a].length);
console.log(ks.length);
for (const k of ks.slice(0, 80)) console.log(groups[k].length, k, groups[k][0], '|', groups[k][groups[k].length - 1]);

// 国の名前と略号の見出し（コードのほかに）
const { OWN, FOREIGN } = await import(new URL('../labels-combo-rows.mjs', import.meta.url).href);
const named = ['C n', 'C $n', '$n C', 'C: n', 'C: $n', 'C - $n', 'C price $n', 'C Price $n', 'C RRP $n'];
const namedForm = (c, f, n) => (f === 'C Price $n' ? c + ' Price $' + n : f === 'C RRP $n' ? c + ' RRP $' + n : forms(c, '')[f](n));
const n = { total: 0, bad: 0, kept: 0 };
const namedBad = [];
for (const C in own) {
  const int = C === 'IDR' || C === 'VND';
  const [x, y] = int ? ['25.000', '18.000'] : ['25.00', '18.00'];
  const val = Number(int ? x.replace('.', '') : x);
  for (const F of FOREIGN) {
    if (OWN[C].includes(F) || (F === 'SIN' && (C === 'SGD' || C === 'MXN'))) continue;
    for (const [i, mine] of OWN[C].entries()) for (const a of named) for (const b of named) {
      if (int && (a.includes('$') || b.includes('$'))) continue;
      for (const sep of FULL ? seps : [' ', ' / ']) for (const order of [0, 1]) {
        if (!FULL && i > 1) continue;
        const A = namedForm(mine, a, x), O = namedForm(F, b, y);
        const t = (order ? O + sep + A : A + sep + O) + (sep === ' (' ? ')' : '');
        n.total++;
        const sure = main(t, C).filter((r) => !r.uncertain).map((r) => +r.value);
        if (sure.some((v) => same(v, val))) n.kept++;
        if (sure.some((v) => !same(v, val))) { n.bad++; namedBad.push(C + ' ' + JSON.stringify(t) + ' ' + sure.join(' ')); }
      }
    }
  }
}
console.log('名前と略号', n.total, n.bad, '自分の額が確か', n.kept);
for (let i = 0; i < namedBad.length; i += Math.max(1, Math.floor(namedBad.length / 30))) console.log(namedBad[i]);
