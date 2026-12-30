/**
 * Pro+ の旅行ホームを描くだけの部品。値と文は `lib/proplus/plus-home-core.ts` が決め、行き先の扱いは `plus-home.tsx` が持つ。
 * 文は折り返す（切るのは旅行名の 2 行と、カードの補足の 3 行だけ）。時刻だけの文と額は 1 行に縮める（数字の途中で折らない）。
 * 本文（押すと先へ）の中にボタンを入れない（iOS の読み上げで中のボタンが消える）。
 */
import { SymbolView } from 'expo-symbols';
import type { ComponentProps, ReactNode } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';

import { ProPlusSearchButton } from '@/components/domain/ProPlusSearchButton';
import { SettingsGearButton } from '@/components/domain/SettingsGearButton';
import { ThemedText } from '@/components/themed-text';
import type { HomeIcon, PlusHome, PlusHomeBudget, PlusHomeButton, PlusHomeCard, PlusHomeHero, PlusHomeHref } from '@/lib/proplus/plus-home-core';
import { color, radius, shadow } from '@/theme/tokens';

type Open = (href: PlusHomeHref) => void;
type SymbolName = ComponentProps<typeof SymbolView>['name'];

const ICONS: Record<HomeIcon, SymbolName> = {
  schedule: { ios: 'calendar', android: 'calendar_month', web: 'calendar_month' },
  shopping: { ios: 'cart', android: 'shopping_cart', web: 'shopping_cart' },
  map: { ios: 'map', android: 'map', web: 'map' },
  packing: { ios: 'checkmark.square', android: 'check_box', web: 'check_box' },
  reminder: { ios: 'bell', android: 'notifications', web: 'notifications' },
  note: { ios: 'note.text', android: 'description', web: 'description' },
  attachment: { ios: 'paperclip', android: 'attach_file', web: 'attach_file' },
  records: { ios: 'list.bullet.rectangle', android: 'receipt_long', web: 'receipt_long' },
};

const TONES = {
  teal: { bg: color.primarySoft, fg: color.primaryDark },
  amber: { bg: color.candidateSoft, fg: color.candidateText },
  gray: { bg: color.line3, fg: color.text },
} as const;

const STAT_COLORS = { purchased: color.purchasedText, candidate: color.candidateText, plain: color.text } as const;

/** 幅 320 で、大きい字のまま 1 行に収まる長さ */
const DAYS_BIG_MAX = 11;
/** 幅 320 で、3 つ並べても切れない額の長さ */
const STAT_ROW_MAX = 9;

const useLargeText = () => useWindowDimensions().fontScale >= 1.35;

const pressed = ({ pressed: down }: { pressed: boolean }) => (down ? styles.pressed : null);

export function HomeHeader({ name, badge = null, meta = '' }: { name: string; badge?: PlusHome['header']['badge']; meta?: string }) {
  return (
    <View style={styles.header}>
      <View style={styles.headerText}>
        <View style={styles.nameRow}>
          <ThemedText style={styles.name} numberOfLines={2} accessibilityRole="header">{name}</ThemedText>
          {badge !== null && (
            <View style={[styles.badge, badge.live && styles.badgeLive]}>
              <ThemedText style={[styles.badgeText, badge.live && styles.badgeTextLive]}>{badge.text}</ThemedText>
            </View>
          )}
        </View>
        {meta !== '' && <ThemedText style={styles.meta}>{meta}</ThemedText>}
      </View>
      <View style={styles.headerButtons}>
        <ProPlusSearchButton />
        <SettingsGearButton />
      </View>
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
          <View style={[styles.barFill, { width: `${bar.ratio * 100}%` }]} />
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

function IconBox({ icon, tone }: { icon: HomeIcon; tone: keyof typeof TONES }) {
  return (
    <View style={[styles.iconBox, { backgroundColor: TONES[tone].bg }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <SymbolView name={ICONS[icon]} tintColor={TONES[tone].fg} size={18} />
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
              <View style={styles.cardHead}>
                <IconBox icon={c.icon} tone={c.tone} />
                <ThemedText style={styles.cardTitle}>{c.title}</ThemedText>
              </View>
              <ThemedText style={styles.cardMain}>{c.main}</ThemedText>
              {c.lines.map((text, n) => <ThemedText key={`${n}:${text}`} style={styles.cardLine} numberOfLines={3}>{text}</ThemedText>)}
              {c.ratio !== null && (
                <View style={styles.bar}>
                  <View style={[styles.barFill, { width: `${c.ratio * 100}%` }]} />
                </View>
              )}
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
      <IconBox icon={r.icon} tone="gray" />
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
  header: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  headerText: { flex: 1, gap: 2 },
  nameRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  name: { flexShrink: 1, fontSize: 22, lineHeight: 28, fontWeight: '700', color: color.text },
  badge: { borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 2, backgroundColor: color.line2 },
  badgeLive: { backgroundColor: color.primarySoft },
  badgeText: { fontSize: 11, lineHeight: 15, fontWeight: '700', color: color.body },
  badgeTextLive: { color: color.primaryDark },
  meta: { fontSize: 13, lineHeight: 18, color: color.body },
  headerButtons: { flexDirection: 'row', alignItems: 'center' },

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
  budgetBar: { height: 8, borderRadius: radius.pill, backgroundColor: color.line2, overflow: 'hidden' },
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
    flex: 1, minWidth: 0, minHeight: 118, gap: 6, padding: 14,
    backgroundColor: color.card, borderWidth: 1, borderColor: color.line, borderRadius: radius.card,
  },
  cardSpace: { flex: 1 },
  // 狭い幅では題をアイコンの下へ送る（長い語を途中で折らない）
  cardHead: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  cardTitle: { flexShrink: 1, fontSize: 14, lineHeight: 19, fontWeight: '700', color: color.text },
  cardMain: { fontSize: 18, lineHeight: 24, fontWeight: '700', color: color.text, fontVariant: ['tabular-nums'] },
  cardLine: { fontSize: 12, lineHeight: 17, color: color.body },
  iconBox: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },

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
