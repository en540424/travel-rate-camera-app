/**
 * 旅レートカメラ_実装引き継ぎ資料.md §4 designTokens の実装版。
 * 既存の src/constants/designTokens.ts (DT) は段階移行のため引き続き残す。
 * 価格・上限・回数などの「数値」は config/limits.ts で管理する。
 */

export const color = {
  // brand / primary (teal)
  primary: '#0E9488', // 主役・CTA・購入済み
  primaryDark: '#0A766E', // 濃いティール（テキスト/数字）
  primarySoft: '#E7F5F2', // 淡いティール背景（pill/バッジ）
  primarySoft2: '#F0FAF7', // さらに淡いカード背景（購入済みカード）
  primaryBorder: '#D7EDE7', // ティール系ボーダー
  primaryAccent: '#7FD8CC', // 暗背景上のティールアクセント

  // candidate (amber) ＝ 候補
  candidate: '#E0A53B', // ドット/バー
  candidateText: '#9A6516', // 候補テキスト
  candidateStrong: '#B5731A', // 候補強調/アイコン
  candidateSoft: '#FBF1DE', // 候補バッジ背景
  candidateSoft2: '#FDFAF3', // 候補カード背景
  candidateBorder: '#F0E6CF',

  // purchased ＝ 購入済み（ティールに準拠）
  purchased: '#0E9488',
  purchasedText: '#0A766E',
  purchasedSoft: '#F0FAF7',
  purchasedBorder: '#D7EDE7',

  // Pro (gold accent) — 識別・バッジのみ。CTAはprimaryを使う
  pro: '#B5731A', // Proテキスト/バッジ文字
  proSoft: '#FBF1DE', // Proバッジ背景
  proGoldA: '#EBC976', // ゴールドグラデ開始
  proGoldB: '#D9A441', // ゴールドグラデ終了（linear 135deg）

  // dark hero（現在の旅行カード/Proヒーロー/サマリー）
  dark: '#11201E',
  darkAlt: '#16211F', // 最濃テキスト/暗面
  darkMuted: '#8FA39E', // 暗面の補助テキスト
  darkSub: '#A9BAB5',
  productShutter: '#36443F', // 商品写真モードのシャッター（チャコール。価格OCRのteal CTAと区別／純黒は使わない）

  // text
  text: '#16211F', // 見出し/本文強
  body: '#5B6764', // 本文
  muted: '#7E8986', // 補助
  faint: '#939E9B', // 微弱
  faint2: '#A6AEAB', // ラベル/プレースホルダ

  // surfaces
  bg: '#EAEEEC', // アプリ背景（淡ウォームグレー）
  bgScreen: '#F4F6F5', // 画面背景（白に近い）
  card: '#FFFFFF',
  line: '#ECEFED', // カードボーダー
  line2: '#EEF1F0', // 区切り線
  line3: '#F2F4F3', // 行区切り
  inputBorder: '#DCE3E0',

  // destructive
  danger: '#C2543F',
  dangerAlt: '#D9614E',
  dangerSoft: '#FBF3F1',
  dangerBorder: '#F0D9D4',

  // misc accents
  saturdayBlue: '#3B8DBD',
  sundayRed: '#C2543F',

  // 下タブの非選択のアイコンと文字。2026-12-31 Human 決定（アプリ全体の配色）で #4F5865 からさらに濃くした
  tabInactive: '#3E4652',
  // 今いる下タブのアイコンの後ろに敷く淡い緑（58×32 の丸）
  tabActivePill: '#D9F0EA',

  // 淡い琥珀（candidateSoft）の上の文字。candidateText（#9A6516）は 4.41:1 で「文字は 4.5:1 以上」に届かないため、
  // 淡い琥珀の上に載せる文字だけこれを使う（4.54:1）。白い地の上・アイコンの地は candidateText のまま
  candidateTextOnSoft: '#986315',
} as const;

/* ───────────── アプリ全体の配色（2026-12-31 Human 決定。`design/app-colors-design-2026-12.md`） ─────────────
 * 押す所は緑（color.primary）のまま。「どの機能か」「どの旅行か」「どのカテゴリーか」にだけ、ここの色を使う。
 * strong＝アイコンの地・白い地の上の見出し／soft＝カードの頭・背景／onSoft＝soft の上に載せる文字（4.5:1 以上）。
 * 文字と背景の差は `theme-contrast.test.mjs` が計算で見張る。 */

export const featureColor = {
  schedule: { strong: '#0A766E', soft: '#E7F5F2', onSoft: '#0A766E' }, // 旅のしおり
  shopping: { strong: '#9A6516', soft: '#FBF1DE', onSoft: '#986315' }, // 買い物（リスト・記録の買い物）
  map: { strong: '#1F6FA8', soft: '#E6F1F9', onSoft: '#1F6FA8' },
  packing: { strong: '#5E7019', soft: '#F1F4E1', onSoft: '#5E7019' },
  reminder: { strong: '#B4472F', soft: '#FBEDEA', onSoft: '#B4472F' },
  note: { strong: '#6650A8', soft: '#F0ECFA', onSoft: '#6650A8' },
  attachment: { strong: '#4A5875', soft: '#EDF0F5', onSoft: '#4A5875' },
  translation: { strong: '#3F55B8', soft: '#ECEFFB', onSoft: '#3F55B8' },
} as const;

/** 翻訳だけが持つ色：淡い地の枠と、訳文の濃い藍 */
export const translationColor = { border: '#D4DBF5', ink: '#1E2A66' } as const;

/**
 * 旅行ごとの 6 色（id は `config/trip-colors.ts`）。base の上の文字は**純白だけ**
 * （白との差は 5.0〜5.4 しか無いので、半透明の白い文字や、白を重ねた地の上の白い文字は使わない）。
 * soft はカレンダーで期間を塗る薄い版。soft の上の文字は color.text か onTripSoft（base の文字は 4.5:1 に届かない）。
 */
export const tripPalette = {
  sea: { base: '#1F6FA8', soft: '#DCEBF6' },
  sunset: { base: '#B84E28', soft: '#F4E4DF' },
  forest: { base: '#2E7D57', soft: '#E0ECE6' },
  sakura: { base: '#B8466F', soft: '#F4E3E9' },
  night: { base: '#3B4790', soft: '#E2E3EE' },
  sand: { base: '#8A672A', soft: '#EDE8DF' },
} as const;

/** 旅行の色の薄い版の上に載せる日曜・土曜の数字（sundayRed・saturdayBlue は薄い版の上で 4.5:1 に届かない） */
export const onTripSoft = { sunday: '#A33A27', saturday: '#1B6396' } as const;

/** 旅行の色の地の上に置く、白い枠だけのボタン（文字は純白） */
export const onTripBase = { text: '#FFFFFF', outline: 'rgba(255,255,255,0.6)', divider: 'rgba(255,255,255,0.3)' } as const;

/**
 * 旅行の表紙の写真の上に重ねる色（H-X99）。文字の後ろの `shade` は、真っ白な写真の上でも白い文字との差が 4.8:1 になる濃さで、どの写真でも同じ。
 * `fadeEnd` は透明だが、同じ色の透明にする（`transparent` だと途中が灰色に濁る）。`remove` は白地の「外す」の字。
 */
export const coverColor = {
  base: '#0B1519',
  shade: 'rgba(11,21,25,0.6)',
  fadeMid: 'rgba(11,21,25,0.22)',
  fadeEnd: 'rgba(11,21,25,0)',
  button: 'rgba(11,21,25,0.55)',
  buttonLine: 'rgba(255,255,255,0.45)',
  remove: '#A8392A',
} as const;

/** 買い物のカテゴリー（id は `config/categories.ts`。none＝未分類）。chart＝棒と帯の塗り */
export const categoryColor = {
  food: { strong: '#B4472F', soft: '#FBEDEA', onSoft: '#B4472F', chart: '#B4472F' },
  souvenir: { strong: '#9A6516', soft: '#FBF1DE', onSoft: '#986315', chart: '#E0A53B' },
  clothing: { strong: '#6650A8', soft: '#F0ECFA', onSoft: '#6650A8', chart: '#6650A8' },
  transport: { strong: '#1F6FA8', soft: '#E6F1F9', onSoft: '#1F6FA8', chart: '#1F6FA8' },
  entertainment: { strong: '#A63E64', soft: '#FBECF2', onSoft: '#A63E64', chart: '#A63E64' },
  other: { strong: '#4A5875', soft: '#EDF0F5', onSoft: '#4A5875', chart: '#4A5875' },
  none: { strong: '#4A5875', soft: '#EDF0F5', onSoft: '#4A5875', chart: '#4A5875' },
} as const;

/** 設定の項目の頭の四角（30pt・白いアイコン） */
export const settingIconColor = {
  trip: '#1F6FA8', // 旅行管理＝青
  rate: '#0A766E', // レート＝緑
  currency: '#9A6516', // 通貨＝琥珀
  plan: '#B5731A', // Pro・Pro+＝金
  data: '#4A5875', // データ管理＝灰青
  consent: '#6650A8', // 同意＝紫
  language: '#3F55B8', // 表示言語＝藍
  help: '#2E7D57', // ヘルプ＝森の緑
  about: '#5B6764', // アプリについて＝灰
} as const;

export const typography = {
  // RNはfontFamily未指定でシステム（iOS=San Francisco / 日本語=Hiragino）。
  fontFamily: undefined as undefined, // 既定のシステムフォント
  numeric: { fontVariant: ['tabular-nums' as const] }, // 金額は必ず付与
  // size / weight の目安（px）
  display: { fontSize: 48, fontWeight: '700', letterSpacing: -1.6 }, // 円換算ヒーロー
  h1: { fontSize: 31, fontWeight: '700', letterSpacing: -0.6 },
  h2: { fontSize: 19, fontWeight: '700', letterSpacing: -0.2 },
  title: { fontSize: 17, fontWeight: '700' },
  bodyLg: { fontSize: 15, fontWeight: '500', lineHeight: 24 },
  body: { fontSize: 13, fontWeight: '500', lineHeight: 21 },
  label: { fontSize: 12, fontWeight: '600' },
  caption: { fontSize: 10.5, fontWeight: '600' },
  overline: { fontSize: 10, fontWeight: '700', letterSpacing: 0.6, textTransform: 'uppercase' as const },
} as const;

export const spacing = { xs: 4, sm: 8, md: 12, lg: 15, xl: 18, xxl: 24, section: 46 } as const;

export const radius = {
  pill: 999,
  chip: 12,
  card: 16, // 標準カード
  cardLg: 18, // ヒーロー/大カード
  sheet: 22, // ボトムシート上端
  button: 15, // 主要ボタン
  phone: 38, // 端末画面角（モック用）
} as const;

export const shadow = {
  // iOS shadow* / Android elevation。RNは別指定。
  card: {
    shadowColor: '#10211F',
    shadowOpacity: 0.04,
    shadowRadius: 2,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  raised: {
    shadowColor: '#10211F',
    shadowOpacity: 0.16,
    shadowRadius: 40,
    shadowOffset: { width: 0, height: 18 },
    elevation: 6,
  }, // カード浮き
  cta: {
    shadowColor: '#0E9488',
    shadowOpacity: 0.4,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  }, // ティールCTA
  // 下タブと画面の境目（上の線の代わり）
  tabBar: {
    shadowColor: '#10211F',
    shadowOpacity: 0.08,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: -2 },
    elevation: 8,
  },
  sheet: {
    shadowColor: '#000000',
    shadowOpacity: 0.22,
    shadowRadius: 30,
    shadowOffset: { width: 0, height: -10 },
    elevation: 16,
  },
} as const;

// 状態カラー: ステータスから色一式を引く
export const statusColor = {
  candidate: {
    dot: color.candidate,
    text: color.candidateText,
    badgeBg: color.candidateSoft,
    cardBg: color.candidateSoft2,
    border: color.candidateBorder,
    // 表示名の辞書キー（画面が t(labelKey) で引く。GX-07）
    labelKey: 'converter.status.candidate',
  },
  purchased: {
    dot: color.purchased,
    text: color.purchasedText,
    badgeBg: color.primarySoft,
    cardBg: color.purchasedSoft,
    border: color.purchasedBorder,
    labelKey: 'converter.status.purchased',
  },
} as const;

// ボタン定義（高さ・色）
export const button = {
  primary: { bg: color.primary, fg: '#fff', height: 52, radius: radius.button, shadow: shadow.cta },
  secondary: { bg: '#fff', fg: color.text, height: 50, radius: radius.button, borderWidth: 1.5, borderColor: color.inputBorder },
  ghost: { bg: 'transparent', fg: color.muted, height: 48 },
  danger: { bg: color.danger, fg: '#fff', height: 52, radius: radius.button },
  disabled: { bg: '#EEF1F0', fg: '#A6AEAB', height: 52, radius: radius.button }, // 無効
} as const;

export const card = {
  base: { bg: color.card, borderWidth: 1, borderColor: color.line, borderRadius: radius.card, ...shadow.card },
  hero: { bg: color.dark, borderRadius: radius.cardLg }, // 黒ヒーロー
  candidate: { bg: color.candidateSoft2, borderWidth: 1, borderColor: color.candidateBorder, borderRadius: radius.chip },
  purchased: { bg: color.purchasedSoft, borderWidth: 1, borderColor: color.purchasedBorder, borderRadius: radius.chip },
} as const;

export const chip = {
  base: { bg: color.primarySoft, fg: color.primaryDark, radius: radius.pill, paddingV: 5, paddingH: 12, fontSize: 12, fontWeight: '600' },
  candidate: { bg: color.candidateSoft, fg: color.candidateText },
  purchased: { bg: color.primarySoft, fg: color.purchasedText },
  proTag: { bg: color.proSoft, fg: color.pro, fontWeight: '700' },
  neutral: { bg: '#F1F4F2', fg: color.body },
} as const;

export const emptyState = {
  iconWrap: { size: 88, radius: 24, bg: color.primarySoft, fg: color.primary }, // 機能を表すアイコン
  iconWrapNeutral: { bg: '#F1F4F2', fg: color.muted }, // 旅行未選択など
  title: { ...typography.title, color: color.text },
  body: { ...typography.body, color: color.muted, textAlign: 'center' as const },
  gapToButton: spacing.xxl,
} as const;
