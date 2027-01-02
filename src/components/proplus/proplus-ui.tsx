/** Pro+の画面で共通に使う小さな部品（注意書き・チップ・行）。既存の `theme/tokens.ts` の値だけを使う。 */
import { router, useIsFocused } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View, type PressableProps } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { LineIcon } from '@/components/ui/LineIcon';
import { useAnnounce, useAnnounceTogether } from '@/hooks/use-announce';
import { useRetryRights, useRightsSettled, useRightsState } from '@/hooks/use-proplus';
import { useT, type TypedTranslator } from '@/i18n';
import type { ProPlusAccess } from '@/lib/proplus/proplus-access-core';
import { color, featureColor, radius, spacing } from '@/theme/tokens';

export function AccessNotice({ access, blocked }: { access: ProPlusAccess; blocked?: string | null }) {
  const t = useT();
  const rights = useRightsState();
  // 読めない時の案内は保存のファイルの話なので、権利の確認を待たない
  if (blocked) {
    return <Notice tone="danger">{t('proplus.ui.access.blocked', { reason: blocked })}</Notice>;
  }
  if (access === 'read_only' || access === 'upsell') {
    // 契約の有無を言う帯は、権利の確認が済んでから（下タブのカードと同じ条件）。それまでは確認中か失敗を言い、この帯からプラン画面への道は出さない
    if (rights === 'checking') return <ThemedText style={styles.noticeText}>{t('currentPlan.checking')}</ThemedText>;
    if (rights === 'failed') return <RightsFailed />;
    // 案内から Pro+ のプラン画面へ移れるようにする（カレンダー・設定から来た時の行き止まりを防ぐ・2026-12-02 監査 S1）
    return (
      <View style={styles.notice}>
        <ThemedText style={styles.noticeText}>{t(access === 'read_only' ? 'proplus.ui.access.readOnly' : 'proplus.ui.access.upsell')}</ThemedText>
        <Pressable onPress={() => router.push('/pro')} accessibilityRole="button" hitSlop={6}>
          <ThemedText style={styles.noticeLink}>{t('nav.proplus.plans')} ›</ThemedText>
        </Pressable>
      </View>
    );
  }
  return null;
}

/** 契約の情報を取れなかった時の文と再試行（「契約が無い」とは言わない） */
function RightsFailed() {
  const t = useT();
  const { busy, retry } = useRetryRights();
  return (
    <View style={styles.notice}>
      <ThemedText style={styles.noticeText}>{t(busy ? 'currentPlan.checking' : 'currentPlan.failed.title')}</ThemedText>
      <Pressable onPress={retry} disabled={busy} accessibilityRole="button" accessibilityState={{ disabled: busy, busy }} hitSlop={8}>
        <ThemedText style={styles.noticeLink}>{t('currentPlan.retry')}</ThemedText>
      </Pressable>
    </View>
  );
}

/** 行の補足を「A・B・C」の形に連ねる。空（null・空文字）は飛ばし、1つ以上あれば連ねた文、無ければ空文字。区切りは辞書の `proplus.ui.listJoin`（言語ごと） */
export function joinSubParts(parts: (string | null | undefined)[], t: TypedTranslator): string {
  const items = parts.filter((x): x is string => Boolean(x));
  return items.length === 0 ? '' : items.reduce((acc, part) => t('proplus.ui.listJoin', { a: acc, b: part }));
}

/**
 * 注意書き。失敗（`danger`）の文は、出た時と文が替わった時に VoiceOver で 1 回読む（`ErrorMessage` と同じ決まり）。案内（`info`）は読まない。
 * `quiet`：同じ知らせを呼ぶ側が別に読んでいる所（二重に読まない）。前面に無い間の失敗は読まず、戻っても読まない。
 * `contract`：契約の有無を言う案内。権利の確認が済むまで出さない（`AccessNotice` と同じ条件。`info` だけで使う）
 * `feature`：その機能の中身を言う案内（次に鳴るリマインダーなど）。機能の淡い地にする（`info` だけで使う）
 */
export function Notice({ children, tone = 'info', quiet = false, contract = false, feature }: {
  children: ReactNode; tone?: 'info' | 'danger'; quiet?: boolean; contract?: boolean; feature?: keyof typeof featureColor;
}) {
  const away = !useIsFocused();
  const settled = useRightsSettled();
  useAnnounce(tone === 'danger' && typeof children === 'string' ? children : null, { quiet: quiet || away });
  if (contract && !settled) return null;
  return (
    <View style={[styles.notice, feature && { backgroundColor: featureColor[feature].soft }, tone === 'danger' && styles.noticeDanger]}>
      <ThemedText style={[styles.noticeText, feature && { color: featureColor[feature].onSoft }, tone === 'danger' && { color: color.danger }]}>{children}</ThemedText>
    </View>
  );
}

type ProPlusSpeech = { quiet?: boolean; onAppear?: boolean; token?: unknown; kinds?: readonly string[] };

/**
 * 失敗の文の読み上げだけ（何も描かない）。画面が前面に無い間に出た文は、戻った時に 1 回読む。何行でも知らせは 1 回（1 行ずつ読むと、後の知らせが前を打ち消す）。
 * `onAppear`：入力に連れて替わる検証の文（出た時だけ読む）。`quiet`：読まない（呼ぶ側が別に知らせる・行ごとの補足・読み込み中の文）。
 * `token`：同じ失敗の 2 回目からも読むための値。`kinds`：種類が増えた時だけ読む
 */
export function ProPlusAnnounce({ lines, quiet = false, onAppear = false, token, kinds }: ProPlusSpeech & { lines: readonly string[] }) {
  const away = !useIsFocused();
  useAnnounce(lines.join('\n'), { quiet, onAppear, hold: away, token, kinds });
  return null;
}

/**
 * 結果の件数と失敗の文を、同じ回に出た時は 1 つの知らせで読む（何も描かない）。件数は文が変わった時。失敗の文は種類が増えた時で、
 * 画面が前面に無い間の分は戻った時（`ProPlusAnnounce` と同じ）。失敗の文を描く側は `quiet` にする
 */
export function ProPlusResultAnnounce({ result, lines, kinds }: { result: string; lines: readonly string[]; kinds: readonly string[] }) {
  const away = !useIsFocused();
  useAnnounceTogether([{ text: result, kinds: [result] }, { text: lines.join('\n'), kinds, hold: away }]);
  return null;
}

/** 失敗の文（`pp.error`）。読み方は `ProPlusAnnounce`。行が無くなってから、また出た時は読む。包む箱は足さない（並びの間隔を変えない） */
export function ProPlusError({ children, ...speech }: ProPlusSpeech & { children: string | readonly string[] }) {
  const lines = typeof children === 'string' ? [children] : children;
  return (
    <>
      <ProPlusAnnounce lines={lines} {...speech} />
      {lines.map((line, n) => <ThemedText key={`${n}:${line}`} style={pp.error}>{line}</ThemedText>)}
    </>
  );
}

// 既定の押せる広さは上下だけ 4。`pp.chips` の間（8）の半分なので、隣の行と重ならない
const CHIP_HIT_SLOP = { top: 4, bottom: 4 };

/**
 * `accessibilityLabel`・`hitSlop` は省略できる（`hitSlop` を省略すると `CHIP_HIT_SLOP`。見た目は変わらない）。同じ文字の小さなボタンが並ぶ一覧（メモの固定・上へ・下へ）で、
 * 読み上げに対象の名前を足し、押せる範囲を広げる時に使う。
 * `tone`：選んだ時の色。選ぶ物そのものに色が在る時だけ渡す（持ち物・買い物の切り替え、選んだ日）。ほかは緑のまま
 */
export function Chip({ label, selected, onPress, accessibilityLabel, hitSlop = CHIP_HIT_SLOP, disabled, tone }: {
  label: string; selected?: boolean; onPress: () => void; accessibilityLabel?: string; hitSlop?: PressableProps['hitSlop'];
  /** 押せない形（書けない人の入力の札）。札が中身そのものなので字は薄くせず、地と枠の色で示す（選びは色の付いた地と枠・太字）。読み上げにも「使えない」を伝える */
  disabled?: boolean;
  tone?: { bg: string; border: string; fg: string };
}) {
  const on = selected && tone ? tone : null;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={[styles.chip, selected && styles.chipOn, on && { backgroundColor: on.bg, borderColor: on.border }, disabled && (selected ? styles.chipOnOff : styles.chipOff)]}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={disabled ? { selected, disabled } : { selected }}
      hitSlop={hitSlop}>
      <ThemedText style={[styles.chipText, selected && styles.chipTextOn, on && { color: on.fg }, disabled && selected && styles.chipTextOnOff]}>{label}</ThemedText>
    </Pressable>
  );
}

/** `left`：行の頭の四角（`FeatureTile`）。題の幅が狭くなる分、題は 2 行まで折り返す */
export function Row({ title, sub, right, left, onPress }: { title: string; sub?: string; right?: ReactNode; left?: ReactNode; onPress?: () => void }) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} accessibilityRole={onPress ? 'button' : undefined} style={({ pressed }) => [styles.row, pressed && { opacity: 0.6 }]}>
      {left}
      <View style={{ flex: 1 }}>
        <ThemedText style={styles.rowTitle} numberOfLines={left ? 2 : 1}>{title}</ThemedText>
        {sub ? <ThemedText style={styles.rowSub} numberOfLines={2}>{sub}</ThemedText> : null}
      </View>
      {right}
    </Pressable>
  );
}

/**
 * 前の日・次の日のような、1文字の矢印のボタン。`disabled`（並びの端）は薄く出し、押せず、読み上げにも「使えない」を伝える。`accessibilityLabel` は必須（矢印だけでは読み上げで意味が分からない）
 */
export function StepButton({ label, accessibilityLabel, disabled, onPress }: { label: string; accessibilityLabel: string; disabled: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      hitSlop={6}
      style={[styles.chip, disabled && styles.stepDisabled]}>
      <ThemedText style={styles.chipText}>{label}</ThemedText>
    </Pressable>
  );
}

/**
 * 行の右に、別に押せる小さなリンクを持つ行（予定の行の「地図で見る」）。`Row` の中にボタンを入れ子にしない（入れ子だと、読み上げで内側のボタンに届かない）ので、
 * 本体とリンクを横に並べた別々の押せる部品にする。`highlighted`：外から開いた予定を目立たせる（色の帯と印。`badge` の文字を出し、読み上げの label は呼び出し側が `accessibilityLabel` で渡す）。
 * `note`：本体に足す 1 行の短いメモ。`footer`：本体の下の、別に押せるリンク（「地図で開く」。外のアプリへ出るので右上向きの矢印のアイコン）
 */
export function LinkRow({ title, sub, note, onPress, highlighted, badge, accessibilityLabel, action, footer }: {
  title: string; sub?: string; note?: string; onPress?: () => void; highlighted?: boolean; badge?: string; accessibilityLabel?: string;
  action?: { label: string; accessibilityLabel: string; onPress: () => void };
  footer?: { label: string; accessibilityLabel: string; onPress: () => void };
}) {
  const main = (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={accessibilityLabel}
      accessibilityState={highlighted ? { selected: true } : undefined}
      style={({ pressed }) => [footer ? null : { flex: 1 }, pressed && { opacity: 0.6 }]}>
      <ThemedText style={styles.rowTitle} numberOfLines={1}>{title}</ThemedText>
      {sub ? <ThemedText style={styles.rowSub} numberOfLines={2}>{sub}</ThemedText> : null}
      {note ? <ThemedText style={styles.rowSub} numberOfLines={1}>{note}</ThemedText> : null}
      {highlighted && badge ? <ThemedText style={styles.rowBadge}>{badge}</ThemedText> : null}
    </Pressable>
  );
  return (
    <View style={[styles.row, footer && styles.rowWithFooter, highlighted && styles.rowOn]}>
      {footer ? (
        <View style={{ flex: 1 }}>
          {main}
          <Pressable onPress={footer.onPress} accessibilityRole="button" accessibilityLabel={footer.accessibilityLabel} hitSlop={{ left: spacing.sm, right: spacing.sm }} style={({ pressed }) => [styles.rowFooter, pressed && { opacity: 0.6 }]}>
            <ThemedText style={[styles.rowAction, { flexShrink: 1 }]}>{footer.label}</ThemedText>
            <LineIcon name={{ ios: 'arrow.up.right', android: 'open_in_new', web: 'open_in_new' }} color={color.primaryDark} size={14} />
          </Pressable>
        </View>
      ) : main}
      {action ? (
        <Pressable onPress={action.onPress} accessibilityRole="button" accessibilityLabel={action.accessibilityLabel} hitSlop={6} style={({ pressed }) => pressed && { opacity: 0.6 }}>
          <ThemedText style={styles.rowAction}>{action.label} ›</ThemedText>
        </Pressable>
      ) : null}
    </View>
  );
}

export const pp = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bgScreen },
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: 48 },
  h2: { fontSize: 15, fontWeight: '700', color: color.text, marginTop: spacing.sm },
  muted: { fontSize: 12, color: color.muted },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  rowButtons: { flexDirection: 'row', gap: spacing.sm },
  error: { color: color.danger, fontSize: 13 },
  warn: { color: color.candidateText, fontSize: 13 },
});

const styles = StyleSheet.create({
  notice: { backgroundColor: color.primarySoft, borderRadius: radius.card, padding: spacing.md },
  noticeDanger: { backgroundColor: color.dangerSoft },
  noticeText: { fontSize: 13, color: color.primaryDark, lineHeight: 19 },
  noticeLink: { fontSize: 13, fontWeight: '700', color: color.primaryDark, marginTop: 6, textDecorationLine: 'underline' },
  // 長い名前は親の幅で折り返す（端末は元からこう。Web は maxWidth が無いと右へはみ出す）
  chip: { maxWidth: '100%', paddingHorizontal: 12, paddingVertical: 7, borderRadius: radius.chip, borderWidth: 1, borderColor: color.inputBorder, backgroundColor: color.card },
  chipOn: { backgroundColor: color.primary, borderColor: color.primary },
  chipText: { fontSize: 13, color: color.body },
  chipTextOn: { color: '#fff', fontWeight: '700' },
  chipOff: { backgroundColor: color.line2, borderColor: color.inputBorder },
  chipOnOff: { backgroundColor: color.primarySoft, borderColor: color.primary },
  chipTextOnOff: { color: color.primaryDark },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: color.line3 },
  rowTitle: { fontSize: 15, color: color.text, fontWeight: '600' },
  rowSub: { fontSize: 12, color: color.muted, marginTop: 2 },
  stepDisabled: { opacity: 0.4 },
  rowOn: { backgroundColor: color.primarySoft, borderLeftWidth: 4, borderLeftColor: color.primary, paddingLeft: spacing.sm },
  rowBadge: { fontSize: 12, fontWeight: '700', color: color.primaryDark, marginTop: 2 },
  rowAction: { fontSize: 13, fontWeight: '700', color: color.primaryDark },
  // 下のリンクの押せる高さは 48（上下の余白 12＋文字の行の高さ 24）。縦の hitSlop は付けない（本体に重なる）。行の下の余白はリンクの余白が兼ねる
  rowFooter: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingVertical: spacing.md },
  rowWithFooter: { paddingBottom: 0 },
});
