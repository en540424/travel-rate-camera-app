// 公開する形の「写し」に当てる書き替えの表（`variant.mjs` が当て、試験が当て先の有無を見張る）。何も import しない
const FLAGS = 'src/config/feature-flags.ts';
const STORE = 'src/stores/purchases-store.ts';

const flagOn = (name) => ({ file: FLAGS, from: `export const ${name} = false;`, to: `export const ${name} = true;` });
/** Pro+ の入口と多言語・地域の書式だけを開ける（AI の相談・旅程の取り込みは閉じたまま） */
const OPEN = [
  flagOn('SHOW_PRO_PLUS'),
  flagOn('SHOW_MULTILINGUAL_UI'),
  flagOn('SHOW_REGIONAL_FORMATS'),
  { file: 'src/config/multilingual-ui-flag.json', from: '"SHOW_MULTILINGUAL_UI": false', to: '"SHOW_MULTILINGUAL_UI": true' },
];
/** Web には購入の SDK が無いので、store の初期値が起動の後も残る */
const plan = (tier) => [
  { file: STORE, from: "  planTier: 'free',", to: `  planTier: '${tier}',` },
  { file: STORE, from: '  isPro: false,', to: '  isPro: true,' },
];

/** 写しの種類 → 書き替えと、その書き出しで流せる形 */
export const VARIANTS = {
  public: { patches: [], shapes: ['P0'] },
  contract: { patches: [...OPEN, ...plan('pro_plus')], shapes: ['P1'] },
  open: { patches: OPEN, shapes: ['P2', 'P3'] },
  pro: { patches: [...OPEN, ...plan('pro')], shapes: ['PR'] },
};

/** `from` が本文にちょうど 1 回在る時だけ置き換える。そうでなければ投げる */
export function applyPatch(body, { file, from, to }) {
  const parts = body.split(from);
  if (parts.length !== 2) throw new Error(`書き替えの当て先が ${parts.length - 1} 個（1 個のはず）: ${file}: ${from}`);
  return parts.join(to);
}
