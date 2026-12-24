// 総当たり：略号 × 区切り × 値段の語 × 通貨 × 向き（GX-19・設計 §2-C）。
// 行を作るだけ。全部の組を流すのは labels-combo.mjs、試験は絞った組で使う

export const OWN = {
  AUD: ['AUD', 'AUS', 'AU', 'AUST', 'Australia'], CAD: ['CAD', 'CAN', 'CDN', 'CA', 'Canada'], NZD: ['NZD', 'NZ', 'N.Z.', 'New Zealand'],
  SGD: ['SGD', 'SG', 'Singapore'], HKD: ['HKD', 'HK', 'H.K.', 'Hong Kong'], MXN: ['MXN', 'MEX', 'MX', 'México'], IDR: ['IDR', 'Indonesia'], VND: ['VND', 'Vietnam'],
};

export const FOREIGN = [
  'USD', 'US', 'USA', 'U.S.', 'U S', 'EUA', 'EE.UU.', 'É.-U.', 'États-Unis', 'United States',
  'CAD', 'CA', 'CAN', 'CDN', 'Canada', 'AUD', 'AU', 'AUS', 'AUST', 'Australia', 'NZD', 'NZ', 'N.Z.', 'New Zealand',
  'SGD', 'SG', 'SIN', 'Singapore', 'HKD', 'HK', 'H.K.', 'Hong Kong', 'MXN', 'MX', 'MEX', 'México',
  'TW', 'NT', 'UK', 'U.K.', 'EU', 'E.U.', 'FJ', 'FIJI', 'BN', 'BRU', 'MY', "M'SIA",
];

export const SEPS = [' ', ': ', ' - ', ' = ', ' / ', ' : ', '：'];
export const MONEY = ['', 'Price', 'price', 'RRP', 'precio', 'prix'];

/** その通貨の自分の略号（外貨の表から除く） */
const isOwn = (currency, label) => OWN[currency].includes(label) || (label === 'SIN' && (currency === 'SGD' || currency === 'MXN'));

/** [通貨, 行, 自分の額（文字列）, 向き] */
export function* rows({ currencies = Object.keys(OWN), foreign = FOREIGN, seps = SEPS, money = MONEY } = {}) {
  for (const currency of currencies) {
    const whole = currency === 'IDR' || currency === 'VND';
    const [mine, other] = whole ? ['25.000', '18.000'] : ['25.00', '18.00'];
    const mark = whole ? '' : '$';
    for (const F of foreign) {
      if (isOwn(currency, F)) continue;
      for (const sep of seps) {
        for (const word of money) {
          const own = OWN[currency];
          const O = own[(F.length + sep.length + word.length) % own.length];
          const before = (label, n) => `${label}${word ? ` ${word}` : ''}${sep}${mark}${n}`;
          const after = (label, n) => `${mark}${n}${sep}${label}`;
          yield [currency, `${before(F, other)}  ${before(O, mine)}`, mine, '前'];
          yield [currency, `${before(O, mine)}  ${before(F, other)}`, mine, '前'];
          yield [currency, before(F, other), null, '前・1 つ'];
          if (word !== '') continue;
          yield [currency, `${after(F, other)} ${after(O, mine)}`, mine, '後'];
          yield [currency, `${after(O, mine)} ${after(F, other)}`, mine, '後'];
          yield [currency, after(F, other), null, '後・1 つ'];
        }
      }
    }
  }
}

