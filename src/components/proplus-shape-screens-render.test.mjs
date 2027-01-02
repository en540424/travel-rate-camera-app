/**
 * Pro+ を公開する形で、書けない人（無料・Pro・契約切れ）に合わない表示を出さない（PP-19 の点検で見つかった物）。
 * - 権利もデータも無い人（upsell）の地図・予定は案内だけ。読み込みの途中は決めない
 * - 見るだけの人（read_only）：場所のカードは「編集」と言わない・場所の画面は長押しを促さない・押せない札は押せない形
 * - 下タブの Pro+ のカードの説明
 * - 契約中（full）と今の公開の形（hidden）の画面は、直す前（`BEFORE`）と同じ
 * `SHAPE_OLD=1` で、直した側も直す前のソースで動かす（直す前のコードで落ちる事の確かめ。`SHAPE_REF=<commit>` は、直した側をその版で動かす）
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { register } from 'node:module';
import { dirname, join, posix } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { h, host, load, render } from '../../tools/test-helpers/mini-render.mjs';
import { findAll, mountScreen, textOf } from '../lib/proplus/schedule-screen-harness.mjs';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { DICTIONARIES } = await import('../i18n/dict/index.ts');
const { createTranslator } = await import('../i18n/i18n-core.ts');
const { EMPTY_PROPLUS_STATE_V2 } = await import('../lib/proplus/proplus-v2-core.ts');
const openedCore = await import('../lib/proplus/opened-trip-core.ts');
const t = createTranslator(DICTIONARIES, 'ja');

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..');
const BEFORE = '85fb3f0';
const NOW_OLD = process.env.SHAPE_OLD === '1';
/** 前の版では、記録の 3 つの面は `(tabs)` の直下（UX-02 U2 の前） */
const pathAt = (ref, path) => {
  try { execFileSync('git', ['cat-file', '-e', `${ref}:src/${path}`], { stdio: 'ignore' }); return path; } catch { return path.replace('(tabs)/(records)/', '(tabs)/'); }
};
const show = (ref, path) => execFileSync('git', ['show', `${ref}:src/${pathAt(ref, path)}`], { encoding: 'utf8', maxBuffer: 1 << 24 });
const source = (path, old) => (old ? show(BEFORE, path)
  : process.env.SHAPE_REF ? show(process.env.SHAPE_REF, path) : readFileSync(join(SRC, path), 'utf8')).replace(/\r\n/g, '\n');

/** 直した部品・核。直す前の画面には、直す前の物を読ませる */
const CHANGED = ['components/proplus/proplus-ui.tsx', 'lib/proplus/places-screen-core.ts', 'hooks/use-proplus.ts'];

/** H-X72（文字が切れる所の直し）で変えた行の塊 [今, 前]。前の版と比べる時は、ここだけを戻す（1 か所ずつ完全一致。ほかの行の比べは弱めない） */
const HX72 = {
  "app/proplus/map.tsx": [
    [[
      "import { useProPlusAccess, useProPlusData } from '@/hooks/use-proplus';",
      "import { useStackWhenWrapped } from '@/hooks/use-stack-when-wrapped';",
      "import { useTripRecords } from '@/hooks/use-trip-records';",
    ], [
      "import { useProPlusAccess, useProPlusData } from '@/hooks/use-proplus';",
      "import { useTripRecords } from '@/hooks/use-trip-records';",
    ]],
    [[
      "  const t = useT();",
      "  const draftStack = useStackWhenWrapped([t('proplus.map.draft.cancel'), t('proplus.map.draft.use')]);",
      "  const mapStack = useStackWhenWrapped([t('proplus.map.here'), t('proplus.map.add')]);",
      "  const access = useProPlusAccess();",
    ], [
      "  const t = useT();",
      "  const access = useProPlusAccess();",
    ]],
    [[
      "          <ThemedText style={pp.muted}>{t('proplus.map.draft.body', { lat: coordText(draft.lat), lng: coordText(draft.lng) })}</ThemedText>",
      "          <View style={[pp.rowButtons, draftStack.rowStyle]}>",
      "            <SecondaryButton title={t('proplus.map.draft.cancel')} onPress={() => setDraft(null)} style={draftStack.buttonStyle({ flex: 1 })} onTitleLayout={draftStack.onTitleLayout} />",
      "            <PrimaryButton title={t('proplus.map.draft.use')} onPress={registerDraft} style={draftStack.buttonStyle({ flex: 1 })} onTitleLayout={draftStack.onTitleLayout} />",
      "          </View>",
    ], [
      "          <ThemedText style={pp.muted}>{t('proplus.map.draft.body', { lat: coordText(draft.lat), lng: coordText(draft.lng) })}</ThemedText>",
      "          <View style={pp.rowButtons}>",
      "            <SecondaryButton title={t('proplus.map.draft.cancel')} onPress={() => setDraft(null)} style={{ flex: 1 }} />",
      "            <PrimaryButton title={t('proplus.map.draft.use')} onPress={registerDraft} style={{ flex: 1 }} />",
      "          </View>",
    ]],
    [[
      "      )}",
      "      <View style={[pp.rowButtons, mapStack.rowStyle]}>",
      "        <SecondaryButton title={locating ? t('proplus.map.locating') : t('proplus.map.here')} onPress={locate} disabled={locating} style={mapStack.buttonStyle({ flex: 1 })} onTitleLayout={locating ? undefined : mapStack.onTitleLayout} />",
      "        {editable && <PrimaryButton title={t('proplus.map.add')} onPress={() => router.push({ pathname: '/proplus/place-edit', params: addParams })} style={mapStack.buttonStyle({ flex: 1 })} onTitleLayout={mapStack.onTitleLayout} />}",
      "      </View>",
    ], [
      "      )}",
      "      <View style={pp.rowButtons}>",
      "        <SecondaryButton title={locating ? t('proplus.map.locating') : t('proplus.map.here')} onPress={locate} disabled={locating} style={{ flex: 1 }} />",
      "        {editable && <PrimaryButton title={t('proplus.map.add')} onPress={() => router.push({ pathname: '/proplus/place-edit', params: addParams })} style={{ flex: 1 }} />}",
      "      </View>",
    ]],
  ],
  "app/(tabs)/(records)/history/index.tsx": [
    [[
      "import { useCallback, useEffect, useMemo, useRef, useState } from 'react';",
      "import { FlatList, Pressable, StyleSheet, TouchableOpacity, View, useWindowDimensions } from 'react-native';",
      "import { SafeAreaView } from 'react-native-safe-area-context';",
    ], [
      "import { useCallback, useEffect, useMemo, useRef, useState } from 'react';",
      "import { FlatList, Pressable, StyleSheet, TouchableOpacity, View } from 'react-native';",
      "import { SafeAreaView } from 'react-native-safe-area-context';",
    ]],
    [[
      "import { getTripStatsForDisplay } from '@/utils/trip-stats';",
      "import { AMOUNT_BOXES, cardInnerWidth, MIN_AMOUNT_SCALE, shrinkFloorWidth } from '@/utils/text-fit';",
      "",
    ], [
      "import { getTripStatsForDisplay } from '@/utils/trip-stats';",
      "",
    ]],
    [[
      "  const t = useT();",
      "  const { fontScale, width } = useWindowDimensions();",
      "  const language = useAppLanguage();",
    ], [
      "  const t = useT();",
      "  const language = useAppLanguage();",
    ]],
    [[
      "",
      "  const budgetText = tripBudgetJpy > 0 ? formatHomeAmount(stats.remainingBudget, homeCurrency) : t('history.summary.unset');",
      "  // 一覧は新しい順に上限の件数まで（`useHistory`）。切れている時の件数は、合計の金額と同じ全件から出す。",
    ], [
      "",
      "  // 一覧は新しい順に上限の件数まで（`useHistory`）。切れている時の件数は、合計の金額と同じ全件から出す。",
    ]],
    [[
      "        <View style={styles.summaryRow}>",
      "          <View style={[styles.budgetCol, { minWidth: shrinkFloorWidth(budgetText, styles.budgetValue.fontSize, fontScale, cardInnerWidth(width, ...AMOUNT_BOXES.historySummary)) }]}>",
      "            <ThemedText style={styles.budgetLabel}>{t('history.summary.remainingBudget')}</ThemedText>",
      "            <ThemedText style={styles.budgetValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={MIN_AMOUNT_SCALE}>",
      "              {budgetText}",
      "            </ThemedText>",
    ], [
      "        <View style={styles.summaryRow}>",
      "          <View style={styles.budgetCol}>",
      "            <ThemedText style={styles.budgetLabel}>{t('history.summary.remainingBudget')}</ThemedText>",
      "            <ThemedText style={styles.budgetValue} numberOfLines={1}>",
      "              {tripBudgetJpy > 0 ? formatHomeAmount(stats.remainingBudget, homeCurrency) : t('history.summary.unset')}",
      "            </ThemedText>",
    ]],
    [[
      "    justifyContent: 'space-between',",
      "    flexWrap: 'wrap',",
      "    gap: 12,",
      "    rowGap: 8,",
      "  },",
      "  budgetCol: { flexGrow: 1, flexShrink: 1, flexBasis: 0 },",
      "  budgetLabel: {",
    ], [
      "    justifyContent: 'space-between',",
      "    gap: 12,",
      "  },",
      "  budgetCol: { flexShrink: 1 },",
      "  budgetLabel: {",
    ]],
    [[
      "  statusTotals: {",
      "    marginLeft: 'auto',",
      "    alignItems: 'flex-end',",
    ], [
      "  statusTotals: {",
      "    alignItems: 'flex-end',",
    ]],
  ],
  "app/(tabs)/(records)/calendar/index.tsx": [
    [["import { Alert, Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, View, type ImageStyle, type StyleProp } from 'react-native';"], ["import { Alert, Platform, Pressable, ScrollView, StyleSheet, View, type ImageStyle, type StyleProp } from 'react-native';"]],
    [['export default function CalendarScreen() {', '  const { fontScale } = useWindowDimensions();'], ['export default function CalendarScreen() {']],
    [[
      "                                    <View style={styles.cardTop}>",
      "                                      <View style={[styles.cardFlagCol, { height: (isDomesticRecord(item) ? 24 : 49) * fontScale }]}>",
      "                                        <View style={styles.cardFlagBadge}>",
    ], [
      "                                    <View style={styles.cardTop}>",
      "                                      <View style={styles.cardLeft}>",
      "                                        <View style={styles.cardFlagBadge}>",
    ]],
    [[
      "                                        </View>",
      "                                      </View>",
      "                                      {/* 「外貨＋レート」と「金額＋バッジ」の 2 行。行ごとに、入らない時だけ右が下へ回る。",
      "                                          削除ボタンはここには置かず、下のメモ行の右端に配置する。 */}",
      "                                      <View style={styles.cardLines}>",
      "                                        <View style={styles.cardLine}>",
      "                                          {isDomesticRecord(item) ? (",
      "                                            <ThemedText",
      "                                              style={[",
      "                                                styles.cardJpy,",
      "                                                isPurchased && styles.cardJpyPurchased,",
      "                                              ]}>",
      "                                              {formatHomeAmount(item.jpy_amount, item.home_currency)}",
      "                                            </ThemedText>",
      "                                          ) : (",
      "                                            <ThemedText style={styles.cardForeign}>",
    ], [
      "                                        </View>",
      "                                        <View style={styles.cardAmounts}>",
      "                                          {!isDomesticRecord(item) && (",
      "                                            <ThemedText style={styles.cardForeign}>",
    ]],
    [[
      "                                          )}",
      "                                          <ThemedText style={[styles.cardRate, styles.cardLineEnd]} numberOfLines={1}>",
      "                                            {formatTripRate(item.rate_used, item.currency, item.home_currency, rateLabels)}",
      "                                          </ThemedText>",
      "                                        </View>",
      "                                        <View style={styles.cardLine}>",
      "                                          {!isDomesticRecord(item) && (",
      "                                            <ThemedText",
      "                                              style={[",
      "                                                styles.cardJpy,",
      "                                                isPurchased && styles.cardJpyPurchased,",
      "                                              ]}>",
      "                                              {t('calendar.amountApprox', { amount: formatHomeAmount(item.jpy_amount, item.home_currency) })}",
      "                                            </ThemedText>",
      "                                          )}",
      "                                          <Pressable",
      "                                            style={[",
      "                                              styles.badge,",
      "                                              isPurchased && styles.badgePurchased,",
      "                                              styles.cardBadgeEnd,",
      "                                            ]}",
      "                                            onPress={() =>",
      "                                              togglePurchased(item.id, item.is_purchased ?? 0)",
      "                                            }",
      "                                            accessibilityRole=\"button\"",
      "                                            hitSlop={8}>",
      "                                            <ThemedText",
      "                                              style={[",
      "                                                styles.badgeText,",
      "                                                isPurchased && styles.badgeTextPurchased,",
      "                                              ]}>",
      "                                              {isPurchased ? t('calendar.badge.purchased') : t('converter.status.candidate')}",
      "                                            </ThemedText>",
      "                                          </Pressable>",
      "                                        </View>",
      "                                      </View>",
    ], [
      "                                          )}",
      "                                          <ThemedText",
      "                                            style={[",
      "                                              styles.cardJpy,",
      "                                              isPurchased && styles.cardJpyPurchased,",
      "                                            ]}>",
      "                                            {isDomesticRecord(item)",
      "                                              ? formatHomeAmount(item.jpy_amount, item.home_currency)",
      "                                              : t('calendar.amountApprox', { amount: formatHomeAmount(item.jpy_amount, item.home_currency) })}",
      "                                          </ThemedText>",
      "                                        </View>",
      "                                      </View>",
      "                                      {/* レート（補助情報）と購入済み/候補バッジだけを右側で縦にまとめる。",
      "                                          削除ボタンはここには置かず、下のメモ行の右端に配置する",
      "                                          （メモの有無で縦に段が増減しないように、上段はこの2つで完結させる）。 */}",
      "                                      <View style={styles.cardTopRight}>",
      "                                        <ThemedText style={styles.cardRate} numberOfLines={1}>",
      "                                          {formatTripRate(item.rate_used, item.currency, item.home_currency, rateLabels)}",
      "                                        </ThemedText>",
      "                                        <Pressable",
      "                                          style={[",
      "                                            styles.badge,",
      "                                            isPurchased && styles.badgePurchased,",
      "                                          ]}",
      "                                          onPress={() =>",
      "                                            togglePurchased(item.id, item.is_purchased ?? 0)",
      "                                          }",
      "                                          accessibilityRole=\"button\"",
      "                                          hitSlop={8}>",
      "                                          <ThemedText",
      "                                            style={[",
      "                                              styles.badgeText,",
      "                                              isPurchased && styles.badgeTextPurchased,",
      "                                            ]}>",
      "                                            {isPurchased ? t('calendar.badge.purchased') : t('converter.status.candidate')}",
      "                                          </ThemedText>",
      "                                        </Pressable>",
      "                                      </View>",
    ]],
    [[
      "  todayBubble: {",
      "    minWidth: 18,",
      "    minHeight: 18,",
      "    borderRadius: 9,",
    ], [
      "  todayBubble: {",
      "    width: 18,",
      "    height: 18,",
      "    borderRadius: 9,",
    ]],
    [[
      "    alignItems: 'flex-start',",
      "    gap: 8,",
      "  },",
      "  // 旗は金額の 2 行（国内の記録は 1 行）の中ほど。高さは行の高さ×文字の大きさ（標準で 49 と 24）",
      "  cardFlagCol: { justifyContent: 'center' },",
      "  cardLines: { flex: 1, gap: 1 },",
      "  // 金額が入らない時は、右の物が下の段の右端へ回る（重ねない）",
      "  cardLine: {",
      "    flexDirection: 'row',",
      "    flexWrap: 'wrap',",
      "    alignItems: 'flex-start',",
      "    justifyContent: 'space-between',",
      "  },",
      "  cardLineEnd: { marginLeft: 'auto' },",
      "  cardBadgeEnd: { marginLeft: 'auto', marginTop: 2 },",
      "  cardFlagBadge: {",
    ], [
      "    alignItems: 'flex-start',",
      "    justifyContent: 'space-between',",
      "    gap: 8,",
      "  },",
      "  cardLeft: {",
      "    flexDirection: 'row',",
      "    alignItems: 'center',",
      "    gap: 8,",
      "    flex: 1,",
      "  },",
      "  // レート（補助情報）＋購入済み/候補バッジの右上スタック。",
      "  // flex指定なし（内容幅のみ）にすることで、cardLeftのflex:1が金額表示を優先し、",
      "  // 金額が長くても崩れないようにする。",
      "  cardTopRight: {",
      "    alignItems: 'flex-end',",
      "    gap: 3,",
      "    flexShrink: 0,",
      "  },",
      "  cardFlagBadge: {",
    ]],
    [[
      "  },",
      "  cardForeign: {",
    ], [
      "  },",
      "  cardAmounts: { gap: 1 },",
      "  cardForeign: {",
    ]],
  ],
};
function withoutHx72(path, code) {
  return (HX72[path] ?? []).reduce((text, [after, before]) => {
    const block = `\n${after.join('\n')}\n`;
    equal(text.split(block).length, 2, `${path}: H-X72 の塊が 1 か所に当たらない: ${after[1]}`);
    return text.replace(block, () => `\n${before.join('\n')}\n`);
  }, code);
}

/** H-X98（配色）で変えた見た目 [今, 前]。前の版と比べる時はここだけを戻す（1 か所ずつ完全一致） */
const MAP_PLACE_COLORS = {
  // 日ごとのカード（`FeatureCard`）は、代役が直す前の形に開く
  'app/proplus/schedule.tsx': [
    [" tone={tripColor === null ? undefined : { bg: tripColor, border: tripColor, fg: onTripBase.text }}", ""],
    ["<FeatureBand feature=\"schedule\" text={t('proplus.schedule.subtitle', { name: opened.name })} trip={tint} />", "<ThemedText style={pp.muted}>{t('proplus.schedule.subtitle', { name: opened.name })}</ThemedText>"],
  ],
  'app/proplus/map.tsx': [
    ["        {(selected || sub !== '' || memo !== '') && (\n          <View style={styles.headBody}>\n            {selected && (\n              <View style={styles.selectedBadge}>\n                <ThemedText style={styles.selectedBadgeText}>{t('proplus.map.card.selected')}</ThemedText>\n              </View>\n            )}\n            {sub ? <ThemedText style={styles.sub}>{sub}</ThemedText> : null}\n            {memo ? <ThemedText style={styles.memo} numberOfLines={2}>{memo}</ThemedText> : null}\n          </View>\n        )}\n", "        {selected && (\n          <View style={styles.selectedBadge}>\n            <ThemedText style={styles.selectedBadgeText}>{t('proplus.map.card.selected')}</ThemedText>\n          </View>\n        )}\n        {sub ? <ThemedText style={styles.sub}>{sub}</ThemedText> : null}\n        {memo ? <ThemedText style={styles.memo} numberOfLines={2}>{memo}</ThemedText> : null}\n"],
    ["purchased ? color.purchasedText : color.candidateTextOnSoft", "purchased ? color.purchasedText : color.candidateText"],
    ["head: { paddingBottom: spacing.sm, gap: 4 },", "head: { paddingHorizontal: spacing.md, paddingTop: spacing.md, paddingBottom: spacing.sm, gap: 4 },"],
    [", paddingHorizontal: spacing.md, paddingVertical: spacing.sm, backgroundColor: featureColor.map.soft },", " },"],
    ["  headBody: { paddingHorizontal: spacing.md, gap: 4 },\n", ""],
    ["color: featureColor.map.onSoft, lineHeight: 24 },", "color: color.text, lineHeight: 24 },"],
    ["statusPurchased: { backgroundColor: color.primarySoft },", "statusPurchased: { backgroundColor: color.purchasedSoft },"],
  ],
  'app/proplus/place-edit.tsx': [
    ["      <FeatureCard feature=\"map\" title={t('proplus.place.name.label')}>\n        <FormInput plain={plain} accessibilityLabel=", "      <FormInput plain={plain} label="],
    ["inputAccessoryViewID={KEYBOARD_BAR_ID} />\n      </FeatureCard>\n", "inputAccessoryViewID={KEYBOARD_BAR_ID} />\n"],
    ["<ThemedText style={[pp.h2, HEADING]} accessibilityRole=\"header\">{t('proplus.mapLink.label')}", "<ThemedText style={pp.h2} accessibilityRole=\"header\">{t('proplus.mapLink.label')}"],
    ["<ThemedText style={[pp.h2, HEADING]} accessibilityRole=\"header\">{t(plain ?", "<ThemedText style={pp.h2} accessibilityRole=\"header\">{t(plain ?"],
    ["<ThemedText style={[pp.h2, HEADING]} accessibilityRole=\"header\">{t('proplus.place.events.title'", "<ThemedText style={pp.h2} accessibilityRole=\"header\">{t('proplus.place.events.title'"],
    ["<ThemedText style={[pp.h2, HEADING]} accessibilityRole=\"header\">{t('proplus.place.records.heading')", "<ThemedText style={pp.h2} accessibilityRole=\"header\">{t('proplus.place.records.heading')"],
  ],
};
function withoutColors(path, code) {
  return (MAP_PLACE_COLORS[path] ?? []).reduce((text, [after, before]) => {
    equal(text.split(after).length, 2, `${path}: 配色の塊が 1 か所に当たらない: ${after}`);
    return text.replace(after, () => before);
  }, code);
}

/** `path` の画面を読み込む。代役に無い取り込みは本物（直した物は `old` に合わせたソース）を使う */
async function loadScreen(path, stubs, old) {
  const text = source(path, old);
  const modules = { ...stubs };
  for (const [, name] of text.matchAll(/^(?:import|export)\s+(?!type\b)[^;]*?from '([^']+)';/gm)) {
    if (name === 'react' || name in modules) continue;
    const base = name.startsWith('@/') ? name.slice(2) : posix.join(posix.dirname(path), name);
    const file = [`${base}.ts`, `${base}.tsx`, `${base}/index.ts`].find((f) => existsSync(join(SRC, f)));
    ok(file, `${path}: ${name} が見つからない`);
    modules[name] = CHANGED.includes(file) ? await loadScreen(file, stubs, old) : await import(pathToFileURL(join(SRC, file)).href);
  }
  return load(path, modules, text);
}

// ─── 地図と予定 ───────────────────────────────────────────────────────────────────

const PLACE = { id: 'p1', name: '店', lat: 35, lng: 139, coordSource: 'manual', applePlaceId: null, memo: '', tripId: 1, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', deletedAt: null };
const EVENT = { id: 'e1', tripId: 1, kind: 'sightseeing', title: '予定', startsLocal: '2026-12-08T10:00', endsLocal: null, tz: 'Asia/Tokyo', allDay: false, placeId: 'p1', memo: '', createdAt: PLACE.createdAt, updatedAt: PLACE.createdAt, deletedAt: null };
const RECORDS = [1, 2, 3].map((id) => ({ id, trip_id: 1, memo: `記録${id}`, category: null, is_purchased: 0, jpy_amount: 100, home_currency: 'JPY', created_at: '2026-12-08 10:00:00' }));
const LINKS = RECORDS.map((r) => ({ placeId: 'p1', historyId: r.id, tripId: 1 }));
const MAP_OVERRIDES = {
  'react-native': { Alert: { alert() {} }, Pressable: 'Pressable', ScrollView: 'ScrollView', StyleSheet: { create: (x) => x }, View: 'View' },
  '@/components/proplus/map-canvas': { MapCanvas: 'MapCanvas' },
  '@/components/ui/GhostButton': { GhostButton: 'GhostButton' },
  '@/config/categories': await import('../config/categories.ts'),
  '@/hooks/use-trip-records': { useTripRecords: () => RECORDS },
  '@/lib/proplus/device-services': { getCurrentLocation: async () => ({ status: 'denied' }), openExternalUrl: async () => true },
  '@/lib/proplus/places-core': await import('../lib/proplus/places-core.ts'),
  '@/lib/proplus/proplus-access-core': await import('../lib/proplus/proplus-access-core.ts'),
  '@/theme/tokens': await import('../theme/tokens.ts'),
  '@/utils/format': { formatDisplayNumberText: (s) => s, formatHomeAmount: () => '¥100' },
};
/** 画面の中の部品（`PlaceCard`・`RecordLine`）も開いて、描く物だけの木にする */
const expand = (n) => {
  if (n === null || typeof n !== 'object') return n;
  if (typeof n.type === 'function') return expand(n.type(n.props));
  const props = Object.fromEntries(Object.entries(n.props).filter(([k, v]) => k !== 'children' && typeof v !== 'function'));
  return { type: n.type, props, children: n.children.map(expand) };
};
function drawScreen(file, o, old = NOW_OLD) {
  const state = {
    access: 'full', blocked: null, status: 'ready', deviceTz: 'Asia/Tokyo', nowMs: Date.parse('2026-12-08T10:00:00+09:00'),
    activeTrip: { id: 1, name: '旅', started_at: null, ended_at: null }, params: {}, data: { events: [EVENT], places: [PLACE], links: LINKS },
    ...(file === 'map' ? { requireOverrides: MAP_OVERRIDES } : {}), ...o,
  };
  // 代役の JSX の組み立て関数は `h`。地図の記録の行の引数 `h` と重なるので、名前を替えて読む
  const path = `app/proplus/${file}.tsx`;
  const text = (old || process.env.SHAPE_REF ? source(path, old) : withoutColors(path, withoutHx72(path, source(path, old)))).replace('shown.map((h, i)', 'shown.map((row, i)').replace('key={h.id} record={h}', 'key={row.id} record={row}');
  // 入れ子の中の関数（`action.onPress` など）は、比べる前に落とす
  return JSON.parse(JSON.stringify(expand(mountScreen(text, state).render())));
}
const types = (tree) => {
  const out = [];
  const walk = (n) => { if (n && typeof n === 'object') { out.push(n.type); n.children.forEach(walk); } };
  walk(tree);
  return out;
};

for (const file of ['map', 'schedule']) {
  test(`${file}：権利もデータも無い人には案内だけ（旅行が無い・開いた旅行が見つからない時も）`, () => {
    for (const [name, o] of [['旅行あり', {}], ['旅行なし', { activeTrip: null }], ['見つからない旅行', { params: { tripId: 'x' } }]]) {
      deepEqual(types(drawScreen(file, { access: 'upsell', data: { events: [], places: [], links: [] }, ...o })), ['ScrollView', 'AccessNotice'], name);
    }
  });
  test(`${file}：読み込みの途中・読めない時は、upsell に見えても案内だけにしない（直す前と同じ）`, () => {
    for (const o of [{ status: 'idle' }, { status: 'loading' }, { status: 'blocked', blocked: 'read_error' }]) {
      const s = { access: 'upsell', data: { events: [], places: [], links: [] }, ...o };
      deepEqual(drawScreen(file, s), drawScreen(file, s, true), JSON.stringify(o));
    }
  });
  test(`${file}：契約中と公開していない形の画面は、直す前と同じ`, () => {
    for (const access of ['full', 'hidden']) {
      // 読めない時は、記録の場所が無い組で比べる（読めない時は書けないので、場所のカードは「編集」と言わない側になる：次の試験）
      for (const o of [{}, { status: 'loading' }, { blocked: 'read_error', status: 'blocked', data: { events: [], places: [], links: [] } }, { activeTrip: null }, { params: { tripId: 'x' } }, { data: { events: [], places: [], links: [] } }]) {
        deepEqual(drawScreen(file, { access, ...o }), drawScreen(file, { access, ...o }, true), `${access} ${JSON.stringify(o)}`);
      }
    }
  });
}

test('地図：見るだけの人の場所のカードは「編集」と言わない（見える文・読み上げ・「ほか n件」の案内）', () => {
  const tree = drawScreen('map', { access: 'read_only' });
  const texts = findAll(tree, 'ThemedText').map(textOf);
  ok(!texts.join('|').includes(t('proplus.map.card.edit')), texts.join('|'));
  ok(texts.includes(`${t('proplus.map.card.view')} ›`));
  ok(texts.includes(t('proplus.place.events.more', { count: 1 })));
  const labels = findAll(tree, 'Pressable').map((p) => p.props.accessibilityLabel);
  ok(labels.includes(t('common.actionFor', { action: t('proplus.map.card.view'), name: '店' })), labels.join('|'));
  ok(!labels.includes(t('proplus.map.card.editA11y', { name: '店' })));
});

test('地図：契約中でも読めない時（書けない時）の場所のカードは「編集」と言わない', () => {
  const texts = findAll(drawScreen('map', { blocked: 'read_error', status: 'blocked' }), 'ThemedText').map(textOf);
  ok(texts.includes(`${t('proplus.map.card.view')} ›`), texts.join('|'));
});

test('地図：契約中の場所のカードは今までの文', () => {
  const texts = findAll(drawScreen('map', {}), 'ThemedText').map(textOf);
  ok(texts.includes(`${t('proplus.map.card.edit')} ›`));
  ok(texts.includes(t('proplus.map.card.more', { count: 1 })));
});

// ─── 予定・メモ・場所の編集 ─────────────────────────────────────────────────────────

const NOTE = { id: 'n1', tripId: 1, eventId: 'e1', title: 'メモ', body: '本文', pinned: false, order: 0, createdAt: PLACE.createdAt, updatedAt: PLACE.createdAt, deletedAt: null };

async function drawEdit(file, o = {}, old = NOW_OLD) {
  const s = { access: 'full', coordSource: 'manual', ...o };
  const pressables = [];
  // 2 件目は、前に使った時刻帯の札（始まり・終わりの 2 組）を出すための予定。終わりのタイムゾーンの欄は、予定に値がある時だけ出る
  const events = [{ ...EVENT, endsLocal: '2026-12-08T11:00', endsTz: 'Asia/Seoul' }, { ...EVENT, id: 'e2', tz: 'Europe/Paris' }];
  const data = { ...EMPTY_PROPLUS_STATE_V2, places: [{ ...PLACE, coordSource: s.coordSource }], events, notes: [NOTE], links: s.links ?? LINKS.slice(0, 1) };
  const button = ({ title }) => h('button', null, title);
  const nothing = () => null;
  const activeTrip = { id: 1, name: '旅', started_at: null, ended_at: null };
  const stubs = {
    'expo-router': { router: { push() {} }, useLocalSearchParams: () => ({ id: { 'event-edit': 'e1', 'notes-edit': 'n1', 'place-edit': 'p1' }[file] }), useIsFocused: () => true },
    'react-native': {
      Alert: { alert() {} }, View: host('view'), ScrollView: host('scroll'), Switch: nothing, StyleSheet: { create: (x) => x },
      Pressable: ({ children, style, onPress, ...props }) => {
        pressables.push({ ...props, style: [style].flat().filter(Boolean), textStyle: [children?.props?.style].flat().filter(Boolean) });
        return h('pressable', null, typeof children === 'function' ? children({ pressed: false }) : children);
      },
    },
    '@/components/themed-text': { ThemedText: host('text') }, '@/components/ui/LineIcon': { LineIcon: () => null },
    '@/components/proplus/attachment-entry': { AttachmentEntry: nothing },
      '@/components/domain/FeatureHead': { FeatureBand: ({ text }) => h('band', null, text), FeatureCard: ({ title, children }) => h('head-card', null, h('text', null, title), children), FeatureTile: () => null },
    '@/components/proplus/assist-entry': { AssistEntry: nothing },
    '@/components/proplus/no-trip-guide': { NoTripGuide: nothing },
    '@/components/proplus/map-canvas': { MapCanvas: nothing },
    '@/components/proplus/map-link-paste-button': { MapLinkPasteButton: nothing },
    '@/components/ui/FormInput': { FormInput: ({ label }) => h('input-box', null, label) },
    '@/components/ui/GhostButton': { GhostButton: button },
    '@/components/ui/PrimaryButton': { PrimaryButton: button },
    '@/components/ui/SecondaryButton': { SecondaryButton: button },
    '@/components/ui/SectionCard': { SectionCard: host('card') },
    '@/components/ui/KeyboardDoneBar': { KeyboardDoneBar: nothing },
    '@/hooks/use-all-trip-names': { useAllTripNames: () => ({ trips: [] }) },
    '@/hooks/use-announce': { useAnnounce() {}, useAnnounceTogether() {} },
    '@/hooks/use-apply-flow': { useApplyFlow: () => ({ busy: false, errors: [], deleting: false, run() {} }) },
    '@/hooks/use-event-calendar': { useEventCalendar: () => ({ busy: false, errors: [], add() {}, addGoogle() {} }) },
    '@/hooks/use-open-map-link': { useOpenMapLink: () => () => {} },
    '@/hooks/use-opened-trip': { useOpenedTrip: () => openedCore.OPENED_TRIP_IDLE },
    '@/hooks/use-place-location': { usePlaceLocation: () => ({ locating: false, locate() {} }) },
    '@/hooks/use-proplus': { useContractLapsed: () => s.access === 'read_only' && !s.checking, useNoContract: () => s.access !== 'full' && !s.checking, useRightsSettled: () => true, useRightsState: () => 'settled', useProPlusAccess: () => s.access, useProPlusData: () => ({ data, loadStatus: s.loadStatus ?? { status: 'ok' }, deleteIncomplete: false, saveUnknown: s.saveUnknown ?? false }) },
    '@/hooks/use-trip-records': { useTripRecords: () => s.records ?? RECORDS },
    '@/i18n': { useT: () => t, useAppLanguage: () => 'ja' },
    '@/i18n/region-format': { REGION_FORMAT: { clock: '24h' } },
    '@/lib/proplus/device-services': { deviceTimeZone: () => 'Asia/Tokyo' },
    '@/stores/trip-store': { useTripStore: (pick) => pick({ activeTrip }) },
    '@/theme/tokens': MAP_OVERRIDES['@/theme/tokens'],
    '@/utils/format': MAP_OVERRIDES['@/utils/format'],
  };
  // PP-04：メモと予定の移動の部品は本物を描く（比べる時に、足した文だけを外す）
  stubs['@/components/proplus/trip-links'] = load('components/proplus/trip-links.tsx', {
    '@/components/domain/FeatureHead': { FeatureTile: () => null },
    '@/theme/tokens': MAP_OVERRIDES['@/theme/tokens'],
    'expo-router': { router: { push() {} }, useLocalSearchParams: () => ({}) },
    '@/components/proplus/proplus-ui': { pp: {}, Row: ({ title }) => h('row', null, title) },
    '@/components/themed-text': { ThemedText: host('text') }, '@/components/ui/LineIcon': { LineIcon: () => null },
    '@/components/ui/GhostButton': { GhostButton: button },
    '@/components/ui/SectionCard': { SectionCard: host('card') },
    '@/hooks/use-proplus': { useProPlusAccess: () => s.access },
    '@/i18n': { useT: () => t },
    '@/lib/proplus/screen-flow-core': await import('../lib/proplus/screen-flow-core.ts'),
    '@/lib/proplus/trip-links-core': await import('../lib/proplus/trip-links-core.ts'),
    '@/stores/proplus-store': { useProPlusStore: (pick) => pick({ data, saveUnknown: s.saveUnknown ?? false }) },
  });
  const Screen = (await loadScreen(`app/proplus/${file}.tsx`, stubs, old)).default;
  const r = await render(h(Screen));
  const text = r.text();
  await r.unmount();
  return { text, pressables };
}
/** 札（`Chip`）：選びの状態を持つ押せる物 */
const chips = (drawn) => drawn.pressables.filter((p) => p.accessibilityState && 'selected' in p.accessibilityState);
/** 比べる形（札の字の形 `textStyle` も比べる）。`Pressable` の `disabled={false}` は、渡さないのと同じ（押せる） */
const snapshot = (drawn) => JSON.parse(JSON.stringify(drawn, (k, v) => (k === 'disabled' && v === false ? undefined : v)));
/** 文字と地の明暗の比（WCAG） */
const luminance = (hex) => {
  const full = hex.length === 4 ? `#${[...hex.slice(1)].map((c) => c + c).join('')}` : hex;
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(full.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => (Math.max(luminance(a), luminance(b)) + 0.05) / (Math.min(luminance(a), luminance(b)) + 0.05);
const merged = (styles) => Object.assign({}, ...styles);

// 契約が切れていると言い切れる間の予定・場所は、札そのものを出さない（質問票 78-5。`answers-78-render.test.mjs`）。ここは、まだ言い切れない間（`checking`）の札の形
for (const [file, count] of [['event-edit', 9], ['notes-edit', 2], ['place-edit', 1]]) {
  test(`${file}：見るだけの人の札は押せない形（字は読める濃さ・選びは分かる）`, async () => {
    const found = chips(await drawEdit(file, { access: 'read_only', checking: true }));
    ok(found.length >= count, `${found.length}`);
    for (const c of found) {
      equal(c.disabled, true);
      equal(c.accessibilityState.disabled, true);
      const box = merged(c.style);
      const word = merged(c.textStyle);
      ok(c.style.every((x) => x.opacity === undefined) && c.textStyle.every((x) => x.opacity === undefined), '薄くしない');
      ok(contrast(word.color, box.backgroundColor) >= 4.5, `${word.color} / ${box.backgroundColor}`);
      // 押せる札（契約中）と違う見た目
      const usable = chips(await drawEdit(file)).map((x) => `${merged(x.style).backgroundColor} ${merged(x.style).borderColor}`);
      ok(!usable.includes(`${box.backgroundColor} ${box.borderColor}`), '押せる形と同じに見える');
    }
    // 選んだ札と選んでいない札は、地の色が違う（選んだ札が無い組は比べない）
    const on = new Set(found.filter((c) => c.accessibilityState.selected).map((c) => merged(c.style).backgroundColor));
    ok(on.size === 1 && found.filter((c) => !c.accessibilityState.selected).every((c) => !on.has(merged(c.style).backgroundColor)));
    // 枠：選んだ札は主の色、選んでいない札は元の枠（字だけに見えない）
    const { color } = MAP_OVERRIDES['@/theme/tokens'];
    for (const c of found) equal(merged(c.style).borderColor, c.accessibilityState.selected ? color.primary : color.inputBorder);
  });
  test(`${file}：契約中と公開していない形の画面は、直す前と同じ`, async () => {
    for (const access of ['full', 'hidden']) {
      for (const coordSource of ['manual', 'device_gps']) {
        const now = await drawEdit(file, { access, coordSource });
        // H-X87：予定の時刻帯の欄の下に 1 行足した。その 1 行だけを完全一致で外してから比べる
        if (file === 'event-edit' && access === 'full') {
          const hint = `|${t('proplus.event.tz.hint')}`;
          equal(now.text.split(hint).length, 2, '足した 1 行は 1 か所');
          now.text = now.text.replace(hint, '');
        }
        // PP-04：契約中だけ、メモの編集に「この予定を開く」、予定の編集に結び付いたメモの見出しと 1 行が足る。その分だけを外してから比べる
        const added = { 'notes-edit': `|${t('proplus.links.openEvent')}`, 'event-edit': `|${t('proplus.event.notes.heading', { count: 1 })}|${NOTE.title}` }[file];
        if (added !== undefined && access === 'full') {
          equal(now.text.split(added).length, 2, '足した分は 1 か所');
          now.text = now.text.replace(added, '');
        }
        deepEqual(snapshot(now), snapshot(await drawEdit(file, { access, coordSource }, true)), `${access} ${coordSource}`);
      }
    }
  });
}

for (const file of ['event-edit', 'notes-edit', 'place-edit']) {
  test(`${file}：権利の無い人・読み込みの途中・読めない時は、直す前と同じ`, async () => {
    const cases = [{ access: 'upsell' }];
    for (const access of ['full', 'read_only', 'upsell']) cases.push({ access, loadStatus: { status: 'loading' } });
    for (const access of ['full', 'read_only']) cases.push({ access, loadStatus: { status: 'blocked', reason: 'read_error' } });
    for (const o of cases) deepEqual(snapshot(await drawEdit(file, o)), snapshot(await drawEdit(file, o, true)), JSON.stringify(o));
  });
  test(`${file}：契約中でも保存の結果が分からない間（書けない時）は、札が押せない形`, async () => {
    const drawn = await drawEdit(file, { saveUnknown: true });
    ok(chips(drawn).length > 0 && chips(drawn).every((c) => c.disabled === true));
    ok(!drawn.text.includes(t('proplus.place.coord.set')) && !drawn.text.includes(t('proplus.place.records.help')));
  });
}

for (const file of ['map', 'schedule']) {
  test(`${file}：見るだけの人の読み込みの途中・読めない時は、案内だけにしない`, () => {
    for (const o of [{ status: 'loading' }, { status: 'blocked', blocked: 'read_error' }]) {
      const s = { access: 'read_only', data: { events: [], places: [], links: [] }, ...o };
      deepEqual(drawScreen(file, s), drawScreen(file, s, true), JSON.stringify(o));
      ok(types(drawScreen(file, s)).length > 2);
    }
  });
}

test('予定の編集：前に使った時刻帯の札 2 組（始まり・終わり）も、見るだけの人には押せない', async () => {
  const label = t('proplus.event.tz.previous', { tz: 'Europe/Paris' });
  const found = chips(await drawEdit('event-edit', { access: 'read_only', checking: true })).filter((c) => c.textStyle.length > 0 && c.accessibilityState);
  const drawn = await drawEdit('event-edit', { access: 'read_only', checking: true });
  equal(drawn.text.split(label).length - 1, 2, '2 組とも出ている');
  ok(found.every((c) => c.disabled === true));
});

test('場所の画面：閲覧のみの人の「この場所の記録」は紐付いた物だけ。紐付いた物が無ければ、無いと言う。契約中は全部', async () => {
  const count = (text) => ['記録1', '記録2', '記録3'].filter((m) => text.includes(m));
  deepEqual(count((await drawEdit('place-edit', { access: 'read_only' })).text), ['記録1']);
  const none = (await drawEdit('place-edit', { access: 'read_only', links: [] })).text;
  deepEqual(count(none), []);
  ok(none.includes(t('proplus.map.card.noRecords')), none);
  for (const o of [{}, { saveUnknown: true }, { links: [] }]) deepEqual(count((await drawEdit('place-edit', o)).text), ['記録1', '記録2', '記録3'], JSON.stringify(o));
});

test('場所の画面：記録が空の時はその文。紐付きが在るのに読んだ記録の中に無い時は「紐付いた記録はありません」と言わない', async () => {
  const gone = [{ placeId: 'p1', historyId: 999, tripId: 1 }];
  for (const access of ['full', 'read_only']) {
    const empty = (await drawEdit('place-edit', { access, records: [] })).text;
    ok(empty.includes(t('proplus.place.records.empty')) && !empty.includes(t('proplus.map.card.noRecords')), empty);
  }
  const text = (await drawEdit('place-edit', { access: 'read_only', links: gone })).text;
  ok(!text.includes(t('proplus.map.card.noRecords')) && !text.includes(t('proplus.place.records.empty')), text);
});

test('地図のカード：紐付きが在るのに読んだ記録の中に無い時は「紐付いた記録はありません」と言わない。紐付きが無ければ言う', () => {
  const says = (access, links) => findAll(drawScreen('map', { access, data: { events: [EVENT], places: [PLACE], links } }), 'ThemedText').map(textOf).includes(t('proplus.map.card.noRecords'));
  for (const access of ['full', 'read_only']) {
    equal(says(access, [{ placeId: 'p1', historyId: 999, tripId: 1 }]), false, access);
    equal(says(access, []), true, access);
    equal(says(access, [{ placeId: 'p2', historyId: 999, tripId: 1 }]), true, access);
  }
});

test('地図・予定：削除の途中（deleteIncomplete）は、権利もデータも無く見えても案内だけにしない', async () => {
  const { navUpsellOnly } = await import('../lib/proplus/schedule-nav-core.ts');
  const base = { access: 'upsell', status: 'ready', blockedReason: null };
  equal(navUpsellOnly({ ...base, deleteIncomplete: false }), true);
  equal(navUpsellOnly({ ...base, deleteIncomplete: true }), false);
  const data = { events: [], places: [], links: [] };
  const useProPlus = { useRightsSettled: () => true, useRightsState: () => 'settled', useProPlusAccess: () => 'upsell', useProPlusData: () => ({ data: { ...data, reminders: [], listItems: [], notes: [], attachments: [] }, blockedReason: null, status: 'ready', deleteIncomplete: true }) };
  for (const file of ['map', 'schedule']) {
    const tree = drawScreen(file, { access: 'upsell', data, requireOverrides: { ...(file === 'map' ? MAP_OVERRIDES : {}), '@/hooks/use-proplus': useProPlus } });
    ok(types(tree).length > 2, file);
  }
});

test('場所の画面：見るだけの人には長押しを促す文と紐付けの説明を出さない。事実の文は残す', async () => {
  const manual = (await drawEdit('place-edit', { access: 'read_only' })).text;
  ok(!manual.includes(t('proplus.place.coord.set')), manual);
  ok(!manual.includes(t('proplus.place.records.help')), manual);
  ok(manual.includes(t('proplus.place.records.heading')));
  const gps = (await drawEdit('place-edit', { access: 'read_only', coordSource: 'device_gps' })).text;
  ok(gps.includes(t('proplus.place.coordFromDevice')), gps);
  const full = (await drawEdit('place-edit')).text;
  ok(full.includes(t('proplus.place.coord.set')) && full.includes(t('proplus.place.records.help')));
});

// ─── 下タブの Pro+ のカード ───────────────────────────────────────────────────────────

const { usePurchasesStore } = await import('../stores/purchases-store.ts');
const { isTierAtLeast } = await import('../lib/plan-tier-core.ts');
const { create } = (await import('zustand')).default ?? await import('zustand');
const KEY = 'history.proPlusMap.body';
const READ_ONLY = 'proplus.ui.access.readOnly';
const UPSELL = 'itemDetail.place.upsell';

/** hook を 1 回だけ描いたままにして、store を順に動かす。返すのは描くたびの文のキー */
async function arrive(steps) {
  usePurchasesStore.setState({ isConfigured: false, isInitialized: false, customerInfo: null, planTier: 'free', isPro: false });
  const files = create(() => ({ data: EMPTY_PROPLUS_STATE_V2, loadStatus: { status: 'loading' }, status: 'idle' }));
  const hook = await loadScreen('hooks/use-proplus.ts', {
    'expo-router': {},
    'react-native': { Alert: {} },
    '@/config/ai-gateway': {},
    '@/config/ai-gateway-resolved': {},
    '@/config/feature-flags': { SHOW_PRO_PLUS: true, DEV_PRO_PLUS_PREVIEW: false, PRO_PLUS_QA: false },
    '@/config/limits': {},
    '@/i18n': {},
    '@/hooks/use-purchases': { useHasTier: (tier) => usePurchasesStore((s) => isTierAtLeast(s.planTier, tier)) },
    '@/lib/dev-plan-override': { useDevPlanOverride: () => null },
    '@/lib/proplus/proplus-boot-core': {},
    '@/lib/proplus/proplus-purchase-core': {},
    '@/stores/proplus-store': { useProPlusStore: files },
  }, NOW_OLD);
  const seen = [];
  const Probe = () => { seen.push(hook.useProPlusShortcutBodyKey(KEY)); return null; };
  const r = await render(h(Probe));
  const after = [];
  for (const step of steps) {
    await r.act(() => step({ files, purchases: usePurchasesStore }));
    after.push(seen.at(-1));
  }
  await r.unmount();
  return { seen, after };
}
const NOTES = { ...EMPTY_PROPLUS_STATE_V2, notes: [NOTE] };
const fileReady = (data) => ({ files }) => files.setState({ data, loadStatus: { status: data === EMPTY_PROPLUS_STATE_V2 ? 'empty' : 'ok' }, status: 'ready' });
const configured = ({ purchases }) => purchases.setState({ isConfigured: true });
const info = (planTier) => ({ purchases }) => purchases.setState({ customerInfo: {}, planTier });
const initialized = ({ purchases }) => purchases.setState({ isInitialized: true });

test('下タブのカード：Pro+ のファイルが先に読めて、購入の情報が後から届いても、契約中の人に閲覧のみ・案内の文は 1 度も出ない', async () => {
  for (const data of [NOTES, EMPTY_PROPLUS_STATE_V2]) {
    for (const steps of [
      [fileReady(data), configured, info('pro_plus'), initialized],
      [configured, fileReady(data), initialized, info('pro_plus')],
      [configured, info('pro_plus'), initialized, fileReady(data)],
    ]) {
      const { seen } = await arrive(steps);
      deepEqual([...new Set(seen)], [KEY]);
    }
  }
});

test('下タブのカード：契約の無い人は、権利の確認が済んでから、閲覧のみ（データあり）か Pro+ の機能（データなし）', async () => {
  for (const [data, key] of [[NOTES, READ_ONLY], [EMPTY_PROPLUS_STATE_V2, UPSELL]]) {
    const { after } = await arrive([fileReady(data), configured, info('free'), initialized]);
    deepEqual(after, [KEY, KEY, KEY, key]);
    // 購入の設定が無い Build：初期化が済めば決まる
    deepEqual((await arrive([fileReady(data), initialized])).after, [KEY, key]);
  }
});

test('下タブのカード：契約の情報を取れなかった間（customerInfo が null のまま）は、画面の文のまま', async () => {
  for (const data of [NOTES, EMPTY_PROPLUS_STATE_V2]) deepEqual([...new Set((await arrive([fileReady(data), configured, initialized])).seen)], [KEY]);
});

/** H-X98（配色）で替わった行の塊：[後の版, 前の版]。履歴の画面だけ・行の文字の完全一致。色の中身は `history-colors-render.test.mjs` が見る */
const HX98_HISTORY = [
  [
    [
      "import { CurrencyFlagImage } from '@/components/domain';",
      "import { CategoryBadge } from '@/components/domain/CategoryBadge';",
      "import { CategoryTile } from '@/components/domain/CategoryTile';",
      "import { RecordsHeader } from '@/components/domain/RecordsHeader';",
      "import { StatusBadge } from '@/components/domain/StatusBadge';",
      "import { EmptyState } from '@/components/ui';",
    ], [
      "import { CurrencyFlagImage } from '@/components/domain';",
      "import { RecordsHeader } from '@/components/domain/RecordsHeader';",
      "import { EmptyState } from '@/components/ui';",
    ],
  ],
  [
    [
      "import { CATEGORIES, normalizeCategoryId, type CategoryId } from '@/config/categories';",
      "import { tripColorOf } from '@/config/trip-colors';",
      "import { FALLBACK_BUDGET_JPY } from '@/constants/camera-screen';",
    ], [
      "import { CATEGORIES, normalizeCategoryId, type CategoryId } from '@/config/categories';",
      "import { FALLBACK_BUDGET_JPY } from '@/constants/camera-screen';",
    ],
  ],
  [
    [
      "import { REGION_FORMAT } from '@/i18n/region-format';",
      "import { categoryColor, color, onTripBase, radius, shadow, statusColor, tripPalette } from '@/theme/tokens';",
      "import { useRateLabels } from '@/hooks/use-rate-labels';",
    ], [
      "import { REGION_FORMAT } from '@/i18n/region-format';",
      "import { color, radius, shadow, statusColor } from '@/theme/tokens';",
      "import { useRateLabels } from '@/hooks/use-rate-labels';",
    ],
  ],
  [
    [
      "",
      "/** 絞り込みの札の、選んでいる時の色 */",
      "type FilterTone = { bg: string; fg: string; border: string };",
      "",
      "const ALL_TONE: FilterTone = { bg: color.primarySoft, fg: color.primaryDark, border: color.primary };",
      "",
      "const SEGMENTS: { mode: FilterMode; labelKey: MessageKey; tone: FilterTone }[] = [",
      "  { mode: 'all', labelKey: 'history.filter.all', tone: ALL_TONE },",
      "  {",
      "    mode: 'candidate',",
      "    labelKey: 'converter.status.candidate',",
      "    tone: { bg: color.candidateSoft, fg: color.candidateTextOnSoft, border: color.candidateStrong },",
      "  },",
      "  {",
      "    mode: 'purchased',",
      "    labelKey: 'converter.status.purchased',",
      "    tone: { bg: color.primarySoft, fg: color.purchasedText, border: color.purchased },",
      "  },",
      "];",
    ], [
      "",
      "const SEGMENTS: { mode: FilterMode; labelKey: MessageKey }[] = [",
      "  { mode: 'all', labelKey: 'history.filter.all' },",
      "  { mode: 'candidate', labelKey: 'converter.status.candidate' },",
      "  { mode: 'purchased', labelKey: 'converter.status.purchased' },",
      "];",
    ],
  ],
  [
    [
      "        android_ripple={{ color: color.line2 }}>",
      "        {/* 写真の無い四角は絵だけなので、読み上げの「写真なし」はここで残す */}",
      "        <View style={styles.thumb} accessibilityLabel={item.image_uri ? undefined : t('history.noPhoto')}>",
      "          {item.image_uri ? (",
    ], [
      "        android_ripple={{ color: color.line2 }}>",
      "        <View style={styles.thumb}>",
      "          {item.image_uri ? (",
    ],
  ],
  [
    [
      "          ) : (",
      "            <CategoryTile category={item.category} size={styles.thumb.width} />",
      "          )}",
    ], [
      "          ) : (",
      "            <View style={styles.thumbPlaceholder}>",
      "              <ThemedText style={styles.thumbPlaceholderText}>{t('history.noPhoto')}</ThemedText>",
      "            </View>",
      "          )}",
    ],
  ],
  [
    [
      "",
      "        <View style={styles.cardBody}>",
      "          <View style={styles.cardTop}>",
      "            <View style={styles.cardMid}>",
      "              <ThemedText style={[styles.cardTitle, !hasMemo && styles.cardTitleMuted]} numberOfLines={1}>",
      "                {titleText}",
      "              </ThemedText>",
      "              <ThemedText style={styles.cardSub} numberOfLines={1}>",
      "                {subtitle}",
      "              </ThemedText>",
      "            </View>",
      "",
      "            <View style={styles.cardRight}>",
      "              <ThemedText style={styles.cardJpy} numberOfLines={1}>",
      "                {formatHomeAmount(item.jpy_amount, item.home_currency)}",
      "              </ThemedText>",
      "              <ThemedText style={styles.cardJpyLabel}>",
      "                {normalizeHomeCurrency(item.home_currency) === 'JPY' ? t('history.cardHome.jpy') : item.home_currency}",
      "              </ThemedText>",
      "            </View>",
      "          </View>",
      "          <View style={styles.cardBadges}>",
      "            <CategoryBadge category={item.category} />",
      "            <StatusBadge purchased={isPurchased} />",
      "          </View>",
      "        </View>",
    ], [
      "",
      "        <View style={styles.cardMid}>",
      "          <View style={styles.cardTitleRow}>",
      "            <ThemedText style={[styles.cardTitle, !hasMemo && styles.cardTitleMuted]} numberOfLines={1}>",
      "              {titleText}",
      "            </ThemedText>",
      "            <View style={[styles.chip, { backgroundColor: tone.badgeBg }]}>",
      "              <ThemedText style={[styles.chipText, { color: tone.text }]}>{t(tone.labelKey)}</ThemedText>",
      "            </View>",
      "          </View>",
      "          <ThemedText style={styles.cardSub} numberOfLines={1}>",
      "            {subtitle}",
      "          </ThemedText>",
      "        </View>",
      "",
      "        <View style={styles.cardRight}>",
      "          <ThemedText style={styles.cardJpy} numberOfLines={1}>",
      "            {formatHomeAmount(item.jpy_amount, item.home_currency)}",
      "          </ThemedText>",
      "          <ThemedText style={styles.cardJpyLabel}>",
      "            {normalizeHomeCurrency(item.home_currency) === 'JPY' ? t('history.cardHome.jpy') : item.home_currency}",
      "          </ThemedText>",
      "        </View>",
    ],
  ],
  [
    [
      "      <RecordsHeader face=\"history\" />",
      "      {/* レート・残り予算（旅行の色の地）と、購入済み・候補の小計（白い地）を1枚にまとめる */}",
      "      <View style={styles.summaryCard}>",
      "        <View style={[styles.summaryTop, { backgroundColor: tripPalette[tripColorOf(activeTrip)].base }]}>",
      "          <View style={styles.rateRow}>",
      "            <CurrencyFlagImage currency={activeTrip.base_currency} size={14} outlined />",
      "            <ThemedText style={styles.rateText}>",
      "              {formatTripRate(tripRate, activeTrip.base_currency, homeCurrency, rateLabels)}",
      "            </ThemedText>",
      "          </View>",
      "          <View style={[styles.budgetCol, { minWidth: shrinkFloorWidth(budgetText, styles.budgetValue.fontSize, fontScale, cardInnerWidth(width, ...AMOUNT_BOXES.historySummary)) }]}>",
    ], [
      "      <RecordsHeader face=\"history\" />",
      "      <View style={styles.titleRow}>",
      "        <ThemedText style={styles.title} numberOfLines={1}>",
      "          {activeTrip.name}",
      "        </ThemedText>",
      "        <View style={[styles.rateChip, styles.rateChipRow]}>",
      "          <CurrencyFlagImage currency={activeTrip.base_currency} size={14} outlined />",
      "          <ThemedText style={styles.rateChipText} numberOfLines={1}>",
      "            {formatTripRate(tripRate, activeTrip.base_currency, homeCurrency, rateLabels)}",
      "          </ThemedText>",
      "        </View>",
      "      </View>",
      "",
      "      {/* 残り予算・購入済み・候補を1枚の白カードにまとめ、背景と同化しないようにする。",
      "          購入済み/候補は全面色ではなく、薄い背景の小さなチップで軽くアクセントを付ける程度に留める。 */}",
      "      <View style={styles.summaryCard}>",
      "        <View style={styles.summaryRow}>",
      "          <View style={[styles.budgetCol, { minWidth: shrinkFloorWidth(budgetText, styles.budgetValue.fontSize, fontScale, cardInnerWidth(width, ...AMOUNT_BOXES.historySummary)) }]}>",
    ],
  ],
  [
    [
      "          </View>",
      "        </View>",
      "        <View style={styles.statusTotals}>",
      "          <View style={[styles.statusLine, { backgroundColor: color.primarySoft }]}>",
      "            <View style={[styles.statusDot, { backgroundColor: color.purchased }]} />",
      "            <ThemedText style={[styles.statusLineLabel, { color: color.purchasedText }]}>{t('converter.status.purchased')}</ThemedText>",
      "            <ThemedText style={[styles.statusLineValue, { color: color.purchasedText }]}>{formatHomeAmount(stats.purchasedTotalJpy, homeCurrency)}</ThemedText>",
      "          </View>",
      "          <View style={[styles.statusLine, { backgroundColor: color.candidateSoft }]}>",
      "            <View style={[styles.statusDot, { backgroundColor: color.candidate }]} />",
      "            <ThemedText style={[styles.statusLineLabel, { color: color.candidateTextOnSoft }]}>{t('converter.status.candidate')}</ThemedText>",
      "            <ThemedText style={[styles.statusLineValue, { color: color.candidateTextOnSoft }]}>{formatHomeAmount(stats.candidateTotalJpy, homeCurrency)}</ThemedText>",
      "          </View>",
    ], [
      "          </View>",
      "          <View style={styles.statusTotals}>",
      "            <View style={[styles.statusLine, { backgroundColor: color.purchasedSoft }]}>",
      "              <View style={[styles.statusDot, { backgroundColor: color.purchased }]} />",
      "              <ThemedText style={styles.statusLineLabel}>{t('converter.status.purchased')}</ThemedText>",
      "              <ThemedText style={styles.statusLineValue}>{formatHomeAmount(stats.purchasedTotalJpy, homeCurrency)}</ThemedText>",
      "            </View>",
      "            <View style={[styles.statusLine, { backgroundColor: color.candidateSoft }]}>",
      "              <View style={[styles.statusDot, { backgroundColor: color.candidate }]} />",
      "              <ThemedText style={styles.statusLineLabel}>{t('converter.status.candidate')}</ThemedText>",
      "              <ThemedText style={styles.statusLineValue}>{formatHomeAmount(stats.candidateTotalJpy, homeCurrency)}</ThemedText>",
      "            </View>",
      "          </View>",
    ],
  ],
  [
    [
      "        <View style={styles.segment}>",
      "          {SEGMENTS.map(({ mode, labelKey, tone }) => {",
      "            const active = filterMode === mode;",
      "            const { bg, fg, border } = tone;",
      "            return (",
    ], [
      "        <View style={styles.segment}>",
      "          {SEGMENTS.map(({ mode, labelKey }) => {",
      "            const active = filterMode === mode;",
      "            return (",
    ],
  ],
  [
    [
      "                key={mode}",
      "                style={[styles.segmentBtn, active && { backgroundColor: bg, borderColor: border }]}",
      "                onPress={() => setFilterMode(mode)}",
    ], [
      "                key={mode}",
      "                style={[styles.segmentBtn, active && styles.segmentBtnActive]}",
      "                onPress={() => setFilterMode(mode)}",
    ],
  ],
  [
    [
      "                activeOpacity={0.8}>",
      "                <ThemedText style={[styles.segmentText, active && styles.segmentTextActive, active && { color: fg }]}>",
      "                  {t(labelKey)}",
      "                  <ThemedText style={[styles.segmentCount, active && { color: fg }]}>",
      "                    {counts[mode]}",
    ], [
      "                activeOpacity={0.8}>",
      "                <ThemedText style={[styles.segmentText, active && styles.segmentTextActive]}>",
      "                  {t(labelKey)}",
      "                  <ThemedText style={[styles.segmentCount, active && styles.segmentCountActive]}>",
      "                    {counts[mode]}",
    ],
  ],
  [
    [
      "          <TouchableOpacity",
      "            style={[",
      "              styles.categoryFilterChip,",
      "              categoryFilter === null && { backgroundColor: ALL_TONE.bg, borderColor: ALL_TONE.border },",
      "            ]}",
      "            onPress={() => setCategoryFilter(null)}",
    ], [
      "          <TouchableOpacity",
      "            style={[styles.categoryFilterChip, categoryFilter === null && styles.categoryFilterChipActive]}",
      "            onPress={() => setCategoryFilter(null)}",
    ],
  ],
  [
    [
      "            <ThemedText",
      "              style={[",
      "                styles.categoryFilterText,",
      "                categoryFilter === null && styles.categoryFilterTextActive,",
      "                categoryFilter === null && { color: ALL_TONE.fg },",
      "              ]}>",
      "              {t('history.categoryFilter.all')}",
    ], [
      "            <ThemedText",
      "              style={[styles.categoryFilterText, categoryFilter === null && styles.categoryFilterTextActive]}>",
      "              {t('history.categoryFilter.all')}",
    ],
  ],
  [
    [
      "                key={c.id}",
      "                style={[",
      "                  styles.categoryFilterChip,",
      "                  active && { backgroundColor: categoryColor[c.id].soft, borderColor: categoryColor[c.id].strong },",
      "                ]}",
      "                onPress={() => setCategoryFilter(active ? null : c.id)}",
    ], [
      "                key={c.id}",
      "                style={[styles.categoryFilterChip, active && styles.categoryFilterChipActive]}",
      "                onPress={() => setCategoryFilter(active ? null : c.id)}",
    ],
  ],
  [
    [
      "                activeOpacity={0.8}>",
      "                <ThemedText",
      "                  style={[",
      "                    styles.categoryFilterText,",
      "                    active && styles.categoryFilterTextActive,",
      "                    active && { color: categoryColor[c.id].onSoft },",
      "                  ]}>",
      "                  {t(c.labelKey)}",
    ], [
      "                activeOpacity={0.8}>",
      "                <ThemedText style={[styles.categoryFilterText, active && styles.categoryFilterTextActive]}>",
      "                  {t(c.labelKey)}",
    ],
  ],
  [
    [
      "  },",
      "  // 残り予算・購入済み・候補をまとめるカード。背景から分離させるための",
      "  // 薄い枠線＋薄い影のみ（他画面のカードと同じ強さ）。",
    ], [
      "  },",
      "  titleRow: {",
      "    flexDirection: 'row',",
      "    alignItems: 'center',",
      "    justifyContent: 'space-between',",
      "    gap: 10,",
      "  },",
      "  title: {",
      "    flex: 1,",
      "    fontSize: 23,",
      "    fontWeight: '700',",
      "    color: color.text,",
      "    letterSpacing: -0.5,",
      "    lineHeight: 29,",
      "  },",
      "  rateChip: {",
      "    maxWidth: '58%',",
      "    backgroundColor: color.primarySoft,",
      "    borderRadius: radius.pill,",
      "    paddingHorizontal: 12,",
      "    paddingVertical: 6,",
      "  },",
      "  rateChipRow: {",
      "    flexDirection: 'row',",
      "    alignItems: 'center',",
      "    gap: 5,",
      "  },",
      "  rateChipText: {",
      "    fontSize: 13,",
      "    fontWeight: '700',",
      "    color: color.primaryDark,",
      "  },",
      "",
      "  // 残り予算・購入済み・候補をまとめる白カード。背景から分離させるための",
      "  // 薄い枠線＋薄い影のみ（他画面のカードと同じ強さ）。",
    ],
  ],
  [
    [
      "    borderColor: color.line,",
      "    ...shadow.card,",
      "  },",
      "  // 角は枠線の内側に合わせる（カードに `overflow` を足すと影が消える）",
      "  summaryTop: {",
      "    padding: 14,",
      "    gap: 8,",
      "    borderTopLeftRadius: radius.card - 1,",
      "    borderTopRightRadius: radius.card - 1,",
      "  },",
      "  rateRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },",
      "  rateText: { flexShrink: 1, fontSize: 13, fontWeight: '700', color: onTripBase.text },",
      "  budgetCol: { alignSelf: 'stretch' },",
      "  budgetLabel: {",
    ], [
      "    borderColor: color.line,",
      "    padding: 14,",
      "    ...shadow.card,",
      "  },",
      "  summaryRow: {",
      "    flexDirection: 'row',",
      "    alignItems: 'flex-end',",
      "    justifyContent: 'space-between',",
      "    flexWrap: 'wrap',",
      "    gap: 12,",
      "    rowGap: 8,",
      "  },",
      "  budgetCol: { flexGrow: 1, flexShrink: 1, flexBasis: 0 },",
      "  budgetLabel: {",
    ],
  ],
  [
    [
      "    fontWeight: '700',",
      "    color: onTripBase.text,",
      "    letterSpacing: 0.2,",
    ], [
      "    fontWeight: '700',",
      "    color: color.primary,",
      "    letterSpacing: 0.2,",
    ],
  ],
  [
    [
      "    fontWeight: '700',",
      "    color: onTripBase.text,",
      "    letterSpacing: -1.0,",
    ], [
      "    fontWeight: '700',",
      "    color: color.text,",
      "    letterSpacing: -1.0,",
    ],
  ],
  [
    [
      "  statusTotals: {",
      "    padding: 14,",
      "    gap: 6,",
      "  },",
      "  statusLine: {",
      "    flexDirection: 'row',",
      "    flexWrap: 'wrap',",
      "    alignItems: 'center',",
    ], [
      "  statusTotals: {",
      "    marginLeft: 'auto',",
      "    alignItems: 'flex-end',",
      "    gap: 6,",
      "  },",
      "  // 購入済み/候補を、全面色ではなく薄い背景の小さなチップとして見せる",
      "  // （backgroundColorは描画時にpurchasedSoft/candidateSoftを指定）。",
      "  statusLine: {",
      "    flexDirection: 'row',",
      "    alignItems: 'center',",
    ],
  ],
  [
    [
      "  statusDot: { width: 8, height: 8, borderRadius: 4 },",
      "  statusLineLabel: { flexGrow: 1, flexShrink: 1, fontSize: 12, fontWeight: '600' },",
      "  statusLineValue: {",
      "    marginLeft: 'auto',",
      "    fontSize: 13,",
      "    fontWeight: '700',",
      "    fontVariant: ['tabular-nums'],",
      "    textAlign: 'right',",
    ], [
      "  statusDot: { width: 8, height: 8, borderRadius: 4 },",
      "  statusLineLabel: { fontSize: 12, fontWeight: '600', color: color.body },",
      "  statusLineValue: {",
      "    fontSize: 13,",
      "    fontWeight: '700',",
      "    color: color.text,",
      "    fontVariant: ['tabular-nums'],",
      "    minWidth: 56,",
      "    textAlign: 'right',",
    ],
  ],
  [
    [
      "    flexDirection: 'row',",
      "    gap: 6,",
      "  },",
    ], [
      "    flexDirection: 'row',",
      "    backgroundColor: color.line2,",
      "    borderRadius: radius.chip,",
      "    padding: 3,",
      "    gap: 3,",
      "  },",
    ],
  ],
  [
    [
      "    paddingVertical: 8,",
      "    paddingHorizontal: 4,",
      "    alignItems: 'center',",
      "    justifyContent: 'center',",
      "    borderRadius: radius.chip,",
      "    borderWidth: 1,",
      "    borderColor: color.line,",
      "    backgroundColor: color.card,",
      "  },",
      "  segmentText: { fontSize: 12.5, fontWeight: '600', color: color.body, textAlign: 'center' },",
      "  segmentTextActive: { fontWeight: '700' },",
      "  segmentCount: { fontSize: 12.5, fontWeight: '600', color: color.body },",
      "",
      "  // カテゴリー絞り込み（Pro）。上のsegmentとは別物と分かるよう、",
      "  // 横幅を分けないpillチップで軽く見せる。",
      "  categoryFilterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },",
    ], [
      "    paddingVertical: 8,",
      "    alignItems: 'center',",
      "    borderRadius: 8,",
      "  },",
      "  segmentBtnActive: {",
      "    backgroundColor: color.card,",
      "    ...shadow.card,",
      "  },",
      "  segmentText: { fontSize: 12.5, fontWeight: '600', color: color.muted },",
      "  segmentTextActive: { color: color.text, fontWeight: '700' },",
      "  segmentCount: { fontSize: 12.5, fontWeight: '600', color: color.faint2 },",
      "  segmentCountActive: { color: color.muted },",
      "",
      "  // カテゴリー絞り込み（Pro）。上のsegmentとは別物と分かるよう、",
      "  // 塗り分けではなく枠線ベースのpillチップで軽く見せる。",
      "  categoryFilterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },",
    ],
  ],
  [
    [
      "  },",
      "  categoryFilterText: { fontSize: 12, fontWeight: '600', color: color.body },",
      "  categoryFilterTextActive: { fontWeight: '700' },",
      "",
    ], [
      "  },",
      "  categoryFilterChipActive: { backgroundColor: color.primaryBorder, borderColor: color.primary },",
      "  categoryFilterText: { fontSize: 12, fontWeight: '600', color: color.muted },",
      "  categoryFilterTextActive: { color: color.primaryDark, fontWeight: '700' },",
      "",
    ],
  ],
  [
    [
      "  thumbImage: { width: '100%', height: '100%', backgroundColor: color.line2 },",
      "  cardBody: { flex: 1, minWidth: 0, gap: 4 },",
      "  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },",
      "  cardMid: { flex: 1, minWidth: 0, gap: 3 },",
      "  cardBadges: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },",
      "  cardTitle: {",
    ], [
      "  thumbImage: { width: '100%', height: '100%', backgroundColor: color.line2 },",
      "  thumbPlaceholder: {",
      "    width: '100%',",
      "    height: '100%',",
      "    alignItems: 'center',",
      "    justifyContent: 'center',",
      "    backgroundColor: color.line2,",
      "  },",
      "  thumbPlaceholderText: { fontSize: 10, fontWeight: '600', color: color.faint2 },",
      "  cardMid: { flex: 1, minWidth: 0, gap: 3 },",
      "  cardTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },",
      "  cardTitle: {",
    ],
  ],
  [
    [
      "    letterSpacing: -0.2,",
      "    lineHeight: 18,",
      "  },",
      "  cardTitleMuted: { fontWeight: '600', color: color.faint },",
      "  cardSub: {",
      "    fontSize: 11,",
      "    lineHeight: 16,",
      "    fontWeight: '500',",
    ], [
      "    letterSpacing: -0.2,",
      "  },",
      "  cardTitleMuted: { fontWeight: '600', color: color.faint },",
      "  chip: {",
      "    borderRadius: radius.pill,",
      "    paddingHorizontal: 7,",
      "    paddingVertical: 2,",
      "    flexShrink: 0,",
      "  },",
      "  chipText: { fontSize: 9, fontWeight: '700' },",
      "  cardSub: {",
      "    fontSize: 11,",
      "    fontWeight: '500',",
    ],
  ],
  [
    [
      "    fontSize: 17,",
      "    lineHeight: 22,",
      "    fontWeight: '700',",
    ], [
      "    fontSize: 17,",
      "    fontWeight: '700',",
    ],
  ],
  [
    [
      "  },",
      "  cardJpyLabel: { fontSize: 10, lineHeight: 14, fontWeight: '500', color: color.faint2, marginTop: 1 },",
      "",
    ], [
      "  },",
      "  cardJpyLabel: { fontSize: 10, fontWeight: '500', color: color.faint2, marginTop: 1 },",
      "",
    ],
  ],
];
/** H-X99（文字が大きい時に札の文を切らない）で変えた所 [今, 前]。履歴の画面だけ（中身は `trip-cover-list-render.test.mjs` が見る） */
const HX99_HISTORY = [
  ["  // 文字が大きい時は、記録の札の文を切らず、額を品名の下へ送る\n  const large = fontScale >= 1.35;\n", ''],
  ['<View style={[styles.cardTop, large && styles.cardTopLarge]}>', '<View style={styles.cardTop}>'],
  ['<View style={[styles.cardMid, large && styles.cardMidLarge]}>', '<View style={styles.cardMid}>'],
  ...['[styles.cardTitle, !hasMemo && styles.cardTitleMuted]', 'styles.cardSub', 'styles.cardJpy']
    .map((style) => [`style={${style}} numberOfLines={large ? undefined : 1}>`, `style={${style}} numberOfLines={1}>`]),
  ["  cardTopLarge: { flexDirection: 'column', alignItems: 'stretch', gap: 3 },\n  cardMidLarge: { flex: 0 },\n", ''],
];
const withoutHx99 = (path, code) => (path !== 'app/(tabs)/(records)/history/index.tsx' ? code : HX99_HISTORY.reduce((out, [after, before]) => {
  equal(out.split(after).length, 2, `${path}: H-X99 の直しが 1 か所に当たらない: ${after}`);
  return out.replace(after, () => before);
}, code));
const withoutHx98 = (path, code) => (path !== 'app/(tabs)/(records)/history/index.tsx' ? code : HX98_HISTORY.reduce((out, [after, before]) => {
  const block = `\n${after.join('\n')}\n`;
  equal(out.split(block).length, 2, `${path}: H-X98 の塊が 1 か所に当たらない: ${after[1]}`);
  return out.replace(block, () => `\n${before.join('\n')}\n`);
}, code));

/** H-X86（一覧の 500 件の知らせと件数）で替わった行の塊：[後の版, 前の版]。履歴の画面だけ・行の文字の完全一致 */
const HX86_HISTORY = [
  [
    ['import { FREE_HISTORY_LIMIT, HISTORY_LIST_LIMIT } from \'@/db/queries/history\';'],
    ['import { FREE_HISTORY_LIMIT } from \'@/db/queries/history\';'],
  ],
  [
    ['', '  // 一覧は新しい順に上限の件数まで（`useHistory`）。切れている時の件数は、合計の金額と同じ全件から出す。', '  // 上限まで読んでいない時は切れていない（行と件数の読みの間に保存が挟まっても、知らせを出さない）', '  const truncated = history.length >= HISTORY_LIST_LIMIT && totalCount > history.length;', ''],
    [''],
  ],
  [
    ['  const counts = useMemo(() => {', '    if (truncated) return { all: totalCount, candidate: budgetTotals.candidateCount, purchased: budgetTotals.purchasedCount };'],
    ['  const counts = useMemo(() => {'],
  ],
  [
    ['  }, [history, truncated, totalCount, budgetTotals]);'],
    ['  }, [history]);'],
  ],
  [
    ['  }, [history, filterMode, isPro, categoryFilter]);', '', '  // 切れている知らせの数。購入済み・候補の絞り込みの間は、その状態の「表示中／全件」。', '  // 分類は全件の数が手元に無いので、読んだ範囲（500件／全件）を出す。絞り込みの結果が0件の時も同じ', '  const byStatus =', '    filterMode !== \'all\' && !(isPro && categoryFilter !== null) && displayHistory.length > 0;', '  const shownCount = byStatus ? displayHistory.length : history.length;', '  const shownTotal = byStatus ? counts[filterMode] : totalCount;', '  // 絞り込んだ状態の記録が全体でも 0 件なら、知らせる物が無い', '  const noneOfStatus = filterMode !== \'all\' && counts[filterMode] === 0;'],
    ['  }, [history, filterMode, isPro, categoryFilter]);'],
  ],
  [
    ['        </View>', '      )}', '', '      {truncated && !noneOfStatus && shownTotal > shownCount && (', '        <ThemedText style={styles.limitNote}>{t(\'tripRecords.limitNote\', { shown: shownCount, total: shownTotal })}</ThemedText>'],
    ['        </View>'],
  ],
  [
    ['', '  limitNote: { fontSize: 12, fontWeight: \'500\', color: color.muted, lineHeight: 18, paddingHorizontal: 4 },', ''],
    [''],
  ],
];
const withoutHx86 = (path, code) => (path === 'app/(tabs)/(records)/history/index.tsx'
  ? HX86_HISTORY.reduce((out, [after, before]) => out.replace(`\n${after.join('\n')}\n`, () => `\n${before.join('\n')}\n`), code)
  : code);

// H-X98（配色）のカレンダーの塊 [後の版, 前の版]。色と印の中身は `calendar-colors-render.test.mjs` が見る
const HX98_CALENDAR = JSON.parse(readFileSync(join(SRC, 'components/calendar-colors-hx98.fixture.json'), 'utf8'));
const withoutHx98Calendar = (path, code) => (path !== 'app/(tabs)/(records)/calendar/index.tsx' ? code : HX98_CALENDAR.reduce((out, [after, before]) => {
  const block = `\n${after.join('\n')}\n`;
  equal(out.split(block).length, 2, `${path}: H-X98 の塊が 1 か所に当たらない: ${after[1]}`);
  return out.replace(block, () => `\n${before.join('\n')}\n`);
}, code));

// UX-02 U5：記録タブの上の段（`RecordsHeader`）を足した分。比べる前に、直す前の行へ戻す
const UX02_U5 = {
  'app/(tabs)/(records)/history/index.tsx': [
    ["import { RecordsHeader } from '@/components/domain/RecordsHeader';\n", ''],
    ['      <RecordsHeader face="history" />\n', ''],
    ['            <RecordsHeader face="history" />\n', "            <ThemedText style={styles.title}>{t('history.title')}</ThemedText>\n"],
  ],
  'app/(tabs)/(records)/calendar/index.tsx': [
    ["import { RecordsHeader } from '@/components/domain/RecordsHeader';\n", ''],
    ['          <RecordsHeader face="calendar" />\n\n', ''],
    ["import { color, radius, shadow, typography } from '@/theme/tokens';", "import { color, radius, shadow } from '@/theme/tokens';"],
    ["  // 画面の題は上の `RecordsHeader`。この行は小見出し\n  screenTitle: {\n    fontSize: typography.title.fontSize,\n    fontWeight: typography.title.fontWeight,\n", "  screenTitle: {\n    fontSize: 20,\n    fontWeight: '700',\n"],
  ],
};
const withoutUx02 = (path, code) => UX02_U5[path].reduce((out, [after, before]) => out.replace(after, () => before), code);

test('履歴とカレンダーは、カードの説明だけをその hook の文にする', () => {
  for (const [path, key] of [['app/(tabs)/(records)/history/index.tsx', 'history.proPlusMap.body'], ['app/(tabs)/(records)/calendar/index.tsx', 'calendar.proPlus.body']]) {
    const now = NOW_OLD || process.env.SHAPE_REF ? source(path, NOW_OLD) : withoutHx72(path, withoutUx02(path, withoutHx98(path, withoutHx98Calendar(path, withoutHx99(path, source(path, NOW_OLD))))));
    const text = withoutHx86(path, now);
    ok(text.includes(`const proPlusBodyKey = useProPlusShortcutBodyKey('${key}');`), path);
    ok(text.includes('body={t(proPlusBodyKey)}'), path);
    // ほかの行は直す前と同じ
    // H-X69（記録を消した後の写真の片付け）で替わった行も除く
    const changed = /from '@\/hooks\/use-proplus'|ProPlusShortcutBodyKey|proPlusBodyKey|body=\{t\(/;
    const calendar = path === 'app/(tabs)/(records)/calendar/index.tsx';
    const HX69_NEW = ["import { useDiscardUnsavedPhoto } from '@/hooks/use-discard-unsaved-photo';", '  const discardUnsavedPhoto = useDiscardUnsavedPhoto(); // 写真は、どの記録も使っていない時だけ消す（H-X69）', '              try { await discardUnsavedPhoto(item.image_uri); } catch {}'];
    const HX69_OLD = ["import { deleteStoredPhotoFile } from '@/utils/resolve-image-uri';", '              try { await deleteStoredPhotoFile(item.image_uri); } catch {}'];
    // 行のコメントは比べない（UX-02 U11 で場所の名前を直した。コードの行をコメントにすると、今の版の側から行が消えるので落ちる）
    const rest = (src, hx69) => src.split('\n').filter((l) => !/^\s*\/\//.test(l) && !changed.test(l) && !(calendar && hx69.includes(l)));
    // U7a：旅行が無い時の行き先（設定 → 旅行タブ）は、古い版の側を新しい行き先へ直して比べる（今の版の行き先はそのまま見る）
    let before = source(path, true);
    if (!calendar) {
      equal(before.split("router.push('/settings')").length, 2, path);
      before = before.replace("router.push('/settings')", "router.push('/trip')");
    }
    deepEqual(rest(text, HX69_NEW), rest(before, HX69_OLD), path);
  }
});

test('イタリア語の「さらに n件」は、予定にも記録にも使えるよう性の無い言い方', () => {
  const it = createTranslator(DICTIONARIES, 'it');
  for (const count of [1, 3]) equal(it('proplus.place.events.more', { count }), `Ancora ${count}`);
});

// ─── 案内の帯：確認中・取得の失敗・確認済み（本物の use-proplus・proplus-ui・購入の store） ──────────────

test('案内の帯：確認中 → 失敗（再試行・プランへの道なし）→ 再試行が失敗のまま → 圏外から戻ると、その場で帯に替わる', async () => {
  usePurchasesStore.setState({ isConfigured: true, isInitialized: false, isLoading: true, customerInfo: null, planTier: 'free', isPro: false });
  let online = false;
  let calls = 0;
  let hold = null;
  const refreshCustomerInfo = async () => {
    calls += 1;
    if (hold) await hold;
    if (online) usePurchasesStore.setState({ customerInfo: {}, error: null });
    else usePurchasesStore.setState({ error: 'revenuecat_refresh_customer_info_failed' });
  };
  const hook = await loadScreen('hooks/use-proplus.ts', {
    'expo-router': {},
    'react-native': { Alert: {} }, '@/config/ai-gateway': {}, '@/config/ai-gateway-resolved': {}, '@/config/feature-flags': {}, '@/config/limits': {}, '@/i18n': {},
    '@/hooks/use-purchases': { useHasTier: () => false, usePurchases: () => ({ refreshCustomerInfo }) },
    '@/lib/dev-plan-override': {}, '@/lib/proplus/proplus-boot-core': {}, '@/lib/proplus/proplus-purchase-core': {}, '@/stores/proplus-store': {},
  }, false);
  let retry = null;
  const pushed = [];
  const ui = await loadScreen('components/proplus/proplus-ui.tsx', {
    'expo-router': { router: { push: (p) => pushed.push(p) }, useIsFocused: () => true },
    'react-native': { Pressable: ({ onPress, children }) => { retry = onPress; return h('pressable', null, children); }, View: host('view'), StyleSheet: { create: (x) => x } },
    '@/components/themed-text': { ThemedText: host('text') }, '@/components/ui/LineIcon': { LineIcon: () => null },
    '@/hooks/use-announce': { useAnnounce: () => {}, useAnnounceTogether: () => {} },
    '@/hooks/use-proplus': hook,
    '@/i18n': { useT: () => (key) => key },
    '@/theme/tokens': { color: {}, radius: {}, spacing: {} },
  }, false);
  for (const access of ['read_only', 'upsell']) {
    usePurchasesStore.setState({ isInitialized: false, isLoading: true, customerInfo: null, error: null });
    online = false;
    const r = await render(h(ui.AccessNotice, { access }));
    equal(r.text(), 'currentPlan.checking', access);
    await r.act(() => usePurchasesStore.setState({ isInitialized: true, isLoading: false, error: 'revenuecat_init_failed' }));
    equal(r.text(), 'currentPlan.failed.title|currentPlan.retry', access);
    const before = calls;
    await r.act(() => retry());
    equal(calls, before + 1, '再試行は札と同じ取り直しを呼ぶ');
    equal(r.text(), 'currentPlan.failed.title|currentPlan.retry', '圏外のままなら失敗のまま');
    online = true;
    await r.act(() => retry());
    equal(r.text(), `proplus.ui.access.${access === 'read_only' ? 'readOnly' : 'upsell'}|nav.proplus.plans| ›`, access);
    await r.unmount();
  }
  // 押している間は「確認中」で押せない（取得を重ねない）
  usePurchasesStore.setState({ isInitialized: true, isLoading: false, customerInfo: null, error: 'revenuecat_init_failed' });
  online = false;
  let release;
  hold = new Promise((resolve) => { release = resolve; });
  const busy = await render(h(ui.AccessNotice, { access: 'upsell' }));
  const start = calls;
  await busy.act(() => { retry(); retry(); });
  equal(calls, start + 1);
  equal(busy.text(), 'currentPlan.checking|currentPlan.retry');
  await busy.act(async () => { release(); });
  equal(busy.text(), 'currentPlan.failed.title|currentPlan.retry');
  await busy.unmount();
  hold = null;
  // 再試行を押さなくても、復帰の時の取り直し（情報だけが届く）で替わる
  usePurchasesStore.setState({ isInitialized: true, isLoading: false, customerInfo: null, error: 'revenuecat_init_failed' });
  const r = await render(h(ui.AccessNotice, { access: 'upsell' }));
  equal(r.text(), 'currentPlan.failed.title|currentPlan.retry');
  await r.act(() => usePurchasesStore.setState({ customerInfo: {} }));
  equal(r.text(), 'proplus.ui.access.upsell|nav.proplus.plans| ›');
  await r.unmount();
  deepEqual(pushed, [], '確認の前にプラン画面へは進んでいない');
});

test('記録の詳細の「場所（Pro+）」の行：確認が済むまで「Pro+ の機能」と言わず、プラン画面へ進ませない', async () => {
  const pushed = [];
  let rights = 'checking';
  let row = null;
  const { RecordPlaceRow } = await loadScreen('components/proplus/proplus-shortcut.tsx', {
    'expo-router': { router: { push: (p) => pushed.push(p) } },
    'react-native': { Pressable: (props) => { row = props; return h('pressable', null, typeof props.children === 'function' ? props.children({ pressed: false }) : props.children); }, View: host('view'), StyleSheet: { create: (x) => x } },
    '@/components/domain/ColorIcon': { ColorIcon: () => null },
    '@/components/themed-text': { ThemedText: host('text') }, '@/components/ui/LineIcon': { LineIcon: () => null },
    '@/hooks/use-proplus': { useProPlusAccess: () => 'upsell', useProPlusData: () => ({ data: { places: [], links: [] }, status: 'ready' }), useRightsState: () => rights },
    // 同じファイルのボタンのカードだけが使う（この行は使わない）
    '@/hooks/use-stack-when-wrapped': {},
    '@/i18n': { useT: () => (key) => key },
    '@/theme/tokens': { color: {}, featureColor: { map: {} }, radius: {}, spacing: {}, typography: {}, shadow: {} },
  }, false);
  for (const [state, text] of [['checking', 'currentPlan.checking'], ['failed', 'currentPlan.failed.title'], ['settled', 'itemDetail.place.upsell']]) {
    rights = state;
    const r = await render(h(RecordPlaceRow, { historyId: 1, tripId: 1 }));
    ok(r.text().includes(text), `${state}: ${r.text()}`);
    equal(r.text().includes('itemDetail.place.upsell'), state === 'settled');
    equal(Boolean(row.disabled), state !== 'settled');
    // 値は、項目名の横に入らなければ下の行へ送る
    equal([row.style({ pressed: false })].flat(9).find((x) => x && 'flexWrap' in x)?.flexWrap, 'wrap');
    await r.unmount();
  }
  deepEqual(pushed, []);
});
