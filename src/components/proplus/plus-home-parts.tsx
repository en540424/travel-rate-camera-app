/**
 * Pro+ の旅行ホームを描くだけの部品。値と文は `lib/proplus/plus-home-core.ts` が決め、行き先の扱いは `plus-home.tsx` が持つ。
 * 文は折り返す（切るのは旅行名の 2 行と、カードの補足の 3 行だけ）。時刻だけの文と額は 1 行に縮める（数字の途中で折らない）。
 * 本文（押すと先へ）の中にボタンを入れない（iOS の読み上げで中のボタンが消える）。
 */
import { SymbolView } from 'expo-symbols';
import type { ComponentProps, ReactNode } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';

import { ColorIcon } from '@/components/domain/ColorIcon';
import { CoverPhoto, CoverShade, CoverTopShade, type CoverView } from '@/components/domain/TripCover';
import { FEATURE_ICONS, RECORDS_ICON } from '@/components/domain/feature-icons';
import { ProPlusSearchButton } from '@/components/domain/ProPlusSearchButton';
import { SettingsGearButton } from '@/components/domain/SettingsGearButton';
import { ThemedText } from '@/components/themed-text';
import { COVER_ASPECT } from '@/config/trip-cover';
import type { HomeIcon, PlusHome, PlusHomeBudget, PlusHomeButton, PlusHomeCard, PlusHomeHero, PlusHomeHref } from '@/lib/proplus/plus-home-core';
import { color, coverColor, featureColor, onTripBase, radius, shadow } from '@/theme/tokens';

type Open = (href: PlusHomeHref) => void;
type SymbolName = ComponentProps<typeof SymbolView>['name'];

const ICONS: Record<HomeIcon, SymbolName> = {
  ...FEATURE_ICONS,
  records: RECORDS_ICON,
};

const featureOf = (icon: HomeIcon) => featureColor[icon === 'records' ? 'shopping' : icon];

const STAT_COLORS = { purchased: color.purchasedText, candidate: color.candidateText, plain: color.text } as const;

/** 幅 320 で、大きい字のまま 1 行に収まる長さ */
const DAYS_BIG_MAX = 11;
/** 幅 320 で、3 つ並べても切れない額の長さ */
const STAT_ROW_MAX = 9;
/** 旅行タブ（`app/(tabs)/trip.tsx`）の中身の左右の余白・上の余白・最大の幅。帯はこれを打ち消して端まで塗る */
const SCREEN_PAD_X = 18;
const SCREEN_PAD_TOP = 8;
const SCREEN_MAX_WIDTH = 480;
/** ホームの部品どうしの間 */
export const HOME_GAP = 14;
/** 濃いカードが帯に重なる高さ */
const BAND_OVERLAP = 24;
/** 写真の帯に重なる高さと、旅行名の塊を写真の下の端から上げる分（重なり ＋ 14） */
const COVER_OVERLAP = 48;
const COVER_TEXT_BOTTOM = COVER_OVERLAP + 14;
const COVER_PAD_X = 16;
const COVER_FADE = 66;
/** 引っ張った時に帯の上へ地が見えないように延ばす高さ */
const BAND_OVERSCROLL = 1000;

const useLargeText = () => useWindowDimensions().fontScale >= 1.35;

const pressed = ({ pressed: down }: { pressed: boolean }) => (down ? styles.pressed : null);

/** 旅行の色の帯。`overlap`＝次に置く濃いカードを下の端へ重ねる */
export function HomeBand({ tripColor, overlap = false, children }: { tripColor: string; overlap?: boolean; children: ReactNode }) {
  const { width } = useWindowDimensions();
  // 中身の幅が止まる画面では、その外側の分も広げる
  const side = SCREEN_PAD_X + Math.max(0, (width - SCREEN_MAX_WIDTH) / 2);
  return (
    <View
      style={[
        styles.band,
        { backgroundColor: tripColor, marginHorizontal: -side, paddingHorizontal: side },
        overlap && styles.bandOverlapped,
      ]}>
      <View style={[styles.bandAbove, { backgroundColor: tripColor }]} />
      {children}
    </View>
  );
}

type HeaderProps = { name: string; badge?: PlusHome['header']['badge']; meta?: string; tripColor: string };

function HeaderText({ name, badge = null, meta = '', tripColor, cover = false }: HeaderProps & { cover?: boolean }) {
  const large = useLargeText();
  // 写真の帯は、名前が 2 行でもバッジを右に置く（大きい文字だけ下へ送る）
  const beside = cover && !large;
  return (
    <View style={cover ? styles.coverText : styles.headerText}>
      <View style={beside ? [styles.nameRow, styles.nameRowBeside] : styles.nameRow}>
        <ThemedText style={cover ? [styles.name, styles.coverName] : styles.name} numberOfLines={2} accessibilityRole="header">{name}</ThemedText>
        {badge !== null && (
          <View style={beside ? [styles.badge, styles.badgeBeside] : styles.badge}>
            <ThemedText style={[styles.badgeText, { color: tripColor }]}>{badge.text}</ThemedText>
          </View>
        )}
      </View>
      {meta !== '' && <ThemedText style={styles.meta}>{meta}</ThemedText>}
    </View>
  );
}

export function HomeHeader(props: HeaderProps) {
  return (
    <View style={styles.header}>
      <HeaderText {...props} />
      <View style={styles.headerButtons}>
        <ProPlusSearchButton tint={onTripBase.text} />
        <SettingsGearButton tint={onTripBase.text} />
      </View>
    </View>
  );
}

/** 写真の帯。上の安全域（`top`）を中に持つので、置く側は上の安全域を空けない。`onHeight` は文字で伸びた後の高さ */
export function HomeCoverBand({ cover, onError, overlap = false, top, onHeight, ...header }: HeaderProps & {
  cover: CoverView; onError: () => void; overlap?: boolean; top: number; onHeight: (height: number) => void;
}) {
  const { width } = useWindowDimensions();
  const outside = Math.max(0, (width - SCREEN_MAX_WIDTH) / 2);
  const inset = { paddingHorizontal: COVER_PAD_X + outside };
  return (
    <View
      style={[
        styles.coverBand,
        { backgroundColor: header.tripColor, marginHorizontal: -(SCREEN_PAD_X + outside), minHeight: Math.min(width, SCREEN_MAX_WIDTH) / COVER_ASPECT },
        overlap && styles.coverOverlapped,
      ]}
      onLayout={({ nativeEvent }) => onHeight(nativeEvent.layout.height)}>
      <View style={[styles.bandAbove, { backgroundColor: header.tripColor }]} />
      <CoverPhoto {...cover} onError={onError} />
      <CoverTopShade />
      <View style={[styles.coverButtons, inset, { paddingTop: top + SCREEN_PAD_TOP }]}>
        <ProPlusSearchButton tint={onTripBase.text} boxStyle={styles.coverButton} />
        <SettingsGearButton tint={onTripBase.text} boxStyle={styles.coverButton} />
      </View>
      <CoverShade fade={COVER_FADE} style={[styles.coverShade, inset]}>
        <HeaderText {...header} cover />
      </CoverShade>
    </View>
  );
}

function DarkButton({ button, icon, primary = false, onPress }: { button: { label: string; a11y: string | null }; icon: SymbolName; primary?: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={button.a11y ?? button.label}
      onPress={onPress}
      style={(state) => [styles.darkButton, primary && styles.darkButtonPrimary, pressed(state)]}>
      <SymbolView name={icon} tintColor={primary ? color.card : color.primaryAccent} size={18} />
      <ThemedText style={styles.darkButtonText}>{button.label}</ThemedText>
    </Pressable>
  );
}

export function HeroCard({ hero, open, onMap }: { hero: PlusHomeHero; open: Open; onMap: (place: { mapUrl: string }) => void }) {
  const go = (b: PlusHomeButton) => () => open(b.href);

  if (hero.kind === 'next') {
    const { map, remind } = hero;
    return (
      <View style={styles.hero}>
        <Pressable accessibilityRole="button" accessibilityLabel={hero.a11y} onPress={() => open(hero.href)} style={(state) => [styles.heroBody, pressed(state)]}>
          <View style={styles.heroTop}>
            <ThemedText style={styles.heroLabel}>{hero.label}</ThemedText>
            {hero.left !== null && <ThemedText style={styles.heroLeft}>{hero.left}</ThemedText>}
          </View>
          <View style={styles.timeRow}>
            {hero.big
              ? <ThemedText style={styles.time} numberOfLines={1} adjustsFontSizeToFit>{hero.time}</ThemedText>
              : <ThemedText style={styles.timeDated}>{hero.time}</ThemedText>}
            {hero.until !== null && <ThemedText style={styles.until}>{hero.until}</ThemedText>}
          </View>
          <ThemedText style={styles.heroTitle}>{hero.title}</ThemedText>
          {hero.sub !== '' && <ThemedText style={styles.heroSub}>{hero.sub}</ThemedText>}
        </Pressable>
        {(map !== null || remind !== null) && (
          <View style={styles.buttons}>
            {map !== null && <DarkButton button={map} icon={ICONS.map} onPress={() => onMap(map.place)} />}
            {remind !== null && <DarkButton button={remind} icon={ICONS.reminder} onPress={go(remind)} />}
          </View>
        )}
      </View>
    );
  }

  if (hero.kind === 'none') {
    return (
      <View style={styles.hero}>
        <ThemedText style={styles.heroTitle}>{hero.title}</ThemedText>
        {hero.ongoing.map((row) => (
          <Pressable
            key={row.id}
            accessibilityRole="button"
            accessibilityLabel={row.a11y}
            onPress={() => open(row.href)}
            style={(state) => [styles.ongoing, pressed(state)]}>
            <ThemedText style={styles.ongoingTitle}>{row.title}</ThemedText>
            <ThemedText style={styles.heroSub}>{row.sub}</ThemedText>
          </Pressable>
        ))}
        <View style={styles.buttons}>
          <DarkButton button={hero.add} icon={{ ios: 'plus', android: 'add', web: 'add' }} primary onPress={go(hero.add)} />
          <DarkButton button={hero.paste} icon={{ ios: 'doc.on.clipboard', android: 'content_paste', web: 'content_paste' }} onPress={go(hero.paste)} />
        </View>
      </View>
    );
  }

  const { packing, departure, departureHref } = hero;
  return (
    <View style={styles.hero}>
      <View>
        <ThemedText style={styles.heroLabel}>{hero.label}</ThemedText>
        {/* 長い言語（Mancano 3 giorni など）は小さくして折り返す（「…」で切らない） */}
        <ThemedText style={hero.days.length > DAYS_BIG_MAX ? styles.daysLong : styles.days}>{hero.days}</ThemedText>
      </View>
      {departure !== null && (departureHref === null ? <ThemedText style={styles.departure}>{departure}</ThemedText> : (
        <Pressable accessibilityRole="button" accessibilityLabel={departure} onPress={() => open(departureHref)} style={(state) => [styles.tap, pressed(state)]}>
          <ThemedText style={styles.departure}>{departure} ›</ThemedText>
        </Pressable>
      ))}
      <Pressable accessibilityRole="button" accessibilityLabel={packing.a11y} onPress={() => open(packing.href)} style={(state) => [styles.packing, pressed(state)]}>
        <View style={styles.split}>
          <ThemedText style={styles.packingHeading}>{packing.heading}</ThemedText>
          {packing.value !== null && <ThemedText style={styles.packingValue}>{packing.value}</ThemedText>}
        </View>
        <View style={[styles.bar, styles.barDark]}>
          <View style={[styles.barFillAccent, { width: `${packing.ratio * 100}%` }]} />
        </View>
        {packing.left !== null && <ThemedText style={styles.heroSub}>{packing.left}</ThemedText>}
      </Pressable>
    </View>
  );
}

export function BudgetCard({ budget, open }: { budget: PlusHomeBudget; open: Open }) {
  const { href, bar } = budget;
  const large = useLargeText();
  // 桁の多い額・大きい文字・読めなかった時の文は 3 つ並べると切れるので、1 行に 1 つ
  const stacked = large || budget.stats.some((s) => s.failed || s.value.length > STAT_ROW_MAX);
  const body = (
    <>
      <View style={styles.split}>
        <ThemedText style={styles.budgetHeading}>{budget.heading}</ThemedText>
        {budget.big
          ? <ThemedText style={styles.budgetValue} numberOfLines={1} adjustsFontSizeToFit>{budget.value}</ThemedText>
          : <ThemedText style={styles.budgetText}>{budget.value}</ThemedText>}
      </View>
      {bar !== null && (
        <View style={styles.budgetBar}>
          {bar.purchased > 0 && <View style={[styles.budgetPurchased, { width: `${bar.purchased * 100}%` }]} />}
          {bar.purchased > 0 && bar.candidate > 0 && <View style={styles.budgetGap} />}
          {bar.candidate > 0 && <View style={[styles.budgetCandidate, { width: `${bar.candidate * 100}%` }]} />}
        </View>
      )}
      {budget.stats.length > 0 && (
        <View style={styles.stats}>
          {budget.stats.map((s) => (
            <View key={s.tone} style={stacked ? styles.statStacked : styles.stat}>
              <ThemedText style={styles.statLabel}>{s.label}</ThemedText>
              {s.failed
                ? <ThemedText style={styles.statFailed}>{s.value}</ThemedText>
                : <ThemedText style={[styles.statValue, { color: STAT_COLORS[s.tone] }]} numberOfLines={1} adjustsFontSizeToFit>{s.value}</ThemedText>}
            </View>
          ))}
        </View>
      )}
      {budget.rate.map((line) => <ThemedText key={line} style={styles.rate}>{line}</ThemedText>)}
    </>
  );
  if (href === null) return <View accessible accessibilityLabel={budget.a11y} style={styles.budget}>{body}</View>;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={budget.a11y} onPress={() => open(href)} style={(state) => [styles.budget, pressed(state)]}>
      {body}
    </Pressable>
  );
}

export function SectionHeading({ text }: { text: string }) {
  return (
    <View style={styles.headingRow}>
      <ThemedText style={styles.heading} accessibilityRole="header">{text}</ThemedText>
      <View style={styles.proTag}>
        <ThemedText style={styles.proTagText}>Pro+</ThemedText>
      </View>
    </View>
  );
}

/** 2 列。文字の大きさの設定が大きい時は 1 列。同じ行の 2 枚は高さがそろう */
export function CardGrid({ cards, open }: { cards: PlusHomeCard[]; open: Open }) {
  const columns = useLargeText() ? 1 : 2;
  const lines = Array.from({ length: Math.ceil(cards.length / columns) }, (_, n) => cards.slice(n * columns, (n + 1) * columns));
  return (
    <View style={styles.grid}>
      {lines.map((line) => (
        <View key={line[0].key} style={styles.gridLine}>
          {line.map((c) => (
            <Pressable key={c.key} accessibilityRole="button" accessibilityLabel={c.a11y} onPress={() => open(c.href)} style={(state) => [styles.card, pressed(state)]}>
              <View style={[styles.cardHead, { backgroundColor: featureOf(c.icon).soft }]}>
                <ColorIcon name={ICONS[c.icon]} background={featureOf(c.icon).strong} size={32} />
                <ThemedText style={[styles.cardTitle, { color: featureOf(c.icon).onSoft }]}>{c.title}</ThemedText>
              </View>
              <View style={styles.cardBody}>
                <ThemedText style={styles.cardMain}>{c.main}</ThemedText>
                {c.lines.map((text, n) => <ThemedText key={`${n}:${text}`} style={styles.cardLine} numberOfLines={3}>{text}</ThemedText>)}
                {c.ratio !== null && (
                  <View style={styles.bar}>
                    <View style={[styles.barFill, { width: `${c.ratio * 100}%` }]} />
                  </View>
                )}
              </View>
            </Pressable>
          ))}
          {line.length < columns && <View style={styles.cardSpace} />}
        </View>
      ))}
    </View>
  );
}

export function HomeRows({ rows, open }: { rows: PlusHome['rows']; open: Open }) {
  return rows.map((r) => (
    <Pressable key={r.key} accessibilityRole="button" accessibilityLabel={r.a11y} onPress={() => open(r.href)} style={(state) => [styles.row, pressed(state)]}>
      <ColorIcon name={ICONS[r.icon]} background={featureOf(r.icon).strong} size={32} />
      <View style={styles.rowText}>
        <ThemedText style={styles.cardTitle}>{r.label}</ThemedText>
        <ThemedText style={styles.rowValue}>{r.value}</ThemedText>
      </View>
      <ThemedText style={styles.chevron} accessibilityElementsHidden>›</ThemedText>
    </Pressable>
  ));
}

export function HomeNote({ children }: { children: ReactNode }) {
  return (
    <View style={styles.note}>
      <ThemedText style={styles.noteText}>{children}</ThemedText>
    </View>
  );
}

const white = { color: color.card, fontWeight: '700' } as const;

const styles = StyleSheet.create({
  pressed: { opacity: 0.7 },
  band: { marginTop: -SCREEN_PAD_TOP, paddingTop: SCREEN_PAD_TOP + 4, paddingBottom: 16, gap: HOME_GAP },
  // 下の余白は重なる分より広く取る（濃いカードが帯の文字に掛からない）
  bandOverlapped: { paddingBottom: BAND_OVERLAP + 12, marginBottom: -(HOME_GAP + BAND_OVERLAP) },
  bandAbove: { position: 'absolute', left: 0, right: 0, top: -BAND_OVERSCROLL, height: BAND_OVERSCROLL },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  headerText: { flex: 1, gap: 2 },
  nameRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  name: { flexShrink: 1, fontSize: 22, lineHeight: 28, fontWeight: '700', color: onTripBase.text },
  badge: { borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 2, backgroundColor: color.card },
  badgeText: { fontSize: 11, lineHeight: 15, fontWeight: '700' },
  meta: { fontSize: 13, lineHeight: 18, color: onTripBase.text },
  headerButtons: { flexDirection: 'row', alignItems: 'center' },

  // 上にボタン、下に文字を流し込む（文字が伸びたら帯が高くなり、重ならない）
  coverBand: { marginTop: -SCREEN_PAD_TOP, justifyContent: 'space-between' },
  coverOverlapped: { marginBottom: -(HOME_GAP + COVER_OVERLAP) },
  // `zIndex`：帯が低い時は、文字の上の薄い帯がボタンに掛かる
  coverButtons: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, zIndex: 1 },
  coverButton: { marginLeft: 0, borderRadius: 12, borderWidth: 1, borderColor: coverColor.buttonLine, backgroundColor: coverColor.button },
  coverShade: { paddingBottom: COVER_TEXT_BOTTOM },
  coverText: { gap: 2 },
  coverName: { fontSize: 26, lineHeight: 33 },
  nameRowBeside: { flexWrap: 'nowrap' },
  // 長い言語の札は、名前をつぶさずに札の中で折り返す
  badgeBeside: { flexShrink: 0, maxWidth: '45%' },

  hero: { backgroundColor: color.dark, borderRadius: radius.cardLg, padding: 18, gap: 12, ...shadow.raised },
  heroBody: { gap: 4, minHeight: 44 },
  heroTop: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 8 },
  heroLabel: { fontSize: 12, lineHeight: 17, fontWeight: '700', color: color.primaryAccent },
  heroLeft: { fontSize: 12, lineHeight: 17, color: color.darkSub },
  timeRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', columnGap: 8 },
  time: { ...white, flexShrink: 1, fontSize: 40, lineHeight: 48, fontVariant: ['tabular-nums'] },
  // 日付や「終日」が付く時は、縮めずに折り返す
  timeDated: { ...white, flexShrink: 1, fontSize: 26, lineHeight: 34, fontVariant: ['tabular-nums'] },
  until: { fontSize: 16, lineHeight: 26, color: color.card, fontVariant: ['tabular-nums'] },
  heroTitle: { ...white, fontSize: 19, lineHeight: 26 },
  heroSub: { fontSize: 13, lineHeight: 19, color: color.darkSub },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  darkButton: {
    flexGrow: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    minHeight: 44, paddingHorizontal: 12, paddingVertical: 10, borderRadius: radius.chip, backgroundColor: color.productShutter,
  },
  darkButtonPrimary: { backgroundColor: color.primary },
  darkButtonText: { ...white, flexShrink: 1, fontSize: 14, lineHeight: 19, textAlign: 'center' },
  ongoing: { minHeight: 44, justifyContent: 'center' },
  ongoingTitle: { ...white, fontSize: 14, lineHeight: 20 },
  days: { ...white, fontSize: 40, lineHeight: 48, fontVariant: ['tabular-nums'] },
  daysLong: { ...white, fontSize: 28, lineHeight: 36, fontVariant: ['tabular-nums'] },
  tap: { minHeight: 44, justifyContent: 'center' },
  departure: { fontSize: 14, lineHeight: 20, color: color.card },
  packing: { backgroundColor: color.productShutter, borderRadius: 14, padding: 14, gap: 8 },
  packingHeading: { ...white, flexShrink: 1, fontSize: 14, lineHeight: 20 },
  packingValue: { ...white, fontSize: 14, lineHeight: 20, fontVariant: ['tabular-nums'] },

  split: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 10, rowGap: 2 },
  bar: { height: 6, borderRadius: radius.pill, backgroundColor: color.line2, overflow: 'hidden' },
  barDark: { backgroundColor: color.dark },
  barFill: { height: '100%', backgroundColor: color.primary },
  barFillAccent: { height: '100%', backgroundColor: color.primaryAccent },

  budget: { backgroundColor: color.card, borderWidth: 1, borderColor: color.line, borderRadius: radius.cardLg, padding: 16, gap: 10 },
  budgetHeading: { flexShrink: 1, fontSize: 13, lineHeight: 18, color: color.body },
  budgetValue: { flexShrink: 1, fontSize: 22, lineHeight: 28, fontWeight: '700', color: color.text, fontVariant: ['tabular-nums'] },
  budgetText: { flexShrink: 1, fontSize: 14, lineHeight: 20, fontWeight: '700', color: color.text },
  budgetBar: { flexDirection: 'row', height: 8, borderRadius: radius.pill, backgroundColor: color.line2, overflow: 'hidden' },
  // `minWidth`：ごく小さい割合も見えるようにする。`flexShrink`：合わせて満たす時は、隙間の分を両方が譲る
  budgetPurchased: { flexShrink: 1, minWidth: 2, backgroundColor: color.primary },
  budgetCandidate: { flexShrink: 1, minWidth: 2, backgroundColor: color.candidate },
  budgetGap: { width: 2, backgroundColor: color.card },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  // 幅 320 でも 3 つが 1 行に並ぶ幅
  stat: { flexGrow: 1, flexBasis: 72 },
  statStacked: { width: '100%', flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 8 },
  statLabel: { fontSize: 11, lineHeight: 15, color: color.body },
  statValue: { flexShrink: 1, fontSize: 14, lineHeight: 20, fontWeight: '700', fontVariant: ['tabular-nums'] },
  statFailed: { flexShrink: 1, fontSize: 13, lineHeight: 19, color: color.body },
  rate: { fontSize: 13, lineHeight: 19, color: color.body, fontVariant: ['tabular-nums'] },

  headingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  heading: { flexShrink: 1, fontSize: 16, lineHeight: 22, fontWeight: '700', color: color.text },
  proTag: { borderRadius: 6, paddingHorizontal: 6, paddingVertical: 1, backgroundColor: color.primarySoft },
  proTagText: { fontSize: 11, lineHeight: 15, fontWeight: '700', color: color.primaryDark },

  grid: { gap: 10 },
  gridLine: { flexDirection: 'row', alignItems: 'stretch', gap: 10 },
  card: {
    flex: 1, minWidth: 0, minHeight: 118, overflow: 'hidden',
    backgroundColor: color.card, borderWidth: 1, borderColor: color.line, borderRadius: radius.card,
  },
  cardSpace: { flex: 1 },
  // 狭い幅では題をアイコンの下へ送る（長い語を途中で折らない）
  cardHead: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingVertical: 10 },
  cardBody: { gap: 6, paddingHorizontal: 14, paddingTop: 10, paddingBottom: 14 },
  cardTitle: { flexShrink: 1, fontSize: 14, lineHeight: 19, fontWeight: '700', color: color.text },
  cardMain: { fontSize: 18, lineHeight: 24, fontWeight: '700', color: color.text, fontVariant: ['tabular-nums'] },
  cardLine: { fontSize: 12, lineHeight: 17, color: color.body },

  row: {
    flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 56, paddingHorizontal: 14, paddingVertical: 10,
    backgroundColor: color.card, borderWidth: 1, borderColor: color.line, borderRadius: radius.card,
  },
  rowText: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 8 },
  rowValue: { flexShrink: 1, fontSize: 13, lineHeight: 18, color: color.body },
  chevron: { fontSize: 20, lineHeight: 24, color: color.faint2 },

  note: { backgroundColor: color.candidateSoft2, borderWidth: 1, borderColor: color.candidateBorder, borderRadius: radius.chip, padding: 12 },
  noteText: { fontSize: 12, lineHeight: 18, color: color.candidateText },
});
